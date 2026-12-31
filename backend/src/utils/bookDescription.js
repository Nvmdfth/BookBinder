/**
 * Book descriptions, from whatever shape a provider sends to plain text.
 *
 * Stored as plain text because the page renders it as text: Google sends HTML
 * for some volumes, and OpenLibrary sends markdown-ish prose with source notes.
 */
const MAX_LENGTH = 8000;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

function decodeEntity(match, name) {
  if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? match;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
}

/** Plain text, or null when there is nothing worth storing. */
function cleanDescription(value) {
  // OpenLibrary wraps some descriptions as { type, value }
  const raw = value && typeof value === 'object' ? value.value : value;
  if (typeof raw !== 'string') return null;

  const text = raw
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, decodeEntity)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\r\n?/g, '\n')
    // OpenLibrary contributors append a rule, then source links
    .replace(/\n-{3,}[\s\S]*$/, '')
    .replace(/\(\[source\][^)]*\)\)?/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!text) return null;
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1).trimEnd()}…` : text;
}

const titleKey = (title) =>
  String(title || '')
    .toLowerCase()
    .split(':')[0]
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|an?) /, '');

/**
 * Whether two titles name one book. ISBNs are reused, mistyped and answered
 * with near misses, and the wrong book's description is worse than none.
 */
function sameTitle(ours, theirs) {
  const [a, b] = [titleKey(ours), titleKey(theirs)];
  return Boolean(a && b) && (a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `));
}

async function getJson(url, ms) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  return res.ok ? res.json() : null;
}

/**
 * OpenLibrary keeps descriptions on the work, not the edition an ISBN names,
 * so this costs a second request. Never throws: a missing description must not
 * cost the caller the book it already found.
 */
async function openLibraryDescription(isbn, title, ms = 3000) {
  const deadline = Date.now() + ms;
  try {
    const edition = await getJson(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`, ms);
    if (!edition || !sameTitle(title, edition.title)) return null;

    const own = cleanDescription(edition.description);
    const workKey = edition.works && edition.works[0] && edition.works[0].key;
    const left = deadline - Date.now();
    if (own || !/^\/works\/\w+$/.test(workKey || '') || left <= 0) return own;

    const work = await getJson(`https://openlibrary.org${workKey}.json`, left);
    return work ? cleanDescription(work.description) : null;
  } catch (err) {
    console.error('⚠️ OpenLibrary description fetch failed:', err.message);
    return null;
  }
}

module.exports = { cleanDescription, openLibraryDescription, sameTitle };
