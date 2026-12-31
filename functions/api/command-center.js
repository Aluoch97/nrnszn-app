// /api/command-center: the owner-only scorecard behind /admin/command-center. See src/edge/scorecard-api.js.
import { commandCenterGet, commandCenterPost } from '../../src/edge/scorecard-api.js';

export const onRequestGet = (context) => commandCenterGet(context);
export const onRequestPost = (context) => commandCenterPost(context);
