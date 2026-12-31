/**
 * Line patterns for books without cover art.
 *
 * Returned as data URIs rather than inline SVG: a 500-volume shelf shares at
 * most patterns × bindings distinct images, where inline markup would put
 * several kilobytes of path data in the DOM per book.
 */
const TAU = Math.PI * 2;
const n = (v) => Number(v.toFixed(1));
const range = (count, fn) => Array.from({ length: count }, (_, i) => fn(i));
const line = (points) => `M${points.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}`;
const ring = (cx, cy, r) =>
  `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;
const rays = (cx, cy, from, to, count) =>
  range(count, (i) => {
    const t = (i / count) * TAU;
    const end = to(i);
    return `M${n(cx + from * Math.cos(t))} ${n(cy + from * Math.sin(t))}L${n(cx + end * Math.cos(t))} ${n(cy + end * Math.sin(t))}`;
  }).join('');

/** A closed rosette, as cut by a guilloche lathe. Also used for the page foil. */
export function rosette(cx, cy, radius, lobes, turns, depth, steps = 720) {
  return `${line(
    range(steps, (i) => {
      const t = (i / steps) * TAU * turns;
      const r = radius * (1 - depth + depth * Math.cos((lobes * t) / turns));
      return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    })
  )}Z`;
}

const stroke = (d, colour, width = 1.6) =>
  `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}"/>`;
const fill = (d, colour) => `<path d="${d}" fill="${colour}"/>`;

/* Each draws in a 200 × 300 frame, below y = 140; the title sits above. */
const PATTERNS = [
  // Sun over water
  (c) =>
    fill(ring(100, 178, 44), c.accent) +
    range(14, (i) =>
      stroke(
        line(range(41, (x) => [x * 5, 184 + i * 8.6 + (3 + i * 0.5) * Math.sin(((x * 5) / (70 + i * 5)) * TAU + i * 0.7)])),
        c.foil,
        n(0.9 + i * 0.09)
      )
    ).join(''),
  // Linked rings
  (c) =>
    range(7, (i) => stroke(ring(76, 214, 14 + i * 8), c.foil) + stroke(ring(124, 214, 14 + i * 8), c.accent)).join(''),
  // Sunburst
  (c) =>
    fill(ring(100, 222, 32), c.accent) +
    stroke(rays(100, 222, 40, (i) => (i % 4 ? (i % 2 ? 60 : 72) : 84), 72), c.foil, 1.5) +
    stroke(ring(100, 222, 36), c.foil, 1),
  // Scales
  (c) =>
    range(5, (r) =>
      range(7, (i) => {
        const x = i * 40 + (r % 2 ? -20 : 0);
        const y = 200 + r * 24;
        return fill(ring(x, y, 24), c.cloth) + stroke([24, 18, 12, 6].map((q) => ring(x, y, q)).join(''), (i + r) % 3 ? c.foil : c.accent, 1.5);
      }).join('')
    ).join(''),
  // Nested arches
  (c) =>
    range(8, (i) => {
      const w = 74 - i * 9;
      return stroke(`M${100 - w} 300V${n(146 + i * 12 + w)}a${w} ${w} 0 0 1 ${2 * w} 0V300`, i % 3 === 2 ? c.accent : c.foil);
    }).join(''),
  // Seed head
  (c) =>
    range(9, (i) => {
      const k = i - 4;
      const top = 152 + Math.abs(k) * 12;
      return (
        stroke(`M100 292Q${100 + k * 9} 225 ${100 + k * 20} ${top}`, c.foil, 1.5) +
        range(6, (j) => {
          const t = 0.42 + j * 0.115;
          const x = 200 * t * (1 - t) + 100 * (1 - t) ** 2 + k * 18 * t * (1 - t) + (100 + k * 20) * t * t;
          const y = 292 * (1 - t) ** 2 + 450 * t * (1 - t) + top * t * t;
          return fill(ring(x, y, 2 + j * 0.7), j === 5 ? c.accent : c.foil);
        }).join('')
      );
    }).join(''),
  // Diamond lattice
  (c) =>
    range(6, (i) =>
      range(5, (j) => {
        const y = 164 + i * 22;
        const dx = 88 - i * 3 - j * 5;
        const dy = 22 - j * 5;
        return stroke(`M${100 - dx} ${y}L100 ${y + dy}L${100 + dx} ${y}L100 ${y - dy}Z`, (i + j) % 3 ? c.foil : c.accent, 1.3);
      }).join('')
    ).join(''),
  // Guilloche medallion
  (c) =>
    stroke(rosette(100, 220, 60, 34, 5, 0.28, 520), c.foil, 1) +
    stroke([63, 66].map((r) => ring(100, 220, r)).join(''), c.accent, 1.2),
];

const cache = new Map();

/** The CSS background-image for a binding from bindingFor(). */
export function coverArt(binding) {
  const index = binding.pattern % PATTERNS.length;
  const key = `${index}${binding.cloth}`;
  if (!cache.has(key)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300">${PATTERNS[index](binding)}</svg>`;
    cache.set(key, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  }
  return cache.get(key);
}
