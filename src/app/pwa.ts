/**
 * PWA registration — P18a. Registers the offline service worker. Path is resolved
 * relative to the document base so it works when deployed under a subpath.
 */

export function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => undefined);
  });
}
