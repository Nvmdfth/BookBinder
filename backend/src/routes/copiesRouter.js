/**
 * Whole-library operations on copies: many books at once, and every place in use.
 */
const express = require('express');
const { query, withTransaction } = require('../db/db');
const { toCsv } = require('../utils/csv');
const { joinCopy } = require('../utils/copyDetails');
const { authenticateToken } = require('../middleware/authMiddleware');

const router = express.Router();
router.use(authenticateToken);

const MAX_AT_ONCE = 5000;

/** Thrown inside the transaction to undo it and still answer with a reason. */
class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/*
 * Shelves the caller may write to. A disabled owner's shelves are closed to
 * everyone else, as in shareMiddleware.
 */
const WRITEABLE = `
  SELECT bs.id FROM bookshelves bs
    JOIN users owner ON owner.id = bs.user_id
    LEFT JOIN shelf_shares ss ON ss.bookshelf_id = bs.id AND ss.shared_with_user_id = $1
   WHERE bs.user_id = $1 OR (ss.permission = 'collaborator' AND NOT COALESCE(owner.is_disabled, FALSE))`;

/** Run one change over the copies. Each answers with how many it changed. */
const ACTIONS = {
  place: async (tx, ids, { place }) => {
    const value = typeof place === 'string' ? place.trim() || null : null;
    const res = await tx('UPDATE user_books SET physical_location = $2 WHERE id = ANY($1)', [ids, value]);
    return { changed: res.rowCount };
  },

  read: async (tx, ids, { isRead }) => {
    const res = await tx('UPDATE user_books SET is_read = $2 WHERE id = ANY($1)', [ids, Boolean(isRead)]);
    return { changed: res.rowCount };
  },

  remove: async (tx, ids) => {
    const res = await tx('DELETE FROM user_books WHERE id = ANY($1)', [ids]);
    return { changed: res.rowCount };
  },

  move: async (tx, ids, { bookshelfId }, userId) => {
    const target = Number.parseInt(bookshelfId, 10);
    if (!Number.isInteger(target)) throw new Refused(400, 'Choose a shelf to move them to.');
    const allowed = await tx(`SELECT 1 FROM (${WRITEABLE}) w WHERE w.id = $2`, [userId, target]);
    if (allowed.rows.length === 0) throw new Refused(403, 'You cannot add books to that shelf.');

    // Same lock the scan and typed-in paths take, in a fixed order so two moves cannot deadlock
    await tx(
      `SELECT pg_advisory_xact_lock($2::int, book_id) FROM
         (SELECT DISTINCT book_id FROM user_books WHERE id = ANY($1) ORDER BY book_id) b`,
      [ids, target]
    );
    // A book already on the target stays where it is, as does a second copy in the same move
    const res = await tx(
      `UPDATE user_books SET bookshelf_id = $2
        WHERE id IN (SELECT MIN(id) FROM user_books WHERE id = ANY($1) GROUP BY book_id)
          AND book_id NOT IN (SELECT book_id FROM user_books WHERE bookshelf_id = $2)
        RETURNING id`,
      [ids, target]
    );
    return { changed: res.rowCount, movedIds: res.rows.map((r) => r.id) };
  },
};

/**
 * POST /api/copies/bulk - { action, mappingIds, place | isRead | bookshelfId }
 *
 * All or nothing: one copy the caller cannot edit refuses the whole request.
 */
router.post('/bulk', async (req, res) => {
  const { action, mappingIds } = req.body;
  const run = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : null;
  if (!run) return res.status(400).json({ error: 'Unknown change.' });

  const ids = Array.isArray(mappingIds) ? [...new Set(mappingIds)] : [];
  if (ids.length === 0 || !ids.every((id) => Number.isInteger(id) && id > 0 && id < 2 ** 31)) {
    return res.status(400).json({ error: 'Choose at least one book.' });
  }
  if (ids.length > MAX_AT_ONCE) {
    return res.status(400).json({ error: `Choose up to ${MAX_AT_ONCE.toLocaleString('en')} books at a time.` });
  }

  try {
    const result = await withTransaction(async (tx) => {
      const mine = await tx(
        `SELECT id FROM user_books WHERE id = ANY($2) AND bookshelf_id IN (${WRITEABLE}) FOR UPDATE`,
        [req.user.id, ids]
      );
      if (mine.rows.length !== ids.length) {
        throw new Refused(403, 'Some of those books have moved or are not yours to change. Refresh and try again.');
      }
      return run(tx, ids, req.body, req.user.id);
    });
    return res.json(result);
  } catch (error) {
    if (error instanceof Refused) return res.status(error.status).json({ error: error.message });
    console.error('Bulk Change Error:', error);
    return res.status(500).json({ error: 'Could not change those books. Nothing was saved.' });
  }
});

/** GET /api/copies/places - Every place in use on shelves the caller can edit, busiest first */
router.get('/places', async (req, res) => {
  try {
    const result = await query(
      `SELECT TRIM(physical_location) AS place, COUNT(*)::int AS books
         FROM user_books
        WHERE bookshelf_id IN (${WRITEABLE}) AND TRIM(COALESCE(physical_location, '')) <> ''
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 200`,
      [req.user.id]
    );
    return res.json(result.rows);
  } catch (error) {
    console.error('List Places Error:', error);
    return res.status(500).json({ error: 'Could not load your places.' });
  }
});

const COLUMNS = ['Title', 'Author', 'ISBN', 'Shelf', 'Place', 'Read', 'Notes', 'Publisher', 'Published', 'Pages', 'Added', 'Cover', 'Description'];

/** GET /api/copies/export - Every book on the caller's own shelves, as a spreadsheet */
router.get('/export', async (req, res) => {
  try {
    const result = await query(
      `SELECT b.title, b.author, b.isbn, bs.name AS shelf, ub.physical_location, ub.is_read, ub.notes,
              b.publisher, b.publication_date, b.page_count, ub.created_at, b.cover_image_url, b.description
         FROM user_books ub
         JOIN bookshelves bs ON bs.id = ub.bookshelf_id
         ${joinCopy()}
        WHERE bs.user_id = $1
        ORDER BY bs.name, b.title`,
      [req.user.id]
    );
    const rows = result.rows.map((r) => [
      r.title, r.author,
      // Books without an ISBN are filed under an internal code that means nothing outside
      /^(\d{9}[\dX]|\d{13})$/.test(r.isbn) ? r.isbn : null,
      r.shelf, r.physical_location, r.is_read ? 'Yes' : 'No', r.notes,
      r.publisher === 'Unknown Publisher' ? null : r.publisher,
      r.publication_date, r.page_count, new Date(r.created_at).toISOString().slice(0, 10),
      r.cover_image_url, r.description,
    ]);
    res.type('text/csv; charset=utf-8');
    res.attachment(`bookbinder-${new Date().toISOString().slice(0, 10)}.csv`);
    return res.send(toCsv(COLUMNS, rows));
  } catch (error) {
    console.error('Export Error:', error);
    return res.status(500).json({ error: 'Could not export your books.' });
  }
});

module.exports = router;
