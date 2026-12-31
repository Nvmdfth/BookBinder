import React from 'react';
import { BookCheck, FolderInput, MapPin, Trash2 } from 'lucide-react';

/** What can be done to the books ticked on a shelf. Sits where the thumb is. */
export default function SelectBar({ count, total, allRead, canMove, busy, onAll, onNone, onPlace, onRead, onMove, onRemove, onDone }) {
  const none = count === 0;
  const actions = [
    ['Set place', <MapPin key="i" size={20} aria-hidden="true" />, onPlace],
    [allRead ? 'Mark unread' : 'Mark read', <BookCheck key="i" size={20} aria-hidden="true" />, onRead],
    ...(canMove ? [['Move', <FolderInput key="i" size={20} aria-hidden="true" />, onMove]] : []),
    ['Remove', <Trash2 key="i" size={20} aria-hidden="true" />, onRemove],
  ];

  return (
    <div className="select-bar" role="region" aria-label="Selected books">
      <div className="select-bar-head">
        <strong aria-live="polite">{none ? 'Choose books' : `${count.toLocaleString()} selected`}</strong>
        <button type="button" className="text-btn" onClick={count >= total && !none ? onNone : onAll} disabled={busy || total === 0}>
          {count >= total && !none ? 'Clear' : `Select all ${total.toLocaleString()}`}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onDone} disabled={busy}>Done</button>
      </div>
      <div className="select-bar-actions">
        {actions.map(([label, icon, run]) => (
          <button key={label} type="button" onClick={run} disabled={none || busy}>
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
