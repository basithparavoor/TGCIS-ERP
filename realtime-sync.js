/**
 * TGCIS ERP — Supabase Realtime Live Sync Engine
 * Pushes instant changes for General Attendance, Daily Attendance, Student Leaves,
 * Sickbay Logs, Exam Marks & Students across all connected phones and desktops.
 */

import { dbService } from './supabase-client.js';

const WATCHED_TABLES = [
  'general_attendance_sessions',
  'attendance_records',
  'student_leaves',
  'exam_marks',
  'students',
  'student_sick_logs',
  'exam_question_papers'
];

class RealtimeSyncService {
  constructor() {
    this._channel = null;
    this._started = false;
    this._listeners = new Set();
  }

  start() {
    if (this._started) return;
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
        if (status === 'SUBSCRIBED') {
          window.dispatchEvent(new CustomEvent('tgcis_realtime_status', { detail: { connected: true } }));
        }
      });
      this._channel = ch;
    } catch (err) {
      console.warn('[TGCIS Realtime] Could not subscribe:', err?.message || err);
      this._started = false;
    }
  }

  _handleChange(table, payload) {
    // Invalidate memory cache immediately so next read gets fresh data
    dbService.invalidateCache(table);
    window.dispatchEvent(new CustomEvent('tgcis_realtime_update', {
      detail: { table, eventType: payload?.eventType, newRow: payload?.new, oldRow: payload?.old }
    }));
    this._listeners.forEach((fn) => {
      try { fn(table, payload); } catch (_) {}
    });
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  stop() {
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
