# ReqGen 6.4.6: the officer acting for the DG has every DG right

Built on 6.4.5. If 6.4.5 is not live yet, this package includes it as well. Website only. The app screens stay 4.3.5, so there is no new APK and no new quick update.

## What changes

While the DG is marked **away**, the officer acting for him (Alhaji Nuru, MUHAMMAD NURUDDEEN LEMU) can do everything the DG can do. When the DG is marked **back**, all of it returns to the DG by itself.

- **Approve at the DG step.** This covers every kind of request, Direct requests included. The paper reads "MUHAMMAD NURUDDEEN LEMU (for the DG)".
- **Sign and authorise payment vouchers** for the DG.
- **Open the full paper and the attachments** of a request that is with him. Before, the paper opened, closed at once and said "not permitted".
- **Change position** from Director of Department to General Secretary and back. The cause of the fault: his position was saved as "gensec", and the check did not see that "gensec" and "General Secretary" are the same position. If a change is refused now, the box says why and lists his positions.
- **Delete a request with a reason**, for example "testing the route":
  - Who can delete: the DG, or the officer acting for him, when the request is with him. The Super Admin can delete any open request.
  - The reason goes into the history and to the requester.
  - Paid or closed requests can't be deleted, and nor can requests on a voucher (cancel the voucher first).
  - The requester can still delete his own request early, as before.

Nothing is dropped. Every rule on who sees balances stays the same.

## Step 1. Database (3 minutes)

1. Supabase › SQL Editor › New query.
2. Open **`database/v6_4_6_acting_dg_full.sql`** in Notepad, copy everything, paste it in and press **Run**.
3. The last result is a short report. Check that it shows:
   - the DG, and whether he is available or away;
   - who acts for him now;
   - what is waiting at the DG step.

   If the DG shows as **available**, Nuru has no DG rights yet. Registry must press **The DG is away** in Request Tracking and hand over to him.

It is safe to run again.

## Step 2. Website (5 minutes)

1. Unzip **`ReqGen_v6.4.6_source.zip`** over `reqgen-web` and choose **Replace all**.
2. Push:
```
cd C:\path\to\reqgen-web
git add -A
git commit -m "ReqGen 6.4.6: the officer acting for the DG has every DG right; position change fixed; delete with a reason"
git push
```
3. Vercel builds by itself. There are no Edge Function changes.

## Step 3. Check it with Alhaji Nuru (5 minutes)

- [ ] Registry: Request Tracking shows "MUHAMMAD NURUDDEEN LEMU acts for the DG". If it doesn't, press **The DG is away** and hand over.
- [ ] Nuru signs out and back in, then changes position to **General Secretary**. It changes.
- [ ] He opens a request that is waiting for the DG and presses **Full paper**. The paper stays open, and the attachments open too.
- [ ] He approves it with the WhatsApp code or the fingerprint. The paper reads "MUHAMMAD NURUDDEEN LEMU (for the DG)".
- [ ] He opens a test request, presses **Delete**, confirms with the code, writes "testing the route" and presses **Delete request**. The request leaves his list.
- [ ] Registry presses **The DG is back**. Nuru no longer sees DG work.

## Tested before delivery (three full rounds, all clean)

Every check was run on a copy of the database, never on the live one.

- **While the DG is away**, Nuru has DG rights and other staff do not:
  - he approves a Direct request;
  - he signs a voucher "(for the DG)";
  - he switches to General Secretary, even though his position is saved as "gensec", and back to DOD;
  - he deletes a test request with "testing the route", and the history reads "Deleted by Alhaji Nuru (the officer acting for the DG). Reason: testing the route".
- **Refused, as it should be:**
  - a delete with no reason;
  - a request on a voucher;
  - a request that is not with him;
  - staff trying to delete;
  - a position he does not hold.
- **Before the DG is marked away, and after he is back,** Nuru has no DG rights. The real DG keeps all of his.
- **Screens (computer and phone width):**
  - the full paper opens for the officer holding the request;
  - Delete asks for the reason and sends it;
  - the DG summary never falls over.
- **Everything from 6.4.5 and before again:** all the database steps, the DG away hand-over, the payee, Registry Watch, the Ribbon screens, every release check, the app screens build and the Edge Functions.
