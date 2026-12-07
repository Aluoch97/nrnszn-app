// The names and starting prices written into the Services page itself, so they can be read before (or without) the script that
// loads the live price list. The live cards replace them. Keep in step with the calculator in src/pages/services.astro and the
// NuServices sheet (checked Dec 5, 2026: web apps folded into Web design & apps, Demo recording added, $30/hr, 2-hour minimum; since Dec 7, 2026 mixing and mastering are NOT included, mixing depends on the engineer).
export const startingPrices = [   // cheapest first, like the live cards (Dec 5, 2026, Nick)
  { name: 'Demo recording', price: '$30 an hour, 2-hour minimum' },
  { name: 'Graphic design', price: 'From $75' },
  { name: 'Admin services', price: 'From $75' },
  { name: 'Photography', price: 'From $100' },
  { name: 'Web design & apps', price: 'Sites from $300, web apps by quote' },
  { name: 'Livestream', price: 'From $350' },
  { name: 'Video production', price: 'From $500' },
];
export const askHref = 'mailto:nurrenaissance@gmail.com?subject=Question%20for%20NuRenaissance';
