/**
 * SS Gujarat MAIN World Alert/Confirm Interceptor
 */
(function () {
  if (window.__SSU_SSA_MAIN__) return;
  window.__SSU_SSA_MAIN__ = true;

  window.originalAlert = window.alert;
  window.alert = function (msg) {
    const m = String(msg || '').toLowerCase();
    if (m.includes('success') || m.includes('update') || m.includes('following school') || m.includes('data')) {
      sessionStorage.setItem('ssa_bot_success_flag', 'true');
      document.dispatchEvent(new CustomEvent('SSASaveTrigger'));
      return;
    }
    return window.originalAlert(msg);
  };
  window.confirm = function () {
    return true;
  };
})();
