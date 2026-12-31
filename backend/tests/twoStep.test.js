/** Codes from an authenticator app, and where they are asked for. */
const bcrypt = require('bcryptjs');
const request = require('supertest');
const { app, mockSql, sqlCalls, authCookie } = require('./helpers/testApp');
const { codeAt, matchStep, newRecoveryCodes, newSecret, STEP_MS } = require('../src/utils/totp');

// "12345678901234567890", the secret in RFC 6238's published test values
const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('codes', () => {
  it.each([[59, '287082'], [1111111109, '081804'], [20000000000, '353130']])('matches the standard at %i seconds', (seconds, code) => {
    expect(codeAt(RFC, Math.floor(seconds / 30))).toBe(code);
  });

  it('allows one step of clock drift and no more', () => {
    const now = 1e12;
    const step = Math.floor(now / STEP_MS);
    expect(matchStep(RFC, codeAt(RFC, step - 1), now)).toBe(step - 1);
    expect(matchStep(RFC, codeAt(RFC, step + 1), now)).toBe(step + 1);
    expect(matchStep(RFC, codeAt(RFC, step - 3), now)).toBeNull();
  });

  it('makes secrets and recovery codes that differ', () => {
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(8);
    expect(codes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
  });
});

describe('signing in with two-step on', () => {
  const password = 'correct horse battery';
  const user = { id: 1, email: 'owner@library.com', role: 'user', password_hash: bcrypt.hashSync(password, 4), totp_enabled: true, totp_secret: RFC };
  const login = (body) => request(app).post('/api/auth/login').send({ email: user.email, password, ...body });
  const setup = (used = 1) => mockSql([
    [/FROM users WHERE email/, [user]], [/is_wishlist = TRUE/, [{ id: 1 }]], [/INSERT INTO audit_log/, []],
    [/SET totp_last_step/, { rows: [], rowCount: used }], [/SET totp_recovery/, { rows: [], rowCount: used }],
  ]);

  it('asks for the code, and signs nobody in until it has it', async () => {
    setup();
    const res = await login();
    expect(res.body).toEqual({ needsCode: true });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('never asks for a code when the password is wrong, which would confirm the rest', async () => {
    setup();
    expect((await login({ password: 'nope' })).status).toBe(401);
  });

  it('accepts the current code, and refuses a wrong or already used one', async () => {
    const code = () => codeAt(RFC, Math.floor(Date.now() / STEP_MS));
    setup();
    expect((await login({ code: code() })).headers['set-cookie']).toBeDefined();
    setup(0);
    const again = await login({ code: code() });
    expect([again.status, again.headers['set-cookie']]).toEqual([401, undefined]);
    setup();
    expect((await login({ code: code() === '000000' ? '111111' : '000000' })).status).toBe(401);
  });

  it('accepts a recovery code however it is typed, comparing only its hash', async () => {
    setup();
    expect((await login({ code: 'ABCDE fghij' })).status).toBe(200);
    expect(sqlCalls().find(({ sql }) => /SET totp_recovery/.test(sql)).params[1]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('cannot be changed by an admin using the account', async () => {
    const jwt = require('jsonwebtoken');
    const { JWT_SECRET } = require('../src/middleware/authMiddleware');
    const token = jwt.sign({ userId: 1, impersonatorId: 9, pwdSig: 'CARRIEDSIG' }, JWT_SECRET);
    mockSql([[/SELECT id, email, role, is_disabled FROM users/, [{ id: 9, email: 'a', role: 'admin' }]]]);
    expect((await request(app).post('/api/two-step/start').set('Cookie', `token=${token}`)).status).toBe(403);
  });
});

describe('the activity log', () => {
  it('names the admin behind a change made in someone else\'s account', async () => {
    const jwt = require('jsonwebtoken');
    const { JWT_SECRET } = require('../src/middleware/authMiddleware');
    const token = jwt.sign({ userId: 1, impersonatorId: 9, pwdSig: 'CARRIEDSIG' }, JWT_SECRET);
    mockSql([[/SELECT id, email, role, is_disabled FROM users/, [{ id: 9, email: 'admin@library.com', role: 'admin' }]],
      [/INSERT INTO bookshelves/, [{ id: 1 }]], [/INSERT INTO audit_log/, []]]);
    await request(app).post('/api/bookshelves').set('Cookie', `token=${token}`).send({ name: 'x' });
    await new Promise((r) => setTimeout(r, 20));
    expect(sqlCalls().find(({ sql }) => /INSERT INTO audit_log/.test(sql)).params)
      .toEqual(['admin@library.com', 'owner@library.com', 'Changed a shelf']);
  });

  it('is for admins only', async () => {
    mockSql([]);
    expect((await request(app).get('/api/settings/activity').set('Cookie', authCookie('owner'))).status).toBe(403);
  });
});
