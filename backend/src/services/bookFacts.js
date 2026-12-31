/**
 * Fills in series and genre for books that have an ISBN, in the background and
 * one at a time, so adding a book never waits for it. Only ever fills a blank.
 */
const { query } = require('../db/db');
const { sameTitle } = require('../utils/bookDescription');
const { parseSeries, genreOf } = require('../utils/bookFacts');

const PAUSE_MS = 1500; // the services are free, and throttle bursts
const RETRY_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 15000;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The answer, or null when there is none. Throws when the service is unwell, which is worth another try. */
async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}

async function fromOpenLibrary(book) {
  const edition = await getJson(`https://openlibrary.org/isbn/${book.isbn}.json`);
  if (!edition || !sameTitle(book.title, edition.title)) return {};
  const workKey = edition.works?.[0]?.key;
  const work = /^\/works\/\w+$/.test(workKey || '') ? await getJson(`https://openlibrary.org${workKey}.json`) : null;

  let found = [].concat(edition.series || []).map(parseSeries).find(Boolean) || null;
  const linked = Array.isArray(work?.series) ? work.series[0] : null;
  if (!found && /^\/series\/\w+$/.test(linked?.series?.key || '')) {
    const series = await getJson(`https://openlibrary.org${linked.series.key}.json`);
    if (series?.name) found = { series: String(series.name).slice(0, 255), number: String(linked.position || '').slice(0, 20) || null };
  }
  return { series: found?.series, number: found?.number, genre: genreOf([...(edition.subjects || []), ...(work?.subjects || [])]) };
}

async function genreFromGoogle(book) {
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  const data = await getJson(`https://www.googleapis.com/books/v1/volumes?q=isbn:${book.isbn}${key ? `&key=${key}` : ''}`);
  const match = (data?.items || []).find((i) => sameTitle(book.title, i.volumeInfo?.title));
  return genreOf(match?.volumeInfo?.categories);
}

/** Look up every book not looked up yet. Stops at the first sign of trouble; the next run carries on. */
async function fillFacts({ pauseMs = PAUSE_MS } = {}) {
  const switches = await query("SELECT key, value FROM system_settings WHERE key IN ('enable_google_books', 'enable_open_library')");
  const on = Object.fromEntries(switches.rows.map((r) => [r.key, r.value === 'true']));
  if (!on.enable_open_library && !on.enable_google_books) return 0;

  for (let done = 0; ; done += 1) {
    const next = await query(
      `SELECT b.id, b.isbn, b.title FROM books b
        WHERE b.details_checked_at IS NULL AND b.isbn ~ '^([0-9]{13}|[0-9]{9}[0-9X])$'
          AND EXISTS (SELECT 1 FROM user_books ub WHERE ub.book_id = b.id)
        ORDER BY b.id LIMIT 1`
    );
    const book = next.rows[0];
    if (!book) return done;

    const facts = on.enable_open_library ? await fromOpenLibrary(book) : {};
    if (!facts.genre && on.enable_google_books) {
      // Google limits how much can be asked without a key. Go without rather than stop.
      facts.genre = await genreFromGoogle(book).catch(() => null);
    }
    // The number only means anything beside the series it came with
    await query(
      `UPDATE books SET details_checked_at = NOW(), genre = COALESCE(genre, $2),
              series_number = CASE WHEN series IS NULL THEN $4 ELSE series_number END,
              series = COALESCE(series, $3)
        WHERE id = $1`,
      [book.id, facts.genre || null, facts.series || null, facts.series ? facts.number || null : null]
    );
    await pause(pauseMs);
  }
}

let started = false;
let running = false;
let again = false;

async function run() {
  if (running) { again = true; return; }
  running = true;
  try {
    do { again = false; await fillFacts(); } while (again);
  } catch (error) {
    console.error('Looking up series and genres stopped, and will carry on later:', error.message);
  } finally {
    running = false;
  }
}

/** Call after adding a book. Does nothing until the server has started. */
function lookUpSoon() {
  if (started) setTimeout(run, 2000).unref();
}

function startFacts() {
  started = true;
  setTimeout(run, 20000).unref();
  setInterval(run, RETRY_MS).unref();
}

module.exports = { fillFacts, lookUpSoon, startFacts };
