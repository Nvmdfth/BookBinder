import React, { useState } from 'react';
import { Star } from 'lucide-react';
import { showDay, today } from '../utils/day';
import { saveReading, statusOf } from '../utils/reading';

const STATUSES = [['want', 'Want to read'], ['reading', 'Reading'], ['read', 'Read']];

/** Where the reader has got to with a book, when, and how many stars. */
export default function ReadingCard({ book, canEdit, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const status = statusOf(book);

  const save = async (change) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveReading(book.mapping_id, change));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!canEdit) {
    const facts = [
      status === 'none' ? 'Unread' : STATUSES.find(([value]) => value === status)[1],
      status === 'read' && book.finished_on && `finished ${showDay(book.finished_on)}`,
      book.rating && `${book.rating} of 5 stars`,
    ].filter(Boolean);
    return <span className="stamp" style={{ alignSelf: 'flex-start' }}>{facts.join(', ')}</span>;
  }

  const day = (key, column, label) => (
    <div style={{ flex: '1 1 140px' }}>
      <label className="form-label" htmlFor={`reading-${key}`}>{label}</label>
      {/* Saved on leaving the field: a typed date passes through wrong ones on the way */}
      <input
        key={`${book.mapping_id}-${book[column]}`}
        id={`reading-${key}`}
        type="date"
        className="form-input"
        max={today()}
        defaultValue={book[column] || ''}
        onBlur={(e) => { if (!e.target.validity.badInput && e.target.value !== (book[column] || '')) save({ [key]: e.target.value || null }); }}
        disabled={busy}
      />
    </div>
  );

  return (
    <section className="reading" aria-label="Your reading">
      <div className="seg" role="group" aria-label="Reading status">
        {STATUSES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`seg-btn${status === value ? ' seg-btn-active' : ''}`}
            aria-pressed={status === value}
            onClick={() => save({ status: status === value ? 'none' : value })}
            disabled={busy}
          >
            {label}
          </button>
        ))}
      </div>

      {(status === 'reading' || status === 'read') && (
        <div className="reading-days">
          {day('startedOn', 'started_on', 'Started')}
          {status === 'read' && day('finishedOn', 'finished_on', 'Finished')}
        </div>
      )}

      {(status === 'read' || book.rating) && (
        <div className="stars" role="group" aria-label="Your rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`}
              aria-pressed={book.rating === n}
              className={n <= (book.rating || 0) ? 'star-on' : undefined}
              onClick={() => save({ rating: book.rating === n ? null : n })}
              disabled={busy}
            >
              <Star size={26} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" style={{ color: 'var(--danger-text)' }}>{error}</p>}
    </section>
  );
}
