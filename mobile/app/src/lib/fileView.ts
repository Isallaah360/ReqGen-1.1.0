/**
 * ReqGen 6.4.0 (app 4.3.0): view an attachment inside ReqGen, never as a download.
 *
 * Pictures, PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx) and text files are drawn
 * inside the page. Nothing here saves a file, opens another app or calls any server: the
 * bytes are fetched by the caller (Supabase Storage, with the person's own sign-in) and
 * handed in. All libraries are packed with ReqGen (no outside addresses, no trackers).
 *
 * THE SAME FILE is used by the website (lib/v4/fileView.ts) and the app
 * (mobile/app/src/lib/fileView.ts). The audit checks that the two copies are identical,
 * so change both together.
 *
 * Old formats (.doc, .xls, .ppt) cannot be drawn safely in a page: they show a note.
 */

export type ViewKind = "image" | "pdf" | "docx" | "xlsx" | "pptx" | "text" | "old" | "none";

export function viewKind(name: string, type?: string | null): ViewKind {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(ext) || /^image\//i.test(type || "")) return "image";
  if (ext === "pdf" || /pdf/i.test(type || "")) return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "xlsx" || ext === "xlsm") return "xlsx";
  if (ext === "pptx") return "pptx";
  if (ext === "txt" || ext === "csv") return "text";
  if (ext === "doc" || ext === "xls" || ext === "ppt") return "old";
  return "none";
}

/** Words for the header line ("PDF document", "Excel workbook"...). */
export function kindWords(k: ViewKind): string {
  return ({ image: "Picture", pdf: "PDF document", docx: "Word document", xlsx: "Excel workbook", pptx: "PowerPoint slides", text: "Text file", old: "Old Office file", none: "File" } as Record<ViewKind, string>)[k];
}

export type ViewOptions = {
  /** Address of pdf.worker.min.mjs packed with ReqGen (website: /vendor/pdfjs/, app: ./pdfjs/). */
  pdfWorker: string;
  /** Folder (ending in /) holding the pdf.js picture decoders packed with ReqGen. */
  pdfWasm: string;
  /** A faint line drawn over the file: who is viewing, and when. */
  watermark?: string;
};

const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

// ---- look (one style block, the same on the website and in the app) -----------------------------------
const STYLE_ID = "reqgen-fileview-style";
const CSS = `
.fv-host{position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;background:#E7EFF5;border-radius:14px;overflow:hidden}
.fv-scroll{position:relative;flex:1 1 auto;min-height:240px;overflow:auto;padding:14px;-webkit-overflow-scrolling:touch}
.fv-mark{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:3}
.fv-mark span{position:absolute;left:-20%;width:140%;transform:rotate(-24deg);color:rgba(20,97,133,.10);font:700 15px/1 system-ui,sans-serif;white-space:nowrap;letter-spacing:.04em;user-select:none}
.fv-note{margin:auto;max-width:420px;text-align:center;color:#0E4A66;font:500 15px/1.5 system-ui,sans-serif;padding:24px}
.fv-note b{display:block;font-size:17px;margin-bottom:6px}
.fv-img{display:block;margin:0 auto;max-width:100%;height:auto;border-radius:6px;background:#fff;-webkit-user-drag:none;user-select:none;-webkit-touch-callout:none}
.fv-page{position:relative;margin:0 auto 14px;background:#fff;border:1px solid #C9DCE8;border-radius:4px;box-shadow:0 1px 3px rgba(14,74,102,.12)}
.fv-page canvas{display:block;width:100%;height:100%;-webkit-touch-callout:none}
.fv-pno{text-align:center;color:#146185;font:600 12px/1 system-ui,sans-serif;margin:-6px 0 12px}
.fv-scroll>*:not(.fv-docx){zoom:var(--fvz,1)}
.fv-docx{zoom:calc(var(--fvfit,1) * var(--fvz,1))}
.fv-zoom{position:absolute;right:10px;bottom:10px;z-index:4;display:flex;gap:8px}
.fv-zoom button{width:44px;height:44px;border-radius:999px;border:1px solid #9FC6DA;background:#fff;color:#0E4A66;font:700 22px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 1px 3px rgba(14,74,102,.18)}
.fv-zoom button:disabled{opacity:.45}
.fv-docx .docx-wrapper{background:transparent!important;padding:0!important}
.fv-docx .docx-wrapper>section.docx{box-shadow:0 1px 3px rgba(14,74,102,.12)!important;margin:0 auto 14px!important}
.fv-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}
.fv-tabs button{min-height:40px;padding:0 14px;border-radius:999px;border:1px solid #9FC6DA;background:#fff;color:#0E4A66;font:600 14px/1 system-ui,sans-serif;cursor:pointer}
.fv-tabs button[aria-pressed=true]{background:#146185;border-color:#146185;color:#fff}
.fv-table-wrap{overflow:auto;background:#fff;border:1px solid #C9DCE8;border-radius:8px}
.fv-table{border-collapse:collapse;font:400 13px/1.35 system-ui,sans-serif;color:#0E4A66;min-width:100%}
.fv-table th,.fv-table td{border:1px solid #DCE8F0;padding:5px 8px;white-space:nowrap;text-align:left;vertical-align:top}
.fv-table thead th{position:sticky;top:0;background:#F2F7FA;color:#146185;font-weight:700;z-index:1}
.fv-table tbody th{background:#F2F7FA;color:#146185;font-weight:600;text-align:right;position:sticky;left:0}
.fv-table td.n{text-align:right;font-variant-numeric:tabular-nums}
.fv-cut{color:#7C4B03;font:600 13px/1.4 system-ui,sans-serif;margin:8px 2px 0}
.fv-slide{position:relative;margin:0 auto 6px;background:#fff;border:1px solid #C9DCE8;border-radius:4px;overflow:hidden;container-type:inline-size;box-shadow:0 1px 3px rgba(14,74,102,.12)}
.fv-slide .b{position:absolute;display:flex;flex-direction:column;overflow:hidden;color:#0E4A66;font-family:system-ui,sans-serif;line-height:1.15}
.fv-slide .b.mid{justify-content:center}.fv-slide .b.bot{justify-content:flex-end}
.fv-slide .b p{margin:0 0 .25em;overflow-wrap:anywhere}
.fv-slide img{position:absolute;object-fit:contain;-webkit-user-drag:none;user-select:none}
.fv-slide table{position:absolute;border-collapse:collapse;font-family:system-ui,sans-serif;color:#0E4A66}
.fv-slide table td{border:1px solid #9FC6DA;padding:.3em .5em;vertical-align:top}
.fv-sno{text-align:center;color:#146185;font:600 12px/1 system-ui,sans-serif;margin:0 0 14px}
.fv-text{margin:0;background:#fff;border:1px solid #C9DCE8;border-radius:8px;padding:14px;color:#0E4A66;font:400 14px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
`;

function ensureStyle() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function note(scroll: HTMLElement, title: string, line: string) {
  const n = el("div", "fv-note");
  n.append(el("b", undefined, title), document.createTextNode(line));
  scroll.replaceChildren(n);
}

/**
 * Draw `data` (the file's bytes) inside `host`. Returns a clean-up to call when the viewer closes.
 * Throws a plain-words Error when the file cannot be read.
 */
export async function renderFile(host: HTMLElement, data: Blob, name: string, opt: ViewOptions): Promise<() => void> {
  ensureStyle();
  const cleanups: Array<() => void> = [];
  host.replaceChildren();
  host.classList.add("fv-host");
  const scroll = el("div", "fv-scroll");
  host.appendChild(scroll);
  // No "save picture" menu on long-press or right-click inside the viewer.
  const noMenu = (e: Event) => e.preventDefault();
  host.addEventListener("contextmenu", noMenu);
  cleanups.push(() => host.removeEventListener("contextmenu", noMenu));
  if (opt.watermark) {
    const m = el("div", "fv-mark");
    for (let i = 0; i < 14; i++) {
      const s = el("span", undefined, `${opt.watermark}     ${opt.watermark}     ${opt.watermark}`);
      s.style.top = `${i * 140 - 60}px`;
      m.appendChild(s);
    }
    host.appendChild(m);
  }
  const done = () => { cleanups.splice(0).reverse().forEach((f) => { try { f(); } catch { /* closing anyway */ } }); };

  const kind = viewKind(name, data.type);
  try {
    if (kind === "image") await drawImage(scroll, data, cleanups);
    else if (kind === "pdf") await drawPdf(scroll, data, opt, cleanups);
    else if (kind === "docx") await drawDocx(scroll, data, cleanups);
    else if (kind === "xlsx") await drawXlsx(scroll, data);
    else if (kind === "pptx") await drawPptx(scroll, data, cleanups);
    else if (kind === "text") { const pre = el("pre", "fv-text"); pre.textContent = (await data.text()).slice(0, 400_000); scroll.replaceChildren(pre); }
    else if (kind === "old") note(scroll, "This old Office file cannot be shown here.", "ReqGen cannot show files saved as .doc, .xls or .ppt (Office 2003 and older). Ask the sender to attach it again as PDF, .docx, .xlsx or .pptx.");
    else note(scroll, "This kind of file cannot be shown here.", "ReqGen shows pictures, PDF, Word, Excel, PowerPoint and text files.");
    if (["image", "pdf", "docx", "xlsx", "pptx"].includes(kind)) zoomButtons(host, scroll);
  } catch (e) {
    done();
    if (typeof console !== "undefined") console.warn("ReqGen file viewer:", e instanceof Error ? e.message : e);
    throw new Error(e instanceof Error && /password|encrypt/i.test(e.message) ? "This file is locked with a password, so it cannot be shown." : "This file could not be shown. It may be damaged or saved in a form ReqGen cannot read.");
  }
  return done;
}

// ---- bigger and smaller (phones cannot always pinch inside the app) -----------------------------------
const STEPS = [1, 1.5, 2, 3];
function zoomButtons(host: HTMLElement, scroll: HTMLElement) {
  let at = 0;
  const bar = el("div", "fv-zoom");
  const less = el("button", undefined, "\u2212"); less.type = "button"; less.setAttribute("aria-label", "Smaller");
  const more = el("button", undefined, "+"); more.type = "button"; more.setAttribute("aria-label", "Bigger");
  const set = (n: number) => {
    at = Math.max(0, Math.min(STEPS.length - 1, n));
    scroll.style.setProperty("--fvz", String(STEPS[at]));
    less.disabled = at === 0; more.disabled = at === STEPS.length - 1;
  };
  less.onclick = () => set(at - 1); more.onclick = () => set(at + 1);
  bar.append(less, more);
  host.appendChild(bar);
  set(0);
}

// ---- pictures ------------------------------------------------------------------------------------------
async function drawImage(scroll: HTMLElement, data: Blob, cleanups: Array<() => void>) {
  const url = URL.createObjectURL(data);
  cleanups.push(() => URL.revokeObjectURL(url));
  const img = el("img", "fv-img");
  img.alt = "Attachment";
  img.draggable = false;
  img.src = url;
  await img.decode().catch(() => { throw new Error("bad picture"); });
  scroll.replaceChildren(img);
}

// ---- PDF (pdf.js, pages drawn as they scroll into view) ----------------------------------------------
async function drawPdf(scroll: HTMLElement, data: Blob, opt: ViewOptions, cleanups: Array<() => void>) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = opt.pdfWorker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()), wasmUrl: opt.pdfWasm, useSystemFonts: true, enableXfa: false });
  const doc = await task.promise;
  cleanups.push(() => { void task.destroy(); });
  scroll.replaceChildren();
  const width = Math.max(260, Math.min(900, scroll.clientWidth - 28));
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const drawn = new Set<number>();
  const pages: HTMLElement[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp1 = page.getViewport({ scale: 1 });
    const box = el("div", "fv-page");
    box.style.width = `${width}px`;
    box.style.height = `${Math.round((width * vp1.height) / vp1.width)}px`;
    box.dataset.n = String(n);
    pages.push(box);
    scroll.append(box, el("div", "fv-pno", `Page ${n} of ${doc.numPages}`));
  }
  const draw = async (n: number) => {
    if (drawn.has(n)) return;
    drawn.add(n);
    const page = await doc.getPage(n);
    const scale = (width / page.getViewport({ scale: 1 }).width) * ratio;
    const vp = page.getViewport({ scale });
    const c = el("canvas");
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    await page.render({ canvas: c, viewport: vp }).promise;
    pages[n - 1].replaceChildren(c);
  };
  if (typeof IntersectionObserver === "function") {
    const io = new IntersectionObserver((list) => {
      list.forEach((x) => { if (x.isIntersecting) void draw(Number((x.target as HTMLElement).dataset.n)).catch(() => undefined); });
    }, { root: scroll, rootMargin: "600px 0px" });
    pages.forEach((p) => io.observe(p));
    cleanups.push(() => io.disconnect());
  }
  await draw(1);
}

// ---- Word (.docx) --------------------------------------------------------------------------------------
async function drawDocx(scroll: HTMLElement, data: Blob, cleanups: Array<() => void>) {
  const { renderAsync } = await import("docx-preview");
  const body = el("div", "fv-docx");
  const style = el("div");
  scroll.replaceChildren(style, body);
  await renderAsync(data, body, style, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true, useBase64URL: true, renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, experimental: false, ignoreFonts: true, className: "docx" });
  // Pages keep their real A4 width; on a narrow screen the whole document is shrunk to fit.
  const fit = () => {
    body.style.setProperty("--fvfit", "1");
    const page = body.querySelector<HTMLElement>("section.docx");
    const want = scroll.clientWidth - 28;
    if (page && page.offsetWidth > want) body.style.setProperty("--fvfit", String(Math.max(0.3, want / page.offsetWidth)));
  };
  fit();
  window.addEventListener("resize", fit);
  cleanups.push(() => window.removeEventListener("resize", fit));
}

// ---- Excel (.xlsx) -------------------------------------------------------------------------------------
const MAX_ROWS = 2000;
const MAX_COLS = 60;

function colName(i: number) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function cellText(v: unknown): { t: string; num: boolean } {
  if (v == null) return { t: "", num: false };
  if (v instanceof Date) return { t: isNaN(v.getTime()) ? "" : v.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), num: false };
  if (typeof v === "number") return { t: Number.isInteger(v) || Math.abs(v) >= 1e15 ? String(v) : String(Math.round(v * 100) / 100), num: true };
  if (typeof v === "boolean") return { t: v ? "TRUE" : "FALSE", num: false };
  return { t: String(v), num: false };
}

async function drawXlsx(scroll: HTMLElement, data: Blob) {
  const mod = await import("read-excel-file/browser");
  const sheets = await mod.default(data);
  scroll.replaceChildren();
  if (!sheets.length) { note(scroll, "This workbook is empty.", ""); return; }
  const tabs = el("div", "fv-tabs");
  const area = el("div");
  const show = (i: number) => {
    Array.from(tabs.children).forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
    const rows = (sheets[i].data || []) as unknown[][];
    const cols = Math.min(MAX_COLS, rows.reduce((m, r) => Math.max(m, r.length), 0));
    const wrap = el("div", "fv-table-wrap");
    const t = el("table", "fv-table");
    const head = el("thead");
    const hr = el("tr");
    hr.appendChild(el("th"));
    for (let c = 0; c < cols; c++) hr.appendChild(el("th", undefined, colName(c)));
    head.appendChild(hr);
    const tb = el("tbody");
    rows.slice(0, MAX_ROWS).forEach((r, ri) => {
      const tr = el("tr");
      tr.appendChild(el("th", undefined, String(ri + 1)));
      for (let c = 0; c < cols; c++) {
        const { t: txt, num } = cellText(r[c]);
        tr.appendChild(el("td", num ? "n" : undefined, txt));
      }
      tb.appendChild(tr);
    });
    t.append(head, tb);
    wrap.appendChild(t);
    area.replaceChildren(wrap);
    if (!rows.length) area.replaceChildren(el("p", "fv-cut", "This sheet is empty."));
    else if (rows.length > MAX_ROWS || rows.some((r) => r.length > MAX_COLS)) area.appendChild(el("p", "fv-cut", `Showing the first ${Math.min(rows.length, MAX_ROWS).toLocaleString("en-NG")} rows and ${cols} columns.`));
  };
  sheets.forEach((s, i) => {
    const b = el("button", undefined, s.sheet || `Sheet ${i + 1}`);
    b.type = "button";
    b.onclick = () => show(i);
    tabs.appendChild(b);
  });
  if (sheets.length > 1) scroll.appendChild(tabs);
  scroll.appendChild(area);
  show(0);
}

// ---- PowerPoint (.pptx): text, pictures and tables in their places -------------------------------------
type Box = { x: number; y: number; w: number; h: number };
type Map2 = (b: Box) => Box;

function kids(e: Element | null | undefined, name: string): Element[] {
  return e ? Array.from(e.children).filter((c) => c.localName === name) : [];
}
function kid(e: Element | null | undefined, name: string): Element | null {
  return kids(e, name)[0] || null;
}
function num(e: Element | null, a: string): number {
  return Number(e?.getAttribute(a) || 0) || 0;
}
function xfrmBox(x: Element | null): Box | null {
  if (!x) return null;
  const off = kid(x, "off"); const ext = kid(x, "ext");
  if (!off || !ext) return null;
  return { x: num(off, "x"), y: num(off, "y"), w: num(ext, "cx"), h: num(ext, "cy") };
}
type Rel = { id: string; type: string; target: string };
function relList(xml: string | null, base: string): Rel[] {
  if (!xml) return [];
  const d = new DOMParser().parseFromString(xml, "application/xml");
  const out: Rel[] = [];
  Array.from(d.getElementsByTagName("Relationship")).forEach((r) => {
    const id = r.getAttribute("Id"); const target = r.getAttribute("Target") || "";
    if (!id || r.getAttribute("TargetMode") === "External") return;
    const parts = (target.startsWith("/") ? target.slice(1) : base + target).split("/");
    const path: string[] = [];
    parts.forEach((p) => { if (p === "..") path.pop(); else if (p && p !== ".") path.push(p); });
    out.push({ id, type: r.getAttribute("Type") || "", target: path.join("/") });
  });
  return out;
}
function relMap(xml: string | null, base: string): Map<string, string> {
  return new Map(relList(xml, base).map((r) => [r.id, r.target]));
}
const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);
const relsOf = (p: string) => `${dirOf(p)}_rels/${p.slice(dirOf(p).length)}.rels`;

/** Placeholders (title, body...) keep their place on the slide layout or master, not on the slide. */
type PhInfo = { box: Box | null; anchor: string | null };
function placeholders(doc: Document | null): { byIdx: Map<string, PhInfo>; byType: Map<string, PhInfo> } {
  const byIdx = new Map<string, PhInfo>(); const byType = new Map<string, PhInfo>();
  if (!doc) return { byIdx, byType };
  Array.from(doc.getElementsByTagNameNS("*", "sp")).forEach((sp) => {
    const ph = sp.getElementsByTagNameNS("*", "ph")[0];
    if (!ph) return;
    const info: PhInfo = { box: xfrmBox(kid(kid(sp, "spPr"), "xfrm")), anchor: kid(kid(sp, "txBody"), "bodyPr")?.getAttribute("anchor") || null };
    const idx = ph.getAttribute("idx"); const type = ph.getAttribute("type") || "body";
    if (idx && !byIdx.has(idx)) byIdx.set(idx, info);
    if (!byType.has(type)) byType.set(type, info);
  });
  return { byIdx, byType };
}

async function drawPptx(scroll: HTMLElement, data: Blob, cleanups: Array<() => void>) {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await data.arrayBuffer());
  const read = async (p: string) => (zip.file(p) ? await zip.file(p)!.async("string") : null);
  const presXml = await read("ppt/presentation.xml");
  if (!presXml) throw new Error("not a pptx");
  const pres = new DOMParser().parseFromString(presXml, "application/xml");
  const sz = pres.getElementsByTagNameNS("*", "sldSz")[0];
  const SW = num(sz, "cx") || 12192000; const SH = num(sz, "cy") || 6858000;
  const presRels = relMap(await read("ppt/_rels/presentation.xml.rels"), "ppt/");
  const ids = Array.from(pres.getElementsByTagNameNS("*", "sldId")).map((s) => s.getAttributeNS(NS_R, "id") || s.getAttribute("r:id") || "");
  const slides = ids.map((id) => presRels.get(id)).filter((p): p is string => !!p);
  const urls: string[] = [];
  cleanups.push(() => urls.forEach((u) => URL.revokeObjectURL(u)));
  scroll.replaceChildren();
  const width = Math.max(260, Math.min(900, scroll.clientWidth - 28));
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
  const cqw = (pt: number) => `${((pt / (SW / 12700)) * 100).toFixed(3)}cqw`;

  for (let i = 0; i < slides.length; i++) {
    const path = slides[i];
    const xml = await read(path);
    if (!xml) continue;
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const dir = dirOf(path);
    const slideRels = relList(await read(relsOf(path)), dir);
    const rels = new Map(slideRels.map((r) => [r.id, r.target]));
    const layoutPath = slideRels.find((r) => /slideLayout$/.test(r.type))?.target || "";
    const layoutXml = layoutPath ? await read(layoutPath) : null;
    const layout = layoutXml ? new DOMParser().parseFromString(layoutXml, "application/xml") : null;
    const masterPath = layoutPath ? relList(await read(relsOf(layoutPath)), dirOf(layoutPath)).find((r) => /slideMaster$/.test(r.type))?.target || "" : "";
    const masterXml = masterPath ? await read(masterPath) : null;
    const master = masterXml ? new DOMParser().parseFromString(masterXml, "application/xml") : null;
    const lph = placeholders(layout); const mph = placeholders(master);
    const styleSz = (name: string) => num(master?.getElementsByTagNameNS("*", name)[0]?.getElementsByTagNameNS("*", "lvl1pPr")[0]?.getElementsByTagNameNS("*", "defRPr")[0] || null, "sz") / 100;
    const titleSz = styleSz("titleStyle") || 40; const bodySz = styleSz("bodyStyle") || 24;
    const findPh = (sp: Element): (PhInfo & { title: boolean; centre: boolean }) | null => {
      const ph = sp.getElementsByTagNameNS("*", "ph")[0];
      if (!ph) return null;
      const idx = ph.getAttribute("idx"); const type = ph.getAttribute("type") || "body";
      const title = type === "title" || type === "ctrTitle";
      // a layout placeholder without its own place takes the master's place for the same kind
      const masterHit = mph.byType.get(type) || (title ? mph.byType.get("title") : mph.byType.get("body"));
      const layoutHit = (idx && lph.byIdx.get(idx)) || lph.byType.get(type) || (title ? lph.byType.get("title") : null);
      const box = layoutHit?.box || masterHit?.box || null;
      const anchor = layoutHit?.anchor || masterHit?.anchor || null;
      return { box, anchor, title, centre: type === "ctrTitle" || type === "subTitle" };
    };
    const slide = el("div", "fv-slide");
    slide.style.width = `${width}px`;
    slide.style.aspectRatio = `${SW} / ${SH}`;
    const place = (n: HTMLElement, b: Box) => { n.style.left = pct(b.x, SW); n.style.top = pct(b.y, SH); n.style.width = pct(b.w, SW); n.style.height = pct(b.h, SH); };

    const paragraphs = (txBody: Element | null, into: HTMLElement, defSize = 18, defBold = false) => {
      kids(txBody, "p").forEach((p) => {
        const para = el("p");
        const algn = kid(p, "pPr")?.getAttribute("algn");
        if (algn === "ctr") para.style.textAlign = "center"; else if (algn === "r") para.style.textAlign = "right";
        Array.from(p.children).forEach((r) => {
          if (r.localName === "br") { para.appendChild(el("br")); return; }
          if (r.localName !== "r" && r.localName !== "fld") return;
          const t = kid(r, "t")?.textContent || "";
          if (!t) return;
          const s = el("span", undefined, t);
          const pr = kid(r, "rPr");
          const size = num(pr, "sz");
          s.style.fontSize = cqw(size ? size / 100 : defSize);
          if (pr?.getAttribute("b") === "1" || (defBold && pr?.getAttribute("b") !== "0")) s.style.fontWeight = "700";
          if (pr?.getAttribute("i") === "1") s.style.fontStyle = "italic";
          const clr = pr?.getElementsByTagNameNS(NS_A, "srgbClr")[0]?.getAttribute("val");
          if (clr && /^[0-9a-f]{6}$/i.test(clr) && !/^(000000|FFFFFF)$/i.test(clr)) s.style.color = `#${clr}`;
          para.appendChild(s);
        });
        if (!para.childNodes.length) para.appendChild(el("br"));
        into.appendChild(para);
      });
    };

    const walk = async (tree: Element, map: Map2) => {
      for (const n of Array.from(tree.children)) {
        if (n.localName === "sp") {
          const tx = kid(n, "txBody");
          if (!tx || !(tx.textContent || "").trim()) continue;
          const ph = findPh(n);
          const b0 = xfrmBox(kid(kid(n, "spPr"), "xfrm")) || ph?.box || null;
          if (!b0) continue;
          const box = el("div", "b");
          const anchor = kid(tx, "bodyPr")?.getAttribute("anchor") || ph?.anchor || (ph?.title ? "ctr" : null);
          if (anchor === "ctr") box.classList.add("mid"); else if (anchor === "b") box.classList.add("bot");
          place(box, map(b0));
          if (ph && !ph.title) box.style.padding = "0.6cqw 1cqw";
          paragraphs(tx, box, ph ? (ph.title ? titleSz : bodySz) : 18, !!ph?.title);
          if (ph?.centre) box.querySelectorAll("p").forEach((p) => { if (!p.style.textAlign) p.style.textAlign = "center"; });
          slide.appendChild(box);
        } else if (n.localName === "pic") {
          const b0 = xfrmBox(kid(kid(n, "spPr"), "xfrm"));
          const blip = n.getElementsByTagNameNS(NS_A, "blip")[0];
          const target = rels.get(blip?.getAttributeNS(NS_R, "embed") || "");
          const f = target ? zip.file(target) : null;
          if (!b0 || !f || !/\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(target || "")) continue;
          const bytes = await f.async("blob");
          const url = URL.createObjectURL(/\.svg$/i.test(target || "") ? new Blob([bytes], { type: "image/svg+xml" }) : bytes);
          urls.push(url);
          const img = el("img");
          img.alt = ""; img.draggable = false; img.src = url;
          place(img, map(b0));
          slide.appendChild(img);
        } else if (n.localName === "grpSp") {
          const gx = kid(kid(n, "grpSpPr"), "xfrm");
          const g = xfrmBox(gx);
          const chOff = kid(gx, "chOff"); const chExt = kid(gx, "chExt");
          if (g && chOff && chExt && num(chExt, "cx") && num(chExt, "cy")) {
            const cx = num(chOff, "x"), cy = num(chOff, "y"), kx = g.w / num(chExt, "cx"), ky = g.h / num(chExt, "cy");
            await walk(n, (b) => map({ x: g.x + (b.x - cx) * kx, y: g.y + (b.y - cy) * ky, w: b.w * kx, h: b.h * ky }));
          } else await walk(n, map);
        } else if (n.localName === "graphicFrame") {
          const b0 = xfrmBox(kid(n, "xfrm"));
          const tbl = n.getElementsByTagNameNS(NS_A, "tbl")[0];
          if (!b0 || !tbl) continue;
          const t = el("table");
          place(t, map(b0));
          t.style.height = "auto";
          kids(tbl, "tr").forEach((r) => {
            const tr = el("tr");
            kids(r, "tc").forEach((c) => {
              if (c.getAttribute("hMerge") === "1" || c.getAttribute("vMerge") === "1") return;
              const td = el("td");
              const span = Number(c.getAttribute("gridSpan") || 1); if (span > 1) td.colSpan = span;
              const rs = Number(c.getAttribute("rowSpan") || 1); if (rs > 1) td.rowSpan = rs;
              paragraphs(kid(c, "txBody"), td);
              tr.appendChild(td);
            });
            t.appendChild(tr);
          });
          slide.appendChild(t);
        }
      }
    };
    const tree = doc.getElementsByTagNameNS("*", "spTree")[0];
    if (tree) await walk(tree, (b) => b);
    scroll.append(slide, el("div", "fv-sno", `Slide ${i + 1} of ${slides.length}`));
  }
  if (!slides.length) note(scroll, "This presentation has no slides.", "");
}
