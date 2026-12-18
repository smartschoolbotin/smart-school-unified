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
      chrome.runtime.sendMessage({ type: 'SSU_GET_CONFIG' }, (res) => {
        resolve(res?.config?.portals?.[PORTAL_ID] || {});
      });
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
    const table = window.SSUSelectorEngine.queryFirst(
      selectors.studentGrid || ['#ctl00_ContentPlaceHolder1_GvReport', 'table[id*="Gv"]', 'table']
    );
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

  async function handleScrape(msg = {}) {
    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const hrefLower = window.location.href.toLowerCase();

    if (hrefLower.includes('ctelogin') || hrefLower.includes('login.aspx')) {
      window.SSUSelectorEngine.showStatusPill('🔐 SS Gujarat Login & Captcha પૂર્ણ કરો — પછી ઓટોમેટિક Sync શરૂ થશે!', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Waiting for SS Gujarat login...' };
    }

    const kpis = scrapeDashboardKpis();
    const { students, rawHeaders, rawRows } = scrapeStudentGrid(selectors);

    if (hrefLower.includes('schooldashboard') && msg.autoNavigate !== false) {
      if (kpis) chrome.runtime.sendMessage({ type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students: [], kpis });
      const allLink = document.getElementById('ctl00_ContentPlaceHolder1_AnchAllStud201718') ||
        Array.from(document.querySelectorAll('a')).find((a) => (a.href || '').includes('StudentContentDetails.aspx'));
      if (allLink) {
        window.SSUSelectorEngine.showStatusPill('🚀 Login Detected! Opening All 45-Col Student Details...', 'info');
        allLink.click();
        return { ok: false, navigating: true, portalId: PORTAL_ID, error: 'Opening StudentContentDetails.aspx...' };
      }
    }

    if (students.length === 0 && !kpis) {
      return {
        ok: false,
        portalId: PORTAL_ID,
        error: 'No student rows or dashboard KPIs found. Open SchoolDashboard or StudentContentDetails first.'
      };
    }

    if (rawRows.length > 0 && rawHeaders.length > 0) {
      await new Promise((res) => chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_EXTRAS', portalId: PORTAL_ID, key: 'ssaMasterExtra', label: 'SSA 45-Col Master', headers: rawHeaders, rows: rawRows },
        () => res()
      ));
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
          mode: kpis ? 'KPI + Table' : `45-Col Master (${rawHeaders.length} cols)`
        })
      );
    });
  }

  async function handleAutoFill(msg = {}) {
    const stored = await chrome.storage.local.get(['ssu_master_students', 'ssu_active_student_idx']);
    const list = stored.ssu_master_students || [];
    if (list.length === 0) {
      return { ok: false, error: 'Master student list is empty.' };
    }

    const idx = Number.isInteger(msg.studentIdx) ? msg.studentIdx : (stored.ssu_active_student_idx || 0);
    const E = window.SSUSelectorEngine;
    const stu = E.resolveStudentIdentity(list[idx] || list[0]);
    let filled = 0;

    const aadharLocked = E.isVerifiedStatus(stu.aadharStatus);
    const bankLocked = E.isVerifiedStatus(stu.pfmsStatus) || E.isVerifiedStatus(stu.accStatus);

    // All 5 tabs of ManageStudents.aspx stay mounted in DOM simultaneously
    const fieldPairs = [
      // Tab 1: Personal (Aadhaar locked if already verified)
      ['ctl00_ContentPlaceHolder1_txt_aadharId', aadharLocked ? '' : stu.aadharNo],
      ['ctl00_ContentPlaceHolder1_txtStudentNameasperAadharcard', aadharLocked ? '' : stu.aadharName],
      ['ctl00_ContentPlaceHolder1_txtParentsMobile', stu.mobile],
      // Tab 2: Education
      ['ctl00_ContentPlaceHolder1_TxtAdmissionNo', stu.grNo],
      ['ctl00_ContentPlaceHolder1_TxtAadhaarUniqueId', stu.ssaCode],
      // Tab 3: Bank (Locked if PFMS/Bank already verified)
      ['ctl00_ContentPlaceHolder1_txt_BankAccountNumber', bankLocked ? '' : stu.bankAcc],
      ['ctl00_ContentPlaceHolder1_txt_AccountHolderName', bankLocked ? '' : (stu.bankHolder || stu.name)],
      ['ctl00_ContentPlaceHolder1_txt_IFCSCODE', bankLocked ? '' : stu.bankIfsc]
    ];

    for (const [id, val] of fieldPairs) {
      if (val && E.setInputValue(document.getElementById(id), val)) filled++;
    }

    const dropdownRules = [
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlGender', 'select[id*="Gender"]'], labelPattern: /gender/i, value: stu.gender },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlSocialCategory', '#ctl00_ContentPlaceHolder1_ddlCategory'], labelPattern: /social\s*category|category/i, value: stu.category },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlsubcaste', '#ctl00_ContentPlaceHolder1_ddlCaste'], labelPattern: /sub\s*caste|caste/i, value: stu.caste },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlReligion', 'select[id*="Religion"]'], labelPattern: /religion/i, value: stu.religion },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlMotherTongue', 'select[id*="Tongue"]'], labelPattern: /tongue|language/i, value: stu.motherTongue },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlStudyingClass', '#ctl00_ContentPlaceHolder1_ddlStd'], labelPattern: /studying\s*class|standard|class/i, value: stu.stdClass },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlSection', '#ctl00_ContentPlaceHolder1_ddlDivision'], labelPattern: /section|division/i, value: stu.section || stu.division },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlMediumOfInstruction', '#ctl00_ContentPlaceHolder1_ddlMedium'], labelPattern: /medium/i, value: stu.medium },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddldistrict', '#ctl00_ContentPlaceHolder1_ddlDistrict'], labelPattern: /district/i, value: stu.district },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlblock', '#ctl00_ContentPlaceHolder1_ddlTaluka'], labelPattern: /block|taluka/i, value: stu.taluka },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlvillage', '#ctl00_ContentPlaceHolder1_ddlVillage'], labelPattern: /village/i, value: stu.village },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlHabitation'], labelPattern: /habitation/i, value: stu.habitation },
      { selectors: ['#ctl00_ContentPlaceHolder1_txt_NameofBank', '#ctl00_ContentPlaceHolder1_ddlBankName'], labelPattern: /bank\s*name|nameofbank/i, value: bankLocked ? '' : stu.bankName },
      { selectors: ['#ctl00_ContentPlaceHolder1_txt_Branch'], labelPattern: /branch/i, value: bankLocked ? '' : stu.bankBranch },
      { selectors: ['#ctl00_ContentPlaceHolder1_txt_IFCSCODE'], labelPattern: /ifsc/i, value: bankLocked ? '' : stu.bankIfsc }
    ];
    filled += await E.fillDropdownsByRules(dropdownRules, 500);

    const entryTag = stu.ssaEntryType === 'TRANSFER_IN'
      ? '🏫 Transfer-In'
      : (stu.ssaEntryType === 'NEW_BALVATIKA_STD12' ? '🆕 New (Bal/1-2)' : '✏️ Update');
    E.showStatusPill(`SS Gujarat ${entryTag}: Filled ${filled} fields`, 'ok');
    return { ok: true, msg: `SS Gujarat (${entryTag}) updated ${filled} fields for ${stu.name || 'student'}.` };
  }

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

  // Self-Learning Dropdown Harvester on ManageStudents.aspx
  setTimeout(() => {
    const hrefLower = window.location.href.toLowerCase();
    if (hrefLower.includes('managestudents') || document.querySelectorAll('select').length >= 3) {
      handleScrapeDropdowns().then((r) => {
        if (r && (r.addedFields > 0 || r.addedOptions > 0) && window.SSUSelectorEngine?.showStatusPill) {
          window.SSUSelectorEngine.showStatusPill(`🎛️ SSA Auto-Learned +${r.addedOptions} New Options!`, 'ok');
        }
      }).catch(() => {});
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
      handleScrape(msg).then(sendResponse);
      return true;
    }
    if (msg?.action === 'SSU_SCRAPE_TEACHERS') {
      handleScrapeTeachers().then(sendResponse);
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
