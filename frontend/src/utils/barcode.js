/** EAN-13 bar geometry, so a book's page can show the code on its back. */
const LEFT = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const right = (code) => [...code].map((bit) => (bit === '1' ? '0' : '1')).join('');
const flipped = (code) => [...right(code)].reverse().join('');

/** An SVG path 95 units wide, or null when the value is not a 13-digit code. */
export function ean13Path(value, height = 54) {
  const digits = String(value ?? '').replace(/[\s-]/g, '');
  if (!/^\d{13}$/.test(digits)) return null;

  let bits = '101';
  for (let i = 1; i < 7; i += 1) {
    const code = LEFT[digits[i]];
    bits += PARITY[digits[0]][i - 1] === 'L' ? code : flipped(code);
  }
  bits += '01010';
  for (let i = 7; i < 13; i += 1) bits += right(LEFT[digits[i]]);
  bits += '101';

  return [...bits]
    .map((bit, i) => {
      if (bit !== '1') return '';
      const guard = i < 3 || i > 91 || (i > 44 && i < 50);
      return `M${i + 0.5} 0V${guard ? height : height - 6}`;
    })
    .join('');
}
