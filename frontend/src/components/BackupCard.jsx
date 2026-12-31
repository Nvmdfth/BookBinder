import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, Database, Download, RotateCcw } from 'lucide-react';
import AccessKeys from './AccessKeys';
import Modal from './Modal';
import { api } from '../utils/api';

const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const SCHEDULES = [['daily', 'Every day'], ['weekly', 'Every week'], ['off', 'Never']];

/** Scheduled backups: whether they are working, what is on file, and putting one back. */
export default function BackupCard({ say }) {
  const [status, setStatus] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(null); // { name } from the list, or { file } chosen here
  const [showAll, setShowAll] = useState(false);
  const picker = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await api('/api/admin/backups');
      setStatus({ files: [], ...data });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const backUp = async () => {
    setBusy(true);
    try {
      await api('/api/admin/backups', { method: 'POST' });
      say({ type: 'success', text: 'Backup made.' });
    } catch (err) {
      say({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
      load();
    }
  };

  const setSchedule = async (schedule) => {
    try {
      await api('/api/settings', { method: 'PUT', body: { backup_schedule: schedule } });
      load();
    } catch (err) {
      say({ type: 'error', text: err.message });
    }
  };

  const files = status?.files || [];

  return (
    <section className="card admin-card">
      <h2>Backups</h2>

      {failed && <p role="alert">Could not check the backups. Reload the page to try again.</p>}
      {status?.warning && (
        <p role="alert" style={{ display: 'flex', gap: 10, color: 'var(--danger-text)' }}>
          <AlertTriangle size={20} style={{ flex: 'none' }} aria-hidden="true" />
          {status.warning}
        </p>
      )}
      {status && !status.warning && (
        <p style={{ display: 'flex', gap: 10 }}>
          <CheckCircle size={20} style={{ flex: 'none', color: files.length > 0 ? 'var(--success-color)' : 'var(--text-muted)' }} aria-hidden="true" />
          {files.length > 0 ? `Last backup: ${when(files[0].at)}` : 'No backups yet.'}
        </p>
      )}

      {status && (
        <>
          <div className="admin-pair">
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" htmlFor="backup-schedule">Back up by itself</label>
              <select id="backup-schedule" className="form-input" value={status.schedule} onChange={(e) => setSchedule(e.target.value)}>
                {SCHEDULES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <button type="button" className="btn btn-primary" onClick={backUp} disabled={busy}>
              <Database size={20} aria-hidden="true" />
              <span>{busy ? 'Backing up…' : 'Back up now'}</span>
            </button>
          </div>
          <p className="text-muted">
            Each one holds every account, book and picture. The newest {status.keep} are kept on this server, so download one
            now and then and keep it somewhere else.
          </p>
        </>
      )}

      {files.length > 0 && (
        <div>
          {files.slice(0, showAll ? undefined : 3).map((f) => (
            <div key={f.name} className="book-row">
              <span style={{ flex: 1, minWidth: 0 }}>
                {when(f.at)}
                <span className="text-muted" style={{ display: 'block' }}>{size(f.size)}</span>
              </span>
              <a className="icon-btn" href={`/api/admin/backups/${f.name}`} download aria-label={`Download the backup from ${when(f.at)}`} title="Download">
                <Download size={20} aria-hidden="true" />
              </a>
              <button type="button" className="icon-btn" onClick={() => setRestoring({ name: f.name, label: when(f.at) })} aria-label={`Go back to the backup from ${when(f.at)}`} title="Go back to this one">
                <RotateCcw size={20} aria-hidden="true" />
              </button>
            </div>
          ))}
          {files.length > 3 && !showAll && (
            <button type="button" className="text-btn" onClick={() => setShowAll(true)}>Show all {files.length}</button>
          )}
        </div>
      )}

      <div>
        <button type="button" className="text-btn" onClick={() => picker.current.click()}>Restore from a file</button>
        <input
          ref={picker}
          type="file"
          accept=".gz,.dump"
          hidden
          aria-label="Backup file"
          onChange={(e) => {
            const file = e.target.files[0];
            if (file) setRestoring({ file, label: file.name });
            e.target.value = '';
          }}
        />
        <AccessKeys />
      </div>

      {restoring && <Restore from={restoring} onClose={() => setRestoring(null)} />}
    </section>
  );
}

function Restore({ from, onClose }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const restore = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Both ways in ask the server for the same exact words
      if (from.name) {
        await api(`/api/admin/backups/${from.name}/restore`, { method: 'POST', body: { confirm: 'REPLACE_ALL_DATA' } });
      } else {
        const body = new FormData();
        body.append('file', from.file);
        body.append('confirm', 'REPLACE_ALL_DATA');
        const res = await fetch('/api/admin/restore', { method: 'POST', body });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'The restore did not work. Nothing was changed.');
      }
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const reload = () => window.location.assign('/');
    return (
      <Modal onClose={reload} title="Restored" width="440px">
        <p style={{ marginBottom: 20 }} role="status">Everything is back as it was in that backup. You may need to sign in again.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={reload}>Open my library</button>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} title="Go back to this backup?" busy={busy}>
      <form onSubmit={restore}>
        <p style={{ marginBottom: 10, overflowWrap: 'anywhere' }}><strong>{from.label}</strong></p>
        <p style={{ marginBottom: 18 }}>
          Every account, shelf and book is replaced with what is in the backup. Anything added or changed since then is lost.
        </p>
        {error && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: 14 }}>{error}</p>}
        <div className="form-group">
          <label className="form-label" htmlFor="restore-confirm">Type “replace” to confirm</label>
          <input id="restore-confirm" className="form-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" disabled={busy} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-danger" disabled={busy || typed.trim().toLowerCase() !== 'replace'}>
            {busy ? 'Restoring…' : 'Replace everything'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
