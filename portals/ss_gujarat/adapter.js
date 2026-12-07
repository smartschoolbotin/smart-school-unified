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
      selectors.studentGrid || ['#ctl00_ContentPlaceHolder1_GvReport', 'table']
    );
    if (!table) return [];
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length < 2) return [];

    const headers = Array.from(rows[0].querySelectorAll('th, td')).map((el) => el.innerText.trim().toLowerCase());
    const idxOf = (kw) => headers.findIndex((h) => h.includes(kw));

    const idxUid = idxOf('aadhaar') !== -1 ? idxOf('aadhaar') : idxOf('uid');
    const idxName = idxOf('name');
    const idxDob = idxOf('dob') !== -1 ? idxOf('dob') : idxOf('birth');
    const idxGender = idxOf('gender');
    const idxStd = idxOf('std') !== -1 ? idxOf('std') : idxOf('class');
    const idxGr = idxOf('admission') !== -1 ? idxOf('admission') : idxOf('gr');
    const idxMob = idxOf('mobile') !== -1 ? idxOf('mobile') : idxOf('phone');
    const idxBank = idxOf('bank');
    const idxIfsc = idxOf('ifsc');

    const students = [];
    let hasPager = false;
    for (let i = 1; i < rows.length; i++) {
      const cells = Array.from(rows[i].querySelectorAll('td'));
      if (cells.length <= 3 && /\b1\b.*\b2\b/.test(rows[i].innerText)) { hasPager = true; continue; }
      if (cells.length < 4) continue;
      const uidRaw = idxUid !== -1 ? (cells[idxUid]?.innerText || '').trim() : '';
      const name = idxName !== -1 ? (cells[idxName]?.innerText || '').trim() : '';
      const dob = idxDob !== -1 ? (cells[idxDob]?.innerText || '').trim() : '';
      const gender = idxGender !== -1 ? (cells[idxGender]?.innerText || '').trim() : '';
      const stdClass = idxStd !== -1 ? (cells[idxStd]?.innerText || '').trim() : '';

      if (!name && !uidRaw) continue;
      const ssaMatch = uidRaw.match(/\d{18}/);
      const ssaCode = ssaMatch ? ssaMatch[0] : '';
      const isNewEntryStd = /bal|bv|^0$|^1$|^2$/i.test(stdClass.replace(/std|class|\s/gi, ''));
      students.push({
        ssaCode,
        aadharNo: !ssaMatch && /\d{12}/.test(uidRaw) ? uidRaw.match(/\d{12}/)[0] : '',
        name,
        dob,
        gender,
        stdClass,
        grNo: idxGr !== -1 ? (cells[idxGr]?.innerText || '').trim() : '',
        mobile: idxMob !== -1 ? (cells[idxMob]?.innerText || '').trim() : '',
        bankAcc: idxBank !== -1 ? (cells[idxBank]?.innerText || '').trim() : '',
        bankIfsc: idxIfsc !== -1 ? (cells[idxIfsc]?.innerText || '').trim() : '',
        ssaEntryType: (!ssaCode && isNewEntryStd) ? 'NEW_BALVATIKA_STD12' : 'UPDATE_EXISTING'
      });
    }
    if (hasPager && window.SSUSelectorEngine?.showStatusPill) {
      window.SSUSelectorEngine.showStatusPill(`⚠️ Page 1 (${students.length} rows) Synced — બીજા પેજ માટે "All" સિલેક્ટ કરો!`, 'warn');
    }
    return students;
  }

  async function handleScrape() {
    const cfg = await getConfig();
    const selectors = cfg.selectors || {};
    const kpis = scrapeDashboardKpis();
    const students = scrapeStudentGrid(selectors);

    if (students.length === 0 && !kpis) {
      return {
        ok: false,
        portalId: PORTAL_ID,
        error: 'No student rows or dashboard KPIs found. Open SchoolDashboard or Manage Students first.'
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
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlCategory', 'select[id*="Category"]'], labelPattern: /category/i, value: stu.category },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlCaste', 'select[id*="Caste"]'], labelPattern: /caste/i, value: stu.caste },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlReligion', 'select[id*="Religion"]'], labelPattern: /religion/i, value: stu.religion },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlMotherTongue', 'select[id*="Tongue"]'], labelPattern: /tongue|language/i, value: stu.motherTongue },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlStd', 'select[id*="Std"]', 'select[id*="Class"]'], labelPattern: /standard|class/i, value: stu.stdClass },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlDivision', 'select[id*="Div"]'], labelPattern: /division|section/i, value: stu.section || stu.division },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlMedium', 'select[id*="Medium"]'], labelPattern: /medium/i, value: stu.medium },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlDistrict', 'select[id*="District"]'], labelPattern: /district/i, value: stu.district },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlTaluka', 'select[id*="Taluka"]'], labelPattern: /taluka|block/i, value: stu.taluka },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlVillage', 'select[id*="Village"]'], labelPattern: /village|habitation/i, value: stu.village || stu.habitation },
      { selectors: ['#ctl00_ContentPlaceHolder1_ddlBankName', 'select[id*="Bank"]'], labelPattern: /bank\s*name|ddlbank/i, value: bankLocked ? '' : stu.bankName }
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
        (res) => resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: schema.count, schema })
      );
    });
  }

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
      handleScrape().then(sendResponse);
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
