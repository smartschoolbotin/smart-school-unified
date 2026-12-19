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

  const SELECT_ALIASES = {
    m: ['male', 'boy', 'boys', 'કુમાર'],
    male: ['m', 'boy', 'boys', 'કુમાર'],
    f: ['female', 'girl', 'girls', 'કન્યા'],
    female: ['f', 'girl', 'girls', 'કન્યા'],
    obc: ['sebc', 'socially and educationally backward', 'obc / sebc'],
    sebc: ['obc', 'socially and educationally backward', 'obc / sebc'],
    gen: ['general', 'unreserved', 'open'],
    general: ['gen', 'unreserved', 'open'],
    y: ['yes', 'true', '1', 'હા'],
    n: ['no', 'false', '0', 'ના']
  };

  function normText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function setSelectValue(el, value) {
    if (!el || el.tagName !== 'SELECT' || value === undefined || value === null) return false;
    const raw = String(value).trim();
    if (!raw) return false;
    const target = normText(raw);
    const opts = Array.from(el.options || []);
    if (opts.length === 0) return false;

    let match =
      opts.find((o) => normText(o.value) === target) ||
      opts.find((o) => normText(o.text) === target);

    if (!match && SELECT_ALIASES[target]) {
      const aliases = SELECT_ALIASES[target];
      match = opts.find((o) => {
        const ov = normText(o.value);
        const ot = normText(o.text);
        return aliases.some((a) => ov === a || ot === a || ot.includes(a));
      });
    }

    if (!match) {
      match = opts.find((o) => {
        const ot = normText(o.text);
        if (!ot || ot.startsWith('--') || ot.includes('select')) return false;
        return ot.includes(target) || (target.length >= 3 && target.includes(ot));
      });
    }

    if (!match || el.value === match.value) return false;
    el.focus();
    el.value = match.value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    el.style.outline = '2px solid #10b981';
    return true;
  }

  async function fillCascadingSelects(items = [], waitMs = 650) {
    let filled = 0;
    for (const [resolver, val] of items) {
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const el = typeof resolver === 'function' ? resolver() : resolver;
      if (!el) continue;
      const changed = setSelectValue(el, val);
      if (changed) {
        filled++;
        const hasPostBack = Boolean(el.getAttribute('onchange') || el.dataset?.cascading);
        if (hasPostBack) {
          await new Promise((r) => setTimeout(r, waitMs));
        }
      }
    }
    return filled;
  }

  function findSelectLabel(sel) {
    if (sel.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
      if (lbl && lbl.innerText.trim()) return lbl.innerText.trim();
    }
    const td = sel.closest('td');
    if (td && td.previousElementSibling) {
      const prevTxt = td.previousElementSibling.innerText.replace(/[*:\s]+/g, ' ').trim();
      if (prevTxt && prevTxt.length < 60) return prevTxt;
    }
    const group = sel.closest('.form-group, .col-md-3, .col-md-4, .col-md-6, div');
    if (group) {
      const lbl = group.querySelector('label, span.lbl, strong');
      if (lbl && lbl.innerText.trim() && lbl.innerText.trim().length < 60) {
        return lbl.innerText.replace(/[*:\s]+/g, ' ').trim();
      }
    }
    return (sel.getAttribute('aria-label') || sel.id || sel.name || 'Dropdown')
      .replace(/^ctl\d+_ContentPlaceHolder1_(TabContainer1_)?/i, '')
      .replace(/^(ddl|cmb|sel)/i, '')
      .trim();
  }

  function scrapeAllSelects(portalId = '', root = document) {
    const selects = Array.from(root.querySelectorAll('select'));
    const schema = [];
    for (const sel of selects) {
      const fieldId = sel.id || sel.name || '';
      if (!fieldId) continue;
      const options = Array.from(sel.options || [])
        .map((o) => ({ value: String(o.value || '').trim(), text: String(o.text || '').replace(/\s+/g, ' ').trim() }))
        .filter((o) => o.text && !/^--\s*select/i.test(o.text) && !/^select\s+/i.test(o.text));
      if (options.length === 0) continue;
      const tabPane = sel.closest('.ajax__tab_panel, .tab-pane, fieldset');
      const tabName = tabPane ? (tabPane.id || tabPane.getAttribute('aria-labelledby') || 'Tab') : 'Main';
      schema.push({
        fieldId,
        label: findSelectLabel(sel),
        tabName: tabName.replace(/^ctl\d+_ContentPlaceHolder1_TabContainer1_/i, ''),
        options
      });
    }
    return {
      portalId,
      url: window.location.href,
      capturedAt: new Date().toISOString(),
      count: schema.length,
      selects: schema
    };
  }

  function isVerifiedStatus(statusVal) {
    const s = String(statusVal || '').trim().toLowerCase();
    if (!s) return false;
    if (/fail|reject|error|pending|not|invalid|mismatch|incomplete/.test(s)) return false;
    return /verif|approv|success|paid|disburs|complete|yes|valid|active|match/.test(s);
  }

  function showStatusPill(text, tone = 'info') {
    let pill = document.getElementById('ssu-live-status-pill');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'ssu-live-status-pill';
      pill.style.cssText = [
        'position:fixed', 'top:14px', 'right:14px', 'z-index:2147483647',
        'padding:9px 14px', 'border-radius:999px', 'font-family:system-ui,sans-serif',
        'font-size:12px', 'font-weight:700', 'color:#fff',
        'box-shadow:0 8px 24px rgba(0,0,0,0.35)', 'transition:all 0.25s ease',
        'display:flex', 'align-items:center', 'gap:8px', 'pointer-events:none'
      ].join(';');
      (document.body || document.documentElement).appendChild(pill);
    }
    const colors = {
      info: '#0284c7',
      warn: '#d97706',
      ok: '#059669',
      err: '#e11d48'
    };
    pill.style.background = colors[tone] || colors.info;
    pill.textContent = text;
    clearTimeout(pill._hideTimer);
    if (tone === 'ok' || tone === 'err') {
      pill._hideTimer = setTimeout(() => {
        if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
      }, 4500);
    }
  }

  async function fillDropdownsByRules(rules = [], waitMs = 550) {
    let filled = 0;
    const allSelects = () => Array.from(document.querySelectorAll('select'));

    for (const rule of rules) {
      if (rule.value === undefined || rule.value === null || String(rule.value).trim() === '') continue;
      let el = rule.selectors ? queryFirst(rule.selectors) : null;
      if (!el && rule.labelPattern) {
        el = allSelects().find((s) => {
          const hay = `${s.id || ''} ${s.name || ''} ${findSelectLabel(s)}`.toLowerCase();
          return rule.labelPattern.test(hay);
        }) || null;
      }
      if (!el) continue;
      const changed = setSelectValue(el, rule.value);
      if (changed) {
        filled++;
        const hasPostBack = Boolean(el.getAttribute('onchange') || el.dataset?.cascading);
        if (hasPostBack) {
          await new Promise((r) => setTimeout(r, waitMs));
        }
      }
    }
    return filled;
  }

  function resolveStudentIdentity(stu = {}) {
    const aadharNo = String(stu.newAadharNo || stu.aadharNo || stu.aadhaar || '').replace(/\s+/g, '').trim();
    const aadharName = String(stu.newUidName || stu.aadharName || stu.name || stu.studentName || '').trim();
    const name = String(stu.name || stu.studentName || aadharName || '').trim();
    const bankHolder = String(stu.newHolderName || stu.bankHolder || aadharName || name || '').trim();
    const bankAcc = String(stu.newBankAcc || stu.bankAcc || '').trim();
    const bankIfsc = String(stu.newIfsc || stu.bankIfsc || stu.ifsc || '').trim().toUpperCase();
    const bankName = String(stu.newBankName || stu.bankName || '').trim();
    const mobile = String(stu.newMobile || stu.mobile || '').replace(/\D/g, '').trim();
    return { ...stu, aadharNo, aadharName, name, bankHolder, bankAcc, bankIfsc, bankName, mobile };
  }

  function showQueueBar({ pos = 1, total = 1, studentName = 'Student' } = {}) {
    let bar = document.getElementById('ssu-queue-float-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ssu-queue-float-bar';
      bar.style.cssText = [
        'position:fixed', 'bottom:16px', 'right:16px', 'z-index:2147483647',
        'background:#0f172a', 'color:#f8fafc', 'border:2px solid #38bdf8',
        'border-radius:14px', 'padding:10px 14px', 'font-family:system-ui,sans-serif',
        'font-size:12px', 'box-shadow:0 12px 30px rgba(0,0,0,0.45)',
        'display:flex', 'align-items:center', 'gap:10px'
      ].join(';');
      (document.body || document.documentElement).appendChild(bar);
    }
    bar.innerHTML = `
      <div>
        <div style="font-weight:800;color:#38bdf8;">⚡ Smart School Bot (${pos}/${total})</div>
        <div style="font-size:11px;color:#cbd5e1;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${studentName}</div>
      </div>
      <button id="ssu-q-next" style="background:#10b981;color:#fff;border:none;border-radius:8px;padding:7px 12px;font-weight:700;cursor:pointer;">⏭️ Next</button>
      <button id="ssu-q-stop" style="background:#e11d48;color:#fff;border:none;border-radius:8px;padding:7px 10px;font-weight:700;cursor:pointer;">⏹️</button>
    `;
    document.getElementById('ssu-q-next').onclick = () => chrome.runtime.sendMessage({ type: 'SSU_QUEUE_STEP', step: 'next' });
    document.getElementById('ssu-q-stop').onclick = () => {
      chrome.runtime.sendMessage({ type: 'SSU_QUEUE_STEP', step: 'stop' });
      bar.remove();
    };
  }

  function mountFloatingDock({ portalId = '', onScrape, onDropdowns, onAutoFill } = {}) {
    if (document.getElementById('ssu-floating-dock')) return;
    const dock = document.createElement('div');
    dock.id = 'ssu-floating-dock';
    dock.style.cssText = [
      'position:fixed', 'bottom:16px', 'right:16px', 'z-index:2147483646',
      'background:rgba(15,23,42,0.96)', 'color:#f8fafc', 'border:2px solid #38bdf8',
      'border-radius:14px', 'padding:10px 12px', 'font-family:system-ui,sans-serif',
      'font-size:11px', 'box-shadow:0 12px 32px rgba(0,0,0,0.5)', 'width:260px'
    ].join(';');
    dock.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span style="font-weight:800;color:#38bdf8;">🤖 Smart School (${portalId.toUpperCase()})</span>
        <button id="ssu-dock-min" style="background:none;border:none;color:#10b981;font-weight:800;cursor:pointer;">[-]</button>
      </div>
      <div id="ssu-dock-body" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
        <button id="ssu-dock-sync" style="background:#7c3aed;color:#fff;border:none;border-radius:8px;padding:7px;font-weight:700;cursor:pointer;">📥 Sync Data</button>
        <button id="ssu-dock-fill" style="background:#059669;color:#fff;border:none;border-radius:8px;padding:7px;font-weight:700;cursor:pointer;">⚡ Auto-Fill</button>
        <button id="ssu-dock-dd" style="background:#0284c7;color:#fff;border:none;border-radius:8px;padding:7px;font-weight:700;cursor:pointer;">🎛️ Dropdowns</button>
        <button id="ssu-dock-push" style="background:#d97706;color:#fff;border:none;border-radius:8px;padding:7px;font-weight:700;cursor:pointer;">☁️ Save Sheet</button>
      </div>
    `;
    (document.body || document.documentElement).appendChild(dock);

    const bodyEl = document.getElementById('ssu-dock-body');
    document.getElementById('ssu-dock-min').onclick = () => {
      const hidden = bodyEl.style.display === 'none';
      bodyEl.style.display = hidden ? 'grid' : 'none';
      document.getElementById('ssu-dock-min').textContent = hidden ? '[-]' : '[+]';
    };
    document.getElementById('ssu-dock-sync').onclick = async () => {
      showStatusPill(`📥 Syncing ${portalId}...`, 'info');
      const r = onScrape ? await onScrape({ autoNavigate: true }) : null;
      if (r?.ok) showStatusPill(`✅ Synced ${r.count || 0} records!`, 'ok');
      else if (r?.error && !r?.omniRunning && !r?.navigating) showStatusPill(r.error, 'warn');
    };
    document.getElementById('ssu-dock-fill').onclick = async () => {
      const r = onAutoFill ? await onAutoFill({}) : null;
      showStatusPill(r?.msg || r?.error || 'Done', r?.ok ? 'ok' : 'err');
    };
    document.getElementById('ssu-dock-dd').onclick = async () => {
      const r = onDropdowns ? await onDropdowns() : null;
      showStatusPill(r?.ok ? `🎛️ Captured ${r.count} dropdowns!` : (r?.error || 'No dropdowns'), r?.ok ? 'ok' : 'warn');
    };
    document.getElementById('ssu-dock-push').onclick = () => {
      showStatusPill('☁️ Pushing to Google Sheet...', 'info');
      chrome.runtime.sendMessage({ type: 'SSU_SYNC_TO_SHEET', portalId }, (res) => {
        showStatusPill(res?.ok ? `☁️ Saved ${res.count || 0} to Sheet!` : (res?.error || 'Set Sheet URL in Side Panel'), res?.ok ? 'ok' : 'err');
      });
    };
  }

  global.SSUSelectorEngine = {
    queryFirst,
    queryAllFirst,
    setInputValue,
    setSelectValue,
    fillCascadingSelects,
    fillDropdownsByRules,
    scrapeAllSelects,
    isVerifiedStatus,
    showStatusPill,
    showQueueBar,
    mountFloatingDock,
    resolveStudentIdentity
  };
})(window);
