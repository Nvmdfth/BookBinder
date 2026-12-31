/** Scheduled backups, against a real folder. Only Postgres itself is faked. */
const fs = require('fs');
const os = require('os');
const path = require('path');

const mockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-test-'));
process.env.BACKUP_DIR = mockDir;
jest.mock('../src/services/pgBackup', () => ({ dumpDatabase: jest.fn(), restoreDatabase: jest.fn(), MAX_ARCHIVE_BYTES: 1e6 }));
const { dumpDatabase, restoreDatabase } = require('../src/services/pgBackup');
const { mockSql, sqlCalls, app, authCookie } = require('./helpers/testApp');
const request = require('supertest');
const { makeBackup, backUpNow, backupPath, backupStatus, restoreBackup, listBackups, KEEP } = require('../src/services/backupStore');

const setting = (schedule, error = '') => mockSql([
  [/SELECT value FROM system_settings/, ([key]) => [{ value: key === 'backup_schedule' ? schedule : error }]],
  [/UPDATE system_settings/, []],
], { authenticatedAs: 'admin' });
const DAY = 86400000;

beforeEach(() => {
  for (const f of fs.readdirSync(mockDir)) fs.rmSync(path.join(mockDir, f));
  dumpDatabase.mockReset().mockResolvedValue(Buffer.from('PGDMPdata'));
  restoreDatabase.mockReset().mockResolvedValue();
});
afterAll(() => fs.rmSync(mockDir, { recursive: true }));

it('makes one private file that restores what went in', async () => {
  const name = await makeBackup();
  const file = await backupPath(name);
  expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  await restoreBackup(fs.readFileSync(file));
  expect(restoreDatabase).toHaveBeenCalledWith(Buffer.from('PGDMPdata'));
});

it('still restores a database-only file, and refuses anything else', async () => {
  await restoreBackup(Buffer.from('PGDMPold'));
  expect(restoreDatabase).toHaveBeenCalledTimes(1);
  await expect(restoreBackup(Buffer.from('hello'))).rejects.toMatchObject({ status: 400 });
  await expect(restoreBackup(Buffer.from([0x1f, 0x8b, 1, 2]))).rejects.toMatchObject({ status: 400 });
  expect(restoreDatabase).toHaveBeenCalledTimes(1);
});

it('leaves nothing behind when it fails, and says so until one works', async () => {
  dumpDatabase.mockRejectedValue(new Error('disk full'));
  setting('daily');
  await expect(backUpNow()).rejects.toThrow('disk full');
  expect(fs.readdirSync(mockDir)).toEqual([]);
  expect(sqlCalls().find(({ sql }) => /UPDATE system_settings/.test(sql)).params).toEqual(['disk full']);
  setting('daily', 'disk full');
  expect((await backupStatus()).warning).toMatch(/disk full/);
});

it('knows when one is due, and when they have quietly stopped', async () => {
  setting('daily');
  expect(await backupStatus()).toMatchObject({ due: true, warning: null });
  await makeBackup();
  expect((await backupStatus()).due).toBe(false);
  expect(await backupStatus(Date.now() + DAY + 1000)).toMatchObject({ due: true, warning: null });
  expect((await backupStatus(Date.now() + 3 * DAY)).warning).toMatch(/stopped/);
  setting('off');
  expect(await backupStatus(Date.now() + 30 * DAY)).toMatchObject({ due: false, warning: null });
});

it('keeps only the newest', async () => {
  for (let i = 10; i < 10 + KEEP; i += 1) fs.writeFileSync(path.join(mockDir, `bookbinder-2020-01-${i}-000000.tar.gz`), 'x');
  fs.writeFileSync(path.join(mockDir, 'someone-elses-file.txt'), 'x');
  const newest = await makeBackup();
  const left = (await listBackups()).map((b) => b.name);
  expect(left).toHaveLength(KEEP);
  expect(left[0]).toBe(newest);
  expect(left).not.toContain('bookbinder-2020-01-10-000000.tar.gz');
  expect(fs.existsSync(path.join(mockDir, 'someone-elses-file.txt'))).toBe(true);
});

it('hands out only its own files, only to admins', async () => {
  const name = await makeBackup();
  setting('daily');
  const get = (n, who = 'admin') => request(app).get(`/api/admin/backups/${encodeURIComponent(n)}`).set('Cookie', authCookie(who));
  expect((await get(name)).status).toBe(200);
  expect((await get('../../../etc/passwd')).status).toBe(404);
  expect((await request(app).post(`/api/admin/backups/${name}/restore`).set('Cookie', authCookie('admin')).send({})).status).toBe(400);
  mockSql([], { authenticatedAs: 'owner' });
  expect((await get(name, 'owner')).status).toBe(403);
});
