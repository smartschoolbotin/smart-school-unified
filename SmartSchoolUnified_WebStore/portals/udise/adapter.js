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

  function scrapeActiveStudentsTable(selectors) {
    const table = window.SSUSelectorEngine.queryFirst(selectors.studentTable || ['table']);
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
        apaarStatus: /apaar.*?(generat|avail|yes|verif)/i.test(aadhaarText) || apaarIdMatch ? 'Generated' : ''
      });
    }
    return students;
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
    if (hrefLower.includes('/p2/v1/login')) {
      window.SSUSelectorEngine.showStatusPill('🔐 Opening UDISE+ Sign In...', 'info');
      window.location.href = 'https://sdms.udiseplus.gov.in/p2/oauth2/login';
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Redirecting to UDISE+ OAuth login...' };
    }
    if (hrefLower.includes('/login') || hrefLower.includes('auth') || document.querySelector('input[type="password"]')) {
      window.SSUSelectorEngine.showStatusPill('🔐 UDISE+ Login & Captcha પૂર્ણ કરો — પછી ઓટોમેટિક Turbo Sync શરૂ થશે!', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Waiting for UDISE+ login...' };
    }

    const storedMod = (await chrome.storage.local.get(['ssu_udise_target_module'])).ssu_udise_target_module;
    const targetMod = msg.udiseModule || storedMod || 'students';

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
        window.SSUSelectorEngine.showStatusPill(`🚀 Login Detected! Opening UDISE+ ${targetMod.toUpperCase()} Module...`, 'info');
        goBtn.click();
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: `Opening ${targetMod} module...` };
      }
      window.SSUSelectorEngine.showStatusPill(`⏳ Waiting for ${targetMod.toUpperCase()} card...`, 'info');
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: `Waiting for ${targetMod} module card...` };
    }

    if (msg.autoNavigate !== false && hrefLower.includes('academic-choice')) {
      const clickables = Array.from(document.querySelectorAll('div.filter2, button, a, [role="button"], .btn, span, div'));
      const goYearBtn = clickables.find((b) => {
        const txt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
        return /^go\s*to\s*2026/i.test(txt);
      }) || clickables.find((b) => {
        const txt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
        return /^go\s*to\s*20\d{2}/i.test(txt);
      });
      if (goYearBtn) {
        window.SSUSelectorEngine.showStatusPill('📅 Selecting Academic Year (2026-27)...', 'info');
        const card = goYearBtn.closest('.clearfix')?.parentElement || goYearBtn.closest('.clearfix') || goYearBtn;
        goYearBtn.click();
        if (card && card !== goYearBtn) card.click();
        goYearBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Selecting Academic Year...' };
      }
      window.SSUSelectorEngine.showStatusPill('⏳ Waiting for 2026-27 button...', 'info');
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for Go to 2026-27 button...' };
    }

    // Close School Information modal if blocking SDMS dashboard
    const modalClose = Array.from(document.querySelectorAll('.modal button')).find((b) => /^close$/i.test((b.innerText || '').trim()));
    if (modalClose) modalClose.click();

    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const schoolId = extractSchoolIdFromUrl();

    // 0. If on Teacher Module, capture Teachers
    if (window.location.hostname.includes('teacher.udiseplus.gov.in')) {
      const tRes = await handleScrapeTeachers();
      if (tRes.ok) {
        window.SSUSelectorEngine.showStatusPill(`👩‍🏫 UDISE+ Teachers Synced: ${tRes.count}!`, 'ok');
        setTimeout(() => { try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {} }, 4500);
      }
      return tRes;
    }

    // 0b. If on Profile & Facilities module, capture School Profile KPIs
    const prof = await tryProfileModuleSync(schoolId);
    if (prof) {
      return new Promise((resolve) => {
        const t = setTimeout(() => resolve({ ok: true, portalId: PORTAL_ID, count: 0, mode: 'School Profile', kpis: prof }), 3000);
        chrome.runtime.sendMessage(
          { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: [], kpis: prof },
          (res) => {
            clearTimeout(t);
            window.SSUSelectorEngine.showStatusPill('🏫 UDISE+ School Profile Synced!', 'ok');
            setTimeout(() => { try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {} }, 4500);
            resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: 0, mode: 'School Profile', kpis: prof });
          }
        );
      });
    }

    // 1. Try PAN-India Turbo JSON Sync (or captured XHR/fetch JSON) first on SDMS
    if (_capturedRawArr && _capturedRawArr.length > 0) {
      const capStudents = mapUdiseRawArr(_capturedRawArr);
      if (capStudents.length > 0) {
        const rawHeaders = Array.from(new Set(_capturedRawArr.slice(0, 10).flatMap((obj) => Object.keys(obj || {}))));
        const rawRows = _capturedRawArr.map((obj) => rawHeaders.map((h) => String(obj?.[h] ?? '').trim()));
        await new Promise((res) => {
          const t = setTimeout(res, 2500);
          chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseMasterExtra', label: 'UDISE+ Full JSON', headers: rawHeaders, rows: rawRows },
            () => { clearTimeout(t); res(); }
          );
        });
        return new Promise((resolve) => {
          const t = setTimeout(() => resolve({ ok: true, portalId: PORTAL_ID, count: capStudents.length, mode: 'Captured JSON' }), 3500);
          chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: capStudents, kpis: { totalRecords: capStudents.length, source: 'captured-json' } },
            (res) => {
              clearTimeout(t);
              window.SSUSelectorEngine.showStatusPill(`🎉 UDISE+ Sync Complete: ${capStudents.length} Students!`, 'ok');
              setTimeout(() => { try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {} }, 4500);
              resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: capStudents.length, mode: 'Captured JSON' });
            }
          );
        });
      }
    }

    // 1b. If on SDMS schoolDashboard, start 3-report Omni-Sync: Active Students -> MBU Module -> Reporting Module
    if (msg.autoNavigate !== false && schoolId && hrefLower.includes('schooldashboard')) {
      const bodyTxt = document.body?.innerText || '';
      const totM = bodyTxt.match(/Total\s*Enrolments\s*:\s*(\d+)/i);
      if (totM) {
        chrome.runtime.sendMessage({
          type: 'SSU_STORE_PORTAL_DATA',
          portalId: PORTAL_ID,
          students: [],
          kpis: { totalRecords: Number(totM[1]), source: 'sdms-dashboard' }
        }, () => {});
      }
      await chrome.storage.local.set({ ssu_udise_omni: { active: true, phase: 'active', schoolId, count: 0, updatedAt: Date.now() } });
      window.SSUSelectorEngine.showStatusPill('📚 [1/3] Opening Active Students (All Students)...', 'info');
      window.location.hash = `#/school/${schoolId}/listAllStudentCy`;
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening listAllStudentCy...' };
    }

    const uOmni = (await chrome.storage.local.get(['ssu_udise_omni'])).ssu_udise_omni;
    const isOmniFresh = uOmni && uOmni.active && (Date.now() - (uOmni.updatedAt || 0) < 120000);

    // Phase 2: AADHAAR MBU Module (#/school/<id>/uuid-module)
    if (hrefLower.includes('uuid-module') && schoolId) {
      const table = window.SSUSelectorEngine.queryFirst(selectors.studentTable || ['table']);
      const rows = table ? Array.from(table.querySelectorAll('tbody tr')) : [];
      if (rows.length === 0) {
        window.SSUSelectorEngine.showStatusPill('⏳ [2/3] Loading AADHAAR MBU Module...', 'info');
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
        const uidStatus = stM ? stM[1].trim() : rawUidCol.replace(/\s+/g, ' ').trim();
        if (!nm && !pen) continue;
        mbuRows.push([pen, nm, cls, par, ent, mbuStatus || '-', uidStatus]);
        if (pen) {
          mbuUpdates.push({
            pen,
            name: nm,
            mbuStatus: mbuStatus || uidStatus,
            ...(uidNameM && !/not\s*available/i.test(uidNameM[1]) ? { aadharName: uidNameM[1].trim() } : {})
          });
        }
      }
      if (mbuRows.length > 0) {
        await new Promise((res) => {
          const t = setTimeout(res, 2500);
          chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseMbuReport', label: 'UDISE+ MBU & Aadhaar', headers: mbuHeaders, rows: mbuRows },
            () => { clearTimeout(t); res(); }
          );
        });
      }
      if (mbuUpdates.length > 0) {
        await new Promise((res) => {
          const t = setTimeout(res, 2500);
          chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: mbuUpdates, kpis: {} },
            () => { clearTimeout(t); res(); }
          );
        });
      }
      await chrome.storage.local.set({ ssu_udise_omni: { ...(uOmni || {}), active: true, phase: 'reporting', schoolId, mbuCount: mbuRows.length, updatedAt: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`🛡️ [2/3] MBU Synced (${mbuRows.length}) — Opening Reporting Module...`, 'info');
      window.location.hash = `#/school/${schoolId}/reportingModule`;
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening reportingModule...' };
    }

    // Phase 3: Reporting Module (#/school/<id>/reportingModule)
    if (hrefLower.includes('reportingmodule') && schoolId) {
      const table = window.SSUSelectorEngine.queryFirst(['table']);
      const rows = table ? Array.from(table.querySelectorAll('tbody tr')) : [];
      if (rows.length === 0) {
        window.SSUSelectorEngine.showStatusPill('⏳ [3/3] Loading Reporting Module...', 'info');
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for Reporting Module...' };
      }
      const repHeaders = ['S.No.', 'Report Name', 'Available Action'];
      const repRows = rows.map((tr) => {
        const tds = Array.from(tr.querySelectorAll('td'));
        return [tds[0]?.innerText?.trim() || '', tds[1]?.innerText?.replace(/\s+/g, ' ').trim() || '', tds[2]?.innerText?.replace(/\s+/g, ' ').trim() || ''];
      }).filter((r) => r[1]);
      if (repRows.length > 0) {
        await new Promise((res) => {
          const t = setTimeout(res, 2500);
          chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'udiseReportsIndex', label: 'UDISE+ Reporting Module', headers: repHeaders, rows: repRows },
            () => { clearTimeout(t); res(); }
          );
        });
      }
      const finalCount = uOmni?.count || repRows.length;
      await chrome.storage.local.remove(['ssu_udise_omni']);
      window.SSUSelectorEngine.showStatusPill(`🎉 UDISE+ Full Sync Complete: ${finalCount} Students + MBU + ${repRows.length} Reports!`, 'ok');
      setTimeout(() => { try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {} }, 4500);
      return { ok: true, portalId: PORTAL_ID, count: finalCount, mode: `Full (${finalCount} Students + MBU + ${repRows.length} Reports)` };
    }

    // Phase 1: Active Students (#/school/<id>/listAllStudentCy)
    const students = scrapeActiveStudentsTable(selectors);
    if (students.length === 0) {
      if (hrefLower.includes('listallstudentcy')) {
        window.SSUSelectorEngine.showStatusPill('⏳ [1/3] Loading Active Students table...', 'info');
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Waiting for Active Students table to render...' };
      }
      return {
        ok: false,
        portalId: PORTAL_ID,
        error: 'No student rows detected. Open SDMS Dashboard or Active Students list first.'
      };
    }

    await new Promise((res) => {
      const t = setTimeout(res, 3500);
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students, kpis: { totalRecords: students.length, source: 'dom-table' } },
        () => { clearTimeout(t); res(); }
      );
    });

    if (msg.autoNavigate !== false && schoolId && hrefLower.includes('listallstudentcy')) {
      await chrome.storage.local.set({ ssu_udise_omni: { active: true, phase: 'mbu', schoolId, count: students.length, updatedAt: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`✅ [1/3] ${students.length} Students Synced — Opening AADHAAR MBU Module...`, 'info');
      window.location.hash = `#/school/${schoolId}/uuid-module`;
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening uuid-module (MBU)...' };
    }

    window.SSUSelectorEngine.showStatusPill(`🎉 UDISE+ Sync Complete: ${students.length} Students!`, 'ok');
    setTimeout(() => { try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {} }, 4500);
    return { ok: true, portalId: PORTAL_ID, count: students.length, mode: 'DOM Table' };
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
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_DROPDOWNS', portalId: PORTAL_ID, schema },
        (res) => resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: schema.count, schema })
      );
    });
  }

  async function handleScrapeTeachers() {
    const schoolId = extractSchoolIdFromUrl();
    const teachers = await scrapeUdiseTeachers(schoolId);
    if (teachers.length === 0) {
      return { ok: false, portalId: PORTAL_ID, error: 'No teachers found. Open UDISE+ Teacher Module list first.' };
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_TEACHERS', portalId: PORTAL_ID, teachers },
        (res) => resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: teachers.length, teachers })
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

  setTimeout(() => {
    const hrefLower = window.location.href.toLowerCase();
    if (hrefLower.includes('/p2/v1/login')) {
      window.SSUSelectorEngine.showStatusPill('🔐 Opening UDISE+ Sign In...', 'info');
      window.location.href = 'https://sdms.udiseplus.gov.in/p2/oauth2/login';
      return;
    }
    if (hrefLower.includes('/login') || hrefLower.includes('auth') || document.querySelector('input[type="password"]')) {
      window.SSUSelectorEngine.showStatusPill('🔐 UDISE+ Login & Captcha પૂર્ણ કરો — પછી ઓટોમેટિક Turbo Sync શરૂ થશે!', 'warn');
      return;
    }
    if (hrefLower.includes('one-view/dashboard') || hrefLower.includes('academic-choice') || hrefLower.includes('/g2/#/school/')) {
      handleScrape({ autoNavigate: true });
    }
  }, 1200);

  window.addEventListener('hashchange', () => {
    setTimeout(() => {
      const h = window.location.href.toLowerCase();
      if (h.includes('academic-choice') || h.includes('/g2/#/school/')) {
        handleScrape({ autoNavigate: true });
      }
    }, 1500);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill }));
  } else {
    window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill });
  }
})();
