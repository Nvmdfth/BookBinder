/** Six-digit codes from an authenticator app (RFC 6238: SHA-1, 30 seconds). */
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30 * 1000;

function toBase32(bytes) {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g).map((five) => ALPHABET[parseInt(five.padEnd(5, '0'), 2)]).join('');
}

function fromBase32(text) {
  let bits = '';
  for (const c of text) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) || []).map((byte) => parseInt(byte, 2)));
}

function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, '0');
}

const newSecret = () => toBase32(crypto.randomBytes(20));

/**
 * The time step a code belongs to, or null if it is wrong. One step either side
 * is allowed for clocks that disagree. The caller refuses a step already used,
 * so a code read over someone's shoulder cannot be used again.
 */
function matchStep(secret, code, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / STEP_MS);
  return [current, current - 1, current + 1].find((step) => codeAt(secret, step) === code) ?? null;
}

/** What an authenticator app reads from the QR code. */
const setupUri = (secret, email) =>
  `otpauth://totp/${encodeURIComponent(`BookBinder:${email}`)}?secret=${secret}&issuer=BookBinder`;

/** Written down for when the phone is lost: 50 random bits each, shown as xxxxx-xxxxx. */
const newRecoveryCodes = (n = 8) =>
  Array.from({ length: n }, () => toBase32(crypto.randomBytes(7)).slice(0, 10).toLowerCase().replace(/^(.{5})/, '$1-'));

module.exports = { newSecret, matchStep, codeAt, setupUri, newRecoveryCodes, STEP_MS };
