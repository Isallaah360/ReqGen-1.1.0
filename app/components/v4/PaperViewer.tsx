"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "./Modal";
import { Notice } from "./ui";
import { PAPER_DENIED_MESSAGE, PAPER_VIEWED_MESSAGE, paperAddress, recordPaperView, type PaperKind } from "@/lib/v4/paperReview";

/**
 * ReqGen 6.4.0 (A3): the full request or voucher paper, read-only, inside the page. When the paper
 * has been drawn (all names, signatures and comments) the look is recorded and `onViewed` runs.
 */
export default function PaperViewer({ paper, onClose, onViewed, viewerName }: {
  paper: { kind: PaperKind; id: string; label: string } | null;
  onClose: () => void;
  onViewed: (kind: PaperKind, id: string) => void;
  viewerName: string | null;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [shown, setShown] = useState(false);
  const [denied, setDenied] = useState(false);
  const viewedRef = useRef(onViewed);
  const nameRef = useRef(viewerName);
  useEffect(() => { viewedRef.current = onViewed; nameRef.current = viewerName; });

  // keyed on the paper's kind and id (not the object, which the parent makes anew on each render)
  const kind = paper?.kind || null;
  const id = paper?.id || null;
  useEffect(() => {
    if (!kind || !id) return;
    queueMicrotask(() => { setShown(false); setDenied(false); });
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const d = e.data as { type?: string; kind?: string; id?: string } | null;
      if (d && d.type === PAPER_DENIED_MESSAGE && d.id === id) { setDenied(true); return; }
      if (!d || d.type !== PAPER_VIEWED_MESSAGE || d.kind !== kind || d.id !== id) return;
      setShown(true);
      void recordPaperView(kind, id, nameRef.current).finally(() => viewedRef.current(kind, id));
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [kind, id]);

  return (
    <Modal
      open={!!paper}
      full
      title={paper?.label || "Paper"}
      sub={paper?.kind === "voucher" ? "The full voucher with every signature. Read it before you act." : "The full request with the requester, every approving officer, their signatures and comments. Read it before you act."}
      onClose={onClose}
      footer={<button type="button" className="v4-btn v4-btn-primary" onClick={onClose}>{shown ? "I have read it" : "Close"}</button>}
    >
      {paper ? (
        <>
          {shown ? <Notice tone="green">Recorded: you have opened the full paper.</Notice> : null}
          {denied ? <Notice tone="amber" title="You cannot open this request.">Only the people on its route and its Account Officer can read it. Ask its Account Officer to make the voucher, or ask the Super Admin to route it to you.</Notice> : null}
          <iframe
            ref={frame}
            title={paper.label}
            src={paperAddress(paper.kind, paper.id)}
            style={{ flex: "1 1 auto", minHeight: 420, width: "100%", border: "1px solid var(--v4-line-2)", borderRadius: 14, background: "#E7EFF5" }}
          />
        </>
      ) : null}
    </Modal>
  );
}
