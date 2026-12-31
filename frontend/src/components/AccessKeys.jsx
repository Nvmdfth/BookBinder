import React, { useState, useEffect, useCallback } from 'react';
import { Key, Trash2, Copy } from 'lucide-react';

/*
 * Shown in the admin console so an operator can wire up an automation without
 * going to find the docs. Built from the live origin rather than a placeholder
 * host, so the examples are runnable exactly as displayed.
 */
const API_ORIGIN = typeof window !== 'undefined' ? window.location.origin : '';

const PULL_EXAMPLE = `GET ${API_ORIGIN}/api/admin/backup
  Authorization: Bearer bb_...

curl -fsS -H "Authorization: Bearer bb_..." \\
  -o "bookbinder-$(date +%F).dump" \\
  ${API_ORIGIN}/api/admin/backup`;

const PUSH_EXAMPLE = `POST ${API_ORIGIN}/api/admin/restore
  Authorization: Bearer bb_...
  multipart/form-data: file=@backup.dump, confirm=REPLACE_ALL_DATA

curl -fsS -X POST -H "Authorization: Bearer bb_..." \\
  -F "file=@bookbinder-2026-08-24.dump" \\
  -F "confirm=REPLACE_ALL_DATA" \\
  ${API_ORIGIN}/api/admin/restore`;

/** Keys that let another program make backups without signing in, and how to use one. */
export default function AccessKeys() {
  const [tokens, setTokens] = useState([]);
  const [tokenName, setTokenName] = useState('');
  const [mintedToken, setMintedToken] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  /** Both banners share one visual slot; setting one must clear the other,
   * or a failed download after a successful one shows red and green at once. */
  const showError = (message) => {
    setNotice('');
    setError(message);
  };

  const showNotice = (message) => {
    setError('');
    setNotice(message);
  };

  const loadTokens = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/tokens');
      if (!res.ok) return;
      const payload = await res.json();
      // A 200 carrying something other than a list would otherwise reach
      // tokens.map() and crash the whole admin console, not just this card.
      setTokens(Array.isArray(payload) ? payload : []);
    } catch {
      // A token list that fails to load must not take the backup controls with it.
    }
  }, []);

  useEffect(() => { loadTokens(); }, [loadTokens]);

  const handleMintToken = async () => {
    setBusy('mint');
    setError('');
    try {
      const res = await fetch('/api/admin/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: tokenName }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not make the key.');

      setMintedToken(payload.token);
      setTokenName('');
      loadTokens();
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleRevokeToken = async (id, name) => {
    // Without this guard, a second click while the first DELETE is still in
    // flight lands after the row is already revoked_at IS NULL-guarded away —
    // the API correctly 404s a request that names an already-revoked token,
    // but the UI must not report that as a failure of a revoke that in fact
    // succeeded. Reusing the `busy` string (rather than a boolean) keeps this
    // consistent with the download/restore/mint actions above.
    const busyKey = `revoke-${id}`;
    if (busy === busyKey) return;

    setBusy(busyKey);
    setError('');
    try {
      const res = await fetch(`/api/admin/tokens/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Could not cancel the key for ${name}.`);
      loadTokens();
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <details className="more-fields">
      <summary>Access keys for other programs</summary>
      {error && <div style={styles.error} role="alert">{error}</div>}
      {notice && <div style={styles.notice} role="status">{notice}</div>}

      <section style={styles.section}>
        <p style={styles.help}>
          Only needed if a tool such as n8n or a script fetches your backups. A key can read and
          replace everything here, so treat it like your password.
        </p>

        <div style={styles.endpoints}>
          <span style={styles.endpointsTitle}>How to use one</span>

          <span style={styles.endpointLabel}>Fetch a backup</span>
          <pre style={styles.code}>{PULL_EXAMPLE}</pre>

          <span style={styles.endpointLabel}>Put one back</span>
          <pre style={styles.code}>{PUSH_EXAMPLE}</pre>

          <span style={styles.endpointNote}>
            A failed backup returns <code>500</code> with a JSON body rather than a partial
            file, so a scheduled job can branch on the status code instead of inspecting
            the bytes. Restore refuses anything without the exact confirmation field.
          </span>
        </div>

        <label style={styles.label} htmlFor="token-name">What is it for?</label>
        <input
          className="form-input"
          id="token-name"
          type="text"
          value={tokenName}
          onChange={(e) => setTokenName(e.target.value)}
          placeholder="nightly backup"
        />
        <button
          className="btn btn-secondary"
          onClick={handleMintToken}
          disabled={!tokenName.trim() || busy === 'mint'}
        >
          <Key size={18} />
          <span>{busy === 'mint' ? 'Making…' : 'Make a key'}</span>
        </button>

        {mintedToken && (
          <div style={styles.mintedBox}>
            <p style={styles.mintedWarning}>
              Copy this now. It is never shown again.
            </p>
            <code style={styles.mintedValue}>{mintedToken}</code>
            <div style={styles.mintedActions}>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  // In a non-secure context navigator.clipboard is undefined, and
                  // even where it exists the write can reject (denied permission).
                  // Unhandled, that is a silent no-op at best and an unhandled
                  // promise rejection at worst — the admin gets no feedback
                  // either way about whether the one-time token was captured.
                  if (!navigator.clipboard) {
                    showError('Copying is not available here. Select the key and copy it.');
                    return;
                  }
                  navigator.clipboard.writeText(mintedToken).then(
                    () => showNotice('Key copied.'),
                    () => showError('Could not copy it. Select the key and copy it.')
                  );
                }}
              >
                <Copy size={16} />
                <span>Copy</span>
              </button>
              <button className="btn btn-secondary" onClick={() => setMintedToken(null)}>
                <span>I have saved it</span>
              </button>
            </div>
          </div>
        )}

        <ul style={styles.tokenList}>
          {tokens.map((t) => (
            <li key={t.id} style={styles.tokenRow}>
              <div>
                <span style={styles.tokenName}>{t.name}</span>
                <span style={styles.tokenMeta}>
                  {t.last_used_at
                    ? `Last used ${new Date(t.last_used_at).toLocaleDateString()}`
                    : 'Never used'}
                </span>
              </div>
              <button
                className="btn btn-danger"
                aria-label={`Cancel the key for ${t.name}`}
                onClick={() => handleRevokeToken(t.id, t.name)}
                disabled={busy === `revoke-${t.id}`}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </details>
  );
}

const styles = {
  section: { width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'flex-start' },
  label: { fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 },
  help: { fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.5 },
  code: {
    fontFamily: 'var(--font-code)',
    fontSize: '0.75rem',
    backgroundColor: 'var(--bg-primary)',
    padding: '12px',
    borderRadius: 'var(--radius-sm)',
    overflowX: 'auto',
    width: '100%',
    whiteSpace: 'pre',
  },
  error: {
    padding: '12px 16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'color-mix(in srgb, var(--danger-color) 11%, transparent)',
    color: 'var(--danger-text)',
    fontSize: '0.85rem',
    fontWeight: 600,
  },
  notice: {
    padding: '12px 16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'color-mix(in srgb, var(--success-color) 11%, transparent)',
    color: 'var(--success-color)',
    fontSize: '0.85rem',
    fontWeight: 600,
  },
  mintedBox: {
    width: '100%',
    padding: '16px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--danger-color)',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  mintedWarning: { fontSize: '0.8rem', fontWeight: 600, color: 'var(--danger-text)' },
  mintedValue: {
    fontFamily: 'var(--font-code)',
    fontSize: '0.8rem',
    wordBreak: 'break-all',
    backgroundColor: 'var(--bg-primary)',
    padding: '10px',
    borderRadius: 'var(--radius-sm)',
  },
  endpoints: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '14px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-primary)',
  },
  endpointsTitle: {
    fontSize: '0.75rem',
    fontWeight: 700,
    color: 'var(--text-muted)',
  },
  endpointLabel: {
    fontSize: '0.8rem',
    fontWeight: 600,
    color: 'var(--text-secondary)',
    marginTop: '6px',
  },
  endpointNote: {
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
    lineHeight: 1.5,
    marginTop: '6px',
  },
  mintedActions: { display: 'flex', gap: '8px' },
  tokenList: { listStyle: 'none', width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' },
  tokenRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '10px 12px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-primary)',
  },
  tokenName: { display: 'block', fontWeight: 600, fontSize: '0.9rem' },
  tokenMeta: { display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' },
};
