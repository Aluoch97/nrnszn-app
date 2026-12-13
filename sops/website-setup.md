---
title: Set up a client website
summary: From a booked web design project to a live site the client edits at theirsite.com/admin, in the client's own accounts.
updated: 2026-12-13
order: 3
---
Use this guide for every custom website (the "Custom site + editor" option on Services). The client's guide to the same process is [the Website guide](/website-guide): read it first, so you know what the client has been told.

> Note: The client owns their address, their Cloudflare account and everything on their site (words, photos, the editor password). We are invited into their Cloudflare as helpers and never keep a client's password. The client does NOT need a GitHub account: the site's code is a private copy kept in the NuRenaissance GitHub account, and if a client ever leaves us, we hand it to them.

The site itself is our website template (the GitHub repository **Aluoch97/nrn-site-template**, in the NuRenaissance GitHub account). It is one design with two versions, **artist** and **business**, and a built-in editor at **/admin**. You do not write code for a normal client site. You set up the accounts, connect them, and fill in the client's content in the editor.

Plan about **1 hour** with the client on a video call for step 2 (they need to approve e-mails and codes on their phone), then about **2 to 4 hours** on your own for steps 3 to 8.

## 1. Before you start

- [ ] The written quote is signed and the $50 deposit is recorded in [Admin](/admin) > **Clients & projects**, status **Booked**.
- [ ] The client has sent their content checklist from [the Website guide](/website-guide) (artist or business). Missing pieces are fine; note them.
- [ ] You know the address they want (yourname.com) and whether they already own it somewhere else (for example GoDaddy or Wix), and whether e-mail runs on it today.
- [ ] A call is booked with the client for the account setup. Ask them to have their phone and their e-mail open.

## 2. The client's Cloudflare account (on the call)

Cloudflare puts the site on the internet, keeps it fast and holds the client's address.

1. Ask the client to share their screen, or sit with them. They do the typing for anything that is a password.
2. Go to **dash.cloudflare.com/sign-up** with the **client's own e-mail address**. The client chooses the password and saves it.
3. The client confirms the e-mail Cloudflare sends.
4. Turn on two-step login: the person icon at the top right > **Profile** > **Authentication** > **Two-Factor Authentication**, on the **client's** phone. The client saves the backup codes.
5. Invite NuRenaissance: in the left menu **Manage Account** > **Members** > **Invite**, type the NuRenaissance Media team e-mail, role **Administrator**, then **Invite**. Accept it from the NuRenaissance side later.
6. Photos need Cloudflare's photo storage (R2), and Cloudflare asks for a payment card before switching it on, even though normal use stays inside the free allowance (10 GB). Explain this to the client: **the card is theirs and stays in their account; a normal site never gets charged for it**. In the left menu open **R2 Object Storage**, and if it asks, the client adds their card and confirms the free plan.

- [ ] Client's Cloudflare account made with their e-mail, two-step login on, NuRenaissance invited as Administrator, R2 switched on.

You can end the call here. Everything from now on is done from the NuRenaissance side using the invitations. Thank the client and tell them the next thing they will see is the site to review.

## 3. Make the site's code copy (NuRenaissance GitHub)

1. Sign in to GitHub with the **NuRenaissance** account and open **github.com/Aluoch97/nrn-site-template**.
2. Click the green **Use this template** button > **Create a new repository**.
3. **Owner**: the NuRenaissance account. **Repository name**: the client's address without the dot, like **mayarivers-com**. Choose **Private**.
4. Click **Create repository**.

- [ ] Private repository made from the template, named after the client's address.

## 4. Put the site online (from the NuRenaissance accounts)

Sign in to Cloudflare with **our** account and switch to the client's account (the account list on the home screen).

**Make the database and the photo storage:**

1. Left menu > **Storage & databases** > **D1 SQL database** > **Create**. Name it **site-db**. Click **Create**.
2. Left menu > **R2 Object Storage** > **Create bucket**. Name it **site-media**. Leave everything else as it is (the bucket stays **private**: never turn on public access) and click **Create bucket**.

**Give our GitHub copy permission to publish to the client's account:**

1. Copy the client's **Account ID**: in the client's account, left menu > **Workers & Pages**; the Account ID is on the right side (click it to copy). Paste it somewhere temporary.
2. Make a key that can only publish sites, only in this client's account: click the person icon at the top right > **Profile** > **API Tokens** > **Create Token** > **Custom token** > **Get started**.
3. **Token name**: `Pages deploy - mayarivers-com`. **Permissions**: **Account** > **Cloudflare Pages** > **Edit**. **Account Resources**: **Include** > the client's account. Click **Continue to summary** > **Create Token**.
4. Cloudflare shows the token **once**. Copy it straight into the next step; never paste it in e-mail, chat or a note.
5. In GitHub, open the client's repository > **Settings** > **Secrets and variables** > **Actions**.
6. **Secrets** tab > **New repository secret**: name `CLOUDFLARE_API_TOKEN`, value the token. **Add secret**. Again: name `CLOUDFLARE_ACCOUNT_ID`, value the Account ID. **Add secret**.
7. **Variables** tab > **New repository variable**: name `PAGES_PROJECT`, value the repository name (for example **mayarivers-com**). **Add variable**.

**Publish it the first time:**

1. In the repository, click **Actions** > **deploy** (left) > **Run workflow** > **Run workflow**.
2. Wait for the green tick (about 5 minutes; it runs the template's checks first). A red cross: click it and read the last step. "Add the CLOUDFLARE_API_TOKEN..." means a secret is missing or misspelled; "Authentication error" means the token is wrong or not for this account (make a new one).
3. In the client's Cloudflare account, **Workers & Pages** now lists the project. The site has a test address like **mayarivers-com.pages.dev**. Open it: you should see the starter page ("Your artist name" or "Your business name").

**Connect the database, the photos and the password:**

1. In the client's Cloudflare: **Workers & Pages** > the project > **Settings** > **Bindings** > **Add** > **D1 database**. Variable name `DB`, database **site-db**. Save.
2. **Add** > **R2 bucket**. Variable name `MEDIA`, bucket **site-media**. Save.
3. **Settings** > **Variables and Secrets** > **Add**: type **Text**, name `SITE_KIND`, value `artist` or `business`. Save.
4. **Add** again: type **Secret**, name `ADMIN_PASSWORD`, value: a new password of at least 12 characters made with a password manager. This is the client's editor password (see step 7 for how they get it). Save.
5. Settings only take effect after a new deployment: in GitHub, the repository > **Actions** > **deploy** > **Run workflow**, and wait for the green tick.
6. Open **the test address/admin**. You should see **Sign in to edit your site**. If it says **The editor is not switched on yet**, the password or the database is missing: check the names `DB` and `ADMIN_PASSWORD` exactly (capitals matter) and run the deploy again.

- [ ] Site live on its .pages.dev address, /admin signs in, a test photo uploads (then remove it).

## 5. Fill in the content

Sign in at **/admin** on the test address. Everything is in folders, in plain words:

- [ ] **Name, look and contact**: name, tagline, description for Google (one or two sentences), logo, big home photo, main button, look (dark or light), accent colour, e-mail, phone only if the client wants it shown, place, hours (business).
- [ ] **Pages on your site**: tick the pages the client asked for, in the order they want.
- [ ] Each page's folder: bio, music links, services and prices, shows, videos, photos (with a short description each), reviews (only with the customer's OK to show their name), press.
- [ ] **Social links**.
- [ ] Press **Save**. Open the site on your phone and on a computer and read every page as a visitor would.

Write the client's words as they sent them. Fix spelling, but never invent facts, numbers, reviews or press. If something is missing, leave that page off and list it for the client.

## 6. The client reviews it

1. In [Admin](/admin) > **Clients & projects**, set the project to **Ready for review** and add the .pages.dev address as the review link. The client gets an e-mail.
2. Two rounds of changes are included. Make them in /admin. More rounds are $50 each: agree before you start one.

- [ ] Client approved the site in writing (a reply to the e-mail is enough).

## 7. Launch on the client's address

**If the client does not own the address yet:** in their Cloudflare account, left menu > **Domain Registration** > **Register Domains**, search the address, and the client pays with their card (about $10 to $15 a year for a .com). Turn on auto-renew.

**If they own it somewhere else:** in their Cloudflare account, **Add a domain**, type it, choose the **Free** plan, and follow the steps to change the nameservers at the old company. If e-mail runs on the address today, check that Cloudflare copied the **MX** records before switching. If you are unsure, stop and ask the owner: breaking a client's e-mail is the one mistake we cannot undo quickly.

**Then connect it:** the Pages project > **Custom domains** > **Set up a custom domain** > type the address (for example **mayarivers.com**) > **Continue** > **Activate domain**. Do it again for **www.mayarivers.com**. It can take a few minutes to an hour to show **Active**.

**Give the client their editor password:** read it out on a call, or send it through a password manager's share feature. **Never by e-mail or text.** Ask them to sign in once while you are there.

- [ ] Address active with and without www, the site loads on it with the padlock.
- [ ] Client signed in to **their address/admin** themselves.
- [ ] Short walkthrough done: open a folder, change a line, add a photo, Save, look at the site, and **Earlier versions** to undo.

## 8. Close it out

- [ ] Sign out of every client account on your own devices. We keep access only through the invitations.
- [ ] In [Admin](/admin) > **Clients & projects**: record the final payment, set the status to **Done**. If they chose the care plan, note it in the project.
- [ ] Tell the client in writing: their site is theirs, the editor is at their address/admin, and they can remove our access in Cloudflare (**Manage Account** > **Members**) whenever they like. If they ever leave us, we give them their site's code: in GitHub, the repository > **Settings** > **Transfer ownership** to their GitHub account if they make one, or **Code** > **Download ZIP**.

## If something goes wrong

- **The client forgot the editor password:** in their Cloudflare account, the Pages project > **Settings** > **Variables and Secrets** > edit `ADMIN_PASSWORD` > a new password, then run the deploy again (GitHub, the repository > **Actions** > **deploy** > **Run workflow**). Every device is signed out. Give them the new one as in step 7.
- **Too many wrong passwords:** sign-in from that internet connection is locked for 15 minutes. Waiting is the fix.
- **"Someone else saved changes while you were editing":** two people had the editor open. Reload the page and make the change again.
- **The client deleted something by mistake:** /admin > **Earlier versions** > **Put this back** on a save from before the mistake.
- **The client removed us from their Cloudflare:** the token stops working and the deploy turns red. That is expected: their site keeps running. Delete the token in our Cloudflare profile (**API Tokens**) and archive the repository.
- **A Cloudflare or GitHub screen does not match this guide:** these sites change their menus. Look for the same words nearby, and tell the owner so this guide can be fixed.
