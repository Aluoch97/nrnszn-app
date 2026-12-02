// Puts each page's chosen header video into the page as it is served (src/edge/hero-inject.js), so it shows from the first
// moment instead of after the old pictures. public/_routes.json limits this to the API, event pages and the header pages.
import { heroPages } from '../src/edge/hero-inject.js';

export const onRequest = (context) => heroPages(context);
