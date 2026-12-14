// "Download" = install Crystal Mine as an app (home screen / desktop app).
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});

export const isInstalled = () => window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true;

/** Try to install; returns a message to show when the browser needs the player to do it by hand. */
export async function installApp() {
  if (isInstalled()) return 'Crystal Mine is already installed. Open it from your home screen or apps!';
  if (deferred) {
    deferred.prompt();
    const r = await deferred.userChoice.catch(() => null);
    deferred = null;
    return r && r.outcome === 'accepted' ? 'Installing Crystal Mine… look for it on your home screen or in your apps!' : null;
  }
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'To download on iPad / iPhone: tap the <b>Share</b> button (square with an arrow) in Safari, then <b>Add to Home Screen</b>.';
  if (/Android/.test(ua)) return 'To download: open your browser menu (⋮) and tap <b>Install app</b> or <b>Add to Home screen</b>.';
  return 'To download: click the <b>install</b> icon at the right end of the address bar, or open the browser menu and choose <b>Install Crystal Mine</b> / <b>Save and share → Install</b>.';
}
