/**
 * Calendar days as YYYY-MM-DD text. They come from the browser, because "today"
 * is the reader's day and the server may be in another time zone.
 */

/** The day, null when cleared, or undefined when it is not a real date. */
function readDay(value) {
  if (value === null || value === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  // Date rolls 31 February over into March, so check it comes back the same
  const real = !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  return real && value >= '1900-01-01' ? value : undefined;
}

/** Later than today anywhere on Earth. */
const isFuture = (day) => Boolean(day) && day > new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10);

module.exports = { readDay, isFuture };
