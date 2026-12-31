/**
 * TGCIS ERP — Campus Backup & Restore Service
 * Exports full campus snapshot as Plain JSON, AES-GCM Password-Encrypted JSON,
 * or Summary CSV. Also supports safe restore into local storage & cloud tables.
 */

import { dbService } from './supabase-client.js';
import { formatDateDDMMYYYY, formatTime12h } from './config.js';
import { downloadCsv, formatPdfFilename } from './export-utils.js';

export const BACKUP_TABLES = [
  'students',
  'staff',
  'invoices',
  'attendance_records',
  'general_attendance_sessions',
  'general_attendance_templates',
  'student_leaves',
  'student_sick_logs',
  'dormitories',
  'exam_halls',
  'exam_timetable',
  'exam_day_arrangements',
  'exam_marks',
  'exam_attendance',
  'exam_fee_configs',
  'exam_fee_payments',
  'exam_question_papers',
  'quran_exam_halls',
  'quran_exam_evaluations',
  'pocket_money_transactions',
  'staff_level_assignments',
  'staff_wallet_handovers',
  'induccion_passed_candidates',
  'admission_desk_duties',
  'staff_attendance',
  'notices'
];

async function deriveAesKey(passphrase, saltBytes) {
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function buildBackupSnapshot() {
  const data = {};
  let totalRecords = 0;
  for (const tbl of BACKUP_TABLES) {
    try {
      const rows = await dbService.select(tbl).catch(() => []);
      data[tbl] = Array.isArray(rows) ? rows : [];
      totalRecords += data[tbl].length;
    } catch (_) {
      data[tbl] = [];
    }
  }
  return {
    app: 'TGCIS ERP',
    version: 'v96',
    exportedAt: new Date().toISOString(),
    exportedDisplay: `${formatDateDDMMYYYY(new Date())}, ${formatTime12h(new Date())}`,
    totalRecords,
    tables: data
  };
}

export async function downloadBackupJson(passphrase = '') {
  const snapshot = await buildBackupSnapshot();
  const dateTag = new Date().toISOString().slice(0, 10);
  let content = '';
  let filename = formatPdfFilename(`Backup_${dateTag}`, '', '', { category: 'RPT' });

  if (passphrase && passphrase.length >= 6 && crypto?.subtle) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passphrase, salt);
    const enc = new TextEncoder().encode(JSON.stringify(snapshot));
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc));
    content = JSON.stringify({
      tgcisEncryptedBackup: true,
      alg: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256-100k',
      exportedAt: snapshot.exportedAt,
      totalRecords: snapshot.totalRecords,
      salt: bytesToB64(salt),
      iv: bytesToB64(iv),
      payload: bytesToB64(cipher)
    }, null, 2);
    filename += '_ENCRYPTED';
  } else {
    content = JSON.stringify(snapshot, null, 2);
  }

  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  // Save last backup metadata + optional cloud snapshot copy
  const meta = { exportedAt: snapshot.exportedAt, totalRecords: snapshot.totalRecords, encrypted: Boolean(passphrase && passphrase.length >= 6) };
  try { localStorage.setItem('tgcis_last_backup_meta', JSON.stringify(meta)); } catch (_) {}
  try {
    await dbService.upsert('campus_backups', {
      id: `BKP-${dateTag}`,
      label: `Daily Snapshot (${dateTag})`,
      encrypted: meta.encrypted,
      recordCount: snapshot.totalRecords,
      createdBy: 'Admin',
      payload: meta.encrypted ? JSON.parse(content) : snapshot
    });
  } catch (_) {}

  return meta;
}

export async function exportBackupSummaryCsv() {
  const snapshot = await buildBackupSnapshot();
  const rows = Object.entries(snapshot.tables).map(([tbl, arr]) => [tbl, arr.length, snapshot.exportedDisplay]);
  downloadCsv(`Backup_Summary_${new Date().toISOString().slice(0, 10)}.csv`, [['Table', 'Record Count', 'Snapshot Time'], ...rows]);
  return snapshot.totalRecords;
}

export async function restoreBackupFromText(rawText, passphrase = '') {
  let parsed = JSON.parse(rawText);
  if (parsed.tgcisEncryptedBackup) {
    if (!passphrase) throw new Error('This backup is encrypted. Enter the backup passphrase.');
    const salt = b64ToBytes(parsed.salt);
    const iv = b64ToBytes(parsed.iv);
    const payload = b64ToBytes(parsed.payload);
    const key = await deriveAesKey(passphrase, salt);
    const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, payload);
    parsed = JSON.parse(new TextDecoder().decode(dec));
  }
  if (!parsed?.tables || typeof parsed.tables !== 'object') {
    throw new Error('Invalid TGCIS backup file.');
  }

  let restored = 0;
  for (const [tbl, rows] of Object.entries(parsed.tables)) {
    if (!Array.isArray(rows) || !rows.length) continue;
    dbService.setLocal(tbl, rows);
    dbService.invalidateCache(tbl);
    restored += rows.length;
    for (const r of rows) {
      if (r && r.id) {
        try { await dbService.upsert(tbl, r); } catch (_) {}
      }
    }
  }
  return restored;
}
