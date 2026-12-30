import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

const isCapacitorNative =
  typeof window !== 'undefined' &&
  'Capacitor' in (window as unknown as Record<string, unknown>);

const isHttpOrigin =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'http:' || window.location.protocol === 'https:');

if ('serviceWorker' in navigator && import.meta.env.PROD && !isCapacitorNative && isHttpOrigin) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
