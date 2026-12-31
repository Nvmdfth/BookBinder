/** The activity log: who did what, including an admin acting as someone else. */
const { query } = require('../db/db');

/**
 * Write one line. `person` is a signed-in user or an email. Never throws: a
 * log that cannot be written must not undo what was just done.
 */
async function record(person, what) {
  const who = typeof person === 'string' ? person : (person?.impersonator || person)?.email || 'Unknown';
  const actingAs = person?.impersonator ? person.email : null;
  try {
    await query('INSERT INTO audit_log (who, acting_as, what) VALUES ($1, $2, $3)', [who, actingAs, what]);
  } catch (error) {
    console.error('Could not write to the activity log:', error.message);
  }
}

const AREAS = [
  [/^\/api\/copies\/bulk/, 'Changed several books'],
  [/^\/api\/(books|copies)\b/, 'Changed or added a book'],
  [/^\/api\/loans/, 'Changed a loan'],
  [/^\/api\/bookshelves/, 'Changed a shelf'],
  [/^\/api\/(shares|invites)/, 'Changed who a shelf is shared with'],
  [/^\/api\/users\/theme/, 'Changed the colours'],
];

/** Log what an admin changes while using someone else's account. */
function watchBorrowedSession(req, res) {
  const path = req.originalUrl.split('?')[0];
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || /impersonate/.test(path)) return;
  res.on('finish', () => {
    if (res.statusCode < 400) record(req.user, AREAS.find(([re]) => re.test(path))?.[1] || 'Changed their account');
  });
}

/** A year is long enough to look back, and stops the log growing for ever. */
const forgetOldActivity = () => query("DELETE FROM audit_log WHERE at < NOW() - INTERVAL '1 year'");

module.exports = { record, watchBorrowedSession, forgetOldActivity };
