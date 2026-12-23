"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "@/app/components/v4/Icon";
import { supabase } from "@/lib/supabaseClient";
import { nairaExact } from "@/lib/v4/money";

/**
 * 6.4.4: the DG's one-glance approval. Everything the DG (or the officer acting for him)
 * needs to decide, in short: what it is for, the amount and the subhead it comes from,
 * the trail with what each officer said, and similar earlier requests. The full paper and
 * the attachments open only if he taps them. One button approves, with the fingerprint
 * or the WhatsApp code.
 */
type Step = { who: string; role: string | null; action: string | null; comment: string | null; at: string };
type Past = { id: string; request_no: string; title: string; amount: number | null; status: string | null; created_at: string; same_subhead: boolean; same_person: boolean };
type Brief = {
  id: string; request_no: string; title: string; details: string; amount: number | null; type: string | null; category: string | null;
  requester: string | null; office: string | null; created_at: string; files: number;
  subhead: { code: string | null; name: string | null; allocation: number | null; spent: number | null; reserved: number | null; balance: number | null } | null;
  trail: Step[]; history: Past[];
};

const when = (iso: string) => new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
const verb = (a: string | null) => {
  const x = (a || "").toLowerCase();
  if (x.includes("submit") || x.includes("creat") || x.includes("sent")) return "raised it";
  if (x.includes("approv")) return "approved";
  if (x.includes("return") || x.includes("reject")) return "sent it back";
  if (x.includes("resubmit")) return "corrected and sent it again";
  if (x.includes("comment")) return "commented";
  return a || "acted";
};

export default function DgBrief({ requestId, busy, onApprove, onReject, onOpenPaper, onReady }: {
  requestId: string; busy: boolean; onApprove: (comment: string) => void; onReject: () => void; onOpenPaper: () => void; onReady?: () => void;
}) {
  const [b, setB] = useState<Brief | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState("Approved");

  useEffect(() => {
    let alive = true;
    void supabase.rpc("reqgen_dg_brief", { p_request_id: requestId }).then(({ data, error }) => {
      if (!alive) return;
      if (error) setErr(/could not find the function|schema cache/i.test(error.message) ? "" : error.message);
      else {
        // 6.4.6: never fall over on a short answer (no trail, no history, no subhead).
        const d = (data || {}) as Partial<Brief>;
        if (!d.id && !d.request_no) { setErr(""); return; }
        setB({ ...(d as Brief), trail: Array.isArray(d.trail) ? d.trail : [], history: Array.isArray(d.history) ? d.history : [] });
        onReady?.();
      }
    });
    return () => { alive = false; };
  }, [requestId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err === "") return null; // the database step is not run yet: the normal page shows
  if (err) return <div className="v4-alert v4-alert-warn" role="alert">{err}</div>;
  if (!b) {
    return (
      <section className="dgb dgb-load" aria-busy="true" aria-label="Loading the summary">
        <div className="sk" style={{ height: 26, width: "55%" }} /><div className="sk" style={{ height: 64 }} /><div className="sk" style={{ height: 120 }} />
      </section>
    );
  }
  const sh = b.subhead;
  const after = sh && sh.balance != null && b.amount != null ? Number(sh.balance) - Number(b.amount) : null;
  return (
    <section className="dgb" aria-labelledby="dgb-title">
      <div className="dgb-head">
        <div>
          <span className="dgb-no">{b.request_no}, {b.type || "Request"}{b.category ? `, ${b.category}` : ""}</span>
          <h2 id="dgb-title">{b.title}</h2>
          <p className="dgb-from">From <b>{b.requester || "the requester"}</b>{b.office ? `, ${b.office}` : ""}, {when(b.created_at)}</p>
        </div>
        {b.amount ? <div className="dgb-amount"><span>Amount</span><b>{nairaExact(b.amount)}</b></div> : null}
      </div>

      {b.details ? <p className="dgb-details">{b.details}</p> : null}

      {sh ? (
        <div className="dgb-sub">
          <div><span>Paid from</span><b>{[sh.code, sh.name].filter(Boolean).join(", ")}</b></div>
          {sh.allocation != null ? <div><span>Budget</span><b>{nairaExact(sh.allocation)}</b></div> : null}
          {sh.spent != null ? <div><span>Spent so far</span><b>{nairaExact(sh.spent)}</b></div> : null}
          {sh.balance != null ? <div><span>Balance now</span><b>{nairaExact(sh.balance)}</b></div> : null}
          {after != null ? <div className={after < 0 ? "dgb-neg" : "dgb-pos"}><span>After this</span><b>{nairaExact(after)}</b></div> : null}
        </div>
      ) : null}

      <div className="dgb-cols">
        <div>
          <h3>The trail</h3>
          <ol className="dgb-trail">
            {b.trail.map((t, i) => (
              <li key={i}>
                <span className="dgb-dot" aria-hidden="true" />
                <div><b>{t.who}</b>{t.role ? <span className="dgb-role">, {t.role}</span> : null} {verb(t.action)}<span className="dgb-when">{when(t.at)}</span>
                  {t.comment ? <q>{t.comment}</q> : null}</div>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>Similar requests, last 12 months</h3>
          {b.history.length ? (
            <ul className="dgb-hist">
              {b.history.map((h) => (
                <li key={h.id}>
                  <Link href={`/requests/${h.id}`}><b>{h.request_no}</b> {h.title}</Link>
                  <span>{h.amount ? nairaExact(h.amount) : ""}{h.amount ? ", " : ""}{day(h.created_at)}, {h.status || ""}</span>
                  <span className="dgb-why">{h.same_subhead && h.same_person ? "Same subhead, same person" : h.same_subhead ? "Same subhead" : "Same person"}</span>
                </li>
              ))}
            </ul>
          ) : <p className="v4-muted">No similar request in the last 12 months.</p>}
        </div>
      </div>

      <div className="dgb-act">
        <button type="button" className="v4-btn v4-btn-secondary" onClick={onOpenPaper}><Icon name="eye" />Full paper{b.files ? ` and ${b.files} attachment${b.files === 1 ? "" : "s"}` : ""}</button>
        <label className="dgb-note"><span>Comment</span><input className="v4-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></label>
        <button type="button" className="v4-btn v4-btn-ghost" onClick={onReject} disabled={busy}><Icon name="returned" />Send back</button>
        <button type="button" className="v4-btn v4-btn-primary v4-btn-lg dgb-go" onClick={() => onApprove(note.trim())} disabled={busy}><Icon name="fingerprint" />{busy ? "Working…" : "Approve, sign and stamp"}</button>
      </div>
    </section>
  );
}
