/** Reading status, lending and the yearly page. */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import LoanCard from '../components/LoanCard';
import ReadingCard from '../components/ReadingCard';
import Stats from '../pages/Stats';
import { today } from '../utils/day';

let reply;
const sent = () => fetch.mock.calls.filter(([, o]) => o?.body).map(([url, o]) => [o.method, url, JSON.parse(o.body)]);
beforeEach(() => {
  reply = {};
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => reply })));
});
afterEach(() => vi.unstubAllGlobals());

describe('ReadingCard', () => {
  const book = { mapping_id: 7, is_read: true, started_on: null, finished_on: null, rating: 3 };

  it('changes status, and a second tap clears it', async () => {
    const onSaved = vi.fn();
    render(<ReadingCard book={book} canEdit onSaved={onSaved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reading' }));
    await userEvent.click(screen.getByRole('button', { name: 'Read' }));
    expect(sent().map(([, , b]) => b.status)).toEqual(['reading', 'none']);
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  it('saves a date on leaving the field, and only if it changed', async () => {
    render(<ReadingCard book={book} canEdit onSaved={() => {}} />);
    const finished = screen.getByLabelText('Finished');
    fireEvent.blur(finished);
    expect(sent()).toHaveLength(0);
    fireEvent.change(finished, { target: { value: '2026-02-03' } });
    fireEvent.blur(finished);
    await waitFor(() => expect(sent()).toEqual([['PUT', '/api/copies/7/reading', { today: today(), finishedOn: '2026-02-03' }]]));
  });

  it('takes the stars off when the same one is tapped', async () => {
    render(<ReadingCard book={book} canEdit onSaved={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: '3 stars' }));
    expect(sent()[0][2].rating).toBeNull();
  });

  it('only tells someone who cannot edit', () => {
    render(<ReadingCard book={book} canEdit={false} />);
    expect(screen.getByText('Read, 3 of 5 stars')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('LoanCard', () => {
  it('lends a book', async () => {
    reply = { loan_id: 5, borrower: 'Sam', lent_on: today(), due_on: null };
    const onSaved = vi.fn();
    render(<LoanCard book={{ mapping_id: 7 }} canEdit onSaved={onSaved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Lend to someone' }));
    await userEvent.type(screen.getByLabelText('Who has it?'), 'Sam');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ is_lent: true, ...reply }));
    expect(sent()).toEqual([['POST', '/api/loans', { mappingId: 7, borrower: 'Sam', lentOn: today(), dueOn: null }]]);
  });

  it('says when it is overdue, and takes it back', async () => {
    const onBack = vi.fn();
    render(<LoanCard book={{ mapping_id: 7, is_lent: true, loan_id: 5, borrower: 'Sam', lent_on: '2020-01-01', due_on: '2020-02-01' }} canEdit onBack={onBack} />);
    expect(screen.getByText(/^Overdue since .*2020/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: "It's back" }));
    await waitFor(() => expect(onBack).toHaveBeenCalled());
    expect(sent()[0]).toEqual(['PUT', '/api/loans/5', { returnedOn: today() }]);
  });

  it('keeps the borrower from people who can only look', () => {
    render(<LoanCard book={{ mapping_id: 7, is_lent: true }} canEdit={false} />);
    expect(screen.getByText('Lent out')).toBeInTheDocument();
  });
});

describe('Stats', () => {
  const show = () => render(<MemoryRouter><Stats /></MemoryRouter>);

  it('shows the year in figures, months and titles', async () => {
    reply = {
      year: 2026, years: [2026, 2024], undated: 2, pages: 712, rating: 4.5, months: [0, 0, 2, 0, 0, 0, 0, 0, 0, 1, 0, 0],
      genres: [{ genre: 'Horror', count: 2 }], books: ['A', 'B', 'C'].map((title, i) => ({ mapping_id: i, bookshelf_id: 4, title, isbn: `${i}`, finished_on: '2026-03-01' })),
    };
    show();
    expect(await screen.findByText('712')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /March: 2 books/ })).toBeInTheDocument();
    expect(screen.getByText(/2 books marked as read have no finish date/)).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Year' })).getAllByRole('button').map((b) => b.textContent)).toContain('2024');
  });

  it('says how to start when there is nothing', async () => {
    reply = { year: 2026, years: [], undated: 0, months: Array(12).fill(0), genres: [], books: [] };
    show();
    expect(await screen.findByText('Nothing finished in 2026')).toBeInTheDocument();
  });
});
