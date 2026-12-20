# Booking calendar, quote drafts and meeting recaps on the site

Step 7 of moving off Apps Script (Dec 20, 2026). The Services page's booking panel, the quote after a call and the Fathom meeting
recap now run on nrnszn.com instead of the NuServices Apps Script. Until the Google part below is done, bookings keep going through
the old script, so nothing breaks in the meantime.

What each part does:

- **Booking panel** (`/api/service-booking`, `src/edge/service-booking.js`): the same free times as before (30-minute calls, 10 AM to
  5 PM Central, not within the next hour, never over anything on your calendar). A booking adds "NuRenaissance consultation - name"
  to your Google Calendar with a Meet link, Google sends the client the invite, and the site sends "You're booked" from
  projects@nrnszn.com.
- **Quote drafts** (`/api/service-timer`, GitHub job `service-quotes.yml` every 30 minutes): one hour after a booked call starts,
  unless you cancelled or deleted it, the quote appears in /admin > Clients & projects > Drafts to send, and you get a
  "Quote draft ready" email. Edit it if the call changed anything, then press Send.
- **Meeting recaps** (`/api/fathom`): Fathom's webhook makes a recap draft for the client in the same place.

Nothing goes to a client from a draft until you press Send in /admin.

## One-time setup (about 15 minutes)

Do this signed in to the Google account whose calendar the bookings should go on.

1. Open https://console.cloud.google.com and pick your project (or make one called "NuRenaissance").
2. **Turn on the Calendar API**: APIs & Services > Library > search "Google Calendar API" > Enable.
3. **Set up the sign-in screen**: Google Auth Platform (or APIs & Services > OAuth consent screen).
   - App name "NuRenaissance booking", your email as the support and contact email, audience **External**.
   - Under Audience, press **Publish app** so it says **In production**. If it stays "Testing", Google stops the connection after 7 days.
4. **Make the client**: Google Auth Platform > Clients > Create client.
   - Application type **Web application**, name "nrnszn.com booking".
   - Authorized redirect URIs: add exactly `https://www.nrnszn.com/api/google/callback`.
   - Create, then copy the **Client ID** and **Client secret**.
5. **Give them to Cloudflare**: Cloudflare > Workers & Pages > nrnszn-app > Settings > Variables and Secrets > Add, for Production:
   - `GOOGLE_OAUTH_CLIENT_ID` = the client ID
   - `GOOGLE_OAUTH_CLIENT_SECRET` = the client secret (type Secret)
   - `OWNER_EMAILS` = the Google address you use for calls (so a recap never goes to you); more than one can be separated by commas.
   Then Deployments > the newest one > Retry deployment, so the site picks them up.
6. **Connect**: open https://www.nrnszn.com/admin > Clients & projects > **Connect Google Calendar**, sign in with the same Google
   account, and allow access to your calendar events. Google shows "Google hasn't verified this app" because the app is yours and
   private: press Advanced > Go to NuRenaissance booking. Back on the site it says "Connected".
7. **Fathom**: in Fathom > Settings > API access / Webhooks, change the webhook address to `https://www.nrnszn.com/api/fathom`.
   Copy the webhook's signing secret (it starts with `whsec_`) into Cloudflare as `FATHOM_WEBHOOK_SECRET` (type Secret) and retry the
   deployment again. With it, the site only accepts calls Fathom really sent.

The site only asks Google for your calendar events, not your Gmail or Drive. To undo, press Disconnect Google Calendar in /admin
(bookings go back to the old script), and you can also remove the app at https://myaccount.google.com/permissions.

## After it works

Book a test call on /services for yourself, check the invite and the "You're booked" email, then cancel it. When you are happy:
the old script's 30-minute timer `sendDueInvoices` (Apps Script > NuServices > Triggers) can be switched off, and later the whole
NuServices script, once no booking has gone through it for a while (the site falls back to it only while Google is not connected).
