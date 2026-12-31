/** A year of reading, from the finish dates on the caller's own shelves. */
const express = require('express');
const { query } = require('../db/db');
const { authenticateToken } = require('../middleware/authMiddleware');
const { joinCopy } = require('../utils/copyDetails');

const router = express.Router();
router.use(authenticateToken);

/** GET /api/stats?year=2026 */
router.get('/', async (req, res) => {
  const year = Number.parseInt(req.query.year, 10) || new Date().getFullYear();
  if (year < 1900 || year > 2200) return res.status(400).json({ error: 'Choose a year.' });
  try {
    const [years, undated, books] = await Promise.all([
      query(
        `SELECT DISTINCT EXTRACT(YEAR FROM ub.finished_on)::int AS year FROM user_books ub
           JOIN bookshelves bs ON bs.id = ub.bookshelf_id
          WHERE bs.user_id = $1 AND ub.finished_on IS NOT NULL ORDER BY 1 DESC`,
        [req.user.id]
      ),
      query(
        `SELECT COUNT(DISTINCT ub.book_id)::int AS count FROM user_books ub
           JOIN bookshelves bs ON bs.id = ub.bookshelf_id
          WHERE bs.user_id = $1 AND ub.is_read AND ub.finished_on IS NULL`,
        [req.user.id]
      ),
      // One book finished on one day counts once, however many copies say so
      query(
        `SELECT DISTINCT ON (ub.finished_on, ub.book_id)
                ub.id AS mapping_id, ub.bookshelf_id, b.isbn, b.title, b.author, b.cover_image_url,
                b.page_count, b.genre, ub.finished_on::text, ub.rating
           FROM user_books ub
           JOIN bookshelves bs ON bs.id = ub.bookshelf_id
           ${joinCopy()}
          WHERE bs.user_id = $1 AND ub.finished_on >= make_date($2, 1, 1) AND ub.finished_on < make_date($2 + 1, 1, 1)
          ORDER BY ub.finished_on DESC, ub.book_id, ub.rating DESC NULLS LAST`,
        [req.user.id, year]
      ),
    ]);

    const months = Array(12).fill(0);
    const genres = new Map();
    let pages = 0;
    const ratings = [];
    for (const b of books.rows) {
      months[Number(b.finished_on.slice(5, 7)) - 1] += 1;
      pages += b.page_count || 0;
      if (b.rating) ratings.push(b.rating);
      if (b.genre) genres.set(b.genre, (genres.get(b.genre) || 0) + 1);
    }
    return res.json({
      year,
      years: years.rows.map((r) => r.year),
      undated: undated.rows[0]?.count || 0,
      months,
      pages,
      rating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      genres: [...genres].map(([genre, count]) => ({ genre, count })).sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre)),
      books: books.rows,
    });
  } catch (error) {
    console.error('Reading Stats Error:', error);
    return res.status(500).json({ error: 'Could not add up your reading. Please try again.' });
  }
});

module.exports = router;
