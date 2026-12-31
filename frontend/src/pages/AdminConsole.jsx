import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AccountsCard from '../components/AccountsCard';
import ActivityCard from '../components/ActivityCard';
import Ask from '../components/Ask';
import BackupCard from '../components/BackupCard';
import PageHeader from '../components/PageHeader';
import Toast from '../components/Toast';
import { useAuth } from '../context/AuthProvider';
import { api } from '../utils/api';

const SWITCHES = [
  ['allow_open_registration', 'Anyone can sign up', 'Anyone who finds this address can make an account. When off, people need an invite.'],
  ['allow_member_invites', 'Members can invite people', 'When someone shares a shelf by link, the link can also make an account. When off, only links from an admin can.'],
  ['enable_google_books', 'Look books up on Google Books', 'Used first when a barcode is scanned.'],
  ['enable_open_library', 'Look books up on Open Library', 'Used when Google Books does not know the book, and for series and genres.'],
];

const count = (n) => `${n.toLocaleString()} unused book ${n === 1 ? 'record' : 'records'}`;

export default function AdminConsole() {
  const navigate = useNavigate();
  const { user, isAdmin, impersonateUser } = useAuth();
  const [settings, setSettings] = useState(null);
  const [unused, setUnused] = useState(null);
  const [message, setMessage] = useState(null);
  const [asking, setAsking] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let stale = false;
    api('/api/settings').then((data) => { if (!stale) setSettings(data); }).catch((err) => { if (!stale) setError(err.message); });
    api('/api/settings/orphans').then((data) => { if (!stale) setUnused(data); }).catch(() => {});
    return () => { stale = true; };
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="page-body"><div className="empty">
        <h2>This page is for admins</h2>
        <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>Go to my library</button>
      </div></div>
    );
  }

  const flip = async (key) => {
    const value = settings[key] === 'true' ? 'false' : 'true';
    try {
      setSettings((await api('/api/settings', { method: 'PUT', body: { [key]: value } })).settings);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const viewAs = async (target) => {
    try {
      await impersonateUser(target.id);
      navigate('/');
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const clearUnused = async () => {
    try {
      const { prunedCount } = await api('/api/settings/orphans/prune', { method: 'POST' });
      setUnused({ count: 0, orphans: [] });
      setMessage({ type: 'success', text: `Cleared ${count(prunedCount)}.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  return (
    <div>
      <PageHeader title="Admin" subtitle="Accounts, sign-up, backups and activity" onBack={() => navigate('/profile')} backLabel="Back to your account" />
      <Toast message={message} onDismiss={(shown) => setMessage((now) => (now === shown ? null : now))} />

      <div className="page-body admin-page">
        {error && <p role="alert" style={{ color: 'var(--danger-text)' }}>{error}</p>}

        <AccountsCard me={user} onViewAs={viewAs} say={setMessage} />
        <BackupCard say={setMessage} />

        {settings && (
          <section className="card admin-card">
            <h2>Settings</h2>
            {SWITCHES.map(([key, name, desc]) => {
              const on = settings[key] === 'true';
              return (
                <div key={key} className="setting">
                  <div>
                    <h3>{name}</h3>
                    <p id={`${key}-about`} className="text-muted">{desc}</p>
                  </div>
                  <button type="button" role="switch" className={`switch${on ? ' switch-on' : ''}`} aria-checked={on} aria-label={name} aria-describedby={`${key}-about`} onClick={() => flip(key)}>
                    <span className="switch-knob" />
                  </button>
                </div>
              );
            })}
          </section>
        )}

        {unused?.count > 0 && (
          <section className="card admin-card">
            <h2>{count(unused.count)}</h2>
            <p className="text-muted">
              Books someone looked up, or has since removed. They are on nobody&apos;s shelf, and only take up a little space.
            </p>
            <details className="more-fields">
              <summary>See them</summary>
              <ul style={{ paddingLeft: 20, maxHeight: 260, overflowY: 'auto' }}>
                {unused.orphans.map((b) => <li key={b.id}>{b.title}{b.author && `, ${b.author}`}</li>)}
              </ul>
            </details>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setAsking({
                title: 'Clear these records?',
                text: 'No shelf changes. If someone adds one of these books again, it is looked up again.',
                label: 'Clear them',
                onYes: clearUnused,
              })}
            >
              Clear them
            </button>
          </section>
        )}

        <ActivityCard />
      </div>

      {asking && <Ask {...asking} onClose={() => setAsking(null)} />}
    </div>
  );
}
