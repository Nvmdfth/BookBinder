/**
 * Look up descriptions for catalog books that have none.
 *
 *   docker exec bookbinder-app node scripts/backfill-descriptions.js          # report only
 *   docker exec bookbinder-app node scripts/backfill-descriptions.js --apply  # save them
 *
 * Only ever fills an empty description, so it is safe to run again.
 */
const { pool, query } = require('../src/db/db');
const { cleanDescription, openLibraryDescription, sameTitle } = require('../src/utils/bookDescription');

const APPLY = process.argv.includes('--apply');
const PAUSE_MS = 1200; // both providers are free and throttle bursts

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const surnameOf = (author) => String(author || '').split(',')[0].toLowerCase().normalize('NFKD').replace(/[^\p{L} ]/gu, '').trim().split(/\s+/).pop();

let googleBlocked = false;

async function google(path) {
  if (googleBlocked) return null;
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  const url = `https://www.googleapis.com/books/v1/volumes${path}${key ? `${path.includes('?') ? '&' : '?'}key=${key}` : ''}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.status === 429 || res.status === 403) {
      googleBlocked = true;
      console.log(`Google Books refused (${res.status}); using OpenLibrary for the rest.`);
    }
    return res.ok ? await res.json() : null;
  } catch (err) {
    console.log(`Google Books failed: ${err.message}`);
    return null;
  }
}

async function describe(book, on) {
  const synthetic = /^(GOOGLE|OPENLIBRARY)-(.+)$/.exec(book.isbn);

  if (synthetic && synthetic[1] === 'GOOGLE') {
    const volume = on.google ? await google(`/${encodeURIComponent(synthetic[2])}`) : null;
    return { text: cleanDescription(volume && volume.volumeInfo && volume.volumeInfo.description), from: 'google' };
  }
  if (synthetic) {
    if (!on.openLibrary) return {};
    const res = await fetch(`https://openlibrary.org/works/${encodeURIComponent(synthetic[2])}.json`, { signal: AbortSignal.timeout(8000) });
    return { text: res.ok ? cleanDescription((await res.json()).description) : null, from: 'openlibrary' };
  }
  if (!/^\d{9}[\dX]$|^\d{13}$/.test(book.isbn)) return {};

  if (on.google) {
    const data = await google(`?q=isbn:${book.isbn}`);
    const match = ((data && data.items) || []).find((i) => i.volumeInfo && sameTitle(book.title, i.volumeInfo.title) && i.volumeInfo.description);
    if (match) return { text: cleanDescription(match.volumeInfo.description), from: 'google' };
  }
  if (on.openLibrary) {
    const text = await openLibraryDescription(book.isbn, book.title, 10000);
    if (text) return { text, from: 'openlibrary' };
  }

  // Another edition of the same work describes the same story
  const surname = surnameOf(book.author);
  if (on.google && surname && book.author !== 'Unknown Author') {
    const data = await google(`?q=${encodeURIComponent(`intitle:"${book.title.split(':')[0]}" inauthor:"${surname}"`)}`);
    const match = ((data && data.items) || []).find(({ volumeInfo: v }) =>
      v && v.description && sameTitle(book.title, v.title) && (v.authors || []).some((a) => surnameOf(a) === surname));
    if (match) return { text: cleanDescription(match.volumeInfo.description), from: 'google' };
  }
  return {};
}

async function main() {
  const settings = await query("SELECT key, value FROM system_settings WHERE key IN ('enable_google_books', 'enable_open_library')");
  const enabled = (key) => settings.rows.some((r) => r.key === key && r.value === 'true');
  const on = { google: enabled('enable_google_books'), openLibrary: enabled('enable_open_library') };

  const { rows } = await query("SELECT id, isbn, title, author FROM books WHERE description IS NULL OR description = '' ORDER BY id");
  const tally = { google: 0, openlibrary: 0, missing: 0 };

  for (const book of rows) {
    let found = {};
    try {
      found = await describe(book, on);
    } catch (err) {
      console.log(`  ${book.title}: ${err.message}`);
    }
    if (found.text) {
      tally[found.from] += 1;
      if (APPLY) {
        await query("UPDATE books SET description = $1 WHERE id = $2 AND (description IS NULL OR description = '')", [found.text, book.id]);
      }
    } else {
      tally.missing += 1;
    }
    console.log(`${found.text ? `${found.from} ${found.text.length}` : 'none'}\t${book.title}`);
    await pause(PAUSE_MS);
  }
  console.log(`${APPLY ? 'Saved' : 'Found (nothing saved)'}: ${tally.google} from Google, ${tally.openlibrary} from OpenLibrary, ${tally.missing} without one, of ${rows.length}.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
