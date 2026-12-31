/** A long description must not push the facts off a phone screen. */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import BookshelfDetails from '../pages/BookshelfDetails';

async function openBook(description) {
  const shelf = {
    id: 4, name: 'Living Room', isOwner: true, accessRole: 'owner',
    books: [{ mapping_id: 7, isbn: '9780441013593', title: 'Dune', description }],
  };
  global.fetch = vi.fn(async (url) => ({ ok: true, json: async () => (String(url).endsWith('/bookshelves/4') ? shelf : []) }));
  render(
    <MemoryRouter initialEntries={['/bookshelves/4?book=7']}>
      <Routes><Route path="/bookshelves/:id" element={<BookshelfDetails />} /></Routes>
    </MemoryRouter>
  );
  await screen.findByRole('dialog');
}

describe('the description on a book page', () => {
  it('shows a short one whole', async () => {
    await openBook('Sand and spice.');
    expect(screen.getByText('Sand and spice.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Read more' })).not.toBeInTheDocument();
  });

  it('folds a long one until asked', async () => {
    const text = 'Sand and spice. '.repeat(40).trim();
    await openBook(text);
    expect(screen.getByText(text)).toHaveClass('book-about-folded');
    fireEvent.click(screen.getByRole('button', { name: 'Read more' }));
    expect(screen.getByText(text)).not.toHaveClass('book-about-folded');
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('leaves the section out when there is none', async () => {
    await openBook(null);
    expect(screen.queryByText('About this book')).not.toBeInTheDocument();
  });
});
