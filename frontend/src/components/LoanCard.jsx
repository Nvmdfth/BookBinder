import React, { useState } from 'react';
import { HandHelping } from 'lucide-react';
import Modal from './Modal';
import { api } from '../utils/api';
import { isOverdue, today } from '../utils/day';
import { dueNote, giveBack } from '../utils/reading';

/** Who has this book, or a button to lend it. */
export default function LoanCard({ book, canEdit, onSaved, onBack }) {
  const [form, setForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!canEdit) return book.is_lent ? <span className="stamp" style={{ alignSelf: 'flex-start' }}>Lent out</span> : null;

  const back = async () => {
    setBusy(true);
    setError(null);
    try {
      await giveBack(book.loan_id);
      onBack();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {book.is_lent ? (
        <div className="card loan">
          <HandHelping size={24} aria-hidden="true" />
          <div>
            <h3>{book.borrower} has this</h3>
            <p className={isOverdue(book.due_on) ? 'overdue' : 'text-muted'}>{dueNote(book)}</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={back} disabled={busy}>It&apos;s back</button>
          <button type="button" className="text-btn" onClick={() => setForm(true)} disabled={busy}>Change</button>
        </div>
      ) : (
        <button type="button" className="btn btn-secondary" onClick={() => setForm(true)}>
          <HandHelping size={20} aria-hidden="true" />
          <span>Lend to someone</span>
        </button>
      )}
      {error && <p role="alert" style={{ color: 'var(--danger-text)' }}>{error}</p>}
      {form && <LendForm book={book} onClose={() => setForm(false)} onSaved={onSaved} />}
    </>
  );
}

function LendForm({ book, onClose, onSaved }) {
  const [borrower, setBorrower] = useState(book.borrower || '');
  const [lentOn, setLentOn] = useState(book.lent_on || today());
  const [dueOn, setDueOn] = useState(book.due_on || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const loan = book.is_lent
        ? await api(`/api/loans/${book.loan_id}`, { method: 'PUT', body: { borrower, dueOn: dueOn || null } })
        : await api('/api/loans', { method: 'POST', body: { mappingId: book.mapping_id, borrower, lentOn, dueOn: dueOn || null } });
      onSaved({ is_lent: true, loan_id: loan.loan_id, borrower: loan.borrower, lent_on: loan.lent_on, due_on: loan.due_on });
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} title={book.is_lent ? 'Change this loan' : 'Lend this book'} width="440px" busy={busy}>
      <form onSubmit={save}>
        <div className="form-group">
          <label className="form-label" htmlFor="loan-borrower">Who has it?</label>
          <input id="loan-borrower" className="form-input" value={borrower} onChange={(e) => setBorrower(e.target.value)} maxLength={255} autoComplete="off" required disabled={busy} />
        </div>
        <div className="reading-days" style={{ marginBottom: 20 }}>
          {!book.is_lent && (
            <div style={{ flex: '1 1 140px' }}>
              <label className="form-label" htmlFor="loan-lent">Lent on</label>
              <input id="loan-lent" type="date" className="form-input" value={lentOn} max={today()} onChange={(e) => setLentOn(e.target.value)} required disabled={busy} />
            </div>
          )}
          <div style={{ flex: '1 1 140px' }}>
            <label className="form-label" htmlFor="loan-due">Due back <span className="form-optional">(optional)</span></label>
            <input id="loan-due" type="date" className="form-input" value={dueOn} min={lentOn} onChange={(e) => setDueOn(e.target.value)} disabled={busy} />
          </div>
        </div>
        {error && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: 14 }}>{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !borrower.trim()}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
