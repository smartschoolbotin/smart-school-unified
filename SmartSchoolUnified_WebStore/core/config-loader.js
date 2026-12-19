/**
 * Dynamic Config Loader (MV3 Compliant)
 * Fetches pure JSON configuration (selectors, APIs, workflows) from GitHub/CDN
 * and caches it in chrome.storage.local with bundled portals.json as fallback.
 */

const CONFIG_STORAGE_KEY = 'ssu_dynamic_config';
const CONFIG_META_KEY = 'ssu_dynamic_config_meta';

export async function getBundledConfig() {
  const url = chrome.runtime.getURL('config/portals.json');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load bundled config: ${res.status}`);
  return res.json();
}

export async function getActiveConfig({ forceRefresh = false } = {}) {
  const bundled = await getBundledConfig();
  const stored = await chrome.storage.local.get([CONFIG_STORAGE_KEY, CONFIG_META_KEY, 'ssu_settings']);
  const settings = stored.ssu_settings || {};
  const remoteUrl = (settings.remoteConfigUrl || bundled.remoteConfigUrl || '').trim();
  const cached = stored[CONFIG_STORAGE_KEY];
  const meta = stored[CONFIG_META_KEY] || {};
  const ttlMs = (bundled.cacheTtlMinutes || 360) * 60 * 1000;
  const isFresh = cached && meta.fetchedAt && (Date.now() - meta.fetchedAt < ttlMs);

  if (!forceRefresh && isFresh) {
    return { config: cached, source: 'cache', fetchedAt: meta.fetchedAt };
  }

  if (remoteUrl) {
    try {
      const res = await fetch(remoteUrl, { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json && json.portals && json.schemaVersion) {
          const fetchedAt = Date.now();
          await chrome.storage.local.set({
            [CONFIG_STORAGE_KEY]: json,
            [CONFIG_META_KEY]: { fetchedAt, remoteUrl }
          });
          return { config: json, source: 'remote', fetchedAt };
        }
      }
    } catch (err) {
      console.warn('[SmartSchoolUnified] Remote JSON config fetch failed, using fallback:', err.message);
    }
  }

  if (cached) {
    return { config: cached, source: 'stale-cache', fetchedAt: meta.fetchedAt || null };
  }

  return { config: bundled, source: 'bundled', fetchedAt: null };
}

export async function getPortalConfig(portalId) {
  const { config } = await getActiveConfig();
  return config.portals?.[portalId] || null;
}
