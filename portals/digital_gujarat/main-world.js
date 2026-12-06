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
})();
