/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Admissions Entry Desk
 * Includes the 4th January INDUCCION Passed Intake (search, select, collect admission fees,
 * auto-enroll into Students + Invoices, print Fee Receipt & A4 Admission Form + Affidavit
 * with Student Signature, Parent Signature, Authorized Signatory & Institution Seal spaces).
 */

import { authService } from './auth-service.js';
import { dbService } from './supabase-client.js';
import { admissionService } from './admission-service.js';
import { auditService } from './audit-service.js';
import { UIComponents } from './ui-components.js';
import { TMS_CONFIG } from './config.js';
import { downloadCsv, exportPdf, formatPdfFilename } from './export-utils.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');
const AFFIDAVIT_STORAGE_KEY = 'tgcis_admission_affidavit_terms_v1';

const DEFAULT_AFFIDAVIT_TEXT = `I, the undersigned Parent / Guardian and Student, hereby solemnly declare and undertake that:

1. All personal, academic, and contact information furnished in this Admission Form is true and correct to the best of my knowledge.
2. We agree to strictly abide by all academic, hostel, residential, attendance, uniform, discipline, and code-of-conduct rules prescribed by THAIBA COLLEGE OF INTEGRATED STUDIES (TGCIS).
3. [Placeholder — Update with official campus terms, fee refund policy, leave/outing policy, gadget policy, and conduct undertaking via "Edit Affidavit Terms".]
4. In case of any medical emergency or urgent requirement, the institution is authorized to arrange necessary first-aid/medical care while informing the guardian.
5. I understand that admission fees are subject to the institution's rules and any breach of institutional discipline may result in appropriate action by the management.`;

function getAffidavitText() {
  try {
    return localStorage.getItem(AFFIDAVIT_STORAGE_KEY) || DEFAULT_AFFIDAVIT_TEXT;
  } catch (_) {
    return DEFAULT_AFFIDAVIT_TEXT;
  }
}

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-GB');
}

function fmtInr(n) {
  return `₹ ${Number(n || 0).toLocaleString('en-IN')}`;
}

export class AdmissionsEntryModule {
  static _tab = 'induccion'; // 'induccion' | 'direct'
  static _search = '';
  static _campusFilter = 'all';
  static _statusFilter = 'all';
  static _candidates = [];

  static async render(container) {
    this._container = container;
    const user = authService.getCurrentUser() || {};
    let apps = [];
    let candidates = [];
    try {
      [apps, candidates] = await Promise.all([
        admissionService.listApplications().catch(() => []),
        dbService.select('induccion_passed_candidates').catch(() => [])
      ]);
    } catch (e) { /* ignore */ }

    this._candidates = (candidates || []).sort((a, b) =>
      String(a.registrationNo || '').localeCompare(String(b.registrationNo || ''))
    );

    const mine = (apps || []).filter((a) => a.submittedBy && a.submittedBy === user.id);
    const enrolledList = this._candidates.filter((c) => c.enrollmentStatus === 'enrolled');
    const passedList = this._candidates.filter((c) => c.eligibilityStatus === 'eligible');
    const intakeFees = this._candidates.reduce((s, c) => s + Number(c.feePaid || 0), 0);

    const campuses = Array.from(new Set(this._candidates.map((c) => c.assignedCampusLocation || 'Unassigned'))).sort();
    const q = this._search.trim().toLowerCase();
    const filtered = this._candidates.filter((c) => {
      const loc = c.assignedCampusLocation || 'Unassigned';
      if (this._campusFilter !== 'all' && loc !== this._campusFilter) return false;
      if (this._statusFilter === 'ready' && (c.enrollmentStatus === 'enrolled' || c.eligibilityStatus !== 'eligible')) return false;
      if (this._statusFilter === 'enrolled' && c.enrollmentStatus !== 'enrolled') return false;
      if (this._statusFilter === 'waitlisted' && c.eligibilityStatus !== 'waitlisted') return false;
      if (!q) return true;
      return [c.fullName, c.registrationNo, c.parentName, c.parentPhone, c.division, c.classGrade, loc]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Admission Entry Desk',
          subtitle: `4th January INDUCCION Passed Intake & Direct Admissions • Welcome, ${esc(user.name || 'Staff')}.`,
          breadcrumbs: [{ label: 'Admission Entry' }],
          badge: '4 Jan 2027 Intake',
          actionsHtml: `
            <button class="btn btn-secondary" id="btn-edit-affidavit"><i data-lucide="file-signature"></i> Edit Affidavit Terms</button>
            <button class="btn btn-primary" id="btn-open-admission-form"><i data-lucide="clipboard-pen"></i> Direct Form (A4)</button>
          `
        })}

        <div class="kpi-grid" style="margin-bottom:22px;">
          ${UIComponents.renderKpiCard({ title: 'INDUCCION Passed', value: passedList.length, icon: 'award', color: 'blue', subtitle: `${this._candidates.length} incl. waitlisted` })}
          ${UIComponents.renderKpiCard({ title: 'Enrolled (4 Jan)', value: enrolledList.length, icon: 'user-check', color: 'emerald', subtitle: `${Math.max(0, passedList.length - enrolledList.length)} Remaining` })}
          ${UIComponents.renderKpiCard({ title: 'Admission Fees Collected', value: fmtInr(intakeFees), icon: 'indian-rupee', color: 'amber', subtitle: '4 Jan Intake Receipts' })}
          ${UIComponents.renderKpiCard({ title: 'Direct Applications', value: mine.length, icon: 'file-text', color: 'purple', subtitle: 'Entered by You' })}
        </div>

        <!-- Tabs -->
        <div class="tms-segmented-tabs" style="margin-bottom:16px;">
          <button type="button" class="tms-tab-pill ${this._tab === 'induccion' ? 'active' : ''}" data-adm-tab="induccion">
            <i data-lucide="award"></i><span>4 Jan — INDUCCION Passed Intake</span><span class="tab-badge">${this._candidates.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'direct' ? 'active' : ''}" data-adm-tab="direct">
            <i data-lucide="clipboard-pen"></i><span>Direct Applications</span><span class="tab-badge">${mine.length}</span>
          </button>
        </div>

        ${this._tab === 'induccion' ? `
          <div class="card">
            <div class="card-header ind-roster-header">
              <div class="ind-roster-header-inner">
                <div class="ind-roster-heading">
                  <h3 class="card-title">Selected INDUCCION 5.0 Candidates (Enroll on 4th January)</h3>
                  <p class="card-desc" style="margin-top:2px;">Search, select passed candidates, enter extra details, collect admission fees, print Receipt &amp; A4 Affidavit Form.</p>
                </div>
                <div class="ind-roster-controls">
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-ind-export-csv"><i data-lucide="download"></i> Export CSV</button>
                </div>
              </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:14px;">
              <select class="form-select" id="ind-filter-campus" style="width:auto; min-width:150px;">
                <option value="all" ${this._campusFilter === 'all' ? 'selected' : ''}>All Campuses (${this._candidates.length})</option>
                ${campuses.map((cm) => `<option value="${esc(cm)}" ${this._campusFilter === cm ? 'selected' : ''}>${esc(cm)} (${this._candidates.filter((x) => (x.assignedCampusLocation || 'Unassigned') === cm).length})</option>`).join('')}
              </select>
              <select class="form-select" id="ind-filter-status" style="width:auto; min-width:146px;">
                <option value="all" ${this._statusFilter === 'all' ? 'selected' : ''}>All Status</option>
                <option value="ready" ${this._statusFilter === 'ready' ? 'selected' : ''}>Ready to Enroll</option>
                <option value="enrolled" ${this._statusFilter === 'enrolled' ? 'selected' : ''}>Enrolled</option>
                <option value="waitlisted" ${this._statusFilter === 'waitlisted' ? 'selected' : ''}>Waitlisted</option>
              </select>
              <input type="text" class="form-input" id="ind-search" placeholder="Search name, IND26 ID, parent, phone..." value="${esc(this._search)}" style="flex:1 1 220px; min-width:170px; max-width:300px; height:38px;">
            </div>

            <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
              <table class="tms-table" style="width:100%;">
                <thead>
                  <tr>
                    <th>REG NO</th>
                    <th>CANDIDATE</th>
                    <th>CLASS</th>
                    <th>CAMPUS</th>
                    <th>SCORES (W / V)</th>
                    <th>GUARDIAN &amp; PHONE</th>
                    <th>STATUS / FEE</th>
                    <th style="text-align:right;">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.length ? filtered.map((c) => {
                    const isEnrolled = c.enrollmentStatus === 'enrolled';
                    const isWait = c.eligibilityStatus === 'waitlisted';
                    const badge = isEnrolled
                      ? `<span class="badge badge-success">Enrolled</span><div style="font-size:0.72rem; color:#059669; margin-top:2px;">Paid ${fmtInr(c.feePaid)}</div>`
                      : (isWait ? '<span class="badge badge-warning">Waitlisted</span>' : '<span class="badge badge-info">Passed • Ready</span>');
                    return `
                      <tr>
                        <td><span class="tms-id-badge">${esc(c.registrationNo)}</span></td>
                        <td>
                          <div style="font-weight:700;">${esc(c.fullName)}</div>
                          <div style="font-size:0.74rem; color:var(--text-muted);">${esc(c.division || '—')}</div>
                        </td>
                        <td><span class="badge badge-secondary">${esc(c.classGrade || '—')}</span></td>
                        <td style="font-weight:700; font-size:0.82rem;">${esc(c.assignedCampusLocation || 'Unassigned')}</td>
                        <td style="font-size:0.8rem;">W: ${c.writtenMarks ?? '—'} · V: ${c.vivaMarks ?? '—'} <strong style="color:#1A659F;">(${c.totalMarks ?? 0})</strong></td>
                        <td style="font-size:0.8rem;"><div>${esc(c.parentName || '—')}</div><div class="font-mono" style="color:var(--text-muted);">${esc(c.parentPhone || '—')}</div></td>
                        <td>${badge}</td>
                        <td style="text-align:right; white-space:nowrap;">
                          <button type="button" class="btn btn-primary btn-sm btn-ind-enroll" data-id="${esc(c.id)}">
                            <i data-lucide="user-plus"></i> ${isEnrolled ? 'Edit / Fee' : 'Enroll'}
                          </button>
                          <button type="button" class="tms-table-action-btn btn-ind-print-form" data-id="${esc(c.id)}" title="Print Admission Form + Affidavit (A4)">
                            <i data-lucide="file-signature" style="width:15px;height:15px;"></i>
                          </button>
                          ${isEnrolled ? `
                            <button type="button" class="tms-table-action-btn btn-ind-print-receipt" data-id="${esc(c.id)}" title="Print Fee Receipt">
                              <i data-lucide="receipt" style="width:15px;height:15px;"></i>
                            </button>
                          ` : ''}
                        </td>
                      </tr>
                    `;
                  }).join('') : '<tr><td colspan="8" style="text-align:center; padding:28px; color:var(--text-muted);">No candidates match your search.</td></tr>'}
                </tbody>
              </table>
            </div>

            <!-- Mobile Stacked List -->
            <div class="ind-mobile-list ind-mode-active">
              ${filtered.length ? filtered.map((c) => {
                const isEnrolled = c.enrollmentStatus === 'enrolled';
                return `
                  <div class="ind-mobile-row">
                    <div class="ind-mobile-row-top">
                      <div>
                        <div class="ind-mobile-row-title">${esc(c.fullName)}</div>
                        <div class="ind-mobile-row-sub">${esc(c.registrationNo)} · ${esc(c.classGrade || '')} · ${esc(c.assignedCampusLocation || 'Unassigned')}</div>
                      </div>
                      <span class="badge ${isEnrolled ? 'badge-success' : (c.eligibilityStatus === 'waitlisted' ? 'badge-warning' : 'badge-info')}">${isEnrolled ? 'Enrolled' : (c.eligibilityStatus === 'waitlisted' ? 'Waitlisted' : 'Passed')}</span>
                    </div>
                    <div class="ind-mobile-row-meta">
                      <span>${esc(c.parentName || '—')} ${c.parentPhone ? '· ' + esc(c.parentPhone) : ''}</span>
                      <span>Score: <strong>${c.totalMarks ?? 0}</strong></span>
                    </div>
                    <div class="ind-mobile-row-actions">
                      <button type="button" class="btn btn-secondary btn-sm btn-ind-print-form" data-id="${esc(c.id)}">Form + Affidavit</button>
                      <div style="display:flex; gap:6px;">
                        ${isEnrolled ? `<button type="button" class="btn btn-secondary btn-sm btn-ind-print-receipt" data-id="${esc(c.id)}">Receipt</button>` : ''}
                        <button type="button" class="btn btn-primary btn-sm btn-ind-enroll" data-id="${esc(c.id)}">${isEnrolled ? 'Edit' : 'Enroll'}</button>
                      </div>
                    </div>
                  </div>
                `;
              }).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No candidates found.</div>'}
            </div>
          </div>
        ` : `
          <div class="card" style="margin-bottom:22px; border-left:4px solid #1A659F;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap;">
              <div>
                <h3 style="font-size:1.05rem; margin-bottom:4px; font-weight:700;">Direct Enrollment Entry</h3>
                <p style="font-size:0.84rem; color:var(--text-muted); margin:0;">Open the official admission portal. Parent login credentials are generated automatically on submission.</p>
              </div>
              <button class="btn btn-primary" id="btn-open-admission-form-banner"><i data-lucide="external-link"></i> Launch Form</button>
            </div>
          </div>
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Applications Entered by You</h3>
              <span class="badge badge-info">${mine.length} record(s)</span>
            </div>
            <div class="table-responsive">
              <table class="tms-table" style="font-size:0.85rem;">
                <thead><tr><th>Form No</th><th>Candidate</th><th>Class</th><th>Phone</th><th>Fees</th><th>Status</th><th>Date</th><th style="text-align:right;">Action</th></tr></thead>
                <tbody>
                  ${mine.length ? mine.map((a) => `<tr>
                    <td class="font-mono">${esc(a.appId || a.id)}</td>
                    <td style="font-weight:600;">${esc(a.studentName || '—')}</td>
                    <td>${esc(a.grade || '—')}</td>
                    <td class="font-mono">${esc(a.phone || '—')}</td>
                    <td>${fmtInr(a.feeTotal || 0)}</td>
                    <td><span class="badge badge-info">${esc(a.status || '—')}</span></td>
                    <td>${fmtDate(a.createdAt)}</td>
                    <td style="text-align:right;"><button class="btn btn-secondary btn-sm btn-print-entry-form" data-id="${esc(a.id)}"><i data-lucide="printer"></i> Print</button></td>
                  </tr>`).join('') : '<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:30px;">You have not entered any applications yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>
    `;

    this._bindEvents(container, user, filtered);
    UIComponents.refreshIcons();
  }

  static _bindEvents(container, user, filtered) {
    container.querySelectorAll('[data-adm-tab]').forEach((b) => b.addEventListener('click', () => {
      this._tab = b.dataset.admTab; this.render(container);
    }));

    const launchForm = async () => {
      await auditService.log('ADMISSION_ENTRY_OPENED', 'ADMISSIONS', { by: user.name });
      const schoolParam = user.school_id || user.schoolId ? `?school=${encodeURIComponent(user.school_id || user.schoolId)}` : '';
      window.open('/admission' + schoolParam, '_blank');
    };
    container.querySelector('#btn-open-admission-form')?.addEventListener('click', launchForm);
    container.querySelector('#btn-open-admission-form-banner')?.addEventListener('click', launchForm);
    container.querySelector('#btn-edit-affidavit')?.addEventListener('click', () => this.openAffidavitEditor());

    container.querySelector('#ind-filter-campus')?.addEventListener('change', (e) => { this._campusFilter = e.target.value; this.render(container); });
    container.querySelector('#ind-filter-status')?.addEventListener('change', (e) => { this._statusFilter = e.target.value; this.render(container); });
    let t = null;
    container.querySelector('#ind-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { this._search = e.target.value; this.render(container); }, 200);
    });

    container.querySelector('#btn-ind-export-csv')?.addEventListener('click', () => {
      downloadCsv(`INDUCCION-4Jan-Intake-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Reg No', 'Full Name', 'Class', 'Campus', 'Division', 'Written', 'Viva', 'Total', 'Parent', 'Phone', 'Status', 'Fee Paid', 'Receipt No'],
        ...filtered.map((c) => [c.registrationNo, c.fullName, c.classGrade || '', c.assignedCampusLocation || '', c.division || '', c.writtenMarks ?? '', c.vivaMarks ?? '', c.totalMarks ?? '', c.parentName || '', c.parentPhone || '', c.enrollmentStatus || 'selected', c.feePaid || 0, c.receiptNo || ''])
      ]);
      UIComponents.showToast('Intake list exported to CSV.', 'success');
    });

    container.querySelectorAll('.btn-ind-enroll').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.openEnrollModal(c, user);
    }));
    container.querySelectorAll('.btn-ind-print-form').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.printAdmissionAndAffidavit(c);
    }));
    container.querySelectorAll('.btn-ind-print-receipt').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.printFeeReceipt(c);
    }));

    container.querySelectorAll('.btn-print-entry-form').forEach((b) => {
      b.addEventListener('click', async (e) => {
        const id = e.currentTarget.dataset.id;
        const { AdminModule } = await import('./admin-module.js');
        AdminModule._apps = await admissionService.listApplications();
        await AdminModule.showApplicationForm(id, true);
      });
    });
  }

  static openAffidavitEditor() {
    UIComponents.openModal({
      title: 'Edit Admission Affidavit & Terms',
      bodyHtml: `
        <p style="font-size:0.84rem; color:var(--text-muted); margin-top:0;">Paste your official campus rules, undertaking, and affidavit clauses below. This text prints on every student's A4 Admission Form &amp; Affidavit.</p>
        <textarea class="form-textarea" id="aff-terms-ta" rows="11" style="line-height:1.55;">${esc(getAffidavitText())}</textarea>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-save-aff-terms">Save Terms</button>
      `,
      maxWidth: '660px'
    });
    document.getElementById('btn-save-aff-terms')?.addEventListener('click', () => {
      const txt = document.getElementById('aff-terms-ta')?.value.trim();
      if (txt) localStorage.setItem(AFFIDAVIT_STORAGE_KEY, txt);
      UIComponents.closeModal();
      UIComponents.showToast('Affidavit terms updated!', 'success');
    });
  }

  static openEnrollModal(c, user) {
    const extra = c.extraData || {};
    const defaultReceipt = c.receiptNo || `TGCIS-JAN27-${String(c.registrationNo || '').slice(-4) || Math.floor(1000 + Math.random() * 9000)}`;
    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div style="grid-column:1/-1; padding:10px 14px; border-radius:12px; background:rgba(26,101,159,0.08); border:1px solid rgba(26,101,159,0.25);">
          <strong style="font-size:0.96rem;">${esc(c.fullName)}</strong> · <span class="font-mono">${esc(c.registrationNo)}</span>
          <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">Assigned Campus: <strong>${esc(c.assignedCampusLocation || 'Unassigned')}</strong> · Written: ${c.writtenMarks ?? '—'} · Viva: ${c.vivaMarks ?? '—'}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Level (1–8)</label>
          <select class="form-select" id="en-level">
            <option value="">Not Set</option>
            ${(TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8']).map((l) => `<option value="${esc(l)}" ${extra.level === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">School Class / Grade</label>
          <input class="form-input" id="en-class" value="${esc(extra.schoolClass || c.classGrade || '')}">
        </div>
        <div class="form-group">
          <label class="form-label">Date of Birth</label>
          <input type="date" class="form-input" id="en-dob" value="${esc((extra.dob || c.dob || '').slice(0, 10))}">
        </div>
        <div class="form-group">
          <label class="form-label">Blood Group</label>
          <input class="form-input" id="en-blood" value="${esc(extra.bloodGroup || '')}" placeholder="e.g. O+, B+">
        </div>
        <div class="form-group">
          <label class="form-label">Guardian Name</label>
          <input class="form-input" id="en-parent" value="${esc(extra.parentName || c.parentName || '')}">
        </div>
        <div class="form-group">
          <label class="form-label">Guardian Phone</label>
          <input class="form-input font-mono" id="en-phone" value="${esc(extra.parentPhone || c.parentPhone || '')}">
        </div>
        <div class="form-group">
          <label class="form-label">Aadhaar / ID No (Optional)</label>
          <input class="form-input font-mono" id="en-aadhaar" value="${esc(extra.aadhaar || '')}" placeholder="Will update later">
        </div>
        <div class="form-group">
          <label class="form-label">Residential Status</label>
          <select class="form-select" id="en-res">
            <option value="Hosteller" ${(extra.residentialStatus || 'Hosteller') === 'Hosteller' ? 'selected' : ''}>Hosteller</option>
            <option value="Day Scholar" ${extra.residentialStatus === 'Day Scholar' ? 'selected' : ''}>Day Scholar</option>
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Full Address</label>
          <input class="form-input" id="en-address" value="${esc(extra.address || c.address || '')}">
        </div>
        <div style="grid-column:1/-1; border-top:1px dashed var(--border-color); padding-top:10px; font-weight:800; font-size:0.84rem; color:#1A659F;">
          Admission Fee Collection (School Fees Only — Separate from Pocket Money)
        </div>
        <div class="form-group">
          <label class="form-label">Total Fee Charged (₹)</label>
          <input type="number" class="form-input" id="en-fee-total" value="${Number(c.feeAmount || 0)}">
        </div>
        <div class="form-group">
          <label class="form-label">Amount Paid Now (₹)</label>
          <input type="number" class="form-input" id="en-fee-paid" value="${Number(c.feePaid || 0)}">
        </div>
        <div class="form-group">
          <label class="form-label">Payment Mode</label>
          <select class="form-select" id="en-fee-mode">
            ${['Cash', 'UPI / QR', 'Bank Transfer', 'Card'].map((m) => `<option ${(c.feeMode || 'Cash') === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Receipt Number</label>
          <input class="form-input font-mono" id="en-receipt" value="${esc(defaultReceipt)}">
        </div>
        <div class="form-group" style="grid-column:1/-1;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-weight:600; font-size:0.84rem;">
            <input type="checkbox" id="en-create-stu" ${!c.admittedStudentId ? 'checked' : ''} style="width:16px; height:16px;">
            <span>Add / sync student into Student Directory &amp; record School Fee Invoice</span>
          </label>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Enroll Candidate — 4 Jan Intake`,
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-en-confirm"><i data-lucide="check"></i> Save Enrollment &amp; Receipt</button>
      `,
      maxWidth: '660px'
    });

    document.getElementById('btn-en-confirm')?.addEventListener('click', async () => {
      const feeAmount = Number(document.getElementById('en-fee-total')?.value || 0);
      const feePaid = Number(document.getElementById('en-fee-paid')?.value || 0);
      const feeMode = document.getElementById('en-fee-mode')?.value || 'Cash';
      const receiptNo = document.getElementById('en-receipt')?.value.trim() || defaultReceipt;
      const extraData = {
        level: document.getElementById('en-level')?.value || null,
        schoolClass: document.getElementById('en-class')?.value.trim() || c.classGrade || null,
        dob: document.getElementById('en-dob')?.value || c.dob || null,
        bloodGroup: document.getElementById('en-blood')?.value.trim() || null,
        parentName: document.getElementById('en-parent')?.value.trim() || c.parentName || null,
        parentPhone: document.getElementById('en-phone')?.value.trim() || c.parentPhone || null,
        aadhaar: document.getElementById('en-aadhaar')?.value.trim() || null,
        residentialStatus: document.getElementById('en-res')?.value || 'Hosteller',
        address: document.getElementById('en-address')?.value.trim() || c.address || null
      };

      const nowIso = new Date().toISOString();
      let admittedStudentId = c.admittedStudentId || null;
      const shouldSyncStu = document.getElementById('en-create-stu')?.checked;

      if (shouldSyncStu && !admittedStudentId) {
        try {
          const newStu = await dbService.insert('students', {
            admissionNo: c.registrationNo,
            fullName: c.fullName,
            gender: c.gender === 'FEMALE' ? 'Female' : 'Male',
            dob: extraData.dob || null,
            level: extraData.level,
            grade: extraData.schoolClass,
            section: 'A',
            guardianName: extraData.parentName,
            guardianPhone: extraData.parentPhone,
            bloodGroup: extraData.bloodGroup,
            address: extraData.address,
            residentialStatus: extraData.residentialStatus,
            status: 'Active',
            schoolId: 'tgcis'
          });
          admittedStudentId = newStu?.id || null;
        } catch (err) {
          console.warn('Student create notice:', err);
        }
      }

      if (shouldSyncStu && feeAmount > 0 && !c.receiptNo) {
        try {
          await dbService.insert('invoices', {
            invoiceNo: receiptNo,
            studentId: admittedStudentId,
            studentName: c.fullName,
            grade: extraData.schoolClass || extraData.level || '',
            term: 'Admission Fee (4 Jan 2027 Intake)',
            amount: feeAmount,
            paid: feePaid,
            balance: Math.max(0, feeAmount - feePaid),
            status: feePaid >= feeAmount ? 'Paid' : (feePaid > 0 ? 'Partial' : 'Pending'),
            paymentMode: feeMode,
            schoolId: 'tgcis'
          });
        } catch (err) {
          console.warn('Invoice create notice:', err);
        }
      }

      const patch = {
        enrollmentStatus: 'enrolled',
        feeAmount,
        feePaid,
        feeMode,
        receiptNo,
        feePaidAt: feePaid > 0 ? nowIso : null,
        admittedStudentId,
        extraData,
        enrolledBy: user.name || user.email || 'Staff',
        enrolledAt: nowIso
      };
      await dbService.update('induccion_passed_candidates', c.id, patch);
      await auditService.log('INDUCCION_CANDIDATE_ENROLLED', 'ADMISSIONS', { reg: c.registrationNo, name: c.fullName, feePaid, receiptNo }, c.id);

      UIComponents.closeModal();
      UIComponents.showToast(`Enrolled ${c.fullName}! Ready to print Receipt & Affidavit.`, 'success');
      await this.render(this._container);
    });
  }

  static printFeeReceipt(c) {
    const extra = c.extraData || {};
    const bal = Math.max(0, Number(c.feeAmount || 0) - Number(c.feePaid || 0));
    const html = `
      <div style="border:2px solid #0f172a; padding:22px; font-family:Arial, sans-serif; color:#0f172a;">
        <div style="display:flex; justify-content:space-between; border-bottom:2px solid #1A659F; padding-bottom:10px; margin-bottom:14px;">
          <div>
            <h2 style="margin:0; color:#1A659F; font-size:18px;">THAIBA COLLEGE OF INTEGRATED STUDIES</h2>
            <div style="font-size:11px; color:#475569;">OFFICIAL ADMISSION FEE RECEIPT • 4TH JANUARY 2027 INTAKE</div>
          </div>
          <div style="text-align:right; font-size:12px;">
            <div><strong>Receipt No:</strong> ${esc(c.receiptNo || '—')}</div>
            <div><strong>Date:</strong> ${fmtDate(c.feePaidAt || new Date())}</div>
          </div>
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:16px;" border="1" cellpadding="7">
          <tr><td><strong>Student Name</strong></td><td>${esc(c.fullName)}</td><td><strong>INDUCCION Reg No</strong></td><td>${esc(c.registrationNo)}</td></tr>
          <tr><td><strong>Guardian Name</strong></td><td>${esc(extra.parentName || c.parentName || '—')}</td><td><strong>Phone</strong></td><td>${esc(extra.parentPhone || c.parentPhone || '—')}</td></tr>
          <tr><td><strong>Campus</strong></td><td>${esc(c.assignedCampusLocation || 'TGCIS')}</td><td><strong>Level / Class</strong></td><td>${esc(extra.level || '—')} / ${esc(extra.schoolClass || c.classGrade || '—')}</td></tr>
          <tr><td><strong>Payment Mode</strong></td><td>${esc(c.feeMode || 'Cash')}</td><td><strong>Collected By</strong></td><td>${esc(c.enrolledBy || 'Accounts Office')}</td></tr>
        </table>
        <table style="width:100%; border-collapse:collapse; font-size:13px; margin-bottom:32px;" border="1" cellpadding="8">
          <tr style="background:#eef5fa;"><th style="text-align:left;">Particulars</th><th style="text-align:right;">Amount (₹)</th></tr>
          <tr><td>Total Admission Fee Charged</td><td style="text-align:right;">${fmtInr(c.feeAmount || 0)}</td></tr>
          <tr><td><strong>Amount Received Now</strong></td><td style="text-align:right; color:#059669;"><strong>${fmtInr(c.feePaid || 0)}</strong></td></tr>
          <tr><td>Balance Due</td><td style="text-align:right; color:${bal > 0 ? '#dc2626' : '#0f172a'};">${fmtInr(bal)}</td></tr>
        </table>
        <div style="display:flex; justify-content:space-between; margin-top:42px; font-size:12px; text-align:center;">
          <div style="width:30%; border-top:1px solid #0f172a; padding-top:6px;">Parent / Remitter Sign</div>
          <div style="width:30%; border-top:1px solid #0f172a; padding-top:6px;">Cashier / Accountant</div>
          <div style="width:30%; border-top:1px dashed #64748b; padding-top:6px;">Institution Seal</div>
        </div>
      </div>
    `;
    exportPdf(formatPdfFilename(`Receipt-${c.registrationNo || c.fullName}`), `Admission Fee Receipt — ${c.fullName}`, html);
  }

  static printAdmissionAndAffidavit(c) {
    const extra = c.extraData || {};
    const terms = esc(getAffidavitText()).replace(/\n/g, '<br>');
    const html = `
      <div style="font-family:Arial, sans-serif; color:#0f172a; font-size:12px; line-height:1.45;">
        <div style="text-align:center; border-bottom:2px solid #1A659F; padding-bottom:10px; margin-bottom:14px;">
          <h2 style="margin:0; color:#1A659F; font-size:19px;">THAIBA COLLEGE OF INTEGRATED STUDIES</h2>
          <div style="font-size:11px; color:#475569;">Run by: Thaiba Heritage, Kolkata • Admission Form &amp; Undertaking Affidavit (4 Jan 2027 Intake)</div>
        </div>
        <table style="width:100%; border-collapse:collapse; margin-bottom:16px;" border="1" cellpadding="6">
          <tr style="background:#eef5fa;"><th colspan="4" style="text-align:left;">A. STUDENT &amp; INDUCCION DETAILS</th></tr>
          <tr><td><strong>Full Name</strong></td><td>${esc(c.fullName)}</td><td><strong>INDUCCION Reg No</strong></td><td>${esc(c.registrationNo)}</td></tr>
          <tr><td><strong>Campus Assigned</strong></td><td>${esc(c.assignedCampusLocation || '—')}</td><td><strong>Level / Class</strong></td><td>${esc(extra.level || '—')} / ${esc(extra.schoolClass || c.classGrade || '—')}</td></tr>
          <tr><td><strong>Date of Birth</strong></td><td>${esc((extra.dob || c.dob || '—').slice(0, 10))}</td><td><strong>Blood Group / Gender</strong></td><td>${esc(extra.bloodGroup || '—')} / ${esc(c.gender || '—')}</td></tr>
          <tr><td><strong>Guardian Name</strong></td><td>${esc(extra.parentName || c.parentName || '—')}</td><td><strong>Phone</strong></td><td>${esc(extra.parentPhone || c.parentPhone || '—')}</td></tr>
          <tr><td><strong>Aadhaar / ID No</strong></td><td>${esc(extra.aadhaar || '—')}</td><td><strong>Residential Status</strong></td><td>${esc(extra.residentialStatus || 'Hosteller')}</td></tr>
          <tr><td><strong>Address</strong></td><td colspan="3">${esc(extra.address || c.address || '—')}</td></tr>
          <tr><td><strong>INDUCCION Score</strong></td><td>W: ${c.writtenMarks ?? '—'} · V: ${c.vivaMarks ?? '—'} (Total: ${c.totalMarks ?? 0})</td><td><strong>Fee Paid / Receipt</strong></td><td>${fmtInr(c.feePaid || 0)} (${esc(c.receiptNo || 'Pending')})</td></tr>
        </table>

        <div style="border:1.5px solid #0f172a; padding:14px 16px; border-radius:4px; margin-bottom:24px;">
          <h3 style="margin:0 0 8px; text-align:center; font-size:14px; text-transform:uppercase; letter-spacing:0.06em; text-decoration:underline;">B. AFFIDAVIT &amp; UNDERTAKING</h3>
          <div style="font-size:11.5px; line-height:1.6;">${terms}</div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:36px 28px; margin-top:46px; font-size:12px; text-align:center;">
          <div>
            <div style="height:46px;"></div>
            <div style="border-top:1px solid #0f172a; padding-top:5px;"><strong>Student Signature</strong><br><span style="font-size:10px; color:#64748b;">Name: ${esc(c.fullName)}</span></div>
          </div>
          <div>
            <div style="height:46px;"></div>
            <div style="border-top:1px solid #0f172a; padding-top:5px;"><strong>Parent / Guardian Signature</strong><br><span style="font-size:10px; color:#64748b;">Name: ${esc(extra.parentName || c.parentName || '')}</span></div>
          </div>
          <div>
            <div style="height:56px;"></div>
            <div style="border-top:1px solid #0f172a; padding-top:5px;"><strong>Principal / Authorized Signatory</strong><br><span style="font-size:10px; color:#64748b;">Date: _______________</span></div>
          </div>
          <div>
            <div style="height:56px; border:1.5px dashed #64748b; border-radius:8px; display:flex; align-items:center; justify-content:center; color:#94a3b8; font-size:10px;">AFFIX OFFICIAL SEAL</div>
            <div style="padding-top:5px;"><strong>Institution Seal / Stamp</strong></div>
          </div>
        </div>
      </div>
    `;
    exportPdf(formatPdfFilename(`Admission-Affidavit-${c.registrationNo || c.fullName}`), `Admission Form & Affidavit — ${c.fullName}`, html);
  }
}

export default AdmissionsEntryModule;
