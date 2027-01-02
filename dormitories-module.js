/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Dormitories & Seats Module
 * Adapted from INDUCCION's app/dormitories/page.tsx (TGCIS Royal Blue + Dark Hall Mode)
 */

import { TMS_CONFIG } from './config.js';
import { dbService } from './supabase-client.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { downloadCsv, exportPdf, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg, renderPrincipalSignImg } from './export-utils.js';
import { renderTablePagination, bindPaginationEvents } from './table-pagination.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

function _dormStuInitials(name) {
  const parts = String(name || 'ST').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'ST';
}

function renderDormStudentAvatar(student, size = 36, clickable = true) {
  const name = student?.fullName || 'Student';
  const safeName = esc(name);
  const initials = esc(_dormStuInitials(name));
  const photo = String(student?.photo || '').trim();
  const base = `width:${size}px; height:${size}px; border-radius:50%; flex-shrink:0; display:inline-flex; align-items:center; justify-content:center; font-size:${Math.round(size * 0.34)}px; font-weight:800; color:#1A659F; background:#e0f2fe; border:1.5px solid #bae6fd; overflow:hidden;`;
  if (photo) {
    return `<span class="${clickable ? 'dorm-stu-avatar' : ''}" ${clickable ? `data-photo="${esc(photo)}" data-name="${safeName}" title="Click to preview photo"` : ''} style="${base}${clickable ? ' cursor:pointer;' : ''}"><img src="${esc(photo)}" alt="${safeName}" style="width:100%; height:100%; object-fit:cover; object-position:top; display:block;" onerror="this.remove(); this.parentElement.textContent='${initials}'; this.parentElement.style.cursor='default';"></span>`;
  }
  return `<span style="${base}">${initials}</span>`;
}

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
  static _levelMap = {}; // { [dormId]: ['Level 1', ...] }
  static _filters = { search: '', dorm: 'all', level: 'all', state: 'all', gender: 'all' };
  static _page = 1;
  static _pageSize = 10;

  static _levelMapSettingId(schoolId = null) {
    const sid = String(schoolId || institutionService.getActiveSchoolId() || 'tgcis').toLowerCase();
    return `dorm_level_map_${sid === 'all' ? 'tgcis' : sid}`;
  }

  static _getAllLevels() {
    const cfg = Array.isArray(TMS_CONFIG?.academic?.levels) && TMS_CONFIG.academic.levels.length
      ? TMS_CONFIG.academic.levels
      : ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6', 'Level 7', 'Level 8'];
    const extra = this._students.map((s) => String(s.level || '').trim()).filter(Boolean);
    return Array.from(new Set([...cfg, ...extra])).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  static _getDormLevels(dormId) {
    const arr = this._levelMap?.[dormId];
    return Array.isArray(arr) ? arr.filter(Boolean) : [];
  }

  static async _saveLevelMap() {
    const sid = this._levelMapSettingId();
    try { localStorage.setItem(sid, JSON.stringify(this._levelMap || {})); } catch (_) {}
    await dbService.upsert('app_settings', { id: sid, value: this._levelMap || {} }).catch(() => {});
  }

  static async render(container) {
    this._container = container;
    let rawDorms = [];
    let rawStudents = [];
    let rawSettings = [];
    try {
      [rawDorms, rawStudents, rawSettings] = await Promise.all([
        dbService.select('dormitories'),
        dbService.select('students'),
        dbService.select('app_settings').catch(() => [])
      ]);
    } catch (e) {
      console.warn('Dormitories load error:', e);
    }

    const activeSchoolId = institutionService.getActiveSchoolId();
    const settingId = this._levelMapSettingId(activeSchoolId);
    let savedMap = (rawSettings || []).find((r) => r && (r.id === settingId || r.key === settingId))?.value || null;
    if (!savedMap && typeof localStorage !== 'undefined') {
      try { savedMap = JSON.parse(localStorage.getItem(settingId) || 'null'); } catch (_) {}
    }
    this._levelMap = (savedMap && typeof savedMap === 'object' && !Array.isArray(savedMap)) ? { ...savedMap } : {};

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
      if (filter.level && filter.level !== 'all' && String(s.level || '') !== filter.level) return false;
      if (filter.state === 'assigned' && !s.dormitoryId) return false;
      if (filter.state === 'unassigned' && s.dormitoryId) return false;
      if (filter.gender !== 'all') {
        const g = String(s.gender || '').toUpperCase();
        if (filter.gender === 'MALE' && !['MALE', 'BOY', 'M', ''].includes(g)) return false;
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
            <button type="button" class="btn btn-secondary" id="btn-dorm-print-all"><i data-lucide="printer"></i> Print Stickers &amp; Lists</button>
            <button type="button" class="btn btn-secondary" id="btn-dorm-create-by-level"><i data-lucide="layers"></i> Create by Levels</button>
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
            const scopeBadge = '<span class="badge badge-info">Boys</span>';
            const dormLevels = this._getDormLevels(d.id);
            const levelBadges = dormLevels.length
              ? dormLevels.map((lv) => `<span class="badge badge-success" style="font-size:0.7rem;">${esc(lv)}</span>`).join('')
              : '<span class="badge badge-secondary" style="font-size:0.7rem;">All Levels</span>';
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
                        ${levelBadges}
                      </div>
                      <p class="card-desc" style="margin:2px 0 0;">
                        ${used} / ${max} beds occupied (${pct}%)${d.notes ? ' · ' + esc(d.notes) : ''}
                      </p>
                    </div>
                  </div>
                  <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm btn-print-dorm" data-id="${esc(d.id)}" title="Download Door Name Sticker, Student List & Bed Number Stickers"><i data-lucide="printer"></i> Print</button>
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
                <select class="form-select" id="dorm-filter-level" style="height:38px; min-width:128px; border-radius:12px;">
                  <option value="all" ${filter.level === 'all' ? 'selected' : ''}>All Levels</option>
                  ${this._getAllLevels().map((lv) => `<option value="${esc(lv)}" ${filter.level === lv ? 'selected' : ''}>${esc(lv)}</option>`).join('')}
                </select>
                <select class="form-select" id="dorm-filter-room" style="height:38px; min-width:136px; border-radius:12px;">
                  <option value="all" ${filter.dorm === 'all' ? 'selected' : ''}>All Rooms</option>
                  <option value="__missing__" ${filter.dorm === '__missing__' ? 'selected' : ''}>Missing Bed (${unassignedCount})</option>
                  ${this._dorms.map((d) => `<option value="${esc(d.id)}" ${filter.dorm === d.id ? 'selected' : ''}>${esc(d.roomName)}</option>`).join('')}
                </select>
                <select class="form-select" id="dorm-filter-state" style="height:38px; min-width:128px; border-radius:12px;">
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
                      <td>
                        <div style="display:flex; align-items:center; gap:10px;">
                          ${renderDormStudentAvatar(s, 36, true)}
                          <span style="font-weight:700;">${esc(s.fullName)}</span>
                        </div>
                      </td>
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
                    <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                      ${renderDormStudentAvatar(s, 38, true)}
                      <div style="min-width:0;">
                        <div class="ind-mobile-row-title">${esc(s.fullName)}</div>
                        <div class="ind-mobile-row-sub">${esc(s.level || 'No Level')} · ${esc(s.grade || 'No class')}</div>
                      </div>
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
    container.querySelector('#btn-dorm-print-all')?.addEventListener('click', () => this.openPrintModal(null, occupantsByDorm));
    container.querySelector('#btn-dorm-create-by-level')?.addEventListener('click', () => this.openCreateByLevelsModal());
    container.querySelector('#btn-dorm-auto-assign')?.addEventListener('click', () => this.autoAssignPending());
    container.querySelectorAll('.btn-print-dorm').forEach((btn) => {
      btn.addEventListener('click', () => this.openPrintModal(btn.dataset.id, occupantsByDorm));
    });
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
        if (this._levelMap && this._levelMap[d.id]) {
          delete this._levelMap[d.id];
          await this._saveLevelMap();
        }
        await auditService.log('DORMITORY_DELETED', 'DORMITORIES', { roomName: d.roomName }, d.id);
        UIComponents.showToast(`Deleted "${d.roomName}".`, 'success');
        await this.render(container);
      });
    });

    // Student Photo Click-to-Preview
    container.querySelectorAll('.dorm-stu-avatar[data-photo]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const url = el.dataset.photo;
        const name = el.dataset.name || 'Student Photo';
        if (!url) return;
        UIComponents.openModal({
          title: name,
          bodyHtml: `<div style="display:flex; justify-content:center; align-items:center; padding:6px;"><img src="${esc(url)}" alt="${esc(name)}" style="max-width:100%; max-height:68vh; border-radius:14px; object-fit:contain; box-shadow:0 12px 30px rgba(15,23,42,0.2);"></div>`,
          footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
          maxWidth: '460px'
        });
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
    const levelSel = container.querySelector('#dorm-filter-level');
    const roomSel = container.querySelector('#dorm-filter-room');
    const stateSel = container.querySelector('#dorm-filter-state');
    const searchEl = container.querySelector('#dorm-filter-search');

    levelSel?.addEventListener('change', () => {
      this._filters.level = levelSel.value;
      this._page = 1;
      this.render(container);
    });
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
              <option value="MALE" selected>Boys Only</option>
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
          <div class="form-group" style="grid-column:1/-1;">
            <label class="form-label">Notes (Optional)</label>
            <input class="form-input" id="dm-notes" value="${esc(dorm?.notes || '')}" placeholder="Floor, wing, warden...">
          </div>
          <div class="form-group" style="grid-column:1/-1;">
            <label class="form-label">Assigned Levels <span style="font-weight:500; color:var(--text-muted);">(select 1 or multiple levels for a shared room, or leave blank for All Levels)</span></label>
            <div style="display:flex; flex-wrap:wrap; gap:8px; padding:10px; border:1px solid var(--border-color); border-radius:10px; background:var(--bg-subtle, #f8fafc);">
              ${(() => {
                const curLvs = new Set(isEdit ? this._getDormLevels(dorm.id) : []);
                return this._getAllLevels().map((lv) => `
                  <label style="display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:8px; border:1px solid var(--border-color); background:var(--bg-card, #ffffff); font-size:0.8rem; font-weight:700; cursor:pointer;">
                    <input type="checkbox" class="dm-level-chk" value="${esc(lv)}" ${curLvs.has(lv) ? 'checked' : ''} style="width:14px; height:14px;">
                    <span>${esc(lv)}</span>
                  </label>
                `).join('');
              })()}
            </div>
            <div style="font-size:0.72rem; color:var(--text-muted); margin-top:4px;">Supports both <strong>multiple levels in one room</strong> and <strong>multiple rooms for the same level</strong> (Auto-Assign fills them in order).</div>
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
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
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

      const selectedLevels = Array.from(document.querySelectorAll('.dm-level-chk:checked')).map((c) => c.value);

      if (isEdit) {
        await dbService.update('dormitories', dorm.id, payload);
        if (selectedLevels.length) this._levelMap[dorm.id] = selectedLevels;
        else delete this._levelMap[dorm.id];
        await this._saveLevelMap();
        await auditService.log('DORMITORY_UPDATED', 'DORMITORIES', { roomName, maxSeats, levels: selectedLevels }, dorm.id);
      } else {
        const created = await dbService.insert('dormitories', payload);
        if (created?.id && selectedLevels.length) {
          this._levelMap[created.id] = selectedLevels;
          await this._saveLevelMap();
        }
        await auditService.log('DORMITORY_CREATED', 'DORMITORIES', { roomName, maxSeats, levels: selectedLevels });
      }
      UIComponents.closeModal();
      UIComponents.showToast(isEdit ? `Updated "${roomName}".` : `Created "${roomName}" with ${maxSeats} beds.`, 'success');
      await this.render(this._container);
    });

    UIComponents.refreshIcons();
  }

  static openCreateByLevelsModal() {
    const allLevels = this._getAllLevels();
    const roomCountByLv = new Map();
    this._dorms.forEach((d) => {
      this._getDormLevels(d.id).forEach((lv) => roomCountByLv.set(lv, (roomCountByLv.get(lv) || 0) + 1));
    });
    const countForLv = (lv) => this._students.filter((s) => String(s.level || '') === lv).length;

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div style="font-size:0.84rem; color:var(--text-muted);">
          Create <strong>multiple rooms for one level</strong> or combine <strong>multiple levels into one shared room</strong>. Existing rooms are never overwritten.
        </div>

        <div style="display:flex; gap:12px; flex-wrap:wrap; padding:9px 12px; border:1px solid var(--border-color); border-radius:10px; background:var(--bg-subtle, #f8fafc); font-size:0.82rem; font-weight:700;">
          <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
            <input type="radio" name="cbl-mode" value="per_level" checked style="width:15px; height:15px;">
            Separate Room(s) per Level
          </label>
          <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
            <input type="radio" name="cbl-mode" value="combined" style="width:15px; height:15px;">
            1 Shared Room for All Checked Levels
          </label>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:10px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label">Room Name Template</label>
            <input type="text" class="form-input" id="cbl-name-tpl" value="{LEVEL} Dormitory">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Seat Prefix Template</label>
            <input type="text" class="form-input font-mono" id="cbl-pfx-tpl" value="L{N}-">
          </div>
          <div class="form-group" style="margin:0;" id="cbl-rooms-per-wrap">
            <label class="form-label">Rooms per Level</label>
            <input type="number" class="form-input" id="cbl-rooms-per" min="1" max="10" value="1">
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">Beds per Room (min)</label>
            <input type="number" class="form-input" id="cbl-seats" min="1" max="200" value="12">
          </div>
        </div>

        <label style="display:inline-flex; align-items:center; gap:7px; font-size:0.82rem; font-weight:600; cursor:pointer;">
          <input type="checkbox" id="cbl-fit-count" checked style="width:15px; height:15px;">
          Auto-size beds to match student count (split evenly if multiple rooms)
        </label>

        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(185px, 1fr)); gap:8px; padding:10px; border:1px solid var(--border-color); border-radius:10px; background:var(--bg-subtle, #f8fafc);">
          ${allLevels.map((lv) => {
            const cnt = countForLv(lv);
            const rCnt = roomCountByLv.get(lv) || 0;
            return `
              <label style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:8px; border:1px solid var(--border-color); background:var(--bg-card, #ffffff); cursor:pointer;">
                <span style="display:inline-flex; align-items:center; gap:7px; font-weight:700; font-size:0.82rem;">
                  <input type="checkbox" class="cbl-lv-chk" value="${esc(lv)}" ${rCnt === 0 ? 'checked' : ''} style="width:15px; height:15px;">
                  <span>${esc(lv)}</span>
                </span>
                <span style="font-size:0.68rem; color:${rCnt > 0 ? '#059669' : 'var(--text-muted)'}; font-weight:700;">${rCnt > 0 ? `${rCnt} rm · ` : ''}${cnt} stu</span>
              </label>
            `;
          }).join('')}
        </div>
        <div style="font-size:0.74rem; color:var(--text-muted);">
          Tip: Placeholders <code>{LEVEL}</code> (e.g. <em>Level 1</em>), <code>{N}</code> (e.g. <em>1</em>). Multiple rooms get <em>Room A / B / C</em> automatically.
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: 'Create Dormitories Based on Levels',
      bodyHtml,
      maxWidth: '680px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-cbl-create"><i data-lucide="layers"></i> Create Selected Dorms</button>
      `
    });
    UIComponents.refreshIcons();

    const syncModeUi = () => {
      const mode = document.querySelector('input[name="cbl-mode"]:checked')?.value || 'per_level';
      const wrap = document.getElementById('cbl-rooms-per-wrap');
      const nameInp = document.getElementById('cbl-name-tpl');
      const pfxInp = document.getElementById('cbl-pfx-tpl');
      if (wrap) wrap.style.display = mode === 'combined' ? 'none' : '';
      if (nameInp && (nameInp.value === '{LEVEL} Dormitory' || nameInp.value === 'Shared Dorm ({LEVEL})')) {
        nameInp.value = mode === 'combined' ? 'Shared Dorm ({LEVEL})' : '{LEVEL} Dormitory';
      }
      if (pfxInp && (pfxInp.value === 'L{N}-' || pfxInp.value === 'SH-')) {
        pfxInp.value = mode === 'combined' ? 'SH-' : 'L{N}-';
      }
    };
    document.querySelectorAll('input[name="cbl-mode"]').forEach((r) => r.addEventListener('change', syncModeUi));

    document.getElementById('btn-cbl-create')?.addEventListener('click', async () => {
      const selected = Array.from(document.querySelectorAll('.cbl-lv-chk:checked')).map((c) => c.value);
      if (!selected.length) {
        UIComponents.showToast('Select at least one level.', 'warning');
        return;
      }
      const mode = document.querySelector('input[name="cbl-mode"]:checked')?.value || 'per_level';
      const nameTpl = document.getElementById('cbl-name-tpl')?.value.trim() || '{LEVEL} Dormitory';
      const pfxTpl = document.getElementById('cbl-pfx-tpl')?.value ?? 'L{N}-';
      const roomsPer = Math.min(10, Math.max(1, Number(document.getElementById('cbl-rooms-per')?.value || 1)));
      const minSeats = Math.max(1, Number(document.getElementById('cbl-seats')?.value || 12));
      const fitCount = Boolean(document.getElementById('cbl-fit-count')?.checked);
      const schoolId = institutionService.getActiveSchoolId() === 'all' ? 'tgcis' : (institutionService.getActiveSchoolId() || 'tgcis');

      const btn = document.getElementById('btn-cbl-create');
      if (btn) { btn.disabled = true; btn.textContent = 'Creating...'; }

      let nextOrder = this._dorms.length + 1;
      let createdCount = 0;

      if (mode === 'combined') {
        const combinedLabel = selected.join(' & ');
        const nums = selected.map((lv) => (String(lv).match(/\d+/) || [''])[0]).filter(Boolean).join('');
        const roomName = nameTpl.replace(/\{LEVEL\}/gi, combinedLabel).replace(/\{N\}/gi, nums || String(nextOrder));
        const seatPrefix = pfxTpl.replace(/\{LEVEL\}/gi, nums ? `L${nums}` : 'SH').replace(/\{N\}/gi, nums || String(nextOrder));
        const totalStu = selected.reduce((sum, lv) => sum + countForLv(lv), 0);
        const maxSeats = fitCount ? Math.max(minSeats, totalStu) : minSeats;
        const payload = {
          schoolId,
          roomName,
          genderScope: 'MALE',
          maxSeats,
          seatPrefix,
          seatStartNumber: 1,
          seatNumbers: buildSeatSequence(maxSeats, seatPrefix, 1),
          displayOrder: nextOrder++,
          notes: `Shared dormitory for ${combinedLabel}`
        };
        const rec = await dbService.insert('dormitories', payload);
        if (rec?.id) {
          this._levelMap[rec.id] = [...selected];
          createdCount++;
        }
      } else {
        for (const lv of selected) {
          const numMatch = String(lv).match(/\d+/);
          const lvNum = numMatch ? numMatch[0] : String(nextOrder);
          const existingCnt = roomCountByLv.get(lv) || 0;
          const stuCnt = countForLv(lv);
          const perRoomMin = fitCount ? Math.max(minSeats, Math.ceil(stuCnt / roomsPer)) : minSeats;

          for (let r = 0; r < roomsPer; r++) {
            const totalIdx = existingCnt + r;
            const letter = String.fromCharCode(65 + (totalIdx % 26));
            const addSuffix = roomsPer > 1 || existingCnt > 0;
            const baseName = nameTpl.replace(/\{LEVEL\}/gi, lv).replace(/\{N\}/gi, lvNum);
            const roomName = addSuffix ? `${baseName} — Room ${letter}` : baseName;
            const basePfx = pfxTpl.replace(/\{LEVEL\}/gi, lv.replace(/\s+/g, '')).replace(/\{N\}/gi, lvNum);
            const seatPrefix = addSuffix
              ? (basePfx.endsWith('-') ? `${basePfx.slice(0, -1)}${letter}-` : `${basePfx}${letter}-`)
              : basePfx;
            const payload = {
              schoolId,
              roomName,
              genderScope: 'MALE',
              maxSeats: perRoomMin,
              seatPrefix,
              seatStartNumber: 1,
              seatNumbers: buildSeatSequence(perRoomMin, seatPrefix, 1),
              displayOrder: nextOrder++,
              notes: `Dedicated dormitory for ${lv}`
            };
            // eslint-disable-next-line no-await-in-loop
            const rec = await dbService.insert('dormitories', payload);
            if (rec?.id) {
              this._levelMap[rec.id] = [lv];
              createdCount++;
            }
          }
        }
      }

      await this._saveLevelMap();
      await auditService.log('DORMITORIES_CREATED_BY_LEVEL', 'DORMITORIES', { mode, levels: selected, roomsPer, count: createdCount });
      UIComponents.closeModal();
      UIComponents.showToast(`Created ${createdCount} dormitor${createdCount === 1 ? 'y' : 'ies'}!`, 'success');
      await this.render(this._container);
    });
  }

  static openTransferModal(student, dormMap, occupantsByDorm) {
    if (!this._dorms.length) {
      UIComponents.showToast('Create at least one dormitory first.', 'warning');
      return;
    }
    const bodyHtml = `
      <div style="display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:12px; border:1px solid var(--border-color); background:var(--bg-subtle, #f8fafc); margin-bottom:14px;">
        ${renderDormStudentAvatar(student, 46, false)}
        <div style="font-size:0.86rem; color:var(--text-muted);">
          Assign or transfer bed for <strong style="color:var(--text-main); display:block; font-size:0.95rem;">${esc(student.fullName)}</strong>
          <span class="font-mono" style="color:#1A659F; font-weight:700;">${esc(student.admissionNo || '—')}</span>${student.level ? ` · ${esc(student.level)}` : ''}
        </div>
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
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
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
    const dormLevels = this._getDormLevels(dorm.id);
    const hasLevelScope = dormLevels.length > 0;
    const unassigned = this._students.filter((s) => !s.dormitoryId);
    const bodyHtml = `
      <div style="font-size:0.86rem; color:var(--text-muted); margin-bottom:10px;">
        Assign a student to <strong>${esc(dorm.roomName)}</strong> — Seat <span class="badge badge-info font-mono">${esc(seatLabel)}</span>${hasLevelScope ? ` (${esc(dormLevels.join(', '))})` : ''}.
      </div>
      ${hasLevelScope ? `
        <label style="display:inline-flex; align-items:center; gap:7px; font-size:0.8rem; font-weight:700; margin-bottom:10px; cursor:pointer;">
          <input type="checkbox" id="slot-only-dorm-lv" checked style="width:14px; height:14px;">
          Show only ${esc(dormLevels.join(', '))} students
        </label>
      ` : ''}
      <input type="text" class="form-input" id="slot-search-inp" placeholder="Search unassigned student name or ID..." style="margin-bottom:12px;">
      <div id="slot-candidates" style="max-height:280px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;"></div>
    `;
    UIComponents.openModal({
      title: `Assign Seat ${seatLabel}`,
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
      maxWidth: '500px'
    });

    const renderList = () => {
      const box = document.getElementById('slot-candidates');
      if (!box) return;
      const q = document.getElementById('slot-search-inp')?.value || '';
      const onlyLv = hasLevelScope && Boolean(document.getElementById('slot-only-dorm-lv')?.checked);
      const needle = q.trim().toLowerCase();
      const matches = unassigned.filter((s) => {
        if (onlyLv && !dormLevels.includes(String(s.level || ''))) return false;
        return !needle || `${s.fullName} ${s.admissionNo} ${s.level || ''}`.toLowerCase().includes(needle);
      });
      if (!matches.length) {
        box.innerHTML = `<div style="padding:20px; text-align:center; color:var(--text-muted); font-size:0.84rem;">No unassigned students matching this filter.</div>`;
        return;
      }
      box.innerHTML = matches.slice(0, 40).map((s) => {
        const lvMatch = hasLevelScope && dormLevels.includes(String(s.level || ''));
        return `
        <button type="button" class="ind-picker-row" data-pick-stu="${esc(s.id)}">
          <div>
            <div style="font-weight:700; font-size:0.88rem;">${esc(s.fullName)} ${lvMatch ? '<span class="badge badge-success" style="font-size:0.62rem;">Level Match</span>' : ''}</div>
            <div style="font-size:0.75rem; color:var(--text-muted);">${esc(s.admissionNo)} · ${esc(s.level || 'No Level')}</div>
          </div>
          <span class="badge badge-info">+ Place</span>
        </button>
      `;
      }).join('');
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
    document.getElementById('slot-search-inp')?.addEventListener('input', renderList);
    document.getElementById('slot-only-dorm-lv')?.addEventListener('change', renderList);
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
    const findOpenSeatIn = (d) => {
      const used = occupied.get(d.id) || new Set();
      for (let i = 1; i <= Number(d.maxSeats || 1); i++) {
        if (!used.has(i)) {
          used.add(i);
          occupied.set(d.id, used);
          return { d, idx: i, lbl: getSeatLabel(d, i) };
        }
      }
      return null;
    };

    for (const s of pending) {
      const sLv = String(s.level || '').trim();
      let target = null;
      // 1st priority: dormitory explicitly assigned to this student's level
      if (sLv) {
        for (const d of this._dorms) {
          const dLvs = this._getDormLevels(d.id);
          if (dLvs.length && dLvs.includes(sLv)) {
            target = findOpenSeatIn(d);
            if (target) break;
          }
        }
      }
      // 2nd priority: open All-Level (unrestricted) dormitory
      if (!target) {
        for (const d of this._dorms) {
          if (!this._getDormLevels(d.id).length) {
            target = findOpenSeatIn(d);
            if (target) break;
          }
        }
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

  /* ------------------------------------------------------------------ */
  /* PRINTABLE PDFs: Door Name Sticker, Student List & Bed Stickers     */
  /* ------------------------------------------------------------------ */
  static openPrintModal(onlyDormId = null, occupantsByDorm = null) {
    if (!this._dorms.length) {
      UIComponents.showToast('Create at least one dormitory first.', 'warning');
      return;
    }
    const occMap = occupantsByDorm || (() => {
      const m = new Map();
      this._students.forEach((s) => {
        if (!s.dormitoryId || !s.dormSeatIndex) return;
        if (!m.has(s.dormitoryId)) m.set(s.dormitoryId, new Map());
        m.get(s.dormitoryId).set(Number(s.dormSeatIndex), s);
      });
      return m;
    })();

    const selectedDorm = onlyDormId ? this._dorms.find((d) => d.id === onlyDormId) : null;
    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Select Dormitory Scope</label>
          <select class="form-select" id="dp-scope">
            <option value="all" ${!selectedDorm ? 'selected' : ''}>All Dormitories (${this._dorms.length} rooms)</option>
            ${this._dorms.map((d) => {
              const lvs = this._getDormLevels(d.id);
              return `<option value="${esc(d.id)}" ${selectedDorm?.id === d.id ? 'selected' : ''}>${esc(d.roomName)}${lvs.length ? ` (${esc(lvs.join(', '))})` : ''} — ${occMap.get(d.id)?.size || 0}/${d.maxSeats}</option>`;
            }).join('')}
          </select>
        </div>

        <div style="display:flex; flex-direction:column; gap:8px; padding:12px; border:1px solid var(--border-color); border-radius:12px; background:var(--bg-subtle, #f8fafc);">
          <div style="font-size:0.78rem; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em;">Choose Printable Sheets / Stickers</div>
          <label style="display:flex; align-items:flex-start; gap:10px; cursor:pointer; font-size:0.86rem;">
            <input type="checkbox" id="dp-opt-door" checked style="width:16px; height:16px; margin-top:2px;">
            <span><strong>Dorm Front Door Name Sticker (A5)</strong><br><span style="font-size:0.75rem; color:var(--text-muted);">Clean borderless A5 poster with Level, Hall/Room No., Total Beds &amp; Bed Range inside one card. Use <em>Door Sticker (A5)</em> button below.</span></span>
          </label>
          <label style="display:flex; align-items:flex-start; gap:10px; cursor:pointer; font-size:0.86rem;">
            <input type="checkbox" id="dp-opt-list" checked style="width:16px; height:16px; margin-top:2px;">
            <span><strong>Dorm Student List &amp; Bed Allocation Sheet (A4)</strong><br><span style="font-size:0.75rem; color:var(--text-muted);">Complete numbered roster with Bed No., Reg ID, Student Name, Level, Class &amp; Guardian Phone.</span></span>
          </label>
          <label style="display:flex; align-items:flex-start; gap:10px; cursor:pointer; font-size:0.86rem;">
            <input type="checkbox" id="dp-opt-beds" checked style="width:16px; height:16px; margin-top:2px;">
            <span><strong>Individual Bed / Locker Number Stickers (A4 Cut-Out Grid)</strong><br><span style="font-size:0.75rem; color:var(--text-muted);">12 cut-out dashed-border stickers per page showing Bed No., Room, Student Name &amp; Reg ID (toggle vacant below).</span></span>
          </label>
        </div>

        <label style="display:inline-flex; align-items:center; gap:8px; font-size:0.82rem; font-weight:600; cursor:pointer;">
          <input type="checkbox" id="dp-opt-vacant-names" checked style="width:15px; height:15px;">
          Show assigned student names on bed stickers (uncheck for reusable number-only stickers)
        </label>
      </div>
    `;

    UIComponents.openModal({
      title: selectedDorm ? `Print Dorm Stickers — ${selectedDorm.roomName}` : 'Print Dormitory Stickers & Lists',
      bodyHtml,
      maxWidth: '580px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-secondary" id="btn-dp-door-a5" style="color:#1A659F; border-color:#93c5fd; font-weight:700;"><i data-lucide="file-badge"></i> Door Sticker (A5)</button>
        <button type="button" class="btn btn-primary" id="btn-dp-generate-a4"><i data-lucide="file-down"></i> Roster &amp; Bed Stickers (A4)</button>
      `
    });
    UIComponents.refreshIcons();

    const getTargets = () => {
      const scope = document.getElementById('dp-scope')?.value || 'all';
      return scope === 'all' ? this._dorms : this._dorms.filter((d) => d.id === scope);
    };

    document.getElementById('btn-dp-door-a5')?.addEventListener('click', () => {
      const targets = getTargets();
      UIComponents.closeModal();
      this.printDoorStickersA5(targets, occMap);
    });

    document.getElementById('btn-dp-generate-a4')?.addEventListener('click', () => {
      const wantList = Boolean(document.getElementById('dp-opt-list')?.checked);
      const wantBeds = Boolean(document.getElementById('dp-opt-beds')?.checked);
      const showNamesOnBeds = Boolean(document.getElementById('dp-opt-vacant-names')?.checked);
      if (!wantList && !wantBeds) {
        UIComponents.showToast('Check Student List and/or Bed Stickers for A4, or click Door Sticker (A5).', 'warning');
        return;
      }
      const targets = getTargets();
      UIComponents.closeModal();
      this.printDormPacket(targets, occMap, { wantDoor: false, wantList, wantBeds, showNamesOnBeds });
    });
  }

  static printDoorStickersA5(dorms, occMap) {
    const pages = dorms.map((d, idx) => {
      const max = Math.max(1, Number(d.maxSeats || 1));
      const lvs = this._getDormLevels(d.id);
      const lvLabel = lvs.length ? lvs.join(' • ') : 'ALL LEVELS';
      const roomUp = String(d.roomName || 'DORMITORY').toUpperCase();
      const hallCodeLbl = String(d.roomName || '').trim().toUpperCase().replace(/^HALL\s+/i, '')
        || (d.seatPrefix ? String(d.seatPrefix).replace(/[-_\s]+$/, '').toUpperCase() : `RM-${String(d.displayOrder || 1).padStart(2, '0')}`);

      return `
        <div style="position:relative; overflow:hidden; box-sizing:border-box; height:180mm; max-height:180mm; display:flex; flex-direction:column; justify-content:space-between; ${idx < dorms.length - 1 ? 'page-break-after:always; break-after:page;' : ''} padding:4px 6px 2px; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0b2239; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
          ${renderPdfWatermarkImg(0.038, 220)}
          <div style="position:relative; z-index:1;">
            ${renderPdfBrandHeader({
              compact: true,
              logoSize: 44,
              badge: 'Hostel & Dormitory',
              refNo: hallCodeLbl,
              docTitle: 'RESIDENTIAL DORMITORY',
              docSubtitle: 'TGCIS • Hostel Block'
            })}
          </div>

          <div style="position:relative; z-index:1; text-align:center; padding:18px 16px 14px; border-radius:16px; background:linear-gradient(180deg, #eef5fa 0%, #f8fbfe 100%); border:2.5px solid #1A659F; margin:8px 0;">
            <div style="font-size:9px; font-weight:800; color:#1A659F; letter-spacing:0.16em; text-transform:uppercase; margin-bottom:6px;">Assigned Level</div>
            <div style="display:inline-block; padding:6px 22px; border-radius:999px; background:#1A659F; color:#ffffff; font-size:17px; font-weight:900; letter-spacing:0.08em; text-transform:uppercase; margin-bottom:14px;">
              ${esc(lvLabel)}
            </div>

            <div style="height:1.2px; width:90px; background:#93c5fd; margin:0 auto 12px;"></div>

            <div style="font-size:9px; font-weight:800; color:#475569; letter-spacing:0.16em; text-transform:uppercase; margin-bottom:4px;">Hall / Room Number</div>
            <div style="font-size:36px; font-weight:900; color:#0b2239; line-height:1.1; letter-spacing:0.01em; word-break:break-word;">
              ${esc(roomUp)}
            </div>
            <div style="display:inline-block; margin-top:10px; padding:4px 14px; border-radius:7px; background:#0b2239; color:#ffffff; font-size:11px; font-weight:800; letter-spacing:0.1em;">
              HALL ${esc(hallCodeLbl)}
            </div>
            ${d.notes ? `<div style="margin-top:8px; font-size:11px; font-weight:700; color:#334155;">${esc(d.notes)}</div>` : ''}

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:16px; padding-top:12px; border-top:1.2px dashed #93c5fd;">
              <div style="border:1.8px solid #1A659F; border-radius:10px; padding:8px 10px; text-align:center; background:#ffffff;">
                <div style="font-size:8.5px; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.08em;">Total Beds</div>
                <div style="font-size:26px; font-weight:900; color:#0b2239; line-height:1.1; margin-top:2px;">${max}</div>
              </div>
              <div style="border:1.5px solid #cbd5e1; border-radius:10px; padding:8px 10px; text-align:center; background:#ffffff;">
                <div style="font-size:8.5px; font-weight:800; color:#475569; text-transform:uppercase; letter-spacing:0.08em;">Bed Numbers</div>
                <div style="font-size:13.5px; font-weight:900; color:#1A659F; line-height:1.3; margin-top:8px;">${esc(getSeatLabel(d, 1))} – ${esc(getSeatLabel(d, max))}</div>
              </div>
            </div>
          </div>

          <div style="position:relative; z-index:1;">
            <div style="text-align:center; font-size:9.5px; font-weight:700; color:#475569; padding-top:6px; border-top:1px dashed #94a3b8;">
              Keep this dormitory clean, quiet &amp; disciplined
            </div>
            ${renderPdfMiniFooter({ refNo: hallCodeLbl, note: 'Dormitory Front Door Sticker • A5', marginTop: '4px' })}
          </div>
        </div>
      `;
    });

    if (!pages.length) return;
    const title = dorms.length === 1 ? `Door Sticker (A5) — ${dorms[0].roomName}` : `Door Stickers (A5) — ${dorms.length} Rooms`;
    const fileTag = dorms.length === 1 ? String(dorms[0].roomName || 'Dorm').replace(/[^a-z0-9]+/gi, '-') : 'All-Dorms';
    exportPdf(title, pages.join(''), {
      filename: `Dorm-Door-Sticker-A5-${fileTag}`,
      category: 'DRM',
      pageSize: 'A5',
      orientation: 'portrait',
      showHeader: false,
      showFooter: false
    });
  }

  static printDormPacket(dorms, occMap, opts = {}) {
    const { wantDoor = false, wantList = true, wantBeds = true, showNamesOnBeds = true } = opts;
    if (wantDoor && !wantList && !wantBeds) {
      return this.printDoorStickersA5(dorms, occMap);
    }
    const pages = [];

    dorms.forEach((d) => {
      const occ = occMap.get(d.id) || new Map();
      const max = Math.max(1, Number(d.maxSeats || 1));
      const lvs = this._getDormLevels(d.id);
      const lvLabel = lvs.length ? lvs.join(' • ') : 'ALL LEVELS';
      const roomUp = String(d.roomName || 'DORMITORY').toUpperCase();

      // 2. Dorm Student List & Bed Allocation Sheet (A4 — with small Student Photo, NO Guardian Phone)
      if (wantList) {
        const rowsHtml = [];
        for (let i = 1; i <= max; i++) {
          const st = occ.get(i);
          const lbl = getSeatLabel(d, i);
          const stuCell = st ? `
            <div style="display:flex; align-items:center; gap:8px;">
              ${renderDormStudentAvatar(st, 26, false)}
              <span style="font-weight:700; color:#0f172a;">${esc(String(st.fullName || '').toUpperCase())}</span>
            </div>
          ` : '<span style="color:#94a3b8;">—</span>';
          rowsHtml.push(`
            <tr>
              <td style="border:1px solid #475569; padding:5px 6px; text-align:center; font-weight:900; color:#1A659F;">${esc(lbl)}</td>
              <td style="border:1px solid #475569; padding:5px 8px; font-weight:700;">${st ? esc(st.admissionNo || '—') : '<span style="color:#94a3b8;">—</span>'}</td>
              <td style="border:1px solid #475569; padding:4px 8px;">${stuCell}</td>
              <td style="border:1px solid #475569; padding:5px 6px; text-align:center;">${st ? esc(st.level || '—') : '—'}</td>
              <td style="border:1px solid #475569; padding:5px 6px; text-align:center;">${st ? esc(st.grade || '—') : '—'}</td>
            </tr>
          `);
        }
        pages.push(`
          <div style="position:relative; overflow:hidden; page-break-after:always; break-after:page; padding:12px 14px; font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; background:#ffffff;">
            ${renderPdfWatermarkImg(0.036, 280)}
            <div style="position:relative; z-index:1;">
              ${renderPdfBrandHeader({
                compact: true,
                badge: 'Bed Roster',
                refNo: d.seatPrefix ? d.seatPrefix.replace(/-$/, '') : 'DORM',
                docTitle: `Dormitory Student List — ${d.roomName}`,
                docSubtitle: `Levels: ${lvLabel} • Total Beds: ${max}`
              })}
              <table style="width:100%; border-collapse:collapse; font-size:10.5px;">
                <thead>
                  <tr style="background:#eef5fa; color:#0b2239;">
                    <th style="border:1px solid #334155; padding:7px 6px; width:74px;">Bed No.</th>
                    <th style="border:1px solid #334155; padding:7px 8px; width:108px; text-align:left;">Reg ID</th>
                    <th style="border:1px solid #334155; padding:7px 8px; text-align:left;">Student Name</th>
                    <th style="border:1px solid #334155; padding:7px 6px; width:82px;">Level</th>
                    <th style="border:1px solid #334155; padding:7px 6px; width:86px;">Class</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml.join('')}</tbody>
              </table>
              <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:26px; font-size:10px;">
                <div style="min-width:170px; text-align:center;">
                  <div style="height:36px; border-bottom:1.2px solid #334155; margin-bottom:4px;"></div>
                  <div style="font-weight:800; color:#0b2239;">Hostel Warden / Mentor</div>
                </div>
                <div style="min-width:175px; text-align:center;">
                  ${renderPrincipalSignImg(36, 'center')}
                  <div style="border-top:1.2px solid #334155; padding-top:4px; font-weight:800; color:#0b2239;">NASEEB NURANI</div>
                  <div style="font-size:8.5px; color:#475569;">Principal &bull; TGCIS-MAJHIKHANDA</div>
                </div>
              </div>
              ${renderPdfMiniFooter({ refNo: roomUp.slice(0, 18), note: 'Official Dormitory Bed Allocation Roster', marginTop: '12px' })}
            </div>
          </div>
        `);
      }

      // 3. Individual Bed / Locker Number Stickers (12 cut-out stickers per A4 page — NO "VACANT BED" text)
      if (wantBeds) {
        const perPage = 12;
        for (let start = 1; start <= max; start += perPage) {
          const end = Math.min(max, start + perPage - 1);
          const tiles = [];
          for (let i = start; i <= end; i++) {
            const st = occ.get(i);
            const lbl = getSeatLabel(d, i);
            tiles.push(`
              <div style="border:2px dashed #1A659F; border-radius:10px; padding:12px 10px; min-height:54mm; display:flex; flex-direction:column; justify-content:space-between; text-align:center; background:#ffffff; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
                <div style="font-size:8.5px; font-weight:800; color:#1A659F; letter-spacing:0.06em; text-transform:uppercase; border-bottom:1px solid #bfdbfe; padding-bottom:4px;">
                  TGCIS &bull; ${esc(d.roomName)}
                </div>
                <div style="padding:6px 0;">
                  <div style="font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.08em;">Bed / Seat No.</div>
                  <div style="font-size:32px; font-weight:900; color:#0b2239; line-height:1.1; margin-top:2px;">${esc(lbl)}</div>
                </div>
                ${showNamesOnBeds && st ? `
                  <div style="background:#eef5fa; border:1px solid #bfdbfe; border-radius:7px; padding:5px 6px;">
                    <div style="font-size:10.5px; font-weight:800; color:#0b2239; line-height:1.2; word-break:break-word;">${esc(String(st.fullName || '').toUpperCase())}</div>
                    <div style="font-size:8.5px; font-weight:700; color:#1A659F; margin-top:2px;">${esc(st.admissionNo || '—')}${st.level ? ` • ${esc(st.level)}` : ''}</div>
                  </div>
                ` : `
                  <div style="border-top:1px dashed #cbd5e1; padding-top:5px; font-size:8.5px; font-weight:700; color:#475569; min-height:22px;">${esc(lvLabel)}</div>
                `}
              </div>
            `);
          }
          pages.push(`
            <div style="page-break-after:always; break-after:page; padding:6px 4px; font-family:'Anek Malayalam',system-ui,sans-serif; background:#ffffff;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; font-size:10px; font-weight:800; color:#1A659F; border-bottom:1.5px solid #1A659F; padding-bottom:4px;">
                <span>BED / LOCKER STICKERS — ${esc(roomUp)}</span>
                <span>Cut along dashed lines &bull; Beds ${esc(getSeatLabel(d, start))}–${esc(getSeatLabel(d, end))}</span>
              </div>
              <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px;">
                ${tiles.join('')}
              </div>
            </div>
          `);
        }
      }
    });

    if (!pages.length) return;
    // Strip trailing page-break on the very last page so there's no blank sheet
    const lastIdx = pages.length - 1;
    pages[lastIdx] = pages[lastIdx].replace(/page-break-after:always;\s*break-after:page;/, '');

    const title = dorms.length === 1 ? `Dorm Stickers — ${dorms[0].roomName}` : `Dormitory Stickers & Rosters (${dorms.length} Rooms)`;
    const fileTag = dorms.length === 1 ? String(dorms[0].roomName || 'Dorm').replace(/[^a-z0-9]+/gi, '-') : 'All-Dorms';
    exportPdf(title, pages.join(''), {
      filename: `Dorm-Stickers-${fileTag}`,
      category: 'DRM',
      pageSize: 'A4',
      orientation: 'portrait',
      showHeader: false,
      showFooter: false
    });
  }
}

export default DormitoriesModule;
