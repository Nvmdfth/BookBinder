import React, { useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import ImportBooks from '../components/ImportBooks';
import InstallCard from '../components/InstallCard';
import TwoStepCard from '../components/TwoStepCard';
import { useAuth } from '../context/AuthProvider';
import { useTheme } from '../context/ThemeProvider';
import { 
  User, Mail, ShieldAlert, Key, Upload, AlertCircle, CheckCircle,
  FileSpreadsheet, Download, Play, CheckCircle2, MinusCircle, RefreshCw, X, Plus, FolderPlus, Info,
  Sun, Moon, ShieldCheck, LogOut, ChevronRight
} from 'lucide-react';

export default function ProfileSettings() {
  const { user, updateProfile, updateAvatarUrl, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const { theme, setTheme, palette, setPalette, availablePalettes } = useTheme();
  
  const [email, setEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Status Alerts
  const [profileMessage, setProfileMessage] = useState(null);
  const [avatarMessage, setAvatarMessage] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [avatarLoading, setAvatarLoading] = useState(false);

  const fileInputRef = useRef(null);

  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setProfileMessage(null);

    if (newPassword && newPassword !== confirmPassword) {
      return setProfileMessage({ type: 'error', text: 'New passwords do not match.' });
    }

    setProfileLoading(true);
    try {
      await updateProfile(email, newPassword || null, currentPassword);
      setProfileMessage({ type: 'success', text: 'Profile updated successfully.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setProfileMessage({ type: 'error', text: err.message });
    } finally {
      setProfileLoading(false);
    }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      return setAvatarMessage({ type: 'error', text: 'JPEG, PNG, or WebP images only.' });
    }
    if (file.size > 5 * 1024 * 1024) {
      return setAvatarMessage({ type: 'error', text: 'Image file size cannot exceed 5MB.' });
    }

    setAvatarLoading(true);
    setAvatarMessage(null);

    const formData = new FormData();
    formData.append('avatar', file);

    try {
      const res = await fetch('/api/users/profile/avatar', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Avatar upload failed.');

      updateAvatarUrl(data.avatarUrl);
      setAvatarMessage({ type: 'success', text: 'Profile picture updated!' });
    } catch (err) {
      setAvatarMessage({ type: 'error', text: err.message });
    } finally {
      setAvatarLoading(false);
    }
  };


  const getInitials = (email) => {
    if (!email) return 'B';
    return email.split('@')[0].slice(0, 2).toUpperCase();
  };

  return (
    <div style={styles.profileContainer}>
      <PageHeader title="Account Settings" subtitle={user?.email} />

      <div style={styles.grid}>
        {/* Left Card - Avatar Upload */}
        <div style={styles.card} className="card">
          <h2 style={styles.cardTitle}>Profile Picture</h2>
          
          <div style={styles.avatarBlock}>
            {user?.avatarUrl ? (
              <img src={user.avatarUrl} alt="User Avatar" style={styles.avatarPreview} />
            ) : (
              <div style={styles.avatarFallback}>{getInitials(user?.email)}</div>
            )}
            
            <div style={styles.avatarMeta}>
              <span style={styles.roleBadge}>{user?.role}</span>
              <span style={styles.mimeInfo}>JPEG, PNG, WebP (Max 5MB)</span>
            </div>
          </div>

          {avatarMessage && (
            <div style={{
              ...styles.messageBanner,
              backgroundColor: avatarMessage.type === 'success' ? 'color-mix(in srgb, var(--success-color) 11%, transparent)' : 'color-mix(in srgb, var(--danger-color) 11%, transparent)',
              color: avatarMessage.type === 'success' ? 'var(--success-color)' : 'var(--danger-color)',
            }}>
              {avatarMessage.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              <span>{avatarMessage.text}</span>
            </div>
          )}

          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={handleAvatarChange} 
            style={{ display: 'none' }}
            accept="image/*"
            disabled={avatarLoading}
          />
          
          <button 
            type="button" 
            className="btn btn-secondary" 
            onClick={() => fileInputRef.current.click()}
            disabled={avatarLoading}
            style={styles.uploadBtn}
          >
            <Upload size={18} />
            <span>{avatarLoading ? 'Uploading...' : 'Change picture'}</span>
          </button>
        </div>

        {/* Right Card - Profile Credentials */}
        <div style={{ ...styles.card, flex: 2 }} className="card">
          <h2 style={styles.cardTitle}>Email and password</h2>

          {profileMessage && (
            <div style={{
              ...styles.messageBanner,
              backgroundColor: profileMessage.type === 'success' ? 'color-mix(in srgb, var(--success-color) 11%, transparent)' : 'color-mix(in srgb, var(--danger-color) 11%, transparent)',
              color: profileMessage.type === 'success' ? 'var(--success-color)' : 'var(--danger-color)',
            }} className={profileMessage.type === 'error' ? 'error-shake' : ''}>
              {profileMessage.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
              <span>{profileMessage.text}</span>
            </div>
          )}

          <form onSubmit={handleProfileSubmit} style={styles.form}>
            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input 
                type="email" 
                className="form-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={profileLoading}
              />
            </div>

            <div style={styles.divider}>
              <Key size={16} style={{ color: 'var(--text-muted)' }} />
              <span style={styles.dividerText}>Change password (optional)</span>
            </div>

            <div className="form-group">
              <label className="form-label">New Password</label>
              <input 
                type="password" 
                className="form-input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 10 characters"
                minLength={10}
                disabled={profileLoading}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Confirm New Password</label>
              <input 
                type="password" 
                className="form-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                disabled={profileLoading}
              />
            </div>

            <div style={{ ...styles.divider, margin: '24px 0 16px 0' }}></div>

            <div className="form-group">
              <label className="form-label">Current Password</label>
              <input 
                type="password" 
                className="form-input"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password to save changes"
                required
                disabled={profileLoading}
              />
            </div>

            <button type="submit" className="btn btn-primary" style={styles.submitBtn} disabled={profileLoading}>
              <span>{profileLoading ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </form>
        </div>
      </div>

      <InstallCard />
      <TwoStepCard />

      {/* 🎨 Theme Selection & Aesthetic Personalization Card */}
      <div style={styles.bulkImportCard} className="card">
        <h2 style={styles.cardTitle}>Appearance</h2>
        {/* Mode Selector */}
        <div style={styles.themeModeSelectorRow}>
          <span style={styles.settingLabel}>Light or dark</span>
          <div style={styles.toggleButtonGroup}>
            <button 
              type="button" 
              className={`btn ${theme === 'light' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTheme('light')}
              style={styles.toggleBtn}
            >
              <Sun size={16} />
              <span>Light</span>
            </button>
            <button 
              type="button" 
              className={`btn ${theme === 'dark' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTheme('dark')}
              style={styles.toggleBtn}
            >
              <Moon size={16} />
              <span>Dark</span>
            </button>
          </div>
        </div>

        <div style={styles.settingsDivider}></div>

        {/* Palette Selector Swatches Grid */}
        <span style={styles.settingLabel}>Cloth</span>
        <div style={styles.paletteGrid}>
          {availablePalettes.map((p) => {
            const isSelected = palette === p.id;
            return (
              <button
                type="button"
                key={p.id}
                style={{
                  ...styles.paletteCard,
                  borderColor: isSelected ? 'var(--accent-color)' : 'var(--rule)',
                  boxShadow: isSelected ? '0 0 0 1px var(--accent-color)' : 'none',
                }}
                onClick={() => setPalette(p.id)}
                className="palette-hover-btn"
                aria-pressed={isSelected}
              >
                <span style={{ ...styles.swatch, backgroundColor: p.primary }}>
                  <span style={{ ...styles.swatchPop, backgroundColor: p.secondary }} />
                </span>
                <span style={styles.paletteInfo}>
                  <span style={styles.paletteName}>{p.name}</span>
                  <span style={styles.paletteDesc}>{p.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 🚀 Bulk Catalog Ingestion Card (Req 1.3 Bulk Import) */}
      <div style={styles.bulkImportCard} className="card">
        <h2 style={styles.cardTitle}>Import books</h2>
        <div style={styles.bulkImportContent}>
          <div style={styles.bulkImportText}>
            <p style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '4px' }}>
              From a CSV or JSON file
            </p>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              Choose a file, match its columns, and pick the shelf the books go on.
            </p>
          </div>
          <button 
            type="button" 
            className="btn btn-primary"
            onClick={() => setIsImportModalOpen(true)}
            style={{ width: 'fit-content' }}
          >
            <FileSpreadsheet size={18} />
            <span>Import a file</span>
          </button>
        </div>
      </div>

      <div style={styles.bulkImportCard} className="card">
        <h2 style={styles.cardTitle}>Export books</h2>
        <div style={styles.bulkImportContent}>
          <p style={{ ...styles.bulkImportText, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
            Every book on your own shelves, with places and notes, as a spreadsheet file.
          </p>
          <a className="btn btn-secondary" href="/api/copies/export" download style={{ width: 'fit-content' }}>
            <Download size={18} aria-hidden="true" />
            <span>Export my books</span>
          </a>
        </div>
      </div>

      {/* The phone tray has no room for these, so this page carries them */}
      <div>
        {isAdmin && (
          <Link to="/admin" className="menu-row">
            <ShieldCheck size={22} aria-hidden="true" />
            <span>Admin</span>
            <ChevronRight size={20} aria-hidden="true" />
          </Link>
        )}
        <button
          type="button"
          className="menu-row menu-row-danger"
          onClick={async () => { await logout(); navigate('/login'); }}
        >
          <LogOut size={22} aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>

      {isImportModalOpen && <ImportBooks onClose={() => setIsImportModalOpen(false)} />}
    </div>
  );
}

const styles = {
  profileContainer: {
    paddingBottom: '40px',
    display: 'flex',
    flexDirection: 'column',
    gap: '32px',
    width: '100%',
  },
  themeModeSelectorRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '20px',
    flexWrap: 'wrap',
  },
  toggleButtonGroup: {
    display: 'flex',
    gap: '12px',
  },
  toggleBtn: {
    padding: '8px 16px',
    fontSize: '0.9rem',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  settingsDivider: {
    height: '1px',
    backgroundColor: 'var(--rule)',
    margin: '24px 0',
  },
  settingLabel: {
    display: 'block',
    fontSize: '0.9rem',
    fontWeight: 600,
    marginBottom: '12px',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-heading)',
  },
  paletteGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
    gap: '16px',
    width: '100%',
  },
  paletteCard: {
    border: '1px solid var(--rule)',
    borderRadius: 'var(--radius-md)',
    padding: '16px',
    display: 'flex',
    gap: '14px',
    alignItems: 'center',
    cursor: 'pointer',
    backgroundColor: 'var(--surface-raised)',
    color: 'inherit',
    textAlign: 'left',
  },
  swatch: {
    position: 'relative',
    flex: 'none',
    width: '34px',
    height: '46px',
    borderRadius: '2px 5px 5px 2px',
  },
  swatchPop: {
    position: 'absolute',
    right: '6px',
    bottom: 0,
    width: '8px',
    height: '16px',
  },
  paletteInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  paletteName: {
    fontWeight: 600,
    fontSize: '0.95rem',
    color: 'var(--text-primary)',
  },
  paletteDesc: {
    fontSize: '0.875rem',
    color: 'var(--text-secondary)',
    lineHeight: '1.3',
  },
  grid: {
    display: 'flex',
    gap: '24px',
    flexWrap: 'wrap',
    width: '100%',
  },
  card: {
    flex: 1,
    minWidth: '300px',
    padding: '22px 20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
    borderRadius: 'var(--radius-md)',
  },
  cardTitle: {
    fontSize: '1.25rem',
    fontWeight: 600,
  },
  avatarBlock: {
    display: 'flex',
    alignItems: 'center',
    gap: '20px',
    marginTop: '8px',
  },
  avatarPreview: {
    width: '96px',
    height: '96px',
    borderRadius: '50%',
    objectFit: 'cover',
  },
  avatarFallback: {
    width: '96px',
    height: '96px',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'var(--accent-color)',
    // Reads against the accent in both themes, where flat white does not
    color: 'var(--bg-secondary)',
    fontFamily: 'var(--font-stamp)',
    fontSize: '2rem',
    fontWeight: '700',
    boxShadow: 'var(--shadow-md)',
  },
  avatarMeta: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  roleBadge: {
    fontSize: '0.75rem',
    fontWeight: 600,
    color: 'var(--accent-color)',
    backgroundColor: 'var(--accent-light)',
    padding: '4px 8px',
    borderRadius: '4px',
    width: 'fit-content',
  },
  mimeInfo: {
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
    fontWeight: '600',
  },
  uploadBtn: {
    width: '100%',
  },
  messageBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '12px 16px',
    borderRadius: 'var(--radius-sm)',
    fontSize: '0.85rem',
    fontWeight: '600',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
  },
  divider: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    margin: '16px 0 12px 0',
    borderBottom: '1px solid var(--rule)',
    paddingBottom: '8px',
  },
  dividerText: {
    fontSize: '0.8rem',
    fontWeight: '700',
    color: 'var(--text-muted)',
  },
  submitBtn: {
    width: '100%',
    marginTop: '12px',
  },
  bulkImportCard: {
    width: '100%',
    padding: '22px 20px',
    borderRadius: 'var(--radius-md)',
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
  },
  bulkImportContent: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '20px',
  },
  bulkImportText: {
    flex: 1,
    minWidth: '260px',
  },
  modalBody: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
  },
  formSection: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
  },
  formSectionTitle: {
    fontSize: '0.95rem',
    fontWeight: 600,
    color: 'var(--text-primary)',
    marginBottom: '12px',
    borderBottom: '1px solid var(--rule)',
    paddingBottom: '6px',
  },
  checkboxRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    margin: '4px 0 12px 0',
  },
  subFormBlock: {
    backgroundColor: 'var(--bg-primary)',
    padding: '16px',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--rule)',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    marginTop: '4px',
    marginBottom: '8px',
  },
  warningAlert: {
    display: 'flex',
    gap: '10px',
    padding: '12px 16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'rgba(99, 102, 241, 0.08)',
    color: 'var(--accent-color)',
    border: '1px solid rgba(99, 102, 241, 0.15)',
    fontSize: '0.85rem',
    marginBottom: '16px',
  },
  dropZone: {
    border: '2px dashed var(--rule)',
    borderRadius: 'var(--radius-md)',
    padding: '40px 20px',
    textAlign: 'center',
    cursor: 'pointer',
    backgroundColor: 'var(--bg-primary)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'var(--transition-smooth)',
  },
  mappingGrid: {
    width: '100%',
    marginTop: '8px',
    marginBottom: '16px',
  },
  mappingSelectors: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
    gap: '16px',
    width: '100%',
  },
  mapFormGroup: {
    marginBottom: 0,
  },
  mapLabel: {
    fontSize: '0.8rem',
    fontWeight: '700',
    color: 'var(--text-secondary)',
    marginBottom: '6px',
  },
  progressBarWrapper: {
    width: '100%',
    marginBottom: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  progressBarHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressBarOuter: {
    width: '100%',
    height: '8px',
    backgroundColor: 'var(--bg-primary)',
    borderRadius: '4px',
    overflow: 'hidden',
    border: '1px solid var(--rule)',
  },
  progressBarInner: {
    height: '100%',
    backgroundColor: 'var(--accent-color)',
    borderRadius: '4px',
    transition: 'width 0.3s ease',
  },
  queueContainer: {
    width: '100%',
    maxHeight: '320px',
    overflowY: 'auto',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--rule)',
    backgroundColor: 'var(--bg-primary)',
    marginBottom: '20px',
  },
  queueTable: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
  },
  queueTh: {
    fontSize: '0.75rem',
    fontWeight: 600,
    color: 'var(--text-secondary)',
    backgroundColor: 'var(--bg-secondary)',
    padding: '12px 16px',
    borderBottom: '1px solid var(--rule)',
  },
  queueTr: {
    borderBottom: '1px solid var(--rule)',
  },
  queueTd: {
    padding: '10px 16px',
    fontSize: '0.8rem',
    color: 'var(--text-primary)',
    verticalAlign: 'middle',
  },
  statusTag: {
    display: 'inline-flex',
    alignItems: 'center',
    padding: '2px 8px',
    borderRadius: '10px',
    fontSize: '0.7rem',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(28, 20, 12, 0.55)',
    zIndex: 200,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '20px',
  },
  modalCard: {
    width: '100%',
    padding: '22px 20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
    boxShadow: 'var(--shadow-lg)',
    maxHeight: '90vh',
    overflowY: 'auto',
    borderRadius: 'var(--radius-lg)',
  },
  modalHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: '1.25rem',
    fontWeight: 600,
  },
  closeModalBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
  },
  modalActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '12px',
    marginTop: '12px',
  },
};
