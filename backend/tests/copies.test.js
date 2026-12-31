/** Changing many copies at once: permission for every one of them, or none change. */
const request = require('supertest');
const { app, mockSql, sqlCalls, authCookie } = require('./helpers/testApp');

const ALLOWED = /SELECT id FROM user_books WHERE id = ANY\(\$2\) .* FOR UPDATE/;
const bulk = (body) => request(app).post('/api/copies/bulk').set('Cookie', authCookie('owner')).send(body);
const ran = (re) => sqlCalls().some(({ sql }) => re.test(sql));

describe('POST /api/copies/bulk', () => {
  it('sets one place on every book, trimmed', async () => {
    mockSql([[ALLOWED, [{ id: 1 }, { id: 2 }]], [/SET physical_location/, { rows: [], rowCount: 2 }]]);
    const res = await bulk({ action: 'place', mappingIds: [1, 2, 2], place: ' Row 2 ' });
    expect(res.body).toEqual({ changed: 2 });
    expect(sqlCalls().find(({ sql }) => /SET physical_location/.test(sql)).params).toEqual([[1, 2], 'Row 2']);
  });

  it('changes nothing if even one book is not theirs to edit', async () => {
    mockSql([[ALLOWED, [{ id: 1 }]], [/DELETE FROM user_books/, []]]);
    const res = await bulk({ action: 'remove', mappingIds: [1, 99] });
    expect(res.status).toBe(403);
    expect(ran(/DELETE/)).toBe(false);
    expect(ran(/^ROLLBACK$/)).toBe(true);
  });

  it('refuses a move to a shelf they cannot write to', async () => {
    mockSql([[ALLOWED, [{ id: 1 }]], [/SELECT 1 FROM/, []], [/SET bookshelf_id/, []]]);
    const res = await bulk({ action: 'move', mappingIds: [1], bookshelfId: 5 });
    expect(res.status).toBe(403);
    expect(ran(/SET bookshelf_id/)).toBe(false);
  });

  it.each([
    ['an unknown action', { action: 'constructor', mappingIds: [1] }],
    ['no books', { action: 'read', mappingIds: [] }],
    ['ids that are not numbers', { action: 'read', mappingIds: ['1; DROP'] }],
    ['too many books', { action: 'read', mappingIds: Array.from({ length: 5001 }, (_, i) => i + 1) }],
  ])('refuses %s', async (_, body) => {
    mockSql([]);
    expect((await bulk(body)).status).toBe(400);
  });
});

describe('GET /api/copies/export', () => {
  it('writes a file a spreadsheet opens safely', async () => {
    mockSql([[/FROM user_books ub .*JOIN bookshelves bs .* ORDER BY bs.name/, [{
      title: 'Commas, "quotes"', author: 'A', isbn: 'MANUAL-17', shelf: 'S', physical_location: '=HYPERLINK("x")',
      is_read: true, notes: 'line\nbreak', publisher: 'Unknown Publisher', page_count: 12, created_at: '2026-01-02T00:00:00Z',
    }]]]);
    const res = await request(app).get('/api/copies/export').set('Cookie', authCookie('owner'));
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="bookbinder-.*\.csv"/);
    const [, row] = res.text.split('\r\n');
    expect(row).toBe('"Commas, ""quotes""",A,,S,"\'=HYPERLINK(""x"")",Yes,"line\nbreak",,,12,,,,,,,,2026-01-02,,');
  });
});
