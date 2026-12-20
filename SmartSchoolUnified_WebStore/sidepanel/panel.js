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

async function updateDailyAudit(okDelta, errDelta, record) {
  const today = new Date().toISOString().slice(0, 10);
  const stored = await chrome.storage.local.get(['ssu_daily_audit']);
  let audit = stored.ssu_daily_audit;
  if (!audit || audit.date !== today) audit = { date: today, ok: 0, err: 0, entries: [] };
  audit.ok += okDelta;
  audit.err += errDelta;
  if (record) audit.entries.push({ time: new Date().toLocaleTimeString('en-US', { hour12: false }), ...record });
  if (audit.entries.length > 500) audit.entries = audit.entries.slice(-500);
  await chrome.storage.local.set({ ssu_daily_audit: audit });
  const sumEl = document.getElementById('dailyAuditSummary');
  if (sumEl) sumEl.textContent = `Today (${today}): ✅ ${audit.ok} • ❌ ${audit.err}`;
}

async function refreshQueueStateUI() {
  const stored = await chrome.storage.local.get(['ssu_queue_state', 'ssu_daily_audit']);
  const st = stored.ssu_queue_state;
  const resumeBtn = document.getElementById('btnResumeQueue');
  const retryBtn = document.getElementById('btnRetryFailed');
  if (resumeBtn) {
    if (st && typeof st.nextIdx === 'number' && st.nextIdx < (st.total || 0)) {
      resumeBtn.style.display = 'inline-block';
      resumeBtn.textContent = `⚡ Resume #${st.nextIdx + 1}/${st.total}`;
    } else {
      resumeBtn.style.display = 'none';
    }
  }
  if (retryBtn) {
    const fCount = Array.isArray(st?.failedIndices) ? st.failedIndices.length : 0;
    retryBtn.style.display = fCount > 0 ? 'inline-block' : 'none';
    retryBtn.textContent = `🔄 Retry Failed (${fCount})`;
  }
  const audit = stored.ssu_daily_audit;
  const today = new Date().toISOString().slice(0, 10);
  const sumEl = document.getElementById('dailyAuditSummary');
  if (sumEl && audit && audit.date === today) {
    sumEl.textContent = `Today (${today}): ✅ ${audit.ok} • ❌ ${audit.err}`;
  }
}

async function runQueueIndices(indices, total) {
  if (queueRunning || !indices.length) return;
  queueRunning = true;
  const wrap = document.getElementById('queueProgressWrap');
  const bar = document.getElementById('queueProgressBar');
  const pTxt = document.getElementById('queueProgressText');
  const sTxt = document.getElementById('queueStatsText');
  if (wrap) wrap.style.display = 'block';

  let okCount = 0;
  let errCount = 0;
  const failedIndices = [];
  addLog(`▶ Running Queue (${indices.length} student(s))...`, 'info');

  for (let pos = 0; pos < indices.length; pos++) {
    if (!queueRunning) break;
    const i = indices[pos];
    selActiveStudent.value = String(i);
    await chrome.storage.local.set({ ssu_active_student_idx: i });

    const res = await sendBg({
      type: 'SSU_SEND_TO_ACTIVE_TAB',
      payload: { action: 'SSU_AUTOFILL', studentIdx: i }
    });
    const label = selActiveStudent.options[i]?.textContent || `#${i + 1}`;
    if (res.ok && res.response?.ok) {
      okCount++;
      addLog(`[${i + 1}/${total}] ${res.response.msg}`, 'ok');
      await updateDailyAudit(1, 0, { student: label, status: 'SUCCESS', detail: res.response.msg || 'OK' });
    } else {
      errCount++;
      failedIndices.push(i);
      const errMsg = res.error || res.response?.error || 'Skipped';
      addLog(`[${i + 1}/${total}] ${errMsg}`, 'err');
      await updateDailyAudit(0, 1, { student: label, status: 'FAILED', detail: errMsg });
    }

    const pct = Math.round(((pos + 1) / indices.length) * 100);
    if (bar) bar.style.width = `${pct}%`;
    if (pTxt) pTxt.textContent = `${pos + 1} / ${indices.length} (${pct}%)`;
    if (sTxt) sTxt.textContent = `✅ ${okCount} • ❌ ${errCount}`;

    await chrome.storage.local.set({
      ssu_queue_state: { nextIdx: i + 1, total, failedIndices, updatedAt: Date.now() }
    });

    // Human-safe jittered delay (1.2s - 2.0s) to avoid portal session timeouts
    const jitter = 1200 + Math.floor(Math.random() * 800);
    await new Promise((r) => setTimeout(r, jitter));
  }
  queueRunning = false;
  await refreshQueueStateUI();
  addLog(`✅ Queue finished: ✅ ${okCount} ok, ❌ ${errCount} failed.`, okCount ? 'ok' : 'info');
}

document.getElementById('btnRunFullQueue').addEventListener('click', async () => {
  const total = selActiveStudent.options.length;
  if (total === 0 || selActiveStudent.options[0].textContent.includes('-- Scrape')) {
    addLog('Master list empty. Scrape or pull students first.', 'err');
    return;
  }
  const startIdx = Number(selActiveStudent.value) || 0;
  const indices = [];
  for (let i = startIdx; i < total; i++) indices.push(i);
  await runQueueIndices(indices, total);
});

document.getElementById('btnResumeQueue')?.addEventListener('click', async () => {
  const total = selActiveStudent.options.length;
  const stored = await chrome.storage.local.get(['ssu_queue_state']);
  const nextIdx = stored.ssu_queue_state?.nextIdx || 0;
  const indices = [];
  for (let i = nextIdx; i < total; i++) indices.push(i);
  await runQueueIndices(indices, total);
});

document.getElementById('btnRetryFailed')?.addEventListener('click', async () => {
  const total = selActiveStudent.options.length;
  const stored = await chrome.storage.local.get(['ssu_queue_state']);
  const failed = stored.ssu_queue_state?.failedIndices || [];
  await runQueueIndices(failed, total);
});

document.getElementById('btnExportAuditCsv')?.addEventListener('click', async () => {
  const stored = await chrome.storage.local.get(['ssu_daily_audit']);
  const entries = stored.ssu_daily_audit?.entries || [];
  if (!entries.length) {
    addLog('No audit entries for today yet.', 'err');
    return;
  }
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + ['Time,Student,Status,Detail', ...entries.map((e) => [e.time, e.student, e.status, e.detail].map(esc).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  a.download = `daily_sync_audit_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  addLog(`Exported ${entries.length} daily audit logs.`, 'ok');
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

// Portal launchers (All 5 portals use centered popup Smart Sync -> Auto-Close)
document.querySelectorAll('.portal-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const portalId = btn.classList.contains('gssp') ? 'digital_gujarat'
      : btn.classList.contains('ssa') ? 'ss_gujarat'
      : btn.classList.contains('udise') ? 'udise'
      : btn.classList.contains('swiftchat') ? 'swiftchat_attendance'
      : btn.classList.contains('xamta') ? 'xamta_marks'
      : '';
    if (!portalId) {
      sendBg({ type: 'SSU_OPEN_PORTAL', url: btn.dataset.url });
      return;
    }
    const udiseModule = btn.dataset.module || 'students';
    addLog(`🚀 Starting ${portalId.toUpperCase()}${portalId === 'udise' ? ' (' + udiseModule + ')' : ''} Smart Sync (Centered Popup)...`, 'info');
    const res = await sendBg({
      type: 'SSU_HTML_PORTAL_CMD',
      action: 'SMART_SYNC_PORTAL',
      payload: { portalId, closeAfterSync: true, udiseModule }
    });
    if (res && res.ok) {
      const stuCount = Array.isArray(res.students) ? res.students.length : (res.count || 0);
      const exKeys = Array.isArray(res.extrasKeys) ? res.extrasKeys : Object.keys(res.extras || {});
      addLog(`✅ ${portalId.toUpperCase()} Synced ${stuCount} students${exKeys.length ? ' + Extras: ' + exKeys.join(', ') : ''} (Saved in Extension Storage).`, 'ok');
      await refreshStudentDropdown();
      const sheetUrl = document.getElementById('inpSheetUrl')?.value.trim();
      if (sheetUrl && (stuCount > 0 || exKeys.length > 0)) {
        addLog(`☁️ Auto-saving ${portalId.toUpperCase()} data to Google Sheet...`, 'info');
        const pushRes = await sendBg({
          type: 'SSU_SYNC_TO_SHEET',
          portalId,
          students: res.students || [],
          extras: res.extras || null
        });
        if (pushRes?.ok) {
          addLog(`☁️ Saved to Google Sheet! (${pushRes.count || 0} students${pushRes.extrasResult?.summary ? ' + ' + pushRes.extrasResult.summary.map((s) => s.sheet).join(', ') : ''})`, 'ok');
        } else {
          addLog(`⚠️ Google Sheet auto-save failed: ${pushRes?.error || 'Check Sheet Web App URL'}`, 'err');
        }
      } else {
        addLog('ℹ️ Note: Data is in Extension local storage only. Set School Google Sheet Web App URL in Settings (or sync from Command Center) to save to Google Sheet.', 'info');
      }
    } else {
      addLog(res?.error || `${portalId.toUpperCase()} Sync cancelled or timed out.`, 'err');
    }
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

document.getElementById('btnSyncDropdowns').addEventListener('click', async () => {
  addLog('Scraping all <select> dropdowns across active portal tabs...', 'info');
  const res = await sendBg({ type: 'SSU_SEND_TO_ACTIVE_TAB', payload: { action: 'SSU_SCRAPE_DROPDOWNS' } });
  if (!res.ok || !res.response?.ok) {
    addLog(res.error || res.response?.error || 'No dropdowns found. Open a student entry form first.', 'err');
    return;
  }
  const { portalId, count } = res.response;
  addLog(`Captured ${count} dropdowns from ${portalId}! Syncing to Google Sheet...`, 'ok');
  const syncRes = await sendBg({ type: 'SSU_SYNC_DROPDOWNS_TO_SHEET', portalId });
  if (syncRes.ok) {
    addLog(`Aligned ${count} ${portalId} dropdowns to Google Sheet & PortalUI!`, 'ok');
  } else {
    addLog(`Saved ${count} dropdowns locally. (Sheet sync skipped: ${syncRes.error || 'No Web App URL'})`, 'info');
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
      div.style.display = 'flex';
      div.style.justifyContent = 'space-between';
      div.style.alignItems = 'center';
      div.style.gap = '6px';
      const txt = document.createElement('span');
      txt.textContent = `${item.name}: ${item.issue}`;
      div.appendChild(txt);
      const waBtn = document.createElement('button');
      waBtn.className = 'btn success';
      waBtn.style.padding = '3px 7px';
      waBtn.style.fontSize = '10px';
      waBtn.textContent = '💬 WA';
      waBtn.title = 'Send Gujarati WhatsApp Alert to Parent';
      waBtn.onclick = () => {
        const msg = encodeURIComponent(`નમસ્તે વાલીશ્રી, તમારા બાળક (${item.name}) ની શાળા/સ્કોલરશિપ માહિતીમાં સુધારો બાકી છે: ${item.issue}. કૃપા કરીને જરૂરી આધાર/બેંક વિગતો શાળામાં મોકલશો.`);
        const mob = String(item.mobile || '').replace(/\D/g, '');
        const url = mob.length === 10 ? `https://wa.me/91${mob}?text=${msg}` : `https://wa.me/?text=${msg}`;
        window.open(url, '_blank', 'noopener');
      };
      div.appendChild(waBtn);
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

// Plug & Play Magic Setup Code (SSU1:...)
document.getElementById('btnActivateMagic')?.addEventListener('click', async () => {
  const raw = (document.getElementById('inpMagicCode')?.value || '').trim();
  if (!raw.startsWith('SSU1:')) {
    addLog('Invalid Magic Code. Must start with SSU1:', 'err');
    return;
  }
  try {
    const json = decodeURIComponent(escape(atob(raw.slice(5))));
    const cfg = JSON.parse(json);
    const settings = {
      udiseCode: String(cfg.u || cfg.udiseCode || '').trim(),
      licenseKey: String(cfg.k || cfg.licenseKey || '').trim(),
      sheetWebAppUrl: String(cfg.s || cfg.sheetWebAppUrl || '').trim(),
      licenseApiUrl: String(cfg.a || cfg.licenseApiUrl || '').trim(),
      mode: cfg.m || (String(cfg.u || '').startsWith('24') ? 'gujarat_3in1' : 'pan_india')
    };
    const res = await sendBg({ type: 'SSU_SAVE_SETTINGS', settings, keepMode: !settings.udiseCode });
    if (res.ok) {
      document.getElementById('inpUdise').value = settings.udiseCode;
      document.getElementById('inpLicenseKey').value = settings.licenseKey;
      document.getElementById('inpSheetUrl').value = settings.sheetWebAppUrl;
      if (settings.licenseApiUrl) document.getElementById('inpLicenseApi').value = settings.licenseApiUrl;
      document.getElementById('selMode').value = res.settings.mode;
      applyModeVisibility(res.settings.mode, res.settings.allowedPortals, res.settings.planTier);
      addLog(`Plug & Play Activated for UDISE ${settings.udiseCode || 'School'}!`, 'ok');
      if (settings.sheetWebAppUrl) {
        const pull = await sendBg({ type: 'SSU_FETCH_FROM_SHEET' });
        if (pull.ok) await refreshStudentDropdown();
      }
    }
  } catch {
    addLog('Failed to decode Magic Setup Code.', 'err');
  }
});

document.getElementById('btnCopyMagic')?.addEventListener('click', async () => {
  const payload = {
    u: document.getElementById('inpUdise').value.trim(),
    k: document.getElementById('inpLicenseKey').value.trim(),
    s: document.getElementById('inpSheetUrl').value.trim(),
    m: document.getElementById('selMode').value
  };
  const code = 'SSU1:' + btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  await navigator.clipboard.writeText(code).catch(() => {});
  document.getElementById('inpMagicCode').value = code;
  addLog('School Magic Setup Code copied! Share it with teachers.', 'ok');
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
  await refreshQueueStateUI();
  addLog('Unified Panel ready.', 'ok');
}

init();
