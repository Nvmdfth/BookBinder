import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, MinusCircle, RefreshCw } from 'lucide-react';
import Modal from './Modal';
import { api } from '../utils/api';
import { parseCsv } from '../utils/csv';

/** What a column can be, and the headings that give it away. Later matches win. */
const FIELDS = [
  ['title', 'Title', (k) => k === 'book' || k === 'name' || k.includes('title')],
  ['author', 'Author', (k) => k === 'creator' || k === 'writer' || k.includes('author')],
  ['isbn', 'ISBN', (k) => k.includes('isbn') || k === 'barcode' || k === 'code'],
  ['publisher', 'Publisher', (k) => k.includes('publisher')],
  ['physicalLocation', 'Place', (k) => k === 'location' || k === 'place' || k.includes('shelf') || k.includes('room')],
  ['notes', 'Notes', (k) => k === 'comment' || k === 'review' || k.includes('notes')],
];

const books = (n) => `${n.toLocaleString()} ${n === 1 ? 'book' : 'books'}`;
const cell = (row, column) => (column ? String(row[column] ?? '').trim() : '');

/** Best guess at which column is which, by heading and then by what an ISBN looks like. */
function guessColumns(headers, rows) {
  const guess = {};
  for (const header of headers) {
    const k = header.toLowerCase().trim();
    const field = FIELDS.find(([, , matches]) => matches(k));
    if (field) guess[field[0]] = header;
  }
  guess.isbn ||= headers.find((h) => /^(97[89])?\d{9}[\dX]$/i.test(cell(rows[0] || {}, h).replace(/[- ]/g, '')));
  return guess;
}

function readRows(name, text) {
  if (/\.json$/i.test(name)) {
    const data = JSON.parse(text);
    const rows = (Array.isArray(data) ? data : [data]).filter((r) => r && typeof r === 'object');
    return { headers: Object.keys(rows[0] || {}), rows };
  }
  const [headers = [], ...lines] = parseCsv(text);
  return { headers, rows: lines.map((values) => Object.fromEntries(headers.map((h, i) => [h, values[i] ?? '']))) };
}

const post = (url, body) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Add one row: by ISBN if that finds it, otherwise from what the file says. */
async function addBook(item, bookshelfId) {
  const { isbn, physicalLocation, notes } = item;
  if (isbn.length >= 9) {
    const res = await post(`/api/books/scan/${encodeURIComponent(isbn)}`, { bookshelfId, physicalLocation, notes });
    if (res.ok) return 'added';
    if (res.status === 409) return 'already';
  }
  const res = await post('/api/books/manual', { ...item, bookshelfId, isbn: isbn || null });
  if (res.ok) return 'added';
  if (res.status === 409) return 'already';
  throw new Error((await res.json().catch(() => ({}))).error || 'Could not add it.');
}

const STATES = {
  adding: ['Adding', <RefreshCw key="i" size={18} className="spin" aria-hidden="true" />],
  added: ['Added', <CheckCircle2 key="i" size={18} aria-hidden="true" />],
  already: ['Already there', <MinusCircle key="i" size={18} aria-hidden="true" />],
  failed: ['Not added', <AlertCircle key="i" size={18} aria-hidden="true" />],
};

const NEW_SHELF = 'new';

/** Add many books from a spreadsheet: choose a file, check the columns, go. */
export default function ImportBooks({ onClose }) {
  const [shelves, setShelves] = useState([]);
  const [target, setTarget] = useState(NEW_SHELF);
  const [newName, setNewName] = useState('');
  const [file, setFile] = useState(null); // { name, headers, rows }
  const [columns, setColumns] = useState({});
  const [error, setError] = useState(null);
  const [states, setStates] = useState([]); // one { state, why } per book once started
  const [phase, setPhase] = useState('choose'); // choose | adding | done

  useEffect(() => {
    let stale = false;
    api('/api/bookshelves').then((data) => {
      const mine = data.filter((s) => s.role !== 'view');
      if (stale || mine.length === 0) return;
      setShelves(mine);
      setTarget(String(mine[0].id));
    }).catch(() => {});
    return () => { stale = true; };
  }, []);

  const choose = async (chosen) => {
    setFile(null);
    setError(null);
    if (!chosen) return;
    if (!/\.(csv|json)$/i.test(chosen.name)) {
      setError('Choose a CSV or JSON file. From Excel or Google Sheets, save or download it as CSV first.');
      return;
    }
    try {
      const read = readRows(chosen.name, await chosen.text());
      if (read.rows.length === 0) throw new Error('empty');
      setFile({ name: chosen.name, ...read });
      setColumns(guessColumns(read.headers, read.rows));
    } catch {
      setError('Could not find any books in that file. The first row should name the columns.');
    }
  };

  const items = file && columns.title
    ? file.rows.map((row) => ({
      ...Object.fromEntries(FIELDS.map(([key]) => [key, cell(row, columns[key])])),
      isbn: cell(row, columns.isbn).replace(/[- ]/g, '').toUpperCase(),
    })).filter((item) => item.title || item.isbn).map((item) => ({ ...item, title: item.title || 'Untitled' }))
    : [];

  const start = async (e) => {
    e.preventDefault();
    setError(null);
    setPhase('adding');
    try {
      const bookshelfId = target === NEW_SHELF
        ? (await api('/api/bookshelves', { method: 'POST', body: { name: newName } })).bookshelf.id
        : target;
      for (let i = 0; i < items.length; i += 1) {
        const mark = (state, why) => setStates((prev) => { const next = [...prev]; next[i] = { state, why }; return next; });
        mark('adding');
        try {
          mark(await addBook(items[i], bookshelfId));
        } catch (err) {
          mark('failed', err.message);
        }
        // The free book services turn away anyone asking too fast
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      setPhase('done');
    } catch (err) {
      setError(err.message);
      setPhase('choose');
    }
  };

  const tally = (state) => states.filter((s) => s?.state === state).length;
  const finished = states.length - tally('adding');

  return (
    <Modal onClose={onClose} title="Import books" width="640px" busy={phase === 'adding'}>
      {error && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: 14 }}>{error}</p>}

      {phase === 'choose' && (
        <form onSubmit={start}>
          <div className="form-group">
            <label className="form-label" htmlFor="import-file">CSV or JSON file</label>
            <input id="import-file" type="file" accept=".csv,.json" className="form-input" onChange={(e) => choose(e.target.files[0])} />
          </div>

          {file && (
            <>
              <h3>Which column is which?</h3>
              <p className="text-muted" style={{ margin: '4px 0 14px' }}>Matched for you. Change any that look wrong.</p>
              <div className="import-columns">
                {FIELDS.map(([key, label]) => (
                  <div key={key}>
                    <label className="form-label" htmlFor={`import-${key}`}>{label}</label>
                    <select id={`import-${key}`} className="form-input" value={columns[key] || ''} onChange={(e) => setColumns((c) => ({ ...c, [key]: e.target.value }))} required={key === 'title'}>
                      <option value="">{key === 'title' ? 'Choose a column' : 'Not in this file'}</option>
                      {file.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              {items.length > 0 && (
                <p className="text-muted" style={{ marginBottom: 18 }}>
                  First book: <strong>{items[0].title}</strong>{items[0].author && ` by ${items[0].author}`}
                </p>
              )}

              <div className="form-group">
                <label className="form-label" htmlFor="import-shelf">Put them on</label>
                <select id="import-shelf" className="form-input" value={target} onChange={(e) => setTarget(e.target.value)}>
                  {shelves.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  <option value={NEW_SHELF}>A new shelf</option>
                </select>
              </div>
              {target === NEW_SHELF && (
                <div className="form-group">
                  <label className="form-label" htmlFor="import-name">New shelf name</label>
                  <input id="import-name" className="form-input" value={newName} onChange={(e) => setNewName(e.target.value)} required />
                </div>
              )}
              <button type="submit" className="btn btn-primary btn-block" disabled={items.length === 0}>
                {items.length > 0 ? `Import ${books(items.length)}` : 'Choose the title column'}
              </button>
            </>
          )}
        </form>
      )}

      {phase !== 'choose' && (
        <>
          <p aria-live="polite" style={{ marginBottom: 10 }}>
            {phase === 'adding'
              ? `Adding book ${Math.min(finished + 1, items.length)} of ${items.length}. Keep this open.`
              : [
                `Added ${books(tally('added'))}.`,
                tally('already') > 0 && `${tally('already')} already there.`,
                tally('failed') > 0 && `${tally('failed')} could not be added.`,
              ].filter(Boolean).join(' ')}
          </p>
          <progress className="import-progress" value={finished} max={items.length} aria-label="Books done" />
          <ul className="import-list">
            {items.map((item, i) => {
              const { state, why } = states[i] || {};
              const [label, icon] = STATES[state] || [];
              return (
                <li key={`${item.isbn}-${i}`}>
                  <span>{item.title}{why && <small style={{ display: 'block', color: 'var(--danger-text)' }}>{why}</small>}</span>
                  <span className="text-muted">{icon}{label || 'Waiting'}</span>
                </li>
              );
            })}
          </ul>
          {phase === 'done' && <button type="button" className="btn btn-primary btn-block" onClick={onClose}>Done</button>}
        </>
      )}
    </Modal>
  );
}
