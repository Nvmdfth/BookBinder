import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthProvider';
import { useTheme } from '../context/ThemeProvider';
import { useOffline } from '../utils/offline';
import ScanModal from './ScanModal';
import Toast from './Toast';
import {
  Library, User, ShieldCheck, Sun, Moon, LogOut, UserCheck, AlertTriangle, ArrowLeft, CloudOff, ScanBarcode,
} from 'lucide-react';

export default function Layout({ children }) {
  const { user, logout, isAdmin, isImpersonating, stopImpersonation } = useAuth();
  const { toggleTheme, isDark } = useTheme();
  const offline = useOffline();
  const navigate = useNavigate();
  const location = useLocation();

  // Scanning is shelf-independent from here: the modal asks where a volume goes
  // rather than assuming the page you happen to be on.
  const [scanOpen, setScanOpen] = useState(false);

  const [message, setMessage] = useState(null);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleStopImpersonation = async () => {
    try {
      await stopImpersonation();
      navigate('/admin');
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const getInitials = (email) => {
    if (!email) return 'B';
    return email.split('@')[0].slice(0, 2).toUpperCase();
  };

  const isActiveRoute = (path) => location.pathname === path;
  const link = (path, label, icon, base) => (
    <Link
      to={path}
      className={`${base}${isActiveRoute(path) ? ` ${base}-active` : ''}`}
      aria-current={isActiveRoute(path) ? 'page' : undefined}
    >
      {icon}
      <span>{label}</span>
    </Link>
  );

  return (
    <div className="app-shell">
      {/* Desktop bar. On a phone the tray below carries navigation instead. */}
      <header className="app-topbar cloth">
        <Link to="/" className="app-brand">BookBinder</Link>
        <nav className="app-topnav" aria-label="Main">
          {link('/', 'Library', <Library size={19} />, 'nav-link')}
          {link('/profile', 'You', <User size={19} />, 'nav-link')}
          {isAdmin && link('/admin', 'Admin', <ShieldCheck size={19} />, 'nav-link')}
        </nav>
        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {isDark ? <Sun size={20} /> : <Moon size={20} />}
        </button>
        <button type="button" className="icon-btn" onClick={handleLogout} aria-label="Sign out">
          <LogOut size={20} />
        </button>
        <button type="button" className="btn btn-primary" onClick={() => setScanOpen(true)}>
          <ScanBarcode size={20} />
          <span>Scan books</span>
        </button>
        {user?.avatarUrl
          ? <img src={user.avatarUrl} alt="" className="avatar" />
          : <span className="avatar" title={user?.email}>{getInitials(user?.email)}</span>}
      </header>

      <main>
        {isImpersonating && (
          <div className="impersonation" role="alert">
            <UserCheck size={18} style={{ flex: 'none' }} />
            <span style={{ flex: '1 1 200px' }}>
              You are using BookBinder as <strong>{user?.email}</strong>. What you change is logged.
            </span>
            <button className="btn btn-secondary" onClick={handleStopImpersonation}>
              <ArrowLeft size={16} />
              <span>Back to my account</span>
            </button>
          </div>
        )}
        {isAdmin && user?.backupWarning && location.pathname !== '/admin' && (
          <div className="impersonation" role="alert">
            <AlertTriangle size={18} style={{ flex: 'none' }} aria-hidden="true" />
            <span style={{ flex: '1 1 200px' }}>{user.backupWarning}</span>
            <Link to="/admin" className="btn btn-secondary">See backups</Link>
          </div>
        )}
        {offline && (
          <div className="impersonation" role="status">
            <CloudOff size={18} style={{ flex: 'none' }} aria-hidden="true" />
            <span style={{ flex: '1 1 200px' }}>No connection. These are the books saved on this device, and changes have to wait.</span>
          </div>
        )}
        <div className="app-content">{children}</div>
      </main>

      {/* Thumb-reachable tray (Req 4.1.1). Scanning is the app's main verb, so
          it takes the centre and the largest target. */}
      <nav className="app-bottom-tray" aria-label="Main">
        {link('/', 'Library', <Library size={22} />, 'tray-link')}
        <button type="button" className="app-scan-fab" onClick={() => setScanOpen(true)}>
          <ScanBarcode size={26} />
          <span>Scan</span>
        </button>
        {link('/profile', 'You', <User size={22} />, 'tray-link')}
      </nav>

      <Toast message={message} onDismiss={() => setMessage(null)} />
      {scanOpen && <ScanModal onClose={() => setScanOpen(false)} />}
    </div>
  );
}
