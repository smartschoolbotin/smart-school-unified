import { getActiveConfig } from './core/config-loader.js';
import { detectStateFromUdise, findCrossPortalMismatches, normalizeStudentRecord } from './core/schema.js';
import {
  fetchFromSchoolSheet,
  getSettings,
  loginWithAdminApi,
  pushToSchoolSheet,
  reportErrorToAdmin,
  saveSettings,
  verifyLicense
} from './core/sheet-bridge.js';

const MASTER_STUDENTS_KEY = 'ssu_master_students';
const PORTAL_KPIS_KEY = 'ssu_portal_kpis';
const PORTAL_DROPDOWNS_KEY = 'ssu_portal_dropdowns';

const PORTAL_URL_PATTERNS = {
  udise: ['*://*.udiseplus.gov.in/*'],
  ss_gujarat: ['*://*.ssgujarat.org/*', '*://ssgujarat.org/*', '*://*.ssagujarat.org/*'],
  digital_gujarat: ['*://gssp.gujarat.gov.in/*', '*://*.gujarat.gov.in/*'],
  swiftchat_attendance: ['*://web.convegenius.ai/*'],
  xamta_marks: ['*://*.gujaratvsk.org/*', '*://web.convegenius.ai/*']
};

const PORTAL_LAUNCH_URLS = {
  udise: 'https://sdms.udiseplus.gov.in/one-view/dashboard',
  ss_gujarat: 'https://www.ssgujarat.org/CTELogin.aspx',
  digital_gujarat: 'https://gssp.gujarat.gov.in/LoginApp/SJEDLogin.aspx',
  swiftchat_attendance: 'https://web.convegenius.ai/home',
  xamta_marks: 'https://links.swiftchat.ai/3c7t0v'
};

async function ensureOrOpenPortalTab(portalId, callerTabId = null, udiseModule = 'students') {
  const patterns = PORTAL_URL_PATTERNS[portalId];
  let launchUrl = PORTAL_LAUNCH_URLS[portalId];
  if (portalId === 'udise' && udiseModule === 'students') {
    launchUrl = 'https://sdms.udiseplus.gov.in/p2/oauth2/login';
  }
  if (!patterns || !launchUrl) throw new Error(`Unknown portalId: ${portalId}`);
  const existing = await chrome.tabs.query({ url: patterns });
  for (const t of existing || []) {
    const win = await chrome.windows.get(t.windowId).catch(() => null);
    if (win && win.type === 'popup') {
      const tUrl = t.url || '';
      const isStaleUdise = portalId === 'udise' && (
        /logout|error|p2\/v1\/login/i.test(tUrl) ||
        (udiseModule === 'students' && /one-view\/dashboard|teacher\.udiseplus|profile\.udiseplus/i.test(tUrl)) ||
        (udiseModule !== 'students' && /sdms\.udiseplus\.gov\.in\/(g2|p2)/i.test(tUrl))
      );
      if (isStaleUdise) {
        await chrome.tabs.update(t.id, { url: launchUrl, active: true }).catch(() => {});
      } else {
        await chrome.tabs.update(t.id, { active: true }).catch(() => {});
      }
      await chrome.windows.update(win.id, { focused: true }).catch(() => {});
      return t;
    }
  }
  try {
    let curWin = callerTabId
      ? await chrome.windows.get((await chrome.tabs.get(callerTabId)).windowId)
      : await chrome.windows.getCurrent();
    if (!curWin || curWin.type === 'popup') {
      const normals = await chrome.windows.getAll({ windowTypes: ['normal'] });
      if (normals && normals.length > 0) curWin = normals[0];
    }
    const w = curWin.width || 1366;
    const h = curWin.height || 768;
    const left = curWin.left || 0;
    const top = curWin.top || 0;
    const popW = Math.min(1180, Math.max(760, Math.round(w * 0.80)));
    const popH = Math.min(860, Math.max(580, Math.round(h * 0.85)));
    const popLeft = Math.max(0, left + Math.round((w - popW) / 2));
    const popTop = Math.max(0, top + Math.round((h - popH) / 2));
    const pop = await chrome.windows.create({
      url: launchUrl,
      type: 'popup',
      focused: true,
      left: popLeft,
      top: popTop,
      width: popW,
      height: popH
    });
    if (pop?.tabs?.[0]) return pop.tabs[0];
    const popTabs = await chrome.tabs.query({ windowId: pop.id });
    return popTabs[0];
  } catch {
    try {
      const pop = await chrome.windows.create({
        url: launchUrl,
        type: 'popup',
        focused: true,
        width: 1120,
        height: 760
      });
      if (pop?.tabs?.[0]) return pop.tabs[0];
      const popTabs = await chrome.tabs.query({ windowId: pop.id });
      return popTabs[0];
    } catch {
      return chrome.tabs.create({ url: launchUrl, active: true });
    }
  }
}

function sendMessageToTab(tabId, payload, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let settled = false;
    const t = setTimeout(() => {
      if (!settled) { settled = true; resolve({ ok: false, transient: true, error: 'Tab message timeout' }); }
    }, timeoutMs);
    chrome.tabs.sendMessage(tabId, payload, (resp) => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      if (chrome.runtime.lastError) {
        resolve({ ok: false, transient: true, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false, transient: true, error: 'Waiting for page...' });
      }
    });
  });
}

const PORTAL_EXTRA_KEYS = {
  digital_gujarat: ['dashboardCards', 'pfmsDetails', 'billUtr', 'invalidBank', 'proposals', 'schemeRegister', 'cycleProposals'],
  ss_gujarat: ['ssaMasterExtra', 'ssaCwsnReport'],
  udise: ['udiseMasterExtra', 'udiseMbuReport', 'udiseReportsIndex']
};

function filterPortalExtras(portalId, allExtras) {
  const keys = PORTAL_EXTRA_KEYS[portalId];
  if (!keys || !allExtras || typeof allExtras !== 'object') return null;
  const out = {};
  let hasAny = false;
  for (const k of keys) {
    if (allExtras[k]) {
      out[k] = allExtras[k];
      hasAny = true;
    }
  }
  return hasAny ? out : null;
}

const PORTAL_DONE_KEYS = {
  udise: 'ssu_udise_omni_done',
  digital_gujarat: 'ssu_gssp_omni_done',
  ss_gujarat: 'ssu_ssa_sync_done'
};

let activeWorkflowSeq = 0;

async function runGuidedPortalWorkflow({ portalId, mode = 'sync', studentIdx = 0, closeAfterSync = true, callerTabId = null, udiseModule = 'students' }) {
  const mySeq = ++activeWorkflowSeq;
  if (portalId === 'digital_gujarat' || portalId === 'ss_gujarat') {
    await chrome.storage.local.remove(['ssu_gssp_omni', 'ssu_gssp_omni_done', 'ssu_gssp_push_state', 'ssu_ssa_sync_state', 'ssu_ssa_sync_done']);
    if (mode === 'sync') {
      await chrome.storage.local.remove('ssu_gssp_extras');
      await chrome.storage.local.set({ ssu_gssp_auto_start: { active: true, startedAt: Date.now() } });
    } else {
      await chrome.storage.local.remove('ssu_gssp_auto_start');
    }
  }
  if (portalId === 'udise') {
    await chrome.storage.local.remove(['ssu_udise_omni', 'ssu_udise_omni_done']);
    await chrome.storage.local.set({
      ssu_udise_target_module: udiseModule || 'students',
      ssu_udise_auto_start: { active: mode === 'sync', startedAt: Date.now() }
    });
  }
  const preExistingUdiseIds = portalId === 'udise'
    ? new Set((await chrome.tabs.query({ url: PORTAL_URL_PATTERNS.udise }).catch(() => [])).map((t) => t.id))
    : null;
  const targetTab = await ensureOrOpenPortalTab(portalId, callerTabId, udiseModule);
  let tabId = targetTab.id;
  let popupWinId = targetTab.windowId;
  if (preExistingUdiseIds) preExistingUdiseIds.add(tabId);
  const maxWaitMs = 420000;
  const started = Date.now();
  let lastState = 'waiting';

  while (Date.now() - started < maxWaitMs) {
    if (mySeq !== activeWorkflowSeq) {
      return { ok: false, portalId, error: 'Replaced by newer sync request.' };
    }
    if (portalId === 'udise' && mode === 'sync') {
      const uTabs = await chrome.tabs.query({ url: PORTAL_URL_PATTERNS.udise }).catch(() => []);
      const modPat = udiseModule === 'teacher' ? /teacher\.udiseplus\.gov\.in/i
        : (udiseModule === 'profile' ? /profile\.udiseplus\.gov\.in/i : /(sdms\.udiseplus\.gov\.in\/(g2|p2)|auth\.udiseplus\.gov\.in)/i);
      const newer = (uTabs || []).find((t) =>
        t.id !== tabId &&
        modPat.test(t.url || t.pendingUrl || '') &&
        (t.openerTabId === tabId || (preExistingUdiseIds && !preExistingUdiseIds.has(t.id)))
      );
      if (newer) {
        const oldTabId = tabId;
        await new Promise((r) => setTimeout(r, 800));
        if (newer.windowId !== popupWinId) {
          const oldWin = popupWinId ? await chrome.windows.get(popupWinId).catch(() => null) : null;
          const adopted = await chrome.windows.create({
            tabId: newer.id,
            type: 'popup',
            focused: true,
            left: oldWin?.left ?? 100,
            top: oldWin?.top ?? 60,
            width: oldWin?.width ?? 1120,
            height: oldWin?.height ?? 760
          }).catch(() => null);
          popupWinId = adopted?.id || newer.windowId;
        }
        tabId = newer.id;
        if (preExistingUdiseIds) preExistingUdiseIds.add(tabId);
        await chrome.tabs.remove(oldTabId).catch(() => {});
      }
    }
    // Check tab still exists — if portal closed itself right after finishing, recover done payload!
    const tabStillOpen = await chrome.tabs.get(tabId).catch(() => null);
    if (!tabStillOpen) {
      const doneKey = mode === 'sync' ? PORTAL_DONE_KEYS[portalId] : null;
      if (doneKey) {
        const doneData = await chrome.storage.local.get([doneKey, MASTER_STUDENTS_KEY, 'ssu_portal_last_sync', 'ssu_gssp_extras', PORTAL_DROPDOWNS_KEY]);
        const doneObj = doneData[doneKey];
        if (doneObj && (Date.now() - (doneObj.at || 0) < 60000)) {
          await chrome.storage.local.remove(doneKey);
          const allStu = doneData[MASTER_STUDENTS_KEY] || [];
          let outStudents = portalId === 'udise'
            ? allStu.filter((s) => (s.lastSyncByPortal?.udise || 0) >= started)
            : allStu;
          if (portalId === 'udise' && outStudents.length === 0) {
            outStudents = allStu.filter((s) => Boolean(s.pen) && Boolean(s.name));
          }
          const scopedExtras = filterPortalExtras(portalId, doneData.ssu_gssp_extras);
          const lastSync = doneData.ssu_portal_last_sync || {};
          lastSync[portalId] = { syncedAt: new Date().toISOString(), count: doneObj.count || outStudents.length || 0 };
          await chrome.storage.local.set({ ssu_portal_last_sync: lastSync });
          if (callerTabId) {
            const cTab = await chrome.tabs.get(callerTabId).catch(() => null);
            if (cTab) {
              await chrome.windows.update(cTab.windowId, { focused: true }).catch(() => {});
              await chrome.tabs.update(callerTabId, { active: true }).catch(() => {});
            }
          }
          return {
            ok: true,
            portalId,
            count: doneObj.count || outStudents.length || 0,
            mode: doneObj.mode || 'Omni-Sync',
            lastSync,
            closedTab: true,
            storageSavedCount: outStudents.length,
            extrasKeys: Object.keys(scopedExtras || {}),
            students: outStudents,
            extras: scopedExtras
          };
        }
      }
      return { ok: false, portalId, error: 'Portal tab was closed before completion.' };
    }

    if (lastState === 'waiting') {
      await sendMessageToTab(tabId, {
        action: 'SSU_STATUS_PILL',
        text: `⏳ Smart School Bot: ${portalId.toUpperCase()} Login/OTP પૂર્ણ કરો...`,
        tone: 'warn'
      });
    }

    if (mode === 'sync') {
      // 1. Always merge any newly discovered dropdowns from the active portal page
      //    (Skip on UDISE+ sync where login/dashboard/list routes have no entry form selects)
      const ddStore = (await chrome.storage.local.get([PORTAL_DROPDOWNS_KEY]))[PORTAL_DROPDOWNS_KEY] || {};
      let dropdownsUpdated = Boolean((await chrome.storage.local.get(['ssu_dropdowns_dirty'])).ssu_dropdowns_dirty);
      if (portalId !== 'udise') {
        const ddResp = await sendMessageToTab(tabId, { action: 'SSU_SCRAPE_DROPDOWNS' });
        if (ddResp && ddResp.ok && (ddResp.addedFields > 0 || ddResp.addedOptions > 0 || !ddStore[portalId]?.liveCapturedAt)) {
          const refreshed = (await chrome.storage.local.get([PORTAL_DROPDOWNS_KEY]))[PORTAL_DROPDOWNS_KEY] || ddStore;
          refreshed[portalId] = { ...(refreshed[portalId] || {}), liveCapturedAt: new Date().toISOString() };
          await chrome.storage.local.set({ [PORTAL_DROPDOWNS_KEY]: refreshed, ssu_dropdowns_dirty: false });
          dropdownsUpdated = true;
        }
      }

      // 2. Then fetch all live student data (autoNavigate: true lets adapter jump straight to Reports after login)
      const resp = await sendMessageToTab(tabId, { action: 'SSU_SCRAPE', autoNavigate: true, udiseModule });
      if (resp?.waitingLogin) lastState = 'waiting';
      else if (resp?.navigating || resp?.omniRunning) lastState = 'running';
      if (resp && resp.ok) {
        await sendMessageToTab(tabId, { action: 'SSU_STATUS_PILL', text: `✅ Synced ${resp.count || 0} records!`, tone: 'ok' });
        const stored = await chrome.storage.local.get([MASTER_STUDENTS_KEY, 'ssu_portal_last_sync', 'ssu_gssp_extras', PORTAL_DROPDOWNS_KEY]);
        const latestDd = stored[PORTAL_DROPDOWNS_KEY] || ddStore;
        const lastSync = stored.ssu_portal_last_sync || {};
        lastSync[portalId] = { syncedAt: new Date().toISOString(), count: resp.count || 0 };
        await chrome.storage.local.set({ ssu_portal_last_sync: lastSync });

        if (closeAfterSync) {
          await new Promise((r) => setTimeout(r, 700));
          await chrome.tabs.remove(tabId).catch(() => {});
          if (callerTabId) {
            const cTab = await chrome.tabs.get(callerTabId).catch(() => null);
            if (cTab) {
              await chrome.windows.update(cTab.windowId, { focused: true }).catch(() => {});
              await chrome.tabs.update(callerTabId, { active: true }).catch(() => {});
            }
          }
        }
        const allStoredStudents = stored[MASTER_STUDENTS_KEY] || [];
        let outStudents = portalId === 'udise'
          ? allStoredStudents.filter((s) => (s.lastSyncByPortal?.udise || 0) >= started)
          : allStoredStudents;
        if (portalId === 'udise' && outStudents.length === 0) {
          outStudents = allStoredStudents.filter((s) => Boolean(s.pen) && Boolean(s.name));
        }
        const scopedExtras = filterPortalExtras(portalId, stored.ssu_gssp_extras);
        return {
          ...resp,
          portalId,
          dropdownsUpdated,
          dropdowns: dropdownsUpdated ? latestDd : null,
          lastSync,
          closedTab: Boolean(closeAfterSync),
          storageSavedCount: outStudents.length,
          extrasKeys: Object.keys(scopedExtras || {}),
          students: outStudents,
          extras: scopedExtras
        };
      }
    } else {
      const resp = await sendMessageToTab(tabId, { action: 'SSU_AUTOFILL', studentIdx, autoNavigate: true, autoSave: true });
      if (resp?.waitingLogin) lastState = 'waiting';
      else if (resp?.navigating || resp?.autoFilling) lastState = 'running';
      if (resp && (resp.ruleBlocked || resp.fatalError)) {
        await sendMessageToTab(tabId, { action: 'SSU_STATUS_PILL', text: `⛔ ${resp.error || 'Auto-Fill stopped'}`, tone: 'err' });
        return { ok: false, portalId, error: resp.error || 'Auto-Fill blocked' };
      }
      if (resp && resp.ok) {
        await sendMessageToTab(tabId, { action: 'SSU_STATUS_PILL', text: `✅ ${resp.msg || 'Auto-Filled!'}`, tone: 'ok' });
        return { ...resp, portalId };
      }
    }

    await new Promise((r) => setTimeout(r, 3000));
  }

  return { ok: false, portalId, error: `Timed out waiting for login/form on ${portalId}.` };
}

let pendingQueueStepResolver = null;
function waitForQueueStep(timeoutMs = 120000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { pendingQueueStepResolver = null; resolve('next'); }, timeoutMs);
    pendingQueueStepResolver = (step) => { clearTimeout(t); pendingQueueStepResolver = null; resolve(step); };
  });
}

async function runGuidedBatchPush({ portalId, indices = [], callerTabId = null }) {
  if (!Array.isArray(indices) || indices.length === 0) {
    return { ok: false, portalId, error: 'No pending students selected for batch push.' };
  }
  const stored = await chrome.storage.local.get([MASTER_STUDENTS_KEY]);
  const allStudents = stored[MASTER_STUDENTS_KEY] || [];
  const firstRes = await runGuidedPortalWorkflow({
    portalId,
    mode: 'push',
    studentIdx: indices[0],
    closeAfterSync: false,
    callerTabId
  });
  if (!firstRes.ok) return firstRes;

  const tabs = await chrome.tabs.query({ url: PORTAL_URL_PATTERNS[portalId] });
  const tabId = tabs?.[0]?.id;
  const pushedIndices = [indices[0]];
  const failedIndices = [];

  for (let i = 1; i < indices.length; i++) {
    if (!tabId) break;
    const stuName = allStudents[indices[i]]?.name || `Student #${i + 1}`;
    await sendMessageToTab(tabId, { action: 'SSU_QUEUE_BAR', pos: i + 1, total: indices.length, studentName: stuName });

    if (portalId === 'digital_gujarat') {
      await chrome.storage.local.remove('ssu_gssp_push_state');
      const itemStart = Date.now();
      let done = false;
      while (Date.now() - itemStart < 90000) {
        const tabCheck = await chrome.tabs.get(tabId).catch(() => null);
        if (!tabCheck) break;
        const r = await sendMessageToTab(tabId, { action: 'SSU_AUTOFILL', studentIdx: indices[i], autoNavigate: true, autoSave: true });
        if (r && r.ok) { pushedIndices.push(indices[i]); done = true; break; }
        if (r && (r.ruleBlocked || r.fatalError)) { failedIndices.push(indices[i]); done = true; break; }
        await new Promise((res) => setTimeout(res, 2500));
      }
      if (!done) failedIndices.push(indices[i]);
      await new Promise((res) => setTimeout(res, 1200));
      continue;
    }

    const step = await waitForQueueStep(120000);
    if (step === 'stop') break;

    await sendMessageToTab(tabId, {
      action: 'SSU_STATUS_PILL',
      text: `⚡ Batch Push ${i + 1}/${indices.length}...`,
      tone: 'info'
    });
    const r = await sendMessageToTab(tabId, { action: 'SSU_AUTOFILL', studentIdx: indices[i] });
    if (r && r.ok) pushedIndices.push(indices[i]);
    else failedIndices.push(indices[i]);
  }

  if (tabId) {
    await sendMessageToTab(tabId, {
      action: 'SSU_STATUS_PILL',
      text: `✅ Batch Push Done: ${pushedIndices.length} OK, ${failedIndices.length} Failed`,
      tone: failedIndices.length ? 'warn' : 'ok'
    });
  }
  return {
    ok: true,
    portalId,
    pushedCount: pushedIndices.length,
    failedCount: failedIndices.length,
    pushedIndices,
    failedIndices
  };
}

async function sendToPortalTab(portalId, payload) {
  const patterns = PORTAL_URL_PATTERNS[portalId];
  if (!patterns) throw new Error(`Unknown portalId: ${portalId}`);
  const tabs = await chrome.tabs.query({ url: patterns });
  if (!tabs || tabs.length === 0) {
    throw new Error(`Please open ${portalId} tab in Chrome and log in first.`);
  }
  const targetTab = tabs[0];
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(targetTab.id, payload, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(resp || { ok: false, error: 'No response from portal tab' });
      }
    });
  });
}

async function ensurePreseededDropdowns() {
  const stored = await chrome.storage.local.get([PORTAL_DROPDOWNS_KEY]);
  const current = stored[PORTAL_DROPDOWNS_KEY] || {};
  if (Object.keys(current).length > 0) return current;
  try {
    const res = await fetch(chrome.runtime.getURL('config/portal_dropdowns.json'));
    if (res.ok) {
      const seed = await res.json();
      await chrome.storage.local.set({ [PORTAL_DROPDOWNS_KEY]: seed });
      return seed;
    }
  } catch {
    // Ignore missing seed
  }
  return current;
}

chrome.runtime.onInstalled.addListener(async () => {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
  await getActiveConfig().catch(() => {});
  await ensurePreseededDropdowns();
});

async function mergeAndStoreStudents(rawList = [], sourcePortal = 'unknown') {
  const stored = await chrome.storage.local.get([MASTER_STUDENTS_KEY]);
  const existing = stored[MASTER_STUDENTS_KEY] || [];
  const byKey = new Map();

  for (const item of existing) {
    const key = item.pen || item.ssaCode || `${item.name}|${item.dob}`;
    byKey.set(key, item);
  }

  for (const raw of rawList) {
    const norm = normalizeStudentRecord(raw, sourcePortal);
    const key = norm.pen || norm.ssaCode || `${norm.name}|${norm.dob}`;
    if (!key) continue;
    const prev = byKey.get(key) || {};
    const merged = { ...prev };
    for (const [k, v] of Object.entries(norm)) {
      if (v !== '' && v !== null && v !== undefined) {
        merged[k] = v;
      }
    }
    merged.lastSyncByPortal = { ...(prev.lastSyncByPortal || {}), [sourcePortal]: Date.now() };
    byKey.set(key, merged);
  }

  const mergedList = Array.from(byKey.values());
  await chrome.storage.local.set({ [MASTER_STUDENTS_KEY]: mergedList });
  return mergedList;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case 'SSU_QUEUE_STEP': {
        if (pendingQueueStepResolver) pendingQueueStepResolver(msg.step || 'next');
        sendResponse({ ok: true });
        break;
      }
      case 'SSU_GET_CONFIG': {
        const result = await getActiveConfig({ forceRefresh: Boolean(msg.forceRefresh) });
        sendResponse({ ok: true, ...result });
        break;
      }
      case 'SSU_GET_SETTINGS': {
        const settings = await getSettings();
        sendResponse({ ok: true, settings });
        break;
      }
      case 'SSU_SAVE_SETTINGS': {
        const patch = { ...(msg.settings || {}) };
        if (patch.udiseCode && !msg.keepMode) {
          const stateInfo = detectStateFromUdise(patch.udiseCode);
          if (stateInfo.stateCode) {
            patch.stateCode = stateInfo.stateCode;
            patch.mode = stateInfo.recommendedMode;
          }
        }
        const settings = await saveSettings(patch);
        sendResponse({ ok: true, settings });
        break;
      }
      case 'SSU_VERIFY_LICENSE': {
        const settings = await getSettings();
        const data = await verifyLicense(msg.licenseKey ?? settings.licenseKey, msg.licenseApiUrl ?? settings.licenseApiUrl);
        if (data?.valid && Array.isArray(data.allowedPortals)) {
          await saveSettings({
            planTier: data.planTier || settings.planTier,
            allowedPortals: data.allowedPortals,
            features: data.features || settings.features
          });
        }
        sendResponse({ ok: true, data });
        break;
      }
      case 'SSU_ADMIN_LOGIN': {
        const settings = await getSettings();
        const data = await loginWithAdminApi(msg.udise || settings.udiseCode, msg.pin || settings.licenseKey, msg.adminApiUrl || settings.licenseApiUrl);
        if (data?.success) {
          const stateInfo = detectStateFromUdise(data.udise || msg.udise);
          await saveSettings({
            udiseCode: data.udise || msg.udise,
            licenseKey: msg.pin || settings.licenseKey,
            mode: stateInfo.recommendedMode,
            planTier: data.planTier,
            allowedPortals: data.allowedPortals
          });
        }
        sendResponse({ ok: Boolean(data?.success), data });
        break;
      }
      case 'SSU_STORE_PORTAL_DATA': {
        const merged = await mergeAndStoreStudents(msg.students || [], msg.portalId || 'unknown');
        if (msg.kpis) {
          const prev = (await chrome.storage.local.get([PORTAL_KPIS_KEY]))[PORTAL_KPIS_KEY] || {};
          prev[msg.portalId] = { ...msg.kpis, updatedAt: new Date().toISOString() };
          await chrome.storage.local.set({ [PORTAL_KPIS_KEY]: prev });
        }
        sendResponse({ ok: true, totalStored: merged.length });
        break;
      }
      case 'SSU_STORE_PORTAL_DROPDOWNS': {
        const pid = msg.portalId || 'unknown';
        const prev = (await chrome.storage.local.get([PORTAL_DROPDOWNS_KEY]))[PORTAL_DROPDOWNS_KEY] || {};
        const cur = prev[pid] || { portalId: pid, selects: [] };
        const incoming = msg.schema || {};
        const byField = new Map((cur.selects || []).map((s) => [s.fieldId, { ...s, options: [...(s.options || [])] }]));
        let addedFields = 0;
        let addedOptions = 0;
        for (const sel of (incoming.selects || [])) {
          if (!sel?.fieldId) continue;
          if (!byField.has(sel.fieldId)) {
            byField.set(sel.fieldId, { ...sel, options: [...(sel.options || [])] });
            addedFields++;
            addedOptions += (sel.options || []).length;
          } else {
            const target = byField.get(sel.fieldId);
            const seen = new Set((target.options || []).map((o) => `${o.value}::${o.text}`));
            for (const o of (sel.options || [])) {
              const k = `${o.value}::${o.text}`;
              if (!seen.has(k)) {
                seen.add(k);
                target.options.push(o);
                addedOptions++;
              }
            }
          }
        }
        const mergedSelects = Array.from(byField.values());
        prev[pid] = {
          ...cur,
          portalId: pid,
          url: incoming.url || cur.url || '',
          capturedAt: new Date().toISOString(),
          count: mergedSelects.length,
          selects: mergedSelects
        };
        const updates = { [PORTAL_DROPDOWNS_KEY]: prev };
        if (addedFields > 0 || addedOptions > 0) updates.ssu_dropdowns_dirty = true;
        await chrome.storage.local.set(updates);
        sendResponse({ ok: true, portalId: pid, count: mergedSelects.length, addedFields, addedOptions });
        break;
      }
      case 'SSU_STORE_TEACHERS': {
        const teachers = Array.isArray(msg.teachers) ? msg.teachers : [];
        await chrome.storage.local.set({ ssu_teachers_master: teachers });
        sendResponse({ ok: true, count: teachers.length });
        break;
      }
      case 'SSU_SYNC_DROPDOWNS_TO_SHEET': {
        const settings = await getSettings();
        const stored = await chrome.storage.local.get([PORTAL_DROPDOWNS_KEY]);
        const dropdowns = msg.dropdowns || stored[PORTAL_DROPDOWNS_KEY] || {};
        const result = await pushToSchoolSheet(settings.sheetWebAppUrl, {
          action: 'sync_portal_dropdowns',
          key: settings.licenseKey || '',
          udiseCode: settings.udiseCode || '',
          portalId: msg.portalId || 'all',
          data: dropdowns
        });
        sendResponse({ ok: true, result });
        break;
      }
      case 'SSU_SYNC_TO_SHEET': {
        const settings = await getSettings();
        const stored = await chrome.storage.local.get([MASTER_STUDENTS_KEY, 'ssu_gssp_extras']);
        const students = msg.students || stored[MASTER_STUDENTS_KEY] || [];
        const result = await pushToSchoolSheet(settings.sheetWebAppUrl, {
          action: msg.action || 'sync_unified_students',
          key: settings.licenseKey || '',
          udiseCode: settings.udiseCode || '',
          portalId: msg.portalId || 'unified',
          data: students
        });
        let extrasResult = null;
        const extrasPayload = msg.extras || (msg.portalId ? filterPortalExtras(msg.portalId, stored.ssu_gssp_extras) : stored.ssu_gssp_extras);
        if (extrasPayload && Object.keys(extrasPayload).length > 0) {
          extrasResult = await pushToSchoolSheet(settings.sheetWebAppUrl, {
            action: 'sync_portal_extras',
            key: settings.licenseKey || '',
            udiseCode: settings.udiseCode || '',
            portalId: msg.portalId || 'unified',
            data: extrasPayload
          }).catch(() => null);
        }
        sendResponse({ ok: true, result, extrasResult, count: students.length });
        break;
      }
      case 'SSU_FETCH_FROM_SHEET': {
        const settings = await getSettings();
        const result = await fetchFromSchoolSheet(settings.sheetWebAppUrl, msg.action || 'get_students', {
          key: settings.licenseKey || '',
          udiseCode: settings.udiseCode || ''
        });
        if (Array.isArray(result?.data)) {
          await mergeAndStoreStudents(result.data, 'google_sheet');
        }
        sendResponse({ ok: true, result });
        break;
      }
      case 'SSU_RUN_DATA_DOCTOR': {
        const stored = await chrome.storage.local.get([MASTER_STUDENTS_KEY, PORTAL_KPIS_KEY]);
        const students = stored[MASTER_STUDENTS_KEY] || [];
        const issues = findCrossPortalMismatches(students);
        for (const st of students) {
          const name = st.name || st.studentName || st.udiseId || 'Student';
          const mob = String(st.mobile || st.newMobile || '').replace(/\D/g, '');
          const aadhaar = String(st.aadhaar || st.aadharNo || '').replace(/\s+/g, '');
          if (aadhaar && !/^\d{12}$/.test(aadhaar)) {
            issues.push({ name, mobile: mob, issue: `Invalid Aadhaar (${aadhaar.length} digits, need 12)` });
          }
          const ifsc = String(st.ifsc || st.newIfsc || '').trim().toUpperCase();
          if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
            issues.push({ name, mobile: mob, issue: `Invalid IFSC format (${ifsc})` });
          }
          if (mob && mob.length !== 10) {
            issues.push({ name, mobile: mob, issue: `Invalid Mobile (${mob.length} digits, need 10)` });
          }
        }
        sendResponse({ ok: true, totalStudents: students.length, issues, kpis: stored[PORTAL_KPIS_KEY] || {} });
        break;
      }
      case 'SSU_STORE_PORTAL_EXTRAS': {
        const cur = (await chrome.storage.local.get(['ssu_gssp_extras'])).ssu_gssp_extras || {};
        cur[msg.key] = {
          label: msg.label || msg.key,
          headers: msg.headers || [],
          rows: msg.rows || [],
          cards: msg.cards || null,
          updatedAt: new Date().toISOString()
        };
        await chrome.storage.local.set({ ssu_gssp_extras: cur });
        sendResponse({ ok: true, key: msg.key, count: (msg.rows || []).length });
        break;
      }
      case 'SSU_OPEN_PORTAL': {
        if (msg.url) {
          await chrome.tabs.create({ url: msg.url });
        }
        sendResponse({ ok: true });
        break;
      }
      case 'SSU_CLOSE_MY_POPUP': {
        const tabId = sender?.tab?.id;
        const winId = sender?.tab?.windowId;
        if (tabId) {
          const win = winId ? await chrome.windows.get(winId).catch(() => null) : null;
          if (win && win.type === 'popup') {
            setTimeout(() => { chrome.tabs.remove(tabId).catch(() => {}); }, 400);
          }
        }
        sendResponse({ ok: true });
        break;
      }
      case 'SSU_SEND_TO_ACTIVE_TAB': {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          sendResponse({ ok: false, error: 'No active tab found.' });
          break;
        }
        chrome.tabs.sendMessage(tab.id, msg.payload, (resp) => {
          if (chrome.runtime.lastError) {
            sendResponse({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            sendResponse({ ok: true, response: resp });
          }
        });
        break;
      }
      case 'SSU_HTML_PORTAL_CMD': {
        const { action, payload } = msg;
        if (action === 'PING') {
          const settings = await getSettings();
          sendResponse({ ok: true, mode: settings.mode, planTier: settings.planTier, allowedPortals: settings.allowedPortals });
          break;
        }
        if (action === 'OPEN_PORTAL' && payload?.url) {
          await chrome.tabs.create({ url: payload.url });
          sendResponse({ ok: true });
          break;
        }
        if (action === 'GET_MASTER_DATA') {
          const stored = await chrome.storage.local.get([MASTER_STUDENTS_KEY, PORTAL_KPIS_KEY]);
          sendResponse({ ok: true, students: stored[MASTER_STUDENTS_KEY] || [], kpis: stored[PORTAL_KPIS_KEY] || {} });
          break;
        }
        if (action === 'SET_MASTER_DATA' && Array.isArray(payload?.students)) {
          const merged = await mergeAndStoreStudents(payload.students, 'html_portal');
          sendResponse({ ok: true, totalStored: merged.length });
          break;
        }
        if (action === 'SCRAPE_PORTAL' && payload?.portalId) {
          const resp = await sendToPortalTab(payload.portalId, { action: 'SSU_SCRAPE' });
          const stored = await chrome.storage.local.get([MASTER_STUDENTS_KEY]);
          sendResponse({ ...resp, students: stored[MASTER_STUDENTS_KEY] || [] });
          break;
        }
        if (action === 'SCRAPE_DROPDOWNS' && payload?.portalId) {
          const resp = await sendToPortalTab(payload.portalId, { action: 'SSU_SCRAPE_DROPDOWNS' });
          const stored = await chrome.storage.local.get([PORTAL_DROPDOWNS_KEY]);
          sendResponse({ ...resp, dropdowns: stored[PORTAL_DROPDOWNS_KEY] || {} });
          break;
        }
        if (action === 'GET_PORTAL_DROPDOWNS') {
          const dropdowns = await ensurePreseededDropdowns();
          sendResponse({ ok: true, dropdowns });
          break;
        }
        if (action === 'AUTOFILL_PORTAL' && payload?.portalId) {
          const resp = await sendToPortalTab(payload.portalId, {
            action: 'SSU_AUTOFILL',
            studentIdx: Number.isInteger(payload.studentIdx) ? payload.studentIdx : 0
          });
          sendResponse(resp);
          break;
        }
        if (action === 'SMART_SYNC_PORTAL' && payload?.portalId) {
          const resp = await runGuidedPortalWorkflow({
            portalId: payload.portalId,
            mode: 'sync',
            closeAfterSync: payload.closeAfterSync !== false,
            callerTabId: sender?.tab?.id || null,
            udiseModule: payload.udiseModule || 'students'
          });
          sendResponse(resp);
          break;
        }
        if (action === 'SMART_PUSH_PORTAL' && payload?.portalId) {
          const resp = await runGuidedPortalWorkflow({
            portalId: payload.portalId,
            mode: 'push',
            studentIdx: Number.isInteger(payload.studentIdx) ? payload.studentIdx : 0,
            closeAfterSync: false,
            callerTabId: sender?.tab?.id || null
          });
          sendResponse(resp);
          break;
        }
        if (action === 'SMART_PUSH_QUEUE' && payload?.portalId) {
          const resp = await runGuidedBatchPush({
            portalId: payload.portalId,
            indices: Array.isArray(payload.indices) ? payload.indices : [],
            callerTabId: sender?.tab?.id || null
          });
          sendResponse(resp);
          break;
        }
        if (action === 'SYNC_UDISE_TEACHERS') {
          const resp = await runGuidedPortalWorkflow({
            portalId: 'udise',
            mode: 'sync',
            closeAfterSync: payload?.closeAfterSync !== false,
            callerTabId: sender?.tab?.id || null,
            udiseModule: 'teacher'
          });
          sendResponse(resp);
          break;
        }
        if (action === 'SYNC_SSA_TEACHERS') {
          const targetTab = await ensureOrOpenPortalTab('ss_gujarat', sender?.tab?.id || null);
          const started = Date.now();
          let finalResp = { ok: false, error: 'Timed out waiting for SS Gujarat Staff/Teacher page.' };
          while (Date.now() - started < 150000) {
            const alive = await chrome.tabs.get(targetTab.id).catch(() => null);
            if (!alive) { finalResp = { ok: false, error: 'SS Gujarat tab closed.' }; break; }
            await sendMessageToTab(targetTab.id, { action: 'SSU_STATUS_PILL', text: '👩‍🏫 SS Gujarat Staff/Teacher પેજ ખોલો...', tone: 'warn' });
            const r = await sendMessageToTab(targetTab.id, { action: 'SSU_SCRAPE_TEACHERS' });
            if (r && r.ok && Array.isArray(r.teachers)) {
              await sendMessageToTab(targetTab.id, { action: 'SSU_STATUS_PILL', text: `✅ Synced ${r.teachers.length} SSA Teachers!`, tone: 'ok' });
              if (payload?.closeAfterSync !== false) {
                await new Promise((res) => setTimeout(res, 700));
                await chrome.tabs.remove(targetTab.id).catch(() => {});
                if (sender?.tab?.id) await chrome.tabs.update(sender.tab.id, { active: true }).catch(() => {});
              }
              finalResp = r;
              break;
            }
            await new Promise((res) => setTimeout(res, 3000));
          }
          sendResponse(finalResp);
          break;
        }
        sendResponse({ ok: false, error: `Unsupported HTML portal action: ${action}` });
        break;
      }
      default:
        sendResponse({ ok: false, error: 'Unknown message type' });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err.message });
  });
  return true;
});
