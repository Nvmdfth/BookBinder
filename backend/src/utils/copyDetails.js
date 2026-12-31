/**
 * One person's corrections to a book, kept on their copy.
 *
 * `books` is shared by everyone, so a change there shows up on other people's
 * shelves. Corrections live in user_books.edits instead: a JSON object holding
 * only the columns that differ, laid over the shared row whenever it is read.
 */
const { cleanDescription } = require('./bookDescription');
const { normalizeCoverUrl } = require('./coverUrl');

/*
 * Lengths match the columns in init.sql. They are enforced on the way in
 * because Postgres would otherwise refuse the oversized value on every read,
 * which takes down the whole shelf rather than one save.
 */
const text = (max) => (value) => {
  const trimmed = String(value ?? '').replace(/\0/g, '').trim();
  return trimmed ? trimmed.slice(0, max) : null;
};

const pages = (value) => {
  const n = Number.parseInt(value, 10);
  return n > 0 && n < 100000 ? n : null;
};

const FIELDS = {
  title: ['title', text(255)],
  author: ['author', text(255)],
  publisher: ['publisher', text(255)],
  coverImageUrl: ['cover_image_url', (v) => normalizeCoverUrl(text(2000)(v))],
  pageCount: ['page_count', pages],
  publicationDate: ['publication_date', text(100)],
  series: ['series', text(255)],
  seriesNumber: ['series_number', text(20)],
  genre: ['genre', text(100)],
  description: ['description', (v) => cleanDescription(text(20000)(v))],
};

/** Request fields as columns. Anything not sent is left out, not cleared. */
function readDetails(body = {}) {
  const details = {};
  for (const [key, [column, clean]] of Object.entries(FIELDS)) {
    if (body[key] !== undefined) details[column] = clean(body[key]);
  }
  return details;
}

/** The part of `details` that differs from the shared row, or null if none does. */
function editsFor(shared, details) {
  const changed = Object.entries(details).filter(([k, v]) => (v ?? null) !== (shared[k] ?? null));
  return changed.length > 0 ? Object.fromEntries(changed) : null;
}

/**
 * Joins `user_books ub` to its book with the copy's edits applied, so
 * `<alias>.title` and the rest read as that copy shows them. This is a join
 * rather than a view because a view would block restoring an older backup,
 * which drops these tables first.
 */
const joinCopy = (alias = 'b') =>
  `JOIN books shared ON shared.id = ub.book_id
       CROSS JOIN LATERAL jsonb_populate_record(shared, COALESCE(ub.edits, '{}'::jsonb)) AS ${alias}`;

/** Corrections this person already made to the book, so a rescan keeps them. */
async function ownEdits(exec, bookId, userId) {
  const res = await exec(
    `SELECT ub.edits FROM user_books ub
       JOIN bookshelves own ON own.id = ub.bookshelf_id
      WHERE ub.book_id = $1 AND own.user_id = $2 AND ub.edits IS NOT NULL
      ORDER BY ub.created_at DESC LIMIT 1`,
    [bookId, userId]
  );
  return res.rows[0]?.edits || null;
}

const toJson = (edits) => (edits ? JSON.stringify(edits) : null);

module.exports = { readDetails, editsFor, joinCopy, ownEdits, toJson };
