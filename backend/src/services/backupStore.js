/**
 * Backups the app makes by itself: the database and everyone's pictures in one
 * file, kept in BACKUP_DIR.
 */
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { query, initDb } = require('../db/db');
const { dumpDatabase, restoreDatabase } = require('./pgBackup');
const { canSendEmail, sendEmail } = require('./mailer');
const { forgetOldActivity } = require('./audit');

const run = promisify(execFile);
const HOUR = 60 * 60 * 1000;

const DIR = process.env.BACKUP_DIR || path.join(__dirname, '../../backups');
const PICTURES = path.join(__dirname, '../../uploads/avatars');
const NAME = /^bookbinder-\d{4}-\d\d-\d\d-\d{6}\.tar\.gz$/;
const PICTURE = /^[\w-]+\.(jpe?g|png|webp)$/i;

/** Older ones are removed as new ones are made. */
const KEEP = 14;
const PERIODS = { daily: 24 * HOUR, weekly: 7 * 24 * HOUR };

async function withTempDir(work) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookbinder-'));
  try {
    return await work(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Copy ordinary picture files only: an archive could hold links pointing elsewhere. */
async function copyPictures(from, to) {
  const entries = await fs.readdir(from, { withFileTypes: true }).catch(() => []);
  await fs.mkdir(to, { recursive: true });
  for (const entry of entries) {
    if (entry.isFile() && PICTURE.test(entry.name)) await fs.copyFile(path.join(from, entry.name), path.join(to, entry.name));
  }
}

async function listBackups() {
  const names = await fs.readdir(DIR).catch(() => []);
  const found = await Promise.all(names.filter((n) => NAME.test(n)).map(async (name) => {
    const { size, mtime } = await fs.stat(path.join(DIR, name));
    return { name, size, at: mtime.toISOString() };
  }));
  return found.sort((a, b) => b.name.localeCompare(a.name));
}

let making = null;

/** Make one now. Two at once share the same run. */
function makeBackup() {
  making ||= build().finally(() => { making = null; });
  return making;
}

async function build() {
  await fs.mkdir(DIR, { recursive: true, mode: 0o700 });
  const name = `bookbinder-${new Date().toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '')}.tar.gz`;
  // Written under another name first, so a half-made file is never taken for a backup
  const partial = path.join(DIR, `${name}.part`);
  try {
    await withTempDir(async (tmp) => {
      await fs.writeFile(path.join(tmp, 'database.dump'), await dumpDatabase(), { mode: 0o600 });
      await copyPictures(PICTURES, path.join(tmp, 'avatars'));
      await run('tar', ['-czf', partial, '-C', tmp, 'database.dump', 'avatars']);
    });
    await fs.chmod(partial, 0o600);
    await fs.rename(partial, path.join(DIR, name));
  } catch (error) {
    await fs.rm(partial, { force: true });
    throw error;
  }
  for (const old of (await listBackups()).slice(KEEP)) await fs.rm(path.join(DIR, old.name), { force: true });
  return name;
}

/** The path of a backup by name, or null. Only names this module makes are accepted. */
async function backupPath(name) {
  return NAME.test(name) && (await listBackups()).some((b) => b.name === name) ? path.join(DIR, name) : null;
}

/** Put everything back from a backup made here, or from a database-only .dump. */
async function restoreBackup(file) {
  if (file.subarray(0, 5).toString() === 'PGDMP') {
    await restoreDatabase(file);
    return initDb();
  }
  if (file[0] !== 0x1f || file[1] !== 0x8b) throw Object.assign(new Error('That is not a BookBinder backup.'), { status: 400 });

  return withTempDir(async (tmp) => {
    const packed = path.join(tmp, 'in.tar.gz');
    const out = path.join(tmp, 'out');
    await fs.writeFile(packed, file, { mode: 0o600 });
    await fs.mkdir(out);
    const dump = path.join(out, 'database.dump');
    const opened = await run('tar', ['-xzf', packed, '-C', out]).then(() => fs.lstat(dump)).catch(() => null);
    if (!opened?.isFile()) throw Object.assign(new Error('That file is damaged, or is not a BookBinder backup.'), { status: 400 });

    await restoreDatabase(await fs.readFile(dump));
    // The archive brings its own schema; this adds whatever is newer
    await initDb();
    await copyPictures(path.join(out, 'avatars'), PICTURES);
  });
}

const setting = async (key) => (await query('SELECT value FROM system_settings WHERE key = $1', [key])).rows[0]?.value || '';
const setError = (text) =>
  query("UPDATE system_settings SET value = $1, updated_at = NOW() WHERE key = 'backup_error'", [text.slice(0, 250)]);

/** Everything the admin page shows, with a plain warning when something is wrong. */
async function backupStatus(now = Date.now()) {
  const [files, schedule, error] = [await listBackups(), await setting('backup_schedule'), await setting('backup_error')];
  const period = PERIODS[schedule];
  const age = files[0] ? now - new Date(files[0].at) : null;
  let warning = null;
  if (period && error) warning = `The last backup did not work: ${error}`;
  else if (period && age > 2 * period) warning = 'The scheduled backups have stopped. The newest is out of date.';
  return { schedule: schedule || 'off', keep: KEEP, files, warning, due: Boolean(period) && (age === null || age >= period) };
}

async function tellAdmins(reason) {
  if (!canSendEmail()) return;
  const admins = await query("SELECT email FROM users WHERE role = 'admin' AND NOT COALESCE(is_disabled, FALSE)");
  for (const { email } of admins.rows) {
    await sendEmail({
      to: email,
      subject: 'BookBinder could not make a backup',
      text: `The scheduled backup did not work:\n\n${reason}\n\nIt will try again every hour. The Admin page has the details.`,
    });
  }
}

/** Make a backup, remembering whether it worked. */
async function backUpNow() {
  try {
    const name = await makeBackup();
    await setError('');
    return name;
  } catch (error) {
    const before = await setting('backup_error').catch(() => '');
    await setError(error.message).catch(() => {});
    // Once when it starts failing, not every hour after
    if (!before) await tellAdmins(error.message).catch((e) => console.error('Backup warning email failed:', e.message));
    throw error;
  }
}

/** Check every so often whether one is due. After a failure, wait an hour before trying again. */
function startBackups(every = 10 * 60 * 1000) {
  let failedAt = 0;
  const check = async () => {
    try {
      if (Date.now() - failedAt < HOUR || !(await backupStatus()).due) return;
      await backUpNow();
      await forgetOldActivity();
    } catch (error) {
      failedAt = Date.now();
      console.error('Scheduled backup failed:', error.message);
    }
  };
  setTimeout(check, 60 * 1000).unref();
  return setInterval(check, every).unref();
}

module.exports = { listBackups, makeBackup, backUpNow, backupPath, restoreBackup, backupStatus, startBackups, KEEP };
