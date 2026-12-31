const { query } = require('../db/db');
const { hashToken } = require('../utils/apiToken');
const { matchStep } = require('../utils/totp');

const tidy = (code) => String(code ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const hashRecovery = (code) => hashToken(tidy(code));

/**
 * Check a code from the app, or a recovery code, and use it up. Both happen in
 * one UPDATE, so the same code sent twice at once works for only one of them.
 */
async function spendCode(user, given) {
  const code = tidy(given);
  if (!code || !user.totp_secret) return false;
  if (/^\d{6}$/.test(code)) {
    const step = matchStep(user.totp_secret, code);
    if (step === null) return false;
    const used = await query('UPDATE users SET totp_last_step = $2 WHERE id = $1 AND COALESCE(totp_last_step, 0) < $2', [user.id, step]);
    return used.rowCount === 1;
  }
  const used = await query(
    'UPDATE users SET totp_recovery = totp_recovery - $2::text WHERE id = $1 AND totp_recovery @> to_jsonb($2::text)',
    [user.id, hashRecovery(code)]
  );
  return used.rowCount === 1;
}

const turnOffTwoStep = (userId) =>
  query("UPDATE users SET totp_enabled = FALSE, totp_secret = NULL, totp_recovery = '[]'::jsonb WHERE id = $1", [userId]);

module.exports = { spendCode, turnOffTwoStep, hashRecovery };
