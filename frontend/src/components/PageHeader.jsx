import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { rosette } from '../utils/coverArt';

const LARGE = rosette(200, 200, 194, 55, 8, 0.27, 1500);
const SMALL = rosette(200, 200, 104, 21, 5, 0.42, 700);

/** The foil rosette stamped into every cloth surface. */
export function Foil() {
  return (
    <svg className="foil" viewBox="0 0 400 400" aria-hidden="true">
      <path d={LARGE} />
      <path d={SMALL} />
      <circle cx="200" cy="200" r="196" />
      <circle cx="200" cy="200" r="198.5" />
      <circle cx="200" cy="200" r="108" />
      <circle cx="200" cy="200" r="46" />
    </svg>
  );
}

/** The coloured cloth board every page opens on. Runs edge to edge. */
export default function PageHeader({ title, subtitle, onBack, backLabel = 'Back', actions, children }) {
  return (
    <header className="cloth page-cloth">
      <Foil />
      {(onBack || actions) && (
        <div className="page-cloth-bar">
          {onBack ? (
            <button type="button" className="icon-btn" onClick={onBack} aria-label={backLabel}>
              <ArrowLeft size={21} />
            </button>
          ) : <span />}
          {actions && <div className="page-cloth-actions">{actions}</div>}
        </div>
      )}
      <div className="page-cloth-title">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children || <div className="shelf-board" />}
    </header>
  );
}
