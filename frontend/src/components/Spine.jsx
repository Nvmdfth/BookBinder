import React from 'react';
import { bindingFor, seedOf, spineSize } from '../utils/binding';

/** One book seen from the side, tooled in its own foil. */
export default function Spine({ book, onClick, selected = false }) {
  const binding = bindingFor(seedOf(book));
  const { width, height } = spineSize(book);
  const title = book.title || 'Untitled';
  // Fit the title between the head and tail bands, then let CSS clip the rest
  const fontSize = Math.max(10, Math.min(17, width * 0.46, (height - 78) / (title.length * 0.5)));

  return (
    <button
      type="button"
      className={`spine-book${selected ? ' spine-book-up' : ''}`}
      style={{ width, height, background: binding.cloth, color: binding.foil, '--spine-accent': binding.accent }}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={`${title}${book.author ? ` by ${book.author}` : ''}`}
    >
      <span className="spine-title" style={{ fontFamily: binding.lettering, fontSize }}>{title}</span>
      <svg className="spine-mark" viewBox="0 0 24 24" aria-hidden="true">
        {binding.hash % 3 === 0 && <path d="M1 12a11 11 0 1 0 22 0a11 11 0 1 0-22 0M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0" />}
        {binding.hash % 3 === 1 && <path d="M1 12L12 1L23 12L12 23ZM5 12L12 5L19 12L12 19ZM9 12L12 9L15 12L12 15Z" />}
        {binding.hash % 3 === 2 && <path d="M12 12a5.5 5.5 0 1 1 0-11a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 11 0a5.5 5.5 0 1 1-11 0a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11a5.5 5.5 0 1 1-11 0a5.5 5.5 0 1 1 11 0" />}
      </svg>
    </button>
  );
}

/** A shelf in miniature: colour and thickness only, no lettering. */
export function MiniShelf({ books = [], highlightId = null }) {
  return (
    <span className="mini-shelf" aria-hidden="true">
      {books.slice(0, 60).map((b) => {
        const { cloth, foil, accent } = bindingFor(seedOf(b));
        const { width, height } = spineSize(b);
        const dim = highlightId !== null && b.mapping_id !== highlightId;
        return (
          <span
            key={b.mapping_id}
            className={`mini-spine${dim ? ' mini-spine-dim' : ''}`}
            style={{ width: Math.round(width * 0.32), height: Math.round(height * 0.32), background: cloth, color: foil, '--spine-accent': accent }}
          />
        );
      })}
      <span className="mini-gap" />
    </span>
  );
}
