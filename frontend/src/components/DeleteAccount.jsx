import React, { useEffect, useState } from 'react';
import Modal from './Modal';

const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Says exactly what goes and what stays before an account is deleted. */
export default function DeleteAccount({ user, onDelete, onDisable, onClose }) {
  const [confirmEmail, setConfirmEmail] = useState('');
  const [preview, setPreview] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    fetch(`/api/settings/users/${user.id}/deletion-preview`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('preview failed'))))
      .then((data) => { if (!stale) setPreview(data); })
      .catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [user.id]);

  return (
    <Modal onClose={onClose} title="Delete this account?">
      <form onSubmit={(e) => { e.preventDefault(); onDelete(); }}>
        <p style={{ marginBottom: 14, overflowWrap: 'anywhere' }}><strong>{user.email}</strong></p>

        <div aria-live="polite" style={{ marginBottom: 18 }}>
          {failed && <p role="alert">Could not check what would be deleted. Close this and try again.</p>}
          {!failed && !preview && <p className="text-muted">Checking what would be deleted…</p>}
          {preview && (
            <ul style={{ paddingLeft: 20, display: 'grid', gap: 6 }}>
              <li>
                <strong>Deleted for good:</strong> {count(preview.shelves, 'shelf', 'shelves')} and the {count(preview.books, 'book')} on them
                {preview.added_by_others > 0 && `, including ${count(preview.added_by_others, 'book')} other people added`}.
              </li>
              {preview.people_losing_access > 0 && (
                <li>{count(preview.people_losing_access, 'person', 'people')} will lose shelves shared with them.</li>
              )}
              {preview.kept_for_others > 0 && (
                <li><strong>Kept:</strong> {count(preview.kept_for_others, 'book')} they added to other people&apos;s shelves.</li>
              )}
            </ul>
          )}
        </div>

        {!user.is_disabled && (
          <p className="text-muted" style={{ marginBottom: 18 }}>
            To stop them signing in without deleting anything,{' '}
            <button type="button" className="text-btn" onClick={onDisable}>disable the account</button> instead.
          </p>
        )}

        <div className="form-group">
          <label className="form-label" htmlFor="delete-email">Type their email to confirm</label>
          <input
            id="delete-email"
            type="text"
            className="form-input"
            value={confirmEmail}
            onChange={(e) => setConfirmEmail(e.target.value)}
            autoComplete="off"
            required
          />
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Keep account</button>
          <button
            type="submit"
            className="btn btn-danger"
            disabled={!preview || confirmEmail.trim().toLowerCase() !== user.email}
          >
            Delete account
          </button>
        </div>
      </form>
    </Modal>
  );
}
