/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Student Pocket Money & Needs Ledger
 * Structured adaptation of SL (Directory, Credits/Debits, Bulk Tx, Transfers,
 * Pending Approval Queue, Statements, PDF/CSV Export & Real-Time Balance Sync)
 */

import { dbService } from './supabase-client.js';
import { authService } from './auth-service.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { PermissionEngine, CAPABILITIES } from './permission-engine.js';
import { downloadCsv, exportPdf, formatPdfFilename } from './export-utils.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

const CREDIT_CATEGORIES = ['Parent Deposit', 'Monthly Allowance', 'Weekly Allowance', 'Refund / Return', 'Gift / Scholarship', 'Other Deposit'];
const DEBIT_CATEGORIES = ['Stationery & Books', 'Snacks / Canteen', 'Medical / Pharmacy', 'Haircut / Toiletries', 'Travel / Home', 'Clothes / Laundry', 'Phone / Recharge', 'Other Need'];
const PAYMENT_MODES = ['Cash', 'UPI / QR', 'Bank Transfer', 'Card'];

const fmtMoney = (n) => {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
};

export class PocketMoneyModule {
  static _students = [];
  static _txs = [];
  static _tab = 'accounts'; // 'accounts' | 'ledger' | 'pending'
  static _search = '';
  static _levelFilter = 'all';
  static _balFilter = 'all';
  static _typeFilter = 'all';
  static _modeFilter = 'all';
  static _statusFilter = 'all';
  static _dateFrom = '';
  static _dateTo = '';
  static _page = 1;
  static _pageSize = 10;

  static async render(container) {
    this._container = container;
    let rawStudents = [], rawTxs = [];
    try {
      [rawStudents, rawTxs] = await Promise.all([
        dbService.select('students').catch(() => []),
        dbService.select('pocket_money_transactions').catch(() => [])
      ]);
    } catch (e) {
      console.warn('Pocket Money load error:', e);
    }

    this._students = institutionService.filterByActiveSchool(rawStudents || [])
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));

    const activeSchoolId = institutionService.getActiveSchoolId();
    this._txs = (rawTxs || [])
      .filter((t) => !activeSchoolId || activeSchoolId === 'all' || !t.schoolId || t.schoolId === activeSchoolId)
      .sort((a, b) => new Date(b.txDate || b.createdAt || 0) - new Date(a.txDate || a.createdAt || 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    // Compute accurate balances from verified transactions (fallback to stored pocketBalance if no txs yet)
    const calcBal = new Map();
    this._txs.forEach((t) => {
      if (t.status !== 'verified') return;
      const amt = Number(t.amount || 0);
      const delta = t.txType === 'credit' ? amt : -amt;
      calcBal.set(t.studentId, (calcBal.get(t.studentId) || 0) + delta);
    });
    this._balMap = new Map();
    this._students.forEach((s) => {
      const b = calcBal.has(s.id) ? calcBal.get(s.id) : Number(s.pocketBalance || 0);
      this._balMap.set(s.id, b);
    });

    const netBalance = Array.from(this._balMap.values()).reduce((sum, v) => sum + v, 0);
    const totalPositive = Array.from(this._balMap.values()).filter((v) => v > 0).reduce((sum, v) => sum + v, 0);
    const totalNegative = Array.from(this._balMap.values()).filter((v) => v < 0).reduce((sum, v) => sum + v, 0);
    const pendingTxs = this._txs.filter((t) => t.status === 'pending');

    const levels = Array.from(new Set(this._students.map((s) => s.level).filter(Boolean))).sort();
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
      if (this._tab !== 'pending' && this._statusFilter !== 'all' && t.status !== this._statusFilter) return false;
      if (this._dateFrom && String(t.txDate || '') < this._dateFrom) return false;
      if (this._dateTo && String(t.txDate || '') > this._dateTo) return false;
      if (!q) return true;
      return [t.studentName, t.admissionNo, t.category, t.remarks, t.paymentMode, t.recordedBy].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const activeList = this._tab === 'accounts' ? filteredStudents : filteredTxs;
    const totalPages = Math.max(1, Math.ceil(activeList.length / this._pageSize));
    if (this._page > totalPages) this._page = 1;
    const paged = activeList.slice((this._page - 1) * this._pageSize, this._page * this._pageSize);

    const isAdmin = PermissionEngine.isSuperAdmin() || PermissionEngine.can(CAPABILITIES.MANAGE_FINANCE);

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Student Pocket Money Ledger',
          subtitle: 'Collect parent deposits, issue cash for student needs, track running balances, verify requests & print statements.',
          breadcrumbs: [{ label: 'Pocket Money' }],
          badge: `${fmtMoney(netBalance)} Held`,
          actionsHtml: `
            <button type="button" class="btn btn-secondary" id="btn-pm-transfer"><i data-lucide="arrow-left-right"></i> Transfer</button>
            <button type="button" class="btn btn-secondary" id="btn-pm-bulk"><i data-lucide="layers"></i> Bulk Entry</button>
            <button type="button" class="btn btn-primary" id="btn-pm-new-tx"><i data-lucide="plus"></i> Collect / Give Money</button>
          `
        })}

        <div class="kpi-grid" style="margin-bottom:22px;">
          ${UIComponents.renderKpiCard({ title: 'Net Balance Held', value: fmtMoney(netBalance), icon: 'wallet', color: 'blue', subtitle: `${this._students.length} Accounts` })}
          ${UIComponents.renderKpiCard({ title: 'Total Positive (+)', value: fmtMoney(totalPositive), icon: 'trending-up', color: 'emerald', subtitle: 'Available Credit' })}
          ${UIComponents.renderKpiCard({ title: 'Total Negative (-)', value: fmtMoney(totalNegative), icon: 'trending-down', color: 'rose', subtitle: 'Advance / Due' })}
          ${UIComponents.renderKpiCard({ title: 'Pending Queue', value: pendingTxs.length, icon: 'clock', color: pendingTxs.length > 0 ? 'amber' : 'purple', subtitle: 'Awaiting Verification' })}
        </div>

        <!-- Tabs -->
        <div class="tms-segmented-tabs" style="margin-bottom:16px;">
          <button type="button" class="tms-tab-pill ${this._tab === 'accounts' ? 'active' : ''}" data-pm-tab="accounts">
            <i data-lucide="users"></i><span>Student Balances</span><span class="tab-badge">${this._students.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'ledger' ? 'active' : ''}" data-pm-tab="ledger">
            <i data-lucide="book-open"></i><span>Master Ledger</span><span class="tab-badge">${this._txs.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'pending' ? 'active' : ''}" data-pm-tab="pending">
            <i data-lucide="clock"></i><span>Pending Queue</span>
            <span class="tab-badge" style="${pendingTxs.length ? 'background:#f59e0b; color:#fff;' : ''}">${pendingTxs.length}</span>
          </button>
        </div>

        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">${this._tab === 'accounts' ? 'Student Pocket Money Accounts' : this._tab === 'ledger' ? 'Master Pocket Money Ledger' : 'Pending Verification Queue'}</h3>
                <p class="card-desc" style="margin-top:2px;">
                  ${this._tab === 'accounts' ? 'Click + Collect or - Give to record deposits and student needs instantly.' : 'All credited deposits, student need payouts, and peer transfers.'}
                </p>
              </div>
              <div class="ind-roster-controls">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-pm-export-csv"><i data-lucide="download"></i> CSV</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-pm-print"><i data-lucide="printer"></i> Print PDF</button>
              </div>
            </div>
          </div>

          <!-- Filter Bar -->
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
              <input type="date" class="form-input" id="pm-date-from" value="${esc(this._dateFrom)}" style="height:36px; width:auto; border-radius:10px;" title="From date">
              <input type="date" class="form-input" id="pm-date-to" value="${esc(this._dateTo)}" style="height:36px; width:auto; border-radius:10px;" title="To date">
              <select class="form-select no-custom-select" id="pm-filter-type" data-no-enhance="true" style="height:36px; width:auto; min-width:118px; border-radius:10px;">
                <option value="all" ${this._typeFilter === 'all' ? 'selected' : ''}>All Types</option>
                <option value="credit" ${this._typeFilter === 'credit' ? 'selected' : ''}>Credit (+)</option>
                <option value="debit" ${this._typeFilter === 'debit' ? 'selected' : ''}>Debit (-)</option>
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
            <input type="text" class="form-input" id="pm-search" placeholder="Search name, ID, category, remarks..." value="${esc(this._search)}" style="max-width:250px; height:36px; border-radius:10px;">
          </div>

          ${this._tab === 'accounts' ? this._renderAccountsTable(paged) : this._renderTxTable(paged, isAdmin)}

          <div id="pm-pagination" style="margin-top:12px;">
            ${renderTablePagination({
              page: this._page,
              pageSize: this._pageSize,
              totalItems: activeList.length,
              pageSizeOptions: [10, 25, 50, 100],
              idPrefix: 'pm-pg'
            })}
          </div>
        </div>
      </div>
    `;

    this._bindEvents(container, { filteredStudents, filteredTxs, isAdmin });
    UIComponents.refreshIcons();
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
              <th>LEVEL / CLASS</th>
              <th>GUARDIAN</th>
              <th style="text-align:right;">BALANCE</th>
              <th style="text-align:right;">ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            ${paged.length ? paged.map((s) => {
              const bal = this._balMap.get(s.id) || 0;
              const balColor = bal < 0 ? '#dc2626' : (bal > 0 ? '#059669' : 'var(--text-muted)');
              return `
                <tr>
                  <td><input type="checkbox" class="pm-stu-check tms-table-checkbox" value="${esc(s.id)}"></td>
                  <td style="font-weight:700;">${esc(s.fullName)}</td>
                  <td><span class="tms-id-badge">${esc(s.admissionNo || '—')}</span></td>
                  <td>${s.level ? `<span class="badge badge-info">${esc(s.level)}</span>` : ''} <span style="font-size:0.78rem; color:var(--text-muted);">${esc(s.grade || '')}</span></td>
                  <td style="font-size:0.8rem;"><div>${esc(s.guardianName || '—')}</div><div style="color:var(--text-muted);">${esc(s.guardianPhone || '')}</div></td>
                  <td style="text-align:right; font-weight:800; color:${balColor}; font-variant-numeric:tabular-nums;">${fmtMoney(bal)}</td>
                  <td style="text-align:right; white-space:nowrap;">
                    <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="credit" style="color:#059669;" title="Collect Deposit">+ Collect</button>
                    <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="debit" style="color:#dc2626;" title="Give for Needs">− Give</button>
                    <button type="button" class="tms-table-action-btn pm-view-stmt" data-id="${esc(s.id)}" title="View Statement"><i data-lucide="file-text" style="width:14px;height:14px;"></i></button>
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
                  <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="credit" style="color:#059669;">+ Collect</button>
                  <button type="button" class="btn btn-secondary btn-sm pm-quick-tx" data-id="${esc(s.id)}" data-type="debit" style="color:#dc2626;">− Give</button>
                </div>
              </div>
            </div>
          `;
        }).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No students found.</div>'}
      </div>
    `;
  }

  static _renderTxTable(paged, isAdmin) {
    return `
      <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
        <table class="tms-table" style="width:100%;">
          <thead>
            <tr>
              <th>DATE</th>
              <th>STUDENT</th>
              <th>CATEGORY &amp; REMARKS</th>
              <th>MODE</th>
              <th style="text-align:right;">AMOUNT</th>
              <th>STATUS</th>
              <th style="text-align:right;">ACTION</th>
            </tr>
          </thead>
          <tbody>
            ${paged.length ? paged.map((t) => {
              const isCredit = t.txType === 'credit';
              const statusCls = t.status === 'verified' ? 'badge-success' : (t.status === 'rejected' ? 'badge-danger' : 'badge-warning');
              return `
                <tr>
                  <td style="white-space:nowrap; font-size:0.8rem;">${esc(t.txDate || '')}</td>
                  <td>
                    <div style="font-weight:700;">${esc(t.studentName || '—')}</div>
                    <div style="font-size:0.74rem; color:var(--text-muted);">${esc(t.admissionNo || '')}${t.level ? ' · ' + esc(t.level) : ''}</div>
                  </td>
                  <td>
                    <div style="font-weight:600; font-size:0.84rem;">${esc(t.category || 'General')}</div>
                    <div style="font-size:0.75rem; color:var(--text-muted);">${esc(t.remarks || '—')}${t.recordedBy ? ' · by ' + esc(t.recordedBy) : ''}</div>
                  </td>
                  <td style="font-size:0.8rem;">${esc(t.paymentMode || 'Cash')}</td>
                  <td style="text-align:right; font-weight:800; color:${isCredit ? '#059669' : '#dc2626'}; font-variant-numeric:tabular-nums;">
                    ${isCredit ? '+' : '−'}${fmtMoney(t.amount)}
                  </td>
                  <td><span class="badge ${statusCls}">${esc(t.status || 'verified')}</span></td>
                  <td style="text-align:right; white-space:nowrap;">
                    ${isAdmin && t.status === 'pending' ? `
                      <button type="button" class="tms-table-action-btn pm-approve" data-id="${esc(t.id)}" style="color:#059669;" title="Approve & Verify"><i data-lucide="check" style="width:14px;height:14px;"></i></button>
                      <button type="button" class="tms-table-action-btn pm-reject" data-id="${esc(t.id)}" style="color:#d97706;" title="Reject"><i data-lucide="x" style="width:14px;height:14px;"></i></button>
                    ` : ''}
                    ${isAdmin ? `<button type="button" class="tms-table-action-btn pm-del-tx" data-id="${esc(t.id)}" style="color:#ef4444;" title="Delete"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>` : ''}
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
                  <div class="ind-mobile-row-sub">${esc(t.txDate || '')} · ${esc(t.category || '')} · ${esc(t.paymentMode || 'Cash')}</div>
                </div>
                <strong style="color:${isCredit ? '#059669' : '#dc2626'};">${isCredit ? '+' : '−'}${fmtMoney(t.amount)}</strong>
              </div>
              <div class="ind-mobile-row-meta">
                <span>${esc(t.remarks || '')}</span>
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
      const ok = await UIComponents.confirm({ title: 'Delete Transaction?', message: `Remove ${tx.txType} of ${fmtMoney(tx.amount)} for ${tx.studentName}? Balance will recalculate automatically.`, confirmText: 'Delete', type: 'danger' });
      if (!ok) return;
      await dbService.delete('pocket_money_transactions', tx.id);
      await this.syncStudentBalance(tx.studentId);
      UIComponents.showToast('Transaction removed & balance updated.', 'success');
      await this.render(container);
    }));

    // Filters
    container.querySelector('#pm-filter-level')?.addEventListener('change', (e) => { this._levelFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-bal')?.addEventListener('change', (e) => { this._balFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-type')?.addEventListener('change', (e) => { this._typeFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-mode')?.addEventListener('change', (e) => { this._modeFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-filter-status')?.addEventListener('change', (e) => { this._statusFilter = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-date-from')?.addEventListener('change', (e) => { this._dateFrom = e.target.value; this._page = 1; this.render(container); });
    container.querySelector('#pm-date-to')?.addEventListener('change', (e) => { this._dateTo = e.target.value; this._page = 1; this.render(container); });
    let t = null;
    container.querySelector('#pm-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { this._search = e.target.value; this._page = 1; this.render(container); }, 220);
    });

    // Exports
    container.querySelector('#btn-pm-export-csv')?.addEventListener('click', () => {
      if (this._tab === 'accounts') {
        downloadCsv(`TGCIS-PocketMoney-Balances-${new Date().toISOString().slice(0, 10)}.csv`, [
          ['Admission No', 'Student', 'Level', 'School Class', 'Guardian', 'Phone', 'Balance (INR)'],
          ...filteredStudents.map((s) => [s.admissionNo || '', s.fullName || '', s.level || '', s.grade || '', s.guardianName || '', s.guardianPhone || '', (this._balMap.get(s.id) || 0).toFixed(2)])
        ]);
      } else {
        downloadCsv(`TGCIS-PocketMoney-Ledger-${new Date().toISOString().slice(0, 10)}.csv`, [
          ['Date', 'Student', 'Admission No', 'Level', 'Type', 'Category', 'Mode', 'Amount (INR)', 'Status', 'Remarks', 'Recorded By'],
          ...filteredTxs.map((tx) => [tx.txDate || '', tx.studentName || '', tx.admissionNo || '', tx.level || '', tx.txType || '', tx.category || '', tx.paymentMode || '', Number(tx.amount || 0).toFixed(2), tx.status || '', tx.remarks || '', tx.recordedBy || ''])
        ]);
      }
      UIComponents.showToast('Pocket money report exported to CSV.', 'success');
    });

    container.querySelector('#btn-pm-print')?.addEventListener('click', () => {
      if (this._tab === 'accounts') {
        const rows = filteredStudents.map((s) => `<tr><td>${esc(s.admissionNo)}</td><td><strong>${esc(s.fullName)}</strong></td><td>${esc(s.level || '')}</td><td style="text-align:right; font-weight:700;">${fmtMoney(this._balMap.get(s.id) || 0)}</td></tr>`).join('');
        exportPdf(formatPdfFilename('PocketMoney-Balances'), 'Student Pocket Money Balances', `<table style="width:100%; border-collapse:collapse; font-size:12px;" border="1" cellpadding="6"><thead><tr><th>ID</th><th>Student</th><th>Level</th><th style="text-align:right;">Balance</th></tr></thead><tbody>${rows}</tbody></table>`);
      } else {
        const rows = filteredTxs.map((tx) => `<tr><td>${esc(tx.txDate)}</td><td>${esc(tx.studentName)}</td><td>${esc(tx.txType.toUpperCase())}</td><td>${esc(tx.category)}</td><td>${esc(tx.paymentMode)}</td><td style="text-align:right;">${fmtMoney(tx.amount)}</td><td>${esc(tx.status)}</td></tr>`).join('');
        exportPdf(formatPdfFilename('PocketMoney-Ledger'), 'Pocket Money Master Ledger', `<table style="width:100%; border-collapse:collapse; font-size:11px;" border="1" cellpadding="5"><thead><tr><th>Date</th><th>Student</th><th>Type</th><th>Category</th><th>Mode</th><th style="text-align:right;">Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>`);
      }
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
      status,
      verifiedBy: user.name || user.email || 'Admin',
      verifiedAt: new Date().toISOString()
    });
    await this.syncStudentBalance(tx.studentId);
    await auditService.log(`POCKET_MONEY_${status.toUpperCase()}`, 'POCKET_MONEY', { student: tx.studentName, amount: tx.amount }, txId);
    UIComponents.showToast(`Transaction marked ${status}.`, 'success');
    await this.render(this._container);
  }

  static openTransactionModal(student = null, initialType = 'credit') {
    const user = authService.getCurrentUser() || {};
    const isAdmin = PermissionEngine.isSuperAdmin() || PermissionEngine.can(CAPABILITIES.MANAGE_FINANCE);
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
          <select class="form-select" id="pm-tx-mode">
            ${PAYMENT_MODES.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Date</label>
          <input type="date" class="form-input" id="pm-tx-date" value="${new Date().toISOString().slice(0, 10)}">
        </div>
        <div class="form-group">
          <label class="form-label">Approval Status</label>
          <select class="form-select" id="pm-tx-status" ${!isAdmin ? 'disabled' : ''}>
            <option value="verified" ${isAdmin ? 'selected' : ''}>Verified (Update Balance Now)</option>
            <option value="pending" ${!isAdmin ? 'selected' : ''}>Pending Admin Review</option>
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Remarks / Purpose Details</label>
          <input class="form-input" id="pm-tx-remarks" placeholder="e.g. Sent by father, purchased notebook & pen...">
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
      maxWidth: '580px'
    });

    const syncCats = () => {
      const tp = document.getElementById('pm-tx-type')?.value || 'credit';
      const catEl = document.getElementById('pm-tx-cat');
      if (!catEl) return;
      const list = tp === 'credit' ? CREDIT_CATEGORIES : DEBIT_CATEGORIES;
      catEl.innerHTML = list.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    };
    syncCats();
    document.getElementById('pm-tx-type')?.addEventListener('change', syncCats);

    document.getElementById('btn-pm-save')?.addEventListener('click', async () => {
      const stuId = document.getElementById('pm-tx-stu')?.value;
      const st = this._students.find((x) => x.id === stuId);
      const amount = Number(document.getElementById('pm-tx-amt')?.value || 0);
      const txType = document.getElementById('pm-tx-type')?.value || 'credit';
      if (!st || amount <= 0) { UIComponents.showToast('Select a student and enter a valid amount.', 'warning'); return; }
      const status = isAdmin ? (document.getElementById('pm-tx-status')?.value || 'verified') : 'pending';
      const nowIso = new Date().toISOString();
      await dbService.insert('pocket_money_transactions', {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        studentId: st.id,
        studentName: st.fullName,
        admissionNo: st.admissionNo,
        level: st.level || null,
        txType,
        amount,
        category: document.getElementById('pm-tx-cat')?.value || 'General',
        paymentMode: document.getElementById('pm-tx-mode')?.value || 'Cash',
        remarks: document.getElementById('pm-tx-remarks')?.value.trim() || null,
        txDate: document.getElementById('pm-tx-date')?.value || nowIso.slice(0, 10),
        status,
        recordedBy: user.name || user.email || 'Staff',
        verifiedBy: status === 'verified' ? (user.name || user.email || 'Admin') : null,
        verifiedAt: status === 'verified' ? nowIso : null
      });
      if (status === 'verified') await this.syncStudentBalance(st.id);
      await auditService.log(`POCKET_MONEY_${txType.toUpperCase()}`, 'POCKET_MONEY', { student: st.fullName, amount, status }, st.id);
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
            <label class="form-label">Date</label>
            <input type="date" class="form-input" id="pmb-date" value="${new Date().toISOString().slice(0, 10)}">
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
      if (amount <= 0) { UIComponents.showToast('Enter a valid amount.', 'warning'); return; }
      let pool = [];
      if (target === '__selected__') pool = this._students.filter((s) => selectedIds.includes(s.id));
      else if (target === '__all__') pool = this._students;
      else if (target.startsWith('level:')) pool = this._students.filter((s) => s.level === target.slice(6));
      if (!pool.length) return;
      const nowIso = new Date().toISOString();
      const txDate = document.getElementById('pmb-date')?.value || nowIso.slice(0, 10);
      const category = document.getElementById('pmb-cat')?.value.trim() || 'Bulk Entry';
      const remarks = document.getElementById('pmb-rem')?.value.trim() || category;

      const btn = document.getElementById('btn-pmb-run');
      if (btn) { btn.disabled = true; btn.textContent = 'Processing...'; }

      for (const s of pool) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.insert('pocket_money_transactions', {
          schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
          studentId: s.id, studentName: s.fullName, admissionNo: s.admissionNo, level: s.level || null,
          txType, amount, category, paymentMode: 'Cash', remarks, txDate, status: 'verified',
          recordedBy: user.name || user.email || 'Admin', verifiedBy: user.name || user.email || 'Admin', verifiedAt: nowIso
        });
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, { pocketBalance: (this._balMap.get(s.id) || 0) + (txType === 'credit' ? amount : -amount) });
      }
      await auditService.log('POCKET_MONEY_BULK', 'POCKET_MONEY', { count: pool.length, txType, amount });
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
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">From Student (Debit)</label>
          <select class="form-select" id="pmt-from">${opts}</select>
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">To Student (Credit)</label>
          <select class="form-select" id="pmt-to">${opts}</select>
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">Amount (₹) *</label>
          <input type="number" class="form-input" id="pmt-amt" min="1" step="0.01" placeholder="e.g. 50">
        </div>
        <div class="form-group">
          <label class="form-label">Remarks</label>
          <input class="form-input" id="pmt-rem" placeholder="Reason for transfer...">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-pmt-save">Transfer Funds</button>
      `,
      maxWidth: '480px'
    });
    document.getElementById('btn-pmt-save')?.addEventListener('click', async () => {
      const fromId = document.getElementById('pmt-from')?.value;
      const toId = document.getElementById('pmt-to')?.value;
      const amount = Number(document.getElementById('pmt-amt')?.value || 0);
      if (!fromId || !toId || fromId === toId || amount <= 0) {
        UIComponents.showToast('Pick two different students and a valid amount.', 'warning'); return;
      }
      const from = this._students.find((x) => x.id === fromId);
      const to = this._students.find((x) => x.id === toId);
      const rem = document.getElementById('pmt-rem')?.value.trim() || '';
      const nowIso = new Date().toISOString();
      const txDate = nowIso.slice(0, 10);
      const sid = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');
      await dbService.insert('pocket_money_transactions', {
        schoolId: sid, studentId: from.id, studentName: from.fullName, admissionNo: from.admissionNo, level: from.level || null,
        txType: 'debit', amount, category: 'Transfer Out', paymentMode: 'Internal Transfer', remarks: `To ${to.fullName}${rem ? ' · ' + rem : ''}`, txDate, status: 'verified', recordedBy: user.name || 'Admin', verifiedBy: user.name || 'Admin', verifiedAt: nowIso
      });
      await dbService.insert('pocket_money_transactions', {
        schoolId: sid, studentId: to.id, studentName: to.fullName, admissionNo: to.admissionNo, level: to.level || null,
        txType: 'credit', amount, category: 'Transfer In', paymentMode: 'Internal Transfer', remarks: `From ${from.fullName}${rem ? ' · ' + rem : ''}`, txDate, status: 'verified', recordedBy: user.name || 'Admin', verifiedBy: user.name || 'Admin', verifiedAt: nowIso
      });
      await this.syncStudentBalance(from.id);
      await this.syncStudentBalance(to.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Transferred ${fmtMoney(amount)} from ${from.fullName} to ${to.fullName}.`, 'success');
      await this.render(this._container);
    });
  }

  static openStatementModal(student) {
    const txs = this._txs.filter((t) => t.studentId === student.id).sort((a, b) => new Date(a.txDate || a.createdAt || 0) - new Date(b.txDate || b.createdAt || 0));
    let running = 0, totIn = 0, totOut = 0;
    const rows = txs.map((t) => {
      const amt = Number(t.amount || 0);
      if (t.status === 'verified') {
        if (t.txType === 'credit') { totIn += amt; running += amt; }
        else { totOut += amt; running -= amt; }
      }
      return { ...t, running };
    });

    UIComponents.openModal({
      title: `Account Statement — ${student.fullName}`,
      bodyHtml: `
        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; margin-bottom:14px;">
          <div style="padding:10px; border-radius:10px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); text-align:center;">
            <div style="font-size:11px; color:var(--text-muted); font-weight:700;">TOTAL COLLECTED</div>
            <div style="font-size:1.1rem; font-weight:800; color:#059669;">${fmtMoney(totIn)}</div>
          </div>
          <div style="padding:10px; border-radius:10px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3); text-align:center;">
            <div style="font-size:11px; color:var(--text-muted); font-weight:700;">TOTAL GIVEN</div>
            <div style="font-size:1.1rem; font-weight:800; color:#dc2626;">${fmtMoney(totOut)}</div>
          </div>
          <div style="padding:10px; border-radius:10px; background:rgba(26,101,159,0.1); border:1px solid rgba(26,101,159,0.3); text-align:center;">
            <div style="font-size:11px; color:var(--text-muted); font-weight:700;">CURRENT BALANCE</div>
            <div style="font-size:1.1rem; font-weight:800; color:#1A659F;">${fmtMoney(running)}</div>
          </div>
        </div>
        <div class="table-responsive" style="max-height:320px; overflow:auto;">
          <table class="tms-table" style="width:100%; font-size:0.82rem;">
            <thead><tr><th>Date</th><th>Category</th><th>Remarks</th><th style="text-align:right;">In</th><th style="text-align:right;">Out</th><th style="text-align:right;">Bal</th></tr></thead>
            <tbody>
              ${rows.length ? rows.map((r) => `
                <tr>
                  <td style="white-space:nowrap;">${esc(r.txDate || '')}</td>
                  <td>${esc(r.category || '')}</td>
                  <td>${esc(r.remarks || '—')}</td>
                  <td style="text-align:right; color:#059669;">${r.txType === 'credit' ? fmtMoney(r.amount) : ''}</td>
                  <td style="text-align:right; color:#dc2626;">${r.txType === 'debit' ? fmtMoney(r.amount) : ''}</td>
                  <td style="text-align:right; font-weight:700;">${fmtMoney(r.running)}</td>
                </tr>
              `).join('') : '<tr><td colspan="6" style="text-align:center; padding:22px; color:var(--text-muted);">No transactions recorded yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="btn-stmt-csv"><i data-lucide="download"></i> CSV</button>
        <button type="button" class="btn btn-primary" id="btn-stmt-pdf"><i data-lucide="printer"></i> Print PDF</button>
      `,
      maxWidth: '720px'
    });
    document.getElementById('btn-stmt-csv')?.addEventListener('click', () => {
      downloadCsv(`Statement-${student.admissionNo || student.id}.csv`, [
        ['Date', 'Type', 'Category', 'Mode', 'Amount', 'Status', 'Remarks', 'Running Balance'],
        ...rows.map((r) => [r.txDate || '', r.txType, r.category || '', r.paymentMode || '', r.amount, r.status, r.remarks || '', r.running.toFixed(2)])
      ]);
    });
    document.getElementById('btn-stmt-pdf')?.addEventListener('click', () => {
      const trs = rows.map((r) => `<tr><td>${esc(r.txDate)}</td><td>${esc(r.category)}</td><td>${esc(r.remarks || '—')}</td><td style="text-align:right;">${r.txType === 'credit' ? fmtMoney(r.amount) : ''}</td><td style="text-align:right;">${r.txType === 'debit' ? fmtMoney(r.amount) : ''}</td><td style="text-align:right; font-weight:700;">${fmtMoney(r.running)}</td></tr>`).join('');
      exportPdf(formatPdfFilename(`PocketMoney-${student.admissionNo || student.fullName}`), `Pocket Money Statement — ${student.fullName} (${student.admissionNo})`, `<p><strong>Collected:</strong> ${fmtMoney(totIn)} &nbsp;|&nbsp; <strong>Given:</strong> ${fmtMoney(totOut)} &nbsp;|&nbsp; <strong>Balance:</strong> ${fmtMoney(running)}</p><table style="width:100%; border-collapse:collapse; font-size:11px;" border="1" cellpadding="5"><thead><tr><th>Date</th><th>Category</th><th>Remarks</th><th>In</th><th>Out</th><th>Balance</th></tr></thead><tbody>${trs}</tbody></table>`);
    });
  }
}

export default PocketMoneyModule;
