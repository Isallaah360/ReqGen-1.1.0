import { useEffect, useRef, useState } from "react";
import { Check, Download, Eye } from "lucide-react";
import { db, plainError } from "../lib/core";
import { saveAndOpen } from "../lib/files2";
import { kindWords, renderFile, viewKind } from "../lib/fileView";
import { fitDirect } from "../lib/directLetter";
import { canDownloadAll, recordPaperView, viewStamp, type PaperKind } from "../lib/paper";
import type { Preview } from "../lib/a4";
import { useApp } from "../App";
import { Body, Head, Note, toast, useNav } from "../ui";

/**
 * App 4.3.0 (A1): an attachment opens inside the app. Approving officers view only; the
 * Download button shows only for the Super Admin, the Auditor, Account Officers and the person
 * who uploaded the file.
 */
export type ViewFile = {
  bucket: "request-attachments" | "voucher-attachments";
  path: string;
  name: string;
  size?: number | null;
  requestId?: string | null;
  stage?: string | null;
  uploadedBy?: string | null;
};

export function FileScreen({ file, onViewed }: { file: ViewFile; onViewed?: (f: ViewFile) => void }) {
  const { me } = useApp();
  const host = useRef<HTMLDivElement>(null);
  const blob = useRef<Blob | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [err, setErr] = useState("");
  const viewed = useRef(onViewed);
  useEffect(() => { viewed.current = onViewed; });
  const mayDownload = canDownloadAll(me) || (!!file.uploadedBy && file.uploadedBy === me.id);

  useEffect(() => {
    let live = true;
    let cleanup: (() => void) | null = null;
    void (async () => {
      try {
        const { data, error } = await (await db()).storage.from(file.bucket).download(file.path);
        if (error || !data) throw new Error("The file could not be fetched. Check your connection and try again.");
        if (!live || !host.current) return;
        blob.current = data;
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        if (!live || !host.current) return;
        cleanup = await renderFile(host.current, data, file.name, { pdfWorker: "./pdfjs/pdf.worker.min.mjs", pdfWasm: "./pdfjs/wasm/", watermark: `${me.full_name || "ReqGen"}, ${viewStamp()}` });
        if (!live) { cleanup(); return; }
        setState("ready");
        viewed.current?.(file);
      } catch (e) {
        if (!live) return;
        setErr(plainError(e)); setState("error");
      }
    })();
    return () => { live = false; cleanup?.(); blob.current = null; };
  }, [file, me.full_name]);

  async function download() {
    if (!blob.current) return;
    try {
      await saveAndOpen(file.name, new Uint8Array(await blob.current.arrayBuffer()), blob.current.type || undefined);
      if (file.requestId) {
        await (await db()).from("request_history").insert({
          request_id: file.requestId, action_type: "Attachment Downloaded", comment: `${file.name} was downloaded by ${me.full_name} (${me.roleName}).`,
          to_stage: file.stage || null, actor_name: me.full_name, actor_role_key: me.role, actor_role_name: me.roleName, action_by: me.id,
        });
      }
    } catch (e) { toast(plainError(e), "er"); }
  }

  const kind = viewKind(file.name);
  return (
    <>
      <Head title={file.name} />
      <Body bar={mayDownload && state === "ready"} className="viewer-body">
        <p className="mu" style={{ margin: 0 }}>{kindWords(kind)}{file.size ? `, ${Math.max(1, Math.round(file.size / 1024)).toLocaleString("en-NG")} KB` : ""}{mayDownload ? "" : ". View only"}</p>
        {state === "loading" ? <p className="mu" role="status">Opening the file…</p> : null}
        {state === "error" ? <Note tone="er">{err}</Note> : null}
        <div ref={host} className="viewer-host" style={{ display: state === "error" ? "none" : undefined }} />
      </Body>
      {mayDownload && state === "ready" ? (
        <div className="bar">
          <button type="button" className="btn bs" onClick={() => void download()}><Download size={18} />Download</button>
        </div>
      ) : null}
    </>
  );
}

/**
 * App 4.3.0 (A3): the full request or voucher paper, read-only, on the screen. When it has been
 * drawn (all names, signatures and comments) the look is recorded and `onRead` runs.
 */
export function PaperScreen({ kind, id, label, build, onRead }: { kind: PaperKind; id: string; label: string; build: (p: Preview) => Promise<unknown>; onRead?: (id: string) => void }) {
  const { me } = useApp();
  const { pop } = useNav();
  const box = useRef<HTMLDivElement>(null);
  const fitRef = useRef<() => void>(() => undefined);
  const [html, setHtml] = useState<string | null>(null);
  const [direct, setDirect] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const read = useRef(onRead);
  useEffect(() => { read.current = onRead; });

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const p: Preview = {};
        await build(p);
        if (!live) return;
        if (!p.html) throw new Error("The paper could not be prepared.");
        setDirect(p.kind === "direct");
        setHtml(p.html);
      } catch (e) { if (live) setErr(plainError(e)); }
    })();
    return () => { live = false; };
  }, [build]);

  // fit each A4 page to the phone's width, wait for signatures, then record the look
  useEffect(() => {
    const el = box.current;
    if (!el || !html) return;
    // set once here (not by React), so a later re-render never redraws the paper and undoes the fit
    el.innerHTML = html;
    let live = true;
    const fit = () => {
      const w = el.clientWidth;
      el.querySelectorAll<HTMLElement>(".p4-page, .dl-sheet").forEach((pg) => { pg.style.zoom = String(Math.min(1, w / 794) * zoomRef.current); });
    };
    fitRef.current = fit;
    void (async () => {
      await Promise.all(Array.from(el.querySelectorAll("img")).map((im) => (im.complete ? Promise.resolve() : new Promise((ok) => { im.onload = im.onerror = () => ok(null); }))));
      if (!live) return;
      if (direct) el.querySelectorAll<HTMLElement>(".dl-sheet").forEach((pg) => fitDirect(pg));
      fit();
      await recordPaperView(kind, id, me.full_name);
      if (!live) return;
      setDone(true);
      read.current?.(id);
    })();
    window.addEventListener("resize", fit);
    return () => { live = false; window.removeEventListener("resize", fit); };
  }, [html, direct, kind, id, me.full_name]);

  return (
    <>
      <Head title={label} />
      <Body bar>
        <Note tone={done ? "ok" : "in"} icon={done ? <Check size={16} /> : <Eye size={16} />}>
          {done ? "Recorded: you have read the full paper." : kind === "voucher" ? "The full voucher with every signature. Read it before you act." : "The full request: the requester, every approving officer and the Director General, with their signatures and comments."}
        </Note>
        {err ? <Note tone="er">{err}</Note> : null}
        {!html && !err ? <p className="mu" role="status">Preparing the paper…</p> : null}
        <div ref={box} className={`paper-view${zoom > 1 ? " zoomed" : ""}`} hidden={!html} />
        {html ? (
          <div className="paper-zoom">
            <button type="button" aria-label="Smaller" disabled={zoom <= 1} onClick={() => { const z = Math.max(1, zoom - 0.5); zoomRef.current = z; setZoom(z); fitRef.current(); }}>&minus;</button>
            <button type="button" aria-label="Bigger" disabled={zoom >= 2.5} onClick={() => { const z = Math.min(2.5, zoom + 0.5); zoomRef.current = z; setZoom(z); fitRef.current(); }}>+</button>
          </div>
        ) : null}
      </Body>
      <div className="bar">
        <button type="button" className="btn bp" onClick={pop}>{done ? "I have read it" : "Close"}</button>
      </div>
    </>
  );
}
