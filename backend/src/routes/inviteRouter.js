/**
 * Invite links: let one person in while sign-up is closed, put a shelf in
 * front of them, or both. Each works once and lasts a week.
 *
 * The code travels in the page address after the #, and here in request bodies,
 * so it never lands in a proxy's log.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { query, withTransaction } = require('../db/db');
const { authenticateToken } = require('../middleware/authMiddleware');
const { isLongEnough, TOO_SHORT } = require('../utils/password');
const { newLink, linkHash } = require('../utils/oneTimeLink');
const { startSession, ensureUserWishlist, publicUser } = require('../utils/session');

const { record } = require('../services/audit');

const router = express.Router();

const GONE = 'This invite has been used, cancelled or has run out. Ask for a new one.';

/** Undoes the transaction and answers with a reason. */
class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fail = (res, error, message) => {
  if (error instanceof Refused) return res.status(error.status).json({ error: error.message });
  if (error.code === '23505') {
    return res.status(409).json({ error: 'That email already has an account. Sign in to use this invite.' });
  }
  console.error(message, error);
  return res.status(500).json({ error: message });
};

/*
 * A usable invite with what it grants. Judged now rather than when it was made:
 * a link from someone since disabled, or who no longer owns the shelf, is dead.
 */
async function findInvite(exec, token, lock = '') {
  const hash = linkHash(token);
  if (!hash) return null;
  const res = await exec(
    `SELECT i.id, i.created_by, i.bookshelf_id, i.permission, maker.email AS invited_by, bs.name AS shelf_name,
            (maker.role = 'admin'
              OR EXISTS (SELECT 1 FROM system_settings
                          WHERE key IN ('allow_member_invites', 'allow_open_registration') AND value = 'true')) AS can_join
       FROM invites i
       JOIN users maker ON maker.id = i.created_by AND NOT COALESCE(maker.is_disabled, FALSE)
       LEFT JOIN bookshelves bs ON bs.id = i.bookshelf_id
      WHERE i.token_hash = $1 AND i.used_at IS NULL AND i.expires_at > NOW()
        AND (i.bookshelf_id IS NULL OR bs.user_id = i.created_by) ${lock}`,
    [hash]
  );
  return res.rows[0] || null;
}

/** Hand over what the invite grants, and spend it. */
async function useInvite(tx, invite, userId) {
  if (invite.bookshelf_id) {
    // Never lowers what they could already do
    await tx(
      `INSERT INTO shelf_shares (bookshelf_id, shared_with_user_id, permission) VALUES ($1, $2, $3)
       ON CONFLICT (bookshelf_id, shared_with_user_id) DO UPDATE SET permission = EXCLUDED.permission
        WHERE EXCLUDED.permission = 'collaborator'`,
      [invite.bookshelf_id, userId, invite.permission]
    );
  }
  await tx('UPDATE invites SET used_at = NOW(), used_by = $2 WHERE id = $1', [invite.id, userId]);
}

/** POST /api/invites/look - What a link offers, before signing in */
router.post('/look', async (req, res) => {
  try {
    const invite = await findInvite(query, req.body.token);
    if (!invite) return res.status(404).json({ error: GONE });
    return res.json({
      invitedBy: invite.invited_by, shelfName: invite.shelf_name, permission: invite.permission, canJoin: invite.can_join,
    });
  } catch (error) {
    return fail(res, error, 'Could not open this invite.');
  }
});

/** POST /api/invites/join - Make an account with a link, signed in straight away */
router.post('/join', async (req, res) => {
  const { token, password } = req.body;
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 255) {
    return res.status(400).json({ error: 'Enter a valid email.' });
  }
  if (!isLongEnough(password)) return res.status(400).json({ error: TOO_SHORT });

  try {
    if (!await findInvite(query, token)) throw new Refused(404, GONE);
    const hash = await bcrypt.hash(password, 10);

    const { user, invite } = await withTransaction(async (tx) => {
      // Locked, so one link used twice at the same moment lets in one person
      const found = await findInvite(tx, token, 'FOR UPDATE OF i');
      if (!found) throw new Refused(404, GONE);
      if (!found.can_join) throw new Refused(403, 'This invite is for people who already have an account.');
      const made = await tx(
        `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'user')
         RETURNING id, email, role, password_hash, avatar_url, theme, palette`,
        [email, hash]
      );
      await useInvite(tx, found, made.rows[0].id);
      return { user: made.rows[0], invite: found };
    });

    await ensureUserWishlist(user.id);
    startSession(req, res, user);
    record(user.email, `Joined with an invite from ${invite.invited_by}`);
    return res.status(201).json({ user: publicUser(user), bookshelfId: invite.bookshelf_id });
  } catch (error) {
    return fail(res, error, 'Could not create your account.');
  }
});

router.use(authenticateToken);

/** POST /api/invites/accept - Add the shelf to the account already signed in */
router.post('/accept', async (req, res) => {
  try {
    const invite = await withTransaction(async (tx) => {
      const found = await findInvite(tx, req.body.token, 'FOR UPDATE OF i');
      if (!found) throw new Refused(404, GONE);
      if (!found.bookshelf_id) throw new Refused(400, 'This invite is for making an account, and you already have one.');
      if (found.created_by === req.user.id) throw new Refused(400, 'This is your own shelf. Send the link to someone else.');
      await useInvite(tx, found, req.user.id);
      return found;
    });
    return res.json({ bookshelfId: invite.bookshelf_id });
  } catch (error) {
    return fail(res, error, 'Could not add that shelf.');
  }
});

/** POST /api/invites - { bookshelfId?, permission? }. The code is shown this once. */
router.post('/', async (req, res) => {
  const { bookshelfId, permission } = req.body;
  try {
    if (bookshelfId === undefined || bookshelfId === null) {
      if (req.user.role !== 'admin') throw new Refused(403, 'Only an admin can invite someone without sharing a shelf.');
    } else {
      if (!['view', 'collaborator'].includes(permission)) throw new Refused(400, 'Choose what they can do.');
      const own = await query('SELECT id FROM bookshelves WHERE id = $1 AND user_id = $2', [Number.parseInt(bookshelfId, 10) || 0, req.user.id]);
      if (own.rows.length === 0) throw new Refused(403, 'Only the owner can share this shelf.');
    }
    const { token, hash } = newLink();
    const made = await query(
      `INSERT INTO invites (token_hash, created_by, bookshelf_id, permission, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days') RETURNING id, bookshelf_id, permission, expires_at`,
      [hash, req.user.id, bookshelfId ?? null, bookshelfId ? permission : null]
    );
    const invite = await findInvite(query, token);
    record(req.user, bookshelfId ? `Made a link to share ${invite?.shelf_name || 'a shelf'}` : 'Made an invite link');
    return res.status(201).json({ ...made.rows[0], token, canJoin: invite?.can_join === true });
  } catch (error) {
    return fail(res, error, 'Could not make a link.');
  }
});

/** GET /api/invites - Links still waiting to be used. Admins see everyone's. */
router.get('/', async (req, res) => {
  try {
    const result = await query(
      `SELECT i.id, i.bookshelf_id, i.permission, i.expires_at, bs.name AS shelf_name, maker.email AS invited_by
         FROM invites i
         JOIN users maker ON maker.id = i.created_by
         LEFT JOIN bookshelves bs ON bs.id = i.bookshelf_id
        WHERE i.used_at IS NULL AND i.expires_at > NOW() AND (i.created_by = $1 OR $2)
        ORDER BY i.created_at DESC`,
      [req.user.id, req.user.role === 'admin']
    );
    return res.json(result.rows);
  } catch (error) {
    return fail(res, error, 'Could not load invites.');
  }
});

/** DELETE /api/invites/:id - Cancel a link that has not been used */
router.delete('/:id', async (req, res) => {
  try {
    const gone = await query(
      'DELETE FROM invites WHERE id = $1 AND used_at IS NULL AND (created_by = $2 OR $3)',
      [Number.parseInt(req.params.id, 10) || 0, req.user.id, req.user.role === 'admin']
    );
    if (gone.rowCount === 0) throw new Refused(404, 'That link has already been used or cancelled.');
    return res.json({ message: 'Link cancelled.' });
  } catch (error) {
    return fail(res, error, 'Could not cancel that link.');
  }
});

module.exports = router;
