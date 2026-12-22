# ReqGen 6.4.5: touches after 6.4.4 (app screens 4.3.5, quick update)

Built on 6.4.4, which is live. **No database step.** No new APK.

## What changes

- **"Acting as"** in the top bar now shows your position clearly. Before, its text was white on the light bar.
- **"Developed by Barderian Enterprises"** in every footer now has the Barderian logo. A click opens barderians.com.ng.
- **Registry's dashboard: "Registry at a glance".** Acting as Registry, the dashboard now shows, without opening Request Tracking:
  - how many requests and vouchers are waiting, and how many have waited 3 days or more;
  - what moved today;
  - whether the DG is available or away;
  - every waiting request and voucher: where it is, with whom, for how long (blue under a day, amber from a day, red from 3 days), and a **Remind** button on each.

  It shows numbers, offices and people only, never titles or amounts.
- **Sounds for actions** (website and app): a soft chime when something is sent, approved or paid, a tick when it is saved, a low tone for an error, and a ding for a new notification.
  - The browser makes the sounds itself: no sound files, nothing sent anywhere.
  - Each person can switch them off: on the website in the account menu (Sounds: On/Off), in the app under Settings › Sounds.
- **The clock** in the top bar shows AM/PM in capitals.

## Step 1. Website (5 minutes)

1. Unzip **`ReqGen_v6.4.5_source.zip`** over `reqgen-web` and choose **Replace all**.
2. Push:
```
cd C:\path\to\reqgen-web
git add -A
git commit -m "ReqGen 6.4.5: Registry at a glance on the dashboard, action sounds, Acting as readable, Barderian logo link in the footer"
git push
```
3. Vercel builds by itself. There are no Edge Function changes, so DEPLOY_FUNCTIONS.bat is not needed.

## Step 2. App quick update 4.3.5 (5 minutes, no APK)

1. Double-click **`mobile\MAKE_QUICK_UPDATE.bat`**. It makes `ReqGen-screens-4.3.5.zip` and `ReqGen-screens-4.3.5.sql`.
2. Supabase › Storage › **app-releases**: upload `ReqGen-screens-4.3.5.zip`.
3. Open `ReqGen-screens-4.3.5.sql` in Notepad, copy everything into the SQL editor and press Run.

## Step 3. Check it (3 minutes)

- [ ] Top bar: "Acting as" shows your position in dark text.
- [ ] Footer: click "Developed by Barderian Enterprises". barderians.com.ng opens.
- [ ] Acting as Registry: the dashboard shows "Registry at a glance". Press Remind on one request.
- [ ] Do any action. A soft sound plays. Account menu › Sounds: Off stops them.

## Tested before delivery (three full rounds, all clean)

- **Registry at a glance:** it lists the waiting request and the vouchers, each with Remind, and never a title or an amount.
- **The top bar and footer:** "Acting as" is readable; the developer link has the logo; the sounds switch is in the account menu.
- **Phone width:** nothing wider than a phone screen.
- **Everything from 6.4.4 again:** the database steps, the DG summary and keypad approval, the payee, Registry Watch, the DG away, every release check, the app screens build and the Edge Functions.
