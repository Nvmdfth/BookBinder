import React from 'react';
import Modal from './Modal';

/** A yes-or-no question before something that matters. The safe answer comes first. */
export default function Ask({ title, text, label, keep = 'Cancel', danger = false, onYes, onClose }) {
  return (
    <Modal onClose={onClose} title={title} width="440px">
      <p style={{ marginBottom: 20 }}>{text}</p>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>{keep}</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => { onClose(); onYes(); }}>
          {label}
        </button>
      </div>
    </Modal>
  );
}
