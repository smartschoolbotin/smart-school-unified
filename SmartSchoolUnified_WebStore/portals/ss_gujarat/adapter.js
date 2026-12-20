/**
 * SS Gujarat (CTS) Portal Adapter (Phase 2)
 * Supports:
 * - SchoolDashboard.aspx (KPI capture)
 * - StudentContentDetails.aspx (45-col master roster) & ManageStudents.aspx (GvReport)
 * - ManageStudents.aspx (5-tab 85-field wizard all mounted in DOM simultaneously)
 */
(function () {
  if (window.__SSU_SSA_ADAPTER__) return;
  window.__SSU_SSA_ADAPTER__ = true;

  const PORTAL_ID = 'ss_gujarat';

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

  function scrapeDashboardKpis() {
    if (!window.location.href.toLowerCase().includes('schooldashboard')) return null;
    const readText = (idSuffix) => {
      const el = document.querySelector(`[id$="${idSuffix}"]`);
      return el ? el.innerText.trim() : '';
    };
    return {
      totalStudents: readText('TotalStudent'),
      pendingUpdation: readText('LnkPendingUpdation'),
      cwsnStudents: readText('LnkTotalCWSN'),
      gsosStudents: readText('anTotalGSOS')
    };
  }

  function scrapeStudentGrid(selectors) {
    let table = window.SSUSelectorEngine.queryFirst(
      [...(selectors.studentGrid || []), '#ctl00_ContentPlaceHolder1_GvReport', '#ctl00_ContentPlaceHolder1_GvStudentList', 'table[id*="Gv"]']
    );
    if (!table || table.querySelectorAll('tr').length < 2) {
      const candidates = Array.from(document.querySelectorAll('table')).filter((t) => {
        const trs = t.querySelectorAll('tr').length;
        const txt = (t.querySelector('tr')?.innerText || '').toLowerCase();
        return trs >= 2 && (txt.includes('aadhaar') || txt.includes('studentname') || txt.includes('student name') || trs > 5);
      });
      candidates.sort((a, b) => b.querySelectorAll('tr').length - a.querySelectorAll('tr').length);
      if (candidates.length > 0) table = candidates[0];
    }
    if (!table) return { students: [], rawHeaders: [], rawRows: [] };
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length < 2) return { students: [], rawHeaders: [], rawRows: [] };

    const rawHeaders = Array.from(rows[0].querySelectorAll('th, td')).map((el) => el.innerText.replace(/[\r\n\t]+/g, ' ').trim());
    const headers = rawHeaders.map((h) => h.toLowerCase());
    const idxOf = (...kws) => {
      for (const kw of kws) {
        const i = headers.findIndex((h) => h === kw || h.includes(kw));
        if (i !== -1) return i;
      }
      return -1;
    };

    const idxUid = idxOf('aadhaaruid', 'aadhaar', 'uid');
    const idxStuId = idxOf('studentid');
    const idxName = idxOf('studentname', 'name');
    const idxFather = idxOf('fathername', 'father');
    const idxMother = idxOf('mothername', 'mother');
    const idxSurname = idxOf('surname', 'last');
    const idxDob = idxOf('dob', 'birth');
    const idxDoa = idxOf('doa', 'admissiondate');
    const idxGender = idxOf('gender');
    const idxCat = idxOf('socialcat', 'category');
    const idxRel = idxOf('religion');
    const idxStd = idxOf('studyingclass', 'std', 'class');
    const idxGr = idxOf('grno', 'admission');
    const idxMob = idxOf('mobile', 'phone');
    const idxBank = idxOf('bank');
    const idxIfsc = idxOf('ifsc');
    const idxAtt = idxOf('daysattendedprvyear', 'attended');
    const idxMed = idxOf('medium1', 'medium');
    const idxDist = idxOf('district');
    const idxBlock = idxOf('block', 'taluka');
    const idxVil = idxOf('village');
    const idxBpl = idxOf('belongtobpl', 'bpl');
    const idxCwsn = idxOf('studentdisability', 'cwsn1', 'cwsn');

    const knownSet = new Set([
      idxUid, idxStuId, idxName, idxFather, idxMother, idxSurname, idxDob, idxDoa,
      idxGender, idxCat, idxRel, idxStd, idxGr, idxMob, idxBank, idxIfsc,
      idxAtt, idxMed, idxDist, idxBlock, idxVil, idxBpl, idxCwsn
    ].filter((x) => x !== -1));

    const students = [];
    const rawRows = [];
    let hasPager = false;
    for (let i = 1; i < rows.length; i++) {
      const cells = Array.from(rows[i].querySelectorAll('td'));
      if (cells.length <= 3 && /\b1\b.*\b2\b/.test(rows[i].innerText)) { hasPager = true; continue; }
      if (cells.length < 4) continue;
      const cellVals = cells.map((c) => (c.innerText || '').replace(/[\r\n\t]+/g, ' ').trim());
      const get = (idx) => (idx !== -1 && cellVals[idx] !== undefined ? cellVals[idx] : '');

      const uidRaw = get(idxUid);
      const stuIdRaw = get(idxStuId);
      const firstName = get(idxName);
      const fatherName = get(idxFather);
      const motherName = get(idxMother);
      const surname = get(idxSurname);
      const fullName = [firstName, fatherName, surname].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || firstName;
      const dob = get(idxDob);
      const gender = get(idxGender);
      const stdClass = get(idxStd);

      if (!firstName && !uidRaw) continue;
      const ssaMatch = uidRaw.match(/\d{18}/) || stuIdRaw.match(/\d{18}/);
      const ssaCode = ssaMatch ? ssaMatch[0] : (uidRaw.replace(/\D/g, '').length >= 14 ? uidRaw.replace(/\D/g, '') : '');
      const isNewEntryStd = /bal|bv|^0$|^1$|^2$/i.test(stdClass.replace(/std|class|\s/gi, ''));

      const extraFields = {};
      rawHeaders.forEach((hdr, ci) => {
        if (!knownSet.has(ci) && hdr && cellVals[ci]) {
          extraFields[hdr] = cellVals[ci];
        }
      });

      rawRows.push(cellVals);
      students.push({
        ssaCode,
        aadharNo: !ssaMatch && /\d{12}/.test(uidRaw) ? uidRaw.match(/\d{12}/)[0] : '',
        name: fullName,
        fatherName,
        motherName,
        dob,
        doa: get(idxDoa),
        gender,
        category: get(idxCat),
        religion: get(idxRel),
        stdClass,
        grNo: get(idxGr),
        mobile: get(idxMob),
        bankAcc: get(idxBank),
        bankIfsc: get(idxIfsc),
        presDays: get(idxAtt),
        medium: get(idxMed),
        district: get(idxDist),
        taluka: get(idxBlock),
        village: get(idxVil),
        bpl: get(idxBpl),
        cwsn: get(idxCwsn),
        extraFields,
        ssaEntryType: (!ssaCode && isNewEntryStd) ? 'NEW_BALVATIKA_STD12' : 'UPDATE_EXISTING'
      });
    }
    if (hasPager && window.SSUSelectorEngine?.showStatusPill) {
      window.SSUSelectorEngine.showStatusPill(`⚠️ Page 1 (${students.length} rows) Synced — બીજા પેજ માટે "All" સિલેક્ટ કરો!`, 'warn');
    }
    return { students, rawHeaders, rawRows };
  }

  let _ssaScrapeLock = false;

  async function handleScrape(msg = {}) {
    if (_ssaScrapeLock) {
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'SS Gujarat Sync in progress...' };
    }
    _ssaScrapeLock = true;
    try {
      return await handleScrapeInner(msg);
    } catch (err) {
      return { ok: false, portalId: PORTAL_ID, error: err?.message || 'SS Gujarat scrape error' };
    } finally {
      _ssaScrapeLock = false;
    }
  }

  async function handleScrapeInner(msg = {}) {
    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const hrefLower = window.location.href.toLowerCase();

    if (hrefLower.includes('ctelogin') || hrefLower.includes('login.aspx')) {
      window.SSUSelectorEngine.showStatusPill('🔐 SS Gujarat Login & Captcha પૂર્ણ કરો — પછી ઓટોમેટિક Sync શરૂ થશે!', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Waiting for SS Gujarat login...' };
    }
    if (hrefLower.includes('error') || hrefLower.includes('sessionexpired')) {
      window.SSUSelectorEngine.showStatusPill('⚠️ SS Gujarat Session પૂર્ણ થયું — ફરી Login કરો!', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'SS Gujarat session expired. Please login again.' };
    }

    const syncDoneStore = (await chrome.storage.local.get(['ssu_ssa_sync_done'])).ssu_ssa_sync_done;
    if (syncDoneStore && (Date.now() - syncDoneStore.at < 20000)) {
      await chrome.storage.local.remove('ssu_ssa_sync_done');
      return { ok: true, portalId: PORTAL_ID, count: syncDoneStore.count, mode: syncDoneStore.mode || 'Full' };
    }

    const syncStore = (await chrome.storage.local.get(['ssu_ssa_sync_state'])).ssu_ssa_sync_state;
    const isSyncFresh = syncStore && syncStore.active && (Date.now() - (syncStore.updatedAt || 0) < 180000);

    if (isSyncFresh && syncStore.phase === 'manage_classes' && hrefLower.includes('studententrypagestdwise')) {
      const tileIds = Array.from(document.querySelectorAll('.std-tile[id]')).map((el) => el.id);
      const nextIdx = syncStore.tileIdx || 0;
      if (nextIdx >= tileIds.length) {
        await chrome.storage.local.set({ ssu_ssa_sync_state: { ...syncStore, active: true, phase: 'teachers', updatedAt: Date.now() } });
        window.SSUSelectorEngine.showStatusPill(`✅ Clean DOB/Section Synced (${syncStore.cleanDobCount || 0}) — Fetching Teachers...`, 'info');
        window.location.href = 'https://www.ssgujarat.org/TeacherList.aspx';
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening TeacherList.aspx...' };
      }
      const targetTileId = tileIds[nextIdx];
      const tileEl = document.getElementById(targetTileId);
      await chrome.storage.local.set({
        ssu_ssa_sync_state: { ...syncStore, active: true, phase: 'manage_classes', tileIds, tileIdx: nextIdx, managePageUrl: window.location.href, updatedAt: Date.now() }
      });
      window.SSUSelectorEngine.showStatusPill(`📚 [${nextIdx + 1}/${tileIds.length}] Opening ${targetTileId.replace('std-tile-', '')} for Clean DOB...`, 'info');
      if (tileEl) tileEl.click();
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: `Opening ${targetTileId}...` };
    }

    if (isSyncFresh && syncStore.phase === 'manage_classes' && (hrefLower.includes('managestudents.aspx') || hrefLower.includes('preprimarymanagestudents.aspx'))) {
      if (hrefLower.includes('preprimarymanagestudents')) {
        const lenSel = document.querySelector('.dataTables_length select, select[name*="GvReport_length"]');
        if (lenSel && lenSel.value !== '-1') {
          const allOpt = Array.from(lenSel.options || []).find((o) => o.value === '-1' || /^all$/i.test((o.text || '').trim()));
          if (allOpt) {
            lenSel.value = allOpt.value;
            lenSel.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 400));
          }
        }
      }
      const cleanList = [];
      const gv = document.querySelector('#ctl00_ContentPlaceHolder1_GvReport');
      if (gv) {
        Array.from(gv.querySelectorAll('tr')).slice(1).forEach((tr) => {
          const tds = Array.from(tr.querySelectorAll('td'));
          if (hrefLower.includes('preprimarymanagestudents')) {
            if (tds.length < 6) return;
            const ssaM = (tds[0]?.innerText || '').match(/\d{18}/);
            const fullName = [tds[1]?.innerText, tds[2]?.innerText, tds[4]?.innerText].map((x) => (x || '').trim()).filter(Boolean).join(' ');
            const dob = (tds[5]?.innerText || '').trim();
            if (fullName || ssaM) cleanList.push({ ssaCode: ssaM ? ssaM[0] : '', name: fullName, dob, stdClass: 'Balvatika' });
          } else {
            if (tds.length < 7) return;
            const ssaM = (tds[1]?.innerText || '').match(/\d{18}/);
            const nameRaw = (tds[2]?.innerText || '').replace(/\s+/g, ' ').trim();
            const cleanName = nameRaw.split(/\s*F:/i)[0].trim();
            const dates = (tds[3]?.innerText || '').match(/\d{2}\/\d{2}\/\d{4}/g) || [];
            const grNo = (tds[4]?.innerText || '').trim();
            const stdClass = (tds[5]?.innerText || '').trim();
            const section = (tds[6]?.innerText || '').trim();
            if (cleanName || ssaM) cleanList.push({ ssaCode: ssaM ? ssaM[0] : '', name: cleanName || nameRaw, dob: dates[0] || '', doa: dates[1] || '', grNo, stdClass, section });
          }
        });
      }
      if (cleanList.length > 0) {
        await new Promise((res) => {
          const t = setTimeout(res, 2500);
          chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: cleanList, kpis: {} },
            () => { clearTimeout(t); res(); }
          );
        });
      }
      const nextIdx = (syncStore.tileIdx || 0) + 1;
      const totalTiles = (syncStore.tileIds || []).length || 9;
      const newDobCount = (syncStore.cleanDobCount || 0) + cleanList.length;
      if (nextIdx < totalTiles && syncStore.managePageUrl) {
        await chrome.storage.local.set({ ssu_ssa_sync_state: { ...syncStore, active: true, phase: 'manage_classes', tileIdx: nextIdx, cleanDobCount: newDobCount, updatedAt: Date.now() } });
        window.SSUSelectorEngine.showStatusPill(`✅ +${cleanList.length} Clean DOBs — Next Class [${nextIdx + 1}/${totalTiles}]...`, 'info');
        window.location.href = syncStore.managePageUrl;
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Returning to class tiles...' };
      }
      await chrome.storage.local.set({ ssu_ssa_sync_state: { ...syncStore, active: true, phase: 'teachers', cleanDobCount: newDobCount, updatedAt: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`✅ All Clean DOBs Merged (${newDobCount}) — Fetching Teachers...`, 'info');
      window.location.href = 'https://www.ssgujarat.org/TeacherList.aspx';
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening TeacherList.aspx...' };
    }

    if (isSyncFresh && syncStore.phase === 'teachers' && hrefLower.includes('teacherlist')) {
      const tRes = await handleScrapeTeachers();
      const nextUrl = syncStore.cwsnUrl || '';
      if (nextUrl) {
        await chrome.storage.local.set({ ssu_ssa_sync_state: { ...syncStore, phase: 'cwsn', teachersCount: tRes.count || 0, updatedAt: Date.now() } });
        window.SSUSelectorEngine.showStatusPill(`👩‍🏫 ${tRes.count || 0} Teachers Synced — Opening CWSN Report...`, 'info');
        window.location.href = nextUrl;
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening CWSNStudentReport.aspx...' };
      }
      await chrome.storage.local.remove(['ssu_ssa_sync_state', 'ssu_gssp_auto_start']);
      await chrome.storage.local.set({ ssu_ssa_sync_done: { count: syncStore.count || 0, mode: `45-Col + ${tRes.count || 0} Teachers`, at: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`🎉 SS Gujarat Sync Complete: ${syncStore.count || 0} Students + ${tRes.count || 0} Teachers!`, 'ok');
      setTimeout(() => { try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {} }, 4500);
      return { ok: true, portalId: PORTAL_ID, count: syncStore.count || 0, mode: `45-Col + ${tRes.count || 0} Teachers` };
    }

    if (isSyncFresh && syncStore.phase === 'cwsn' && hrefLower.includes('cwsnstudentreport')) {
      const { rawHeaders, rawRows } = scrapeStudentGrid({ studentGrid: ['#ctl00_ContentPlaceHolder1_GvStudentList', 'table'] });
      if (rawRows.length > 0 && rawHeaders.length > 0) {
        await new Promise((res) => {
          const t = setTimeout(res, 2500);
          chrome.runtime.sendMessage(
            { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'ssaCwsnReport', label: 'SSA CWSN 43-Col', headers: rawHeaders, rows: rawRows },
            () => { clearTimeout(t); res(); }
          );
        });
      }
      await chrome.storage.local.remove(['ssu_ssa_sync_state', 'ssu_gssp_auto_start']);
      const modeStr = `Full (${syncStore.teachersCount || 0} Teachers, ${rawRows.length} CWSN)`;
      await chrome.storage.local.set({ ssu_ssa_sync_done: { count: syncStore.count || 0, mode: modeStr, at: Date.now() } });
      window.SSUSelectorEngine.showStatusPill(`🎉 SS Gujarat Full Sync: ${syncStore.count || 0} Students + ${syncStore.teachersCount || 0} Teachers + ${rawRows.length} CWSN!`, 'ok');
      setTimeout(() => { try { chrome.runtime.sendMessage({ type: 'SSU_CLOSE_MY_POPUP' }); } catch {} }, 4500);
      return { ok: true, portalId: PORTAL_ID, count: syncStore.count || 0, mode: modeStr };
    }

    const kpis = scrapeDashboardKpis();
    const { students, rawHeaders, rawRows } = scrapeStudentGrid(selectors);

    if (hrefLower.includes('schooldashboard') && msg.autoNavigate !== false) {
      if (kpis) chrome.runtime.sendMessage({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: [], kpis });
      const cwsnHref = document.getElementById('ctl00_ContentPlaceHolder1_Lnkcwsnstu')?.href || '';
      const paramVal = new URLSearchParams(window.location.search).get('PARAMETER') || '';
      const rawManage = document.getElementById('ctl00_ManageStudent')?.getAttribute('href') || '';
      const manageHref = rawManage.includes('StudentEntryPageStdWise')
        ? new URL(rawManage, window.location.origin).href
        : (paramVal ? `https://www.ssgujarat.org/StudentEntryPageStdWise.aspx?PARAMETER=${encodeURIComponent(paramVal)}` : '');
      const allLink = document.getElementById('ctl00_ContentPlaceHolder1_AnchAllStud201718') ||
        Array.from(document.querySelectorAll('a')).find((a) => (a.href || '').includes('StudentContentDetails.aspx'));
      if (allLink) {
        await chrome.storage.local.set({ ssu_ssa_sync_state: { active: true, phase: 'students', cwsnUrl: cwsnHref, manageUrl: manageHref, updatedAt: Date.now() } });
        window.SSUSelectorEngine.showStatusPill('🚀 Login Detected! Opening All 45-Col Student Details...', 'info');
        if (allLink.href && !allLink.href.startsWith('javascript:')) {
          window.location.href = allLink.href;
        } else {
          allLink.click();
        }
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening StudentContentDetails.aspx...' };
      }
    }

    if (msg.autoNavigate !== false && !hrefLower.includes('schooldashboard') && !hrefLower.includes('studentcontentdetails') && !hrefLower.includes('studententrypagestdwise') && !hrefLower.includes('managestudents') && !hrefLower.includes('preprimarymanagestudents') && !hrefLower.includes('teacherlist') && !hrefLower.includes('cwsnstudentreport')) {
      window.SSUSelectorEngine.showStatusPill('🚀 Opening SS Gujarat Dashboard for Auto-Sync...', 'info');
      window.location.href = 'https://www.ssgujarat.org/SchoolDashboard.aspx';
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Navigating to SchoolDashboard.aspx...' };
    }

    if (students.length === 0 && !kpis) {
      return {
        ok: false,
        portalId: PORTAL_ID,
        error: 'No student rows or dashboard KPIs found. Open SchoolDashboard or StudentContentDetails first.'
      };
    }

    const extraHeaderKeys = Array.from(new Set(students.flatMap((s) => Object.keys(s.extraFields || {}))));
    if (students.length > 0 && extraHeaderKeys.length > 0) {
      const compactHeaders = ['SSA_UID', 'StudentName', 'StudyingClass', ...extraHeaderKeys];
      const compactRows = students.map((s) => [s.ssaCode || s.aadharNo || '', s.name || '', s.stdClass || '', ...extraHeaderKeys.map((k) => s.extraFields?.[k] || '')]);
      await new Promise((res) => {
        const t = setTimeout(res, 2500);
        chrome.runtime.sendMessage(
          { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'ssaMasterExtra', label: 'SSA Extra Columns', headers: compactHeaders, rows: compactRows },
          () => { clearTimeout(t); res(); }
        );
      });
    }

    await new Promise((res) => {
      const t = setTimeout(res, 3000);
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students, kpis: kpis || { totalRecords: students.length } },
        () => { clearTimeout(t); res(); }
      );
    });

    if (hrefLower.includes('studentcontentdetails') && msg.autoNavigate !== false && students.length > 0) {
      const prevSync = (await chrome.storage.local.get(['ssu_ssa_sync_state'])).ssu_ssa_sync_state || {};
      if (prevSync.manageUrl) {
        await chrome.storage.local.set({
          ssu_ssa_sync_state: { ...prevSync, active: true, phase: 'manage_classes', count: students.length, updatedAt: Date.now() }
        });
        window.SSUSelectorEngine.showStatusPill(`📚 ${students.length} Students Synced — Fetching Clean DOB/Section...`, 'info');
        window.location.href = prevSync.manageUrl;
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening StudentEntryPageStdWise.aspx...' };
      }
      await chrome.storage.local.set({
        ssu_ssa_sync_state: { ...prevSync, active: true, phase: 'teachers', count: students.length, updatedAt: Date.now() }
      });
      window.SSUSelectorEngine.showStatusPill(`📚 ${students.length} Students Synced — Fetching TeacherList...`, 'info');
      window.location.href = 'https://www.ssgujarat.org/TeacherList.aspx';
      return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening TeacherList.aspx...' };
    }

    return {
      ok: true,
      portalId: PORTAL_ID,
      count: students.length,
      mode: kpis ? 'KPI + Table' : `45-Col Master (${rawHeaders.length} cols)`
    };
  }

  async function runSsaCascadeOrStaticFill(stu, rawStu, resumeState = null) {
    const E = window.SSUSelectorEngine;
    const aadharLocked = E.isVerifiedStatus(stu.aadharStatus);
    const bankLocked = E.isVerifiedStatus(stu.pfmsStatus) || E.isVerifiedStatus(stu.accStatus);
    let filled = 0;

    // A. Student New Entry (Birth Certificate CRS-RGI vs Manual Entry)
    const brnDd = document.getElementById('ctl00_ContentPlaceHolder1_ddlChildBirthCerti');
    const entryWizardOpen = Boolean(document.getElementById('ctl00_ContentPlaceHolder1_TxtStudName') || document.getElementById('ctl00_ContentPlaceHolder1_BtnSubmit'));
    if (brnDd && !entryWizardOpen) {
      const hasBrn = Boolean(rawStu.brnNo || rawStu.birthCertNo);
      const wantBrnVal = hasBrn ? '1' : (rawStu.noBrn ? '2' : '');
      if (wantBrnVal && brnDd.value !== wantBrnVal && E.setSelectValue(brnDd, wantBrnVal)) {
        await chrome.storage.local.set({ ssu_ssa_autofill_state: { active: true, studentIdx: resumeState?.studentIdx ?? 0, stepIdx: 0, updatedAt: Date.now() } });
        return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Selected Birth Certificate option, waiting postback...' };
      }
      if (hasBrn) {
        if (E.setInputValue(document.getElementById('ctl00_ContentPlaceHolder1_txtRGI_BRN'), rawStu.brnNo || rawStu.birthCertNo)) filled++;
      } else if (brnDd.value === '2' || rawStu.noBrn) {
        const reasonDd = document.getElementById('ctl00_ContentPlaceHolder1_ddlChildBirthCertiNotAvai');
        if (reasonDd && rawStu.birthCertReason && reasonDd.value === '0') {
          if (E.setSelectValue(reasonDd, rawStu.birthCertReason)) {
            await chrome.storage.local.set({ ssu_ssa_autofill_state: { active: true, studentIdx: resumeState?.studentIdx ?? 0, stepIdx: 0, updatedAt: Date.now() } });
            return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: 'Selected No-BRN reason, waiting postback...' };
          }
        }
        const manualCascade = [
          ['ctl00_ContentPlaceHolder1_ddlState', rawStu.birthState || 'Gujarat'],
          ['ctl00_ContentPlaceHolder1_DrpDistrictName', stu.district],
          ['ctl00_ContentPlaceHolder1_DrpTalukaName', stu.taluka],
          ['ctl00_ContentPlaceHolder1_DrpPanchayatName', rawStu.panchayat || stu.village],
          ['ctl00_ContentPlaceHolder1_drpVillageName', stu.village]
        ];
        for (const [sid, sval] of manualCascade) {
          const sel = document.getElementById(sid);
          if (!sel || sel.disabled || !sval) continue;
          const curTxt = (sel.options[sel.selectedIndex]?.text || '').toLowerCase();
          if (curTxt.includes(String(sval).toLowerCase())) continue;
          if (E.setSelectValue(sel, sval)) {
            if (sel.getAttribute('onchange')) {
              await chrome.storage.local.set({ ssu_ssa_autofill_state: { active: true, studentIdx: resumeState?.studentIdx ?? 0, stepIdx: 0, updatedAt: Date.now() } });
              return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: `Cascading ${sid}...` };
            }
            filled++;
          }
        }
      }
      return { ok: true, msg: `SS Gujarat New Entry pre-filled (${filled} fields). Click Get Details / Next to open 5-tab wizard.` };
    }

    // B. 5-Tab Wizard (All 5 tabs stay mounted in DOM simultaneously; skip disabled fields in Edit mode)
    const parts = String(stu.name || '').trim().split(/\s+/);
    const firstName = rawStu.firstName || parts[0] || '';
    const fatherName = stu.fatherName || (parts.length > 2 ? parts[1] : '');
    const surname = rawStu.surname || (parts.length > 1 ? parts[parts.length - 1] : '');
    const bplVal = /yes|1|true|હા/i.test(String(rawStu.bpl || '')) ? '1' : (/no|0|false|ના/i.test(String(rawStu.bpl || '')) ? '2' : '');
    const examVal = (rawStu.prevPerc || stu.prevPerc) ? '1' : '';
    const cwsnVal = /yes|1|true|હા/i.test(String(rawStu.cwsn || '')) ? '1' : '';

    // B1. Postback-safe Ordered Cascade Steps (1 __doPostBack per page load, auto-resumes after reload)
    const cascadeSteps = [
      { id: 'ctl00_ContentPlaceHolder1_ddldistrict', val: stu.district },
      { id: 'ctl00_ContentPlaceHolder1_ddlblock', val: stu.taluka },
      { id: 'ctl00_ContentPlaceHolder1_ddlvillage', val: stu.village },
      { id: 'ctl00_ContentPlaceHolder1_ddlSocialCategory', val: stu.category },
      { id: 'ctl00_ContentPlaceHolder1_ddlsubcaste', val: stu.caste },
      { id: 'ctl00_ContentPlaceHolder1_ddlLastExamAppeared', val: examVal },
      { id: 'ctl00_ContentPlaceHolder1_txt_NameofBank', val: bankLocked ? '' : stu.bankName },
      { id: 'ctl00_ContentPlaceHolder1_txt_Branch', val: bankLocked ? '' : (stu.bankBranch || rawStu.newBranchName) },
      { id: 'ctl00_ContentPlaceHolder1_TxtBelongToBPL', val: bplVal },
      { id: 'ctl00_ContentPlaceHolder1_ddlIncentive_Benefits_Facilities_Provided_Child', val: rawStu.incentives || '' },
      { id: 'ctl00_ContentPlaceHolder1_TxtFreeHostel', val: stu.hostelType || '' },
      { id: 'ctl00_ContentPlaceHolder1_ddlIsDiagnosed', val: cwsnVal },
      { id: 'ctl00_ContentPlaceHolder1_ddlDisability', val: cwsnVal === '1' ? (rawStu.cwsn || '') : '' },
      { id: 'ctl00_ContentPlaceHolder1_ddlCheckup_Specific_Learning_Disability', val: rawStu.sldCheck || '' }
    ];

    const startAt = resumeState?.stepIdx || 0;
    for (let si = startAt; si < cascadeSteps.length; si++) {
      const step = cascadeSteps[si];
      const sel = document.getElementById(step.id);
      if (!sel || sel.disabled || !step.val) continue;
      const curTxt = (sel.options[sel.selectedIndex]?.text || '').trim().toLowerCase();
      const curVal = String(sel.value || '').trim().toLowerCase();
      const targetLow = String(step.val).trim().toLowerCase();
      if (curVal === targetLow || curTxt === targetLow || curTxt.includes(targetLow)) continue;

      const hasPostback = (sel.getAttribute('onchange') || '').includes('__doPostBack');
      if (hasPostback) {
        await chrome.storage.local.set({
          ssu_ssa_autofill_state: { active: true, studentIdx: resumeState?.studentIdx ?? 0, stepIdx: si + 1, updatedAt: Date.now() }
        });
        if (E.setSelectValue(sel, step.val)) {
          E.showStatusPill(`🔄 SS Gujarat Cascade [${si + 1}/${cascadeSteps.length}]...`, 'info');
          return { ok: false, autoFilling: true, portalId: PORTAL_ID, error: `Cascading ${step.id}...` };
        }
      } else if (E.setSelectValue(sel, step.val)) {
        filled++;
      }
    }

    await chrome.storage.local.remove('ssu_ssa_autofill_state');

    // B2. All Non-Postback Text Inputs & Terminal Selects across Tabs 1–5
    const fieldPairs = [
      // Tab 1: Personal (Basic unlocked in New Entry, disabled in Edit)
      ['ctl00_ContentPlaceHolder1_TxtStudName', firstName],
      ['ctl00_ContentPlaceHolder1_TxtFatherName', fatherName],
      ['ctl00_ContentPlaceHolder1_TxtMotherName', stu.motherName],
      ['ctl00_ContentPlaceHolder1_TxtSurName', surname],
      ['ctl00_ContentPlaceHolder1_TxtDateOfBirth', stu.dob],
      ['ctl00_ContentPlaceHolder1_txt_aadharId', aadharLocked ? '' : stu.aadharNo],
      ['ctl00_ContentPlaceHolder1_txtStudentNameasperAadharcard', aadharLocked ? '' : stu.aadharName],
      ['ctl00_ContentPlaceHolder1_txtParentsMobile', stu.mobile],
      ['ctl00_ContentPlaceHolder1_txtEmailID', stu.email],
      // Tab 2: Education
      ['ctl00_ContentPlaceHolder1_TxtAdmissionNo', stu.grNo],
      ['ctl00_ContentPlaceHolder1_TxtAadhaarUniqueId', stu.ssaCode],
      ['ctl00_ContentPlaceHolder1_TxtDateOfAddmission', rawStu.doa || ''],
      ['ctl00_ContentPlaceHolder1_TxtPrevYearAtt', rawStu.presDays || stu.presDays || ''],
      ['ctl00_ContentPlaceHolder1_txtmarksobtained', rawStu.prevPerc || stu.prevPerc || ''],
      // Tab 3: Bank (Locked if PFMS/Bank already verified)
      ['ctl00_ContentPlaceHolder1_txt_BankAccountNumber', bankLocked ? '' : stu.bankAcc],
      ['ctl00_ContentPlaceHolder1_txt_AccountHolderName', bankLocked ? '' : (stu.bankHolder || stu.aadharName || stu.name)]
    ];

    for (const [id, val] of fieldPairs) {
      const el = document.getElementById(id);
      if (el && !el.disabled && !el.readOnly && val && E.setInputValue(el, val)) filled++;
    }

    const terminalSelects = [
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlGender'], labelPattern: /gender/i, value: stu.gender },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlHabitation'], labelPattern: /habitation/i, value: stu.habitation },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlMotherTongue'], labelPattern: /tongue|language/i, value: stu.motherTongue },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlReligion'], labelPattern: /religion/i, value: stu.religion },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlStudyingClass'], labelPattern: /studying\s*class/i, value: stu.stdClass },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlSection'], labelPattern: /section|division/i, value: stu.section || stu.division },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlMediumOfInstruction'], labelPattern: /medium/i, value: stu.medium },
      { selectors: ['#ctl00_ContentPlaceHolder1_txt_IFCSCODE'], labelPattern: /ifsc/i, value: bankLocked ? '' : stu.bankIfsc },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlKGBVhostel'], labelPattern: /kgbv/i, value: rawStu.kgbv || '' },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlTypeOf_Specific_Learning_Disability'], labelPattern: /sld/i, value: rawStu.sldType || '' }
    ];
    filled += await E.fillDropdownsByRules(terminalSelects, 200);

    const entryTag = stu.ssaEntryType === 'TRANSFER_IN'
      ? '🏫 Transfer-In'
      : (stu.ssaEntryType === 'NEW_BALVATIKA_STD12' ? '🆕 New (Bal/1-2)' : '✏️ Update');
    E.showStatusPill(`✅ SS Gujarat ${entryTag}: Filled ${filled} fields (All 5 Tabs)!`, 'ok');
    return { ok: true, msg: `SS Gujarat (${entryTag}) updated ${filled} fields for ${stu.name || 'student'}.` };
  }

  async function handleAutoFill(msg = {}) {
    const stored = await chrome.storage.local.get(['ssu_master_students', 'ssu_active_student_idx']);
    const list = stored.ssu_master_students || [];
    if (list.length === 0) {
      return { ok: false, error: 'Master student list is empty.' };
    }
    const idx = Number.isInteger(msg.studentIdx) ? msg.studentIdx : (stored.ssu_active_student_idx || 0);
    const rawStu = list[idx] || list[0];
    const stu = window.SSUSelectorEngine.resolveStudentIdentity(rawStu);
    return runSsaCascadeOrStaticFill(stu, rawStu, { studentIdx: idx, stepIdx: 0 });
  }

  // Auto-resume SS Gujarat 5-Tab Cascade across ASP.NET __doPostBack reloads
  setTimeout(async () => {
    const store = await chrome.storage.local.get(['ssu_ssa_autofill_state', 'ssu_master_students']);
    const st = store.ssu_ssa_autofill_state;
    if (st && st.active && (Date.now() - (st.updatedAt || 0) < 35000)) {
      const list = store.ssu_master_students || [];
      const rawStu = list[st.studentIdx] || list[0];
      if (rawStu) {
        const stu = window.SSUSelectorEngine.resolveStudentIdentity(rawStu);
        await runSsaCascadeOrStaticFill(stu, rawStu, st);
      }
    }
  }, 1200);

  async function handleScrapeDropdowns() {
    const schema = window.SSUSelectorEngine.scrapeAllSelects(PORTAL_ID);
    if (!schema.selects.length) {
      return { ok: false, portalId: PORTAL_ID, error: 'No dropdowns found on this page. Open Manage Students form first.' };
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

  // Self-Learning Dropdown Harvester + On-Demand Edit Form Auto-Capture on ManageStudents.aspx
  setTimeout(() => {
    const hrefLower = window.location.href.toLowerCase();
    if (hrefLower.includes('managestudents') || document.querySelectorAll('select').length >= 3) {
      handleScrapeDropdowns().then((r) => {
        if (r && (r.addedFields > 0 || r.addedOptions > 0) && window.SSUSelectorEngine?.showStatusPill) {
          window.SSUSelectorEngine.showStatusPill(`🎛️ SSA Auto-Learned +${r.addedOptions} New Options!`, 'ok');
        }
      }).catch(() => {});

      const ssaIdEl = document.getElementById('ctl00_ContentPlaceHolder1_TxtAadhaarUniqueId');
      const bankAccEl = document.getElementById('ctl00_ContentPlaceHolder1_txt_BankAccountNumber');
      const ssaCode = (ssaIdEl?.value || '').replace(/\D/g, '');
      if (ssaCode.length >= 14) {
        const readSel = (id) => {
          const s = document.getElementById(id);
          return s && s.selectedIndex > 0 ? (s.options[s.selectedIndex]?.text || '').trim() : '';
        };
        const captured = {
          ssaCode,
          name: [document.getElementById('ctl00_ContentPlaceHolder1_TxtStudName')?.value, document.getElementById('ctl00_ContentPlaceHolder1_TxtFatherName')?.value, document.getElementById('ctl00_ContentPlaceHolder1_TxtSurName')?.value].filter(Boolean).join(' ').trim(),
          mobile: (document.getElementById('ctl00_ContentPlaceHolder1_txtParentsMobile')?.value || '').trim(),
          caste: readSel('ctl00_ContentPlaceHolder1_ddlsubcaste'),
          bankAcc: (bankAccEl?.value || '').trim(),
          bankName: readSel('ctl00_ContentPlaceHolder1_txt_NameofBank'),
          bankBranch: readSel('ctl00_ContentPlaceHolder1_txt_Branch'),
          bankIfsc: readSel('ctl00_ContentPlaceHolder1_txt_IFCSCODE'),
          bankHolder: (document.getElementById('ctl00_ContentPlaceHolder1_txt_AccountHolderName')?.value || '').trim(),
          prevPerc: (document.getElementById('ctl00_ContentPlaceHolder1_txtmarksobtained')?.value || '').trim()
        };
        chrome.runtime.sendMessage({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: [captured], kpis: {} });
      }
    }
  }, 1800);

  async function handleScrapeTeachers() {
    const table = window.SSUSelectorEngine.queryFirst([
      '#ctl00_ContentPlaceHolder1_GvTeacher',
      '#ctl00_ContentPlaceHolder1_GvStaff',
      '#ctl00_ContentPlaceHolder1_GvReport',
      'table'
    ]);
    const teachers = [];
    if (table) {
      const rows = Array.from(table.querySelectorAll('tr'));
      const headers = rows[0] ? Array.from(rows[0].querySelectorAll('th, td')).map((el) => el.innerText.trim().toLowerCase()) : [];
      const idxOf = (kw) => headers.findIndex((h) => h.includes(kw));
      const idxName = idxOf('name');
      const idxMob = idxOf('mobile') !== -1 ? idxOf('mobile') : idxOf('phone');
      const idxEmail = idxOf('email');
      const idxDesig = idxOf('desig') !== -1 ? idxOf('desig') : idxOf('post');
      const idxId = idxOf('code') !== -1 ? idxOf('code') : idxOf('id');

      for (let i = 1; i < rows.length; i++) {
        const tds = Array.from(rows[i].querySelectorAll('td')).map((td) => td.innerText.replace(/\s+/g, ' ').trim());
        if (tds.length < 2) continue;
        const name = idxName !== -1 ? tds[idxName] : (tds[1] || tds[0] || '');
        if (!name || /total|sr\.?no/i.test(name)) continue;
        teachers.push({
          name,
          email: idxEmail !== -1 ? (tds[idxEmail] || '') : (tds.find((x) => x.includes('@')) || ''),
          mobile: idxMob !== -1 ? (tds[idxMob] || '') : (tds.find((x) => /^\d{10}$/.test(x)) || ''),
          role: idxDesig !== -1 ? (tds[idxDesig] || 'Teacher') : 'Teacher',
          subjects: '',
          classes: '',
          teacherId: idxId !== -1 ? (tds[idxId] || '') : (tds[0] || '')
        });
      }
    }
    if (teachers.length === 0) {
      return { ok: false, portalId: PORTAL_ID, error: 'No teacher rows found. Open Staff / Teacher Details page on SS Gujarat first.' };
    }
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve({ ok: true, portalId: PORTAL_ID, count: teachers.length, teachers }), 2500);
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_TEACHERS', portalId: PORTAL_ID, teachers },
        (res) => { clearTimeout(t); resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: teachers.length, teachers }); }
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

  // Self-driving post-login auto-sync across SS Gujarat pages
  setTimeout(async () => {
    const hrefLower = window.location.href.toLowerCase();
    if (hrefLower.includes('ctelogin') || hrefLower.includes('login.aspx')) {
      window.SSUSelectorEngine.showStatusPill('🔐 SS Gujarat Login & Captcha પૂર્ણ કરો — પછી ઓટોમેટિક Sync શરૂ થશે!', 'warn');
      return;
    }
    const store = await chrome.storage.local.get(['ssu_gssp_auto_start', 'ssu_ssa_sync_state']);
    const auto = store.ssu_gssp_auto_start;
    let autoActive = auto === true || (auto && auto.active && (Date.now() - (auto.startedAt || 0) < 600000));
    if (!autoActive && window.name === 'ssu_portal_win') {
      autoActive = true;
      await chrome.storage.local.set({ ssu_gssp_auto_start: { active: true, startedAt: Date.now() } });
    }
    const syncFresh = store.ssu_ssa_sync_state?.active && (Date.now() - (store.ssu_ssa_sync_state.updatedAt || 0) < 180000);
    if (autoActive || syncFresh) {
      await handleScrape({ autoNavigate: true });
    }
  }, 1000);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill }));
  } else {
    window.SSUSelectorEngine.mountFloatingDock({ portalId: PORTAL_ID, onScrape: handleScrape, onDropdowns: handleScrapeDropdowns, onAutoFill: handleAutoFill });
  }
})();
