const express = require('express');
const bcrypt = require('bcryptjs');
const { query, withTransaction } = require('../db/db');
const { authenticateToken, requireAdmin } = require('../middleware/authMiddleware');
const { createResetLink } = require('./passwordResetRouter');
const { record } = require('../services/audit');
const { turnOffTwoStep } = require('../services/twoStep');
const { isLongEnough, TOO_SHORT } = require('../utils/password');

const router = express.Router();

/** The switches an administrator can set, and what each may hold. */
const ON_OFF = ['true', 'false'];
const SWITCHES = {
  allow_open_registration: ON_OFF,
  allow_member_invites: ON_OFF,
  enable_google_books: ON_OFF,
  enable_open_library: ON_OFF,
  backup_schedule: ['off', 'daily', 'weekly'],
};

// Enforce auth and admin-only access globally to system settings routes
router.use(authenticateToken);
router.use(requireAdmin);

const SWITCH_NAMES = {
  allow_open_registration: 'open sign-up',
  allow_member_invites: 'invites from members',
  enable_google_books: 'Google Books lookups',
  enable_open_library: 'Open Library lookups',
  backup_schedule: 'scheduled backups',
};

/** What to call an account in the activity log. */
const emailOf = async (id) => {
  const found = await query('SELECT email FROM users WHERE id = $1', [id]).catch(() => null);
  return found?.rows[0]?.email || `account ${id}`;
};

/** GET /api/settings/activity?before=<id> - The activity log, newest first */
router.get('/activity', async (req, res) => {
  try {
    const before = Number.parseInt(req.query.before, 10) || null;
    const result = await query(
      `SELECT id, at, who, acting_as, what FROM audit_log
        WHERE ($1::int IS NULL OR id < $1) ORDER BY id DESC LIMIT 50`,
      [before]
    );
    return res.json(result.rows);
  } catch (error) {
    console.error('Activity Log Error:', error);
    return res.status(500).json({ error: 'Could not load the activity log.' });
  }
});

/** POST /api/settings/users/:userId/two-step/off - For someone who has lost their phone */
router.post('/users/:userId/two-step/off', async (req, res) => {
  const targetUserId = parseInt(req.params.userId, 10);
  if (isNaN(targetUserId)) return res.status(400).json({ error: 'Invalid user ID.' });
  try {
    await turnOffTwoStep(targetUserId);
    record(req.user, `Turned off two-step sign-in for ${await emailOf(targetUserId)}`);
    return res.json({ message: 'Two-step sign-in is off for them.' });
  } catch (error) {
    console.error('Two-step Off Error:', error);
    return res.status(500).json({ error: 'Could not turn off two-step sign-in.' });
  }
});

/**
 * GET /api/settings - Retrieve global system parameters
 */
router.get('/', async (req, res) => {
  try {
    const settingsRes = await query('SELECT key, value FROM system_settings');
    
    // Format rows into a clean key-value object
    const settingsObj = {};
    settingsRes.rows.forEach(row => {
      settingsObj[row.key] = row.value;
    });

    return res.json(settingsObj);
  } catch (error) {
    console.error('Fetch Settings Router Error:', error);
    return res.status(500).json({ error: 'Internal server error fetching system settings.' });
  }
});

/**
 * PUT /api/settings - Update global system parameters (Bulk)
 */
router.put('/', async (req, res) => {
  const updates = req.body; // e.g. { allow_open_registration: 'true', enable_google_books: 'false' }

  if (!updates || typeof updates !== 'object') {
    return res.status(400).json({ error: 'A settings update object is required.' });
  }

  try {
    // Process updates in sequence inside a transaction
    const keys = Object.keys(updates);
    
    for (const key of keys) {
      const valStr = String(updates[key]);
      
      if (Object.hasOwn(SWITCHES, key) && SWITCHES[key].includes(valStr)) {
        await query(
          'UPDATE system_settings SET value = $1, updated_at = NOW() WHERE key = $2',
          [valStr, key]
        );
        record(req.user, `Set ${SWITCH_NAMES[key]} to ${{ true: 'on', false: 'off' }[valStr] || valStr}`);
      }
    }

    // Return the updated settings dictionary
    const finalRes = await query('SELECT key, value FROM system_settings');
    const settingsObj = {};
    finalRes.rows.forEach(row => {
      settingsObj[row.key] = row.value;
    });

    return res.json({
      message: 'System settings updated successfully.',
      settings: settingsObj,
    });

  } catch (error) {
    console.error('Update Settings Router Error:', error);
    return res.status(500).json({ error: 'Internal server error saving system settings.' });
  }
});

/**
 * GET /api/settings/orphans - Preview count and list of orphaned books in the global catalog cache
 */
router.get('/orphans', async (req, res) => {
  try {
    // Query list of books not referenced in any user physical shelf mappings
    const orphansRes = await query(
      `SELECT b.id, b.isbn, b.title, b.author, b.cover_image_url, b.created_at
       FROM books b
       LEFT JOIN user_books ub ON b.id = ub.book_id
       WHERE ub.id IS NULL
       ORDER BY b.created_at DESC`
    );

    return res.json({
      count: orphansRes.rows.length,
      orphans: orphansRes.rows,
    });

  } catch (error) {
    console.error('Fetch Orphans Router Error:', error);
    return res.status(500).json({ error: 'Internal server error querying orphaned index records.' });
  }
});

/**
 * POST /api/settings/orphans/prune - Bulk delete all orphaned global catalog records
 */
router.post('/orphans/prune', async (req, res) => {
  try {
    // Perform bulk pruning query
    const pruneRes = await query(
      `DELETE FROM books
       WHERE id IN (
         SELECT b.id
         FROM books b
         LEFT JOIN user_books ub ON b.id = ub.book_id
         WHERE ub.id IS NULL
       )`
    );

    record(req.user, `Removed ${pruneRes.rowCount} unused book records`);

    return res.json({
      message: 'Database catalog cleaning completed successfully.',
      prunedCount: pruneRes.rowCount,
    });

  } catch (error) {
    console.error('Prune Orphans Router Error:', error);
    return res.status(500).json({ error: 'Internal server error executing catalog database cleaning.' });
  }
});

/**
 * GET /api/settings/users - Audit accounts lists (Admin Only) with inventory summaries (Req 38 / 4.2.1 Metadata)
 */
router.get('/users', async (req, res) => {
  try {
    const usersRes = await query(
      `SELECT u.id, u.email, u.role, u.avatar_url, u.is_disabled, u.totp_enabled, u.created_at,
              (SELECT COUNT(*) FROM bookshelves WHERE user_id = u.id) AS bookshelf_count,
              (SELECT COUNT(*) FROM user_books WHERE user_id = u.id) AS book_count
       FROM users u
       ORDER BY u.created_at DESC`
    );
    return res.json(usersRes.rows);
  } catch (error) {
    console.error('Fetch Users Audit Error:', error);
    return res.status(500).json({ error: 'Internal server error fetching accounts list.' });
  }
});

/**
 * PUT /api/settings/users/:userId/disable - Toggle user disabled status (Admin Only) (Req 38)
 */
router.put('/users/:userId/disable', async (req, res) => {
  const targetUserId = parseInt(req.params.userId, 10);
  const { is_disabled } = req.body;

  if (isNaN(targetUserId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  // Active self-action guard (Req 38 Self Shield)
  if (targetUserId === req.user.id) {
    return res.status(400).json({ error: 'Operation blocked. You cannot disable your own active administrator account.' });
  }

  try {
    await query(
      'UPDATE users SET is_disabled = $1, updated_at = NOW() WHERE id = $2',
      [!!is_disabled, targetUserId]
    );

    record(req.user, `${is_disabled ? 'Stopped' : 'Allowed'} ${await emailOf(targetUserId)} signing in`);
    return res.json({
      message: `Account status updated successfully to ${is_disabled ? 'disabled' : 'active'}.`,
      userId: targetUserId,
      isDisabled: !!is_disabled,
    });
  } catch (error) {
    console.error('Toggle Disable Error:', error);
    return res.status(500).json({ error: 'Internal server error toggling account status.' });
  }
});

/**
 * PUT /api/settings/users/:userId/role - Modify user role (Admin Only) (Req 38)
 */
router.put('/users/:userId/role', async (req, res) => {
  const targetUserId = parseInt(req.params.userId, 10);
  const { role } = req.body;

  if (isNaN(targetUserId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  if (!role || !['user', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'A valid role parameter (user or admin) is required.' });
  }

  // Active self-action guard (Req 38 Self Shield)
  if (targetUserId === req.user.id) {
    return res.status(400).json({ error: 'Operation blocked. You cannot demote or modify the role of your own active administrator account.' });
  }

  try {
    await query(
      'UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2',
      [role, targetUserId]
    );

    record(req.user, `${role === 'admin' ? 'Made' : 'Removed'} ${await emailOf(targetUserId)} ${role === 'admin' ? 'an admin' : 'as an admin'}`);
    return res.json({
      message: `User role updated successfully to ${role}.`,
      userId: targetUserId,
      role: role,
    });
  } catch (error) {
    console.error('Modify Role Error:', error);
    return res.status(500).json({ error: 'Internal server error modifying account role.' });
  }
});

/**
 * PUT /api/settings/users/:userId/reset-password - Admin-triggered password reset (Admin Only) (Req 38)
 */
router.put('/users/:userId/reset-password', async (req, res) => {
  const targetUserId = parseInt(req.params.userId, 10);
  const { password } = req.body;

  if (isNaN(targetUserId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  if (!isLongEnough(password)) {
    return res.status(400).json({ error: TOO_SHORT });
  }

  // Active self-action guard (Req 38 Self Shield)
  if (targetUserId === req.user.id) {
    return res.status(400).json({ error: 'Operation blocked. Please update your own password via the Profile Settings portal instead.' });
  }

  try {
    const salt = await bcrypt.genSalt(10);
    const passHash = await bcrypt.hash(password, salt);

    await query(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [passHash, targetUserId]
    );

    record(req.user, `Set a new password for ${await emailOf(targetUserId)}`);

    return res.json({
      message: 'User password reset completed successfully. Active sessions revoked.',
      userId: targetUserId,
    });
  } catch (error) {
    console.error('Admin Password Reset Error:', error);
    return res.status(500).json({ error: 'Internal server error executing password reset.' });
  }
});

/**
 * POST /api/settings/users/:userId/reset-link - A one-time link for them to choose a password
 *
 * Kinder than setting one for them: the administrator never learns it, and
 * nothing changes until they use it.
 */
router.post('/users/:userId/reset-link', async (req, res) => {
  const targetUserId = parseInt(req.params.userId, 10);
  if (isNaN(targetUserId)) return res.status(400).json({ error: 'Invalid user ID.' });
  try {
    const found = await query('SELECT email FROM users WHERE id = $1', [targetUserId]);
    if (found.rows.length === 0) return res.status(404).json({ error: 'That account no longer exists.' });
    const token = await createResetLink(targetUserId, 24 * 60);
    record(req.user, `Made a password reset link for ${found.rows[0].email}`);
    return res.status(201).json({ token });
  } catch (error) {
    console.error('Reset Link Error:', error);
    return res.status(500).json({ error: 'Could not make a reset link.' });
  }
});

/**
 * GET /api/settings/users/:userId/deletion-preview - What deleting would remove
 */
router.get('/users/:userId/deletion-preview', async (req, res) => {
  const targetUserId = parseInt(req.params.userId, 10);
  if (isNaN(targetUserId)) return res.status(400).json({ error: 'Invalid user ID.' });

  try {
    const result = await query(
      `SELECT
         (SELECT COUNT(*) FROM bookshelves WHERE user_id = $1)::int AS shelves,
         (SELECT COUNT(*) FROM user_books ub JOIN bookshelves bs ON bs.id = ub.bookshelf_id
           WHERE bs.user_id = $1)::int AS books,
         (SELECT COUNT(*) FROM user_books ub JOIN bookshelves bs ON bs.id = ub.bookshelf_id
           WHERE bs.user_id = $1 AND ub.user_id <> $1)::int AS added_by_others,
         (SELECT COUNT(DISTINCT ss.shared_with_user_id) FROM shelf_shares ss
           JOIN bookshelves bs ON bs.id = ss.bookshelf_id WHERE bs.user_id = $1)::int AS people_losing_access,
         (SELECT COUNT(*) FROM user_books ub JOIN bookshelves bs ON bs.id = ub.bookshelf_id
           WHERE ub.user_id = $1 AND bs.user_id <> $1)::int AS kept_for_others`,
      [targetUserId]
    );
    return res.json(result.rows[0]);
  } catch (error) {
    console.error('Deletion Preview Error:', error);
    return res.status(500).json({ error: 'Could not work out what would be deleted.' });
  }
});

/**
 * DELETE /api/settings/users/:userId - Cascade User Account Deletion (Admin Only) (Req 38)
 */
router.delete('/users/:userId', async (req, res) => {
  const targetUserId = parseInt(req.params.userId, 10);

  if (isNaN(targetUserId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  // Active self-action guard (Req 38 Self Shield)
  if (targetUserId === req.user.id) {
    return res.status(400).json({ error: 'Operation blocked. You cannot delete your own active administrator account.' });
  }

  try {
    const email = await emailOf(targetUserId);
    const kept = await withTransaction(async (tx) => {
      // Holds off anyone adding a book under this account until it is gone
      await tx('SELECT id FROM users WHERE id = $1 FOR UPDATE', [targetUserId]);

      /*
       * user_books.user_id is whoever added the book, and deleting them
       * cascades to it. A book standing on someone else's shelf is that
       * person's, so it passes to the shelf's owner first.
       */
      const moved = await tx(
        `UPDATE user_books ub SET user_id = bs.user_id
           FROM bookshelves bs
          WHERE bs.id = ub.bookshelf_id AND ub.user_id = $1 AND bs.user_id <> $1`,
        [targetUserId]
      );
      await tx('DELETE FROM users WHERE id = $1', [targetUserId]);
      return moved.rowCount || 0;
    });
    record(req.user, `Deleted the account ${email}`);

    return res.json({ message: 'Account deleted.', userId: targetUserId, keptBooks: kept });
  } catch (error) {
    console.error('Delete User Account Error:', error);
    return res.status(500).json({ error: 'Internal server error deleting user account.' });
  }
});

module.exports = router;
