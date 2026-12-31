import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AuthCard from '../components/AuthCard';
import { api } from '../utils/api';

const back = <p style={{ textAlign: 'center' }}><Link to="/login">Back to sign in</Link></p>;

/** Forgotten password: ask for a link, or with one in the address, choose a new password. */
export default function ResetPassword() {
  const token = useLocation().hash.slice(1);
  return token ? <Choose key={token} token={token} /> : <Request />;
}

function Request() {
  const [canEmail, setCanEmail] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stale = false;
    api('/api/auth/registration-status')
      .then((data) => { if (!stale) setCanEmail(Boolean(data.canEmailReset)); })
      .catch(() => { if (!stale) setCanEmail(false); });
    return () => { stale = true; };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSent((await api('/api/password-reset/request', { method: 'POST', body: { email } })).message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard footer={back}>
      <h2>Forgot your password?</h2>
      {canEmail === false && (
        <p>Ask the person who runs this BookBinder for a reset link. They can make one from the Admin page, and it lets you choose a new password.</p>
      )}
      {sent && <p role="status">{sent}</p>}
      {canEmail && !sent && (
        <form onSubmit={submit}>
          {error && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: 14 }}>{error}</p>}
          <div className="form-group">
            <label className="form-label" htmlFor="forgot-email">Your email</label>
            <input id="forgot-email" type="email" autoComplete="email" className="form-input" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} />
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Email me a reset link'}</button>
        </form>
      )}
    </AuthCard>
  );
}

function Choose({ token }) {
  const [email, setEmail] = useState(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stale = false;
    api('/api/password-reset/look', { method: 'POST', body: { token } })
      .then((data) => { if (!stale) setEmail(data.email); })
      .catch((err) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/password-reset', { method: 'POST', body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <AuthCard>
        <h2>Password changed</h2>
        <p role="status">Every device was signed out. Sign in with your new password.</p>
        <Link to="/login" className="btn btn-primary btn-block">Sign in</Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard footer={back}>
      <h2>Choose a new password</h2>
      {error && <p role="alert" style={{ color: 'var(--danger-text)' }}>{error}</p>}
      {email && (
        <form onSubmit={submit}>
          <p style={{ marginBottom: 16, overflowWrap: 'anywhere' }}>For {email}</p>
          <input type="hidden" autoComplete="username" value={email} readOnly />
          <div className="form-group">
            <label className="form-label" htmlFor="reset-password">New password</label>
            <input id="reset-password" type="password" autoComplete="new-password" className="form-input" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} required disabled={busy} aria-describedby="reset-hint" />
            <p id="reset-hint" className="form-hint">At least 10 characters.</p>
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
        </form>
      )}
    </AuthCard>
  );
}
