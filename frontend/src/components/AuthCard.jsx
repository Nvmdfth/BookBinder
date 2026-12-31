import React from 'react';
import { Foil } from './PageHeader';
import { BINDINGS } from '../utils/binding';

const SPINES = [[34, 112], [46, 128], [30, 104], [58, 134], [38, 118], [32, 108], [44, 126], [36, 114], [50, 122]];

/** The shell shared by the sign-in and registration screens. */
export default function AuthCard({ children, footer }) {
  return (
    <div className="auth cloth">
      <Foil />
      <div className="auth-stack">
        <h1 className="auth-brand">BookBinder</h1>
        <div className="auth-shelf" aria-hidden="true">
          {SPINES.map(([width, height], i) => {
            const b = BINDINGS[(i * 5 + 2) % BINDINGS.length];
            return (
              <span
                key={width + height}
                className="mini-spine"
                style={{ flex: width, height, background: b.cloth, color: b.foil, '--spine-accent': b.accent }}
              />
            );
          })}
        </div>
        <div className="shelf-board" />
        <div className="auth-sheet">
          {children}
          {footer}
        </div>
      </div>
    </div>
  );
}
