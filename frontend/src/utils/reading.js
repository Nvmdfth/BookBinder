/** Changing a copy's reading details and loans. */
import { api } from './api';
import { isOverdue, showDay, today } from './day';

export const statusOf = (b) => (b.is_read ? 'read' : b.reading_status || 'none');

/** One change to a copy's reading details. Answers with all of them as saved. */
export const saveReading = (mappingId, change) =>
  api(`/api/copies/${mappingId}/reading`, { method: 'PUT', body: { today: today(), ...change } });

/** When it is due back, in words. */
export function dueNote(loan) {
  if (!loan.due_on) return `Since ${showDay(loan.lent_on)}`;
  return isOverdue(loan.due_on) ? `Overdue since ${showDay(loan.due_on)}` : `Due back ${showDay(loan.due_on)}`;
}

/** End a loan. A null day puts it back as it was. */
export const giveBack = (loanId, returnedOn = today()) =>
  api(`/api/loans/${loanId}`, { method: 'PUT', body: { returnedOn } });

/** How a book looks once its loan has ended. */
export const NOT_LENT = { is_lent: false, loan_id: null, borrower: null, lent_on: null, due_on: null };
