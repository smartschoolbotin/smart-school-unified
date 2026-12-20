/**
 * UDISE+ MAIN World Window.open Interceptor
 * Keeps Students / Teacher / Profile module launches inside the same centered popup tab.
 */
(function () {
  if (window.__SSU_UDISE_MAIN__) return;
  window.__SSU_UDISE_MAIN__ = true;

  const origOpen = window.open;
  window.open = function (url, target, features) {
    if (url && typeof url === 'string' && /udiseplus\.gov\.in|^\/(g2|p2|one-view)/i.test(url)) {
      window.location.href = url;
      return window;
    }
    return origOpen ? origOpen.call(window, url, target, features) : null;
  };
})();
