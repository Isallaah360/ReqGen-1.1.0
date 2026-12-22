/**
 * ReqGen 6.4.0: WhatsApp notices through Meta's WhatsApp Cloud API (the Barderian Enterprises number).
 *
 * - WhatsApp goes first. When Meta accepts a notice, the SMS copy is not sent (saves cost); the e-mail
 *   still goes, as today. When WhatsApp is off, not set up, or Meta refuses, SMS and e-mail go as today.
 * - Codes: the SAME code ReqGen made goes to WhatsApp, SMS and e-mail. WhatsApp never makes a code.
 *   SMS is kept for codes (WHATSAPP_CODE_SMS=false turns it off), because Meta "accepting" a message
 *   does not prove the number is on WhatsApp.
 * - The approved templates are read from Meta (names, how many blanks, header) and kept for 10 minutes,
 *   so a template with or without a header, or with 2 or 3 blanks, is always sent the right way.
 * - Only staff names, request or voucher numbers and step names are sent. Never amounts or contents.
 *
 * Secrets (Supabase Edge Function secrets AND Vercel environment variables, never in files):
 *   WHATSAPP_TOKEN, WHATSAPP_PHONE_ID
 * Optional settings: WHATSAPP_ENABLED (false = off at once), WHATSAPP_WABA_ID, WHATSAPP_API_VERSION,
 *   WHATSAPP_REPLACES_SMS (false = send SMS too), WHATSAPP_CODE_SMS (false = no SMS for codes when
 *   WhatsApp accepted), WHATSAPP_TEMPLATE_NAMES (JSON {"intent":"template_name"} to rename).
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeNigerianPhone } from "@/lib/sendchamp";

export type WaIntent =
  | "code"
  | "request_submitted" | "approval_required" | "request_returned" | "request_not_approved" | "request_completed"
  | "waiting_for_you" | "new_answer" | "request_moved_on"
  | "request_reminder" | "voucher_reminder"
  | "backup_to_you" | "backup_moved_away" | "backup_back_to_you" | "backup_still_waiting" | "backup_missing"
  | "registry_request_update" | "registry_voucher_update";

/** The template names created in WhatsApp Manager (19 Dec 2026). The first name that Meta has approved is used. */
const NAMES: Record<WaIntent, string[]> = {
  code: ["reqgen_code"],
  request_submitted: ["reqgen_request_submitted"],
  approval_required: ["reqgen_approval_required"],
  request_returned: ["reqgen_request_returned"],
  request_not_approved: ["reqgen_request_not_approved"],
  request_completed: ["reqgen_request_completed"],
  waiting_for_you: ["reqgen_waiting_for_you"],
  new_answer: ["reqgen_new_answer"],
  request_moved_on: ["reqgen_request_moved_on"],
  request_reminder: ["reqgen_request_reminder"],
  voucher_reminder: ["reqgen_voucher_reminder"],
  backup_to_you: ["reqgen_backup_to_you"],
  backup_moved_away: ["reqgen_backup_moved_away"],
  backup_back_to_you: ["reqgen_backup_back_to_you", "reqgen_back_to_you"],
  backup_still_waiting: ["reqgen_backup_still_waiting"],
  backup_missing: ["reqgen_backup_missing"],
  // 6.4.1: Registry Watch (two new templates for Meta)
  registry_request_update: ["reqgen_registry_request_update"],
  registry_voucher_update: ["reqgen_registry_voucher_update"],
};

/** How many blanks each template body has (used only when Meta's list cannot be read). */
const BLANKS: Record<WaIntent, number> = {
  code: 1, request_submitted: 3, approval_required: 3, request_returned: 2, request_not_approved: 2, request_completed: 2,
  waiting_for_you: 2, new_answer: 2, request_moved_on: 3, request_reminder: 3, voucher_reminder: 3,
  backup_to_you: 4, backup_moved_away: 5, backup_back_to_you: 3, backup_still_waiting: 4, backup_missing: 4,
  registry_request_update: 3, registry_voucher_update: 3,
};

const env = (k: string) => String(process.env[k] || "").trim();
const off = (k: string) => env(k).toLowerCase() === "false";

export function whatsappConfig() {
  const token = env("WHATSAPP_TOKEN"), phoneId = env("WHATSAPP_PHONE_ID");
  return {
    on: !!token && !!phoneId && !off("WHATSAPP_ENABLED"),
    token, phoneId,
    wabaId: env("WHATSAPP_WABA_ID") || "355574904308697",
    version: env("WHATSAPP_API_VERSION") || "v23.0",
    replacesSms: !off("WHATSAPP_REPLACES_SMS"),
    codeSms: !off("WHATSAPP_CODE_SMS"),
  };
}

function namesFor(intent: WaIntent): string[] {
  try {
    const custom = JSON.parse(env("WHATSAPP_TEMPLATE_NAMES") || "{}") as Record<string, string>;
    if (custom[intent]) return [custom[intent], ...NAMES[intent]];
  } catch { /* a wrong setting is ignored */ }
  return NAMES[intent];
}

// ---- the approved templates, read from Meta and kept for 10 minutes --------------------------------------
type Tpl = { name: string; language: string; status: string; category: string; bodyVars: number; headerVars: number; otpButton: boolean };
type MetaComponent = { type?: string; format?: string; text?: string; buttons?: Array<{ type?: string; otp_type?: string }> };
let cache: { at: number; list: Map<string, Tpl> } | null = null;
const TTL = 10 * 60 * 1000;

const countVars = (text?: string) => {
  const m = String(text || "").match(/\{\{\s*(\d+)\s*\}\}/g) || [];
  return m.reduce((max, v) => Math.max(max, Number(v.replace(/\D/g, ""))), 0);
};

async function call(url: string, init: RequestInit, ms: number) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

async function templates(cfg: ReturnType<typeof whatsappConfig>): Promise<Map<string, Tpl> | null> {
  if (cache && Date.now() - cache.at < TTL) return cache.list;
  try {
    const res = await call(`https://graph.facebook.com/${cfg.version}/${cfg.wabaId}/message_templates?fields=name,status,language,category,components&limit=250`, { headers: { Authorization: `Bearer ${cfg.token}` } }, 6000);
    const j = (await res.json()) as { data?: Array<{ name: string; status: string; language: string; category: string; components?: MetaComponent[] }> };
    if (!res.ok || !Array.isArray(j.data)) return cache?.list || null;
    const list = new Map<string, Tpl>();
    for (const d of j.data) {
      if (!String(d.name).startsWith("reqgen_")) continue;
      const comps = d.components || [];
      const body = comps.find((c) => c.type === "BODY"), head = comps.find((c) => c.type === "HEADER");
      const buttons = comps.find((c) => c.type === "BUTTONS")?.buttons || [];
      const t: Tpl = {
        name: d.name, language: d.language || "en", status: d.status, category: d.category,
        bodyVars: countVars(body?.text), headerVars: head && (head.format || "TEXT") === "TEXT" ? countVars(head.text) : 0,
        otpButton: buttons.some((b) => b.type === "OTP" || !!b.otp_type),
      };
      if (d.category === "AUTHENTICATION") t.bodyVars = Math.max(1, t.bodyVars);
      // keep the approved one if a name has several languages
      if (!list.has(d.name) || t.status === "APPROVED") list.set(d.name, t);
    }
    cache = { at: Date.now(), list };
    return list;
  } catch {
    return cache?.list || null;
  }
}

/** Meta refuses blanks with new lines, tabs or long runs of spaces, and empty blanks. */
const clean = (v: unknown) => String(v ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 300) || "ReqGen";

export function maskPhone(p: string | null) {
  return p ? `${p.slice(0, 6)}*****${p.slice(-2)}` : null;
}

export type WaResult = { sent: boolean; skipped?: string; error?: string; id?: string; template?: string };

/** Sends one notice. Never throws. */
export async function sendWhatsApp(intent: WaIntent, rawPhone: string | null | undefined, params: unknown[]): Promise<WaResult> {
  const cfg = whatsappConfig();
  if (!cfg.on) return { sent: false, skipped: "WhatsApp is off or not set up" };
  const phone = normalizeNigerianPhone(rawPhone);
  if (!phone) return { sent: false, skipped: "no phone number" };

  const list = await templates(cfg);
  const names = namesFor(intent);
  let tpl: Tpl | null = null;
  if (list) {
    for (const n of names) { const t = list.get(n); if (t && t.status === "APPROVED") { tpl = t; break; } }
    if (!tpl) return { sent: false, skipped: `template ${names[0]} is not approved` };
  } else {
    // Meta's list could not be read: send by name with the blanks given; Meta checks it
    tpl = { name: names[0], language: "en", status: "APPROVED", category: intent === "code" ? "AUTHENTICATION" : "UTILITY", bodyVars: BLANKS[intent], headerVars: 0, otpButton: intent === "code" };
  }
  if (params.length < tpl.bodyVars) return { sent: false, error: `template ${tpl.name} needs ${tpl.bodyVars} blanks, ${params.length} given`, template: tpl.name };

  const values = params.slice(0, tpl.bodyVars).map(clean);
  const components: unknown[] = [];
  if (tpl.headerVars) components.push({ type: "header", parameters: values.slice(0, tpl.headerVars).map((text) => ({ type: "text", text })) });
  if (tpl.bodyVars) components.push({ type: "body", parameters: values.map((text) => ({ type: "text", text })) });
  if (tpl.category === "AUTHENTICATION" || tpl.otpButton) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: values[0] }] });

  try {
    const res = await call(`https://graph.facebook.com/${cfg.version}/${cfg.phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: phone, type: "template", template: { name: tpl.name, language: { code: tpl.language }, components } }),
    }, 8000);
    const j = (await res.json().catch(() => ({}))) as { messages?: Array<{ id?: string }>; error?: { message?: string; code?: number; error_data?: { details?: string } } };
    const id = j.messages?.[0]?.id;
    if (res.ok && id) return { sent: true, id, template: tpl.name };
    // a template changed in WhatsApp Manager: read the list again next time
    if (j.error?.code === 132000 || j.error?.code === 132001 || j.error?.code === 132012) cache = null;
    return { sent: false, error: `WhatsApp: ${j.error?.error_data?.details || j.error?.message || `refused (${res.status})`}`, template: tpl.name };
  } catch (e) {
    return { sent: false, error: e instanceof Error && e.name === "AbortError" ? "WhatsApp: no answer in 8 seconds" : `WhatsApp: ${e instanceof Error ? e.message : "not sent"}`, template: tpl.name };
  }
}

/**
 * WhatsApp first, written to reqgen_whatsapp_log (phone masked). Returns whether the SMS copy may be
 * left out. Never throws.
 */
export async function whatsappFirst(input: {
  admin?: SupabaseClient | null;
  intent: WaIntent;
  phone: string | null | undefined;
  params: unknown[];
  userId?: string | null;
  requestId?: string | null;
  sentBy?: string | null;
}): Promise<WaResult & { skipSms: boolean }> {
  const cfg = whatsappConfig();
  const r = await sendWhatsApp(input.intent, input.phone, input.params);
  if (input.admin && !(r.skipped && /off or not set up/.test(r.skipped))) {
    try {
      await input.admin.from("reqgen_whatsapp_log").insert({
        intent: input.intent, template: r.template || null, recipient_user_id: input.userId || null, request_id: input.requestId || null,
        phone_masked: maskPhone(normalizeNigerianPhone(input.phone)), status: r.sent ? "sent" : r.skipped ? "skipped" : "failed",
        wa_message_id: r.id || null, error: r.error || r.skipped || null, sent_by: input.sentBy || null,
      });
    } catch { /* the log never stops a notice */ }
  }
  const skipSms = r.sent && (input.intent === "code" ? !cfg.codeSms : cfg.replacesSms);
  return { ...r, skipSms };
}
