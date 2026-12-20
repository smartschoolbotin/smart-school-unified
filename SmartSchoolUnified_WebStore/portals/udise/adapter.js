/**
 * UDISE+ PAN-India Portal Adapter (Phase 2: Turbo JSON Sync + DOM Fallback + Teacher & Add/Edit Auto-Fill)
 * Supports SDMS (sdms.udiseplus.gov.in), Teacher Module (teacher.udiseplus.gov.in),
 * and Profile & Facilities (profile.udiseplus.gov.in).
 */
(function () {
  if (window.__SSU_UDISE_LOADED__) return;
  window.__SSU_UDISE_LOADED__ = true;

  const PORTAL_ID = 'udise';

  async function getConfig() {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve({}), 1500);
      try {
        chrome.runtime.sendMessage({ type: 'SSU_GET_CONFIG' }, (res) => {
          clearTimeout(t);
          if (chrome.runtime.lastError) { resolve({}); return; }
          resolve(res?.config?.portals?.[PORTAL_ID] || {});
        });
      } catch {
        clearTimeout(t);
        resolve({});
      }
    });
  }

  function extractSchoolIdFromUrl() {
    const m = window.location.href.match(/\/school\/(\d+)\//i);
    return m ? m[1] : '';
  }

  async function tryTurboJsonSync(schoolId) {
    if (!schoolId || !window.location.hostname.includes('sdms.udiseplus.gov.in')) return null;
    try {
      const fetchWithTimeout = (url, ms = 3500) => {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), ms);
        return fetch(url, { credentials: 'include', signal: ctrl.signal }).finally(() => clearTimeout(tid));
      };
      let stuRes = await fetchWithTimeout(`/p2/api/cy/students/all/${schoolId}`, 3000).catch(() => null);
      let apiPrefix = '/p2';
      if (!stuRes || !stuRes.ok) {
        stuRes = await fetchWithTimeout(`/g2/api/cy/students/all/${schoolId}`, 3000).catch(() => null);
        apiPrefix = '/g2';
      }
      if (!stuRes || !stuRes.ok) return null;
      const [enrRes, progRes, certRes] = await Promise.all([
        fetchWithTimeout(`${apiPrefix}/api/v2/school/total-enr/class-wise/${schoolId}`, 2500).catch(() => null),
        fetchWithTimeout(`${apiPrefix}/api/school/progression/status/${schoolId}`, 2500).catch(() => null),
        fetchWithTimeout(`${apiPrefix}/api/cy/certify/status/school/${schoolId}`, 2500).catch(() => null)
      ]);
      const stuJson = await stuRes.json();
      const rawArr = Array.isArray(stuJson) ? stuJson : (stuJson?.data || stuJson?.students || []);
      if (!Array.isArray(rawArr) || rawArr.length === 0) return null;

      const students = rawArr.map((r) => ({
        pen: String(r.studentPen || r.pen || r.nationalCode || '').trim(),
        name: String(r.studentName || r.name || '').trim(),
        fatherName: String(r.fatherName || '').trim(),
        motherName: String(r.motherName || '').trim(),
        dob: String(r.dob || '').trim(),
        gender: String(r.genderName || r.gender || '').trim(),
        stdClass: String(r.className || r.classId || r.class || '').trim(),
        section: String(r.sectionName || r.section || '').trim(),
        category: String(r.socCatDesc || r.socialCategory || r.category || '').trim(),
        aadharNo: String(r.uid || r.aadhaarNo || '').trim(),
        aadharName: String(r.aadhaarName || r.nameAsPerAadhaar || '').trim(),
        aadharStatus: String(r.aadhaarStatus || r.uidStatus || '').trim(),
        mbuStatus: String(r.mbuStatus || r.mbuDesc || '').trim(),
        apaarId: String(r.apaarId || r.apaarNo || '').trim(),
        apaarStatus: String(r.apaarStatus || '').trim(),
        bpl: String(r.bplYn || r.bpl || '').trim(),
        cwsn: String(r.cwsnYn || r.cwsn || '').trim(),
        mobile: String(r.primaryMobile || r.mobileNo || '').trim()
      })).filter((s) => s.pen || s.name);

      const enrJson = enrRes && enrRes.ok ? await enrRes.json().catch(() => null) : null;
      const progJson = progRes && progRes.ok ? await progRes.json().catch(() => null) : null;
      const certJson = certRes && certRes.ok ? await certRes.json().catch(() => null) : null;

      const rawHeaders = Array.from(new Set(rawArr.slice(0, 10).flatMap((obj) => Object.keys(obj || {}))));
      const rawRows = rawArr.map((obj) => rawHeaders.map((h) => String(obj?.[h] ?? '').trim()));

      const kpis = {
        totalRecords: students.length,
        source: 'turbo-json',
        classWise: enrJson?.data || enrJson || null,
        progressionStatus: progJson?.data?.status || progJson?.status || (progJson ? 'Checked' : ''),
        certifyStatus: certJson?.data?.certifyStatus || certJson?.data?.status || certJson?.status || (certJson ? 'Checked' : '')
      };

      return { students, kpis, rawHeaders, rawRows };
    } catch {
      return null;
    }
  }

  async function scrapeUdiseTeachers(schoolId) {
    let teachers = [];
    if (schoolId && window.location.hostname.includes('teacher.udiseplus.gov.in')) {
      try {
        const res = await fetch(`/teacher_module_backend/teacher/emp-staff/teacher-details/${schoolId}/1`, { credentials: 'include' });
        if (res.ok) {
          const json = await res.json();
          const arr = Array.isArray(json) ? json : (json?.data || json?.teachers || []);
          teachers = arr.map((t) => ({
            name: String(t.teacherName || t.name || '').trim(),
            email: String(t.email || '').trim(),
            mobile: String(t.mobile || t.mobileNo || '').trim(),
            role: String(t.designationName || t.designation || 'Teacher').trim(),
            subjects: String(t.mainSubjectTaught || t.subjects || '').trim(),
            classes: String(t.classesTaught || t.classes || '').trim(),
            teacherId: String(t.nationalCode || t.teacherCode || t.teacherId || '').trim()
          })).filter((t) => t.name);
        }
      } catch {
        // Fallback to DOM table below
      }
    }
    if (teachers.length === 0) {
      const table = document.querySelector('table');
      if (table) {
        Array.from(table.querySelectorAll('tbody tr')).forEach((tr) => {
          const tds = Array.from(tr.querySelectorAll('td')).map((td) => td.innerText.replace(/\s+/g, ' ').trim());
          if (tds.length >= 3 && tds[1]) {
            teachers.push({ name: tds[1], email: '', mobile: tds.find((x) => /^\d{10}$/.test(x)) || '', role: tds[2] || 'Teacher', subjects: '', classes: '', teacherId: tds[0] || '' });
          }
        });
      }
    }
    return teachers;
  }

  let _capturedRawArr = null;
  let _capturedJsonUploaded = false;
  let _lastOneViewClickAt = 0;
  let _lastYearClickAt = 0;
  window.addEventListener('message', (ev) => {
    if (ev.source === window && ev.data?.source === 'SSU_UDISE_MAIN' && ev.data?.action === 'CAPTURED_STUDENTS_JSON' && Array.isArray(ev.data.rows)) {
      _capturedRawArr = ev.data.rows;
    }
  });

  function mapUdiseRawArr(rawArr) {
    return rawArr.map((r) => ({
      pen: String(r.studentPen || r.pen || r.nationalCode || '').trim(),
      name: String(r.studentName || r.name || '').trim(),
      fatherName: String(r.fatherName || '').trim(),
      motherName: String(r.motherName || '').trim(),
      dob: String(r.dob || '').trim(),
      gender: String(r.genderName || r.gender || '').trim(),
      stdClass: String(r.className || r.classId || r.class || '').trim(),
      section: String(r.sectionName || r.section || '').trim(),
      category: String(r.socCatDesc || r.socialCategory || r.category || '').trim(),
      aadharNo: String(r.uid || r.aadhaarNo || '').trim(),
      aadharName: String(r.aadhaarName || r.nameAsPerAadhaar || '').trim(),
      aadharStatus: String(r.aadhaarStatus || r.uidStatus || '').trim(),
      mbuStatus: String(r.mbuStatus || r.mbuDesc || '').trim(),
      apaarId: String(r.apaarId || r.apaarNo || '').trim(),
      apaarStatus: String(r.apaarStatus || '').trim(),
      bpl: String(r.bplYn || r.bpl || '').trim(),
      cwsn: String(r.cwsnYn || r.cwsn || '').trim(),
      mobile: String(r.primaryMobile || r.mobileNo || '').trim()
    })).filter((s) => s.pen || s.name);
  }

  function safeRuntimeSend(payload, timeoutMs = 2500) {
    return new Promise((resolve) => {
      if (!chrome?.runtime?.id) { resolve(null); return; }
      let done = false;
      const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, timeoutMs);
      try {
        chrome.runtime.sendMessage(payload, (res) => {
          if (done) return;
          done = true;
          clearTimeout(t);
          if (chrome.runtime.lastError) { resolve(null); return; }
          resolve(res || null);
        });
      } catch {
        if (!done) { done = true; clearTimeout(t); resolve(null); }
      }
    });
  }

  function safeStorageGet(keys) {
    return new Promise((resolve) => {
      if (!chrome?.runtime?.id || !chrome?.storage?.local) { resolve({}); return; }
      try {
        chrome.storage.local.get(keys, (res) => {
          if (chrome.runtime.lastError) { resolve({}); return; }
          resolve(res || {});
        });
      } catch {
        resolve({});
      }
    });
  }

  function safeStorageSet(obj) {
    return new Promise((resolve) => {
      if (!chrome?.runtime?.id || !chrome?.storage?.local) { resolve(); return; }
      try {
        chrome.storage.local.set(obj, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  function safeStorageRemove(keys) {
    return new Promise((resolve) => {
      if (!chrome?.runtime?.id || !chrome?.storage?.local) { resolve(); return; }
      try {
        chrome.storage.local.remove(keys, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  function closeBlockingModal() {
    const dialogSelectors = [
      'mat-dialog-container button',
      '.modal button',
      '.modal-dialog button',
      '.modal-content button',
      '[role="dialog"] button',
      'button.btn-close'
    ];
    for (const sel of dialogSelectors) {
      const btns = Array.from(document.querySelectorAll(sel));
      const closeBtn = btns.find((b) => {
        const txt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
        return b.offsetParent !== null && (/^(close|ok|got it|dismiss)$/i.test(txt) || b.classList.contains('btn-close'));
      });
      if (closeBtn) {
        closeBtn.click();
        return true;
      }
    }
    return false;
  }

  function findBestTable(minCols, headerRegex) {
    const tables = Array.from(document.querySelectorAll('table')).filter((t) => t.querySelectorAll('tbody tr').length > 0);
    if (!tables.length) return null;
    const scored = tables.map((t) => {
      const hTxt = (t.querySelector('thead')?.innerText || t.querySelector('tr')?.innerText || '').replace(/\s+/g, ' ').trim();
      const firstRowCols = (t.querySelector('tbody tr')?.querySelectorAll('td') || []).length;
      const rows = t.querySelectorAll('tbody tr').length;
      let score = rows;
      if (firstRowCols < minCols) score -= 10000;
      if (headerRegex && headerRegex.test(hTxt)) score += 5000;
      if (/incomplete students/i.test(hTxt) && !/pen|aadhaar/i.test(hTxt)) score -= 5000;
      return { t, score, rows, firstRowCols };
    }).sort((a, b) => b.score - a.score);
    return scored[0] && scored[0].firstRowCols >= minCols ? scored[0].t : null;
  }

  function scrapeActiveStudentsTable() {
    const table = findBestTable(6, /pen|basic\s*details|aadhaar/i);
    if (!table) return [];
    const headerText = (table.querySelector('thead')?.innerText || '').toLowerCase();
    if (headerText.includes('incomplete students') && !headerText.includes('pen')) return [];
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    const students = [];

    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td'));
      if (cells.length < 6) continue;
      const basicText = cells[1]?.innerText || '';
      const penCellText = cells[2]?.innerText || '';
      const parentsText = cells[3]?.innerText || '';
      const addText = cells[4]?.innerText || '';
      const cwsnText = cells[5]?.innerText || '';
      const statusText = cells[6]?.innerText || '';
      const aadhaarText = cells[7]?.innerText || '';

      const penMatch = penCellText.match(/\b\d{11}\b/);
      const nameLine = basicText.split('\n').map((s) => s.trim()).filter(Boolean)[0] || '';
      const dobMatch = basicText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/);
      const genderMatch = basicText.match(/\b(Boy|Girl|Male|Female|Transgender)\b/i);
      const clsMatch = penCellText.match(/Class\s*[:\-]?\s*([A-Za-z0-9\/]+)/i);
      const secMatch = penCellText.match(/Section\s*[:\-]?\s*([A-Za-z0-9]+)/i);
      const mobMatch = addText.match(/\b[6-9]\d{9}\b/);
      const fatherMatch = parentsText.match(/Father\s*[:\-]?\s*([^\n]+)/i);
      const motherMatch = parentsText.match(/Mother\s*[:\-]?\s*([^\n]+)/i);
      const catMatch = addText.match(/\b(General|OBC|SEBC|SC|ST|EWS)\b/i);
      const apaarIdMatch = aadhaarText.match(/APAAR\s*(?:ID|No)?\s*[:\-]?\s*(\d{12})/i);

      if (!nameLine && !penMatch) continue;
      students.push({
        pen: penMatch ? penMatch[0] : '',
        name: nameLine,
        fatherName: fatherMatch ? fatherMatch[1].trim() : '',
        motherName: motherMatch ? motherMatch[1].trim() : '',
        dob: dobMatch ? dobMatch[0] : '',
        gender: genderMatch ? genderMatch[1] : '',
        stdClass: clsMatch ? clsMatch[1] : '',
        section: secMatch ? secMatch[1] : '',
        category: catMatch ? catMatch[1] : '',
        mobile: mobMatch ? mobMatch[0] : '',
        cwsn: /yes/i.test(cwsnText) ? 'Yes' : (/no/i.test(cwsnText) ? 'No' : ''),
        parentsInfo: parentsText.replace(/\s+/g, ' ').trim(),
        entryStatus: statusText.replace(/\s+/g, ' ').trim(),
        aadharStatus: aadhaarText.replace(/\s+/g, ' ').trim(),
        apaarId: apaarIdMatch ? apaarIdMatch[1] : '',
        apaarStatus: apaarIdMatch
          ? 'Generated'
          : (!/apaar\s*(?:id|status)?\s*[:\-]?\s*(not\s*avail|na\b|not\s*gen|pending|fail|reject)/i.test(aadhaarText) && /apaar.*?(generat|verif|yes)/i.test(aadhaarText) ? 'Generated' : '')
      });
    }
    return students;
  }

  function schedulePopupClose(delayMs = 3500) {
    setTimeout(() => {
      safeRuntimeSend({ type: 'SSU_CLOSE_MY_POPUP' }, 1000);
    }, delayMs);
  }

  let _udisePollTimer = null;
  function scheduleOmniTick(delayMs = 1200) {
    clearTimeout(_udisePollTimer);
    _udisePollTimer = setTimeout(() => {
      if (!chrome?.runtime?.id) return;
      handleScrape({ autoNavigate: true }).catch(() => {});
    }, delayMs);
  }

  async function tryProfileModuleSync(schoolId) {
    if (!schoolId || !window.location.hostname.includes('profile.udiseplus.gov.in')) return null;
    try {
      const res = await fetch(`/udiseplus/school/${schoolId}/profile/form1`, { credentials: 'include' });
      if (!res.ok) return null;
      const json = await res.json();
      return {
        udiseProfile: {
          schoolName: json?.data?.schoolName || json?.schoolName || '',
          management: json?.data?.schMgmtDesc || json?.schMgmtDesc || '',
          category: json?.data?.schCatDesc || json?.schCatDesc || '',
          rooms: json?.data?.totalClassRooms || json?.totalClassRooms || '',
          updatedAt: new Date().toISOString()
        }
      };
    } catch {
      return null;
    }
  }

  let _udiseScrapeLock = false;
  async function handleScrape(msg = {}) {
    if (_udiseScrapeLock) {
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'UDISE+ Sync in progress...' };
    }
    _udiseScrapeLock = true;
    try {
      return await handleScrapeInner(msg);
    } finally {
      _udiseScrapeLock = false;
    }
  }

  async function handleScrapeInner(msg = {}) {
    const hrefLower = window.location.href.toLowerCase();

    // Return completed result cleanly if background.js polls right after completion
    const doneStore = await safeStorageGet(['ssu_udise_omni_done']);
    if (doneStore.ssu_udise_omni_done && (Date.now() - (doneStore.ssu_udise_omni_done.at || 0) < 20000)) {
      const done = doneStore.ssu_udise_omni_done;
      await safeStorageRemove(['ssu_udise_omni_done']);
      return { ok: true, portalId: PORTAL_ID, count: done.count, mode: done.mode };
    }

    // Auto-recover from OAuth2 "State parameter validation failed" (stale CSRF state cookie)
    if (/state\s*parameter\s*validation\s*failed/i.test(document.body?.innerText || '')) {
      const lastStateErr = Number(sessionStorage.getItem('ssu_oauth_state_err') || '0');
      if (Date.now() - lastStateErr > 20000) {
        sessionStorage.setItem('ssu_oauth_state_err', String(Date.now()));
        window.SSUSelectorEngine.showStatusPill('⚠️ UDISE+ OAuth State expired — Fresh login ખોલી રહ્યા છીએ...', 'warn');
        window.location.href = 'https://sdms.udiseplus.gov.in/one-view/dashboard';
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'OAuth state expired, restarting via fresh login...' };
      }
      window.SSUSelectorEngine.showStatusPill('⚠️ બધા જૂના UDISE+ tabs બંધ કરીને ફરી Sync દબાવો (State mismatch).', 'err');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'State parameter validation failed — close old UDISE+ tabs and retry.' };
    }

    // Handle /p2/v1/login expired-session gateway with a 15s bounce guard (NO infinite loop)
    if (hrefLower.includes('/p2/v1/login')) {
      const lastTry = Number(sessionStorage.getItem('ssu_p2_login_try') || '0');
      if (Date.now() - lastTry > 15000) {
        sessionStorage.setItem('ssu_p2_login_try', String(Date.now()));
        window.SSUSelectorEngine.showStatusPill('🔐 Opening UDISE+ Sign In...', 'info');
        window.location.href = 'https://sdms.udiseplus.gov.in/p2/oauth2/login';
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Redirecting to UDISE+ OAuth login...' };
      }
      window.SSUSelectorEngine.showStatusPill('🔐 "Sign In with UDISE+" પર ક્લિક કરો', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Click Sign In with UDISE+ to continue.' };
    }

    // Handle auth.udiseplus.gov.in / logout / password login pages
    if (hrefLower.includes('/logout')) {
      window.SSUSelectorEngine.showStatusPill('⚠️ UDISE+ Session પૂર્ણ થયું — ફરી Login કરો!', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Session expired. Please login again.' };
    }
    if (hrefLower.includes('auth.udiseplus.gov.in') || hrefLower.includes('/login') || document.querySelector('input[type="password"]')) {
      window.SSUSelectorEngine.showStatusPill('🔐 UDISE+ Login & Captcha પૂર્ણ કરો — પછી ઓટોમેટિક Sync શરૂ થશે!', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Waiting for UDISE+ login...' };
    }

    // Successful login clears p2 bounce guard & oauth state guard
    sessionStorage.removeItem('ssu_p2_login_try');
    sessionStorage.removeItem('ssu_oauth_state_err');

    const storedState = await safeStorageGet(['ssu_udise_target_module', 'ssu_udise_omni', 'ssu_udise_auto_start']);
    const targetMod = msg.udiseModule || storedState.ssu_udise_target_module || 'students';
    const uOmni = storedState.ssu_udise_omni || null;

    // Step 0: Oneview Dashboard (for Teacher / Profile / fallback Students)
    if (msg.autoNavigate !== false && hrefLower.includes('one-view/dashboard')) {
      const modRegex = targetMod === 'teacher'
        ? /teacher\s*module/i
        : (targetMod === 'profile' ? /school\s*profile/i : /students\s*module/i);
      const cards = Array.from(document.querySelectorAll('.module-card, .card'));
      const modCard = cards.find((el) => {
        const title = el.querySelector('.card-title, h3, h4, h5')?.innerText || el.innerText || '';
        return modRegex.test(title) && el.querySelector('button.btn-action, button, a');
      });
      const goBtn = modCard?.querySelector('button.btn-action, button, a');
      if (goBtn) {
        const lastOvClick = Math.max(_lastOneViewClickAt, Number(sessionStorage.getItem('ssu_oneview_click_at') || '0'));
        if (Date.now() - lastOvClick < 15000) {
          window.SSUSelectorEngine.showStatusPill(`⏳ Opening UDISE+ ${targetMod.toUpperCase()} Module...`, 'info');
          return { ok: false, navigating: true, portalId: PORTAL_ID, error: `Waiting for ${targetMod} module tab...` };
        }
        _lastOneViewClickAt = Date.now();
        sessionStorage.setItem('ssu_oneview_click_at', String(_lastOneViewClickAt));
        window.SSUSelectorEngine.showStatusPill(`🚀 Login Detected! Opening UDISE+ ${targetMod.toUpperCase()} Module...`, 'info');
        goBtn.click();
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: `Opening ${targetMod} module...` };
      }
      window.SSUSelectorEngine.showStatusPill(`⏳ Waiting for ${targetMod.toUpperCase()} card...`, 'info');
      scheduleOmniTick(1200);
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: `Waiting for ${targetMod} module card...` };
    }

    // Step 1: Academic Year Selection (#/academic-choice) -> div.shadow-sm.orangeBack ("Go to 2026-27")
    if (msg.autoNavigate !== false && hrefLower.includes('academic-choice')) {
      const clickables = Array.from(document.querySelectorAll('div.filter2, button, a, [role="button"], .btn'));
      const goYearBtn = clickables.find((b) => {
        const txt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
        return /^go\s*to\s*2026/i.test(txt);
      }) || clickables.find((b) => {
        const txt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
        return /^go\s*to\s*20\d{2}/i.test(txt);
      });
      if (goYearBtn) {
        if (Date.now() - _lastYearClickAt < 4000) {
          window.SSUSelectorEngine.showStatusPill('⏳ Loading Academic Year (2026-27)...', 'info');
          return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for Academic Year dashboard...' };
        }
        _lastYearClickAt = Date.now();
        window.SSUSelectorEngine.showStatusPill('📅 Academic Year (2026-27) પસંદ થઈ રહ્યું છે...', 'info');
        const card = goYearBtn.closest('.orangeBack') || goYearBtn.closest('.clearfix')?.parentElement || goYearBtn.closest('.clearfix');
        (card || goYearBtn).click();
        scheduleOmniTick(2200);
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Selecting Academic Year...' };
      }
      window.SSUSelectorEngine.showStatusPill('⏳ Waiting for 2026-27 card...', 'info');
      scheduleOmniTick(1000);
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for Go to 2026-27 card...' };
    }

    // Always dismiss blocking "School Information" modal first
    closeBlockingModal();

    const schoolId = extractSchoolIdFromUrl();

    // Separate Module: Teacher Module
    if (window.location.hostname.includes('teacher.udiseplus.gov.in')) {
      const tRes = await handleScrapeTeachers();
      if (tRes.ok) {
        await safeStorageRemove(['ssu_udise_auto_start', 'ssu_udise_omni']);
        window.SSUSelectorEngine.showStatusPill(`👩‍🏫 UDISE+ Teachers Synced: ${tRes.count}!`, 'ok');
        schedulePopupClose(3500);
      }
      return tRes;
    }

    // Separate Module: School Profile & Facilities
    const prof = await tryProfileModuleSync(schoolId);
    if (prof) {
      const res = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: [], kpis: prof }, 3000);
      await safeStorageRemove(['ssu_udise_auto_start', 'ssu_udise_omni']);
      window.SSUSelectorEngine.showStatusPill('🏫 UDISE+ School Profile Synced!', 'ok');
      schedulePopupClose(3500);
      return { ok: Boolean(res?.ok !== false), portalId: PORTAL_ID, count: 0, mode: 'School Profile', kpis: prof };
    }

    // Save any XHR/fetch intercepted JSON immediately WITHOUT exiting Omni-Sync
    if (_capturedRawArr && _capturedRawArr.length > 0 && !_capturedJsonUploaded && !uOmni?.jsonSaved) {
      const capStudents = mapUdiseRawArr(_capturedRawArr);
      if (capStudents.length > 0) {
        const rawHeaders = Array.from(new Set(_capturedRawArr.slice(0, 10).flatMap((obj) => Object.keys(obj || {}))));
        const rawRows = _capturedRawArr.map((obj) => rawHeaders.map((h) => String(obj?.[h] ?? '').trim()));
        await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseMasterExtra', label: 'UDISE+ Full JSON', headers: rawHeaders, rows: rawRows }, 3000);
        await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: capStudents, kpis: { totalRecords: capStudents.length, source: 'captured-json' } }, 4500);
        _capturedJsonUploaded = true;
        if (uOmni) {
          uOmni.jsonSaved = true;
          uOmni.count = Math.max(uOmni.count || 0, capStudents.length);
          uOmni.updatedAt = Date.now();
          await safeStorageSet({ ssu_udise_omni: uOmni });
        }
      }
    }

    // Step 2: School Dashboard (#/school/<id>/schoolDashboard/cy) -> Save KPIs & jump to Active Students
    if (msg.autoNavigate !== false && schoolId && hrefLower.includes('schooldashboard')) {
      closeBlockingModal();
      const bodyTxt = document.body?.innerText || '';
      const totM = bodyTxt.match(/Total\s*Enrolments\s*:\s*(\d+)/i);
      const boysM = bodyTxt.match(/Total\s*Boys\s*:\s*(\d+)/i);
      const girlsM = bodyTxt.match(/Total\s*Girls\s*:\s*(\d+)/i);
      if (totM) {
        await safeRuntimeSend({
          type: 'SSU_STORE_PORTAL_DATA',
          portalId: PORTAL_ID,
          students: [],
          kpis: {
            totalRecords: Number(totM[1]),
            boys: boysM ? Number(boysM[1]) : '',
            girls: girlsM ? Number(girlsM[1]) : '',
            source: 'sdms-dashboard'
          }
        }, 2500);
      }
      await safeStorageSet({ ssu_udise_omni: { ...(uOmni || {}), active: true, phase: 'active', schoolId, count: totM ? Number(totM[1]) : (uOmni?.count || 0), jsonSaved: Boolean(_capturedJsonUploaded || uOmni?.jsonSaved), updatedAt: Date.now() } });
      window.SSUSelectorEngine.showStatusPill('📚 [1/3] Opening Active Students (All Students)...', 'info');
      window.location.hash = `#/school/${schoolId}/listAllStudentCy`;
      scheduleOmniTick(2200);
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening listAllStudentCy...' };
    }

    // Phase 2: AADHAAR MBU Module (#/school/<id>/uuid-module)
    if (hrefLower.includes('uuid-module') && schoolId) {
      const table = findBestTable(5, /mbu|aadhaar\s*validate|student\s*pen/i);
      const rows = table ? Array.from(table.querySelectorAll('tbody tr')) : [];
      if (rows.length === 0) {
        window.SSUSelectorEngine.showStatusPill('⏳ [2/3] Loading AADHAAR MBU Module...', 'info');
        scheduleOmniTick(1400);
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for MBU table...' };
      }
      const mbuHeaders = ['PEN', 'Student Name', 'Class', 'Parents Details', 'Entry Status', 'MBU Status', 'AADHAAR Status'];
      const mbuRows = [];
      const mbuUpdates = [];
      for (const row of rows) {
        const tds = Array.from(row.querySelectorAll('td'));
        if (tds.length < 6) continue;
        const nm = (tds[0]?.innerText || '').split('\n')[0].replace(/^Name\s*[-:]\s*/i, '').trim();
        const penM = (tds[1]?.innerText || '').match(/\b\d{11}\b/);
        const pen = penM ? penM[0] : (tds[1]?.innerText || '').trim();
        const cls = (tds[2]?.innerText || '').replace(/\s+/g, ' ').trim();
        const par = (tds[3]?.innerText || '').replace(/\s+/g, ' ').trim();
        const ent = (tds[4]?.innerText || '').replace(/\s+/g, ' ').trim();
        const rawUidCol = (tds[5]?.innerText || '');
        const mbuM = rawUidCol.match(/MBU\s*Status\s*[:\-]\s*([^\n]+)/i);
        const stM = rawUidCol.match(/(?:^|\n)\s*Status\s*[:\-]\s*([^\n]+)/i);
        const uidNameM = rawUidCol.match(/Name\s*as\s*per\s*AADHAAR\s*[:\-]\s*([^\n]+)/i);
        const mbuStatus = mbuM ? mbuM[1].trim() : '';
        const uidStatus = stM
          ? stM[1].trim()
          : (/not\s*available/i.test(rawUidCol) ? 'Not Available' : (/validate\s*aadhaar/i.test(rawUidCol) ? 'Pending Validation' : 'Unknown'));
        if (!nm && !pen) continue;
        mbuRows.push([pen, nm, cls, par, ent, mbuStatus || '-', uidStatus]);
        if (pen) {
          mbuUpdates.push({
            pen,
            mbuStatus: mbuStatus || uidStatus,
            ...(uidNameM && !/not\s*available/i.test(uidNameM[1]) ? { aadharName: uidNameM[1].trim() } : {})
          });
        }
      }
      if (mbuRows.length > 0) {
        let exRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseMbuReport', label: 'UDISE+ MBU & Aadhaar', headers: mbuHeaders, rows: mbuRows }, 6000);
        if (!exRes?.ok) {
          exRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseMbuReport', label: 'UDISE+ MBU & Aadhaar', headers: mbuHeaders, rows: mbuRows }, 6000);
        }
      }
      if (mbuUpdates.length > 0) {
        let mRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: mbuUpdates, kpis: {} }, 6000);
        if (!mRes?.ok) {
          mRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: mbuUpdates, kpis: {} }, 6000);
        }
      }
      await safeStorageSet({ ssu_udise_omni: { ...(uOmni || {}), active: true, phase: 'reporting', schoolId, mbuCount: mbuRows.length, updatedAt: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`🛡️ [2/3] MBU Synced (${mbuRows.length}) — Opening Reporting Module...`, 'info');
      window.location.hash = `#/school/${schoolId}/reportingModule`;
      scheduleOmniTick(1800);
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening reportingModule...' };
    }

    // Phase 3: Reporting Module (#/school/<id>/reportingModule) -> Finalize & Auto-Close
    if (hrefLower.includes('reportingmodule') && schoolId) {
      const table = findBestTable(2, /report\s*name|action/i);
      const rows = table ? Array.from(table.querySelectorAll('tbody tr')) : [];
      if (rows.length === 0) {
        window.SSUSelectorEngine.showStatusPill('⏳ [3/3] Loading Reporting Module...', 'info');
        scheduleOmniTick(1400);
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for Reporting Module...' };
      }
      const repHeaders = ['S.No.', 'Report Name', 'Available Action'];
      const repRows = rows.map((tr) => {
        const cells = Array.from(tr.querySelectorAll('th, td'));
        return [cells[0]?.innerText?.trim() || '', cells[1]?.innerText?.replace(/\s+/g, ' ').trim() || '', cells[2]?.innerText?.replace(/\s+/g, ' ').trim() || ''];
      }).filter((r) => r[1]);
      if (repRows.length > 0) {
        let repRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseReportsIndex', label: 'UDISE+ Reporting Module', headers: repHeaders, rows: repRows }, 6000);
        if (!repRes?.ok) {
          repRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseReportsIndex', label: 'UDISE+ Reporting Module', headers: repHeaders, rows: repRows }, 6000);
        }
      }
      const finalCount = Math.max(uOmni?.savedStudentsCount || 0, uOmni?.count || 0, uOmni?.mbuCount || 0, repRows.length);
      const modeLabel = `Full (${finalCount} Students + ${uOmni?.mbuCount || 0} MBU + ${repRows.length} Reports)`;
      await safeStorageRemove(['ssu_udise_omni', 'ssu_udise_auto_start']);
      await safeStorageSet({ ssu_udise_omni_done: { count: finalCount, savedStudentsCount: uOmni?.savedStudentsCount || 0, mbuCount: uOmni?.mbuCount || 0, reportsCount: repRows.length, mode: modeLabel, at: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`🎉 UDISE+ Full Sync Complete: ${finalCount} Students + MBU + ${repRows.length} Reports!`, 'ok');
      schedulePopupClose(3500);
      return { ok: true, portalId: PORTAL_ID, count: finalCount, mode: modeLabel };
    }

    // Phase 1: Active Students (#/school/<id>/listAllStudentCy)
    if (hrefLower.includes('listallstudentcy')) {
      const students = scrapeActiveStudentsTable();
      if (students.length === 0) {
        window.SSUSelectorEngine.showStatusPill('⏳ [1/3] Loading Active Students table...', 'info');
        scheduleOmniTick(1400);
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for Active Students table to render...' };
      }
      let storeRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students, kpis: { totalRecords: students.length, source: 'dom-table' } }, 8000);
      if (!storeRes?.ok) {
        storeRes = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students, kpis: { totalRecords: students.length, source: 'dom-table' } }, 8000);
      }
      if (!storeRes?.ok) {
        window.SSUSelectorEngine.showStatusPill('⚠️ Extension storage save failed — Reload Extension & retry!', 'err');
        return { ok: false, portalId: PORTAL_ID, error: 'Failed to store UDISE+ students into extension storage.' };
      }
      if (msg.autoNavigate !== false && schoolId) {
        await safeStorageSet({ ssu_udise_omni: { ...(uOmni || {}), active: true, phase: 'mbu', schoolId, count: students.length, savedStudentsCount: students.length, updatedAt: Date.now() } });
        window.SSUSelectorEngine.showStatusPill(`✅ [1/3] ${students.length} Students Synced — Opening AADHAAR MBU Module...`, 'info');
        window.location.hash = `#/school/${schoolId}/uuid-module`;
        scheduleOmniTick(2000);
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening uuid-module (MBU)...' };
      }
      await safeStorageRemove(['ssu_udise_omni', 'ssu_udise_auto_start']);
      await safeStorageSet({ ssu_udise_omni_done: { count: students.length, mode: 'Active Students', at: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`🎉 UDISE+ Sync Complete: ${students.length} Students!`, 'ok');
      schedulePopupClose(3500);
      return { ok: true, portalId: PORTAL_ID, count: students.length, mode: 'Active Students' };
    }

    // Fallback: if on /g2/ root before Angular finishes redirecting, wait gently
    if (hrefLower.includes('/g2/')) {
      window.SSUSelectorEngine.showStatusPill('⏳ UDISE+ Student Module loading...', 'info');
      scheduleOmniTick(1200);
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for SDMS route...' };
    }

    return {
      ok: false,
      portalId: PORTAL_ID,
      error: 'No student rows detected. Open SDMS Dashboard or Active Students list first.'
    };
  }

  async function handleAutoFill(msg = {}) {
    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const stored = await chrome.storage.local.get(['ssu_master_students', 'ssu_active_student_idx']);
    const list = stored.ssu_master_students || [];
    if (list.length === 0) {
      return { ok: false, error: 'Master student list is empty. Sync from Google Sheet or another portal first.' };
    }

    const idx = Number.isInteger(msg.studentIdx) ? msg.studentIdx : (stored.ssu_active_student_idx || 0);
    const E = window.SSUSelectorEngine;
    const stu = E.resolveStudentIdentity(list[idx] || list[0]);
    let filled = 0;

    const aadharLocked = E.isVerifiedStatus(stu.aadharStatus);
    const isNewBalStd1 = !stu.pen && /bal|bv|^0$|^1$/i.test(String(stu.stdClass || '').replace(/std|class|\s/gi, ''));

    // General Profile (GP) + Enrolment Profile (EP) + Facility fields
    const fieldMap = [
      [selectors.addStuName, stu.name],
      [selectors.addDob, stu.dob],
      [selectors.addMotherName, stu.motherName],
      [selectors.addFatherName, stu.fatherName],
      [selectors.addUuid, aadharLocked ? '' : stu.aadharNo],
      [selectors.addMobile, stu.mobile],
      [['#stuCode', 'input[formcontrolname="studentCodeState"]'], stu.ssaCode],
      [['#admNo', 'input[formcontrolname="admnNumber"]'], stu.grNo],
      [['#nameAsUuid', 'input[formcontrolname="nameAsUuid"]'], aadharLocked ? '' : stu.aadharName],
      // Enrolment Profile (EP) fields
      [['input[formcontrolname="admnStartDate"]', '#admnDate', 'input[formcontrolname="admissionDate"]'], stu.entryDate],
      [['input[formcontrolname="noOfDaysAttended"]', 'input[formcontrolname="attendance"]', '#attendance'], stu.presDays],
      [['input[formcontrolname="marksPerc"]', 'input[formcontrolname="prevClassMarksPerc"]', '#marksPerc'], stu.newPrevPerc || stu.prevPerc]
    ];

    for (const [selList, val] of fieldMap) {
      if (val && E.setInputValue(E.queryFirst(selList), val)) filled++;
    }

    const dropdownRules = [
      { selectors: ['select[formcontrolname="gender"]', '#gender'], labelPattern: /gender/i, value: stu.gender },
      { selectors: ['select[formcontrolname="socialCategory"]', 'select[formcontrolname="socCatId"]', '#socialCategory'], labelPattern: /social\s*category|category/i, value: stu.category },
      { selectors: ['select[formcontrolname="motherTongue"]', '#motherTongue'], labelPattern: /mother\s*tongue/i, value: stu.motherTongue },
      { selectors: ['select[formcontrolname="mediumOfInstr"]', '#mediumOfInstr'], labelPattern: /medium/i, value: stu.medium },
      { selectors: ['select[formcontrolname="classId"]', '#classId'], labelPattern: /class|standard/i, value: stu.stdClass },
      { selectors: ['select[formcontrolname="sectionId"]', '#sectionId'], labelPattern: /section|division/i, value: stu.section || stu.division }
    ];
    filled += await E.fillDropdownsByRules(dropdownRules, 450);

    const modeTag = isNewBalStd1 ? '🆕 New (Balvatika/Std 1)' : '✏️ EP/GP Update';
    E.showStatusPill(`UDISE+ ${modeTag}: Filled ${filled} fields`, 'ok');
    return { ok: true, msg: `UDISE+ (${modeTag}) applied to ${filled} fields for ${stu.name || 'student'}.` };
  }

  async function handleScrapeDropdowns() {
    const schema = window.SSUSelectorEngine.scrapeAllSelects(PORTAL_ID);
    if (!schema.selects.length) {
      return { ok: false, portalId: PORTAL_ID, error: 'No dropdowns found on this UDISE+ page. Open Add/Edit Student form first.' };
    }
    const res = await safeRuntimeSend({ type: 'SSU_STORE_PORTAL_DROPDOWNS', portalId: PORTAL_ID, schema }, 3000);
    return { ok: Boolean(res?.ok), portalId: PORTAL_ID, count: schema.count, schema };
  }

  async function handleScrapeTeachers() {
    const schoolId = extractSchoolIdFromUrl();
    const teachers = await scrapeUdiseTeachers(schoolId);
    if (teachers.length === 0) {
      return { ok: false, portalId: PORTAL_ID, error: 'No teachers found. Open UDISE+ Teacher Module list first.' };
    }
    const res = await safeRuntimeSend({ type: 'SSU_STORE_TEACHERS', portalId: PORTAL_ID, teachers }, 3000);
    return { ok: Boolean(res?.ok), portalId: PORTAL_ID, count: teachers.length, teachers };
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
      handleScrape(msg).then(sendResponse).catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
      return true;
    }
    if (msg?.action === 'SSU_SCRAPE_TEACHERS') {
      handleScrapeTeachers().then(sendResponse).catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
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

  setTimeout(async () => {
    const hrefLower = window.location.href.toLowerCase();
    if (/state\s*parameter\s*validation\s*failed/i.test(document.body?.innerText || '')) {
      const lastStateErr = Number(sessionStorage.getItem('ssu_oauth_state_err') || '0');
      if (Date.now() - lastStateErr > 20000) {
        sessionStorage.setItem('ssu_oauth_state_err', String(Date.now()));
        window.SSUSelectorEngine.showStatusPill('⚠️ UDISE+ OAuth State expired — Fresh login ખોલી રહ્યા છીએ...', 'warn');
        window.location.href = 'https://sdms.udiseplus.gov.in/one-view/dashboard';
      } else {
        window.SSUSelectorEngine.showStatusPill('⚠️ બધા જૂના UDISE+ tabs બંધ કરીને ફરી Sync દબાવો (State mismatch).', 'err');
      }
      return;
    }
    if (hrefLower.includes('/p2/v1/login')) {
      const lastTry = Number(sessionStorage.getItem('ssu_p2_login_try') || '0');
      if (Date.now() - lastTry > 15000) {
        sessionStorage.setItem('ssu_p2_login_try', String(Date.now()));
        window.SSUSelectorEngine.showStatusPill('🔐 Opening UDISE+ Sign In...', 'info');
        window.location.href = 'https://sdms.udiseplus.gov.in/p2/oauth2/login';
      } else {
        window.SSUSelectorEngine.showStatusPill('🔐 "Sign In with UDISE+" પર ક્લિક કરો', 'warn');
      }
      return;
    }
    if (hrefLower.includes('/logout')) {
      window.SSUSelectorEngine.showStatusPill('⚠️ UDISE+ Session પૂર્ણ થયું — ફરી Login કરો!', 'warn');
      return;
    }
    if (hrefLower.includes('auth.udiseplus.gov.in') || hrefLower.includes('/login') || document.querySelector('input[type="password"]')) {
      window.SSUSelectorEngine.showStatusPill('🔐 UDISE+ Login & Captcha પૂર્ણ કરો — પછી ઓટોમેટિક Sync શરૂ થશે!', 'warn');
      return;
    }
    const st = await safeStorageGet(['ssu_udise_auto_start', 'ssu_udise_omni']);
    const autoOn = st.ssu_udise_auto_start?.active && (Date.now() - (st.ssu_udise_auto_start.startedAt || 0) < 600000);
    const omniOn = st.ssu_udise_omni?.active && (Date.now() - (st.ssu_udise_omni.updatedAt || 0) < 180000);
    if ((autoOn || omniOn || window.name === 'ssu_portal_win') && (hrefLower.includes('one-view/dashboard') || hrefLower.includes('academic-choice') || hrefLower.includes('/g2/'))) {
      handleScrape({ autoNavigate: true });
    }
  }, 1000);

  window.addEventListener('hashchange', async () => {
    const st = await safeStorageGet(['ssu_udise_auto_start', 'ssu_udise_omni']);
    const autoOn = st.ssu_udise_auto_start?.active && (Date.now() - (st.ssu_udise_auto_start.startedAt || 0) < 600000);
    const omniOn = st.ssu_udise_omni?.active && (Date.now() - (st.ssu_udise_omni.updatedAt || 0) < 180000);
    if (!autoOn && !omniOn && window.name !== 'ssu_portal_win') return;
    const h = window.location.href.toLowerCase();
    if (h.includes('academic-choice') || h.includes('/g2/#/school/')) {
      scheduleOmniTick(1100);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill }));
  } else {
    window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill });
  }
})();
