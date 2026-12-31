import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthProvider';
import AccountsCard from '../components/AccountsCard';
import Toast from '../components/Toast';
import PageHeader from '../components/PageHeader';
import BackupCard from '../components/BackupCard';
import {
  ShieldAlert, Settings, Lock, Unlock, Trash2, Users,
  BookOpen, AlertCircle, CheckCircle, Database, Key,
  X, Copy, UserCheck, UserMinus, ShieldCheck, Library, LogIn
} from 'lucide-react';

/**
 * An instance-wide switch, presented as a physical toggle rather than a glyph
 * that changes shape. The lock in the knob says which way is "open" without
 * having to read the label — this row governs who can get an account at all.
 */
function SettingSwitch({ name, desc, on, status, onToggle }) {
  return (
    <div style={styles.toggleRow}>
      <div style={{ flex: 1, minWidth: '200px' }}>
        <h4 style={styles.toggleName}>{name}</h4>
        <p style={styles.toggleDesc}>{desc}</p>
        {status && (
          <div
            className="typed"
            style={{
              ...styles.toggleStatus,
              color: on ? 'var(--success-color)' : 'var(--text-muted)',
            }}
          >
            Status · {status}
          </div>
        )}
      </div>

      <button
        className={`switch${on ? ' switch-on' : ''}`}
        role="switch"
        aria-checked={on}
        aria-label={name}
        onClick={onToggle}
      >
        <span className="switch-knob">
          {on ? <Unlock size={16} /> : <Lock size={16} />}
        </span>
      </button>
    </div>
  );
}

export default function AdminConsole() {
  const navigate = useNavigate();
  const { user: currentUser, isAdmin, impersonateUser } = useAuth();

  const handleImpersonateUser = async (targetUser) => {
    try {
      await impersonateUser(targetUser.id);
      navigate('/dashboard');
    } catch (err) {
      alert(err.message);
    }
  };
  
  // Settings values
  const [settings, setSettings] = useState({
    allow_open_registration: 'false',
    enable_google_books: 'true',
    enable_open_library: 'true',
  });

  const [orphanData, setOrphanData] = useState({ count: 0, orphans: [] });
  
  const [loading, setLoading] = useState(true);
  const [cleanLoading, setCleanLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const [message, setMessage] = useState(null);

  const fetchAdminData = async () => {
    try {
      // 1. Fetch settings
      const settingsRes = await fetch('/api/settings');
      if (!settingsRes.ok) throw new Error('Failed to resolve settings.');
      const settingsData = await settingsRes.json();
      setSettings(settingsData);

      // 2. Fetch orphans list (Req 2.39 / 4.2.1 Secure Preview)
      const orphansRes = await fetch('/api/settings/orphans');
      if (orphansRes.ok) {
        const orphansData = await orphansRes.json();
        setOrphanData(orphansData);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      fetchAdminData();
    }
  }, [isAdmin]);

  const handleToggleSetting = async (key, currentValue) => {
    const newValue = currentValue === 'true' ? 'false' : 'true';
    
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: newValue }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save system parameters.');

      setSettings(data.settings);
      setSuccessMsg(`System switch "${key}" updated successfully.`);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err) {
      alert(err.message);
    }
  };

  const handlePruneOrphans = async () => {
    if (!confirm(`⚠️ DANGER: Are you sure you want to bulk prune all ${orphanData.count} orphaned book catalog records? This will clear caching indexes that are not physically mapped on user shelves.`)) return;

    setCleanLoading(true);
    try {
      const res = await fetch('/api/settings/orphans/prune', {
        method: 'POST',
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Database cleanup execution failed.');

      setOrphanData({ count: 0, orphans: [] });
      setSuccessMsg(`🧹 DB Cleanup Success: Pruned ${data.prunedCount} orphaned global books cache records.`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err) {
      alert(err.message);
    } finally {
      setCleanLoading(false);
    }
  };

  const handleImageError = (e) => {
    e.target.style.display = 'none';
    e.target.nextSibling.style.display = 'flex';
  };

  if (!isAdmin) {
    return (
      <div style={styles.errorContainer} className="card error-shake">
        <ShieldAlert size={44} style={{ color: 'var(--danger-text)' }} />
        <h2>Privilege Access Violation</h2>
        <p>Forbidden. This console settings area requires administrative credentials access parameters.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="skeleton" style={{ height: '300px', width: '100%', borderRadius: 'var(--radius-md)' }}></div>
    );
  }

  return (
    <div style={styles.consoleContainer}>
      <PageHeader
        title="Admin"
        subtitle="Accounts, lookups, stored book records and backups"
        onBack={() => navigate('/profile')}
        backLabel="Back to your account"
      />

      {successMsg && (
        <div style={styles.successBanner}>
          <CheckCircle size={18} />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div style={styles.errorBanner} className="error-shake">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div style={styles.grid}>
        {/* Toggles Panel */}
        <div style={styles.card} className="card">
          <h2 style={styles.cardTitle}>
            <Settings size={20} style={{ color: 'var(--accent-color)' }} />
            <span>Settings</span>
          </h2>
          
          <div style={styles.togglesList}>
            {/* Open registration toggle switch (Req 4.4.3) */}
            <SettingSwitch
              name="Open Account Registration"
              desc={
                <>
                  When closed, <span className="typed">/api/auth/register</span> returns 403 and the
                  sign-up form is replaced with a contact notice.
                </>
              }
              on={settings.allow_open_registration === 'true'}
              status={
                settings.allow_open_registration === 'true'
                  ? 'Open — anyone may register'
                  : 'Closed — invitation only'
              }
              onToggle={() =>
                handleToggleSetting('allow_open_registration', settings.allow_open_registration)
              }
            />

            <SettingSwitch
              name="Enable Google Books API"
              desc="Query Google Books for ISBN lookups on barcode ingestion."
              on={settings.enable_google_books === 'true'}
              onToggle={() => handleToggleSetting('enable_google_books', settings.enable_google_books)}
            />

            <SettingSwitch
              name="Enable OpenLibrary API"
              desc="Query OpenLibrary database for fallback ISBN barcode lookups."
              on={settings.enable_open_library === 'true'}
              onToggle={() => handleToggleSetting('enable_open_library', settings.enable_open_library)}
            />
          </div>
        </div>

        {/* Global Catalog Orphan Index Pruner */}
        <div style={styles.card} className="card">
          <h2 style={styles.cardTitle}>
            <Database size={20} style={{ color: 'var(--success-color)' }} />
            <span>Stored book records</span>
          </h2>

          <div style={styles.cleaningConsole}>
            <div style={styles.orphanCountRow}>
              {/*
                Zero orphans is the healthy state, and the panel directly below
                says so in green. Painting the count red regardless put an
                alarm and an all-clear side by side reporting the same fact.
              */}
              <span
                style={{
                  ...styles.orphanCountVal,
                  color: orphanData.count > 0 ? 'var(--danger-color)' : 'var(--text-muted)',
                }}
              >
                {orphanData.count}
              </span>
              <div>
                <h4 style={styles.orphanCountTitle}>Unused records</h4>
                <p style={styles.orphanCountDesc}>Books looked up before that are on nobody's shelf now.</p>
              </div>
            </div>

            {orphanData.count > 0 && (
              <>
                <div style={styles.previewContainer}>
                  <h4 style={styles.previewTitle}>Orphan Previews</h4>
                  <div style={styles.previewList}>
                    {orphanData.orphans.map((o) => (
                      <div key={o.id} style={styles.previewRow}>
                        <div style={styles.previewCover}>
                          {o.cover_image_url ? (
                            <img src={o.cover_image_url} alt="" style={styles.previewCoverImg} onError={handleImageError} />
                          ) : null}
                          <div style={styles.previewCoverFallback}><BookOpen size={12} /></div>
                        </div>
                        <div style={styles.previewInfo}>
                          <span style={styles.previewBookTitle}>{o.title}</span>
                          <span style={styles.previewBookAuthor}>{o.author}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button 
                  className="btn btn-danger" 
                  onClick={handlePruneOrphans} 
                  disabled={cleanLoading}
                  style={styles.pruneBtn}
                >
                  <Trash2 size={18} />
                  <span>{cleanLoading ? 'Pruning cache...' : 'Bulk Prune Orphaned Records'}</span>
                </button>
              </>
            )}

            {orphanData.count === 0 && (
              <div style={styles.emptyOrphansCard}>
                <CheckCircle size={24} style={{ color: 'var(--success-color)' }} />
                <span>Global catalog index is 100% clean. No orphaned records found.</span>
              </div>
            )}
          </div>
        </div>

        <BackupCard />

        <AccountsCard me={currentUser} onViewAs={handleImpersonateUser} say={setMessage} />
      </div>

      <Toast message={message} onDismiss={(shown) => setMessage((now) => (now === shown ? null : now))} />
    </div>
  );
}

const styles = {
  consoleContainer: {
    paddingBottom: '40px',
    display: 'flex',
    flexDirection: 'column',
    gap: '32px',
    width: '100%',
  },
  successBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '12px 16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'color-mix(in srgb, var(--success-color) 11%, transparent)',
    color: 'var(--success-color)',
    fontSize: '0.85rem',
    fontWeight: '600',
  },
  errorBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '12px 16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'color-mix(in srgb, var(--danger-color) 11%, transparent)',
    color: 'var(--danger-text)',
    fontSize: '0.85rem',
    fontWeight: '600',
  },
  grid: {
    display: 'flex',
    gap: '24px',
    flexWrap: 'wrap',
    width: '100%',
  },
  card: {
    flex: 1,
    flexBasis: '300px',
    minWidth: 0,
    padding: '22px 20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
    borderRadius: 'var(--radius-md)',
  },
  cardTitle: {
    fontSize: '1.25rem',
    fontWeight: '750',
    borderBottom: '1px solid var(--rule)',
    paddingBottom: '12px',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  togglesList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    marginTop: '8px',
  },
  toggleRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '12px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-primary)',
    border: '1px solid var(--rule)',
    gap: '16px',
    flexWrap: 'wrap',
  },
  toggleStatus: {
    marginTop: '10px',
    fontSize: '0.66rem',
  },
  toggleName: {
    fontSize: '0.95rem',
    fontWeight: '700',
    color: 'var(--text-primary)',
  },
  toggleDesc: {
    fontSize: '0.8rem',
    color: 'var(--text-muted)',
    lineHeight: '1.4',
    marginTop: '2px',
  },
  cleaningConsole: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    marginTop: '8px',
  },
  orphanCountRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
    padding: '16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-primary)',
    border: '1px solid var(--rule)',
  },
  orphanCountVal: {
    fontSize: '2.5rem',
    fontWeight: '800',
    // Colour is applied at the call site — it depends on the count.
    lineHeight: '1',
  },
  orphanCountTitle: {
    fontSize: '0.95rem',
    fontWeight: '700',
  },
  orphanCountDesc: {
    fontSize: '0.8rem',
    color: 'var(--text-muted)',
    lineHeight: '1.4',
    marginTop: '2px',
  },
  previewContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  previewTitle: {
    fontSize: '0.85rem',
    fontWeight: '700',
    color: 'var(--text-secondary)',
  },
  previewList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    maxHeight: '140px',
    overflowY: 'auto',
    border: '1px solid var(--rule)',
    borderRadius: 'var(--radius-sm)',
    padding: '8px',
    backgroundColor: 'var(--bg-primary)',
  },
  previewRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '6px',
    borderBottom: '1px solid var(--rule)',
  },
  previewCover: {
    width: '32px',
    aspectRatio: '0.7',
    backgroundColor: 'rgba(0,0,0,0.05)',
    position: 'relative',
    overflow: 'hidden',
    borderRadius: '2px',
  },
  previewCoverImg: {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  },
  previewCoverFallback: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text-muted)',
  },
  previewInfo: {
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  previewBookTitle: {
    fontSize: '0.85rem',
    fontWeight: '700',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: 'var(--text-primary)',
  },
  previewBookAuthor: {
    fontSize: '0.75rem',
    color: 'var(--text-secondary)',
  },
  pruneBtn: {
    width: '100%',
  },
  emptyOrphansCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '16px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'color-mix(in srgb, var(--success-color) 7%, transparent)',
    border: '1px solid color-mix(in srgb, var(--success-color) 11%, transparent)',
    color: 'var(--success-color)',
    fontSize: '0.85rem',
    fontWeight: '600',
  },
  tableWrapper: {
    width: '100%',
    overflowX: 'auto',
    border: '1px solid var(--rule)',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--bg-primary)',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
  },
  th: {
    padding: '14px 16px',
    borderBottom: '1px solid var(--rule)',
    fontSize: '0.8rem',
    fontWeight: '800',
    color: 'var(--text-muted)',
  },
  tr: {
    borderBottom: '1px solid var(--rule)',
    transition: 'var(--transition-smooth)',
  },
  td: {
    padding: '14px 16px',
    fontSize: '0.9rem',
    color: 'var(--text-primary)',
    verticalAlign: 'middle',
  },
  tableUserEmail: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  tableAvatarImg: {
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    objectFit: 'cover',
  },
  tableAvatarFallback: {
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    backgroundColor: 'var(--accent-light)',
    color: 'var(--accent-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '0.7rem',
    fontWeight: '750',
  },
  userTableEmailBlock: {
    display: 'flex',
    flexDirection: 'column',
  },
  tableEmailText: {
    fontWeight: '600',
  },
  selfLabel: {
    fontSize: '0.7rem',
    color: 'var(--accent-color)',
    fontWeight: '700',
  },
  shieldedLabel: {
    fontSize: '0.75rem',
    fontWeight: '700',
    color: 'var(--text-muted)',
    backgroundColor: 'var(--bg-primary)',
    padding: '4px 12px',
    borderRadius: '4px',
    border: '1px solid var(--rule)',
  },
  roleBlock: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  roleBadge: {
    fontSize: '0.7rem',
    fontWeight: '850',
    padding: '2px 8px',
    borderRadius: '4px',
  },
  roleToggleBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    minHeight: '44px',
    padding: '0 14px',
    borderRadius: '999px',
    border: '1px solid var(--rule)',
    background: 'transparent',
    color: 'var(--text-secondary)',
    fontSize: '0.875rem',
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    transition: 'var(--transition-smooth)',
  },
  inlineActionBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    minWidth: '44px',
    minHeight: '44px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '4px',
    transition: 'var(--transition-smooth)',
  },
  statsCol: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  statsPill: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '0.75rem',
    fontWeight: '700',
    color: 'var(--accent-color)',
    backgroundColor: 'var(--accent-light)',
    padding: '2px 8px',
    borderRadius: '4px',
    width: 'fit-content',
  },
  statusBadge: {
    fontSize: '0.7rem',
    fontWeight: '800',
    padding: '4px 8px',
    borderRadius: '4px',
    width: 'fit-content',
    display: 'inline-block',
  },
  badgeActive: {
    backgroundColor: 'color-mix(in srgb, var(--success-color) 11%, transparent)',
    color: 'var(--success-color)',
  },
  badgeDisabled: {
    backgroundColor: 'color-mix(in srgb, var(--danger-color) 11%, transparent)',
    color: 'var(--danger-text)',
  },
  actionsCell: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
  },
  actionIconBtn: {
    background: 'none',
    cursor: 'pointer',
    padding: '6px',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    backgroundColor: 'var(--bg-secondary)',
    border: '1px solid var(--rule)',
    transition: 'var(--transition-smooth)',
  },
  errorContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '40px',
    textAlign: 'center',
    gap: '16px',
    maxWidth: '500px',
    margin: '40px auto',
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
    maxWidth: '500px',
    padding: '30px',
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
    boxShadow: 'var(--shadow-lg)',
  },
  modalHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: '1.25rem',
    fontWeight: '750',
  },
  closeModalBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
  },
  modalForm: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  warningSummaryRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 12px',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'rgba(99, 102, 241, 0.08)',
    fontSize: '0.85rem',
    border: '1px solid var(--rule)',
  },
  pwdInputRow: {
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
  },
  genBtn: {
    height: '45px',
    fontSize: '0.85rem',
    padding: '0 12px',
  },
  copiedBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '0.8rem',
    color: 'var(--success-color)',
    fontWeight: '700',
    marginTop: '2px',
  },
  modalActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '12px',
    marginTop: '12px',
  },
};
