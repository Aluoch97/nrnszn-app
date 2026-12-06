// /api/team: the team SOPs for signed-in team members (see src/edge/team.js).
import { handleTeam } from '../../src/edge/team.js';
export const onRequest = ({ request, env }) => handleTeam(request, env);
