/**
 * TGCIS ERP — Quran & Hifz Oral Examination Module (Viva / Recitation & Hifz)
 * Separate hall workflow from written exams:
 *   - All students of a level sit together in one hall (supports combined halls like Level 4 & Level 5).
 *   - Each hall has an assigned invigilator / examiner.
 *   - Invigilator calls students one by one to check Recitation (Tilawat/Tajweed) & Hifz marks.
 *   - Syncs live via Supabase (quran_exam_halls & quran_exam_evaluations).
 */

import { dbService } from './supabase-client.js';
import { authService } from './auth-service.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h } from './config.js';
import { downloadCsv, exportPdf, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg } from './export-utils.js';

const EXAM_CONTROLLER_NAME = 'BASITH ADANY';
const controllerSignUrl = () => {
  try { return new URL('./assets/exam-controller-sign.png', window.location.href).href; } catch (_) { return './assets/exam-controller-sign.png'; }
};
const renderControllerSignBox = (maxH = 40, width = 220) =>
  `<div style="height:${maxH + 2}px; border-bottom:1px solid #0f172a; margin-bottom:4px; max-width:${width}px; margin-left:auto; display:flex; align-items:flex-end; justify-content:center;"><img src="${esc(controllerSignUrl())}" alt="Controller Signature" style="max-height:${maxH}px; max-width:115px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;" /></div>`;
const esc = (v) => UIComponents.escapeHtml(v == null ? '' : String(v));

function fmtTime12(hhmm) {
  if (!hhmm) return '—';
  const [hStr, mStr = '00'] = String(hhmm).split(':');
  const h = Number(hStr);
  if (Number.isNaN(h)) return String(hhmm);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${String(hr).padStart(2, '0')}:${String(mStr).padStart(2, '0')} ${ampm}`;
}

const QURAN_SYLLABUS_DEFAULT = [
  {
    level: 'Level 1',
    nazira: 'سورة الملك',
    hifz: 'سورة الهُمزة إلى سورة القدر'
  },
  {
    level: 'Level 2',
    nazira: 'سورة الأنعام',
    hifz: 'من سورة الهُمَزة إلى سورة البلد'
  },
  {
    level: 'Level 3',
    nazira: 'سورة الجمعة، المنافقون ، الدخان ( تجوید کے سوالات کے ساتھ)',
    hifz: 'من سورة الواقعة، الملك، الفيل سے الضحٰی تک'
  },
  {
    level: 'Level 4',
    nazira: 'سورة الكهف',
    hifz: 'سورة النبأ ، النازعات، عبس'
  },
  {
    level: 'Level 5',
    nazira: 'سورة الكهف',
    hifz: 'سورة يس، الواقعة، الملك'
  }
];

export class QuranExamModule {
  static _container = null;
  static _halls = [];
  static _evals = [];
  static _students = [];
  static _staff = [];
  static _timetable = [];
  static _invigilators = [];
  static _selectedHallId = '';
  static _search = '';
  static _statusFilter = 'all';

  static _isAdmin() {
    const u = authService.getCurrentUser() || {};
    return Boolean(u.isSuperAdmin || ['super_admin', 'admin', 'principal', 'academic_director', 'deputy_director', 'coordinator'].includes(String(u.role || '').toLowerCase()));
  }

  static _normalizeName(name) {
    if (typeof name !== 'string') return name;
    if (/^\s*c\.?\s*m\.?\s*basith\s*$/i.test(name)) return 'BASITH ADANY';
    return name;
  }

  static _resolveHallInvigilator(hall) {
    if (!hall) return null;
    if (hall.invigilatorName) {
      return { id: hall.invigilatorId || '', name: this._normalizeName(hall.invigilatorName) };
    }
    const hCode = String(hall.hallCode || '').trim().toUpperCase();
    const hDate = String(hall.examDate || '').slice(0, 10);
    const list = this._invigilators || [];
    const matchByHall = (iv, checkDate) => {
      const ivDate = String(iv.examDate || iv.exam_date || '').slice(0, 10);
      if (checkDate && hDate && ivDate && ivDate !== hDate) return false;
      const ivHallId = String(iv.hallId || iv.hall_id || '').trim();
      if (hall.id && ivHallId === hall.id) return true;
      if (hCode && ivHallId.toLowerCase() === `hall_${hCode.toLowerCase()}`) return true;
      if (hCode) {
        const m = String(iv.hallName || iv.hall_name || '').match(/\b(H\d+)\b/i);
        if (m && m[1].toUpperCase() === hCode) return true;
      }
      return false;
    };
    const found = list.find((iv) => matchByHall(iv, true)) || list.find((iv) => matchByHall(iv, false));
    if (found && (found.staffName || found.staff_name)) {
      return { id: found.staffId || found.staff_id || '', name: this._normalizeName(found.staffName || found.staff_name) };
    }
    return null;
  }

  static _canEvaluateHall(hall) {
    if (this._isAdmin()) return true;
    const u = authService.getCurrentUser() || {};
    const role = String(u.role || '').toLowerCase();
    if (!hall) return false;
    const inv = this._resolveHallInvigilator(hall);
    if (inv?.id && u.id && inv.id === u.id) return true;
    if (inv?.name && u.name && inv.name.trim().toLowerCase() === u.name.trim().toLowerCase()) return true;
    // Allow assigned Finance/accountant invigilators when resolved cleanly; otherwise only unassigned halls for teachers
    if (['teacher', 'mentor', 'boys_mentor'].includes(role) && !inv?.id && !inv?.name) return true;
    return false;
  }

  static _getHallLevels(hall) {
    if (!hall) return [];
    if (Array.isArray(hall.levels)) return hall.levels.map((x) => String(x || '').trim()).filter(Boolean);
    if (typeof hall.levels === 'string') {
      try {
        const parsed = JSON.parse(hall.levels);
        if (Array.isArray(parsed)) return parsed.map((x) => String(x || '').trim()).filter(Boolean);
      } catch (_) {}
      return hall.levels.split(',').map((x) => x.trim()).filter(Boolean);
    }
    return [];
  }

  static _getHallStudents(hall) {
    const lvSet = new Set(this._getHallLevels(hall).map((l) => l.toLowerCase()));
    if (!lvSet.size) return [];
    return this._students
      .filter((s) => lvSet.has(String(s.level || '').trim().toLowerCase()))
      .sort((a, b) => {
        const lvCmp = String(a.level || '').localeCompare(String(b.level || ''), undefined, { numeric: true });
        if (lvCmp !== 0) return lvCmp;
        return String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true });
      });
  }

  static _getEval(hallId, studentId) {
    return this._evals.find((e) => e.hallId === hallId && e.studentId === studentId) || null;
  }

  static async render(container, ctx = {}) {
    this._container = container;
    this._students = Array.isArray(ctx.students) ? ctx.students : [];
    this._staff = Array.isArray(ctx.staff) ? ctx.staff : [];
    this._timetable = Array.isArray(ctx.timetable) ? ctx.timetable : [];

    let rawHalls = [];
    let rawEvals = [];
    let rawInv = [];
    try {
      [rawHalls, rawEvals, rawInv] = await Promise.all([
        dbService.select('quran_exam_halls').catch(() => []),
        dbService.select('quran_exam_evaluations').catch(() => []),
        Array.isArray(ctx.invigilators)
          ? Promise.resolve(ctx.invigilators)
          : dbService.select('exam_invigilators').catch(() => [])
      ]);
    } catch (err) {
      console.warn('Quran exam load error:', err);
    }

    const activeSchoolId = institutionService.getActiveSchoolId();
    // Strict campus scope: records without schoolId belong strictly to TGCIS-MAJHIKHANDA ('tgcis')
    const matchSchool = (r) => {
      const rowSid = String(r?.schoolId || r?.school_id || 'tgcis').toLowerCase();
      if (!activeSchoolId || activeSchoolId === 'all') return true;
      return rowSid === String(activeSchoolId).toLowerCase();
    };

    this._halls = (rawHalls || []).filter(matchSchool).sort((a, b) =>
      String(a.hallCode || '').localeCompare(String(b.hallCode || ''), undefined, { numeric: true })
    );
    this._evals = (rawEvals || []).filter(matchSchool);
    this._invigilators = (rawInv || []).filter(matchSchool);

    // For non-admin Finance/exam-fee-only users scanning a Quran Score Sheet QR, restrict strictly to their own assigned hall(s)
    const curUser = authService.getCurrentUser() || {};
    const curRole = String(curUser.role || '').toLowerCase();
    const isRestrictedInvig = !this._isAdmin() && ['finance', 'accountant'].includes(curRole);
    const matchesCurrentUser = (h) => {
      const inv = this._resolveHallInvigilator(h);
      if (!inv) return false;
      if (inv.id && curUser.id && String(inv.id) === String(curUser.id)) return true;
      if (inv.name && curUser.name && String(inv.name).trim().toLowerCase() === String(curUser.name).trim().toLowerCase()) return true;
      return false;
    };
    if (isRestrictedInvig) {
      this._halls = this._halls.filter(matchesCurrentUser);
    }

    if (!this._selectedHallId || !this._halls.some((h) => h.id === this._selectedHallId)) {
      this._selectedHallId = this._halls[0]?.id || '';
    }
    // Deep-link support from Score Sheet QR: #/examinations/quran?hall=H1 (or hall ID)
    let qrDeniedHall = '';
    try {
      const hashStr = String(window.location.hash || '');
      const qIdx = hashStr.indexOf('?');
      if (qIdx !== -1) {
        const hallParam = new URLSearchParams(hashStr.slice(qIdx + 1)).get('hall');
        if (hallParam) {
          const needle = hallParam.trim().toLowerCase();
          const matched = this._halls.find((h) =>
            String(h.id || '').toLowerCase() === needle ||
            String(h.hallCode || '').trim().toLowerCase() === needle
          );
          if (matched) this._selectedHallId = matched.id;
          else if (isRestrictedInvig) qrDeniedHall = hallParam.trim().toUpperCase();
        }
      }
    } catch (_) {}
    if (qrDeniedHall && !this._halls.length) {
      container.innerHTML = `<div class="card" style="text-align:center; padding:32px 20px;"><h3 style="margin:0 0 6px;">Hall ${esc(qrDeniedHall)} Not Assigned</h3><p style="color:var(--text-muted); margin:0;">You are not assigned as the invigilator for this Quran &amp; Hifz hall.</p></div>`;
      return;
    }

    const activeHall = this._halls.find((h) => h.id === this._selectedHallId) || null;
    const hallStudents = activeHall ? this._getHallStudents(activeHall) : [];
    const evalStats = (h) => {
      const list = this._getHallStudents(h);
      let completed = 0; let called = 0; let absent = 0;
      list.forEach((s) => {
        const ev = this._getEval(h.id, s.id);
        if (ev?.status === 'completed') completed++;
        else if (ev?.status === 'called') called++;
        else if (ev?.status === 'absent') absent++;
      });
      return { total: list.length, completed, called, absent, waiting: Math.max(0, list.length - completed - called - absent) };
    };

    const activeStats = activeHall ? evalStats(activeHall) : { total: 0, completed: 0, called: 0, absent: 0, waiting: 0 };
    const activeCandidate = activeHall
      ? hallStudents.find((s) => this._getEval(activeHall.id, s.id)?.status === 'called') || null
      : null;
    const nextWaiting = activeHall
      ? hallStudents.find((s) => {
          const ev = this._getEval(activeHall.id, s.id);
          return !ev || ev.status === 'waiting';
        }) || null
      : null;

    const q = this._search.trim().toLowerCase();
    const filteredStudents = hallStudents.filter((s) => {
      const ev = activeHall ? this._getEval(activeHall.id, s.id) : null;
      const st = ev?.status || 'waiting';
      if (this._statusFilter !== 'all' && st !== this._statusFilter) return false;
      if (!q) return true;
      return [s.fullName, s.admissionNo, s.level].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const isAdmin = this._isAdmin();
    const canEval = this._canEvaluateHall(activeHall);

    container.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <!-- Header & Actions -->
        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">Quran &amp; Hifz Oral Examination Halls</h3>
                <p class="card-desc" style="margin-top:2px;">All students of each level sit together in their assigned hall (e.g. Level 4 &amp; Level 5 combined in H4). The hall invigilator calls students one by one to check Recitation &amp; Hifz marks.</p>
              </div>
              <div class="ind-roster-controls">
                ${isAdmin ? `<button type="button" class="btn btn-primary btn-sm" id="btn-qh-add"><i data-lucide="plus"></i> Add Hall</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" id="btn-qh-print-syllabus" style="color:#1A659F; border-color:#93c5fd; font-weight:700;" title="Print A4 Notice Board Poster with Quran &amp; Hifz Syllabus for Levels 1–5"><i data-lucide="file-text"></i> Syllabus Notice (A4)</button>
                ${this._halls.length ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-qh-print-door-stickers" title="Download A5 Hall Name Door Stickers with Level and Student Count"><i data-lucide="door-open"></i> Hall Door Stickers (A5)</button>` : ''}
                ${this._halls.length ? `<button type="button" class="btn btn-primary btn-sm" id="btn-qh-print-all" title="Print Notice Sheets, Sign Sheets, Score Sheets & Envelope Stickers for all halls in one PDF"><i data-lucide="package-check"></i> Print All Essentials</button>` : ''}
                ${activeHall ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-qh-print-sheet"><i data-lucide="printer"></i> Score Sheet PDF</button>` : ''}
                ${activeHall ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-qh-print-sign"><i data-lucide="pen-line"></i> Sign Sheet (A4)</button>` : ''}
                ${activeHall ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-qh-print-notice"><i data-lucide="layout-list"></i> Notice Sheet PDF</button>` : ''}
                ${activeHall ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-qh-print-envelope" title="A5 Envelope Sticker for selected hall"><i data-lucide="tag"></i> Envelope Sticker (A5)</button>` : ''}
                ${this._halls.length ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-qh-print-envelope-all" title="Download all Quran hall envelopes packed 2 per A4 sheet"><i data-lucide="tags"></i> All Envelopes (2/A4)</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" id="btn-qh-export-csv"><i data-lucide="download"></i> Export CSV</button>
              </div>
            </div>
          </div>

          <!-- Hall Selector Cards -->
          <div class="qh-halls-grid">
            ${this._halls.length ? this._halls.map((h) => {
              const st = evalStats(h);
              const lvs = this._getHallLevels(h);
              const isSel = h.id === this._selectedHallId;
              const pct = st.total ? Math.round((st.completed / st.total) * 100) : 0;
              return `
                <div class="qh-hall-card ${isSel ? 'is-selected' : ''}" data-id="${esc(h.id)}">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <div style="min-width:0;">
                      <span class="badge ${isSel ? 'badge-info' : 'badge-secondary'}" style="font-size:0.7rem; font-weight:800;">${esc(h.hallCode)}</span>
                      <div class="qh-hall-title">${esc(h.hallName)}</div>
                    </div>
                    ${isAdmin ? `
                      <div style="display:flex; gap:4px; flex-shrink:0;">
                        <button type="button" class="tms-table-action-btn btn-qh-edit" data-id="${esc(h.id)}" title="Edit Hall"><i data-lucide="pencil" style="width:13px;height:13px;"></i></button>
                        <button type="button" class="tms-table-action-btn btn-qh-del" data-id="${esc(h.id)}" title="Delete Hall" style="color:#ef4444;"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
                      </div>
                    ` : ''}
                  </div>
                  <div style="display:flex; flex-wrap:wrap; gap:4px;">
                    ${lvs.length ? lvs.map((l) => `<span class="qh-level-pill">${esc(l)}</span>`).join('') : '<span style="font-size:0.72rem; color:var(--text-muted);">No levels assigned</span>'}
                  </div>
                  <div style="font-size:0.76rem; color:var(--text-muted); line-height:1.45;">
                    <div style="display:flex; align-items:center; gap:5px;">
                      <i data-lucide="user-check" style="width:12px;height:12px;flex-shrink:0;"></i>
                      <strong style="color:var(--text-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(this._resolveHallInvigilator(h)?.name || 'Unassigned Invigilator')}</strong>
                    </div>
                    ${h.examDate ? `<div style="display:flex; align-items:center; gap:5px; margin-top:2px;"><i data-lucide="calendar" style="width:12px;height:12px;flex-shrink:0;"></i><span>${esc(formatDateDDMMYYYY(h.examDate))} &bull; ${esc(fmtTime12(h.startTime))} – ${esc(fmtTime12(h.endTime))}</span></div>` : ''}
                  </div>
                  <div style="margin-top:auto;">
                    <div style="display:flex; justify-content:space-between; font-size:0.72rem; font-weight:700; margin-bottom:5px;">
                      <span style="color:#10b981;">${st.completed}/${st.total} Checked</span>
                      <span style="color:var(--text-muted);">${st.waiting} Waiting${st.called ? ` • ${st.called} Calling` : ''}</span>
                    </div>
                    <div class="qh-progress-track">
                      <div class="qh-progress-fill" style="width:${pct}%;"></div>
                    </div>
                  </div>
                </div>
              `;
            }).join('') : '<div style="padding:20px; color:var(--text-muted);">No Quran exam halls configured yet. Click "Add Hall" to create one.</div>'}
          </div>
        </div>

        ${activeHall ? `
          <!-- Live Calling Banner & Queue -->
          <div class="qh-live-grid">
            <div class="card qh-calling-card ${activeCandidate ? 'is-active' : ''}">
              <div style="display:flex; align-items:center; gap:12px; min-width:0; flex:1;">
                <div class="qh-calling-avatar">
                  ${activeCandidate?.photo
                    ? `<img src="${esc(activeCandidate.photo)}" style="width:100%;height:100%;object-fit:cover;">`
                    : '<i data-lucide="user" style="width:21px;height:21px;"></i>'}
                </div>
                <div style="min-width:0;">
                  <div style="font-size:0.7rem; font-weight:800; letter-spacing:0.06em; text-transform:uppercase; color:${activeCandidate ? '#10b981' : '#38bdf8'};">
                    ${activeCandidate ? 'Currently Calling / Testing' : 'Ready for Next Student'}
                  </div>
                  <div style="font-size:1.05rem; font-weight:900; color:var(--text-primary); line-height:1.25; margin-top:1px;">
                    ${activeCandidate ? esc(activeCandidate.fullName) : (nextWaiting ? `Next: ${esc(nextWaiting.fullName)}` : 'All Students Evaluated!')}
                  </div>
                  <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">
                    ${activeCandidate
                      ? `${esc(activeCandidate.admissionNo || '')} • ${esc(activeCandidate.level || '')}`
                      : (nextWaiting ? `${esc(nextWaiting.admissionNo || '')} • ${esc(nextWaiting.level || '')}` : `${activeStats.completed}/${activeStats.total} Completed`)}
                  </div>
                </div>
              </div>
              <div class="qh-calling-actions">
                ${activeCandidate && canEval ? `<button type="button" class="btn btn-primary btn-sm" id="btn-qh-eval-active"><i data-lucide="clipboard-check"></i> Enter Recitation &amp; Hifz</button>` : ''}
                ${nextWaiting && canEval ? `<button type="button" class="btn ${activeCandidate ? 'btn-secondary' : 'btn-primary'} btn-sm" id="btn-qh-call-next"><i data-lucide="megaphone"></i> ${activeCandidate ? 'Skip / Call Next' : 'Call Next Student'}</button>` : ''}
              </div>
            </div>

            <div class="card qh-stats-strip">
              <div><div class="qh-stat-val">${activeStats.total}</div><div class="qh-stat-lbl">Seated</div></div>
              <div><div class="qh-stat-val" style="color:#f59e0b;">${activeStats.waiting}</div><div class="qh-stat-lbl">Waiting</div></div>
              <div><div class="qh-stat-val" style="color:#10b981;">${activeStats.completed}</div><div class="qh-stat-lbl">Checked</div></div>
              <div><div class="qh-stat-val" style="color:#ef4444;">${activeStats.absent}</div><div class="qh-stat-lbl">Absent</div></div>
            </div>
          </div>

          <!-- Student Call & Marks Table (Desktop) + Zero-Scroll Cards (Mobile) -->
          <div class="card">
            <div class="card-header ind-roster-header">
              <div class="ind-roster-header-inner">
                <div class="ind-roster-heading">
                  <h3 class="card-title">${esc(activeHall.hallCode)} — ${esc(activeHall.hallName)}</h3>
                  <p class="card-desc" style="margin-top:2px;">
                    Invigilator: <strong>${esc(this._resolveHallInvigilator(activeHall)?.name || 'Unassigned')}</strong> &bull;
                    Recitation: <strong>/${Number(activeHall.recitationMax || 50)}</strong> &bull;
                    Hifz: <strong>/${Number(activeHall.hifzMax || 50)}</strong> &bull;
                    Total: <strong>/${Number(activeHall.recitationMax || 50) + Number(activeHall.hifzMax || 50)}</strong>
                  </p>
                </div>
                <div class="ind-roster-controls">
                  <input type="text" class="form-input" id="qh-search" value="${esc(this._search)}" placeholder="Search name or Reg ID..." style="height:38px; max-width:190px; border-radius:10px;">
                  <select class="form-select" id="qh-status-filter" style="height:38px; min-width:130px; border-radius:10px;">
                    <option value="all" ${this._statusFilter === 'all' ? 'selected' : ''}>All Status</option>
                    <option value="waiting" ${this._statusFilter === 'waiting' ? 'selected' : ''}>Waiting</option>
                    <option value="called" ${this._statusFilter === 'called' ? 'selected' : ''}>Calling</option>
                    <option value="completed" ${this._statusFilter === 'completed' ? 'selected' : ''}>Checked</option>
                    <option value="absent" ${this._statusFilter === 'absent' ? 'selected' : ''}>Absent</option>
                  </select>
                </div>
              </div>
            </div>

            <div class="table-responsive qh-table-wrap">
              <table class="tms-table" style="width:100%;">
                <thead>
                  <tr>
                    <th style="width:48px;">#</th>
                    <th>REG ID / LEVEL</th>
                    <th>STUDENT</th>
                    <th>STATUS</th>
                    <th>RECITATION (/${Number(activeHall.recitationMax || 50)})</th>
                    <th>HIFZ (/${Number(activeHall.hifzMax || 50)})</th>
                    <th>TOTAL (/${Number(activeHall.recitationMax || 50) + Number(activeHall.hifzMax || 50)})</th>
                    <th>REMARKS / PORTION</th>
                    <th style="text-align:right;">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredStudents.length ? filteredStudents.map((s, idx) => {
                    const ev = this._getEval(activeHall.id, s.id);
                    const st = ev?.status || 'waiting';
                    const badgeMap = {
                      waiting: ['badge-secondary', 'Waiting'],
                      called: ['badge-info', 'Calling Now'],
                      completed: ['badge-success', 'Checked'],
                      absent: ['badge-danger', 'Absent']
                    };
                    const [bCls, bLbl] = badgeMap[st] || badgeMap.waiting;
                    const recTxt = ev?.recitationMarks !== null && ev?.recitationMarks !== undefined && ev?.recitationMarks !== '' ? Number(ev.recitationMarks) : '—';
                    const hifzTxt = ev?.hifzMarks !== null && ev?.hifzMarks !== undefined && ev?.hifzMarks !== '' ? Number(ev.hifzMarks) : '—';
                    const totTxt = ev?.totalMarks !== null && ev?.totalMarks !== undefined && ev?.totalMarks !== '' ? Number(ev.totalMarks) : '—';
                    const noteBits = [
                      ev?.recitationPortion ? `Rec: ${ev.recitationPortion}` : '',
                      ev?.hifzPortion ? `Hifz: ${ev.hifzPortion}` : '',
                      ev?.remarks || ''
                    ].filter(Boolean).join(' • ');
                    return `
                      <tr class="${st === 'called' ? 'qh-row-calling' : ''}">
                        <td style="font-weight:700; color:var(--text-muted);">${idx + 1}</td>
                        <td>
                          <div class="font-mono qh-reg-id">${esc(s.admissionNo || '—')}</div>
                          <div style="font-size:0.72rem; font-weight:700; color:var(--text-muted);">${esc(s.level || '—')}</div>
                        </td>
                        <td>
                          <div style="display:flex; align-items:center; gap:9px;">
                            <div class="qh-calling-avatar" style="width:32px; height:38px; border-radius:7px;">
                              ${s.photo ? `<img src="${esc(s.photo)}" style="width:100%;height:100%;object-fit:cover;">` : '<i data-lucide="user" style="width:14px;height:14px;"></i>'}
                            </div>
                            <span style="font-weight:700; color:var(--text-primary);">${esc(s.fullName)}</span>
                          </div>
                        </td>
                        <td><span class="badge ${bCls}">${bLbl}</span></td>
                        <td style="font-weight:800;">${esc(recTxt)}</td>
                        <td style="font-weight:800;">${esc(hifzTxt)}</td>
                        <td class="qh-total-cell">${esc(totTxt)}</td>
                        <td style="font-size:0.76rem; color:var(--text-muted); max-width:210px;">${esc(noteBits || '—')}</td>
                        <td style="text-align:right; white-space:nowrap;">
                          ${canEval ? `
                            <div style="display:inline-flex; gap:5px; align-items:center;">
                              ${st !== 'completed' ? `<button type="button" class="btn btn-secondary btn-sm btn-qh-call" data-sid="${esc(s.id)}" title="Call Student"><i data-lucide="megaphone" style="width:13px;height:13px;"></i> Call</button>` : ''}
                              <button type="button" class="btn btn-primary btn-sm btn-qh-eval" data-sid="${esc(s.id)}"><i data-lucide="clipboard-check" style="width:13px;height:13px;"></i> ${st === 'completed' ? 'Edit' : 'Marks'}</button>
                              ${st !== 'absent' ? `<button type="button" class="btn btn-secondary btn-sm btn-qh-absent" data-sid="${esc(s.id)}" title="Mark Absent" style="color:#ef4444; padding:5px 7px;"><i data-lucide="user-x" style="width:13px;height:13px;"></i></button>` : ''}
                            </div>
                          ` : '<span style="font-size:0.74rem; color:var(--text-muted);">Invigilator Only</span>'}
                        </td>
                      </tr>
                    `;
                  }).join('') : '<tr><td colspan="9" style="text-align:center; padding:26px; color:var(--text-muted);">No students found for this hall.</td></tr>'}
                </tbody>
              </table>
            </div>

            <!-- Mobile Zero-Scroll Card List -->
            <div class="qh-mobile-list">
              ${filteredStudents.length ? filteredStudents.map((s, idx) => {
                const ev = this._getEval(activeHall.id, s.id);
                const st = ev?.status || 'waiting';
                const badgeMap = {
                  waiting: ['badge-secondary', 'Waiting'],
                  called: ['badge-info', 'Calling'],
                  completed: ['badge-success', 'Checked'],
                  absent: ['badge-danger', 'Absent']
                };
                const [bCls, bLbl] = badgeMap[st] || badgeMap.waiting;
                const recMax = Number(activeHall.recitationMax || 50);
                const hifzMax = Number(activeHall.hifzMax || 50);
                const recTxt = ev?.recitationMarks !== null && ev?.recitationMarks !== undefined && ev?.recitationMarks !== '' ? `${Number(ev.recitationMarks)}/${recMax}` : '—';
                const hifzTxt = ev?.hifzMarks !== null && ev?.hifzMarks !== undefined && ev?.hifzMarks !== '' ? `${Number(ev.hifzMarks)}/${hifzMax}` : '—';
                const totTxt = ev?.totalMarks !== null && ev?.totalMarks !== undefined && ev?.totalMarks !== '' ? `${Number(ev.totalMarks)}/${recMax + hifzMax}` : '—';
                const noteBits = [
                  ev?.recitationPortion ? `Rec: ${ev.recitationPortion}` : '',
                  ev?.hifzPortion ? `Hifz: ${ev.hifzPortion}` : '',
                  ev?.remarks || ''
                ].filter(Boolean).join(' • ');
                return `
                  <div class="qh-mobile-card ${st === 'called' ? 'is-calling' : ''}">
                    <div class="qh-mobile-top">
                      <div class="qh-calling-avatar" style="width:40px; height:48px; border-radius:9px;">
                        ${s.photo ? `<img src="${esc(s.photo)}" style="width:100%;height:100%;object-fit:cover;">` : '<i data-lucide="user" style="width:16px;height:16px;"></i>'}
                      </div>
                      <div style="flex:1; min-width:0;">
                        <div style="font-weight:800; font-size:0.9rem; color:var(--text-primary); line-height:1.25;">#${idx + 1} ${esc(s.fullName)}</div>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:2px;">
                          <span class="font-mono qh-reg-id" style="font-size:0.74rem;">${esc(s.admissionNo || '—')}</span>
                          <span class="qh-level-pill" style="font-size:0.65rem; padding:1px 7px;">${esc(s.level || '—')}</span>
                        </div>
                      </div>
                      <span class="badge ${bCls}" style="flex-shrink:0;">${bLbl}</span>
                    </div>
                    <div class="qh-mobile-scores">
                      <div class="qh-score-chip">
                        <div class="qh-score-chip-val">${esc(recTxt)}</div>
                        <div class="qh-score-chip-lbl">Recitation</div>
                      </div>
                      <div class="qh-score-chip">
                        <div class="qh-score-chip-val">${esc(hifzTxt)}</div>
                        <div class="qh-score-chip-lbl">Hifz</div>
                      </div>
                      <div class="qh-score-chip">
                        <div class="qh-score-chip-val" style="color:${st === 'completed' ? '#10b981' : 'var(--text-primary)'};">${esc(totTxt)}</div>
                        <div class="qh-score-chip-lbl">Total</div>
                      </div>
                    </div>
                    ${noteBits ? `<div style="font-size:0.74rem; color:var(--text-muted); line-height:1.35;">${esc(noteBits)}</div>` : ''}
                    ${canEval ? `
                      <div class="qh-mobile-actions">
                        ${st !== 'completed' ? `<button type="button" class="btn btn-secondary btn-sm btn-qh-call" data-sid="${esc(s.id)}"><i data-lucide="megaphone" style="width:13px;height:13px;"></i> Call</button>` : '<div></div>'}
                        <button type="button" class="btn btn-primary btn-sm btn-qh-eval" data-sid="${esc(s.id)}"><i data-lucide="clipboard-check" style="width:13px;height:13px;"></i> ${st === 'completed' ? 'Edit Marks' : 'Marks'}</button>
                        ${st !== 'absent' ? `<button type="button" class="btn btn-secondary btn-sm btn-qh-absent" data-sid="${esc(s.id)}" title="Mark Absent" style="color:#ef4444; width:38px; padding:6px;"><i data-lucide="user-x" style="width:14px;height:14px;"></i></button>` : ''}
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('') : '<div style="text-align:center; padding:24px; color:var(--text-muted);">No students found for this hall.</div>'}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    this._bindEvents(container, activeHall, activeCandidate, nextWaiting);
    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
  }

  static _bindEvents(container, activeHall, activeCandidate, nextWaiting) {
    container.querySelectorAll('.qh-hall-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-qh-edit, .btn-qh-del')) return;
        this._selectedHallId = card.dataset.id;
        this.render(container, { students: this._students, staff: this._staff });
      });
    });

    container.querySelector('#btn-qh-add')?.addEventListener('click', () => this.openHallModal(null));
    container.querySelectorAll('.btn-qh-edit').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const h = this._halls.find((x) => x.id === b.dataset.id);
      if (h) this.openHallModal(h);
    }));
    container.querySelectorAll('.btn-qh-del').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const h = this._halls.find((x) => x.id === b.dataset.id);
      const ok = await UIComponents.confirm({
        title: `Delete ${h?.hallCode || 'Quran Hall'}?`,
        message: 'Remove this Quran & Hifz exam hall configuration? Existing evaluation records will stay unlinked.',
        confirmText: 'Delete Hall',
        icon: 'trash-2'
      });
      if (!ok) return;
      await dbService.delete('quran_exam_halls', b.dataset.id);
      UIComponents.showToast('Quran exam hall deleted.', 'success');
      await this.render(container, { students: this._students, staff: this._staff });
    }));

    container.querySelector('#qh-search')?.addEventListener('input', (e) => {
      this._search = e.target.value;
      const caret = e.target.selectionStart;
      this.render(container, { students: this._students, staff: this._staff }).then(() => {
        const inp = container.querySelector('#qh-search');
        if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (_) {} }
      });
    });
    container.querySelector('#qh-status-filter')?.addEventListener('change', (e) => {
      this._statusFilter = e.target.value;
      this.render(container, { students: this._students, staff: this._staff });
    });

    container.querySelector('#btn-qh-call-next')?.addEventListener('click', async () => {
      if (!activeHall || !nextWaiting) return;
      await this._callStudent(activeHall, nextWaiting);
    });
    container.querySelector('#btn-qh-eval-active')?.addEventListener('click', () => {
      if (activeHall && activeCandidate) this.openEvaluateModal(activeHall, activeCandidate);
    });

    container.querySelectorAll('.btn-qh-call').forEach((b) => b.addEventListener('click', async () => {
      const stu = this._students.find((s) => s.id === b.dataset.sid);
      if (activeHall && stu) await this._callStudent(activeHall, stu);
    }));
    container.querySelectorAll('.btn-qh-eval').forEach((b) => b.addEventListener('click', () => {
      const stu = this._students.find((s) => s.id === b.dataset.sid);
      if (activeHall && stu) this.openEvaluateModal(activeHall, stu);
    }));
    container.querySelectorAll('.btn-qh-absent').forEach((b) => b.addEventListener('click', async () => {
      const stu = this._students.find((s) => s.id === b.dataset.sid);
      if (!activeHall || !stu) return;
      await this._markAbsent(activeHall, stu);
    }));

    container.querySelector('#btn-qh-print-syllabus')?.addEventListener('click', () => {
      this.printSyllabusNotice();
    });
    container.querySelector('#btn-qh-print-door-stickers')?.addEventListener('click', () => {
      this.printHallDoorStickers();
    });
    container.querySelector('#btn-qh-print-all')?.addEventListener('click', () => {
      this.printAllDayEssentials();
    });
    container.querySelector('#btn-qh-print-sheet')?.addEventListener('click', () => {
      if (activeHall) this.printHallScoreSheet(activeHall);
    });
    container.querySelector('#btn-qh-print-sign')?.addEventListener('click', () => {
      if (activeHall) this.printHallSignSheet(activeHall);
    });
    container.querySelector('#btn-qh-print-notice')?.addEventListener('click', () => {
      if (activeHall) this.printHallNoticeSheet(activeHall);
    });
    container.querySelector('#btn-qh-print-envelope')?.addEventListener('click', () => {
      if (activeHall) this.printHallEnvelopeSticker(activeHall);
    });
    container.querySelector('#btn-qh-print-envelope-all')?.addEventListener('click', () => {
      this.printAllHallEnvelopesA4();
    });
    container.querySelector('#btn-qh-export-csv')?.addEventListener('click', () => {
      const rows = [];
      this._halls.forEach((h) => {
        this._getHallStudents(h).forEach((s) => {
          const ev = this._getEval(h.id, s.id);
          rows.push([
            h.hallCode, h.hallName, this._resolveHallInvigilator(h)?.name || '',
            s.admissionNo || '', s.fullName || '', s.level || '',
            ev?.status || 'waiting',
            ev?.recitationMarks ?? '', Number(h.recitationMax || 50), ev?.recitationPortion || '',
            ev?.hifzMarks ?? '', Number(h.hifzMax || 50), ev?.hifzPortion || '',
            ev?.totalMarks ?? '', Number(h.recitationMax || 50) + Number(h.hifzMax || 50),
            ev?.remarks || '', ev?.evaluatedBy || ''
          ]);
        });
      });
      downloadCsv(`TGCIS-Quran-Hifz-Exam-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Hall Code', 'Hall Name', 'Invigilator', 'Reg ID', 'Student Name', 'Level', 'Status', 'Recitation Marks', 'Recitation Max', 'Recitation Portion', 'Hifz Marks', 'Hifz Max', 'Hifz Portion', 'Total', 'Total Max', 'Remarks', 'Evaluated By'],
        ...rows
      ]);
    });
  }

  static async _callStudent(hall, student) {
    const user = authService.getCurrentUser() || {};
    const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
    const nowIso = new Date().toISOString();

    // Reset any previously 'called' student in this hall back to 'waiting'
    const prevCalled = this._evals.filter((e) => e.hallId === hall.id && e.status === 'called' && e.studentId !== student.id);
    for (const prev of prevCalled) {
      await dbService.upsert('quran_exam_evaluations', { ...prev, status: 'waiting', updatedAt: nowIso });
    }

    const existing = this._getEval(hall.id, student.id);
    const id = existing?.id || `qe_${hall.id}_${student.id}`;
    await dbService.upsert('quran_exam_evaluations', {
      ...(existing || {}),
      id,
      schoolId,
      term: hall.term || 'CIS FINAL EXAMINATION, JAN - 2027',
      hallId: hall.id,
      studentId: student.id,
      admissionNo: student.admissionNo || '',
      studentName: student.fullName || '',
      level: student.level || '',
      status: 'called',
      calledAt: nowIso,
      recitationMax: Number(hall.recitationMax || 50),
      hifzMax: Number(hall.hifzMax || 50),
      totalMax: Number(hall.recitationMax || 50) + Number(hall.hifzMax || 50),
      evaluatedBy: user.name || 'Invigilator',
      evaluatedById: user.id || '',
      updatedAt: nowIso
    });
    UIComponents.showToast(`Calling: ${student.fullName} (${student.admissionNo || ''})`, 'info');
    await this.render(this._container, { students: this._students, staff: this._staff });
  }

  static async _markAbsent(hall, student) {
    const user = authService.getCurrentUser() || {};
    const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
    const nowIso = new Date().toISOString();
    const existing = this._getEval(hall.id, student.id);
    const id = existing?.id || `qe_${hall.id}_${student.id}`;
    await dbService.upsert('quran_exam_evaluations', {
      ...(existing || {}),
      id,
      schoolId,
      term: hall.term || 'CIS FINAL EXAMINATION, JAN - 2027',
      hallId: hall.id,
      studentId: student.id,
      admissionNo: student.admissionNo || '',
      studentName: student.fullName || '',
      level: student.level || '',
      status: 'absent',
      recitationMarks: 0,
      hifzMarks: 0,
      totalMarks: 0,
      recitationMax: Number(hall.recitationMax || 50),
      hifzMax: Number(hall.hifzMax || 50),
      totalMax: Number(hall.recitationMax || 50) + Number(hall.hifzMax || 50),
      evaluatedBy: user.name || 'Invigilator',
      evaluatedById: user.id || '',
      updatedAt: nowIso
    });
    UIComponents.showToast(`${student.fullName} marked Absent.`, 'warning');
    await this.render(this._container, { students: this._students, staff: this._staff });
  }

  static openHallModal(hall) {
    const isEdit = Boolean(hall?.id);
    const allLevels = TMS_CONFIG.academic.levels || ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6', 'Level 7', 'Level 8'];
    const curLevels = new Set(this._getHallLevels(hall));

    const bodyHtml = `
      <div class="qh-form-2col">
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Hall Code *</label>
          <input class="form-input font-mono" id="qh-m-code" value="${esc(hall?.hallCode || `H${this._halls.length + 1}`)}" placeholder="e.g. H1">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Hall Name *</label>
          <input class="form-input" id="qh-m-name" value="${esc(hall?.hallName || '')}" placeholder="e.g. Hall H4 - Level 4 & 5">
        </div>
        <div class="form-group" style="grid-column:1/-1; margin:0;">
          <label class="form-label" style="font-weight:700;">Assigned Level(s) * <span style="font-weight:400; color:var(--text-muted); font-size:0.78rem;">(tick multiple to combine levels in one hall)</span></label>
          <div class="qh-modal-box" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(115px, 1fr)); gap:8px; padding:10px;">
            ${allLevels.map((lv) => `
              <label style="display:flex; align-items:center; gap:7px; font-weight:600; font-size:0.84rem; cursor:pointer;">
                <input type="checkbox" class="qh-m-lv" value="${esc(lv)}" ${curLevels.has(lv) ? 'checked' : ''} style="width:16px; height:16px; accent-color:#1A659F;">
                <span>${esc(lv)}</span>
              </label>
            `).join('')}
          </div>
        </div>
        <div class="form-group" style="grid-column:1/-1; margin:0;">
          <label class="form-label" style="font-weight:700;">Assigned Invigilator / Examiner</label>
          <select class="form-select" id="qh-m-inv">
            <option value="">-- Unassigned --</option>
            <option value="__external__" ${(hall?.invigilatorId && String(hall.invigilatorId).startsWith('ext_')) || (!hall?.invigilatorId && hall?.invigilatorName) ? 'selected' : ''}>+ External / Guest Invigilator (Not Staff)</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}" ${hall?.invigilatorId === st.id ? 'selected' : ''}>${esc(st.name)}${st.role ? ` (${esc(st.role)})` : ''}</option>`).join('')}
          </select>
          <div id="qh-m-ext-wrap" style="display:${(hall?.invigilatorId && String(hall.invigilatorId).startsWith('ext_')) || (!hall?.invigilatorId && hall?.invigilatorName) ? 'block' : 'none'}; margin-top:8px;">
            <input class="form-input" id="qh-m-ext-name" value="${esc(((hall?.invigilatorId && String(hall.invigilatorId).startsWith('ext_')) || (!hall?.invigilatorId && hall?.invigilatorName)) ? (hall?.invigilatorName || '') : '')}" placeholder="EXTERNAL EXAMINER FULL NAME" style="text-transform:uppercase;">
          </div>
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Exam Date * <span style="font-weight:400; color:var(--text-muted); font-size:0.74rem;">(Scheduled Dates Only)</span></label>
          ${(() => {
            const dates = Array.from(new Set(this._timetable.map((t) => t.examDate).filter(Boolean))).sort();
            const quranFirst = dates.find((d) => this._timetable.filter((t) => t.examDate === d).every((p) => /(quran|qur'an|hifz)/i.test(String(p.subject || ''))));
            const curDate = (hall?.examDate && dates.includes(hall.examDate)) ? hall.examDate : (quranFirst || dates[0] || hall?.examDate || '');
            if (!dates.length) return `<input type="date" class="form-input" id="qh-m-date" value="${esc(curDate)}">`;
            return `<select class="form-select" id="qh-m-date">
              ${dates.map((d) => {
                const dayRows = this._timetable.filter((t) => t.examDate === d);
                const isQ = dayRows.length && dayRows.every((p) => /(quran|qur'an|hifz)/i.test(String(p.subject || '')));
                const sT = dayRows.map((r) => r.startTime).filter(Boolean).sort()[0] || '';
                const eT = dayRows.map((r) => r.endTime).filter(Boolean).sort().slice(-1)[0] || '';
                return `<option value="${esc(d)}" ${d === curDate ? 'selected' : ''}>${esc(formatDateDDMMYYYY(d))}${isQ ? ' [Quran]' : ''}${sT ? ` (${esc(fmtTime12(sT))} – ${esc(fmtTime12(eT))})` : ''}</option>`;
              }).join('')}
            </select>`;
          })()}
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Exam Term / Season</label>
          <input class="form-input" id="qh-m-term" value="${esc(hall?.term || 'CIS FINAL EXAMINATION, JAN - 2027')}">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Start Time <span style="font-weight:400; color:var(--text-muted); font-size:0.74rem;">(Auto-fetched)</span></label>
          <input type="time" class="form-input" id="qh-m-start" value="${esc(hall?.startTime || '07:00')}" readonly>
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">End Time <span style="font-weight:400; color:var(--text-muted); font-size:0.74rem;">(Auto-fetched)</span></label>
          <input type="time" class="form-input" id="qh-m-end" value="${esc(hall?.endTime || '09:00')}" readonly>
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Recitation Max Marks</label>
          <input type="number" class="form-input" id="qh-m-recmax" min="1" value="${Number(hall?.recitationMax || 50)}">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Hifz Max Marks</label>
          <input type="number" class="form-input" id="qh-m-hifzmax" min="1" value="${Number(hall?.hifzMax || 50)}">
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: isEdit ? `Edit Quran Exam Hall — ${hall.hallCode}` : 'Add Quran & Hifz Exam Hall',
      bodyHtml,
      maxWidth: '580px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-qh-m-save">${isEdit ? 'Save Changes' : 'Create Hall'}</button>
      `
    });

    document.getElementById('qh-m-inv')?.addEventListener('change', (e) => {
      const ew = document.getElementById('qh-m-ext-wrap');
      if (ew) ew.style.display = e.target.value === '__external__' ? 'block' : 'none';
    });

    const syncScheduleForDate = (dateVal) => {
      if (!dateVal || !this._timetable.length) return;
      const rows = this._timetable.filter((t) => t.examDate === dateVal);
      if (!rows.length) return;
      const starts = rows.map((r) => r.startTime).filter(Boolean).sort();
      const ends = rows.map((r) => r.endTime).filter(Boolean).sort();
      const term = rows.find((r) => r.term)?.term;
      const sEl = document.getElementById('qh-m-start');
      const eEl = document.getElementById('qh-m-end');
      const tEl = document.getElementById('qh-m-term');
      if (sEl && starts[0]) sEl.value = starts[0];
      if (eEl && ends.length) eEl.value = ends[ends.length - 1];
      if (tEl && term) tEl.value = term;
    };
    document.getElementById('qh-m-date')?.addEventListener('change', (e) => syncScheduleForDate(e.target.value));
    const initDateVal = document.getElementById('qh-m-date')?.value;
    if (initDateVal) syncScheduleForDate(initDateVal);

    document.getElementById('btn-qh-m-save')?.addEventListener('click', async () => {
      const hallCode = document.getElementById('qh-m-code')?.value.trim().toUpperCase();
      const hallName = document.getElementById('qh-m-name')?.value.trim();
      const levels = Array.from(document.querySelectorAll('.qh-m-lv:checked')).map((el) => el.value);
      if (!hallCode || !hallName || !levels.length) {
        UIComponents.showToast('Please enter Hall Code, Hall Name, and pick at least one level.', 'warning');
        return;
      }
      const rawInv = document.getElementById('qh-m-inv')?.value || null;
      let invId = null;
      let invName = null;
      if (rawInv === '__external__') {
        invName = (document.getElementById('qh-m-ext-name')?.value || '').trim().toUpperCase();
        if (!invName) {
          UIComponents.showToast('Please enter the external invigilator name.', 'warning');
          return;
        }
        invId = (hall?.invigilatorId && String(hall.invigilatorId).startsWith('ext_')) ? hall.invigilatorId : `ext_${Date.now().toString(36)}`;
      } else if (rawInv) {
        const invObj = this._staff.find((x) => x.id === rawInv);
        invId = rawInv;
        invName = invObj?.name || null;
      }
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      const id = hall?.id || `qh_${hallCode.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${Date.now().toString(36).slice(-4)}`;

      await dbService.upsert('quran_exam_halls', {
        id,
        schoolId,
        hallCode,
        hallName,
        levels,
        invigilatorId: invId,
        invigilatorName: invName,
        examDate: document.getElementById('qh-m-date')?.value || null,
        term: document.getElementById('qh-m-term')?.value.trim() || 'CIS FINAL EXAMINATION, JAN - 2027',
        startTime: document.getElementById('qh-m-start')?.value || '09:00',
        endTime: document.getElementById('qh-m-end')?.value || '12:00',
        recitationMax: Math.max(1, Number(document.getElementById('qh-m-recmax')?.value || 50)),
        hifzMax: Math.max(1, Number(document.getElementById('qh-m-hifzmax')?.value || 50)),
        updatedAt: new Date().toISOString()
      });

      this._selectedHallId = id;
      UIComponents.closeModal();
      UIComponents.showToast(`${hallCode} saved (${levels.join(', ')}).`, 'success');
      await this.render(this._container, { students: this._students, staff: this._staff });
    });
    UIComponents.refreshIcons();
  }

  static openEvaluateModal(hall, student) {
    const ev = this._getEval(hall.id, student.id);
    const recMax = Number(hall.recitationMax || 50);
    const hifzMax = Number(hall.hifzMax || 50);
    const totMax = recMax + hifzMax;
    const recVal = ev?.recitationMarks ?? '';
    const hifzVal = ev?.hifzMarks ?? '';
    const initTotal = (recVal !== '' || hifzVal !== '') ? (Number(recVal || 0) + Number(hifzVal || 0)) : '—';

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div class="qh-modal-hero">
          <div class="qh-calling-avatar" style="width:48px; height:58px; border-radius:8px;">
            ${student.photo ? `<img src="${esc(student.photo)}" style="width:100%;height:100%;object-fit:cover;">` : '<i data-lucide="user" style="width:20px;height:20px;"></i>'}
          </div>
          <div style="flex:1; min-width:0;">
            <div style="font-size:1.05rem; font-weight:900; color:var(--text-primary);">${esc(student.fullName)}</div>
            <div style="font-size:0.8rem; color:var(--text-secondary);">Reg ID: <strong class="qh-reg-id">${esc(student.admissionNo || '—')}</strong> &bull; <strong>${esc(student.level || '—')}</strong> &bull; Hall: <strong>${esc(hall.hallCode)}</strong></div>
          </div>
          <div style="text-align:right; flex-shrink:0;">
            <div style="font-size:0.68rem; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Live Total</div>
            <div id="qev-total-display" class="qh-modal-total">${initTotal} / ${totMax}</div>
          </div>
        </div>

        <div class="qh-modal-box">
          <div style="font-size:0.75rem; font-weight:800; color:#38bdf8; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:8px;">Recitation (Tilawat &amp; Tajweed)</div>
          <div class="qh-eval-2col">
            <div class="form-group" style="margin:0;">
              <label class="form-label">Marks (0–${recMax}) *</label>
              <input type="number" class="form-input" id="qev-rec-marks" min="0" max="${recMax}" step="0.5" value="${esc(recVal)}" placeholder="0">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">Surah / Ayah Portion</label>
              <input class="form-input" id="qev-rec-portion" value="${esc(ev?.recitationPortion || '')}" placeholder="e.g. Surah Al-Baqarah 1–20">
            </div>
          </div>
          <div class="form-group" style="margin:8px 0 0;">
            <label class="form-label">Tajweed / Pronunciation Notes</label>
            <input class="form-input" id="qev-tajweed" value="${esc(ev?.tajweedNotes || '')}" placeholder="e.g. Good makharij, revise madd rules">
          </div>
        </div>

        <div class="qh-modal-box">
          <div style="font-size:0.75rem; font-weight:800; color:#10b981; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:8px;">Hifz (Memorization)</div>
          <div class="qh-eval-2col">
            <div class="form-group" style="margin:0;">
              <label class="form-label">Marks (0–${hifzMax}) *</label>
              <input type="number" class="form-input" id="qev-hifz-marks" min="0" max="${hifzMax}" step="0.5" value="${esc(hifzVal)}" placeholder="0">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">Hifz Juz / Surah Portion</label>
              <input class="form-input" id="qev-hifz-portion" value="${esc(ev?.hifzPortion || '')}" placeholder="e.g. Juz 30 (Amma) / Surah Yaseen">
            </div>
          </div>
        </div>

        <div class="form-group" style="margin:0;">
          <label class="form-label">Overall Remarks</label>
          <input class="form-input" id="qev-remarks" value="${esc(ev?.remarks || '')}" placeholder="e.g. Excellent fluency / Needs revision">
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Quran & Hifz Evaluation — ${student.fullName}`,
      bodyHtml,
      maxWidth: '580px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-secondary" id="btn-qev-save" style="border-color:#bfdbfe; color:#1A659F;"><i data-lucide="save"></i> Save Marks</button>
        <button type="button" class="btn btn-primary" id="btn-qev-save-next"><i data-lucide="arrow-right"></i> Save &amp; Call Next</button>
      `
    });

    const updateLiveTotal = () => {
      const r = Number(document.getElementById('qev-rec-marks')?.value || 0);
      const h = Number(document.getElementById('qev-hifz-marks')?.value || 0);
      const el = document.getElementById('qev-total-display');
      if (el) el.textContent = `${Math.round((r + h) * 100) / 100} / ${totMax}`;
    };
    document.getElementById('qev-rec-marks')?.addEventListener('input', updateLiveTotal);
    document.getElementById('qev-hifz-marks')?.addEventListener('input', updateLiveTotal);

    const doSave = async (callNext) => {
      const recRaw = document.getElementById('qev-rec-marks')?.value;
      const hifzRaw = document.getElementById('qev-hifz-marks')?.value;
      const recMarks = Math.min(recMax, Math.max(0, Number(recRaw || 0)));
      const hifzMarks = Math.min(hifzMax, Math.max(0, Number(hifzRaw || 0)));
      const totalMarks = Math.round((recMarks + hifzMarks) * 100) / 100;
      const user = authService.getCurrentUser() || {};
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      const nowIso = new Date().toISOString();
      const id = ev?.id || `qe_${hall.id}_${student.id}`;

      const record = {
        ...(ev || {}),
        id,
        schoolId,
        term: hall.term || 'CIS FINAL EXAMINATION, JAN - 2027',
        hallId: hall.id,
        studentId: student.id,
        admissionNo: student.admissionNo || '',
        studentName: student.fullName || '',
        level: student.level || '',
        status: 'completed',
        completedAt: nowIso,
        recitationMarks: recMarks,
        recitationMax: recMax,
        recitationPortion: document.getElementById('qev-rec-portion')?.value.trim() || null,
        tajweedNotes: document.getElementById('qev-tajweed')?.value.trim() || null,
        hifzMarks,
        hifzMax,
        hifzPortion: document.getElementById('qev-hifz-portion')?.value.trim() || null,
        totalMarks,
        totalMax: totMax,
        remarks: document.getElementById('qev-remarks')?.value.trim() || null,
        evaluatedBy: user.name || 'Invigilator',
        evaluatedById: user.id || '',
        updatedAt: nowIso
      };

      await dbService.upsert('quran_exam_evaluations', record);
      const existingIdx = this._evals.findIndex((x) => x.id === id);
      if (existingIdx >= 0) this._evals[existingIdx] = record;
      else this._evals.push(record);

      UIComponents.closeModal();
      UIComponents.showToast(`Saved ${student.fullName}: ${totalMarks}/${totMax}`, 'success');

      if (callNext) {
        const list = this._getHallStudents(hall);
        const nxt = list.find((s) => {
          if (s.id === student.id) return false;
          const e = this._getEval(hall.id, s.id);
          return !e || e.status === 'waiting';
        });
        if (nxt) {
          await this._callStudent(hall, nxt);
          this.openEvaluateModal(hall, nxt);
          return;
        }
        UIComponents.showToast(`All students in ${hall.hallCode} have been evaluated!`, 'success');
      }
      await this.render(this._container, { students: this._students, staff: this._staff });
    };

    document.getElementById('btn-qev-save')?.addEventListener('click', () => doSave(false));
    document.getElementById('btn-qev-save-next')?.addEventListener('click', () => doSave(true));
    UIComponents.refreshIcons();
  }

  static printHallSignSheet(hall) {
    const list = this._getHallStudents(hall);
    const lvs = this._getHallLevels(hall).join(', ');
    const dateStr = hall.examDate ? formatDateDDMMYYYY(hall.examDate) : '—';
    const invName = this._resolveHallInvigilator(hall)?.name || '_______________________';
    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:10px; background:#ffffff;">
        ${renderPdfWatermarkImg(0.036, 280)}
        ${renderPdfBrandHeader({
          compact: true,
          badge: 'Sign Sheet',
          refNo: hall.hallCode,
          date: dateStr,
          docTitle: 'Quran & Hifz Examination Attendance & Signature Sheet',
          docSubtitle: `${hall.term ? `${hall.term} • ` : ''}${hall.hallName} (${hall.hallCode}) • Levels: ${lvs} • Date: ${dateStr} • Time: ${fmtTime12(hall.startTime)} – ${fmtTime12(hall.endTime)} • Total: ${list.length}`
        })}
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:11px;">
          <thead>
            <tr style="background:#eef5fa; color:#0b2239;">
              <th style="border:1px solid #334155; padding:7px 6px; width:44px; text-align:center;">#</th>
              <th style="border:1px solid #334155; padding:7px 8px; width:105px; text-align:left;">Reg ID</th>
              <th style="border:1px solid #334155; padding:7px 8px; text-align:left;">Student Name</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:72px; text-align:center;">Level</th>
              <th style="border:1px solid #334155; padding:7px 6px; width:115px; text-align:center;">Subject</th>
              <th style="border:1px solid #334155; padding:7px 8px; width:145px; text-align:center;">Signature</th>
            </tr>
          </thead>
          <tbody>
            ${list.length ? list.map((s, i) => `
              <tr style="background:${i % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                <td style="border:1px solid #475569; padding:10px 6px; text-align:center; font-weight:800;">${i + 1}</td>
                <td style="border:1px solid #475569; padding:10px 8px; font-weight:700; color:#1A659F;">${esc(s.admissionNo || '—')}</td>
                <td style="border:1px solid #475569; padding:10px 8px; font-weight:700;">${esc(String(s.fullName || '').toUpperCase())}</td>
                <td style="border:1px solid #475569; padding:10px 6px; text-align:center;">${esc(s.level || '—')}</td>
                <td style="border:1px solid #475569; padding:10px 6px; text-align:center; font-size:9.8px; color:#334155;">Quran &amp; Hifz</td>
                <td style="border:1px solid #475569; padding:10px 8px;">&nbsp;</td>
              </tr>
            `).join('') : '<tr><td colspan="6" style="border:1px solid #475569; padding:18px; text-align:center; color:#64748b;">No students in this hall.</td></tr>'}
          </tbody>
        </table>
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; margin-top:34px; font-size:10.5px;">
          <tr>
            <td style="width:45%; vertical-align:bottom;">
              <div style="height:40px; border-bottom:1px solid #0f172a; margin-bottom:4px; max-width:230px;"></div>
              <div><strong>Invigilator / Examiner Signature</strong></div>
              <div style="color:#475569;">${esc(invName)}</div>
            </td>
            <td style="width:45%; vertical-align:bottom; text-align:right;">
              ${renderControllerSignBox(40, 230)}
              <div><strong>Controller of Examinations</strong></div>
              <div style="color:#1A659F; font-weight:800;">${EXAM_CONTROLLER_NAME}</div>
            </td>
          </tr>
        </table>
        ${renderPdfMiniFooter({ refNo: hall.hallCode, note: `Quran & Hifz Attendance & Signature Sheet • ${lvs} • ${dateStr}` })}
      </div>
    `;
    exportPdf(`Quran Exam Sign Sheet — ${hall.hallCode}`, html, {
      filename: `Quran_Sign_Sheet_${hall.hallCode}_${hall.examDate || 'Exam'}`,
      category: 'EXM',
      showHeader: false,
      showFooter: false
    });
  }

  static _getMarksUploadUrl(hall) {
    let origin = 'https://tgcis.clubad.space';
    try {
      if (typeof window !== 'undefined' && window.location?.origin && /^https?:/i.test(window.location.origin)) {
        origin = window.location.origin;
      }
    } catch (_) {}
    const code = encodeURIComponent(hall?.hallCode || hall?.id || '');
    return `${origin}/#/examinations/quran?hall=${code}`;
  }

  static _buildMarksUploadQrStripHtml(hall) {
    const uploadUrl = this._getMarksUploadUrl(hall);
    const shortUrl = uploadUrl.replace(/^https?:\/\//i, '');
    return `
      <div style="margin-top:16px; display:flex; align-items:center; gap:14px; border:1.5px dashed #1A659F; border-radius:9px; padding:9px 14px; background:#f4f8fc; page-break-inside:avoid; break-inside:avoid; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
        <div class="tgcis-qr-box" data-qr="${esc(uploadUrl)}" data-size="220" style="width:74px; height:74px; padding:3px; background:#ffffff; border:1px solid #bfdbfe; border-radius:6px; display:flex; align-items:center; justify-content:center; flex-shrink:0;"></div>
        <div style="flex:1; min-width:0;">
          <div style="font-size:10.5px; font-weight:900; color:#0b2239; letter-spacing:0.04em; text-transform:uppercase;">Scan QR to Upload Marks After Valuation</div>
          <div style="font-size:8.8px; color:#334155; line-height:1.45; margin-top:2px;">
            After completing oral valuation for <strong>${esc(hall.hallCode)}${hall.hallName ? ` (${esc(hall.hallName)})` : ''}</strong>, scan this QR code to open the hall directly in TGCIS ERP and upload Recitation &amp; Hifz marks online.
          </div>
          <div class="font-mono" style="font-size:7.6px; color:#1A659F; font-weight:700; margin-top:3px; word-break:break-all;">${esc(shortUrl)}</div>
        </div>
      </div>
    `;
  }

  static printHallScoreSheet(hall) {
    const list = this._getHallStudents(hall);
    const lvs = this._getHallLevels(hall).join(', ');
    const recMax = Number(hall.recitationMax || 50);
    const hifzMax = Number(hall.hifzMax || 50);
    const totMax = recMax + hifzMax;
    const invScoreName = this._resolveHallInvigilator(hall)?.name || '';
    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a;">
        ${renderPdfWatermarkImg(0.035, 290)}
        ${renderPdfBrandHeader({
          logoSize: 52,
          badge: 'Quran & Hifz',
          refNo: hall.hallCode,
          docTitle: `Quran & Hifz Oral Exam Score Sheet — ${hall.hallName}`,
          docSubtitle: `${hall.term || ''} • Levels: ${lvs} • Invigilator: ${invScoreName || 'Unassigned'}`
        })}
        <div style="display:flex; justify-content:space-between; gap:10px; background:#eef5fa; border:1px solid #bfdbfe; border-radius:6px; padding:6px 10px; margin-bottom:10px; font-size:9.8px;">
          <div><strong>Hall:</strong> ${esc(hall.hallCode)} (${esc(lvs)})</div>
          <div><strong>Date:</strong> ${esc(hall.examDate ? formatDateDDMMYYYY(hall.examDate) : '—')}</div>
          <div><strong>Time:</strong> ${esc(fmtTime12(hall.startTime))} – ${esc(fmtTime12(hall.endTime))}</div>
          <div><strong>Students:</strong> ${list.length}</div>
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:9.5px;">
          <thead>
            <tr style="background:#eef5fa; color:#0b2239;">
              <th style="border:1px solid #64748b; padding:5px 4px; width:30px;">#</th>
              <th style="border:1px solid #64748b; padding:5px 6px; text-align:left; width:82px;">Reg ID</th>
              <th style="border:1px solid #64748b; padding:5px 6px; text-align:left;">Student Name</th>
              <th style="border:1px solid #64748b; padding:5px 5px; width:56px;">Level</th>
              <th style="border:1px solid #64748b; padding:5px 5px; width:70px;">Recitation (/${recMax})</th>
              <th style="border:1px solid #64748b; padding:5px 5px; width:64px;">Hifz (/${hifzMax})</th>
              <th style="border:1px solid #64748b; padding:5px 5px; width:62px;">Total (/${totMax})</th>
              <th style="border:1px solid #64748b; padding:5px 6px; text-align:left; width:120px;">Portion / Remarks</th>
              <th style="border:1px solid #64748b; padding:5px 5px; width:68px;">Sign</th>
            </tr>
          </thead>
          <tbody>
            ${list.length ? list.map((s, i) => {
              const ev = this._getEval(hall.id, s.id);
              const note = ev?.status === 'absent' ? 'ABSENT' : [ev?.recitationPortion, ev?.hifzPortion, ev?.remarks].filter(Boolean).join(' / ');
              return `
                <tr style="background:${i % 2 === 0 ? '#fff' : '#f8fafc'};">
                  <td style="border:1px solid #94a3b8; padding:6px 4px; text-align:center;">${i + 1}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 6px; font-weight:700; color:#1A659F;">${esc(s.admissionNo || '—')}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 6px; font-weight:700;">${esc(String(s.fullName || '').toUpperCase())}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center;">${esc(s.level || '—')}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center; font-weight:700;">${ev?.recitationMarks ?? ''}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center; font-weight:700;">${ev?.hifzMarks ?? ''}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center; font-weight:800;">${ev?.totalMarks ?? ''}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 6px; font-size:8.4px;">${esc(note)}</td>
                  <td style="border:1px solid #94a3b8; padding:6px 5px;">&nbsp;</td>
                </tr>
              `;
            }).join('') : '<tr><td colspan="9" style="border:1px solid #94a3b8; padding:16px; text-align:center; color:#64748b;">No students in this hall.</td></tr>'}
          </tbody>
        </table>
        ${this._buildMarksUploadQrStripHtml(hall)}
        <table style="width:100%; border-collapse:collapse; margin-top:26px; font-size:10px;">
          <tr>
            <td style="width:45%; vertical-align:bottom;">
              <div style="height:40px; border-bottom:1px solid #0f172a; margin-bottom:4px; max-width:220px;"></div>
              <div><strong>Invigilator / Examiner Signature</strong></div>
              <div style="color:#475569;">${esc(this._resolveHallInvigilator(hall)?.name || '_________________________')}</div>
            </td>
            <td style="width:45%; vertical-align:bottom; text-align:right;">
              ${renderControllerSignBox(40, 220)}
              <div><strong>Controller of Examinations</strong></div>
              <div style="color:#1A659F; font-weight:800;">${EXAM_CONTROLLER_NAME}</div>
            </td>
          </tr>
        </table>
        ${renderPdfMiniFooter({ refNo: hall.hallCode, note: `Quran & Hifz Exam Score Sheet • ${lvs}` })}
      </div>
    `;
    exportPdf(`Quran & Hifz Score Sheet — ${hall.hallCode}`, html, {
      filename: `Quran_Hifz_ScoreSheet_${hall.hallCode}`,
      category: 'EXM',
      loadQr: true,
      showHeader: false,
      showFooter: false
    });
  }

  static printSyllabusNotice() {
    const firstHall = this._halls[0] || null;
    const ttQuran = (this._timetable || []).find((p) => /(quran|qur'an|hifz)/i.test(String(p.subject || '')));
    const termName = firstHall?.term || ttQuran?.term || 'CIS FINAL EXAMINATION, JAN - 2027';
    const examDate = firstHall?.examDate || ttQuran?.examDate || '';
    const startTime = firstHall?.startTime || ttQuran?.startTime || '';
    const endTime = firstHall?.endTime || ttQuran?.endTime || '';
    const timeStr = startTime ? `${fmtTime12(startTime)}${endTime ? ` – ${fmtTime12(endTime)}` : ''}` : '';

    // Map each level to its assigned Quran hall code (if configured)
    const hallByLevel = new Map();
    this._halls.forEach((h) => {
      this._getHallLevels(h).forEach((lv) => {
        hallByLevel.set(String(lv).trim().toLowerCase(), h);
      });
    });

    const rowsHtml = QURAN_SYLLABUS_DEFAULT.map((row, idx) => {
      const h = hallByLevel.get(row.level.toLowerCase()) || null;
      const hallBadge = h?.hallCode ? `<div style="margin-top:4px; display:inline-block; font-size:9px; font-weight:800; color:#1A659F; background:#e0f2fe; border:1px solid #bae6fd; border-radius:999px; padding:1px 8px;">Hall ${esc(h.hallCode)}</div>` : '';
      const rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      return `
        <tr style="background:${rowBg}; page-break-inside:avoid;">
          <td style="padding:14px 12px; border:1px solid #cbd5e1; text-align:center; vertical-align:middle; width:16%;">
            <div style="font-size:13.5px; font-weight:900; color:#0b2239; white-space:nowrap;">${esc(row.level)}</div>
            ${hallBadge}
          </td>
          <td style="padding:14px 16px; border:1px solid #cbd5e1; vertical-align:middle; width:42%; text-align:right;" dir="rtl">
            <div class="ar-txt" style="font-size:15.5px; font-weight:700; color:#0b2239; line-height:1.9;">${esc(row.nazira)}</div>
          </td>
          <td style="padding:14px 16px; border:1px solid #cbd5e1; vertical-align:middle; width:42%; text-align:right;" dir="rtl">
            <div class="ar-txt" style="font-size:15.5px; font-weight:700; color:#0b2239; line-height:1.9;">${esc(row.hifz)}</div>
          </td>
        </tr>
      `;
    }).join('');

    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:2px 4px;">
        ${renderPdfWatermarkImg(0.035, 300)}
        ${renderPdfBrandHeader({
          logoSize: 58,
          badge: 'Notice Board',
          refNo: 'QURAN-SYL',
          docTitle: 'Quran & Hifz Oral Examination — Syllabus Notice',
          docSubtitle: termName
        })}

        <div style="text-align:center; background:#eef5fa; border:1.5px solid #1A659F; border-radius:10px; padding:11px 16px; margin:6px 0 16px;">
          <div style="font-size:15px; font-weight:900; color:#0b2239; letter-spacing:0.03em; text-transform:uppercase;">
            Level-Wise Syllabus &amp; Instructions
          </div>
          <div class="ar-txt" style="font-size:14.5px; font-weight:700; color:#1A659F; margin-top:2px;" dir="rtl">
            نصاب برائے امتحانِ قرآنِ مجید (ناظرة وحفظ)
          </div>
          ${(examDate || timeStr) ? `
            <div style="font-size:11px; color:#334155; font-weight:700; margin-top:5px;">
              ${examDate ? `Date: <strong style="color:#0b2239;">${esc(formatDateDDMMYYYY(examDate))}</strong>` : ''}
              ${(examDate && timeStr) ? ' &nbsp;&bull;&nbsp; ' : ''}
              ${timeStr ? `Time: <strong style="color:#0b2239;">${esc(timeStr)}</strong>` : ''}
            </div>
          ` : ''}
        </div>

        <table style="width:100%; border-collapse:collapse; margin-bottom:16px;">
          <thead>
            <tr style="background:#0b2239; color:#ffffff;">
              <th style="padding:11px 10px; border:1px solid #0b2239; text-align:center; font-size:11.5px; font-weight:800; letter-spacing:0.04em; text-transform:uppercase;">
                Level
              </th>
              <th style="padding:11px 14px; border:1px solid #0b2239; text-align:right; font-size:12px; font-weight:800;" dir="rtl">
                <span class="ar-txt" style="font-size:14px;">ناظرة</span>
                <span style="font-size:10px; font-weight:600; color:#bae6fd; margin-right:6px;" dir="ltr">(Recitation / Nazira)</span>
              </th>
              <th style="padding:11px 14px; border:1px solid #0b2239; text-align:right; font-size:12px; font-weight:800;" dir="rtl">
                <span class="ar-txt" style="font-size:14px;">حفظ</span>
                <span style="font-size:10px; font-weight:600; color:#bae6fd; margin-right:6px;" dir="ltr">(Memorization / Hifz)</span>
              </th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div style="border:1px solid #cbd5e1; border-left:4px solid #1A659F; border-radius:8px; padding:11px 14px; background:#f8fafc; margin-bottom:22px;">
          <div style="font-size:11px; font-weight:900; color:#0b2239; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">
            Important Instructions for Candidates
          </div>
          <ol style="margin:0; padding-left:18px; font-size:10.5px; color:#334155; line-height:1.75;">
            <li>All students must be seated in their assigned Quran Exam Hall at least <strong>10 minutes before</strong> the exam begins.</li>
            <li>Students will be called <strong>one by one</strong> by the hall invigilator for <strong>Nazira (Recitation)</strong> and <strong>Hifz (Memorization)</strong> oral evaluation.</li>
            <li><strong>Level 3</strong> candidates must prepare for <strong>Tajweed questions</strong> (<span class="ar-txt" style="font-weight:700;" dir="rtl">تجوید کے سوالات کے ساتھ</span>) during Nazira recitation.</li>
            <li>Maintain strict silence inside the exam hall while waiting for your turn.</li>
            <li>Ensure you bring your own copy of the Holy Quran (Mushaf) if required by the hall examiner.</li>
          </ol>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:26px; page-break-inside:avoid;">
          <div style="font-size:10px; color:#475569; line-height:1.5;">
            <div><strong>Issued For:</strong> Campus Notice Board</div>
            <div><strong>Date Printed:</strong> ${esc(formatDateDDMMYYYY(new Date()))}</div>
          </div>
          <div style="text-align:center; width:220px;">
            ${renderControllerSignBox(40, 200)}
            <div style="font-size:10.5px; font-weight:900; color:#0b2239; letter-spacing:0.03em;">${esc(EXAM_CONTROLLER_NAME)}</div>
            <div style="font-size:9px; font-weight:700; color:#1A659F; text-transform:uppercase; letter-spacing:0.04em;">Controller of Examinations &bull; TGCIS</div>
          </div>
        </div>

        ${renderPdfMiniFooter({ refNo: 'QURAN-SYL', note: 'Quran & Hifz Oral Exam Syllabus Notice • Campus Notice Board Posting', marginTop: '20px' })}
      </div>
    `;

    exportPdf('Quran & Hifz Exam Syllabus Notice', html, {
      filename: 'Quran_Hifz_Syllabus_Notice_Levels_1_to_5',
      category: 'EXM',
      loadArabic: true,
      showHeader: false,
      showFooter: false
    });
  }

  static printHallNoticeSheet(hall) {
    const list = this._getHallStudents(hall);
    const lvs = this._getHallLevels(hall).join(' & ');
    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a;">
        ${renderPdfWatermarkImg(0.035, 290)}
        ${renderPdfBrandHeader({
          logoSize: 54,
          badge: 'Notice Board',
          refNo: hall.hallCode,
          docTitle: `Quran & Hifz Oral Exam — Hall Notice (${hall.hallCode})`,
          docSubtitle: `${hall.term || ''} • ${lvs}`
        })}
        <div style="text-align:center; background:#eef5fa; border:1px solid #bfdbfe; border-radius:8px; padding:10px 14px; margin-bottom:12px;">
          <div style="font-size:18px; font-weight:900; color:#0b2239;">${esc(hall.hallName)}</div>
          <div style="font-size:11px; color:#334155; margin-top:3px;">
            Levels: <strong>${esc(lvs)}</strong> &bull;
            Invigilator: <strong>${esc(this._resolveHallInvigilator(hall)?.name || 'TBA')}</strong> &bull;
            Total Students: <strong>${list.length}</strong>
            ${hall.examDate ? ` &bull; Date: <strong>${esc(formatDateDDMMYYYY(hall.examDate))}</strong>` : ''}
          </div>
          <div style="font-size:9.6px; color:#1A659F; font-weight:700; margin-top:3px;">Students will be called one by one by the Invigilator for Recitation &amp; Hifz check.</div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px;">
          ${list.map((s, i) => `
            <div style="border:1px solid #cbd5e1; border-radius:6px; padding:6px 8px; background:#f8fafc; font-size:9.8px; line-height:1.3;">
              <div style="display:flex; justify-content:space-between; font-weight:800; color:#1A659F;">
                <span>#${i + 1} ${esc(s.admissionNo || '—')}</span>
                <span style="color:#475569; font-size:8.4px;">${esc(s.level || '')}</span>
              </div>
              <div style="font-weight:700; color:#0b2239; margin-top:1px;">${esc(String(s.fullName || '').toUpperCase())}</div>
            </div>
          `).join('')}
        </div>
        ${renderPdfMiniFooter({ refNo: hall.hallCode, note: `Quran & Hifz Notice Board Posting • ${hall.hallCode}`, marginTop: '18px' })}
      </div>
    `;
    exportPdf(`Quran Exam Hall Notice — ${hall.hallCode}`, html, {
      filename: `Quran_Hifz_Notice_${hall.hallCode}`,
      category: 'EXM',
      showHeader: false,
      showFooter: false
    });
  }

  static _buildHallEnvelopeStickerHtml(hall, compact2Up = false) {
    const list = this._getHallStudents(hall);
    const lvs = this._getHallLevels(hall);
    const levelCounts = new Map();
    list.forEach((s) => {
      const k = s.level || 'Unassigned';
      levelCounts.set(k, (levelCounts.get(k) || 0) + 1);
    });
    const countBreakdown = Array.from(levelCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([lv, cnt]) => `${esc(lv)}: <strong>${cnt}</strong>`).join(' &nbsp;&bull;&nbsp; ');
    const invResolved = this._resolveHallInvigilator(hall)?.name || '';

    return `
      <div style="position:relative; overflow:hidden; box-sizing:border-box; height:100%; display:flex; flex-direction:column; justify-content:space-between; padding:${compact2Up ? '2px 4px 1px' : '8px 10px 6px'}; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
        ${renderPdfWatermarkImg(0.035, compact2Up ? 220 : 210)}
        <div style="position:relative; z-index:1;">
          ${renderPdfBrandHeader({
            compact: true,
            logoSize: 44,
            badge: 'Envelope Sticker',
            refNo: `${hall.hallCode}-${hall.examDate || 'QURAN'}`,
            docTitle: 'Quran & Hifz Exam Envelope Label'
          })}
          <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; background:#eef5fa; border:1.5px solid #93c5fd; border-left:5px solid #1A659F; border-radius:8px; padding:11px 16px; margin-top:6px; margin-bottom:14px;">
            <div>
              <div style="font-size:8.8px; font-weight:800; color:#1A659F; letter-spacing:0.06em; text-transform:uppercase;">${esc(hall.term || 'Official Examination')}</div>
              <div style="font-size:22px; font-weight:900; color:#0b2239; line-height:1.18; margin-top:2px;">HALL ${esc(hall.hallCode)} &mdash; ${esc(hall.hallName)}</div>
            </div>
            <div style="text-align:right; flex-shrink:0; font-size:10.5px; line-height:1.45; border-left:1.5px solid #93c5fd; padding-left:14px;">
              <div style="font-weight:900; color:#0b2239; font-size:11.5px;">${esc(hall.examDate ? formatDateDDMMYYYY(hall.examDate) : '—')}</div>
              <div style="color:#334155; font-weight:700;">${esc(fmtTime12(hall.startTime))} – ${esc(fmtTime12(hall.endTime))}</div>
            </div>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:11.8px; margin-bottom:10px;">
            <tr>
              <td style="width:28%; background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:10px 13px;">Total Students</td>
              <td style="border:1px solid #cbd5e1; padding:10px 13px;">
                <strong style="font-size:17px; color:#1A659F;">${list.length}</strong>
                ${countBreakdown ? `<span style="font-size:9.8px; color:#475569; margin-left:8px;">(${countBreakdown})</span>` : ''}
              </td>
            </tr>
            <tr>
              <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:10px 13px;">Level(s) in Hall</td>
              <td style="border:1px solid #cbd5e1; padding:10px 13px; font-weight:800; color:#0b2239;">${esc(lvs.join(', ') || '—')}</td>
            </tr>
            <tr>
              <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:10px 13px;">Exam Subject</td>
              <td style="border:1px solid #cbd5e1; padding:10px 13px; font-weight:800; color:#0b2239;">QURAN &amp; HIFZ ORAL EXAM (Recitation &amp; Hifz)</td>
            </tr>
            <tr>
              <td style="background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:10px 13px;">Invigilator Name</td>
              <td style="border:1px solid #cbd5e1; padding:10px 13px; font-weight:900; font-size:13px; color:#0b2239;">${invResolved ? esc(invResolved) : '________________________________'}</td>
            </tr>
          </table>
        </div>
        <div style="position:relative; z-index:1; margin-top:auto;">
          <table style="width:100%; border-collapse:collapse; border:none; font-size:9.8px; margin-top:10px;">
            <tr>
              <td style="width:40%; border:none; background:transparent; padding:0; vertical-align:bottom;">
                <div style="height:40px; border-bottom:1.3px solid #0f172a; margin-bottom:4px;"></div>
                <div style="font-weight:800; color:#0b2239;">Invigilator's Signature</div>
                <div style="font-size:8.6px; color:#475569; margin-top:1px;">${invResolved ? esc(invResolved) : 'Name: _________________'}</div>
              </td>
              <td style="width:20%; border:none; background:transparent; padding:0; text-align:center; vertical-align:middle;">
                <div style="display:inline-flex; width:58px; height:58px; border:1.3px dashed #94a3b8; border-radius:50%; align-items:center; justify-content:center; color:#64748b; font-size:7px; font-weight:800; text-align:center; line-height:1.2;">SEAL</div>
              </td>
              <td style="width:40%; border:none; background:transparent; padding:0; vertical-align:bottom; text-align:right;">
                <div style="height:42px; border-bottom:1.3px solid #0b2239; margin-bottom:4px; display:flex; align-items:flex-end; justify-content:flex-end;"><img src="${esc(controllerSignUrl())}" alt="Signature" style="max-height:40px; max-width:128px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;" /></div>
                <div style="font-weight:800; color:#0b2239;">Controller of Examinations</div>
                <div style="font-size:8.6px; font-weight:800; color:#1A659F; margin-top:1px;">${EXAM_CONTROLLER_NAME}</div>
              </td>
            </tr>
          </table>
          ${renderPdfMiniFooter({ refNo: hall.hallCode, note: 'Envelope Sticker • Quran & Hifz Exam Packet', marginTop: '10px' })}
        </div>
      </div>
    `;
  }

  static printHallEnvelopeSticker(hall) {
    exportPdf(`Quran Envelope Sticker — ${hall.hallCode}`, this._buildHallEnvelopeStickerHtml(hall), {
      filename: `Quran_Envelope_Sticker_${hall.hallCode}_${hall.examDate || 'Exam'}_A5`,
      category: 'EXM',
      pageSize: 'A5',
      showHeader: false,
      showFooter: false
    });
  }

  static printHallDoorStickers() {
    if (!this._halls.length) {
      UIComponents.showToast('No Quran exam halls configured.', 'warning');
      return;
    }
    const pages = this._halls.map((h, idx) => {
      const list = this._getHallStudents(h);
      const lvs = this._getHallLevels(h);
      const lvLabel = lvs.length ? lvs.join(' & ') : 'ALL LEVELS';
      const isLast = idx === this._halls.length - 1;
      return `
        <div style="box-sizing:border-box; width:100%; height:131mm; max-height:131mm; overflow:hidden; display:flex; align-items:stretch; justify-content:center; ${isLast ? '' : 'page-break-after:always; break-after:page;'} page-break-inside:avoid; break-inside:avoid; padding:0; margin:0; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0b2239; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          <div style="box-sizing:border-box; width:100%; height:100%; display:flex; flex-direction:column; justify-content:space-between; align-items:center; text-align:center; padding:9mm 12mm 8mm; border-radius:6mm; background:linear-gradient(180deg, #eef5fa 0%, #f8fbfe 100%); border:3px solid #1A659F;">
            <div>
              <div style="font-size:10.5px; font-weight:800; color:#1A659F; letter-spacing:0.18em; text-transform:uppercase; margin-bottom:6px;">Quran &amp; Hifz Oral Exam</div>
              <div style="display:inline-block; padding:7px 34px; border-radius:999px; background:#1A659F; color:#ffffff; font-size:23px; font-weight:900; letter-spacing:0.08em; text-transform:uppercase;">
                ${esc(lvLabel)}
              </div>
            </div>
            <div style="margin:auto 0;">
              <div style="font-size:10.5px; font-weight:800; color:#475569; letter-spacing:0.16em; text-transform:uppercase; margin-bottom:4px;">Exam Hall</div>
              <div style="font-size:48px; font-weight:900; color:#0b2239; line-height:1.06; word-break:break-word;">
                ${esc(String(h.hallCode || '').toUpperCase())}
              </div>
              <div style="font-size:20px; font-weight:800; color:#334155; margin-top:4px;">
                ${esc(h.hallName || '')}
              </div>
              <div style="display:inline-block; margin-top:8px; padding:4px 20px; border-radius:999px; background:#0b2239; color:#ffffff; font-size:10.5px; font-weight:800; letter-spacing:0.12em; text-transform:uppercase;">
                TGCIS &bull; QURAN HALL ${esc(String(h.hallCode || '').toUpperCase())}
              </div>
            </div>
            <div style="width:100%; display:grid; grid-template-columns:1fr 1fr; gap:12px; border-top:1.5px dashed #93c5fd; padding-top:10px;">
              <div style="background:#ffffff; border:2px solid #1A659F; border-radius:10px; padding:8px 12px;">
                <div style="font-size:9.5px; font-weight:800; color:#1A659F; letter-spacing:0.1em; text-transform:uppercase;">Total Students</div>
                <div style="font-size:32px; font-weight:900; color:#0b2239; line-height:1.1; margin-top:2px;">${list.length}</div>
              </div>
              <div style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:10px; padding:8px 12px;">
                <div style="font-size:9.5px; font-weight:800; color:#64748b; letter-spacing:0.1em; text-transform:uppercase;">Assigned Level(s)</div>
                <div style="font-size:19px; font-weight:900; color:#1A659F; line-height:1.25; margin-top:6px;">${esc(lvLabel)}</div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    exportPdf('Quran Exam Hall Door Stickers (A5)', pages, {
      filename: `Quran_Hall_Door_Stickers_All_Halls_A5`,
      category: 'EXM',
      pageSize: 'A5',
      orientation: 'landscape',
      showHeader: false,
      showFooter: false,
      showSerialStrip: false
    });
  }

  static printAllHallEnvelopesA4() {
    if (!this._halls.length) {
      UIComponents.showToast('No Quran exam halls configured.', 'warning');
      return;
    }
    const pairs = [];
    for (let i = 0; i < this._halls.length; i += 2) {
      pairs.push(this._halls.slice(i, i + 2));
    }
    const pagesHtml = pairs.map((pair, pIdx) => {
      const isLastPage = pIdx === pairs.length - 1;
      const topHtml = this._buildHallEnvelopeStickerHtml(pair[0], true);
      const botHtml = pair[1] ? this._buildHallEnvelopeStickerHtml(pair[1], true) : '';
      return `
        <div style="display:flex; flex-direction:column; justify-content:space-between; height:270mm; box-sizing:border-box; ${isLastPage ? '' : 'page-break-after:always; break-after:page;'} font-family:'Anek Malayalam',system-ui,sans-serif;">
          <div style="height:130mm; box-sizing:border-box; border:1.5px solid #94a3b8; border-radius:10px; padding:4mm 5mm 3mm; background:#ffffff; page-break-inside:avoid; break-inside:avoid; overflow:hidden;">
            ${topHtml}
          </div>
          <div style="position:relative; height:10mm; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
            <div style="width:100%; border-top:1.5px dashed #94a3b8;"></div>
            <span style="position:absolute; background:#ffffff; padding:0 12px; font-size:7.5px; font-weight:800; letter-spacing:0.14em; color:#64748b; text-transform:uppercase;">Cut Here</span>
          </div>
          ${botHtml ? `
            <div style="height:130mm; box-sizing:border-box; border:1.5px solid #94a3b8; border-radius:10px; padding:4mm 5mm 3mm; background:#ffffff; page-break-inside:avoid; break-inside:avoid; overflow:hidden;">
              ${botHtml}
            </div>
          ` : '<div style="height:130mm;"></div>'}
        </div>
      `;
    }).join('');

    const firstDate = this._halls[0]?.examDate || 'Exam';
    exportPdf(`Quran All Hall Envelopes (2/A4) — ${firstDate}`, pagesHtml, {
      filename: `Quran_Envelope_Stickers_${firstDate}_All_Halls_2perA4`,
      category: 'EXM',
      pageSize: 'A4',
      showHeader: false,
      showFooter: false,
      showSerialStrip: false
    });
  }

  static printAllDayEssentials() {
    if (!this._halls.length) {
      UIComponents.showToast('No Quran exam halls configured.', 'warning');
      return;
    }
    const parts = [];
    this._halls.forEach((hall, hIdx) => {
      const list = this._getHallStudents(hall);
      const lvs = this._getHallLevels(hall);
      const lvsStr = lvs.join(' & ');
      const dateStr = hall.examDate ? formatDateDDMMYYYY(hall.examDate) : '—';
      const recMax = Number(hall.recitationMax || 50);
      const hifzMax = Number(hall.hifzMax || 50);
      const totMax = recMax + hifzMax;
      const invResolved = this._resolveHallInvigilator(hall)?.name || '';
      const invName = invResolved || '_______________________';
      const levelCounts = new Map();
      list.forEach((s) => { const k = s.level || 'Unassigned'; levelCounts.set(k, (levelCounts.get(k) || 0) + 1); });
      const countBreakdown = Array.from(levelCounts.entries()).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([lv, cnt]) => `${esc(lv)}: <strong>${cnt}</strong>`).join(' &nbsp;&bull;&nbsp; ');

      // 1. Notice Sheet
      parts.push(`
        <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:12px;">
          ${renderPdfWatermarkImg(0.035, 280)}
          ${renderPdfBrandHeader({ logoSize: 52, badge: 'Notice Board', refNo: hall.hallCode, docTitle: `Quran & Hifz Oral Exam — Hall Notice (${hall.hallCode})`, docSubtitle: `${hall.term || ''} • ${lvsStr}` })}
          <div style="text-align:center; background:#eef5fa; border:1px solid #bfdbfe; border-radius:8px; padding:10px 14px; margin-bottom:12px;">
            <div style="font-size:18px; font-weight:900; color:#0b2239;">${esc(hall.hallName)}</div>
            <div style="font-size:11px; color:#334155; margin-top:3px;">Levels: <strong>${esc(lvsStr)}</strong> &bull; Invigilator: <strong>${esc(invResolved || 'TBA')}</strong> &bull; Students: <strong>${list.length}</strong> &bull; Date: <strong>${esc(dateStr)}</strong></div>
          </div>
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px;">
            ${list.map((s, i) => `<div style="border:1px solid #cbd5e1; border-radius:6px; padding:6px 8px; background:#f8fafc; font-size:9.8px;"><div style="display:flex; justify-content:space-between; font-weight:800; color:#1A659F;"><span>#${i + 1} ${esc(s.admissionNo || '—')}</span><span style="color:#475569; font-size:8.4px;">${esc(s.level || '')}</span></div><div style="font-weight:700; color:#0b2239;">${esc(String(s.fullName || '').toUpperCase())}</div></div>`).join('')}
          </div>
          ${renderPdfMiniFooter({ refNo: hall.hallCode, note: `Quran Notice Sheet • ${hall.hallCode}`, marginTop: '14px' })}
        </div>`);

      // 2. Sign Sheet
      parts.push(`
        <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:10px;">
          ${renderPdfWatermarkImg(0.036, 280)}
          ${renderPdfBrandHeader({ compact: true, badge: 'Sign Sheet', refNo: hall.hallCode, date: dateStr, docTitle: 'Quran & Hifz Examination Attendance & Signature Sheet', docSubtitle: `${hall.term ? `${hall.term} • ` : ''}${hall.hallName} (${hall.hallCode}) • ${lvsStr} • ${dateStr} • Total: ${list.length}` })}
          <table style="width:100%; border-collapse:collapse; font-size:11px;">
            <thead><tr style="background:#eef5fa; color:#0b2239;"><th style="border:1px solid #334155; padding:7px 5px; width:42px;">#</th><th style="border:1px solid #334155; padding:7px 7px; width:100px; text-align:left;">Reg ID</th><th style="border:1px solid #334155; padding:7px 7px; text-align:left;">Student Name</th><th style="border:1px solid #334155; padding:7px 5px; width:70px;">Level</th><th style="border:1px solid #334155; padding:7px 7px; width:145px;">Signature</th></tr></thead>
            <tbody>${list.map((s, i) => `<tr><td style="border:1px solid #475569; padding:10px 5px; text-align:center; font-weight:800;">${i + 1}</td><td style="border:1px solid #475569; padding:10px 7px; font-weight:700; color:#1A659F;">${esc(s.admissionNo || '—')}</td><td style="border:1px solid #475569; padding:10px 7px; font-weight:700;">${esc(String(s.fullName || '').toUpperCase())}</td><td style="border:1px solid #475569; padding:10px 5px; text-align:center;">${esc(s.level || '—')}</td><td style="border:1px solid #475569; padding:10px 7px;">&nbsp;</td></tr>`).join('')}</tbody>
          </table>
          <table style="width:100%; border-collapse:collapse; margin-top:34px; font-size:10.5px;"><tr><td style="width:45%; vertical-align:bottom;"><div style="height:38px; border-bottom:1px solid #0f172a; margin-bottom:4px; max-width:220px;"></div><strong>Invigilator Signature</strong><div style="color:#475569;">${esc(invName)}</div></td><td style="width:45%; vertical-align:bottom; text-align:right;">${renderControllerSignBox(38, 220)}<strong>Controller of Examinations</strong><div style="color:#1A659F; font-weight:800;">${EXAM_CONTROLLER_NAME}</div></td></tr></table>
          ${renderPdfMiniFooter({ refNo: hall.hallCode, note: `Quran Sign Sheet • ${hall.hallCode}` })}
        </div>`);

      // 3. Score Sheet
      parts.push(`
        <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:10px;">
          ${renderPdfWatermarkImg(0.035, 280)}
          ${renderPdfBrandHeader({ logoSize: 50, badge: 'Quran & Hifz', refNo: hall.hallCode, docTitle: `Quran & Hifz Oral Exam Score Sheet — ${hall.hallName}`, docSubtitle: `${hall.term || ''} • ${lvsStr} • Invigilator: ${invResolved || 'Unassigned'}` })}
          <table style="width:100%; border-collapse:collapse; font-size:9.5px;">
            <thead><tr style="background:#eef5fa; color:#0b2239;"><th style="border:1px solid #64748b; padding:5px 4px; width:30px;">#</th><th style="border:1px solid #64748b; padding:5px 6px; text-align:left; width:82px;">Reg ID</th><th style="border:1px solid #64748b; padding:5px 6px; text-align:left;">Student Name</th><th style="border:1px solid #64748b; padding:5px 5px; width:56px;">Level</th><th style="border:1px solid #64748b; padding:5px 5px; width:68px;">Recitation (/${recMax})</th><th style="border:1px solid #64748b; padding:5px 5px; width:62px;">Hifz (/${hifzMax})</th><th style="border:1px solid #64748b; padding:5px 5px; width:60px;">Total (/${totMax})</th><th style="border:1px solid #64748b; padding:5px 6px; text-align:left;">Remarks</th></tr></thead>
            <tbody>${list.map((s, i) => { const ev = this._getEval(hall.id, s.id); return `<tr><td style="border:1px solid #94a3b8; padding:6px 4px; text-align:center;">${i + 1}</td><td style="border:1px solid #94a3b8; padding:6px 6px; font-weight:700; color:#1A659F;">${esc(s.admissionNo || '—')}</td><td style="border:1px solid #94a3b8; padding:6px 6px; font-weight:700;">${esc(String(s.fullName || '').toUpperCase())}</td><td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center;">${esc(s.level || '—')}</td><td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center; font-weight:700;">${ev?.recitationMarks ?? ''}</td><td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center; font-weight:700;">${ev?.hifzMarks ?? ''}</td><td style="border:1px solid #94a3b8; padding:6px 5px; text-align:center; font-weight:800;">${ev?.totalMarks ?? ''}</td><td style="border:1px solid #94a3b8; padding:6px 6px; font-size:8.4px;">${esc(ev?.remarks || '')}</td></tr>`; }).join('')}</tbody>
          </table>
          ${this._buildMarksUploadQrStripHtml(hall)}
          <table style="width:100%; border-collapse:collapse; margin-top:26px; font-size:10px;"><tr><td style="width:45%; vertical-align:bottom;"><div style="height:38px; border-bottom:1px solid #0f172a; margin-bottom:4px; max-width:220px;"></div><strong>Invigilator Signature</strong><div style="color:#475569;">${esc(invName)}</div></td><td style="width:45%; vertical-align:bottom; text-align:right;">${renderControllerSignBox(38, 220)}<strong>Controller of Examinations</strong><div style="color:#1A659F; font-weight:800;">${EXAM_CONTROLLER_NAME}</div></td></tr></table>
          ${renderPdfMiniFooter({ refNo: hall.hallCode, note: `Quran Score Sheet • ${hall.hallCode}` })}
        </div>`);

      // 4. Borderless Envelope Sticker
      const isLast = hIdx === this._halls.length - 1;
      parts.push(`
        <div style="position:relative; overflow:hidden; ${isLast ? '' : 'page-break-after:always; break-after:page;'} padding:8px 6px 6px; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; background:#ffffff;">
          ${renderPdfWatermarkImg(0.032, 180)}
          ${renderPdfBrandHeader({ compact: true, logoSize: 38, badge: 'Envelope Sticker', refNo: `${hall.hallCode}-QURAN`, docTitle: 'Quran & Hifz Exam Envelope Label' })}
          <div style="display:flex; justify-content:space-between; align-items:center; background:#eef5fa; border:1px solid #bfdbfe; border-left:4px solid #1A659F; border-radius:6px; padding:7px 10px; margin-bottom:8px;">
            <div><div style="font-size:7.6px; font-weight:800; color:#1A659F; text-transform:uppercase;">${esc(hall.term || 'Official Examination')}</div><div style="font-size:17px; font-weight:900; color:#0b2239;">HALL ${esc(hall.hallCode)} &mdash; ${esc(hall.hallName)}</div></div>
            <div style="text-align:right; border-left:1px solid #bfdbfe; padding-left:9px; font-size:8.6px;"><div style="font-weight:800;">${esc(dateStr)}</div><div>${esc(fmtTime12(hall.startTime))} – ${esc(fmtTime12(hall.endTime))}</div></div>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:9.3px; margin-bottom:8px;">
            <tr><td style="width:30%; background:#f8fafc; font-weight:700; border:1px solid #cbd5e1; padding:5px 7px;">Total Students</td><td style="border:1px solid #cbd5e1; padding:5px 7px;"><strong style="font-size:13px; color:#1A659F;">${list.length}</strong> ${countBreakdown ? `<span style="font-size:8px; color:#475569; margin-left:6px;">(${countBreakdown})</span>` : ''}</td></tr>
            <tr><td style="background:#f8fafc; font-weight:700; border:1px solid #cbd5e1; padding:5px 7px;">Level(s) in Hall</td><td style="border:1px solid #cbd5e1; padding:5px 7px; font-weight:700;">${esc(lvs.join(', '))}</td></tr>
            <tr><td style="background:#f8fafc; font-weight:700; border:1px solid #cbd5e1; padding:5px 7px;">Exam Subject</td><td style="border:1px solid #cbd5e1; padding:5px 7px; font-weight:800;">QURAN &amp; HIFZ ORAL EXAM</td></tr>
            <tr><td style="background:#f8fafc; font-weight:700; border:1px solid #cbd5e1; padding:5px 7px;">Invigilator Name</td><td style="border:1px solid #cbd5e1; padding:5px 7px; font-weight:800;">${esc(invName)}</td></tr>
          </table>
          <table style="width:100%; border-collapse:collapse; font-size:8.8px; margin-top:26px;"><tr><td style="width:40%; vertical-align:bottom;"><div style="height:38px; border-bottom:1.2px solid #0f172a; margin-bottom:3px;"></div><strong>Invigilator's Signature</strong><div style="font-size:7.8px; color:#475569;">${esc(invName)}</div></td><td style="width:20%; text-align:center;"><div style="display:inline-flex; width:54px; height:54px; border:1.2px dashed #94a3b8; border-radius:50%; align-items:center; justify-content:center; color:#64748b; font-size:6.2px; font-weight:800;">SEAL</div></td><td style="width:40%; vertical-align:bottom; text-align:right;"><div style="height:38px; border-bottom:1.2px solid #0b2239; margin-bottom:3px; display:flex; align-items:flex-end; justify-content:flex-end;"><img src="${esc(controllerSignUrl())}" alt="Signature" style="max-height:36px; max-width:110px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;" /></div><strong>Controller of Examinations</strong><div style="font-size:8px; font-weight:800; color:#1A659F;">${EXAM_CONTROLLER_NAME}</div></td></tr></table>
          ${renderPdfMiniFooter({ refNo: hall.hallCode, note: 'Envelope Sticker • Quran & Hifz Exam Packet', marginTop: '8px' })}
        </div>`);
    });

    exportPdf('All Quran Exam Essentials', parts.join(''), {
      filename: `All_Quran_Exam_Essentials_${this._halls[0]?.examDate || 'Exam'}`,
      category: 'EXM',
      pageSize: 'A4',
      loadQr: true,
      showHeader: false,
      showFooter: false
    });
  }
}

export default QuranExamModule;
