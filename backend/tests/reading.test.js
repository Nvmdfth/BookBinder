/** Reading status, lending, yearly stats, and the series and genre lookup. */
const request = require('supertest');
const { app, mockSql, sqlCalls, authCookie } = require('./helpers/testApp');
const { parseSeries, genreOf } = require('../src/utils/bookFacts');
const { fillFacts } = require('../src/services/bookFacts');
const { readDay, isFuture } = require('../src/utils/dates');

const send = (method, url, body) => request(app)[method](url).set('Cookie', authCookie('owner')).send(body);
const ran = (pattern) => sqlCalls().find(({ sql }) => pattern.test(sql));

describe('dates', () => {
  it.each([['2026-02-28', '2026-02-28'], ['', null], [null, null], ['2026-02-31', undefined], ['0026-01-01', undefined], ['soon', undefined], [5, undefined]])(
    'reads %p as %p', (value, day) => expect(readDay(value)).toBe(day));
  it('allows today everywhere, and not next week', () => {
    const day = (ms) => new Date(Date.now() + ms).toISOString().slice(0, 10);
    expect([isFuture(day(0)), isFuture(day(7 * 86400000)), isFuture(null)]).toEqual([false, true, false]);
  });
});

describe('PUT /api/copies/:id/reading', () => {
  const row = { mapping_id: 7, is_read: true, started_on: '2026-03-01', finished_on: '2026-03-09', rating: 4 };
  const mine = (found = [{ id: 7 }], saved = row) => mockSql([
    [/SELECT id FROM user_books WHERE id = \$2/, found], [/UPDATE user_books/, [saved]], [/started_on::text, finished_on::text, rating FROM user_books/, [saved]],
  ]);

  it('saves a status, dates and stars together', async () => {
    mine();
    const res = await send('put', '/api/copies/7/reading', { status: 'read', today: '2026-03-10', finishedOn: '2026-03-09', rating: 4 });
    expect(res.body).toEqual(row);
    expect(ran(/reading_status = CASE/).params).toEqual([[7], 'read', '2026-03-10']);
    expect(ran(/SET finished_on = \$2, rating = \$3/).params).toEqual([7, '2026-03-09', 4]);
  });

  it.each([[{ status: 'burnt' }], [{ rating: 6 }], [{ rating: '5' }], [{ startedOn: '2026-13-01' }], [{ finishedOn: '2199-01-01' }]])(
    'refuses %j', async (body) => {
      mine();
      expect((await send('put', '/api/copies/7/reading', body)).status).toBe(400);
      expect(ran(/UPDATE/)).toBeUndefined();
    });

  it('refuses to finish before starting, and someone else\'s book', async () => {
    mine(undefined, { ...row, finished_on: '2026-02-01' });
    expect((await send('put', '/api/copies/7/reading', { finishedOn: '2026-02-01' })).status).toBe(400);
    expect(ran(/^ROLLBACK/)).toBeDefined();
    mine([]);
    expect((await send('put', '/api/copies/7/reading', { rating: 1 })).status).toBe(403);
  });
});

describe('lending', () => {
  const lend = { mappingId: 7, borrower: ' Sam ', lentOn: '2026-01-02', dueOn: '2026-02-01' };

  it('lends a book, once', async () => {
    mockSql([[/INSERT INTO loans/, [{ loan_id: 1 }]]]);
    expect((await send('post', '/api/loans', lend)).status).toBe(201);
    expect(ran(/INSERT INTO loans/).params).toEqual([1, 7, 'Sam', '2026-01-02', '2026-02-01']);
    mockSql([[/INSERT INTO loans/, () => { throw Object.assign(new Error('dup'), { code: '23505' }); }]]);
    expect((await send('post', '/api/loans', lend)).status).toBe(409);
    mockSql([[/INSERT INTO loans/, []]]);
    expect((await send('post', '/api/loans', lend)).status).toBe(404);
  });

  it.each([[{ borrower: ' ' }], [{ lentOn: null }], [{ dueOn: '2025-12-01' }], [{ dueOn: 'later' }], [{ mappingId: 'x' }]])('refuses %j', async (change) => {
    mockSql([]);
    expect((await send('post', '/api/loans', { ...lend, ...change })).status).toBe(400);
  });

  it('changes only what was sent', async () => {
    mockSql([[/UPDATE loans/, [{ loan_id: 3 }]]]);
    await send('put', '/api/loans/3', { returnedOn: '2026-01-20' });
    const { sql, params } = ran(/UPDATE loans/);
    expect(sql).toMatch(/SET returned_on = \$3\s+WHERE/);
    expect(params).toEqual([1, 3, '2026-01-20']);
    expect((await send('put', '/api/loans/3', {})).status).toBe(400);
  });
});

it('adds up a year', async () => {
  const book = (finished_on, page_count, genre, rating) => ({ finished_on, page_count, genre, rating });
  mockSql([
    [/SELECT DISTINCT EXTRACT/, [{ year: 2026 }]], [/COUNT\(DISTINCT/, [{ count: 5 }]],
    [/SELECT DISTINCT ON/, [book('2026-03-31', 300, 'Horror', 5), book('2026-03-01', null, 'Horror', null), book('2026-01-09', 100, null, 4)]],
  ]);
  const { body } = await request(app).get('/api/stats?year=2026').set('Cookie', authCookie('owner'));
  expect(body).toMatchObject({ pages: 400, rating: 4.5, undated: 5, genres: [{ genre: 'Horror', count: 2 }] });
  expect(body.months.slice(0, 3)).toEqual([1, 0, 2]);
});

describe('series and genre', () => {
  it.each([
    ['Holly Gibney, 3', 'Holly Gibney', '3'], ['A Virgil Flowers novel -- bk. 11', 'Virgil Flowers', '11'],
    ['The Empyrean (#1)', 'The Empyrean', '1'], ['Souls Trilogy #2', 'Souls Trilogy', '2'], ['Discworld, Book 8', 'Discworld', '8'],
  ])('reads %s', (text, series, number) => expect(parseSeries(text)).toEqual({ series, number }));

  it.each(['Penguin classics', 'Bantam Classics 12', 'Vol. 3', '12', ''])('ignores %p', (text) => expect(parseSeries(text)).toBeNull());

  it.each([
    [['Fiction, thrillers, general', 'Horror', 'Fiction, horror'], 'Horror'],
    [['Science fiction', 'Dune (Imaginary place)'], 'Science fiction'],
    [['Clergy, fiction', 'Biography', 'Fiction'], 'Fiction'],
    [['Cooking, Italian'], 'Cooking'],
    [['Nonfiction', 'World War, history'], 'History'],
    [['nyt:hardcover-fiction=2024-05-12', 'New York Times bestseller'], null],
    [undefined, null],
  ])('files %j under %s', (subjects, genre) => expect(genreOf(subjects)).toBe(genre));

  describe('looking them up', () => {
    const book = { id: 5, isbn: '9780441172719', title: 'Dune' };
    let queue;
    const setup = () => {
      queue = [[book], []];
      mockSql([[/FROM system_settings/, [{ key: 'enable_open_library', value: 'true' }]], [/details_checked_at IS NULL/, () => queue.shift()], [/UPDATE books/, []]]);
    };
    const answer = (byUrl) => { global.fetch = jest.fn(async (url) => { const [, body, status = 200] = byUrl.find(([p]) => url.includes(p)) || [0, {}, 404]; return { ok: status < 400, status, json: async () => body }; }); };
    afterEach(() => { delete global.fetch; });

    it('follows a linked series and saves what it finds', async () => {
      setup();
      answer([['/isbn/', { title: 'Dune', works: [{ key: '/works/OL1W' }] }], ['/works/', { subjects: ['Science fiction'], series: [{ series: { key: '/series/OL2L' }, position: '1' }] }], ['/series/', { name: 'Dune' }]]);
      expect(await fillFacts({ pauseMs: 0 })).toBe(1);
      expect(ran(/UPDATE books/).params).toEqual([5, 'Science fiction', 'Dune', '1']);
    });

    it('does not use an answer about another book, and does not ask again', async () => {
      setup();
      answer([['/isbn/', { title: 'Cooking for One', series: ['Meals, 3'], subjects: ['Cooking'] }]]);
      await fillFacts({ pauseMs: 0 });
      expect(ran(/UPDATE books/).params).toEqual([5, null, null, null]);
    });

    it('tries again later when the service is unwell', async () => {
      setup();
      answer([['/isbn/', {}, 503]]);
      await expect(fillFacts({ pauseMs: 0 })).rejects.toThrow('503');
      expect(ran(/UPDATE books/)).toBeUndefined();
    });
  });
});
