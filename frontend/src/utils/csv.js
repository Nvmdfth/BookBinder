/**
 * Read a CSV file into rows of cells. Quoted cells may hold commas, doubled
 * quotes and line breaks, all of which book notes and descriptions contain.
 */
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;

  const endCell = () => {
    const value = cell.trim();
    // BookBinder's own export marks formula-like text with an apostrophe
    row.push(/^'[=+\-@]/.test(value) ? value.slice(1) : value);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (c === ',') endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}
