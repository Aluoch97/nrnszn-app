# Mailing list: setup

The sign-up card at the bottom of **Home** ("Join the NuCommunity": a card with one button that opens the form) lets people join the NuRenaissance mailing list and tick what they want:
**NuRenaissance Media** (services, ticked by default), **luoh**, **NuDirectory** and **Nicólas Soul**.

How it works: the form sends a "Confirm your subscription" e-mail. Nothing is saved until the person taps the button in it. The
confirm page then shows their choices, with a link they can keep to change them or stop all e-mails. You see everyone in
**/admin > Submissions > Mailing list**, with **Download CSV** for everyone or one list.

Code: `src/edge/mailing.js`, `functions/api/mailing.js`, the form `src/components/MailingSignup.astro`, the page
`src/pages/mailing-list.astro`. Tests: `tests/mailing.unit.mjs`, `tests/mailing.spec.ts`.

## Switching it on

The form stays hidden until all three exist:

1. **The site database** (binding `DB`). Already connected if Events work in /admin.
2. **An e-mail sender**: the Cloudflare email token (`CF_EMAIL_TOKEN` + `CF_ACCOUNT_ID`) or `RESEND_API_KEY`. Already set if client
   e-mails work.
3. **A link secret**: `NRN_ACCOUNT_SECRET` (already set if accounts work) is used automatically. To use a separate one, add
   `MAILING_SECRET` (any 16+ characters): Cloudflare > Workers & Pages > nrnszn-app > Settings > Variables and Secrets > Add
   (type Secret), then Deployments > Retry deployment. Do not change the secret later: links already e-mailed would stop working.

Check: /admin > Connection checks > **Mailing list** says "On".

## Limits

- 5 sign-ups an hour from one internet address, 3 confirmation e-mails a day to one address, 40 confirmation e-mails a day in
  total (their own count, so client e-mails are not affected).
- A hidden field catches robots.

## Not built yet

- **Sending the newsletters.** Download the CSV for a list and send from your e-mail tool. Every newsletter must carry that
  person's manage link (`prefsUrl(env, email)` in `src/edge/mailing.js` makes it), so they can change their lists or leave.
  Cloudflare's e-mail service does not allow newsletters; Resend's free tier is 100 e-mails a day, shared with NuDirectory and
  Soul Vault.
- **Nicólas Soul**: ticking it does not add anyone to Soul Vault's Soul Tribe list. The two lists are separate.
