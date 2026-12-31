/** Choosing several books and changing them together. */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import BookshelfDetails from '../pages/BookshelfDetails';
import { filterBooks, NO_PLACE } from '../utils/shelf';

const book = (n, title, place = null) => ({ mapping_id: n, isbn: `x${n}`, title, author: 'A', is_read: false, physical_location: place });
const shelf = (over = {}) => ({
  id: 4, name: 'Living Room', description: '', ownerEmail: 'me@library.com', isOwner: true, isWishlist: false,
  accessRole: 'owner', books: [book(1, 'Dune'), book(2, 'Emma', 'Oak case'), book(3, 'Ulysses')], ...over,
});

let answer;
let data;
const bulkCalls = () => fetch.mock.calls.filter(([u]) => u === '/api/copies/bulk').map(([, o]) => JSON.parse(o.body));

beforeEach(() => {
  data = shelf();
  answer = (body) => ({ ok: true, json: async () => ({ changed: body.mappingIds.length, movedIds: body.mappingIds }) });
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (url === '/api/copies/bulk') return answer(JSON.parse(options.body));
    if (url === '/api/copies/places') return { ok: true, json: async () => [{ place: 'Hall', books: 9 }] };
    if (url === '/api/bookshelves/4') return { ok: true, json: async () => data };
    if (url === '/api/bookshelves') return { ok: true, json: async () => [{ id: 9, name: 'Study', role: 'owner' }] };
    return { ok: true, json: async () => [] };
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function select(...titles) {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/bookshelves/4']}>
      <Routes><Route path="/bookshelves/:id" element={<BookshelfDetails />} /></Routes>
    </MemoryRouter>
  );
  await user.click(await screen.findByRole('button', { name: 'Select' }));
  for (const t of titles) await user.click(screen.getByRole('button', { name: new RegExp(`^${t}`) }));
  return { user, bar: within(screen.getByRole('region', { name: 'Selected books' })) };
}

describe('selecting several books', () => {
  it('places them all with one request, then waits for the next row', async () => {
    const { user, bar } = await select('Dune', 'Ulysses');
    expect(bar.getByText('2 selected')).toBeInTheDocument();
    await user.click(bar.getByRole('button', { name: 'Set place' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hall' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Set place' }));

    expect(await screen.findByText('2 books now in Hall.')).toBeInTheDocument();
    expect(bulkCalls()).toEqual([{ action: 'place', mappingIds: [1, 3], place: 'Hall' }]);
    expect(bar.getByText('Choose books')).toBeInTheDocument();
  });

  it('says when a place is about to be replaced', async () => {
    const { user, bar } = await select('Dune', 'Emma');
    await user.click(bar.getByRole('button', { name: 'Set place' }));
    expect(screen.getByText(/1 book already has a place/)).toBeInTheDocument();
  });

  it('keeps books the target shelf already had, and says so', async () => {
    answer = () => ({ ok: true, json: async () => ({ changed: 1, movedIds: [1] }) });
    const { user, bar } = await select('Dune', 'Ulysses');
    await user.click(bar.getByRole('button', { name: 'Move' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Study' }));
    expect(await screen.findByText(/Moved 1 book to Study\. 1 already there/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Dune/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Ulysses/ })).toBeInTheDocument();
  });

  it('keeps the ticks when the server refuses, so nothing has to be redone', async () => {
    answer = () => ({ ok: false, json: async () => ({ error: 'Not yours.' }) });
    const { user, bar } = await select('Dune');
    await user.click(bar.getByRole('button', { name: 'Mark read' }));
    expect(await screen.findByText('Not yours.')).toBeInTheDocument();
    expect(bar.getByText('1 selected')).toBeInTheDocument();
  });

  it('removes together and brings all of them back on undo', async () => {
    const { user, bar } = await select('Dune', 'Emma');
    await user.click(bar.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('Removed 2 books.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /^Dune/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Emma/ })).toBeInTheDocument();
    expect(bulkCalls()).toEqual([]);
  });

  it('is not offered to someone who can only look', async () => {
    data = shelf({ isOwner: false, accessRole: 'view' });
    render(
      <MemoryRouter initialEntries={['/bookshelves/4']}>
        <Routes><Route path="/bookshelves/:id" element={<BookshelfDetails />} /></Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /^Dune/ })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument();
  });
});

describe('No place yet', () => {
  it('finds books with no place, counting blank ones', () => {
    const books = [book(1, 'A'), book(2, 'B', '  '), book(3, 'C', 'Hall')];
    expect(filterBooks(books, { locationFilter: NO_PLACE }).map((b) => b.title)).toEqual(['A', 'B']);
  });
});
