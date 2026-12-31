/** Importing a spreadsheet, start to finish. */
import React from 'react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ImportBooks from '../components/ImportBooks';

let scan;
const sent = (url) => fetch.mock.calls.filter(([u]) => String(u).startsWith(url)).map(([u, o]) => ({ url: u, ...JSON.parse(o?.body || '{}') }));
beforeEach(() => {
  scan = () => ({ ok: true, status: 201 });
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/bookshelves') return { ok: true, json: async () => [{ id: 4, name: 'Hall', role: 'owner' }, { id: 5, name: 'Theirs', role: 'view' }] };
    if (String(url).startsWith('/api/books/scan/')) return { json: async () => ({}), ...scan(url) };
    return { ok: true, status: 201, json: async () => ({}) };
  }));
});
afterEach(() => vi.unstubAllGlobals());

const choose = async (text, name = 'mine.csv') => {
  render(<ImportBooks onClose={() => {}} />);
  await screen.findByLabelText('CSV or JSON file');
  await userEvent.upload(screen.getByLabelText('CSV or JSON file'), new File([text], name), { applyAccept: false });
};

it('reads our own export back, matching its columns', async () => {
  await choose('\uFEFFTitle,Author,ISBN,Shelf,Place,Read,Notes\r\n"Emma, again",Austen,978-0-14-143958-7,Old,"Oak case, 2",Yes,\r\nNo Code,Me,,Old,,No,hi\r\n');
  expect(await screen.findByText('Emma, again')).toBeInTheDocument();
  expect(screen.getByLabelText('Place')).toHaveValue('Place');
  expect(screen.queryByRole('option', { name: 'Theirs' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Import 2 books' }));
  expect(await screen.findByText('Added 2 books.', {}, { timeout: 3000 })).toBeInTheDocument();
  expect(sent('/api/books/scan/')).toEqual([{ url: '/api/books/scan/9780141439587', bookshelfId: '4', physicalLocation: 'Oak case, 2', notes: '' }]);
  expect(sent('/api/books/manual')).toEqual([expect.objectContaining({ title: 'No Code', author: 'Me', notes: 'hi', isbn: null })]);
});

it('uses what the file says when the ISBN finds nothing, and reports duplicates', async () => {
  scan = (url) => (url.endsWith('1') ? { ok: false, status: 404 } : { ok: false, status: 409 });
  await choose('title,isbn\nLost,9780000000001\nTwice,9780000000002\n');
  await userEvent.click(await screen.findByRole('button', { name: 'Import 2 books' }));
  expect(await screen.findByText('Added 1 book. 1 already there.', {}, { timeout: 3000 })).toBeInTheDocument();
  expect(sent('/api/books/manual')).toHaveLength(1);
});

it.each([['notes.txt', 'x', /CSV or JSON file\. From Excel/], ['bad.json', '{oops', /Could not find any books/], ['empty.csv', '', /Could not find any books/]])(
  'explains a file it cannot use: %s', async (name, text, message) => {
    await choose(text, name);
    expect(await screen.findByText(message)).toBeInTheDocument();
  });
