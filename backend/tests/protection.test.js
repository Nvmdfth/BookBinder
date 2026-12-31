/** Deleting accounts, password length, and who may call the API from a browser. */
const request = require('supertest');
const { app, mockSql, sqlCalls, authCookie } = require('./helpers/testApp');

describe('deleting an account', () => {
  it('hands over books on other shelves before deleting, in one transaction', async () => {
    mockSql([
      [/SELECT id FROM users WHERE id = \$1 FOR UPDATE/, [{ id: 2 }]],
      [/UPDATE user_books ub SET user_id = bs.user_id/, { rows: [], rowCount: 3 }],
      [/DELETE FROM users/, []],
    ], { authenticatedAs: 'admin' });
    const res = await request(app).delete('/api/settings/users/2').set('Cookie', authCookie('admin'));

    expect(res.body.keptBooks).toBe(3);
    const order = sqlCalls().map(({ sql }) => sql.split(/\s+/).slice(0, 2).join(' '));
    // The line in the activity log follows, once the deletion has really happened
    expect(order.slice(-6)).toEqual(['BEGIN', 'SELECT id', 'UPDATE user_books', 'DELETE FROM', 'COMMIT', 'INSERT INTO']);
  });

  it('deletes nothing if the handover fails', async () => {
    mockSql([
      [/FOR UPDATE/, []],
      [/UPDATE user_books/, () => { throw new Error('boom'); }],
      [/DELETE FROM users/, []],
    ], { authenticatedAs: 'admin' });
    const res = await request(app).delete('/api/settings/users/2').set('Cookie', authCookie('admin'));
    expect(res.status).toBe(500);
    expect(sqlCalls().some(({ sql }) => /DELETE FROM users/.test(sql))).toBe(false);
  });

  it('keeps the preview to admins', async () => {
    mockSql([]);
    const res = await request(app).get('/api/settings/users/2/deletion-preview').set('Cookie', authCookie('owner'));
    expect(res.status).toBe(403);
  });
});

describe('passwords', () => {
  it('needs ten characters when an admin resets one', async () => {
    mockSql([], { authenticatedAs: 'admin' });
    const res = await request(app).put('/api/settings/users/2/reset-password')
      .set('Cookie', authCookie('admin')).send({ password: 'ninechars' });
    expect(res.status).toBe(400);
  });

  it('says so when a changed password is too short, rather than quietly keeping the old one', async () => {
    const bcrypt = require('bcryptjs');
    mockSql([[/SELECT email, password_hash/, [{ email: 'owner@library.com', password_hash: bcrypt.hashSync('current-pass', 4) }]]]);
    const res = await request(app).put('/api/users/profile').set('Cookie', authCookie('owner'))
      .send({ currentPassword: 'current-pass', newPassword: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least 10/);
  });
});

describe('requests from other websites', () => {
  const logout = (site) => {
    const req = request(app).post('/api/auth/logout').set('Origin', 'https://other.example');
    return site ? req.set('Sec-Fetch-Site', site) : req;
  };
  afterEach(() => { delete process.env.CORS_ORIGIN; });

  it.each(['cross-site', 'same-site'])('blocks a %s change', async (site) => {
    mockSql([]);
    expect((await logout(site)).status).toBe(403);
  });

  it('lets its own pages and non-browser clients through', async () => {
    mockSql([]);
    expect((await logout('same-origin')).status).toBe(200);
    expect((await logout()).status).toBe(200);
  });

  it('no longer tells browsers that any origin may read replies', async () => {
    mockSql([]);
    const res = await request(app).get('/api/health').set('Origin', 'https://other.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('allows an origin named in CORS_ORIGIN', async () => {
    process.env.CORS_ORIGIN = 'https://other.example';
    mockSql([]);
    expect((await logout('cross-site')).status).toBe(200);
  });
});
