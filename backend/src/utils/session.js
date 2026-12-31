const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../middleware/authMiddleware');
const { sessionCookieOptions } = require('./sessionCookie');
const { query } = require('../db/db');

/** Sign someone in on this device. `user` needs its password_hash. */
function startSession(req, res, user, claims = {}) {
  // The end of the hash ties the session to the password: changing one ends the other
  const token = jwt.sign(
    { userId: user.id, role: user.role, pwdSig: user.password_hash.slice(-10), ...claims },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
  res.cookie('token', token, sessionCookieOptions(req));
}

/** Everyone has a wishlist. Failing to make one must not stop them signing in. */
async function ensureUserWishlist(userId) {
  try {
    const found = await query('SELECT id FROM bookshelves WHERE user_id = $1 AND is_wishlist = TRUE', [userId]);
    if (found.rows.length > 0) return;
    await query(
      `INSERT INTO bookshelves (user_id, name, description, is_wishlist)
       VALUES ($1, 'Wishlist', 'My personal reading wishlist for books I want to read.', TRUE)`,
      [userId]
    );
  } catch (err) {
    console.error('Could not create the wishlist:', err);
  }
}

/** The signed-in person as the app expects to receive them. */
const publicUser = (u) => ({
  id: u.id, email: u.email, role: u.role, avatarUrl: u.avatar_url, theme: u.theme, palette: u.palette,
});

module.exports = { startSession, ensureUserWishlist, publicUser };
