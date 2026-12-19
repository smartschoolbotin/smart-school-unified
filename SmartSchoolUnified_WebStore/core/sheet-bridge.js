/**
 * Google Sheet & License Bridge
 * Connects each school to its own Google Sheet Apps Script Web App URL
 * (and optional Cloudflare/Apps Script license verification).
 */

export const DEFAULT_ADMIN_API =
  'https://script.google.com/macros/s/AKfycbxRDriyZjveT03LyMFmM064D9BpKllUNeVYeBkpRXW9YulG51Ovcd-4sJn3oYVJ89FA7Q/exec';

export async function getSettings() {
  const res = await chrome.storage.local.get(['ssu_settings']);
  return res.ssu_settings || {
    udiseCode: '',
    mode: 'gujarat_3in1',
    planTier: 'supreme3',
    allowedPortals: ['udise', 'ss_gujarat', 'digital_gujarat', 'swiftchat_attendance', 'xamta_marks'],
    features: { bulkSync: true, dataDoctor: true },
    licenseKey: '',
    licenseApiUrl: DEFAULT_ADMIN_API,
    sheetWebAppUrl: '',
    remoteConfigUrl: ''
  };
}

export async function saveSettings(patch = {}) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ ssu_settings: next });
  return next;
}

export async function verifyLicense(licenseKey, licenseApiUrl) {
  if (!licenseApiUrl) {
    return { valid: true, mode: 'local-free', msg: 'Running in Free / Local Sheet Mode' };
  }
  const url = `${licenseApiUrl}${licenseApiUrl.includes('?') ? '&' : '?'}action=verify&key=${encodeURIComponent(licenseKey || '')}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`License server returned ${res.status}`);
  return res.json();
}

export function mapPlanToPortals(planType = '', schemes = '') {
  const text = `${planType} ${schemes}`.toUpperCase();
  if (text.includes('ALL') || text.includes('SUPREME') || text.includes('DEMO') || text.includes('COMBO')) {
    return {
      planTier: 'supreme3',
      allowedPortals: ['udise', 'ss_gujarat', 'digital_gujarat', 'swiftchat_attendance', 'xamta_marks']
    };
  }
  const portals = [];
  if (text.includes('UDISE')) portals.push('udise');
  if (text.includes('SSA') || text.includes('GJ209')) portals.push('ss_gujarat');
  if (text.includes('GSSP') || text.includes('DIGITAL')) portals.push('digital_gujarat');
  if (text.includes('ATTENDANCE') || text.includes('SWIFT') || text.includes('PM SHRI')) portals.push('swiftchat_attendance');
  if (text.includes('XAMTA') || text.includes('MARKS')) portals.push('xamta_marks');

  if (portals.length === 0) portals.push('udise');
  return {
    planTier: portals.length === 1 ? 'single' : portals.length === 2 ? 'combo2' : 'supreme3',
    allowedPortals: portals
  };
}

export async function loginWithAdminApi(udise, pin, adminApiUrl = DEFAULT_ADMIN_API) {
  const api = (adminApiUrl || DEFAULT_ADMIN_API).trim();
  const sep = api.includes('?') ? '&' : '?';
  const url = `${api}${sep}page=schoolLoginAuth&udise=${encodeURIComponent(udise)}&pin=${encodeURIComponent(pin)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Admin Auth HTTP ${res.status}`);
  const data = await res.json();
  if (data?.success) {
    const mapped = mapPlanToPortals(data.planType, data.schemeType);
    return { ...data, ...mapped };
  }
  return data;
}

export async function reportErrorToAdmin(udise, funcName, errorMessage, adminApiUrl = DEFAULT_ADMIN_API) {
  try {
    const api = (adminApiUrl || DEFAULT_ADMIN_API).trim();
    await fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'LOG_ERROR', udise: udise || 'UNKNOWN', funcName, errorMessage })
    });
  } catch {
    // Ignore telemetry network errors
  }
}

export async function pushToSchoolSheet(sheetWebAppUrl, payload) {
  if (!sheetWebAppUrl) {
    throw new Error('School Google Sheet Web App URL is not configured in Side Panel Settings.');
  }
  const res = await fetch(sheetWebAppUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { success: res.ok, raw: text };
  }
}

export async function fetchFromSchoolSheet(sheetWebAppUrl, action = 'get_students', params = {}) {
  if (!sheetWebAppUrl) {
    throw new Error('School Google Sheet Web App URL is not configured in Side Panel Settings.');
  }
  const qs = new URLSearchParams({ action, ...params }).toString();
  const sep = sheetWebAppUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${sheetWebAppUrl}${sep}${qs}`);
  if (!res.ok) throw new Error(`Sheet fetch failed: ${res.status}`);
  return res.json();
}
