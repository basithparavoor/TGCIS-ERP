/**
 * TGCIS ERP — Client Media Service
 *   1. Auto-compresses photos (360×480 JPEG ~30 KB) and scanned image docs (~180 KB).
 *   2. If Cloudflare Worker Media Proxy is configured (`TMS_CONFIG.media.workerUrl` or
 *      `localStorage.tgcis_media_worker_url`), uploads to Private Google Drive via Worker
 *      and stores ONLY the tiny custom-domain URL + fileId in Supabase Postgres.
 *   3. Otherwise transparently falls back to compressed base64 data URLs so uploads work now.
 */

import { TMS_CONFIG } from './config.js';
import { dbService } from './supabase-client.js';

const STORAGE_KEY = 'tgcis_media_worker_url';

export function getMediaWorkerUrl() {
  try {
    const local = (localStorage.getItem(STORAGE_KEY) || '').trim();
    if (local) return local.replace(/\/+$/, '');
  } catch (_) {}
  const cfg = (TMS_CONFIG?.media?.workerUrl || '').trim();
  return cfg ? cfg.replace(/\/+$/, '') : '';
}

function splitDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return { mimeType: 'application/octet-stream', base64: '' };
  return { mimeType: m[1], base64: m[2] };
}

/** Resize & compress an image Data URL for fast, low-storage uploads. */
export function compressImageDataUrl(dataUrl, { maxWidth = 1600, maxHeight = 1600, quality = 0.78 } = {}) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let w = img.width;
      let h = img.height;
      const ratio = Math.min(1, maxWidth / w, maxHeight / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(cv.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function getAccessToken() {
  try {
    const client = dbService.getClient();
    if (!client) return '';
    const { data } = await client.auth.getSession();
    return data?.session?.access_token || '';
  } catch (_) {
    return '';
  }
}

export const mediaService = {
  isProxyEnabled() {
    return Boolean(getMediaWorkerUrl());
  },

  /**
   * Upload a photo Data URL (already cropped 3:4).
   * Returns a compact proxy URL (when configured) or compressed JPEG Data URL fallback.
   */
  async uploadPhoto({ dataUrl, folder = 'Unsorted', fileName = 'photo.jpg', alreadyCompressed = false, timeoutMs = 4000 }) {
    const compressed = alreadyCompressed
      ? dataUrl
      : await compressImageDataUrl(dataUrl, { maxWidth: 360, maxHeight: 480, quality: 0.78 });
    const workerUrl = getMediaWorkerUrl();
    if (!workerUrl) return { url: compressed, provider: 'inline-compressed', fileId: null };

    const token = await getAccessToken();
    if (!token) return { url: compressed, provider: 'inline-compressed', fileId: null };

    const { mimeType, base64 } = splitDataUrl(compressed);
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`${workerUrl}/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ folder, fileName, mimeType, base64, visibility: 'photo' }),
        ...(ctrl ? { signal: ctrl.signal } : {})
      });
      const out = await res.json().catch(() => ({ ok: false }));
      if (!res.ok || !out.ok || !out.url) {
        throw new Error(out.error || 'Photo upload via Drive proxy failed');
      }
      return { url: out.url, provider: 'drive-proxy', fileId: out.fileId };
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  /**
   * Upload a private student document (Aadhaar, Birth Cert, TC, Other).
   * Image scans are auto-compressed; PDFs are sent as-is.
   */
  async uploadDocument({ dataUrl, mimeType = '', folder = 'Unsorted', fileName = 'document' }) {
    const isImg = String(mimeType || dataUrl).startsWith('image/') || String(dataUrl).startsWith('data:image/');
    const finalDataUrl = isImg
      ? await compressImageDataUrl(dataUrl, { maxWidth: 1600, maxHeight: 1600, quality: 0.78 })
      : dataUrl;

    const workerUrl = getMediaWorkerUrl();
    if (!workerUrl) {
      return { url: finalDataUrl, dataUrl: finalDataUrl, provider: 'inline-compressed', fileId: null, isPrivate: true };
    }

    const token = await getAccessToken();
    if (!token) {
      return { url: finalDataUrl, dataUrl: finalDataUrl, provider: 'inline-compressed', fileId: null, isPrivate: true };
    }

    const parsed = splitDataUrl(finalDataUrl);
    const res = await fetch(`${workerUrl}/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        folder,
        fileName,
        mimeType: parsed.mimeType || mimeType || 'application/octet-stream',
        base64: parsed.base64,
        visibility: 'private'
      })
    });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!res.ok || !out.ok || !out.url) {
      throw new Error(out.error || 'Document upload via Drive proxy failed');
    }
    return {
      url: out.url,
      fileId: out.fileId,
      provider: 'drive-proxy',
      isPrivate: true,
      mimeType: out.mimeType || parsed.mimeType
    };
  },

  /** Open a private document (Drive proxy fetches with Supabase JWT as Blob URL — never leaks Drive URL). */
  async openDocument(doc) {
    if (!doc) return;
    if (doc.dataUrl && String(doc.dataUrl).startsWith('data:')) {
      const { mimeType, base64 } = splitDataUrl(doc.dataUrl);
      const allowedMime = /^(image\/(jpeg|jpg|png|webp|gif)|application\/pdf)$/i;
      if (!allowedMime.test(mimeType) || !base64) {
        throw new Error('Blocked unsupported or unsafe document format.');
      }
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mimeType });
      const objUrl = URL.createObjectURL(blob);
      window.open(objUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
      return;
    }
    const targetUrl = doc.url || doc.dataUrl;
    if (!targetUrl) return;
    if (doc.provider === 'drive-proxy' || /\/d\/[A-Za-z0-9_-]{10,}/.test(targetUrl)) {
      const token = await getAccessToken();
      const res = await fetch(targetUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) throw new Error('Unable to open protected document (check login session).');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      window.open(objUrl, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
      return;
    }
    window.open(targetUrl, '_blank', 'noopener');
  },

  /** Fetch a private document as a Blob and trigger a clean file download. */
  async downloadDocument(doc, fallbackName = 'TGCIS_document') {
    if (!doc) return;
    let blob = null;
    let ext = '';
    const inferExt = (mime, name) => {
      const m = String(name || '').match(/\.([a-zA-Z0-9]{2,5})$/);
      if (m) return '.' + m[1].toLowerCase();
      const map = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
      return map[String(mime || '').toLowerCase()] || '';
    };

    if (doc.dataUrl && String(doc.dataUrl).startsWith('data:')) {
      const { mimeType, base64 } = splitDataUrl(doc.dataUrl);
      const allowedMime = /^(image\/(jpeg|jpg|png|webp|gif)|application\/pdf)$/i;
      if (!allowedMime.test(mimeType) || !base64) {
        throw new Error('Blocked unsupported or unsafe document format.');
      }
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      blob = new Blob([bytes], { type: mimeType });
      ext = inferExt(mimeType, doc.name);
    } else {
      const targetUrl = doc.url || doc.dataUrl;
      if (!targetUrl) throw new Error('No file available to download.');
      const isProtected = doc.provider === 'drive-proxy' || /\/d\/[A-Za-z0-9_-]{10,}/.test(targetUrl);
      const token = isProtected ? await getAccessToken() : '';
      const res = await fetch(targetUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) throw new Error('Unable to download protected document (check login session).');
      blob = await res.blob();
      ext = inferExt(doc.type || blob.type, doc.name);
    }

    const base = String(fallbackName || doc.name || 'TGCIS_document').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'TGCIS_document';
    const fileName = `${base.startsWith('TGCIS_') ? base : `TGCIS_${base}`}${ext}`;
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 30000);
  }
};

export default mediaService;
