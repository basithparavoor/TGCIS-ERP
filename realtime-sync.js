/**
 * TGCIS ERP — Universal Auto-Sync & Supabase Realtime Engine
 * Keeps Desktop and Mobile automatically synchronized via:
 *   1. Supabase Realtime WebSocket subscriptions across core ERP tables
 *   2. Instant cache refresh (RAM + localStorage) on every change event
 *   3. Auto-sync on tab focus / phone wake-up / reconnect / every 30s while visible
 *   4. Automatic offline mutation queue flushing
 */

import { dbService } from './supabase-client.js';

const WATCHED_TABLES = [
  'general_attendance_sessions',
  'attendance_records',
  'student_leaves',
  'student_sick_logs',
  'students',
  'exam_marks',
  'quran_exam_evaluations',
  'exam_question_papers',
  'exam_fee_payments',
  'invoices',
  'pocket_money_transactions',
  'induccion_passed_candidates',
  'staff_directory',
  'notices',
  'dormitories'
];

// Core live operational tables refreshed periodically & on phone/tab wake-up
const CORE_POLL_TABLES = [
  'student_leaves',
  'student_sick_logs',
  'attendance_records',
  'general_attendance_sessions',
  'students'
];

const POLL_INTERVAL_MS = 30000;
const MIN_RESUME_GAP_MS = 5000;

function computeFingerprint(rows) {
  if (!Array.isArray(rows)) return '0';
  let maxTs = '';
  let statusSig = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const ts = String(r.updatedAt || r.updated_at || r.returnedAt || r.returned_at || r.createdAt || r.created_at || '');
    if (ts > maxTs) maxTs = ts;
    const st = String(r.status || r.leaveStatus || r.leave_status || r.actualReturn || '');
    for (let j = 0; j < st.length; j++) {
      statusSig = ((statusSig << 5) - statusSig + st.charCodeAt(j)) | 0;
    }
  }
  return `${rows.length}|${maxTs}|${statusSig}`;
}

class RealtimeSyncService {
  constructor() {
    this._channel = null;
    this._started = false;
    this._listeners = new Set();
    this._fingerprints = new Map();
    this._debounceTimers = new Map();
    this._pollTimer = null;
    this._syncing = false;
    this._lastSyncAt = 0;
    this._eventsBound = false;
  }

  start() {
    this._bindLifecycleEvents();
    this._startChannel();
    this._startAutoPoll();
    // Perform an initial silent sync shortly after boot
    setTimeout(() => this.syncNow({ reason: 'boot', tables: CORE_POLL_TABLES }), 1800);
    if (typeof window !== 'undefined') {
      window.tgcisRealtimeSync = this;
      window.tgcisSyncNow = () => this.syncNow({ reason: 'manual', force: true, tables: CORE_POLL_TABLES });
    }
  }

  _startChannel() {
    if (this._started && this._channel) return;
    const client = dbService.getClient?.();
    if (!client || typeof client.channel !== 'function') return;
    this._started = true;

    try {
      const ch = client.channel('tgcis-erp-live');
      WATCHED_TABLES.forEach((table) => {
        ch.on(
          'postgres_changes',
          { event: '*', schema: 'public', table },
          (payload) => this._handleChange(table, payload)
        );
      });
      ch.subscribe((status) => {
        const connected = status === 'SUBSCRIBED';
        window.dispatchEvent(new CustomEvent('tgcis_realtime_status', { detail: { connected, status } }));
        if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this._started = false;
          this._channel = null;
        }
      });
      this._channel = ch;
    } catch (err) {
      console.warn('[TGCIS Realtime] Could not subscribe:', err?.message || err);
      this._started = false;
      this._channel = null;
    }
  }

  _bindLifecycleEvents() {
    if (this._eventsBound || typeof window === 'undefined') return;
    this._eventsBound = true;

    const triggerResumeSync = (reason) => {
      if (document.hidden || navigator.onLine === false) return;
      if (Date.now() - this._lastSyncAt < MIN_RESUME_GAP_MS) return;
      if (!this._channel) this._startChannel();
      this.syncNow({ reason, tables: CORE_POLL_TABLES });
    };

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) triggerResumeSync('visibility');
    });
    window.addEventListener('focus', () => triggerResumeSync('focus'));
    window.addEventListener('pageshow', () => triggerResumeSync('pageshow'));
    window.addEventListener('online', () => {
      if (!this._channel) this._startChannel();
      this.syncNow({ reason: 'online', force: true, tables: CORE_POLL_TABLES });
    });
  }

  _startAutoPoll() {
    if (this._pollTimer || typeof window === 'undefined') return;
    this._pollTimer = setInterval(() => {
      if (document.hidden || navigator.onLine === false) return;
      this.syncNow({ reason: 'interval', tables: CORE_POLL_TABLES });
    }, POLL_INTERVAL_MS);
  }

  _emitUpdate(table, detail = {}) {
    window.dispatchEvent(new CustomEvent('tgcis_realtime_update', {
      detail: { table, ...detail }
    }));
    this._listeners.forEach((fn) => {
      try { fn(table, detail); } catch (_) {}
    });
  }

  _handleChange(table, payload) {
    // Invalidate RAM cache immediately and debounce a fresh cloud pull into localStorage
    dbService.invalidateCache(table);
    clearTimeout(this._debounceTimers.get(table));
    const timer = setTimeout(async () => {
      this._debounceTimers.delete(table);
      try {
        if (navigator.onLine !== false) {
          const rows = await dbService.select(table, null, true);
          this._fingerprints.set(table, computeFingerprint(rows));
        }
      } catch (_) {}
      this._emitUpdate(table, {
        eventType: payload?.eventType,
        newRow: payload?.new,
        oldRow: payload?.old,
        refreshed: true
      });
    }, 350);
    this._debounceTimers.set(table, timer);
  }

  async syncNow({ reason = 'manual', force = false, tables = CORE_POLL_TABLES } = {}) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { skipped: true, reason: 'offline' };
    if (this._syncing) return { skipped: true, reason: 'busy' };
    if (!force && Date.now() - this._lastSyncAt < 3000) return { skipped: true, reason: 'throttled' };

    this._syncing = true;
    this._lastSyncAt = Date.now();
    const changedTables = [];

    try {
      // 1. Flush any pending offline mutations first so server gets local changes
      if (typeof dbService.processQueue === 'function' && (dbService.getQueue?.() || []).length > 0) {
        await dbService.processQueue().catch(() => {});
      }

      // 2. Refresh target tables in parallel & only notify UI when fingerprints change
      const results = await Promise.all(
        tables.map(async (table) => {
          try {
            const rows = await dbService.select(table, null, true);
            const fp = computeFingerprint(rows);
            const prev = this._fingerprints.get(table);
            this._fingerprints.set(table, fp);
            if (prev !== undefined && prev !== fp) {
              return table;
            }
          } catch (_) {}
          return null;
        })
      );

      results.forEach((tbl) => {
        if (!tbl) return;
        changedTables.push(tbl);
        this._emitUpdate(tbl, { eventType: 'SYNC', source: reason, refreshed: true });
      });

      window.dispatchEvent(new CustomEvent('tgcis_data_synced', {
        detail: { reason, changedTables, at: new Date().toISOString() }
      }));
      return { ok: true, changedTables };
    } finally {
      this._syncing = false;
    }
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  stop() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    this._debounceTimers.forEach((t) => clearTimeout(t));
    this._debounceTimers.clear();
    const client = dbService.getClient?.();
    if (this._channel && client?.removeChannel) {
      try { client.removeChannel(this._channel); } catch (_) {}
    }
    this._channel = null;
    this._started = false;
  }
}

export const realtimeSync = new RealtimeSyncService();
export default realtimeSync;
