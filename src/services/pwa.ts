import { Capacitor } from '@capacitor/core';

/**
 * Register the PWA service worker. Guarded so it never interferes with:
 * - local development (import.meta.env.DEV)
 * - the Capacitor native shell (assets are already on-device there)
 * - non-secure contexts (service workers require HTTPS or localhost)
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  if (Capacitor.isNativePlatform()) return;
  if (import.meta.env.DEV) return;
  if (!window.isSecureContext) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('[pwa] service worker registration failed:', err);
    });
  });
}
