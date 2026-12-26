// The welcome e-mail (Dec 20, 2026, Nick: "Build both", answering the suggestion of a welcome e-mail when someone confirms the
// NuRenaissance Media list). Sent ONCE per address, right after the confirm link (or the manage link) turns the NuRenaissance Media tick
// on: who NuRenaissance is, the three main services with their starting prices, a Book button and links to the gallery and the apps.
// NuDirectory and Soul Vault send their own welcomes for their lists, so this one is only for the NuRenaissance Media tick.
//
// It is a one-to-one e-mail (the person's own confirm triggered it), so it goes the same way as the other one-to-one mail:
// Cloudflare Email Sending when CF_EMAIL_TOKEN + CF_ACCOUNT_ID exist, otherwise Resend (sendMail in client-mail.js), with its own daily
// count (mailing_welcome_log, WELCOMES_PER_DAY) so it never eats the confirm e-mails' or the client e-mails' allowance.
// "Once" is the column mailing_list.welcome_sent: claimed BEFORE sending (so two confirms at once never send two), released if the
// send fails. People who were already on the list when this shipped are marked as welcomed (0) so nobody gets a late welcome.
// Wording comes from the site itself: `about` (the Home line, src/data/site.js) and `startingPrices` (src/data/servicePrices.js).
// Look: the NuRenaissance look (email-look.js via email-neon.js; Studio Neon until Dec 26, 2026), with 2 random Artist Bible tips.
import { sendMail } from './client-mail.js';
import { neonEmail } from './email-neon.js';
import { pickTips, TIPS_PER_EMAIL } from '../data/bible-tips.js';
import { about } from '../data/site.js';
import { startingPrices } from '../data/servicePrices.js';

export const WELCOMES_PER_DAY = 40;
const SITE = 'https://www.nrnszn.com';
// The three main services, in this order, by their names on the Services page (prices come from startingPrices).
export const MAIN_SERVICES = ['Video production', 'Photography', 'Web design & apps'];
export const WELCOME_FOOT = 'You get this because you joined the NuCommunity at nrnszn.com and ticked NuRenaissance Media. NuCommunity e-mails only come when we have news.';

/** The welcome e-mail for one person, in the NuRenaissance look (email-neon.js) with 2 random Artist Bible tips.
 *  `manage` = their own manage link (prefsUrl). `rand` can be swapped in tests. */
export function welcomeEmail({ name = '', manage = `${SITE}/mailing-list`, rand = Math.random } = {}) {
  const first = String(name || '').trim().split(/\s+/)[0].slice(0, 40);
  const services = MAIN_SERVICES.map((n) => startingPrices.find((s) => s.name === n)).filter(Boolean).map((s) => [s.name, s.price]);
  return neonEmail({
    subject: 'Welcome to NuRenaissance Media',
    preheader: 'Thanks for joining the NuCommunity. Here is who we are and what we make.',
    kicker: 'Welcome to the NuCommunity',
    heading: first ? `Welcome, ${first}` : 'Welcome to the NuCommunity',
    blocks: [{ text: 'Thanks for confirming. You are on the NuRenaissance Media list.' }, { text: about }],
    services,
    button: { label: 'Book a service', url: `${SITE}/services` },
    links: [
      { label: 'See our work', url: `${SITE}/gallery` },
      { label: 'Try our free apps', url: `${SITE}/apps` },
      { label: 'Upcoming events', url: `${SITE}/events` },
    ],
    tips: pickTips(TIPS_PER_EMAIL, rand),
    foot: WELCOME_FOOT,
    manage,
  });
}

/** Sends the welcome to `email` if it is active, has the NuRenaissance Media tick and never had one. Never throws. true = sent now. */
export async function sendWelcome(db, env, email, manage, now = Date.now()) {
  try {
    const row = await db.prepare('SELECT name, services, active, welcome_sent FROM mailing_list WHERE email = ?').bind(email).first();
    if (!row || Number(row.active) !== 1 || Number(row.services) !== 1 || row.welcome_sent != null) return false;
    const claimed = Number(((await db.prepare('UPDATE mailing_list SET welcome_sent = ? WHERE email = ? AND welcome_sent IS NULL').bind(now, email).run()).meta || {}).changes) || 0;
    if (!claimed) return false;   // someone else (a second tap of the same link) is already sending it
    const r = await sendMail(env, email, welcomeEmail({ name: row.name, manage }), now, { log: 'mailing_welcome_log', cap: WELCOMES_PER_DAY });
    if (!r.sent) { await db.prepare('UPDATE mailing_list SET welcome_sent = NULL WHERE email = ? AND welcome_sent = ?').bind(email, now).run(); return false; }
    return true;
  } catch (e) { console.error('welcome e-mail', e); return false; }
}
