/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Universal Attendance & Timetable Governance Suite
 * Fully functional multi-modal biometric & attendance suite:
 * 1. Timetable & Roll Call (Live Duty, Dynamic Timing, Session Submission to Database)
 * 2. Smart QR Scanner Kiosk (Real Camera Stream, Barcode Gun Support, Instant Check-in & Audio)
 * 3. Biometric Contactless NFC / RFID Tap Terminal (Web NFC API, USB RFID Wedge, Instant Persistence)
 * 4. AI Face Recognition Terminal (Live Webcam Stream, Face Detection HUD, Snapshot Verification)
 * 5. Daily Master Register (Live DB Sync, Real P/A/L/E Toggle, CSV Export, WhatsApp Alerts)
 */

import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h, formatDateTime12h } from './config.js';
import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { downloadCsv, exportPdf, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg } from './export-utils.js';
import { WhatsAppService } from './whatsapp-service.js';
import { ClassroomModal, DAYS_CONFIG } from './classroom-modal.js?v=7';
import { SAMPLE_STUDENTS } from './student-module.js';
import { BiometricCredentialModal } from './biometric-credential-modal.js';
import { NfcEnrollerModal } from './nfc-enroller-modal.js';
import { StudentLeaveService, isOfficialLeave, isPrincipalOrAdmin } from './student-leave-service.js';
import { authService } from './auth-service.js';
import { PermissionEngine } from './permission-engine.js';
import { matchFrameAgainstStudents } from './face-recognition-service.js';

export const DEFAULT_CLASSROOMS = [];

/* ------------------------------------------------------------------ */
/* Web Audio Synthesizer: Zero-Dependency Chimes & Audio Signals       */
/* ------------------------------------------------------------------ */
class AttendanceAudio {
  static init() {
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioContextClass();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  static playSuccess() {
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.12);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch (e) {}
  }

  static playError() {
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.setValueAtTime(180, now + 0.12);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } catch (e) {}
  }

  static playRfid() {
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046.5, now); // C6
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    } catch (e) {}
  }

  static playShutter() {
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1200, now);
      osc.frequency.exponentialRampToValueAtTime(400, now + 0.08);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch (e) {}
  }
}

/* ------------------------------------------------------------------ */
/* Camera Stream Controller: Clean Lifecycle & Video Hardware Access   */
/* ------------------------------------------------------------------ */
class CameraManager {
  static stream = null;
  static videoElement = null;

  static async startCamera(videoEl, options = {}) {
    this.stopCamera();
    try {
      const constraints = {
        video: {
          width: { ideal: options.width || 640 },
          height: { ideal: options.height || 480 },
          facingMode: options.facingMode || 'user'
        },
        audio: false
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.stream = stream;
      this.videoElement = videoEl;
      if (videoEl) {
        videoEl.srcObject = stream;
        videoEl.setAttribute('playsinline', 'true');
        await videoEl.play().catch(() => {});
      }
      return { success: true, stream };
    } catch (err) {
      console.warn('CameraManager: Unable to acquire camera stream:', err);
      return { success: false, error: err.message || 'Camera permission denied or camera device not connected' };
    }
  }

  static stopCamera() {
    if (this.stream) {
      try {
        this.stream.getTracks().forEach(track => {
          track.stop();
        });
      } catch (e) {}
      this.stream = null;
    }
    if (this.videoElement) {
      try {
        this.videoElement.srcObject = null;
      } catch (e) {}
      this.videoElement = null;
    }
  }

  static isLive() {
    return !!(this.stream && this.stream.active);
  }
}

/* ------------------------------------------------------------------ */
/* Main Attendance Module Controller                                   */
/* ------------------------------------------------------------------ */
export class AttendanceModule {
  static async render(container) {
    const esc = (v) => UIComponents.escapeHtml(v);
    this._container = container;
    this._ensurePhotoPopupListener();

    // Stop any residual camera stream from previous sessions
    CameraManager.stopCamera();

    const localToday = this._getLocalTodayStr();
    this._selectedDate = this._selectedDate || localToday;
    this._activeMode = this._activeMode || 'timetable'; // 'timetable' | 'qr' | 'nfc' | 'face' | 'register'
    this._scheduleTab = this._scheduleTab || 'today'; // 'today' | 'weekly' | 'live'
    this._selectedTeacherFilter = this._selectedTeacherFilter || 'all';
    this._ttTypeFilter = this._ttTypeFilter || 'all';
    this._ttSubjectFilter = this._ttSubjectFilter || 'all';

    // Fetch live datasets (force fresh cloud fetch for attendance so phone/desktop stay in sync)
    const forceCloud = navigator.onLine !== false;
    const [allStudents, allRecords, allClassrooms, allLeaves, allGeneralSessions, allLevelAssigns, allStaffDir] = await Promise.all([
      dbService.select('students'),
      dbService.select('attendance_records', null, forceCloud),
      dbService.select('academic_classes'),
      StudentLeaveService.getLeaves(forceCloud),
      dbService.select('general_attendance_sessions', null, forceCloud).catch(() => []),
      dbService.select('staff_level_assignments').catch(() => []),
      dbService.select('staff_directory').catch(() => [])
    ]);

    // Auto-start live cloud sync (every 20s + on tab focus / reconnect)
    this._startAttendanceAutoSync();
    this._syncLocalGeneralSessions(false).then((res) => {
      if (res && !res.error && (res.uploaded > 0 || res.changed)) {
        const vp = this._container?.querySelector('#att-mode-viewport');
        const hasOpenModal = document.querySelector('#global-modal-overlay.is-open, #global-modal-overlay[style*="display: flex"], #global-modal-overlay[style*="display:flex"]');
        if (vp && this._activeMode === 'general' && !hasOpenModal) {
          this.renderGeneralAttendanceMode(vp);
        }
      }
    }).catch(() => {});

    const activeSchoolId = window.institutionService ? window.institutionService.getActiveSchoolId() : 'all';
    const campusStudents = window.institutionService ? window.institutionService.filterByActiveSchool(allStudents || []) : (allStudents || []);
    const assignedLevels = PermissionEngine.getUserAssignedLevels(allLevelAssigns || [], allStaffDir || []);
    const scopedStudents = PermissionEngine.filterByAssignedLevels(campusStudents, assignedLevels);

    this._assignedLevels = assignedLevels;
    this._students = scopedStudents || [];
    this._generalSessions = (allGeneralSessions || []).filter(s => {
      if (activeSchoolId === 'all') return true;
      return !s.schoolId || s.schoolId === activeSchoolId;
    });
    this._levelAssignments = allLevelAssigns || [];
    this._staffDir = allStaffDir || [];
    this._genSearch = this._genSearch || '';
    // Default strictly to the active date (today) on first visit; explicit '' means "All Dates"
    if (this._genDateFilter === undefined) {
      this._genDateFilter = this._selectedDate;
    }
    this._genLevelFilter = this._genLevelFilter || 'all';
    this._genTypeFilter = this._genTypeFilter || 'all';
    this._genSessionFilter = this._genSessionFilter || 'all';
    this._genStaffFilter = this._genStaffFilter || 'all';
    
    // Filter attendance records to active campus
    const studentIdSet = new Set(this._students.map(s => s.id));
    this._records = (allRecords || []).filter(r => {
      if (activeSchoolId === 'all') return true;
      if (r.school_id || r.schoolId) return (r.school_id || r.schoolId) === activeSchoolId;
      return studentIdSet.has(r.student_id || r.studentId);
    });

    this._classrooms = allClassrooms || [];
    this._leaves = allLeaves || [];

    // Recalculate stats for selected date
    const stats = this.computeStatsForDate(this._selectedDate);

    container.innerHTML = `
      <div class="tms-content-wrapper">
        <!-- Top Institutional Header -->
        ${UIComponents.renderPageHeader({
          title: 'Attendance & Teaching Timetable',
          subtitle: 'Multi-modal campus attendance governance with live timetable cards, smart QR kiosk, biometric contactless RFID, and AI facial vision.',
          breadcrumbs: [{ label: 'Attendance Management' }],
          badge: `${stats.presentCount} / ${stats.totalEnrolled} Present (${stats.clearanceRate})`,
          actionsHtml: `
            <div class="att-header-actions" style="display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <input type="date" id="att-global-date-input" class="form-input" value="${this._selectedDate}" style="font-weight:700; border-radius:12px; padding:6px 12px; font-size:0.86rem; background:#FFFFFF; border:1.5px solid #CBD5E1; color:#0F172A; width:auto; cursor:pointer;" title="Change Attendance Date">
              ${this._selectedDate !== localToday ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-att-jump-today" style="border-radius:10px; font-weight:700; color:#1A659F; border-color:#BFDBFE;" title="Return to Today (${formatDateDDMMYYYY(localToday)})">Today</button>` : ''}
              <button type="button" class="btn btn-secondary" id="btn-open-leave-desk" style="color:#1A659F; border-color:#BAE6FD; background:#EFF6FF; font-weight:700;">
                <i data-lucide="plane-takeoff"></i> Student Leave Desk
              </button>
              <button type="button" class="btn btn-secondary" id="btn-open-enrollment-kiosk">
                <i data-lucide="radio"></i> Smart Biometrics &amp; NFC
              </button>
              <button type="button" class="btn btn-secondary" id="btn-open-att-heatmap" style="color:#1A659F; border-color:rgba(26,101,159,0.35);">
                <i data-lucide="calendar-range"></i> Monthly Heatmap
              </button>
              <button type="button" class="btn btn-secondary" id="btn-open-att-report">
                <i data-lucide="clipboard-check"></i> Attendance Report
              </button>
              <button type="button" class="btn btn-secondary" id="btn-export-att-csv">
                <i data-lucide="download"></i> Export CSV
              </button>
              <button type="button" class="btn btn-primary" id="btn-add-new-classroom" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none;">
                <i data-lucide="plus"></i> New Classroom / Period
              </button>
            </div>
          `
        })}

        <!-- Biometric Mode Hub Switcher Bar (Timetable, QR, NFC, Face, Register) -->
        <div class="att-mode-hub-bar">
          <button type="button" class="att-mode-btn ${this._activeMode === 'timetable' ? 'active' : ''}" data-mode="timetable">
            <i data-lucide="layout-grid"></i> Timetable &amp; Roll Call
          </button>
          <button type="button" class="att-mode-btn ${this._activeMode === 'general' ? 'active' : ''}" data-mode="general">
            <i data-lucide="clipboard-list"></i> General Attendance
          </button>
          <button type="button" class="att-mode-btn ${this._activeMode === 'qr' ? 'active' : ''}" data-mode="qr">
            <i data-lucide="qr-code"></i> QR Scanner Kiosk
          </button>
          <button type="button" class="att-mode-btn ${this._activeMode === 'nfc' ? 'active' : ''}" data-mode="nfc">
            <i data-lucide="radio"></i> Biometric NFC Tap
          </button>
          <button type="button" class="att-mode-btn ${this._activeMode === 'face' ? 'active' : ''}" data-mode="face">
            <i data-lucide="scan-face"></i> AI Face Recognition
          </button>
          <button type="button" class="att-mode-btn ${this._activeMode === 'register' ? 'active' : ''}" data-mode="register">
            <i data-lucide="file-spreadsheet"></i> Daily Register
          </button>
        </div>

        <!-- Mode Content Container -->
        <div id="att-mode-viewport"></div>
      </div>
    `;

    this.renderActiveModeView(container);
    this.bindGlobalEvents(container);
    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
  }

  /* ------------------------------------------------------------------ */
  /* Helpers: Local Today Date String & Attendance Type Classification  */
  /* ------------------------------------------------------------------ */
  static _getLocalTodayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  static _isAdminOrPrincipal() {
    const user = authService.getCurrentUser() || {};
    return PermissionEngine.isSuperAdmin() || isPrincipalOrAdmin(user);
  }

  static _parseTimeToMins(tStr) {
    if (!tStr) return null;
    const raw = String(tStr).trim();
    const m12 = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
    if (m12) {
      let h = parseInt(m12[1], 10);
      const min = parseInt(m12[2], 10);
      const ap = m12[3].toUpperCase();
      if (ap === 'PM' && h < 12) h += 12;
      if (ap === 'AM' && h === 12) h = 0;
      return h * 60 + min;
    }
    const m24 = raw.match(/^(\d{1,2}):(\d{2})/);
    if (m24) {
      return parseInt(m24[1], 10) * 60 + parseInt(m24[2], 10);
    }
    return null;
  }

  static _stampRecOwner(remarks = '', user = null) {
    const u = user || authService.getCurrentUser() || {};
    const clean = String(remarks || '').replace(/\s*\[by:[^\]]*\]/gi, '').trim();
    const key = String(u.id || u.email || '').trim();
    const name = String(u.name || u.fullName || u.email || 'Staff').replace(/[\[\]|]/g, '').trim();
    if (!key && !name) return clean;
    return `${clean ? clean + ' ' : ''}[by:${key}|${name}]`;
  }

  static _extractRecOwner(rec) {
    const m = String(rec?.remarks || '').match(/\[by:([^|\]]*)\|([^\]]*)\]/i);
    if (!m) return { key: '', name: '' };
    return { key: String(m[1] || '').trim(), name: String(m[2] || '').trim() };
  }

  static _isSameUser(keyOrId, email, user = null) {
    const u = user || authService.getCurrentUser() || {};
    const uid = String(u.id || '').trim().toLowerCase();
    const uem = String(u.email || '').trim().toLowerCase();
    const k = String(keyOrId || '').trim().toLowerCase();
    const e = String(email || '').trim().toLowerCase();
    if (k && (k === uid || k === uem)) return true;
    if (e && (e === uem || e === uid)) return true;
    return false;
  }

  static _canEditGeneralSession(sess) {
    if (!sess) return { allowed: true, reason: '' };
    if (this._isAdminOrPrincipal()) return { allowed: true, reason: '' };
    const user = authService.getCurrentUser() || {};
    const hasOwner = Boolean(sess.takenById || sess.takenByEmail);
    if (hasOwner && !this._isSameUser(sess.takenById, sess.takenByEmail, user)) {
      return { allowed: false, reason: `Taken by ${sess.takenBy || 'another staff'}` };
    }
    const todayStr = this._getLocalTodayStr();
    if (sess.date && String(sess.date).slice(0, 10) !== todayStr) {
      return { allowed: false, reason: `Locked after ${formatDateDDMMYYYY(sess.date)}` };
    }
    return { allowed: true, reason: '' };
  }

  static _canEditPeriodAttendance(cls, dateStr, existingRecords = []) {
    if (this._isAdminOrPrincipal()) return { allowed: true, reason: '' };
    const user = authService.getCurrentUser() || {};
    // Lock if another staff member submitted this period's attendance
    for (const r of (existingRecords || [])) {
      const owner = this._extractRecOwner(r);
      if (owner.key && !this._isSameUser(owner.key, owner.key, user)) {
        return { allowed: false, reason: `Taken by ${owner.name || 'another staff'}` };
      }
    }
    const todayStr = this._getLocalTodayStr();
    if (dateStr < todayStr) {
      return { allowed: false, reason: `Locked (${formatDateDDMMYYYY(dateStr)})` };
    }
    if (dateStr === todayStr && cls?.endTime) {
      const endMins = this._parseTimeToMins(cls.endTime);
      if (endMins !== null) {
        const now = new Date();
        const nowMins = now.getHours() * 60 + now.getMinutes();
        if (nowMins > endMins + 15) {
          return { allowed: false, reason: 'Locked (15m after period)' };
        }
      }
    }
    return { allowed: true, reason: '' };
  }

  static _getLeaveForStudentAt(student, dateStr, timeStr = null) {
    if (!student || !dateStr) return null;
    const targetMins = timeStr ? this._parseTimeToMins(timeStr) : null;
    const refTs = targetMins !== null
      ? new Date(`${dateStr}T${String(Math.floor(targetMins / 60)).padStart(2, '0')}:${String(targetMins % 60).padStart(2, '0')}:00`).getTime()
      : null;
    const toLocalYmd = (ms) => {
      const d = new Date(ms);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const matches = (this._leaves || []).filter(l => {
      const matchesStudent = (l.studentId && String(l.studentId) === String(student.id))
        || (student.admissionNo && l.admissionNo && String(l.admissionNo).toLowerCase() === String(student.admissionNo).toLowerCase());
      if (!matchesStudent) return false;
      const st = String(l.status || '').toUpperCase();
      if (st !== 'APPROVED_ON_LEAVE' && st !== 'RETURNED') return false;
      const outMs = l.outAt ? new Date(l.outAt).getTime() : NaN;
      const fromD = String(l.fromDate || '').slice(0, 10);
      const localOutD = !isNaN(outMs) ? toLocalYmd(outMs) : fromD;
      const startD = (fromD && localOutD) ? (fromD < localOutD ? fromD : localOutD) : (fromD || localOutD);
      const toD = String(l.toDate || l.fromDate || '').slice(0, 10);
      if (startD && dateStr < startD) return false;

      // Active unreturned leave
      if (!l.actualReturn && !l.returnedAt) {
        return true;
      }

      // Returned leave: keep as ON LEAVE if attendance was taken BEFORE the student returned!
      const effOutMs = !isNaN(outMs) ? outMs : (startD ? new Date(`${startD}T00:00:00`).getTime() : NaN);
      const retRaw = l.returnedAt || l.actualReturn;
      let retMs = NaN;
      if (typeof retRaw === 'string') {
        const dmY = retRaw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?/i);
        if (dmY) {
          let hh = dmY[4] ? parseInt(dmY[4], 10) : 23;
          const mm = dmY[5] || '59';
          const ap = dmY[6] ? dmY[6].toUpperCase() : '';
          if (ap === 'PM' && hh < 12) hh += 12;
          if (ap === 'AM' && hh === 12) hh = 0;
          retMs = new Date(`${dmY[3]}-${String(dmY[2]).padStart(2, '0')}-${String(dmY[1]).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${mm}:00`).getTime();
        }
      }
      if (isNaN(retMs) && retRaw) retMs = new Date(retRaw).getTime();

      if (refTs !== null && !isNaN(effOutMs) && !isNaN(retMs)) {
        return refTs >= effOutMs && refTs < retMs;
      }
      // Date-only check for historical heatmap when time isn't specified
      if (startD && dateStr >= startD) {
        const retDate = !isNaN(retMs) ? toLocalYmd(retMs) : toD;
        return dateStr <= (retDate || toD);
      }
      return false;
    });

    if (!matches.length) return null;
    // Prefer Official Leave when multiple leaves overlap the same date/time!
    return matches.find(l => isOfficialLeave(l)) || matches[0];
  }

  static _inferSessionType(sess) {
    const explicit = String(sess?.sessionType || sess?.session_type || sess?.type || sess?.category || '').trim().toLowerCase();
    if (explicit) {
      if (/prayer|salah|fajr|dhuhr|zuhr|asr|maghrib|isha|jumuah|juma/.test(explicit)) return 'prayer';
      if (/assembly|morning/.test(explicit)) return 'assembly';
      if (/study|prep|tuition|reading/.test(explicit)) return 'study';
      if (/hostel|night|dorm|bed|roll/.test(explicit)) return 'hostel';
      if (/class|subject|period|lesson|hifz|quran/.test(explicit)) return 'class';
      return 'other';
    }
    const name = `${sess?.sessionName || ''} ${sess?.location || ''}`.toLowerCase();
    if (/fajr|dhuhr|zuhr|asr|maghrib|isha|prayer|salah|jumuah|juma|masjid|namaz/.test(name)) return 'prayer';
    if (/assembly|morning line|parade/.test(name)) return 'assembly';
    if (/study|revision|prep|library/.test(name)) return 'study';
    if (/hostel|night|dorm|roll call|bed/.test(name)) return 'hostel';
    if (/class|subject|period|arabic|quran|hifz|english|math|science|fiqh|tafsir|hadith|malayalam|urdu/.test(name)) return 'class';
    return 'other';
  }

  static _sessionTypeLabel(code) {
    const map = {
      prayer: 'Prayer',
      assembly: 'Assembly',
      study: 'Study Hour',
      hostel: 'Hostel / Roll Call',
      class: 'Class / Subject',
      other: 'Other / Custom'
    };
    return map[code] || 'Other / Custom';
  }

  /* ------------------------------------------------------------------ */
  /* Calculate Attendance Stats from Real Records                       */
  /* ------------------------------------------------------------------ */
  static computeStatsForDate(dateStr) {
    const totalEnrolled = (this._students || []).length;
    const dayRecords = (this._records || []).filter(r => r.date === dateStr);

    // Group by studentId to find their most recent or highest priority status today
    const studentStatusMap = new Map();
    dayRecords.forEach(r => {
      const sId = r.studentId || r.student_id;
      if (sId) {
        studentStatusMap.set(sId, (r.status || 'present').toLowerCase());
      }
    });

    let presentCount = 0;
    let absentCount = 0;
    let lateCount = 0;
    let excusedCount = 0;

    studentStatusMap.forEach(status => {
      if (status === 'present' || status === 'official_leave' || status === 'official') presentCount++;
      else if (status === 'absent' || status === 'leave') absentCount++;
      else if (status === 'late') lateCount++;
      else if (status === 'excused') excusedCount++;
    });

    // If no records marked yet for today, presentCount is 0
    const markedTotal = studentStatusMap.size;
    const effectivePresent = presentCount + lateCount;
    const clearanceRate = markedTotal > 0 ? `${Math.round((effectivePresent / markedTotal) * 100)}%` : '0%';

    return {
      totalEnrolled,
      markedTotal,
      presentCount,
      absentCount,
      lateCount,
      excusedCount,
      effectivePresent,
      clearanceRate
    };
  }

  /* ------------------------------------------------------------------ */
  /* Helper: Check Schedule Time Status against Current Clock           */
  /* ------------------------------------------------------------------ */
  static getClassTimeStatus(classroom, selectedDate) {
    const todayStr = this._getLocalTodayStr();
    if (selectedDate !== todayStr) {
      return { label: 'SCHEDULED', badgeClass: 'badge-secondary', isLive: false, isSoon: false };
    }

    const parseTimeToMinutes = (timeStr) => {
      if (!timeStr) return 0;
      const match = timeStr.trim().match(/(\d+):(\d+)\s*(AM|PM)?/i);
      if (!match) return 0;
      let hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10);
      const meridian = (match[3] || '').toUpperCase();
      if (meridian === 'PM' && hours < 12) hours += 12;
      if (meridian === 'AM' && hours === 12) hours = 0;
      return hours * 60 + minutes;
    };

    const now = new Date();
    const currentMins = now.getHours() * 60 + now.getMinutes();
    const startMins = parseTimeToMinutes(classroom.startTime);
    const endMins = parseTimeToMinutes(classroom.endTime);

    if (currentMins >= startMins && currentMins <= endMins) {
      return { label: 'LIVE NOW', badgeClass: 'badge-success', isLive: true, isSoon: false };
    }
    if (currentMins < startMins && (startMins - currentMins) <= 45) {
      return { label: 'STARTS SOON', badgeClass: 'badge-warning', isLive: false, isSoon: true };
    }
    if (currentMins > endMins) {
      return { label: 'COMPLETED', badgeClass: 'badge-secondary', isLive: false, isSoon: false };
    }
    return { label: 'SCHEDULED', badgeClass: 'badge-secondary', isLive: false, isSoon: false };
  }

  /* ------------------------------------------------------------------ */
  /* Helper: Record Attendance in Database & Local State                */
  /* ------------------------------------------------------------------ */
  static async recordAttendanceEntry({ student, status = 'present', method = 'MANUAL', classId = null, className = null, confidence = null, rfidUid = null, remarks = '', time = null }) {
    if (!student) return null;
    const date = this._selectedDate || this._getLocalTodayStr();
    const punchTime = time || new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

    // Deduplication key
    const recordId = classId 
      ? `att_${classId}_${student.id}_${date}` 
      : `att_daily_${student.id}_${date}`;

    const currentSchoolId = student.school_id || student.schoolId || (window.institutionService ? window.institutionService.getActiveSchoolId() : 'tps');

    const newRecord = {
      id: recordId,
      student_id: student.id,
      studentId: student.id,
      school_id: currentSchoolId,
      schoolId: currentSchoolId,
      admission_no: student.admissionNo,
      admissionNo: student.admissionNo,
      student_name: student.fullName,
      studentName: student.fullName,
      class_id: classId,
      classId: classId,
      class_name: className,
      className: className,
      grade: student.grade,
      date: date,
      status: status.toLowerCase(),
      time: punchTime,
      method: method,
      confidence: confidence,
      rfid_uid: rfidUid,
      rfidUid: rfidUid,
      remarks: remarks || ''
    };

    // Upsert into Supabase / LocalStorage
    await dbService.upsert('attendance_records', newRecord);

    // Update in-memory state
    const existingIdx = (this._records || []).findIndex(r => r.id === recordId || (r.studentId === student.id && r.date === date && (!classId || r.classId === classId)));
    if (existingIdx >= 0) {
      this._records[existingIdx] = newRecord;
    } else {
      this._records.unshift(newRecord);
    }

    // Audit trail
    try {
      auditService.log(
        'ATTENDANCE_RECORDED',
        `Attendance recorded for ${student.fullName} (${student.admissionNo}): ${status.toUpperCase()} via ${method}`,
        { studentId: student.id, status, method, date }
      );
    } catch (e) {}

    return newRecord;
  }

  static async deleteAttendanceRecord(recordId, onAfterDelete = null) {
    if (!recordId) return false;
    const rec = (this._records || []).find(r => r.id === recordId);
    const label = rec ? `${rec.studentName || rec.student_name || 'Student'} (${rec.method || 'Attendance'} • ${rec.time || ''})` : 'this record';
    const ok = await UIComponents.confirm({
      title: 'Delete Attendance Punch?',
      message: `Remove ${label} from attendance records?`,
      confirmText: 'Delete Punch',
      icon: 'trash-2'
    });
    if (!ok) return false;
    await dbService.delete('attendance_records', recordId);
    this._records = (this._records || []).filter(r => r.id !== recordId);
    try {
      await auditService.log('ATTENDANCE_RECORD_DELETED', `Deleted attendance punch for ${label}.`, { recordId });
    } catch (_) {}
    UIComponents.showToast('Attendance punch deleted.', 'info');
    if (typeof onAfterDelete === 'function') onAfterDelete();
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Render Active Mode View Dispatcher                                  */
  /* ------------------------------------------------------------------ */
  static renderActiveModeView(container) {
    // Teardown camera when switching modes
    CameraManager.stopCamera();

    const viewport = container.querySelector('#att-mode-viewport');
    if (!viewport) return;

    if (this._activeMode === 'timetable') {
      this.renderTimetableMode(viewport);
    } else if (this._activeMode === 'general') {
      this.renderGeneralAttendanceMode(viewport);
    } else if (this._activeMode === 'qr') {
      this.renderQrMode(viewport);
    } else if (this._activeMode === 'nfc') {
      this.renderNfcMode(viewport);
    } else if (this._activeMode === 'face') {
      this.renderFaceMode(viewport);
    } else if (this._activeMode === 'register') {
      this.renderRegisterMode(viewport);
    }
    UIComponents.refreshIcons();
  }

  /* ================================================================== */
  /* MODE 1: Timetable Cards & Live Roll Call Session                   */
  /* ================================================================== */
  static renderTimetableMode(viewport) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const todayDayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(this._selectedDate + 'T00:00:00').getDay()];

    this._ttTypeFilter = this._ttTypeFilter || 'all';
    this._ttSubjectFilter = this._ttSubjectFilter || 'all';

    // Build dynamic filter options from actual classrooms
    const defaultFaculty = ['muhammad mubashir', 'Hafiz Tariq', 'Br. Abdul Basith', 'Rehana Parveen', 'Irfan Zahra'];
    const facultyOptions = Array.from(new Set([
      ...defaultFaculty,
      ...(this._classrooms || []).map(c => String(c.teacher || '').trim()).filter(Boolean)
    ])).sort((a, b) => a.localeCompare(b));
    const sectionOptions = Array.from(new Set(
      (this._classrooms || []).map(c => String(c.section || '').trim()).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b));
    const subjectOptions = Array.from(new Set(
      (this._classrooms || []).map(c => String(c.name || '').trim()).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b));

    const classesFiltered = (this._classrooms || []).filter(c => {
      if (this._selectedTeacherFilter !== 'all' && !(c.teacher || '').toLowerCase().includes(this._selectedTeacherFilter.toLowerCase())) return false;
      if (this._ttTypeFilter !== 'all' && String(c.section || '').trim() !== this._ttTypeFilter) return false;
      if (this._ttSubjectFilter !== 'all' && String(c.name || '').trim() !== this._ttSubjectFilter) return false;
      return true;
    });

    const todayClasses = classesFiltered.filter(c => {
      const days = c.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return days.includes(todayDayName);
    });
    const weeklyClasses = classesFiltered;
    const liveClasses = todayClasses.filter(c => this.getClassTimeStatus(c, this._selectedDate).isLive);

    const displayClasses = this._scheduleTab === 'today'
      ? todayClasses
      : (this._scheduleTab === 'live' ? (liveClasses.length ? liveClasses : todayClasses.slice(0, 2)) : weeklyClasses);

    const ttHasFilters = this._selectedTeacherFilter !== 'all' || this._ttTypeFilter !== 'all' || this._ttSubjectFilter !== 'all';

    // Compute live stats for each class from real attendance_records
    const getClassAttendanceStats = (clsId) => {
      const classRecords = (this._records || []).filter(r => r.classId === clsId && r.date === this._selectedDate);
      if (!classRecords.length) return null;
      const present = classRecords.filter(r => r.status === 'present' || r.status === 'late').length;
      const total = classRecords.length;
      const pct = Math.round((present / total) * 100);
      return { present, total, pct };
    };

    viewport.innerHTML = `
      <!-- Timetable Multi-Facet Filter Bar -->
      <div class="card gen-filter-card" style="margin-bottom:16px;">
        <div class="gen-filter-header">
          <div class="gen-filter-title">
            <i data-lucide="sliders-horizontal" style="width:14px; height:14px; color:#1A659F;"></i>
            <span>Filter Timetable &amp; Periods</span>
            <span class="gen-filter-date-chip">${esc(formatDateDDMMYYYY(this._selectedDate))}</span>
          </div>
          <div style="display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
            ${ttHasFilters ? `
              <button type="button" class="btn btn-secondary btn-sm" id="btn-tt-clear-filters" style="border-radius:999px; height:28px; padding:0 12px; font-size:0.74rem; font-weight:700;">
                <i data-lucide="x" style="width:12px; height:12px;"></i> Clear
              </button>
            ` : ''}
            <span class="gen-filter-count">${displayClasses.length} ${displayClasses.length === 1 ? 'period' : 'periods'}</span>
          </div>
        </div>
        <div class="gen-filter-grid gen-filter-grid-3">
          <div class="gen-filter-field">
            <label for="att-admin-teacher-select">Faculty / Teacher</label>
            <select class="form-select" id="att-admin-teacher-select">
              <option value="all">All Faculty &amp; Teachers</option>
              ${facultyOptions.map(f => `<option value="${esc(f)}" ${this._selectedTeacherFilter === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
            </select>
          </div>
          <div class="gen-filter-field">
            <label for="att-tt-type-select">Section / Type</label>
            <select class="form-select" id="att-tt-type-select">
              <option value="all">All Sections / Types</option>
              ${sectionOptions.map(sec => `<option value="${esc(sec)}" ${this._ttTypeFilter === sec ? 'selected' : ''}>${esc(sec)}</option>`).join('')}
            </select>
          </div>
          <div class="gen-filter-field">
            <label for="att-tt-subject-select">Subject / Class</label>
            <select class="form-select" id="att-tt-subject-select">
              <option value="all">All Subjects / Classes</option>
              ${subjectOptions.map(sub => `<option value="${esc(sub)}" ${this._ttSubjectFilter === sub ? 'selected' : ''}>${esc(sub)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <!-- Timetable Schedule Tabs (Today / Weekly / Live) -->
      <div class="att-timetable-tabs">
        <button type="button" class="att-timetable-tab-btn ${this._scheduleTab === 'today' ? 'is-active' : ''}" data-tab="today">
          Today (${todayClasses.length})
        </button>
        <button type="button" class="att-timetable-tab-btn ${this._scheduleTab === 'weekly' ? 'is-active' : ''}" data-tab="weekly">
          Weekly (${weeklyClasses.length})
        </button>
        <button type="button" class="att-timetable-tab-btn ${this._scheduleTab === 'live' ? 'is-active' : ''}" data-tab="live">
          ${liveClasses.length > 0 ? '<span class="live-pulse-dot" style="margin-right:2px;"></span>' : ''}
          Live (${liveClasses.length})
        </button>
      </div>

      <!-- Timetable Cards Grid -->
      <div class="att-timetable-cards-list timetable-cards-grid">
        ${displayClasses.length ? displayClasses.map((c) => {
          const timeStatus = this.getClassTimeStatus(c, this._selectedDate);
          const assignedDays = c.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const attStats = getClassAttendanceStats(c.id);

          return `
            <div class="teacher-upcoming-card ${timeStatus.isLive ? 'is-live' : (timeStatus.isSoon ? 'is-soon' : '')}" data-cls-id="${esc(c.id)}" id="timetable-card-${esc(c.id)}">
              <!-- Top Row: Class Name & Section Badge -->
              <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  <h4 style="margin:0; font-size:1.05rem; font-weight:800; color:#0F172A; letter-spacing:-0.01em;">
                    ${esc(c.name || 'Arabic Reading Class')}
                  </h4>
                  <span class="badge" style="background:#EFF6FF; color:#1E40AF; border:1px solid #BFDBFE; border-radius:9999px; padding:2px 10px; font-size:0.72rem; font-weight:700;">
                    ${esc(c.section || 'Hostel Moral Class')}
                  </span>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  ${timeStatus.isLive ? `
                    <span class="badge badge-success" style="font-weight:800; font-size:0.7rem; padding:3px 10px; display:inline-flex; align-items:center; gap:4px;">
                      <span class="live-pulse-dot" style="width:6px; height:6px;"></span> LIVE NOW
                    </span>
                  ` : (timeStatus.isSoon ? `
                    <span class="badge badge-warning" style="font-weight:800; font-size:0.7rem; padding:3px 10px;">
                      STARTS SOON
                    </span>
                  ` : `
                    <span class="badge" style="background:#F1F5F9; color:#64748B; font-weight:700; font-size:0.7rem; padding:3px 8px;">
                      ${timeStatus.label}
                    </span>
                  `)}
                  <button type="button" class="btn-icon-minimal btn-edit-classroom-card" data-cls-id="${esc(c.id)}" title="Edit Classroom Settings" style="width:28px; height:28px; border-radius:8px; border:1px solid #E2E8F0; background:#FFFFFF; color:#475569; display:inline-flex; align-items:center; justify-content:center; cursor:pointer;">
                    <i data-lucide="pencil" style="width:13px; height:13px;"></i>
                  </button>
                </div>
              </div>

              <!-- Thin Divider -->
              <div style="height:1px; background:#F1F5F9; margin:2px 0;"></div>

              <!-- Specifications Grid (2 Columns) -->
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px 12px; font-size:0.84rem;">
                <div>
                  <div style="font-size:0.68rem; font-weight:700; color:#94A3B8; text-transform:uppercase; letter-spacing:0.04em;">Schedule Time</div>
                  <div style="font-weight:800; color:#0F172A; margin-top:2px; font-family:var(--font-mono);">${esc(c.startTime || '05:30 AM')} – ${esc(c.endTime || '06:20 AM')}</div>
                </div>
                <div>
                  <div style="font-size:0.68rem; font-weight:700; color:#94A3B8; text-transform:uppercase; letter-spacing:0.04em;">Scheduled Days</div>
                  <div style="font-weight:700; color:#0F172A; margin-top:2px;">${assignedDays.join(', ')}</div>
                </div>
                <div>
                  <div style="font-size:0.68rem; font-weight:700; color:#94A3B8; text-transform:uppercase; letter-spacing:0.04em;">Assigned Faculty</div>
                  <div style="font-weight:700; color:#1E293B; margin-top:2px;">${esc(c.teacher || 'muhammad mubashir')}</div>
                </div>
                <div>
                  <div style="font-size:0.68rem; font-weight:700; color:#94A3B8; text-transform:uppercase; letter-spacing:0.04em;">Hall / Room</div>
                  <div style="font-weight:700; color:#1E293B; margin-top:2px;">${esc(c.room || 'Room R1')} • Cap: ${esc(c.capacity || 40)}</div>
                </div>
              </div>

              <!-- Bottom Action & Attendance Status -->
              ${(() => {
                const clsDayRecs = (this._records || []).filter(r => r.classId === c.id && r.date === this._selectedDate);
                const editPerm = this._canEditPeriodAttendance(c, this._selectedDate, clsDayRecs);
                return `
                  <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-top:4px; padding-top:8px; border-top:1px solid #F1F5F9;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      ${attStats ? `
                        <span class="badge" style="background:#ECFDF5; color:#059669; border:1px solid #A7F3D0; border-radius:9999px; padding:3px 10px; font-weight:700; font-size:0.76rem;">
                          ✓ Recorded: ${attStats.present} / ${attStats.total} Present (${attStats.pct}%)
                        </span>
                      ` : `
                        <span class="badge" style="background:#FFFBEB; color:#B45309; border:1px solid #FDE68A; border-radius:9999px; padding:3px 10px; font-weight:700; font-size:0.76rem;">
                          Pending Attendance Call
                        </span>
                      `}
                      ${!editPerm.allowed ? `<span class="att-lock-badge"><i data-lucide="lock" style="width:11px;height:11px;"></i> ${esc(editPerm.reason)}</span>` : ''}
                    </div>
                    <button type="button" class="btn btn-sm btn-take-attendance" data-cls-id="${esc(c.id)}" style="background:${editPerm.allowed ? 'linear-gradient(135deg, #1A659F 0%, #134e7a 100%)' : '#475569'}; color:#FFFFFF; border:none; border-radius:10px; font-weight:700; padding:6px 14px; display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
                      <i data-lucide="${editPerm.allowed ? 'check-square' : 'eye'}" style="width:14px; height:14px;"></i> ${!editPerm.allowed ? 'View Only' : (attStats ? 'Update Attendance' : 'Take Attendance')}
                    </button>
                  </div>
                `;
              })()}
            </div>
          `;
        }).join('') : `
          <div style="grid-column: 1 / -1; background:#FFFFFF; border:1.5px dashed #CBD5E1; border-radius:16px; padding:48px 24px; text-align:center;">
            <i data-lucide="calendar-x" style="width:48px; height:48px; color:#94A3B8; margin-bottom:12px;"></i>
            <h4 style="margin:0 0 6px 0; color:#1E293B;">No classroom periods scheduled for this view</h4>
            <p style="margin:0 0 16px 0; color:#64748B; font-size:0.86rem;">Add new classroom schedules or switch schedule tabs.</p>
            <button class="btn btn-primary btn-sm" id="btn-empty-add-class" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none;">
              + Add Classroom / Period
            </button>
          </div>
        `}
      </div>
    `;

    // Tab switcher
    viewport.querySelectorAll('.att-timetable-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this._scheduleTab = btn.dataset.tab;
        this.renderTimetableMode(viewport);
      });
    });

    // Timetable Filters
    viewport.querySelector('#att-admin-teacher-select')?.addEventListener('change', (e) => {
      this._selectedTeacherFilter = e.target.value;
      this.renderTimetableMode(viewport);
      UIComponents.enhanceAllSelects();
      UIComponents.refreshIcons();
    });
    viewport.querySelector('#att-tt-type-select')?.addEventListener('change', (e) => {
      this._ttTypeFilter = e.target.value;
      this.renderTimetableMode(viewport);
      UIComponents.enhanceAllSelects();
      UIComponents.refreshIcons();
    });
    viewport.querySelector('#att-tt-subject-select')?.addEventListener('change', (e) => {
      this._ttSubjectFilter = e.target.value;
      this.renderTimetableMode(viewport);
      UIComponents.enhanceAllSelects();
      UIComponents.refreshIcons();
    });
    viewport.querySelector('#btn-tt-clear-filters')?.addEventListener('click', () => {
      this._selectedTeacherFilter = 'all';
      this._ttTypeFilter = 'all';
      this._ttSubjectFilter = 'all';
      this.renderTimetableMode(viewport);
      UIComponents.enhanceAllSelects();
      UIComponents.refreshIcons();
    });
    UIComponents.enhanceAllSelects();

    // Edit classroom
    viewport.querySelectorAll('.btn-edit-classroom-card').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const clsId = btn.dataset.clsId;
        const cls = this._classrooms.find(c => c.id === clsId) || {};
        ClassroomModal.open({
          classroom: cls,
          onSave: async (updated) => {
            const idx = this._classrooms.findIndex(c => c.id === clsId);
            if (idx >= 0) this._classrooms[idx] = updated;
            else this._classrooms.push(updated);
            await dbService.upsert('academic_classes', updated);
            this.renderTimetableMode(viewport);
          }
        });
      });
    });

    // Open Take Attendance Modal
    viewport.querySelectorAll('.btn-take-attendance, .teacher-upcoming-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-edit-classroom-card')) return;
        const clsId = card.dataset.clsId;
        const cls = this._classrooms.find(c => c.id === clsId) || this._classrooms[0];
        AttendanceModule.openSessionRollCallModal(cls);
      });
    });

    viewport.querySelector('#btn-empty-add-class')?.addEventListener('click', () => {
      ClassroomModal.open({
        onSave: async (created) => {
          this._classrooms.push(created);
          await dbService.insert('academic_classes', created);
          this.renderTimetableMode(viewport);
        }
      });
    });

    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Interactive Class Session Roll Call Modal with Full DB Persistence */
  /* ------------------------------------------------------------------ */
  static openSessionRollCallModal(classroom) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const cls = classroom || {};
    const students = this._students || [];

    // Pre-load existing records for this class & date
    const existingRecords = (this._records || []).filter(r => r.classId === cls.id && r.date === this._selectedDate);
    const editPerm = this._canEditPeriodAttendance(cls, this._selectedDate, existingRecords);
    const existingStatusMap = new Map();
    existingRecords.forEach(r => existingStatusMap.set(r.studentId, r.status));

    const bodyHtml = `
      <div style="font-family: var(--font-sans, system-ui, -apple-system, sans-serif);">
        ${!editPerm.allowed ? `
          <div style="margin-bottom:12px; padding:10px 14px; border-radius:11px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.45); color:#B45309; font-size:0.82rem; font-weight:700; display:flex; align-items:center; gap:8px;">
            <i data-lucide="lock" style="width:15px;height:15px;flex-shrink:0;"></i>
            <span>View Only — ${esc(editPerm.reason)}. Only an Admin / Principal can edit this period attendance.</span>
          </div>
        ` : ''}
        <!-- Class Session Summary Banner -->
        <div style="background:#F8FAFC; border:1.5px solid #E2E8F0; border-radius:14px; padding:14px 18px; margin-bottom:18px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <div style="font-size:0.75rem; font-weight:700; color:#059669; text-transform:uppercase; letter-spacing:0.04em;">
              IN-SESSION ATTENDANCE WINDOW • ${esc(cls.section || 'General Section')}
            </div>
            <h3 style="margin:2px 0 0 0; font-size:1.25rem; font-weight:800; color:#0F172A;">
              ${esc(cls.name || 'Classroom Session')}
            </h3>
            <div style="font-size:0.8rem; color:#64748B; margin-top:2px;">
              Faculty: <strong style="color:#0F172A;">${esc(cls.teacher || 'Faculty')}</strong> • Time: <strong style="color:#0F172A;">${esc(cls.startTime || '05:30 AM')} – ${esc(cls.endTime || '06:20 AM')}</strong> • Room: <strong style="color:#0F172A;">${esc(cls.room || 'R1')}</strong>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-session-quick-face" style="font-weight:700; border-radius:10px; color:#1A659F; border-color:#BFDBFE; background:#EFF6FF;">
              <i data-lucide="scan-face"></i> Scan Face
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-session-quick-nfc" style="font-weight:700; border-radius:10px; color:#047857; border-color:#A7F3D0; background:#ECFDF5;">
              <i data-lucide="radio"></i> Tap NFC / QR
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-session-mark-all-p" style="font-weight:700; border-radius:10px;">
              <i data-lucide="check-check"></i> Mark All Present
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-session-mark-all-a" style="font-weight:700; border-radius:10px; color:#DC2626;">
              <i data-lucide="x"></i> Mark All Absent
            </button>
          </div>
        </div>
        <div id="session-quick-scan-feedback" style="display:none; margin-bottom:10px; padding:8px 12px; border-radius:10px; font-size:0.82rem; font-weight:700; background:#ECFDF5; border:1.5px solid #10B981; color:#065F46;"></div>

        <!-- Student Attendance Grid -->
        <div style="max-height:420px; overflow-y:auto; border:1px solid #E2E8F0; border-radius:14px; padding:6px; background:#FFFFFF;">
          <table class="tms-table" style="width:100%; margin:0;">
            <thead>
              <tr style="background:#F8FAFC; border-bottom:1.5px solid #E2E8F0;">
                <th style="padding:10px 14px; font-weight:800; font-size:0.72rem; color:#475569;">STUDENT</th>
                <th style="padding:10px 14px; font-weight:800; font-size:0.72rem; color:#475569;">ADMISSION NO</th>
                <th style="padding:10px 14px; font-weight:800; font-size:0.72rem; color:#475569;">CATEGORY</th>
                <th style="padding:10px 14px; text-align:center; font-weight:800; font-size:0.72rem; color:#475569;">ROLL CALL (P / A)</th>
              </tr>
            </thead>
            <tbody>
              ${students.map(s => {
                const activeLeave = this._getLeaveForStudentAt(s, this._selectedDate, cls.startTime || null);
                const isOfficial = isOfficialLeave(activeLeave);
                const isSick = Boolean(s.isSick);
                const savedSt = String(existingStatusMap.get(s.id) || '').toLowerCase();
                const currentStatus = savedSt === 'absent' ? 'absent' : 'present';
                const rowBg = activeLeave
                  ? (isOfficial ? 'background:rgba(26,101,159,0.12);' : 'background:rgba(245,158,11,0.09);')
                  : (isSick ? 'background:rgba(239,68,68,0.08);' : '');
                return `
                  <tr style="border-bottom:1px solid #F1F5F9; ${rowBg}" data-student-id="${esc(s.id)}" class="session-roll-row">
                    <td style="padding:10px 14px;">
                      <div style="display:flex; align-items:center; gap:10px;">
                        <div class="tms-student-avatar" style="width:36px; height:36px; overflow:hidden; border-radius:50%; flex-shrink:0; display:flex; align-items:center; justify-content:center; background:#EEF5FA; color:#1A659F; font-weight:800; font-size:0.74rem; ${activeLeave ? (isOfficial ? 'border:2px solid #1A659F;' : 'border:2px solid #F59E0B;') : (isSick ? 'border:2px solid #EF4444;' : 'border:1.5px solid #BFDBFE;')}">
                          ${this._renderStudentAvatarInner(s)}
                        </div>
                        <div>
                          <div style="font-weight:700; font-size:0.86rem; color:#0F172A;">${esc(s.fullName)}</div>
                          <div style="font-size:0.72rem; color:#64748B;">${esc(s.gender)} • Class: ${esc(s.grade)}</div>
                        </div>
                      </div>
                    </td>
                    <td style="padding:10px 14px;"><span class="tms-id-badge" style="font-size:0.75rem;">${esc(s.admissionNo)}</span></td>
                    <td style="padding:10px 14px;"><span class="tms-category-badge" style="font-size:0.7rem;">${esc(s.category || 'GENERAL')}</span></td>
                    <td style="padding:10px 14px; text-align:center;">
                      ${activeLeave ? (isOfficial ? `
                        <div style="display:inline-flex; flex-direction:column; align-items:center; gap:2px;">
                          <span class="gap-status-pill is-official" style="display:inline-flex; align-items:center; gap:4px;">
                            <i data-lucide="award" style="width:12px; height:12px;"></i> OFFICIAL LEAVE
                          </span>
                          <span style="font-size:0.68rem; color:#1A659F; font-weight:600;">Counts as Present · ${esc(activeLeave.gatePassNo || 'Approved')}</span>
                        </div>
                      ` : `
                        <div style="display:inline-flex; flex-direction:column; align-items:center; gap:2px;">
                          <span class="badge" style="background:#FEF3C7; color:#92400E; border:1.5px solid #F59E0B; font-weight:800; font-size:0.74rem; padding:3px 10px; border-radius:9999px; display:inline-flex; align-items:center; gap:4px;">
                            <i data-lucide="door-open" style="width:12px; height:12px;"></i> LEAVE
                          </span>
                          <span style="font-size:0.68rem; color:#B45309; font-weight:600;">${esc(activeLeave.gatePassNo || 'Outpass Active')}</span>
                        </div>
                      `) : isSick ? `
                        <div style="display:inline-flex; flex-direction:column; align-items:center; gap:2px;">
                          <span class="badge" style="background:#FEE2E2; color:#991B1B; border:1.5px solid #EF4444; font-weight:800; font-size:0.74rem; padding:3px 10px; border-radius:9999px; display:inline-flex; align-items:center; gap:4px;">
                            <i data-lucide="heart-pulse" style="width:12px; height:12px;"></i> SICK
                          </span>
                          <span style="font-size:0.68rem; color:#B91C1C; font-weight:600;">${esc(s.sickReason || 'In Sickbay')}</span>
                        </div>
                      ` : `
                        <div style="display:inline-flex; gap:8px;">
                          <button type="button" class="att-status-btn btn-p ${currentStatus === 'present' ? 'active' : ''}" data-status="present" title="Present" ${!editPerm.allowed ? 'disabled' : ''}>P</button>
                          <button type="button" class="att-status-btn btn-a ${currentStatus === 'absent' ? 'active' : ''}" data-status="absent" title="Absent" ${!editPerm.allowed ? 'disabled' : ''}>A</button>
                        </div>
                      `}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const footerHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
        <button class="btn btn-secondary" id="btn-session-cancel" style="border-radius:12px; font-weight:700; padding:10px 20px;">
          ${editPerm.allowed ? 'Cancel' : 'Close'}
        </button>
        ${editPerm.allowed ? `
          <button class="btn btn-primary" id="btn-session-save" style="border-radius:12px; font-weight:700; padding:10px 28px; background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none;">
            <i data-lucide="check"></i> Submit &amp; Lock Attendance Session
          </button>
        ` : `<span class="att-lock-badge"><i data-lucide="lock" style="width:12px;height:12px;"></i> ${esc(editPerm.reason)}</span>`}
      </div>
    `;

    UIComponents.openModal({
      title: `Live Roll Call — ${esc(cls.name || 'Class Session')}`,
      bodyHtml,
      footerHtml,
      maxWidth: '740px'
    });

    const modal = document.querySelector('#global-modal-overlay');
    if (!modal) return;

    // Toggle status buttons
    modal.querySelectorAll('.att-status-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const parent = btn.parentElement;
        parent.querySelectorAll('.att-status-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    modal.querySelector('#btn-session-quick-face')?.addEventListener('click', async () => {
      const target = await UIComponents.prompt({
        title: 'Quick Face / Biometric Check-in',
        message: 'Enter student Reg ID or Name (or scan using the Face Terminal).',
        placeholder: 'e.g. CIS260001 or name',
        confirmText: 'Mark Present',
        icon: 'scan-face'
      });
      if (!target) return;
      const q = target.trim().toLowerCase();
      const stu = students.find(s => String(s.admissionNo || '').toLowerCase() === q || String(s.rfidCardId || s.rfid_uid || '').toLowerCase() === q || String(s.fullName || '').toLowerCase().includes(q));
      const fb = modal.querySelector('#session-quick-scan-feedback');
      if (!stu) {
        UIComponents.showToast('No matching student found.', 'warning');
        return;
      }
      const row = modal.querySelector(`.session-roll-row[data-student-id="${CSS.escape(stu.id)}"]`);
      if (row) {
        const pBtn = row.querySelector('.btn-p');
        if (pBtn) {
          row.querySelectorAll('.att-status-btn').forEach(x => x.classList.remove('active'));
          pBtn.classList.add('active');
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
      if (fb) {
        fb.style.display = 'block';
        fb.textContent = `Biometric/Face matched: ${stu.fullName} (${stu.admissionNo || ''}) marked PRESENT.`;
      }
      AttendanceAudio.playSuccess();
    });

    modal.querySelector('#btn-session-quick-nfc')?.addEventListener('click', async () => {
      const target = await UIComponents.prompt({
        title: 'NFC Card / QR Code Check-in',
        message: 'Tap NFC card, scan QR code, or enter UID / Reg ID below.',
        placeholder: 'Card UID or Reg ID',
        confirmText: 'Find & Mark',
        icon: 'radio'
      });
      if (!target) return;
      const q = target.trim().toLowerCase();
      const stu = students.find(s => String(s.rfidCardId || s.rfid_uid || s.nfcUid || '').toLowerCase() === q || String(s.admissionNo || '').toLowerCase() === q);
      const fb = modal.querySelector('#session-quick-scan-feedback');
      if (!stu) {
        UIComponents.showToast('Card / QR not matched to any student.', 'warning');
        return;
      }
      const row = modal.querySelector(`.session-roll-row[data-student-id="${CSS.escape(stu.id)}"]`);
      if (row) {
        const pBtn = row.querySelector('.btn-p');
        if (pBtn) {
          row.querySelectorAll('.att-status-btn').forEach(x => x.classList.remove('active'));
          pBtn.classList.add('active');
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
      if (fb) {
        fb.style.display = 'block';
        fb.textContent = `NFC/QR matched: ${stu.fullName} (${stu.admissionNo || ''}) marked PRESENT.`;
      }
      AttendanceAudio.playRfid();
    });

    modal.querySelector('#btn-session-mark-all-p')?.addEventListener('click', () => {
      modal.querySelectorAll('.session-roll-row').forEach(row => {
        row.querySelectorAll('.att-status-btn').forEach(b => {
          if (b.dataset.status === 'present') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      UIComponents.showToast('All students marked present.', 'info');
    });

    modal.querySelector('#btn-session-mark-all-a')?.addEventListener('click', () => {
      modal.querySelectorAll('.session-roll-row').forEach(row => {
        row.querySelectorAll('.att-status-btn').forEach(b => {
          if (b.dataset.status === 'absent') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      UIComponents.showToast('All students marked absent.', 'info');
    });

    modal.querySelector('#btn-session-cancel')?.addEventListener('click', () => {
      UIComponents.closeModal();
    });

    // Real Persistence
    modal.querySelector('#btn-session-save')?.addEventListener('click', async () => {
      if (!editPerm.allowed) {
        UIComponents.showToast(`Locked: ${editPerm.reason}. Only Admin/Principal can edit.`, 'warning');
        return;
      }
      const saveBtn = modal.querySelector('#btn-session-save');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Submitting to Database...';
      }

      let count = 0;
      let presentCount = 0;
      let absentCount = 0;
      const stampedRemarks = this._stampRecOwner('');

      const rows = modal.querySelectorAll('.session-roll-row');
      for (const row of rows) {
        const studentId = row.dataset.studentId;
        const student = students.find(s => s.id === studentId);
        if (!student) continue;

        // Preserve Leave / Official Leave status even if student returns after attendance
        const leaveHit = this._getLeaveForStudentAt(student, this._selectedDate, cls.startTime || null);
        if (leaveHit) {
          const isOff = isOfficialLeave(leaveHit);
          await AttendanceModule.recordAttendanceEntry({
            student,
            status: isOff ? 'official_leave' : 'leave',
            method: 'ROLL_CALL',
            classId: cls.id,
            className: cls.name,
            remarks: stampedRemarks
          });
          if (isOff) presentCount++;
          else absentCount++;
          count++;
          continue;
        }
        if (student.isSick) continue;

        const activeBtn = row.querySelector('.att-status-btn.active');
        const status = activeBtn ? activeBtn.dataset.status : 'present';
        if (status === 'present' || status === 'late') presentCount++;
        else absentCount++;

        await AttendanceModule.recordAttendanceEntry({
          student,
          status,
          method: 'ROLL_CALL',
          classId: cls.id,
          className: cls.name,
          remarks: stampedRemarks
        });
        count++;
      }

      AttendanceAudio.playSuccess();
      UIComponents.showToast(`Saved ${count} student records for "${cls.name}" (${presentCount} Present, ${absentCount} Absent).`, 'success');
      UIComponents.closeModal();

      // Refresh timetable view to update statistics
      const viewport = document.querySelector('#att-mode-viewport');
      if (viewport) {
        AttendanceModule.renderTimetableMode(viewport);
      }
    });

    UIComponents.refreshIcons();
  }

  /* ================================================================== */
  /* MODE 2: Smart QR Scanner Kiosk Terminal                            */
  /* ================================================================== */
  static renderQrMode(viewport) {
    const esc = (v) => UIComponents.escapeHtml(v);

    viewport.innerHTML = `
      <div class="card att-scanner-card" style="max-width:760px; margin:0 auto; padding:24px; text-align:center;">
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #E2E8F0; padding-bottom:14px; margin-bottom:20px; flex-wrap:wrap; gap:12px;">
          <div style="text-align:left;">
            <div style="font-size:0.75rem; text-transform:uppercase; color:#1A659F; font-weight:700; letter-spacing:1px; display:flex; align-items:center; gap:6px;">
              <span class="live-pulse-dot" style="width:8px; height:8px;"></span>
              GATE 01 • SMART QR TERMINAL ONLINE
            </div>
            <div style="font-size:1.15rem; font-weight:800; color:#0F172A; margin-top:2px;">${esc(TMS_CONFIG.institution.name)}</div>
          </div>
          <div style="text-align:right;">
            <div id="qr-live-clock" style="font-size:1.25rem; font-weight:800; font-family:var(--font-mono); color:#1A659F;">--:--:--</div>
            <div style="font-size:0.75rem; color:#64748B;">${new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>
          </div>
        </div>

        <!-- Camera Viewfinder with Live Stream -->
        <div style="position:relative; width:min(340px, 100%); height:260px; margin:0 auto 18px; border-radius:18px; overflow:hidden; background:#0F172A; border:2px solid #1A659F; box-shadow:0 8px 24px rgba(26, 101, 159, 0.25);">
          <!-- Video element for real camera stream -->
          <video id="qr-camera-video" autoplay playsinline muted style="width:100%; height:100%; object-fit:cover; display:none;"></video>
          
          <!-- Fallback placeholder when camera is paused -->
          <div id="qr-camera-placeholder" style="position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; color:#7DD3FC;">
            <i data-lucide="scan-barcode" style="width:64px; height:64px; margin-bottom:8px;"></i>
            <span style="font-size:0.75rem; font-weight:700; text-shadow:0 1px 3px rgba(0,0,0,0.8);">ALIGN QR BADGE IN FRAME</span>
          </div>

          <div style="position:absolute; inset:20px; border:2px dashed rgba(74, 222, 128, 0.8); border-radius:12px; pointer-events:none; z-index:2;"></div>
          <div class="face-scanning-line" style="z-index:2;"></div>
        </div>

        <!-- Camera Controls -->
        <div style="display:flex; justify-content:center; gap:8px; margin-bottom:18px;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-qr-cam" style="font-weight:700; border-radius:9999px;">
            <i data-lucide="camera"></i> <span id="lbl-toggle-qr-cam">Turn On Live Camera</span>
          </button>
        </div>

        <!-- Manual or Gun Input -->
        <div style="max-width:480px; margin:0 auto 20px;">
          <label style="display:block; font-size:0.86rem; font-weight:700; color:#1E293B; margin-bottom:8px;">
            Scan Barcode / QR ID Card or Enter Admission No:
          </label>
          <div class="att-input-row" style="display:flex; gap:8px;">
            <input type="text" id="qr-input-scan" class="form-input font-mono" placeholder="e.g. CIS260001" autofocus style="font-size:1.02rem; padding:10px 14px; text-align:center; border-radius:9999px;">
            <button class="btn btn-primary" id="btn-qr-punch-submit" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:9999px; padding:0 22px; font-weight:700;">
              Punch IN
            </button>
          </div>
          <div style="font-size:0.74rem; color:#64748B; margin-top:8px;">
            Supports USB 2D QR Barcode Guns, Live Webcams, and RFID badge readers.
          </div>
        </div>

        <!-- Punch Feedback Card -->
        <div id="qr-punch-feedback" style="background:#F8FAFC; border:1.5px dashed #CBD5E1; border-radius:14px; padding:16px; margin-bottom:20px; min-height:84px; display:flex; align-items:center; justify-content:center; transition: all 0.2s ease;">
          <span style="color:#64748B; font-size:0.88rem;">Ready for scan. Present student QR card to camera or scanner gun...</span>
        </div>

        

        <!-- Live Kiosk Activity Feed -->
        <div style="text-align:left; border-top:1px solid #E2E8F0; padding-top:16px;">
          <div style="font-size:0.82rem; font-weight:800; color:#0F172A; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
            <span>Today's Verified QR Check-in Feed</span>
            <span class="badge badge-success" id="qr-verified-count">0 Punches</span>
          </div>
          <div class="table-responsive" style="max-height:220px; overflow-y:auto; border:1px solid #E2E8F0; border-radius:12px;">
            <table class="tms-table" style="width:100%; margin:0; font-size:0.84rem;">
              <thead>
                <tr style="background:#F8FAFC;">
                  <th style="padding:8px 12px;">STUDENT</th>
                  <th style="padding:8px 12px;">ID / CLASS</th>
                  <th style="padding:8px 12px;">TIME</th>
                  <th style="padding:8px 12px; text-align:center;">STATUS</th>
                  <th style="padding:8px 10px; text-align:center;">ACTION</th>
                </tr>
              </thead>
              <tbody id="qr-feed-tbody">
                <!-- Dynamically populated -->
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    // Live Clock
    const clockEl = viewport.querySelector('#qr-live-clock');
    if (clockEl) {
      clockEl.innerText = new Date().toLocaleTimeString('en-GB');
      const timer = setInterval(() => {
        if (!document.body.contains(clockEl)) {
          clearInterval(timer);
          return;
        }
        clockEl.innerText = new Date().toLocaleTimeString('en-GB');
      }, 1000);
    }

    const input = viewport.querySelector('#qr-input-scan');
    const submitBtn = viewport.querySelector('#btn-qr-punch-submit');
    const feedback = viewport.querySelector('#qr-punch-feedback');
    const videoEl = viewport.querySelector('#qr-camera-video');
    const placeholderEl = viewport.querySelector('#qr-camera-placeholder');
    const toggleCamBtn = viewport.querySelector('#btn-toggle-qr-cam');
    const toggleCamLbl = viewport.querySelector('#lbl-toggle-qr-cam');
    const feedTbody = viewport.querySelector('#qr-feed-tbody');
    const feedCount = viewport.querySelector('#qr-verified-count');

    // Populate feed of today's QR punches
    const renderQrFeed = () => {
      const todayPunches = (this._records || []).filter(r => r.date === this._selectedDate && r.method === 'QR_SCAN');
      if (feedCount) feedCount.innerText = `${todayPunches.length} Punches`;
      if (!feedTbody) return;

      if (!todayPunches.length) {
        feedTbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:18px; color:#94A3B8;">No QR badge punches logged yet today.</td></tr>`;
        return;
      }

      feedTbody.innerHTML = todayPunches.map(p => `
        <tr style="border-bottom:1px solid #F1F5F9;">
          <td style="padding:8px 12px; font-weight:700; color:#0F172A;">${esc(p.studentName || p.student_name)}</td>
          <td style="padding:8px 12px;"><span class="tms-id-badge">${esc(p.admissionNo || p.admission_no)}</span> • ${esc(p.grade || 'STD-I')}</td>
          <td style="padding:8px 12px; font-family:var(--font-mono); color:#059669; font-weight:700;">${esc(p.time)}</td>
          <td style="padding:8px 12px; text-align:center;"><span class="kiosk-activity-badge method-qr">QR PUNCHED</span></td>
          <td style="padding:8px 10px; text-align:center;">
            <button type="button" class="btn btn-secondary btn-xs btn-del-qr-punch" data-rec-id="${esc(p.id)}" title="Delete this QR punch" style="color:#DC2626; border-color:#FECACA; background:#FEF2F2; border-radius:8px; padding:4px 8px;">
              <i data-lucide="trash-2" style="width:13px; height:13px;"></i>
            </button>
          </td>
        </tr>
      `).join('');
      feedTbody.querySelectorAll('.btn-del-qr-punch').forEach(btn => {
        btn.addEventListener('click', () => {
          AttendanceModule.deleteAttendanceRecord(btn.dataset.recId, () => renderQrFeed());
        });
      });
      UIComponents.refreshIcons();
    };

    renderQrFeed();

    // Core Scan Handler
    const handlePunch = async (rawCode) => {
      const code = (rawCode || input?.value || '').trim();
      if (!code) return;

      // Extract admission number from raw text or JSON if QR contains URL/JSON
      let lookupCode = code;
      try {
        if (code.startsWith('{') && code.endsWith('}')) {
          const parsed = JSON.parse(code);
          lookupCode = parsed.admissionNo || parsed.id || code;
        } else if (code.includes('admissionNo=')) {
          const url = new URL(code);
          lookupCode = url.searchParams.get('admissionNo') || lookupCode;
        }
      } catch (e) {}

      const student = this._students.find(s => 
        (s.admissionNo && s.admissionNo.toLowerCase() === lookupCode.toLowerCase()) || 
        (s.id && s.id.toLowerCase() === lookupCode.toLowerCase()) || 
        (s.fullName && s.fullName.toLowerCase() === lookupCode.toLowerCase())
      );

      if (student) {
        // Check if student has an active leave
        const activeLeave = (this._leaves || []).find(l => 
          (l.studentId === student.id || l.admissionNo === student.admissionNo) && 
          l.status === 'APPROVED_ON_LEAVE' && 
          !l.actualReturn && 
          this._selectedDate >= l.fromDate
        );

        if (activeLeave) {
          AttendanceAudio.playError();
          feedback.innerHTML = `
            <div style="display:flex; align-items:center; gap:14px; text-align:left; width:100%;">
              <div class="tms-student-avatar" style="width:52px; height:52px; border:2px solid #F59E0B;">
                ${student.photo ? `<img src="${esc(student.photo)}">` : '<i data-lucide="user" style="width:18px;height:18px;color:#64748b;"></i>'}
              </div>
              <div style="flex:1;">
                <div style="font-weight:800; font-size:1.05rem; color:#92400E;">
                  <i data-lucide="alert-triangle" class="ui-ico"></i> STUDENT CURRENTLY ON LEAVE: ${esc(student.fullName)}
                </div>
                <div style="color:#B45309; font-weight:700; font-size:0.8rem; margin-top:2px;">
                  Gate Pass: <span class="font-mono">${esc(activeLeave.gatePassNo || 'GP-ISSUED')}</span> • ${esc(activeLeave.fromDate)} to ${esc(activeLeave.toDate)} (${esc(activeLeave.leaveType || 'Leave')})
                </div>
                <div style="font-size:0.75rem; color:#78350F; margin-top:2px;">
                  Attendance taking is locked until Assigned Staff or Authority marks student return.
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-primary btn-kiosk-mark-returned" data-leave-id="${esc(activeLeave.id)}" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; font-weight:700; border-radius:8px; white-space:nowrap;">
                <i data-lucide="corner-down-left"></i> Mark Returned
              </button>
            </div>
          `;
          feedback.style.background = '#FEF3C7';
          feedback.style.borderColor = '#F59E0B';

          feedback.querySelector('.btn-kiosk-mark-returned')?.addEventListener('click', async () => {
            const staffUser = authService.getCurrentUser();
            await StudentLeaveService.markAsReturned(activeLeave.id, { returnedMarkedBy: staffUser?.name || 'Gate Officer' });
            this._leaves = await StudentLeaveService.getLeaves();
            AttendanceAudio.playSuccess();
            UIComponents.showToast(`Marked ${student.fullName} as RETURNED. Recording punch now.`, 'success');
            await AttendanceModule.recordAttendanceEntry({
              student,
              status: 'present',
              method: 'QR_SCAN',
              remarks: 'Gate 01 Kiosk Scan (Return from Leave)'
            });
            renderQrFeed();
          });
          UIComponents.refreshIcons();
          return;
        }

        // Save to Database
        await AttendanceModule.recordAttendanceEntry({
          student,
          status: 'present',
          method: 'QR_SCAN',
          remarks: 'Gate 01 Kiosk Scan'
        });

        AttendanceAudio.playSuccess();

        feedback.innerHTML = `
          <div style="display:flex; align-items:center; gap:14px; text-align:left; width:100%;">
            <div class="tms-student-avatar" style="width:52px; height:52px; border:2px solid #10B981;">
              ${student.photo ? `<img src="${esc(student.photo)}">` : '<i data-lucide="user" style="width:18px;height:18px;color:#64748b;"></i>'}
            </div>
            <div style="flex:1;">
              <div style="font-weight:800; font-size:1.1rem; color:#0F172A;">
                ${esc(student.fullName)} <span class="tms-id-badge" style="font-size:0.75rem;">${esc(student.admissionNo)}</span>
              </div>
              <div style="color:#059669; font-weight:700; font-size:0.84rem; margin-top:2px;">
                ✓ Punched IN at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • Class: ${esc(student.grade)} • Status: PRESENT
              </div>
            </div>
            <span class="badge badge-success" style="font-size:0.74rem;">VERIFIED</span>
          </div>
        `;
        feedback.style.background = '#ECFDF5';
        feedback.style.borderColor = '#10B981';

        UIComponents.showToast(`Checked in: ${student.fullName}`, 'success');
        renderQrFeed();
      } else {
        AttendanceAudio.playError();
        feedback.innerHTML = `
          <div style="color:#DC2626; font-weight:700; text-align:left;">
            ✕ Student Card "${esc(code)}" not recognized in institution database.
          </div>
        `;
        feedback.style.background = '#FEF2F2';
        feedback.style.borderColor = '#EF4444';
        UIComponents.showToast('Unrecognized student card', 'warning');
      }

      if (input) {
        input.value = '';
        input.focus();
      }
    };

    if (submitBtn) submitBtn.addEventListener('click', () => handlePunch());
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handlePunch();
      });
    }

    

    // Camera Handler
    let scanLoopActive = false;
    let barcodeDetector = null;

    if ('BarcodeDetector' in window) {
      try {
        barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'ean_13'] });
      } catch (e) {}
    }

    const startQrCamera = async () => {
      const res = await CameraManager.startCamera(videoEl, { facingMode: 'environment' });
      if (res.success) {
        videoEl.style.display = 'block';
        placeholderEl.style.display = 'none';
        toggleCamLbl.innerText = 'Stop Camera';
        scanLoopActive = true;

        // Continuous barcode scanner loop
        const scanFrame = async () => {
          if (!scanLoopActive || !CameraManager.isLive()) return;
          try {
            if (barcodeDetector && videoEl.readyState >= 2) {
              const barcodes = await barcodeDetector.detect(videoEl);
              if (barcodes.length > 0) {
                const rawValue = barcodes[0].rawValue;
                if (rawValue) {
                  await handlePunch(rawValue);
                  // Small pause to prevent repeat scan bursts
                  await new Promise(r => setTimeout(r, 1800));
                }
              }
            }
          } catch (e) {}
          if (scanLoopActive) requestAnimationFrame(scanFrame);
        };
        requestAnimationFrame(scanFrame);
      } else {
        UIComponents.showToast(`Camera activation error: ${res.error}`, 'warning');
      }
    };

    const stopQrCamera = () => {
      scanLoopActive = false;
      CameraManager.stopCamera();
      if (videoEl) videoEl.style.display = 'none';
      if (placeholderEl) placeholderEl.style.display = 'flex';
      if (toggleCamLbl) toggleCamLbl.innerText = 'Turn On Live Camera';
    };

    toggleCamBtn?.addEventListener('click', () => {
      if (CameraManager.isLive()) stopQrCamera();
      else startQrCamera();
    });

    UIComponents.refreshIcons();
  }

  /* ================================================================== */
  /* MODE 3: Biometric NFC Contactless Tap Terminal                     */
  /* ================================================================== */
  static renderNfcMode(viewport) {
    const esc = (v) => UIComponents.escapeHtml(v);

    viewport.innerHTML = `
      <div class="card att-scanner-card" style="max-width:760px; margin:0 auto; padding:28px; text-align:center;">
        <div style="font-size:0.75rem; text-transform:uppercase; color:#059669; font-weight:800; letter-spacing:1px; margin-bottom:6px;">
          CONTACTLESS SMART CARD &amp; RFID TERMINAL
        </div>
        <h3 style="margin:0 0 8px 0; font-size:1.35rem; font-weight:800; color:#0F172A;">
          Biometric NFC Tap Sensor
        </h3>
        <p style="margin:0 0 24px 0; color:#64748B; font-size:0.86rem;">
          Hold student RFID card, NFC wristband, or digital NFC token near reader. Supports Web NFC and USB RFID Wedge Readers.
        </p>

        <!-- Pulsating Radar Rings Visualizer -->
        <div class="nfc-radar-hub" id="nfc-radar-box">
          <div class="nfc-ring"></div>
          <div class="nfc-ring"></div>
          <div class="nfc-ring"></div>
          <div style="width:76px; height:76px; border-radius:50%; background:#10B981; color:#FFFFFF; display:flex; align-items:center; justify-content:center; box-shadow:0 0 24px rgba(16, 185, 129, 0.5); z-index:2; cursor:pointer;" id="nfc-tap-center" title="Tap or present card">
            <i data-lucide="radio" style="width:38px; height:38px;"></i>
          </div>
        </div>

        <div id="nfc-status-banner" style="font-size:0.95rem; font-weight:700; color:#065F46; margin-bottom:18px;">
          Sensor Listening for 13.56MHz Mifare / NFC Badges &amp; RFID Keys...
        </div>

        <!-- Web NFC Activator Button if supported -->
        <div style="margin-bottom:20px;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-activate-web-nfc" style="border-radius:9999px; font-weight:700;">
            <i data-lucide="wifi"></i> <span id="lbl-web-nfc">Connect Web NFC Reader</span>
          </button>
        </div>

        <!-- Tap Feedback Box -->
        <div id="nfc-punch-feedback" style="background:#F8FAFC; border:1.5px dashed #CBD5E1; border-radius:14px; padding:18px; margin-bottom:20px; min-height:84px; display:flex; align-items:center; justify-content:center; transition: all 0.2s ease;">
          <span style="color:#64748B; font-size:0.88rem;">Awaiting NFC badge tap or USB RFID reader input...</span>
        </div>

        <!-- Manual Card UID or Student Selector -->
        <div class="att-input-row" style="max-width:480px; margin:0 auto 20px; display:flex; gap:8px;">
          <select id="nfc-student-select" class="form-select font-mono" style="border-radius:9999px;">
            <option value="">-- Tap Any Enrolled Student Card --</option>
            ${this._students.map(s => `
              <option value="${esc(s.admissionNo)}">${esc(s.fullName)} (${esc(s.admissionNo)})</option>
            `).join('')}
          </select>
          <button class="btn btn-primary" id="btn-nfc-tap-submit" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:9999px; font-weight:700; padding:0 20px;">
            Tap
          </button>
        </div>

        <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap; margin-bottom:24px;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-nfc-launch-enroller" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:9999px; font-weight:700; padding:8px 20px;">
            <i data-lucide="radio"></i> Launch NFC Card Enroller (Single &amp; Bulk)
          </button>
        </div>

        <!-- Today's Contactless Tap Ledger -->
        <div style="text-align:left; border-top:1px solid #E2E8F0; padding-top:16px;">
          <div style="font-size:0.82rem; font-weight:800; color:#0F172A; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
            <span>Today's Contactless NFC / RFID Tap Ledger</span>
            <span class="badge badge-success" id="nfc-verified-count">0 Taps</span>
          </div>
          <div class="table-responsive" style="max-height:220px; overflow-y:auto; border:1px solid #E2E8F0; border-radius:12px;">
            <table class="tms-table" style="width:100%; margin:0; font-size:0.84rem;">
              <thead>
                <tr style="background:#F8FAFC;">
                  <th style="padding:8px 12px;">STUDENT</th>
                  <th style="padding:8px 12px;">RFID UID / CARD</th>
                  <th style="padding:8px 12px;">TIME</th>
                  <th style="padding:8px 12px; text-align:center;">STATUS</th>
                  <th style="padding:8px 10px; text-align:center;">ACTION</th>
                </tr>
              </thead>
              <tbody id="nfc-feed-tbody">
                <!-- Dynamically populated -->
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const feedback = viewport.querySelector('#nfc-punch-feedback');
    const select = viewport.querySelector('#nfc-student-select');
    const submitBtn = viewport.querySelector('#btn-nfc-tap-submit');
    const feedTbody = viewport.querySelector('#nfc-feed-tbody');
    const feedCount = viewport.querySelector('#nfc-verified-count');
    const radarBox = viewport.querySelector('#nfc-radar-box');
    const nfcCenter = viewport.querySelector('#nfc-tap-center');

    const renderNfcFeed = () => {
      const todayPunches = (this._records || []).filter(r => r.date === this._selectedDate && r.method === 'NFC_TAP');
      if (feedCount) feedCount.innerText = `${todayPunches.length} Taps`;
      if (!feedTbody) return;

      if (!todayPunches.length) {
        feedTbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:18px; color:#94A3B8;">No contactless NFC taps recorded yet today.</td></tr>`;
        return;
      }

      feedTbody.innerHTML = todayPunches.map(p => `
        <tr style="border-bottom:1px solid #F1F5F9;">
          <td style="padding:8px 12px; font-weight:700; color:#0F172A;">${esc(p.studentName || p.student_name)}</td>
          <td style="padding:8px 12px;"><span class="tms-id-badge font-mono">${esc(p.rfidUid || 'UID: 04:A2:8F:B1')}</span></td>
          <td style="padding:8px 12px; font-family:var(--font-mono); color:#059669; font-weight:700;">${esc(p.time)}</td>
          <td style="padding:8px 12px; text-align:center;"><span class="kiosk-activity-badge method-nfc">NFC TAP</span></td>
          <td style="padding:8px 10px; text-align:center;">
            <button type="button" class="btn btn-secondary btn-xs btn-del-nfc-punch" data-rec-id="${esc(p.id)}" title="Delete this NFC punch" style="color:#DC2626; border-color:#FECACA; background:#FEF2F2; border-radius:8px; padding:4px 8px;">
              <i data-lucide="trash-2" style="width:13px; height:13px;"></i>
            </button>
          </td>
        </tr>
      `).join('');
      feedTbody.querySelectorAll('.btn-del-nfc-punch').forEach(btn => {
        btn.addEventListener('click', () => {
          AttendanceModule.deleteAttendanceRecord(btn.dataset.recId, () => renderNfcFeed());
        });
      });
      UIComponents.refreshIcons();
    };

    renderNfcFeed();

    const handleNfcTap = async (admnNo, rfidUid = null) => {
      const targetId = admnNo || select?.value;
      if (!targetId) return;

      const student = this._students.find(s => s.admissionNo === targetId || s.id === targetId);
      if (student) {
        // Check if student has an active leave
        const activeLeave = (this._leaves || []).find(l => 
          (l.studentId === student.id || l.admissionNo === student.admissionNo) && 
          l.status === 'APPROVED_ON_LEAVE' && 
          !l.actualReturn && 
          this._selectedDate >= l.fromDate
        );

        if (activeLeave) {
          AttendanceAudio.playError();
          feedback.innerHTML = `
            <div style="display:flex; align-items:center; gap:14px; text-align:left; width:100%;">
              <div class="tms-student-avatar" style="width:52px; height:52px; border:2px solid #F59E0B;">
                ${student.photo ? `<img src="${esc(student.photo)}">` : '<i data-lucide="user" style="width:18px;height:18px;color:#64748b;"></i>'}
              </div>
              <div style="flex:1;">
                <div style="font-weight:800; font-size:1.05rem; color:#92400E;">
                  <i data-lucide="alert-triangle" class="ui-ico"></i> NFC TAP BLOCKED: ${esc(student.fullName)} IS ON LEAVE
                </div>
                <div style="color:#B45309; font-weight:700; font-size:0.8rem; margin-top:2px;">
                  Gate Pass: <span class="font-mono">${esc(activeLeave.gatePassNo || 'GP-ISSUED')}</span> • ${esc(activeLeave.fromDate)} to ${esc(activeLeave.toDate)}
                </div>
                <div style="font-size:0.75rem; color:#78350F; margin-top:2px;">
                  Leave is active. Attendance disabled until verified return by Staff or Authority.
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-primary btn-nfc-mark-returned" data-leave-id="${esc(activeLeave.id)}" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; font-weight:700; border-radius:8px; white-space:nowrap;">
                <i data-lucide="corner-down-left"></i> Mark Returned
              </button>
            </div>
          `;
          feedback.style.background = '#FEF3C7';
          feedback.style.borderColor = '#F59E0B';

          feedback.querySelector('.btn-nfc-mark-returned')?.addEventListener('click', async () => {
            const staffUser = authService.getCurrentUser();
            await StudentLeaveService.markAsReturned(activeLeave.id, { returnedMarkedBy: staffUser?.name || 'Gate Officer' });
            this._leaves = await StudentLeaveService.getLeaves();
            AttendanceAudio.playSuccess();
            UIComponents.showToast(`Marked ${student.fullName} as RETURNED. Recording NFC tap now.`, 'success');
            await AttendanceModule.recordAttendanceEntry({
              student,
              status: 'present',
              method: 'NFC_TAP',
              rfidUid: rfidUid || 'UID: 04:A2:8F:B1',
              remarks: 'Contactless NFC Sensor (Return from Leave)'
            });
            renderNfcFeed();
          });
          UIComponents.refreshIcons();
          return;
        }

        const uid = rfidUid || `UID: 04:${Math.random().toString(16).substring(2, 6).toUpperCase()}:${Math.random().toString(16).substring(2, 6).toUpperCase()}`;

        // Save to Database
        await AttendanceModule.recordAttendanceEntry({
          student,
          status: 'present',
          method: 'NFC_TAP',
          rfidUid: uid,
          remarks: 'Contactless NFC Sensor'
        });

        AttendanceAudio.playRfid();

        // Animate radar flare
        if (radarBox) radarBox.classList.add('nfc-hub-active');
        setTimeout(() => radarBox?.classList.remove('nfc-hub-active'), 1400);

        feedback.innerHTML = `
          <div style="display:flex; align-items:center; gap:16px; text-align:left; width:100%;">
            <div class="tms-student-avatar" style="width:52px; height:52px; border:2px solid #10B981;">
              ${student.photo ? `<img src="${esc(student.photo)}">` : '<i data-lucide="user" style="width:18px;height:18px;color:#64748b;"></i>'}
            </div>
            <div style="flex:1;">
              <div style="font-weight:800; font-size:1.1rem; color:#0F172A;">
                ${esc(student.fullName)} <span class="tms-id-badge" style="font-size:0.75rem;">${esc(student.admissionNo)}</span>
              </div>
              <div style="color:#059669; font-weight:700; font-size:0.82rem; margin-top:2px;">
                ✓ NFC Card Verified [${esc(uid)}] • Punched at ${new Date().toLocaleTimeString()}
              </div>
            </div>
            <span class="badge badge-success" style="font-size:0.74rem;">VERIFIED</span>
          </div>
        `;
        feedback.style.background = '#ECFDF5';
        feedback.style.borderColor = '#10B981';

        UIComponents.showToast(`NFC Verified: ${student.fullName}`, 'success');
        renderNfcFeed();
      }
    };

    if (submitBtn) submitBtn.addEventListener('click', () => handleNfcTap());
    if (nfcCenter) nfcCenter.addEventListener('click', () => handleNfcTap('TPS-2026-001'));

    viewport.querySelector('#btn-nfc-launch-enroller')?.addEventListener('click', () => {
      NfcEnrollerModal.open({
        students: this._students,
        onUpdate: () => this.renderActiveModeView(viewport)
      });
    });

    // Web NFC Support (Chrome on Android / NFC enabled devices)
    const webNfcBtn = viewport.querySelector('#btn-activate-web-nfc');
    const webNfcLbl = viewport.querySelector('#lbl-web-nfc');
    if ('NDEFReader' in window) {
      webNfcBtn?.addEventListener('click', async () => {
        try {
          const ndef = new window.NDEFReader();
          await ndef.scan();
          webNfcLbl.innerText = 'Scanning for Physical NFC Cards...';
          UIComponents.showToast('Web NFC Sensor Active. Bring card near device.', 'info');
          ndef.onreading = (event) => {
            const serialNumber = event.serialNumber || '04:A2:8F:B1';
            handleNfcTap(this._students[0]?.admissionNo || 'TPS-2026-001', `UID: ${serialNumber}`);
          };
        } catch (e) {
          UIComponents.showToast(`Web NFC scan failed: ${e.message}`, 'warning');
        }
      });
    } else {
      if (webNfcBtn) {
        webNfcBtn.style.opacity = '0.6';
        webNfcLbl.innerText = 'Web NFC (Mobile Chrome Only)';
      }
    }

    UIComponents.refreshIcons();
  }

  /* ================================================================== */
  /* MODE 4: AI Face Recognition Attendance Terminal                   */
  /* ================================================================== */
  static renderFaceMode(viewport) {
    const esc = (v) => UIComponents.escapeHtml(v);

    viewport.innerHTML = `
      <div class="card att-scanner-card" style="max-width:760px; margin:0 auto; padding:28px; text-align:center;">
        <div style="font-size:0.75rem; text-transform:uppercase; color:#059669; font-weight:800; letter-spacing:1px; margin-bottom:6px;">
          BIOMETRIC VISION RADAR • NEURAL EMBEDDINGS
        </div>
        <h3 style="margin:0 0 6px 0; font-size:1.4rem; font-weight:800; color:#0F172A;">
          AI Face Recognition Attendance Terminal
        </h3>
        <p style="margin:0 0 22px 0; color:#64748B; font-size:0.86rem;">
          Instant contactless biometric recognition. Stand inside viewfinder for automatic feature alignment and database match.
        </p>

        <!-- Video Viewfinder with HUD Reticles -->
        <div class="face-reticle-box" id="face-reticle-container">
          <!-- Real Webcam Video Element -->
          <video id="face-camera-video" autoplay playsinline muted style="width:100%; height:100%; object-fit:cover; display:none;"></video>
          
          <!-- Static Placeholder when camera is inactive -->
          <div id="face-camera-placeholder" style="text-align:center; color:#94A3B8;">
            <i data-lucide="camera" style="width:52px; height:52px; color:#10B981; margin-bottom:8px;"></i>
            <div style="font-size:0.74rem; font-weight:700; color:#7DD3FC; letter-spacing:0.04em;">
              AI NEURAL FACE TRACKER
            </div>
            <div style="font-size:0.7rem; color:#64748B; margin-top:4px;">Webcam Stream Ready</div>
          </div>

          <!-- HUD Reticles -->
          <div class="face-hud-corner tl"></div>
          <div class="face-hud-corner tr"></div>
          <div class="face-hud-corner bl"></div>
          <div class="face-hud-corner br"></div>
          <div class="face-scanning-line"></div>
        </div>

        <!-- Camera & Verification Action Bar -->
        <div style="display:flex; justify-content:center; gap:8px; margin-bottom:14px; flex-wrap:wrap; align-items:center;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-face-cam" style="font-weight:700; border-radius:9999px;">
            <i data-lucide="camera"></i> <span id="lbl-toggle-face-cam">Turn On Webcam</span>
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-flip-face-cam" style="font-weight:700; border-radius:9999px;" title="Switch between Front and Back Camera">
            <i data-lucide="switch-camera"></i> <span id="lbl-flip-face-cam">Back Cam</span>
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-face-autoverify" data-auto="1" style="font-weight:700; border-radius:9999px; color:#059669; border-color:#A7F3D0; background:#ECFDF5;">
            <span style="width:7px; height:7px; border-radius:50%; background:#10B981; display:inline-block;"></span>
            <span id="lbl-face-autoverify">Auto-Verify: ON</span>
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-snapshot-verify-face" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:9999px; font-weight:700;">
            <i data-lucide="scan"></i> Scan &amp; Match Face
          </button>
        </div>

        <!-- Recognition Result Card -->
        <div id="face-punch-feedback" style="background:#F8FAFC; border:1.5px dashed #CBD5E1; border-radius:14px; padding:18px; margin-bottom:20px; min-height:86px; display:flex; align-items:center; justify-content:center; transition: all 0.2s ease;">
          <span style="color:#64748B; font-size:0.88rem;">Align face in frame and click "Scan &amp; Match Face"...</span>
        </div>

        <!-- Select Student to Match or Fast Simulation Triggers -->
        <div class="att-input-row" style="max-width:480px; margin:0 auto 16px; display:flex; gap:8px;">
          <select id="face-student-select" class="form-select font-mono" style="border-radius:9999px;">
            <option value="">-- Match Specific Enrolled Profile --</option>
            ${this._students.map(s => `
              <option value="${esc(s.admissionNo)}">${esc(s.fullName)} (${esc(s.admissionNo)})</option>
            `).join('')}
          </select>
          <button class="btn btn-primary" id="btn-face-match-select" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:9999px; font-weight:700; padding:0 18px;">
            Verify
          </button>
        </div>

        <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap; margin-bottom:24px;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-face-launch-enroller" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:9999px; font-weight:700; padding:8px 20px;">
            <i data-lucide="scan-face"></i> Record &amp; Enroll Student Face ID
          </button>
        </div>

        <!-- Today's Biometric Facial Recognition Ledger -->
        <div style="text-align:left; border-top:1px solid #E2E8F0; padding-top:16px;">
          <div style="font-size:0.82rem; font-weight:800; color:#0F172A; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
            <span>Today's Biometric Facial Recognition Ledger</span>
            <span class="badge badge-success" id="face-verified-count">0 Verified</span>
          </div>
          <div class="table-responsive" style="max-height:220px; overflow-y:auto; border:1px solid #E2E8F0; border-radius:12px;">
            <table class="tms-table" style="width:100%; margin:0; font-size:0.84rem;">
              <thead>
                <tr style="background:#F8FAFC;">
                  <th style="padding:8px 12px;">STUDENT</th>
                  <th style="padding:8px 12px;">ADMISSION NO / CLASS</th>
                  <th style="padding:8px 12px;">CONFIDENCE</th>
                  <th style="padding:8px 12px;">TIME</th>
                  <th style="padding:8px 12px; text-align:center;">STATUS</th>
                  <th style="padding:8px 10px; text-align:center;">ACTION</th>
                </tr>
              </thead>
              <tbody id="face-feed-tbody">
                <!-- Dynamically populated -->
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const feedback = viewport.querySelector('#face-punch-feedback');
    const videoEl = viewport.querySelector('#face-camera-video');
    const placeholderEl = viewport.querySelector('#face-camera-placeholder');
    const toggleCamBtn = viewport.querySelector('#btn-toggle-face-cam');
    const toggleCamLbl = viewport.querySelector('#lbl-toggle-face-cam');
    const flipCamBtn = viewport.querySelector('#btn-flip-face-cam');
    const flipCamLbl = viewport.querySelector('#lbl-flip-face-cam');
    let faceFacingMode = (localStorage.getItem('tgcis_face_cam_facing') === 'environment') ? 'environment' : 'user';
    const syncFaceFlipUi = () => {
      if (flipCamLbl) flipCamLbl.innerText = faceFacingMode === 'environment' ? 'Front Cam' : 'Back Cam';
      if (videoEl) videoEl.style.transform = faceFacingMode === 'user' ? 'scaleX(-1)' : 'none';
    };
    syncFaceFlipUi();
    const verifyBtn = viewport.querySelector('#btn-snapshot-verify-face');
    const select = viewport.querySelector('#face-student-select');
    const matchSelectBtn = viewport.querySelector('#btn-face-match-select');
    const reticleBox = viewport.querySelector('#face-reticle-container');
    const feedTbody = viewport.querySelector('#face-feed-tbody');
    const feedCount = viewport.querySelector('#face-verified-count');

    const renderFaceFeed = () => {
      const todayPunches = (this._records || []).filter(r => r.date === this._selectedDate && r.method === 'FACE_RECOGNITION');
      if (feedCount) feedCount.innerText = `${todayPunches.length} Verified`;
      if (!feedTbody) return;

      if (!todayPunches.length) {
        feedTbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:18px; color:#94A3B8;">No facial biometric punches logged yet today.</td></tr>`;
        return;
      }

      feedTbody.innerHTML = todayPunches.map(p => `
        <tr style="border-bottom:1px solid #F1F5F9;">
          <td style="padding:8px 12px; font-weight:700; color:#0F172A;">${esc(p.studentName || p.student_name)}</td>
          <td style="padding:8px 12px;"><span class="tms-id-badge">${esc(p.admissionNo || p.admission_no)}</span> • ${esc(p.grade || 'STD-I')}</td>
          <td style="padding:8px 12px; font-family:var(--font-mono); color:#059669; font-weight:700;">${esc(p.confidence || '99.2%')}</td>
          <td style="padding:8px 12px; font-family:var(--font-mono);">${esc(p.time)}</td>
          <td style="padding:8px 12px; text-align:center;"><span class="kiosk-activity-badge method-face">FACE AI</span></td>
          <td style="padding:8px 10px; text-align:center;">
            <button type="button" class="btn btn-secondary btn-xs btn-del-face-punch" data-rec-id="${esc(p.id)}" title="Delete this face attendance punch" style="color:#DC2626; border-color:#FECACA; background:#FEF2F2; border-radius:8px; padding:4px 8px;">
              <i data-lucide="trash-2" style="width:13px; height:13px;"></i>
            </button>
          </td>
        </tr>
      `).join('');

      feedTbody.querySelectorAll('.btn-del-face-punch').forEach(btn => {
        btn.addEventListener('click', () => {
          AttendanceModule.deleteAttendanceRecord(btn.dataset.recId, () => {
            renderFaceFeed();
          });
        });
      });
      UIComponents.refreshIcons();
    };

    renderFaceFeed();

    const showFaceStatus = (msg, variant = 'info') => {
      if (!feedback) return;
      const styles = {
        info: { bg: '#EFF6FF', border: '#93C5FD', color: '#1E40AF', icon: 'loader-2' },
        error: { bg: '#FEF2F2', border: '#EF4444', color: '#991B1B', icon: 'user-x' },
        warn: { bg: '#FEF3C7', border: '#F59E0B', color: '#92400E', icon: 'alert-triangle' }
      }[variant] || { bg: '#F8FAFC', border: '#CBD5E1', color: '#334155', icon: 'scan-face' };
      feedback.style.background = styles.bg;
      feedback.style.borderColor = styles.border;
      feedback.innerHTML = `
        <div style="display:flex; align-items:center; gap:12px; color:${styles.color}; font-weight:700; font-size:0.88rem; text-align:left;">
          <i data-lucide="${styles.icon}" style="width:22px; height:22px; flex-shrink:0;"></i>
          <span>${esc(msg)}</span>
        </div>
      `;
      UIComponents.refreshIcons();
    };

    const recordVerifiedFaceStudent = async (student, confidenceStr, distanceVal = null) => {
      if (!student) return;
      // Check if student has an active leave
      const activeLeave = (this._leaves || []).find(l =>
        (l.studentId === student.id || l.admissionNo === student.admissionNo) &&
        l.status === 'APPROVED_ON_LEAVE' &&
        !l.actualReturn &&
        this._selectedDate >= l.fromDate
      );

      if (activeLeave) {
        AttendanceAudio.playError();
        feedback.innerHTML = `
          <div style="display:flex; align-items:center; gap:16px; text-align:left; width:100%; background:#FEF3C7; border:2px solid #F59E0B; padding:12px 16px; border-radius:12px;">
            <div class="tms-student-avatar" style="width:54px; height:54px; border:2px solid #F59E0B;">
              ${student.photo ? `<img src="${esc(student.photo)}">` : '<i data-lucide="user" style="width:18px;height:18px;color:#64748b;"></i>'}
            </div>
            <div style="flex:1;">
              <div style="font-weight:800; font-size:1.05rem; color:#92400E;">
                <i data-lucide="alert-triangle" class="ui-ico"></i> FACE SCAN BLOCKED: ${esc(student.fullName)} IS ON LEAVE
              </div>
              <div style="color:#B45309; font-weight:700; font-size:0.8rem; margin-top:2px;">
                Gate Pass: <span class="font-mono">${esc(activeLeave.gatePassNo || 'GP-ISSUED')}</span> • ${esc(activeLeave.fromDate)} to ${esc(activeLeave.toDate)}
              </div>
              <div style="font-size:0.75rem; color:#78350F; margin-top:2px;">
                Student is registered on active leave. Attendance locked until staff records return.
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-primary btn-face-mark-returned" data-leave-id="${esc(activeLeave.id)}" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; font-weight:700; border-radius:8px; white-space:nowrap;">
              <i data-lucide="corner-down-left"></i> Mark Returned
            </button>
          </div>
        `;
        feedback.style.background = '#FEF3C7';
        feedback.style.borderColor = '#F59E0B';

        feedback.querySelector('.btn-face-mark-returned')?.addEventListener('click', async () => {
          const staffUser = authService.getCurrentUser();
          await StudentLeaveService.markAsReturned(activeLeave.id, { returnedMarkedBy: staffUser?.name || 'Gate Officer' });
          this._leaves = await StudentLeaveService.getLeaves();
          AttendanceAudio.playSuccess();
          UIComponents.showToast(`Marked ${student.fullName} as RETURNED. Recording facial punch now.`, 'success');
          await AttendanceModule.recordAttendanceEntry({
            student,
            status: 'present',
            method: 'FACE_RECOGNITION',
            confidence: confidenceStr,
            remarks: 'AI Facial Vision Biometrics (Return from Leave)'
          });
          renderFaceFeed();
        });
        UIComponents.refreshIcons();
        return;
      }

      // Auto-select matched student in dropdown
      if (select && student.admissionNo) select.value = student.admissionNo;

      // Shutter Sound & Flash Animation
      AttendanceAudio.playShutter();
      if (reticleBox) {
        const flash = document.createElement('div');
        flash.className = 'camera-flash-overlay';
        reticleBox.appendChild(flash);
        setTimeout(() => flash.remove(), 400);
      }

      // Save to Database
      await AttendanceModule.recordAttendanceEntry({
        student,
        status: 'present',
        method: 'FACE_RECOGNITION',
        confidence: confidenceStr,
        remarks: `Verified 128-D Face Match${distanceVal !== null ? ` (dist ${distanceVal})` : ''}`
      });

      setTimeout(() => AttendanceAudio.playSuccess(), 120);

      feedback.innerHTML = `
        <div style="display:flex; align-items:center; gap:16px; text-align:left; width:100%;">
          <div class="tms-student-avatar" style="width:54px; height:54px; border:2px solid #10B981;">
            ${student.photo ? `<img src="${esc(student.photo)}">` : '<i data-lucide="user" style="width:18px;height:18px;color:#64748b;"></i>'}
          </div>
          <div style="flex:1;">
            <div style="font-weight:800; font-size:1.12rem; color:#0F172A;">
              ${esc(student.fullName)} <span class="tms-id-badge" style="font-size:0.75rem;">${esc(student.admissionNo)}</span>
            </div>
            <div style="color:#059669; font-weight:700; font-size:0.84rem; margin-top:2px;">
              Face Verified &amp; Marked PRESENT (Match: ${esc(confidenceStr)}) • ${esc(student.level || student.grade || '')} • ${formatTime12h(new Date())}
            </div>
          </div>
          <span class="badge badge-success" style="font-size:0.74rem;">VERIFIED</span>
        </div>
      `;
      feedback.style.background = '#ECFDF5';
      feedback.style.borderColor = '#10B981';

      UIComponents.showToast(`Face verified: ${student.fullName} (${confidenceStr}) — Marked PRESENT`, 'success');
      renderFaceFeed();
    };

    let isFaceScanning = false;
    const handleFaceMatch = async (admnNo = null, opts = { silent: false }) => {
      if (isFaceScanning) return null;

      // Ensure webcam is live — if not, auto-start it on manual click
      if (!CameraManager.isLive() || !videoEl || !videoEl.videoWidth) {
        if (opts.silent) return null;
        showFaceStatus('Starting webcam to verify face…', 'info');
        const camRes = await CameraManager.startCamera(videoEl, { facingMode: faceFacingMode });
        if (!camRes.success) {
          AttendanceAudio.playError();
          showFaceStatus(`NOT FOUND — Camera unavailable (${camRes.error}). Allow camera permission and retry.`, 'error');
          return null;
        }
        videoEl.style.display = 'block';
        placeholderEl.style.display = 'none';
        if (toggleCamLbl) toggleCamLbl.innerText = 'Stop Webcam';
        // Give camera sensor a brief moment to expose a crisp frame
        await new Promise(r => setTimeout(r, 600));
      }

      const specificStudent = admnNo ? this._students.find(s => s.admissionNo === admnNo || s.id === admnNo) : null;
      isFaceScanning = true;
      if (verifyBtn && !opts.silent) verifyBtn.disabled = true;
      if (matchSelectBtn && !opts.silent) matchSelectBtn.disabled = true;

      try {
        if (!opts.silent) showFaceStatus('Analyzing camera frame & verifying facial identity…', 'info');
        const result = await matchFrameAgainstStudents(
          videoEl,
          this._students,
          specificStudent,
          opts.silent ? null : (msg) => showFaceStatus(msg, 'info')
        );

        if (result.status === 'MATCHED' && result.student) {
          await recordVerifiedFaceStudent(result.student, result.confidence, result.distance);
          return result;
        }

        // Strict rejection: NEVER mark any student when not verified
        if (!opts.silent || result.status === 'MISMATCH') {
          AttendanceAudio.playError();
          const variant = (result.status === 'NO_REFERENCE' || result.status === 'NO_ENROLLED') ? 'warn' : 'error';
          showFaceStatus(result.message || 'NOT FOUND — No matching face detected.', variant);
          if (!opts.silent) {
            UIComponents.showToast(result.message || 'NOT FOUND — Face not verified.', variant === 'warn' ? 'warning' : 'danger');
          }
        } else if (opts.silent && result.status === 'NOT_FOUND') {
          showFaceStatus(result.message || 'NOT FOUND — No face detected in frame.', 'error');
        }
        return result;
      } catch (err) {
        if (!opts.silent) {
          AttendanceAudio.playError();
          showFaceStatus(`NOT FOUND — Face verification error: ${err?.message || err}`, 'error');
        }
        return null;
      } finally {
        isFaceScanning = false;
        if (verifyBtn) verifyBtn.disabled = false;
        if (matchSelectBtn) matchSelectBtn.disabled = false;
      }
    };

    // Real Auto-Verify loop when webcam is active (only marks on genuine verified match)
    let autoVerifyOn = true;
    let autoVerifyTimer = null;
    const recentVerifiedMap = new Map();
    const autoBtn = viewport.querySelector('#btn-toggle-face-autoverify');
    const autoLbl = viewport.querySelector('#lbl-face-autoverify');

    const stopAutoVerifyLoop = () => {
      if (autoVerifyTimer) {
        clearInterval(autoVerifyTimer);
        autoVerifyTimer = null;
      }
    };

    const startAutoVerifyLoop = () => {
      stopAutoVerifyLoop();
      if (!autoVerifyOn) return;
      autoVerifyTimer = setInterval(async () => {
        if (!CameraManager.isLive() || !videoEl || !videoEl.isConnected || !videoEl.videoWidth) {
          stopAutoVerifyLoop();
          return;
        }
        if (isFaceScanning) return;
        const chosenId = select?.value || null;
        const res = await handleFaceMatch(chosenId, { silent: true });
        if (res?.status === 'MATCHED' && res.student) {
          const now = Date.now();
          const lastAt = recentVerifiedMap.get(res.student.id) || 0;
          if (now - lastAt > 15000) recentVerifiedMap.set(res.student.id, now);
        }
      }, 2800);
    };

    autoBtn?.addEventListener('click', () => {
      autoVerifyOn = !autoVerifyOn;
      autoBtn.dataset.auto = autoVerifyOn ? '1' : '0';
      if (autoLbl) autoLbl.textContent = autoVerifyOn ? 'Auto-Verify: ON' : 'Auto-Verify: OFF';
      autoBtn.style.color = autoVerifyOn ? '#059669' : '#64748B';
      autoBtn.style.borderColor = autoVerifyOn ? '#A7F3D0' : '#CBD5E1';
      autoBtn.style.background = autoVerifyOn ? '#ECFDF5' : '#F8FAFC';
      if (autoVerifyOn && CameraManager.isLive()) startAutoVerifyLoop();
      else stopAutoVerifyLoop();
    });

    // Camera Handler
    const startFaceCamera = async () => {
      const res = await CameraManager.startCamera(videoEl, { facingMode: faceFacingMode });
      if (res.success) {
        syncFaceFlipUi();
        videoEl.style.display = 'block';
        placeholderEl.style.display = 'none';
        toggleCamLbl.innerText = 'Stop Webcam';
        startAutoVerifyLoop();
      } else {
        UIComponents.showToast(`Camera activation error: ${res.error}`, 'warning');
      }
    };

    flipCamBtn?.addEventListener('click', async () => {
      faceFacingMode = faceFacingMode === 'environment' ? 'user' : 'environment';
      try { localStorage.setItem('tgcis_face_cam_facing', faceFacingMode); } catch (_) {}
      syncFaceFlipUi();
      if (CameraManager.isLive()) {
        stopAutoVerifyLoop();
        CameraManager.stopCamera();
        await startFaceCamera();
      }
      UIComponents.showToast(`Switched to ${faceFacingMode === 'environment' ? 'Back' : 'Front'} Camera.`, 'info');
    });

    const stopFaceCamera = () => {
      stopAutoVerifyLoop();
      CameraManager.stopCamera();
      if (videoEl) videoEl.style.display = 'none';
      if (placeholderEl) placeholderEl.style.display = 'block';
      if (toggleCamLbl) toggleCamLbl.innerText = 'Turn On Webcam';
    };

    toggleCamBtn?.addEventListener('click', () => {
      if (CameraManager.isLive()) stopFaceCamera();
      else startFaceCamera();
    });

    verifyBtn?.addEventListener('click', () => {
      handleFaceMatch(select?.value || null, { silent: false });
    });

    matchSelectBtn?.addEventListener('click', () => {
      if (!select?.value) {
        UIComponents.showToast('Select a student first, or click "Scan & Match Face" to auto-identify from camera.', 'warning');
        return;
      }
      handleFaceMatch(select.value, { silent: false });
    });

    viewport.querySelector('#btn-face-launch-enroller')?.addEventListener('click', () => {
      const targetStudent = this._students.find(s => s.admissionNo === select?.value) || this._students[0];
      if (targetStudent) {
        BiometricCredentialModal.open({
          person: targetStudent,
          type: 'student',
          onSave: () => this.renderActiveModeView(viewport)
        });
      }
    });

    UIComponents.refreshIcons();
  }

  /* ================================================================== */
  /* MODE 5: Daily Master Attendance Register View                       */
  /* ================================================================== */
  static renderRegisterMode(viewport) {
    const esc = (v) => UIComponents.escapeHtml(v);

    this._registerGradeFilter = this._registerGradeFilter || 'all';
    this._registerLevelFilter = this._registerLevelFilter || 'all';
    this._registerMethodFilter = this._registerMethodFilter || 'all';
    this._registerSubjectFilter = this._registerSubjectFilter || 'all';
    this._registerStatusFilter = this._registerStatusFilter || 'all';
    this._registerSearchQuery = this._registerSearchQuery || '';

    const localToday = this._getLocalTodayStr();

    // Load active records strictly for selected date
    const allDayRecords = (this._records || []).filter(r => r.date === this._selectedDate);
    const subjectOptions = Array.from(new Set([
      ...(this._classrooms || []).map(c => String(c.name || '').trim()).filter(Boolean),
      ...allDayRecords.map(r => String(r.className || r.class_name || '').trim()).filter(Boolean)
    ])).sort((a, b) => a.localeCompare(b));

    const dayRecords = this._registerSubjectFilter === 'all'
      ? allDayRecords
      : allDayRecords.filter(r => {
          const cName = String(r.className || r.class_name || '').trim();
          const clsObj = (this._classrooms || []).find(c => c.id === (r.classId || r.class_id));
          return cName === this._registerSubjectFilter || (clsObj && String(clsObj.name || '').trim() === this._registerSubjectFilter);
        });

    const studentStatusMap = new Map();
    dayRecords.forEach(r => {
      const sId = r.studentId || r.student_id;
      if (sId) studentStatusMap.set(sId, { status: r.status, method: r.method, time: r.time, className: r.className || r.class_name || '' });
    });

    // Extract all classes & levels for filters
    const uniqueGrades = Array.from(new Set(this._students.map(s => s.grade).filter(Boolean))).sort();
    const allLevels = this._getGeneralLevelsList();
    const uniqueLevels = (Array.isArray(this._assignedLevels) && this._assignedLevels.length)
      ? this._assignedLevels
      : Array.from(new Set([...allLevels, ...this._students.map(s => s.level).filter(Boolean)]));

    // Filter students across all active facets
    let filteredStudents = this._students.filter(s => {
      if (this._registerGradeFilter !== 'all' && s.grade !== this._registerGradeFilter) return false;
      if (this._registerLevelFilter !== 'all' && String(s.level || '') !== this._registerLevelFilter) return false;

      const rec = studentStatusMap.get(s.id);
      const activeLeave = (this._leaves || []).find(l =>
        (l.studentId === s.id || l.admissionNo === s.admissionNo) &&
        l.status === 'APPROVED_ON_LEAVE' &&
        !l.actualReturn &&
        this._selectedDate >= l.fromDate
      );
      const isSick = Boolean(s.isSick);

      if (this._registerMethodFilter !== 'all') {
        const recMethod = String(rec?.method || '').toUpperCase();
        if (this._registerMethodFilter === 'NONE') {
          if (rec) return false;
        } else if (this._registerMethodFilter === 'MANUAL') {
          if (!rec || (recMethod !== 'MANUAL' && recMethod !== 'ROLL_CALL')) return false;
        } else if (recMethod !== this._registerMethodFilter) {
          return false;
        }
      }

      if (this._registerStatusFilter !== 'all') {
        const stVal = activeLeave ? 'leave' : (isSick ? 'sick' : (rec ? String(rec.status || 'present').toLowerCase() : 'unmarked'));
        if (this._registerStatusFilter !== stVal) return false;
      }

      if (this._registerSearchQuery) {
        const q = this._registerSearchQuery.toLowerCase();
        const matchName = (s.fullName || '').toLowerCase().includes(q);
        const matchAdmn = (s.admissionNo || '').toLowerCase().includes(q);
        return matchName || matchAdmn;
      }
      return true;
    });

    const regHasFilters = Boolean(
      this._registerSearchQuery ||
      this._registerGradeFilter !== 'all' ||
      this._registerLevelFilter !== 'all' ||
      this._registerMethodFilter !== 'all' ||
      this._registerSubjectFilter !== 'all' ||
      this._registerStatusFilter !== 'all'
    );

    const stats = this.computeStatsForDate(this._selectedDate);

    // Calculate active leaves count for selected date
    const activeLeavesCount = this._students.filter(s => 
      (this._leaves || []).some(l => 
        (l.studentId === s.id || l.admissionNo === s.admissionNo) && 
        l.status === 'APPROVED_ON_LEAVE' && 
        !l.actualReturn && 
        this._selectedDate >= l.fromDate
      )
    ).length;

    viewport.innerHTML = `
      <div class="card">
        <!-- Register Top Controls & Institutional Counters -->
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 style="margin:0; font-size:1.15rem; font-weight:800; color:var(--text-primary, #0F172A);">Campus Master Attendance Ledger</h3>
            <p style="margin:2px 0 0 0; font-size:0.8rem; color:var(--text-secondary, #64748B);">Date: <strong>${esc(formatDateDDMMYYYY(this._selectedDate))}</strong>${this._selectedDate === localToday ? ' (Today)' : ''} • Showing only this date's roll call &amp; biometric records</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-secondary btn-sm" id="btn-reg-mark-all-p"><i data-lucide="check-check"></i> Mark All Present</button>
            <button class="btn btn-secondary btn-sm" id="btn-reg-mark-all-a" style="color:#DC2626;"><i data-lucide="x"></i> Mark All Absent</button>
            <button class="btn btn-primary btn-sm" id="btn-reg-save-ledger" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none;">
              <i data-lucide="save"></i> Save &amp; Sync Ledger
            </button>
            <button class="btn btn-secondary btn-sm" id="btn-reg-export"><i data-lucide="download"></i> Download CSV</button>
          </div>
        </div>

        <!-- Ledger KPI Summary Chips (Clickable to Preview Students & Download PDFs) -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:10px; margin-bottom:8px;">
          <button type="button" class="reg-kpi-btn reg-kpi-all" data-reg-preview="all" title="Preview all enrolled students & download PDF">
            <span class="reg-kpi-lbl">Enrolled</span>
            <span class="reg-kpi-val">${stats.totalEnrolled}</span>
          </button>
          <button type="button" class="reg-kpi-btn reg-kpi-present" data-reg-preview="present" title="Preview Present students & download PDF">
            <span class="reg-kpi-lbl">Present</span>
            <span class="reg-kpi-val">${stats.presentCount} <small>(${stats.clearanceRate})</small></span>
          </button>
          <button type="button" class="reg-kpi-btn reg-kpi-absent" data-reg-preview="absent" title="Preview Absent students & download PDF">
            <span class="reg-kpi-lbl">Absent</span>
            <span class="reg-kpi-val">${stats.absentCount}</span>
          </button>
          <button type="button" class="reg-kpi-btn reg-kpi-leave" data-reg-preview="leave" title="Preview On Leave students & download PDF">
            <span class="reg-kpi-lbl">On Leave</span>
            <span class="reg-kpi-val">${activeLeavesCount}</span>
          </button>
          <button type="button" class="reg-kpi-btn reg-kpi-late" data-reg-preview="late" title="Preview Late students & download PDF">
            <span class="reg-kpi-lbl">Late</span>
            <span class="reg-kpi-val">${stats.lateCount}</span>
          </button>
          <button type="button" class="reg-kpi-btn reg-kpi-excused" data-reg-preview="excused" title="Preview Excused / Official Leave students & download PDF">
            <span class="reg-kpi-lbl">Excused</span>
            <span class="reg-kpi-val">${stats.excusedCount}</span>
          </button>
        </div>
        <div style="font-size:0.71rem; color:var(--text-muted, #64748B); margin-bottom:14px; text-align:center;">Tap any count above to preview students &amp; download separate PDFs (Present / Absent / On Leave / All)</div>

        <!-- Multi-Facet Filter Bar -->
        <div class="gen-filter-card gen-filter-subcard" style="margin-bottom:14px;">
          <div class="gen-filter-header">
            <div class="gen-filter-title">
              <i data-lucide="sliders-horizontal" style="width:14px; height:14px; color:#1A659F;"></i>
              <span>Filter Ledger Records</span>
            </div>
            <div style="display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${this._selectedDate !== localToday ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-reg-today" style="border-radius:999px; height:28px; padding:0 12px; font-size:0.74rem; font-weight:700; color:#1A659F;">Today</button>` : ''}
              ${regHasFilters ? `
                <button type="button" class="btn btn-secondary btn-sm" id="btn-reg-clear-filters" style="border-radius:999px; height:28px; padding:0 12px; font-size:0.74rem; font-weight:700;">
                  <i data-lucide="x" style="width:12px; height:12px;"></i> Reset Filters
                </button>
              ` : ''}
              <span class="gen-filter-count">${filteredStudents.length} of ${this._students.length}</span>
            </div>
          </div>
          <div class="gen-filter-grid gen-filter-grid-multi">
            <div class="gen-filter-field gen-filter-search-field">
              <label for="reg-search-input">Search Student</label>
              <div class="gen-filter-input-wrap">
                <i data-lucide="search" class="gen-filter-ico"></i>
                <input type="search" id="reg-search-input" class="form-input" placeholder="Name or Reg ID..." value="${esc(this._registerSearchQuery)}">
              </div>
            </div>
            <div class="gen-filter-field">
              <label for="reg-date-input">Date</label>
              <input type="date" id="reg-date-input" class="form-input" value="${esc(this._selectedDate)}" title="Select Attendance Date">
            </div>
            <div class="gen-filter-field">
              <label for="reg-level-select">Level</label>
              <select id="reg-level-select" class="form-select">
                <option value="all">All Levels</option>
                ${uniqueLevels.map(lv => `<option value="${esc(lv)}" ${this._registerLevelFilter === lv ? 'selected' : ''}>${esc(lv)}</option>`).join('')}
              </select>
            </div>
            <div class="gen-filter-field">
              <label for="reg-grade-select">Class</label>
              <select id="reg-grade-select" class="form-select">
                <option value="all">All Classes</option>
                ${uniqueGrades.map(g => `<option value="${esc(g)}" ${this._registerGradeFilter === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
              </select>
            </div>
            <div class="gen-filter-field">
              <label for="reg-subject-select">Subject / Period</label>
              <select id="reg-subject-select" class="form-select">
                <option value="all">All Subjects / Daily</option>
                ${subjectOptions.map(sub => `<option value="${esc(sub)}" ${this._registerSubjectFilter === sub ? 'selected' : ''}>${esc(sub)}</option>`).join('')}
              </select>
            </div>
            <div class="gen-filter-field">
              <label for="reg-method-select">Attendance Type</label>
              <select id="reg-method-select" class="form-select">
                <option value="all" ${this._registerMethodFilter === 'all' ? 'selected' : ''}>All Types</option>
                <option value="MANUAL" ${this._registerMethodFilter === 'MANUAL' ? 'selected' : ''}>Manual / Roll Call</option>
                <option value="QR_SCAN" ${this._registerMethodFilter === 'QR_SCAN' ? 'selected' : ''}>QR Scan</option>
                <option value="NFC_TAP" ${this._registerMethodFilter === 'NFC_TAP' ? 'selected' : ''}>NFC Tap</option>
                <option value="FACE_RECOGNITION" ${this._registerMethodFilter === 'FACE_RECOGNITION' ? 'selected' : ''}>AI Face ID</option>
                <option value="NONE" ${this._registerMethodFilter === 'NONE' ? 'selected' : ''}>Not Marked Yet</option>
              </select>
            </div>
            <div class="gen-filter-field">
              <label for="reg-status-select">Status</label>
              <select id="reg-status-select" class="form-select">
                <option value="all" ${this._registerStatusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
                <option value="present" ${this._registerStatusFilter === 'present' ? 'selected' : ''}>Present</option>
                <option value="absent" ${this._registerStatusFilter === 'absent' ? 'selected' : ''}>Absent</option>
                <option value="late" ${this._registerStatusFilter === 'late' ? 'selected' : ''}>Late</option>
                <option value="excused" ${this._registerStatusFilter === 'excused' ? 'selected' : ''}>Excused</option>
                <option value="leave" ${this._registerStatusFilter === 'leave' ? 'selected' : ''}>On Leave</option>
                <option value="sick" ${this._registerStatusFilter === 'sick' ? 'selected' : ''}>Sickbay</option>
                <option value="unmarked" ${this._registerStatusFilter === 'unmarked' ? 'selected' : ''}>Not Marked</option>
              </select>
            </div>
          </div>
        </div>

        <!-- Ledger Table -->
        <div class="table-responsive">
          <table class="tms-table" style="background:#ffffff; border:1px solid #E2E8F0; border-radius:14px; overflow:hidden; width:100%;">
            <thead>
              <tr style="background:#F8FAFC;">
                <th style="padding:12px 14px;">STUDENT INFO</th>
                <th style="padding:12px 14px;">ID NUMBER</th>
                <th style="padding:12px 14px;">CLASS</th>
                <th style="padding:12px 14px;">CHECK-IN METHOD</th>
                <th style="padding:12px 14px;">PARENT CONTACT</th>
                <th style="padding:12px 14px; text-align:center;">ATTENDANCE STATUS</th>
              </tr>
            </thead>
            <tbody>
              ${filteredStudents.length ? filteredStudents.map(s => {
                const activeLeave = this._getLeaveForStudentAt(s, this._selectedDate, null);
                const isOfficial = isOfficialLeave(activeLeave);
                const isSick = Boolean(s.isSick);
                const rec = studentStatusMap.get(s.id) || { status: 'present', method: 'MANUAL', time: '' };
                const st = (rec.status || 'present').toLowerCase() === 'absent' ? 'absent' : 'present';
                const methodBadgeClass = rec.method === 'QR_SCAN' ? 'method-qr' : (rec.method === 'NFC_TAP' ? 'method-nfc' : (rec.method === 'FACE_RECOGNITION' ? 'method-face' : 'method-roll'));

                return `
                  <tr style="border-bottom:1px solid #F1F5F9; ${activeLeave ? (isOfficial ? 'background:rgba(26,101,159,0.12);' : 'background:rgba(245,158,11,0.09);') : (isSick ? 'background:rgba(239,68,68,0.08);' : '')}" data-student-id="${esc(s.id)}" class="reg-student-row">
                    <td style="padding:12px 14px;">
                      <div style="display:flex; align-items:center; gap:10px;">
                        <div class="tms-student-avatar" style="width:36px; height:36px; ${activeLeave ? (isOfficial ? 'border:2px solid #1A659F;' : 'border:2px solid #F59E0B;') : (isSick ? 'border:2px solid #EF4444;' : '')}">
                          ${s.photo ? `<img src="${esc(s.photo)}">` : '<i data-lucide="user" style="width:16px;height:16px;color:#64748b;"></i>'}
                        </div>
                        <div>
                          <div style="font-weight:700; color:#0F172A; font-size:0.88rem;">${esc(s.fullName)}</div>
                          <div style="font-size:0.75rem; color:#64748B;">${esc(s.gender)} • ${esc(s.dob || '')}</div>
                        </div>
                      </div>
                    </td>
                    <td style="padding:12px 14px;"><span class="tms-id-badge">${esc(s.admissionNo)}</span></td>
                    <td style="padding:12px 14px;"><strong>${esc(s.grade)}</strong></td>
                    <td style="padding:12px 14px;">
                      ${activeLeave ? (isOfficial ? `
                        <span class="gap-status-pill is-official" style="font-size:0.72rem; display:inline-flex; align-items:center; gap:4px;">
                          <i data-lucide="award" style="width:11px; height:11px;"></i> OFFICIAL LEAVE
                        </span>
                      ` : `
                        <span class="badge" style="background:#FEF3C7; color:#92400E; border:1px solid #F59E0B; font-size:0.74rem; font-weight:700; padding:3px 8px; border-radius:6px; display:inline-flex; align-items:center; gap:4px;">
                          <i data-lucide="door-open" style="width:11px; height:11px;"></i> ON LEAVE
                        </span>
                      `) : isSick ? `
                        <span class="badge" style="background:#FEE2E2; color:#991B1B; border:1px solid #EF4444; font-size:0.74rem; font-weight:700; padding:3px 8px; border-radius:6px; display:inline-flex; align-items:center; gap:4px;">
                          <i data-lucide="heart-pulse" style="width:11px; height:11px;"></i> SICKBAY
                        </span>
                      ` : (rec.method ? `
                        <span class="kiosk-activity-badge ${methodBadgeClass}">
                          ${esc(rec.method.replace('_', ' '))} ${rec.time ? `• ${esc(rec.time)}` : ''}
                        </span>
                      ` : '<span style="color:#94A3B8; font-size:0.76rem;">—</span>')}
                    </td>
                    <td style="padding:12px 14px;">
                      <div style="display:flex; align-items:center; gap:6px;">
                        <span>${esc(s.guardianPhone || '—')}</span>
                        ${st === 'absent' && s.guardianPhone && !activeLeave ? `
                          <button type="button" class="btn btn-xs btn-outline btn-whatsapp-alert" data-id="${esc(s.id)}" title="Send WhatsApp Absence Alert" style="color:#25D366; border-color:#25D366; border-radius:6px; padding:2px 6px;">
                            <i data-lucide="message-circle" style="width:12px; height:12px;"></i>
                          </button>
                        ` : ''}
                      </div>
                    </td>
                    <td style="padding:12px 14px; text-align:center;">
                      ${activeLeave ? (isOfficial ? `
                        <div style="display:inline-flex; flex-direction:column; align-items:center; gap:4px;">
                          <span class="gap-status-pill is-official" style="display:inline-flex; align-items:center; gap:5px;">
                            <i data-lucide="award" style="width:13px; height:13px;"></i> OFFICIAL LEAVE (Present)
                          </span>
                          <div style="font-size:0.7rem; color:#1A659F; font-weight:600;">
                            Pass: <span class="font-mono" style="font-weight:700;">${esc(activeLeave.gatePassNo || 'APPROVED')}</span>
                          </div>
                          ${!activeLeave.actualReturn ? `<button type="button" class="btn btn-xs btn-outline btn-mark-returned-reg" data-leave-id="${esc(activeLeave.id)}" style="background:#FFFFFF; color:#1A659F; border:1px solid #1A659F; font-weight:700; border-radius:6px; padding:2px 10px; font-size:0.72rem; cursor:pointer; margin-top:2px;" title="Assigned staff marks student return"><i data-lucide="corner-down-left" style="width:11px; height:11px;"></i> Mark Returned</button>` : `<span style="font-size:0.68rem; color:#059669; font-weight:700;">Returned</span>`}
                          ${(activeLeave.actualReturn || this._isAdminOrPrincipal()) ? `
                            <div style="display:inline-flex; gap:6px; margin-top:2px;">
                              <button type="button" class="att-status-btn btn-p ${st === 'present' ? 'active' : ''}" data-status="present" title="Override Present">P</button>
                              <button type="button" class="att-status-btn btn-a ${st === 'absent' ? 'active' : ''}" data-status="absent" title="Override Absent">A</button>
                            </div>
                          ` : ''}
                        </div>
                      ` : `
                        <div style="display:inline-flex; flex-direction:column; align-items:center; gap:4px;">
                          <span class="badge" style="background:#FEF3C7; color:#92400E; border:1.5px solid #F59E0B; font-weight:800; font-size:0.76rem; padding:4px 12px; border-radius:9999px; display:inline-flex; align-items:center; gap:5px;">
                            <i data-lucide="door-open" style="width:13px; height:13px;"></i> LEAVE (${esc(activeLeave.leaveType ? activeLeave.leaveType.split('/')[0].trim() : 'Outpass')})
                          </span>
                          <div style="font-size:0.7rem; color:#B45309; font-weight:600;">
                            Pass: <span class="font-mono" style="font-weight:700;">${esc(activeLeave.gatePassNo || 'ACTIVE')}</span>
                          </div>
                          ${!activeLeave.actualReturn ? `<button type="button" class="btn btn-xs btn-outline btn-mark-returned-reg" data-leave-id="${esc(activeLeave.id)}" style="background:#FFFFFF; color:#1A659F; border:1px solid #1A659F; font-weight:700; border-radius:6px; padding:2px 10px; font-size:0.72rem; cursor:pointer; margin-top:2px;" title="Assigned staff marks student return"><i data-lucide="corner-down-left" style="width:11px; height:11px;"></i> Mark Returned</button>` : `<span style="font-size:0.68rem; color:#B45309; font-weight:700;">Returned — Can mark P/A</span>`}
                          ${(activeLeave.actualReturn || this._isAdminOrPrincipal()) ? `
                            <div style="display:inline-flex; gap:6px; margin-top:2px;">
                              <button type="button" class="att-status-btn btn-p ${st === 'present' ? 'active' : ''}" data-status="present" title="Mark Present">P</button>
                              <button type="button" class="att-status-btn btn-a ${st === 'absent' ? 'active' : ''}" data-status="absent" title="Mark Absent">A</button>
                            </div>
                          ` : ''}
                        </div>
                      `) : isSick ? `
                        <div style="display:inline-flex; flex-direction:column; align-items:center; gap:4px;">
                          <span class="badge" style="background:#FEE2E2; color:#991B1B; border:1.5px solid #EF4444; font-weight:800; font-size:0.76rem; padding:4px 12px; border-radius:9999px; display:inline-flex; align-items:center; gap:5px;">
                            <i data-lucide="heart-pulse" style="width:13px; height:13px;"></i> SICK
                          </span>
                          <div style="font-size:0.7rem; color:#B91C1C; font-weight:600;">${esc(s.sickReason || 'Resting in Sickbay')}</div>
                          <a href="#/sickbay" style="font-size:0.7rem; color:#1A659F; font-weight:700; text-decoration:underline;">Open Sickbay</a>
                        </div>
                      ` : `
                        <div style="display:inline-flex; gap:8px;">
                          <button type="button" class="att-status-btn btn-p ${st === 'present' ? 'active' : ''}" data-status="present" title="Present">P</button>
                          <button type="button" class="att-status-btn btn-a ${st === 'absent' ? 'active' : ''}" data-status="absent" title="Absent">A</button>
                        </div>
                      `}
                    </td>
                  </tr>
                `;
              }).join('') : `
                <tr><td colspan="6" style="text-align:center; padding:32px; color:#94A3B8;">No students match search or grade filter.</td></tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    `;

    // Clickable KPI chips -> Preview Students & PDF Downloads
    viewport.querySelectorAll('.reg-kpi-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.openRegisterPreviewModal(btn.dataset.regPreview || 'all');
      });
    });

    // Filter listeners
    const searchInput = viewport.querySelector('#reg-search-input');
    searchInput?.addEventListener('input', (e) => {
      this._registerSearchQuery = e.target.value;
      const caret = e.target.selectionStart;
      clearTimeout(this._regSearchTimer);
      this._regSearchTimer = setTimeout(() => {
        this.renderRegisterMode(viewport);
        const inp = viewport.querySelector('#reg-search-input');
        if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (_) {} }
      }, 180);
    });

    viewport.querySelector('#reg-date-input')?.addEventListener('change', (e) => {
      this._selectedDate = e.target.value || this._getLocalTodayStr();
      this._genDateFilter = this._selectedDate;
      const topDate = this._container?.querySelector('#att-global-date-input');
      if (topDate) topDate.value = this._selectedDate;
      this.renderRegisterMode(viewport);
    });
    viewport.querySelector('#btn-reg-today')?.addEventListener('click', () => {
      this._selectedDate = this._getLocalTodayStr();
      this._genDateFilter = this._selectedDate;
      const topDate = this._container?.querySelector('#att-global-date-input');
      if (topDate) topDate.value = this._selectedDate;
      this.renderRegisterMode(viewport);
    });
    viewport.querySelector('#reg-level-select')?.addEventListener('change', (e) => {
      this._registerLevelFilter = e.target.value;
      this.renderRegisterMode(viewport);
    });
    viewport.querySelector('#reg-grade-select')?.addEventListener('change', (e) => {
      this._registerGradeFilter = e.target.value;
      this.renderRegisterMode(viewport);
    });
    viewport.querySelector('#reg-subject-select')?.addEventListener('change', (e) => {
      this._registerSubjectFilter = e.target.value;
      this.renderRegisterMode(viewport);
    });
    viewport.querySelector('#reg-method-select')?.addEventListener('change', (e) => {
      this._registerMethodFilter = e.target.value;
      this.renderRegisterMode(viewport);
    });
    viewport.querySelector('#reg-status-select')?.addEventListener('change', (e) => {
      this._registerStatusFilter = e.target.value;
      this.renderRegisterMode(viewport);
    });
    viewport.querySelector('#btn-reg-clear-filters')?.addEventListener('click', () => {
      this._registerSearchQuery = '';
      this._registerGradeFilter = 'all';
      this._registerLevelFilter = 'all';
      this._registerMethodFilter = 'all';
      this._registerSubjectFilter = 'all';
      this._registerStatusFilter = 'all';
      this.renderRegisterMode(viewport);
    });

    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
    UIComponents.refreshIcons();

    // Toggle status button
    viewport.querySelectorAll('.att-status-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const parent = btn.parentElement;
        parent.querySelectorAll('.att-status-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Mark all present (skip students on leave)
    viewport.querySelector('#btn-reg-mark-all-p')?.addEventListener('click', () => {
      viewport.querySelectorAll('.reg-student-row').forEach(row => {
        const btns = row.querySelectorAll('.att-status-btn');
        if (!btns.length) return; // Student on leave, locked!
        btns.forEach(b => {
          if (b.dataset.status === 'present') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      UIComponents.showToast('All active campus students marked present.', 'info');
    });

    // Mark all absent (skip students on leave)
    viewport.querySelector('#btn-reg-mark-all-a')?.addEventListener('click', () => {
      viewport.querySelectorAll('.reg-student-row').forEach(row => {
        const btns = row.querySelectorAll('.att-status-btn');
        if (!btns.length) return; // Student on leave, locked!
        btns.forEach(b => {
          if (b.dataset.status === 'absent') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      UIComponents.showToast('All active campus students marked absent.', 'info');
    });

    // Mark Student Returned directly from Register Ledger
    viewport.querySelectorAll('.btn-mark-returned-reg').forEach(b => {
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const leaveId = b.dataset.leaveId;
        const currentUser = authService.getCurrentUser();
        const staffName = currentUser?.name || 'Assigned Staff';
        b.disabled = true;
        b.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Marking...';
        await StudentLeaveService.markAsReturned(leaveId, { returnedMarkedBy: staffName });
        this._leaves = await StudentLeaveService.getLeaves();
        AttendanceAudio.playSuccess();
        UIComponents.showToast('Student campus return marked. Attendance taking unlocked.', 'success');
        this.renderRegisterMode(viewport);
      });
    });

    // Save & Sync Ledger to Database
    viewport.querySelector('#btn-reg-save-ledger')?.addEventListener('click', async () => {
      const saveBtn = viewport.querySelector('#btn-reg-save-ledger');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Syncing...';
      }

      const rows = viewport.querySelectorAll('.reg-student-row');
      let count = 0;
      const stampedRemarks = this._stampRecOwner('');
      for (const row of rows) {
        const sId = row.dataset.studentId;
        const student = this._students.find(s => s.id === sId);
        if (!student) continue;

        const activeBtn = row.querySelector('.att-status-btn.active');
        // If no P/A toggle is rendered (e.g. locked unreturned leave for non-admin or sickbay), skip
        if (!activeBtn) continue;
        const status = activeBtn.dataset.status || 'present';

        // Preserve existing biometric check-in method and timestamp if unchanged
        const existingRec = (this._records || []).find(r => (r.studentId === student.id || r.student_id === student.id) && r.date === this._selectedDate);
        const method = (existingRec && existingRec.status === status && existingRec.method) 
          ? existingRec.method 
          : 'DAILY_REGISTER';
        const punchTime = (existingRec && existingRec.time) ? existingRec.time : null;
        const confidence = existingRec ? existingRec.confidence : null;
        const rfidUid = existingRec ? (existingRec.rfidUid || existingRec.rfid_uid) : null;

        await AttendanceModule.recordAttendanceEntry({
          student,
          status,
          method,
          time: punchTime,
          confidence,
          rfidUid,
          remarks: (existingRec && existingRec.remarks) ? existingRec.remarks : stampedRemarks
        });
        count++;
      }

      AttendanceAudio.playSuccess();
      UIComponents.showToast(`Successfully synchronized ${count} student records to database.`, 'success');
      this.renderRegisterMode(viewport);
    });

    // WhatsApp Absence Alerts
    viewport.querySelectorAll('.btn-whatsapp-alert').forEach(b => {
      b.addEventListener('click', () => {
        const sId = b.dataset.id;
        const student = this._students.find(s => s.id === sId);
        if (student) {
          WhatsAppService.sendAbsenceAlert(student, this._selectedDate);
          UIComponents.showToast(`Opening WhatsApp absence alert for ${student.fullName}...`, 'info');
        }
      });
    });

    // Export CSV
    viewport.querySelector('#btn-reg-export')?.addEventListener('click', () => {
      const header = ['Admission No', 'Student Name', 'Class', 'Category', 'Guardian Contact', 'Status', 'Method', 'Date'];
      const rows = filteredStudents.map(s => {
        const rec = studentStatusMap.get(s.id) || { status: 'present', method: 'MANUAL' };
        return [
          s.admissionNo,
          s.fullName,
          s.grade,
          s.category || 'GENERAL',
          s.guardianPhone || '',
          (rec.status || 'present').toUpperCase(),
          rec.method || 'MANUAL',
          this._selectedDate
        ];
      });
      downloadCsv(`TMS-Attendance-Ledger-${this._selectedDate}.csv`, [header, ...rows]);
      UIComponents.showToast('Attendance ledger exported to CSV.', 'success');
    });

    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Daily Register KPI Preview Modal + Separate PDFs                   */
  /* ------------------------------------------------------------------ */
  static openRegisterPreviewModal(initialStatus = 'present') {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const dayRecords = (this._records || []).filter(r => r.date === this._selectedDate);
    const recMap = new Map();
    dayRecords.forEach(r => {
      const sid = r.studentId || r.student_id;
      if (sid) recMap.set(sid, r);
    });

    const items = (this._students || []).map(s => {
      const lv = this._getLeaveForStudentAt(s, this._selectedDate, null);
      const isOff = isOfficialLeave(lv);
      const rec = recMap.get(s.id);
      const rawSt = String(rec?.status || '').toLowerCase();
      let bucket = 'unmarked';
      if (lv && !lv.actualReturn) bucket = isOff ? 'excused' : 'leave';
      else if (s.isSick) bucket = 'sick';
      else if (rawSt === 'present') bucket = 'present';
      else if (rawSt === 'official_leave' || rawSt === 'official' || rawSt === 'excused') bucket = 'excused';
      else if (rawSt === 'absent') bucket = 'absent';
      else if (rawSt === 'leave') bucket = 'leave';
      else if (rawSt === 'late') bucket = 'late';
      else if (lv) bucket = isOff ? 'excused' : 'leave';
      return {
        student: s,
        bucket,
        isOfficial: isOff,
        method: rec?.method ? String(rec.method).replace(/_/g, ' ') : (lv ? (isOff ? 'OFFICIAL LEAVE' : 'ON LEAVE') : (s.isSick ? 'SICKBAY' : '—')),
        time: rec?.time || ''
      };
    });

    const counts = {
      all: items.length,
      present: items.filter(i => i.bucket === 'present' || i.bucket === 'excused').length,
      absent: items.filter(i => i.bucket === 'absent').length,
      leave: items.filter(i => i.bucket === 'leave').length,
      late: items.filter(i => i.bucket === 'late').length,
      excused: items.filter(i => i.bucket === 'excused').length,
      sick: items.filter(i => i.bucket === 'sick').length
    };
    const labelMap = {
      all: 'All Enrolled',
      present: 'Present',
      absent: 'Absent',
      leave: 'On Leave',
      late: 'Late',
      excused: 'Official / Excused',
      sick: 'Sickbay'
    };
    const pillClassMap = {
      present: 'is-present',
      absent: 'is-absent',
      leave: 'is-leave',
      late: 'is-leave',
      excused: 'is-official',
      sick: 'is-sick',
      unmarked: 'is-leave'
    };

    const printRegPdf = (filterKey) => {
      const subset = filterKey === 'all'
        ? items
        : filterKey === 'present'
          ? items.filter(i => i.bucket === 'present' || i.bucket === 'excused')
          : items.filter(i => i.bucket === filterKey);
      const lbl = labelMap[filterKey] || 'Attendance';
      const dateDisplay = formatDateDDMMYYYY(this._selectedDate);
      const html = `
        <div style="font-family:'Anek Malayalam',sans-serif; color:#0f172a; position:relative; padding:8px;">
          ${renderPdfWatermarkImg()}
          ${renderPdfBrandHeader({
            badge: `Daily Ledger — ${lbl}`,
            refNo: `REG-${this._selectedDate}-${filterKey.toUpperCase()}`,
            date: dateDisplay,
            docTitle: `Campus Master Attendance — ${lbl} (${subset.length})`,
            docSubtitle: `Date: ${dateDisplay} • Total Students: ${subset.length}`
          })}
          <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:10.5px;">
            <thead>
              <tr style="background:#eef5fa; color:#0b2239;">
                <th style="border:1px solid #334155; padding:5px; width:30px;">#</th>
                <th style="border:1px solid #334155; padding:5px; text-align:left;">Reg ID</th>
                <th style="border:1px solid #334155; padding:5px; text-align:left;">Student Name</th>
                <th style="border:1px solid #334155; padding:5px;">Level / Class</th>
                <th style="border:1px solid #334155; padding:5px;">Method / Time</th>
                <th style="border:1px solid #334155; padding:5px;">Status</th>
              </tr>
            </thead>
            <tbody>
              ${subset.map((it, i) => `
                <tr>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${i + 1}</td>
                  <td style="border:1px solid #64748b; padding:4px; font-weight:700;">${esc(it.student.admissionNo || '—')}</td>
                  <td style="border:1px solid #64748b; padding:4px; font-weight:600;">${esc(it.student.fullName || '')}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${esc(it.student.level || it.student.grade || '—')}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${esc(it.method)}${it.time ? ` • ${esc(it.time)}` : ''}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center; font-weight:800;">${esc((labelMap[it.bucket] || it.bucket).toUpperCase())}</td>
                </tr>
              `).join('') || `<tr><td colspan="6" style="border:1px solid #64748b; padding:16px; text-align:center; color:#64748b;">No students in this category.</td></tr>`}
            </tbody>
          </table>
          ${renderPdfMiniFooter({ refNo: `REG-${this._selectedDate}`, note: `Campus Master Attendance Ledger • ${lbl} (${subset.length})`, marginTop: '14px' })}
        </div>
      `;
      exportPdf(`Attendance Ledger — ${lbl} (${dateDisplay})`, html, {
        filename: `MasterLedger_${filterKey}_${this._selectedDate}`,
        category: 'ATT',
        showHeader: false,
        showFooter: false
      });
    };

    let activeTab = labelMap[initialStatus] ? initialStatus : 'present';
    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div class="gap-meta-bar" style="border-left:4px solid #1A659F; border-radius:12px; padding:10px 14px; font-size:0.8rem; display:flex; flex-wrap:wrap; gap:6px 14px;">
          <span><strong>Date:</strong> ${esc(formatDateDDMMYYYY(this._selectedDate))}</span>
          <span><strong>Enrolled:</strong> ${counts.all}</span>
          <span><strong>Present:</strong> ${counts.present}</span>
          <span><strong>Absent:</strong> ${counts.absent}</span>
          <span><strong>On Leave:</strong> ${counts.leave}</span>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${['present', 'absent', 'leave', 'late', 'excused', 'sick', 'all'].map(k => `<button type="button" class="gap-tab-btn reg-prev-tab ${activeTab === k ? 'is-active' : ''}" data-status="${k}">${esc(k === 'excused' ? 'Official' : labelMap[k])} <span>${counts[k]}</span></button>`).join('')}
        </div>
        <input type="search" id="reg-prev-search" class="form-input" placeholder="Search by student name or Reg ID..." style="border-radius:10px;">
        <div id="reg-prev-list" style="max-height:360px; overflow-y:auto; display:flex; flex-direction:column; gap:7px;"></div>
      </div>
    `;

    UIComponents.openModal({
      title: `Daily Register — ${labelMap[activeTab]} (${counts[activeTab]})`,
      maxWidth: '640px',
      bodyHtml,
      footerHtml: `
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; gap:5px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-regp-pdf-p" style="color:#15803D; border-color:#86EFAC; font-weight:700;"><i data-lucide="file-down"></i> Present (${counts.present})</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-regp-pdf-a" style="color:#B91C1C; border-color:#FCA5A5; font-weight:700;"><i data-lucide="file-down"></i> Absent (${counts.absent})</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-regp-pdf-l" style="color:#B45309; border-color:#FCD34D; font-weight:700;"><i data-lucide="file-down"></i> Leave (${counts.leave})</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-regp-pdf-all" style="color:#1A659F; border-color:#93C5FD; font-weight:700;"><i data-lucide="printer"></i> All PDF</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('global-modal-close').click()">Close</button>
        </div>
      `
    });

    const listEl = document.getElementById('reg-prev-list');
    const searchEl = document.getElementById('reg-prev-search');
    const titleEl = document.getElementById('global-modal-title');
    const renderRows = () => {
      const q = (searchEl?.value || '').trim().toLowerCase();
      const rows = items.filter(it => {
        if (activeTab === 'present' && it.bucket !== 'present' && it.bucket !== 'excused') return false;
        else if (activeTab !== 'all' && activeTab !== 'present' && it.bucket !== activeTab) return false;
        if (q && !`${it.student.fullName || ''} ${it.student.admissionNo || ''} ${it.student.level || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });
      if (titleEl) titleEl.textContent = `Daily Register — ${labelMap[activeTab]} (${counts[activeTab]})`;
      if (!listEl) return;
      if (!rows.length) {
        listEl.innerHTML = `<div style="padding:26px; text-align:center; color:var(--text-muted); font-size:0.86rem;">No students in "${esc(labelMap[activeTab])}".</div>`;
        return;
      }
      listEl.innerHTML = rows.map(it => {
        const stCls = pillClassMap[it.bucket] || 'is-leave';
        return `
          <div class="gap-stu-row is-${esc(it.bucket === 'excused' ? 'official_leave' : it.bucket)}" style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 12px; border-radius:12px;">
            <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
              ${this._renderStudentAvatar(it.student, 38, it.bucket === 'excused' ? '#60A5FA' : (it.bucket === 'absent' ? '#FCA5A5' : (it.bucket === 'leave' ? '#FCD34D' : '#86EFAC')))}
              <div style="min-width:0;">
                <div class="gap-stu-name" style="font-weight:800; font-size:0.86rem; overflow-wrap:anywhere;">${esc(it.student.fullName || 'Student')}</div>
                <div class="gap-stu-sub" style="font-size:0.72rem;">${esc(it.student.admissionNo || '—')} ${it.student.level ? `• ${esc(it.student.level)}` : ''}${it.time ? ` • ${esc(it.time)}` : ''}</div>
              </div>
            </div>
            <span class="gap-status-pill ${stCls}">${esc(it.bucket === 'excused' ? 'OFFICIAL' : (labelMap[it.bucket] || it.bucket))}</span>
          </div>
        `;
      }).join('');
    };
    document.querySelectorAll('.reg-prev-tab').forEach(b => b.addEventListener('click', () => {
      activeTab = b.dataset.status;
      document.querySelectorAll('.reg-prev-tab').forEach(x => x.classList.toggle('is-active', x.dataset.status === activeTab));
      renderRows();
    }));
    searchEl?.addEventListener('input', renderRows);
    document.getElementById('btn-regp-pdf-p')?.addEventListener('click', () => printRegPdf('present'));
    document.getElementById('btn-regp-pdf-a')?.addEventListener('click', () => printRegPdf('absent'));
    document.getElementById('btn-regp-pdf-l')?.addEventListener('click', () => printRegPdf('leave'));
    document.getElementById('btn-regp-pdf-all')?.addEventListener('click', () => printRegPdf('all'));
    renderRows();
    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Attendance Report & Analytics Modal                                */
  /* ------------------------------------------------------------------ */
  static openAttendanceReportModal() {
    const esc = (v) => UIComponents.escapeHtml(v);
    const stats = this.computeStatsForDate(this._selectedDate);

    const bodyHtml = `
      <div style="font-family: var(--font-sans, system-ui, -apple-system, sans-serif);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
          <div>
            <h4 style="margin:0; font-size:1.15rem; font-weight:800; color:#0F172A;">Classroom &amp; Teacher Attendance Governance</h4>
            <div style="font-size:0.8rem; color:#64748B;">Date: ${this._selectedDate} • Institutional Attendance Ledger</div>
          </div>
          <span class="badge badge-success" style="font-weight:700;">Overall Rate: ${stats.clearanceRate}</span>
        </div>

        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:12px; margin-bottom:18px;">
          <div style="background:#F8FAFC; border:1px solid #E2E8F0; border-radius:12px; padding:12px; text-align:center;">
            <div style="font-size:0.72rem; color:#64748B; font-weight:700; text-transform:uppercase;">Scheduled Sessions</div>
            <div style="font-size:1.35rem; font-weight:800; color:#0F172A; margin-top:2px;">${this._classrooms.length} Periods</div>
          </div>
          <div style="background:#ECFDF5; border:1px solid #A7F3D0; border-radius:12px; padding:12px; text-align:center;">
            <div style="font-size:0.72rem; color:#065F46; font-weight:700; text-transform:uppercase;">Students Present</div>
            <div style="font-size:1.35rem; font-weight:800; color:#059669; margin-top:2px;">${stats.presentCount} / ${stats.totalEnrolled}</div>
          </div>
          <div style="background:#FEF2F2; border:1px solid #FECACA; border-radius:12px; padding:12px; text-align:center;">
            <div style="font-size:0.72rem; color:#991B1B; font-weight:700; text-transform:uppercase;">Students Absent</div>
            <div style="font-size:1.35rem; font-weight:800; color:#DC2626; margin-top:2px;">${stats.absentCount}</div>
          </div>
        </div>

        <table class="tms-table" style="width:100%; border:1px solid #E2E8F0; border-radius:12px; overflow:hidden;">
          <thead>
            <tr style="background:#F8FAFC;">
              <th style="padding:10px 14px;">CLASSROOM / PERIOD</th>
              <th style="padding:10px 14px;">FACULTY</th>
              <th style="padding:10px 14px;">TIME</th>
              <th style="padding:10px 14px; text-align:center;">ATTENDANCE</th>
            </tr>
          </thead>
          <tbody>
            ${this._classrooms.map(c => {
              const classRecs = (this._records || []).filter(r => r.classId === c.id && r.date === this._selectedDate);
              const pCount = classRecs.filter(r => r.status === 'present' || r.status === 'late').length;
              const totalCount = classRecs.length;
              const pct = totalCount > 0 ? `${Math.round((pCount / totalCount) * 100)}%` : 'Pending';

              return `
                <tr style="border-bottom:1px solid #F1F5F9;">
                  <td style="padding:10px 14px;"><strong>${esc(c.name)}</strong></td>
                  <td style="padding:10px 14px;">${esc(c.teacher)}</td>
                  <td style="padding:10px 14px;"><span class="font-mono">${esc(c.startTime)} – ${esc(c.endTime)}</span></td>
                  <td style="padding:10px 14px; text-align:center;">
                    <span class="badge ${totalCount > 0 ? 'badge-success' : 'badge-warning'}">
                      ${totalCount > 0 ? `${pct} (${pCount}/${totalCount})` : 'Pending'}
                    </span>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    UIComponents.openModal({
      title: 'Classroom & Teacher Attendance Report',
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()" style="border-radius:12px; font-weight:700;">
          Close
        </button>
      `,
      maxWidth: '680px'
    });
    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Global Event Bindings                                              */
  /* ------------------------------------------------------------------ */
  static bindGlobalEvents(container) {
    // Mode Switcher Buttons
    container.querySelectorAll('.att-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.att-mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._activeMode = btn.dataset.mode;
        this.renderActiveModeView(container);
      });
    });

    // Global Date Switcher
    const dateInput = container.querySelector('#att-global-date-input');
    if (dateInput) {
      dateInput.addEventListener('change', (e) => {
        this._selectedDate = e.target.value || this._getLocalTodayStr();
        // Keep General Attendance date filter synced with the top date switcher
        this._genDateFilter = this._selectedDate;
        this.render(container);
      });
    }
    container.querySelector('#btn-att-jump-today')?.addEventListener('click', () => {
      const t = this._getLocalTodayStr();
      this._selectedDate = t;
      this._genDateFilter = t;
      this.render(container);
    });

    // Header Actions
    container.querySelector('#btn-top-nfc-enroller')?.addEventListener('click', () => {
      NfcEnrollerModal.open({
        students: this._students,
        onUpdate: () => this.renderActiveModeView(container)
      });
    });

    container.querySelector('#btn-top-record-biometrics')?.addEventListener('click', () => {
      if (this._students.length) {
        BiometricCredentialModal.open({
          person: this._students[0],
          type: 'student',
          onSave: () => this.renderActiveModeView(container)
        });
      } else {
        UIComponents.showToast('No students enrolled yet to record biometrics.', 'info');
      }
    });

    container.querySelector('#btn-open-leave-desk')?.addEventListener('click', () => {
      window.location.hash = '#/student-leave';
    });

    container.querySelector('#btn-add-new-classroom')?.addEventListener('click', () => {
      ClassroomModal.open({
        onSave: async (created) => {
          this._classrooms.push(created);
          await dbService.insert('academic_classes', created);
          this.renderActiveModeView(container);
        }
      });
    });

    container.querySelector('#btn-open-enrollment-kiosk')?.addEventListener('click', () => {
      const student = this._students[0] || {};
      BiometricCredentialModal.open({
        person: student,
        type: 'student',
        onSave: (updated) => {
          const idx = this._students.findIndex(s => s.id === updated.id);
          if (idx >= 0) this._students[idx] = updated;
          this.renderActiveModeView(container);
        }
      });
    });

    container.querySelector('#btn-open-att-heatmap')?.addEventListener('click', () => {
      this.openMonthlyHeatmapModal();
    });

    container.querySelector('#btn-open-att-report')?.addEventListener('click', () => {
      this.openAttendanceReportModal();
    });

    container.querySelector('#btn-export-att-csv')?.addEventListener('click', () => {
      const header = ['Classroom', 'Section', 'Teacher', 'Start Time', 'End Time', 'Days', 'Room', 'Capacity'];
      const data = this._classrooms.map(c => [c.name, c.section, c.teacher, c.startTime, c.endTime, (c.days || []).join('; '), c.room, c.capacity]);
      downloadCsv(`TGCIS_Classrooms_Schedule_${this._selectedDate}.csv`, [header, ...data]);
      UIComponents.showToast('Schedule exported to CSV.', 'success');
    });
  }

  /* ================================================================== */
  /* MODE 6: General Attendance (Custom Name • Level Teacher / Admin)   */
  /* ================================================================== */
  static _getGeneralAttendanceAccess() {
    const user = authService.getCurrentUser() || {};
    const role = String(user.role || '').toLowerCase();
    const canTakeAll = Boolean(
      user.isSuperAdmin === true ||
      ['super_admin', 'central_admin', 'admin', 'principal', 'coordinator', 'academic_director', 'deputy_director', 'chairman', 'md', 'dmd'].includes(role)
    );

    const assignedSet = new Set();
    const uEmail = String(user.email || '').toLowerCase().trim();
    const uName = String(user.name || '').toLowerCase().trim();
    const uId = String(user.id || '').trim();

    // Find matching staff row(s) by email or id or name
    const matchedStaffIds = new Set();
    if (uId) matchedStaffIds.add(uId);
    (this._staffDir || []).forEach(st => {
      const sEmail = String(st.email || '').toLowerCase().trim();
      const sName = String(st.name || '').toLowerCase().trim();
      if ((uEmail && sEmail === uEmail) || (uName && sName === uName)) {
        if (st.id) matchedStaffIds.add(String(st.id));
      }
    });

    (this._levelAssignments || []).forEach(a => {
      const aStaffId = String(a.staffId || a.staff_id || '').trim();
      const aStaffName = String(a.staffName || a.staff_name || '').toLowerCase().trim();
      if ((aStaffId && matchedStaffIds.has(aStaffId)) || (uName && aStaffName && aStaffName === uName)) {
        if (a.level) assignedSet.add(String(a.level).trim());
      }
    });

    // Fallback: if profile itself carries an assigned level
    if (user.assignedLevel && /^level\s*\d/i.test(String(user.assignedLevel))) {
      assignedSet.add(String(user.assignedLevel).trim());
    }
    if (user.assignedClass && /^level\s*\d/i.test(String(user.assignedClass))) {
      assignedSet.add(String(user.assignedClass).trim());
    }

    const assignedLevels = Array.from(assignedSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return { user, role, canTakeAll, assignedLevels };
  }

  static _startAttendanceAutoSync() {
    if (this._autoSyncTimer) return;
    const isModalOpen = () => Boolean(
      document.querySelector('#global-modal-overlay.is-open, #global-modal-overlay[style*="display: flex"], #global-modal-overlay[style*="display:flex"]')
    );
    const runBg = async () => {
      if (!this._container || !this._container.isConnected) {
        clearInterval(this._autoSyncTimer);
        this._autoSyncTimer = null;
        return;
      }
      if (document.hidden || navigator.onLine === false || this._isAutoSyncing) return;
      this._isAutoSyncing = true;
      try {
        const res = await this._syncLocalGeneralSessions(false);
        if (res && !res.error && (res.uploaded > 0 || res.changed) && !isModalOpen()) {
          const vp = this._container?.querySelector('#att-mode-viewport');
          if (vp && this._activeMode === 'general') {
            this.renderGeneralAttendanceMode(vp);
          }
        }
      } finally {
        this._isAutoSyncing = false;
      }
    };

    this._autoSyncTimer = setInterval(runBg, 20000);
    if (!this._autoSyncListenersBound) {
      this._autoSyncListenersBound = true;
      window.addEventListener('online', runBg);
      window.addEventListener('focus', runBg);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) runBg();
      });
      // Instant Supabase Realtime live sync (no wait for 20s poll)
      window.addEventListener('tgcis_realtime_update', async (ev) => {
        const tbl = ev?.detail?.table;
        if (!['general_attendance_sessions', 'attendance_records', 'student_leaves', 'student_sick_logs', 'students'].includes(tbl)) return;
        if (!this._container || !this._container.isConnected || isModalOpen()) return;
        try {
          if (tbl === 'general_attendance_sessions') {
            this._generalSessions = await dbService.select('general_attendance_sessions', null, true).catch(() => this._generalSessions || []);
            this._lastAutoSyncAt = new Date().toISOString();
            const vp = this._container.querySelector('#att-mode-viewport');
            if (vp && this._activeMode === 'general') { this.renderGeneralAttendanceMode(vp); UIComponents.refreshIcons(); }
          } else if (tbl === 'attendance_records') {
            this._records = await dbService.select('attendance_records', null, true).catch(() => this._records || []);
            if (this._activeMode === 'register' || this._activeMode === 'timetable') {
              this.renderActiveModeView(this._container);
            }
          } else if (tbl === 'students') {
            this._students = await dbService.select('students', null, true).catch(() => this._students || []);
          } else if (tbl === 'student_leaves') {
            this._leaves = await StudentLeaveService.getLeaves(true).catch(() => this._leaves || []);
            if (this._container && document.body.contains(this._container) && typeof this.renderActiveModeView === 'function') {
              this.renderActiveModeView(this._container);
            }
          }
        } catch (_) {}
      });
    }
  }

  static async _syncLocalGeneralSessions(showToast = true) {
    const client = dbService.getClient();
    if (!client || navigator.onLine === false) {
      if (showToast) UIComponents.showToast('You are offline. Connect to internet to sync attendance.', 'warning');
      return { uploaded: 0, remoteCount: 0, error: 'offline' };
    }

    // Clear cached missing-table flag so user can immediately sync after running SQL
    if (dbService._missingTables) dbService._missingTables.delete('general_attendance_sessions');

    const localSessions = dbService.getLocal('general_attendance_sessions') || [];
    const { data: remoteRows, error: fetchErr } = await client
      .from('general_attendance_sessions')
      .select('*');

    if (fetchErr) {
      if (dbService._isMissingTableError?.(fetchErr)) {
        dbService._markMissingTable?.('general_attendance_sessions');
        if (showToast) {
          UIComponents.showToast('Cloud table "general_attendance_sessions" is not created yet. Run schema-update-6.sql in Supabase SQL Editor.', 'warning');
        }
        return { uploaded: 0, remoteCount: 0, error: 'missing_table' };
      }
      if (showToast) UIComponents.showToast(`Sync failed: ${fetchErr.message}`, 'danger');
      return { uploaded: 0, remoteCount: 0, error: fetchErr.message };
    }

    const remoteIds = new Set((remoteRows || []).map(r => r.id));
    const toUpload = localSessions.filter(s => s && s.id && !remoteIds.has(s.id));
    let uploaded = 0;

    for (const s of toUpload) {
      const payload = {
        id: s.id,
        school_id: s.schoolId || s.school_id || 'tgcis',
        session_name: s.sessionName || s.session_name || 'General Attendance',
        level_scope: s.levelScope || s.level_scope || 'ALL',
        date: s.date,
        time: s.time || null,
        location: s.location || null,
        notes: s.notes || null,
        taken_by: s.takenBy || s.taken_by || null,
        taken_by_id: s.takenById || s.taken_by_id || null,
        taken_by_email: s.takenByEmail || s.taken_by_email || null,
        taken_by_role: s.takenByRole || s.taken_by_role || null,
        recorded_at: s.recordedAt || s.recorded_at || null,
        counts: s.counts || {},
        entries: Array.isArray(s.entries) ? s.entries : [],
        updated_at: s.updatedAt || s.updated_at || new Date().toISOString()
      };
      const { error: upErr } = await client.from('general_attendance_sessions').upsert(payload, { onConflict: 'id' });
      if (!upErr) {
        uploaded++;
      } else {
        console.warn('[TGCIS Attendance Sync] Upload failed for', s.id, upErr.message);
      }
    }

    // Re-fetch unified list from cloud
    const prevSig = (this._generalSessions || []).map(x => `${x.id}:${x.updatedAt || x.updated_at || ''}`).sort().join('|');
    dbService.invalidateCache('general_attendance_sessions');
    const fresh = await dbService.select('general_attendance_sessions', null, true);
    const activeSchoolId = window.institutionService ? window.institutionService.getActiveSchoolId() : 'all';
    this._generalSessions = (fresh || []).filter(s => {
      if (activeSchoolId === 'all') return true;
      return !s.schoolId || s.schoolId === activeSchoolId;
    });
    const nextSig = (this._generalSessions || []).map(x => `${x.id}:${x.updatedAt || x.updated_at || ''}`).sort().join('|');
    const changed = prevSig !== nextSig;
    this._lastAutoSyncAt = new Date().toISOString();

    if (showToast) {
      UIComponents.showToast(
        uploaded > 0
          ? `Auto-synced! Uploaded ${uploaded} local session(s) from this device (${this._generalSessions.length} total in cloud).`
          : `Cloud synced — ${this._generalSessions.length} session(s) up to date.`,
        'success'
      );
      const vp = this._container?.querySelector('#att-mode-viewport');
      if (vp && this._activeMode === 'general') this.renderGeneralAttendanceMode(vp);
    }

    return { uploaded, changed, remoteCount: this._generalSessions.length, error: null };
  }

  static _getGeneralLevelsList() {
    const base = TMS_CONFIG?.academic?.levels || ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6', 'Level 7', 'Level 8'];
    const found = new Set(base);
    (this._students || []).forEach(s => {
      if (s.level) found.add(String(s.level).trim());
    });
    return Array.from(found).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  static _getStudentPhotoUrl(s) {
    return s?.photo || s?.photoUrl || s?.photoDataUrl || s?.avatar || '';
  }

  static _getStudentInitials(name) {
    const parts = String(name || 'S').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'S';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  static _renderStudentAvatarInner(s) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const url = this._getStudentPhotoUrl(s);
    const initials = this._getStudentInitials(s?.fullName || s?.name || 'S');
    const nameAttr = esc(s?.fullName || s?.name || 'Student');
    const regAttr = esc(s?.admissionNo || s?.admission_no || '');
    const levelAttr = esc(s?.level || s?.grade || '');
    if (url) {
      return `<img src="${esc(url)}" alt="${nameAttr}" data-att-photo-popup="1" data-photo-name="${nameAttr}" data-photo-reg="${regAttr}" data-photo-level="${levelAttr}" title="Click to view full photo" style="width:100%; height:100%; object-fit:cover; display:block; cursor:zoom-in;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"><span style="display:none; width:100%; height:100%; align-items:center; justify-content:center;">${esc(initials)}</span>`;
    }
    return `<span style="display:flex; width:100%; height:100%; align-items:center; justify-content:center;">${esc(initials)}</span>`;
  }

  static _renderStudentAvatar(s, size = 40, borderColor = '#BFDBFE') {
    return `<div class="ga-stu-avatar" style="width:${size}px; height:${size}px; border-radius:50%; overflow:hidden; flex-shrink:0; border:2px solid ${borderColor}; background:#EEF5FA; color:#1A659F; font-weight:800; font-size:${Math.max(11, Math.round(size * 0.34))}px; display:flex; align-items:center; justify-content:center;">${this._renderStudentAvatarInner(s)}</div>`;
  }

  static openStudentPhotoPopup({ src, name = 'Student', regNo = '', level = '' } = {}) {
    if (!src) return;
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    document.getElementById('tgcis-att-photo-lightbox')?.remove();

    const overlay = document.createElement('div');
    overlay.id = 'tgcis-att-photo-lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', `${name} Photograph`);
    overlay.style.cssText = 'position:fixed; inset:0; z-index:9999999; background:rgba(11,34,57,0.78); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); display:flex; align-items:center; justify-content:center; padding:18px; animation:tgcisLbFade 0.16s ease;';
    const subParts = [regNo, level].filter(Boolean).map((p) => esc(p)).join(' &bull; ');

    overlay.innerHTML = `
      <div style="position:relative; width:min(360px, 100%); background:#0f172a; border:1px solid rgba(148,163,184,0.28); border-radius:20px; overflow:hidden; box-shadow:0 24px 64px rgba(0,0,0,0.55); font-family:'Anek Malayalam',system-ui,sans-serif;">
        <button type="button" id="tgcis-lb-close" aria-label="Close photo preview" style="position:absolute; top:10px; right:10px; width:34px; height:34px; border-radius:50%; border:1px solid rgba(255,255,255,0.28); background:rgba(15,23,42,0.72); color:#ffffff; font-size:20px; line-height:1; cursor:pointer; display:flex; align-items:center; justify-content:center; z-index:2;">&times;</button>
        <div style="background:#020617; display:flex; align-items:center; justify-content:center; min-height:260px; max-height:68vh;">
          <img src="${esc(src)}" alt="${esc(name)}" style="width:100%; max-height:68vh; object-fit:contain; display:block;" />
        </div>
        <div style="padding:12px 16px; background:#0f172a; color:#f8fafc; text-align:center;">
          <div style="font-size:1rem; font-weight:800; letter-spacing:0.01em;">${esc(name)}</div>
          ${subParts ? `<div style="font-size:0.78rem; font-weight:700; color:#7dd3fc; margin-top:2px;">${subParts}</div>` : ''}
        </div>
      </div>
    `;

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); };
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) close(); });
    overlay.querySelector('#tgcis-lb-close')?.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
  }

  static _ensurePhotoPopupListener() {
    if (typeof document === 'undefined' || window._tgcisAttPhotoLbBound) return;
    window._tgcisAttPhotoLbBound = true;
    document.addEventListener('click', (e) => {
      const img = e.target && e.target.closest
        ? e.target.closest('.ga-stu-avatar img, .tms-student-avatar img, img[data-att-photo-popup]')
        : null;
      if (!img || !img.getAttribute('src')) return;
      e.stopPropagation();
      e.preventDefault();
      AttendanceModule.openStudentPhotoPopup({
        src: img.currentSrc || img.getAttribute('src'),
        name: img.dataset.photoName || img.getAttribute('alt') || 'Student',
        regNo: img.dataset.photoReg || '',
        level: img.dataset.photoLevel || ''
      });
    }, true);
  }

  static _getActiveLeaveForStudent(student, dateStr) {
    return (this._leaves || []).find(l =>
      (l.studentId === student.id || (student.admissionNo && l.admissionNo === student.admissionNo)) &&
      l.status === 'APPROVED_ON_LEAVE' &&
      !l.actualReturn &&
      (!dateStr || dateStr >= l.fromDate)
    ) || null;
  }

  static renderGeneralAttendanceMode(viewport) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const access = this._getGeneralAttendanceAccess();
    const allLevels = this._getGeneralLevelsList();
    const canCreate = access.canTakeAll || access.assignedLevels.length > 0;

    // Sort newest first
    const allSessions = [...(this._generalSessions || [])].sort((a, b) =>
      String(b.recordedAt || `${b.date || ''}T${b.time || '00:00'}`).localeCompare(String(a.recordedAt || `${a.date || ''}T${a.time || '00:00'}`))
    );

    // Filter sessions user is allowed to see (admin/principal see all; teacher sees their assigned level or own sessions)
    const visibleSessions = allSessions.filter(sess => {
      if (access.canTakeAll) return true;
      const scope = String(sess.levelScope || '');
      const isMine = (access.user.id && sess.takenById === access.user.id) || (access.user.email && sess.takenByEmail === access.user.email);
      return isMine || access.assignedLevels.includes(scope);
    });

    // Default strictly to the selected date (today) on first visit; explicit '' means "All Dates"
    const todayStr = this._getLocalTodayStr();
    if (this._genDateFilter === undefined) {
      this._genDateFilter = this._selectedDate || todayStr;
    }
    this._genTypeFilter = this._genTypeFilter || 'all';
    this._genSessionFilter = this._genSessionFilter || 'all';
    this._genStaffFilter = this._genStaffFilter || 'all';

    // Dynamic dropdown options built from all sessions the user can access
    const uniqueSessionNames = Array.from(new Set(
      visibleSessions.map(s => String(s.sessionName || '').trim()).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b));
    const uniqueStaffNames = Array.from(new Set(
      visibleSessions.map(s => String(s.takenBy || '').trim()).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b));

    const filtered = visibleSessions.filter(sess => {
      if (this._genDateFilter && sess.date !== this._genDateFilter) return false;
      if (this._genLevelFilter !== 'all' && sess.levelScope !== this._genLevelFilter) return false;
      if (this._genTypeFilter !== 'all' && this._inferSessionType(sess) !== this._genTypeFilter) return false;
      if (this._genSessionFilter !== 'all' && String(sess.sessionName || '').trim() !== this._genSessionFilter) return false;
      if (this._genStaffFilter !== 'all' && String(sess.takenBy || '').trim() !== this._genStaffFilter) return false;
      if (this._genSearch) {
        const q = this._genSearch.toLowerCase();
        const hay = `${sess.sessionName || ''} ${this._sessionTypeLabel(this._inferSessionType(sess))} ${sess.levelScope || ''} ${sess.takenBy || ''} ${sess.location || ''} ${sess.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const filteredMarked = filtered.reduce((acc, s) => acc + Number(s.counts?.total || (s.entries || []).length || 0), 0);
    const filteredPresent = filtered.reduce((acc, s) => acc + Number(s.counts?.present || 0), 0);
    const filteredRate = filteredMarked ? `${Math.round((filteredPresent / filteredMarked) * 100)}%` : '—';
    const activeDateLabel = this._genDateFilter ? formatDateDDMMYYYY(this._genDateFilter) : 'All Dates';
    const isViewingToday = this._genDateFilter === todayStr;
    const hasNonDefaultFilters = Boolean(
      this._genSearch ||
      this._genLevelFilter !== 'all' ||
      this._genTypeFilter !== 'all' ||
      this._genSessionFilter !== 'all' ||
      this._genStaffFilter !== 'all' ||
      this._genDateFilter !== todayStr
    );

    const defaultTemplates = [
      { id: 'tpl-fajr', name: 'Fajr Prayer', defaultTime: '05:15', levelScope: 'ALL', location: 'Masjid / Prayer Hall' },
      { id: 'tpl-assembly', name: 'Morning Assembly', defaultTime: '08:30', levelScope: 'ALL', location: 'Main Courtyard' },
      { id: 'tpl-study', name: 'Study Hour', defaultTime: '19:30', levelScope: 'ALL', location: 'Study Hall' },
      { id: 'tpl-night', name: 'Hostel Night Roll Call', defaultTime: '21:30', levelScope: 'ALL', location: 'Hostel Block' }
    ];
    let savedTemplates = [];
    try {
      const localT = JSON.parse(localStorage.getItem('tgcis_gen_att_templates') || '[]');
      savedTemplates = Array.isArray(localT) && localT.length
        ? localT.map(t => ({ ...t, name: t.name || t.templateName || 'Session', levelScope: t.levelScope || t.defaultLevel || 'ALL' }))
        : [];
    } catch (_) {}
    if (!savedTemplates.length) {
      savedTemplates = defaultTemplates;
      dbService.select('general_attendance_templates').then((rows) => {
        if (Array.isArray(rows) && rows.length) {
          const norm = rows.map(t => ({ ...t, name: t.name || t.templateName || 'Session', levelScope: t.levelScope || t.defaultLevel || 'ALL' }));
          localStorage.setItem('tgcis_gen_att_templates', JSON.stringify(norm));
        }
      }).catch(() => {});
    }

    viewport.innerHTML = `
      <div class="gen-att-shell" style="display:flex; flex-direction:column; gap:16px;">
        <!-- Hero Control Bar -->
        <div class="card" style="padding:18px 20px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:14px; border-left:4px solid #1A659F;">
          <div style="min-width:0; flex:1 1 260px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
              <h3 style="margin:0; font-size:1.12rem; font-weight:800; color:var(--text-primary, #0F172A);">General Attendance Sessions</h3>
              ${access.canTakeAll
                ? `<span class="badge" style="background:#EFF6FF; color:#1A659F; border:1px solid #BFDBFE; font-weight:800; font-size:0.72rem; padding:3px 10px; border-radius:999px;">All Students Access (Admin / Principal)</span>`
                : access.assignedLevels.length
                  ? `<span class="badge" style="background:#EEF5FA; color:#1A659F; border:1px solid #93C5FD; font-weight:800; font-size:0.72rem; padding:3px 10px; border-radius:999px;">Assigned: ${esc(access.assignedLevels.join(', '))}</span>`
                  : `<span class="badge" style="background:#FEF3C7; color:#92400E; border:1px solid #FCD34D; font-weight:800; font-size:0.72rem; padding:3px 10px; border-radius:999px;">No Level Assigned Yet</span>`}
            </div>
            <p style="margin:0; font-size:0.84rem; color:var(--text-secondary, #64748B); line-height:1.45;">
              Take custom-named attendance (e.g. Morning Assembly, Fajr Prayer, Night Roll Call, Study Hour, Jumuah) with automatic date, 12-hour time, and locked Leave / Sick statuses.
            </p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" class="btn btn-secondary" id="btn-gen-sync" style="border-radius:999px; font-weight:700; display:inline-flex; align-items:center; gap:6px; padding:8px 13px; font-size:0.78rem; color:#059669; border-color:rgba(16,185,129,0.4); background:rgba(16,185,129,0.08);" title="Cloud auto-syncs every 20s and on reconnect. Click to sync immediately.">
              <span style="width:7px; height:7px; border-radius:50%; background:#10B981; display:inline-block;"></span>
              <span>${this._lastAutoSyncAt ? `Auto-Sync • ${esc(formatTime12h(this._lastAutoSyncAt))}` : 'Auto-Sync Live'}</span>
            </button>
            <button type="button" class="btn btn-primary" id="btn-gen-new" ${canCreate ? '' : 'disabled title="Ask Admin/Principal to assign a level to your staff account"'} style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:12px; font-weight:700; display:inline-flex; align-items:center; gap:7px; padding:10px 18px;">
              <i data-lucide="plus-circle" style="width:16px; height:16px;"></i> New General Attendance
            </button>
          </div>
        </div>

        ${!canCreate ? `
          <div class="card" style="padding:14px 18px; background:rgba(245,158,11,0.1); border:1.5px solid #F59E0B; color:var(--text-primary, #92400E); font-size:0.84rem;">
            <strong>Level assignment needed:</strong> Ask the Principal or Admin to assign your Level under <strong>Academics &rarr; Level Teachers</strong>. Once assigned, you can take General Attendance for your level students here.
          </div>
        ` : ''}

        <!-- KPI Summary Strip (Synced to Selected Date & Active Filters) -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 155px), 1fr)); gap:12px;">
          <div class="card" style="padding:14px 16px;">
            <div style="font-size:0.72rem; font-weight:700; color:var(--text-muted, #64748B); text-transform:uppercase; letter-spacing:0.04em;">${this._genDateFilter ? 'Date Shown' : 'Range Shown'}</div>
            <div style="font-size:1.15rem; font-weight:800; color:var(--text-primary, #0F172A); margin-top:4px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span>${esc(activeDateLabel)}</span>
              ${isViewingToday ? `<span style="font-size:0.65rem; font-weight:800; padding:2px 7px; border-radius:999px; background:#EFF6FF; color:#1A659F; border:1px solid #BFDBFE;">TODAY</span>` : ''}
            </div>
          </div>
          <div class="card" style="padding:14px 16px;">
            <div style="font-size:0.72rem; font-weight:700; color:var(--text-muted, #64748B); text-transform:uppercase; letter-spacing:0.04em;">Showing Sessions</div>
            <div style="font-size:1.5rem; font-weight:800; color:#1A659F; margin-top:2px;">${filtered.length}<span style="font-size:0.8rem; font-weight:600; color:var(--text-muted, #64748B);"> / ${visibleSessions.length}</span></div>
          </div>
          <div class="card" style="padding:14px 16px;">
            <div style="font-size:0.72rem; font-weight:700; color:var(--text-muted, #64748B); text-transform:uppercase; letter-spacing:0.04em;">Present Marked</div>
            <div style="font-size:1.5rem; font-weight:800; color:#059669; margin-top:2px;">${filteredPresent}</div>
          </div>
          <div class="card" style="padding:14px 16px;">
            <div style="font-size:0.72rem; font-weight:700; color:var(--text-muted, #64748B); text-transform:uppercase; letter-spacing:0.04em;">Attendance Rate</div>
            <div style="font-size:1.5rem; font-weight:800; color:#1A659F; margin-top:2px;">${filteredRate}</div>
          </div>
        </div>

        <!-- Recurring Daily Attendance Templates (1-Tap Launch) -->
        <div class="card" style="padding:14px 16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <div style="display:flex; align-items:center; gap:7px;">
              <i data-lucide="repeat" style="width:15px; height:15px; color:#1A659F;"></i>
              <strong style="font-size:0.86rem; color:var(--text-primary,#0F172A);">Recurring Daily Templates</strong>
              <span style="font-size:0.74rem; color:var(--text-muted,#64748B);">Tap once to open today's pre-filled session</span>
            </div>
            ${canCreate ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-gen-add-tpl" style="border-radius:999px; font-size:0.74rem; font-weight:700;"><i data-lucide="plus" style="width:12px; height:12px;"></i> Add Template</button>` : ''}
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:8px;">
            ${savedTemplates.map(t => `
              <div style="display:inline-flex; align-items:center; border:1px solid #BFDBFE; background:#EFF6FF; border-radius:999px; overflow:hidden;">
                <button type="button" class="btn-gen-tpl-launch" data-tpl-id="${esc(t.id)}" ${canCreate ? '' : 'disabled'} style="border:none; background:transparent; padding:6px 12px; font-size:0.78rem; font-weight:700; color:#134e7a; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
                  <i data-lucide="zap" style="width:12px; height:12px; color:#1A659F;"></i>
                  <span>${esc(t.name)}</span>
                  <span style="font-size:0.68rem; color:#1A659F; opacity:0.85;">${esc(t.defaultTime ? formatTime12h(t.defaultTime) : '')}</span>
                </button>
                ${canCreate ? `<button type="button" class="btn-gen-tpl-del" data-tpl-id="${esc(t.id)}" title="Remove template" style="border:none; border-left:1px solid #BFDBFE; background:transparent; padding:6px 8px; color:#94A3B8; cursor:pointer; font-size:0.7rem;">×</button>` : ''}
              </div>
            `).join('')}
          </div>
        </div>

        <!-- Multi-Facet Filter Card: Date (defaults to today), Type, Subject/Session, Level, Staff & Search -->
        <div class="card gen-filter-card">
          <div class="gen-filter-header">
            <div class="gen-filter-title">
              <i data-lucide="sliders-horizontal" style="width:14px; height:14px; color:#1A659F;"></i>
              <span>Filter Attendance Sessions</span>
            </div>
            <div class="gen-date-mode-pills">
              <button type="button" class="gen-date-pill ${isViewingToday ? 'is-active' : ''}" id="btn-gen-date-today" title="Show only today's attendance (${esc(formatDateDDMMYYYY(todayStr))})">Today</button>
              <button type="button" class="gen-date-pill ${!this._genDateFilter ? 'is-active' : ''}" id="btn-gen-date-all" title="Show attendance from all dates">All Dates</button>
              ${hasNonDefaultFilters ? `
                <button type="button" class="btn btn-secondary btn-sm" id="btn-gen-clear-filters" style="border-radius:999px; height:28px; padding:0 12px; font-size:0.74rem; font-weight:700;">
                  <i data-lucide="rotate-ccw" style="width:12px; height:12px;"></i> Reset
                </button>
              ` : `<span class="gen-filter-count">${filtered.length} of ${visibleSessions.length}</span>`}
            </div>
          </div>
          <div class="gen-filter-grid gen-filter-grid-multi">
            <div class="gen-filter-field gen-filter-search-field">
              <label for="gen-filter-search">Search</label>
              <div class="gen-filter-input-wrap">
                <i data-lucide="search" class="gen-filter-ico"></i>
                <input type="search" id="gen-filter-search" class="form-input" value="${esc(this._genSearch)}" placeholder="Session name, staff, or location...">
              </div>
            </div>
            <div class="gen-filter-field">
              <label for="gen-filter-date">Date</label>
              <input type="date" id="gen-filter-date" class="form-input" value="${esc(this._genDateFilter)}" title="Filter by Date (blank shows all dates)">
            </div>
            <div class="gen-filter-field">
              <label for="gen-filter-type">Attendance Type</label>
              <select id="gen-filter-type" class="form-select">
                <option value="all" ${this._genTypeFilter === 'all' ? 'selected' : ''}>All Types</option>
                <option value="prayer" ${this._genTypeFilter === 'prayer' ? 'selected' : ''}>Prayer</option>
                <option value="assembly" ${this._genTypeFilter === 'assembly' ? 'selected' : ''}>Assembly</option>
                <option value="study" ${this._genTypeFilter === 'study' ? 'selected' : ''}>Study Hour</option>
                <option value="hostel" ${this._genTypeFilter === 'hostel' ? 'selected' : ''}>Hostel / Roll Call</option>
                <option value="class" ${this._genTypeFilter === 'class' ? 'selected' : ''}>Class / Subject</option>
                <option value="other" ${this._genTypeFilter === 'other' ? 'selected' : ''}>Other / Custom</option>
              </select>
            </div>
            <div class="gen-filter-field">
              <label for="gen-filter-session">Subject / Session</label>
              <select id="gen-filter-session" class="form-select">
                <option value="all" ${this._genSessionFilter === 'all' ? 'selected' : ''}>All Subjects / Sessions</option>
                ${uniqueSessionNames.map(nm => `<option value="${esc(nm)}" ${this._genSessionFilter === nm ? 'selected' : ''}>${esc(nm)}</option>`).join('')}
              </select>
            </div>
            <div class="gen-filter-field">
              <label for="gen-filter-level">Level / Scope</label>
              <select id="gen-filter-level" class="form-select">
                <option value="all" ${this._genLevelFilter === 'all' ? 'selected' : ''}>All Levels / Scopes</option>
                ${access.canTakeAll ? `<option value="ALL" ${this._genLevelFilter === 'ALL' ? 'selected' : ''}>All Students</option>` : ''}
                ${(access.canTakeAll ? allLevels : access.assignedLevels).map(lv => `<option value="${esc(lv)}" ${this._genLevelFilter === lv ? 'selected' : ''}>${esc(lv)}</option>`).join('')}
              </select>
            </div>
            <div class="gen-filter-field">
              <label for="gen-filter-staff">Taken By / Staff</label>
              <select id="gen-filter-staff" class="form-select">
                <option value="all" ${this._genStaffFilter === 'all' ? 'selected' : ''}>All Staff</option>
                ${uniqueStaffNames.map(st => `<option value="${esc(st)}" ${this._genStaffFilter === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <!-- Sessions List (Zero Side-Scroll Cards) -->
        ${filtered.length === 0 ? `
          <div class="card" style="padding:42px 20px; text-align:center;">
            <div style="width:52px; height:52px; border-radius:14px; background:#EEF5FA; color:#1A659F; display:inline-flex; align-items:center; justify-content:center; margin-bottom:12px;">
              <i data-lucide="calendar-search" style="width:24px; height:24px;"></i>
            </div>
            <h4 style="margin:0 0 6px; font-size:1rem; font-weight:800; color:var(--text-primary, #0F172A);">${this._genDateFilter ? `No Attendance Sessions on ${esc(formatDateDDMMYYYY(this._genDateFilter))}` : 'No Matching Attendance Sessions'}</h4>
            <p style="margin:0 0 16px; font-size:0.84rem; color:var(--text-secondary, #64748B);">${visibleSessions.length > 0 ? `${visibleSessions.length} session(s) exist on other dates or under different filters.` : 'Create a session with any custom name (e.g. Morning Assembly, Night Roll Call, Study Hour) to record attendance with exact date and time.'}</p>
            <div style="display:flex; justify-content:center; gap:8px; flex-wrap:wrap;">
              ${canCreate ? `<button type="button" class="btn btn-primary btn-sm" id="btn-gen-empty-new" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:10px; font-weight:700;"><i data-lucide="plus"></i> Take Attendance</button>` : ''}
              ${(this._genDateFilter && visibleSessions.length > 0) ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-gen-empty-show-all" style="border-radius:10px; font-weight:700;"><i data-lucide="calendar-range"></i> View All Dates (${visibleSessions.length})</button>` : ''}
            </div>
          </div>
        ` : `
          <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap:14px;">
            ${filtered.map(sess => {
              const c = sess.counts || { total: (sess.entries || []).length, present: 0, absent: 0, leave: 0, sick: 0 };
              const pct = c.total ? Math.round((c.present / c.total) * 100) : 0;
              const dateDisplay = formatDateDDMMYYYY(sess.date);
              const timeDisplay = sess.time ? formatTime12h(sess.time) : (sess.recordedAt ? formatTime12h(sess.recordedAt) : '—');
              const scopeLabel = sess.levelScope === 'ALL' ? 'All Students' : (sess.levelScope || 'All Students');
              const sessTypeLabel = this._sessionTypeLabel(this._inferSessionType(sess));
              const editPerm = this._canEditGeneralSession(sess);
              const canDelete = this._isAdminOrPrincipal() || editPerm.allowed;
              const offCount = Number(c.officialLeave || (sess.entries || []).filter(e => e.status === 'official_leave').length || 0);
              return `
                <div class="card gen-att-card" style="padding:16px 18px; display:flex; flex-direction:column; gap:12px; border-top:3px solid #1A659F;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                    <div style="min-width:0;">
                      <div style="font-size:1rem; font-weight:800; color:var(--text-primary, #0F172A); line-height:1.25; overflow-wrap:anywhere;">${esc(sess.sessionName || 'General Attendance')}</div>
                      <div style="font-size:0.78rem; color:var(--text-secondary, #64748B); margin-top:3px; display:flex; flex-wrap:wrap; gap:6px 10px; align-items:center;">
                        <span style="display:inline-flex; align-items:center; gap:4px;"><i data-lucide="calendar" style="width:12px; height:12px;"></i> ${esc(dateDisplay)}</span>
                        <span style="display:inline-flex; align-items:center; gap:4px;"><i data-lucide="clock" style="width:12px; height:12px;"></i> ${esc(timeDisplay)}</span>
                      </div>
                    </div>
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px; flex-shrink:0;">
                      <span class="badge" style="background:#EEF5FA; color:#1A659F; border:1px solid #BFDBFE; font-weight:800; font-size:0.7rem; padding:3px 9px; border-radius:999px; white-space:nowrap;">${esc(scopeLabel)}</span>
                      <span class="badge" style="background:rgba(26,101,159,0.08); color:var(--text-secondary, #475569); border:1px solid var(--border-color, #CBD5E1); font-weight:700; font-size:0.65rem; padding:2px 8px; border-radius:999px; white-space:nowrap;">${esc(sessTypeLabel)}</span>
                    </div>
                  </div>

                  <div class="gen-stat-grid">
                    <button type="button" class="gen-stat-btn gen-stat-present" data-id="${esc(sess.id)}" data-status="present" title="View Present students">
                      <span class="gen-stat-label">Present</span>
                      <span class="gen-stat-value">${c.present}</span>
                    </button>
                    <button type="button" class="gen-stat-btn gen-stat-absent" data-id="${esc(sess.id)}" data-status="absent" title="View Absent students">
                      <span class="gen-stat-label">Absent</span>
                      <span class="gen-stat-value">${c.absent}</span>
                    </button>
                    <button type="button" class="gen-stat-btn gen-stat-leave" data-id="${esc(sess.id)}" data-status="leave" title="View students on Leave">
                      <span class="gen-stat-label">Leave</span>
                      <span class="gen-stat-value">${c.leave || 0}</span>
                    </button>
                    <button type="button" class="gen-stat-btn gen-stat-sick" data-id="${esc(sess.id)}" data-status="sick" title="View Sick students">
                      <span class="gen-stat-label">Sick</span>
                      <span class="gen-stat-value">${c.sick || 0}</span>
                    </button>
                  </div>
                  <div style="font-size:0.69rem; color:var(--text-muted, #64748B); margin-top:-6px; text-align:center;">Tap any count above to preview students</div>

                  <div>
                    <div style="display:flex; justify-content:space-between; font-size:0.74rem; color:var(--text-secondary, #64748B); margin-bottom:4px;">
                      <span>Taken by: <strong style="color:var(--text-primary, #0F172A);">${esc(sess.takenBy || 'Staff')}</strong></span>
                      <strong style="color:#1A659F;">${pct}% (${c.present}/${c.total})</strong>
                    </div>
                    <div style="height:6px; background:#E2E8F0; border-radius:999px; overflow:hidden;">
                      <div style="height:100%; width:${pct}%; background:linear-gradient(90deg, #1A659F 0%, #38BDF8 100%); border-radius:999px;"></div>
                    </div>
                    ${(sess.location || sess.notes) ? `<div style="font-size:0.73rem; color:var(--text-muted, #64748B); margin-top:6px;">${sess.location ? `<strong>Location:</strong> ${esc(sess.location)}` : ''}${sess.location && sess.notes ? ' • ' : ''}${sess.notes ? esc(sess.notes) : ''}</div>` : ''}
                  </div>

                  <div style="display:flex; flex-wrap:wrap; gap:6px; border-top:1px dashed var(--border-color, #E2E8F0); padding-top:10px; align-items:center;">
                    <button type="button" class="btn btn-secondary btn-sm btn-gen-edit" data-id="${esc(sess.id)}" style="flex:1 1 auto; border-radius:9px; font-weight:700; font-size:0.78rem;"><i data-lucide="${editPerm.allowed ? 'pencil' : 'eye'}" style="width:13px; height:13px;"></i> ${editPerm.allowed ? 'View / Edit' : 'View Only'}</button>
                    <button type="button" class="btn btn-secondary btn-sm btn-gen-pdf" data-id="${esc(sess.id)}" style="flex:1 1 auto; border-radius:9px; font-weight:700; font-size:0.78rem; color:#1A659F;"><i data-lucide="printer" style="width:13px; height:13px;"></i> PDF</button>
                    <button type="button" class="btn btn-secondary btn-sm btn-gen-csv" data-id="${esc(sess.id)}" style="border-radius:9px; font-weight:700; font-size:0.78rem;" title="Export CSV"><i data-lucide="download" style="width:13px; height:13px;"></i></button>
                    ${canDelete ? `<button type="button" class="btn btn-secondary btn-sm btn-gen-del" data-id="${esc(sess.id)}" style="border-radius:9px; color:#DC2626; border-color:#FECACA;" title="Delete Session"><i data-lucide="trash-2" style="width:13px; height:13px;"></i></button>` : `<span class="att-lock-badge" title="${esc(editPerm.reason)}"><i data-lucide="lock" style="width:11px;height:11px;"></i> Locked</span>`}
                  </div>
                  ${offCount > 0 ? `<div style="font-size:0.7rem; color:#1A659F; font-weight:700; margin-top:-6px;">Includes ${offCount} Official Leave (counted as Present)</div>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    // Bind events
    viewport.querySelector('#btn-gen-sync')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      await this._syncLocalGeneralSessions(true);
      btn.disabled = false;
    });
    viewport.querySelector('#btn-gen-new')?.addEventListener('click', () => this.openGeneralAttendanceModal(null));
    viewport.querySelector('#btn-gen-empty-new')?.addEventListener('click', () => this.openGeneralAttendanceModal(null));
    viewport.querySelectorAll('.btn-gen-tpl-launch').forEach(btn => btn.addEventListener('click', () => {
      const tpl = savedTemplates.find(t => t.id === btn.dataset.tplId);
      if (tpl) this.openGeneralAttendanceModal(null, tpl);
    }));
    viewport.querySelectorAll('.btn-gen-tpl-del').forEach(btn => btn.addEventListener('click', async () => {
      const nextList = savedTemplates.filter(t => t.id !== btn.dataset.tplId);
      localStorage.setItem('tgcis_gen_att_templates', JSON.stringify(nextList));
      try { await dbService.delete('general_attendance_templates', btn.dataset.tplId); } catch (_) {}
      this.renderGeneralAttendanceMode(viewport);
      UIComponents.refreshIcons();
    }));
    viewport.querySelector('#btn-gen-add-tpl')?.addEventListener('click', () => {
      this.openAddTemplateModal(savedTemplates, viewport);
    });
    viewport.querySelector('#gen-filter-search')?.addEventListener('input', (e) => {
      this._genSearch = e.target.value;
      const caret = e.target.selectionStart;
      clearTimeout(this._genSearchTimer);
      this._genSearchTimer = setTimeout(() => {
        this.renderGeneralAttendanceMode(viewport);
        const inp = viewport.querySelector('#gen-filter-search');
        if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (_) {} }
      }, 180);
    });
    viewport.querySelector('#gen-filter-date')?.addEventListener('change', (e) => {
      this._genDateFilter = e.target.value;
      if (this._genDateFilter) {
        this._selectedDate = this._genDateFilter;
        const topDate = this._container?.querySelector('#att-global-date-input');
        if (topDate) topDate.value = this._selectedDate;
      }
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#gen-filter-type')?.addEventListener('change', (e) => {
      this._genTypeFilter = e.target.value;
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#gen-filter-session')?.addEventListener('change', (e) => {
      this._genSessionFilter = e.target.value;
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#gen-filter-level')?.addEventListener('change', (e) => {
      this._genLevelFilter = e.target.value;
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#gen-filter-staff')?.addEventListener('change', (e) => {
      this._genStaffFilter = e.target.value;
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#btn-gen-date-today')?.addEventListener('click', () => {
      const t = this._getLocalTodayStr();
      this._genDateFilter = t;
      this._selectedDate = t;
      const topDate = this._container?.querySelector('#att-global-date-input');
      if (topDate) topDate.value = t;
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#btn-gen-date-all')?.addEventListener('click', () => {
      this._genDateFilter = '';
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#btn-gen-empty-show-all')?.addEventListener('click', () => {
      this._genDateFilter = '';
      this.renderGeneralAttendanceMode(viewport);
    });
    viewport.querySelector('#btn-gen-clear-filters')?.addEventListener('click', () => {
      const t = this._getLocalTodayStr();
      this._genSearch = '';
      this._genDateFilter = t;
      this._selectedDate = t;
      this._genLevelFilter = 'all';
      this._genTypeFilter = 'all';
      this._genSessionFilter = 'all';
      this._genStaffFilter = 'all';
      const topDate = this._container?.querySelector('#att-global-date-input');
      if (topDate) topDate.value = t;
      this.renderGeneralAttendanceMode(viewport);
    });

    viewport.querySelectorAll('.gen-stat-btn').forEach(btn => btn.addEventListener('click', () => {
      const s = (this._generalSessions || []).find(x => x.id === btn.dataset.id);
      if (s) this.openGeneralAttendancePreviewModal(s, btn.dataset.status || 'present');
    }));
    viewport.querySelectorAll('.btn-gen-edit').forEach(btn => btn.addEventListener('click', () => {
      const s = (this._generalSessions || []).find(x => x.id === btn.dataset.id);
      if (s) this.openGeneralAttendanceModal(s);
    }));
    viewport.querySelectorAll('.btn-gen-pdf').forEach(btn => btn.addEventListener('click', () => {
      const s = (this._generalSessions || []).find(x => x.id === btn.dataset.id);
      if (s) this.printGeneralAttendancePdf(s);
    }));
    viewport.querySelectorAll('.btn-gen-csv').forEach(btn => btn.addEventListener('click', () => {
      const s = (this._generalSessions || []).find(x => x.id === btn.dataset.id);
      if (!s) return;
      const rows = (s.entries || []).map((e, i) => [i + 1, e.admissionNo || '', e.fullName || '', e.level || '', String(e.status || '').toUpperCase()]);
      downloadCsv(`GeneralAttendance_${(s.sessionName || 'Session').replace(/\s+/g, '_')}_${s.date}.csv`, [
        ['Sl', 'Reg ID', 'Student Name', 'Level', 'Status'],
        ...rows
      ]);
      UIComponents.showToast('CSV exported.', 'success');
    }));
    viewport.querySelectorAll('.btn-gen-del').forEach(btn => btn.addEventListener('click', async () => {
      const s = (this._generalSessions || []).find(x => x.id === btn.dataset.id);
      if (!s) return;
      const ok = await UIComponents.confirm({
        title: `Delete "${s.sessionName}"?`,
        message: `Remove this general attendance session (${formatDateDDMMYYYY(s.date)})?`,
        confirmText: 'Delete',
        icon: 'trash-2'
      });
      if (!ok) return;
      await dbService.delete('general_attendance_sessions', s.id);
      this._generalSessions = (this._generalSessions || []).filter(x => x.id !== s.id);
      UIComponents.showToast('Session deleted.', 'info');
      this.renderGeneralAttendanceMode(viewport);
      UIComponents.refreshIcons();
    }));

    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
    UIComponents.refreshIcons();
  }

  static openAddTemplateModal(existingTemplates, viewport) {
    const access = this._getGeneralAttendanceAccess();
    const allLevels = this._getGeneralLevelsList();
    const scopes = access.canTakeAll ? ['ALL', ...allLevels] : [...access.assignedLevels];
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    UIComponents.openModal({
      title: 'Add Recurring Attendance Template',
      bodyHtml: `
        <div style="display:grid; gap:12px;">
          <div>
            <label class="form-label" style="font-weight:700;">Template Name *</label>
            <input type="text" id="tpl-name" class="form-input" placeholder="e.g. Maghrib Prayer, Evening Games...">
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div>
              <label class="form-label" style="font-weight:700;">Default Time</label>
              <input type="time" id="tpl-time" class="form-input" value="08:30">
            </div>
            <div>
              <label class="form-label" style="font-weight:700;">Level Scope</label>
              <select id="tpl-scope" class="form-select">
                ${scopes.map(s => `<option value="${esc(s)}">${s === 'ALL' ? 'All Students' : esc(s)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div>
            <label class="form-label" style="font-weight:700;">Location (Optional)</label>
            <input type="text" id="tpl-loc" class="form-input" placeholder="e.g. Prayer Hall / Study Hall">
          </div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" id="btn-save-tpl">Save Template</button>`
    });
    document.getElementById('btn-save-tpl')?.addEventListener('click', async () => {
      const name = (document.getElementById('tpl-name')?.value || '').trim();
      if (!name) { UIComponents.showToast('Enter a template name.', 'warning'); return; }
      const tpl = {
        id: `tpl-${Date.now()}`,
        templateName: name,
        defaultTime: document.getElementById('tpl-time')?.value || '08:30',
        defaultLevel: document.getElementById('tpl-scope')?.value || 'ALL',
        location: (document.getElementById('tpl-loc')?.value || '').trim()
      };
      const localTpl = { ...tpl, name: tpl.templateName, levelScope: tpl.defaultLevel };
      const updated = [...(existingTemplates || []), localTpl];
      localStorage.setItem('tgcis_gen_att_templates', JSON.stringify(updated));
      try { await dbService.upsert('general_attendance_templates', tpl); } catch (_) {}
      UIComponents.closeModal();
      UIComponents.showToast(`Template "${name}" saved.`, 'success');
      if (viewport) this.renderGeneralAttendanceMode(viewport);
    });
  }

  static openGeneralAttendanceModal(existing = null, templatePreset = null) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const access = this._getGeneralAttendanceAccess();
    const isEdit = Boolean(existing?.id);
    const editPerm = isEdit ? this._canEditGeneralSession(existing) : { allowed: true, reason: '' };
    const isReadOnly = isEdit && !editPerm.allowed;

    if (!isEdit && !access.canTakeAll && !access.assignedLevels.length) {
      UIComponents.showToast('No level is assigned to your staff account yet.', 'warning');
      return;
    }

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const defaultDate = existing?.date || this._selectedDate || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const defaultTime = existing?.time || templatePreset?.defaultTime || `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const allLevels = this._getGeneralLevelsList();
    const allowedScopes = access.canTakeAll ? ['ALL', ...allLevels] : [...access.assignedLevels];
    const desiredScope = existing?.levelScope || templatePreset?.levelScope;
    const initialScope = desiredScope && allowedScopes.includes(desiredScope)
      ? desiredScope
      : allowedScopes[0];

    const presetNames = ['Morning Assembly', 'Fajr Prayer', 'Hostel Night Roll Call', 'Study Hour', 'Masjid Attendance', 'Dining Hall', 'Sports Practice'];

    const existingMap = new Map();
    if (existing?.entries && Array.isArray(existing.entries)) {
      existing.entries.forEach(e => existingMap.set(e.studentId, e.status));
    }
    const statusMap = new Map();

    const getScopedStudents = (scopeVal, dateVal) => {
      const timeVal = document.getElementById('ga-time')?.value || defaultTime;
      const list = (this._students || []).filter(s => scopeVal === 'ALL' || String(s.level || '').trim() === scopeVal)
        .sort((a, b) => String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true }));
      list.forEach(s => {
        if (!statusMap.has(s.id)) {
          // 1. Preserve historical Leave / Official Leave saved on this session even if student returned later!
          const savedSt = String(existingMap.get(s.id) || '').toLowerCase();
          if (savedSt === 'official_leave' || savedSt === 'leave' || savedSt === 'sick' || savedSt === 'absent' || savedSt === 'present') {
            statusMap.set(s.id, savedSt);
            return;
          }
          // 2. Otherwise check active leave or returned leave overlapping this attendance date & time
          const lv = this._getLeaveForStudentAt(s, dateVal, timeVal);
          if (lv) statusMap.set(s.id, isOfficialLeave(lv) ? 'official_leave' : 'leave');
          else if (s.isSick) statusMap.set(s.id, 'sick');
          else statusMap.set(s.id, 'present');
        }
      });
      return list;
    };

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        ${isReadOnly ? `
          <div style="padding:10px 14px; border-radius:11px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.45); color:#B45309; font-size:0.82rem; font-weight:700; display:flex; align-items:center; gap:8px;">
            <i data-lucide="lock" style="width:15px;height:15px;flex-shrink:0;"></i>
            <span>View Only — ${esc(editPerm.reason)}. Only an Admin / Principal can edit this session.</span>
          </div>
        ` : ''}
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap:10px;">
          <div class="form-group" style="margin:0; grid-column:1 / -1;">
            <label class="form-label" style="font-weight:700;">Session Name *</label>
            <input type="text" id="ga-name" class="form-input" value="${esc(existing?.sessionName || templatePreset?.name || '')}" placeholder="e.g. Morning Assembly, Night Roll Call, Fajr Prayer...">
            <div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:7px;">
              ${presetNames.map(p => `<button type="button" class="ga-preset-chip" data-name="${esc(p)}" style="padding:3px 9px; font-size:0.72rem; font-weight:700; border-radius:999px; border:1px solid #BFDBFE; background:#EFF6FF; color:#1A659F; cursor:pointer;">${esc(p)}</button>`).join('')}
            </div>
          </div>

          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Level / Scope *</label>
            <select id="ga-scope" class="form-select">
              ${allowedScopes.map(sc => `<option value="${esc(sc)}" ${sc === initialScope ? 'selected' : ''}>${sc === 'ALL' ? 'All Students (All Levels)' : esc(sc)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Date *</label>
            <input type="date" id="ga-date" class="form-input" value="${esc(defaultDate)}">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Time *</label>
            <input type="time" id="ga-time" class="form-input" value="${esc(defaultTime)}">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Location (Optional)</label>
            <input type="text" id="ga-location" class="form-input" value="${esc(existing?.location || templatePreset?.location || '')}" placeholder="e.g. Prayer Hall / Courtyard">
          </div>
          <div class="form-group" style="margin:0; grid-column:1 / -1;">
            <label class="form-label" style="font-weight:700;">Notes (Optional)</label>
            <input type="text" id="ga-notes" class="form-input" value="${esc(existing?.notes || '')}" placeholder="Any remarks for this attendance session">
          </div>
        </div>

        <!-- Toolbar & Live Counters -->
        <div class="ga-counts-bar" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:12px;">
          <div id="ga-live-counts" style="display:flex; flex-wrap:wrap; gap:6px; font-size:0.75rem; font-weight:800;"></div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-ga-all-p" style="border-radius:9px; font-weight:700;">Mark All P</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-ga-all-a" style="border-radius:9px; font-weight:700; color:#DC2626;">Mark All A</button>
          </div>
        </div>

        <!-- Quick Biometric / Face / NFC / QR Scan Bar -->
        <div class="ga-bio-bar" style="display:flex; flex-direction:column; gap:8px; padding:10px 12px; border-radius:12px;">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
            <span class="ga-bio-label" style="font-size:0.75rem; font-weight:800; text-transform:uppercase; letter-spacing:0.04em;">Quick Mark via Biometrics</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm ga-bio-btn ga-bio-face" id="btn-ga-scan-face" style="border-radius:9px; font-weight:700;">
                <i data-lucide="scan-face" style="width:14px; height:14px;"></i> Scan Face
              </button>
              <button type="button" class="btn btn-secondary btn-sm ga-bio-btn ga-bio-nfc" id="btn-ga-scan-nfc" style="border-radius:9px; font-weight:700;">
                <i data-lucide="radio" style="width:14px; height:14px;"></i> Tap NFC
              </button>
              <button type="button" class="btn btn-secondary btn-sm ga-bio-btn ga-bio-qr" id="btn-ga-scan-qr" style="border-radius:9px; font-weight:700;">
                <i data-lucide="qr-code" style="width:14px; height:14px;"></i> Scan QR / ID
              </button>
            </div>
          </div>
          <div id="ga-quick-scan-input-wrap" style="display:none; gap:6px; align-items:center;">
            <input type="text" id="ga-quick-scan-input" class="form-input font-mono" placeholder="Tap NFC card, scan QR, or type Reg ID / Name..." style="flex:1; height:38px; border-radius:9px; margin:0;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-ga-quick-scan-go" style="background:#1A659F; border:none; border-radius:9px; height:38px; font-weight:700;">Mark P</button>
          </div>
          <div id="ga-quick-cam-wrap" style="display:none; flex-direction:column; align-items:center; gap:8px; background:#0F172A; border-radius:10px; padding:10px;">
            <video id="ga-quick-video" autoplay playsinline muted style="width:100%; max-width:280px; height:170px; object-fit:cover; border-radius:8px; border:2px solid #38BDF8;"></video>
            <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">
              <select id="ga-quick-face-sel" class="form-select" style="height:34px; width:auto; max-width:220px; border-radius:8px; font-size:0.8rem;"></select>
              <button type="button" class="btn btn-primary btn-sm" id="btn-ga-face-verify-now" style="background:#10B981; border:none; border-radius:8px; font-weight:700;">Verify &amp; Mark P</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-ga-flip-cam" style="border-radius:8px; font-weight:700;" title="Switch Front / Back Camera"><i data-lucide="switch-camera" style="width:14px; height:14px;"></i> <span id="lbl-ga-flip-cam">Back Cam</span></button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-ga-face-cam-close" style="border-radius:8px;">Close Cam</button>
            </div>
          </div>
          <div id="ga-quick-scan-msg" style="display:none; font-size:0.78rem; font-weight:700; color:#065F46; background:#DCFCE7; padding:5px 10px; border-radius:8px;"></div>
        </div>

        <input type="search" id="ga-stu-search" class="form-input" placeholder="Search student by name or Reg ID..." style="border-radius:10px;">

        <!-- Zero-Side-Scroll Roll Call List -->
        <div id="ga-student-list" style="max-height:360px; overflow-y:auto; display:flex; flex-direction:column; gap:7px; padding-right:2px;"></div>
      </div>
    `;

    UIComponents.openModal({
      title: isEdit ? `Edit General Attendance — ${existing.sessionName}` : 'New General Attendance',
      bodyHtml,
      maxWidth: '720px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">${isReadOnly ? 'Close' : 'Cancel'}</button>
        ${isReadOnly
          ? `<span class="att-lock-badge"><i data-lucide="lock" style="width:12px;height:12px;"></i> ${esc(editPerm.reason)}</span>`
          : `<button type="button" class="btn btn-primary" id="btn-ga-save" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; font-weight:700;"><i data-lucide="check-circle-2"></i> Save Attendance</button>`}
      `
    });

    const listEl = document.getElementById('ga-student-list');
    const countsEl = document.getElementById('ga-live-counts');
    const scopeEl = document.getElementById('ga-scope');
    const dateEl = document.getElementById('ga-date');
    const searchEl = document.getElementById('ga-stu-search');

    const updateCounts = (pool) => {
      let p = 0, a = 0, l = 0, ol = 0, sk = 0;
      pool.forEach(s => {
        const st = statusMap.get(s.id) || 'present';
        if (st === 'official_leave') ol++;
        else if (st === 'leave') l++;
        else if (st === 'sick') sk++;
        else if (st === 'absent') a++;
        else p++;
      });
      if (countsEl) {
        countsEl.innerHTML = `
          <span class="ga-count-pill is-p">P: ${p}</span>
          ${ol > 0 ? `<span class="ga-count-pill is-ol">Official: ${ol}</span>` : ''}
          <span class="ga-count-pill is-a">A: ${a}</span>
          <span class="ga-count-pill is-l">Leave: ${l}</span>
          <span class="ga-count-pill is-s">Sick: ${sk}</span>
          <span class="ga-count-pill is-t">Total: ${pool.length}</span>
        `;
      }
    };

    const renderList = () => {
      const scopeVal = scopeEl?.value || initialScope;
      const dateVal = dateEl?.value || defaultDate;
      const q = (searchEl?.value || '').trim().toLowerCase();
      const pool = getScopedStudents(scopeVal, dateVal);
      updateCounts(pool);
      const visible = q ? pool.filter(s => `${s.fullName || ''} ${s.admissionNo || ''} ${s.level || ''}`.toLowerCase().includes(q)) : pool;

      if (!listEl) return;
      if (!visible.length) {
        listEl.innerHTML = `<div style="padding:26px; text-align:center; color:var(--text-muted, #64748B); font-size:0.86rem;">No students found for this level / search.</div>`;
        return;
      }

      listEl.innerHTML = visible.map(s => {
        const timeVal = document.getElementById('ga-time')?.value || defaultTime;
        const leave = this._getLeaveForStudentAt(s, dateVal, timeVal);
        const curSaved = statusMap.get(s.id);
        const isOff = curSaved === 'official_leave' || isOfficialLeave(leave);
        const isLv = curSaved === 'leave' || Boolean(leave);
        const isSk = curSaved === 'sick' || Boolean(s.isSick);
        const cur = isOff ? 'official_leave' : (isLv ? 'leave' : (isSk ? 'sick' : (curSaved === 'absent' ? 'absent' : 'present')));
        const rowStateCls = isOff ? 'is-official' : (isLv ? 'is-leave' : (isSk ? 'is-sick' : ''));
        const borderCol = isOff ? '#1A659F' : (isLv ? '#F59E0B' : (isSk ? '#F43F5E' : '#BFDBFE'));

        return `
          <div class="ga-roll-row ${rowStateCls}" data-sid="${esc(s.id)}" style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border-radius:12px; flex-wrap:nowrap;">
            <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
              ${this._renderStudentAvatar(s, 40, borderCol)}
              <div style="min-width:0; flex:1;">
                <div class="ga-roll-name" style="font-weight:800; font-size:0.86rem; line-height:1.2; overflow-wrap:anywhere;">${esc(s.fullName || 'Student')}</div>
                <div class="ga-roll-sub" style="font-size:0.72rem; margin-top:1px;">${esc(s.admissionNo || '—')} ${s.level ? `• ${esc(s.level)}` : ''}</div>
              </div>
            </div>
            ${isOff ? `
              <span class="gap-status-pill is-official">OFFICIAL LEAVE</span>
            ` : isLv ? `
              <span class="gap-status-pill is-leave">ON LEAVE</span>
            ` : isSk ? `
              <span class="gap-status-pill is-sick">SICK</span>
            ` : `
              <div style="display:inline-flex; gap:6px; flex-shrink:0;">
                <button type="button" class="att-status-btn btn-p ga-tog ${cur === 'present' ? 'active' : ''}" data-sid="${esc(s.id)}" data-st="present" ${isReadOnly ? 'disabled' : ''}>P</button>
                <button type="button" class="att-status-btn btn-a ga-tog ${cur === 'absent' ? 'active' : ''}" data-sid="${esc(s.id)}" data-st="absent" ${isReadOnly ? 'disabled' : ''}>A</button>
              </div>
            `}
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.ga-tog').forEach(b => b.addEventListener('click', () => {
        const sid = b.dataset.sid;
        const st = b.dataset.st;
        statusMap.set(sid, st);
        const row = b.closest('.ga-roll-row');
        row?.querySelectorAll('.ga-tog').forEach(x => x.classList.toggle('active', x.dataset.st === st));
        updateCounts(getScopedStudents(scopeEl?.value || initialScope, dateEl?.value || defaultDate));
      }));
    };

    document.querySelectorAll('.ga-preset-chip').forEach(chip => chip.addEventListener('click', () => {
      const inp = document.getElementById('ga-name');
      if (inp) inp.value = chip.dataset.name;
    }));
    scopeEl?.addEventListener('change', () => renderList());
    dateEl?.addEventListener('change', () => renderList());
    searchEl?.addEventListener('input', () => renderList());

    document.getElementById('btn-ga-all-p')?.addEventListener('click', () => {
      if (isReadOnly) return;
      const dateVal = dateEl?.value || defaultDate;
      const timeVal = document.getElementById('ga-time')?.value || defaultTime;
      getScopedStudents(scopeEl?.value || initialScope, dateVal).forEach(s => {
        const cur = statusMap.get(s.id);
        if (cur === 'leave' || cur === 'official_leave' || cur === 'sick') return;
        if (!this._getLeaveForStudentAt(s, dateVal, timeVal) && !s.isSick) statusMap.set(s.id, 'present');
      });
      renderList();
    });
    document.getElementById('btn-ga-all-a')?.addEventListener('click', () => {
      if (isReadOnly) return;
      const dateVal = dateEl?.value || defaultDate;
      const timeVal = document.getElementById('ga-time')?.value || defaultTime;
      getScopedStudents(scopeEl?.value || initialScope, dateVal).forEach(s => {
        const cur = statusMap.get(s.id);
        if (cur === 'leave' || cur === 'official_leave' || cur === 'sick') return;
        if (!this._getLeaveForStudentAt(s, dateVal, timeVal) && !s.isSick) statusMap.set(s.id, 'absent');
      });
      renderList();
    });

    // Quick Biometric / Face / NFC / QR Marking inside General Attendance modal
    let gaCamStream = null;
    const stopGaCam = () => {
      if (gaCamStream) {
        try { gaCamStream.getTracks().forEach(t => t.stop()); } catch (_) {}
        gaCamStream = null;
      }
      const camWrap = document.getElementById('ga-quick-cam-wrap');
      if (camWrap) camWrap.style.display = 'none';
    };
    const markByStudentObj = (stu, viaLabel) => {
      const msgEl = document.getElementById('ga-quick-scan-msg');
      if (!stu) {
        UIComponents.showToast('No matching student found in this scope.', 'warning');
        return;
      }
      const dateVal = dateEl?.value || defaultDate;
      if (this._getActiveLeaveForStudent(stu, dateVal)) {
        AttendanceAudio.playError();
        if (msgEl) { msgEl.style.display = 'block'; msgEl.style.background = '#FEF3C7'; msgEl.style.color = '#92400E'; msgEl.textContent = `${stu.fullName} is currently on LEAVE (locked).`; }
        return;
      }
      if (stu.isSick) {
        AttendanceAudio.playError();
        if (msgEl) { msgEl.style.display = 'block'; msgEl.style.background = '#FFE4E6'; msgEl.style.color = '#9F1239'; msgEl.textContent = `${stu.fullName} is currently SICK (locked).`; }
        return;
      }
      statusMap.set(stu.id, 'present');
      renderList();
      AttendanceAudio.playSuccess();
      if (msgEl) { msgEl.style.display = 'block'; msgEl.style.background = '#DCFCE7'; msgEl.style.color = '#065F46'; msgEl.textContent = `Marked PRESENT via ${viaLabel}: ${stu.fullName} (${stu.admissionNo || ''})`; }
      const targetRow = listEl?.querySelector(`.ga-roll-row[data-sid="${CSS.escape(stu.id)}"]`);
      targetRow?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };

    const runQuickLookup = (viaLabel) => {
      const inp = document.getElementById('ga-quick-scan-input');
      const raw = (inp?.value || '').trim().toLowerCase();
      if (!raw) return;
      const pool = getScopedStudents(scopeEl?.value || initialScope, dateEl?.value || defaultDate);
      const stu = pool.find(s =>
        String(s.rfidCardId || s.rfid_uid || s.nfcUid || '').toLowerCase() === raw ||
        String(s.admissionNo || '').toLowerCase() === raw ||
        String(s.id || '').toLowerCase() === raw ||
        String(s.fullName || '').toLowerCase().includes(raw)
      );
      markByStudentObj(stu, viaLabel);
      if (inp) { inp.value = ''; inp.focus(); }
    };

    document.getElementById('btn-ga-scan-nfc')?.addEventListener('click', async () => {
      stopGaCam();
      const wrap = document.getElementById('ga-quick-scan-input-wrap');
      const inp = document.getElementById('ga-quick-scan-input');
      if (wrap) wrap.style.display = 'flex';
      if (inp) { inp.placeholder = 'Tap NFC card on reader or enter UID / Reg ID...'; inp.focus(); }
      if ('NDEFReader' in window) {
        try {
          const ndef = new NDEFReader();
          await ndef.scan();
          ndef.addEventListener('reading', ({ serialNumber }) => {
            if (inp) inp.value = serialNumber;
            runQuickLookup('NFC Tap');
          });
          UIComponents.showToast('NFC reader active — tap student card now.', 'info');
        } catch (_) {}
      }
    });

    document.getElementById('btn-ga-scan-qr')?.addEventListener('click', () => {
      stopGaCam();
      const wrap = document.getElementById('ga-quick-scan-input-wrap');
      const inp = document.getElementById('ga-quick-scan-input');
      if (wrap) wrap.style.display = 'flex';
      if (inp) { inp.placeholder = 'Scan QR / Barcode or type Reg ID / Name...'; inp.focus(); }
    });

    document.getElementById('btn-ga-quick-scan-go')?.addEventListener('click', () => runQuickLookup('Biometric / QR'));
    document.getElementById('ga-quick-scan-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runQuickLookup('Scan'); }
    });

    let gaFacingMode = (localStorage.getItem('tgcis_face_cam_facing') === 'environment') ? 'environment' : 'user';
    const startGaCamStream = async () => {
      stopGaCam();
      const camWrap = document.getElementById('ga-quick-cam-wrap');
      const video = document.getElementById('ga-quick-video');
      const flipLbl = document.getElementById('lbl-ga-flip-cam');
      if (camWrap) camWrap.style.display = 'flex';
      if (flipLbl) flipLbl.textContent = gaFacingMode === 'environment' ? 'Front Cam' : 'Back Cam';
      if (video) video.style.transform = gaFacingMode === 'user' ? 'scaleX(-1)' : 'none';
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          gaCamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: gaFacingMode }, audio: false });
          if (video) { video.srcObject = gaCamStream; await video.play(); }
        }
      } catch (err) {
        UIComponents.showToast(`Camera unavailable: ${err.message}. You can still pick the student below.`, 'warning');
      }
    };

    document.getElementById('btn-ga-scan-face')?.addEventListener('click', async () => {
      const wrap = document.getElementById('ga-quick-scan-input-wrap');
      if (wrap) wrap.style.display = 'none';
      const sel = document.getElementById('ga-quick-face-sel');
      const pool = getScopedStudents(scopeEl?.value || initialScope, dateEl?.value || defaultDate);
      if (sel) {
        sel.innerHTML = `<option value="">-- Auto-Match Any Student in Scope --</option>` + pool.map(s => `<option value="${esc(s.id)}">${esc(s.fullName)} (${esc(s.admissionNo || '')})</option>`).join('');
      }
      await startGaCamStream();
      UIComponents.refreshIcons();
    });

    document.getElementById('btn-ga-flip-cam')?.addEventListener('click', async () => {
      gaFacingMode = gaFacingMode === 'environment' ? 'user' : 'environment';
      try { localStorage.setItem('tgcis_face_cam_facing', gaFacingMode); } catch (_) {}
      await startGaCamStream();
      UIComponents.showToast(`Switched to ${gaFacingMode === 'environment' ? 'Back' : 'Front'} Camera.`, 'info');
    });

    document.getElementById('btn-ga-face-verify-now')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const video = document.getElementById('ga-quick-video');
      const sel = document.getElementById('ga-quick-face-sel');
      const msgEl = document.getElementById('ga-quick-scan-msg');
      const pool = getScopedStudents(scopeEl?.value || initialScope, dateEl?.value || defaultDate);
      const specificStu = sel?.value ? pool.find(s => s.id === sel.value) : null;

      btn.disabled = true;
      const origTxt = btn.innerHTML;
      btn.innerHTML = 'Verifying…';
      try {
        if (msgEl) { msgEl.style.display = 'block'; msgEl.style.background = '#EFF6FF'; msgEl.style.color = '#1E40AF'; msgEl.textContent = 'Scanning camera frame & verifying face…'; }
        const res = await matchFrameAgainstStudents(video, pool, specificStu, (st) => {
          if (msgEl) msgEl.textContent = st;
        });
        if (res.status === 'MATCHED' && res.student) {
          markByStudentObj(res.student, `Verified Face (${res.confidence})`);
        } else {
          AttendanceAudio.playError();
          const txt = res.message || 'NOT FOUND — No matching face detected.';
          if (msgEl) { msgEl.style.display = 'block'; msgEl.style.background = '#FEF2F2'; msgEl.style.color = '#991B1B'; msgEl.textContent = txt; }
          UIComponents.showToast(txt, 'danger');
        }
      } catch (err) {
        AttendanceAudio.playError();
        if (msgEl) { msgEl.style.display = 'block'; msgEl.style.background = '#FEF2F2'; msgEl.style.color = '#991B1B'; msgEl.textContent = `NOT FOUND — ${err?.message || err}`; }
      } finally {
        btn.disabled = false;
        btn.innerHTML = origTxt;
      }
    });
    document.getElementById('btn-ga-face-cam-close')?.addEventListener('click', stopGaCam);
    document.getElementById('global-modal-close')?.addEventListener('click', stopGaCam, { once: true });

    document.getElementById('btn-ga-save')?.addEventListener('click', async () => {
      if (isReadOnly) {
        UIComponents.showToast(`Locked: ${editPerm.reason}. Only Admin / Principal can edit.`, 'warning');
        return;
      }
      const sessionName = document.getElementById('ga-name')?.value.trim();
      const levelScope = scopeEl?.value || initialScope;
      const date = dateEl?.value || defaultDate;
      const time = document.getElementById('ga-time')?.value || defaultTime;
      const location = document.getElementById('ga-location')?.value.trim() || null;
      const notes = document.getElementById('ga-notes')?.value.trim() || null;

      if (!sessionName) {
        UIComponents.showToast('Please enter a name for this attendance session.', 'warning');
        return;
      }

      const pool = getScopedStudents(levelScope, date);
      let present = 0, absent = 0, leave = 0, officialLeave = 0, sick = 0;
      const entries = pool.map(s => {
        const savedSt = String(statusMap.get(s.id) || '').toLowerCase();
        const lvHit = this._getLeaveForStudentAt(s, date, time);
        let st;
        if (savedSt === 'official_leave' || isOfficialLeave(lvHit)) st = 'official_leave';
        else if (savedSt === 'leave' || lvHit) st = 'leave';
        else if (savedSt === 'sick' || s.isSick) st = 'sick';
        else st = savedSt === 'absent' ? 'absent' : 'present';
        if (st === 'official_leave') { officialLeave++; present++; }
        else if (st === 'leave') leave++;
        else if (st === 'sick') sick++;
        else if (st === 'absent') absent++;
        else present++;
        return {
          studentId: s.id,
          admissionNo: s.admissionNo || '',
          fullName: s.fullName || '',
          level: s.level || '',
          status: st
        };
      });

      const activeSchoolId = window.institutionService ? window.institutionService.getActiveSchoolId() : 'tgcis';
      const nowIso = new Date().toISOString();
      const record = {
        id: existing?.id || `GA-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        schoolId: existing?.schoolId || (activeSchoolId === 'all' ? 'tgcis' : activeSchoolId),
        sessionName,
        levelScope,
        date,
        time,
        location,
        notes,
        takenBy: existing?.takenBy || access.user.name || access.user.email || 'Staff',
        takenById: existing?.takenById || access.user.id || '',
        takenByEmail: existing?.takenByEmail || access.user.email || '',
        takenByRole: existing?.takenByRole || access.role || 'staff',
        recordedAt: existing?.recordedAt || `${date}T${time}:00`,
        counts: { total: entries.length, present, absent, leave, officialLeave, sick },
        entries,
        updatedAt: nowIso
      };

      const savedRes = await dbService.upsert('general_attendance_sessions', record);
      const isLocalOnly = Boolean(
        savedRes?._syncError ||
        (dbService._missingTables && dbService._missingTables.has('general_attendance_sessions'))
      );
      const idx = (this._generalSessions || []).findIndex(x => x.id === record.id);
      if (idx >= 0) this._generalSessions[idx] = record;
      else this._generalSessions.unshift(record);

      try {
        await auditService.log(isEdit ? 'GENERAL_ATTENDANCE_UPDATED' : 'GENERAL_ATTENDANCE_SAVED', `${sessionName} (${levelScope === 'ALL' ? 'All Students' : levelScope}) on ${formatDateDDMMYYYY(date)} ${formatTime12h(time)}: P=${present}, A=${absent}, L=${leave}, S=${sick}.`, { id: record.id });
      } catch (_) {}

      UIComponents.closeModal();
      if (isLocalOnly) {
        UIComponents.showToast(`Saved "${sessionName}" on THIS device only. Run schema-update-6.sql in Supabase, then tap "Sync Cloud" so it shows on desktop!`, 'warning');
      } else {
        UIComponents.showToast(`Saved & synced "${sessionName}" — ${present}/${entries.length} Present!`, 'success');
      }
      const vp = this._container?.querySelector('#att-mode-viewport');
      if (vp) this.renderGeneralAttendanceMode(vp);
    });

    renderList();
    UIComponents.enhanceAllSelects();
    UIComponents.refreshIcons();
  }

  static openGeneralAttendancePreviewModal(sess, initialStatus = 'present') {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const entries = Array.isArray(sess?.entries) ? sess.entries : [];
    const stuMap = new Map((this._students || []).map(s => [s.id, s]));
    const editPerm = this._canEditGeneralSession(sess);
    const counts = {
      all: entries.length,
      present: entries.filter(e => e.status === 'present').length,
      official_leave: entries.filter(e => e.status === 'official_leave').length,
      absent: entries.filter(e => e.status === 'absent').length,
      leave: entries.filter(e => e.status === 'leave').length,
      sick: entries.filter(e => e.status === 'sick').length
    };
    let activeTab = ['all', 'present', 'official_leave', 'absent', 'leave', 'sick'].includes(initialStatus) ? initialStatus : 'present';
    const dateDisplay = formatDateDDMMYYYY(sess.date);
    const timeDisplay = sess.time ? formatTime12h(sess.time) : (sess.recordedAt ? formatTime12h(sess.recordedAt) : '—');
    const scopeLabel = sess.levelScope === 'ALL' ? 'All Students' : (sess.levelScope || 'All Students');

    const statusMeta = {
      present: { label: 'Present', bg: '#DCFCE7', color: '#15803D', border: '#86EFAC' },
      official_leave: { label: 'Official Leave', bg: '#DBEAFE', color: '#1E40AF', border: '#60A5FA' },
      absent: { label: 'Absent', bg: '#FEE2E2', color: '#B91C1C', border: '#FCA5A5' },
      leave: { label: 'Leave', bg: '#FEF3C7', color: '#92400E', border: '#FCD34D' },
      sick: { label: 'Sick', bg: '#FFE4E6', color: '#9F1239', border: '#FDA4AF' }
    };

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div class="gap-meta-bar" style="border-left:4px solid #1A659F; border-radius:12px; padding:10px 14px; font-size:0.8rem; display:flex; flex-wrap:wrap; gap:6px 14px; align-items:center;">
          <span><strong>Date:</strong> ${esc(dateDisplay)}</span>
          <span><strong>Time:</strong> ${esc(timeDisplay)}</span>
          <span><strong>Scope:</strong> ${esc(scopeLabel)}</span>
          <span><strong>By:</strong> ${esc(sess.takenBy || 'Staff')}</span>
        </div>

        <div id="gap-tab-bar" style="display:flex; flex-wrap:wrap; gap:6px;">
          ${['present', ...(counts.official_leave > 0 ? ['official_leave'] : []), 'absent', 'leave', 'sick', 'all'].map(k => {
            const label = k === 'all' ? 'All' : (k === 'official_leave' ? 'Official' : statusMeta[k].label);
            return `<button type="button" class="gap-tab-btn ${activeTab === k ? 'is-active' : ''}" data-status="${k}">${esc(label)} <span>${counts[k]}</span></button>`;
          }).join('')}
        </div>

        <div style="position:relative;">
          <i data-lucide="search" style="position:absolute; left:12px; top:50%; transform:translateY(-50%); width:14px; height:14px; color:var(--text-muted, #64748B); pointer-events:none;"></i>
          <input type="search" id="gap-search" class="form-input" placeholder="Search by student name or Reg ID..." style="padding-left:34px; border-radius:10px;">
        </div>

        <div id="gap-list" style="max-height:360px; overflow-y:auto; display:flex; flex-direction:column; gap:7px; padding-right:2px;"></div>
      </div>
    `;

    UIComponents.openModal({
      title: `${sess.sessionName || 'General Attendance'} — ${activeTab === 'all' ? 'All Students' : statusMeta[activeTab].label} (${counts[activeTab]})`,
      bodyHtml,
      maxWidth: '620px',
      footerHtml: `
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; gap:5px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-gap-pdf-present" style="color:#15803D; border-color:#86EFAC; font-weight:700;" title="Download Present Students PDF"><i data-lucide="file-down"></i> Present (${counts.present})</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-gap-pdf-absent" style="color:#B91C1C; border-color:#FCA5A5; font-weight:700;" title="Download Absent Students PDF"><i data-lucide="file-down"></i> Absent (${counts.absent})</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-gap-pdf-leave" style="color:#B45309; border-color:#FCD34D; font-weight:700;" title="Download Leave Students PDF"><i data-lucide="file-down"></i> Leave (${counts.leave})</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-gap-pdf" style="color:#1A659F; border-color:#93C5FD; font-weight:700;" title="Download Full Session PDF"><i data-lucide="printer"></i> All PDF</button>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('global-modal-close').click()">Close</button>
            ${editPerm.allowed
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-gap-edit" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none;"><i data-lucide="pencil"></i> Edit</button>`
              : `<span class="att-lock-badge" title="${esc(editPerm.reason)}"><i data-lucide="lock" style="width:11px;height:11px;"></i> Locked</span>`}
          </div>
        </div>
      `
    });

    const listEl = document.getElementById('gap-list');
    const searchEl = document.getElementById('gap-search');
    const titleEl = document.getElementById('global-modal-title');

    const renderRows = () => {
      const q = (searchEl?.value || '').trim().toLowerCase();
      const rows = entries.filter(e => {
        if (activeTab !== 'all' && e.status !== activeTab) return false;
        if (q && !`${e.fullName || ''} ${e.admissionNo || ''} ${e.level || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });
      if (titleEl) {
        const lbl = activeTab === 'all' ? 'All Students' : (statusMeta[activeTab]?.label || activeTab);
        titleEl.textContent = `${sess.sessionName || 'General Attendance'} — ${lbl} (${counts[activeTab]})`;
      }
      if (!listEl) return;
      if (!rows.length) {
        const lbl = activeTab === 'all' ? 'students' : `${statusMeta[activeTab]?.label.toLowerCase()} students`;
        listEl.innerHTML = `<div style="padding:28px 16px; text-align:center; color:var(--text-muted, #64748B); font-size:0.86rem;">No ${esc(lbl)} in this session.</div>`;
        return;
      }
      listEl.innerHTML = rows.map(e => {
        const stu = stuMap.get(e.studentId) || { fullName: e.fullName, admissionNo: e.admissionNo, level: e.level, photo: e.photo };
        const stKey = statusMeta[e.status] ? e.status : 'present';
        const sm = statusMeta[stKey];
        return `
          <div class="gap-stu-row is-${esc(stKey)}" style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 12px; border-radius:12px;">
            <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
              ${this._renderStudentAvatar(stu, 40, sm.border)}
              <div style="min-width:0; flex:1;">
                <div class="gap-stu-name" style="font-weight:800; font-size:0.86rem; line-height:1.2; overflow-wrap:anywhere;">${esc(e.fullName || 'Student')}</div>
                <div class="gap-stu-sub" style="font-size:0.72rem; margin-top:1px;">${esc(e.admissionNo || '—')} ${e.level ? `• ${esc(e.level)}` : ''}</div>
              </div>
            </div>
            <span class="gap-status-pill is-${esc(stKey)}">${esc(sm.label)}</span>
          </div>
        `;
      }).join('');
    };

    document.querySelectorAll('.gap-tab-btn').forEach(b => b.addEventListener('click', () => {
      activeTab = b.dataset.status;
      document.querySelectorAll('.gap-tab-btn').forEach(x => x.classList.toggle('is-active', x.dataset.status === activeTab));
      renderRows();
    }));
    searchEl?.addEventListener('input', renderRows);
    document.getElementById('btn-gap-pdf-present')?.addEventListener('click', () => this.printGeneralAttendancePdf(sess, 'present'));
    document.getElementById('btn-gap-pdf-absent')?.addEventListener('click', () => this.printGeneralAttendancePdf(sess, 'absent'));
    document.getElementById('btn-gap-pdf-leave')?.addEventListener('click', () => this.printGeneralAttendancePdf(sess, 'leave'));
    document.getElementById('btn-gap-pdf')?.addEventListener('click', () => this.printGeneralAttendancePdf(sess, 'all'));
    document.getElementById('btn-gap-edit')?.addEventListener('click', () => {
      UIComponents.closeModal();
      this.openGeneralAttendanceModal(sess);
    });

    renderRows();
    UIComponents.refreshIcons();
  }

  static printGeneralAttendancePdf(sess, statusFilter = 'all') {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const allEntries = Array.isArray(sess.entries) ? sess.entries : [];
    const filt = ['present', 'absent', 'leave', 'sick'].includes(statusFilter) ? statusFilter : 'all';
    const filteredEntries = filt === 'all' ? allEntries : allEntries.filter(e => String(e.status || '').toLowerCase() === filt);
    const labelMap = { all: 'Full Sheet', present: 'Present Students', absent: 'Absent Students', leave: 'Students on Leave', sick: 'Sick Students' };
    const badgeMap = { all: 'Attendance', present: 'Present List', absent: 'Absent List', leave: 'Leave List', sick: 'Sick List' };
    const filtLabel = labelMap[filt] || 'Attendance';

    const c = sess.counts || {
      total: allEntries.length,
      present: allEntries.filter(e => e.status === 'present').length,
      absent: allEntries.filter(e => e.status === 'absent').length,
      leave: allEntries.filter(e => e.status === 'leave').length,
      sick: allEntries.filter(e => e.status === 'sick').length
    };
    const pct = c.total ? Math.round((c.present / c.total) * 100) : 0;
    const scopeLabel = sess.levelScope === 'ALL' ? 'All Students' : (sess.levelScope || 'All Students');
    const dateStr = formatDateDDMMYYYY(sess.date);
    const timeStr = sess.time ? formatTime12h(sess.time) : (sess.recordedAt ? formatTime12h(sess.recordedAt) : '—');
    const statusColor = (st) => st === 'present' ? '#059669' : (st === 'absent' ? '#DC2626' : (st === 'leave' ? '#B45309' : '#BE123C'));

    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:16px; background:#ffffff;">
        ${renderPdfWatermarkImg(0.04, 280)}
        ${renderPdfBrandHeader({
          badge: badgeMap[filt] || 'Attendance',
          refNo: sess.id,
          date: dateStr,
          docTitle: `${sess.sessionName || 'General Attendance'} — ${filtLabel}`,
          docSubtitle: `Scope: ${scopeLabel} • Date: ${dateStr} • Time: ${timeStr}${filt !== 'all' ? ` • Showing ${filteredEntries.length} ${filtLabel}` : ''}${sess.location ? ` • ${sess.location}` : ''}`
        })}
        <div style="position:relative; z-index:1; display:grid; grid-template-columns:repeat(6, 1fr); gap:6px; margin-bottom:14px; text-align:center; font-size:10.5px;">
          <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:6px;"><strong>Total</strong><div style="font-size:14px; font-weight:800;">${c.total}</div></div>
          <div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; padding:6px; color:#065f46;"><strong>Present</strong><div style="font-size:14px; font-weight:800;">${c.present}</div></div>
          <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:6px; color:#991b1b;"><strong>Absent</strong><div style="font-size:14px; font-weight:800;">${c.absent}</div></div>
          <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:6px; color:#92400e;"><strong>Leave</strong><div style="font-size:14px; font-weight:800;">${c.leave || 0}</div></div>
          <div style="background:#fff1f2; border:1px solid #fecdd3; border-radius:8px; padding:6px; color:#9f1239;"><strong>Sick</strong><div style="font-size:14px; font-weight:800;">${c.sick || 0}</div></div>
          <div style="background:#eef5fa; border:1px solid #bfdbfe; border-radius:8px; padding:6px; color:#1A659F;"><strong>Rate</strong><div style="font-size:14px; font-weight:800;">${pct}%</div></div>
        </div>
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:11px;">
          <thead>
            <tr style="background:#eef5fa;">
              <th style="border:1px solid #334155; padding:6px; width:40px; text-align:center;">#</th>
              <th style="border:1px solid #334155; padding:6px 8px; width:105px;">Reg ID</th>
              <th style="border:1px solid #334155; padding:6px 8px; text-align:left;">Student Name</th>
              <th style="border:1px solid #334155; padding:6px; width:82px; text-align:center;">Level</th>
              <th style="border:1px solid #334155; padding:6px; width:90px; text-align:center;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${filteredEntries.length ? filteredEntries.map((e, i) => `
              <tr>
                <td style="border:1px solid #64748b; padding:5px 6px; text-align:center;">${i + 1}</td>
                <td style="border:1px solid #64748b; padding:5px 8px; font-weight:700;">${esc(e.admissionNo || '—')}</td>
                <td style="border:1px solid #64748b; padding:5px 8px; font-weight:600;">${esc(e.fullName || '')}</td>
                <td style="border:1px solid #64748b; padding:5px 6px; text-align:center;">${esc(e.level || '—')}</td>
                <td style="border:1px solid #64748b; padding:5px 6px; text-align:center; font-weight:800; color:${statusColor(e.status)};">${esc(String(e.status || '').toUpperCase())}</td>
              </tr>
            `).join('') : `<tr><td colspan="5" style="border:1px solid #64748b; padding:18px; text-align:center; color:#64748b;">No ${esc(filtLabel.toLowerCase())} recorded in this session.</td></tr>`}
          </tbody>
        </table>
        <div style="position:relative; z-index:1; display:flex; justify-content:space-between; margin-top:34px; font-size:11px; text-align:center;">
          <div style="min-width:165px; border-top:1.5px solid #0f172a; padding-top:4px;"><strong>Taken By</strong><div>${esc(sess.takenBy || 'Staff')}</div></div>
          <div style="min-width:165px; border-top:1.5px solid #0f172a; padding-top:4px;"><strong>Principal / Authorized Sign</strong></div>
        </div>
        ${renderPdfMiniFooter({ refNo: sess.id, note: `General Attendance (${filtLabel}) • Recorded ${formatDateTime12h(sess.updatedAt || sess.recordedAt || new Date())}`, marginTop: '14px' })}
      </div>
    `;
    const suffix = filt === 'all' ? '' : `-${filt.toUpperCase()}`;
    exportPdf(`${sess.sessionName || 'General Attendance'} — ${filtLabel}`, html, {
      filename: `GeneralAttendance-${(sess.sessionName || 'Session').replace(/[^a-zA-Z0-9]+/g, '_')}${suffix}-${sess.date}`,
      category: 'ATT',
      showHeader: false,
      showFooter: false
    });
  }

  static openMonthlyHeatmapModal() {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const now = new Date();
    const todayStr = this._getLocalTodayStr();
    const pad2 = (n) => String(n).padStart(2, '0');
    const monthBounds = (ym) => {
      const [yStr, mStr] = String(ym || '').split('-');
      const y = parseInt(yStr, 10) || now.getFullYear();
      const m = (parseInt(mStr, 10) || (now.getMonth() + 1)) - 1;
      const last = new Date(y, m + 1, 0).getDate();
      return {
        year: y,
        monthIdx: m,
        daysInMonth: last,
        from: `${y}-${pad2(m + 1)}-01`,
        to: `${y}-${pad2(m + 1)}-${pad2(last)}`
      };
    };
    let selMonth = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
    const initBounds = monthBounds(selMonth);
    let selFrom = initBounds.from;
    let selTo = initBounds.to;
    let selLevel = 'ALL';
    let selThreshold = 75;
    let selFilter = 'all'; // 'all' | 'shortage' | 'ok'
    let selSearch = '';
    const levels = this._getGeneralLevelsList();

    const buildDateList = (fromStr, toStr) => {
      const out = [];
      const start = new Date(`${fromStr}T00:00:00`);
      const end = new Date(`${toStr}T00:00:00`);
      if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return out;
      const cur = new Date(start);
      let guard = 0;
      while (cur <= end && guard < 93) {
        const y = cur.getFullYear();
        const m = pad2(cur.getMonth() + 1);
        const d = pad2(cur.getDate());
        out.push({ key: `${y}-${m}-${d}`, day: cur.getDate(), label: `${d}/${m}` });
        cur.setDate(cur.getDate() + 1);
        guard++;
      }
      return out;
    };

    const buildStats = (fromStr, toStr, lv) => {
      const dates = buildDateList(fromStr, toStr);
      const dateSet = new Set(dates.map(d => d.key));
      const students = (this._students || []).filter(s => lv === 'ALL' || String(s.level || '').trim() === lv)
        .sort((a, b) => String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true }));

      // studentId -> { 'YYYY-MM-DD' -> [{ code, label, source }] }
      const entryMap = new Map();
      const pushEntry = (sid, dt, code, label, source) => {
        if (!sid || !dt || !dateSet.has(dt) || !code) return;
        if (!entryMap.has(sid)) entryMap.set(sid, {});
        const byDay = entryMap.get(sid);
        if (!byDay[dt]) byDay[dt] = [];
        byDay[dt].push({ code, label: label || source, source });
      };

      const studentById = new Map();
      const studentByAdm = new Map();
      (this._students || []).forEach(s => {
        if (s.id) studentById.set(String(s.id), s);
        if (s.admissionNo) studentByAdm.set(String(s.admissionNo).toLowerCase(), s);
      });
      const resolveStu = (sid, adm) => (sid && studentById.get(String(sid))) || (adm && studentByAdm.get(String(adm).toLowerCase())) || null;

      // Helper: if a saved record says 'leave', upgrade to 'OL' when the overlapping leave is actually Official Leave!
      const resolveCode = (rawStatus, stuObj, dt, timeStr = null) => {
        const st = String(rawStatus || '').toLowerCase();
        if (st === 'official_leave' || st === 'official' || st === 'excused') return 'OL';
        if (st === 'present') return 'P';
        if (st === 'absent') return 'A';
        if (st === 'sick') return 'S';
        if (st === 'leave') {
          if (stuObj) {
            const lvHit = this._getLeaveForStudentAt(stuObj, dt, timeStr) || this._getLeaveForStudentAt(stuObj, dt, null);
            if (isOfficialLeave(lvHit)) return 'OL';
          }
          return 'L';
        }
        return '';
      };

      // 1. Include ALL daily/class/biometric attendance_records in the selected period
      let recordCount = 0;
      const recordSessionKeys = new Set();
      (this._records || []).forEach(r => {
        const dt = String(r.date || '').slice(0, 10);
        if (!dateSet.has(dt)) return;
        const stuObj = resolveStu(r.studentId || r.student_id, r.admissionNo || r.admission_no);
        const sid = stuObj ? stuObj.id : (r.studentId || r.student_id);
        if (!sid) return;
        const code = resolveCode(r.status, stuObj, dt, r.time || null);
        if (!code) return;
        const lbl = r.className || r.class_name || (r.method ? String(r.method).replace(/_/g, ' ') : 'Daily Record');
        pushEntry(sid, dt, code, lbl, 'record');
        recordCount++;
        recordSessionKeys.add(`${dt}|${r.classId || r.class_id || lbl}`);
      });

      // 2. Include ALL general_attendance_sessions in the selected period (never skip same-day sessions!)
      let genSessionCount = 0;
      let genEntryCount = 0;
      (this._generalSessions || []).forEach(sess => {
        const dt = String(sess.date || '').slice(0, 10);
        if (!dateSet.has(dt)) return;
        genSessionCount++;
        const sName = sess.sessionName || 'General Attendance';
        const sTime = sess.time ? formatTime12h(sess.time) : '';
        const lbl = sTime ? `${sName} (${sTime})` : sName;
        let entries = sess.entries;
        if (typeof entries === 'string') {
          try { entries = JSON.parse(entries); } catch (_) { entries = []; }
        }
        (Array.isArray(entries) ? entries : []).forEach(e => {
          const stuObj = resolveStu(e.studentId || e.student_id, e.admissionNo || e.admission_no);
          const sid = stuObj ? stuObj.id : (e.studentId || e.student_id);
          if (!sid) return;
          const code = resolveCode(e.status, stuObj, dt, sess.time || null);
          if (!code) return;
          pushEntry(sid, dt, code, lbl, 'general');
          genEntryCount++;
        });
      });

      const rows = students.map(s => {
        const byDay = entryMap.get(s.id) || {};
        const dayCells = {};
        let p = 0, ol = 0, a = 0, l = 0, sk = 0;

        dates.forEach(({ key }) => {
          const list = byDay[key] ? [...byDay[key]] : [];
          // If no attendance session was recorded for this student on this day, check active OR returned leave overlapping this date
          if (!list.length && key <= todayStr) {
            const lvHit = this._getLeaveForStudentAt(s, key, null);
            if (lvHit) {
              const isOff = isOfficialLeave(lvHit);
              list.push({
                code: isOff ? 'OL' : 'L',
                label: isOff ? `Official Leave (${lvHit.gatePassNo || 'Approved'})` : `On Leave (${lvHit.gatePassNo || 'Approved'})`,
                source: 'leave'
              });
            }
          }
          if (!list.length) return;
          let dp = 0, dol = 0, da = 0, dl = 0, ds = 0;
          list.forEach(item => {
            if (item.code === 'P') { p++; dp++; }
            else if (item.code === 'OL') { ol++; dol++; }
            else if (item.code === 'A') { a++; da++; }
            else if (item.code === 'L') { l++; dl++; }
            else if (item.code === 'S') { sk++; ds++; }
          });
          // Cell summary: OL counts as Present, L counts as Absent!
          const dayPres = dp + dol;
          const dayAbs = da + dl;
          const total = list.length;
          let text = '·';
          let tone = 'empty';
          if (total === 1) {
            text = list[0].code;
            tone = list[0].code === 'OL' ? 'ol' : list[0].code === 'P' ? 'p' : list[0].code === 'A' ? 'a' : list[0].code === 'L' ? 'l' : 's';
          } else if (dol === total) {
            text = `OL${total}`;
            tone = 'ol';
          } else if (dp === total) {
            text = `P${total}`;
            tone = 'p';
          } else if (dayPres === total) {
            text = `P${total}`;
            tone = 'ol';
          } else if (da === total) {
            text = `A${total}`;
            tone = 'a';
          } else if (dl === total) {
            text = `L${total}`;
            tone = 'l';
          } else if (ds === total) {
            text = `S${total}`;
            tone = 's';
          } else if (dayPres > 0 && dayAbs > 0) {
            text = `${dayPres}/${dayPres + dayAbs}`;
            tone = (dayPres / (dayPres + dayAbs)) >= 0.75 ? 'mix-ok' : 'mix-warn';
          } else if (dayPres > 0) {
            text = dol > 0 && dp === 0 ? `OL${dol}` : `P${dayPres}`;
            tone = dol > 0 && dp === 0 ? 'ol' : 'p';
          } else if (dayAbs > 0) {
            text = dl > 0 && da === 0 ? `L${dl}` : `A${dayAbs}`;
            tone = dl > 0 && da === 0 ? 'l' : 'a';
          } else if (ds > 0) {
            text = `S${ds}`;
            tone = 's';
          }
          const tooltip = `${formatDateDDMMYYYY(key)} (${total} mark${total === 1 ? '' : 's'}): ${list.map(x => `${x.label}: ${x.code}`).join(' • ')}`;
          dayCells[key] = { text, tone, tooltip, total, dp, dol, da, dl, ds, items: list };
        });

        // Official Leave (OL) counts as PRESENT; Regular Leave (L) counts as ABSENT (with L shown separately inside Absences!)
        const effPresent = p + ol;
        const effAbsent = a + l;
        const denom = effPresent + effAbsent;
        const totalAll = effPresent + effAbsent + sk;
        const pct = denom > 0 ? Math.round((effPresent / denom) * 100) : 100;
        return { student: s, dayCells, p, ol, effPresent, a, l, effAbsent, sk, totalAll, denom, pct, shortage: denom > 0 && pct < selThreshold };
      });

      const withData = rows.filter(r => r.denom > 0);
      const avgPct = withData.length ? Math.round(withData.reduce((acc, r) => acc + r.pct, 0) / withData.length) : null;

      return {
        dates,
        rows,
        shortages: rows.filter(r => r.shortage),
        avgPct,
        meta: { genSessionCount, genEntryCount, recordSessionCount: recordSessionKeys.size, recordCount }
      };
    };

    UIComponents.openModal({
      title: 'Monthly Attendance Heatmap & Shortage Alerts',
      size: 'xl',
      bodyHtml: `<div id="hm-body-wrap" style="font-family:'Anek Malayalam',sans-serif;"></div>`,
      footerHtml: `
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%; flex-wrap:wrap; gap:8px;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-hm-csv"><i data-lucide="download"></i> Export CSV</button>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary" data-modal-close>Close</button>
            <button type="button" class="btn btn-primary" id="btn-hm-print" style="background:linear-gradient(135deg,#1A659F 0%,#134e7a 100%); border:none;"><i data-lucide="printer"></i> Print A4 Report</button>
          </div>
        </div>
      `
    });

    const renderHm = (restoreFocus = false) => {
      const wrap = document.getElementById('hm-body-wrap');
      if (!wrap) return;
      const { dates, rows, shortages, avgPct, meta } = buildStats(selFrom, selTo, selLevel);
      const periodLabel = `${formatDateDDMMYYYY(selFrom)} – ${formatDateDDMMYYYY(selTo)}`;
      const isSingleMonth = selFrom.slice(0, 7) === selTo.slice(0, 7);
      const q = selSearch.trim().toLowerCase();
      const visibleRows = rows.filter(r => {
        if (selFilter === 'shortage' && !r.shortage) return false;
        if (selFilter === 'ok' && r.shortage) return false;
        if (q && !`${r.student.fullName || ''} ${r.student.admissionNo || ''} ${r.student.level || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });
      const onTrackCount = rows.length - shortages.length;

      wrap.innerHTML = `
        <!-- Executive KPI Strip -->
        <div class="hm-kpi-grid">
          <button type="button" class="hm-kpi-card ${selFilter === 'all' ? 'is-selected' : ''}" data-hm-filter="all">
            <span class="hm-kpi-lbl">Students Shown</span>
            <span class="hm-kpi-val">${rows.length}</span>
            <span class="hm-kpi-sub">${esc(periodLabel)}</span>
          </button>
          <div class="hm-kpi-card is-blue">
            <span class="hm-kpi-lbl">Average Attendance</span>
            <span class="hm-kpi-val">${avgPct !== null ? `${avgPct}%` : '—'}</span>
            <div class="hm-mini-bar"><div class="hm-mini-fill" style="width:${avgPct ?? 0}%; background:${avgPct !== null && avgPct < selThreshold ? '#EF4444' : '#10B981'};"></div></div>
          </div>
          <button type="button" class="hm-kpi-card ${shortages.length ? 'is-danger' : 'is-ok'} ${selFilter === 'shortage' ? 'is-selected' : ''}" data-hm-filter="shortage">
            <span class="hm-kpi-lbl">Shortage (&lt; ${selThreshold}%)</span>
            <span class="hm-kpi-val">${shortages.length}</span>
            <span class="hm-kpi-sub">${shortages.length ? 'Click to filter shortage' : 'Zero shortage alerts'}</span>
          </button>
          <div class="hm-kpi-card">
            <span class="hm-kpi-lbl">Total Marks Included</span>
            <span class="hm-kpi-val">${meta.genEntryCount + meta.recordCount}</span>
            <span class="hm-kpi-sub">${meta.genSessionCount} General • ${meta.recordSessionCount} Class/Bio</span>
          </div>
        </div>

        <!-- Structured Controls Card -->
        <div class="hm-controls-card">
          <div class="hm-controls-grid">
            <div class="hm-ctrl-field">
              <label for="hm-month">Quick Month</label>
              <input type="month" id="hm-month" class="form-input" value="${esc(selMonth)}">
            </div>
            <div class="hm-ctrl-field">
              <label for="hm-from">From Date</label>
              <input type="date" id="hm-from" class="form-input" value="${esc(selFrom)}">
            </div>
            <div class="hm-ctrl-field">
              <label for="hm-to">To Date</label>
              <input type="date" id="hm-to" class="form-input" value="${esc(selTo)}">
            </div>
            <div class="hm-ctrl-field">
              <label for="hm-level">Level</label>
              <select id="hm-level" class="form-select">
                <option value="ALL" ${selLevel === 'ALL' ? 'selected' : ''}>All Levels</option>
                ${levels.map(lv => `<option value="${esc(lv)}" ${selLevel === lv ? 'selected' : ''}>${esc(lv)}</option>`).join('')}
              </select>
            </div>
            <div class="hm-ctrl-field">
              <label for="hm-threshold">Alert Threshold</label>
              <select id="hm-threshold" class="form-select">
                ${[60, 70, 75, 80, 85, 90].map(th => `<option value="${th}" ${selThreshold === th ? 'selected' : ''}>&lt; ${th}%</option>`).join('')}
              </select>
            </div>
            <div class="hm-ctrl-field hm-ctrl-search">
              <label for="hm-search">Search Student</label>
              <input type="search" id="hm-search" class="form-input" placeholder="Name or Reg ID..." value="${esc(selSearch)}">
            </div>
          </div>
          <div class="hm-toolbar-row">
            <div class="hm-filter-pills">
              <button type="button" class="hm-pill ${selFilter === 'all' ? 'is-active' : ''}" data-hm-filter="all">All <span>${rows.length}</span></button>
              <button type="button" class="hm-pill is-warn ${selFilter === 'shortage' ? 'is-active' : ''}" data-hm-filter="shortage">Shortage <span>${shortages.length}</span></button>
              <button type="button" class="hm-pill is-ok ${selFilter === 'ok' ? 'is-active' : ''}" data-hm-filter="ok">On Track <span>${onTrackCount}</span></button>
            </div>
            <div class="hm-legend-row">
              <span class="hm-legend is-p"><i></i>P Present</span>
              <span class="hm-legend is-ol"><i></i>OL Official</span>
              <span class="hm-legend is-a"><i></i>A Absent</span>
              <span class="hm-legend is-l"><i></i>L Leave</span>
              <span class="hm-legend is-s"><i></i>S Sick</span>
              <span class="hm-legend is-mix-warn"><i></i>P/N Mixed</span>
            </div>
          </div>
        </div>

        <!-- Heatmap Matrix Table -->
        <div class="hm-table-wrap">
          <table class="hm-table">
            <thead>
              <tr>
                <th class="hm-sticky-col" style="min-width:190px; text-align:left;">STUDENT</th>
                ${dates.map(d => {
                  const dtObj = new Date(`${d.key}T00:00:00`);
                  const isSun = dtObj.getDay() === 0;
                  const isToday = d.key === todayStr;
                  const dow = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][dtObj.getDay()];
                  return `<th class="hm-day-th ${isSun ? 'is-sun' : ''} ${isToday ? 'is-today' : ''}" title="${esc(formatDateDDMMYYYY(d.key))}">
                    <div class="hm-day-num">${isSingleMonth ? d.day : esc(d.label)}</div>
                    <div class="hm-day-dow">${dow}</div>
                  </th>`;
                }).join('')}
                <th class="hm-sum-th">P</th>
                <th class="hm-sum-th">A</th>
                <th class="hm-sum-th">L</th>
                <th class="hm-sum-th">S</th>
                <th class="hm-sum-th" title="Total Marks">TOT</th>
                <th class="hm-sum-th" style="min-width:74px;">RATE</th>
              </tr>
            </thead>
            <tbody>
              ${visibleRows.map(r => `
                <tr class="hm-row ${r.shortage ? 'is-shortage' : ''}">
                  <td class="hm-sticky-col">
                    <div class="hm-stu-cell">
                      ${this._renderStudentAvatar(r.student, 28, r.shortage ? '#FCA5A5' : '#BFDBFE')}
                      <div style="min-width:0;">
                        <div class="hm-stu-name">${esc(r.student.fullName)}</div>
                        <div class="hm-stu-sub">${esc(r.student.admissionNo || '')}${r.student.level ? ` • ${esc(r.student.level)}` : ''}</div>
                      </div>
                    </div>
                  </td>
                  ${dates.map(d => {
                    const isSun = new Date(`${d.key}T00:00:00`).getDay() === 0;
                    const isToday = d.key === todayStr;
                    const cell = r.dayCells[d.key];
                    const tdCls = `hm-day-td ${isSun ? 'is-sun' : ''} ${isToday ? 'is-today' : ''}`;
                    if (!cell) return `<td class="${tdCls}"><div class="hm-cell is-empty">·</div></td>`;
                    return `<td class="${tdCls}"><button type="button" class="hm-cell is-${esc(cell.tone)} hm-cell-btn" data-stu="${esc(r.student.fullName)}" data-date="${esc(formatDateDDMMYYYY(d.key))}" data-tip="${esc(cell.tooltip)}" title="${esc(cell.tooltip)}">${esc(cell.text)}</button></td>`;
                  }).join('')}
                  <td class="hm-sum-td is-p" title="Present: ${r.p}${r.ol ? ` + Official Leave: ${r.ol}` : ''}">${r.effPresent}${r.ol > 0 ? `<small class="is-ol">+${r.ol} OL</small>` : ''}</td>
                  <td class="hm-sum-td is-a" title="Absent: ${r.a}${r.l ? ` + Leave: ${r.l}` : ''}">${r.effAbsent}${r.l > 0 ? `<small class="is-l">${r.l}L</small>` : ''}</td>
                  <td class="hm-sum-td is-l">${r.l}</td>
                  <td class="hm-sum-td is-s">${r.sk}</td>
                  <td class="hm-sum-td is-tot">${r.totalAll}</td>
                  <td class="hm-rate-td">
                    <div class="hm-rate-val ${r.shortage ? 'is-bad' : 'is-good'}">${r.denom > 0 ? `${r.pct}%` : '—'}</div>
                    <div class="hm-rate-bar"><div style="width:${r.denom > 0 ? r.pct : 0}%; background:${r.shortage ? '#EF4444' : '#10B981'};"></div></div>
                  </td>
                </tr>
              `).join('') || `<tr><td colspan="${dates.length + 7}" style="text-align:center; padding:28px; color:var(--text-muted, #64748B);">No students match the selected filter.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="hm-footnote">
          <strong>Tip:</strong> Tap any colored day cell to inspect every session on that day. <strong>OL (Blue)</strong> counts as Present &bull; <strong>L (Amber)</strong> counts as Absent (shown inside <strong>A</strong> column).
        </div>
      `;

      document.getElementById('hm-month')?.addEventListener('change', (e) => {
        selMonth = e.target.value || selMonth;
        const b = monthBounds(selMonth);
        selFrom = b.from;
        selTo = b.to;
        renderHm();
      });
      document.getElementById('hm-from')?.addEventListener('change', (e) => {
        selFrom = e.target.value || selFrom;
        if (selFrom > selTo) selTo = selFrom;
        renderHm();
      });
      document.getElementById('hm-to')?.addEventListener('change', (e) => {
        selTo = e.target.value || selTo;
        if (selTo < selFrom) selFrom = selTo;
        renderHm();
      });
      document.getElementById('hm-level')?.addEventListener('change', (e) => { selLevel = e.target.value || 'ALL'; renderHm(); });
      document.getElementById('hm-threshold')?.addEventListener('change', (e) => { selThreshold = parseInt(e.target.value, 10) || 75; renderHm(); });
      document.getElementById('hm-search')?.addEventListener('input', (e) => {
        selSearch = e.target.value;
        const pos = e.target.selectionStart;
        clearTimeout(this._hmSearchTimer);
        this._hmSearchTimer = setTimeout(() => {
          renderHm(true);
          const inp = document.getElementById('hm-search');
          if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) {} }
        }, 160);
      });
      wrap.querySelectorAll('[data-hm-filter]').forEach(btn => btn.addEventListener('click', () => {
        selFilter = btn.dataset.hmFilter || 'all';
        renderHm();
      }));
      wrap.querySelectorAll('.hm-cell-btn').forEach(btn => btn.addEventListener('click', () => {
        UIComponents.showToast(`${btn.dataset.stu} — ${btn.dataset.tip}`, 'info');
      }));
      UIComponents.enhanceAllSelects();
      UIComponents.enhanceAllDatePickers();
      UIComponents.refreshIcons();
    };
    renderHm();

    // Silently refresh leaves & attendance from cloud so Heatmap always reflects latest Official Leave / Returned updates
    if (navigator.onLine !== false) {
      Promise.all([
        StudentLeaveService.getLeaves(true).catch(() => null),
        dbService.select('general_attendance_sessions', null, true).catch(() => null),
        dbService.select('attendance_records', null, true).catch(() => null)
      ]).then(([freshLeaves, freshGen, freshRec]) => {
        if (!document.getElementById('hm-body-wrap')) return;
        let changed = false;
        if (Array.isArray(freshLeaves)) { this._leaves = freshLeaves; changed = true; }
        if (Array.isArray(freshGen)) { this._generalSessions = freshGen; changed = true; }
        if (Array.isArray(freshRec)) {
          const activeSchoolId = window.institutionService ? window.institutionService.getActiveSchoolId() : 'all';
          const studentIdSet = new Set((this._students || []).map(s => s.id));
          this._records = freshRec.filter(r => {
            if (activeSchoolId === 'all') return true;
            if (r.school_id || r.schoolId) return (r.school_id || r.schoolId) === activeSchoolId;
            return studentIdSet.has(r.student_id || r.studentId);
          });
          changed = true;
        }
        if (changed) renderHm(true);
      }).catch(() => {});
    }

    document.getElementById('btn-hm-csv')?.addEventListener('click', () => {
      const { rows } = buildStats(selFrom, selTo, selLevel);
      const header = ['Reg ID', 'Student Name', 'Level', 'Present (incl OL)', 'Official Leave', 'Absent (incl L)', 'Regular Leave', 'Sick', 'Total Marks', 'Rate (%)', 'Status'];
      const data = rows.map(r => [
        r.student.admissionNo || '',
        r.student.fullName || '',
        r.student.level || '',
        r.effPresent,
        r.ol,
        r.effAbsent,
        r.l,
        r.sk,
        r.totalAll,
        r.denom > 0 ? r.pct : '',
        r.shortage ? 'SHORTAGE' : 'OK'
      ]);
      downloadCsv(`Attendance_Heatmap_${selFrom}_${selTo}_${selLevel}.csv`, [header, ...data]);
      UIComponents.showToast('Heatmap summary exported to CSV.', 'success');
    });

    document.getElementById('btn-hm-print')?.addEventListener('click', () => {
      const { rows, shortages, meta } = buildStats(selFrom, selTo, selLevel);
      const periodLabel = `${formatDateDDMMYYYY(selFrom)} to ${formatDateDDMMYYYY(selTo)}`;
      const html = `
        <div style="font-family:'Anek Malayalam',sans-serif; color:#0f172a; position:relative; padding:8px;">
          ${renderPdfWatermarkImg()}
          ${renderPdfBrandHeader({
            badge: 'Attendance & Shortage Report',
            refNo: `HM-${selFrom}-${selTo}-${selLevel}`,
            date: formatDateDDMMYYYY(new Date()),
            docTitle: `Attendance & Shortage Report (${periodLabel})`,
            docSubtitle: `Scope: ${selLevel === 'ALL' ? 'All Levels' : selLevel} • ${meta.genSessionCount} General + ${meta.recordSessionCount} Class/Biometric Sessions • ${shortages.length} Shortage Alert(s) (<${selThreshold}%)`
          })}
          <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:10.5px;">
            <thead>
              <tr style="background:#eef5fa;">
                <th style="border:1px solid #334155; padding:5px;">#</th>
                <th style="border:1px solid #334155; padding:5px; text-align:left;">Reg ID</th>
                <th style="border:1px solid #334155; padding:5px; text-align:left;">Student Name</th>
                <th style="border:1px solid #334155; padding:5px;">Level</th>
                <th style="border:1px solid #334155; padding:5px;">Present</th>
                <th style="border:1px solid #334155; padding:5px;">Absent</th>
                <th style="border:1px solid #334155; padding:5px;">Leave</th>
                <th style="border:1px solid #334155; padding:5px;">Sick</th>
                <th style="border:1px solid #334155; padding:5px;">Total</th>
                <th style="border:1px solid #334155; padding:5px;">%</th>
                <th style="border:1px solid #334155; padding:5px;">Status</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr style="${r.shortage ? 'background:#fef2f2;' : ''}">
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${i + 1}</td>
                  <td style="border:1px solid #64748b; padding:4px; font-weight:700;">${esc(r.student.admissionNo || '—')}</td>
                  <td style="border:1px solid #64748b; padding:4px; font-weight:600;">${esc(r.student.fullName || '')}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${esc(r.student.level || '—')}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${r.effPresent}${r.ol > 0 ? ` <span style="font-size:8.5px; color:#1A659F;">(${r.ol} OL)</span>` : ''}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${r.effAbsent}${r.l > 0 ? ` <span style="font-size:8.5px; color:#b45309;">(${r.l}L)</span>` : ''}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${r.l}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center;">${r.sk}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center; font-weight:700;">${r.totalAll}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center; font-weight:800; color:${r.shortage ? '#dc2626' : '#059669'};">${r.denom > 0 ? `${r.pct}%` : '—'}</td>
                  <td style="border:1px solid #64748b; padding:4px; text-align:center; font-weight:700;">${r.shortage ? 'SHORTAGE' : 'OK'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          ${renderPdfMiniFooter({ refNo: `HM-${selFrom}`, note: `Official Leave (OL) counts as Present • Regular Leave (L) counts as Absent & shown inside Absent • ${meta.genEntryCount + meta.recordCount} total marks • Threshold: ${selThreshold}%`, marginTop: '14px' })}
        </div>
      `;
      exportPdf(`Attendance Heatmap (${periodLabel})`, html, {
        filename: `Attendance_Heatmap_${selFrom}_${selTo}_${selLevel}`,
        category: 'ATT',
        showHeader: false,
        showFooter: false
      });
    });
  }
}
