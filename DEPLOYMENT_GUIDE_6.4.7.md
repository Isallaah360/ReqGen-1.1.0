# ReqGen 6.4.7: Single or Multiple payee on a voucher (app screens 4.3.6)

Built on 6.4.6. It follows the mockup that you and Mallam Abdulaziz approved on 23 Dec. One database step, the website, and an app quick update (no new APK).

## What changes

- **"Paid to one person or many?"** now appears under the payee on both Generate from Requests and the Manual voucher.
  - **Single payee** works exactly as before.
  - **Multiple payees:**
    - The payee becomes "MULTIPLE PAYEES", and no bank details are typed.
    - The Account Officer chooses the list from the files attached to the request, or uploads it (Excel, CSV, PDF or a photo). He then types the number of people on it.
    - Multiple vouchers are paid by transfer only, so Cash and Cheque are switched off.
- **ReqGen makes the reference.** The voucher reads "MULTIPLE PAYEES (24), AS PER ATTACHED, REF PV-2026-0051/ATT-1". The Account Number box shows the same reference.
  - The list is always kept as the voucher's own file, so the Auditor, the Counter Signer and the DG can all open it.
  - A list chosen from the request is copied to the voucher.
- **Everyone opens the list before signing.** This applies to the Auditor, the Counter Signer and the DG, or the officer acting for him, on the website and in the app.
  - The database itself refuses a signature from anyone who has not opened it.
  - Opening it is written in the voucher's history.
- **Automatic count for Excel and CSV lists.** ReqGen shows the people on the list and its total, beside the amount on the voucher.
  - When they agree, the box is green.
  - When they don't, it's red and says what differs, so the checker can send the voucher back.
  - A PDF or a photo can't be counted, so the checker compares it by eye.
- **Printing a Multiple voucher prints the list as the next page(s).** An Excel or CSV list prints as a table, a PDF prints its pages, and a photo prints as the picture.
  - The website print carries the list. The app's PDF shows the MULTIPLE line and the reference.
- **Print preview** now shows a voucher's second page under the first, instead of squeezed beside it. This also fixes combined-transfer vouchers.
- **What doesn't change:** in the app, the Account Officer's Generate screen still makes Single vouchers. Make Multiple vouchers on the website.

## Step 1. Database (3 minutes)

1. Supabase › SQL Editor › New query.
2. Open **`database/v6_4_7_multiple_payees.sql`** in Notepad, copy everything, paste it in and press **Run**.
3. The report at the end should read:
   - payee_mode column: **OK**;
   - functions installed: **6 of 6**;
   - signing guard: **ON**.

Nothing is dropped, and it's safe to run again. Existing vouchers all stay Single and sign as before.

## Step 2. Website (5 minutes)

1. Unzip **`ReqGen_v6.4.7_source.zip`** over `reqgen-web` and choose **Replace all**.
2. Push:
```
cd C:\path\to\reqgen-web
git add -A
git commit -m "ReqGen 6.4.7: Single or Multiple payee on vouchers, list opened before signing, list printed with the voucher"
git push
```
3. Vercel builds by itself. There are no Edge Function changes.

## Step 3. App quick update 4.3.6 (5 minutes, no APK)

1. Double-click **`mobile\MAKE_QUICK_UPDATE.bat`**. It makes `ReqGen-screens-4.3.6.zip` and `ReqGen-screens-4.3.6.sql`.
2. Supabase › Storage › **app-releases**: upload `ReqGen-screens-4.3.6.zip`.
3. Open `ReqGen-screens-4.3.6.sql` in Notepad, copy everything into the SQL editor and press **Run**.

## Step 4. Check it with Mallam Abdulaziz (10 minutes)

- [ ] Generate from Requests: tick a request whose list is attached. Choose **Multiple payees**, choose the list, type the number of people, then sign and generate.
- [ ] The voucher shows "MULTIPLE PAYEES (n), AS PER ATTACHED, REF …/ATT-…".
- [ ] As Auditor: **Check and sign** stays closed until you press **Open …/ATT-…**. For an Excel list, the people and the total show beside the voucher amount.
- [ ] Print the signed voucher. The list comes out as the next page.
- [ ] A Single voucher still works exactly as before.

## Tested before delivery (three full rounds, all clean)

All database checks ran on a copy of the database, never the live one.

**Database:**
- staff can't make a Multiple voucher;
- fewer than 2 people is refused;
- a Multiple voucher is made with one "MULTIPLE, AS PER ATTACHED" line, and the history says how many people;
- nobody can sign before the list is attached;
- the reference is numbered from the voucher's own files (ATT-2 when a bill came first);
- the Auditor and the DG are each refused until they open the list, then sign;
- the list can't change after the Auditor checks;
- a Manual voucher turns Multiple and back to Single;
- a Single voucher signs as before.

**Screens (computer and phone width):**
- Generate: the choice appears, the payee is locked, Cash and Cheque are off, the list is copied from the request to the voucher, and the right details are sent;
- the Auditor's Check and sign opens only after the list is opened;
- the count is green when it matches and red when it doesn't;
- the Account Officer is asked to attach a missing list;
- the print shows the list page;
- the Manual voucher's choice works both ways.

**Everything from 6.4.6 and before, again:** every database step, the acting DG, the payee, Registry Watch, the Ribbon screens, every release check, the app screens build and the Edge Functions.
