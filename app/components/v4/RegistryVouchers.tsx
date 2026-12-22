"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { ageDaysOf, ageText } from "@/lib/v4/registry";
import { remindVoucher } from "@/app/components/v4/useVouchers";
import Icon from "@/app/components/v4/Icon";
import { Chip, Notice, Pager, Skeleton } from "@/app/components/v4/ui";

/**
 * 6.4.1: Registry › Request Tracking › Payment vouchers waiting. Numbers, steps and people only:
 * the database (reqgen_registry_voucher_tracking) never returns amounts or payees to Registry.
 */
export type VTrack = { id: string; voucher_no: string; voucher_kind: string; section: string; status: string; step: string; holder_id: string | null; holder_name: string; waiting_since: string | null; last_reminder: string | null };
const PAGE = 8;

export default function RegistryVouchers({ now }: { now: number }) {
  const [rows, setRows] = useState<VTrack[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "green" | "red" | "amber"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("reqgen_registry_voucher_tracking");
    if (e) { setError(/does not exist|could not find/i.test(e.message) ? "Voucher tracking needs the database step v6_4_1_registry_watch.sql." : e.message); setRows([]); return; }
    setError(null); setRows((data || []) as VTrack[]);
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function remind(v: VTrack) {
    setBusy(v.id); setMsg(null);
    const res = await remindVoucher(v.id);
    setBusy(null);
    setMsg(res.error ? { tone: res.error.includes("minute") ? "amber" : "red", text: `${v.voucher_no}: ${res.error}` } : { tone: "green", text: `${v.voucher_no}: reminder sent to ${res.sentTo || v.holder_name || "the officer"}.` });
    if (!res.error) void load();
  }

  return (
    <section className="v4-card" aria-label="Payment vouchers waiting">
      <div className="v4-card-pad" style={{ paddingBottom: 0 }}>
        <h2 className="v4-h2">Payment vouchers waiting</h2>
        <p className="v4-help" style={{ margin: "4px 0 0" }}>Every voucher, from requests or manual, until it is paid. Numbers, steps and people only.</p>
      </div>
      <div style={{ padding: "0 16px" }}>
        {error ? <Notice tone="amber">{error}</Notice> : null}
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      </div>
      {rows === null ? <Skeleton lines={4} /> : rows.length ? (
        <div className="v4-table-wrap">
          <table className="v4-data v4-stack v4-fit">
            <thead><tr><th>Voucher</th><th>Now at</th><th>Waiting</th><th className="v4-r">Remind</th></tr></thead>
            <tbody>
              {rows.slice((page - 1) * PAGE, page * PAGE).map((v) => {
                const d = ageDaysOf(v.waiting_since, now);
                return (
                  <tr key={v.id}>
                    <td><span className="v4-strong">{v.voucher_no || "-"}</span><span className="v4-sub">{v.voucher_kind}{v.section ? `, ${v.section}` : ""}</span></td>
                    <td data-label="Now at"><span className="v4-strong">{v.step}</span><span className="v4-sub">{v.holder_name || "-"}</span></td>
                    <td data-label="Waiting" className="v4-age"><Chip tone={d >= 3 ? "red" : d >= 1 ? "amber" : "blue"}>{ageText(v.waiting_since, now)}</Chip></td>
                    <td className="v4-r"><button className={`v4-btn ${d >= 1 ? "v4-btn-primary" : "v4-btn-secondary"}`} type="button" style={{ minHeight: 38, padding: "0 14px" }} disabled={!!busy} onClick={() => void remind(v)} aria-label={`Remind about ${v.voucher_no}`}><Icon name="bell" />{busy === v.id ? "Sending…" : "Remind"}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="v4-muted" style={{ padding: 20, margin: 0 }}>No payment voucher is waiting.</p>}
      <Pager page={page} pageSize={PAGE} total={rows?.length || 0} onPage={setPage} label="vouchers" />
    </section>
  );
}
