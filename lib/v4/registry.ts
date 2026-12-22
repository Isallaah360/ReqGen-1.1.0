import { supabase } from "@/lib/supabaseClient";

/**
 * ReqGen v4.5 — Registry helpers. Registry works with numbers, dates, offices
 * and people only; nothing here reads a request's title, amount or contents.
 */

export type Corr = {
  id: string; reference_no: string | null; subject: string | null; direction: string | null; from_to: string | null; department_id: string | null;
  priority: string | null; status: string | null; received_at: string | null; created_at: string | null; acknowledged_at: string | null;
  forwarded_at: string | null; dispatch_method: string | null; dispatched_at: string | null; receiver_name: string | null; delivered_at: string | null;
  items_count: number | null; note: string | null; archived_at: string | null; created_by_label: string | null; dispatched_by_label: string | null;
};
export const CORR_COLUMNS = "id,reference_no,subject,direction,from_to,department_id,priority,status,received_at,created_at,acknowledged_at,forwarded_at,dispatch_method,dispatched_at,receiver_name,delivered_at,items_count,note,archived_at,created_by_label,dispatched_by_label";

export type Track = { id: string; request_no: string | null; office: string; request_type: string; stage: string; owner_id: string | null; owner_name: string; waiting_since: string; status: string; created_at: string; last_reminder: string | null };

export async function loadCorrespondence(direction: "incoming" | "outgoing" | "all") {
  let q = supabase.from("registry_correspondence").select(CORR_COLUMNS).order("created_at", { ascending: false }).limit(5000);
  if (direction !== "all") q = q.eq("direction", direction);
  const { data, error } = await q;
  return { rows: (data || []) as Corr[], error: error?.message || null };
}

export function ageText(iso: string | null | undefined, now: number) {
  if (!iso) return "-";
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}
export const ageDaysOf = (iso: string | null | undefined, now: number) => (iso ? (now - new Date(iso).getTime()) / 86400000 : 0);

/** In-app reminder + SMS + email (one an hour), through /api/registry/remind; in-app only if the route is unreachable. */
export async function remindRequest(id: string): Promise<{ error: string | null; sentTo?: string }> {
  const { data: session } = await supabase.auth.getSession();
  const token = session.session?.access_token;
  if (!token) return { error: "Your session has expired. Please sign in again." };
  try {
    const res = await fetch("/api/registry/remind", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ requestId: id }) });
    const out = (await res.json()) as { ok: boolean; error?: string; recipient?: string | null; whatsapp?: string; sms?: string; email?: string };
    if (!res.ok || !out.ok) return { error: out.error || "The reminder could not be sent." };
    return { error: null, sentTo: out.recipient ? `${out.recipient} (in-app${out.whatsapp === "sent" ? ", WhatsApp sent" : ""}, SMS ${out.sms}, e-mail ${out.email})` : "the officer" };
  } catch {
    const { data, error } = await supabase.rpc("reqgen_request_remind", { p_request_id: id, p_automatic: false });
    return error ? { error: error.message } : { error: null, sentTo: `${(data as { sent_to?: string } | null)?.sent_to || "the officer"} (in-app)` };
  }
}

/** Shows a retention category without the long dash the database keeps. */
export function retentionLabel(v: string | null | undefined) {
  const r = RETENTION.find((x) => x.value === v);
  return r ? r.label : String(v || "").replace(/\s*\u2014\s*/g, ", ");
}

/** `value` is what the database keeps (unchanged); `label` is what people see. */
export const RETENTION = [
  { value: "Financial records — 6 years", label: "Financial records, 6 years", years: 6 },
  { value: "Correspondence — 3 years", label: "Correspondence, 3 years", years: 3 },
  { value: "Staff records — 7 years", label: "Staff records, 7 years", years: 7 },
  { value: "Contracts and agreements — 10 years", label: "Contracts and agreements, 10 years", years: 10 },
  { value: "Board minutes and deeds — permanent", label: "Board minutes and deeds, permanent", years: 0 },
];

/** 6.4.3: the DG is away. Registry (or the Super Admin) hands his work to the Acting for the DG. */
export type DgStatus = { dg_id: string | null; dg_name: string | null; away: boolean; away_until: string | null; note: string | null; standins: Array<{ id: string; name: string }>; waiting_requests: number; with_standin: number; waiting_vouchers: number };
export type DgAwayResult = { away: boolean; acting_id?: string; acting_name?: string; moved: number; request_ids: string[]; vouchers?: number; until?: string | null };

export async function loadDgStatus(): Promise<{ data: DgStatus | null; error: string | null }> {
  const { data, error } = await supabase.rpc("reqgen_dg_status");
  if (error) return { data: null, error: /does not exist|could not find/i.test(error.message) ? "This needs the database step v6_4_3_dg_away.sql." : error.message };
  return { data: data as DgStatus, error: null };
}

export async function setDgAway(away: boolean, until: string | null, note: string | null, bringBack = false): Promise<{ data: DgAwayResult | null; error: string | null; told: number }> {
  const { data, error } = await supabase.rpc("reqgen_dg_away", { p_away: away, p_until: until || null, p_note: note || null, p_bring_back: bringBack });
  if (error) return { data: null, error: error.message.replace(/^REQGEN_INPUT:\s*/, ""), told: 0 };
  const out = data as DgAwayResult;
  // the new holder gets the usual "approval required" notice (WhatsApp, SMS or e-mail) for each request
  let told = 0;
  const { data: session } = await supabase.auth.getSession();
  const token = session.session?.access_token;
  if (token) {
    for (const id of (out.request_ids || []).slice(0, 40)) {
      const res = await fetch("/api/notifications/sms/request-event", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ requestId: id, event: "approval_pending" }) }).catch(() => null);
      if (res?.ok) told += 1;
    }
  }
  return { data: out, error: null, told };
}
