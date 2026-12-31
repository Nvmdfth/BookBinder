import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthProvider';
import { useTheme } from '../context/ThemeProvider';
import ScanModal from './ScanModal';
import {
  Library, User, ShieldCheck, Sun, Moon, LogOut, UserCheck, ArrowLeft, ScanBarcode,
} from 'lucide-react';

export default function Layout({ children }) {
  const { user, logout, isAdmin, isImpersonating, stopImpersonation } = useAuth();
  const { toggleTheme, isDark } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  // Scanning is shelf-independent from here: the modal asks where a volume goes
  // rather than assuming the page you happen to be on.
  const [scanOpen, setScanOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleStopImpersonation = async () => {
    try {
      await stopImpersonation();
      navigate('/admin');
    } catch (err) {
      alert(err.message);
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
              Currently Impersonating <strong>{user?.email}</strong>.
            </span>
            <button className="btn btn-secondary" onClick={handleStopImpersonation}>
              <ArrowLeft size={16} />
              <span>Switch back to main profile</span>
            </button>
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

      {scanOpen && <ScanModal onClose={() => setScanOpen(false)} />}
    </div>
  );
}
