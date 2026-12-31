import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Star } from 'lucide-react';
import BookVolume from '../components/BookVolume';
import PageHeader from '../components/PageHeader';
import { api } from '../utils/api';
import { seedOf } from '../utils/binding';
import { showDay } from '../utils/day';

const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2026, m, 1))
  .map((d) => ({ short: d.toLocaleDateString(undefined, { month: 'narrow' }), long: d.toLocaleDateString(undefined, { month: 'long' }) }));

const books = (n) => `${n.toLocaleString()} ${n === 1 ? 'book' : 'books'}`;

/** Books finished each month. Point at, focus or tap a month for its number. */
function MonthChart({ months }) {
  const most = Math.max(...months);
  const [shown, setShown] = useState(months.indexOf(most));
  return (
    <figure className="months">
      <figcaption aria-live="polite"><strong>{MONTHS[shown].long}</strong> {books(months[shown])}</figcaption>
      <div className="months-plot">
        {months.map((n, m) => (
          <button
            key={MONTHS[m].long}
            type="button"
            className={m === shown ? 'month month-on' : 'month'}
            onMouseEnter={() => setShown(m)}
            onFocus={() => setShown(m)}
            onClick={() => setShown(m)}
            aria-label={`${MONTHS[m].long}: ${books(n)}`}
          >
            <span><i style={{ height: n ? `${(n / most) * 100}%` : 0 }} /></span>
            <small aria-hidden="true">{MONTHS[m].short}</small>
          </button>
        ))}
      </div>
    </figure>
  );
}

/** A year of reading. */
export default function Stats() {
  const navigate = useNavigate();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stale = false;
    setError(null);
    api(`/api/stats?year=${year}`)
      .then((got) => { if (!stale) setData(got); })
      .catch((err) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [year]);

  const years = [...new Set([thisYear, year, ...(data?.years || [])])].sort((a, b) => b - a);
  const finished = data?.books.length || 0;
  const undated = data?.undated > 0 && (
    <p className="text-muted">
      {books(data.undated)} marked as read {data.undated === 1 ? 'has' : 'have'} no finish date, so {data.undated === 1 ? 'it is' : 'they are'} not
      counted. Open a book to add one.
    </p>
  );

  return (
    <div>
      <PageHeader title="Your reading" subtitle={data ? `${books(finished)} finished in ${data.year}` : ' '} onBack={() => navigate('/')} backLabel="Back to library" />
      <div className="page-body stats">
        <div className="chip-row" role="group" aria-label="Year">
          {years.map((y) => (
            <button key={y} type="button" className={`chip${y === year ? ' chip-active' : ''}`} aria-pressed={y === year} onClick={() => setYear(y)}>{y}</button>
          ))}
        </div>

        {error && <p role="alert" style={{ color: 'var(--danger-text)' }}>{error}</p>}
        {!data && !error && <div className="skeleton" style={{ height: 260 }} />}

        {data && finished === 0 && (
          <div className="empty">
            <h2>Nothing finished in {data.year}</h2>
            <p>Open a book, choose Read, and say when you finished it. It shows up here.</p>
            {undated}
          </div>
        )}

        {data && finished > 0 && (
          <>
            <dl className="figures">
              <div><dt>Finished</dt><dd>{finished.toLocaleString()}</dd></div>
              {data.pages > 0 && <div><dt>Pages</dt><dd>{data.pages.toLocaleString()}</dd></div>}
              {data.rating && <div><dt>Average rating</dt><dd>{data.rating}<Star size={20} className="star-fill" aria-label="stars" /></dd></div>}
            </dl>

            <section className="card">
              <h2>By month</h2>
              <MonthChart key={data.year} months={data.months} />
            </section>

            {data.genres.length > 0 && (
              <section className="card">
                <h2>By genre</h2>
                <ul className="genres">
                  {data.genres.map(({ genre, count }) => (
                    <li key={genre}>
                      <span>{genre}</span><span>{count}</span>
                      <i style={{ width: `${(count / data.genres[0].count) * 100}%` }} aria-hidden="true" />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h2>Everything you finished</h2>
              {data.books.map((b) => (
                <div key={`${b.mapping_id}-${b.finished_on}`} className="book-row">
                  <Link className="cover-open" to={`/bookshelves/${b.bookshelf_id}?book=${b.mapping_id}`}>
                    <BookVolume title={b.title} author={b.author} coverUrl={b.cover_image_url} seed={seedOf(b)} />
                    <span className="cover-caption">
                      <span className="cover-caption-title">{b.title}</span>
                      <span>{b.author || 'Unknown author'}</span>
                      <span>{showDay(b.finished_on)}{b.rating && `, ${b.rating} of 5 stars`}</span>
                    </span>
                  </Link>
                </div>
              ))}
            </section>
            {undated}
          </>
        )}
      </div>
    </div>
  );
}
