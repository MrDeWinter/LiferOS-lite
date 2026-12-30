# Going live: step by step

How to put your own LiferOS online: the database, the website, the desktop app's releases and the phones. LiferOS also works without any of this, on one computer (`npm run dev` or `npm run desktop`). Tick each box as you go, in order: the order matters in the places marked ⚠️.

---

## Golden rules

1. **The service-role key (Supabase's "secret" key) never leaves Supabase's dashboard.** It goes nowhere: not in Netlify, not in a `.env` file, not in LiferOS's Settings, not in a message. LiferOS only ever uses the **publishable (anon) key**, which is safe to be public because the database's own rules protect every row.
2. **Nothing from `.env`, `.env.local` or `core/gods-eye-view/.env` goes into a deploy or an installer.** The deploy and release commands check this and stop if they find one. Never switch that check off.
3. **Make your own account first** on the new LiferOS. The first account becomes its owner.
4. **Set up email sending before inviting anyone.** Supabase's built-in email only reaches members of your Supabase team, so people would never get their confirmation emails.
5. **Back up LiferCompanion's signing key.** Without it, phones can't take updates.
6. **Test on the draft address before production**, every time.

---

## Part 1: before you start

- [ ] **Back up these folders** to a USB drive or a password-protected cloud folder (not a public one):
  - `%USERPROFILE%\.liferos`: phones, WhatsApp's link, AI connections, The Business's LiferOS state.
  - `%LOCALAPPDATA%\LiferOS\android\relay-signing` (once you've built LiferCompanion): **its signing key. The important one.**
  - `core\gods-eye-view\.env`: Odin's keys, if you have any.
- [ ] **Choose your web address.** This guide uses `liferos.example.com`. You need access to the domain's DNS settings.
- [ ] **Create the accounts you don't have yet** (all have free plans):
  - [Supabase](https://supabase.com/dashboard), for the database and sign-ins.
  - [Netlify](https://app.netlify.com/signup), for the website.
  - [GitHub](https://github.com/signup), for the desktop app's releases.
  - [Mailjet](https://www.mailjet.com) or another email sender with SMTP, for sign-up emails.

---

## Part 2: the database (Supabase)

- [ ] In [Supabase](https://supabase.com/dashboard), **New project**:
  - Name: `liferos` (or `liferos-production`).
  - Database password: generate it and store it in your password manager. LiferOS never needs it.
  - Region: the one nearest you and the people you invite (in Europe, for example **Frankfurt (eu-central-1)**).
  - Plan: Free.
- [ ] **Run the setup.**
  1. Open LiferOS on your computer (`npm run dev`), Settings → **Online setup** → **Copy the setup**. This copies every migration in order.
  2. In the new project, open **SQL Editor** → New query, paste, and **Run**. It should end with "Success. No rows returned".
  3. If Supabase asks to confirm a destructive operation, read it, then confirm. The setup is safe to run again.
- [ ] **Run the check.** Open **Advisors → Security** in the dashboard. The only warnings to expect are for the function that opens published worlds (`world_site_open`), which signed-out readers may call on purpose.
- [ ] **Authentication → Sign In / Providers → Email**:
  - Email provider: on.
  - Confirm email: **on**.
  - Minimum password length: **8**.
- [ ] **Authentication → URL Configuration**:
  - Site URL: `https://liferos.example.com` (your address from Part 1).
  - Redirect URLs: add `https://liferos.example.com/**`.
  - ⚠️ Without these, password-reset and confirmation links send people to the wrong place.
- [ ] **Email sending through Mailjet.**
  1. In Mailjet, make sure the address the emails come from (for example `liferos@example.com`) is a validated sender, and that your domain has SPF and DKIM set (Mailjet → Account → Domains, or LiferOS's Settings → Mail domain check).
  2. In Supabase, open **Authentication → Emails → SMTP Settings** (if it has moved, search "SMTP" in the dashboard) and fill in:
     - Enable custom SMTP: on.
     - Sender email: `liferos@example.com`. Sender name: `LiferOS`.
     - Host: `in-v3.mailjet.com`, port `587`.
     - Username: your Mailjet **API key**. Password: your Mailjet **secret key**.
  3. Mailjet's free plan sends 200 emails a day. That's plenty for sign-ups and resets.
- [ ] **Copy two values** for later from **Project Settings → API Keys** (or Data API):
  - The **Project URL** (`https://xxxx.supabase.co`).
  - The **publishable key** (starts `sb_publishable_`, or the legacy `anon` key).
  - Not the secret / service_role key (golden rule 1).

---

## Part 3: the website on Netlify

- [ ] **Install Netlify's command line** once: open a terminal in the LiferOS folder and run
  ```
  npm install -g netlify-cli
  netlify login
  ```
  A browser opens; allow access.
- [ ] **Create the site:**
  ```
  netlify sites:create --name my-liferos
  netlify link --name my-liferos
  ```
  The name only sets the temporary address `my-liferos.netlify.app`; pick any free name.
- [ ] **Give the site its two settings** (the values from Part 2):
  ```
  netlify env:set VITE_SUPABASE_URL https://xxxx.supabase.co
  netlify env:set VITE_SUPABASE_ANON_KEY sb_publishable_xxxx
  ```
  These are the only two the website needs. The functions use the same two to check sign-ins. ⚠️ If you ever see a field asking for a "service role" or "secret" key here, stop (golden rule 1).
- [ ] **Draft deploy:**
  ```
  npm run web:deploy
  ```
  It builds the website with the site's two settings (never your `.env` files), checks it for secrets, uploads a **draft**, and prints a draft address ("Website draft URL"). If the check finds anything, it stops and uploads nothing. Open the draft and check:
  - The sign-in screen shows, with the LiferOS logo, and no "Use LiferOS on this computer only".
  - You can sign in (after Part 4 you have an account; before it, the sign-in screen showing is enough).
  - Odin, Automation and The Company show "Get the desktop app" cards, not errors.
  - The Download page opens (profile menu → Get the desktop app…). It says the first release is on its way until Part 5.
  - Mail opens your mailbox, if you add one there.
- [ ] **Production deploy**, when the draft looks right:
  ```
  npm run web:deploy -- --prod
  ```

### Your own address

- [ ] Netlify → your site → **Domain management** → **Add a domain** → `liferos.example.com` → Verify.
- [ ] In your domain's DNS settings, add the record Netlify shows you:
  - Type: `CNAME`
  - Name: `liferos`
  - Value: `my-liferos.netlify.app`
- [ ] Wait until Netlify shows the domain as verified and **HTTPS** as active. It's usually minutes, sometimes a few hours. Don't continue until `https://liferos.example.com` opens with the padlock.
- [ ] **Tell the releases the website's address**, so LiferCompanion knows it without anyone typing it:
  ```
  netlify env:set VITE_LIFEROS_WEBSITE https://liferos.example.com
  ```
  Without it, people type the address in LiferCompanion themselves (Part 7).

---

## Part 4: your account and your data

⚠️ Do this before anyone else signs up.

- [ ] Open `https://liferos.example.com` → **Create an account** with your own email. Confirm it from the email (this also proves email sending works). Sign in. You're the owner.
- [ ] **Move what you already have into it**, if you've been using LiferOS on your computer.
  1. There, Settings → **Online setup**: put in the project address and key from Part 2.
  2. Sign in with the account you just made.
  3. Use the Workspace's and the CRM's **Move online** offers.
  4. Check on the website that your pages, notebooks, boards and CRM spaces are there.
- [ ] **Export this device's settings**: Settings → This device → **Move settings** → choose a password → **Save the file** (it lands in Downloads). It holds your keys and mailbox passwords, locked with that password; delete it as soon as Part 6 is done.

---

## Part 5: the desktop app release

- [ ] On GitHub, create a **public** repository for the releases, for example `liferos-releases`, with **Add a README** ticked (GitHub can't make a release in a repository with nothing in it). It holds only installers and phone apps, never code or keys.
- [ ] Make a GitHub token that can publish releases to that one repository:
  1. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate.
  2. Repository access: only `liferos-releases`. Permissions: **Contents: Read and write**.
  3. Expiry: 90 days.
  4. Store it in your password manager. Never paste it into a file in the LiferOS folder.
- [ ] **Release:**
  1. In a terminal, give the token to this terminal session only: `$env:GH_TOKEN = "github_pat_…"`
  2. Run `npm run desktop:release`.

  This builds:
  - the Windows installer (about 150 MB);
  - LiferCompanion's APK, signed with your key;
  - the two downloadable parts, The Business (about 0.8 GB) and Automation (about 0.3 GB), only when they changed since the last release.

  It checks that no `.env`, key or `~/.liferos` file got in. It uploads everything to a draft release on GitHub and makes it public only once every file is there.

  The first release takes a while: the parts are built (about 20 minutes) and about 1.3 GB is uploaded. Later releases upload a part only when it changed. The website's Download page and every installed desktop app see the release within minutes. To add a note on what's new: `npm run desktop:release -- --publish "--notes=What changed"`.
- [ ] Close the terminal afterwards so the token is gone.
- [ ] **Tell the website where releases are**, once: `netlify env:set VITE_LIFEROS_RELEASES <your GitHub name>/liferos-releases`. Then deploy it again (`npm run web:deploy`, check, then `-- --prod`), so its Download page shows the release.

---

## Part 6: install it on your own computer

- [ ] **Stop the dev server** (`npm run dev`, Ctrl+C), then run `npm run services:stop`. The Business and Automation, which the dev server started, keep running in the background on purpose; this stops them, so the desktop app starts its own. The desktop app and the dev server can't run at the same time: they share `~/.liferos`, The Business's data and the same ports. Your organizations, flows and data stay where they are, and the desktop app uses the same.
- [ ] On the website, open **Download** → **Download LiferOS for Windows** and run it.
  - Windows says "Windows protected your PC": click **More info → Run anyway**. That's because the installer isn't code-signed.
  - Follow the wizard. Tick "Start LiferOS with Windows" if you want your phone and WhatsApp to work whenever the computer is on.
- [ ] **First-run setup in the app:**
  1. Sign in.
  2. **Import settings** from the file you exported in Part 4.
  3. In the welcome window, set up The Business and Automation: each downloads once, with a progress bar, and LiferOS starts again by itself when it's in. They're also offered when you open The Company or Automation.
- [ ] **Check what carried over** from `~/.liferos`: WhatsApp still linked (Settings → Phone), your phone listed, your organizations in The Company, your Odin keys (enter them in Odin's key setup if it asks).
- [ ] **Delete the settings file** from your Downloads, and empty the Recycle Bin.

---

## Part 7: your phone

- [ ] LiferCompanion offers the update itself, or install it from the website's Download page.
- [ ] In LiferCompanion, tap your avatar on Today → **With your computer off**. Check the address is `https://liferos.example.com` (type it and tap **Open it** if it's empty), then **Sign in** with your LiferOS email and password. The card says "Signed in as" your name when it's done.
- [ ] **Mail on the phone with the computer off** needs your mailbox's password on the phone. Either:
  - on the computer: Settings → Phone → your phone → **Send my mailboxes to this phone** (it goes over the pairing link, never online, and waits at most 10 minutes for the phone), or
  - on the phone: the same card → **Add a mailbox**, and type it there.
- [ ] Keep the pairing with your computer, for agents, WhatsApp, texts sent from LiferOS and focus sessions.
- [ ] **Test with the computer off:** shut the computer down, then on the phone tick a habit, write in the journal, open a page and a CRM record, and read an email. Have someone send you a chat message: it should show as a notification. Turn the computer on and check it all shows there.

---

## Part 8: invite people

Do these steps for each person (an online LiferOS takes up to 20 people).

- [ ] On the website, Settings → **People** → type their email → **Invite**. This allows that email to create an account. It doesn't send an email itself.
- [ ] Send them this message yourself:

  > LiferOS is ready for you:
  > 1. Open https://liferos.example.com, choose **Create an account**, and use this email address. Confirm it from the email you get (check spam).
  > 2. Set up your profile.
  > 3. For everything (the globe, agents, automation, WhatsApp), open **Download** and install the desktop app. When Windows says "Windows protected your PC", click **More info → Run anyway**. When Windows' firewall asks whether LiferOS (or later The Business or Automation) may use the network, choose **Allow**.
  > 4. For your phone (Android), install LiferCompanion from the Download page and sign in with the same account.

- [ ] **Help them with the one setting LiferOS can't do for them:** an AI for The Business. Settings → AI connections, or The Company → their organization. The simple route is an OpenRouter key on their own OpenRouter account.
- [ ] **Away from home** (optional): the desktop-only parts on their phone, away from home, need Tailscale on their computer and phone. Settings → Phone → Away from home explains it. The online parts work anywhere without it.

---

## Afterwards: updating safely

| What changed | What you do |
|---|---|
| Website code | `npm run web:deploy`, check the draft, then `npm run web:deploy -- --prod` |
| Desktop app or server code | `$env:GH_TOKEN = …`, `npm run desktop:release`. Installed apps update themselves. |
| LiferCompanion | Included in `npm run desktop:release`. Desktop apps offer it to phones as now. |
| A new database migration | ⚠️ **Database first, code second.** Copy the setup again (Settings → Online setup; it's safe to run again) into the project's SQL Editor and run the advisors. Only then deploy the website and release the desktop app. The other way round, the new code asks for tables that aren't there yet. |
| Testing something risky | Point `npm run dev` at a second Supabase project, never at the real one. |

## Things to keep an eye on

- **Supabase** (Reports, Usage): the database should stay well under 500 MB and files under 1 GB on the free plan. If the project is ever "paused" (a week with no use), click **Restore** in the dashboard; nothing is lost.
- **Netlify** (Usage): bandwidth and function calls against the free plan's credits.
- **The GitHub token** expires after 90 days. Make a new one when a release says it can't sign in.
- **Back up `%USERPROFILE%\.liferos` and the signing key again** after big changes, such as new phones or new organizations.

## If something goes wrong

| What you see | What it usually is |
|---|---|
| People never get the confirmation email | SMTP not set up or not verified (Part 2), or it's in their spam |
| A password-reset link opens the wrong site or "expired" | Site URL / Redirect URLs (Part 2) |
| "This site isn't set up yet" on the website | The two Netlify settings (Part 3) are missing; set them and deploy again |
| "Not invited" when someone creates an account | Their email isn't on the People list, or they typed a different one |
| Website works but Mail says it can't reach the server | Their mailbox needs an app password (Gmail, Outlook), or the mail server refuses Netlify's addresses. Try the same mailbox in the desktop app |
| The desktop app says "LiferOS is already running" | The dev server, or another copy, is running. Quit it from the tray or stop `npm run dev` |
| The phone says "needs your computer" | That part is desktop-only and the computer is off or unreachable |
