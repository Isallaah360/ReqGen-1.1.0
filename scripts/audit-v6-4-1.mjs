// ReqGen 6.4.1 (app screens 4.3.1, quick update): Registry Watch, Registry voucher tracking and remind,
// and Registry after sending its own request.
import fs from "node:fs";
const read = (f) => fs.readFileSync(f, "utf8");
let failures = 0;
const check = (label, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) failures += 1; };

const pkg = JSON.parse(read("package.json"));
check("Website 6.4.x; app APK still 4.3.0 (build 15); screens 4.3.x", /^6\.4\.[1-9]$/.test(pkg.version) && read("lib/version.ts").includes(`REQGEN_SEMVER = "${pkg.version}"`) && /REQGEN_VERSION_NAME=4\.3\.0/.test(read("mobile/version.properties")) && /REQGEN_SCREENS_VERSION=4\.3\.[1-9]/.test(read("mobile/version.properties")));

const sql = read("database/v6_4_1_registry_watch.sql");
check("Database: nothing dropped except its own triggers before re-creating them", !/drop\s+(table|function|policy|column|schema)/i.test(sql) && (sql.match(/drop trigger if exists/g) || []).length === 2);
check("Database: the triggers can never stop a request or voucher (every problem is caught)", (sql.match(/exception when others then\s*\n\s*null; -- Registry Watch never stops/g) || []).length === 2 && /after insert or update of status, current_owner, current_stage, assigned_account_officer_user_id on public\.requests/.test(sql) && /after insert or update of status, current_signing_owner, cheque_counter_signed_by on public\.payment_vouchers/.test(sql));
check("Database: the Routing Engine and approve_request_step are not touched", !/approve_request_step|reqgen_route|routing_steps/i.test(sql.replace(/-- .*\n/g, "")));
check("Database: the outbox is closed to staff (RLS on, no grants)", sql.includes("alter table public.reqgen_registry_outbox enable row level security") && sql.includes("revoke all on public.reqgen_registry_outbox from anon, authenticated"));
check("Database: no title, amount, payee or details in any Registry message", !/new\.(title|amount|details|payee_name|total_amount|narration)/.test(sql));
check("Database: voucher tracking is Registry only and returns no amount or payee", /reqgen_registry_voucher_tracking[\s\S]*if not public\.reqgen_is_registry\(\)/.test(sql) && !/v\.(amount|total_amount|payee_name|narration)/.test(sql));
check("Database: every minute, same secret and Edge route as the backup handover", sql.includes("'* * * * *'") && sql.includes("/reqgen-office?route=registry_watch") && sql.includes("reqgen_cron_secret"));

const send = read("app/api/cron/registry-watch/route.ts");
check("Sender: only the database timer (secret) may call it", send.includes('req.headers.get("x-reqgen-cron")') && send.includes('{ status: 401 }'));
check("Sender: WhatsApp first, SMS only if WhatsApp was not accepted, e-mail switchable", send.includes("whatsappFirst(") && send.includes("!w.skipSms") && send.includes("REGISTRY_WATCH_EMAIL"));
check("Sender: rows are claimed before sending (never sent twice) and the actor is not told about his own move", send.includes('result: "sending"') && send.includes("id !== row.actor_id"));
check("Sender: in the Edge Function too", read("scripts/build-edge.mjs").includes('"app/api/cron/registry-watch/route.ts": "office_registry_watch.ts"') && read("supabase/functions/reqgen-office/index.ts").includes("registry_watch: { POST: registryWatch }"));
const wa = read("lib/whatsapp.ts");
check("WhatsApp: the two Registry templates are known, with 3 blanks each", wa.includes('registry_request_update: ["reqgen_registry_request_update"]') && wa.includes('registry_voucher_update: ["reqgen_registry_voucher_update"]') && wa.includes("registry_request_update: 3, registry_voucher_update: 3"));

const pv = read("app/api/pv/remind/route.ts");
check("Voucher remind: Registry may send it; it also reaches the Account Officer for payment or correction", pv.includes('"accountofficer", "registry"]') && pv.includes('"payment (Account Officer)"') && pv.includes('"correction (Account Officer)"'));
check("Website: Request Tracking lists vouchers with Remind; the app too", read("app/registry/tracking/page.tsx").includes("<RegistryVouchers") && read("app/components/v4/RegistryVouchers.tsx").includes("reqgen_registry_voucher_tracking") && read("mobile/app/src/screens/office/Registry.tsx").includes("reqgen_registry_voucher_tracking") && read("mobile/app/src/lib/registry.ts").includes('office<'));
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/never sees amounts or payees/g, "");
check("Registry voucher screens never show amounts or payees", !/amount|payee/i.test(code(read("app/components/v4/RegistryVouchers.tsx"))) && !/amount|payee/i.test(code(read("mobile/app/src/screens/office/Registry.tsx").split("function VoucherTracking")[1].split("function RequestTracking")[0])) && !/amount|payee/i.test(read("mobile/app/src/lib/registry.ts").split("export type VTrack")[1].split("\n")[0]));

const links = read("lib/v4/requestLinks.ts");
check("After sending as Registry: My Requests, never the request page", read("app/requests/new/page.tsx").includes("afterSendHref(requestId, who.role, requestNo)") && read("app/requests/[id]/edit/page.tsx").includes("afterSendHref(req.id, who.role, req.request_no)") && read("app/requests/direct/page.tsx").includes("tracksOnly(who.role)") && links.includes('r === "registry" || r === "padg"'));
check("Open as Staff on the denied page, the request gate and My Requests", read("app/unauthorized/page.tsx").includes("<RequestAsTracker") && read("app/components/requests/RequestAccessGate.tsx").includes("openAsStaff(") && read("app/requests/mine/page.tsx").includes('label: "Open as Staff"'));
check("Quick update maker: no signing key, notes from screens-notes.json", fs.existsSync("mobile/MAKE_QUICK_UPDATE.bat") && !/keystore|storePassword/i.test(read("mobile/make_update.ps1")) && JSON.parse(read("mobile/screens-notes.json"))[read("mobile/version.properties").match(/REQGEN_SCREENS_VERSION=(\S+)/)[1]]);

// ---- 6.4.2: the voucher shows who RECEIVES the money --------------------------------------------------
const rWeb = read("lib/v4/vouchers.ts"), rApp = read("mobile/app/src/lib/vouchers.ts");
const fnOf = (t) => t.slice(t.indexOf("export function receiverOf"));
check("6.4.2: one receiver rule, word for word the same on the website and in the app", rWeb.includes("export function receiverOf") && fnOf(rWeb) === fnOf(rApp));
const pvp = read("app/payment-vouchers/[id]/print/VoucherPrintView.tsx");
check("6.4.2: printed voucher: Payee, Received by and the cash payee are the receiver; Requested by when different", pvp.includes('<LineField label="Payee:" value={receiver.name}') && pvp.includes("voucher.payee_signed_name || receiver.name") && pvp.includes('label="Requested by:"') && !pvp.includes('value={voucher.payee_name || ""}'));
const a4 = read("mobile/app/src/lib/a4.ts");
check("6.4.2: the app's printed voucher too", a4.includes("const rcv = receiverOf(v, schedule, items[0]?.requester_name)") && a4.includes('sbox("Received By", rcv.name') && a4.includes('lf("Requested by:", rcv.requester'));
check("6.4.2: voucher record, lists and signing confirmations show the receiver", read("app/payment-vouchers/[id]/page.tsx").includes("receiverOf(v, schedule, items[0]?.requester_name)") && ["app/payment-vouchers/centre/page.tsx", "app/payment-vouchers/pending/page.tsx", "app/payment-vouchers/approved/page.tsx", "app/payment-vouchers/history/page.tsx", "app/payment-vouchers/print-centre/page.tsx", "app/approvals/vouchers/page.tsx"].every((f) => read(f).includes("receiverOf(")) && read("mobile/app/src/screens/office/Vouchers.tsx").includes('to {receiverOf(v).name || "the payee"}'));

// ---- 6.4.3: the DG is away ----------------------------------------------------------------------------
const dg = read("database/v6_4_3_dg_away.sql");
check("6.4.3: nothing dropped; the Routing Engine and approve_request_step not redefined", !/drop\s+(table|function|policy|trigger|column)/i.test(dg) && !/function public\.(approve_request_step|reqgen_actor_role_for_stage|reqgen_next_route_step|reqgen_stage_candidates)/.test(dg));
check("6.4.3: only Registry or the Super Admin can hand over; only requests at the DG step move", /reqgen_dg_away[\s\S]*if not public\.reqgen_is_registry\(\)/.test(dg) && dg.includes("public.reqgen_key(q.current_stage) = 'dg'"));
check("6.4.3: the Acting for the DG signs only while the DG is away, as \"(for the DG)\"", dg.includes("not public.reqgen_is_available(public.reqgen_dg_user())") && dg.includes("v_name := v_name || ' (for the DG)'") && dg.includes("if not public.reqgen_is_acting_dg(v_actor.id) then"));
check("6.4.3: the stand-in must be a DG backup set by the Super Admin (Routing Engine)", dg.includes("b.is_active and b.user_id = s.id and public.reqgen_key(b.stage) = 'dg'"));
check("6.4.3: website and app show the DG away card and the sign button for the Acting for the DG", read("app/registry/tracking/page.tsx").includes("<DgAwayCard") && read("app/payment-vouchers/[id]/page.tsx").includes("reqgen_am_acting_dg") && read("mobile/app/src/screens/office/Vouchers.tsx").includes("reqgen_am_acting_dg") && read("mobile/app/src/screens/office/Registry.tsx").includes("reqgen_dg_away"));
check("6.4.3: Registry may send the 'approval required' notice to the new holder, nothing else", read("app/api/notifications/sms/request-event/route.ts").includes('const registryMayTell = event === "approval_pending"'));

// ---- 6.4.4: the payee is chosen before the voucher is made ----------------------------------------------
const pay = read("database/v6_4_4_voucher_payee.sql"), gen = read("app/payment-vouchers/new/page.tsx"), appGen = read("mobile/app/src/screens/office/Vouchers.tsx");
check("6.4.4: the payee is never guessed from the bank account name", !/account_name/.test(rWeb.slice(rWeb.indexOf("export function receiverOf"))) && !/account_name/.test(rApp.slice(rApp.indexOf("export function receiverOf"))));
check("6.4.4: website and app: the requesting officer, another staff member, or someone outside IET", gen.includes("<PayeePicker") && read("app/components/v4/PayeePicker.tsx").includes("Someone outside IET") && appGen.includes("Someone outside IET (type the name)") && read("lib/v4/payee.ts") === read("mobile/app/src/lib/payee.ts"));
check("6.4.4: the database saves the chosen payee and the bank details under the payee", pay.includes("payee_name = case when v_payees > 1 then v_payees::text || ' PAYEES' else coalesce(v_payee, payee_name) end") && pay.includes("public.normalize_person_name(v_line.payee_name)") && !/drop\s+(table|function|policy)/i.test(pay));
check("6.4.4: a staff payee must be active; an outside payee needs a name; old screens still pay the requester", pay.includes("coalesce(p.is_active, true)") && pay.includes("length(regexp_replace(coalesce(e->>'payee_name', ''), '[^A-Za-z]', '', 'g')) < 2") && pay.includes("coalesce(p_schedule->0->>'payee_kind', 'requester')"));

// ---- 6.4.4: lighter security, the DG's one-glance approval, Ribbon website, fixes -------------------------
const p2 = read("database/v6_4_4_part2_security_dg.sql");
check("6.4.4: the voucher list accepts Account Officers by position (ALLI fix)", pay.includes("reqgen_pv_user_has_role(auth.uid(), array['admin', 'auditor', 'account', 'accounts', 'accountofficer'])"));
check("6.4.4: idle sign-out 60 minutes; nothing dropped but one check rule replaced at once", p2.includes("check (idle_minutes in (10, 15, 20, 30, 60))") && !/drop\s+(table|function|policy|trigger|column)/i.test(p2) && read("app/components/SessionTimeout.tsx").includes("60 * 60 * 1000"));
check("6.4.4: confirm with the fingerprint or the WhatsApp code (website and app)", read("app/components/kit/CodeHost.tsx").includes("fingerprintAction") && read("app/api/auth/webauthn/route.ts").includes('action === "action-verify"') && read("app/api/auth/webauthn/route.ts").includes('insert({ user_id: stepUser!.user.id, purpose: "action" })') && read("mobile/app/src/screens/Confirm.tsx").includes("Use the WhatsApp code instead"));
check("6.4.4: the DG's one-glance summary, website and app; attachments optional for the DG only", p2.includes("function public.reqgen_dg_brief") && read("app/components/requests/RequestDetailsWorkspace.tsx").includes("<DgBrief") && read("app/components/requests/RequestDetailsWorkspace.tsx").includes("!allAttachmentsCheckedByMe && !isDgStage") && read("mobile/app/src/screens/Detail.tsx").includes("<DgSummary"));
check("6.4.4: Request Tracking shows Direct requests with their receiver; answered ones leave the list", p2.includes("then 'Direct request'") && p2.includes("'Answered', 'Declined'"));
check("6.4.4: Ribbon website in IET gold; Glass look retired", read("app/layout.tsx").includes('import "./v4/v644-ribbon.css";') && read("app/components/v4/AppFrame.tsx").includes("rb-side") && !read("app/components/v4/AppFrame.tsx").includes("applyLook("));
const noPhone = ["app/components/v4/AppFrame.tsx", "app/components/PublicAuthShell.tsx", "app/components/v4/PhoneNav.tsx", "mobile/app/src/screens/Me.tsx"].every((f) => !/0803\s?119\s?7746|2348031197746/.test(read(f)));
check("6.4.4: the developer's phone number is shown nowhere; WhatsApp opens through /go/whatsapp", noPhone && read("app/go/whatsapp/route.ts").includes("wa.me"));

// ---- 6.4.5: touches after 6.4.4 went live ----------------------------------------------------------------
const rib = read("app/v4/v644-ribbon.css"), fr = read("app/components/v4/AppFrame.tsx");
check("6.4.5: Acting as reads clearly in the light top bar", rib.includes(".rb-top .v4-acting-txt strong"));
check("6.4.5: Developed by Barderian Enterprises carries the logo and opens barderians.com.ng", (fr.match(/className="rb-dev" href="https:\/\/barderians\.com\.ng"/g) || []).length === 2);
check("6.4.5: Registry at a glance on the dashboard, with Remind, never titles or amounts", read("app/dashboard/page.tsx").includes("<RegistryGlance />") && !/title|amount/.test(read("app/components/v4/RegistryGlance.tsx").replace(/aria-label|<title>|rgx-title/g, "").match(/\b(r|v)\.(title|amount)\b/g)?.join("") || ""));
check("6.4.5: action sounds on the website and in the app, with an off switch", read("lib/sound.ts") === read("mobile/app/src/lib/sound.ts") && read("lib/toast.ts").includes("sound(") && fr.includes("<SoundItem />") && read("mobile/app/src/screens/Me.tsx").includes("<SoundSwitch />"));

// ---- 6.4.6: the officer acting for the DG has every DG right ---------------------------------------------
const ad = read("database/v6_4_6_acting_dg_full.sql");
check("6.4.6: database step gives the acting officer the DG's rights only while the DG is away", ad.includes("reqgen_acting_dg_now") && ad.includes("reqgen_role_canon") && ad.includes("reqgen_delete_request") && !/\bdrop\s+(table|column)/i.test(ad));
check("6.4.6: the full paper opens in the viewer for whoever may open the request", read("app/requests/[id]/print/page.tsx").includes("return reviewCopy || canRolePrintRequest(roleSet, req);"));
check("6.4.6: the DG, the acting officer and the Super Admin delete with a reason", read("app/components/requests/RequestDetailsWorkspace.tsx").includes('supabase.rpc("reqgen_delete_request"') && !read("app/components/requests/RequestDetailsWorkspace.tsx").includes("successfully successfully"));
check("6.4.6: changing position shows the real reason", read("app/components/v4/RoleSelect.tsx").includes('title: "Could not change position"'));

// ---- 6.4.7: Single or Multiple payee ------------------------------------------------------------------------
const mp = read("database/v6_4_7_multiple_payees.sql");
check("6.4.7: database step adds Multiple, the list reference and the signing guard, dropping nothing", mp.includes("reqgen_pv_generate_multiple") && mp.includes("reqgen_pv_multi_guard") && mp.includes("reqgen_pv_list_opened") && !/\bdrop\s+(table|column)/i.test(mp));
check("6.4.7: Generate and Manual ask Single or Multiple", read("app/payment-vouchers/new/page.tsx").includes("<PayeeCountChoice") && read("app/payment-vouchers/manual/page.tsx").includes("<PayeeCountChoice"));
check("6.4.7: signers open the list before signing (website and app)", read("app/payment-vouchers/[id]/page.tsx").includes("needsList") && read("mobile/app/src/screens/office/Vouchers.tsx").includes("needsList"));
check("6.4.7: the list prints as the next page", read("app/payment-vouchers/[id]/print/VoucherPrintView.tsx").includes("data-pv-list={id}"));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll ReqGen 6.4.1 checks passed.");
process.exit(failures ? 1 : 0);
