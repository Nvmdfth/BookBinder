const express = require('express');
const bcrypt = require('bcryptjs');
const { isLongEnough, TOO_SHORT } = require('../utils/password');
const { query } = require('../db/db');
const { authenticateToken } = require('../middleware/authMiddleware');
const { sessionCookieAttributes } = require('../utils/sessionCookie');
const { startSession, ensureUserWishlist, publicUser } = require('../utils/session');
const { spendCode } = require('../services/twoStep');
const { record } = require('../services/audit');
const { backupStatus } = require('../services/backupStore');
const { canSendEmail } = require('../services/mailer');

const router = express.Router();

const REGISTRATION_DISABLED_MESSAGE =
  'Public registration is currently disabled on this instance. Please contact your system administrator for access.';

/**
 * Resolve the allow_open_registration switch state (Req 4.4.1)
 */
async function isOpenRegistrationEnabled() {
  const settingsRes = await query(
    "SELECT value FROM system_settings WHERE key = 'allow_open_registration'"
  );
  return settingsRes.rows.length > 0 && settingsRes.rows[0].value === 'true';
}

/**
 * GET /api/auth/registration-status - Public switch probe (Req 4.4.2)
 *
 * Unauthenticated by design: the registration view needs to know whether to render
 * its inputs or the locked fallback message before any credentials exist.
 */
router.get('/registration-status', async (req, res) => {
  try {
    const open = await isOpenRegistrationEnabled();
    return res.json({
      allowOpenRegistration: open,
      message: open ? null : REGISTRATION_DISABLED_MESSAGE,
      canEmailReset: canSendEmail(),
    });
  } catch (error) {
    console.error('Registration Status Route Error:', error);
    // Fail closed: on error the UI shows the locked fallback rather than a form
    // that would be rejected by the API guard anyway.
    return res.status(500).json({
      allowOpenRegistration: false,
      error: 'Internal server error resolving registration availability.',
    });
  }
});

/**
 * POST /api/auth/register - User Registration
 */
router.post('/register', async (req, res) => {
  const { email, password } = req.body;

  try {
    // 1. Enforce admin switch check (allow_open_registration) BEFORE payload
    // validation, so a disabled instance answers 403 regardless of body shape (Req 4.4.4)
    if (!await isOpenRegistrationEnabled()) {
      return res.status(403).json({ error: REGISTRATION_DISABLED_MESSAGE });
    }

    if (!email || !isLongEnough(password)) {
      return res.status(400).json({ error: `Enter a valid email. ${TOO_SHORT}` });
    }

    // 2. Check if user already exists
    const checkUser = await query('SELECT id FROM users WHERE email = $1', [email.trim().toLowerCase()]);
    if (checkUser.rows.length > 0) {
      return res.status(409).json({ error: 'An account with this email address already exists.' });
    }

    // 3. Hash password and save new user record
    const salt = await bcrypt.genSalt(10);
    const passHash = await bcrypt.hash(password, salt);

    const newUser = await query(
      `INSERT INTO users (email, password_hash, role) 
       VALUES ($1, $2, 'user') 
       RETURNING id, email, role, avatar_url, theme, palette`,
      [email.trim().toLowerCase(), passHash]
    );

    // Seed the default wishlist shelf immediately on registration!
    await ensureUserWishlist(newUser.rows[0].id);

    return res.status(201).json({
      message: 'Account registered successfully.',
      user: newUser.rows[0]
    });

  } catch (error) {
    console.error('Registration Route Error:', error);
    return res.status(500).json({ error: 'Internal server error processing registration.' });
  }
});

/**
 * POST /api/auth/login - User Authentication Login
 */
router.post('/login', async (req, res) => {
  const { email, password, code } = req.body;

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'Email and password fields are required.' });
  }

  try {
    // 1. Fetch user records
    const userRes = await query(
      'SELECT id, email, password_hash, role, avatar_url, is_disabled, theme, palette, totp_enabled, totp_secret FROM users WHERE email = $1',
      [email.trim().toLowerCase()]
    );

    if (userRes.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password credentials.' });
    }

    const user = userRes.rows[0];

    // Check if account is disabled (Req 38)
    if (user.is_disabled) {
      return res.status(403).json({ error: 'Your account has been disabled by a system administrator. Please contact support.' });
    }

    // 2. Verify Hashed Password
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      record(user.email, 'Tried to sign in with the wrong password');
      return res.status(401).json({ error: 'Invalid email or password credentials.' });
    }

    // The password was right but is not enough. Nothing is signed in until a code is.
    if (user.totp_enabled) {
      if (!code) return res.json({ needsCode: true });
      if (!await spendCode(user, code)) {
        record(user.email, 'Tried to sign in with the wrong two-step code');
        return res.status(401).json({ error: 'That code did not work. Wait for a new one and try again.' });
      }
    }

    startSession(req, res, user);
    record(user.email, 'Signed in');

    // Seed the default wishlist shelf if missing on login!
    await ensureUserWishlist(user.id);

    return res.json({
      message: 'Login successful.',
      user: publicUser(user),
    });

  } catch (error) {
    console.error('Login Route Error:', error);
    return res.status(500).json({ error: 'Internal server error processing login.' });
  }
});

/**
 * POST /api/auth/logout - End Session
 */
router.post('/logout', (req, res) => {
  // Attributes must match those used when the cookie was issued, otherwise
  // browsers keep the original cookie and the session survives logout.
  res.clearCookie('token', sessionCookieAttributes(req));
  return res.json({ message: 'Session closed successfully.' });
});

/**
 * GET /api/auth/me - Verify Current Session
 */
router.get('/me', authenticateToken, async (req, res) => {
  try {
    // Seed the default wishlist shelf if missing on me check!
    await ensureUserWishlist(req.user.id);

    // Return complete profile mapping
    const userRes = await query(
      'SELECT id, email, role, avatar_url, theme, palette FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User profiles could not be resolved.' });
    }

    const user = userRes.rows[0];
    // Told to admins wherever they are in the app: nobody visits a settings page to check
    const backups = user.role === 'admin' ? await backupStatus().catch(() => null) : null;
    return res.json({
      id: user.id,
      backupWarning: backups?.warning || null,
      email: user.email,
      role: user.role,
      avatarUrl: user.avatar_url,
      theme: user.theme,
      palette: user.palette,
      isImpersonating: !!req.user.impersonator,
      impersonator: req.user.impersonator || null,
    });
  } catch (error) {
    console.error('Verify Me Error:', error);
    return res.status(500).json({ error: 'Internal server error resolving user details.' });
  }
});

/**
 * POST /api/auth/impersonate/:userId - Admin Impersonate User
 */
router.post('/impersonate/:userId', authenticateToken, async (req, res) => {
  try {
    const adminId = req.user.impersonator ? req.user.impersonator.id : req.user.id;
    const adminRole = req.user.impersonator ? req.user.impersonator.role : req.user.role;

    if (adminRole !== 'admin') {
      return res.status(403).json({ error: 'Forbidden. Administrative privileges required to impersonate.' });
    }

    const targetUserId = parseInt(req.params.userId, 10);
    if (isNaN(targetUserId)) {
      return res.status(400).json({ error: 'Invalid target user ID.' });
    }

    if (targetUserId === adminId) {
      return res.status(400).json({ error: 'Cannot impersonate your own account.' });
    }

    const targetRes = await query(
      'SELECT id, email, role, password_hash, is_disabled, avatar_url, theme, palette FROM users WHERE id = $1',
      [targetUserId]
    );

    if (targetRes.rows.length === 0) {
      return res.status(404).json({ error: 'Target user not found.' });
    }

    const targetUser = targetRes.rows[0];
    if (targetUser.is_disabled) {
      return res.status(400).json({ error: 'Cannot impersonate a disabled user account.' });
    }

    startSession(req, res, targetUser, { impersonatorId: adminId });
    record((req.user.impersonator || req.user).email, `Started using BookBinder as ${targetUser.email}`);

    await ensureUserWishlist(targetUser.id);

    return res.json({
      message: `Impersonating ${targetUser.email}.`,
      user: {
        id: targetUser.id,
        email: targetUser.email,
        role: targetUser.role,
        avatarUrl: targetUser.avatar_url,
        theme: targetUser.theme,
        palette: targetUser.palette,
        isImpersonating: true,
        impersonator: req.user.impersonator || { id: req.user.id, email: req.user.email, role: req.user.role },
      },
    });
  } catch (error) {
    console.error('Impersonate Error:', error);
    return res.status(500).json({ error: 'Internal server error processing impersonation.' });
  }
});

/**
 * POST /api/auth/unimpersonate - End Impersonation Session
 */
router.post('/unimpersonate', authenticateToken, async (req, res) => {
  try {
    if (!req.user.impersonator) {
      return res.status(400).json({ error: 'Not currently in an impersonation session.' });
    }

    const adminId = req.user.impersonator.id;
    const adminRes = await query(
      'SELECT id, email, role, password_hash, is_disabled, avatar_url, theme, palette FROM users WHERE id = $1',
      [adminId]
    );

    if (adminRes.rows.length === 0 || adminRes.rows[0].is_disabled) {
      res.clearCookie('token');
      return res.status(401).json({ error: 'Original administrator account is no longer valid.' });
    }

    const adminUser = adminRes.rows[0];
    startSession(req, res, adminUser);
    record(adminUser.email, `Stopped using BookBinder as ${req.user.email}`);

    return res.json({
      message: 'Returned to main profile.',
      user: {
        id: adminUser.id,
        email: adminUser.email,
        role: adminUser.role,
        avatarUrl: adminUser.avatar_url,
        theme: adminUser.theme,
        palette: adminUser.palette,
        isImpersonating: false,
        impersonator: null,
      },
    });
  } catch (error) {
    console.error('Unimpersonate Error:', error);
    return res.status(500).json({ error: 'Internal server error ending impersonation.' });
  }
});

module.exports = router;
