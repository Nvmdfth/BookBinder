/*
 * Shelves the caller ($1) may write to. A disabled owner's shelves are closed
 * to everyone else, as in shareMiddleware.
 */
const WRITEABLE = `
  SELECT bs.id FROM bookshelves bs
    JOIN users owner ON owner.id = bs.user_id
    LEFT JOIN shelf_shares ss ON ss.bookshelf_id = bs.id AND ss.shared_with_user_id = $1
   WHERE bs.user_id = $1 OR (ss.permission = 'collaborator' AND NOT COALESCE(owner.is_disabled, FALSE))`;

module.exports = { WRITEABLE };
