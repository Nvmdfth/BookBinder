const express = require('express');
const { joinCopy } = require('../utils/copyDetails');
const { query } = require('../db/db');
const { authenticateToken } = require('../middleware/authMiddleware');
const { verifyBookshelfAccess, requireOwner } = require('../middleware/shareMiddleware');

const router = express.Router();

// Apply auth check globally to bookshelves routes
router.use(authenticateToken);

/**
 * GET /api/bookshelves - Retrieve user's bookshelves (owned & shared libraries)
 */
router.get('/', async (req, res) => {
  const userId = req.user.id;

  try {
    // Elegant SQL query utilizing UNION ALL to pull owned and shared libraries in a single run.
    //
    // The accession figures on the dashboard (total volumes, percentage read,
    // filed this month) and the spine strip on every shelf card are all derived
    // from these three counts. Correlated sub-selects keep them on the one round
    // trip rather than fanning out a request per shelf.
    const shelvesRes = await query(
      `SELECT b.id, b.name, b.description, b.created_at, 'owner' AS role, u.email AS owner_email, b.is_wishlist,
              (SELECT COUNT(*) FROM user_books ub WHERE ub.bookshelf_id = b.id)::int AS book_count,
              (SELECT COUNT(*) FROM user_books ub WHERE ub.bookshelf_id = b.id AND ub.is_read)::int AS read_count,
              (SELECT COUNT(*) FROM user_books ub WHERE ub.bookshelf_id = b.id
                 AND ub.created_at >= date_trunc('month', CURRENT_TIMESTAMP))::int AS filed_this_month
       FROM bookshelves b
       JOIN users u ON b.user_id = u.id
       WHERE b.user_id = $1

       UNION ALL

       SELECT b.id, b.name, b.description, b.created_at, s.permission AS role, u.email AS owner_email, b.is_wishlist,
              (SELECT COUNT(*) FROM user_books ub WHERE ub.bookshelf_id = b.id)::int AS book_count,
              (SELECT COUNT(*) FROM user_books ub WHERE ub.bookshelf_id = b.id AND ub.is_read)::int AS read_count,
              (SELECT COUNT(*) FROM user_books ub WHERE ub.bookshelf_id = b.id
                 AND ub.created_at >= date_trunc('month', CURRENT_TIMESTAMP))::int AS filed_this_month
       FROM bookshelves b
       JOIN shelf_shares s ON b.id = s.bookshelf_id
       JOIN users u ON b.user_id = u.id
       WHERE s.shared_with_user_id = $1

       ORDER BY name ASC`,
      [userId]
    );

    return res.json(shelvesRes.rows);

  } catch (error) {
    console.error('Fetch Bookshelves Router Error:', error);
    return res.status(500).json({ error: 'Internal server error fetching bookshelves.' });
  }
});

/**
 * POST /api/bookshelves - Create a new bookshelf
 */
router.post('/', async (req, res) => {
  const { name, description } = req.body;
  const userId = req.user.id;

  if (!name || name.trim() === '') {
    return res.status(400).json({ error: 'A bookshelf name is required.' });
  }

  try {
    const newShelf = await query(
      `INSERT INTO bookshelves (user_id, name, description) 
       VALUES ($1, $2, $3) 
       RETURNING id, name, description, created_at`,
      [userId, name.trim(), description ? description.trim() : null]
    );

    return res.status(201).json({
      message: 'Bookshelf created successfully.',
      bookshelf: {
        ...newShelf.rows[0],
        role: 'owner',
      },
    });

  } catch (error) {
    console.error('Create Bookshelf Router Error:', error);
    return res.status(500).json({ error: 'Internal server error creating bookshelf.' });
  }
});

/** As many spines as the library page ever draws for one shelf. */
const PREVIEW_BOOKS = 60;

/**
 * GET /api/bookshelves/preview - The newest books on every shelf, spine details only
 *
 * The library page draws a strip of spines per shelf. Fetching each shelf whole
 * for that grew with the library: descriptions, notes and all.
 */
router.get('/preview', async (req, res) => {
  try {
    const result = await query(
      `WITH recent AS (
         SELECT ub.*, ROW_NUMBER() OVER (PARTITION BY ub.bookshelf_id ORDER BY ub.created_at DESC, ub.id DESC) AS place_in_shelf
           FROM user_books ub
           JOIN bookshelves bs ON bs.id = ub.bookshelf_id
           JOIN users owner ON owner.id = bs.user_id
          WHERE bs.user_id = $1
             OR (NOT COALESCE(owner.is_disabled, FALSE)
                 AND bs.id IN (SELECT bookshelf_id FROM shelf_shares WHERE shared_with_user_id = $1))
       )
       SELECT ub.id AS mapping_id, ub.bookshelf_id, b.isbn, b.title, b.author, b.page_count,
              ub.physical_location, ub.is_read, ub.created_at AS mapping_created_at
         FROM recent ub
         ${joinCopy()}
        WHERE ub.place_in_shelf <= $2
        ORDER BY ub.created_at DESC, ub.id DESC`,
      [req.user.id, PREVIEW_BOOKS]
    );
    return res.json(result.rows);
  } catch (error) {
    console.error('Shelf Preview Error:', error);
    return res.status(500).json({ error: 'Could not load the books on your shelves.' });
  }
});

/**
 * GET /api/bookshelves/:id - Fetch individual bookshelf details & mapped books
 */
router.get('/:id', verifyBookshelfAccess, async (req, res) => {
  const bookshelfId = req.shelfAccess.bookshelfId;
  const userAccessRole = req.shelfAccess.role;

  try {
    // 1. Query shelf details (owner context)
    const shelfRes = await query(
      `SELECT b.id, b.name, b.description, b.created_at, u.email AS owner_email, u.id AS owner_id, b.is_wishlist
       FROM bookshelves b
       JOIN users u ON b.user_id = u.id
       WHERE b.id = $1`,
      [bookshelfId]
    );

    const shelf = shelfRes.rows[0];

    // 2. Query books linked to this bookshelf
    const booksRes = await query(
      `SELECT ub.id AS mapping_id, b.id AS book_id, b.isbn, b.title, b.author,
              b.publisher, b.cover_image_url, b.page_count, b.publication_date, b.description,
              b.series, b.series_number, b.genre,
              ub.physical_location, ub.notes, ub.created_at AS mapping_created_at, ub.is_read,
              ub.reading_status, ub.started_on::text, ub.finished_on::text, ub.rating,
              ub.edits IS NOT NULL AS is_edited, l.id IS NOT NULL AS is_lent,
              -- Who has it is for people who can edit the shelf
              CASE WHEN $2 THEN l.id END AS loan_id, CASE WHEN $2 THEN l.borrower END AS borrower,
              CASE WHEN $2 THEN l.lent_on::text END AS lent_on, CASE WHEN $2 THEN l.due_on::text END AS due_on
       FROM user_books ub
       LEFT JOIN loans l ON l.user_book_id = ub.id AND l.returned_on IS NULL
       ${joinCopy()}
       WHERE ub.bookshelf_id = $1
       ORDER BY ub.created_at DESC`,
      [bookshelfId, userAccessRole !== 'view']
    );

    return res.json({
      id: shelf.id,
      name: shelf.name,
      description: shelf.description,
      ownerEmail: shelf.owner_email,
      isOwner: shelf.owner_id === req.user.id,
      isWishlist: !!shelf.is_wishlist,
      accessRole: userAccessRole, // 'owner', 'collaborator', or 'view'
      books: booksRes.rows,
    });

  } catch (error) {
    console.error('Get Bookshelf Details Router Error:', error);
    return res.status(500).json({ error: 'Internal server error resolving bookshelf details.' });
  }
});

/**
 * PUT /api/bookshelves/:id - Update bookshelf details (Owner Only)
 */
router.put('/:id', verifyBookshelfAccess, requireOwner, async (req, res) => {
  const { name, description } = req.body;
  const bookshelfId = req.shelfAccess.bookshelfId;

  if (!name || name.trim() === '') {
    return res.status(400).json({ error: 'A bookshelf name is required.' });
  }

  try {
    // Safety guard preventing modifications to default system Wishlist shelf
    const checkWishlist = await query('SELECT is_wishlist FROM bookshelves WHERE id = $1', [bookshelfId]);
    if (checkWishlist.rows.length > 0 && checkWishlist.rows[0].is_wishlist) {
      return res.status(400).json({ error: 'Operation blocked. The default system Wishlist bookshelf details cannot be modified.' });
    }

    const updatedShelf = await query(
      `UPDATE bookshelves 
       SET name = $1, description = $2 
       WHERE id = $3 
       RETURNING id, name, description, created_at`,
      [name.trim(), description ? description.trim() : null, bookshelfId]
    );

    return res.json({
      message: 'Bookshelf details updated successfully.',
      bookshelf: updatedShelf.rows[0],
    });

  } catch (error) {
    console.error('Update Bookshelf Router Error:', error);
    return res.status(500).json({ error: 'Internal server error updating bookshelf details.' });
  }
});

/**
 * DELETE /api/bookshelves/:id - Remove bookshelf container (Owner Only)
 */
router.post('/:id/delete', verifyBookshelfAccess, requireOwner, async (req, res) => {
  const bookshelfId = req.shelfAccess.bookshelfId;

  try {
    // Safety guard preventing deletion of default system Wishlist shelf
    const checkWishlist = await query('SELECT is_wishlist FROM bookshelves WHERE id = $1', [bookshelfId]);
    if (checkWishlist.rows.length > 0 && checkWishlist.rows[0].is_wishlist) {
      return res.status(400).json({ error: 'Operation blocked. The default system Wishlist bookshelf cannot be deleted.' });
    }

    await query('DELETE FROM bookshelves WHERE id = $1', [bookshelfId]);
    return res.json({ message: 'Bookshelf and all its mappings removed successfully.' });
  } catch (error) {
    console.error('Delete Bookshelf Router Error:', error);
    return res.status(500).json({ error: 'Internal server error deleting bookshelf.' });
  }
});

module.exports = router;
