---
title: Set up a client website
summary: From a booked web design project to a live site the client edits at theirsite.com/admin, in the client's own accounts.
updated: 2026-12-06
order: 3
---
Use this guide for every custom website (the "Custom site + editor" option on Services). The client's guide to the same process is [the Website guide](/website-guide): read it first, so you know what the client has been told.

> Note: The client owns everything: their address, their Cloudflare account, their GitHub account and their site. We are invited in as helpers. We never keep a client's password, and nothing we build lives in a NuRenaissance account.

The site itself is our website template (the GitHub repository **Aluoch97/nrn-site-template**). It is one design with two versions, **artist** and **business**, and a built-in editor at **/admin**. You do not write code for a normal client site. You set up the accounts, connect them, and fill in the client's content in the editor.

Plan about **2 hours** with the client on a video call for steps 2 to 4 (they need to approve e-mails and codes on their phone), then about **2 to 4 hours** on your own for steps 5 to 8.

## 1. Before you start

- [ ] The written quote is signed and the $50 deposit is recorded in [Admin](/admin) > **Clients & projects**, status **Booked**.
- [ ] The client has sent their content checklist from [the Website guide](/website-guide) (artist or business). Missing pieces are fine; note them.
- [ ] You know the address they want (yourname.com) and whether they already own it somewhere else (for example GoDaddy or Wix), and whether e-mail runs on it today.
- [ ] A call is booked with the client for the account setup. Ask them to have their phone and their e-mail open.

## 2. The client's GitHub account (on the call)

GitHub keeps the master copy of the site's code. The client never needs to open it again after today.

1. Ask the client to share their screen, or sit with them. They do the typing for anything that is a password.
2. Go to **github.com/signup**. Use the **client's own e-mail address**.
3. The client chooses the password and stores it in their password manager (or their phone's saved passwords). Do not write it down anywhere.
4. Pick a username: their artist or business name, with no spaces (for example **mayariversmusic**).
5. GitHub e-mails a code. The client reads it out from their inbox, or types it in.
6. Choose the **Free** plan if GitHub asks.
7. Turn on two-step login: click the round picture at the top right > **Settings** > **Password and authentication** > **Enable two-factor authentication**. Set it up with an authenticator app on the **client's** phone. Have the client save the recovery codes in their password manager.

- [ ] Client's GitHub account made with their e-mail, two-step login on, recovery codes saved by the client.

## 3. Make the site's repository (on the call, signed in as the client)

1. Still signed in as the client, open **github.com/Aluoch97/nrn-site-template**.
2. Click the green **Use this template** button > **Create a new repository**.
3. **Owner**: the client's username. **Repository name**: their address without the dot, like **mayarivers-com**. Choose **Private**.
4. Click **Create repository**.
5. Invite NuRenaissance as a helper: in the new repository click **Settings** > **Collaborators** > **Add people** > type the NuRenaissance Media GitHub username > **Add to repository**. Accept the invite from the NuRenaissance account afterwards (it arrives by e-mail).

- [ ] Repository made in the client's account from the template, NuRenaissance invited as a collaborator.

## 4. The client's Cloudflare account (on the call)

Cloudflare puts the site on the internet, keeps it fast and holds the client's address.

1. Go to **dash.cloudflare.com/sign-up** with the **client's own e-mail address**. The client chooses the password and saves it.
2. The client confirms the e-mail Cloudflare sends.
3. Turn on two-step login: the person icon at the top right > **Profile** > **Authentication** > **Two-Factor Authentication**, on the **client's** phone. The client saves the backup codes.
4. Invite NuRenaissance: in the left menu **Manage Account** > **Members** > **Invite**, type the NuRenaissance Media team e-mail, role **Administrator**, then **Invite**. Accept it from the NuRenaissance side later.
5. Photos need Cloudflare's photo storage (R2), and Cloudflare asks for a payment card before switching it on, even though normal use stays inside the free allowance (10 GB). Explain this to the client: **the card is theirs and stays in their account; a normal site never gets charged for it**. In the left menu open **R2 Object Storage**, and if it asks, the client adds their card and confirms the free plan.

- [ ] Client's Cloudflare account made with their e-mail, two-step login on, NuRenaissance invited as Administrator, R2 switched on.

You can end the call here. Everything from now on is done from the NuRenaissance side using the invitations. Thank the client and tell them the next thing they will see is the site to review.

## 5. Put the site online (from the NuRenaissance account)

Sign in to Cloudflare with **our** account and switch to the client's account (the account list on the home screen).

**Make the database and the photo storage:**

1. Left menu > **Storage & databases** > **D1 SQL database** > **Create**. Name it **site-db**. Click **Create**.
2. Left menu > **R2 Object Storage** > **Create bucket**. Name it **site-media**. Leave everything else as it is (the bucket stays **private**: never turn on public access) and click **Create bucket**.

**Make the site:**

1. Left menu > **Workers & Pages** > **Create** > the **Pages** tab > **Connect to Git**.
2. Connect GitHub. When GitHub asks where to install, choose the **client's** account and only their site repository. (If you are not allowed to, the client does this one click: send them the link Cloudflare shows.)
3. Pick the repository, then **Begin setup**.
4. **Project name**: the same as the repository (for example **mayarivers-com**). **Production branch**: **main**. **Framework preset**: **None**. **Build command**: leave empty. **Build output directory**: `public`.
5. Click **Save and Deploy**. Wait until it says **Success**. The site now has a test address like **mayarivers-com.pages.dev**. Open it: you should see the starter page ("Your artist name" or "Your business name").

**Connect the database, the photos and the password:**

1. In the project: **Settings** > **Bindings** > **Add** > **D1 database**. Variable name `DB`, database **site-db**. Save.
2. **Add** > **R2 bucket**. Variable name `MEDIA`, bucket **site-media**. Save.
3. **Settings** > **Variables and Secrets** > **Add**: type **Text**, name `SITE_KIND`, value `artist` or `business`. Save.
4. **Add** again: type **Secret**, name `ADMIN_PASSWORD`, value: a new password of at least 12 characters made with a password manager. This is the client's editor password (see step 8 for how they get it). Save.
5. **Deployments** > the newest one > the three dots > **Retry deployment**. Settings only take effect after a new deployment.
6. Open **the test address/admin**. You should see **Sign in to edit your site**. If it says **The editor is not switched on yet**, the password or the database is missing: check the names `DB` and `ADMIN_PASSWORD` exactly (capitals matter) and retry the deployment.

- [ ] Site live on its .pages.dev address, /admin signs in, a test photo uploads (then remove it).

## 6. Fill in the content

Sign in at **/admin** on the test address. Everything is in folders, in plain words:

- [ ] **Name, look and contact**: name, tagline, description for Google (one or two sentences), logo, big home photo, main button, look (dark or light), accent colour, e-mail, phone only if the client wants it shown, place, hours (business).
- [ ] **Pages on your site**: tick the pages the client asked for, in the order they want.
- [ ] Each page's folder: bio, music links, services and prices, shows, videos, photos (with a short description each), reviews (only with the customer's OK to show their name), press.
- [ ] **Social links**.
- [ ] Press **Save**. Open the site on your phone and on a computer and read every page as a visitor would.

Write the client's words as they sent them. Fix spelling, but never invent facts, numbers, reviews or press. If something is missing, leave that page off and list it for the client.

## 7. The client reviews it

1. In [Admin](/admin) > **Clients & projects**, set the project to **Ready for review** and add the .pages.dev address as the review link. The client gets an e-mail.
2. Two rounds of changes are included. Make them in /admin. More rounds are $50 each: agree before you start one.

- [ ] Client approved the site in writing (a reply to the e-mail is enough).

## 8. Launch on the client's address

**If the client does not own the address yet:** in their Cloudflare account, left menu > **Domain Registration** > **Register Domains**, search the address, and the client pays with their card (about $10 to $15 a year for a .com). Turn on auto-renew.

**If they own it somewhere else:** in their Cloudflare account, **Add a domain**, type it, choose the **Free** plan, and follow the steps to change the nameservers at the old company. If e-mail runs on the address today, check that Cloudflare copied the **MX** records before switching. If you are unsure, stop and ask the owner: breaking a client's e-mail is the one mistake we cannot undo quickly.

**Then connect it:** the Pages project > **Custom domains** > **Set up a custom domain** > type the address (for example **mayarivers.com**) > **Continue** > **Activate domain**. Do it again for **www.mayarivers.com**. It can take a few minutes to an hour to show **Active**.

**Give the client their editor password:** read it out on a call, or send it through a password manager's share feature. **Never by e-mail or text.** Ask them to sign in once while you are there.

- [ ] Address active with and without www, the site loads on it with the padlock.
- [ ] Client signed in to **their address/admin** themselves.
- [ ] Short walkthrough done: open a folder, change a line, add a photo, Save, look at the site, and **Earlier versions** to undo.

## 9. Close it out

- [ ] Sign out of every client account on your own devices. We keep access only through the invitations.
- [ ] In [Admin](/admin) > **Clients & projects**: record the final payment, set the status to **Done**. If they chose the care plan, note it in the project.
- [ ] Tell the client in writing: their site is theirs, the editor is at their address/admin, and they can remove our access in GitHub (repository **Settings** > **Collaborators**) and Cloudflare (**Manage Account** > **Members**) whenever they like.

## If something goes wrong

- **The client forgot the editor password:** in their Cloudflare account, the Pages project > **Settings** > **Variables and Secrets** > edit `ADMIN_PASSWORD` > a new password > **Retry deployment**. Every device is signed out. Give them the new one as in step 8.
- **Too many wrong passwords:** sign-in from that internet connection is locked for 15 minutes. Waiting is the fix.
- **"Someone else saved changes while you were editing":** two people had the editor open. Reload the page and make the change again.
- **The client deleted something by mistake:** /admin > **Earlier versions** > **Put this back** on a save from before the mistake.
- **A Cloudflare or GitHub screen does not match this guide:** these sites change their menus. Look for the same words nearby, and tell the owner so this guide can be fixed.
