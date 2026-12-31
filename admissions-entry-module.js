/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — 3-Desk Admission Entry Pipeline
 *   Desk 1: Data Collection (Search INDUCCION passed candidates, collect student/parent data)
 *   Desk 2: Photo (Camera OR Printer Scan auto-crop), Documents (Aadhaar, Birth Cert, TC),
 *           Admission Fee Payment, Receipt Print & A4 Admission Form + Affidavit Print
 *   Desk 3: Principal Approval (Verify signed paper, Approve & auto-enroll into Students + Invoices)
 *   + Admin Duty Assignment (Assign specific users to Desk 1 / Desk 2 / Desk 3; Admin can run ALL)
 */

import { authService } from './auth-service.js';
import { dbService } from './supabase-client.js';
import { admissionService } from './admission-service.js';
import { auditService } from './audit-service.js';
import { UIComponents } from './ui-components.js';
import { TMS_CONFIG, generateNextStudentRegNo, formatDateDDMMYYYY, formatDateTime12h } from './config.js';
import { PermissionEngine } from './permission-engine.js';
import { downloadCsv, exportPdf, formatPdfFilename, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg, resolvePdfLogoUrl } from './export-utils.js';
import { mediaService } from './media-service.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';
import { BLOOD_GROUPS, buildStateOptionsHtml, buildDistrictOptionsHtml, fetchPinDetails, fetchIfscDetails } from './india-location-data.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');
const AFFIDAVIT_STORAGE_KEY = 'tgcis_admission_affidavit_terms_v1';

const DEFAULT_AFFIDAVIT_TEXT = `1. I/We confirm that the student and parent/guardian have read and understood the current TGCIS Student Rules, Regulations & Residential Life Manual and agree to follow it and all duly communicated institutional instructions. Ignorance of the rules shall not be an excuse.
2. We understand the fees: admission ₹5,000 including first-year books (₹2,500 for eligible orphan students); monthly fee ₹1,000; examination ₹50 per exam; revaluation ₹100 per paper. A score above 80% in a semester examination qualifies the student for a 100% scholarship on the applicable fee for the immediately following semester. Examination fees are separate.
3. We agree to the leave policy: maximum four leave occasions and an annual allowance of 44 days, subject to both limits. Planned leave requires a written application at least 48 hours in advance stating departure and expected return date/time. Extensions must be reported and approved before the return deadline. Unauthorised late return may incur ₹100 per day, subject to review of exceptional circumstances.
4. We will follow communication and visit rules: one weekly scheduled parent call of up to seven minutes per student; parent calls through the official office number from 2:00 PM until Maghrib; Friday campus visits after informing the batch teacher on Thursday; meetings at reception/office only; and Friday outings with parents only with prior permission. Emergencies may be reported to the office at any time.
5. We will follow the prescribed dress code, academic and examination requirements, prayer and daily timetable, hostel discipline, cleanliness, health and safety instructions. Personal mobile phones or electronic devices may not be kept or used without specific institutional authorisation.
6. The student shall act respectfully and shall not engage in bullying, harassment, fighting, theft, substance use, property damage or conduct endangering others or disrupting the institution. Damage caused by the student may require reasonable compensation after review. The student shall not leave campus without prior permission.
7. We understand that a reported violation may lead to counselling or proportionate disciplinary action after the student is given an opportunity to explain. We will cooperate with the institution and promptly report relevant medical, safety or emergency matters.`;

function getAffidavitText() {
  try { return localStorage.getItem(AFFIDAVIT_STORAGE_KEY) || DEFAULT_AFFIDAVIT_TEXT; } catch (_) { return DEFAULT_AFFIDAVIT_TEXT; }
}
const fmtDate = (v) => formatDateDDMMYYYY(v);
const fmtInr = (n) => `₹ ${Number(n || 0).toLocaleString('en-IN')}`;

const DOC_SLOTS = [
  { key: 'aadhaar', label: 'Aadhaar Card' },
  { key: 'birthCert', label: 'Birth Certificate' },
  { key: 'tc', label: 'Transfer Certificate (TC)' },
  { key: 'other', label: 'Other Document / Marksheet' }
];

const STAGE_META = {
  desk1_pending: { label: 'Desk 1 · Data Pending', cls: 'badge-secondary' },
  desk2_pending: { label: 'Desk 2 · Photo/Fee', cls: 'badge-info' },
  principal_pending: { label: 'Desk 3 · Principal', cls: 'badge-warning' },
  returned: { label: 'Returned to Desk 2', cls: 'badge-danger' },
  approved: { label: 'Approved & Enrolled', cls: 'badge-success' }
};

function autoCropToPassport(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const targetRatio = 3 / 4;
      let sw = img.width, sh = img.height, sx = 0, sy = 0;
      const curRatio = sw / sh;
      if (curRatio > targetRatio) {
        sw = Math.round(sh * targetRatio);
        sx = Math.round((img.width - sw) / 2);
      } else {
        sh = Math.round(sw / targetRatio);
        sy = Math.round((img.height - sh) / 3);
      }
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 360, 480);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 360, 480);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

/**
 * Interactive 3:4 Passport Photo Cropper overlay (mouse drag, touch drag, zoom & rotate 90°).
 * Renders above any open modal so Desk 2 form state is never lost.
 * Resolves with cropped JPEG data URL (360×480), or null if cancelled.
 */
function openPassportCropper(sourceUrl) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed; inset:0; z-index:1000000; background:rgba(15,23,42,0.78); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:16px;';
    overlay.innerHTML = `
      <div style="width:100%; max-width:380px; background:#fff; color:#0f172a; border-radius:18px; padding:16px; box-shadow:0 24px 60px rgba(0,0,0,0.45); font-family:'Anek Malayalam',system-ui,sans-serif;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <div style="font-weight:800; font-size:0.98rem;">Crop Passport Photo (3:4)</div>
          <button type="button" id="crop-close" style="border:0; background:#f1f5f9; width:30px; height:30px; border-radius:8px; cursor:pointer; font-weight:800; color:#334155;">✕</button>
        </div>
        <div style="display:flex; justify-content:center; background:#0f172a; border-radius:12px; padding:12px; margin-bottom:12px;">
          <canvas id="crop-canvas" width="240" height="320" style="width:240px; height:320px; border-radius:8px; border:2px solid #38bdf8; cursor:grab; touch-action:none; background:#1e293b;"></canvas>
        </div>
        <div style="font-size:0.74rem; color:#64748b; text-align:center; margin-bottom:10px;">Drag to center face • Use slider to zoom • Rotate if sideways</div>
        <div style="display:flex; align-items:center; gap:10px; margin-bottom:14px;">
          <span style="font-size:0.76rem; font-weight:700; color:#475569;">Zoom</span>
          <input type="range" id="crop-zoom" min="1" max="3" step="0.02" value="1" style="flex:1; accent-color:#1A659F;">
          <button type="button" id="crop-rotate" class="btn btn-secondary btn-sm" style="padding:5px 10px; font-size:0.76rem;">↻ 90°</button>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" id="crop-cancel" class="btn btn-secondary btn-sm">Cancel</button>
          <button type="button" id="crop-apply" class="btn btn-primary btn-sm">Apply Crop &amp; Save</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector('#crop-canvas');
    const ctx = canvas.getContext('2d');
    const zoomInput = overlay.querySelector('#crop-zoom');
    let zoom = 1, rot = 0, ox = 0, oy = 0, dragging = false, lx = 0, ly = 0;

    const img = new Image();
    img.crossOrigin = 'anonymous';

    const drawTo = (targetCanvas) => {
      const tw = targetCanvas.width, th = targetCanvas.height;
      const tctx = targetCanvas.getContext('2d');
      tctx.fillStyle = '#FFFFFF';
      tctx.fillRect(0, 0, tw, th);
      if (!img.width || !img.height) return;
      const isSwapped = Math.abs(rot) % 180 === 90;
      const effW = isSwapped ? img.height : img.width;
      const effH = isSwapped ? img.width : img.height;
      const baseScale = Math.max(tw / effW, th / effH);
      const scale = baseScale * zoom;
      const sx = tw / 240;
      tctx.save();
      tctx.translate(tw / 2 + ox * sx, th / 2 + oy * sx);
      tctx.rotate((rot * Math.PI) / 180);
      tctx.scale(scale, scale);
      tctx.drawImage(img, -img.width / 2, -img.height / 2);
      tctx.restore();
    };

    const render = () => drawTo(canvas);
    img.onload = render;
    img.onerror = () => {
      overlay.remove();
      resolve(null);
    };
    img.src = sourceUrl;

    zoomInput.addEventListener('input', () => { zoom = Number(zoomInput.value); render(); });
    overlay.querySelector('#crop-rotate').addEventListener('click', () => { rot = (rot + 90) % 360; ox = 0; oy = 0; render(); });

    canvas.addEventListener('pointerdown', (e) => {
      dragging = true; lx = e.clientX; ly = e.clientY;
      canvas.style.cursor = 'grabbing';
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      ox += e.clientX - lx; oy += e.clientY - ly;
      lx = e.clientX; ly = e.clientY;
      render();
    });
    const endDrag = () => { dragging = false; canvas.style.cursor = 'grab'; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    const finish = (result) => { overlay.remove(); resolve(result); };
    overlay.querySelector('#crop-close').addEventListener('click', () => finish(null));
    overlay.querySelector('#crop-cancel').addEventListener('click', () => finish(null));
    overlay.querySelector('#crop-apply').addEventListener('click', () => {
      try {
        const out = document.createElement('canvas');
        out.width = 360; out.height = 480;
        drawTo(out);
        finish(out.toDataURL('image/jpeg', 0.86));
      } catch (_) {
        finish(null);
      }
    });
  });
}

export class AdmissionsEntryModule {
  static _tab = 'desk1'; // 'desk1' | 'desk2' | 'desk3' | 'transfer' | 'duties' | 'direct'
  static _search = '';
  static _campusFilter = 'all';
  static _page = 1;
  static _pageSize = Number(typeof localStorage !== 'undefined' && localStorage.getItem('tgcis_adm_page_size')) || 10;
  static _candidates = [];
  static _duties = [];
  static _profiles = [];
  static _chouminiStudents = [];

  static _campusMeta(c) {
    const isTransfer = Boolean(c?.extraData?.isTransfer || c?.intakeBatch === 'Choumini → Main Transfer');
    if (isTransfer) return { id: 'tgcis', label: 'TGCIS MAJHIKHANDA (Transfer from Choumini)', short: 'Choumini → Main', isTransfer: true };
    const loc = String(c?.assignedCampusLocation || '').toUpperCase();
    if (loc.includes('CHOUMINI')) return { id: 'tgcis-choumini', label: 'TGCIS CHOUMINI (Junior Campus)', short: 'CHOUMINI (Junior)', isTransfer: false };
    return { id: 'tgcis', label: 'TGCIS MAJHIKHANDA (Main Campus)', short: 'MAJHIKHANDA (Main)', isTransfer: false };
  }

  static _isAdminUser(user) {
    return PermissionEngine.isSuperAdmin() ||
      ['admin', 'super_admin', 'central_admin', 'principal'].includes(String(user?.role || '').toLowerCase());
  }

  static _allowedDesks(user) {
    if (this._isAdminUser(user)) return new Set(['desk1', 'desk2', 'desk3', 'approved', 'transfer', 'duties', 'direct']);
    const myDuty = this._duties.find((d) => d.userId === user?.id || (user?.email && d.userEmail === user.email));
    const set = new Set(Array.isArray(myDuty?.desks) ? myDuty.desks : []);
    set.add('approved');
    set.add('transfer');
    set.add('direct');
    if (set.size === 3) set.add('desk1'); // default desk 1 if unassigned office staff
    return set;
  }

  static async render(container) {
    this._container = container;
    const user = authService.getCurrentUser() || {};
    let apps = [], candidates = [], duties = [], profiles = [], allStudents = [];
    try {
      [apps, candidates, duties, profiles, allStudents] = await Promise.all([
        admissionService.listApplications().catch(() => []),
        dbService.select('induccion_passed_candidates').catch(() => []),
        dbService.select('admission_desk_duties').catch(() => []),
        dbService.select('profiles').catch(() => []),
        dbService.select('students').catch(() => [])
      ]);
    } catch (_) {}

    this._candidates = (candidates || []).sort((a, b) => String(a.registrationNo || '').localeCompare(String(b.registrationNo || '')));
    this._duties = duties || [];
    this._profiles = (profiles || []).filter((p) => !['student', 'parent', 'pending'].includes(p.role));
    this._chouminiStudents = (allStudents || []).filter((s) => String(s.schoolId || s.school_id || '').toLowerCase() === 'tgcis-choumini');

    const allowed = this._allowedDesks(user);
    const isAdmin = this._isAdminUser(user);
    if (!allowed.has(this._tab)) {
      this._tab = Array.from(allowed)[0] || 'desk1';
    }

    const mine = (apps || []).filter((a) => a.submittedBy && a.submittedBy === user.id);
    const stageOf = (c) => c.pipelineStage || (c.enrollmentStatus === 'enrolled' ? 'approved' : 'desk1_pending');
    const cDesk1 = this._candidates.filter((c) => stageOf(c) === 'desk1_pending');
    const cDesk2 = this._candidates.filter((c) => ['desk2_pending', 'returned'].includes(stageOf(c)));
    const cDesk3 = this._candidates.filter((c) => stageOf(c) === 'principal_pending');
    const cApproved = this._candidates.filter((c) => stageOf(c) === 'approved');
    const feesCollected = this._candidates.reduce((s, c) => s + Number(c.feePaid || 0), 0);

    const campuses = Array.from(new Set(this._candidates.map((c) => c.assignedCampusLocation || 'Unassigned'))).sort();
    const q = this._search.trim().toLowerCase();
    const filterList = (arr) => arr.filter((c) => {
      const loc = c.assignedCampusLocation || 'Unassigned';
      if (this._campusFilter !== 'all' && loc !== this._campusFilter) return false;
      if (!q) return true;
      return [c.fullName, c.registrationNo, c.parentName, c.parentPhone, c.division, c.classGrade, loc]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Admission Entry — 3-Desk Pipeline',
          subtitle: `Desk 1 (Data) → Desk 2 (Photo, Docs, Fee & Print) → Desk 3 (Principal Sign & Approval) • ${esc(user.name || 'Staff')}.`,
          breadcrumbs: [{ label: 'Admission Entry' }],
          badge: '4 Jan 2027 Intake',
          actionsHtml: `
            <button class="btn btn-secondary" id="btn-edit-affidavit"><i data-lucide="file-signature"></i> Affidavit Terms</button>
            <button class="btn btn-primary" id="btn-open-admission-form"><i data-lucide="clipboard-pen"></i> Direct Form (A4)</button>
          `
        })}

        <div class="kpi-grid" style="margin-bottom:20px;">
          ${UIComponents.renderKpiCard({ title: 'Desk 1 · Data Queue', value: cDesk1.length, icon: 'clipboard-list', color: 'blue', subtitle: 'Awaiting Data Entry' })}
          ${UIComponents.renderKpiCard({ title: 'Desk 2 · Photo & Fee', value: cDesk2.length, icon: 'camera', color: 'purple', subtitle: `${fmtInr(feesCollected)} Collected` })}
          ${UIComponents.renderKpiCard({ title: 'Desk 3 · Principal', value: cDesk3.length, icon: 'file-signature', color: 'amber', subtitle: 'Awaiting Sign & Approval' })}
          ${UIComponents.renderKpiCard({ title: 'Approved & Enrolled', value: cApproved.length, icon: 'check-circle-2', color: 'emerald', subtitle: `of ${this._candidates.length} candidates` })}
        </div>

        <!-- Organized Navigation Tabs -->
        <div class="tms-segmented-tabs adm-pipeline-tabs" style="margin-bottom:16px;">
          ${allowed.has('desk1') ? `<button type="button" class="tms-tab-pill ${this._tab === 'desk1' ? 'active' : ''}" data-adm-tab="desk1"><i data-lucide="clipboard-list"></i><span>Desk 1 · Data</span><span class="tab-badge">${cDesk1.length}</span></button>` : ''}
          ${allowed.has('desk2') ? `<button type="button" class="tms-tab-pill ${this._tab === 'desk2' ? 'active' : ''}" data-adm-tab="desk2"><i data-lucide="camera"></i><span>Desk 2 · Photo &amp; Fee</span><span class="tab-badge">${cDesk2.length}</span></button>` : ''}
          ${allowed.has('desk3') ? `<button type="button" class="tms-tab-pill ${this._tab === 'desk3' ? 'active' : ''}" data-adm-tab="desk3"><i data-lucide="shield-check"></i><span>Desk 3 · Principal</span><span class="tab-badge">${cDesk3.length}</span></button>` : ''}
          <button type="button" class="tms-tab-pill ${this._tab === 'approved' ? 'active' : ''}" data-adm-tab="approved"><i data-lucide="check-circle-2"></i><span>Approved</span><span class="tab-badge">${cApproved.length}</span></button>
          <button type="button" class="tms-tab-pill ${this._tab === 'transfer' ? 'active' : ''}" data-adm-tab="transfer" title="Choumini → Main Campus Transfers"><i data-lucide="arrow-left-right"></i><span>Transfers</span><span class="tab-badge">${this._chouminiStudents.length}</span></button>
          ${isAdmin ? `<button type="button" class="tms-tab-pill ${this._tab === 'duties' ? 'active' : ''}" data-adm-tab="duties"><i data-lucide="user-cog"></i><span>Desk Duties</span><span class="tab-badge">${this._duties.length}</span></button>` : ''}
          <button type="button" class="tms-tab-pill ${this._tab === 'direct' ? 'active' : ''}" data-adm-tab="direct"><i data-lucide="file-text"></i><span>Direct Forms</span><span class="tab-badge">${mine.length}</span></button>
        </div>

        ${this._tab === 'transfer' ? this._renderTransferTab() : this._tab === 'duties' ? this._renderDutiesTab() : this._tab === 'direct' ? this._renderDirectTab(mine) : `
          <div class="card">
            <div class="card-header ind-roster-header">
              <div class="ind-roster-header-inner">
                <div class="ind-roster-heading">
                  <h3 class="card-title">
                    ${this._tab === 'desk1' ? 'Desk 1 — Student & Parent Data Collection' : this._tab === 'desk2' ? 'Desk 2 — Photo (Camera / Scan), Documents, Payment & Print' : this._tab === 'desk3' ? 'Desk 3 — Principal Verification, Sign & Approval' : 'Approved & Enrolled Students'}
                  </h3>
                  <p class="card-desc" style="margin-top:2px;">
                    ${this._tab === 'desk1' ? 'Shows only candidates awaiting Desk 1 data entry (or returned from Desk 2).' : this._tab === 'desk2' ? 'Shows only candidates forwarded from Desk 1 (or returned from Desk 3).' : this._tab === 'desk3' ? 'Shows only candidates forwarded from Desk 2 awaiting Principal approval.' : 'All verified, approved, and enrolled candidates with printable forms & receipts.'}
                  </p>
                </div>
                <div class="ind-roster-controls">
                  <button type="button" class="btn btn-primary btn-sm" id="btn-ind-add-candidate"><i data-lucide="user-plus"></i> Add Candidate</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-ind-export-csv"><i data-lucide="download"></i> Export CSV</button>
                </div>
              </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:14px;">
              <select class="form-select" id="ind-filter-campus" style="width:auto; min-width:150px;">
                <option value="all" ${this._campusFilter === 'all' ? 'selected' : ''}>All Campuses (${this._candidates.length})</option>
                ${campuses.map((cm) => `<option value="${esc(cm)}" ${this._campusFilter === cm ? 'selected' : ''}>${esc(cm)}</option>`).join('')}
              </select>
              <input type="text" class="form-input" id="ind-search" placeholder="Search name, IND26 ID, parent, phone..." value="${esc(this._search)}" style="flex:1 1 220px; min-width:170px; max-width:320px; height:38px;">
            </div>

            ${this._renderPipelineTable(
              filterList(
                this._tab === 'desk1' ? cDesk1
                  : this._tab === 'desk2' ? cDesk2
                  : this._tab === 'desk3' ? cDesk3
                  : cApproved
              ),
              this._tab,
              stageOf
            )}
          </div>
        `}
      </div>
    `;

    this._bindEvents(container, user);
    UIComponents.refreshIcons();
  }

  static _renderPipelineTable(list, desk, stageOf) {
    const total = list.length;
    const pageSize = this._pageSize || 10;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (this._page > totalPages) this._page = 1;
    const start = (this._page - 1) * pageSize;
    const pageList = list.slice(start, start + pageSize);

    return `
      <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
        <table class="tms-table" style="width:100%;">
          <thead>
            <tr>
              <th>CANDIDATE</th>
              <th>REG NO / CAMPUS</th>
              <th>PHOTO &amp; DOCS</th>
              <th>FEE / RECEIPT</th>
              <th>STAGE</th>
              <th style="text-align:right;">ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            ${pageList.length ? pageList.map((c) => {
              const st = stageOf(c);
              const meta = STAGE_META[st] || STAGE_META.desk1_pending;
              const docs = c.documents || {};
              const docCount = DOC_SLOTS.filter((s) => Boolean(docs[s.key]?.url || docs[s.key]?.dataUrl)).length;
              return `
                <tr>
                  <td>
                    <div style="display:flex; align-items:center; gap:10px;">
                      <div style="width:36px; height:44px; border-radius:8px; overflow:hidden; background:#e2e8f0; border:1px solid #cbd5e1; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                        ${c.photoDataUrl ? `<img src="${esc(c.photoDataUrl)}" style="width:100%;height:100%;object-fit:cover;">` : '<i data-lucide="user" style="width:16px;height:16px;color:#64748b;"></i>'}
                      </div>
                      <div>
                        <div style="font-weight:700;">${esc(c.fullName)}</div>
                        <div style="font-size:0.74rem; color:var(--text-muted);">${esc(c.parentName || '—')} · ${esc(c.parentPhone || '—')}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="tms-id-badge">${esc(c.registrationNo)}</span>
                    ${c.admissionNo ? `<div style="font-size:0.72rem; color:#059669; font-weight:700; margin-top:2px;">ID: ${esc(c.admissionNo)}</div>` : ''}
                    <div style="font-size:0.74rem; color:var(--text-muted); margin-top:2px;">${esc(c.assignedCampusLocation || 'Unassigned')} · ${esc(c.classGrade || '')}</div>
                  </td>
                  <td>
                    <div>${c.photoDataUrl ? '<span class="badge badge-success">Photo OK</span>' : '<span class="badge badge-secondary">No Photo</span>'}</div>
                    <div style="font-size:0.73rem; color:var(--text-muted); margin-top:3px;">Docs: <strong>${docCount}/${DOC_SLOTS.length}</strong></div>
                  </td>
                  <td style="font-size:0.8rem;">
                    ${Number(c.feePaid || 0) > 0 ? `<strong style="color:#059669;">${fmtInr(c.feePaid)}</strong><div class="font-mono" style="font-size:0.72rem; color:var(--text-muted);">${esc(c.receiptNo || '')}</div>` : '<span style="color:var(--text-muted);">Unpaid</span>'}
                  </td>
                  <td>
                    <span class="badge ${meta.cls}">${meta.label}</span>
                    ${c.principalRemarks && st === 'returned' ? `<div style="font-size:0.72rem; color:#dc2626; margin-top:2px;">${esc(c.principalRemarks)}</div>` : ''}
                  </td>
                  <td style="text-align:right; white-space:nowrap;">
                    <button type="button" class="tms-table-action-btn btn-ind-view" data-id="${esc(c.id)}" title="View Full Candidate Details"><i data-lucide="eye" style="width:15px;height:15px;"></i></button>
                    <button type="button" class="tms-table-action-btn btn-ind-edit" data-id="${esc(c.id)}" title="Edit Candidate"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                    ${desk === 'desk1' ? `<button type="button" class="btn btn-primary btn-sm btn-open-desk1" data-id="${esc(c.id)}"><i data-lucide="clipboard-pen"></i> Data Entry</button>` : ''}
                    ${desk === 'desk2' ? `
                      <button type="button" class="btn btn-primary btn-sm btn-open-desk2" data-id="${esc(c.id)}"><i data-lucide="camera"></i> Photo / Fee</button>
                      <button type="button" class="tms-table-action-btn btn-ind-print-form" data-id="${esc(c.id)}" title="Print Full Form & Affidavit (5 Pages)"><i data-lucide="file-signature" style="width:15px;height:15px;"></i></button>
                      <button type="button" class="tms-table-action-btn btn-ind-print-parent" data-id="${esc(c.id)}" title="Print Parent Copy (1 Page A4)" style="color:#065f46;"><i data-lucide="file-check-2" style="width:15px;height:15px;"></i></button>
                      ${Number(c.feePaid || 0) > 0 ? `<button type="button" class="tms-table-action-btn btn-ind-print-receipt" data-id="${esc(c.id)}" title="Print Fee Receipt"><i data-lucide="receipt" style="width:15px;height:15px;"></i></button>` : ''}
                    ` : ''}
                    ${desk === 'desk3' ? `
                      <button type="button" class="tms-table-action-btn btn-ind-print-form" data-id="${esc(c.id)}" title="View / Print Form"><i data-lucide="printer" style="width:15px;height:15px;"></i></button>
                      ${st !== 'approved' ? `
                        <button type="button" class="btn btn-secondary btn-sm btn-desk3-return" data-id="${esc(c.id)}" style="color:#dc2626;">← Back to Desk 2</button>
                        <button type="button" class="btn btn-primary btn-sm btn-desk3-approve" data-id="${esc(c.id)}"><i data-lucide="check-circle-2"></i> Approve</button>
                      ` : '<span class="badge badge-success">Done</span>'}
                    ` : ''}
                    ${desk === 'approved' ? `
                      <button type="button" class="tms-table-action-btn btn-ind-print-form" data-id="${esc(c.id)}" title="Print Full Form & Affidavit (5 Pages)"><i data-lucide="file-signature" style="width:15px;height:15px;"></i></button>
                      <button type="button" class="tms-table-action-btn btn-ind-print-parent" data-id="${esc(c.id)}" title="Print Parent Copy (1 Page A4)" style="color:#065f46;"><i data-lucide="file-check-2" style="width:15px;height:15px;"></i></button>
                      ${Number(c.feePaid || 0) > 0 ? `<button type="button" class="tms-table-action-btn btn-ind-print-receipt" data-id="${esc(c.id)}" title="Print Fee Receipt"><i data-lucide="receipt" style="width:15px;height:15px;"></i></button>` : ''}
                    ` : ''}
                    <button type="button" class="tms-table-action-btn btn-ind-delete" data-id="${esc(c.id)}" title="Delete Candidate" style="color:#ef4444;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                  </td>
                </tr>
              `;
            }).join('') : `<tr><td colspan="6" style="text-align:center; padding:30px; color:var(--text-muted);">No candidates currently in this desk queue.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="ind-mobile-list ind-mode-active">
        ${pageList.length ? pageList.map((c) => {
          const st = stageOf(c);
          const meta = STAGE_META[st] || STAGE_META.desk1_pending;
          const docs = c.documents || {};
          const docCount = DOC_SLOTS.filter((s) => Boolean(docs[s.key]?.url || docs[s.key]?.dataUrl)).length;
          return `
            <div class="ind-mobile-row adm-mobile-card">
              <div class="ind-mobile-row-top">
                <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                  <div class="tms-student-avatar" style="width:36px !important; height:42px !important;">
                    ${c.photoDataUrl ? `<img src="${esc(c.photoDataUrl)}" style="width:100%;height:100%;object-fit:cover;">` : '<i data-lucide="user" style="width:16px;height:16px;"></i>'}
                  </div>
                  <div style="min-width:0;">
                    <div class="ind-mobile-row-title">${esc(c.fullName)}</div>
                    <div class="ind-mobile-row-sub">${esc(c.registrationNo)}${c.admissionNo ? ' · ID ' + esc(c.admissionNo) : ''} · ${esc(c.assignedCampusLocation || 'Unassigned')}</div>
                  </div>
                </div>
                <span class="badge ${meta.cls}" style="flex-shrink:0;">${meta.label}</span>
              </div>
              <div class="ind-mobile-row-meta" style="font-size:0.75rem;">
                <span>Docs: <strong>${docCount}/${DOC_SLOTS.length}</strong> · ${c.photoDataUrl ? '<span style="color:#059669; font-weight:700;">Photo OK</span>' : 'No Photo'}</span>
                <span>${Number(c.feePaid || 0) > 0 ? `<strong style="color:#059669;">${fmtInr(c.feePaid)}</strong>` : 'Unpaid'}</span>
              </div>
              <div class="adm-mobile-actions">
                <div class="adm-mob-primary">
                  ${desk === 'desk1' ? `<button type="button" class="btn btn-primary btn-sm btn-open-desk1" data-id="${esc(c.id)}"><i data-lucide="clipboard-pen"></i> Data Entry</button>` : ''}
                  ${desk === 'desk2' ? `<button type="button" class="btn btn-primary btn-sm btn-open-desk2" data-id="${esc(c.id)}"><i data-lucide="camera"></i> Photo / Docs / Fee</button>` : ''}
                  ${desk === 'desk3' && st !== 'approved' ? `
                    <button type="button" class="btn btn-secondary btn-sm btn-desk3-return" data-id="${esc(c.id)}" style="color:#dc2626;"><i data-lucide="arrow-left"></i> Back</button>
                    <button type="button" class="btn btn-primary btn-sm btn-desk3-approve" data-id="${esc(c.id)}"><i data-lucide="check-circle-2"></i> Approve</button>
                  ` : (desk === 'desk3' ? '<span class="badge badge-success" style="justify-content:center; padding:8px;">Approved &amp; Enrolled</span>' : '')}
                </div>
                <div class="adm-mob-secondary">
                  <button type="button" class="btn btn-secondary btn-sm btn-ind-view" data-id="${esc(c.id)}" title="View"><i data-lucide="eye"></i><span>View</span></button>
                  <button type="button" class="btn btn-secondary btn-sm btn-ind-edit" data-id="${esc(c.id)}" title="Edit"><i data-lucide="pencil"></i><span>Edit</span></button>
                  ${desk === 'desk2' || desk === 'approved' ? `
                    <button type="button" class="btn btn-secondary btn-sm btn-ind-print-form" data-id="${esc(c.id)}" title="Print Form & Affidavit"><i data-lucide="printer"></i><span>Form</span></button>
                    <button type="button" class="btn btn-secondary btn-sm btn-ind-print-parent" data-id="${esc(c.id)}" style="color:#065f46;" title="Print Parent Copy"><i data-lucide="file-check-2"></i><span>Parent</span></button>
                    ${Number(c.feePaid || 0) > 0 ? `<button type="button" class="btn btn-secondary btn-sm btn-ind-print-receipt" data-id="${esc(c.id)}" title="Print Fee Receipt"><i data-lucide="receipt"></i><span>Receipt</span></button>` : ''}
                  ` : `<button type="button" class="btn btn-secondary btn-sm btn-ind-print-form" data-id="${esc(c.id)}" title="Print Form"><i data-lucide="printer"></i><span>Form</span></button>`}
                  <button type="button" class="btn btn-secondary btn-sm btn-ind-delete" data-id="${esc(c.id)}" style="color:#ef4444;" title="Delete"><i data-lucide="trash-2"></i><span>Delete</span></button>
                </div>
              </div>
            </div>
          `;
        }).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No candidates in queue.</div>'}
      </div>
      <div id="adm-pagination">
        ${renderTablePagination({
          page: this._page,
          pageSize,
          totalItems: total,
          pageSizeOptions: [10, 25, 50, 100],
          idPrefix: 'adm-pg'
        })}
      </div>
    `;
  }

  static _renderTransferTab() {
    const transfers = this._candidates.filter((c) => c.extraData?.isTransfer || c.intakeBatch === 'Choumini → Main Transfer');
    return `
      <div class="card" style="margin-bottom:16px; border-left:4px solid #0284c7;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 style="margin:0 0 4px; font-size:1rem;">TGCIS Choumini (Junior) → TGCIS Majhikhanda (Main) Transfers</h3>
            <p style="margin:0; font-size:0.84rem; color:var(--text-muted);">
              <strong>Admission Fee: WAIVED (₹0)</strong> • <strong>Monthly Fee: Applicable</strong> • Required: Photo, Documents (Aadhaar / Birth Cert / TC) &amp; Signed Affidavit. Can be processed on or after 4 Jan 2027.
            </p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btn-add-choumini-transfer"><i data-lucide="user-plus"></i> Add Choumini Transfer</button>
        </div>
      </div>

      ${transfers.length ? `
        <div class="card" style="margin-bottom:16px;">
          <div class="card-header"><h3 class="card-title">Active Transfer Queue</h3><span class="badge badge-info">${transfers.length} transfer(s)</span></div>
          <div class="table-responsive">
            <table class="tms-table" style="width:100%;">
              <thead><tr><th>STUDENT</th><th>REG ID</th><th>FEE RULE</th><th>STAGE</th><th style="text-align:right;">ACTIONS</th></tr></thead>
              <tbody>
                ${transfers.map((c) => {
                  const st = c.pipelineStage || 'desk2_pending';
                  const meta = STAGE_META[st] || STAGE_META.desk2_pending;
                  return `
                    <tr>
                      <td><strong>${esc(c.fullName)}</strong><div style="font-size:0.74rem; color:var(--text-muted);">${esc(c.parentName || '—')} · ${esc(c.parentPhone || '—')}</div></td>
                      <td><span class="tms-id-badge">${esc(c.admissionNo || c.registrationNo)}</span></td>
                      <td><span class="badge badge-success">Adm Fee ₹0</span> <span style="font-size:0.75rem; color:var(--text-muted);">Monthly Fee: ${fmtInr(c.feeAmount || 0)}</span></td>
                      <td><span class="badge ${meta.cls}">${meta.label}</span></td>
                      <td style="text-align:right; white-space:nowrap;">
                        <button type="button" class="btn btn-primary btn-sm btn-open-desk2" data-id="${esc(c.id)}">Photo / Docs / Affidavit</button>
                        <button type="button" class="tms-table-action-btn btn-ind-print-form" data-id="${esc(c.id)}" title="Print Transfer Form + Affidavit"><i data-lucide="printer" style="width:15px;height:15px;"></i></button>
                        ${st !== 'approved' ? `<button type="button" class="btn btn-secondary btn-sm btn-desk3-approve" data-id="${esc(c.id)}">Approve</button>` : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Current TGCIS Choumini Students (${this._chouminiStudents.length} / 27)</h3>
          <span class="badge badge-secondary">Junior Campus</span>
        </div>
        <div class="table-responsive">
          <table class="tms-table" style="width:100%;">
            <thead><tr><th>STUDENT</th><th>REG ID</th><th>LEVEL / CLASS</th><th>GUARDIAN</th><th style="text-align:right;">ACTION</th></tr></thead>
            <tbody>
              ${this._chouminiStudents.length ? this._chouminiStudents.map((s) => {
                const already = transfers.some((t) => t.admittedStudentId === s.id || (s.admissionNo && t.admissionNo === s.admissionNo));
                return `
                  <tr>
                    <td><strong>${esc(s.fullName)}</strong></td>
                    <td><span class="tms-id-badge">${esc(s.admissionNo || '—')}</span></td>
                    <td>${esc(s.level || '—')} ${s.grade ? `· ${esc(s.grade)}` : ''}</td>
                    <td style="font-size:0.8rem;">${esc(s.guardianName || '—')} ${s.guardianPhone ? `<div style="color:var(--text-muted);">${esc(s.guardianPhone)}</div>` : ''}</td>
                    <td style="text-align:right;">
                      ${already ? '<span class="badge badge-info">In Transfer Queue</span>' : `<button type="button" class="btn btn-primary btn-sm btn-start-choumini-transfer" data-stu-id="${esc(s.id)}"><i data-lucide="arrow-right"></i> Start Transfer</button>`}
                    </td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="5" style="text-align:center; padding:26px; color:var(--text-muted);">No students added to <strong>TGCIS Choumini</strong> yet. Import/add the 27 Choumini students under Student Directory (selecting Campus: TGCIS Choumini) or click <strong>+ Add Choumini Transfer</strong> above.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  static _renderDutiesTab() {
    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Assign Admission Desk Duties to Users</h3>
              <p class="card-desc" style="margin-top:2px;">Assign staff to Desk 1 (Data), Desk 2 (Photo, Docs &amp; Fee Print), or Desk 3 (Principal). Admins &amp; Principals can always run ALL desks.</p>
            </div>
            <div class="ind-roster-controls">
              <button type="button" class="btn btn-primary btn-sm" id="btn-add-desk-duty"><i data-lucide="user-plus"></i> Assign User Duty</button>
            </div>
          </div>
        </div>
        <div class="table-responsive">
          <table class="tms-table" style="width:100%;">
            <thead><tr><th>USER</th><th>ASSIGNED DESKS</th><th>ASSIGNED BY</th><th style="text-align:right;">ACTION</th></tr></thead>
            <tbody>
              ${this._duties.length ? this._duties.map((d) => {
                const badges = (Array.isArray(d.desks) ? d.desks : []).map((k) =>
                  `<span class="badge badge-info">${k === 'desk1' ? 'Desk 1 · Data' : k === 'desk2' ? 'Desk 2 · Photo/Fee' : 'Desk 3 · Principal'}</span>`
                ).join(' ');
                return `
                  <tr>
                    <td><div style="font-weight:700;">${esc(d.userName || 'User')}</div><div style="font-size:0.74rem; color:var(--text-muted);">${esc(d.userEmail || '')}</div></td>
                    <td>${badges || '—'}</td>
                    <td style="font-size:0.8rem;">${esc(d.assignedBy || 'Admin')}</td>
                    <td style="text-align:right;">
                      <button type="button" class="tms-table-action-btn btn-del-duty" data-id="${esc(d.id)}" style="color:#ef4444;" title="Remove"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                    </td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="4" style="text-align:center; padding:26px; color:var(--text-muted);">No desk duties assigned yet. Admins can perform all 3 desks automatically.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  static _renderDirectTab(mine) {
    return `
      <div class="card" style="margin-bottom:18px; border-left:4px solid #1A659F;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap;">
          <div>
            <h3 style="font-size:1.05rem; margin:0 0 4px;">Direct Walk-In Admission Form</h3>
            <p style="font-size:0.84rem; color:var(--text-muted); margin:0;">Open the standalone A4 admission portal for non-INDUCCION walk-ins.</p>
          </div>
          <button class="btn btn-primary" id="btn-open-admission-form-banner"><i data-lucide="external-link"></i> Launch Form</button>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h3 class="card-title">Direct Applications Entered by You</h3><span class="badge badge-info">${mine.length} record(s)</span></div>
        <div class="table-responsive">
          <table class="tms-table" style="font-size:0.85rem;">
            <thead><tr><th>Form No</th><th>Candidate</th><th>Class</th><th>Phone</th><th>Fees</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              ${mine.length ? mine.map((a) => `<tr><td class="font-mono">${esc(a.appId || a.id)}</td><td>${esc(a.studentName || '—')}</td><td>${esc(a.grade || '—')}</td><td>${esc(a.phone || '—')}</td><td>${fmtInr(a.feeTotal)}</td><td><span class="badge badge-info">${esc(a.status)}</span></td><td>${fmtDate(a.createdAt)}</td></tr>`).join('') : '<tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">You have not entered any direct applications yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  static _bindEvents(container, user) {
    container.querySelectorAll('[data-adm-tab]').forEach((b) => b.addEventListener('click', () => {
      this._tab = b.dataset.admTab; this._page = 1; this.render(container);
    }));
    const launchForm = () => window.open('/admission', '_blank');
    container.querySelector('#btn-open-admission-form')?.addEventListener('click', launchForm);
    container.querySelector('#btn-open-admission-form-banner')?.addEventListener('click', launchForm);
    container.querySelector('#btn-edit-affidavit')?.addEventListener('click', () => this.openAffidavitEditor());

    container.querySelector('#ind-filter-campus')?.addEventListener('change', (e) => { this._campusFilter = e.target.value; this._page = 1; this.render(container); });
    let t = null;
    container.querySelector('#ind-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { this._search = e.target.value; this._page = 1; this.render(container); }, 200);
    });

    bindPaginationEvents(container.querySelector('#adm-pagination'), {
      onPageChange: (p) => {
        this._page = p;
        this.render(container);
        container.querySelector('#adm-pagination')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      },
      onPageSizeChange: (sz) => {
        this._pageSize = sz;
        this._page = 1;
        try { localStorage.setItem('tgcis_adm_page_size', String(sz)); } catch (_) {}
        this.render(container);
      }
    });

    container.querySelector('#btn-ind-export-csv')?.addEventListener('click', () => {
      downloadCsv(`TGCIS-Admission-Pipeline-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Reg No', 'Full Name', 'Campus', 'Class', 'Stage', 'Fee Paid', 'Receipt No', 'Parent', 'Phone'],
        ...this._candidates.map((c) => [c.registrationNo, c.fullName, c.assignedCampusLocation || '', c.classGrade || '', c.pipelineStage || 'desk1_pending', c.feePaid || 0, c.receiptNo || '', c.parentName || '', c.parentPhone || ''])
      ]);
      UIComponents.showToast('Pipeline exported to CSV.', 'success');
    });

    container.querySelector('#btn-add-choumini-transfer')?.addEventListener('click', () => {
      this.openEditCandidateModal(null, user, { isTransfer: true });
    });
    container.querySelectorAll('.btn-start-choumini-transfer').forEach((b) => b.addEventListener('click', async () => {
      const stu = this._chouminiStudents.find((s) => s.id === b.dataset.stuId);
      if (!stu) return;
      const created = await dbService.insert('induccion_passed_candidates', {
        id: `TRF-${Date.now().toString(36).toUpperCase()}`,
        registrationNo: stu.admissionNo || `TRF-${Date.now().toString().slice(-5)}`,
        admissionNo: stu.admissionNo || null,
        admittedStudentId: stu.id,
        fullName: stu.fullName,
        gender: (stu.gender || 'Male').toUpperCase(),
        dob: stu.dob || null,
        classGrade: stu.grade || null,
        parentName: stu.guardianName || null,
        parentPhone: stu.guardianPhone || null,
        address: stu.address || null,
        assignedCampusLocation: 'MAJHIKHANDA',
        intakeBatch: 'Choumini → Main Transfer',
        pipelineStage: 'desk2_pending',
        finalPassStatus: 'passed',
        feeAmount: 0,
        feePaid: 0,
        extraData: {
          isTransfer: true,
          fromCampus: 'tgcis-choumini',
          admissionFeeWaived: true,
          monthlyFeeApplicable: true,
          level: stu.level || null,
          schoolClass: stu.grade || null,
          parentName: stu.guardianName || null,
          parentPhone: stu.guardianPhone || null,
          address: stu.address || null
        }
      });
      if (created?._syncError) { UIComponents.showToast('Failed to start transfer: ' + created._syncError, 'danger'); return; }
      UIComponents.showToast(`Started Main Campus transfer for ${stu.fullName} (Admission Fee Waived).`, 'success');
      this._tab = 'transfer';
      await this.render(container);
    }));
    container.querySelector('#btn-ind-add-candidate')?.addEventListener('click', () => {
      this.openEditCandidateModal(null, user);
    });
    container.querySelectorAll('.btn-ind-view').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.openViewCandidateModal(c, user);
    }));
    container.querySelectorAll('.btn-ind-edit').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.openEditCandidateModal(c, user);
    }));
    container.querySelectorAll('.btn-ind-delete').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.deleteCandidate(c);
    }));
    container.querySelectorAll('.btn-open-desk1').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.openDesk1Modal(c, user);
    }));
    container.querySelectorAll('.btn-open-desk2').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.openDesk2Modal(c, user);
    }));
    container.querySelectorAll('.btn-desk3-approve').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.approveAtDesk3(c, user);
    }));
    container.querySelectorAll('.btn-desk3-return').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.returnToDesk2(c);
    }));
    container.querySelectorAll('.btn-ind-print-form').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.printAdmissionAndAffidavit(c);
    }));
    container.querySelectorAll('.btn-ind-print-parent').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.printParentCopy(c);
    }));
    container.querySelectorAll('.btn-ind-print-receipt').forEach((b) => b.addEventListener('click', () => {
      const c = this._candidates.find((x) => x.id === b.dataset.id);
      if (c) this.printFeeReceipt(c);
    }));
    container.querySelector('#btn-add-desk-duty')?.addEventListener('click', () => this.openAssignDutyModal(user));
    container.querySelectorAll('.btn-del-duty').forEach((b) => b.addEventListener('click', async () => {
      await dbService.delete('admission_desk_duties', b.dataset.id);
      UIComponents.showToast('Desk duty removed.', 'success');
      await this.render(container);
    }));
  }

  /* ── VIEW FULL CANDIDATE DETAILS ── */
  static openViewCandidateModal(c, user) {
    const extra = c.extraData || {};
    const docs = c.documents || {};
    const st = c.pipelineStage || (c.enrollmentStatus === 'enrolled' ? 'approved' : 'desk1_pending');
    const meta = STAGE_META[st] || STAGE_META.desk1_pending;
    const bal = Math.max(0, Number(c.feeAmount || 0) - Number(c.feePaid || 0));

    const row = (label, val) => `
      <div style="padding:7px 10px; border:1px solid var(--border-color); border-radius:10px;">
        <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.04em; color:var(--text-muted); font-weight:700;">${esc(label)}</div>
        <div style="font-size:0.86rem; font-weight:600; margin-top:2px; word-break:break-word;">${val ? esc(val) : '—'}</div>
      </div>
    `;

    UIComponents.openModal({
      title: `Candidate Profile — ${c.fullName}`,
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:14px;">
          <div style="display:flex; gap:14px; align-items:center; flex-wrap:wrap; padding:12px; border:1px solid var(--border-color); border-radius:14px; background:var(--bg-subtle, #f8fafc);">
            <div style="width:76px; height:100px; border-radius:10px; overflow:hidden; background:#e2e8f0; border:2px solid #93c5fd; flex-shrink:0; display:flex; align-items:center; justify-content:center;">
              ${c.photoDataUrl ? `<img src="${esc(c.photoDataUrl)}" style="width:100%;height:100%;object-fit:cover;">` : '<span style="font-size:10px; color:#64748b; text-align:center;">No<br>Photo</span>'}
            </div>
            <div style="flex:1; min-width:200px;">
              <div style="font-size:1.1rem; font-weight:800;">${esc(c.fullName)}</div>
              <div style="display:flex; flex-wrap:wrap; gap:6px; margin:6px 0;">
                <span class="tms-id-badge">${esc(c.registrationNo)}</span>
                ${c.admissionNo ? `<span class="badge badge-success">Reg ID: ${esc(c.admissionNo)}</span>` : ''}
                <span class="badge ${meta.cls}">${meta.label}</span>
                <span class="badge badge-secondary" style="text-transform:capitalize;">${esc(c.finalPassStatus || c.eligibilityStatus || 'passed')}</span>
              </div>
              <div style="font-size:0.8rem; color:var(--text-muted);">
                Campus: <strong>${esc(c.assignedCampusLocation || 'Unassigned')}</strong> · Intake: <strong>${esc(c.intakeBatch || '4 Jan 2027')}</strong>
              </div>
            </div>
          </div>

          <div>
            <div style="font-weight:800; font-size:0.82rem; margin-bottom:8px; color:var(--text-muted); text-transform:uppercase;">Personal, Academic &amp; Guardian Details</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:8px;">
              ${row('Level (1–8)', extra.level)}
              ${row('School Class / Grade', extra.schoolClass || c.classGrade)}
              ${row('Division / Zone', [c.division, c.zone].filter(Boolean).join(' · '))}
              ${row('Gender / Blood', [c.gender, extra.bloodGroup].filter(Boolean).join(' · '))}
              ${row('Date of Birth', (extra.dob || c.dob) ? formatDateDDMMYYYY(extra.dob || c.dob) : '')}
              ${row('Residential Status', extra.residentialStatus || 'Hosteller')}
              ${row('Guardian Name', extra.parentName || c.parentName)}
              ${row('Guardian Phone', extra.parentPhone || c.parentPhone)}
              ${row('Emergency Phone', c.emergencyPhone)}
              ${row('Aadhaar / ID', extra.aadhaar)}
              ${row('Previous School', extra.prevSchool || c.institution)}
              ${row('District', c.district)}
            </div>
            <div style="margin-top:8px;">${row('Full Address', extra.address || c.address)}</div>
          </div>

          <div>
            <div style="font-weight:800; font-size:0.82rem; margin-bottom:8px; color:var(--text-muted); text-transform:uppercase;">INDUCCION Exam Marks &amp; Fee Summary</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:8px;">
              ${row('Written Marks', c.writtenMarks ?? '—')}
              ${row('Viva Marks', c.vivaMarks ?? '—')}
              ${row('Total Marks', c.totalMarks ?? '—')}
              ${row('Total Fee', fmtInr(c.feeAmount || 0))}
              ${row('Paid Amount', fmtInr(c.feePaid || 0))}
              ${row('Balance Due', fmtInr(bal))}
              ${row('Payment Mode', c.feeMode)}
              ${row('Receipt No', c.receiptNo)}
            </div>
          </div>

          <div>
            <div style="font-weight:800; font-size:0.82rem; margin-bottom:8px; color:var(--text-muted); text-transform:uppercase;">Uploaded Documents</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:8px;">
              ${DOC_SLOTS.map((s) => {
                const d = docs[s.key];
                const hasFile = Boolean(d?.url || d?.dataUrl);
                return `
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border:1px solid var(--border-color); border-radius:10px;">
                    <div style="min-width:0;">
                      <div style="font-size:0.8rem; font-weight:700;">${esc(s.label)}</div>
                      <div style="font-size:0.72rem; color:${hasFile ? '#059669' : 'var(--text-muted)'}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${hasFile ? esc(d.name || 'Attached') : 'Not uploaded'}</div>
                    </div>
                    ${hasFile ? `<div style="display:flex; gap:4px; flex-shrink:0;">
                      <button type="button" class="btn btn-secondary btn-sm btn-vw-open-doc" data-doc-key="${s.key}" style="padding:4px 8px; font-size:0.74rem;" title="Open ${esc(s.label)}">Open</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-vw-dl-doc" data-doc-key="${s.key}" style="padding:4px 7px; font-size:0.74rem; color:#1A659F; border-color:#bfdbfe;" title="Download ${esc(s.label)}"><i data-lucide="download" style="width:13px;height:13px;"></i></button>
                    </div>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div style="font-size:0.78rem; color:var(--text-muted); padding:10px 12px; border:1px dashed var(--border-color); border-radius:10px; line-height:1.6;">
            <strong>Workflow Log:</strong>
            Desk 1: ${esc(c.desk1By || 'Pending')} ${c.desk1At ? `(${formatDateTime12h(c.desk1At)})` : ''} &nbsp;|&nbsp;
            Desk 2: ${esc(c.desk2By || 'Pending')} ${c.desk2At ? `(${formatDateTime12h(c.desk2At)})` : ''} &nbsp;|&nbsp;
            Principal: ${esc(c.principalApprovedBy || 'Pending')} ${c.principalApprovedAt ? `(${formatDateTime12h(c.principalApprovedAt)})` : ''}
            ${c.principalRemarks ? `<div style="color:#dc2626; margin-top:4px;"><strong>Principal Remarks:</strong> ${esc(c.principalRemarks)}</div>` : ''}
            ${c.eligibilityRemarks ? `<div style="margin-top:4px;"><strong>Eligibility Remarks:</strong> ${esc(c.eligibilityRemarks)}</div>` : ''}
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
        ${Number(c.feePaid || 0) > 0 ? `<button type="button" class="btn btn-secondary" id="vw-ind-rcpt"><i data-lucide="receipt"></i> Receipt</button>` : ''}
        <button type="button" class="btn btn-secondary" id="vw-ind-form"><i data-lucide="printer"></i> Print Form</button>
        <button type="button" class="btn btn-secondary" id="vw-ind-parent" style="color:#065f46; border-color:#a7f3d0;"><i data-lucide="file-check-2"></i> Parent Copy</button>
        <button type="button" class="btn btn-primary" id="vw-ind-edit"><i data-lucide="pencil"></i> Edit Candidate</button>
      `,
      maxWidth: '760px'
    });

    document.getElementById('vw-ind-rcpt')?.addEventListener('click', () => this.printFeeReceipt(c));
    document.querySelectorAll('.btn-vw-open-doc').forEach((b) => b.addEventListener('click', async () => {
      try {
        await mediaService.openDocument(docs[b.dataset.docKey]);
      } catch (err) {
        UIComponents.showToast(err.message || 'Unable to open document.', 'warning');
      }
    }));
    document.querySelectorAll('.btn-vw-dl-doc').forEach((b) => b.addEventListener('click', async () => {
      try {
        const key = b.dataset.docKey;
        const reg = c.admissionNo || c.registrationNo || c.id || 'STU';
        await mediaService.downloadDocument(docs[key], `TGCIS_${reg}_${key}`);
      } catch (err) {
        UIComponents.showToast(err.message || 'Unable to download document.', 'warning');
      }
    }));
    document.getElementById('vw-ind-form')?.addEventListener('click', () => this.printAdmissionAndAffidavit(c));
    document.getElementById('vw-ind-parent')?.addEventListener('click', () => this.printParentCopy(c));
    document.getElementById('vw-ind-edit')?.addEventListener('click', () => {
      UIComponents.closeModal();
      setTimeout(() => this.openEditCandidateModal(c, user), 60);
    });
    UIComponents.refreshIcons();
  }

  /* ── EDIT / ADD CANDIDATE ── */
  static openEditCandidateModal(c, user, opts = {}) {
    const isNew = !c;
    const item = c || {};
    const isTransfer = Boolean(opts.isTransfer || item.extraData?.isTransfer || item.intakeBatch === 'Choumini → Main Transfer');
    const extra = { ...(item.extraData || {}), ...(isTransfer ? { isTransfer: true, fromCampus: 'tgcis-choumini', admissionFeeWaived: true, monthlyFeeApplicable: true } : {}) };
    const curStage = item.pipelineStage || (isTransfer ? 'desk2_pending' : (item.enrollmentStatus === 'enrolled' ? 'approved' : 'desk1_pending'));

    UIComponents.openModal({
      title: isNew ? 'Add Selected Candidate (4 Jan 2027 Intake)' : `Edit Candidate — ${item.fullName}`,
      bodyHtml: `
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:11px;">
          <div class="form-group"><label class="form-label">Exam Reg No *</label><input class="form-input font-mono" id="ec-reg" value="${esc(item.registrationNo || '')}" placeholder="e.g. IND26-B0100"></div>
          <div class="form-group"><label class="form-label">Full Name *</label><input class="form-input" id="ec-name" value="${esc(item.fullName || '')}"></div>
          <div class="form-group"><label class="form-label">Assigned Campus</label>
            <select class="form-select" id="ec-campus">
              ${['MAJHIKHANDA', 'CHOUMINI', 'Unassigned'].map((cm) => `<option value="${cm}" ${(item.assignedCampusLocation || 'MAJHIKHANDA') === cm ? 'selected' : ''}>${cm}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Pipeline Stage</label>
            <select class="form-select" id="ec-stage">
              <option value="desk1_pending" ${curStage === 'desk1_pending' ? 'selected' : ''}>Desk 1 · Data Pending</option>
              <option value="desk2_pending" ${curStage === 'desk2_pending' ? 'selected' : ''}>Desk 2 · Photo / Docs / Fee</option>
              <option value="principal_pending" ${curStage === 'principal_pending' ? 'selected' : ''}>Desk 3 · Principal Approval</option>
              <option value="returned" ${curStage === 'returned' ? 'selected' : ''}>Returned to Desk 2</option>
              <option value="approved" ${curStage === 'approved' ? 'selected' : ''}>Approved &amp; Enrolled</option>
            </select>
          </div>
          <div class="form-group"><label class="form-label">Pass Status</label>
            <select class="form-select" id="ec-pass">
              ${['passed', 'waitlisted', 'pending', 'rejected'].map((ps) => `<option value="${ps}" ${(item.finalPassStatus || 'passed').toLowerCase() === ps ? 'selected' : ''}>${ps.toUpperCase()}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Gender</label>
            <select class="form-select" id="ec-gender">
              <option value="MALE" selected>MALE</option>
            </select>
          </div>
          <div class="form-group"><label class="form-label">Date of Birth</label><input type="date" class="form-input" id="ec-dob" value="${esc((extra.dob || item.dob || '').slice(0, 10))}"></div>
          <div class="form-group"><label class="form-label">Blood Group</label><input class="form-input" id="ec-blood" value="${esc(extra.bloodGroup || '')}" placeholder="O+, B+"></div>
          <div class="form-group"><label class="form-label">Level (1–8)</label>
            <select class="form-select" id="ec-level">
              <option value="">Not Set</option>
              ${(TMS_CONFIG.academic.levels || []).map((l) => `<option value="${esc(l)}" ${extra.level === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Class / Grade</label><input class="form-input" id="ec-class" value="${esc(extra.schoolClass || item.classGrade || '')}" placeholder="e.g. 6TH / 8TH"></div>
          <div class="form-group"><label class="form-label">Division</label><input class="form-input" id="ec-div" value="${esc(item.division || '')}"></div>
          <div class="form-group"><label class="form-label">Zone</label><input class="form-input" id="ec-zone" value="${esc(item.zone || '')}"></div>
          <div class="form-group"><label class="form-label">Guardian Name</label><input class="form-input" id="ec-parent" value="${esc(extra.parentName || item.parentName || '')}"></div>
          <div class="form-group"><label class="form-label">Guardian Phone</label><input class="form-input font-mono" id="ec-phone" value="${esc(extra.parentPhone || item.parentPhone || '')}"></div>
          <div class="form-group"><label class="form-label">Emergency Phone</label><input class="form-input font-mono" id="ec-ephone" value="${esc(item.emergencyPhone || '')}"></div>
          <div class="form-group"><label class="form-label">Aadhaar / ID No</label><input class="form-input font-mono" id="ec-aadhaar" value="${esc(extra.aadhaar || '')}"></div>
          <div class="form-group"><label class="form-label">Residential Status</label>
            <input class="form-input" id="ec-res" value="Hosteller" readonly style="opacity:0.85;">
          </div>
          <div class="form-group"><label class="form-label">District</label><input class="form-input" id="ec-district" value="${esc(item.district || '')}"></div>
          <div class="form-group"><label class="form-label">Written Marks</label><input type="number" step="0.5" class="form-input" id="ec-wm" value="${esc(item.writtenMarks ?? '')}"></div>
          <div class="form-group"><label class="form-label">Viva Marks</label><input type="number" step="0.5" class="form-input" id="ec-vm" value="${esc(item.vivaMarks ?? '')}"></div>
          <div class="form-group"><label class="form-label">Total Marks</label><input type="number" step="0.5" class="form-input" id="ec-tm" value="${esc(item.totalMarks ?? '')}"></div>
          <div class="form-group"><label class="form-label">Total Fee (₹)</label><input type="number" class="form-input" id="ec-ftot" value="${Number(item.feeAmount || 0)}"></div>
          <div class="form-group"><label class="form-label">Paid Fee (₹)</label><input type="number" class="form-input" id="ec-fpaid" value="${Number(item.feePaid || 0)}"></div>
          <div class="form-group"><label class="form-label">Payment Mode</label>
            <select class="form-select" id="ec-fmode">
              ${['Cash', 'UPI / QR', 'Bank Transfer', 'Card'].map((m) => `<option ${(item.feeMode || 'Cash') === m ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Receipt No</label><input class="form-input font-mono" id="ec-rcpt" value="${esc(item.receiptNo || '')}"></div>
          <div class="form-group"><label class="form-label">Enrolled Reg ID (CIS...)</label><input class="form-input font-mono" id="ec-admno" value="${esc(item.admissionNo || '')}" placeholder="Auto-assigned on approval"></div>
          <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Previous School / Institution</label><input class="form-input" id="ec-inst" value="${esc(extra.prevSchool || item.institution || '')}"></div>
          <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Full Address</label><input class="form-input" id="ec-addr" value="${esc(extra.address || item.address || '')}"></div>
          <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Remarks / Notes</label><input class="form-input" id="ec-remarks" value="${esc(item.eligibilityRemarks || '')}"></div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-ec-save"><i data-lucide="save"></i> ${isNew ? 'Add Candidate' : 'Save Changes'}</button>
      `,
      maxWidth: '780px'
    });

    document.getElementById('btn-ec-save')?.addEventListener('click', async () => {
      const regNo = document.getElementById('ec-reg')?.value.trim();
      const fullName = document.getElementById('ec-name')?.value.trim();
      if (!regNo || !fullName) {
        UIComponents.showToast('Exam Reg No and Full Name are required.', 'warning');
        return;
      }
      const wmRaw = document.getElementById('ec-wm')?.value;
      const vmRaw = document.getElementById('ec-vm')?.value;
      const tmRaw = document.getElementById('ec-tm')?.value;
      const campusLoc = document.getElementById('ec-campus')?.value || 'Unassigned';
      const stage = document.getElementById('ec-stage')?.value || 'desk1_pending';
      const extraData = {
        ...extra,
        level: document.getElementById('ec-level')?.value || null,
        schoolClass: document.getElementById('ec-class')?.value.trim() || null,
        dob: document.getElementById('ec-dob')?.value || null,
        bloodGroup: document.getElementById('ec-blood')?.value.trim() || null,
        parentName: document.getElementById('ec-parent')?.value.trim() || null,
        parentPhone: document.getElementById('ec-phone')?.value.trim() || null,
        aadhaar: document.getElementById('ec-aadhaar')?.value.trim() || null,
        residentialStatus: document.getElementById('ec-res')?.value || 'Hosteller',
        prevSchool: document.getElementById('ec-inst')?.value.trim() || null,
        address: document.getElementById('ec-addr')?.value.trim() || null
      };
      const payload = {
        registrationNo: regNo,
        fullName,
        assignedCampusLocation: campusLoc === 'Unassigned' ? null : campusLoc,
        pipelineStage: stage,
        enrollmentStatus: stage === 'approved' ? 'enrolled' : (item.enrollmentStatus || 'pending'),
        finalPassStatus: document.getElementById('ec-pass')?.value || 'passed',
        gender: document.getElementById('ec-gender')?.value || 'MALE',
        dob: extraData.dob,
        classGrade: extraData.schoolClass,
        division: document.getElementById('ec-div')?.value.trim() || null,
        zone: document.getElementById('ec-zone')?.value.trim() || null,
        parentName: extraData.parentName,
        parentPhone: extraData.parentPhone,
        emergencyPhone: document.getElementById('ec-ephone')?.value.trim() || null,
        district: document.getElementById('ec-district')?.value.trim() || null,
        institution: extraData.prevSchool,
        address: extraData.address,
        writtenMarks: wmRaw === '' ? null : Number(wmRaw),
        vivaMarks: vmRaw === '' ? null : Number(vmRaw),
        totalMarks: tmRaw === '' ? null : Number(tmRaw),
        feeAmount: Number(document.getElementById('ec-ftot')?.value || 0),
        feePaid: Number(document.getElementById('ec-fpaid')?.value || 0),
        feeMode: document.getElementById('ec-fmode')?.value || 'Cash',
        receiptNo: document.getElementById('ec-rcpt')?.value.trim() || null,
        admissionNo: document.getElementById('ec-admno')?.value.trim() || null,
        eligibilityRemarks: document.getElementById('ec-remarks')?.value.trim() || null,
        extraData
      };

      if (isNew) {
        const created = await dbService.insert('induccion_passed_candidates', {
          id: `${isTransfer ? 'TRF' : 'IND'}-${Date.now().toString(36).toUpperCase()}`,
          intakeBatch: isTransfer ? 'Choumini → Main Transfer' : '4 Jan 2027',
          ...payload
        });
        if (created?._syncError) {
          UIComponents.showToast('Failed to add candidate: ' + created._syncError, 'danger');
          return;
        }
        await auditService.log('ADMISSION_CANDIDATE_ADDED', 'ADMISSIONS', { reg: regNo, name: fullName }, created?.id);
        UIComponents.showToast(`Added ${fullName} to the intake queue.`, 'success');
      } else {
        await dbService.update('induccion_passed_candidates', item.id, payload);
        await auditService.log('ADMISSION_CANDIDATE_UPDATED', 'ADMISSIONS', { reg: regNo, name: fullName, stage }, item.id);
        UIComponents.showToast(`Updated ${fullName}.`, 'success');
      }
      UIComponents.closeModal();
      await this.render(this._container);
    });
    UIComponents.refreshIcons();
  }

  /* ── DELETE CANDIDATE ── */
  static async deleteCandidate(c) {
    const enrolledNote = c.admittedStudentId
      ? ' (Note: Their enrolled profile in Student Directory will NOT be deleted — only this intake record.)'
      : '';
    const ok = await UIComponents.confirm({
      title: `Delete ${c.fullName}?`,
      message: `Remove ${c.registrationNo} (${c.fullName}) from Selected INDUCCION 5.0 Candidates?${enrolledNote}`,
      confirmText: 'Delete Candidate',
      icon: 'trash-2'
    });
    if (!ok) return;
    await dbService.delete('induccion_passed_candidates', c.id);
    await auditService.log('ADMISSION_CANDIDATE_DELETED', 'ADMISSIONS', { reg: c.registrationNo, name: c.fullName }, c.id);
    UIComponents.showToast(`Deleted ${c.fullName} from the intake list.`, 'info');
    await this.render(this._container);
  }

  /* ── DESK 1: Data Collection (ALL Student Fields) ── */
  static openDesk1Modal(c, user) {
    const extra = c.extraData || {};
    const curState = extra.state || c.state || '';
    const curDistrict = extra.district || c.district || '';
    const curBlood = extra.bloodGroup || c.bloodGroup || '';
    const curRelation = extra.guardianRelation || c.guardianRelation || 'Father';
    const curPrimary = extra.parentPhone || c.parentPhone || '';
    const curWaSame = extra.whatsappSame !== false && c.whatsappSame !== false;
    const curWaPhone = extra.whatsappPhone || c.whatsappPhone || (curWaSame ? curPrimary : '');
    const curFather = extra.fatherName || c.fatherName || (curRelation === 'Father' ? (extra.parentName || c.parentName || '') : '');
    const curMother = extra.motherName || c.motherName || '';
    const curGuardian = extra.parentName || c.parentName || extra.guardianName || c.guardianName || (curRelation === 'Father' ? curFather : (curRelation === 'Mother' ? curMother : ''));
    const curOrphan = Boolean(extra.isOrphan || c.isOrphan || String(extra.category || c.category || '').toUpperCase() === 'ORPHAN');

    const secTitle = (icon, label) => `
      <div style="grid-column:1/-1; display:flex; align-items:center; gap:7px; font-size:0.78rem; font-weight:800; letter-spacing:0.05em; text-transform:uppercase; color:var(--ind-brand, #1A659F); padding:6px 0 3px; border-bottom:1px solid var(--border-color); margin-top:4px;">
        <i data-lucide="${icon}" style="width:14px; height:14px;"></i>
        <span>${label}</span>
      </div>`;

    UIComponents.openModal({
      title: `Desk 1 · Data Collection — ${c.fullName}`,
      bodyHtml: `
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px 12px;">
          ${secTitle('user', '1. Student Profile & Academic Placement')}
          <div class="form-group" style="margin:0;">
            <label class="form-label">Level (1–8) *</label>
            <select class="form-select" id="d1-level">
              <option value="">Not Set</option>
              ${(TMS_CONFIG.academic.levels || ['Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8']).map((l) => `<option value="${esc(l)}" ${(extra.level || 'Level 1') === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">School Class / Grade</label>
            <select class="form-select" id="d1-class">
              <option value="">Not Set</option>
              ${(() => {
                const curCls = String(extra.schoolClass || c.classGrade || '').trim();
                const baseList = ['Class 1','Class 2','Class 3','Class 4', ...(TMS_CONFIG.academic.classes || ['Class 5','Class 6','Class 7','Class 8','Class 9','Class 10','Class 11','Class 12','Degree 1','Degree 2','Degree 3'])];
                const uniq = Array.from(new Set(curCls ? [...baseList, curCls] : baseList));
                return uniq.map((cls) => `<option value="${esc(cls)}" ${curCls === cls ? 'selected' : ''}>${esc(cls)}</option>`).join('');
              })()}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Date of Birth</label>
            <input type="date" class="form-input" id="d1-dob" value="${esc((extra.dob || c.dob || '').slice(0, 10))}">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Blood Group</label>
            <select class="form-select" id="d1-blood">
              <option value="">Select Blood Group</option>
              ${(BLOOD_GROUPS || ['A+','A-','B+','B-','AB+','AB-','O+','O-']).map((bg) => `<option value="${esc(bg)}" ${curBlood === bg ? 'selected' : ''}>${esc(bg)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Aadhaar Number (12 digits)</label>
            <input class="form-input font-mono" id="d1-aadhaar" maxlength="14" value="${esc(extra.aadhaar || c.aadhaar || '')}" placeholder="XXXX XXXX XXXX">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Email Address</label>
            <input type="email" class="form-input" id="d1-email" value="${esc(extra.email || c.email || '')}" placeholder="student/parent email">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Student Category</label>
            <select class="form-select" id="d1-category">
              <option value="General" ${!curOrphan ? 'selected' : ''}>General</option>
              <option value="Orphan" ${curOrphan ? 'selected' : ''}>Orphan (Eligible Concession)</option>
            </select>
          </div>

          ${secTitle('users', '2. Parents & Guardian Details')}
          <div class="form-group" style="margin:0;">
            <label class="form-label">Father's Name *</label>
            <input class="form-input" id="d1-father" value="${esc(curFather)}" placeholder="FULL NAME">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Mother's Name</label>
            <input class="form-input" id="d1-mother" value="${esc(curMother)}" placeholder="FULL NAME">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Guardian Relation</label>
            <select class="form-select" id="d1-grel">
              ${['Father', 'Mother', 'Uncle', 'Brother', 'Grandfather', 'Other'].map((r) => `<option value="${r}" ${curRelation === r ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Guardian Name *</label>
            <input class="form-input" id="d1-parent" value="${esc(curGuardian)}" placeholder="Auto-filled if Father/Mother">
          </div>

          ${secTitle('phone', '3. Contact Numbers')}
          <div class="form-group" style="margin:0;">
            <label class="form-label">Primary Phone Number *</label>
            <input class="form-input font-mono" id="d1-phone" value="${esc(curPrimary)}" placeholder="10-digit mobile">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Alternative Phone Number</label>
            <input class="form-input font-mono" id="d1-alt-phone" value="${esc(extra.altPhone || c.altPhone || '')}" placeholder="Optional backup number">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
              <span>WhatsApp Number</span>
              <label style="display:inline-flex; align-items:center; gap:5px; font-weight:600; font-size:0.74rem; cursor:pointer; margin:0;">
                <input type="checkbox" id="d1-wa-same" ${curWaSame ? 'checked' : ''}> Same as Primary
              </label>
            </label>
            <input class="form-input font-mono" id="d1-wa-phone" value="${esc(curWaPhone)}" placeholder="WhatsApp number" ${curWaSame ? 'readonly style="opacity:0.8;"' : ''}>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Emergency Contact</label>
            <input class="form-input font-mono" id="d1-emergency" value="${esc(extra.emergencyContact || c.emergencyContact || curPrimary)}" placeholder="Emergency phone">
          </div>

          ${secTitle('map-pin', '4. Detailed Residential Address')}
          <div class="form-group" style="margin:0; grid-column:1/-1;">
            <label class="form-label">Detailed Address (House / Village / Post Office)</label>
            <input class="form-input" id="d1-addr" value="${esc(extra.address || c.address || '')}" placeholder="House No., Street, Village, PO">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">PIN Code <span id="d1-pin-status" style="font-size:0.72rem; color:var(--text-muted);"></span></label>
            <input class="form-input font-mono" id="d1-pin" maxlength="6" value="${esc(extra.pinCode || c.pinCode || extra.pin || '')}" placeholder="6-digit PIN (auto-fills)">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">State</label>
            <select class="form-select" id="d1-state">${buildStateOptionsHtml(curState)}</select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">District</label>
            <select class="form-select" id="d1-district">${buildDistrictOptionsHtml(curState, curDistrict)}</select>
          </div>

          ${secTitle('book-open', '5. Previous Education')}
          <div class="form-group" style="margin:0;">
            <label class="form-label">Previous School</label>
            <input class="form-input" id="d1-prev-school" value="${esc(extra.previousSchool || extra.prevSchool || c.previousSchool || c.institution || '')}" placeholder="Last attended school">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Previous Madrassa</label>
            <input class="form-input" id="d1-prev-madrassa" value="${esc(extra.previousMadrassa || c.previousMadrassa || '')}" placeholder="Last attended madrassa">
          </div>

          ${secTitle('landmark', '6. Bank Account Details (Scholarships / Refunds)')}
          <div class="form-group" style="margin:0;">
            <label class="form-label">Bank Account Number</label>
            <input class="form-input font-mono" id="d1-bank-ac" value="${esc(extra.bankAccountNo || c.bankAccountNo || '')}" placeholder="Account No.">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">IFSC Code <span id="d1-ifsc-status" style="font-size:0.72rem; color:var(--text-muted);"></span></label>
            <input class="form-input font-mono" id="d1-bank-ifsc" maxlength="11" style="text-transform:uppercase;" value="${esc(extra.bankIfsc || c.bankIfsc || '')}" placeholder="e.g. SBIN0001234">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Bank Name</label>
            <input class="form-input" id="d1-bank-name" value="${esc(extra.bankName || c.bankName || '')}" placeholder="Auto-fetched from IFSC">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Branch Name</label>
            <input class="form-input" id="d1-bank-branch" value="${esc(extra.bankBranch || c.bankBranch || '')}" placeholder="Auto-fetched from IFSC">
          </div>

          ${secTitle('heart-pulse', '7. Medical & Health Notes (Optional)')}
          <div class="form-group" style="margin:0;">
            <label class="form-label">Allergies (if any)</label>
            <input class="form-input" id="d1-allergies" value="${esc(extra.allergies || c.allergies || '')}" placeholder="e.g. None / Dust">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Medical Conditions</label>
            <input class="form-input" id="d1-medical" value="${esc(extra.medicalConditions || c.medicalConditions || '')}" placeholder="e.g. None / Asthma">
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-secondary" id="btn-d1-save-draft"><i data-lucide="save"></i> Save Draft</button>
        <button type="button" class="btn btn-primary" id="btn-d1-send"><i data-lucide="arrow-right"></i> Save &amp; Send to Desk 2</button>
      `,
      maxWidth: '780px'
    });
    UIComponents.refreshIcons();

    // Auto-fetch Guardian Name when relation is Father or Mother
    const syncGuardianFromRel = () => {
      const rel = document.getElementById('d1-grel')?.value;
      const gInp = document.getElementById('d1-parent');
      if (!gInp) return;
      if (rel === 'Father') gInp.value = document.getElementById('d1-father')?.value.trim() || gInp.value;
      else if (rel === 'Mother') gInp.value = document.getElementById('d1-mother')?.value.trim() || gInp.value;
    };
    document.getElementById('d1-grel')?.addEventListener('change', syncGuardianFromRel);
    document.getElementById('d1-father')?.addEventListener('input', () => {
      if (document.getElementById('d1-grel')?.value === 'Father') {
        const gInp = document.getElementById('d1-parent');
        if (gInp) gInp.value = document.getElementById('d1-father').value;
      }
    });
    document.getElementById('d1-mother')?.addEventListener('input', () => {
      if (document.getElementById('d1-grel')?.value === 'Mother') {
        const gInp = document.getElementById('d1-parent');
        if (gInp) gInp.value = document.getElementById('d1-mother').value;
      }
    });

    // WhatsApp Same as Primary
    const waChk = document.getElementById('d1-wa-same');
    const waInp = document.getElementById('d1-wa-phone');
    const pInp = document.getElementById('d1-phone');
    const syncWa = () => {
      if (!waChk || !waInp) return;
      if (waChk.checked) {
        waInp.value = pInp?.value.trim() || '';
        waInp.readOnly = true;
        waInp.style.opacity = '0.8';
      } else {
        waInp.readOnly = false;
        waInp.style.opacity = '1';
      }
    };
    waChk?.addEventListener('change', syncWa);
    pInp?.addEventListener('input', () => { if (waChk?.checked && waInp) waInp.value = pInp.value; });

    // State -> District dynamic dropdown
    const stateSel = document.getElementById('d1-state');
    const distSel = document.getElementById('d1-district');
    stateSel?.addEventListener('change', () => {
      if (distSel) distSel.innerHTML = buildDistrictOptionsHtml(stateSel.value, '');
    });

    // PIN Code auto-fetch State & District
    const pinInp = document.getElementById('d1-pin');
    const pinStatus = document.getElementById('d1-pin-status');
    pinInp?.addEventListener('input', async () => {
      const clean = pinInp.value.replace(/\D/g, '').slice(0, 6);
      pinInp.value = clean;
      if (clean.length !== 6) { if (pinStatus) pinStatus.textContent = ''; return; }
      if (pinStatus) pinStatus.textContent = '(Fetching...)';
      try {
        const info = await fetchPinDetails(clean);
        if (info?.state) {
          if (stateSel) stateSel.value = info.state;
          if (distSel) distSel.innerHTML = buildDistrictOptionsHtml(info.state, info.district || '');
          if (pinStatus) pinStatus.textContent = info.district ? `(${info.district}, ${info.state})` : `(${info.state})`;
        } else {
          if (pinStatus) pinStatus.textContent = '(Not found)';
        }
      } catch (_) {
        if (pinStatus) pinStatus.textContent = '';
      }
    });

    // IFSC auto-fetch Bank Name & Branch
    const ifscInp = document.getElementById('d1-bank-ifsc');
    const ifscStatus = document.getElementById('d1-ifsc-status');
    ifscInp?.addEventListener('input', async () => {
      const clean = ifscInp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
      ifscInp.value = clean;
      if (clean.length !== 11) { if (ifscStatus) ifscStatus.textContent = ''; return; }
      if (ifscStatus) ifscStatus.textContent = '(Fetching...)';
      try {
        const info = await fetchIfscDetails(clean);
        if (info?.bank) {
          const bn = document.getElementById('d1-bank-name');
          const bb = document.getElementById('d1-bank-branch');
          if (bn) bn.value = info.bank;
          if (bb && info.branch) bb.value = info.branch;
          if (ifscStatus) ifscStatus.textContent = `(${info.bank})`;
        } else {
          if (ifscStatus) ifscStatus.textContent = '(Not found)';
        }
      } catch (_) {
        if (ifscStatus) ifscStatus.textContent = '';
      }
    });

    const collectAndSave = async (forwardToDesk2) => {
      const fatherName = document.getElementById('d1-father')?.value.trim() || null;
      const motherName = document.getElementById('d1-mother')?.value.trim() || null;
      const guardianRelation = document.getElementById('d1-grel')?.value || 'Father';
      const parentName = document.getElementById('d1-parent')?.value.trim() || (guardianRelation === 'Father' ? fatherName : (guardianRelation === 'Mother' ? motherName : null)) || c.parentName || null;
      const parentPhone = document.getElementById('d1-phone')?.value.trim() || c.parentPhone || null;
      const whatsappSame = Boolean(document.getElementById('d1-wa-same')?.checked);
      const whatsappPhone = whatsappSame ? parentPhone : (document.getElementById('d1-wa-phone')?.value.trim() || null);
      const category = document.getElementById('d1-category')?.value || 'General';
      const isOrphan = category === 'Orphan';
      const prevSchool = document.getElementById('d1-prev-school')?.value.trim() || null;

      const extraData = {
        ...extra,
        level: document.getElementById('d1-level')?.value || null,
        schoolClass: document.getElementById('d1-class')?.value.trim() || c.classGrade || null,
        dob: document.getElementById('d1-dob')?.value || c.dob || null,
        bloodGroup: document.getElementById('d1-blood')?.value || null,
        aadhaar: document.getElementById('d1-aadhaar')?.value.trim() || null,
        email: document.getElementById('d1-email')?.value.trim() || null,
        category,
        isOrphan,
        residentialStatus: 'Hosteller',
        fatherName,
        motherName,
        guardianRelation,
        parentName,
        guardianName: parentName,
        parentPhone,
        altPhone: document.getElementById('d1-alt-phone')?.value.trim() || null,
        whatsappSame,
        whatsappPhone,
        emergencyContact: document.getElementById('d1-emergency')?.value.trim() || parentPhone || null,
        address: document.getElementById('d1-addr')?.value.trim() || c.address || null,
        pinCode: document.getElementById('d1-pin')?.value.trim() || null,
        state: document.getElementById('d1-state')?.value || null,
        district: document.getElementById('d1-district')?.value || null,
        prevSchool,
        previousSchool: prevSchool,
        previousMadrassa: document.getElementById('d1-prev-madrassa')?.value.trim() || null,
        bankAccountNo: document.getElementById('d1-bank-ac')?.value.trim() || null,
        bankIfsc: document.getElementById('d1-bank-ifsc')?.value.trim().toUpperCase() || null,
        bankName: document.getElementById('d1-bank-name')?.value.trim() || null,
        bankBranch: document.getElementById('d1-bank-branch')?.value.trim() || null,
        allergies: document.getElementById('d1-allergies')?.value.trim() || null,
        medicalConditions: document.getElementById('d1-medical')?.value.trim() || null
      };

      const patch = {
        extraData,
        parentName: parentName || c.parentName || null,
        parentPhone: parentPhone || c.parentPhone || null,
        address: extraData.address || c.address || null,
        dob: extraData.dob || c.dob || null,
        isOrphan,
        desk1By: user.name || user.email || 'Desk 1',
        desk1At: new Date().toISOString()
      };
      let assignedRegNo = c.admissionNo || null;
      if (forwardToDesk2) {
        patch.pipelineStage = 'desk2_pending';
        // Assign permanent CIS27#### format when proceeding to Desk 2 (keep existing CIS26/CIS27 if already assigned)
        if (!assignedRegNo || !/^CIS\d{6,}$/i.test(String(assignedRegNo).trim())) {
          const [allStudents, allCands] = await Promise.all([
            dbService.select('students').catch(() => []),
            dbService.select('induccion_passed_candidates').catch(() => [])
          ]);
          assignedRegNo = generateNextStudentRegNo([...(allStudents || []), ...(allCands || [])], 2027);
          patch.admissionNo = assignedRegNo;
        }
      }

      await dbService.update('induccion_passed_candidates', c.id, patch);
      await auditService.log(forwardToDesk2 ? 'ADMISSION_DESK1_DONE' : 'ADMISSION_DESK1_DRAFT', 'ADMISSIONS', { reg: c.registrationNo, admissionNo: assignedRegNo, name: c.fullName }, c.id);
      UIComponents.closeModal();
      UIComponents.showToast(
        forwardToDesk2
          ? `${c.fullName} forwarded to Desk 2 — Reg No: ${assignedRegNo || 'Assigned'}!`
          : `Draft saved for ${c.fullName}.`,
        'success'
      );
      await this.render(this._container);
    };

    document.getElementById('btn-d1-save-draft')?.addEventListener('click', () => collectAndSave(false));
    document.getElementById('btn-d1-send')?.addEventListener('click', () => collectAndSave(true));
  }

  /* ── DESK 2: Photo (Camera OR Printer Scan), Documents, Fee Payment & Print ── */
  static openDesk2Modal(c, user) {
    let photoUrl = c.photoDataUrl || '';
    let docs = { ...(c.documents || {}) };
    let stream = null;
    const defaultReceipt = c.receiptNo || `TGCIS-JAN27-${String(c.registrationNo || '').slice(-4) || Math.floor(1000 + Math.random() * 9000)}`;

    const stopCam = () => {
      if (stream) { stream.getTracks().forEach((tr) => tr.stop()); stream = null; }
      const v = document.getElementById('d2-video');
      if (v) v.style.display = 'none';
      const snap = document.getElementById('d2-cam-snap');
      if (snap) snap.style.display = 'none';
    };

    UIComponents.openModal({
      title: `Desk 2 · Photo, Docs & Payment — ${c.fullName}`,
      bodyHtml: `
        <div style="display:flex; flex-direction:column; gap:14px;">
          <!-- Photo Capture (Camera OR Printer Scan) -->
          <div style="padding:12px; border:1px solid var(--border-color); border-radius:14px; background:var(--bg-subtle, #f8fafc); display:flex; gap:14px; flex-wrap:wrap; align-items:center;">
            <div style="width:96px; height:128px; border-radius:10px; overflow:hidden; background:#e2e8f0; border:2px solid #93c5fd; flex-shrink:0; display:flex; align-items:center; justify-content:center;">
              <img id="d2-photo-prev" src="${esc(photoUrl)}" style="width:100%;height:100%;object-fit:cover;display:${photoUrl ? 'block' : 'none'};">
              <span id="d2-photo-empty" style="font-size:11px; color:#64748b; text-align:center; display:${photoUrl ? 'none' : 'block'};">3:4<br>Photo</span>
            </div>
            <div style="flex:1; min-width:200px;">
              <div style="font-weight:800; font-size:0.88rem; margin-bottom:6px;">Student Photograph (Camera / Printer Scan)</div>
              <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                <button type="button" class="btn btn-primary btn-sm" id="d2-cam-start"><i data-lucide="camera"></i> Use Camera</button>
                <button type="button" class="btn btn-secondary btn-sm" id="d2-cam-snap" style="display:none;"><i data-lucide="aperture"></i> Snap Photo</button>
                <label class="btn btn-secondary btn-sm" style="cursor:pointer; margin:0;">
                  <i data-lucide="scan-line"></i> Scan / Select File
                  <input type="file" id="d2-scan-file" accept="image/*" style="display:none;">
                </label>
                <button type="button" class="btn btn-secondary btn-sm" id="d2-photo-crop" style="display:${photoUrl ? 'inline-flex' : 'none'};"><i data-lucide="crop"></i> Crop</button>
                <button type="button" class="btn btn-secondary btn-sm" id="d2-photo-del" style="display:${photoUrl ? 'inline-flex' : 'none'}; color:#dc2626;"><i data-lucide="trash-2"></i> Delete</button>
              </div>
              <video id="d2-video" autoplay playsinline style="display:none; width:100%; max-width:240px; border-radius:10px; border:1px solid var(--border-color);"></video>
              <div style="font-size:0.74rem; color:var(--text-muted);">Drag, zoom &amp; rotate inside the 3:4 passport cropper before saving to Private Drive.</div>
            </div>
          </div>

          <!-- Documents (Aadhaar, Birth Cert, TC, Other) -->
          <div style="padding:12px; border:1px solid var(--border-color); border-radius:14px;">
            <div style="font-weight:800; font-size:0.88rem; margin-bottom:8px;">Scan / Attach Documents</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(230px, 1fr)); gap:8px;">
              ${DOC_SLOTS.map((s) => {
                const hasD = Boolean(docs[s.key]?.url || docs[s.key]?.dataUrl);
                return `
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border:1px solid var(--border-color); border-radius:10px;">
                    <div style="min-width:0; flex:1;">
                      <div style="font-size:0.8rem; font-weight:700;">${esc(s.label)}</div>
                      <div id="d2-doc-st-${s.key}" style="font-size:0.72rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:${hasD ? '#059669' : 'var(--text-muted)'};">${hasD ? '✓ Attached (' + esc(docs[s.key].name || 'file') + ')' : 'Pending'}</div>
                    </div>
                    <div style="display:flex; gap:4px; align-items:center; flex-shrink:0;">
                      <label class="btn btn-secondary btn-sm" style="cursor:pointer; margin:0; padding:4px 9px; font-size:0.74rem;">
                        ${hasD ? 'Replace' : 'Scan/Add'}
                        <input type="file" class="d2-doc-inp" data-key="${s.key}" accept="image/*,application/pdf" style="display:none;">
                      </label>
                      <button type="button" class="btn btn-secondary btn-sm d2-doc-del" data-key="${s.key}" title="Delete ${esc(s.label)}" style="display:${hasD ? 'inline-flex' : 'none'}; padding:4px 7px; color:#dc2626;">
                        <i data-lucide="trash-2" style="width:13px; height:13px;"></i>
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Fee Payment -->
          ${c.extraData?.isTransfer ? '<div style="padding:8px 12px; border-radius:10px; background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; font-size:0.8rem; font-weight:700;">Choumini → Main Campus Transfer: Admission Fee WAIVED (₹0) • Collect Monthly Fee below (if applicable)</div>' : ''}
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr 1fr; gap:10px;">
            <div class="form-group"><label class="form-label">${c.extraData?.isTransfer ? 'Monthly Fee (₹)' : 'Total Fee (₹)'}</label><input type="number" class="form-input" id="d2-fee-tot" value="${Number(c.feeAmount || 0)}"></div>
            <div class="form-group"><label class="form-label">Paid Now (₹)</label><input type="number" class="form-input" id="d2-fee-paid" value="${Number(c.feePaid || 0)}"></div>
            <div class="form-group"><label class="form-label">Mode</label><select class="form-select" id="d2-fee-mode">${['Cash','UPI / QR','Bank Transfer','Card'].map((m) => `<option ${(c.feeMode || 'Cash') === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
            <div class="form-group"><label class="form-label">Receipt No</label><input class="form-input font-mono" id="d2-rcpt" value="${esc(defaultReceipt)}"></div>
          </div>

          <!-- Desk 2 Print Station -->
          <div style="padding:12px; border:1px solid #bfdbfe; background:#f4f8fc; border-radius:14px;">
            <div style="font-weight:800; font-size:0.86rem; color:#0b2239; margin-bottom:8px; display:flex; align-items:center; gap:6px;">
              <i data-lucide="printer" style="width:16px; height:16px; color:#1A659F;"></i> Desk 2 Print Station — All Admission Papers
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:8px;">
              <button type="button" class="btn btn-secondary" id="d2-print-form" style="justify-content:flex-start; text-align:left; gap:8px; padding:10px 12px; background:#ffffff; border-color:#bfdbfe; color:#0b2239;">
                <i data-lucide="file-signature" style="width:17px; height:17px; color:#1A659F; flex-shrink:0;"></i>
                <span style="line-height:1.25;"><strong style="display:block; font-size:0.82rem;">Full Form &amp; Affidavit</strong><span style="font-size:0.7rem; color:#64748b;">5 A4 Pages (Office + Parent Copy)</span></span>
              </button>
              <button type="button" class="btn btn-secondary" id="d2-print-parent" style="justify-content:flex-start; text-align:left; gap:8px; padding:10px 12px; background:#ffffff; border-color:#a7f3d0; color:#065f46;">
                <i data-lucide="file-check-2" style="width:17px; height:17px; color:#059669; flex-shrink:0;"></i>
                <span style="line-height:1.25;"><strong style="display:block; font-size:0.82rem;">Parent Copy</strong><span style="font-size:0.7rem; color:#64748b;">1 A4 Page (Hand over to Parent)</span></span>
              </button>
              <button type="button" class="btn btn-secondary" id="d2-print-rcpt" style="justify-content:flex-start; text-align:left; gap:8px; padding:10px 12px; background:#ffffff; border-color:#cbd5e1; color:#0b2239;">
                <i data-lucide="receipt" style="width:17px; height:17px; color:#134e7a; flex-shrink:0;"></i>
                <span style="line-height:1.25;"><strong style="display:block; font-size:0.82rem;">Fee Receipt</strong><span style="font-size:0.7rem; color:#64748b;">Admission / Monthly Payment</span></span>
              </button>
            </div>
            <div style="font-size:0.7rem; color:#64748b; margin-top:6px;">Clicking any print button automatically saves your latest photo, documents &amp; fee entries first.</div>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="d2-back-desk1" style="color:#dc2626; margin-right:auto;"><i data-lucide="arrow-left"></i> Back to Desk 1</button>
        <button type="button" class="btn btn-secondary" id="d2-save-draft">Save Only</button>
        <button type="button" class="btn btn-primary" id="d2-send-principal"><i data-lucide="send"></i> Send to Principal Desk</button>
      `,
      maxWidth: '760px'
    });

    // Camera capture
    document.getElementById('d2-cam-start')?.addEventListener('click', async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
        const v = document.getElementById('d2-video');
        v.srcObject = stream;
        v.style.display = 'block';
        document.getElementById('d2-cam-snap').style.display = 'inline-flex';
      } catch (err) {
        UIComponents.showToast('Camera unavailable: ' + err.message, 'warning');
      }
    });
    const syncPhotoBtns = () => {
      const prev = document.getElementById('d2-photo-prev');
      const emp = document.getElementById('d2-photo-empty');
      const cropBtn = document.getElementById('d2-photo-crop');
      const delBtn = document.getElementById('d2-photo-del');
      if (prev) { prev.src = photoUrl || ''; prev.style.display = photoUrl ? 'block' : 'none'; }
      if (emp) emp.style.display = photoUrl ? 'none' : 'block';
      if (cropBtn) cropBtn.style.display = photoUrl ? 'inline-flex' : 'none';
      if (delBtn) delBtn.style.display = photoUrl ? 'inline-flex' : 'none';
    };

    const uploadPhotoCropped = async (rawDataUrl, openCropper = true) => {
      let cropped = null;
      if (openCropper) {
        cropped = await openPassportCropper(rawDataUrl);
        if (!cropped) return; // cancelled
      } else {
        cropped = await autoCropToPassport(rawDataUrl);
      }
      const folder = c.admissionNo || c.registrationNo || c.id;
      try {
        const uploaded = await mediaService.uploadPhoto({ dataUrl: cropped, folder, fileName: 'photo.jpg' });
        photoUrl = uploaded.url;
        syncPhotoBtns();
        UIComponents.showToast(uploaded.provider === 'drive-proxy' ? 'Photo uploaded to private Drive proxy!' : 'Photo cropped & compressed!', 'success');
      } catch (err) {
        UIComponents.showToast('Photo upload failed: ' + err.message, 'danger');
      }
    };

    document.getElementById('d2-cam-snap')?.addEventListener('click', async () => {
      const v = document.getElementById('d2-video');
      if (!v) return;
      const cv = document.createElement('canvas');
      cv.width = v.videoWidth || 480;
      cv.height = v.videoHeight || 640;
      cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
      stopCam();
      await uploadPhotoCropped(cv.toDataURL('image/jpeg', 0.9), true);
    });

    // Printer scan / file select with interactive 3:4 passport cropper
    document.getElementById('d2-scan-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const raw = await readFileAsDataUrl(file);
      await uploadPhotoCropped(raw, true);
    });

    // Re-crop existing photo
    document.getElementById('d2-photo-crop')?.addEventListener('click', async () => {
      if (!photoUrl) return;
      await uploadPhotoCropped(photoUrl, true);
    });

    // Delete uploaded photo
    document.getElementById('d2-photo-del')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: 'Delete Student Photograph?',
        message: `Remove the current photograph from ${c.fullName}?`,
        confirmText: 'Delete Photo',
        icon: 'trash-2'
      });
      if (!ok) return;
      photoUrl = '';
      syncPhotoBtns();
      await dbService.update('induccion_passed_candidates', c.id, { photoDataUrl: null });
      c.photoDataUrl = null;
      UIComponents.showToast('Photograph deleted.', 'info');
    });

    // Document uploads + Delete buttons
    document.querySelectorAll('.d2-doc-inp').forEach((inp) => {
      inp.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        const key = inp.dataset.key;
        const stEl = document.getElementById(`d2-doc-st-${key}`);
        if (stEl) { stEl.style.color = '#1A659F'; stEl.textContent = 'Uploading…'; }
        try {
          const dataUrl = await readFileAsDataUrl(file);
          const folder = c.admissionNo || c.registrationNo || c.id;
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
            stEl.textContent = up.provider === 'drive-proxy' ? `✓ Saved to Private Drive (${file.name})` : `✓ Attached (${file.name})`;
          }
          const delBtn = document.querySelector(`.d2-doc-del[data-key="${key}"]`);
          if (delBtn) delBtn.style.display = 'inline-flex';
        } catch (err) {
          if (stEl) { stEl.style.color = '#dc2626'; stEl.textContent = 'Upload failed'; }
          UIComponents.showToast('Document upload failed: ' + err.message, 'danger');
        }
      });
    });

    document.querySelectorAll('.d2-doc-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.key;
        const slot = DOC_SLOTS.find((x) => x.key === key);
        const ok = await UIComponents.confirm({
          title: `Delete ${slot?.label || 'Document'}?`,
          message: `Remove the uploaded ${slot?.label || 'document'} from ${c.fullName}?`,
          confirmText: 'Delete Document',
          icon: 'trash-2'
        });
        if (!ok) return;
        delete docs[key];
        const stEl = document.getElementById(`d2-doc-st-${key}`);
        if (stEl) { stEl.style.color = 'var(--text-muted)'; stEl.textContent = 'Pending'; }
        btn.style.display = 'none';
        await dbService.update('induccion_passed_candidates', c.id, { documents: docs });
        c.documents = { ...docs };
        UIComponents.showToast(`${slot?.label || 'Document'} removed.`, 'info');
      });
    });

    // Send back to previous desk (Desk 1)
    document.getElementById('d2-back-desk1')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: `Send ${c.fullName} Back to Desk 1?`,
        message: 'Return this candidate to Desk 1 (Data Collection) to correct or complete student details. Uploaded photos, docs & fee entries will be preserved.',
        confirmText: 'Send Back to Desk 1',
        icon: 'arrow-left'
      });
      if (!ok) return;
      await saveDesk2('desk1_pending');
      await auditService.log('ADMISSION_RETURNED_TO_DESK1', 'ADMISSIONS', { reg: c.registrationNo, name: c.fullName }, c.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Sent ${c.fullName} back to Desk 1.`, 'info');
      await this.render(this._container);
    });

    const saveDesk2 = async (nextStage) => {
      stopCam();
      const feeAmount = Number(document.getElementById('d2-fee-tot')?.value || 0);
      const feePaid = Number(document.getElementById('d2-fee-paid')?.value || 0);
      const feeMode = document.getElementById('d2-fee-mode')?.value || 'Cash';
      const receiptNo = document.getElementById('d2-rcpt')?.value.trim() || defaultReceipt;
      const patch = {
        photoDataUrl: photoUrl || null,
        documents: docs,
        feeAmount,
        feePaid,
        feeMode,
        receiptNo,
        feePaidAt: feePaid > 0 ? new Date().toISOString() : c.feePaidAt,
        desk2By: user.name || user.email || 'Desk 2',
        desk2At: new Date().toISOString(),
        ...(nextStage ? { pipelineStage: nextStage } : {})
      };
      await dbService.update('induccion_passed_candidates', c.id, patch);
      Object.assign(c, patch);
      return c;
    };

    document.getElementById('d2-save-draft')?.addEventListener('click', async () => {
      await saveDesk2(null);
      UIComponents.showToast('Desk 2 progress saved.', 'success');
      await this.render(this._container);
    });
    document.getElementById('d2-print-rcpt')?.addEventListener('click', async () => {
      const updated = await saveDesk2(null);
      this.printFeeReceipt(updated);
    });
    document.getElementById('d2-print-form')?.addEventListener('click', async () => {
      const updated = await saveDesk2(null);
      this.printAdmissionAndAffidavit(updated);
    });
    document.getElementById('d2-print-parent')?.addEventListener('click', async () => {
      const updated = await saveDesk2(null);
      this.printParentCopy(updated);
    });
    document.getElementById('d2-send-principal')?.addEventListener('click', async () => {
      await saveDesk2('principal_pending');
      await auditService.log('ADMISSION_DESK2_DONE', 'ADMISSIONS', { reg: c.registrationNo, name: c.fullName }, c.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Sent ${c.fullName} to Desk 3 (Principal Approval).`, 'success');
      await this.render(this._container);
    });

    UIComponents.refreshIcons();
  }

  /* ── DESK 3: Principal Approval ── */
  static async approveAtDesk3(c, user) {
    const cm = this._campusMeta(c);
    const ok = await UIComponents.confirm({
      title: `${cm.isTransfer ? 'Approve Transfer' : 'Approve & Enroll'} ${c.fullName}?`,
      message: cm.isTransfer
        ? `Confirm signed Affidavit & Documents for internal transfer from TGCIS Choumini → TGCIS Majhikhanda (Main Campus). Admission Fee is WAIVED (₹0).`
        : `Confirm signed Admission Form & Affidavit at Principal Desk. This student will be enrolled into <strong>${cm.label}</strong>.`,
      confirmText: cm.isTransfer ? 'Approve Transfer' : 'Approve & Enroll',
      icon: 'check-circle-2'
    });
    if (!ok) return;

    const extra = c.extraData || {};
    let admittedStudentId = c.admittedStudentId || null;
    let assignedAdmissionNo = c.admissionNo || null;
    if (cm.isTransfer && admittedStudentId) {
      // Internal transfer: move existing student from Choumini -> Main Campus, preserving Register ID & all Desk 1 fields
      try {
        await dbService.update('students', admittedStudentId, {
          schoolId: 'tgcis',
          school_id: 'tgcis',
          level: extra.level || undefined,
          grade: extra.schoolClass || c.classGrade || undefined,
          dob: extra.dob || c.dob || undefined,
          bloodGroup: extra.bloodGroup || undefined,
          aadhaar: extra.aadhaar || undefined,
          email: extra.email || undefined,
          category: extra.category || undefined,
          isOrphan: typeof extra.isOrphan === 'boolean' ? extra.isOrphan : undefined,
          fatherName: extra.fatherName || undefined,
          motherName: extra.motherName || undefined,
          guardianRelation: extra.guardianRelation || undefined,
          guardianName: extra.parentName || extra.guardianName || c.parentName || undefined,
          guardianPhone: extra.parentPhone || c.parentPhone || undefined,
          altPhone: extra.altPhone || undefined,
          whatsappSame: typeof extra.whatsappSame === 'boolean' ? extra.whatsappSame : undefined,
          whatsappPhone: extra.whatsappPhone || undefined,
          emergencyContact: extra.emergencyContact || extra.parentPhone || c.parentPhone || undefined,
          address: extra.address || c.address || undefined,
          pinCode: extra.pinCode || undefined,
          state: extra.state || undefined,
          district: extra.district || undefined,
          previousSchool: extra.previousSchool || extra.prevSchool || undefined,
          previousMadrassa: extra.previousMadrassa || undefined,
          bankAccountNo: extra.bankAccountNo || undefined,
          bankIfsc: extra.bankIfsc || undefined,
          bankName: extra.bankName || undefined,
          bankBranch: extra.bankBranch || undefined,
          allergies: extra.allergies || undefined,
          medicalConditions: extra.medicalConditions || undefined,
          documents: (c.documents && Object.keys(c.documents).length) ? c.documents : undefined,
          photo: c.photoDataUrl || undefined
        });
      } catch (e) {}
    } else if (!admittedStudentId) {
      try {
        const existingStudents = await dbService.select('students').catch(() => []);
        const existingCands = await dbService.select('induccion_passed_candidates').catch(() => []);
        assignedAdmissionNo = (c.admissionNo && /^CIS\d{6,}$/i.test(String(c.admissionNo).trim()))
          ? String(c.admissionNo).trim().toUpperCase()
          : generateNextStudentRegNo([...(existingStudents || []), ...(existingCands || [])], 2027);
        const newStu = await dbService.insert('students', {
          admissionNo: assignedAdmissionNo,
          fullName: c.fullName,
          gender: 'Male',
          dob: extra.dob || c.dob || null,
          level: extra.level || 'Level 1',
          grade: extra.schoolClass || c.classGrade || null,
          section: 'A',
          bloodGroup: extra.bloodGroup || null,
          aadhaar: extra.aadhaar || null,
          email: extra.email || null,
          category: extra.category || 'General',
          isOrphan: Boolean(extra.isOrphan),
          fatherName: extra.fatherName || null,
          motherName: extra.motherName || null,
          guardianRelation: extra.guardianRelation || null,
          guardianName: extra.parentName || extra.guardianName || c.parentName || null,
          guardianPhone: extra.parentPhone || c.parentPhone || null,
          altPhone: extra.altPhone || null,
          whatsappSame: extra.whatsappSame !== false,
          whatsappPhone: extra.whatsappPhone || (extra.whatsappSame !== false ? (extra.parentPhone || c.parentPhone || null) : null),
          emergencyContact: extra.emergencyContact || extra.parentPhone || c.parentPhone || null,
          address: extra.address || c.address || null,
          pinCode: extra.pinCode || null,
          state: extra.state || null,
          district: extra.district || null,
          previousSchool: extra.previousSchool || extra.prevSchool || null,
          previousMadrassa: extra.previousMadrassa || null,
          bankAccountNo: extra.bankAccountNo || null,
          bankIfsc: extra.bankIfsc || null,
          bankName: extra.bankName || null,
          bankBranch: extra.bankBranch || null,
          allergies: extra.allergies || null,
          medicalConditions: extra.medicalConditions || null,
          residentialStatus: extra.residentialStatus || 'Hosteller',
          status: 'Active',
          schoolId: cm.id,
          documents: (c.documents && Object.keys(c.documents).length) ? c.documents : {},
          photo: c.photoDataUrl || null
        });
        admittedStudentId = newStu?.id || null;
      } catch (e) {}
    }

    if (Number(c.feeAmount || 0) > 0 && c.receiptNo) {
      try {
        await dbService.insert('invoices', {
          invoiceNo: c.receiptNo,
          studentId: admittedStudentId,
          studentName: c.fullName,
          grade: extra.schoolClass || extra.level || '',
          term: cm.isTransfer ? 'Monthly Fee (Choumini → Main Transfer; Adm Fee Waived)' : `Admission Fee (${cm.short} • 4 Jan 2027 Intake)`,
          amount: Number(c.feeAmount || 0),
          paid: Number(c.feePaid || 0),
          balance: Math.max(0, Number(c.feeAmount || 0) - Number(c.feePaid || 0)),
          status: Number(c.feePaid || 0) >= Number(c.feeAmount || 0) ? 'Paid' : 'Partial',
          paymentMode: c.feeMode || 'Cash',
          schoolId: cm.id
        });
      } catch (e) {}
    }

    await dbService.update('induccion_passed_candidates', c.id, {
      pipelineStage: 'approved',
      enrollmentStatus: 'enrolled',
      admittedStudentId,
      admissionNo: assignedAdmissionNo || null,
      principalApprovedBy: user.name || user.email || 'Principal',
      principalApprovedAt: new Date().toISOString(),
      principalRemarks: null
    });
    await auditService.log('ADMISSION_PRINCIPAL_APPROVED', 'ADMISSIONS', { reg: c.registrationNo, admissionNo: assignedAdmissionNo, campus: cm.id, isTransfer: cm.isTransfer, name: c.fullName }, c.id);
    UIComponents.showToast(`${cm.isTransfer ? 'Transfer approved to Main Campus' : `Enrolled in ${cm.short}`}: ${c.fullName}${assignedAdmissionNo ? ` (${assignedAdmissionNo})` : ''}!`, 'success');
    await this.render(this._container);
  }

  static returnToDesk2(c) {
    UIComponents.openModal({
      title: `Return to Desk 2 — ${c.fullName}`,
      bodyHtml: `<div class="form-group"><label class="form-label">Reason / Missing Item *</label><input class="form-input" id="ret-reason" placeholder="e.g. Missing Birth Certificate / Photo blurry"></div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button><button type="button" class="btn btn-primary" id="btn-ret-confirm" style="background:#dc2626; border-color:#dc2626;">Return to Desk 2</button>`,
      maxWidth: '460px'
    });
    document.getElementById('btn-ret-confirm')?.addEventListener('click', async () => {
      const rem = document.getElementById('ret-reason')?.value.trim() || 'Needs revision';
      await dbService.update('induccion_passed_candidates', c.id, { pipelineStage: 'returned', principalRemarks: rem });
      UIComponents.closeModal();
      UIComponents.showToast(`Returned ${c.fullName} to Desk 2.`, 'info');
      await this.render(this._container);
    });
  }

  /* ── ADMIN: Assign Desk Duties ── */
  static openAssignDutyModal(adminUser) {
    UIComponents.openModal({
      title: 'Assign Admission Desk Duty',
      bodyHtml: `
        <div class="form-group" style="margin-bottom:14px;">
          <label class="form-label">Select User *</label>
          <select class="form-select" id="duty-user">
            ${this._profiles.map((p) => `<option value="${esc(p.id)}">${esc(p.fullName || p.name || p.email)} (${esc(p.role)})</option>`).join('')}
          </select>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-weight:600; cursor:pointer;"><input type="checkbox" class="duty-chk" value="desk1" checked style="width:16px;height:16px;"> Desk 1 · Data Collection</label>
          <label style="display:flex; align-items:center; gap:8px; font-weight:600; cursor:pointer;"><input type="checkbox" class="duty-chk" value="desk2" style="width:16px;height:16px;"> Desk 2 · Photo, Docs, Payment &amp; Print</label>
          <label style="display:flex; align-items:center; gap:8px; font-weight:600; cursor:pointer;"><input type="checkbox" class="duty-chk" value="desk3" style="width:16px;height:16px;"> Desk 3 · Principal Approval</label>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button><button type="button" class="btn btn-primary" id="btn-duty-save">Save Assignment</button>`,
      maxWidth: '480px'
    });
    document.getElementById('btn-duty-save')?.addEventListener('click', async () => {
      const uid = document.getElementById('duty-user')?.value;
      const u = this._profiles.find((p) => p.id === uid);
      const desks = Array.from(document.querySelectorAll('.duty-chk:checked')).map((el) => el.value);
      if (!u || !desks.length) { UIComponents.showToast('Pick a user and at least one desk.', 'warning'); return; }
      const existing = this._duties.find((d) => d.userId === u.id);
      const payload = { userId: u.id, userName: u.fullName || u.name || u.email, userEmail: u.email, desks, assignedBy: adminUser.name || 'Admin' };
      if (existing) await dbService.update('admission_desk_duties', existing.id, payload);
      else await dbService.insert('admission_desk_duties', payload);
      UIComponents.closeModal();
      UIComponents.showToast(`Assigned ${desks.join(', ')} to ${payload.userName}.`, 'success');
      await this.render(this._container);
    });
  }

  static openAffidavitEditor() {
    UIComponents.openModal({
      title: 'Edit Admission Affidavit & Terms',
      bodyHtml: `<p style="font-size:0.84rem; color:var(--text-muted); margin-top:0;">Paste your exact rules &amp; undertaking clauses below.</p><textarea class="form-textarea" id="aff-terms-ta" rows="11" style="line-height:1.55;">${esc(getAffidavitText())}</textarea>`,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button><button type="button" class="btn btn-primary" id="btn-save-aff-terms">Save Terms</button>`,
      maxWidth: '660px'
    });
    document.getElementById('btn-save-aff-terms')?.addEventListener('click', () => {
      const txt = document.getElementById('aff-terms-ta')?.value.trim();
      if (txt) localStorage.setItem(AFFIDAVIT_STORAGE_KEY, txt);
      UIComponents.closeModal();
      UIComponents.showToast('Affidavit terms updated!', 'success');
    });
  }

  static printFeeReceipt(c) {
    const extra = c.extraData || {};
    const cm = this._campusMeta(c);
    const bal = Math.max(0, Number(c.feeAmount || 0) - Number(c.feePaid || 0));
    const html = `
      <div style="position:relative; overflow:hidden; border:2px solid #1A659F; border-radius:14px; padding:22px; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; background:#ffffff;">
        ${renderPdfWatermarkImg(0.045, 250)}
        ${renderPdfBrandHeader({
          compact: true,
          badge: cm.isTransfer ? 'Transfer Receipt' : 'Admission Receipt',
          refNo: c.receiptNo || c.registrationNo || '',
          date: fmtDate(c.feePaidAt || new Date()),
          docTitle: cm.isTransfer ? 'Monthly Fee Receipt — Choumini → Main Transfer' : 'Official Admission Fee Receipt',
          docSubtitle: cm.isTransfer ? 'Admission Fee Waived (Internal Transfer)' : '4th January 2027 Intake • Reporting at TGCIS Majhikhanda'
        })}
        <table style="position:relative; z-index:1; width:100%; border-collapse:collapse; font-size:12px; margin-bottom:14px;" border="1" cellpadding="7">
          <tr><td><strong>Student Name</strong></td><td>${esc(c.fullName)}</td><td><strong>Reg No</strong></td><td>${esc(c.admissionNo || c.registrationNo)}</td></tr>
          <tr><td><strong>Guardian</strong></td><td>${esc(extra.parentName || c.parentName || '—')}</td><td><strong>Phone</strong></td><td>${esc(extra.parentPhone || c.parentPhone || '—')}</td></tr>
          <tr><td><strong>Selected Campus</strong></td><td>${esc(cm.label)}</td><td><strong>Level / Class</strong></td><td>${esc(extra.level || '—')} / ${esc(extra.schoolClass || c.classGrade || '—')}</td></tr>
          <tr><td><strong>Payment Mode</strong></td><td>${esc(c.feeMode || 'Cash')}</td><td><strong>Counter Staff</strong></td><td>${esc(c.desk2By || c.enrolledBy || 'Desk 2')}</td></tr>
        </table>
        <table style="width:100%; border-collapse:collapse; font-size:13px; margin-bottom:32px;" border="1" cellpadding="8">
          <tr style="background:#eef5fa;"><th style="text-align:left;">Particulars</th><th style="text-align:right;">Amount (₹)</th></tr>
          ${cm.isTransfer ? '<tr><td>Admission Fee (Internal Transfer — Waived)</td><td style="text-align:right; color:#059669;">₹ 0 (WAIVED)</td></tr>' : ''}
          <tr><td>${cm.isTransfer ? 'Monthly Fee Charged' : 'Total Admission Fee Charged'}</td><td style="text-align:right;">${fmtInr(c.feeAmount || 0)}</td></tr>
          <tr><td><strong>Amount Received Now</strong></td><td style="text-align:right; color:#059669;"><strong>${fmtInr(c.feePaid || 0)}</strong></td></tr>
          <tr><td>Balance Due</td><td style="text-align:right;">${fmtInr(bal)}</td></tr>
        </table>
        <div style="position:relative; z-index:1; display:flex; justify-content:space-between; margin-top:40px; font-size:12px; text-align:center;">
          <div style="width:30%; border-top:1px solid #0f172a; padding-top:6px;">Parent Sign</div>
          <div style="width:30%; border-top:1px solid #0f172a; padding-top:6px;">Desk 2 / Cashier Sign</div>
          <div style="width:30%; border-top:1px dashed #64748b; padding-top:6px;">Institution Seal</div>
        </div>
        ${renderPdfMiniFooter({ refNo: c.receiptNo || c.registrationNo || '', note: 'Official Admission Counter Receipt', marginTop: '18px' })}
      </div>`;
    exportPdf(`Admission Fee Receipt — ${c.fullName}`, html, { filename: `Receipt-${c.registrationNo || c.fullName}`, showHeader: false, showFooter: false });
  }

  static printAdmissionAndAffidavit(c) {
    const extra = c.extraData || {};
    const cm = this._campusMeta(c);
    const docs = c.documents || {};
    const upVal = (v) => (v && String(v).trim()) ? String(v).trim().toUpperCase() : '—';
    const rawVal = (v) => (v && String(v).trim()) ? String(v).trim() : '—';

    const studentName = upVal(c.fullName || '');
    const regId = c.admissionNo || c.registrationNo || '—';
    const dobVal = extra.dob || c.dob || '';
    const dobStr = dobVal ? formatDateDDMMYYYY(dobVal) : '—';
    const bloodGroup = rawVal(extra.bloodGroup || c.bloodGroup);
    const genderVal = upVal(c.gender || 'MALE');
    const aadhaarVal = rawVal(extra.aadhaar || c.aadhaar);
    const emailVal = rawVal(extra.email || c.email);
    const levelVal = rawVal(extra.level || c.level);
    const classVal = rawVal(extra.schoolClass || c.classGrade);
    const categoryVal = upVal(extra.category || c.category || 'GENERAL');
    const isOrphan = Boolean(extra.isOrphan || c.isOrphan || categoryVal === 'ORPHAN');
    const residentialVal = rawVal(extra.residentialStatus || c.residentialStatus || 'Hosteller (Boys)');

    const fatherName = upVal(extra.fatherName || c.fatherName || extra.parentName || c.parentName);
    const motherName = upVal(extra.motherName || c.motherName);
    const guardianName = upVal(extra.parentName || c.parentName || extra.guardianName || c.guardianName || fatherName);
    const guardianRelation = rawVal(extra.guardianRelation || c.guardianRelation);
    const contactNo = rawVal(extra.parentPhone || c.parentPhone);
    const altPhone = rawVal(extra.altPhone || c.altPhone);
    const waRaw = extra.whatsappPhone || c.whatsappPhone || ((extra.whatsappSame !== false && c.whatsappSame !== false) ? (extra.parentPhone || c.parentPhone) : '');
    const whatsappNo = rawVal(waRaw);
    const waDisplay = whatsappNo === '—' ? '—' : ((whatsappNo === contactNo && contactNo !== '—') ? `${whatsappNo} (Same as Primary)` : whatsappNo);

    const addressLine = upVal(extra.address || c.address);
    const districtVal = upVal(extra.district || c.district);
    const stateVal = upVal(extra.state || c.state);
    const pinVal = rawVal(extra.pinCode || c.pinCode || extra.pin || c.pin);
    const fullAddressStr = [
      addressLine !== '—' ? addressLine : '',
      districtVal !== '—' ? districtVal : '',
      stateVal !== '—' ? stateVal : '',
      pinVal !== '—' ? `PIN: ${pinVal}` : ''
    ].filter(Boolean).join(', ') || '—';

    const prevSchool = upVal(extra.previousSchool || c.previousSchool);
    const prevMadrassa = upVal(extra.previousMadrassa || c.previousMadrassa);
    const bankAcNo = rawVal(extra.bankAccountNo || c.bankAccountNo);
    const bankIfsc = upVal(extra.bankIfsc || c.bankIfsc);
    const bankName = upVal(extra.bankName || c.bankName);
    const bankBranch = upVal(extra.bankBranch || c.bankBranch);

    const todayStr = formatDateDDMMYYYY(new Date());
    const principalName = cm.isChoumini ? 'MURSHID ALIMI' : 'NASEEB NURANI';
    const principalCampus = cm.isChoumini ? 'TGCIS Choumini' : 'TGCIS-MAJHIKHANDA';

    const docAliases = {
      aadhaar: ['aadhaar', 'aadhaarDoc', 'aadhar', 'aadhaarCard'],
      birthCert: ['birthCert', 'birthCertificate', 'birth_cert'],
      tc: ['tc', 'transferCertificate', 'transferCert', 'schoolTc'],
      other: ['other', 'marksheet', 'otherDoc', 'previousMarksheet']
    };
    const isDocUploaded = (slotKey) => {
      const keys = docAliases[slotKey] || [slotKey];
      return keys.some((k) => {
        const entry = docs[k];
        if (!entry) return false;
        if (typeof entry === 'string') return entry.trim().length > 0;
        return Boolean(entry.url || entry.dataUrl || entry.fileId || entry.driveUrl || entry.path);
      });
    };
    const tickBox = (checked, label) => `
      <span style="display:inline-flex; align-items:center; gap:5px; white-space:nowrap; margin-right:12px; margin-bottom:2px; font-weight:${checked ? '700' : '500'}; color:${checked ? '#0b2239' : '#475569'};">
        <span style="display:inline-block; width:14px; height:14px; flex-shrink:0; border:1.5px solid ${checked ? '#1A659F' : '#64748b'}; border-radius:2.5px; background:${checked ? '#1A659F' : '#ffffff'}; position:relative; vertical-align:middle; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          ${checked ? '<svg viewBox="0 0 12 12" width="11" height="11" style="position:absolute; top:0; left:0; width:11px; height:11px;" fill="none"><path d="M2.2 6.2L4.8 8.8L9.8 3.2" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}
        </span>
        <span>${esc(label)}</span>
      </span>`;
    const uploadedDocCount = DOC_SLOTS.filter((s) => isDocUploaded(s.key)).length;
    const docChecks = `${DOC_SLOTS.map((s) => tickBox(isDocUploaded(s.key), s.label)).join('')} <span style="display:inline-block; padding:1px 7px; border-radius:999px; font-size:9px; font-weight:800; background:${uploadedDocCount > 0 ? '#dcfce7' : '#f1f5f9'}; color:${uploadedDocCount > 0 ? '#166534' : '#64748b'}; border:1px solid ${uploadedDocCount > 0 ? '#86efac' : '#cbd5e1'}; -webkit-print-color-adjust:exact; print-color-adjust:exact;">${uploadedDocCount}/${DOC_SLOTS.length} Uploaded</span>`;
    const isApproved = c.pipelineStage === 'approved' || c.enrollmentStatus === 'enrolled';
    const isFeeCleared = cm.isTransfer || Number(c.feePaid || 0) > 0;
    const hasHostel = Boolean(c.hostelRoom || extra.hostelRoom);

    const BILINGUAL_CLAUSES = [
      {
        numEn: '1',
        numBn: '১',
        enTitle: 'Rules & Institutional Manual',
        bnTitle: 'নিয়মাবলি ও প্রাতিষ্ঠানিক নির্দেশিকা',
        en: 'I/We confirm that the student and parent/guardian have read and understood the current TGCIS Student Rules, Regulations & Residential Life Manual and agree to abide by it and all duly communicated institutional instructions. Ignorance of the rules shall not be an excuse.',
        bn: 'আমি/আমরা নিশ্চিত করছি যে, শিক্ষার্থী এবং পিতা-মাতা/অভিভাবক বর্তমান TGCIS ছাত্র বিধিমালা ও আবাসিক জীবন নির্দেশিকা পড়েছি ও বুঝেছি এবং প্রতিষ্ঠানের সকল নির্দেশনা মেনে চলতে সম্মত। নিয়ম না জানা কোনো অজুহাত হিসেবে গ্রহণযোগ্য হবে না।'
      },
      {
        numEn: '2',
        numBn: '২',
        enTitle: 'Fee Structure & Scholarship',
        bnTitle: 'ফি কাঠামো ও বৃত্তির নিয়ম',
        en: 'We understand the fees: admission ₹5,000 including first-year books (₹2,500 for eligible orphan students); monthly fee ₹1,000; examination ₹50 per exam; revaluation ₹100 per paper. A score above 80% in a semester examination qualifies the student for a 100% scholarship on the applicable fee for the immediately following semester. Examination fees are separate.',
        bn: 'আমরা ফি সম্পর্কে অবগত: ভর্তি ফি ₹৫,০০০ (প্রথম বর্ষের বইসহ; যোগ্য এতিম শিক্ষার্থীদের জন্য ₹২,৫০০); মাসিক ফি ₹১,০০০; পরীক্ষা ফি প্রতি পরীক্ষায় ₹৫০; পুনর্মূল্যায়ন ফি প্রতি পত্রে ₹১০০। কোনো সেমিস্টার পরীক্ষায় ৮০%-এর বেশি নম্বর পেলে পরবর্তী সেমিস্টারের প্রযোজ্য ফিতে ১০০% বৃত্তি পাবে। পরীক্ষার ফি আলাদা।'
      },
      {
        numEn: '3',
        numBn: '৩',
        enTitle: 'Leave & Return Policy',
        bnTitle: 'ছুটি ও প্রত্যাবর্তনের নীতিমালা',
        en: 'We agree to the leave policy: maximum four leave occasions and an annual allowance of 44 days, subject to both limits. Planned leave requires a written application at least 48 hours in advance stating departure and expected return date/time. Extensions must be reported and approved before the return deadline. Unauthorised late return may incur ₹100 per day, subject to review of exceptional circumstances.',
        bn: 'আমরা ছুটির নীতিমালায় সম্মত: বছরে সর্বোচ্চ ৪ বার এবং মোট ৪৪ দিন ছুটি প্রযোজ্য (উভয় সীমা সাপেক্ষে)। পরিকল্পিত ছুটির ক্ষেত্রে কমপক্ষে ৪৮ ঘণ্টা আগে যাওয়ার ও ফেরার তারিখ/সময় উল্লেখ করে লিখিত আবেদন করতে হবে। ছুটি বাড়াতে হলে নির্ধারিত সময়ের আগেই জানিয়ে অনুমোদন নিতে হবে। বিনা অনুমতিতে দেরিতে ফিরলে প্রতিদিন ₹১০০ জরিমানা হতে পারে (বিশেষ পরিস্থিতি পর্যালোচনা সাপেক্ষে)।'
      },
      {
        numEn: '4',
        numBn: '৪',
        enTitle: 'Communication & Campus Visits',
        bnTitle: 'যোগাযোগ ও ক্যাম্পাস সাক্ষাতের নিয়ম',
        en: 'We will follow communication and visit rules: one weekly scheduled parent call of up to seven minutes per student; parent calls through the official office number from 2:00 PM until Maghrib; Friday campus visits after informing the batch teacher on Thursday; meetings at reception/office only; and Friday outings with parents only with prior permission. Emergencies may be reported to the office at any time.',
        bn: 'আমরা যোগাযোগ ও সাক্ষাতের নিয়ম মেনে চলব: সপ্তাহে নির্ধারিত সময়ে প্রতি শিক্ষার্থীর জন্য সর্বোচ্চ ৭ মিনিট ফোনে কথা; দুপুর ২:০০টা থেকে মাগরিব পর্যন্ত অফিসের নির্ধারিত নম্বরের মাধ্যমে যোগাযোগ; বৃহস্পতিবার ব্যাচ শিক্ষককে জানিয়ে শুক্রবার ক্যাম্পাসে সাক্ষাৎ; শুধুমাত্র রিসেপশন/অফিসে সাক্ষাৎ; এবং পূর্বানুমতি সাপেক্ষে শুক্রবার পিতা-মাতার সাথে বাইরে যাওয়া। জরুরি প্রয়োজনে যেকোনো সময় অফিসে জানানো যাবে।'
      },
      {
        numEn: '5',
        numBn: '৫',
        enTitle: 'Dress Code, Discipline & Devices',
        bnTitle: 'পোশাকবিধি, শৃঙ্খলা ও ইলেকট্রনিক ডিভাইস',
        en: 'We will follow the prescribed dress code, academic and examination requirements, prayer and daily timetable, hostel discipline, cleanliness, health and safety instructions. Personal mobile phones or electronic devices may not be kept or used without specific institutional authorisation.',
        bn: 'আমরা নির্ধারিত পোশাকবিধি, শিক্ষা ও পরীক্ষার নিয়মাবলি, নামাজ ও দৈনন্দিন সময়সূচি, হোস্টেলের শৃঙ্খলা, পরিচ্ছন্নতা, স্বাস্থ্য ও নিরাপত্তা নির্দেশনা মেনে চলব। প্রতিষ্ঠানের বিশেষ অনুমতি ছাড়া ব্যক্তিগত মোবাইল ফোন বা ইলেকট্রনিক ডিভাইস রাখা বা ব্যবহার করা যাবে না।'
      },
      {
        numEn: '6',
        numBn: '৬',
        enTitle: 'Conduct, Safety & Campus Bounds',
        bnTitle: 'আচরণ, নিরাপত্তা ও ক্যাম্পাস সীমানা',
        en: 'The student shall act respectfully and shall not engage in bullying, harassment, fighting, theft, substance use, property damage or conduct endangering others or disrupting the institution. Damage caused by the student may require reasonable compensation after review. The student shall not leave campus without prior permission.',
        bn: 'শিক্ষার্থী শালীন ও সম্মানজনক আচরণ করবে এবং বুলিং, হয়রানি, মারামারি, চুরি, মাদক ব্যবহার, সম্পত্তির ক্ষতি বা প্রতিষ্ঠানের শৃঙ্খলা ও অন্যদের নিরাপত্তা বিঘ্নিত হয় এমন কোনো কাজে জড়িত হবে না। কোনো ক্ষতি করলে পর্যালোচনা সাপেক্ষে যুক্তিসঙ্গত ক্ষতিপূরণ দিতে হতে পারে। পূর্বানুমতি ছাড়া ক্যাম্পাস ত্যাগ করা যাবে না।'
      },
      {
        numEn: '7',
        numBn: '৭',
        enTitle: 'Disciplinary Review & Cooperation',
        bnTitle: 'শৃঙ্খলামূলক ব্যবস্থা ও সহযোগিতা',
        en: 'We understand that a reported violation may lead to counselling or proportionate disciplinary action after the student is given an opportunity to explain. We will cooperate with the institution and promptly report relevant medical, safety or emergency matters.',
        bn: 'আমরা বুঝি যে কোনো নিয়ম ভঙ্গের অভিযোগ প্রমাণিত হলে শিক্ষার্থীকে আত্মপক্ষ সমর্থনের সুযোগ দেওয়ার পর পরামর্শ (কাউন্সেলিং) বা যথাযথ শৃঙ্খলামূলক ব্যবস্থা নেওয়া হতে পারে। আমরা প্রতিষ্ঠানের সাথে সহযোগিতা করব এবং চিকিৎসা, নিরাপত্তা বা জরুরি যেকোনো বিষয় দ্রুত অবহিত করব।'
      }
    ];

    const tdLabel = 'background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:6px 8px; font-size:10.5px;';
    const tdVal = 'color:#0f172a; border:1px solid #cbd5e1; padding:6px 8px; font-size:11px;';
    const thBar = 'background:#0b2239; color:#ffffff; text-align:left; font-size:11px; font-weight:700; letter-spacing:0.04em; padding:5.5px 9px; border:1px solid #0b2239; text-transform:uppercase;';

    const html = `
      <style>
        .bn-txt, .bn-txt * {
          font-family: 'Noto Sans Bengali', 'Nirmala UI', 'Vrinda', 'Lohit Bengali', sans-serif !important;
        }
        .aff-outer {
          position: relative;
          overflow: hidden;
          border: none;
          padding: 0;
          background: #ffffff;
          box-sizing: border-box;
        }
        .aff-inner {
          position: relative;
          border: none;
          padding: 2px 2px 4px;
          background: #ffffff;
          box-sizing: border-box;
        }
        .aff-clause-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 5px;
        }
        .aff-clause-table th {
          background: #0b2239;
          color: #ffffff;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.03em;
          padding: 7px 8px;
          border: 1px solid #0b2239;
          text-transform: uppercase;
        }
        .aff-clause-table td {
          border: 1px solid #cbd5e1;
          padding: 7px 8px;
          vertical-align: top;
        }
        .aff-clause-row {
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .aff-part-tbl {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 6px;
        }
        .aff-part-tbl td {
          border: 1px solid #cbd5e1;
          padding: 4px 6px;
          font-size: 9.8px;
          line-height: 1.35;
          vertical-align: middle;
        }
        .aff-part-lbl {
          background: #f1f5f9;
          color: #1e293b;
          font-weight: 700;
        }
      </style>

      <!-- PAGE 1: MAIN DETAILED ADMISSION FORM — STUDENT RECORD -->
      <div class="aff-outer" style="page-break-after:always; font-family:'Anek Malayalam','Noto Sans Bengali',system-ui,sans-serif; color:#0f172a;">
        <div class="aff-inner" style="padding:2px 2px 4px;">
          ${renderPdfWatermarkImg(0.035, 300)}
          <div style="position:relative; z-index:1;">
            ${renderPdfBrandHeader({
              logoSize: 64,
              compact: true,
              rightHtml: `<div style="width:114px; height:142px; border:1.5px solid #0b2239; border-radius:4px; display:flex; align-items:center; justify-content:center; overflow:hidden; font-size:9.5px; font-weight:700; color:#64748b; text-align:center; line-height:1.35; background:#f8fafc;">${c.photoDataUrl ? `<img src="${esc(c.photoDataUrl)}" style="width:100%;height:100%;object-fit:cover;">` : 'AFFIX<br>PASSPORT<br>PHOTO'}</div>`,
              docTitle: cm.isTransfer ? 'Internal Campus Transfer Form (Choumini → Main)' : 'Main Admission Form — Student Record',
              docSubtitle: `Reg ID: ${regId} • Campus: ${cm.label} • Reporting: 4 Jan 2027`
            })}

            <!-- A. STUDENT & CAMPUS DETAILS -->
            <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
              <tr><th colspan="4" style="${thBar}">A. Student &amp; Campus Details</th></tr>
              <tr>
                <td style="width:19%; ${tdLabel}">Full Name</td>
                <td style="width:31%; ${tdVal} font-weight:800; color:#0b2239;">${esc(studentName)}</td>
                <td style="width:19%; ${tdLabel}">Registration ID</td>
                <td style="width:31%; ${tdVal} font-weight:800; color:#1A659F;">${esc(regId)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Selected Campus</td>
                <td style="${tdVal} font-weight:700;">${esc(cm.label)}</td>
                <td style="${tdLabel}">Level / Class</td>
                <td style="${tdVal}">${esc(levelVal)} / ${esc(classVal)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Date of Birth</td>
                <td style="${tdVal}">${esc(dobStr)}</td>
                <td style="${tdLabel}">Blood Group / Gender</td>
                <td style="${tdVal}"><strong>${esc(bloodGroup)}</strong> / ${esc(genderVal)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Category / Orphan</td>
                <td style="${tdVal}">${esc(categoryVal)}${isOrphan ? ' • <strong>ORPHAN</strong>' : ''}</td>
                <td style="${tdLabel}">Residential Status</td>
                <td style="${tdVal}">${esc(residentialVal)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Aadhaar Number</td>
                <td style="${tdVal} font-weight:700; letter-spacing:0.03em;">${esc(aadhaarVal)}</td>
                <td style="${tdLabel}">Student Email</td>
                <td style="${tdVal}">${esc(emailVal)}</td>
              </tr>
            </table>

            <!-- B. FAMILY, GUARDIAN & CONTACT DETAILS -->
            <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
              <tr><th colspan="4" style="${thBar}">B. Family, Guardian &amp; Contact Details</th></tr>
              <tr>
                <td style="width:19%; ${tdLabel}">Father's Name</td>
                <td style="width:31%; ${tdVal} font-weight:700;">${esc(fatherName)}</td>
                <td style="width:19%; ${tdLabel}">Mother's Name</td>
                <td style="width:31%; ${tdVal} font-weight:700;">${esc(motherName)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Guardian Name</td>
                <td style="${tdVal}">${esc(guardianName)}</td>
                <td style="${tdLabel}">Guardian Relation</td>
                <td style="${tdVal}">${esc(guardianRelation)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Primary Phone</td>
                <td style="${tdVal} font-weight:700;">${esc(contactNo)}</td>
                <td style="${tdLabel}">Alternative Phone</td>
                <td style="${tdVal}">${esc(altPhone)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">WhatsApp Number</td>
                <td colspan="3" style="${tdVal} font-weight:700;">${esc(waDisplay)}</td>
              </tr>
            </table>

            <!-- C. ADDRESS & PREVIOUS EDUCATION -->
            <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
              <tr><th colspan="4" style="${thBar}">C. Permanent Address &amp; Previous Education</th></tr>
              <tr>
                <td style="width:19%; ${tdLabel}">Detailed Address</td>
                <td colspan="3" style="${tdVal}">${esc(addressLine)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">District</td>
                <td style="${tdVal}">${esc(districtVal)}</td>
                <td style="${tdLabel}">State</td>
                <td style="${tdVal}">${esc(stateVal)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">PIN Code</td>
                <td style="${tdVal} font-weight:700; letter-spacing:0.04em;">${esc(pinVal)}</td>
                <td style="${tdLabel}">Admission Date</td>
                <td style="${tdVal}">${esc(todayStr)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Previous School</td>
                <td style="${tdVal}">${esc(prevSchool)}</td>
                <td style="${tdLabel}">Previous Madrassa</td>
                <td style="${tdVal}">${esc(prevMadrassa)}</td>
              </tr>
            </table>

            <!-- D. BANK ACCOUNT DETAILS -->
            <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
              <tr><th colspan="4" style="${thBar}">D. Student / Parent Bank Account Details</th></tr>
              <tr>
                <td style="width:19%; ${tdLabel}">Bank A/C Number</td>
                <td style="width:31%; ${tdVal} font-weight:700; letter-spacing:0.03em;">${esc(bankAcNo)}</td>
                <td style="width:19%; ${tdLabel}">IFSC Code</td>
                <td style="width:31%; ${tdVal} font-weight:700; letter-spacing:0.03em;">${esc(bankIfsc)}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Bank Name</td>
                <td style="${tdVal}">${esc(bankName)}</td>
                <td style="${tdLabel}">Branch Name</td>
                <td style="${tdVal}">${esc(bankBranch)}</td>
              </tr>
            </table>

            <!-- E. DOCUMENTS & ADMISSION FEE STATUS -->
            <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
              <tr><th colspan="4" style="${thBar}">E. Documents Submitted &amp; Admission Fee Status</th></tr>
              <tr>
                <td style="width:19%; ${tdLabel}">Documents Checklist</td>
                <td colspan="3" style="${tdVal} line-height:1.6;">${docChecks}</td>
              </tr>
              <tr>
                <td style="${tdLabel}">Admission Fee Status</td>
                <td colspan="3" style="${tdVal}">${cm.isTransfer ? '<strong>Admission Fee: WAIVED (₹0 — Choumini → Main Transfer)</strong> • Monthly Fee Applicable' : `${fmtInr(c.feePaid || 0)} &nbsp;&nbsp; (Receipt: <strong>${esc(c.receiptNo || 'Pending')}</strong> • Mode: ${esc(c.feeMode || '—')})`}</td>
              </tr>
            </table>

            <div style="border:1px solid #bfdbfe; border-left:3.5px solid #134e7a; border-radius:4px; padding:9px 12px; background:#f4f8fc; font-size:10.5px; color:#1e293b; line-height:1.5;">
              <strong>Note / <span class="bn-txt">দ্রষ্টব্য</span>:</strong> The official bilingual (<strong>English &amp; <span class="bn-txt">বাংলা</span></strong>) <strong>Student &amp; Parent Undertaking / Affidavit</strong> is on Pages 2–4. Page 5 is the dedicated <strong>Parent Copy</strong> to hand over to the parent/guardian to keep safely.
            </div>
          </div>
          ${renderPdfMiniFooter({ refNo: regId, note: 'Page 1 of 5 • Main Admission Form — Student Record', marginTop: '16px' })}
        </div>
      </div>

      <!-- PAGE 2: STANDARD BILINGUAL AFFIDAVIT — PARTICULARS & CLAUSES 1–4 -->
      <div class="aff-outer" style="page-break-after:always; font-family:'Anek Malayalam','Noto Sans Bengali',system-ui,sans-serif; color:#0f172a;">
        <div class="aff-inner" style="padding:2px 2px 4px;">
          ${renderPdfWatermarkImg(0.03, 290)}
          <div style="position:relative; z-index:1;">
            <!-- Official Affidavit Masthead -->
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; border-bottom:1.5px solid #0b2239; padding-bottom:5px; margin-bottom:6px;">
              <div style="width:44px; height:44px; flex-shrink:0; display:flex; align-items:center; justify-content:center;">
                <img src="${esc(resolvePdfLogoUrl())}" alt="TGCIS" style="width:42px; height:42px; object-fit:contain;" onerror="this.style.display='none';">
              </div>
              <div style="flex:1; text-align:center; line-height:1.25;">
                <div style="font-size:14px; font-weight:900; color:#0b2239; letter-spacing:0.03em; text-transform:uppercase;">THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES</div>
                <div class="bn-txt" style="font-size:11.5px; font-weight:700; color:#134e7a; margin-top:1px;">থাইবা গার্ডেন কলেজ অফ ইন্টিগ্রেটেড স্টাডিজ</div>
                <div style="font-size:8.6px; color:#475569; margin-top:1px;">Run by Thaiba Heritage, Kolkata (Regd. No. IV 01894/2011) • Campus: <strong>${esc(cm.label)}</strong></div>
              </div>
              <div style="width:104px; flex-shrink:0; text-align:right; font-size:8.6px; color:#334155; line-height:1.4; border-left:1px solid #cbd5e1; padding-left:7px;">
                <div>Ref: <strong>${esc(regId)}</strong></div>
                <div>Date: <strong>${esc(todayStr)}</strong></div>
                <div>Page: <strong>2 of 5</strong></div>
              </div>
            </div>

            <!-- Double-Ruled Title Banner -->
            <div style="text-align:center; background:#eef5fa; border-top:1.5px solid #134e7a; border-bottom:1.5px solid #134e7a; padding:6px 8px; margin-bottom:7px;">
              <div style="font-size:13.5px; font-weight:900; color:#0b2239; letter-spacing:0.04em; text-transform:uppercase;">STUDENT &amp; PARENT UNDERTAKING / AFFIDAVIT</div>
              <div class="bn-txt" style="font-size:12.2px; font-weight:700; color:#134e7a; margin-top:1px;">শিক্ষার্থী ও অভিভাবকের অঙ্গীকারনামা / হলফনামা</div>
            </div>

            <!-- Deponent & Student Particulars -->
            <table class="aff-part-tbl">
              <tr>
                <td class="aff-part-lbl" style="width:20%;">Student's Name<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">শিক্ষার্থীর নাম</span></td>
                <td style="width:30%; font-weight:800; color:#0b2239;">${esc(studentName)}</td>
                <td class="aff-part-lbl" style="width:20%;">Registration ID<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">রেজিস্ট্রেশন আইডি</span></td>
                <td style="width:30%; font-weight:800; color:#1A659F;">${esc(regId)}</td>
              </tr>
              <tr>
                <td class="aff-part-lbl">Father's Name<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">পিতার নাম</span></td>
                <td style="font-weight:700;">${esc(fatherName)}</td>
                <td class="aff-part-lbl">Mother's Name<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">মাতার নাম</span></td>
                <td style="font-weight:700;">${esc(motherName)}</td>
              </tr>
              <tr>
                <td class="aff-part-lbl">Guardian &amp; Relation<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">অভিভাবক ও সম্পর্ক</span></td>
                <td style="font-weight:700;">${esc(guardianName)}${guardianRelation !== '—' ? ` <span style="font-weight:500; color:#475569;">(${esc(guardianRelation)})</span>` : ''}</td>
                <td class="aff-part-lbl">Contact / WhatsApp<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">মোবাইল / হোয়াটসঅ্যাপ</span></td>
                <td style="font-weight:700;">${esc(contactNo)}${(whatsappNo !== '—' && whatsappNo !== contactNo) ? ` / ${esc(whatsappNo)}` : ''}</td>
              </tr>
              <tr>
                <td class="aff-part-lbl">Campus / Level / Class<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">ক্যাম্পাস ও শ্রেণি</span></td>
                <td><strong>${esc(cm.label)}</strong> • ${esc(levelVal)} / ${esc(classVal)}</td>
                <td class="aff-part-lbl">DOB &amp; Aadhaar<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">জন্ম তারিখ ও আধার</span></td>
                <td>${esc(dobStr)} &nbsp;|&nbsp; ${esc(aadhaarVal)}</td>
              </tr>
              <tr>
                <td class="aff-part-lbl">Permanent Address<br><span class="bn-txt" style="font-size:8.6px; font-weight:600; color:#475569;">স্থায়ী ঠিকানা</span></td>
                <td colspan="3">${esc(fullAddressStr)}</td>
              </tr>
            </table>

            <!-- Preamble -->
            <div style="border-left:3.5px solid #134e7a; background:#f8fafc; padding:6px 10px; margin-bottom:7px; font-size:10px; line-height:1.45; color:#1e293b;">
              <div><strong>Solemn Affirmation:</strong> We, the undersigned student and parent/guardian, do hereby solemnly affirm, declare, and voluntarily undertake to abide by the following terms and conditions of TGCIS:</div>
              <div class="bn-txt" style="font-size:10.2px; color:#334155; margin-top:2px;"><strong>সত্যনিষ্ঠ অঙ্গীকার:</strong> আমরা, নিম্নস্বাক্ষরকারী শিক্ষার্থী এবং পিতা-মাতা/অভিভাবক, এতদ্বারা সজ্ঞানে ও স্বেচ্ছায় TGCIS-এর নিম্নোক্ত শর্তাবলি মেনে চলার অঙ্গীকার করছি:</div>
            </div>

            <!-- Standard Two-Column Bilingual Clauses Table: Clauses 1–4 -->
            <table class="aff-clause-table">
              <thead>
                <tr>
                  <th style="width:6%; text-align:center;">No.</th>
                  <th style="width:47%; text-align:left;">Terms &amp; Conditions (English)</th>
                  <th style="width:47%; text-align:left;" class="bn-txt">শর্তাবলি ও অঙ্গীকারসমূহ (বাংলা)</th>
                </tr>
              </thead>
              <tbody>
                ${BILINGUAL_CLAUSES.slice(0, 4).map((cl, idx) => `
                  <tr class="aff-clause-row" style="background:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                    <td style="text-align:center; font-weight:800; color:#0b2239; font-size:12px; background:${idx % 2 === 0 ? '#f1f5f9' : '#e8eff6'};">
                      <div>${esc(cl.numEn)}</div>
                      <div class="bn-txt" style="color:#134e7a; margin-top:3px; font-size:12px;">${esc(cl.numBn)}</div>
                    </td>
                    <td style="font-size:11.5px; line-height:1.46; font-weight:500; color:#0f172a; text-align:justify;">
                      <div style="font-weight:800; color:#0b2239; margin-bottom:3px; font-size:11.8px;">${esc(cl.enTitle)}</div>
                      <div>${esc(cl.en)}</div>
                    </td>
                    <td class="bn-txt" style="font-size:11.4px; line-height:1.56; color:#1e293b; text-align:justify;">
                      <div style="font-weight:700; color:#134e7a; margin-bottom:3px; font-size:11.8px;">${esc(cl.bnTitle)}</div>
                      <div>${esc(cl.bn)}</div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          ${renderPdfMiniFooter({ refNo: regId, note: 'Page 2 of 5 • TGCIS | Student & Parent Undertaking / Affidavit (Clauses 1–4) • Continued on Page 3', marginTop: '14px' })}
        </div>
      </div>

      <!-- PAGE 3: CLAUSES 5–7 & DECLARATION / VERIFICATION -->
      <div class="aff-outer" style="page-break-after:always; font-family:'Anek Malayalam','Noto Sans Bengali',system-ui,sans-serif; color:#0f172a;">
        <div class="aff-inner" style="padding:2px 2px 4px;">
          ${renderPdfWatermarkImg(0.03, 290)}
          <div style="position:relative; z-index:1;">
            <!-- Continuation Masthead -->
            <div style="display:flex; align-items:center; justify-content:space-between; border-bottom:1.5px solid #0b2239; padding-bottom:6px; margin-bottom:10px;">
              <div>
                <div style="font-size:11px; font-weight:800; color:#134e7a; letter-spacing:0.05em; text-transform:uppercase;">THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES</div>
                <div style="font-size:14px; font-weight:900; color:#0b2239;">UNDERTAKING CLAUSES (CONTD.) &amp; DECLARATION</div>
                <div class="bn-txt" style="font-size:11.5px; font-weight:700; color:#134e7a;">অঙ্গীকারনামার অবশিষ্ট শর্তাবলি ও ঘোষণাপত্র</div>
              </div>
              <div style="text-align:right; font-size:9px; color:#334155; line-height:1.45; border-left:1px solid #cbd5e1; padding-left:10px;">
                <div>Ref: <strong>${esc(regId)}</strong></div>
                <div>Date: <strong>${esc(todayStr)}</strong></div>
                <div>Page: <strong>3 of 5</strong></div>
              </div>
            </div>

            <!-- Brief Reference Strip -->
            <table class="aff-part-tbl" style="margin-bottom:10px;">
              <tr>
                <td class="aff-part-lbl" style="width:18%; font-size:10.2px;">Student / <span class="bn-txt">শিক্ষার্থী</span></td>
                <td style="width:32%; font-weight:800; color:#0b2239; font-size:10.5px;">${esc(studentName)}</td>
                <td class="aff-part-lbl" style="width:18%; font-size:10.2px;">Reg ID / <span class="bn-txt">রেজি. আইডি</span></td>
                <td style="width:32%; font-weight:800; color:#1A659F; font-size:10.5px;">${esc(regId)} &bull; ${esc(cm.label)}</td>
              </tr>
            </table>

            <!-- Standard Two-Column Bilingual Clauses Table: Clauses 5–7 -->
            <table class="aff-clause-table" style="margin-bottom:18px;">
              <thead>
                <tr>
                  <th style="width:6%; text-align:center;">No.</th>
                  <th style="width:47%; text-align:left;">Terms &amp; Conditions (English)</th>
                  <th style="width:47%; text-align:left;" class="bn-txt">শর্তাবলি ও অঙ্গীকারসমূহ (বাংলা)</th>
                </tr>
              </thead>
              <tbody>
                ${BILINGUAL_CLAUSES.slice(4).map((cl, idx) => `
                  <tr class="aff-clause-row" style="background:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                    <td style="text-align:center; font-weight:800; color:#0b2239; font-size:12px; background:${idx % 2 === 0 ? '#f1f5f9' : '#e8eff6'};">
                      <div>${esc(cl.numEn)}</div>
                      <div class="bn-txt" style="color:#134e7a; margin-top:3px; font-size:12px;">${esc(cl.numBn)}</div>
                    </td>
                    <td style="font-size:11.5px; line-height:1.46; font-weight:500; color:#0f172a; text-align:justify;">
                      <div style="font-weight:800; color:#0b2239; margin-bottom:3px; font-size:11.8px;">${esc(cl.enTitle)}</div>
                      <div>${esc(cl.en)}</div>
                    </td>
                    <td class="bn-txt" style="font-size:11.4px; line-height:1.56; color:#1e293b; text-align:justify;">
                      <div style="font-weight:700; color:#134e7a; margin-bottom:3px; font-size:11.8px;">${esc(cl.bnTitle)}</div>
                      <div>${esc(cl.bn)}</div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>

            <!-- SECTION I: DECLARATION & VERIFICATION (LARGE & PROMINENT) -->
            <div style="margin-top:8px;">
              <div style="${thBar} font-size:12.5px; padding:7.5px 11px; margin-bottom:0;">I. Declaration &amp; Verification &nbsp;/&nbsp; <span class="bn-txt" style="text-transform:none; letter-spacing:0; font-size:12.5px;">ঘোষণাপত্র ও সত্যতা প্রতিপাদন</span></div>
              <table style="width:100%; border-collapse:collapse; border:1px solid #cbd5e1; border-top:none;">
                <tr>
                  <td style="width:50%; padding:15px 14px; border-right:1px solid #cbd5e1; vertical-align:top; font-size:12px; font-weight:500; line-height:1.6; text-align:justify; background:#f8fafc; color:#0f172a;">
                    I/We hereby solemnly declare and verify that all particulars furnished in the Main Admission Form (Page 1) and this Undertaking/Affidavit are true, complete, and correct to the best of my/our knowledge and belief. I/We have read (or had read and explained to us) all seven (7) clauses above in a language understood by us and voluntarily execute this affidavit without any coercion.
                  </td>
                  <td class="bn-txt" style="width:50%; padding:15px 14px; vertical-align:top; font-size:12.2px; line-height:1.72; text-align:justify; background:#f8fafc; color:#0f172a;">
                    আমি/আমরা এতদ্বারা সত্যনিষ্ঠভাবে ঘোষণা ও প্রতিপাদন করছি যে, মূল ভর্তি ফর্ম (পৃষ্ঠা ১) এবং এই অঙ্গীকারনামা/হলফনামায় প্রদত্ত সকল তথ্য আমার/আমাদের জ্ঞান ও বিশ্বাস মতে সম্পূর্ণ সত্য ও সঠিক। আমরা উপরে বর্ণিত ৭টি শর্তাবলি বুঝে পড়েছি (অথবা আমাদের পড়ে বোঝানো হয়েছে) এবং কোনো প্রকার চাপ ছাড়াই স্বেচ্ছায় এই হলফনামায় স্বাক্ষর করছি।
                  </td>
                </tr>
              </table>
            </div>
          </div>
          ${renderPdfMiniFooter({ refNo: regId, note: 'Page 3 of 5 • TGCIS | Undertaking Clauses (5–7) & Declaration • Continued on Page 4', marginTop: '18px' })}
        </div>
      </div>

      <!-- PAGE 4: SIGNATURES, WITNESSES & OFFICIAL APPROVAL -->
      <div class="aff-outer" style="font-family:'Anek Malayalam','Noto Sans Bengali',system-ui,sans-serif; color:#0f172a;">
        <div class="aff-inner" style="padding:2px 2px 4px;">
          ${renderPdfWatermarkImg(0.03, 290)}
          <div style="position:relative; z-index:1;">
            <!-- Continuation Masthead -->
            <div style="display:flex; align-items:center; justify-content:space-between; border-bottom:1.5px solid #0b2239; padding-bottom:6px; margin-bottom:12px;">
              <div>
                <div style="font-size:11px; font-weight:800; color:#134e7a; letter-spacing:0.05em; text-transform:uppercase;">THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES</div>
                <div style="font-size:14px; font-weight:900; color:#0b2239;">SIGNATURES, WITNESSES &amp; OFFICIAL APPROVAL</div>
                <div class="bn-txt" style="font-size:11.5px; font-weight:700; color:#134e7a;">স্বাক্ষরসমূহ, সাক্ষীগণ ও প্রাতিষ্ঠানিক অনুমোদন</div>
              </div>
              <div style="text-align:right; font-size:9px; color:#334155; line-height:1.45; border-left:1px solid #cbd5e1; padding-left:10px;">
                <div>Ref: <strong>${esc(regId)}</strong></div>
                <div>Date: <strong>${esc(todayStr)}</strong></div>
                <div>Page: <strong>4 of 5</strong></div>
              </div>
            </div>

            <!-- Brief Reference Strip -->
            <table class="aff-part-tbl" style="margin-bottom:16px;">
              <tr>
                <td class="aff-part-lbl" style="width:18%; font-size:10.5px;">Student / <span class="bn-txt">শিক্ষার্থী</span></td>
                <td style="width:32%; font-weight:800; color:#0b2239; font-size:10.8px;">${esc(studentName)}</td>
                <td class="aff-part-lbl" style="width:18%; font-size:10.5px;">Reg ID / <span class="bn-txt">রেজি. আইডি</span></td>
                <td style="width:32%; font-weight:800; color:#1A659F; font-size:10.8px;">${esc(regId)} &bull; ${esc(cm.label)}</td>
              </tr>
            </table>

            <!-- SECTION II: SIGNATURES OF STUDENT & PARENT/GUARDIAN -->
            <div style="margin-bottom:18px;">
              <div style="${thBar} font-size:12px; padding:7px 11px; margin-bottom:0;">II. Execution &amp; Signatures &nbsp;/&nbsp; <span class="bn-txt" style="text-transform:none; letter-spacing:0; font-size:12px;">স্বাক্ষর ও অঙ্গীকার সম্পাদন</span></div>
              <table style="width:100%; border-collapse:collapse; border:1px solid #cbd5e1; border-top:none;">
                <tr>
                  <td style="width:50%; padding:14px; border-right:1px solid #cbd5e1; vertical-align:top;">
                    <div style="font-size:11.2px; font-weight:800; color:#0b2239; border-bottom:1px solid #e2e8f0; padding-bottom:5px; margin-bottom:8px;">
                      STUDENT'S SIGNATURE<br>
                      <span class="bn-txt" style="font-size:10.8px; color:#134e7a;">শিক্ষার্থীর স্বাক্ষর</span>
                    </div>
                    <div style="height:66px; border-bottom:1px dashed #64748b; margin:8px 0 14px; display:flex; align-items:flex-end; justify-content:center; padding-bottom:2px; font-size:9px; color:#64748b;">Signature / <span class="bn-txt">স্বাক্ষর</span></div>
                    <div style="font-size:10.5px; line-height:1.85;">
                      <div><strong>Name:</strong> ${esc(studentName)}</div>
                      <div><strong>Reg ID:</strong> ${esc(regId)}</div>
                      <div><strong>Place / Date:</strong> _________________ &nbsp; <strong>${esc(todayStr)}</strong></div>
                    </div>
                  </td>
                  <td style="width:50%; padding:14px; vertical-align:top;">
                    <div style="font-size:11.2px; font-weight:800; color:#0b2239; border-bottom:1px solid #e2e8f0; padding-bottom:5px; margin-bottom:8px;">
                      PARENT / GUARDIAN'S SIGNATURE<br>
                      <span class="bn-txt" style="font-size:10.8px; color:#134e7a;">পিতা-মাতা / অভিভাবকের স্বাক্ষর</span>
                    </div>
                    <div style="height:66px; border-bottom:1px dashed #64748b; margin:8px 0 14px; display:flex; align-items:flex-end; justify-content:center; padding-bottom:2px; font-size:9px; color:#64748b;">Signature / <span class="bn-txt">স্বাক্ষর</span></div>
                    <div style="font-size:10.5px; line-height:1.85;">
                      <div><strong>Name:</strong> ${esc(guardianName)}${guardianRelation !== '—' ? ` (${esc(guardianRelation)})` : ''}</div>
                      <div><strong>Contact:</strong> ${esc(contactNo)}</div>
                      <div><strong>Place / Date:</strong> _________________ &nbsp; <strong>${esc(todayStr)}</strong></div>
                    </div>
                  </td>
                </tr>
              </table>
            </div>

            <!-- SECTION III: WITNESSES -->
            <div style="margin-bottom:18px;">
              <div style="${thBar} font-size:12px; padding:7px 11px; margin-bottom:0;">III. Witnesses &nbsp;/&nbsp; <span class="bn-txt" style="text-transform:none; letter-spacing:0; font-size:12px;">সাক্ষীগণ</span></div>
              <table style="width:100%; border-collapse:collapse; border:1px solid #cbd5e1; border-top:none; font-size:10.6px;">
                <tr>
                  <td style="width:50%; padding:13px 14px; border-right:1px solid #cbd5e1; vertical-align:top; line-height:2.1;">
                    <div style="font-weight:800; color:#134e7a; margin-bottom:6px; font-size:11px;">Witness 1 / <span class="bn-txt">সাক্ষী ১</span></div>
                    <div>Signature: ______________________________</div>
                    <div>Full Name: _____________________________</div>
                    <div>Phone / Rel.: ___________________________</div>
                  </td>
                  <td style="width:50%; padding:13px 14px; vertical-align:top; line-height:2.1;">
                    <div style="font-weight:800; color:#134e7a; margin-bottom:6px; font-size:11px;">Witness 2 / <span class="bn-txt">সাক্ষী ২</span></div>
                    <div>Signature: ______________________________</div>
                    <div>Full Name: _____________________________</div>
                    <div>Phone / Rel.: ___________________________</div>
                  </td>
                </tr>
              </table>
            </div>

            <!-- SECTION IV: FOR OFFICIAL USE & INSTITUTIONAL APPROVAL -->
            <div>
              <div style="${thBar} font-size:12px; padding:7px 11px; margin-bottom:0;">IV. For Official Use &amp; Institutional Approval &nbsp;/&nbsp; <span class="bn-txt" style="text-transform:none; letter-spacing:0; font-size:12px;">দাপ্তরিক ব্যবহার ও প্রাতিষ্ঠানিক অনুমোদনের জন্য</span></div>
              <div style="border:1px solid #cbd5e1; border-top:none; padding:14px 15px; background:#f8fafc;">
                <div style="display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; font-size:10px; color:#334155; border-bottom:1px dashed #cbd5e1; padding-bottom:10px; margin-bottom:16px;">
                  ${tickBox(isApproved, 'Admission Form Verified')}
                  ${tickBox(isApproved && uploadedDocCount > 0, 'Original Documents Checked')}
                  ${tickBox(isFeeCleared, 'Fee / Transfer Cleared')}
                  ${tickBox(hasHostel, 'Hostel Seat Allotted')}
                  ${tickBox(Boolean(c.portalIssued || extra.portalIssued), 'Portal Issued')}
                </div>
                <table style="width:100%; border-collapse:collapse; font-size:10.5px;">
                  <tr>
                    <td style="width:38%; vertical-align:bottom; padding-right:10px;">
                      <div style="height:66px; border-bottom:1px solid #475569; margin-bottom:6px;"></div>
                      <div style="font-weight:800; color:#0b2239;">ADMISSION OFFICER / CLERK</div>
                      <div class="bn-txt" style="font-size:9.8px; color:#475569;">ভর্তি কর্মকর্তা / করণিক</div>
                      <div style="color:#475569; margin-top:5px;">Date: ___________________</div>
                    </td>
                    <td style="width:24%; text-align:center; vertical-align:middle;">
                      <div style="display:inline-flex; width:92px; height:92px; border:1.5px dashed #94a3b8; border-radius:50%; align-items:center; justify-content:center; flex-direction:column; color:#64748b; font-size:8px; font-weight:700; text-align:center; line-height:1.3;">
                        <span>OFFICIAL<br>SEAL</span>
                        <span class="bn-txt" style="margin-top:2px; font-weight:600;">দাপ্তরিক<br>সিলমোহর</span>
                      </div>
                    </td>
                    <td style="width:38%; vertical-align:bottom; padding-left:10px; text-align:right;">
                      <div style="height:66px; border-bottom:1px solid #0b2239; margin-bottom:6px;"></div>
                      <div style="font-weight:800; color:#0b2239;">PRINCIPAL'S SIGNATURE &amp; SEAL</div>
                      <div class="bn-txt" style="font-size:9.8px; color:#475569;">অধ্যক্ষের স্বাক্ষর ও সিলমোহর</div>
                      <div style="font-weight:700; color:#134e7a; margin-top:2px;">${esc(principalName)} &bull; ${esc(principalCampus)}</div>
                      <div style="color:#475569; margin-top:3px;">Date: ___________________</div>
                    </td>
                  </tr>
                </table>
              </div>
            </div>
          </div>
          ${renderPdfMiniFooter({ refNo: regId, note: 'Page 4 of 5 • TGCIS | Signatures, Witnesses & Official Approval • Parent Copy on Page 5', marginTop: '18px' })}
        </div>
      </div>

      <!-- PAGE 5: PARENT COPY — STUDENT ADMISSION RECORD (TO KEEP SAFELY) -->
      ${this._buildParentCopyHtml(c, {
        cm, studentName, regId, dobStr, bloodGroup, genderVal, categoryVal, isOrphan, residentialVal,
        aadhaarVal, emailVal, levelVal, classVal, fatherName, motherName, guardianName, guardianRelation,
        contactNo, altPhone, waDisplay, fullAddressStr, prevSchool, prevMadrassa, bankAcNo, bankIfsc,
        bankName, bankBranch, todayStr, principalName, principalCampus, docChecks, isApproved, isFeeCleared,
        pageNote: 'Page 5 of 5 • Parent Copy — To Be Kept Safely by Parent / অভিভাবকের কপি',
        pageBreakBefore: true
      })}`;
    exportPdf(`Admission Form, Undertaking & Parent Copy — ${studentName}`, html, {
      filename: `Admission_Undertaking_${regId}_${studentName.replace(/\s+/g, '_')}`,
      category: 'ADM',
      showHeader: false,
      showFooter: false,
      loadBengali: true
    });
  }

  static _extractPrintCtx(c) {
    const extra = c.extraData || {};
    const cm = this._campusMeta(c);
    const docs = c.documents || {};
    const upVal = (v) => (v && String(v).trim()) ? String(v).trim().toUpperCase() : '—';
    const rawVal = (v) => (v && String(v).trim()) ? String(v).trim() : '—';

    const studentName = upVal(c.fullName || '');
    const regId = c.admissionNo || c.registrationNo || '—';
    const dobVal = extra.dob || c.dob || '';
    const dobStr = dobVal ? formatDateDDMMYYYY(dobVal) : '—';
    const bloodGroup = rawVal(extra.bloodGroup || c.bloodGroup);
    const genderVal = upVal(c.gender || 'MALE');
    const aadhaarVal = rawVal(extra.aadhaar || c.aadhaar);
    const emailVal = rawVal(extra.email || c.email);
    const levelVal = rawVal(extra.level || c.level);
    const classVal = rawVal(extra.schoolClass || c.classGrade);
    const categoryVal = upVal(extra.category || c.category || 'GENERAL');
    const isOrphan = Boolean(extra.isOrphan || c.isOrphan || categoryVal === 'ORPHAN');
    const residentialVal = rawVal(extra.residentialStatus || c.residentialStatus || 'Hosteller (Boys)');
    const fatherName = upVal(extra.fatherName || c.fatherName || extra.parentName || c.parentName);
    const motherName = upVal(extra.motherName || c.motherName);
    const guardianName = upVal(extra.parentName || c.parentName || extra.guardianName || c.guardianName || fatherName);
    const guardianRelation = rawVal(extra.guardianRelation || c.guardianRelation);
    const contactNo = rawVal(extra.parentPhone || c.parentPhone);
    const altPhone = rawVal(extra.altPhone || c.altPhone);
    const waRaw = extra.whatsappPhone || c.whatsappPhone || ((extra.whatsappSame !== false && c.whatsappSame !== false) ? (extra.parentPhone || c.parentPhone) : '');
    const whatsappNo = rawVal(waRaw);
    const waDisplay = whatsappNo === '—' ? '—' : ((whatsappNo === contactNo && contactNo !== '—') ? `${whatsappNo} (Same as Primary)` : whatsappNo);
    const addressLine = upVal(extra.address || c.address);
    const districtVal = upVal(extra.district || c.district);
    const stateVal = upVal(extra.state || c.state);
    const pinVal = rawVal(extra.pinCode || c.pinCode || extra.pin || c.pin);
    const fullAddressStr = [
      addressLine !== '—' ? addressLine : '',
      districtVal !== '—' ? districtVal : '',
      stateVal !== '—' ? stateVal : '',
      pinVal !== '—' ? `PIN: ${pinVal}` : ''
    ].filter(Boolean).join(', ') || '—';
    const prevSchool = upVal(extra.previousSchool || c.previousSchool);
    const prevMadrassa = upVal(extra.previousMadrassa || c.previousMadrassa);
    const bankAcNo = rawVal(extra.bankAccountNo || c.bankAccountNo);
    const bankIfsc = upVal(extra.bankIfsc || c.bankIfsc);
    const bankName = upVal(extra.bankName || c.bankName);
    const bankBranch = upVal(extra.bankBranch || c.bankBranch);
    const todayStr = formatDateDDMMYYYY(new Date());
    const principalName = cm.isChoumini ? 'MURSHID ALIMI' : 'NASEEB NURANI';
    const principalCampus = cm.isChoumini ? 'TGCIS Choumini' : 'TGCIS-MAJHIKHANDA';

    const docAliases = {
      aadhaar: ['aadhaar', 'aadhaarDoc', 'aadhar', 'aadhaarCard'],
      birthCert: ['birthCert', 'birthCertificate', 'birth_cert'],
      tc: ['tc', 'transferCertificate', 'transferCert', 'schoolTc'],
      other: ['other', 'marksheet', 'otherDoc', 'previousMarksheet']
    };
    const isDocUploaded = (slotKey) => {
      const keys = docAliases[slotKey] || [slotKey];
      return keys.some((k) => {
        const entry = docs[k];
        if (!entry) return false;
        if (typeof entry === 'string') return entry.trim().length > 0;
        return Boolean(entry.url || entry.dataUrl || entry.fileId || entry.driveUrl || entry.path);
      });
    };
    const tickBox = (checked, label) => `
      <span style="display:inline-flex; align-items:center; gap:5px; white-space:nowrap; margin-right:10px; margin-bottom:2px; font-weight:${checked ? '700' : '500'}; color:${checked ? '#0b2239' : '#475569'};">
        <span style="display:inline-block; width:13px; height:13px; flex-shrink:0; border:1.5px solid ${checked ? '#1A659F' : '#64748b'}; border-radius:2.5px; background:${checked ? '#1A659F' : '#ffffff'}; position:relative; vertical-align:middle; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          ${checked ? '<svg viewBox="0 0 12 12" width="10" height="10" style="position:absolute; top:0; left:0; width:10px; height:10px;" fill="none"><path d="M2.2 6.2L4.8 8.8L9.8 3.2" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}
        </span>
        <span>${esc(label)}</span>
      </span>`;
    const uploadedDocCount = DOC_SLOTS.filter((s) => isDocUploaded(s.key)).length;
    const docChecks = `${DOC_SLOTS.map((s) => tickBox(isDocUploaded(s.key), s.label)).join('')} <span style="display:inline-block; padding:1px 7px; border-radius:999px; font-size:9px; font-weight:800; background:${uploadedDocCount > 0 ? '#dcfce7' : '#f1f5f9'}; color:${uploadedDocCount > 0 ? '#166534' : '#64748b'}; border:1px solid ${uploadedDocCount > 0 ? '#86efac' : '#cbd5e1'}; -webkit-print-color-adjust:exact; print-color-adjust:exact;">${uploadedDocCount}/${DOC_SLOTS.length} Uploaded</span>`;
    const isApproved = c.pipelineStage === 'approved' || c.enrollmentStatus === 'enrolled';
    const isFeeCleared = cm.isTransfer || Number(c.feePaid || 0) > 0;

    return {
      cm, studentName, regId, dobStr, bloodGroup, genderVal, categoryVal, isOrphan, residentialVal,
      aadhaarVal, emailVal, levelVal, classVal, fatherName, motherName, guardianName, guardianRelation,
      contactNo, altPhone, waDisplay, fullAddressStr, prevSchool, prevMadrassa, bankAcNo, bankIfsc,
      bankName, bankBranch, todayStr, principalName, principalCampus, docChecks, isApproved, isFeeCleared
    };
  }

  static _buildParentCopyHtml(c, ctx) {
    const {
      cm, studentName, regId, dobStr, bloodGroup, genderVal, categoryVal, isOrphan, residentialVal,
      aadhaarVal, emailVal, levelVal, classVal, fatherName, motherName, guardianName, guardianRelation,
      contactNo, altPhone, waDisplay, fullAddressStr, prevSchool, prevMadrassa, bankAcNo, bankIfsc,
      bankName, bankBranch, todayStr, principalName, principalCampus, docChecks, isApproved, isFeeCleared,
      pageNote = 'Parent Copy — To Be Kept Safely by Parent / অভিভাবকের কপি',
      pageBreakBefore = false
    } = ctx;

    const cleanReg = String(regId || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const tdL = 'background:#f8fafc; font-weight:700; color:#334155; border:1px solid #cbd5e1; padding:5px 7px; font-size:9.8px;';
    const tdV = 'color:#0f172a; border:1px solid #cbd5e1; padding:5px 7px; font-size:10.4px;';
    const thS = 'background:#0b2239; color:#ffffff; text-align:left; font-size:10px; font-weight:700; letter-spacing:0.04em; padding:5px 8px; border:1px solid #0b2239; text-transform:uppercase;';
    const statusLabel = isApproved ? 'ENROLLED / ADMITTED' : (isFeeCleared ? 'PROVISIONALLY ADMITTED' : 'PENDING VERIFICATION');
    const feeText = cm.isTransfer
      ? 'WAIVED (₹0 — Choumini → Main Transfer) • Monthly Fee Applicable'
      : (Number(c.feePaid || 0) > 0
        ? `${fmtInr(c.feePaid || 0)} PAID (Receipt: ${esc(c.receiptNo || '—')} • Mode: ${esc(c.feeMode || '—')})`
        : 'Pending / Recorded at Office');

    return `
      <div style="position:relative; overflow:hidden; ${pageBreakBefore ? 'page-break-before:always;' : ''} font-family:'Anek Malayalam','Noto Sans Bengali',system-ui,sans-serif; color:#0f172a; background:#ffffff; padding:2px 2px 4px;">
        ${renderPdfWatermarkImg(0.035, 300)}
        <div style="position:relative; z-index:1;">
          ${renderPdfBrandHeader({
            logoSize: 60,
            compact: true,
            rightHtml: `<div style="width:104px; height:128px; border:1.5px solid #0b2239; border-radius:4px; display:flex; align-items:center; justify-content:center; overflow:hidden; font-size:9px; font-weight:700; color:#64748b; text-align:center; line-height:1.35; background:#f8fafc;">${c.photoDataUrl ? `<img src="${esc(c.photoDataUrl)}" style="width:100%;height:100%;object-fit:cover;">` : 'STUDENT<br>PHOTO'}</div>`,
            docTitle: 'Student Admission Record — Parent Copy',
            docSubtitle: `Please keep this official record safely • এই কপিটি যত্নসহকারে সংরক্ষণ করুন`
          })}

          <!-- PARENT COPY BADGE + HIGHLIGHTED REG ID BAR -->
          <div style="display:flex; align-items:stretch; justify-content:space-between; gap:10px; background:#eef5fa; border:1.5px solid #1A659F; border-radius:6px; padding:9px 12px; margin-bottom:10px; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
            <div style="flex:1;">
              <div style="display:inline-block; background:#0b2239; color:#ffffff; font-size:8.6px; font-weight:800; letter-spacing:0.06em; padding:2px 8px; border-radius:999px; text-transform:uppercase; margin-bottom:4px; -webkit-print-color-adjust:exact; print-color-adjust:exact;">PARENT COPY &bull; <span class="bn-txt" style="text-transform:none;">অভিভাবকের কপি</span></div>
              <div style="font-size:15px; font-weight:900; color:#0b2239; line-height:1.2;">${esc(studentName)}</div>
              <div style="font-size:9.8px; color:#334155; margin-top:2px;"><strong>${esc(cm.label)}</strong> &bull; ${esc(levelVal)} / ${esc(classVal)} &bull; ${esc(residentialVal)}</div>
            </div>
            <div style="text-align:right; border-left:1.5px solid #bfdbfe; padding-left:12px; display:flex; flex-direction:column; justify-content:center; flex-shrink:0;">
              <div style="font-size:8.4px; font-weight:800; color:#475569; text-transform:uppercase; letter-spacing:0.05em;">Registration No. / <span class="bn-txt">রেজি. নং</span></div>
              <div style="font-size:19px; font-weight:900; color:#1A659F; letter-spacing:0.03em; line-height:1.15;">${esc(regId)}</div>
              <div style="font-size:8.5px; font-weight:800; color:${isApproved ? '#166534' : '#0b2239'}; margin-top:2px;">${esc(statusLabel)} &bull; ${esc(todayStr)}</div>
            </div>
          </div>

          <!-- STUDENT & GUARDIAN SUMMARY -->
          <table style="width:100%; border-collapse:collapse; margin-bottom:9px;">
            <tr><th colspan="4" style="${thS}">Student, Family &amp; Contact Summary / <span class="bn-txt" style="text-transform:none; letter-spacing:0;">শিক্ষার্থী ও অভিভাবকের তথ্য</span></th></tr>
            <tr>
              <td style="width:20%; ${tdL}">Date of Birth</td>
              <td style="width:30%; ${tdV}">${esc(dobStr)}</td>
              <td style="width:20%; ${tdL}">Blood / Gender</td>
              <td style="width:30%; ${tdV}"><strong>${esc(bloodGroup)}</strong> / ${esc(genderVal)}</td>
            </tr>
            <tr>
              <td style="${tdL}">Category / Orphan</td>
              <td style="${tdV}">${esc(categoryVal)}${isOrphan ? ' • <strong>ORPHAN</strong>' : ''}</td>
              <td style="${tdL}">Aadhaar Number</td>
              <td style="${tdV} font-weight:700;">${esc(aadhaarVal)}</td>
            </tr>
            <tr>
              <td style="${tdL}">Father's Name</td>
              <td style="${tdV} font-weight:700;">${esc(fatherName)}</td>
              <td style="${tdL}">Mother's Name</td>
              <td style="${tdV} font-weight:700;">${esc(motherName)}</td>
            </tr>
            <tr>
              <td style="${tdL}">Guardian &amp; Relation</td>
              <td style="${tdV}">${esc(guardianName)}${guardianRelation !== '—' ? ` (${esc(guardianRelation)})` : ''}</td>
              <td style="${tdL}">Student Email</td>
              <td style="${tdV}">${esc(emailVal)}</td>
            </tr>
            <tr>
              <td style="${tdL}">Primary / Alt Phone</td>
              <td style="${tdV} font-weight:700;">${esc(contactNo)}${altPhone !== '—' ? ` / ${esc(altPhone)}` : ''}</td>
              <td style="${tdL}">WhatsApp Number</td>
              <td style="${tdV} font-weight:700;">${esc(waDisplay)}</td>
            </tr>
            <tr>
              <td style="${tdL}">Permanent Address</td>
              <td colspan="3" style="${tdV}">${esc(fullAddressStr)}</td>
            </tr>
            <tr>
              <td style="${tdL}">Previous School</td>
              <td style="${tdV}">${esc(prevSchool)}</td>
              <td style="${tdL}">Previous Madrassa</td>
              <td style="${tdV}">${esc(prevMadrassa)}</td>
            </tr>
            <tr>
              <td style="${tdL}">Bank Details</td>
              <td colspan="3" style="${tdV}">A/C: <strong>${esc(bankAcNo)}</strong> &nbsp;|&nbsp; IFSC: <strong>${esc(bankIfsc)}</strong> &nbsp;|&nbsp; Bank: ${esc(bankName)}${bankBranch !== '—' ? ` (${esc(bankBranch)})` : ''}</td>
            </tr>
            <tr>
              <td style="${tdL}">Documents Received</td>
              <td colspan="3" style="${tdV} line-height:1.55;">${docChecks}</td>
            </tr>
            <tr>
              <td style="${tdL}">Admission Fee Status</td>
              <td colspan="3" style="${tdV} font-weight:700;">${feeText}</td>
            </tr>
          </table>

          <!-- PORTAL ACCESS CARD -->
          <div style="border:1px solid #bfdbfe; border-left:4px solid #1A659F; border-radius:5px; padding:8px 11px; background:#f8fbff; margin-bottom:9px; font-size:9.8px; line-height:1.45; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
            <div style="font-weight:800; color:#0b2239; margin-bottom:2px;">Online Parent &amp; Student Portals / <span class="bn-txt">অনলাইন অভিভাবক ও শিক্ষার্থী পোর্টাল</span></div>
            <div>
              <strong>Parent Portal:</strong> <span>/parent</span> (Username: <strong>${esc(cleanReg ? `par.${cleanReg}` : 'Issued by Office')}</strong>) &nbsp;&bull;&nbsp;
              <strong>Student Portal:</strong> <span>/student</span> (Username: <strong>${esc(cleanReg ? `stu.${cleanReg}` : 'Issued by Office')}</strong>)
            </div>
            <div style="font-size:8.8px; color:#475569; margin-top:2px;">Login password is issued separately by the Admission Office for security. Keep your Registration No. (<strong>${esc(regId)}</strong>) ready for all fees, leave requests, hall tickets &amp; enquiries.</div>
          </div>

          <!-- QUICK RULES REMINDER (ENGLISH + BANGLA) -->
          <table style="width:100%; border-collapse:collapse; margin-bottom:10px;">
            <tr><th colspan="2" style="${thS}">Important Reminders for Parents / <span class="bn-txt" style="text-transform:none; letter-spacing:0;">অভিভাবকদের জন্য গুরুত্বপূর্ণ নির্দেশনা</span></th></tr>
            <tr>
              <td style="width:50%; border:1px solid #cbd5e1; padding:7px 9px; font-size:9.1px; line-height:1.45; vertical-align:top; background:#ffffff;">
                &bull; <strong>Fees:</strong> Monthly ₹1,000; Exam ₹50/exam; >80% semester score = 100% next semester fee scholarship.<br>
                &bull; <strong>Leave:</strong> Max 4 occasions / 44 days per year. Written application <strong>48 hrs in advance</strong>.<br>
                &bull; <strong>Calls &amp; Visits:</strong> 1 weekly call (up to 7 min), 2:00 PM – Maghrib via office number. Friday visits (inform Thursday).
              </td>
              <td class="bn-txt" style="width:50%; border:1px solid #cbd5e1; padding:7px 9px; font-size:9.4px; line-height:1.54; vertical-align:top; background:#ffffff;">
                &bull; <strong>ফি:</strong> মাসিক ₹১,০০০; পরীক্ষা ₹৫০/পরীক্ষা; ৮০%-এর বেশি নম্বরে পরবর্তী সেমিস্টারে ১০০% বৃত্তি।<br>
                &bull; <strong>ছুটি:</strong> বছরে সর্বোচ্চ ৪ বার / ৪৪ দিন। পরিকল্পিত ছুটির জন্য <strong>৪৮ ঘণ্টা আগে</strong> লিখিত আবেদন।<br>
                &bull; <strong>কল ও সাক্ষাৎ:</strong> সপ্তাহে ১ বার (৭ মিনিট), দুপুর ২টা–মাগরিব অফিস নম্বরে। শুক্রবার সাক্ষাৎ (বৃহস্পতিবার জানিয়ে)।
              </td>
            </tr>
          </table>

          <!-- AUTHORISED SIGNATURES -->
          <table style="width:100%; border-collapse:collapse; margin-top:16px; font-size:9.8px;">
            <tr>
              <td style="width:38%; vertical-align:bottom;">
                <div style="height:44px; border-bottom:1px solid #475569; margin-bottom:4px;"></div>
                <div style="font-weight:800; color:#0b2239;">ADMISSION OFFICE / ISSUED BY</div>
                <div style="font-size:8.8px; color:#475569;">Date: <strong>${esc(todayStr)}</strong> &bull; Ref: <strong>${esc(regId)}</strong></div>
              </td>
              <td style="width:24%; text-align:center; vertical-align:middle;">
                <div style="display:inline-flex; width:74px; height:74px; border:1.5px dashed #94a3b8; border-radius:50%; align-items:center; justify-content:center; flex-direction:column; color:#64748b; font-size:7px; font-weight:700; text-align:center; line-height:1.25;">
                  <span>OFFICE<br>SEAL</span>
                  <span class="bn-txt" style="margin-top:1px;">সিলমোহর</span>
                </div>
              </td>
              <td style="width:38%; vertical-align:bottom; text-align:right;">
                <div style="height:44px; border-bottom:1px solid #0b2239; margin-bottom:4px;"></div>
                <div style="font-weight:800; color:#0b2239;">PRINCIPAL'S SIGNATURE &amp; SEAL</div>
                <div style="font-size:8.8px; font-weight:700; color:#134e7a;">${esc(principalName)} &bull; ${esc(principalCampus)}</div>
              </td>
            </tr>
          </table>
        </div>
        ${renderPdfMiniFooter({ refNo: regId, note: pageNote, marginTop: '12px' })}
      </div>`;
  }

  static printParentCopy(c) {
    const ctx = this._extractPrintCtx(c);
    const html = `
      <style>
        .bn-txt, .bn-txt * {
          font-family: 'Noto Sans Bengali', 'Nirmala UI', 'Vrinda', 'Lohit Bengali', sans-serif !important;
        }
      </style>
      ${this._buildParentCopyHtml(c, {
        ...ctx,
        pageNote: 'TGCIS | Official Parent Copy — Keep Safely / অভিভাবকের কপি',
        pageBreakBefore: false
      })}`;
    exportPdf(`Parent Copy — ${ctx.studentName}`, html, {
      filename: `Parent_Copy_${ctx.regId}_${ctx.studentName.replace(/\s+/g, '_')}`,
      category: 'ADM',
      showHeader: false,
      showFooter: false,
      loadBengali: true
    });
  }
}

export default AdmissionsEntryModule;
