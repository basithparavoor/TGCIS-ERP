/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Institutional ID Card & Smart Badge Studio
 * Fully functional CR-80 PVC & Lanyard ID Card Studio:
 * 1. Multi-Template Studio (Gold, Sapphire, Crimson, Carbon Minimal, Gold Prestige)
 * 2. Dual Orientation (Horizontal CR-80 & Vertical Lanyard with Punch Slot)
 * 3. Sides Control (Double-Sided Duplex, Front Only, Back Only)
 * 4. Smart Biometrics Integration (Contactless Chip, 13.56MHz NFC Icon, Dynamic Scannable QR & 1D Barcode)
 * 5. 1-Click Biometric & NFC Credential Enrollment per Card
 * 6. Interactive 3D Card Flip Inspection Modal
 * 7. Batch A4 Print Sheets with Exact PVC Cutting Guides
 */

import { TMS_CONFIG, formatDateDDMMYYYY } from './config.js';
import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { TMS_LOGO } from './logo.js';
import { QRCodeGenerator } from './qr-generator.js';
import { exportPdf, formatPdfFilename, nextDocumentSerial, renderPrincipalSignImg } from './export-utils.js';
import { BiometricCredentialModal } from './biometric-credential-modal.js';
import { NfcEnrollerModal } from './nfc-enroller-modal.js';

export const CARD_TEMPLATES = {
  Gold: {
    name: 'TGCIS Signature (Light Front)',
    primary: '#1A659F',
    headerGradient: 'linear-gradient(135deg, #0F3D61 0%, #1A659F 100%)',
    gradient: '#FFFFFF',
    border: '#1A659F',
    accent: '#1A659F',
    accentSoft: '#EEF5FA',
    accentText: '#134E7A',
    badgeBg: 'rgba(255,255,255,0.2)',
    backBg: 'linear-gradient(150deg, #0B2239 0%, #133A5E 100%)',
    backAccent: '#7DD3FC',
    fontColor: '#0F172A'
  },
  sapphire: {
    name: 'Royal Sapphire (Light Front)',
    primary: '#1D4ED8',
    headerGradient: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%)',
    gradient: '#FFFFFF',
    border: '#2563EB',
    accent: '#1D4ED8',
    accentSoft: '#EFF6FF',
    accentText: '#1E40AF',
    badgeBg: 'rgba(255,255,255,0.2)',
    backBg: 'linear-gradient(150deg, #0F172A 0%, #1E3A8A 100%)',
    backAccent: '#93C5FD',
    fontColor: '#0F172A'
  },
  crimson: {
    name: 'Heritage Crimson (Light Front)',
    primary: '#9F1239',
    headerGradient: 'linear-gradient(135deg, #881337 0%, #BE123C 100%)',
    gradient: '#FFFFFF',
    border: '#BE123C',
    accent: '#9F1239',
    accentSoft: '#FFF1F2',
    accentText: '#881337',
    badgeBg: 'rgba(255,255,255,0.2)',
    backBg: 'linear-gradient(150deg, #2C0B17 0%, #6D1430 100%)',
    backAccent: '#FDA4AF',
    fontColor: '#0F172A'
  },
  carbon: {
    name: 'Executive Slate (Light Front)',
    primary: '#0F172A',
    headerGradient: 'linear-gradient(135deg, #0F172A 0%, #334155 100%)',
    gradient: '#FFFFFF',
    border: '#334155',
    accent: '#0F172A',
    accentSoft: '#F1F5F9',
    accentText: '#1E293B',
    badgeBg: 'rgba(255,255,255,0.18)',
    backBg: 'linear-gradient(150deg, #090D16 0%, #1E293B 100%)',
    backAccent: '#CBD5E1',
    fontColor: '#0F172A'
  },
  gold: {
    name: 'Sky Prestige (Light Front)',
    primary: '#0284C7',
    headerGradient: 'linear-gradient(135deg, #0C4A6E 0%, #0284C7 100%)',
    gradient: '#FFFFFF',
    border: '#0284C7',
    accent: '#0369A1',
    accentSoft: '#E0F2FE',
    accentText: '#075985',
    badgeBg: 'rgba(255,255,255,0.2)',
    backBg: 'linear-gradient(150deg, #082F49 0%, #0369A1 100%)',
    backAccent: '#BAE6FD',
    fontColor: '#0F172A'
  }
};

export class IdCardsModule {
  static async render(container) {
    const esc = (v) => UIComponents.escapeHtml(v);

    const [allStudents, allStaff] = await Promise.all([
      dbService.select('students'),
      dbService.select('staff_directory')
    ]);

    this._students = (allStudents && allStudents.length) ? allStudents : [];
    this._staff = (allStaff && allStaff.length) ? allStaff : [
      { id: 'st-1', name: 'muhammad mubashir', staffId: 'FAC-2026-001', designation: 'Senior Faculty', department: 'Arabic & Moral Studies', phone: '9847123456', avatar: '/assets/avatars/std-1.png' },
      { id: 'st-2', name: 'Hafiz Tariq', staffId: 'FAC-2026-002', designation: 'Hifz Instructor', department: 'Hifz Academy', phone: '9847654321', avatar: '/assets/avatars/std-2.png' },
      { id: 'st-3', name: 'Br. Abdul Basith', staffId: 'FAC-2026-003', designation: 'Academic Council', department: 'Hostel Administration', phone: '9847998877', avatar: '/assets/avatars/std-3.png' }
    ];

    this._activeTab = this._activeTab || 'students'; // 'students' | 'staff'
    this._selectedGrade = this._selectedGrade || 'all';
    this._selectedDept = this._selectedDept || 'all';
    this._searchQuery = this._searchQuery || '';
    this._templateKey = this._templateKey || 'Gold';
    this._cardOrientation = this._cardOrientation || 'landscape'; // 'landscape' | 'portrait'
    this._cardSides = this._cardSides || 'double'; // 'double' | 'front' | 'back'
    this._showChip = this._showChip !== false;
    this._showNfc = this._showNfc !== false;
    this._showQr = this._showQr !== false;
    this._showBarcode = this._showBarcode !== false;
    this._showHolo = this._showHolo !== false;

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'ID Card & Smart Badge Studio',
          subtitle: 'Global-standard CR-80 PVC cards with Light Front, Deep Navy Back, large scannable QR, holographic seal & NFC.',
          breadcrumbs: [{ label: 'ID Cards & Badges' }],
          badge: 'TGCIS Signature CR-80',
          actionsHtml: `
            <button class="btn btn-secondary" id="btn-open-3d-showcase">
              <i data-lucide="sparkles"></i> 3D Preview
            </button>
            <button class="btn btn-secondary" id="btn-id-bulk-nfc-top" style="color:#1A659F; border-color:#93C5FD; font-weight:700;">
              <i data-lucide="radio"></i> Write Bulk NFC
            </button>
            <button class="btn btn-primary" id="btn-batch-print-id-cards">
              <i data-lucide="printer"></i> Batch CR-80 PDF
            </button>
          `
        })}

        <!-- Clean Single-Template Studio Controls Card -->
        <div class="card id-studio-controls" style="margin-bottom:18px; padding:16px 20px;">
          <!-- Row 1: Audience, Orientation & Print Sides -->
          <div class="id-studio-row" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; padding-bottom:14px; border-bottom:1px solid var(--border-color, #E2E8F0);">
            <div style="display:inline-flex; gap:6px; align-items:center;">
              <button type="button" class="btn ${this._activeTab === 'students' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="tab-id-students" style="border-radius:10px;">
                <i data-lucide="graduation-cap"></i> Students (${this._students.length})
              </button>
              <button type="button" class="btn ${this._activeTab === 'staff' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="tab-id-staff" style="border-radius:10px;">
                <i data-lucide="users"></i> Faculty &amp; Staff (${this._staff.length})
              </button>
            </div>

            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <div class="id-seg-group">
                <button type="button" class="id-seg-btn ${this._cardOrientation === 'landscape' ? 'is-active' : ''}" id="btn-orient-landscape">
                  <i data-lucide="credit-card"></i> Horizontal
                </button>
                <button type="button" class="id-seg-btn ${this._cardOrientation === 'portrait' ? 'is-active' : ''}" id="btn-orient-portrait">
                  <i data-lucide="smartphone"></i> Vertical
                </button>
              </div>
              <div class="id-seg-group">
                <button type="button" class="id-seg-btn ${this._cardSides === 'double' ? 'is-active' : ''}" id="btn-sides-double">Both Sides</button>
                <button type="button" class="id-seg-btn ${this._cardSides === 'front' ? 'is-active' : ''}" id="btn-sides-front">Front</button>
                <button type="button" class="id-seg-btn ${this._cardSides === 'back' ? 'is-active' : ''}" id="btn-sides-back">Back</button>
              </div>
            </div>
          </div>

          <!-- Row 2: Clean Smart Feature Chips -->
          <div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding-top:12px;">
            <span style="font-size:0.72rem; font-weight:800; color:var(--text-muted, #64748B); text-transform:uppercase; letter-spacing:0.05em; margin-right:4px;">Smart Elements</span>
            <label class="id-feature-chip"><input type="checkbox" id="chk-chip" ${this._showChip ? 'checked' : ''}><span>EMV Chip</span></label>
            <label class="id-feature-chip"><input type="checkbox" id="chk-nfc" ${this._showNfc ? 'checked' : ''}><span>NFC 13.56MHz</span></label>
            <label class="id-feature-chip"><input type="checkbox" id="chk-qr" ${this._showQr ? 'checked' : ''}><span>Scannable QR</span></label>
            <label class="id-feature-chip"><input type="checkbox" id="chk-barcode" ${this._showBarcode ? 'checked' : ''}><span>1D Barcode</span></label>
            <label class="id-feature-chip"><input type="checkbox" id="chk-holo" ${this._showHolo ? 'checked' : ''}><span>Hologram Seal</span></label>
          </div>
        </div>

        <!-- Search, Filter & Batch Selection Bar -->
        <div class="card" style="margin-bottom:18px; padding:12px 16px; display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div style="display:flex; align-items:center; flex-wrap:wrap; gap:10px; flex:1 1 280px;">
              <input type="text" id="id-search-input" class="form-input" placeholder="Search name, Reg ID (CIS26...), phone..." value="${esc(this._searchQuery)}" style="flex:1 1 220px; min-width:180px; max-width:340px; height:38px;">
              <div id="id-filter-container" style="display:flex; gap:8px; flex-wrap:wrap;"></div>
            </div>
            <div style="font-size:0.82rem; font-weight:700; color:var(--text-muted, #64748B);" id="lbl-id-card-count"></div>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-top:8px; border-top:1px dashed var(--border-color, #E2E8F0);">
            <div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px;">
              <button type="button" class="btn btn-secondary btn-xs" id="btn-id-sel-all"><i data-lucide="check-square" style="width:13px;"></i> Select All</button>
              <button type="button" class="btn btn-secondary btn-xs" id="btn-id-sel-clear">Clear</button>
              <span class="badge badge-info" id="lbl-id-sel-count" style="font-size:0.72rem; font-weight:800;">0 Selected</span>
              <span style="font-size:0.72rem; color:var(--text-muted, #64748B); font-weight:600;">Exact ISO CR-80: ${this._cardOrientation === 'portrait' ? '53.98 × 85.6 mm' : '85.6 × 53.98 mm'}</span>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-xs" id="btn-id-batch-write-nfc" style="color:#1A659F; border-color:#93C5FD; font-weight:700; padding:6px 12px; border-radius:8px;">
                <i data-lucide="radio" style="width:13px;"></i> Write Bulk NFC
              </button>
              <button type="button" class="btn btn-primary btn-xs" id="btn-id-batch-selected-pdf" style="background:#1A659F; border:none; font-weight:700; padding:6px 12px; border-radius:8px;">
                <i data-lucide="file-down" style="width:13px;"></i> Export Batch CR-80 PDF
              </button>
            </div>
          </div>
        </div>

        <!-- Printable ID Cards Canvas Area -->
        <div id="id-cards-print-area">
          <div id="id-cards-grid" class="id-cards-grid">
            <!-- Injected Cards -->
          </div>
        </div>
      </div>
    `;

    this.renderToolbarFilters(container);
    this.renderCardsGrid(container);
    this.bindEvents(container);
    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Generate crisp vector 1D barcode SVG                               */
  /* ------------------------------------------------------------------ */
  static renderBarcodeSvg(code, width = 140, height = 24) {
    const clean = (code || 'TPS-2026-001').toUpperCase().replace(/[^A-Z0-9-]/g, '');
    let bars = '110101100';
    for (let i = 0; i < clean.length; i++) {
      const val = clean.charCodeAt(i);
      const pattern = (val % 2 === 0) ? '1011010011' : '1100101011';
      bars += pattern;
    }
    bars += '11010110011';

    let rects = '';
    const barW = (width / bars.length).toFixed(2);
    for (let i = 0; i < bars.length; i++) {
      if (bars[i] === '1') {
        rects += `<rect x="${(i * barW).toFixed(1)}" y="0" width="${barW}" height="${height}" fill="#0F172A" />`;
      }
    }
    return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block; margin:0 auto;">${rects}</svg>`;
  }

  /* ------------------------------------------------------------------ */
  /* Render Toolbar Filters                                              */
  /* ------------------------------------------------------------------ */
  static renderToolbarFilters(container) {
    const filterBox = container.querySelector('#id-filter-container');
    if (!filterBox) return;

    if (this._activeTab === 'students') {
      const levels = [...new Set(this._students.map(s => s.level || s.grade).filter(Boolean))].sort();
      filterBox.innerHTML = `
        <select class="form-select" id="filter-id-grade" style="min-width:150px;">
          <option value="all">All Levels / Classes</option>
          ${levels.map(g => `<option value="${g}" ${this._selectedGrade === g ? 'selected' : ''}>${g}</option>`).join('')}
        </select>
      `;
    } else {
      const depts = [...new Set(this._staff.map(s => s.department).filter(Boolean))].sort();
      filterBox.innerHTML = `
        <select class="form-select" id="filter-id-dept" style="min-width:150px;">
          <option value="all">All Departments</option>
          ${depts.map(d => `<option value="${d}" ${this._selectedDept === d ? 'selected' : ''}>${d}</option>`).join('')}
        </select>
      `;
    }

    filterBox.querySelector('#filter-id-grade')?.addEventListener('change', (e) => {
      this._selectedGrade = e.target.value;
      this.renderCardsGrid(container);
    });

    filterBox.querySelector('#filter-id-dept')?.addEventListener('change', (e) => {
      this._selectedDept = e.target.value;
      this.renderCardsGrid(container);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Render Cards Grid                                                  */
  /* ------------------------------------------------------------------ */
  static renderCardsGrid(container) {
    const grid = container.querySelector('#id-cards-grid');
    if (!grid) return;
    const countLabel = container.querySelector('#lbl-id-card-count');

    let list = this._activeTab === 'students' ? this._students : this._staff;

    // Apply Filter
    if (this._activeTab === 'students' && this._selectedGrade !== 'all') {
      list = list.filter(s => (s.level === this._selectedGrade || s.grade === this._selectedGrade));
    } else if (this._activeTab === 'staff' && this._selectedDept !== 'all') {
      list = list.filter(st => st.department === this._selectedDept);
    }

    // Apply Search
    if (this._searchQuery) {
      const q = this._searchQuery.toLowerCase();
      list = list.filter(item => {
        const name = (item.fullName || item.name || '').toLowerCase();
        const idNo = (item.admissionNo || item.staffId || item.id || '').toLowerCase();
        return name.includes(q) || idNo.includes(q);
      });
    }

    if (countLabel) {
      countLabel.innerHTML = `Showing <strong>${list.length}</strong> official PVC smart badges`;
    }

    if (!list.length) {
      grid.innerHTML = `<div style="padding:48px 24px; text-align:center; width:100%; color:#94A3B8; background:#FFFFFF; border:1.5px dashed #CBD5E1; border-radius:16px;">No records match the current filter or search criteria.</div>`;
      return;
    }

    grid.innerHTML = list.map((item, idx) => {
      return this.renderCardContainerHtml(item, idx, this._activeTab === 'students');
    }).join('');

    // Render Large, High-Contrast, Instantly Scannable QR Codes (short payload = fat modules)
    if (this._showQr) {
      const qrSize = this._cardOrientation === 'portrait' ? 98 : 80;
      list.forEach((item, idx) => {
        const qrEl = grid.querySelector(`#qr-badge-${idx}`);
        if (qrEl) {
          const id = item.admissionNo || item.staffId || item.id;
          QRCodeGenerator.render(qrEl, `TGCIS:${id}`, { width: qrSize, height: qrSize });
        }
      });
    }

    this._visibleList = list;
    if (!this._selectedCardIds) this._selectedCardIds = new Set();
    const syncSelBadge = () => {
      const el = container.querySelector('#lbl-id-sel-count');
      if (el) el.textContent = `${this._selectedCardIds.size} Selected`;
      const btn = container.querySelector('#btn-id-batch-selected-pdf');
      if (btn) btn.innerHTML = `<i data-lucide="file-down" style="width:13px;"></i> ${this._selectedCardIds.size ? `Export Selected (${this._selectedCardIds.size})` : 'Export Batch CR-80 PDF'}`;
      UIComponents.refreshIcons();
    };
    syncSelBadge();

    grid.querySelectorAll('.id-card-sel-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        if (chk.checked) this._selectedCardIds.add(chk.dataset.id);
        else this._selectedCardIds.delete(chk.dataset.id);
        syncSelBadge();
      });
    });

    grid.querySelectorAll('.btn-dl-single-card').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const targetList = this._activeTab === 'students' ? this._students : this._staff;
        const person = targetList.find(p => (p.id === id || p.admissionNo === id || p.staffId === id));
        if (person) {
          this.openExactCr80PrintWindow([person], {
            mode: 'single',
            isStudent: this._activeTab === 'students'
          });
        }
      });
    });

    // Bind Per-Card Actions
    grid.querySelectorAll('.btn-write-single-nfc').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const stu = (this._students || []).find(p => (p.id === id || p.admissionNo === id));
        if (stu) {
          NfcEnrollerModal.writeStudentCard(stu, () => this.renderCardsGrid(container));
        }
      });
    });

    grid.querySelectorAll('.btn-enroll-biometrics').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const targetList = this._activeTab === 'students' ? this._students : this._staff;
        const person = targetList.find(p => (p.id === id || p.admissionNo === id || p.staffId === id));
        if (person) {
          BiometricCredentialModal.open({
            person,
            type: this._activeTab === 'students' ? 'student' : 'staff',
            onSave: (updated) => {
              const idx = targetList.findIndex(x => x.id === person.id);
              if (idx >= 0) targetList[idx] = updated;
              this.renderCardsGrid(container);
            }
          });
        }
      });
    });

    grid.querySelectorAll('.btn-preview-flip').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const targetList = this._activeTab === 'students' ? this._students : this._staff;
        const person = targetList.find(p => (p.id === id || p.admissionNo === id || p.staffId === id));
        if (person) {
          this.open3dShowcaseModal(person, this._activeTab === 'students');
        }
      });
    });

    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Card Layout Container Builder                                      */
  /* ------------------------------------------------------------------ */
  static renderCardContainerHtml(item, idx, isStudent) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const idKey = isStudent ? (item.admissionNo || item.id) : (item.staffId || item.id);
    const name = isStudent ? (item.fullName || 'Student') : (item.name || 'Staff Member');
    const hasNfc = item.rfidCardId || item.rfid_uid || item.nfcEnabled;
    const hasFace = item.faceIdEnrolled || item.faceToken;

    const frontSide = this.renderCardSideHtml(item, idx, isStudent, 'front');
    const backSide = this.renderCardSideHtml(item, idx, isStudent, 'back');

    const isChecked = this._selectedCardIds && this._selectedCardIds.has(idKey);
    return `
      <div class="id-card-item-box" style="page-break-inside:avoid;">
        <!-- Card Top Action Bar -->
        <div class="id-card-item-head">
          <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap; min-width:0;">
            <input type="checkbox" class="id-card-sel-chk" data-id="${esc(idKey)}" ${isChecked ? 'checked' : ''} title="Select for batch PDF" style="width:15px; height:15px; accent-color:#1A659F; cursor:pointer; flex-shrink:0;">
            <span class="id-card-item-name">${esc(name)}</span>
            <span class="tms-id-badge" style="font-size:0.7rem; padding:1px 8px;">${esc(idKey)}</span>
            ${hasNfc ? '<span class="badge badge-info" style="font-size:0.65rem; padding:2px 6px;">NFC</span>' : ''}
            ${hasFace ? '<span class="badge badge-success" style="font-size:0.65rem; padding:2px 6px;">FACE ID</span>' : ''}
          </div>
          <div style="display:flex; gap:5px; flex-wrap:wrap; flex-shrink:0;">
            <button type="button" class="btn btn-secondary btn-xs btn-dl-single-card" data-id="${esc(idKey)}" title="Download Exact CR-80 Single Card PDF (Lossless)" style="color:#1A659F; border-color:#bfdbfe; font-weight:700;">
              <i data-lucide="file-down"></i> PDF
            </button>
            <button type="button" class="btn btn-secondary btn-xs btn-preview-flip" data-id="${esc(idKey)}" title="Interactive 3D Flip Card">
              <i data-lucide="refresh-cw"></i> 3D Flip
            </button>
            ${this._activeTab === 'students' ? `
              <button type="button" class="btn btn-secondary btn-xs btn-write-single-nfc" data-id="${esc(idKey)}" title="Write full student data to NFC card" style="color:#1A659F; border-color:#93C5FD; font-weight:700;">
                <i data-lucide="nfc"></i> ${hasNfc ? 'Update NFC' : 'Write NFC'}
              </button>
            ` : ''}
            <button type="button" class="btn btn-primary btn-xs btn-enroll-biometrics" data-id="${esc(idKey)}" title="Enroll NFC, Face ID & Biometrics">
              <i data-lucide="radio"></i> Biometrics
            </button>
          </div>
        </div>

        <!-- Render Card Pair (Front & Back) or Single Side -->
        <div class="pvc-id-card-pair">
          ${(this._cardSides === 'double' || this._cardSides === 'front') ? frontSide : ''}
          ${(this._cardSides === 'double' || this._cardSides === 'back') ? backSide : ''}
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Card Side Template Builder (Horizontal Landscape vs Vertical)      */
  /* ------------------------------------------------------------------ */
  static renderCardSideHtml(item, idx, isStudent, side = 'front') {
    const esc = (v) => UIComponents.escapeHtml(v);
    const tmpl = CARD_TEMPLATES[this._templateKey] || CARD_TEMPLATES.Gold;
    const isPortrait = this._cardOrientation === 'portrait';
    const isChoumini = String(item.schoolId || item.school_id || '').toLowerCase() === 'tgcis-choumini';
    const campusName = isChoumini ? 'TGCIS CHOUMINI' : TMS_CONFIG.institution.name;
    const campusSub = isChoumini ? 'Junior Campus • Thaiba Heritage, Kolkata' : 'Run by : Thaiba Heritage, Kolkata';
    const principalName = isChoumini ? 'Murshid Alimi' : 'Naseeb Nurani';

    const photo = isStudent ? (item.photo || item.avatar || '') : (item.avatar || item.photo || '');
    const idNo = isStudent ? (item.admissionNo || item.id) : (item.staffId || item.id);
    const name = isStudent ? (item.fullName || 'Student Name') : (item.name || 'Faculty Member');
    const roleText = isStudent
      ? [item.level || null, item.grade ? `Class ${item.grade}` : null].filter(Boolean).join(' • ') || 'Hosteller'
      : (item.designation || 'Faculty');
    const blood = item.bloodGroup || item.blood_group || '—';
    const dob = item.dob ? formatDateDDMMYYYY(item.dob) : '—';
    const emergencyPhone = isStudent ? (item.guardianPhone || item.parentPhone || item.phone || TMS_CONFIG.institution.contact.phone) : (item.phone || TMS_CONFIG.institution.contact.phone);

    // Executive Pro styling automatically differentiates Faculty/Staff from Students
    const headerGrad = isStudent ? tmpl.headerGradient : 'linear-gradient(135deg, #0B1220 0%, #1E3A5F 100%)';
    const accentHex = isStudent ? tmpl.accent : '#0F3D61';
    const accentSoftHex = isStudent ? tmpl.accentSoft : '#F1F5F9';
    const accentTextHex = isStudent ? tmpl.accentText : '#0F172A';
    const backGrad = isStudent ? tmpl.backBg : 'linear-gradient(150deg, #060E18 0%, #0F233A 100%)';
    const roleChipLabel = isStudent ? 'STUDENT' : (String(item.role || '').toUpperCase() === 'PRINCIPAL' ? 'PRINCIPAL' : 'FACULTY');
    const deptText = item.department || 'Academic Faculty';
    const campusShort = isChoumini ? 'Choumini (Junior)' : 'Majhikhanda (Main)';

    // Exact CR-80 proportions: Landscape (336×212px) | Portrait (220×348px)
    const cardWidth = isPortrait ? '220px' : '336px';
    const cardHeight = isPortrait ? '348px' : '212px';
    const qrBoxSize = isPortrait ? 110 : 90;

    if (side === 'front') {
      return `
        <div class="pvc-card-side" style="width:${cardWidth}; height:${cardHeight}; border-radius:14px; background:#FFFFFF; color:#0F172A; border:1.5px solid ${isStudent ? '#CBD5E1' : '#94A3B8'}; position:relative; overflow:hidden; box-shadow:0 8px 24px rgba(15,23,42,0.12); box-sizing:border-box; display:flex; flex-direction:column; justify-content:space-between; font-family:'Anek Malayalam', system-ui, -apple-system, sans-serif;">
          <!-- Subtle diagonal security accent -->
          <div style="position:absolute; right:-42px; bottom:-42px; width:136px; height:136px; border-radius:50%; background:${accentSoftHex}; pointer-events:none; opacity:0.9;"></div>
          <div style="position:absolute; left:-30px; bottom:-36px; width:96px; height:96px; border-radius:50%; border:12px solid ${accentSoftHex}; pointer-events:none; opacity:0.7;"></div>

          <!-- Premium Brand Header Band -->
          <div style="background:${headerGrad}; color:#FFFFFF; padding:${isPortrait ? '10px 10px 9px' : '8px 12px'}; display:flex; align-items:center; gap:8px; position:relative; z-index:2; ${isStudent ? '' : 'border-bottom:2px solid #7DD3FC;'}">
            <div style="width:${isPortrait ? '28px' : '32px'}; height:${isPortrait ? '28px' : '32px'}; border-radius:8px; background:#FFFFFF; padding:2px; display:flex; align-items:center; justify-content:center; flex-shrink:0; box-shadow:0 2px 6px rgba(0,0,0,0.18);">
              ${TMS_LOGO.emblemSvg(isPortrait ? 22 : 26)}
            </div>
            <div style="flex:1; min-width:0; line-height:1.15;">
              <div style="font-size:${isPortrait ? '8.5px' : '9.5px'}; font-weight:800; letter-spacing:0.03em; text-transform:uppercase; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${esc(campusName)}
              </div>
              <div style="font-size:6.8px; color:rgba(255,255,255,0.82); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${esc(isStudent ? campusSub : `${deptText} • ${campusShort}`)}
              </div>
            </div>
            <span style="font-size:6.5px; background:${isStudent ? tmpl.badgeBg : 'rgba(125,211,252,0.18)'}; color:${isStudent ? '#FFFFFF' : '#BAE6FD'}; border:1px solid ${isStudent ? 'rgba(255,255,255,0.35)' : 'rgba(125,211,252,0.55)'}; padding:2px 6px; border-radius:999px; font-weight:800; letter-spacing:0.05em; flex-shrink:0;">
              ${roleChipLabel}
            </span>
          </div>

          <!-- Clean Light-Theme Body -->
          <div style="flex:1; display:flex; ${isPortrait ? 'flex-direction:column; align-items:center; justify-content:center; padding:10px 12px 6px;' : 'flex-direction:row; align-items:center; padding:10px 12px 6px;'} gap:${isPortrait ? '8px' : '12px'}; position:relative; z-index:2;">
            <!-- Portrait Photo Frame -->
            <div style="position:relative; flex-shrink:0;">
              <div style="width:${isPortrait ? '90px' : '76px'}; height:${isPortrait ? '110px' : '94px'}; border:2px solid ${accentHex}; border-radius:${isStudent ? '10px' : '12px'}; overflow:hidden; background:#F1F5F9; display:flex; align-items:center; justify-content:center; box-shadow:0 4px 12px rgba(15,23,42,0.14);">
                ${photo ? `<img src="${esc(photo)}" alt="Photo" style="width:100%; height:100%; object-fit:cover; display:block;">` : `<i data-lucide="user" style="width:32px; height:32px; color:#94A3B8;"></i>`}
              </div>
              ${this._showChip && !isPortrait ? `
                <div class="smart-chip-graphic" style="position:absolute; bottom:-5px; right:-5px; width:22px; height:16px; border-radius:3px; box-shadow:0 2px 5px rgba(0,0,0,0.2);" title="Contactless Smart Chip"></div>
              ` : ''}
            </div>

            <!-- Structured Details -->
            <div style="flex:1; min-width:0; ${isPortrait ? 'text-align:center; width:100%;' : ''}">
              <div style="font-size:${isPortrait ? '13.5px' : '14px'}; font-weight:800; color:#0F172A; line-height:1.18; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${esc(name)}
              </div>
              <div style="display:inline-block; margin:3px 0 6px; padding:2px 8px; border-radius:999px; background:${accentSoftHex}; color:${accentTextHex}; font-size:7.6px; font-weight:800; letter-spacing:0.02em; ${isStudent ? '' : 'border:1px solid #CBD5E1;'}">
                ${esc(roleText)}
              </div>
              <div style="font-size:7.6px; color:#334155; display:flex; flex-direction:column; gap:3px; text-align:left; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px; padding:6px 8px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">${isStudent ? 'Reg ID' : 'Employee ID'}</span>
                  <span class="font-mono" style="color:${accentTextHex}; font-weight:800; font-size:8.6px; letter-spacing:0.02em;">${esc(idNo)}</span>
                </div>
                ${isStudent ? `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; border-top:1px dashed #E2E8F0; padding-top:2px;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">Blood / DOB</span>
                  <span><strong style="background:#FEE2E2; color:#B91C1C; padding:0 4px; border-radius:3px; font-size:7px;">${esc(blood)}</strong> <span style="font-weight:600; margin-left:3px;">${esc(dob)}</span></span>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; border-top:1px dashed #E2E8F0; padding-top:2px;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">Emergency</span>
                  <span class="font-mono" style="font-weight:700; color:#0F172A;">${esc(emergencyPhone)}</span>
                </div>
                ` : `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; border-top:1px dashed #E2E8F0; padding-top:2px;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">Department</span>
                  <span style="font-weight:700; color:#0F172A; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:110px;">${esc(deptText)}</span>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; border-top:1px dashed #E2E8F0; padding-top:2px;">
                  <span style="color:#64748B; font-weight:700; text-transform:uppercase; font-size:6.5px;">Contact / Blood</span>
                  <span><span class="font-mono" style="font-weight:700; color:#0F172A;">${esc(emergencyPhone)}</span> ${blood && blood !== '—' ? `<strong style="background:#FEE2E2; color:#B91C1C; padding:0 3px; border-radius:3px; font-size:6.5px; margin-left:2px;">${esc(blood)}</strong>` : ''}</span>
                </div>
                `}
              </div>
            </div>
          </div>

          <!-- Clean Footer Strip -->
          <div style="display:flex; justify-content:space-between; align-items:center; padding:5px 12px; border-top:1px solid #E2E8F0; background:#F8FAFC; font-size:7px; color:#475569; font-weight:700; position:relative; z-index:2;">
            <div style="display:flex; align-items:center; gap:6px;">
              ${this._showNfc ? `<span style="color:${accentHex}; font-weight:800; display:inline-flex; align-items:center; gap:2px; background:${accentSoftHex}; padding:1px 5px; border-radius:999px;"><i data-lucide="radio" style="width:9px; height:9px;"></i> NFC</span>` : ''}
              <span>Session ${esc(TMS_CONFIG.academic.currentYear)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:5px;">
              ${this._showHolo ? `<span class="tgcis-holo-seal" title="Authentic Iridescent Security Hologram"><span class="tgcis-holo-inner"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="display:inline-block;vertical-align:-2px;"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></span></span>` : ''}
              <span style="color:${accentTextHex}; text-transform:uppercase; letter-spacing:0.04em; font-size:6.5px;">${isStudent ? 'HOSTELLER PASS' : 'AUTHORIZED STAFF'}</span>
            </div>
          </div>
          <div style="height:4px; background:${headerGrad}; flex-shrink:0;"></div>
        </div>
      `;
    }

    // BACK SIDE (Executive Dark Accent + GIANT High-Contrast Ultra-Scannable QR)
    return `
      <div class="pvc-card-side" style="width:${cardWidth}; height:${cardHeight}; border-radius:14px; background:${backGrad}; color:#E2E8F0; border:1.5px solid #1E293B; position:relative; overflow:hidden; box-shadow:0 8px 24px rgba(15,23,42,0.22); padding:${isPortrait ? '11px 12px 10px' : '9px 12px'}; box-sizing:border-box; display:flex; flex-direction:column; justify-content:space-between; font-size:7px; line-height:1.3; font-family:'Anek Malayalam', system-ui, -apple-system, sans-serif;">

        <!-- Top Bar -->
        <div style="border-bottom:1px solid rgba(255,255,255,0.14); padding-bottom:4px; display:flex; justify-content:space-between; align-items:center;">
          <strong style="color:${tmpl.backAccent}; font-size:7.6px; letter-spacing:0.05em; text-transform:uppercase;">
            ${isStudent ? 'CAMPUS SMART PASS' : 'EXECUTIVE STAFF CREDENTIALS'}
          </strong>
          ${this._showHolo ? `<span class="tgcis-holo-ribbon" title="Security Hologram Foil">${isStudent ? 'AUTHENTIC • TGCIS' : 'VERIFIED FACULTY'}</span>` : ''}
        </div>

        ${isPortrait ? `
          <!-- Portrait: Huge Centered QR Code -->
          <div style="display:flex; flex-direction:column; align-items:center; gap:5px; margin:6px 0;">
            ${this._showQr ? `
              <div id="qr-badge-${idx}" style="width:${qrBoxSize}px; height:${qrBoxSize}px; background:#FFFFFF; padding:6px; border-radius:12px; display:flex; align-items:center; justify-content:center; box-shadow:0 6px 16px rgba(0,0,0,0.32);"></div>
              <div style="font-size:6.8px; letter-spacing:0.12em; color:${tmpl.backAccent}; font-weight:800; text-transform:uppercase;">SCAN TO VERIFY • ${esc(idNo)}</div>
            ` : ''}
          </div>
          <div style="background:rgba(255,255,255,0.06); padding:5px 8px; border-radius:7px; font-size:6.8px; color:#E2E8F0;">
            <div><strong>${isStudent ? 'Guardian' : 'Department'}:</strong> ${esc(item.guardianName || item.department || '—')}</div>
            <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>Address:</strong> ${esc(item.address || campusSub)}</div>
          </div>
          <ul style="list-style:disc; margin:2px 0 2px 12px; padding:0; font-size:6.3px; color:#CBD5E1;">
            <li>Must be carried inside campus at all times.</li>
            <li>If found, return to ${esc(campusName)}, Tapan, WB.</li>
          </ul>
        ` : `
          <!-- Landscape: Big Crisp QR Left + Structured Info Right -->
          <div style="display:flex; align-items:center; gap:10px; margin:4px 0; flex:1;">
            ${this._showQr ? `
              <div style="flex-shrink:0; display:flex; flex-direction:column; align-items:center; gap:3px;">
                <div id="qr-badge-${idx}" style="width:${qrBoxSize}px; height:${qrBoxSize}px; background:#FFFFFF; padding:5px; border-radius:10px; display:flex; align-items:center; justify-content:center; box-shadow:0 6px 14px rgba(0,0,0,0.32);"></div>
                <span style="font-size:6px; letter-spacing:0.1em; color:${tmpl.backAccent}; font-weight:800;">SCAN TO VERIFY</span>
              </div>
            ` : ''}
            <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:4px;">
              <div style="background:rgba(255,255,255,0.06); padding:4px 7px; border-radius:6px; font-size:6.8px; color:#E2E8F0;">
                <div><strong>${isStudent ? 'Guardian' : 'Department'}:</strong> ${esc(item.guardianName || item.department || '—')}</div>
                <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>Address:</strong> ${esc(item.address || campusSub)}</div>
              </div>
              <ul style="list-style:disc; margin:0 0 0 11px; padding:0; font-size:6.4px; color:#CBD5E1; line-height:1.3;">
                <li>Card is institutional property; wear inside campus.</li>
                <li>Valid for gate, attendance, library &amp; hostel pass.</li>
                <li>If found, return to ${esc(campusName)}, Tapan, WB.</li>
              </ul>
            </div>
          </div>
        `}

        <!-- 1D Barcode Strip -->
        ${this._showBarcode ? `
          <div style="background:#FFFFFF; border-radius:5px; padding:2px 6px; text-align:center; margin-bottom:2px;">
            ${this.renderBarcodeSvg(idNo, isPortrait ? 150 : 180, 18)}
            <div style="font-family:var(--font-mono); font-size:6px; color:#0F172A; font-weight:800; letter-spacing:0.1em;">*${esc(idNo)}*</div>
          </div>
        ` : ''}

        <!-- Helpline & Principal Signature -->
        <div style="display:flex; justify-content:space-between; align-items:flex-end; padding-top:3px; border-top:1px solid rgba(255,255,255,0.14);">
          <div style="font-size:6.3px; color:#CBD5E1;">
            Helpline: <strong>${esc(TMS_CONFIG.institution.contact.phone)}</strong>
          </div>
          <div style="text-align:center; padding-top:1px; min-width:86px;">
            ${!isChoumini ? renderPrincipalSignImg(18, 'center', true) : ''}
            <div style="border-top:1px dashed rgba(255,255,255,0.45); padding-top:1.5px;">
              <span style="font-size:6.3px; color:#FFFFFF; font-weight:700;">${esc(principalName)} · Principal</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Interactive 3D Card Flip Inspection Showcase Modal                */
  /* ------------------------------------------------------------------ */
  static open3dShowcaseModal(person, isStudent = true) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const p = person || {};
    const name = isStudent ? (p.fullName || 'Student') : (p.name || 'Staff');
    const isPortrait = this._cardOrientation === 'portrait';

    const frontHtml = this.renderCardSideHtml(p, 999, isStudent, 'front');
    const backHtml = this.renderCardSideHtml(p, 999, isStudent, 'back');

    const bodyHtml = `
      <div style="text-align:center; padding:10px 0;">
        <p style="margin:0 0 16px 0; color:#64748B; font-size:0.86rem;">
          Hover or click on the card to flip between Front and Back.
        </p>

        <!-- 3D Flip Card -->
        <div class="id-flip-card ${isPortrait ? 'vertical' : ''}" id="interactive-3d-card" style="margin:0 auto 24px;">
          <div class="id-flip-inner">
            <div class="id-flip-front">
              ${frontHtml}
            </div>
            <div class="id-flip-back">
              ${backHtml}
            </div>
          </div>
        </div>

        <div style="display:flex; justify-content:center; gap:10px;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-manual-card-flip">
            <i data-lucide="refresh-cw"></i> Flip Card 180°
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-print-single-card" style="background:#1A659F; border-color:#1A659F;">
            <i data-lucide="printer"></i> Print Individual PVC Card
          </button>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `3D Card Showcase — ${esc(name)}`,
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()" style="border-radius:12px; font-weight:700;">
          Close
        </button>
      `,
      maxWidth: '620px'
    });

    const flipCard = document.querySelector('#interactive-3d-card');
    flipCard?.addEventListener('click', () => {
      flipCard.classList.toggle('flipped');
    });

    document.querySelector('#btn-manual-card-flip')?.addEventListener('click', () => {
      flipCard?.classList.toggle('flipped');
    });

    document.querySelector('#btn-print-single-card')?.addEventListener('click', () => {
      this.openExactCr80PrintWindow([p], { mode: 'single', isStudent });
    });

    // Render Large, Ultra-Scannable QR in 3D modal
    const qrEl = document.querySelector('#qr-badge-999');
    if (qrEl) {
      const qrSize = isPortrait ? 98 : 80;
      QRCodeGenerator.render(qrEl, `TGCIS:${p.admissionNo || p.staffId || p.id}`, { width: qrSize, height: qrSize });
    }

    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* Event Bindings                                                     */
  /* ------------------------------------------------------------------ */
  static bindEvents(container) {
    // Tab Toggles
    const tabStudents = container.querySelector('#tab-id-students');
    const tabStaff = container.querySelector('#tab-id-staff');

    tabStudents?.addEventListener('click', () => {
      this._activeTab = 'students';
      tabStudents.className = 'btn btn-primary btn-sm';
      if (tabStaff) tabStaff.className = 'btn btn-secondary btn-sm';
      this.renderToolbarFilters(container);
      this.renderCardsGrid(container);
    });

    tabStaff?.addEventListener('click', () => {
      this._activeTab = 'staff';
      tabStaff.className = 'btn btn-primary btn-sm';
      if (tabStudents) tabStudents.className = 'btn btn-secondary btn-sm';
      this.renderToolbarFilters(container);
      this.renderCardsGrid(container);
    });

    // Template switcher pills
    container.querySelectorAll('.studio-template-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        container.querySelectorAll('.studio-template-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        this._templateKey = pill.dataset.template;
        this.renderCardsGrid(container);
      });
    });

    // Orientation Toggles
    container.querySelector('#btn-orient-landscape')?.addEventListener('click', () => {
      this._cardOrientation = 'landscape';
      this.render(container);
    });
    container.querySelector('#btn-orient-portrait')?.addEventListener('click', () => {
      this._cardOrientation = 'portrait';
      this.render(container);
    });

    // Sides Toggles (update active highlight + re-render cards)
    const setSides = (side) => {
      this._cardSides = side;
      container.querySelector('#btn-sides-double')?.classList.toggle('is-active', side === 'double');
      container.querySelector('#btn-sides-front')?.classList.toggle('is-active', side === 'front');
      container.querySelector('#btn-sides-back')?.classList.toggle('is-active', side === 'back');
      this.renderCardsGrid(container);
    };
    container.querySelector('#btn-sides-double')?.addEventListener('click', () => setSides('double'));
    container.querySelector('#btn-sides-front')?.addEventListener('click', () => setSides('front'));
    container.querySelector('#btn-sides-back')?.addEventListener('click', () => setSides('back'));

    // Feature Checkboxes
    const bindChk = (id, prop) => {
      container.querySelector(`#${id}`)?.addEventListener('change', (e) => {
        this[prop] = e.target.checked;
        this.renderCardsGrid(container);
      });
    };
    bindChk('chk-chip', '_showChip');
    bindChk('chk-nfc', '_showNfc');
    bindChk('chk-qr', '_showQr');
    bindChk('chk-barcode', '_showBarcode');
    bindChk('chk-holo', '_showHolo');

    // Search Input
    container.querySelector('#id-search-input')?.addEventListener('input', (e) => {
      this._searchQuery = e.target.value;
      this.renderCardsGrid(container);
    });

    // Top action: 3D Flip Showcase
    container.querySelector('#btn-open-3d-showcase')?.addEventListener('click', () => {
      const list = this._activeTab === 'students' ? this._students : this._staff;
      if (list.length) {
        this.open3dShowcaseModal(list[0], this._activeTab === 'students');
      }
    });

    // Batch select helpers
    container.querySelector('#btn-id-sel-all')?.addEventListener('click', () => {
      if (!this._selectedCardIds) this._selectedCardIds = new Set();
      (this._visibleList || []).forEach(item => {
        const idKey = this._activeTab === 'students' ? (item.admissionNo || item.id) : (item.staffId || item.id);
        this._selectedCardIds.add(idKey);
      });
      this.renderCardsGrid(container);
    });
    container.querySelector('#btn-id-sel-clear')?.addEventListener('click', () => {
      this._selectedCardIds?.clear();
      this.renderCardsGrid(container);
    });

    const launchBatchPdf = () => {
      const fullList = this._visibleList || (this._activeTab === 'students' ? this._students : this._staff);
      const sel = this._selectedCardIds || new Set();
      const target = sel.size
        ? fullList.filter(item => sel.has(this._activeTab === 'students' ? (item.admissionNo || item.id) : (item.staffId || item.id)))
        : fullList;
      if (!target.length) {
        UIComponents.showToast('No ID cards available to print.', 'warning');
        return;
      }
      this.openExactCr80PrintWindow(target, { mode: 'batch', isStudent: this._activeTab === 'students' });
    };

    container.querySelector('#btn-id-batch-selected-pdf')?.addEventListener('click', launchBatchPdf);

    const launchBulkNfc = () => {
      if (this._activeTab !== 'students') {
        UIComponents.showToast('Switch to the Students tab to write student NFC cards.', 'info');
        return;
      }
      const list = this._visibleList || this._students || [];
      const sel = this._selectedCardIds || new Set();
      const target = sel.size
        ? list.filter(item => sel.has(item.admissionNo || item.id))
        : list;
      if (!target.length) {
        UIComponents.showToast('No students available for Bulk NFC writing.', 'warning');
        return;
      }
      NfcEnrollerModal.openBulkWriteQueue(target, () => this.renderCardsGrid(container));
    };
    container.querySelector('#btn-id-batch-write-nfc')?.addEventListener('click', launchBulkNfc);
    container.querySelector('#btn-id-bulk-nfc-top')?.addEventListener('click', launchBulkNfc);

    // Top action: Print Batch A4 Sheets (Dedicated exact CR-80 print window)
    container.querySelector('#btn-batch-print-id-cards')?.addEventListener('click', launchBatchPdf);

    // Listen to biometric update events
    window.addEventListener('tms_student_biometrics_updated', (e) => {
      const { id, updates } = e.detail || {};
      const s = this._students.find(x => x.id === id);
      if (s) {
        Object.assign(s, updates);
        this.renderCardsGrid(container);
      }
    });
  }
  /* ------------------------------------------------------------------ */
  /* Lossless Exact-Scale CR-80 PVC Single & Batch A4 PDF Print Engine  */
  /* Landscape: 85.6mm × 53.98mm | Portrait: 53.98mm × 85.6mm           */
  /* ------------------------------------------------------------------ */
  static openExactCr80PrintWindow(items = [], { mode = 'batch', isStudent = true } = {}) {
    if (!items.length) return;
    const isPortrait = this._cardOrientation === 'portrait';
    const sides = this._cardSides || 'double';
    const includeFront = sides === 'double' || sides === 'front';
    const includeBack = sides === 'double' || sides === 'back';

    // Physical ISO/IEC 7810 ID-1 (CR-80) size in mm & exact scale factor from design px
    const mmW = isPortrait ? 53.98 : 85.6;
    const mmH = isPortrait ? 85.6 : 53.98;
    const pxW = isPortrait ? 220 : 336;
    const pxH = isPortrait ? 348 : 212;
    const scaleX = (mmW * 3.7795275) / pxW;
    const scaleY = (mmH * 3.7795275) / pxH;
    const scale = Number(Math.min(scaleX, scaleY).toFixed(5));

    const firstId = isStudent ? (items[0].admissionNo || items[0].id) : (items[0].staffId || items[0].id);
    const serial = nextDocumentSerial('IDC');
    const docName = formatPdfFilename(
      mode === 'single' ? `ID_Card_${firstId}` : `ID_Cards_Batch_${items.length}`,
      '',
      new Date().toISOString().slice(0, 10),
      { category: 'IDC', serialNo: serial.serialNo }
    );

    const qrEntries = [];
    const renderScaledCard = (html, idxTag) => `
      <div class="cr80-slot">
        <div class="cr80-scaler" style="width:${pxW}px; height:${pxH}px; transform:scale(${scale}); transform-origin:top left;">
          ${html.replace(/id="qr-badge-\d+"/g, `id="print-qr-${idxTag}"`)}
        </div>
      </div>
    `;

    // Build exact CR-80 pages: 1 page per card side (both single & batch)
    let pagesHtml = '';
    let totalPages = 0;
    items.forEach((item, i) => {
      const idVal = isStudent ? (item.admissionNo || item.id) : (item.staffId || item.id);
      const nameVal = isStudent ? (item.fullName || 'Student') : (item.name || 'Staff');
      const fHtml = includeFront ? this.renderCardSideHtml(item, i, isStudent, 'front') : '';
      const bHtml = includeBack ? this.renderCardSideHtml(item, i, isStudent, 'back') : '';
      if (includeBack) qrEntries.push({ elId: `print-qr-${i}b`, payload: `TGCIS:${idVal}`, size: isPortrait ? 98 : 80 });
      if (includeFront) {
        totalPages++;
        pagesHtml += `<div class="cr80-exact-page" data-label="${nameVal} (${idVal}) — Front">${renderScaledCard(fHtml, `${i}f`)}</div>`;
      }
      if (includeBack) {
        totalPages++;
        pagesHtml += `<div class="cr80-exact-page" data-label="${nameVal} (${idVal}) — Back">${renderScaledCard(bHtml, `${i}b`)}</div>`;
      }
    });

    const origin = window.location.origin;
    const win = window.open('', '_blank', 'width=980,height=780');
    if (!win) {
      UIComponents.showToast('Pop-up blocked. Please allow pop-ups to export the ID card PDF.', 'warning');
      return;
    }

    const pageCss = `@page { size: ${mmW}mm ${mmH}mm; margin: 0; }`;

    const docHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${docName}</title>
  <link rel="preload" href="${origin}/fonts/AnekMalayalam-Regular.ttf" as="font" type="font/ttf" crossorigin>
  <link rel="stylesheet" href="${origin}/app.css">
  <link rel="stylesheet" href="${origin}/induccion-theme.css">
  <script src="${origin}/vendor/qrcode.min.js"><\/script>
  <script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"><\/script>
  <script src="https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js"><\/script>
  <style>
    @font-face {
      font-family: 'Anek Malayalam';
      src: url('${origin}/fonts/AnekMalayalam-Regular.ttf') format('truetype');
      font-weight: 100 900;
      font-display: swap;
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; padding: 0; background: #e2e8f0; font-family: 'Anek Malayalam', system-ui, sans-serif; color: #0f172a; }
    .print-toolbar {
      position: sticky; top: 0; z-index: 9999; background: #0b2239; color: #fff;
      padding: 12px 18px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.22);
    }
    .print-toolbar .meta { font-size: 0.82rem; color: #bae6fd; font-weight: 600; }
    .print-toolbar button {
      border: none; border-radius: 9px; padding: 9px 16px; font-weight: 800; font-size: 0.84rem;
      cursor: pointer; font-family: inherit;
    }
    .btn-do-print { background: linear-gradient(135deg, #1a659f, #38bdf8); color: #fff; }
    .btn-close-win { background: rgba(255,255,255,0.14); color: #fff; }
    .cr80-slot {
      width: ${mmW}mm; height: ${mmH}mm; position: relative; overflow: hidden;
      border-radius: 3.18mm; background: #fff; flex-shrink: 0;
    }
    .cr80-scaler .pvc-card-side { box-shadow: none !important; margin: 0 !important; border-radius: 12px !important; }
    .cr80-exact-page {
      width: ${mmW}mm; height: ${mmH}mm; margin: 18px auto; background: #fff;
      box-shadow: 0 12px 32px rgba(15,23,42,0.22); page-break-after: always; overflow: hidden;
      border-radius: 3.18mm;
    }
    .cr80-exact-page:last-child { page-break-after: auto; }
    .a4-sheet {
      width: 210mm; min-height: 297mm; margin: 16px auto; background: #fff;
      padding: 8mm 8mm 8mm 8mm; box-shadow: 0 12px 32px rgba(15,23,42,0.18);
      page-break-after: always; display: flex; flex-direction: column;
    }
    .a4-sheet:last-child { page-break-after: auto; }
    .a4-meta {
      display: flex; justify-content: space-between; font-size: 7.5pt; color: #475569;
      border-bottom: 0.5pt solid #cbd5e1; padding-bottom: 2.5mm; margin-bottom: 5mm;
    }
    .a4-grid { display: flex; flex-wrap: wrap; gap: 6mm; justify-content: center; align-content: flex-start; }
    .cr80-pair-box {
      display: inline-flex; gap: 3mm; padding: 2mm;
      border: 0.35mm dashed #64748b; border-radius: 4mm; background: #ffffff;
      break-inside: avoid; page-break-inside: avoid;
    }
    .tgcis-holo-seal::after, .tgcis-holo-ribbon { animation: none !important; }
    ${pageCss}
    @media print {
      body { background: #fff !important; }
      .print-toolbar { display: none !important; }
      .cr80-exact-page { margin: 0 !important; box-shadow: none !important; border-radius: 0 !important; }
      .a4-sheet { margin: 0 !important; box-shadow: none !important; min-height: 297mm; width: 210mm; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <div>
      <div style="font-weight:800; font-size:0.96rem;">${items.length === 1 ? `Exact CR-80 Single ID Card (${mmW} × ${mmH} mm)` : `Batch CR-80 ID Cards (${items.length} cards • ${totalPages} pages)`}</div>
      <div class="meta">1 exact CR-80 page per card side (${mmW} × ${mmH} mm). Save as PDF with <strong>Scale: 100%</strong> &amp; <strong>Background graphics: ON</strong>.</div>
    </div>
    <div style="display:flex; gap:8px; flex-wrap:wrap;">
      <button class="btn-close-win" onclick="window.close()">Close</button>
      <button class="btn-do-print" id="btn-direct-dl-pdf" style="background:linear-gradient(135deg,#059669,#10b981);">Direct Download PDF</button>
      <button class="btn-do-print" onclick="window.print()">Print / Vector PDF</button>
    </div>
  </div>
  ${pagesHtml}
  <script>
    window.addEventListener('load', function () {
      var list = ${JSON.stringify(qrEntries)};
      if (window.QRCode) {
        list.forEach(function (q) {
          var el = document.getElementById(q.elId);
          if (el) {
            el.innerHTML = '';
            new window.QRCode(el, { text: q.payload, width: q.size, height: q.size, colorDark: '#0f172a', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel.H });
          }
        });
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () { setTimeout(function () { window.focus(); }, 200); });
      }
      var dlBtn = document.getElementById('btn-direct-dl-pdf');
      if (dlBtn) {
        dlBtn.addEventListener('click', async function () {
          if (!window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) {
            alert('Direct PDF library is still loading or blocked. Please use "Print / Vector PDF" instead.');
            return;
          }
          var origTxt = dlBtn.textContent;
          dlBtn.disabled = true;
          try {
            if (document.fonts && document.fonts.ready) await document.fonts.ready;
            var mmW = ${mmW};
            var mmH = ${mmH};
            var orient = mmW > mmH ? 'landscape' : 'portrait';
            var pdf = new window.jspdf.jsPDF({ orientation: orient, unit: 'mm', format: [mmW, mmH], compress: true });
            var pages = Array.from(document.querySelectorAll('.cr80-exact-page'));
            for (var idx = 0; idx < pages.length; idx++) {
              dlBtn.textContent = 'Generating ' + (idx + 1) + ' / ' + pages.length + '...';
              var cardNode = pages[idx].querySelector('.pvc-card-side') || pages[idx];
              var cloneWrap = document.createElement('div');
              cloneWrap.style.cssText = 'position:fixed; left:-9999px; top:0; width:${pxW}px; height:${pxH}px; background:#ffffff; z-index:-1;';
              var cloned = cardNode.cloneNode(true);
              cloned.style.transform = 'none';
              cloned.style.margin = '0';
              cloned.style.boxShadow = 'none';
              cloneWrap.appendChild(cloned);
              document.body.appendChild(cloneWrap);

              var origQr = cardNode.querySelector('canvas');
              var cloneQr = cloned.querySelector('canvas');
              if (origQr && cloneQr) {
                var cctx = cloneQr.getContext('2d');
                if (cctx) cctx.drawImage(origQr, 0, 0);
              }

              var canvas = await window.html2canvas(cloned, {
                scale: 4,
                useCORS: true,
                allowTaint: true,
                backgroundColor: '#ffffff',
                width: ${pxW},
                height: ${pxH},
                logging: false
              });
              document.body.removeChild(cloneWrap);

              var imgData = canvas.toDataURL('image/png');
              if (idx > 0) pdf.addPage([mmW, mmH], orient);
              pdf.addImage(imgData, 'PNG', 0, 0, mmW, mmH, undefined, 'NONE');
            }
            pdf.save('${docName}.pdf');
            dlBtn.textContent = 'Downloaded!';
            setTimeout(function () { dlBtn.textContent = origTxt; dlBtn.disabled = false; }, 1600);
          } catch (err) {
            alert('Direct PDF download failed: ' + (err && err.message ? err.message : err) + '. Use "Print / Vector PDF" for lossless output.');
            dlBtn.textContent = origTxt;
            dlBtn.disabled = false;
          }
        });
      }
    });
  <\/script>
</body>
</html>`;

    win.document.open();
    win.document.write(docHtml);
    win.document.close();
  }
}

export default IdCardsModule;
