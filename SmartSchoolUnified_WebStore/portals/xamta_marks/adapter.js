/**
 * Xamta Marks Entry Portal Adapter (saral.gujaratvsk.org/#/student)
 * Runs inside SwiftChat /chat/webview iframe (`all_frames: true`).
 */
(function () {
  if (window.__SSU_XAMTA_ADAPTER__) return;
  window.__SSU_XAMTA_ADAPTER__ = true;

  const PORTAL_ID = 'xamta_marks';

  function isSaralPage() {
    return window.location.hostname.includes('saral.gujaratvsk.org');
  }

  async function scrapeCurrentStudent() {
    if (!isSaralPage()) return [];
    const uidEl = document.getElementById('studentAadhaeUuid');
    const comboInput = document.querySelector('ng-select[placeholder="Select Student"] div[role="combobox"] input[type="text"]');
    const labelEl = document.querySelector('ng-select[placeholder="Select Student"] .ng-value-label');
    const name = (labelEl?.innerText || comboInput?.value || '').trim();
    const uid = (uidEl?.value || '').trim();

    if (!name && !uid) return [];
    const isSsa = /^\d{18}$/.test(uid);
    return [{
      name,
      ssaCode: isSsa ? uid : '',
      aadharNo: !isSsa && /^\d{12}$/.test(uid) ? uid : ''
    }];
  }

  async function handleScrape() {
    if (!isSaralPage()) {
      window.SSUSelectorEngine?.showStatusPill('⏳ Xamta -> Enter Marks વેબવ્યુ ખોલો...', 'warn');
      return { ok: false, waitingLogin: true, portalId: PORTAL_ID, error: 'Open Xamta -> Enter Marks webview first.' };
    }
    const students = await scrapeCurrentStudent();
    if (students.length === 0) {
      return { ok: false, portalId: PORTAL_ID, error: 'Select a student in Xamta Enter Marks first.' };
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_DATA', portalId: PORTAL_ID, students },
        (res) => resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: students.length })
      );
    });
  }

  async function handleAutoFill(msg = {}) {
    if (!isSaralPage()) {
      return { ok: false, error: 'Open Xamta -> Enter Marks webview first.' };
    }
    const stored = await chrome.storage.local.get(['ssu_master_students', 'ssu_active_student_idx']);
    const list = stored.ssu_master_students || [];
    if (list.length === 0) {
      return { ok: false, error: 'Master student list is empty.' };
    }

    const idx = Number.isInteger(msg.studentIdx) ? msg.studentIdx : (stored.ssu_active_student_idx || 0);
    const E = window.SSUSelectorEngine;
    const stu = E ? E.resolveStudentIdentity(list[idx] || list[0]) : (list[idx] || list[0]);

    // Type student name into ng-select search box
    const comboInput = document.querySelector('ng-select[placeholder="Select Student"] div[role="combobox"] input[type="text"]');
    if (comboInput && stu.name) {
      comboInput.focus();
      comboInput.value = stu.name;
      comboInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Default to Present if attendance status is not explicitly Absent
    const isAbsent = /absent/i.test(String(stu.attendanceStatus || ''));
    const radioLabel = document.querySelector(isAbsent ? 'label[for="radioAbsent"]' : 'label[for="radioPresent"]');
    if (radioLabel) radioLabel.click();

    // Fill dynamic score/question inputs if student has marks
    let filledMarks = 0;
    if (!isAbsent && stu.marks) {
      const scoreInputs = Array.from(document.querySelectorAll('app-student input[type="number"], app-student input[type="text"].form-control:not([disabled])'));
      const vals = Array.isArray(stu.marks) ? stu.marks : Object.values(stu.marks);
      scoreInputs.forEach((inp, i) => {
        if (vals[i] !== undefined && vals[i] !== null && vals[i] !== '') {
          inp.focus();
          inp.value = String(vals[i]);
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
          filledMarks++;
        }
      });
    }

    return { ok: true, msg: `Xamta Auto-Fill searched "${stu.name || 'student'}", marked ${isAbsent ? 'Absent' : 'Present'}, filled ${filledMarks} mark fields.` };
  }

  async function handleScrapeDropdowns() {
    const schema = window.SSUSelectorEngine.scrapeAllSelects(PORTAL_ID);
    if (!schema.selects.length) {
      return { ok: false, portalId: PORTAL_ID, error: 'No native dropdowns found on Xamta page.' };
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_DROPDOWNS', portalId: PORTAL_ID, schema },
        (res) => resolve({ ok: Boolean(res?.ok), portalId: PORTAL_ID, count: schema.count, schema })
      );
    });
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!isSaralPage()) return;
    if (msg?.action === 'SSU_STATUS_PILL' && window.SSUSelectorEngine?.showStatusPill) {
      window.SSUSelectorEngine.showStatusPill(msg.text || '', msg.tone || 'info');
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.action === 'SSU_QUEUE_BAR' && window.SSUSelectorEngine?.showQueueBar) {
      window.SSUSelectorEngine.showQueueBar(msg);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.action === 'SSU_SCRAPE') {
      handleScrape().then(sendResponse);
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
})();
