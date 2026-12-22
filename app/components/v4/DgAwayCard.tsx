"use client";

import { useCallback, useEffect, useState } from "react";
import { confirmWithCode } from "@/lib/codeConfirm";
import { loadDgStatus, setDgAway, type DgStatus } from "@/lib/v4/registry";
import Icon from "@/app/components/v4/Icon";
import { Chip, Notice } from "@/app/components/v4/ui";

/**
 * 6.4.3: Registry › Request Tracking › Director General away. While the DG is away, everything that
 * waits for him goes to the Acting for the DG (set by the Super Admin in Routing Engine › Backups ›
 * DG), who approves the requests and signs the vouchers "for the DG". Numbers only, never contents.
 */
const fmt = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

export default function DgAwayCard({ onChanged }: { onChanged?: () => void }) {
  const [st, setSt] = useState<DgStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  const [form, setForm] = useState<{ until: string; note: string } | null>(null);
  const [bringBack, setBringBack] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { const r = await loadDgStatus(); setSt(r.data); setErr(r.error); }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const acting = st?.standins?.[0]?.name || null;
  const today = new Date().toISOString().slice(0, 10);

  async function away() {
    if (!form) return;
    setMsg(null);
    if (!(await confirmWithCode("hand the DG's work to the Acting for the DG"))) { setMsg({ tone: "red", text: "Not done: the code was not entered." }); return; }
    setBusy(true);
    const r = await setDgAway(true, form.until || null, form.note || null);
    setBusy(false);
    if (r.error || !r.data) { setMsg({ tone: "red", text: r.error || "It could not be done." }); return; }
    setForm(null);
    setMsg({ tone: "green", text: `Done. ${r.data.moved} request(s) moved to ${r.data.acting_name}${r.told ? ` (told by WhatsApp, SMS or e-mail)` : ""}. ${r.data.vouchers ? `${r.data.vouchers} payment voucher(s) wait for him to sign for the DG.` : ""} New ones go to him until the DG is back.` });
    await load(); onChanged?.();
  }

  async function back() {
    setMsg(null);
    if (!(await confirmWithCode("mark the DG back"))) { setMsg({ tone: "red", text: "Not done: the code was not entered." }); return; }
    setBusy(true);
    const r = await setDgAway(false, null, null, bringBack);
    setBusy(false);
    if (r.error || !r.data) { setMsg({ tone: "red", text: r.error || "It could not be done." }); return; }
    setMsg({ tone: "green", text: `The DG is marked back.${bringBack ? ` ${r.data.moved} request(s) not yet treated went back to him.` : ""}` });
    await load(); onChanged?.();
  }

  if (err) return <Notice tone="amber" title="Director General away">{err}</Notice>;
  if (!st) return null;

  return (
    <section className="v4-card" aria-label="Director General away">
      <div className="v4-card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <div>
            <h2 className="v4-h2" style={{ margin: 0 }}>Director General {st.away ? <Chip tone="amber">Away</Chip> : <Chip tone="green">Available</Chip>}</h2>
            <p className="v4-help" style={{ margin: "4px 0 0" }}>
              {st.away
                ? <>{st.dg_name || "The DG"} is away{st.away_until ? ` until ${fmt(st.away_until)}` : ""}{st.note ? `, ${st.note}` : ""}. <b>{acting || "Nobody"}</b> acts for the DG: {st.with_standin} request(s) with him, {st.waiting_vouchers} payment voucher(s) waiting for the DG signature.</>
                : <>{st.waiting_requests} request(s) and {st.waiting_vouchers} payment voucher(s) are waiting for {st.dg_name || "the DG"}.{acting ? <> If he travels, <b>{acting}</b> can act for him.</> : null}</>}
            </p>
          </div>
          {st.away
            ? <button type="button" className="v4-btn v4-btn-secondary" disabled={busy} onClick={() => void back()}><Icon name="check" />{busy ? "Working…" : "The DG is back"}</button>
            : <button type="button" className="v4-btn v4-btn-primary" disabled={busy || !!form} onClick={() => setForm({ until: "", note: "Travelling" })}><Icon name="user" />The DG is away</button>}
        </div>
        {st.away ? (
          <label className="v4-check" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={bringBack} onChange={(e) => setBringBack(e.target.checked)} />
            <span className="v4-help" style={{ margin: 0 }}>When he is back, give him back the requests {acting || "the Acting for the DG"} has not treated yet</span>
          </label>
        ) : null}
        {!st.away && !acting ? <Notice tone="amber" title="Nobody is set to act for the DG">The Super Admin adds him in Administration › Routing Engine › Backups › DG (+ Add backup). He must hold the General Secretary position.</Notice> : null}
        {form ? (
          <div className="v4-form-grid" style={{ alignItems: "end" }}>
            <label className="v4-field"><span className="v4-flabel">Back on (optional)</span><input className="v4-input" type="date" min={today} value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} /></label>
            <label className="v4-field"><span className="v4-flabel">Reason</span><input className="v4-input" maxLength={80} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
            <p className="v4-help v4-span-2" style={{ margin: 0 }}>Every request waiting for the DG moves now to <b>{acting || "the Acting for the DG"}</b>, and he signs payment vouchers for the DG. He is told by WhatsApp, SMS or e-mail. It stops by itself when the DG is marked back{form.until ? ` or after ${fmt(form.until)}` : ""}.</p>
            <div className="v4-span-2" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="v4-btn v4-btn-primary" disabled={busy || !acting} onClick={() => void away()}><Icon name="check" />{busy ? "Handing over…" : `Hand over to ${acting || "the Acting for the DG"}`}</button>
              <button type="button" className="v4-btn v4-btn-ghost" disabled={busy} onClick={() => setForm(null)}>Cancel</button>
            </div>
          </div>
        ) : null}
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      </div>
    </section>
  );
}
