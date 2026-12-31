const crypto = require('crypto');
const { hashToken } = require('./apiToken');

/** A code for a link: 192 random bits, so it cannot be guessed. Only the hash is stored. */
function newLink() {
  const token = crypto.randomBytes(24).toString('base64url');
  return { token, hash: hashToken(token) };
}

/** The stored form of a code someone presented, or null when it is not one. */
const linkHash = (token) => (typeof token === 'string' && /^[\w-]{20,64}$/.test(token) ? hashToken(token) : null);

module.exports = { newLink, linkHash };
