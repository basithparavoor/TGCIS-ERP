/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Student Leave & Outpass Governance Module
 * Records campus departures (Home, Town/Purchase, Doctor/Hospital, Family, Emergency),
 * permission granted by Assigned Level Staff / Principal / Mentor, exact departure &
 * return timestamps (DD/MM/YYYY hh:mm AM/PM), live & total duration out, and printable
 * Gate Pass slips. Automatically locks Attendance as ON LEAVE until marked RETURNED.
 */

import { dbService } from './supabase-client.js';
import { authService } from './auth-service.js';
import { PermissionEngine } from './permission-engine.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { downloadCsv, exportPdf, formatPdfFilename, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg } from './export-utils.js';
import { formatDateDDMMYYYY, formatDateTime12h, formatTime12h } from './config.js';
import { StudentLeaveService, LEAVE_TYPES, formatOutDuration, isOfficialLeave, isPrincipalOrAdmin } from './student-leave-service.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

function localTodayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toLocalDateFromIso(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return s.slice(0, 10);
}

function parseTimeTo24h(raw, fallback = '00:00') {
  if (!raw) return fallback;
  const s = String(raw).trim();
  const m12 = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = m12[2];
    const ap = m12[3].toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${min}`;
  }
  const m24 = s.match(/^(\d{1,2}):(\d{2})/);
  if (m24) {
    return `${String(parseInt(m24[1], 10)).padStart(2, '0')}:${m24[2]}`;
  }
  return fallback;
}

function parseLeaveTimeMs(raw, fallbackDate = '', fallbackTime = '00:00') {
  if (raw) {
    const s = String(raw).trim();
    // Explicit DD/MM/YYYY [optional , hh:mm AM/PM or HH:MM] check BEFORE Date() (prevents MM/DD swap!)
    const dmY = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?))?/i);
    if (dmY) {
      const dd = String(dmY[1]).padStart(2, '0');
      const mm = String(dmY[2]).padStart(2, '0');
      const yyyy = dmY[3];
      const hm = dmY[4] ? parseTimeTo24h(dmY[4], fallbackTime) : parseTimeTo24h(fallbackTime, '00:00');
      const parsed = new Date(`${yyyy}-${mm}-${dd}T${hm}:00`);
      if (!isNaN(parsed.getTime())) return parsed.getTime();
    }
    // ISO / YYYY-MM-DD[T| ]HH:MM
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d.getTime();
  }
  if (fallbackDate) {
    const fDate = String(fallbackDate).slice(0, 10);
    const hm = parseTimeTo24h(fallbackTime, '00:00');
    const dd = new Date(`${fDate}T${hm}:00`);
    if (!isNaN(dd.getTime())) return dd.getTime();
  }
  return NaN;
}

function toLocalDateFromMs(ms) {
  if (isNaN(ms)) return '';
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toLocalDateTimeInput(dateObj = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

export class StudentLeaveModule {
  static _students = [];
  static _staff = [];
  static _leaves = [];
  static _tab = 'active'; // 'active' | 'pending' | 'returned' | 'all'
  static _search = '';
  static _levelFilter = 'all';
  static _typeFilter = 'all';
  static _returnDateFilter = undefined; // defaults to today when viewing Returned History; '' = All Dates

  static async render(container) {
    this._container = container;
    if (!this._rtBound && typeof window !== 'undefined') {
      this._rtBound = true;
      window.addEventListener('tgcis_realtime_update', (ev) => {
        const tbl = ev?.detail?.table;
        if (tbl !== 'student_leaves' && tbl !== 'students') return;
        const activeCont = this._container;
        if (!activeCont || !document.body.contains(activeCont)) return;
        if (!activeCont.querySelector('#student-leave-table')) return;
        // Do not disrupt an open modal or active typing in search input
        if (document.querySelector('#global-modal-overlay.is-open, #global-modal-overlay[style*="display: flex"], #global-modal-overlay[style*="display:flex"]')) return;
        if (document.activeElement && document.activeElement.id === 'sl-search-input') return;
        this.render(activeCont);
      });
    }
    let rawStudents = [];
    let rawStaff = [];
    let rawLeaves = [];
    let rawLevelAssigns = [];
    const forceCloud = navigator.onLine !== false;
    try {
      [rawStudents, rawStaff, rawLeaves, rawLevelAssigns] = await Promise.all([
        dbService.select('students', null, false).catch(() => []),
        dbService.select('staff_directory').catch(() => []),
        StudentLeaveService.getLeaves(forceCloud).catch(() => []),
        dbService.select('staff_level_assignments').catch(() => [])
      ]);
    } catch (e) {
      console.warn('StudentLeaveModule load error:', e);
    }

    const assignedLevels = PermissionEngine.getUserAssignedLevels(rawLevelAssigns, rawStaff);
    const campusStudents = institutionService.filterByActiveSchool(rawStudents || []);
    this._students = PermissionEngine.filterByAssignedLevels(campusStudents, assignedLevels)
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));
    this._staff = (rawStaff || []).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const allowedStuIds = new Set(this._students.map((s) => s.id));
    const allowedAdmNos = new Set(this._students.map((s) => s.admissionNo).filter(Boolean));
    const restrictByLevel = Array.isArray(assignedLevels) && assignedLevels.length > 0;
    this._leaves = (rawLeaves || [])
      .filter((l) => {
        if (!restrictByLevel) return true;
        if (l.studentId && allowedStuIds.has(l.studentId)) return true;
        if (l.admissionNo && allowedAdmNos.has(l.admissionNo)) return true;
        return assignedLevels.some((lv) => String(lv).trim().toLowerCase() === String(l.level || '').trim().toLowerCase());
      })
      .sort((a, b) => {
      const ta = new Date(a.outAt || a.createdAt || a.fromDate || 0).getTime();
      const tb = new Date(b.outAt || b.createdAt || b.fromDate || 0).getTime();
      return tb - ta;
    });

    const activeLeaves = this._leaves.filter((l) => l.status === 'APPROVED_ON_LEAVE' && !l.actualReturn);
    const pendingLeaves = this._leaves.filter((l) => l.status === 'PENDING');
    const returnedLeaves = this._leaves.filter((l) => l.status === 'RETURNED' || Boolean(l.actualReturn));
    const todayIso = localTodayStr();
    if (this._returnDateFilter === undefined) this._returnDateFilter = todayIso;
    const returnedToday = returnedLeaves.filter((l) => toLocalDateFromIso(l.returnedAt || l.actualReturn || l.updatedAt) === todayIso);

    const curUser = authService.getCurrentUser() || {};
    const isAdmin = isPrincipalOrAdmin(curUser) || PermissionEngine.isSuperAdmin();

    const q = this._search.trim().toLowerCase();
    const lv = this._levelFilter;
    const tp = this._typeFilter;

    const studentMap = new Map(this._students.map((s) => [s.id, s]));
    const filterLeave = (l) => {
      const stu = studentMap.get(l.studentId) || {};
      const stLevel = l.level || stu.level || '';
      if (lv !== 'all' && stLevel !== lv) return false;
      if (tp !== 'all' && (l.leaveType || '').toLowerCase() !== tp.toLowerCase()) return false;
      if (this._tab === 'returned' && this._returnDateFilter) {
        const retDay = toLocalDateFromIso(l.returnedAt || l.actualReturn || l.updatedAt);
        if (retDay !== this._returnDateFilter) return false;
      }
      if (!q) return true;
      return [l.studentName, l.admissionNo, l.gatePassNo, l.leaveType, l.reason, l.destination, l.issuedBy, l.returnedMarkedBy, stLevel]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    };

    const listByTab = this._tab === 'active'
      ? activeLeaves
      : this._tab === 'pending'
        ? pendingLeaves
        : this._tab === 'returned'
          ? returnedLeaves
          : this._leaves;
    const displayed = listByTab.filter(filterLeave);

    const levels = Array.from(new Set(this._students.map((s) => s.level).filter(Boolean))).sort();
    const pendingQueueCount = (dbService.getQueue?.() || []).filter((q) => q && q.collection === 'student_leaves').length;

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Student Leave & Outpass',
          subtitle: 'Record campus departures (Home, Town/Purchase, Doctor), authorized staff/principal/mentor permission, return timestamps & exact time out.',
          breadcrumbs: [{ label: 'Students & Attendance' }, { label: 'Student Leave & Outpass' }],
          badge: pendingQueueCount > 0 ? `${pendingQueueCount} Pending Sync · ${activeLeaves.length} Out` : `${activeLeaves.length} Currently Out`,
          actionsHtml: `
            <button type="button" class="btn btn-secondary" id="btn-sl-refresh" title="Sync latest leaves from server"><i data-lucide="refresh-cw"></i> Sync</button>
            <button type="button" class="btn btn-secondary" id="btn-sl-export"><i data-lucide="download"></i> Export CSV</button>
            <button type="button" class="btn btn-primary" id="btn-sl-new"><i data-lucide="plus-circle"></i> Record Leave / Outpass</button>
          `
        })}

        <!-- KPI Row -->
        <div class="kpi-grid" style="margin-bottom:20px;">
          ${UIComponents.renderKpiCard({ title: 'Currently Out / On Leave', value: activeLeaves.length, icon: 'door-open', color: 'amber', subtitle: 'Attendance Locked' })}
          ${UIComponents.renderKpiCard({ title: 'Returned Today', value: returnedToday.length, icon: 'check-circle-2', color: 'emerald', subtitle: 'Back on Campus' })}
          ${UIComponents.renderKpiCard({ title: 'Pending Requests', value: pendingLeaves.length, icon: 'clock', color: 'purple', subtitle: 'Awaiting Permission' })}
          ${UIComponents.renderKpiCard({ title: 'Total Pass Records', value: this._leaves.length, icon: 'file-text', color: 'blue', subtitle: 'All Time History' })}
        </div>

        <!-- Tabs (auto-enhanced to dropdown by tab-dropdown.js) -->
        <div class="tms-segmented-tabs" style="margin-bottom:16px;">
          <button type="button" class="tms-tab-pill ${this._tab === 'active' ? 'active' : ''}" data-sl-tab="active">
            <i data-lucide="door-open"></i>
            <span>Currently Out / On Leave</span>
            <span class="tab-badge">${activeLeaves.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'pending' ? 'active' : ''}" data-sl-tab="pending">
            <i data-lucide="clock"></i>
            <span>Pending Approvals</span>
            <span class="tab-badge">${pendingLeaves.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'returned' ? 'active' : ''}" data-sl-tab="returned">
            <i data-lucide="corner-down-left"></i>
            <span>Returned History</span>
            <span class="tab-badge">${returnedLeaves.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'all' ? 'active' : ''}" data-sl-tab="all">
            <i data-lucide="list"></i>
            <span>All Records</span>
            <span class="tab-badge">${this._leaves.length}</span>
          </button>
        </div>

        <!-- Search & Filters Card -->
        <div class="card" style="margin-bottom:16px; padding:14px 16px;">
          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
            <div style="position:relative; flex:1 1 220px; min-width:0;">
              <input type="text" class="form-input" id="sl-search-input" value="${esc(this._search)}" placeholder="Search student, Reg ID, Gate Pass, staff, reason..." style="padding-left:36px; width:100%;">
              <i data-lucide="search" style="position:absolute; left:11px; top:50%; transform:translateY(-50%); width:15px; height:15px; color:var(--text-muted); pointer-events:none;"></i>
            </div>
            <select class="form-select" id="sl-level-filter" style="width:auto; min-width:140px;">
              <option value="all">All Levels</option>
              ${levels.map((lvName) => `<option value="${esc(lvName)}" ${this._levelFilter === lvName ? 'selected' : ''}>${esc(lvName)}</option>`).join('')}
            </select>
            <select class="form-select" id="sl-type-filter" style="width:auto; min-width:165px;">
              <option value="all">All Purposes</option>
              ${LEAVE_TYPES.map((t) => `<option value="${esc(t.label)}" ${this._typeFilter === t.label ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </select>
            ${this._tab === 'returned' ? `
              <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <input type="date" class="form-input" id="sl-return-date" value="${esc(this._returnDateFilter)}" title="Filter by Return Date" style="width:auto; min-width:162px;">
                <button type="button" class="btn btn-sm ${this._returnDateFilter === todayIso ? 'btn-primary' : 'btn-secondary'}" id="btn-sl-ret-today" style="border-radius:999px; font-weight:700;">Today</button>
                <button type="button" class="btn btn-sm ${!this._returnDateFilter ? 'btn-primary' : 'btn-secondary'}" id="btn-sl-ret-all" style="border-radius:999px; font-weight:700;">All Dates</button>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Main Ledger Table -->
        <div class="card">
          <div class="card-header" style="flex-wrap:wrap; gap:10px;">
            <div>
              <h3 class="card-title">${
                this._tab === 'active'
                  ? 'Students Currently Outside Campus'
                  : this._tab === 'pending'
                    ? 'Pending Leave Requests'
                    : this._tab === 'returned'
                      ? 'Returned Students Log & Duration Out'
                      : 'All Student Leave & Outpass Records'
              }</h3>
              <p class="card-desc">While a student is ON LEAVE, Attendance automatically locks them as <strong>LEAVE</strong> until marked returned.</p>
            </div>
            <span class="badge badge-info">${displayed.length} Record(s)</span>
          </div>

          <div class="table-responsive">
            <table class="tms-table" id="student-leave-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Gate Pass / Type</th>
                  <th>Reason &amp; Destination</th>
                  <th>Permission By</th>
                  <th>Out Date &amp; Time</th>
                  <th>Return Date &amp; Time</th>
                  <th>Time Out</th>
                  <th>Status</th>
                  <th style="text-align:right;">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${displayed.length ? displayed.map((l) => {
                  const isActive = l.status === 'APPROVED_ON_LEAVE' && !l.actualReturn;
                  const isReturned = l.status === 'RETURNED' || Boolean(l.actualReturn);
                  const isPending = l.status === 'PENDING';
                  const stu = studentMap.get(l.studentId) || (l.admissionNo ? (this._students || []).find((x) => x.admissionNo === l.admissionNo) : null) || {};
                  const stuPhoto = stu.photo || stu.photoUrl || stu.photoDataUrl || stu.avatar || l.studentPhoto || '';
                  const stuName = l.studentName || stu.fullName || '—';
                  const stuReg = l.admissionNo || stu.admissionNo || '';
                  const stuLevel = l.level || stu.level || '';
                  const stuInitials = String(stuName).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || 'ST';
                  const stuAvatarHtml = stuPhoto
                    ? `<div style="width:36px; height:36px; border-radius:50%; overflow:hidden; flex-shrink:0; background:#eef5fa; color:#1A659F; font-weight:800; font-size:0.72rem; display:flex; align-items:center; justify-content:center; border:1.5px solid #bfdbfe;"><img src="${esc(stuPhoto)}" alt="${esc(stuName)}" data-att-photo-popup="1" data-photo-name="${esc(stuName)}" data-photo-reg="${esc(stuReg)}" data-photo-level="${esc(stuLevel)}" style="width:100%; height:100%; object-fit:cover; cursor:zoom-in;" onerror="this.parentElement.textContent='${esc(stuInitials)}';"></div>`
                    : `<div style="width:36px; height:36px; border-radius:50%; flex-shrink:0; background:rgba(26,101,159,0.1); color:#1A659F; font-weight:800; font-size:0.72rem; display:flex; align-items:center; justify-content:center; border:1.5px solid rgba(26,101,159,0.22);">${esc(stuInitials)}</div>`;
                  const outDisplay = l.outAt ? formatDateTime12h(l.outAt) : (l.fromDate ? formatDateDDMMYYYY(l.fromDate) : '—');
                  const retDisplay = isReturned
                    ? (l.returnedAt ? formatDateTime12h(l.returnedAt) : esc(l.actualReturn || '—'))
                    : (l.expectedReturn ? `<span style="color:var(--text-muted); font-size:0.78rem;">Exp: ${esc(l.expectedReturn)}</span>` : '—');
                  const durationStr = isReturned
                    ? (l.durationOut || (l.outAt && l.returnedAt ? formatOutDuration(l.outAt, l.returnedAt) : '—'))
                    : (isActive && l.outAt ? `<span style="color:#d97706; font-weight:700;">${esc(formatOutDuration(l.outAt))} (live)</span>` : `${l.totalDays || 1} day(s)`);

                  const isOfficial = isOfficialLeave(l);
                  const statusBadge = isActive
                    ? (isOfficial
                      ? `<span class="badge" style="background:#EFF6FF; color:#1A659F; border:1.5px solid #1A659F; font-weight:800;">OFFICIAL LEAVE</span>`
                      : `<span class="badge" style="background:#FEF3C7; color:#92400E; border:1px solid #F59E0B; font-weight:800;">ON LEAVE</span>`)
                    : isReturned
                      ? `<span class="badge badge-success">RETURNED</span>${isOfficial ? '<div style="font-size:0.65rem; color:#1A659F; font-weight:800; margin-top:2px;">Official Leave</div>' : ''}`
                      : isPending
                        ? (isOfficial
                          ? `<span class="badge" style="background:#EFF6FF; color:#1A659F; border:1px dashed #1A659F; font-weight:800;">PENDING PRINCIPAL</span>`
                          : `<span class="badge badge-warning">PENDING</span>`)
                        : `<span class="badge badge-danger">${esc(l.status || 'REJECTED')}</span>`;
                  const curUser = authService.getCurrentUser() || {};
                  const canApproveThis = !isOfficial || isPrincipalOrAdmin(curUser) || PermissionEngine.isSuperAdmin();

                  return `
                    <tr>
                      <td>
                        <div style="display:flex; align-items:center; gap:10px;">
                          ${stuAvatarHtml}
                          <div style="min-width:0;">
                            <div style="font-weight:700;">${esc(stuName)}</div>
                            <div style="font-size:0.74rem; color:var(--text-muted);">${esc(stuReg)}${stuLevel ? ` · ${esc(stuLevel)}` : ''}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div class="font-mono" style="font-weight:700; font-size:0.8rem;">${esc(l.gatePassNo || l.id)}</div>
                        <div style="font-size:0.74rem; color:var(--text-muted);">${esc(l.leaveType || 'Outpass')}</div>
                      </td>
                      <td>
                        <div style="font-weight:600; font-size:0.82rem;">${esc(l.destination || l.leaveType || '—')}</div>
                        <div style="font-size:0.74rem; color:var(--text-muted); max-width:190px; white-space:normal;">${esc(l.reason || '')}</div>
                      </td>
                      <td>
                        <div style="font-weight:600; font-size:0.82rem;">${esc(l.issuedBy || '—')}</div>
                        ${l.issuedByRole ? `<div style="font-size:0.72rem; color:var(--text-muted);">${esc(l.issuedByRole)}</div>` : ''}
                      </td>
                      <td class="font-mono" style="font-size:0.78rem;">${esc(outDisplay)}</td>
                      <td style="font-size:0.78rem;">
                        ${isReturned ? `<span class="font-mono" style="color:#059669; font-weight:700;">${retDisplay}</span>` : retDisplay}
                        ${l.returnedMarkedBy ? `<div style="font-size:0.7rem; color:var(--text-muted);">By: ${esc(l.returnedMarkedBy)}</div>` : ''}
                      </td>
                      <td style="font-size:0.8rem; font-weight:700;">${durationStr}</td>
                      <td>${statusBadge}</td>
                      <td style="white-space:nowrap; text-align:right;">
                        <div style="display:inline-flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                          ${isActive ? `
                            <button type="button" class="btn btn-primary btn-sm btn-sl-return" data-id="${esc(l.id)}" title="Mark Student Returned">
                              <i data-lucide="corner-down-left"></i> Mark Returned
                            </button>
                          ` : ''}
                          ${isPending ? `
                            ${canApproveThis ? `
                              <button type="button" class="btn btn-primary btn-sm btn-sl-approve" data-id="${esc(l.id)}" title="${isOfficial ? 'Principal Verify & Approve Official Leave' : 'Approve & Issue Outpass'}">
                                <i data-lucide="check"></i> ${isOfficial ? 'Verify Official' : 'Approve'}
                              </button>
                              <button type="button" class="btn btn-secondary btn-sm btn-sl-reject" data-id="${esc(l.id)}" style="color:#dc2626;" title="Reject">
                                <i data-lucide="x"></i>
                              </button>
                            ` : `<span style="font-size:0.7rem; color:#1A659F; font-weight:700; padding:4px 8px;">Awaiting Principal</span>`}
                          ` : ''}
                          ${(isAdmin && (isActive || isReturned)) ? `
                            <button type="button" class="btn btn-secondary btn-sm btn-sl-missed-att" data-id="${esc(l.id)}" style="color:#1A659F; border-color:rgba(26,101,159,0.4);" title="View attendances held during this leave &amp; mark Present">
                              <i data-lucide="calendar-check"></i> Leave Att.
                            </button>
                          ` : ''}
                          <button type="button" class="btn btn-secondary btn-sm btn-sl-edit" data-id="${esc(l.id)}" title="Edit Leave / Purpose / Return Details">
                            <i data-lucide="pencil"></i>
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm btn-sl-print" data-id="${esc(l.id)}" title="Print Gate Pass">
                            <i data-lucide="printer"></i>
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm btn-sl-del" data-id="${esc(l.id)}" style="color:#dc2626;" title="Delete Record">
                            <i data-lucide="trash-2"></i>
                          </button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('') : `
                  <tr>
                    <td colspan="9" style="text-align:center; padding:32px; color:var(--text-muted);">
                      No leave or outpass records found in this view. Click <strong>Record Leave / Outpass</strong> to log a campus departure.
                    </td>
                  </tr>
                `}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    this.bindEvents(container);
    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
  }

  static bindEvents(container) {
    container.querySelectorAll('[data-sl-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._tab = btn.dataset.slTab;
        if (this._tab === 'returned' && this._returnDateFilter === undefined) {
          this._returnDateFilter = localTodayStr();
        }
        this.render(container);
      });
    });

    container.querySelector('#sl-return-date')?.addEventListener('change', (e) => {
      this._returnDateFilter = e.target.value;
      this.render(container);
    });
    container.querySelector('#btn-sl-ret-today')?.addEventListener('click', () => {
      this._returnDateFilter = localTodayStr();
      this.render(container);
    });
    container.querySelector('#btn-sl-ret-all')?.addEventListener('click', () => {
      this._returnDateFilter = '';
      this.render(container);
    });

    container.querySelector('#sl-search-input')?.addEventListener('input', (e) => {
      this._search = e.target.value;
      const caret = e.target.selectionStart;
      this.render(container).then(() => {
        const inp = container.querySelector('#sl-search-input');
        if (inp) {
          inp.focus();
          try { inp.setSelectionRange(caret, caret); } catch (_) {}
        }
      });
    });

    container.querySelector('#sl-level-filter')?.addEventListener('change', (e) => {
      this._levelFilter = e.target.value;
      this.render(container);
    });

    container.querySelector('#sl-type-filter')?.addEventListener('change', (e) => {
      this._typeFilter = e.target.value;
      this.render(container);
    });

    container.querySelector('#btn-sl-refresh')?.addEventListener('click', async () => {
      try {
        if (typeof dbService.processQueue === 'function') await dbService.processQueue();
        await dbService.select('student_leaves', null, true);
        await this.render(container);
        UIComponents.showToast('Leave & Outpass synced with campus server.', 'success');
      } catch (err) {
        UIComponents.showToast(`Sync failed: ${err?.message || 'Check internet'}`, 'danger');
      }
    });

    container.querySelector('#btn-sl-new')?.addEventListener('click', () => {
      this.openIssueOutpassModal(container);
    });

    container.querySelector('#btn-sl-export')?.addEventListener('click', () => {
      const headers = ['Gate Pass', 'Student', 'Reg ID', 'Level', 'Purpose', 'Destination', 'Reason', 'Permission By', 'Authority Role', 'Out Date & Time', 'Return Date & Time', 'Time Out', 'Verified Return By', 'Status'];
      const rows = this._leaves.map((l) => [
        l.gatePassNo || l.id,
        l.studentName || '',
        l.admissionNo || '',
        l.level || '',
        l.leaveType || '',
        l.destination || '',
        l.reason || '',
        l.issuedBy || '',
        l.issuedByRole || '',
        l.outAt ? formatDateTime12h(l.outAt) : formatDateDDMMYYYY(l.fromDate),
        l.returnedAt ? formatDateTime12h(l.returnedAt) : (l.actualReturn || ''),
        l.durationOut || (l.outAt && !l.actualReturn ? formatOutDuration(l.outAt) + ' (live)' : ''),
        l.returnedMarkedBy || '',
        l.status || ''
      ]);
      downloadCsv(`TGCIS-Student-Leaves-${new Date().toISOString().split('T')[0]}.csv`, headers, rows);
    });

    container.querySelectorAll('.btn-sl-return').forEach((btn) => {
      btn.addEventListener('click', () => {
        const leave = this._leaves.find((l) => l.id === btn.dataset.id);
        if (leave) this.openMarkReturnModal(leave, container);
      });
    });

    container.querySelectorAll('.btn-sl-approve').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const leave = this._leaves.find((l) => l.id === btn.dataset.id);
        if (!leave) return;
        const user = authService.getCurrentUser() || {};
        if (isOfficialLeave(leave) && !isPrincipalOrAdmin(user) && !PermissionEngine.isSuperAdmin()) {
          UIComponents.showToast('Only the Principal or Admin can verify and approve an Official Leave.', 'warning');
          return;
        }
        const nowIso = new Date().toISOString();
        const updates = {
          status: 'APPROVED_ON_LEAVE',
          issuedBy: user.name || 'Staff Faculty',
          issuedByRole: user.title || user.role || 'Staff',
          outAt: leave.outAt || nowIso,
          issuedAt: formatDateTime12h(nowIso),
          gatePassNo: leave.gatePassNo || `GP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
          updatedAt: nowIso
        };
        const activeSchool = institutionService.getActiveSchoolId();
        const schoolId = leave.school_id || leave.schoolId || (activeSchool && activeSchool !== 'all' ? activeSchool : 'tgcis');
        const fullRecord = {
          ...leave,
          ...updates,
          school_id: schoolId,
          studentName: leave.studentName || 'Student',
          leaveType: leave.leaveType || 'Outpass',
          reason: leave.reason || leave.leaveType || 'Campus Leave',
          fromDate: leave.fromDate || nowIso.slice(0, 10),
          toDate: leave.toDate || leave.fromDate || nowIso.slice(0, 10)
        };
        const saved = await dbService.upsert('student_leaves', fullRecord);
        if (saved && saved._syncError) {
          UIComponents.showToast(`Cloud sync failed: ${saved._syncError}`, 'danger');
          return;
        }
        try { await dbService.update('students', leave.studentId, { leaveStatus: 'approved', activeLeaveId: leave.id }); } catch (_) {}
        UIComponents.showToast(`Approved & Gate Pass issued for ${leave.studentName}. Attendance locked as ON LEAVE.`, 'success');
        this.render(container);
      });
    });

    container.querySelectorAll('.btn-sl-reject').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const leave = this._leaves.find((l) => l.id === btn.dataset.id);
        if (!leave) return;
        const user = authService.getCurrentUser() || {};
        await StudentLeaveService.rejectLeave(leave.id, { rejectedBy: user.name || 'Staff' });
        UIComponents.showToast(`Leave request for ${leave.studentName} rejected.`, 'info');
        this.render(container);
      });
    });

    container.querySelectorAll('.btn-sl-edit').forEach((btn) => {
      btn.addEventListener('click', () => {
        const leave = this._leaves.find((l) => l.id === btn.dataset.id);
        if (leave) this.openEditLeaveModal(leave, container);
      });
    });

    container.querySelectorAll('.btn-sl-missed-att').forEach((btn) => {
      btn.addEventListener('click', () => {
        const leave = this._leaves.find((l) => l.id === btn.dataset.id);
        if (leave) this.openMissedAttendanceModal(leave);
      });
    });

    container.querySelectorAll('.btn-sl-print').forEach((btn) => {
      btn.addEventListener('click', () => {
        const leave = this._leaves.find((l) => l.id === btn.dataset.id);
        if (leave) this.printGatePass(leave);
      });
    });

    container.querySelectorAll('.btn-sl-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const leave = this._leaves.find((l) => l.id === btn.dataset.id);
        if (!leave) return;
        const ok = await UIComponents.confirm({
          title: 'Delete Leave Record?',
          message: `Delete gate pass ${leave.gatePassNo || leave.id} for ${leave.studentName || 'this student'}? This action cannot be undone.`,
          confirmText: 'Delete Record',
          cancelText: 'Cancel',
          type: 'danger',
          icon: 'trash-2'
        });
        if (!ok) return;
        await dbService.delete('student_leaves', leave.id);
        if (leave.status === 'APPROVED_ON_LEAVE' && !leave.actualReturn) {
          try { await dbService.update('students', leave.studentId, { leaveStatus: null, activeLeaveId: null }); } catch (_) {}
        }
        UIComponents.showToast('Leave record deleted.', 'info');
        this.render(container);
      });
    });
  }

  static openIssueOutpassModal(container) {
    const user = authService.getCurrentUser() || {};
    const now = new Date();
    const defaultOut = toLocalDateTimeInput(now);
    const defaultExp = toLocalDateTimeInput(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0));
    const [defaultOutDate, defaultOutTime] = defaultOut.split('T');
    const [defaultExpDate, defaultExpTime] = defaultExp.split('T');

    const staffOptions = this._staff.map((st) => {
      const label = `${st.name}${st.designation ? ` (${st.designation})` : ''}`;
      return `<option value="${esc(st.name)}" data-role="${esc(st.designation || st.role || 'Staff')}" ${user.name === st.name ? 'selected' : ''}>${esc(label)}</option>`;
    }).join('');

    const levelOptions = Array.from(new Set(
      (this._students || []).map((s) => String(s.level || '').trim()).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const bodyHtml = `
      <form id="form-issue-outpass" style="display:flex; flex-direction:column; gap:14px;">
        <div class="form-group" style="margin:0; display:flex; flex-direction:column; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <label class="form-label" style="font-weight:700; margin:0;">Select Student *</label>
            <span id="sl-f-match-count" style="font-size:0.72rem; font-weight:700; color:#1A659F; background:#EEF5FA; border:1px solid #BFDBFE; border-radius:999px; padding:2px 9px;">${this._students.length} students</span>
          </div>

          <div style="display:grid; grid-template-columns:minmax(150px, 1.5fr) minmax(130px, 1fr); gap:8px;">
            <div style="position:relative;">
              <i data-lucide="search" style="position:absolute; left:11px; top:50%; transform:translateY(-50%); width:14px; height:14px; color:var(--text-muted, #64748B); pointer-events:none;"></i>
              <input type="search" class="form-input" id="sl-f-student-search" placeholder="Search name, Reg ID, or phone..." style="padding-left:34px; height:40px; border-radius:10px; margin:0;">
            </div>
            <select class="form-select" id="sl-f-level-filter" style="height:40px; border-radius:10px; margin:0;">
              <option value="all">All Levels (${this._students.length})</option>
              ${levelOptions.map((lv) => {
                const cnt = this._students.filter((s) => String(s.level || '').trim() === lv).length;
                return `<option value="${esc(lv)}">${esc(lv)} (${cnt})</option>`;
              }).join('')}
            </select>
          </div>

          <input type="hidden" id="sl-f-student" value="">
          <div id="sl-f-selected-card" style="display:none; align-items:center; justify-content:space-between; gap:10px; padding:9px 12px; border-radius:11px; border:1.5px solid #1A659F; background:#EFF6FF;"></div>
          <div id="sl-f-student-list" style="max-height:190px; overflow-y:auto; display:flex; flex-direction:column; gap:6px; border:1px solid var(--border-color, #E2E8F0); border-radius:11px; padding:6px; background:var(--surface-hover, #F8FAFC);"></div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Purpose / Leave Type *</label>
            <select class="form-select" id="sl-f-type" required>
              ${LEAVE_TYPES.map((t) => `<option value="${esc(t.label)}">${esc(t.label)}</option>`).join('')}
            </select>
            <div id="sl-f-official-note" style="display:none; margin-top:6px; padding:7px 10px; border-radius:9px; background:rgba(26,101,159,0.1); border:1px solid rgba(26,101,159,0.35); color:#1A659F; font-size:0.74rem; font-weight:700;">
              ${(isPrincipalOrAdmin(user) || PermissionEngine.isSuperAdmin())
                ? 'Official Leave: Approved immediately by Principal/Admin. Shows in BLUE while taking attendance and counts as PRESENT in reports.'
                : 'Official Leave: Will be submitted to Principal for verification. Once approved, it shows in BLUE and counts as PRESENT in reports.'}
            </div>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Destination / Place *</label>
            <input type="text" class="form-input" id="sl-f-dest" placeholder="e.g. Home, Tapan Town, Hospital" required>
          </div>
        </div>

        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Reason / Notes</label>
          <input type="text" class="form-input" id="sl-f-reason" placeholder="e.g. Dental checkup, Purchasing books, Family visit">
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Permission Granted By *</label>
            <select class="form-select" id="sl-f-staff" required>
              <option value="${esc(user.name || 'Principal')}" data-role="${esc(user.title || user.role || 'Staff')}" selected>${esc(user.name || 'Current Staff')} (Current User)</option>
              ${staffOptions}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Authority Role *</label>
            <select class="form-select" id="sl-f-role" required>
              <option value="Assigned Level Staff">Assigned Level Staff</option>
              <option value="Principal">Principal</option>
              <option value="Mentor">Mentor</option>
              <option value="Hostel Warden">Hostel Warden</option>
              <option value="Admin">Administrator</option>
            </select>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:12px;">
          <div style="border:1px solid rgba(148,163,184,0.3); border-radius:12px; padding:10px 12px; background:rgba(26,101,159,0.04);">
            <div style="font-size:0.78rem; font-weight:800; color:var(--text-main, #0f172a); margin-bottom:8px;">Out Date &amp; Time *</div>
            <div style="display:grid; grid-template-columns:minmax(0,1.25fr) minmax(0,1fr); gap:8px;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:0.7rem; font-weight:700; color:var(--text-muted); margin-bottom:4px;">Date</label>
                <input type="date" class="form-input" id="sl-f-out-date" value="${defaultOutDate}" required>
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:0.7rem; font-weight:700; color:var(--text-muted); margin-bottom:4px;">Time</label>
                <input type="time" class="form-input" id="sl-f-out-time" value="${defaultOutTime}" required>
              </div>
            </div>
          </div>
          <div style="border:1px solid rgba(148,163,184,0.3); border-radius:12px; padding:10px 12px; background:rgba(26,101,159,0.04);">
            <div style="font-size:0.78rem; font-weight:800; color:var(--text-main, #0f172a); margin-bottom:8px;">Expected Return</div>
            <div style="display:grid; grid-template-columns:minmax(0,1.25fr) minmax(0,1fr); gap:8px;">
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:0.7rem; font-weight:700; color:var(--text-muted); margin-bottom:4px;">Date</label>
                <input type="date" class="form-input" id="sl-f-exp-date" value="${defaultExpDate}">
              </div>
              <div class="form-group" style="margin:0;">
                <label class="form-label" style="font-size:0.7rem; font-weight:700; color:var(--text-muted); margin-bottom:4px;">Time</label>
                <input type="time" class="form-input" id="sl-f-exp-time" value="${defaultExpTime}">
              </div>
            </div>
          </div>
        </div>

        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Guardian / Contact Phone</label>
          <input type="tel" class="form-input font-mono" id="sl-f-phone" placeholder="Auto-filled from student record">
        </div>
      </form>
    `;

    UIComponents.openModal({
      title: 'Record Student Leave / Outpass Permission',
      bodyHtml,
      maxWidth: '680px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-sl-save-outpass"><i data-lucide="check-circle-2"></i> Issue Gate Pass &amp; Mark Out</button>
      `
    });

    const stuHidden = document.getElementById('sl-f-student');
    const stuSearch = document.getElementById('sl-f-student-search');
    const stuLevelSel = document.getElementById('sl-f-level-filter');
    const stuListEl = document.getElementById('sl-f-student-list');
    const stuSelectedCard = document.getElementById('sl-f-selected-card');
    const stuCountBadge = document.getElementById('sl-f-match-count');
    const phoneInp = document.getElementById('sl-f-phone');
    let selectedStudent = null;

    const getAvatarHtml = (s, size = 34) => {
      const url = s.photo || s.photoUrl || s.photoDataUrl || s.avatar || '';
      const initials = String(s.fullName || 'S').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
      return `<div style="width:${size}px; height:${size}px; border-radius:50%; overflow:hidden; flex-shrink:0; background:#EEF5FA; color:#1A659F; font-weight:800; font-size:0.72rem; display:flex; align-items:center; justify-content:center; border:1.5px solid #BFDBFE;">${url ? `<img src="${esc(url)}" alt="${esc(s.fullName)}" style="width:100%;height:100%;object-fit:cover;" onerror="this.parentElement.textContent='${esc(initials)}';">` : esc(initials)}</div>`;
    };

    const renderSelectedBanner = () => {
      if (!stuSelectedCard) return;
      if (!selectedStudent) {
        stuSelectedCard.style.display = 'none';
        stuSelectedCard.innerHTML = '';
        return;
      }
      stuSelectedCard.style.display = 'flex';
      stuSelectedCard.innerHTML = `
        <div style="display:flex; align-items:center; gap:9px; min-width:0; flex:1;">
          ${getAvatarHtml(selectedStudent, 36)}
          <div style="min-width:0;">
            <div style="font-weight:800; font-size:0.86rem; color:#0B2239; overflow-wrap:anywhere;">${esc(selectedStudent.fullName)}</div>
            <div style="font-size:0.72rem; color:#1A659F; font-weight:700;">${esc(selectedStudent.admissionNo || 'No ID')}${selectedStudent.level ? ` · ${esc(selectedStudent.level)}` : ''}</div>
          </div>
        </div>
        <button type="button" id="sl-f-clear-selected" class="btn btn-secondary btn-xs" style="border-radius:999px; font-weight:700; flex-shrink:0;">Change</button>
      `;
      document.getElementById('sl-f-clear-selected')?.addEventListener('click', () => {
        selectedStudent = null;
        if (stuHidden) stuHidden.value = '';
        renderSelectedBanner();
        if (stuListEl) stuListEl.style.display = 'flex';
        renderStudentPicker();
      });
    };

    const renderStudentPicker = () => {
      if (!stuListEl) return;
      const q = (stuSearch?.value || '').trim().toLowerCase();
      const lv = stuLevelSel?.value || 'all';
      const filtered = (this._students || []).filter((s) => {
        if (lv !== 'all' && String(s.level || '').trim() !== lv) return false;
        if (q && !`${s.fullName || ''} ${s.admissionNo || ''} ${s.level || ''} ${s.guardianPhone || s.parentPhone || ''}`.toLowerCase().includes(q)) return false;
        return true;
      }).sort((a, b) => String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true }));

      if (stuCountBadge) stuCountBadge.textContent = `${filtered.length} ${filtered.length === 1 ? 'student' : 'students'}`;
      if (!filtered.length) {
        stuListEl.innerHTML = `<div style="padding:18px; text-align:center; font-size:0.82rem; color:var(--text-muted, #64748B);">No students match this filter / search.</div>`;
        return;
      }

      stuListEl.innerHTML = filtered.map((s) => {
        const isSel = selectedStudent && selectedStudent.id === s.id;
        return `
          <button type="button" class="sl-stu-opt" data-sid="${esc(s.id)}" style="width:100%; display:flex; align-items:center; justify-content:space-between; gap:9px; padding:8px 10px; border-radius:10px; border:1.5px solid ${isSel ? '#1A659F' : 'var(--border-color, #E2E8F0)'}; background:${isSel ? '#EFF6FF' : 'var(--card-bg, #FFFFFF)'}; text-align:left; cursor:pointer; font-family:inherit;">
            <div style="display:flex; align-items:center; gap:9px; min-width:0; flex:1;">
              ${getAvatarHtml(s, 34)}
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.84rem; color:var(--text-primary, #0F172A); line-height:1.2; overflow-wrap:anywhere;">${esc(s.fullName)}</div>
                <div style="font-size:0.71rem; color:var(--text-secondary, #64748B);">${esc(s.admissionNo || 'No ID')}${s.level ? ` · ${esc(s.level)}` : ''}</div>
              </div>
            </div>
            <span style="font-size:0.7rem; font-weight:800; color:${isSel ? '#1A659F' : '#64748B'}; flex-shrink:0;">${isSel ? 'Selected ✓' : 'Select'}</span>
          </button>
        `;
      }).join('');

      stuListEl.querySelectorAll('.sl-stu-opt').forEach((btn) => btn.addEventListener('click', () => {
        const found = (this._students || []).find((x) => x.id === btn.dataset.sid);
        if (!found) return;
        selectedStudent = found;
        if (stuHidden) stuHidden.value = found.id;
        if (phoneInp && !phoneInp.value) phoneInp.value = found.guardianPhone || found.parentPhone || '';
        renderSelectedBanner();
        stuListEl.style.display = 'none';
      }));
    };

    stuSearch?.addEventListener('input', () => {
      if (stuListEl) stuListEl.style.display = 'flex';
      renderStudentPicker();
    });
    stuLevelSel?.addEventListener('change', () => {
      if (stuListEl) stuListEl.style.display = 'flex';
      renderStudentPicker();
    });
    renderStudentPicker();

    const syncOfficialNote = () => {
      const tp = document.getElementById('sl-f-type')?.value || '';
      const note = document.getElementById('sl-f-official-note');
      const saveBtn = document.getElementById('btn-sl-save-outpass');
      const off = isOfficialLeave({ leaveType: tp });
      const canAutoApprove = isPrincipalOrAdmin(user) || PermissionEngine.isSuperAdmin();
      if (note) note.style.display = off ? 'block' : 'none';
      if (saveBtn) {
        saveBtn.innerHTML = off && !canAutoApprove
          ? '<i data-lucide="send"></i> Submit for Principal Verification'
          : '<i data-lucide="check-circle-2"></i> Issue Gate Pass &amp; Mark Out';
        UIComponents.refreshIcons();
      }
    };
    document.getElementById('sl-f-type')?.addEventListener('change', syncOfficialNote);
    syncOfficialNote();

    document.getElementById('btn-sl-save-outpass')?.addEventListener('click', async () => {
      const studentId = stuHidden?.value || selectedStudent?.id || '';
      const leaveType = document.getElementById('sl-f-type')?.value || 'Home Visit';
      const destination = document.getElementById('sl-f-dest')?.value?.trim() || leaveType;
      const reason = document.getElementById('sl-f-reason')?.value?.trim() || destination;
      const issuedBy = document.getElementById('sl-f-staff')?.value || user.name || 'Staff';
      const issuedByRole = document.getElementById('sl-f-role')?.value || 'Assigned Level Staff';
      const outDateVal = (document.getElementById('sl-f-out-date')?.value || '').trim();
      const outTimeVal = (document.getElementById('sl-f-out-time')?.value || '').trim();
      const expDateVal = (document.getElementById('sl-f-exp-date')?.value || '').trim();
      const expTimeVal = (document.getElementById('sl-f-exp-time')?.value || '').trim();
      const outRaw = outDateVal && outTimeVal ? `${outDateVal}T${outTimeVal}` : '';
      const expRaw = expDateVal ? `${expDateVal}T${expTimeVal || '18:00'}` : '';
      const emergencyPhone = phoneInp?.value?.trim() || '';

      if (!studentId || !outRaw) {
        UIComponents.showToast('Please select a student and departure date/time.', 'warning');
        return;
      }

      const outDateObj = new Date(outRaw);
      const outIso = isNaN(outDateObj.getTime()) ? new Date().toISOString() : outDateObj.toISOString();
      const fromDate = outDateVal;
      const expDateObj = expRaw ? new Date(expRaw) : null;
      const expIso = expDateObj && !isNaN(expDateObj.getTime()) ? expDateObj.toISOString() : null;
      const toDate = expDateVal || fromDate;
      const passNo = `GP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;
      const activeSchool = institutionService.getActiveSchoolId();
      const schoolId = selectedStudent?.school_id || selectedStudent?.schoolId || (activeSchool && activeSchool !== 'all' ? activeSchool : 'tgcis');

      const isOff = isOfficialLeave({ leaveType });
      const isPrinc = isPrincipalOrAdmin(user) || PermissionEngine.isSuperAdmin();
      const needsPrincipalVerify = isOff && !isPrinc;
      const finalStatus = needsPrincipalVerify ? 'PENDING' : 'APPROVED_ON_LEAVE';

      const record = {
        id: `LV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        school_id: schoolId,
        schoolId,
        studentId,
        studentName: selectedStudent?.fullName || '',
        admissionNo: selectedStudent?.admissionNo || '',
        grade: selectedStudent?.grade || '',
        level: selectedStudent?.level || '',
        leaveType,
        destination,
        reason,
        emergencyPhone,
        fromDate,
        toDate,
        totalDays: Math.max(1, Math.round((new Date(toDate) - new Date(fromDate)) / 86400000) + 1),
        outAt: outIso,
        issuedBy,
        issuedByRole,
        issuedAt: formatDateTime12h(outIso),
        gatePassNo: passNo,
        expectedReturn: expIso ? formatDateTime12h(expIso) : '',
        actualReturn: null,
        returnedAt: null,
        returnedMarkedBy: null,
        durationOut: null,
        status: finalStatus,
        appliedBy: 'staff',
        appliedByName: issuedBy,
        createdAt: new Date().toISOString()
      };

      const saved = await dbService.insert('student_leaves', record);
      if (saved && saved._syncError) {
        UIComponents.showToast(`Saved locally, but cloud sync failed: ${saved._syncError}`, 'warning');
        return;
      }
      if (!needsPrincipalVerify) {
        try {
          await dbService.update('students', studentId, {
            leaveStatus: 'approved',
            activeLeaveId: record.id
          });
        } catch (_) {}
      }
      try {
        auditService.log(
          needsPrincipalVerify ? 'OFFICIAL_LEAVE_SUBMITTED' : 'STUDENT_LEAVE_ISSUED',
          needsPrincipalVerify
            ? `Official Leave ${passNo} submitted for ${record.studentName} by ${issuedBy} — awaiting Principal verification.`
            : `Outpass ${passNo} issued for ${record.studentName} (${leaveType} → ${destination}) by ${issuedBy} (${issuedByRole}).`,
          record
        );
      } catch (_) {}

      UIComponents.closeModal();
      if (needsPrincipalVerify) {
        UIComponents.showToast(`Official Leave submitted! Waiting for Principal verification.`, 'info');
        this._tab = 'pending';
      } else {
        UIComponents.showToast(
          isOff
            ? `Official Leave approved (${passNo})! ${record.studentName} shows in BLUE and counts as Present.`
            : `Gate Pass ${passNo} issued! ${record.studentName} is marked ON LEAVE.`,
          'success'
        );
        this._tab = 'active';
      }
      window.dispatchEvent(new CustomEvent('tms_student_leave_updated', { detail: record }));
      this.render(container);
    });

    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
    UIComponents.enhanceAllTimePickers();
  }

  static openEditLeaveModal(leave, container) {
    const user = authService.getCurrentUser() || {};
    const isReturned = leave.status === 'RETURNED' || Boolean(leave.actualReturn);
    const outObj = leave.outAt ? new Date(leave.outAt) : null;
    const outDT = (outObj && !isNaN(outObj.getTime())) ? toLocalDateTimeInput(outObj) : `${leave.fromDate || localTodayStr()}T09:00`;
    const [initOutDate, initOutTime] = outDT.split('T');

    const retMsInit = parseLeaveTimeMs(leave.returnedAt || leave.actualReturn, leave.toDate || leave.fromDate, '18:00');
    const retObj = !isNaN(retMsInit) ? new Date(retMsInit) : null;
    const retDT = (retObj && !isNaN(retObj.getTime())) ? toLocalDateTimeInput(retObj) : toLocalDateTimeInput(new Date());
    const [initRetDate, initRetTime] = isReturned ? retDT.split('T') : ['', ''];

    const staffOptions = this._staff.map((st) => `<option value="${esc(st.name)}">${esc(st.name)}${st.designation ? ` (${esc(st.designation)})` : ''}</option>`).join('');
    const currentType = leave.leaveType || 'Home Visit';
    const hasCurrentType = LEAVE_TYPES.some((t) => t.label === currentType);

    UIComponents.openModal({
      title: `Edit Leave / Outpass — ${leave.studentName || 'Student'}`,
      maxWidth: '640px',
      bodyHtml: `
        <form id="form-sl-edit" style="display:flex; flex-direction:column; gap:12px;">
          <div style="padding:10px 12px; border-radius:11px; background:rgba(26,101,159,0.08); border:1px solid rgba(26,101,159,0.28); font-size:0.84rem;">
            <strong>${esc(leave.studentName || 'Student')}</strong> &bull; <span class="font-mono">${esc(leave.admissionNo || '')}</span>${leave.level ? ` &bull; ${esc(leave.level)}` : ''} &bull; Pass: <strong>${esc(leave.gatePassNo || leave.id)}</strong>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:12px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-weight:700;">Purpose / Leave Type *</label>
              <select class="form-select" id="sle-type">
                ${!hasCurrentType ? `<option value="${esc(currentType)}" selected>${esc(currentType)}</option>` : ''}
                ${LEAVE_TYPES.map((t) => `<option value="${esc(t.label)}" ${t.label === currentType ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-weight:700;">Destination / Place</label>
              <input type="text" class="form-input" id="sle-dest" value="${esc(leave.destination || '')}">
            </div>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Reason / Notes</label>
            <input type="text" class="form-input" id="sle-reason" value="${esc(leave.reason || '')}">
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:12px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-weight:700;">Permission Granted By</label>
              <select class="form-select" id="sle-staff">
                <option value="${esc(leave.issuedBy || user.name || 'Staff')}" selected>${esc(leave.issuedBy || user.name || 'Staff')}</option>
                ${staffOptions}
              </select>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-weight:700;">Guardian Phone</label>
              <input type="tel" class="form-input font-mono" id="sle-phone" value="${esc(leave.emergencyPhone || '')}">
            </div>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:12px;">
            <div style="border:1px solid rgba(148,163,184,0.3); border-radius:12px; padding:10px 12px;">
              <div style="font-size:0.78rem; font-weight:800; margin-bottom:6px;">Out Date &amp; Time *</div>
              <div style="display:grid; grid-template-columns:minmax(0,1.25fr) minmax(0,1fr); gap:8px;">
                <input type="date" class="form-input" id="sle-out-date" value="${esc(initOutDate)}">
                <input type="time" class="form-input" id="sle-out-time" value="${esc(initOutTime)}">
              </div>
            </div>
            ${isReturned ? `
              <div style="border:1px solid rgba(16,185,129,0.4); border-radius:12px; padding:10px 12px; background:rgba(16,185,129,0.05);">
                <div style="font-size:0.78rem; font-weight:800; color:#059669; margin-bottom:6px;">Actual Return Date &amp; Time *</div>
                <div style="display:grid; grid-template-columns:minmax(0,1.25fr) minmax(0,1fr); gap:8px;">
                  <input type="date" class="form-input" id="sle-ret-date" value="${esc(initRetDate)}">
                  <input type="time" class="form-input" id="sle-ret-time" value="${esc(initRetTime)}">
                </div>
              </div>
            ` : ''}
          </div>
          ${isReturned ? `
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-weight:700;">Return Verified By</label>
              <input type="text" class="form-input" id="sle-ret-by" value="${esc(leave.returnedMarkedBy || '')}">
            </div>
          ` : ''}
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-sle-save"><i data-lucide="save"></i> Save Changes</button>
      `
    });

    document.getElementById('btn-sle-save')?.addEventListener('click', async () => {
      const leaveType = document.getElementById('sle-type')?.value || currentType;
      const destination = document.getElementById('sle-dest')?.value?.trim() || leaveType;
      const reason = document.getElementById('sle-reason')?.value?.trim() || destination;
      const issuedBy = document.getElementById('sle-staff')?.value || leave.issuedBy || user.name || 'Staff';
      const emergencyPhone = document.getElementById('sle-phone')?.value?.trim() || '';
      const outD = (document.getElementById('sle-out-date')?.value || initOutDate).trim();
      const outT = (document.getElementById('sle-out-time')?.value || initOutTime || '09:00').trim();
      const outObjNew = new Date(`${outD}T${outT}:00`);
      const outIso = !isNaN(outObjNew.getTime()) ? outObjNew.toISOString() : (leave.outAt || new Date().toISOString());

      const isNowOfficial = isOfficialLeave({ leaveType });
      const wasOfficial = isOfficialLeave(leave);
      const updates = {
        leaveType,
        isOfficial: isNowOfficial,
        destination,
        reason,
        issuedBy,
        emergencyPhone,
        fromDate: outD,
        outAt: outIso,
        issuedAt: formatDateTime12h(outIso),
        updatedAt: new Date().toISOString()
      };

      if (isReturned) {
        const retD = (document.getElementById('sle-ret-date')?.value || initRetDate).trim();
        const retT = (document.getElementById('sle-ret-time')?.value || initRetTime || '18:00').trim();
        const retObjNew = new Date(`${retD}T${retT}:00`);
        if (!isNaN(retObjNew.getTime())) {
          const retIso = retObjNew.toISOString();
          updates.returnedAt = retIso;
          updates.actualReturn = formatDateTime12h(retIso);
          updates.toDate = retD;
          updates.durationOut = formatOutDuration(outIso, retIso);
          updates.totalDays = Math.max(1, Math.round((new Date(retD) - new Date(outD)) / 86400000) + 1);
        }
        const retBy = document.getElementById('sle-ret-by')?.value?.trim();
        if (retBy) updates.returnedMarkedBy = retBy;
      }

      const activeSchool = institutionService.getActiveSchoolId();
      const schoolId = leave.school_id || leave.schoolId || (activeSchool && activeSchool !== 'all' ? activeSchool : 'tgcis');
      const fullRecord = {
        ...leave,
        ...updates,
        school_id: schoolId,
        studentName: leave.studentName || 'Student'
      };
      const saved = await dbService.upsert('student_leaves', fullRecord);
      if (saved && saved._syncError) {
        UIComponents.showToast(`Cloud sync failed: ${saved._syncError}`, 'danger');
        return;
      }

      // If Official Leave status toggled, retroactively sync matching saved 'leave'/'official_leave' attendance marks
      if (isNowOfficial !== wasOfficial) {
        try {
          const targetSt = isNowOfficial ? 'official_leave' : 'leave';
          const fromBound = outD;
          const toBound = updates.toDate || leave.toDate || outD;
          const matchStu = (id, adm) =>
            (leave.studentId && id === leave.studentId) ||
            (leave.admissionNo && adm && String(adm).toLowerCase() === String(leave.admissionNo).toLowerCase());
          const [genSess, attRecs] = await Promise.all([
            dbService.select('general_attendance_sessions', null, navigator.onLine !== false).catch(() => []),
            dbService.select('attendance_records', null, navigator.onLine !== false).catch(() => [])
          ]);
          for (const sess of (genSess || [])) {
            const dt = String(sess.date || '').slice(0, 10);
            if (!dt || dt < fromBound || (isReturned && dt > toBound)) continue;
            const entries = Array.isArray(sess.entries) ? [...sess.entries] : [];
            const idx = entries.findIndex((e) => matchStu(e.studentId || e.student_id, e.admissionNo || e.admission_no));
            if (idx < 0) continue;
            const cur = String(entries[idx].status || '').toLowerCase();
            if (cur !== 'leave' && cur !== 'official_leave' && cur !== 'official') continue;
            if (cur === targetSt) continue;
            entries[idx] = { ...entries[idx], status: targetSt };
            let p = 0, ab = 0, lv = 0, ol = 0, sk = 0;
            entries.forEach((e) => {
              const s = String(e.status || '').toLowerCase();
              if (s === 'official_leave' || s === 'official') { ol++; p++; }
              else if (s === 'leave') lv++;
              else if (s === 'sick') sk++;
              else if (s === 'absent') ab++;
              else p++;
            });
            await dbService.upsert('general_attendance_sessions', {
              ...sess, entries, counts: { total: entries.length, present: p, absent: ab, leave: lv, officialLeave: ol, sick: sk }, updatedAt: new Date().toISOString()
            });
          }
          for (const rec of (attRecs || [])) {
            if (!matchStu(rec.studentId || rec.student_id, rec.admissionNo || rec.admission_no)) continue;
            const dt = String(rec.date || '').slice(0, 10);
            if (!dt || dt < fromBound || (isReturned && dt > toBound)) continue;
            const cur = String(rec.status || '').toLowerCase();
            if (cur !== 'leave' && cur !== 'official_leave' && cur !== 'official') continue;
            if (cur === targetSt) continue;
            await dbService.upsert('attendance_records', { ...rec, status: targetSt, updatedAt: new Date().toISOString() });
          }
          window.dispatchEvent(new CustomEvent('tgcis_realtime_update', { detail: { table: 'general_attendance_sessions' } }));
          window.dispatchEvent(new CustomEvent('tgcis_realtime_update', { detail: { table: 'attendance_records' } }));
        } catch (_) {}
      }

      try {
        auditService.log('STUDENT_LEAVE_UPDATED', `Updated leave ${leave.gatePassNo || leave.id} for ${leave.studentName} (Purpose: ${leaveType}).`, updates);
      } catch (_) {}
      UIComponents.closeModal();
      UIComponents.showToast('Leave record updated & synced.', 'success');
      window.dispatchEvent(new CustomEvent('tms_student_leave_updated', { detail: fullRecord }));
      window.dispatchEvent(new CustomEvent('tgcis_realtime_update', { detail: { table: 'student_leaves' } }));
      await this.render(container);
    });

    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
    UIComponents.enhanceAllTimePickers();
  }

  static async openMissedAttendanceModal(leave) {
    const outMs = parseLeaveTimeMs(leave.outAt, leave.fromDate, '00:00');
    const isReturned = leave.status === 'RETURNED' || Boolean(leave.actualReturn || leave.returnedAt);
    const retMs = isReturned ? parseLeaveTimeMs(leave.returnedAt || leave.actualReturn, leave.toDate || leave.fromDate, '23:59') : Infinity;

    // Local date boundaries (union of fromDate/toDate and local dates of outAt/returnedAt so UTC shift never cuts off a day)
    const fromCandidates = [String(leave.fromDate || '').slice(0, 10), toLocalDateFromMs(outMs)].filter(Boolean).sort();
    const outDate = fromCandidates[0] || localTodayStr();
    const toCandidates = isReturned
      ? [String(leave.toDate || '').slice(0, 10), toLocalDateFromMs(retMs), outDate].filter(Boolean).sort()
      : [];
    const retDate = isReturned ? toCandidates[toCandidates.length - 1] : '9999-12-31';

    const mergeById = (arrA, arrB) => {
      const m = new Map();
      (arrA || []).forEach((x) => { if (x && x.id) m.set(String(x.id), x); });
      (arrB || []).forEach((x) => { if (x && x.id) m.set(String(x.id), x); });
      return Array.from(m.values());
    };

    let genSessions = [], attRecords = [];
    try {
      const [cloudGen, localGen, cloudRec, localRec] = await Promise.all([
        dbService.select('general_attendance_sessions', null, navigator.onLine !== false).catch(() => []),
        dbService.select('general_attendance_sessions', null, false).catch(() => []),
        dbService.select('attendance_records', null, navigator.onLine !== false).catch(() => []),
        dbService.select('attendance_records', null, false).catch(() => [])
      ]);
      genSessions = mergeById(localGen, cloudGen);
      attRecords = mergeById(localRec, cloudRec);
    } catch (_) {}

    const norm = (v) => String(v || '').trim().toLowerCase();
    const matchesStudent = (id, adm, name = '') =>
      (leave.studentId && id && String(id) === String(leave.studentId)) ||
      (leave.admissionNo && adm && norm(adm) === norm(leave.admissionNo)) ||
      (!id && !adm && leave.studentName && name && norm(name) === norm(leave.studentName));

    const items = [];
    // 1. General Attendance sessions held during this leave (uses session DATE + TIME, NOT recordedAt!)
    (genSessions || []).forEach((sess) => {
      const dt = String(sess.date || '').slice(0, 10);
      if (!dt) return;
      if (dt < outDate || (isReturned && dt > retDate)) return;

      let entries = sess.entries;
      if (typeof entries === 'string') {
        try { entries = JSON.parse(entries); } catch (_) { entries = []; }
      }
      entries = Array.isArray(entries) ? entries : [];
      const entryIdx = entries.findIndex((e) => matchesStudent(e.studentId || e.student_id, e.admissionNo || e.admission_no, e.studentName || e.student_name));
      if (entryIdx < 0) return;

      const entry = entries[entryIdx];
      const st = String(entry.status || 'present').toLowerCase();
      const tm24 = parseTimeTo24h(sess.time, '');
      const sessMs = tm24 ? parseLeaveTimeMs(null, dt, tm24) : parseLeaveTimeMs(sess.recordedAt, dt, '12:00');
      const exactOverlap = (!isNaN(sessMs) && !isNaN(outMs)) ? (sessMs >= outMs && sessMs <= retMs) : true;
      const markedAsLeave = st === 'leave' || st === 'official_leave' || st === 'official';
      const matchTag = exactOverlap ? 'During Leave' : (markedAsLeave ? 'Marked Leave' : 'Same Day');

      items.push({
        key: `gen:${sess.id}:${entryIdx}`,
        source: 'general',
        sessionObj: { ...sess, entries },
        entryIdx,
        title: sess.sessionName || sess.session_name || 'General Attendance',
        date: dt,
        time: sess.time ? formatTime12h(sess.time) : '',
        sortMs: isNaN(sessMs) ? 0 : sessMs,
        status: st,
        matchTag
      });
    });

    // 2. Period / Daily attendance_records held during this leave
    (attRecords || []).forEach((rec) => {
      if (!matchesStudent(rec.studentId || rec.student_id, rec.admissionNo || rec.admission_no, rec.studentName || rec.student_name)) return;
      const dt = String(rec.date || '').slice(0, 10);
      if (!dt) return;
      if (dt < outDate || (isReturned && dt > retDate)) return;

      const st = String(rec.status || 'present').toLowerCase();
      const tm24 = parseTimeTo24h(rec.time, '');
      const recMs = tm24 ? parseLeaveTimeMs(null, dt, tm24) : parseLeaveTimeMs(null, dt, '12:00');
      const exactOverlap = (!isNaN(recMs) && !isNaN(outMs)) ? (recMs >= outMs && recMs <= retMs) : true;
      const markedAsLeave = st === 'leave' || st === 'official_leave' || st === 'official';
      const matchTag = exactOverlap ? 'During Leave' : (markedAsLeave ? 'Marked Leave' : 'Same Day');

      items.push({
        key: `rec:${rec.id}`,
        source: 'record',
        recordObj: rec,
        title: rec.className || rec.class_name || (rec.method ? String(rec.method).replace(/_/g, ' ') : 'Daily / Period'),
        date: dt,
        time: rec.time ? formatTime12h(rec.time) : '',
        sortMs: isNaN(recMs) ? 0 : recMs,
        status: st,
        matchTag
      });
    });

    items.sort((a, b) => a.sortMs - b.sortMs);

    const statusBadge = (st) => {
      if (st === 'present') return `<span class="gap-status-pill is-present">PRESENT</span>`;
      if (st === 'official_leave' || st === 'official') return `<span class="gap-status-pill is-official">OFFICIAL LEAVE</span>`;
      if (st === 'leave') return `<span class="gap-status-pill is-leave">ON LEAVE</span>`;
      if (st === 'absent') return `<span class="gap-status-pill is-absent">ABSENT</span>`;
      if (st === 'sick') return `<span class="gap-status-pill is-sick">SICK</span>`;
      return `<span class="badge badge-secondary">${esc(st.toUpperCase())}</span>`;
    };

    const markItemsPresent = async (targets) => {
      let updatedCount = 0;
      const user = authService.getCurrentUser() || {};
      for (const it of targets) {
        if (it.status === 'present') continue;
        if (it.source === 'general') {
          const sess = it.sessionObj;
          const entries = Array.isArray(sess.entries) ? [...sess.entries] : [];
          if (!entries[it.entryIdx]) continue;
          entries[it.entryIdx] = { ...entries[it.entryIdx], status: 'present' };
          let present = 0, absent = 0, lv = 0, ol = 0, sk = 0;
          entries.forEach((e) => {
            const s = String(e.status || '').toLowerCase();
            if (s === 'official_leave') { ol++; present++; }
            else if (s === 'leave') lv++;
            else if (s === 'sick') sk++;
            else if (s === 'absent') absent++;
            else present++;
          });
          const updatedSess = {
            ...sess,
            entries,
            counts: { total: entries.length, present, absent, leave: lv, officialLeave: ol, sick: sk },
            updatedAt: new Date().toISOString()
          };
          await dbService.upsert('general_attendance_sessions', updatedSess);
          it.sessionObj = updatedSess;
          it.status = 'present';
          updatedCount++;
        } else if (it.source === 'record') {
          const updatedRec = {
            ...it.recordObj,
            status: 'present',
            updatedAt: new Date().toISOString()
          };
          await dbService.upsert('attendance_records', updatedRec);
          it.recordObj = updatedRec;
          it.status = 'present';
          updatedCount++;
        }
      }
      if (updatedCount > 0) {
        try {
          auditService.log('LEAVE_ATT_MARKED_PRESENT', `Admin ${user.name || ''} marked ${updatedCount} attendance session(s) as PRESENT during leave ${leave.gatePassNo || leave.id} for ${leave.studentName}.`, { leaveId: leave.id, count: updatedCount });
        } catch (_) {}
        window.dispatchEvent(new CustomEvent('tgcis_realtime_update', { detail: { table: 'general_attendance_sessions' } }));
        window.dispatchEvent(new CustomEvent('tgcis_realtime_update', { detail: { table: 'attendance_records' } }));
      }
      return updatedCount;
    };

    const renderModalBody = () => {
      const selectableCount = items.filter((i) => i.status !== 'present').length;
      const bodyEl = document.getElementById('sl-missed-att-wrap');
      if (!bodyEl) return;
      bodyEl.innerHTML = `
        <div class="gap-meta-bar" style="border-left:4px solid #1A659F; border-radius:12px; padding:10px 14px; font-size:0.8rem; display:flex; flex-wrap:wrap; gap:6px 14px; margin-bottom:12px;">
          <span><strong>Student:</strong> ${esc(leave.studentName)}</span>
          <span><strong>Purpose:</strong> ${esc(leave.leaveType || 'Leave')}</span>
          <span><strong>Out:</strong> ${esc(leave.outAt ? formatDateTime12h(leave.outAt) : formatDateDDMMYYYY(leave.fromDate))}</span>
          <span><strong>Return:</strong> ${esc(isReturned ? (leave.returnedAt ? formatDateTime12h(leave.returnedAt) : leave.actualReturn) : 'Still Out')}</span>
        </div>
        ${items.length ? `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <label style="display:inline-flex; align-items:center; gap:7px; font-size:0.82rem; font-weight:700; cursor:pointer;">
              <input type="checkbox" id="sl-ma-select-all" class="tms-table-checkbox" ${selectableCount === 0 ? 'disabled' : ''}>
              <span>Select All Unmarked (${selectableCount})</span>
            </label>
            <button type="button" class="btn btn-primary btn-sm" id="btn-sl-ma-bulk-present" disabled style="background:#059669; border:none; border-radius:9px; font-weight:700;">
              <i data-lucide="check-check"></i> Mark Selected Present (0)
            </button>
          </div>
          <div style="display:flex; flex-direction:column; gap:7px; max-height:360px; overflow-y:auto;">
            ${items.map((it) => `
              <div class="gap-stu-row" style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; border-radius:12px; flex-wrap:wrap;">
                <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                  <input type="checkbox" class="sl-ma-chk tms-table-checkbox" data-key="${esc(it.key)}" ${it.status === 'present' ? 'disabled' : ''}>
                  <div style="min-width:0;">
                    <div class="gap-stu-name" style="font-weight:800; font-size:0.86rem;">${esc(it.title)}</div>
                    <div class="gap-stu-sub" style="font-size:0.72rem;">${esc(formatDateDDMMYYYY(it.date))}${it.time ? ` • ${esc(it.time)}` : ''} • ${it.source === 'general' ? 'General Session' : 'Period / Daily'}${it.matchTag ? ` • <span style="color:${it.matchTag === 'During Leave' ? '#1A659F' : (it.matchTag === 'Marked Leave' ? '#D97706' : '#64748B')}; font-weight:700;">${esc(it.matchTag)}</span>` : ''}</div>
                  </div>
                </div>
                <div style="display:inline-flex; align-items:center; gap:8px;">
                  ${statusBadge(it.status)}
                  ${it.status !== 'present'
                    ? `<button type="button" class="btn btn-secondary btn-sm btn-sl-ma-one" data-key="${esc(it.key)}" style="color:#059669; border-color:rgba(16,185,129,0.45); font-weight:700; border-radius:8px;">Mark Present</button>`
                    : `<span style="font-size:0.72rem; color:#059669; font-weight:700;">Done ✓</span>`}
                </div>
              </div>
            `).join('')}
          </div>
        ` : `<div style="padding:30px 16px; text-align:center; color:var(--text-muted); font-size:0.86rem;">No attendance sessions were recorded during this leave window.</div>`}
      `;

      const syncBulkBtn = () => {
        const checked = Array.from(bodyEl.querySelectorAll('.sl-ma-chk:checked'));
        const btn = document.getElementById('btn-sl-ma-bulk-present');
        if (btn) {
          btn.disabled = checked.length === 0;
          btn.innerHTML = `<i data-lucide="check-check"></i> Mark Selected Present (${checked.length})`;
          UIComponents.refreshIcons();
        }
      };
      bodyEl.querySelector('#sl-ma-select-all')?.addEventListener('change', (e) => {
        bodyEl.querySelectorAll('.sl-ma-chk:not(:disabled)').forEach((chk) => { chk.checked = e.target.checked; });
        syncBulkBtn();
      });
      bodyEl.querySelectorAll('.sl-ma-chk').forEach((chk) => chk.addEventListener('change', syncBulkBtn));
      bodyEl.querySelectorAll('.btn-sl-ma-one').forEach((b) => b.addEventListener('click', async () => {
        const target = items.find((x) => x.key === b.dataset.key);
        if (!target) return;
        b.disabled = true;
        const n = await markItemsPresent([target]);
        if (n > 0) UIComponents.showToast(`Marked "${target.title}" as PRESENT.`, 'success');
        renderModalBody();
      }));
      bodyEl.querySelector('#btn-sl-ma-bulk-present')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const keys = new Set(Array.from(bodyEl.querySelectorAll('.sl-ma-chk:checked')).map((c) => c.dataset.key));
        const targets = items.filter((x) => keys.has(x.key));
        if (!targets.length) return;
        btn.disabled = true;
        const n = await markItemsPresent(targets);
        UIComponents.showToast(`Marked ${n} attendance session(s) as PRESENT.`, 'success');
        renderModalBody();
      });
      UIComponents.refreshIcons();
    };

    UIComponents.openModal({
      title: `Attendances During Leave — ${leave.studentName || 'Student'}`,
      maxWidth: '680px',
      bodyHtml: `<div id="sl-missed-att-wrap"></div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>`
    });
    renderModalBody();
  }

  static openMarkReturnModal(leave, container) {
    const user = authService.getCurrentUser() || {};
    const defaultRet = toLocalDateTimeInput(new Date());
    const [defaultRetDate, defaultRetTime] = defaultRet.split('T');
    const liveDur = leave.outAt ? formatOutDuration(leave.outAt) : '—';

    const staffOptions = this._staff.map((st) => `
      <option value="${esc(st.name)}" ${user.name === st.name ? 'selected' : ''}>${esc(st.name)}${st.designation ? ` (${esc(st.designation)})` : ''}</option>
    `).join('');

    const stu = (this._students || []).find((x) => x.id === leave.studentId) || (leave.admissionNo ? (this._students || []).find((x) => x.admissionNo === leave.admissionNo) : null) || {};
    const stuPhoto = stu.photo || stu.photoUrl || stu.photoDataUrl || stu.avatar || leave.studentPhoto || '';
    const stuInitials = String(leave.studentName || stu.fullName || 'S').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || 'ST';
    const retAvatarHtml = stuPhoto
      ? `<div style="width:46px; height:46px; border-radius:50%; overflow:hidden; flex-shrink:0; background:#eef5fa; color:#1A659F; font-weight:800; font-size:0.82rem; display:flex; align-items:center; justify-content:center; border:2px solid #93c5fd;"><img src="${esc(stuPhoto)}" alt="${esc(leave.studentName)}" data-att-photo-popup="1" data-photo-name="${esc(leave.studentName)}" data-photo-reg="${esc(leave.admissionNo || '')}" data-photo-level="${esc(leave.level || stu.level || '')}" style="width:100%; height:100%; object-fit:cover; cursor:zoom-in;" onerror="this.parentElement.textContent='${esc(stuInitials)}';"></div>`
      : `<div style="width:46px; height:46px; border-radius:50%; flex-shrink:0; background:rgba(26,101,159,0.12); color:#1A659F; font-weight:800; font-size:0.82rem; display:flex; align-items:center; justify-content:center; border:2px solid rgba(26,101,159,0.28);">${esc(stuInitials)}</div>`;

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div style="display:flex; align-items:center; gap:12px; background:rgba(26,101,159,0.06); border:1px solid rgba(26,101,159,0.24); border-radius:12px; padding:12px 14px;">
          ${retAvatarHtml}
          <div style="min-width:0;">
            <div style="font-weight:800; font-size:0.95rem; color:var(--text-main, #0f3d61);">${esc(leave.studentName)} <span class="font-mono" style="font-weight:600; font-size:0.8rem; color:#1A659F;">(${esc(leave.admissionNo || leave.gatePassNo)})</span></div>
            <div style="font-size:0.8rem; color:var(--text-muted, #475569); margin-top:3px;">
              Out: <strong>${esc(leave.outAt ? formatDateTime12h(leave.outAt) : formatDateDDMMYYYY(leave.fromDate))}</strong> · Purpose: <strong>${esc(leave.leaveType || 'Outpass')}</strong> · Time Out so far: <strong id="sl-ret-dur-preview">${esc(liveDur)}</strong>
            </div>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Return Date *</label>
            <input type="date" class="form-input" id="sl-r-date" value="${defaultRetDate}" required>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Return Time *</label>
            <input type="time" class="form-input" id="sl-r-time" value="${defaultRetTime}" required>
          </div>
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Verified / Marked Returned By *</label>
          <select class="form-select" id="sl-r-staff" required>
            <option value="${esc(user.name || 'Assigned Staff')}" selected>${esc(user.name || 'Current Staff')} (Current User)</option>
            ${staffOptions}
          </select>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Mark Returned — ${leave.gatePassNo || leave.id}`,
      bodyHtml,
      maxWidth: '480px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-sl-confirm-return"><i data-lucide="corner-down-left"></i> Confirm Return</button>
      `
    });

    const retDateInput = document.getElementById('sl-r-date');
    const retTimeInput = document.getElementById('sl-r-time');
    const previewEl = document.getElementById('sl-ret-dur-preview');
    const getRetRaw = () => {
      const d = (retDateInput?.value || '').trim();
      const t = (retTimeInput?.value || '').trim();
      return d && t ? `${d}T${t}` : '';
    };
    const updateDurPreview = () => {
      const raw = getRetRaw();
      if (previewEl && leave.outAt && raw) {
        const dt = new Date(raw);
        if (!isNaN(dt.getTime())) {
          previewEl.textContent = formatOutDuration(leave.outAt, dt.toISOString());
        }
      }
    };
    retDateInput?.addEventListener('change', updateDurPreview);
    retTimeInput?.addEventListener('change', updateDurPreview);

    document.getElementById('btn-sl-confirm-return')?.addEventListener('click', async () => {
      const retRaw = getRetRaw();
      const retDateObj = retRaw ? new Date(retRaw) : null;
      const retIso = retDateObj && !isNaN(retDateObj.getTime()) ? retDateObj.toISOString() : new Date().toISOString();
      const staffName = document.getElementById('sl-r-staff')?.value || user.name || 'Assigned Staff';
      const durationOut = leave.outAt ? formatOutDuration(leave.outAt, retIso) : '—';
      const durationMinutes = leave.outAt ? Math.max(0, Math.floor((new Date(retIso) - new Date(leave.outAt)) / 60000)) : 0;

      const updates = {
        status: 'RETURNED',
        returnedAt: retIso,
        actualReturn: formatDateTime12h(retIso),
        returnedMarkedBy: staffName,
        durationOut,
        durationMinutes,
        updatedAt: new Date().toISOString()
      };

      const activeSchool = institutionService.getActiveSchoolId();
      const schoolId = leave.school_id || leave.schoolId || (activeSchool && activeSchool !== 'all' ? activeSchool : 'tgcis');
      const fullRecord = {
        ...leave,
        ...updates,
        school_id: schoolId,
        studentName: leave.studentName || 'Student',
        leaveType: leave.leaveType || 'Outpass',
        reason: leave.reason || leave.leaveType || 'Campus Leave',
        fromDate: leave.fromDate || retIso.slice(0, 10),
        toDate: leave.toDate || leave.fromDate || retIso.slice(0, 10)
      };
      const saved = await dbService.upsert('student_leaves', fullRecord);
      if (saved && saved._syncError) {
        UIComponents.showToast(`Cloud sync failed: ${saved._syncError}. Retry after checking connection.`, 'danger');
        return;
      }
      try {
        await dbService.update('students', leave.studentId, { leaveStatus: null, activeLeaveId: null });
      } catch (_) {}
      try {
        auditService.log('STUDENT_LEAVE_RETURNED', `${leave.studentName} returned on ${updates.actualReturn} (Out: ${durationOut}). Verified by ${staffName}.`, updates);
      } catch (_) {}

      UIComponents.closeModal();
      UIComponents.showToast(`${leave.studentName} marked RETURNED (${durationOut} out) & synced to cloud!`, 'success');
      window.dispatchEvent(new CustomEvent('tms_student_leave_updated', { detail: fullRecord }));
      this.render(container);
    });

    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
    UIComponents.enhanceAllTimePickers();
  }

  static printGatePass(leave) {
    const outText = leave.outAt ? formatDateTime12h(leave.outAt) : formatDateDDMMYYYY(leave.fromDate);
    const retText = leave.returnedAt ? formatDateTime12h(leave.returnedAt) : (leave.actualReturn || 'Not Yet Returned');
    const stu = (this._students || []).find((x) => x.id === leave.studentId) || (leave.admissionNo ? (this._students || []).find((x) => x.admissionNo === leave.admissionNo) : null) || {};
    const stuPhoto = stu.photo || stu.photoUrl || stu.photoDataUrl || stu.avatar || leave.studentPhoto || '';
    const photoSpan = stuPhoto ? ' colspan="2"' : '';
    const html = `
      <div style="position:relative; overflow:hidden; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:20px; border:2px solid #1A659F; border-radius:14px; max-width:580px; margin:0 auto; background:#ffffff;">
        ${renderPdfWatermarkImg(0.045, 220)}
        ${renderPdfBrandHeader({
          compact: true,
          badge: 'Gate Pass',
          refNo: leave.gatePassNo || leave.id,
          date: formatDateDDMMYYYY(leave.outAt || leave.fromDate || new Date()),
          docTitle: 'Official Student Gate Pass / Leave Slip',
          docSubtitle: `${leave.leaveType || 'Leave'}${leave.destination ? ` • ${leave.destination}` : ''}`
        })}
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:12.2px;">
          <tr>
            <td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569; width:34%;">Gate Pass No</td>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:800; color:#0b2239;">${esc(leave.gatePassNo || leave.id)}</td>
            ${stuPhoto ? `<td rowspan="5" style="padding:6px; border:1px solid #cbd5e1; text-align:center; vertical-align:middle; width:96px; background:#f8fafc;"><img src="${esc(stuPhoto)}" alt="${esc(leave.studentName)}" style="width:82px; height:102px; object-fit:cover; border-radius:6px; border:1px solid #94a3b8; display:block; margin:0 auto;"></td>` : ''}
          </tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Student Name</td><td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:800;">${esc(leave.studentName)}</td></tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Reg ID / Level</td><td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:700;">${esc(leave.admissionNo || '—')} ${leave.level ? `· ${esc(leave.level)}` : ''}</td></tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Purpose / Place</td><td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:700;">${esc(leave.leaveType || '')} — ${esc(leave.destination || '')}</td></tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Reason</td><td style="padding:6px 8px; border:1px solid #cbd5e1;">${esc(leave.reason || '—')}</td></tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Permission By</td><td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:700;"${photoSpan}>${esc(leave.issuedBy || '—')} ${leave.issuedByRole ? `(${esc(leave.issuedByRole)})` : ''}</td></tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Out Date &amp; Time</td><td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:700;"${photoSpan}>${esc(outText)}</td></tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Expected Return</td><td style="padding:6px 8px; border:1px solid #cbd5e1;"${photoSpan}>${esc(leave.expectedReturn || '—')}</td></tr>
          <tr><td style="padding:6px 8px; background:#f8fafc; border:1px solid #cbd5e1; color:#475569;">Actual Return</td><td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:700;"${photoSpan}>${esc(retText)}</td></tr>
          <tr><td style="padding:6px 8px; background:#eef5fa; border:1px solid #93c5fd; color:#0b2239; font-weight:800;">Total Time Out</td><td style="padding:6px 8px; background:#eef5fa; border:1px solid #93c5fd; font-weight:800; color:#1A659F;"${photoSpan}>${esc(leave.durationOut || (leave.outAt && !leave.actualReturn ? formatOutDuration(leave.outAt) + ' (live)' : '—'))}</td></tr>
        </table>
        <div style="position:relative; z-index:1; display:flex; justify-content:space-between; margin-top:40px; font-size:11px; color:#334155;">
          <div style="border-top:1px solid #0f172a; padding-top:4px; min-width:130px; text-align:center;"><strong>Student Signature</strong></div>
          <div style="border-top:1px solid #0f172a; padding-top:4px; min-width:140px; text-align:center;"><strong>Authority / Principal</strong></div>
          <div style="border-top:1px solid #0f172a; padding-top:4px; min-width:120px; text-align:center;"><strong>Gate Security</strong></div>
        </div>
        ${renderPdfMiniFooter({ refNo: leave.gatePassNo || leave.id, note: 'Campus Outpass Verification Slip', marginTop: '16px' })}
      </div>
    `;
    exportPdf(`Gate Pass — ${leave.studentName}`, html, { filename: `GatePass-${leave.gatePassNo || leave.studentName}`, showHeader: false, showFooter: false });
  }
}
