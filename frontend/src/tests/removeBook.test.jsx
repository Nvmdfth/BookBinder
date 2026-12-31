/**
 * Removing a book is held back until the undo window closes. The two failures
 * that matter: an undone removal that still reaches the server, and a removal
 * that is lost because the user left the page first.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import BookshelfDetails from '../pages/BookshelfDetails';

const SHELF = {
  id: 4, name: 'Living Room', description: '', ownerEmail: 'me@library.com',
  isOwner: true, isWishlist: false, accessRole: 'owner',
  books: [
    { mapping_id: 7, isbn: '9780441013593', title: 'Dune', author: 'Frank Herbert', is_read: false },
    { mapping_id: 8, isbn: '9780547928227', title: 'The Hobbit', author: 'J.R.R. Tolkien', is_read: false },
  ],
};

let deleteOk;
const deletes = () => global.fetch.mock.calls.filter(([url]) => String(url).endsWith('/delete'));

beforeEach(() => {
  vi.useFakeTimers();
  deleteOk = true;
  global.fetch = vi.fn(async (url) => {
    if (String(url).endsWith('/delete')) return { ok: deleteOk, json: async () => ({}) };
    if (String(url).includes('/api/bookshelves/4')) return { ok: true, json: async () => SHELF };
    return { ok: true, json: async () => [] };
  });
});
afterEach(() => vi.useRealTimers());

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function removeDune() {
  const view = render(
    <MemoryRouter initialEntries={['/bookshelves/4?book=7']}>
      <Routes><Route path="/bookshelves/:id" element={<BookshelfDetails />} /></Routes>
    </MemoryRouter>
  );
  await settle();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove from shelf' }));
  return view;
}

const dune = () => screen.queryByRole('button', { name: /^Dune/ });

describe('removing a book', () => {
  it('takes it off the shelf at once and tells the server after the undo window', async () => {
    await removeDune();
    expect(dune()).not.toBeInTheDocument();
    expect(deletes()).toHaveLength(0);

    await settle(7000);
    expect(deletes()).toEqual([['/api/books/mapping/7/delete', expect.objectContaining({ method: 'POST' })]]);
  });

  it('never reaches the server once undone', async () => {
    await removeDune();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(dune()).toBeInTheDocument();

    await settle(20000);
    expect(deletes()).toHaveLength(0);
  });

  it('commits straight away when the user leaves the page', async () => {
    const view = await removeDune();
    view.unmount();
    expect(deletes()).toEqual([['/api/books/mapping/7/delete', expect.objectContaining({ keepalive: true })]]);
  });

  it('puts the book back when the server refuses', async () => {
    deleteOk = false;
    await removeDune();
    await settle(7000);
    expect(dune()).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not remove dune/i);
  });
});
