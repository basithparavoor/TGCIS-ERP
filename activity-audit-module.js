/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Activity, Online Presence & Audit Logs Module
 * Adapted from INDUCCION's app/logs/page.tsx (integrated inside User & Permissions)
 */

import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { downloadCsv } from './export-utils.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

function fmtTs(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true
  });
}

function isOnlineNow(lastSeen) {
  if (!lastSeen) return false;
  const diff = Date.now() - new Date(lastSeen).getTime();
  return diff >= -30000 && diff <= 180000; // active within 3 minutes
}

function summarizeAudit(a) {
  const details = a.details || a.metadata || {};
  if (typeof details === 'string') return details.slice(0, 140);
  if (details && typeof details === 'object') {
    if (details.changes && typeof details.changes === 'object') {
      return Object.entries(details.changes).slice(0, 5).map(([k, v]) =>
        `${k}: "${v?.old ?? '—'}" → "${v?.new ?? '—'}"`
      ).join(' | ');
    }
    const entries = Object.entries(details).filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (entries.length) {
      return entries.slice(0, 5).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ').slice(0, 180);
    }
  }
  return a.description || a.message || '—';
}

export class ActivityAuditModule {
  static _tab = 'online';
  static _search = '';
  static _onlineFilter = 'all';
  static _moduleFilter = 'all';
  static _actionFilter = 'all';
  static _page = 1;
  static _pageSize = 10;

  static async render(container) {
    this._container = container;
    let profiles = [];
    let sessionLogs = [];
    let auditLogs = [];
    let attLogs = [];
    try {
      [profiles, sessionLogs, auditLogs, attLogs] = await Promise.all([
        dbService.select('profiles').catch(() => []),
        dbService.select('user_session_logs').catch(() => []),
        dbService.select('audit_logs').catch(() => []),
        dbService.select('attendance_records').catch(() => [])
      ]);
    } catch (e) {
      console.warn('Activity logs load error:', e);
    }

    const sortedUsers = [...(profiles || [])].sort((a, b) =>
      new Date(b.lastSeenAt || b.lastLoginAt || 0) - new Date(a.lastSeenAt || a.lastLoginAt || 0)
    );
    const sortedSessions = [...(sessionLogs || [])].sort((a, b) =>
      new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    ).slice(0, 400);
    const sortedAudit = [...(auditLogs || [])].sort((a, b) =>
      new Date(b.createdAt || b.timestamp || 0) - new Date(a.createdAt || a.timestamp || 0)
    ).slice(0, 400);
    const sortedAtt = [...(attLogs || [])].sort((a, b) =>
      new Date(b.updatedAt || b.createdAt || b.date || 0) - new Date(a.updatedAt || a.createdAt || a.date || 0)
    ).slice(0, 250);

    const onlineCount = sortedUsers.filter((u) => isOnlineNow(u.lastSeenAt)).length;
    const q = this._search.trim().toLowerCase();

    const filteredUsers = sortedUsers.filter((u) => {
      const online = isOnlineNow(u.lastSeenAt);
      if (this._onlineFilter === 'online' && !online) return false;
      if (this._onlineFilter === 'offline' && online) return false;
      if (!q) return true;
      return [u.fullName || u.name, u.email, u.role].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const filteredLogins = sortedSessions.filter((r) => {
      if (!q) return true;
      return [r.userName, r.userEmail, r.userRole, r.eventType, r.userAgent].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const modules = Array.from(new Set(sortedAudit.map((a) => a.module || a.tableName || 'SYSTEM').filter(Boolean))).sort();
    const actions = Array.from(new Set(sortedAudit.map((a) => a.action || a.event || '').filter(Boolean))).sort();

    const filteredAudit = sortedAudit.filter((a) => {
      const mod = a.module || a.tableName || 'SYSTEM';
      const act = a.action || a.event || '';
      if (this._moduleFilter !== 'all' && mod !== this._moduleFilter) return false;
      if (this._actionFilter !== 'all' && act !== this._actionFilter) return false;
      if (!q) return true;
      return [act, mod, a.actorName || a.userName || a.userEmail, a.recordId, summarizeAudit(a)]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const filteredAtt = sortedAtt.filter((a) => {
      if (!q) return true;
      return [a.studentName, a.studentId, a.status, a.method, a.markedBy, a.sessionLabel || a.period]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    const currentList = this._tab === 'online' ? filteredUsers
      : this._tab === 'logins' ? filteredLogins
      : this._tab === 'audit' ? filteredAudit
      : filteredAtt;

    const totalPages = Math.max(1, Math.ceil(currentList.length / this._pageSize));
    if (this._page > totalPages) this._page = 1;
    const paged = currentList.slice((this._page - 1) * this._pageSize, this._page * this._pageSize);

    container.innerHTML = `
      <div class="kpi-grid" style="margin-bottom:18px;">
        ${UIComponents.renderKpiCard({ title: 'Online Now', value: onlineCount, icon: 'wifi', color: 'emerald', subtitle: 'Active ≤ 3 min' })}
        ${UIComponents.renderKpiCard({ title: 'Login Events', value: sortedSessions.length, icon: 'log-in', color: 'blue', subtitle: 'Recent Sessions' })}
        ${UIComponents.renderKpiCard({ title: 'Audit Trail', value: sortedAudit.length, icon: 'file-clock', color: 'purple', subtitle: 'Recorded Actions' })}
        ${UIComponents.renderKpiCard({ title: 'Attendance Marks', value: sortedAtt.length, icon: 'clipboard-check', color: 'amber', subtitle: 'Timestamped Scans' })}
      </div>

      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Activity, Online Users &amp; Audit Logs</h3>
              <p class="card-desc" style="margin-top:2px;">Real-time user presence, login/logout trail, system edits, and attendance timestamps.</p>
            </div>
            <div class="ind-roster-controls">
              <button type="button" class="btn btn-secondary btn-sm" id="act-export-csv"><i data-lucide="download"></i> Export CSV</button>
              <button type="button" class="btn btn-primary btn-sm" id="act-refresh"><i data-lucide="refresh-cw"></i> Refresh</button>
            </div>
          </div>
        </div>

        <!-- INDUCCION 4-Tab Bar -->
        <div class="tms-segmented-tabs" style="margin-bottom:14px;">
          <button type="button" class="tms-tab-pill ${this._tab === 'online' ? 'active' : ''}" data-act-tab="online">
            <i data-lucide="wifi"></i><span>Online Presence</span><span class="tab-badge">${onlineCount}/${sortedUsers.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'logins' ? 'active' : ''}" data-act-tab="logins">
            <i data-lucide="history"></i><span>Login History</span><span class="tab-badge">${sortedSessions.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'audit' ? 'active' : ''}" data-act-tab="audit">
            <i data-lucide="file-clock"></i><span>Audit &amp; Edit Trail</span><span class="tab-badge">${sortedAudit.length}</span>
          </button>
          <button type="button" class="tms-tab-pill ${this._tab === 'timestamps' ? 'active' : ''}" data-act-tab="timestamps">
            <i data-lucide="clipboard-check"></i><span>Attendance Timestamps</span><span class="tab-badge">${sortedAtt.length}</span>
          </button>
        </div>

        <!-- Filters -->
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:14px;">
          ${this._tab === 'online' ? `
            <select class="form-select no-custom-select" id="act-online-filter" data-no-enhance="true" style="height:36px; width:auto; min-width:130px; border-radius:10px;">
              <option value="all" ${this._onlineFilter === 'all' ? 'selected' : ''}>All Users</option>
              <option value="online" ${this._onlineFilter === 'online' ? 'selected' : ''}>● Online Only</option>
              <option value="offline" ${this._onlineFilter === 'offline' ? 'selected' : ''}>Offline</option>
            </select>
          ` : ''}
          ${this._tab === 'audit' ? `
            <select class="form-select no-custom-select" id="act-module-filter" data-no-enhance="true" style="height:36px; width:auto; min-width:140px; border-radius:10px;">
              <option value="all" ${this._moduleFilter === 'all' ? 'selected' : ''}>All Modules</option>
              ${modules.map((m) => `<option value="${esc(m)}" ${this._moduleFilter === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
            <select class="form-select no-custom-select" id="act-action-filter" data-no-enhance="true" style="height:36px; width:auto; min-width:140px; border-radius:10px;">
              <option value="all" ${this._actionFilter === 'all' ? 'selected' : ''}>All Actions</option>
              ${actions.map((ac) => `<option value="${esc(ac)}" ${this._actionFilter === ac ? 'selected' : ''}>${esc(ac)}</option>`).join('')}
            </select>
          ` : ''}
          <input type="text" class="form-input" id="act-search" placeholder="Search user, action, module, record..." value="${esc(this._search)}" style="max-width:280px; height:36px; border-radius:10px;">
        </div>

        <div class="table-responsive">
          ${this._renderTable(paged)}
        </div>

        <div id="act-pagination" style="margin-top:12px;">
          ${renderTablePagination({
            page: this._page,
            pageSize: this._pageSize,
            totalItems: currentList.length,
            pageSizeOptions: [10, 25, 50, 100],
            idPrefix: 'act-pg'
          })}
        </div>
      </div>
    `;

    this._bindEvents(container, { filteredUsers, filteredLogins, filteredAudit, filteredAtt });
    UIComponents.refreshIcons();
  }

  static _renderTable(paged) {
    if (this._tab === 'online') {
      return `
        <table class="tms-table" style="width:100%;">
          <thead><tr><th>USER</th><th>ROLE</th><th>STATUS</th><th>LAST LOGIN</th><th>LAST LOGOUT</th><th>LAST ACTIVE</th></tr></thead>
          <tbody>
            ${paged.length ? paged.map((u) => {
              const online = isOnlineNow(u.lastSeenAt);
              return `
                <tr>
                  <td>
                    <div style="font-weight:700;">${esc(u.fullName || u.name || 'User')}</div>
                    <div style="font-size:0.74rem; color:var(--text-muted);">${esc(u.email || '—')}</div>
                  </td>
                  <td><span class="badge badge-info">${esc(u.role || 'pending')}</span></td>
                  <td>${online ? '<span class="badge badge-success">● Online</span>' : '<span class="badge badge-secondary">Offline</span>'}</td>
                  <td style="font-size:0.8rem;">${fmtTs(u.lastLoginAt)}</td>
                  <td style="font-size:0.8rem;">${fmtTs(u.lastLogoutAt)}</td>
                  <td style="font-size:0.8rem;">${fmtTs(u.lastSeenAt)}</td>
                </tr>
              `;
            }).join('') : '<tr><td colspan="6" style="text-align:center; padding:26px; color:var(--text-muted);">No matching accounts found.</td></tr>'}
          </tbody>
        </table>
      `;
    }
    if (this._tab === 'logins') {
      return `
        <table class="tms-table" style="width:100%;">
          <thead><tr><th>TIMESTAMP</th><th>USER</th><th>ROLE</th><th>EVENT</th><th>DEVICE / BROWSER</th></tr></thead>
          <tbody>
            ${paged.length ? paged.map((r) => `
              <tr>
                <td style="font-size:0.8rem;">${fmtTs(r.createdAt)}</td>
                <td>
                  <div style="font-weight:700;">${esc(r.userName || '—')}</div>
                  <div style="font-size:0.74rem; color:var(--text-muted);">${esc(r.userEmail || '')}</div>
                </td>
                <td><span class="badge badge-secondary">${esc(r.userRole || '—')}</span></td>
                <td><span class="badge ${r.eventType === 'logout' ? 'badge-warning' : 'badge-success'}">${esc((r.eventType || 'login').toUpperCase())}</span></td>
                <td style="font-size:0.74rem; color:var(--text-muted); max-width:240px; overflow:hidden; text-overflow:ellipsis;">${esc(r.userAgent || '—')}</td>
              </tr>
            `).join('') : '<tr><td colspan="5" style="text-align:center; padding:26px; color:var(--text-muted);">No login/logout history logged yet.</td></tr>'}
          </tbody>
        </table>
      `;
    }
    if (this._tab === 'audit') {
      return `
        <table class="tms-table" style="width:100%;">
          <thead><tr><th>TIMESTAMP</th><th>ACTOR</th><th>MODULE</th><th>ACTION</th><th>DETAILS</th><th style="text-align:right;">VIEW</th></tr></thead>
          <tbody>
            ${paged.length ? paged.map((a, idx) => `
              <tr>
                <td style="font-size:0.78rem;">${fmtTs(a.createdAt || a.timestamp)}</td>
                <td style="font-weight:600; font-size:0.82rem;">${esc(a.actorName || a.userName || a.userEmail || 'System')}</td>
                <td><span class="badge badge-secondary">${esc(a.module || a.tableName || 'SYSTEM')}</span></td>
                <td><span class="badge badge-info">${esc(a.action || a.event || 'EVENT')}</span></td>
                <td style="font-size:0.78rem; max-width:280px; color:var(--text-muted);">${esc(summarizeAudit(a))}</td>
                <td style="text-align:right;">
                  <button type="button" class="btn btn-secondary btn-sm act-view-json" data-idx="${idx}"><i data-lucide="eye"></i></button>
                </td>
              </tr>
            `).join('') : '<tr><td colspan="6" style="text-align:center; padding:26px; color:var(--text-muted);">No audit log records match these filters.</td></tr>'}
          </tbody>
        </table>
      `;
    }
    return `
      <table class="tms-table" style="width:100%;">
        <thead><tr><th>TIMESTAMP</th><th>STUDENT</th><th>SESSION / PERIOD</th><th>STATUS</th><th>METHOD</th><th>MARKED BY</th></tr></thead>
        <tbody>
          ${paged.length ? paged.map((a) => `
            <tr>
              <td style="font-size:0.8rem;">${fmtTs(a.updatedAt || a.createdAt || a.date)}</td>
              <td style="font-weight:700;">${esc(a.studentName || a.studentId || '—')}</td>
              <td style="font-size:0.82rem;">${esc(a.sessionLabel || a.period || a.date || '—')}</td>
              <td><span class="badge ${String(a.status || '').toLowerCase() === 'present' ? 'badge-success' : 'badge-warning'}">${esc(a.status || '—')}</span></td>
              <td style="font-size:0.78rem;">${esc(a.method || 'Manual')}</td>
              <td style="font-size:0.8rem;">${esc(a.markedBy || 'Staff')}</td>
            </tr>
          `).join('') : '<tr><td colspan="6" style="text-align:center; padding:26px; color:var(--text-muted);">No attendance timestamps found.</td></tr>'}
        </tbody>
      </table>
    `;
  }

  static _bindEvents(container, { filteredUsers, filteredLogins, filteredAudit, filteredAtt }) {
    container.querySelector('#act-refresh')?.addEventListener('click', () => this.render(container));
    container.querySelectorAll('[data-act-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._tab = btn.dataset.actTab;
        this._page = 1;
        this.render(container);
      });
    });

    container.querySelector('#act-online-filter')?.addEventListener('change', (e) => {
      this._onlineFilter = e.target.value;
      this._page = 1;
      this.render(container);
    });
    container.querySelector('#act-module-filter')?.addEventListener('change', (e) => {
      this._moduleFilter = e.target.value;
      this._page = 1;
      this.render(container);
    });
    container.querySelector('#act-action-filter')?.addEventListener('change', (e) => {
      this._actionFilter = e.target.value;
      this._page = 1;
      this.render(container);
    });

    let t = null;
    container.querySelector('#act-search')?.addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        this._search = e.target.value;
        this._page = 1;
        this.render(container);
      }, 220);
    });

    const pagedAudit = filteredAudit.slice((this._page - 1) * this._pageSize, this._page * this._pageSize);
    container.querySelectorAll('.act-view-json').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = pagedAudit[Number(btn.dataset.idx)];
        if (!rec) return;
        UIComponents.openModal({
          title: `Audit Record — ${rec.action || 'EVENT'}`,
          bodyHtml: `<pre style="background:#0f172a; color:#e2e8f0; padding:14px; border-radius:12px; font-size:0.78rem; overflow:auto; max-height:60vh;">${esc(JSON.stringify(rec, null, 2))}</pre>`,
          footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>`,
          maxWidth: '640px'
        });
      });
    });

    container.querySelector('#act-export-csv')?.addEventListener('click', () => {
      if (this._tab === 'online') {
        downloadCsv('TGCIS-Online-Presence.csv', [
          ['Name', 'Email', 'Role', 'Status', 'Last Login', 'Last Logout', 'Last Active'],
          ...filteredUsers.map((u) => [u.fullName || u.name || '', u.email || '', u.role || '', isOnlineNow(u.lastSeenAt) ? 'Online' : 'Offline', fmtTs(u.lastLoginAt), fmtTs(u.lastLogoutAt), fmtTs(u.lastSeenAt)])
        ]);
      } else if (this._tab === 'logins') {
        downloadCsv('TGCIS-Login-History.csv', [
          ['Timestamp', 'User', 'Email', 'Role', 'Event', 'Device'],
          ...filteredLogins.map((r) => [fmtTs(r.createdAt), r.userName || '', r.userEmail || '', r.userRole || '', r.eventType || '', r.userAgent || ''])
        ]);
      } else if (this._tab === 'audit') {
        downloadCsv('TGCIS-Audit-Logs.csv', [
          ['Timestamp', 'Actor', 'Module', 'Action', 'Summary'],
          ...filteredAudit.map((a) => [fmtTs(a.createdAt || a.timestamp), a.actorName || a.userName || 'System', a.module || a.tableName || '', a.action || '', summarizeAudit(a)])
        ]);
      } else {
        downloadCsv('TGCIS-Attendance-Timestamps.csv', [
          ['Timestamp', 'Student', 'Session', 'Status', 'Method', 'Marked By'],
          ...filteredAtt.map((a) => [fmtTs(a.updatedAt || a.createdAt || a.date), a.studentName || a.studentId || '', a.sessionLabel || a.period || '', a.status || '', a.method || '', a.markedBy || ''])
        ]);
      }
      UIComponents.showToast('Logs exported to CSV.', 'success');
    });

    bindPaginationEvents(container.querySelector('#act-pagination'), {
      onPageChange: (p) => { this._page = p; this.render(container); },
      onPageSizeChange: (sz) => { this._pageSize = sz; this._page = 1; this.render(container); }
    });
  }
}

export default ActivityAuditModule;
