# ReqGen changelog

## 6.4.7 (23 Dec 2026), with the app screens 4.3.6 (quick update, no new APK)

Database step: `database/v6_4_7_multiple_payees.sql` (adds columns, one table and a signing guard; nothing dropped; it can be run again). Single or Multiple payee (owner and Mallam Abdulaziz, 23 Dec; approved mockup):
- Generate from Requests and the Manual voucher ask "Paid to one person or many?". Single works as before.
- Multiple: no bank details are typed. The Account Officer chooses the list from the request's files or uploads it (Excel, CSV, PDF or a photo) and types the number of people. Paid by transfer only.
- The voucher reads MULTIPLE PAYEES (n), AS PER ATTACHED, REF PV-YYYY-NNNN/ATT-n. The list is always kept as the voucher's own file, so every signer can open it.
- The Auditor, the Counter Signer and the DG (or the officer acting for him) must open the list before they sign, on the website and in the app. The database refuses a signature otherwise.
- An Excel or CSV list is counted: people on the list and its total, beside the voucher amount, green when they agree, red when they do not.
- Printing a Multiple voucher prints the list as the next page(s).
- Print preview: a voucher with a second page shows its pages one under another.

## 6.4.6 (23 Dec 2026), website only (the app screens stay 4.3.5)

Database step: `database/v6_4_6_acting_dg_full.sql` (replaces functions; nothing dropped; it can be run again). The officer acting for the DG (owner, 23 Dec): while the DG is marked away, he has every right the DG has; when the DG is marked back, they all return to the DG.
- Approving every kind of request at the DG step, Direct requests included, signed "<name> (for the DG)".
- Signing and authorising payment vouchers for the DG.
- Opening the full paper and the attachments of a request that is with him (the paper used to open and close with "not permitted").
- Changing position: a position saved as "gensec" is now matched to General Secretary, and a refusal now says why and lists the person's positions.
- Deleting a request: the DG, or the officer acting for him, can delete a request that is with him (for example a route test), and the Super Admin any open request, each with a written reason that goes into the history and to the requester. Not for paid or closed requests, or those on a voucher. The requester can still delete early, as before.
- The DG's summary never falls over when a request has no trail or history yet.

## 6.4.5 (22 Dec 2026), with the app screens 4.3.5 (quick update, no new APK)

No database step. Touches after 6.4.4 went live (owner, 22 Dec):
- The "Acting as" button in the top bar now shows the position clearly (its text was white on the light bar).
- "Developed by Barderian Enterprises" in every footer now carries the Barderian logo and opens barderians.com.ng.
- Registry's dashboard: "Registry at a glance": requests and vouchers waiting, those waiting 3 days or more, today's movement, the DG's status, and each waiting request and voucher with where it is, with whom, for how long, and Remind. Numbers, offices and people only.
- Soft sounds for actions (website and app): sent, approved and paid; saved; errors; new notifications. Made by the browser itself, no files. Off in the account menu (website) or Settings (app).

## 6.4.4 (22 Dec 2026), with the app screens 4.3.4 (quick update, no new APK)

Includes 6.4.1 to 6.4.3. Database steps: `database/v6_4_4_voucher_payee.sql` and `database/v6_4_4_part2_security_dg.sql` (replace functions; one check rule replaced; nothing dropped).

### The website in the approved Ribbon design, IET gold (owner, 22 Dec)
- A soft champagne-gold side menu, a light top bar with search and the date and time, bright gold buttons with dark text, the IET logo colours throughout, light and dark. The Glass look is retired.
- Home: the IET logo in a slowly turning ring, a moving strip of notices, "How a request moves" in five steps, and the app.
- Sign in and the other public pages: one wide two-part card with taller fields; create account uses the whole card.
- A full footer: IET, ReqGen links, "Developed by Barderian Enterprises" with its logo and services, and contact by WhatsApp, e-mail and social links. The developer's phone number is shown nowhere; WhatsApp opens through /go/whatsapp.
- Smooth, short motion (pages rise in, skeletons shimmer, cards lift); none when the device asks for less. Printing shows only the paper.

### Lighter security (owner, 22 Dec)
- Confirming an action: the WhatsApp code (SMS only if WhatsApp cannot deliver it) with an on-screen keypad, or the fingerprint (website: the computer's fingerprint or Windows Hello; app: unchanged, fingerprint or PIN). The box remembers the way used last.
- The 2FAS code is asked once every 12 hours on each device (already the rule, kept).
- Sign-out after no activity: 60 minutes (website), and the app locks after 60 minutes away.

### The DG's one-glance approval (owner, 22 Dec)
- For the DG and the officer acting for him: what it is for, the amount, the subhead it is paid from with the balance before and after, the trail with what each officer said, and similar requests of the last 12 months. The full paper and attachments open only if he wants. One button approves, with the fingerprint or the WhatsApp code. Website and app.

### Fixes
- ALLI: treated requests now reach "Generate from Requests" for Account Officers who hold the role through their positions (the list only read the old single role).
- Request Tracking: Direct requests show "Direct request" with the person they were sent to; answered ones leave the waiting list.
- Vouchers: empty signature boxes on vouchers already signed are filled from the signer's saved signature.

### The payee is chosen before the voucher is made (owner's instruction, 22 Dec)
- Generate from Requests (website and app): a Payee dropdown for each requester on the voucher: the requesting officer (default), another staff member on ReqGen (that office's staff first), or someone outside IET with the name and bank details typed by hand. Cash and cheque use the same choice.
- The voucher's Payee, Cash paid to and Received By show the chosen payee; "Requested by" shows the requester when it is someone else. 6.4.2's guess from the bank account name is removed.
- Bank details are saved under the payee (before, they were saved under the requester even for someone else's account), so an outside vendor's details come back next time.
- A staff payee who is not the requester is told. The history says "Payee: ... (outside IET), requested by ...".

## 6.4.3 (22 Dec 2026), with the app screens 4.3.3 (quick update, no new APK)

Includes 6.4.1 and 6.4.2. Database step: `database/v6_4_3_dg_away.sql` (adds; drops nothing).

### The DG is away (owner's instruction, 22 Dec)
- Registry (or the Super Admin) taps "The DG is away" on Request Tracking: every request waiting at the DG step moves at once to the Acting for the DG (the DG backup set in Routing Engine › Backups › DG), with a history line, an app notice and the usual WhatsApp, SMS or e-mail. New ones go to him too until the DG is back (this was already in the Routing Engine).
- While the DG is away, the Acting for the DG signs, stamps and authorises payment vouchers waiting for the DG. The voucher and its history show "<name> (for the DG)". He sees them in Approvals.
- "The DG is back" stops it; it can also give back the requests not yet treated.
- The Routing Engine, approve_request_step and the route tables are not changed.

## 6.4.2 (21 Dec 2026), with the app screens 4.3.2 (quick update, no new APK)

Includes everything in 6.4.1. No database step of its own.

### The voucher shows who receives the money (reported 21 Dec)
- A voucher kept the requester's name as the Payee even when the money goes to someone else (the account name of the transfer, or "Cash paid to").
- Now the Payee line, "Received by", the record page, every voucher list and the signing confirmations show the person who receives the money. When that is not the requester, "Requested by" shows the requester.
- One rule (receiverOf), the same on the website and in the app. Nothing stored is changed, so old vouchers print correctly too.

## 6.4.1 (21 Dec 2026), with the app screens 4.3.1 (quick update, no new APK)

Registry Watch: Registry is told about every request and payment voucher from the moment it is sent until it is finally treated, and can remind whoever holds it. Database step: `database/v6_4_1_registry_watch.sql` (adds; drops nothing). The Edge Functions are deployed again.

### Registry Watch
- New request, moved, returned, sent again, completed, not approved and withdrawn: Registry is told each time, with the request number, who sent or treated it, and who holds it now and at which step. Any office, any kind of request, Direct requests included.
- Payment vouchers (from requests and manual): check, counter signature, DG, authorised for payment, returned, paid, rejected and cancelled.
- In the bell at once; by WhatsApp (SMS only if WhatsApp is not accepted) and e-mail within about a minute.
- Never titles, amounts, payees or contents. The person who made the move is not told about it.
- Database triggers that can never stop or slow a request or voucher; the Routing Engine is not changed. Switches: REGISTRY_WATCH_ON, REGISTRY_WATCH_EMAIL.
- Two new WhatsApp templates for Meta: reqgen_registry_request_update and reqgen_registry_voucher_update. Until they are approved, the SMS goes instead.

### Registry follow-up
- Request Tracking lists every payment voucher that is waiting (website and app), with Remind. Registry may now remind voucher holders, including the Account Officer for payment or correction.

### Registry sending its own request (reported 20 Dec)
- After sending as Registry, ReqGen opens My Requests with "Request ... sent" instead of a page Registry may not open. "Open as Staff" switches and opens it in one tap.

### App
- Quick updates: MAKE_QUICK_UPDATE.bat packs new app screens with no new APK and no signing key.

## 6.4.0 (18 Dec 2026), with the app 4.3.0 (build 15)

Attachments open inside ReqGen, the full paper is read before money moves, Create voucher, one-page voucher printing, and the Barderian App Standard (BAS-1218) for the app. Database step: `database/v6_4_0_upgrade.sql` (adds; drops nothing). The Edge Functions are deployed again (WhatsApp).

### Attachments, view only (A1)
- Pictures, PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx) and text files open inside ReqGen, on the website and in the app. Nothing opens in another tab or app.
- Approving officers view only. Download shows only for the Super Admin, the Auditor, Account Officers and the person who uploaded the file. Each download is written to the request's history.
- A faint line with the viewer's name and the time is drawn over the file. Bigger and smaller buttons on phones.
- PowerPoint (.pptx) can now be attached. Old .doc, .xls and .ppt files show a note asking for the newer format.
- "I have checked it" opens only after the file has been viewed.

### Read the full paper first (A3)
- Before Treat (website and app), the Account Officer opens the full request: requester, every approving officer and the DG, with signatures and comments.
- Before generating a voucher from requests, each request on it is read in full. Before Check, Counter-sign, Authorise or Pay, the full voucher is read.
- Each look is recorded (reqgen_paper_views), so it is remembered on the website and in the app.

### Create voucher (A4)
- A treated request still waiting for its voucher shows Create voucher (request page and Finance Processing, Treated), which opens Generate from Requests with it ticked.

### Printing (B6)
- The payment voucher prints on one A4 page, from the Print button and from the browser's own Print.

### App 4.3.0 (build 15), Barderian App Standard BAS-1218
- One look in IET blue and gold; only Light, Dark or Match phone is chosen. Glass Dock is retired. No blur anywhere.
- The bottom tabs stay on every page, and each page shows where you are.
- The phone's own font: sharper text and a smaller app.
- Quick updates over the air: new screens arrive without a reinstall (reqgen_app_bundles), checked with SHA-256, and the phone goes back to its last good screens by itself if they do not start in 15 seconds.
- R8 makes the APK smaller; MAKE_APP builds again without it if this computer's tools cannot.
- The app PIN is kept as a salted, slow fingerprint (PBKDF2). Five wrong PINs still ask for the password or the code.

### WhatsApp notices and codes (A6, 20 Dec 2026)
- 16 Meta-approved templates on the Barderian Enterprises number (reqgen_code plus 15 notices). lib/whatsapp.ts reads the approved list from Meta every 10 minutes, so each template is sent with its own blanks and language.
- Codes: the same ReqGen code by WhatsApp, SMS and e-mail; only its hash is stored. Notices: WhatsApp first; the SMS copy only when Meta does not accept it; e-mail always.
- Works on the website (Vercel) and in the app (Edge Functions). 8-second limit; a WhatsApp problem never stops a notice.
- Switches: WHATSAPP_ENABLED, WHATSAPP_REPLACES_SMS, WHATSAPP_CODE_SMS, WHATSAPP_TEMPLATE_NAMES. Log: reqgen_whatsapp_log (phone masked; no code, no words; Super Admin reads).
- No amounts, payees or request titles on WhatsApp. The old test address is gone from the notices.
- The code box shows "WhatsApp sent".

### Phones
- The attachment list keeps the file name on phones; View and "I have checked it" go to a row below.

### Security and parts
- Next.js 16.5.3 and jsPDF 4.2.1 (fixes for published security problems). No known problem is left in the website or app parts.

## 6.3.2 (26 Nov 2026), with the app 4.2.2 (build 14)

Signatures, the Direct message paper, links, error reports with a picture, and the app home screen. Database step: `database/v6_3_2_error_reports.sql` (adds; drops nothing). No Edge Function change.

### Papers and signatures (website and app)
- Every signature prints as ink only: the paper background is removed when it is drawn on the paper, in the app's PDFs too, and always when a signature is saved. "Clean my saved signature" re-saves an older one.
- Every name on a request letter or a payment voucher has its signature: when a step kept no signature of its own, the person's saved signature is used.
- A Direct message prints on its own one-page paper: From (with signature), To (only the people it was sent to), the message with its links, and each answer with its signature. A receiver who prints it sees only their own answer. When it is paid, the DG's approval (with the IET stamp) and the Account's step are added. A very long message still fits one page, with a note to scan the code for the rest.

### Links
- Web addresses in messages and comments are tappable on the website and in the app.

### Error reports with a picture
- When the app meets a real error, it takes a picture of the screen and sends the report; the Super Admin gets a notice at once. Reports and pictures are in Administration, Diagnostics (Super Admin and Developer only). Normal messages to the user are not reported as errors.
- If a screen breaks, a calm page says the report was sent, with a button to open ReqGen again.

### App 4.2.2 (build 14)
- Home shows two rows of app icons; the four-squares More icon opens every page you can open, office by office, with a search.
- Every icon has its own picture; Settings is a gear and Profile is a person.
- Glass Dock has Light, Dark and Match phone, like Icon Grid. Dark Icon Grid is deep IET blue, not black.
- Sign out is the bright IET red bar of the Glass mock-up, in every look.
- Take a photo or Choose a file wherever attachments are added, and for the profile photo. The app asks for the camera the first time; no storage permission is needed.
- Google Play: MAKE_PLAY.bat builds the signed Google Play file (.aab). That copy never downloads updates itself; Google Play updates it.

## 6.3.1 (26 Nov 2026), with the app 4.2.1 (build 13)

A new look for the website and the app. No database step and no Edge Function change.

### Website
- Royal Blue is the default look: the top bar and office menu are IET blue (#146185) with gold highlights. The black bar and the colour strip at the top of every page are gone.
- Glass is a second look anyone can switch to from the menu under their photo (top right). The choice is remembered on that computer.
- The search bar text and its hint are white and light blue on the blue bar, so they are easy to read.
- Dark mode is deep IET blue, not black. The footer is dark blue.
- The home page has the big IET logo again, "Welcome to ReqGen" under it, the sign-in and create-account buttons, the app banner and a moving strip of short notices (it stops when you point at it, and on devices set to reduce motion).
- Gentle animations: buttons lift and press, menu links get a sliding gold underline, pages fade in, cards rise on hover, and saved or sent messages slide in.

### App 4.2.1 (build 13)
- The home screen shows your offices and pages as app icons (New request, Approvals, Direct, My vouchers, My requests, Notices, then every office you hold), with a red count badge where something waits.
- Each office opens to its own page of app icons.
- "Me" is now **Settings**: fingerprint, App PIN, look, light or dark, security and phones, setup guide, notices, app version and update, and Sign out.
- Tap your photo on the home screen to open **Profile**: my account, signature and photo, my access, my activity, notices, about ReqGen, the version and Sign out.
- Two looks: **Icon Grid** (default, IET blue) and **Glass Dock** (frosted glass on deep IET blue). Switch in Settings.
- Button, tab and icon press animations; motion is switched off when the phone asks for less motion.

## 6.3.0 (25 Nov 2026), with the app 4.2.0

Backup officers. Database step: `database/v6_3_0_backup_handover.sql`. Edge Function `reqgen-office` updated.

### Backup officers (website and app)
- Each review step (PD, DOD, HOD, DIN Admin, HR Coordinator, Registrar) of each department can have a backup, set by the Super Admin in the Routing Engine.
- When the officer holding a request does not treat it within 25 working minutes (Monday to Friday, 8:00 AM to 5:00 PM), it moves to the backup, who gets an SMS, an e-mail and an app notice.
- If the backup does not treat it either, it goes back to the officer and stays there, and the Registry is told. When no backup is set, the request stays and the Registry is told once.
- The DG, Account, HR Filing, Direct requests and requests sent back to their sender never move by themselves.
- The Super Admin can change the minutes, days and hours, or switch it off. Every move is written in the request's history.

## 6.2.0 (25 Nov 2026), with the app 4.1.1

The new website look (Blueprint 08) and the app's printed papers matched to the website. No database step.

### The website's new look
- Every signed-in page sits in one plain frame: the IET top bar (logo, search, notices, acting as, your menu), one row of office menus under it, the page path, the page, and the footer.
- The sign-in, sign-up, 2FA and password pages use the same top bar and footer.
- Colours come from the IET logo only: Blue, Gold, Orange and Red on white, with readable dark shades for text. Plain white cards with thin lines, no shadows or glow.
- The old left menu, the phone tab bar and the pointer glow are gone. On phones the search sits on its own row and long buttons wrap, so no page scrolls sideways.

### Times
- Every time on the website and in the app is shown in 12-hour form with AM or PM (for example 8:19 PM).

### App 4.1.1 (build 11)
- The opening screen sits in the middle of the phone, with "Opening ReqGen" and a moving loading bar in the IET colours.
- The request letter and payment voucher PDFs are now laid out exactly as the website prints them: the same header, boxes, signature lines, "Building Bridges" footer, colour stripes and QR check code.
- Paper styles are kept apart from the app's screen styles, so nothing on the paper is resized by the app.

## 6.1.0 (25 Nov 2026), with the app 4.1.0

Steps 2, 3 and 4 of the real app, and HR's rule for requests on both the website and the app. Database step: `database/v6_1_0_requests_hr_rule.sql`. New Edge Function: `reqgen-office`.

### HR's rule (website and app)
- Once a request is sent, only its sender can change it, and only when it is sent back to them. Officers, the Super Admin and the Auditor comment instead. The database enforces it, so no screen can get round it.
- Anyone who can open a request can add a comment. Comments stay on the request, print on page 2 of the letter, and the sender and whoever holds it are told.

### The sender chooses the subhead (website and app)
- Every official request carries the subhead its sender chose. Staff see subhead names only.
- When the amount is typed, ReqGen answers at once: available (blue tick), or not enough (red), with the name of the Auditor to contact. Balances stay private.

### App 4.1.0: every office is an app screen
- Payment Vouchers: Voucher Centre, generate from requests, manual voucher, signing tracker, ready to pay, paid history, print centre, signatories; check, counter-sign, DG sign and stamp, send back, send again, cancel, mark as paid, remind.
- Finance: processing (release the fund and prepare the voucher in one step), bank accounts, officer assignment, budget and subheads, ledgers, transfers, transaction centre with reversals, integrity, settings.
- Registry, Reports (with charts and Excel), Audit (log, workflow trace, reconciliation, master backup), Administration (staff and positions, positions, permissions, departments, Routing Engine, security, diagnostics, financial reset, system accounts) and the Developer Console.
- The IET A4 request letter and payment voucher are made in the app as PDFs, to print or share.
- Staff accounts, reminders, backups and the financial reset run in the new `reqgen-office` Edge Function: the website's own server code, on Supabase. The app never calls the website.

### Fixed
- The website build no longer reads the Supabase functions folder (the Vercel "Cannot find name Deno" error).
- The app build ignores files left over from app 3.x.

## 5.0.2 (24 Nov 2026), with the app 3.0.2

The app now does every office job itself. On the website, long choices in lists are shown in full. No new database step beyond 5.0.0 and 5.0.1.

### New (app 3.0.2)
- Every office opens inside the app with the app header and Back: Finance, Payment Vouchers (generate from requests, manual voucher, signatories, check, counter-sign, DG sign and stamp, mark as paid, print), Registry, Reports, Audit, Administration, My Account and Developer. Nothing sends you to the website.
- Printing a request or a voucher makes the standard IET A4 PDF (one page, with the request and PV numbers) on the phone and opens it, ready to print or share.
- Excel, CSV and backup downloads and attachments are saved on the phone and opened.
- New approvals and notices arrive while the app is open: a short banner, a buzz, and the lists refresh themselves.

### Fixed
- Long choices in drop-down lists (accounts, subheads, staff names) were cut with "…". They now wrap and show in full, on the website and in the app.
- Phones: tab rows wrap onto a second line instead of hiding the last tab off the edge; request and voucher numbers in lists are no longer split across two lines; on very small phones (320 px) the list filters stack one under the other.
- Phones: the A4 preview of a request or voucher shows the whole sheet, made smaller to fit, instead of being cut at the sides. Printing is unchanged.
- Dark mode: A4 previews keep light paper colours in table heads and shaded boxes too.
- No purple: the last purple chart and label colours are now IET teal and navy.

### 5.0.1 (database only)
- database/v5_0_1_rls_fix.sql: the requests and direct-request rules no longer loop ("infinite recursion"), and photo and signature uploads work again ("database schema is invalid").

## 5.0.0 (24 Nov 2026), with the app 3.0.0

The Blueprint 07 "Super App" look, the direct-request fix and full Super Admin editing. One small database step: database/v5_0_0_status_fix.sql (adds two allowed statuses; nothing is removed). The approval rules are unchanged. Printed requests and vouchers keep the IET standard templates exactly.

### New
- Two themes, Sand (warm sand with IET blue) and Gold (the gold of the IET logo), each Light, Dark or Match device. My Account › Appearance on the website, Me › Appearance in the app.
- Plus Jakarta Sans everywhere, kept on our own server and packed inside the app (no Google, no trackers).
- New sign-in pages: the big floating IET logo and a large "ReqGen", with "Gen" in the theme colour. The same on 2FA, reset password and create account.
- Super Admin: Edit details now changes the full name, the sign-in e-mail, the phone for SMS codes and the department. The password stays the same.
- App 3.0.0: the new look on every screen (full-width bottom bar with a round New button, softer cards), and "Your offices" on Home for every office the position allows.

### Changed (owner's instruction)
- Registry belongs to the PA to the DG and the Super Admin only. The DG, the Auditor, Finance and the Registrar no longer open Registry, Request Tracking or Registry Reports. Registry logs files into and out of the DG's office, tracks every request, reminds whoever holds it, and never sees request contents. Database step 2: database/v5_0_0_step2_registry_pa.sql.
- One "PA to the DG": the old spellings ("pa to the dg" and others) are moved onto it and switched off. The PA to the DG also holds Registry, shown as one position.

### Fixed
- Direct requests stopped with "new row for relation requests violates check constraint requests_status_check". The statuses "Sent directly" and "Answered" were never allowed. The 5.0.0 SQL adds them and keeps every status already in use.

## 4.7.1 (23 Nov 2026), with the app 2.0.1

One standard for checks, the same on the website and in the app. No database step.

### Changed
- Signing in: password, then the code from the authenticator app (2FA), on the website and in the app. The app no longer signs in with an SMS code. After that, the app opens with the fingerprint or the app PIN.
- Every action is confirmed with the 6-digit code sent by SMS and e-mail: sending, approving, sending back, declining, forwarding, correcting, deleting, withdrawing, reopening, changing the subhead, Finance and voucher actions, deleting an account, and the Super Admin jobs (finance reset, restore, handover). The authenticator is used only to sign in (and for password and 2FA changes).
- When a request moves on, the person who sent it gets an SMS and an e-mail too, as well as the person who now has it. The app sends the same notices as the website.

### Fixed
- App: the Me page and long lists were cut off on some phones (rows such as "Password and signature" were hidden). Boxes are no longer squeezed; the page scrolls.
- The vercel.app address showed "This fingerprint request came from a different website". A fingerprint belongs to the address it was set up on, so it is offered only on ietreqgen.barderians.com.ng; on other addresses ReqGen asks for the authenticator code.

## 4.7.0 (23 Nov 2026)

With the ReqGen real app 2.0.0 and the Barderian Privacy and Lightness Check. Needs the database step database/v4_7_0_upgrade.sql (safe to run twice; nothing is dropped). The routing engine and the approval rules are unchanged.

### New
- One 6-digit code for every send and every decision. ReqGen sends it by SMS (sender name ReqGen) and by e-mail at the same time; either one works. This is the same on ietreqgen.barderians.com.ng, the Vercel address and the app. The database itself refuses a request or a decision without a fresh code, so no screen can skip it.
- Approving no longer needs the authenticator app (this is what stopped the Internal Auditor). The SMS or e-mail code is enough. Delete still uses the authenticator.
- Direct to one or many people, from any departments (up to 50). No HOD, HR, DG or Account step. Each person answers on their own: approve, reply, decline, or forward. To be paid, a receiver forwards it to the DG with the Account Officer. The sender sees each answer and can send a reminder.
- Registry tracking shows the real Direct route: sent by, then each person and their answer. Registry still never sees the title, amount or message.
- Everyone is told at once: SMS, e-mail and an in-app notice when a request reaches them. The SMS and e-mail carry the request number and what to do, never the title or amount.
- "What the officers said": every comment and approval on a request, oldest first, so the DG sees what each officer said. Printing adds it as page 2, "Comments and approvals on REQ...". Page 1 is unchanged.
- ReqGen app 2.0.0: a real app. Every screen is inside the APK (Home, Requests, New, Direct, Approvals, Me), with PIN and fingerprint, sheets from the bottom, pull to refresh, swipe back and saved lists for weak network. Only the data comes from our database.

### Fixed
- Password reset: the link from the e-mail opened "This reset link is not valid any more" when it opened inside the app (1.0.2). The reset page now reads the link in every form, clears the one-time key from the address, and explains an expired or used link. Links opened in app 1.0.2 now load the page fully.
- A person sent a Direct request could not open it ("Request details are restricted"). They can now open it and answer.
- Approve and Send back no longer require the authenticator app to be set up.
- If `SENDCHAMP_SENDER_NAME` is missing, SMS go out as ReqGen (the approved sender name).

### Better (Privacy and Lightness Check)
- Content Security Policy on the website and in the app: they may talk only to our website and our database.
- Unused images and files removed; an unused package removed.
- E-mails no longer carry request titles.

### Unchanged on purpose
- Routing engine and approval rules, the home page design, page 1 of every print-out, who can see subhead balances, and the IET stamp rule.

## 4.6.12 (22 Nov 2026)

Blueprint 06 (ReqGen) and Blueprint 00 (the Barderian Design & Motion Kit), in IET colours. Design and motion only: no database step, no change to the routing engine or any approval rule, and print-outs are unchanged.

### New
- The approval route on a request is a vertical timeline. Done steps are filled, the current step pulses softly, and a vacant step the route skipped shows dashed.
- Approve and Reject open a centred box with a comment box. Reject needs the reason, and its red button is never the default.
- After you approve, your step fills at once while it saves. If the save fails, it rolls back with a short message.
- When the Director General gives final approval, the IET stamp lands beside the signature on screen (once). The printed letter is unchanged.
- New request: "Draft saved" with a tick, and "Request sent" with the request number.
- Payment vouchers: requests are cards you tap to choose, with a live "7 of 10". An 11th is refused with a short message.
- Budget and Subheads: a subhead over budget shows a red bar with "Over budget" and the block message.
- The QR check page shows a big green tick for a genuine record, or a red cross with the reason.
- A new website version shows "New version is ready" with Refresh. The app's update box shows the download as "1,204 KB of 4,812 KB", with Cancel.
- Open-source credits page (/credits) and THIRD-PARTY-LICENSES.txt, linked from the footer and from Me, Settings, About in the app.

### Better
- Every confirm box is centred on every screen, enters with a small scale (240 ms) and starts on the safe button for anything risky.
- Ordinary saves show a short message in the centre for 2.5 s. The big tick is kept for real milestones: request sent, an approval, a payment.
- The idle sign-out warning is a centred box with a countdown ring. The 15-minute rule is unchanged.
- New items slide into lists (my requests, approvals, notifications, voucher cards). The bell's dot pops when a new notification arrives.
- Numbers on summary tiles count up once when you first see them (about 1.4 s).
- Busy buttons keep their size and show a small spinner. A second tap does nothing.
- On phones, the orange marker slides to the tab you open.
- Icons use a 2 px stroke. Empty lists show a small drawing and one next step.
- Reduce motion on the phone, Data Saver and low-power phones get instant changes with no animation.

### Fixed (found by the page-by-page check)
- Dark mode: the small orange count badges (menu counts, the bell, numbered steps, the Super Admin avatar) had white text on light orange. They now have navy text.
- Dark mode: A4 report previews turned dark on screen. They now stay white paper with black ink, as they print.
- Permissions matrix: "route", "own" and "no" are easier to read in both modes.
- Wording: long dashes and dot bullets replaced across the screens ("GA05: Fuel", "Personal, Fund", "1 Sep 2026 to 31 Aug 2027"). The values stored in the database are unchanged.
- Phones: buttons, tabs, month arrows and links are at least 44 px tall. On 320 px phones, the transaction report and the budget box no longer push the page sideways.
- The error and "page not found" boxes are in IET colours.
- The footer starts below the screen, so content loading in no longer pushes it about.

### Unchanged on purpose
- Home page design, routing engine and every approval rule, request and voucher print-outs, the database, role names, who can see subhead balances, and the IET stamp rule.
