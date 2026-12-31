const request = require('supertest');
const { app, mockSql, sqlCalls, authCookie } = require('./helpers/testApp');
const { cleanDescription, openLibraryDescription, sameTitle } = require('../src/utils/bookDescription');

const json = (body, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => body });
afterEach(() => { delete global.fetch; });

describe('cleanDescription', () => {
  it('turns provider HTML into plain paragraphs', () => {
    expect(cleanDescription('<p>One &amp; two.</p><p><b>Three</b><br>four &#8212; five</p>')).toBe('One & two.\n\nThree\nfour — five');
  });

  it('keeps a less-than sign that is not a tag', () => {
    expect(cleanDescription('For ages < 12')).toBe('For ages < 12');
  });

  it('reads the OpenLibrary object form and drops its source notes', () => {
    expect(cleanDescription({ type: '/type/text', value: 'A desert planet.\r\n\r\n----------\r\nSee also: X' })).toBe('A desert planet.');
  });

  it.each([null, undefined, '', '   ', '<p></p>', 42, {}])('has nothing to store for %p', (value) => {
    expect(cleanDescription(value)).toBeNull();
  });

  it('caps a runaway description', () => {
    expect(cleanDescription('a'.repeat(20000))).toHaveLength(8000);
  });
});

describe('openLibraryDescription', () => {
  it('follows an edition to its work', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(json({ title: 'Dune', works: [{ key: '/works/OL1W' }] }))
      .mockResolvedValueOnce(json({ description: 'From the work.' }));
    await expect(openLibraryDescription('9780306406157', 'Dune')).resolves.toBe('From the work.');
    expect(global.fetch.mock.calls[1][0]).toBe('https://openlibrary.org/works/OL1W.json');
  });

  it('refuses the description of a different book under the same ISBN', async () => {
    global.fetch = jest.fn().mockResolvedValue(json({ title: 'Normal People', description: 'Connell and Marianne.' }));
    await expect(openLibraryDescription('9780306406157', 'Lincoln in the Bardo')).resolves.toBeNull();
  });

  it('gives up quietly when the provider fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    await expect(openLibraryDescription('9780306406157', 'Dune')).resolves.toBeNull();
  });
});

describe('sameTitle', () => {
  it.each([
    ['The Hobbit', 'Hobbit'],
    ['Dune: Deluxe Edition', 'Dune'],
    ['Never Let Me Go', 'Never let me go (Vintage)'],
    ['Война и мир', 'война и мир'],
  ])('%s is %s', (a, b) => expect(sameTitle(a, b)).toBe(true));

  it.each([
    ['Lincoln in the Bardo', 'Normal People'],
    ['Emma', 'Emmanuel'],
    ['Dune', ''],
  ])('%s is not %s', (a, b) => expect(sameTitle(a, b)).toBe(false));
});

describe('saving a description', () => {
  const SHELF = /SELECT b.id, b.user_id, b.name, u.is_disabled AS owner_disabled/;
  const shelf = [{ id: 100, user_id: 1, name: 'Tubs', owner_disabled: false }];
  const ISBN = '9780306406157';

  it('stores what Google sent with a scan', async () => {
    global.fetch = jest.fn().mockResolvedValue(json({ totalItems: 1, items: [{ volumeInfo: { title: 'T', description: 'About it.' } }] }));
    mockSql([
      [SHELF, shelf],
      [/SELECT \* FROM books WHERE isbn/, []],
      [/SELECT key, value FROM system_settings/, [{ key: 'enable_google_books', value: 'true' }]],
      [/INSERT INTO books/, [{ id: 7, title: 'T' }]],
      [/SELECT id FROM user_books/, []],
      [/INSERT INTO user_books/, [{ id: 9 }]],
    ], { authenticatedAs: 'owner' });

    const res = await request(app).post(`/api/books/scan/${ISBN}`).set('Cookie', authCookie('owner')).send({ bookshelfId: 100 });
    expect(res.status).toBe(201);
    expect(sqlCalls().find((c) => /INSERT INTO books/.test(c.sql)).params[7]).toBe('About it.');
  });

  it('stores one typed in by hand', async () => {
    mockSql([
      [SHELF, shelf],
      [/INSERT INTO books/, [{ id: 7, title: 'T' }]],
      [/SELECT id FROM user_books/, []],
      [/INSERT INTO user_books/, [{ id: 9 }]],
    ], { authenticatedAs: 'owner' });

    const res = await request(app).post('/api/books/manual').set('Cookie', authCookie('owner'))
      .send({ bookshelfId: 100, title: 'T', description: ' Mine. ' });
    expect(res.status).toBe(201);
    expect(sqlCalls().find((c) => /INSERT INTO books/.test(c.sql)).params[7]).toBe('Mine.');
  });

  it('answers with the enriched row when the book was already in the catalog', async () => {
    mockSql([
      [SHELF, shelf],
      [/SELECT \* FROM books WHERE isbn/, [{ id: 7, isbn: ISBN, title: 'T', description: null }]],
      [/UPDATE books/, [{ id: 7, isbn: ISBN, title: 'T', description: 'New.' }]],
      [/SELECT id FROM user_books/, []],
      [/INSERT INTO user_books/, [{ id: 9 }]],
    ], { authenticatedAs: 'owner' });

    const res = await request(app).post('/api/books/manual').set('Cookie', authCookie('owner'))
      .send({ bookshelfId: 100, isbn: ISBN, title: 'T', description: 'New.' });
    expect(res.body.book.description).toBe('New.');
  });
});
