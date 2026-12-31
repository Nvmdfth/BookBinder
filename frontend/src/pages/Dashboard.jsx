import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, BarChart3, ChevronRight, Dices, MapPin, Plus, RefreshCw, Search } from 'lucide-react';
import BookVolume from '../components/BookVolume';
import PageHeader from '../components/PageHeader';
import ShelfRail from '../components/ShelfRail';
import { MiniShelf } from '../components/Spine';
import Modal from '../components/Modal';
import Toast from '../components/Toast';
import LibrarySearchModal from '../components/LibrarySearchModal';
import { clothFor, seedOf, spineSize } from '../utils/binding';
import { api } from '../utils/api';
import { isOverdue } from '../utils/day';
import { dueNote, giveBack } from '../utils/reading';
import { sortBooks } from '../utils/shelf';

/** Most spines drawn on the library shelf; the rest live on their own shelves. */
const RAIL_LIMIT = 40;

const plural = (count, one, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

/** How a shelf that is not simply yours introduces itself. */
function shelfNote(shelf) {
  if (shelf.role === 'collaborator') return `${shelf.owner_email}, you can edit`;
  if (shelf.role === 'view') return `${shelf.owner_email}, view only`;
  return shelf.description || (shelf.is_wishlist ? 'Books you want to read' : 'No description yet');
}

/**
 * Reading progress as a row of books. Up to forty marks stand for one book
 * each; past that they become proportional, because a hairline is not a book.
 */
function ReadTally({ books, volumes, read }) {
  const marks = Math.min(volumes, RAIL_LIMIT);
  const filled = read === 0 ? 0 : Math.max(1, Math.round((read / volumes) * marks));
  const done = books.filter((b) => b.is_read);
  return (
    <div className="tally" role="img" aria-label={`${read} of ${volumes} books read`}>
      {Array.from({ length: marks }, (_, i) => {
        const book = i < filled ? done[i] : books[i];
        return (
          <i
            key={i}
            style={{
              height: `${book ? Math.round(spineSize(book).height / 2.3) : 84}%`,
              background: i < filled ? (book ? clothFor(seedOf(book)) : 'var(--accent-color)') : undefined,
            }}
          />
        );
      })}
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [shelves, setShelves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // Books per shelf id, filled in after the list so the page never waits on it
  const [booksByShelf, setBooksByShelf] = useState({});

  // What is being read, and what is out on loan
  const [current, setCurrent] = useState({ reading: [], loans: [] });
  const [message, setMessage] = useState(null);

  // Create Modal Overlay State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');
  const [newShelfDesc, setNewShelfDesc] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState(null);

  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Book Roulette Modal State (Req v1.4)
  const [isRouletteModalOpen, setIsRouletteModalOpen] = useState(false);
  const [rouletteBook, setRouletteBook] = useState(null);
  const [rouletteLoading, setRouletteLoading] = useState(false);
  const [rouletteError, setRouletteError] = useState(null);

  const fetchRouletteBook = async () => {
    setRouletteLoading(true);
    setRouletteError(null);
    setRouletteBook(null);
    try {
      const res = await fetch('/api/books/roulette');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to select a random book.');
      }
      setRouletteBook(data);
    } catch (err) {
      console.error('Roulette fetch error:', err);
      setRouletteError(err.message || 'Failed to fetch selection.');
    } finally {
      setRouletteLoading(false);
    }
  };

  const handleOpenRoulette = () => {
    setIsRouletteModalOpen(true);
    fetchRouletteBook();
  };

  const handleCloseRoulette = () => {
    setIsRouletteModalOpen(false);
    setRouletteBook(null);
    setRouletteError(null);
  };

  /** The newest books on each shelf, for its spines. If this fails, shelves simply draw none. */
  const fetchBooks = async () => {
    try {
      const res = await fetch('/api/bookshelves/preview');
      const rows = res.ok ? await res.json() : [];
      const byShelf = {};
      for (const b of Array.isArray(rows) ? rows : []) (byShelf[b.bookshelf_id] ||= []).push(b);
      setBooksByShelf(byShelf);
    } catch (err) {
      console.warn('Shelf preview failed:', err);
    }
  };

  const fetchShelves = async () => {
    try {
      const res = await fetch('/api/bookshelves');
      if (!res.ok) throw new Error('Failed to retrieve bookshelves list.');
      const data = await res.json();
      setShelves(data);
      fetchBooks();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchCurrent = () =>
    api('/api/copies/current')
      .then(({ reading, loans }) => setCurrent({ reading: reading || [], loans: loans || [] }))
      .catch((err) => console.warn('Loans and reading failed to load:', err));

  const handleReturned = async (loan, day) => {
    try {
      await giveBack(loan.loan_id, day);
      setMessage(day === null ? null : {
        type: 'success', text: `${loan.title} is back from ${loan.borrower}.`, onUndo: () => handleReturned(loan, null),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
    fetchCurrent();
  };

  useEffect(() => {
    fetchShelves();
    fetchCurrent();
    // Runs once: fetchShelves is recreated every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateShelf = async (e) => {
    e.preventDefault();
    if (!newShelfName.trim()) return;

    setCreateLoading(true);
    setCreateError(null);
    try {
      const res = await fetch('/api/bookshelves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newShelfName, description: newShelfDesc }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to construct bookshelf.');

      setShelves((prev) => [...prev, data.bookshelf]);
      setIsModalOpen(false);
      setNewShelfName('');
      setNewShelfDesc('');
    } catch (err) {
      setCreateError(err.message);
    } finally {
      setCreateLoading(false);
    }
  };

  const personalShelves = shelves.filter((s) => s.role === 'owner');
  const sharedShelves = shelves.filter((s) => s.role !== 'owner');

  // Only shelves you own count towards your figures — a read-only window onto
  // someone else's cookbooks is not part of your library.
  const totals = personalShelves.reduce(
    (t, s) => ({
      volumes: t.volumes + (s.book_count || 0),
      read: t.read + (s.read_count || 0),
      added: t.added + (s.filed_this_month || 0),
    }),
    { volumes: 0, read: 0, added: 0 }
  );

  const myBooks = useMemo(() => {
    const all = shelves
      .filter((s) => s.role === 'owner')
      .flatMap((s) => booksByShelf[s.id] || []);
    return sortBooks(all, 'recent');
  }, [shelves, booksByShelf]);

  const overdue = current.loans.filter((l) => isOverdue(l.due_on)).length;
  const openBook = (book) => navigate(`/bookshelves/${book.bookshelf_id}?book=${book.mapping_id}`);

  const shelfRow = (shelf) => (
    <li key={shelf.id}>
      <Link to={`/bookshelves/${shelf.id}`} className="shelf-row">
        <span style={{ minWidth: 0 }}>
          <h3>{shelf.name}</h3>
          <p>{shelfNote(shelf)}</p>
        </span>
        <span className="shelf-row-count">
          {shelf.book_count ? shelf.book_count.toLocaleString() : 'Empty'}
          <ChevronRight size={20} aria-hidden="true" />
        </span>
        <MiniShelf books={booksByShelf[shelf.id]} />
      </Link>
    </li>
  );

  const subtitle = loading
    ? 'Finding your books'
    : totals.volumes === 0
      ? 'Nothing on the shelves yet'
      : `${plural(totals.volumes, 'book')} on ${plural(personalShelves.length, 'shelf', 'shelves')}`;

  return (
    <div>
      <PageHeader
        title="My library"
        subtitle={subtitle}
        actions={
          <button type="button" className="btn btn-dark" onClick={() => setIsSearchOpen(true)}>
            <Search size={20} />
            <span>Search</span>
          </button>
        }
      >
        {myBooks.length > 0 ? <ShelfRail books={myBooks.slice(0, RAIL_LIMIT)} onOpen={openBook} /> : null}
      </PageHeader>

      <Toast message={message} onDismiss={(shown) => setMessage((now) => (now === shown ? null : now))} />

      <div className="page-body">
        {error && (
          <p className="error-shake" role="alert" style={{ display: 'flex', gap: 8, color: 'var(--danger-text)' }}>
            <AlertTriangle size={20} style={{ flex: 'none' }} />
            {error}
          </p>
        )}

        {loading ? (
          <div className="skeleton" style={{ height: 220 }} />
        ) : (
          <div className={totals.volumes > 0 ? 'library-grid' : undefined}>
            {totals.volumes > 0 && (
              <section>
                <div className="section-head">
                  <h2>{totals.read.toLocaleString()} of {totals.volumes.toLocaleString()} read</h2>
                  {totals.added > 0 && <span className="text-muted">{totals.added} added this month</span>}
                </div>
                <ReadTally books={myBooks} volumes={totals.volumes} read={totals.read} />
                <button type="button" className="btn btn-secondary btn-block" style={{ marginTop: 18 }} onClick={handleOpenRoulette}>
                  <Dices size={20} />
                  <span>Pick an unread book for me</span>
                </button>
                <Link to="/stats" className="btn btn-ghost btn-block" style={{ marginTop: 6 }}>
                  <BarChart3 size={20} aria-hidden="true" />
                  <span>Your reading by year</span>
                </Link>

                {current.reading.length > 0 && (
                  <>
                    <h2 style={{ marginTop: 26 }}>Reading now</h2>
                    <div className="now-reading">
                      {current.reading.map((b) => (
                        <button key={b.mapping_id} type="button" className="cover-open" onClick={() => openBook(b)}>
                          <BookVolume title={b.title} author={b.author} coverUrl={b.cover_image_url} seed={seedOf(b)} />
                          <span className="cover-caption"><span className="cover-caption-title">{b.title}</span></span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {current.loans.length > 0 && (
                  <>
                    <div className="section-head" style={{ marginTop: 26 }}>
                      <h2>Lent out</h2>
                      {overdue > 0 && <span className="overdue">{overdue} overdue</span>}
                    </div>
                    {current.loans.map((l) => (
                      <div key={l.loan_id} className="book-row">
                        <button type="button" className="loan-open" onClick={() => openBook(l)}>
                          <strong>{l.title}</strong>
                          <span>{l.borrower}</span>
                          <span className={isOverdue(l.due_on) ? 'overdue' : 'text-muted'}>{dueNote(l)}</span>
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => handleReturned(l)} aria-label={`${l.title} is back`}>It&apos;s back</button>
                      </div>
                    ))}
                  </>
                )}
              </section>
            )}

            <section>
              <div className="section-head">
                <h2>Shelves</h2>
                <button type="button" className="btn btn-ghost" onClick={() => setIsModalOpen(true)}>
                  <Plus size={20} />
                  <span>New shelf</span>
                </button>
              </div>
              {personalShelves.length === 0 ? (
                <p className="text-muted">Make a shelf, then scan the barcodes on your books to fill it.</p>
              ) : (
                <ul className="shelf-list">{personalShelves.map(shelfRow)}</ul>
              )}

              <h2 style={{ marginTop: 38 }}>Shared with me</h2>
              {sharedShelves.length === 0 ? (
                <p className="text-muted" style={{ marginTop: 6 }}>Shelves other people share with you show up here.</p>
              ) : (
                <ul className="shelf-list">{sharedShelves.map(shelfRow)}</ul>
              )}
            </section>
          </div>
        )}
      </div>

      {isModalOpen && (
        <Modal onClose={() => setIsModalOpen(false)} title="New shelf" busy={createLoading}>
          <form onSubmit={handleCreateShelf}>
            <div className="form-group">
              <label className="form-label" htmlFor="shelf-name">Name</label>
              <input
                id="shelf-name"
                type="text"
                className="form-input"
                value={newShelfName}
                onChange={(e) => setNewShelfName(e.target.value)}
                placeholder="Living room, left bookcase"
                required
                disabled={createLoading}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="shelf-desc">
                Description <span className="form-optional">(optional)</span>
              </label>
              <textarea
                id="shelf-desc"
                className="form-input"
                value={newShelfDesc}
                onChange={(e) => setNewShelfDesc(e.target.value)}
                placeholder="Oak bookcase by the window"
                disabled={createLoading}
              />
              <p className="form-hint">Only you can see a new shelf. You can share it later.</p>
            </div>
            {createError && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: 14 }}>{createError}</p>}
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)} disabled={createLoading}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={createLoading || !newShelfName.trim()}>
                {createLoading ? 'Creating…' : 'Create shelf'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {isSearchOpen && (
        <LibrarySearchModal onClose={() => setIsSearchOpen(false)} onNavigate={navigate} />
      )}

      {isRouletteModalOpen && (
        <Modal onClose={handleCloseRoulette} title="Your next book" width="440px">
          <div aria-live="polite" style={{ minHeight: 300 }}>
            {rouletteLoading && (
              <p className="pick-book text-muted" style={{ paddingTop: 110 }}>
                <RefreshCw size={28} className="spin" />
                Choosing from your unread books
              </p>
            )}
            {rouletteError && <p style={{ paddingBlock: 40, textAlign: 'center' }}>{rouletteError}</p>}
            {!rouletteLoading && rouletteBook && (
              <div className="pick-book">
                <BookVolume
                  title={rouletteBook.title}
                  author={rouletteBook.author}
                  coverUrl={rouletteBook.cover_image_url}
                  seed={seedOf(rouletteBook)}
                  style={{ width: 190 }}
                />
                <h3>{rouletteBook.title}</h3>
                <p className="text-muted">{rouletteBook.author || 'Unknown author'}</p>
                <p style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <MapPin size={17} aria-hidden="true" />
                  {rouletteBook.bookshelf_name}
                </p>
              </div>
            )}
          </div>
          <div className="form-actions" style={{ marginTop: 22 }}>
            <button type="button" className="btn btn-secondary" onClick={fetchRouletteBook} disabled={rouletteLoading}>
              <Dices size={20} />
              <span>Another</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!rouletteBook}
              onClick={() => openBook(rouletteBook)}
            >
              Open book
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
