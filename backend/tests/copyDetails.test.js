/** A correction to a book belongs to one copy, never to everyone's. */
const request = require('supertest');
const { app, mockSql, sqlCalls, authCookie } = require('./helpers/testApp');
const { readDetails, editsFor } = require('../src/utils/copyDetails');

const SHARED = {
  id: 42, isbn: '9780306406157', title: 'Shared Title', author: 'A. Author', publisher: 'Pub',
  cover_image_url: 'https://covers.example/a.jpg', page_count: 300, publication_date: '1999', description: null,
};
const SHELF = [/SELECT b.id, b.user_id, b.name, u.is_disabled/, [{ id: 100, user_id: 1, name: 'Shelf', owner_disabled: false }]];
const BOOK = [/SELECT \* FROM books WHERE/, [SHARED]];
const catalogWrites = () => sqlCalls().filter(({ sql }) => /UPDATE books|INSERT INTO books/.test(sql));

describe('editsFor', () => {
  it('keeps only what differs from the shared record', () => {
    expect(editsFor(SHARED, readDetails({ title: ' Mine ', author: 'A. Author', pageCount: '300' }))).toEqual({ title: 'Mine' });
    expect(editsFor(SHARED, readDetails({ title: 'Shared Title' }))).toBeNull();
  });

  it('records a cleared field, so a wrong cover can be taken off', () => {
    expect(editsFor(SHARED, readDetails({ coverImageUrl: '' }))).toEqual({ cover_image_url: null });
  });

  it('caps text to what the columns hold, since Postgres would fail every later read', () => {
    const d = readDetails({ title: 'x'.repeat(900), publicationDate: '9'.repeat(300), pageCount: '99999999999' });
    expect([d.title.length, d.publication_date.length, d.page_count]).toEqual([255, 100, null]);
  });
});

describe('typing in a book everyone already shares', () => {
  it('files the differences on the copy and leaves the shared record alone', async () => {
    mockSql([SHELF, BOOK, [/SELECT id FROM user_books/, []], [/INSERT INTO user_books/, [{ id: 7 }]]]);
    const res = await request(app).post('/api/books/manual').set('Cookie', authCookie('owner'))
      .send({ bookshelfId: 100, isbn: SHARED.isbn, title: 'My Title', author: '', pageCount: '300' });

    expect(res.status).toBe(201);
    expect(catalogWrites()).toEqual([]);
    const insert = sqlCalls().find(({ sql }) => /INSERT INTO user_books/.test(sql));
    expect(JSON.parse(insert.params[5])).toEqual({ title: 'My Title' });
    expect(res.body.book).toMatchObject({ title: 'My Title', author: 'A. Author' });
  });
});

describe('editing a copy', () => {
  const mapping = (edits = null) => [/SELECT bookshelf_id, book_id/, [{ bookshelf_id: 100, book_id: 42, is_read: false, edits }]];
  const UPDATE = [/UPDATE user_books/, [{ id: 7 }]];
  const put = (body) => request(app).put('/api/books/mapping/7').set('Cookie', authCookie('owner')).send(body);
  const saved = () => sqlCalls().find(({ sql }) => /UPDATE user_books/.test(sql)).params[5];

  it('stores the correction on the mapping only', async () => {
    mockSql([SHELF, BOOK, mapping(), UPDATE]);
    const res = await put({ details: { title: 'Right Title' } });
    expect(res.body).toMatchObject({ isEdited: true, book: { title: 'Right Title', author: 'A. Author' } });
    expect(JSON.parse(saved())).toEqual({ title: 'Right Title' });
    expect(catalogWrites()).toEqual([]);
  });

  it('leaves earlier corrections in place when only the location changes', async () => {
    mockSql([SHELF, BOOK, mapping({ title: 'Kept' }), UPDATE]);
    await put({ physicalLocation: 'Row 2' });
    expect(JSON.parse(saved())).toEqual({ title: 'Kept' });
  });

  it('puts the originals back when asked', async () => {
    mockSql([SHELF, BOOK, mapping({ title: 'Old' }), UPDATE]);
    await put({ details: null });
    expect(saved()).toBeNull();
  });

  it('refuses an empty title', async () => {
    mockSql([SHELF, BOOK, mapping(), UPDATE]);
    expect((await put({ details: { title: ' ' } })).status).toBe(400);
  });
});

describe('the shared record', () => {
  it('cannot be edited by an ordinary user', async () => {
    mockSql([[/UPDATE books/, [SHARED]]]);
    const res = await request(app).put('/api/books/42').set('Cookie', authCookie('owner')).send({ title: 'Vandalised' });
    expect(res.status).toBe(403);
    expect(catalogWrites()).toEqual([]);
  });

  it('can be edited by an admin', async () => {
    mockSql([[/UPDATE books/, [SHARED]]], { authenticatedAs: 'admin' });
    const res = await request(app).put('/api/books/42').set('Cookie', authCookie('admin')).send({ title: 'Fixed' });
    expect(res.status).toBe(200);
  });
});
