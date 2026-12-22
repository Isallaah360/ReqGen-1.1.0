"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Icon from "@/app/components/v4/Icon";
import { supabase } from "@/lib/supabaseClient";
import { ageDaysOf, ageText, loadDgStatus, remindRequest, type DgStatus, type Track } from "@/lib/v4/registry";
import { remindVoucher } from "@/app/components/v4/useVouchers";
import { toast } from "@/lib/toast";

/**
 * 6.4.5: Registry's dashboard at a glance (owner, 22 Dec 2026). Without opening Request Tracking,
 * Registry sees today's movement, the DG's status, and every request and voucher still waiting:
 * where it is now, with whom, for how long, and a Remind button on each. Numbers, offices, steps
 * and people only, never titles or amounts (Registry never sees what is inside).
 */
type VTrack = { id: string; voucher_no: string; voucher_kind: string; section: string; status: string; step: string; holder_id: string | null; holder_name: string; waiting_since: string | null; last_reminder: string | null };
type Summary = { generated?: number; signed?: number; paid?: number; returned?: number };

const tone = (days: number) => (days >= 3 ? "red" : days >= 1 ? "amber" : "blue");

export default function RegistryGlance() {
  const [rows, setRows] = useState<Track[] | null>(null);
  const [vrows, setVrows] = useState<VTrack[] | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [dg, setDg] = useState<DgStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [show, setShow] = useState<"requests" | "vouchers">("requests");

  const load = useCallback(async () => {
    const from = new Date(); from.setHours(0, 0, 0, 0);
    const [t, v, s, d] = await Promise.all([
      supabase.rpc("reqgen_registry_tracking"),
      supabase.rpc("reqgen_registry_voucher_tracking"),
      supabase.rpc("reqgen_registry_summary", { p_from: from.toISOString() }),
      loadDgStatus(),
    ]);
    setNow(Date.now());
    setRows(t.error ? [] : ((t.data || []) as Track[]));
    setVrows(v.error ? [] : ((v.data || []) as VTrack[]));
    setSum(s.error ? {} : ((s.data || {}) as Summary));
    setDg(d.data);
  }, []);
  useEffect(() => { queueMicrotask(() => { void load(); }); const t = window.setInterval(() => void load(), 60_000); return () => window.clearInterval(t); }, [load]);

  const sorted = useMemo(() => [...(rows || [])].sort((a, b) => new Date(a.waiting_since).getTime() - new Date(b.waiting_since).getTime()), [rows]);
  const vsorted = useMemo(() => [...(vrows || [])].sort((a, b) => new Date(a.waiting_since || 0).getTime() - new Date(b.waiting_since || 0).getTime()), [vrows]);
  const stuck = sorted.filter((r) => ageDaysOf(r.waiting_since, now) >= 3).length + vsorted.filter((v) => ageDaysOf(v.waiting_since, now) >= 3).length;

  async function remind(id: string, label: string, kind: "r" | "v") {
    setBusy(id);
    const res = kind === "r" ? await remindRequest(id) : await remindVoucher(id);
    setBusy(null);
    if (res.error) toast({ text: `${label}: ${res.error}`, tone: "error" });
    else { toast({ text: `${label}: reminder sent to ${res.sentTo || "the officer"}.` }); void load(); }
  }

  const tiles = [
    { label: "Requests waiting", value: rows ? rows.length : "…", note: "Not yet treated", icon: "file" },
    { label: "Vouchers waiting", value: vrows ? vrows.length : "…", note: "Not yet paid", icon: "wallet" },
    { label: "Waiting 3 days or more", value: rows && vrows ? stuck : "…", note: stuck ? "Remind them" : "None", icon: "alert", hot: stuck > 0 },
    { label: "Moved today", value: sum ? (sum.signed ?? 0) : "…", note: sum ? `${sum.generated ?? 0} new, ${sum.paid ?? 0} paid` : "", icon: "check" },
  ];

  return (
    <section className="rgx" aria-labelledby="rgx-title">
      <div className="rgx-head">
        <div><h2 id="rgx-title">Registry at a glance</h2><p>Where every request and voucher is now. Numbers, offices and people only, never what is inside.</p></div>
        <Link className="v4-btn v4-btn-secondary" href="/registry/tracking"><Icon name="route" />Open Request Tracking</Link>
      </div>

      <div className="rgx-tiles">
        {tiles.map((t) => (
          <div key={t.label} className={`rgx-tile${t.hot ? " rgx-hot" : ""}`}>
            <span className="rgx-ic"><Icon name={t.icon} /></span>
            <span><small>{t.label}</small><b>{t.value}</b><em>{t.note}</em></span>
          </div>
        ))}
      </div>

      {dg ? (
        <div className={`rgx-dg${dg.away ? " rgx-dg-away" : ""}`}>
          <Icon name="user" size="sm" />
          {dg.away
            ? <span><b>The DG is away.</b> {dg.with_standin ?? 0} request{dg.with_standin === 1 ? "" : "s"} with the officer acting for him{dg.away_until ? `, back ${new Date(dg.away_until).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}` : ""}.</span>
            : <span><b>The DG is available.</b> {dg.waiting_requests ?? 0} request{dg.waiting_requests === 1 ? "" : "s"} and {dg.waiting_vouchers ?? 0} voucher{dg.waiting_vouchers === 1 ? "" : "s"} waiting for him.</span>}
        </div>
      ) : null}

      <div className="rgx-tabs" role="tablist" aria-label="Show">
        <button type="button" role="tab" aria-selected={show === "requests"} onClick={() => setShow("requests")}>Requests <span>{rows?.length ?? 0}</span></button>
        <button type="button" role="tab" aria-selected={show === "vouchers"} onClick={() => setShow("vouchers")}>Payment vouchers <span>{vrows?.length ?? 0}</span></button>
      </div>

      {show === "requests" ? (
        rows === null ? <div className="rgx-sk"><i /><i /><i /></div> : sorted.length ? (
          <ul className="rgx-list">
            {sorted.slice(0, 10).map((r) => {
              const d = ageDaysOf(r.waiting_since, now);
              return (
                <li key={r.id}>
                  <span className="rgx-no"><b>{r.request_no || "Request"}</b><small>{r.office || "-"}</small></span>
                  <span className="rgx-at"><b>{r.stage || "-"}</b><small>{r.owner_name || "-"}</small></span>
                  <span className={`rgx-age rgx-${tone(d)}`}>{ageText(r.waiting_since, now)}</span>
                  <button type="button" className={`v4-btn ${d >= 1 ? "v4-btn-primary" : "v4-btn-secondary"} rgx-btn`} disabled={!!busy || !r.owner_id} onClick={() => void remind(r.id, r.request_no || "Request", "r")} aria-label={`Remind about ${r.request_no}`}>
                    <Icon name="bell" />{busy === r.id ? "Sending…" : "Remind"}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="rgx-empty">Nothing is waiting. Every request has been treated.</p>
      ) : (
        vrows === null ? <div className="rgx-sk"><i /><i /><i /></div> : vsorted.length ? (
          <ul className="rgx-list">
            {vsorted.slice(0, 10).map((v) => {
              const d = ageDaysOf(v.waiting_since, now);
              return (
                <li key={v.id}>
                  <span className="rgx-no"><b>{v.voucher_no}</b><small>{v.voucher_kind}, {v.section}</small></span>
                  <span className="rgx-at"><b>{v.step}</b><small>{v.holder_name || "-"}</small></span>
                  <span className={`rgx-age rgx-${tone(d)}`}>{ageText(v.waiting_since, now)}</span>
                  <button type="button" className={`v4-btn ${d >= 1 ? "v4-btn-primary" : "v4-btn-secondary"} rgx-btn`} disabled={!!busy} onClick={() => void remind(v.id, v.voucher_no, "v")} aria-label={`Remind about ${v.voucher_no}`}>
                    <Icon name="bell" />{busy === v.id ? "Sending…" : "Remind"}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="rgx-empty">No voucher is waiting.</p>
      )}
      {(show === "requests" ? sorted.length : vsorted.length) > 10 ? <Link className="rgx-more" href="/registry/tracking">See all {show === "requests" ? sorted.length : vsorted.length} <Icon name="right" size="sm" /></Link> : null}
    </section>
  );
}
