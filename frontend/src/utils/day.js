/** Calendar days as YYYY-MM-DD, in the reader's own time zone. */
export function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

/** "5 Jan", with the year when it is not this one. */
export function showDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', ...(y !== new Date().getFullYear() && { year: 'numeric' }),
  });
}

export const isOverdue = (due) => Boolean(due) && due < today();
