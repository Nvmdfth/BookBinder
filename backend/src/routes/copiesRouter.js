/**
 * Whole-library operations on copies: many books at once, and every place in use.
 */
const express = require('express');
const { query, withTransaction } = require('../db/db');
const { toCsv } = require('../utils/csv');
const { joinCopy } = require('../utils/copyDetails');
const { readDay, isFuture } = require('../utils/dates');
const { WRITEABLE } = require('../utils/writeable');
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

/** What a copy says about its reader, as sent to the browser. */
const READING = 'id AS mapping_id, is_read, reading_status, started_on::text, finished_on::text, rating';
const STATUSES = ['none', 'want', 'reading', 'read'];

/**
 * Move copies to a reading status on the reader's `day`. Only a book marked as
 * being read gets a finish date by itself: ticking off a whole bookcase is not
 * finishing it today. Reading something again keeps the last finish date.
 */
const setStatus = (tx, ids, status, day) =>
  tx(
    `UPDATE user_books SET
        is_read = ($2::text = 'read'),
        reading_status = CASE WHEN $2::text IN ('want', 'reading') THEN $2::text END,
        started_on = CASE $2::text
          WHEN 'reading' THEN CASE WHEN is_read THEN $3::date ELSE COALESCE(started_on, $3::date) END
          WHEN 'read' THEN started_on END,
        finished_on = CASE $2::text
          WHEN 'reading' THEN finished_on
          WHEN 'read' THEN CASE WHEN reading_status = 'reading' THEN COALESCE($3::date, finished_on) ELSE finished_on END END
      WHERE id = ANY($1)`,
    [ids, status, day]
  );

/** Run one change over the copies. Each answers with how many it changed. */
const ACTIONS = {
  place: async (tx, ids, { place }) => {
    const value = typeof place === 'string' ? place.trim() || null : null;
    const res = await tx('UPDATE user_books SET physical_location = $2 WHERE id = ANY($1)', [ids, value]);
    return { changed: res.rowCount };
  },

  read: async (tx, ids, { isRead, today }) => {
    const res = await setStatus(tx, ids, isRead ? 'read' : 'none', readDay(today) || null);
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

/**
 * PUT /api/copies/:id/reading - Any of { status, startedOn, finishedOn, rating },
 * with `today` as the reader's date.
 */
router.put('/:id/reading', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const { status, rating } = req.body;
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Unknown book.' });
  if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown reading status.' });
  if (rating !== undefined && rating !== null && ![1, 2, 3, 4, 5].includes(rating)) {
    return res.status(400).json({ error: 'Give it one to five stars.' });
  }
  const days = {};
  for (const [key, column] of [['startedOn', 'started_on'], ['finishedOn', 'finished_on']]) {
    if (req.body[key] === undefined) continue;
    days[column] = readDay(req.body[key]);
    if (days[column] === undefined) return res.status(400).json({ error: 'Check the date.' });
    if (isFuture(days[column])) return res.status(400).json({ error: 'That date has not happened yet.' });
  }

  try {
    const result = await withTransaction(async (tx) => {
      const mine = await tx(`SELECT id FROM user_books WHERE id = $2 AND bookshelf_id IN (${WRITEABLE}) FOR UPDATE`, [req.user.id, id]);
      if (mine.rows.length === 0) throw new Refused(403, 'That book has moved or is not yours to change.');
      if (status !== undefined) await setStatus(tx, [id], status, readDay(req.body.today) || null);

      const changes = { ...days, ...(rating !== undefined && { rating }) };
      const columns = Object.keys(changes);
      const saved = columns.length > 0
        ? await tx(
          `UPDATE user_books SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING ${READING}`,
          [id, ...Object.values(changes)]
        )
        : await tx(`SELECT ${READING} FROM user_books WHERE id = $1`, [id]);
      const row = saved.rows[0];
      if (columns.length > 0 && row.is_read && row.started_on && row.finished_on && row.finished_on < row.started_on) {
        throw new Refused(400, 'It cannot be finished before it was started.');
      }
      return row;
    });
    return res.json(result);
  } catch (error) {
    if (error instanceof Refused) return res.status(error.status).json({ error: error.message });
    console.error('Reading Status Error:', error);
    return res.status(500).json({ error: 'Could not save that. Please try again.' });
  }
});

/** GET /api/copies/current - What the caller is reading, and every book out on loan, soonest due first */
router.get('/current', async (req, res) => {
  try {
    const BOOK = 'ub.id AS mapping_id, ub.bookshelf_id, b.isbn, b.title, b.author, b.cover_image_url';
    const [reading, loans] = await Promise.all([
      query(
        `SELECT ${BOOK}, ub.started_on::text FROM user_books ub
           JOIN bookshelves bs ON bs.id = ub.bookshelf_id
           ${joinCopy()}
          WHERE bs.user_id = $1 AND ub.reading_status = 'reading'
          ORDER BY ub.started_on DESC NULLS LAST, ub.id DESC LIMIT 50`,
        [req.user.id]
      ),
      query(
        `SELECT ${BOOK}, l.id AS loan_id, l.borrower, l.lent_on::text, l.due_on::text
           FROM loans l
           JOIN user_books ub ON ub.id = l.user_book_id
           ${joinCopy()}
          WHERE l.returned_on IS NULL AND ub.bookshelf_id IN (${WRITEABLE})
          ORDER BY l.due_on NULLS LAST, l.lent_on, l.id LIMIT 500`,
        [req.user.id]
      ),
    ]);
    return res.json({ reading: reading.rows, loans: loans.rows });
  } catch (error) {
    console.error('Current Books Error:', error);
    return res.status(500).json({ error: 'Could not load what you are reading.' });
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

const COLUMNS = ['Title', 'Author', 'ISBN', 'Shelf', 'Place', 'Read', 'Notes', 'Publisher', 'Published', 'Pages', 'Series', 'Number', 'Genre', 'Started', 'Finished', 'Rating', 'Lent to', 'Added', 'Cover', 'Description'];

/** GET /api/copies/export - Every book on the caller's own shelves, as a spreadsheet */
router.get('/export', async (req, res) => {
  try {
    const result = await query(
      `SELECT b.title, b.author, b.isbn, bs.name AS shelf, ub.physical_location, ub.is_read, ub.notes,
              b.publisher, b.publication_date, b.page_count, ub.created_at, b.cover_image_url, b.description,
              b.series, b.series_number, b.genre, ub.started_on::text, ub.finished_on::text, ub.rating, l.borrower
         FROM user_books ub
         LEFT JOIN loans l ON l.user_book_id = ub.id AND l.returned_on IS NULL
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
      r.publication_date, r.page_count,
      r.series, r.series_number, r.genre, r.started_on, r.finished_on, r.rating, r.borrower,
      new Date(r.created_at).toISOString().slice(0, 10),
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
