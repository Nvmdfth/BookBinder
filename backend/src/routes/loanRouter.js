/** Who has which book. Mounted at /api/loans; the open ones are listed by /api/copies/current. */
const express = require('express');
const { query } = require('../db/db');
const { authenticateToken } = require('../middleware/authMiddleware');
const { WRITEABLE } = require('../utils/writeable');
const { readDay, isFuture } = require('../utils/dates');

const router = express.Router();
router.use(authenticateToken);

const LOAN = 'id AS loan_id, user_book_id AS mapping_id, borrower, lent_on::text, due_on::text, returned_on::text';
const ALREADY_OUT = { error: 'That book is already lent out.' };
const alreadyOut = (error) => error.code === '23505';

const nameOf = (value) => String(value ?? '').replace(/\0/g, '').trim().slice(0, 255);

/** POST /api/loans - { mappingId, borrower, lentOn, dueOn } */
router.post('/', async (req, res) => {
  const mappingId = Number.parseInt(req.body.mappingId, 10);
  const borrower = nameOf(req.body.borrower);
  const lentOn = readDay(req.body.lentOn);
  const dueOn = readDay(req.body.dueOn ?? null);
  if (!Number.isInteger(mappingId)) return res.status(400).json({ error: 'Choose a book to lend.' });
  if (!borrower) return res.status(400).json({ error: 'Say who has it.' });
  if (!lentOn || isFuture(lentOn)) return res.status(400).json({ error: 'Check the date you lent it.' });
  if (dueOn === undefined || (dueOn && dueOn < lentOn)) return res.status(400).json({ error: 'The return date is before you lent it.' });

  try {
    const result = await query(
      `INSERT INTO loans (user_book_id, borrower, lent_on, due_on)
       SELECT id, $3, $4, $5 FROM user_books WHERE id = $2 AND bookshelf_id IN (${WRITEABLE})
       RETURNING ${LOAN}`,
      [req.user.id, mappingId, borrower, lentOn, dueOn]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'That book is not on a shelf you can change.' });
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    if (alreadyOut(error)) return res.status(409).json(ALREADY_OUT);
    console.error('Lend Error:', error);
    return res.status(500).json({ error: 'Could not save that. Please try again.' });
  }
});

/** PUT /api/loans/:id - Any of { borrower, dueOn, returnedOn }. A null returnedOn puts the loan back. */
router.put('/:id', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const { borrower, dueOn, returnedOn } = req.body;
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Unknown loan.' });

  const changes = {};
  if (borrower !== undefined) changes.borrower = nameOf(borrower);
  if (dueOn !== undefined) changes.due_on = readDay(dueOn);
  if (returnedOn !== undefined) changes.returned_on = readDay(returnedOn);
  if (changes.borrower === '') return res.status(400).json({ error: 'Say who has it.' });
  if (Object.values(changes).includes(undefined)) return res.status(400).json({ error: 'Check the date.' });
  const columns = Object.keys(changes);
  if (columns.length === 0) return res.status(400).json({ error: 'Nothing to change.' });

  try {
    const result = await query(
      `UPDATE loans SET ${columns.map((c, i) => `${c} = $${i + 3}`).join(', ')}
        WHERE id = $2 AND user_book_id IN (SELECT id FROM user_books WHERE bookshelf_id IN (${WRITEABLE}))
        RETURNING ${LOAN}`,
      [req.user.id, id, ...Object.values(changes)]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'That loan is not there any more.' });
    return res.json(result.rows[0]);
  } catch (error) {
    if (alreadyOut(error)) return res.status(409).json(ALREADY_OUT);
    console.error('Update Loan Error:', error);
    return res.status(500).json({ error: 'Could not save that. Please try again.' });
  }
});

module.exports = router;
