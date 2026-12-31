import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import Ask from '../components/Ask';
import BarcodeScanner from '../components/BarcodeScanner';
import BookVolume from '../components/BookVolume';
import LinkBox from '../components/LinkBox';
import LoanCard from '../components/LoanCard';
import Modal from '../components/Modal';
import PageHeader, { Foil } from '../components/PageHeader';
import PlaceField from '../components/PlaceField';
import ReadingCard from '../components/ReadingCard';
import SelectBar from '../components/SelectBar';
import ShelfRail from '../components/ShelfRail';
import { MiniShelf } from '../components/Spine';
import Toast from '../components/Toast';
import { api } from '../utils/api';
import { ean13Path } from '../utils/barcode';
import { isOverdue, today } from '../utils/day';
import { seedOf } from '../utils/binding';
import { NOT_LENT, giveBack, saveReading } from '../utils/reading';
import { usePlaces } from '../utils/usePlaces';
import { readSetting, writeSetting } from '../utils/storage';
import { filterBooks, sortBooks, locationsOf, genresOf, statesOf, hasPlace, NO_PLACE } from '../utils/shelf';
import {
  AlertTriangle, Check, ChevronRight, LayoutGrid, Library, Link2, List, LogOut, MapPin, MoreHorizontal,
  Pencil, Plus, ScanBarcode, Search, Share2, Trash2, X,
} from 'lucide-react';

const VIEW_MODE_KEY = 'bookbinder_view_mode';

/** Sort orders offered above a shelf. */
const SORTS = [
  { value: 'recent', label: 'Recently added' },
  { value: 'title', label: 'Title, A to Z' },
  { value: 'author', label: 'Author, A to Z' },
  { value: 'location', label: 'Location' },
  { value: 'series', label: 'Series' },
];

const VIEWS = [
  { value: 'grid', label: 'Covers', icon: <LayoutGrid size={20} /> },
  { value: 'spines', label: 'Spines', icon: <Library size={20} /> },
  { value: 'list', label: 'List', icon: <List size={20} /> },
];

/** What can be corrected on a copy, in the order it is asked for. */
const DETAIL_FIELDS = [
  ['title', 'Title', { required: true, maxLength: 255 }],
  ['author', 'Author', { maxLength: 255 }],
  ['coverImageUrl', 'Cover image link', { type: 'url', placeholder: 'https://' }],
  ['description', 'Description'],
  ['publisher', 'Publisher', { maxLength: 255 }],
  ['publicationDate', 'Published', { maxLength: 100 }],
  ['pageCount', 'Pages', { type: 'number', min: 1 }],
  ['series', 'Series', { maxLength: 255 }],
  ['seriesNumber', 'Number in the series', { maxLength: 20 }],
  ['genre', 'Genre', { maxLength: 100 }],
];

/** A book's details as form values. The server's stand-ins for "not known" show as blank. */
const detailsOf = (b) => ({
  title: b.title || '',
  author: b.author === 'Unknown Author' ? '' : b.author || '',
  coverImageUrl: b.cover_image_url || '',
  description: b.description || '',
  publisher: b.publisher === 'Unknown Publisher' ? '' : b.publisher || '',
  publicationDate: b.publication_date || '',
  pageCount: b.page_count ? String(b.page_count) : '',
  series: b.series || '',
  seriesNumber: b.series_number || '',
  genre: b.genre || '',
});

/** The saved details to show, when the reply carries any. */
const shownDetails = ({ book, isEdited }) => {
  if (!book) return {};
  const { title, author, publisher, cover_image_url, page_count, publication_date, description, series, series_number, genre } = book;
  return { title, author, publisher, cover_image_url, page_count, publication_date, description, series, series_number, genre, is_edited: isEdited };
};

/** Books drawn at a time. More arrive as the end of the shelf comes into view. */
const BATCH = 120;

const ROLE_NOTE = { collaborator: 'you can edit', view: 'view only' };

/** How long a removed book can still be brought back. */
const UNDO_MS = 7000;

const countBooks = (n) => `${n.toLocaleString()} ${n === 1 ? 'book' : 'books'}`;

/** One change to many books. The server applies all of it or none. */
const changeBooks = async (books, action, value = {}, options = {}) => {
  const res = await fetch('/api/copies/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, mappingIds: books.map((b) => b.mapping_id), ...value }),
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not change those books.');
  return data;
};

const removeMappings = (books, options) =>
  books.length === 1
    ? fetch(`/api/books/mapping/${books[0].mapping_id}/delete`, { method: 'POST', ...options })
    : changeBooks(books, 'remove', {}, options).then(() => ({ ok: true }));

export default function BookshelfDetails() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [shelf, setShelf] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  // Scanning / Creation view controls
  const [activeTab, setActiveTab] = useState('list'); // 'list', 'scan', 'manual'
  const [prefilledIsbn, setPrefilledIsbn] = useState('');
  const [manualIsbn, setManualIsbn] = useState('');
  // A UPC-A the catalog could not resolve. Carried through the manual form so
  // the barcode is learned against whatever book the user files it as.
  const [scannedBarcode, setScannedBarcode] = useState('');
  const [scannedWrongly, setScannedWrongly] = useState(''); // the title a barcode came up as, when it was wrong

  // v1.5 Grid/List View and Reassignment States
  const [viewMode, setViewMode] = useState(() => readSetting(VIEW_MODE_KEY, 'grid'));
  const [writeableShelves, setWriteableShelves] = useState([]);
  const [targetBookshelfId, setTargetBookshelfId] = useState('');
  const [scanMessage, setScanMessage] = useState(null);
  const [bookSearchQuery, setBookSearchQuery] = useState('');

  // Shelf criteria. Read state and physical location are the two axes anyone
  // actually browses a home library along, so both get first-class controls
  // rather than being buried in the free-text filter.
  const [readFilter, setReadFilter] = useState('all'); // 'all' | 'read' | 'unread'
  const [sortMode, setSortMode] = useState('recent');
  const [locationFilter, setLocationFilter] = useState('');
  const [stateFilter, setStateFilter] = useState(''); // '' | 'reading' | 'want' | 'lent'
  const [genreFilter, setGenreFilter] = useState('');

  // The catalog card for one volume, opened from the cover grid
  const [viewingBook, setViewingBook] = useState(null);

  // Ticking several books at once. null when not selecting, else a Set of mapping ids
  const [picked, setPicked] = useState(null);
  const [bulkForm, setBulkForm] = useState(null); // 'place' | 'move'
  const [bulkPlace, setBulkPlace] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Given to every book scanned until it is changed
  const [scanPlace, setScanPlace] = useState('');
  const usedPlaces = usePlaces();

  // Volumes confirmed during the current scanning run, not yet filed
  const [scanTray, setScanTray] = useState([]);
  const [filingTray, setFilingTray] = useState(false);
  
  // Modal controllers
  const [editingMapping, setEditingMapping] = useState(null); // Mapping row to edit annotations
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState(null); // 'add' | 'more'
  const [asking, setAsking] = useState(null); // the question awaiting a yes, as Ask takes it
  const [shelfForm, setShelfForm] = useState(null); // { name, description } while editing the shelf
  
  // Sharing management state
  const [shares, setShares] = useState([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePerm, setInvitePerm] = useState('view');
  const [shareLoading, setShareLoading] = useState(false);
  const [shareLink, setShareLink] = useState(null);

  // Manual Creation Forms State
  const [manualTitle, setManualTitle] = useState('');
  const [manualAuthor, setManualAuthor] = useState('');
  const [manualPublisher, setManualPublisher] = useState('');
  const [manualCover, setManualCover] = useState('');
  const [manualPages, setManualPages] = useState('');
  const [manualPubDate, setManualPubDate] = useState('');
  const [manualDescription, setManualDescription] = useState('');
  const [manualLocation, setManualLocation] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Annotation Edit Forms State
  const [editLocation, setEditLocation] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDetails, setEditDetails] = useState({});

  // Wildcard Search Forms State (Req 1.2 Search)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [ingestingBookIsbn, setIngestingBookIsbn] = useState(null);

  const handleWildcardSearch = async (e) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim() || searchQuery.trim().length < 2) return;

    setSearchLoading(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/books/search?q=${encodeURIComponent(searchQuery.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search query failed.');
      setSearchResults(data);
    } catch (err) {
      setSearchError(err.message);
    } finally {
      setSearchLoading(false);
    }
  };

  const handleSearchAddBook = async (book) => {
    setIngestingBookIsbn(book.isbn);
    try {
      const res = await fetch('/api/books/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookshelfId: id,
          isbn: book.isbn,
          title: book.title,
          author: book.author,
          publisher: book.publisher,
          coverImageUrl: book.cover_image_url,
          pageCount: book.page_count,
          publicationDate: book.publication_date,
          description: book.description,
          physicalLocation: '',
          notes: '',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add search result.');

      // Update UI list mapping state
      setShelf((prev) => ({
        ...prev,
        books: [
          {
            mapping_id: data.mapping.id,
            book_id: data.book.id,
            isbn: data.book.isbn,
            title: data.book.title,
            author: data.book.author,
            publisher: data.book.publisher,
            cover_image_url: data.book.cover_image_url,
            page_count: data.book.page_count,
            publication_date: data.book.publication_date,
            description: data.book.description,
            physical_location: data.mapping.physical_location,
            notes: data.mapping.notes,
            mapping_created_at: data.mapping.created_at,
            is_read: false,
          },
          ...prev.books,
        ],
      }));

      setScanMessage({ type: 'success', text: `Added ${book.title}.` });
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    } finally {
      setIngestingBookIsbn(null);
    }
  };

  const patchBook = (mappingId, patch) =>
    setShelf((prev) => ({ ...prev, books: prev.books.map((b) => (b.mapping_id === mappingId ? { ...b, ...patch } : b)) }));

  const changeReading = async (b, change, message) => {
    try {
      const saved = await saveReading(b.mapping_id, change);
      patchBook(b.mapping_id, saved);
      setScanMessage(message ? message(saved) : null);
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    }
  };

  /** One tap from the covers. The date is offered, not assumed: it may have been years ago. */
  const handleToggleReadStatus = (b) => {
    if (!b.is_read) {
      changeReading(b, { status: 'read' }, (saved) => ({
        type: 'success',
        text: `Marked ${b.title} as read.`,
        ...(!saved.finished_on && { action: ['Finished today', () => changeReading(b, { finishedOn: today() })] }),
      }));
    } else {
      const { started_on: startedOn, finished_on: finishedOn } = b;
      changeReading(b, { status: 'none' }, () => (startedOn || finishedOn
        ? {
          type: 'success',
          text: `Marked ${b.title} as unread and cleared its dates.`,
          onUndo: () => changeReading(b, { status: 'read', startedOn: startedOn || null, finishedOn: finishedOn || null }),
        }
        : null));
    }
  };

  const handleReturned = (b) => {
    patchBook(b.mapping_id, NOT_LENT);
    const { is_lent, loan_id, borrower, lent_on, due_on } = b;
    setScanMessage({
      type: 'success',
      text: `${b.title} is back from ${borrower}.`,
      onUndo: async () => {
        try {
          await giveBack(loan_id, null);
          patchBook(b.mapping_id, { is_lent, loan_id, borrower, lent_on, due_on });
          setScanMessage(null);
        } catch (err) {
          setScanMessage({ type: 'error', text: err.message });
        }
      },
    });
  };

  const fetchShelfDetails = async () => {
    try {
      const res = await fetch(`/api/bookshelves/${id}`);
      if (!res.ok) throw new Error('This shelf does not exist, or it is no longer shared with you.');
      const data = await res.json();
      setShelf(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchWriteableShelves = async () => {
    try {
      const res = await fetch('/api/bookshelves');
      if (res.ok) {
        const data = await res.json();
        // Filter to owner/collaborator role and exclude current shelf ID
        const filtered = data.filter(
          (s) => (s.role === 'owner' || s.role === 'collaborator') && s.id !== parseInt(id, 10)
        );
        setWriteableShelves(filtered);
      }
    } catch (err) {
      console.warn('Failed to fetch writeable shelves list:', err);
    }
  };

  const fetchShareList = async () => {
    try {
      const res = await fetch(`/api/shares/${id}`);
      if (res.ok) {
        const data = await res.json();
        setShares(data);
      }
    } catch (err) {
      console.warn('Shares list fetch failed (likely not owner):', err);
    }
  };

  useEffect(() => {
    fetchShelfDetails();
    fetchWriteableShelves();

    // React Router reuses this component across :id changes, so anything scoped
    // to one shelf has to be cleared by hand. A tray left over from shelf A
    // would otherwise offer to file A's volumes into B.
    setScanTray([]);
    setScanPlace('');
    setPicked(null);
    setStateFilter('');
    setGenreFilter('');
    setBulkForm(null);
    setViewingBook(null);
    setScanMessage(null);
    // fetchShelfDetails/fetchWriteableShelves are recreated every render; this
    // should only re-run when the route param changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /*
   * Global search links to one copy: /bookshelves/:id?book=:mappingId. Open it
   * once the shelf's books have arrived — the param names a mapping this page
   * has not loaded yet at mount.
   *
   * The param is then dropped with `replace` so it does not linger: without
   * that, closing the dialog and pressing Back would reopen it, and a later
   * refresh would too. A mapping that is no longer here — moved to another
   * shelf, or deleted since the link was made — simply opens nothing.
   */
  useEffect(() => {
    const requested = searchParams.get('book');
    if (!requested || !shelf?.books) return;

    const mappingId = Number.parseInt(requested, 10);
    if (Number.isInteger(mappingId) && shelf.books.some((b) => b.mapping_id === mappingId)) {
      setViewingBook(mappingId);
    }

    const next = new URLSearchParams(searchParams);
    next.delete('book');
    setSearchParams(next, { replace: true });
  }, [shelf, searchParams, setSearchParams]);

  useEffect(() => {
    if (shelf?.isOwner) {
      fetchShareList();
    }
    // fetchShareList is recreated every render; this should only re-run when
    // the shelf itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelf]);

  /** Clear the manual form and open it, seeded with whatever the scan produced. */
  const openManualForm = ({ isbn = '', barcode = '', wrongTitle = '' } = {}) => {
    setScannedWrongly(wrongTitle);
    setPrefilledIsbn(isbn);
    setManualIsbn(isbn);
    setScannedBarcode(barcode);
    setManualTitle('');
    setManualAuthor('');
    setManualPublisher('');
    setManualCover('');
    setManualPages('');
    setManualPubDate('');
    setManualDescription('');
    setManualLocation(scanPlace);
    setManualNotes('');
    setActiveTab('manual');
  };

  /**
   * The camera handed over a UPC it could not resolve. It has already given up
   * on the lookup, so go straight to the form — re-posting the scan would only
   * repeat a failure the server answered instantly.
   */
  const handleManualFallback = ({ barcode, barcodeType, wrongTitle }) => {
    setScanMessage(null);
    openManualForm(barcodeType === 'isbn' ? { isbn: barcode, wrongTitle } : { barcode, wrongTitle });
  };

  const handleScanSuccess = async (isbn, place = scanPlace) => {
    setScanMessage(null);
    try {
      const res = await fetch(`/api/books/scan/${isbn}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookshelfId: id,
          physicalLocation: place,
          notes: '',
        }),
      });

      const data = await res.json();

      if (res.status === 404 && data.fallbackToManual) {
        // Ingestion fail redirect fallback prefilled (Req 5.3). A UPC is a
        // product code, not a book identifier, so it is carried as a barcode to
        // learn rather than prefilled into the ISBN field.
        const isUpc = data.barcodeType === 'upc';
        openManualForm({
          isbn: isUpc ? '' : isbn,
          barcode: isUpc ? (data.barcode || isbn) : '',
        });
        setScanMessage({
          type: 'error',
          text: isUpc
            ? 'That is a shop barcode, not an ISBN. Fill in the book once and it will be remembered.'
            : 'No match for that ISBN. Fill in the details below.',
        });
        return 'fallback';
      } else if (!res.ok) {
        throw new Error(data.error || 'Barcode ingestion failed.');
      } else {
        // Success
        setScanMessage({ type: 'success', text: `Added ${data.book.title}.` });
        setShelf((prev) => ({
          ...prev,
          books: [
            {
              mapping_id: data.mapping.id,
              book_id: data.book.id,
              isbn: data.book.isbn,
              title: data.book.title,
              author: data.book.author,
              publisher: data.book.publisher,
              cover_image_url: data.book.cover_image_url,
              page_count: data.book.page_count,
              publication_date: data.book.publication_date,
              description: data.book.description,
              physical_location: data.mapping.physical_location,
              notes: data.mapping.notes,
              // Carried through so the "recently added" sort can order this row
              // against the ones that arrived with the shelf payload
              mapping_created_at: data.mapping.created_at,
            },
            ...prev.books,
          ],
        }));
        return 'filed';
      }
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
      return 'error';
    }
  };

  /**
   * A volume confirmed at the camera. Nothing is written yet — it waits in the
   * session tray until the whole run is filed, so working along a shelf is one
   * continuous loop rather than a round trip per book.
   */
  const handleScanConfirm = (book) => {
    setScanMessage(null);

    if (book.isbn && shelf?.books?.some((b) => b.isbn === book.isbn)) {
      setScanMessage({ type: 'error', text: `"${book.title}" is already on this shelf.` });
      return;
    }

    setScanTray((prev) => {
      // Only a real ISBN identifies a duplicate. Keying on a missing one would
      // silently collapse two different lookups into a single tray row.
      if (book.isbn && prev.some((t) => t.isbn === book.isbn)) return prev;
      return [...prev, { ...book, place: scanPlace.trim(), trayId: `${book.isbn || 'no-isbn'}-${Date.now()}` }];
    });
  };

  /** File the whole run. Sequential so a mid-run failure stops cleanly. */
  const handleFileTray = async () => {
    setFilingTray(true);
    try {
      const filed = [];
      for (const book of scanTray) {
        const outcome = await handleScanSuccess(book.isbn, book.place);
        if (outcome !== 'filed') {
          // A lookup that fell back to the manual form, or an outright failure,
          // takes over the screen. Keep the rest of the run in the tray.
          setScanTray((prev) => prev.filter((t) => !filed.includes(t.trayId)));
          return;
        }
        filed.push(book.trayId);
      }
      setScanTray([]);
      setScanMessage({
        type: 'success',
        text: `Filed ${filed.length} ${filed.length === 1 ? 'volume' : 'volumes'} into ${shelf.name}.`,
      });
      setActiveTab('list');
    } finally {
      setFilingTray(false);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;

    setActionLoading(true);
    try {
      const res = await fetch('/api/books/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookshelfId: id,
          isbn: manualIsbn.trim() || null,
          scannedBarcode: scannedBarcode || null,
          title: manualTitle,
          author: manualAuthor,
          publisher: manualPublisher,
          coverImageUrl: manualCover,
          pageCount: manualPages,
          publicationDate: manualPubDate,
          description: manualDescription,
          physicalLocation: manualLocation,
          notes: manualNotes,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to manually register book.');

      setShelf((prev) => ({
        ...prev,
        books: [
          {
            mapping_id: data.mapping.id,
            book_id: data.book.id,
            isbn: data.book.isbn,
            title: data.book.title,
            author: data.book.author,
            publisher: data.book.publisher,
            cover_image_url: data.book.cover_image_url,
            page_count: data.book.page_count,
            publication_date: data.book.publication_date,
            description: data.book.description,
            physical_location: data.mapping.physical_location,
            notes: data.mapping.notes,
            mapping_created_at: data.mapping.created_at,
          },
          ...prev.books,
        ],
      }));

      // Reset
      setActiveTab('list');
      setPrefilledIsbn('');
      setManualIsbn('');
      setScannedBarcode('');
      setManualTitle('');
      setManualAuthor('');
      setManualPublisher('');
      setManualCover('');
      setManualPages('');
      setManualPubDate('');
      setManualDescription('');
      setManualLocation('');
      setManualNotes('');
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  /** `details` null puts the original title, cover and so on back. */
  const handleUpdateAnnotations = async (e, details) => {
    e?.preventDefault();
    if (!editingMapping) return;

    // Only what was changed, so an untouched field keeps following the shared record
    const before = detailsOf(editingMapping);
    const changed = Object.entries(editDetails).filter(([k, v]) => v.trim() !== before[k]);
    if (details === undefined && changed.length > 0) details = Object.fromEntries(changed);

    setActionLoading(true);
    try {
      const res = await fetch(`/api/books/mapping/${editingMapping.mapping_id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          physicalLocation: editLocation,
          notes: editNotes,
          targetBookshelfId: targetBookshelfId || null,
          details,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save your changes.');

      // Update UI list state: if moved, filter it out from the current shelf rendering, else update inline
      if (targetBookshelfId && parseInt(targetBookshelfId, 10) !== parseInt(id, 10)) {
        setShelf((prev) => ({
          ...prev,
          books: prev.books.filter((b) => b.mapping_id !== editingMapping.mapping_id),
        }));
        const target = writeableShelves.find((w) => String(w.id) === String(targetBookshelfId));
        setScanMessage({ type: 'success', text: `Moved to ${target?.name || 'the other shelf'}.` });
      } else {
        setShelf((prev) => ({
          ...prev,
          books: prev.books.map((b) =>
            b.mapping_id === editingMapping.mapping_id
              ? { ...b, physical_location: data.mapping.physical_location, notes: data.mapping.notes, ...shownDetails(data) }
              : b
          ),
        }));
      }

      setEditingMapping(null);
      setTargetBookshelfId('');
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  /*
   * Removing a book takes it off the screen at once and tells the server only
   * when the undo window closes. Re-adding instead would lose the copy's
   * location, notes and date added. Leaving the page commits early, with
   * keepalive so the request outlives the tab.
   */
  const pendingRemoval = useRef(null);

  const commitRemoval = async (options) => {
    const pending = pendingRemoval.current;
    if (!pending) return;
    pendingRemoval.current = null;
    clearTimeout(pending.timer);
    try {
      const res = await removeMappings(pending.books, options);
      if (!res.ok) throw new Error('refused');
    } catch {
      pending.restore();
      setScanMessage({
        type: 'error',
        text: pending.books.length === 1
          ? `Could not remove ${pending.books[0].title}. It is still on the shelf.`
          : `Could not remove those ${pending.books.length} books. They are still on the shelf.`,
      });
    }
  };

  const handleRemoveBooks = (books) => {
    commitRemoval();

    const shelfId = shelf.id;
    const restore = () =>
      setShelf((prev) => (prev?.id === shelfId ? { ...prev, books: [...books, ...prev.books] } : prev));

    setViewingBook(null);
    const gone = new Set(books.map((b) => b.mapping_id));
    setShelf((prev) => ({ ...prev, books: prev.books.filter((b) => !gone.has(b.mapping_id)) }));
    pendingRemoval.current = { books, restore, timer: setTimeout(commitRemoval, UNDO_MS) };
    setScanMessage({
      type: 'success',
      text: `Removed ${books.length === 1 ? books[0].title : countBooks(books.length)}.`,
      onUndo: () => {
        if (pendingRemoval.current?.books !== books) return;
        clearTimeout(pendingRemoval.current.timer);
        pendingRemoval.current = null;
        restore();
        setScanMessage(null);
      },
    });
  };

  useEffect(() => {
    const flush = () => commitRemoval({ keepalive: true });
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [id]);

  const togglePick = (b) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(b.mapping_id)) next.add(b.mapping_id);
      return next;
    });

  const pickedBooks = picked ? (shelf?.books || []).filter((b) => picked.has(b.mapping_id)) : [];

  /**
   * Change every ticked book, then clear the ticks but stay in selection: the
   * next row of the bookcase is usually next.
   */
  const applyBulk = async (action, value, update, message) => {
    setBulkBusy(true);
    try {
      const data = await changeBooks(pickedBooks, action, value);
      const ids = new Set(pickedBooks.map((b) => b.mapping_id));
      setShelf((prev) => ({ ...prev, books: update(prev.books, ids, data) }));
      setScanMessage({ type: 'success', text: message(data) });
      setPicked(new Set());
      setBulkForm(null);
    } catch (err) {
      setBulkForm(null);
      setScanMessage({ type: 'error', text: err.message });
    } finally {
      setBulkBusy(false);
    }
  };

  const patchPicked = (patch) => (books, ids) => books.map((b) => (ids.has(b.mapping_id) ? { ...b, ...patch } : b));

  const handleBulkPlace = (e) => {
    e.preventDefault();
    const place = bulkPlace.trim();
    applyBulk('place', { place }, patchPicked({ physical_location: place || null }), ({ changed }) =>
      place ? `${countBooks(changed)} now in ${place}.` : `Cleared the place on ${countBooks(changed)}.`);
  };

  const handleBulkRead = () => {
    const isRead = !pickedBooks.every((b) => b.is_read);
    applyBulk('read', { isRead, today: today() }, patchPicked({
      is_read: isRead, reading_status: null, ...(!isRead && { started_on: null, finished_on: null }),
    }), ({ changed }) =>
      `Marked ${countBooks(changed)} as ${isRead ? 'read' : 'unread'}.`);
  };

  const handleBulkMove = (target) => {
    const asked = pickedBooks.length;
    applyBulk(
      'move',
      { bookshelfId: target.id },
      (books, ids, { movedIds }) => books.filter((b) => !movedIds.includes(b.mapping_id)),
      ({ changed }) =>
        `Moved ${countBooks(changed)} to ${target.name}.${changed < asked ? ` ${asked - changed} already there, so left here.` : ''}`
    );
  };

  const handleSaveShelf = async (e) => {
    e.preventDefault();
    setActionLoading(true);
    try {
      const res = await fetch(`/api/bookshelves/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(shelfForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save the shelf.');
      setShelf((prev) => ({ ...prev, name: data.bookshelf.name, description: data.bookshelf.description }));
      setShelfForm(null);
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleInviteShare = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;

    setShareLoading(true);
    try {
      const res = await fetch(`/api/shares/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail, permission: invitePerm }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Share invite failed.');

      // Update shares list (checking for updates vs new)
      setShares((prev) => {
        const existsIndex = prev.findIndex((s) => s.id === data.share.id);
        if (existsIndex > -1) {
          return prev.map((s) => (s.id === data.share.id ? data.share : s));
        }
        return [...prev, data.share];
      });

      setInviteEmail('');
      setScanMessage({ type: 'success', text: `Shared with ${data.share.email || inviteEmail}.` });
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    } finally {
      setShareLoading(false);
    }
  };

  const handleRemoveShare = async (shareId) => {
    try {
      const res = await fetch(`/api/shares/remove/${shareId}`, {
        method: 'POST',
      });

      if (!res.ok) throw new Error('Could not remove that person.');

      setShares((prev) => prev.filter((s) => s.id !== shareId));
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    }
  };

  const handleLeaveShelf = async () => {
    try {
      await api(`/api/shares/leave/${id}`, { method: 'POST' });
      navigate('/');
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    }
  };

  const handleMakeLink = async () => {
    setShareLoading(true);
    try {
      setShareLink(await api('/api/invites', { method: 'POST', body: { bookshelfId: Number(id), permission: invitePerm } }));
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    } finally {
      setShareLoading(false);
    }
  };

  const handleDeleteShelf = async () => {
    try {
      const res = await fetch(`/api/bookshelves/${id}/delete`, { method: 'POST' });
      if (!res.ok) throw new Error('Could not delete the shelf.');
      navigate('/');
    } catch (err) {
      setScanMessage({ type: 'error', text: err.message });
    }
  };

  /**
   * The distinct physical locations on this shelf, offered as filter chips.
   *
   * A home library's real subject headings are where things physically live —
   * "Oak Case, Row 2" is the query someone standing in the room actually has.
   */
  const locations = useMemo(() => locationsOf(shelf?.books), [shelf]);
  const placeless = useMemo(() => (shelf?.books || []).filter((b) => !hasPlace(b)).length, [shelf]);
  // This shelf's own places first, then everywhere else in the library
  const places = useMemo(() => [...new Set([...locations, ...usedPlaces])], [locations, usedPlaces]);

  const states = useMemo(() => statesOf(shelf?.books), [shelf]);
  const genres = useMemo(() => genresOf(shelf?.books), [shelf]);

  const filteredBooks = useMemo(
    () =>
      sortBooks(
        filterBooks(shelf?.books, {
          query: bookSearchQuery,
          readFilter,
          locationFilter,
          stateFilter,
          genreFilter,
        }),
        sortMode
      ),
    [shelf, bookSearchQuery, readFilter, locationFilter, stateFilter, genreFilter, sortMode]
  );

  const [drawn, setDrawn] = useState(BATCH);
  useEffect(() => setDrawn(BATCH), [id, bookSearchQuery, readFilter, locationFilter, stateFilter, genreFilter, sortMode, viewMode]);
  const drawnBooks = filteredBooks.slice(0, drawn);

  /** Grid or list, remembered across shelves and sessions. */
  const chooseViewMode = (mode) => {
    setViewMode(mode);
    writeSetting(VIEW_MODE_KEY, mode);
  };

  const clearCriteria = () => {
    setBookSearchQuery('');
    setReadFilter('all');
    setLocationFilter('');
    setStateFilter('');
    setGenreFilter('');
  };

  const startEditing = (b) => {
    setEditLocation(b.physical_location || '');
    setEditNotes(b.notes || '');
    setEditDetails(detailsOf(b));
    setTargetBookshelfId('');
    setViewingBook(null);
    setEditingMapping(b);
  };

  const goTo = (tab) => {
    setOpenMenu(null);
    if (tab === 'manual') openManualForm();
    else setActiveTab(tab);
  };

  if (loading) {
    return <div className="skeleton" style={{ height: 300, marginTop: 26 }} />;
  }

  if (error) {
    return (
      <>
        <PageHeader title="Shelf not found" onBack={() => navigate('/')} backLabel="Back to library" />
        <div className="page-body">
          <div className="empty">
            <p role="alert">{error}</p>
            <button className="btn btn-primary" onClick={() => navigate('/')}>Go to my library</button>
          </div>
        </div>
      </>
    );
  }

  const isCollaborator = shelf.accessRole === 'owner' || shelf.accessRole === 'collaborator';
  const isList = activeTab === 'list';
  const moreBooks = drawn < filteredBooks.length && (
    <MoreBooks key={drawn} onMore={() => setDrawn((n) => n + BATCH)} />
  );
  // A chip stays while it is chosen, even once nothing is left under it
  const shownStates = states.filter(([value, , n]) => n > 0 || value === stateFilter);
  const allPlaced = locationFilter === NO_PLACE && placeless === 0;
  // Spines are too narrow to tick, so selecting shows covers instead
  const shownView = picked && viewMode === 'spines' ? 'grid' : viewMode;
  const viewing = viewingBook === null ? null : shelf.books.find((b) => b.mapping_id === viewingBook);

  const subtitle = [
    shelf.isOwner ? shelf.description : `${shelf.ownerEmail}, ${ROLE_NOTE[shelf.accessRole] || shelf.accessRole}`,
    shelf.isOwner && shares.length > 0 ? `Shared with ${shares.length}` : null,
  ].filter(Boolean).join('. ') || countBooks(shelf.books.length);

  const textField = (fieldId, label, value, setValue, props = {}) => (
    <div className="form-group" style={{ flex: '1 1 220px' }}>
      <label className="form-label" htmlFor={fieldId}>{label}</label>
      <input
        id={fieldId}
        type="text"
        className="form-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={actionLoading}
        {...props}
      />
    </div>
  );

  const readToggle = (b) => (
    <button
      type="button"
      className={`read-tick${b.is_read ? ' read-tick-on' : ''}`}
      onClick={() => handleToggleReadStatus(b)}
      aria-pressed={Boolean(b.is_read)}
      aria-label={`${b.title}, read`}
      disabled={!isCollaborator}
    >
      {b.is_read && <Check size={16} aria-hidden="true" />}
      {b.is_read ? 'Read' : 'Unread'}
    </button>
  );

  const flag = (b) => {
    if (b.is_lent) {
      const late = isOverdue(b.due_on);
      return <span className={late ? 'overdue' : 'flag'}>{late ? 'Overdue' : 'Lent out'}</span>;
    }
    return b.reading_status === 'reading' ? <span className="flag">Reading</span> : null;
  };

  const cover = (b, showRead) => (
    <BookVolume
      title={b.title}
      author={b.author}
      coverUrl={b.cover_image_url}
      seed={seedOf(b)}
      isRead={showRead && b.is_read}
    />
  );

  return (
    <div>
      <PageHeader
        title={shelf.name}
        subtitle={subtitle}
        onBack={() => (isList ? navigate('/') : setActiveTab('list'))}
        backLabel={isList ? 'Back to library' : 'Back to the shelf'}
        actions={isList && (
          <>
            <button type="button" className="icon-btn" onClick={() => setOpenMenu('more')} aria-label="Shelf options">
              <MoreHorizontal size={22} />
            </button>
            {isCollaborator && (
              <button type="button" className="btn btn-primary" onClick={() => setOpenMenu('add')}>
                <Plus size={20} />
                <span>Add books</span>
              </button>
            )}
          </>
        )}
      />

      {/* Outside the views on purpose: filing a run reports its result and
          leaves for the shelf on the same tick. */}
      <Toast message={scanMessage} onDismiss={(shown) => setScanMessage((now) => (now === shown ? null : now))} duration={UNDO_MS} />

      <div className="page-body" style={{ gap: 0 }}>
        {isCollaborator && activeTab === 'search' && (
          <section style={styles.narrow}>
            <h2>Find a book to add</h2>
            <form onSubmit={handleWildcardSearch} style={styles.searchBar}>
              <input
                type="search"
                className="form-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Title, author or publisher"
                aria-label="Search for a book by title, author or publisher"
                required
                minLength={2}
                disabled={searchLoading}
              />
              <button type="submit" className="btn btn-primary" disabled={searchLoading}>Search</button>
            </form>

            {searchError && <p role="alert" style={styles.errorText}>{searchError}</p>}

            {searchLoading && [1, 2, 3].map((n) => (
              <div key={n} className="skeleton" style={{ height: 78, marginBottom: 10 }} />
            ))}

            {!searchLoading && searchResults.map((book, idx) => {
              const onShelf = book.isbn && shelf.books.some((sb) => sb.isbn === book.isbn);
              const isAdding = Boolean(book.isbn) && ingestingBookIsbn === book.isbn;
              return (
                <div key={book.isbn || `SEARCH-${idx}`} className="book-row">
                  <span className="cover-open" style={{ cursor: 'default' }}>
                    {cover(book)}
                    <span className="cover-caption">
                      <span className="cover-caption-title">{book.title}</span>
                      <span>{book.author || 'Unknown author'}</span>
                      <span>{[book.publisher, book.publication_date].filter(Boolean).join(', ')}</span>
                    </span>
                  </span>
                  <button
                    className={`btn ${onShelf ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={() => handleSearchAddBook(book)}
                    disabled={onShelf || isAdding}
                    aria-label={`${onShelf ? 'Added' : 'Add'} ${book.title}`}
                  >
                    {onShelf ? 'Added' : isAdding ? 'Adding…' : 'Add'}
                  </button>
                </div>
              );
            })}

            {!searchLoading && searchResults.length === 0 && (
              <button type="button" className="btn btn-ghost" onClick={() => goTo('manual')}>
                Can&apos;t find it? Type it in
              </button>
            )}
          </section>
        )}

        {isCollaborator && activeTab === 'scan' && (
          <section style={styles.narrow}>
            <h2>Scan barcodes</h2>
            <p className="text-muted" style={{ margin: '6px 0 18px' }}>
              Scan as many books as you like, then add them all at once.
            </p>
            <PlaceField
              id="scan-place"
              label="Where are you putting them?"
              value={scanPlace}
              onChange={setScanPlace}
              places={places}
              hint="Every book you scan gets this place until you change it."
              disabled={filingTray}
            />
            <BarcodeScanner
              onScanSuccess={handleScanSuccess}
              onConfirm={handleScanConfirm}
              onManualFallback={handleManualFallback}
            />

            {scanTray.length > 0 && (
              <div className="card" style={styles.tray}>
                <h3>{countBooks(scanTray.length)} ready to add</h3>
                {scanTray.map((t) => (
                  <div key={t.trayId} className="book-row tray-row-in">
                    <span className="cover-open" style={{ cursor: 'default' }}>
                      {cover(t)}
                      <span className="cover-caption">
                        <span className="cover-caption-title">{t.title}</span>
                        <span>{t.author || 'Unknown author'}</span>
                        {t.place && <span>{t.place}</span>}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setScanTray((prev) => prev.filter((x) => x.trayId !== t.trayId))}
                      aria-label={`Take out ${t.title}`}
                      disabled={filingTray}
                    >
                      <X size={18} />
                    </button>
                  </div>
                ))}
                <div className="form-actions" style={{ marginTop: 16 }}>
                  <button className="btn btn-secondary" style={{ flex: 'none' }} onClick={() => setScanTray([])} disabled={filingTray}>
                    Clear
                  </button>
                  <button className="btn btn-primary" onClick={handleFileTray} disabled={filingTray}>
                    {filingTray ? 'Adding…' : `File ${scanTray.length} into ${shelf.name}`}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {isCollaborator && activeTab === 'manual' && (
          <form onSubmit={handleManualSubmit} style={styles.narrow}>
            <h2 style={{ marginBottom: 18 }}>Type in a book</h2>

            {(prefilledIsbn || scannedBarcode) && (
              <p className="card" style={styles.note}>
                <AlertTriangle size={20} style={{ flex: 'none' }} aria-hidden="true" />
                <span>
                  {scannedWrongly
                    ? <>That barcode came up as <strong>{scannedWrongly}</strong>. Fill in what your book says. Other people&apos;s copies stay as they are.</>
                    : scannedBarcode
                    ? <>Barcode <strong>{scannedBarcode}</strong> is a shop code, not an ISBN. Fill in the book once and scanning it again will add it straight away.</>
                    : <>No match for ISBN <strong>{prefilledIsbn}</strong>. Fill in what you know.</>}
                </span>
              </p>
            )}

            {textField('manual-title', 'Title', manualTitle, setManualTitle, { required: true })}
            {textField('manual-author', 'Author', manualAuthor, setManualAuthor)}
            <PlaceField id="manual-location" value={manualLocation} onChange={setManualLocation} places={places} disabled={actionLoading} />
            <div style={styles.formRow}>
              {textField('manual-isbn', 'ISBN', manualIsbn, setManualIsbn, { inputMode: 'numeric' })}
              {textField('manual-pages', 'Pages', manualPages, setManualPages, { type: 'number', min: 1 })}
            </div>
            <div style={styles.formRow}>
              {textField('manual-publisher', 'Publisher', manualPublisher, setManualPublisher)}
              {textField('manual-date', 'Published', manualPubDate, setManualPubDate, { placeholder: '1937' })}
            </div>
            {textField('manual-cover', 'Cover image link', manualCover, setManualCover, { type: 'url', placeholder: 'https://' })}
            <div className="form-group">
              <label className="form-label" htmlFor="manual-description">Description</label>
              <textarea
                id="manual-description"
                className="form-input"
                value={manualDescription}
                onChange={(e) => setManualDescription(e.target.value)}
                placeholder="What the book is about"
                disabled={actionLoading}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="manual-notes">Notes</label>
              <textarea
                id="manual-notes"
                className="form-input"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                disabled={actionLoading}
              />
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => { setActiveTab('list'); setPrefilledIsbn(''); }}
                disabled={actionLoading}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                {actionLoading ? 'Adding…' : 'Add book'}
              </button>
            </div>
          </form>
        )}

        {isList && shelf.books.length === 0 && (
          <div className="empty">
            <h2>No books here yet</h2>
            <p>
              {isCollaborator
                ? 'Scanning is quickest: point your camera at the barcode on the back of each book.'
                : 'Books show up here once the owner adds them.'}
            </p>
            {isCollaborator && (
              <>
                <button className="btn btn-primary" onClick={() => goTo('scan')}>
                  <ScanBarcode size={22} />
                  <span>Start barcode scanner</span>
                </button>
                <button className="btn btn-secondary" onClick={() => goTo('search')}>
                  <Search size={20} />
                  <span>Search by title</span>
                </button>
                <button className="btn btn-ghost" onClick={() => goTo('manual')}>Type it in</button>
              </>
            )}
          </div>
        )}

        {isList && shelf.books.length > 0 && (
          <>
            <div className="shelf-tools">
              <div className="filter-bar">
                <div className="field field-grow">
                  <Search size={20} style={{ flex: 'none' }} aria-hidden="true" />
                  <input
                    type="text"
                    placeholder="Filter by title, author or place"
                    value={bookSearchQuery}
                    onChange={(e) => setBookSearchQuery(e.target.value)}
                    aria-label="Filter this shelf"
                  />
                  {bookSearchQuery && (
                    <button type="button" className="icon-btn" onClick={() => setBookSearchQuery('')} aria-label="Clear filter">
                      <X size={18} />
                    </button>
                  )}
                </div>

                <div className="seg seg-grow" role="group" aria-label="Read status">
                  {['all', 'unread', 'read'].map((mode) => (
                    <button
                      key={mode}
                      className={`seg-btn${readFilter === mode ? ' seg-btn-active' : ''}`}
                      onClick={() => setReadFilter(mode)}
                      aria-pressed={readFilter === mode}
                    >
                      {mode === 'all' ? 'All' : mode === 'read' ? 'Read' : 'Unread'}
                    </button>
                  ))}
                </div>

                <div className="seg" role="group" aria-label="View">
                  {VIEWS.map(({ value, label, icon }) => (
                    <button
                      key={value}
                      className={`seg-btn${viewMode === value ? ' seg-btn-active' : ''}`}
                      onClick={() => chooseViewMode(value)}
                      aria-label={label}
                      title={label}
                      aria-pressed={viewMode === value}
                    >
                      {icon}
                    </button>
                  ))}
                </div>
              </div>

              {(shownStates.length > 0 || genres.length > 1) && (
                <div className="chip-row" role="group" aria-label="Narrow it down">
                  {shownStates.map(([value, label, n]) => (
                    <button
                      key={value}
                      className={`chip${stateFilter === value ? ' chip-active' : ''}`}
                      onClick={() => setStateFilter(stateFilter === value ? '' : value)}
                      aria-pressed={stateFilter === value}
                    >
                      {label} ({n})
                    </button>
                  ))}
                  {genres.length > 1 && (
                    <select
                      className={`chip${genreFilter ? ' chip-active' : ''}`}
                      value={genreFilter}
                      onChange={(e) => setGenreFilter(e.target.value)}
                      aria-label="Genre"
                    >
                      <option value="">Any genre</option>
                      {genres.map((g) => <option key={g} value={g}>{g}</option>)}
                    </select>
                  )}
                </div>
              )}

              {locations.length > 0 && (
                <div className="chip-row" role="group" aria-label="Location">
                  {['', ...(!shelf.isWishlist && (placeless > 0 || locationFilter === NO_PLACE) ? [NO_PLACE] : []), ...locations].map((loc) => (
                    <button
                      key={loc}
                      className={`chip${locationFilter === loc ? ' chip-active' : ''}`}
                      onClick={() => setLocationFilter(loc)}
                      aria-pressed={locationFilter === loc}
                    >
                      {loc === NO_PLACE ? `No place yet (${placeless})` : loc || 'Everywhere'}
                    </button>
                  ))}
                </div>
              )}

              <div className="count-line">
                <span aria-live="polite">
                  {filteredBooks.length === shelf.books.length
                    ? countBooks(shelf.books.length)
                    : `${filteredBooks.length} of ${countBooks(shelf.books.length)}`}
                </span>
                <span className="sort">
                  {isCollaborator && !picked && (
                    <button type="button" className="text-btn" onClick={() => setPicked(new Set())}>Select</button>
                  )}
                  <select value={sortMode} onChange={(e) => setSortMode(e.target.value)} aria-label="Sort order">
                    {SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </span>
              </div>
            </div>

            {filteredBooks.length === 0 && (
              <div className="empty">
                <h2>{allPlaced ? 'Every book has a place' : 'No books match'}</h2>
                <p>{allPlaced ? 'Nothing left to sort out on this shelf.' : 'Nothing on this shelf fits those filters.'}</p>
                <button className="btn btn-secondary" onClick={clearCriteria}>{allPlaced ? 'Show all books' : 'Clear filters'}</button>
              </div>
            )}

            {filteredBooks.length > 0 && shownView === 'spines' && (
              <div className="cloth cloth-strip">
                <ShelfRail books={drawnBooks} onOpen={(b) => setViewingBook(b.mapping_id)} more={moreBooks} />
              </div>
            )}

            {filteredBooks.length > 0 && shownView === 'list' && drawnBooks.map((b) => (
              <div key={b.mapping_id} className="book-row">
                <button
                  type="button"
                  className="cover-open"
                  onClick={() => (picked ? togglePick(b) : setViewingBook(b.mapping_id))}
                  aria-pressed={picked ? picked.has(b.mapping_id) : undefined}
                >
                  {picked && <PickMark on={picked.has(b.mapping_id)} />}
                  {cover(b)}
                  <span className="cover-caption">
                    <span className="cover-caption-title">{b.title}</span>
                    <span>{b.author || 'Unknown author'}</span>
                    {b.physical_location && <span>{b.physical_location}</span>}
                    {flag(b)}
                  </span>
                </button>
                {!picked && readToggle(b)}
              </div>
            ))}

            {filteredBooks.length > 0 && shownView !== 'spines' && shownView !== 'list' && (
              <div className="cover-grid">
                {drawnBooks.map((b) => (
                  <div key={b.mapping_id} className="cover-cell">
                    <button
                      type="button"
                      className="cover-open"
                      onClick={() => (picked ? togglePick(b) : setViewingBook(b.mapping_id))}
                      aria-pressed={picked ? picked.has(b.mapping_id) : undefined}
                      aria-label={`${b.title}${b.author ? ` by ${b.author}` : ''}${b.is_read ? ', read' : ''}`}
                    >
                      {picked && <PickMark on={picked.has(b.mapping_id)} />}
                      {cover(b, !isCollaborator)}
                      <span className="cover-caption">
                        <span className="cover-caption-title">{b.title}</span>
                        <span>{b.author || 'Unknown author'}</span>
                        {flag(b)}
                      </span>
                    </button>
                    {isCollaborator && !picked && (
                      <button
                        type="button"
                        className={`cover-read${b.is_read ? ' cover-read-on' : ''}`}
                        onClick={() => handleToggleReadStatus(b)}
                        aria-pressed={Boolean(b.is_read)}
                        aria-label={`Read ${b.title}`}
                        title={b.is_read ? 'Read' : 'Mark as read'}
                      >
                        <span><Check size={18} aria-hidden="true" /></span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {shownView !== 'spines' && moreBooks}
          </>
        )}
      </div>

      {isList && picked && (
        <SelectBar
          count={pickedBooks.length}
          total={filteredBooks.length}
          allRead={pickedBooks.length > 0 && pickedBooks.every((b) => b.is_read)}
          canMove={writeableShelves.length > 0}
          busy={bulkBusy}
          onAll={() => setPicked(new Set(filteredBooks.map((b) => b.mapping_id)))}
          onNone={() => setPicked(new Set())}
          onPlace={() => { setBulkPlace(''); setBulkForm('place'); }}
          onRead={handleBulkRead}
          onMove={() => setBulkForm('move')}
          onRemove={() => { handleRemoveBooks(pickedBooks); setPicked(new Set()); }}
          onDone={() => setPicked(null)}
        />
      )}

      {bulkForm === 'place' && (
        <Modal onClose={() => setBulkForm(null)} title={`Where do ${pickedBooks.length === 1 ? 'you keep it' : `these ${pickedBooks.length} go`}?`} busy={bulkBusy}>
          <form onSubmit={handleBulkPlace}>
            <PlaceField id="bulk-place" label="Place" value={bulkPlace} onChange={setBulkPlace} places={places} disabled={bulkBusy} />
            {pickedBooks.some(hasPlace) && (
              <p className="text-muted" style={{ marginBottom: 18 }}>
                {countBooks(pickedBooks.filter(hasPlace).length)} already {pickedBooks.filter(hasPlace).length === 1 ? 'has' : 'have'} a place. This replaces it.
              </p>
            )}
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setBulkForm(null)} disabled={bulkBusy}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={bulkBusy || (!bulkPlace.trim() && !pickedBooks.some(hasPlace))}>
                {bulkBusy ? 'Saving…' : bulkPlace.trim() || !pickedBooks.some(hasPlace) ? 'Set place' : 'Clear place'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {bulkForm === 'move' && (
        <Modal onClose={() => setBulkForm(null)} title={`Move ${countBooks(pickedBooks.length)} to`} width="440px" busy={bulkBusy}>
          {writeableShelves.map((w) => (
            <button key={w.id} type="button" className="menu-row" onClick={() => handleBulkMove(w)} disabled={bulkBusy}>
              <span>{w.name}</span>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          ))}
        </Modal>
      )}

      {openMenu === 'add' && (
        <Modal onClose={() => setOpenMenu(null)} title="Add books" width="440px">
          {[
            ['scan', <ScanBarcode key="i" size={22} aria-hidden="true" />, 'Scan barcodes'],
            ['search', <Search key="i" size={22} aria-hidden="true" />, 'Search by title or author'],
            ['manual', <Pencil key="i" size={22} aria-hidden="true" />, 'Type it in'],
          ].map(([tab, icon, label]) => (
            <button key={tab} type="button" className="menu-row" onClick={() => goTo(tab)}>
              {icon}
              <span>{label}</span>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          ))}
        </Modal>
      )}

      {openMenu === 'more' && (
        <Modal onClose={() => setOpenMenu(null)} title={`${shelf.name} options`} width="440px">
          {shelf.isOwner ? (
            <button type="button" className="menu-row" onClick={() => { setOpenMenu(null); setIsShareModalOpen(true); }}>
              <Share2 size={22} aria-hidden="true" />
              <span>Share this shelf</span>
            </button>
          ) : (
            <button
              type="button"
              className="menu-row menu-row-danger"
              onClick={() => {
                setOpenMenu(null);
                setAsking({
                  title: 'Leave this shelf?',
                  text: `${shelf.name} will disappear from your library. Any books you added stay on it. ${shelf.ownerEmail} can share it with you again.`,
                  label: 'Leave shelf',
                  keep: 'Stay',
                  danger: true,
                  onYes: handleLeaveShelf,
                });
              }}
            >
              <LogOut size={22} aria-hidden="true" />
              <span>Leave this shelf</span>
            </button>
          )}
          {/* The server refuses both of these for the built-in wishlist */}
          {shelf.isOwner && !shelf.isWishlist && (
            <>
              <button
                type="button"
                className="menu-row"
                onClick={() => {
                  setOpenMenu(null);
                  setShelfForm({ name: shelf.name, description: shelf.description || '' });
                }}
              >
                <Pencil size={22} aria-hidden="true" />
                <span>Rename or describe</span>
              </button>
              <button
                type="button"
                className="menu-row menu-row-danger"
                onClick={() => {
                  setOpenMenu(null);
                  setAsking({
                    title: 'Delete this shelf?',
                    text: shelf.books.length > 0
                      ? `${shelf.name} and the ${countBooks(shelf.books.length)} on it will be removed from your library, with their locations and notes. This cannot be undone.`
                      : `${shelf.name} is empty. This cannot be undone.`,
                    label: 'Delete shelf',
                    keep: 'Keep',
                    danger: true,
                    onYes: handleDeleteShelf,
                  });
                }}
              >
                <Trash2 size={22} aria-hidden="true" />
                <span>Delete shelf</span>
              </button>
            </>
          )}
        </Modal>
      )}

      {asking && <Ask {...asking} onClose={() => setAsking(null)} />}

      {shelfForm && (
        <Modal onClose={() => setShelfForm(null)} title="Edit shelf" busy={actionLoading}>
          <form onSubmit={handleSaveShelf}>
            {textField('edit-shelf-name', 'Name', shelfForm.name, (name) => setShelfForm((f) => ({ ...f, name })), { required: true })}
            {textField('edit-shelf-desc', 'Description', shelfForm.description, (description) => setShelfForm((f) => ({ ...f, description })))}
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setShelfForm(null)} disabled={actionLoading}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={actionLoading || !shelfForm.name.trim()}>
                {actionLoading ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Resolved from the live shelf, so a read toggle or an edit shows here
          without a second copy of the book. */}
      {viewing && (
        <BookSheet
          book={viewing}
          books={shelf.books}
          canEdit={isCollaborator}
          onClose={() => setViewingBook(null)}
          onChange={(patch) => patchBook(viewing.mapping_id, patch)}
          onBack={() => handleReturned(viewing)}
          onEdit={() => startEditing(viewing)}
          onRemove={() => handleRemoveBooks([viewing])}
        />
      )}

      {editingMapping && (
        <Modal onClose={() => setEditingMapping(null)} title="Edit book" busy={actionLoading}>
          <form onSubmit={handleUpdateAnnotations}>
            <p className="text-muted" style={{ marginBottom: 18 }}>{editingMapping.title}</p>
            <PlaceField id="edit-location" value={editLocation} onChange={setEditLocation} places={places} disabled={actionLoading} />
            <div className="form-group">
              <label className="form-label" htmlFor="edit-notes">Notes</label>
              <textarea
                id="edit-notes"
                className="form-input"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="What you thought of it"
                disabled={actionLoading}
              />
            </div>
            {writeableShelves.length > 0 && (
              <div className="form-group">
                <label className="form-label" htmlFor="edit-shelf">Shelf</label>
                <select
                  id="edit-shelf"
                  className="form-input"
                  value={targetBookshelfId}
                  onChange={(e) => setTargetBookshelfId(e.target.value)}
                  disabled={actionLoading}
                >
                  <option value="">{shelf.name}</option>
                  {writeableShelves.map((w) => <option key={w.id} value={w.id}>Move to {w.name}</option>)}
                </select>
              </div>
            )}
            <details className="more-fields">
              <summary>Fix the title, author, cover or description</summary>
              <p className="text-muted" style={{ marginBottom: 14 }}>Only this copy changes.</p>
              {DETAIL_FIELDS.map(([key, label, props]) => (key === 'description' ? (
                <div key={key} className="form-group">
                  <label className="form-label" htmlFor="edit-description">{label}</label>
                  <textarea
                    id="edit-description"
                    className="form-input"
                    rows={5}
                    value={editDetails[key]}
                    onChange={(e) => setEditDetails((d) => ({ ...d, [key]: e.target.value }))}
                    disabled={actionLoading}
                  />
                </div>
              ) : (
                <React.Fragment key={key}>
                  {textField(`edit-${key}`, label, editDetails[key], (v) => setEditDetails((d) => ({ ...d, [key]: v })), props)}
                </React.Fragment>
              )))}
              {editingMapping.is_edited && (
                <button type="button" className="text-btn" onClick={() => handleUpdateAnnotations(null, null)} disabled={actionLoading}>
                  Put the original details back
                </button>
              )}
            </details>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditingMapping(null)} disabled={actionLoading}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                {actionLoading ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {isShareModalOpen && shelf.isOwner && (
        <Modal onClose={() => { setIsShareModalOpen(false); setShareLink(null); }} title="Share this shelf" busy={shareLoading}>
          <fieldset style={styles.picks} disabled={shareLoading}>
            <legend className="form-label">What they can do</legend>
            {[
              ['view', 'Look', 'See the books, places and notes'],
              ['collaborator', 'Edit', 'Add, change and remove books too'],
            ].map(([value, label, hint]) => (
              <label key={value} className="pick">
                <input
                  type="radio"
                  name="share-permission"
                  value={value}
                  checked={invitePerm === value}
                  onChange={() => { setInvitePerm(value); setShareLink(null); }}
                />
                <span><strong>{label}</strong><span>{hint}</span></span>
              </label>
            ))}
          </fieldset>

          {shareLink ? (
            <LinkBox
              link={`${window.location.origin}/invite#${shareLink.token}`}
              label="Send them this link"
              hint={shareLink.canJoin
                ? 'It works for one person, for a week. They can make an account with it if they need one.'
                : 'It works for one person, for a week. They need a BookBinder account already.'}
              shareText={`Have a look at my shelf: ${shelf.name}`}
            />
          ) : (
            <button type="button" className="btn btn-primary btn-block" onClick={handleMakeLink} disabled={shareLoading}>
              <Link2 size={20} aria-hidden="true" />
              <span>Make a link to send</span>
            </button>
          )}

          <form onSubmit={handleInviteShare} style={{ marginTop: 26 }}>
            <label className="form-label" htmlFor="share-email">Or type the email of someone already here</label>
            <div style={{ display: 'flex', gap: 10 }}>
              <input
                id="share-email"
                type="email"
                className="form-input"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
                disabled={shareLoading}
              />
              <button type="submit" className="btn btn-secondary" disabled={shareLoading}>Share</button>
            </div>
          </form>

          {shares.length > 0 && <h3 style={{ marginTop: 28 }}>People with access</h3>}
          {shares.map((p) => (
            <div key={p.id} className="book-row">
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {p.email}
                <span className="text-muted" style={{ display: 'block' }}>
                  {p.permission === 'collaborator' ? 'Can edit' : 'Can look'}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-ghost-danger"
                aria-label={`Remove ${p.email}`}
                onClick={() => setAsking({
                  title: 'Stop sharing?',
                  text: `${p.email} will no longer see ${shelf.name}.`,
                  label: 'Stop sharing',
                  keep: 'Keep sharing',
                  danger: true,
                  onYes: () => handleRemoveShare(p.id),
                })}
              >
                Remove
              </button>
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

/** Draws the next batch as it nears the screen; still a button where that is not supported. */
function MoreBooks({ onMore }) {
  const ref = useRef(null);
  const latest = useRef(onMore);
  latest.current = onMore;

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && latest.current(),
      { rootMargin: '1200px' }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return <button ref={ref} type="button" className="btn btn-secondary" style={{ margin: '24px auto' }} onClick={onMore}>Show more</button>;
}

/** The tick on a book while several are being chosen. */
function PickMark({ on }) {
  return <span className={`pick-mark${on ? ' pick-mark-on' : ''}`} aria-hidden="true">{on && <Check size={18} />}</span>;
}

/** Longer than this and a description opens folded, so the facts stay in reach. */
const FOLD_AT = 320;

function Description({ text }) {
  const [open, setOpen] = useState(false);
  const folds = text.length > FOLD_AT;
  return (
    <div>
      <h3>About this book</h3>
      <p id="book-about" className={`book-about${folds && !open ? ' book-about-folded' : ''}`}>{text}</p>
      {folds && (
        <button
          type="button"
          className="text-btn"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="book-about"
        >
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}

/** Everything about one copy: the cover, where it stands, and what it is. */
function BookSheet({ book, books, canEdit, onClose, onChange, onBack, onEdit, onRemove }) {
  const place = (book.physical_location || '').trim();
  const together = place ? books.filter((b) => (b.physical_location || '').trim() === place) : books;
  // Keep this book in the drawn stretch however long the shelf is
  const start = Math.max(0, together.findIndex((b) => b.mapping_id === book.mapping_id) - 8);
  const bars = ean13Path(book.isbn);

  const facts = [
    ['Genre', book.genre],
    ['Pages', book.page_count],
    ['Published', book.publication_date],
    // Stand-ins the server stores when it was told neither
    ['Publisher', book.publisher === 'Unknown Publisher' ? null : book.publisher],
    ['ISBN', bars || /^(MANUAL|GOOGLE|OPENLIBRARY)/.test(book.isbn || '') ? null : book.isbn],
  ].filter(([, v]) => v);

  return (
    <Modal onClose={onClose} labelledBy="book-title" width="900px" className="book-sheet">
      <div className="book-hero cloth">
        <Foil />
        <BookVolume
          title={book.title}
          author={book.author}
          coverUrl={book.cover_image_url}
          seed={seedOf(book)}
          size="lg"
          isRead={book.is_read}
        />
      </div>

      <div className="book-body">
        <div>
          <h1 id="book-title">{book.title}</h1>
          <p className="text-muted" style={{ marginTop: 8, fontSize: '1.0625rem' }}>{book.author || 'Unknown author'}</p>
          {book.series && (
            <p className="text-muted" style={{ marginTop: 4 }}>
              {book.series_number ? `Book ${book.series_number} in ${book.series}` : `Part of ${book.series}`}
            </p>
          )}
        </div>

        <ReadingCard book={book} canEdit={canEdit} onSaved={onChange} />

        {canEdit ? (
          <div className="book-actions">
            {!book.is_lent && <LoanCard book={book} canEdit onSaved={onChange} onBack={onBack} />}
            <button type="button" className="btn btn-secondary" onClick={onEdit}>
              <Pencil size={18} aria-hidden="true" />
              <span>Edit or move</span>
            </button>
          </div>
        ) : null}
        {book.is_lent && <LoanCard book={book} canEdit={canEdit} onSaved={onChange} onBack={onBack} />}

        <div className="card book-where">
          <div className="book-where-head">
            <MapPin size={22} aria-hidden="true" />
            <div>
              <h3>{place || 'No place set'}</h3>
              <p>{place ? `${countBooks(together.length)} kept here` : 'Edit the book to say where it lives'}</p>
            </div>
          </div>
          <MiniShelf books={together.slice(start, start + 40)} highlightId={book.mapping_id} />
        </div>

        {book.description && <Description key={book.mapping_id} text={book.description} />}

        {book.notes && (
          <div>
            <h3>Notes</h3>
            <p style={{ marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{book.notes}</p>
          </div>
        )}

        {facts.length > 0 && (
          <dl className="facts">
            {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        )}

        {bars && (
          <div className="barcode">
            <svg viewBox="0 0 95 54" preserveAspectRatio="none" aria-hidden="true"><path d={bars} /></svg>
            <span aria-label={`ISBN ${book.isbn}`}>{book.isbn}</span>
          </div>
        )}

        {canEdit && (
          <button type="button" className="btn btn-ghost btn-ghost-danger" onClick={onRemove}>
            <Trash2 size={18} aria-hidden="true" />
            <span>Remove from shelf</span>
          </button>
        )}
      </div>
    </Modal>
  );
}

const styles = {
  narrow: { width: '100%', maxWidth: '640px' },
  searchBar: { display: 'flex', gap: '10px', margin: '16px 0' },
  errorText: { color: 'var(--danger-text)', marginBottom: '14px' },
  formRow: { display: 'flex', flexWrap: 'wrap', columnGap: '14px' },
  note: { display: 'flex', gap: '12px', padding: '14px 16px', marginBottom: '20px' },
  tray: { marginTop: '22px', padding: '16px' },
  picks: { border: 0, display: 'grid', gap: '10px', marginBottom: '18px' },
};
