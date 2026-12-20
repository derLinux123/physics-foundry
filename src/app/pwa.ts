/** Registriert den Service Worker (nur im Produktionsbuild). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ohne Service Worker (z. B. in eingebetteten Ansichten) läuft die App weiterhin online.
    });
  });
}
