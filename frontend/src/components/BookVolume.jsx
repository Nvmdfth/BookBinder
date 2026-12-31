import React, { useState } from 'react';
import { bindingFor } from '../utils/binding';
import { coverArt } from '../utils/coverArt';

/**
 * A book's front cover.
 *
 * Most volumes in a home library have no cover art on file, so one is drawn:
 * a cloth, a line pattern and a typeset title, all fixed by the book's seed. A
 * real cover image drops into the identical 2:3 frame when one exists.
 *
 * Sizes are driven entirely by the frame — callers set the width, and the type
 * is in container units so it scales with it.
 */

/*
 * Title size as a percentage of cover width: the largest at which the wrapped
 * title stays clear of the pattern. Widths are estimated at 0.58em a letter,
 * the widest of the four faces, because measuring would cost a layout per book.
 */
const TITLE_WIDTH = 83;
const TITLE_HEIGHT = 48;

function titleSize(title) {
  const words = String(title || '').split(/(?<=-)|\s+/).filter(Boolean);
  for (let size = 23; size > 7; size -= 1) {
    const perLine = Math.floor(TITLE_WIDTH / (size * 0.58));
    let lines = 1;
    let used = 0;
    for (const word of words) {
      if (used && used + 1 + word.length > perLine) {
        lines += 1;
        used = 0;
      }
      used += word.length + (used ? 1 : 0);
    }
    if (words.every((w) => w.length <= perLine) && lines * size * 1.06 <= TITLE_HEIGHT) return size;
  }
  return 7;
}

export default function BookVolume({
  title,
  author,
  coverUrl,
  seed,
  isRead = false,
  size = 'md',
  className = '',
  style,
}) {
  // A cover URL that 404s must fall back to the binding, not to a broken image
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(coverUrl) && !imageFailed;

  const binding = bindingFor(seed ?? title);
  const sizeClass = size === 'md' ? '' : ` volume-${size}`;

  return (
    <div
      className={`volume${sizeClass}${className ? ` ${className}` : ''}`}
      style={{ background: showImage ? 'var(--sunk)' : binding.cloth, ...style }}
    >
      {showImage ? (
        <img
          className="volume-img"
          src={coverUrl}
          alt={title ? `Cover of ${title}` : ''}
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <>
          <span className="volume-board" style={{ backgroundImage: coverArt(binding) }} />
          <div className="volume-text" style={{ color: binding.foil }}>
            <span
              className="volume-title"
              style={{ fontFamily: binding.lettering, fontSize: `${titleSize(title)}cqw` }}
            >
              {title}
            </span>
            {author && <span className="volume-author">{author}</span>}
          </div>
        </>
      )}

      {isRead && <span className="volume-read" aria-hidden="true" />}
    </div>
  );
}
