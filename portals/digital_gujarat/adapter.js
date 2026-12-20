/**
 * Digital Gujarat (GSSP) Portal Adapter (Phase 2)
 * Supports:
 * - studentdatashow.aspx (29-column scraping)
 * - dashboardprinci.aspx (Pre-Metric KPI capture)
 * - PreMatricStudentEntry.aspx (5-tab full Auto-Fill)
 * - Safe in-app __doPostBack menu navigation
 */
(function () {
  if (window.__SSU_GSSP_ADAPTER__) return;
  window.__SSU_GSSP_ADAPTER__ = true;

  const PORTAL_ID = 'digital_gujarat';

  async function getConfig() {
    return new Promise((resolve) => {
      let done = false;
      const t = setTimeout(() => { if (!done) { done = true; resolve({}); } }, 1500);
      try {
        chrome.runtime.sendMessage({ type: 'SSU_GET_CONFIG' }, (res) => {
          if (done) return;
          done = true;
          clearTimeout(t);
          resolve(res?.config?.portals?.[PORTAL_ID] || {});
        });
      } catch (e) {
        if (!done) { done = true; clearTimeout(t); resolve({}); }
      }
    });
  }

  function getSmartIdx(ths, keywords) {
    const cleanThs = ths.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    for (const kw of keywords) {
      const cleanKw = kw.toLowerCase().replace(/[^a-z0-9]/g, '');
      const idx = cleanThs.findIndex((h) => h.includes(cleanKw));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function scrapeDashboardKpis() {
    if (!window.location.href.toLowerCase().includes('dashboardprinci')) return null;
    const readNum = (suffix) => {
      const el = document.querySelector(`[id$="${suffix}"]`);
      return el ? (el.innerText || el.value || '').trim() : '';
    };
    const cards = [];
    document.querySelectorAll('.card, .panel, .info-box, [class*="card"]').forEach((box) => {
      const links = Array.from(box.querySelectorAll('a[id*="ContentPlaceHolder1_"], span[id*="ContentPlaceHolder1_"], input[id*="ContentPlaceHolder1_"]'));
      if (links.length === 0) return;
      const heading = (box.querySelector('h1,h2,h3,h4,h5,.card-header,.panel-heading')?.innerText || 'Summary').trim();
      const metrics = links.map((el) => ({
        id: el.id || '',
        label: (el.closest('tr,div,li')?.innerText || el.innerText || el.value || '').replace(/[\r\n\t]+/g, ' ').trim(),
        value: (el.innerText || el.value || '').trim()
      })).filter((m) => m.value);
      if (metrics.length) cards.push({ heading, metrics });
    });
    return {
      totalStudents: readNum('btnStuCount'),
      inProposal: readNum('btnInProposal'),
      notInProposal: readNum('btnNotInProposal'),
      entrySaved: readNum('btnEntrySaved'),
      entryNotSaved: readNum('btnEntryNotSaved'),
      aadharVerified: readNum('btnAadharVerified'),
      npciVerified: readNum('btnNPCIVerified'),
      paymentDone: readNum('btnPaymentDone'),
      paymentPending: readNum('btnPaymentPending'),
      cards
    };
  }

  function scrapeGenericReportTable() {
    const tables = Array.from(document.querySelectorAll('table')).filter((t) => t.querySelectorAll('tr').length >= 2);
    let best = null;
    let maxScore = 0;
    for (const t of tables) {
      const rows = t.querySelectorAll('tr').length;
      const cols = t.querySelector('tr')?.querySelectorAll('th,td').length || 0;
      const score = rows * cols;
      if (cols >= 2 && score > maxScore) { maxScore = score; best = t; }
    }
    if (!best) return { headers: [], rows: [] };
    const trs = Array.from(best.querySelectorAll('tr'));
    let headers = Array.from(trs[0].querySelectorAll('th')).map((th) => th.innerText.trim().replace(/[\r\n\t]+/g, ' '));
    let startIdx = 1;
    if (headers.length === 0) {
      headers = Array.from(trs[0].querySelectorAll('td')).map((td) => td.innerText.trim().replace(/[\r\n\t]+/g, ' '));
    }
    const rows = [];
    for (let i = startIdx; i < trs.length; i++) {
      const cells = Array.from(trs[i].querySelectorAll('td'));
      if (cells.length < 2) continue;
      const txt = trs[i].innerText || '';
      if (txt.includes('Page') && cells.length <= 3) continue;
      rows.push(cells.map((c) => c.innerText.trim().replace(/[\r\n\t]+/g, ' ')));
    }
    return { headers, rows };
  }

  let _lastPostBackAt = 0;
  function triggerMainWorldPostBack(target, arg = '') {
    if (!target) return false;
    const now = Date.now();
    if (now - _lastPostBackAt < 5000) return true;
    _lastPostBackAt = now;

    const startHref = window.location.href;
    let acked = false;
    const onAck = (ev) => {
      if (ev.source === window && ev.data?.source === 'SSU_GSSP_MAIN' && ev.data?.action === 'DO_POSTBACK_OK') {
        acked = true;
      }
    };
    window.addEventListener('message', onAck);
    window.postMessage({ source: 'SSU_GSSP_ISO', action: 'DO_POSTBACK', target, arg }, '*');

    const submitDirect = () => {
      if (window.location.href !== startHref) return;
      const form = document.getElementById('aspnetForm') || document.forms[0];
      if (!form) return;
      let evTarget = form.querySelector('input[name="__EVENTTARGET"]');
      if (!evTarget) {
        evTarget = document.createElement('input');
        evTarget.type = 'hidden';
        evTarget.name = '__EVENTTARGET';
        form.appendChild(evTarget);
      }
      let evArg = form.querySelector('input[name="__EVENTARGUMENT"]');
      if (!evArg) {
        evArg = document.createElement('input');
        evArg.type = 'hidden';
        evArg.name = '__EVENTARGUMENT';
        form.appendChild(evArg);
      }
      evTarget.value = target;
      evArg.value = arg || '';
      HTMLFormElement.prototype.submit.call(form);
    };

    // If MAIN world didn't ack within 1.5s, submit directly; if acked but still on same URL at 4.5s, also submit directly
    setTimeout(() => {
      window.removeEventListener('message', onAck);
      if (!acked) submitDirect();
    }, 1500);
    setTimeout(submitDirect, 4500);
    return true;
  }

  function navigateViaGsspMenu(postBackTarget, textRegex, fallbackUrl) {
    const links = Array.from(document.querySelectorAll('#NavbarMainUl a, nav a'));
    const match = links.find((a) =>
      (postBackTarget && ((a.href || '').includes(postBackTarget) || (a.getAttribute('onclick') || '').includes(postBackTarget))) ||
      (textRegex && textRegex.test((a.innerText || '').trim()))
    );
    if (match) {
      const href = match.getAttribute('href') || '';
      if (href && !href.toLowerCase().startsWith('javascript:')) {
        match.click();
        return true;
      }
      const pbMatch = href.match(/__doPostBack\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]\s*\)/i);
      if (pbMatch) {
        return triggerMainWorldPostBack(pbMatch[1], pbMatch[2]);
      }
    }
    if (postBackTarget) {
      return triggerMainWorldPostBack(postBackTarget, '');
    }
    if (fallbackUrl) { window.location.href = fallbackUrl; return true; }
    return false;
  }

  const GSSP_EXTRA_TARGETS = [
    { key: 'dashboardCards', label: 'Dashboard Pre-Metric', postBack: 'ctl00$Id642440' },
    { key: 'pfmsDetails', label: 'PFMS Reject/Accept', postBack: 'ctl00$Id78381309' },
    { key: 'billUtr', label: 'PFMS Bill UTR', postBack: 'ctl00$Id78391309' },
    { key: 'invalidBank', label: 'Invalid Bank Accounts', postBack: 'ctl00$Id60567656765' },
    { key: 'proposals', label: 'Proposal Detail', postBack: 'ctl00$Id61267716771' },
    { key: 'schemeRegister', label: 'Scheme Register', postBack: 'ctl00$Id78351309' },
    { key: 'cycleProposals', label: 'Cycle Proposal Detail', postBack: 'ctl00$Id76970897089' }
  ];

  function scrapeGsspTable(selectors) {
    const table = window.SSUSelectorEngine.queryFirst(
      selectors.studentGrid || ['#ctl00_ContentPlaceHolder1_dgDisplay', 'table[id*="gvStudentDetails"]', '.table']
    );
    if (!table) return [];

    let ths = Array.from(table.querySelectorAll('th')).map((th) => th.innerText.trim());
    if (ths.length === 0 && table.querySelector('tr')) {
      ths = Array.from(table.querySelector('tr').querySelectorAll('td')).map((td) => td.innerText.trim());
    }

    const map = {
      name: getSmartIdx(ths, ['Student Name', 'Name']),
      ssa: getSmartIdx(ths, ['UniqueCode (SSA StudentCode)', 'UniqueCode', 'SSA']),
      aadharNo: getSmartIdx(ths, ['UID(Aadhaar Number)', 'Aadhaar Number', 'UID']),
      aadharStatus: getSmartIdx(ths, ['Verification Status Of Aadhar', 'Status Of Aadhar']),
      npci: getSmartIdx(ths, ['NPCI Status', 'NPCI']),
      pfmsStatus: getSmartIdx(ths, ['PFMS Status', 'PFMS']),
      pfmsReason: getSmartIdx(ths, ['PFMS Reason', 'Reason']),
      pfmsDate: getSmartIdx(ths, ['PFMS Date']),
      accStatus: getSmartIdx(ths, ['Account Status', 'Acc Status']),
      errorMsg: getSmartIdx(ths, ['Error Msg', 'Error Message', 'Error']),
      entryDone: getSmartIdx(ths, ['Entry Done', 'Entry Status']),
      entryDate: getSmartIdx(ths, ['Entry Date']),
      stdClass: getSmartIdx(ths, ['Class', 'Standard']),
      category: getSmartIdx(ths, ['Category']),
      caste: getSmartIdx(ths, ['Caste']),
      bankAcc: getSmartIdx(ths, ['Bank AccountNo', 'AccountNo']),
      bankName: getSmartIdx(ths, ['Bank Name']),
      bankIfsc: getSmartIdx(ths, ['Bank IFSCCode', 'IFSCCode', 'IFSC']),
      bankBranch: getSmartIdx(ths, ['Branch Name', 'Branch']),
      dob: getSmartIdx(ths, ['DOB', 'Date of Birth']),
      gender: getSmartIdx(ths, ['Gender']),
      income: getSmartIdx(ths, ['Income']),
      ration: getSmartIdx(ths, ['Ration']),
      habitation: getSmartIdx(ths, ['Habitation', 'Village']),
      occupation: getSmartIdx(ths, ['Occupation'])
    };

    const rows = Array.from(table.querySelectorAll('tr'));
    const students = [];
    let hasPager = false;
    for (let i = 1; i < rows.length; i++) {
      const cells = rows[i].querySelectorAll('td');
      if (rows[i].innerText.includes('Page') || (cells.length <= 3 && /\b1\b.*\b2\b/.test(rows[i].innerText))) {
        hasPager = true;
        continue;
      }
      if (cells.length < 5) continue;
      const getCell = (idx) => (idx !== -1 && cells[idx]) ? cells[idx].innerText.trim().replace(/[\r\n\t]+/g, ' ') : '';
      const ssaRaw = getCell(map.ssa);
      const ssaMatch = ssaRaw.match(/\d{18}/);
      if (!ssaMatch && ssaRaw.length < 10) continue;

      students.push({
        ssaCode: ssaMatch ? ssaMatch[0] : ssaRaw,
        name: getCell(map.name),
        stdClass: getCell(map.stdClass),
        entryDone: getCell(map.entryDone),
        entryDate: getCell(map.entryDate),
        aadharNo: getCell(map.aadharNo),
        aadharStatus: getCell(map.aadharStatus),
        ration: getCell(map.ration),
        npci: getCell(map.npci),
        pfmsStatus: getCell(map.pfmsStatus),
        pfmsReason: getCell(map.pfmsReason),
        pfmsDate: getCell(map.pfmsDate),
        accStatus: getCell(map.accStatus),
        errorMsg: getCell(map.errorMsg),
        category: getCell(map.category),
        caste: getCell(map.caste),
        bankAcc: getCell(map.bankAcc),
        bankName: getCell(map.bankName),
        bankIfsc: getCell(map.bankIfsc),
        bankBranch: getCell(map.bankBranch),
        habitation: getCell(map.habitation),
        dob: getCell(map.dob),
        gender: getCell(map.gender),
        income: getCell(map.income),
        occupation: getCell(map.occupation)
      });
    }
    if (hasPager && window.SSUSelectorEngine?.showStatusPill) {
      window.SSUSelectorEngine.showStatusPill(`⚠️ Page 1 (${students.length} rows) Synced — બીજા પેજ હોય તો "All" સિલેક્ટ કરો!`, 'warn');
    }
    return students;
  }

  function findClassDropdown(selectors = {}) {
    const direct = window.SSUSelectorEngine.queryFirst(
      selectors.classDropdown || ['select[id*="ddlClass"]', 'select[id*="Class"]', 'select[id*="Std"]']
    );
    if (direct) return direct;
    return Array.from(document.querySelectorAll('select')).find((sel) => {
      const idOrName = ((sel.id || '') + ' ' + (sel.name || '')).toLowerCase();
      if (/class|std/.test(idOrName)) return true;
      const opts = Array.from(sel.options || []).map((o) => (o.innerText || '').trim().toLowerCase());
      return opts.some((t) => /^(std|class)?\s*[1-8]$/.test(t) || t.includes('select class') || t.includes('select std'));
    }) || null;
  }

  function triggerShowBtn(selectors = {}) {
    const allBtns = Array.from(document.querySelectorAll('input[type="submit"], button, a.btn')).filter((b) => {
      const t = (b.value || b.innerText || b.id || '').trim().toLowerCase();
      return t === 'show' || t === 'search' || t.includes('btnshow');
    });
    if (allBtns.length > 0) {
      allBtns[allBtns.length - 1].click();
      return true;
    }
    const btn = window.SSUSelectorEngine.queryFirst(
      selectors.showBtn || ['#ctl00_ContentPlaceHolder1_btnShow', 'input[id*="btnShow"]', 'input[value="Show"]']
    );
    if (btn) { btn.click(); return true; }
    return false;
  }

  async function runOmniStep() {
    const st = (await chrome.storage.local.get(['ssu_gssp_omni'])).ssu_gssp_omni;
    if (!st || !st.active) return;
    const cfg = await getConfig();
    const selectors = cfg.selectors || {};

    if (st.phase === 'extras') {
      const extras = st.extras || GSSP_EXTRA_TARGETS;
      const eIdx = st.extraIdx || 0;
      if (eIdx >= extras.length) {
        await chrome.storage.local.set({
          ssu_gssp_omni: { active: false },
          ssu_gssp_omni_done: { count: st.totalCount || 0, classes: st.options.length, extrasSynced: extras.length, at: Date.now() }
        });
        await chrome.storage.local.remove('ssu_gssp_auto_start');
        window.SSUSelectorEngine.showStatusPill(`🎉 Full GSSP Sync Complete: ${st.totalCount || 0} Students + ${extras.length} Reports!`, 'ok');
        setTimeout(() => {
          try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {}
          try { window.close(); } catch {}
        }, 4500);
        return;
      }

      const target = extras[eIdx];
      const eStep = st.extraStep || 1;

      if (eStep === 1) {
        window.SSUSelectorEngine.showStatusPill(`📊 [${eIdx + 1}/${extras.length}] Opening ${target.label}...`, 'info');
        st.extraStep = 2;
        st.updatedAt = Date.now();
        await chrome.storage.local.set({ ssu_gssp_omni: st });
        if (target.directUrl) {
          window.location.href = target.directUrl;
          return;
        }
        const navLink = Array.from(document.querySelectorAll('#NavbarMainUl a, nav a')).find((a) =>
          (a.href || '').includes(target.postBack) || (a.getAttribute('onclick') || '').includes(target.postBack)
        );
        if (navLink) {
          const href = navLink.getAttribute('href') || '';
          if (href && !href.toLowerCase().startsWith('javascript:')) {
            navLink.click();
            setTimeout(runOmniStep, 4500);
            return;
          }
        }
        if (target.postBack) {
          triggerMainWorldPostBack(target.postBack, '');
          setTimeout(runOmniStep, 4500);
          return;
        }
        st.extraIdx = eIdx + 1; st.extraStep = 1;
        await chrome.storage.local.set({ ssu_gssp_omni: st });
        setTimeout(runOmniStep, 500);
        return;
      }

      if (eStep === 2) {
        const dash = target.key === 'dashboardCards' ? scrapeDashboardKpis() : null;
        if (dash) {
          await new Promise((res) => chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'dashboardCards', label: target.label, headers: ['Metric', 'Value'], rows: Object.entries(dash).filter(([k]) => k !== 'cards').map(([k, v]) => [k, String(v || '')]), cards: dash.cards || [] },
            () => res()
          ));
          st.extraIdx = eIdx + 1; st.extraStep = 1;
          st.updatedAt = Date.now();
          await chrome.storage.local.set({ ssu_gssp_omni: st });
          setTimeout(runOmniStep, 700);
          return;
        }

        // Select "All" in any Class/Filter dropdown if present & click Show
        const dd = findClassDropdown(selectors);
        if (dd) {
          const allOpt = Array.from(dd.options || []).find((o) => /^(all|0)$/i.test((o.text || '').trim()) || o.value === '0');
          if (allOpt && dd.value !== allOpt.value) {
            dd.value = allOpt.value;
            dd.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
        const existingTbl = scrapeGenericReportTable();
        if (existingTbl.rows.length === 0 && triggerShowBtn(selectors)) {
          st.extraStep = 3;
          st.updatedAt = Date.now();
          await chrome.storage.local.set({ ssu_gssp_omni: st });
          setTimeout(runOmniStep, 3500);
          return;
        }
        st.extraStep = 3;
        await chrome.storage.local.set({ ssu_gssp_omni: st });
        setTimeout(runOmniStep, 400);
        return;
      }

      if (eStep === 3) {
        const tbl = scrapeGenericReportTable();
        if (tbl.rows.length > 0) {
          await new Promise((res) => chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: target.key, label: target.label, headers: tbl.headers, rows: tbl.rows },
            () => res()
          ));
          window.SSUSelectorEngine.showStatusPill(`✅ ${target.label}: ${tbl.rows.length} rows`, 'ok');
        }
        st.extraIdx = eIdx + 1;
        st.extraStep = 1;
        st.updatedAt = Date.now();
        await chrome.storage.local.set({ ssu_gssp_omni: st });
        setTimeout(runOmniStep, 700);
        return;
      }
    }

    if (st.idx >= st.options.length) {
      st.phase = 'extras';
      st.extraIdx = 0;
      st.extraStep = 1;
      st.updatedAt = Date.now();
      await chrome.storage.local.set({ ssu_gssp_omni: st });
      window.SSUSelectorEngine.showStatusPill(`📚 Classes Complete (${st.totalCount || 0}) — હવે Dashboard/PFMS/Proposals ફેચ થઈ રહ્યા છે...`, 'info');
      setTimeout(runOmniStep, 600);
      return;
    }

    const opt = st.options[st.idx];
    const lbl = opt.text || opt.value;

    if (st.step === 1) {
      window.SSUSelectorEngine.showStatusPill(`📚 [${st.idx + 1}/${st.options.length}] Selecting ${lbl}...`, 'info');
      st.step = 2;
      st.updatedAt = Date.now();
      await chrome.storage.local.set({ ssu_gssp_omni: st });
      const dd = findClassDropdown(selectors);
      if (dd) {
        dd.value = opt.value;
        dd.dispatchEvent(new Event('change', { bubbles: true }));
        setTimeout(runOmniStep, 3500);
      } else {
        st.step = 1; st.idx++;
        st.updatedAt = Date.now();
        await chrome.storage.local.set({ ssu_gssp_omni: st });
        setTimeout(runOmniStep, 800);
      }
    } else if (st.step === 2) {
      window.SSUSelectorEngine.showStatusPill(`🔎 [${st.idx + 1}/${st.options.length}] Loading ${lbl}...`, 'info');
      st.step = 3;
      st.updatedAt = Date.now();
      await chrome.storage.local.set({ ssu_gssp_omni: st });
      if (triggerShowBtn(selectors)) {
        setTimeout(runOmniStep, 4800);
      } else {
        st.step = 1; st.idx++;
        st.updatedAt = Date.now();
        await chrome.storage.local.set({ ssu_gssp_omni: st });
        setTimeout(runOmniStep, 800);
      }
    } else if (st.step === 3) {
      const rows = scrapeGsspTable(selectors);
      rows.forEach((r) => { if (!r.stdClass) r.stdClass = lbl; });
      if (rows.length > 0) {
        st.totalCount = (st.totalCount || 0) + rows.length;
        await new Promise((res) => chrome.runtime.sendMessage(
          { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: rows, kpis: { totalRecords: st.totalCount } },
          () => res()
        ));
      }
      window.SSUSelectorEngine.showStatusPill(`✅ ${lbl}: ${rows.length} Students (Total: ${st.totalCount || 0})`, 'ok');
      st.idx++;
      st.step = 1;
      st.updatedAt = Date.now();
      await chrome.storage.local.set({ ssu_gssp_omni: st });
      setTimeout(runOmniStep, 1200);
    }
  }

  async function startOmniClassScrape(dd) {
    const options = Array.from(dd.options || [])
      .map((o) => ({ value: String(o.value || '').trim(), text: String(o.innerText || o.text || '').trim() }))
      .filter((o) => o.value && o.value !== '0' && !/select|all|--/i.test(o.text));
    if (options.length === 0) return false;
    await chrome.storage.local.set({
      ssu_gssp_omni: { active: true, options, idx: 0, step: 1, totalCount: 0, updatedAt: Date.now() }
    });
    await chrome.storage.local.remove(['ssu_gssp_omni_done', 'ssu_gssp_auto_start']);
    setTimeout(runOmniStep, 300);
    return true;
  }

  // Auto-resume Omni-Sync across ASP.NET postbacks or post-login redirect
  setTimeout(async () => {
    const store = await chrome.storage.local.get(['ssu_gssp_omni', 'ssu_gssp_auto_start']);
    const st = store.ssu_gssp_omni;
    if (st && st.active && (Date.now() - (st.updatedAt || 0) < 120000)) {
      runOmniStep();
      return;
    }
    const auto = store.ssu_gssp_auto_start;
    let autoActive = auto === true || (auto && auto.active && (Date.now() - (auto.startedAt || 0) < 600000));
    const hrefLower = window.location.href.toLowerCase();
    if (!autoActive && window.name === 'ssu_portal_win') {
      autoActive = true;
      await chrome.storage.local.set({ ssu_gssp_auto_start: { active: true, startedAt: Date.now() } });
    }
    if (hrefLower.includes('loginapp') || hrefLower.includes('sjedlogin') || hrefLower.includes('otplogin')) {
      window.SSUSelectorEngine.showStatusPill(
        autoActive ? '🔐 Login & OTP પૂર્ણ કરો — પછી ઓટોમેટિક Sync શરૂ થશે!' : '🔐 GSSP Login & OTP પૂર્ણ કરો (Bot Ready)',
        'warn'
      );
      return;
    }
    if (hrefLower.includes('errorpage.aspx')) {
      window.SSUSelectorEngine.showStatusPill('⚠️ GSSP Session પૂર્ણ થયું — ફરી Login કરો!', 'warn');
      return;
    }
    if (hrefLower.includes('changefinancialyear')) {
      window.SSUSelectorEngine.showStatusPill(
        autoActive ? '📅 Financial Year પસંદ કરીને OK દબાવો — પછી ઓટોમેટિક Sync શરૂ થશે!' : '📅 Financial Year પસંદ કરીને OK દબાવો',
        'warn'
      );
      return;
    }
    if (autoActive) {
      if (!hrefLower.includes('studentdatashow')) {
        window.SSUSelectorEngine.showStatusPill('🤖 Login થઈ ગયું! આપમેળે School Student Data ખોલીને બધા ક્લાસ Sync કરી રહ્યો છું...', 'info');
        navigateViaGsspMenu('ctl00$Id60667666766', /^school\s*student\s*data$/i, 'https://gssp.gujarat.gov.in/sjedapp/studentdatashow.aspx');
        return;
      }
      const cfg = await getConfig();
      const selectors = cfg.selectors || {};
      let tries = 0;
      const waitForClassDd = async () => {
        const dd = findClassDropdown(selectors);
        if (dd) {
          await startOmniClassScrape(dd);
          return;
        }
        tries++;
        if (tries < 12) setTimeout(waitForClassDd, 500);
        else window.SSUSelectorEngine.showStatusPill('⚠️ Class Dropdown મળ્યું નથી — પેજ રિફ્રેશ કરો.', 'err');
      };
      waitForClassDd();
    }
  }, 1000);

  function checkAuthWaitPage(hrefLower, actionLabel = 'Sync') {
    if (hrefLower.includes('loginapp') || hrefLower.includes('sjedlogin') || hrefLower.includes('otplogin')) {
      window.SSUSelectorEngine.showStatusPill(`🔐 Login & OTP પૂર્ણ કરો — પછી ઓટોમેટિક ${actionLabel} શરૂ થશે!`, 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Waiting for user login...' };
    }
    if (hrefLower.includes('errorpage.aspx')) {
      window.SSUSelectorEngine.showStatusPill(`⚠️ GSSP Session પૂર્ણ થયું — ફરી Login કરો!`, 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'GSSP session expired (errorpage.aspx). Please login again.' };
    }
    if (hrefLower.includes('changefinancialyear')) {
      window.SSUSelectorEngine.showStatusPill(`📅 Financial Year પસંદ કરીને OK દબાવો — પછી ઓટોમેટિક ${actionLabel} શરૂ થશે!`, 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Waiting for Financial Year selection...' };
    }
    return null;
  }

  let _gsspScrapeLock = false;

  async function handleScrape(msg = {}) {
    if (_gsspScrapeLock) {
      return { ok: false, omniRunning: true, portalId: PORTAL_ID, error: 'Scrape already in progress...' };
    }
    _gsspScrapeLock = true;
    try {
      return await _handleScrapeInner(msg);
    } finally {
      _gsspScrapeLock = false;
    }
  }

  async function _handleScrapeInner(msg = {}) {
    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const hrefLower = window.location.href.toLowerCase();

    const authWait = checkAuthWaitPage(hrefLower, 'Sync');
    if (authWait) return authWait;

    const omniStore = await chrome.storage.local.get(['ssu_gssp_omni', 'ssu_gssp_omni_done']);
    if (omniStore.ssu_gssp_omni_done && (Date.now() - omniStore.ssu_gssp_omni_done.at < 20000)) {
      const done = omniStore.ssu_gssp_omni_done;
      await chrome.storage.local.remove('ssu_gssp_omni_done');
      return { ok: true, portalId: PORTAL_ID, count: done.count, mode: `Omni (${done.classes} Classes + ${done.extrasSynced || 0} Reports)` };
    }
    if (omniStore.ssu_gssp_omni?.active) {
      const isFresh = (Date.now() - (omniStore.ssu_gssp_omni.updatedAt || 0)) < 120000;
      if (isFresh && (hrefLower.includes('studentdatashow') || omniStore.ssu_gssp_omni.phase === 'extras')) {
        return { ok: false, omniRunning: true, portalId: PORTAL_ID, error: 'Omni-Sync is scraping all classes & reports automatically...' };
      }
      await chrome.storage.local.remove('ssu_gssp_omni');
    }

    const kpis = scrapeDashboardKpis();
    const students = scrapeGsspTable(selectors);
    const classDd = findClassDropdown(selectors);

    if (classDd && hrefLower.includes('studentdatashow')) {
      const started = await startOmniClassScrape(classDd);
      if (started) {
        return { ok: false, omniRunning: true, portalId: PORTAL_ID, error: 'Started Omni-Sync across all classes...' };
      }
    }

    if (msg.autoNavigate !== false && !hrefLower.includes('studentdatashow')) {
      if (kpis) chrome.runtime.sendMessage({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: [], kpis });
      window.SSUSelectorEngine.showStatusPill('🤖 Login થઈ ગયું! આપમેળે School Student Data ખોલીને બધા ક્લાસ Sync કરી રહ્યો છું...', 'info');
      await chrome.storage.local.set({ ssu_gssp_auto_start: true });
      navigateViaGsspMenu('ctl00$Id60667666766', /^school\s*student\s*data$/i, 'https://gssp.gujarat.gov.in/sjedapp/studentdatashow.aspx');
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Navigating to Student Data Show...' };
    }

    if (kpis && students.length === 0) {
      // Save KPIs immediately, but keep waiting until user opens Reports (studentdatashow.aspx)
      chrome.runtime.sendMessage({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: [], kpis });
      window.SSUSelectorEngine.showStatusPill('📊 KPIs Saved! હવે Reports -> Student Data Show ખોલો...', 'info');
      return {
        ok: false,
        waitingForReports: true,
        portalId: PORTAL_ID,
        error: 'Dashboard KPIs saved. Open Reports -> Student Data Show to fetch all 29-column student rows.'
      };
    }

    if (students.length === 0) {
      return {
        ok: false,
        portalId: PORTAL_ID,
        error: 'No student rows found. Open Reports -> Student Data Show first.'
      };
    }

    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: 'SSU_STORE_PORTAL_DATA',
          portalId: PORTAL_ID,
          students,
          kpis: kpis || { totalRecords: students.length }
        },
        (res) => resolve({
          ok: Boolean(res?.ok),
          portalId: PORTAL_ID,
          count: students.length,
          mode: kpis ? 'KPI + Table' : 'Table'
        })
      );
    });
  }

  function clickGsspSaveOrNext(exactId = null) {
    if (exactId) {
      const exactBtn = document.getElementById(exactId) || document.querySelector(`input[name*="${exactId.replace(/_/g, '$')}"]`);
      if (exactBtn && !exactBtn.disabled) { exactBtn.click(); return true; }
    }
    const btns = Array.from(document.querySelectorAll('input[type="submit"], input[type="button"], button, a.btn')).filter(
      (b) => b.getBoundingClientRect().height > 0 && !b.disabled
    );
    const saveNext = btns.find((b) => /save\s*(&|and)?\s*next|update\s*(&|and)?\s*next|btnupdate|btnsave/i.test(b.value || b.innerText || b.id || ''));
    if (saveNext) { saveNext.click(); return true; }
    const fallback = btns.find((b) => /^(save|update|next)$/i.test((b.value || b.innerText || '').trim()));
    if (fallback) { fallback.click(); return true; }
    return false;
  }

  async function handleAutoFill(msg = {}) {
    const hrefLower = window.location.href.toLowerCase();
    const authWait = checkAuthWaitPage(hrefLower, 'Auto-Fill');
    if (authWait) return authWait;

    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const rules = cfg.rules || { requireAadhaarVerified: true, rationMandatoryCategories: ['SC'], blockPushIfRuleFails: true };
    const stored = await chrome.storage.local.get(['ssu_master_students', 'ssu_active_student_idx', 'ssu_gssp_push_state']);
    const list = stored.ssu_master_students || [];
    if (list.length === 0) {
      return { ok: false, fatalError: true, error: 'Master student list is empty.' };
    }
    const idx = Number.isInteger(msg.studentIdx) ? msg.studentIdx : (stored.ssu_active_student_idx || 0);
    const E = window.SSUSelectorEngine;
    const rawStu = list[idx] || list[0];
    const stu = E.resolveStudentIdentity(rawStu);

    // Dynamic GSSP Eligibility & Mandatory Rule Gate (Loaded from config/portals.json)
    if (rules.blockPushIfRuleFails !== false) {
      if (rules.requireAadhaarVerified && stu.aadharStatus && !E.isVerifiedStatus(stu.aadharStatus)) {
        const msgErr = `⛔ GSSP Rule: ${stu.name || 'Student'} નો Aadhaar Status '${stu.aadharStatus}' છે — Tab 2 થી આગળ નહીં વધી શકાય!`;
        E.showStatusPill(msgErr, 'err');
        return { ok: false, ruleBlocked: true, blockedByRule: true, error: msgErr };
      }
      const catUpper = `${stu.category || ''} ${stu.caste || ''}`.toUpperCase();
      const rationReq = (rules.rationMandatoryCategories || ['SC']).some((c) => new RegExp(`\\b${c}\\b`, 'i').test(catUpper));
      const rationVal = String(stu.newRation || stu.ration || '').trim();
      if (rationReq && !rationVal) {
        const msgErr = `⛔ GSSP Rule: ${stu.name || 'Student'} (SC) માટે Ration Card નંબર ફરજિયાત છે!`;
        E.showStatusPill(msgErr, 'err');
        return { ok: false, ruleBlocked: true, blockedByRule: true, error: msgErr };
      }
    }

    const activeTabEl = document.querySelector('.ajax__tab_active');
    const currentScreen = activeTabEl ? activeTabEl.innerText.trim().toLowerCase() : '';

    // 1. If not on Student List or Student Entry Form, auto-navigate to studentdatashow.aspx
    if (!activeTabEl && !hrefLower.includes('studentdatashow')) {
      E.showStatusPill(`🚀 ${stu.name || 'Student'} માટે School Student Data ખોલી રહ્યા છીએ...`, 'info');
      navigateViaGsspMenu('ctl00$Id60667666766', /^school\s*student\s*data$/i, 'https://gssp.gujarat.gov.in/sjedapp/studentdatashow.aspx');
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Navigating to Student Data Show...' };
    }

    // 2. On studentdatashow.aspx: select class, click Show, search SSA Code, click Edit
    if (!activeTabEl && hrefLower.includes('studentdatashow')) {
      const ssaCode = String(stu.ssaCode || rawStu.ssa || '').replace(/\D/g, '');
      const pushState = stored.ssu_gssp_push_state || {};
      const foundRow = ssaCode ? Array.from(document.querySelectorAll('tr')).find((r) => r.innerText.includes(ssaCode)) : null;

      if (foundRow) {
        const editBtn = Array.from(foundRow.querySelectorAll('a, input, button')).find((b) => /edit/i.test(b.innerText || b.value || b.id || '') && !/del/i.test(b.id || ''));
        if (editBtn) {
          E.showStatusPill(`✏️ ${stu.name || ssaCode} મળ્યો — Editor ખોલી રહ્યા છીએ...`, 'info');
          await chrome.storage.local.remove('ssu_gssp_push_state');
          editBtn.click();
          return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening student editor...' };
        }
      }

      const classDd = findClassDropdown(selectors);
      const targetClassRaw = String(stu.stdClass || rawStu.stdClass || '').toLowerCase().trim();
      if (classDd && targetClassRaw && pushState.classSelected !== ssaCode) {
        const targetOpt = Array.from(classDd.options || []).find((opt) => {
          const t = (opt.text || '').toLowerCase().trim();
          if (targetClassRaw === 'bv' || targetClassRaw.includes('bal')) return t.includes('bal');
          const oNum = t.match(/\d+/), tNum = targetClassRaw.match(/\d+/);
          return oNum && tNum && parseInt(oNum[0], 10) === parseInt(tNum[0], 10);
        });
        if (targetOpt && classDd.value !== targetOpt.value) {
          E.showStatusPill(`📚 Class ${stu.stdClass} પસંદ કરી રહ્યા છીએ...`, 'info');
          await chrome.storage.local.set({ ssu_gssp_push_state: { classSelected: ssaCode, shown: false } });
          classDd.value = targetOpt.value;
          classDd.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Selecting student class...' };
        }
      }

      if (pushState.shown !== ssaCode) {
        E.showStatusPill(`🔎 ${stu.name || 'Student'} શોધવા Show દબાવી રહ્યા છીએ...`, 'info');
        await chrome.storage.local.set({ ssu_gssp_push_state: { classSelected: ssaCode, shown: ssaCode } });
        if (triggerShowBtn(selectors)) {
          return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Loading class student list...' };
        }
      }

      const searchBox = document.querySelector('input[type="search"], input[placeholder*="Search" i]');
      if (searchBox && ssaCode && searchBox.value !== ssaCode) {
        E.setInputValue(searchBox, ssaCode);
        await chrome.storage.local.set({ ssu_gssp_push_state: { classSelected: ssaCode, shown: ssaCode, searchTries: 1 } });
        return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Filtering by SSA Code...' };
      }

      if ((pushState.searchTries || 0) >= 1) {
        E.showStatusPill(`🆕 SSA ${ssaCode || stu.name} GSSP માં નથી — Student Entry New ખોલી રહ્યા છીએ...`, 'info');
        await chrome.storage.local.remove('ssu_gssp_push_state');
        const newLink = Array.from(document.querySelectorAll('#NavbarMainUl a, nav a')).find((a) =>
          (a.href || '').includes('ctl00$Id78321309') || /student\s*entry\s*new/i.test(a.innerText || '')
        );
        if (newLink) { newLink.click(); return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening Student Entry New...' }; }
        if (typeof window.__doPostBack === 'function') {
          window.__doPostBack('ctl00$Id78321309', '');
          return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening Student Entry New...' };
        }
      }

      await chrome.storage.local.set({ ssu_gssp_push_state: { classSelected: ssaCode, shown: ssaCode, searchTries: (pushState.searchTries || 0) + 1 } });
      return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: `Searching for SSA ${ssaCode || stu.name}...` };
    }

    // 3. Inside PreMatricStudentEntry.aspx (6-Tab AjaxTabContainer)
    const botStatus = sessionStorage.getItem('gssp_bot_status');
    if (botStatus === 'ERROR') {
      const errMsg = sessionStorage.getItem('gssp_bot_error_msg') || 'Portal Alert Error';
      sessionStorage.removeItem('gssp_bot_status');
      sessionStorage.removeItem('gssp_bot_error_msg');
      return { ok: false, fatalError: true, error: errMsg };
    }

    if (currentScreen.includes('save application') && currentScreen.includes('(done)')) {
      return { ok: true, autoDone: true, msg: `✅ ${stu.name || 'Student'} Application Already Saved!` };
    }
    if (currentScreen && currentScreen.includes('(done)')) {
      const firstPending = Array.from(document.querySelectorAll('.ajax__tab_tab')).find((t) => (t.innerText || '').toLowerCase().includes('(pending)'));
      if (firstPending) {
        E.showStatusPill(`⏭️ Tab Done — [${firstPending.innerText.split('(')[0].trim()}] પર જઈ રહ્યા છીએ...`, 'info');
        firstPending.click();
        return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Switching to next pending tab...' };
      }
      return { ok: true, autoDone: true, msg: `✅ ${stu.name || 'Student'} All Tabs Done!` };
    }

    let filled = 0;
    const parts = String(stu.name || '').trim().split(/\s+/);
    const firstName = parts[0] || '';
    const lastName = parts.length > 2 ? parts[1] : '';
    const surname = parts.length > 1 ? parts[parts.length - 1] : '';

    const aadharLocked = E.isVerifiedStatus(stu.aadharStatus);
    const liveAcntVerify = (document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_lblIsAcntVerifyValue')?.innerText || '').trim();
    const bankLocked = E.isVerifiedStatus(stu.pfmsStatus) || E.isVerifiedStatus(stu.accStatus) || /valid\s*and\s*verify/i.test(liveAcntVerify);
    const workDays = parseFloat(rawStu.workDays || stu.workDays || '');
    const presDays = parseFloat(rawStu.presDays || stu.presDays || '');
    const calcAtt = (workDays > 0 && presDays >= 0 && presDays <= workDays) ? ((presDays / workDays) * 100).toFixed(2) : (rawStu.attPerc || '');

    const bankHolderEl =
      document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtnameasbank') ||
      document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlbankdetails_txtNameAsPerBank');
    const portalBankActualName = (document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_lblStuNmeAsPerBnk')?.innerText || '').trim();
    const portalHolderVal = bankHolderEl ? String(bankHolderEl.value || '').trim() : '';
    const explicitHolder = String(rawStu.newHolderName || stu.bankHolder || '').trim();
    const resolvedBankHolder = explicitHolder || portalBankActualName || portalHolderVal || String(stu.aadharName || stu.name || '').trim();
    if (!bankLocked && currentScreen.includes('bank detail')) {
      if (!explicitHolder && !portalBankActualName && !portalHolderVal && resolvedBankHolder) {
        E.showStatusPill('⚠️ Bank Holder Name ખૂટતું હોવાથી Aadhaar/Student Name ભર્યું છે!', 'warn');
      } else if (!resolvedBankHolder) {
        return { ok: false, ruleBlocked: true, error: `⛔ ${stu.name || 'Student'} માટે Bank Account Holder Name ખૂટે છે!` };
      }
    }

    const fieldPairs = [
      // Tab 1: Student Basic
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_txtUniqueCode', stu.ssaCode],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_txtFirstName', firstName],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_txtLastName', lastName || stu.fatherName],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_txtSurname', surname],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_txtStdntMotherNm', stu.motherName],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_txtDOB', stu.dob],
      // Tab 2: Student Details
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_txtFamilyIncome', rawStu.newIncome || stu.income],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_txtmobileno', rawStu.newMobile || stu.mobile],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_txtEmailId', rawStu.newEmail || stu.email],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_txtnoofworkingday', rawStu.workDays || stu.workDays],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_txtnoofpresentday', rawStu.presDays || stu.presDays],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_txtattendance', calcAtt],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_txtPreviousPercentage', rawStu.prevPerc || stu.prevPerc],
      // Tab 3: Aadhar & Ration Details
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_txtNameAsPerAadhar', aadharLocked ? '' : stu.aadharName],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_txtnameasperAadhar', aadharLocked ? '' : stu.aadharName],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_txtUID', aadharLocked ? '' : stu.aadharNo],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_txtmemberNo', stu.newRation || stu.ration],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_txtRationCardNo', stu.newRation || stu.ration],
      // Tab 5: Bank Details
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlbankdetails_txtifsccode', bankLocked ? '' : stu.bankIfsc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlbankdetails_txtaccountno', bankLocked ? '' : stu.bankAcc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlbankdetails_txtNameAsPerBank', bankLocked ? '' : resolvedBankHolder],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtIFSCCd', bankLocked ? '' : stu.bankIfsc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtBankAccountNumber', bankLocked ? '' : stu.bankAcc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtConfrimBankAccountNumber', bankLocked ? '' : stu.bankAcc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtnameasbank', bankLocked ? '' : resolvedBankHolder]
    ];

    for (const [id, val] of fieldPairs) {
      if (val && E.setInputValue(document.getElementById(id), val)) filled++;
    }

    // Tab 3: Compulsory Ration & Aadhaar Consents
    if (currentScreen.includes('aadhar') || currentScreen.includes('verification')) {
      const rationChk = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_checkboxration');
      if (rationChk && !rationChk.checked) {
        rationChk.click();
        return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Ticked Ration checkbox, waiting postback...' };
      }
      [
        'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_checkaadharconsent',
        'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_checkaadharconsentGuj',
        'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_chkpricipalconcern'
      ].forEach((cid) => {
        const c = document.getElementById(cid);
        if (c && !c.checked) c.click();
      });

      const pageText = document.body.innerText;
      const isAadharVerified = /Yes\s*\(\d{2}\/\d{2}\/\d{4}/i.test(pageText) || pageText.includes('Status Yes');
      if (!isAadharVerified) {
        const vBtn = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_btnGetDetail_UID');
        if (vBtn && !vBtn.disabled) {
          E.showStatusPill('🔄 Verifying Aadhaar UID...', 'info');
          vBtn.click();
          return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Verifying Aadhaar...' };
        }
      }
    }

    // Tab 5 (tbpnlBankDetails): Consents, IFSC Show Bank Details, As-Per-Profile Name
    if (currentScreen.includes('bank detail')) {
      [
        'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_chkvolantary',
        'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_chkbankaadharlink'
      ].forEach((cid) => {
        const c = document.getElementById(cid);
        if (c && !c.checked) c.click();
      });

      if (!bankLocked && stu.bankIfsc) {
        const showBankBtn =
          document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_btnshowbankdetails') ||
          document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlbankdetails_btnGetDetail_IFSC');
        const bankSel = document.getElementById('ddlbankPost');
        const branchSel = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_ddlBankBranchName');
        const bankLoaded = (bankSel && bankSel.value && bankSel.value !== '0') || (branchSel && branchSel.value && branchSel.value !== '0');
        if (showBankBtn && !showBankBtn.disabled && !bankLoaded) {
          E.showStatusPill('🏦 IFSC પરથી Bank Details લાવી રહ્યા છીએ...', 'info');
          showBankBtn.click();
          return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Fetching Bank Details...' };
        }
      }

      // If Holder Name still empty on portal and no explicit holder name, try "As Per Profile" checkbox
      const chkAsProfile = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_chknameasbank');
      if (!bankLocked && !explicitHolder && !portalHolderVal && chkAsProfile && !chkAsProfile.checked) {
        chkAsProfile.click();
      }
    }

    // Tab 6: Final Save Application
    if (currentScreen.includes('save application') || currentScreen.includes('final')) {
      const newEntryBtn = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlfinalsave_btnnewentryfinalsave');
      if (newEntryBtn && newEntryBtn.offsetParent !== null) {
        return { ok: true, autoDone: true, msg: `✅ ${stu.name || 'Student'} Application Saved!` };
      }
      const finalChk = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlfinalsave_chkfinalsave');
      if (finalChk && !finalChk.checked) {
        finalChk.checked = true;
        finalChk.dispatchEvent(new Event('click', { bubbles: true }));
        finalChk.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (msg.autoSave) {
        const subBtn = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlfinalsave_btnSubmit');
        if (subBtn) {
          subBtn.disabled = false;
          subBtn.removeAttribute('disabled');
          E.showStatusPill('💾 Confirming Final Save...', 'info');
          subBtn.click();
          return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Submitting Final Save...' };
        }
      }
    }

    // Universal Cascading Dropdowns across GSSP Tabs (Exact Live IDs + Postback Cascading)
    const fatherOccTypeVal = rawStu.fatherOccType || (stu.occupation ? 'Defined Occupation' : '');
    const motherOccTypeVal = rawStu.motherOccType || (rawStu.motherOcc || stu.motherOccupation ? 'Defined Occupation' : '');
    const mapGsspCat = (c) => {
      const up = String(c || '').trim().toUpperCase();
      if (up === 'OBC' || up.includes('SOCIO')) return 'SEBC';
      if (up === 'GEN' || up === 'OPEN' || up === 'UR') return 'General';
      return c || '';
    };
    const dropdownRules = [
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlGender', 'select[id*="ddlGender"]'], labelPattern: /gender/i, value: stu.gender },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlStd', 'select[id*="ddlStd"]', 'select[id*="ddlClass"]'], labelPattern: /standard|class/i, value: stu.stdClass },
      // Tab 2 (tbpnlFamilyDetails): Category -> Sub-Caste + Father/Mother Occupation Type -> Occupation
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlCaste', '#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlCategory'], labelPattern: /category/i, value: mapGsspCat(stu.category) },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlSubCaste', '#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlCaste'], labelPattern: /sub\s*caste|caste/i, value: stu.caste },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlfatherOccupation'], labelPattern: /father.*occupation\s*type/i, value: fatherOccTypeVal },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlOccupationType'], labelPattern: /father.*occupation$/i, value: rawStu.fatherOcc || stu.occupation },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlmotherOccupation'], labelPattern: /mother.*occupation\s*type/i, value: motherOccTypeVal },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlmotherOccupationType'], labelPattern: /mother.*occupation$/i, value: rawStu.motherOcc || stu.motherOccupation || (motherOccTypeVal ? 'HouseWife' : '') },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlHosteller', 'select[id*="Hostel"]'], labelPattern: /hostel/i, value: stu.hostelType },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlDistrict', 'select[id*="ddlDistrict"]'], labelPattern: /district/i, value: stu.district },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlTaluka', 'select[id*="ddlTaluka"]'], labelPattern: /taluka|block/i, value: stu.taluka },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlVillage', 'select[id*="ddlVillage"]'], labelPattern: /village|habitation/i, value: stu.village || stu.habitation },
      // Tab 5 (tbpnlBankDetails): Static #ddlbankPost + ddlBankBranchName
      { selectors: ['#ddlbankPost', 'select[id*="ddlbankPost"]', 'select[id*="ddlBank"]'], labelPattern: /bank\s*name/i, value: bankLocked ? '' : stu.bankName },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_ddlBankBranchName'], labelPattern: /branch\s*name/i, value: bankLocked ? '' : (stu.bankBranch || rawStu.newBranchName) }
    ];
    filled += await E.fillDropdownsByRules(dropdownRules, 900);

    if (msg.autoSave && currentScreen) {
      let saveId = null;
      if (currentScreen.includes('student detail')) saveId = 'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_btnSaveStudentdetails';
      else if (currentScreen.includes('aadhar') || currentScreen.includes('verification')) saveId = 'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_btnsaveaadhardetails';
      else if (currentScreen.includes('bank detail')) saveId = 'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_btnsavebankdetails';
      if (clickGsspSaveOrNext(saveId)) {
        E.showStatusPill(`💾 [${currentScreen.toUpperCase()}] Saved ${filled} fields — Moving Next...`, 'info');
        return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: `Advancing from ${currentScreen}...` };
      }
    }

    return { ok: true, msg: `GSSP Auto-Fill updated ${filled} fields (text + dropdowns) for ${stu.name || 'student'}.` };
  }

  async function handleScrapeDropdowns() {
    const schema = window.SSUSelectorEngine.scrapeAllSelects(PORTAL_ID);
    if (!schema.selects.length) {
      return { ok: false, portalId: PORTAL_ID, error: 'No dropdowns found on this page. Open Student Entry form first.' };
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_DROPDOWNS', portalId: PORTAL_ID, schema },
        (res) => resolve({
          ok: Boolean(res?.ok),
          portalId: PORTAL_ID,
          count: res?.count || schema.count,
          addedFields: res?.addedFields || 0,
          addedOptions: res?.addedOptions || 0,
          schema
        })
      );
    });
  }

  // Self-Learning Dropdown Harvester: auto-captures any new <select> options on form pages
  setTimeout(() => {
    const hrefLower = window.location.href.toLowerCase();
    if (hrefLower.includes('prematricstudententry') || hrefLower.includes('studentdatashow') || document.querySelectorAll('select').length >= 2) {
      handleScrapeDropdowns().then((r) => {
        if (r && (r.addedFields > 0 || r.addedOptions > 0) && window.SSUSelectorEngine?.showStatusPill) {
          window.SSUSelectorEngine.showStatusPill(`🎛️ Auto-Learned +${r.addedOptions} New Dropdown Options!`, 'ok');
        }
      }).catch(() => {});
    }
  }, 1800);

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.action === 'SSU_STATUS_PILL') {
      window.SSUSelectorEngine.showStatusPill(msg.text || '', msg.tone || 'info');
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.action === 'SSU_QUEUE_BAR') {
      window.SSUSelectorEngine.showQueueBar(msg);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.action === 'SSU_SCRAPE') {
      handleScrape(msg).then(sendResponse).catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
      return true;
    }
    if (msg?.action === 'SSU_SCRAPE_DROPDOWNS') {
      handleScrapeDropdowns().then(sendResponse).catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
      return true;
    }
    if (msg?.action === 'SSU_AUTOFILL') {
      handleAutoFill(msg).then(sendResponse).catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
      return true;
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill }));
  } else {
    window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill });
  }
})();
