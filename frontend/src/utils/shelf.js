/**
 * Shelf criteria — the filtering and ordering behind a bookshelf view.
 *
 * Lifted out of the page component so the rules can be asserted directly.
 * The default ordering in particular shipped inverted once already, and no
 * render test would have caught it.
 */

/**
 * Narrow a shelf to the volumes matching the active criteria.
 *
 * The criteria compose — a location chip plus a text query plus a read
 * filter narrow together rather than the last one winning.
 */
export function filterBooks(books, { query = '', readFilter = 'all', locationFilter = '', stateFilter = '', genreFilter = '' } = {}) {
  const needle = query.trim().toLowerCase();

  return (books || []).filter((b) => {
    if (readFilter === 'read' && !b.is_read) return false;
    if (readFilter === 'unread' && b.is_read) return false;

    if (stateFilter && !STATES[stateFilter][1](b)) return false;
    if (genreFilter && b.genre !== genreFilter) return false;

    // Exact, so "Oak Case, Row 1" does not also pull in "Oak Case, Row 2"
    if (locationFilter === NO_PLACE) {
      if (hasPlace(b)) return false;
    } else if (locationFilter && (b.physical_location || '').trim() !== locationFilter) return false;

    if (!needle) return true;
    return [b.title, b.author, b.publisher, b.physical_location, b.notes, b.series, b.genre, b.borrower]
      .some((field) => field && field.toLowerCase().includes(needle));
  });
}

/** Order a shelf. Always returns a new array. */
export function sortBooks(books, mode) {
  const list = (books || []).slice();
  const by = (pick) => (a, b) => (pick(a) || '').localeCompare(pick(b) || '');

  if (mode === 'title') return list.sort(by((b) => b.title));
  if (mode === 'author') return list.sort(by((b) => b.author));
  // Each series together in reading order, then everything that is not in one
  if (mode === 'series') {
    const place = (b) => Number.parseFloat(b.series_number) || Infinity;
    return list.sort((a, b) =>
      Number(!a.series) - Number(!b.series)
      || (a.series || '').localeCompare(b.series || '')
      || (place(a) === place(b) ? 0 : place(a) - place(b))
      || (a.title || '').localeCompare(b.title || ''));
  }
  if (mode === 'location') return list.sort(by((b) => b.physical_location));

  /*
   * 'recent' — ordered by the accession timestamp itself.
   *
   * Do not reinstate a plain reverse() here. The API returns newest-first and
   * handleScanSuccess prepends onto that, so array position says nothing about
   * recency; reversing put the volume you had just scanned at the bottom.
   * An undated row sorts last rather than jumping to the front.
   */
  const at = (b) => (b.mapping_created_at ? new Date(b.mapping_created_at).getTime() : -Infinity);
  return list.sort((a, b) => at(b) - at(a));
}

/** Stands for "no location recorded" in locationFilter; no typed place can equal it. */
export const NO_PLACE = '\0none';

/** States worth a filter of their own, beyond read and unread. */
const STATES = {
  reading: ['Reading', (b) => b.reading_status === 'reading'],
  want: ['Want to read', (b) => b.reading_status === 'want'],
  lent: ['Lent out', (b) => Boolean(b.is_lent)],
};

/** Each state as [value, label, how many books are in it]. */
export const statesOf = (books) =>
  Object.entries(STATES).map(([value, [label, is]]) => [value, label, (books || []).filter(is).length]);

export const genresOf = (books) =>
  [...new Set((books || []).map((b) => b.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b));

export const hasPlace = (b) => Boolean((b.physical_location || '').trim());

/** The distinct physical locations on a shelf, offered as filter chips. */
export function locationsOf(books) {
  const seen = [];
  for (const b of books || []) {
    const loc = (b.physical_location || '').trim();
    if (loc && !seen.includes(loc)) seen.push(loc);
  }
  return seen.sort((a, b) => a.localeCompare(b));
}
