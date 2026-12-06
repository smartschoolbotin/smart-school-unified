/**
 * Auto-Healing Selector Engine
 * Resolves DOM elements from priority selector arrays (loaded from dynamic JSON config).
 * Supports standard CSS selectors and `:has-text('...')` fallback matching.
 */
(function (global) {
  if (global.SSUSelectorEngine) return;

  function findBySingleSelector(selector, root = document) {
    if (!selector || typeof selector !== 'string') return null;

    const hasTextMatch = selector.match(/^(.*):has-text\(['"](.+?)['"]\)$/i);
    if (hasTextMatch) {
      const baseSel = hasTextMatch[1].trim() || '*';
      const needle = hasTextMatch[2].trim().toLowerCase();
      const candidates = Array.from(root.querySelectorAll(baseSel));
      return candidates.find((el) => {
        const txt = (el.innerText || el.value || el.title || '').trim().toLowerCase();
        return txt.includes(needle);
      }) || null;
    }

    try {
      return root.querySelector(selector);
    } catch {
      return null;
    }
  }

  function queryFirst(selectorList, root = document) {
    const list = Array.isArray(selectorList) ? selectorList : [selectorList];
    for (const sel of list) {
      const el = findBySingleSelector(sel, root);
      if (el) return el;
    }
    return null;
  }

  function queryAllFirst(selectorList, root = document) {
    const list = Array.isArray(selectorList) ? selectorList : [selectorList];
    for (const sel of list) {
      try {
        const els = Array.from(root.querySelectorAll(sel));
        if (els.length > 0) return els;
      } catch {
        // Ignore invalid selector and try next fallback
      }
    }
    return [];
  }

  function setInputValue(el, value) {
    if (!el || value === undefined || value === null) return false;
    const strVal = String(value).trim();
    if (el.value === strVal) return false;
    el.focus();
    el.value = strVal;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    el.style.outline = '2px solid #10b981';
    return true;
  }

  global.SSUSelectorEngine = {
    queryFirst,
    queryAllFirst,
    setInputValue
  };
})(window);
