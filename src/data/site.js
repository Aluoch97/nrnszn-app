// The city search engines are told (Nov 30, 2026, Nick: "use Nashville, TN"). No street address on purpose.
// Used on Home (structured data) and Services (text + description). Change it here at the April 2027 move.
export const place = { city: 'Nashville', region: 'TN' };

// What NuRenaissance is, in one plain paragraph: the line under the Home headline AND the welcome e-mail a new NuRenaissance Media
// subscriber gets (src/edge/mailing-welcome.js), so the two never drift apart.
export const about = 'NuRenaissance Media is an independent creative studio. We make video, photos and websites for artists and brands, host the Renaissance Certified showcase series, and build free tools for creatives.';

// Main-site navigation.
// Computers: every `nav` link shows in the top bar.
// Phones: the `tabs` show as an app-style bar along the bottom (five; Home is the bigger,
// raised button). Everything else (About, account, privacy, socials) is in the footer of every page.
// `also`: other pages that count as this section (highlights its tab there).

export const nav = [
  { label: 'Home', href: '/', icon: 'home' },
  { label: 'Services', href: '/services', icon: 'services', also: ['/website-guide'] },
  { label: 'Media', href: '/media', icon: 'media', also: ['/gallery', '/cinema'] },
  { label: 'Events', href: '/events', icon: 'events' },
  { label: 'Apps', href: '/apps', icon: 'apps', also: ['/apps/nudirectory', '/play'] },
];

export const tabs = ['/', '/media', '/events', '/apps', '/services'];

// The apps on the Apps page. `inApp`: opens inside this site (full screen with a back bar).
// `accent`: the glow color of its card, taken from the app's art.
// `img`: each app's own current icon (Nov 18, 2026: copied from the apps' sites / the luoh repo (luoh was called PODI until Nov 20, 2026)).
// No "Add to Home Screen" buttons on the Apps page, and no card for this website itself (both removed Dec 19, 2026, Nick:
// redundant); this site's own Add to Home Screen is in the logo's About window.
export const apps = [
  { name: 'Certified', accent: '#ff6aa6', href: '/play', inApp: true, img: '/img/apps/certified-icon.webp',
    text: 'Renaissance Certified in one app: play along at the show, the show guide, and the eras, recaps and videos.' },
  { name: 'NuDirectory', accent: '#e8bb52', href: '/apps/nudirectory', inApp: true, img: '/img/apps/nudirectory-icon.webp',
    text: 'The Nashville scene board: shows, studios, session players, promo contacts and more, all in one place.' },
  { name: 'luoh', accent: '#ff8a4c', href: 'https://luoh.nrnszn.com', img: '/img/apps/luoh-icon.webp',
    text: 'Multi-camera videos in a few taps: drop in every camera angle, luoh lines them up by sound, picks the shots and saves your video, right in your browser.' },
  // Soul Vault is not listed (Dec 5, 2026, Nick): it is Nicólas Soul's own artist site, linked from About > Meet the founder.
  // Nov 25, 2026 (Nick). Opens in a new tab like luoh: its site refuses to be shown inside another (frame-ancestors 'none').
  { name: 'The Artist Bible', accent: '#d78f4e', href: 'https://bible.nrnszn.com', img: '/img/apps/artist-bible-icon.webp',
    text: 'Free guides and studio tools for independent artists: plan your release, get paid what you are owed, settle splits and spot contract traps. No ads, no login, works offline.' },
];

// The footer is only the social icons, these two links and the copyright (Dec 7, 2026, Nick). Everything else that used to be
// there (Add to Home Screen, feedback, privacy, terms, Team login, Admin, Ask a question) is in the About window the logo opens.
export const footer = [
  { label: 'About', href: '/about' },
  { label: 'Support', href: '/support' },   // the Pay or support page
];
