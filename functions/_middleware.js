// Puts each page's chosen header video into the page as it is served (src/edge/hero-inject.js), so it shows from the first
// moment instead of after the old pictures, and writes the next show into the Events page (src/edge/events-inject.js) so link
// previews and search engines see it. public/_routes.json limits this to the API, event pages and the header pages.
import { heroPages } from '../src/edge/hero-inject.js';
import { eventsPage } from '../src/edge/events-inject.js';

export const onRequest = async (context) => eventsPage(context, await heroPages(context));
