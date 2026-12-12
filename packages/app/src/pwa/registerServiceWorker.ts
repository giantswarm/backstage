/**
 * Registers the portal's service worker (`public/sw.js`), which makes the
 * portal installable as an app and answers a failed page load with an
 * offline page. Production builds only: under `yarn start` a worker would
 * outlive the dev server's reloads and confuse them.
 *
 * The worker sits next to the manifest, wherever the app is served from: its
 * address is resolved against the manifest's link rather than written as a
 * path, so a portal served under a path prefix registers its own.
 */
export function registerServiceWorker(): void {
  if (
    process.env.NODE_ENV !== 'production' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !window.isSecureContext
  ) {
    return;
  }
  const manifest = document.querySelector<HTMLLinkElement>(
    'link[rel="manifest"]',
  );
  if (!manifest?.href) {
    return;
  }
  const url = new URL('sw.js', manifest.href);
  const register = () => {
    navigator.serviceWorker
      .register(url.href, { scope: new URL('./', url).pathname })
      // A portal without the worker still works; it is only not installable.
      .catch(() => {});
  };
  // After the page's own load, so the worker never competes with it.
  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
