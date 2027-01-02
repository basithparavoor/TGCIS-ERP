/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Exam Halls, Day-by-Day Timetable,
 * Non-Mixing Bench Seating (A-Z / A1, A2), Hall Tickets, Door Charts,
 * Sitting-Order Sign Sheets & Main Notice Board Summaries.
 */

import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h } from './config.js';
import { authService } from './auth-service.js';
import { dbService } from './supabase-client.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { downloadCsv, exportPdf, formatPdfFilename, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg, renderPrincipalSignImg, resolvePdfLogoUrl } from './export-utils.js';
import { QuranExamModule } from './quran-exam-module.js';
import { QuestionPaperModule } from './question-paper-module.js';
import { WindowPermissionsService } from './window-permissions.js';
import { PermissionEngine } from './permission-engine.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');
const _stuInitials = (name) => {
  const parts = String(name || 'ST').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'ST';
};
const renderExamStudentAvatar = (student, size = 34, clickable = true) => {
  const name = student?.fullName || student?.name || 'Student';
  const safeName = esc(name);
  const initials = esc(_stuInitials(name));
  const photo = String(student?.photo || '').trim();
  const base = `width:${size}px; height:${size}px; border-radius:50%; flex-shrink:0; display:inline-flex; align-items:center; justify-content:center; font-size:${Math.round(size * 0.34)}px; font-weight:800; color:#1A659F; background:#e0f2fe; border:1.5px solid #bae6fd; overflow:hidden;`;
  if (photo) {
    return `<span class="${clickable ? 'exlog-stu-avatar' : ''}" ${clickable ? `data-photo="${esc(photo)}" data-name="${safeName}" title="Click to preview photo"` : ''} style="${base}${clickable ? ' cursor:pointer;' : ''}"><img src="${esc(photo)}" alt="${safeName}" style="width:100%; height:100%; object-fit:cover; object-position:top; display:block;" onerror="this.remove(); this.parentElement.textContent='${initials}'; this.parentElement.style.cursor='default';"></span>`;
  }
  return `<span style="${base}">${initials}</span>`;
};
const EXAM_CONTROLLER_NAME = 'BASITH ADANY';
const controllerSignUrl = () => {
  try { return new URL('./assets/exam-controller-sign.png', window.location.href).href; } catch (_) { return './assets/exam-controller-sign.png'; }
};
const renderControllerSignImg = (maxH = 42, align = 'center') => {
  const jc = align === 'right' ? 'flex-end' : align === 'left' ? 'flex-start' : 'center';
  return `<div style="display:flex; align-items:flex-end; justify-content:${jc}; height:${maxH + 2}px; margin-bottom:2px;"><img src="${esc(controllerSignUrl())}" alt="Controller Signature" style="max-height:${maxH}px; max-width:118px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;" /></div>`;
};
const CIS_JAN_2027_TERM = 'CIS Final Examination, Jan - 2027';
const CIS_JAN_2027_SEED_KEY = 'tgcis_seeded_cis_jan_2027_v1';
const HALLS_H1_H4_SEED_KEY = 'tgcis_seeded_halls_h1_h4_v1';
const DEFAULT_EXAM_HALLS_H1_H4 = [
  { id: 'hall_h1', hallCode: 'H1', hallName: 'Exam Hall H1', benchCount: 8, seatsPerBench: 2, benchesPerRow: 2, capacity: 16, seatingRule: 'mix_levels', roomLocation: '4+4 Bench Layout (A–H)' },
  { id: 'hall_h2', hallCode: 'H2', hallName: 'Exam Hall H2', benchCount: 8, seatsPerBench: 2, benchesPerRow: 2, capacity: 16, seatingRule: 'mix_levels', roomLocation: '4+4 Bench Layout (A–H)' },
  { id: 'hall_h3', hallCode: 'H3', hallName: 'Exam Hall H3', benchCount: 8, seatsPerBench: 2, benchesPerRow: 2, capacity: 16, seatingRule: 'mix_levels', roomLocation: '4+4 Bench Layout (A–H)' },
  { id: 'hall_h4', hallCode: 'H4', hallName: 'Exam Hall H4', benchCount: 8, seatsPerBench: 2, benchesPerRow: 2, capacity: 16, seatingRule: 'mix_levels', roomLocation: '4+4 Bench Layout (A–H)' }
];

const CIS_JAN_2027_SCHEDULE = [
  { date: '2027-01-03', start: '07:00', end: '09:00', papers: { 'Level 1': ['QURAN'], 'Level 2': ['QURAN'], 'Level 3': ['QURAN'], 'Level 4': ['QURAN'], 'Level 5': ['QURAN'] } },
  { date: '2027-01-05', start: '07:00', end: '09:00', papers: { 'Level 1': ['MINHAJ'], 'Level 2': ['FIQH'], 'Level 3': ['THAZKIYA'], 'Level 4': ['FIQH'], 'Level 5': ['FIQH'] } },
  { date: '2027-01-07', start: '07:00', end: '09:00', papers: { 'Level 1': ['FIQH'], 'Level 2': ['AQAID'], 'Level 3': ['RIYAZ SALIHIN'], 'Level 4': ['THAFSEER'], 'Level 5': ['MISHKATH'] } },
  { date: '2027-01-09', start: '07:00', end: '09:00', papers: { 'Level 1': ['SARF'], 'Level 2': ['SARF'], 'Level 3': ['SARF'], 'Level 4': ['THAQWEEM'], 'Level 5': ['NAHV'] } },
  { date: '2027-01-11', start: '07:00', end: '09:00', papers: { 'Level 1': ['AKHLAKH'], 'Level 2': ['ENGLISH'], 'Level 3': ['FIQH'], 'Level 4': ['MUQADDIMA', 'ARABIC'], 'Level 5': ['TAFSEER'] } },
  { date: '2027-01-13', start: '07:00', end: '09:00', papers: { 'Level 1': ['ENGLISH'], 'Level 2': ['ARABIC'], 'Level 3': ['NAHV'], 'Level 4': ['MISHKATH'], 'Level 5': ['MANTIQ'] } },
  { date: '2027-01-14', start: '07:00', end: '09:00', papers: { 'Level 1': ['AQEEDA'], 'Level 2': ['MINHAJ'], 'Level 3': ['ARB & ENG'], 'Level 4': ['QAWAID'], 'Level 5': ['ARABIC'] } }
];

export function benchIndexToCode(benchNo) {
  let n = Math.max(1, Number(benchNo) || 1);
  let code = '';
  while (n > 0) {
    n -= 1;
    code = String.fromCharCode(65 + (n % 26)) + code;
    n = Math.floor(n / 26);
  }
  return code;
}

export function formatSeatLabel(benchNo, seatPos) {
  return `${benchIndexToCode(benchNo)}${Number(seatPos) || 1}`;
}

function getDayName(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { weekday: 'long' });
}

function fmtDateFull(isoDate) {
  if (!isoDate) return '—';
  const day = getDayName(isoDate);
  return `${day ? day + ', ' : ''}${formatDateDDMMYYYY(isoDate)}`;
}

function fmtTimeRange(start, end) {
  const s = start ? formatTime12h(start) : '';
  const e = end ? formatTime12h(end) : '';
  return s && e ? `${s} – ${e}` : (s || e || '—');
}

function matchStudentToTarget(student, levelOrClass) {
  if (!levelOrClass || levelOrClass === 'All') return true;
  const target = String(levelOrClass).trim().toLowerCase();
  const sLv = String(student.level || '').trim().toLowerCase();
  const sGr = String(student.grade || student.class || '').trim().toLowerCase();
  return sLv === target || sGr === target;
}

function getStudentExamKey(student) {
  return String(student.level || student.grade || 'Unassigned').trim();
}

export class ExamLogisticsModule {
  static _onDutiesChanged = null;
  static _subTab = 'halls'; // 'halls' | 'timetable' | 'seating' | 'tickets' | 'marks' | 'invigilators'
  static _selectedHallId = '';
  static _selectedDate = '';
  static _termFilter = 'all';
  static _streamFilter = 'all';
  static _ticketSearch = '';
  static _ticketLevelFilter = 'all';
  static _marksTermFilter = 'all';
  static _marksLevelFilter = 'all';
  static _marksDateFilter = 'all';
  static _feeTermFilter = 'all';
  static _feeLevelFilter = 'all';
  static _feeStatusFilter = 'all';
  static _feeSearch = '';
  static _examSeasons = []; // [{ id, name, academicYear, startDate, endDate, status }]
  static _currentExamName = '';
  static _examFilterInit = false;
  static _halls = [];
  static _quranHalls = [];
  static _timetable = [];
  static _arrangements = []; // exam_day_arrangements
  static _marks = []; // exam_marks
  static _examAttendance = []; // exam_attendance
  static _feeConfigs = []; // exam_fee_configs
  static _feePayments = []; // exam_fee_payments
  static _invigilators = [];
  static _students = [];
  static _staff = [];

  static async _ensureCisJan2027Seeded(force = false) {
    const activeSchool = institutionService.getActiveSchoolId();
    // Seed CIS Jan 2027 timetable ONLY for TGCIS-MAJHIKHANDA ('tgcis')
    if (activeSchool && activeSchool !== 'all' && activeSchool !== 'tgcis') return;
    if (!force) {
      try {
        if (localStorage.getItem(CIS_JAN_2027_SEED_KEY) === '1') return;
      } catch (_) {}
    }
    const existing = await dbService.select('exam_timetable').catch(() => []);
    const hasSeed = (existing || []).some((t) => t.term === CIS_JAN_2027_TERM && (!t.schoolId || t.schoolId === 'tgcis'));
    if (hasSeed && !force) {
      try { localStorage.setItem(CIS_JAN_2027_SEED_KEY, '1'); } catch (_) {}
      return;
    }
    const schoolId = 'tgcis';
    for (const day of CIS_JAN_2027_SCHEDULE) {
      for (const [level, subjects] of Object.entries(day.papers)) {
        for (const subject of subjects) {
          const slug = `${day.date}_${level}_${subject}`.replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();
          await dbService.upsert('exam_timetable', {
            id: `cis27_${slug}`,
            schoolId,
            examDate: day.date,
            startTime: day.start,
            endTime: day.end,
            examStream: 'Hostel / Madrassa Exam',
            term: CIS_JAN_2027_TERM,
            levelOrClass: level,
            subject,
            maxMarks: 100,
            passMarks: 33
          });
        }
      }
    }
    try { localStorage.setItem(CIS_JAN_2027_SEED_KEY, '1'); } catch (_) {}
  }

  static async _ensureHallsH1H4Seeded(force = false) {
    const activeSchool = institutionService.getActiveSchoolId();
    // Seed default H1-H4 halls ONLY for TGCIS-MAJHIKHANDA ('tgcis')
    if (activeSchool && activeSchool !== 'all' && activeSchool !== 'tgcis') return;
    if (!force) {
      try {
        if (localStorage.getItem(HALLS_H1_H4_SEED_KEY) === '1') return;
      } catch (_) {}
    }
    const existing = await dbService.select('exam_halls').catch(() => []);
    if ((existing || []).some((h) => !h.schoolId || h.schoolId === 'tgcis') && !force) {
      try { localStorage.setItem(HALLS_H1_H4_SEED_KEY, '1'); } catch (_) {}
      return;
    }
    const schoolId = 'tgcis';
    for (const h of DEFAULT_EXAM_HALLS_H1_H4) {
      await dbService.upsert('exam_halls', { ...h, schoolId });
    }
    try { localStorage.setItem(HALLS_H1_H4_SEED_KEY, '1'); } catch (_) {}
  }

  static async render(container, initialSubTab = null) {
    if (initialSubTab) this._subTab = initialSubTab;
    this._container = container;
    this._onDutiesChanged = null;

    if (this._isAdminUser()) {
      await Promise.all([
        this._ensureCisJan2027Seeded(false),
        this._ensureHallsH1H4Seeded(false)
      ]);
    }

    let rawHalls = [], rawQuranHalls = [], rawTT = [], rawArr = [], rawMarks = [], rawExamAtt = [], rawFeeCfg = [], rawFeePay = [], rawInv = [], rawStudents = [], rawStaff = [], rawProfiles = [], rawAppSettings = [];
    const forceCloud = typeof navigator === 'undefined' || navigator.onLine !== false;
    try {
      [rawHalls, rawQuranHalls, rawTT, rawArr, rawMarks, rawExamAtt, rawFeeCfg, rawFeePay, rawInv, rawStudents, rawStaff, rawProfiles, rawAppSettings] = await Promise.all([
        dbService.select('exam_halls').catch(() => []),
        dbService.select('quran_exam_halls').catch(() => []),
        dbService.select('exam_timetable').catch(() => []),
        dbService.select('exam_day_arrangements').catch(() => []),
        dbService.select('exam_marks').catch(() => []),
        dbService.select('exam_attendance').catch(() => []),
        dbService.select('exam_fee_configs', null, forceCloud).catch(() => []),
        dbService.select('exam_fee_payments', null, forceCloud).catch(() => []),
        dbService.select('exam_invigilators').catch(() => []),
        dbService.select('students', null, forceCloud).catch(() => []),
        dbService.select('staff_directory').catch(() => []),
        dbService.select('profiles').catch(() => []),
        dbService.select('app_settings').catch(() => [])
      ]);
    } catch (e) {
      console.warn('Exam logistics load error:', e);
    }

    const activeSchoolId = institutionService.getActiveSchoolId();
    // Rows without schoolId belong strictly to TGCIS-MAJHIKHANDA ('tgcis') — never leak to other campuses!
    const matchSchool = (r) => {
      const rowSid = String(r?.schoolId || r?.school_id || 'tgcis').toLowerCase();
      if (!activeSchoolId || activeSchoolId === 'all') return true;
      return rowSid === String(activeSchoolId).toLowerCase();
    };

    this._halls = (rawHalls || []).filter(matchSchool).sort((a, b) => String(a.hallCode || '').localeCompare(String(b.hallCode || ''), undefined, { numeric: true }));
    this._quranHalls = (rawQuranHalls || []).filter(matchSchool).sort((a, b) => String(a.hallCode || '').localeCompare(String(b.hallCode || ''), undefined, { numeric: true }));
    this._timetable = (rawTT || []).filter(matchSchool).sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    this._arrangements = (rawArr || []).filter(matchSchool);
    this._marks = (rawMarks || []).filter(matchSchool);
    this._examAttendance = (rawExamAtt || []).filter(matchSchool);
    this._feeConfigs = (rawFeeCfg || []).filter(matchSchool);
    this._feePayments = (rawFeePay || []).filter(matchSchool);
    this._hydrateExamSeasons(rawAppSettings, activeSchoolId);
    this._invigilators = (rawInv || []).filter(matchSchool).sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    const filteredBySchool = institutionService.filterByActiveSchool(rawStudents || []);
    // Ensure Exam Fee collectors always see all students even if their profile lacks a campus tag
    const stuSource = (filteredBySchool.length > 0 || !(rawStudents || []).length) ? filteredBySchool : (rawStudents || []);
    this._students = [...stuSource]
      .sort((a, b) => String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true }));

    // Unified, deduplicated staff list (merge staff_directory + profiles by email / normalized name / id)
    // Prefer profiles UUID as `id` so logged-in user.id matches handover/collector assignments,
    // while keeping the richer staff_directory name & designation.
    const normName = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const normEmail = (v) => String(v || '').trim().toLowerCase();
    const staffEntries = [];
    const findMatch = (id, email, name) => staffEntries.find((e) =>
      (id && e.id === id) ||
      (email && e.email && e.email === email) ||
      (name && e.normName && e.normName === name)
    );
    (rawStaff || []).forEach((s) => {
      const displayName = String(s.name || s.fullName || '').trim();
      if (!displayName) return;
      const email = normEmail(s.email);
      const nn = normName(displayName);
      if (findMatch(s.id, email, nn)) return;
      staffEntries.push({
        id: s.id,
        email,
        normName: nn,
        name: displayName,
        role: s.designation || s.role || 'Faculty'
      });
    });
    (rawProfiles || []).forEach((p) => {
      if (!p.role || ['student', 'parent', 'pending'].includes(p.role)) return;
      const displayName = String(p.fullName || p.name || '').trim();
      if (!displayName) return;
      const email = normEmail(p.email);
      const nn = normName(displayName);
      const existing = findMatch(p.id, email, nn);
      if (existing) {
        // Upgrade ID to auth profile UUID so teacher login matches assignedTeacherId cleanly
        if (p.id && /^[0-9a-f-]{32,36}$/i.test(String(p.id))) existing.id = p.id;
        if (!existing.email && email) existing.email = email;
        return;
      }
      staffEntries.push({
        id: p.id,
        email,
        normName: nn,
        name: displayName,
        role: p.role
      });
    });
    this._staff = staffEntries
      .map(({ id, name, role, email }) => ({ id, name, role, email }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));

    if (!this._selectedHallId || !this._halls.some((h) => h.id === this._selectedHallId)) {
      this._selectedHallId = this._halls[0]?.id || '';
    }

    const examDates = this._getExamDates();
    if (!this._selectedDate || (examDates.length && !examDates.includes(this._selectedDate) && !this._arrangements.some((a) => a.examDate === this._selectedDate))) {
      this._selectedDate = examDates[0] || new Date().toISOString().slice(0, 10);
    }

    const totalSeats = this._halls.reduce((s, h) => s + Number(h.capacity || (Number(h.benchCount || 5) * Number(h.seatsPerBench || 2))), 0);
    const activeArr = this._getDayArrangement(this._selectedDate);
    const daySeatedCount = activeArr?.seats?.length || 0;

    // Granular tab visibility: Finance / Exam-Fee-Only users see Exam Fees (plus Invigilators if assigned)
    const allowedTabs = this._getAllowedSubTabs();
    const isFeeOnlyUser = allowedTabs.length <= 2 && allowedTabs.includes('fees');
    if (!allowedTabs.includes(this._subTab)) {
      this._subTab = allowedTabs[0] || 'fees';
    }
    const showTab = (id) => allowedTabs.includes(id);

    container.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:16px;">
        ${(activeSchoolId && activeSchoolId !== 'all' && activeSchoolId !== 'tgcis') ? `
          <div style="padding:11px 16px; border-radius:12px; background:#fffbeb; border:1px solid #fcd34d; color:#92400e; font-size:0.84rem; font-weight:600; display:flex; align-items:center; gap:8px;">
            <i data-lucide="info" style="width:16px;height:16px;flex-shrink:0;"></i>
            <span>Current exam timetable, halls, exam fees, and arrangements are configured for <strong>TGCIS-MAJHIKHANDA</strong> only. Switch campus to TGCIS-MAJHIKHANDA to manage them, or add new campus-specific records below later.</span>
          </div>
        ` : ''}
        ${!isFeeOnlyUser ? `
        <!-- Mini KPI Bar -->
        <div class="kpi-grid">
          ${UIComponents.renderKpiCard({ title: 'Exam Halls', value: this._halls.length, icon: 'building-2', color: 'blue', subtitle: `${totalSeats} Persistent Seats` })}
          ${UIComponents.renderKpiCard({ title: 'Exam Days / Papers', value: `${examDates.length} / ${this._timetable.length}`, icon: 'calendar-clock', color: 'purple', subtitle: 'Dates & Level Subjects' })}
          ${UIComponents.renderKpiCard({ title: 'Seated (Selected Day)', value: `${daySeatedCount} / ${this._students.length}`, icon: 'armchair', color: 'emerald', subtitle: this._selectedDate ? formatDateDDMMYYYY(this._selectedDate) : 'Pick Day' })}
          ${UIComponents.renderKpiCard({ title: 'Invigilator Duties', value: this._invigilators.length, icon: 'user-check', color: 'amber', subtitle: 'Assigned Faculty' })}
        </div>
        ` : ''}

        ${(() => {
          const allTerms = this._getAllExamTerms();
          const curDefault = this._getCurrentExamName();
          const isAdminBar = this._isAdminUser();
          const activeSel = this._termFilter || curDefault;
          if (isFeeOnlyUser && allTerms.length <= 1) return '';
          return `
            <div class="card" style="padding:10px 14px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; border-left:4px solid #1A659F;">
              <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <span style="display:inline-flex; align-items:center; gap:6px; font-size:0.8rem; font-weight:800; color:var(--text-main); text-transform:uppercase; letter-spacing:0.04em;">
                  <i data-lucide="calendar-range" style="width:15px; height:15px; color:#1A659F;"></i> Active Exam:
                </span>
                <select class="form-select" id="exlog-global-exam-filter" style="height:36px; min-width:220px; border-radius:10px; font-weight:700;">
                  <option value="all" ${activeSel === 'all' ? 'selected' : ''}>All Exams (${allTerms.length})</option>
                  ${allTerms.map((t) => `<option value="${esc(t)}" ${activeSel === t ? 'selected' : ''}>${esc(t)}${t === curDefault ? ' ★ (Current)' : ''}</option>`).join('')}
                </select>
                ${activeSel !== 'all' && activeSel === curDefault ? '<span class="badge badge-success" style="font-size:0.7rem;">Current Exam</span>' : ''}
              </div>
              ${isAdminBar ? `
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-exlog-manage-exams"><i data-lucide="settings-2"></i> Manage Exams</button>
                  <button type="button" class="btn btn-primary btn-sm" id="btn-exlog-add-exam"><i data-lucide="plus"></i> Add Exam</button>
                </div>
              ` : ''}
            </div>
          `;
        })()}

        ${allowedTabs.length > 1 ? `
        <!-- Sub-navigation tabs (auto-dropdown via tab-dropdown.js) -->
        <div class="tms-segmented-tabs">
          ${showTab('halls') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'halls' ? 'active' : ''}" data-exlog-tab="halls">
            <i data-lucide="building-2"></i><span>Exam Halls</span><span class="tab-badge">${this._halls.length}</span>
          </button>` : ''}
          ${showTab('timetable') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'timetable' ? 'active' : ''}" data-exlog-tab="timetable">
            <i data-lucide="calendar-clock"></i><span>Exam Days &amp; Timetable</span><span class="tab-badge">${this._timetable.length}</span>
          </button>` : ''}
          ${showTab('seating') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'seating' ? 'active' : ''}" data-exlog-tab="seating">
            <i data-lucide="layout-grid"></i><span>Daily Hall Arrangement</span><span class="tab-badge">${daySeatedCount}</span>
          </button>` : ''}
          ${showTab('fees') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'fees' ? 'active' : ''}" data-exlog-tab="fees">
            <i data-lucide="indian-rupee"></i><span>Exam Fees</span><span class="tab-badge">${this._feePayments.length}</span>
          </button>` : ''}
          ${showTab('tickets') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'tickets' ? 'active' : ''}" data-exlog-tab="tickets">
            <i data-lucide="ticket"></i><span>Hall Tickets</span><span class="tab-badge">${this._students.length}</span>
          </button>` : ''}
          ${showTab('marks') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'marks' ? 'active' : ''}" data-exlog-tab="marks">
            <i data-lucide="clipboard-check"></i><span>Marks &amp; Results</span><span class="tab-badge">${this._timetable.filter((t) => t.marksStatus === 'published').length}</span>
          </button>` : ''}
          ${showTab('invigilators') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'invigilators' ? 'active' : ''}" data-exlog-tab="invigilators">
            <i data-lucide="user-check"></i><span>${isFeeOnlyUser ? 'My Invigilation Duty' : 'Invigilators'}</span><span class="tab-badge">${isFeeOnlyUser ? this._getMyInvigilatorDuties(authService.getCurrentUser() || {}, true).length : this._invigilators.length}</span>
          </button>` : ''}
          ${showTab('quran') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'quran' ? 'active' : ''}" data-exlog-tab="quran">
            <i data-lucide="book-open"></i><span>Quran &amp; Hifz Exam</span>
          </button>` : ''}
          ${showTab('qpaper') ? `<button type="button" class="tms-tab-pill ${this._subTab === 'qpaper' ? 'active' : ''}" data-exlog-tab="qpaper">
            <i data-lucide="file-text"></i><span>Question Papers (A5)</span>
          </button>` : ''}
        </div>
        ` : ''}

        <div id="exlog-body">
          ${this._subTab === 'halls' ? this._renderHallsView() : ''}
          ${this._subTab === 'timetable' ? this._renderTimetableView() : ''}
          ${this._subTab === 'seating' ? this._renderSeatingView() : ''}
          ${this._subTab === 'fees' ? this._renderExamFeesView() : ''}
          ${this._subTab === 'tickets' ? this._renderHallTicketsView() : ''}
          ${this._subTab === 'marks' ? this._renderMarksView() : ''}
          ${this._subTab === 'invigilators' ? this._renderInvigilatorsView() : ''}
          ${this._subTab === 'quran' ? '<div id="exlog-quran-mount"></div>' : ''}
          ${this._subTab === 'qpaper' ? '<div id="exlog-qpaper-mount"></div>' : ''}
        </div>
      </div>
    `;

    this._bindEvents(container);
    if (this._subTab === 'quran') {
      const qMount = container.querySelector('#exlog-quran-mount');
      if (qMount) {
        await QuranExamModule.render(qMount, { students: this._students, staff: this._staff, timetable: this._timetable, invigilators: this._invigilators });
      }
    }
    if (this._subTab === 'qpaper') {
      const qpMount = container.querySelector('#exlog-qpaper-mount');
      if (qpMount) {
        await QuestionPaperModule.render(qpMount, { timetable: this._timetable });
      }
    }
    if (this._subTab === 'seating' && this._isQuranExamDay(this._selectedDate)) {
      const sqMount = container.querySelector('#seating-quran-mount');
      if (sqMount) {
        await QuranExamModule.render(sqMount, { students: this._students, staff: this._staff, timetable: this._timetable, invigilators: this._invigilators });
      }
    }
    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
  }

  static _getExamDates() {
    const s = new Set();
    this._timetable.forEach((t) => { if (t.examDate) s.add(t.examDate); });
    return Array.from(s).sort();
  }

  static _getFilterLevelsForTerm(term = null) {
    const relevant = (term && term !== 'all')
      ? this._timetable.filter((t) => t.term === term)
      : this._timetable;
    const isSchoolOnly = relevant.length > 0 && relevant.every((t) => (t.examStream || 'Hostel / Madrassa Exam') === 'School Exam');
    if (isSchoolOnly) {
      return [...(TMS_CONFIG.academic.classes || [])];
    }
    const configured = TMS_CONFIG.academic.levels || [];
    const fromStudents = this._students.map((s) => s.level).filter(Boolean);
    return Array.from(new Set([...configured, ...fromStudents]))
      .filter((lv) => /^level\s*\d+/i.test(String(lv)))
      .sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  }

  static _getDayArrangement(examDate) {
    if (!examDate) return null;
    const dt = String(examDate).slice(0, 10);
    return this._arrangements.find((a) => String(a.examDate || '').slice(0, 10) === dt) || null;
  }

  static _resolveHallInvigilator(examDate, hall, arrangement = null) {
    const dt = String(examDate || '').slice(0, 10);
    const hId = hall?.id || '';
    const hCode = String(hall?.hallCode || '').trim().toUpperCase();
    const arr = arrangement || (dt ? this._getDayArrangement(dt) : null);

    const normBasith = (v) => (typeof v === 'string' && /^\s*c\.?\s*m\.?\s*basith\s*$/i.test(v)) ? 'BASITH ADANY' : v;

    // 1. Day-specific arrangement invigilator (if explicitly assigned)
    const arrEntry = hId ? arr?.invigilators?.[hId] : null;
    if (arrEntry && (arrEntry.name || arrEntry.staffName)) {
      return { id: arrEntry.id || arrEntry.staffId || '', name: normBasith(arrEntry.name || arrEntry.staffName), source: 'arrangement' };
    }

    // 2. Invigilators tab allocation matching this date + hallId (or hallCode)
    if (dt) {
      const byDay = (this._invigilators || []).find((iv) => {
        const ivDate = String(iv.examDate || iv.exam_date || '').slice(0, 10);
        if (ivDate !== dt) return false;
        if (hId && (iv.hallId === hId || iv.hall_id === hId)) return true;
        if (hCode) {
          const m = String(iv.hallName || iv.hall_name || '').match(/\b(H\d+)\b/i);
          if (m && m[1].toUpperCase() === hCode) return true;
        }
        return false;
      });
      if (byDay && (byDay.staffName || byDay.staff_name)) {
        return { id: byDay.staffId || byDay.staff_id || '', name: normBasith(byDay.staffName || byDay.staff_name), source: 'invigilators' };
      }

      // 3. Quran exam hall invigilator on Quran exam days
      if (this._isQuranExamDay(dt) && hCode) {
        const qh = (this._quranHalls || []).find((q) => String(q.hallCode || '').trim().toUpperCase() === hCode);
        if (qh && qh.invigilatorName) {
          return { id: qh.invigilatorId || '', name: normBasith(qh.invigilatorName), source: 'quran' };
        }
      }
    }

    // 4. Hall default invigilator
    if (hall?.invigilatorName) {
      return { id: hall.invigilatorId || '', name: normBasith(hall.invigilatorName), source: 'default' };
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* TAB 1: Exam Halls (Persistent A-Z Benches, A1/A2 Seats)            */
  /* ------------------------------------------------------------------ */
  static _renderHallsView() {
    const activeArr = this._getDayArrangement(this._selectedDate);
    const countByHall = new Map();
    (activeArr?.seats || []).forEach((s) => {
      countByHall.set(s.hallId, (countByHall.get(s.hallId) || 0) + 1);
    });

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Exam Halls Configuration</h3>
              <p class="card-desc" style="margin-top:2px;">Benches are labeled <strong>A–Z</strong> and seats <strong>A1, A2, B1, B2…</strong> — layout stays permanent across all exam days.</p>
            </div>
            <div class="ind-roster-controls">
              ${this._halls.length ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-hall-door-stickers" title="Download A5 door stickers for all exam halls with hall name and seating capacity"><i data-lucide="door-open"></i> Hall Door Stickers (A5)</button>` : ''}
              ${this._halls.length ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-hall-seat-stickers" title="Download printable A4 seat number cut-out stickers (A1, A2, B1...) for all halls"><i data-lucide="hash"></i> Seat Stickers (A4)</button>` : ''}
              <button type="button" class="btn btn-primary btn-sm" id="btn-hall-add"><i data-lucide="plus"></i> Add Exam Hall</button>
            </div>
          </div>
        </div>
        ${this._halls.length ? `
          <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 290px), 1fr)); gap:14px;">
            ${this._halls.map((h) => {
              const benches = Math.max(1, Number(h.benchCount || 5));
              const spb = Math.max(1, Number(h.seatsPerBench || 2));
              const cap = Number(h.capacity || benches * spb);
              const lastBench = benchIndexToCode(benches);
              const used = countByHall.get(h.id) || 0;
              const pct = Math.min(100, Math.round((used / Math.max(1, cap)) * 100));
              return `
                <div class="card" style="padding:16px; border:1px solid var(--border-color); margin:0;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:10px;">
                    <div>
                      <span class="tms-id-badge" style="margin-bottom:4px; display:inline-block;">${esc(h.hallCode)}</span>
                      <h4 style="margin:2px 0 0; font-size:1rem; font-weight:800;">${esc(h.hallName)}</h4>
                      <div style="font-size:0.76rem; color:var(--text-muted);">${esc(h.roomLocation || 'Campus Room')} · Benches <strong>A–${lastBench}</strong> (${benches}) × ${spb} seats</div>
                    </div>
                    <div style="display:flex; gap:4px;">
                      <button type="button" class="tms-table-action-btn btn-hall-door-one" data-id="${esc(h.id)}" title="Print A5 Hall Door Sticker"><i data-lucide="door-open" style="width:14px;height:14px;"></i></button>
                      <button type="button" class="tms-table-action-btn btn-hall-seat-one" data-id="${esc(h.id)}" title="Print A4 Seat Number Stickers"><i data-lucide="hash" style="width:14px;height:14px;"></i></button>
                      <button type="button" class="tms-table-action-btn btn-hall-edit" data-id="${esc(h.id)}" title="Edit hall"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                      <button type="button" class="tms-table-action-btn btn-hall-del" data-id="${esc(h.id)}" style="color:#ef4444;" title="Delete hall"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                    </div>
                  </div>
                  <div style="font-size:0.74rem; color:var(--text-muted); margin-bottom:8px;">
                    Seats: <span class="font-mono" style="font-weight:700; color:var(--text-main);">A1${spb > 1 ? `..A${spb}` : ''}, B1…${lastBench}${spb}</span>
                  </div>
                  <div class="ind-dorm-progress"><div class="ind-dorm-progress-bar" style="width:${pct}%;"></div></div>
                  <div style="display:flex; justify-content:space-between; font-size:0.78rem; color:var(--text-muted); margin-bottom:10px;">
                    <span><strong style="color:var(--text-main);">${used}</strong> / ${cap} seated (${formatDateDDMMYYYY(this._selectedDate)})</span>
                    <span class="badge badge-info">No-Mix Levels</span>
                  </div>
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.78rem; border-top:1px dashed var(--border-color); padding-top:8px;">
                    ${(() => {
                      const resolvedInv = this._resolveHallInvigilator(this._selectedDate, h, activeArr);
                      const lbl = (resolvedInv && (resolvedInv.source === 'arrangement' || resolvedInv.source === 'invigilators' || resolvedInv.source === 'quran'))
                        ? `Invig (${formatDateDDMMYYYY(this._selectedDate)})`
                        : 'Default Invig';
                      return `<span><strong style="color:var(--text-main);">${esc(lbl)}:</strong> ${esc(resolvedInv?.name || 'Unassigned')}</span>`;
                    })()}
                    <button type="button" class="btn btn-secondary btn-sm btn-hall-open-map" data-id="${esc(h.id)}"><i data-lucide="layout-grid"></i> Arrangement</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div style="text-align:center; padding:36px 16px; color:var(--text-muted);">
            <p style="margin:0 0 12px;">No exam halls created yet. Add your first hall or load the default <strong>H1–H4 (8 benches each, 4+4)</strong> layout.</p>
            <div style="display:inline-flex; gap:8px; flex-wrap:wrap; justify-content:center;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-hall-seed-h1h4"><i data-lucide="download-cloud"></i> Load H1–H4 (8 Benches)</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-hall-empty-add"><i data-lucide="plus"></i> Create First Exam Hall</button>
            </div>
          </div>
        `}
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* TAB 2: Exam Days & Per-Level Subjects Timetable                    */
  /* ------------------------------------------------------------------ */
  static _renderTimetableView() {
    const terms = this._getAllExamTerms();
    const curDefault = this._getCurrentExamName();
    const sf = this._streamFilter || 'all';
    const list = this._timetable.filter((t) => {
      if (this._termFilter !== 'all' && t.term !== this._termFilter) return false;
      if (sf !== 'all' && (t.examStream || 'School Exam') !== sf) return false;
      return true;
    });

    // Group by examDate for crisp Day cards
    const byDate = new Map();
    list.forEach((t) => {
      const k = t.examDate || 'TBD';
      if (!byDate.has(k)) byDate.set(k, []);
      byDate.get(k).push(t);
    });
    const sortedDates = Array.from(byDate.keys()).sort();

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Exam Days &amp; Per-Level Timetable</h3>
              <p class="card-desc" style="margin-top:2px;">Add an <strong>Exam Date</strong>, pick which <strong>Levels / Classes</strong> have exams, and set each level's subject separately.</p>
            </div>
            <div class="ind-roster-controls">
              <select class="form-select" id="tt-filter-stream" style="height:38px; min-width:140px; border-radius:12px;">
                <option value="all" ${sf === 'all' ? 'selected' : ''}>All Streams</option>
                <option value="School Exam" ${sf === 'School Exam' ? 'selected' : ''}>School Exam</option>
                <option value="Hostel / Madrassa Exam" ${sf === 'Hostel / Madrassa Exam' ? 'selected' : ''}>Hostel / Madrassa Exam</option>
              </select>
              <select class="form-select" id="tt-filter-term" style="height:38px; min-width:125px; border-radius:12px;">
                <option value="all" ${this._termFilter === 'all' ? 'selected' : ''}>All Exams</option>
                ${terms.map((t) => `<option value="${esc(t)}" ${this._termFilter === t ? 'selected' : ''}>${esc(t)}${t === curDefault ? ' ★' : ''}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-tt-export"><i data-lucide="download"></i> CSV</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-tt-add"><i data-lucide="plus"></i> Single Paper</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-tt-add-day"><i data-lucide="calendar-plus"></i> Add Exam Day (Multi-Level)</button>
            </div>
          </div>
        </div>

        ${sortedDates.length ? `
          <div style="display:flex; flex-direction:column; gap:14px;">
            ${sortedDates.map((dKey) => {
              const papers = byDate.get(dKey) || [];
              const arr = this._getDayArrangement(dKey);
              const seatedCnt = arr?.seats?.length || 0;
              return `
                <div style="border:1.5px solid var(--border-color); border-radius:14px; overflow:hidden;">
                  <div style="padding:12px 16px; background:var(--bg-subtle, #f1f5f9); display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px;">
                    <div>
                      <div style="font-weight:800; font-size:0.98rem; color:var(--text-main);">${esc(fmtDateFull(dKey))}</div>
                      <div style="font-size:0.75rem; color:var(--text-muted);">${papers.length} paper(s) · ${seatedCnt ? `<strong style="color:#059669;">${seatedCnt} seated</strong>` : 'Arrangement not generated yet'}</div>
                    </div>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary btn-sm btn-tt-day-add-paper" data-date="${esc(dKey)}"><i data-lucide="plus"></i> Add Subject</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-tt-day-edit" data-date="${esc(dKey)}"><i data-lucide="pencil"></i> Edit Day</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-tt-day-del" data-date="${esc(dKey)}" style="color:#ef4444;" title="Delete all papers on this day"><i data-lucide="trash-2"></i> Delete Day</button>
                      <button type="button" class="btn btn-primary btn-sm btn-tt-day-arrange" data-date="${esc(dKey)}"><i data-lucide="layout-grid"></i> Hall Arrangement</button>
                    </div>
                  </div>
                  <div class="table-responsive" style="border:0; border-radius:0;">
                    <table class="tms-table" style="width:100%; margin:0;">
                      <thead>
                        <tr>
                          <th>LEVEL / CLASS</th>
                          <th>SUBJECT</th>
                          <th>STREAM / TERM</th>
                          <th>TIME</th>
                          <th>MARKS</th>
                          <th style="text-align:right;">ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${papers.map((t) => `
                          <tr>
                            <td><span class="badge badge-info" style="font-weight:700;">${esc(t.levelOrClass || 'All')}</span></td>
                            <td style="font-weight:700;">${esc(t.subject)}</td>
                            <td>
                              <span class="badge exam-stream-badge ${(t.examStream || 'School Exam').includes('Hostel') ? 'stream-hostel' : 'stream-school'}">${esc(t.examStream || 'School Exam')}</span>
                              <div style="font-size:0.72rem; color:var(--text-muted); margin-top:2px;">${esc(t.term || 'Term 1')}</div>
                            </td>
                            <td style="white-space:nowrap; font-size:0.82rem;">${esc(fmtTimeRange(t.startTime, t.endTime))}</td>
                            <td style="font-size:0.8rem;">${esc(t.maxMarks ?? 100)} / <span style="color:var(--text-muted);">${esc(t.passMarks ?? 33)}</span></td>
                            <td style="text-align:right; white-space:nowrap;">
                              <button type="button" class="tms-table-action-btn btn-tt-edit" data-id="${esc(t.id)}" title="Edit"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                              <button type="button" class="tms-table-action-btn btn-tt-del" data-id="${esc(t.id)}" style="color:#ef4444;" title="Delete"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                            </td>
                          </tr>
                        `).join('')}
                      </tbody>
                    </table>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div style="text-align:center; padding:36px 16px; color:var(--text-muted);">
            <p style="margin:0 0 12px;">No exam days scheduled yet. Click <strong>Add Exam Day (Multi-Level)</strong> to add a date, or re-import the CIS Jan 2027 timetable.</p>
            <div style="display:inline-flex; gap:8px; flex-wrap:wrap; justify-content:center;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-tt-seed-cis27"><i data-lucide="download-cloud"></i> Load CIS Jan 2027 (36 Papers)</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-tt-empty-day"><i data-lucide="calendar-plus"></i> Schedule First Exam Day</button>
            </div>
          </div>
        `}
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* TAB 3: Daily Hall Arrangement (Stored per Date, No-Mix Levels!)    */
  /* ------------------------------------------------------------------ */
  static _isQuranExamDay(examDate) {
    if (!examDate) return false;
    const dayPapers = this._timetable.filter((t) => t.examDate === examDate);
    if (!dayPapers.length) return false;
    return dayPapers.every((p) => /(quran|qur'an|hifz)/i.test(String(p.subject || '')));
  }

  static _renderSeatingView() {
    const examDatesAll = this._getExamDates();
    const dateOptsAll = Array.from(new Set([...examDatesAll, this._selectedDate].filter(Boolean))).sort();
    if (this._isQuranExamDay(this._selectedDate)) {
      const dayPapersQ = this._timetable.filter((t) => t.examDate === this._selectedDate);
      const timeLbl = dayPapersQ[0] ? fmtTimeRange(dayPapersQ[0].startTime, dayPapersQ[0].endTime) : '';
      return `
        <div style="display:flex; flex-direction:column; gap:14px;">
          <div class="card qh-day-banner">
            <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px;">
              <div>
                <div class="qh-day-kicker">
                  Quran &amp; Hifz Oral Exam Day &bull; No Mixed Bench Seating
                </div>
                <h3 class="card-title" style="margin:0;">Daily Hall Arrangement — ${esc(fmtDateFull(this._selectedDate))}</h3>
                <p class="card-desc" style="margin-top:3px;">
                  All students of each level sit together in their own hall (<strong>Level 4 &amp; Level 5 combined in H4</strong>)${timeLbl ? ` &bull; Time: <strong>${esc(timeLbl)}</strong>` : ''}. Each hall invigilator calls students one by one to check Recitation &amp; Hifz marks.
                </p>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                <select class="form-select" id="seating-date-select" style="height:38px; min-width:190px; border-radius:12px; font-weight:700;">
                  ${dateOptsAll.map((d) => `<option value="${esc(d)}" ${d === this._selectedDate ? 'selected' : ''}>${esc(fmtDateFull(d))}${this._isQuranExamDay(d) ? ' (Quran)' : ''}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-secondary btn-sm" data-exlog-tab="quran"><i data-lucide="book-open"></i> Open Full Quran Tab</button>
              </div>
            </div>
          </div>
          <div id="seating-quran-mount"></div>
        </div>
      `;
    }

    if (!this._halls.length) {
      return `
        <div class="card" style="text-align:center; padding:36px 20px;">
          <p style="color:var(--text-muted); margin-bottom:12px;">Create at least one Exam Hall first to arrange benches (A–Z) and seats (A1, A2…).</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-hall-empty-add"><i data-lucide="plus"></i> Add Exam Hall</button>
        </div>
      `;
    }

    const examDates = this._getExamDates();
    const dateOpts = Array.from(new Set([...examDates, this._selectedDate].filter(Boolean))).sort();
    const dayPapers = this._timetable.filter((t) => t.examDate === this._selectedDate);
    const activeLevels = Array.from(new Set(dayPapers.map((p) => p.levelOrClass).filter(Boolean)));
    const arrangement = this._getDayArrangement(this._selectedDate);
    const allSeats = arrangement?.seats || [];
    const hall = this._halls.find((h) => h.id === this._selectedHallId) || this._halls[0];
    const benches = Math.max(1, Number(hall.benchCount || 5));
    const spb = Math.max(1, Number(hall.seatsPerBench || 2));
    const bpr = Math.max(1, Math.min(4, Number(hall.benchesPerRow || 2)));

    const hallSeats = allSeats.filter((s) => s.hallId === hall.id);
    const occMap = new Map();
    hallSeats.forEach((s) => occMap.set(`${s.benchNo}-${s.seatPos}`, s));
    const stuById = new Map(this._students.map((x) => [x.id, x]));
    const stuByAdm = new Map(this._students.map((x) => [String(x.admissionNo || '').toLowerCase(), x]).filter(([k]) => k));
    const resolveSeatStu = (st) => stuById.get(st.studentId) || stuByAdm.get(String(st.admissionNo || '').toLowerCase()) || { fullName: st.studentName, photo: '' };

    const dayInvig = this._resolveHallInvigilator(this._selectedDate, hall, arrangement);

    const benchCards = [];
    for (let b = 1; b <= benches; b++) {
      const bCode = benchIndexToCode(b);
      const seatBtns = [];
      for (let p = 1; p <= spb; p++) {
        const st = occMap.get(`${b}-${p}`);
        const lbl = formatSeatLabel(b, p);
        if (st) {
          const seatStu = resolveSeatStu(st);
          seatBtns.push(`
            <div class="ind-seat-tile is-occupied" style="cursor:default;">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; width:100%;">
                <span class="ind-seat-no">${esc(lbl)}</span>
                ${renderExamStudentAvatar(seatStu, 30, true)}
              </div>
              <span class="ind-seat-name">${esc(st.admissionNo || st.studentName)}</span>
              <span class="ind-seat-id">${esc(st.studentName)}</span>
              <span class="ind-seat-id" style="color:var(--ind-brand, #1A659F); font-weight:700;">${esc(st.level)} · ${esc(st.subject || '')}</span>
            </div>
          `);
        } else {
          seatBtns.push(`
            <div class="ind-seat-tile is-empty" style="cursor:default;">
              <span class="ind-seat-no">${esc(lbl)}</span>
              <span class="ind-seat-add">Empty</span>
            </div>
          `);
        }
      }
      benchCards.push(`
        <div style="border:1.5px solid var(--border-color); border-radius:14px; padding:10px; background:var(--bg-subtle, #f8fafc);">
          <div style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.06em; margin-bottom:8px;">
            Bench ${esc(bCode)}
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(115px, 1fr)); gap:6px;">
            ${seatBtns.join('')}
          </div>
        </div>
      `);
    }

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner" style="flex-direction:column; align-items:stretch; gap:12px;">
            <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-start; gap:12px;">
              <div>
                <h3 class="card-title">Daily Hall Arrangement — ${esc(fmtDateFull(this._selectedDate))}</h3>
                <p class="card-desc" style="margin-top:2px;">
                  ${dayPapers.length
                    ? `Exams scheduled: <strong>${esc(activeLevels.join(', '))}</strong> · ${allSeats.length} student(s) seated across halls.`
                    : `No papers scheduled for ${esc(formatDateDDMMYYYY(this._selectedDate))}. Add an Exam Day first or pick another date.`}
                </p>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                <select class="form-select" id="seating-date-select" style="height:38px; min-width:190px; border-radius:12px; font-weight:700;">
                  ${dateOpts.map((d) => `<option value="${esc(d)}" ${d === this._selectedDate ? 'selected' : ''}>${esc(fmtDateFull(d))}${this._isQuranExamDay(d) ? ' (Quran)' : ''}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-primary btn-sm" id="btn-day-generate"><i data-lucide="wand-2"></i> Generate No-Mix Arrangement</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-rotate-invig" title="Rotate different invigilators across halls for every exam day"><i data-lucide="refresh-cw"></i> Rotate Invigilators</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-day-clear" style="color:#ef4444;"><i data-lucide="eraser"></i> Clear Day</button>
              </div>
            </div>

            <!-- Hall Switcher + Day Downloads Bar -->
            <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; padding-top:10px; border-top:1px solid var(--border-color);">
              <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
                <select class="form-select" id="seating-hall-select" style="height:36px; min-width:165px; border-radius:10px;">
                  ${this._halls.map((h) => `<option value="${esc(h.id)}" ${h.id === hall.id ? 'selected' : ''}>${esc(h.hallCode)} — ${esc(h.hallName)} (${allSeats.filter((s) => s.hallId === h.id).length})</option>`).join('')}
                </select>
                <select class="form-select" id="seating-day-invig" style="height:36px; min-width:170px; border-radius:10px;" title="Assign Invigilator for this Hall & Day">
                  <option value="">Invigilator (Unassigned)</option>
                  ${this._staff.map((st) => `<option value="${esc(st.id)}" ${dayInvig?.id === st.id ? 'selected' : ''}>Invig: ${esc(st.name)}</option>`).join('')}
                </select>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:8px;">
                <button type="button" class="btn btn-primary btn-sm" id="btn-print-day-essentials" title="Print Cover Summary, Notice Board, Door Sheets, Sign Sheets & Envelope Stickers for all halls in one PDF"><i data-lucide="package-check"></i> Print All Day Essentials</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-print-answer-sheets" style="color:#1A659F; border-color:#93c5fd; font-weight:700;" title="Print A4 Single-Color Royal Blue Answer Sheets (excludes Quran Exam)"><i data-lucide="file-signature"></i> Answer Sheets (A4)</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-print-door-sheet"><i data-lucide="file-text"></i> Door Sheet (A4)</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-print-sign-sheet"><i data-lucide="pen-line"></i> Sign Sheet (A4)</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-print-envelope-one" title="A5 Envelope Sticker for selected hall"><i data-lucide="tag"></i> Envelope Sticker (A5)</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-print-envelope-all" title="Print all hall envelope stickers packed 2 per A4 sheet"><i data-lucide="tags"></i> All Envelopes (2/A4)</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-print-notice-board"><i data-lucide="clipboard-list"></i> Notice Board (All Halls)</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-seating-regno-sheet" title="Download Permanent Student Register Numbers for Notice Board"><i data-lucide="hash"></i> Reg No. Sheet</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-seating-export"><i data-lucide="download"></i> CSV</button>
              </div>
            </div>
          </div>
        </div>

        <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
          ${this._halls.map((h) => {
            const iv = this._resolveHallInvigilator(this._selectedDate, h, arrangement);
            return `<span class="badge ${h.id === hall.id ? 'badge-info' : 'badge-secondary'}" style="font-size:0.74rem; padding:4px 10px;"><strong>${esc(h.hallCode)}:</strong> ${esc(iv?.name || 'Unassigned')}</span>`;
          }).join('')}
        </div>

        <div style="text-align:center; padding:8px; margin-bottom:14px; border-radius:10px; background:rgba(26,101,159,0.08); border:1px dashed rgba(26,101,159,0.35); font-size:0.75rem; font-weight:800; letter-spacing:0.12em; color:var(--ind-brand, #1A659F);">
          ${esc(hall.hallName.toUpperCase())} · FRONT / BOARD / INVIGILATOR: ${esc((dayInvig?.name || 'UNASSIGNED').toUpperCase())}
        </div>

        ${(() => {
          const half = Math.ceil(benchCards.length / 2);
          const row1 = benchCards.slice(0, half);
          const row2 = benchCards.slice(half);
          const r1Range = row1.length ? `A${row1.length > 1 ? `–${benchIndexToCode(half)}` : ''}` : '';
          const r2Range = row2.length ? `${benchIndexToCode(half + 1)}${row2.length > 1 ? `–${benchIndexToCode(benchCards.length)}` : ''}` : '';
          return `
            <div class="ex-bench-2row-layout">
              <div class="ex-bench-row-col">
                <div class="ex-bench-row-hdr">Row 1 (${r1Range})</div>
                <div class="ex-bench-row-stack">${row1.join('')}</div>
              </div>
              ${row2.length ? `
                <div class="ex-bench-row-col">
                  <div class="ex-bench-row-hdr">Row 2 (${r2Range})</div>
                  <div class="ex-bench-row-stack">${row2.join('')}</div>
                </div>
              ` : ''}
            </div>
          `;
        })()}
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* TAB 4: Student Hall Tickets (NO Hall / NO Seat — Timetable Only!)  */
  /* ------------------------------------------------------------------ */
  static _examSeasonsSettingId(schoolId = null) {
    const sid = String(schoolId || institutionService.getActiveSchoolId() || 'tgcis').toLowerCase();
    return `exam_seasons_config_${sid === 'all' ? 'tgcis' : sid}`;
  }

  static _hydrateExamSeasons(rawAppSettings = [], activeSchoolId = 'tgcis') {
    const settingId = this._examSeasonsSettingId(activeSchoolId);
    let saved = (rawAppSettings || []).find((r) => r && (r.id === settingId || r.key === settingId))?.value || null;
    if (!saved && typeof localStorage !== 'undefined') {
      try { saved = JSON.parse(localStorage.getItem(settingId) || 'null'); } catch (_) {}
    }

    const discovered = Array.from(new Set([
      ...this._timetable.map((t) => String(t.term || '').trim()),
      ...this._feeConfigs.map((c) => String(c.term || '').trim()),
      ...this._feePayments.map((p) => String(p.term || '').trim())
    ].filter(Boolean)));

    const seasons = Array.isArray(saved?.exams) ? saved.exams.filter((e) => e && e.name).map((e) => ({ ...e })) : [];
    const byName = new Set(seasons.map((e) => e.name));
    discovered.forEach((name) => {
      if (!byName.has(name)) {
        byName.add(name);
        seasons.push({
          id: `ex_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}`,
          name,
          academicYear: TMS_CONFIG.academic?.currentYear || '2026-27',
          startDate: '',
          endDate: '',
          status: name === CIS_JAN_2027_TERM ? 'current' : 'upcoming'
        });
      }
    });

    if (!seasons.length) {
      seasons.push({
        id: 'ex_cis_jan_2027',
        name: CIS_JAN_2027_TERM,
        academicYear: '2026-27',
        startDate: '2027-01-05',
        endDate: '',
        status: 'current'
      });
    }

    let current = String(saved?.currentExam || '').trim();
    if (!current || !seasons.some((e) => e.name === current)) {
      const marked = seasons.find((e) => e.status === 'current');
      current = marked ? marked.name : (seasons.some((e) => e.name === CIS_JAN_2027_TERM) ? CIS_JAN_2027_TERM : seasons[0].name);
    }

    this._examSeasons = seasons;
    this._currentExamName = current;

    // Default all exam filters to Current Exam on first load
    if (!this._examFilterInit) {
      this._examFilterInit = true;
      this._termFilter = current;
      this._feeTermFilter = current;
      this._marksTermFilter = current;
    } else {
      const validNames = new Set(seasons.map((e) => e.name));
      if (this._termFilter !== 'all' && !validNames.has(this._termFilter)) this._termFilter = current;
      if (this._feeTermFilter !== 'all' && !validNames.has(this._feeTermFilter)) this._feeTermFilter = current;
      if (this._marksTermFilter !== 'all' && !validNames.has(this._marksTermFilter)) this._marksTermFilter = current;
    }
  }

  static async _saveExamSeasons() {
    const settingId = this._examSeasonsSettingId();
    const payload = { currentExam: this._currentExamName, exams: this._examSeasons, updatedAt: new Date().toISOString() };
    try { localStorage.setItem(settingId, JSON.stringify(payload)); } catch (_) {}
    await dbService.upsert('app_settings', { id: settingId, value: payload }).catch(() => {});
  }

  static _getAllExamTerms() {
    const set = new Set([
      ...this._examSeasons.map((e) => e.name),
      ...this._timetable.map((t) => t.term),
      ...this._feeConfigs.map((c) => c.term),
      ...this._feePayments.map((p) => p.term)
    ].filter(Boolean));
    return Array.from(set).sort((a, b) => {
      if (a === this._currentExamName) return -1;
      if (b === this._currentExamName) return 1;
      return String(a).localeCompare(String(b));
    });
  }

  static _getCurrentExamName() {
    const terms = this._getAllExamTerms();
    if (this._currentExamName && terms.includes(this._currentExamName)) return this._currentExamName;
    if (terms.includes(CIS_JAN_2027_TERM)) return CIS_JAN_2027_TERM;
    return terms[0] || CIS_JAN_2027_TERM;
  }

  static _getActiveFeeTerm() {
    const terms = this._getAllExamTerms();
    if (this._feeTermFilter !== 'all' && terms.includes(this._feeTermFilter)) return this._feeTermFilter;
    return this._getCurrentExamName();
  }

  static _getExamFeeAmount(student, term) {
    const lv = student?.level || student?.grade || '';
    const exact = this._feeConfigs.find((c) => c.term === term && c.levelOrClass === lv);
    if (exact) return Number(exact.amount || 0);
    const def = this._feeConfigs.find((c) => c.term === term && c.levelOrClass === 'All');
    return Number(def?.amount || 0);
  }

  static _isExamFeePaid(studentId, term) {
    return this._feePayments.find((p) => p.studentId === studentId && p.term === term && p.status === 'paid') || null;
  }

  static _parseLocalTimeMinutes(t) {
    const s = String(t || '').trim();
    if (!s) return null;
    const m12 = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (m12) {
      let hh = parseInt(m12[1], 10) % 12;
      if (m12[3].toUpperCase() === 'PM') hh += 12;
      return hh * 60 + parseInt(m12[2], 10);
    }
    const m24 = s.match(/^(\d{1,2}):(\d{2})/);
    if (m24) return parseInt(m24[1], 10) * 60 + parseInt(m24[2], 10);
    return null;
  }

  static _getDutyWindowStatus(duty) {
    const dStr = String(duty?.examDate || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
      return { state: 'upcoming', label: 'Date Pending', note: 'Exam date not scheduled yet' };
    }
    const [yy, mm, dd] = dStr.split('-').map(Number);
    const now = new Date();
    const sMin = this._parseLocalTimeMinutes(duty?.startTime);
    const eMin = this._parseLocalTimeMinutes(duty?.endTime);

    let startMs;
    let endMs;
    if (sMin !== null) {
      // Allow opening 15 minutes before exam start
      startMs = new Date(yy, mm - 1, dd, 0, sMin - 15, 0, 0).getTime();
      const effEndMin = eMin !== null && eMin > sMin ? eMin : sMin + 120;
      // Allow wrapping up & entering marks up to 30 minutes after exam end
      endMs = new Date(yy, mm - 1, dd, 0, effEndMin + 30, 0, 0).getTime();
    } else {
      startMs = new Date(yy, mm - 1, dd, 0, 0, 0, 0).getTime();
      endMs = new Date(yy, mm - 1, dd, 23, 59, 59, 999).getTime();
    }

    const nowMs = now.getTime();
    if (nowMs < startMs) {
      const openTime = sMin !== null ? formatTime12h(new Date(startMs).toISOString()) : formatDateDDMMYYYY(dStr);
      return { state: 'upcoming', label: 'Upcoming', note: `Opens ${formatDateDDMMYYYY(dStr)}${sMin !== null ? ` at ${openTime}` : ''}` };
    }
    if (nowMs > endMs) {
      return { state: 'ended', label: 'Ended', note: 'Duty window closed' };
    }
    return { state: 'live', label: 'Live Now', note: 'Exam & marking unlocked now' };
  }

  static _parseQuranHallLevels(qh) {
    if (!qh) return [];
    if (Array.isArray(qh.levels)) return qh.levels.map((x) => String(x || '').trim()).filter(Boolean);
    if (typeof qh.levels === 'string') {
      try {
        const parsed = JSON.parse(qh.levels);
        if (Array.isArray(parsed)) return parsed.map((x) => String(x || '').trim()).filter(Boolean);
      } catch (_) {}
      return qh.levels.split(',').map((x) => x.trim()).filter(Boolean);
    }
    return [];
  }

  static _resolveDutyHallCode(duty) {
    const direct = String(duty?.hallCode || '').trim().toUpperCase();
    if (direct) return direct;
    if (duty?.hallId) {
      const hObj = (this._halls || []).find((h) => h.id === duty.hallId);
      if (hObj?.hallCode) return String(hObj.hallCode).trim().toUpperCase();
      const qObj = (this._quranHalls || []).find((q) => q.id === duty.hallId);
      if (qObj?.hallCode) return String(qObj.hallCode).trim().toUpperCase();
    }
    const nm = String(duty?.hallName || '').trim();
    const m = nm.match(/\b(H\d+)\b/i);
    return m ? m[1].toUpperCase() : '';
  }

  static _getQuranHallForDuty(duty) {
    if (!duty || !(this._quranHalls || []).length) return null;
    const dDate = String(duty.examDate || '').trim();
    if (duty.hallId) {
      const byId = this._quranHalls.find((q) => q.id === duty.hallId);
      if (byId) return byId;
    }
    const code = this._resolveDutyHallCode(duty);
    if (code) {
      const byCodeSameDate = this._quranHalls.find((q) =>
        String(q.hallCode || '').trim().toUpperCase() === code && (!dDate || !q.examDate || String(q.examDate).slice(0, 10) === dDate)
      );
      if (byCodeSameDate) return byCodeSameDate;
      const byCode = this._quranHalls.find((q) => String(q.hallCode || '').trim().toUpperCase() === code);
      if (byCode) return byCode;
    }
    const nm = String(duty.hallName || '').trim().toLowerCase();
    if (nm) {
      const byName = this._quranHalls.find((q) => String(q.hallName || '').trim().toLowerCase() === nm);
      if (byName) return byName;
    }
    return null;
  }

  static _isQuranDuty(duty) {
    const dDate = String(duty?.examDate || '').trim();
    if (duty?.source === 'quran') return true;
    if (dDate && this._isQuranExamDay(dDate)) return true;
    return /(quran|qur'an|hifz)/i.test(String(duty?.subject || ''));
  }

  static _getDutyLevelScope(duty) {
    if (!duty) return [];
    // 1. Explicit level(s) saved on the duty itself
    if (Array.isArray(duty.levels) && duty.levels.length) {
      return duty.levels.map((x) => String(x || '').trim()).filter(Boolean);
    }
    const explicitLv = String(duty.level || duty.levelOrClass || '').trim();
    if (explicitLv) return [explicitLv];

    const dDate = String(duty.examDate || '').trim();
    const hallCode = this._resolveDutyHallCode(duty);

    // 2. Quran & Hifz oral exam day: resolve exact level(s) assigned to this hall
    if (this._isQuranDuty(duty)) {
      const qh = this._getQuranHallForDuty(duty);
      const qLevels = this._parseQuranHallLevels(qh);
      if (qLevels.length) return qLevels;
      // Fallback to documented TGCIS Quran Hall convention only if hall not yet saved in quran_exam_halls
      const defaultMap = {
        H1: ['Level 1'],
        H2: ['Level 2'],
        H3: ['Level 3'],
        H4: ['Level 4', 'Level 5']
      };
      if (hallCode && defaultMap[hallCode]) return defaultMap[hallCode];
      return [];
    }

    // 3. Regular exam day: derive levels seated in this hall from Daily Hall Arrangement
    if (dDate) {
      const arr = this._getDayArrangement(dDate);
      const hallSeats = (arr?.seats || []).filter((s) =>
        (duty.hallId && s.hallId === duty.hallId) ||
        (hallCode && String(s.hallCode || '').trim().toUpperCase() === hallCode)
      );
      if (hallSeats.length) {
        return Array.from(new Set(hallSeats.map((s) => String(s.level || '').trim()).filter(Boolean)))
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      }
    }
    return [];
  }

  static _getMyInvigilatorDuties(user = null, activeOnly = false) {
    const u = user || authService.getCurrentUser() || {};
    const uId = String(u.id || '').trim();
    const uEmail = String(u.email || '').toLowerCase().trim();
    const uName = String(u.name || '').toLowerCase().trim();
    const isMatch = (id, email, name) =>
      (uId && id && String(id).trim() === uId) ||
      (uEmail && email && String(email).toLowerCase().trim() === uEmail) ||
      (uName && name && String(name).toLowerCase().trim() === uName);

    const out = [];
    const seen = new Set();
    const pushDuty = (d) => {
      const hCode = this._resolveDutyHallCode(d);
      const hallKey = hCode || String(d.hallId || d.hallName || '').toLowerCase();
      const key = `${d.examDate || ''}|${hallKey}|${String(d.subject || '').toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(d);
    };

    (this._invigilators || []).forEach((inv) => {
      if (isMatch(inv.staffId || inv.invigilatorId, inv.staffEmail || inv.email || inv.invigilatorEmail, inv.staffName || inv.invigilatorName)) {
        pushDuty({
          id: inv.id,
          source: 'inv',
          hallId: inv.hallId || '',
          hallCode: inv.hallCode || '',
          hallName: inv.hallName || '—',
          roleLabel: inv.roleLabel || 'Invigilator',
          subject: inv.subject || 'General Duty',
          examDate: inv.examDate || '',
          startTime: inv.startTime || '',
          endTime: inv.endTime || ''
        });
      }
    });

    // Also pick up duties assigned via Quran & Hifz Exam Halls
    (this._quranHalls || []).forEach((qh) => {
      if (!isMatch(qh.invigilatorId, qh.invigilatorEmail, qh.invigilatorName)) return;
      const dDate = qh.examDate ? String(qh.examDate).slice(0, 10) : '';
      const qLevels = this._parseQuranHallLevels(qh);
      pushDuty({
        id: `qh_${qh.id}`,
        source: 'quran',
        hallId: qh.id,
        hallCode: String(qh.hallCode || '').trim().toUpperCase(),
        hallName: qh.hallCode ? `${qh.hallCode} — ${qh.hallName || `Exam Hall ${qh.hallCode}`}` : (qh.hallName || 'Quran Hall'),
        roleLabel: 'Quran Invigilator',
        subject: 'QURAN',
        levels: qLevels,
        examDate: dDate,
        startTime: qh.startTime || '',
        endTime: qh.endTime || ''
      });
    });

    // Also pick up duties assigned via Daily Hall Arrangement -> Invigilator dropdown
    (this._arrangements || []).forEach((arr) => {
      const invMap = arr?.invigilators || {};
      Object.entries(invMap).forEach(([hallId, entry]) => {
        if (!entry) return;
        if (isMatch(entry.id || entry.staffId, entry.email || entry.staffEmail, entry.name || entry.staffName)) {
          const hallObj = (this._halls || []).find((h) => h.id === hallId);
          const dayPapers = (this._timetable || []).filter((p) => p.examDate === arr.examDate);
          const sTime = dayPapers.map((p) => p.startTime).filter(Boolean).sort()[0] || '';
          const eTime = dayPapers.map((p) => p.endTime).filter(Boolean).sort().slice(-1)[0] || '';
          pushDuty({
            id: `arr_${arr.examDate}_${hallId}`,
            source: 'arr',
            hallId,
            hallCode: hallObj?.hallCode || '',
            hallName: hallObj ? `${hallObj.hallName} (${hallObj.hallCode})` : hallId,
            roleLabel: 'Hall Invigilator',
            subject: Array.from(new Set(dayPapers.map((p) => p.subject).filter(Boolean))).join(', ') || 'General Duty',
            examDate: arr.examDate || '',
            startTime: sTime,
            endTime: eTime
          });
        }
      });
    });

    out.sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    if (activeOnly) {
      return out.filter((d) => this._getDutyWindowStatus(d).state !== 'ended');
    }
    return out;
  }

  static _getDutyPapers(duty) {
    const dDate = String(duty?.examDate || '').trim();
    const subjRaw = String(duty?.subject || '').trim().toLowerCase();
    const isGeneral = !subjRaw || subjRaw === 'general duty';
    const dayPapers = (this._timetable || []).filter((p) => !dDate || p.examDate === dDate);
    let scoped = dayPapers;
    if (!isGeneral) {
      const subjParts = subjRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const exact = dayPapers.filter((p) => subjParts.includes(String(p.subject || '').trim().toLowerCase()));
      if (exact.length) scoped = exact;
    }

    // Scope strictly to the hall's assigned level(s) for Quran exam days
    if (this._isQuranDuty(duty)) {
      const assignedLevels = this._getDutyLevelScope(duty);
      if (assignedLevels.length) {
        const lvSet = new Set(assignedLevels.map((l) => String(l).trim().toLowerCase()));
        const byLevel = scoped.filter((p) => lvSet.has(String(p.levelOrClass || '').trim().toLowerCase()));
        if (byLevel.length) return byLevel;
        return [];
      }
      return scoped;
    }

    // For regular non-Quran exam days, narrow papers to students actually seated in this hall
    if (dDate) {
      const hallCode = this._resolveDutyHallCode(duty);
      const arr = this._getDayArrangement(dDate);
      const hallSeats = (arr?.seats || []).filter((s) =>
        (duty.hallId && s.hallId === duty.hallId) ||
        (hallCode && String(s.hallCode || '').trim().toUpperCase() === hallCode)
      );
      if (hallSeats.length) {
        const pairSet = new Set(hallSeats.map((s) => `${String(s.level || '').trim().toLowerCase()}|${String(s.subject || '').trim().toLowerCase()}`));
        const lvSet = new Set(hallSeats.map((s) => String(s.level || '').trim().toLowerCase()).filter(Boolean));
        const byPair = scoped.filter((p) => pairSet.has(`${String(p.levelOrClass || '').trim().toLowerCase()}|${String(p.subject || '').trim().toLowerCase()}`));
        if (byPair.length) return byPair;
        const byLevel = scoped.filter((p) => lvSet.has(String(p.levelOrClass || '').trim().toLowerCase()));
        if (byLevel.length) return byLevel;
      }
    }
    return scoped;
  }

  static async loadContextForDuties() {
    const forceCloud = typeof navigator === 'undefined' || navigator.onLine !== false;
    let rawHalls = [], rawQuranHalls = [], rawTT = [], rawArr = [], rawMarks = [], rawExamAtt = [], rawInv = [], rawStudents = [];
    try {
      [rawHalls, rawQuranHalls, rawTT, rawArr, rawMarks, rawExamAtt, rawInv, rawStudents] = await Promise.all([
        dbService.select('exam_halls').catch(() => []),
        dbService.select('quran_exam_halls').catch(() => []),
        dbService.select('exam_timetable').catch(() => []),
        dbService.select('exam_day_arrangements').catch(() => []),
        dbService.select('exam_marks').catch(() => []),
        dbService.select('exam_attendance').catch(() => []),
        dbService.select('exam_invigilators', null, forceCloud).catch(() => []),
        dbService.select('students', null, forceCloud).catch(() => [])
      ]);
    } catch (e) {
      console.warn('Exam invigilation context load error:', e);
    }

    const activeSchoolId = institutionService.getActiveSchoolId();
    const matchSchool = (r) => {
      const rowSid = String(r?.schoolId || r?.school_id || 'tgcis').toLowerCase();
      if (!activeSchoolId || activeSchoolId === 'all') return true;
      return rowSid === String(activeSchoolId).toLowerCase();
    };

    this._halls = (rawHalls || []).filter(matchSchool).sort((a, b) => String(a.hallCode || '').localeCompare(String(b.hallCode || ''), undefined, { numeric: true }));
    this._quranHalls = (rawQuranHalls || []).filter(matchSchool).sort((a, b) => String(a.hallCode || '').localeCompare(String(b.hallCode || ''), undefined, { numeric: true }));
    this._timetable = (rawTT || []).filter(matchSchool).sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    this._arrangements = (rawArr || []).filter(matchSchool);
    this._marks = (rawMarks || []).filter(matchSchool);
    this._examAttendance = (rawExamAtt || []).filter(matchSchool);
    this._invigilators = (rawInv || []).filter(matchSchool).sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    const filteredBySchool = institutionService.filterByActiveSchool(rawStudents || []);
    const stuSource = (filteredBySchool.length > 0 || !(rawStudents || []).length) ? filteredBySchool : (rawStudents || []);
    this._students = [...stuSource].sort((a, b) => String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true }));
  }

  static renderMyInvigilatorDutiesMarkup(user = null) {
    const u = user || authService.getCurrentUser() || {};
    const myDuties = this._getMyInvigilatorDuties(u, false);
    const activeCount = myDuties.filter((d) => this._getDutyWindowStatus(d).state !== 'ended').length;
    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">My Invigilation Duties</h3>
              <p class="card-desc" style="margin-top:2px;">Exam Attendance &amp; Marks Entry unlock <strong>only during your scheduled exam window</strong> (15 min before start until 30 min after end).</p>
            </div>
            <span class="badge badge-info">${activeCount} Active / Upcoming</span>
          </div>
        </div>
        ${myDuties.length ? `
          <div style="display:flex; flex-direction:column; gap:12px;">
            ${myDuties.map((duty) => {
              const ws = this._getDutyWindowStatus(duty);
              const isLive = ws.state === 'live';
              const scopeLevels = this._getDutyLevelScope(duty);
              const papers = this._getDutyPapers(duty);
              const badgeCls = ws.state === 'live' ? 'badge-success' : (ws.state === 'upcoming' ? 'badge-info' : 'badge-secondary');
              return `
                <div style="border:1.5px solid ${isLive ? '#10b981' : 'var(--border-color)'}; border-radius:14px; padding:14px 16px; background:${isLive ? 'rgba(16,185,129,0.06)' : 'var(--bg-subtle, #f8fafc)'};">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px; margin-bottom:10px;">
                    <div>
                      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span style="font-weight:800; font-size:1rem; color:var(--text-main);">${esc(duty.hallName || 'Assigned Hall')}</span>
                        <span class="badge ${badgeCls}">${esc(ws.label)}</span>
                        <span class="badge badge-secondary" style="font-size:0.7rem;">${esc(duty.roleLabel || 'Invigilator')}</span>
                        ${scopeLevels.length ? `<span class="badge badge-info" style="font-size:0.7rem;">${esc(scopeLevels.join(' & '))}</span>` : ''}
                      </div>
                      <div style="font-size:0.8rem; color:var(--text-muted); margin-top:4px;">
                        <strong>${esc(duty.examDate ? formatDateDDMMYYYY(duty.examDate) : '—')}</strong>${duty.startTime ? ` &bull; ${esc(fmtTimeRange(duty.startTime, duty.endTime))}` : ''} &bull; ${esc(duty.subject || 'General Duty')}${scopeLevels.length ? ` &bull; <strong>${esc(scopeLevels.join(', '))}</strong>` : ''}
                      </div>
                    </div>
                    <span style="font-size:0.74rem; font-weight:700; color:${isLive ? '#059669' : 'var(--text-muted)'};">${esc(ws.note)}</span>
                  </div>
                  ${papers.length ? `
                    <div style="display:flex; flex-direction:column; gap:8px; padding-top:10px; border-top:1px dashed var(--border-color);">
                      ${papers.map((p) => `
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; border-radius:10px; background:var(--bg-card, #ffffff); border:1px solid var(--border-color);">
                          <div>
                            <div style="font-weight:700; font-size:0.86rem;">${esc(p.subject)} <span class="badge badge-info" style="font-size:0.66rem; margin-left:4px;">${esc(p.levelOrClass || 'All')}</span></div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">Max ${esc(p.maxMarks ?? 100)} &bull; Pass ${esc(p.passMarks ?? 33)}</div>
                          </div>
                          <div style="display:flex; gap:6px; flex-wrap:wrap;">
                            ${isLive ? `
                              <button type="button" class="btn btn-secondary btn-sm btn-my-duty-att" data-pid="${esc(p.id)}" data-did="${esc(duty.id)}"><i data-lucide="user-check"></i> Attendance</button>
                              <button type="button" class="btn btn-primary btn-sm btn-my-duty-marks" data-pid="${esc(p.id)}" data-did="${esc(duty.id)}"><i data-lucide="pen-line"></i> Enter Marks</button>
                            ` : `
                              <button type="button" class="btn btn-secondary btn-sm" disabled><i data-lucide="lock"></i> ${ws.state === 'upcoming' ? 'Not Started Yet' : 'Window Closed'}</button>
                            `}
                          </div>
                        </div>
                      `).join('')}
                    </div>
                  ` : '<div style="font-size:0.8rem; color:var(--text-muted);">No matching exam papers linked for this date yet.</div>'}
                </div>
              `;
            }).join('')}
          </div>
        ` : '<div style="text-align:center; padding:30px; color:var(--text-muted);">No invigilation duties currently assigned to you.</div>'}
      </div>
    `;
  }

  static bindMyInvigilatorDutiesEvents(container, user = null, onSaved = null) {
    const checkLiveDutyPaper = (dutyId, paperId) => {
      const myDuties = this._getMyInvigilatorDuties(user || authService.getCurrentUser() || {}, false);
      const duty = myDuties.find((d) => String(d.id) === String(dutyId));
      if (!duty) {
        UIComponents.showToast('You are not assigned to this duty.', 'error');
        return null;
      }
      const ws = this._getDutyWindowStatus(duty);
      if (ws.state !== 'live') {
        UIComponents.showToast(`Action locked — ${ws.note}.`, 'warning');
        return null;
      }
      const paper = this._getDutyPapers(duty).find((x) => String(x.id) === String(paperId));
      if (!paper) {
        UIComponents.showToast('This paper is outside your assigned hall.', 'error');
        return null;
      }
      return paper;
    };
    const setRefresh = () => {
      this._onDutiesChanged = typeof onSaved === 'function' ? onSaved : () => this.loadContextForDuties();
    };
    container.querySelectorAll('.btn-my-duty-att').forEach((b) => b.addEventListener('click', () => {
      const p = checkLiveDutyPaper(b.dataset.did, b.dataset.pid);
      if (p) { setRefresh(); this.openExamAttendanceModal(p); }
    }));
    container.querySelectorAll('.btn-my-duty-marks').forEach((b) => b.addEventListener('click', () => {
      const p = checkLiveDutyPaper(b.dataset.did, b.dataset.pid);
      if (p) { setRefresh(); this.openMarksEntryModal(p); }
    }));
  }

  static _getAllowedSubTabs() {
    const allTabs = ['halls', 'timetable', 'seating', 'fees', 'tickets', 'marks', 'invigilators', 'quran', 'qpaper'];
    const user = authService.getCurrentUser() || {};
    const role = String(user.role || '').toLowerCase();
    if (this._isAdminUser() || ['coordinator', 'exam_controller', 'teacher'].includes(role)) {
      return allTabs;
    }
    const isQuranQrLink = String(window.location.hash || '').toLowerCase().includes('/examinations/quran');
    const hasMyQuranDuty = () => this._getMyInvigilatorDuties(user, false).some((d) => this._isQuranDuty(d));

    if (PermissionEngine.isExamFeeOnlyFinance(user)) {
      // Exam Fees by default; also unlock ONLY Quran hall marks entry when an assigned invigilator scans the Score Sheet QR
      const allowed = ['fees'];
      if (isQuranQrLink && hasMyQuranDuty()) allowed.push('quran');
      return allowed;
    }
    const examsPerm = (typeof WindowPermissionsService !== 'undefined' && WindowPermissionsService?.getWindowPermission)
      ? WindowPermissionsService.getWindowPermission(user, 'exams')
      : 'off';
    if (examsPerm === 'full' || examsPerm === 'view') {
      return allTabs;
    }
    // Finance / Accountant / Exam-Fee-Only staff: Exam Fees only (plus assigned Quran hall when scanned via QR)
    const allowed = [];
    const examFeePerm = (typeof WindowPermissionsService !== 'undefined' && WindowPermissionsService?.getWindowPermission)
      ? WindowPermissionsService.getWindowPermission(user, 'exam_fees')
      : 'off';
    if (['finance', 'accountant'].includes(role) || examFeePerm === 'full' || examFeePerm === 'view') {
      allowed.push('fees');
    }
    if (isQuranQrLink && hasMyQuranDuty()) allowed.push('quran');
    return allowed.length ? allowed : ['fees'];
  }

  static _canCollectExamFee(student) {
    const user = authService.getCurrentUser() || {};
    const role = String(user.role || '').toLowerCase();
    const title = String(user.title || '').toLowerCase();
    if (user.isSuperAdmin || ['super_admin', 'admin', 'principal', 'academic_director', 'deputy_director', 'finance', 'accountant'].includes(role) || title.includes('accountant')) {
      return true;
    }
    const examFeePerm = (typeof WindowPermissionsService !== 'undefined' && WindowPermissionsService?.getWindowPermission)
      ? WindowPermissionsService.getWindowPermission(user, 'exam_fees')
      : 'off';
    if (examFeePerm === 'full') return true;
    const lv = String(student?.level || student?.grade || '');
    const cfg = this._feeConfigs.find((c) => c.levelOrClass === lv && c.assignedCollectorId) || this._feeConfigs.find((c) => c.levelOrClass === 'All' && c.assignedCollectorId);
    if (cfg && (cfg.assignedCollectorId === user.id || (user.name && cfg.assignedCollectorName?.toLowerCase() === user.name.toLowerCase()))) {
      return true;
    }
    return false;
  }

  static _isAdminUser() {
    const user = authService.getCurrentUser() || {};
    return Boolean(user.isSuperAdmin || ['super_admin', 'admin', 'principal', 'academic_director', 'deputy_director'].includes(user.role));
  }

  static _renderExamFeesView() {
    const isAdmin = this._isAdminUser();
    const terms = this._getAllExamTerms();
    const curDefault = this._getCurrentExamName();
    const activeTerm = this._getActiveFeeTerm();
    const levels = this._getFilterLevelsForTerm(activeTerm);

    const paidTotal = this._students.reduce((sum, s) => {
      const p = this._isExamFeePaid(s.id, activeTerm);
      return sum + (p ? Number(p.amount || 0) : 0);
    }, 0);
    const expectedTotal = this._students.reduce((sum, s) => sum + this._getExamFeeAmount(s, activeTerm), 0);
    const paidCount = this._students.filter((s) => Boolean(this._isExamFeePaid(s.id, activeTerm))).length;
    const pendingCount = Math.max(0, this._students.length - paidCount);

    const q = this._feeSearch.trim().toLowerCase();
    const filtered = this._students.filter((s) => {
      if (this._feeLevelFilter !== 'all' && (s.level || s.grade) !== this._feeLevelFilter) return false;
      const isPaid = Boolean(this._isExamFeePaid(s.id, activeTerm));
      if (this._feeStatusFilter === 'paid' && !isPaid) return false;
      if (this._feeStatusFilter === 'pending' && isPaid) return false;
      if (!q) return true;
      return [s.fullName, s.admissionNo, s.level, s.grade].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    return `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <div class="kpi-grid">
          ${UIComponents.renderKpiCard({ title: 'Expected Exam Fee', value: `₹${expectedTotal.toLocaleString('en-IN')}`, icon: 'receipt', color: 'blue', subtitle: activeTerm })}
          ${UIComponents.renderKpiCard({ title: 'Collected Amount', value: `₹${paidTotal.toLocaleString('en-IN')}`, icon: 'indian-rupee', color: 'emerald', subtitle: `${paidCount} Paid` })}
          ${UIComponents.renderKpiCard({ title: 'Paid Students', value: paidCount, icon: 'check-circle-2', color: 'purple', subtitle: 'Hall Ticket Unlocked' })}
          ${UIComponents.renderKpiCard({ title: 'Pending Students', value: pendingCount, icon: 'clock', color: 'amber', subtitle: 'Hall Ticket Locked' })}
        </div>

        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">Exam Fee Collection — ${esc(activeTerm)}</h3>
                <p class="card-desc" style="margin-top:2px;">Admin sets exam fee amount &amp; assigned level collector. Assigned Level Teacher, Accountant, or Admin can collect. <strong>Only fee-paid students can print Hall Tickets.</strong></p>
              </div>
              <div class="ind-roster-controls">
                <input type="text" class="form-input" id="ef-search" value="${esc(this._feeSearch)}" placeholder="Search name or Reg ID..." style="height:38px; max-width:190px; border-radius:10px;">
                <select class="form-select" id="ef-term-filter" style="height:38px; min-width:130px; border-radius:10px;">
                  ${terms.map((t) => `<option value="${esc(t)}" ${activeTerm === t ? 'selected' : ''}>${esc(t)}${t === curDefault ? ' ★' : ''}</option>`).join('')}
                </select>
                <select class="form-select" id="ef-level-filter" style="height:38px; min-width:120px; border-radius:10px;">
                  <option value="all">All Levels</option>
                  ${levels.map((l) => `<option value="${esc(l)}" ${this._feeLevelFilter === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
                </select>
                <select class="form-select" id="ef-status-filter" style="height:38px; min-width:110px; border-radius:10px;">
                  <option value="all" ${this._feeStatusFilter === 'all' ? 'selected' : ''}>All Status</option>
                  <option value="paid" ${this._feeStatusFilter === 'paid' ? 'selected' : ''}>Paid</option>
                  <option value="pending" ${this._feeStatusFilter === 'pending' ? 'selected' : ''}>Pending</option>
                </select>
                ${isAdmin ? `<button type="button" class="btn btn-primary btn-sm" id="btn-ef-config"><i data-lucide="settings"></i> Set Fee Amount</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" id="btn-ef-export"><i data-lucide="download"></i> CSV</button>
              </div>
            </div>
          </div>

          <div class="table-responsive">
            <table class="tms-table" style="width:100%;">
              <thead>
                <tr>
                  <th>REG ID</th>
                  <th>STUDENT</th>
                  <th>LEVEL</th>
                  <th>FEE AMOUNT</th>
                  <th>STATUS</th>
                  <th>RECEIPT / COLLECTED BY</th>
                  <th style="text-align:right;">ACTION</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length ? filtered.map((s) => {
                  const pay = this._isExamFeePaid(s.id, activeTerm);
                  const amt = pay ? Number(pay.amount || 0) : this._getExamFeeAmount(s, activeTerm);
                  const canCollect = this._canCollectExamFee(s);
                  return `
                    <tr>
                      <td class="font-mono" style="font-weight:700;">${esc(s.admissionNo || '—')}</td>
                      <td>
                        <div style="display:flex; align-items:center; gap:10px;">
                          ${renderExamStudentAvatar(s, 36, true)}
                          <span style="font-weight:700;">${esc(s.fullName)}</span>
                        </div>
                      </td>
                      <td><span class="badge badge-info">${esc(s.level || s.grade || '—')}</span></td>
                      <td style="font-weight:800;">₹${amt.toLocaleString('en-IN')}</td>
                      <td>${pay ? '<span class="badge badge-success">PAID</span>' : '<span class="badge badge-warning">PENDING</span>'}</td>
                      <td style="font-size:0.78rem;">
                        ${pay
                          ? `<div class="font-mono" style="font-weight:700;">${esc(pay.receiptNo || pay.id)}</div><div style="color:var(--text-muted);">${esc(pay.collectedBy || '')} · ${esc(pay.paidAtDisplay || '')}</div>`
                          : '<span style="color:var(--text-muted);">—</span>'}
                      </td>
                      <td style="text-align:right; white-space:nowrap;">
                        ${pay ? `
                          <div style="display:inline-flex; align-items:center; gap:6px;">
                            <button type="button" class="btn btn-secondary btn-sm btn-ef-receipt" data-id="${esc(pay.id)}"><i data-lucide="printer"></i> Receipt</button>
                            ${(canCollect || isAdmin) ? `<button type="button" class="btn btn-secondary btn-sm btn-ef-delete" data-id="${esc(pay.id)}" title="Delete Exam Fee Collection" style="color:#dc2626; border-color:#fca5a5; padding:6px 8px;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>` : ''}
                          </div>
                        ` : canCollect ? `
                          <button type="button" class="btn btn-primary btn-sm btn-ef-collect" data-sid="${esc(s.id)}"><i data-lucide="indian-rupee"></i> Collect</button>
                        ` : '<span style="font-size:0.74rem; color:var(--text-muted);">Collector Only</span>'}
                      </td>
                    </tr>
                  `;
                }).join('') : '<tr><td colspan="7" style="text-align:center; padding:26px; color:var(--text-muted);">No students found.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  static _renderHallTicketsView() {
    const q = this._ticketSearch.trim().toLowerCase();
    const lv = this._ticketLevelFilter;
    const activeTerm = this._getActiveFeeTerm();
    const isAdmin = this._isAdminUser();
    const levels = this._getFilterLevelsForTerm(activeTerm);
    const filtered = this._students.filter((s) => {
      if (lv !== 'all' && (s.level || s.grade) !== lv) return false;
      if (!q) return true;
      return [s.fullName, s.admissionNo, s.level, s.grade].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });
    const paidFilteredCount = filtered.filter((s) => Boolean(this._isExamFeePaid(s.id, activeTerm))).length;

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Student Hall Tickets (Admit Cards)</h3>
              <p class="card-desc" style="margin-top:2px;">Contains student details &amp; personal timetable only (no hall/seat). <strong>Locked until Exam Fee (${esc(activeTerm)}) is paid</strong> (Admin can double-verify override).</p>
            </div>
            <div class="ind-roster-controls">
              <input type="text" class="form-input" id="ht-search" value="${esc(this._ticketSearch)}" placeholder="Search name or Reg ID..." style="height:38px; max-width:200px; border-radius:10px;">
              <select class="form-select" id="ht-level-filter" style="height:38px; min-width:130px; border-radius:10px;">
                <option value="all">All Levels</option>
                ${levels.map((l) => `<option value="${esc(l)}" ${lv === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-primary btn-sm" id="btn-ht-print-all"><i data-lucide="printer"></i> Bulk Print Paid (${paidFilteredCount})</button>
              ${isAdmin ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-ht-bulk-all-override" style="color:#b45309; border-color:#f59e0b;"><i data-lucide="layers"></i> Bulk All (${filtered.length})</button>` : ''}
            </div>
          </div>
        </div>
        <div class="table-responsive">
          <table class="tms-table" style="width:100%;">
            <thead>
              <tr>
                <th>REG ID</th>
                <th>STUDENT NAME</th>
                <th>LEVEL / CLASS</th>
                <th>EXAM FEE (${esc(activeTerm)})</th>
                <th>SCHEDULED PAPERS</th>
                <th style="text-align:right;">ACTION</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length ? filtered.map((s) => {
                const papers = this._timetable.filter((t) => (!activeTerm || activeTerm === 'all' || t.term === activeTerm) && matchStudentToTarget(s, t.levelOrClass));
                const isPaid = Boolean(this._isExamFeePaid(s.id, activeTerm));
                return `
                  <tr>
                    <td class="font-mono" style="font-weight:700;">${esc(s.admissionNo || '—')}</td>
                    <td>
                      <div style="display:flex; align-items:center; gap:10px;">
                        ${renderExamStudentAvatar(s, 36, true)}
                        <span style="font-weight:700;">${esc(s.fullName)}</span>
                      </div>
                    </td>
                    <td><span class="badge badge-info">${esc(s.level || s.grade || '—')}</span></td>
                    <td>${isPaid ? '<span class="badge badge-success">Paid</span>' : '<span class="badge badge-warning">Pending</span>'}</td>
                    <td>${papers.length} exam(s)</td>
                    <td style="text-align:right; white-space:nowrap;">
                      ${isPaid ? `
                        <button type="button" class="btn btn-primary btn-sm btn-ht-print-one" data-id="${esc(s.id)}"><i data-lucide="printer"></i> Hall Ticket</button>
                      ` : isAdmin ? `
                        <button type="button" class="btn btn-secondary btn-sm btn-ht-override-one" data-id="${esc(s.id)}" style="color:#b45309; border-color:#f59e0b;"><i data-lucide="shield-alert"></i> Override Print</button>
                      ` : `
                        <button type="button" class="btn btn-secondary btn-sm" disabled title="Exam fee must be paid first"><i data-lucide="lock"></i> Fee Pending</button>
                      `}
                    </td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted);">No matching students found.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* TAB 5: Invigilators                                                */
  /* ------------------------------------------------------------------ */
  static _renderInvigilatorsView() {
    const user = authService.getCurrentUser() || {};
    const isAdmin = this._isAdminUser();

    // Non-admin assigned invigilator (e.g., teacher during assigned duty):
    // Show ONLY their own duties with live time-window gated Conduct Exam (Attendance + Marks).
    if (!isAdmin) {
      return this.renderMyInvigilatorDutiesMarkup(user);
    }

    const clashIds = new Set();
    for (let i = 0; i < this._invigilators.length; i++) {
      for (let j = i + 1; j < this._invigilators.length; j++) {
        const a = this._invigilators[i];
        const b = this._invigilators[j];
        if (a.staffName && a.staffName === b.staffName && a.examDate && a.examDate === b.examDate && a.startTime && a.startTime === b.startTime) {
          clashIds.add(a.id);
          clashIds.add(b.id);
        }
      }
    }

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Invigilator Duty Allocation</h3>
              <p class="card-desc" style="margin-top:2px;">Assign faculty to exam halls and slots with automatic double-booking clash alerts.</p>
            </div>
            <div class="ind-roster-controls">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-inv-export"><i data-lucide="download"></i> Export CSV</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-inv-add"><i data-lucide="plus"></i> Assign Invigilator</button>
            </div>
          </div>
        </div>
        ${clashIds.size ? `
          <div style="margin-bottom:12px; padding:10px 14px; border-radius:10px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.4); font-size:0.82rem; font-weight:600; color:#b45309;">
            Warning: ${clashIds.size} duty assignment(s) share the same invigilator, date, and start time.
          </div>
        ` : ''}
        <div class="table-responsive">
          <table class="tms-table" style="width:100%;">
            <thead>
              <tr>
                <th>STAFF / INVIGILATOR</th>
                <th>ROLE</th>
                <th>HALL</th>
                <th>EXAM / SUBJECT</th>
                <th>DATE &amp; TIME</th>
                <th>STATUS</th>
                <th style="text-align:right;">ACTION</th>
              </tr>
            </thead>
            <tbody>
              ${this._invigilators.length ? this._invigilators.map((iv) => `
                <tr>
                  <td style="font-weight:700;">
                    <div>${esc(iv.staffName)}${String(iv.staffId || '').startsWith('ext_') ? ' <span class="badge badge-secondary" style="font-size:0.65rem; margin-left:4px;">External</span>' : ''}</div>
                    ${iv.staffEmail ? `<div style="font-size:0.7rem; font-weight:600; color:#1A659F;">${esc(iv.staffEmail)}</div>` : ''}
                  </td>
                  <td><span class="badge badge-info">${esc(iv.roleLabel || 'Invigilator')}</span></td>
                  <td>${esc(iv.hallName || '—')}</td>
                  <td>${esc(iv.subject || 'General Duty')}</td>
                  <td style="font-size:0.82rem; white-space:nowrap;">${esc(iv.examDate ? formatDateDDMMYYYY(iv.examDate) : '—')}${iv.startTime ? ' · ' + esc(fmtTimeRange(iv.startTime, iv.endTime)) : ''}</td>
                  <td>${clashIds.has(iv.id) ? '<span class="badge badge-warning">Clash</span>' : '<span class="badge badge-success">OK</span>'}</td>
                  <td style="text-align:right;">
                    <button type="button" class="tms-table-action-btn btn-inv-del" data-id="${esc(iv.id)}" style="color:#ef4444;" title="Remove duty"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                  </td>
                </tr>
              `).join('') : '<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-muted);">No invigilator duties assigned yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* EVENT BINDINGS                                                     */
  /* ------------------------------------------------------------------ */
  static _bindEvents(container) {
    container.querySelectorAll('[data-exlog-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        this._subTab = b.dataset.exlogTab;
        this.render(container);
      });
    });

    // Halls
    container.querySelector('#btn-hall-add')?.addEventListener('click', () => this.openHallModal(null));
    container.querySelector('#btn-hall-door-stickers')?.addEventListener('click', () => this.printHallDoorStickers(null));
    container.querySelector('#btn-hall-seat-stickers')?.addEventListener('click', () => this.printSeatNumberStickers(null));
    container.querySelectorAll('.btn-hall-door-one').forEach((b) => b.addEventListener('click', () => this.printHallDoorStickers(b.dataset.id)));
    container.querySelectorAll('.btn-hall-seat-one').forEach((b) => b.addEventListener('click', () => this.printSeatNumberStickers(b.dataset.id)));
    container.querySelector('#btn-hall-empty-add')?.addEventListener('click', () => this.openHallModal(null));
    container.querySelector('#btn-hall-seed-h1h4')?.addEventListener('click', async () => {
      await this._ensureHallsH1H4Seeded(true);
      UIComponents.showToast('Loaded Exam Halls H1–H4 (8 benches each, 4+4 layout)!', 'success');
      await this.render(container);
    });
    container.querySelectorAll('.btn-hall-edit').forEach((b) => b.addEventListener('click', () => {
      const h = this._halls.find((x) => x.id === b.dataset.id);
      if (h) this.openHallModal(h);
    }));
    container.querySelectorAll('.btn-hall-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({ title: 'Delete Exam Hall?', message: 'This removes the hall configuration permanently.' });
      if (!ok) return;
      await dbService.delete('exam_halls', b.dataset.id);
      UIComponents.showToast('Exam hall deleted.', 'success');
      await this.render(container);
    }));
    container.querySelectorAll('.btn-hall-open-map').forEach((b) => b.addEventListener('click', () => {
      this._selectedHallId = b.dataset.id;
      this._subTab = 'seating';
      this.render(container);
    }));

    // Global Exam Selector & Manage/Add Exams
    container.querySelector('#exlog-global-exam-filter')?.addEventListener('change', (e) => {
      const val = e.target.value;
      this._termFilter = val;
      this._marksTermFilter = val;
      if (val !== 'all') this._feeTermFilter = val;
      this.render(container);
    });
    container.querySelector('#btn-exlog-manage-exams')?.addEventListener('click', () => this.openManageExamsModal());
    container.querySelector('#btn-exlog-add-exam')?.addEventListener('click', () => this.openExamSeasonFormModal(null));

    // Student Photo Click-to-Preview
    container.querySelectorAll('.exlog-stu-avatar[data-photo]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const url = el.dataset.photo;
        const name = el.dataset.name || 'Student Photo';
        if (!url) return;
        UIComponents.openModal({
          title: name,
          bodyHtml: `<div style="display:flex; justify-content:center; align-items:center; padding:6px;"><img src="${esc(url)}" alt="${esc(name)}" style="max-width:100%; max-height:68vh; border-radius:14px; object-fit:contain; box-shadow:0 12px 30px rgba(15,23,42,0.2);"></div>`,
          footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
          maxWidth: '460px'
        });
      });
    });

    // Timetable
    container.querySelector('#tt-filter-stream')?.addEventListener('change', (e) => { this._streamFilter = e.target.value; this.render(container); });
    container.querySelector('#tt-filter-term')?.addEventListener('change', (e) => {
      this._termFilter = e.target.value;
      this._marksTermFilter = e.target.value;
      if (e.target.value !== 'all') this._feeTermFilter = e.target.value;
      this.render(container);
    });
    container.querySelector('#btn-tt-add')?.addEventListener('click', () => this.openTimetableModal(null));
    container.querySelector('#btn-tt-add-day')?.addEventListener('click', () => this.openAddExamDayModal());
    container.querySelector('#btn-tt-empty-day')?.addEventListener('click', () => this.openAddExamDayModal());
    container.querySelector('#btn-tt-seed-cis27')?.addEventListener('click', async () => {
      await this._ensureCisJan2027Seeded(true);
      UIComponents.showToast('Loaded CIS Final Examination, Jan - 2027 (36 papers)!', 'success');
      await this.render(container);
    });
    container.querySelectorAll('.btn-tt-day-add-paper').forEach((b) => b.addEventListener('click', () => this.openTimetableModal({ examDate: b.dataset.date })));
    container.querySelectorAll('.btn-tt-day-edit').forEach((b) => b.addEventListener('click', () => this.openEditExamDayModal(b.dataset.date)));
    container.querySelectorAll('.btn-tt-day-del').forEach((b) => b.addEventListener('click', async () => {
      const dKey = b.dataset.date;
      const dayPapers = this._timetable.filter((t) => t.examDate === dKey);
      const ok = await UIComponents.confirm({
        title: `Delete Entire Exam Day (${formatDateDDMMYYYY(dKey)})?`,
        message: `This will remove all ${dayPapers.length} scheduled paper(s) on ${fmtDateFull(dKey)}.`
      });
      if (!ok) return;
      for (const p of dayPapers) {
        await dbService.delete('exam_timetable', p.id);
      }
      UIComponents.showToast(`Deleted ${dayPapers.length} paper(s) for ${formatDateDDMMYYYY(dKey)}.`, 'info');
      await this.render(container);
    }));
    container.querySelectorAll('.btn-tt-day-arrange').forEach((b) => b.addEventListener('click', () => {
      this._selectedDate = b.dataset.date;
      this._subTab = 'seating';
      this.render(container);
    }));
    container.querySelectorAll('.btn-tt-edit').forEach((b) => b.addEventListener('click', () => {
      const t = this._timetable.find((x) => x.id === b.dataset.id);
      if (t) this.openTimetableModal(t);
    }));
    container.querySelectorAll('.btn-tt-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({ title: 'Delete Exam Slot?', message: 'Remove this paper from the timetable?' });
      if (!ok) return;
      await dbService.delete('exam_timetable', b.dataset.id);
      UIComponents.showToast('Exam slot removed.', 'success');
      await this.render(container);
    }));
    container.querySelector('#btn-tt-export')?.addEventListener('click', () => {
      downloadCsv(`TGCIS-Exam-Timetable-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Date', 'Day', 'Start', 'End', 'Stream', 'Term', 'Level/Class', 'Subject', 'Max Marks', 'Pass Marks'],
        ...this._timetable.map((t) => [formatDateDDMMYYYY(t.examDate), getDayName(t.examDate), formatTime12h(t.startTime), formatTime12h(t.endTime), t.examStream || 'School Exam', t.term || '', t.levelOrClass || '', t.subject || '', t.maxMarks ?? 100, t.passMarks ?? 33])
      ]);
      UIComponents.showToast('Timetable exported to CSV.', 'success');
    });
    container.querySelector('#btn-seating-regno-sheet')?.addEventListener('click', () => {
      ExamLogisticsModule.openRegNoNoticeBoardModal(this._students || []);
    });

    // Daily Hall Arrangement
    container.querySelector('#seating-date-select')?.addEventListener('change', (e) => {
      this._selectedDate = e.target.value;
      this.render(container);
    });
    container.querySelector('#seating-hall-select')?.addEventListener('change', (e) => {
      this._selectedHallId = e.target.value;
      this.render(container);
    });
    container.querySelector('#seating-day-invig')?.addEventListener('change', async (e) => {
      const staffId = e.target.value;
      const staffObj = this._staff.find((s) => s.id === staffId);
      const arr = this._getDayArrangement(this._selectedDate) || {
        id: `arr_${this._selectedDate}`,
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        examDate: this._selectedDate,
        seats: [],
        invigilators: {}
      };
      arr.invigilators = arr.invigilators || {};
      if (staffObj) arr.invigilators[this._selectedHallId] = { id: staffObj.id, name: staffObj.name };
      else delete arr.invigilators[this._selectedHallId];
      arr.updatedAt = new Date().toISOString();
      await dbService.upsert('exam_day_arrangements', arr);
      UIComponents.showToast(staffObj ? `Assigned ${staffObj.name} as invigilator for ${formatDateDDMMYYYY(this._selectedDate)}.` : 'Invigilator unassigned for this day.', 'success');
      await this.render(container);
    });
    container.querySelector('#btn-day-generate')?.addEventListener('click', () => this.generateDayArrangement(this._selectedDate));
    container.querySelector('#btn-rotate-invig')?.addEventListener('click', async () => {
      if (!this._halls.length || !this._staff.length) {
        UIComponents.showToast('Add exam halls and staff members first to rotate invigilators.', 'warning');
        return;
      }
      const examDates = this._getExamDates();
      const targetDates = examDates.length ? examDates : [this._selectedDate];
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      for (let dIdx = 0; dIdx < targetDates.length; dIdx++) {
        const dt = targetDates[dIdx];
        const arr = this._getDayArrangement(dt) || { id: `arr_${dt}`, schoolId, examDate: dt, seats: [], invigilators: {} };
        arr.invigilators = {};
        this._halls.forEach((h, hIdx) => {
          const staffObj = this._staff[(dIdx + hIdx) % this._staff.length];
          if (staffObj) arr.invigilators[h.id] = { id: staffObj.id, name: staffObj.name };
        });
        arr.updatedAt = new Date().toISOString();
        await dbService.upsert('exam_day_arrangements', arr);
      }
      UIComponents.showToast(`Rotated invigilators across ${this._halls.length} hall(s) for ${targetDates.length} exam day(s)!`, 'success');
      await this.render(this._container);
    });
    container.querySelector('#btn-day-clear')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({ title: `Clear ${formatDateDDMMYYYY(this._selectedDate)} Arrangement?`, message: 'This only clears the hall seating for this single exam date. Other days remain saved.' });
      if (!ok) return;
      await dbService.delete('exam_day_arrangements', `arr_${this._selectedDate}`);
      UIComponents.showToast('Day arrangement cleared.', 'info');
      await this.render(container);
    });
    container.querySelector('#btn-print-day-essentials')?.addEventListener('click', () => this.printAllDayEssentials(this._selectedDate));
    container.querySelector('#btn-print-answer-sheets')?.addEventListener('click', () => this.openAnswerSheetsPrintModal(this._selectedDate, this._selectedHallId));
    container.querySelector('#btn-print-door-sheet')?.addEventListener('click', () => this.printDoorSheet(this._selectedDate, this._selectedHallId));
    container.querySelector('#btn-print-sign-sheet')?.addEventListener('click', () => this.printSignSheet(this._selectedDate, this._selectedHallId));
    container.querySelector('#btn-print-envelope-one')?.addEventListener('click', () => this.printEnvelopeStickers(this._selectedDate, this._selectedHallId));
    container.querySelector('#btn-print-envelope-all')?.addEventListener('click', () => this.printEnvelopeStickers(this._selectedDate, null));
    container.querySelector('#btn-print-notice-board')?.addEventListener('click', () => this.printNoticeBoard(this._selectedDate));
    container.querySelector('#btn-seating-export')?.addEventListener('click', () => {
      const arr = this._getDayArrangement(this._selectedDate);
      const seats = arr?.seats || [];
      downloadCsv(`TGCIS-Seating-${this._selectedDate}.csv`, [
        ['Date', 'Hall', 'Bench', 'Seat No', 'Reg ID', 'Student Name', 'Level', 'Subject'],
        ...seats.map((s) => [formatDateDDMMYYYY(this._selectedDate), s.hallName, s.benchCode, s.seatNo, s.admissionNo, s.studentName, s.level, s.subject])
      ]);
    });

    // Exam Fees Workflow Events
    container.querySelector('#ef-search')?.addEventListener('input', (e) => {
      this._feeSearch = e.target.value;
      const caret = e.target.selectionStart;
      this.render(container).then(() => {
        const inp = container.querySelector('#ef-search');
        if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (_) {} }
      });
    });
    container.querySelector('#ef-term-filter')?.addEventListener('change', (e) => { this._feeTermFilter = e.target.value; this.render(container); });
    container.querySelector('#ef-level-filter')?.addEventListener('change', (e) => { this._feeLevelFilter = e.target.value; this.render(container); });
    container.querySelector('#ef-status-filter')?.addEventListener('change', (e) => { this._feeStatusFilter = e.target.value; this.render(container); });
    container.querySelector('#btn-ef-config')?.addEventListener('click', () => this.openExamFeeConfigModal());
    container.querySelectorAll('.btn-ef-collect').forEach((b) => b.addEventListener('click', () => {
      const stu = this._students.find((s) => s.id === b.dataset.sid);
      if (stu) this.openCollectExamFeeModal(stu);
    }));
    container.querySelectorAll('.btn-ef-receipt').forEach((b) => b.addEventListener('click', () => {
      const pay = this._feePayments.find((p) => p.id === b.dataset.id);
      if (pay) this.printExamFeeReceipt(pay);
    }));
    container.querySelectorAll('.btn-ef-delete').forEach((b) => b.addEventListener('click', async () => {
      const pay = this._feePayments.find((p) => p.id === b.dataset.id);
      if (!pay) return;
      const stu = this._students.find((s) => s.id === pay.studentId);
      if (!this._isAdminUser() && !this._canCollectExamFee(stu)) {
        UIComponents.showToast('Only Admin, Accountant, or assigned collector can delete this payment.', 'warning');
        return;
      }
      const ok = await UIComponents.confirm({
        title: 'Delete Exam Fee Collection?',
        message: `Remove payment of ₹${Number(pay.amount || 0).toLocaleString('en-IN')} (${pay.receiptNo || pay.id}) for ${pay.studentName || stu?.fullName || 'this student'} — ${pay.term}? Their status will return to PENDING and Hall Ticket will be locked again.`,
        confirmText: 'Delete Collection',
        icon: 'trash-2'
      });
      if (!ok) return;
      try {
        await dbService.delete('exam_fee_payments', pay.id);
        this._feePayments = this._feePayments.filter((p) => p.id !== pay.id);
        try {
          const user = authService.getCurrentUser() || {};
          await auditService.log('EXAM_FEE_DELETED', `Deleted exam fee collection ${pay.receiptNo || pay.id} (₹${pay.amount || 0}) for ${pay.studentName || ''} (${pay.term}) by ${user.name || 'Staff'}.`, pay);
        } catch (_) {}
        UIComponents.showToast(`Exam fee collection deleted (${pay.receiptNo || pay.id}).`, 'success');
        await this.render(container);
      } catch (err) {
        UIComponents.showToast(`Failed to delete exam fee collection: ${err?.message || err}`, 'danger');
      }
    }));
    container.querySelector('#btn-ef-export')?.addEventListener('click', () => {
      const activeTerm = this._getActiveFeeTerm();
      downloadCsv(`TGCIS-Exam-Fees-${activeTerm}.csv`, [
        ['Reg ID', 'Student', 'Level', 'Term', 'Amount', 'Status', 'Receipt No', 'Collected By', 'Paid At'],
        ...this._students.map((s) => {
          const p = this._isExamFeePaid(s.id, activeTerm);
          return [s.admissionNo || '', s.fullName || '', s.level || s.grade || '', activeTerm, p ? p.amount : this._getExamFeeAmount(s, activeTerm), p ? 'PAID' : 'PENDING', p?.receiptNo || '', p?.collectedBy || '', p?.paidAtDisplay || ''];
        })
      ]);
    });

    // Hall Tickets
    container.querySelector('#ht-search')?.addEventListener('input', (e) => {
      this._ticketSearch = e.target.value;
      const caret = e.target.selectionStart;
      this.render(container).then(() => {
        const inp = container.querySelector('#ht-search');
        if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (_) {} }
      });
    });
    container.querySelector('#ht-level-filter')?.addEventListener('change', (e) => {
      this._ticketLevelFilter = e.target.value;
      this.render(container);
    });
    container.querySelectorAll('.btn-ht-print-one').forEach((b) => b.addEventListener('click', () => {
      const s = this._students.find((x) => x.id === b.dataset.id);
      if (s) this.printHallTickets([s]);
    }));
    container.querySelectorAll('.btn-ht-override-one').forEach((b) => b.addEventListener('click', () => {
      const s = this._students.find((x) => x.id === b.dataset.id);
      if (s) this.openAdminDoubleVerifyPrintModal(s);
    }));
    container.querySelector('#btn-ht-bulk-all-override')?.addEventListener('click', () => {
      const q = this._ticketSearch.trim().toLowerCase();
      const lv = this._ticketLevelFilter;
      const list = this._students.filter((s) => {
        if (lv !== 'all' && (s.level || s.grade) !== lv) return false;
        if (!q) return true;
        return [s.fullName, s.admissionNo, s.level, s.grade].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
      });
      if (!list.length) { UIComponents.showToast('No students found to print.', 'warning'); return; }
      const unpaidCount = list.filter((s) => !this._isExamFeePaid(s.id, this._getActiveFeeTerm())).length;
      if (unpaidCount === 0) {
        this.printHallTickets(list);
        return;
      }
      UIComponents.openModal({
        title: `Bulk Print ${list.length} Hall Tickets (${unpaidCount} Unpaid)`,
        maxWidth: '480px',
        bodyHtml: `
          <div style="background:#fef3c7; border:1.5px solid #f59e0b; border-radius:10px; padding:12px; color:#92400e; font-size:0.86rem; margin-bottom:12px;">
            <strong>Admin Double-Verify:</strong> ${unpaidCount} of ${list.length} selected students have <strong>NOT paid</strong> the Exam Fee for <strong>${esc(this._getActiveFeeTerm())}</strong>.
          </div>
          <label style="display:flex; align-items:center; gap:8px; font-size:0.84rem; font-weight:700; cursor:pointer; margin-bottom:10px;">
            <input type="checkbox" id="bdv-chk" style="width:16px; height:16px;"> I authorize bulk printing including unpaid students.
          </label>
          <input type="text" class="form-input font-mono" id="bdv-txt" placeholder="Type PRINT to confirm">
        `,
        footerHtml: `
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
          <button type="button" class="btn btn-primary" id="btn-bdv-go" style="background:#b45309; border-color:#b45309;">Verify &amp; Print Bulk</button>
        `
      });
      document.getElementById('btn-bdv-go')?.addEventListener('click', () => {
        if (!document.getElementById('bdv-chk')?.checked || (document.getElementById('bdv-txt')?.value || '').trim().toUpperCase() !== 'PRINT') {
          UIComponents.showToast('Check the box and type PRINT to confirm.', 'warning');
          return;
        }
        UIComponents.closeModal();
        this.printHallTickets(list);
      });
    });

    container.querySelector('#btn-ht-print-all')?.addEventListener('click', () => {
      const activeTerm = this._getActiveFeeTerm();
      const q = this._ticketSearch.trim().toLowerCase();
      const lv = this._ticketLevelFilter;
      const list = this._students.filter((s) => {
        if (lv !== 'all' && (s.level || s.grade) !== lv) return false;
        if (!this._isExamFeePaid(s.id, activeTerm)) return false;
        if (!q) return true;
        return [s.fullName, s.admissionNo, s.level, s.grade].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
      });
      if (!list.length) { UIComponents.showToast('No fee-paid students found to print Hall Tickets.', 'warning'); return; }
      this.printHallTickets(list);
    });

    // Marks & Results Workflow Events
    container.querySelector('#mk-date-filter')?.addEventListener('change', (e) => { this._marksDateFilter = e.target.value; this.render(container); });
    container.querySelector('#mk-term-filter')?.addEventListener('change', (e) => { this._marksTermFilter = e.target.value; this.render(container); });
    container.querySelector('#mk-level-filter')?.addEventListener('change', (e) => { this._marksLevelFilter = e.target.value; this.render(container); });
    container.querySelector('#btn-mk-day-stickers')?.addEventListener('click', () => {
      const list = this._getFilteredMarksPapers();
      if (!list.length) { UIComponents.showToast('No exam papers match the current filter.', 'warning'); return; }
      this.printSubjectEnvelopeStickers(list);
    });
    container.querySelectorAll('.btn-mk-sticker').forEach((b) => b.addEventListener('click', () => {
      const p = this._timetable.find((t) => t.id === b.dataset.id);
      if (p) this.printSubjectEnvelopeStickers([p]);
    }));
    container.querySelectorAll('.btn-mk-handover').forEach((b) => b.addEventListener('click', () => {
      const p = this._timetable.find((t) => t.id === b.dataset.id);
      if (p) this.openHandoverPaperModal(p);
    }));
    container.querySelectorAll('.btn-mk-attendance').forEach((b) => b.addEventListener('click', () => {
      const p = this._timetable.find((t) => t.id === b.dataset.id);
      if (p) this.openExamAttendanceModal(p);
    }));
    container.querySelectorAll('.btn-mk-enter').forEach((b) => b.addEventListener('click', () => {
      const p = this._timetable.find((t) => t.id === b.dataset.id);
      if (p) this.openMarksEntryModal(p);
    }));
    container.querySelectorAll('.btn-mk-publish').forEach((b) => b.addEventListener('click', async () => {
      const p = this._timetable.find((t) => t.id === b.dataset.id);
      if (!p) return;
      const user = authService.getCurrentUser() || {};
      const ok = await UIComponents.confirm({
        title: `Verify & Publish Marks — ${p.subject}?`,
        message: `This publishes ${p.levelOrClass} (${p.subject}) marks for Marklists and Notice Board Overview.`
      });
      if (!ok) return;
      await dbService.update('exam_timetable', p.id, {
        marksStatus: 'published',
        verifiedBy: user.name || 'Admin',
        publishedAt: new Date().toISOString()
      });
      UIComponents.showToast(`Published marks for ${p.subject} (${p.levelOrClass})!`, 'success');
      await this.render(this._container);
    }));
    container.querySelectorAll('.btn-mk-return').forEach((b) => b.addEventListener('click', async () => {
      const p = this._timetable.find((t) => t.id === b.dataset.id);
      if (!p) return;
      await dbService.update('exam_timetable', p.id, { marksStatus: 'handed_over' });
      UIComponents.showToast(`Sent ${p.subject} back to teacher for corrections.`, 'info');
      await this.render(this._container);
    }));
    container.querySelector('#btn-mk-notice-board')?.addEventListener('click', () => this.printOverviewMarklist());
    container.querySelector('#btn-mk-all-marklists')?.addEventListener('click', () => this.printStudentMarklists(null));
    container.querySelectorAll('.btn-mk-one-marklist').forEach((b) => b.addEventListener('click', () => {
      const st = this._students.find((x) => x.id === b.dataset.id);
      if (st) this.printStudentMarklists([st]);
    }));

    // Invigilators
    container.querySelector('#btn-inv-add')?.addEventListener('click', () => this.openInvigilatorModal());
    container.querySelectorAll('.btn-inv-del').forEach((b) => b.addEventListener('click', async () => {
      await dbService.delete('exam_invigilators', b.dataset.id);
      UIComponents.showToast('Invigilator duty removed.', 'success');
      await this.render(container);
    }));
    container.querySelector('#btn-inv-export')?.addEventListener('click', () => {
      downloadCsv(`TGCIS-Invigilators-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Staff', 'Role', 'Hall', 'Subject', 'Date', 'Time'],
        ...this._invigilators.map((iv) => [iv.staffName, iv.roleLabel, iv.hallName, iv.subject, formatDateDDMMYYYY(iv.examDate), fmtTimeRange(iv.startTime, iv.endTime)])
      ]);
    });

    // Assigned Invigilator Live-Window Conduct & Marking Actions
    this.bindMyInvigilatorDutiesEvents(container, authService.getCurrentUser() || {}, () => this.render(this._container));
  }

  static openExamFeeConfigModal() {
    const activeTerm = this._getActiveFeeTerm();
    const targets = ['All', ...(TMS_CONFIG.academic.levels || [])];
    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Exam Term / Season *</label>
            <input class="form-input" id="efc-term" value="${esc(activeTerm)}" placeholder="e.g. Term 1 Exam">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Level / Class *</label>
            <select class="form-select" id="efc-level">
              ${targets.map((t) => `<option value="${esc(t)}">${t === 'All' ? 'All Levels (Default)' : esc(t)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Exam Fee Amount (₹) *</label>
            <input type="number" class="form-input" id="efc-amount" min="0" value="200">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Assigned Fee Collector (Teacher)</label>
            <select class="form-select" id="efc-collector">
              <option value="">Accountant / Admin Only</option>
              ${this._staff.map((st) => `<option value="${esc(st.id)}">${esc(st.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        ${this._feeConfigs.length ? `
          <div style="border-top:1px solid var(--border-color); padding-top:10px; font-size:0.8rem;">
            <strong>Configured Exam Fees:</strong>
            <div style="display:flex; flex-direction:column; gap:4px; margin-top:6px;">
              ${this._feeConfigs.map((c) => `
                <div style="display:flex; justify-content:space-between; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:6px 10px;">
                  <span><strong>${esc(c.term)}</strong> · ${esc(c.levelOrClass)}</span>
                  <span><strong>₹${Number(c.amount || 0).toLocaleString('en-IN')}</strong>${c.assignedCollectorName ? ` · ${esc(c.assignedCollectorName)}` : ''}</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
    UIComponents.openModal({
      title: 'Set Exam Fee Amount & Assigned Collector',
      bodyHtml,
      maxWidth: '580px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
        <button type="button" class="btn btn-primary" id="btn-efc-save">Save Fee Setup</button>
      `
    });
    document.getElementById('btn-efc-save')?.addEventListener('click', async () => {
      const term = document.getElementById('efc-term')?.value.trim() || 'Term 1 Exam';
      const levelOrClass = document.getElementById('efc-level')?.value || 'All';
      const amount = Math.max(0, Number(document.getElementById('efc-amount')?.value || 0));
      const cid = document.getElementById('efc-collector')?.value || null;
      const cObj = this._staff.find((x) => x.id === cid);
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      const id = `efc_${term}_${levelOrClass}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      await dbService.upsert('exam_fee_configs', {
        id, schoolId, term, levelOrClass, amount,
        assignedCollectorId: cid, assignedCollectorName: cObj?.name || null,
        updatedAt: new Date().toISOString()
      });
      this._feeTermFilter = term;
      UIComponents.closeModal();
      UIComponents.showToast(`Exam fee set: ${term} (${levelOrClass}) = ₹${amount}.`, 'success');
      await this.render(this._container);
    });
  }

  static openCollectExamFeeModal(student) {
    const user = authService.getCurrentUser() || {};
    const activeTerm = this._getActiveFeeTerm();
    const defaultAmt = this._getExamFeeAmount(student, activeTerm);
    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div style="display:flex; align-items:center; gap:12px; background:#eef5fa; border:1px solid #bfdbfe; border-radius:10px; padding:10px 14px; font-size:0.86rem;">
          ${renderExamStudentAvatar(student, 44, false)}
          <div>
            <strong>${esc(student.fullName)}</strong> (${esc(student.admissionNo || '—')}) · ${esc(student.level || student.grade || '')}<br>
            Season: <strong>${esc(activeTerm)}</strong>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Amount Paid (₹) *</label>
            <input type="number" class="form-input" id="col-ef-amt" min="0" value="${defaultAmt}">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Payment Mode *</label>
            <select class="form-select" id="col-ef-mode">
              <option value="Cash">Cash</option>
              <option value="UPI / Online">UPI / Online</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </select>
          </div>
        </div>
        <div style="font-size:0.78rem; color:var(--text-muted);">Collecting as: <strong>${esc(user.name || 'Staff')}</strong></div>
      </div>
    `;
    UIComponents.openModal({
      title: `Collect Exam Fee — ${student.fullName}`,
      bodyHtml,
      maxWidth: '480px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-col-ef-save"><i data-lucide="check-circle-2"></i> Confirm &amp; Print Receipt</button>
      `
    });
    document.getElementById('btn-col-ef-save')?.addEventListener('click', async () => {
      const amount = Math.max(0, Number(document.getElementById('col-ef-amt')?.value || defaultAmt));
      const mode = document.getElementById('col-ef-mode')?.value || 'Cash';
      const nowIso = new Date().toISOString();
      const receiptNo = `EXF-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      const record = {
        id: `efp_${activeTerm.replace(/[^a-zA-Z0-9]/g, '_')}_${student.id}`,
        schoolId, term: activeTerm, studentId: student.id, admissionNo: student.admissionNo || '',
        studentName: student.fullName || '', level: student.level || student.grade || '',
        amount, mode, receiptNo, status: 'paid',
        collectedBy: user.name || 'Staff', collectedById: user.id || '',
        paidAt: nowIso, paidAtDisplay: `${formatDateDDMMYYYY(nowIso.slice(0, 10))} ${formatTime12h(nowIso)}`
      };
      const saved = await dbService.upsert('exam_fee_payments', record);
      if (saved && saved._syncError) {
        UIComponents.showToast(`Could not save exam fee to cloud (${saved._syncError}). Ask Admin to run schema-update-10-finance-rls.sql in Supabase.`, 'error');
        return;
      }
      try { await auditService.log('EXAM_FEE_COLLECTED', `Collected ₹${amount} exam fee from ${student.fullName} (${activeTerm}) by ${record.collectedBy}.`, record); } catch (_) {}
      UIComponents.closeModal();
      UIComponents.showToast(`Exam fee collected (${receiptNo})! Hall Ticket unlocked.`, 'success');
      this.printExamFeeReceipt(record);
      await this.render(this._container);
    });
  }

  static printExamFeeReceipt(pay) {
    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:22px; border:2px solid #1A659F; border-radius:14px; max-width:560px; margin:0 auto; background:#ffffff;">
        ${renderPdfWatermarkImg(0.045, 220)}
        ${renderPdfBrandHeader({
          compact: true,
          badge: 'Fee Receipt',
          refNo: pay.receiptNo || pay.id,
          date: pay.paidAt ? formatDateDDMMYYYY(pay.paidAt) : formatDateDDMMYYYY(new Date()),
          docTitle: 'Official Exam Fee Receipt',
          docSubtitle: `Exam Season: ${pay.term || '—'}`
        })}
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:12.5px; margin-bottom:14px;">
          <tr><td style="padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569; width:36%;">Receipt No</td><td style="padding:7px 9px; border:1px solid #cbd5e1; font-weight:800; color:#0b2239;">${esc(pay.receiptNo || pay.id)}</td></tr>
          <tr><td style="padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Student Name</td><td style="padding:7px 9px; border:1px solid #cbd5e1; font-weight:800;">${esc(pay.studentName)}</td></tr>
          <tr><td style="padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Register ID</td><td style="padding:7px 9px; border:1px solid #cbd5e1; font-weight:700;">${esc(pay.admissionNo || '—')}</td></tr>
          <tr><td style="padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Level / Class</td><td style="padding:7px 9px; border:1px solid #cbd5e1;">${esc(pay.level || '—')}</td></tr>
          <tr><td style="padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Exam Season</td><td style="padding:7px 9px; border:1px solid #cbd5e1; font-weight:700;">${esc(pay.term)}</td></tr>
          <tr><td style="padding:7px 9px; background:#eef5fa; border:1px solid #93c5fd; color:#0b2239; font-weight:800;">Amount Paid</td><td style="padding:8px 9px; background:#eef5fa; border:1px solid #93c5fd; font-weight:900; font-size:15px; color:#1A659F;">₹${Number(pay.amount || 0).toLocaleString('en-IN')} <span style="font-size:11px; font-weight:700; color:#334155;">(${esc(pay.mode)})</span></td></tr>
          <tr><td style="padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Collected By</td><td style="padding:7px 9px; border:1px solid #cbd5e1;">${esc(pay.collectedBy)}</td></tr>
          <tr><td style="padding:7px 9px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Date &amp; Time</td><td style="padding:7px 9px; border:1px solid #cbd5e1;">${esc(pay.paidAtDisplay)}</td></tr>
        </table>
        <div style="position:relative; z-index:1; display:flex; justify-content:space-between; align-items:flex-end; margin-top:34px; font-size:11px; text-align:center;">
          <div style="width:40%; border-top:1.5px solid #0f172a; padding-top:5px;"><strong>Student / Parent Signature</strong></div>
          <div style="width:40%; border-top:1.5px solid #0f172a; padding-top:5px;"><strong>Authorized Receiver</strong><div style="font-size:9.5px; color:#64748b;">${esc(pay.collectedBy || 'Accounts Desk')}</div></div>
        </div>
        ${renderPdfMiniFooter({ refNo: pay.receiptNo || pay.id, note: 'Hall Ticket Eligible • Paid Receipt' })}
      </div>
    `;
    exportPdf(`Exam Fee Receipt — ${pay.studentName}`, html, { filename: `ExamFeeReceipt-${pay.receiptNo}`, showHeader: false, showFooter: false });
  }

  static openAdminDoubleVerifyPrintModal(student) {
    const activeTerm = this._getActiveFeeTerm();
    const user = authService.getCurrentUser() || {};
    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div style="background:#fef3c7; border:1.5px solid #f59e0b; border-radius:10px; padding:12px; color:#92400e; font-size:0.86rem;">
          <strong>Double Verification Required:</strong><br>
          <strong>${esc(student.fullName)}</strong> (${esc(student.admissionNo || '—')}) has <strong>NOT paid</strong> the Exam Fee for <strong>${esc(activeTerm)}</strong>.
        </div>
        <label style="display:flex; align-items:center; gap:8px; font-size:0.84rem; font-weight:700; cursor:pointer;">
          <input type="checkbox" id="dv-chk-1" style="width:16px; height:16px;">
          I confirm this is an authorized Admin override for an unpaid Hall Ticket.
        </label>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Type <code>PRINT</code> to confirm second verification *</label>
          <input type="text" class="form-input font-mono" id="dv-confirm-txt" placeholder="Type PRINT">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label">Override Reason (logged in Audit Trail)</label>
          <input type="text" class="form-input" id="dv-reason" placeholder="e.g. Approved to pay after exam">
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: `Admin Double-Verify — Unpaid Hall Ticket`,
      bodyHtml,
      maxWidth: '480px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-dv-print" style="background:#b45309; border-color:#b45309;">Verify &amp; Print Hall Ticket</button>
      `
    });
    document.getElementById('btn-dv-print')?.addEventListener('click', async () => {
      const c1 = document.getElementById('dv-chk-1')?.checked;
      const txt = (document.getElementById('dv-confirm-txt')?.value || '').trim().toUpperCase();
      const reason = document.getElementById('dv-reason')?.value.trim() || 'Admin override';
      if (!c1 || txt !== 'PRINT') {
        UIComponents.showToast('Check the box and type PRINT to complete double verification.', 'warning');
        return;
      }
      try {
        await auditService.log('HALL_TICKET_ADMIN_OVERRIDE', `Admin ${user.name || 'Admin'} printed unpaid Hall Ticket for ${student.fullName} (${activeTerm}). Reason: ${reason}`, { studentId: student.id, activeTerm, reason });
      } catch (_) {}
      UIComponents.closeModal();
      this.printHallTickets([student]);
    });
  }

  static _calcGrade(marks, maxMarks, isAbsent) {
    if (isAbsent) return { grade: 'AB', result: 'ABSENT' };
    const max = Math.max(1, Number(maxMarks) || 100);
    const pct = (Number(marks) / max) * 100;
    const tiers = TMS_CONFIG.academic.gradingTiers || [];
    const hit = tiers.find((t) => pct >= t.min && pct <= t.max) || tiers[tiers.length - 1] || { grade: 'F' };
    const passPct = 33;
    return { grade: hit.grade, result: pct >= passPct ? 'PASS' : 'FAIL' };
  }

  /* ------------------------------------------------------------------ */
  /* TAB 5: Paper Handover, Teacher Marks Entry, Verify & Marklists     */
  /* ------------------------------------------------------------------ */
  static _renderMarksView() {
    const user = authService.getCurrentUser() || {};
    const isAdmin = Boolean(user.isSuperAdmin || ['super_admin', 'admin', 'principal', 'academic_director', 'deputy_director'].includes(user.role));
    const terms = this._getAllExamTerms();
    const curDefault = this._getCurrentExamName();
    const activeTerm = (this._marksTermFilter === 'all')
      ? 'all'
      : (terms.includes(this._marksTermFilter) ? this._marksTermFilter : curDefault);
    const levels = this._getFilterLevelsForTerm(activeTerm);

    const examDates = this._getExamDates();
    const filteredPapers = this._getFilteredMarksPapers(activeTerm);

    const statusMeta = (st) => {
      if (st === 'published') return '<span class="badge badge-success">Published</span>';
      if (st === 'submitted') return '<span class="badge exam-stream-badge stream-hostel">Pending Verify</span>';
      if (st === 'marks_draft') return '<span class="badge badge-warning">Draft Entered</span>';
      if (st === 'handed_over') return '<span class="badge badge-info">Handed to Teacher</span>';
      return '<span class="badge badge-secondary">Scheduled</span>';
    };

    const resultStudents = this._students.filter((s) => {
      if (this._marksLevelFilter !== 'all' && (s.level || s.grade) !== this._marksLevelFilter) return false;
      return true;
    });

    return `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">Paper Handover, Marks Entry &amp; Publish</h3>
                <p class="card-desc" style="margin-top:2px;">
                  ${isAdmin
                    ? 'Hand over completed exam papers to teachers → Teachers enter marks → Verify &amp; Publish → Download Marklists &amp; Notice Board Overview.'
                    : 'Enter marks for exam papers handed over to you and submit for Admin verification &amp; publishing.'}
                </p>
              </div>
              <div class="ind-roster-controls">
                <select class="form-select" id="mk-date-filter" style="height:38px; min-width:140px; border-radius:10px;">
                  <option value="all" ${this._marksDateFilter === 'all' ? 'selected' : ''}>All Exam Days</option>
                  ${examDates.map((d) => `<option value="${esc(d)}" ${this._marksDateFilter === d ? 'selected' : ''}>${esc(fmtDateFull(d))}</option>`).join('')}
                </select>
                <select class="form-select" id="mk-term-filter" style="height:38px; min-width:140px; border-radius:10px;">
                  <option value="all" ${activeTerm === 'all' ? 'selected' : ''}>All Seasons / Terms</option>
                  ${terms.map((t) => `<option value="${esc(t)}" ${activeTerm === t ? 'selected' : ''}>${esc(t)}${t === curDefault ? ' ★' : ''}</option>`).join('')}
                </select>
                <select class="form-select" id="mk-level-filter" style="height:38px; min-width:130px; border-radius:10px;">
                  <option value="all">All Levels</option>
                  ${levels.map((l) => `<option value="${esc(l)}" ${this._marksLevelFilter === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
                </select>
                ${isAdmin ? `
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-mk-day-stickers" title="Print borderless A5 subject envelope stickers for all listed papers"><i data-lucide="tags"></i> Subject Stickers (A5)</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-mk-notice-board"><i data-lucide="clipboard-list"></i> Notice Board Marklist</button>
                  <button type="button" class="btn btn-primary btn-sm" id="btn-mk-all-marklists"><i data-lucide="printer"></i> All Student Marklists</button>
                ` : ''}
              </div>
            </div>
          </div>

          <div class="table-responsive">
            <table class="tms-table" style="width:100%;">
              <thead>
                <tr>
                  <th>EXAM / SUBJECT</th>
                  <th>LEVEL / CLASS</th>
                  <th>DATE</th>
                  <th>TEACHER (HANDOVER)</th>
                  <th>ENTERED</th>
                  <th>STATUS</th>
                  <th style="text-align:right;">ACTION</th>
                </tr>
              </thead>
              <tbody>
                ${filteredPapers.length ? filteredPapers.map((p) => {
                  const st = p.marksStatus || 'scheduled';
                  const pMarks = this._marks.filter((m) => m.paperId === p.id);
                  const pAtt = this._examAttendance.filter((a) => a.paperId === p.id);
                  const attP = pAtt.filter((a) => a.status === 'present').length;
                  const attAB = pAtt.filter((a) => a.status === 'absent').length;
                  const eligibleCount = this._students.filter((s) => matchStudentToTarget(s, p.levelOrClass)).length;
                  return `
                    <tr>
                      <td>
                        <div style="font-weight:700;">${esc(p.subject)}</div>
                        <div style="font-size:0.72rem; color:var(--text-muted);">${esc(p.term || '')} · Max ${esc(p.maxMarks ?? 100)}</div>
                      </td>
                      <td><span class="badge badge-info">${esc(p.levelOrClass || 'All')}</span></td>
                      <td style="white-space:nowrap; font-size:0.82rem;">${esc(formatDateDDMMYYYY(p.examDate))}</td>
                      <td>
                        ${p.assignedTeacherName
                          ? `<div style="font-weight:700; font-size:0.82rem;">${esc(p.assignedTeacherName)}</div>
                             ${p.assignedTeacherEmail ? `<div style="font-size:0.69rem; color:#1A659F;">${esc(p.assignedTeacherEmail)}</div>` : ''}
                             ${p.handedOverAt ? `<div style="font-size:0.69rem; color:var(--text-muted); margin-top:1px;">${esc(formatDateDDMMYYYY(String(p.handedOverAt).slice(0, 10)))} &bull; ${esc(formatTime12h(p.handedOverAt))}</div>` : ''}`
                          : '<span style="color:var(--text-muted); font-size:0.78rem;">Not handed over</span>'}
                      </td>
                      <td style="font-weight:700; font-size:0.82rem;">
                        <div>${pMarks.length} / ${eligibleCount}</div>
                        ${pAtt.length
                          ? `<div style="font-size:0.7rem; font-weight:700; margin-top:2px;"><span style="color:#059669;">P: ${attP}</span> &bull; <span style="color:#dc2626;">AB: ${attAB}</span></div>`
                          : `<div style="font-size:0.68rem; color:var(--text-muted); margin-top:2px;">Att: Pending</div>`}
                      </td>
                      <td>${statusMeta(st)}</td>
                      <td style="text-align:right; white-space:nowrap;">
                        <div style="display:inline-flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                          ${isAdmin ? `
                            <button type="button" class="btn btn-secondary btn-sm btn-mk-attendance" data-id="${esc(p.id)}" title="Record Exam Attendance from Sign Sheet"><i data-lucide="user-check"></i> Attendance</button>
                            <button type="button" class="btn btn-secondary btn-sm btn-mk-handover" data-id="${esc(p.id)}"><i data-lucide="send"></i> ${p.assignedTeacherName ? 'Reassign' : 'Handover'}</button>
                            <button type="button" class="btn btn-secondary btn-sm btn-mk-sticker" data-id="${esc(p.id)}" title="Print borderless A5 Subject Answer-Paper Envelope Sticker"><i data-lucide="tag"></i> Sticker</button>
                          ` : ''}
                          <button type="button" class="btn btn-primary btn-sm btn-mk-enter" data-id="${esc(p.id)}"><i data-lucide="pen-line"></i> ${st === 'published' ? 'View' : 'Marks'}</button>
                          ${isAdmin && st === 'submitted' ? `
                            <button type="button" class="btn btn-primary btn-sm btn-mk-publish" data-id="${esc(p.id)}" style="background:#059669; border-color:#059669;"><i data-lucide="check-circle-2"></i> Publish</button>
                            <button type="button" class="btn btn-secondary btn-sm btn-mk-return" data-id="${esc(p.id)}" title="Send back to teacher"><i data-lucide="rotate-ccw"></i></button>
                          ` : ''}
                          ${isAdmin && st === 'marks_draft' && pMarks.length ? `
                            <button type="button" class="btn btn-primary btn-sm btn-mk-publish" data-id="${esc(p.id)}" style="background:#059669; border-color:#059669;"><i data-lucide="check-circle-2"></i> Verify &amp; Publish</button>
                          ` : ''}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('') : `
                  <tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">${isAdmin ? 'No exam papers scheduled for this filter yet.' : 'No exam papers have been handed over to your account yet.'}</td></tr>
                `}
              </tbody>
            </table>
          </div>
        </div>

        ${isAdmin ? `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Individual Student Marklists (Season: ${esc(activeTerm === 'all' ? 'All Terms' : activeTerm)})</h3>
                <p class="card-desc">Download separate progress card PDFs containing all published exams for each student, with a <strong>Parent / Guardian Sign Area</strong>.</p>
              </div>
              <span class="badge badge-info">${resultStudents.length} Students</span>
            </div>
            <div class="table-responsive">
              <table class="tms-table" style="width:100%;">
                <thead>
                  <tr>
                    <th>REG ID</th>
                    <th>STUDENT</th>
                    <th>LEVEL / CLASS</th>
                    <th>PUBLISHED PAPERS</th>
                    <th style="text-align:right;">MARKLIST</th>
                  </tr>
                </thead>
                <tbody>
                  ${resultStudents.map((s) => {
                    const pubPaperIds = new Set(this._timetable.filter((p) => p.marksStatus === 'published' && (activeTerm === 'all' || p.term === activeTerm)).map((p) => p.id));
                    const cnt = this._marks.filter((m) => m.studentId === s.id && pubPaperIds.has(m.paperId)).length;
                    return `
                      <tr>
                        <td class="font-mono" style="font-weight:700;">${esc(s.admissionNo || '—')}</td>
                        <td>
                          <div style="display:flex; align-items:center; gap:10px;">
                            ${renderExamStudentAvatar(s, 34, true)}
                            <span style="font-weight:700;">${esc(s.fullName)}</span>
                          </div>
                        </td>
                        <td><span class="badge badge-info">${esc(s.level || s.grade || '—')}</span></td>
                        <td>${cnt} published</td>
                        <td style="text-align:right;">
                          <button type="button" class="btn btn-secondary btn-sm btn-mk-one-marklist" data-id="${esc(s.id)}"><i data-lucide="file-text"></i> Marklist PDF</button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  static _getFilteredMarksPapers(activeTerm = null) {
    const user = authService.getCurrentUser() || {};
    const isAdmin = this._isAdminUser();
    const terms = Array.from(new Set(this._timetable.map((t) => t.term).filter(Boolean))).sort();
    const effTerm = activeTerm !== null
      ? activeTerm
      : ((this._marksTermFilter !== 'all' && terms.includes(this._marksTermFilter)) ? this._marksTermFilter : (terms[0] || 'all'));
    return this._timetable.filter((t) => {
      if (effTerm !== 'all' && t.term !== effTerm) return false;
      if (this._marksLevelFilter !== 'all' && t.levelOrClass !== this._marksLevelFilter) return false;
      if (this._marksDateFilter !== 'all' && t.examDate !== this._marksDateFilter) return false;
      if (!isAdmin) {
        const userEmail = String(user.email || '').trim().toLowerCase();
        const paperEmail = String(t.assignedTeacherEmail || '').trim().toLowerCase();
        const assignedToMe = (t.assignedTeacherId && t.assignedTeacherId === user.id)
          || (userEmail && paperEmail && paperEmail === userEmail)
          || (t.assignedTeacherName && user.name && t.assignedTeacherName.toLowerCase() === user.name.toLowerCase());
        return assignedToMe;
      }
      return true;
    });
  }

  static printSubjectEnvelopeStickers(papers) {
    if (!papers || !papers.length) {
      UIComponents.showToast('No exam papers selected to print stickers.', 'warning');
      return;
    }

    const chk = (label, qty = false) => `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:3px 0; border-bottom:0.5px dashed #cbd5e1;">
        <div style="display:flex; align-items:center; gap:6px;">
          <span style="display:inline-block; width:11px; height:11px; border:1.3px solid #0b2239; border-radius:2px; flex-shrink:0;"></span>
          <span>${esc(label)}</span>
        </div>
        ${qty ? '<span style="font-size:8px; color:#475569; white-space:nowrap;">Qty: _______</span>' : ''}
      </div>`;

    const html = papers.map((p, idx) => {
      const isLast = idx === papers.length - 1;
      const students = this._students.filter((s) => matchStudentToTarget(s, p.levelOrClass));
      const pAtt = this._examAttendance.filter((a) => a.paperId === p.id);
      const pMarks = this._marks.filter((m) => m.paperId === p.id);
      const absentCount = pAtt.length
        ? pAtt.filter((a) => a.status === 'absent').length
        : pMarks.filter((m) => m.isAbsent).length;
      const presentCount = pAtt.length
        ? pAtt.filter((a) => a.status === 'present').length
        : (absentCount ? Math.max(0, students.length - absentCount) : null);
      const enteredCount = pMarks.filter((m) => !m.isAbsent).length;

      // Hall-wise script collection breakdown from day arrangement
      const arr = this._getDayArrangement(p.examDate);
      const hallCounts = new Map();
      if (arr?.seats?.length) {
        arr.seats.forEach((st) => {
          if (String(st.level || '').toLowerCase() === String(p.levelOrClass || '').toLowerCase() &&
              (!st.subject || String(st.subject).toLowerCase() === String(p.subject || '').toLowerCase())) {
            const label = st.hallCode || st.hallName || 'Hall';
            hallCounts.set(label, (hallCounts.get(label) || 0) + 1);
          }
        });
      }
      const hallBreakdown = Array.from(hallCounts.entries())
        .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
        .map(([hc, cnt]) => `${esc(hc)}: <strong>${cnt}</strong>`).join(' &nbsp;&bull;&nbsp; ');

      const teacherName = p.assignedTeacherName || '';
      const teacherEmail = p.assignedTeacherEmail || '';
      const handedStr = p.handedOverAt
        ? `${formatDateDDMMYYYY(String(p.handedOverAt).slice(0, 10))} • ${formatTime12h(p.handedOverAt)}`
        : '_______________________';
      const maxM = Number(p.maxMarks ?? 100);
      const passM = Number(p.passMarks ?? 33);

      return `
        <div style="position:relative; overflow:hidden; box-sizing:border-box; ${isLast ? '' : 'page-break-after:always; break-after:page;'} padding:8px 6px 6px; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          ${renderPdfWatermarkImg(0.032, 180)}
          <div style="position:relative; z-index:1;">
            ${renderPdfBrandHeader({
              compact: true,
              logoSize: 38,
              badge: 'Valuation Packet',
              refNo: `${p.levelOrClass || 'LVL'}-${p.examDate || ''}`,
              docTitle: 'Subject Answer-Paper Envelope Sticker'
            })}

            <!-- Prominent Level + Subject Banner -->
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; background:#eef5fa; border:1px solid #bfdbfe; border-left:4px solid #1A659F; border-radius:6px; padding:7px 10px; margin-bottom:8px; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
              <div style="min-width:0;">
                <div style="font-size:7.6px; font-weight:800; color:#1A659F; letter-spacing:0.06em; text-transform:uppercase;">${esc(p.term || 'Official Examination')} &bull; ${esc(p.levelOrClass || '')}</div>
                <div style="font-size:17px; font-weight:900; color:#0b2239; line-height:1.15; text-transform:uppercase;">${esc(p.subject || 'SUBJECT')}</div>
              </div>
              <div style="text-align:right; flex-shrink:0; font-size:8.6px; line-height:1.35; border-left:1px solid #bfdbfe; padding-left:9px;">
                <div style="font-weight:800; color:#0b2239;">${esc(p.examDate ? fmtDateFull(p.examDate) : '—')}</div>
                <div style="color:#334155;">${esc(fmtTimeRange(p.startTime, p.endTime))}</div>
              </div>
            </div>

            <!-- 4-Box Script Overview Strip -->
            <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; margin-bottom:8px; text-align:center;">
              <div style="border:1px solid #cbd5e1; border-radius:6px; padding:5px 4px; background:#f8fafc;">
                <div style="font-size:6.8px; font-weight:700; color:#64748b; text-transform:uppercase;">Total Students</div>
                <div style="font-size:14px; font-weight:900; color:#0b2239;">${students.length}</div>
              </div>
              <div style="border:1px solid #86efac; border-radius:6px; padding:5px 4px; background:#f0fdf4;">
                <div style="font-size:6.8px; font-weight:700; color:#166534; text-transform:uppercase;">Present (Scripts)</div>
                <div style="font-size:14px; font-weight:900; color:#15803d;">${presentCount !== null ? presentCount : '____'}</div>
              </div>
              <div style="border:1px solid #fca5a5; border-radius:6px; padding:5px 4px; background:#fef2f2;">
                <div style="font-size:6.8px; font-weight:700; color:#991b1b; text-transform:uppercase;">Absent (AB)</div>
                <div style="font-size:14px; font-weight:900; color:#dc2626;">${pAtt.length ? absentCount : (absentCount || '____')}</div>
              </div>
              <div style="border:1px solid #bfdbfe; border-radius:6px; padding:5px 4px; background:#eef5fa;">
                <div style="font-size:6.8px; font-weight:700; color:#1A659F; text-transform:uppercase;">Marks Entered</div>
                <div style="font-size:14px; font-weight:900; color:#1A659F;">${enteredCount}</div>
              </div>
            </div>

            <!-- Subject & Handover Overview Table -->
            <table style="width:100%; border-collapse:collapse; font-size:9.1px; margin-bottom:8px;">
              <tr>
                <td style="width:32%; background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:4.5px 7px;">Valuation Teacher</td>
                <td style="border:1px solid #cbd5e1; padding:4.5px 7px; font-weight:800; color:#0b2239;">
                  ${teacherName ? esc(teacherName) : '_____________________________'}
                  ${teacherEmail ? `<div style="font-size:7.6px; font-weight:600; color:#1A659F; margin-top:1px;">${esc(teacherEmail)} (Google Sign-In)</div>` : ''}
                </td>
              </tr>
              <tr>
                <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:4.5px 7px;">Collected From Halls</td>
                <td style="border:1px solid #cbd5e1; padding:4.5px 7px;">${hallBreakdown || 'All Halls Sorted Level-wise (H1–H4)'}</td>
              </tr>
              <tr>
                <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:4.5px 7px;">Marks Scheme</td>
                <td style="border:1px solid #cbd5e1; padding:4.5px 7px;">Max Marks: <strong>${maxM}</strong> &nbsp;&bull;&nbsp; Pass Marks: <strong>${passM}</strong> &nbsp;&bull;&nbsp; ${esc(p.examStream || 'Hostel Exam')}</td>
              </tr>
              <tr>
                <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:4.5px 7px;">Handover Date &amp; Time</td>
                <td style="border:1px solid #cbd5e1; padding:4.5px 7px;"><strong>${esc(handedStr)}</strong></td>
              </tr>
              <tr>
                <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:4.5px 7px;">Return Date &amp; Time</td>
                <td style="border:1px solid #cbd5e1; padding:4.5px 7px;">Returned: _________________________</td>
              </tr>
            </table>

            <!-- Packet Checklist -->
            <div style="border:1px solid #cbd5e1; border-radius:6px; padding:6px 9px; background:#f8fafc; font-size:8.7px; margin-bottom:14px;">
              <div style="font-size:7.8px; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:3px;">Subject Envelope Contents Checklist</div>
              ${chk('Answer Sheets Arranged in Reg ID Order', true)}
              ${chk('Question Paper Copy Enclosed', false)}
              ${chk('Answer Key / Marking Scheme', false)}
              ${chk('Absentee Students List Verified', false)}
              ${chk('Marks Entered & Submitted in ERP Portal', false)}
            </div>

            <!-- Signatures Row -->
            <table style="width:100%; border-collapse:collapse; font-size:8.7px; margin-top:6px;">
              <tr>
                <td style="width:40%; vertical-align:bottom;">
                  <div style="height:36px; border-bottom:1.2px solid #0f172a; margin-bottom:3px;"></div>
                  <div style="font-weight:800; color:#0b2239;">Valuation Teacher's Sign</div>
                  <div style="font-size:7.7px; color:#475569;">${teacherName ? esc(teacherName) : 'Name: _________________'}</div>
                </td>
                <td style="width:20%; text-align:center; vertical-align:middle;">
                  <div style="display:inline-flex; width:54px; height:54px; border:1.2px dashed #94a3b8; border-radius:50%; align-items:center; justify-content:center; color:#64748b; font-size:6.2px; font-weight:800;">SEAL</div>
                </td>
                <td style="width:40%; vertical-align:bottom; text-align:right;">
                  <div style="height:38px; border-bottom:1.2px solid #0b2239; margin-bottom:3px; display:flex; align-items:flex-end; justify-content:flex-end;"><img src="${esc(controllerSignUrl())}" alt="Signature" style="max-height:36px; max-width:110px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;" /></div>
                  <div style="font-weight:800; color:#0b2239;">Controller of Examinations</div>
                  <div style="font-size:8px; font-weight:800; color:#1A659F;">${EXAM_CONTROLLER_NAME}</div>
                </td>
              </tr>
            </table>
            ${renderPdfMiniFooter({ refNo: `${p.levelOrClass || ''}-${p.subject || ''}`, note: 'Subject Answer-Paper Envelope Sticker • Paste Outside Subject Packet', marginTop: '8px' })}
          </div>
        </div>
      `;
    }).join('');

    const titleLbl = papers.length === 1
      ? `Subject Envelope Sticker — ${papers[0].levelOrClass} ${papers[0].subject}`
      : `Subject Envelope Stickers (${papers.length} Packets)`;
    const fname = papers.length === 1
      ? `Subject_Sticker_${papers[0].levelOrClass}_${papers[0].subject}_${papers[0].examDate || 'Exam'}_A5`
      : `Subject_Stickers_${this._marksDateFilter !== 'all' ? this._marksDateFilter : 'All'}_${papers.length}_A5`;

    exportPdf(titleLbl, html, {
      filename: fname.replace(/[^a-zA-Z0-9_-]+/g, '_'),
      category: 'EXM',
      pageSize: 'A5',
      showHeader: false,
      showFooter: false
    });
  }

  static openHandoverPaperModal(paper) {
    const isExtExisting = Boolean(paper.assignedTeacherId && String(paper.assignedTeacherId).startsWith('ext_'));
    const existingDt = paper.handedOverAt ? new Date(paper.handedOverAt) : new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const defDate = !isNaN(existingDt.getTime())
      ? `${existingDt.getFullYear()}-${pad2(existingDt.getMonth() + 1)}-${pad2(existingDt.getDate())}`
      : new Date().toISOString().slice(0, 10);
    const defTime = !isNaN(existingDt.getTime())
      ? `${pad2(existingDt.getHours())}:${pad2(existingDt.getMinutes())}`
      : '12:00';

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div style="background:#eef5fa; border:1px solid #bfdbfe; border-radius:10px; padding:10px 14px; font-size:0.84rem; color:#0b2239;">
          <strong>${esc(paper.subject)}</strong> · ${esc(paper.levelOrClass)} · ${esc(formatDateDDMMYYYY(paper.examDate))} (${esc(paper.term || '')})
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Evaluator Type *</label>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <label style="flex:1; min-width:150px; display:flex; align-items:center; gap:8px; padding:8px 11px; border:1px solid #cbd5e1; border-radius:10px; cursor:pointer; font-weight:700; font-size:0.82rem;">
              <input type="radio" name="ho-mode" value="staff" ${!isExtExisting ? 'checked' : ''} style="accent-color:#1A659F;"> Staff Teacher
            </label>
            <label style="flex:1; min-width:150px; display:flex; align-items:center; gap:8px; padding:8px 11px; border:1px solid #cbd5e1; border-radius:10px; cursor:pointer; font-weight:700; font-size:0.82rem;">
              <input type="radio" name="ho-mode" value="external" ${isExtExisting ? 'checked' : ''} style="accent-color:#1A659F;"> External Examiner
            </label>
          </div>
        </div>
        <div class="form-group" id="ho-staff-wrap" style="margin:0; display:${!isExtExisting ? 'block' : 'none'};">
          <label class="form-label" style="font-weight:700;">Handover Answer Papers To Teacher *</label>
          <select class="form-select" id="ho-teacher">
            <option value="">— Select Teacher / Evaluator —</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}" ${paper.assignedTeacherId === st.id ? 'selected' : ''}>${esc(st.name)} (${esc(st.role)})</option>`).join('')}
          </select>
        </div>
        <div id="ho-ext-wrap" style="display:${isExtExisting ? 'flex' : 'none'}; flex-direction:column; gap:10px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">External Examiner Full Name *</label>
            <input class="form-input" id="ho-ext-name" value="${esc(isExtExisting ? (paper.assignedTeacherName || '') : '')}" placeholder="e.g. USTAD RASHID ALIMI" style="text-transform:uppercase;">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Google Email (for Sign-In &amp; Marks Entry) *</label>
            <input type="email" class="form-input" id="ho-ext-email" value="${esc(isExtExisting ? (paper.assignedTeacherEmail || '') : '')}" placeholder="examiner@gmail.com">
            <div style="font-size:0.72rem; color:var(--text-muted); margin-top:3px;">This examiner can sign in directly with Google using this email and enter marks ONLY for this assigned paper.</div>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Handover Date *</label>
            <input type="date" class="form-input" id="ho-date" value="${esc(defDate)}">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Handover Time *</label>
            <input type="time" class="form-input" id="ho-time" value="${esc(defTime)}">
          </div>
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: `Handover Exam Paper — ${paper.subject}`,
      bodyHtml,
      maxWidth: '520px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-secondary" id="btn-ho-sticker" style="color:#1A659F; border-color:#bfdbfe;"><i data-lucide="tag"></i> Envelope Sticker (A5)</button>
        <button type="button" class="btn btn-primary" id="btn-ho-save"><i data-lucide="send"></i> Confirm Handover</button>
      `
    });
    document.querySelectorAll('input[name="ho-mode"]').forEach((r) => {
      r.addEventListener('change', () => {
        const isExt = document.querySelector('input[name="ho-mode"]:checked')?.value === 'external';
        const sw = document.getElementById('ho-staff-wrap');
        const ew = document.getElementById('ho-ext-wrap');
        if (sw) sw.style.display = isExt ? 'none' : 'block';
        if (ew) ew.style.display = isExt ? 'flex' : 'none';
      });
    });

    const buildHandoverPatch = () => {
      const isExt = document.querySelector('input[name="ho-mode"]:checked')?.value === 'external';
      const dStr = document.getElementById('ho-date')?.value || defDate;
      const tStr = document.getElementById('ho-time')?.value || defTime;
      const dtObj = new Date(`${dStr}T${tStr}:00`);
      const handedOverAt = !isNaN(dtObj.getTime()) ? dtObj.toISOString() : new Date().toISOString();

      let tid = null;
      let tName = '';
      let tEmail = null;
      if (isExt) {
        tName = (document.getElementById('ho-ext-name')?.value || '').trim().toUpperCase();
        tEmail = (document.getElementById('ho-ext-email')?.value || '').trim().toLowerCase() || null;
        if (!tName) return { error: 'Please enter the external examiner name.' };
        if (!tEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(tEmail)) {
          return { error: 'Please enter a valid Google email for the external examiner.' };
        }
        tid = isExtExisting ? paper.assignedTeacherId : `ext_${Date.now().toString(36)}`;
      } else {
        tid = document.getElementById('ho-teacher')?.value;
        const tObj = this._staff.find((s) => s.id === tid);
        if (!tObj) return { error: 'Please select a teacher.' };
        tName = tObj.name;
        tEmail = tObj.email || null;
      }
      return {
        patch: {
          assignedTeacherId: tid,
          assignedTeacherName: tName,
          assignedTeacherEmail: tEmail,
          handedOverAt,
          marksStatus: paper.marksStatus === 'published' ? 'published' : 'handed_over'
        }
      };
    };

    document.getElementById('btn-ho-sticker')?.addEventListener('click', () => {
      const preview = buildHandoverPatch();
      const previewPaper = preview.patch ? { ...paper, ...preview.patch } : paper;
      this.printSubjectEnvelopeStickers([previewPaper]);
    });
    document.getElementById('btn-ho-save')?.addEventListener('click', async () => {
      const res = buildHandoverPatch();
      if (res.error) { UIComponents.showToast(res.error, 'warning'); return; }
      await dbService.update('exam_timetable', paper.id, res.patch);
      Object.assign(paper, res.patch);
      UIComponents.closeModal();
      UIComponents.showToast(`Handed over ${paper.subject} (${paper.levelOrClass}) papers to ${res.patch.assignedTeacherName}.`, 'success');
      await this.render(this._container);
    });
    UIComponents.refreshIcons();
  }

  static _getExamAttendanceStatus(paperId, studentId) {
    const rec = this._examAttendance.find((a) => a.paperId === paperId && a.studentId === studentId);
    return rec ? rec.status : null;
  }

  static openExamAttendanceModal(paper) {
    const user = authService.getCurrentUser() || {};
    const students = this._students.filter((s) => matchStudentToTarget(s, paper.levelOrClass))
      .sort((a, b) => String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true }));
    const arr = this._getDayArrangement(paper.examDate);
    const seatBySid = new Map((arr?.seats || []).map((st) => [st.studentId, st]));
    const attState = new Map();
    students.forEach((s) => {
      const existing = this._getExamAttendanceStatus(paper.id, s.id);
      attState.set(s.id, existing === 'absent' ? 'absent' : 'present');
    });

    const bodyHtml = `
      <div style="font-family:'Anek Malayalam',system-ui,sans-serif;">
        <div style="background:#eef5fa; border:1px solid #bfdbfe; border-radius:10px; padding:10px 14px; margin-bottom:12px; font-size:0.84rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div>
            <strong>${esc(paper.subject)}</strong> &bull; ${esc(paper.levelOrClass)} &bull; ${esc(formatDateDDMMYYYY(paper.examDate))}
            <div style="font-size:0.74rem; color:#475569; margin-top:2px;">Record official exam attendance from the signed hall sheet. <strong>Absent students are automatically locked</strong> so teachers cannot enter their marks.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span id="ea-counts" class="badge badge-info" style="font-size:0.74rem;">P: 0 • AB: 0</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-ea-all-present">All Present</button>
          </div>
        </div>
        <div style="max-height:420px; overflow-y:auto; border:1px solid var(--border-color); border-radius:10px;">
          <table class="tms-table" style="width:100%; margin:0; font-size:0.84rem;">
            <thead>
              <tr>
                <th>REG ID</th>
                <th>STUDENT</th>
                <th>HALL / SEAT</th>
                <th style="text-align:right; width:165px;">ATTENDANCE</th>
              </tr>
            </thead>
            <tbody>
              ${students.length ? students.map((s) => {
                const st = attState.get(s.id) || 'present';
                const seat = seatBySid.get(s.id);
                return `
                  <tr class="ea-row" data-sid="${esc(s.id)}" data-adm="${esc(s.admissionNo || '')}" data-name="${esc(s.fullName || '')}" data-hall="${esc(seat?.hallId || '')}">
                    <td class="font-mono" style="font-weight:700;">${esc(s.admissionNo || '—')}</td>
                    <td>
                      <div style="display:flex; align-items:center; gap:10px;">
                        ${renderExamStudentAvatar(s, 36, false)}
                        <span style="font-weight:700;">${esc(s.fullName)}</span>
                      </div>
                    </td>
                    <td style="font-size:0.76rem; color:var(--text-muted);">${seat ? `${esc(seat.hallCode)} · <strong>${esc(seat.seatNo)}</strong>` : '—'}</td>
                    <td style="text-align:right; white-space:nowrap;">
                      <div style="display:inline-flex; gap:5px;">
                        <button type="button" class="btn btn-sm ea-toggle-p" data-sid="${esc(s.id)}" style="padding:5px 11px; font-weight:800; border:1px solid ${st === 'present' ? '#059669' : '#cbd5e1'}; background:${st === 'present' ? '#059669' : 'transparent'}; color:${st === 'present' ? '#fff' : 'var(--text-muted)'};">Present</button>
                        <button type="button" class="btn btn-sm ea-toggle-a" data-sid="${esc(s.id)}" style="padding:5px 11px; font-weight:800; border:1px solid ${st === 'absent' ? '#dc2626' : '#cbd5e1'}; background:${st === 'absent' ? '#dc2626' : 'transparent'}; color:${st === 'absent' ? '#fff' : 'var(--text-muted)'};">Absent</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="4" style="text-align:center; padding:22px; color:var(--text-muted);">No students eligible for this paper.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Exam Attendance (Sign Sheet) — ${paper.subject} (${paper.levelOrClass})`,
      bodyHtml,
      maxWidth: '720px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-ea-save"><i data-lucide="check-circle-2"></i> Save Exam Attendance</button>
      `
    });

    const paintRow = (sid) => {
      const st = attState.get(sid);
      const bp = document.querySelector(`.ea-toggle-p[data-sid="${sid}"]`);
      const ba = document.querySelector(`.ea-toggle-a[data-sid="${sid}"]`);
      if (bp) {
        bp.style.background = st === 'present' ? '#059669' : 'transparent';
        bp.style.borderColor = st === 'present' ? '#059669' : '#cbd5e1';
        bp.style.color = st === 'present' ? '#ffffff' : 'var(--text-muted)';
      }
      if (ba) {
        ba.style.background = st === 'absent' ? '#dc2626' : 'transparent';
        ba.style.borderColor = st === 'absent' ? '#dc2626' : '#cbd5e1';
        ba.style.color = st === 'absent' ? '#ffffff' : 'var(--text-muted)';
      }
      const pCount = Array.from(attState.values()).filter((v) => v === 'present').length;
      const aCount = Array.from(attState.values()).filter((v) => v === 'absent').length;
      const cntEl = document.getElementById('ea-counts');
      if (cntEl) cntEl.textContent = `P: ${pCount} • AB: ${aCount}`;
    };

    students.forEach((s) => {
      document.querySelector(`.ea-toggle-p[data-sid="${s.id}"]`)?.addEventListener('click', () => { attState.set(s.id, 'present'); paintRow(s.id); });
      document.querySelector(`.ea-toggle-a[data-sid="${s.id}"]`)?.addEventListener('click', () => { attState.set(s.id, 'absent'); paintRow(s.id); });
    });
    document.getElementById('btn-ea-all-present')?.addEventListener('click', () => {
      students.forEach((s) => { attState.set(s.id, 'present'); paintRow(s.id); });
    });
    if (students.length) paintRow(students[0].id);

    document.getElementById('btn-ea-save')?.addEventListener('click', async () => {
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      const nowIso = new Date().toISOString();
      const maxMarks = Number(paper.maxMarks ?? 100);
      const passMarks = Number(paper.passMarks ?? 33);
      let abCount = 0;

      for (const s of students) {
        const status = attState.get(s.id) || 'present';
        const seat = seatBySid.get(s.id);
        await dbService.upsert('exam_attendance', {
          id: `ea_${paper.id}_${s.id}`,
          schoolId,
          paperId: paper.id,
          examDate: paper.examDate,
          levelOrClass: paper.levelOrClass || '',
          subject: paper.subject || '',
          hallId: seat?.hallId || null,
          studentId: s.id,
          admissionNo: s.admissionNo || '',
          studentName: s.fullName || '',
          status,
          recordedBy: user.name || 'Exam Controller',
          recordedById: user.id || '',
          recordedAt: nowIso,
          updatedAt: nowIso
        });

        const mkId = `mk_${paper.id}_${s.id}`;
        const existingMark = this._marks.find((m) => m.id === mkId || (m.paperId === paper.id && m.studentId === s.id));
        if (status === 'absent') {
          abCount++;
          await dbService.upsert('exam_marks', {
            id: mkId,
            schoolId,
            paperId: paper.id,
            examDate: paper.examDate,
            term: paper.term || '',
            examStream: paper.examStream || 'School Exam',
            levelOrClass: paper.levelOrClass || '',
            subject: paper.subject || '',
            maxMarks,
            passMarks,
            studentId: s.id,
            admissionNo: s.admissionNo || '',
            studentName: s.fullName || '',
            marksObtained: 0,
            isAbsent: true,
            grade: 'AB',
            result: 'ABSENT',
            enteredBy: 'Controller Attendance',
            updatedAt: nowIso
          });
        } else if (existingMark && existingMark.isAbsent && existingMark.enteredBy === 'Controller Attendance') {
          await dbService.delete('exam_marks', existingMark.id).catch(() => {});
        }
      }

      try {
        await auditService.log('EXAM_ATTENDANCE_RECORDED', `Recorded exam attendance for ${paper.subject} (${paper.levelOrClass}): ${students.length - abCount} Present, ${abCount} Absent.`, { paperId: paper.id, absent: abCount, total: students.length });
      } catch (_) {}

      UIComponents.closeModal();
      UIComponents.showToast(`Exam attendance saved: ${students.length - abCount} Present, ${abCount} Absent (locked in marks entry).`, 'success');
      if (this._onDutiesChanged) await this._onDutiesChanged();
      else await this.render(this._container);
    });
    UIComponents.refreshIcons();
  }

  static openMarksEntryModal(paper) {
    const user = authService.getCurrentUser() || {};
    const students = this._students.filter((s) => matchStudentToTarget(s, paper.levelOrClass));
    const maxMarks = Number(paper.maxMarks ?? 100);
    const passMarks = Number(paper.passMarks ?? 33);
    const existingMap = new Map(this._marks.filter((m) => m.paperId === paper.id).map((m) => [m.studentId, m]));
    const isReadOnly = paper.marksStatus === 'published' && !(user.isSuperAdmin || user.role === 'super_admin' || user.role === 'admin');

    const bodyHtml = `
      <div style="font-family:'Anek Malayalam',system-ui,sans-serif;">
        <div style="background:#eef5fa; border:1px solid #bfdbfe; border-radius:10px; padding:10px 14px; margin-bottom:12px; font-size:0.84rem; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <span><strong>${esc(paper.subject)}</strong> · ${esc(paper.levelOrClass)} · ${esc(formatDateDDMMYYYY(paper.examDate))}</span>
          <span>Max: <strong>${maxMarks}</strong> · Pass: <strong>${passMarks}</strong></span>
        </div>
        <div style="max-height:400px; overflow-y:auto; border:1px solid var(--border-color); border-radius:10px;">
          <table class="tms-table" style="width:100%; margin:0; font-size:0.84rem;">
            <thead>
              <tr style="background:#f8fafc;">
                <th>Reg ID</th>
                <th>Student Name</th>
                <th style="width:130px;">Marks (/${maxMarks})</th>
                <th style="width:90px; text-align:center;">Grade</th>
              </tr>
            </thead>
            <tbody>
              ${students.map((s) => {
                const ex = existingMap.get(s.id) || {};
                const controllerAbsent = this._getExamAttendanceStatus(paper.id, s.id) === 'absent';
                const val = controllerAbsent ? '' : (ex.isAbsent ? '' : (ex.marksObtained ?? ''));
                const gr = (controllerAbsent || val !== '') ? this._calcGrade(val, maxMarks, controllerAbsent) : { grade: '—' };
                return `
                  <tr class="mk-entry-row" data-sid="${esc(s.id)}" data-adm="${esc(s.admissionNo || '')}" data-name="${esc(s.fullName || '')}" data-ctrl-ab="${controllerAbsent ? '1' : '0'}" style="${controllerAbsent ? 'background:rgba(239,68,68,0.08);' : ''}">
                    <td class="font-mono" style="font-weight:700;">${esc(s.admissionNo || '—')}</td>
                    <td>
                      <div style="display:flex; align-items:center; gap:9px;">
                        ${renderExamStudentAvatar(s, 32, false)}
                        <div>
                          <div style="font-weight:600;">${esc(s.fullName)}</div>
                          ${controllerAbsent ? '<div><span class="badge badge-danger" style="font-size:0.65rem; margin-top:2px;">ABSENT (Sign Sheet)</span></div>' : ''}
                        </div>
                      </div>
                    </td>
                    <td>
                      ${controllerAbsent
                        ? '<span class="badge badge-danger" style="font-size:0.74rem; padding:4px 10px;">ABSENT</span>'
                        : `<input type="number" class="form-input mk-inp" min="0" max="${maxMarks}" step="0.5" value="${esc(val)}" ${isReadOnly ? 'disabled' : ''} style="height:34px; width:100px;">`}
                    </td>
                    <td style="text-align:center; font-weight:800; color:${controllerAbsent ? '#dc2626' : ''};" class="mk-grade">${esc(gr.grade)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Marks Entry — ${paper.subject} (${paper.levelOrClass})`,
      bodyHtml,
      maxWidth: '720px',
      footerHtml: isReadOnly ? `
        <button type="button" class="btn btn-secondary" data-modal-close>Close</button>
      ` : `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-secondary" id="btn-mk-save-draft">Save Draft</button>
        <button type="button" class="btn btn-primary" id="btn-mk-submit-admin"><i data-lucide="send"></i> Submit for Admin Verification</button>
      `
    });

    const recalcRow = (row) => {
      if (row.dataset.ctrlAb === '1') return;
      const inp = row.querySelector('.mk-inp');
      const grEl = row.querySelector('.mk-grade');
      if (!inp || !grEl) return;
      if (inp.value === '') { grEl.textContent = '—'; grEl.style.color = ''; return; }
      const g = this._calcGrade(Number(inp.value), maxMarks, false);
      grEl.textContent = g.grade;
      grEl.style.color = g.result === 'PASS' ? '#059669' : '#dc2626';
    };
    document.querySelectorAll('.mk-entry-row').forEach((row) => {
      row.querySelector('.mk-inp')?.addEventListener('input', () => recalcRow(row));
    });

    const saveMarks = async (newStatus) => {
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      const rows = Array.from(document.querySelectorAll('.mk-entry-row'));
      let saved = 0;
      for (const row of rows) {
        const ctrlAb = row.dataset.ctrlAb === '1';
        const raw = ctrlAb ? '' : (row.querySelector('.mk-inp')?.value ?? '');
        if (!ctrlAb && raw === '') continue;
        const val = ctrlAb ? 0 : Math.min(maxMarks, Math.max(0, Number(raw)));
        const { grade, result } = this._calcGrade(val, maxMarks, ctrlAb);
        await dbService.upsert('exam_marks', {
          id: `mk_${paper.id}_${row.dataset.sid}`,
          schoolId,
          paperId: paper.id,
          examDate: paper.examDate,
          term: paper.term || '',
          examStream: paper.examStream || 'School Exam',
          levelOrClass: paper.levelOrClass || '',
          subject: paper.subject || '',
          maxMarks,
          passMarks,
          studentId: row.dataset.sid,
          admissionNo: row.dataset.adm,
          studentName: row.dataset.name,
          marksObtained: val,
          isAbsent: ctrlAb,
          grade,
          result: ctrlAb ? 'ABSENT' : result,
          enteredBy: ctrlAb ? 'Controller Attendance' : (user.name || 'Teacher'),
          updatedAt: new Date().toISOString()
        });
        saved++;
      }
      await dbService.update('exam_timetable', paper.id, {
        marksStatus: paper.marksStatus === 'published' ? 'published' : newStatus,
        marksSubmittedAt: newStatus === 'submitted' ? new Date().toISOString() : undefined
      });
      UIComponents.closeModal();
      UIComponents.showToast(
        newStatus === 'submitted'
          ? `Submitted ${saved} mark(s) for Admin Verification!`
          : `Saved draft for ${saved} student(s).`,
        'success'
      );
      if (this._onDutiesChanged) await this._onDutiesChanged();
      else await this.render(this._container);
    };

    document.getElementById('btn-mk-save-draft')?.addEventListener('click', () => saveMarks('marks_draft'));
    document.getElementById('btn-mk-submit-admin')?.addEventListener('click', () => saveMarks('submitted'));
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A4 5: SEPARATE STUDENT MARKLIST (WITH PARENT SIGN AREA!) */
  /* ------------------------------------------------------------------ */
  static printStudentMarklists(studentList) {
    const terms = this._getAllExamTerms();
    const curDefault = this._getCurrentExamName();
    const activeTerm = (this._marksTermFilter === 'all')
      ? 'all'
      : (terms.includes(this._marksTermFilter) ? this._marksTermFilter : curDefault);

    const targets = studentList || this._students.filter((s) => this._marksLevelFilter === 'all' || (s.level || s.grade) === this._marksLevelFilter);
    const pubPapers = this._timetable.filter((p) => p.marksStatus === 'published' && (activeTerm === 'all' || p.term === activeTerm));
    const pubIds = new Set(pubPapers.map((p) => p.id));

    if (!pubPapers.length) {
      UIComponents.showToast('No published exam marks found for this season yet.', 'warning');
      return;
    }

    const pages = targets.map((s) => {
      const sMarks = this._marks.filter((m) => m.studentId === s.id && pubIds.has(m.paperId))
        .sort((a, b) => String(a.examDate || '').localeCompare(String(b.examDate || '')));
      const totalObt = sMarks.reduce((acc, m) => acc + (m.isAbsent ? 0 : Number(m.marksObtained || 0)), 0);
      const totalMax = sMarks.reduce((acc, m) => acc + Number(m.maxMarks || 100), 0);
      const pct = totalMax ? ((totalObt / totalMax) * 100).toFixed(1) : '0.0';
      const failed = sMarks.some((m) => m.result === 'FAIL' || m.isAbsent);
      const overall = this._calcGrade(totalObt, totalMax || 100, false);

      return `
        <div style="position:relative; overflow:hidden; page-break-after:always; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:22px; border:2px solid #1A659F; border-radius:14px; margin-bottom:20px; background:#ffffff;">
          ${renderPdfWatermarkImg(0.045, 290)}
          ${renderPdfBrandHeader({
            badge: 'Progress Report',
            refNo: s.admissionNo || '',
            docTitle: `Official Progress Report & Marklist`,
            docSubtitle: `${activeTerm === 'all' ? 'All Exams' : activeTerm} • Session ${TMS_CONFIG.academic.currentYear}`
          })}

          <div style="position:relative; z-index:1; display:grid; grid-template-columns:1fr 1fr; gap:6px 18px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:12px 16px; margin-bottom:14px; font-size:12.5px;">
            <div><span style="color:#64748b;">Student Name:</span> <strong>${esc(s.fullName)}</strong></div>
            <div><span style="color:#64748b;">Register No:</span> <strong style="font-family:'Anek Malayalam',system-ui,sans-serif;">${esc(s.admissionNo || '—')}</strong></div>
            <div><span style="color:#64748b;">Level / Class:</span> <strong>${esc(s.level || s.grade || '—')}</strong></div>
            <div><span style="color:#64748b;">Parent / Guardian:</span> <strong>${esc(s.fatherName || s.guardianName || '—')}</strong></div>
          </div>

          <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:14px;">
            <thead>
              <tr style="background:#eef5fa;">
                <th style="border:1px solid #475569; padding:7px 8px; text-align:left;">Date</th>
                <th style="border:1px solid #475569; padding:7px 8px; text-align:left;">Subject</th>
                <th style="border:1px solid #475569; padding:7px 6px; width:70px;">Max</th>
                <th style="border:1px solid #475569; padding:7px 6px; width:70px;">Pass</th>
                <th style="border:1px solid #475569; padding:7px 6px; width:85px;">Obtained</th>
                <th style="border:1px solid #475569; padding:7px 6px; width:62px;">Grade</th>
                <th style="border:1px solid #475569; padding:7px 6px; width:78px;">Result</th>
              </tr>
            </thead>
            <tbody>
              ${sMarks.length ? sMarks.map((m) => `
                <tr>
                  <td style="border:1px solid #64748b; padding:7px 8px;">${esc(formatDateDDMMYYYY(m.examDate))}</td>
                  <td style="border:1px solid #64748b; padding:7px 8px; font-weight:700;">${esc(m.subject)}</td>
                  <td style="border:1px solid #64748b; padding:7px 6px; text-align:center;">${esc(m.maxMarks)}</td>
                  <td style="border:1px solid #64748b; padding:7px 6px; text-align:center;">${esc(m.passMarks)}</td>
                  <td style="border:1px solid #64748b; padding:7px 6px; text-align:center; font-weight:800;">${m.isAbsent ? 'AB' : esc(m.marksObtained)}</td>
                  <td style="border:1px solid #64748b; padding:7px 6px; text-align:center; font-weight:800;">${esc(m.grade)}</td>
                  <td style="border:1px solid #64748b; padding:7px 6px; text-align:center; font-weight:700; color:${m.result === 'PASS' ? '#059669' : '#dc2626'};">${esc(m.result)}</td>
                </tr>
              `).join('') : '<tr><td colspan="7" style="border:1px solid #64748b; padding:14px; text-align:center; color:#64748b;">No published marks recorded yet for this student.</td></tr>'}
            </tbody>
          </table>

          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:10px; background:#f1f5f9; border:1.5px solid #cbd5e1; border-radius:10px; padding:10px; text-align:center; font-size:12px; margin-bottom:28px;">
            <div><div style="color:#64748b; font-size:10px; text-transform:uppercase; font-weight:700;">Total</div><strong style="font-size:15px;">${totalObt} / ${totalMax}</strong></div>
            <div><div style="color:#64748b; font-size:10px; text-transform:uppercase; font-weight:700;">Percentage</div><strong style="font-size:15px; color:#1A659F;">${pct}%</strong></div>
            <div><div style="color:#64748b; font-size:10px; text-transform:uppercase; font-weight:700;">Overall Grade</div><strong style="font-size:15px;">${sMarks.length ? overall.grade : '—'}</strong></div>
            <div><div style="color:#64748b; font-size:10px; text-transform:uppercase; font-weight:700;">Status</div><strong style="font-size:14px; color:${!sMarks.length ? '#64748b' : failed ? '#dc2626' : '#059669'};">${!sMarks.length ? 'PENDING' : failed ? 'NEEDS SUPPORT' : 'PASSED'}</strong></div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:46px; font-size:11.5px;">
            <div style="text-align:center; min-width:165px;">
              <div style="border-top:1.5px solid #0f172a; padding-top:5px;"><strong>Parent / Guardian Signature</strong></div>
              <div style="font-size:10px; color:#64748b; margin-top:2px;">Date: ____ / ____ / ______</div>
            </div>
            <div style="text-align:center; min-width:155px;">
              ${renderPrincipalSignImg(42, 'center')}
              <div style="border-top:1.5px solid #0f172a; padding-top:5px;"><strong>Mentor / Principal</strong></div>
            </div>
            <div style="text-align:center; min-width:175px;">
              ${renderControllerSignImg(42, 'center')}
              <div style="border-top:1.5px solid #0f172a; padding-top:5px;"><strong>Controller of Examinations</strong></div>
              <div style="color:#1A659F; font-weight:800; font-size:11px;">${EXAM_CONTROLLER_NAME}</div>
            </div>
          </div>
          ${renderPdfMiniFooter({ refNo: s.admissionNo || '', note: 'Official Progress Report • Parent Copy', marginTop: '20px' })}
        </div>
      `;
    }).join('');

    exportPdf('Student Marklists', pages, { filename: `Marklist-${targets.length === 1 ? (targets[0].admissionNo || targets[0].fullName) : activeTerm}`, showHeader: false, showFooter: false });
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A4 6: CAMPUS NOTICE BOARD OVERVIEW MARKLIST              */
  /* ------------------------------------------------------------------ */
  static printOverviewMarklist() {
    const terms = this._getAllExamTerms();
    const curDefault = this._getCurrentExamName();
    const activeTerm = (this._marksTermFilter === 'all')
      ? 'all'
      : (terms.includes(this._marksTermFilter) ? this._marksTermFilter : curDefault);
    const pubPapers = this._timetable.filter((p) => p.marksStatus === 'published' && (activeTerm === 'all' || p.term === activeTerm));
    const pubIds = new Set(pubPapers.map((p) => p.id));

    if (!pubPapers.length) {
      UIComponents.showToast('Publish at least one exam paper before printing the Overview Marklist.', 'warning');
      return;
    }

    const students = this._students.filter((s) => this._marksLevelFilter === 'all' || (s.level || s.grade) === this._marksLevelFilter);
    const ranked = students.map((s) => {
      const sMarks = this._marks.filter((m) => m.studentId === s.id && pubIds.has(m.paperId));
      const totalObt = sMarks.reduce((a, m) => a + (m.isAbsent ? 0 : Number(m.marksObtained || 0)), 0);
      const totalMax = sMarks.reduce((a, m) => a + Number(m.maxMarks || 100), 0);
      const pct = totalMax ? (totalObt / totalMax) * 100 : 0;
      const failed = sMarks.some((m) => m.result === 'FAIL' || m.isAbsent);
      return { s, count: sMarks.length, totalObt, totalMax, pct, failed, grade: sMarks.length ? this._calcGrade(totalObt, totalMax || 100, false).grade : '—' };
    }).filter((r) => r.count > 0).sort((a, b) => b.pct - a.pct);

    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:18px; background:#ffffff;">
        ${renderPdfWatermarkImg(0.04, 300)}
        ${renderPdfBrandHeader({
          badge: 'Notice Board',
          docTitle: 'Campus Notice Board — Consolidated Results Overview',
          docSubtitle: `Season: ${activeTerm === 'all' ? 'All Exams' : activeTerm} • Level: ${this._marksLevelFilter === 'all' ? 'All Levels' : this._marksLevelFilter} • Total Published: ${ranked.length}`
        })}
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:11.5px;">
          <thead>
            <tr style="background:#eef5fa;">
              <th style="border:1px solid #334155; padding:7px 6px; width:50px;">Rank</th>
              <th style="border:1px solid #334155; padding:7px 8px; width:100px;">Reg ID</th>
              <th style="border:1px solid #334155; padding:7px 8px; text-align:left;">Student Name</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:74px;">Level</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:90px;">Total</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:64px;">%</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:56px;">Grade</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:76px;">Result</th>
            </tr>
          </thead>
          <tbody>
            ${ranked.map((r, i) => `
              <tr>
                <td style="border:1px solid #475569; padding:7px 6px; text-align:center; font-weight:800;">#${i + 1}</td>
                <td style="border:1px solid #475569; padding:7px 8px; font-family:'Anek Malayalam',system-ui,sans-serif; font-weight:700;">${esc(r.s.admissionNo || '—')}</td>
                <td style="border:1px solid #475569; padding:7px 8px; font-weight:700;">${esc(r.s.fullName)}</td>
                <td style="border:1px solid #475569; padding:7px 6px; text-align:center;">${esc(r.s.level || r.s.grade || '—')}</td>
                <td style="border:1px solid #475569; padding:7px 6px; text-align:center; font-weight:700;">${r.totalObt} / ${r.totalMax}</td>
                <td style="border:1px solid #475569; padding:7px 6px; text-align:center; font-weight:800;">${r.pct.toFixed(1)}%</td>
                <td style="border:1px solid #475569; padding:7px 6px; text-align:center; font-weight:800;">${esc(r.grade)}</td>
                <td style="border:1px solid #475569; padding:7px 6px; text-align:center; font-weight:700; color:${r.failed ? '#dc2626' : '#059669'};">${r.failed ? 'FAIL' : 'PASS'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div style="position:relative; z-index:1; margin-top:34px; text-align:right; font-size:12px;">
          Controller of Examinations: <strong style="color:#1A659F;">${EXAM_CONTROLLER_NAME}</strong>
        </div>
        ${renderPdfMiniFooter({ note: 'Official Results Overview • Notice Board Display', marginTop: '18px' })}
      </div>
    `;
    exportPdf('Campus Notice Board — Results Overview', html, { filename: `NoticeBoard-Results-${activeTerm}`, showHeader: false, showFooter: false });
  }

  /* ------------------------------------------------------------------ */
  /* ANTI-MIXING DAILY HALL ARRANGEMENT GENERATOR                       */
  /* ------------------------------------------------------------------ */
  static async generateDayArrangement(examDate) {
    if (this._isQuranExamDay(examDate)) {
      UIComponents.showToast(`${formatDateDDMMYYYY(examDate)} is a Quran & Hifz Oral Exam day (no mixed seating). Use the level-wise halls (H1–H4) below.`, 'info');
      this._selectedDate = examDate;
      this._subTab = 'seating';
      await this.render(this._container);
      return;
    }
    if (!this._halls.length) { UIComponents.showToast('Add at least one Exam Hall first.', 'warning'); return; }
    const dayPapers = this._timetable.filter((t) => t.examDate === examDate);
    if (!dayPapers.length) {
      UIComponents.showToast(`No exam subjects scheduled for ${formatDateDDMMYYYY(examDate)}. Add an Exam Day first.`, 'warning');
      return;
    }

    // Build student -> paper map for this exact date
    const eligible = [];
    for (const s of this._students) {
      const paper = dayPapers.find((t) => matchStudentToTarget(s, t.levelOrClass));
      if (paper) {
        eligible.push({ student: s, paper, levelKey: getStudentExamKey(s) });
      }
    }
    if (!eligible.length) {
      UIComponents.showToast('No students match the levels/classes scheduled on this date.', 'warning');
      return;
    }

    // Group students by Level/Class (sorted by Reg ID inside each level)
    const buckets = new Map();
    eligible.forEach((item) => {
      if (!buckets.has(item.levelKey)) buckets.set(item.levelKey, []);
      buckets.get(item.levelKey).push(item);
    });
    buckets.forEach((arr) => arr.sort((a, b) => String(a.student.admissionNo || '').localeCompare(String(b.student.admissionNo || ''), undefined, { numeric: true })));

    // Helper: pick next student whose level is NOT already on this bench
    const pickNext = (benchLevels) => {
      const sortedKeys = Array.from(buckets.keys())
        .filter((k) => buckets.get(k).length > 0)
        .sort((a, b) => buckets.get(b).length - buckets.get(a).length);
      if (!sortedKeys.length) return null;
      const nonMixed = sortedKeys.find((k) => !benchLevels.has(k));
      const chosenKey = nonMixed || sortedKeys[0];
      return buckets.get(chosenKey).shift();
    };

    const existingArr = this._getDayArrangement(examDate);
    const invigilators = { ...(existingArr?.invigilators || {}) };
    this._halls.forEach((h) => {
      if (!invigilators[h.id] && h.invigilatorId) {
        invigilators[h.id] = { id: h.invigilatorId, name: h.invigilatorName };
      }
    });

    const seats = [];
    let unseated = 0;

    for (const h of this._halls) {
      const benches = Math.max(1, Number(h.benchCount || 5));
      const spb = Math.max(1, Number(h.seatsPerBench || 2));
      for (let b = 1; b <= benches; b++) {
        const bCode = benchIndexToCode(b);
        const benchLevels = new Set();
        for (let p = 1; p <= spb; p++) {
          const picked = pickNext(benchLevels);
          if (!picked) break;
          benchLevels.add(picked.levelKey);
          seats.push({
            hallId: h.id,
            hallCode: h.hallCode,
            hallName: h.hallName,
            benchNo: b,
            benchCode: bCode,
            seatPos: p,
            seatNo: formatSeatLabel(b, p),
            studentId: picked.student.id,
            admissionNo: picked.student.admissionNo || '',
            studentName: picked.student.fullName || '',
            level: picked.levelKey,
            subject: picked.paper.subject || '',
            term: picked.paper.term || '',
            examStream: picked.paper.examStream || 'School Exam',
            startTime: picked.paper.startTime || '',
            endTime: picked.paper.endTime || ''
          });
        }
      }
    }

    buckets.forEach((arr) => { unseated += arr.length; });

    const arrDoc = {
      id: `arr_${examDate}`,
      schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
      examDate,
      seats,
      invigilators,
      updatedAt: new Date().toISOString()
    };

    await dbService.upsert('exam_day_arrangements', arrDoc);
    try {
      await auditService.log('EXAM_DAY_ARRANGEMENT_GENERATED', `Generated seating for ${formatDateDDMMYYYY(examDate)}: ${seats.length} seated (${unseated} unseated).`, { examDate, count: seats.length });
    } catch (_) {}

    UIComponents.showToast(
      `Generated ${formatDateDDMMYYYY(examDate)} arrangement: ${seats.length} student(s) seated with anti-mixing levels${unseated ? ` (${unseated} need more hall capacity)` : ''}!`,
      unseated ? 'warning' : 'success'
    );
    await this.render(this._container);
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A4 1: HALL DOOR ARRANGEMENT (Reg ID — Seat No)           */
  /* ------------------------------------------------------------------ */
  static printDoorSheet(examDate, hallId) {
    const hall = this._halls.find((h) => h.id === hallId);
    const arr = this._getDayArrangement(examDate);
    if (!hall || !arr) { UIComponents.showToast('Generate the arrangement for this day first.', 'warning'); return; }
    const seats = (arr.seats || []).filter((s) => s.hallId === hall.id)
      .sort((a, b) => (a.benchNo - b.benchNo) || (a.seatPos - b.seatPos));
    const invName = this._resolveHallInvigilator(examDate, hall, arr)?.name || 'Unassigned';
    const dayPapers = this._timetable.filter((t) => t.examDate === examDate);
    const examName = Array.from(new Set(dayPapers.map((p) => p.term).filter(Boolean))).join(' / ') || this._getCurrentExamName();
    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:18px; background:#ffffff;">
        ${renderPdfWatermarkImg(0.04, 280)}
        ${renderPdfBrandHeader({
          badge: 'Door Display',
          refNo: hall.hallCode,
          date: formatDateDDMMYYYY(examDate),
          docTitle: 'Hall Door Seating Arrangement — Outside Display',
          docSubtitle: `${examName} • ${hall.hallName} (${hall.hallCode}) • ${fmtDateFull(examDate)}`
        })}
        <div style="position:relative; z-index:1; display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px; background:#f1f5f9; border:1.5px solid #cbd5e1; border-radius:10px; padding:12px 16px; margin-bottom:18px; font-size:13.5px;">
          <div><strong>Hall:</strong> <span style="font-size:16px; color:#1A659F; font-weight:800;">${esc(hall.hallName)} (${esc(hall.hallCode)})</span></div>
          <div><strong>Day &amp; Date:</strong> ${esc(fmtDateFull(examDate))}</div>
          <div><strong>Total:</strong> ${seats.length} Students</div>
          <div><strong>Invigilator:</strong> ${esc(invName)}</div>
        </div>
        <div style="position:relative; z-index:1; display:grid; grid-template-columns:repeat(3, 1fr); gap:10px;">
          ${seats.map((s) => `
            <div style="border:1.8px solid #0f172a; border-radius:8px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; font-size:14px;">
              <strong style="font-family:'Anek Malayalam',system-ui,sans-serif; font-size:15px;">${esc(s.admissionNo || s.studentName)}</strong>
              <span style="background:#1A659F; color:#fff; font-weight:800; padding:3px 10px; border-radius:6px; font-size:14px;">${esc(s.seatNo)}</span>
            </div>
          `).join('')}
        </div>
        <div style="position:relative; z-index:1; margin-top:26px; text-align:right; font-size:11.5px; color:#334155;">
          Controller of Examinations: <strong style="color:#1A659F;">${EXAM_CONTROLLER_NAME}</strong>
        </div>
        ${renderPdfMiniFooter({ refNo: `${hall.hallCode}-${examDate}`, note: 'Exam Hall Door Chart', marginTop: '14px' })}
      </div>
    `;
    exportPdf(`Door Arrangement — ${hall.hallName}`, html, { filename: `DoorSheet-${hall.hallCode}-${examDate}`, showHeader: false, showFooter: false });
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A4: SINGLE-COLOR ROYAL BLUE ANSWER SHEETS (EXCL. QURAN)  */
  /* ------------------------------------------------------------------ */
  static _isQuranSubject(subj) {
    return /quran|hifz|tajweed|qiraat|nazra|hifdh/i.test(String(subj || ''));
  }

  static _buildAnswerSheetPageHtml({ seat, hall, examDate, dayPaper, invName, isLast }) {
    const BLUE = '#1A659F';
    const TINT = '#EFF5FA';
    const TINT_SOFT = '#F6F9FC';
    const dObj = examDate ? new Date(`${examDate}T00:00:00`) : null;
    const dayName = dObj && !isNaN(dObj.getTime())
      ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dObj.getDay()]
      : '—';
    const dateDisp = examDate ? formatDateDDMMYYYY(examDate) : '—';
    const startT = dayPaper?.startTime ? formatTime12h(dayPaper.startTime) : '';
    const endT = dayPaper?.endTime ? formatTime12h(dayPaper.endTime) : '';
    const timeDisp = startT && endT ? `${startT} – ${endT}` : (startT || '—');
    const termLabel = dayPaper?.term || this._getCurrentExamName();
    const subjectLabel = seat.subject || dayPaper?.subject || '—';
    const maxMarks = Number(dayPaper?.maxMarks || dayPaper?.totalMarks || dayPaper?.fullMarks || 100) || 100;
    const invDisplay = (invName && invName !== 'Unassigned') ? invName : '_________________________';
    const logoUrl = (() => {
      try { return resolvePdfLogoUrl(); } catch (_) { return './tps-logo.png'; }
    })();

    return `
      <div style="box-sizing:border-box; width:100%; height:266mm; max-height:266mm; overflow:hidden; padding:2mm 2mm 0; background:#FFFFFF; color:${BLUE}; font-family:'Anek Malayalam',system-ui,sans-serif; ${isLast ? '' : 'page-break-after:always; break-after:page;'} page-break-inside:avoid; break-inside:avoid; display:flex; flex-direction:column; justify-content:space-between; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
        <div>

        <!-- Perfectly Centered Single-Color Royal Blue Brand Header -->
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; border-bottom:2px solid ${BLUE}; padding-bottom:10px; margin-bottom:12px;">
          ${logoUrl ? `<img src="${esc(logoUrl)}" alt="TGCIS" style="width:46px; height:46px; object-fit:contain; display:block; margin:0 auto 5px;" />` : ''}
          <div style="font-size:16.5px; font-weight:900; letter-spacing:0.03em; color:${BLUE}; text-transform:uppercase; line-height:1.15;">THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES</div>
          <div style="font-size:9.2px; font-weight:700; color:${BLUE}; letter-spacing:0.07em; margin-top:2px;">TGCIS-MAJHIKHANDA &bull; ${esc(String(termLabel).toUpperCase())}</div>
          <div style="display:inline-block; margin-top:6px; background:${BLUE}; color:#FFFFFF; font-size:9.4px; font-weight:900; letter-spacing:0.12em; padding:3px 16px; border-radius:999px; text-transform:uppercase;">Official Examination Answer Sheet</div>
        </div>

        <!-- Hero Register Number Box (Full Width, No Hall Number) -->
        <div style="border:2px solid ${BLUE}; background:${TINT}; border-radius:6px; padding:9px 14px; margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; gap:12px;">
          <div>
            <div style="font-size:7.8px; font-weight:800; letter-spacing:0.12em; text-transform:uppercase; color:${BLUE};">Register Number</div>
            <div style="font-size:27px; font-weight:900; letter-spacing:0.06em; line-height:1.08; font-family:var(--font-mono, monospace); color:${BLUE};">${esc(seat.admissionNo || '________________')}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:7.8px; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:${BLUE};">Total Mark</div>
            <div style="font-size:22px; font-weight:900; line-height:1.08; color:${BLUE};">${maxMarks}</div>
          </div>
        </div>

        <!-- Student, Subject, Date, Day & Invigilator Name Table -->
        <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:10px;">
          <tr>
            <td style="width:17%; border:1.1px solid ${BLUE}; background:${TINT_SOFT}; padding:6px 9px; font-weight:800; text-transform:uppercase; font-size:8.4px; letter-spacing:0.04em;">Subject</td>
            <td colspan="3" style="border:1.1px solid ${BLUE}; padding:6px 10px; font-size:13.5px; font-weight:900; letter-spacing:0.02em; text-transform:uppercase;">${esc(subjectLabel)}</td>
          </tr>
          <tr>
            <td style="border:1.1px solid ${BLUE}; background:${TINT_SOFT}; padding:5.5px 9px; font-weight:800; text-transform:uppercase; font-size:8.4px; letter-spacing:0.04em;">Student Name</td>
            <td style="width:43%; border:1.1px solid ${BLUE}; padding:5.5px 9px; font-weight:800; font-size:11px; text-transform:uppercase;">${esc(seat.studentName || '—')}</td>
            <td style="width:14%; border:1.1px solid ${BLUE}; background:${TINT_SOFT}; padding:5.5px 9px; font-weight:800; text-transform:uppercase; font-size:8.4px; letter-spacing:0.04em;">Level</td>
            <td style="width:26%; border:1.1px solid ${BLUE}; padding:5.5px 9px; font-weight:800;">${esc(seat.level || dayPaper?.levelOrClass || '—')}</td>
          </tr>
          <tr>
            <td style="border:1.1px solid ${BLUE}; background:${TINT_SOFT}; padding:5.5px 9px; font-weight:800; text-transform:uppercase; font-size:8.4px; letter-spacing:0.04em;">Date</td>
            <td style="border:1.1px solid ${BLUE}; padding:5.5px 9px; font-weight:800; font-variant-numeric:tabular-nums;">${esc(dateDisp)} <span style="font-weight:700; margin-left:8px;">&bull; Time: ${esc(timeDisp)}</span></td>
            <td style="border:1.1px solid ${BLUE}; background:${TINT_SOFT}; padding:5.5px 9px; font-weight:800; text-transform:uppercase; font-size:8.4px; letter-spacing:0.04em;">Day</td>
            <td style="border:1.1px solid ${BLUE}; padding:5.5px 9px; font-weight:800; text-transform:uppercase;">${esc(dayName)}</td>
          </tr>
          <tr>
            <td style="border:1.1px solid ${BLUE}; background:${TINT_SOFT}; padding:5.5px 9px; font-weight:800; text-transform:uppercase; font-size:8.4px; letter-spacing:0.04em;">Invigilator</td>
            <td colspan="3" style="border:1.1px solid ${BLUE}; padding:5.5px 9px; font-weight:800; font-size:10.5px;">${esc(invDisplay)}</td>
          </tr>
        </table>

        <!-- Sub Sheet Count + Single Total Marks Box + Invigilator Signature -->
        <table style="width:100%; border-collapse:collapse; margin-bottom:10px;">
          <tr>
            <td style="width:28%; border:1.5px solid ${BLUE}; background:${TINT_SOFT}; padding:8px 10px; text-align:center; vertical-align:top;">
              <div style="font-size:7.8px; font-weight:900; text-transform:uppercase; letter-spacing:0.07em; margin-bottom:6px;">No. of Sub Sheets</div>
              <div style="border:1.5px solid ${BLUE}; background:#FFFFFF; height:32px; border-radius:4px;"></div>
            </td>
            <td style="width:32%; border:1.5px solid ${BLUE}; border-left:none; background:${TINT}; padding:8px 10px; text-align:center; vertical-align:top;">
              <div style="font-size:7.8px; font-weight:900; text-transform:uppercase; letter-spacing:0.07em; margin-bottom:6px;">Total Marks Obtained</div>
              <div style="border:1.8px solid ${BLUE}; background:#FFFFFF; height:32px; border-radius:4px; display:flex; align-items:center; justify-content:flex-end; padding:0 10px; font-size:13px; font-weight:900; color:${BLUE};">/ ${maxMarks}</div>
            </td>
            <td style="width:40%; border:1.5px solid ${BLUE}; border-left:none; background:#FFFFFF; padding:8px 11px; vertical-align:bottom; text-align:center;">
              <div style="height:30px;"></div>
              <div style="border-top:1.1px solid ${BLUE}; padding-top:3px; font-size:8.6px; font-weight:900; text-transform:uppercase; letter-spacing:0.04em;">Signature of Invigilator</div>
              <div style="font-size:7.6px; font-weight:700; margin-top:1px;">${esc(invDisplay)}</div>
            </td>
          </tr>
        </table>

        </div>

        <!-- Clean blank space above; pinned bottom footer -->
        <div style="border-top:1.2px solid ${BLUE}; margin-top:auto; padding-top:5px; display:flex; justify-content:space-between; align-items:center; font-size:7.6px; font-weight:800; color:${BLUE}; letter-spacing:0.05em;">
          <span>CONTROLLER OF EXAMINATIONS &bull; TGCIS</span>
          <span>${esc(seat.admissionNo || '')} &bull; ${esc(subjectLabel)} &bull; ${esc(dateDisp)}</span>
        </div>

      </div>
    `;
  }

  static openAnswerSheetsPrintModal(examDate, hallId) {
    const hall = this._halls.find((h) => h.id === hallId);
    const arr = this._getDayArrangement(examDate);
    const dayCount = (arr?.seats || []).filter((s) => !this._isQuranSubject(s.subject)).length;
    const hallCount = (arr?.seats || []).filter((s) => s.hallId === hallId && !this._isQuranSubject(s.subject)).length;
    const allDates = this._getExamDates().filter((d) => !this._isQuranExamDay(d));
    const allDaysTotal = allDates.reduce((sum, d) => {
      const a = this._getDayArrangement(d);
      return sum + (a?.seats || []).filter((s) => !this._isQuranSubject(s.subject)).length;
    }, 0);

    const isQuranDay = this._isQuranExamDay(examDate);

    UIComponents.openModal({
      title: 'Print Answer Sheets (A4 · Royal Blue)',
      maxWidth: '480px',
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div style="padding:10px 12px; border-radius:10px; background:#EFF5FA; border:1px solid #BFDBFE; color:#1A659F; font-size:0.8rem; font-weight:600; line-height:1.45;">
            Clean borderless single-color <strong>Royal Blue (#1A659F)</strong> A4 Answer Sheet with pre-printed <strong>Register Number, Subject, Student Name, Level, Date, Day, Invigilator Name</strong>, <strong>No. of Sub Sheets</strong>, <strong>Total Marks Obtained / Max</strong> &amp; <strong>Invigilator Signature</strong>. <strong>Quran / Hifz oral exams are automatically excluded.</strong>
          </div>
          ${isQuranDay ? `<div style="padding:9px 12px; border-radius:9px; background:#FFFBEB; border:1px solid #FDE68A; color:#92400E; font-size:0.78rem; font-weight:700;">Selected day (${esc(formatDateDDMMYYYY(examDate))}) is a Quran Exam day — no answer sheets apply for this day.</div>` : ''}
          <div style="display:flex; flex-direction:column; gap:8px;">
            <button type="button" class="btn btn-secondary" id="btn-as-hall" ${isQuranDay || !hallCount ? 'disabled' : ''} style="justify-content:space-between; padding:11px 14px; font-weight:700;">
              <span><i data-lucide="building-2"></i> Selected Hall Only (${esc(hall?.hallCode || '—')})</span>
              <span class="badge badge-info">${hallCount} sheets</span>
            </button>
            <button type="button" class="btn btn-primary" id="btn-as-day" ${isQuranDay || !dayCount ? 'disabled' : ''} style="justify-content:space-between; padding:11px 14px; font-weight:700;">
              <span><i data-lucide="calendar-check"></i> All Halls — ${esc(formatDateDDMMYYYY(examDate))}</span>
              <span class="badge" style="background:rgba(255,255,255,0.22); color:#fff;">${dayCount} sheets</span>
            </button>
            <button type="button" class="btn btn-secondary" id="btn-as-all-days" ${!allDaysTotal ? 'disabled' : ''} style="justify-content:space-between; padding:11px 14px; font-weight:700; color:#1A659F; border-color:#93C5FD;">
              <span><i data-lucide="layers"></i> All Exam Days (Excl. Quran)</span>
              <span class="badge badge-info">${allDaysTotal} sheets</span>
            </button>
          </div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`
    });

    document.getElementById('btn-as-hall')?.addEventListener('click', () => {
      UIComponents.closeModal();
      this.printAnswerSheets({ mode: 'hall', examDate, hallId });
    });
    document.getElementById('btn-as-day')?.addEventListener('click', () => {
      UIComponents.closeModal();
      this.printAnswerSheets({ mode: 'day', examDate });
    });
    document.getElementById('btn-as-all-days')?.addEventListener('click', () => {
      UIComponents.closeModal();
      this.printAnswerSheets({ mode: 'all_days' });
    });
    UIComponents.refreshIcons();
  }

  static printAnswerSheets({ mode = 'day', examDate = null, hallId = null } = {}) {
    const targetDates = mode === 'all_days'
      ? this._getExamDates().filter((d) => !this._isQuranExamDay(d))
      : (examDate && !this._isQuranExamDay(examDate) ? [examDate] : []);

    if (!targetDates.length) {
      UIComponents.showToast('Quran / Hifz oral exams do not use printed answer sheets.', 'info');
      return;
    }

    const entries = [];
    for (const dt of targetDates) {
      const arr = this._getDayArrangement(dt);
      if (!arr || !(arr.seats || []).length) continue;
      const dayPapers = this._timetable.filter((t) => t.examDate === dt && !this._isQuranSubject(t.subject));
      const halls = mode === 'hall'
        ? this._halls.filter((h) => h.id === hallId)
        : this._halls;
      for (const h of halls) {
        const invName = this._resolveHallInvigilator(dt, h, arr)?.name || '';
        const hSeats = (arr.seats || [])
          .filter((s) => s.hallId === h.id && !this._isQuranSubject(s.subject))
          .sort((a, b) => (a.benchNo - b.benchNo) || (a.seatPos - b.seatPos));
        for (const seat of hSeats) {
          const dayPaper = dayPapers.find((p) => p.levelOrClass === seat.level && String(p.subject || '').toLowerCase() === String(seat.subject || '').toLowerCase())
            || dayPapers.find((p) => p.levelOrClass === seat.level)
            || dayPapers[0]
            || null;
          entries.push({ seat, hall: h, examDate: dt, dayPaper, invName });
        }
      }
    }

    if (!entries.length) {
      UIComponents.showToast('No non-Quran seated students found. Generate the hall arrangement first.', 'warning');
      return;
    }

    const pagesHtml = entries.map((e, idx) =>
      this._buildAnswerSheetPageHtml({ ...e, isLast: idx === entries.length - 1 })
    ).join('');

    const title = mode === 'hall'
      ? `Answer Sheets — ${entries[0].hall.hallCode} (${formatDateDDMMYYYY(examDate)})`
      : mode === 'all_days'
        ? 'Answer Sheets — All Exam Days (Excl. Quran)'
        : `Answer Sheets — All Halls (${formatDateDDMMYYYY(examDate)})`;
    const fileLabel = mode === 'hall'
      ? `AnswerSheets-${entries[0].hall.hallCode}-${examDate}`
      : mode === 'all_days'
        ? 'AnswerSheets-All-Exam-Days'
        : `AnswerSheets-AllHalls-${examDate}`;

    exportPdf(title, pagesHtml, {
      filename: fileLabel,
      category: 'EXM',
      pageSize: 'A4',
      margin: '0mm',
      showHeader: false,
      showFooter: false,
      showSerialStrip: false
    });
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A4 2: SITTING-ORDER SIGN SHEET (BASITH ADANY)            */
  /* ------------------------------------------------------------------ */
  static printSignSheet(examDate, hallId) {
    const hall = this._halls.find((h) => h.id === hallId);
    const arr = this._getDayArrangement(examDate);
    if (!hall || !arr) { UIComponents.showToast('Generate the arrangement for this day first.', 'warning'); return; }
    const seats = (arr.seats || []).filter((s) => s.hallId === hall.id)
      .sort((a, b) => (a.benchNo - b.benchNo) || (a.seatPos - b.seatPos));
    const invName = this._resolveHallInvigilator(examDate, hall, arr)?.name || '_______________________';
    const dayPapers = this._timetable.filter((t) => t.examDate === examDate);
    const examName = Array.from(new Set(dayPapers.map((p) => p.term).filter(Boolean))).join(' / ') || this._getCurrentExamName();
    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:14px; background:#ffffff;">
        ${renderPdfWatermarkImg(0.038, 280)}
        ${renderPdfBrandHeader({
          compact: true,
          badge: 'Sign Sheet',
          refNo: hall.hallCode,
          date: formatDateDDMMYYYY(examDate),
          docTitle: 'Examination Attendance & Signature Sheet',
          docSubtitle: `${examName} • ${hall.hallName} (${hall.hallCode}) • ${fmtDateFull(examDate)} • Total Seated: ${seats.length}`
        })}
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:11.5px;">
          <thead>
            <tr style="background:#eef5fa;">
              <th style="border:1px solid #334155; padding:7px 6px; width:56px;">Seat</th>
              <th style="border:1px solid #334155; padding:7px 8px; width:105px;">Reg ID</th>
              <th style="border:1px solid #334155; padding:7px 8px; text-align:left;">Student Name</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:72px;">Level</th>
              <th style="border:1px solid #334155; padding:7px 6px;">Subject</th>
              <th style="border:1px solid #334155; padding:7px 8px; width:130px;">Signature</th>
            </tr>
          </thead>
          <tbody>
            ${seats.map((s) => `
              <tr>
                <td style="border:1px solid #475569; padding:9px 6px; text-align:center; font-weight:800;">${esc(s.seatNo)}</td>
                <td style="border:1px solid #475569; padding:9px 8px; font-family:'Anek Malayalam',system-ui,sans-serif; font-weight:700;">${esc(s.admissionNo)}</td>
                <td style="border:1px solid #475569; padding:9px 8px; font-weight:600;">${esc(s.studentName)}</td>
                <td style="border:1px solid #475569; padding:9px 6px; text-align:center;">${esc(s.level)}</td>
                <td style="border:1px solid #475569; padding:9px 6px;">${esc(s.subject)}</td>
                <td style="border:1px solid #475569; padding:9px 8px; height:28px;"></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:46px; font-size:12px;">
          <div style="text-align:center; min-width:200px;">
            <div style="border-top:1.5px solid #0f172a; padding-top:5px;"><strong>Invigilator Signature</strong></div>
            <div style="font-size:11px; color:#334155; margin-top:2px;">Name: <strong>${esc(invName)}</strong></div>
          </div>
          <div style="text-align:center; min-width:220px;">
            ${renderControllerSignImg(42, 'center')}
            <div style="border-top:1.5px solid #0f172a; padding-top:5px;"><strong>Controller of Examinations</strong></div>
            <div style="font-size:11.5px; color:#1A659F; font-weight:800; margin-top:2px;">${EXAM_CONTROLLER_NAME}</div>
          </div>
        </div>
        ${renderPdfMiniFooter({ refNo: `${hall.hallCode}-${examDate}`, note: 'Official Hall Attendance Sheet', marginTop: '18px' })}
      </div>
    `;
    exportPdf(`Sign Sheet — ${hall.hallName} (${formatDateDDMMYYYY(examDate)})`, html, { filename: `SignSheet-${hall.hallCode}-${examDate}`, showHeader: false, showFooter: false });
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A4 3: MAIN NOTICE BOARD (1 Page per Hall, Reg IDs ONLY)  */
  /* ------------------------------------------------------------------ */
  static printNoticeBoard(examDate) {
    const arr = this._getDayArrangement(examDate);
    if (!arr || !(arr.seats || []).length) { UIComponents.showToast('Generate the arrangement for this day first.', 'warning'); return; }
    const pages = this._halls.map((h) => {
      const hSeats = (arr.seats || []).filter((s) => s.hallId === h.id)
        .sort((a, b) => String(a.admissionNo || '').localeCompare(String(b.admissionNo || ''), undefined, { numeric: true }));
      if (!hSeats.length) return '';
      return `
        <div style="position:relative; overflow:hidden; page-break-after:always; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:22px; border:2.5px solid #1A659F; border-radius:14px; margin-bottom:20px; background:#ffffff;">
          ${renderPdfWatermarkImg(0.045, 300)}
          ${renderPdfBrandHeader({
            badge: 'Notice Board',
            refNo: h.hallCode,
            date: formatDateDDMMYYYY(examDate),
            docTitle: `Main Notice Board — ${h.hallName} (${h.hallCode})`,
            docSubtitle: `${Array.from(new Set(this._timetable.filter((t) => t.examDate === examDate).map((p) => p.term).filter(Boolean))).join(' / ') || this._getCurrentExamName()} • ${fmtDateFull(examDate)} • Total Students: ${hSeats.length}`
          })}
          <div style="position:relative; z-index:1; text-align:center; background:#eef5fa; border:1.5px solid #93c5fd; border-radius:10px; padding:10px 16px; margin-bottom:16px;">
            <div style="font-size:26px; color:#1A659F; font-weight:900; line-height:1.15;">${esc(h.hallName)} (${esc(h.hallCode)})</div>
            <div style="font-size:13.5px; font-weight:700; color:#0b2239; margin-top:2px;">${esc(fmtDateFull(examDate))} &nbsp;•&nbsp; Total Students: <span style="color:#1A659F;">${hSeats.length}</span></div>
          </div>
          <div style="position:relative; z-index:1; display:grid; grid-template-columns:repeat(4, 1fr); gap:12px;">
            ${hSeats.map((s) => `
              <div style="border:2px solid #0f172a; border-radius:10px; padding:14px 8px; text-align:center; font-family:'Anek Malayalam',system-ui,sans-serif; font-size:18px; font-weight:900; background:#ffffff;">
                ${esc(s.admissionNo || s.studentName)}
              </div>
            `).join('')}
          </div>
          <div style="position:relative; z-index:1; margin-top:30px; text-align:right; font-size:12px; color:#334155;">
            Controller of Examinations: <strong style="color:#1A659F;">${EXAM_CONTROLLER_NAME}</strong>
          </div>
          ${renderPdfMiniFooter({ refNo: `${h.hallCode}-${examDate}`, note: 'Main Notice Board — Reg IDs Only', marginTop: '14px' })}
        </div>
      `;
    }).filter(Boolean).join('');
    exportPdf(`Notice Board — ${formatDateDDMMYYYY(examDate)}`, pages, { filename: `NoticeBoard-${examDate}`, showHeader: false, showFooter: false });
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A5: HALL ENVELOPE STICKER (Question / Answer / Sign)     */
  /* ------------------------------------------------------------------ */
  static _buildEnvelopeStickerHtml(h, examDate, arrangement, dayPapers, isLast = false, compact2Up = false) {
    const allSeats = arrangement?.seats || [];
    const hallSeats = allSeats.filter((s) => s.hallId === h.id);
    const levelsInHall = hallSeats.length
      ? Array.from(new Set(hallSeats.map((s) => s.level).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      : Array.from(new Set(dayPapers.map((p) => p.levelOrClass).filter(Boolean)));
    const levelCounts = new Map();
    hallSeats.forEach((s) => {
      const k = s.level || 'Unassigned';
      levelCounts.set(k, (levelCounts.get(k) || 0) + 1);
    });
    const countBreakdown = Array.from(levelCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([lv, cnt]) => `${esc(lv)}: <strong>${cnt}</strong>`).join(' &nbsp;&bull;&nbsp; ');

    const subjectsInHall = hallSeats.length
      ? Array.from(new Set(hallSeats.map((s) => s.subject).filter(Boolean)))
      : Array.from(new Set(dayPapers.map((p) => p.subject).filter(Boolean)));
    const termNames = Array.from(new Set(dayPapers.map((p) => p.term).filter(Boolean)));
    const examName = termNames.join(' / ') || 'Official Examination';
    const timeStr = dayPapers.length
      ? fmtTimeRange(dayPapers.map((p) => p.startTime).filter(Boolean).sort()[0], dayPapers.map((p) => p.endTime).filter(Boolean).sort().slice(-1)[0])
      : '—';

    const invEntry = this._resolveHallInvigilator(examDate, h, arrangement);
    const invName = invEntry?.name || '';

    const chk = (label, qty = false) => `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:${compact2Up ? '1.8px 0' : '3px 0'}; border-bottom:0.5px dashed #cbd5e1;">
        <div style="display:flex; align-items:center; gap:6px;">
          <span style="display:inline-block; width:${compact2Up ? '9.5px' : '11px'}; height:${compact2Up ? '9.5px' : '11px'}; border:1.2px solid #0b2239; border-radius:2px; flex-shrink:0;"></span>
          <span>${esc(label)}</span>
        </div>
        ${qty ? `<span style="font-size:${compact2Up ? '7.5px' : '8.2px'}; color:#475569; white-space:nowrap;">Qty: _______</span>` : ''}
      </div>`;

    return `
      <div style="position:relative; overflow:hidden; box-sizing:border-box; ${(!compact2Up && !isLast) ? 'page-break-after:always; break-after:page;' : ''} padding:${compact2Up ? '3px 4px 2px' : '8px 6px 6px'}; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
        ${renderPdfWatermarkImg(0.032, compact2Up ? 140 : 180)}
        <div style="position:relative; z-index:1;">
          ${renderPdfBrandHeader({
            compact: true,
            logoSize: compact2Up ? 32 : 38,
            badge: 'Envelope Sticker',
            refNo: `${h.hallCode}-${examDate}`,
            docTitle: 'Examination Hall Envelope Label'
          })}

          <!-- Prominent Hall + Date Banner (Light, print-friendly) -->
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; background:#eef5fa; border:1px solid #bfdbfe; border-left:4px solid #1A659F; border-radius:6px; padding:${compact2Up ? '4.5px 9px' : '7px 10px'}; margin-bottom:${compact2Up ? '5px' : '8px'}; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
            <div>
              <div style="font-size:${compact2Up ? '7px' : '7.6px'}; font-weight:800; color:#1A659F; letter-spacing:0.06em; text-transform:uppercase;">${esc(examName)}</div>
              <div style="font-size:${compact2Up ? '14px' : '17px'}; font-weight:900; color:#0b2239; line-height:1.15;">HALL ${esc(h.hallCode)} &mdash; ${esc(h.hallName)}</div>
            </div>
            <div style="text-align:right; flex-shrink:0; font-size:${compact2Up ? '8px' : '8.6px'}; line-height:1.3; border-left:1px solid #bfdbfe; padding-left:9px;">
              <div style="font-weight:800; color:#0b2239;">${esc(fmtDateFull(examDate))}</div>
              <div style="color:#334155;">${esc(timeStr)}</div>
            </div>
          </div>

          <!-- Hall Details Grid -->
          <table style="width:100%; border-collapse:collapse; font-size:${compact2Up ? '8.4px' : '9.3px'}; margin-bottom:${compact2Up ? '5px' : '8px'};">
            <tr>
              <td style="width:28%; background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'};">Total Students</td>
              <td style="border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'};">
                <strong style="font-size:${compact2Up ? '11.5px' : '13px'}; color:#1A659F;">${hallSeats.length || '____'}</strong>
                ${countBreakdown ? `<span style="font-size:${compact2Up ? '7.5px' : '8px'}; color:#475569; margin-left:6px;">(${countBreakdown})</span>` : ''}
              </td>
            </tr>
            <tr>
              <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'};">Level(s) in Hall</td>
              <td style="border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'}; font-weight:700;">${esc(levelsInHall.join(', ') || '—')}</td>
            </tr>
            <tr>
              <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'};">Subject(s) Today</td>
              <td style="border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'}; font-weight:800; color:#0b2239;">${esc(subjectsInHall.join(', ') || '—')}</td>
            </tr>
            <tr>
              <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'};">Invigilator Name</td>
              <td style="border:1px solid #cbd5e1; padding:${compact2Up ? '3px 6px' : '5px 7px'}; font-weight:800;">${invName ? esc(invName) : '________________________________'}</td>
            </tr>
          </table>

          <!-- Envelope Contents Checklist -->
          <div style="border:1px solid #cbd5e1; border-radius:6px; padding:${compact2Up ? '4px 8px' : '6px 9px'}; background:#f8fafc; font-size:${compact2Up ? '8px' : '8.9px'}; margin-bottom:${compact2Up ? '5px' : '8px'};">
            <div style="font-size:${compact2Up ? '7.2px' : '8px'}; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:${compact2Up ? '1.5px' : '3px'};">Envelope Contents Checklist (Tick &amp; Count)</div>
            ${chk('Question Papers (Level-wise Packets)', true)}
            ${chk('Answer Sheets / Written Booklets', true)}
            ${chk('Sitting-Order Sign Sheet (Signed)', false)}
            ${chk('Absentee / Malpractice / Extra Note', false)}
            ${chk('Unused / Extra Blank Sheets', true)}
          </div>

          <!-- Post-Exam Count Strip -->
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; margin-bottom:${compact2Up ? '6px' : '16px'}; text-align:center; font-size:8px;">
            <div style="border:1px solid #cbd5e1; border-radius:5px; padding:${compact2Up ? '3px 4px' : '5px 4px'}; background:#ffffff;">
              <div style="color:#64748b; font-weight:700; text-transform:uppercase; font-size:6.8px;">Present</div>
              <div style="font-weight:900; font-size:${compact2Up ? '9.5px' : '11px'}; margin-top:1px;">_____</div>
            </div>
            <div style="border:1px solid #cbd5e1; border-radius:5px; padding:${compact2Up ? '3px 4px' : '5px 4px'}; background:#ffffff;">
              <div style="color:#64748b; font-weight:700; text-transform:uppercase; font-size:6.8px;">Absent</div>
              <div style="font-weight:900; font-size:${compact2Up ? '9.5px' : '11px'}; margin-top:1px;">_____</div>
            </div>
            <div style="border:1px solid #cbd5e1; border-radius:5px; padding:${compact2Up ? '3px 4px' : '5px 4px'}; background:#ffffff;">
              <div style="color:#64748b; font-weight:700; text-transform:uppercase; font-size:6.8px;">Total Scripts</div>
              <div style="font-weight:900; font-size:${compact2Up ? '9.5px' : '11px'}; margin-top:1px;">_____</div>
            </div>
          </div>

          <!-- Signatures Row -->
          <table style="width:100%; border-collapse:collapse; border:none; font-size:${compact2Up ? '8px' : '8.8px'}; margin-top:${compact2Up ? '2px' : '8px'};">
            <tr>
              <td style="width:40%; border:none; background:transparent; padding:0; vertical-align:bottom;">
                <div style="height:${compact2Up ? '24px' : '38px'}; border-bottom:1.2px solid #0f172a; margin-bottom:2px;"></div>
                <div style="font-weight:800; color:#0b2239;">Invigilator's Signature</div>
                <div style="font-size:7.4px; color:#475569;">${invName ? esc(invName) : 'Name: _________________'}</div>
              </td>
              <td style="width:20%; border:none; background:transparent; padding:0; text-align:center; vertical-align:middle;">
                <div style="display:inline-flex; width:${compact2Up ? '42px' : '56px'}; height:${compact2Up ? '42px' : '56px'}; border:1.2px dashed #94a3b8; border-radius:50%; align-items:center; justify-content:center; color:#64748b; font-size:6px; font-weight:800; text-align:center; line-height:1.2;">SEAL</div>
              </td>
              <td style="width:40%; border:none; background:transparent; padding:0; vertical-align:bottom; text-align:right;">
                <div style="height:${compact2Up ? '26px' : '40px'}; border-bottom:1.2px solid #0b2239; margin-bottom:2px; display:flex; align-items:flex-end; justify-content:flex-end;"><img src="${esc(controllerSignUrl())}" alt="Signature" style="max-height:${compact2Up ? '25px' : '38px'}; max-width:108px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;" /></div>
                <div style="font-weight:800; color:#0b2239;">Controller of Examinations</div>
                <div style="font-size:7.5px; font-weight:800; color:#1A659F;">${EXAM_CONTROLLER_NAME}</div>
              </td>
            </tr>
          </table>
          ${renderPdfMiniFooter({ refNo: `${h.hallCode}-${examDate}`, note: 'Envelope Sticker • Paste Outside Exam Hall Packet', marginTop: compact2Up ? '4px' : '8px' })}
        </div>
      </div>
    `;
  }

  static printHallDoorStickers(onlyHallId = null) {
    const halls = onlyHallId ? this._halls.filter((h) => h.id === onlyHallId) : this._halls;
    if (!halls.length) {
      UIComponents.showToast('No exam halls found.', 'warning');
      return;
    }
    const pages = halls.map((h, idx) => {
      const benches = Math.max(1, Number(h.benchCount || 5));
      const spb = Math.max(1, Number(h.seatsPerBench || 2));
      const cap = Number(h.capacity || benches * spb);
      const lastBench = benchIndexToCode(benches);
      const seatRange = `A1 – ${lastBench}${spb}`;
      const isLast = idx === halls.length - 1;
      return `
        <div style="box-sizing:border-box; width:100%; height:131mm; max-height:131mm; overflow:hidden; display:flex; align-items:stretch; justify-content:center; ${isLast ? '' : 'page-break-after:always; break-after:page;'} page-break-inside:avoid; break-inside:avoid; padding:0; margin:0; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0b2239; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          <div style="box-sizing:border-box; width:100%; height:100%; display:flex; flex-direction:column; justify-content:space-between; align-items:center; text-align:center; padding:9mm 12mm 8mm; border-radius:6mm; background:linear-gradient(180deg, #eef5fa 0%, #f8fbfe 100%); border:3px solid #1A659F;">
            <div>
              <div style="font-size:10.5px; font-weight:800; color:#1A659F; letter-spacing:0.18em; text-transform:uppercase; margin-bottom:6px;">Examination Hall</div>
              <div style="display:inline-block; padding:6px 32px; border-radius:999px; background:#1A659F; color:#ffffff; font-size:22px; font-weight:900; letter-spacing:0.08em; text-transform:uppercase;">
                ${esc(h.hallCode || 'HALL')}
              </div>
            </div>
            <div style="margin:auto 0;">
              <div style="font-size:10.5px; font-weight:800; color:#475569; letter-spacing:0.16em; text-transform:uppercase; margin-bottom:4px;">Hall Name</div>
              <div style="font-size:44px; font-weight:900; color:#0b2239; line-height:1.08; word-break:break-word;">
                ${esc(String(h.hallName || h.hallCode || 'Exam Hall').toUpperCase())}
              </div>
              <div style="display:inline-block; margin-top:8px; padding:4px 18px; border-radius:999px; background:#0b2239; color:#ffffff; font-size:11px; font-weight:800; letter-spacing:0.12em; text-transform:uppercase;">
                TGCIS &bull; ${esc(h.roomLocation || 'Examination Hall')}
              </div>
            </div>
            <div style="width:100%; display:grid; grid-template-columns:1fr 1fr; gap:12px; border-top:1.5px dashed #93c5fd; padding-top:10px;">
              <div style="background:#ffffff; border:2px solid #1A659F; border-radius:10px; padding:8px 12px;">
                <div style="font-size:9.5px; font-weight:800; color:#1A659F; letter-spacing:0.1em; text-transform:uppercase;">Total Seating Capacity</div>
                <div style="font-size:30px; font-weight:900; color:#0b2239; line-height:1.1; margin-top:2px;">${cap}</div>
              </div>
              <div style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:10px; padding:8px 12px;">
                <div style="font-size:9.5px; font-weight:800; color:#64748b; letter-spacing:0.1em; text-transform:uppercase;">Seat Numbers</div>
                <div style="font-size:20px; font-weight:900; color:#1A659F; line-height:1.2; margin-top:6px;">${esc(seatRange)}</div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    exportPdf(`Exam Hall Door Stickers (A5)`, pages, {
      filename: `Exam_Hall_Door_Stickers_${onlyHallId ? (halls[0].hallCode || 'Hall') : 'All_Halls'}_A5`,
      category: 'EXM',
      pageSize: 'A5',
      orientation: 'landscape',
      showHeader: false,
      showFooter: false,
      showSerialStrip: false
    });
  }

  static printSeatNumberStickers(onlyHallId = null) {
    const halls = onlyHallId ? this._halls.filter((h) => h.id === onlyHallId) : this._halls;
    if (!halls.length) {
      UIComponents.showToast('No exam halls found.', 'warning');
      return;
    }
    const stickers = [];
    halls.forEach((h) => {
      const benches = Math.max(1, Number(h.benchCount || 5));
      const spb = Math.max(1, Number(h.seatsPerBench || 2));
      for (let b = 1; b <= benches; b++) {
        const bCode = benchIndexToCode(b);
        for (let p = 1; p <= spb; p++) {
          stickers.push({
            hallCode: h.hallCode || 'HALL',
            hallName: h.hallName || '',
            bench: `Bench ${bCode}`,
            seatNo: formatSeatLabel(b, p)
          });
        }
      }
    });

    const perPage = 12; // 3 cols x 4 rows on A4 Portrait
    const pages = [];
    for (let i = 0; i < stickers.length; i += perPage) {
      pages.push(stickers.slice(i, i + perPage));
    }
    const html = pages.map((chunk, pIdx) => {
      const isLast = pIdx === pages.length - 1;
      return `
        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:5mm; box-sizing:border-box; ${isLast ? '' : 'page-break-after:always; break-after:page;'} font-family:'Anek Malayalam',system-ui,sans-serif; padding:2mm 0;">
          ${chunk.map((st) => `
            <div style="border:1.8px dashed #64748b; border-radius:8px; padding:6mm 4mm; text-align:center; background:#ffffff; page-break-inside:avoid; break-inside:avoid; display:flex; flex-direction:column; justify-content:space-between; min-height:58mm; box-sizing:border-box;">
              <div style="display:flex; justify-content:center; align-items:center; gap:5px; flex-wrap:wrap;">
                <span style="display:inline-block; padding:2px 9px; border-radius:999px; background:#1A659F; color:#ffffff; font-size:9.5px; font-weight:800; letter-spacing:0.06em;">${esc(st.hallCode)}</span>
                <span style="display:inline-block; padding:2px 8px; border-radius:999px; background:#eef5fa; border:1px solid #bfdbfe; color:#0b2239; font-size:8.8px; font-weight:700;">${esc(st.bench)}</span>
              </div>
              <div style="font-size:48px; font-weight:900; color:#0b2239; line-height:1; letter-spacing:0.02em; margin:8px 0;">
                ${esc(st.seatNo)}
              </div>
              <div style="font-size:8px; font-weight:800; color:#64748b; letter-spacing:0.12em; text-transform:uppercase; border-top:1px dashed #cbd5e1; padding-top:4px;">
                TGCIS &bull; Exam Seat
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }).join('');

    exportPdf(`Exam Seat Number Stickers (A4)`, html, {
      filename: `Exam_Seat_Stickers_${onlyHallId ? (halls[0].hallCode || 'Hall') : 'All_Halls'}_A4`,
      category: 'EXM',
      pageSize: 'A4',
      showHeader: false,
      showFooter: false,
      showSerialStrip: false
    });
  }

  static printEnvelopeStickers(examDate, onlyHallId = null) {
    const arrangement = this._getDayArrangement(examDate);
    const dayPapers = this._timetable.filter((t) => t.examDate === examDate);
    const targetHalls = onlyHallId ? this._halls.filter((h) => h.id === onlyHallId) : this._halls;
    if (!targetHalls.length) {
      UIComponents.showToast('No exam halls found to print envelope sticker.', 'warning');
      return;
    }

    // Single hall -> standalone A5 sticker
    if (onlyHallId) {
      const singleHtml = this._buildEnvelopeStickerHtml(targetHalls[0], examDate, arrangement, dayPapers, true);
      exportPdf(`Envelope Sticker — ${fmtDateFull(examDate)}`, singleHtml, {
        filename: `Envelope_Sticker_${examDate}_${targetHalls[0].hallCode || 'Hall'}_A5`,
        category: 'EXM',
        pageSize: 'A5',
        showHeader: false,
        showFooter: false
      });
      return;
    }

    // All halls of the day -> pack 2 stickers per A4 Portrait sheet
    const pairs = [];
    for (let i = 0; i < targetHalls.length; i += 2) {
      pairs.push(targetHalls.slice(i, i + 2));
    }
    const pagesHtml = pairs.map((pair, pIdx) => {
      const isLastPage = pIdx === pairs.length - 1;
      const topHtml = this._buildEnvelopeStickerHtml(pair[0], examDate, arrangement, dayPapers, true, true);
      const botHtml = pair[1] ? this._buildEnvelopeStickerHtml(pair[1], examDate, arrangement, dayPapers, true, true) : '';
      return `
        <div style="display:flex; flex-direction:column; justify-content:flex-start; gap:0; box-sizing:border-box; ${isLastPage ? '' : 'page-break-after:always; break-after:page;'} font-family:'Anek Malayalam',system-ui,sans-serif;">
          <div style="box-sizing:border-box; border:1px solid #cbd5e1; border-radius:8px; padding:3mm 4mm; background:#ffffff; page-break-inside:avoid; break-inside:avoid;">
            ${topHtml}
          </div>
          <div style="position:relative; height:10mm; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
            <div style="width:100%; border-top:1.5px dashed #94a3b8;"></div>
            <span style="position:absolute; background:#ffffff; padding:0 10px; font-size:7px; font-weight:800; letter-spacing:0.12em; color:#64748b; text-transform:uppercase;">Cut Here</span>
          </div>
          ${botHtml ? `
            <div style="box-sizing:border-box; border:1px solid #cbd5e1; border-radius:8px; padding:3mm 4mm; background:#ffffff; page-break-inside:avoid; break-inside:avoid;">
              ${botHtml}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    exportPdf(`All Hall Envelopes (2/A4) — ${fmtDateFull(examDate)}`, pagesHtml, {
      filename: `Envelope_Stickers_${examDate}_All_Halls_2perA4`,
      category: 'EXM',
      pageSize: 'A4',
      showHeader: false,
      showFooter: false,
      showSerialStrip: false
    });
  }

  /* ------------------------------------------------------------------ */
  /* SINGLE-CLICK ALL DAY ESSENTIALS PACKET (A4)                        */
  /* Cover Summary + Notice Board + Door Sheets + Sign Sheets + Labels  */
  /* ------------------------------------------------------------------ */
  static printAllDayEssentials(examDate) {
    const arr = this._getDayArrangement(examDate);
    if (!arr || !(arr.seats || []).length) {
      UIComponents.showToast('Generate the hall arrangement for this day first.', 'warning');
      return;
    }
    const dayPapers = this._timetable.filter((t) => t.examDate === examDate);
    const termNames = Array.from(new Set(dayPapers.map((p) => p.term).filter(Boolean)));
    const examName = termNames.join(' / ') || 'Official Examination';
    const timeStr = dayPapers.length
      ? fmtTimeRange(dayPapers.map((p) => p.startTime).filter(Boolean).sort()[0], dayPapers.map((p) => p.endTime).filter(Boolean).sort().slice(-1)[0])
      : '—';
    const activeHalls = this._halls.filter((h) => (arr.seats || []).some((s) => s.hallId === h.id));
    if (!activeHalls.length) {
      UIComponents.showToast('No seated halls found for this day.', 'warning');
      return;
    }

    const parts = [];

    // 1. Cover Summary Page
    const summaryRows = activeHalls.map((h) => {
      const hSeats = (arr.seats || []).filter((s) => s.hallId === h.id);
      const lvs = Array.from(new Set(hSeats.map((s) => s.level).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', ');
      const subjs = Array.from(new Set(hSeats.map((s) => s.subject).filter(Boolean))).join(', ');
      const inv = this._resolveHallInvigilator(examDate, h, arr)?.name || 'Unassigned';
      return `
        <tr>
          <td style="border:1px solid #cbd5e1; padding:7px 8px; font-weight:800; color:#1A659F;">${esc(h.hallCode)} — ${esc(h.hallName)}</td>
          <td style="border:1px solid #cbd5e1; padding:7px 8px; text-align:center; font-weight:800;">${hSeats.length}</td>
          <td style="border:1px solid #cbd5e1; padding:7px 8px;">${esc(lvs || '—')}</td>
          <td style="border:1px solid #cbd5e1; padding:7px 8px;">${esc(subjs || '—')}</td>
          <td style="border:1px solid #cbd5e1; padding:7px 8px; font-weight:700;">${esc(inv)}</td>
        </tr>`;
    }).join('');
    parts.push(`
      <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:12px;">
        ${renderPdfWatermarkImg(0.035, 300)}
        ${renderPdfBrandHeader({
          badge: 'Day Packet',
          refNo: examDate,
          date: formatDateDDMMYYYY(examDate),
          docTitle: 'All Examination Day Essentials — Complete Hall Packet',
          docSubtitle: `${examName} • ${fmtDateFull(examDate)} • ${timeStr}`
        })}
        <div style="background:#eef5fa; border:1px solid #bfdbfe; border-left:4px solid #1A659F; border-radius:8px; padding:10px 14px; margin-bottom:14px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px; font-size:11px;">
          <div><strong>Date:</strong> ${esc(fmtDateFull(examDate))}</div>
          <div><strong>Time:</strong> ${esc(timeStr)}</div>
          <div><strong>Active Halls:</strong> ${activeHalls.length}</div>
          <div><strong>Total Students:</strong> ${arr.seats.length}</div>
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:16px;">
          <thead>
            <tr style="background:#eef5fa; color:#0b2239;">
              <th style="border:1px solid #64748b; padding:7px 8px; text-align:left;">Hall</th>
              <th style="border:1px solid #64748b; padding:7px 8px; width:74px;">Students</th>
              <th style="border:1px solid #64748b; padding:7px 8px; text-align:left;">Levels</th>
              <th style="border:1px solid #64748b; padding:7px 8px; text-align:left;">Subjects</th>
              <th style="border:1px solid #64748b; padding:7px 8px; text-align:left;">Invigilator</th>
            </tr>
          </thead>
          <tbody>${summaryRows}</tbody>
        </table>
        <div style="border:1px solid #cbd5e1; border-radius:8px; padding:11px 14px; background:#f8fafc; font-size:10.5px; line-height:1.7;">
          <strong>Packet Contents (included in this single PDF):</strong><br>
          1. <strong>Main Notice Board</strong> — ${activeHalls.length} page(s) (Reg IDs only, no seat map)<br>
          2. <strong>Door Seating Sheets</strong> — ${activeHalls.length} page(s) (Reg ID + Seat No., stick outside each hall door)<br>
          3. <strong>Attendance &amp; Signature Sheets</strong> — ${activeHalls.length} page(s) (sitting order with signature boxes)<br>
          4. <strong>Envelope Stickers (Borderless)</strong> — ${activeHalls.length} page(s) (paste outside each hall's packet)
        </div>
        <div style="margin-top:28px; text-align:right; font-size:11px;">
          <div style="display:inline-block; min-width:220px; text-align:center;">
            ${renderControllerSignImg(42, 'center')}
            <div style="border-top:1.5px solid #0b2239; padding-top:4px;">
              <strong>Controller of Examinations</strong><br>
              <span style="color:#1A659F; font-weight:800;">${EXAM_CONTROLLER_NAME}</span>
            </div>
          </div>
        </div>
        ${renderPdfMiniFooter({ refNo: examDate, note: 'Complete Exam Day Packet Cover Sheet' })}
      </div>`);

    // 2. Notice Board Pages (Reg IDs Only)
    activeHalls.forEach((h) => {
      const hSeats = (arr.seats || []).filter((s) => s.hallId === h.id)
        .sort((a, b) => String(a.admissionNo || '').localeCompare(String(b.admissionNo || ''), undefined, { numeric: true }));
      parts.push(`
        <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:18px; background:#ffffff;">
          ${renderPdfWatermarkImg(0.04, 290)}
          ${renderPdfBrandHeader({ badge: 'Notice Board', refNo: h.hallCode, date: formatDateDDMMYYYY(examDate), docTitle: `Main Notice Board — ${h.hallName} (${h.hallCode})`, docSubtitle: `${examName} • ${fmtDateFull(examDate)} • Total Students: ${hSeats.length}` })}
          <div style="text-align:center; background:#eef5fa; border:1px solid #93c5fd; border-radius:10px; padding:10px 16px; margin-bottom:14px;">
            <div style="font-size:24px; color:#1A659F; font-weight:900;">${esc(h.hallName)} (${esc(h.hallCode)})</div>
            <div style="font-size:12.5px; font-weight:700; color:#0b2239;">${esc(fmtDateFull(examDate))} &bull; Total Students: <span style="color:#1A659F;">${hSeats.length}</span></div>
          </div>
          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:10px;">
            ${hSeats.map((s) => `<div style="border:1.6px solid #0f172a; border-radius:8px; padding:12px 6px; text-align:center; font-size:16.5px; font-weight:900;">${esc(s.admissionNo || s.studentName)}</div>`).join('')}
          </div>
          ${renderPdfMiniFooter({ refNo: `${h.hallCode}-${examDate}`, note: 'Main Notice Board — Reg IDs Only', marginTop: '18px' })}
        </div>`);
    });

    // 3. Door Sheets (Reg ID + Seat No.)
    activeHalls.forEach((h) => {
      const seats = (arr.seats || []).filter((s) => s.hallId === h.id).sort((a, b) => (a.benchNo - b.benchNo) || (a.seatPos - b.seatPos));
      const invName = this._resolveHallInvigilator(examDate, h, arr)?.name || 'Unassigned';
      parts.push(`
        <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:16px; background:#ffffff;">
          ${renderPdfWatermarkImg(0.04, 280)}
          ${renderPdfBrandHeader({ badge: 'Door Display', refNo: h.hallCode, date: formatDateDDMMYYYY(examDate), docTitle: 'Hall Door Seating Arrangement — Outside Display', docSubtitle: `${examName} • ${h.hallName} (${h.hallCode}) • ${fmtDateFull(examDate)}` })}
          <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:8px; padding:10px 14px; margin-bottom:14px; font-size:12.5px;">
            <div><strong>Hall:</strong> <span style="color:#1A659F; font-weight:800;">${esc(h.hallName)} (${esc(h.hallCode)})</span></div>
            <div><strong>Total:</strong> ${seats.length}</div>
            <div><strong>Invigilator:</strong> ${esc(invName)}</div>
          </div>
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px;">
            ${seats.map((s) => `<div style="border:1.5px solid #0f172a; border-radius:7px; padding:9px 11px; display:flex; justify-content:space-between; align-items:center; font-size:13.5px;"><strong>${esc(s.admissionNo || s.studentName)}</strong><span style="background:#1A659F; color:#fff; font-weight:800; padding:2px 9px; border-radius:5px;">${esc(s.seatNo)}</span></div>`).join('')}
          </div>
          ${renderPdfMiniFooter({ refNo: `${h.hallCode}-${examDate}`, note: 'Exam Hall Door Chart', marginTop: '16px' })}
        </div>`);
    });

    // 4. Sign Sheets (Sitting Order)
    activeHalls.forEach((h) => {
      const seats = (arr.seats || []).filter((s) => s.hallId === h.id).sort((a, b) => (a.benchNo - b.benchNo) || (a.seatPos - b.seatPos));
      const invName = this._resolveHallInvigilator(examDate, h, arr)?.name || '_______________________';
      parts.push(`
        <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:12px; background:#ffffff;">
          ${renderPdfWatermarkImg(0.036, 280)}
          ${renderPdfBrandHeader({ compact: true, badge: 'Sign Sheet', refNo: h.hallCode, date: formatDateDDMMYYYY(examDate), docTitle: 'Examination Attendance & Signature Sheet', docSubtitle: `${examName} • ${h.hallName} (${h.hallCode}) • ${fmtDateFull(examDate)} • Total Seated: ${seats.length}` })}
          <table style="width:100%; border-collapse:collapse; font-size:11px;">
            <thead>
              <tr style="background:#eef5fa;">
                <th style="border:1px solid #334155; padding:6px 5px; width:52px;">Seat</th>
                <th style="border:1px solid #334155; padding:6px 7px; width:100px;">Reg ID</th>
                <th style="border:1px solid #334155; padding:6px 7px; text-align:left;">Student Name</th>
                <th style="border:1px solid #334155; padding:6px 5px; width:68px;">Level</th>
                <th style="border:1px solid #334155; padding:6px 5px;">Subject</th>
                <th style="border:1px solid #334155; padding:6px 7px; width:130px;">Signature</th>
              </tr>
            </thead>
            <tbody>
              ${seats.map((s) => `
                <tr>
                  <td style="border:1px solid #475569; padding:8px 5px; text-align:center; font-weight:800;">${esc(s.seatNo)}</td>
                  <td style="border:1px solid #475569; padding:8px 7px; font-weight:700;">${esc(s.admissionNo)}</td>
                  <td style="border:1px solid #475569; padding:8px 7px; font-weight:600;">${esc(s.studentName)}</td>
                  <td style="border:1px solid #475569; padding:8px 5px; text-align:center;">${esc(s.level)}</td>
                  <td style="border:1px solid #475569; padding:8px 5px;">${esc(s.subject)}</td>
                  <td style="border:1px solid #475569; padding:8px 7px;">&nbsp;</td>
                </tr>`).join('')}
            </tbody>
          </table>
          <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:40px; font-size:11.5px;">
            <div style="text-align:center; min-width:190px;"><div style="border-top:1.5px solid #0f172a; padding-top:4px;"><strong>Invigilator Signature</strong></div><div style="font-size:10.5px; color:#334155;">Name: <strong>${esc(invName)}</strong></div></div>
            <div style="text-align:center; min-width:210px;">${renderControllerSignImg(40, 'center')}<div style="border-top:1.5px solid #0f172a; padding-top:4px;"><strong>Controller of Examinations</strong></div><div style="font-size:11px; color:#1A659F; font-weight:800;">${EXAM_CONTROLLER_NAME}</div></div>
          </div>
          ${renderPdfMiniFooter({ refNo: `${h.hallCode}-${examDate}`, note: 'Official Hall Attendance Sheet', marginTop: '16px' })}
        </div>`);
    });

    // 5. Borderless Envelope Stickers (1 per hall)
    activeHalls.forEach((h, idx) => {
      parts.push(this._buildEnvelopeStickerHtml(h, examDate, arr, dayPapers, idx === activeHalls.length - 1));
    });

    exportPdf(`All Day Essentials — ${fmtDateFull(examDate)}`, parts.join(''), {
      filename: `All_Day_Essentials_${examDate}`,
      category: 'EXM',
      pageSize: 'A4',
      showHeader: false,
      showFooter: false
    });
  }

  /* ------------------------------------------------------------------ */
  /* PRINTABLE A4 4: HALL TICKETS (NO Hall / NO Seat — Timetable Only!) */
  /* ------------------------------------------------------------------ */
  static printHallTickets(students) {
    const activeTerm = this._getActiveFeeTerm();
    const issueDate = formatDateDDMMYYYY(new Date());
    const yearStr = String(new Date().getFullYear());
    const shortHash = (str) => {
      let h = 2166136261;
      const input = String(str || '');
      for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(36).toUpperCase().slice(0, 5).padStart(5, '0');
    };

    const renderOneTicket = (s, idx, total) => {
      const papers = this._timetable
        .filter((t) => matchStudentToTarget(s, t.levelOrClass))
        .sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
      const termNames = Array.from(new Set(papers.map((p) => String(p.term || '').trim()).filter(Boolean)));
      const examName = termNames.length ? termNames.join(' / ') : (activeTerm || 'Semester / Final Examination');
      const streamNames = Array.from(new Set(papers.map((p) => String(p.examStream || '').trim()).filter(Boolean)));
      const streamLabel = streamNames.length ? streamNames.join(' & ') : 'Official Examination';
      const pay = this._isExamFeePaid(s.id, activeTerm);
      const regId = String(s.admissionNo || '—');
      const studentName = String(s.fullName || '').toUpperCase();
      const dobDisplay = s.dob ? formatDateDDMMYYYY(s.dob) : '—';
      const bloodVal = s.bloodGroup || s.blood_group || '—';
      const phoneVal = s.guardianPhone || s.guardian_phone || s.phone || '—';
      const guardianVal = String(s.fatherName || s.father_name || s.guardianName || s.parentName || '—').toUpperCase();
      const isChoumini = String(s.schoolId || s.school_id || '').toLowerCase().includes('choumini');
      const campusLabel = isChoumini ? 'TGCIS CHOUMINI' : 'TGCIS-MAJHIKHANDA';
      const feeBadge = pay
        ? `<span style="display:inline-block; padding:2px 9px; border-radius:999px; background:#dcfce7; border:1px solid #86efac; color:#166534; font-weight:800; font-size:9.2px;">PAID &bull; ${esc(pay.receiptNo || 'VERIFIED')}</span>`
        : `<span style="display:inline-block; padding:2px 9px; border-radius:999px; background:#fef3c7; border:1px solid #fcd34d; color:#92400e; font-weight:800; font-size:9.2px;">ADMIN VERIFIED</span>`;
      const verifyCode = `HT-${yearStr}-${regId.replace(/[^A-Z0-9]/gi, '').slice(-6) || 'TGCIS'}-${shortHash(`${regId}|${examName}|${yearStr}`)}`;
      const qrPayload = `TGCIS|${regId}|${verifyCode}|${pay ? 'PAID' : 'ADM'}`;

      const tdLbl = 'background:#f8fafc; color:#475569; font-weight:700; font-size:9.5px; border:1px solid #cbd5e1; padding:6px 8px; white-space:nowrap;';
      const tdVal = 'background:#ffffff; color:#0f172a; font-weight:600; font-size:10.5px; border:1px solid #cbd5e1; padding:6px 9px;';

      return `
        <div style="position:relative; overflow:hidden; box-sizing:border-box; ${idx < total - 1 ? 'page-break-after:always; break-after:page;' : ''} min-height:258mm; display:flex; flex-direction:column; justify-content:space-between; border:1.5px solid #cbd5e1; border-radius:10px; padding:14px 16px 11px; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          ${renderPdfWatermarkImg(0.032, 310)}

          <div style="position:relative; z-index:1;">
            <!-- Institutional Brand Header -->
            ${renderPdfBrandHeader({
              logoSize: 56,
              badge: 'Hall Ticket',
              refNo: verifyCode,
              docTitle: 'Official Examination Hall Ticket / Admit Card',
              docSubtitle: `${examName} • Campus: ${campusLabel}`
            })}

            <!-- Light Exam Name & Verification Banner -->
            <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; background:#eef5fa; color:#0b2239; border:1px solid #bfdbfe; border-left:5px solid #1A659F; border-radius:8px; padding:10px 14px; margin-bottom:14px; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
              <div style="min-width:0;">
                <div style="font-size:8.5px; font-weight:800; color:#1A659F; letter-spacing:0.08em; text-transform:uppercase;">Examination Name / Season</div>
                <div style="font-size:16px; font-weight:900; color:#0b2239; letter-spacing:0.02em; text-transform:uppercase; line-height:1.2; margin-top:1px;">${esc(examName)}</div>
                <div style="font-size:9.8px; color:#334155; font-weight:600; margin-top:2px;">${esc(streamLabel)} &bull; Academic Session ${esc(yearStr)} &bull; ${papers.length} Paper${papers.length === 1 ? '' : 's'} Scheduled</div>
              </div>
              <div style="text-align:right; flex-shrink:0; border-left:1px solid #bfdbfe; padding-left:14px; font-size:9.2px; color:#334155; line-height:1.5;">
                <div>Verify Code</div>
                <div style="font-size:11px; font-weight:900; color:#1A659F; letter-spacing:0.03em;">${esc(verifyCode)}</div>
                <div>Issued: <strong style="color:#0b2239;">${esc(issueDate)}</strong></div>
              </div>
            </div>

            <!-- Section 1: Candidate Details + Passport Photo + Verification QR -->
            <div style="font-size:9.8px; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.06em; margin-bottom:5px;">1. Candidate Information</div>
            <div style="display:flex; gap:12px; align-items:stretch; margin-bottom:16px;">
              <!-- Passport Photo -->
              <div style="width:98px; flex-shrink:0; border:1.5px solid #94a3b8; border-radius:8px; overflow:hidden; display:flex; align-items:center; justify-content:center; background:#f8fafc; font-size:8.8px; font-weight:700; color:#64748b; text-align:center; line-height:1.35;">
                ${s.photo ? `<img src="${esc(s.photo)}" style="width:100%; height:100%; min-height:122px; object-fit:cover; display:block;">` : '<div style="padding:10px 6px;">AFFIX<br>PASSPORT<br>PHOTO</div>'}
              </div>

              <!-- Structured Candidate Table -->
              <table style="flex:1; border-collapse:collapse; border:1px solid #cbd5e1; border-radius:6px; overflow:hidden;">
                <tr>
                  <td style="${tdLbl} width:21%;">Candidate Name</td>
                  <td style="${tdVal} width:34%; font-weight:900; color:#0b2239; font-size:11.5px;">${esc(studentName)}</td>
                  <td style="${tdLbl} width:18%;">Registration ID</td>
                  <td style="${tdVal} width:27%; font-weight:900; color:#1A659F; font-size:12px;">${esc(regId)}</td>
                </tr>
                <tr>
                  <td style="${tdLbl}">Level / Class</td>
                  <td style="${tdVal} font-weight:800;">${esc(s.level || s.grade || '—')}</td>
                  <td style="${tdLbl}">Date of Birth</td>
                  <td style="${tdVal}">${esc(dobDisplay)}</td>
                </tr>
                <tr>
                  <td style="${tdLbl}">Father / Guardian</td>
                  <td style="${tdVal}">${esc(guardianVal)}</td>
                  <td style="${tdLbl}">Blood Group</td>
                  <td style="${tdVal}">${esc(bloodVal)}</td>
                </tr>
                <tr>
                  <td style="${tdLbl}">Contact No.</td>
                  <td style="${tdVal}">${esc(phoneVal)}</td>
                  <td style="${tdLbl}">Exam Fee Status</td>
                  <td style="${tdVal}">${feeBadge}</td>
                </tr>
              </table>

              <!-- Crisp Easy-to-Scan QR Verification Card -->
              <div style="width:112px; flex-shrink:0; border:1px solid #bfdbfe; border-radius:8px; background:#ffffff; padding:7px 6px 6px; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center;">
                <div class="tgcis-qr-box" data-qr="${esc(qrPayload)}" data-size="220" style="width:92px; height:92px; padding:3px; background:#ffffff; display:flex; align-items:center; justify-content:center;"></div>
                <div style="font-size:7.6px; font-weight:800; color:#1A659F; letter-spacing:0.06em; margin-top:4px; text-transform:uppercase;">Scan to Verify</div>
                <div style="font-size:7px; color:#64748b; margin-top:1px;">Official QR Pass</div>
              </div>
            </div>

            <!-- Section 2: Personal Examination Timetable (STRICTLY NO Hall / NO Seat!) -->
            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:5px;">
              <div style="font-size:9.8px; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.06em;">2. Examination Time Table</div>
              <div style="font-size:8.4px; color:#475569;">Hall &amp; seat numbers are displayed daily on the <strong>Main Notice Board</strong></div>
            </div>
            <table style="width:100%; border-collapse:collapse; font-size:10.2px; margin-bottom:16px;">
              <thead>
                <tr style="background:#eef5fa; color:#0b2239; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
                  <th style="border:1px solid #94a3b8; padding:7px 7px; text-align:center; width:6%;">#</th>
                  <th style="border:1px solid #94a3b8; padding:7px 8px; text-align:left; width:24%;">Date &amp; Day</th>
                  <th style="border:1px solid #94a3b8; padding:7px 8px; text-align:left; width:20%;">Time</th>
                  <th style="border:1px solid #94a3b8; padding:7px 8px; text-align:left; width:17%;">Stream</th>
                  <th style="border:1px solid #94a3b8; padding:7px 8px; text-align:left;">Subject</th>
                  <th style="border:1px solid #94a3b8; padding:7px 6px; text-align:center; width:13%;">Invigilator Sign</th>
                </tr>
              </thead>
              <tbody>
                ${papers.length ? papers.map((p, i) => `
                  <tr style="background:${i % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                    <td style="border:1px solid #cbd5e1; padding:8px 6px; text-align:center; font-weight:700; color:#475569;">${i + 1}</td>
                    <td style="border:1px solid #cbd5e1; padding:8px 8px; font-weight:600;">${esc(fmtDateFull(p.examDate))}</td>
                    <td style="border:1px solid #cbd5e1; padding:8px 8px; white-space:nowrap;">${esc(fmtTimeRange(p.startTime, p.endTime))}</td>
                    <td style="border:1px solid #cbd5e1; padding:8px 8px; color:#334155;">${esc(p.examStream || 'School Exam')}</td>
                    <td style="border:1px solid #cbd5e1; padding:8px 8px; font-weight:800; color:#0b2239;">${esc(p.subject)}</td>
                    <td style="border:1px solid #cbd5e1; padding:8px 6px; text-align:center; color:#94a3b8;">&nbsp;</td>
                  </tr>
                `).join('') : '<tr><td colspan="6" style="border:1px solid #cbd5e1; padding:18px; text-align:center; color:#64748b; font-size:10.5px;">No examination papers have been scheduled yet for this level.</td></tr>'}
              </tbody>
            </table>

            <!-- Section 3: Important Instructions to Candidates -->
            <div style="font-size:9.8px; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.06em; margin-bottom:5px;">3. Important Instructions to Candidates</div>
            <div style="border:1px solid #bfdbfe; border-left:4px solid #1A659F; border-radius:8px; background:#f8fbff; padding:11px 14px; font-size:9.6px; line-height:1.58; color:#1e293b; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px 20px;">
                <div><strong>1. Mandatory Document:</strong> Bring this printed Hall Ticket and your official Student ID Card to every examination session.</div>
                <div><strong>5. Prohibited Items:</strong> Mobile phones, smartwatches, earphones, calculators (unless allowed), and written notes are strictly banned.</div>
                <div><strong>2. Notice Board Check:</strong> Check the <strong>Main Notice Board</strong> before each exam day for your hall and seating arrangement.</div>
                <div><strong>6. Discipline &amp; Malpractice:</strong> Maintain complete silence. Any malpractice or copying will lead to cancellation of the examination.</div>
                <div><strong>3. Reporting Time:</strong> Be present at the examination area at least <strong>15 minutes</strong> before the scheduled start time.</div>
                <div><strong>7. Answer Sheet Care:</strong> Write your <strong>Registration ID (${esc(regId)})</strong> clearly on every sheet. Do not leave the hall before permitted time.</div>
                <div><strong>4. Invigilator Verification:</strong> Get each paper signed by the hall invigilator in the timetable column above during attendance check.</div>
                <div><strong>8. Protect QR Code:</strong> Do not fold, scribble on, or damage the QR verification box. Damaged or altered Hall Tickets may be rejected.</div>
              </div>
            </div>
          </div>

          <!-- Bottom Signatures, Official Seal & Footer -->
          <div style="position:relative; z-index:1; margin-top:26px;">
            <div style="font-size:9px; color:#64748b; border-top:1px dashed #cbd5e1; padding-top:8px; margin-bottom:14px;">
              <strong>Note:</strong> Possession of this Hall Ticket alone does not guarantee eligibility if institutional rules are violated or required verification is incomplete.
            </div>

            <table style="width:100%; border-collapse:collapse; font-size:9.6px;">
              <tr>
                <td style="width:27%; vertical-align:bottom; text-align:center; padding-right:10px;">
                  <div style="height:48px; border-bottom:1.2px solid #475569; margin-bottom:5px;"></div>
                  <div style="font-weight:800; color:#0b2239;">Candidate's Signature</div>
                  <div style="font-size:8.4px; color:#64748b;">${esc(studentName)}</div>
                </td>
                <td style="width:27%; vertical-align:bottom; text-align:center; padding:0 10px;">
                  <div style="height:48px; border-bottom:1.2px solid #475569; margin-bottom:5px; display:flex; align-items:flex-end; justify-content:center;">${renderPrincipalSignImg(44, 'center')}</div>
                  <div style="font-weight:800; color:#0b2239;">Principal / Coordinator</div>
                  <div style="font-size:8.4px; color:#64748b;">${esc(campusLabel)}</div>
                </td>
                <td style="width:18%; text-align:center; vertical-align:middle;">
                  <div style="display:inline-flex; width:76px; height:76px; border:1.5px dashed #94a3b8; border-radius:50%; align-items:center; justify-content:center; color:#64748b; font-size:7.4px; font-weight:800; text-align:center; line-height:1.3;">OFFICIAL<br>EXAM<br>SEAL</div>
                </td>
                <td style="width:28%; vertical-align:bottom; text-align:center; padding-left:10px;">
                  <div style="height:48px; border-bottom:1.2px solid #0b2239; margin-bottom:5px; display:flex; align-items:flex-end; justify-content:center;">
                    <img src="${esc(new URL('./assets/exam-controller-sign.png', window.location.href).href)}" alt="Signature" style="max-height:46px; max-width:120px; width:auto; height:auto; object-fit:contain; display:block; margin-bottom:1px;" />
                  </div>
                  <div style="font-weight:800; color:#0b2239;">Controller of Examinations</div>
                  <div style="font-size:9px; font-weight:800; color:#1A659F;">${EXAM_CONTROLLER_NAME}</div>
                </td>
              </tr>
            </table>

            ${renderPdfMiniFooter({ refNo: verifyCode, note: `Official A4 Admit Card • Student ${idx + 1} of ${total} • Scan QR to Verify`, marginTop: '12px' })}
          </div>
        </div>
      `;
    };

    // 1 well-organized, full-page A4 Hall Ticket per student!
    const pagedHtml = students.map((s, idx) => renderOneTicket(s, idx, students.length)).join('');
    exportPdf('Examination Hall Tickets', pagedHtml, {
      filename: `HallTickets-${students.length === 1 ? (students[0].admissionNo || students[0].fullName) : 'Bulk-' + students.length}`,
      category: 'EXM',
      loadQr: true,
      showHeader: false,
      showFooter: false
    });
  }

  /* ------------------------------------------------------------------ */
  /* MODALS: Hall (A-Z / A1, A2), Multi-Level Exam Day, Single Slot     */
  /* ------------------------------------------------------------------ */
  static openHallModal(hall) {
    const isEdit = Boolean(hall?.id);
    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group">
          <label class="form-label">Hall Code *</label>
          <input class="form-input font-mono" id="eh-code" value="${esc(hall?.hallCode || `H${this._halls.length + 1}`)}" placeholder="e.g. H1">
        </div>
        <div class="form-group">
          <label class="form-label">Hall Name *</label>
          <input class="form-input" id="eh-name" value="${esc(hall?.hallName || '')}" placeholder="e.g. Main Exam Hall A">
        </div>
        <div class="form-group">
          <label class="form-label">Number of Benches (A–Z) *</label>
          <input type="number" class="form-input" id="eh-benches" min="1" max="52" value="${Number(hall?.benchCount || 8)}">
        </div>
        <div class="form-group">
          <label class="form-label">Persons per Bench (A1, A2…) *</label>
          <input type="number" class="form-input" id="eh-spb" min="1" max="6" value="${Number(hall?.seatsPerBench || 2)}">
        </div>
        <div style="grid-column:1/-1; background:#eef5fa; border:1px solid #bfdbfe; border-radius:10px; padding:8px 12px; font-size:0.8rem; color:#0f3d61;" id="eh-preview-line">
          Bench codes auto-label <strong>A–${benchIndexToCode(hall?.benchCount || 8)}</strong> with seats <strong>A1${(hall?.seatsPerBench || 2) > 1 ? `..A${hall?.seatsPerBench || 2}` : ''}</strong>. Permanent layout across all exam days.
        </div>
        <div class="form-group">
          <label class="form-label">Default Invigilator</label>
          <select class="form-select" id="eh-invig">
            <option value="">Unassigned</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}" ${hall?.invigilatorId === st.id ? 'selected' : ''}>${esc(st.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Room / Floor Location</label>
          <input class="form-input" id="eh-loc" value="${esc(hall?.roomLocation || '')}" placeholder="e.g. First Floor Block A">
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: isEdit ? `Edit Exam Hall — ${hall.hallName}` : 'Add Exam Hall',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-eh-save">${isEdit ? 'Save Changes' : 'Create Hall'}</button>
      `,
      maxWidth: '600px'
    });
    const updatePrev = () => {
      const b = Math.max(1, Number(document.getElementById('eh-benches')?.value || 1));
      const p = Math.max(1, Number(document.getElementById('eh-spb')?.value || 1));
      const el = document.getElementById('eh-preview-line');
      if (el) el.innerHTML = `Benches: <strong>A–${benchIndexToCode(b)}</strong> (${b}) × <strong>${p}</strong> per bench = <strong>${b * p} seats</strong> (<code>A1${p > 1 ? `–A${p}` : ''}</code> … <code>${benchIndexToCode(b)}${p}</code>).`;
    };
    document.getElementById('eh-benches')?.addEventListener('input', updatePrev);
    document.getElementById('eh-spb')?.addEventListener('input', updatePrev);

    document.getElementById('btn-eh-save')?.addEventListener('click', async () => {
      const hallCode = document.getElementById('eh-code')?.value.trim();
      const hallName = document.getElementById('eh-name')?.value.trim();
      if (!hallCode || !hallName) { UIComponents.showToast('Hall code and name are required.', 'warning'); return; }
      const benchCount = Math.max(1, Number(document.getElementById('eh-benches')?.value || 8));
      const seatsPerBench = Math.max(1, Number(document.getElementById('eh-spb')?.value || 2));
      const invId = document.getElementById('eh-invig')?.value || null;
      const invObj = this._staff.find((x) => x.id === invId);
      const payload = {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        hallCode,
        hallName,
        benchCount,
        seatsPerBench,
        benchesPerRow: 2,
        capacity: benchCount * seatsPerBench,
        seatingRule: 'mix_levels',
        roomLocation: document.getElementById('eh-loc')?.value.trim() || null,
        invigilatorId: invId,
        invigilatorName: invObj?.name || null
      };
      if (isEdit) await dbService.update('exam_halls', hall.id, payload);
      else await dbService.insert('exam_halls', payload);
      UIComponents.closeModal();
      UIComponents.showToast(`Saved hall "${hallName}" (${benchCount} benches A–${benchIndexToCode(benchCount)}).`, 'success');
      await this.render(this._container);
    });
  }

  static openEditExamDayModal(examDate) {
    const papers = this._timetable.filter((t) => t.examDate === examDate);
    if (!papers.length) return;
    const first = papers[0];
    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">New Exam Date *</label>
          <input type="date" class="form-input" id="edy-date" value="${esc(examDate)}">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Exam Stream</label>
          <select class="form-select" id="edy-stream">
            ${['Hostel / Madrassa Exam', 'School Exam'].map((s) => `<option value="${esc(s)}" ${(first.examStream || 'Hostel / Madrassa Exam') === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1; margin:0;">
          <label class="form-label" style="font-weight:700;">Exam Term / Title</label>
          <input type="text" class="form-input" id="edy-term" value="${esc(first.term || '')}">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Start Time</label>
          <input type="time" class="form-input" id="edy-start" value="${esc(first.startTime || '07:00')}">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">End Time</label>
          <input type="time" class="form-input" id="edy-end" value="${esc(first.endTime || '09:00')}">
        </div>
      </div>
      <p style="font-size:0.78rem; color:var(--text-muted); margin:10px 0 0;">Applies to all <strong>${papers.length}</strong> subject(s) scheduled on ${esc(fmtDateFull(examDate))}.</p>
    `;
    UIComponents.openModal({
      title: `Edit Exam Day — ${formatDateDDMMYYYY(examDate)}`,
      bodyHtml,
      maxWidth: '520px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-edy-save">Save Day Changes</button>
      `
    });
    document.getElementById('btn-edy-save')?.addEventListener('click', async () => {
      const newDate = document.getElementById('edy-date')?.value || examDate;
      const newStream = document.getElementById('edy-stream')?.value || first.examStream;
      const newTerm = document.getElementById('edy-term')?.value.trim() || first.term;
      const newStart = document.getElementById('edy-start')?.value || first.startTime;
      const newEnd = document.getElementById('edy-end')?.value || first.endTime;
      for (const p of papers) {
        await dbService.update('exam_timetable', p.id, {
          examDate: newDate, examStream: newStream, term: newTerm, startTime: newStart, endTime: newEnd
        });
      }
      this._selectedDate = newDate;
      UIComponents.closeModal();
      UIComponents.showToast(`Updated ${papers.length} paper(s) to ${formatDateDDMMYYYY(newDate)}.`, 'success');
      await this.render(this._container);
    });
  }

  static openAddExamDayModal() {
    const levels = TMS_CONFIG.academic.levels || [];
    const classes = TMS_CONFIG.academic.classes || [];
    const allTargets = [
      ...levels.map((l) => ({ name: l, group: 'Hostel Levels' })),
      ...classes.map((c) => ({ name: c, group: 'School Classes' }))
    ];

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label">Exam Date *</label>
            <input type="date" class="form-input" id="ed-date" value="${new Date().toISOString().slice(0, 10)}">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Exam Stream *</label>
            <select class="form-select" id="ed-stream">
              <option value="Hostel / Madrassa Exam">Hostel / Madrassa Exam</option>
              <option value="School Exam">School Exam</option>
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Term</label>
            <select class="form-select" id="ed-term">
              ${['Term 1 Exam', 'Term 2 Exam', 'Mid-Term Exam', 'Annual Examination', 'Madrassa Half-Yearly', 'Madrassa Annual Exam'].map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label">Start Time</label>
            <input type="time" class="form-input" id="ed-start" value="09:30">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">End Time</label>
            <input type="time" class="form-input" id="ed-end" value="11:30">
          </div>
        </div>
        <div>
          <label class="form-label" style="margin-bottom:6px; display:block;">Select Levels / Classes &amp; Enter Subject for Each *</label>
          <div style="max-height:260px; overflow-y:auto; border:1px solid var(--border-color); border-radius:10px; padding:10px; display:flex; flex-direction:column; gap:8px;">
            ${allTargets.map((t, i) => `
              <div style="display:grid; grid-template-columns:auto 135px 1fr; gap:8px; align-items:center;">
                <input type="checkbox" class="ed-lv-check" data-idx="${i}" data-name="${esc(t.name)}" style="width:16px; height:16px;">
                <span style="font-size:0.84rem; font-weight:700;">${esc(t.name)}</span>
                <input type="text" class="form-input ed-lv-subj" data-idx="${i}" placeholder="Subject for ${esc(t.name)}" disabled style="height:34px; font-size:0.82rem;">
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: 'Add Exam Day & Per-Level Subjects',
      bodyHtml,
      maxWidth: '660px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-ed-save"><i data-lucide="check"></i> Save Exam Day</button>
      `
    });

    document.querySelectorAll('.ed-lv-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const inp = document.querySelector(`.ed-lv-subj[data-idx="${cb.dataset.idx}"]`);
        if (inp) {
          inp.disabled = !cb.checked;
          if (cb.checked) inp.focus();
        }
      });
    });

    document.getElementById('btn-ed-save')?.addEventListener('click', async () => {
      const examDate = document.getElementById('ed-date')?.value;
      const examStream = document.getElementById('ed-stream')?.value || 'Hostel / Madrassa Exam';
      const term = document.getElementById('ed-term')?.value || 'Term 1 Exam';
      const startTime = document.getElementById('ed-start')?.value || '09:30';
      const endTime = document.getElementById('ed-end')?.value || '11:30';
      if (!examDate) { UIComponents.showToast('Pick an exam date.', 'warning'); return; }

      const checked = Array.from(document.querySelectorAll('.ed-lv-check:checked'));
      if (!checked.length) { UIComponents.showToast('Select at least one level or class.', 'warning'); return; }

      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      let saved = 0;
      for (const cb of checked) {
        const lvName = cb.dataset.name;
        const subj = document.querySelector(`.ed-lv-subj[data-idx="${cb.dataset.idx}"]`)?.value.trim() || `${lvName} Paper`;
        await dbService.insert('exam_timetable', {
          schoolId,
          examDate,
          examStream,
          term,
          levelOrClass: lvName,
          subject: subj,
          startTime,
          endTime,
          maxMarks: 100,
          passMarks: 33
        });
        saved++;
      }

      this._selectedDate = examDate;
      UIComponents.closeModal();
      UIComponents.showToast(`Saved ${saved} subject(s) for ${formatDateDDMMYYYY(examDate)}!`, 'success');
      await this.render(this._container);
    });
  }

  static openTimetableModal(slot) {
    const isEdit = Boolean(slot?.id);
    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group">
          <label class="form-label">Exam Stream *</label>
          <select class="form-select" id="et-stream">
            ${['School Exam', 'Hostel / Madrassa Exam'].map((st) => `<option value="${esc(st)}" ${(slot?.examStream || 'Hostel / Madrassa Exam') === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Exam Term *</label>
          <select class="form-select" id="et-term">
            ${['Term 1 Exam', 'Term 2 Exam', 'Mid-Term Exam', 'Annual Examination', 'Unit Assessment 1', 'Madrassa Half-Yearly', 'Madrassa Annual Exam'].map((t) => `<option value="${esc(t)}" ${(slot?.term || 'Term 1 Exam') === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Level (Hostel) / School Class</label>
          <select class="form-select" id="et-level">
            <option value="All">All Levels / Classes</option>
            <optgroup label="Hostel Levels (Madrassa)">
              ${(TMS_CONFIG.academic.levels || []).map((l) => `<option value="${esc(l)}" ${slot?.levelOrClass === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </optgroup>
            <optgroup label="School Classes (Class 5 – Degree 3)">
              ${(TMS_CONFIG.academic.classes || []).map((c) => `<option value="${esc(c)}" ${slot?.levelOrClass === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </optgroup>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Subject / Paper *</label>
          <input class="form-input" id="et-subject" value="${esc(slot?.subject || '')}" placeholder="e.g. Fiqh / Arabic / Maths">
        </div>
        <div class="form-group">
          <label class="form-label">Exam Date *</label>
          <input type="date" class="form-input" id="et-date" value="${esc(slot?.examDate || this._selectedDate || new Date().toISOString().slice(0, 10))}">
        </div>
        <div class="form-group">
          <label class="form-label">Start Time</label>
          <input type="time" class="form-input" id="et-start" value="${esc(slot?.startTime || '09:30')}">
        </div>
        <div class="form-group">
          <label class="form-label">End Time</label>
          <input type="time" class="form-input" id="et-end" value="${esc(slot?.endTime || '11:30')}">
        </div>
        <div class="form-group">
          <label class="form-label">Max Marks</label>
          <input type="number" class="form-input" id="et-max" value="${Number(slot?.maxMarks ?? 100)}">
        </div>
        <div class="form-group">
          <label class="form-label">Pass Marks</label>
          <input type="number" class="form-input" id="et-pass" value="${Number(slot?.passMarks ?? 33)}">
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: isEdit ? 'Edit Exam Timetable Slot' : 'Add Exam Subject Slot',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-et-save">${isEdit ? 'Save Slot' : 'Add Slot'}</button>
      `,
      maxWidth: '620px'
    });
    document.getElementById('btn-et-save')?.addEventListener('click', async () => {
      const subject = document.getElementById('et-subject')?.value.trim();
      const examDate = document.getElementById('et-date')?.value;
      if (!subject || !examDate) { UIComponents.showToast('Subject and exam date are required.', 'warning'); return; }
      const payload = {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        term: document.getElementById('et-term')?.value || 'Term 1 Exam',
        examStream: document.getElementById('et-stream')?.value || 'Hostel / Madrassa Exam',
        subject,
        levelOrClass: document.getElementById('et-level')?.value || 'All',
        examDate,
        startTime: document.getElementById('et-start')?.value || '',
        endTime: document.getElementById('et-end')?.value || '',
        maxMarks: Number(document.getElementById('et-max')?.value || 100),
        passMarks: Number(document.getElementById('et-pass')?.value || 33)
      };
      if (isEdit) await dbService.update('exam_timetable', slot.id, payload);
      else await dbService.insert('exam_timetable', payload);
      this._selectedDate = examDate;
      UIComponents.closeModal();
      UIComponents.showToast(`Saved "${subject}" to timetable.`, 'success');
      await this.render(this._container);
    });
  }

  static openInvigilatorModal() {
    const examDates = this._getExamDates();
    const getSlotForDate = (date) => {
      const rows = this._timetable.filter((t) => t.examDate === date);
      if (!rows.length) return { start: '', end: '', label: '' };
      const starts = rows.map((r) => r.startTime).filter(Boolean).sort();
      const ends = rows.map((r) => r.endTime).filter(Boolean).sort();
      const subjects = Array.from(new Set(rows.map((r) => r.subject).filter(Boolean)));
      return {
        start: starts[0] || '',
        end: ends[ends.length - 1] || '',
        label: subjects.slice(0, 3).join(', ') + (subjects.length > 3 ? ` +${subjects.length - 3}` : '')
      };
    };
    const defaultDate = examDates.includes(this._selectedDate) ? this._selectedDate : (examDates[0] || '');
    const defaultSlot = getSlotForDate(defaultDate);

    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group" style="grid-column:1/-1; margin:0;">
          <label class="form-label" style="font-weight:700;">Invigilator Type *</label>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <label style="flex:1; min-width:170px; display:flex; align-items:center; gap:8px; padding:9px 12px; border:1.5px solid #bfdbfe; background:#eef5fa; border-radius:10px; cursor:pointer; font-weight:700; font-size:0.84rem; color:#0b2239;">
              <input type="radio" name="iv-mode" value="staff" checked style="accent-color:#1A659F;"> Existing Staff Member
            </label>
            <label style="flex:1; min-width:170px; display:flex; align-items:center; gap:8px; padding:9px 12px; border:1.5px solid var(--border-color); background:#f8fafc; border-radius:10px; cursor:pointer; font-weight:700; font-size:0.84rem; color:#334155;">
              <input type="radio" name="iv-mode" value="external" style="accent-color:#1A659F;"> External / Guest (Not Staff)
            </label>
          </div>
        </div>
        <div class="form-group" id="iv-staff-wrap" style="grid-column:1/-1;">
          <label class="form-label">Select Faculty / Staff *</label>
          <select class="form-select" id="iv-staff">
            <option value="">Choose staff member...</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}">${esc(st.name)} (${esc(st.role)})</option>`).join('')}
          </select>
        </div>
        <div id="iv-ext-wrap" style="grid-column:1/-1; display:none; grid-template-columns:1fr 1fr; gap:12px;">
          <div class="form-group" style="margin:0; grid-column:1/-1;">
            <label class="form-label">External / Guest Invigilator Full Name *</label>
            <input class="form-input" id="iv-ext-name" placeholder="e.g. USTAD RASHID ALIMI" style="text-transform:uppercase;">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Google Email (for Sign-In) *</label>
            <input type="email" class="form-input" id="iv-ext-email" placeholder="guest@gmail.com">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Phone / WhatsApp (Optional)</label>
            <input class="form-input" id="iv-ext-phone" placeholder="10-digit mobile">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Duty Role</label>
          <select class="form-select" id="iv-role">
            <option value="Invigilator">Invigilator</option>
            <option value="External Invigilator">External Invigilator</option>
            <option value="Chief Superintendent">Chief Superintendent</option>
            <option value="Reliever">Reliever</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Exam Hall *</label>
          <select class="form-select" id="iv-hall">
            <option value="">Select Hall</option>
            ${this._halls.map((h) => `<option value="${esc(h.id)}">${esc(h.hallCode)} — ${esc(h.hallName)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Exam Date * <span style="font-weight:400; color:var(--text-muted); font-size:0.75rem;">(Scheduled Dates Only)</span></label>
          ${examDates.length ? `
            <select class="form-select" id="iv-date">
              ${examDates.map((d) => {
                const slot = getSlotForDate(d);
                return `<option value="${esc(d)}" ${d === defaultDate ? 'selected' : ''}>${esc(fmtDateFull(d))}${this._isQuranExamDay(d) ? ' [Quran]' : ''}${slot.start ? ` (${esc(fmtTimeRange(slot.start, slot.end))})` : ''}</option>`;
              }).join('')}
            </select>
          ` : `<div style="padding:9px 12px; border-radius:10px; background:#fef2f2; border:1px solid #fecaca; color:#b91c1c; font-size:0.8rem; font-weight:600;">No exam dates scheduled yet. Add an Exam Day in Timetable first.</div><input type="hidden" id="iv-date" value="">`}
        </div>
        <div class="form-group">
          <label class="form-label">Subject / Duty</label>
          <input class="form-input" id="iv-subj" value="${esc(defaultSlot.label || '')}" placeholder="Auto-filled from exam day">
        </div>
        <div class="form-group">
          <label class="form-label">Start Time <span style="font-weight:400; color:var(--text-muted); font-size:0.74rem;">(Auto-detected)</span></label>
          <input type="time" class="form-input" id="iv-start" value="${esc(defaultSlot.start)}" readonly style="background:#f1f5f9;">
        </div>
        <div class="form-group">
          <label class="form-label">End Time <span style="font-weight:400; color:var(--text-muted); font-size:0.74rem;">(Auto-detected)</span></label>
          <input type="time" class="form-input" id="iv-end" value="${esc(defaultSlot.end)}" readonly style="background:#f1f5f9;">
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: 'Assign Invigilator Duty',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-iv-save" ${examDates.length ? '' : 'disabled'}>Assign Duty</button>
      `,
      maxWidth: '600px'
    });

    // Toggle staff vs external invigilator
    document.querySelectorAll('input[name="iv-mode"]').forEach((r) => {
      r.addEventListener('change', () => {
        const isExt = document.querySelector('input[name="iv-mode"]:checked')?.value === 'external';
        const sw = document.getElementById('iv-staff-wrap');
        const ew = document.getElementById('iv-ext-wrap');
        if (sw) sw.style.display = isExt ? 'none' : 'block';
        if (ew) ew.style.display = isExt ? 'grid' : 'none';
        const roleSel = document.getElementById('iv-role');
        if (roleSel && isExt && roleSel.value === 'Invigilator') roleSel.value = 'External Invigilator';
        if (roleSel && !isExt && roleSel.value === 'External Invigilator') roleSel.value = 'Invigilator';
      });
    });

    // Auto-detect start/end time & subject summary when exam date changes
    document.getElementById('iv-date')?.addEventListener('change', (e) => {
      const slot = getSlotForDate(e.target.value);
      const startEl = document.getElementById('iv-start');
      const endEl = document.getElementById('iv-end');
      const subjEl = document.getElementById('iv-subj');
      if (startEl) startEl.value = slot.start || '';
      if (endEl) endEl.value = slot.end || '';
      if (subjEl) subjEl.value = slot.label || '';
    });

    document.getElementById('btn-iv-save')?.addEventListener('click', async () => {
      const isExt = document.querySelector('input[name="iv-mode"]:checked')?.value === 'external';
      const hallId = document.getElementById('iv-hall')?.value;
      const examDate = document.getElementById('iv-date')?.value;
      if (!examDate) { UIComponents.showToast('Please select a scheduled exam date.', 'warning'); return; }
      if (!hallId) { UIComponents.showToast('Please select an exam hall.', 'warning'); return; }

      let staffId = null;
      let staffName = '';
      let staffEmail = null;
      let staffPhone = null;
      if (isExt) {
        const extName = (document.getElementById('iv-ext-name')?.value || '').trim().toUpperCase();
        staffEmail = (document.getElementById('iv-ext-email')?.value || '').trim().toLowerCase() || null;
        staffPhone = (document.getElementById('iv-ext-phone')?.value || '').trim() || null;
        if (!extName) { UIComponents.showToast('Please enter the external invigilator name.', 'warning'); return; }
        if (!staffEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(staffEmail)) {
          UIComponents.showToast('Please enter a valid Google email for the guest invigilator.', 'warning');
          return;
        }
        staffId = `ext_${Date.now().toString(36)}`;
        staffName = extName;
      } else {
        staffId = document.getElementById('iv-staff')?.value;
        if (!staffId) { UIComponents.showToast('Please select a staff member.', 'warning'); return; }
        const st = this._staff.find((x) => x.id === staffId);
        staffName = st?.name || '';
        staffEmail = st?.email || null;
      }

      const h = this._halls.find((x) => x.id === hallId);
      const activeSid = institutionService.getActiveSchoolId();
      const invId = 'TMS-' + Math.random().toString(36).substr(2, 9).toUpperCase();
      const basePayload = {
        id: invId,
        schoolId: (!activeSid || activeSid === 'all') ? 'tgcis' : activeSid,
        staffId,
        staffName,
        roleLabel: document.getElementById('iv-role')?.value || (isExt ? 'External Invigilator' : 'Invigilator'),
        hallId,
        hallName: h ? `${h.hallCode} — ${h.hallName}` : '',
        examDate,
        subject: document.getElementById('iv-subj')?.value.trim() || 'General Duty',
        startTime: document.getElementById('iv-start')?.value || '',
        endTime: document.getElementById('iv-end')?.value || ''
      };
      let res = await dbService.insert('exam_invigilators', {
        ...basePayload,
        staffEmail,
        staffPhone
      });
      if (res?._syncError && /(staff_email|staff_phone|PGRST204|42703|does not exist|schema cache)/i.test(String(res._syncError))) {
        res = await dbService.upsert('exam_invigilators', basePayload);
      }
      if (res?._syncError) {
        UIComponents.showToast(`Could not assign invigilator: ${res._syncError}`, 'danger');
        return;
      }
      // Also mirror into Daily Hall Arrangement & Quran Hall (so Halls tab + all PDFs stay in sync)
      const arr = this._getDayArrangement(examDate);
      if (arr) {
        const nextInv = { ...(arr.invigilators || {}), [hallId]: { id: staffId, name: staffName } };
        await dbService.upsert('exam_day_arrangements', { ...arr, invigilators: nextInv }).catch(() => {});
      }
      if (this._isQuranExamDay(examDate) && h?.hallCode) {
        const qh = (this._quranHalls || []).find((q) => String(q.hallCode || '').trim().toUpperCase() === String(h.hallCode).trim().toUpperCase());
        if (qh) {
          await dbService.update('quran_exam_halls', qh.id, { invigilatorId: staffId, invigilatorName: staffName }).catch(() => {});
        }
      }
      UIComponents.closeModal();
      UIComponents.showToast(`${isExt ? 'External' : 'Staff'} invigilator duty assigned for ${formatDateDDMMYYYY(examDate)}.`, 'success');
      await this.render(this._container);
    });
  }

  /* ------------------------------------------------------------------ */
  /* SHARED HELPER: MASTER TIMETABLE MATRIX DATA & A4 LANDSCAPE PDF     */
  /* ------------------------------------------------------------------ */
  static buildMasterTimetableMatrix(timetable = []) {
    const clean = (timetable || []).filter((t) => t && t.examDate);
    const levelSet = new Set();
    clean.forEach((t) => levelSet.add(String(t.levelOrClass || 'All').trim() || 'All'));
    const sortedLevels = Array.from(levelSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    // Group rows by date + start + end + stream
    const rowMap = new Map();
    const timeFreq = new Map();
    clean.forEach((t) => {
      const stream = String(t.examStream || 'School Exam').trim();
      const sTime = String(t.startTime || '').trim();
      const eTime = String(t.endTime || '').trim();
      const key = `${t.examDate}|${sTime}|${eTime}|${stream}`;
      if (!rowMap.has(key)) {
        rowMap.set(key, {
          key,
          examDate: t.examDate,
          startTime: sTime,
          endTime: eTime,
          examStream: stream,
          term: t.term || '',
          byLevel: new Map(),
          papers: [],
          isQuranDay: false
        });
      }
      const row = rowMap.get(key);
      const lv = String(t.levelOrClass || 'All').trim() || 'All';
      if (!row.byLevel.has(lv)) row.byLevel.set(lv, []);
      row.byLevel.get(lv).push(t);
      row.papers.push(t);
      if (/\bquran|hifz\b/i.test(String(t.subject || ''))) row.isQuranDay = true;
      const tRange = fmtTimeRange(sTime, eTime);
      if (tRange && tRange !== '—') timeFreq.set(tRange, (timeFreq.get(tRange) || 0) + 1);
    });

    const rows = Array.from(rowMap.values()).sort((a, b) => {
      const ka = `${a.examDate || ''} ${a.startTime || ''} ${a.examStream || ''}`;
      const kb = `${b.examDate || ''} ${b.startTime || ''} ${b.examStream || ''}`;
      return ka.localeCompare(kb);
    });

    const uniqueDates = Array.from(new Set(rows.map((r) => r.examDate).filter(Boolean))).sort();
    const topTime = Array.from(timeFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
    const dateRange = uniqueDates.length
      ? (uniqueDates.length === 1
        ? formatDateDDMMYYYY(uniqueDates[0])
        : `${formatDateDDMMYYYY(uniqueDates[0])} – ${formatDateDDMMYYYY(uniqueDates[uniqueDates.length - 1])}`)
      : '—';

    return { sortedLevels, rows, uniqueDates, totalPapers: clean.length, topTime, dateRange };
  }

  static printMasterTimetablePdf({ timetable = [], termLabel = '', streamLabel = 'All Streams' } = {}) {
    const m = this.buildMasterTimetableMatrix(timetable);
    if (!m.rows.length) {
      UIComponents.showToast('No exam timetable entries found to print.', 'warning');
      return;
    }

    const terms = Array.from(new Set((timetable || []).map((t) => t.term).filter(Boolean)));
    const activeTitle = termLabel || (terms.length === 1 ? terms[0] : 'Official Examination Timetable');
    const todayStr = formatDateDDMMYYYY(new Date().toISOString().slice(0, 10));
    const hasMixedStreams = new Set(m.rows.map((r) => r.examStream)).size > 1;
    const isNarrow = m.sortedLevels.length <= 6;

    const headCols = m.sortedLevels.map((lv) => `
      <th style="border:1px solid #0b2239; padding:8px 6px; font-size:${isNarrow ? '11.5px' : '10px'}; font-weight:800; letter-spacing:0.03em; text-transform:uppercase; text-align:center; background:#1A659F; color:#ffffff;">
        ${esc(lv)}
      </th>`).join('');

    const bodyRows = m.rows.map((row, idx) => {
      const bg = row.isQuranDay ? '#f0f9ff' : (idx % 2 === 1 ? '#f8fafc' : '#ffffff');
      const dayName = getDayName(row.examDate);
      const timeStr = fmtTimeRange(row.startTime, row.endTime);
      const streamBadge = hasMixedStreams
        ? `<div style="margin-top:3px;"><span style="display:inline-block; font-size:8.5px; font-weight:800; padding:1px 6px; border-radius:999px; background:${row.examStream.includes('Hostel') ? '#eef2ff' : '#eff6ff'}; color:${row.examStream.includes('Hostel') ? '#3730a3' : '#1A659F'}; border:1px solid ${row.examStream.includes('Hostel') ? '#c7d2fe' : '#bfdbfe'};">${esc(row.examStream)}</span></div>`
        : '';

      const levelCells = m.sortedLevels.map((lv) => {
        const list = row.byLevel.get(lv) || [];
        if (!list.length) {
          return `<td style="border:1px solid #94a3b8; padding:8px 6px; text-align:center; color:#94a3b8; font-size:11px; background:${bg};">&mdash;</td>`;
        }
        const inner = list.map((p, pi) => {
          const isQ = /\bquran|hifz\b/i.test(String(p.subject || ''));
          return `
            <div style="${pi > 0 ? 'margin-top:5px; padding-top:5px; border-top:1px dashed #cbd5e1;' : ''}">
              <div style="font-size:${isNarrow ? '12px' : '10.5px'}; font-weight:800; color:#0b2239; line-height:1.25;">${esc(String(p.subject || '').toUpperCase())}</div>
              ${isQ ? `<span style="display:inline-block; margin-top:2px; font-size:8px; font-weight:800; letter-spacing:0.05em; padding:1px 5px; border-radius:4px; background:#e0f2fe; color:#0369a1; border:1px solid #7dd3fc;">ORAL / HIFZ</span>` : ''}
            </div>`;
        }).join('');
        return `<td style="border:1px solid #94a3b8; padding:8px 6px; text-align:center; vertical-align:middle; background:${bg};">${inner}</td>`;
      }).join('');

      return `
        <tr>
          <td style="border:1px solid #94a3b8; padding:8px 5px; text-align:center; font-size:10.5px; font-weight:700; color:#475569; background:${bg};">${idx + 1}</td>
          <td style="border:1px solid #94a3b8; padding:8px 8px; vertical-align:middle; background:${bg}; white-space:nowrap;">
            <div style="font-size:12px; font-weight:800; color:#0b2239;">${esc(formatDateDDMMYYYY(row.examDate))}</div>
            <div style="font-size:10px; font-weight:600; color:#1A659F;">${esc(dayName)}</div>
            ${row.isQuranDay ? `<span style="display:inline-block; margin-top:2px; font-size:8px; font-weight:800; padding:1px 5px; border-radius:4px; background:#dbeafe; color:#1e40af;">LEVEL-WISE HALLS</span>` : ''}
          </td>
          <td style="border:1px solid #94a3b8; padding:8px 7px; text-align:center; vertical-align:middle; font-size:10.5px; font-weight:700; color:#334155; background:${bg}; white-space:nowrap;">
            ${esc(timeStr)}
            ${streamBadge}
          </td>
          ${levelCells}
        </tr>`;
    }).join('');

    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:14px 18px 12px; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
        ${renderPdfWatermarkImg(0.038, 280)}
        <div style="position:relative; z-index:1;">
          ${renderPdfBrandHeader({
            badge: 'Master Timetable',
            refNo: 'EXM-TT',
            date: todayStr,
            docTitle: activeTitle,
            docSubtitle: `${streamLabel} • Official All-Levels Schedule • TGCIS-MAJHIKHANDA`,
            compact: true,
            logoSize: 50
          })}

          <!-- Summary Strip -->
          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:8px; margin:10px 0 12px;">
            <div style="background:#eef5fa; border:1px solid #bfdbfe; border-radius:8px; padding:7px 10px;">
              <div style="font-size:9px; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.06em;">Exam Window</div>
              <div style="font-size:12px; font-weight:800; color:#0b2239; margin-top:2px;">${esc(m.dateRange)}</div>
            </div>
            <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:7px 10px;">
              <div style="font-size:9px; font-weight:800; color:#475569; text-transform:uppercase; letter-spacing:0.06em;">Standard Timing</div>
              <div style="font-size:12px; font-weight:800; color:#0b2239; margin-top:2px;">${esc(m.topTime)}</div>
            </div>
            <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:7px 10px;">
              <div style="font-size:9px; font-weight:800; color:#475569; text-transform:uppercase; letter-spacing:0.06em;">Days / Total Papers</div>
              <div style="font-size:12px; font-weight:800; color:#0b2239; margin-top:2px;">${m.uniqueDates.length} Days &bull; ${m.totalPapers} Papers</div>
            </div>
            <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:7px 10px;">
              <div style="font-size:9px; font-weight:800; color:#475569; text-transform:uppercase; letter-spacing:0.06em;">Levels Included</div>
              <div style="font-size:11px; font-weight:800; color:#0b2239; margin-top:2px;">${esc(m.sortedLevels.join(', '))}</div>
            </div>
          </div>

          <!-- Master Timetable Matrix -->
          <table style="width:100%; border-collapse:collapse; table-layout:auto; margin-bottom:12px;">
            <thead>
              <tr>
                <th style="border:1px solid #0b2239; padding:8px 5px; font-size:10px; font-weight:800; width:30px; background:#0b2239; color:#ffffff; text-align:center;">#</th>
                <th style="border:1px solid #0b2239; padding:8px 8px; font-size:10.5px; font-weight:800; width:126px; background:#0b2239; color:#ffffff; text-align:left;">DATE &amp; DAY</th>
                <th style="border:1px solid #0b2239; padding:8px 7px; font-size:10.5px; font-weight:800; width:132px; background:#0b2239; color:#ffffff; text-align:center;">TIME</th>
                ${headCols}
              </tr>
            </thead>
            <tbody>
              ${bodyRows}
            </tbody>
          </table>

          <!-- Guidelines Box -->
          <div style="background:#f8fafc; border:1px solid #cbd5e1; border-left:4px solid #1A659F; border-radius:6px; padding:8px 12px; margin-bottom:18px;">
            <div style="font-size:9.5px; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.06em; margin-bottom:4px;">Important Examination Guidelines</div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:3px 18px; font-size:9.8px; color:#334155; line-height:1.4;">
              <div>1. Report to your assigned examination hall <strong>15 minutes before</strong> start time.</div>
              <div>2. Carry your printed QR-verified <strong>TGCIS Hall Ticket</strong> and required stationery.</div>
              <div>3. <strong>Quran &amp; Hifz Oral Exam</strong> is held level-wise (Hall H1&ndash;H4); candidates are called one by one.</div>
              <div>4. Write only your permanent <strong>TGCIS Register No. (CIS26XXXX)</strong> on all answer scripts.</div>
            </div>
          </div>

          <!-- Official Signatures -->
          <div style="display:flex; justify-content:space-between; align-items:flex-end; padding:12px 10px 4px; font-size:10.5px;">
            <div style="color:#64748b; font-size:9.5px;">
              <strong>Official Notice Board Copy</strong><br/>
              Thaiba Garden College of Integrated Studies (TGCIS-MAJHIKHANDA)
            </div>
            <div style="display:flex; gap:52px; align-items:flex-end;">
              <div style="text-align:center; min-width:170px;">
                ${renderControllerSignImg(38, 'center')}
                <div style="border-top:1.3px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">${EXAM_CONTROLLER_NAME}</div>
                <div style="font-size:9.5px; color:#475569;">Controller of Examinations</div>
              </div>
              <div style="text-align:center; min-width:180px;">
                ${renderPrincipalSignImg(38, 'center')}
                <div style="border-top:1.3px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">NASEEB NURANI</div>
                <div style="font-size:9.5px; color:#475569;">Principal &bull; TGCIS-MAJHIKHANDA</div>
              </div>
            </div>
          </div>

          ${renderPdfMiniFooter({ refNo: 'MASTER-TIMETABLE', note: 'All-Levels Examination Timetable', marginTop: '10px' })}
        </div>
      </div>`;

    const safeName = String(activeTitle).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'All';
    exportPdf(activeTitle, html, {
      filename: `Master-Exam-Timetable-${safeName}`,
      orientation: 'landscape',
      pageSize: 'A4',
      showHeader: false,
      showFooter: false
    });
  }

  /* ------------------------------------------------------------------ */
  /* SHARED HELPER: PERMANENT REGISTER NUMBER NOTICE BOARD SHEET        */
  /* ------------------------------------------------------------------ */
  static openRegNoNoticeBoardModal(students = []) {
    const list = (students || []).slice().sort((a, b) => {
      const lvA = String(a.level || a.grade || 'Unassigned');
      const lvB = String(b.level || b.grade || 'Unassigned');
      const lvCmp = lvA.localeCompare(lvB, undefined, { numeric: true });
      if (lvCmp !== 0) return lvCmp;
      return String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true });
    });

    if (!list.length) {
      UIComponents.showToast('No students found to generate the Register Number Notice Board sheet.', 'warning');
      return;
    }

    const levels = Array.from(new Set(list.map((s) => String(s.level || s.grade || 'Unassigned').trim()))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    UIComponents.openModal({
      title: 'Permanent Register Number — Notice Board Sheet',
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:14px;">
          <div class="regno-modal-banner">
            Prints the official <strong>TGCIS Permanent Register Number (CIS26XXXX)</strong> directory — valid for <strong>all academic sessions &amp; examinations</strong> — ready to stick on campus notice boards.
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:0.78rem;">Print Layout</label>
              <select class="form-select" id="regno-nb-layout">
                <option value="per_level" selected>Large Print — 1 Page per Level (Recommended for Notice Board)</option>
                <option value="compact_all">Compact Master List — All Levels Together</option>
              </select>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:0.78rem;">Level Scope</label>
              <select class="form-select" id="regno-nb-level">
                <option value="all" selected>All Levels (${list.length} Students)</option>
                ${levels.map((lv) => {
                  const cnt = list.filter((s) => String(s.level || s.grade || 'Unassigned').trim() === lv).length;
                  return `<option value="${esc(lv)}">${esc(lv)} (${cnt})</option>`;
                }).join('')}
              </select>
            </div>
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:16px; padding:8px 10px; border-radius:10px; border:1px solid var(--border-color);">
            <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.82rem; font-weight:600; cursor:pointer;">
              <input type="checkbox" id="regno-nb-show-class" checked> Show School Class
            </label>
            <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.82rem; font-weight:600; cursor:pointer;">
              <input type="checkbox" id="regno-nb-show-guardian"> Show Father / Guardian Name
            </label>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="btn-regno-nb-csv"><i data-lucide="download"></i> Download CSV</button>
        <button type="button" class="btn btn-primary" id="btn-regno-nb-pdf"><i data-lucide="file-down"></i> Print / Download PDF</button>
      `
    });
    UIComponents.refreshIcons();

    const getFiltered = () => {
      const lv = document.getElementById('regno-nb-level')?.value || 'all';
      return lv === 'all' ? list : list.filter((s) => String(s.level || s.grade || 'Unassigned').trim() === lv);
    };

    document.getElementById('btn-regno-nb-csv')?.addEventListener('click', () => {
      const rows = getFiltered();
      downloadCsv(`TGCIS_Permanent_Register_Numbers_${new Date().toISOString().slice(0, 10)}.csv`, [
        ['SL', 'Permanent Reg No.', 'Student Name', 'Level', 'School Class', 'Father / Guardian', 'Validity'],
        ...rows.map((s, i) => [
          i + 1,
          s.admissionNo || 'PENDING',
          String(s.fullName || '').toUpperCase(),
          s.level || '',
          s.grade || s.class || '',
          s.fatherName || s.guardianName || '',
          'Permanent — Valid for All Sessions'
        ])
      ]);
      UIComponents.showToast(`Exported ${rows.length} permanent register number(s) to CSV.`, 'success');
    });

    document.getElementById('btn-regno-nb-pdf')?.addEventListener('click', () => {
      const layout = document.getElementById('regno-nb-layout')?.value || 'per_level';
      const showClass = Boolean(document.getElementById('regno-nb-show-class')?.checked);
      const showGuardian = Boolean(document.getElementById('regno-nb-show-guardian')?.checked);
      const lv = document.getElementById('regno-nb-level')?.value || 'all';
      const rows = getFiltered();
      UIComponents.closeModal();
      ExamLogisticsModule.printRegNoNoticeBoardPdf(rows, { layout, levelLabel: lv, showClass, showGuardian });
    });
  }

  static printRegNoNoticeBoardPdf(students = [], { layout = 'per_level', levelLabel = 'all', showClass = true, showGuardian = false } = {}) {
    const sorted = (students || []).slice().sort((a, b) => {
      const lvA = String(a.level || a.grade || 'Unassigned');
      const lvB = String(b.level || b.grade || 'Unassigned');
      const lvCmp = lvA.localeCompare(lvB, undefined, { numeric: true });
      if (lvCmp !== 0) return lvCmp;
      return String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true });
    });
    if (!sorted.length) {
      UIComponents.showToast('No students available for the Notice Board PDF.', 'warning');
      return;
    }

    const todayStr = formatDateDDMMYYYY(new Date().toISOString().slice(0, 10));
    const byLevel = new Map();
    sorted.forEach((s) => {
      const lv = String(s.level || s.grade || 'Unassigned').trim();
      if (!byLevel.has(lv)) byLevel.set(lv, []);
      byLevel.get(lv).push(s);
    });
    const levelKeys = Array.from(byLevel.keys()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const permanentNoticeStrip = `
      <div style="background:#eef5fa; border:1.5px solid #93c5fd; border-left:5px solid #1A659F; border-radius:8px; padding:8px 12px; margin:8px 0 12px; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
        <div style="font-size:10.5px; font-weight:900; color:#1A659F; letter-spacing:0.06em; text-transform:uppercase;">Permanent Register Number &bull; Valid for All Academic Sessions &amp; Examinations</div>
        <div style="font-size:9.8px; color:#334155; margin-top:2px; line-height:1.35;">This Register Number (<strong>CIS26XXXX</strong>) is permanent for every student across all seasons, classes, and exams. Use it on every answer sheet, hall ticket, attendance register, and official form.</div>
      </div>`;

    const buildTable = (rows, large = true) => {
      const pad = large ? '8px 10px' : '5px 7px';
      const fsName = large ? '12.5px' : '10.2px';
      const fsReg = large ? '13.5px' : '10.8px';
      return `
        <table style="width:100%; border-collapse:collapse;">
          <thead>
            <tr>
              <th style="border:1px solid #0b2239; padding:${pad}; font-size:${large ? '10.5px' : '9px'}; font-weight:800; background:#0b2239; color:#ffffff; text-align:center; width:38px;">SL</th>
              <th style="border:1px solid #0b2239; padding:${pad}; font-size:${large ? '10.5px' : '9px'}; font-weight:800; background:#1A659F; color:#ffffff; text-align:center; width:${large ? '148px' : '116px'};">PERMANENT REG NO.</th>
              <th style="border:1px solid #0b2239; padding:${pad}; font-size:${large ? '10.5px' : '9px'}; font-weight:800; background:#0b2239; color:#ffffff; text-align:left;">STUDENT FULL NAME</th>
              ${showClass ? `<th style="border:1px solid #0b2239; padding:${pad}; font-size:${large ? '10.5px' : '9px'}; font-weight:800; background:#0b2239; color:#ffffff; text-align:center; width:${large ? '102px' : '82px'};">CLASS</th>` : ''}
              ${showGuardian ? `<th style="border:1px solid #0b2239; padding:${pad}; font-size:${large ? '10.5px' : '9px'}; font-weight:800; background:#0b2239; color:#ffffff; text-align:left; width:150px;">FATHER / GUARDIAN</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${rows.map((s, i) => {
              const bg = i % 2 === 1 ? '#f8fafc' : '#ffffff';
              const reg = s.admissionNo || 'PENDING';
              const guardian = s.fatherName || s.guardianName || '—';
              return `
                <tr>
                  <td style="border:1px solid #94a3b8; padding:${pad}; text-align:center; font-size:${large ? '11.5px' : '9.5px'}; font-weight:700; color:#475569; background:${bg};">${i + 1}</td>
                  <td style="border:1px solid #94a3b8; padding:${pad}; text-align:center; font-size:${fsReg}; font-weight:900; color:#1A659F; letter-spacing:0.04em; background:#f0f7fc; white-space:nowrap;">${esc(reg)}</td>
                  <td style="border:1px solid #94a3b8; padding:${pad}; font-size:${fsName}; font-weight:800; color:#0b2239; background:${bg};">${esc(String(s.fullName || '').toUpperCase())}</td>
                  ${showClass ? `<td style="border:1px solid #94a3b8; padding:${pad}; text-align:center; font-size:${large ? '11px' : '9.3px'}; font-weight:700; color:#334155; background:${bg}; white-space:nowrap;">${esc(s.grade || s.class || '—')}</td>` : ''}
                  ${showGuardian ? `<td style="border:1px solid #94a3b8; padding:${pad}; font-size:${large ? '10.8px' : '9.2px'}; color:#334155; background:${bg};">${esc(String(guardian).toUpperCase())}</td>` : ''}
                </tr>`;
            }).join('')}
          </tbody>
        </table>`;
    };

    let bodyHtml = '';
    if (layout === 'compact_all') {
      const blocks = levelKeys.map((lv) => {
        const rows = byLevel.get(lv) || [];
        return `
          <div style="margin-bottom:14px; break-inside:avoid; page-break-inside:avoid;">
            <div style="background:#0b2239; color:#ffffff; padding:5px 10px; border-radius:6px 6px 0 0; display:flex; justify-content:space-between; align-items:center; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
              <span style="font-size:11.5px; font-weight:900; letter-spacing:0.04em; text-transform:uppercase;">${esc(lv)}</span>
              <span style="font-size:9.5px; font-weight:700; color:#bae6fd;">${rows.length} Student${rows.length === 1 ? '' : 's'}</span>
            </div>
            ${buildTable(rows, false)}
          </div>`;
      }).join('');

      bodyHtml = `
        <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:14px 16px; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          ${renderPdfWatermarkImg(0.035, 250)}
          <div style="position:relative; z-index:1;">
            ${renderPdfBrandHeader({
              badge: 'Notice Board',
              refNo: 'REG-DIR',
              date: todayStr,
              docTitle: levelLabel !== 'all' ? `Permanent Register Numbers — ${levelLabel}` : 'Permanent Student Register Number Directory',
              docSubtitle: `All-Seasons Master List • Total Students: ${sorted.length} • TGCIS-MAJHIKHANDA`,
              compact: true,
              logoSize: 48
            })}
            ${permanentNoticeStrip}
            ${blocks}
            <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:22px; font-size:10px;">
              <div style="color:#64748b;">Notice Board Copy &bull; Effective Permanently</div>
              <div style="display:flex; gap:40px;">
                <div style="text-align:center; min-width:155px;">${renderControllerSignImg(36, 'center')}<div style="border-top:1.2px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">${EXAM_CONTROLLER_NAME}</div><div style="font-size:9px; color:#475569;">Controller of Examinations</div></div>
                <div style="text-align:center; min-width:160px;">${renderPrincipalSignImg(36, 'center')}<div style="border-top:1.2px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">NASEEB NURANI</div><div style="font-size:9px; color:#475569;">Principal &bull; TGCIS-MAJHIKHANDA</div></div>
              </div>
            </div>
            ${renderPdfMiniFooter({ refNo: 'REG-NO-MASTER', note: 'Permanent Register Number List — All Sessions', marginTop: '10px' })}
          </div>
        </div>`;
    } else {
      bodyHtml = levelKeys.map((lv, idx) => {
        const rows = byLevel.get(lv) || [];
        const isLast = idx === levelKeys.length - 1;
        return `
          <div style="position:relative; overflow:hidden; ${isLast ? '' : 'page-break-after:always; break-after:page;'} font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:16px 18px; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
            ${renderPdfWatermarkImg(0.038, 260)}
            <div style="position:relative; z-index:1;">
              ${renderPdfBrandHeader({
                badge: 'Notice Board',
                refNo: `REG-${String(lv).replace(/[^a-z0-9]/gi, '').toUpperCase() || 'LV'}`,
                date: todayStr,
                docTitle: `Permanent Register Numbers — ${lv}`,
                docSubtitle: `Valid for All Academic Sessions & Examinations • Total Students: ${rows.length} • TGCIS-MAJHIKHANDA`,
                compact: true,
                logoSize: 52
              })}
              ${permanentNoticeStrip}
              ${buildTable(rows, true)}
              <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:26px; font-size:10.5px;">
                <div style="color:#64748b; font-size:9.5px;">
                  <strong>Official Notice Board Sheet (${esc(lv)})</strong><br/>
                  Page ${idx + 1} of ${levelKeys.length} &bull; Retain permanently for reference
                </div>
                <div style="display:flex; gap:40px;">
                  <div style="text-align:center; min-width:155px;">${renderControllerSignImg(36, 'center')}<div style="border-top:1.3px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">${EXAM_CONTROLLER_NAME}</div><div style="font-size:9.2px; color:#475569;">Controller of Examinations</div></div>
                  <div style="text-align:center; min-width:165px;">${renderPrincipalSignImg(36, 'center')}<div style="border-top:1.3px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">NASEEB NURANI</div><div style="font-size:9.2px; color:#475569;">Principal &bull; TGCIS-MAJHIKHANDA</div></div>
                </div>
              </div>
              ${renderPdfMiniFooter({ refNo: `REG-NO-${lv}`, note: `Permanent Register Numbers — ${lv}`, marginTop: '12px' })}
            </div>
          </div>`;
      }).join('');
    }

    const safeLv = levelLabel === 'all' ? 'All-Levels' : String(levelLabel).replace(/[^a-z0-9]+/gi, '-');
    exportPdf(`Permanent Register Numbers — ${safeLv}`, bodyHtml, {
      filename: `Permanent-RegNo-NoticeBoard-${safeLv}`,
      orientation: 'portrait',
      pageSize: 'A4',
      showHeader: false,
      showFooter: false
    });
  }

  /* ------------------------------------------------------------------ */
  /* EXAM SEASONS MANAGER (ADD / EDIT / DELETE / SET CURRENT EXAM)      */
  /* ------------------------------------------------------------------ */
  static openManageExamsModal() {
    const curDefault = this._getCurrentExamName();
    const seasons = this._examSeasons || [];
    const countPapers = (name) => this._timetable.filter((t) => t.term === name).length;
    const countPays = (name) => this._feePayments.filter((p) => p.term === name).length;

    const statusBadge = (s, isCurrent) => {
      if (isCurrent) return '<span class="badge badge-success">Current Exam</span>';
      if (s.status === 'completed') return '<span class="badge badge-secondary">Completed</span>';
      return '<span class="badge badge-info">Upcoming</span>';
    };

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:0.84rem; color:var(--text-muted);">
          <span>Manage examination seasons (e.g. <strong>CIS Final Examination</strong>, Term 1, Mid-Term). The <strong>Current Exam</strong> loads by default across Timetable, Exam Fees, Hall Tickets &amp; Marks.</span>
          <button type="button" class="btn btn-primary btn-sm" id="btn-me-add"><i data-lucide="plus"></i> Add New Exam</button>
        </div>
        <div class="table-responsive" style="border:1px solid var(--border-color); border-radius:10px;">
          <table class="tms-table" style="width:100%; margin:0;">
            <thead>
              <tr>
                <th>EXAM NAME</th>
                <th>YEAR / DATES</th>
                <th>PAPERS / FEES</th>
                <th>STATUS</th>
                <th style="text-align:right;">ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              ${seasons.length ? seasons.map((s) => {
                const isCur = s.name === curDefault;
                const pc = countPapers(s.name);
                const fc = countPays(s.name);
                const dateRange = [s.startDate ? formatDateDDMMYYYY(s.startDate) : '', s.endDate ? formatDateDDMMYYYY(s.endDate) : ''].filter(Boolean).join(' – ') || '—';
                return `
                  <tr style="${isCur ? 'background:rgba(16,185,129,0.06);' : ''}">
                    <td style="font-weight:800;">${esc(s.name)}</td>
                    <td style="font-size:0.78rem; color:var(--text-muted);">
                      <div>${esc(s.academicYear || '—')}</div>
                      <div>${esc(dateRange)}</div>
                    </td>
                    <td style="font-size:0.78rem;">${pc} paper(s) · ${fc} fee(s)</td>
                    <td>${statusBadge(s, isCur)}</td>
                    <td style="text-align:right; white-space:nowrap;">
                      <div style="display:inline-flex; gap:6px; align-items:center;">
                        ${!isCur ? `<button type="button" class="btn btn-secondary btn-sm btn-me-set-current" data-id="${esc(s.id)}" title="Set as Current Default Exam" style="color:#059669; border-color:#86efac;"><i data-lucide="star"></i> Set Current</button>` : ''}
                        <button type="button" class="btn btn-secondary btn-sm btn-me-edit" data-id="${esc(s.id)}" title="Edit exam"><i data-lucide="pencil"></i></button>
                        <button type="button" class="btn btn-secondary btn-sm btn-me-del" data-id="${esc(s.id)}" title="Delete exam" style="color:#dc2626; border-color:#fca5a5;"><i data-lucide="trash-2"></i></button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">No exams added yet. Click Add New Exam.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: 'Manage Exams & Seasons',
      bodyHtml,
      maxWidth: '820px',
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`
    });
    UIComponents.refreshIcons();

    document.getElementById('btn-me-add')?.addEventListener('click', () => this.openExamSeasonFormModal(null));
    document.querySelectorAll('.btn-me-edit').forEach((b) => {
      b.addEventListener('click', () => {
        const s = this._examSeasons.find((x) => x.id === b.dataset.id);
        if (s) this.openExamSeasonFormModal(s);
      });
    });
    document.querySelectorAll('.btn-me-set-current').forEach((b) => {
      b.addEventListener('click', async () => {
        const s = this._examSeasons.find((x) => x.id === b.dataset.id);
        if (!s) return;
        this._examSeasons = this._examSeasons.map((x) => ({
          ...x,
          status: x.id === s.id ? 'current' : (x.status === 'current' ? 'upcoming' : x.status)
        }));
        this._currentExamName = s.name;
        this._termFilter = s.name;
        this._feeTermFilter = s.name;
        this._marksTermFilter = s.name;
        await this._saveExamSeasons();
        await auditService.log('EXAM_SET_CURRENT', 'EXAMINATIONS', { exam: s.name });
        UIComponents.closeModal();
        UIComponents.showToast(`"${s.name}" is now the Current Default Exam.`, 'success');
        await this.render(this._container);
      });
    });
    document.querySelectorAll('.btn-me-del').forEach((b) => {
      b.addEventListener('click', async () => {
        const s = this._examSeasons.find((x) => x.id === b.dataset.id);
        if (!s) return;
        const pc = countPapers(s.name);
        const fc = countPays(s.name);
        if (this._examSeasons.length <= 1) {
          UIComponents.showToast('Keep at least one exam season configured.', 'warning');
          return;
        }
        const ok = await UIComponents.confirm({
          title: `Delete "${s.name}"?`,
          message: (pc || fc)
            ? `This exam currently has ${pc} paper(s) and ${fc} fee payment(s). Deleting removes it from the Exams list (existing papers/receipts stay preserved in database).`
            : `Remove "${s.name}" from the Exams list?`,
          confirmText: 'Delete Exam',
          icon: 'trash-2'
        });
        if (!ok) return;
        this._examSeasons = this._examSeasons.filter((x) => x.id !== s.id);
        if (this._currentExamName === s.name) {
          this._currentExamName = this._examSeasons[0]?.name || '';
          this._termFilter = this._currentExamName;
          this._feeTermFilter = this._currentExamName;
          this._marksTermFilter = this._currentExamName;
        }
        await this._saveExamSeasons();
        await auditService.log('EXAM_SEASON_DELETED', 'EXAMINATIONS', { exam: s.name, papers: pc, feePayments: fc });
        UIComponents.showToast(`Deleted "${s.name}".`, 'success');
        await this.render(this._container);
        this.openManageExamsModal();
      });
    });
  }

  static openExamSeasonFormModal(existing = null) {
    const isEdit = Boolean(existing);
    const isCur = isEdit && existing.name === this._getCurrentExamName();
    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Exam Name / Title *</label>
          <input type="text" class="form-input" id="exf-name" value="${esc(existing?.name || '')}" placeholder="e.g. CIS Final Examination, Jan - 2027">
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:12px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Academic Year</label>
            <input type="text" class="form-input" id="exf-year" value="${esc(existing?.academicYear || TMS_CONFIG.academic?.currentYear || '2026-27')}" placeholder="2026-27">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Status</label>
            <select class="form-select" id="exf-status">
              <option value="current" ${(existing?.status === 'current' || isCur) ? 'selected' : ''}>Current</option>
              <option value="upcoming" ${(!existing || existing.status === 'upcoming') && !isCur ? 'selected' : ''}>Upcoming</option>
              <option value="completed" ${existing?.status === 'completed' && !isCur ? 'selected' : ''}>Completed</option>
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Start Date</label>
            <input type="date" class="form-input" id="exf-start" value="${esc(existing?.startDate || '')}">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">End Date</label>
            <input type="date" class="form-input" id="exf-end" value="${esc(existing?.endDate || '')}">
          </div>
        </div>
        <label style="display:inline-flex; align-items:center; gap:8px; font-size:0.84rem; font-weight:700; cursor:pointer;">
          <input type="checkbox" id="exf-set-current" ${(isCur || !this._examSeasons.length) ? 'checked' : ''} style="width:16px; height:16px;">
          Set as Current Default Exam across Examinations module
        </label>
        ${isEdit ? `<div style="font-size:0.76rem; color:var(--text-muted); background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px; padding:8px 10px;">If you rename this exam, all linked timetable papers, fee configs, and fee receipts using <strong>${esc(existing.name)}</strong> will update automatically.</div>` : ''}
      </div>
    `;

    UIComponents.openModal({
      title: isEdit ? `Edit Exam — ${existing.name}` : 'Add New Exam / Season',
      bodyHtml,
      maxWidth: '560px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-exf-save"><i data-lucide="save"></i> ${isEdit ? 'Save Changes' : 'Add Exam'}</button>
      `
    });
    UIComponents.refreshIcons();

    document.getElementById('btn-exf-save')?.addEventListener('click', async () => {
      const name = document.getElementById('exf-name')?.value.trim();
      const academicYear = document.getElementById('exf-year')?.value.trim() || '2026-27';
      const status = document.getElementById('exf-status')?.value || 'upcoming';
      const startDate = document.getElementById('exf-start')?.value || '';
      const endDate = document.getElementById('exf-end')?.value || '';
      const setCurrent = Boolean(document.getElementById('exf-set-current')?.checked) || status === 'current';

      if (!name) {
        UIComponents.showToast('Please enter an exam name.', 'warning');
        return;
      }
      const dup = this._examSeasons.find((x) => x.name.toLowerCase() === name.toLowerCase() && (!isEdit || x.id !== existing.id));
      if (dup) {
        UIComponents.showToast(`An exam named "${name}" already exists.`, 'warning');
        return;
      }

      const btn = document.getElementById('btn-exf-save');
      if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

      if (isEdit) {
        const oldName = existing.name;
        this._examSeasons = this._examSeasons.map((x) => {
          if (x.id === existing.id) {
            return { ...x, name, academicYear, startDate, endDate, status: setCurrent ? 'current' : status };
          }
          return setCurrent && x.status === 'current' ? { ...x, status: 'upcoming' } : x;
        });

        // Propagate rename across linked exam records
        if (oldName !== name) {
          for (const t of this._timetable.filter((r) => r.term === oldName)) {
            await dbService.update('exam_timetable', t.id, { term: name }).catch(() => {});
          }
          for (const c of this._feeConfigs.filter((r) => r.term === oldName)) {
            await dbService.update('exam_fee_configs', c.id, { term: name }).catch(() => {});
          }
          for (const p of this._feePayments.filter((r) => r.term === oldName)) {
            await dbService.update('exam_fee_payments', p.id, { term: name }).catch(() => {});
          }
          if (this._currentExamName === oldName) this._currentExamName = name;
          if (this._termFilter === oldName) this._termFilter = name;
          if (this._feeTermFilter === oldName) this._feeTermFilter = name;
          if (this._marksTermFilter === oldName) this._marksTermFilter = name;
        }
        if (setCurrent) {
          this._currentExamName = name;
          this._termFilter = name;
          this._feeTermFilter = name;
          this._marksTermFilter = name;
        }
        await auditService.log('EXAM_SEASON_UPDATED', 'EXAMINATIONS', { oldName, newName: name, setCurrent });
      } else {
        const newItem = {
          id: `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          name, academicYear, startDate, endDate, status: setCurrent ? 'current' : status
        };
        if (setCurrent) {
          this._examSeasons = this._examSeasons.map((x) => x.status === 'current' ? { ...x, status: 'upcoming' } : x);
          this._currentExamName = name;
        }
        this._examSeasons.push(newItem);
        this._termFilter = name;
        this._feeTermFilter = name;
        this._marksTermFilter = name;
        await auditService.log('EXAM_SEASON_ADDED', 'EXAMINATIONS', { name, academicYear, setCurrent });
      }

      await this._saveExamSeasons();
      UIComponents.closeModal();
      UIComponents.showToast(isEdit ? `Updated "${name}".` : `Added exam "${name}".`, 'success');
      await this.render(this._container);
    });
  }
}

export default ExamLogisticsModule;
