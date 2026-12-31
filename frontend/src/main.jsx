import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';

/*
 * Typography, self-hosted. Instrument Sans carries the interface; the other
 * four letter the drawn covers and spines. Bundled by Vite as local woff2, so a
 * self-hosted instance needs no network access.
 */
import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/500.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/instrument-sans/700.css';
import '@fontsource/bodoni-moda/600.css';
import '@fontsource/josefin-sans/600.css';
import '@fontsource/abril-fatface/400.css';
import '@fontsource/oswald/600.css';

import './index.css';
import { startOffline } from './utils/offline';

if (import.meta.env.PROD) startOffline();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
