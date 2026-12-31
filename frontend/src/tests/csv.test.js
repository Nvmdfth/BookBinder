import { describe, it, expect } from 'vitest';
import { parseCsv } from '../utils/csv';

describe('parseCsv', () => {
  it('keeps commas, doubled quotes and line breaks inside quoted cells', () => {
    expect(parseCsv('\uFEFFTitle,Notes\r\n"A, ""B""","one\ntwo"\r\n')).toEqual([['Title', 'Notes'], ['A, "B"', 'one\ntwo']]);
  });

  it('reads back text the export marked so it would not run as a formula', () => {
    expect(parseCsv("'=1+1,'tis")).toEqual([['=1+1', "'tis"]]);
  });

  it('skips blank lines and keeps empty cells in place', () => {
    expect(parseCsv('a,,c\n\n ,\nd,e')).toEqual([['a', '', 'c'], ['d', 'e']]);
  });
});
