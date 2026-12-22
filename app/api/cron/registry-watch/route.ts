import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { normalizeEmail, normalizeNigerianPhone, sendSendchampEmail, sendSendchampSms } from "@/lib/sendchamp";
import { whatsappFirst } from "@/lib/whatsapp";

export const runtime = "nodejs";

/**
 * ReqGen 6.4.1: Registry Watch. Tells Registry (WhatsApp, SMS, e-mail) about every request and
 * voucher that is sent, moves, is returned or is closed, so Registry can follow up and remind.
 *
 * The database writes one line per event (triggers on requests and payment_vouchers), puts it in
 * Registry's bell, and every minute calls this job (as the Edge Function
 * reqgen-office?route=registry_watch) with the shared secret from reqgen_cron_secret.
 * Staff cannot call it: the secret is closed to them.
 *
 * WhatsApp goes first; the SMS goes only when WhatsApp was not accepted; the e-mail always goes
 * (REGISTRY_WATCH_EMAIL=false in app_settings stops the e-mails). The messages carry the request
 * or voucher NUMBER, people's names and the step only: never titles, amounts or payees.
 */
type Row = { id: string; item_kind: string; item_id: string; item_no: string | null; title: string; summary: string; actor_id: string | null; watchers: string[] | null };
type Person = { id: string; full_name: string | null; email: string | null; phone: string | null };

const flag = (name: string) => String(process.env[name] || "").toLowerCase() !== "false" && !!process.env.SENDCHAMP_API_KEY;
const BATCH = 20; // keeps one call well inside the Edge Function time limit; the next minute takes the rest

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) return NextResponse.json({ ok: false, error: "Server environment variables are incomplete." }, { status: 500 });
  const admin = createClient(url, service, { auth: { persistSession: false } });

  // only the database timer knows this secret
  const given = (req.headers.get("x-reqgen-cron") || "").trim();
  const { data: sec } = await admin.from("reqgen_cron_secret").select("secret").eq("id", 1).maybeSingle();
  const secret = (sec as { secret?: string } | null)?.secret || "";
  if (!given || !secret || given.length !== secret.length || given !== secret) return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });

  const { data: rows } = await admin.from("reqgen_registry_outbox")
    .select("id,item_kind,item_id,item_no,title,summary,actor_id,watchers")
    .not("notified_at", "is", null).is("sent_at", null).order("created_at").limit(BATCH);
  const list = (rows || []) as Row[];
  if (!list.length) return NextResponse.json({ ok: true, sent: 0 });

  // claim them first, so a second timer call never sends the same line twice
  await admin.from("reqgen_registry_outbox").update({ sent_at: new Date().toISOString(), result: "sending" }).in("id", list.map((r) => r.id));

  const { data: setting } = await admin.from("app_settings").select("value").eq("key", "REGISTRY_WATCH_EMAIL").maybeSingle();
  const emailOn = String((setting as { value?: string } | null)?.value ?? "true").toLowerCase() !== "false";
  const ids = [...new Set(list.flatMap((r) => r.watchers || []))];
  const { data: people } = ids.length ? await admin.from("profiles").select("id,full_name,email,phone").in("id", ids) : { data: [] };
  const who = new Map(((people || []) as Person[]).map((p) => [p.id, p]));
  const link = `${process.env.NEXT_PUBLIC_APP_URL || "https://ietreqgen.barderians.com.ng"}/registry/tracking`;

  let sent = 0;
  for (const row of list) {
    const no = row.item_no || (row.item_kind === "voucher" ? "a payment voucher" : "a request");
    const line = `${row.title}: ${row.summary}`;
    const results = await Promise.all((row.watchers || []).filter((id) => id !== row.actor_id).map(async (id) => {
      const p = who.get(id);
      if (!p) return "person not found";
      const name = p.full_name || "Registry";
      const phone = normalizeNigerianPhone(p.phone), mail = normalizeEmail(p.email);
      let sms = "skipped", email = "skipped";
      const w = await whatsappFirst({
        admin, intent: row.item_kind === "voucher" ? "registry_voucher_update" : "registry_request_update",
        phone: p.phone, params: [name, no, row.summary.replace(/\.$/, "")], userId: p.id,
        requestId: row.item_kind === "request" ? row.item_id : null,
      });
      if (flag("SENDCHAMP_SMS_ENABLED") && phone && !w.skipSms) {
        try { await sendSendchampSms({ to: phone, message: `IET REQGEN: ${line} Follow up: ${link}` }); sms = "sent"; }
        catch (e) { sms = e instanceof Error ? `failed: ${e.message}` : "failed"; }
      } else if (!phone) sms = "no phone";
      if (emailOn && flag("SENDCHAMP_EMAIL_ENABLED") && mail) {
        try {
          await sendSendchampEmail({ to: { email: mail, name: p.full_name }, subject: `IET REQGEN | ${row.title}`,
            text: `ISLAMIC EDUCATION TRUST\nIET REQGEN\n\nAssalamu Alaikum ${p.full_name || ""},\n\n${row.item_kind === "voucher" ? "Payment voucher" : "Request"} ${no}: ${row.summary}\n\nYou can follow it up and send a reminder on Request Tracking:\n${link}\n\nThank you.\nIET REQGEN Notification` });
          email = "sent";
        } catch (e) { email = e instanceof Error ? `failed: ${e.message}` : "failed"; }
      } else if (!mail) email = "no email";
      return `${name}: whatsapp ${w.sent ? "sent" : w.error || w.skipped || "skipped"}, sms ${sms}, email ${email}`;
    }));
    await admin.from("reqgen_registry_outbox").update({ sent_at: new Date().toISOString(), result: (results.join("; ") || "nobody to tell").slice(0, 600) }).eq("id", row.id);
    sent += 1;
  }
  return NextResponse.json({ ok: true, sent });
}
