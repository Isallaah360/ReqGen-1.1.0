import { useEffect, useState } from "react";
import { History, Wallet } from "lucide-react";
import { db } from "../../lib/core";
import { naira } from "../../lib/text";

/**
 * 6.4.4: the DG's one-glance summary in the app. The amount, the subhead it is paid from (with the
 * balance before and after), and similar requests of the last 12 months. The trail and the comments
 * show just below on the same screen; the attachments open only if he taps them.
 */
type Sub = { code: string | null; name: string | null; allocation: number | null; spent: number | null; balance: number | null };
type Past = { id: string; request_no: string; title: string; amount: number | null; status: string | null; created_at: string; same_subhead: boolean; same_person: boolean };
type Brief = { amount: number | null; subhead: Sub | null; history: Past[] };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });

export default function DgSummary({ id }: { id: string }) {
  const [b, setB] = useState<Brief | null>(null);
  const [off, setOff] = useState(false);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data, error } = await (await db()).rpc("reqgen_dg_brief", { p_request_id: id });
      if (!alive) return;
      if (error) setOff(true); else setB(data as Brief);
    })();
    return () => { alive = false; };
  }, [id]);
  if (off) return null;
  if (!b) return <div className="card"><div className="sk" style={{ height: 18, width: "60%" }} /><div className="sk" style={{ height: 44, marginTop: 10 }} /></div>;
  const s = b.subhead;
  const after = s && s.balance != null && b.amount != null ? Number(s.balance) - Number(b.amount) : null;
  return (
    <section aria-labelledby="dgs-h">
      <div className="sect" style={{ marginBottom: 8 }}><b id="dgs-h">At a glance</b></div>
      <div className="card">
        {s ? (
          <>
            <p className="p" style={{ margin: 0 }}><Wallet size={15} style={{ verticalAlign: "-2px" }} /> Paid from <b>{[s.code, s.name].filter(Boolean).join(", ")}</b></p>
            <dl className="kv" style={{ marginTop: 6 }}>
              {s.allocation != null ? <><dt>Budget</dt><dd>{naira(s.allocation)}</dd></> : null}
              {s.spent != null ? <><dt>Spent so far</dt><dd>{naira(s.spent)}</dd></> : null}
              {s.balance != null ? <><dt>Balance now</dt><dd>{naira(s.balance)}</dd></> : null}
              {after != null ? <><dt>After this</dt><dd style={{ color: after < 0 ? "var(--er)" : "var(--ok)", fontWeight: 700 }}>{naira(after)}</dd></> : null}
            </dl>
          </>
        ) : <p className="mu" style={{ margin: 0 }}>No subhead on this request.</p>}
      </div>
      <div className="sect" style={{ margin: "12px 0 8px" }}><b><History size={15} style={{ verticalAlign: "-2px" }} /> Similar requests, last 12 months</b></div>
      {b.history.length ? (
        <div className="card">
          <ol className="tl">
            {b.history.map((h) => (
              <li key={h.id}>
                <span className="pt ic-mu"><History size={14} /></span>
                <span className="tx"><b>{h.request_no}, {h.title}</b><small>{h.amount ? `${naira(h.amount)}, ` : ""}{day(h.created_at)}, {h.status || ""}. {h.same_subhead && h.same_person ? "Same subhead, same person" : h.same_subhead ? "Same subhead" : "Same person"}</small></span>
              </li>
            ))}
          </ol>
        </div>
      ) : <p className="mu">No similar request in the last 12 months.</p>}
    </section>
  );
}
