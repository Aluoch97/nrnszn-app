# Mailing list: setup

The sign-up card at the bottom of **Home** ("Join the NuCommunity": a card with one button that opens the form) has three ticks:

| Tick | Where the person goes | Who sends the e-mails |
| --- | --- | --- |
| **NuRenaissance Media** (ticked by default) | our own list (table `mailing_list` in `DB`) | us: /admin > Submissions > Mailing list > **Send the NuRenaissance newsletter** |
| **NuDirectory** | NuDirectory's subscriber list (the Monday Roundup) | NuDirectory |
| **Nicólas Soul** | Soul Vault's Soul Tribe fan list (needs a first name) | Soul Vault |

How it works: the form sends a "Confirm your subscription" e-mail. Nothing is saved, and nobody is passed to NuDirectory or Soul
Vault, until the person taps the button in it. Then:

- NuDirectory gets the address through its public `subscribe` call (the same one its own Roundup form uses, list `shows`), at the
  address in `src/edge/directory-url.js`. NuDirectory sends its own welcome e-mail and the Roundup, with its own unsubscribe link.
- Soul Vault gets the first name and address through `joinSubmit` on `https://soulnicolas.com/api` (the same call as
  soulnicolas.com/join; the Cloudflare variable `SOUL_VAULT_API` can name another address). Soul Vault sends the Soul Tribe
  newsletter with its own unsubscribe link. Someone already in the Soul Tribe is left as they are.
- If NuDirectory or Soul Vault does not answer, the person is still saved here and shows as "not passed to … yet" in /admin; tap
  **Send the waiting ones again** there.

The confirm page shows their choices, with a link they can keep to change them. Unticking NuDirectory there also takes them off the
Roundup. The Soul Tribe tick is locked once they are in it: Soul Vault has no way to leave by address, so they leave from the
unsubscribe link in a Soul Tribe e-mail. The old luoh tick was removed (Dec 19, 2026).

## The welcome e-mail and the monthly draft (Dec 20, 2026)

Both the welcome and every newsletter use the **Studio Neon** look (`src/edge/email-neon.js`, Nick's pick from five options) and end
with 2 tips from The Artist Bible (`src/data/bible-tips.js`: each tip is copied word for word from the chapter it links to, at
`https://bible.nrnszn.com/guides/<chapter>`; change or remove a tip there if the chapter is rewritten). The welcome picks its tips at
random; a newsletter issue always shows the same 2 (picked from its subject and text), so the test copy matches the real send. In the
newsletter message, a paragraph whose first line ends with ":" and whose other lines start with "- " shows as a section with a label.

- **Welcome e-mail** (`src/edge/mailing-welcome.js`): when someone confirms with the NuRenaissance Media tick (or ticks it later on their
  manage link), they get ONE welcome: the Home line about NuRenaissance (`about` in `src/data/site.js`), Video production, Photography and
  Web design & apps with their prices from `startingPrices` (`src/data/servicePrices.js`), a **Book a service** button (/services), links
  to the gallery, apps and events, 2 random Artist Bible tips and their manage link. It goes like the client e-mails (Cloudflare Email Sending if set up, else
  Resend), at most 40 a day (`mailing_welcome_log`). `mailing_list.welcome_sent` makes it once per address, ever; people who were on the
  list before Dec 20, 2026 are marked as welcomed and never get a late one. Nothing to set up.
- **Monthly draft** (`src/edge/mailing-draft.js`, table `mailing_drafts`): from the 1st of each month (Central), the first page view (or
  opening the newsletter in /admin) writes that month's draft: "New on nrnszn.com" = the newest video on the @nrnszn YouTube (uploads list
  through `YOUTUBE_API_KEY`, Shorts of 3 minutes or less and live streams left out; without the key, the public channel feed minus /shorts/
  links) and big app updates (nrnszn.com, Certified, NuDirectory and The Artist Bible whose FIRST version number went up since the last
  recorded month, read from each app's /version.json `release`; luoh hides its version file, so it is not counted), then services new
  since the last draft (names and descriptions, no prices) and upcoming published events. It waits, filled in, in /admin > Submissions >
  Mailing list > Send the NuRenaissance newsletter, with notes on anything it could not read. **It is never sent by itself.** Buttons:
  **Save draft** (keeps your edits), **Make a fresh draft** (rewrites it from the site now). Sending it from the form marks it used.
  The month it was switched on only records which services exist, so the first draft is the next 1st. Nothing to set up.

Code: `src/edge/mailing.js`, `src/edge/mailing-news.js` (the newsletter), `src/edge/mailing-welcome.js`, `src/edge/mailing-draft.js`, `functions/api/mailing.js`, the card
`src/components/MailingSignup.astro`, the page `src/pages/mailing-list.astro`. Tests: `tests/mailing.unit.mjs`, `tests/mailing-welcome-draft.unit.mjs`, `tests/mailing.spec.ts`,
the mailing test in `tests/admin.spec.ts`.

## Switching it on

The card stays hidden until all three exist:

1. **The site database** (binding `DB`). Already connected if Events work in /admin.
2. **An e-mail sender**: the Cloudflare email token (`CF_EMAIL_TOKEN` + `CF_ACCOUNT_ID`) or `RESEND_API_KEY`. Already set if client
   e-mails work.
3. **A link secret**: `NRN_ACCOUNT_SECRET` (already set if accounts work) is used automatically. To use a separate one, add
   `MAILING_SECRET` (any 16+ characters): Cloudflare > Workers & Pages > nrnszn-app > Settings > Variables and Secrets > Add
   (type Secret), then Deployments > Retry deployment. Do not change the secret later: links already e-mailed would stop working.

Check: /admin > Connection checks > **Mailing list** says "On".

## Sending the NuRenaissance newsletter

/admin > Submissions > Mailing list > **Send the NuRenaissance newsletter**: subject, optional heading, the message (a blank line
starts a new paragraph), an optional button (https link + text). **Send me a test** e-mails only you (`NOTIFY_EMAIL`).
**Send to the list** asks first, then sends to everyone with the NuRenaissance Media tick. Each e-mail has that person's own
"Change your e-mails or unsubscribe" link (also as the List-Unsubscribe header). Sent from `news@mail.nrnszn.com`
(`NEWS_FROM_EMAIL` overrides it), replies go to you.

It needs **`RESEND_API_KEY`**: Cloudflare's e-mail service does not allow newsletters. Resend's free plan is 100 e-mails a day for
the whole account (shared with NuDirectory, the survey and Soul Vault), so at most **80** newsletter e-mails go out a day. A bigger
list is sent in daily portions: the issue shows "N to go" and a **Send the rest** button for the next day. Nobody gets the same
issue twice.

## NuCommunity in Resend (Dec 26, 2026)

Holiday and studio e-mails are Resend **broadcasts** to the Resend segment **NuCommunity** (id in `NUCOMMUNITY_SEGMENT`,
`src/edge/mailing.js`; it was the empty default "General" segment, renamed because the free plan allows three segments). When someone
confirms the NuRenaissance Media tick, the site adds them to that segment (`toResend`); unticking it on the manage link takes them out
(`offResend`). People who joined before this are copied over by **Send the waiting ones again** in /admin > Submissions > Mailing list.
The Monday Roundup segment stays for the Roundup only. A Cloudflare Text variable `RESEND_NUCOMMUNITY_SEGMENT` overrides the id
(`off` turns it off). Note: a Resend broadcast's own unsubscribe link unsubscribes the contact from every broadcast, the Roundup included.

## Limits

- 5 sign-ups an hour from one internet address, 3 confirmation e-mails a day to one address, 40 confirmation e-mails a day in
  total (their own count, so client e-mails are not affected).
- A hidden field catches robots.
- NuDirectory accepts 8 Roundup sign-ups an hour from one internet address. Our server's hand-offs may share one address there, so
  on a very busy hour some wait; **Send the waiting ones again** catches them up.

## Not tried yet

The hand-offs were tested against stand-ins for NuDirectory and Soul Vault, not the live ones; the newsletter against a stand-in
for Resend. After switching on, sign up yourself with all three ticks and check the NuDirectory admin and Soul Vault's fan list.
