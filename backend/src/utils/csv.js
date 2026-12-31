/**
 * Spreadsheet cells. A value starting with = + - or @ is run as a formula when
 * the file is opened, so those are marked as text with a leading apostrophe.
 */
const cell = (value) => {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The byte-order mark is what makes Excel read accents correctly. */
const toCsv = (headers, rows) =>
  `\uFEFF${[headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;

module.exports = { toCsv };
