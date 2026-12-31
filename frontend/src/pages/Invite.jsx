import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthCard from '../components/AuthCard';
import { useAuth } from '../context/AuthProvider';
import { api } from '../utils/api';

/** Where an invite link lands, signed in or not. The code is after the # in the address. */
export default function Invite() {
  const { isAuthenticated, loading, user, joinWithInvite } = useAuth();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const token = hash.slice(1);

  const [invite, setInvite] = useState(null);
  const [error, setError] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    let stale = false;
    setInvite(null);
    setError(null);
    api('/api/invites/look', { method: 'POST', body: { token } })
      .then((data) => { if (!stale) setInvite(data); })
      .catch((err) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [token]);

  const run = async (work) => {
    setBusy(true);
    setProblem(null);
    try {
      const { bookshelfId } = await work();
      navigate(bookshelfId ? `/bookshelves/${bookshelfId}` : '/', { replace: true });
    } catch (err) {
      setProblem(err.message);
      setBusy(false);
    }
  };

  const join = (e) => {
    e.preventDefault();
    run(() => joinWithInvite(token, email, password));
  };
  const accept = () => run(() => api('/api/invites/accept', { method: 'POST', body: { token } }));

  if (error) {
    return (
      <AuthCard>
        <h2>This link does not work</h2>
        <p role="alert">{error}</p>
        <Link to="/" className="btn btn-secondary btn-block">Go to BookBinder</Link>
      </AuthCard>
    );
  }
  if (!invite || loading) return <AuthCard><p className="text-muted" aria-live="polite">Opening your invite…</p></AuthCard>;

  const signIn = { pathname: '/login' };
  const from = { state: { from: `/invite${hash}` } };
  const offer = invite.shelfName ? (
    <>
      <h2>{invite.shelfName}</h2>
      <p>
        {invite.invitedBy} is sharing this shelf with you.{' '}
        {invite.permission === 'collaborator' ? 'You can add, change and remove books on it.' : 'You can look at the books on it.'}
      </p>
    </>
  ) : (
    <>
      <h2>Welcome to BookBinder</h2>
      <p>{invite.invitedBy} invited you to keep your books here.</p>
    </>
  );

  return (
    <AuthCard>
      <div style={{ overflowWrap: 'anywhere' }}>{offer}</div>
      {problem && <p role="alert" style={{ color: 'var(--danger-text)' }}>{problem}</p>}

      {isAuthenticated && invite.shelfName && (
        <div>
          <button type="button" className="btn btn-primary btn-block" onClick={accept} disabled={busy}>
            {busy ? 'Adding…' : 'Add it to my library'}
          </button>
          <p className="text-muted" style={{ marginTop: 10, textAlign: 'center' }}>Signed in as {user?.email}</p>
        </div>
      )}
      {isAuthenticated && !invite.shelfName && (
        <>
          <p>You already have an account, so this link is for someone else.</p>
          <Link to="/" className="btn btn-secondary btn-block">Go to my library</Link>
        </>
      )}

      {!isAuthenticated && !invite.canJoin && (
        <>
          <p>You need a BookBinder account to open it. Ask the person who runs this BookBinder if you do not have one.</p>
          <Link to={signIn} {...from} className="btn btn-primary btn-block">Sign in</Link>
        </>
      )}
      {!isAuthenticated && invite.canJoin && (
        <form onSubmit={join}>
          <div className="form-group">
            <label className="form-label" htmlFor="invite-email">Your email</label>
            <input id="invite-email" type="email" autoComplete="email" className="form-input" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="invite-password">Choose a password</label>
            <input id="invite-password" type="password" autoComplete="new-password" className="form-input" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} required disabled={busy} aria-describedby="invite-password-hint" />
            <p id="invite-password-hint" className="form-hint">At least 10 characters.</p>
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Creating your account…' : 'Create my account'}
          </button>
          <p style={{ marginTop: 10, textAlign: 'center' }}>
            <Link to={signIn} {...from}>I already have an account</Link>
          </p>
        </form>
      )}
    </AuthCard>
  );
}
