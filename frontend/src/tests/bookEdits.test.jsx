/** Correcting one copy, and marking it read without opening it. */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import BookshelfDetails from '../pages/BookshelfDetails';
import { today } from '../utils/day';

const DUNE = {
  mapping_id: 7, isbn: '9780441013593', title: 'Dune', author: 'Frank Herbert', publisher: 'Unknown Publisher',
  page_count: 412, is_read: false, is_edited: true, physical_location: 'Hall',
};
let role;
const puts = () => fetch.mock.calls.filter(([, o]) => o?.method === 'PUT').map(([, o]) => JSON.parse(o.body));

beforeEach(() => {
  role = 'owner';
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (options?.method === 'PUT') {
      const { details, status, finishedOn } = JSON.parse(options.body);
      if (url.endsWith('/reading')) {
        return { ok: true, json: async () => ({ is_read: status !== 'none', reading_status: null, finished_on: finishedOn || null }) };
      }
      return {
        ok: true,
        json: async () => ({
          mapping: { physical_location: 'Hall', notes: null, is_read: false },
          ...(details !== undefined && { book: { ...DUNE, title: details?.title || 'Original' }, isEdited: Boolean(details) }),
        }),
      };
    }
    if (url === '/api/bookshelves/4') {
      return { ok: true, json: async () => ({ id: 4, name: 'Hall', isOwner: role === 'owner', accessRole: role, ownerEmail: 'a@b.c', books: [DUNE] }) };
    }
    return { ok: true, json: async () => [] };
  }));
});
afterEach(() => vi.unstubAllGlobals());

const open = (query = '') => render(
  <MemoryRouter initialEntries={[`/bookshelves/4${query}`]}>
    <Routes><Route path="/bookshelves/:id" element={<BookshelfDetails />} /></Routes>
  </MemoryRouter>
);

async function editForm() {
  const user = userEvent.setup();
  open('?book=7');
  await user.click(await screen.findByRole('button', { name: 'Edit or move' }));
  const form = within(screen.getByRole('dialog'));
  await user.click(form.getByText('Fix the title, author, cover or description'));
  return { user, form };
}

describe('correcting a book', () => {
  it('sends only the detail that changed and shows it', async () => {
    const { user, form } = await editForm();
    await user.clear(form.getByLabelText('Title'));
    await user.type(form.getByLabelText('Title'), 'Dune Messiah');
    await user.click(form.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: /^Dune Messiah/ })).toBeInTheDocument();
    expect(puts()[0].details).toEqual({ title: 'Dune Messiah' });
  });

  it('sends no details when only the place changed', async () => {
    const { user, form } = await editForm();
    await user.type(form.getByLabelText('Where it lives'), ' 2');
    await user.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).not.toHaveProperty('details');
  });

  it('can put the original details back', async () => {
    const { user, form } = await editForm();
    await user.click(form.getByRole('button', { name: 'Put the original details back' }));
    expect(await screen.findByRole('button', { name: /^Original/ })).toBeInTheDocument();
    expect(puts()[0].details).toBeNull();
  });
});

describe('marking read from the covers', () => {
  it('takes one tap', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'Read Dune' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Read Dune' })).toHaveAttribute('aria-pressed', 'true'));
    expect(puts()).toEqual([{ status: 'read', today: today() }]);

    // Offered rather than assumed
    await user.click(screen.getByRole('button', { name: 'Finished today' }));
    await waitFor(() => expect(puts()[1]).toEqual({ finishedOn: today(), today: today() }));
  });

  it('is not offered to someone who can only look', async () => {
    role = 'view';
    open();
    await screen.findByRole('button', { name: /^Dune/ });
    expect(screen.queryByRole('button', { name: 'Read Dune' })).not.toBeInTheDocument();
  });
});
