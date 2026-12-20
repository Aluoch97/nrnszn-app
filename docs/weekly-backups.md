# Weekly backups of NuDirectory, CERTIFIED and nrnszn.com

## Now: on Cloudflare (step 5 of moving off Apps Script, Dec 20, 2026)

Every Sunday around 3 AM Nashville time, the GitHub job **Weekly app backup** (`.github/workflows/weekly-backup.yml`) asks the site to copy
everything the three apps keep on Cloudflare into the site's **private** Cloudflare bucket (the R2 binding `BACKUPS`, the same bucket as
the nightly sheet copies), under `weekly/`:

| What | Where in the bucket |
|---|---|
| every table of each app's database, one file a week (the newest 12 kept) | `weekly/<app>/data/<app>-<date>.json` |
| every uploaded photo and video (only new or changed ones are copied; a file deleted from an app stays) | `weekly/<app>/files/<key>` |
| how the last run went (counts only) | `weekly/backup-log.json` |

- **Nothing new to set up:** it uses the bucket and the secrets the site already has (`BACKUPS`, `BACKUP_CRON_TOKEN`, and the read-only `BACKUP_KEY`
  the three apps already accept). The site does it in small pieces (databases first, then 15 files per call) and the job calls it until it is done.
- **If something fails**, the job turns red and GitHub e-mails you; /admin > Backups shows the last run.
- Videos of any size are copied (they stream straight into the bucket; the Apps Script had to skip ones over 45 MB).
- The bucket holds subscriber, fan and client e-mail addresses and payment notes. **Never make it public.**
- Run one any time: GitHub > **Aluoch97/nrnszn-app** > **Actions** > **Weekly app backup** > **Run workflow**.
- To download a copy: Cloudflare > **R2** > the backups bucket > `weekly/` > the app > `data/`. The files work with `scripts/backup-tool.mjs` below
  (`.json` and `.json.gz` both work).
- Code: `src/edge/weekly-backup.js`, `/api/backup-weekly` (`functions/api/backup-weekly.js`), tests `tests/weekly-backup.unit.mjs`.

Once a Cloudflare run has finished green, the old Apps Script below can be switched off (its Sunday timer deleted). Its Drive folder stays as an older copy.

## Before: the Apps Script into Google Drive (being retired)

Once a week a small Google Apps Script in your Google account copies everything the three apps keep on Cloudflare into a
**private** Google Drive folder, **NuRenaissance Backups**:

| App | What is saved | Where on Cloudflare it lives |
|---|---|---|
| NuDirectory | every table: listings, shows, media, subscribers, alerts, reviews, admin log, show finder ... and every listing image | database inside the `nudirectory-backend` Worker, images in R2 `nudirectory-images` |
| CERTIFIED | every table: guide, lineup, videos, sounds, Passport fans and stamps, submissions ... and every uploaded photo and video | database inside the `certified-backend` Worker, files in R2 `certified-media` |
| nrnszn.com | every table of the site database: accounts, client projects and payments, events, phone notifications ... | D1 `nrnszn-db` |

- **When:** every Sunday around 3 AM Nashville time. `backupNow` runs one any time.
- **Kept:** the newest 12 weekly copies of each database. Uploaded files are copied once and kept (new ones are added each week;
  a file deleted from an app stays in Drive). Videos over 45 MB are listed as skipped in `backup-log.txt` (Apps Script can't fetch them).
- **Read only:** the script uses a backup key that can only read. Nothing in the apps can be changed with it.
- **If something fails** you get an email from Google saying which app and why (never any data), and `backup-log.txt` in the folder has the details.
- The folder holds subscriber, fan and client e-mail addresses and payment notes. **Never share it or make a link to it.**
- Not included: NuMoney (it already has its own daily backup), the page videos on nrnszn.com (you have the originals), and the Google Sheets (they are Google's already).

Cloudflare also keeps its own undo for the nrnszn.com D1 database (**Time Travel**): any minute of the last 30 days can be put back
(see "Putting nrnszn.com back" below). That's the quickest fix for a recent mistake there; the weekly copy is for anything older,
or if the database itself is lost. NuDirectory's and CERTIFIED's databases have no undo button in the dashboard, so the weekly copy is their safety net.

## Set it up (about 10 minutes, once)

This needs the backup code to be live first (Claude merges and deploys it once you say so).

1. **Make the script.** Go to [script.google.com](https://script.google.com) → **New project**. Rename it `NuRenaissance Backups`.
   Replace everything in `Code.gs` with the contents of `apps-script/backups/Code.gs` from this repo.
   **Project Settings** (gear) → tick **Show "appsscript.json" manifest file**, then open `appsscript.json` in the editor and replace it with
   `apps-script/backups/appsscript.json`. Click **Save**.
2. **Run setup.** At the top, pick `setup` → **Run** → **Review permissions** → your Google account → **Allow** (it asks for Drive, sending email
   to you, connecting to the apps, and running on a schedule). The **Execution log** at the bottom shows **your backup key**: a long line of letters and numbers.
3. **Give the key to the three apps** (paste it exactly, nowhere else):
   - GitHub → **Aluoch97/nudirectory** → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** → name `BACKUP_KEY` → paste → **Add secret**.
   - GitHub → **Aluoch97/CERTIFIED** → same page → `BACKUP_KEY` is already there → **pencil** → paste the new key → **Update secret**.
     (The nightly CERTIFIED backup in GitHub keeps working with the new key.)
   - Cloudflare dashboard → **Workers & Pages** → **nrnszn-app** → **Settings** → **Variables and Secrets** → **Add** → type **Secret**, name `BACKUP_KEY`, paste, Production → **Save**.
4. **Tell Claude it's done.** Claude then runs the two "Deploy Cloudflare backend" runs (NuDirectory and CERTIFIED) and redeploys nrnszn.com,
   so the apps pick up the key.
5. **Run the first backup.** In the script, pick `backupNow` → **Run**. In a minute or two the log shows one line per app, like
   `NuDirectory: 23 tables, 1,240 rows saved`. Open Drive → **NuRenaissance Backups** to see the files.

`showKey` shows the key again. To change it, delete `BACKUP_KEY` in the script's **Project Settings → Script properties**, run `setup`, and do step 3 and 4 again.

## If a backup fails

The email and `backup-log.txt` say which app. The usual reasons:
- **answered 401**: the app has a different key. Do step 3 again for that app with the key from `showKey`, then step 4.
- **answered 503 "not set up yet"** (nrnszn.com): the Cloudflare secret is missing or the site wasn't redeployed after adding it.
- **answered 404**: the app's backup code isn't deployed yet (step 4).
- Anything else: forward the email to Claude.

## Putting a backup back

Ask Claude first: it can check the backup and try it on a local copy before anything live changes. The steps, for reference:

1. In Drive, download the week you want from **NuRenaissance Backups → <app> → data** (`<app>-<date>.json.gz`). For files, download the app's `files` folder.
2. Check it: `node scripts/backup-tool.mjs check --file nudirectory-2026-12-20.json.gz` (prints each table's row count; changes nothing).

**NuDirectory or CERTIFIED** (needs the app's host passcode, `HOST_KEY`; the tool asks you to type RESTORE first):

```
HOST_KEY=... node scripts/backup-tool.mjs restore --url https://nudirectory-backend.nurrenaissance.workers.dev --file nudirectory-2026-12-20.json.gz
HOST_KEY=... node scripts/backup-tool.mjs restore --url https://certified-backend.nurrenaissance.workers.dev --file certified-2026-12-20.json.gz
```

Each table in the file is emptied and refilled from it, all at once (if anything goes wrong, nothing changes). Add `--tables certified,shows`
to put back only some tables. Add `--files <the downloaded files folder>` (and `BACKUP_KEY=...`) to put back missing photos and videos.
The same tool is in each repo (`cloudflare/scripts/backup-tool.mjs` in NuDirectory, `scripts/backup-tool.mjs` in CERTIFIED).

**nrnszn.com**, within the last 30 days: Cloudflare's Time Travel, no backup file needed:

```
npx wrangler d1 time-travel info nrnszn-db --timestamp=2026-12-20T09:00:00Z   # check the moment first
npx wrangler d1 time-travel restore nrnszn-db --timestamp=2026-12-20T09:00:00Z
```

It prints a bookmark that undoes the restore if needed. Older than 30 days, from the weekly file:

```
node scripts/backup-tool.mjs sql --file nrnszn-2026-12-20.json.gz --out restore.sql
npx wrangler d1 execute nrnszn-db --remote --file restore.sql
```

## How it works (for Claude)

- Each app has a read-only export guarded by `BACKUP_KEY` (16+ characters, constant-time compare), sent as the `x-backup-key` header:
  NuDirectory and CERTIFIED `GET /backup/export`, `GET /backup/files[?cursor=]`, `GET /backup/file?key=` (`cloudflare/src/backup.ts`, the same
  file in both repos); nrnszn.com `GET /api/backup/export` (`src/edge/db-backup.js`). All return `nu-sqlite-backup-1` JSON:
  `{format, app, made_at, counts, tables: {name: {schema, columns, rows}}}`, blobs as `{"$b64": ...}`.
- Restoring: NuDirectory and CERTIFIED `POST /backup/restore` (`x-host-key` = HOST_KEY, body `{"confirm":"RESTORE","backup":...,"tables"?:[...]}`)
  and `PUT /backup/file?key=` (HOST_KEY). The backup key can never write.
- `scripts/backup-tool.mjs` (same file in all three repos): `export`, `check`, `compare`, `restore`, `sql`.
- Tests: `tests/db-backup.unit.mjs`, `tests/backups-script.unit.mjs` (the Apps Script against pretend Drive and apps) here;
  the backup tests in `cloudflare/scripts/test-backend.mjs` (NuDirectory) and `cloudflare/scripts/test-backup.mjs` (CERTIFIED).
