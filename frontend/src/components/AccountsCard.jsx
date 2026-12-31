import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Eye, Key, ShieldCheck, Smartphone, Trash2, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import Ask from './Ask';
import DeleteAccount from './DeleteAccount';
import LinkBox from './LinkBox';
import Modal from './Modal';
import { api } from '../utils/api';

const count = (n, one, many = `${one}s`) => `${Number(n).toLocaleString()} ${Number(n) === 1 ? one : many}`;
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

const aboutUser = (u) => [
  u.is_disabled ? 'Cannot sign in' : null,
  u.role === 'admin' ? 'Admin' : null,
  u.totp_enabled ? 'Two-step on' : null,
  count(u.bookshelf_count, 'shelf', 'shelves'),
  count(u.book_count, 'book'),
].filter(Boolean).join(', ');

/** Everyone with an account, everyone invited, and what an admin can do about either. */
export default function AccountsCard({ me, onViewAs, say }) {
  const [users, setUsers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [managing, setManaging] = useState(null);
  const [asking, setAsking] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [link, setLink] = useState(null);

  const load = useCallback(async () => {
    try {
      const [people, waiting] = await Promise.all([api('/api/settings/users'), api('/api/invites')]);
      setUsers(Array.isArray(people) ? people : []);
      setInvites(Array.isArray(waiting) ? waiting : []);
    } catch (err) {
      say({ type: 'error', text: err.message });
    }
  }, [say]);
  useEffect(() => { load(); }, [load]);

  /** Do one thing, say what happened, and show the result. */
  const run = async (url, method, body, done) => {
    setManaging(null);
    try {
      const data = await api(url, { method, body });
      if (done) say({ type: 'success', text: done });
      load();
      return data;
    } catch (err) {
      say({ type: 'error', text: err.message });
      return null;
    }
  };

  const setDisabled = (u, off) =>
    run(`/api/settings/users/${u.id}/disable`, 'PUT', { is_disabled: off }, off ? `${u.email} can no longer sign in.` : `${u.email} can sign in again.`);

  const askRole = (u) => {
    const promote = u.role !== 'admin';
    setManaging(null);
    setAsking({
      title: promote ? 'Make them an admin?' : 'Remove admin access?',
      text: promote
        ? `${u.email} will be able to see everyone's accounts, use BookBinder as them, and delete or restore everything.`
        : `${u.email} will keep their books but lose this page.`,
      label: promote ? 'Make admin' : 'Remove admin',
      onYes: () => run(`/api/settings/users/${u.id}/role`, 'PUT', { role: promote ? 'admin' : 'user' },
        promote ? `${u.email} is now an admin.` : `${u.email} is no longer an admin.`),
    });
  };

  const resetLink = async (u) => {
    const data = await run(`/api/settings/users/${u.id}/reset-link`, 'POST', {});
    if (data) {
      setLink({
        title: 'Password reset link',
        label: `Send this to ${u.email}`,
        hint: 'It works once, for the next 24 hours. Until they use it, their old password still works.',
        shareText: 'Choose a new BookBinder password',
        link: `${window.location.origin}/reset#${data.token}`,
      });
    }
  };

  const invite = async () => {
    const data = await run('/api/invites', 'POST', {});
    if (data) {
      setLink({
        title: 'Invite someone',
        label: 'Send them this link',
        hint: `It makes one account, even while sign-up is closed, and works until ${day(data.expires_at)}.`,
        shareText: 'Join me on BookBinder',
        link: `${window.location.origin}/invite#${data.token}`,
      });
    }
  };

  return (
    <section className="card admin-card">
      <div className="section-head">
        <h2>Accounts</h2>
        <button type="button" className="btn btn-primary" onClick={invite}>
          <UserPlus size={20} aria-hidden="true" />
          <span>Invite someone</span>
        </button>
      </div>

      <div>
        {users.map((u) => (
          <div key={u.id} className="book-row">
            {u.avatar_url ? <img src={u.avatar_url} alt="" className="avatar" /> : <span className="avatar" aria-hidden="true">{u.email.slice(0, 2).toUpperCase()}</span>}
            <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              {u.email}{u.id === me.id && ' (you)'}
              <span className="text-muted" style={{ display: 'block' }}>{aboutUser(u)}</span>
            </span>
            {u.id !== me.id && (
              <button type="button" className="btn btn-secondary" onClick={() => setManaging(u)} aria-label={`Manage ${u.email}`}>Manage</button>
            )}
          </div>
        ))}
      </div>

      {invites.length > 0 && (
        <div>
          <h3>Links not used yet</h3>
          {invites.map((i) => (
            <div key={i.id} className="book-row">
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {i.shelf_name ? `To share ${i.shelf_name}` : 'To make an account'}
                <span className="text-muted" style={{ display: 'block' }}>
                  From {i.invited_by === me.email ? 'you' : i.invited_by}, until {day(i.expires_at)}
                </span>
              </span>
              <button type="button" className="btn btn-ghost btn-ghost-danger" onClick={() => run(`/api/invites/${i.id}`, 'DELETE', undefined, 'Link cancelled.')}>Cancel link</button>
            </div>
          ))}
        </div>
      )}

      {managing && (
        <Modal onClose={() => setManaging(null)} title={managing.email} width="460px">
          <MenuRow icon={<Eye />} label="Use BookBinder as them" hint="See exactly what they see. The activity log records it." onClick={() => onViewAs(managing)} disabled={managing.is_disabled} />
          <MenuRow icon={<Key />} label="Make a password reset link" onClick={() => resetLink(managing)} disabled={managing.is_disabled} />
          {managing.totp_enabled && (
            <MenuRow
              icon={<Smartphone />}
              label="Turn off two-step sign-in"
              hint="For when they have lost their phone."
              onClick={() => run(`/api/settings/users/${managing.id}/two-step/off`, 'POST', undefined, `${managing.email} can sign in with just their password.`)}
            />
          )}
          <MenuRow icon={<ShieldCheck />} label={managing.role === 'admin' ? 'Remove admin' : 'Make admin'} onClick={() => askRole(managing)} />
          <MenuRow
            icon={managing.is_disabled ? <UserCheck /> : <UserMinus />}
            label={managing.is_disabled ? 'Let them sign in again' : 'Stop them signing in'}
            hint={managing.is_disabled ? undefined : 'Nothing is deleted.'}
            onClick={() => setDisabled(managing, !managing.is_disabled)}
          />
          <MenuRow icon={<Trash2 />} label="Delete account" danger onClick={() => { setDeleting(managing); setManaging(null); }} />
        </Modal>
      )}
      {asking && <Ask {...asking} onClose={() => setAsking(null)} />}
      {link && <Modal onClose={() => setLink(null)} title={link.title}><LinkBox {...link} /></Modal>}
      {deleting && (
        <DeleteAccount
          user={deleting}
          onDisable={() => { setDisabled(deleting, true); setDeleting(null); }}
          onDelete={() => { run(`/api/settings/users/${deleting.id}`, 'DELETE', undefined, `Deleted ${deleting.email}.`); setDeleting(null); }}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  );
}

function MenuRow({ icon, label, hint, danger, ...props }) {
  return (
    <button type="button" className={`menu-row${danger ? ' menu-row-danger' : ''}`} {...props}>
      {React.cloneElement(icon, { size: 22, 'aria-hidden': true })}
      <span>
        {label}
        {hint && <small className="text-muted" style={{ display: 'block', fontWeight: 400 }}>{hint}</small>}
      </span>
      <ChevronRight size={20} aria-hidden="true" />
    </button>
  );
}
