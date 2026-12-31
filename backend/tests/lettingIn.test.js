/** Invite links, reset links and leaving a shelf. */
process.env.SMTP_HOST = '';
const mockSend = jest.fn(async () => {});
jest.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: mockSend }) }));
const request = require('supertest');
const { app, mockSql, sqlCalls, authCookie } = require('./helpers/testApp');

const CODE = 'a'.repeat(32);
const FIND = /FROM invites i JOIN users maker .* WHERE i\.token_hash/;
const invite = (over) => ({ id: 5, created_by: 9, bookshelf_id: 3, permission: 'view', invited_by: 'admin@library.com', shelf_name: 'Hall', can_join: true, ...over });
const ran = (re) => sqlCalls().filter(({ sql }) => re.test(sql));

describe('invites', () => {
  const join = (body) => request(app).post('/api/invites/join').send({ token: CODE, email: 'New@Home.com', password: 'long enough pass', ...body });
  const made = { id: 40, email: 'new@home.com', role: 'user', password_hash: '$2a$10$abcdefghijklmnopqrstuvCARRIEDSIG' };
  const JOINING = [[/INSERT INTO users/, [made]], [/INSERT INTO shelf_shares/, []], [/UPDATE invites SET used_at/, []], [/is_wishlist = TRUE/, [{ id: 1 }]]];

  it('makes an ordinary account, shares the shelf, spends the link and signs them in', async () => {
    mockSql([[FIND, [invite()]], ...JOINING]);
    const res = await join({ role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bookshelfId: 3, user: { id: 40, role: 'user' } });
    expect(JSON.stringify(res.body)).not.toMatch(/hash/);
    expect(res.headers['set-cookie'][0]).toMatch(/^token=/);
    expect(ran(/INSERT INTO shelf_shares/)[0].params).toEqual([3, 40, 'view']);
    expect(ran(/UPDATE invites SET used_at/)).toHaveLength(1);
  });

  it('never looks up the plain code', async () => {
    mockSql([[FIND, []]]);
    await request(app).post('/api/invites/look').send({ token: CODE });
    expect(ran(FIND)[0].params[0]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a dead link, and one that does not open accounts, leaving no account behind', async () => {
    mockSql([[FIND, []], ...JOINING]);
    expect((await join()).status).toBe(404);
    mockSql([[FIND, [invite({ can_join: false })]], ...JOINING]);
    expect((await join()).status).toBe(403);
    expect(ran(/INSERT INTO users/)).toHaveLength(0);
  });

  it.each([[{ password: 'short' }], [{ email: 'nope' }], [{ email: { a: 1 } }]])('refuses %j', async (body) => {
    mockSql([[FIND, [invite()]]]);
    expect((await join(body)).status).toBe(400);
  });

  it('says so when the email is taken', async () => {
    mockSql([[FIND, [invite()]], [/INSERT INTO users/, () => { throw Object.assign(new Error('dup'), { code: '23505' }); }]]);
    expect((await join()).status).toBe(409);
  });

  it('lets only the owner make a link for a shelf, and only admins make one without', async () => {
    mockSql([[/SELECT id FROM bookshelves WHERE id = \$1 AND user_id/, []]]);
    const post = (body) => request(app).post('/api/invites').set('Cookie', authCookie('owner')).send(body);
    expect((await post({ bookshelfId: 3, permission: 'view' })).status).toBe(403);
    expect((await post({})).status).toBe(403);
    expect((await post({ bookshelfId: 3, permission: 'owner' })).status).toBe(400);
  });

  it('does not spend a link its own maker opens', async () => {
    mockSql([[FIND, [invite({ created_by: 1 })]], [/UPDATE invites/, []]]);
    expect((await request(app).post('/api/invites/accept').set('Cookie', authCookie('owner')).send({ token: CODE })).status).toBe(400);
    expect(ran(/UPDATE invites/)).toHaveLength(0);
  });
});

describe('forgotten passwords', () => {
  afterEach(() => { process.env.SMTP_HOST = ''; process.env.SMTP_FROM = ''; process.env.APP_URL = ''; });
  const ask = (email) => request(app).post('/api/password-reset/request').set('Host', 'evil.example').send({ email });

  it('says plainly when email is not set up', async () => {
    mockSql([]);
    expect((await ask('owner@library.com')).status).toBe(503);
  });

  it('answers the same whether or not the account exists, and links only to the configured address', async () => {
    Object.assign(process.env, { SMTP_HOST: 'mail', SMTP_FROM: 'books@home', APP_URL: 'https://books.home/' });
    const RESET = [[/DELETE FROM password_resets/, []], [/INSERT INTO password_resets/, []]];
    mockSql([[/SELECT id, email FROM users WHERE email/, []], ...RESET]);
    const none = await ask('nobody@x.com');
    mockSql([[/SELECT id, email FROM users WHERE email/, [{ id: 1, email: 'owner@library.com' }]], ...RESET]);
    const some = await ask('owner@library.com');
    expect([none.status, none.body]).toEqual([some.status, some.body]);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0].text).toMatch(/https:\/\/books\.home\/reset#[\w-]{32}\n/);
  });

  it('sets the password once and drops every other link for that person', async () => {
    mockSql([[/DELETE FROM password_resets WHERE token_hash/, [{ user_id: 1 }]], [/DELETE FROM password_resets WHERE user_id/, []], [/UPDATE users SET password_hash/, []]]);
    expect((await request(app).post('/api/password-reset').send({ token: CODE, password: 'a longer password' })).status).toBe(200);
    expect(ran(/WHERE user_id/)).toHaveLength(1);
    mockSql([[/DELETE FROM password_resets WHERE token_hash/, []]]);
    expect((await request(app).post('/api/password-reset').send({ token: CODE, password: 'a longer password' })).status).toBe(404);
    expect((await request(app).post('/api/password-reset').send({ token: CODE, password: 'short' })).status).toBe(400);
  });

  it('is only for admins to hand out', async () => {
    mockSql([]);
    expect((await request(app).post('/api/settings/users/2/reset-link').set('Cookie', authCookie('owner'))).status).toBe(403);
  });
});

it('leaving a shelf removes only your own access', async () => {
  mockSql([[/DELETE FROM shelf_shares/, { rows: [], rowCount: 1 }]], { authenticatedAs: 'viewer' });
  expect((await request(app).post('/api/shares/leave/7').set('Cookie', authCookie('viewer'))).status).toBe(200);
  expect(ran(/DELETE FROM shelf_shares/)[0].params).toEqual([7, 3]);
});

it('ends a borrowed session once its admin is no longer one', async () => {
  const jwt = require('jsonwebtoken');
  const { JWT_SECRET } = require('../src/middleware/authMiddleware');
  const token = jwt.sign({ userId: 1, impersonatorId: 9, pwdSig: 'CARRIEDSIG' }, JWT_SECRET);
  mockSql([[/SELECT id, email, role, is_disabled FROM users/, [{ id: 9, role: 'user', is_disabled: false }]]]);
  expect((await request(app).get('/api/bookshelves').set('Cookie', `token=${token}`)).status).toBe(401);
});
