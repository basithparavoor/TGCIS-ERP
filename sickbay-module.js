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
                  </tr>
                </thead>
                <tbody>
                  ${pagedList.length ? pagedList.map((l) => `
                    <tr>
                      <td>
                        <div style="font-weight:700;">${esc(l.studentName || '—')}</div>
                        <div style="font-size:0.74rem; color:var(--text-muted);">${esc(l.admissionNo || '')}</div>
                      </td>
                      <td><strong>${esc(l.reason || '—')}</strong></td>
                      <td style="max-width:220px;">${esc(l.notes || '—')}</td>
                      <td><span class="badge ${l.status === 'recovered' ? 'badge-success' : 'badge-danger'}">${l.status === 'recovered' ? 'Recovered' : 'Sick'}</span></td>
                      <td style="font-size:0.8rem;"><div>${esc(l.markedBy || 'Staff')}</div><div style="color:var(--text-muted);">${fmtTs(l.markedAt || l.createdAt)}</div></td>
                      <td style="font-size:0.8rem;">${l.recoveredAt ? fmtTs(l.recoveredAt) : '—'}</td>
                    </tr>
                  `).join('') : `<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted);">No medical cases logged yet.</td></tr>`}
                </tbody>
              </table>
            </div>
            <div class="ind-mobile-list ind-mode-active">
              ${pagedList.length ? pagedList.map((l) => `
                <div class="ind-mobile-row">
                  <div class="ind-mobile-row-top">
                    <div>
                      <div class="ind-mobile-row-title">${esc(l.studentName || '—')}</div>
                      <div class="ind-mobile-row-sub">${esc(l.reason || '')}${l.notes ? ' · ' + esc(l.notes) : ''}</div>
                    </div>
                    <span class="badge ${l.status === 'recovered' ? 'badge-success' : 'badge-danger'}">${l.status === 'recovered' ? 'Recovered' : 'Sick'}</span>
                  </div>
                  <div class="ind-mobile-row-meta">
                    <span>Marked: ${fmtTs(l.markedAt || l.createdAt)}</span>
                    <span>${l.recoveredAt ? 'Recovered: ' + fmtTs(l.recoveredAt) : esc(l.markedBy || '')}</span>
                  </div>
                </div>
              `).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No medical cases logged yet.</div>'}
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
                          <div style="font-weight:700;">${esc(s.fullName)}</div>
                          <div style="font-size:0.74rem; color:var(--text-muted);">${esc(s.level || 'No Level')} · ${esc(s.grade || 'No class')}</div>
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
                        <td style="text-align:right;">
                          ${s.isSick ? `
                            <button type="button" class="btn btn-primary btn-sm" data-recover-stu="${esc(s.id)}"><i data-lucide="check-circle-2"></i> Mark Recovered</button>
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
                    <div>
                      <div class="ind-mobile-row-title">${esc(s.fullName)}</div>
                      <div class="ind-mobile-row-sub">${esc(s.level || 'No Level')} · ${esc(s.admissionNo || '')}</div>
                    </div>
                    <span class="badge ${s.isSick ? 'badge-danger' : 'badge-success'}">${s.isSick ? esc(s.sickReason || 'Sick') : 'Fit'}</span>
                  </div>
                  <div class="ind-mobile-row-meta">
                    ${s.guardianPhone ? `<a href="tel:${esc(s.guardianPhone)}" class="ind-meta-phone">${esc(s.guardianPhone)}</a>` : '<span>No phone</span>'}
                    ${s.isSick
                      ? `<button type="button" class="btn btn-primary btn-sm" data-recover-stu="${esc(s.id)}">Recovered</button>`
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

    bindPaginationEvents(container.querySelector('#sick-pagination'), {
      onPageChange: (p) => { this._page = p; this.render(container); },
      onPageSizeChange: (sz) => { this._pageSize = sz; this._page = 1; this.render(container); }
    });
  }

  static openMarkSickModal(student) {
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-muted); margin-bottom:12px;">
        Mark <strong style="color:var(--text-main);">${esc(student.fullName)}</strong> (${esc(student.admissionNo)}) as Sick / Resting.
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
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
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
}

export default SickbayModule;
