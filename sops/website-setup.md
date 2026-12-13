---
title: Set up a client website
summary: From a booked web design project to a live site the client edits at theirsite.com/admin, in the client's own Cloudflare account.
updated: 2026-12-13
order: 3
---
Use this guide for every custom website (the "Custom site + editor" option on Services). Read the client's version first, [the Website guide](/website-guide), so you know what they have been told.

> Note: The client owns their address, their Cloudflare account and everything on their site. We are invited into their Cloudflare as helpers and never keep their passwords. They do not need a GitHub account: we keep their site's code in our team GitHub (**nrn-szn**) and hand it over if they ever leave.

**What you are building:** our website template (one design, an **artist** and a **business** version, with an editor at **/admin**). You write no code. You set up the accounts, connect them, and type the client's content into the editor.

**Words you will meet:** **Cloudflare** runs the site on the internet. **GitHub** keeps the site's code. **D1** is the site's database (the words). **R2** is its photo storage. A **binding** connects the site to its database or photo storage. **Deploy** means publishing the code to Cloudflare.

**What you need before step 1:** your own GitHub login, added as a member of our team account **nrn-szn** (github.com/nrn-szn; the owner invites you under **People**), and the NuRenaissance e-mail address that client Cloudflare invitations go to (ask the owner).

**Time with the client:** a 1-hour setup call (step 2), the review by e-mail (step 6), and a 15-minute launch call (step 7). Add a short call in step 7 if their address is held at another company. Your own work: about 2 to 4 hours.

## 1. Before you start

- [ ] The written quote is signed and the $50 deposit is recorded in [Admin](/admin) > **Clients & projects**, status **Booked**.
- [ ] The client has sent their content checklist from [the Website guide](/website-guide). Missing pieces are fine; note them.
- [ ] You know the address they want (yourname.com), whether they already own it somewhere else (for example GoDaddy or Wix), and whether e-mail runs on it today.
- [ ] A 1-hour call is booked. Ask the client to have their phone and their e-mail open.

## 2. The client's Cloudflare account (on the call)

1. Ask the client to share their screen. **They type every password themselves**; you guide.
2. Go to **dash.cloudflare.com/sign-up** with the **client's own e-mail address**. The client chooses a password and saves it in their phone or password manager.
3. The client confirms the e-mail Cloudflare sends.
4. Two-step login: the person icon at the top right > **Profile** > **Authentication** > **Two-Factor Authentication**, set up on the **client's** phone. The client saves the backup codes.
5. Invite us: left menu > **Manage Account** > **Members** > **Invite**. Type the NuRenaissance invitation e-mail, role **Administrator**, then **Invite**.
6. Photo storage: Cloudflare asks for a payment card before it switches on R2, even though a normal site stays inside the free allowance (10 GB). Tell the client: **the card is theirs, stays in their account, and a normal site is never charged for it**. Left menu > **R2 Object Storage**; if it asks, the client adds their card and confirms the free plan.

- [ ] Account made with the client's e-mail, two-step login on, our invitation sent, R2 switched on.

End the call here. Tell the client the next thing they will see is their site to review.

## 3. Make the site's code copy (GitHub)

1. Sign in to GitHub with your own login and open **github.com/nrn-szn/nrn-site-template**.
2. Click the green **Use this template** button > **Create a new repository**.
3. **Owner**: **nrn-szn** (not your personal account). **Repository name**: the client's address with a dash instead of the dot, like **mayarivers-com**. Choose **Private**. Click **Create repository**.

- [ ] Private repository made from the template, named after the client's address.

## 4a. Open the client's Cloudflare

1. Open the invitation e-mail Cloudflare sent to the NuRenaissance invitation address and click **Accept**. (Nothing below works until you do.)
2. Sign in to Cloudflare with **our** login. On the home screen, pick the **client's account** from the list.
3. Copy the client's **Account ID**: it is the long code in the browser's address bar right after `dash.cloudflare.com/`. Keep it in this tab for step 4b (it is not a secret).

## 4b. Let our code copy publish to their account

1. Make a key that can only publish sites, only in this client's account: the person icon at the top right > **Profile** > **API Tokens** > **Create Token** > **Custom token** > **Get started**.
2. **Token name**: `Pages deploy - mayarivers-com`. **Permissions**: **Account** > **Cloudflare Pages** > **Edit**. **Account Resources**: **Include** > the client's account. Click **Continue to summary** > **Create Token**.
3. Cloudflare shows the token **once**. Keep that page open and do the next step straight away; never paste the token into e-mail, chat or a note.
4. In another tab, open the client's repository on GitHub > **Settings** > **Secrets and variables** > **Actions**.
5. **Secrets** tab > **New repository secret**: name `CLOUDFLARE_API_TOKEN`, value the token > **Add secret**. Again: name `CLOUDFLARE_ACCOUNT_ID`, value the Account ID > **Add secret**.
6. **Variables** tab > **New repository variable**: name `PAGES_PROJECT`, value the repository name (for example **mayarivers-com**) > **Add variable**.

- [ ] Two secrets and one variable added. Names typed exactly (capitals matter).

## 4c. Publish it the first time

1. In the repository: **Actions** > **deploy** (left) > **Run workflow** > **Run workflow**.
2. Wait about a minute for the green tick. A red cross: click it and read the last step. "Add the CLOUDFLARE_API_TOKEN..." means a secret is missing or misspelled. "Authentication error" means the token is wrong or not for this account: make a new one (4b).
3. In the client's Cloudflare: **Workers & Pages** lists the project, with its test address (usually **mayarivers-com.pages.dev**; if that name was taken, Cloudflare adds a few letters: use the address it shows). Open it: you should see the starter page ("Your artist name" or "Your business name").

## 4d. Connect the database, the photos and the password

1. Still in the client's Cloudflare: left menu > **Storage & databases** > **D1 SQL database** > **Create**, name **site-db** > **Create**.
2. Left menu > **R2 Object Storage** > **Create bucket**, name **site-media** > **Create bucket**. Leave everything else as it is: the bucket stays **private** (never turn on public access).
3. **Workers & Pages** > the project > **Settings** > **Bindings** > **Add** > **D1 database**: variable name `DB`, database **site-db** > Save.
4. **Add** > **R2 bucket**: variable name `MEDIA`, bucket **site-media** > Save.
5. **Settings** > **Variables and Secrets** > **Add**: type **Text**, name `SITE_KIND`, value `artist` or `business` > Save.
6. **Add** again: type **Secret**, name `ADMIN_PASSWORD`, value a new password of at least 12 characters made by a password manager. This is the client's editor password (step 7 says how they get it) > Save.
7. Settings only take effect after a new deploy: GitHub, the repository > **Actions** > **deploy** > **Run workflow**, and wait for the green tick.
8. Open **the test address/admin**. You should see **Sign in to edit your site**. If it says **The editor is not switched on yet**, the password or the database is missing: check the names `DB` and `ADMIN_PASSWORD` and deploy again.

- [ ] The test address works, /admin signs in, a test photo uploads (then remove it).

## 5. Fill in the content

Sign in at **/admin** on the test address. Everything is in folders, in plain words:

- [ ] **Name, look and contact**: name, tagline, description for Google (one or two sentences), logo, big home photo, main button, look (dark or light), accent colour, e-mail, phone only if the client wants it shown, place, hours (business).
- [ ] **Pages on your site**: tick the pages the client asked for, in the order they want.
- [ ] Each page's folder: bio, music links, services and prices, shows, videos, photos (with a short description each), reviews (only with the customer's OK to show their name), press.
- [ ] **Social links**.
- [ ] Press **Save**. Open the site on your phone and on a computer and read every page as a visitor would.

Write the client's words as they sent them. Fix spelling, but never invent facts, numbers, reviews or press. If something is missing, leave that page off and list it for the client.

## 6. The client reviews it (by e-mail)

1. In [Admin](/admin) > **Clients & projects**, set the project to **Ready for review** and add the test address as the review link. The client gets an e-mail.
2. Two rounds of changes are included. Make them in /admin. More rounds are $50 each: agree before you start one.

- [ ] Client approved the site in writing (a reply to the e-mail is enough).

## 7. Launch on the client's address

**If the client does not own the address yet:** tell them the price first and get their OK in writing. Then, in their Cloudflare account, left menu > **Domain Registration** > **Register Domains**, search the address and buy it with the card already on the account (about $10 to $15 a year for a .com). Turn on auto-renew.

**If they own it at another company:** in their Cloudflare account, **Add a domain**, type it, choose the **Free** plan. Cloudflare shows two **nameservers**. Changing them happens in the client's account at the other company, so book a short call and have the client sign in there while you guide them. If e-mail runs on the address today, check that Cloudflare copied the **MX** records before the switch. If you are unsure, stop and ask the owner: breaking a client's e-mail is the one mistake we cannot undo quickly.

**Connect it:** **Workers & Pages** > the project > **Custom domains** > **Set up a custom domain** > type the address (for example **mayarivers.com**) > **Continue** > **Activate domain**. Do it again for **www.mayarivers.com**. It can take a few minutes to an hour to show **Active**.

**The 15-minute launch call:** give the client their editor password (read it out, or share it through a password manager; **never by e-mail or text**), have them sign in at their address/admin, and walk through it once.

- [ ] Address active with and without www, the site loads on it with the padlock.
- [ ] Client signed in to **their address/admin** themselves.
- [ ] Walkthrough done: open a folder, change a line, add a photo, Save, look at the site, and **Earlier versions** to undo.

## 8. Close it out

- [ ] In [Admin](/admin) > **Clients & projects**: record the final payment, set the status to **Done**. If they chose the care plan, note it in the project.
- [ ] Tell the client in writing: their site is theirs, the editor is at their address/admin, and they can remove our access in Cloudflare (**Manage Account** > **Members**) whenever they like. If they ever leave us, we give them their site's code: GitHub, the repository > **Settings** > **Transfer ownership** (if they make a GitHub account), or **Code** > **Download ZIP**.

## If something goes wrong

- **The client forgot the editor password:** their Cloudflare > **Workers & Pages** > the project > **Settings** > **Variables and Secrets** > edit `ADMIN_PASSWORD` > a new password, then deploy again (GitHub, the repository > **Actions** > **deploy** > **Run workflow**). Every device is signed out. Give them the new one as in step 7.
- **Too many wrong passwords:** sign-in from that internet connection is locked for 15 minutes. Waiting is the fix.
- **"Someone else saved changes while you were editing":** two people had the editor open. Reload the page and make the change again.
- **The client deleted something by mistake:** /admin > **Earlier versions** > **Put this back** on a save from before the mistake.
- **The client removed us from their Cloudflare:** the deploy turns red. That is expected: their site keeps running. Delete the token in our Cloudflare profile (**API Tokens**) and archive the repository.
- **A Cloudflare or GitHub screen does not match this guide:** these sites change their menus. Look for the same words nearby, and tell the owner so this guide can be fixed.
