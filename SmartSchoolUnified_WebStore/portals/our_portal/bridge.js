/**
 * 2-Way HTML Portal Bridge
 * Runs on the user's HTML Portal (Google Apps Script Web App / localhost)
 * and enables 2-way communication:
 *   HTML Portal  <--->  Extension Background  <--->  Real Govt Websites (UDISE+, SSA, GSSP)
 */
(function () {
  if (window.__SSU_HTML_BRIDGE__) return;
  window.__SSU_HTML_BRIDGE__ = true;

  // Announce extension presence to the HTML Portal (and re-announce on PING)
  window.postMessage({ source: 'SSU_EXTENSION', event: 'READY', version: '1.0.0' }, '*');

  window.addEventListener('message', (event) => {
    if (!event.data || event.data.source !== 'SSU_HTML_PORTAL') {
      return;
    }
    const replyTarget = event.source || window;

    const { requestId, action, payload } = event.data;
    if (action === 'PING') {
      replyTarget.postMessage({ source: 'SSU_EXTENSION', event: 'READY', version: '1.0.0' }, '*');
    }
    try {
      if (!chrome?.runtime?.id) {
        replyTarget.postMessage({ source: 'SSU_EXTENSION', requestId, action, ok: false, data: null, error: 'Extension reloaded — please refresh this page.' }, '*');
        return;
      }
      chrome.runtime.sendMessage(
        { type: 'SSU_HTML_PORTAL_CMD', action, payload: payload || {} },
        (response) => {
          const err = chrome.runtime.lastError ? chrome.runtime.lastError.message : null;
          try {
            replyTarget.postMessage(
              {
                source: 'SSU_EXTENSION',
                requestId,
                action,
                ok: !err && Boolean(response?.ok),
                data: response || null,
                error: err || response?.error || null
              },
              '*'
            );
          } catch {}
        }
      );
    } catch (e) {
      try {
        replyTarget.postMessage({ source: 'SSU_EXTENSION', requestId, action, ok: false, data: null, error: e?.message || 'Extension context invalidated' }, '*');
      } catch {}
    }
  });
})();
