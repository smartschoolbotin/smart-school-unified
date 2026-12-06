const logBox = document.getElementById('logBox');
const modeBadge = document.getElementById('modeBadge');
const configBadge = document.getElementById('configBadge');
const selActiveStudent = document.getElementById('selActiveStudent');

async function refreshStudentDropdown() {
  const stored = await chrome.storage.local.get(['ssu_master_students', 'ssu_active_student_idx']);
  const list = stored.ssu_master_students || [];
  const activeIdx = stored.ssu_active_student_idx || 0;
  selActiveStudent.innerHTML = '';
  if (list.length === 0) {
    const opt = document.createElement('option');
    opt.value = '0';
    opt.textContent = '-- Scrape or Pull Students First --';
    selActiveStudent.appendChild(opt);
    return;
  }
  list.forEach((stu, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    const idTag = stu.pen || stu.ssaCode || '';
    opt.textContent = `${i + 1}. ${stu.name || 'Student'} ${idTag ? `(${idTag.slice(-6)})` : ''}`;
    selActiveStudent.appendChild(opt);
  });
  selActiveStudent.value = String(Math.min(activeIdx, list.length - 1));
}

selActiveStudent.addEventListener('change', async () => {
  await chrome.storage.local.set({ ssu_active_student_idx: Number(selActiveStudent.value) || 0 });
});

document.getElementById('btnPrevStudent').addEventListener('click', async () => {
  const idx = Math.max(0, (Number(selActiveStudent.value) || 0) - 1);
  selActiveStudent.value = String(idx);
  await chrome.storage.local.set({ ssu_active_student_idx: idx });
});

document.getElementById('btnNextStudent').addEventListener('click', async () => {
  const maxIdx = Math.max(0, selActiveStudent.options.length - 1);
  const idx = Math.min(maxIdx, (Number(selActiveStudent.value) || 0) + 1);
  selActiveStudent.value = String(idx);
  await chrome.storage.local.set({ ssu_active_student_idx: idx });
});

let queueRunning = false;
document.getElementById('btnStopQueue').addEventListener('click', () => {
  queueRunning = false;
  addLog('⏹ Full Queue stopped by user.', 'err');
});

document.getElementById('btnRunFullQueue').addEventListener('click', async () => {
  if (queueRunning) return;
  const total = selActiveStudent.options.length;
  if (total === 0 || selActiveStudent.options[0].textContent.includes('-- Scrape')) {
    addLog('Master list empty. Scrape or pull students first.', 'err');
    return;
  }
  queueRunning = true;
  const startIdx = Number(selActiveStudent.value) || 0;
  addLog(`▶ Starting Full Queue from student #${startIdx + 1} of ${total}...`, 'info');

  for (let i = startIdx; i < total; i++) {
    if (!queueRunning) break;
    selActiveStudent.value = String(i);
    await chrome.storage.local.set({ ssu_active_student_idx: i });
    const res = await sendBg({
      type: 'SSU_SEND_TO_ACTIVE_TAB',
      payload: { action: 'SSU_AUTOFILL', studentIdx: i }
    });
    if (res.ok && res.response?.ok) {
      addLog(`[${i + 1}/${total}] ${res.response.msg}`, 'ok');
    } else {
      addLog(`[${i + 1}/${total}] ${res.error || res.response?.error || 'Skipped'}`, 'err');
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  queueRunning = false;
  addLog('✅ Full Queue run finished.', 'ok');
});

function addLog(msg, level = 'info') {
  const time = new Date().toLocaleTimeString('en-US', { hour12: false });
  const div = document.createElement('div');
  div.className = `log-${level}`;
  div.textContent = `[${time}] ${msg}`;
  logBox.appendChild(div);
  logBox.scrollTop = logBox.scrollHeight;
}

function sendBg(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false, error: 'No response' });
      }
    });
  });
}

function applyModeVisibility(mode, allowedPortals = ['udise', 'ss_gujarat', 'digital_gujarat', 'swiftchat_attendance', 'xamta_marks'], planTier = 'supreme3') {
  const isGujarat = mode === 'gujarat_3in1';
  const planLabel = planTier === 'single' ? '1-Portal Plan' : planTier === 'combo2' ? '2-Portal Combo' : '3-in-1 Supreme';
  modeBadge.textContent = `${isGujarat ? '🦁 Gujarat' : '🇮🇳 PAN-India'} • ${planLabel}`;
  const allowed = new Set(allowedPortals);

  document.querySelectorAll('.portal-btn').forEach((el) => {
    const isGjPortal = el.classList.contains('gj-only');
    if (isGjPortal && !isGujarat) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    const portalId = el.classList.contains('udise')
      ? 'udise'
      : el.classList.contains('ssa')
        ? 'ss_gujarat'
        : el.classList.contains('swiftchat')
          ? 'swiftchat_attendance'
          : el.classList.contains('xamta')
            ? 'xamta_marks'
            : 'digital_gujarat';
    const unlocked = allowed.has(portalId);
    el.disabled = !unlocked;
    el.style.opacity = unlocked ? '1' : '0.45';
    el.title = unlocked ? '' : 'Upgrade your plan to unlock this portal';
  });
}

// Tab switching
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

// Portal launchers
document.querySelectorAll('.portal-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    sendBg({ type: 'SSU_OPEN_PORTAL', url: btn.dataset.url });
    addLog(`Opened ${btn.textContent.trim()}`, 'info');
  });
});

// Active tab actions
document.getElementById('btnScrapeActive').addEventListener('click', async () => {
  addLog('Reading data from active portal...', 'info');
  const res = await sendBg({ type: 'SSU_SEND_TO_ACTIVE_TAB', payload: { action: 'SSU_SCRAPE' } });
  if (res.ok && res.response?.ok) {
    addLog(`Captured ${res.response.count || 0} records from ${res.response.portalId} (${res.response.mode || 'OK'})`, 'ok');
    await refreshStudentDropdown();
  } else {
    addLog(res.error || res.response?.error || 'Open a supported portal page first.', 'err');
  }
});

document.getElementById('btnSyncSheet').addEventListener('click', async () => {
  addLog('Pushing Master Data to School Google Sheet...', 'info');
  const res = await sendBg({ type: 'SSU_SYNC_TO_SHEET' });
  if (res.ok) {
    addLog(`Synced ${res.count} students to Google Sheet.`, 'ok');
  } else {
    addLog(res.error || 'Sheet sync failed.', 'err');
  }
});

document.getElementById('btnFetchSheet').addEventListener('click', async () => {
  addLog('Fetching pending data from Google Sheet...', 'info');
  const res = await sendBg({ type: 'SSU_FETCH_FROM_SHEET' });
  if (res.ok) {
    const count = Array.isArray(res.result?.data) ? res.result.data.length : 0;
    addLog(`Loaded ${count} records from Google Sheet.`, 'ok');
    await refreshStudentDropdown();
  } else {
    addLog(res.error || 'Sheet fetch failed.', 'err');
  }
});

document.getElementById('btnAutoFillActive').addEventListener('click', async () => {
  addLog('Triggering Auto-Fill on active portal...', 'info');
  const res = await sendBg({
    type: 'SSU_SEND_TO_ACTIVE_TAB',
    payload: { action: 'SSU_AUTOFILL', studentIdx: Number(selActiveStudent.value) || 0 }
  });
  if (res.ok && res.response?.ok) {
    addLog(res.response.msg || 'Auto-Fill triggered.', 'ok');
  } else {
    addLog(res.error || res.response?.error || 'Auto-Fill not available on this page.', 'err');
  }
});

document.getElementById('btnExportCsv').addEventListener('click', async () => {
  const res = await sendBg({ type: 'SSU_RUN_DATA_DOCTOR' });
  const stored = await chrome.storage.local.get(['ssu_master_students']);
  const list = stored.ssu_master_students || [];
  if (list.length === 0) {
    addLog('No local data yet. Click "Read / Scrape Active Portal" first.', 'err');
    return;
  }
  const cols = ['pen', 'ssaCode', 'grNo', 'name', 'dob', 'gender', 'stdClass', 'caste', 'aadharStatus', 'apaarStatus', 'mobile', 'bankIfsc', 'pfmsStatus', 'sourcePortal'];
  const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(','), ...list.map((row) => cols.map((c) => escapeCsv(row[c])).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smart_school_master_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  addLog(`Exported ${list.length} students to CSV (Total alerts: ${(res.issues || []).length}).`, 'ok');
});

// Data Doctor
document.getElementById('btnRunDoctor').addEventListener('click', async () => {
  const res = await sendBg({ type: 'SSU_RUN_DATA_DOCTOR' });
  const listEl = document.getElementById('doctorList');
  listEl.innerHTML = '';
  if (!res.ok) {
    addLog(res.error || 'Data Doctor failed.', 'err');
    return;
  }
  document.getElementById('statStudents').textContent = res.totalStudents || 0;
  document.getElementById('statIssues').textContent = (res.issues || []).length;

  if (!res.issues || res.issues.length === 0) {
    listEl.innerHTML = '<div class="doctor-item">✅ No cross-portal mismatches or PFMS errors detected!</div>';
  } else {
    for (const item of res.issues.slice(0, 50)) {
      const div = document.createElement('div');
      div.className = 'doctor-item';
      div.textContent = `${item.name}: ${item.issue}`;
      listEl.appendChild(div);
    }
  }

  const kpiEl = document.getElementById('kpiSummary');
  kpiEl.innerHTML = '';
  const kpis = res.kpis || {};
  const entries = Object.entries(kpis);
  if (entries.length === 0) {
    kpiEl.innerHTML = '<div class="doctor-item">No KPIs captured yet.</div>';
    return;
  }
  for (const [portal, data] of entries) {
    const div = document.createElement('div');
    div.className = 'doctor-item';
    div.textContent = `${portal.toUpperCase()}: ${JSON.stringify(data)}`;
    kpiEl.appendChild(div);
  }
});

// Settings
document.getElementById('btnSaveSettings').addEventListener('click', async () => {
  const settings = {
    udiseCode: document.getElementById('inpUdise').value.trim(),
    mode: document.getElementById('selMode').value,
    sheetWebAppUrl: document.getElementById('inpSheetUrl').value.trim(),
    licenseKey: document.getElementById('inpLicenseKey').value.trim(),
    licenseApiUrl: document.getElementById('inpLicenseApi').value.trim(),
    remoteConfigUrl: document.getElementById('inpRemoteConfig').value.trim()
  };
  const keepMode = !settings.udiseCode;
  const res = await sendBg({ type: 'SSU_SAVE_SETTINGS', settings, keepMode });
  if (res.ok) {
    document.getElementById('selMode').value = res.settings.mode;
    applyModeVisibility(res.settings.mode, res.settings.allowedPortals, res.settings.planTier);
    addLog('Settings saved!', 'ok');
  } else {
    addLog(res.error || 'Failed to save settings.', 'err');
  }
});

document.getElementById('btnVerifySchool').addEventListener('click', async () => {
  const udise = document.getElementById('inpUdise').value.trim();
  const pin = document.getElementById('inpLicenseKey').value.trim();
  const adminApiUrl = document.getElementById('inpLicenseApi').value.trim();
  if (!udise || !pin) {
    addLog('Enter UDISE Code and PIN/Key first.', 'err');
    return;
  }
  addLog('Verifying School with Admin API...', 'info');
  const res = await sendBg({ type: 'SSU_ADMIN_LOGIN', udise, pin, adminApiUrl });
  if (res.ok && res.data?.success) {
    applyModeVisibility(res.data.state === 'GUJARAT' ? 'gujarat_3in1' : 'pan_india', res.data.allowedPortals, res.data.planTier);
    addLog(`Verified: ${res.data.name || udise} (${res.data.planTier})`, 'ok');
  } else {
    addLog(res.data?.message || res.error || 'Verification failed.', 'err');
  }
});

document.getElementById('btnRefreshConfig').addEventListener('click', async () => {
  addLog('Refreshing remote JSON config...', 'info');
  const res = await sendBg({ type: 'SSU_GET_CONFIG', forceRefresh: true });
  if (res.ok) {
    configBadge.textContent = res.source || 'bundled';
    addLog(`Config loaded (${res.source}).`, 'ok');
  } else {
    addLog(res.error || 'Config refresh failed.', 'err');
  }
});

async function loadSidePanelNotice(isGujarat) {
  const urls = [
    'https://raw.githubusercontent.com/smartschoolbotin/smart-school-unified/main/config/notices.json',
    '../config/notices.json'
  ];
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        const el = document.getElementById('spNoticeBanner');
        if (d?.active && el) {
          el.textContent = '📢 ' + (isGujarat ? (d.messageGu || d.messageEn) : (d.messageEn || d.messageGu));
          el.style.display = 'block';
        }
        return;
      }
    } catch {}
  }
}

async function init() {
  const [settingsRes, cfgRes] = await Promise.all([
    sendBg({ type: 'SSU_GET_SETTINGS' }),
    sendBg({ type: 'SSU_GET_CONFIG' })
  ]);
  let isGujarat = true;
  if (settingsRes.ok && settingsRes.settings) {
    const s = settingsRes.settings;
    isGujarat = (s.mode || 'gujarat_3in1') !== 'pan_india';
    document.getElementById('inpUdise').value = s.udiseCode || '';
    document.getElementById('selMode').value = s.mode || 'gujarat_3in1';
    document.getElementById('inpSheetUrl').value = s.sheetWebAppUrl || '';
    document.getElementById('inpLicenseKey').value = s.licenseKey || '';
    document.getElementById('inpLicenseApi').value = s.licenseApiUrl || '';
    document.getElementById('inpRemoteConfig').value = s.remoteConfigUrl || '';
    applyModeVisibility(s.mode || 'gujarat_3in1', s.allowedPortals, s.planTier);
  }
  if (cfgRes.ok) {
    configBadge.textContent = cfgRes.source || 'bundled';
  }
  loadSidePanelNotice(isGujarat);
  await refreshStudentDropdown();
  addLog('Unified Panel ready.', 'ok');
}

init();
