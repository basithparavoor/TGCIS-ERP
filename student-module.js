import { institutionService } from './institution-service.js';

export const SAMPLE_STUDENTS = [];

/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Student Lifecycle, Admissions & Identity Module
 */

import { TMS_CONFIG, generateNextStudentRegNo, formatDateDDMMYYYY, formatTime12h, formatDateTime12h } from './config.js';
import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { PermissionEngine, CAPABILITIES } from './permission-engine.js';
import { downloadCsv, formatPdfFilename, exportPdf, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg, renderPrincipalSignImg } from './export-utils.js';
import { BLOOD_GROUPS, buildStateOptionsHtml, buildDistrictOptionsHtml, fetchPinDetails, fetchIfscDetails } from './india-location-data.js';
import { TMS_LOGO } from './logo.js';
import { admissionService } from './admission-service.js';
import { BiometricCredentialModal } from './biometric-credential-modal.js';
import { NfcEnrollerModal } from './nfc-enroller-modal.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';
import { mediaService, compressImageDataUrl } from './media-service.js';
import { ExamLogisticsModule } from './exam-logistics-module.js';

const STUDENT_DOC_SLOTS = [
  { key: 'aadhaar', label: 'Aadhaar Card' },
  { key: 'birthCert', label: 'Birth Certificate' },
  { key: 'tc', label: 'Transfer Certificate (TC)' },
  { key: 'other', label: 'Other Document / Marksheet' }
];


export const STUDENT_IMPORT_FIELDS = [
  { key: 'admissionNo', label: 'Admission No', default: true, required: false, sample1: 'CIS260001', sample2: 'CIS260002', keywords: ['admission no', 'adm no', 'admission', 'id'] },
  { key: 'rollNo', label: 'Roll No', default: true, required: false, sample1: '01', sample2: '02', keywords: ['roll', 'roll no'] },
  { key: 'fullName', label: 'Full Name', default: true, required: true, sample1: 'Aayan Khan', sample2: 'Fatima Zahra', keywords: ['full name', 'name', 'student name', 'candidate name'] },
  { key: 'level', label: 'Level (1-8)', default: true, required: false, sample1: 'Level 1', sample2: 'Level 3', keywords: ['level', 'lvl', 'student level'] },
  { key: 'grade', label: 'School Class / Grade', default: true, required: false, sample1: 'Grade 4', sample2: 'Grade 2', keywords: ['grade', 'class', 'standard', 'school class'] },
  { key: 'section', label: 'Section', default: true, required: false, sample1: 'A', sample2: 'B', keywords: ['section', 'sec'] },
  { key: 'gender', label: 'Gender', default: true, required: false, sample1: 'Male', sample2: 'Male', keywords: ['gender', 'sex'] },
  { key: 'dob', label: 'Date of Birth (YYYY-MM-DD)', default: true, required: false, sample1: '2015-04-12', sample2: '2017-08-23', keywords: ['dob', 'date of birth', 'birth'] },
  { key: 'guardianName', label: 'Guardian / Father Name', default: true, required: false, sample1: 'Tariq Khan', sample2: 'Irfan Zahra', keywords: ['guardian name', 'parent name', 'father', 'guardian'] },
  { key: 'guardianPhone', label: 'Guardian Phone', default: true, required: false, sample1: '+91 98311 00001', sample2: '+91 98311 00002', keywords: ['guardian phone', 'phone', 'contact', 'mobile'] },
  { key: 'bloodGroup', label: 'Blood Group', default: true, required: false, sample1: 'O+', sample2: 'A+', keywords: ['blood group', 'blood'] },
  { key: 'address', label: 'Residential Address', default: true, required: false, sample1: 'Malda Town', sample2: 'Harirampur', keywords: ['address', 'village', 'city'] },
  { key: 'status', label: 'Enrollment Status', default: true, required: false, sample1: 'Active', sample2: 'Active', keywords: ['status', 'enrollment status'] },
  { key: 'allergies', label: 'Medical Notes / Allergies', default: false, required: false, sample1: 'None', sample2: 'Asthma', keywords: ['allergies', 'medical'] },
  { key: 'emergencyContact', label: 'Emergency Contact', default: false, required: false, sample1: '+91 98311 00099', sample2: '+91 98311 00088', keywords: ['emergency', 'alt phone'] }
];

export class StudentModule {
  static async render(container) {
    const [rawStudents, rawLevelAssigns, rawStaffDir] = await Promise.all([
      dbService.select('students'),
      dbService.select('staff_level_assignments').catch(() => []),
      dbService.select('staff_directory').catch(() => [])
    ]);
    const allStudents = rawStudents || [];
    const campusStudents = institutionService.filterByActiveSchool(allStudents);
    const assignedLevels = PermissionEngine.getUserAssignedLevels(rawLevelAssigns, rawStaffDir);
    const students = PermissionEngine.filterByAssignedLevels(campusStudents, assignedLevels);
    const esc = (v) => UIComponents.escapeHtml(v);
    const canManage = PermissionEngine.can(CAPABILITIES.MANAGE_STUDENTS);
    const getBioStatus = (s) => {
      const fTok = String(s.faceToken || s.face_token || '');
      const hasFace = fTok.startsWith('FD2:') || fTok.startsWith('FD1:');
      const hasNfc = Boolean(s.rfidCardId || s.rfid_uid || s.nfcUid || s.nfc_uid);
      const hasFp = Boolean(s.fingerprintEnrolled || s.fingerprintToken || s.fingerprint_token);
      return { hasFace, hasNfc, hasFp, count: (hasFace ? 1 : 0) + (hasNfc ? 1 : 0) + (hasFp ? 1 : 0) };
    };
    const renderBioMiniChips = (s) => {
      const b = getBioStatus(s);
      if (b.count === 0) return '';
      const chip = (label, ok, bg, col) => ok
        ? `<span style="display:inline-flex;align-items:center;padding:1px 6px;border-radius:999px;font-size:0.62rem;font-weight:800;letter-spacing:0.03em;background:${bg};color:${col};">${label}</span>`
        : '';
      return `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">${chip('FACE', b.hasFace, '#E0F2FE', '#0369A1')}${chip('NFC', b.hasNfc, '#DCFCE7', '#15803D')}${chip('FP', b.hasFp, '#EDE9FE', '#6D28D9')}</div>`;
    };

    const applications = await dbService.select('admissions_applications');
    const invoices = await dbService.select('invoices');
    this._students = students;
    const fState = this._filterState || (this._filterState = { level: 'all', grade: 'all', orphan: 'all', search: '', page: 1 });
    const totalBilled = invoices.reduce((sum, inv) => sum + (inv.amount || 0), 0);
    const totalCollected = invoices.reduce((sum, inv) => sum + (inv.paid || 0), 0);
    const clearanceValue = totalBilled > 0 ? `${((totalCollected / totalBilled) * 100).toFixed(1)}%` : '—';

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Student Lifecycle & Directory',
          subtitle: 'Student information system, admissions pipeline, guardian records, and printable biometric ID cards.',
          breadcrumbs: [{ label: 'Student Directory' }],
          badge: (Array.isArray(assignedLevels) && assignedLevels.length > 0)
            ? `${students.length} Students · ${assignedLevels.join(', ')}`
            : `${students.length} Enrolled`,
          actionsHtml: `
            <button class="btn btn-secondary" id="btn-infirmary-roster"><i data-lucide="cross"></i> Medical Roster</button>
            <button class="btn btn-secondary" id="btn-students-portal-creds" style="color:#0b2239; border-color:#cbd5e1; font-weight:700;"><i data-lucide="key-round"></i> Portals &amp; Credentials</button>
            <button class="btn btn-secondary" id="btn-students-regno-board" title="Download Permanent Register Number list for Notice Board"><i data-lucide="hash"></i> Reg No. Notice Board</button>
            <button class="btn btn-secondary" id="btn-students-collect-biometrics" style="color:#1A659F; border-color:#BAE6FD; background:#EFF6FF; font-weight:700;"><i data-lucide="scan-face"></i> Collect Biometrics &amp; Face</button>
            <button class="btn btn-secondary" id="btn-bulk-print-id-cards"><i data-lucide="printer"></i> Bulk Print PVC ID</button>
            <a href="/admission" target="_blank" class="btn btn-secondary"><i data-lucide="file-text"></i> Admission Form (A4)</a>
            ${canManage ? `
            <button class="btn btn-secondary" id="btn-students-regen-regno" title="Regenerate sequential Register IDs for current students"><i data-lucide="refresh-cw"></i> Regen Reg IDs</button>
            <button class="btn btn-secondary" id="btn-students-promote-levels" title="Promote existing students to the next Level after examinations"><i data-lucide="arrow-up-circle"></i> Promote Levels</button>
            <button class="btn btn-secondary" id="btn-bulk-import-students"><i data-lucide="file-up"></i> Bulk Import (CSV)</button>
            <button class="btn btn-primary" id="btn-new-admission"><i data-lucide="user-plus"></i> New Enrollment</button>` : ''}
          `
        })}

      <div class="kpi-grid">
        ${UIComponents.renderKpiCard({ title: 'Total Enrolled Students', value: `${students.length}`, icon: 'users', color: 'blue', subtitle: TMS_CONFIG.academic.currentYear })}
        ${UIComponents.renderKpiCard({ title: 'Active Students', value: `${students.filter(s => s.status === 'Active').length}`, icon: 'check-circle', color: 'Gold', subtitle: 'Regular Attendance' })}
        ${UIComponents.renderKpiCard({ title: 'New Admissions', value: `${applications.length} Applied`, icon: 'file-text', color: 'amber', subtitle: 'Submitted Applications' })}
        ${UIComponents.renderKpiCard({ title: 'Fee Clearance Ratio', value: clearanceValue, icon: 'receipt', color: 'rose', subtitle: 'Term 1 Invoices' })}
      </div>

      <!-- Students List Card -->
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Enrolled Students Roster</h3>
              <p class="card-desc" style="margin-top: 2px;">Comprehensive student profiles with zero horizontal scrolling.</p>
            </div>
            <div class="ind-roster-controls">
              <div class="tms-view-toggle" id="student-view-toggle">
                <button type="button" class="view-btn" data-view="cards" title="Switch to Cards View">
                  <i data-lucide="layout-grid"></i> Cards
                </button>
                <button type="button" class="view-btn" data-view="table" title="Switch to Table View">
                  <i data-lucide="table"></i> Table
                </button>
              </div>
              <select class="form-select" id="filter-student-level" style="height:38px; padding:6px 12px; font-size:0.82rem; font-weight:600; border-radius:12px; min-width:132px; width:auto;">
                <option value="all" ${fState.level === 'all' ? 'selected' : ''}>All Levels (${students.length})</option>
                ${(TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8']).map(lv => {
                  const cnt = students.filter(x => (x.level || '') === lv).length;
                  return `<option value="${esc(lv)}" ${fState.level === lv ? 'selected' : ''}>${esc(lv)} (${cnt})</option>`;
                }).join('')}
                <option value="__unassigned__" ${fState.level === '__unassigned__' ? 'selected' : ''}>No Level (${students.filter(x => !x.level).length})</option>
              </select>
              <select class="form-select" id="filter-student-class" style="height:38px; padding:6px 12px; font-size:0.82rem; font-weight:600; border-radius:12px; min-width:138px; width:auto;">
                <option value="all" ${fState.grade === 'all' ? 'selected' : ''}>All Classes (${students.length})</option>
                ${Array.from(new Set(students.map(x => x.grade || x.class || '').filter(Boolean))).sort().map(g => `
                  <option value="${esc(g)}" ${fState.grade === g ? 'selected' : ''}>${esc(g)} (${students.filter(x => (x.grade || x.class) === g).length})</option>
                `).join('')}
                <option value="__unassigned__" ${fState.grade === '__unassigned__' ? 'selected' : ''}>Not Assigned (${students.filter(x => !(x.grade || x.class)).length})</option>
              </select>
              <select class="form-select" id="filter-student-orphan" style="height:38px; padding:6px 12px; font-size:0.82rem; font-weight:600; border-radius:12px; min-width:136px; width:auto;">
                <option value="all" ${fState.orphan === 'all' ? 'selected' : ''}>All Students (${students.length})</option>
                <option value="orphan" ${fState.orphan === 'orphan' ? 'selected' : ''}>Orphans Only (${students.filter(x => Boolean(x.isOrphan || x.is_orphan || String(x.category || '').toUpperCase() === 'ORPHAN')).length})</option>
                <option value="non-orphan" ${fState.orphan === 'non-orphan' ? 'selected' : ''}>Non-Orphans (${students.filter(x => !(x.isOrphan || x.is_orphan || String(x.category || '').toUpperCase() === 'ORPHAN')).length})</option>
              </select>
              <input type="text" class="form-input ind-roster-search" id="search-student-input" placeholder="Search name, ID, guardian..." value="${esc(fState.search || '')}">
            </div>
          </div>
        </div>

        ${canManage ? `
        <div class="bulk-actions-toolbar" style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:14px; padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:10px;">
          <div style="font-weight:700; font-size:0.85rem; display:flex; align-items:center; gap:6px; margin-right:4px;">
            <i data-lucide="check-square" style="width:16px; height:16px; color:#2563eb;"></i>
            <span><span id="students-selected-count">0</span> Selected</span>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-students-select-all">Select All</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-students-clear">Clear</button>
          
          <span style="height:18px; width:1px; background:var(--border-color); margin:0 4px;"></span>

          <button type="button" class="btn btn-primary btn-sm" id="btn-students-bulk-edit" title="Batch edit any data field across selected students">
            <i data-lucide="sliders"></i> Bulk Edit Fields
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-students-bulk-class" title="Reassign Grade / Class & Section">
            <i data-lucide="arrow-up-right"></i> Move Class
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-students-bulk-status" title="Batch change enrollment status">
            <i data-lucide="shield-check"></i> Status
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-students-bulk-roll" title="Renumber roll numbers sequentially">
            <i data-lucide="list-ordered"></i> Auto Roll
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-students-bulk-export" title="Export all fields of selected students">
            <i data-lucide="download"></i> Export CSV
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-students-bulk-delete" style="color:#ef4444;" title="Delete selected students">
            <i data-lucide="trash-2"></i> Delete
          </button>
        </div>` : ''}

        <!-- Cards View (Default on Mobile, zero side scroll) -->
        <div id="students-cards-view-container" class="tms-cards-grid">
          ${students.length ? students.map(s => `
            <div class="tms-data-card student-card" data-student-card="${esc(s.id)}" data-level="${esc(s.level || '')}" data-grade="${esc(s.grade || s.class || '')}" data-orphan="${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? '1' : '0'}">
              <div class="tms-data-card-header">
                <div style="display: flex; gap: 10px; align-items: center;">
                  ${canManage ? `<input type="checkbox" class="student-row-check" value="${esc(s.id)}">` : ''}
                  <div>
                    <div class="tms-data-card-title">${esc(s.fullName)}</div>
                    <div class="tms-data-card-subtitle font-mono">${esc(s.admissionNo)} • Roll: ${esc(s.rollNo || '—')}</div>
                    ${renderBioMiniChips(s)}
                  </div>
                </div>
                <span class="badge ${s.status === 'Active' ? 'badge-success' : 'badge-warning'}">${esc(s.status)}</span>
              </div>
              <div class="tms-data-card-body">
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Level</span>
                  <span class="tms-data-card-value">${s.level ? `<span class="badge badge-info">${esc(s.level)}</span>` : '<span style="color:var(--text-muted);">Not set</span>'}</span>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">School Class</span>
                  <span class="tms-data-card-value">${(s.grade || s.class) ? esc((s.grade || s.class) + (s.section ? ' - ' + s.section : '')) : '<span style="color:var(--text-muted);">Not assigned</span>'}</span>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Blood Group</span>
                  <span class="tms-data-card-value">${esc(s.bloodGroup || s.blood_group || '—')}</span>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Guardian</span>
                  <span class="tms-data-card-value">${esc(s.guardianName || '—')}</span>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Contact</span>
                  <span class="tms-data-card-value">
                    ${s.guardianPhone ? `<a href="tel:${esc(s.guardianPhone)}" style="color: #1A659F; text-decoration: none; font-family: var(--font-mono);">${esc(s.guardianPhone)}</a>` : '—'}
                  </span>
                </div>
                ${(s.allergies || s.medical_conditions) ? `
                  <div class="tms-data-card-row full-width">
                    <span class="badge badge-danger" style="font-size: 0.72rem; align-self: flex-start;">
                      <i data-lucide="alert-circle" style="width: 12px; height: 12px; display: inline;"></i> ${esc(s.allergies ? `Allergy: ${s.allergies}` : s.medical_conditions)}
                    </span>
                  </div>
                ` : ''}
              </div>
              <div class="tms-data-card-actions">
                <button class="btn btn-secondary btn-sm btn-print-id" data-id="${esc(s.id)}" title="Print ID Card"><i data-lucide="id-card"></i> ID</button>
                <button class="btn btn-secondary btn-sm btn-merit-log" data-id="${esc(s.id)}" title="Merits &amp; Conduct" style="color: #1A659F;"><i data-lucide="shield-check"></i> Merit</button>
                <button class="btn btn-secondary btn-sm btn-view-profile" data-id="${esc(s.id)}" title="View Details"><i data-lucide="eye"></i> View</button>
                <button class="btn btn-secondary btn-sm btn-record-biometrics" data-id="${esc(s.id)}" title="Record Biometrics & Face / NFC" style="color:#1A659F;"><i data-lucide="scan-face"></i> Biometrics</button>
                ${canManage && !String(s.photo || '').trim() ? `
                  <button class="btn btn-secondary btn-sm btn-quick-add-photo" data-id="${esc(s.id)}" title="Add Student Photo" style="color:#0284c7; border-color:#bae6fd;"><i data-lucide="camera"></i> Photo</button>
                ` : ''}
                ${canManage ? `
                  <button class="btn btn-secondary btn-sm btn-edit-student" data-id="${esc(s.id)}" title="Edit student"><i data-lucide="pencil"></i></button>
                  <button class="btn btn-secondary btn-sm btn-del-student" data-id="${esc(s.id)}" title="Delete student" style="color:#ef4444;"><i data-lucide="trash-2"></i></button>
                ` : ''}
              </div>
            </div>
          `).join('') : '<p style="text-align:center; color:var(--text-muted); padding:30px; grid-column: 1 / -1;">No students enrolled yet.</p>'}
        </div>

        <!-- Table View (Default Luxury View) -->
        <div class="table-responsive ind-desktop-table-wrap ind-mode-active" id="students-table-view-container" style="margin-top: 14px;">
          <table class="tms-table" id="students-table" data-ind-paginated="true" style="background:#ffffff; border:1px solid #E2E8F0; border-radius:14px; overflow:hidden; box-shadow:var(--shadow-xs); width:100%;">
            <thead>
              <tr style="background:#F8FAFC; border-bottom:1.5px solid #E2E8F0;">
                <th style="width:46px; text-align:center; padding:12px 14px;">
                  <input type="checkbox" id="students-select-all-cb" class="tms-table-checkbox" title="Select All">
                </th>
                <th style="padding:12px 16px; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">STUDENT INFO</th>
                <th style="padding:12px 16px; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">ID / LEVEL</th>
                <th style="padding:12px 16px; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">CLASS</th>
                <th style="padding:12px 16px; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">CATEGORY</th>
                <th style="padding:12px 16px; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">HOSTEL / BED</th>
                <th style="padding:12px 16px; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">PARENT / CONTACT</th>
                <th style="padding:12px 16px; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">STATUS</th>
                <th style="padding:12px 16px; text-align:right; font-weight:800; font-size:0.75rem; letter-spacing:0.04em; color:#475569;">ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              ${students.length ? students.map(s => `
                <tr data-student-row="${esc(s.id)}" data-level="${esc(s.level || '')}" data-grade="${esc(s.grade || s.class || '')}" data-orphan="${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? '1' : '0'}" style="border-bottom:1px solid #F1F5F9; transition:background 0.15s ease;">
                  <td style="text-align:center; padding:14px;">
                    <input type="checkbox" class="student-row-check tms-table-checkbox" value="${esc(s.id)}">
                  </td>
                  <td style="padding:14px 16px;">
                    <div style="display:flex; align-items:center; gap:12px;">
                      <div class="tms-student-avatar">
                        ${s.photo ? `<img src="${esc(s.photo)}" alt="${esc(s.fullName)}" style="width:100%;height:100%;object-fit:cover;" onerror="this.parentElement.innerHTML = '<svg width=18 height=18 viewBox=&quot;0 0 24 24&quot; fill=none stroke=&quot;#64748b&quot; stroke-width=2 stroke-linecap=round stroke-linejoin=round><path d=&quot;M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2&quot;/><circle cx=12 cy=7 r=4/></svg>';">` : '<i data-lucide="user" style="width:17px;height:17px;color:#64748b;"></i>'}
                      </div>
                      <div>
                        <div style="font-weight:800; font-size:0.92rem; color:#0F172A;">${esc(s.fullName)}</div>
                        <div style="font-size:0.78rem; color:#64748B; margin-top:2px;">
                          ${esc(s.gender || 'Student')} • DOB: ${esc(s.dob ? formatDateDDMMYYYY(s.dob) : '—')}
                        </div>
                        ${renderBioMiniChips(s)}
                      </div>
                    </div>
                  </td>
                  <td style="padding:14px 16px; white-space:nowrap;">
                    <div style="display:flex; flex-direction:column; align-items:flex-start; gap:5px;">
                      <span class="tms-id-badge" style="white-space:nowrap;">${esc(s.admissionNo || '—')}</span>
                      ${s.level ? `<span class="badge badge-info" style="font-weight:700; font-size:0.71rem; padding:2px 9px; white-space:nowrap;">${esc(s.level)}</span>` : '<span style="color:var(--text-muted); font-size:0.74rem;">No Level</span>'}
                    </div>
                  </td>
                  <td style="padding:14px 16px;">
                    ${(s.grade || s.class) ? `<span style="font-weight:700; font-size:0.88rem; color:#0F172A;">${esc(s.grade || s.class)}</span>` : '<span style="color:var(--text-muted); font-size:0.78rem; font-style:italic;">Not assigned</span>'}
                  </td>
                  <td style="padding:14px 16px;">
                    <span class="tms-category-badge">${esc(s.category || 'GENERAL')}</span>
                    ${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? `<div style="margin-top:4px;"><span class="badge badge-danger" style="font-size:0.65rem; padding:2px 7px; font-weight:800;">ORPHAN</span></div>` : ''}
                  </td>
                  <td style="padding:14px 16px;">
                    <div style="font-weight:700; font-size:0.84rem; color:#1E293B;">${esc(s.hostelBlock || s.residentialStatus || s.residential_status || 'Hosteller')}</div>
                    <div style="font-size:0.75rem; color:#64748B; margin-top:2px;">${s.hostelRoom ? esc(s.hostelRoom + (s.hostelBed ? ' • ' + s.hostelBed : '')) : 'Room not assigned yet'}</div>
                  </td>
                  <td style="padding:14px 16px;">
                    <div style="font-weight:700; font-size:0.86rem; color:#1E293B;">${esc(s.guardianName || s.parentName || 'Parent')}</div>
                    <div style="font-size:0.78rem; color:#64748B; display:flex; align-items:center; gap:5px; margin-top:2px; font-family:var(--font-mono);">
                      <span>${esc(s.guardianPhone || '—')}</span>
                      ${s.guardianPhone ? `<a href="https://wa.me/91${esc(s.guardianPhone).replace(/[^0-9]/g, '')}" target="_blank" title="WhatsApp Message" style="color:#1A659F; display:inline-flex; align-items:center;"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.007c.106.005.249-.04.39.298.144.347.491 1.2.534 1.287.043.087.072.188.014.304-.058.116-.087.188-.173.289l-.26.304c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86s.275.072.376-.043c.101-.116.433-.506.549-.68.116-.173.231-.145.39-.086s1.011.477 1.184.564.289.13.332.202c.045.072.045.419-.1.824z"/></svg></a>` : ''}
                    </div>
                  </td>
                  <td style="padding:14px 16px;">
                    <span class="tms-status-pill">${esc((s.status || 'active').toLowerCase())}</span>
                  </td>
                  <td style="padding:14px 16px; text-align:right;">
                    <div style="display:flex; gap:6px; justify-content:flex-end; align-items:center;">
                      ${canManage && !String(s.photo || '').trim() ? `
                        <button type="button" class="tms-table-action-btn btn-quick-add-photo" data-id="${esc(s.id)}" title="Add Student Photo" style="color:#0284c7;">
                          <i data-lucide="camera" style="width:16px;height:16px;"></i>
                        </button>
                      ` : ''}
                      <button type="button" class="tms-table-action-btn btn-record-biometrics" data-id="${esc(s.id)}" title="Collect Biometrics, Face &amp; NFC" style="color:#1A659F;">
                        <i data-lucide="scan-face" style="width:16px;height:16px;"></i>
                      </button>
                      <button type="button" class="tms-table-action-btn btn-view-profile" data-id="${esc(s.id)}" title="View Profile">
                        <i data-lucide="eye" style="width:16px;height:16px;"></i>
                      </button>
                      <button type="button" class="tms-table-action-btn btn-edit-student" data-id="${esc(s.id)}" title="Edit Student">
                        <i data-lucide="edit-3" style="width:16px;height:16px;"></i>
                      </button>
                      <button type="button" class="tms-table-action-btn btn-del-student" data-id="${esc(s.id)}" title="Delete Student" style="color:#ef4444;">
                        <i data-lucide="trash-2" style="width:16px;height:16px;"></i>
                      </button>
                    </div>
                  </td>
                </tr>
              `).join('') : `
                <tr>
                  <td colspan="9" style="text-align: center; color: var(--text-muted); padding: 40px;">No students enrolled yet.</td>
                </tr>
              `}
            </tbody>
          </table>
        </div>

        <!-- INDUCCION-Style Mobile Card List (auto-shown on <= 768px in Table mode) -->
        <div id="students-mobile-list" class="ind-mobile-list">
          ${students.length ? students.map(s => `
            <div class="ind-mobile-row student-mobile-row" data-student-mobile="${esc(s.id)}" data-level="${esc(s.level || '')}" data-grade="${esc(s.grade || s.class || '')}" data-orphan="${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? '1' : '0'}">
              <div class="ind-mobile-row-top">
                <div style="display:flex; align-items:flex-start; gap:10px; min-width:0; flex:1;">
                  ${canManage ? `<input type="checkbox" class="student-row-check-mobile tms-table-checkbox" value="${esc(s.id)}" style="margin-top:9px; flex-shrink:0;">` : ''}
                  <div class="tms-student-avatar" style="width:38px; height:38px; border-radius:50%; overflow:hidden; flex-shrink:0; display:flex; align-items:center; justify-content:center; background:#eef5fa; border:1.5px solid #bfdbfe; color:#64748b;">
                    ${s.photo ? `<img src="${esc(s.photo)}" alt="${esc(s.fullName)}" data-att-photo-popup="1" data-photo-name="${esc(s.fullName || 'Student')}" data-photo-reg="${esc(s.admissionNo || '')}" data-photo-level="${esc(s.level || s.grade || '')}" style="width:100%; height:100%; object-fit:cover; cursor:zoom-in;" onerror="this.parentElement.innerHTML = '<svg width=17 height=17 viewBox=&quot;0 0 24 24&quot; fill=none stroke=&quot;#64748b&quot; stroke-width=2 stroke-linecap=round stroke-linejoin=round><path d=&quot;M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2&quot;/><circle cx=12 cy=7 r=4/></svg>';">` : '<i data-lucide="user" style="width:17px; height:17px; color:#64748b;"></i>'}
                  </div>
                  <div style="min-width:0;">
                    <div class="ind-mobile-row-title">${esc(s.fullName)}</div>
                    <div class="ind-mobile-row-sub">
                      ${s.level ? esc(s.level) : 'No Level'} · ${(s.grade || s.class) ? 'Class: ' + esc(s.grade || s.class) : 'Class: Not assigned'} · ${esc(s.residentialStatus || s.residential_status || 'Hosteller')}${s.dob ? ' · DOB ' + esc(formatDateDDMMYYYY(s.dob)) : ''}${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? ' · <strong style="color:#dc2626;">ORPHAN</strong>' : ''}
                    </div>
                    ${renderBioMiniChips(s)}
                  </div>
                </div>
                <span class="tms-id-badge" style="flex-shrink:0;">${esc(s.admissionNo || '—')}</span>
              </div>
              <div class="ind-mobile-row-meta">
                <span><strong style="color:var(--text-main);">Guardian:</strong> ${esc(s.guardianName || '—')}</span>
                ${s.guardianPhone ? `<a href="tel:${esc(s.guardianPhone)}" class="ind-meta-phone">${esc(s.guardianPhone)}</a>` : '<span style="color:var(--text-subtle);">No phone</span>'}
              </div>
              <div class="ind-mobile-row-actions">
                <span class="tms-status-pill">${esc((s.status || 'active').toLowerCase())}</span>
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                  ${canManage && !String(s.photo || '').trim() ? `
                    <button type="button" class="tms-table-action-btn btn-quick-add-photo" data-id="${esc(s.id)}" title="Add Student Photo" style="color:#0284c7;"><i data-lucide="camera" style="width:15px;height:15px;"></i></button>
                  ` : ''}
                  <button type="button" class="tms-table-action-btn btn-view-profile" data-id="${esc(s.id)}" title="View"><i data-lucide="eye" style="width:15px;height:15px;"></i></button>
                  <button type="button" class="tms-table-action-btn btn-record-biometrics" data-id="${esc(s.id)}" title="Biometrics"><i data-lucide="scan-face" style="width:15px;height:15px;"></i></button>
                  <button type="button" class="tms-table-action-btn btn-print-id" data-id="${esc(s.id)}" title="ID Card"><i data-lucide="id-card" style="width:15px;height:15px;"></i></button>
                  ${canManage ? `
                    <button type="button" class="tms-table-action-btn btn-edit-student" data-id="${esc(s.id)}" title="Edit"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>
                    <button type="button" class="tms-table-action-btn btn-del-student" data-id="${esc(s.id)}" title="Delete" style="color:#ef4444;"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>
                  ` : ''}
                </div>
              </div>
            </div>
          `).join('') : '<div style="padding:36px 16px; text-align:center; color:var(--text-muted);">No students enrolled yet.</div>'}
        </div>

        <!-- INDUCCION TablePagination Footer -->
        <div id="students-pagination" style="margin-top:12px;"></div>
        <input type="file" id="students-quick-photo-input" accept="image/*" style="display:none;" />
      </div>
    </div>
  `;

    this.bindEvents(container);
    UIComponents.refreshIcons();
  }

  static openBiometricsCollectionHub(container) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const students = this._students || [];
    const bioState = (s) => ({
      face: (() => { const t = String(s.faceToken || s.face_token || ''); return t.startsWith('FD2:') || t.startsWith('FD1:'); })(),
      nfc: Boolean(s.rfidCardId || s.rfid_uid || s.nfcUid || s.nfc_uid),
      fp: Boolean(s.fingerprintEnrolled || s.fingerprintToken || s.fingerprint_token)
    });
    const faceCount = students.filter(s => bioState(s).face).length;
    const nfcCount = students.filter(s => bioState(s).nfc).length;
    const fpCount = students.filter(s => bioState(s).fp).length;
    const fullCount = students.filter(s => { const b = bioState(s); return b.face && b.nfc && b.fp; }).length;
    const levels = Array.from(new Set([
      ...(TMS_CONFIG?.academic?.levels || []),
      ...students.map(s => s.level).filter(Boolean)
    ])).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 115px), 1fr)); gap:8px; text-align:center;">
          <div style="background:rgba(14,165,233,0.1); border:1px solid rgba(14,165,233,0.3); border-radius:11px; padding:8px;">
            <div style="font-size:0.66rem; font-weight:800; color:#0369A1; text-transform:uppercase;">Face ID</div>
            <div style="font-size:1.25rem; font-weight:900; color:#0284C7;">${faceCount}/${students.length}</div>
          </div>
          <div style="background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); border-radius:11px; padding:8px;">
            <div style="font-size:0.66rem; font-weight:800; color:#047857; text-transform:uppercase;">NFC Card</div>
            <div style="font-size:1.25rem; font-weight:900; color:#059669;">${nfcCount}/${students.length}</div>
          </div>
          <div style="background:rgba(139,92,246,0.1); border:1px solid rgba(139,92,246,0.3); border-radius:11px; padding:8px;">
            <div style="font-size:0.66rem; font-weight:800; color:#6D28D9; text-transform:uppercase;">Fingerprint</div>
            <div style="font-size:1.25rem; font-weight:900; color:#7C3AED;">${fpCount}/${students.length}</div>
          </div>
          <div style="background:rgba(26,101,159,0.08); border:1px solid rgba(26,101,159,0.28); border-radius:11px; padding:8px;">
            <div style="font-size:0.66rem; font-weight:800; color:#1A659F; text-transform:uppercase;">All Done</div>
            <div style="font-size:1.25rem; font-weight:900; color:#1A659F;">${fullCount}/${students.length}</div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:minmax(180px, 1.5fr) minmax(120px, 1fr) minmax(140px, 1fr); gap:8px;">
          <input type="search" id="bio-hub-search" class="form-input" placeholder="Search name or Reg ID..." style="height:40px; border-radius:10px; margin:0;">
          <select id="bio-hub-level" class="form-select" style="height:40px; border-radius:10px; margin:0;">
            <option value="all">All Levels</option>
            ${levels.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}
          </select>
          <select id="bio-hub-status" class="form-select" style="height:40px; border-radius:10px; margin:0;">
            <option value="all">All Status</option>
            <option value="missing_face">Missing Face ID</option>
            <option value="missing_nfc">Missing NFC Card</option>
            <option value="missing_fp">Missing Fingerprint</option>
            <option value="complete">Fully Enrolled</option>
          </select>
        </div>

        <div id="bio-hub-list" style="max-height:380px; overflow-y:auto; display:flex; flex-direction:column; gap:8px; padding-right:2px;"></div>
      </div>
    `;

    UIComponents.openModal({
      title: 'Collect Student Biometrics, Face & NFC',
      bodyHtml,
      maxWidth: '760px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
        <button type="button" class="btn btn-secondary" id="btn-bio-hub-bulk-nfc" style="color:#1A659F;"><i data-lucide="radio"></i> Batch NFC Enroller</button>
      `
    });

    const listEl = document.getElementById('bio-hub-list');
    const searchEl = document.getElementById('bio-hub-search');
    const levelEl = document.getElementById('bio-hub-level');
    const statusEl = document.getElementById('bio-hub-status');

    const pill = (lbl, ok) => ok
      ? `<span style="padding:2px 7px; border-radius:999px; font-size:0.65rem; font-weight:800; background:#DCFCE7; color:#15803D; border:1px solid #86EFAC;">${lbl} ✓</span>`
      : `<span style="padding:2px 7px; border-radius:999px; font-size:0.65rem; font-weight:700; background:#F1F5F9; color:#64748B; border:1px solid #CBD5E1;">${lbl} —</span>`;

    const renderRows = () => {
      const q = (searchEl?.value || '').trim().toLowerCase();
      const lv = levelEl?.value || 'all';
      const st = statusEl?.value || 'all';
      const filtered = students.filter(s => {
        if (lv !== 'all' && (s.level || '') !== lv) return false;
        if (q && !`${s.fullName || ''} ${s.admissionNo || ''} ${s.level || ''}`.toLowerCase().includes(q)) return false;
        const b = bioState(s);
        if (st === 'missing_face' && b.face) return false;
        if (st === 'missing_nfc' && b.nfc) return false;
        if (st === 'missing_fp' && b.fp) return false;
        if (st === 'complete' && !(b.face && b.nfc && b.fp)) return false;
        return true;
      });
      if (!listEl) return;
      if (!filtered.length) {
        listEl.innerHTML = `<div style="padding:28px; text-align:center; color:var(--text-muted, #64748B); font-size:0.86rem;">No matching students found.</div>`;
        return;
      }
      listEl.innerHTML = filtered.map(s => {
        const b = bioState(s);
        const photo = s.photo || s.photoUrl || s.photoDataUrl || s.avatar || '';
        const initials = String(s.fullName || 'S').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border:1.5px solid var(--border-color, #E2E8F0); border-radius:12px; background:var(--card-bg, #FFFFFF); flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1 1 200px;">
              <div style="width:40px; height:40px; border-radius:50%; overflow:hidden; flex-shrink:0; background:#EEF5FA; color:#1A659F; font-weight:800; font-size:0.78rem; display:flex; align-items:center; justify-content:center; border:2px solid ${b.face ? '#0EA5E9' : '#CBD5E1'};">
                ${photo ? `<img src="${esc(photo)}" alt="${esc(s.fullName)}" style="width:100%;height:100%;object-fit:cover;" onerror="this.style.display='none';">` : esc(initials)}
              </div>
              <div style="min-width:0; flex:1;">
                <div style="font-weight:800; font-size:0.86rem; color:var(--text-primary, #0F172A); overflow-wrap:anywhere;">${esc(s.fullName || 'Student')}</div>
                <div style="font-size:0.72rem; color:var(--text-secondary, #64748B);">${esc(s.admissionNo || '—')} ${s.level ? `• ${esc(s.level)}` : ''}</div>
                <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:4px;">
                  ${pill('Face', b.face)}${pill('NFC', b.nfc)}${pill('Fingerprint', b.fp)}
                </div>
              </div>
            </div>
            <button type="button" class="btn btn-primary btn-sm btn-bio-hub-enroll" data-id="${esc(s.id)}" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; border-radius:10px; font-weight:700; white-space:nowrap;">
              <i data-lucide="scan-face" style="width:14px;height:14px;"></i> Enroll
            </button>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.btn-bio-hub-enroll').forEach(btn => btn.addEventListener('click', () => {
        const s = students.find(x => x.id === btn.dataset.id);
        if (!s) return;
        UIComponents.closeModal();
        BiometricCredentialModal.open({
          person: s,
          type: 'student',
          onSave: () => this.render(container)
        });
      }));
      UIComponents.refreshIcons();
    };

    searchEl?.addEventListener('input', renderRows);
    levelEl?.addEventListener('change', renderRows);
    statusEl?.addEventListener('change', renderRows);
    document.getElementById('btn-bio-hub-bulk-nfc')?.addEventListener('click', () => {
      UIComponents.closeModal();
      NfcEnrollerModal.open({
        students,
        defaultMode: 'bulk',
        onUpdate: () => this.render(container)
      });
    });

    renderRows();
    UIComponents.refreshIcons();
  }

  static openStudentEditModal(student, container) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const s = student || {};

    const bodyHtml = `
      <div style="font-family: var(--font-sans, system-ui, -apple-system, sans-serif);">
        <!-- Top Photo Upload Card -->
        <div class="stu-ed-photo-card">
          <div class="stu-ed-photo-top">
            <div style="position:relative; width:80px; height:106px; border-radius:10px; overflow:hidden; background:#E2E8F0; border:2px solid #CBD5E1; flex-shrink:0; cursor:pointer;" id="ed-photo-box" title="Click to browse photo">
              <img id="ed-photo-preview" src="${esc(s.photo || '')}" alt="${esc(s.fullName || 'Student')}" style="width:100%; height:100%; object-fit:cover; display:${s.photo ? 'block' : 'none'};" onerror="this.style.display='none'; document.getElementById('ed-photo-empty').style.display='flex';">
              <div id="ed-photo-empty" style="width:100%; height:100%; display:${s.photo ? 'none' : 'flex'}; align-items:center; justify-content:center; color:#94A3B8; font-size:2rem;">
                <i data-lucide="user" style="width:32px;height:32px;color:#64748b;"></i>
              </div>
              <div style="position:absolute; bottom:0; left:0; right:0; background:rgba(15,23,42,0.75); color:#ffffff; font-size:0.62rem; font-weight:700; text-align:center; padding:3px 2px; text-transform:uppercase;">
                Tap to Browse
              </div>
              <input type="file" id="ed-photo-file" accept="image/*" style="display:none;">
            </div>
            <div class="stu-ed-photo-meta">
              <div class="stu-ed-photo-name-row">
                <h4 class="stu-ed-photo-name">${esc(s.fullName || 'Student')}</h4>
                <span class="tms-id-badge" style="font-size:0.74rem; padding:2px 9px; white-space:nowrap;">${esc(s.admissionNo || 'TPS-2026-001')}</span>
              </div>
              <p class="stu-ed-photo-desc">
                Upload or update student passport photograph. Automatically syncs to ID cards, attendance sheets, and profile views.
              </p>
              <div class="stu-ed-photo-hint">
                JPG, PNG or WebP &bull; Max 2MB &bull; Aspect 3:4
              </div>
            </div>
          </div>
          <div class="stu-ed-photo-actions">
            <button type="button" class="btn btn-secondary btn-sm stu-ed-photo-btn" id="ed-photo-upload-btn">
              <i data-lucide="upload" style="width:13px;height:13px;"></i> ${s.photo ? 'Change Photo' : 'Upload Photo'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm stu-ed-photo-btn is-danger" id="ed-photo-del" style="display:${s.photo ? 'inline-flex' : 'none'};">
              <i data-lucide="trash-2" style="width:13px;height:13px;"></i> Delete Photo
            </button>
          </div>
        </div>

        <form id="form-edit-student">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px;">
            <div class="form-group" style="grid-column:1/-1;">
              <label class="form-label">Campus / School Branch <span style="color:#EF4444;">*</span></label>
              <select class="form-select" id="ed-school" style="font-weight:700;">
                ${institutionService.getSchools().map(sc => `<option value="${sc.id}" ${(s.school_id === sc.id || s.schoolId === sc.id || (!s.school_id && institutionService.getActiveSchoolId() === sc.id)) ? 'selected' : ''}>${esc(sc.name)} (${esc(sc.code || sc.shortName || sc.id)})</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Full Name <span style="color:#EF4444;">*</span></label>
              <input class="form-input" id="ed-name" value="${esc(s.fullName || '')}" required style="border-radius:9999px;">
            </div>

            <div class="form-group">
              <label class="form-label">ID / Admission Number <span style="color:#EF4444;">*</span></label>
              <input class="form-input font-mono" id="ed-admission" value="${esc(s.admissionNo || '')}" required style="border-radius:9999px;">
            </div>

            <div class="form-group">
              <label class="form-label">Date of Birth <span style="color:#EF4444;">*</span></label>
              <input type="date" class="form-input" id="ed-dob" value="${esc((s.dob || '').slice(0, 10))}" required>
            </div>

            <div class="form-group">
              <label class="form-label">Gender <span style="color:#EF4444;">*</span></label>
              <select class="form-select" id="ed-gender">
                <option value="Male" selected>Male</option>
              </select>
            </div>

            <div class="form-group">
              <label class="form-label">Level (1–8)</label>
              <select class="form-select" id="ed-level">
                <option value="" ${!s.level ? 'selected' : ''}>Not Set</option>
                ${(TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8']).map(lv => `<option value="${lv}" ${s.level === lv ? 'selected' : ''}>${lv}</option>`).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label">School Class / Grade</label>
              <select class="form-select" id="ed-grade">
                <option value="" ${!(s.grade || s.class) ? 'selected' : ''}>Not Assigned</option>
                ${Array.from(new Set([...(TMS_CONFIG.academic.classes || []), 'STD-I', 'STD-II', 'STD-III', 'STD-IV', 'STD-V', 'STD-VI', 'STD-VII', 'STD-VIII', 'STD-IX', 'STD-X', 'STD-XI', 'STD-XII'])).map(c => `<option value="${esc(c)}" ${(s.grade === c || s.class === c) ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label">Category <span style="color:#EF4444;">*</span></label>
              <input class="form-input" id="ed-category" value="${esc(s.category || 'GENERAL')}" style="border-radius:9999px; text-transform:uppercase;">
            </div>

            <div class="form-group" style="display:flex; align-items:flex-end;">
              <label style="display:flex; align-items:center; gap:9px; width:100%; height:42px; padding:0 14px; border-radius:12px; border:1.5px solid ${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? '#fca5a5' : '#E2E8F0'}; background:${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? '#fef2f2' : '#F8FAFC'}; font-weight:700; font-size:0.86rem; color:#0F172A; cursor:pointer; user-select:none;">
                <input type="checkbox" id="ed-is-orphan" ${(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN') ? 'checked' : ''} style="width:16px; height:16px; accent-color:#dc2626;">
                <span>Mark as Orphan Student</span>
              </label>
            </div>

            <div class="form-group" style="grid-column:1/-1;">
              <label class="form-label">Hostel &amp; Bed Allocation</label>
              <div style="background:#F8FAFC; border:1.5px solid #E2E8F0; border-radius:14px; padding:12px 16px;">
                <div style="font-weight:700; color:#1E293B; font-size:0.9rem;">
                  ${esc(s.hostelBlock || 'Thaiba Boys Hostel Block A')}: <strong>${esc(s.hostelRoom || 'Room 101')} • ${esc(s.hostelBed || 'Bed 1')}</strong>
                </div>
                <div style="font-size:0.75rem; color:#64748B; margin-top:3px;">
                  Bed space is allocated exclusively in the <strong>Hostels &amp; Beds</strong> console.
                </div>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Primary / Guardian Phone <span style="color:#EF4444;">*</span></label>
              <input class="form-input font-mono" id="ed-phone" value="${esc(s.guardianPhone || '')}" placeholder="10-digit mobile">
            </div>

            ${StudentModule.buildExtendedStudentFieldsHtml('ed', s)}

            <div class="form-group" style="grid-column:1/-1;">
              <label class="form-label">Status <span style="color:#EF4444;">*</span></label>
              <select class="form-select" id="ed-status">
                <option value="Active" ${s.status === 'Active' || !s.status ? 'selected' : ''}>Active</option>
                <option value="Inactive" ${s.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
                <option value="On Leave" ${s.status === 'On Leave' ? 'selected' : ''}>On Leave</option>
                <option value="Transferred" ${s.status === 'Transferred' ? 'selected' : ''}>Transferred</option>
              </select>
            </div>
          </div>
          ${StudentModule.buildStudentDocsHtml('ed', s.documents || {})}
        </form>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" id="ed-cancel" style="border-radius:12px; padding:10px 22px; font-weight:700;">Cancel</button>
      <button class="btn btn-primary" id="ed-save" style="border-radius:12px; padding:10px 30px; font-weight:700; background:#1A659F; border-color:#1A659F;">
        Save Changes
      </button>
    `;

    UIComponents.openModal({
      title: `Edit Student Record — ${esc(s.fullName || '')}`,
      bodyHtml,
      footerHtml,
      maxWidth: '820px'
    });
    StudentModule.bindExtendedStudentFieldLogic('ed', 'ed-phone');
    const edDocs = { ...(s.documents || {}) };
    StudentModule.bindStudentDocsLogic('ed', edDocs, {
      getFolder: () => (document.getElementById('ed-admission')?.value.trim() || s.admissionNo || s.id || 'STU')
    });

    // Photo file picker & delete
    const photoBox = document.getElementById('ed-photo-box');
    const photoFile = document.getElementById('ed-photo-file');
    const photoPreview = document.getElementById('ed-photo-preview');
    const photoEmpty = document.getElementById('ed-photo-empty');
    const photoUploadBtn = document.getElementById('ed-photo-upload-btn');
    const photoDelBtn = document.getElementById('ed-photo-del');
    let uploadedPhotoUrl = s.photo || null;
    let photoChanged = false;
    let photoPreUploadPromise = null;

    const syncPhotoState = () => {
      const has = Boolean(uploadedPhotoUrl);
      if (photoPreview) {
        photoPreview.src = uploadedPhotoUrl || '';
        photoPreview.style.display = has ? 'block' : 'none';
      }
      if (photoEmpty) photoEmpty.style.display = has ? 'none' : 'flex';
      if (photoDelBtn) photoDelBtn.style.display = has ? 'inline-flex' : 'none';
      if (photoUploadBtn) photoUploadBtn.innerHTML = `<i data-lucide="upload" style="width:13px;height:13px;"></i> ${has ? 'Change Photo' : 'Upload Photo'}`;
      UIComponents.refreshIcons();
    };

    if (photoBox && photoFile) {
      photoBox.addEventListener('click', () => photoFile.click());
      photoUploadBtn?.addEventListener('click', () => photoFile.click());
      photoFile.addEventListener('change', () => {
        const file = photoFile.files && photoFile.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (e) => {
          try {
            // Instant single-pass compression (~18-26 KB) for crisp ID cards & blazing fast saves
            const compressed = await compressImageDataUrl(e.target.result, { maxWidth: 360, maxHeight: 480, quality: 0.78 });
            uploadedPhotoUrl = compressed || e.target.result;
            photoChanged = true;
            syncPhotoState();

            // Pre-upload in background immediately so Save Changes is instant!
            if (mediaService.isProxyEnabled()) {
              const folder = (document.getElementById('ed-admission')?.value || '').trim() || s.admissionNo || s.id || 'STU';
              photoPreUploadPromise = mediaService.uploadPhoto({
                dataUrl: uploadedPhotoUrl,
                folder,
                fileName: `${folder.replace(/[^a-z0-9_-]/gi, '_')}_photo.jpg`,
                alreadyCompressed: true,
                timeoutMs: 3500
              }).then((up) => {
                if (up?.url && photoChanged) {
                  uploadedPhotoUrl = up.url;
                  if (photoPreview) photoPreview.src = up.url;
                  return up.url;
                }
                return uploadedPhotoUrl;
              }).catch(() => uploadedPhotoUrl);
            } else {
              photoPreUploadPromise = null;
            }
          } catch (err) {
            uploadedPhotoUrl = e.target.result;
            photoChanged = true;
            syncPhotoState();
          }
        };
        reader.readAsDataURL(file);
      });
    }

    photoDelBtn?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: 'Delete Student Photograph?',
        message: `Remove the photograph from ${s.fullName || 'this student'}? Click "Save Changes" afterwards to confirm.`,
        confirmText: 'Delete Photo',
        icon: 'trash-2'
      });
      if (!ok) return;
      uploadedPhotoUrl = null;
      photoChanged = true;
      photoPreUploadPromise = null;
      if (photoFile) photoFile.value = '';
      syncPhotoState();
      UIComponents.showToast('Photo cleared. Click Save Changes to update the student record.', 'info');
    });

    document.getElementById('ed-cancel')?.addEventListener('click', () => UIComponents.closeModal());
    document.getElementById('ed-save')?.addEventListener('click', async () => {
      const name = (document.getElementById('ed-name')?.value || '').trim();
      if (!name) { UIComponents.showToast('Student name is required.', 'warning'); return; }

      const saveBtn = document.getElementById('ed-save');
      const origLabel = saveBtn ? saveBtn.innerHTML : 'Save Changes';
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
      }

      try {
        // Reuse background pre-upload if running (max ~3.5s timeout, zero double compression!)
        if (photoPreUploadPromise) {
          uploadedPhotoUrl = await photoPreUploadPromise;
          photoPreUploadPromise = null;
        }
        const finalPhotoUrl = uploadedPhotoUrl || null;

        const primaryPhone = (document.getElementById('ed-phone')?.value || '').trim();
        const ext = StudentModule.readExtendedStudentFields('ed', primaryPhone);
        const targetSchool = document.getElementById('ed-school')?.value || s.schoolId || s.school_id || 'tgcis';
        const updatedData = {
          fullName: name.toUpperCase(),
          admissionNo: (document.getElementById('ed-admission')?.value || '').trim(),
          dob: document.getElementById('ed-dob')?.value || null,
          gender: document.getElementById('ed-gender')?.value || 'Male',
          level: document.getElementById('ed-level')?.value || null,
          grade: document.getElementById('ed-grade')?.value || null,
          category: (document.getElementById('ed-category')?.value || 'GENERAL').trim().toUpperCase(),
          isOrphan: Boolean(document.getElementById('ed-is-orphan')?.checked),
          guardianPhone: primaryPhone,
          status: document.getElementById('ed-status')?.value || 'Active',
          photo: finalPhotoUrl,
          schoolId: targetSchool,
          documents: edDocs,
          ...ext
        };

        if (s.id && !s.id.startsWith('std-')) {
          const saved = await dbService.update('students', s.id, updatedData);
          if (saved && saved._syncError) {
            throw new Error(saved._syncError);
          }
        } else {
          Object.assign(s, updatedData);
        }

        // Close & notify immediately — audit log runs non-blocking in background
        UIComponents.closeModal();
        UIComponents.showToast('Student record saved!', 'success');
        auditService.log('STUDENT_UPDATED', 'STUDENTS', { studentId: s.id, name, photoChanged }, s.id).catch(() => {});
        StudentModule.render(container);
      } catch (err) {
        console.error('Failed to save student record:', err);
        UIComponents.showToast(`Could not save changes: ${err?.message || 'Unknown error'}`, 'danger');
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = origLabel;
        }
      }
    });

    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
    UIComponents.enhanceAllDatePickers();
  }

  static async deleteStudents(rows, container) {
    const label = rows.length === 1 ? `Delete ${rows[0].fullName}?` : `Delete ${rows.length} selected students?`;
    const ok = await UIComponents.confirm({
      title: 'Delete Student Record(s)',
      message: `Are you sure you want to proceed? ${label} This removes student records, guardian links, and credentials permanently.`,
      confirmText: 'Delete Permanently',
      cancelText: 'Cancel',
      type: 'danger',
      icon: 'trash-2'
    });
    if (!ok) return;
    for (const s of rows) {
      // eslint-disable-next-line no-await-in-loop
      await dbService.delete('students', s.id);
      // eslint-disable-next-line no-await-in-loop
      await auditService.log('STUDENT_DELETED', 'STUDENTS', { studentId: s.id, admissionNo: s.admissionNo, name: s.fullName }, s.id);
    }
    UIComponents.showToast(`${rows.length} student(s) deleted.`, 'success');
    await StudentModule.render(container);
  }

  static bindEvents(container) {
    // View Switcher (Cards vs Table)
    const viewToggle = container.querySelector('#student-view-toggle');
    const cardsContainer = container.querySelector('#students-cards-view-container');
    const tableContainer = container.querySelector('#students-table-view-container');
    const savedView = localStorage.getItem('tms_student_view_mode') || 'table';

    const setView = (mode) => {
      localStorage.setItem('tms_student_view_mode', mode);
      if (viewToggle) {
        viewToggle.querySelectorAll('.view-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.view === mode);
        });
      }
      const mobList = container.querySelector('#students-mobile-list');
      if (cardsContainer) cardsContainer.style.display = mode === 'cards' ? 'grid' : 'none';
      if (tableContainer) tableContainer.classList.toggle('ind-mode-active', mode === 'table');
      if (mobList) mobList.classList.toggle('ind-mode-active', mode === 'table');
    };

    if (viewToggle) {
      viewToggle.querySelectorAll('.view-btn').forEach((b) => {
        b.addEventListener('click', () => setView(b.dataset.view));
      });
    }
    setView(savedView);

    // INDUCCION-style synced Filter + Pagination Engine (Desktop Table, Mobile List & Cards)
    const searchInput = container.querySelector('#search-student-input');
    const levelFilter = container.querySelector('#filter-student-level');
    const classFilter = container.querySelector('#filter-student-class');
    const orphanFilter = container.querySelector('#filter-student-orphan');
    const pgMount = container.querySelector('#students-pagination');
    const savedFilter = StudentModule._filterState || (StudentModule._filterState = { level: 'all', grade: 'all', orphan: 'all', search: '', page: 1 });
    if (levelFilter && savedFilter.level && Array.from(levelFilter.options).some((o) => o.value === savedFilter.level)) {
      levelFilter.value = savedFilter.level;
    }
    if (classFilter && savedFilter.grade && Array.from(classFilter.options).some((o) => o.value === savedFilter.grade)) {
      classFilter.value = savedFilter.grade;
    }
    if (orphanFilter && savedFilter.orphan && Array.from(orphanFilter.options).some((o) => o.value === savedFilter.orphan)) {
      orphanFilter.value = savedFilter.orphan;
    }
    if (searchInput && savedFilter.search) {
      searchInput.value = savedFilter.search;
    }
    let pgPage = Math.max(1, Number(savedFilter.page) || 1);
    let pgSize = Number(localStorage.getItem('tgcis_student_page_size')) || 10;

    const applyStudentViewPagination = () => {
      const rawQuery = searchInput?.value || '';
      const query = rawQuery.toLowerCase().trim();
      const levelVal = levelFilter?.value || 'all';
      const gradeVal = classFilter?.value || 'all';
      const orphanVal = orphanFilter?.value || 'all';
      StudentModule._filterState = { level: levelVal, grade: gradeVal, orphan: orphanVal, search: rawQuery, page: pgPage };
      const rows = Array.from(container.querySelectorAll('#students-table tbody tr[data-student-row]'));
      const mobRows = Array.from(container.querySelectorAll('#students-mobile-list .student-mobile-row'));
      const cards = Array.from(container.querySelectorAll('#students-cards-view-container .student-card'));

      const matches = (el) => {
        const elLevel = el.dataset.level || '';
        const elGrade = el.dataset.grade || '';
        const isOrph = el.dataset.orphan === '1';
        const lOk = levelVal === 'all' || (levelVal === '__unassigned__' ? !elLevel : elLevel === levelVal);
        if (!lOk) return false;
        const gOk = gradeVal === 'all' || (gradeVal === '__unassigned__' ? !elGrade : elGrade === gradeVal);
        if (!gOk) return false;
        if (orphanVal === 'orphan' && !isOrph) return false;
        if (orphanVal === 'non-orphan' && isOrph) return false;
        if (!query) return true;
        return (el.innerText || '').toLowerCase().includes(query);
      };

      const matchedIds = new Set();
      rows.forEach((r) => { if (matches(r)) matchedIds.add(r.dataset.studentRow); });
      const orderedIds = rows.map(r => r.dataset.studentRow).filter(id => matchedIds.has(id));
      const total = orderedIds.length;
      const totalPages = Math.max(1, Math.ceil(total / pgSize));
      if (pgPage > totalPages) { pgPage = 1; StudentModule._filterState.page = 1; }
      const start = (pgPage - 1) * pgSize;
      const visibleIds = new Set(orderedIds.slice(start, start + pgSize));

      rows.forEach((r) => {
        r.style.display = visibleIds.has(r.dataset.studentRow) ? '' : 'none';
      });
      mobRows.forEach((m) => {
        m.style.display = visibleIds.has(m.dataset.studentMobile) ? '' : 'none';
      });
      cards.forEach((c) => {
        c.style.display = visibleIds.has(c.dataset.studentCard) ? 'flex' : 'none';
      });

      if (pgMount) {
        pgMount.innerHTML = renderTablePagination({
          page: pgPage,
          pageSize: pgSize,
          totalItems: total,
          pageSizeOptions: [10, 25, 50, 100],
          idPrefix: 'students-pg'
        });
        bindPaginationEvents(pgMount, {
          onPageChange: (p) => {
            pgPage = p;
            StudentModule._filterState.page = p;
            applyStudentViewPagination();
            container.querySelector('#students-pagination')?.scrollIntoView({ behavior: 'smooth', block: 'end' });
          },
          onPageSizeChange: (sz) => {
            pgSize = sz;
            pgPage = 1;
            StudentModule._filterState.page = 1;
            localStorage.setItem('tgcis_student_page_size', String(sz));
            applyStudentViewPagination();
          }
        });
      }
    };

    if (searchInput) {
      searchInput.addEventListener('input', () => { pgPage = 1; applyStudentViewPagination(); });
    }
    if (levelFilter) {
      levelFilter.addEventListener('change', () => { pgPage = 1; applyStudentViewPagination(); });
    }
    if (classFilter) {
      classFilter.addEventListener('change', () => { pgPage = 1; applyStudentViewPagination(); });
    }
    if (orphanFilter) {
      orphanFilter.addEventListener('change', () => { pgPage = 1; applyStudentViewPagination(); });
    }
    applyStudentViewPagination();

    // Keep mobile checkboxes synced with desktop checkboxes
    container.querySelectorAll('.student-row-check-mobile').forEach((mc) => {
      mc.addEventListener('change', () => {
        const match = container.querySelector(`.student-row-check[value="${mc.value}"]`);
        if (match) match.checked = mc.checked;
        const countEl = container.querySelector('#students-selected-count');
        if (countEl) countEl.innerText = container.querySelectorAll('.student-row-check:checked').length;
      });
    });

    /* ---- Selection, bulk actions, edit & delete ---- */
    const students = this._students || [];
    const canManage = PermissionEngine.can(CAPABILITIES.MANAGE_STUDENTS);
    const checked = () => Array.from(container.querySelectorAll('.student-row-check:checked')).map((c) => c.value);
    const syncCount = () => {
      const el = container.querySelector('#students-selected-count');
      if (el) el.innerText = checked().length;
    };
    const selectedStudents = () => students.filter((s) => checked().includes(s.id));

    container.querySelectorAll('.student-row-check').forEach((c) => c.addEventListener('change', syncCount));
    const selectAllCb = container.querySelector('#students-select-all-cb');
    if (selectAllCb) {
      selectAllCb.addEventListener('change', () => {
        container.querySelectorAll('.student-row-check').forEach((c) => { c.checked = selectAllCb.checked; });
        syncCount();
      });
    }
    const selectAllBtn = container.querySelector('#btn-students-select-all');
    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        container.querySelectorAll('.student-row-check').forEach((c) => { c.checked = true; });
        syncCount();
      });
    }
    const clearBtn = container.querySelector('#btn-students-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        container.querySelectorAll('.student-row-check').forEach((c) => { c.checked = false; });
        syncCount();
      });
    }
    const bulkDelete = container.querySelector('#btn-students-bulk-delete');
    if (bulkDelete) {
      bulkDelete.addEventListener('click', () => {
        const rows = selectedStudents();
        if (!rows.length) { UIComponents.showToast('Select at least one student.', 'warning'); return; }
        this.deleteStudents(rows, container);
      });
    }
    const bulkImportBtn = container.querySelector('#btn-bulk-import-students');
    if (bulkImportBtn) {
      bulkImportBtn.addEventListener('click', () => StudentModule.openBulkImportModal(container));
    }

    const bulkEditBtn = container.querySelector('#btn-students-bulk-edit');
    if (bulkEditBtn) {
      bulkEditBtn.addEventListener('click', () => {
        const rows = selectedStudents();
        if (!rows.length) { UIComponents.showToast('Please select at least one student.', 'warning'); return; }
        StudentModule.openBulkEditModal(rows, container);
      });
    }

    const bulkClassBtn = container.querySelector('#btn-students-bulk-class');
    if (bulkClassBtn) {
      bulkClassBtn.addEventListener('click', () => {
        const rows = selectedStudents();
        if (!rows.length) { UIComponents.showToast('Please select at least one student.', 'warning'); return; }
        StudentModule.openBulkClassModal(rows, container);
      });
    }

    const bulkStatusBtn = container.querySelector('#btn-students-bulk-status');
    if (bulkStatusBtn) {
      bulkStatusBtn.addEventListener('click', () => {
        const rows = selectedStudents();
        if (!rows.length) { UIComponents.showToast('Please select at least one student.', 'warning'); return; }
        StudentModule.openBulkStatusModal(rows, container);
      });
    }

    const bulkRollBtn = container.querySelector('#btn-students-bulk-roll');
    if (bulkRollBtn) {
      bulkRollBtn.addEventListener('click', () => {
        const rows = selectedStudents();
        if (!rows.length) { UIComponents.showToast('Please select at least one student.', 'warning'); return; }
        StudentModule.openBulkRollModal(rows, container);
      });
    }
    const bulkExport = container.querySelector('#btn-students-bulk-export');
    if (bulkExport) {
      bulkExport.addEventListener('click', () => {
        const rows = selectedStudents();
        if (!rows.length) { UIComponents.showToast('Select at least one student.', 'warning'); return; }
        const header = ['Admission No', 'Roll', 'Name', 'Gender', 'DOB', 'Level', 'School Class', 'Section', 'Guardian', 'Phone', 'Blood', 'Status'];
        const data = rows.map((s) => [s.admissionNo, s.rollNo, s.fullName, s.gender, s.dob, s.level || '', s.grade || '', s.section, s.guardianName, s.guardianPhone, s.bloodGroup, s.status]);
        downloadCsv(`TGCIS_Students_${new Date().toISOString().slice(0, 10)}.csv`, [header, ...data]);
        UIComponents.showToast('Selected students exported.', 'success');
      });
    }
    container.querySelector('#btn-students-portal-creds')?.addEventListener('click', () => {
      this.openPortalCredentialsHub(students);
    });
    container.querySelector('#btn-students-collect-biometrics')?.addEventListener('click', () => {
      this.openBiometricsCollectionHub(container);
    });

    container.querySelectorAll('.btn-record-biometrics').forEach((b) =>
      b.addEventListener('click', () => {
        const s = students.find((x) => x.id === b.dataset.id);
        if (s) {
          BiometricCredentialModal.open({
            person: s,
            type: 'student',
            onSave: () => this.render(container)
          });
        }
      }));

    container.querySelector('#btn-student-nfc-enroller')?.addEventListener('click', () => {
      NfcEnrollerModal.open({
        students: this._students,
        onUpdate: () => this.render(container)
      });
    });

    container.querySelector('#btn-students-bulk-nfc')?.addEventListener('click', () => {
      const rows = selectedStudents();
      NfcEnrollerModal.open({
        students: rows.length ? rows : this._students,
        defaultMode: 'bulk',
        onUpdate: () => this.render(container)
      });
    });

    const quickPhotoInput = container.querySelector('#students-quick-photo-input');
    let quickPhotoTarget = null;
    let quickPhotoBtn = null;
    container.querySelectorAll('.btn-quick-add-photo').forEach((b) =>
      b.addEventListener('click', () => {
        const s = students.find((x) => x.id === b.dataset.id);
        if (!s || !quickPhotoInput) return;
        quickPhotoTarget = s;
        quickPhotoBtn = b;
        quickPhotoInput.value = '';
        quickPhotoInput.click();
      }));
    quickPhotoInput?.addEventListener('change', async () => {
      const file = quickPhotoInput.files && quickPhotoInput.files[0];
      const s = quickPhotoTarget;
      const btn = quickPhotoBtn;
      if (!file || !s) return;
      const origHtml = btn ? btn.innerHTML : '';
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="loader-2" class="spin" style="width:15px;height:15px;"></i>';
        UIComponents.refreshIcons();
      }
      try {
        UIComponents.showToast(`Uploading photo for ${s.fullName || 'student'}...`, 'info');
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target.result);
          reader.onerror = () => reject(new Error('Could not read image file'));
          reader.readAsDataURL(file);
        });
        let finalPhotoUrl = await compressImageDataUrl(dataUrl, { maxWidth: 360, maxHeight: 480, quality: 0.78 }).catch(() => dataUrl);
        if (mediaService.isProxyEnabled()) {
          const folder = String(s.admissionNo || s.id || 'STU').trim();
          const up = await mediaService.uploadPhoto({
            dataUrl: finalPhotoUrl,
            folder,
            fileName: `${folder.replace(/[^a-z0-9_-]/gi, '_')}_photo.jpg`,
            alreadyCompressed: true,
            timeoutMs: 4000
          }).catch(() => null);
          if (up?.url) finalPhotoUrl = up.url;
        }
        if (s.id && !s.id.startsWith('std-')) {
          const saved = await dbService.update('students', s.id, { photo: finalPhotoUrl });
          if (saved && saved._syncError) throw new Error(saved._syncError);
        } else {
          s.photo = finalPhotoUrl;
        }
        auditService.log('STUDENT_PHOTO_ADDED', 'STUDENTS', { studentId: s.id, name: s.fullName }, s.id).catch(() => {});
        UIComponents.showToast(`Photo added for ${s.fullName || 'student'}!`, 'success');
        StudentModule.render(container);
      } catch (err) {
        console.error('Quick photo upload failed:', err);
        UIComponents.showToast(`Could not upload photo: ${err?.message || 'Unknown error'}`, 'danger');
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = origHtml;
          UIComponents.refreshIcons();
        }
      } finally {
        quickPhotoTarget = null;
        quickPhotoBtn = null;
        quickPhotoInput.value = '';
      }
    });

    container.querySelectorAll('.btn-edit-student').forEach((b) =>
      b.addEventListener('click', () => {
        const s = students.find((x) => x.id === b.dataset.id);
        if (s) this.openStudentEditModal(s, container);
      }));
    container.querySelectorAll('.btn-del-student').forEach((b) =>
      b.addEventListener('click', () => {
        const s = students.find((x) => x.id === b.dataset.id);
        if (s) this.deleteStudents([s], container);
      }));

    const newAdmBtn = container.querySelector('#btn-new-admission');
    if (newAdmBtn) {
      newAdmBtn.addEventListener('click', () => {
        const esc = (v) => UIComponents.escapeHtml(v);
        UIComponents.openModal({
          title: 'Enroll Student — New or Previous Years',
          maxWidth: '720px',
          bodyHtml: `
            <form id="form-enroll-student">
              <div style="margin-bottom:14px; padding:12px 14px; background:rgba(37,99,235,0.06); border:1.5px solid rgba(37,99,235,0.25); border-radius:10px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
                <div>
                  <div style="font-weight:700; font-size:0.88rem; color:#1e40af; display:flex; align-items:center; gap:6px;">
                    <i data-lucide="history" style="width:16px;height:16px;"></i> Previous Year / Already Admitted Student?
                  </div>
                  <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">Check this to manually enter their original historical Admission Number and Roll Number.</div>
                </div>
                <label style="display:inline-flex; align-items:center; cursor:pointer; gap:6px; font-weight:700; font-size:0.85rem; color:#1e40af;">
                  <input type="checkbox" id="adm-is-historical" style="width:18px; height:18px; cursor:pointer;">
                  <span>Manual Admission No</span>
                </label>
              </div>

              <div id="historical-fields-container" style="display:none; margin-bottom:14px; padding:12px; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:8px;">
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
                  <div class="form-group">
                    <label class="form-label" style="font-weight:700; color:#1e40af;">Original Admission Number *</label>
                    <input class="form-input font-mono" id="adm-manual-no" placeholder="e.g. TMS/2022/045 or 1042">
                  </div>
                  <div class="form-group">
                    <label class="form-label">Original Roll Number</label>
                    <input class="form-input font-mono" id="adm-manual-roll" placeholder="e.g. 14">
                  </div>
                </div>
              </div>

              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px;">
                <div class="form-group">
                  <label class="form-label">Full Name *</label>
                  <input class="form-input" id="adm-fullname" required placeholder="e.g. Adil Mansoor">
                </div>
                <div class="form-group">
                  <label class="form-label">Date of Birth</label>
                  <input type="date" class="form-input" id="adm-dob">
                </div>
                <div class="form-group">
                  <label class="form-label">Gender</label>
                  <select class="form-select" id="adm-gender">
                    <option value="Male" selected>Male</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Blood Group</label>
                  <select class="form-select" id="adm-blood">
                    <option value="">Not Recorded</option>
                    <option>O+</option><option>O-</option><option>A+</option><option>A-</option>
                    <option>B+</option><option>B-</option><option>AB+</option><option>AB-</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Level (1–8)</label>
                  <select class="form-select" id="adm-level">
                    <option value="">Not Set</option>
                    ${(TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8']).map(lv => `<option value="${lv}" ${lv === 'Level 1' ? 'selected' : ''}>${lv}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">School Class / Grade</label>
                  <select class="form-select" id="adm-grade">
                    <option value="">Not Assigned</option>
                    ${TMS_CONFIG.academic.classes.map(c => `<option value="${c}">${c}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Section *</label>
                  <select class="form-select" id="adm-section">
                    <option>A</option><option>B</option><option>C</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Primary / Guardian Phone *</label>
                  <input class="form-input font-mono" id="adm-phone" placeholder="10-digit mobile">
                </div>
              </div>
              <div class="form-group" style="grid-column:1/-1; margin-top:8px;">
                <label class="form-label">Campus / School Branch *</label>
                <select class="form-select" id="adm-school" style="font-weight:700;">
                  ${institutionService.getSchools().map(sc => `<option value="${sc.id}" ${(institutionService.getActiveSchoolId() === sc.id) ? 'selected' : ''}>${esc(sc.name)} (${esc(sc.code || sc.shortName || sc.id)})</option>`).join('')}
                </select>
              </div>
              <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap:12px; margin-top:10px;">
                ${StudentModule.buildExtendedStudentFieldsHtml('adm', {})}
              </div>
              ${StudentModule.buildStudentDocsHtml('adm', {})}
            </form>
          `,
          maxWidth: '820px',
          footerHtml: `
            <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
            <button class="btn btn-primary" id="btn-save-enrollment">Confirm Enrollment</button>
          `
        });
        StudentModule.bindExtendedStudentFieldLogic('adm', 'adm-phone');
        const admDocs = {};
        StudentModule.bindStudentDocsLogic('adm', admDocs, {
          getFolder: () => (document.getElementById('adm-manual-no')?.value.trim() || document.getElementById('adm-fullname')?.value.trim().replace(/\s+/g, '_').toUpperCase() || 'NEW_STU')
        });

        const histCb = document.getElementById('adm-is-historical');
        const histContainer = document.getElementById('historical-fields-container');
        if (histCb && histContainer) {
          histCb.addEventListener('change', () => {
            histContainer.style.display = histCb.checked ? 'block' : 'none';
          });
        }

        document.getElementById('btn-save-enrollment').addEventListener('click', async () => {
          const fullName = document.getElementById('adm-fullname').value.trim();
          const dob = document.getElementById('adm-dob').value;
          const gender = document.getElementById('adm-gender').value;
          const bloodGroup = document.getElementById('adm-blood').value;
          const level = document.getElementById('adm-level')?.value || null;
          const grade = document.getElementById('adm-grade').value || null;
          const section = document.getElementById('adm-section').value;
          const guardianPhone = document.getElementById('adm-phone').value.trim();
          const ext = StudentModule.readExtendedStudentFields('adm', guardianPhone);

          if (!fullName) {
            UIComponents.showToast('Please enter student full name', 'warning');
            return;
          }

          const isHistorical = document.getElementById('adm-is-historical')?.checked;
          let admissionNo = '';
          let rollNo = '';

          if (isHistorical) {
            admissionNo = document.getElementById('adm-manual-no')?.value.trim();
            rollNo = document.getElementById('adm-manual-roll')?.value.trim();
            if (!admissionNo) {
              UIComponents.showToast('Please enter the historical admission number.', 'warning');
              return;
            }
          } else {
            const existing = await dbService.select('students');
            admissionNo = generateNextStudentRegNo(existing);
            const seqMatch = admissionNo.match(/(\d{4})$/);
            rollNo = seqMatch ? String(parseInt(seqMatch[1], 10)).padStart(2, '0') : '01';
          }

          const targetSchoolId = document.getElementById('adm-school')?.value || (institutionService.getActiveSchoolId() === 'all' ? 'tps' : institutionService.getActiveSchoolId());

          const newStudent = await dbService.insert('students', {
            admissionNo,
            rollNo,
            fullName: fullName.toUpperCase(),
            dob: dob || null,
            gender,
            level,
            grade,
            section,
            guardianPhone,
            school_id: targetSchoolId,
            schoolId: targetSchoolId,
            status: 'Active',
            leaveStatus: null,
            documents: admDocs,
            ...ext,
            bloodGroup: ext.bloodGroup || bloodGroup || null
          });

          if (newStudent._syncError) {
            UIComponents.showToast(`Enrollment could not be saved: ${newStudent._syncError}`, 'danger');
            return;
          }

          await auditService.log('STUDENT_ENROLLED', 'ACADEMIC', { admissionNo, fullName, grade, isHistorical: !!isHistorical }, newStudent.id);
          UIComponents.closeModal();
          UIComponents.showToast(`Student ${fullName} enrolled (${admissionNo})!`, 'success');
          StudentModule.render(container);
        });
      });
    }

    // Bulk ID Card generator button
    const bulkIdBtn = container.querySelector('#btn-bulk-print-id-cards');
    if (bulkIdBtn) {
      bulkIdBtn.addEventListener('click', () => StudentModule.openBulkIdCardModal());
    }

    // Medical & Infirmary Roster Button
    const infirmaryBtn = container.querySelector('#btn-infirmary-roster');
    if (infirmaryBtn) {
      infirmaryBtn.addEventListener('click', () => StudentModule.openInfirmaryRosterModal(this._students || []));
    }

    // Permanent Register Number Notice Board PDF
    const regNoBoardBtn = container.querySelector('#btn-students-regno-board');
    if (regNoBoardBtn) {
      regNoBoardBtn.addEventListener('click', () => ExamLogisticsModule.openRegNoNoticeBoardModal(this._students || []));
    }

    // Post-Exam Level Promotion Wizard (Level 1 → Level 2 → ... → Level 8 → Graduated)
    const promoteBtn = container.querySelector('#btn-students-promote-levels');
    if (promoteBtn) {
      promoteBtn.addEventListener('click', () => StudentModule.openLevelPromotionModal(container));
    }

    // Regenerate Sequential Register IDs (Current Students Only)
    const regenRegBtn = container.querySelector('#btn-students-regen-regno');
    if (regenRegBtn) {
      regenRegBtn.addEventListener('click', () => StudentModule.openRegenRegIdsModal(container));
    }

    // Individual ID Card generator
    container.querySelectorAll('.btn-print-id').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = e.currentTarget.dataset.id;
        const students = await dbService.select('students');
        const s = students.find(item => item.id === id);
        if (!s) return;
        await StudentModule.openStudentIdCardModal(s);
      });
    });

    // Merit & Demerit Log Modal
    container.querySelectorAll('.btn-merit-log').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = e.currentTarget.dataset.id;
        const students = await dbService.select('students');
        const s = students.find(item => item.id === id);
        if (!s) return;
        await StudentModule.openMeritModal(s, container);
      });
    });

    // Comprehensive Student Profile Modal
    container.querySelectorAll('.btn-view-profile').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = e.currentTarget.dataset.id;
        const students = (this._students && this._students.length) ? this._students : ((await dbService.select('students')) || []);
        const allStudents = students || [];
        const s = allStudents.find(item => item.id === id);
        if (!s) return;
        await StudentModule.openStudentProfileModal(s, container);
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Student Behavioral Merit & Demerit Conduct Ledger                  */
  /* ------------------------------------------------------------------ */
  static async openMeritModal(student, container) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const allMerits = await dbService.select('student_merits') || [];
    const studentMerits = allMerits.filter(m => m.studentId === student.id || m.admissionNo === student.admissionNo);

    // Compute Net Points
    let netScore = 0;
    studentMerits.forEach(m => {
      const pts = parseInt(m.points, 10) || 0;
      if (m.type === 'merit') netScore += pts;
      else netScore -= Math.abs(pts);
    });

    const bodyHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
        <!-- Student Header -->
        <div style="display: flex; align-items: center; justify-content: space-between; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin-bottom: 16px;">
          <div>
            <div style="font-size: 1.15rem; font-weight: 800; color: #0f172a;">${esc(student.fullName)}</div>
            <div style="font-size: 0.8rem; color: #64748b;">Adm: <strong class="font-mono">${esc(student.admissionNo)}</strong> • Roll: <strong>${esc(student.rollNo || '—')}</strong> • Class: <strong>${esc(student.grade)} ${esc(student.section || 'A')}</strong></div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 0.72rem; text-transform: uppercase; color: #64748b; font-weight: 700;">Conduct Score</div>
            <span class="badge ${netScore >= 20 ? 'badge-success' : netScore >= 0 ? 'badge-info' : 'badge-danger'}" style="font-size: 1.05rem; padding: 4px 12px; margin-top: 2px;">
              ${netScore > 0 ? '+' : ''}${netScore} Points
            </span>
          </div>
        </div>

        <!-- Add Award / Demerit Form -->
        <div style="background: #ffffff; border: 1.5px solid #1A659F; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
          <div style="font-size: 0.88rem; font-weight: 700; color: #134e7a; margin-bottom: 10px; display: flex; align-items: center; gap: 6px;">
            <i data-lucide="plus-circle" style="width: 16px; height: 16px;"></i> Award Merit Badge or Record Disciplinary Notice
          </div>
          <div style="display: grid; grid-template-columns: 140px 1fr 100px; gap: 10px; margin-bottom: 10px;">
            <div>
              <label class="form-label" style="font-size: 0.75rem;">Action Type</label>
              <select class="form-select" id="inp-merit-type" style="padding: 6px 10px; font-size: 0.82rem;">
                <option value="merit">Merit Badge</option>
                <option value="demerit">Demerit / Notice</option>
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size: 0.75rem;">Category / Recognition</label>
              <select class="form-select" id="inp-merit-cat" style="padding: 6px 10px; font-size: 0.82rem;">
                <option value="Quranic Adab & Sunnah Etiquette|10">Quranic Adab & Sunnah Etiquette (+10 pts)</option>
                <option value="Academic Excellence & Olympiad|15">Academic Excellence & Olympiad (+15 pts)</option>
                <option value="100% Punctuality & Perfect Attendance|10">100% Punctuality & Attendance (+10 pts)</option>
                <option value="Peer Assistance & Campus Service|10">Peer Assistance & Campus Service (+10 pts)</option>
                <option value="Co-Curricular, Arts & Speech Contest|10">Co-Curricular & Speech (+10 pts)</option>
                <option value="Late Arrival to Morning Assembly|5">Late Arrival to Morning Assembly (-5 pts)</option>
                <option value="Homework Incompletion / Neglect|5">Homework Incompletion (-5 pts)</option>
                <option value="Uniform / Dress Code Infraction|5">Uniform / Dress Code Infraction (-5 pts)</option>
                <option value="Classroom Disruptive Behavior|10">Classroom Disruptive Behavior (-10 pts)</option>
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size: 0.75rem;">Points</label>
              <input type="number" class="form-input font-mono" id="inp-merit-points" value="10" style="padding: 6px 10px; font-size: 0.82rem; text-align: center;">
            </div>
          </div>
          <div style="display: flex; gap: 10px; align-items: flex-end;">
            <div style="flex: 1;">
              <label class="form-label" style="font-size: 0.75rem;">Teacher's Note / Context</label>
              <input type="text" class="form-input" id="inp-merit-notes" placeholder="e.g. Demonstrated exceptional humility and kindness helping Grade 1 students." style="padding: 6px 10px; font-size: 0.82rem;">
            </div>
            <button class="btn btn-primary" id="btn-save-merit-entry" style="padding: 6px 16px; font-size: 0.82rem;">
              <i data-lucide="check"></i> Record Entry
            </button>
          </div>
        </div>

        <!-- History Ledger -->
        <div>
          <div style="font-size: 0.82rem; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 8px; letter-spacing: 0.5px;">
            Conduct &amp; Merit History Timeline:
          </div>
          <div style="max-height: 240px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 8px;">
            ${studentMerits.length ? `
              <table class="tms-table" style="font-size: 0.8rem;">
                <thead>
                  <tr style="background: #f8fafc;">
                    <th style="width: 80px;">Type</th>
                    <th>Category</th>
                    <th>Teacher's Note</th>
                    <th style="width: 75px; text-align: center;">Points</th>
                    <th style="width: 90px;">Date</th>
                  </tr>
                </thead>
                <tbody>
                  ${studentMerits.map(m => `
                    <tr>
                      <td>
                        <span class="badge ${m.type === 'merit' ? 'badge-success' : 'badge-danger'}" style="font-size: 0.7rem;">
                          ${m.type === 'merit' ? 'MERIT' : 'DEMERIT'}
                        </span>
                      </td>
                      <td><strong>${esc(m.category)}</strong></td>
                      <td style="color: #64748b;">${esc(m.reason || '—')}</td>
                      <td style="text-align: center; font-weight: 700; color: ${m.type === 'merit' ? '#1A659F' : '#dc2626'};" class="font-mono">
                        ${m.type === 'merit' ? '+' : '-'}${Math.abs(m.points)}
                      </td>
                      <td style="font-size: 0.75rem; color: #64748b;">${esc(m.date || (m.createdAt || '').slice(0, 10))}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : `
              <div style="text-align: center; color: var(--text-muted); padding: 24px; font-size: 0.85rem;">
                No merit or discipline events recorded yet for this student. Student is in perfect standing.
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Student Behavioral & Merit Log — ${student.fullName}`,
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
      `
    });

    UIComponents.refreshIcons();

    // Auto-update points when category changes
    const catSelect = document.getElementById('inp-merit-cat');
    const ptsInput = document.getElementById('inp-merit-points');
    const typeSelect = document.getElementById('inp-merit-type');
    if (catSelect && ptsInput) {
      catSelect.addEventListener('change', () => {
        const parts = catSelect.value.split('|');
        if (parts[1]) ptsInput.value = parts[1];
        if (/^(Late Arrival|Homework Incompletion|Uniform \/ Dress Code|Classroom Disruptive)/.test(parts[0])) {
          typeSelect.value = 'demerit';
        } else {
          typeSelect.value = 'merit';
        }
      });
    }

    // Save entry
    const saveBtn = document.getElementById('btn-save-merit-entry');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const catVal = catSelect.value.split('|')[0];
        const points = parseInt(ptsInput.value, 10) || 10;
        const notes = document.getElementById('inp-merit-notes').value.trim();
        const type = typeSelect.value;

        saveBtn.disabled = true;
        saveBtn.innerText = 'Saving...';

        await dbService.insert('student_merits', {
          studentId: student.id,
          studentName: student.fullName,
          admissionNo: student.admissionNo,
          grade: student.grade,
          type,
          category: catVal,
          points,
          reason: notes,
          date: new Date().toISOString().split('T')[0]
        });

        await auditService.log('MERIT_AWARDED', 'STUDENTS', {
          student: student.fullName,
          admissionNo: student.admissionNo,
          type,
          category: catVal,
          points
        });

        UIComponents.showToast(`${type === 'merit' ? 'Merit badge' : 'Disciplinary note'} saved!`, 'success');
        StudentModule.openMeritModal(student, container);
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Comprehensive 360-Degree Student Profile Viewer                    */
  /* ------------------------------------------------------------------ */
  static async openStudentProfileModal(student, container) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const s = student || {};
    const sAdm = String(s.admissionNo || s.admission_no || '').trim().toUpperCase();
    const matchStu = (r) => {
      if (!r) return false;
      const rid = r.studentId || r.student_id || '';
      const rAdm = String(r.admissionNo || r.admission_no || '').trim().toUpperCase();
      if (s.id && rid && rid === s.id) return true;
      if (sAdm && rAdm && rAdm === sAdm) return true;
      return false;
    };

    const profileDocs = { ...(s.documents || {}) };
    const [
      allAtt,
      allGenSessions,
      allMarks,
      allQuranEvals,
      allAssess,
      allInvoices,
      allExamFees,
      allPocketTxs,
      allLeaves,
      allSickLogs,
      allDorms,
      allCands
    ] = await Promise.all([
      dbService.select('attendance_records').catch(() => []),
      dbService.select('general_attendance_sessions').catch(() => []),
      dbService.select('exam_marks').catch(() => []),
      dbService.select('quran_exam_evaluations').catch(() => []),
      dbService.select('exam_assessments').catch(() => []),
      dbService.select('invoices').catch(() => []),
      dbService.select('exam_fee_payments').catch(() => []),
      dbService.select('pocket_money_transactions').catch(() => []),
      dbService.select('student_leaves').catch(() => []),
      dbService.select('student_sick_logs').catch(() => []),
      dbService.select('dormitories').catch(() => []),
      STUDENT_DOC_SLOTS.some((sl) => profileDocs[sl.key]?.url || profileDocs[sl.key]?.dataUrl)
        ? Promise.resolve([])
        : dbService.select('induccion_passed_candidates').catch(() => [])
    ]);

    if (Array.isArray(allCands) && allCands.length) {
      const match = allCands.find((c) =>
        (s.id && (c.admittedStudentId === s.id || c.admitted_student_id === s.id)) ||
        (sAdm && String(c.admissionNo || c.admission_no || '').trim().toUpperCase() === sAdm)
      );
      if (match?.documents && typeof match.documents === 'object') {
        Object.assign(profileDocs, match.documents);
        s.documents = { ...profileDocs };
      }
    }

    // 1. Attendance Summary (Regular + General Attendance Sessions with full date, time & metadata)
    const attLogs = [];
    const normStatus = (st) => {
      const k = String(st || '').toUpperCase();
      if (k === 'PRESENT' || k === 'P' || k === 'IN') return 'PRESENT';
      if (k === 'LATE' || k === 'L') return 'LATE';
      if (k === 'ABSENT' || k === 'A' || k === 'AB') return 'ABSENT';
      if (k === 'LEAVE' || k === 'ON_LEAVE' || k === 'LV') return 'LEAVE';
      if (k === 'SICK' || k === 'SK') return 'SICK';
      return k || 'PRESENT';
    };
    (allAtt || []).filter(matchStu).forEach((a) => {
      const ts = a.timestamp || a.createdAt || '';
      const rawTime = a.time ? formatTime12h(a.time) : (ts ? formatTime12h(ts) : '');
      const cleanTime = rawTime && rawTime !== '—' ? rawTime : '';
      const dStr = a.date || String(ts).slice(0, 10) || '';
      const sortTs = ts && !isNaN(new Date(ts).getTime()) ? new Date(ts).getTime() : (dStr ? new Date(`${dStr}T${a.time && /^\d{1,2}:\d{2}/.test(a.time) ? a.time.slice(0, 5) : '00:00'}`).getTime() || 0 : 0);
      attLogs.push({
        date: dStr,
        time: cleanTime,
        sortTs,
        label: a.sessionLabel || a.period || a.method || 'Daily Roll Call',
        method: a.method || 'Manual',
        location: a.location || '',
        takenBy: a.markedBy || a.takenBy || '',
        remarks: a.remarks || a.note || '',
        status: normStatus(a.status)
      });
    });
    (allGenSessions || []).forEach((gs) => {
      const entries = gs.entries;
      let st = null;
      let entryObj = null;
      if (Array.isArray(entries)) {
        const hit = entries.find(matchStu);
        if (hit) { st = hit.status; entryObj = hit; }
      } else if (entries && typeof entries === 'object') {
        if (s.id && entries[s.id] != null) { entryObj = typeof entries[s.id] === 'object' ? entries[s.id] : null; st = entryObj ? entryObj.status : entries[s.id]; }
        else if (sAdm && entries[sAdm] != null) { entryObj = typeof entries[sAdm] === 'object' ? entries[sAdm] : null; st = entryObj ? entryObj.status : entries[sAdm]; }
      }
      if (st) {
        const gsTs = gs.recordedAt || '';
        const gsTimeRaw = gs.time ? formatTime12h(gs.time) : (gsTs ? formatTime12h(gsTs) : '');
        const dStr = gs.date || String(gsTs).slice(0, 10) || '';
        const sortTs = gsTs && !isNaN(new Date(gsTs).getTime()) ? new Date(gsTs).getTime() : (dStr ? new Date(`${dStr}T${gs.time && /^\d{1,2}:\d{2}/.test(gs.time) ? gs.time.slice(0, 5) : '00:00'}`).getTime() || 0 : 0);
        attLogs.push({
          date: dStr,
          time: gsTimeRaw && gsTimeRaw !== '—' ? gsTimeRaw : '',
          sortTs,
          label: gs.sessionName || 'General Attendance',
          method: entryObj?.method || 'General Roll Call',
          location: gs.location || '',
          takenBy: gs.takenBy || '',
          remarks: entryObj?.note || entryObj?.remarks || gs.notes || '',
          status: normStatus(st)
        });
      }
    });
    attLogs.sort((a, b) => (b.sortTs || 0) - (a.sortTs || 0) || String(b.date || '').localeCompare(String(a.date || '')));
    const attCnt = { PRESENT: 0, LATE: 0, ABSENT: 0, LEAVE: 0, SICK: 0 };
    attLogs.forEach((l) => { if (attCnt[l.status] !== undefined) attCnt[l.status]++; });
    const attTotal = attLogs.length;
    const attPresentEquiv = attCnt.PRESENT + attCnt.LATE;
    const attPct = attTotal > 0 ? Math.round((attPresentEquiv / attTotal) * 1000) / 10 : null;
    const attColor = attPct === null ? '#64748b' : (attPct >= 85 ? '#10b981' : (attPct >= 75 ? '#f59e0b' : '#ef4444'));

    // 2. Exam Marks & Quran / Hifz Evaluations
    const stuMarks = (allMarks || []).filter(matchStu).sort((a, b) => String(b.examDate || '').localeCompare(String(a.examDate || '')));
    const stuQuran = (allQuranEvals || []).filter(matchStu);
    const stuAssess = (allAssess || []).filter(matchStu);
    let totalScored = 0;
    let totalMax = 0;
    stuMarks.forEach((m) => {
      const mx = Number(m.maxMarks ?? 100);
      if (mx > 0) {
        totalMax += mx;
        totalScored += m.isAbsent ? 0 : Number(m.marksObtained ?? 0);
      }
    });
    stuQuran.forEach((q) => {
      const mx = Number(q.totalMax ?? 0);
      if (mx > 0 && q.totalMarks != null) {
        totalMax += mx;
        totalScored += Number(q.totalMarks || 0);
      }
    });
    const marksPct = totalMax > 0 ? Math.round((totalScored / totalMax) * 1000) / 10 : null;

    // 3. Fees & Exam Fees
    const stuInvoices = (allInvoices || []).filter((i) => matchStu(i) || (s.fullName && String(i.studentName || '').trim().toUpperCase() === String(s.fullName).trim().toUpperCase()));
    const stuExamFees = (allExamFees || []).filter(matchStu);
    const feeBilled = stuInvoices.reduce((sum, i) => sum + Number(i.amount || 0), 0);
    const feePaid = stuInvoices.reduce((sum, i) => sum + Number(i.paid || 0), 0);
    const feeBalance = Math.max(0, feeBilled - feePaid);
    const examFeePaid = stuExamFees.reduce((sum, f) => sum + Number(f.amount || 0), 0);

    // 4. Pocket Money Balance
    const stuPocket = (allPocketTxs || []).filter(matchStu).sort((a, b) => String(b.txDate || b.createdAt || '').localeCompare(String(a.txDate || a.createdAt || '')));
    let pocketBal = Number(s.pocketBalance ?? 0);
    if (stuPocket.length) {
      pocketBal = stuPocket.reduce((acc, t) => {
        const type = String(t.txType || '').toLowerCase();
        const amt = Number(t.amount || 0);
        if (/deposit|credit|in|add/.test(type)) return acc + amt;
        if (/withdraw|debit|out|payout|spend|deduct/.test(type)) return acc - amt;
        return acc;
      }, 0);
    }

    // 5. Leaves & Sickbay
    const stuLeaves = (allLeaves || []).filter(matchStu).sort((a, b) => String(b.fromDate || b.createdAt || '').localeCompare(String(a.fromDate || a.createdAt || '')));
    const stuSick = (allSickLogs || []).filter(matchStu).sort((a, b) => String(b.markedAt || b.createdAt || '').localeCompare(String(a.markedAt || a.createdAt || '')));
    const activeLeave = stuLeaves.find((l) => l.status === 'APPROVED_ON_LEAVE' && !l.actualReturn);
    const dormObj = s.dormitoryId ? (allDorms || []).find((d) => d.id === s.dormitoryId) : null;
    const hostelLabel = dormObj ? dormObj.roomName : (s.hostelRoom || 'Not Assigned');
    const bedLabel = s.dormSeatNo || s.hostelBed || '—';

    // Biometrics
    const hasFace = (() => { const t = String(s.faceToken || s.face_token || ''); return t.startsWith('FD2:') || t.startsWith('FD1:'); })();
    const hasNfc = Boolean(s.nfcEnabled || s.nfc_enabled || s.nfcUid || s.nfc_uid || s.nfcTagId || s.nfc_tag_id || s.rfidCardId);
    const hasFp = Boolean(s.fingerprintEnrolled || s.fingerprint_enrolled || s.fingerprintToken || s.fingerprint_token);
    const isOrphan = Boolean(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN');
    const waNum = String(s.whatsappPhone || s.whatsapp_phone || s.guardianPhone || '').replace(/\D/g, '');

    const stPillColor = (st) => {
      if (st === 'PRESENT') return 'background:rgba(16,185,129,0.14); color:#10b981;';
      if (st === 'LATE') return 'background:rgba(245,158,11,0.15); color:#d97706;';
      if (st === 'ABSENT') return 'background:rgba(239,68,68,0.14); color:#ef4444;';
      if (st === 'LEAVE') return 'background:rgba(59,130,246,0.15); color:#2563eb;';
      if (st === 'SICK') return 'background:rgba(168,85,247,0.15); color:#7c3aed;';
      return 'background:rgba(148,163,184,0.16); color:#64748b;';
    };

    const bodyHtml = `
      <div class="sp-dossier">
        <!-- Top Profile Header -->
        <div class="sp-header">
          <div style="display:flex; flex-direction:column; align-items:center; gap:6px; flex-shrink:0;">
            <div id="prof-photo-wrap" class="sp-avatar ${s.photo ? 'tms-student-avatar' : ''}">
              ${s.photo ? `<img src="${esc(s.photo)}" alt="${esc(s.fullName || 'Student')}" data-att-photo-popup="1" data-photo-name="${esc(s.fullName || 'Student')}" data-photo-reg="${esc(s.admissionNo || '')}" data-photo-level="${esc(s.level || s.grade || '')}" style="width:100%;height:100%;object-fit:cover;cursor:zoom-in;" onerror="this.parentElement.innerHTML = '<i data-lucide=\\'user\\' style=\\'width:26px;height:26px;color:#64748b;\\'></i>';">` : '<i data-lucide="user" style="width:28px;height:28px;color:#64748b;"></i>'}
            </div>
            ${s.photo
              ? `<button type="button" id="btn-prof-del-photo" style="border:none; background:none; color:#ef4444; font-size:0.7rem; font-weight:700; cursor:pointer; padding:2px 6px; display:inline-flex; align-items:center; gap:3px; border-radius:6px;" title="Delete student photo"><i data-lucide="trash-2" style="width:11px;height:11px;"></i> Remove</button>`
              : `<button type="button" id="btn-prof-add-photo" style="border:none; background:none; color:#1A659F; font-size:0.7rem; font-weight:700; cursor:pointer; padding:2px 6px; display:inline-flex; align-items:center; gap:3px; border-radius:6px;" title="Upload official photo"><i data-lucide="camera" style="width:11px;height:11px;"></i> + Add Photo</button><input type="file" id="prof-quick-photo-file" accept="image/*" style="display:none;">`}
          </div>
          <div style="flex:1; min-width:0;">
            <div style="display:flex; align-items:center; gap:7px; margin-bottom:5px; flex-wrap:wrap;">
              <h3 class="sp-name">${esc(s.fullName || 'Student')}</h3>
              <span class="tms-status-pill">${esc((s.status || 'Active').toLowerCase())}</span>
              <span class="tms-id-badge" style="font-size:0.74rem; padding:3px 10px;">${esc(s.admissionNo || 'PENDING')}</span>
              ${isOrphan ? '<span class="badge badge-danger" style="font-size:0.66rem;">ORPHAN</span>' : ''}
            </div>
            <div class="sp-sub">
              <strong>${esc(s.level || 'No Level')}</strong> &bull; ${esc(s.grade || s.class || 'No Class')} &bull; DOB: <strong>${esc(s.dob ? formatDateDDMMYYYY(s.dob) : '—')}</strong> &bull; Blood: <strong style="color:#ef4444;">${esc(s.bloodGroup || s.blood_group || '—')}</strong>
            </div>
            <div class="sp-sub" style="margin-top:3px;">
              Dorm: <strong>${esc(hostelLabel)}</strong> (${esc(bedLabel)}) &bull;
              <span class="sp-bio-chip ${hasFace ? 'ok' : ''}">Face ${hasFace ? '✓' : '—'}</span>
              <span class="sp-bio-chip ${hasNfc ? 'ok' : ''}">NFC ${hasNfc ? '✓' : '—'}</span>
              <span class="sp-bio-chip ${hasFp ? 'ok' : ''}">FP ${hasFp ? '✓' : '—'}</span>
            </div>
            <!-- Quick One-Tap Actions -->
            <div class="sp-quick-row">
              ${s.guardianPhone ? `<a href="tel:${esc(s.guardianPhone)}" class="sp-qbtn q-call"><i data-lucide="phone"></i> Call</a>` : ''}
              ${waNum ? `<a href="https://wa.me/91${esc(waNum.slice(-10))}" target="_blank" class="sp-qbtn q-wa"><i data-lucide="message-circle"></i> WhatsApp</a>` : ''}
              ${s.admissionNo ? `<button type="button" id="btn-prof-copy-reg" class="sp-qbtn"><i data-lucide="copy"></i> Copy Reg No.</button>` : ''}
              <button type="button" id="btn-prof-open-id" class="sp-qbtn"><i data-lucide="id-card"></i> ID Card</button>
            </div>
            ${activeLeave ? `<div class="sp-alert warn">Currently ON LEAVE (${esc(activeLeave.gatePassNo || 'Gate Pass')}) &bull; ${esc(formatDateDDMMYYYY(activeLeave.fromDate))} – ${esc(formatDateDDMMYYYY(activeLeave.toDate))}</div>` : ''}
            ${s.isSick ? `<div class="sp-alert danger">Currently in SICKBAY ${s.sickReason ? `— ${esc(s.sickReason)}` : ''}</div>` : ''}
          </div>
        </div>

        <!-- Live 360° Performance KPI Strip -->
        <div class="sp-kpi-grid">
          <div class="sp-kpi">
            <div class="sp-kpi-lbl">Attendance Rate</div>
            <div class="sp-kpi-val" style="color:${attColor};">${attPct !== null ? `${attPct}%` : '—'}</div>
            <div class="sp-mini-track"><div style="width:${Math.min(100, attPct || 0)}%; background:${attColor};"></div></div>
            <div class="sp-kpi-sub">${attTotal ? `${attPresentEquiv} of ${attTotal} sessions` : 'No logs yet'}</div>
          </div>
          <div class="sp-kpi">
            <div class="sp-kpi-lbl">Exam Marks Avg</div>
            <div class="sp-kpi-val" style="color:${marksPct === null ? 'var(--text-muted)' : (marksPct >= 60 ? '#1A659F' : (marksPct >= 33 ? '#f59e0b' : '#ef4444'))};">${marksPct !== null ? `${marksPct}%` : '—'}</div>
            <div class="sp-mini-track"><div style="width:${Math.min(100, marksPct || 0)}%; background:${marksPct >= 60 ? '#1A659F' : (marksPct >= 33 ? '#f59e0b' : '#ef4444')};"></div></div>
            <div class="sp-kpi-sub">${totalMax > 0 ? `${totalScored} / ${totalMax} marks` : 'No marks entered'}</div>
          </div>
          <div class="sp-kpi">
            <div class="sp-kpi-lbl">Fees Paid / Due</div>
            <div class="sp-kpi-val" style="color:${feeBalance > 0 ? '#ef4444' : '#10b981'};">₹${feePaid.toLocaleString('en-IN')}</div>
            <div class="sp-kpi-sub">Due: ₹${feeBalance.toLocaleString('en-IN')} &bull; Exam: ₹${examFeePaid.toLocaleString('en-IN')}</div>
          </div>
          <div class="sp-kpi">
            <div class="sp-kpi-lbl">Pocket Money</div>
            <div class="sp-kpi-val" style="color:${pocketBal < 0 ? '#ef4444' : '#10b981'};">₹${pocketBal.toLocaleString('en-IN')}</div>
            <div class="sp-kpi-sub">${stuPocket.length} transaction(s)</div>
          </div>
        </div>

        <!-- Section Switcher Dropdown (TGCIS / INDUCCION style — zero cut-off on mobile) -->
        <div class="sp-tab-select-wrap">
          <select id="sp-tab-select" class="form-select" aria-label="Select profile section">
            <option value="overview" selected>Overview — Profile, Family &amp; Details</option>
            <option value="attendance">Attendance (${attTotal} session${attTotal === 1 ? '' : 's'})</option>
            <option value="marks">Marks &amp; Quran (${stuMarks.length + stuQuran.length})</option>
            <option value="finance">Finance &amp; Care (${stuInvoices.length + stuExamFees.length + stuLeaves.length + stuSick.length})</option>
            <option value="docs">Documents (${Object.values(profileDocs || {}).filter(Boolean).length})</option>
          </select>
        </div>

        <!-- TAB 1: OVERVIEW -->
        <div class="sp-pane" data-sp-pane="overview">
          <div class="sp-info-grid">
            <div class="sp-card">
              <div class="sp-card-title">Family &amp; Guardian</div>
              <div class="sp-kv"><span>Father</span><strong>${esc(s.fatherName || s.father_name || '—')}</strong></div>
              <div class="sp-kv"><span>Mother</span><strong>${esc(s.motherName || s.mother_name || '—')}</strong></div>
              <div class="sp-kv"><span>Guardian</span><strong>${esc(s.guardianName || s.parentName || '—')}${s.guardianRelation || s.guardian_relation ? ` <span class="badge badge-info" style="font-size:0.62rem;">${esc(s.guardianRelation || s.guardian_relation)}</span>` : ''}</strong></div>
              <div class="sp-kv"><span>Primary Phone</span><strong class="font-mono">${esc(s.guardianPhone || '—')}</strong></div>
              <div class="sp-kv"><span>Alt Phone</span><strong class="font-mono">${esc(s.altPhone || s.alt_phone || '—')}</strong></div>
              <div class="sp-kv"><span>WhatsApp</span><strong class="font-mono">${waNum ? `<a href="https://wa.me/91${esc(waNum.slice(-10))}" target="_blank" style="color:#10b981; text-decoration:none;">${esc(s.whatsappPhone || s.whatsapp_phone || s.guardianPhone)} ↗</a>` : '—'}</strong></div>
              <div class="sp-kv"><span>Email</span><strong>${esc(s.email || '—')}</strong></div>
            </div>

            <div class="sp-card">
              <div class="sp-card-title">Identity, Address &amp; Health</div>
              <div class="sp-kv"><span>Aadhaar No.</span><strong class="font-mono">${esc(s.aadhaar || '—')}</strong></div>
              <div class="sp-kv"><span>Address</span><strong>${esc(s.address || '—')}</strong></div>
              <div class="sp-kv"><span>District / State</span><strong>${esc(s.district || '—')} / ${esc(s.state || '—')}</strong></div>
              <div class="sp-kv"><span>PIN Code</span><strong class="font-mono">${esc(s.pinCode || s.pin_code || s.pin || '—')}</strong></div>
              <div class="sp-kv"><span>Allergies</span><strong>${esc(s.allergies || 'None')}</strong></div>
              <div class="sp-kv"><span>Medical Notes</span><strong>${esc(s.medicalConditions || s.medical_conditions || 'None')}</strong></div>
            </div>

            <div class="sp-card">
              <div class="sp-card-title">Previous Education &amp; Campus</div>
              <div class="sp-kv"><span>Previous School</span><strong>${esc(s.previousSchool || s.previous_school || '—')}</strong></div>
              <div class="sp-kv"><span>Previous Madrassa</span><strong>${esc(s.previousMadrassa || s.previous_madrassa || '—')}</strong></div>
              <div class="sp-kv"><span>Dormitory / Bed</span><strong>${esc(hostelLabel)} &bull; ${esc(bedLabel)}</strong></div>
              <div class="sp-kv"><span>Leave Records</span><strong>${stuLeaves.length} total</strong></div>
              <div class="sp-kv"><span>Sickbay Visits</span><strong>${stuSick.length} total</strong></div>
            </div>

            <div class="sp-card">
              <div class="sp-card-title">Bank Account Details</div>
              <div class="sp-kv"><span>Account No.</span><strong class="font-mono">${esc(s.bankAccountNo || s.bank_account_no || '—')}</strong></div>
              <div class="sp-kv"><span>IFSC Code</span><strong class="font-mono">${esc(s.bankIfsc || s.bank_ifsc || '—')}</strong></div>
              <div class="sp-kv"><span>Bank Name</span><strong>${esc(s.bankName || s.bank_name || '—')}</strong></div>
              <div class="sp-kv"><span>Branch</span><strong>${esc(s.bankBranch || s.bank_branch || '—')}</strong></div>
            </div>
          </div>
        </div>

        <!-- TAB 2: ATTENDANCE -->
        <div class="sp-pane" data-sp-pane="attendance" style="display:none;">
          <div class="sp-card">
            <div class="sp-card-title">Attendance Breakdown ${attPct !== null ? `<span class="badge ${attPct >= 85 ? 'badge-success' : (attPct >= 75 ? 'badge-warning' : 'badge-danger')}" style="margin-left:6px;">${attPct}%</span>` : ''}</div>
            ${attTotal > 0 ? `
              <div class="sp-att-stack" title="Present / Late / Absent / Leave / Sick distribution">
                <div style="width:${(attCnt.PRESENT / attTotal) * 100}%; background:#10b981;"></div>
                <div style="width:${(attCnt.LATE / attTotal) * 100}%; background:#f59e0b;"></div>
                <div style="width:${(attCnt.ABSENT / attTotal) * 100}%; background:#ef4444;"></div>
                <div style="width:${(attCnt.LEAVE / attTotal) * 100}%; background:#3b82f6;"></div>
                <div style="width:${(attCnt.SICK / attTotal) * 100}%; background:#8b5cf6;"></div>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:7px; margin-bottom:12px; font-size:0.76rem; font-weight:700;">
                <span class="sp-pill" style="${stPillColor('PRESENT')}">Present: ${attCnt.PRESENT}</span>
                <span class="sp-pill" style="${stPillColor('ABSENT')}">Absent: ${attCnt.ABSENT}</span>
                <span class="sp-pill" style="${stPillColor('LATE')}">Late: ${attCnt.LATE}</span>
                <span class="sp-pill" style="${stPillColor('LEAVE')}">Leave: ${attCnt.LEAVE}</span>
                <span class="sp-pill" style="${stPillColor('SICK')}">Sick: ${attCnt.SICK}</span>
              </div>
              <div class="table-responsive" style="border:1px solid var(--border-color); border-radius:9px; overflow:hidden; max-height:280px; overflow-y:auto;">
                <table class="tms-table tms-table-compact" style="width:100%; margin:0; font-size:0.78rem;">
                  <thead><tr><th>DATE &amp; TIME</th><th>SESSION / LOCATION</th><th>METHOD</th><th style="text-align:center;">STATUS</th></tr></thead>
                  <tbody>
                    ${attLogs.slice(0, 60).map((l) => `
                      <tr>
                        <td style="white-space:nowrap;"><strong>${esc(l.date ? formatDateDDMMYYYY(l.date) : '—')}</strong>${l.time ? `<div style="font-size:0.69rem; color:var(--text-muted);">${esc(l.time)}</div>` : ''}</td>
                        <td>${esc(l.label)}${l.location ? `<div style="font-size:0.69rem; color:var(--text-muted);">${esc(l.location)}</div>` : ''}</td>
                        <td style="font-size:0.72rem; color:var(--text-muted);">${esc(l.method || '—')}</td>
                        <td style="text-align:center;"><span class="sp-pill" style="${stPillColor(l.status)}">${esc(l.status)}</span></td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
            ` : '<div class="sp-empty">No attendance records found for this student yet.</div>'}
          </div>
        </div>

        <!-- TAB 3: MARKS & QURAN -->
        <div class="sp-pane" data-sp-pane="marks" style="display:none;">
          <div class="sp-card">
            <div class="sp-card-title">Examination Marks &amp; Quran Evaluation ${marksPct !== null ? `<span class="badge badge-info" style="margin-left:6px;">Avg ${marksPct}%</span>` : ''}</div>
            ${(stuMarks.length || stuQuran.length || stuAssess.length) ? `
              <div class="table-responsive" style="border:1px solid var(--border-color); border-radius:9px; overflow:hidden;">
                <table class="tms-table tms-table-compact" style="width:100%; margin:0; font-size:0.8rem;">
                  <thead>
                    <tr>
                      <th>SUBJECT / EXAM</th>
                      <th>DATE / TERM</th>
                      <th style="text-align:center;">MARKS</th>
                      <th style="text-align:center;">%</th>
                      <th style="text-align:center;">STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${stuMarks.map((m) => {
                      const mx = Number(m.maxMarks ?? 100);
                      const sc = Number(m.marksObtained ?? 0);
                      const pct = mx > 0 ? Math.round((sc / mx) * 100) : 0;
                      const resBadge = m.isAbsent
                        ? '<span class="badge badge-danger">ABSENT</span>'
                        : (m.result && /pass/i.test(m.result) || sc >= Number(m.passMarks ?? 33)
                          ? `<span class="badge badge-success">${esc(m.grade || 'Pass')}</span>`
                          : '<span class="badge badge-danger">Fail</span>');
                      return `
                        <tr>
                          <td><strong>${esc(m.subject || '—')}</strong></td>
                          <td style="font-size:0.74rem; color:var(--text-muted);">${esc(m.examDate ? formatDateDDMMYYYY(m.examDate) : '')} ${esc(m.term || '')}</td>
                          <td style="text-align:center; font-weight:800;">${m.isAbsent ? 'AB' : `${sc} / ${mx}`}</td>
                          <td style="text-align:center;">${m.isAbsent ? '—' : `${pct}%`}</td>
                          <td style="text-align:center;">${resBadge}</td>
                        </tr>`;
                    }).join('')}
                    ${stuQuran.map((q) => {
                      const mx = Number(q.totalMax ?? 100);
                      const sc = Number(q.totalMarks ?? 0);
                      const pct = mx > 0 ? Math.round((sc / mx) * 100) : 0;
                      return `
                        <tr>
                          <td><strong>QURAN &amp; HIFZ</strong> <span style="font-size:0.7rem; color:var(--text-muted);">(Rec: ${esc(q.recitationMarks ?? '—')} • Hifz: ${esc(q.hifzMarks ?? '—')})</span></td>
                          <td style="font-size:0.74rem; color:var(--text-muted);">${esc(q.term || 'Oral Exam')}</td>
                          <td style="text-align:center; font-weight:800;">${q.status === 'absent' ? 'AB' : `${sc} / ${mx}`}</td>
                          <td style="text-align:center;">${q.status === 'absent' ? '—' : `${pct}%`}</td>
                          <td style="text-align:center;"><span class="badge ${q.status === 'absent' ? 'badge-danger' : 'badge-info'}">${esc((q.status || 'checked').toUpperCase())}</span></td>
                        </tr>`;
                    }).join('')}
                    ${(!stuMarks.length && !stuQuran.length) ? stuAssess.map((a) => `
                      <tr>
                        <td><strong>Overall Assessment</strong></td>
                        <td style="font-size:0.74rem; color:var(--text-muted);">${esc(a.term || '')}</td>
                        <td style="text-align:center; font-weight:800;">${esc(a.totalScored ?? '—')} / ${esc(a.totalMax ?? '—')}</td>
                        <td style="text-align:center;">${esc(a.percentage ?? '—')}%</td>
                        <td style="text-align:center;"><span class="badge badge-info">${esc(a.grade || '—')}</span></td>
                      </tr>`).join('') : ''}
                  </tbody>
                </table>
              </div>
            ` : '<div class="sp-empty">No examination marks or Quran evaluations recorded yet.</div>'}
          </div>
        </div>

        <!-- TAB 4: FINANCE, LEAVES & SICKBAY -->
        <div class="sp-pane" data-sp-pane="finance" style="display:none;">
          <div class="sp-info-grid">
            <div class="sp-card">
              <div class="sp-card-title">Fee Invoices (${stuInvoices.length}) &amp; Exam Fees (${stuExamFees.length})</div>
              <div class="sp-kv"><span>Total Billed / Paid</span><strong>₹${feeBilled.toLocaleString('en-IN')} / ₹${feePaid.toLocaleString('en-IN')}</strong></div>
              <div class="sp-kv"><span>Balance Due</span><strong style="color:${feeBalance > 0 ? '#ef4444' : '#10b981'};">₹${feeBalance.toLocaleString('en-IN')}</strong></div>
              <div class="sp-kv"><span>Exam Fees Paid</span><strong style="color:#1A659F;">₹${examFeePaid.toLocaleString('en-IN')}</strong></div>
              ${stuExamFees.slice(0, 4).map((f) => `<div class="sp-kv"><span>${esc(f.term || 'Exam Fee')} (${esc(f.receiptNo || '')})</span><strong>₹${Number(f.amount || 0).toLocaleString('en-IN')}</strong></div>`).join('')}
            </div>

            <div class="sp-card">
              <div class="sp-card-title">Pocket Money Ledger (${stuPocket.length})</div>
              <div class="sp-kv"><span>Current Balance</span><strong style="color:${pocketBal < 0 ? '#ef4444' : '#10b981'};">₹${pocketBal.toLocaleString('en-IN')}</strong></div>
              ${stuPocket.slice(0, 5).map((t) => `<div class="sp-kv"><span>${esc(t.txDate ? formatDateDDMMYYYY(t.txDate) : '')} &bull; ${esc(t.category || t.txType || '')}</span><strong style="color:${String(t.txType).toLowerCase() === 'debit' ? '#ef4444' : '#10b981'};">${String(t.txType).toLowerCase() === 'debit' ? '−' : '+'}₹${Number(t.amount || 0).toLocaleString('en-IN')}</strong></div>`).join('') || '<div class="sp-empty" style="margin-top:6px;">No pocket money transactions.</div>'}
            </div>

            <div class="sp-card">
              <div class="sp-card-title">Leave / Gate Pass History (${stuLeaves.length})</div>
              ${stuLeaves.length ? stuLeaves.slice(0, 6).map((l) => `
                <div class="sp-kv">
                  <span>${esc(formatDateDDMMYYYY(l.fromDate))} – ${esc(formatDateDDMMYYYY(l.toDate))} (${esc(l.leaveType || 'Leave')})</span>
                  <span class="badge ${l.actualReturn ? 'badge-success' : 'badge-warning'}" style="font-size:0.64rem;">${l.actualReturn ? 'Returned' : esc(l.status || 'Active')}</span>
                </div>`).join('') : '<div class="sp-empty">No leaves recorded.</div>'}
            </div>

            <div class="sp-card">
              <div class="sp-card-title">Sickbay History (${stuSick.length})</div>
              ${stuSick.length ? stuSick.slice(0, 6).map((sk) => `
                <div class="sp-kv">
                  <span>${esc(sk.reason || 'Health Visit')}${sk.markedAt ? ` (${esc(formatDateDDMMYYYY(sk.markedAt))})` : ''}</span>
                  <span style="font-size:0.72rem; color:var(--text-muted);">${esc(sk.status || '')}</span>
                </div>`).join('') : '<div class="sp-empty">No sickbay records.</div>'}
            </div>
          </div>
        </div>

        <!-- TAB 5: DOCUMENTS -->
        <div class="sp-pane" data-sp-pane="docs" style="display:none;">
          ${StudentModule.buildStudentDocsHtml('prof', profileDocs)}
        </div>
      </div>
    `;

    const footerHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; width:100%; flex-wrap:wrap; gap:10px;">
        <button class="btn btn-primary" id="btn-modal-download-student-report" style="border-radius:12px; padding:10px 20px; font-weight:700; background:#1A659F; border-color:#1A659F;">
          <i data-lucide="file-down"></i> Download Report
        </button>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-secondary" id="btn-modal-enroll-biometrics" style="border-radius:12px; padding:10px 16px; font-weight:700;">
            <i data-lucide="radio"></i> Biometrics
          </button>
          <button class="btn btn-secondary" id="btn-modal-edit-student" style="border-radius:12px; padding:10px 18px; font-weight:700;">
            <i data-lucide="edit-3"></i> Edit
          </button>
          <button class="btn btn-secondary" id="btn-modal-print-undertaking" style="border-radius:12px; padding:10px 14px; font-weight:700; color:#1A659F; border-color:#bfdbfe;">
            <i data-lucide="file-text"></i> Form
          </button>
          <button class="btn btn-secondary" id="btn-modal-print-parent-copy" style="border-radius:12px; padding:10px 14px; font-weight:700; color:#065f46; border-color:#a7f3d0;">
            <i data-lucide="file-check-2"></i> Parent Copy
          </button>
          <button class="btn btn-secondary" id="btn-modal-del-student" style="border-radius:12px; padding:10px 16px; font-weight:700; color:#EF4444; border-color:#FCA5A5;">
            <i data-lucide="trash-2"></i> Delete
          </button>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Student Profile — ${esc(s.fullName || 'Student')}`,
      bodyHtml,
      footerHtml,
      maxWidth: '880px'
    });

    StudentModule.bindStudentDocsLogic('prof', profileDocs, {
      getFolder: () => (s.admissionNo || s.id || 'STU'),
      onChange: async (nextDocs) => {
        s.documents = { ...nextDocs };
        if (s.id && !String(s.id).startsWith('std-')) {
          try {
            await dbService.update('students', s.id, { documents: nextDocs });
            await auditService.log('STUDENT_DOCUMENTS_UPDATED', 'STUDENTS', { studentId: s.id, admissionNo: s.admissionNo }, s.id);
          } catch (err) {
            UIComponents.showToast('Document saved locally; cloud sync failed: ' + (err.message || err), 'warning');
          }
        }
      }
    });

    document.querySelector('#prof-photo-wrap img')?.addEventListener('click', (ev) => {
      if (typeof window !== 'undefined' && window._tgcisAttPhotoLbBound) return;
      ev.stopPropagation();
      const src = s.photo;
      if (!src) return;
      document.getElementById('tgcis-stu-photo-lb')?.remove();
      const ov = document.createElement('div');
      ov.id = 'tgcis-stu-photo-lb';
      ov.style.cssText = 'position:fixed;inset:0;z-index:9999999;background:rgba(11,34,57,0.78);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:18px;';
      ov.innerHTML = `<div style="position:relative;width:min(360px,100%);background:#0f172a;border-radius:20px;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,0.55);"><button type="button" style="position:absolute;top:10px;right:10px;width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,0.28);background:rgba(15,23,42,0.72);color:#fff;font-size:20px;cursor:pointer;">&times;</button><img src="${esc(src)}" alt="${esc(s.fullName || 'Student')}" style="width:100%;max-height:68vh;object-fit:contain;display:block;background:#020617;"><div style="padding:12px 16px;text-align:center;color:#f8fafc;"><div style="font-weight:800;">${esc(s.fullName || 'Student')}</div><div style="font-size:0.78rem;color:#7dd3fc;">${esc([s.admissionNo, s.level || s.grade].filter(Boolean).join(' • '))}</div></div></div>`;
      ov.addEventListener('click', (e) => { if (e.target === ov || e.target.tagName === 'BUTTON') ov.remove(); });
      document.body.appendChild(ov);
    });

    // Dropdown section switcher + quick header actions inside Student Profile popup
    UIComponents.enhanceAllSelects();
    document.getElementById('sp-tab-select')?.addEventListener('change', (e) => {
      const key = e.target.value;
      document.querySelectorAll('[data-sp-pane]').forEach((p) => { p.style.display = p.dataset.spPane === key ? 'block' : 'none'; });
      UIComponents.refreshIcons();
    });
    document.getElementById('btn-prof-copy-reg')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(String(s.admissionNo || '')); } catch (_) {}
      UIComponents.showToast(`Copied Reg No: ${s.admissionNo}`, 'success');
    });
    document.getElementById('btn-prof-open-id')?.addEventListener('click', () => {
      UIComponents.closeModal();
      import('./id-cards-module.js').then(({ IdCardsModule }) => {
        IdCardsModule.openExactCr80PrintWindow([s], { mode: 'single', isStudent: true });
      }).catch(() => {});
    });
    const profQuickFile = document.getElementById('prof-quick-photo-file');
    document.getElementById('btn-prof-add-photo')?.addEventListener('click', () => profQuickFile?.click());
    profQuickFile?.addEventListener('change', async () => {
      const file = profQuickFile.files && profQuickFile.files[0];
      if (!file) return;
      try {
        UIComponents.showToast('Uploading student photograph...', 'info');
        const dataUrl = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = (e) => resolve(e.target.result);
          r.onerror = () => reject(new Error('Could not read file'));
          r.readAsDataURL(file);
        });
        let finalPhoto = await compressImageDataUrl(dataUrl, { maxWidth: 360, maxHeight: 480, quality: 0.78 }).catch(() => dataUrl);
        if (mediaService.isProxyEnabled()) {
          const folder = String(s.admissionNo || s.id || 'STU').trim();
          const up = await mediaService.uploadPhoto({ dataUrl: finalPhoto, folder, fileName: `${folder.replace(/[^a-z0-9_-]/gi, '_')}_photo.jpg`, alreadyCompressed: true, timeoutMs: 4000 }).catch(() => null);
          if (up?.url) finalPhoto = up.url;
        }
        if (s.id && !String(s.id).startsWith('std-')) {
          await dbService.update('students', s.id, { photo: finalPhoto });
        }
        s.photo = finalPhoto;
        UIComponents.showToast('Student photograph uploaded!', 'success');
        StudentModule.openStudentProfileModal(s, container);
        StudentModule.render(container);
      } catch (err) {
        UIComponents.showToast(`Photo upload failed: ${err?.message || 'Error'}`, 'danger');
      }
    });

    document.getElementById('btn-modal-download-student-report')?.addEventListener('click', () => {
      StudentModule.openStudentReportBuilderModal({
        student: s,
        profileDocs,
        attLogs,
        attCnt,
        attTotal,
        attPct,
        stuMarks,
        stuQuran,
        stuAssess,
        totalScored,
        totalMax,
        marksPct,
        stuInvoices,
        stuExamFees,
        feeBilled,
        feePaid,
        feeBalance,
        examFeePaid,
        stuPocket,
        pocketBal,
        stuLeaves,
        stuSick,
        hostelLabel,
        bedLabel,
        hasFace,
        hasNfc,
        hasFp,
        isOrphan
      });
    });

    document.getElementById('btn-prof-del-photo')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: 'Delete Student Photograph?',
        message: `Permanently remove the photograph from ${s.fullName || 'this student'}?`,
        confirmText: 'Delete Photo',
        icon: 'trash-2'
      });
      if (!ok) return;
      try {
        if (s.id && !String(s.id).startsWith('std-')) {
          await dbService.update('students', s.id, { photo: null });
        }
        s.photo = null;
        if ('avatar' in s) s.avatar = null;
        try { await auditService.log('STUDENT_PHOTO_DELETED', 'STUDENTS', { studentId: s.id, admissionNo: s.admissionNo, name: s.fullName }, s.id); } catch (_) {}
        const wrap = document.getElementById('prof-photo-wrap');
        if (wrap) {
          wrap.innerHTML = '<i data-lucide="user" style="width:24px;height:24px;color:#64748b;"></i>';
        }
        document.getElementById('btn-prof-del-photo')?.remove();
        UIComponents.refreshIcons();
        UIComponents.showToast('Student photo deleted.', 'success');
        StudentModule.render(container);
      } catch (err) {
        UIComponents.showToast(`Failed to delete photo: ${err?.message || err}`, 'danger');
      }
    });

    document.getElementById('btn-modal-enroll-biometrics')?.addEventListener('click', () => {
      UIComponents.closeModal();
      BiometricCredentialModal.open({
        person: s,
        type: 'student',
        onSave: (updated) => {
          Object.assign(s, updated);
          StudentModule.render(container);
        }
      });
    });

    document.getElementById('btn-modal-edit-student')?.addEventListener('click', () => {
      UIComponents.closeModal();
      StudentModule.openStudentEditModal(s, container);
    });

    const buildPrintRecord = () => {
      const primaryPhone = s.guardianPhone || s.guardian_phone || s.phone || '';
      const waSame = s.whatsappSame !== false && s.whatsapp_same !== false;
      const pinCode = s.pinCode || s.pin_code || s.pin || '';
      const fatherName = s.fatherName || s.father_name || s.guardianName || s.parentName || '';
      const motherName = s.motherName || s.mother_name || '';
      return {
        fullName: s.fullName,
        admissionNo: s.admissionNo,
        registrationNo: s.admissionNo,
        gender: s.gender || 'MALE',
        dob: s.dob,
        classGrade: s.grade,
        parentName: s.guardianName || s.parentName,
        parentPhone: primaryPhone,
        address: s.address,
        photoDataUrl: s.photo || s.avatar || '',
        category: s.category || 'GENERAL',
        documents: profileDocs,
        enrollmentStatus: String(s.status || '').toLowerCase() === 'active' ? 'enrolled' : undefined,
        hostelRoom: s.hostelRoom || s.hostel_room || '',
        isOrphan: Boolean(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN'),
        campusType: String(s.schoolId || s.school_id || '').toLowerCase().includes('choumini') ? 'choumini' : 'main',
        extraData: {
          level: s.level,
          schoolClass: s.grade,
          dob: s.dob,
          bloodGroup: s.bloodGroup || s.blood_group || '',
          aadhaar: s.aadhaar || '',
          email: s.email || '',
          fatherName,
          motherName,
          parentName: s.guardianName || s.parentName || '',
          guardianRelation: s.guardianRelation || s.guardian_relation || '',
          parentPhone: primaryPhone,
          altPhone: s.altPhone || s.alt_phone || '',
          whatsappSame: waSame,
          whatsappPhone: s.whatsappPhone || s.whatsapp_phone || (waSame ? primaryPhone : ''),
          address: s.address || '',
          district: s.district || '',
          state: s.state || '',
          pinCode,
          previousSchool: s.previousSchool || s.previous_school || '',
          previousMadrassa: s.previousMadrassa || s.previous_madrassa || '',
          bankAccountNo: s.bankAccountNo || s.bank_account_no || '',
          bankIfsc: s.bankIfsc || s.bank_ifsc || '',
          bankName: s.bankName || s.bank_name || '',
          bankBranch: s.bankBranch || s.bank_branch || '',
          residentialStatus: s.residentialStatus || 'Hosteller (Boys)',
          category: s.category || 'GENERAL',
          isOrphan: Boolean(s.isOrphan || s.is_orphan)
        }
      };
    };

    document.getElementById('btn-modal-print-undertaking')?.addEventListener('click', async () => {
      const { AdmissionsEntryModule } = await import('./admissions-entry-module.js');
      AdmissionsEntryModule.printAdmissionAndAffidavit(buildPrintRecord());
    });

    document.getElementById('btn-modal-print-parent-copy')?.addEventListener('click', async () => {
      const { AdmissionsEntryModule } = await import('./admissions-entry-module.js');
      AdmissionsEntryModule.printParentCopy(buildPrintRecord());
    });

    document.getElementById('btn-modal-del-student')?.addEventListener('click', () => {
      UIComponents.closeModal();
      StudentModule.deleteStudents([s], container);
    });

    UIComponents.refreshIcons();
  }

  static renderIdCardMarkup(s, photoUrl, cardPrefix = 'id-card-qr') {
    const esc = (v) => UIComponents.escapeHtml(v);
    const isChoumini = String(s.schoolId || s.school_id || '').toLowerCase() === 'tgcis-choumini';
    const campusName = isChoumini ? 'TGCIS CHOUMINI' : TMS_CONFIG.institution.name;
    const campusSub = isChoumini ? 'Junior Campus • Thaiba Heritage, Kolkata' : 'Run by : Thaiba Heritage, Kolkata';
    const principalName = isChoumini ? 'Murshid Alimi' : 'Naseeb Nurani';
    const roleLabel = [s.level || null, s.grade ? `Class ${s.grade}` : null, s.section ? `Sec ${s.section}` : null].filter(Boolean).join(' • ') || 'Hosteller';
    const photoHtml = photoUrl
      ? `<img src="${esc(photoUrl)}" alt="Photo" style="width:100%; height:100%; object-fit:cover; display:block;">`
      : `<div style="width:100%; height:100%; background:#F1F5F9; display:flex; align-items:center; justify-content:center; color:#94A3B8;"><i data-lucide="user" style="width:32px;height:32px;"></i></div>`;

    const qrContainerId = `${cardPrefix}-${String(s.id || s.admissionNo).replace(/[^a-zA-Z0-9]/g, '-')}`;

    return `
      <div class="pvc-id-card-pair" style="display:inline-flex; flex-wrap:wrap; justify-content:center; gap:18px; margin:10px; font-family:'Anek Malayalam', system-ui, -apple-system, sans-serif; text-align:left;">
        <!-- FRONT SIDE (Crisp Light Theme) -->
        <div class="pvc-card-side" style="width:min(336px, 100%); max-width:336px; height:212px; border-radius:14px; background:#FFFFFF; color:#0F172A; position:relative; overflow:hidden; border:1.5px solid #CBD5E1; box-shadow:0 8px 24px rgba(15,23,42,0.12); display:flex; flex-direction:column; justify-content:space-between; box-sizing:border-box;">
          <div style="position:absolute; right:-42px; bottom:-42px; width:136px; height:136px; border-radius:50%; background:#EEF5FA; pointer-events:none;"></div>

          <!-- Header Band -->
          <div style="background:linear-gradient(135deg, #0F3D61 0%, #1A659F 100%); color:#FFFFFF; padding:8px 12px; display:flex; align-items:center; gap:8px; position:relative; z-index:2;">
            <div style="width:32px; height:32px; border-radius:8px; background:#FFFFFF; padding:2px; display:flex; align-items:center; justify-content:center; flex-shrink:0;">${TMS_LOGO.emblemSvg(26)}</div>
            <div style="flex:1; min-width:0; line-height:1.15;">
              <div style="font-size:9.5px; font-weight:800; letter-spacing:0.03em; text-transform:uppercase; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(campusName)}</div>
              <div style="font-size:6.8px; color:rgba(255,255,255,0.82);">${esc(campusSub)}</div>
            </div>
            <span style="font-size:6.5px; background:rgba(255,255,255,0.2); border:1px solid rgba(255,255,255,0.35); color:#FFFFFF; padding:2px 6px; border-radius:999px; font-weight:800; letter-spacing:0.05em;">STUDENT</span>
          </div>

          <!-- Body -->
          <div style="flex:1; display:flex; gap:12px; align-items:center; padding:10px 12px 6px; position:relative; z-index:2;">
            <div style="width:76px; height:94px; border:2px solid #1A659F; border-radius:10px; overflow:hidden; background:#F1F5F9; flex-shrink:0; box-shadow:0 4px 12px rgba(15,23,42,0.12);">
              ${photoHtml}
            </div>
            <div style="flex:1; min-width:0;">
              <div style="font-size:14px; font-weight:800; color:#0F172A; line-height:1.18; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${esc(s.fullName || 'Student Name')}
              </div>
              <div style="display:inline-block; margin:3px 0 6px; padding:2px 8px; border-radius:999px; background:#EEF5FA; color:#134E7A; font-size:7.6px; font-weight:800;">
                ${esc(roleLabel)}
              </div>
              <div style="font-size:7.6px; color:#334155; display:flex; flex-direction:column; gap:3px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px; padding:6px 8px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">Reg ID</span>
                  <span class="font-mono" style="color:#134E7A; font-weight:800; font-size:8.6px;">${esc(s.admissionNo || '—')}</span>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px dashed #E2E8F0; padding-top:2px;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">Blood / DOB</span>
                  <span><strong style="background:#FEE2E2; color:#B91C1C; padding:0 4px; border-radius:3px; font-size:7px;">${esc(s.bloodGroup || '—')}</strong> <span style="font-weight:600;">${esc(s.dob ? formatDateDDMMYYYY(s.dob) : '—')}</span></span>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px dashed #E2E8F0; padding-top:2px;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">Emergency</span>
                  <span class="font-mono" style="font-weight:700; color:#0F172A;">${esc(s.guardianPhone || '—')}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div style="display:flex; justify-content:space-between; align-items:center; padding:5px 12px; border-top:1px solid #E2E8F0; background:#F8FAFC; font-size:7px; color:#475569; font-weight:700; position:relative; z-index:2;">
            <span>Session ${esc(TMS_CONFIG.academic?.currentYear || String(new Date().getFullYear()))}</span>
            <span style="color:#134E7A; font-size:6.5px; letter-spacing:0.04em;">HOSTELLER PASS</span>
          </div>
          <div style="height:4px; background:linear-gradient(135deg, #0F3D61 0%, #1A659F 100%);"></div>
        </div>

        <!-- BACK SIDE (Deep Navy + LARGE Ultra-Scannable QR) -->
        <div class="pvc-card-side" style="width:min(336px, 100%); max-width:336px; height:212px; border-radius:14px; background:linear-gradient(150deg, #0B2239 0%, #133A5E 100%); color:#E2E8F0; position:relative; overflow:hidden; border:1.5px solid #1E293B; box-shadow:0 8px 24px rgba(15,23,42,0.22); display:flex; flex-direction:column; justify-content:space-between; padding:10px 12px; font-size:7px; line-height:1.3; box-sizing:border-box;">
          <div style="border-bottom:1px solid rgba(255,255,255,0.14); padding-bottom:4px; display:flex; justify-content:space-between; align-items:center;">
            <strong style="color:#7DD3FC; font-size:7.6px; letter-spacing:0.05em; text-transform:uppercase;">Campus Smart Pass</strong>
            <span style="font-size:6px; background:rgba(125,211,252,0.18); color:#7DD3FC; border:1px solid rgba(125,211,252,0.4); font-weight:800; padding:1px 6px; border-radius:999px;">VERIFIED</span>
          </div>

          <div style="display:flex; align-items:center; gap:10px; margin:4px 0; flex:1;">
            <div style="flex-shrink:0; display:flex; flex-direction:column; align-items:center; gap:3px;">
              <div id="${qrContainerId}" class="qr-target" data-value="TGCIS:${esc(s.admissionNo || s.id)}" style="width:94px; height:94px; background:#FFFFFF; padding:6px; border-radius:10px; display:flex; align-items:center; justify-content:center; box-shadow:0 6px 14px rgba(0,0,0,0.32);"></div>
              <span style="font-size:6px; letter-spacing:0.1em; color:#7DD3FC; font-weight:800;">SCAN TO VERIFY</span>
            </div>
            <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:5px;">
              <div style="background:rgba(255,255,255,0.06); padding:5px 7px; border-radius:6px; font-size:6.8px; color:#E2E8F0;">
                <div><strong>Guardian:</strong> ${esc(s.guardianName || '—')}</div>
                <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>Address:</strong> ${esc((s.address || '—').slice(0, 48))}</div>
              </div>
              <ul style="list-style:disc; margin:0 0 0 11px; padding:0; font-size:6.4px; color:#CBD5E1; line-height:1.35;">
                <li>This card is institutional property; wear inside campus.</li>
                <li>Valid for gate, attendance, library &amp; hostel pass.</li>
                <li>If found, return to ${esc(campusName)}, Tapan, WB.</li>
              </ul>
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:flex-end; border-top:1px solid rgba(255,255,255,0.14); padding-top:4px;">
            <div style="font-size:6.4px; color:#CBD5E1;">
              Helpline: <strong>+91 8653382851</strong>
            </div>
            <div style="text-align:center; border-top:1px dashed rgba(255,255,255,0.45); padding-top:2px; min-width:90px;">
              <span style="font-size:6.4px; color:#FFFFFF; font-weight:700;">${esc(principalName)} · Principal</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  static async openStudentIdCardModal(s) {
    let photoUrl = '';
    if (s.photo) {
      photoUrl = admissionService.getPublicUrl('admission-docs', s.photo) || s.photo;
    }

    const cardMarkup = StudentModule.renderIdCardMarkup(s, photoUrl, 'single-id-qr');

    UIComponents.openModal({
      title: `Printable Smart PVC ID Card — ${s.fullName}`,
      bodyHtml: `
        <div style="text-align:center; margin-bottom:14px; font-size:0.85rem; color:var(--text-muted);">
          Official CR-80 PVC dimensions (Front &amp; Back). Includes scannable verification QR Code.
        </div>
        <div id="single-id-print-area" style="text-align:center;">
          ${cardMarkup}
        </div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
        <button class="btn btn-primary" id="btn-print-single-card"><i data-lucide="printer"></i> Print PVC Card</button>
      `,
      maxWidth: '780px'
    });

    // Generate real QR code in target element
    setTimeout(() => {
      const qrTarget = document.querySelector('#single-id-print-area .qr-target');
      if (qrTarget && window.QRCode) {
        qrTarget.innerHTML = '';
        new window.QRCode(qrTarget, {
          text: qrTarget.dataset.value || `TGCIS:${s.admissionNo || s.id}`,
          width: 82,
          height: 82,
          colorDark: '#000000',
          colorLight: '#ffffff',
          correctLevel: window.QRCode.CorrectLevel.H
        });
      }
      UIComponents.refreshIcons();
    }, 50);

    const printBtn = document.getElementById('btn-print-single-card');
    if (printBtn) {
      printBtn.addEventListener('click', () => {
        const printContent = document.getElementById('single-id-print-area').innerHTML;
        const win = window.open('', '_blank');
        win.document.write(`
          <!DOCTYPE html>
          <html>
          <head>
            <title>${formatPdfFilename("Student_ID_Card", `${s.admissionNo || ""}_${s.fullName}`.replace(/\s+/g, "_"))}</title>
            <link href="https://fonts.googleapis.com/css2?family=Anek+Malayalam:wght@400;500;600;700;800&display=swap" rel="stylesheet">
            <style>
              body { margin: 20px; background: #fff; font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              @media print { body { margin: 0; } }
            </style>
          </head>
          <body>
            ${printContent}
            <script>window.onload = function() { window.print(); window.close(); }<\/script>
          </body>
          </html>
        `);
        win.document.close();
      });
    }

    UIComponents.refreshIcons();
  }

  static async openBulkIdCardModal() {
    const students = await dbService.select('students');
    const classes = TMS_CONFIG.academic.classes;

    const bodyHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:16px;">
        <div>
          <label style="font-size:0.85rem; font-weight:700; margin-right:8px;">Filter by Class:</label>
          <select class="form-select" id="bulk-id-grade-select" style="width:160px; display:inline-block;">
            <option value="all">All Classes (${students.length})</option>
            ${classes.map(c => {
              const count = students.filter(s => s.grade === c).length;
              return `<option value="${c}">${c} (${count})</option>`;
            }).join('')}
          </select>
        </div>
        <div style="font-size:0.82rem; color:var(--text-muted);">
          Generates batch PVC ID card print sheet for cutting and laminating.
        </div>
      </div>
      <div id="bulk-id-preview-container" style="max-height:60vh; overflow-y:auto; text-align:center; padding:10px; background:var(--bg-subtle); border-radius:10px; border:1px solid var(--border-color);">
        <p style="color:var(--text-muted); font-size:0.85rem;">Loading student cards…</p>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
      <button class="btn btn-primary" id="btn-print-bulk-sheet"><i data-lucide="printer"></i> Print Batch ID Sheet</button>
    `;

    UIComponents.openModal({
      title: 'Bulk PVC Student ID Card Generator',
      bodyHtml,
      footerHtml,
      maxWidth: '920px'
    });

    const container = document.getElementById('bulk-id-preview-container');
    const select = document.getElementById('bulk-id-grade-select');

    const renderBatch = (list) => {
      if (!list.length) {
        container.innerHTML = '<p style="color:var(--text-muted); padding:30px;">No students enrolled in this selection.</p>';
        return;
      }
      container.innerHTML = list.map((s, idx) => StudentModule.renderIdCardMarkup(s, null, `bulk-qr-${idx}`)).join('');

      // Generate QR codes
      setTimeout(() => {
        container.querySelectorAll('.qr-target').forEach((el) => {
          if (window.QRCode) {
            el.innerHTML = '';
            new window.QRCode(el, {
              text: el.dataset.value || 'TMS',
              width: 26,
              height: 26,
              colorDark: '#000000',
              colorLight: '#ffffff',
              correctLevel: window.QRCode.CorrectLevel.M
            });
          }
        });
        UIComponents.refreshIcons();
      }, 50);
    };

    renderBatch(students);

    if (select) {
      select.addEventListener('change', (e) => {
        const val = e.target.value;
        const filtered = val === 'all' ? students : students.filter(s => s.grade === val);
        renderBatch(filtered);
      });
    }

    const printBulkBtn = document.getElementById('btn-print-bulk-sheet');
    if (printBulkBtn) {
      printBulkBtn.addEventListener('click', () => {
        const printContent = container.innerHTML;
        const win = window.open('', '_blank');
        win.document.write(`
          <!DOCTYPE html>
          <html>
          <head>
            <title>${formatPdfFilename("Student_ID_Cards_Batch", (select ? select.value : "All"))}</title>
            <link href="https://fonts.googleapis.com/css2?family=Anek+Malayalam:wght@400;500;600;700;800&display=swap" rel="stylesheet">
            <style>
              body { margin: 10px; background: #fff; font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .pvc-id-card-pair { page-break-inside: avoid; margin-bottom: 20px; }
              @media print { body { margin: 0; } }
            </style>
          </head>
          <body>
            <div style="display:flex; flex-wrap:wrap; justify-content:center;">
              ${printContent}
            </div>
            <script>window.onload = function() { window.print(); window.close(); }<\/script>
          </body>
          </html>
        `);
        win.document.close();
      });
    }

    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Campus Medical, Allergy & Infirmary Roster (A4 Printable)          */
  /* ------------------------------------------------------------------ */
  static openInfirmaryRosterModal(students) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const dateStr = new Date().toLocaleDateString('en-GB');
    const emblem = TMS_LOGO.emblemSvg(50);

    const bodyHtml = `
      <div id="infirmary-roster-print" style="background:#fff; color:#0f172a; padding:20px; font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;">
        <!-- Header -->
        <div style="text-align:center; border-bottom:2px solid #dc2626; padding-bottom:12px; margin-bottom:16px;">
          <div style="display:flex; justify-content:center; margin-bottom:4px;">${emblem}</div>
          <h2 style="font-size:1.3rem; font-weight:800; color:#991b1b; text-transform:uppercase; margin:0;">${esc(TMS_CONFIG.institution.name)}</h2>
          <div style="font-size:0.75rem; color:#64748b; font-weight:600;">CAMPUS HEALTH SERVICES • OFFICIAL STUDENT INFIRMARY &amp; EMERGENCY ROSTER</div>
          <div style="display:inline-block; margin-top:6px; background:#fee2e2; border:1px solid #f87171; color:#991b1b; padding:2px 10px; border-radius:4px; font-size:0.75rem; font-weight:700;">
            Academic Session ${TMS_CONFIG.academic.currentYear} • Confidential Medical Document
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; font-size:0.8rem;">
          <div>Total Pupils Enrolled: <strong>${students.length}</strong></div>
          <div>Report Generated: <strong>${dateStr}</strong></div>
        </div>

        <div class="table-responsive">
          <table class="tms-table" style="font-size:0.76rem; border:1px solid #cbd5e1; width:100%;">
            <thead>
              <tr style="background:#fef2f2; color:#991b1b;">
                <th>Adm No</th>
                <th>Student Name</th>
                <th>Class</th>
                <th>Blood</th>
                <th>Allergies &amp; Alerts</th>
                <th>Chronic Conditions</th>
                <th>Emergency Physician</th>
                <th>Guardian Phone</th>
              </tr>
            </thead>
            <tbody>
              ${students.map(s => {
                const hasAlert = s.allergies || s.medical_conditions;
                return `
                  <tr style="${hasAlert ? 'background:#fff5f5; font-weight:600;' : ''}">
                    <td><span class="font-mono">${esc(s.admissionNo || '—')}</span></td>
                    <td><strong>${esc(s.fullName)}</strong></td>
                    <td>${esc(s.grade || '')} - ${esc(s.section || 'A')}</td>
                    <td><span class="badge ${s.bloodGroup || s.blood_group ? 'badge-info' : 'badge-secondary'}">${esc(s.bloodGroup || s.blood_group || '—')}</span></td>
                    <td>
                      ${s.allergies ? `<span style="color:#dc2626; font-weight:700;"><i data-lucide="alert-triangle" class="ui-ico" style="width:12px;height:12px;"></i> ${esc(s.allergies)}</span>` : '<span style="color:#64748b;">None reported</span>'}
                    </td>
                    <td>
                      ${s.medical_conditions ? `<span style="color:#b45309; font-weight:700;">${esc(s.medical_conditions)}</span>` : '<span style="color:#64748b;">None</span>'}
                    </td>
                    <td>${esc(s.emergency_physician || 'Campus Infirmary')}</td>
                    <td><span class="font-mono">${esc(s.phone || s.guardianPhone || '—')}</span></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div style="display:flex; justify-content:space-between; margin-top:24px; font-size:0.72rem; text-align:center;">
          <div style="width:30%;">
            <div style="border-bottom:1px solid #0f172a; padding-bottom:20px; margin-bottom:4px;"></div>
            <strong>Campus Medical Officer</strong>
          </div>
          <div style="width:30%;">
            <div style="border-bottom:1px solid #0f172a; padding-bottom:20px; margin-bottom:4px;"></div>
            <strong>Physical Education In-Charge</strong>
          </div>
          <div style="width:30%;">
            ${renderPrincipalSignImg(34, 'center')}
            <div style="border-bottom:1px solid #0f172a; margin-bottom:4px;"></div>
            <strong>Principal (Official Seal)</strong>
          </div>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: 'Campus Medical & Infirmary Emergency Roster',
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
        <button class="btn btn-primary" onclick="window.print()"><i data-lucide="printer"></i> Print Medical Roster (A4)</button>
      `
    });

    UIComponents.refreshIcons();
  }

  /* ================================================================== */
  /* BULK ACTIONS FOR ALL DATA FIELDS & IMPORT TOOLS                    */
  /* ================================================================== */

  /**
   * Universal Bulk Edit: Update any selected data fields across multiple students
   */
  static openBulkEditModal(rows, container) {
    const esc = UIComponents.escapeHtml;
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:14px;">
        Batch update selected fields for <strong>${rows.length}</strong> student(s). Check the box next to any field you wish to update; unchecked fields will remain unchanged.
      </div>

      <div style="display:flex; flex-direction:column; gap:12px; max-height:60vh; overflow-y:auto; padding-right:4px;">
        <!-- Level (1-8) -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-level" style="width:16px; height:16px;">
            <span>Update Level (1–8)</span>
          </label>
          <select class="form-select form-select-sm" id="bulk-fld-level" disabled style="width:100%;">
            ${(TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8']).map(lv => `<option value="${esc(lv)}">${esc(lv)}</option>`).join('')}
            <option value="">Clear Level (Not Set)</option>
          </select>
        </div>

        <!-- School Class / Grade -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-grade" style="width:16px; height:16px;">
            <span>Update School Class / Grade</span>
          </label>
          <select class="form-select form-select-sm" id="bulk-fld-grade" disabled style="width:100%;">
            ${TMS_CONFIG.academic.classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            <option value="">Not Assigned</option>
          </select>
        </div>

        <!-- Section -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-section" style="width:16px; height:16px;">
            <span>Update Section</span>
          </label>
          <select class="form-select form-select-sm" id="bulk-fld-section" disabled style="width:100%;">
            ${TMS_CONFIG.academic.sections.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
          </select>
        </div>

        <!-- Status -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-status" style="width:16px; height:16px;">
            <span>Update Enrollment Status</span>
          </label>
          <select class="form-select form-select-sm" id="bulk-fld-status" disabled style="width:100%;">
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="On Leave">On Leave</option>
            <option value="Transferred">Transferred</option>
            <option value="Alumni">Alumni / Graduated</option>
          </select>
        </div>

        <!-- Blood Group -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-blood" style="width:16px; height:16px;">
            <span>Update Blood Group</span>
          </label>
          <select class="form-select form-select-sm" id="bulk-fld-blood" disabled style="width:100%;">
            <option value="">Not Recorded</option>
            <option value="A+">A+</option><option value="A-">A-</option>
            <option value="B+">B+</option><option value="B-">B-</option>
            <option value="O+">O+</option><option value="O-">O-</option>
            <option value="AB+">AB+</option><option value="AB-">AB-</option>
          </select>
        </div>

        <!-- Gender -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-gender" style="width:16px; height:16px;">
            <span>Update Gender</span>
          </label>
          <select class="form-select form-select-sm" id="bulk-fld-gender" disabled style="width:100%;">
            <option value="Male">Male</option>
          </select>
        </div>

        <!-- Address / Village -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-address" style="width:16px; height:16px;">
            <span>Update Residential Address / Village</span>
          </label>
          <input class="form-input form-input-sm" id="bulk-fld-address" disabled placeholder="e.g. Vill: Harirampur, PO: Malda">
        </div>

        <!-- Emergency Hospital / Physician Contact -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-emergency" style="width:16px; height:16px;">
            <span>Update Emergency Hospital / Clinic Phone</span>
          </label>
          <input class="form-input form-input-sm font-mono" id="bulk-fld-emergency" disabled placeholder="e.g. +91 98300 12345">
        </div>

        <!-- Medical Alerts / Allergies -->
        <div style="padding:10px 14px; background:var(--bg-subtle, #f8fafc); border:1px solid var(--border-color); border-radius:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:700; cursor:pointer; margin-bottom:6px;">
            <input type="checkbox" id="chk-bulk-allergies" style="width:16px; height:16px;">
            <span>Update Known Allergies / Health Alert Note</span>
          </label>
          <input class="form-input form-input-sm" id="bulk-fld-allergies" disabled placeholder="e.g. Asthma, Penicillin allergy">
        </div>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-primary" id="btn-save-bulk-edit"><i data-lucide="check"></i> Apply to ${rows.length} Students</button>
    `;

    UIComponents.openModal({
      title: `Bulk Edit Data Fields (${rows.length} Students Selected)`,
      bodyHtml,
      footerHtml,
      maxWidth: '680px'
    });

    // Wire up checkbox toggles
    const pairs = [
      ['chk-bulk-level', 'bulk-fld-level'],
      ['chk-bulk-grade', 'bulk-fld-grade'],
      ['chk-bulk-section', 'bulk-fld-section'],
      ['chk-bulk-status', 'bulk-fld-status'],
      ['chk-bulk-blood', 'bulk-fld-blood'],
      ['chk-bulk-gender', 'bulk-fld-gender'],
      ['chk-bulk-address', 'bulk-fld-address'],
      ['chk-bulk-emergency', 'bulk-fld-emergency'],
      ['chk-bulk-allergies', 'bulk-fld-allergies']
    ];

    pairs.forEach(([chkId, fldId]) => {
      const chk = document.getElementById(chkId);
      const fld = document.getElementById(fldId);
      if (chk && fld) {
        chk.addEventListener('change', () => { fld.disabled = !chk.checked; });
      }
    });

    document.getElementById('btn-save-bulk-edit').addEventListener('click', async () => {
      const patch = {};
      if (document.getElementById('chk-bulk-level')?.checked) patch.level = document.getElementById('bulk-fld-level').value || null;
      if (document.getElementById('chk-bulk-grade')?.checked) patch.grade = document.getElementById('bulk-fld-grade').value || null;
      if (document.getElementById('chk-bulk-section')?.checked) patch.section = document.getElementById('bulk-fld-section').value;
      if (document.getElementById('chk-bulk-status')?.checked) patch.status = document.getElementById('bulk-fld-status').value;
      if (document.getElementById('chk-bulk-blood')?.checked) patch.bloodGroup = document.getElementById('bulk-fld-blood').value;
      if (document.getElementById('chk-bulk-gender')?.checked) patch.gender = document.getElementById('bulk-fld-gender').value;
      if (document.getElementById('chk-bulk-address')?.checked) patch.address = document.getElementById('bulk-fld-address').value.trim();
      if (document.getElementById('chk-bulk-emergency')?.checked) patch.emergency_hospital_phone = document.getElementById('bulk-fld-emergency').value.trim();
      if (document.getElementById('chk-bulk-allergies')?.checked) patch.allergies = document.getElementById('bulk-fld-allergies').value.trim();

      const keys = Object.keys(patch);
      if (!keys.length) {
        UIComponents.showToast('Please check at least one field to update.', 'warning');
        return;
      }

      const saveBtn = document.getElementById('btn-save-bulk-edit');
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i data-lucide="loader" class="animate-spin"></i> Applying updates...';

      let count = 0;
      for (const s of rows) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, patch);
        count++;
      }

      await auditService.log('STUDENTS_BULK_UPDATED', 'ACADEMIC', { studentCount: count, fields: keys });
      UIComponents.closeModal();
      UIComponents.showToast(`Updated ${keys.join(', ')} for ${count} student(s)!`, 'success');
      StudentModule.render(container);
    });

    UIComponents.refreshIcons();
  }

  /**
   * Fast Class & Section reassign modal (Promotion / Section Transfer)
   */
  static openBulkClassModal(rows, container) {
    const esc = UIComponents.escapeHtml;
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:14px;">
        Reassign class grade and section for <strong>${rows.length}</strong> selected student(s).
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group">
          <label class="form-label" style="font-weight:700;">Target School Class / Grade</label>
          <select class="form-select" id="bulk-reassign-grade">
            <option value="">Keep Unchanged</option>
            ${TMS_CONFIG.academic.classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" style="font-weight:700;">Target Section</label>
          <select class="form-select" id="bulk-reassign-section">
            ${TMS_CONFIG.academic.sections.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label" style="font-weight:700;">Target Level (1–8) <span style="font-weight:400; color:var(--text-muted);">(optional)</span></label>
          <select class="form-select" id="bulk-reassign-level">
            <option value="">Keep Unchanged</option>
            ${(TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8']).map(lv => `<option value="${esc(lv)}">${esc(lv)}</option>`).join('')}
          </select>
        </div>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-primary" id="btn-save-bulk-class"><i data-lucide="check"></i> Reassign ${rows.length} Students</button>
    `;

    UIComponents.openModal({
      title: `Move Class & Section (${rows.length} Students)`,
      bodyHtml,
      footerHtml
    });

    document.getElementById('btn-save-bulk-class').addEventListener('click', async () => {
      const grade = document.getElementById('bulk-reassign-grade').value;
      const section = document.getElementById('bulk-reassign-section').value;
      const level = document.getElementById('bulk-reassign-level')?.value;
      const patch = { section };
      if (grade) patch.grade = grade;
      if (level) patch.level = level;
      for (const s of rows) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, patch);
      }
      await auditService.log('STUDENTS_CLASS_PROMOTED', 'ACADEMIC', { studentCount: rows.length, ...patch });
      UIComponents.closeModal();
      const label = [level ? level : '', grade ? `${grade} - ${section}` : `Section ${section}`].filter(Boolean).join(' · ');
      UIComponents.showToast(`Updated ${rows.length} student(s) → ${label}.`, 'success');
      StudentModule.render(container);
    });
    UIComponents.refreshIcons();
  }

  /**
   * Fast Status change modal (Active, Inactive, Transferred, Alumni)
   */
  static openBulkStatusModal(rows, container) {
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:14px;">
        Update enrollment status for <strong>${rows.length}</strong> selected student(s).
      </div>
      <div class="form-group">
        <label class="form-label" style="font-weight:700;">New Status</label>
        <select class="form-select" id="bulk-reassign-status">
          <option value="Active">Active (Regular Student)</option>
          <option value="Inactive">Inactive (Suspended / Paused)</option>
          <option value="On Leave">On Leave</option>
          <option value="Transferred">Transferred (TC Issued)</option>
          <option value="Alumni">Alumni (Graduated / Passed Out)</option>
        </select>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-primary" id="btn-save-bulk-status"><i data-lucide="check"></i> Update Status</button>
    `;

    UIComponents.openModal({
      title: `Change Status (${rows.length} Students)`,
      bodyHtml,
      footerHtml
    });

    document.getElementById('btn-save-bulk-status').addEventListener('click', async () => {
      const status = document.getElementById('bulk-reassign-status').value;
      for (const s of rows) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, { status });
      }
      await auditService.log('STUDENTS_STATUS_CHANGED', 'ACADEMIC', { studentCount: rows.length, status });
      UIComponents.closeModal();
      UIComponents.showToast(`Status updated to "${status}" for ${rows.length} student(s).`, 'success');
      StudentModule.render(container);
    });
    UIComponents.refreshIcons();
  }

  /**
   * Auto-Sequence Roll Numbers: Renumbers roll numbers 1, 2, 3...
   */
  static openBulkRollModal(rows, container) {
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:14px;">
        Renumber roll numbers sequentially across <strong>${rows.length}</strong> selected student(s).
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group">
          <label class="form-label" style="font-weight:700;">Starting Roll Number</label>
          <input type="number" class="form-input font-mono" id="bulk-roll-start" value="1" min="1" style="width:100%;">
        </div>
        <div class="form-group">
          <label class="form-label" style="font-weight:700;">Format Style</label>
          <select class="form-select" id="bulk-roll-format">
            <option value="pad">Two Digits (01, 02, 03...)</option>
            <option value="plain">Normal (1, 2, 3...)</option>
          </select>
        </div>
      </div>
      <div style="margin-top:10px;">
        <label style="display:inline-flex; align-items:center; gap:8px; font-weight:600; font-size:0.84rem; cursor:pointer;">
          <input type="checkbox" id="bulk-roll-sort-alpha" checked style="width:16px; height:16px;">
          <span>Sort students alphabetically by Full Name before numbering</span>
        </label>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-primary" id="btn-save-bulk-roll"><i data-lucide="check"></i> Renumber Roll Numbers</button>
    `;

    UIComponents.openModal({
      title: `Auto-Sequence Roll Numbers (${rows.length} Students)`,
      bodyHtml,
      footerHtml
    });

    document.getElementById('btn-save-bulk-roll').addEventListener('click', async () => {
      const startNum = parseInt(document.getElementById('bulk-roll-start').value, 10) || 1;
      const isPad = document.getElementById('bulk-roll-format').value === 'pad';
      const sortAlpha = document.getElementById('bulk-roll-sort-alpha').checked;

      let list = [...rows];
      if (sortAlpha) {
        list.sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));
      }

      for (let i = 0; i < list.length; i++) {
        const num = startNum + i;
        const rollNo = isPad ? num.toString().padStart(2, '0') : num.toString();
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', list[i].id, { rollNo });
      }

      await auditService.log('STUDENTS_ROLL_SEQUENCED', 'ACADEMIC', { studentCount: list.length, startNum });
      UIComponents.closeModal();
      UIComponents.showToast(`Assigned roll numbers (${startNum} - ${startNum + list.length - 1}) across ${list.length} student(s).`, 'success');
      StudentModule.render(container);
    });
    UIComponents.refreshIcons();
  }

  /**
   * RFC4180-compliant CSV Parser handling quotes, commas, and line breaks
   */
  static parseCsv(text) {
    const lines = [];
    let row = [''];
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      const next = text[i + 1];
      if (c === '"') {
        if (inQuotes && next === '"') {
          row[row.length - 1] += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === ',' && !inQuotes) {
        row.push('');
      } else if ((c === '\r' || c === '\n') && !inQuotes) {
        if (c === '\r' && next === '\n') i++;
        if (row.length > 1 || row[0] !== '') lines.push(row);
        row = [''];
      } else {
        row[row.length - 1] += c;
      }
    }
    if (row.length > 1 || row[0] !== '') lines.push(row);
    return lines;
  }

  /**
   * Get currently active or user-selected student bulk import fields
   */
  static getSelectedImportFieldKeys() {
    try {
      const stored = localStorage.getItem('tms_bulk_student_fields');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    // Default selected fields
    return STUDENT_IMPORT_FIELDS.filter(f => f.default).map(f => f.key);
  }

  /**
   * Download CSV Import Template with dynamically selected fields
   */
  static downloadImportTemplate(selectedKeys = null) {
    const keys = selectedKeys && selectedKeys.length > 0
      ? selectedKeys
      : this.getSelectedImportFieldKeys();

    const activeFields = STUDENT_IMPORT_FIELDS.filter(f => keys.includes(f.key));
    if (!activeFields.length) {
      UIComponents.showToast('Please select at least one field for the template.', 'warning');
      return;
    }

    const header = activeFields.map(f => f.label);
    const sample1 = activeFields.map(f => f.sample1);
    const sample2 = activeFields.map(f => f.sample2);

    downloadCsv('TMS_Students_Import_Template.csv', [header, sample1, sample2]);
    UIComponents.showToast(`Import template downloaded with ${activeFields.length} selected fields.`, 'success');
  }

  /**
   * Bulk CSV Import Modal: Interactive field selection, dynamic template generation, parse, validate & batch-insert
   */
  static openBulkImportModal(container) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const savedKeys = new Set(this.getSelectedImportFieldKeys());

    // Ensure required fields are always included
    STUDENT_IMPORT_FIELDS.forEach(f => {
      if (f.required) savedKeys.add(f.key);
    });

    const bodyHtml = `
      <div style="font-family:inherit;">
        <!-- Step 1: Field Selection & Template Download Card -->
        <div class="card" style="margin-bottom:16px; border:1px solid #bfdbfe; background:#f8fafc; border-radius:10px; padding:16px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:12px;">
            <div>
              <h4 style="font-size:0.95rem; font-weight:800; color:#1e40af; margin:0 0 4px 0; display:flex; align-items:center; gap:6px;">
                <i data-lucide="sliders" style="width:16px;height:16px;"></i> 1. Choose Data Fields for Template &amp; Bulk Upload
              </h4>
              <div style="font-size:0.78rem; color:#475569;">
                Select the exact data columns you want in your student spreadsheet. The downloaded CSV template will contain these exact fields.
              </div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-select-all-flds" style="font-size:0.75rem; padding:4px 8px;">Select All</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-select-std-flds" style="font-size:0.75rem; padding:4px 8px;">Standard Fields</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-select-min-flds" style="font-size:0.75rem; padding:4px 8px;">Minimal (Core Only)</button>
            </div>
          </div>

          <!-- Checkbox Grid -->
          <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap:8px 12px; background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:12px; max-height:220px; overflow-y:auto;" id="bulk-field-checklist">
            ${STUDENT_IMPORT_FIELDS.map(f => {
              const isChecked = savedKeys.has(f.key);
              const isReq = f.required === true;
              return `
                <label style="display:flex; align-items:center; gap:8px; font-size:0.8rem; cursor:${isReq ? 'default' : 'pointer'}; color:${isReq ? '#0f172a' : '#334155'}; font-weight:${isReq ? '700' : '500'};">
                  <input type="checkbox" class="import-fld-chk" data-fkey="${esc(f.key)}" ${isChecked ? 'checked' : ''} ${isReq ? 'disabled' : ''} style="width:15px; height:15px;">
                  <span>${esc(f.label)} ${isReq ? '<span style="color:#ef4444; font-size:0.7rem;">(Required)</span>' : ''}</span>
                </label>
              `;
            }).join('')}
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:12px; padding-top:10px; border-top:1px dashed #cbd5e1;">
            <div style="font-size:0.78rem; font-weight:600; color:#1e40af;">
              <span id="import-fields-count">${savedKeys.size}</span> fields configured for template
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-dl-import-template" style="background:#2563eb; border-color:#2563eb; display:inline-flex; align-items:center; gap:6px;">
              <i data-lucide="download"></i> Download CSV Template with Selected Fields
            </button>
          </div>
        </div>

        <!-- Step 2: Upload CSV File Card -->
        <div class="card" style="margin-bottom:16px; border:1px solid var(--border-color); border-radius:10px; padding:16px;">
          <h4 style="font-size:0.95rem; font-weight:800; color:#0f172a; margin:0 0 6px 0; display:flex; align-items:center; gap:6px;">
            <i data-lucide="file-up" style="width:16px;height:16px;color:#059669;"></i> 2. Upload Completed CSV Spreadsheet (.csv)
          </h4>
          <div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:10px;">
            Fill your data in the downloaded CSV template and upload it here. You can drag and drop the file.
          </div>
          <input type="file" id="bulk-import-file-input" accept=".csv,text/csv" class="form-input" style="padding:10px; border-radius:8px;">
          <div id="detected-columns-strip" style="display:none; margin-top:8px; font-size:0.78rem; color:#134e7a; font-weight:600; background:#eef5fa; border:1px solid #F7E8B5; border-radius:6px; padding:6px 12px;"></div>
        </div>

        <!-- Step 3: Preview Area -->
        <div id="import-preview-area" style="display:none;">
          <div id="import-stats-bar" style="display:flex; gap:10px; margin-bottom:12px; flex-wrap:wrap;"></div>
          <div style="font-weight:700; font-size:0.85rem; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
            <span>Preview First 10 Records:</span>
            <span style="font-size:0.72rem; color:var(--text-muted); font-weight:400;">Columns automatically matched from your uploaded file</span>
          </div>
          <div class="table-responsive" style="max-height:260px; overflow-y:auto; border:1px solid var(--border-color); border-radius:8px;">
            <table class="tms-table" style="font-size:0.78rem;" id="import-preview-table">
              <thead id="import-preview-thead">
                <tr>
                  <th>Status</th>
                  <th>Admission No</th>
                  <th>Full Name</th>
                  <th>Grade &amp; Section</th>
                  <th>Roll</th>
                  <th>Guardian</th>
                  <th>Phone</th>
                </tr>
              </thead>
              <tbody id="import-preview-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-primary" id="btn-confirm-bulk-import" disabled style="display:inline-flex; align-items:center; gap:6px;">
        <i data-lucide="upload-cloud"></i> Import Students
      </button>
    `;

    UIComponents.openModal({
      title: 'Bulk Import Students (Configurable Template & Batch Upload)',
      bodyHtml,
      footerHtml,
      maxWidth: '880px'
    });

    // Helper: Read currently checked fields
    const getActiveKeys = () => {
      const keys = [];
      document.querySelectorAll('.import-fld-chk').forEach(chk => {
        if (chk.checked || chk.disabled) keys.push(chk.dataset.fkey);
      });
      return keys;
    };

    const updateFieldsCounter = () => {
      const keys = getActiveKeys();
      const countEl = document.getElementById('import-fields-count');
      if (countEl) countEl.innerText = keys.length;
      try {
        localStorage.setItem('tms_bulk_student_fields', JSON.stringify(keys));
      } catch (e) {}
    };

    // Checkbox change listener
    document.querySelectorAll('.import-fld-chk').forEach(chk => {
      chk.addEventListener('change', updateFieldsCounter);
    });

    // Quick selection presets
    document.getElementById('btn-select-all-flds')?.addEventListener('click', () => {
      document.querySelectorAll('.import-fld-chk').forEach(chk => chk.checked = true);
      updateFieldsCounter();
    });

    document.getElementById('btn-select-std-flds')?.addEventListener('click', () => {
      document.querySelectorAll('.import-fld-chk').forEach(chk => {
        const f = STUDENT_IMPORT_FIELDS.find(x => x.key === chk.dataset.fkey);
        chk.checked = f ? (f.default || f.required) : true;
      });
      updateFieldsCounter();
    });

    document.getElementById('btn-select-min-flds')?.addEventListener('click', () => {
      const minKeys = ['admissionNo', 'fullName', 'grade', 'section', 'guardianPhone'];
      document.querySelectorAll('.import-fld-chk').forEach(chk => {
        chk.checked = minKeys.includes(chk.dataset.fkey) || chk.disabled;
      });
      updateFieldsCounter();
    });

    // Download CSV Template with selected fields
    document.getElementById('btn-dl-import-template')?.addEventListener('click', () => {
      const selectedKeys = getActiveKeys();
      StudentModule.downloadImportTemplate(selectedKeys);
    });

    let parsedStudentsToImport = [];

    const fileInput = document.getElementById('bulk-import-file-input');
    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      const text = await file.text();
      const rows = StudentModule.parseCsv(text);
      if (rows.length < 2) {
        UIComponents.showToast('CSV file is empty or missing headers.', 'warning');
        return;
      }

      const headers = rows[0].map(h => (h || '').toLowerCase().trim());
      const findIdx = (keywords) => headers.findIndex(h => keywords.some(k => h.includes(k)));

      const idxAdm = findIdx(['admission no', 'adm no', 'admission', 'id']);
      const idxRoll = findIdx(['roll', 'roll no']);
      const idxName = findIdx(['full name', 'name', 'student name', 'candidate name']);
      const idxGrade = findIdx(['grade', 'class', 'standard']);
      const idxSec = findIdx(['section', 'sec']);
      const idxGender = findIdx(['gender', 'sex']);
      const idxDob = findIdx(['dob', 'date of birth', 'birth']);
      const idxGuard = findIdx(['guardian name', 'parent name', 'father', 'guardian']);
      const idxPhone = findIdx(['guardian phone', 'phone', 'contact', 'mobile']);
      const idxBlood = findIdx(['blood group', 'blood']);
      const idxAddr = findIdx(['address', 'village', 'city']);
      const idxStatus = findIdx(['status', 'enrollment status']);
      const idxAllergies = findIdx(['allergies', 'medical']);
      const idxEmerg = findIdx(['emergency', 'alt phone']);

      // Show detected columns strip
      const detectedStrip = document.getElementById('detected-columns-strip');
      if (detectedStrip) {
        const detectedLabels = [];
        if (idxName !== -1) detectedLabels.push('Full Name');
        if (idxGrade !== -1) detectedLabels.push('Class / Grade');
        if (idxAdm !== -1) detectedLabels.push('Admission No');
        if (idxRoll !== -1) detectedLabels.push('Roll No');
        if (idxSec !== -1) detectedLabels.push('Section');
        if (idxGender !== -1) detectedLabels.push('Gender');
        if (idxDob !== -1) detectedLabels.push('DOB');
        if (idxGuard !== -1) detectedLabels.push('Guardian Name');
        if (idxPhone !== -1) detectedLabels.push('Phone');
        if (idxBlood !== -1) detectedLabels.push('Blood Group');
        if (idxAddr !== -1) detectedLabels.push('Address');
        if (idxStatus !== -1) detectedLabels.push('Status');
        if (idxAllergies !== -1) detectedLabels.push('Allergies');
        if (idxEmerg !== -1) detectedLabels.push('Emergency Contact');

        detectedStrip.style.display = 'block';
        detectedStrip.innerHTML = `<i data-lucide="check-circle-2" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:4px;"></i> Detected ${detectedLabels.length} columns in file: <strong>${esc(detectedLabels.join(', '))}</strong>`;
      }

      let existingStudents = [];
      try {
        existingStudents = await dbService.select('students');
      } catch (e) { existingStudents = []; }

      const existingAdmNos = new Set(existingStudents.map(s => String(s.admissionNo || '').toLowerCase().trim()));

      parsedStudentsToImport = [];
      let duplicateCount = 0;
      let missingCount = 0;

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r.length || (r.length === 1 && !r[0].trim())) continue;

        let admNo = idxAdm !== -1 ? (r[idxAdm] || '').trim() : '';
        const name = idxName !== -1 ? (r[idxName] || '').trim() : '';
        const grade = idxGrade !== -1 ? (r[idxGrade] || '').trim() : 'Grade 1';
        const sec = idxSec !== -1 ? (r[idxSec] || '').trim() : 'A';
        const roll = idxRoll !== -1 ? (r[idxRoll] || '').trim() : '';
        const gender = idxGender !== -1 ? (r[idxGender] || '').trim() : 'Male';
        const dob = idxDob !== -1 ? (r[idxDob] || '').trim() : null;
        const guard = idxGuard !== -1 ? (r[idxGuard] || '').trim() : '';
        const phone = idxPhone !== -1 ? (r[idxPhone] || '').trim() : '';
        const blood = idxBlood !== -1 ? (r[idxBlood] || '').trim() : '';
        const address = idxAddr !== -1 ? (r[idxAddr] || '').trim() : '';
        const status = idxStatus !== -1 ? (r[idxStatus] || '').trim() || 'Active' : 'Active';
        const allergies = idxAllergies !== -1 ? (r[idxAllergies] || '').trim() : '';
        const emergencyContact = idxEmerg !== -1 ? (r[idxEmerg] || '').trim() : '';

        // If no admission no provided, assign sequential ID
        if (!admNo) {
          admNo = `TMS-IMP-${Date.now().toString(36).toUpperCase()}-${i}`;
        }

        const isDuplicate = existingAdmNos.has(admNo.toLowerCase());
        const isInvalid = !name || !grade;

        if (isDuplicate) duplicateCount++;
        if (isInvalid) missingCount++;

        parsedStudentsToImport.push({
          admissionNo: admNo,
          rollNo: roll,
          fullName: name,
          grade,
          section: sec,
          gender,
          dob,
          guardianName: guard,
          guardianPhone: phone,
          bloodGroup: blood,
          address,
          status,
          allergies,
          emergencyContact,
          isDuplicate,
          isInvalid
        });
      }

      const validList = parsedStudentsToImport.filter(p => !p.isInvalid && !p.isDuplicate);
      const previewArea = document.getElementById('import-preview-area');
      const statsBar = document.getElementById('import-stats-bar');
      const tbody = document.getElementById('import-preview-tbody');
      const confirmBtn = document.getElementById('btn-confirm-bulk-import');

      if (previewArea) previewArea.style.display = 'block';
      if (statsBar) {
        statsBar.innerHTML = `
          <span class="badge badge-success" style="font-size:0.82rem; padding:4px 10px;">✓ ${validList.length} Ready to Import</span>
          ${duplicateCount ? `<span class="badge badge-warning" style="font-size:0.82rem; padding:4px 10px;"><i data-lucide="alert-triangle" class="ui-ico" style="width:12px;height:12px;"></i> ${duplicateCount} Duplicate Admission Nos</span>` : ''}
          ${missingCount ? `<span class="badge badge-danger" style="font-size:0.82rem; padding:4px 10px;">✕ ${missingCount} Incomplete Rows (Missing Name or Class)</span>` : ''}
        `;
      }

      if (tbody) {
        tbody.innerHTML = parsedStudentsToImport.slice(0, 10).map(p => `
          <tr>
            <td>
              ${p.isInvalid ? '<span class="badge badge-danger">Missing Name</span>'
                : p.isDuplicate ? '<span class="badge badge-warning">Duplicate ID</span>'
                : '<span class="badge badge-success">Valid</span>'}
            </td>
            <td class="font-mono">${esc(p.admissionNo)}</td>
            <td style="font-weight:600;">${esc(p.fullName)}</td>
            <td>${esc(p.grade)} - ${esc(p.section)}</td>
            <td class="font-mono">${esc(p.rollNo || '—')}</td>
            <td>${esc(p.guardianName || '—')}</td>
            <td class="font-mono">${esc(p.guardianPhone || '—')}</td>
          </tr>
        `).join('');
      }

      if (confirmBtn) {
        confirmBtn.disabled = validList.length === 0;
        confirmBtn.innerHTML = `<i data-lucide="upload-cloud"></i> Import ${validList.length} Valid Students`;
      }
      UIComponents.refreshIcons();
    });

    document.getElementById('btn-confirm-bulk-import')?.addEventListener('click', async () => {
      const validList = parsedStudentsToImport.filter(p => !p.isInvalid && !p.isDuplicate);
      if (!validList.length) return;

      const btn = document.getElementById('btn-confirm-bulk-import');
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader" class="animate-spin"></i> Importing batch...';

      let successCount = 0;
      for (const p of validList) {
        const record = {
          admissionNo: p.admissionNo,
          rollNo: p.rollNo,
          fullName: p.fullName,
          grade: p.grade,
          section: p.section,
          gender: p.gender,
          dob: p.dob || null,
          guardianName: p.guardianName,
          guardianPhone: p.guardianPhone,
          bloodGroup: p.bloodGroup,
          address: p.address,
          status: p.status,
          allergies: p.allergies
        };
        // eslint-disable-next-line no-await-in-loop
        institutionService.stampSchoolId(record);
        await dbService.insert('students', record);
        successCount++;
      }

      await auditService.log('STUDENTS_BULK_IMPORTED', 'ACADEMIC', { importedCount: successCount });
      UIComponents.closeModal();
      UIComponents.showToast(`Successfully imported ${successCount} student(s) into database!`, 'success');
      StudentModule.render(container);
    });

    UIComponents.refreshIcons();
  }

  /* ================================================================== */
  /* Parent & Student Portals + Login Credentials Hub                   */
  /* ================================================================== */
  static async openPortalCredentialsHub(students = []) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const origin = window.location.origin;
    const makePass = () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let out = 'TG';
      for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
      return out;
    };
    const makeUser = (stu) => `par.${String(stu.admissionNo || stu.id || 'stu').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const makeEmail = (username) => `${username}@${TMS_CONFIG.parentEmailDomain || 'parent.tgcis.edu.in'}`;

    let creds = [];
    try { creds = await dbService.select('parent_credentials', null, true).catch(() => []); } catch (_) { creds = []; }
    const credByStu = () => {
      const map = new Map();
      (creds || []).forEach(c => {
        const sid = c.studentId || c.student_id;
        if (sid) map.set(sid, c);
      });
      return map;
    };

    const levels = Array.from(new Set((students || []).map(s => s.level).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const selectedIds = new Set();
    let filterQuery = '';
    let filterLevel = 'ALL';
    let filterStatus = 'ALL';

    const issueOne = async (stu) => {
      const existing = credByStu().get(stu.id);
      const username = existing?.username || makeUser(stu);
      const email = existing?.email || makeEmail(username);
      const password = makePass();
      let userId = existing?.userId || existing?.user_id || null;

      // Provision or update the REAL Supabase Auth account via tms_create_user / admin_set_password
      const client = dbService.getClient?.();
      if (client) {
        try {
          if (userId) {
            const { error: pwErr } = await client.rpc('admin_set_password', { p_user_id: userId, p_new_password: password });
            if (pwErr) {
              const { data: createdId } = await client.rpc('tms_create_user', {
                p_email: email,
                p_password: password,
                p_name: stu.fullName || username,
                p_role: 'parent',
                p_scope: 'linked_wards'
              });
              if (createdId) userId = createdId;
            }
          } else {
            const { data: createdId, error: crErr } = await client.rpc('tms_create_user', {
              p_email: email,
              p_password: password,
              p_name: stu.fullName || username,
              p_role: 'parent',
              p_scope: 'linked_wards'
            });
            if (!crErr && createdId) userId = createdId;
          }
        } catch (err) {
          console.warn('Auth provisioning notice:', err?.message || err);
        }
      }

      const row = { id: `pcred-${stu.id}`, studentId: stu.id, username, email, password, userId, status: 'Active' };
      await dbService.upsert('parent_credentials', row);
      try {
        await dbService.upsert('login_aliases', { id: `alias-${username}`, username, email, role: 'parent' });
      } catch (_) {}
      creds = creds.filter(x => (x.studentId || x.student_id) !== stu.id);
      creds.push(row);
      return row;
    };

    const deleteOne = async (stu) => {
      const existing = credByStu().get(stu.id);
      if (!existing) return;
      const client = dbService.getClient?.();
      const uid = existing.userId || existing.user_id;
      if (client && uid) {
        try { await client.rpc('admin_delete_user', { p_user_id: uid }); } catch (_) {}
      }
      try { await dbService.delete('parent_credentials', existing.id); } catch (_) {}
      try { if (existing.username) await dbService.delete('login_aliases', `alias-${existing.username}`); } catch (_) {}
      creds = creds.filter(x => (x.studentId || x.student_id) !== stu.id);
    };

    const getVisibleList = () => {
      const map = credByStu();
      const q = filterQuery.trim().toLowerCase();
      return (students || []).filter(s => {
        if (filterLevel !== 'ALL' && s.level !== filterLevel) return false;
        if (filterStatus === 'ISSUED' && !map.has(s.id)) return false;
        if (filterStatus === 'UNISSUED' && map.has(s.id)) return false;
        if (q && !`${s.fullName || ''} ${s.admissionNo || ''} ${s.level || ''} ${s.guardianPhone || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });
    };

    const renderBody = () => {
      const wrap = document.getElementById('pc-hub-body');
      if (!wrap) return;
      const map = credByStu();
      const list = getVisibleList();
      const issuedCount = (students || []).filter(s => map.has(s.id)).length;
      const allVisibleChecked = list.length > 0 && list.every(s => selectedIds.has(s.id));

      wrap.innerHTML = `
        <!-- 3 Portal Link Cards (single clean row on desktop) -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap:10px; margin-bottom:14px;">
          <a href="/parent" target="_blank" style="text-decoration:none; padding:11px 14px; border-radius:12px; background:#eff6ff; border:1px solid #bfdbfe; display:flex; align-items:center; justify-content:space-between; color:#0b2239;">
            <div><div style="font-size:0.68rem; font-weight:800; color:#1a659f; text-transform:uppercase; letter-spacing:0.04em;">Parent Portal</div><div style="font-weight:800; font-size:0.88rem;">/parent</div></div>
            <i data-lucide="external-link" style="width:15px; color:#1a659f;"></i>
          </a>
          <a href="/student" target="_blank" style="text-decoration:none; padding:11px 14px; border-radius:12px; background:#ecfdf5; border:1px solid #a7f3d0; display:flex; align-items:center; justify-content:space-between; color:#065f46;">
            <div><div style="font-size:0.68rem; font-weight:800; color:#059669; text-transform:uppercase; letter-spacing:0.04em;">Student Portal</div><div style="font-weight:800; font-size:0.88rem;">/student</div></div>
            <i data-lucide="external-link" style="width:15px; color:#059669;"></i>
          </a>
          <a href="/login?tab=parent" target="_blank" style="text-decoration:none; padding:11px 14px; border-radius:12px; background:#f8fafc; border:1px solid #cbd5e1; display:flex; align-items:center; justify-content:space-between; color:#0f172a;">
            <div><div style="font-size:0.68rem; font-weight:800; color:#64748b; text-transform:uppercase; letter-spacing:0.04em;">Sign-In Link</div><div style="font-weight:800; font-size:0.88rem;">/login?tab=parent</div></div>
            <i data-lucide="log-in" style="width:15px; color:#475569;"></i>
          </a>
        </div>

        <!-- Filter Bar -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 155px), 1fr)); gap:8px; align-items:center; margin-bottom:10px;">
          <input type="search" id="pc-search" class="form-input" value="${esc(filterQuery)}" placeholder="Search name, Reg ID, phone..." style="height:36px;">
          <select id="pc-level-filter" class="form-select" style="height:36px;">
            <option value="ALL" ${filterLevel === 'ALL' ? 'selected' : ''}>All Levels</option>
            ${levels.map(lv => `<option value="${esc(lv)}" ${filterLevel === lv ? 'selected' : ''}>${esc(lv)}</option>`).join('')}
          </select>
          <select id="pc-status-filter" class="form-select" style="height:36px;">
            <option value="ALL" ${filterStatus === 'ALL' ? 'selected' : ''}>All Status (${students.length})</option>
            <option value="ISSUED" ${filterStatus === 'ISSUED' ? 'selected' : ''}>Issued (${issuedCount})</option>
            <option value="UNISSUED" ${filterStatus === 'UNISSUED' ? 'selected' : ''}>Not Issued (${students.length - issuedCount})</option>
          </select>
        </div>

        <!-- Bulk Select & Bulk Action Bar -->
        <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:space-between; padding:8px 12px; background:var(--bg-subtle,#f8fafc); border:1px solid var(--border-color,#e2e8f0); border-radius:11px; margin-bottom:10px;">
          <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
            <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.78rem; font-weight:800; cursor:pointer; margin-right:4px;">
              <input type="checkbox" id="pc-chk-all" ${allVisibleChecked ? 'checked' : ''} style="width:15px; height:15px; accent-color:#1A659F;">
              <span>Select All (${list.length})</span>
            </label>
            <button type="button" class="btn btn-secondary btn-xs" id="btn-pc-sel-unissued">Select Unissued</button>
            <button type="button" class="btn btn-secondary btn-xs" id="btn-pc-sel-clear">Clear</button>
            <span class="badge" style="background:#eff6ff; color:#1A659F; border:1px solid #bfdbfe; font-weight:800; font-size:0.72rem;" id="pc-sel-badge">${selectedIds.size} Selected</span>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-pc-retrieve" style="color:#059669; border-color:#a7f3d0; font-weight:700; height:32px; font-size:0.76rem;" title="Fetch latest issued credentials directly from cloud database">
              <i data-lucide="cloud-download" style="width:13px;"></i> Retrieve Issued
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-pc-copy-all" style="height:32px; font-size:0.76rem;" title="Copy all issued usernames &amp; passwords">
              <i data-lucide="copy" style="width:13px;"></i> ${selectedIds.size ? `Copy (${selectedIds.size})` : 'Copy All'}
            </button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-pc-bulk-issue" style="background:#1A659F; border:none; font-weight:700; height:32px; font-size:0.76rem;">
              <i data-lucide="sparkles" style="width:13px;"></i> ${selectedIds.size ? `Issue Selected (${selectedIds.size})` : 'Issue All Missing'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-pc-export-csv" style="height:32px; font-size:0.76rem;">
              <i data-lucide="download" style="width:13px;"></i> ${selectedIds.size ? `CSV (${selectedIds.size})` : 'CSV'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-pc-print-pdf" style="color:#1A659F; height:32px; font-size:0.76rem;">
              <i data-lucide="printer" style="width:13px;"></i> ${selectedIds.size ? `Print (${selectedIds.size})` : 'Print Slips PDF'}
            </button>
            ${selectedIds.size ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-pc-bulk-del" style="color:#dc2626; border-color:#fecaca; background:#fef2f2; height:32px; font-size:0.76rem;"><i data-lucide="trash-2" style="width:13px;"></i> Delete (${selectedIds.size})</button>` : ''}
          </div>
        </div>

        <!-- Zero-Side-Scroll Student Credential Rows -->
        <div style="display:flex; flex-direction:column; gap:7px; max-height:390px; overflow-y:auto; padding-right:2px;">
          ${list.map(s => {
            const c = map.get(s.id);
            const checked = selectedIds.has(s.id);
            return `
              <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; border:1px solid ${checked ? '#1A659F' : 'var(--border-color,#e2e8f0)'}; background:${checked ? 'rgba(26,101,159,0.05)' : 'var(--bg-card,#fff)'}; border-radius:11px;">
                <div style="display:flex; align-items:center; gap:10px; min-width:200px; flex:1.3 1 210px;">
                  <input type="checkbox" class="pc-row-chk" data-id="${esc(s.id)}" ${checked ? 'checked' : ''} style="width:15px; height:15px; accent-color:#1A659F; flex-shrink:0; cursor:pointer;">
                  <div style="min-width:0;">
                    <div style="font-weight:800; font-size:0.84rem; color:var(--text-primary,#0f172a); line-height:1.25;">${esc(s.fullName)}</div>
                    <div style="font-size:0.71rem; color:#64748B; margin-top:1px;">${esc(s.admissionNo || '—')} ${s.level ? `• ${esc(s.level)}` : ''} ${s.guardianPhone ? `• ${esc(s.guardianPhone)}` : ''}</div>
                  </div>
                </div>

                <div style="display:flex; align-items:center; gap:8px; flex:1 1 210px; font-size:0.76rem;">
                  ${c ? `
                    <span class="font-mono" style="padding:4px 8px; border-radius:7px; background:#eff6ff; color:#1A659F; font-weight:800;">${esc(c.username)}</span>
                    <span class="font-mono" style="padding:4px 8px; border-radius:7px; background:#f1f5f9; color:#0f172a; font-weight:700;">${esc(c.password || '—')}</span>
                  ` : `<span class="badge" style="background:#f8fafc; color:#64748b; border:1px dashed #cbd5e1; font-size:0.7rem;">Not Issued</span>`}
                </div>

                <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap; justify-content:flex-end;">
                  <a href="/parent?student=${encodeURIComponent(s.admissionNo || s.id)}" target="_blank" class="btn btn-secondary btn-xs" style="padding:4px 8px;" title="Preview Parent Portal">Parent</a>
                  <a href="/student?student=${encodeURIComponent(s.admissionNo || s.id)}" target="_blank" class="btn btn-secondary btn-xs" style="padding:4px 8px;" title="Preview Student Portal">Student</a>
                  ${c ? `
                    <button type="button" class="btn btn-secondary btn-xs btn-pc-copy" data-id="${esc(s.id)}" title="Copy login"><i data-lucide="copy" style="width:12px; height:12px;"></i></button>
                    <button type="button" class="btn btn-secondary btn-xs btn-pc-wa" data-id="${esc(s.id)}" title="Send via WhatsApp" style="color:#059669; border-color:#a7f3d0;"><i data-lucide="message-circle" style="width:12px; height:12px;"></i></button>
                    <button type="button" class="btn btn-secondary btn-xs btn-pc-issue" data-id="${esc(s.id)}" title="Reset password" style="color:#1A659F;"><i data-lucide="refresh-cw" style="width:12px; height:12px;"></i></button>
                  ` : `
                    <button type="button" class="btn btn-primary btn-xs btn-pc-issue" data-id="${esc(s.id)}" style="background:#1A659F; border:none; padding:4px 10px; font-weight:700;">Issue</button>
                  `}
                </div>
              </div>
            `;
          }).join('') || `<div style="text-align:center; padding:28px; color:#64748b; border:1px dashed #cbd5e1; border-radius:12px;">No students match the current filters.</div>`}
        </div>
      `;

      // Filter events
      wrap.querySelector('#pc-search')?.addEventListener('input', (e) => {
        filterQuery = e.target.value;
        clearTimeout(this._pcSearchT);
        this._pcSearchT = setTimeout(() => {
          renderBody();
          const el = document.getElementById('pc-search');
          if (el) { el.focus(); el.setSelectionRange(filterQuery.length, filterQuery.length); }
        }, 180);
      });
      wrap.querySelector('#pc-level-filter')?.addEventListener('change', (e) => { filterLevel = e.target.value; renderBody(); });
      wrap.querySelector('#pc-status-filter')?.addEventListener('change', (e) => { filterStatus = e.target.value; renderBody(); });

      // Selection events
      wrap.querySelector('#pc-chk-all')?.addEventListener('change', (e) => {
        if (e.target.checked) list.forEach(s => selectedIds.add(s.id));
        else list.forEach(s => selectedIds.delete(s.id));
        renderBody();
      });
      wrap.querySelector('#btn-pc-sel-unissued')?.addEventListener('click', () => {
        selectedIds.clear();
        list.filter(s => !map.has(s.id)).forEach(s => selectedIds.add(s.id));
        renderBody();
      });
      wrap.querySelector('#btn-pc-sel-clear')?.addEventListener('click', () => {
        selectedIds.clear();
        renderBody();
      });
      wrap.querySelectorAll('.pc-row-chk').forEach(chk => chk.addEventListener('change', () => {
        if (chk.checked) selectedIds.add(chk.dataset.id);
        else selectedIds.delete(chk.dataset.id);
        renderBody();
      }));

      // Single issue / reset
      wrap.querySelectorAll('.btn-pc-issue').forEach(btn => btn.addEventListener('click', async () => {
        const stu = students.find(x => x.id === btn.dataset.id);
        if (!stu) return;
        btn.disabled = true;
        await issueOne(stu);
        UIComponents.showToast(`Credentials updated for ${stu.fullName}`, 'success');
        renderBody();
      }));

      // Retrieve latest issued credentials from cloud database
      wrap.querySelector('#btn-pc-retrieve')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.innerHTML = '<span>Retrieving…</span>';
        try {
          dbService.invalidateCache('parent_credentials');
          creds = await dbService.select('parent_credentials', null, true).catch(() => []);
          filterStatus = 'ISSUED';
          UIComponents.showToast(`Retrieved ${creds.length} issued credential(s) from cloud.`, 'success');
        } catch (err) {
          UIComponents.showToast(`Retrieve failed: ${err?.message || err}`, 'danger');
        }
        renderBody();
      });

      // Copy all issued (or selected issued) credentials in one click
      wrap.querySelector('#btn-pc-copy-all')?.addEventListener('click', () => {
        const pool = selectedIds.size
          ? students.filter(s => selectedIds.has(s.id) && map.has(s.id))
          : students.filter(s => map.has(s.id));
        if (!pool.length) {
          UIComponents.showToast('No issued credentials found to copy.', 'warning');
          return;
        }
        const lines = pool.map((s) => {
          const c = map.get(s.id);
          return `${s.admissionNo || ''} | ${s.fullName} | User: ${c.username} | Pass: ${c.password || '—'}`;
        });
        const text = `TGCIS Parent & Student Portal Credentials (${pool.length})\nPortal: ${origin}/login?tab=parent\n\n${lines.join('\n')}`;
        navigator.clipboard?.writeText(text).then(() => UIComponents.showToast(`Copied ${pool.length} credential(s)!`, 'success'));
      });

      // Bulk issue (selected OR all missing)
      wrap.querySelector('#btn-pc-bulk-issue')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const targets = selectedIds.size
          ? students.filter(s => selectedIds.has(s.id))
          : students.filter(s => !map.has(s.id));
        if (!targets.length) { UIComponents.showToast('All students already have credentials issued.', 'info'); return; }
        btn.disabled = true;
        btn.textContent = `Issuing ${targets.length}…`;
        for (const s of targets) {
          // eslint-disable-next-line no-await-in-loop
          await issueOne(s);
        }
        UIComponents.showToast(`Issued/updated credentials for ${targets.length} student(s)!`, 'success');
        selectedIds.clear();
        renderBody();
      });

      // Bulk delete selected
      wrap.querySelector('#btn-pc-bulk-del')?.addEventListener('click', async () => {
        const targets = students.filter(s => selectedIds.has(s.id) && map.has(s.id));
        if (!targets.length) { UIComponents.showToast('No issued credentials in selection.', 'info'); return; }
        const ok = await UIComponents.confirm({
          title: `Delete ${targets.length} Credential(s)?`,
          message: 'This removes the selected parent/student login credentials and aliases.',
          confirmText: 'Delete',
          icon: 'trash-2'
        });
        if (!ok) return;
        for (const s of targets) {
          // eslint-disable-next-line no-await-in-loop
          await deleteOne(s);
        }
        UIComponents.showToast(`Deleted ${targets.length} credential(s).`, 'info');
        selectedIds.clear();
        renderBody();
      });

      wrap.querySelectorAll('.btn-pc-copy').forEach(btn => btn.addEventListener('click', () => {
        const stu = students.find(x => x.id === btn.dataset.id);
        const c = map.get(btn.dataset.id);
        if (!stu || !c) return;
        const txt = `TGCIS Parent & Student Portal\nStudent: ${stu.fullName} (${stu.admissionNo || ''})\nPortal: ${origin}/login?tab=parent\nUsername: ${c.username}\nPassword: ${c.password || '—'}`;
        navigator.clipboard?.writeText(txt).then(() => UIComponents.showToast('Login details copied!', 'success'));
      }));

      wrap.querySelectorAll('.btn-pc-wa').forEach(btn => btn.addEventListener('click', () => {
        const stu = students.find(x => x.id === btn.dataset.id);
        const c = map.get(btn.dataset.id);
        if (!stu || !c) return;
        const phone = String(stu.guardianPhone || stu.phone || '').replace(/\D/g, '');
        const waPhone = phone.length === 10 ? `91${phone}` : phone;
        const msg = `Assalamu Alaikum,\n\n*TGCIS Parent & Student Portal Login*\nStudent: *${stu.fullName}* (${stu.admissionNo || ''})\nPortal Link: ${origin}/login?tab=parent\nUsername: *${c.username}*\nPassword: *${c.password || ''}*\n\nView attendance, fees, receipts, gate passes & marks.\n— Thaiba Garden College of Integrated Studies`;
        window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
      }));

      wrap.querySelector('#btn-pc-export-csv')?.addEventListener('click', () => {
        const pool = selectedIds.size ? students.filter(s => selectedIds.has(s.id)) : students;
        const rows = pool.map(s => {
          const c = map.get(s.id);
          return [s.admissionNo || '', s.fullName || '', s.level || '', s.guardianName || '', s.guardianPhone || '', c?.username || '', c?.password || '', `${origin}/login?tab=parent`];
        });
        downloadCsv(`TGCIS_Portal_Credentials_${new Date().toISOString().slice(0, 10)}.csv`, [['Reg ID', 'Student Name', 'Level', 'Guardian', 'Phone', 'Username', 'Password', 'Portal URL'], ...rows]);
        UIComponents.showToast(`Exported ${pool.length} row(s) to CSV.`, 'success');
      });

      wrap.querySelector('#btn-pc-print-pdf')?.addEventListener('click', () => {
        const pool = selectedIds.size
          ? students.filter(s => selectedIds.has(s.id) && map.has(s.id))
          : students.filter(s => map.has(s.id));
        if (!pool.length) { UIComponents.showToast('Issue credentials first before printing slips.', 'warning'); return; }
        const html = `
          <div style="font-family:'Anek Malayalam',sans-serif; color:#0f172a; padding:10px;">
            ${renderPdfWatermarkImg()}
            ${renderPdfBrandHeader({ badge: 'Portal Login Slips', refNo: `CREDS-${new Date().toISOString().slice(0, 10)}`, date: formatDateDDMMYYYY(new Date()), docTitle: 'Parent & Student Portal Credentials', docSubtitle: `${pool.length} Student Login Slip(s) • Portal: ${origin}/login?tab=parent` })}
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; position:relative; z-index:1;">
              ${pool.map(s => {
                const c = map.get(s.id);
                return `
                  <div style="border:1.5px dashed #1A659F; border-radius:10px; padding:10px 12px; background:#f8fafc; break-inside:avoid; font-size:11px;">
                    <div style="font-weight:800; color:#0b2239; font-size:12px;">${esc(s.fullName)}</div>
                    <div style="color:#64748b; margin-bottom:6px;">${esc(s.admissionNo || '')} • ${esc(s.level || '')}</div>
                    <div><strong>Portal:</strong> ${esc(origin)}/login?tab=parent</div>
                    <div><strong>Username:</strong> <span style="font-family:monospace; font-weight:800; color:#1A659F;">${esc(c.username)}</span></div>
                    <div><strong>Password:</strong> <span style="font-family:monospace; font-weight:800;">${esc(c.password || '—')}</span></div>
                  </div>
                `;
              }).join('')}
            </div>
            ${renderPdfMiniFooter({ refNo: 'TGCIS-CREDS', note: 'Keep login credentials confidential • TGCIS', marginTop: '14px' })}
          </div>
        `;
        exportPdf('Parent & Student Portal Credentials', html, { filename: `Portal_Credentials_${new Date().toISOString().slice(0, 10)}`, category: 'RPT', showHeader: false, showFooter: false });
      });

      UIComponents.refreshIcons();
    };

    UIComponents.openModal({
      title: 'Parent & Student Portals & Login Credentials',
      maxWidth: '1040px',
      bodyHtml: `<div id="pc-hub-body" style="font-family:'Anek Malayalam',sans-serif;">Loading…</div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`
    });
    renderBody();
  }

  /* ================================================================== */
  /* Reusable Extended Student Fields (Identity, Address, Family, Bank) */
  /* ================================================================== */
  static buildExtendedStudentFieldsHtml(prefix = 'ed', s = {}) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const blood = s.bloodGroup || s.blood_group || '';
    const rel = s.guardianRelation || s.guardian_relation || 'Father';
    const waSame = s.whatsappSame !== false && s.whatsapp_same !== false;
    const stateVal = s.state || '';
    const distVal = s.district || '';
    const pinVal = s.pinCode || s.pin_code || s.pin || '';
    const hdrStyle = 'grid-column:1/-1; font-size:0.74rem; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.06em; padding:8px 0 4px; border-bottom:1.5px solid #dbeafe; margin-top:6px;';

    return `
      <!-- Section: Identity & Contact -->
      <div style="${hdrStyle}">Identity &amp; Additional Contact</div>
      <div class="form-group">
        <label class="form-label">Blood Group</label>
        <select class="form-select" id="${prefix}-blood">
          <option value="">-- Select Blood Group --</option>
          ${BLOOD_GROUPS.map(bg => `<option value="${bg}" ${blood === bg ? 'selected' : ''}>${bg}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Aadhaar Number (12 Digits)</label>
        <input class="form-input font-mono" id="${prefix}-aadhaar" value="${esc(s.aadhaar || '')}" maxlength="14" placeholder="XXXX XXXX XXXX">
      </div>
      <div class="form-group">
        <label class="form-label">Email Address</label>
        <input type="email" class="form-input" id="${prefix}-email" value="${esc(s.email || '')}" placeholder="student@email.com">
      </div>
      <div class="form-group">
        <label class="form-label">Alternative Number</label>
        <input class="form-input font-mono" id="${prefix}-alt-phone" value="${esc(s.altPhone || s.alt_phone || '')}" placeholder="Optional backup mobile">
      </div>
      <div class="form-group" style="grid-column:1/-1;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">
          <label class="form-label" style="margin:0;">WhatsApp Number</label>
          <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.78rem; font-weight:700; color:#059669; cursor:pointer;">
            <input type="checkbox" id="${prefix}-wa-same" ${waSame ? 'checked' : ''} style="width:15px; height:15px; accent-color:#059669;">
            <span>Same as primary phone</span>
          </label>
        </div>
        <input class="form-input font-mono" id="${prefix}-wa-phone" value="${esc(s.whatsappPhone || s.whatsapp_phone || (waSame ? (s.guardianPhone || '') : ''))}" placeholder="10-digit WhatsApp mobile" ${waSame ? 'readonly style="background:#f1f5f9;"' : ''}>
      </div>

      <!-- Section: Family & Guardian -->
      <div style="${hdrStyle}">Family &amp; Guardian Details</div>
      <div class="form-group">
        <label class="form-label">Father's Name</label>
        <input class="form-input" id="${prefix}-father" value="${esc(s.fatherName || s.father_name || '')}" placeholder="FATHER'S FULL NAME" style="text-transform:uppercase;">
      </div>
      <div class="form-group">
        <label class="form-label">Mother's Name</label>
        <input class="form-input" id="${prefix}-mother" value="${esc(s.motherName || s.mother_name || '')}" placeholder="MOTHER'S FULL NAME" style="text-transform:uppercase;">
      </div>
      <div class="form-group">
        <label class="form-label">Guardian Relation</label>
        <select class="form-select" id="${prefix}-guard-rel">
          <option value="Father" ${rel === 'Father' ? 'selected' : ''}>Father (Auto-fills Father's Name)</option>
          <option value="Mother" ${rel === 'Mother' ? 'selected' : ''}>Mother (Auto-fills Mother's Name)</option>
          <option value="Other" ${rel === 'Other' ? 'selected' : ''}>Other Guardian</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Guardian Name <span style="color:#EF4444;">*</span></label>
        <input class="form-input" id="${prefix}-guardian" value="${esc(s.guardianName || s.parentName || '')}" placeholder="GUARDIAN FULL NAME" style="text-transform:uppercase;">
      </div>

      <!-- Section: Detailed Address with Auto PIN Code Fetch -->
      <div style="${hdrStyle}">Detailed Address (Auto-Fetch by PIN Code)</div>
      <div class="form-group">
        <label class="form-label">PIN Code (6 Digits)</label>
        <input class="form-input font-mono" id="${prefix}-pin" value="${esc(pinVal)}" maxlength="6" placeholder="e.g. 733127">
        <div id="${prefix}-pin-status" style="font-size:0.71rem; color:#64748b; margin-top:3px;">Enter 6-digit PIN to auto-fill State &amp; District.</div>
      </div>
      <div class="form-group">
        <label class="form-label">State</label>
        <select class="form-select" id="${prefix}-state">${buildStateOptionsHtml(stateVal)}</select>
      </div>
      <div class="form-group">
        <label class="form-label">District</label>
        <select class="form-select" id="${prefix}-district">${buildDistrictOptionsHtml(stateVal, distVal)}</select>
      </div>
      <div class="form-group" style="grid-column:1/-1;">
        <label class="form-label">Detailed Address (House / Village / PO / PS)</label>
        <textarea class="form-textarea" id="${prefix}-address" rows="2" placeholder="Full residential address" style="text-transform:uppercase;">${esc(s.address || '')}</textarea>
      </div>

      <!-- Section: Previous Education -->
      <div style="${hdrStyle}">Previous Education</div>
      <div class="form-group">
        <label class="form-label">Previous School</label>
        <input class="form-input" id="${prefix}-prev-school" value="${esc(s.previousSchool || s.previous_school || '')}" placeholder="PREVIOUS SCHOOL NAME" style="text-transform:uppercase;">
      </div>
      <div class="form-group">
        <label class="form-label">Previous Madrassa</label>
        <input class="form-input" id="${prefix}-prev-madrassa" value="${esc(s.previousMadrassa || s.previous_madrassa || '')}" placeholder="PREVIOUS MADRASSA NAME" style="text-transform:uppercase;">
      </div>

      <!-- Section: Bank Account Details with Auto IFSC Lookup -->
      <div style="${hdrStyle}">Bank Account Details (Auto-Fetch by IFSC)</div>
      <div class="form-group">
        <label class="form-label">Bank A/C Number</label>
        <input class="form-input font-mono" id="${prefix}-bank-ac" value="${esc(s.bankAccountNo || s.bank_account_no || '')}" placeholder="Account Number">
      </div>
      <div class="form-group">
        <label class="form-label">IFSC Code</label>
        <input class="form-input font-mono" id="${prefix}-bank-ifsc" value="${esc(s.bankIfsc || s.bank_ifsc || '')}" maxlength="11" placeholder="e.g. SBIN0001234" style="text-transform:uppercase;">
        <div id="${prefix}-ifsc-status" style="font-size:0.71rem; color:#64748b; margin-top:3px;">Enter 11-char IFSC to auto-fill Bank &amp; Branch.</div>
      </div>
      <div class="form-group">
        <label class="form-label">Bank Name</label>
        <input class="form-input" id="${prefix}-bank-name" value="${esc(s.bankName || s.bank_name || '')}" placeholder="BANK NAME" style="text-transform:uppercase;">
      </div>
      <div class="form-group">
        <label class="form-label">Branch</label>
        <input class="form-input" id="${prefix}-bank-branch" value="${esc(s.bankBranch || s.bank_branch || '')}" placeholder="BRANCH NAME" style="text-transform:uppercase;">
      </div>
    `;
  }

  static bindExtendedStudentFieldLogic(prefix = 'ed', primaryPhoneId = 'ed-phone') {
    const fatherEl = document.getElementById(`${prefix}-father`);
    const motherEl = document.getElementById(`${prefix}-mother`);
    const relEl = document.getElementById(`${prefix}-guard-rel`);
    const guardEl = document.getElementById(`${prefix}-guardian`);
    const phoneEl = document.getElementById(primaryPhoneId);
    const waSameEl = document.getElementById(`${prefix}-wa-same`);
    const waEl = document.getElementById(`${prefix}-wa-phone`);
    const stateEl = document.getElementById(`${prefix}-state`);
    const distEl = document.getElementById(`${prefix}-district`);
    const pinEl = document.getElementById(`${prefix}-pin`);
    const pinSt = document.getElementById(`${prefix}-pin-status`);
    const ifscEl = document.getElementById(`${prefix}-bank-ifsc`);
    const ifscSt = document.getElementById(`${prefix}-ifsc-status`);
    const bankNameEl = document.getElementById(`${prefix}-bank-name`);
    const bankBranchEl = document.getElementById(`${prefix}-bank-branch`);

    // Auto-fetch Guardian Name from Father / Mother based on Guardian Relation
    const syncGuardian = () => {
      const r = relEl?.value || 'Other';
      if (r === 'Father' && fatherEl && guardEl) guardEl.value = fatherEl.value.toUpperCase();
      else if (r === 'Mother' && motherEl && guardEl) guardEl.value = motherEl.value.toUpperCase();
    };
    relEl?.addEventListener('change', syncGuardian);
    fatherEl?.addEventListener('input', () => { if (relEl?.value === 'Father') syncGuardian(); });
    motherEl?.addEventListener('input', () => { if (relEl?.value === 'Mother') syncGuardian(); });

    // WhatsApp same-as-primary toggle
    const syncWa = () => {
      if (!waEl || !waSameEl) return;
      if (waSameEl.checked) {
        waEl.value = phoneEl?.value || '';
        waEl.readOnly = true;
        waEl.style.background = '#f1f5f9';
      } else {
        waEl.readOnly = false;
        waEl.style.background = '';
      }
    };
    waSameEl?.addEventListener('change', syncWa);
    phoneEl?.addEventListener('input', () => { if (waSameEl?.checked) syncWa(); });

    // State -> District cascading dropdown
    stateEl?.addEventListener('change', () => {
      if (distEl) distEl.innerHTML = buildDistrictOptionsHtml(stateEl.value, '');
    });

    // PIN Code -> Auto-fetch State & District
    let pinTimer = null;
    pinEl?.addEventListener('input', () => {
      const clean = pinEl.value.replace(/\D/g, '').slice(0, 6);
      pinEl.value = clean;
      clearTimeout(pinTimer);
      if (clean.length !== 6) {
        if (pinSt) { pinSt.textContent = 'Enter 6-digit PIN to auto-fill State & District.'; pinSt.style.color = '#64748b'; }
        return;
      }
      if (pinSt) { pinSt.textContent = 'Looking up PIN code…'; pinSt.style.color = '#1A659F'; }
      pinTimer = setTimeout(async () => {
        const info = await fetchPinDetails(clean);
        if (!info) {
          if (pinSt) { pinSt.textContent = 'PIN not found online — select State & District manually.'; pinSt.style.color = '#d97706'; }
          return;
        }
        if (stateEl && info.state) {
          const match = Array.from(stateEl.options).find(o => o.value.toLowerCase() === info.state.toLowerCase());
          if (match) stateEl.value = match.value;
        }
        if (distEl) distEl.innerHTML = buildDistrictOptionsHtml(stateEl?.value || info.state, info.district);
        if (pinSt) { pinSt.textContent = `Auto-filled: ${info.postOffice ? info.postOffice + ', ' : ''}${info.district}, ${info.state}`; pinSt.style.color = '#059669'; }
      }, 280);
    });

    // IFSC -> Auto-fetch Bank Name & Branch
    let ifscTimer = null;
    ifscEl?.addEventListener('input', () => {
      const code = ifscEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
      ifscEl.value = code;
      clearTimeout(ifscTimer);
      if (code.length !== 11) {
        if (ifscSt) { ifscSt.textContent = 'Enter 11-char IFSC to auto-fill Bank & Branch.'; ifscSt.style.color = '#64748b'; }
        return;
      }
      if (ifscSt) { ifscSt.textContent = 'Looking up IFSC…'; ifscSt.style.color = '#1A659F'; }
      ifscTimer = setTimeout(async () => {
        const info = await fetchIfscDetails(code);
        if (!info) {
          if (ifscSt) { ifscSt.textContent = 'IFSC not found — enter Bank & Branch manually.'; ifscSt.style.color = '#d97706'; }
          return;
        }
        if (bankNameEl) bankNameEl.value = info.bankName.toUpperCase();
        if (bankBranchEl) bankBranchEl.value = info.branch.toUpperCase();
        if (ifscSt) { ifscSt.textContent = `Auto-filled: ${info.bankName} — ${info.branch}`; ifscSt.style.color = '#059669'; }
      }, 280);
    });
  }

  static readExtendedStudentFields(prefix = 'ed', primaryPhone = '') {
    const val = (id) => (document.getElementById(`${prefix}-${id}`)?.value || '').trim();
    const up = (id) => val(id).toUpperCase() || null;
    const waSame = Boolean(document.getElementById(`${prefix}-wa-same`)?.checked);
    const fatherName = up('father');
    const motherName = up('mother');
    const guardianRelation = val('guard-rel') || 'Father';
    let guardianName = up('guardian');
    if (!guardianName) {
      if (guardianRelation === 'Father') guardianName = fatherName;
      else if (guardianRelation === 'Mother') guardianName = motherName;
    }
    return {
      bloodGroup: val('blood') || null,
      aadhaar: val('aadhaar').replace(/\D/g, '').slice(0, 12) || null,
      email: val('email').toLowerCase() || null,
      altPhone: val('alt-phone') || null,
      whatsappSame: waSame,
      whatsappPhone: (waSame ? primaryPhone : val('wa-phone')) || null,
      fatherName,
      motherName,
      guardianRelation,
      guardianName: guardianName || null,
      pinCode: val('pin').replace(/\D/g, '').slice(0, 6) || null,
      state: val('state') || null,
      district: val('district') || null,
      address: up('address'),
      previousSchool: up('prev-school'),
      previousMadrassa: up('prev-madrassa'),
      bankAccountNo: val('bank-ac') || null,
      bankIfsc: up('bank-ifsc'),
      bankName: up('bank-name'),
      bankBranch: up('bank-branch')
    };
  }

  static buildStudentDocsHtml(prefix = 'prof', docs = {}) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const attachedCount = STUDENT_DOC_SLOTS.filter((sl) => Boolean(docs[sl.key]?.url || docs[sl.key]?.dataUrl)).length;
    return `
      <div style="margin-top:14px; padding:12px 14px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
          <div style="font-size:0.72rem; font-weight:800; color:#1A659F; letter-spacing:0.05em; text-transform:uppercase; display:flex; align-items:center; gap:6px;">
            <i data-lucide="folder-open" style="width:14px;height:14px;"></i> Student Documents
          </div>
          <span id="${prefix}-docs-count" class="badge ${attachedCount > 0 ? 'badge-success' : 'badge-secondary'}" style="font-size:0.68rem;">${attachedCount}/${STUDENT_DOC_SLOTS.length} Attached</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 270px), 1fr)); gap:8px;">
          ${STUDENT_DOC_SLOTS.map((sl) => {
            const d = docs[sl.key];
            const hasD = Boolean(d?.url || d?.dataUrl);
            return `
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; background:#ffffff; border:1px solid #cbd5e1; border-radius:10px;">
                <div style="min-width:0; flex:1;">
                  <div style="font-size:0.8rem; font-weight:700; color:#0f172a;">${esc(sl.label)}</div>
                  <div id="${prefix}-doc-st-${sl.key}" style="font-size:0.71rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:${hasD ? '#059669' : '#64748b'};">${hasD ? `Attached (${esc(d.name || 'file')})` : 'Not uploaded'}</div>
                </div>
                <div style="display:flex; gap:4px; align-items:center; flex-shrink:0;">
                  <button type="button" class="btn btn-secondary btn-sm ${prefix}-doc-open" data-key="${sl.key}" title="Open ${esc(sl.label)}" style="display:${hasD ? 'inline-flex' : 'none'}; padding:4px 7px; font-size:0.72rem;">Open</button>
                  <button type="button" class="btn btn-secondary btn-sm ${prefix}-doc-dl" data-key="${sl.key}" title="Download ${esc(sl.label)}" style="display:${hasD ? 'inline-flex' : 'none'}; padding:4px 6px; color:#1A659F; border-color:#bfdbfe;"><i data-lucide="download" style="width:13px;height:13px;"></i></button>
                  <label class="btn btn-secondary btn-sm" style="cursor:pointer; margin:0; padding:4px 8px; font-size:0.72rem;" title="Upload or replace ${esc(sl.label)}">
                    <span class="${prefix}-doc-lbl" data-key="${sl.key}">${hasD ? 'Replace' : 'Upload'}</span>
                    <input type="file" class="${prefix}-doc-inp" data-key="${sl.key}" accept="image/*,application/pdf" style="display:none;">
                  </label>
                  <button type="button" class="btn btn-secondary btn-sm ${prefix}-doc-del" data-key="${sl.key}" title="Delete ${esc(sl.label)}" style="display:${hasD ? 'inline-flex' : 'none'}; padding:4px 6px; color:#dc2626;"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  static bindStudentDocsLogic(prefix = 'prof', docs = {}, { getFolder = () => 'STU', onChange = null } = {}) {
    const refreshBadge = () => {
      const cnt = STUDENT_DOC_SLOTS.filter((sl) => Boolean(docs[sl.key]?.url || docs[sl.key]?.dataUrl)).length;
      const badge = document.getElementById(`${prefix}-docs-count`);
      if (badge) {
        badge.textContent = `${cnt}/${STUDENT_DOC_SLOTS.length} Attached`;
        badge.className = `badge ${cnt > 0 ? 'badge-success' : 'badge-secondary'}`;
      }
    };
    const readFile = (file) => new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(file);
    });

    document.querySelectorAll(`.${prefix}-doc-open`).forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await mediaService.openDocument(docs[btn.dataset.key]);
        } catch (err) {
          UIComponents.showToast(err.message || 'Unable to open document.', 'warning');
        }
      });
    });

    document.querySelectorAll(`.${prefix}-doc-dl`).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.key;
        const folder = String(getFolder() || 'STU').replace(/[^a-zA-Z0-9_-]+/g, '_');
        try {
          await mediaService.downloadDocument(docs[key], `TGCIS_${folder}_${key}`);
        } catch (err) {
          UIComponents.showToast(err.message || 'Unable to download document.', 'warning');
        }
      });
    });

    document.querySelectorAll(`.${prefix}-doc-inp`).forEach((inp) => {
      inp.addEventListener('change', async () => {
        const file = inp.files && inp.files[0];
        if (!file) return;
        const key = inp.dataset.key;
        const stEl = document.getElementById(`${prefix}-doc-st-${key}`);
        if (stEl) { stEl.style.color = '#1A659F'; stEl.textContent = 'Uploading...'; }
        try {
          const dataUrl = await readFile(file);
          const folder = String(getFolder() || 'STU');
          const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
          const up = await mediaService.uploadDocument({
            dataUrl,
            mimeType: file.type,
            folder,
            fileName: `${key}.${ext}`
          });
          docs[key] = {
            name: file.name,
            type: up.mimeType || file.type,
            url: up.url,
            dataUrl: up.provider === 'drive-proxy' ? null : up.dataUrl,
            fileId: up.fileId || null,
            provider: up.provider,
            isPrivate: true,
            uploadedAt: new Date().toISOString()
          };
          if (stEl) {
            stEl.style.color = '#059669';
            stEl.textContent = up.provider === 'drive-proxy' ? `Saved to Drive (${file.name})` : `Attached (${file.name})`;
          }
          document.querySelector(`.${prefix}-doc-open[data-key="${key}"]`)?.style.setProperty('display', 'inline-flex');
          document.querySelector(`.${prefix}-doc-dl[data-key="${key}"]`)?.style.setProperty('display', 'inline-flex');
          document.querySelector(`.${prefix}-doc-del[data-key="${key}"]`)?.style.setProperty('display', 'inline-flex');
          const lbl = document.querySelector(`.${prefix}-doc-lbl[data-key="${key}"]`);
          if (lbl) lbl.textContent = 'Replace';
          refreshBadge();
          if (onChange) await onChange(docs);
          UIComponents.showToast(`${file.name} uploaded.`, 'success');
        } catch (err) {
          if (stEl) { stEl.style.color = '#dc2626'; stEl.textContent = 'Upload failed'; }
          UIComponents.showToast('Document upload failed: ' + (err.message || err), 'danger');
        } finally {
          inp.value = '';
        }
      });
    });

    document.querySelectorAll(`.${prefix}-doc-del`).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.key;
        const sl = STUDENT_DOC_SLOTS.find((x) => x.key === key);
        const ok = await UIComponents.confirm({
          title: `Delete ${sl?.label || 'Document'}?`,
          message: `Remove the uploaded ${sl?.label || 'document'} from this student record?`,
          confirmText: 'Delete Document',
          icon: 'trash-2'
        });
        if (!ok) return;
        delete docs[key];
        const stEl = document.getElementById(`${prefix}-doc-st-${key}`);
        if (stEl) { stEl.style.color = '#64748b'; stEl.textContent = 'Not uploaded'; }
        document.querySelector(`.${prefix}-doc-open[data-key="${key}"]`)?.style.setProperty('display', 'none');
        document.querySelector(`.${prefix}-doc-dl[data-key="${key}"]`)?.style.setProperty('display', 'none');
        btn.style.display = 'none';
        const lbl = document.querySelector(`.${prefix}-doc-lbl[data-key="${key}"]`);
        if (lbl) lbl.textContent = 'Upload';
        refreshBadge();
        if (onChange) await onChange(docs);
        UIComponents.showToast(`${sl?.label || 'Document'} removed.`, 'info');
      });
    });
    UIComponents.refreshIcons();
  }

  /**
   * Post-Exam Level Promotion Wizard:
   * Promotes existing students cleanly (Level 1 -> Level 2 -> ... -> Level 8 -> Graduated),
   * while skipping newly enrolled CIS27#### intake students by default so they remain in Level 1.
   */
  /**
   * Custom Selectable Student 360° Report Builder (PDF + CSV)
   * Lets staff choose exact sections & date range before exporting.
   */
  static openStudentReportBuilderModal(ctx) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const s = ctx.student || {};
    const docsObj = ctx.profileDocs || s.documents || {};
    const uploadedDocCount = STUDENT_DOC_SLOTS.filter((sl) => {
      const d = docsObj[sl.key];
      return Boolean(d && (d.url || d.dataUrl || d.fileId || d.driveUrl || typeof d === 'string'));
    }).length;

    const opts = [
      { key: 'personal', label: 'Personal, Family, Address, Health & Bank Details', sub: 'All profile fields, photo, biometrics & dormitory' },
      { key: 'attendance', label: `All Attendance Logs with Date & Time (${ctx.attTotal})`, sub: `${ctx.attPct !== null ? `${ctx.attPct}% attendance` : 'No logs'} • Regular + General sessions` },
      { key: 'leaves', label: `Leave & Gate Pass History with Times (${ctx.stuLeaves.length})`, sub: 'Dates, gate pass no., issued & return timestamps' },
      { key: 'sickbay', label: `Sickbay & Health Logs with Times (${ctx.stuSick.length})`, sub: 'Reasons, care notes, marked & recovery times' },
      { key: 'marks', label: `Exam Marks & Quran / Hifz Evaluations (${ctx.stuMarks.length + ctx.stuQuran.length})`, sub: `${ctx.marksPct !== null ? `${ctx.marksPct}% avg` : 'No marks'} • Written + Oral Viva` },
      { key: 'finance', label: `Fees, Exam Fees & Pocket Money (${ctx.stuInvoices.length + ctx.stuExamFees.length + ctx.stuPocket.length})`, sub: `Fees paid ₹${ctx.feePaid.toLocaleString('en-IN')} • Wallet ₹${ctx.pocketBal.toLocaleString('en-IN')}` },
      { key: 'merits', label: 'Merits & Disciplinary Notes', sub: 'Positive badges & behavioral remarks (if recorded)' },
      { key: 'documents', label: `Attached Student Documents (${uploadedDocCount}/${STUDENT_DOC_SLOTS.length})`, sub: 'Embeds uploaded images as full A4 appendix pages' }
    ];

    UIComponents.openModal({
      title: `Download Complete Report — ${esc(s.fullName || 'Student')}`,
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="regno-modal-banner">
            Choose exactly which sections to include in the printable <strong>A4 Report PDF</strong> (or CSV export) for <strong>${esc(s.fullName || 'Student')}</strong> (${esc(s.admissionNo || 'PENDING')}).
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <span style="font-size:0.78rem; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">Select Data Sections</span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-secondary btn-sm" id="srpt-select-all">Select All</button>
              <button type="button" class="btn btn-secondary btn-sm" id="srpt-clear-all">Clear All</button>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:8px;">
            ${opts.map((o) => `
              <label style="display:flex; align-items:flex-start; gap:9px; padding:9px 11px; border:1px solid var(--border-color); border-radius:10px; background:var(--bg-subtle, #f8fafc); cursor:pointer;">
                <input type="checkbox" class="srpt-chk" value="${o.key}" checked style="width:16px; height:16px; margin-top:2px; flex-shrink:0;">
                <div style="min-width:0;">
                  <div style="font-size:0.83rem; font-weight:700; color:var(--text-primary); line-height:1.25;">${esc(o.label)}</div>
                  <div style="font-size:0.72rem; color:var(--text-muted); margin-top:2px;">${esc(o.sub)}</div>
                </div>
              </label>`).join('')}
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px; padding:10px 12px; border:1px dashed var(--border-color); border-radius:10px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:0.74rem;">Filter Logs From Date (Optional)</label>
              <input type="date" class="form-input" id="srpt-from">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-size:0.74rem;">Filter Logs To Date (Optional)</label>
              <input type="date" class="form-input" id="srpt-to">
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-secondary" id="btn-srpt-csv"><i data-lucide="download"></i> Export CSV</button>
        <button type="button" class="btn btn-primary" id="btn-srpt-pdf"><i data-lucide="file-down"></i> Generate A4 PDF</button>
      `,
      maxWidth: '720px'
    });
    UIComponents.refreshIcons();
    UIComponents.enhanceAllDatePickers();

    document.getElementById('srpt-select-all')?.addEventListener('click', () => {
      document.querySelectorAll('.srpt-chk').forEach((c) => { c.checked = true; });
    });
    document.getElementById('srpt-clear-all')?.addEventListener('click', () => {
      document.querySelectorAll('.srpt-chk').forEach((c) => { c.checked = false; });
    });

    const getOpts = () => {
      const picked = new Set(Array.from(document.querySelectorAll('.srpt-chk:checked')).map((c) => c.value));
      const from = (document.getElementById('srpt-from')?.value || '').trim();
      const to = (document.getElementById('srpt-to')?.value || '').trim();
      return { picked, from, to };
    };
    const inRange = (dStr, from, to) => {
      const d = String(dStr || '').slice(0, 10);
      if (!d) return !from && !to;
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    };

    document.getElementById('btn-srpt-csv')?.addEventListener('click', async () => {
      const { picked, from, to } = getOpts();
      if (!picked.size) { UIComponents.showToast('Select at least one section.', 'warning'); return; }
      const rows = [['Section', 'Date', 'Time', 'Title / Subject', 'Status / Value', 'Details / Recorded By']];
      if (picked.has('personal')) {
        rows.push(['Profile', '', '', 'Full Name / Reg ID', `${s.fullName || ''} (${s.admissionNo || ''})`, `${s.level || ''} • ${s.grade || ''} • DOB: ${s.dob ? formatDateDDMMYYYY(s.dob) : ''}`]);
        rows.push(['Profile', '', '', 'Parents / Guardian', `F: ${s.fatherName || ''} | M: ${s.motherName || ''}`, `G: ${s.guardianName || ''} (${s.guardianRelation || ''}) • ${s.guardianPhone || ''}`]);
        rows.push(['Profile', '', '', 'Address', s.address || '', `${s.district || ''}, ${s.state || ''} - ${s.pinCode || ''}`]);
        rows.push(['Profile', '', '', 'Bank', s.bankAccountNo || '', `${s.bankIfsc || ''} • ${s.bankName || ''} • ${s.bankBranch || ''}`]);
      }
      if (picked.has('attendance')) {
        ctx.attLogs.filter((l) => inRange(l.date, from, to)).forEach((l) => {
          rows.push(['Attendance', l.date ? formatDateDDMMYYYY(l.date) : '', l.time || '', l.label || '', l.status, [l.method, l.location, l.takenBy, l.remarks].filter(Boolean).join(' | ')]);
        });
      }
      if (picked.has('leaves')) {
        ctx.stuLeaves.filter((l) => inRange(l.fromDate, from, to)).forEach((l) => {
          rows.push(['Leave', `${l.fromDate ? formatDateDDMMYYYY(l.fromDate) : ''} to ${l.toDate ? formatDateDDMMYYYY(l.toDate) : ''}`, l.issuedAt ? formatDateTime12h(l.issuedAt) : '', `${l.leaveType || 'Leave'} (${l.gatePassNo || ''})`, l.actualReturn ? `Returned (${formatDateTime12h(l.actualReturn)})` : (l.status || ''), l.reason || '']);
        });
      }
      if (picked.has('sickbay')) {
        ctx.stuSick.filter((sk) => inRange(String(sk.markedAt || sk.createdAt || '').slice(0, 10), from, to)).forEach((sk) => {
          rows.push(['Sickbay', sk.markedAt ? formatDateDDMMYYYY(sk.markedAt) : '', sk.markedAt ? formatDateTime12h(sk.markedAt) : '', sk.reason || '', sk.status || '', [sk.notes, sk.recoveredAt ? `Recovered: ${formatDateTime12h(sk.recoveredAt)}` : ''].filter(Boolean).join(' | ')]);
        });
      }
      if (picked.has('marks')) {
        ctx.stuMarks.filter((m) => inRange(m.examDate, from, to)).forEach((m) => {
          rows.push(['Exam Marks', m.examDate ? formatDateDDMMYYYY(m.examDate) : '', '', `${m.subject || ''} (${m.term || ''})`, m.isAbsent ? 'ABSENT' : `${m.marksObtained ?? 0}/${m.maxMarks ?? 100}`, m.grade || m.result || '']);
        });
        ctx.stuQuran.forEach((q) => {
          rows.push(['Quran Exam', q.completedAt ? formatDateDDMMYYYY(q.completedAt) : '', q.completedAt ? formatDateTime12h(q.completedAt) : '', q.term || 'Quran & Hifz', q.status === 'absent' ? 'ABSENT' : `${q.totalMarks ?? 0}/${q.totalMax ?? 100}`, `Rec: ${q.recitationMarks ?? ''}, Hifz: ${q.hifzMarks ?? ''}, ${q.remarks || ''}`]);
        });
      }
      if (picked.has('finance')) {
        ctx.stuInvoices.forEach((i) => rows.push(['Fee Invoice', i.createdAt ? formatDateDDMMYYYY(i.createdAt) : '', '', i.term || i.invoiceNo || '', `Paid ₹${i.paid || 0} / ₹${i.amount || 0}`, `Balance ₹${Math.max(0, (i.amount || 0) - (i.paid || 0))}`]));
        ctx.stuExamFees.forEach((f) => rows.push(['Exam Fee', f.paidAt ? formatDateDDMMYYYY(f.paidAt) : '', f.paidAt ? formatDateTime12h(f.paidAt) : '', f.term || '', `₹${f.amount || 0}`, `${f.mode || ''} • ${f.receiptNo || ''}`]));
        ctx.stuPocket.filter((t) => inRange(t.txDate, from, to)).forEach((t) => rows.push(['Pocket Money', t.txDate ? formatDateDDMMYYYY(t.txDate) : '', t.createdAt ? formatDateTime12h(t.createdAt) : '', `${t.txType || ''} - ${t.category || ''}`, `₹${t.amount || 0}`, t.remarks || '']));
      }
      if (picked.has('merits')) {
        try {
          const allM = await dbService.select('student_merits').catch(() => []);
          (allM || []).filter((m) => (s.id && m.studentId === s.id) || (s.admissionNo && m.admissionNo === s.admissionNo))
            .filter((m) => inRange(m.date, from, to))
            .forEach((m) => rows.push(['Merit / Conduct', m.date ? formatDateDDMMYYYY(m.date) : '', '', `${m.type || ''} - ${m.category || ''}`, `${m.points ?? ''}`, m.reason || '']));
        } catch (_) {}
      }
      if (picked.has('documents')) {
        STUDENT_DOC_SLOTS.forEach((sl) => {
          const entry = docsObj[sl.key];
          if (!entry) return;
          const name = typeof entry === 'object' ? (entry.fileName || entry.name || sl.label) : sl.label;
          const src = typeof entry === 'string' ? (entry.startsWith('data:') ? 'Inline Image' : entry) : (entry.driveUrl || entry.url || (entry.dataUrl ? 'Inline File' : ''));
          rows.push(['Document', entry?.uploadedAt ? formatDateDDMMYYYY(entry.uploadedAt) : '', entry?.uploadedAt ? formatTime12h(entry.uploadedAt) : '', sl.label, 'Uploaded', `${name}${src ? ` | ${src}` : ''}`]);
        });
      }
      const safeId = (s.admissionNo || s.fullName || 'Student').replace(/[^a-z0-9]+/gi, '_');
      downloadCsv(`TGCIS_StudentReport_${safeId}_${new Date().toISOString().slice(0, 10)}.csv`, rows);
      UIComponents.showToast('Student report exported to CSV.', 'success');
    });

    document.getElementById('btn-srpt-pdf')?.addEventListener('click', async () => {
      const { picked, from, to } = getOpts();
      if (!picked.size) { UIComponents.showToast('Select at least one section.', 'warning'); return; }
      const btn = document.getElementById('btn-srpt-pdf');
      if (btn) { btn.disabled = true; btn.textContent = 'Building PDF...'; }

      let merits = [];
      if (picked.has('merits')) {
        try {
          const allM = await dbService.select('student_merits').catch(() => []);
          merits = (allM || []).filter((m) => (s.id && m.studentId === s.id) || (s.admissionNo && m.admissionNo === s.admissionNo));
        } catch (_) {}
      }

      const secHdr = (t) => `<div style="background:#0b2239; color:#ffffff; font-size:10.5px; font-weight:800; letter-spacing:0.05em; text-transform:uppercase; padding:5px 9px; margin:12px 0 5px; border-radius:4px; -webkit-print-color-adjust:exact; print-color-adjust:exact;">${t}</div>`;
      const th = 'border:1px solid #94a3b8; padding:4.5px 6px; font-size:9px; font-weight:800; background:#eef5fa; color:#0b2239; text-align:left;';
      const td = 'border:1px solid #cbd5e1; padding:4px 6px; font-size:9px; color:#0f172a; vertical-align:top;';
      const tdL = 'border:1px solid #cbd5e1; padding:4px 6px; font-size:9px; font-weight:700; color:#334155; background:#f8fafc; width:20%;';
      const rangeNote = (from || to) ? ` (${from ? formatDateDDMMYYYY(from) : 'Start'} to ${to ? formatDateDDMMYYYY(to) : 'Today'})` : '';

      let sectionsHtml = '';

      if (picked.has('personal')) {
        sectionsHtml += `
          ${secHdr('1. Student Profile, Family, Address & Bank Details')}
          <table style="width:100%; border-collapse:collapse; margin-bottom:6px;">
            <tr>
              <td style="${tdL}">Full Name</td><td style="${td}; width:30%;"><strong>${esc(String(s.fullName || '—').toUpperCase())}</strong></td>
              <td style="${tdL}">Permanent Reg No.</td><td style="${td}; width:30%;"><strong style="color:#1A659F;">${esc(s.admissionNo || 'PENDING')}</strong></td>
              ${s.photo ? `<td rowspan="5" style="border:1px solid #cbd5e1; padding:4px; text-align:center; vertical-align:middle; width:82px;"><img src="${esc(s.photo)}" style="width:74px; height:94px; object-fit:cover; border-radius:4px;"></td>` : ''}
            </tr>
            <tr><td style="${tdL}">Level / Class</td><td style="${td}">${esc(s.level || '—')} &bull; ${esc(s.grade || s.class || '—')}</td><td style="${tdL}">DOB / Gender</td><td style="${td}">${esc(s.dob ? formatDateDDMMYYYY(s.dob) : '—')} / ${esc(s.gender || 'Male')}</td></tr>
            <tr><td style="${tdL}">Blood / Category</td><td style="${td}">${esc(s.bloodGroup || '—')} / ${ctx.isOrphan ? 'ORPHAN' : 'GENERAL'}</td><td style="${tdL}">Aadhaar No.</td><td style="${td}">${esc(s.aadhaar || '—')}</td></tr>
            <tr><td style="${tdL}">Father's Name</td><td style="${td}">${esc(s.fatherName || '—')}</td><td style="${tdL}">Mother's Name</td><td style="${td}">${esc(s.motherName || '—')}</td></tr>
            <tr><td style="${tdL}">Guardian</td><td style="${td}">${esc(s.guardianName || s.parentName || '—')} (${esc(s.guardianRelation || '—')})</td><td style="${tdL}">Primary / Alt Phone</td><td style="${td}">${esc(s.guardianPhone || '—')}${s.altPhone ? ` / ${esc(s.altPhone)}` : ''}</td></tr>
            <tr><td style="${tdL}">WhatsApp / Email</td><td style="${td}">${esc(s.whatsappPhone || s.guardianPhone || '—')} / ${esc(s.email || '—')}</td><td style="${tdL}">Dormitory / Bed</td><td style="${td}" ${s.photo ? 'colspan="2"' : ''}>${esc(ctx.hostelLabel)} &bull; ${esc(ctx.bedLabel)}</td></tr>
            <tr><td style="${tdL}">Address</td><td style="${td}" colspan="${s.photo ? 4 : 3}">${esc([s.address, s.district, s.state, s.pinCode ? `PIN: ${s.pinCode}` : ''].filter(Boolean).join(', ') || '—')}</td></tr>
            <tr><td style="${tdL}">Previous School</td><td style="${td}">${esc(s.previousSchool || '—')}</td><td style="${tdL}">Prev. Madrassa</td><td style="${td}" ${s.photo ? 'colspan="2"' : ''}>${esc(s.previousMadrassa || '—')}</td></tr>
            <tr><td style="${tdL}">Bank A/C / IFSC</td><td style="${td}">${esc(s.bankAccountNo || '—')} / ${esc(s.bankIfsc || '—')}</td><td style="${tdL}">Bank / Branch</td><td style="${td}" ${s.photo ? 'colspan="2"' : ''}>${esc(s.bankName || '—')}${s.bankBranch ? ` • ${esc(s.bankBranch)}` : ''}</td></tr>
            <tr><td style="${tdL}">Allergies / Medical</td><td style="${td}">${esc(s.allergies || 'None')} / ${esc(s.medicalConditions || 'None')}</td><td style="${tdL}">Biometrics</td><td style="${td}" ${s.photo ? 'colspan="2"' : ''}>Face: ${ctx.hasFace ? 'Enrolled' : 'No'} &bull; NFC: ${ctx.hasNfc ? 'Issued' : 'No'} &bull; FP: ${ctx.hasFp ? 'Enrolled' : 'No'}</td></tr>
          </table>`;
      }

      if (picked.has('attendance')) {
        const filteredAtt = ctx.attLogs.filter((l) => inRange(l.date, from, to));
        const cnt = { PRESENT: 0, LATE: 0, ABSENT: 0, LEAVE: 0, SICK: 0 };
        filteredAtt.forEach((l) => { if (cnt[l.status] !== undefined) cnt[l.status]++; });
        const pct = filteredAtt.length ? Math.round(((cnt.PRESENT + cnt.LATE) / filteredAtt.length) * 1000) / 10 : 0;
        sectionsHtml += `
          ${secHdr(`Attendance Records${esc(rangeNote)} — ${filteredAtt.length} Sessions (${pct}%)`)}
          <div style="font-size:9px; padding:4px 8px; background:#f8fafc; border:1px solid #cbd5e1; margin-bottom:4px;">
            <strong>Present:</strong> ${cnt.PRESENT} &nbsp;|&nbsp; <strong>Absent:</strong> ${cnt.ABSENT} &nbsp;|&nbsp; <strong>Late:</strong> ${cnt.LATE} &nbsp;|&nbsp; <strong>Leave:</strong> ${cnt.LEAVE} &nbsp;|&nbsp; <strong>Sick:</strong> ${cnt.SICK} &nbsp;|&nbsp; <strong>Overall:</strong> <strong style="color:#1A659F;">${pct}%</strong>
          </div>
          ${filteredAtt.length ? `
            <table style="width:100%; border-collapse:collapse;">
              <thead><tr><th style="${th}">Date</th><th style="${th}">Time</th><th style="${th}">Session / Location</th><th style="${th}">Method</th><th style="${th}">Marked By</th><th style="${th}; text-align:center;">Status</th></tr></thead>
              <tbody>${filteredAtt.map((l) => `<tr><td style="${td}">${esc(l.date ? formatDateDDMMYYYY(l.date) : '—')}</td><td style="${td}; white-space:nowrap;">${esc(l.time || '—')}</td><td style="${td}">${esc(l.label)}${l.location ? ` <span style="color:#64748b;">(${esc(l.location)})</span>` : ''}${l.remarks ? `<br><span style="font-size:8px;color:#475569;">${esc(l.remarks)}</span>` : ''}</td><td style="${td}">${esc(l.method || '—')}</td><td style="${td}">${esc(l.takenBy || '—')}</td><td style="${td}; text-align:center; font-weight:800;">${esc(l.status)}</td></tr>`).join('')}</tbody>
            </table>` : '<div style="font-size:9px; color:#64748b;">No attendance logs in selected range.</div>'}`;
      }

      if (picked.has('leaves')) {
        const filteredLv = ctx.stuLeaves.filter((l) => inRange(l.fromDate, from, to));
        sectionsHtml += `
          ${secHdr(`Leave & Gate Pass History${esc(rangeNote)} — ${filteredLv.length} Records`)}
          ${filteredLv.length ? `
            <table style="width:100%; border-collapse:collapse;">
              <thead><tr><th style="${th}">Gate Pass</th><th style="${th}">From – To</th><th style="${th}">Type / Reason</th><th style="${th}">Issued At</th><th style="${th}">Return Time / Status</th></tr></thead>
              <tbody>${filteredLv.map((l) => `<tr><td style="${td}">${esc(l.gatePassNo || '—')}</td><td style="${td}; white-space:nowrap;">${esc(formatDateDDMMYYYY(l.fromDate))} – ${esc(formatDateDDMMYYYY(l.toDate))} (${esc(l.totalDays || '—')}d)</td><td style="${td}"><strong>${esc(l.leaveType || 'Leave')}</strong>${l.reason ? ` — ${esc(l.reason)}` : ''}</td><td style="${td}; white-space:nowrap;">${esc(l.issuedAt ? formatDateTime12h(l.issuedAt) : '—')}</td><td style="${td}">${l.actualReturn ? `Returned: ${esc(formatDateTime12h(l.actualReturn))}` : esc(l.status || 'Active')}</td></tr>`).join('')}</tbody>
            </table>` : '<div style="font-size:9px; color:#64748b;">No leave records found.</div>'}`;
      }

      if (picked.has('sickbay')) {
        const filteredSk = ctx.stuSick.filter((sk) => inRange(String(sk.markedAt || sk.createdAt || '').slice(0, 10), from, to));
        sectionsHtml += `
          ${secHdr(`Sickbay & Health Logs${esc(rangeNote)} — ${filteredSk.length} Visits`)}
          ${filteredSk.length ? `
            <table style="width:100%; border-collapse:collapse;">
              <thead><tr><th style="${th}">Marked Date &amp; Time</th><th style="${th}">Reason / Notes</th><th style="${th}">Marked By</th><th style="${th}">Recovered At</th><th style="${th}">Status</th></tr></thead>
              <tbody>${filteredSk.map((sk) => `<tr><td style="${td}; white-space:nowrap;">${esc(sk.markedAt ? formatDateTime12h(sk.markedAt) : '—')}</td><td style="${td}"><strong>${esc(sk.reason || 'Visit')}</strong>${sk.notes ? ` — ${esc(sk.notes)}` : ''}</td><td style="${td}">${esc(sk.markedBy || '—')}</td><td style="${td}; white-space:nowrap;">${esc(sk.recoveredAt ? formatDateTime12h(sk.recoveredAt) : '—')}</td><td style="${td}; font-weight:700;">${esc(sk.status || '—')}</td></tr>`).join('')}</tbody>
            </table>` : '<div style="font-size:9px; color:#64748b;">No sickbay logs found.</div>'}`;
      }

      if (picked.has('marks')) {
        const filteredM = ctx.stuMarks.filter((m) => inRange(m.examDate, from, to));
        sectionsHtml += `
          ${secHdr(`Examination Marks & Quran / Hifz Evaluations — Avg: ${ctx.marksPct !== null ? `${ctx.marksPct}%` : '—'}`)}
          ${(filteredM.length || ctx.stuQuran.length || ctx.stuAssess.length) ? `
            <table style="width:100%; border-collapse:collapse;">
              <thead><tr><th style="${th}">Subject / Exam</th><th style="${th}">Date / Term</th><th style="${th}; text-align:center;">Marks</th><th style="${th}; text-align:center;">%</th><th style="${th}; text-align:center;">Result / Remarks</th></tr></thead>
              <tbody>
                ${filteredM.map((m) => { const mx = Number(m.maxMarks ?? 100); const sc = Number(m.marksObtained ?? 0); return `<tr><td style="${td}"><strong>${esc(m.subject || '—')}</strong></td><td style="${td}">${esc(m.examDate ? formatDateDDMMYYYY(m.examDate) : '')} ${esc(m.term || '')}</td><td style="${td}; text-align:center; font-weight:800;">${m.isAbsent ? 'AB' : `${sc} / ${mx}`}</td><td style="${td}; text-align:center;">${m.isAbsent ? '—' : `${mx ? Math.round((sc / mx) * 100) : 0}%`}</td><td style="${td}; text-align:center;">${m.isAbsent ? 'ABSENT' : esc(m.grade || m.result || '—')}</td></tr>`; }).join('')}
                ${ctx.stuQuran.map((q) => `<tr><td style="${td}"><strong>QURAN &amp; HIFZ</strong> (Rec: ${esc(q.recitationMarks ?? '—')} • Hifz: ${esc(q.hifzMarks ?? '—')})</td><td style="${td}">${esc(q.term || 'Oral Exam')}${q.completedAt ? ` • ${esc(formatDateTime12h(q.completedAt))}` : ''}</td><td style="${td}; text-align:center; font-weight:800;">${q.status === 'absent' ? 'AB' : `${esc(q.totalMarks ?? 0)} / ${esc(q.totalMax ?? 100)}`}</td><td style="${td}; text-align:center;">${q.status === 'absent' ? '—' : `${Number(q.totalMax) ? Math.round((Number(q.totalMarks || 0) / Number(q.totalMax)) * 100) : 0}%`}</td><td style="${td}; text-align:center;">${esc(q.remarks || q.status || 'Checked')}</td></tr>`).join('')}
                ${(ctx.stuAssess || []).map((a) => `<tr><td style="${td}"><strong>${esc(a.subject || a.title || 'Assessment')}</strong></td><td style="${td}">${esc(a.date ? formatDateDDMMYYYY(a.date) : '')} ${esc(a.term || '')}</td><td style="${td}; text-align:center; font-weight:800;">${esc(a.score ?? a.marksObtained ?? '—')} / ${esc(a.maxScore ?? a.maxMarks ?? 100)}</td><td style="${td}; text-align:center;">${Number(a.maxScore ?? a.maxMarks) ? `${Math.round((Number(a.score ?? a.marksObtained ?? 0) / Number(a.maxScore ?? a.maxMarks)) * 100)}%` : '—'}</td><td style="${td}; text-align:center;">${esc(a.grade || a.remarks || '—')}</td></tr>`).join('')}
              </tbody>
            </table>` : '<div style="font-size:9px; color:#64748b;">No exam marks recorded yet.</div>'}`;
      }

      if (picked.has('finance')) {
        const filteredPk = ctx.stuPocket.filter((t) => inRange(t.txDate, from, to));
        sectionsHtml += `
          ${secHdr('Fees, Exam Fees & Pocket Money Ledger')}
          <div style="font-size:9px; padding:4px 8px; background:#f8fafc; border:1px solid #cbd5e1; margin-bottom:4px;">
            <strong>Tuition/Term Fees Paid:</strong> ₹${ctx.feePaid.toLocaleString('en-IN')} / ₹${ctx.feeBilled.toLocaleString('en-IN')} (Due: ₹${ctx.feeBalance.toLocaleString('en-IN')}) &nbsp;|&nbsp;
            <strong>Exam Fees Paid:</strong> ₹${ctx.examFeePaid.toLocaleString('en-IN')} &nbsp;|&nbsp;
            <strong>Pocket Money Balance:</strong> ₹${ctx.pocketBal.toLocaleString('en-IN')}
          </div>
          ${ctx.stuInvoices.length ? `<table style="width:100%; border-collapse:collapse; margin-bottom:5px;"><thead><tr><th style="${th}">Invoice No</th><th style="${th}">Term / Description</th><th style="${th}; text-align:right;">Billed</th><th style="${th}; text-align:right;">Paid</th><th style="${th}; text-align:right;">Due</th></tr></thead><tbody>${ctx.stuInvoices.map((i) => `<tr><td style="${td}">${esc(i.invoiceNo || '—')}</td><td style="${td}">${esc(i.term || '—')}</td><td style="${td}; text-align:right;">₹${Number(i.amount || 0).toLocaleString('en-IN')}</td><td style="${td}; text-align:right;">₹${Number(i.paid || 0).toLocaleString('en-IN')}</td><td style="${td}; text-align:right;">₹${Math.max(0, Number(i.amount || 0) - Number(i.paid || 0)).toLocaleString('en-IN')}</td></tr>`).join('')}</tbody></table>` : ''}
          ${ctx.stuExamFees.length ? `<table style="width:100%; border-collapse:collapse; margin-bottom:5px;"><thead><tr><th style="${th}">Receipt No</th><th style="${th}">Exam Term</th><th style="${th}">Date &amp; Time</th><th style="${th}">Mode</th><th style="${th}; text-align:right;">Amount</th></tr></thead><tbody>${ctx.stuExamFees.map((f) => `<tr><td style="${td}">${esc(f.receiptNo || '—')}</td><td style="${td}">${esc(f.term || '—')}</td><td style="${td}; white-space:nowrap;">${esc(f.paidAt ? formatDateTime12h(f.paidAt) : (f.paidAtDisplay || '—'))}</td><td style="${td}">${esc(f.mode || '—')}</td><td style="${td}; text-align:right;">₹${Number(f.amount || 0).toLocaleString('en-IN')}</td></tr>`).join('')}</tbody></table>` : ''}
          ${filteredPk.length ? `<table style="width:100%; border-collapse:collapse;"><thead><tr><th style="${th}">Date &amp; Time</th><th style="${th}">Pocket Money Type</th><th style="${th}">Remarks</th><th style="${th}; text-align:right;">Amount</th></tr></thead><tbody>${filteredPk.map((t) => `<tr><td style="${td}; white-space:nowrap;">${esc(t.createdAt ? formatDateTime12h(t.createdAt) : (t.txDate ? formatDateDDMMYYYY(t.txDate) : '—'))}</td><td style="${td}">${esc(t.txType || '—')} (${esc(t.category || 'General')})</td><td style="${td}">${esc(t.remarks || '—')}</td><td style="${td}; text-align:right; font-weight:700;">₹${Number(t.amount || 0).toLocaleString('en-IN')}</td></tr>`).join('')}</tbody></table>` : ''}`;
      }

      if (picked.has('merits')) {
        sectionsHtml += `
          ${secHdr(`Merits & Disciplinary Notes — ${merits.length} Entries`)}
          ${merits.length ? `<table style="width:100%; border-collapse:collapse;"><thead><tr><th style="${th}">Date</th><th style="${th}">Type</th><th style="${th}">Category</th><th style="${th}">Points</th><th style="${th}">Remarks</th></tr></thead><tbody>${merits.map((m) => `<tr><td style="${td}">${esc(m.date ? formatDateDDMMYYYY(m.date) : '—')}</td><td style="${td}">${esc(m.type || '—')}</td><td style="${td}">${esc(m.category || '—')}</td><td style="${td}">${esc(m.points ?? '—')}</td><td style="${td}">${esc(m.reason || '—')}</td></tr>`).join('')}</tbody></table>` : '<div style="font-size:9px; color:#64748b;">No merit or disciplinary records found.</div>'}`;
      }

      if (picked.has('documents')) {
        const docEntries = STUDENT_DOC_SLOTS.map((sl) => ({ sl, entry: docsObj[sl.key] })).filter((x) => x.entry);
        const listHtml = docEntries.length
          ? `<ul style="margin:4px 0 8px; padding-left:18px; font-size:9.5px;">${docEntries.map(({ sl, entry }) => {
              const name = typeof entry === 'object' ? (entry.fileName || entry.name || sl.label) : sl.label;
              const isImg = String(typeof entry === 'string' ? entry : (entry.mimeType || entry.dataUrl || entry.url || entry.driveUrl || '')).match(/image|png|jpg|jpeg|webp/i);
              return `<li><strong>${esc(sl.label)}:</strong> ${esc(name)} ${isImg ? '(Embedded on appendix page below)' : '(Attached PDF / File)'}</li>`;
            }).join('')}</ul>`
          : '<div style="font-size:9px; color:#64748b;">No documents uploaded yet.</div>';

        const imgPages = docEntries.map(({ sl, entry }) => {
          const src = typeof entry === 'string' ? entry : (entry.dataUrl || entry.url || entry.driveUrl || '');
          if (!src) return '';
          const mime = typeof entry === 'object' ? String(entry.mimeType || '') : '';
          const looksImg = src.startsWith('data:image/') || mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(src);
          if (!looksImg) return '';
          return `
            <div style="page-break-before:always; break-before:page; padding:12px;">
              ${renderPdfBrandHeader({ badge: 'Document Appendix', refNo: s.admissionNo || 'STU', date: formatDateDDMMYYYY(new Date()), docTitle: `${sl.label} — ${s.fullName || ''}`, docSubtitle: `Permanent Reg No: ${s.admissionNo || 'PENDING'}`, compact: true, logoSize: 40 })}
              <div style="text-align:center; margin-top:12px;">
                <img src="${esc(src)}" alt="${esc(sl.label)}" style="max-width:100%; max-height:220mm; object-fit:contain; border:1px solid #cbd5e1; border-radius:6px; padding:4px; background:#ffffff;" />
              </div>
            </div>`;
        }).join('');

        sectionsHtml += `${secHdr(`Attached Student Documents (${docEntries.length}/${STUDENT_DOC_SLOTS.length})`)}${listHtml}${imgPages}`;
      }

      const fullHtml = `
        <div style="position:relative; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; padding:14px 16px; background:#ffffff;">
          ${renderPdfWatermarkImg(0.032, 260)}
          <div style="position:relative; z-index:1;">
            ${renderPdfBrandHeader({
              badge: 'Student 360° Report',
              refNo: s.admissionNo || 'STU-RPT',
              date: formatDateDDMMYYYY(new Date()),
              docTitle: `Comprehensive Student Dossier — ${String(s.fullName || 'Student').toUpperCase()}`,
              docSubtitle: `${s.level || 'No Level'} • ${s.grade || s.class || 'No Class'} • Reg No: ${s.admissionNo || 'PENDING'} • Generated ${formatDateTime12h(new Date())}`,
              compact: true,
              logoSize: 46
            })}
            ${sectionsHtml}
            <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:26px; font-size:9.5px;">
              <div style="color:#64748b;">Official Computer-Generated Dossier &bull; TGCIS-MAJHIKHANDA</div>
              <div style="display:flex; gap:44px;">
                <div style="text-align:center; min-width:155px;"><div style="display:flex; align-items:flex-end; justify-content:center; height:38px; margin-bottom:2px;"><img src="${esc(new URL('./assets/exam-controller-sign.png', window.location.href).href)}" alt="Controller Signature" style="max-height:36px; max-width:110px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;" /></div><div style="border-top:1.2px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">BASITH ADANY</div><div style="font-size:8.5px; color:#475569;">Controller of Examinations</div></div>
                <div style="text-align:center; min-width:165px;">${renderPrincipalSignImg(36, 'center')}<div style="border-top:1.2px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">NASEEB NURANI</div><div style="font-size:8.5px; color:#475569;">Principal &bull; TGCIS-MAJHIKHANDA</div></div>
              </div>
            </div>
            ${renderPdfMiniFooter({ refNo: s.admissionNo || 'STU-RPT', note: 'Comprehensive Student Report — Confidential', marginTop: '12px' })}
          </div>
        </div>`;

      const safeId = (s.admissionNo || s.fullName || 'Student').replace(/[^a-z0-9]+/gi, '-');
      UIComponents.closeModal();
      exportPdf(`Student Report — ${s.fullName || 'Student'}`, fullHtml, {
        filename: `StudentReport-${safeId}`,
        category: 'RPT',
        showHeader: false,
        showFooter: false
      });
    });
  }

  static async openLevelPromotionModal(container) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const raw = await dbService.select('students').catch(() => []);
    const activeStudents = institutionService.filterByActiveSchool(raw || [])
      .filter((s) => String(s.status || 'Active').toLowerCase() === 'active');

    const levels = TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8'];
    const classes = ['Class 1','Class 2','Class 3','Class 4', ...(TMS_CONFIG.academic.classes || ['Class 5','Class 6','Class 7','Class 8','Class 9','Class 10','Class 11','Class 12','Degree 1','Degree 2','Degree 3'])];

    const getNextLevel = (lv) => {
      const idx = levels.indexOf(lv);
      if (idx === -1) return null;
      return idx < levels.length - 1 ? levels[idx + 1] : '__GRADUATED__';
    };
    const getNextClass = (cls) => {
      const idx = classes.indexOf(String(cls || '').trim());
      if (idx === -1 || idx >= classes.length - 1) return cls || '';
      return classes[idx + 1];
    };
    const isNewIntake27 = (s) => /^CIS27/i.test(String(s.admissionNo || s.admission_no || '').trim());

    const activeLevels = levels.filter((lv) => activeStudents.some((s) => (s.level || '') === lv));
    if (!activeLevels.length) {
      UIComponents.showToast('No active students with assigned levels found to promote.', 'warning');
      return;
    }

    const excludedIds = new Set();

    const buildSummaryHtml = (skipNew27, promoClass, selectedLevels) => {
      let promoCount = 0;
      let skipped27Count = 0;
      const rows = activeLevels.map((lv) => {
        const nextLv = getNextLevel(lv);
        const lvStudents = activeStudents.filter((s) => (s.level || '') === lv);
        const skippedInLv = skipNew27 ? lvStudents.filter(isNewIntake27).length : 0;
        const eligible = lvStudents.filter((s) => !(skipNew27 && isNewIntake27(s)));
        const checkedLv = selectedLevels.has(lv);
        const toPromo = checkedLv ? eligible.filter((s) => !excludedIds.has(s.id)).length : 0;
        promoCount += toPromo;
        skipped27Count += skippedInLv;
        const targetLabel = nextLv === '__GRADUATED__' ? 'Graduated / Alumni' : nextLv;

        return `
          <div style="border:1px solid var(--border-color); border-radius:10px; padding:10px 12px; background:var(--bg-subtle, #f8fafc);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <label style="display:inline-flex; align-items:center; gap:8px; font-weight:800; font-size:0.88rem; cursor:pointer;">
                <input type="checkbox" class="promo-lv-chk" value="${esc(lv)}" ${checkedLv ? 'checked' : ''} style="width:16px; height:16px;">
                <span>${esc(lv)}</span>
                <span style="color:var(--text-muted); font-weight:600;">&rarr;</span>
                <span style="color:var(--ind-brand, #1A659F);">${esc(targetLabel)}</span>
              </label>
              <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; font-size:0.75rem;">
                <span class="badge badge-info">${toPromo} Promoting</span>
                ${skippedInLv ? `<span class="badge badge-warning">${skippedInLv} New CIS27 Kept</span>` : ''}
                ${eligible.length ? `<button type="button" class="btn btn-secondary btn-sm btn-promo-toggle-list" data-lv="${esc(lv)}" style="padding:2px 8px; font-size:0.72rem;">Select Students (${eligible.filter((s) => !excludedIds.has(s.id)).length}/${eligible.length})</button>` : ''}
              </div>
            </div>
            <div class="promo-stu-list" data-lv="${esc(lv)}" style="display:none; margin-top:8px; padding-top:8px; border-top:1px dashed var(--border-color); grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:4px 10px;">
              ${eligible.map((s) => `
                <label style="display:flex; align-items:center; gap:6px; font-size:0.78rem; cursor:pointer; padding:2px 0;">
                  <input type="checkbox" class="promo-stu-chk" data-id="${esc(s.id)}" data-lv="${esc(lv)}" ${!excludedIds.has(s.id) ? 'checked' : ''}>
                  <span class="font-mono" style="font-size:0.72rem; color:var(--ind-brand, #1A659F); font-weight:700;">${esc(s.admissionNo || '—')}</span>
                  <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(s.fullName || '')}</span>
                </label>`).join('')}
            </div>
          </div>`;
      }).join('');

      return {
        html: rows,
        promoCount,
        skipped27Count,
        banner: `Will promote <strong>${promoCount}</strong> student(s)${promoClass ? ' (+1 School Class)' : ''}.${skipped27Count ? ` <strong>${skipped27Count}</strong> newly admitted <strong>CIS27</strong> student(s) stay safely in their current level (Level 1).` : ''}`
      };
    };

    const selectedLevels = new Set(activeLevels);
    let skipNew27 = true;
    let promoClass = false;

    const initial = buildSummaryHtml(skipNew27, promoClass, selectedLevels);

    UIComponents.openModal({
      title: 'Post-Exam Level Promotion Wizard',
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="regno-modal-banner">
            Use this after completing examinations to promote existing students to the next level (<strong>Level 1 &rarr; Level 2 &rarr; Level 3 &hellip; &rarr; Graduated</strong>). Uncheck any individual student who should remain in their current level.
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:16px; padding:8px 12px; border:1px solid var(--border-color); border-radius:10px; font-size:0.82rem; font-weight:600;">
            <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
              <input type="checkbox" id="promo-skip-cis27" checked style="width:15px; height:15px;">
              Keep new intake (<strong>CIS27####</strong>) in Level 1
            </label>
            <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
              <input type="checkbox" id="promo-also-class" style="width:15px; height:15px;">
              Also promote School Class (+1)
            </label>
          </div>

          <div id="promo-summary-bar" style="padding:8px 12px; border-radius:10px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); font-size:0.82rem;">
            ${initial.banner}
          </div>

          <div id="promo-levels-wrap" style="display:flex; flex-direction:column; gap:8px; max-height:46vh; overflow-y:auto;">
            ${initial.html}
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-promo-confirm"><i data-lucide="arrow-up-circle"></i> Promote Selected Students</button>
      `,
      maxWidth: '720px'
    });
    UIComponents.refreshIcons();

    const refresh = () => {
      const res = buildSummaryHtml(skipNew27, promoClass, selectedLevels);
      const wrap = document.getElementById('promo-levels-wrap');
      const bar = document.getElementById('promo-summary-bar');
      if (wrap) wrap.innerHTML = res.html;
      if (bar) bar.innerHTML = res.banner;
      bindInner();
    };

    const bindInner = () => {
      document.querySelectorAll('.promo-lv-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          if (chk.checked) selectedLevels.add(chk.value);
          else selectedLevels.delete(chk.value);
          refresh();
        });
      });
      document.querySelectorAll('.btn-promo-toggle-list').forEach((btn) => {
        btn.addEventListener('click', () => {
          const el = document.querySelector(`.promo-stu-list[data-lv="${btn.dataset.lv}"]`);
          if (el) el.style.display = el.style.display === 'none' ? 'grid' : 'none';
        });
      });
      document.querySelectorAll('.promo-stu-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          if (chk.checked) excludedIds.delete(chk.dataset.id);
          else excludedIds.add(chk.dataset.id);
          refresh();
        });
      });
    };
    bindInner();

    document.getElementById('promo-skip-cis27')?.addEventListener('change', (e) => {
      skipNew27 = e.target.checked;
      refresh();
    });
    document.getElementById('promo-also-class')?.addEventListener('change', (e) => {
      promoClass = e.target.checked;
      refresh();
    });

    document.getElementById('btn-promo-confirm')?.addEventListener('click', async () => {
      const plan = [];
      // Promote strictly top-down (Level 8 -> Level 7 -> ... -> Level 1)
      const topDown = activeLevels.slice().reverse();
      topDown.forEach((lv) => {
        if (!selectedLevels.has(lv)) return;
        const nextLv = getNextLevel(lv);
        if (!nextLv) return;
        activeStudents
          .filter((s) => (s.level || '') === lv)
          .filter((s) => !(skipNew27 && isNewIntake27(s)))
          .filter((s) => !excludedIds.has(s.id))
          .forEach((s) => {
            plan.push({
              student: s,
              fromLevel: lv,
              toLevel: nextLv,
              fromGrade: s.grade || '',
              toGrade: promoClass ? getNextClass(s.grade) : (s.grade || '')
            });
          });
      });

      if (!plan.length) {
        UIComponents.showToast('No students selected for promotion.', 'warning');
        return;
      }

      const ok = await UIComponents.confirm({
        title: `Confirm Promotion of ${plan.length} Student(s)?`,
        message: `Selected students will move up one level${promoClass ? ' (+1 School Class)' : ''}. Newly enrolled CIS27 students remain protected in Level 1. This action is logged in Audit History.`,
        confirmText: `Promote ${plan.length} Students`,
        icon: 'arrow-up-circle'
      });
      if (!ok) return;

      const btn = document.getElementById('btn-promo-confirm');
      if (btn) { btn.disabled = true; btn.textContent = 'Promoting...'; }

      let updated = 0;
      for (const item of plan) {
        const patch = item.toLevel === '__GRADUATED__'
          ? { status: 'Graduated' }
          : { level: item.toLevel };
        if (promoClass && item.toGrade && item.toGrade !== item.fromGrade) {
          patch.grade = item.toGrade;
        }
        try {
          await dbService.update('students', item.student.id, patch);
          updated++;
        } catch (err) {
          console.warn('Promotion update failed for', item.student.id, err);
        }
      }

      await auditService.log('LEVEL_PROMOTION_BATCH', 'ACADEMIC', {
        promotedCount: updated,
        skipNewIntake27: skipNew27,
        alsoPromoteClass: promoClass,
        sample: plan.slice(0, 15).map((p) => ({ reg: p.student.admissionNo, name: p.student.fullName, from: p.fromLevel, to: p.toLevel }))
      });

      UIComponents.closeModal();
      UIComponents.showToast(`Successfully promoted ${updated} student(s) to the next level!`, 'success');
      if (container) await StudentModule.render(container);
    });
  }

  static async openRegenRegIdsModal(container) {
    const esc = (v) => UIComponents.escapeHtml(v ?? '');
    const INACTIVE_STATUSES = new Set([
      'left', 'graduated', 'alumni', 'inactive', 'transferred',
      'withdrawn', 'suspended', 'tc issued', 'tc', 'dropped'
    ]);
    const isCurrentStudent = (s) => {
      const st = String(s.status || 'Active').trim().toLowerCase();
      if (!st) return true;
      return !INACTIVE_STATUSES.has(st);
    };
    const isNewIntake27 = (s) => /^CIS27/i.test(String(s.admissionNo || s.admission_no || '').trim());

    const levels = TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8'];
    const levelRank = (lv) => {
      const idx = levels.indexOf(String(lv || '').trim());
      return idx === -1 ? 999 : idx;
    };

    // Preserve the exact table order currently shown in Students tab
    const currentOrderIndex = new Map();
    (Array.isArray(this._students) ? this._students : []).forEach((s, idx) => {
      if (s && s.id) currentOrderIndex.set(s.id, idx);
    });

    const raw = await dbService.select('students', null, true).catch(() => this._students || []);
    const schoolStudents = institutionService.filterByActiveSchool(Array.isArray(raw) && raw.length ? raw : (this._students || []));

    if (!schoolStudents.length) {
      UIComponents.showToast('No students found in this campus.', 'warning');
      return;
    }

    // Per-student override sets: forceIncludeIds lets Admin pull a previous-year student
    // (e.g. mistakenly given a CIS27 ID) into the CIS26 sequence; forceExcludeIds skips an active student.
    const forceIncludeIds = new Set();
    const forceExcludeIds = new Set();
    schoolStudents.forEach((s) => {
      const nm = String(s.fullName || '').trim();
      if (isCurrentStudent(s) && isNewIntake27(s) && /\bnur\s+islam\b/i.test(nm)) {
        forceIncludeIds.add(s.id);
      }
    });

    const state = {
      prefix: 'CIS26',
      startNum: 1,
      digits: 4,
      sortMode: 'current_order',
      currentOnly: true,
      skipNew27: true
    };

    const computePlan = () => {
      const prefix = String(state.prefix || '').trim().toUpperCase() || 'CIS26';
      const startNum = Math.max(1, parseInt(state.startNum, 10) || 1);
      const digits = Math.min(6, Math.max(2, parseInt(state.digits, 10) || 4));

      const included = [];
      const skipped = [];
      schoolStudents.forEach((s) => {
        if (forceExcludeIds.has(s.id)) {
          skipped.push({ student: s, reason: 'Manually Excluded' });
        } else if (forceIncludeIds.has(s.id)) {
          included.push(s);
        } else if (state.currentOnly && !isCurrentStudent(s)) {
          skipped.push({ student: s, reason: s.status || 'Inactive' });
        } else if (state.skipNew27 && isNewIntake27(s)) {
          skipped.push({ student: s, reason: 'New Intake (CIS27)' });
        } else {
          included.push(s);
        }
      });

      const cmpName = (a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), undefined, { sensitivity: 'base' });
      const cmpReg = (a, b) => String(a.admissionNo || a.admission_no || '').localeCompare(String(b.admissionNo || b.admission_no || ''), undefined, { numeric: true, sensitivity: 'base' });

      included.sort((a, b) => {
        if (state.sortMode === 'current_order') {
          const ia = currentOrderIndex.has(a.id) ? currentOrderIndex.get(a.id) : Number.MAX_SAFE_INTEGER;
          const ib = currentOrderIndex.has(b.id) ? currentOrderIndex.get(b.id) : Number.MAX_SAFE_INTEGER;
          if (ia !== ib) return ia - ib;
          return cmpReg(a, b) || cmpName(a, b);
        }
        if (state.sortMode === 'reg_asc') return cmpReg(a, b) || cmpName(a, b);
        if (state.sortMode === 'level_asc') return (levelRank(a.level) - levelRank(b.level)) || cmpName(a, b);
        if (state.sortMode === 'level_desc') return (levelRank(b.level) - levelRank(a.level)) || cmpName(a, b);
        if (state.sortMode === 'name_asc') return cmpName(a, b) || cmpReg(a, b);
        return cmpReg(a, b);
      });

      const skippedIdMap = new Map();
      skipped.forEach(({ student }) => {
        const reg = String(student.admissionNo || student.admission_no || '').trim().toUpperCase();
        if (reg) skippedIdMap.set(reg, student);
      });

      const rows = included.map((s, idx) => {
        const oldNo = String(s.admissionNo || s.admission_no || '').trim();
        const newNo = `${prefix}${String(startNum + idx).padStart(digits, '0')}`;
        const conflictWithSkipped = skippedIdMap.get(newNo.toUpperCase()) || null;
        return {
          idx: idx + 1,
          student: s,
          oldNo,
          newNo,
          changed: oldNo.toUpperCase() !== newNo.toUpperCase(),
          conflictWithSkipped
        };
      });

      const changedCount = rows.filter((r) => r.changed).length;
      const unchangedCount = rows.length - changedCount;
      const conflicts = rows.filter((r) => r.conflictWithSkipped);

      return { prefix, startNum, digits, rows, skipped, changedCount, unchangedCount, conflicts };
    };

    const renderPreview = () => {
      const plan = computePlan();
      const summaryEl = document.getElementById('regen-reg-summary');
      const bodyEl = document.getElementById('regen-reg-preview-body');
      const conflictEl = document.getElementById('regen-reg-conflict-bar');
      const confirmBtn = document.getElementById('btn-regen-reg-confirm');

      if (summaryEl) {
        summaryEl.innerHTML = `
          <span class="badge badge-info">${plan.changedCount} Will Update</span>
          <span class="badge badge-success">${plan.unchangedCount} Unchanged</span>
          <span class="badge badge-warning">${plan.skipped.length} Skipped</span>
          <span style="font-size:0.78rem; color:var(--text-muted); margin-left:auto;">
            Range: <strong class="font-mono" style="color:var(--text-main);">${plan.rows.length ? esc(plan.rows[0].newNo) : '—'}</strong>
            &rarr; <strong class="font-mono" style="color:var(--text-main);">${plan.rows.length ? esc(plan.rows[plan.rows.length - 1].newNo) : '—'}</strong>
          </span>
        `;
      }

      if (conflictEl) {
        if (plan.conflicts.length > 0) {
          conflictEl.style.display = 'block';
          conflictEl.innerHTML = `<strong>Collision Detected:</strong> ${plan.conflicts.length} generated ID(s) already belong to a skipped student (${plan.conflicts.slice(0, 3).map((c) => `${esc(c.newNo)} — ${esc(c.conflictWithSkipped.fullName)}`).join(', ')}${plan.conflicts.length > 3 ? ', ...' : ''}). Change the prefix or start number before applying.`;
        } else {
          conflictEl.style.display = 'none';
          conflictEl.innerHTML = '';
        }
      }

      if (confirmBtn) {
        confirmBtn.disabled = plan.changedCount === 0 || plan.conflicts.length > 0;
        confirmBtn.innerHTML = `<i data-lucide="refresh-cw"></i> Regenerate ${plan.changedCount} Register ID${plan.changedCount === 1 ? '' : 's'}`;
        UIComponents.refreshIcons();
      }

      if (bodyEl) {
        if (!plan.rows.length) {
          bodyEl.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:22px; color:var(--text-muted);">No matching students for current filters.</td></tr>`;
        } else {
          bodyEl.innerHTML = plan.rows.map((r) => {
            const isForced = forceIncludeIds.has(r.student.id);
            const rowBg = r.conflictWithSkipped
              ? 'background:rgba(239,68,68,0.09);'
              : (isForced ? 'background:rgba(16,185,129,0.09);' : (r.changed ? 'background:rgba(26,101,159,0.06);' : ''));
            return `
              <tr style="border-bottom:1px solid var(--border-color); ${rowBg}">
                <td style="padding:7px 10px; font-size:0.78rem; color:var(--text-muted);">${r.idx}</td>
                <td style="padding:7px 10px; font-weight:700; font-size:0.82rem; color:var(--text-main);">
                  ${esc(r.student.fullName || '—')}
                  ${isForced ? '<span class="badge badge-info" style="font-size:0.62rem; margin-left:4px;">Included</span>' : ''}
                </td>
                <td style="padding:7px 10px; font-size:0.78rem; color:var(--text-muted);">${esc(r.student.level || '—')}</td>
                <td style="padding:7px 10px;"><span class="badge ${isCurrentStudent(r.student) ? 'badge-success' : 'badge-warning'}" style="font-size:0.68rem;">${esc(r.student.status || 'Active')}</span></td>
                <td class="font-mono" style="padding:7px 10px; font-size:0.8rem;">${esc(r.oldNo || '—')}</td>
                <td class="font-mono" style="padding:7px 10px; font-size:0.8rem; font-weight:800; color:${r.conflictWithSkipped ? '#dc2626' : (r.changed ? 'var(--ind-brand, #1A659F)' : 'var(--text-muted)')};">
                  ${r.changed ? `${esc(r.oldNo || '—')} &rarr; ${esc(r.newNo)}` : `${esc(r.newNo)} (same)`}
                  ${r.conflictWithSkipped ? `<div style="font-size:0.68rem; color:#dc2626; font-weight:600;">Conflicts with ${esc(r.conflictWithSkipped.fullName)}</div>` : ''}
                </td>
                <td style="padding:7px 8px; text-align:right;">
                  <button type="button" class="btn btn-secondary btn-sm btn-regen-exclude-one" data-id="${esc(r.student.id)}" style="padding:2px 7px; font-size:0.68rem;">Skip</button>
                </td>
              </tr>
            `;
          }).join('');
        }
      }

      const skippedWrap = document.getElementById('regen-reg-skipped-wrap');
      if (skippedWrap) {
        if (!plan.skipped.length) {
          skippedWrap.style.display = 'none';
          skippedWrap.innerHTML = '';
        } else {
          skippedWrap.style.display = 'block';
          skippedWrap.innerHTML = `
            <div style="font-size:0.76rem; font-weight:800; color:var(--text-muted); margin-bottom:6px;">
              Skipped Students (${plan.skipped.length}) — click <strong>Include</strong> to add a previous-year student to ${esc(plan.prefix)} numbering:
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${plan.skipped.map(({ student, reason }) => `
                <div style="display:inline-flex; align-items:center; gap:6px; padding:4px 8px; border-radius:8px; border:1px solid var(--border-color); background:var(--bg-card, #ffffff); font-size:0.74rem;">
                  <span class="font-mono" style="font-weight:700; color:var(--ind-brand, #1A659F);">${esc(student.admissionNo || '—')}</span>
                  <span style="font-weight:700; color:var(--text-main);">${esc(student.fullName || '—')}</span>
                  <span style="color:var(--text-muted); font-size:0.68rem;">(${esc(reason)})</span>
                  <button type="button" class="btn btn-secondary btn-sm btn-regen-include-one" data-id="${esc(student.id)}" style="padding:1px 7px; font-size:0.68rem;">Include</button>
                </div>
              `).join('')}
            </div>
          `;
        }
      }

      document.querySelectorAll('.btn-regen-exclude-one').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.dataset.id;
          forceIncludeIds.delete(id);
          forceExcludeIds.add(id);
          renderPreview();
        });
      });
      document.querySelectorAll('.btn-regen-include-one').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.dataset.id;
          forceExcludeIds.delete(id);
          forceIncludeIds.add(id);
          renderPreview();
        });
      });
    };

    UIComponents.openModal({
      title: 'Regenerate Student Register IDs',
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="regno-modal-banner">
            Renumber Register IDs sequentially in the exact order shown now using a collision-safe <strong>two-pass update</strong>. Linked records in <strong>Exam Fees, Seating, Marks, Attendance, Leaves, Pocket Money, Certificates, Merits &amp; Sickbay</strong> are automatically synced.
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:10px; padding:12px; border:1px solid var(--border-color); border-radius:12px; background:var(--bg-subtle, #f8fafc);">
            <div class="form-group" style="margin:0;">
              <label style="font-size:0.75rem; font-weight:700; color:var(--text-muted); display:block; margin-bottom:4px;">Prefix</label>
              <input type="text" id="regen-reg-prefix" class="form-control" value="${esc(state.prefix)}" placeholder="CIS26" style="font-family:var(--font-mono); font-weight:700; text-transform:uppercase;">
            </div>
            <div class="form-group" style="margin:0;">
              <label style="font-size:0.75rem; font-weight:700; color:var(--text-muted); display:block; margin-bottom:4px;">Start Number</label>
              <input type="number" id="regen-reg-start" class="form-control" value="${state.startNum}" min="1" step="1" style="font-family:var(--font-mono); font-weight:700;">
            </div>
            <div class="form-group" style="margin:0;">
              <label style="font-size:0.75rem; font-weight:700; color:var(--text-muted); display:block; margin-bottom:4px;">Number Digits</label>
              <select id="regen-reg-digits" class="form-control">
                <option value="3">3 digits (001)</option>
                <option value="4" selected>4 digits (0001)</option>
                <option value="5">5 digits (00001)</option>
              </select>
            </div>
            <div class="form-group" style="margin:0;">
              <label style="font-size:0.75rem; font-weight:700; color:var(--text-muted); display:block; margin-bottom:4px;">Sort Order</label>
              <select id="regen-reg-sort" class="form-control">
                <option value="current_order" selected>Current Order (Table Now)</option>
                <option value="reg_asc">Existing Reg ID (Asc)</option>
                <option value="level_asc">Level 1 &rarr; 8, Name A–Z</option>
                <option value="level_desc">Level 8 &rarr; 1, Name A–Z</option>
                <option value="name_asc">Name A–Z</option>
              </select>
            </div>
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:16px; padding:8px 12px; border:1px solid var(--border-color); border-radius:10px; font-size:0.82rem; font-weight:600;">
            <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
              <input type="checkbox" id="regen-reg-current-only" checked style="width:15px; height:15px;">
              Current (Active) students only
            </label>
            <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
              <input type="checkbox" id="regen-reg-skip-cis27" checked style="width:15px; height:15px;">
              Skip new intake (<strong>CIS27####</strong>)
            </label>
          </div>

          <div id="regen-reg-summary" style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:8px 12px; border-radius:10px; border:1px solid var(--border-color); background:var(--bg-card, #ffffff);"></div>

          <div id="regen-reg-conflict-bar" style="display:none; padding:9px 12px; border-radius:10px; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:#b91c1c; font-size:0.8rem;"></div>

          <div id="regen-reg-skipped-wrap" style="display:none; padding:9px 12px; border-radius:10px; border:1px dashed var(--border-color); background:var(--bg-subtle, #f8fafc); max-height:110px; overflow:auto;"></div>

          <div style="max-height:42vh; overflow:auto; border:1px solid var(--border-color); border-radius:10px;">
            <table style="width:100%; border-collapse:collapse; font-size:0.82rem;">
              <thead style="position:sticky; top:0; background:var(--bg-subtle, #f8fafc); border-bottom:1.5px solid var(--border-color); z-index:1;">
                <tr>
                  <th style="padding:8px 10px; text-align:left; font-size:0.72rem; color:var(--text-muted);">#</th>
                  <th style="padding:8px 10px; text-align:left; font-size:0.72rem; color:var(--text-muted);">STUDENT</th>
                  <th style="padding:8px 10px; text-align:left; font-size:0.72rem; color:var(--text-muted);">LEVEL</th>
                  <th style="padding:8px 10px; text-align:left; font-size:0.72rem; color:var(--text-muted);">STATUS</th>
                  <th style="padding:8px 10px; text-align:left; font-size:0.72rem; color:var(--text-muted);">OLD REG ID</th>
                  <th style="padding:8px 10px; text-align:left; font-size:0.72rem; color:var(--text-muted);">NEW REG ID</th>
                  <th style="padding:8px 8px; text-align:right; font-size:0.72rem; color:var(--text-muted);">ACT</th>
                </tr>
              </thead>
              <tbody id="regen-reg-preview-body"></tbody>
            </table>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-regen-reg-confirm"><i data-lucide="refresh-cw"></i> Regenerate Register IDs</button>
      `,
      maxWidth: '860px'
    });

    renderPreview();

    document.getElementById('regen-reg-prefix')?.addEventListener('input', (e) => {
      state.prefix = e.target.value;
      renderPreview();
    });
    document.getElementById('regen-reg-start')?.addEventListener('input', (e) => {
      state.startNum = e.target.value;
      renderPreview();
    });
    document.getElementById('regen-reg-digits')?.addEventListener('change', (e) => {
      state.digits = e.target.value;
      renderPreview();
    });
    document.getElementById('regen-reg-sort')?.addEventListener('change', (e) => {
      state.sortMode = e.target.value;
      renderPreview();
    });
    document.getElementById('regen-reg-current-only')?.addEventListener('change', (e) => {
      state.currentOnly = e.target.checked;
      renderPreview();
    });
    document.getElementById('regen-reg-skip-cis27')?.addEventListener('change', (e) => {
      state.skipNew27 = e.target.checked;
      renderPreview();
    });

    document.getElementById('btn-regen-reg-confirm')?.addEventListener('click', async () => {
      const plan = computePlan();
      if (plan.conflicts.length > 0) {
        UIComponents.showToast('Resolve ID collisions with skipped students before applying.', 'error');
        return;
      }
      const changed = plan.rows.filter((r) => r.changed);
      if (!changed.length) {
        UIComponents.showToast('All matching students already have these Register IDs.', 'info');
        return;
      }

      const ok = await UIComponents.confirm({
        title: `Regenerate ${changed.length} Register ID${changed.length === 1 ? '' : 's'}?`,
        message: `Register IDs will be updated to ${plan.rows[0].newNo} → ${plan.rows[plan.rows.length - 1].newNo} (${plan.skipped.length} student(s) skipped). Linked records in exam fees, seating, marks, attendance, leaves, pocket money, certificates, merits, and sickbay will be automatically synced.`,
        confirmText: `Update ${changed.length} Students`,
        icon: 'refresh-cw'
      });
      if (!ok) return;

      const btn = document.getElementById('btn-regen-reg-confirm');
      const setBtn = (label) => {
        if (!btn) return;
        btn.disabled = true;
        btn.textContent = label;
      };

      const newSet = new Set(changed.map((r) => r.newNo.toUpperCase()).filter(Boolean));
      const needsTempPass = changed.filter((r) => r.oldNo && newSet.has(r.oldNo.toUpperCase()));
      const tempFailedIds = new Set();
      const blockedTargets = new Set();

      // Pass 1: Vacate any old ID that is targeted by another student's new ID
      // so UNIQUE(admission_no) constraints never fail on chains or swaps.
      for (let i = 0; i < needsTempPass.length; i++) {
        const r = needsTempPass[i];
        setBtn(`Preparing (${i + 1}/${needsTempPass.length})...`);
        const tempId = `TMPREG-${String(r.student.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}-${Date.now().toString(36).slice(-4)}-${i}`;
        try {
          const res = await dbService.update('students', r.student.id, { admissionNo: tempId });
          if (res && res._syncError) throw new Error(res._syncError);
        } catch (err) {
          console.error('Regen Reg ID temp pass failed for', r.student.id, err);
          tempFailedIds.add(r.student.id);
          blockedTargets.add(r.oldNo.toUpperCase());
        }
      }

      // Pass 2: Apply final sequential Register IDs
      const idMap = new Map();
      const oldToNew = new Map();
      const succeeded = [];
      const failed = [];

      for (let i = 0; i < changed.length; i++) {
        const r = changed[i];
        if (tempFailedIds.has(r.student.id) || blockedTargets.has(r.newNo.toUpperCase())) {
          failed.push(r);
          continue;
        }
        setBtn(`Updating students (${i + 1}/${changed.length})...`);
        try {
          const res = await dbService.update('students', r.student.id, { admissionNo: r.newNo });
          if (res && res._syncError) throw new Error(res._syncError);
          idMap.set(r.student.id, { oldNo: r.oldNo, newNo: r.newNo });
          if (r.oldNo) oldToNew.set(r.oldNo.toLowerCase(), r.newNo);
          succeeded.push(r);
        } catch (err) {
          console.error('Regen Reg ID failed for', r.student.id, err);
          failed.push(r);
        }
      }

      // Cross-table sync for linked records containing admissionNo
      let syncedRecords = 0;
      if (succeeded.length > 0) {
        const resolveNewAdm = (sid, oldAdm) => {
          if (sid && idMap.has(sid)) return idMap.get(sid).newNo;
          const k = String(oldAdm || '').trim().toLowerCase();
          if (k && oldToNew.has(k)) return oldToNew.get(k);
          return null;
        };

        const simpleTables = [
          'exam_fee_payments',
          'exam_marks',
          'exam_assessments',
          'student_leaves',
          'pocket_money_transactions',
          'attendance_records',
          'certificates',
          'student_merits',
          'student_sick_logs'
        ];

        for (const tbl of simpleTables) {
          setBtn(`Syncing ${tbl.replace(/_/g, ' ')}...`);
          try {
            const rows = await dbService.select(tbl, null, true).catch(() => []);
            for (const row of (rows || [])) {
              const sid = row.studentId || row.student_id || '';
              const curAdm = row.admissionNo || row.admission_no || '';
              const targetAdm = resolveNewAdm(sid, curAdm);
              if (targetAdm && String(curAdm).trim() !== targetAdm) {
                const res = await dbService.update(tbl, row.id, { admissionNo: targetAdm }).catch(() => null);
                if (res && !res._syncError) syncedRecords++;
              }
            }
          } catch (err) {
            console.warn(`Cross-sync skipped for ${tbl}:`, err);
          }
        }

        // Sync seats[] JSON inside exam_day_arrangements
        setBtn('Syncing exam hall seating...');
        try {
          const arrs = await dbService.select('exam_day_arrangements', null, true).catch(() => []);
          for (const arr of (arrs || [])) {
            if (!Array.isArray(arr.seats) || !arr.seats.length) continue;
            let dirty = false;
            const nextSeats = arr.seats.map((seat) => {
              const sid = seat.studentId || seat.student_id || '';
              const curAdm = seat.admissionNo || seat.admission_no || '';
              const targetAdm = resolveNewAdm(sid, curAdm);
              if (targetAdm && String(curAdm).trim() !== targetAdm) {
                dirty = true;
                return { ...seat, admissionNo: targetAdm };
              }
              return seat;
            });
            if (dirty) {
              const res = await dbService.update('exam_day_arrangements', arr.id, { seats: nextSeats }).catch(() => null);
              if (res && !res._syncError) syncedRecords++;
            }
          }
        } catch (err) {
          console.warn('Cross-sync skipped for exam_day_arrangements:', err);
        }
      }

      await auditService.log('STUDENTS_REG_IDS_REGENERATED', 'STUDENTS', {
        updatedCount: succeeded.length,
        failedCount: failed.length,
        skippedCount: plan.skipped.length,
        syncedLinkedRecords: syncedRecords,
        prefix: plan.prefix,
        startNum: plan.startNum,
        sortMode: state.sortMode,
        currentOnly: state.currentOnly,
        skipNewIntake27: state.skipNew27,
        sample: succeeded.slice(0, 15).map((r) => ({ name: r.student.fullName, oldNo: r.oldNo, newNo: r.newNo }))
      });

      UIComponents.closeModal();
      if (failed.length > 0) {
        UIComponents.showToast(`Updated ${succeeded.length} Register ID(s), ${failed.length} failed (check console). Synced ${syncedRecords} linked record(s).`, 'warning');
      } else {
        UIComponents.showToast(`Regenerated ${succeeded.length} Register ID(s) and synced ${syncedRecords} linked record(s)!`, 'success');
      }
      if (container) await StudentModule.render(container);
    });
  }
}

export default StudentModule;
