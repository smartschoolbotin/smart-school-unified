/**
 * Digital Gujarat (GSSP) MAIN World Alert/Confirm Interceptor
 */
(function () {
  if (window.__SSU_GSSP_MAIN__) return;
  window.__SSU_GSSP_MAIN__ = true;

  window.originalAlert = window.alert;
  window.originalConfirm = window.confirm;

  window.alert = function (msg) {
    const m = String(msg || '').toLowerCase();
    if (
      m.includes('select class') ||
      m.includes('ધોરણ પસંદ કરો') ||
      m.includes('please select') ||
      m.includes('record display')
    ) {
      return true;
    }

    if (
      /success|save|update|insert|record|done|સફળ|true|confirm|saved/i.test(m) &&
      !m.includes('fail') &&
      !m.includes('error') &&
      !m.includes('invalid') &&
      !m.includes('not match') &&
      !m.includes('exist')
    ) {
      sessionStorage.setItem('gssp_bot_status', 'SUCCESS');
      sessionStorage.setItem('gssp_bot_msg', msg);
    } else {
      sessionStorage.setItem('gssp_bot_status', 'ERROR');
      sessionStorage.setItem('gssp_bot_error_msg', msg);
    }
    return true;
  };

  window.confirm = function () {
    return true;
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'SSU_GSSP_ISO') return;
    if (event.data.action === 'DO_POSTBACK' && event.data.target) {
      const target = String(event.data.target);
      const arg = String(event.data.arg || '');
      try {
        if (typeof window.__doPostBack === 'function') {
          window.postMessage({ source: 'SSU_GSSP_MAIN', action: 'DO_POSTBACK_OK', target }, '*');
          window.__doPostBack(target, arg);
          return;
        }
        const idGuess = target.replace(/\$/g, '_');
        const links = Array.from(document.querySelectorAll('#NavbarMainUl a, nav a, a[href*="__doPostBack"]'));
        const match = document.getElementById(idGuess) || links.find((a) => (a.getAttribute('href') || '').includes(target) || (a.getAttribute('onclick') || '').includes(target));
        if (match) {
          window.postMessage({ source: 'SSU_GSSP_MAIN', action: 'DO_POSTBACK_OK', target }, '*');
          match.click();
          return;
        }
      } catch (e) {
        // Let adapter.js form.submit fallback handle it
      }
    }
  });
})();
