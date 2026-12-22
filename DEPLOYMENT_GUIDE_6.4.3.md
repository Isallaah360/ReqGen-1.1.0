# ReqGen 6.4.3: the DG is away, Registry Watch, and the voucher shows who receives the money (app screens 4.3.3, quick update)

Built on 6.4.0, which is live. 6.4.3 includes 6.4.1 and 6.4.2: do only this guide. No new APK: the app's new screens go out as a quick update.

## The DG is away (new in 6.4.3)

**Requests (this already worked in the Routing Engine):** mark the DG away. Every request waiting for him moves at once to the Acting for the DG (Muhammad Nuruddeen Lemu, the DG backup in Routing Engine › Backups › DG), and new ones go to him too. He approves as acting DG, with his own name and signature.

**Vouchers (new):** while the DG is away, the Acting for the DG:
- signs, stamps and authorises the payment vouchers waiting for the DG;
- sees them in Approvals;
- the voucher and its history show "MUHAMMAD NURUDDEEN LEMU (for the DG)".

**Registry (new):** Request Tracking now has a **Director General** card. It shows how many requests and vouchers wait for the DG. It has two buttons:
- **The DG is away:** confirmed with your code, it hands everything to the Acting for the DG. He is told by WhatsApp, SMS or e-mail.
- **The DG is back:** with a tick box, it can also give the DG back the requests not yet treated.

The Super Admin can still use Routing Engine › Mark away; both do the same thing.

**When the DG is back, it all stops by itself:** the Acting for the DG can no longer sign for him.

## The voucher payee (fixed in 6.4.2)
- **Before:** a voucher showed the requester as the Payee and under "Received by", even when the money goes to someone else.
- **Now:** the Payee line, "Received by", the voucher record, every voucher list and the signing confirmations show the person who **receives** the money:
  - the account name of the transfer;
  - or the "Cash paid to" name.
- **"Requested by":** when the receiver is not the requester, this line shows the requester.
- **Old vouchers print correctly too.** Nothing stored was changed, only how it is shown.

## What changes

**Registry is told about every move.** From the moment a request is sent, Registry (the PA to the DG) gets a notice each time it:
- is sent: "New request REQ-… sent by Aisha Danladi, now with Malam Musa Bello (HOD)";
- moves: "treated by Malam Musa Bello, now with the Director General (DG)";
- is returned for correction, or corrected and sent again;
- is completed, not approved or withdrawn ("Nothing more to follow up").

This covers every office and every kind of request, Direct requests included.

**The same for every payment voucher,** from requests or manual:
- with the Auditor for check;
- with the Counter Signer;
- with the DG;
- authorised and with the Account Officer for payment;
- returned, paid, rejected or cancelled.

**How Registry hears:**
- **In the ReqGen bell,** at once.
- **WhatsApp,** within about a minute. If WhatsApp is not accepted, an SMS goes instead.
- **E-mail,** within about a minute.

**What the notices say:** only numbers, people and steps. Never titles, amounts, payees or contents. The person who made the move is not told about their own move.

**Registry can remind anyone holding a voucher.** Request Tracking now has a **Payment vouchers waiting** list (website and app) with **Remind** on each voucher. The reminder goes to:
- the Auditor;
- the Counter Signer;
- the DG;
- or the Account Officer, when the voucher is waiting for payment or correction.

Requests already had Remind.

**Registry sending its own request** no longer lands on "This page is not open to you". It opens My Requests with "Request … sent", and **Open as Staff** opens it in one tap.

**Safety:** the database watches requests and vouchers with triggers that can never stop or slow them. The Routing Engine is not changed.

## Step 1. Database (2 minutes)

In the Supabase SQL editor, run **`database/v6_4_1_registry_watch.sql`**.

**Check the report at the end.** Every row should say **OK**:
- the triggers;
- the timer, "every minute";
- "1 holder(s) of Registry" (or more).

**If a row says CHECK:**
- for pg_cron or pg_net: Supabase › Database › Extensions, switch it on, then run the file again;
- for "0 holder(s) of Registry": give the PA to the DG the Registry position (Administration › Staff).

**Safety:** nothing is dropped, and it is safe to run twice.

## Step 1b. Database for the DG away (1 minute)

In the SQL editor, run **`database/v6_4_3_dg_away.sql`**.

**Check the report at the end.** These rows should say OK:
- "the DG": ARZIKA ABUBAKAR RIMAU;
- "set to act for the DG": MUHAMMAD NURUDDEEN LEMU.

**Safety:** nothing is dropped, and it is safe to run twice.

## Step 2. Two new WhatsApp templates (10 minutes, then wait for Meta)

In WhatsApp Manager, create the two templates in `ReqGen_WhatsApp_Templates_Registry_6.4.1.md`:
- `reqgen_registry_request_update`;
- `reqgen_registry_voucher_update`.

Give them the same header, footer and button as the others. Until Meta approves them, Registry gets these updates by SMS, so nothing is missed.

## Step 3. Website and Edge Functions (10 minutes)

1. Unzip **`ReqGen_v6.4.3_source.zip`** over `reqgen-web`, choosing **Replace all**.
2. Double-click **`DEPLOY_FUNCTIONS.bat`**. This puts up the Edge Functions with Registry Watch.
3. Push:
```
cd C:\path\to\reqgen-web
git add -A
git commit -m "ReqGen 6.4.3: DG away (Acting for the DG signs vouchers), voucher shows the receiver, Registry Watch"
git push
```
4. Vercel builds by itself.

## Step 4. App quick update 4.3.3 (5 minutes, no APK)

1. Double-click **`mobile\MAKE_QUICK_UPDATE.bat`**. It builds the new screens and makes two files in the `mobile` folder:
   - `ReqGen-screens-4.3.3.zip`;
   - `ReqGen-screens-4.3.3.sql`.

   It needs no signing key.
2. Go to Supabase › Storage › **app-releases** and upload `ReqGen-screens-4.3.3.zip`.
3. Open `ReqGen-screens-4.3.3.sql` in Notepad. Copy everything into the Supabase SQL editor and press Run. The second line switches the update on.

Phones with ReqGen 4.3.0 take it by themselves the next time the app opens.

## Step 5. Check it (10 minutes)

**Registry notices for requests**
- [ ] As a staff member, send a test request.
- [ ] Within about a minute, the PA to the DG gets "New request REQ-…" in the bell, by e-mail, and by WhatsApp or SMS.
- [ ] The HOD approves it. Registry gets "treated by …, now with … (next step)".

**Vouchers in Request Tracking**
- [ ] As Registry, open Request Tracking. "Payment vouchers waiting" lists the vouchers, with no amounts or payees.
- [ ] Press **Remind** on one. The holder gets it.

**The DG away**
- [ ] Signed in as Muhammad Nuruddeen Lemu, with the DG marked away: open Approvals. The vouchers waiting for the DG are there. Open one, read the full voucher, then tap "Sign, stamp and authorise for the DG". The print shows his name with "(for the DG)".

**The voucher payee**
- [ ] Open the voucher from your screenshot. The Payee is NASIR JIBRIL, "Requested by" is HABIBA USMAN DOKO, and "Received by" is NASIR JIBRIL.

**Registry sending its own request**
- [ ] Acting as Registry, send a request. You land on My Requests with "Request … sent".

**If a Registry notice did not arrive,** run this in the SQL editor and send me a screenshot:
```
select created_at, item_no, title, summary, sent_at, result from public.reqgen_registry_outbox order by created_at desc limit 20;
```

**Switches.** To stop the Registry e-mails but keep the rest:
```
update public.app_settings set value = 'false' where key = 'REGISTRY_WATCH_EMAIL';
```
To stop Registry Watch completely, set `REGISTRY_WATCH_ON` to `false` the same way.

## Tested before delivery (three full rounds)

**The DG away (6.4.3)**
- **Database:**
  - staff are refused;
  - it stops clearly if nobody is set to act;
  - only requests at the DG step move;
  - the Acting for the DG signs as "(for the DG)";
  - the DG himself still signs as himself;
  - after "The DG is back", the Acting for the DG can no longer sign, and the untreated requests can go back;
  - a past return date is refused.
- **Screens,** at computer and phone width:
  - the Registry card;
  - the code;
  - the hand-over and the notices to the new holder;
  - the sign button for the Acting for the DG, and none when the DG is not away.

**The voucher payee (6.4.2)**
- **The receiver rule, 8 cases:** your case, own account, schedule, cash, cash left empty, cheque, many payees, nothing filled in.
- **The printed voucher:** the right Payee, Requested by and Received by, and still one A4 page.
- **The voucher record page,** at computer and phone width.

**Database (fresh copy, step run twice)**
- **Requests:** sent, moved, returned, sent again, at Account, completed, and a Direct request each give the right words.
- **Vouchers:** check, counter signature, DG, authorised and paid each give the right words.
- **No noise:** a change of title or amount sends nothing.
- **Never blocks:** a request still saves even when the watch itself breaks.
- **Who is told:** only active Registry holders get the bell. The switched-off one and the person who acted are left out.
- **Access:** staff cannot read the outbox or the voucher list. The off switch works.

**Edge Functions**
- **Sender with Meta approved:** WhatsApp, no SMS, e-mail.
- **Templates not yet approved:** SMS instead.
- **E-mail switched off:** no e-mail.
- **Protection:** refused without the secret, and never sent twice.

**Voucher remind**
- Registry reaches the Account Officer for payment or correction.
- Staff are refused. A paid voucher is refused. No amount or payee comes back to Registry.

**Screens and release checks**
- **Website screens** at computer and phone width: Registry voucher list and Remind, Open as Staff, the My Requests notice. Staff are unchanged.
- **Build checks:** app screens build with strict type checks; website lint, types and every release check; Edge Functions on Deno.
