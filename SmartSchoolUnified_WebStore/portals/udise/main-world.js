/**
 * UDISE+ MAIN World Window.open Interceptor
 * Keeps Students / Teacher / Profile module launches inside the same centered popup tab.
 */
(function () {
  if (window.__SSU_UDISE_MAIN__) return;
  window.__SSU_UDISE_MAIN__ = true;

  const origOpen = window.open;
  window.open = function (url, target, features) {
    if (url && typeof url === 'string' && (/udiseplus\.gov\.in|^\/?(g2|p2|one-view)/i.test(url) || !/^https?:/i.test(url))) {
      window.location.href = url;
      return window;
    }
    return origOpen ? origOpen.call(window, url, target, features) : null;
  };

  function inspectStudentPayload(data) {
    try {
      const arr = Array.isArray(data) ? data : (data?.data || data?.students || null);
      if (Array.isArray(arr) && arr.length > 0 && (arr[0]?.studentPen || arr[0]?.pen || arr[0]?.nationalCode || arr[0]?.studentName)) {
        window.postMessage({ source: 'SSU_UDISE_MAIN', action: 'CAPTURED_STUDENTS_JSON', rows: arr }, '*');
      }
    } catch {}
  }

  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (...args) {
      return origFetch.apply(this, args).then((res) => {
        try {
          const url = String(args[0]?.url || args[0] || '');
          if (/student|list|cy\//i.test(url)) {
            res.clone().json().then(inspectStudentPayload).catch(() => {});
          }
        } catch {}
        return res;
      });
    };
  }

  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', function () {
      try {
        if (this.responseType === '' || this.responseType === 'text') {
          const txt = this.responseText || '';
          if (txt.startsWith('[') || txt.startsWith('{')) {
            if (txt.includes('studentPen') || txt.includes('studentName') || txt.includes('nationalCode')) {
              inspectStudentPayload(JSON.parse(txt));
            }
          }
        } else if (this.responseType === 'json' && this.response) {
          inspectStudentPayload(this.response);
        }
      } catch {}
    });
    return origXhrSend.apply(this, args);
  };
})();
