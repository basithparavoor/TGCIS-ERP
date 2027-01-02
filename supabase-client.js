/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Supabase Data Layer
 * Strict Production Mode: No Hardcoded Demo Seed Data
 *
 * Converts between the database's snake_case columns and the application's
 * camelCase field names at this single boundary, so modules can use one style.
 */

import { TMS_CONFIG } from './config.js';

const toCamel = (key) => key.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const toSnake = (key) => key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

function rowFromDb(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) out[toCamel(k)] = v;
  return out;
}

function rowToDb(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) out[toSnake(k)] = v;
  return out;
}

class SupabaseDataService {
  constructor() {
    this.url = TMS_CONFIG.supabase.url;
    this.key = TMS_CONFIG.supabase.anonKey;
    this.client = null;
    this.isOnline = navigator.onLine;
    this._memCache = new Map();
    this._memCacheTime = new Map();
    this._missingTables = new Set();
    this._unauthorizedCollections = new Set();
    this._cacheTTL = 60000; // 60 seconds memory cache
    this.cleanLegacyDemoData();
    this.initClient();
    this.initNetworkListeners();
    if (this.isOnline) {
      setTimeout(() => this.processQueue(), 1500);
    }
  }

  getQueue() {
    try {
      const raw = localStorage.getItem('tms_offline_queue');
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  setQueue(queue) {
    try {
      localStorage.setItem('tms_offline_queue', JSON.stringify(queue));
      window.dispatchEvent(new CustomEvent('tms_sync_queue_changed', { detail: { count: queue.length } }));
    } catch (e) { /* ignore */ }
  }

  addToQueue(action, collection, payload) {
    const queue = this.getQueue();
    queue.push({
      id: 'q-' + Date.now() + '-' + Math.random().toString(36).substr(2, 6),
      action,
      collection,
      payload,
      timestamp: new Date().toISOString()
    });
    this.setQueue(queue);
  }

  async processQueue() {
    if (!this.client || !this.isOnline) return;
    const queue = this.getQueue();
    if (!queue.length) return;

    console.log(`[Offline Sync] Processing ${queue.length} queued mutation(s)...`);
    const remaining = [];

    for (const item of queue) {
      try {
        if (item.action === 'insert') {
          const { error } = await this._insertWithColFallback(item.collection, item.payload);
          if (error) throw error;
        } else if (item.action === 'upsert') {
          const { error } = await this._upsertWithColFallback(item.collection, item.payload, 'id');
          if (error) throw error;
        } else if (item.action === 'update') {
          const { error } = await this._updateWithColFallback(item.collection, item.payload.id, item.payload.updates);
          if (error) throw error;
        } else if (item.action === 'delete') {
          const { error } = await this.client.from(item.collection).delete().eq('id', item.payload.id);
          if (error) throw error;
        }
      } catch (err) {
        const isRls = /row-level security|policy|permission denied|42501|403|unauthorized/i.test(err.message || '') || err.code === '42501';
        const isDup = err.code === '23505' || /duplicate key/i.test(err.message || '');
        if (!isRls && !isDup) {
          console.warn(`[Offline Sync] Item ${item.id} retry deferred:`, err.message);
          remaining.push(item);
        } else {
          console.warn(`[Offline Sync] Dropped ${item.collection} item ${item.id} due to cloud policy restriction:`, err.message);
        }
      }
    }

    this.setQueue(remaining);
    if (!remaining.length && window.UIComponents) {
      window.UIComponents.showToast('All offline changes synced with campus server!', 'success');
    }
  }

  cleanLegacyDemoData() {
    // Purge old demo mock flags, sample data, and hardcoded templates
    try {
      const demoKeys = [
        'tms_seeded_v3',
        'tms_mock_users'
      ];
      demoKeys.forEach(k => localStorage.removeItem(k));

      // Clear any stuck RLS-blocked queue entries from offline queue
      const rawQueue = localStorage.getItem('tms_offline_queue');
      if (rawQueue) {
        try {
          const parsed = JSON.parse(rawQueue);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter(item => item.collection !== 'app_settings');
            localStorage.setItem('tms_offline_queue', JSON.stringify(cleaned));
          }
        } catch (_) {
          localStorage.removeItem('tms_offline_queue');
        }
      }

      const collections = [
        'assignments',
        'calendar_events',
        'syllabus_topics',
        'students',
        'staff',
        'invoices',
        'facilities',
        'staff_tasks',
        'attendance_register',
        'attendance_records',
        'admissions_applications'
      ];
      collections.forEach(col => {
        const raw = localStorage.getItem(`tms_${col}`);
        if (raw && (raw.includes('hw_1') || raw.includes('ev_1') || raw.includes('syl-1') || raw.includes('demo') || raw.includes('TMS-VCZR7PVGW') || raw.includes('TMS-IAM89T42J') || raw.includes('TMS-V7YXHBQAF'))) {
          localStorage.removeItem(`tms_${col}`);
        }
      });
    } catch (e) { /* ignore */ }
  }

  initClient() {
    try {
      if (window.supabase && typeof window.supabase.createClient === 'function') {
        this.client = window.supabase.createClient(this.url, this.key, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        });
      }
    } catch (err) {
      console.error('TMS Supabase Init Error:', err);
    }
  }

  initNetworkListeners() {
    window.addEventListener('online', () => {
      this.isOnline = true;
      this.processQueue();
    });
    window.addEventListener('offline', () => {
      this.isOnline = false;
    });
    window.addEventListener('tms_auth_changed', () => {
      if (this._unauthorizedCollections) this._unauthorizedCollections.clear();
    });
  }

  getClient() {
    if (!this.client && window.supabase) {
      this.initClient();
    }
    return this.client;
  }

  getLocal(collection) {
    try {
      const raw = localStorage.getItem(`tms_${collection}`);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  _slimForLocalStorage(data) {
    const stripLargeDataUrls = (val) => {
      if (typeof val === 'string') {
        // Drop large inline base64 blobs (> 2KB) from localStorage cache only; full copies remain in memory & Supabase
        if (val.startsWith('data:') && val.length > 2048) return '';
        return val;
      }
      if (Array.isArray(val)) return val.map(stripLargeDataUrls);
      if (val && typeof val === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
          if ((k === 'photoDataUrl' || k === 'dataUrl') && typeof v === 'string' && v.length > 2048) {
            out[k] = '';
          } else {
            out[k] = stripLargeDataUrls(v);
          }
        }
        return out;
      }
      return val;
    };
    return stripLargeDataUrls(data);
  }

  _isQuotaError(e) {
    return Boolean(
      e && (
        e.name === 'QuotaExceededError' ||
        e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        e.code === 22 ||
        e.code === 1014 ||
        /quota/i.test(String(e.message || ''))
      )
    );
  }

  setLocal(collection, data) {
    const key = `tms_${collection}`;
    try {
      const json = JSON.stringify(data);
      // Proactively slim collections exceeding 1.2MB so localStorage never fills up
      if (json.length > 1200000) {
        const slim = this._slimForLocalStorage(data);
        localStorage.setItem(key, JSON.stringify(slim));
      } else {
        localStorage.setItem(key, json);
      }
    } catch (e) {
      if (this._isQuotaError(e)) {
        // Fallback 1: retry with heavy base64 blobs stripped
        try {
          const slimJson = JSON.stringify(this._slimForLocalStorage(data));
          localStorage.setItem(key, slimJson);
        } catch (e2) {
          // Fallback 2: free space from other oversized tms_* cache keys, then retry once
          try {
            const cacheCandidates = [];
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (k && k.startsWith('tms_') && k !== key) {
                const sz = (localStorage.getItem(k) || '').length;
                if (sz > 200000) cacheCandidates.push({ k, sz });
              }
            }
            cacheCandidates.sort((a, b) => b.sz - a.sz);
            for (const c of cacheCandidates) {
              try { localStorage.removeItem(c.k); } catch (_) {}
            }
            localStorage.setItem(key, JSON.stringify(this._slimForLocalStorage(data)));
          } catch (_) {
            // In-memory cache & Supabase remain authoritative; skip persisting oversized cache silently
            console.warn(`[TGCIS DB] Local cache skipped for "${collection}" (browser storage full); using live memory & cloud.`);
          }
        }
      } else {
        console.warn(`Error saving local cache for ${collection}:`, e);
      }
    }
    try {
      window.dispatchEvent(new CustomEvent(`tms_data_${collection}`, { detail: data }));
    } catch (_) {}
  }

  invalidateCache(collection = null) {
    if (collection) {
      this._memCache.delete(collection);
      this._memCacheTime.delete(collection);
    } else {
      this._memCache.clear();
      this._memCacheTime.clear();
    }
  }

  _extractMissingColumn(err) {
    if (!err) return null;
    const msg = String(err.message || '');
    // PostgREST PGRST204: "Could not find the 'active_leave_id' column of 'students' in the schema cache"
    let m = msg.match(/Could not find the '([^']+)' column/i);
    if (m) return m[1];
    // Postgres 42703: column "foo" of relation "students" does not exist
    m = msg.match(/column "([^"]+)" of relation/i);
    if (m) return m[1];
    return null;
  }

  _stripMissingColumns(collection, dbObj) {
    if (!this._missingCols) this._missingCols = new Map();
    const set = this._missingCols.get(collection);
    if (!set || !set.size) return { ...dbObj };
    const clean = {};
    for (const [k, v] of Object.entries(dbObj)) {
      if (!set.has(k)) clean[k] = v;
    }
    return clean;
  }

  _rememberMissingColumn(collection, col) {
    if (!this._missingCols) this._missingCols = new Map();
    if (!this._missingCols.has(collection)) this._missingCols.set(collection, new Set());
    const set = this._missingCols.get(collection);
    if (!set.has(col)) {
      set.add(col);
      console.info(`[TGCIS DB] Column "${collection}.${col}" not created in Supabase yet — skipping on cloud sync until schema-update-7.sql is run (kept locally).`);
    }
  }

  async _insertWithColFallback(collection, payload) {
    let body = this._stripMissingColumns(collection, rowToDb(payload));
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!Object.keys(body).length) return { error: null };
      const { error } = await this.client.from(collection).insert([body]);
      if (!error) return { error: null };
      const badCol = this._extractMissingColumn(error);
      if (badCol && badCol in body) {
        this._rememberMissingColumn(collection, badCol);
        delete body[badCol];
        continue;
      }
      return { error };
    }
    return { error: null };
  }

  async _upsertWithColFallback(collection, payload, onConflict) {
    let body = this._stripMissingColumns(collection, rowToDb(payload));
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!Object.keys(body).length) return { error: null };
      const { error } = await this.client.from(collection).upsert(body, { onConflict });
      if (!error) return { error: null };
      const badCol = this._extractMissingColumn(error);
      if (badCol && badCol in body) {
        this._rememberMissingColumn(collection, badCol);
        delete body[badCol];
        continue;
      }
      return { error };
    }
    return { error: null };
  }

  async _updateWithColFallback(collection, id, updates) {
    let body = this._stripMissingColumns(collection, rowToDb(updates));
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!Object.keys(body).length) return { error: null };
      const { error } = await this.client.from(collection).update(body).eq('id', id);
      if (!error) return { error: null };
      const badCol = this._extractMissingColumn(error);
      if (badCol && badCol in body) {
        this._rememberMissingColumn(collection, badCol);
        delete body[badCol];
        continue;
      }
      return { error };
    }
    return { error: null };
  }

  _isMissingTableError(err) {
    if (!err) return false;
    const msg = String(err.message || '');
    // PGRST204 / missing column errors must NOT blacklist the entire table
    if (err.code === 'PGRST204' || /column .* (in the schema cache|does not exist)/i.test(msg)) return false;
    return err.code === '42P01' || err.code === 'PGRST205' || err.status === 404 || /could not find the table/i.test(msg) || /relation .* does not exist/i.test(msg);
  }

  _markMissingTable(collection) {
    if (!this._missingTables) this._missingTables = new Set();
    if (!this._missingTables.has(collection)) {
      this._missingTables.add(collection);
      console.info(`[TGCIS DB] Table "${collection}" not created in Supabase yet — using local storage until schema-update-4.sql is run.`);
    }
  }

  _isAuthError(err) {
    if (!err) return false;
    const msg = String(err.message || '');
    return err.status === 401 || err.code === 'PGRST301' || err.code === '42501' || /jwt expired|unauthorized|401|permission denied/i.test(msg);
  }

  async _hasActiveAuthSession() {
    if (!this.client?.auth?.getSession) return false;
    try {
      const { data: { session } } = await this.client.auth.getSession();
      return Boolean(session && session.access_token);
    } catch (_) {
      return false;
    }
  }

  async select(collection, filterFn = null, forceRefresh = false) {
    if (this._missingTables && this._missingTables.has(collection)) {
      const local = this.getLocal(collection);
      return filterFn ? local.filter(filterFn) : [...local];
    }
    if (this._unauthorizedCollections && this._unauthorizedCollections.has(collection)) {
      const local = this.getLocal(collection);
      return filterFn ? local.filter(filterFn) : [...local];
    }
    // Avoid 401 noise on authenticated-only views when no JWT session exists
    if (collection === 'staff_directory' && this.client && this.isOnline) {
      const hasSession = await this._hasActiveAuthSession();
      if (!hasSession) {
        const local = this.getLocal(collection);
        return filterFn ? local.filter(filterFn) : [...local];
      }
    }
    const now = Date.now();

    // 1. In-Memory RAM Cache (Instant 0ms)
    if (!forceRefresh && this._memCache.has(collection)) {
      const cachedTime = this._memCacheTime.get(collection) || 0;
      if (now - cachedTime < this._cacheTTL) {
        const cached = this._memCache.get(collection);
        return filterFn ? cached.filter(filterFn) : [...cached];
      }
    }

    // 2. LocalStorage Instant Cache (0ms response - eliminates tab shifting latency)
    const localData = this.getLocal(collection);
    if (!forceRefresh && Array.isArray(localData) && localData.length > 0) {
      this._memCache.set(collection, localData);
      this._memCacheTime.set(collection, now);

      // Background silent revalidation (non-blocking, deduplicated per collection)
      if (this.client && this.isOnline && !this._missingTables.has(collection)) {
        if (!this._inflightSelects) this._inflightSelects = new Map();
        if (!this._inflightSelects.has(collection)) {
          const req = this.client.from(collection).select('*').then(({ data, error }) => {
            if (error) {
              if (this._isMissingTableError(error)) {
                this._markMissingTable(collection);
              } else if (this._isAuthError(error)) {
                if (!this._unauthorizedCollections) this._unauthorizedCollections = new Set();
                this._unauthorizedCollections.add(collection);
                console.info(`[TGCIS DB] Auth session required for "${collection}" — using local cache until signed in.`);
              }
              return;
            }
            if (!error && Array.isArray(data)) {
              const currentLocal = this.getLocal(collection);
              const pendingIds = new Set(
                this.getQueue()
                  .filter((q) => q && q.collection === collection && q.action !== 'delete')
                  .map((q) => q.payload?.id)
                  .filter(Boolean)
              );
              let mapped = data.map(rowFromDb);
              if (pendingIds.size > 0 && Array.isArray(currentLocal)) {
                const mappedIds = new Set(mapped.map((m) => m.id));
                const queuedLocal = currentLocal.filter((loc) => loc && loc.id && pendingIds.has(loc.id) && !mappedIds.has(loc.id));
                if (queuedLocal.length > 0) mapped = [...mapped, ...queuedLocal];
              }
              this._memCache.set(collection, mapped);
              this._memCacheTime.set(collection, Date.now());
              this.setLocal(collection, mapped);
            }
          }).catch(() => {}).finally(() => {
            this._inflightSelects.delete(collection);
          });
          this._inflightSelects.set(collection, req);
        }
      }

      return filterFn ? localData.filter(filterFn) : [...localData];
    }

    // 3. Fetch from Supabase if online (with 1 automatic retry on transient connection resets)
    if (this.client && this.isOnline) {
      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { data, error } = await this.client.from(collection).select('*');
          if (error) throw error;
          if (Array.isArray(data)) {
            const pendingIds = new Set(
              this.getQueue()
                .filter((q) => q && q.collection === collection && q.action !== 'delete')
                .map((q) => q.payload?.id)
                .filter(Boolean)
            );
            let mapped = data.map(rowFromDb);
            // Only preserve local rows that are genuinely queued in offline queue;
            // deleted or stale ghost rows must never override Supabase source of truth.
            if (pendingIds.size > 0 && Array.isArray(localData) && localData.length > 0) {
              const mappedIds = new Set(mapped.map((m) => m.id));
              const queuedLocal = localData.filter((loc) => loc && loc.id && pendingIds.has(loc.id) && !mappedIds.has(loc.id));
              if (queuedLocal.length > 0) mapped = [...mapped, ...queuedLocal];
            }
            this._memCache.set(collection, mapped);
            this._memCacheTime.set(collection, now);
            this.setLocal(collection, mapped);
            return filterFn ? mapped.filter(filterFn) : [...mapped];
          }
          break;
        } catch (err) {
          lastErr = err;
          const isTransientNet = !err?.code && /failed to fetch|network|connection|reset|timeout|load failed/i.test(String(err?.message || err || ''));
          if (isTransientNet && attempt === 0) {
            await new Promise((res) => setTimeout(res, 400 + Math.floor(Math.random() * 250)));
            continue;
          }
          break;
        }
      }
      if (lastErr) {
        if (this._isMissingTableError(lastErr)) {
          this._markMissingTable(collection);
        } else if (this._isAuthError(lastErr)) {
          if (!this._unauthorizedCollections) this._unauthorizedCollections = new Set();
          this._unauthorizedCollections.add(collection);
          console.info(`[TGCIS DB] Auth session required for "${collection}" — using local cache until signed in.`);
        } else {
          console.warn(`Supabase select failed for ${collection}, using local cache:`, lastErr.message);
        }
      }
    }

    this._memCache.set(collection, localData);
    this._memCacheTime.set(collection, now);
    return filterFn ? localData.filter(filterFn) : [...localData];
  }

  async insert(collection, record) {
    this.invalidateCache(collection);
    const enriched = {
      id: record.id || 'TMS-' + Math.random().toString(36).substr(2, 9).toUpperCase(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...record
    };

    // Update local cache (camelCase form)
    const items = this.getLocal(collection);
    items.unshift(enriched);
    this.setLocal(collection, items);

    // Sync to Supabase (skip if table already detected missing in this session)
    if (this._missingTables && this._missingTables.has(collection)) {
      return enriched;
    }
    if (this.client && this.isOnline) {
      try {
        const { error } = await this._insertWithColFallback(collection, enriched);
        if (error) throw error;
      } catch (e) {
        if (this._isMissingTableError(e)) {
          this._markMissingTable(collection);
          return enriched;
        }
        console.error(`Supabase insert FAILED for ${collection}:`, e.message);
        this.addToQueue('insert', collection, enriched);
        return { ...enriched, _syncError: e.message, _queued: true };
      }
    } else {
      this.addToQueue('insert', collection, enriched);
    }
    return enriched;
  }

  async upsert(collection, record, onConflict = 'id') {
    this.invalidateCache(collection);
    const enriched = { ...record, updated_at: new Date().toISOString() };

    const items = this.getLocal(collection);
    const index = items.findIndex(item => item.id === enriched.id);
    if (index !== -1) items[index] = { ...items[index], ...enriched };
    else if (enriched.id) items.unshift(enriched);
    this.setLocal(collection, items);

    if (this._missingTables && this._missingTables.has(collection)) {
      return enriched;
    }
    if (this.client && this.isOnline) {
      try {
        const { error } = await this._upsertWithColFallback(collection, enriched, onConflict);
        if (error) throw error;
      } catch (e) {
        if (this._isMissingTableError(e)) {
          this._markMissingTable(collection);
          return enriched;
        }
        const isRlsError = /row-level security|policy|permission denied|42501|403|unauthorized/i.test(e.message || '') || e.code === '42501';
        if (!isRlsError) {
          console.error(`Supabase upsert FAILED for ${collection}:`, e.message);
          this.addToQueue('upsert', collection, enriched);
        } else {
          console.warn(`Supabase upsert for ${collection} stored locally (cloud policy restricted):`, e.message);
        }
        return { ...enriched, _syncError: e.message, _queued: !isRlsError };
      }
    } else {
      this.addToQueue('upsert', collection, enriched);
    }
    return enriched;
  }

  async update(collection, id, updates) {
    this.invalidateCache(collection);
    const items = this.getLocal(collection);
    const index = items.findIndex(item => item.id === id);
    const stamped = { ...updates, updated_at: new Date().toISOString() };

    if (index !== -1) {
      items[index] = { ...items[index], ...stamped };
      this.setLocal(collection, items);
    }

    if (this._missingTables && this._missingTables.has(collection)) {
      return index !== -1 ? items[index] : { id, ...stamped };
    }
    if (this.client && this.isOnline) {
      try {
        const { error } = await this._updateWithColFallback(collection, id, updates);
        if (error) throw error;
      } catch (e) {
        if (this._isMissingTableError(e)) {
          this._markMissingTable(collection);
          return index !== -1 ? items[index] : { id, ...stamped };
        }
        console.error(`Supabase update FAILED for ${collection}:`, e.message);
        this.addToQueue('update', collection, { id, updates: stamped });
        return index !== -1
          ? { ...items[index], _syncError: e.message, _queued: true }
          : { id, ...stamped, _syncError: e.message, _queued: true };
      }
    } else {
      this.addToQueue('update', collection, { id, updates: stamped });
    }

    return index !== -1 ? items[index] : { id, ...stamped };
  }

  async delete(collection, id) {
    this.invalidateCache(collection);
    const ids = Array.isArray(id) ? id : [id];
    const idSet = new Set(ids);
    let items = this.getLocal(collection);
    items = items.filter(item => !idSet.has(item.id) && !idSet.has(item.appId) && !idSet.has(item.app_id));
    this.setLocal(collection, items);

    if (this._missingTables && this._missingTables.has(collection)) {
      return true;
    }
    if (this.client && this.isOnline) {
      try {
        for (const singleId of ids) {
          let query = this.client.from(collection).delete();
          if (collection === 'admissions_applications') {
            query = query.or(`id.eq.${singleId},app_id.eq.${singleId}`);
          } else {
            query = query.eq('id', singleId);
          }
          const { error } = await query;
          if (error) throw error;
        }
      } catch (e) {
        if (this._isMissingTableError(e)) {
          this._markMissingTable(collection);
          return true;
        }
        console.error(`Supabase delete FAILED for ${collection}:`, e.message);
        for (const singleId of ids) {
          this.addToQueue('delete', collection, { id: singleId });
        }
        return false;
      }
    } else {
      for (const singleId of ids) {
        this.addToQueue('delete', collection, { id: singleId });
      }
    }
    return true;
  }
}

export const dbService = new SupabaseDataService();
export default dbService;
