import { useCallback, useEffect, useState } from "react";
import { db } from "./core";
import type { Me } from "./data";

/**
 * App 4.3.0 (A1 and A3), the same rules as the website 6.4.0:
 *  - attachments open inside the app; only the Super Admin, the Auditor, Account Officers and the
 *    person who uploaded a file may download it;
 *  - the full request (or voucher) paper is read before Treat, Generate, Check, Sign or Pay. Each
 *    look is kept in reqgen_paper_views, so it is remembered on the website too.
 */
export type PaperKind = "request" | "voucher";

const DOWNLOAD_POSITIONS = ["auditor", "account", "accounts", "accountofficer"];
const plain = (k: string | null | undefined) => String(k || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/\d+$/, "");

export function canDownloadAll(me: Me): boolean {
  if (me.systemAccount === "superadmin") return true;
  return [me.role, ...me.positions.map((p) => p.key)].some((k) => DOWNLOAD_POSITIONS.includes(plain(k)));
}

export async function recordPaperView(kind: PaperKind, id: string, name: string | null) {
  const { error } = await (await db()).from("reqgen_paper_views").insert({ kind, record_id: id, viewer_name: name || null });
  return !error;
}

/** Which of these papers I have read. */
export function usePaperViews(kind: PaperKind, ids: string[], meId: string) {
  const key = ids.slice().sort().join(",");
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [ready, setReady] = useState(false);
  const reload = useCallback(async () => {
    if (!key) { setSeen(new Set()); setReady(true); return; }
    const { data, error } = await (await db()).from("reqgen_paper_views").select("record_id").eq("kind", kind).eq("viewed_by", meId).in("record_id", key.split(","));
    setSeen(new Set(error ? [] : ((data || []) as Array<{ record_id: string }>).map((r) => r.record_id)));
    setReady(true);
  }, [kind, key, meId]);
  useEffect(() => { void reload(); }, [reload]);
  const mark = useCallback((id: string) => setSeen((old) => new Set(old).add(id)), []);
  return { seen, ready, mark, reload };
}

/** 12-hour time for the faint line drawn over a viewed file. */
export function viewStamp() {
  return new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).replace(/(\d) ?([ap])m\b/i, (_m, d, x) => `${d} ${x.toUpperCase()}M`);
}
