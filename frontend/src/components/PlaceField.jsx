import React from 'react';

/** Most suggestions shown at once: enough for a room, few enough to scan. */
const MAX_PICKS = 6;

/**
 * Where a book physically stands. Places already in use are offered as one-tap
 * picks, narrowed by what has been typed, so the same shelf is not recorded
 * under three spellings.
 */
export default function PlaceField({ id, label = 'Where it lives', value, onChange, places = [], hint, disabled }) {
  const typed = value.trim().toLowerCase();
  const exact = places.some((p) => p.toLowerCase() === typed);
  const picks = (typed && !exact ? places.filter((p) => p.toLowerCase().includes(typed)) : places).slice(0, MAX_PICKS);

  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        className="form-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Oak case, row 2"
        maxLength={200}
        autoComplete="off"
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
      />
      {hint && <p id={`${id}-hint`} className="form-hint">{hint}</p>}
      {picks.length > 0 && (
        <div className="chip-row chip-wrap">
          {picks.map((p) => (
            <button
              key={p}
              type="button"
              className={`chip${value.trim() === p ? ' chip-active' : ''}`}
              aria-pressed={value.trim() === p}
              onClick={() => onChange(value.trim() === p ? '' : p)}
              disabled={disabled}
            >
              {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
