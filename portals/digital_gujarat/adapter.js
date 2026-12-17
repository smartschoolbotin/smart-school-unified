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
      chrome.runtime.sendMessage({ type: 'SSU_GET_CONFIG' }, (res) => {
        resolve(res?.config?.portals?.[PORTAL_ID] || {});
      });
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
    return {
      totalStudents: readNum('btnStuCount'),
      entrySaved: readNum('btnEntrySaved'),
      aadharVerified: readNum('btnAadharVerified'),
      npciVerified: readNum('btnNPCIVerified'),
      paymentDone: readNum('btnPaymentDone'),
      paymentPending: readNum('btnPaymentPending')
    };
  }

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

    if (st.idx >= st.options.length) {
      await chrome.storage.local.set({
        ssu_gssp_omni: { active: false },
        ssu_gssp_omni_done: { count: st.totalCount || 0, classes: st.options.length, at: Date.now() }
      });
      await chrome.storage.local.remove('ssu_gssp_auto_start');
      window.SSUSelectorEngine.showStatusPill(`🎉 Omni-Sync Complete: ${st.totalCount || 0} Students (${st.options.length} Classes)!`, 'ok');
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
    if (st && st.active && (Date.now() - (st.updatedAt || 0) < 35000)) {
      runOmniStep();
      return;
    }
    const auto = store.ssu_gssp_auto_start;
    const autoActive = auto === true || (auto && auto.active && (Date.now() - (auto.startedAt || 0) < 600000));
    if (autoActive) {
      const hrefLower = window.location.href.toLowerCase();
      if (hrefLower.includes('loginapp') || hrefLower.includes('sjedlogin') || hrefLower.includes('otplogin')) {
        window.SSUSelectorEngine.showStatusPill('🔐 Login & OTP પૂર્ણ કરો — પછી ઓટોમેટિક Sync શરૂ થશે!', 'warn');
        return;
      }
      if (hrefLower.includes('changefinancialyear')) {
        window.SSUSelectorEngine.showStatusPill('📅 Financial Year પસંદ કરીને OK દબાવો — પછી ઓટોમેટિક Sync શરૂ થશે!', 'warn');
        return;
      }
      if (!hrefLower.includes('studentdatashow')) {
        window.SSUSelectorEngine.showStatusPill('🚀 Login Detected! Opening Student Data Show...', 'info');
        window.location.href = 'https://gssp.gujarat.gov.in/sjedapp/studentdatashow.aspx';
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
    if (hrefLower.includes('changefinancialyear')) {
      window.SSUSelectorEngine.showStatusPill(`📅 Financial Year પસંદ કરીને OK દબાવો — પછી ઓટોમેટિક ${actionLabel} શરૂ થશે!`, 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Waiting for Financial Year selection...' };
    }
    return null;
  }

  async function handleScrape(msg = {}) {
    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const hrefLower = window.location.href.toLowerCase();

    const authWait = checkAuthWaitPage(hrefLower, 'Sync');
    if (authWait) return authWait;

    const omniStore = await chrome.storage.local.get(['ssu_gssp_omni', 'ssu_gssp_omni_done']);
    if (omniStore.ssu_gssp_omni_done && (Date.now() - omniStore.ssu_gssp_omni_done.at < 20000)) {
      const done = omniStore.ssu_gssp_omni_done;
      await chrome.storage.local.remove('ssu_gssp_omni_done');
      return { ok: true, portalId: PORTAL_ID, count: done.count, mode: `Omni (${done.classes} Classes)` };
    }
    if (omniStore.ssu_gssp_omni?.active) {
      const isFresh = (Date.now() - (omniStore.ssu_gssp_omni.updatedAt || 0)) < 35000;
      if (isFresh && hrefLower.includes('studentdatashow')) {
        return { ok: false, omniRunning: true, portalId: PORTAL_ID, error: 'Omni-Sync is scraping all classes automatically...' };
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
      window.SSUSelectorEngine.showStatusPill('🚀 Login Detected! Opening Student Data Show...', 'info');
      await chrome.storage.local.set({ ssu_gssp_auto_start: true });
      window.location.href = 'https://gssp.gujarat.gov.in/sjedapp/studentdatashow.aspx';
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
      E.showStatusPill(`🚀 ${stu.name || 'Student'} માટે Student Data Show ખોલી રહ્યા છીએ...`, 'info');
      window.location.href = 'https://gssp.gujarat.gov.in/sjedapp/studentdatashow.aspx';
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
        return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Filtering by SSA Code...' };
      }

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
    const bankLocked = E.isVerifiedStatus(stu.pfmsStatus) || E.isVerifiedStatus(stu.accStatus);
    const workDays = parseFloat(rawStu.workDays || stu.workDays || '');
    const presDays = parseFloat(rawStu.presDays || stu.presDays || '');
    const calcAtt = (workDays > 0 && presDays >= 0 && presDays <= workDays) ? ((presDays / workDays) * 100).toFixed(2) : (rawStu.attPerc || '');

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
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlbankdetails_txtNameAsPerBank', bankLocked ? '' : (stu.bankHolder || stu.name)],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtIFSCCd', bankLocked ? '' : stu.bankIfsc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtBankAccountNumber', bankLocked ? '' : stu.bankAcc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtConfrimBankAccountNumber', bankLocked ? '' : stu.bankAcc],
      ['ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_txtnameasbank', bankLocked ? '' : (stu.bankHolder || stu.name)]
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

    // Tab 5: Click Show Bank Details if IFSC filled & bank branch not yet loaded
    if (currentScreen.includes('bank detail') && !bankLocked && stu.bankIfsc) {
      const showBankBtn = document.getElementById('ctl00_ContentPlaceHolder1_TabContainer1_tbpnlbankdetails_btnGetDetail_IFSC');
      const bankBranchLbl = document.querySelector('[id*="tbpnlbankdetails"][id*="Branch" i], [id*="tbpnlbankdetails"][id*="BankName" i]');
      if (showBankBtn && !showBankBtn.disabled && (!bankBranchLbl || !(bankBranchLbl.value || bankBranchLbl.innerText || '').trim())) {
        E.showStatusPill('🏦 Fetching Bank Details by IFSC...', 'info');
        showBankBtn.click();
        return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Fetching Bank Details...' };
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

    // Universal Cascading Dropdowns across GSSP Tabs (ID + Smart Label Fallback)
    const dropdownRules = [
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlGender', 'select[id*="ddlGender"]'], labelPattern: /gender/i, value: stu.gender },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlCategory', 'select[id*="ddlCategory"]'], labelPattern: /category/i, value: stu.category },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlCaste', 'select[id*="ddlCaste"]'], labelPattern: /caste/i, value: stu.caste },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlStudentBasic_ddlStd', 'select[id*="ddlStd"]', 'select[id*="ddlClass"]'], labelPattern: /standard|class/i, value: stu.stdClass },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlHosteller', 'select[id*="Hostel"]'], labelPattern: /hostel/i, value: stu.hostelType },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlDistrict', 'select[id*="ddlDistrict"]'], labelPattern: /district/i, value: stu.district },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlTaluka', 'select[id*="ddlTaluka"]'], labelPattern: /taluka|block/i, value: stu.taluka },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_ddlVillage', 'select[id*="ddlVillage"]'], labelPattern: /village|habitation/i, value: stu.village || stu.habitation },
      { selectors: ['#ctl00_ContentPlaceHolder1_TabContainer1_tbpnlBankDetails_ddlBankName', 'select[id*="ddlBank"]'], labelPattern: /bank\s*name|ddlbank/i, value: bankLocked ? '' : stu.bankName }
    ];
    filled += await E.fillDropdownsByRules(dropdownRules, 650);

    if (msg.autoSave && currentScreen) {
      let saveId = null;
      if (currentScreen.includes('student detail')) saveId = 'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlFamilyDetails_btnSaveStudentdetails';
      else if (currentScreen.includes('aadhar') || currentScreen.includes('verification')) saveId = 'ctl00_ContentPlaceHolder1_TabContainer1_tbpnlAadhardetails_btnsaveaadhardetails';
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
        (res) => resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: schema.count, schema })
      );
    });
  }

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
      handleScrape(msg).then(sendResponse);
      return true;
    }
    if (msg?.action === 'SSU_SCRAPE_DROPDOWNS') {
      handleScrapeDropdowns().then(sendResponse);
      return true;
    }
    if (msg?.action === 'SSU_AUTOFILL') {
      handleAutoFill(msg).then(sendResponse);
      return true;
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill }));
  } else {
    window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill });
  }
})();
