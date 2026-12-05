// The names and starting prices written into the Services page itself, so they can be read before (or without) the script that
// loads the live price list. The live cards replace them. Keep in step with the calculator in src/pages/services.astro and the
// NuServices sheet (checked Dec 5, 2026: web apps folded into Web design & apps, Demo recording added, $30/hr, 2-hour minimum, mixing included, mastering +$10 a song).
export const startingPrices = [
  { name: 'Video production', price: 'From $500' },
  { name: 'Photography', price: 'From $100' },
  { name: 'Graphic design', price: 'From $75' },
  { name: 'Web design & apps', price: 'Sites from $300, web apps by quote' },
  { name: 'Livestream', price: 'From $350' },
  { name: 'Admin services', price: 'From $75' },
  { name: 'Demo recording', price: '$30 an hour, 2-hour minimum' },
];
export const askHref = 'mailto:nurrenaissance@gmail.com?subject=Question%20for%20NuRenaissance';
