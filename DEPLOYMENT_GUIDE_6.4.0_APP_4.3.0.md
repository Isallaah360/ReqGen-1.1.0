# ReqGen 6.4.0 and app 4.3.0 (build 15): view-only attachments, read before paying, Create voucher, one-page voucher, WhatsApp, one IET look

6.4.0 includes everything in 6.3.2 and both security hotfixes, which you have already run.

## What changes

**Attachments open inside ReqGen (website and app)**
- Pictures, PDF, Word, Excel, PowerPoint and text files open inside ReqGen. Nothing opens in another tab or app.
- Approving officers **view only**. **Download** shows only for:
  - the Super Admin;
  - the Auditor;
  - Account Officers;
  - the person who uploaded the file.

  Every download is written to the request's history.
- A faint line with the viewer's name and the time sits over the file.
- PowerPoint (.pptx) can now be attached.
- "I have checked it" opens only after the file has been viewed.

**Read the full paper first**
- **Treat:** before Treat, the Account Officer opens the full request: the requester, every officer, the DG, signatures and comments.
- **Generate voucher:** each request on the voucher is read in full first.
- **Check, Counter-sign, Authorise and Pay:** the full voucher is read first.
- Each look is remembered, on the website and in the app.

**Create voucher**
- A treated request that has no voucher yet shows **Create voucher**:
  - on the request page;
  - in Finance Processing › Treated.

  It opens Generate with that request already ticked.

**Printing**
- The payment voucher prints on **one A4 page**, from the Print button and from the browser's own Print.

**WhatsApp (your 16 approved templates)**
- **Codes:** ReqGen makes one code. The same code goes by WhatsApp, SMS and e-mail. Only its hash is stored.
- **Notices:** WhatsApp goes first. If Meta accepts it, the SMS is not sent, which saves cost. If not, the SMS goes as before. The e-mail always goes.
- **Speed:** ReqGen waits at most 8 seconds for WhatsApp. A WhatsApp problem never stops a notice.
- **Privacy:** no amounts, payees or request titles on WhatsApp.
- **Code box:** shows "WhatsApp sent".

**App 4.3.0**
- **One look,** in IET blue and gold. You choose only Light, Dark or Match phone. No blur anywhere.
- **Bottom tabs on every page,** and each page shows where you are.
- **Font:** the phone's own font, so text is sharper and the app is smaller.
- **Quick updates:** new screens can arrive without reinstalling. This starts working from 4.3.0, so 4.3.0 itself must be installed once as an APK.
- **The PIN** is stored more safely. Old PINs move over by themselves.
- **Phones:** file names show in full; View and "I have checked it" sit below.

## Step 1. Database (Supabase), 2 minutes

In the Supabase **SQL editor**, run **`database/v6_4_0_upgrade.sql`**.

**Check:** the report at the end lists these. Every row says ready, found or yes:
- `reqgen_paper_views`
- `reqgen_app_bundles`
- `app-files`
- `.pptx`
- `reqgen_whatsapp_log`
- the checks

If a row says **CHECK** or **MISSING**, send me a screenshot of it.

**Safety:** nothing is dropped, and it is safe to run twice.

## Step 2. WhatsApp settings, 5 minutes

You need two values:
- `WHATSAPP_TOKEN`: the same BarderianServer token you use for BaResPro;
- `WHATSAPP_PHONE_ID`: `374271399102572`.

**2a. Vercel** (the website sends from here):
1. Open Vercel, then the **ReqGen** project.
2. Go to **Settings › Environment Variables**.
3. Add `WHATSAPP_TOKEN` and paste the token. Tick **Production** and **Preview**. Click **Save**.
4. Add `WHATSAPP_PHONE_ID` with the value `374271399102572`. Click **Save**.

**2b. Your computer** (the app sends through Supabase):
1. Open `reqgen-web\.env.local` in Notepad.
2. Add these two lines at the bottom, then save:
   ```
   WHATSAPP_TOKEN=paste the token here
   WHATSAPP_PHONE_ID=374271399102572
   ```
   `.env.local` never goes to GitHub; the project's .gitignore keeps it out.
3. Step 3 sends both values to Supabase for you.

**Earlier note corrected:** the templates doc said the token "never goes in Vercel". That was wrong. The website sends its notices from Vercel, so Vercel needs the token, exactly like the Sendchamp key. It still never goes in GitHub, in screenshots or on WhatsApp.

## Step 3. Website, Edge Functions and app (15 minutes)

1. Unzip these over `reqgen-web`, choosing **Replace all** each time:
   - **`ReqGen_v6.4.0_source.zip`** over `reqgen-web`;
   - **`ReqGen_App_Kit_4.3.0.zip`** over its `mobile` folder.
2. Double-click **`DEPLOY_FUNCTIONS.bat`**.
   - It should say **"WhatsApp settings found"**.
   - It sends the secrets to Supabase and puts up the three functions, now with WhatsApp.
3. Double-click **`mobile\MAKE_APP.bat`**.
   - It reads **4.3.0, build 15**, signs with `C:\ReqGen_Key\reqgen-android.keystore` (alias `reqgen`), and puts the APK in `public\downloads`.
   - If the smaller (R8) build fails on your computer, it builds again without R8 by itself.
   - The key and its password never go on GitHub, Vercel or WhatsApp.
4. Push:

```
cd C:\path\to\reqgen-web
git add -A
git commit -m "ReqGen 6.4.0: view-only attachments, read before paying, Create voucher, one-page voucher, WhatsApp; app 4.3.0 one IET look and quick updates"
git push
```

5. Vercel builds by itself.
   - Vercel uses the new WhatsApp settings only in a build made after you saved them.
   - If you saved them after the push, open **Deployments**, then **Redeploy** the latest one.
6. Go to Supabase › Storage › `app-releases`. Upload the new `ReqGen.apk` and copy its public link. Then run:

```
insert into public.reqgen_app_releases (version, build, apk_url, notes)
values ('4.3.0', 15, 'PASTE THE PUBLIC LINK HERE', '{"new":["Attachments open inside ReqGen: pictures, PDF, Word, Excel, PowerPoint and text. Approving officers view only.","Read the full request (or voucher) before you treat, generate, check, sign or pay it.","Create voucher straight from a treated request.","Quick updates: new screens arrive without a reinstall.","Codes and notices also come on WhatsApp."],"fixed":["The tabs at the bottom stay on every page.","File names show in full on phones."],"better":["One look in IET blue and gold, in light or dark.","Each page shows where you are.","The phone''s own font: sharper text and a smaller app."]}');
```

## Step 4. Check it (15 minutes)

**WhatsApp**
- [ ] On the website, do anything that asks for a code. Your phone gets the **same code** on WhatsApp, by SMS and by e-mail. The box shows "WhatsApp sent".
- [ ] Send a test request. The HOD gets the WhatsApp **Approval required** message, and the e-mail. No SMS is sent, because WhatsApp was accepted.
- [ ] In the SQL editor, run:
  ```
  select created_at, intent, template, phone_masked, status, error from public.reqgen_whatsapp_log order by created_at desc limit 20;
  ```
  The rows say **sent**. If a row says **skipped** or **failed**, send me a screenshot. That notice still went by SMS.

**Attachments**
- [ ] As an approving officer, open a request with a PDF. Tap **View**:
  - it opens inside ReqGen;
  - there is no Download button;
  - "I have checked it" opens after viewing.
- [ ] As an Account Officer, the same file shows **Download**.

**Treat and vouchers**
- [ ] **Treat** stays locked until **Read the full request** is opened.
- [ ] A treated request shows **Create voucher**. It opens Generate with the request ticked.
- [ ] Open a voucher and press **Print**. It is **one** A4 page.

**App 4.3.0**
- [ ] Install the 4.3.0 APK. The bottom tabs stay on every page, and each page shows where you are.

## Keep the WhatsApp link alive

The number is connected by coexistence, so two rules apply:
- Open the **WhatsApp Business app** on the 0803 119 7746 phone at least **once every 14 days**.
- Never tap **"Tap to disconnect"**.

If the link drops, notices still go by SMS and e-mail until it is reconnected.

**Emergency switch:** to turn WhatsApp off at once, add `WHATSAPP_ENABLED` = `false`:
- in Vercel, then Redeploy;
- in `.env.local`, then run `DEPLOY_FUNCTIONS.bat`.

## Still waiting (not in this release)

- **Payee on vouchers** ("Who receives the money?": requester or someone else, with bank, OPay, cash or cheque), the missing signatures, and the order Auditor, then Counter Signer, then Signer. This needs from you:
  - the CSV results of `database/v6_4_0_A5_voucher_list_check_READONLY.sql`;
  - one voucher number with a missing signature, and which box is empty;
  - 2 or 3 ALLI request numbers.
- **DIN and ALLI templates:** waiting for the logos and the signers.
- **Google Play:** waiting for the D-U-N-S number.

## Tested before delivery (three full rounds)

**WhatsApp**
- **Against a fake Meta server, 15 checks:**
  - the code and its copy button;
  - the right number of blanks for each template;
  - the language;
  - line breaks cleaned;
  - a template not approved is skipped;
  - a Meta refusal, and the 8-second limit;
  - the switches;
  - the masked log, which never holds the code.
- **Through the real Edge Functions:**
  - one code goes the same to WhatsApp, SMS and e-mail;
  - notices go by WhatsApp with no SMS, and the e-mail still goes;
  - with no WhatsApp set, everything works exactly as before.

**Files, papers and printing**
- **The viewer** with real PDF, Word, Excel, PowerPoint, picture and text files, on the website (1280 wide and phone size) and in the app (412, 360 and 320 wide, light and dark).
- **Treat, Generate, Check, Sign and Pay** stay locked until the paper is read. Downloads are written to the history.
- **Voucher printing:** one page, from the Print button and from Ctrl+P.

**Database and security**
- **The database step,** on a fresh test database, run twice:
  - you can record only your own look;
  - nobody can change or delete a look;
  - staff cannot read the WhatsApp log.
- **The attack round** of both hotfixes.

**Every screen**
- **The app:** every screen, page and flow.
- **The website:** 68 pages at three widths, light and dark.

**Release checks**
- Every release check, the full website build, and the Edge Functions on Deno.
- No known problem in the website or app parts.
