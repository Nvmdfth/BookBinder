/**
 * Bindings — the cloth, foil and accent a book is dressed in when it has no
 * cover art. Each trio is checked by eye and by ratio: the foil always clears
 * 4.5:1 on its cloth, because it carries the title.
 */
export const BINDINGS = [
  { cloth: '#12355b', foil: '#f4d9b0', accent: '#e8603c' },
  { cloth: '#f0b7c0', foil: '#4a1130', accent: '#b3264a' },
  { cloth: '#1f6f78', foil: '#fbeed6', accent: '#f0a386' },
  { cloth: '#f2c230', foil: '#5a1a12', accent: '#b5341f' },
  { cloth: '#2b2350', foil: '#c9b8ff', accent: '#ff8e72' },
  { cloth: '#dde3d0', foil: '#23402f', accent: '#c33c22' },
  { cloth: '#0f5b45', foil: '#ffd23f', accent: '#ff8a6b' },
  { cloth: '#7a2e8e', foil: '#ffd0e4', accent: '#ffa94d' },
  { cloth: '#14224f', foil: '#e9c46a', accent: '#e9c46a' },
  { cloth: '#e9e4da', foil: '#8f1d14', accent: '#20242c' },
  { cloth: '#b32a1e', foil: '#ffe3a8', accent: '#ffb03b' },
  { cloth: '#f58a6b', foil: '#2a1748', accent: '#fff1dc' },
];

/** Cover lettering. Every family is bundled locally in main.jsx. */
export const LETTERING = [
  "'Bodoni Moda', Didot, Georgia, serif",
  "'Josefin Sans', Futura, sans-serif",
  "'Abril Fatface', Georgia, serif",
  "'Oswald', 'Arial Narrow', sans-serif",
];

export const CLOTHS = BINDINGS.map((b) => b.cloth);

function hashOf(seed) {
  const key = String(seed ?? '');
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % 1000003;
  }
  return hash;
}

/**
 * Pick a binding for a book. Deterministic on the identifier so a given volume
 * is always bound the same way — a shelf that reshuffles its colours on every
 * render would look like a rendering fault rather than a library.
 */
export function bindingFor(seed) {
  const hash = hashOf(seed);
  const rest = Math.floor(hash / BINDINGS.length);
  return {
    ...BINDINGS[hash % BINDINGS.length],
    lettering: LETTERING[rest % LETTERING.length],
    pattern: Math.floor(rest / LETTERING.length),
    hash,
  };
}

export function clothFor(seed) {
  return bindingFor(seed).cloth;
}

/** What a book row is seeded on, wherever it is drawn. */
export const seedOf = (book) => book.isbn || book.mapping_id || book.title;

/** Thickness follows the page count, so a shelf of spines tells the truth. */
export function spineSize(book) {
  const { hash } = bindingFor(seedOf(book));
  const pages = Number(book.page_count) || 220 + (hash % 260);
  return {
    width: Math.round(Math.max(38, Math.min(88, 31 + pages / 30))),
    height: 180 + (hash % 47),
  };
}

/** Darken a hex colour by a factor. */
export function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v * factor)));
  const r = clamp((n >> 16) & 255);
  const g = clamp((n >> 8) & 255);
  const b = clamp(n & 255);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
