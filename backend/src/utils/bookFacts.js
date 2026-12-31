/** Makes one series and one plain genre out of what the book services say. */

/**
 * "Discworld, Book 8", "The Empyrean (#1)" and "Dune chronicles -- bk. 1" all
 * name a series and a place in it. A name with no number is more often a
 * publisher's range ("Penguin classics") than a series, so it is ignored.
 */
function parseSeries(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  const match = /^(.+?)[\s,;:.–—-]*[([]?\s*(?:#|\b(?:book|bk|volume|vol|no|number|part)\b\.?)?\s*#?\s*(\d{1,3}(?:\.\d)?)\s*[)\]]?\.?$/i.exec(text);
  if (!match) return null;
  const series = match[1]
    .replace(/^an? (.+) (novel|mystery|thriller|book|story)$/i, '$1')
    .replace(/[\s,;:.([–—-]+$/, '')
    .trim();
  if (!/\p{L}/u.test(series) || /^(book|bk|volume|vol|no|number|part)$/i.test(series) || /\b(classics?|library|edition|paperbacks?|press|books|penguin|signet|bantam|vintage|puffin)\b/i.test(series)) return null;
  return { series: series.slice(0, 255), number: match[2] };
}

/*
 * Tried in this order when two are named equally often, so the more particular
 * one wins: a horror novel is usually also filed under thrillers.
 */
const GENRES = [
  ['Comics', /\b(comics?|graphic novels?|manga)\b/],
  ['Poetry', /\bpoe(try|ms)\b/],
  ['Horror', /\b(horror|ghost stories|terror)\b/],
  ['Science fiction', /\b(science fiction|sci-fi|space opera|dystopia\w*)\b/],
  ['Fantasy', /\bfantas(y|tic fiction)\b/],
  ['Mystery', /\b(mystery|detective|crime)\b/],
  ['Thriller', /\b(thrillers?|suspense|espionage|spy stories)\b/],
  ['Romance', /\b(romance|love stories)\b/],
  ['Historical fiction', /\bhistorical fiction\b|\bfiction,? historical\b/],
  ['Cooking', /\b(cooking|cookery|cookbooks?|recipes)\b/],
  ['Biography', /\b(biograph\w+|autobiograph\w+|memoirs?)\b/],
  ['Business', /\b(business|economics|management|finance)\b/],
  ['Self-help', /\bself-help\b/],
  ['Health', /\b(health|medicine|fitness)\b/],
  ['Religion', /\b(religio\w+|christian(ity)?|bible|theology|spirituality)\b/],
  ['Travel', /\btravel\b/],
  ['Art', /\b(art|photography|architecture)\b/],
  ['Computers', /\b(computers?|programming|software)\b/],
  ['Science', /\b(science|physics|biology|chemistry|mathematics|nature)\b/],
  ['Philosophy', /\bphilosophy\b/],
  ['History', /\bhistory\b/],
];
const FACT = new Set(GENRES.slice(9).map(([name]) => name));

/** The best supported genre among subject headings, or null. */
function genreOf(subjects) {
  const list = [...new Set((subjects || []).filter((s) => typeof s === 'string').map((s) => s.toLowerCase().trim()))]
    // Lists and awards, and people and places in the story, say nothing of the kind of book
    .filter((s) => !/^(nyt|series|award|person|place):|fictitious|imaginary|reviewed|bestseller/.test(s));
  const isFiction = list.some((s) => /\bfiction\b/.test(s) && !/non-?fiction/.test(s));

  let best = null;
  let most = 0;
  for (const [name, pattern] of GENRES) {
    // A novel about a doctor is not a book on medicine
    if (isFiction && FACT.has(name)) continue;
    // "Science" must not claim every "Science fiction" heading
    const count = list.filter((s) => pattern.test(s)).length;
    if (count > most) [best, most] = [name, count];
  }
  return best || (isFiction ? 'Fiction' : null);
}

module.exports = { parseSeries, genreOf, GENRE_NAMES: [...GENRES.map(([name]) => name), 'Fiction'] };
