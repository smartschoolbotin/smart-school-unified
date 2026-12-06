/**
 * Smart School Unified Bot - Cloudflare Worker License Server Template
 * Handles PAN-India scale (millions of requests) with zero Google Apps Script quota limits.
 * Bind a Cloudflare KV namespace named `LICENSES_KV` in wrangler.jsonc.
 *
 * Example KV value for key `GJ-2416-PRO`:
 * {
 *   "active": true,
 *   "planTier": "supreme3",
 *   "allowedPortals": ["udise", "ss_gujarat", "digital_gujarat"],
 *   "features": { "bulkSync": true, "dataDoctor": true },
 *   "expiresAt": "2027-03-31"
 * }
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Content-Type': 'application/json'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const action = url.searchParams.get('action');
    const key = (url.searchParams.get('key') || '').trim();

    if (action !== 'verify' || !key) {
      return new Response(JSON.stringify({ valid: false, msg: 'Missing action or license key' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const raw = env.LICENSES_KV ? await env.LICENSES_KV.get(key) : null;
    if (!raw) {
      return new Response(JSON.stringify({ valid: false, msg: 'Invalid license key' }), {
        status: 404,
        headers: corsHeaders
      });
    }

    const record = JSON.parse(raw);
    const isExpired = record.expiresAt && new Date(record.expiresAt) < new Date();
    const valid = Boolean(record.active) && !isExpired;

    return new Response(
      JSON.stringify({
        valid,
        planTier: record.planTier || 'single',
        allowedPortals: record.allowedPortals || ['udise'],
        features: record.features || { bulkSync: false, dataDoctor: false },
        expiresAt: record.expiresAt || null
      }),
      { status: 200, headers: corsHeaders }
    );
  }
};
