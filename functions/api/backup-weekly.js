// /api/backup-weekly: the weekly backup of NuDirectory, CERTIFIED and nrnszn.com into the private bucket (POST, needs the secret token;
// the GitHub job calls it until it says it is done) or how the last one went (GET). See src/edge/weekly-backup.js.
import { handleWeekly, weeklyStatus } from '../../src/edge/weekly-backup.js';

export const onRequestPost = (context) => handleWeekly(context);
export const onRequestGet = (context) => weeklyStatus(context.env || {});
