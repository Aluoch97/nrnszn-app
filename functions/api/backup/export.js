// /api/backup/export: the weekly backup of the D1 database (GET, needs the x-backup-key header). See src/edge/db-backup.js.
import { handleDbExport } from '../../../src/edge/db-backup.js';

export const onRequestGet = (context) => handleDbExport(context);
