/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Sickbay & Student Health Monitor
 * Adapted from INDUCCION's app/sick-bay/page.tsx (TGCIS Royal Blue + Dark Hall Mode)
 */

import { dbService } from './supabase-client.js';
import { authService } from './auth-service.js';
import { PermissionEngine } from './permission-engine.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { downloadCsv } from './export-utils.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

const SICK_REASON_PRESETS = [
  'Fever / High Temp',
  'Headache / Migraine',
  'Stomach Ache / Gastric',
  'Cold / Cough / Flu',
  'Dizziness / Fatigue',
  'Injury / Sprain',
  'Allergy / Skin Issue',
  'Resting in Dorm / Sick Bay'
];

import { formatDateTime12h } from './config.js';
function fmtTs(iso) {
  return formatDateTime12h(iso);
}

function getInitials(name) {
  const parts = String(name || 'ST').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'ST';
}

function renderStudentAvatar(name, photo, size = 38) {
  const safeName = esc(name || 'Student');
  const initials = esc(getInitials(name));
  const cleanPhoto = String(photo || '').trim();
  const baseStyle = `width:${size}px; height:${size}px; border-radius:50%; flex-shrink:0; display:inline-flex; align-items:center; justify-content:center; font-size:${Math.round(size * 0.34)}px; font-weight:800; color:#1A659F; background:#e0f2fe; border:1.5px solid #bae6fd; overflow:hidden;`;
  if (cleanPhoto) {
    return `<span class="sick-stu-avatar" data-photo="${esc(cleanPhoto)}" data-name="${safeName}" title="Click to preview photo" style="${baseStyle} cursor:pointer;"><img src="${esc(cleanPhoto)}" alt="${safeName}" style="width:100%; height:100%; object-fit:cover; object-position:top; display:block;" onerror="this.remove(); this.parentElement.textContent='${initials}'; this.parentElement.style.cursor='default';"></span>`;
  }
  return `<span style="${baseStyle}">${initials}</span>`;
}

export class SickbayModule {
  static _students = [];
  static _dorms = [];
  static _logs = [];
  static _tab = 'sick';
  static _search = '';
  static _levelFilter = 'all';
  static _page = 1;
  static _pageSize = 10;

  static async render(container) {
    this._container = container;
    let rawStudents = [];
    let rawDorms = [];
    let rawLogs = [];
    let rawLevelAssigns = [];
    let rawStaffDir = [];
    try {
      [rawStudents, rawDorms, rawLogs, rawLevelAssigns, rawStaffDir] = await Promise.all([
        dbService.select('students'),
        dbService.select('dormitories').catch(() => []),
        dbService.select('student_sick_logs').catch(() => []),
        dbService.select('staff_level_assignments').catch(() => []),
        dbService.select('staff_directory').catch(() => [])
      ]);
    } catch (e) {
      console.warn('Sickbay load error:', e);
    }

    const assignedLevels = PermissionEngine.getUserAssignedLevels(rawLevelAssigns, rawStaffDir);
    const campusStudents = institutionService.filterByActiveSchool(rawStudents || []);
    this._students = PermissionEngine.filterByAssignedLevels(campusStudents, assignedLevels)
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));
    const restrictByLevel = Array.isArray(assignedLevels) && assignedLevels.length > 0;
    const allowedSickIds = new Set(this._students.map((s) => s.id));
    this._dorms = rawDorms || [];
    this._logs = (rawLogs || [])
      .filter((l) => !restrictByLevel || allowedSickIds.has(l.studentId))
      .sort((a, b) => new Date(b.markedAt || b.createdAt || 0) - new Date(a.markedAt || a.createdAt || 0));

    const dormMap = new Map(this._dorms.map((d) => [d.id, d.roomName]));
    const stuById = new Map(this._students.map((s) => [s.id, s]));
    const stuByAdm = new Map(this._students.map((s) => [String(s.admissionNo || '').toLowerCase(), s]).filter(([k]) => k));
    const findStuForLog = (l) => stuById.get(l.studentId) || stuByAdm.get(String(l.admissionNo || '').toLowerCase()) || null;
    const sickStudents = this._students.filter((s) => Boolean(s.isSick));
    const recoveredCount = this._logs.filter((l) => l.status === 'recovered').length;

    const q = this._search.trim().toLowerCase();
    const lv = this._levelFilter;
    const matchStudent = (s) => {
      if (lv !== 'all' && (s.level || '') !== lv) return false;
      if (!q) return true;
      return [s.fullName, s.admissionNo, s.sickReason, s.level, s.grade]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    };

    const filteredRoster = (this._tab === 'sick' ? sickStudents : this._students).filter(matchStudent);
    const filteredLogs = this._logs.filter((l) => {
      if (!q) return true;
      return [l.studentName, l.admissionNo, l.reason, l.notes, l.markedBy]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });

    const activeList = this._tab === 'history' ? filteredLogs : filteredRoster;
    const totalPages = Math.max(1, Math.ceil(activeList.length / this._pageSize));
    if (this._page > totalPages) this._page = 1;
    const pagedList = activeList.slice((this._page - 1) * this._pageSize, this._page * this._pageSize);

    const levels = Array.from(new Set(this._students.map((s) => s.level).filter(Boolean))).sort();

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Sickbay & Student Health',
          subtitle: 'Mark students as resting/sick with symptom presets, monitor recovery, notify guardians, and track medical history.',
          breadcrumbs: [{ label: 'Sickbay & Health' }],
          badge: `${sickStudents.length} Currently Sick`,
          actionsHtml: `
            <button type="button" class="btn btn-secondary" id="btn-sick-export"><i data-lucide="download"></i> Export CSV</button>
            <button type="button" class="btn btn-primary" id="btn-sick-refresh"><i data-lucide="refresh-cw"></i> Refresh</button>
          `
        })}

        <div class="kpi-grid" style="margin-bottom:22px;">
          ${UIComponents.renderKpiCard({ title: 'Currently Sick', value: sickStudents.length, icon: 'heart-pulse', color: 'rose', subtitle: 'Under Care / Resting' })}
          ${UIComponents.renderKpiCard({ title: 'Fit / Active', value: this._students.length - sickStudents.length, icon: 'user-check', color: 'emerald', subtitle: 'Healthy Students' })}
          ${UIComponents.renderKpiCard({ title: 'Total Cases Logged', value: this._logs.length, icon: 'stethoscope', color: 'amber', subtitle: 'All Time Entries' })}
          ${UIComponents.renderKpiCard({ title: 'Recovered Cases', value: recoveredCount, icon: 'check-circle-2', color: 'blue', subtitle: 'Cleared to Return' })}
        </div>

        <!-- Tabs -->
        <div class="tms-segmented-tabs" style="margin-bottom:16px;">
          <button type="button" class="tms-tab-pill ${this._tab === 'sick' ? 'active' : ''}" data-sick-tab="sick">
            <i data-lucide="heart-pulse"></i>
            <span>Currently Sick</span>
            <span class="tab-badge">${sickStudents.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'roster' ? 'active' : ''}" data-sick-tab="roster">
            <i data-lucide="users"></i>
            <span>All Students</span>
            <span class="tab-badge">${this._students.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'history' ? 'active' : ''}" data-sick-tab="history">
            <i data-lucide="clock"></i>
            <span>Recovery History</span>
            <span class="tab-badge">${this._logs.length}</span>
          </button>
        </div>

        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">
                  ${this._tab === 'sick' ? 'Active Sick Bay Cases' : this._tab === 'roster' ? 'Mark Student Sick / Healthy' : 'Health & Recovery Log'}
                </h3>
                <p class="card-desc" style="margin-top:2px;">
                  ${this._tab === 'sick' ? 'Students currently resting or under medical observation.' : this._tab === 'roster' ? 'Quickly log symptoms and care notes for any student.' : 'Complete timestamped audit trail of every sick bay case.'}
                </p>
              </div>
              <div class="ind-roster-controls">
                ${this._tab !== 'history' ? `
                  <select class="form-select" id="sick-filter-level" style="height:38px; min-width:128px; border-radius:12px;">
                    <option value="all" ${lv === 'all' ? 'selected' : ''}>All Levels</option>
                    ${levels.map((l) => `<option value="${esc(l)}" ${lv === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
                  </select>
                ` : ''}
                <input type="text" class="form-input ind-roster-search" id="sick-filter-search" placeholder="Search student, ID, reason..." value="${esc(this._search)}">
              </div>
            </div>
          </div>

          ${this._tab === 'history' ? `
            <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
              <table class="tms-table" style="width:100%;">
                <thead>
                  <tr>
                    <th>STUDENT</th>
                    <th>REASON</th>
                    <th>CARE NOTES</th>
                    <th>STATUS</th>
                    <th>MARKED BY / AT</th>
                    <th>RECOVERED AT</th>
                    <th style="text-align:right;">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  ${pagedList.length ? pagedList.map((l) => {
                    const ls = findStuForLog(l);
                    return `
                    <tr>
                      <td>
                        <div style="display:flex; align-items:center; gap:10px;">
                          ${renderStudentAvatar(l.studentName || ls?.fullName, ls?.photo, 36)}
                          <div>
                            <div style="font-weight:700;">${esc(l.studentName || '—')}</div>
                            <div style="font-size:0.74rem; color:var(--text-muted);">${esc(l.admissionNo || '')}</div>
                          </div>
                        </div>
                      </td>
                      <td><strong>${esc(l.reason || '—')}</strong></td>
                      <td style="max-width:220px;">${esc(l.notes || '—')}</td>
                      <td><span class="badge ${l.status === 'recovered' ? 'badge-success' : 'badge-danger'}">${l.status === 'recovered' ? 'Recovered' : 'Sick'}</span></td>
                      <td style="font-size:0.8rem;"><div>${esc(l.markedBy || 'Staff')}</div><div style="color:var(--text-muted);">${fmtTs(l.markedAt || l.createdAt)}</div></td>
                      <td style="font-size:0.8rem;">${l.recoveredAt ? fmtTs(l.recoveredAt) : '—'}</td>
                      <td style="text-align:right; white-space:nowrap;">
                        <div style="display:inline-flex; align-items:center; gap:6px;">
                          <button type="button" class="btn btn-secondary btn-sm" data-edit-sick-log="${esc(l.id)}" title="Edit sick bay entry" style="padding:6px 9px;"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                          <button type="button" class="btn btn-secondary btn-sm" data-del-sick-log="${esc(l.id)}" title="Delete sick bay entry" style="color:#dc2626; border-color:#fca5a5; padding:6px 9px;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                        </div>
                      </td>
                    </tr>
                  `;
                  }).join('') : `<tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">No medical cases logged yet.</td></tr>`}
                </tbody>
              </table>
            </div>
            <div class="ind-mobile-list ind-mode-active">
              ${pagedList.length ? pagedList.map((l) => {
                const ls = findStuForLog(l);
                return `
                <div class="ind-mobile-row">
                  <div class="ind-mobile-row-top">
                    <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                      ${renderStudentAvatar(l.studentName || ls?.fullName, ls?.photo, 38)}
                      <div style="min-width:0;">
                        <div class="ind-mobile-row-title">${esc(l.studentName || '—')}</div>
                        <div class="ind-mobile-row-sub">${esc(l.reason || '')}${l.notes ? ' · ' + esc(l.notes) : ''}</div>
                      </div>
                    </div>
                    <span class="badge ${l.status === 'recovered' ? 'badge-success' : 'badge-danger'}">${l.status === 'recovered' ? 'Recovered' : 'Sick'}</span>
                  </div>
                  <div class="ind-mobile-row-meta">
                    <span>Marked: ${fmtTs(l.markedAt || l.createdAt)}</span>
                    <div style="display:inline-flex; align-items:center; gap:6px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-sick-log="${esc(l.id)}" style="padding:4px 9px;"><i data-lucide="pencil" style="width:13px;height:13px;"></i> Edit</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-del-sick-log="${esc(l.id)}" style="color:#dc2626; border-color:#fca5a5; padding:4px 9px;"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
                    </div>
                  </div>
                </div>
              `;
              }).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No medical cases logged yet.</div>'}
            </div>
          ` : `
            <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
              <table class="tms-table" style="width:100%;">
                <thead>
                  <tr>
                    <th>STUDENT</th>
                    <th>ID</th>
                    <th>DORM / SEAT</th>
                    <th>HEALTH STATUS</th>
                    <th>GUARDIAN CONTACT</th>
                    <th style="text-align:right;">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  ${pagedList.length ? pagedList.map((s) => {
                    const room = s.dormitoryId ? dormMap.get(s.dormitoryId) : null;
                    return `
                      <tr>
                        <td>
                          <div style="display:flex; align-items:center; gap:10px;">
                            ${renderStudentAvatar(s.fullName, s.photo, 38)}
                            <div>
                              <div style="font-weight:700;">${esc(s.fullName)}</div>
                              <div style="font-size:0.74rem; color:var(--text-muted);">${esc(s.level || 'No Level')} · ${esc(s.grade || 'No class')}</div>
                            </div>
                          </div>
                        </td>
                        <td><span class="tms-id-badge">${esc(s.admissionNo || '—')}</span></td>
                        <td style="font-size:0.82rem;">${room ? `${esc(room)}${s.dormSeatNo ? ' (' + esc(s.dormSeatNo) + ')' : ''}` : '—'}</td>
                        <td>
                          ${s.isSick ? `
                            <div><span class="badge badge-danger">Sick · ${esc(s.sickReason || 'Resting')}</span></div>
                            <div style="font-size:0.72rem; color:var(--text-muted); margin-top:3px;">Since ${fmtTs(s.sickSince)}${s.sickNotes ? ' · ' + esc(s.sickNotes) : ''}</div>
                          ` : '<span class="badge badge-success">Fit / Active</span>'}
                        </td>
                        <td class="font-mono" style="font-size:0.82rem;">
                          ${s.guardianPhone ? `<a href="tel:${esc(s.guardianPhone)}" style="color:#1A659F; text-decoration:none; font-weight:600;">${esc(s.guardianPhone)}</a>` : '—'}
                        </td>
                        <td style="text-align:right; white-space:nowrap;">
                          ${s.isSick ? `
                            <div style="display:inline-flex; align-items:center; gap:6px; justify-content:flex-end;">
                              <button type="button" class="btn btn-primary btn-sm" data-recover-stu="${esc(s.id)}"><i data-lucide="check-circle-2"></i> Mark Recovered</button>
                              <button type="button" class="btn btn-secondary btn-sm" data-edit-sick-stu="${esc(s.id)}" title="Edit sick reason / notes" style="padding:6px 9px;"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                              <button type="button" class="btn btn-secondary btn-sm" data-del-sick-stu="${esc(s.id)}" title="Delete sick entry" style="color:#dc2626; border-color:#fca5a5; padding:6px 9px;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                            </div>
                          ` : `
                            <button type="button" class="btn btn-secondary btn-sm" data-mark-sick="${esc(s.id)}" style="color:#dc2626;"><i data-lucide="heart-pulse"></i> Mark Sick</button>
                          `}
                        </td>
                      </tr>
                    `;
                  }).join('') : `<tr><td colspan="6" style="text-align:center; padding:32px; color:var(--text-muted);">${this._tab === 'sick' ? 'Great news — no students are currently marked sick!' : 'No matching students found.'}</td></tr>`}
                </tbody>
              </table>
            </div>
            <div class="ind-mobile-list ind-mode-active">
              ${pagedList.length ? pagedList.map((s) => `
                <div class="ind-mobile-row">
                  <div class="ind-mobile-row-top">
                    <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                      ${renderStudentAvatar(s.fullName, s.photo, 40)}
                      <div style="min-width:0;">
                        <div class="ind-mobile-row-title">${esc(s.fullName)}</div>
                        <div class="ind-mobile-row-sub">${esc(s.level || 'No Level')} · ${esc(s.admissionNo || '')}</div>
                      </div>
                    </div>
                    <span class="badge ${s.isSick ? 'badge-danger' : 'badge-success'}">${s.isSick ? esc(s.sickReason || 'Sick') : 'Fit'}</span>
                  </div>
                  <div class="ind-mobile-row-meta" style="flex-wrap:wrap; gap:8px;">
                    ${s.guardianPhone ? `<a href="tel:${esc(s.guardianPhone)}" class="ind-meta-phone">${esc(s.guardianPhone)}</a>` : '<span>No phone</span>'}
                    ${s.isSick
                      ? `<div style="display:inline-flex; align-items:center; gap:6px;">
                           <button type="button" class="btn btn-primary btn-sm" data-recover-stu="${esc(s.id)}">Recovered</button>
                           <button type="button" class="btn btn-secondary btn-sm" data-edit-sick-stu="${esc(s.id)}" title="Edit sick entry" style="padding:5px 9px;"><i data-lucide="pencil" style="width:13px;height:13px;"></i></button>
                           <button type="button" class="btn btn-secondary btn-sm" data-del-sick-stu="${esc(s.id)}" title="Delete sick entry" style="color:#dc2626; border-color:#fca5a5; padding:5px 9px;"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
                         </div>`
                      : `<button type="button" class="btn btn-secondary btn-sm" data-mark-sick="${esc(s.id)}" style="color:#dc2626;">Mark Sick</button>`}
                  </div>
                </div>
              `).join('') : `<div style="padding:28px 16px; text-align:center; color:var(--text-muted);">${this._tab === 'sick' ? 'No students currently marked sick.' : 'No students found.'}</div>`}
            </div>
          `}

          <div id="sick-pagination" style="margin-top:12px;">
            ${renderTablePagination({
              page: this._page,
              pageSize: this._pageSize,
              totalItems: activeList.length,
              pageSizeOptions: [10, 25, 50, 100],
              idPrefix: 'sick-pg'
            })}
          </div>
        </div>
      </div>
    `;

    this._bindEvents(container, filteredRoster, dormMap);
    UIComponents.refreshIcons();
  }

  static _bindEvents(container, filteredRoster, dormMap) {
    container.querySelector('#btn-sick-refresh')?.addEventListener('click', () => this.render(container));
    container.querySelector('#btn-sick-export')?.addEventListener('click', () => {
      const header = ['Admission No', 'Student', 'Level', 'Health Status', 'Reason', 'Notes', 'Dorm / Seat', 'Guardian Phone'];
      const rows = filteredRoster.map((s) => [
        s.admissionNo || '',
        s.fullName || '',
        s.level || '',
        s.isSick ? 'SICK' : 'Fit',
        s.sickReason || '',
        s.sickNotes || '',
        s.dormitoryId ? `${dormMap.get(s.dormitoryId) || ''} (${s.dormSeatNo || ''})` : '',
        s.guardianPhone || ''
      ]);
      downloadCsv(`TGCIS-Sickbay-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...rows]);
      UIComponents.showToast('Sick bay report exported.', 'success');
    });

    container.querySelectorAll('[data-sick-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._tab = btn.dataset.sickTab;
        this._page = 1;
        this.render(container);
      });
    });

    container.querySelector('#sick-filter-level')?.addEventListener('change', (e) => {
      this._levelFilter = e.target.value;
      this._page = 1;
      this.render(container);
    });

    let t = null;
    container.querySelector('#sick-filter-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        this._search = e.target.value;
        this._page = 1;
        this.render(container);
      }, 220);
    });

    container.querySelectorAll('.sick-stu-avatar[data-photo]').forEach((el) => {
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

    container.querySelectorAll('[data-mark-sick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = this._students.find((x) => x.id === btn.dataset.markSick);
        if (s) this.openMarkSickModal(s);
      });
    });

    container.querySelectorAll('[data-recover-stu]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const s = this._students.find((x) => x.id === btn.dataset.recoverStu);
        if (s) await this.markRecovered(s);
      });
    });

    container.querySelectorAll('[data-edit-sick-stu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = this._students.find((x) => x.id === btn.dataset.editSickStu);
        if (!s) return;
        const openLog = this._logs.find((l) => l.studentId === s.id && l.status === 'sick') || null;
        this.openEditSickModal(s, openLog);
      });
    });

    container.querySelectorAll('[data-del-sick-stu]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const s = this._students.find((x) => x.id === btn.dataset.delSickStu);
        if (s) await this.deleteSickCase(s);
      });
    });

    container.querySelectorAll('[data-edit-sick-log]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const log = this._logs.find((l) => String(l.id) === String(btn.dataset.editSickLog));
        if (!log) return;
        const s = this._students.find((x) => x.id === log.studentId) || null;
        this.openEditSickModal(s, log);
      });
    });

    container.querySelectorAll('[data-del-sick-log]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const log = this._logs.find((l) => String(l.id) === String(btn.dataset.delSickLog));
        if (log) await this.deleteSickLog(log);
      });
    });

    bindPaginationEvents(container.querySelector('#sick-pagination'), {
      onPageChange: (p) => { this._page = p; this.render(container); },
      onPageSizeChange: (sz) => { this._pageSize = sz; this._page = 1; this.render(container); }
    });
  }

  static openMarkSickModal(student) {
    const bodyHtml = `
      <div style="display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:12px; border:1px solid var(--border-color); background:var(--bg-subtle, #f8fafc); margin-bottom:14px;">
        ${renderStudentAvatar(student.fullName, student.photo, 52)}
        <div style="min-width:0;">
          <div style="font-weight:800; font-size:0.98rem; color:var(--text-main);">${esc(student.fullName)}</div>
          <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">
            <span class="font-mono" style="font-weight:700; color:#1A659F;">${esc(student.admissionNo || '—')}</span>
            · ${esc(student.level || 'No Level')}${student.grade ? ` · ${esc(student.grade)}` : ''}
          </div>
          <div style="font-size:0.74rem; color:var(--text-muted); margin-top:2px;">Mark as Sick / Resting and log care notes below.</div>
        </div>
      </div>
      <div style="margin-bottom:12px;">
        <div class="form-label" style="margin-bottom:6px;">Quick Symptom Presets</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${SICK_REASON_PRESETS.map((p) => `<button type="button" class="btn btn-secondary btn-sm sick-preset-chip" data-preset="${esc(p)}" style="font-size:0.75rem; padding:5px 10px;">${esc(p)}</button>`).join('')}
        </div>
      </div>
      <div class="form-group" style="margin-bottom:12px;">
        <label class="form-label">Reason / Condition *</label>
        <input class="form-input" id="sick-reason-inp" placeholder="e.g. Fever / High Temp" value="${esc(student.sickReason || '')}">
      </div>
      <div class="form-group">
        <label class="form-label">Care Notes / Medication Given</label>
        <textarea class="form-textarea" id="sick-notes-inp" rows="2" placeholder="Temperature, rest instruction, parent called...">${esc(student.sickNotes || '')}</textarea>
      </div>
    `;
    UIComponents.openModal({
      title: `Mark Student Sick — ${student.fullName}`,
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-sick-save" style="background:#dc2626; border-color:#dc2626;">Confirm Sick Status</button>
      `,
      maxWidth: '520px'
    });

    document.querySelectorAll('.sick-preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const inp = document.getElementById('sick-reason-inp');
        if (inp) inp.value = chip.dataset.preset;
      });
    });

    document.getElementById('btn-sick-save')?.addEventListener('click', async () => {
      const reason = document.getElementById('sick-reason-inp')?.value.trim();
      const notes = document.getElementById('sick-notes-inp')?.value.trim() || null;
      if (!reason) { UIComponents.showToast('Please select or enter a reason.', 'warning'); return; }
      const user = authService.getCurrentUser() || {};
      const nowIso = new Date().toISOString();
      await dbService.update('students', student.id, {
        isSick: true,
        sickReason: reason,
        sickNotes: notes,
        sickSince: nowIso,
        sickMarkedBy: user.name || user.email || 'Staff'
      });
      await dbService.insert('student_sick_logs', {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        studentId: student.id,
        studentName: student.fullName,
        admissionNo: student.admissionNo,
        reason,
        notes,
        status: 'sick',
        markedBy: user.name || user.email || 'Staff',
        markedAt: nowIso
      });
      await auditService.log('STUDENT_MARKED_SICK', 'SICKBAY', { student: student.fullName, reason }, student.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Marked ${student.fullName} as sick (${reason}).`, 'success');
      await this.render(this._container);
    });
  }

  static async markRecovered(student) {
    const user = authService.getCurrentUser() || {};
    const nowIso = new Date().toISOString();
    await dbService.update('students', student.id, {
      isSick: false,
      sickReason: null,
      sickNotes: null,
      sickRecoveredAt: nowIso
    });
    const openLog = this._logs.find((l) => l.studentId === student.id && l.status === 'sick');
    if (openLog && openLog.id) {
      await dbService.update('student_sick_logs', openLog.id, {
        status: 'recovered',
        recoveredBy: user.name || user.email || 'Staff',
        recoveredAt: nowIso
      });
    }
    await auditService.log('STUDENT_RECOVERED', 'SICKBAY', { student: student.fullName }, student.id);
    UIComponents.showToast(`${student.fullName} marked as recovered.`, 'success');
    await this.render(this._container);
  }

  static openEditSickModal(student, log = null) {
    const displayName = student?.fullName || log?.studentName || 'Student';
    const admNo = student?.admissionNo || log?.admissionNo || '—';
    const photo = student?.photo || '';
    const levelLabel = student?.level || 'No Level';
    const curReason = log?.reason ?? student?.sickReason ?? '';
    const curNotes = log?.notes ?? student?.sickNotes ?? '';
    const curStatus = log?.status || (student?.isSick ? 'sick' : 'recovered');

    const bodyHtml = `
      <div style="display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:12px; border:1px solid var(--border-color); background:var(--bg-subtle, #f8fafc); margin-bottom:14px;">
        ${renderStudentAvatar(displayName, photo, 52)}
        <div style="min-width:0;">
          <div style="font-weight:800; font-size:0.98rem; color:var(--text-main);">${esc(displayName)}</div>
          <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">
            <span class="font-mono" style="font-weight:700; color:#1A659F;">${esc(admNo)}</span>
            · ${esc(levelLabel)}
          </div>
          <div style="font-size:0.74rem; color:var(--text-muted); margin-top:2px;">Edit symptom reason, care notes, or case status.</div>
        </div>
      </div>
      <div style="margin-bottom:12px;">
        <div class="form-label" style="margin-bottom:6px;">Quick Symptom Presets</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${SICK_REASON_PRESETS.map((p) => `<button type="button" class="btn btn-secondary btn-sm sick-edit-preset" data-preset="${esc(p)}" style="font-size:0.75rem; padding:5px 10px;">${esc(p)}</button>`).join('')}
        </div>
      </div>
      <div class="form-group" style="margin-bottom:12px;">
        <label class="form-label">Reason / Condition *</label>
        <input class="form-input" id="sick-edit-reason" placeholder="e.g. Fever / High Temp" value="${esc(curReason)}">
      </div>
      <div class="form-group" style="margin-bottom:12px;">
        <label class="form-label">Care Notes / Medication Given</label>
        <textarea class="form-textarea" id="sick-edit-notes" rows="2" placeholder="Temperature, rest instruction, parent called...">${esc(curNotes)}</textarea>
      </div>
      ${log ? `
        <div class="form-group" style="margin:0;">
          <label class="form-label">Status</label>
          <select class="form-select" id="sick-edit-status">
            <option value="sick" ${curStatus === 'sick' ? 'selected' : ''}>Currently Sick</option>
            <option value="recovered" ${curStatus === 'recovered' ? 'selected' : ''}>Recovered</option>
          </select>
        </div>
      ` : ''}
    `;

    UIComponents.openModal({
      title: `Edit Sickbay Entry — ${displayName}`,
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-sick-edit-save"><i data-lucide="save"></i> Save Changes</button>
      `,
      maxWidth: '520px'
    });
    UIComponents.refreshIcons();

    document.querySelectorAll('.sick-edit-preset').forEach((chip) => {
      chip.addEventListener('click', () => {
        const inp = document.getElementById('sick-edit-reason');
        if (inp) inp.value = chip.dataset.preset;
      });
    });

    document.getElementById('btn-sick-edit-save')?.addEventListener('click', async () => {
      const reason = document.getElementById('sick-edit-reason')?.value.trim();
      const notes = document.getElementById('sick-edit-notes')?.value.trim() || null;
      const statusSel = document.getElementById('sick-edit-status');
      const nextStatus = statusSel ? statusSel.value : curStatus;
      if (!reason) {
        UIComponents.showToast('Please enter a reason.', 'warning');
        return;
      }

      const user = authService.getCurrentUser() || {};
      const nowIso = new Date().toISOString();

      if (log && log.id) {
        const logPatch = { reason, notes, status: nextStatus };
        if (nextStatus === 'recovered' && log.status !== 'recovered') {
          logPatch.recoveredBy = user.name || user.email || 'Staff';
          logPatch.recoveredAt = nowIso;
        } else if (nextStatus === 'sick') {
          logPatch.recoveredBy = null;
          logPatch.recoveredAt = null;
        }
        await dbService.update('student_sick_logs', log.id, logPatch);
      }

      // Sync student's current active sick status when editing active case
      if (student && student.id) {
        const isLatestOpen = !log || log.status === 'sick' || (this._logs.find((l) => l.studentId === student.id && l.status === 'sick')?.id === log.id);
        if (nextStatus === 'sick' && (isLatestOpen || student.isSick)) {
          await dbService.update('students', student.id, {
            isSick: true,
            sickReason: reason,
            sickNotes: notes,
            sickSince: student.sickSince || log?.markedAt || nowIso
          });
        } else if (nextStatus === 'recovered' && isLatestOpen && student.isSick) {
          await dbService.update('students', student.id, {
            isSick: false,
            sickReason: null,
            sickNotes: null,
            sickRecoveredAt: nowIso
          });
        }
      }

      await auditService.log('SICKBAY_ENTRY_UPDATED', 'SICKBAY', { student: displayName, reason, status: nextStatus }, student?.id || log?.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Updated sickbay entry for ${displayName}.`, 'success');
      await this.render(this._container);
    });
  }

  static async deleteSickCase(student) {
    const ok = await UIComponents.confirm({
      title: `Delete Sick Entry — ${student.fullName}?`,
      message: `This removes the current sick status and deletes the open Sickbay log for ${student.fullName} (does not record a recovery).`,
      confirmText: 'Delete Entry',
      icon: 'trash-2'
    });
    if (!ok) return;

    await dbService.update('students', student.id, {
      isSick: false,
      sickReason: null,
      sickNotes: null,
      sickSince: null,
      sickMarkedBy: null
    });

    const openLogs = this._logs.filter((l) => l.studentId === student.id && l.status === 'sick' && l.id);
    for (const ol of openLogs) {
      await dbService.delete('student_sick_logs', ol.id);
    }

    await auditService.log('SICKBAY_CASE_DELETED', 'SICKBAY', { student: student.fullName, deletedLogs: openLogs.length }, student.id);
    UIComponents.showToast(`Removed sick entry for ${student.fullName}.`, 'success');
    await this.render(this._container);
  }

  static async deleteSickLog(log) {
    const name = log.studentName || 'this student';
    const ok = await UIComponents.confirm({
      title: `Delete Sickbay Log — ${name}?`,
      message: `Permanently delete the sickbay record "${log.reason || 'Sick'}" for ${name}?${log.status === 'sick' ? ' The student will also be cleared back to Fit / Active.' : ''}`,
      confirmText: 'Delete Log',
      icon: 'trash-2'
    });
    if (!ok) return;

    if (log.id) {
      await dbService.delete('student_sick_logs', log.id);
    }

    if (log.status === 'sick' && log.studentId) {
      const otherOpen = this._logs.find((l) => l.studentId === log.studentId && l.id !== log.id && l.status === 'sick');
      if (otherOpen) {
        await dbService.update('students', log.studentId, {
          isSick: true,
          sickReason: otherOpen.reason || null,
          sickNotes: otherOpen.notes || null,
          sickSince: otherOpen.markedAt || otherOpen.createdAt || null
        });
      } else {
        await dbService.update('students', log.studentId, {
          isSick: false,
          sickReason: null,
          sickNotes: null,
          sickSince: null,
          sickMarkedBy: null
        });
      }
    }

    await auditService.log('SICKBAY_LOG_DELETED', 'SICKBAY', { student: name, reason: log.reason }, log.id);
    UIComponents.showToast(`Deleted sickbay log for ${name}.`, 'success');
    await this.render(this._container);
  }
}

export default SickbayModule;
