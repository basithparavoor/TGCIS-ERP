import { institutionService } from './institution-service.js';
/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Staff & Human Resources Module
 *
 * Registry of every employee plus full lifecycle management:
 *   - appoint new staff (creates the record AND a real login),
 *   - edit staff details,
 *   - view / edit / resend / delete the issued login credentials,
 *   - select rows and run bulk actions (delete / activate / deactivate / export),
 *   - delete a staff member together with their login.
 */

import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h } from './config.js';
import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { PermissionEngine, CAPABILITIES } from './permission-engine.js';
import { staffService } from './staff-service.js';
import { exportPdf, downloadCsv, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg } from './export-utils.js';

const ROLE_OPTIONS = [
  { value: 'teacher', label: 'Teaching Faculty' },
  { value: 'coordinator', label: 'Academic Coordinator' },
  { value: 'finance', label: 'Finance & Accounts' },
  { value: 'hr', label: 'HR & Administration' },
  { value: 'librarian', label: 'Librarian' },
  { value: 'operations', label: 'Operations & Transport' },
  { value: 'office_boy', label: 'Office Boy (Admission Data Entry)' },
  { value: 'principal', label: 'Principal' }
];

const ROLE_LABELS = ROLE_OPTIONS.reduce((acc, r) => {
  acc[r.value] = r.label;
  return acc;
}, {});

const esc = (v) => UIComponents.escapeHtml(v);

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB');
}

export class StaffModule {
  static async render(container) {
    const canManage = PermissionEngine.can(CAPABILITIES.MANAGE_STAFF);

    let staff = [];
    let profiles = [];
    let credentials = [];
    try {
      [staff, profiles] = await Promise.all([
        dbService.select('staff').catch(() => []),
        dbService.select('profiles').catch(() => [])
      ]);
    } catch (e) {
      staff = [];
    }
    // Also surface any user assigned a staff/teacher role in User & Permissions (profiles)
    // so promoted teachers ALWAYS appear immediately in Staff & HR.
    const existingEmails = new Set((staff || []).map((x) => String(x.email || '').toLowerCase().trim()).filter(Boolean));
    const existingIds = new Set((staff || []).map((x) => String(x.id || '').trim()).filter(Boolean));
    const excludedRoles = new Set(['student', 'parent', 'pending', 'rejected', '']);
    const mergedStaff = [...(staff || [])];
    (profiles || []).forEach((pr) => {
      const r = String(pr.role || '').toLowerCase().trim();
      if (excludedRoles.has(r)) return;
      const em = String(pr.email || '').toLowerCase().trim();
      const pid = String(pr.id || '').trim();
      if ((pid && existingIds.has(pid)) || (em && existingEmails.has(em))) return;
      const nm = String(pr.name || pr.fullName || em.split('@')[0] || 'Staff Member').trim();
      mergedStaff.push({
        id: pr.id,
        empId: pr.tgiId || pr.tgi_id || `USR-${String(pr.id || '').slice(0, 6).toUpperCase()}`,
        name: nm,
        email: pr.email || '',
        phone: pr.phone || '',
        role: r,
        department: r === 'teacher' ? 'Academics' : (r === 'finance' || r === 'accountant' ? 'Finance & Accounts' : 'Administration'),
        designation: pr.title || pr.designation || ROLE_LABELS[r] || r.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        status: pr.isActive === false ? 'Inactive' : 'Active',
        school_id: pr.school_id || pr.schoolId || null,
        avatar: pr.avatar || '',
        _fromProfile: true
      });
      if (pid) existingIds.add(pid);
      if (em) existingEmails.add(em);
    });
    staff = mergedStaff;
    if (canManage) {
      try {
        credentials = await staffService.listCredentials();
      } catch (e) {
        credentials = [];
      }
    }
    const credByStaff = credentials.reduce((acc, c) => {
      if (c.staffId) acc[c.staffId] = c;
      return acc;
    }, {});

    const activeSchoolId = String(institutionService.getActiveSchoolId() || '').toLowerCase();
    staff = (activeSchoolId && activeSchoolId !== 'all')
      ? staff.filter((s) => {
          const sid = String(s.school_id || s.schoolId || '').toLowerCase();
          return !sid || sid === 'all' || sid === activeSchoolId;
        })
      : staff;
    this._staff = staff;
    this._credByStaff = credByStaff;

    const teachingCount = staff.filter((s) => s.role === 'teacher').length;
    const supportCount = Math.max(0, staff.length - teachingCount);
    const payrollTotal = staff.reduce((sum, s) => sum + (parseFloat(s.basicPay) || 0), 0);

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Staff & Human Resources',
          subtitle: 'Faculty registry, departments, designations, employment contracts and login credentials.',
          breadcrumbs: [{ label: 'Staff & HR' }],
          badge: `${staff.length} Employees`,
          actionsHtml: `
            <button class="btn btn-secondary" id="btn-staff-payroll-summary" style="color:#1A659F; border-color:rgba(26,101,159,0.35);"><i data-lucide="receipt"></i> Monthly Payroll</button>
            <button class="btn btn-secondary" id="btn-export-staff"><i data-lucide="file-spreadsheet"></i> Export CSV</button>
            ${canManage ? '<button class="btn btn-primary" id="btn-add-staff"><i data-lucide="user-plus"></i> Appoint New Staff</button>' : ''}
          `
        })}

      <div class="kpi-grid">
        ${UIComponents.renderKpiCard({ title: 'Total Faculty & Staff', value: `${staff.length}`, icon: 'briefcase', color: 'blue', subtitle: 'Permanent & Contracted' })}
        ${UIComponents.renderKpiCard({ title: 'Teaching Faculty', value: `${teachingCount}`, icon: 'graduation-cap', color: 'emerald', subtitle: 'High School & Secondary' })}
        ${UIComponents.renderKpiCard({ title: 'Non-Teaching / Support', value: `${supportCount}`, icon: 'wrench', color: 'amber', subtitle: 'Admin, Lab & Transport' })}
        ${UIComponents.renderKpiCard({ title: 'Monthly Payroll Budget', value: `₹ ${payrollTotal.toLocaleString()}`, icon: 'wallet', color: 'rose', subtitle: 'Authorized CTC' })}
      </div>

      <div class="card">
        <div class="card-header" style="flex-wrap:wrap; gap:12px;">
          <div>
            <h3 class="card-title">Employees Directory</h3>
            <p class="card-desc">Select rows for bulk actions, click <strong>Edit</strong> to change details or <strong>Login</strong> to view the issued credentials.</p>
          </div>
        </div>

        ${canManage ? `
        <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:12px;">
          <button class="btn btn-secondary btn-sm" id="btn-staff-select-all"><i data-lucide="check-square"></i> Select All</button>
          <button class="btn btn-secondary btn-sm" id="btn-staff-clear">Clear</button>
          <button class="btn btn-secondary btn-sm" id="btn-staff-bulk-activate"><i data-lucide="check-circle"></i> Set Active</button>
          <button class="btn btn-secondary btn-sm" id="btn-staff-bulk-deactivate"><i data-lucide="pause-circle"></i> Set Inactive</button>
          <button class="btn btn-secondary btn-sm" id="btn-staff-bulk-export"><i data-lucide="download"></i> Export Selected</button>
          <button class="btn btn-secondary btn-sm" id="btn-staff-bulk-delete" style="color:#ef4444;"><i data-lucide="trash-2"></i> Delete Selected (<span id="staff-selected-count">0</span>)</button>
        </div>` : ''}

        <div class="table-responsive">
          <table class="tms-table" id="staff-table">
            <thead>
              <tr>
                ${canManage ? '<th style="width:34px;"><input type="checkbox" id="staff-select-all"></th>' : ''}
                <th>Emp ID</th>
                <th>Employee</th>
                <th>Department</th>
                <th>Designation</th>
                <th>Role</th>
                <th>Phone</th>
                <th>Joined</th>
                <th>Status</th>
                <th>Login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${staff.length ? staff.map((emp) => {
                const cred = credByStaff[emp.id];
                return `
                <tr data-id="${esc(emp.id)}">
                  ${canManage ? `<td><input type="checkbox" class="staff-row-check" value="${esc(emp.id)}"></td>` : ''}
                  <td><span class="font-mono" style="font-weight: 600;">${esc(emp.empId)}</span></td>
                  <td>
                    <strong>${esc(emp.name)}</strong>
                    <div style="font-size: 0.75rem; color: var(--text-muted);">${esc(emp.email)}</div>
                    ${emp.school_id || emp.schoolId ? `<span class="badge staff-campus-badge" style="font-size:0.65rem; background:#eff6ff; color:#2563eb; border:1px solid #bfdbfe; font-weight:700; text-transform:uppercase; margin-top:2px; display:inline-block;"><i data-lucide="school" class="ui-ico" style="width:11px;height:11px;margin-right:3px;"></i>${esc(institutionService.getSchool(emp.school_id || emp.schoolId)?.shortName || emp.school_id || emp.schoolId)}</span>` : ''}
                  </td>
                  <td>${esc(emp.department)}</td>
                  <td><strong>${esc(emp.designation)}</strong></td>
                  <td>${esc(ROLE_LABELS[emp.role] || emp.role || '—')}</td>
                  <td class="font-mono" style="font-size: 0.82rem;">${esc(emp.phone)}</td>
                  <td>${fmtDate(emp.joiningDate)}</td>
                  <td><span class="badge ${emp.status === 'Active' ? 'badge-success' : 'badge-warning'}">${esc(emp.status || '—')}</span></td>
                  <td>
                    ${cred
                      ? `<span class="font-mono" style="font-size:0.78rem;">${esc(cred.username)}</span>`
                      : '<span style="color:var(--text-muted);font-size:0.78rem;">No login</span>'}
                  </td>
                  <td style="white-space:nowrap;">
                    ${canManage ? `
                      <button class="btn btn-secondary btn-sm btn-payroll-staff" data-id="${esc(emp.id)}" title="Attendance &amp; Salary Slip PDF" style="color:#1A659F;"><i data-lucide="receipt"></i></button>
                      <button class="btn btn-secondary btn-sm btn-edit-staff" data-id="${esc(emp.id)}" title="Edit details"><i data-lucide="pencil"></i></button>
                      <button class="btn btn-secondary btn-sm btn-login-staff" data-id="${esc(emp.id)}" title="Login credentials"><i data-lucide="key-round"></i></button>
                      <button class="btn btn-secondary btn-sm btn-del-staff" data-id="${esc(emp.id)}" title="Delete staff" style="color:#ef4444;"><i data-lucide="trash-2"></i></button>
                    ` : `
                      <button class="btn btn-secondary btn-sm btn-payroll-staff" data-id="${esc(emp.id)}" title="View Salary Slip"><i data-lucide="receipt"></i></button>
                    `}
                  </td>
                </tr>`;
              }).join('') : `
                <tr>
                  <td colspan="${canManage ? 11 : 10}" style="text-align: center; color: var(--text-muted); padding: 30px;">No records available yet.</td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

    this.bindEvents(container, canManage);
    UIComponents.refreshIcons();
  }

  static bindEvents(container, canManage) {
    const staff = this._staff || [];

    const addBtn = container.querySelector('#btn-add-staff');
    if (addBtn) addBtn.addEventListener('click', () => this.openStaffModal(null, container));

    container.querySelector('#btn-staff-payroll-summary')?.addEventListener('click', () => {
      this.openPayrollModal(null);
    });

    container.querySelectorAll('.btn-payroll-staff').forEach((b) =>
      b.addEventListener('click', () => {
        const emp = staff.find((s) => s.id === b.dataset.id);
        if (emp) this.openPayrollModal(emp);
      }));

    container.querySelectorAll('.btn-edit-staff').forEach((b) =>
      b.addEventListener('click', () => {
        const emp = staff.find((s) => s.id === b.dataset.id);
        if (emp) this.openStaffModal(emp, container);
      }));

    container.querySelectorAll('.btn-login-staff').forEach((b) =>
      b.addEventListener('click', () => {
        const emp = staff.find((s) => s.id === b.dataset.id);
        if (emp) this.openCredentialsModal(emp, container);
      }));

    container.querySelectorAll('.btn-del-staff').forEach((b) =>
      b.addEventListener('click', () => {
        const emp = staff.find((s) => s.id === b.dataset.id);
        if (emp) this.deleteStaff([emp], container);
      }));

    const exportBtn = container.querySelector('#btn-export-staff');
    if (exportBtn) exportBtn.addEventListener('click', () => this.exportCsv(staff));

    if (!canManage) return;

    const checked = () => Array.from(container.querySelectorAll('.staff-row-check:checked')).map((c) => c.value);
    const syncCount = () => {
      const el = container.querySelector('#staff-selected-count');
      if (el) el.innerText = checked().length;
    };
    container.querySelectorAll('.staff-row-check').forEach((c) => c.addEventListener('change', syncCount));

    const selectAllBox = container.querySelector('#staff-select-all');
    if (selectAllBox) {
      selectAllBox.addEventListener('change', () => {
        container.querySelectorAll('.staff-row-check').forEach((c) => { c.checked = selectAllBox.checked; });
        syncCount();
      });
    }
    const selectAllBtn = container.querySelector('#btn-staff-select-all');
    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        container.querySelectorAll('.staff-row-check').forEach((c) => { c.checked = true; });
        syncCount();
      });
    }
    const clearBtn = container.querySelector('#btn-staff-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        container.querySelectorAll('.staff-row-check').forEach((c) => { c.checked = false; });
        syncCount();
      });
    }

    const selectedStaff = () => staff.filter((s) => checked().includes(s.id));

    const bulkDelete = container.querySelector('#btn-staff-bulk-delete');
    if (bulkDelete) {
      bulkDelete.addEventListener('click', () => {
        const rows = selectedStaff();
        if (!rows.length) { UIComponents.showToast('Select at least one staff member.', 'warning'); return; }
        this.deleteStaff(rows, container);
      });
    }

    const bulkActivate = container.querySelector('#btn-staff-bulk-activate');
    if (bulkActivate) bulkActivate.addEventListener('click', () => this.bulkSetStatus(selectedStaff(), 'Active', container));

    const bulkDeactivate = container.querySelector('#btn-staff-bulk-deactivate');
    if (bulkDeactivate) bulkDeactivate.addEventListener('click', () => this.bulkSetStatus(selectedStaff(), 'Inactive', container));

    const bulkExport = container.querySelector('#btn-staff-bulk-export');
    if (bulkExport) {
      bulkExport.addEventListener('click', () => {
        const rows = selectedStaff();
        if (!rows.length) { UIComponents.showToast('Select at least one staff member.', 'warning'); return; }
        this.exportCsv(rows);
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Create / Edit                                                       */
  /* ------------------------------------------------------------------ */

  static nextEmpId(existing) {
    const maxSeq = existing.reduce((max, s) => {
      const m = String(s.empId || '').match(/(\d+)\s*$/);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    return `TMS-EMP-${(maxSeq + 1).toString().padStart(3, '0')}`;
  }

  static openStaffModal(emp, container) {
    const isEdit = !!emp;
    const e = emp || {};
    const classes = ['', ...(TMS_CONFIG.academic && TMS_CONFIG.academic.classes ? TMS_CONFIG.academic.classes : [])];
    const sections = ['', ...(TMS_CONFIG.academic && TMS_CONFIG.academic.sections ? TMS_CONFIG.academic.sections : ['A', 'B', 'C'])];

    const bodyHtml = `
      <form id="form-new-staff">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px;">
          <div class="form-group" style="grid-column: 1 / -1;">
            <label class="form-label">Campus / School Branch *</label>
            <select class="form-select" id="stf-school" style="font-weight:700;">
              ${institutionService.getSchools().map(sc => `<option value="${sc.id}" ${(e.school_id === sc.id || e.schoolId === sc.id || (!e.school_id && institutionService.getActiveSchoolId() === sc.id)) ? 'selected' : ''}>${esc(sc.name)} (${esc(sc.code || sc.shortName || sc.id)})</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Full Name *</label>
            <input class="form-input" id="stf-name" required value="${esc(e.name || '')}" placeholder="e.g. Mrs. Khadija Beevi">
          </div>
          <div class="form-group">
            <label class="form-label">Official Email *</label>
            <input type="email" class="form-input" id="stf-email" required value="${esc(e.email || '')}" placeholder="khadija@thaibaschool.edu.in">
            <span style="font-size:0.7rem; color:var(--text-subtle);">This becomes their sign-in account e-mail.</span>
          </div>
          <div class="form-group">
            <label class="form-label">Role Category</label>
            <select class="form-select" id="stf-role">
              ${ROLE_OPTIONS.map((r) => `<option value="${esc(r.value)}" ${e.role === r.value ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Department *</label>
            <input class="form-input" id="stf-dept" required value="${esc(e.department || '')}" placeholder="e.g. Science / English / IT">
          </div>
          <div class="form-group">
            <label class="form-label">Designation *</label>
            <input class="form-input" id="stf-desig" required value="${esc(e.designation || '')}" placeholder="e.g. PGT Physics">
          </div>
          <div class="form-group">
            <label class="form-label">Phone Number</label>
            <input class="form-input" id="stf-phone" value="${esc(e.phone || '')}" placeholder="+91 98470 12345">
          </div>
          <div class="form-group">
            <label class="form-label">Basic Salary (₹)</label>
            <input type="number" class="form-input" id="stf-salary" value="${e.basicPay != null ? esc(e.basicPay) : ''}" placeholder="35000">
          </div>
          <div class="form-group">
            <label class="form-label">Joining Date</label>
            <input type="date" class="form-input" id="stf-joining" value="${esc((e.joiningDate || new Date().toISOString()).slice(0, 10))}">
          </div>
          <div class="form-group">
            <label class="form-label">Assigned Class</label>
            <select class="form-select" id="stf-class">
              ${classes.map((c) => `<option value="${esc(c)}" ${e.assignedClass === c ? 'selected' : ''}>${c ? esc(c) : '—'}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Assigned Section</label>
            <select class="form-select" id="stf-section">
              ${sections.map((s) => `<option value="${esc(s)}" ${e.assignedSection === s ? 'selected' : ''}>${s || '—'}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Employment Status</label>
            <select class="form-select" id="stf-status">
              <option ${e.status === 'Active' || !e.status ? 'selected' : ''}>Active</option>
              <option ${e.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
              <option ${e.status === 'On Leave' ? 'selected' : ''}>On Leave</option>
              <option ${e.status === 'Resigned' ? 'selected' : ''}>Resigned</option>
            </select>
          </div>
          ${isEdit ? '' : `
          <div class="form-group" style="grid-column:1/-1; border-top:1px solid var(--border-color); padding-top:12px;">
            <label class="form-label">Login Credentials</label>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
              <input class="form-input font-mono" id="stf-username" placeholder="Username (auto-generated if blank)">
              <input class="form-input font-mono" id="stf-password" placeholder="Password (auto-generated if blank)">
            </div>
            <span style="font-size:0.72rem; color:var(--text-subtle);">A username and password are generated automatically, shown to you after saving, and listed in Admin → Users &amp; Roles.</span>
          </div>`}
        </div>
      </form>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" id="btn-cancel-staff">Cancel</button>
      <button class="btn btn-primary" id="btn-save-staff"><i data-lucide="save"></i> ${isEdit ? 'Save Changes' : 'Issue Appointment'}</button>
    `;

    UIComponents.openModal({
      title: isEdit ? `Edit Staff — ${e.name || ''}` : 'Appoint New Staff Member',
      bodyHtml,
      footerHtml
    });

    document.getElementById('btn-cancel-staff').addEventListener('click', () => UIComponents.closeModal());
    document.getElementById('btn-save-staff').addEventListener('click', async () => {
      if (isEdit) await this.saveStaffEdit(e, container);
      else await this.createStaff(container);
    });
    UIComponents.refreshIcons();
  }

  static readStaffForm() {
    return {
      name: document.getElementById('stf-name').value.trim(),
      email: document.getElementById('stf-email').value.trim(),
      role: document.getElementById('stf-role').value,
      department: document.getElementById('stf-dept').value.trim(),
      designation: document.getElementById('stf-desig').value.trim(),
      phone: document.getElementById('stf-phone').value.trim(),
      basicPay: parseFloat(document.getElementById('stf-salary').value) || 0,
      joiningDate: document.getElementById('stf-joining').value,
      assignedClass: document.getElementById('stf-class').value,
      assignedSection: document.getElementById('stf-section').value,
      status: document.getElementById('stf-status').value,
      school_id: document.getElementById('stf-school')?.value || (institutionService.getActiveSchoolId() === 'all' ? 'tps' : institutionService.getActiveSchoolId()),
      schoolId: document.getElementById('stf-school')?.value || (institutionService.getActiveSchoolId() === 'all' ? 'tps' : institutionService.getActiveSchoolId())
    };
  }

  static async createStaff(container) {
    const form = this.readStaffForm();
    if (!form.name || !form.email) {
      UIComponents.showToast('Please enter the employee name and email.', 'warning');
      return;
    }

    const usernameInput = document.getElementById('stf-username');
    const passwordInput = document.getElementById('stf-password');
    const customUsername = usernameInput ? usernameInput.value.trim() : '';
    const customPassword = passwordInput ? passwordInput.value : '';

    const existing = this._staff || [];
    if (existing.some((s) => String(s.email || '').toLowerCase() === form.email.toLowerCase())) {
      UIComponents.showToast('A staff member with this email already exists.', 'warning');
      return;
    }
    if (customUsername && await staffService.usernameTaken(customUsername)) {
      UIComponents.showToast('That username is already taken. Please choose another.', 'warning');
      return;
    }

    const empId = this.nextEmpId(existing);

    const record = await dbService.insert('staff', {
      empId,
      name: form.name,
      email: form.email,
      role: form.role,
      department: form.department,
      designation: form.designation,
      phone: form.phone,
      basicPay: form.basicPay,
      joiningDate: form.joiningDate || null,
      assignedClass: form.assignedClass || null,
      assignedSection: form.assignedSection || null,
      status: form.status || 'Active'
    });

    if (record._syncError) {
      UIComponents.showToast(`Appointment could not be saved: ${record._syncError}`, 'danger');
      return;
    }

    UIComponents.showToast('Staff saved. Creating login…', 'info');

    const provision = await staffService.provision({
      staffId: record.id,
      name: form.name,
      email: form.email,
      role: form.role,
      title: form.designation,
      department: form.department,
      assignedClass: form.assignedClass || null,
      assignedSection: form.assignedSection || null,
      username: customUsername || null,
      password: customPassword || null
    });

    if (provision.userId) {
      await dbService.update('staff', record.id, { userId: provision.userId });
    }

    await auditService.log('STAFF_APPOINTED', 'HR', {
      empId, name: form.name, designation: form.designation, department: form.department,
      username: provision.username || null, loginCreated: !!provision.userId
    }, record.id);

    UIComponents.closeModal();

    if (provision.userId) {
      this.showCredentialsModal({
        name: form.name,
        email: form.email,
        username: provision.username,
        password: provision.password,
        title: 'Staff Login Created'
      });
      UIComponents.showToast(`${form.name} appointed — login created and added to Users & Roles.`, 'success');
    } else {
      UIComponents.showToast(
        `Staff saved, but the login could not be created: ${provision.error || 'unknown error'}`,
        'warning'
      );
      if (provision.profileError) console.warn('Profile provisioning issue:', provision.profileError);
    }

    await StaffModule.render(container);
  }

  static async saveStaffEdit(emp, container) {
    const form = this.readStaffForm();
    if (!form.name || !form.email) {
      UIComponents.showToast('Please enter the employee name and email.', 'warning');
      return;
    }

    const updated = await dbService.update('staff', emp.id, {
      name: form.name,
      email: form.email,
      role: form.role,
      department: form.department,
      designation: form.designation,
      phone: form.phone,
      basicPay: form.basicPay,
      joiningDate: form.joiningDate || null,
      assignedClass: form.assignedClass || null,
      assignedSection: form.assignedSection || null,
      status: form.status
    });

    if (updated && updated._syncError) {
      UIComponents.showToast(`Could not save changes: ${updated._syncError}`, 'danger');
      return;
    }

    // Keep the linked login profile (Users & Roles) in sync.
    if (emp.userId) {
      await staffService.applyProfile(emp.userId, {
        name: form.name,
        email: form.email,
        role: form.role,
        title: form.designation,
        department: form.department,
        assignedClass: form.assignedClass || null,
        assignedSection: form.assignedSection || null
      });
      const cred = (this._credByStaff || {})[emp.id];
      if (cred && form.email && form.email !== cred.email) {
        await staffService.updateCredentials(cred, { email: form.email });
      }
    }

    await auditService.log('STAFF_UPDATED', 'HR', { staffId: emp.id, name: form.name, role: form.role }, emp.id);
    UIComponents.showToast('Staff details updated.', 'success');
    UIComponents.closeModal();
    await StaffModule.render(container);
  }

  /* ------------------------------------------------------------------ */
  /* Credentials                                                         */
  /* ------------------------------------------------------------------ */

  static showCredentialsModal({ name, email, username, password, title }) {
    const bodyHtml = `
      <div style="border:1.5px dashed #b45309; border-radius:10px; padding:16px; background:#fffbeb;">
        <div style="font-weight:800; font-size:1rem; margin-bottom:10px;">${esc(title || 'Login Credentials')}</div>
        <table class="tms-table" style="font-size:0.9rem; background:transparent;">
          <tbody>
            <tr><th style="text-align:left;">Name</th><td>${esc(name || '—')}</td></tr>
            <tr><th style="text-align:left;">Username</th><td><strong class="font-mono" id="cred-out-username">${esc(username || '—')}</strong></td></tr>
            <tr><th style="text-align:left;">Password</th><td><strong class="font-mono" id="cred-out-password">${esc(password || '—')}</strong></td></tr>
            <tr><th style="text-align:left;">Sign-in e-mail</th><td class="font-mono">${esc(email || '—')}</td></tr>
          </tbody>
        </table>
        <p style="font-size:0.78rem; color:#92400e; margin-top:10px;">
          Note these down and hand them to the staff member. They can sign in with the username or the e-mail above.
          The account also appears in Admin → Users &amp; Roles.
        </p>
      </div>
    `;
    const footerHtml = `
      <button class="btn btn-secondary" id="cred-copy"><i data-lucide="copy"></i> Copy</button>
      <button class="btn btn-secondary" id="cred-print"><i data-lucide="printer"></i> Print Slip</button>
      <button class="btn btn-primary" id="cred-done">Done</button>
    `;
    UIComponents.openModal({ title: 'Staff Login Credentials', bodyHtml, footerHtml });

    document.getElementById('cred-done').addEventListener('click', () => UIComponents.closeModal());
    document.getElementById('cred-copy').addEventListener('click', async () => {
      const text = `THAIBA COLLEGE OF INTEGRATED STUDIES — Staff Login\nName: ${name}\nUsername: ${username}\nPassword: ${password}\nE-mail: ${email}`;
      try {
        await navigator.clipboard.writeText(text);
        UIComponents.showToast('Credentials copied.', 'success');
      } catch (e) {
        UIComponents.showToast('Copy failed — please note them manually.', 'warning');
      }
    });
    document.getElementById('cred-print').addEventListener('click', () => {
      const filename = `TMS_Staff_Login_${(username || 'staff').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const portalUrl = (typeof window !== 'undefined' && window.location.origin) ? `${window.location.origin}/login` : 'https://tgcis.clubad.space/login';
      const body = `
        <div style="border: 1.5px solid #16a34a; background: #f0fdf4; border-radius: 8px; padding: 14px 18px; margin-bottom: 18px;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #bbf7d0; padding-bottom: 6px; margin-bottom: 10px;">
            <div style="font-size: 12px; font-weight: 800; color: #166534; text-transform: uppercase;">
              <i data-lucide="lock" class="ui-ico" style="width:15px;height:15px;margin-right:5px;"></i>Faculty &amp; Staff Authorized Portal Access Slip
            </div>
            <span class="badge badge-success" style="font-size: 9px;">CONFIDENTIAL</span>
          </div>

          <table style="width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 12px;">
            <tbody>
              <tr>
                <th style="width: 28%; padding: 6px 10px; text-align: left; background: #f8fafc; border: 1px solid #cbd5e1;">Staff Member Name</th>
                <td style="padding: 6px 10px; border: 1px solid #cbd5e1;"><strong>${esc(name || '—')}</strong></td>
              </tr>
              <tr>
                <th style="padding: 6px 10px; text-align: left; background: #f8fafc; border: 1px solid #cbd5e1;">Sign-In Username</th>
                <td style="padding: 6px 10px; border: 1px solid #cbd5e1;"><strong class="font-mono" style="font-size: 13px; color: #15803d; background: #fff; padding: 2px 8px; border: 1px solid #86efac; border-radius: 4px;">${esc(username)}</strong></td>
              </tr>
              <tr>
                <th style="padding: 6px 10px; text-align: left; background: #f8fafc; border: 1px solid #cbd5e1;">Temporary Password</th>
                <td style="padding: 6px 10px; border: 1px solid #cbd5e1;"><strong class="font-mono" style="font-size: 13px; color: #0f172a; background: #fff; padding: 2px 8px; border: 1px solid #86efac; border-radius: 4px;">${esc(password)}</strong></td>
              </tr>
              <tr>
                <th style="padding: 6px 10px; text-align: left; background: #f8fafc; border: 1px solid #cbd5e1;">Sign-in Email</th>
                <td style="padding: 6px 10px; border: 1px solid #cbd5e1; font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;">${esc(email)}</td>
              </tr>
              <tr>
                <th style="padding: 6px 10px; text-align: left; background: #f8fafc; border: 1px solid #cbd5e1;">Portal Access URL</th>
                <td style="padding: 6px 10px; border: 1px solid #cbd5e1; font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif; color: #15803d;"><strong>${esc(portalUrl)}</strong></td>
              </tr>
            </tbody>
          </table>

          <div style="font-size: 9px; color: #475569; line-height: 1.4; background: #ffffff; padding: 8px 12px; border: 1px dashed #cbd5e1; border-radius: 6px;">
            <strong>Security Notice:</strong> Keep these credentials strictly confidential. Sign in to update your security settings. All administrative operations are logged in the campus audit trail.
          </div>
        </div>
      `;
      exportPdf(filename, body, {
        filename,
        title: 'Staff Portal Authentication Credential Slip',
        subtitle: `Issued To: ${name || 'Staff'}`,
        badge: 'Confidential Issue',
        showHeader: true,
        showFooter: true,
        signatures: ['Authorized Administrator', 'Staff Member Acknowledgement']
      });
    });
    UIComponents.refreshIcons();
  }

  static async openCredentialsModal(emp, container) {
    let cred = await staffService.getCredentials(emp.id);

    if (!cred) {
      const bodyHtml = `
        <p style="margin-bottom:14px;">No login has been issued for <strong>${esc(emp.name)}</strong> yet.</p>
        <div class="form-group">
          <label class="form-label">Username (blank = auto)</label>
          <input class="form-input font-mono" id="cu-username">
        </div>
        <div class="form-group">
          <label class="form-label">Password (blank = auto)</label>
          <input class="form-input font-mono" id="cu-password">
        </div>
      `;
      const footerHtml = `
        <button class="btn btn-secondary" id="cu-cancel">Cancel</button>
        <button class="btn btn-primary" id="cu-create"><i data-lucide="user-plus"></i> Create Login</button>
      `;
      UIComponents.openModal({ title: `Login — ${emp.name}`, bodyHtml, footerHtml });
      document.getElementById('cu-cancel').addEventListener('click', () => UIComponents.closeModal());
      document.getElementById('cu-create').addEventListener('click', async () => {
        const username = document.getElementById('cu-username').value.trim() || null;
        const password = document.getElementById('cu-password').value || null;
        const res = await staffService.provision({
          staffId: emp.id,
          name: emp.name,
          email: emp.email,
          role: emp.role,
          title: emp.designation,
          department: emp.department,
          assignedClass: emp.assignedClass,
          assignedSection: emp.assignedSection,
          username,
          password
        });
        if (!res.userId) {
          UIComponents.showToast(`Could not create the login: ${res.error || 'unknown error'}`, 'danger');
          return;
        }
        await dbService.update('staff', emp.id, { userId: res.userId });
        await auditService.log('STAFF_LOGIN_CREATED', 'HR', { staffId: emp.id, username: res.username }, emp.id);
        UIComponents.closeModal();
        this.showCredentialsModal({ name: emp.name, email: emp.email, username: res.username, password: res.password, title: 'Staff Login Created' });
        await StaffModule.render(container);
      });
      UIComponents.refreshIcons();
      return;
    }

    cred = { ...cred };
    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px;">
        <div class="form-group">
          <label class="form-label">Username</label>
          <input class="form-input font-mono" id="cu-username" value="${esc(cred.username || '')}">
        </div>
        <div class="form-group">
          <label class="form-label">Sign-in e-mail</label>
          <input class="form-input font-mono" id="cu-email" value="${esc(cred.email || emp.email || '')}">
        </div>
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Password</label>
          <input class="form-input font-mono" id="cu-password" value="${esc(cred.password || '')}">
          <span style="font-size:0.72rem; color:var(--text-subtle);">Changing the password here also updates the real sign-in password.</span>
        </div>
        <div style="grid-column:1/-1; font-size:0.78rem; color:var(--text-muted);">
          Linked user account: <span class="font-mono">${esc(cred.userId || 'not linked')}</span>
        </div>
        ${cred.userId ? '' : `
        <div style="grid-column:1/-1; padding:10px 12px; border-radius:8px; background:#fffbeb; border:1px solid #fcd34d; color:#92400e; font-size:0.78rem;">
          This login has not been created in the authentication system yet. Click
          <strong>Activate Login</strong> to create it (needed before the staff member can sign in).
        </div>`}
      </div>
    `;
    const footerHtml = `
      <button class="btn btn-secondary" id="cu-cancel">Close</button>
      ${cred.userId ? '' : '<button class="btn btn-primary" id="cu-activate"><i data-lucide="key-round"></i> Activate Login</button>'}
      <button class="btn btn-secondary" id="cu-delete" style="color:#ef4444;"><i data-lucide="trash-2"></i> Delete Login</button>
      <button class="btn btn-primary" id="cu-save"><i data-lucide="save"></i> Save Credentials</button>
    `;
    UIComponents.openModal({ title: `Login — ${emp.name}`, bodyHtml, footerHtml });

    document.getElementById('cu-cancel').addEventListener('click', () => UIComponents.closeModal());

    const activateBtn = document.getElementById('cu-activate');
    if (activateBtn) {
      activateBtn.addEventListener('click', async () => {
        activateBtn.disabled = true;
        activateBtn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> Activating…';
        UIComponents.refreshIcons();
        const username = document.getElementById('cu-username').value.trim() || cred.username;
        const email = document.getElementById('cu-email').value.trim() || cred.email;
        const password = document.getElementById('cu-password').value || cred.password;
        const res = await staffService.provision({
          staffId: emp.id,
          name: emp.name,
          email,
          role: emp.role,
          title: emp.designation,
          department: emp.department,
          assignedClass: emp.assignedClass,
          assignedSection: emp.assignedSection,
          username,
          password
        });
        if (!res.userId) {
          UIComponents.showToast(`Could not activate the login: ${res.error || 'unknown error'}`, 'danger');
          activateBtn.disabled = false;
          activateBtn.innerHTML = '<i data-lucide="key-round"></i> Activate Login';
          UIComponents.refreshIcons();
          return;
        }
        await dbService.update('staff', emp.id, { userId: res.userId });
        await auditService.log('STAFF_LOGIN_ACTIVATED', 'HR', { staffId: emp.id, username: res.username }, emp.id);
        UIComponents.closeModal();
        this.showCredentialsModal({ name: emp.name, email, username: res.username, password: res.password, title: 'Staff Login Activated' });
        await StaffModule.render(container);
      });
    }
    document.getElementById('cu-save').addEventListener('click', async () => {
      const username = document.getElementById('cu-username').value.trim();
      const email = document.getElementById('cu-email').value.trim();
      const password = document.getElementById('cu-password').value;
      if (!username || !email) { UIComponents.showToast('Username and e-mail are required.', 'warning'); return; }
      const res = await staffService.updateCredentials(cred, { username, email, password, role: emp.role });
      if (res.error) { UIComponents.showToast(`Could not save credentials: ${res.error}`, 'danger'); return; }
      await auditService.log('STAFF_CREDENTIALS_UPDATED', 'HR', { staffId: emp.id, username }, emp.id);
      UIComponents.showToast('Credentials updated.', 'success');
      UIComponents.closeModal();
      await StaffModule.render(container);
    });
    document.getElementById('cu-delete').addEventListener('click', async () => {
      if (!confirm('Delete this staff login? The staff record will be kept but they will no longer be able to sign in.')) return;
      await staffService.removeCredentials(emp.id);
      const del = await staffService.deleteUserAccount(cred.userId);
      if (!del.success) UIComponents.showToast(`Credentials removed, but the login account could not be deleted: ${del.error}`, 'warning');
      if (del.success) await dbService.update('staff', emp.id, { userId: null });
      await auditService.log('STAFF_CREDENTIALS_DELETED', 'HR', { staffId: emp.id }, emp.id);
      UIComponents.showToast('Staff login deleted.', 'success');
      UIComponents.closeModal();
      await StaffModule.render(container);
    });
    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Delete / bulk                                                       */
  /* ------------------------------------------------------------------ */

  static async deleteStaff(rows, container) {
    const names = rows.map((r) => r.name).join(', ');
    const label = rows.length === 1 ? `Delete ${names}?` : `Delete ${rows.length} staff members?`;
    if (!confirm(`${label}\n\nThis removes their employee record, login credentials and portal account. This cannot be undone.`)) return;

    for (const emp of rows) {
      // eslint-disable-next-line no-await-in-loop
      const cred = await staffService.getCredentials(emp.id);
      // eslint-disable-next-line no-await-in-loop
      if (cred) await staffService.removeCredentials(emp.id);
      // eslint-disable-next-line no-await-in-loop
      const del = await staffService.deleteUserAccount(emp.userId || (cred && cred.userId));
      if (!del.success && del.error) {
        UIComponents.showToast(`Login for ${emp.name} could not be removed: ${del.error}`, 'warning');
      }
      // eslint-disable-next-line no-await-in-loop
      await dbService.delete('staff', emp.id);
      // eslint-disable-next-line no-await-in-loop
      await auditService.log('STAFF_DELETED', 'HR', { staffId: emp.id, empId: emp.empId, name: emp.name }, emp.id);
    }

    UIComponents.showToast(`${rows.length} staff member(s) deleted.`, 'success');
    await StaffModule.render(container);
  }

  static async bulkSetStatus(rows, status, container) {
    if (!rows.length) { UIComponents.showToast('Select at least one staff member.', 'warning'); return; }
    for (const emp of rows) {
      // eslint-disable-next-line no-await-in-loop
      await dbService.update('staff', emp.id, { status });
      if (emp.userId) {
        // Reflect the active flag on the linked login too.
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('profiles', emp.userId, { isActive: status === 'Active' });
      }
    }
    await auditService.log('STAFF_BULK_STATUS', 'HR', { status, count: rows.length });
    UIComponents.showToast(`${rows.length} staff member(s) set to ${status}.`, 'success');
    await StaffModule.render(container);
  }

  static exportCsv(rows) {
    const list = rows || [];
    if (!list.length) { UIComponents.showToast('Nothing to export.', 'warning'); return; }
    const header = ['Emp ID', 'Name', 'Email', 'Role', 'Department', 'Designation', 'Phone', 'Joined', 'Status', 'Username'];
    const data = list.map((s) => {
      const cred = (this._credByStaff || {})[s.id];
      return [
        s.empId, s.name, s.email, s.role, s.department, s.designation,
        s.phone, s.joiningDate, s.status, cred ? cred.username : ''
      ];
    });
    downloadCsv(`TGCIS_Staff_${new Date().toISOString().slice(0, 10)}.csv`, [header, ...data]);
    UIComponents.showToast('Staff CSV exported.', 'success');
  }

  static async openPayrollModal(singleEmp = null) {
    const now = new Date();
    const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    let selYear = now.getFullYear();
    let selMon = now.getMonth() + 1;
    let workingDays = 26;
    let overrideBasic = singleEmp ? Number(singleEmp.basicPay || 0) : null;
    let overrideAllow = singleEmp ? Number(singleEmp.allowances || singleEmp.hra || 0) : 0;
    let overrideExtraDed = 0;

    const getYm = () => `${selYear}-${String(selMon).padStart(2, '0')}`;
    const getPeriodLabel = () => `${MONTHS[selMon - 1]} ${selYear}`;
    const staffList = singleEmp ? [singleEmp] : (this._staff || []);
    let staffAtt = [];
    try {
      staffAtt = await dbService.select('staff_attendance').catch(() => []);
    } catch (_) { staffAtt = []; }

    const computeRow = (emp, ym, wd = 26) => {
      const isSingleOverride = singleEmp && emp.id === singleEmp.id;
      const basic = isSingleOverride ? Math.max(0, Number(overrideBasic || 0)) : Number(emp.basicPay || 0);
      const allowances = isSingleOverride ? Math.max(0, Number(overrideAllow || 0)) : Number(emp.allowances || emp.hra || 0);
      const extraDed = isSingleOverride ? Math.max(0, Number(overrideExtraDed || 0)) : 0;

      const recs = (staffAtt || []).filter((r) => {
        const dt = String(r.date || r.checkInAt || r.createdAt || '').slice(0, 10);
        if (!dt.startsWith(ym)) return false;
        return r.staffId === emp.id || r.staff_id === emp.id || (emp.empId && r.empId === emp.empId) || (emp.email && String(r.email || '').toLowerCase() === String(emp.email).toLowerCase());
      });
      const checkIns = recs.filter((r) => !String(r.status || '').toLowerCase().includes('leave') && !String(r.status || '').toLowerCase().includes('absent')).length;
      const leaves = recs.filter((r) => String(r.status || '').toLowerCase().includes('leave')).length;
      const effectiveDays = recs.length ? Math.min(wd, checkIns + leaves) : wd;
      const absentDays = Math.max(0, wd - effectiveDays);
      const perDay = wd > 0 ? basic / wd : 0;
      const absDeduction = Math.round(absentDays * perDay);
      const totalDeduction = absDeduction + extraDed;
      const gross = basic + allowances;
      const net = Math.max(0, Math.round(gross - totalDeduction));
      const verifiedGeo = recs.filter((r) => r.geofenceVerified || r.wifiVerified || String(r.mode || '').match(/geo|wifi/i)).length;
      return { emp, basic, allowances, gross, workingDays: wd, checkIns: recs.length ? checkIns : wd, leaves, absentDays, absDeduction, extraDed, deduction: totalDeduction, net, hasRecords: recs.length > 0, verifiedGeo };
    };

    const years = [selYear - 1, selYear, selYear + 1];

    UIComponents.openModal({
      title: singleEmp ? `Salary Slip & Attendance — ${singleEmp.name}` : 'Monthly Staff Attendance & Payroll Summary',
      size: singleEmp ? 'lg' : 'xl',
      bodyHtml: `<div id="pay-modal-wrap" style="font-family:'Anek Malayalam',sans-serif;"></div>`,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Close</button>
        ${singleEmp ? `<button type="button" class="btn btn-secondary" id="btn-pay-save-basic" style="color:#059669; border-color:#a7f3d0; font-weight:700;"><i data-lucide="save"></i> Save Salary to Profile</button>` : ''}
        <button type="button" class="btn btn-primary" id="btn-pay-print" style="background:linear-gradient(135deg,#1A659F,#134e7a); border:none; font-weight:700;"><i data-lucide="printer"></i> Print ${singleEmp ? 'Salary Slip' : 'Payroll'} PDF</button>
      `
    });

    const renderPay = () => {
      const wrap = document.getElementById('pay-modal-wrap');
      if (!wrap) return;
      const ym = getYm();
      const rows = staffList.map((e) => computeRow(e, ym, workingDays));
      const totalNet = rows.reduce((a, r) => a + r.net, 0);

      const controlsBar = `
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap:10px; align-items:end; padding:12px 14px; background:var(--bg-subtle,#f8fafc); border:1px solid var(--border-color,#e2e8f0); border-radius:12px; margin-bottom:14px;">
          <div>
            <label class="form-label" style="font-size:0.72rem; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:4px;">Month</label>
            <select id="pay-month-sel" class="form-select" style="height:38px;">
              ${MONTHS.map((m, i) => `<option value="${i + 1}" ${selMon === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label" style="font-size:0.72rem; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:4px;">Year</label>
            <select id="pay-year-sel" class="form-select" style="height:38px;">
              ${years.map(y => `<option value="${y}" ${selYear === y ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label" style="font-size:0.72rem; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:4px;">Working Days</label>
            <input type="number" id="pay-wd" class="form-input" value="${workingDays}" min="1" max="31" style="height:38px;">
          </div>
          <div style="text-align:right; padding:4px 0;">
            <div style="font-size:0.68rem; color:var(--text-muted); font-weight:800; text-transform:uppercase; letter-spacing:0.05em;">Net Payable (${MONTHS[selMon - 1].slice(0, 3)})</div>
            <div style="font-size:1.35rem; font-weight:800; color:#1A659F; line-height:1.15;" id="pay-hero-net">₹ ${totalNet.toLocaleString('en-IN')}</div>
          </div>
        </div>
      `;

      if (singleEmp) {
        const r = rows[0];
        wrap.innerHTML = `
          ${controlsBar}

          <!-- Employee Summary Header -->
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:12px 14px; border:1px solid #bfdbfe; background:#eff6ff; border-radius:12px; margin-bottom:14px;">
            <div>
              <div style="font-weight:800; font-size:1rem; color:#0b2239;">${esc(r.emp.name)} <span class="badge badge-info font-mono" style="margin-left:6px; font-size:0.7rem;">${esc(r.emp.empId || '—')}</span></div>
              <div style="font-size:0.78rem; color:#475569; margin-top:2px;">${esc(r.emp.designation || ROLE_LABELS[r.emp.role] || r.emp.role || 'Staff')} • ${esc(r.emp.department || 'Administration')}</div>
            </div>
            <span class="badge ${r.hasRecords ? 'badge-success' : 'badge-info'}" style="font-size:0.72rem;">${r.hasRecords ? `${r.verifiedGeo} Geo/Wi-Fi Verified` : 'Full Month (No Absent Log)'}</span>
          </div>

          <!-- Attendance Metric Pills -->
          <div style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:8px; margin-bottom:14px;">
            <div style="text-align:center; padding:10px 6px; border:1px solid var(--border-color,#e2e8f0); border-radius:10px; background:var(--bg-card,#fff);">
              <div style="font-size:0.66rem; font-weight:800; color:#64748b; text-transform:uppercase;">Working</div>
              <div style="font-size:1.25rem; font-weight:800; color:#0f172a;">${r.workingDays}</div>
            </div>
            <div style="text-align:center; padding:10px 6px; border:1px solid #a7f3d0; border-radius:10px; background:#ecfdf5;">
              <div style="font-size:0.66rem; font-weight:800; color:#065f46; text-transform:uppercase;">Check-ins</div>
              <div style="font-size:1.25rem; font-weight:800; color:#059669;">${r.checkIns}</div>
            </div>
            <div style="text-align:center; padding:10px 6px; border:1px solid #fde68a; border-radius:10px; background:#fffbeb;">
              <div style="font-size:0.66rem; font-weight:800; color:#92400e; text-transform:uppercase;">Leaves</div>
              <div style="font-size:1.25rem; font-weight:800; color:#d97706;">${r.leaves}</div>
            </div>
            <div style="text-align:center; padding:10px 6px; border:1px solid #fecaca; border-radius:10px; background:#fef2f2;">
              <div style="font-size:0.66rem; font-weight:800; color:#991b1b; text-transform:uppercase;">Absent</div>
              <div style="font-size:1.25rem; font-weight:800; color:#dc2626;">${r.absentDays}</div>
            </div>
          </div>

          <!-- Earnings & Deductions Inputs -->
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap:10px; margin-bottom:14px;">
            <div>
              <label class="form-label" style="font-size:0.74rem; font-weight:700;">Basic Salary (₹)</label>
              <input type="number" id="pay-edit-basic" class="form-input font-mono" value="${r.basic}" min="0" step="100" style="height:38px; font-weight:700;">
            </div>
            <div>
              <label class="form-label" style="font-size:0.74rem; font-weight:700;">Allowances / HRA (₹)</label>
              <input type="number" id="pay-edit-allow" class="form-input font-mono" value="${r.allowances}" min="0" step="100" style="height:38px; font-weight:700;">
            </div>
            <div>
              <label class="form-label" style="font-size:0.74rem; font-weight:700;">Other Deduction (₹)</label>
              <input type="number" id="pay-edit-ded" class="form-input font-mono" value="${r.extraDed}" min="0" step="50" style="height:38px; font-weight:700;">
            </div>
          </div>

          <!-- Live Breakdown Strip -->
          <div style="border:1px solid var(--border-color,#e2e8f0); border-radius:12px; overflow:hidden; font-size:0.84rem;">
            <div style="display:flex; justify-content:space-between; padding:8px 14px; border-bottom:1px solid var(--border-color,#e2e8f0);">
              <span style="color:#475569;">Gross Earnings (Basic + Allowances)</span>
              <strong id="pay-sum-gross">₹ ${r.gross.toLocaleString('en-IN')}</strong>
            </div>
            <div style="display:flex; justify-content:space-between; padding:8px 14px; border-bottom:1px solid var(--border-color,#e2e8f0); color:#dc2626;">
              <span>Total Deductions (Absence: ₹ ${r.absDeduction.toLocaleString('en-IN')} + Other: ₹ ${r.extraDed.toLocaleString('en-IN')})</span>
              <strong id="pay-sum-ded">- ₹ ${r.deduction.toLocaleString('en-IN')}</strong>
            </div>
            <div style="display:flex; justify-content:space-between; padding:11px 14px; background:#f0fdf4; color:#065f46; font-size:0.95rem;">
              <strong>Net Payable Salary</strong>
              <strong id="pay-sum-net" style="font-size:1.1rem;">₹ ${r.net.toLocaleString('en-IN')}</strong>
            </div>
          </div>
          <div style="font-size:0.72rem; color:var(--text-muted); margin-top:8px;">
            Attendance syncs automatically with campus geofence/Wi-Fi check-ins and approved leaves. Salary slips print as official <strong>TGCIS_STF</strong> A4 PDFs.
          </div>
        `;
      } else {
        wrap.innerHTML = `
          ${controlsBar}
          <div style="overflow-x:auto; border:1px solid var(--border-color,#e2e8f0); border-radius:12px;">
            <table class="tms-table" style="width:100%; font-size:0.82rem;">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th style="text-align:right;">Gross</th>
                  <th style="text-align:center;">In</th>
                  <th style="text-align:center;">Leave</th>
                  <th style="text-align:center;">Abs</th>
                  <th style="text-align:right;">Deduction</th>
                  <th style="text-align:right;">Net Payable</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((r) => `
                  <tr>
                    <td><strong>${esc(r.emp.name)}</strong><div style="font-size:0.71rem; color:#64748B;">${esc(r.emp.empId || '')} • ${esc(r.emp.designation || r.emp.role || '')}${r.hasRecords ? ` • ${r.verifiedGeo} Geo/Wi-Fi` : ''}</div></td>
                    <td style="text-align:right;">₹ ${r.gross.toLocaleString('en-IN')}</td>
                    <td style="text-align:center; color:#059669; font-weight:700;">${r.checkIns}</td>
                    <td style="text-align:center; color:#D97706; font-weight:700;">${r.leaves}</td>
                    <td style="text-align:center; color:${r.absentDays ? '#DC2626' : '#64748B'}; font-weight:700;">${r.absentDays}</td>
                    <td style="text-align:right; color:#DC2626;">₹ ${r.deduction.toLocaleString('en-IN')}</td>
                    <td style="text-align:right; font-weight:800; color:#1A659F;">₹ ${r.net.toLocaleString('en-IN')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="font-size:0.72rem; color:var(--text-muted); margin-top:8px;">
            Click the receipt button on any staff row to edit basic pay, allowances, or print an individual salary slip PDF.
          </div>
        `;
      }

      document.getElementById('pay-month-sel')?.addEventListener('change', (e) => { selMon = Number(e.target.value) || selMon; renderPay(); });
      document.getElementById('pay-year-sel')?.addEventListener('change', (e) => { selYear = Number(e.target.value) || selYear; renderPay(); });
      document.getElementById('pay-wd')?.addEventListener('change', (e) => { workingDays = Math.max(1, Math.min(31, Number(e.target.value) || 26)); renderPay(); });

      const syncLiveNums = () => {
        const rr = computeRow(singleEmp, getYm(), workingDays);
        const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
        setTxt('pay-hero-net', `₹ ${rr.net.toLocaleString('en-IN')}`);
        setTxt('pay-sum-gross', `₹ ${rr.gross.toLocaleString('en-IN')}`);
        setTxt('pay-sum-ded', `- ₹ ${rr.deduction.toLocaleString('en-IN')}`);
        setTxt('pay-sum-net', `₹ ${rr.net.toLocaleString('en-IN')}`);
      };
      document.getElementById('pay-edit-basic')?.addEventListener('input', (e) => { overrideBasic = Number(e.target.value) || 0; syncLiveNums(); });
      document.getElementById('pay-edit-allow')?.addEventListener('input', (e) => { overrideAllow = Number(e.target.value) || 0; syncLiveNums(); });
      document.getElementById('pay-edit-ded')?.addEventListener('input', (e) => { overrideExtraDed = Number(e.target.value) || 0; syncLiveNums(); });
      UIComponents.refreshIcons();
    };
    renderPay();

    document.getElementById('btn-pay-save-basic')?.addEventListener('click', async () => {
      if (!singleEmp) return;
      try {
        await dbService.update('staff', singleEmp.id, { basicPay: Number(overrideBasic || 0), allowances: Number(overrideAllow || 0) });
        singleEmp.basicPay = Number(overrideBasic || 0);
        singleEmp.allowances = Number(overrideAllow || 0);
        UIComponents.showToast(`Salary updated for ${singleEmp.name}!`, 'success');
      } catch (err) {
        UIComponents.showToast(`Could not save salary: ${err?.message || err}`, 'danger');
      }
    });

    document.getElementById('btn-pay-print')?.addEventListener('click', () => {
      const selMonth = getYm();
      const periodLabel = getPeriodLabel();
      const rows = staffList.map((e) => computeRow(e, selMonth, workingDays));
      const dateStr = formatDateDDMMYYYY(new Date());

      let html = '';
      if (singleEmp) {
        const r = rows[0];
        html = `
          <div style="font-family:'Anek Malayalam',sans-serif; color:#0f172a; position:relative; padding:12px;">
            ${renderPdfWatermarkImg()}
            ${renderPdfBrandHeader({
              badge: 'Official Salary Slip',
              refNo: `PAY-${selMonth}-${r.emp.empId || r.emp.id}`,
              date: dateStr,
              docTitle: `Salary Slip — ${periodLabel}`,
              docSubtitle: `${r.emp.name} (${r.emp.empId || '—'}) • ${r.emp.designation || r.emp.role || ''} • ${r.emp.department || ''}`
            })}
            <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:12px; margin-bottom:16px;">
              <tr><th style="border:1px solid #cbd5e1; background:#f8fafc; padding:8px; text-align:left; width:35%;">Employee Name</th><td style="border:1px solid #cbd5e1; padding:8px; font-weight:700;">${esc(r.emp.name)}</td></tr>
              <tr><th style="border:1px solid #cbd5e1; background:#f8fafc; padding:8px; text-align:left;">Employee ID / Role</th><td style="border:1px solid #cbd5e1; padding:8px;">${esc(r.emp.empId || '—')} • ${esc(ROLE_LABELS[r.emp.role] || r.emp.role || '—')}</td></tr>
              <tr><th style="border:1px solid #cbd5e1; background:#f8fafc; padding:8px; text-align:left;">Pay Period &amp; Working Days</th><td style="border:1px solid #cbd5e1; padding:8px;">${esc(periodLabel)} (${r.workingDays} working days)</td></tr>
              <tr><th style="border:1px solid #cbd5e1; background:#f8fafc; padding:8px; text-align:left;">Attendance Summary</th><td style="border:1px solid #cbd5e1; padding:8px;">Check-ins: <strong>${r.checkIns}</strong> • Approved Leaves: <strong>${r.leaves}</strong> • Absent: <strong>${r.absentDays}</strong></td></tr>
            </table>
            <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:12.5px;">
              <thead><tr style="background:#eef5fa;"><th style="border:1px solid #334155; padding:8px; text-align:left;">Earnings / Deductions</th><th style="border:1px solid #334155; padding:8px; text-align:right; width:160px;">Amount (₹)</th></tr></thead>
              <tbody>
                <tr><td style="border:1px solid #64748b; padding:8px;">Basic Monthly Salary</td><td style="border:1px solid #64748b; padding:8px; text-align:right;">₹ ${r.basic.toLocaleString('en-IN')}</td></tr>
                <tr><td style="border:1px solid #64748b; padding:8px;">Allowances / HRA</td><td style="border:1px solid #64748b; padding:8px; text-align:right;">₹ ${r.allowances.toLocaleString('en-IN')}</td></tr>
                <tr><td style="border:1px solid #64748b; padding:8px; color:#dc2626;">Absence Deduction (${r.absentDays} day(s) pro-rata)</td><td style="border:1px solid #64748b; padding:8px; text-align:right; color:#dc2626;">- ₹ ${r.absDeduction.toLocaleString('en-IN')}</td></tr>
                ${r.extraDed > 0 ? `<tr><td style="border:1px solid #64748b; padding:8px; color:#dc2626;">Other Deduction</td><td style="border:1px solid #64748b; padding:8px; text-align:right; color:#dc2626;">- ₹ ${r.extraDed.toLocaleString('en-IN')}</td></tr>` : ''}
                <tr style="background:#f0fdf4;"><td style="border:1px solid #334155; padding:10px; font-weight:800;">Net Payable Salary</td><td style="border:1px solid #334155; padding:10px; text-align:right; font-weight:800; font-size:15px; color:#065f46;">₹ ${r.net.toLocaleString('en-IN')}</td></tr>
              </tbody>
            </table>
            <div style="position:relative; z-index:1; display:flex; justify-content:space-between; margin-top:46px; font-size:11px; text-align:center;">
              <div style="min-width:165px; border-top:1.5px solid #0f172a; padding-top:4px;"><strong>Employee Signature</strong><div>${esc(r.emp.name)}</div></div>
              <div style="min-width:165px; border-top:1.5px solid #0f172a; padding-top:4px;"><strong>Principal / Authorized Sign</strong></div>
            </div>
            ${renderPdfMiniFooter({ refNo: `PAY-${selMonth}-${r.emp.empId || ''}`, note: `Generated ${formatDateDDMMYYYY(new Date())} at ${formatTime12h(new Date())}`, marginTop: '18px' })}
          </div>
        `;
      } else {
        const totalNet = rows.reduce((a, r) => a + r.net, 0);
        html = `
          <div style="font-family:'Anek Malayalam',sans-serif; color:#0f172a; position:relative; padding:10px;">
            ${renderPdfWatermarkImg()}
            ${renderPdfBrandHeader({
              badge: 'Monthly Payroll Statement',
              refNo: `PAYROLL-${selMonth}`,
              date: dateStr,
              docTitle: `Staff Attendance & Payroll Summary — ${selMonth}`,
              docSubtitle: `${rows.length} Staff • ${workingDays} Working Days • Total Net Payable: ₹ ${totalNet.toLocaleString('en-IN')}`
            })}
            <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:10.5px;">
              <thead><tr style="background:#eef5fa;">
                <th style="border:1px solid #334155; padding:5px;">Emp ID</th>
                <th style="border:1px solid #334155; padding:5px; text-align:left;">Name &amp; Role</th>
                <th style="border:1px solid #334155; padding:5px; text-align:right;">Basic</th>
                <th style="border:1px solid #334155; padding:5px;">In</th>
                <th style="border:1px solid #334155; padding:5px;">Lv</th>
                <th style="border:1px solid #334155; padding:5px;">Abs</th>
                <th style="border:1px solid #334155; padding:5px; text-align:right;">Ded.</th>
                <th style="border:1px solid #334155; padding:5px; text-align:right;">Net (₹)</th>
              </tr></thead>
              <tbody>
                ${rows.map((r) => `
                  <tr>
                    <td style="border:1px solid #64748b; padding:5px; font-weight:700;">${esc(r.emp.empId || '—')}</td>
                    <td style="border:1px solid #64748b; padding:5px;"><strong>${esc(r.emp.name)}</strong><br><small>${esc(r.emp.designation || r.emp.role || '')}</small></td>
                    <td style="border:1px solid #64748b; padding:5px; text-align:right;">${r.basic.toLocaleString('en-IN')}</td>
                    <td style="border:1px solid #64748b; padding:5px; text-align:center;">${r.checkIns}</td>
                    <td style="border:1px solid #64748b; padding:5px; text-align:center;">${r.leaves}</td>
                    <td style="border:1px solid #64748b; padding:5px; text-align:center;">${r.absentDays}</td>
                    <td style="border:1px solid #64748b; padding:5px; text-align:right;">${r.deduction.toLocaleString('en-IN')}</td>
                    <td style="border:1px solid #64748b; padding:5px; text-align:right; font-weight:800;">${r.net.toLocaleString('en-IN')}</td>
                  </tr>
                `).join('')}
                <tr style="background:#eef5fa; font-weight:800;">
                  <td colspan="7" style="border:1px solid #334155; padding:6px; text-align:right;">TOTAL NET PAYABLE</td>
                  <td style="border:1px solid #334155; padding:6px; text-align:right;">₹ ${totalNet.toLocaleString('en-IN')}</td>
                </tr>
              </tbody>
            </table>
            ${renderPdfMiniFooter({ refNo: `PAYROLL-${selMonth}`, note: 'Attendance-linked Staff Payroll Statement', marginTop: '14px' })}
          </div>
        `;
      }

      exportPdf(singleEmp ? `Salary Slip - ${singleEmp.name} (${selMonth})` : `Monthly Payroll (${selMonth})`, html, {
        filename: singleEmp ? `Salary_Slip_${singleEmp.empId || singleEmp.name}_${selMonth}` : `Payroll_Summary_${selMonth}`,
        category: 'STF',
        showHeader: false,
        showFooter: false
      });
    });
  }
}

export default StaffModule;
