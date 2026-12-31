import React, { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import Modal from './Modal';
import { api } from '../utils/api';

/** Drawn as one path, black on white whatever the theme, so a camera can read it. */
function QrCode({ text }) {
  const [path, n] = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < count; y += 1) for (let x = 0; x < count; x += 1) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return [d, count];
  }, [text]);
  return (
    <svg className="qr" viewBox={`-4 -4 ${n + 8} ${n + 8}`} role="img" aria-label="QR code for your authenticator app" shapeRendering="crispEdges">
      <path d={path} fill="#000" />
    </svg>
  );
}

/** Turning two-step sign-in on or off for your own account. */
export default function TwoStepCard() {
  const [status, setStatus] = useState(null);
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [turningOff, setTurningOff] = useState(false);
  const [entry, setEntry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stale = false;
    api('/api/two-step').then((data) => { if (!stale) setStatus(data); }).catch(() => {});
    return () => { stale = true; };
  }, []);

  const run = async (work) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setEntry('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const close = () => { setSetup(null); setTurningOff(false); setCodes(null); setEntry(''); setError(null); };

  const start = () => run(async () => setSetup(await api('/api/two-step/start', { method: 'POST' })));
  const confirm = (e) => {
    e.preventDefault();
    run(async () => {
      const { recoveryCodes } = await api('/api/two-step/confirm', { method: 'POST', body: { code: entry } });
      setSetup(null);
      setCodes(recoveryCodes);
      setStatus({ on: true, recoveryLeft: recoveryCodes.length });
    });
  };
  const turnOff = (e) => {
    e.preventDefault();
    run(async () => {
      await api('/api/two-step/off', { method: 'POST', body: { password: entry } });
      setTurningOff(false);
      setStatus({ on: false });
    });
  };

  if (!status) return null;
  const problem = error && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: 14 }}>{error}</p>;

  return (
    <section className="card admin-card">
      <h2>Two-step sign-in</h2>
      <p className="text-muted">
        {status.on
          ? `On. Signing in needs your password and a code from your phone. You have ${status.recoveryLeft} recovery ${status.recoveryLeft === 1 ? 'code' : 'codes'} left.`
          : 'Ask for a code from your phone as well as your password, so a stolen password is not enough.'}
      </p>
      {!setup && !turningOff && problem}
      <button
        type="button"
        className="btn btn-secondary"
        style={{ alignSelf: 'flex-start' }}
        onClick={status.on ? () => setTurningOff(true) : start}
        disabled={busy}
      >
        {status.on ? 'Turn it off' : 'Set it up'}
      </button>

      {setup && (
        <Modal onClose={close} title="Set up two-step sign-in" busy={busy}>
          <ol className="steps">
            <li>Install an authenticator app, such as Google Authenticator or the one in your password manager.</li>
            <li>
              Add BookBinder to it by scanning this:
              <QrCode text={setup.uri} />
              <a href={setup.uri} className="text-btn" style={{ display: 'inline-flex', alignItems: 'center' }}>On this phone? Open your app</a>
              <p className="text-muted">Or type in this key: <code style={{ overflowWrap: 'anywhere' }}>{setup.secret.match(/.{1,4}/g).join(' ')}</code></p>
            </li>
            <li>
              <form onSubmit={confirm}>
                <div className="form-group" style={{ marginTop: 0 }}>
                  <label className="form-label" htmlFor="two-step-code">Type the 6 digits it shows</label>
                  <input id="two-step-code" className="form-input" inputMode="numeric" autoComplete="one-time-code" value={entry} onChange={(e) => setEntry(e.target.value)} required disabled={busy} />
                </div>
                {problem}
                <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Checking…' : 'Turn it on'}</button>
              </form>
            </li>
          </ol>
        </Modal>
      )}

      {codes && (
        <Modal onClose={close} title="Save your recovery codes">
          <p style={{ marginBottom: 14 }}>
            If you lose your phone, one of these gets you in instead of the 6 digits. Each works once. They are not shown again.
          </p>
          <pre className="recovery">{codes.join('\n')}</pre>
          <button type="button" className="btn btn-primary btn-block" onClick={close}>I have saved them</button>
        </Modal>
      )}

      {turningOff && (
        <Modal onClose={close} title="Turn off two-step sign-in?" width="440px" busy={busy}>
          <form onSubmit={turnOff}>
            <p style={{ marginBottom: 16 }}>Your password alone will be enough to sign in.</p>
            <div className="form-group">
              <label className="form-label" htmlFor="two-step-password">Your password</label>
              <input id="two-step-password" type="password" autoComplete="current-password" className="form-input" value={entry} onChange={(e) => setEntry(e.target.value)} required disabled={busy} />
            </div>
            {problem}
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>Keep it on</button>
              <button type="submit" className="btn btn-danger" disabled={busy}>Turn it off</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
