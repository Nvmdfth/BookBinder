/** The drawn half of a book: bindings, cover patterns, spines and barcodes. */
import { describe, it, expect } from 'vitest';
import { BINDINGS, bindingFor, spineSize } from '../utils/binding';
import { coverArt } from '../utils/coverArt';
import { ean13Path } from '../utils/barcode';

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('bindings', () => {
  it.each(BINDINGS)('letters $foil legibly on $cloth', ({ cloth, foil }) => {
    expect(contrast(cloth, foil)).toBeGreaterThanOrEqual(4.5);
  });

  it('draws a pattern for every binding without a broken coordinate', () => {
    for (let i = 0; i < 200; i += 1) {
      const art = decodeURIComponent(coverArt(bindingFor(`seed-${i}`)));
      expect(art).toContain('<path');
      expect(art).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('spineSize', () => {
  it('makes a longer book thicker, within limits', () => {
    const at = (page_count) => spineSize({ isbn: '1', page_count }).width;
    expect(at(900)).toBeGreaterThan(at(300));
    expect(at(10)).toBeGreaterThanOrEqual(38);
    expect(at(9000)).toBeLessThanOrEqual(88);
  });

  it('still sizes a book with no page count', () => {
    expect(spineSize({ mapping_id: 4, page_count: null }).width).toBeGreaterThan(0);
  });
});

describe('ean13Path', () => {
  /** Read the drawn bars back into the 95 modules a scanner would see. */
  const modules = (path) => {
    const bits = Array(95).fill('0');
    for (const [, x] of path.matchAll(/M([\d.]+) 0V/g)) bits[Math.floor(Number(x))] = '1';
    return bits.join('');
  };

  it('encodes the published EAN-13 pattern', () => {
    // 5901234123457, the worked example used across EAN-13 references
    expect(modules(ean13Path('5901234123457'))).toBe(
      '101' + '000101101001110110011001001101111010011101' + '01010' +
        '110011011011001000010101110010011101000100' + '101'
    );
  });

  it('draws nothing for a value that is not a 13-digit code', () => {
    expect(ean13Path('0446401870')).toBeNull();
    expect(ean13Path(null)).toBeNull();
  });
});
