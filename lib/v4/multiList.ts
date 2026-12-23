/**
 * ReqGen 6.4.7: the attached list of a Multiple voucher (names, accounts, amounts).
 *
 * An Excel (.xlsx) or CSV list is read in the browser, so the checker sees how many people it holds and
 * what it adds up to, beside the voucher amount. A PDF or a photo cannot be counted: it is shown and
 * printed as it is, and the checker compares by eye. Nothing is sent anywhere.
 */

export type ListTable = { kind: "table"; header: string[]; rows: string[][]; people: number; total: number; amountCol: string | null };
export type ListImages = { kind: "images"; images: string[]; pages: number };
export type ListNone = { kind: "none"; why: string };
export type ListRead = ListTable | ListImages | ListNone;

const ext = (name: string) => (name.split(".").pop() || "").toLowerCase();
export const LIST_ACCEPT = ".xlsx,.csv,.pdf,.png,.jpg,.jpeg,.webp";
export function listKind(name: string): "excel" | "csv" | "pdf" | "image" | "other" {
  const e = ext(name);
  if (e === "xlsx" || e === "xlsm") return "excel";
  if (e === "csv") return "csv";
  if (e === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "webp"].includes(e)) return "image";
  return "other";
}

function text(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return isNaN(v.getTime()) ? "" : v.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  return String(v).trim();
}
/** A money value in a cell: 20000, "20,000.00", "₦20,000", "N 20000". Not an account number. */
function money(v: unknown): number | null {
  if (typeof v === "number") return isFinite(v) ? v : null;
  const t = text(v).replace(/^(₦|ngn|n)\s*/i, "").replace(/,/g, "");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
const looksAccount = (v: unknown) => /^\d{10}$/.test(text(v).replace(/\s/g, ""));

/**
 * Finds the amount column (a heading like Amount, Amt, Naira, ₦, Net pay; otherwise the column with most
 * money values that are not 10-digit account numbers) and counts each line with an amount above zero.
 * Lines that say Total are not people.
 */
export function summarizeRows(raw: unknown[][]): ListTable {
  const rows = raw.filter((r) => r.some((c) => text(c) !== ""));
  let headIdx = rows.findIndex((r) => r.some((c) => typeof c === "string" && /amount|amt|naira|₦|net\s*pay|payable|sum/i.test(c)));
  let col = -1;
  if (headIdx >= 0) col = rows[headIdx].findIndex((c) => typeof c === "string" && /amount|amt|naira|₦|net\s*pay|payable|sum/i.test(c));
  if (col < 0) {
    headIdx = rows.findIndex((r) => r.some((c) => typeof c === "string" && /name|account|bank/i.test(c)));
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    let best = 0;
    for (let c = 0; c < width; c++) {
      const n = rows.slice(headIdx + 1).filter((r) => money(r[c]) !== null && !looksAccount(r[c]) && Number(money(r[c])) > 0).length;
      if (n > best) { best = n; col = c; }
    }
  }
  const header = headIdx >= 0 ? rows[headIdx].map(text) : [];
  const body = rows.slice(headIdx + 1);
  let people = 0; let total = 0;
  for (const r of body) {
    if (r.some((c) => /^\s*(grand\s+)?total\b/i.test(text(c)))) continue;
    const m = col >= 0 ? money(r[col]) : null;
    if (m !== null && m > 0) { people++; total += m; }
  }
  return { kind: "table", header, rows: body.map((r) => r.map(text)), people, total: Math.round(total * 100) / 100, amountCol: col >= 0 ? header[col] || `Column ${col + 1}` : null };
}

function parseCsv(t: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); out.push(row); }
  return out;
}

async function pdfImages(data: Blob, maxPages: number): Promise<ListImages> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()), wasmUrl: "/vendor/pdfjs/wasm/", useSystemFonts: true, enableXfa: false });
  const doc = await task.promise;
  const images: string[] = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1400 / page.getViewport({ scale: 1 }).width });
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvas: c, viewport: vp }).promise;
      images.push(c.toDataURL("image/jpeg", 0.85));
    }
    return { kind: "images", images, pages: doc.numPages };
  } finally { void task.destroy(); }
}

function blobUrl(data: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(data); });
}

/** Reads the list for counting (Excel, CSV) or for printing (PDF pages and photos as pictures). */
export async function readList(data: Blob, name: string, opts: { forPrint?: boolean } = {}): Promise<ListRead> {
  const k = listKind(name);
  try {
    if (k === "excel") {
      const mod = await import("read-excel-file/browser");
      const sheets = await mod.default(data);
      const first = sheets[0];
      if (!first || !(first.data || []).length) return { kind: "none", why: "The first sheet of this workbook is empty." };
      return summarizeRows(first.data as unknown[][]);
    }
    if (k === "csv") return summarizeRows(parseCsv(await data.text()));
    if (!opts.forPrint) return { kind: "none", why: k === "pdf" ? "A PDF list cannot be counted by ReqGen. Compare it by eye." : k === "image" ? "A photo of a list cannot be counted by ReqGen. Compare it by eye." : "This kind of file cannot be counted." };
    if (k === "pdf") return await pdfImages(data, 12);
    if (k === "image") return { kind: "images", images: [await blobUrl(data)], pages: 1 };
    return { kind: "none", why: "This kind of file cannot be printed here. Open it in ReqGen." };
  } catch {
    return { kind: "none", why: "The list could not be read. Open it in ReqGen and compare by eye." };
  }
}

/** Rows per printed A4 page of a table list. */
export const LIST_ROWS_PER_PAGE = 34;
export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out.length ? out : [[]];
}
