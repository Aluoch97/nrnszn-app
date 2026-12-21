---
title: Set up a client website
summary: From a booked web design project to a live site the client edits at theirsite.com/admin, in the client's own Cloudflare account.
updated: 2026-12-21
order: 3
---
Use this guide for every custom website (the "Custom site + editor" option on Services). Read the client's version first, [the Website guide](/website-guide), so you know what they have been told.

> Note: The client owns their address, their Cloudflare account and everything on their site: the site, its words, its photos and its daily backups all live in **their** Cloudflare, never in ours, so their site never uses our Cloudflare limits or storage. We are invited into their Cloudflare as helpers and never keep their passwords. They do not need a GitHub account: every client's site is one folder in our team repository **NuRenaissance-Tech/nrn-site-template**, and we hand over a copy if they ever leave.

**What you are building:** our website design (an **artist** and a **business** version, with an editor at **/admin**). You write no code and click nothing in Cloudflare's settings: Claude adds the client's folder, and our deploy makes their site, database, photo storage and backups by itself. You set up the client's account with them, check the content, add photos and launch.

**Words you will meet:** **Cloudflare** runs the site on the internet. **GitHub** keeps the code. **Claude** (claude.ai/code) is the AI assistant that adds the client's folder for you in step 4. **Deploy** means publishing to Cloudflare. The **setup phrase** is our secret phrase that lets a new site's editor choose its first password.

**What you need before step 1:**
- Your own GitHub login, added as a member of our team organization **NuRenaissance-Tech** (github.com/NuRenaissance-Tech; the owner invites you under **People**, and you accept the e-mail invite).
- The NuRenaissance e-mail address that client Cloudflare invitations go to (ask the owner).
- Access to the **setup phrase** in the team password manager (ask the owner).
- Claude at **claude.ai/code**, signed in, with GitHub connected (the first time it asks, sign in with your own GitHub login; Claude then reaches the team's repositories through NuRenaissance-Tech).

> Note: **Owner, once ever (not per client):** (1) Make the NuRenaissance key. In Cloudflare with our login: the person icon at the top right > **Profile** > **API Tokens** > **Create Token** > **Custom token** > **Get started**. Name `NuRenaissance client sites`. Permissions, three rows, all **Account**: **Cloudflare Pages** > **Edit**, **D1** > **Edit**, **Workers R2 Storage** > **Edit**. Account Resources: **Include** > **All accounts** (so it works for every client who invites us); if Cloudflare offers an **Exclude** row, exclude our own account. **Continue to summary** > **Create Token**, save it in the team password manager, and paste it in GitHub: **NuRenaissance-Tech/nrn-site-template** > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**, name `CLOUDFLARE_API_TOKEN`. (2) Choose the **setup phrase**: a long phrase of five or more words. Save it in the team password manager and as a second secret there, name `NRN_SETUP_PHRASE`. If either ever leaks, or someone who had it leaves the team: roll the key (**API Tokens** > **Roll**) or choose a new phrase, and paste the new one into the same secret. One place covers every client.

**Time with the client:** a 1-hour setup call (step 2), the review by e-mail (step 7), and a 15-minute launch call (step 8). Add a short call in step 8 if their address is held at another company. Your own work: about 2 to 3 hours, almost all of it content and photos; the technical setup takes about 15 minutes.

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

## 3. Accept the invitation and copy their account id

1. Open the invitation e-mail Cloudflare sent to the NuRenaissance invitation address and click **Accept**. (The deploy cannot reach their account until you do.)
2. Sign in to Cloudflare with **our** login. On the home screen, pick the **client's account** from the list.
3. Copy the client's **Account ID**: the long code in the browser's address bar right after `dash.cloudflare.com/` (32 letters and numbers). It is not a secret; you give it to Claude in step 4.

- [ ] Invitation accepted, account id copied.

## 4. Let Claude add the client's folder

1. Open **claude.ai/code** > new session > choose the repository **NuRenaissance-Tech/nrn-site-template** (every client lives there now; there is no new repository to make).
2. Paste this, fill in the blanks, and add everything the client sent (their content checklist from the Website guide, bio, links, releases, shows or events, video links, colours, their current website's address if they have one):

```
Set up this client's site (follow "When someone asks you to set up a client's site" in CLAUDE.md).
Client: [name]. Address: [mayarivers.com]. Artist or business: [artist].
Cloudflare Account ID: [the 32-letter code from step 3]
Their colours: [for example pink, blue and black]
Contact form: [yes or no; if their current site has one, keep its questions]
Their content:
[paste everything they sent]
```

3. Claude adds the client's folder (`clients/mayarivers-com`), writes the client's words and links in as the site's first content, checks it, and opens a **draft pull request**. It never invents facts, reviews, events or links: anything missing stays off the site. It tells you what is left for you.
4. Open the pull request (the link Claude gives you). Wait for the **green tick** on its checks, then press **Ready for review** > **Merge pull request** > **Confirm merge**. Merging publishes the site in the client's Cloudflare.
5. In the repository: **Actions** > **deploy** should get a **green tick** (a few minutes: it first checks every site, then publishes). The first deploy makes the client's site, database, photo storage and backup storage by itself. In the client's Cloudflare: **Workers & Pages** lists the project with its test address (usually **mayarivers-com.pages.dev**; if that name was taken, Cloudflare adds a few letters: use the address it shows). Open it: you should see the client's name and words.

A **red cross** on deploy: click it and read the last step. "No Cloudflare key" means the owner's one-time key is missing. "Could not make the R2 bucket" means R2 is not switched on in the client's account (step 2.6). An "Authentication error" usually means the invitation was not accepted (step 3). Ask Claude about anything else: paste it the message.

- [ ] Green tick on deploy, and the test address shows the client's name.

## 5. The first editor password

1. Open **the test address/admin**. A new site shows **Choose this site's password**.
2. **Setup phrase**: copy it from the team password manager. **New password**: make one of at least 12 characters with the password manager, and save it there under the client's name. Type it twice, then **Save password and sign in**.
3. You are in the editor. The setup phrase works only once per site: from now on the site signs in with this password.

At launch (step 8) the client changes it to one only they know, in **/admin** > **Your password**.

- [ ] Signed in to the test address/admin, password saved in the password manager.

## 6. Photos and the final check

Claude put in the words and links. Pictures only go in through the editor. Everything is in folders, in plain words:

- [ ] **Name, look and contact**: logo, big home photo. Check the name, tagline, description for Google, main button, look (dark, black or light), colours, e-mail (phone only if the client wants it shown), place, hours (business).
- [ ] **Music** (artists): a cover for each release. Each release gets its own page with "Listen on" buttons.
- [ ] **Photos**: upload them, with a short description each.
- [ ] **Contact**: if the client wants a contact form, tick **Show a contact form** and write their question. Messages arrive at the top of the editor, in **Messages** (nothing is e-mailed yet, so tell the client to check there).
- [ ] Read every folder against what the client sent: bio, releases and links, services and prices, shows or events, videos, reviews (only with the customer's OK to show their name), press, **Social links**.
- [ ] Press **Save**. (The first Save stores Claude's first content in the site's database; from then on /admin is the only place to change it.) Open the site on your phone and on a computer and read every page as a visitor would. If there is a contact form, send a test message and check it arrives in **Messages**, then delete it.

Write the client's words as they sent them. Fix spelling, but never invent facts, numbers, reviews or press. If something is missing, leave that page off and list it for the client.

## 7. The client reviews it (by e-mail)

1. In [Admin](/admin) > **Clients & projects**, set the project to **Ready for review** and add the test address as the review link. The client gets an e-mail.
2. Two rounds of changes are included. Make them in /admin. More rounds are $50 each: agree before you start one.

- [ ] Client approved the site in writing (a reply to the e-mail is enough).

## 8. Launch on the client's address

**If the client does not own the address yet:** tell them the price first and get their OK in writing. Then, in their Cloudflare account, left menu > **Domain Registration** > **Register Domains**, search the address and buy it with the card already on the account (about $10 to $15 a year for a .com). Turn on auto-renew.

**If they own it at another company:** in their Cloudflare account, **Add a domain**, type it, choose the **Free** plan. Cloudflare shows two **nameservers**. Changing them happens in the client's account at the other company, so book a short call and have the client sign in there while you guide them. If e-mail runs on the address today, check that Cloudflare copied the **MX** records before the switch. If you are unsure, stop and ask the owner: breaking a client's e-mail is the one mistake we cannot undo quickly.

**Connect it:** **Workers & Pages** > the project > **Custom domains** > **Set up a custom domain** > type the address (for example **mayarivers.com**) > **Continue** > **Activate domain**. Do it again for **www.mayarivers.com**. It can take a few minutes to an hour to show **Active**.

**The 15-minute launch call:** share the editor password with the client through a password manager, or read it out (**never by e-mail or text**). Have them sign in at their address/admin, then open **Your password** and change it to one only they know. Walk through the editor once.

- [ ] Address active with and without www, the site loads on it with the padlock.
- [ ] Client signed in to **their address/admin** themselves and chose their own password.
- [ ] Walkthrough done: open a folder, change a line, add a photo, Save, look at the site, **Earlier versions** to undo, and **Messages** if they have a contact form.

## 9. Close it out

- [ ] In [Admin](/admin) > **Clients & projects**: record the final payment, set the status to **Done**. If they chose the care plan, note it in the project.
- [ ] Tell the client in writing: their site is theirs, the editor is at their address/admin, their site backs itself up every day inside their own Cloudflare, and they can remove our access in Cloudflare (**Manage Account** > **Members**) whenever they like. If they ever leave us, we give them a copy of their site's code (ask the owner; Claude can make it).

## If something goes wrong

- **The client forgot the editor password:** GitHub, **NuRenaissance-Tech/nrn-site-template** > **Actions** > **deploy** > **Run workflow**: type the client's folder name (like **mayarivers-com**), tick **reset password**, **Run workflow**. When it has a green tick, their /admin asks for the setup phrase and a new password again (step 5). Their words and photos are untouched. Give them the new one as in step 8.
- **Too many wrong passwords:** sign-in from that internet connection is locked for 15 minutes. Waiting is the fix.
- **"Someone else saved changes while you were editing":** two people had the editor open. Reload the page and make the change again.
- **The client deleted something by mistake:** /admin > **Earlier versions** > **Put this back** on a save from before the mistake. Older than that, or a photo: the daily backups are in their Cloudflare (**R2 Object Storage** > **nrn-mayarivers-com-backup**). Ask the owner or Claude to put it back.
- **The client removed us from their Cloudflare:** their deploy and backup turn red. That is expected: their site keeps running. Tell the owner, who removes their folder from the repository. Every other client is unaffected.
- **A Cloudflare or GitHub screen does not match this guide:** these sites change their menus. Look for the same words nearby, and tell the owner so this guide can be fixed.
