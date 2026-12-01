// The names and starting prices written into the Services page itself, so they can be read before (or without) the script that
// loads the live price list. The live cards replace them. Keep in step with the calculator in src/pages/services.astro and the
// NuServices sheet (checked Dec 1, 2026).
export const startingPrices = [
  { name: 'Video production', price: 'From $500' },
  { name: 'Photography', price: 'From $100' },
  { name: 'Graphic design', price: 'From $75' },
  { name: 'Web design', price: 'From $300' },
  { name: 'Livestream', price: 'From $350' },
  { name: 'Admin services', price: 'From $75' },
  { name: 'Web app development', price: 'Custom quote, usually from $1,500' },
];
export const askHref = 'mailto:nurrenaissance@gmail.com?subject=Question%20for%20NuRenaissance';
