import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  // Main address once nrnszn.com switches over (same page paths as the Wix site).
  site: 'https://www.nrnszn.com',
  output: 'static',
  // Small stylesheets go inside each page so it can draw without waiting on another file.
  build: { inlineStylesheets: 'always' },
  integrations: [
    // The admin page and the version history are for the owner, not for search results.
    // apps/nudirectory is the in-site frame of directory.nrnszn.com (noindex): Google should only list NuDirectory's own address.
    sitemap({ filter: (page) => !/\/(admin|whats-new|account|event-live|team|mailing-list|apps\/nudirectory)\/?$/.test(page) && !/\/admin\//.test(page) }),
  ],
});
