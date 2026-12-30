/**
 * TGCIS ERP — Cloudflare Worker Media Proxy
 * Custom domain example: https://files.tgcis.clubad.space
 *
 * Routes:
 *   POST /upload        → Authenticated Supabase staff upload → Apps Script → Private Drive
 *   GET  /p/:fileId     → Student/staff photo (edge-cached 1 year, zero Drive look, ~50ms load!)
 *   GET  /d/:fileId     → Private doc (Aadhaar / Birth Cert / TC) — requires valid Supabase JWT!
 *
 * Required Secrets (via `wrangler secret put` or Cloudflare Dashboard → Variables):
 *   GAS_WEB_APP_URL     = https://script.google.com/macros/s/XXXX/exec
 *   PROXY_SECRET        = <exact same random string as Apps Script PROXY_SECRET>
 *   SUPABASE_URL        = https://oyttyawpiqdfdzaasvvr.supabase.co
 *   SUPABASE_ANON_KEY   = <your Supabase anon public key>
 */

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const allowOrigin = allowed.length === 0 || allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function jsonResp(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}

function base64ToUint8(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function verifySupabaseJwt(request, url, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = bearer || url.searchParams.get('token') || '';
  if (!token) return null;

  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY
    }
  });
  if (!res.ok) return null;
  return await res.json();
}

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // ── 1. Health Check ──
    if (path === '/' || path === '/health') {
      return jsonResp({ ok: true, service: 'tgcis-media-proxy' }, 200, cors);
    }

    // ── 2. Authenticated Upload → Google Drive (via Apps Script) ──
    if (path === '/upload' && request.method === 'POST') {
      const user = await verifySupabaseJwt(request, url, env);
      if (!user) return jsonResp({ ok: false, error: 'Unauthorized: sign in required' }, 401, cors);

      const body = await request.json().catch(() => null);
      if (!body || !body.base64 || !body.fileName) {
        return jsonResp({ ok: false, error: 'Missing base64 or fileName' }, 400, cors);
      }

      const gasRes = await fetch(env.GAS_WEB_APP_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret: env.PROXY_SECRET,
          folder: body.folder || 'Unsorted',
          fileName: body.fileName,
          mimeType: body.mimeType || 'image/jpeg',
          base64: body.base64
        }),
        redirect: 'follow'
      });

      const data = await gasRes.json().catch(() => ({ ok: false, error: 'Invalid Apps Script response' }));
      if (!data.ok || !data.fileId) {
        console.error(JSON.stringify({ message: 'drive upload failed', error: data.error || 'unknown', path }));
        return jsonResp({ ok: false, error: data.error || 'Drive upload failed' }, 502, cors);
      }

      const isPrivate = body.visibility !== 'photo';
      const proxyPath = isPrivate ? `/d/${data.fileId}` : `/p/${data.fileId}`;
      return jsonResp({
        ok: true,
        provider: 'drive-proxy',
        fileId: data.fileId,
        name: data.name,
        mimeType: data.mimeType,
        size: data.size,
        isPrivate,
        url: `${url.origin}${proxyPath}`
      }, 200, cors);
    }

    // ── 3. Serve Student/Staff Photo (/p/:fileId) — Edge-Cached & Fast ──
    const photoMatch = path.match(/^\/p\/([A-Za-z0-9_-]{10,})$/);
    if (photoMatch && request.method === 'GET') {
      const fileId = photoMatch[1];
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/p/${fileId}`, { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      const gasUrl = `${env.GAS_WEB_APP_URL}?secret=${encodeURIComponent(env.PROXY_SECRET)}&fileId=${encodeURIComponent(fileId)}`;
      const gasRes = await fetch(gasUrl, { redirect: 'follow' });
      const data = await gasRes.json().catch(() => null);
      if (!data || !data.ok || !data.base64) {
        return new Response('Not Found', { status: 404, headers: cors });
      }

      const bytes = base64ToUint8(data.base64);
      const resp = new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': data.mimeType || 'image/jpeg',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Content-Disposition': `inline; filename="${data.name || 'photo.jpg'}"`,
          'X-Content-Type-Options': 'nosniff',
          ...cors
        }
      });
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
      return resp;
    }

    // ── 4. Serve Private Document (/d/:fileId) — Requires Valid Supabase JWT ──
    const docMatch = path.match(/^\/d\/([A-Za-z0-9_-]{10,})$/);
    if (docMatch && request.method === 'GET') {
      const user = await verifySupabaseJwt(request, url, env);
      if (!user) return jsonResp({ ok: false, error: 'Unauthorized document access' }, 401, cors);

      const fileId = docMatch[1];
      const gasUrl = `${env.GAS_WEB_APP_URL}?secret=${encodeURIComponent(env.PROXY_SECRET)}&fileId=${encodeURIComponent(fileId)}`;
      const gasRes = await fetch(gasUrl, { redirect: 'follow' });
      const data = await gasRes.json().catch(() => null);
      if (!data || !data.ok || !data.base64) {
        return new Response('Not Found', { status: 404, headers: cors });
      }

      const bytes = base64ToUint8(data.base64);
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': data.mimeType || 'application/octet-stream',
          'Cache-Control': 'private, max-age=300',
          'Content-Disposition': `inline; filename="${data.name || 'document'}"`,
          'X-Content-Type-Options': 'nosniff',
          ...cors
        }
      });
    }

    // Add structured error guard
    return jsonResp({ ok: false, error: 'Not Found' }, 404, cors);
  }
};
