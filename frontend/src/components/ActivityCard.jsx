import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api';

const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const PAGE = 50;

/** Who did what, newest first. */
export default function ActivityCard() {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async (before) => {
    try {
      const data = await api(`/api/settings/activity${before ? `?before=${before}` : ''}`);
      const page = Array.isArray(data) ? data : [];
      setRows((prev) => (before ? [...prev, ...page] : page));
      setMore(page.length === PAGE);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = open ? rows : rows?.slice(0, 6);

  return (
    <section className="card admin-card">
      <h2>Activity</h2>
      {error && <p role="alert">{error}</p>}
      {rows?.length === 0 && <p className="text-muted">Nothing yet. Sign-ins and changes to accounts, settings and backups show up here.</p>}
      <ol className="activity">
        {shown?.map((r) => (
          <li key={r.id}>
            <span>{r.what}</span>
            <span className="text-muted">
              {r.who}{r.acting_as && <>, <strong>as {r.acting_as}</strong></>} · <time dateTime={r.at}>{when(r.at)}</time>
            </span>
          </li>
        ))}
      </ol>
      {!open && rows?.length > 6 && <button type="button" className="text-btn" onClick={() => setOpen(true)}>Show more</button>}
      {open && more && <button type="button" className="text-btn" onClick={() => load(rows[rows.length - 1].id)}>Show older</button>}
    </section>
  );
}
