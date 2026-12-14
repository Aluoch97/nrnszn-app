# Cloudflare Email Sending (sign-in links and client e-mails)

Why (Dec 11, 2026): Amazon turned down SES production access on Dec 10, and Resend's free plan allows 100 e-mails a day,
shared by sign-in links, client e-mails, the survey and NuDirectory. Cloudflare Email Sending takes the one-to-one e-mails.
Cloudflare does not allow newsletters, so the survey thank-you and the Certified Lounge recap stay on Resend.

What the code does (`src/edge/cf-mail.js`): when BOTH `CF_EMAIL_TOKEN` and `CF_ACCOUNT_ID` exist, the sign-in link
(`src/edge/accounts.js`) and the client project e-mails (`src/edge/client-mail.js`) go to Cloudflare's REST API, from
`account@nrnszn.com` and `projects@nrnszn.com` (Dec 14, 2026: Cloudflare's onboarding list offers whole domains only, and nrnszn.com is
the one onboarded). The variables `ACCOUNTS_FROM_EMAIL` / `PROJECTS_FROM_EMAIL` still override the sender. Without the two settings,
Resend is used exactly as before, from `account@` and `projects@mail.nrnszn.com`. Nothing else changes.

## One-time setup (Nick)
1. Cloudflare > Workers & Pages > Plans: be on **Workers Paid** ($5 a month, 3,000 e-mails a month included). Email Sending is in beta.
2. Cloudflare > Compute > Email Service > Email Sending > **Onboard Domain**: choose `nrnszn.com` and let Cloudflare add its
   records (on `cf-bounce.nrnszn.com`: MX, SPF, DKIM). Wait until it stops showing Syncing. Keep Resend's records on `mail.nrnszn.com`
   (the newsletters still use them). Done Dec 14, 2026.
3. My Profile > API Tokens > Create Token > Custom: permission **Account > Email Sending > Edit**, this account only. Copy it once.
4. Workers & Pages > nrnszn-app > Settings > Variables and Secrets (Production): add the secret `CF_EMAIL_TOKEN` (the token) and the
   text variable `CF_ACCOUNT_ID` (shown on the account's home page). Then Deployments > Retry deployment.
5. Check: /admin > Setup checklist shows both as present; sign out, ask for an e-mail sign-in link, and it arrives.
   Cloudflare > Email Sending > logs show the send.
6. **DMARC (once, for both Cloudflare and Resend):** in Cloudflare > nrnszn.com > DNS, look for a TXT record named `_dmarc`.
   Onboarding a domain to Email Sending adds one with `p=reject` when none existed; that rejects any other mail from nrnszn.com that
   fails checks, so change its content to the line below. If there is none, add Type `TXT`, Name `_dmarc`, Content `v=DMARC1; p=none; rua=mailto:hello@nrnszn.com`. `p=none` only sends
   reports and blocks nothing; after a few weeks of clean reports, change it to `p=quarantine`. If `_dmarc` already exists, edit it
   instead of adding a second one (two records break DMARC). It covers `mail.nrnszn.com` too.

Keeping mail out of spam: every link in these e-mails points at nrnszn.com (sign-in links, the project page) and none uses a
shortener or a tracking domain; the e-mails are a few KB, far under Gmail's ~102 KB clipping size. The Certified Lounge recap goes only
to people who opted in after a show, has an unsubscribe link, and now also carries a `List-Unsubscribe` header so mail apps show
their own Unsubscribe button.

To go back to Resend at any time: delete `CF_EMAIL_TOKEN` and redeploy.
