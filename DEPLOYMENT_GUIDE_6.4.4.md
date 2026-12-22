# ReqGen 6.4.4: the final consolidated release (website in the Ribbon design, app screens 4.3.4)

Built on 6.4.0 and the 6.4.3 website you already put live. This one package holds everything agreed on 22 December 2026. No new APK: the app's new screens go out as a quick update.

## What is in it

**1. The website in the approved Ribbon design, IET gold**
- A soft champagne-gold side menu, a light top bar with search and the date and time, and bright gold buttons with dark text. Light and dark mode. The Glass look is retired.
- Home: the IET logo in a slowly turning ring, a moving strip of notices, "How a request moves" in five steps, and the app.
- Sign in and the other public pages: one wide two-part card with taller fields. Create account uses the whole card.
- A full footer with IET, the ReqGen links, "Developed by Barderian Enterprises" with its logo and services, and the contacts: WhatsApp, e-mail and the social links.
- Your phone number is shown nowhere. The WhatsApp button opens the chat straight away.
- Smooth, short animations: pages rise in, lists shimmer while loading, cards lift. They are switched off when a device asks for less motion. Printing shows only the paper, still one A4 page.
- The app keeps its own look.

**2. Lighter security**
- **Confirming an action** (approve, sign, create a voucher and the rest): one box with two ways, and either is enough.
  - **WhatsApp code:** sent when the box opens, typed on the keyboard or on the on-screen keypad. If WhatsApp cannot deliver it, it comes by SMS.
  - **Fingerprint:** tap the fingerprint button. On a computer this uses its fingerprint reader or Windows Hello.
  - The box remembers the way you used last time.
- **The 2FAS code** is asked once every 12 hours on each phone or computer.
- **Idle sign-out:** after 60 minutes untouched (it was 15). The app locks after 60 minutes away.

**3. The DG's one-glance approval** (for the DG and the officer acting for him, on the website and in the app)
- What the request is for, the amount, and the subhead it is paid from, with the balance before and after.
- The trail: who raised it, who checked it, what each person said, and when.
- Similar requests from the last 12 months (same subhead or same person), with dates and amounts.
- The full paper and attachments open only if he wants them.
- One **Approve, sign and stamp** button, confirmed with the fingerprint or the WhatsApp code.

**4. Account chooses the payee before the voucher is made**
- The requesting officer, another staff member, or someone outside IET, with the name and bank details typed in.
- The voucher shows that payee, and "Requested by" shows the requester.

**5. Fixes**
- **ALLI:** treated requests now reach Abdulazeez's "Generate from Requests". The 6 waiting ASAP-ALLI requests show up as soon as the database step is run.
- **Request Tracking:** Direct requests show "Direct request" and the person they were sent to. Answered ones leave the waiting list.
- **Vouchers:** empty signature boxes on vouchers that were already signed are filled from the signer's saved signature. A box that already has a signature is never changed.

## Step 1. Database (3 minutes)

1. Open Supabase › SQL editor.
2. Open **`database/v6_4_4_ALL_IN_ONE.sql`**. Copy everything, paste it in, and press **Run**.
3. Check the reports. Every row should say **OK**, plus:
   - "idle sign-out": **60**;
   - "voucher signatures": a number (how many empty boxes were filled; 0 is fine).

It is safe to run twice, and nothing is dropped. The four separate files are in the `database` folder too, if you would rather run them one by one in this order: `v6_4_1_registry_watch.sql`, `v6_4_3_dg_away.sql`, `v6_4_4_voucher_payee.sql`, `v6_4_4_part2_security_dg.sql`.

## Step 2. Website and Edge Functions (10 minutes)

1. Unzip **`ReqGen_v6.4.4_source.zip`** over `reqgen-web` and choose **Replace all**.
2. Double-click **`DEPLOY_FUNCTIONS.bat`**.
3. Push:
```
cd C:\path\to\reqgen-web
git add -A
git commit -m "ReqGen 6.4.4: Ribbon website in IET gold, DG one-glance approval, fingerprint or WhatsApp confirm, payee choice, ALLI and Tracking fixes"
git push
```
4. Vercel builds by itself.

## Step 3. App quick update 4.3.4 (5 minutes, no APK)

1. Double-click **`mobile\MAKE_QUICK_UPDATE.bat`**. It makes `ReqGen-screens-4.3.4.zip` and `ReqGen-screens-4.3.4.sql` in the `mobile` folder.
2. Supabase › Storage › **app-releases**: upload `ReqGen-screens-4.3.4.zip`.
3. Open `ReqGen-screens-4.3.4.sql` in Notepad, copy everything into the SQL editor, and press Run.

## Step 4. Check it (10 minutes)

- [ ] Open the website. The home page is in gold, and the footer shows WhatsApp without your number. Tap WhatsApp: the chat opens.
- [ ] Sign in, then sign out and sign in again on the same computer. No 2FAS code is asked the second time.
- [ ] Approve something. The box offers the WhatsApp code with a keypad, and "Use my fingerprint instead" if the computer has one.
- [ ] As Abdulazeez, open Payment Vouchers › Generate from Requests. The 6 ASAP-ALLI requests are listed.
- [ ] Registry › Request Tracking: REQ-202612-290671 shows "Direct request" with its receiver, and REQ-202611-685193 is gone (it was answered).
- [ ] With the DG (or Alhaji Nuru acting): open a request waiting for him. The summary is at the top, with one Approve button.

## Tested before delivery (three full rounds, all clean)

- **Database:**
  - Registry Watch, the DG away and the payee, on fresh copies, each run twice;
  - the 60-minute rule, and 45 refused;
  - the ALLI list for an Account Officer by position, with staff refused;
  - the DG summary for the DG and the acting DG, with others refused;
  - Direct requests in Tracking;
  - the signature fill.
- **Website, at computer and phone width:**
  - no phone number anywhere, and the WhatsApp link opens the chat;
  - the footer has the developer's logo;
  - the sign-in side panel and tall fields;
  - nothing wider than a phone screen;
  - the side menu;
  - the DG summary (subhead, balance after, trail, history), with the old decision box hidden;
  - the keypad code approves;
  - all the earlier screen tests (Registry, payee, the DG away).
- **Release checks:** lint, type checks and every release check (651+), the app screens build, the Edge Functions on Deno, and voucher printing on one page.
