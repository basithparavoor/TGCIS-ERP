/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Student Pocket Money, Staff Wallets & Level Custodians
 * Structured adaptation of SL with Staff Wallet tracking, Who-Gave-Money audit trail,
 * Staff-to-Level (1-8) assignment, Accountant role support, and Settlement Handovers.
 */

import { dbService } from './supabase-client.js';
import { authService } from './auth-service.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { PermissionEngine, CAPABILITIES } from './permission-engine.js';
import { downloadCsv, exportPdf, formatPdfFilename } from './export-utils.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';
import { NfcEnrollerModal } from './nfc-enroller-modal.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

const CREDIT_CATEGORIES = ['Parent Deposit', 'Monthly Allowance', 'Weekly Allowance', 'Refund / Return', 'Gift / Scholarship', 'Other Deposit'];
const DEBIT_CATEGORIES = ['Stationery & Books', 'Snacks / Canteen', 'Medical / Pharmacy', 'Haircut / Toiletries', 'Travel / Home', 'Clothes / Laundry', 'Phone / Recharge', 'Other Need'];
const PAYMENT_MODES = ['Cash', 'UPI / QR', 'Bank Transfer', 'Card'];
const LEVELS = ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6', 'Level 7', 'Level 8'];

const fmtMoney = (n) => {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
};

export class PocketMoneyModule {
  static _students = [];
  static _txs = [];
  static _staff = [];
  static _handovers = [];
  static _levelAssignments = [];
  static _tab = 'accounts'; // 'accounts' | 'ledger' | 'wallets' | 'pending'
  static _search = '';
  static _levelFilter = 'all';
  static _balFilter = 'all';
  static _typeFilter = 'all';
  static _modeFilter = 'all';
  static _statusFilter = 'all';
  static _holderFilter = 'all';
  static _dateFrom = '';
  static _dateTo = '';
  static _page = 1;
  static _pageSize = 10;

  static _isTreasurer() {
    const u = authService.getCurrentUser() || {};
    return PermissionEngine.isSuperAdmin() ||
      ['admin', 'super_admin', 'central_admin', 'finance', 'accountant', 'principal'].includes(String(u.role || '').toLowerCase()) ||
      PermissionEngine.can(CAPABILITIES.MANAGE_FINANCE);
  }

  static async render(container) {
    this._container = container;
    let rawStudents = [], rawTxs = [], rawStaff = [], rawProfiles = [], rawHandovers = [], rawLevels = [];
    try {
      [rawStudents, rawTxs, rawStaff, rawProfiles, rawHandovers, rawLevels] = await Promise.all([
        dbService.select('students').catch(() => []),
        dbService.select('pocket_money_transactions').catch(() => []),
        dbService.select('staff_directory').catch(() => []),
        dbService.select('profiles').catch(() => []),
        dbService.select('staff_wallet_handovers').catch(() => []),
        dbService.select('staff_level_assignments').catch(() => [])
      ]);
    } catch (e) {
      console.warn('Pocket Money load error:', e);
    }

    const activeSchoolId = institutionService.getActiveSchoolId();
    const matchSchool = (r) => !activeSchoolId || activeSchoolId === 'all' || !r.schoolId || r.schoolId === activeSchoolId;

    this._students = institutionService.filterByActiveSchool(rawStudents || [])
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));

    this._txs = (rawTxs || []).filter(matchSchool)
      .sort((a, b) => new Date(b.txDate || b.createdAt || 0) - new Date(a.txDate || a.createdAt || 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    this._handovers = (rawHandovers || []).filter(matchSchool)
      .sort((a, b) => new Date(b.handoverDate || b.createdAt || 0) - new Date(a.handoverDate || a.createdAt || 0));

    this._levelAssignments = (rawLevels || []).filter(matchSchool);

    // Unified Staff Directory (staff_directory + staff/accountant/admin profiles)
    const staffMap = new Map();
    (rawStaff || []).forEach((s) => {
      if (s.name || s.fullName) staffMap.set(s.id, { id: s.id, name: s.name || s.fullName, role: s.designation || s.role || 'Staff' });
    });
    (rawProfiles || []).forEach((p) => {
      if (p.role && !['student', 'parent', 'pending'].includes(p.role) && (p.fullName || p.name)) {
        if (!staffMap.has(p.id)) staffMap.set(p.id, { id: p.id, name: p.fullName || p.name, role: p.role });
      }
    });
    this._staff = Array.from(staffMap.values()).sort((a, b) => String(a.name).localeCompare(String(b.name)));

    // Student balances from verified transactions
    const calcBal = new Map();
    this._txs.forEach((t) => {
      if (t.status !== 'verified') return;
      const amt = Number(t.amount || 0);
      calcBal.set(t.studentId, (calcBal.get(t.studentId) || 0) + (t.txType === 'credit' ? amt : -amt));
    });
    this._balMap = new Map();
    this._students.forEach((s) => {
      this._balMap.set(s.id, calcBal.has(s.id) ? calcBal.get(s.id) : Number(s.pocketBalance || 0));
    });

    // Staff Wallet balances (Collected by staff - Given by staff - Handed over to treasury/accountant)
    this._walletMap = new Map();
    const ensureWallet = (id, name) => {
      if (!id) return null;
      if (!this._walletMap.has(id)) {
        const stObj = staffMap.get(id);
        this._walletMap.set(id, { id, name: name || stObj?.name || 'Staff', role: stObj?.role || 'Staff', collected: 0, given: 0, handedOver: 0, netHeld: 0 });
      }
      return this._walletMap.get(id);
    };
    this._staff.forEach((s) => ensureWallet(s.id, s.name));
    this._txs.forEach((t) => {
      if (t.status !== 'verified') return;
      if (t.walletHolderType !== 'staff' || !t.staffId) return;
      const w = ensureWallet(t.staffId, t.staffName);
      if (!w) return;
      const amt = Number(t.amount || 0);
      if (t.txType === 'credit') w.collected += amt;
      else w.given += amt;
    });
    this._handovers.forEach((h) => {
      const from = ensureWallet(h.fromStaffId, h.fromStaffName);
      if (from) from.handedOver += Number(h.amount || 0);
    });
    let totalHeldByStaff = 0;
    this._walletMap.forEach((w) => {
      w.netHeld = w.collected - w.given - w.handedOver;
      if (w.netHeld > 0) totalHeldByStaff += w.netHeld;
    });

    const netBalance = Array.from(this._balMap.values()).reduce((sum, v) => sum + v, 0);
    const treasurySafe = netBalance - totalHeldByStaff;
    const totalPositive = Array.from(this._balMap.values()).filter((v) => v > 0).reduce((sum, v) => sum + v, 0);
    const totalNegative = Array.from(this._balMap.values()).filter((v) => v < 0).reduce((sum, v) => sum + v, 0);
    const pendingTxs = this._txs.filter((t) => t.status === 'pending');

    const levels = Array.from(new Set([...LEVELS, ...this._students.map((s) => s.level).filter(Boolean)]));
    const q = this._search.trim().toLowerCase();

    const filteredStudents = this._students.filter((s) => {
      if (this._levelFilter !== 'all' && (s.level || '') !== this._levelFilter) return false;
      const b = this._balMap.get(s.id) || 0;
      if (this._balFilter === 'positive' && b <= 0) return false;
      if (this._balFilter === 'zero' && b !== 0) return false;
      if (this._balFilter === 'negative' && b >= 0) return false;
      if (!q) return true;
      return [s.fullName, s.admissionNo, s.level, s.grade, s.guardianName, s.guardianPhone].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const filteredTxs = (this._tab === 'pending' ? pendingTxs : this._txs).filter((t) => {
      if (this._levelFilter !== 'all' && (t.level || '') !== this._levelFilter) return false;
      if (this._typeFilter !== 'all' && t.txType !== this._typeFilter) return false;
      if (this._modeFilter !== 'all' && (t.paymentMode || '') !== this._modeFilter) return false;
      if (this._holderFilter !== 'all') {
        if (this._holderFilter === 'treasury' && t.walletHolderType === 'staff') return false;
        if (this._holderFilter === 'staff' && t.walletHolderType !== 'staff') return false;
      }
      if (this._tab !== 'pending' && this._statusFilter !== 'all' && t.status !== this._statusFilter) return false;
      if (this._dateFrom && String(t.txDate || '') < this._dateFrom) return false;
      if (this._dateTo && String(t.txDate || '') > this._dateTo) return false;
      if (!q) return true;
      return [t.studentName, t.admissionNo, t.category, t.remarks, t.paymentMode, t.staffName, t.givenByStaffName, t.recordedBy]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const activeList = this._tab === 'accounts' ? filteredStudents : filteredTxs;
    const totalPages = Math.max(1, Math.ceil(activeList.length / this._pageSize));
    if (this._page > totalPages) this._page = 1;
    const paged = activeList.slice((this._page - 1) * this._pageSize, this._page * this._pageSize);

    const canManage = this._isTreasurer();

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Pocket Money & Staff Wallets',
          subtitle: 'Collect deposits, track which staff holds student money, record who issued cash for needs, assign Levels (1–8) to staff, and write full NFC student cards.',
          breadcrumbs: [{ label: 'Pocket Money' }],
          badge: `${fmtMoney(netBalance)} Total Held`,
          actionsHtml: `
            <button type="button" class="btn btn-secondary" id="btn-pm-transfer"><i data-lucide="arrow-left-right"></i> Transfer</button>
            <button type="button" class="btn btn-secondary" id="btn-pm-bulk"><i data-lucide="layers"></i> Bulk Entry</button>
            <button type="button" class="btn btn-primary" id="btn-pm-new-tx"><i data-lucide="plus"></i> Collect / Give Money</button>
          `
        })}

        <div class="kpi-grid" style="margin-bottom:22px;">
          ${UIComponents.renderKpiCard({ title: 'Total Student Balance', value: fmtMoney(netBalance), icon: 'wallet', color: 'blue', subtitle: `+${fmtMoney(totalPositive)} / ${fmtMoney(totalNegative)}` })}
          ${UIComponents.renderKpiCard({ title: 'In Treasury / Accountant Safe', value: fmtMoney(treasurySafe), icon: 'landmark', color: 'emerald', subtitle: 'Settled Central Cash' })}
          ${UIComponents.renderKpiCard({ title: 'Held in Staff Wallets', value: fmtMoney(totalHeldByStaff), icon: 'user-check', color: 'amber', subtitle: 'Pending Handover' })}
          ${UIComponents.renderKpiCard({ title: 'Pending Approvals', value: pendingTxs.length, icon: 'clock', color: pendingTxs.length > 0 ? 'rose' : 'purple', subtitle: 'Needs Review' })}
        </div>

        <!-- Tabs -->
        <div class="tms-segmented-tabs" style="margin-bottom:16px;">
          <button type="button" class="tms-tab-pill ${this._tab === 'accounts' ? 'active' : ''}" data-pm-tab="accounts">
            <i data-lucide="users"></i><span>Student Balances</span><span class="tab-badge">${this._students.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'wallets' ? 'active' : ''}" data-pm-tab="wallets">
            <i data-lucide="briefcase"></i><span>Staff Wallets &amp; Levels</span><span class="tab-badge">${this._levelAssignments.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'ledger' ? 'active' : ''}" data-pm-tab="ledger">
            <i data-lucide="book-open"></i><span>Master Ledger</span><span class="tab-badge">${this._txs.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'pending' ? 'active' : ''}" data-pm-tab="pending">
            <i data-lucide="clock"></i><span>Pending Queue</span>
            <span class="tab-badge" style="${pendingTxs.length ? 'background:#f59e0b; color:#fff;' : ''}">${pendingTxs.length}</span>
          </button>
        </div>

        ${this._tab === 'wallets' ? this._renderWalletsAndLevelsView(canManage) : `
          <div class="card">
            <div class="card-header ind-roster-header">
              <div class="ind-roster-header-inner">
                <div class="ind-roster-heading">
                  <h3 class="card-title">${this._tab === 'accounts' ? 'Student Pocket Money Accounts' : this._tab === 'ledger' ? 'Master Pocket Money Ledger' : 'Pending Verification Queue'}</h3>
                  <p class="card-desc" style="margin-top:2px;">
                    ${this._tab === 'accounts' ? 'Collect deposits, give cash for needs, view statements, or write full student data to NFC card.' : 'Shows who collected/holds the money, who gave it, category, mode & verification status.'}
                  </p>
                </div>
                <div class="ind-roster-controls">
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-pm-export-csv"><i data-lucide="download"></i> CSV</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-pm-print"><i data-lucide="printer"></i> Print PDF</button>
                </div>
              </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:14px;">
              <select class="form-select no-custom-select" id="pm-filter-level" data-no-enhance="true" style="height:36px; width:auto; min-width:128px; border-radius:10px;">
                <option value="all">All Levels</option>
                ${levels.map((l) => `<option value="${esc(l)}" ${this._levelFilter === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
              </select>
              ${this._tab === 'accounts' ? `
                <select class="form-select no-custom-select" id="pm-filter-bal" data-no-enhance="true" style="height:36px; width:auto; min-width:136px; border-radius:10px;">
                  <option value="all" ${this._balFilter === 'all' ? 'selected' : ''}>All Balances</option>
                  <option value="positive" ${this._balFilter === 'positive' ? 'selected' : ''}>Positive (+)</option>
                  <option value="zero" ${this._balFilter === 'zero' ? 'selected' : ''}>Zero (₹0)</option>
                  <option value="negative" ${this._balFilter === 'negative' ? 'selected' : ''}>Negative Due (-)</option>
                </select>
              ` : `
                <input type="date" class="form-input" id="pm-date-from" value="${esc(this._dateFrom)}" style="height:36px; width:auto; border-radius:10px;">
                <input type="date" class="form-input" id="pm-date-to" value="${esc(this._dateTo)}" style="height:36px; width:auto; border-radius:10px;">
                <select class="form-select no-custom-select" id="pm-filter-type" data-no-enhance="true" style="height:36px; width:auto; min-width:118px; border-radius:10px;">
                  <option value="all" ${this._typeFilter === 'all' ? 'selected' : ''}>All Types</option>
                  <option value="credit" ${this._typeFilter === 'credit' ? 'selected' : ''}>Credit (+)</option>
                  <option value="debit" ${this._typeFilter === 'debit' ? 'selected' : ''}>Debit (-)</option>
                </select>
                <select class="form-select no-custom-select" id="pm-filter-holder" data-no-enhance="true" style="height:36px; width:auto; min-width:134px; border-radius:10px;">
                  <option value="all" ${this._holderFilter === 'all' ? 'selected' : ''}>All Wallets</option>
                  <option value="staff" ${this._holderFilter === 'staff' ? 'selected' : ''}>Staff Wallets</option>
                  <option value="treasury" ${this._holderFilter === 'treasury' ? 'selected' : ''}>Treasury Safe</option>
                </select>
                <select class="form-select no-custom-select" id="pm-filter-mode" data-no-enhance="true" style="height:36px; width:auto; min-width:120px; border-radius:10px;">
                  <option value="all" ${this._modeFilter === 'all' ? 'selected' : ''}>All Modes</option>
                  ${PAYMENT_MODES.map((m) => `<option value="${esc(m)}" ${this._modeFilter === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
                </select>
                ${this._tab === 'ledger' ? `
                  <select class="form-select no-custom-select" id="pm-filter-status" data-no-enhance="true" style="height:36px; width:auto; min-width:120px; border-radius:10px;">
                    <option value="all" ${this._statusFilter === 'all' ? 'selected' : ''}>All Status</option>
                    <option value="verified" ${this._statusFilter === 'verified' ? 'selected' : ''}>Verified</option>
                    <option value="pending" ${this._statusFilter === 'pending' ? 'selected' : ''}>Pending</option>
                    <option value="rejected" ${this._statusFilter === 'rejected' ? 'selected' : ''}>Rejected</option>
                  </select>
                ` : ''}
              `}
              <input type="text" class="form-input" id="pm-search" placeholder="Search student, staff, category..." value="${esc(this._search)}" style="max-width:250px; height:36px; border-radius:10px;">
            </div>

            ${this._tab === 'accounts' ? this._renderAccountsTable(paged) : this._renderTxTable(paged, canManage)}

            <div id="pm-pagination" style="margin-top:12px;">
              ${renderTablePagination({ page: this._page, pageSize: this._pageSize, totalItems: activeList.length, pageSizeOptions: [10, 25, 50, 100], idPrefix: 'pm-pg' })}
            </div>
          </div>
        `}
      </div>
    `;

    this._bindEvents(container, { filteredStudents, filteredTxs, canManage });
    UIComponents.refreshIcons();
  }

  static _renderWalletsAndLevelsView(canManage) {
    const wallets = Array.from(this._walletMap.values()).sort((a, b) => Math.abs(b.netHeld) - Math.abs(a.netHeld));
    const activeWallets = wallets.filter((w) => w.collected > 0 || w.given > 0 || w.handedOver > 0 || this._levelAssignments.some((a) => a.staffId === w.id));

    return `
      <div style="display:flex; flex-direction:column; gap:18px;">
        <!-- Assign Level (1-8) to Staff -->
        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">Assign Levels (1–8) to Staff Custodians</h3>
                <p class="card-desc" style="margin-top:2px;">Assign which staff member manages pocket money &amp; welfare for each Level of students.</p>
              </div>
              <div class="ind-roster-controls">
                ${canManage ? `<button type="button" class="btn btn-primary btn-sm" id="btn-pm-assign-level"><i data-lucide="user-plus"></i> Assign Level to Staff</button>` : ''}
              </div>
            </div>
          </div>
          ${this._levelAssignments.length ? `
            <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(230px, 1fr)); gap:10px;">
              ${this._levelAssignments.map((a) => `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:12px 14px; border:1px solid var(--border-color); border-radius:12px; background:var(--bg-subtle, #f8fafc);">
                  <div>
                    <span class="badge badge-info" style="margin-bottom:4px;">${esc(a.level)}</span>
                    <div style="font-weight:700; font-size:0.9rem;">${esc(a.staffName)}</div>
                    <div style="font-size:0.74rem; color:var(--text-muted);">${esc(a.roleLabel || 'Level Custodian')}</div>
                  </div>
                  ${canManage ? `<button type="button" class="tms-table-action-btn btn-sla-del" data-id="${esc(a.id)}" style="color:#ef4444;" title="Remove assignment"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>` : ''}
                </div>
              `).join('')}
            </div>
          ` : '<p style="text-align:center; color:var(--text-muted); padding:20px; margin:0;">No level custodians assigned yet. Click "Assign Level to Staff" to link a staff member to Level 1–8.</p>'}
        </div>

        <!-- Staff Wallets (Cash in Hand) -->
        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">Staff Wallets (Student Cash Held by Staff)</h3>
                <p class="card-desc" style="margin-top:2px;">Live balance of student pocket money currently in each staff member's hand. Settle via Handover to Accountant/Safe.</p>
              </div>
              <div class="ind-roster-controls">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-pm-handover-new"><i data-lucide="arrow-right-left"></i> Record Handover</button>
              </div>
            </div>
          </div>
          ${activeWallets.length ? `
            <div class="table-responsive">
              <table class="tms-table" style="width:100%;">
                <thead>
                  <tr>
                    <th>STAFF MEMBER</th>
                    <th>ASSIGNED LEVELS</th>
                    <th style="text-align:right;">COLLECTED (+)</th>
                    <th style="text-align:right;">GIVEN (−)</th>
                    <th style="text-align:right;">HANDED OVER (−)</th>
                    <th style="text-align:right;">CURRENTLY HOLDING</th>
                    <th style="text-align:right;">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  ${activeWallets.map((w) => {
                    const lvls = this._levelAssignments.filter((a) => a.staffId === w.id).map((a) => `<span class="badge badge-info">${esc(a.level)}</span>`).join(' ');
                    return `
                      <tr>
                        <td><div style="font-weight:700;">${esc(w.name)}</div><div style="font-size:0.74rem; color:var(--text-muted);">${esc(w.role)}</div></td>
                        <td>${lvls || '<span style="color:var(--text-muted); font-size:0.78rem;">—</span>'}</td>
                        <td style="text-align:right; color:#059669;">${fmtMoney(w.collected)}</td>
                        <td style="text-align:right; color:#dc2626;">${fmtMoney(w.given)}</td>
                        <td style="text-align:right; color:var(--text-muted);">${fmtMoney(w.handedOver)}</td>
                        <td style="text-align:right; font-weight:800; color:${w.netHeld > 0 ? '#d97706' : (w.netHeld < 0 ? '#dc2626' : '#059669')};">${fmtMoney(w.netHeld)}</td>
                        <td style="text-align:right;">
                          ${w.netHeld > 0 ? `<button type="button" class="btn btn-primary btn-sm btn-settle-wallet" data-staff-id="${esc(w.id)}" data-staff-name="${esc(w.name)}" data-amount="${w.netHeld.toFixed(2)}">Handover</button>` : '<span class="badge badge-success">Settled</span>'}
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          ` : '<p style="text-align:center; color:var(--text-muted); padding:24px; margin:0;">No staff wallet activity yet. When collecting or giving money, select "Staff Wallet" to track cash held by staff.</p>'}
        </div>

        <!-- Handover History -->
        <div class="card">
          <div class="card-header"><h3 class="card-title">Recent Staff → Accountant Handovers</h3></div>
          <div class="table-responsive">
            <table class="tms-table" style="width:100%;">
              <thead><tr><th>DATE</th><th>FROM STAFF</th><th>RECEIVED BY</th><th>MODE</th><th style="text-align:right;">AMOUNT</th><th>REMARKS</th></tr></thead>
              <tbody>
                ${this._handovers.length ? this._handovers.slice(0, 30).map((h) => `
                  <tr>
                    <td style="font-size:0.8rem;">${esc(h.handoverDate || '')}</td>
                    <td style="font-weight:700;">${esc(h.fromStaffName || '—')}</td>
                    <td>${esc(h.toStaffName || 'Treasury Safe')}</td>
                    <td>${esc(h.paymentMode || 'Cash')}</td>
                    <td style="text-align:right; font-weight:800; color:#059669;">${fmtMoney(h.amount)}</td>
                    <td style="font-size:0.8rem; color:var(--text-muted);">${esc(h.remarks || '—')}</td>
                  </tr>
                `).join('') : '<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-muted);">No wallet handovers recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  static _renderAccountsTable(paged) {
    return `
      <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
        <table class="tms-table" style="width:100%;">
          <thead>
            <tr>
              <th style="width:40px;"><input type="checkbox" id="pm-select-all" class="tms-table-checkbox"></th>
              <th>STUDENT</th>
              <th>ID</th>
              <th>LEVEL</th>
              <th>NFC CARD</th>
              <th style="text-align:right;">BALANCE</th>
              <th style="text-align:right;">ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            ${paged.length ? paged.map((s) => {
              const bal = this._balMap.get(s.id) || 0;
              const balColor = bal < 0 ? '#dc2626' : (bal > 0 ? '#059669' : 'var(--text-muted)');
              const hasNfc = Boolean(s.nfcTagId || s.rfidCardId || s.rfidUid);
              return `
                <tr>
                  <td><input type="checkbox" class="pm-stu-check tms-table-checkbox" value="${esc(s.id)}"></td>
                  <td style="font-weight:700;">${esc(s.fullName)}</td>
                  <td><span class="tms-id-badge">${esc(s.admissionNo || '—')}</span></td>
                  <td>${s.level ? `<span class="badge badge-info">${esc(s.level)}</span>` : '—'}</td>
                  <td>
                    <button type="button" class="btn btn-secondary btn-sm pm-write-nfc" data-id="${esc(s.id)}" title="Write full student profile + balance to NFC card">
                      <i data-lucide="radio" style="width:13px;height:13px;"></i> ${hasNfc ? 'Update NFC' : 'Write NFC'}
                    </button>
                  </td>
                  <td style="text-align:right; font-weight:800; color:${balColor}; font-variant-numeric:tabular-nums;">${fmtMoney(bal)}</td>
                  <td style="text-align:right; white-space:nowrap;">
                    <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="credit" style="color:#059669;">+ Collect</button>
                    <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="debit" style="color:#dc2626;">− Give</button>
                    <button type="button" class="tms-table-action-btn pm-view-stmt" data-id="${esc(s.id)}" title="Statement"><i data-lucide="file-text" style="width:14px;height:14px;"></i></button>
                  </td>
                </tr>
              `;
            }).join('') : '<tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">No students match the selected filters.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="ind-mobile-list ind-mode-active">
        ${paged.length ? paged.map((s) => {
          const bal = this._balMap.get(s.id) || 0;
          const balColor = bal < 0 ? '#dc2626' : (bal > 0 ? '#059669' : 'var(--text-muted)');
          return `
            <div class="ind-mobile-row">
              <div class="ind-mobile-row-top">
                <div>
                  <div class="ind-mobile-row-title">${esc(s.fullName)}</div>
                  <div class="ind-mobile-row-sub">${esc(s.admissionNo || '')} · ${esc(s.level || 'No Level')}</div>
                </div>
                <strong style="font-size:1rem; color:${balColor};">${fmtMoney(bal)}</strong>
              </div>
              <div class="ind-mobile-row-actions">
                <button type="button" class="btn btn-secondary btn-sm pm-view-stmt" data-id="${esc(s.id)}">Statement</button>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="credit" style="color:#059669;">+ In</button>
                  <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="debit" style="color:#dc2626;">− Out</button>
                </div>
              </div>
            </div>
          `;
        }).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No students found.</div>'}
      </div>
    `;
  }

  static _renderTxTable(paged, canManage) {
    return `
      <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
        <table class="tms-table" style="width:100%;">
          <thead>
            <tr>
              <th>DATE</th>
              <th>STUDENT</th>
              <th>CATEGORY &amp; REMARKS</th>
              <th>WALLET / GIVEN BY</th>
              <th style="text-align:right;">AMOUNT</th>
              <th>STATUS</th>
              <th style="text-align:right;">ACTION</th>
            </tr>
          </thead>
          <tbody>
            ${paged.length ? paged.map((t) => {
              const isCredit = t.txType === 'credit';
              const statusCls = t.status === 'verified' ? 'badge-success' : (t.status === 'rejected' ? 'badge-danger' : 'badge-warning');
              const holderLabel = t.walletHolderType === 'staff' ? `<span class="badge badge-warning">Staff: ${esc(t.staffName || 'Staff')}</span>` : `<span class="badge badge-secondary">Treasury Safe</span>`;
              return `
                <tr>
                  <td style="white-space:nowrap; font-size:0.8rem;">${esc(t.txDate || '')}</td>
                  <td>
                    <div style="font-weight:700;">${esc(t.studentName || '—')}</div>
                    <div style="font-size:0.74rem; color:var(--text-muted);">${esc(t.admissionNo || '')}${t.level ? ' · ' + esc(t.level) : ''}</div>
                  </td>
                  <td>
                    <div style="font-weight:600; font-size:0.84rem;">${esc(t.category || 'General')} · <span style="color:var(--text-muted); font-weight:500;">${esc(t.paymentMode || 'Cash')}</span></div>
                    <div style="font-size:0.75rem; color:var(--text-muted);">${esc(t.remarks || '—')}</div>
                  </td>
                  <td style="font-size:0.78rem;">
                    <div>${holderLabel}</div>
                    <div style="color:var(--text-muted); margin-top:2px;">${isCredit ? 'Collected by' : 'Given by'}: ${esc(t.givenByStaffName || t.recordedBy || '—')}</div>
                  </td>
                  <td style="text-align:right; font-weight:800; color:${isCredit ? '#059669' : '#dc2626'}; font-variant-numeric:tabular-nums;">
                    ${isCredit ? '+' : '−'}${fmtMoney(t.amount)}
                  </td>
                  <td><span class="badge ${statusCls}">${esc(t.status || 'verified')}</span></td>
                  <td style="text-align:right; white-space:nowrap;">
                    ${canManage && t.status === 'pending' ? `
                      <button type="button" class="tms-table-action-btn pm-approve" data-id="${esc(t.id)}" style="color:#059669;" title="Approve"><i data-lucide="check" style="width:14px;height:14px;"></i></button>
                      <button type="button" class="tms-table-action-btn pm-reject" data-id="${esc(t.id)}" style="color:#d97706;" title="Reject"><i data-lucide="x" style="width:14px;height:14px;"></i></button>
                    ` : ''}
                    ${canManage ? `<button type="button" class="tms-table-action-btn pm-del-tx" data-id="${esc(t.id)}" style="color:#ef4444;" title="Delete"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>` : ''}
                  </td>
                </tr>
              `;
            }).join('') : '<tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">No transactions found.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="ind-mobile-list ind-mode-active">
        ${paged.length ? paged.map((t) => {
          const isCredit = t.txType === 'credit';
          const statusCls = t.status === 'verified' ? 'badge-success' : (t.status === 'rejected' ? 'badge-danger' : 'badge-warning');
          return `
            <div class="ind-mobile-row">
              <div class="ind-mobile-row-top">
                <div>
                  <div class="ind-mobile-row-title">${esc(t.studentName || '—')}</div>
                  <div class="ind-mobile-row-sub">${esc(t.txDate || '')} · ${esc(t.category || '')} · ${esc(t.walletHolderType === 'staff' ? ('Staff: ' + (t.staffName || '')) : 'Treasury')}</div>
                </div>
                <strong style="color:${isCredit ? '#059669' : '#dc2626'};">${isCredit ? '+' : '−'}${fmtMoney(t.amount)}</strong>
              </div>
              <div class="ind-mobile-row-meta">
                <span>${isCredit ? 'By' : 'Given by'}: ${esc(t.givenByStaffName || t.recordedBy || '—')}</span>
                <span class="badge ${statusCls}">${esc(t.status || 'verified')}</span>
              </div>
            </div>
          `;
        }).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No transactions found.</div>'}
      </div>
    `;
  }

  static _bindEvents(container, { filteredStudents, filteredTxs }) {
    container.querySelectorAll('[data-pm-tab]').forEach((b) => b.addEventListener('click', () => {
      this._tab = b.dataset.pmTab; this._page = 1; this.render(container);
    }));
    container.querySelector('#btn-pm-new-tx')?.addEventListener('click', () => this.openTransactionModal(null, 'credit'));
    container.querySelector('#btn-pm-bulk')?.addEventListener('click', () => {
      const checkedIds = Array.from(container.querySelectorAll('.pm-stu-check:checked')).map((c) => c.value);
      this.openBulkModal(checkedIds);
    });
    container.querySelector('#btn-pm-transfer')?.addEventListener('click', () => this.openTransferModal());
    container.querySelector('#pm-select-all')?.addEventListener('change', (e) => {
      container.querySelectorAll('.pm-stu-check').forEach((c) => { c.checked = e.target.checked; });
    });

    // Wallet & Level Assignment events
    container.querySelector('#btn-pm-assign-level')?.addEventListener('click', () => this.openAssignLevelModal());
    container.querySelector('#btn-pm-handover-new')?.addEventListener('click', () => this.openHandoverModal(null));
    container.querySelectorAll('.btn-settle-wallet').forEach((b) => b.addEventListener('click', () => {
      this.openHandoverModal({ id: b.dataset.staffId, name: b.dataset.staffName, amount: Number(b.dataset.amount || 0) });
    }));
    container.querySelectorAll('.btn-sla-del').forEach((b) => b.addEventListener('click', async () => {
      await dbService.delete('staff_level_assignments', b.dataset.id);
      UIComponents.showToast('Level assignment removed.', 'success');
      await this.render(container);
    }));

    // Write full student data to NFC card
    container.querySelectorAll('.pm-write-nfc').forEach((b) => b.addEventListener('click', () => {
      const s = this._students.find((x) => x.id === b.dataset.id);
      if (s) NfcEnrollerModal.writeStudentCard({ ...s, pocketBalance: this._balMap.get(s.id) || 0 }, () => this.render(container));
    }));

    container.querySelectorAll('.pm-quick-tx').forEach((b) => b.addEventListener('click', () => {
      const s = this._students.find((x) => x.id === b.dataset.id);
      if (s) this.openTransactionModal(s, b.dataset.type);
    }));
    container.querySelectorAll('.pm-view-stmt').forEach((b) => b.addEventListener('click', () => {
      const s = this._students.find((x) => x.id === b.dataset.id);
      if (s) this.openStatementModal(s);
    }));
    container.querySelectorAll('.pm-approve').forEach((b) => b.addEventListener('click', () => this.setTxStatus(b.dataset.id, 'verified')));
    container.querySelectorAll('.pm-reject').forEach((b) => b.addEventListener('click', () => this.setTxStatus(b.dataset.id, 'rejected')));
    container.querySelectorAll('.pm-del-tx').forEach((b) => b.addEventListener('click', async () => {
      const tx = this._txs.find((x) => x.id === b.dataset.id);
      if (!tx) return;
      const ok = await UIComponents.confirm({ title: 'Delete Transaction?', message: `Remove ${tx.txType} of ${fmtMoney(tx.amount)} for ${tx.studentName}? Balances will recalculate.`, confirmText: 'Delete', type: 'danger' });
      if (!ok) return;
      await dbService.delete('pocket_money_transactions', tx.id);
      await this.syncStudentBalance(tx.studentId);
      UIComponents.showToast('Transaction removed & balances updated.', 'success');
      await this.render(container);
    }));

    // Filters
    container.querySelector('#pm-filter-level')?.addEventListener('change', (e) => { this._levelFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-bal')?.addEventListener('change', (e) => { this._balFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-type')?.addEventListener('change', (e) => { this._typeFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-holder')?.addEventListener('change', (e) => { this._holderFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-mode')?.addEventListener('change', (e) => { this._modeFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-status')?.addEventListener('change', (e) => { this._statusFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-date-from')?.addEventListener('change', (e) => { this._dateFrom = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-date-to')?.addEventListener('change', (e) => { this._dateTo = e.target.value; this._page = 1; this.render(container); });
    let t = null;
    container.querySelector('#pm-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { this._search = e.target.value; this._page = 1; this.render(container); }, 220);
    });

    container.querySelector('#btn-pm-export-csv')?.addEventListener('click', () => {
      if (this._tab === 'accounts') {
        downloadCsv(`TGCIS-PocketMoney-Balances-${new Date().toISOString().slice(0, 10)}.csv`, [
          ['Admission No', 'Student', 'Level', 'School Class', 'Guardian', 'Phone', 'Balance (INR)'],
          ...filteredStudents.map((s) => [s.admissionNo || '', s.fullName || '', s.level || '', s.grade || '', s.guardianName || '', s.guardianPhone || '', (this._balMap.get(s.id) || 0).toFixed(2)])
        ]);
      } else {
        downloadCsv(`TGCIS-PocketMoney-Ledger-${new Date().toISOString().slice(0, 10)}.csv`, [
          ['Date', 'Student', 'ID', 'Level', 'Type', 'Category', 'Mode', 'Amount (INR)', 'Wallet Holder', 'Staff Holder', 'Given/Collected By', 'Status', 'Remarks'],
          ...filteredTxs.map((tx) => [tx.txDate || '', tx.studentName || '', tx.admissionNo || '', tx.level || '', tx.txType || '', tx.category || '', tx.paymentMode || '', Number(tx.amount || 0).toFixed(2), tx.walletHolderType || 'treasury', tx.staffName || '', tx.givenByStaffName || tx.recordedBy || '', tx.status || '', tx.remarks || ''])
        ]);
      }
      UIComponents.showToast('Pocket money report exported to CSV.', 'success');
    });

    container.querySelector('#btn-pm-print')?.addEventListener('click', () => {
      const rows = (this._tab === 'accounts'
        ? filteredStudents.map((s) => `<tr><td>${esc(s.admissionNo)}</td><td><strong>${esc(s.fullName)}</strong></td><td>${esc(s.level || '')}</td><td style="text-align:right; font-weight:700;">${fmtMoney(this._balMap.get(s.id) || 0)}</td></tr>`)
        : filteredTxs.map((tx) => `<tr><td>${esc(tx.txDate)}</td><td>${esc(tx.studentName)}</td><td>${esc(tx.txType.toUpperCase())}</td><td>${esc(tx.category)}</td><td>${esc(tx.walletHolderType === 'staff' ? ('Staff: ' + tx.staffName) : 'Treasury')}</td><td style="text-align:right;">${fmtMoney(tx.amount)}</td></tr>`)
      ).join('');
      const head = this._tab === 'accounts'
        ? '<tr><th>ID</th><th>Student</th><th>Level</th><th style="text-align:right;">Balance</th></tr>'
        : '<tr><th>Date</th><th>Student</th><th>Type</th><th>Category</th><th>Wallet</th><th style="text-align:right;">Amount</th></tr>';
      exportPdf(formatPdfFilename('PocketMoney-Report'), 'Student Pocket Money Report', `<table style="width:100%; border-collapse:collapse; font-size:11px;" border="1" cellpadding="5"><thead>${head}</thead><tbody>${rows}</tbody></table>`);
    });

    bindPaginationEvents(container.querySelector('#pm-pagination'), {
      onPageChange: (p) => { this._page = p; this.render(container); },
      onPageSizeChange: (sz) => { this._pageSize = sz; this._page = 1; this.render(container); }
    });
  }

  static async syncStudentBalance(studentId) {
    const txs = (await dbService.select('pocket_money_transactions').catch(() => [])) || [];
    const bal = txs
      .filter((t) => t.studentId === studentId && t.status === 'verified')
      .reduce((sum, t) => sum + (t.txType === 'credit' ? Number(t.amount || 0) : -Number(t.amount || 0)), 0);
    await dbService.update('students', studentId, { pocketBalance: bal });
    return bal;
  }

  static async setTxStatus(txId, status) {
    const user = authService.getCurrentUser() || {};
    const tx = this._txs.find((x) => x.id === txId);
    if (!tx) return;
    await dbService.update('pocket_money_transactions', txId, {
      status, verifiedBy: user.name || user.email || 'Accountant', verifiedAt: new Date().toISOString()
    });
    await this.syncStudentBalance(tx.studentId);
    await auditService.log(`POCKET_MONEY_${status.toUpperCase()}`, 'POCKET_MONEY', { student: tx.studentName, amount: tx.amount }, txId);
    UIComponents.showToast(`Transaction marked ${status}.`, 'success');
    await this.render(this._container);
  }

  static openAssignLevelModal() {
    UIComponents.openModal({
      title: 'Assign Level (1–8) to Staff Custodian',
      bodyHtml: `
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Select Staff Member *</label>
          <select class="form-select" id="sla-staff">
            ${this._staff.map((st) => `<option value="${esc(st.id)}">${esc(st.name)} (${esc(st.role)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Select Level (1–8) *</label>
          <select class="form-select" id="sla-level">
            ${LEVELS.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Role Label</label>
          <input class="form-input" id="sla-role" value="Level Custodian" placeholder="e.g. Warden / Class Mentor">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-sla-save">Assign Level</button>
      `,
      maxWidth: '480px'
    });
    document.getElementById('btn-sla-save')?.addEventListener('click', async () => {
      const sid = document.getElementById('sla-staff')?.value;
      const st = this._staff.find((x) => x.id === sid);
      const level = document.getElementById('sla-level')?.value;
      if (!st || !level) return;
      await dbService.insert('staff_level_assignments', {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        staffId: st.id, staffName: st.name, level,
        roleLabel: document.getElementById('sla-role')?.value.trim() || 'Level Custodian'
      });
      UIComponents.closeModal();
      UIComponents.showToast(`Assigned ${level} to ${st.name}.`, 'success');
      await this.render(this._container);
    });
  }

  static openHandoverModal(preset) {
    const user = authService.getCurrentUser() || {};
    UIComponents.openModal({
      title: 'Staff Wallet Handover → Accountant / Safe',
      bodyHtml: `
        <p style="font-size:0.84rem; color:var(--text-muted); margin-top:0;">Record cash handed over by a staff member to the Accountant / Main Treasury Safe.</p>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">From Staff Member *</label>
          <select class="form-select" id="ho-from">
            ${this._staff.map((st) => `<option value="${esc(st.id)}" ${preset?.id === st.id ? 'selected' : ''}>${esc(st.name)} (Holding: ${fmtMoney(this._walletMap.get(st.id)?.netHeld || 0)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Amount Handed Over (₹) *</label>
          <input type="number" class="form-input" id="ho-amt" min="1" step="0.01" value="${preset?.amount ? preset.amount.toFixed(2) : ''}">
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Mode</label>
          <select class="form-select" id="ho-mode">${PAYMENT_MODES.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Remarks</label>
          <input class="form-input" id="ho-rem" placeholder="e.g. Evening cash settlement to Accountant">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-ho-save">Confirm Handover</button>
      `,
      maxWidth: '500px'
    });
    document.getElementById('btn-ho-save')?.addEventListener('click', async () => {
      const fromId = document.getElementById('ho-from')?.value;
      const from = this._staff.find((x) => x.id === fromId);
      const amount = Number(document.getElementById('ho-amt')?.value || 0);
      if (!from || amount <= 0) { UIComponents.showToast('Pick a staff member and valid amount.', 'warning'); return; }
      await dbService.insert('staff_wallet_handovers', {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        fromStaffId: from.id, fromStaffName: from.name,
        toStaffId: user.id || null, toStaffName: user.name || user.email || 'Accountant',
        amount, paymentMode: document.getElementById('ho-mode')?.value || 'Cash',
        remarks: document.getElementById('ho-rem')?.value.trim() || null,
        handoverDate: new Date().toISOString().slice(0, 10)
      });
      await auditService.log('STAFF_WALLET_HANDOVER', 'POCKET_MONEY', { from: from.name, to: user.name, amount });
      UIComponents.closeModal();
      UIComponents.showToast(`Recorded handover of ${fmtMoney(amount)} from ${from.name}.`, 'success');
      await this.render(this._container);
    });
  }

  static openTransactionModal(student = null, initialType = 'credit') {
    const user = authService.getCurrentUser() || {};
    const canManage = this._isTreasurer();
    const defaultStaff = this._staff.find((st) => st.id === user.id) || (student ? this._staff.find((st) => this._levelAssignments.some((a) => a.level === student.level && a.staffId === st.id)) : null);

    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Student *</label>
          <select class="form-select" id="pm-tx-stu">
            ${this._students.map((s) => `<option value="${esc(s.id)}" ${student?.id === s.id ? 'selected' : ''}>${esc(s.fullName)} (${esc(s.admissionNo)}) — ${fmtMoney(this._balMap.get(s.id) || 0)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Transaction Type *</label>
          <select class="form-select" id="pm-tx-type">
            <option value="credit" ${initialType === 'credit' ? 'selected' : ''}>+ Collect / Deposit (Credit)</option>
            <option value="debit" ${initialType === 'debit' ? 'selected' : ''}>− Give for Needs (Debit)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Amount (₹) *</label>
          <input type="number" class="form-input" id="pm-tx-amt" min="1" step="0.01" placeholder="e.g. 500">
        </div>
        <div class="form-group">
          <label class="form-label">Category</label>
          <select class="form-select" id="pm-tx-cat"></select>
        </div>
        <div class="form-group">
          <label class="form-label">Payment Mode</label>
          <select class="form-select" id="pm-tx-mode">${PAYMENT_MODES.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Money Held In / Paid From</label>
          <select class="form-select" id="pm-tx-holder">
            <option value="staff" ${!canManage ? 'selected' : ''}>Staff Wallet (Held by Staff)</option>
            <option value="treasury" ${canManage ? 'selected' : ''}>Main Treasury / Accountant Safe</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" id="pm-staff-lbl">Staff Member (Who Holds / Gave)</label>
          <select class="form-select" id="pm-tx-staff">
            <option value="">${esc(user.name || 'Current User')}</option>
            ${this._staff.map((st) => `<option value="${esc(st.id)}" ${defaultStaff?.id === st.id ? 'selected' : ''}>${esc(st.name)} (${esc(st.role)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Date</label>
          <input type="date" class="form-input" id="pm-tx-date" value="${new Date().toISOString().slice(0, 10)}">
        </div>
        <div class="form-group">
          <label class="form-label">Approval Status</label>
          <select class="form-select" id="pm-tx-status" ${!canManage ? 'disabled' : ''}>
            <option value="verified" ${canManage ? 'selected' : ''}>Verified (Update Balance Now)</option>
            <option value="pending" ${!canManage ? 'selected' : ''}>Pending Accountant Review</option>
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Remarks / Purpose Details</label>
          <input class="form-input" id="pm-tx-remarks" placeholder="e.g. Received from parent / given for notebook...">
        </div>
      </div>
    `;
    UIComponents.openModal({
      title: 'Record Pocket Money Transaction',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-pm-save">Save Transaction</button>
      `,
      maxWidth: '620px'
    });

    const syncCats = () => {
      const tp = document.getElementById('pm-tx-type')?.value || 'credit';
      const catEl = document.getElementById('pm-tx-cat');
      if (catEl) catEl.innerHTML = (tp === 'credit' ? CREDIT_CATEGORIES : DEBIT_CATEGORIES).map((c) => `<option>${esc(c)}</option>`).join('');
      const lbl = document.getElementById('pm-staff-lbl');
      if (lbl) lbl.textContent = tp === 'credit' ? 'Staff Who Collected / Holds' : 'Staff Who Gave Money';
    };
    syncCats();
    document.getElementById('pm-tx-type')?.addEventListener('change', syncCats);

    document.getElementById('btn-pm-save')?.addEventListener('click', async () => {
      const stuId = document.getElementById('pm-tx-stu')?.value;
      const st = this._students.find((x) => x.id === stuId);
      const amount = Number(document.getElementById('pm-tx-amt')?.value || 0);
      const txType = document.getElementById('pm-tx-type')?.value || 'credit';
      if (!st || amount <= 0) { UIComponents.showToast('Select a student and valid amount.', 'warning'); return; }
      const holderType = document.getElementById('pm-tx-holder')?.value || 'treasury';
      const staffSelId = document.getElementById('pm-tx-staff')?.value || user.id || null;
      const staffObj = this._staff.find((x) => x.id === staffSelId);
      const staffName = staffObj?.name || user.name || user.email || 'Staff';
      const status = canManage ? (document.getElementById('pm-tx-status')?.value || 'verified') : 'pending';
      const nowIso = new Date().toISOString();

      await dbService.insert('pocket_money_transactions', {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        studentId: st.id, studentName: st.fullName, admissionNo: st.admissionNo, level: st.level || null,
        txType, amount,
        category: document.getElementById('pm-tx-cat')?.value || 'General',
        paymentMode: document.getElementById('pm-tx-mode')?.value || 'Cash',
        remarks: document.getElementById('pm-tx-remarks')?.value.trim() || null,
        txDate: document.getElementById('pm-tx-date')?.value || nowIso.slice(0, 10),
        status,
        walletHolderType: holderType,
        staffId: holderType === 'staff' ? staffSelId : null,
        staffName: holderType === 'staff' ? staffName : 'Treasury Safe',
        givenByStaffId: staffSelId,
        givenByStaffName: staffName,
        recordedBy: user.name || user.email || 'Staff',
        verifiedBy: status === 'verified' ? (user.name || user.email || 'Accountant') : null,
        verifiedAt: status === 'verified' ? nowIso : null
      });
      if (status === 'verified') await this.syncStudentBalance(st.id);
      await auditService.log(`POCKET_MONEY_${txType.toUpperCase()}`, 'POCKET_MONEY', { student: st.fullName, amount, holderType, staffName, status }, st.id);
      UIComponents.closeModal();
      UIComponents.showToast(`${txType === 'credit' ? 'Collected' : 'Issued'} ${fmtMoney(amount)} for ${st.fullName}.`, 'success');
      await this.render(this._container);
    });
  }

  static openBulkModal(selectedIds = []) {
    const levels = Array.from(new Set(this._students.map((s) => s.level).filter(Boolean))).sort();
    const user = authService.getCurrentUser() || {};
    UIComponents.openModal({
      title: 'Bulk Pocket Money Entry',
      bodyHtml: `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <div class="form-group" style="grid-column:1/-1;">
            <label class="form-label">Target Students</label>
            <select class="form-select" id="pmb-target">
              ${selectedIds.length ? `<option value="__selected__" selected>Selected Students (${selectedIds.length})</option>` : ''}
              <option value="__all__">All Students (${this._students.length})</option>
              ${levels.map((l) => `<option value="level:${esc(l)}">${esc(l)} (${this._students.filter((s) => s.level === l).length})</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Type</label>
            <select class="form-select" id="pmb-type">
              <option value="credit">+ Collect / Allowance (Credit)</option>
              <option value="debit">− Deduct Expense (Debit)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Amount per Student (₹) *</label>
            <input type="number" class="form-input" id="pmb-amt" min="1" step="0.01" placeholder="e.g. 100">
          </div>
          <div class="form-group">
            <label class="form-label">Category</label>
            <input class="form-input" id="pmb-cat" value="Weekly Allowance">
          </div>
          <div class="form-group">
            <label class="form-label">Wallet Holder</label>
            <select class="form-select" id="pmb-holder">
              <option value="treasury">Main Treasury / Accountant Safe</option>
              <option value="staff">Current Staff Wallet (${esc(user.name || 'Me')})</option>
            </select>
          </div>
          <div class="form-group" style="grid-column:1/-1;">
            <label class="form-label">Remarks</label>
            <input class="form-input" id="pmb-rem" placeholder="e.g. Weekly pocket money distribution">
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-pmb-run">Apply Bulk Entry</button>
      `,
      maxWidth: '540px'
    });
    document.getElementById('btn-pmb-run')?.addEventListener('click', async () => {
      const target = document.getElementById('pmb-target')?.value;
      const amount = Number(document.getElementById('pmb-amt')?.value || 0);
      const txType = document.getElementById('pmb-type')?.value || 'credit';
      const holderType = document.getElementById('pmb-holder')?.value || 'treasury';
      if (amount <= 0) { UIComponents.showToast('Enter a valid amount.', 'warning'); return; }
      let pool = [];
      if (target === '__selected__') pool = this._students.filter((s) => selectedIds.includes(s.id));
      else if (target === '__all__') pool = this._students;
      else if (target.startsWith('level:')) pool = this._students.filter((s) => s.level === target.slice(6));
      if (!pool.length) return;
      const nowIso = new Date().toISOString();
      const txDate = nowIso.slice(0, 10);
      const category = document.getElementById('pmb-cat')?.value.trim() || 'Bulk Entry';
      const remarks = document.getElementById('pmb-rem')?.value.trim() || category;
      for (const s of pool) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.insert('pocket_money_transactions', {
          schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
          studentId: s.id, studentName: s.fullName, admissionNo: s.admissionNo, level: s.level || null,
          txType, amount, category, paymentMode: 'Cash', remarks, txDate, status: 'verified',
          walletHolderType: holderType,
          staffId: holderType === 'staff' ? (user.id || null) : null,
          staffName: holderType === 'staff' ? (user.name || user.email || 'Staff') : 'Treasury Safe',
          givenByStaffId: user.id || null, givenByStaffName: user.name || user.email || 'Admin',
          recordedBy: user.name || user.email || 'Admin', verifiedBy: user.name || 'Admin', verifiedAt: nowIso
        });
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, { pocketBalance: (this._balMap.get(s.id) || 0) + (txType === 'credit' ? amount : -amount) });
      }
      UIComponents.closeModal();
      UIComponents.showToast(`Applied ${txType} of ${fmtMoney(amount)} to ${pool.length} student(s).`, 'success');
      await this.render(this._container);
    });
  }

  static openTransferModal() {
    const user = authService.getCurrentUser() || {};
    const opts = this._students.map((s) => `<option value="${esc(s.id)}">${esc(s.fullName)} (${esc(s.admissionNo)}) — ${fmtMoney(this._balMap.get(s.id) || 0)}</option>`).join('');
    UIComponents.openModal({
      title: 'Student-to-Student Transfer',
      bodyHtml: `
        <div class="form-group" style="margin-bottom:12px;"><label class="form-label">From Student (Debit)</label><select class="form-select" id="pmt-from">${opts}</select></div>
        <div class="form-group" style="margin-bottom:12px;"><label class="form-label">To Student (Credit)</label><select class="form-select" id="pmt-to">${opts}</select></div>
        <div class="form-group" style="margin-bottom:12px;"><label class="form-label">Amount (₹) *</label><input type="number" class="form-input" id="pmt-amt" min="1" step="0.01"></div>
        <div class="form-group"><label class="form-label">Remarks</label><input class="form-input" id="pmt-rem"></div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button><button type="button" class="btn btn-primary" id="btn-pmt-save">Transfer</button>`,
      maxWidth: '480px'
    });
    document.getElementById('btn-pmt-save')?.addEventListener('click', async () => {
      const fromId = document.getElementById('pmt-from')?.value;
      const toId = document.getElementById('pmt-to')?.value;
      const amount = Number(document.getElementById('pmt-amt')?.value || 0);
      if (!fromId || !toId || fromId === toId || amount <= 0) { UIComponents.showToast('Pick two different students and valid amount.', 'warning'); return; }
      const from = this._students.find((x) => x.id === fromId);
      const to = this._students.find((x) => x.id === toId);
      const nowIso = new Date().toISOString();
      const txDate = nowIso.slice(0, 10);
      const sid = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      const rem = document.getElementById('pmt-rem')?.value.trim() || '';
      await dbService.insert('pocket_money_transactions', { schoolId: sid, studentId: from.id, studentName: from.fullName, admissionNo: from.admissionNo, level: from.level || null, txType: 'debit', amount, category: 'Transfer Out', paymentMode: 'Internal Transfer', remarks: `To ${to.fullName}${rem ? ' · ' + rem : ''}`, txDate, status: 'verified', walletHolderType: 'treasury', staffName: 'Treasury Safe', givenByStaffName: user.name || 'Admin', recordedBy: user.name || 'Admin', verifiedAt: nowIso });
      await dbService.insert('pocket_money_transactions', { schoolId: sid, studentId: to.id, studentName: to.fullName, admissionNo: to.admissionNo, level: to.level || null, txType: 'credit', amount, category: 'Transfer In', paymentMode: 'Internal Transfer', remarks: `From ${from.fullName}${rem ? ' · ' + rem : ''}`, txDate, status: 'verified', walletHolderType: 'treasury', staffName: 'Treasury Safe', givenByStaffName: user.name || 'Admin', recordedBy: user.name || 'Admin', verifiedAt: nowIso });
      await this.syncStudentBalance(from.id);
      await this.syncStudentBalance(to.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Transferred ${fmtMoney(amount)}.`, 'success');
      await this.render(this._container);
    });
  }

  static openStatementModal(student) {
    const txs = this._txs.filter((t) => t.studentId === student.id).sort((a, b) => new Date(a.txDate || a.createdAt || 0) - new Date(b.txDate || b.createdAt || 0));
    let running = 0, totIn = 0, totOut = 0;
    const rows = txs.map((t) => {
      const amt = Number(t.amount || 0);
      if (t.status === 'verified') { if (t.txType === 'credit') { totIn += amt; running += amt; } else { totOut += amt; running -= amt; } }
      return { ...t, running };
    });
    UIComponents.openModal({
      title: `Account Statement — ${student.fullName}`,
      bodyHtml: `
        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; margin-bottom:14px;">
          <div style="padding:10px; border-radius:10px; background:rgba(16,185,129,0.1); text-align:center;"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">COLLECTED</div><div style="font-size:1.1rem; font-weight:800; color:#059669;">${fmtMoney(totIn)}</div></div>
          <div style="padding:10px; border-radius:10px; background:rgba(239,68,68,0.1); text-align:center;"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">GIVEN</div><div style="font-size:1.1rem; font-weight:800; color:#dc2626;">${fmtMoney(totOut)}</div></div>
          <div style="padding:10px; border-radius:10px; background:rgba(26,101,159,0.1); text-align:center;"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">BALANCE</div><div style="font-size:1.1rem; font-weight:800; color:#1A659F;">${fmtMoney(running)}</div></div>
        </div>
        <div class="table-responsive" style="max-height:320px; overflow:auto;">
          <table class="tms-table" style="width:100%; font-size:0.82rem;">
            <thead><tr><th>Date</th><th>Category</th><th>By</th><th style="text-align:right;">In</th><th style="text-align:right;">Out</th><th style="text-align:right;">Bal</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((r) => `<tr><td>${esc(r.txDate)}</td><td>${esc(r.category)}</td><td>${esc(r.givenByStaffName || r.recordedBy || '—')}</td><td style="text-align:right; color:#059669;">${r.txType === 'credit' ? fmtMoney(r.amount) : ''}</td><td style="text-align:right; color:#dc2626;">${r.txType === 'debit' ? fmtMoney(r.amount) : ''}</td><td style="text-align:right; font-weight:700;">${fmtMoney(r.running)}</td></tr>`).join('') : '<tr><td colspan="6" style="text-align:center; padding:22px;">No transactions yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="btn-stmt-csv">CSV</button>
        <button type="button" class="btn btn-primary" id="btn-stmt-pdf">Print PDF</button>
      `,
      maxWidth: '720px'
    });
    document.getElementById('btn-stmt-csv')?.addEventListener('click', () => {
      downloadCsv(`Statement-${student.admissionNo || student.id}.csv`, [['Date', 'Type', 'Category', 'By', 'Amount', 'Status', 'Running Balance'], ...rows.map((r) => [r.txDate, r.txType, r.category, r.givenByStaffName || r.recordedBy || '', r.amount, r.status, r.running.toFixed(2)])]);
    });
    document.getElementById('btn-stmt-pdf')?.addEventListener('click', () => {
      const trs = rows.map((r) => `<tr><td>${esc(r.txDate)}</td><td>${esc(r.category)}</td><td>${esc(r.givenByStaffName || '')}</td><td style="text-align:right;">${r.txType === 'credit' ? fmtMoney(r.amount) : ''}</td><td style="text-align:right;">${r.txType === 'debit' ? fmtMoney(r.amount) : ''}</td><td style="text-align:right; font-weight:700;">${fmtMoney(r.running)}</td></tr>`).join('');
      exportPdf(formatPdfFilename(`PocketMoney-${student.admissionNo || student.fullName}`), `Pocket Money Statement — ${student.fullName}`, `<p><strong>Collected:</strong> ${fmtMoney(totIn)} | <strong>Given:</strong> ${fmtMoney(totOut)} | <strong>Balance:</strong> ${fmtMoney(running)}</p><table style="width:100%; border-collapse:collapse; font-size:11px;" border="1" cellpadding="5"><thead><tr><th>Date</th><th>Category</th><th>Staff</th><th>In</th><th>Out</th><th>Balance</th></tr></thead><tbody>${trs}</tbody></table>`);
    });
  }
}

export default PocketMoneyModule;
