/** Setting up two-step sign-in on your own account. */
const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db/db');
const { authenticateToken } = require('../middleware/authMiddleware');
const { newSecret, setupUri, newRecoveryCodes } = require('../utils/totp');
const { spendCode, turnOffTwoStep, hashRecovery } = require('../services/twoStep');
const { record } = require('../services/audit');

const router = express.Router();
router.use(authenticateToken);

// An admin using someone's account must not be able to lock them out of it
router.use((req, res, next) => (req.user.impersonator && req.method !== 'GET'
  ? res.status(403).json({ error: 'Only they can change this. Switch back to your own account first.' })
  : next()));

const load = async (id) =>
  (await query('SELECT id, email, password_hash, totp_secret, totp_enabled, totp_last_step, totp_recovery FROM users WHERE id = $1', [id])).rows[0];

const guard = (work) => async (req, res) => {
  try {
    return await work(req, res, await load(req.user.id));
  } catch (error) {
    console.error('Two-step Error:', error);
    return res.status(500).json({ error: 'Something went wrong. Nothing was changed.' });
  }
};

router.get('/', guard(async (req, res, user) =>
  res.json({ on: Boolean(user.totp_enabled), recoveryLeft: (user.totp_recovery || []).length })));

/** POST /start - A new secret to add to an app. Nothing changes until it is confirmed. */
router.post('/start', guard(async (req, res, user) => {
  if (user.totp_enabled) return res.status(400).json({ error: 'Two-step sign-in is already on.' });
  const secret = newSecret();
  await query('UPDATE users SET totp_secret = $2, totp_last_step = 0 WHERE id = $1 AND NOT COALESCE(totp_enabled, FALSE)', [user.id, secret]);
  return res.json({ secret, uri: setupUri(secret, user.email) });
}));

/** POST /confirm - { code }. Proves the app works, then turns it on. */
router.post('/confirm', guard(async (req, res, user) => {
  if (user.totp_enabled) return res.status(400).json({ error: 'Two-step sign-in is already on.' });
  if (!/^\d{6}$/.test(String(req.body.code || '').replace(/\s/g, '')) || !await spendCode(user, req.body.code)) {
    return res.status(400).json({ error: 'That code did not match. Check your phone\'s clock is set automatically, then try the next code.' });
  }
  const codes = newRecoveryCodes();
  await query('UPDATE users SET totp_enabled = TRUE, totp_recovery = $2 WHERE id = $1', [user.id, JSON.stringify(codes.map(hashRecovery))]);
  record(req.user, 'Turned on two-step sign-in');
  return res.json({ recoveryCodes: codes });
}));

/** POST /off - { password } */
router.post('/off', guard(async (req, res, user) => {
  if (!await bcrypt.compare(String(req.body.password || ''), user.password_hash)) {
    return res.status(400).json({ error: 'That is not your password.' });
  }
  await turnOffTwoStep(user.id);
  record(req.user, 'Turned off two-step sign-in');
  return res.json({ on: false });
}));

module.exports = router;
