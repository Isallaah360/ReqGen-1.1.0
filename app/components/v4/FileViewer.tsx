"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "./Modal";
import Icon from "./Icon";
import { Notice } from "./ui";
import { supabase } from "@/lib/supabaseClient";
import { kindWords, renderFile, viewKind } from "@/lib/v4/fileView";

/**
 * ReqGen 6.4.0 (A1): an attachment opens INSIDE ReqGen. Approving officers view only.
 * The Download button shows only when `canDownload` is true (Super Admin, Auditor,
 * Account Officers, and the person who uploaded the file). The file never opens in a new
 * tab, so the browser's own save button is never offered.
 */
export type ViewFile = {
  bucket: "request-attachments" | "voucher-attachments";
  path: string;
  name: string;
  size?: number | null;
  /** The request it belongs to: downloads are written to the request's history. */
  requestId?: string | null;
  stage?: string | null;
  /** Who uploaded it: that person may always download their own file. */
  uploadedBy?: string | null;
};

function stamp() {
  return new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).replace(/(\d) ?([ap])m\b/i, (_m, d, x) => `${d} ${x.toUpperCase()}M`);
}

export default function FileViewer({ file, onClose, onViewed, canDownload, viewer }: {
  file: ViewFile | null;
  onClose: () => void;
  /** Called once the file has been drawn: it counts as opened for "I have checked it". */
  onViewed?: (f: ViewFile) => void;
  canDownload: boolean;
  viewer: { id: string; name: string; role?: string | null };
}) {
  const host = useRef<HTMLDivElement>(null);
  const blob = useRef<Blob | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [err, setErr] = useState("");
  const viewedRef = useRef(onViewed);
  useEffect(() => { viewedRef.current = onViewed; });

  useEffect(() => {
    if (!file) return;
    let live = true;
    let cleanup: (() => void) | null = null;
    queueMicrotask(async () => {
      setState("loading"); setErr("");
      const { data, error } = await supabase.storage.from(file.bucket).download(file.path);
      if (!live) return;
      if (error || !data) { setState("error"); setErr("The file could not be fetched. Check your connection and try again."); return; }
      blob.current = data;
      // wait one frame so the box has its size
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      if (!live || !host.current) return;
      try {
        cleanup = await renderFile(host.current, data, file.name, {
          pdfWorker: "/vendor/pdfjs/pdf.worker.min.mjs",
          pdfWasm: "/vendor/pdfjs/wasm/",
          watermark: `${viewer.name || "ReqGen"}, ${stamp()}`,
        });
        if (!live) { cleanup(); return; }
        setState("ready");
        viewedRef.current?.(file);
      } catch (e) {
        if (!live) return;
        setState("error"); setErr(e instanceof Error ? e.message : "This file could not be shown.");
      }
    });
    return () => { live = false; cleanup?.(); blob.current = null; };
  }, [file, viewer.name]);

  function download() {
    if (!file || !blob.current) return;
    const url = URL.createObjectURL(blob.current);
    const a = document.createElement("a");
    a.href = url; a.download = file.name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (file.requestId) {
      void supabase.from("request_history").insert({
        request_id: file.requestId, action_type: "Attachment Downloaded",
        comment: `${file.name} was downloaded by ${viewer.name || "officer"}${viewer.role ? ` (${viewer.role})` : ""}.`,
        to_stage: file.stage || null, actor_name: viewer.name || null, actor_role_name: viewer.role || null, action_by: viewer.id,
      }).then(() => undefined); // a query runs only when it is awaited or then-ed
    }
  }

  const kind = file ? viewKind(file.name) : "none";
  return (
    <Modal
      open={!!file}
      full
      title={file?.name || "Attachment"}
      sub={<>{kindWords(kind)}{file?.size ? `, ${Math.max(1, Math.round(file.size / 1024)).toLocaleString("en-NG")} KB` : ""}{canDownload ? "" : ". View only"}</>}
      onClose={onClose}
      footer={
        <>
          {canDownload ? <button type="button" className="v4-btn v4-btn-secondary" onClick={download} disabled={state !== "ready"}><Icon name="download" />Download</button> : null}
          <button type="button" className="v4-btn v4-btn-primary" onClick={onClose}>Close</button>
        </>
      }
    >
      {state === "loading" ? <p className="v4-muted" role="status" style={{ textAlign: "center" }}>Opening the file…</p> : null}
      {state === "error" ? <Notice tone="red">{err}</Notice> : null}
      <div ref={host} style={{ display: state === "error" ? "none" : "flex", flex: "1 1 auto", minHeight: 0, flexDirection: "column" }} />
    </Modal>
  );
}
