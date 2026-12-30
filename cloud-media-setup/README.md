# TGCIS ERP — Google Drive + Apps Script + Cloudflare Worker Media Setup

Keeps **all student photos & private documents (Aadhaar, Birth Certificate, TC)** inside your **private Google Drive** while serving them from **your own custom domain** with **Cloudflare edge caching** (~50 ms load, zero Drive UI, zero Supabase storage bloat).

---

## Step 1 — Deploy Google Apps Script (3 min)
1. Go to [script.google.com](https://script.google.com) → **New Project**.
2. Paste the contents of [`google-apps-script/Code.gs`](google-apps-script/Code.gs).
3. Click **Project Settings (⚙️)** → **Script Properties** → Add:
   - `PROXY_SECRET` = a long random string (e.g. `openssl rand -hex 24`)
   - `ROOT_FOLDER_NAME` = `TGCIS ERP Media`
4. Click **Deploy → New Deployment → Web App**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(safe because every request requires `PROXY_SECRET`)*
5. Copy the Web App URL (`https://script.google.com/macros/s/.../exec`).

## Step 2 — Deploy Cloudflare Worker Proxy (3 min)
1. Go to **Cloudflare Dashboard → Workers & Pages → Create Worker** (name: `tgcis-media-proxy`).
2. Paste [`cloudflare-worker/worker.js`](cloudflare-worker/worker.js) and click **Deploy**.
3. Go to **Settings → Variables & Secrets** and add:
   - `GAS_WEB_APP_URL` *(Secret)* = your Web App URL from Step 1
   - `PROXY_SECRET` *(Secret)* = exact same secret from Step 1
   - `SUPABASE_URL` = `https://oyttyawpiqdfdzaasvvr.supabase.co`
   - `SUPABASE_ANON_KEY` *(Secret)* = your Supabase `anon` key
   - `ALLOWED_ORIGINS` = `https://tgcis.clubad.space` *(comma-separate any extra domains)*
4. Go to **Settings → Domains & Routes → Add Custom Domain**:
   - e.g. `files.tgcis.clubad.space`

## Step 3 — Connect TGCIS ERP (Already Wired!)
The live Worker URL (`https://tgcis-media-proxy.cmbasith786.workers.dev`) is already configured in `config.js` (`TMS_CONFIG.media.workerUrl`).
You can optionally override it per browser via:
```js
localStorage.setItem('tgcis_media_worker_url', 'https://files.tgcis.clubad.space');
```
Reload the ERP! From that moment:
- Every Desk 2 **photo** auto-compresses (`360×480` JPEG ~30 KB) → saved privately to Drive → served cached at `https://files.tgcis.clubad.space/p/<fileId>`.
- Every Desk 2 **document** (`Aadhaar`, `Birth Cert`, `TC`, `Other`) auto-compresses (~180 KB) → saved privately to Drive → opened only with a valid staff Supabase login token via `https://files.tgcis.clubad.space/d/<fileId>`.
- Supabase Postgres stores only the tiny URL / `fileId` (~50 bytes instead of ~500 KB!).
