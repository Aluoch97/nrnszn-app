// Helpful tidbits from The Artist Bible (bible.nrnszn.com, repo Aluoch97/the-artist-bible), Dec 20, 2026 (Nick: "include random helpful
// tid bits from the Artist Bible and when you click on them they open to the full page that mentions that tid bit").
// Each `tip` is copied WORD FOR WORD from the chapter at `page` (markdown bold removed). The welcome e-mail and the monthly newsletter
// draft show a few at random, each linking to its chapter. If a chapter is rewritten in the Artist Bible, update or remove its tips here:
// never write a new tip here that is not on the linked page.
const G = 'https://bible.nrnszn.com/guides/';

export const bibleTips = [
  { tip: 'Twenty minutes you actually do beats a Saturday you keep planning.', page: G + 'show-up-and-cook-up', from: 'Show Up and Cook Up' },
  { tip: 'A rough, finished 90-second song teaches you more than ten perfect intros.', page: G + 'show-up-and-cook-up', from: 'Show Up and Cook Up' },
  { tip: 'Writing and editing are two different jobs. Do one at a time.', page: G + 'show-up-and-cook-up', from: 'Show Up and Cook Up' },
  { tip: 'The second you record a song, you’ve made two separate assets. Most money fights in music start with people not knowing that.', page: G + 'creation-rights', from: 'Creation & Rights' },
  { tip: 'Handshake deals turn into arguments the first time a song gets traction.', page: G + 'creation-rights', from: 'Creation & Rights' },
  { tip: '“It’s only a few seconds” is not a legal rule. Clear it before release, because a claim after release usually means lost income.', page: G + 'creation-rights', from: 'Creation & Rights' },
  { tip: 'You generally must register before you can sue someone in federal court for copying a U.S. work.', page: G + 'copyright-registration', from: 'Registering your copyright' },
  { tip: 'Spell your artist name identically everywhere. Variations can split you into several profiles.', page: G + 'distribution-metadata', from: 'Distribution & Metadata' },
  { tip: 'ISRC: identifies one specific recording, forever. Use the same one wherever that exact recording appears.', page: G + 'distribution-metadata', from: 'Distribution & Metadata' },
  { tip: 'One stream on a platform can trigger payments to several organizations, and each one only pays people registered with it.', page: G + 'royalties-collection', from: 'Royalties & Collection' },
  { tip: 'A PRO is a performance rights organization. In the U.S. you join one. Never register the same songs with two.', page: G + 'royalties-collection', from: 'Royalties & Collection' },
  { tip: 'Live shows can earn performance royalties, but the PROs usually need you to tell them what you played.', page: G + 'royalties-collection', from: 'Royalties & Collection' },
  { tip: 'A song you can license in a day beats a “maybe, let me check.”', page: G + 'sync-licensing', from: 'Sync licensing' },
  { tip: 'A real supervisor or agent doesn’t charge you to listen.', page: G + 'sync-licensing', from: 'Sync licensing' },
  { tip: 'You can pitch unreleased music to streaming editors for free. After release day, the door shuts.', page: G + 'marketing-rollout', from: 'Marketing & Rollout' },
  { tip: 'Saves, new followers and where listeners come from beat raw streams.', page: G + 'marketing-rollout', from: 'Marketing & Rollout' },
  { tip: 'Your email is the master key. Whoever has it can reset your distributor, reroute your payouts and lock you out of your socials.', page: G + 'artist-opsec', from: 'Artist OpSec & Digital Armor' },
  { tip: 'US email rules (CAN-SPAM) require a mailing address in marketing emails. Never use your home one.', page: G + 'artist-opsec', from: 'Artist OpSec & Digital Armor' },
  { tip: 'Don’t sign what you can’t explain to a friend in one sentence.', page: G + 'red-flag-glossary', from: 'Red Flags' },
  { tip: 'Pressure is a signal. “Sign today” and “offer ends tonight” are sales tactics.', page: G + 'red-flag-glossary', from: 'Red Flags' },
];

// How many tips each e-mail shows (Dec 20, 2026, Nick: "Do 2 artist bible tips").
export const TIPS_PER_EMAIL = 2;

/** `n` different tips, picked at random (`rand` can be swapped in tests), never two from the same chapter when there are enough chapters. */
export function pickTips(n = 3, rand = Math.random) {
  const pool = bibleTips.slice(), out = [], used = new Set();
  while (out.length < n && pool.length) {
    const fresh = pool.filter((t) => !used.has(t.page));
    const from = fresh.length ? fresh : pool;
    const t = from[Math.floor(rand() * from.length)];
    out.push(t); used.add(t.page); pool.splice(pool.indexOf(t), 1);
  }
  return out;
}
