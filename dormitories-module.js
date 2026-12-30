/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Dormitories & Seats Module
 * Adapted from INDUCCION's app/dormitories/page.tsx (TGCIS Royal Blue + Dark Hall Mode)
 */

import { dbService } from './supabase-client.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { downloadCsv } from './export-utils.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

function getSeatLabel(dorm, idx) {
  const custom = Array.isArray(dorm.seatNumbers) ? dorm.seatNumbers[idx - 1] : null;
  if (custom && String(custom).trim()) return String(custom).trim();
  const num = Number(dorm.seatStartNumber || 1) + idx - 1;
  return `${dorm.seatPrefix || ''}${String(num).padStart(2, '0')}`;
}

function buildSeatSequence(maxSeats, prefix = '', startNum = 1) {
  const count = Math.max(1, Math.min(500, Number(maxSeats || 1)));
  const start = Number(startNum || 1);
  return Array.from({ length: count }, (_, i) => `${prefix}${String(start + i).padStart(2, '0')}`);
}

export class DormitoriesModule {
  static _dorms = [];
  static _students = [];
  static _filters = { search: '', dorm: 'all', state: 'all', gender: 'all' };
  static _page = 1;
  static _pageSize = 10;

  static async render(container) {
    this._container = container;
    let rawDorms = [];
    let rawStudents = [];
    try {
      [rawDorms, rawStudents] = await Promise.all([
        dbService.select('dormitories'),
        dbService.select('students')
      ]);
    } catch (e) {
      console.warn('Dormitories load error:', e);
    }

    const activeSchoolId = institutionService.getActiveSchoolId();
    this._dorms = (rawDorms || [])
      .filter((d) => !activeSchoolId || activeSchoolId === 'all' || !d.schoolId || d.schoolId === activeSchoolId)
      .sort((a, b) => Number(a.displayOrder || 1) - Number(b.displayOrder || 1));

    this._students = institutionService.filterByActiveSchool(rawStudents || [])
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));

    const dormMap = new Map(this._dorms.map((d) => [d.id, d]));
    const occupantsByDorm = new Map();
    this._students.forEach((s) => {
      if (!s.dormitoryId || !s.dormSeatIndex) return;
      if (!occupantsByDorm.has(s.dormitoryId)) occupantsByDorm.set(s.dormitoryId, new Map());
      occupantsByDorm.get(s.dormitoryId).set(Number(s.dormSeatIndex), s);
    });

    const totalCapacity = this._dorms.reduce((sum, d) => sum + Number(d.maxSeats || 0), 0);
    const occupiedCount = this._students.filter((s) => Boolean(s.dormitoryId)).length;
    const emptySeatsCount = Math.max(0, totalCapacity - occupiedCount);
    const unassignedCount = this._students.filter((s) => !s.dormitoryId).length;

    const filter = this._filters;
    const q = (filter.search || '').trim().toLowerCase();
    const filteredStudents = this._students.filter((s) => {
      if (filter.dorm !== 'all') {
        if (filter.dorm === '__missing__' && s.dormitoryId) return false;
        if (filter.dorm !== '__missing__' && s.dormitoryId !== filter.dorm) return false;
      }
      if (filter.state === 'assigned' && !s.dormitoryId) return false;
      if (filter.state === 'unassigned' && s.dormitoryId) return false;
      if (filter.gender !== 'all') {
        const g = String(s.gender || '').toUpperCase();
        if (filter.gender === 'MALE' && !['MALE', 'BOY', 'M'].includes(g)) return false;
        if (filter.gender === 'FEMALE' && !['FEMALE', 'GIRL', 'F'].includes(g)) return false;
      }
      if (!q) return true;
      const dName = s.dormitoryId ? (dormMap.get(s.dormitoryId)?.roomName || '') : '';
      return [s.fullName, s.admissionNo, s.dormSeatNo, dName, s.level, s.grade]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });

    const totalPages = Math.max(1, Math.ceil(filteredStudents.length / this._pageSize));
    if (this._page > totalPages) this._page = 1;
    const pagedStudents = filteredStudents.slice((this._page - 1) * this._pageSize, this._page * this._pageSize);

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Dormitories & Seats',
          subtitle: 'Manage hostel rooms, numbered bed/seat layouts, instant click-to-assign occupancy, and student bed transfers.',
          breadcrumbs: [{ label: 'Dormitories & Seats' }],
          badge: `${occupiedCount} / ${totalCapacity} Occupied`,
          actionsHtml: `
            <button type="button" class="btn btn-secondary" id="btn-dorm-export"><i data-lucide="download"></i> Export CSV</button>
            <button type="button" class="btn btn-secondary" id="btn-dorm-auto-assign"><i data-lucide="wand-2"></i> Auto-Assign Pending</button>
            <button type="button" class="btn btn-primary" id="btn-dorm-add"><i data-lucide="plus"></i> Add Dormitory</button>
          `
        })}

        <div class="kpi-grid" style="margin-bottom: 22px;">
          ${UIComponents.renderKpiCard({ title: 'Total Dormitories', value: this._dorms.length, icon: 'bed-double', color: 'blue', subtitle: 'Configured Rooms' })}
          ${UIComponents.renderKpiCard({ title: 'Total Bed Capacity', value: totalCapacity, icon: 'layout-grid', color: 'purple', subtitle: `${emptySeatsCount} Open Seat(s)` })}
          ${UIComponents.renderKpiCard({ title: 'Occupied Seats', value: occupiedCount, icon: 'check-circle-2', color: 'emerald', subtitle: totalCapacity ? `${Math.round((occupiedCount / totalCapacity) * 100)}% Filled` : '0% Filled' })}
          ${UIComponents.renderKpiCard({ title: 'Unassigned Students', value: unassignedCount, icon: 'users', color: unassignedCount > 0 ? 'amber' : 'blue', subtitle: 'Awaiting Bed Seat' })}
        </div>

        <!-- Visual Dormitory Room & Seat Grids -->
        <div style="display:flex; flex-direction:column; gap:16px; margin-bottom:22px;">
          ${this._dorms.length ? this._dorms.map((d) => {
            const occ = occupantsByDorm.get(d.id) || new Map();
            const max = Math.max(1, Number(d.maxSeats || 1));
            const used = occ.size;
            const pct = Math.min(100, Math.round((used / max) * 100));
            const scopeBadge = d.genderScope === 'FEMALE'
              ? '<span class="badge badge-danger">Girls</span>'
              : d.genderScope === 'MALE'
              ? '<span class="badge badge-info">Boys</span>'
              : '<span class="badge badge-secondary">All</span>';
            const seatTiles = [];
            for (let i = 1; i <= max; i++) {
              const st = occ.get(i);
              const lbl = getSeatLabel(d, i);
              if (st) {
                seatTiles.push(`
                  <button type="button" class="ind-seat-tile is-occupied" data-transfer-student="${esc(st.id)}" title="${esc(st.fullName)} (${esc(st.admissionNo)}) — Click to transfer or unassign">
                    <span class="ind-seat-no">${esc(lbl)}</span>
                    <span class="ind-seat-name">${esc(st.fullName)}</span>
                    <span class="ind-seat-id">${esc(st.admissionNo || '')}</span>
                  </button>
                `);
              } else {
                seatTiles.push(`
                  <button type="button" class="ind-seat-tile is-empty" data-assign-dorm="${esc(d.id)}" data-assign-idx="${i}" data-assign-label="${esc(lbl)}" title="Empty seat ${esc(lbl)} — Click to assign a student">
                    <span class="ind-seat-no">${esc(lbl)}</span>
                    <span class="ind-seat-add">+ Assign</span>
                  </button>
                `);
              }
            }
            return `
              <div class="card ind-dorm-card">
                <div class="card-header" style="margin-bottom:14px;">
                  <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; min-width:0;">
                    <div class="ind-dorm-icon"><i data-lucide="bed-double" style="width:18px;height:18px;"></i></div>
                    <div>
                      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <h3 class="card-title" style="margin:0;">${esc(d.roomName)}</h3>
                        ${scopeBadge}
                      </div>
                      <p class="card-desc" style="margin:2px 0 0;">
                        ${used} / ${max} beds occupied (${pct}%)${d.notes ? ' · ' + esc(d.notes) : ''}
                      </p>
                    </div>
                  </div>
                  <div style="display:flex; gap:6px; align-items:center;">
                    <button type="button" class="btn btn-secondary btn-sm btn-edit-dorm" data-id="${esc(d.id)}" title="Edit dormitory & custom seat labels"><i data-lucide="pencil"></i> Edit</button>
                    <button type="button" class="btn btn-secondary btn-sm btn-del-dorm" data-id="${esc(d.id)}" style="color:#ef4444;" title="Delete dormitory"><i data-lucide="trash-2"></i></button>
                  </div>
                </div>
                <div class="ind-dorm-progress"><div class="ind-dorm-progress-bar" style="width:${pct}%;"></div></div>
                <div class="ind-seat-grid">${seatTiles.join('')}</div>
              </div>
            `;
          }).join('') : `
            <div class="card" style="text-align:center; padding:40px 20px;">
              <div style="width:52px; height:52px; border-radius:14px; background:rgba(26,101,159,0.1); color:#1A659F; display:flex; align-items:center; justify-content:center; margin:0 auto 12px;">
                <i data-lucide="bed-double" style="width:26px;height:26px;"></i>
              </div>
              <h3 style="margin:0 0 6px; font-size:1.05rem;">No Dormitories Configured Yet</h3>
              <p style="margin:0 0 16px; color:var(--text-muted); font-size:0.86rem;">
                Create hostel rooms with numbered seats (e.g., D1-01 to D1-20) to visually manage student beds.
              </p>
              <button type="button" class="btn btn-primary" id="btn-dorm-empty-add"><i data-lucide="plus"></i> Create First Dormitory</button>
            </div>
          `}
        </div>

        <!-- Student Bed Directory Table & Filters -->
        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">Student Bed Allocation Directory</h3>
                <p class="card-desc" style="margin-top:2px;">Search, filter, assign, or transfer dormitory beds across all enrolled students.</p>
              </div>
              <div class="ind-roster-controls">
                <select class="form-select no-custom-select" id="dorm-filter-room" data-no-enhance="true" style="height:38px; min-width:136px; border-radius:12px;">
                  <option value="all" ${filter.dorm === 'all' ? 'selected' : ''}>All Rooms</option>
                  <option value="__missing__" ${filter.dorm === '__missing__' ? 'selected' : ''}>Missing Bed (${unassignedCount})</option>
                  ${this._dorms.map((d) => `<option value="${esc(d.id)}" ${filter.dorm === d.id ? 'selected' : ''}>${esc(d.roomName)}</option>`).join('')}
                </select>
                <select class="form-select no-custom-select" id="dorm-filter-state" data-no-enhance="true" style="height:38px; min-width:128px; border-radius:12px;">
                  <option value="all" ${filter.state === 'all' ? 'selected' : ''}>All Status</option>
                  <option value="assigned" ${filter.state === 'assigned' ? 'selected' : ''}>Assigned (${occupiedCount})</option>
                  <option value="unassigned" ${filter.state === 'unassigned' ? 'selected' : ''}>Unassigned (${unassignedCount})</option>
                </select>
                <input type="text" class="form-input ind-roster-search" id="dorm-filter-search" placeholder="Search name, ID, seat..." value="${esc(filter.search)}">
              </div>
            </div>
          </div>

          <div class="table-responsive ind-desktop-table-wrap ind-mode-active">
            <table class="tms-table" style="width:100%;">
              <thead>
                <tr>
                  <th>STUDENT</th>
                  <th>ID NUMBER</th>
                  <th>LEVEL / CLASS</th>
                  <th>DORMITORY</th>
                  <th>SEAT / BED</th>
                  <th style="text-align:right;">ACTION</th>
                </tr>
              </thead>
              <tbody>
                ${pagedStudents.length ? pagedStudents.map((s) => {
                  const d = s.dormitoryId ? dormMap.get(s.dormitoryId) : null;
                  return `
                    <tr>
                      <td style="font-weight:700;">${esc(s.fullName)}</td>
                      <td><span class="tms-id-badge">${esc(s.admissionNo || '—')}</span></td>
                      <td>
                        ${s.level ? `<span class="badge badge-info">${esc(s.level)}</span>` : ''}
                        <span style="color:var(--text-muted); font-size:0.8rem; margin-left:4px;">${esc(s.grade || 'No class')}</span>
                      </td>
                      <td>${d ? `<strong>${esc(d.roomName)}</strong>` : '<span style="color:var(--text-muted); font-style:italic;">Unassigned</span>'}</td>
                      <td>${s.dormSeatNo ? `<span class="badge badge-success font-mono">${esc(s.dormSeatNo)}</span>` : '—'}</td>
                      <td style="text-align:right;">
                        <button type="button" class="btn btn-secondary btn-sm" data-transfer-student="${esc(s.id)}">
                          <i data-lucide="arrow-right-left"></i> ${d ? 'Transfer' : 'Assign Bed'}
                        </button>
                      </td>
                    </tr>
                  `;
                }).join('') : `<tr><td colspan="6" style="text-align:center; color:var(--text-muted); padding:28px;">No matching students found.</td></tr>`}
              </tbody>
            </table>
          </div>

          <!-- Mobile Stacked List -->
          <div class="ind-mobile-list ind-mode-active">
            ${pagedStudents.length ? pagedStudents.map((s) => {
              const d = s.dormitoryId ? dormMap.get(s.dormitoryId) : null;
              return `
                <div class="ind-mobile-row">
                  <div class="ind-mobile-row-top">
                    <div style="min-width:0;">
                      <div class="ind-mobile-row-title">${esc(s.fullName)}</div>
                      <div class="ind-mobile-row-sub">${esc(s.level || 'No Level')} · ${esc(s.grade || 'No class')}</div>
                    </div>
                    <span class="tms-id-badge">${esc(s.admissionNo || '—')}</span>
                  </div>
                  <div class="ind-mobile-row-meta">
                    <span>${d ? `<strong>${esc(d.roomName)}</strong> · <span class="badge badge-success">${esc(s.dormSeatNo || 'Assigned')}</span>` : '<span style="color:var(--text-muted);">No bed assigned</span>'}</span>
                    <button type="button" class="btn btn-secondary btn-sm" data-transfer-student="${esc(s.id)}">${d ? 'Transfer' : 'Assign'}</button>
                  </div>
                </div>
              `;
            }).join('') : '<div style="padding:24px; text-align:center; color:var(--text-muted);">No matching students found.</div>'}
          </div>

          <div id="dorm-pagination" style="margin-top:12px;">
            ${renderTablePagination({
              page: this._page,
              pageSize: this._pageSize,
              totalItems: filteredStudents.length,
              pageSizeOptions: [10, 25, 50, 100],
              idPrefix: 'dorm-pg'
            })}
          </div>
        </div>
      </div>
    `;

    this._bindEvents(container, dormMap, occupantsByDorm, filteredStudents);
    UIComponents.refreshIcons();
  }

  static _bindEvents(container, dormMap, occupantsByDorm, filteredStudents) {
    container.querySelector('#btn-dorm-add')?.addEventListener('click', () => this.openDormModal(null));
    container.querySelector('#btn-dorm-empty-add')?.addEventListener('click', () => this.openDormModal(null));
    container.querySelector('#btn-dorm-auto-assign')?.addEventListener('click', () => this.autoAssignPending());
    container.querySelector('#btn-dorm-export')?.addEventListener('click', () => {
      const header = ['Admission No', 'Student Name', 'Level', 'School Class', 'Dormitory', 'Seat / Bed', 'Guardian Phone'];
      const rows = filteredStudents.map((s) => [
        s.admissionNo || '',
        s.fullName || '',
        s.level || '',
        s.grade || '',
        s.dormitoryId ? (dormMap.get(s.dormitoryId)?.roomName || '') : 'Unassigned',
        s.dormSeatNo || '',
        s.guardianPhone || ''
      ]);
      downloadCsv(`TGCIS-Dormitories-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...rows]);
      UIComponents.showToast('Dormitory seat list exported.', 'success');
    });

    container.querySelectorAll('.btn-edit-dorm').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = this._dorms.find((x) => x.id === btn.dataset.id);
        if (d) this.openDormModal(d);
      });
    });

    container.querySelectorAll('.btn-del-dorm').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const d = this._dorms.find((x) => x.id === btn.dataset.id);
        if (!d) return;
        const ok = await UIComponents.confirm({
          title: `Delete "${d.roomName}"?`,
          message: 'Any students currently assigned to this room will become unassigned.',
          confirmText: 'Delete Dormitory',
          type: 'danger',
          icon: 'trash-2'
        });
        if (!ok) return;
        // Clear students assigned to this dorm
        const assigned = this._students.filter((s) => s.dormitoryId === d.id);
        for (const s of assigned) {
          // eslint-disable-next-line no-await-in-loop
          await dbService.update('students', s.id, { dormitoryId: null, dormSeatIndex: null, dormSeatNo: null });
        }
        await dbService.delete('dormitories', d.id);
        await auditService.log('DORMITORY_DELETED', 'DORMITORIES', { roomName: d.roomName }, d.id);
        UIComponents.showToast(`Deleted "${d.roomName}".`, 'success');
        await this.render(container);
      });
    });

    // Click occupied seat or Transfer button
    container.querySelectorAll('[data-transfer-student]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = this._students.find((x) => x.id === btn.dataset.transferStudent);
        if (st) this.openTransferModal(st, dormMap, occupantsByDorm);
      });
    });

    // Click empty seat -> Quick picker
    container.querySelectorAll('[data-assign-dorm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = dormMap.get(btn.dataset.assignDorm);
        if (d) this.openEmptySeatPicker(d, Number(btn.dataset.assignIdx), btn.dataset.assignLabel);
      });
    });

    // Filters
    const roomSel = container.querySelector('#dorm-filter-room');
    const stateSel = container.querySelector('#dorm-filter-state');
    const searchEl = container.querySelector('#dorm-filter-search');

    roomSel?.addEventListener('change', () => {
      this._filters.dorm = roomSel.value;
      this._page = 1;
      this.render(container);
    });
    stateSel?.addEventListener('change', () => {
      this._filters.state = stateSel.value;
      this._page = 1;
      this.render(container);
    });
    let searchTimer = null;
    searchEl?.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        this._filters.search = searchEl.value;
        this._page = 1;
        this.render(container);
      }, 220);
    });

    bindPaginationEvents(container.querySelector('#dorm-pagination'), {
      onPageChange: (p) => { this._page = p; this.render(container); },
      onPageSizeChange: (sz) => { this._pageSize = sz; this._page = 1; this.render(container); }
    });
  }

  static openDormModal(dorm) {
    const isEdit = Boolean(dorm && dorm.id);
    const nextOrder = this._dorms.length + 1;
    const initialPrefix = isEdit ? (dorm.seatPrefix || '') : `D${nextOrder}-`;
    const initialMax = isEdit ? Number(dorm.maxSeats || 20) : 20;
    const initialStart = isEdit ? Number(dorm.seatStartNumber || 1) : 1;
    let labels = isEdit && Array.isArray(dorm.seatNumbers) && dorm.seatNumbers.length
      ? Array.from({ length: initialMax }, (_, i) => getSeatLabel(dorm, i + 1))
      : buildSeatSequence(initialMax, initialPrefix, initialStart);

    const bodyHtml = `
      <form id="form-dorm-modal" onsubmit="return false;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px;">
          <div class="form-group" style="grid-column:1/-1;">
            <label class="form-label">Dormitory / Room Name *</label>
            <input class="form-input" id="dm-name" required value="${esc(dorm?.roomName || '')}" placeholder="e.g. Hall A / Room 101">
          </div>
          <div class="form-group">
            <label class="form-label">Gender Scope</label>
            <select class="form-select" id="dm-gender">
              <option value="ALL" ${(dorm?.genderScope || 'ALL') === 'ALL' ? 'selected' : ''}>All Students</option>
              <option value="MALE" ${dorm?.genderScope === 'MALE' ? 'selected' : ''}>Boys Only</option>
              <option value="FEMALE" ${dorm?.genderScope === 'FEMALE' ? 'selected' : ''}>Girls Only</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Total Beds / Seats *</label>
            <input type="number" class="form-input" id="dm-max" min="1" max="500" value="${initialMax}">
          </div>
          <div class="form-group">
            <label class="form-label">Seat Prefix</label>
            <input class="form-input font-mono" id="dm-prefix" value="${esc(initialPrefix)}" placeholder="e.g. D1- or B-">
          </div>
          <div class="form-group">
            <label class="form-label">Start Number</label>
            <input type="number" class="form-input" id="dm-start" min="1" value="${initialStart}">
          </div>
          <div class="form-group">
            <label class="form-label">Display Order</label>
            <input type="number" class="form-input" id="dm-order" min="1" value="${Number(dorm?.displayOrder || nextOrder)}">
          </div>
          <div class="form-group">
            <label class="form-label">Notes (Optional)</label>
            <input class="form-input" id="dm-notes" value="${esc(dorm?.notes || '')}" placeholder="Floor, wing, warden...">
          </div>
        </div>
        <div style="margin-top:12px; padding:12px; border:1px solid var(--border-color); border-radius:12px; background:var(--bg-subtle, #f8fafc);">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong style="font-size:0.84rem;">Custom Bed / Seat Labels (${labels.length})</strong>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-dm-regen">Regenerate</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-dm-toggle-labels">Customize</button>
            </div>
          </div>
          <div id="dm-labels-grid" style="display:none; grid-template-columns:repeat(auto-fill, minmax(84px, 1fr)); gap:6px; margin-top:10px; max-height:170px; overflow-y:auto;"></div>
        </div>
      </form>
    `;

    UIComponents.openModal({
      title: isEdit ? `Edit Dormitory — ${dorm.roomName}` : 'Add New Dormitory',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-dm-save">${isEdit ? 'Save Changes' : 'Create Dormitory'}</button>
      `,
      maxWidth: '640px'
    });

    const renderLabelsGrid = () => {
      const grid = document.getElementById('dm-labels-grid');
      if (!grid) return;
      grid.innerHTML = labels.map((lbl, i) => `
        <input class="form-input font-mono dm-label-inp" data-idx="${i}" value="${esc(lbl)}" style="padding:5px 8px; font-size:0.78rem; min-height:32px; text-align:center;">
      `).join('');
      grid.querySelectorAll('.dm-label-inp').forEach((inp) => {
        inp.addEventListener('input', () => { labels[Number(inp.dataset.idx)] = inp.value; });
      });
    };

    document.getElementById('btn-dm-toggle-labels')?.addEventListener('click', () => {
      const grid = document.getElementById('dm-labels-grid');
      if (!grid) return;
      const show = grid.style.display === 'none';
      grid.style.display = show ? 'grid' : 'none';
      if (show) renderLabelsGrid();
    });

    document.getElementById('btn-dm-regen')?.addEventListener('click', () => {
      const max = Number(document.getElementById('dm-max')?.value || 20);
      const pfx = document.getElementById('dm-prefix')?.value || '';
      const st = Number(document.getElementById('dm-start')?.value || 1);
      labels = buildSeatSequence(max, pfx, st);
      renderLabelsGrid();
      UIComponents.showToast(`Generated ${labels.length} seat labels.`, 'info');
    });

    document.getElementById('btn-dm-save')?.addEventListener('click', async () => {
      const roomName = document.getElementById('dm-name')?.value.trim();
      const maxSeats = Math.max(1, Number(document.getElementById('dm-max')?.value || 20));
      if (!roomName) { UIComponents.showToast('Please enter a dormitory room name.', 'warning'); return; }
      const seatPrefix = document.getElementById('dm-prefix')?.value || '';
      const seatStartNumber = Math.max(1, Number(document.getElementById('dm-start')?.value || 1));
      const seatNumbers = Array.from({ length: maxSeats }, (_, i) => {
        const v = (labels[i] || '').trim();
        return v || `${seatPrefix}${String(seatStartNumber + i).padStart(2, '0')}`;
      });
      const payload = {
        schoolId: institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis'),
        roomName,
        genderScope: document.getElementById('dm-gender')?.value || 'ALL',
        maxSeats,
        seatPrefix,
        seatStartNumber,
        seatNumbers,
        displayOrder: Math.max(1, Number(document.getElementById('dm-order')?.value || 1)),
        notes: document.getElementById('dm-notes')?.value.trim() || null
      };

      if (isEdit) {
        await dbService.update('dormitories', dorm.id, payload);
        await auditService.log('DORMITORY_UPDATED', 'DORMITORIES', { roomName, maxSeats }, dorm.id);
      } else {
        await dbService.insert('dormitories', payload);
        await auditService.log('DORMITORY_CREATED', 'DORMITORIES', { roomName, maxSeats });
      }
      UIComponents.closeModal();
      UIComponents.showToast(isEdit ? `Updated "${roomName}".` : `Created "${roomName}" with ${maxSeats} beds.`, 'success');
      await this.render(this._container);
    });

    UIComponents.refreshIcons();
  }

  static openTransferModal(student, dormMap, occupantsByDorm) {
    if (!this._dorms.length) {
      UIComponents.showToast('Create at least one dormitory first.', 'warning');
      return;
    }
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-muted); margin-bottom:14px;">
        Assign or transfer bed for <strong style="color:var(--text-main);">${esc(student.fullName)}</strong> (${esc(student.admissionNo)}).
      </div>
      <div class="form-group" style="margin-bottom:12px;">
        <label class="form-label">Select Dormitory Room</label>
        <select class="form-select" id="tr-dorm">
          ${this._dorms.map((d) => `<option value="${esc(d.id)}" ${student.dormitoryId === d.id ? 'selected' : ''}>${esc(d.roomName)} (${(occupantsByDorm.get(d.id)?.size || 0)}/${d.maxSeats})</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Select Seat / Bed</label>
        <select class="form-select" id="tr-seat"></select>
      </div>
    `;

    UIComponents.openModal({
      title: student.dormitoryId ? 'Transfer / Manage Bed Seat' : 'Assign Dormitory Bed',
      bodyHtml,
      footerHtml: `
        ${student.dormitoryId ? `<button type="button" class="btn btn-secondary" id="btn-tr-unassign" style="color:#ef4444; margin-right:auto;">Unassign Bed</button>` : ''}
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-tr-save">Save Bed Seat</button>
      `,
      maxWidth: '500px'
    });

    const populateSeats = () => {
      const dormId = document.getElementById('tr-dorm')?.value;
      const seatSel = document.getElementById('tr-seat');
      const d = dormMap.get(dormId);
      if (!d || !seatSel) return;
      const occ = occupantsByDorm.get(d.id) || new Map();
      const opts = ['<option value="auto">Auto-pick next open seat</option>'];
      for (let i = 1; i <= Number(d.maxSeats || 1); i++) {
        const occSt = occ.get(i);
        const isOther = occSt && occSt.id !== student.id;
        const lbl = getSeatLabel(d, i);
        const sel = student.dormitoryId === d.id && Number(student.dormSeatIndex) === i ? 'selected' : '';
        opts.push(`<option value="${i}" ${isOther ? 'disabled' : ''} ${sel}>${esc(lbl)}${isOther ? ` (Occupied: ${esc(occSt.fullName)})` : (occSt ? ' (Current)' : ' — Open')}</option>`);
      }
      seatSel.innerHTML = opts.join('');
    };
    populateSeats();
    document.getElementById('tr-dorm')?.addEventListener('change', populateSeats);

    document.getElementById('btn-tr-unassign')?.addEventListener('click', async () => {
      await dbService.update('students', student.id, { dormitoryId: null, dormSeatIndex: null, dormSeatNo: null });
      await auditService.log('DORM_SEAT_UNASSIGNED', 'DORMITORIES', { student: student.fullName }, student.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Unassigned bed for ${student.fullName}.`, 'success');
      await this.render(this._container);
    });

    document.getElementById('btn-tr-save')?.addEventListener('click', async () => {
      const dormId = document.getElementById('tr-dorm')?.value;
      const rawIdx = document.getElementById('tr-seat')?.value;
      const d = dormMap.get(dormId);
      if (!d) return;
      const occ = occupantsByDorm.get(d.id) || new Map();
      let idx = rawIdx === 'auto' ? null : Number(rawIdx);
      if (!idx) {
        for (let i = 1; i <= Number(d.maxSeats || 1); i++) {
          const st = occ.get(i);
          if (!st || st.id === student.id) { idx = i; break; }
        }
      }
      if (!idx) {
        UIComponents.showToast(`No open seats left in "${d.roomName}".`, 'warning');
        return;
      }
      const seatLabel = getSeatLabel(d, idx);
      await dbService.update('students', student.id, { dormitoryId: d.id, dormSeatIndex: idx, dormSeatNo: seatLabel });
      await auditService.log('DORM_SEAT_ASSIGNED', 'DORMITORIES', { student: student.fullName, room: d.roomName, seat: seatLabel }, student.id);
      UIComponents.closeModal();
      UIComponents.showToast(`Assigned ${student.fullName} → ${d.roomName} (${seatLabel}).`, 'success');
      await this.render(this._container);
    });
  }

  static openEmptySeatPicker(dorm, seatIdx, seatLabel) {
    const unassigned = this._students.filter((s) => !s.dormitoryId);
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-muted); margin-bottom:12px;">
        Assign a student to <strong>${esc(dorm.roomName)}</strong> — Seat <span class="badge badge-info font-mono">${esc(seatLabel)}</span>.
      </div>
      <input type="text" class="form-input" id="slot-search-inp" placeholder="Search unassigned student name or ID..." style="margin-bottom:12px;">
      <div id="slot-candidates" style="max-height:280px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;"></div>
    `;
    UIComponents.openModal({
      title: `Assign Seat ${seatLabel}`,
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>`,
      maxWidth: '500px'
    });

    const renderList = (q = '') => {
      const box = document.getElementById('slot-candidates');
      if (!box) return;
      const needle = q.trim().toLowerCase();
      const matches = unassigned.filter((s) => !needle || `${s.fullName} ${s.admissionNo} ${s.level || ''}`.toLowerCase().includes(needle));
      if (!matches.length) {
        box.innerHTML = `<div style="padding:20px; text-align:center; color:var(--text-muted); font-size:0.84rem;">No unassigned students matching "${esc(q)}".</div>`;
        return;
      }
      box.innerHTML = matches.slice(0, 40).map((s) => `
        <button type="button" class="ind-picker-row" data-pick-stu="${esc(s.id)}">
          <div>
            <div style="font-weight:700; font-size:0.88rem;">${esc(s.fullName)}</div>
            <div style="font-size:0.75rem; color:var(--text-muted);">${esc(s.admissionNo)} · ${esc(s.level || 'No Level')}</div>
          </div>
          <span class="badge badge-info">+ Place</span>
        </button>
      `).join('');
      box.querySelectorAll('[data-pick-stu]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const st = this._students.find((x) => x.id === btn.dataset.pickStu);
          if (!st) return;
          await dbService.update('students', st.id, { dormitoryId: dorm.id, dormSeatIndex: seatIdx, dormSeatNo: seatLabel });
          await auditService.log('DORM_SEAT_ASSIGNED', 'DORMITORIES', { student: st.fullName, room: dorm.roomName, seat: seatLabel }, st.id);
          UIComponents.closeModal();
          UIComponents.showToast(`Placed ${st.fullName} in ${dorm.roomName} (${seatLabel}).`, 'success');
          await this.render(this._container);
        });
      });
    };
    renderList();
    document.getElementById('slot-search-inp')?.addEventListener('input', (e) => renderList(e.target.value));
  }

  static async autoAssignPending() {
    const pending = this._students.filter((s) => !s.dormitoryId);
    if (!pending.length) {
      UIComponents.showToast('All students already have assigned beds!', 'info');
      return;
    }
    if (!this._dorms.length) {
      UIComponents.showToast('Add a dormitory first before auto-assigning.', 'warning');
      return;
    }
    const ok = await UIComponents.confirm({
      title: `Auto-assign ${pending.length} unassigned student(s)?`,
      message: 'Students will be placed into the next available open bed matching their gender scope.',
      confirmText: 'Auto-Assign Now',
      icon: 'wand-2'
    });
    if (!ok) return;

    const occupied = new Map();
    this._students.forEach((s) => {
      if (!s.dormitoryId || !s.dormSeatIndex) return;
      if (!occupied.has(s.dormitoryId)) occupied.set(s.dormitoryId, new Set());
      occupied.get(s.dormitoryId).add(Number(s.dormSeatIndex));
    });

    let placed = 0;
    for (const s of pending) {
      const g = String(s.gender || '').toUpperCase();
      const isFemale = ['FEMALE', 'GIRL', 'F'].includes(g);
      let target = null;
      for (const d of this._dorms) {
        if (d.genderScope === 'FEMALE' && !isFemale) continue;
        if (d.genderScope === 'MALE' && isFemale) continue;
        const used = occupied.get(d.id) || new Set();
        for (let i = 1; i <= Number(d.maxSeats || 1); i++) {
          if (!used.has(i)) {
            target = { d, idx: i, lbl: getSeatLabel(d, i) };
            used.add(i);
            occupied.set(d.id, used);
            break;
          }
        }
        if (target) break;
      }
      if (target) {
        // eslint-disable-next-line no-await-in-loop
        await dbService.update('students', s.id, { dormitoryId: target.d.id, dormSeatIndex: target.idx, dormSeatNo: target.lbl });
        placed++;
      }
    }
    await auditService.log('DORMITORY_AUTO_ASSIGN', 'DORMITORIES', { placed, pending: pending.length });
    UIComponents.showToast(`Auto-assigned beds to ${placed} student(s).`, placed > 0 ? 'success' : 'warning');
    await this.render(this._container);
  }
}

export default DormitoriesModule;
