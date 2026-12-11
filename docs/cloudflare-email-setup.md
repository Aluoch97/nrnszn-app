# Cloudflare Email Sending (sign-in links and client e-mails)

Why (Dec 11, 2026): Amazon turned down SES production access on Dec 10, and Resend's free plan allows 100 e-mails a day,
shared by sign-in links, client e-mails, the survey and NuDirectory. Cloudflare Email Sending takes the one-to-one e-mails.
Cloudflare does not allow newsletters, so the survey thank-you and the Certified Lounge recap stay on Resend.

What the code does (`src/edge/cf-mail.js`): when BOTH `CF_EMAIL_TOKEN` and `CF_ACCOUNT_ID` exist, the sign-in link
(`src/edge/accounts.js`) and the client project e-mails (`src/edge/client-mail.js`) go to Cloudflare's REST API, from the same
addresses as before (`account@` and `projects@mail.nrnszn.com`). Without them, Resend is used exactly as before. Nothing else changes.

## One-time setup (Nick)
1. Cloudflare > Workers & Pages > Plans: be on **Workers Paid** ($5 a month, 3,000 e-mails a month included). Email Sending is in beta.
2. Cloudflare > Compute > Email Service > Email Sending > **Onboard Domain**: choose `mail.nrnszn.com` and let Cloudflare add its
   records (on `cf-bounce.mail.nrnszn.com`: MX, SPF, DKIM). Keep Resend's records on `mail.nrnszn.com` (the newsletters still use them).
3. My Profile > API Tokens > Create Token > Custom: permission **Account > Email Sending > Edit**, this account only. Copy it once.
4. Workers & Pages > nrnszn-app > Settings > Variables and Secrets (Production): add the secret `CF_EMAIL_TOKEN` (the token) and the
   text variable `CF_ACCOUNT_ID` (shown on the account's home page). Then Deployments > Retry deployment.
5. Check: /admin > Setup checklist shows both as present; sign out, ask for an e-mail sign-in link, and it arrives.
   Cloudflare > Email Sending > logs show the send.

To go back to Resend at any time: delete `CF_EMAIL_TOKEN` and redeploy.
