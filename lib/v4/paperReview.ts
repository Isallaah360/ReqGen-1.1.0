"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

/**
 * ReqGen 6.4.0 (A3): before an Account Officer treats a request, or anyone generates, checks,
 * signs or pays a voucher, they open the full paper (every name, signature and comment) and look
 * at it. Each look is kept in reqgen_paper_views (database step v6_4_0.sql), so the button stays
 * open after a page refresh and the Auditor can see who looked, and when.
 */
export type PaperKind = "request" | "voucher";
export const PAPER_VIEWED_MESSAGE = "reqgen-paper-viewed";
export const PAPER_DENIED_MESSAGE = "reqgen-paper-denied";

/** The print page, opened read-only inside the viewer (no menu, no Print button). */
export function paperAddress(kind: PaperKind, id: string) {
  return kind === "request" ? `/requests/${id}/print?embedded=1&review=1` : `/payment-vouchers/${id}/print?embedded=1&review=1`;
}

/** true on a print page opened by the paper viewer. Client only. */
export function isReviewCopy(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("review") === "1" && window.parent !== window;
}

/** The print page tells the viewer that the whole paper has been drawn. */
export function tellViewerPaperShown(kind: PaperKind, id: string) {
  if (!isReviewCopy()) return;
  window.parent.postMessage({ type: PAPER_VIEWED_MESSAGE, kind, id }, window.location.origin);
}

/** The print page tells the viewer that this person may not open the paper. */
export function tellViewerPaperDenied(id: string) {
  if (!isReviewCopy()) return;
  window.parent.postMessage({ type: PAPER_DENIED_MESSAGE, kind: "request", id }, window.location.origin);
}

/** Record that I looked at this paper (best effort: a missing table never blocks the page). */
export async function recordPaperView(kind: PaperKind, id: string, viewerName: string | null) {
  const { error } = await supabase.from("reqgen_paper_views").insert({ kind, record_id: id, viewer_name: viewerName || null });
  return !error;
}

/** Which of these papers I have already looked at. */
export function usePaperViews(kind: PaperKind, ids: string[], userId: string | null | undefined) {
  const key = ids.slice().sort().join(",");
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [ready, setReady] = useState(false);
  const reload = useCallback(async () => {
    if (!userId || !key) { setSeen(new Set()); setReady(true); return; }
    const { data, error } = await supabase.from("reqgen_paper_views").select("record_id").eq("kind", kind).eq("viewed_by", userId).in("record_id", key.split(","));
    setSeen(new Set(error ? [] : ((data || []) as Array<{ record_id: string }>).map((r) => r.record_id)));
    setReady(true);
  }, [kind, key, userId]);
  useEffect(() => { queueMicrotask(() => { void reload(); }); }, [reload]);
  const mark = useCallback((id: string) => setSeen((old) => new Set(old).add(id)), []);
  return { seen, ready, mark, reload };
}
