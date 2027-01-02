/**
 * THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — My Duties, Tasks & Invigilation Module
 * Route: #/duties
 *
 * - Non-admin staff (including Finance / Hashim):
 *   Shows ONLY their own Exam Invigilation Duties (moved here from Examinations,
 *   live time-window gated + hall-level scoped) and Admin-assigned Tasks & Duties.
 * - Admin / Principal / Coordinator:
 *   Assigns, edits, tracks & deletes Tasks & Duties for any staff member, plus
 *   reviews active Exam Invigilation allocations.
 */

import { dbService } from './supabase-client.js';
import { authService } from './auth-service.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { formatDateDDMMYYYY, formatTime12h } from './config.js';
import { ExamLogisticsModule } from './exam-logistics-module.js';

const esc = (v) => UIComponents.escapeHtml(v == null ? '' : String(v));

const TASK_TYPES = ['Task', 'Duty', 'Follow-up'];
const TASK_PRIORITIES = ['Low', 'Medium', 'High'];
const TASK_STATUSES = ['To Do', 'In Progress', 'Completed'];

export class DutiesModule {
  static _container = null;
  static _subTab = 'all'; // staff: 'all' | 'tasks' | 'invigilation' ; admin: 'tasks' | 'invigilation'
  static _tasks = [];
  static _staff = [];
  static _search = '';
  static _statusFilter = 'all';
  static _typeFilter = 'all';
  static _assigneeFilter = 'all';
  static _schemaWarning = '';

  static _isAdmin() {
    const u = authService.getCurrentUser() || {};
    return Boolean(
      u.isSuperAdmin ||
      ['super_admin', 'central_admin', 'admin', 'principal', 'academic_director', 'deputy_director', 'coordinator'].includes(String(u.role || '').toLowerCase())
    );
  }

  static _activeSchoolId() {
    const sid = String(institutionService.getActiveSchoolId() || 'tgcis').toLowerCase();
    return sid === 'all' ? 'tgcis' : sid;
  }

  static _localTodayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  static _matchSchool(row) {
    const activeSid = String(institutionService.getActiveSchoolId() || 'tgcis').toLowerCase();
    if (!activeSid || activeSid === 'all') return true;
    const rowSid = String(row?.schoolId || row?.school_id || 'tgcis').toLowerCase();
    return rowSid === activeSid;
  }

  static _mergeStaffList(rawStaff = [], rawProfiles = []) {
    const normName = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const normEmail = (v) => String(v || '').trim().toLowerCase();
    const entries = [];
    const findMatch = (id, email, name) => entries.find((e) =>
      (id && e.id === id) ||
      (email && e.email && normEmail(e.email) === normEmail(email)) ||
      (name && e.name && normName(e.name) === normName(name))
    );

    // Prefer profiles UUID so assignedToId matches auth.uid() / user.id
    (rawProfiles || []).filter((p) => this._matchSchool(p)).forEach((p) => {
      const role = String(p.role || '').toLowerCase();
      if (role === 'student' || role === 'parent') return;
      const email = normEmail(p.email);
      const name = String(p.name || p.fullName || p.full_name || p.email || '').trim();
      if (!name && !email) return;
      const ex = findMatch(p.id, email, name);
      if (ex) {
        if (p.id) ex.id = p.id;
        if (email) ex.email = email;
        if (!ex.role && p.role) ex.role = p.role;
      } else {
        entries.push({
          id: p.id || email || name,
          name: name || email,
          email,
          role: p.role || 'staff'
        });
      }
    });

    (rawStaff || []).filter((s) => this._matchSchool(s)).forEach((s) => {
      const email = normEmail(s.email);
      const name = String(s.name || s.fullName || '').trim();
      if (!name && !email) return;
      const ex = findMatch(s.id, email, name);
      if (ex) {
        if (name && name.length >= (ex.name || '').length) ex.name = name;
        if (email && !ex.email) ex.email = email;
        if (!ex.role && (s.designation || s.role)) ex.role = s.designation || s.role;
      } else {
        entries.push({
          id: s.id || email || name,
          name: name || email,
          email,
          role: s.designation || s.role || 'staff'
        });
      }
    });

    return entries.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }

  static _isTaskAssignedToUser(t, user) {
    const uId = String(user?.id || '').trim();
    const uEmail = String(user?.email || '').trim().toLowerCase();
    const uName = String(user?.name || '').trim().toLowerCase();

    const tAssigneeId = String(t.assignedToId || t.assigned_to_id || '').trim();
    const tAssigneeEmail = String(t.assignedToEmail || t.assigned_to_email || '').trim().toLowerCase();
    const tAssigneeName = String(t.assignedToName || t.assigned_to_name || '').trim().toLowerCase();
    const tUserId = String(t.userId || t.user_id || '').trim();

    if (uId && (tAssigneeId === uId || (!tAssigneeId && !tAssigneeEmail && tUserId === uId))) return true;
    if (uEmail && tAssigneeEmail && tAssigneeEmail === uEmail) return true;
    if (uName && tAssigneeName && !tAssigneeId && !tAssigneeEmail && tAssigneeName === uName) return true;
    return false;
  }

  static async _loadData() {
    const forceCloud = typeof navigator === 'undefined' || navigator.onLine !== false;
    this._schemaWarning = '';
    const [rawTasks, rawStaff, rawProfiles] = await Promise.all([
      dbService.select('staff_tasks', null, forceCloud).catch((err) => {
        console.warn('staff_tasks load error:', err);
        return [];
      }),
      dbService.select('staff_directory').catch(() => []),
      dbService.select('profiles').catch(() => []),
      ExamLogisticsModule.loadContextForDuties().catch((err) => {
        console.warn('Exam invigilation context load error:', err);
      })
    ]);

    this._staff = this._mergeStaffList(rawStaff, rawProfiles);
    const schoolTasks = (rawTasks || []).filter((t) => this._matchSchool(t));
    this._tasks = schoolTasks.sort((a, b) => {
      const sOrder = { 'To Do': 0, 'In Progress': 1, 'Completed': 2 };
      const sd = (sOrder[a.status] ?? 9) - (sOrder[b.status] ?? 9);
      if (sd !== 0) return sd;
      const ad = String(a.dueDate || a.due_date || '9999-12-31');
      const bd = String(b.dueDate || b.due_date || '9999-12-31');
      return ad.localeCompare(bd);
    });
  }

  static async render(container) {
    this._container = container;
    await this._loadData();

    const user = authService.getCurrentUser() || {};
    const isAdmin = this._isAdmin();

    // Ensure valid default tab per role
    if (isAdmin && !['tasks', 'invigilation'].includes(this._subTab)) this._subTab = 'tasks';
    if (!isAdmin && !['all', 'tasks', 'invigilation'].includes(this._subTab)) this._subTab = 'all';

    const visibleTasks = isAdmin
      ? this._tasks
      : this._tasks.filter((t) => this._isTaskAssignedToUser(t, user));

    const myInvDuties = isAdmin
      ? (ExamLogisticsModule._invigilators || [])
      : ExamLogisticsModule._getMyInvigilatorDuties(user, false);
    const activeInvCount = isAdmin
      ? myInvDuties.length
      : myInvDuties.filter((d) => ExamLogisticsModule._getDutyWindowStatus(d).state !== 'ended').length;

    const todoCount = visibleTasks.filter((t) => (t.status || 'To Do') === 'To Do').length;
    const inProgCount = visibleTasks.filter((t) => t.status === 'In Progress').length;
    const doneCount = visibleTasks.filter((t) => t.status === 'Completed').length;

    const q = this._search.trim().toLowerCase();
    const filteredTasks = visibleTasks.filter((t) => {
      if (this._statusFilter !== 'all' && (t.status || 'To Do') !== this._statusFilter) return false;
      if (this._typeFilter !== 'all' && String(t.taskType || t.task_type || 'Task') !== this._typeFilter) return false;
      if (isAdmin && this._assigneeFilter !== 'all') {
        const aKey = String(t.assignedToId || t.assigned_to_id || t.assignedToEmail || t.assigned_to_email || '').toLowerCase();
        if (aKey !== this._assigneeFilter.toLowerCase()) return false;
      }
      if (!q) return true;
      return [
        t.title, t.description, t.taskType, t.task_type,
        t.assignedToName, t.assigned_to_name, t.assignedToEmail, t.assigned_to_email,
        t.assignedByName, t.assigned_by_name
      ].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: isAdmin ? 'Staff Duties & Tasks' : 'My Duties & Tasks',
          subtitle: isAdmin
            ? 'Assign duties & tasks to staff and monitor progress alongside exam invigilation allocations'
            : `Assigned duties, tasks & exam invigilation schedule for ${esc(user.name || 'Staff')}`,
          icon: 'clipboard-list',
          breadcrumbs: [
            { label: 'Campus Core' },
            { label: isAdmin ? 'Staff Duties & Tasks' : 'My Duties & Tasks' }
          ],
          actions: isAdmin
            ? `<button type="button" class="btn btn-primary" id="btn-duty-assign"><i data-lucide="plus"></i> Assign Task / Duty</button>`
            : `<button type="button" class="btn btn-secondary" id="btn-duty-refresh"><i data-lucide="refresh-cw"></i> Refresh</button>`
        })}

        ${this._schemaWarning ? `
          <div style="margin-bottom:16px; padding:12px 14px; border-radius:12px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.45); color:#b45309; font-size:0.84rem; display:flex; align-items:flex-start; gap:8px;">
            <i data-lucide="alert-triangle" style="width:18px; height:18px; flex-shrink:0; margin-top:1px;"></i>
            <div>${esc(this._schemaWarning)}</div>
          </div>
        ` : ''}

        <div class="kpi-grid">
          ${UIComponents.renderKpiCard({
            title: isAdmin ? 'Exam Invigilations' : 'My Invigilation',
            value: activeInvCount,
            icon: 'user-check',
            color: 'blue',
            subtitle: isAdmin ? 'Assigned Hall Duties' : 'Active / Upcoming'
          })}
          ${UIComponents.renderKpiCard({ title: 'To Do', value: todoCount, icon: 'clock', color: 'amber', subtitle: 'Awaiting Start' })}
          ${UIComponents.renderKpiCard({ title: 'In Progress', value: inProgCount, icon: 'loader', color: 'purple', subtitle: 'Currently Working' })}
          ${UIComponents.renderKpiCard({ title: 'Completed', value: doneCount, icon: 'check-circle-2', color: 'emerald', subtitle: 'Finished Items' })}
        </div>

        <div class="tms-tab-scroll-wrapper" style="margin-bottom:16px;">
          <div class="tms-segmented-tabs tms-tab-scroll-rail">
            ${!isAdmin ? `
              <button type="button" class="tms-tab-pill ${this._subTab === 'all' ? 'active' : ''}" data-duty-tab="all">
                <i data-lucide="layers"></i><span>All My Duties</span><span class="tab-badge">${activeInvCount + todoCount + inProgCount}</span>
              </button>
            ` : ''}
            <button type="button" class="tms-tab-pill ${this._subTab === 'tasks' ? 'active' : ''}" data-duty-tab="tasks">
              <i data-lucide="check-square"></i><span>Tasks &amp; Duties</span><span class="tab-badge">${visibleTasks.length}</span>
            </button>
            <button type="button" class="tms-tab-pill ${this._subTab === 'invigilation' ? 'active' : ''}" data-duty-tab="invigilation">
              <i data-lucide="user-check"></i><span>Exam Invigilation</span><span class="tab-badge">${activeInvCount}</span>
            </button>
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:16px;">
          ${!isAdmin && (this._subTab === 'all' || this._subTab === 'invigilation')
            ? ExamLogisticsModule.renderMyInvigilatorDutiesMarkup(user)
            : ''}

          ${(this._subTab === 'all' || this._subTab === 'tasks')
            ? this._renderTasksSection(filteredTasks, isAdmin)
            : ''}

          ${isAdmin && this._subTab === 'invigilation'
            ? this._renderAdminInvigilationSummary()
            : ''}
        </div>
      </div>
    `;

    this._bindEvents(container, user, isAdmin);
    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
  }

  static _renderTasksSection(tasks, isAdmin) {
    const todayIso = this._localTodayIso();
    const prioBadge = (p) => p === 'High' ? 'badge-danger' : (p === 'Low' ? 'badge-info' : 'badge-warning');
    const typeBadge = (t) => t === 'Duty' ? 'badge-info' : (t === 'Follow-up' ? 'badge-warning' : 'badge-secondary');
    const statusBadge = (s) => s === 'Completed' ? 'badge-success' : (s === 'In Progress' ? 'badge-info' : 'badge-secondary');

    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">${isAdmin ? 'Assigned Staff Tasks & Duties' : 'My Assigned Tasks & Duties'}</h3>
              <p class="card-desc" style="margin-top:2px;">
                ${isAdmin
                  ? 'Create tasks or ongoing duties for any staff member (including Finance / Hashim). Staff see them immediately in their portal and update status as they complete them.'
                  : 'Update the status as you work through duties and tasks assigned by administration.'}
              </p>
            </div>
            <div class="ind-roster-controls">
              <input type="text" class="form-input" id="duty-search" value="${esc(this._search)}" placeholder="Search title, staff..." style="height:38px; max-width:190px; border-radius:10px;">
              ${isAdmin ? `
                <select class="form-select" id="duty-assignee-filter" style="height:38px; min-width:155px; border-radius:10px;">
                  <option value="all">All Staff</option>
                  ${this._staff.map((st) => `<option value="${esc(st.id)}" ${this._assigneeFilter === st.id ? 'selected' : ''}>${esc(st.name)}</option>`).join('')}
                </select>
              ` : ''}
              <select class="form-select" id="duty-type-filter" style="height:38px; min-width:115px; border-radius:10px;">
                <option value="all">All Types</option>
                ${TASK_TYPES.map((tp) => `<option value="${esc(tp)}" ${this._typeFilter === tp ? 'selected' : ''}>${esc(tp)}</option>`).join('')}
              </select>
              <select class="form-select" id="duty-status-filter" style="height:38px; min-width:125px; border-radius:10px;">
                <option value="all">All Status</option>
                ${TASK_STATUSES.map((st) => `<option value="${esc(st)}" ${this._statusFilter === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        ${tasks.length ? `
          <div style="display:flex; flex-direction:column; gap:10px;">
            ${tasks.map((t) => {
              const status = t.status || 'To Do';
              const prio = t.priority || 'Medium';
              const type = t.taskType || t.task_type || 'Task';
              const desc = t.description || '';
              const dueRaw = String(t.dueDate || t.due_date || '').slice(0, 10);
              const isOverdue = dueRaw && status !== 'Completed' && dueRaw < todayIso;
              const assigneeName = t.assignedToName || t.assigned_to_name || t.assignedToEmail || t.assigned_to_email || 'Unassigned';
              const assignedBy = t.assignedByName || t.assigned_by_name || '';
              const isDone = status === 'Completed';
              return `
                <div style="border:1.5px solid ${isOverdue ? '#ef4444' : (isDone ? 'rgba(16,185,129,0.4)' : 'var(--border-color)')}; border-radius:14px; padding:14px 16px; background:${isDone ? 'rgba(16,185,129,0.04)' : 'var(--bg-subtle, #f8fafc)'}; display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px;">
                  <div style="flex:1; min-width:220px;">
                    <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap; margin-bottom:4px;">
                      <span class="badge ${typeBadge(type)}" style="font-size:0.68rem;">${esc(type)}</span>
                      <span class="badge ${prioBadge(prio)}" style="font-size:0.68rem;">${esc(prio)} Priority</span>
                      <span class="badge ${statusBadge(status)}" style="font-size:0.68rem;">${esc(status)}</span>
                      ${isOverdue ? '<span class="badge badge-danger" style="font-size:0.66rem;">Overdue</span>' : ''}
                    </div>
                    <div style="font-weight:800; font-size:0.96rem; color:var(--text-main); ${isDone ? 'text-decoration:line-through; opacity:0.75;' : ''}">${esc(t.title)}</div>
                    ${desc ? `<div style="font-size:0.83rem; color:var(--text-muted); margin-top:4px; line-height:1.45; white-space:pre-line;">${esc(desc)}</div>` : ''}
                    <div style="display:flex; flex-wrap:wrap; gap:12px; font-size:0.75rem; color:var(--text-muted); margin-top:8px;">
                      ${isAdmin ? `<span><i data-lucide="user" style="width:12px;height:12px;vertical-align:-2px;"></i> Assigned to: <strong style="color:var(--text-main);">${esc(assigneeName)}</strong></span>` : ''}
                      ${assignedBy ? `<span><i data-lucide="shield-check" style="width:12px;height:12px;vertical-align:-2px;"></i> By: <strong>${esc(assignedBy)}</strong></span>` : ''}
                      ${dueRaw ? `<span style="color:${isOverdue ? '#dc2626' : 'inherit'}; font-weight:${isOverdue ? '700' : '500'};"><i data-lucide="calendar" style="width:12px;height:12px;vertical-align:-2px;"></i> Due: ${esc(formatDateDDMMYYYY(dueRaw))}</span>` : ''}
                      ${t.completedAt || t.completed_at ? `<span style="color:#059669;"><i data-lucide="check-check" style="width:12px;height:12px;vertical-align:-2px;"></i> Done ${esc(formatTime12h(t.completedAt || t.completed_at))}</span>` : ''}
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <select class="form-select duty-status-select" data-id="${esc(t.id)}" style="height:34px; min-width:132px; font-size:0.8rem; border-radius:9px;">
                      ${TASK_STATUSES.map((st) => `<option value="${esc(st)}" ${status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
                    </select>
                    ${isAdmin ? `
                      <button type="button" class="tms-table-action-btn btn-duty-edit" data-id="${esc(t.id)}" title="Edit"><i data-lucide="pencil" style="width:14px;height:14px;"></i></button>
                      <button type="button" class="tms-table-action-btn btn-duty-del" data-id="${esc(t.id)}" title="Delete" style="color:#ef4444;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div style="text-align:center; padding:34px 20px; color:var(--text-muted);">
            <i data-lucide="inbox" style="width:36px;height:36px;margin-bottom:8px;opacity:0.6;"></i>
            <div style="font-weight:700; margin-bottom:2px;">${isAdmin ? 'No tasks or duties match this filter.' : 'No tasks or duties assigned to you yet.'}</div>
            <div style="font-size:0.8rem;">${isAdmin ? 'Click "Assign Task / Duty" above to assign work to any staff member.' : 'When administration assigns a task or duty, it will appear right here.'}</div>
          </div>
        `}
      </div>
    `;
  }

  static _renderAdminInvigilationSummary() {
    const list = ExamLogisticsModule._invigilators || [];
    return `
      <div class="card">
        <div class="card-header ind-roster-header">
          <div class="ind-roster-header-inner">
            <div class="ind-roster-heading">
              <h3 class="card-title">Exam Invigilation Allocations</h3>
              <p class="card-desc" style="margin-top:2px;">All assigned exam hall invigilators appear automatically inside each staff member's <strong>My Duties &amp; Tasks</strong> portal.</p>
            </div>
            <a href="#/examinations" class="btn btn-primary btn-sm"><i data-lucide="external-link"></i> Manage in Examinations</a>
          </div>
        </div>
        <div class="table-responsive">
          <table class="tms-table" style="width:100%;">
            <thead>
              <tr>
                <th>STAFF / INVIGILATOR</th>
                <th>ROLE</th>
                <th>HALL</th>
                <th>SUBJECT</th>
                <th>DATE &amp; TIME</th>
              </tr>
            </thead>
            <tbody>
              ${list.length ? list.map((iv) => `
                <tr>
                  <td style="font-weight:700;">
                    <div>${esc(iv.staffName || '—')}</div>
                    ${iv.staffEmail ? `<div style="font-size:0.7rem; color:#1A659F; font-weight:600;">${esc(iv.staffEmail)}</div>` : ''}
                  </td>
                  <td><span class="badge badge-info">${esc(iv.roleLabel || 'Invigilator')}</span></td>
                  <td>${esc(iv.hallName || '—')}</td>
                  <td>${esc(iv.subject || 'General Duty')}</td>
                  <td style="font-size:0.82rem; white-space:nowrap;">${esc(iv.examDate ? formatDateDDMMYYYY(iv.examDate) : '—')}${iv.startTime ? ` · ${esc(formatTime12h(iv.startTime))} – ${esc(formatTime12h(iv.endTime))}` : ''}</td>
                </tr>
              `).join('') : '<tr><td colspan="5" style="text-align:center; padding:26px; color:var(--text-muted);">No invigilation duties assigned yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  static _bindEvents(container, user, isAdmin) {
    container.querySelectorAll('[data-duty-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        this._subTab = b.dataset.dutyTab;
        this.render(container);
      });
    });

    container.querySelector('#btn-duty-refresh')?.addEventListener('click', () => this.render(container));
    container.querySelector('#btn-duty-assign')?.addEventListener('click', () => this.openAssignTaskModal(null));

    const searchInp = container.querySelector('#duty-search');
    searchInp?.addEventListener('input', (e) => {
      this._search = e.target.value;
      const caret = e.target.selectionStart;
      this.render(container).then(() => {
        const el = container.querySelector('#duty-search');
        if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch (_) {} }
      });
    });

    container.querySelector('#duty-assignee-filter')?.addEventListener('change', (e) => {
      this._assigneeFilter = e.target.value;
      this.render(container);
    });
    container.querySelector('#duty-type-filter')?.addEventListener('change', (e) => {
      this._typeFilter = e.target.value;
      this.render(container);
    });
    container.querySelector('#duty-status-filter')?.addEventListener('change', (e) => {
      this._statusFilter = e.target.value;
      this.render(container);
    });

    // Quick status update (both Admin and assigned staff)
    container.querySelectorAll('.duty-status-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const t = this._tasks.find((x) => x.id === sel.dataset.id);
        if (!t) return;
        const nextStatus = sel.value;
        const res = await dbService.update('staff_tasks', t.id, {
          status: nextStatus,
          completedAt: nextStatus === 'Completed' ? new Date().toISOString() : null
        });
        if (res && res._syncError) {
          this._schemaWarning = `Could not sync status update: ${res._syncError}. Run schema-update-11-staff-duties-rls.sql in Supabase SQL Editor if you haven't yet.`;
          UIComponents.showToast('Could not update task status — check SQL policy notice.', 'danger');
          await this.render(container);
          return;
        }
        await auditService.log('DUTY_TASK_STATUS', 'STAFF', { taskId: t.id, title: t.title, status: nextStatus }, t.id);
        UIComponents.showToast(`Marked as ${nextStatus}.`, 'success');
        await this.render(container);
      });
    });

    container.querySelectorAll('.btn-duty-edit').forEach((b) => {
      b.addEventListener('click', () => {
        const t = this._tasks.find((x) => x.id === b.dataset.id);
        if (t) this.openAssignTaskModal(t);
      });
    });

    container.querySelectorAll('.btn-duty-del').forEach((b) => {
      b.addEventListener('click', async () => {
        const t = this._tasks.find((x) => x.id === b.dataset.id);
        if (!t) return;
        const ok = await UIComponents.confirm({
          title: 'Delete Task / Duty?',
          message: `Remove "${t.title}" assigned to ${t.assignedToName || t.assignedToEmail || 'staff'}?`,
          confirmText: 'Delete',
          icon: 'trash-2'
        });
        if (!ok) return;
        const res = await dbService.delete('staff_tasks', t.id);
        if (res && res._syncError) {
          UIComponents.showToast(`Delete failed: ${res._syncError}`, 'danger');
          return;
        }
        await auditService.log('DUTY_TASK_DELETED', 'STAFF', { taskId: t.id, title: t.title }, t.id);
        UIComponents.showToast('Task deleted.', 'success');
        await this.render(container);
      });
    });

    // Live-window Exam Invigilation Attendance & Marks handlers (reused single source of truth)
    if (!isAdmin) {
      ExamLogisticsModule.bindMyInvigilatorDutiesEvents(container, user, () => this.render(container));
    }
  }

  static openAssignTaskModal(task = null) {
    const isEdit = Boolean(task);
    const t = task || {};
    const curAssigneeId = t.assignedToId || t.assigned_to_id || '';
    const curAssigneeEmail = String(t.assignedToEmail || t.assigned_to_email || '').toLowerCase();

    const bodyHtml = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div class="form-group" style="grid-column:1/-1; margin:0;">
          <label class="form-label" style="font-weight:700;">Assign To Staff *</label>
          <select class="form-select" id="dt-assignee">
            <option value="">Select staff member...</option>
            ${this._staff.map((st) => {
              const sel = (curAssigneeId && st.id === curAssigneeId) || (curAssigneeEmail && st.email === curAssigneeEmail);
              return `<option value="${esc(st.id)}" ${sel ? 'selected' : ''}>${esc(st.name)}${st.role ? ` (${esc(st.role)})` : ''}${st.email ? ` — ${esc(st.email)}` : ''}</option>`;
            }).join('')}
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1; margin:0;">
          <label class="form-label" style="font-weight:700;">Title *</label>
          <input type="text" class="form-input" id="dt-title" value="${esc(t.title || '')}" placeholder="e.g. Collect pending exam fees for Level 2">
        </div>
        <div class="form-group" style="grid-column:1/-1; margin:0;">
          <label class="form-label" style="font-weight:700;">Instructions / Details</label>
          <textarea class="form-input" id="dt-desc" rows="3" placeholder="Add notes, deadline instructions, or checklist details...">${esc(t.description || '')}</textarea>
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Type</label>
          <select class="form-select" id="dt-type">
            ${TASK_TYPES.map((tp) => `<option value="${esc(tp)}" ${(t.taskType || t.task_type || 'Task') === tp ? 'selected' : ''}>${esc(tp)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Priority</label>
          <select class="form-select" id="dt-priority">
            ${TASK_PRIORITIES.map((p) => `<option value="${esc(p)}" ${(t.priority || 'Medium') === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Due Date</label>
          <input type="date" class="form-input" id="dt-due" value="${esc(String(t.dueDate || t.due_date || '').slice(0, 10))}">
        </div>
        <div class="form-group" style="margin:0;">
          <label class="form-label" style="font-weight:700;">Status</label>
          <select class="form-select" id="dt-status">
            ${TASK_STATUSES.map((st) => `<option value="${esc(st)}" ${(t.status || 'To Do') === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
          </select>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: isEdit ? 'Edit Task / Duty' : 'Assign Task / Duty',
      bodyHtml,
      maxWidth: '580px',
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-dt-save"><i data-lucide="save"></i> ${isEdit ? 'Save Changes' : 'Assign Now'}</button>
      `
    });

    document.getElementById('btn-dt-save')?.addEventListener('click', async () => {
      const assigneeId = document.getElementById('dt-assignee')?.value || '';
      const title = (document.getElementById('dt-title')?.value || '').trim();
      if (!assigneeId) { UIComponents.showToast('Please select a staff member.', 'warning'); return; }
      if (!title) { UIComponents.showToast('Please enter a task/duty title.', 'warning'); return; }

      const staffObj = this._staff.find((s) => s.id === assigneeId);
      const user = authService.getCurrentUser() || {};
      const status = document.getElementById('dt-status')?.value || 'To Do';

      const payload = {
        schoolId: this._activeSchoolId(),
        userId: staffObj?.id || assigneeId,
        title,
        description: (document.getElementById('dt-desc')?.value || '').trim() || null,
        taskType: document.getElementById('dt-type')?.value || 'Task',
        priority: document.getElementById('dt-priority')?.value || 'Medium',
        status,
        dueDate: document.getElementById('dt-due')?.value || null,
        assignedToId: staffObj?.id || assigneeId,
        assignedToEmail: staffObj?.email || null,
        assignedToName: staffObj?.name || '',
        assignedById: user.id || null,
        assignedByName: user.name || 'Admin',
        completedAt: status === 'Completed' ? new Date().toISOString() : null
      };

      const res = isEdit
        ? await dbService.update('staff_tasks', t.id, payload)
        : await dbService.insert('staff_tasks', payload);

      if (res && res._syncError) {
        this._schemaWarning = `Could not save task/duty: ${res._syncError}. Run schema-update-11-staff-duties-rls.sql once in Supabase SQL Editor to enable admin task assignment.`;
        UIComponents.closeModal();
        UIComponents.showToast('Run schema-update-11-staff-duties-rls.sql in Supabase first.', 'danger');
        await this.render(this._container);
        return;
      }

      await auditService.log(
        isEdit ? 'DUTY_TASK_UPDATED' : 'DUTY_TASK_ASSIGNED',
        'STAFF',
        { title, assignedTo: payload.assignedToName, type: payload.taskType, status },
        isEdit ? t.id : (res?.id || null)
      );
      UIComponents.closeModal();
      UIComponents.showToast(isEdit ? 'Task updated.' : `Assigned "${title}" to ${payload.assignedToName || 'staff'}.`, 'success');
      await this.render(this._container);
    });

    UIComponents.refreshIcons();
    UIComponents.enhanceAllSelects();
  }
}

export default DutiesModule;
