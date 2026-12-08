import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './ErrorBoundary';
import { captureAttribution, initPixel } from './attribution';
import { initGoogleTag } from './googleTag';
import { API_BASE, isAutomatedBrowser, trackVisit } from './api';

// Office TV short link (owner, 30 Nov): eventanauae.com/tv/1234 hands over to the API's board.
const tv = /^\/tv\/(\d{4})\/?$/.exec(window.location.pathname);
if (tv) window.location.replace(`${API_BASE}/tv/${tv[1]}`);

// Before React paints: read the ad parameters off the landing URL (they are
// only there on the very first request) and start the tags. The capture runs
// unconditionally — a gclid is worth banking even with no tag configured —
// while the pixel and the Google tag are no-ops without their ids.
if (!tv) {
  captureAttribution();
  // An automated browser (our own CI E2E runs against the live site) must not
  // land in the Meta/Google audiences or the visit counts (see api.ts).
  if (!isAutomatedBrowser()) {
    initPixel();
    initGoogleTag();
    trackVisit();
  }
}

if (!tv) createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
