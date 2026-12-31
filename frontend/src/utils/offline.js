import { useEffect, useState } from 'react';

/** Kept outside React so an answer that arrives before a page listens is not lost. */
let unreachable = false;

export function startOffline() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (typeof e.data?.offline !== 'boolean') return;
    unreachable = e.data.offline;
    window.dispatchEvent(new Event('bookbinder-reach'));
  });
  // This page's answers came before anything was there to save them, so ask once more
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    for (const path of ['auth/me', 'bookshelves', 'bookshelves/preview', 'copies/current']) fetch(`/api/${path}`).catch(() => {});
  });
  // Only offered by browsers over https
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Offline use is not available:', err)));
}

const isOff = () => unreachable || navigator.onLine === false;

/** Whether the server is out of reach and saved books are being shown. */
export function useOffline() {
  const [off, setOff] = useState(isOff);
  useEffect(() => {
    const update = () => setOff(isOff());
    const events = ['online', 'offline', 'bookbinder-reach'];
    for (const name of events) window.addEventListener(name, update);
    update();
    return () => { for (const name of events) window.removeEventListener(name, update); };
  }, []);
  return off;
}

/** The browser's offer to install, which it makes once and early. */
let offer = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e;
    window.dispatchEvent(new Event('bookbinder-install'));
  });
}

export function useInstallOffer() {
  const [current, setCurrent] = useState(offer);
  useEffect(() => {
    const update = () => setCurrent(offer);
    window.addEventListener('bookbinder-install', update);
    update();
    return () => window.removeEventListener('bookbinder-install', update);
  }, []);
  return current && (async () => {
    current.prompt();
    await current.userChoice;
    offer = null;
    window.dispatchEvent(new Event('bookbinder-install'));
  });
}
