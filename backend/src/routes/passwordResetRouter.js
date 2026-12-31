/** Getting back in after a forgotten password, by email or by a link from an admin. */
const express = require('express');
const bcrypt = require('bcryptjs');
const { query, withTransaction } = require('../db/db');
const { isLongEnough, TOO_SHORT } = require('../utils/password');
const { newLink, linkHash } = require('../utils/oneTimeLink');
const { canSendEmail, sendEmail, appUrl } = require('../services/mailer');

const { record } = require('../services/audit');

const router = express.Router();

const GONE = 'This link has been used or has run out. Ask for a new one.';

/** Make a reset link. Whoever holds it can set the password once. */
async function createResetLink(userId, minutes) {
  const { token, hash } = newLink();
  await query('DELETE FROM password_resets WHERE expires_at < NOW()');
  await query(
    `INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + $3 * INTERVAL '1 minute')`,
    [hash, userId, minutes]
  );
  return token;
}

async function emailResetLink(email) {
  const found = await query('SELECT id, email FROM users WHERE email = $1 AND NOT COALESCE(is_disabled, FALSE)', [email]);
  if (found.rows.length === 0) return;
  const token = await createResetLink(found.rows[0].id, 60);
  await sendEmail({
    to: found.rows[0].email,
    subject: 'Reset your BookBinder password',
    text: `Open this link to choose a new password. It works once, for the next hour.\n\n${appUrl()}/reset#${token}\n\n`
      + 'If you did not ask for this, ignore this email. Your password has not changed.',
  });
}

/** POST /api/password-reset/request - { email } */
router.post('/request', (req, res) => {
  if (!canSendEmail()) {
    return res.status(503).json({ error: 'This BookBinder cannot send email. Ask the person who runs it for a reset link.' });
  }
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Enter your email.' });

  // Answered before looking, so neither the words nor the wait say who has an account
  res.json({ message: 'If that email has an account, a reset link is on its way.' });
  emailResetLink(email).catch((error) => console.error('Reset email failed:', error.message));
});

/** POST /api/password-reset/look - { token }. Whose password a link is for. */
router.post('/look', async (req, res) => {
  try {
    const found = await query(
      `SELECT u.email FROM password_resets r JOIN users u ON u.id = r.user_id
        WHERE r.token_hash = $1 AND r.expires_at > NOW()`,
      [linkHash(req.body.token)]
    );
    if (found.rows.length === 0) return res.status(404).json({ error: GONE });
    return res.json({ email: found.rows[0].email });
  } catch (error) {
    console.error('Reset Link Error:', error);
    return res.status(500).json({ error: 'Could not open this link.' });
  }
});

/** POST /api/password-reset - { token, password }. Every device is signed out. */
router.post('/', async (req, res) => {
  const { token, password } = req.body;
  if (!isLongEnough(password)) return res.status(400).json({ error: TOO_SHORT });
  try {
    const hash = await bcrypt.hash(password, 10);
    const done = await withTransaction(async (tx) => {
      const spent = await tx(
        'DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > NOW() RETURNING user_id',
        [linkHash(token)]
      );
      if (spent.rows.length === 0) return false;
      const userId = spent.rows[0].user_id;
      await tx('DELETE FROM password_resets WHERE user_id = $1', [userId]);
      const changed = await tx('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2 RETURNING email', [hash, userId]);
      return changed.rows[0]?.email || 'Unknown';
    });
    if (!done) return res.status(404).json({ error: GONE });
    record(done, 'Chose a new password with a reset link');
    return res.json({ message: 'Password changed. Sign in with your new one.' });
  } catch (error) {
    console.error('Password Reset Error:', error);
    return res.status(500).json({ error: 'Could not change your password.' });
  }
});

module.exports = { router, createResetLink };
