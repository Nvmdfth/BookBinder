import React, { useState } from 'react';
import Spine from './Spine';

/**
 * Books standing on a shelf. Tapping one pulls it out and names it below;
 * a second tap, or the button, opens it. Spine lettering is small by nature,
 * so the caption is what makes the shelf readable. `more` stands at the far end
 * of a shelf too long to draw at once.
 */
export default function ShelfRail({ books, onOpen, more = null }) {
  const [selectedId, setSelectedId] = useState(null);
  const current = books.find((b) => b.mapping_id === selectedId) || books[0];
  if (!current) return null;

  const details = [
    current.page_count ? `${Number(current.page_count).toLocaleString()} pages` : null,
    current.physical_location,
    current.is_read ? 'Read' : 'Unread',
  ].filter(Boolean);

  return (
    <div className="rail">
      <div className="rail-books">
        {books.map((b) => (
          <Spine
            key={b.mapping_id}
            book={b}
            selected={b === current}
            onClick={() => (b === current ? onOpen(b) : setSelectedId(b.mapping_id))}
          />
        ))}
        {more}
      </div>
      <div className="shelf-board" />
      <div className="rail-caption">
        <div className="rail-caption-text" aria-live="polite">
          <strong>{current.title}</strong>
          <span>{current.author || 'Unknown author'}</span>
          <span>{details.join(', ')}</span>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onOpen(current)}>Open</button>
      </div>
    </div>
  );
}
