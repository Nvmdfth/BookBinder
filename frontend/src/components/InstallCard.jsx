import React from 'react';
import { Smartphone } from 'lucide-react';
import { useInstallOffer } from '../utils/offline';

const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Putting BookBinder on the home screen, where the browser allows it. */
export default function InstallCard() {
  const install = useInstallOffer();
  // Without https the browser keeps nothing offline, so there is nothing to offer
  if (isInstalled() || !window.isSecureContext || (!install && !isIos())) return null;
  return (
    <section className="card admin-card">
      <h2>Put BookBinder on this device</h2>
      <p className="text-muted">It opens like any other app, and you can look through your books with no signal.</p>
      {install ? (
        <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={install}>
          <Smartphone size={20} aria-hidden="true" />
          <span>Install</span>
        </button>
      ) : (
        <p>In Safari, tap Share, then <strong>Add to Home Screen</strong>.</p>
      )}
    </section>
  );
}
