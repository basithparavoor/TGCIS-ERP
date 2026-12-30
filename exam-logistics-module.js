/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Exam Halls, Timetable, Seating & Invigilators
 * Adapted from INDUCCION's app/exams/page.tsx & lib/examHallLayout.ts
 */

import { TMS_CONFIG } from './config.js';
import { dbService } from './supabase-client.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { downloadCsv, exportPdf, formatPdfFilename } from './export-utils.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

export function formatSeatLabel(benchNo, seatPos) {
  return `B${String(benchNo).padStart(2, '0')}-S${String(seatPos).padStart(2, '0')}`;
}

export class ExamLogisticsModule {
  static _subTab = 'halls'; // 'halls' | 'timetable' | 'seating' | 'invigilators'
  static _selectedHallId = '';
  static _termFilter = 'all';
  static _halls = [];
  static _timetable = [];
  static _invigilators = [];
  static _students = [];
  static _staff = [];

  static async render(container, initialSubTab = null) {
    if (initialSubTab) this._subTab = initialSubTab;
    this._container = container;

    let rawHalls = [], rawTT = [], rawInv = [], rawStudents = [], rawStaff = [], rawProfiles = [];
    try {
      [rawHalls, rawTT, rawInv, rawStudents, rawStaff, rawProfiles] = await Promise.all([
        dbService.select('exam_halls').catch(() => []),
        dbService.select('exam_timetable').catch(() => []),
        dbService.select('exam_invigilators').catch(() => []),
        dbService.select('students').catch(() => []),
        dbService.select('staff_directory').catch(() => []),
        dbService.select('profiles').catch(() => [])
      ]);
    } catch (e) {
      console.warn('Exam logistics load error:', e);
    }

    const activeSchoolId = institutionService.getActiveSchoolId();
    const matchSchool = (r) => !activeSchoolId || activeSchoolId === 'all' || !r.schoolId || r.schoolId === activeSchoolId;

    this._halls = (rawHalls || []).filter(matchSchool).sort((a, b) => String(a.hallCode || '').localeCompare(String(b.hallCode || '')));
    this._timetable = (rawTT || []).filter(matchSchool).sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    this._invigilators = (rawInv || []).filter(matchSchool).sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    this._students = institutionService.filterByActiveSchool(rawStudents || []).sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));

    // Build unified staff list for invigilator dropdowns
    const staffMap = new Map();
    (rawStaff || []).forEach((s) => { if (s.name || s.fullName) staffMap.set(s.id, { id: s.id, name: s.name || s.fullName, role: s.designation || s.role || 'Faculty' }); });
    (rawProfiles || []).forEach((p) => {
      if (p.role && !['student', 'parent', 'pending'].includes(p.role) && (p.fullName || p.name)) {
        if (!staffMap.has(p.id)) staffMap.set(p.id, { id: p.id, name: p.fullName || p.name, role: p.role });
      }
    });
    this._staff = Array.from(staffMap.values()).sort((a, b) => String(a.name).localeCompare(String(b.name)));

    if (!this._selectedHallId || !this._halls.some((h) => h.id === this._selectedHallId)) {
      this._selectedHallId = this._halls[0]?.id || '';
    }

    const totalSeats = this._halls.reduce((s, h) => s + Number(h.capacity || (Number(h.benchCount || 5) * Number(h.seatsPerBench || 4))), 0);
    const seatedCount = this._students.filter((s) => Boolean(s.examHallId)).length;
    const unseatedCount = Math.max(0, this._students.length - seatedCount);

    container.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <!-- Mini KPI Bar -->
        <div class="kpi-grid">
          ${UIComponents.renderKpiCard({ title: 'Exam Halls', value: this._halls.length, icon: 'building-2', color: 'blue', subtitle: `${totalSeats} Total Seats` })}
          ${UIComponents.renderKpiCard({ title: 'Timetable Slots', value: this._timetable.length, icon: 'calendar-clock', color: 'purple', subtitle: 'Scheduled Papers' })}
          ${UIComponents.renderKpiCard({ title: 'Students Seated', value: `${seatedCount} / ${this._students.length}`, icon: 'armchair', color: 'emerald', subtitle: `${unseatedCount} Unassigned` })}
          ${UIComponents.renderKpiCard({ title: 'Invigilator Duties', value: this._invigilators.length, icon: 'user-check', color: 'amber', subtitle: 'Assigned Faculty' })}
        </div>

        <!-- Sub-navigation pills -->
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between;">
          <div class="tms-segmented-tabs">
            <button type="button" class="tms-tab-pill ${this._subTab === 'halls' ? 'active' : ''}" data-exlog-tab="halls">
              <i data-lucide="building-2"></i><span>Exam Halls</span><span class="tab-badge">${this._halls.length}</span>
            </button>
            <button type="button" class="tms-tab-pill ${this._subTab === 'timetable' ? 'active' : ''}" data-exlog-tab="timetable">
              <i data-lucide="calendar-clock"></i><span>Exam Timetable</span><span class="tab-badge">${this._timetable.length}</span>
            </button>
            <button type="button" class="tms-tab-pill ${this._subTab === 'seating' ? 'active' : ''}" data-exlog-tab="seating">
              <i data-lucide="layout-grid"></i><span>Hall Arrangement &amp; Seating</span><span class="tab-badge">${seatedCount}</span>
            </button>
            <button type="button" class="tms-tab-pill ${this._subTab === 'invigilators' ? 'active' : ''}" data-exlog-tab="invigilators">
              <i data-lucide="user-check"></i><span>Invigilators</span><span class="tab-badge">${this._invigilators.length}</span>
            </button>
          </div>
        </div>

        <div id="exlog-body">
          ${this._subTab === 'halls' ? this._renderHallsView() : ''}
          ${this._subTab === 'timetable' ? this._renderTimetableView() : ''}
          ${this._subTab === 'seating' ? this._renderSeatingView() : ''}
          ${this._subTab === 'invigilators' ? this._renderInvigilatorsView() : ''}
        </div>
      </div>
    `;

    this._bindEvents(container);
    UIComponents.refreshIcons();
  }

  static _renderHallsView() {
    const countByHall = new Map();
    this._students.forEach((s) => {
      if (s.examHallId) countByHall.set(s.examHallId, (countByHall.get(s.examHallId) || 0) + 1);
    });

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Exam Halls Configuration</h3>
              <p class="card-desc" style="margin-top:2px;">Define rooms, bench counts, seats per bench, seating rule, and default invigilator.</p>
            </div>
            <div class="ind-roster-controls">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-hall-auto-open"><i data-lucide="wand-2"></i> Auto-Arrange Students</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-hall-add"><i data-lucide="plus"></i> Add Exam Hall</button>
            </div>
          </div>
        </div>
        ${this._halls.length ? `
          <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(290px, 1fr)); gap:14px;">
            ${this._halls.map((h) => {
              const benches = Math.max(1, Number(h.benchCount || 5));
              const spb = Math.max(1, Number(h.seatsPerBench || 4));
              const cap = Number(h.capacity || benches * spb);
              const used = countByHall.get(h.id) || 0;
              const pct = Math.min(100, Math.round((used / Math.max(1, cap)) * 100));
              return `
                <div class="card" style="padding:16px; border:1px solid var(--border-color); margin:0;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:10px;">
                    <div>
                      <span class="tms-id-badge" style="margin-bottom:4px; display:inline-block;">${esc(h.hallCode)}</span>
                      <h4 style="margin:2px 0 0; font-size:1rem; font-weight:800;">${esc(h.hallName)}</h4>
                      <div style="font-size:0.76rem; color:var(--text-muted);">${esc(h.roomLocation || 'Campus Room')} · ${benches} benches × ${spb} seats</div>
                    </div>
                    <div style="display:flex; gap:4px;">
                      <button type="button" class="tms-table-action-btn btn-hall-edit" data-id="${esc(h.id)}" title="Edit hall"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                      <button type="button" class="tms-table-action-btn btn-hall-del" data-id="${esc(h.id)}" style="color:#ef4444;" title="Delete hall"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                    </div>
                  </div>
                  <div class="ind-dorm-progress"><div class="ind-dorm-progress-bar" style="width:${pct}%;"></div></div>
                  <div style="display:flex; justify-content:space-between; font-size:0.78rem; color:var(--text-muted); margin-bottom:10px;">
                    <span><strong style="color:var(--text-main);">${used}</strong> / ${cap} seated (${pct}%)</span>
                    <span class="badge badge-info">${h.seatingRule === 'sequential' ? 'Sequential' : 'Mix Levels'}</span>
                  </div>
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.78rem; border-top:1px dashed var(--border-color); padding-top:8px;">
                    <span><strong style="color:var(--text-main);">Invigilator:</strong> ${esc(h.invigilatorName || 'Unassigned')}</span>
                    <button type="button" class="btn btn-secondary btn-sm btn-hall-open-map" data-id="${esc(h.id)}"><i data-lucide="layout-grid"></i> Seating</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div style="text-align:center; padding:36px 16px; color:var(--text-muted);">
            <p style="margin:0 0 12px;">No exam halls created yet. Add your first hall to arrange benches and assign students.</p>
            <button type="button" class="btn btn-primary btn-sm" id="btn-hall-empty-add"><i data-lucide="plus"></i> Create First Exam Hall</button>
          </div>
        `}
      </div>
    `;
  }

  static _renderTimetableView() {
    const terms = Array.from(new Set(this._timetable.map((t) => t.term).filter(Boolean))).sort();
    const sf = this._streamFilter || 'all';
    const list = this._timetable.filter((t) => {
      if (this._termFilter !== 'all' && t.term !== this._termFilter) return false;
      if (sf !== 'all' && (t.examStream || 'School Exam') !== sf) return false;
      return true;
    });
    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Examination Timetable</h3>
              <p class="card-desc" style="margin-top:2px;">Schedule <strong>School Exams</strong> (Class 5 – Degree 3) and <strong>Hostel / Madrassa Exams</strong> (Level 1 – 8).</p>
            </div>
            <div class="ind-roster-controls">
              <select class="form-select" id="tt-filter-stream" style="height:38px; min-width:145px; border-radius:12px;">
                <option value="all" ${sf === 'all' ? 'selected' : ''}>All Exam Streams</option>
                <option value="School Exam" ${sf === 'School Exam' ? 'selected' : ''}>School Exam</option>
                <option value="Hostel / Madrassa Exam" ${sf === 'Hostel / Madrassa Exam' ? 'selected' : ''}>Hostel / Madrassa Exam</option>
              </select>
              <select class="form-select" id="tt-filter-term" style="height:38px; min-width:130px; border-radius:12px;">
                <option value="all" ${this._termFilter === 'all' ? 'selected' : ''}>All Terms</option>
                ${terms.map((t) => `<option value="${esc(t)}" ${this._termFilter === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-tt-export"><i data-lucide="download"></i> CSV</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-tt-print"><i data-lucide="printer"></i> Print</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-tt-add"><i data-lucide="plus"></i> Add Exam Slot</button>
            </div>
          </div>
        </div>
        <div class="table-responsive">
          <table class="tms-table" style="width:100%;">
            <thead>
              <tr>
                <th>DATE</th>
                <th>TIME</th>
                <th>EXAM STREAM / TERM</th>
                <th>SUBJECT</th>
                <th>LEVEL / CLASS</th>
                <th>MARKS</th>
                <th>HALL</th>
                <th>INVIGILATOR</th>
                <th style="text-align:right;">ACTION</th>
              </tr>
            </thead>
            <tbody>
              ${list.length ? list.map((t) => `
                <tr>
                  <td style="font-weight:700; white-space:nowrap;">${esc(t.examDate || '—')}</td>
                  <td style="white-space:nowrap; font-size:0.82rem;">${esc(t.startTime || '')}${t.endTime ? ' – ' + esc(t.endTime) : ''}</td>
                  <td>
                    <span class="badge" style="${(t.examStream || 'School Exam').includes('Hostel') ? 'background:#eef2ff; color:#3730a3; border:1px solid #c7d2fe;' : 'background:#eff6ff; color:#1A659F; border:1px solid #bfdbfe;'} font-weight:700; display:block; width:fit-content; margin-bottom:2px;">${esc(t.examStream || 'School Exam')}</span>
                    <span style="font-size:0.74rem; color:var(--text-muted); font-weight:600;">${esc(t.term || 'Term 1')}</span>
                  </td>
                  <td style="font-weight:700;">${esc(t.subject)}</td>
                  <td><span class="badge badge-info">${esc(t.levelOrClass || 'All')}</span></td>
                  <td style="font-size:0.8rem;">${esc(t.maxMarks ?? 100)} / <span style="color:var(--text-muted);">${esc(t.passMarks ?? 33)}</span></td>
                  <td>${esc(t.hallName || '—')}</td>
                  <td>${esc(t.invigilatorName || '—')}</td>
                  <td style="text-align:right; white-space:nowrap;">
                    <button type="button" class="tms-table-action-btn btn-tt-edit" data-id="${esc(t.id)}" title="Edit"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                    <button type="button" class="tms-table-action-btn btn-tt-del" data-id="${esc(t.id)}" style="color:#ef4444;" title="Delete"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                  </td>
                </tr>
              `).join('') : '<tr><td colspan="9" style="text-align:center; padding:30px; color:var(--text-muted);">No exam timetable entries yet. Click "Add Exam Slot" to create your schedule.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  static _renderSeatingView() {
    if (!this._halls.length) {
      return `
        <div class="card" style="text-align:center; padding:36px 20px;">
          <p style="color:var(--text-muted); margin-bottom:12px;">Create at least one Exam Hall first to arrange benches and assign student seats.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-hall-empty-add"><i data-lucide="plus"></i> Add Exam Hall</button>
        </div>
      `;
    }
    const hall = this._halls.find((h) => h.id === this._selectedHallId) || this._halls[0];
    const benches = Math.max(1, Number(hall.benchCount || 5));
    const spb = Math.max(1, Number(hall.seatsPerBench || 4));
    const bpr = Math.max(1, Math.min(4, Number(hall.benchesPerRow || 2)));

    const occMap = new Map();
    const hallStudents = this._students.filter((s) => s.examHallId === hall.id);
    hallStudents.forEach((s) => {
      if (s.examBenchNo && s.examSeatPos) occMap.set(`${s.examBenchNo}-${s.examSeatPos}`, s);
    });

    const benchCards = [];
    for (let b = 1; b <= benches; b++) {
      const seatBtns = [];
      for (let p = 1; p <= spb; p++) {
        const st = occMap.get(`${b}-${p}`);
        const lbl = formatSeatLabel(b, p);
        if (st) {
          seatBtns.push(`
            <button type="button" class="ind-seat-tile is-occupied" data-exam-seat-edit="${esc(st.id)}" title="${esc(st.fullName)} (${esc(st.admissionNo)}) — Click to reassign/remove">
              <span class="ind-seat-no">${esc(lbl)}</span>
              <span class="ind-seat-name">${esc(st.fullName)}</span>
              <span class="ind-seat-id">${esc(st.level || st.grade || '')} · ${esc(st.admissionNo || '')}</span>
            </button>
          `);
        } else {
          seatBtns.push(`
            <button type="button" class="ind-seat-tile is-empty" data-exam-seat-pick="${b}:${p}" data-hall-id="${esc(hall.id)}" title="Empty seat ${esc(lbl)} — Click to assign student">
              <span class="ind-seat-no">${esc(lbl)}</span>
              <span class="ind-seat-add">+ Assign</span>
            </button>
          `);
        }
      }
      benchCards.push(`
        <div style="border:1.5px solid var(--border-color); border-radius:14px; padding:10px; background:var(--bg-subtle, #f8fafc);">
          <div style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.06em; margin-bottom:8px;">
            Bench ${String(b).padStart(2, '0')}
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(110px, 1fr)); gap:6px;">
            ${seatBtns.join('')}
          </div>
        </div>
      `);
    }

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Hall Arrangement — ${esc(hall.hallName)} (${esc(hall.hallCode)})</h3>
              <p class="card-desc" style="margin-top:2px;">${hallStudents.length} / ${benches * spb} seats assigned · Click any seat to assign, transfer, or remove a student.</p>
            </div>
            <div class="ind-roster-controls">
              <select class="form-select" id="seating-hall-select" style="height:38px; min-width:150px; border-radius:12px;">
                ${this._halls.map((h) => `<option value="${esc(h.id)}" ${h.id === hall.id ? 'selected' : ''}>${esc(h.hallCode)} — ${esc(h.hallName)}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-seating-auto"><i data-lucide="wand-2"></i> Auto-Arrange</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-seating-export"><i data-lucide="download"></i> CSV</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-seating-print"><i data-lucide="printer"></i> Door Chart</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-seating-clear" style="color:#ef4444;"><i data-lucide="eraser"></i> Clear Hall</button>
            </div>
          </div>
        </div>
        <div style="text-align:center; padding:8px; margin-bottom:14px; border-radius:10px; background:rgba(26,101,159,0.08); border:1px dashed rgba(26,101,159,0.35); font-size:0.75rem; font-weight:800; letter-spacing:0.12em; color:var(--ind-brand, #1A659F);">
          FRONT OF HALL / BOARD / INVIGILATOR DESK
        </div>
        <div style="display:grid; grid-template-columns:repeat(${bpr}, minmax(0, 1fr)); gap:12px;">
          ${benchCards.join('')}
        </div>
      </div>
    `;
  }

  static _renderInvigilatorsView() {
    // Detect date+time clashes for same staff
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
                  <td style="font-weight:700;">${esc(iv.staffName)}</td>
                  <td><span class="badge badge-info">${esc(iv.roleLabel || 'Invigilator')}</span></td>
                  <td>${esc(iv.hallName || '—')}</td>
                  <td>${esc(iv.subject || 'General Duty')}</td>
                  <td style="font-size:0.82rem; white-space:nowrap;">${esc(iv.examDate || '—')}${iv.startTime ? ' · ' + esc(iv.startTime) : ''}${iv.endTime ? '–' + esc(iv.endTime) : ''}</td>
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

  static _bindEvents(container) {
    container.querySelectorAll('[data-exlog-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._subTab = btn.dataset.exlogTab;
        this.render(container);
      });
    });

    // Halls
    container.querySelector('#btn-hall-add')?.addEventListener('click', () => this.openHallModal(null));
    container.querySelector('#btn-hall-empty-add')?.addEventListener('click', () => this.openHallModal(null));
    container.querySelector('#btn-hall-auto-open')?.addEventListener('click', () => this.openAutoArrangeModal());
    container.querySelectorAll('.btn-hall-edit').forEach((b) => b.addEventListener('click', () => {
      const h = this._halls.find((x) => x.id === b.dataset.id);
      if (h) this.openHallModal(h);
    }));
    container.querySelectorAll('.btn-hall-open-map').forEach((b) => b.addEventListener('click', () => {
      this._selectedHallId = b.dataset.id;
      this._subTab = 'seating';
      this.render(container);
    }));
    container.querySelectorAll('.btn-hall-del').forEach((b) => b.addEventListener('click', async () => {
      const h = this._halls.find((x) => x.id === b.dataset.id);
      if (!h) return;
      const ok = await UIComponents.confirm({ title: `Delete Hall "${h.hallName}"?`, message: 'Students seated in this hall will become unassigned.', confirmText: 'Delete', type: 'danger' });
      if (!ok) return;
      const seated = this._students.filter((s) => s.examHallId === h.id);
      for (const s of seated) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, { examHallId: null, examBenchNo: null, examSeatPos: null, examSeatNo: null });
      }
      await dbService.delete('exam_halls', h.id);
      await auditService.log('EXAM_HALL_DELETED', 'EXAMINATIONS', { hallName: h.hallName }, h.id);
      UIComponents.showToast(`Deleted hall "${h.hallName}".`, 'success');
      await this.render(container);
    }));

    // Timetable
    container.querySelector('#tt-filter-stream')?.addEventListener('change', (e) => { this._streamFilter = e.target.value; this.render(container); });
    container.querySelector('#tt-filter-term')?.addEventListener('change', (e) => { this._termFilter = e.target.value; this.render(container); });
    container.querySelector('#btn-tt-add')?.addEventListener('click', () => this.openTimetableModal(null));
    container.querySelectorAll('.btn-tt-edit').forEach((b) => b.addEventListener('click', () => {
      const t = this._timetable.find((x) => x.id === b.dataset.id);
      if (t) this.openTimetableModal(t);
    }));
    container.querySelectorAll('.btn-tt-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({ title: 'Delete Exam Slot?', message: 'Remove this paper from the exam timetable?', confirmText: 'Delete', type: 'danger' });
      if (!ok) return;
      await dbService.delete('exam_timetable', b.dataset.id);
      UIComponents.showToast('Exam slot removed.', 'success');
      await this.render(container);
    }));
    container.querySelector('#btn-tt-export')?.addEventListener('click', () => {
      downloadCsv(`TGCIS-Exam-Timetable-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Date', 'Start', 'End', 'Term', 'Subject', 'Level/Class', 'Max Marks', 'Pass Marks', 'Hall', 'Invigilator'],
        ...this._timetable.map((t) => [t.examDate || '', t.startTime || '', t.endTime || '', t.term || '', t.subject || '', t.levelOrClass || '', t.maxMarks ?? 100, t.passMarks ?? 33, t.hallName || '', t.invigilatorName || ''])
      ]);
      UIComponents.showToast('Timetable exported to CSV.', 'success');
    });
    container.querySelector('#btn-tt-print')?.addEventListener('click', () => {
      const rows = this._timetable.map((t) => `<tr><td>${esc(t.examDate || '—')}</td><td>${esc(t.startTime || '')}–${esc(t.endTime || '')}</td><td>${esc(t.term || '')}</td><td><strong>${esc(t.subject)}</strong></td><td>${esc(t.levelOrClass || 'All')}</td><td>${esc(t.hallName || '—')}</td><td>${esc(t.invigilatorName || '—')}</td></tr>`).join('');
      exportPdf(formatPdfFilename('Exam-Timetable'), 'Examination Timetable', `<table style="width:100%; border-collapse:collapse; font-size:12px;" border="1" cellpadding="6"><thead><tr><th>Date</th><th>Time</th><th>Term</th><th>Subject</th><th>Level/Class</th><th>Hall</th><th>Invigilator</th></tr></thead><tbody>${rows}</tbody></table>`);
    });

    // Seating
    container.querySelector('#seating-hall-select')?.addEventListener('change', (e) => { this._selectedHallId = e.target.value; this.render(container); });
    container.querySelector('#btn-seating-auto')?.addEventListener('click', () => this.openAutoArrangeModal());
    container.querySelector('#btn-seating-export')?.addEventListener('click', () => {
      const hall = this._halls.find((h) => h.id === this._selectedHallId);
      const list = this._students.filter((s) => !hall || s.examHallId === hall.id);
      downloadCsv(`TGCIS-Seating-${(hall?.hallCode || 'All').replace(/\s+/g, '-')}.csv`, [
        ['Hall', 'Seat No', 'Bench', 'Pos', 'Admission No', 'Student Name', 'Level', 'School Class'],
        ...list.map((s) => {
          const hh = this._halls.find((x) => x.id === s.examHallId);
          return [hh?.hallName || '', s.examSeatNo || '', s.examBenchNo || '', s.examSeatPos || '', s.admissionNo || '', s.fullName || '', s.level || '', s.grade || ''];
        })
      ]);
      UIComponents.showToast('Seating chart exported.', 'success');
    });
    container.querySelector('#btn-seating-print')?.addEventListener('click', () => {
      const hall = this._halls.find((h) => h.id === this._selectedHallId);
      if (!hall) return;
      const seated = this._students.filter((s) => s.examHallId === hall.id).sort((a, b) => (a.examBenchNo - b.examBenchNo) || (a.examSeatPos - b.examSeatPos));
      const rows = seated.map((s) => `<tr><td><strong>${esc(s.examSeatNo || '')}</strong></td><td>${esc(s.admissionNo)}</td><td>${esc(s.fullName)}</td><td>${esc(s.level || '')}</td><td>${esc(s.grade || '—')}</td><td style="width:90px;"></td></tr>`).join('');
      exportPdf(formatPdfFilename(`Door-Chart-${hall.hallCode}`), `Hall Door Chart — ${hall.hallName} (${hall.hallCode})`, `<p><strong>Invigilator:</strong> ${esc(hall.invigilatorName || 'Unassigned')} &nbsp;|&nbsp; <strong>Seated:</strong> ${seated.length}</p><table style="width:100%; border-collapse:collapse; font-size:12px;" border="1" cellpadding="6"><thead><tr><th>Seat</th><th>Admission No</th><th>Student Name</th><th>Level</th><th>Class</th><th>Signature</th></tr></thead><tbody>${rows}</tbody></table>`);
    });
    container.querySelector('#btn-seating-clear')?.addEventListener('click', async () => {
      const hall = this._halls.find((h) => h.id === this._selectedHallId);
      if (!hall) return;
      const seated = this._students.filter((s) => s.examHallId === hall.id);
      if (!seated.length) return;
      const ok = await UIComponents.confirm({ title: `Clear all ${seated.length} seats in ${hall.hallName}?`, message: 'Students will become unassigned.', confirmText: 'Clear Hall', type: 'danger' });
      if (!ok) return;
      for (const s of seated) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, { examHallId: null, examBenchNo: null, examSeatPos: null, examSeatNo: null });
      }
      UIComponents.showToast(`Cleared seats in ${hall.hallName}.`, 'success');
      await this.render(container);
    });
    container.querySelectorAll('[data-exam-seat-pick]').forEach((btn) => btn.addEventListener('click', () => {
      const [b, p] = btn.dataset.examSeatPick.split(':').map(Number);
      const h = this._halls.find((x) => x.id === btn.dataset.hallId);
      if (h) this.openSeatPickerModal(h, b, p);
    }));
    container.querySelectorAll('[data-exam-seat-edit]').forEach((btn) => btn.addEventListener('click', () => {
      const st = this._students.find((x) => x.id === btn.dataset.examSeatEdit);
      if (st) this.openManageSeatedStudentModal(st);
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
        ['Staff', 'Role', 'Hall', 'Subject', 'Date', 'Start', 'End'],
        ...this._invigilators.map((iv) => [iv.staffName || '', iv.roleLabel || '', iv.hallName || '', iv.subject || '', iv.examDate || '', iv.startTime || '', iv.endTime || ''])
      ]);
      UIComponents.showToast('Invigilator duty roster exported.', 'success');
    });
  }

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
          <label class="form-label">Number of Benches *</label>
          <input type="number" class="form-input" id="eh-benches" min="1" max="100" value="${Number(hall?.benchCount || 5)}">
        </div>
        <div class="form-group">
          <label class="form-label">Seats per Bench *</label>
          <input type="number" class="form-input" id="eh-spb" min="1" max="8" value="${Number(hall?.seatsPerBench || 4)}">
        </div>
        <div class="form-group">
          <label class="form-label">Benches per Row</label>
          <select class="form-select" id="eh-bpr">
            ${[1, 2, 3, 4].map((n) => `<option value="${n}" ${Number(hall?.benchesPerRow || 2) === n ? 'selected' : ''}>${n} per row</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Default Seating Rule</label>
          <select class="form-select" id="eh-rule">
            <option value="mix_levels" ${(hall?.seatingRule || 'mix_levels') !== 'sequential' ? 'selected' : ''}>Mix Levels (Anti-copy)</option>
            <option value="sequential" ${hall?.seatingRule === 'sequential' ? 'selected' : ''}>Sequential Fill</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Default Invigilator</label>
          <select class="form-select" id="eh-invig">
            <option value="">Unassigned</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}" ${hall?.invigilatorId === st.id ? 'selected' : ''}>${esc(st.name)} (${esc(st.role)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Room / Floor Location</label>
          <input class="form-input" id="eh-loc" value="${esc(hall?.roomLocation || '')}" placeholder="e.g. Ground Floor Block A">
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
    document.getElementById('btn-eh-save')?.addEventListener('click', async () => {
      const hallCode = document.getElementById('eh-code')?.value.trim();
      const hallName = document.getElementById('eh-name')?.value.trim();
      if (!hallCode || !hallName) { UIComponents.showToast('Hall code and name are required.', 'warning'); return; }
      const benchCount = Math.max(1, Number(document.getElementById('eh-benches')?.value || 5));
      const seatsPerBench = Math.max(1, Number(document.getElementById('eh-spb')?.value || 4));
      const invId = document.getElementById('eh-invig')?.value || null;
      const invObj = this._staff.find((x) => x.id === invId);
      const payload = {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        hallCode,
        hallName,
        benchCount,
        seatsPerBench,
        benchesPerRow: Number(document.getElementById('eh-bpr')?.value || 2),
        capacity: benchCount * seatsPerBench,
        seatingRule: document.getElementById('eh-rule')?.value || 'mix_levels',
        roomLocation: document.getElementById('eh-loc')?.value.trim() || null,
        invigilatorId: invId,
        invigilatorName: invObj?.name || null
      };
      if (isEdit) await dbService.update('exam_halls', hall.id, payload);
      else await dbService.insert('exam_halls', payload);
      await auditService.log(isEdit ? 'EXAM_HALL_UPDATED' : 'EXAM_HALL_CREATED', 'EXAMINATIONS', { hallCode, hallName, capacity: payload.capacity });
      UIComponents.closeModal();
      UIComponents.showToast(`Saved hall "${hallName}" (${payload.capacity} seats).`, 'success');
      await this.render(this._container);
    });
  }

  static openTimetableModal(slot) {
    const isEdit = Boolean(slot?.id);
    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group">
          <label class="form-label">Exam Stream / Category *</label>
          <select class="form-select" id="et-stream">
            ${['School Exam', 'Hostel / Madrassa Exam'].map((st) => `<option value="${esc(st)}" ${(slot?.examStream || 'School Exam') === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Exam Term *</label>
          <select class="form-select" id="et-term">
            ${['Term 1 Exam', 'Term 2 Exam', 'Mid-Term Exam', 'Annual Examination', 'Unit Assessment 1', 'Madrassa Half-Yearly', 'Madrassa Annual Exam'].map((t) => `<option value="${esc(t)}" ${(slot?.term || 'Term 1 Exam') === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Subject / Paper *</label>
          <input class="form-input" id="et-subject" value="${esc(slot?.subject || '')}" placeholder="e.g. Arabic Reading / Fiqh / Maths">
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
          <label class="form-label">Exam Date *</label>
          <input type="date" class="form-input" id="et-date" value="${esc(slot?.examDate || new Date().toISOString().slice(0, 10))}">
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
        <div class="form-group">
          <label class="form-label">Exam Hall</label>
          <select class="form-select" id="et-hall">
            <option value="">Unassigned</option>
            ${this._halls.map((h) => `<option value="${esc(h.id)}" ${slot?.hallId === h.id ? 'selected' : ''}>${esc(h.hallCode)} — ${esc(h.hallName)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Invigilator</label>
          <select class="form-select" id="et-invig">
            <option value="">Unassigned</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}" ${slot?.invigilatorId === st.id ? 'selected' : ''}>${esc(st.name)}</option>`).join('')}
          </select>
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: isEdit ? 'Edit Exam Timetable Slot' : 'Add Exam Timetable Slot',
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
      const hallId = document.getElementById('et-hall')?.value || null;
      const hallObj = this._halls.find((x) => x.id === hallId);
      const invId = document.getElementById('et-invig')?.value || null;
      const invObj = this._staff.find((x) => x.id === invId);
      const payload = {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        term: document.getElementById('et-term')?.value || 'Term 1 Exam',
        examStream: document.getElementById('et-stream')?.value || 'School Exam',
        subject,
        levelOrClass: document.getElementById('et-level')?.value || 'All',
        examDate,
        startTime: document.getElementById('et-start')?.value || '',
        endTime: document.getElementById('et-end')?.value || '',
        maxMarks: Number(document.getElementById('et-max')?.value || 100),
        passMarks: Number(document.getElementById('et-pass')?.value || 33),
        hallId,
        hallName: hallObj ? `${hallObj.hallCode} — ${hallObj.hallName}` : null,
        invigilatorId: invId,
        invigilatorName: invObj?.name || null
      };
      if (isEdit) await dbService.update('exam_timetable', slot.id, payload);
      else await dbService.insert('exam_timetable', payload);
      UIComponents.closeModal();
      UIComponents.showToast(`Saved "${subject}" to timetable.`, 'success');
      await this.render(this._container);
    });
  }

  static openInvigilatorModal() {
    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Select Faculty / Staff *</label>
          <select class="form-select" id="iv-staff">
            <option value="">Choose staff member...</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}">${esc(st.name)} (${esc(st.role)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Duty Role</label>
          <select class="form-select" id="iv-role">
            <option>Invigilator</option>
            <option>Chief Invigilator</option>
            <option>Reliever</option>
            <option>Observer</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Exam Hall *</label>
          <select class="form-select" id="iv-hall">
            <option value="">Choose hall...</option>
            ${this._halls.map((h) => `<option value="${esc(h.id)}">${esc(h.hallCode)} — ${esc(h.hallName)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Link Timetable Slot (Optional)</label>
          <select class="form-select" id="iv-tt">
            <option value="">Custom Date &amp; Time</option>
            ${this._timetable.map((t) => `<option value="${esc(t.id)}">${esc(t.examDate)} ${esc(t.startTime)} — ${esc(t.subject)} (${esc(t.levelOrClass || 'All')})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Exam Date</label>
          <input type="date" class="form-input" id="iv-date" value="${new Date().toISOString().slice(0, 10)}">
        </div>
        <div class="form-group">
          <label class="form-label">Subject / Session</label>
          <input class="form-input" id="iv-subject" placeholder="e.g. Written Exam">
        </div>
        <div class="form-group">
          <label class="form-label">Start Time</label>
          <input type="time" class="form-input" id="iv-start" value="09:30">
        </div>
        <div class="form-group">
          <label class="form-label">End Time</label>
          <input type="time" class="form-input" id="iv-end" value="11:30">
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: 'Assign Invigilator Duty',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-iv-save">Assign Duty</button>
      `,
      maxWidth: '580px'
    });
    document.getElementById('iv-tt')?.addEventListener('change', (e) => {
      const slot = this._timetable.find((t) => t.id === e.target.value);
      if (!slot) return;
      if (slot.examDate) document.getElementById('iv-date').value = slot.examDate;
      if (slot.subject) document.getElementById('iv-subject').value = slot.subject;
      if (slot.startTime) document.getElementById('iv-start').value = slot.startTime;
      if (slot.endTime) document.getElementById('iv-end').value = slot.endTime;
      if (slot.hallId) document.getElementById('iv-hall').value = slot.hallId;
    });
    document.getElementById('btn-iv-save')?.addEventListener('click', async () => {
      const staffId = document.getElementById('iv-staff')?.value;
      const hallId = document.getElementById('iv-hall')?.value;
      const stObj = this._staff.find((s) => s.id === staffId);
      const hObj = this._halls.find((h) => h.id === hallId);
      if (!stObj || !hObj) { UIComponents.showToast('Please select both staff and exam hall.', 'warning'); return; }
      await dbService.insert('exam_invigilators', {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        staffId: stObj.id,
        staffName: stObj.name,
        roleLabel: document.getElementById('iv-role')?.value || 'Invigilator',
        hallId: hObj.id,
        hallName: `${hObj.hallCode} — ${hObj.hallName}`,
        timetableId: document.getElementById('iv-tt')?.value || null,
        examDate: document.getElementById('iv-date')?.value || null,
        subject: document.getElementById('iv-subject')?.value.trim() || 'Exam Duty',
        startTime: document.getElementById('iv-start')?.value || '',
        endTime: document.getElementById('iv-end')?.value || ''
      });
      UIComponents.closeModal();
      UIComponents.showToast(`Assigned ${stObj.name} to ${hObj.hallName}.`, 'success');
      await this.render(this._container);
    });
  }

  static openSeatPickerModal(hall, benchNo, seatPos) {
    const label = formatSeatLabel(benchNo, seatPos);
    const unseated = this._students.filter((s) => !s.examHallId);
    UIComponents.openModal({
      title: `Assign Seat ${label} — ${hall.hallCode}`,
      bodyHtml: `
        <input class="form-input" id="ex-pick-search" placeholder="Search unassigned student name, ID, level..." style="margin-bottom:12px;">
        <div id="ex-pick-list" style="max-height:280px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;"></div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>`,
      maxWidth: '500px'
    });
    const render = (q = '') => {
      const box = document.getElementById('ex-pick-list');
      if (!box) return;
      const needle = q.trim().toLowerCase();
      const matches = unseated.filter((s) => !needle || `${s.fullName} ${s.admissionNo} ${s.level || ''}`.toLowerCase().includes(needle));
      box.innerHTML = matches.length ? matches.slice(0, 40).map((s) => `
        <button type="button" class="ind-picker-row" data-ex-pick="${esc(s.id)}">
          <div>
            <div style="font-weight:700; font-size:0.88rem;">${esc(s.fullName)}</div>
            <div style="font-size:0.75rem; color:var(--text-muted);">${esc(s.admissionNo)} · ${esc(s.level || 'No Level')}</div>
          </div>
          <span class="badge badge-info">+ Seat</span>
        </button>
      `).join('') : '<div style="text-align:center; padding:18px; color:var(--text-muted);">No unassigned students match.</div>';
      box.querySelectorAll('[data-ex-pick]').forEach((b) => b.addEventListener('click', async () => {
        const st = this._students.find((x) => x.id === b.dataset.exPick);
        if (!st) return;
        await dbService.update('students', st.id, { examHallId: hall.id, examBenchNo: benchNo, examSeatPos: seatPos, examSeatNo: label });
        UIComponents.closeModal();
        UIComponents.showToast(`Seated ${st.fullName} at ${hall.hallCode} (${label}).`, 'success');
        await this.render(this._container);
      }));
    };
    render();
    document.getElementById('ex-pick-search')?.addEventListener('input', (e) => render(e.target.value));
  }

  static openManageSeatedStudentModal(student) {
    const hall = this._halls.find((h) => h.id === student.examHallId);
    UIComponents.openModal({
      title: `Seat Details — ${student.fullName}`,
      bodyHtml: `
        <p style="font-size:0.88rem; margin:0 0 12px;">
          Currently seated in <strong>${esc(hall?.hallName || 'Unknown')}</strong> at <span class="badge badge-info font-mono">${esc(student.examSeatNo || '')}</span>.
        </p>
        <div class="form-group">
          <label class="form-label">Move to Another Hall (auto-picks next open seat)</label>
          <select class="form-select" id="ex-move-hall">
            ${this._halls.map((h) => `<option value="${esc(h.id)}" ${h.id === student.examHallId ? 'selected' : ''}>${esc(h.hallCode)} — ${esc(h.hallName)}</option>`).join('')}
          </select>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="btn-ex-unseat" style="color:#ef4444; margin-right:auto;">Remove from Seat</button>
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-ex-move">Move Student</button>
      `,
      maxWidth: '480px'
    });
    document.getElementById('btn-ex-unseat')?.addEventListener('click', async () => {
      await dbService.update('students', student.id, { examHallId: null, examBenchNo: null, examSeatPos: null, examSeatNo: null });
      UIComponents.closeModal();
      UIComponents.showToast(`Unseated ${student.fullName}.`, 'success');
      await this.render(this._container);
    });
    document.getElementById('btn-ex-move')?.addEventListener('click', async () => {
      const targetHallId = document.getElementById('ex-move-hall')?.value;
      const th = this._halls.find((x) => x.id === targetHallId);
      if (!th) return;
      const used = new Set(this._students.filter((s) => s.examHallId === th.id && s.id !== student.id).map((s) => `${s.examBenchNo}-${s.examSeatPos}`));
      let placed = null;
      for (let b = 1; b <= Number(th.benchCount || 5) && !placed; b++) {
        for (let p = 1; p <= Number(th.seatsPerBench || 4); p++) {
          if (!used.has(`${b}-${p}`)) { placed = { b, p, lbl: formatSeatLabel(b, p) }; break; }
        }
      }
      if (!placed) { UIComponents.showToast(`Hall "${th.hallName}" is full.`, 'warning'); return; }
      await dbService.update('students', student.id, { examHallId: th.id, examBenchNo: placed.b, examSeatPos: placed.p, examSeatNo: placed.lbl });
      UIComponents.closeModal();
      UIComponents.showToast(`Moved ${student.fullName} → ${th.hallCode} (${placed.lbl}).`, 'success');
      await this.render(this._container);
    });
  }

  static openAutoArrangeModal() {
    if (!this._halls.length) { UIComponents.showToast('Create at least one exam hall first.', 'warning'); return; }
    UIComponents.openModal({
      title: 'Auto-Arrange Exam Seating',
      bodyHtml: `
        <p style="font-size:0.86rem; color:var(--text-muted); margin-top:0;">Automatically distribute students across your exam halls &amp; benches.</p>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Seating Strategy</label>
          <select class="form-select" id="auto-rule">
            <option value="mix_levels">Mix Levels Round-Robin (Recommended — avoids copying)</option>
            <option value="sequential">Sequential (By Admission No / Name)</option>
          </select>
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Scope</label>
          <select class="form-select" id="auto-scope">
            <option value="unassigned">Only Unassigned Students (${this._students.filter((s) => !s.examHallId).length})</option>
            <option value="all">Re-arrange ALL Students (${this._students.length})</option>
          </select>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-auto-run"><i data-lucide="wand-2"></i> Arrange Now</button>
      `,
      maxWidth: '500px'
    });
    document.getElementById('btn-auto-run')?.addEventListener('click', async () => {
      const rule = document.getElementById('auto-rule')?.value || 'mix_levels';
      const scope = document.getElementById('auto-scope')?.value || 'unassigned';
      const pool = scope === 'all' ? [...this._students] : this._students.filter((s) => !s.examHallId);
      if (!pool.length) { UIComponents.showToast('No students to arrange.', 'info'); return; }

      // Order students: round-robin mix by level when requested
      let ordered = [];
      if (rule === 'mix_levels') {
        const buckets = new Map();
        pool.forEach((s) => {
          const k = s.level || s.grade || 'Other';
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k).push(s);
        });
        const queues = Array.from(buckets.values());
        let added = true;
        while (added) {
          added = false;
          for (const q of queues) {
            if (q.length) { ordered.push(q.shift()); added = true; }
          }
        }
      } else {
        ordered = pool.sort((a, b) => String(a.admissionNo || '').localeCompare(String(b.admissionNo || '')));
      }

      // Build open slot list across all halls
      const used = new Set(scope === 'all' ? [] : this._students.filter((s) => s.examHallId).map((s) => `${s.examHallId}:${s.examBenchNo}-${s.examSeatPos}`));
      const slots = [];
      for (const h of this._halls) {
        const benches = Math.max(1, Number(h.benchCount || 5));
        const spb = Math.max(1, Number(h.seatsPerBench || 4));
        for (let b = 1; b <= benches; b++) {
          for (let p = 1; p <= spb; p++) {
            const key = `${h.id}:${b}-${p}`;
            if (!used.has(key)) slots.push({ h, b, p, lbl: formatSeatLabel(b, p) });
          }
        }
      }

      const btn = document.getElementById('btn-auto-run');
      if (btn) { btn.disabled = true; btn.textContent = 'Arranging...'; }

      let count = 0;
      for (let i = 0; i < Math.min(ordered.length, slots.length); i++) {
        const st = ordered[i];
        const sl = slots[i];
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', st.id, { examHallId: sl.h.id, examBenchNo: sl.b, examSeatPos: sl.p, examSeatNo: sl.lbl });
        count++;
      }
      await auditService.log('EXAM_SEATING_AUTO_ARRANGED', 'EXAMINATIONS', { count, rule, scope });
      UIComponents.closeModal();
      UIComponents.showToast(`Auto-arranged ${count} student(s) across ${this._halls.length} hall(s).`, 'success');
      this._subTab = 'seating';
      await this.render(this._container);
    });
  }
}

export default ExamLogisticsModule;
