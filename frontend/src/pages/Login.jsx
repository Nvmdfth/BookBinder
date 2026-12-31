import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthProvider';
import { AlertCircle } from 'lucide-react';
import AuthCard from '../components/AuthCard';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState(null); // text once the server has asked for one
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const from = useLocation().state?.from || '/';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (!await login(email, password, code || undefined)) return setCode('');
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard
      footer={
        <p style={styles.footer}>
          Need an account?{' '}
          <Link to="/register" style={styles.footerLink}>Create one</Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} style={styles.form}>
        <div style={styles.titleRow}>
          <h2 style={styles.title}>{code === null ? 'Sign In' : 'One more step'}</h2>
        </div>

        {error && (
          <div style={styles.errorBanner} className="error-shake">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: '1px' }} />
            <span>{error}</span>
          </div>
        )}

        {code === null ? (
          <>
            <div className="form-group">
              <label className="form-label" htmlFor="login-email">Email</label>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                className="form-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="library@home.com"
                required
                disabled={loading}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="login-password">Password</label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                className="form-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
              />
            </div>
          </>
        ) : (
          <div className="form-group">
            <label className="form-label" htmlFor="login-code">Code from your authenticator app</label>
            <input
              id="login-code"
              className="form-input"
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-describedby="login-code-hint"
              required
              disabled={loading}
            />
            <p id="login-code-hint" className="form-hint">Lost your phone? Type one of your recovery codes instead.</p>
          </div>
        )}

        <button type="submit" className="btn btn-primary" style={styles.submitBtn} disabled={loading}>
          <span>{loading ? 'Signing in…' : 'Sign In'}</span>
        </button>
        <p style={{ ...styles.footer, marginTop: 8 }}>
          {code === null
            ? <Link to="/reset">Forgot your password?</Link>
            : <button type="button" className="text-btn" onClick={() => { setCode(null); setPassword(''); setError(null); }}>Start again</button>}
        </p>
      </form>
    </AuthCard>
  );
}

const styles = {
  form: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    marginBottom: '20px',
  },
  title: {
    fontSize: 'var(--step-2)',
    fontWeight: 600,
  },
  submitBtn: {
    marginTop: '4px',
    width: '100%',
  },
  errorBanner: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '9px',
    padding: '11px 14px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--danger-color)',
    background: 'color-mix(in srgb, var(--danger-color) 8%, transparent)',
    color: 'var(--danger-text)',
    fontSize: '0.85rem',
    marginBottom: '18px',
  },
  footer: {
    textAlign: 'center',
    fontSize: '0.88rem',
    color: 'var(--text-secondary)',
  },
  footerLink: {
    fontWeight: 700,
  },
};
