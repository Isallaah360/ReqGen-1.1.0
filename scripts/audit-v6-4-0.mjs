// ReqGen 6.4.0 with app 4.3.0 (build 15): view-only attachments (A1), read the full paper first (A3),
// Create voucher (A4), one-page voucher printing (B6) and the Barderian App Standard BAS-1218 (app).
import fs from "node:fs";
const read = (f) => fs.readFileSync(f, "utf8");
let failures = 0;
const check = (label, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) failures += 1; };

// ---- versions -----------------------------------------------------------------------------------------
const pkg = JSON.parse(read("package.json"));
const props = read("mobile/version.properties");
check("Website 6.4.x in package.json and lib/version.ts", /^6\.4\.\d+$/.test(pkg.version) && read("lib/version.ts").includes(`REQGEN_SEMVER = "${pkg.version}"`));
check("App 4.3.0, build 15 (version.properties and core.ts)", /REQGEN_VERSION_NAME=4\.3\.0/.test(props) && /REQGEN_VERSION_CODE=15/.test(props) && read("mobile/app/src/lib/core.ts").includes('APP_VERSION = "4.3.0"'));

// ---- A1: attachments open inside ReqGen ---------------------------------------------------------------
const fvWeb = read("lib/v4/fileView.ts"), fvApp = read("mobile/app/src/lib/fileView.ts");
check("Viewer: one file shared word for word by the website and the app", fvWeb === fvApp);
check("Viewer: pictures, PDF, Word, Excel, PowerPoint and text are drawn in the page", ["drawImage", "drawPdf", "drawDocx", "drawXlsx", "drawPptx", "fv-text"].every((x) => fvWeb.includes(x)));
check("Viewer: no outside address; the pdf.js reader is packed with ReqGen", !/https?:\/\//.test(fvWeb.replace(/http:\/\/schemas\.openxmlformats\.org[^"]*/g, "")) && read("scripts/copy-viewer-assets.mjs").includes("public/vendor/pdfjs") && read("mobile/app/copy-pdfjs.mjs").includes("public/pdfjs") && pkg.scripts.prebuild.includes("copy-viewer-assets"));
check("Viewer: no save menu on the file, a faint name-and-time line, bigger and smaller", fvWeb.includes('addEventListener("contextmenu", noMenu)') && fvWeb.includes("fv-mark") && fvWeb.includes('"Bigger"'));
const ws = read("app/components/requests/RequestDetailsWorkspace.tsx"), treat = read("app/finance/request/[id]/page.tsx"), pvPage = read("app/payment-vouchers/[id]/page.tsx");
check("Website: attachments are never opened in a new tab or by a signed link", !ws.includes("createSignedUrl") && !treat.includes("createSignedUrl") && !treat.includes("window.open") && !pvPage.includes("window.open(data.signedUrl"));
check("Website: the viewer is used on the request, Treat and voucher pages", [ws, treat, pvPage].every((t) => t.includes("<FileViewer")));
const acc = read("lib/v4/attachmentAccess.ts"), fvc = read("app/components/v4/FileViewer.tsx");
check("Download only for Super Admin, Auditor, Account Officers and the uploader", acc.includes('["auditor", "account", "accounts", "accountofficer"]') && acc.includes('system_account === "superadmin"') && ws.includes("downloadPower || (!!viewing?.uploadedBy && viewing.uploadedBy === me.id)") && fvc.includes("canDownload ?"));
check("Downloads are written to the request's history (and actually sent)", fvc.includes('action_type: "Attachment Downloaded"') && fvc.includes(".then(() => undefined)"));
check("'I have checked it' opens only after the file was viewed (website)", ws.includes("!viewedIds.has(a.id)"));
const det = read("mobile/app/src/screens/Detail.tsx"), vw = read("mobile/app/src/screens/Viewer.tsx"), paper = read("mobile/app/src/lib/paper.ts");
check("App: attachments open in the app's own viewer, not another app", !det.includes("saveAndOpen") && det.includes("<FileScreen") && read("mobile/app/src/screens/office/Vouchers.tsx").includes("<FileScreen"));
check("App: the same download rule", paper.includes('["auditor", "account", "accounts", "accountofficer"]') && paper.includes('me.systemAccount === "superadmin"') && vw.includes("canDownloadAll(me) || (!!file.uploadedBy && file.uploadedBy === me.id)"));
check("PowerPoint (.pptx) may be attached (website and app)", read("app/requests/new/page.tsx").includes(".pptx") && read("mobile/app/src/lib/files.ts").includes(".pptx"));
check("App CSP lets the PDF reader run (worker and picture decoders), still only our database", read("mobile/app/index.html").includes("worker-src 'self' blob:") && read("mobile/app/index.html").includes("'wasm-unsafe-eval'") && /connect-src 'self' https:\/\/\*\.supabase\.co wss:\/\/\*\.supabase\.co;/.test(read("mobile/app/index.html")));

// ---- A3: read the full paper first ----------------------------------------------------------------------
const pr = read("lib/v4/paperReview.ts"), pv = read("app/components/v4/PaperViewer.tsx");
check("Paper viewer: the print page read-only (no menu, no Print), looks recorded", pr.includes("embedded=1&review=1") && pr.includes('from("reqgen_paper_views").insert') && read("app/v4/v4-a4-paper.css").includes("html.rg-review .no-print { display: none !important; }") && pv.includes("e.origin !== window.location.origin"));
check("Treat (website) waits for the full request", treat.includes("!paperRead ?") && treat.includes("disabled={busy || !paperRead}") && ws.includes("action === \"Approve\" && isAccountStage && !papers.seen.has(req.id)"));
check("Generate from Requests waits until every request is read", read("app/payment-vouchers/new/page.tsx").includes("disabled={busy || unread.length > 0}"));
check("Check, Counter-sign, Authorise and Pay wait for the full voucher", pvPage.includes("needsPaper") && (pvPage.match(/busy \|\| !paperRead/g) || []).length >= 4);
const fin = read("mobile/app/src/screens/office/Finance.tsx"), vou = read("mobile/app/src/screens/office/Vouchers.tsx");
check("App: the same rules (Treat, Generate, voucher actions)", det.includes('if (!papers.seen.has(r.id)) { buzz.bad(); toast("Open and read the full request first."') && fin.includes("!papers.seen.has(id) ?") && vou.includes("unread.length") && (vou.includes("paperRead ? setSheet(\"sign\") : mustRead()") || vou.includes("!paperRead ? mustRead() : needsList ? mustList() : setSheet(\"sign\")")));
check("The review copy opens at any stage; printing still needs a completed request", read("app/requests/[id]/print/page.tsx").includes("!isCompletedOrPaid(reqRow.status, reqRow.current_stage) && !isReviewCopy()"));
check("A person who may not open a request is told so in the viewer", read("app/components/requests/RequestAccessGate.tsx").includes("tellViewerPaperDenied(requestId)") && pv.includes("You cannot open this request."));

// ---- A4: Create voucher -----------------------------------------------------------------------------------
check("Create voucher on a treated request (request page, Finance Processing, app)", ws.includes("/payment-vouchers/new?pick=") && read("app/finance/processing/page.tsx").includes("/payment-vouchers/new?pick=") && read("app/payment-vouchers/new/page.tsx").includes('params.get("pick")') && fin.includes("<GenerateVoucher preselect={r.id} />"));

// ---- B6: one-page voucher -----------------------------------------------------------------------------------
const pvPrint = read("app/payment-vouchers/[id]/print/VoucherPrintView.tsx"), a4lib = read("lib/printA4.ts");
check("The voucher prints on one A4 page (Print button and browser Print)", pvPrint.includes("margin: 0;") && pvPrint.includes("height: 296.5mm !important") && a4lib.includes("height: 296.5mm !important") && a4lib.includes("MIN_SCALE = 0.6") && read("app/v4/v4-a4-paper.css").includes("html:has(.rg-a4-page) .s6-top"));

// ---- BAS-1218: the app --------------------------------------------------------------------------------------
const css = read("mobile/app/src/styles.css"), appTsx = read("mobile/app/src/App.tsx"), ui = read("mobile/app/src/ui.tsx");
check("App: one look, no glass, no blur, the phone's own font", !css.includes('[data-look="glass"]') && !/blur\(/.test(css) && !read("mobile/app/src/main.tsx").includes("@fontsource") && css.includes("font-family:system-ui"));
check("App: bottom tabs on every page; sheets drawn above them", appTsx.includes("chrome={<TabBar") && ui.includes("createPortal(") && css.includes("html.tabs-on .scr.in .bar"));
check("App: 'where you are' above every page title", ui.includes('className="where"') && ui.includes('where.join(" › ")'));
const cap = JSON.parse(read("mobile/capacitor.config.json"));
const upd = cap.plugins && cap.plugins.CapacitorUpdater;
check("Updates over the air: Capgo's own servers switched off, 15-second safety", !!upd && upd.autoUpdate === false && upd.statsUrl === "" && upd.updateUrl === "" && upd.channelUrl === "" && upd.appReadyTimeout === 15000);
const mpkg = JSON.parse(read("mobile/package.json")), apkg = JSON.parse(read("mobile/app/package.json"));
check("Updates over the air: the plugin at the agreed version (8.54.2) in the app and the Android project", mpkg.dependencies["@capgo/capacitor-updater"] === "8.54.2" && apkg.dependencies["@capgo/capacitor-updater"] === "8.54.2");
const ota = read("mobile/app/src/lib/ota.ts");
check("Updates over the air: read from reqgen_app_bundles, checked with SHA-256, screens say ready", ota.includes('from("reqgen_app_bundles")') && ota.includes('.lte("min_build", build)') && ota.includes("checksum: row.checksum") && ota.includes("notifyAppReady") && appTsx.includes("screensReady()"));
const mb = read("mobile/tools/make_bundle.mjs");
check("Bundle tool refuses a secret key and prints the SHA-256 and SQL", mb.includes("service_role") && mb.includes('createHash("sha256")') && mb.includes("insert into public.reqgen_app_bundles"));
check("R8 with keep rules for every plugin; MAKE_APP builds again without it if needed", read("mobile/android/app/build.gradle").includes("shrinkResources shrink") && read("mobile/android/app/proguard-rules.pro").includes("-keep class ee.forgr.capacitor_updater.** { *; }") && read("mobile/make_app.ps1").includes("-PREQGEN_MINIFY=false"));
check("App PIN kept as a salted slow fingerprint (PBKDF2), older PINs moved over", read("mobile/app/src/lib/native.ts").includes('name: "PBKDF2"') && read("mobile/app/src/lib/native.ts").includes("oldSha(p)"));

// ---- database step ------------------------------------------------------------------------------------------
const sql = read("database/v6_4_0_upgrade.sql");
check("Database step adds only (nothing dropped), RLS on both new tables", !/drop\s+(table|function|column|schema)/i.test(sql) && sql.includes("alter table public.reqgen_paper_views enable row level security") && sql.includes("alter table public.reqgen_app_bundles enable row level security") && sql.includes("with check (viewed_by = auth.uid())"));

// ---- parts ------------------------------------------------------------------------------------------------
check("Parts: Next.js 16.5.3 and jsPDF 4.2.1 (security fixes)", pkg.dependencies.next === "16.5.3" && apkg.dependencies.jspdf === "4.2.1");

// ---- WhatsApp (6.4.0) ---------------------------------------------------------------------------------------
const waLib = read("lib/whatsapp.ts");
check("WhatsApp: token and phone ID come only from settings, never written in a file", waLib.includes('env("WHATSAPP_TOKEN")') && !/EAA[A-Za-z0-9]{20,}/.test(waLib) && !fs.readdirSync(".").some((f) => /^\.env/.test(f) && read(f).includes("WHATSAPP_TOKEN=EAA")));
check("WhatsApp: the code is ReqGen's own (sent as a blank), never made by WhatsApp", read("lib/server/codeService.ts").includes('intent: "code", phone, params: [code]') && !/randomInt|Math\.random/.test(waLib));
check("WhatsApp: every sender tries WhatsApp first and leaves SMS out only when Meta accepted", ["app/api/notifications/alert/route.ts", "app/api/notifications/sms/request-event/route.ts", "app/api/notifications/sms/request-approval/route.ts", "app/api/pv/remind/route.ts", "app/api/registry/remind/route.ts", "app/api/cron/backup-handover/route.ts"].every((f) => { const t = read(f); return t.includes("whatsappFirst(") && /skipSms/.test(t); }));
check("WhatsApp: no amounts or titles sent; 8-second limit; never throws", !/amount|title/i.test(waLib.split("export async function sendWhatsApp")[1].split("components.push")[0]) && waLib.includes("8000") && read("app/api/pv/remind/route.ts").includes('params: [person.full_name || "Officer", pvNo, stepLabel]'));
check("WhatsApp: in the Edge Functions too, and its log table has RLS", read("scripts/build-edge.mjs").includes('"lib/whatsapp.ts": "whatsapp.ts"') && sql.includes("alter table public.reqgen_whatsapp_log enable row level security"));
check("No old test address left in the notices", !["app/api/pv/remind/route.ts", "app/api/notifications/sms/request-approval/route.ts", "app/api/notifications/sms/request-event/route.ts", "lib/sendchamp.ts"].some((f) => read(f).includes("req-gen-1-1-0")));

console.log(failures ? `\n${failures} check(s) failed.` : "\n6.4.0 audit: PASS");
process.exit(failures ? 1 : 0);
