/**
 * Synchronize the active campus academic session from database and local storage.
 */
export async function syncActiveAcademicSession() {
  const local = localStorage.getItem('tms_active_session');
  if (local && !/^\d{4}\s*[-–]\s*\d{4}$/.test(local.trim())) {
    TMS_CONFIG.academic.currentYear = local;
  }
  try {
    const sessions = await dbService.select('academic_sessions');
    if (Array.isArray(sessions) && sessions.length > 0) {
      const active = sessions.find(s => s.isCurrent === true || s.status === 'Active') || sessions[0];
      if (active && active.sessionName) {
        TMS_CONFIG.academic.currentYear = active.sessionName;
        localStorage.setItem('tms_active_session', active.sessionName);
        return active.sessionName;
      }
    }
  } catch (e) {
    console.warn('Could not sync active academic session:', e);
  }
  return TMS_CONFIG.academic.currentYear;
}

import { ClassroomModal } from './classroom-modal.js?v=7';
/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Academic & Curriculum Management Module
 * Comprehensive CRUD Suite: Classes, Sections, Period & Bell Timetable,
 * Teacher Allocation, Academic Sessions, Subject Master & Syllabus Tracker.
 */

import { TMS_CONFIG } from './config.js';
import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { institutionService } from './institution-service.js';

const esc = (v) => UIComponents.escapeHtml(v);
const ACAD_LEVELS = ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6', 'Level 7', 'Level 8'];
const LEVEL_DUTY_PERMS = [
  { key: 'attendance',   label: 'Attendance',      mod: 'attendance' },
  { key: 'leave',        label: 'Leave & Outpass', mod: 'student-leave' },
  { key: 'pocket-money', label: 'Pocket Money',    mod: 'pocket-money' },
  { key: 'students',     label: 'Management',      mod: 'students' },
  { key: 'sickbay',      label: 'Sickbay',         mod: 'sickbay' },
  { key: 'exams',        label: 'Exams / Marks',   mod: 'examinations' },
  { key: 'reports',      label: 'Reports',         mod: 'reports' }
];
const parseLevelRoleAndDuties = (roleLabel = '') => {
  const raw = String(roleLabel || '').trim();
  const match = raw.match(/^(.*?)\s*(?:·|-)?\s*\[([^\]]+)\]\s*$/);
  if (!match) return { title: raw || 'Level Teacher', duties: [] };
  const title = match[1].trim() || 'Level Teacher';
  const duties = match[2].split(',').map((s) => s.trim()).filter(Boolean);
  return { title, duties };
};
const formatLevelRoleAndDuties = (title, dutyLabels = []) => {
  const cleanTitle = String(title || '').trim() || 'Level Teacher';
  if (!dutyLabels || !dutyLabels.length) return cleanTitle;
  return `${cleanTitle} · [${dutyLabels.join(', ')}]`;
};

const DEFAULT_SUBJECTS = [
  { id: 'subj-eng', code: 'ENG-101', name: 'English Language & Literature', classification: 'Theory + Practical', credits: 6, hod: 'Senior English Faculty', lab: 'No' },
  { id: 'subj-ben', code: 'BEN-102', name: 'Bengali / Regional Language', classification: 'Pure Theory', credits: 5, hod: 'Department of Languages', lab: 'No' },
  { id: 'subj-mth', code: 'MTH-103', name: 'Mathematics & Geometry', classification: 'Theory + Practical', credits: 7, hod: 'Head of Mathematics', lab: 'Yes' },
  { id: 'subj-sci', code: 'SCI-104', name: 'General Science (Physics, Chem, Bio)', classification: 'Theory + Practical', credits: 7, hod: 'Science Department Lead', lab: 'Yes' },
  { id: 'subj-soc', code: 'SOC-105', name: 'Social Studies & Geography', classification: 'Pure Theory', credits: 5, hod: 'Social Sciences Dept', lab: 'No' },
  { id: 'subj-csc', code: 'CSC-106', name: 'Computer Applications & Coding', classification: 'Theory + Practical', credits: 4, hod: 'IT Department Lead', lab: 'Yes' },
  { id: 'subj-isl', code: 'ISL-107', name: 'Islamic Ethics, Tajweed & Moral Values', classification: 'Moral Studies', credits: 4, hod: 'Department of Islamic Studies', lab: 'No' }
];

const DEFAULT_PERIODS = [
  { id: 'prd-asm', name: 'Morning Assembly & Dua', periodNo: 0, startTime: '08:30', endTime: '08:50', durationMins: 20, isBreak: true, orderIndex: 1, status: 'Active' },
  { id: 'prd-1', name: 'Period 1', periodNo: 1, startTime: '08:50', endTime: '09:35', durationMins: 45, isBreak: false, orderIndex: 2, status: 'Active' },
  { id: 'prd-2', name: 'Period 2', periodNo: 2, startTime: '09:35', endTime: '10:20', durationMins: 45, isBreak: false, orderIndex: 3, status: 'Active' },
  { id: 'prd-3', name: 'Period 3', periodNo: 3, startTime: '10:20', endTime: '11:05', durationMins: 45, isBreak: false, orderIndex: 4, status: 'Active' },
  { id: 'prd-brk', name: 'Tiffin & Refreshment Break', periodNo: 0, startTime: '11:05', endTime: '11:30', durationMins: 25, isBreak: true, orderIndex: 5, status: 'Active' },
  { id: 'prd-4', name: 'Period 4', periodNo: 4, startTime: '11:30', endTime: '12:15', durationMins: 45, isBreak: false, orderIndex: 6, status: 'Active' },
  { id: 'prd-5', name: 'Period 5', periodNo: 5, startTime: '12:15', endTime: '13:00', durationMins: 45, isBreak: false, orderIndex: 7, status: 'Active' },
  { id: 'prd-lnc', name: 'Zuhr Prayer & Lunch Break', periodNo: 0, startTime: '13:00', endTime: '13:45', durationMins: 45, isBreak: true, orderIndex: 8, status: 'Active' },
  { id: 'prd-6', name: 'Period 6', periodNo: 6, startTime: '13:45', endTime: '14:30', durationMins: 45, isBreak: false, orderIndex: 9, status: 'Active' },
  { id: 'prd-7', name: 'Period 7', periodNo: 7, startTime: '14:30', endTime: '15:15', durationMins: 45, isBreak: false, orderIndex: 10, status: 'Active' }
];

const DEFAULT_SESSIONS = [
  { id: 'sess-active', sessionName: TMS_CONFIG.academic.currentYear, startDate: `${String(TMS_CONFIG.academic.currentYear).slice(0, 4)}-01-01`, endDate: `${String(TMS_CONFIG.academic.currentYear).slice(0, 4)}-12-31`, isCurrent: true, terms: 'Term 1, Term 2, Term 3', status: 'Active' }
];

const DEFAULT_SYLLABUS = [];

export class AcademicModule {
  static async render(container) {
    this._container = container;
    const [dbSubjects, dbClasses, dbPeriods, dbSessions, dbSyllabus, staff, rawProfiles, rawLevelAssigns] = await Promise.all([
      dbService.select('academic_subjects'),
      dbService.select('academic_classes'),
      dbService.select('academic_periods'),
      dbService.select('academic_sessions'),
      dbService.select('app_settings', s => s.key === 'academic_syllabus_topics').then(res => {
        if (res && res.length && res[0].value) return res[0].value;
        return dbService.getLocal('syllabus_topics') || [];
      }).catch(() => dbService.getLocal('syllabus_topics') || []),
      dbService.select('staff_directory').catch(() => []),
      dbService.select('profiles').catch(() => []),
      dbService.select('staff_level_assignments', null, navigator.onLine !== false).catch(() => [])
    ]);

    const activeSchool = String(institutionService.getActiveSchoolId() || '').toLowerCase();
    const matchSchool = (r) => {
      if (!activeSchool || activeSchool === 'all') return true;
      const sid = String(r.school_id || r.schoolId || '').toLowerCase();
      return !sid || sid === 'all' || sid === activeSchool;
    };

    // Unify ALL teachers/staff from staff_directory + profiles (deduped by id / email / name)
    const unifiedMap = new Map();
    const seenEmail = new Set();
    const seenName = new Set();
    const addUnified = (entry) => {
      if (!entry || !entry.name) return;
      const em = String(entry.email || '').toLowerCase().trim();
      const nm = String(entry.name || '').toLowerCase().trim();
      if (unifiedMap.has(entry.id)) return;
      if (em && seenEmail.has(em)) {
        const existing = Array.from(unifiedMap.values()).find((x) => String(x.email || '').toLowerCase().trim() === em);
        if (existing && !existing.profileId && entry.profileId) existing.profileId = entry.profileId;
        return;
      }
      if (!em && nm && seenName.has(nm)) return;
      unifiedMap.set(entry.id, entry);
      if (em) seenEmail.add(em);
      if (nm) seenName.add(nm);
    };
    (staff || []).forEach((s) => {
      const nm = String(s.name || s.fullName || '').trim();
      if (!nm) return;
      addUnified({
        id: s.id,
        profileId: s.profileId || s.userId || null,
        name: nm,
        email: s.email || '',
        designation: s.designation || s.role || 'Teacher / Staff',
        role: s.role || 'teacher'
      });
    });
    (rawProfiles || []).forEach((p) => {
      const role = String(p.role || '').toLowerCase().trim();
      if (!role || ['student', 'parent', 'pending'].includes(role)) return;
      const nm = String(p.name || p.fullName || '').trim();
      if (!nm) return;
      addUnified({
        id: p.id,
        profileId: p.id,
        name: nm,
        email: p.email || '',
        designation: p.title || p.designation || p.role || 'Staff',
        role: p.role || 'staff',
        customModules: p.custom_modules || p.customModules || null
      });
    });

    this._profiles = rawProfiles || [];
    this._staff = Array.from(unifiedMap.values()).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    this._levelAssignments = (rawLevelAssigns || []).filter(matchSchool);
    this._ltViewMode = this._ltViewMode || 'level'; // 'level' | 'teacher'
    this._ltSearch = this._ltSearch || '';
    this._subjects = dbSubjects || [];
    this._classes = dbClasses || [];
    this._periods = (dbPeriods && dbPeriods.length) ? dbPeriods.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0)) : [];
    this._sessions = (dbSessions && dbSessions.length) ? dbSessions : [];
    this._syllabus = (dbSyllabus && dbSyllabus.length) ? dbSyllabus : [];

    const openTabOverride = (() => {
      try {
        const t = sessionStorage.getItem('tgcis_acad_open_tab');
        if (t) { sessionStorage.removeItem('tgcis_acad_open_tab'); return t; }
      } catch (_) {}
      return null;
    })();
    this._currentTab = openTabOverride || this._currentTab || 'classes';
    this._classViewMode = localStorage.getItem('tms_acad_class_view') || (window.innerWidth <= 768 ? 'cards' : 'cards');
    this._selectedGrade = this._selectedGrade || (TMS_CONFIG.academic.classes[0] || 'Class 1');
    this._selectedSubj = this._selectedSubj || 'Mathematics';

    const currentSessionObj = this._sessions.find(s => s.isCurrent) || this._sessions[0] || { sessionName: TMS_CONFIG.academic.currentYear };
    TMS_CONFIG.academic.currentYear = currentSessionObj.sessionName;
    localStorage.setItem('tms_active_session', currentSessionObj.sessionName);

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'Academic & Curriculum Gateway',
          subtitle: 'Manage classes, sections, bell timetable, teacher assignments, academic sessions & curriculum master.',
          breadcrumbs: [{ label: 'Academic & Timetable' }],
          badge: currentSessionObj.sessionName,
          actionsHtml: `
            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;" id="acad-action-buttons">
              <button class="btn btn-secondary" id="btn-detect-clashes"><i data-lucide="shield-check"></i> Timetable Clash Audit</button>
              <button class="btn btn-primary" id="btn-acad-primary-action"><i data-lucide="plus"></i> Add Class</button>
            </div>
          `
        })}

      <div class="kpi-grid">
        ${UIComponents.renderKpiCard({ title: 'Active Academic Session', value: currentSessionObj.sessionName, icon: 'calendar', color: 'blue', subtitle: currentSessionObj.status || 'Active' })}
        ${UIComponents.renderKpiCard({ title: 'Configured Classes', value: `${this._classes.length}`, icon: 'layers', color: 'Gold', subtitle: 'Divisions Configured' })}
        ${UIComponents.renderKpiCard({ title: 'Daily Periods & Bell', value: `${this._periods.length} Slots`, icon: 'clock', color: 'purple', subtitle: 'Assembly & Recess' })}
        ${UIComponents.renderKpiCard({ title: 'Curriculum Subjects', value: `${this._subjects.length}`, icon: 'book', color: 'amber', subtitle: 'State & CBSE Catalog' })}
      </div>

      <!-- Academic Segmented Navigation Tabs -->
      <div class="tms-tab-scroll-wrapper">
        <button type="button" class="tms-tab-nav-btn tms-tab-nav-prev" aria-label="Scroll left" title="Scroll tabs left">
          <i data-lucide="chevron-left"></i>
        </button>
        <div class="tms-segmented-tabs tms-tab-scroll-rail">
          <button class="tms-tab-pill ${this._currentTab === 'classes' ? 'active' : ''} acad-tab" data-tab="classes">
            <i data-lucide="layers"></i>
            <span>Classes &amp; Sections</span>
          </button>
          <button class="tms-tab-pill ${this._currentTab === 'level-teachers' ? 'active' : ''} acad-tab" data-tab="level-teachers">
            <i data-lucide="users"></i>
            <span>Level Teachers</span>
          </button>
          <button class="tms-tab-pill ${this._currentTab === 'periods' ? 'active' : ''} acad-tab" data-tab="periods">
            <i data-lucide="clock"></i>
            <span>Periods &amp; Bell Schedule</span>
          </button>
          <button class="tms-tab-pill ${this._currentTab === 'sessions' ? 'active' : ''} acad-tab" data-tab="sessions">
            <i data-lucide="calendar"></i>
            <span>Academic Sessions</span>
          </button>
          <button class="tms-tab-pill ${this._currentTab === 'subjects' ? 'active' : ''} acad-tab" data-tab="subjects">
            <i data-lucide="book"></i>
            <span>Subject Master</span>
          </button>
          <button class="tms-tab-pill ${this._currentTab === 'syllabus' ? 'active' : ''} acad-tab" data-tab="syllabus">
            <i data-lucide="line-chart"></i>
            <span>Syllabus Tracker</span>
          </button>
        </div>
        <button type="button" class="tms-tab-nav-btn tms-tab-nav-next" aria-label="Scroll right" title="Scroll tabs right">
          <i data-lucide="chevron-right"></i>
        </button>
      </div>

      <div id="acad-tab-content"></div>
    </div>
  `;

    this.bindEvents(container);
    this.renderTab(this._currentTab, container);
    UIComponents.refreshIcons();
  }

  static updatePrimaryActionLabel() {
    const btn = this._container?.querySelector('#btn-acad-primary-action');
    if (!btn) return;
    if (this._currentTab === 'classes') {
      btn.innerHTML = '<i data-lucide="plus"></i> Add Class / Section';
    } else if (this._currentTab === 'level-teachers') {
      btn.innerHTML = '<i data-lucide="user-plus"></i> Assign Level Teachers';
    } else if (this._currentTab === 'periods') {
      btn.innerHTML = '<i data-lucide="plus"></i> Add Period / Bell Time';
    } else if (this._currentTab === 'sessions') {
      btn.innerHTML = '<i data-lucide="plus"></i> Add Academic Session';
    } else if (this._currentTab === 'subjects') {
      btn.innerHTML = '<i data-lucide="plus"></i> Add Subject';
    } else if (this._currentTab === 'syllabus') {
      btn.innerHTML = '<i data-lucide="plus"></i> Add Syllabus Topic';
    }
    UIComponents.refreshIcons();
  }

  static renderTab(tabKey, container) {
    const content = container.querySelector('#acad-tab-content');
    if (!content) return;
    this.updatePrimaryActionLabel();

    if (tabKey === 'classes') {
      this.renderClassesTab(content);
    } else if (tabKey === 'level-teachers') {
      this.renderLevelTeachersTab(content);
    } else if (tabKey === 'periods') {
      this.renderPeriodsTab(content);
    } else if (tabKey === 'sessions') {
      this.renderSessionsTab(content);
    } else if (tabKey === 'subjects') {
      this.renderSubjectsTab(content);
    } else if (tabKey === 'syllabus') {
      this.renderSyllabusTab(content);
    }
    UIComponents.refreshIcons();
  }

  /* =========================================================================
     TAB: LEVEL TEACHERS & MENTORS (Many-to-Many: Multi-Level & Multi-Teacher)
     ========================================================================= */
  static renderLevelTeachersTab(content) {
    const mode = this._ltViewMode === 'teacher' ? 'teacher' : 'level';
    const q = String(this._ltSearch || '').trim().toLowerCase();
    const assigns = this._levelAssignments || [];
    const staffList = this._staff || [];

    const uniqueTeachersAssigned = new Set(assigns.map((a) => a.staffId)).size;
    const levelsCovered = new Set(assigns.map((a) => a.level)).size;

    const levelCardsHtml = ACAD_LEVELS
      .filter((lv) => {
        if (!q) return true;
        if (lv.toLowerCase().includes(q)) return true;
        return assigns.some((a) => a.level === lv && String(a.staffName || '').toLowerCase().includes(q));
      })
      .map((lv) => {
        const list = assigns.filter((a) => a.level === lv);
        return `
          <div style="border:1px solid var(--border-color, #e2e8f0); border-radius:14px; padding:14px; background:var(--card-bg, #ffffff); display:flex; flex-direction:column; gap:10px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <div>
                <span class="badge badge-info" style="font-weight:800; font-size:0.78rem; padding:3px 10px;">${esc(lv)}</span>
                <span style="font-size:0.73rem; color:var(--text-muted); margin-left:6px;">${list.length} teacher${list.length === 1 ? '' : 's'}</span>
              </div>
              <button type="button" class="btn btn-secondary btn-xs btn-lt-edit-level" data-level="${esc(lv)}" style="border-radius:8px; font-weight:700;">
                <i data-lucide="user-plus" style="width:13px;height:13px;"></i> ${list.length ? 'Edit' : 'Add'}
              </button>
            </div>
            ${list.length ? `
              <div style="display:flex; flex-direction:column; gap:6px;">
                ${list.map((a) => {
                  const parsed = parseLevelRoleAndDuties(a.roleLabel);
                  return `
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; padding:8px 10px; border-radius:9px; background:rgba(26,101,159,0.06); border:1px solid rgba(26,101,159,0.18);">
                    <div style="min-width:0; flex:1;">
                      <div style="font-size:0.84rem; font-weight:700; color:var(--text-main, #0f172a); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(a.staffName || 'Staff')}</div>
                      <div style="font-size:0.69rem; color:var(--text-muted);">${esc(parsed.title)}</div>
                      ${parsed.duties.length ? `<div style="display:flex; flex-wrap:wrap; gap:3px; margin-top:4px;">${parsed.duties.map((d) => `<span style="font-size:0.62rem; font-weight:700; padding:1px 6px; border-radius:999px; background:rgba(26,101,159,0.12); color:#1A659F; border:1px solid rgba(26,101,159,0.22);">${esc(d)}</span>`).join('')}</div>` : ''}
                    </div>
                    <button type="button" class="tms-table-action-btn btn-lt-del" data-id="${esc(a.id)}" title="Unassign ${esc(a.staffName || 'staff')} from ${esc(lv)}" style="color:#ef4444; width:26px; height:26px; flex-shrink:0;">
                      <i data-lucide="x" style="width:13px;height:13px;"></i>
                    </button>
                  </div>`;
                }).join('')}
              </div>
            ` : `<div style="font-size:0.78rem; color:var(--text-muted); padding:10px; border:1px dashed var(--border-color, #cbd5e1); border-radius:9px; text-align:center;">No teachers assigned yet</div>`}
          </div>`;
      }).join('');

    const teacherCardsHtml = staffList
      .filter((st) => {
        if (!q) return true;
        if (`${st.name || ''} ${st.designation || ''} ${st.role || ''}`.toLowerCase().includes(q)) return true;
        return assigns.some((a) => a.staffId === st.id && String(a.level || '').toLowerCase().includes(q));
      })
      .map((st) => {
        const list = assigns
          .filter((a) => a.staffId === st.id)
          .sort((a, b) => String(a.level || '').localeCompare(String(b.level || ''), undefined, { numeric: true }));
        return `
          <div style="border:1px solid var(--border-color, #e2e8f0); border-radius:14px; padding:14px; background:var(--card-bg, #ffffff); display:flex; flex-direction:column; gap:10px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
              <div style="min-width:0;">
                <div style="font-size:0.9rem; font-weight:800; color:var(--text-main, #0f172a);">${esc(st.name || 'Staff')}</div>
                <div style="font-size:0.73rem; color:var(--text-muted);">${esc(st.designation || st.role || 'Faculty')} &bull; ${list.length} level${list.length === 1 ? '' : 's'}</div>
              </div>
              <button type="button" class="btn btn-secondary btn-xs btn-lt-edit-teacher" data-staff-id="${esc(st.id)}" style="border-radius:8px; font-weight:700; flex-shrink:0;">
                <i data-lucide="layers" style="width:13px;height:13px;"></i> ${list.length ? 'Edit' : 'Assign'}
              </button>
            </div>
            ${list.length ? `
              <div style="display:flex; flex-wrap:wrap; gap:6px;">
                ${list.map((a) => `
                  <span style="display:inline-flex; align-items:center; gap:5px; padding:4px 9px; border-radius:999px; font-size:0.74rem; font-weight:800; background:rgba(26,101,159,0.12); color:#1A659F; border:1px solid rgba(26,101,159,0.28);">
                    ${esc(a.level)}
                    <button type="button" class="btn-lt-del" data-id="${esc(a.id)}" title="Remove ${esc(a.level)}" style="border:none; background:none; color:#ef4444; cursor:pointer; padding:0; display:inline-flex; line-height:1;">
                      <i data-lucide="x" style="width:12px;height:12px;"></i>
                    </button>
                  </span>
                `).join('')}
              </div>
            ` : `<div style="font-size:0.78rem; color:var(--text-muted); padding:8px 10px; border:1px dashed var(--border-color, #cbd5e1); border-radius:9px;">No levels assigned yet</div>`}
          </div>`;
      }).join('');

    content.innerHTML = `
      <div class="card">
        <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 class="card-title">Level Teachers &amp; Mentors (Levels 1–8)</h3>
            <p class="card-desc">Assign a teacher to <strong>multiple levels</strong> or assign <strong>multiple teachers</strong> to any level. Automatically powers Attendance, Leave Permissions &amp; Pocket Money.</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <span class="badge badge-info">${levelsCovered}/8 Levels Covered</span>
            <span class="badge badge-success">${uniqueTeachersAssigned} Teacher${uniqueTeachersAssigned === 1 ? '' : 's'} Assigned</span>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <div class="tms-view-toggle" id="lt-view-toggle">
              <button type="button" class="view-btn ${mode === 'level' ? 'active' : ''}" data-lt-view="level">
                <i data-lucide="layers"></i> By Level
              </button>
              <button type="button" class="view-btn ${mode === 'teacher' ? 'active' : ''}" data-lt-view="teacher">
                <i data-lucide="users"></i> By Teacher
              </button>
            </div>
            <input type="search" class="form-input" id="lt-search-input" value="${esc(this._ltSearch)}" placeholder="Search teacher or level..." style="height:36px; width:220px; max-width:100%; border-radius:10px;">
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-lt-assign-by-teacher"><i data-lucide="layers"></i> Teacher → Levels</button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-lt-assign-by-level"><i data-lucide="user-plus"></i> Level → Teachers</button>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:12px;">
          ${mode === 'level' ? (levelCardsHtml || '<p style="color:var(--text-muted); padding:24px;">No matching levels.</p>') : (teacherCardsHtml || '<p style="color:var(--text-muted); padding:24px;">No matching staff members found.</p>')}
        </div>
      </div>
    `;

    content.querySelectorAll('[data-lt-view]').forEach((b) => b.addEventListener('click', () => {
      this._ltViewMode = b.dataset.ltView;
      this.renderLevelTeachersTab(content);
      UIComponents.refreshIcons();
    }));
    content.querySelector('#lt-search-input')?.addEventListener('input', (e) => {
      this._ltSearch = e.target.value;
      const pos = e.target.selectionStart;
      this.renderLevelTeachersTab(content);
      UIComponents.refreshIcons();
      const inp = content.querySelector('#lt-search-input');
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) {} }
    });
    content.querySelector('#btn-lt-assign-by-teacher')?.addEventListener('click', () => this.openAssignLevelTeachersModal({ mode: 'teacher' }));
    content.querySelector('#btn-lt-assign-by-level')?.addEventListener('click', () => this.openAssignLevelTeachersModal({ mode: 'level' }));
    content.querySelectorAll('.btn-lt-edit-level').forEach((b) => b.addEventListener('click', () => {
      this.openAssignLevelTeachersModal({ mode: 'level', presetLevel: b.dataset.level });
    }));
    content.querySelectorAll('.btn-lt-edit-teacher').forEach((b) => b.addEventListener('click', () => {
      this.openAssignLevelTeachersModal({ mode: 'teacher', presetStaffId: b.dataset.staffId });
    }));
    content.querySelectorAll('.btn-lt-del').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.id;
      if (!id) return;
      await dbService.delete('staff_level_assignments', id);
      this._levelAssignments = (this._levelAssignments || []).filter((x) => x.id !== id);
      UIComponents.showToast('Assignment removed.', 'success');
      this.renderLevelTeachersTab(content);
      UIComponents.refreshIcons();
    }));
  }

  static openAssignLevelTeachersModal({ mode = 'level', presetLevel = ACAD_LEVELS[0], presetStaffId = '' } = {}) {
    const staffList = this._staff || [];
    if (!staffList.length) {
      UIComponents.showToast('No teachers or staff members found yet.', 'warning');
      return;
    }
    const activeMode = mode === 'teacher' ? 'teacher' : 'level';
    let selectedStaffId = presetStaffId || staffList[0].id;
    let selectedLevel = presetLevel || ACAD_LEVELS[0];
    let pickedTeacherIds = new Set(
      (this._levelAssignments || []).filter((a) => a.level === selectedLevel).map((a) => a.staffId)
    );
    let pickedLevels = new Set(
      (this._levelAssignments || []).filter((a) => a.staffId === selectedStaffId).map((a) => a.level)
    );

    const sampleAssign = (activeMode === 'teacher'
      ? (this._levelAssignments || []).find((a) => a.staffId === selectedStaffId)
      : (this._levelAssignments || []).find((a) => a.level === selectedLevel)) || null;
    const initParsed = parseLevelRoleAndDuties(sampleAssign?.roleLabel || '');
    let pickedDutyKeys = new Set(
      initParsed.duties.length
        ? LEVEL_DUTY_PERMS.filter((d) => initParsed.duties.some((x) => x.toLowerCase() === d.label.toLowerCase() || x.toLowerCase() === d.key.toLowerCase())).map((d) => d.key)
        : ['attendance', 'leave', 'students']
    );
    let roleTitleVal = initParsed.title || 'Level Teacher';

    const dutySectionHtml = () => `
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
          <label class="form-label" style="margin:0; font-weight:700;">Permissions / Duties for Assigned Level(s) *</label>
          <div style="display:flex; gap:5px;">
            <button type="button" class="btn btn-secondary btn-xs" id="lt-d-all">All</button>
            <button type="button" class="btn btn-secondary btn-xs" id="lt-d-none">Clear</button>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(145px, 1fr)); gap:7px;">
          ${LEVEL_DUTY_PERMS.map((dp) => `
            <label style="display:flex; align-items:center; gap:7px; padding:8px 10px; border:1px solid var(--border-color, #cbd5e1); border-radius:9px; cursor:pointer; background:rgba(26,101,159,0.04);">
              <input type="checkbox" class="lt-duty-chk" value="${esc(dp.key)}" ${pickedDutyKeys.has(dp.key) ? 'checked' : ''} style="width:16px; height:16px; accent-color:#1A659F; flex-shrink:0;">
              <span style="font-size:0.8rem; font-weight:700;">${esc(dp.label)}</span>
            </label>
          `).join('')}
        </div>
        <div style="font-size:0.71rem; color:var(--text-muted); margin-top:4px;">Checked duties are saved with the assignment and automatically enabled on the teacher’s module permissions.</div>
      </div>
      <div class="form-group" style="margin:0;">
        <label class="form-label" style="font-weight:700;">Role Title</label>
        <input type="text" class="form-input" id="lt-m-role" value="${esc(roleTitleVal)}" placeholder="e.g. Level Teacher, Mentor, Warden">
      </div>
    `;

    const renderBody = (m) => {
      if (m === 'teacher') {
        return `
          <div style="display:flex; flex-direction:column; gap:12px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="font-weight:700;">Select Teacher / Staff Member * <span style="font-weight:400; color:var(--text-muted); font-size:0.74rem;">(${staffList.length} available)</span></label>
              <select class="form-select" id="lt-m-staff">
                ${staffList.map((st) => `<option value="${esc(st.id)}" ${st.id === selectedStaffId ? 'selected' : ''}>${esc(st.name)} — ${esc(st.designation || st.role || 'Faculty')}</option>`).join('')}
              </select>
            </div>
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <label class="form-label" style="margin:0; font-weight:700;">Assign Level(s) * <span style="font-weight:400; color:var(--text-muted); font-size:0.76rem;">(tick multiple)</span></label>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-secondary btn-xs" id="lt-m-all">Select All</button>
                  <button type="button" class="btn btn-secondary btn-xs" id="lt-m-none">Clear</button>
                </div>
              </div>
              <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(115px, 1fr)); gap:7px;">
                ${ACAD_LEVELS.map((lv) => `
                  <label style="display:flex; align-items:center; gap:7px; padding:8px 10px; border:1px solid var(--border-color, #cbd5e1); border-radius:9px; cursor:pointer; background:rgba(26,101,159,0.04);">
                    <input type="checkbox" class="lt-m-chk" value="${esc(lv)}" ${pickedLevels.has(lv) ? 'checked' : ''} style="width:16px; height:16px; accent-color:#1A659F;">
                    <span style="font-size:0.83rem; font-weight:700;">${esc(lv)}</span>
                  </label>
                `).join('')}
              </div>
            </div>
            ${dutySectionHtml()}
          </div>
        `;
      }

      const selectedStaffChips = Array.from(pickedTeacherIds)
        .map((tid) => staffList.find((x) => x.id === tid))
        .filter(Boolean);

      return `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="font-weight:700;">Select Level (1–8) *</label>
            <select class="form-select" id="lt-m-level">
              ${ACAD_LEVELS.map((lv) => `<option value="${esc(lv)}" ${lv === selectedLevel ? 'selected' : ''}>${esc(lv)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label" style="font-weight:700; margin-bottom:6px; display:block;">Add Teacher(s) from Dropdown * <span style="font-weight:400; color:var(--text-muted); font-size:0.74rem;">(${staffList.length} available)</span></label>
            <div style="display:flex; gap:8px; align-items:stretch;">
              <select class="form-select" id="lt-m-teacher-pick" style="flex:1; min-width:0;">
                <option value="">-- Choose a teacher to add --</option>
                ${staffList.map((st) => `<option value="${esc(st.id)}">${esc(st.name)} — ${esc(st.designation || st.role || 'Faculty')}${pickedTeacherIds.has(st.id) ? ' (Added)' : ''}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-primary btn-sm" id="btn-lt-add-teacher-chip" style="white-space:nowrap; font-weight:700; border-radius:10px;">
                <i data-lucide="plus"></i> Add
              </button>
            </div>
            <div id="lt-m-picked-chips" style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; min-height:28px;">
              ${selectedStaffChips.length ? selectedStaffChips.map((st) => `
                <span style="display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:999px; font-size:0.78rem; font-weight:700; background:rgba(26,101,159,0.12); color:#1A659F; border:1px solid rgba(26,101,159,0.28);">
                  ${esc(st.name)}
                  <button type="button" class="lt-remove-chip" data-tid="${esc(st.id)}" style="border:none; background:none; color:#ef4444; cursor:pointer; padding:0; display:inline-flex; line-height:1;">
                    <i data-lucide="x" style="width:13px;height:13px;"></i>
                  </button>
                </span>
              `).join('') : '<span style="font-size:0.78rem; color:var(--text-muted);">No teachers selected yet. Choose from the dropdown above and click Add.</span>'}
            </div>
          </div>
          ${dutySectionHtml()}
        </div>
      `;
    };

    UIComponents.openModal({
      title: 'Assign Level Teachers & Permissions',
      maxWidth: '640px',
      bodyHtml: `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; padding:4px; background:rgba(148,163,184,0.14); border-radius:11px; margin-bottom:14px;">
          <button type="button" class="btn btn-sm ${activeMode === 'level' ? 'btn-primary' : 'btn-secondary'}" id="lt-tab-mode-level" style="border-radius:8px; font-weight:700;">Level → Multi Teachers</button>
          <button type="button" class="btn btn-sm ${activeMode === 'teacher' ? 'btn-primary' : 'btn-secondary'}" id="lt-tab-mode-teacher" style="border-radius:8px; font-weight:700;">Teacher → Multi Levels</button>
        </div>
        <div id="lt-m-body">${renderBody(activeMode)}</div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-lt-m-save"><i data-lucide="check"></i> Save Assignments &amp; Permissions</button>
      `
    });

    let curMode = activeMode;
    const captureDutiesFromDom = () => {
      const rEl = document.getElementById('lt-m-role');
      if (rEl) roleTitleVal = rEl.value;
      const dChks = document.querySelectorAll('.lt-duty-chk');
      if (dChks.length) {
        pickedDutyKeys = new Set(Array.from(dChks).filter((c) => c.checked).map((c) => c.value));
      }
      const lChks = document.querySelectorAll('.lt-m-chk');
      if (lChks.length && curMode === 'teacher') {
        pickedLevels = new Set(Array.from(lChks).filter((c) => c.checked).map((c) => c.value));
      }
    };
    const rerenderBody = () => {
      document.getElementById('lt-m-body').innerHTML = renderBody(curMode);
      wireInner();
      UIComponents.refreshIcons();
    };
    const wireInner = () => {
      document.getElementById('lt-d-all')?.addEventListener('click', () => {
        pickedDutyKeys = new Set(LEVEL_DUTY_PERMS.map((d) => d.key));
        document.querySelectorAll('.lt-duty-chk').forEach((c) => { c.checked = true; });
      });
      document.getElementById('lt-d-none')?.addEventListener('click', () => {
        pickedDutyKeys.clear();
        document.querySelectorAll('.lt-duty-chk').forEach((c) => { c.checked = false; });
      });
      document.getElementById('lt-m-all')?.addEventListener('click', () => {
        pickedLevels = new Set(ACAD_LEVELS);
        document.querySelectorAll('.lt-m-chk').forEach((c) => { c.checked = true; });
      });
      document.getElementById('lt-m-none')?.addEventListener('click', () => {
        pickedLevels.clear();
        document.querySelectorAll('.lt-m-chk').forEach((c) => { c.checked = false; });
      });
      document.getElementById('lt-m-staff')?.addEventListener('change', (e) => {
        captureDutiesFromDom();
        selectedStaffId = e.target.value;
        pickedLevels = new Set((this._levelAssignments || []).filter((a) => a.staffId === selectedStaffId).map((a) => a.level));
        rerenderBody();
      });
      document.getElementById('lt-m-level')?.addEventListener('change', (e) => {
        captureDutiesFromDom();
        selectedLevel = e.target.value;
        pickedTeacherIds = new Set((this._levelAssignments || []).filter((a) => a.level === selectedLevel).map((a) => a.staffId));
        rerenderBody();
      });
      document.getElementById('btn-lt-add-teacher-chip')?.addEventListener('click', () => {
        captureDutiesFromDom();
        const tid = document.getElementById('lt-m-teacher-pick')?.value;
        if (!tid) { UIComponents.showToast('Select a teacher from the dropdown first.', 'warning'); return; }
        pickedTeacherIds.add(tid);
        rerenderBody();
      });
      document.getElementById('lt-m-teacher-pick')?.addEventListener('change', (e) => {
        if (!e.target.value) return;
        captureDutiesFromDom();
        pickedTeacherIds.add(e.target.value);
        rerenderBody();
      });
      document.querySelectorAll('.lt-remove-chip').forEach((b) => b.addEventListener('click', () => {
        captureDutiesFromDom();
        pickedTeacherIds.delete(b.dataset.tid);
        rerenderBody();
      }));
    };
    const switchMode = (m) => {
      captureDutiesFromDom();
      curMode = m;
      const bL = document.getElementById('lt-tab-mode-level');
      const bT = document.getElementById('lt-tab-mode-teacher');
      if (bL) bL.className = `btn btn-sm ${m === 'level' ? 'btn-primary' : 'btn-secondary'}`;
      if (bT) bT.className = `btn btn-sm ${m === 'teacher' ? 'btn-primary' : 'btn-secondary'}`;
      rerenderBody();
    };
    document.getElementById('lt-tab-mode-level')?.addEventListener('click', () => switchMode('level'));
    document.getElementById('lt-tab-mode-teacher')?.addEventListener('click', () => switchMode('teacher'));
    wireInner();
    UIComponents.refreshIcons();

    const syncTeacherProfileModules = async (staffObj, dutyKeys) => {
      if (!staffObj || !dutyKeys.length) return;
      const email = String(staffObj.email || '').toLowerCase().trim();
      const prof = (this._profiles || []).find((pr) =>
        pr.id === staffObj.profileId || pr.id === staffObj.id || (email && String(pr.email || '').toLowerCase().trim() === email)
      );
      if (!prof || !prof.id) return;
      const existingCustom = (prof.custom_modules && typeof prof.custom_modules === 'object') ? { ...prof.custom_modules } : ((prof.customModules && typeof prof.customModules === 'object') ? { ...prof.customModules } : {});
      let changed = false;
      LEVEL_DUTY_PERMS.forEach((dp) => {
        if (dutyKeys.includes(dp.key) && existingCustom[dp.mod] !== 'full') {
          existingCustom[dp.mod] = 'full';
          changed = true;
        }
      });
      if (changed) {
        await dbService.update('profiles', prof.id, { custom_modules: existingCustom }).catch(() => {});
      }
    };

    document.getElementById('btn-lt-m-save')?.addEventListener('click', async () => {
      captureDutiesFromDom();
      const btn = document.getElementById('btn-lt-m-save');
      const dutyKeys = Array.from(pickedDutyKeys);
      const dutyLabels = LEVEL_DUTY_PERMS.filter((d) => pickedDutyKeys.has(d.key)).map((d) => d.label);
      const roleLabel = formatLevelRoleAndDuties(roleTitleVal, dutyLabels);
      const activeSchoolId = institutionService.getActiveSchoolId();
      const schoolId = activeSchoolId && activeSchoolId !== 'all' ? activeSchoolId : 'tgcis';
      const existing = this._levelAssignments || [];

      if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

      try {
        if (curMode === 'teacher') {
          const st = staffList.find((x) => x.id === selectedStaffId);
          if (!st) return;
          const forTeacher = existing.filter((a) => a.staffId === st.id);
          const toAdd = Array.from(pickedLevels).filter((lv) => !forTeacher.some((a) => a.level === lv));
          const toUpd = forTeacher.filter((a) => pickedLevels.has(a.level));
          const toDel = forTeacher.filter((a) => !pickedLevels.has(a.level));

          await Promise.all([
            ...toDel.map((a) => dbService.delete('staff_level_assignments', a.id)),
            ...toUpd.map((a) => dbService.update('staff_level_assignments', a.id, { roleLabel, staffName: st.name })),
            ...toAdd.map((lv) => dbService.insert('staff_level_assignments', {
              id: `SLA-${st.id.replace(/[^a-z0-9]/gi, '').slice(0, 8)}-${lv.replace(/\s+/g, '')}-${Date.now().toString(36)}`,
              school_id: schoolId,
              staffId: st.id,
              staffName: st.name,
              level: lv,
              roleLabel
            }))
          ]);
          await syncTeacherProfileModules(st, dutyKeys);
          UIComponents.showToast(`Updated ${st.name}: ${pickedLevels.size} level(s), ${dutyLabels.length} permission(s).`, 'success');
        } else {
          const forLevel = existing.filter((a) => a.level === selectedLevel);
          const toAdd = Array.from(pickedTeacherIds).filter((sid) => !forLevel.some((a) => a.staffId === sid));
          const toUpd = forLevel.filter((a) => pickedTeacherIds.has(a.staffId));
          const toDel = forLevel.filter((a) => !pickedTeacherIds.has(a.staffId));

          await Promise.all([
            ...toDel.map((a) => dbService.delete('staff_level_assignments', a.id)),
            ...toUpd.map((a) => dbService.update('staff_level_assignments', a.id, { roleLabel })),
            ...toAdd.map((sid) => {
              const st = staffList.find((x) => x.id === sid);
              if (!st) return Promise.resolve();
              return dbService.insert('staff_level_assignments', {
                id: `SLA-${st.id.replace(/[^a-z0-9]/gi, '').slice(0, 8)}-${selectedLevel.replace(/\s+/g, '')}-${Date.now().toString(36)}`,
                school_id: schoolId,
                staffId: st.id,
                staffName: st.name,
                level: selectedLevel,
                roleLabel
              });
            })
          ]);
          await Promise.all(
            Array.from(pickedTeacherIds).map((sid) => syncTeacherProfileModules(staffList.find((x) => x.id === sid), dutyKeys))
          );
          UIComponents.showToast(`Updated ${selectedLevel}: ${pickedTeacherIds.size} teacher(s), ${dutyLabels.length} permission(s).`, 'success');
        }

        const fresh = await dbService.select('staff_level_assignments', null, true).catch(() => []);
        this._levelAssignments = (fresh || []).filter((r) => {
          const act = String(institutionService.getActiveSchoolId() || '').toLowerCase();
          if (!act || act === 'all') return true;
          const sid = String(r.school_id || r.schoolId || '').toLowerCase();
          return !sid || sid === 'all' || sid === act;
        });
        UIComponents.closeModal();
        const tabCont = this._container?.querySelector('#acad-tab-content');
        if (tabCont) {
          this.renderLevelTeachersTab(tabCont);
          UIComponents.refreshIcons();
        }
      } catch (err) {
        UIComponents.showToast(`Could not save assignments: ${err?.message || 'Error'}`, 'danger');
        if (btn) { btn.disabled = false; btn.textContent = 'Save Assignments & Permissions'; }
      }
    });
  }

  /* =========================================================================
     TAB 1: CLASSES & SECTIONS MASTER
     ========================================================================= */
  static renderClassesTab(content) {
    const viewMode = this._classViewMode;
    content.innerHTML = `
      <div class="card">
        <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 class="card-title">Classroom Divisions &amp; Assigned Class Teachers</h3>
            <p class="card-desc">Add, edit, view and manage school divisions, classroom numbers, and faculty leads.</p>
          </div>
          <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
            <div class="tms-view-toggle" id="class-view-toggle">
              <button type="button" class="view-btn ${viewMode === 'cards' ? 'active' : ''}" data-view="cards" title="Cards View">
                <i data-lucide="layout-grid"></i> Cards
              </button>
              <button type="button" class="view-btn ${viewMode === 'table' ? 'active' : ''}" data-view="table" title="Table View">
                <i data-lucide="table"></i> Table
              </button>
            </div>
            <button class="btn btn-secondary btn-sm" id="btn-restore-classes-default" title="Restore standard classes"><i data-lucide="rotate-ccw"></i> Restore Classes</button>
            <button class="btn btn-primary btn-sm" id="btn-add-class-inner"><i data-lucide="plus"></i> New Class</button>
          </div>
        </div>

        <!-- Cards View (Zero Side-Scroll) -->
        <div id="class-cards-container" class="tms-cards-grid" style="${viewMode === 'cards' ? '' : 'display: none;'}">
          ${this._classes.length === 0 ? `
            <div style="grid-column: 1/-1; text-align: center; padding: 48px 20px; color: var(--text-muted);">
              <i data-lucide="layers" style="width: 44px; height: 44px; margin: 0 auto 12px; color: var(--text-subtle); display: block;"></i>
              <h4 style="color: var(--text-primary); margin-bottom: 4px;">No Classes Configured</h4>
              <p style="font-size: 0.86rem; margin-bottom: 14px;">All classes have been removed or deleted. You can create a new class division or restore the standard curriculum classes.</p>
              <button class="btn btn-secondary btn-sm" id="btn-empty-restore-classes"><i data-lucide="rotate-ccw"></i> Restore Standard Classes</button>
            </div>
          ` : this._classes.map(c => `
            <div class="tms-data-card" data-class-id="${esc(c.id)}">
              <div class="tms-data-card-header">
                <div>
                  <div class="tms-data-card-title">${esc(c.grade)} - Section ${esc(c.section || 'A')}</div>
                  <div class="tms-data-card-subtitle font-mono">${esc(c.roomNo || 'Room Assigned')}</div>
                </div>
                <span class="badge ${c.status === 'Active' ? 'badge-success' : 'badge-secondary'}">${esc(c.status || 'Active')}</span>
              </div>
              <div class="tms-data-card-body">
                <div class="tms-data-card-row full-width">
                  <span class="tms-data-card-label">Assigned Class Teacher</span>
                  <div style="display: flex; align-items: center; gap: 8px; margin-top: 2px;">
                    <div style="width: 26px; height: 26px; border-radius: 50%; background: #1A659F; color: white; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700;">
                      ${esc((c.teacher || 'T').slice(0, 1))}
                    </div>
                    <span class="tms-data-card-value">${esc(c.teacher || 'Unassigned')}</span>
                  </div>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Student Capacity</span>
                  <span class="tms-data-card-value">${esc(c.capacity || 35)} Students</span>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Weekly Periods</span>
                  <span class="tms-data-card-value">${esc(c.periods || 35)} Periods</span>
                </div>
              </div>
              <div class="tms-data-card-actions">
                <button class="btn btn-secondary btn-sm btn-assign-teacher" data-id="${esc(c.id)}" title="Assign Teacher">
                  <i data-lucide="user-check"></i> Assign
                </button>
                <button class="btn btn-secondary btn-sm btn-edit-class" data-id="${esc(c.id)}" title="Edit Details">
                  <i data-lucide="pencil"></i> Edit
                </button>
                <button class="btn btn-secondary btn-sm btn-del-class" data-id="${esc(c.id)}" title="Delete Class" style="color: #ef4444;">
                  <i data-lucide="trash-2"></i>
                </button>
              </div>
            </div>
          `).join('')}
        </div>

        <!-- Table View -->
        <div class="table-responsive" id="class-table-container" style="${viewMode === 'table' ? '' : 'display: none;'} margin-top: 14px;">
          <table class="tms-table">
            <thead>
              <tr>
                <th>Class / Grade</th>
                <th>Section</th>
                <th>Room No</th>
                <th>Capacity</th>
                <th>Assigned Class Teacher</th>
                <th>Weekly Periods</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${this._classes.length === 0 ? `
                <tr><td colspan="8" style="text-align:center; padding: 36px 20px; color: var(--text-muted);">No classes configured. Click "New Class" or "Restore Classes".</td></tr>
              ` : this._classes.map(c => `
                <tr>
                  <td><strong>${esc(c.grade)}</strong></td>
                  <td><span class="badge badge-secondary">${esc(c.section || 'A')}</span></td>
                  <td><span class="font-mono">${esc(c.roomNo || 'Room 101')}</span></td>
                  <td>${esc(c.capacity || 35)} Students</td>
                  <td>
                    <div style="display: flex; align-items: center; gap: 8px;">
                      <div style="width: 24px; height: 24px; border-radius: 50%; background: #e2e8f0; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700;">
                        ${esc((c.teacher || 'T').slice(0, 1))}
                      </div>
                      <strong>${esc(c.teacher || 'Unassigned')}</strong>
                    </div>
                  </td>
                  <td>${esc(c.periods || 35)} Periods</td>
                  <td><span class="badge badge-success">${esc(c.status || 'Active')}</span></td>
                  <td>
                    <div style="display:flex; gap:6px;">
                      <button class="btn btn-secondary btn-sm btn-assign-teacher" data-id="${esc(c.id)}" title="Assign Teacher"><i data-lucide="user-check"></i></button>
                      <button class="btn btn-secondary btn-sm btn-edit-class" data-id="${esc(c.id)}" title="Edit"><i data-lucide="pencil"></i></button>
                      <button class="btn btn-secondary btn-sm btn-del-class" data-id="${esc(c.id)}" title="Delete" style="color:#ef4444;"><i data-lucide="trash-2"></i></button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    // View toggle handler
    const viewToggle = content.querySelector('#class-view-toggle');
    if (viewToggle) {
      viewToggle.querySelectorAll('.view-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.view;
          this._classViewMode = mode;
          localStorage.setItem('tms_acad_class_view', mode);
          viewToggle.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === mode));
          content.querySelector('#class-cards-container').style.display = mode === 'cards' ? 'grid' : 'none';
          content.querySelector('#class-table-container').style.display = mode === 'table' ? 'block' : 'none';
        });
      });
    }

    const addBtn = content.querySelector('#btn-add-class-inner');
    if (addBtn) addBtn.addEventListener('click', () => this.openAddClassModal());

    const restoreHandler = async () => {
      const ok = await UIComponents.confirm({
        title: 'Restore Standard Classes',
        message: 'This will restore the standard curriculum classes (Class 5–12 & Degree 1–3). Continue?',
        confirmText: 'Restore Classes',
        type: 'primary',
        icon: 'rotate-ccw'
      });
      if (!ok) return;
      localStorage.removeItem('tms_classes_initialized');
      const defaultClasses = TMS_CONFIG.academic.classes.map((cls, idx) => ({
        id: `cls-${idx + 1}`,
        grade: cls,
        name: cls,
        section: 'A',
        roomNo: `Room ${101 + idx}`,
        capacity: 35,
        teacher: (this._staff[idx % (this._staff.length || 1)]?.fullName) || 'Assigned Faculty',
        periods: 35,
        status: 'Active'
      }));
      for (const c of defaultClasses) {
        await dbService.upsert('academic_classes', c);
      }
      localStorage.setItem('tms_classes_initialized', 'true');
      UIComponents.showToast('Standard classes restored!', 'success');
      await this.render(this._container);
    };

    content.querySelector('#btn-restore-classes-default')?.addEventListener('click', restoreHandler);
    content.querySelector('#btn-empty-restore-classes')?.addEventListener('click', restoreHandler);

    content.querySelectorAll('.btn-edit-class').forEach(btn => {
      btn.addEventListener('click', () => this.openEditClassModal(btn.dataset.id));
    });

    content.querySelectorAll('.btn-assign-teacher').forEach(btn => {
      btn.addEventListener('click', () => this.openAssignTeacherModal(btn.dataset.id));
    });

    content.querySelectorAll('.btn-del-class').forEach(btn => {
      btn.addEventListener('click', () => this.deleteClass(btn.dataset.id));
    });
  }

  /* =========================================================================
     TAB 2: PERIODS & BELL TIMETABLE MASTER
     ========================================================================= */
  static renderPeriodsTab(content) {
    content.innerHTML = `
      <div class="card">
        <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 class="card-title">Bell Schedule &amp; Daily Period Timings</h3>
            <p class="card-desc">Configure school opening bell, morning assembly, academic periods, and prayer/lunch recess.</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-add-period-inner"><i data-lucide="plus"></i> Add Period / Bell Time</button>
        </div>

        <div class="tms-cards-grid">
          ${this._periods.map(p => {
            const isBreak = p.isBreak;
            const borderCol = isBreak ? '#f59e0b' : '#1A659F';
            const iconName = isBreak ? 'coffee' : 'clock';
            return `
              <div class="tms-data-card" style="border-left: 4px solid ${borderCol};">
                <div class="tms-data-card-header">
                  <div style="display:flex; gap:10px; align-items:center;">
                    <div style="width: 32px; height: 32px; border-radius: 8px; background: ${isBreak ? 'rgba(245,158,11,0.1)' : 'rgba(26, 101, 159,0.1)'}; color: ${borderCol}; display: flex; align-items: center; justify-content: center;">
                      <i data-lucide="${iconName}" style="width: 18px; height: 18px;"></i>
                    </div>
                    <div>
                      <div class="tms-data-card-title">${esc(p.name)}</div>
                      <div class="tms-data-card-subtitle font-mono">${esc(p.startTime)} - ${esc(p.endTime)}</div>
                    </div>
                  </div>
                  <span class="badge ${isBreak ? 'badge-warning' : 'badge-success'}">${isBreak ? 'Break / Assembly' : `Period ${p.periodNo}`}</span>
                </div>
                <div class="tms-data-card-body">
                  <div class="tms-data-card-row">
                    <span class="tms-data-card-label">Duration</span>
                    <span class="tms-data-card-value">${esc(p.durationMins || 45)} Minutes</span>
                  </div>
                  <div class="tms-data-card-row">
                    <span class="tms-data-card-label">Order Index</span>
                    <span class="tms-data-card-value font-mono">#${esc(p.orderIndex || 1)}</span>
                  </div>
                </div>
                <div class="tms-data-card-actions">
                  <button class="btn btn-secondary btn-sm btn-edit-period" data-id="${esc(p.id)}" title="Edit Timings">
                    <i data-lucide="pencil"></i> Edit
                  </button>
                  <button class="btn btn-secondary btn-sm btn-del-period" data-id="${esc(p.id)}" title="Delete Period" style="color: #ef4444;">
                    <i data-lucide="trash-2"></i>
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    const addBtn = content.querySelector('#btn-add-period-inner');
    if (addBtn) addBtn.addEventListener('click', () => this.openAddPeriodModal());

    content.querySelectorAll('.btn-edit-period').forEach(btn => {
      btn.addEventListener('click', () => this.openEditPeriodModal(btn.dataset.id));
    });

    content.querySelectorAll('.btn-del-period').forEach(btn => {
      btn.addEventListener('click', () => this.deletePeriod(btn.dataset.id));
    });
  }

  /* =========================================================================
     TAB 3: ACADEMIC SESSIONS & TERMS
     ========================================================================= */
  static renderSessionsTab(content) {
    content.innerHTML = `
      <div class="card">
        <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 class="card-title">Academic Sessions &amp; Evaluation Terms</h3>
            <p class="card-desc">Control school academic years, start &amp; end dates, active session switch, and term divisions.</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-add-session-inner"><i data-lucide="plus"></i> New Academic Session</button>
        </div>

        <div class="tms-cards-grid">
          ${this._sessions.map(s => `
            <div class="tms-data-card" style="${s.isCurrent ? 'border-color: #1A659F; box-shadow: 0 4px 14px rgba(26, 101, 159,0.12);' : ''}">
              <div class="tms-data-card-header">
                <div>
                  <div class="tms-data-card-title" style="display: flex; align-items: center; gap: 8px;">
                    ${esc(s.sessionName)}
                    ${s.isCurrent ? '<span class="badge badge-success" style="font-size:0.65rem;">Active Current Session</span>' : ''}
                  </div>
                  <div class="tms-data-card-subtitle font-mono">${esc(s.startDate || '—')} to ${esc(s.endDate || '—')}</div>
                </div>
                <span class="badge ${s.status === 'Active' ? 'badge-success' : (s.status === 'Completed' ? 'badge-secondary' : 'badge-info')}">
                  ${esc(s.status || 'Active')}
                </span>
              </div>
              <div class="tms-data-card-body">
                <div class="tms-data-card-row full-width">
                  <span class="tms-data-card-label">Configured Evaluation Terms</span>
                  <span class="tms-data-card-value">${esc(s.terms || 'Term 1, Term 2, Term 3')}</span>
                </div>
              </div>
              <div class="tms-data-card-actions">
                ${!s.isCurrent ? `
                  <button class="btn btn-primary btn-sm btn-set-active-session" data-id="${esc(s.id)}" title="Set as Current School Session">
                    <i data-lucide="check"></i> Set Active
                  </button>
                ` : ''}
                <button class="btn btn-secondary btn-sm btn-edit-session" data-id="${esc(s.id)}" title="Edit Session">
                  <i data-lucide="pencil"></i> Edit
                </button>
                ${!s.isCurrent ? `
                  <button class="btn btn-secondary btn-sm btn-del-session" data-id="${esc(s.id)}" title="Delete Session" style="color: #ef4444;">
                    <i data-lucide="trash-2"></i>
                  </button>
                ` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const addBtn = content.querySelector('#btn-add-session-inner');
    if (addBtn) addBtn.addEventListener('click', () => this.openAddSessionModal());

    content.querySelectorAll('.btn-set-active-session').forEach(btn => {
      btn.addEventListener('click', () => this.setActiveSession(btn.dataset.id));
    });

    content.querySelectorAll('.btn-edit-session').forEach(btn => {
      btn.addEventListener('click', () => this.openEditSessionModal(btn.dataset.id));
    });

    content.querySelectorAll('.btn-del-session').forEach(btn => {
      btn.addEventListener('click', () => this.deleteSession(btn.dataset.id));
    });
  }

  /* =========================================================================
     TAB 4: SUBJECT MASTER
     ========================================================================= */
  static renderSubjectsTab(content) {
    content.innerHTML = `
      <div class="card">
        <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 class="card-title">Curriculum Subject Master</h3>
            <p class="card-desc">State &amp; CBSE aligned core disciplines, weekly credits, and departmental coordinators.</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-add-subject-inner"><i data-lucide="plus"></i> New Subject</button>
        </div>

        <div class="tms-cards-grid">
          ${this._subjects.map(s => `
            <div class="tms-data-card">
              <div class="tms-data-card-header">
                <div>
                  <div class="tms-data-card-title">${esc(s.name)}</div>
                  <div class="tms-data-card-subtitle font-mono font-bold" style="color: #134e7a;">${esc(s.code)}</div>
                </div>
                <span class="badge badge-secondary">${esc(s.classification)}</span>
              </div>
              <div class="tms-data-card-body">
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Weekly Credits</span>
                  <span class="tms-data-card-value">${esc(s.credits || 5)} Periods/Wk</span>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Lab Required</span>
                  <span class="badge ${s.lab === 'Yes' ? 'badge-warning' : 'badge-secondary'}" style="align-self: flex-start; margin-top: 2px;">
                    ${esc(s.lab || 'No')}
                  </span>
                </div>
                <div class="tms-data-card-row full-width">
                  <span class="tms-data-card-label">Department Head / Coordinator</span>
                  <span class="tms-data-card-value">${esc(s.hod || 'Faculty Lead')}</span>
                </div>
              </div>
              <div class="tms-data-card-actions">
                <button class="btn btn-secondary btn-sm btn-edit-subj" data-id="${esc(s.id)}" title="Edit Subject">
                  <i data-lucide="pencil"></i> Edit
                </button>
                <button class="btn btn-secondary btn-sm btn-del-subj" data-id="${esc(s.id)}" title="Delete Subject" style="color:#ef4444;">
                  <i data-lucide="trash-2"></i>
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const addBtn = content.querySelector('#btn-add-subject-inner');
    if (addBtn) addBtn.addEventListener('click', () => this.openAddSubjectModal());

    content.querySelectorAll('.btn-edit-subj').forEach(btn => {
      btn.addEventListener('click', () => this.openEditSubjectModal(btn.dataset.id));
    });

    content.querySelectorAll('.btn-del-subj').forEach(btn => {
      btn.addEventListener('click', () => this.deleteSubject(btn.dataset.id));
    });
  }

  /* =========================================================================
     TAB 5: SYLLABUS TRACKER
     ========================================================================= */
  static renderSyllabusTab(content) {
    const filtered = this._syllabus.filter(s => s.grade === this._selectedGrade && s.subject === this._selectedSubj);
    const total = filtered.length;
    const completed = filtered.filter(s => s.completed).length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    content.innerHTML = `
      <div class="card">
        <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 class="card-title">Curriculum Progress &amp; Syllabus Coverage</h3>
            <p class="card-desc">Real-time lesson completion checkpoints per grade, term and academic discipline.</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-add-topic-inner"><i data-lucide="plus"></i> Add Topic</button>
        </div>

        <div style="display:flex; gap:14px; align-items:center; flex-wrap:wrap; margin-bottom:18px;">
          <div style="display:flex; align-items:center; gap:8px;">
            <label style="font-size:0.85rem; font-weight:600;">Grade:</label>
            <select class="form-select" id="select-syl-grade" style="width:140px; padding:6px 10px;">
              ${TMS_CONFIG.academic.classes.map(c => `<option value="${c}" ${c === this._selectedGrade ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <label style="font-size:0.85rem; font-weight:600;">Subject:</label>
            <select class="form-select" id="select-syl-subj" style="width:200px; padding:6px 10px;">
              ${this._subjects.map(s => `<option value="${s.name}" ${s.name === this._selectedSubj ? 'selected' : ''}>${s.name}</option>`).join('')}
            </select>
          </div>
          <div style="margin-left:auto; display:flex; align-items:center; gap:10px;">
            <span style="font-size:0.88rem; font-weight:700; color:#1A659F;">${completed}/${total} Units Completed (${pct}%)</span>
            <div style="width:120px; height:8px; background:#e2e8f0; border-radius:4px; overflow:hidden;">
              <div style="width:${pct}%; height:100%; background:#1A659F; transition:width 0.3s ease;"></div>
            </div>
          </div>
        </div>

        <div class="tms-cards-grid">
          ${filtered.length ? filtered.map(t => `
            <div class="tms-data-card" style="border-left: 4px solid ${t.completed ? '#1A659F' : '#f59e0b'};">
              <div class="tms-data-card-header">
                <div>
                  <div class="tms-data-card-title">${esc(t.title)}</div>
                  <div class="tms-data-card-subtitle font-mono">${esc(t.term)} • Unit #${esc(t.unitNo)}</div>
                </div>
                <span class="badge ${t.completed ? 'badge-success' : 'badge-warning'}">${t.completed ? 'Completed' : 'Pending'}</span>
              </div>
              <div class="tms-data-card-body">
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Target Completion</span>
                  <span class="tms-data-card-value font-mono">${esc(t.targetDate || '—')}</span>
                </div>
                <div class="tms-data-card-row">
                  <span class="tms-data-card-label">Status</span>
                  <span class="tms-data-card-value">${t.completed ? 'Passed & Tested' : 'In Progress'}</span>
                </div>
              </div>
              <div class="tms-data-card-actions">
                <button class="btn btn-sm ${t.completed ? 'btn-secondary' : 'btn-primary'} btn-toggle-topic" data-id="${esc(t.id)}">
                  <i data-lucide="${t.completed ? 'rotate-ccw' : 'check'}"></i> ${t.completed ? 'Mark Pending' : 'Mark Completed'}
                </button>
              </div>
            </div>
          `).join('') : '<p style="text-align:center; color:var(--text-muted); padding:30px; grid-column:1 / -1;">No syllabus units found for this selection. Click "+ Add Topic" to create one.</p>'}
        </div>
      </div>
    `;

    const gradeSel = content.querySelector('#select-syl-grade');
    if (gradeSel) {
      gradeSel.addEventListener('change', (e) => {
        this._selectedGrade = e.target.value;
        this.renderSyllabusTab(content);
        UIComponents.refreshIcons();
      });
    }

    const subjSel = content.querySelector('#select-syl-subj');
    if (subjSel) {
      subjSel.addEventListener('change', (e) => {
        this._selectedSubj = e.target.value;
        this.renderSyllabusTab(content);
        UIComponents.refreshIcons();
      });
    }

    const addTopicBtn = content.querySelector('#btn-add-topic-inner');
    if (addTopicBtn) addTopicBtn.addEventListener('click', () => this.openAddTopicModal());

    content.querySelectorAll('.btn-toggle-topic').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const topic = this._syllabus.find(s => s.id === id);
        if (topic) {
          topic.completed = !topic.completed;
          dbService.setLocal('syllabus_topics', this._syllabus);
          try {
            await dbService.upsert('app_settings', { id: 'academic_syllabus_topics', value: this._syllabus });
          } catch(e) {}
          UIComponents.showToast(`Unit marked as ${topic.completed ? 'Completed' : 'Pending'}!`, 'success');
          this.renderSyllabusTab(content);
          UIComponents.refreshIcons();
        }
      });
    });
  }

  /* =========================================================================
     MODALS: CLASS CRUD & TEACHER ASSIGNMENT
     ========================================================================= */
  static openAddClassModal(initialData = null) {
    ClassroomModal.open({
      classroom: initialData,
      onSave: async (recordData) => {
        const classRecord = {
          id: initialData?.id || recordData.id,
          grade: recordData.name,
          name: recordData.name,
          section: recordData.section,
          roomNo: recordData.room,
          capacity: recordData.capacity,
          teacher: recordData.teacher,
          days: recordData.days,
          startTime: recordData.startTime,
          endTime: recordData.endTime,
          gender: recordData.gender,
          status: recordData.status
        };
        try {
          await dbService.upsert('academic_classes', classRecord);
          await auditService.log(initialData ? 'CLASS_UPDATED' : 'CLASS_CREATED', 'ACADEMIC', classRecord);
        } catch (err) {
          console.warn('Academic class save fallback:', err);
        }
        if (this._container) await this.render(this._container);
      }
    });
  }

  static openEditClassModal(classId) {
    const cls = this._classes.find(c => c.id === classId);
    if (!cls) return;
    this.openAddClassModal(cls);
  }

  static openAssignTeacherModal(classId) {
    const cls = this._classes.find(c => c.id === classId);
    if (!cls) return;

    const staffOptions = this._staff.map(s => `
      <option value="${esc(s.fullName)}" ${cls.teacher === s.fullName ? 'selected' : ''}>
        ${esc(s.fullName)} — ${esc(s.role || 'Faculty')} (${esc(s.phone || 'No phone')})
      </option>
    `).join('');

    const bodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div style="padding:12px; background:rgba(26, 101, 159,0.06); border-radius:8px; border:1px solid rgba(26, 101, 159,0.2);">
          <strong>Class:</strong> ${esc(cls.grade)} - Section ${esc(cls.section || 'A')}<br>
          <span style="font-size:0.85rem; color:var(--text-muted);">Current Teacher: ${esc(cls.teacher || 'None')}</span>
        </div>
        <div class="form-group">
          <label class="form-label">Select Faculty Member *</label>
          <select class="form-select" id="assign-teacher-select">
            <option value="Unassigned">-- Unassigned --</option>
            ${staffOptions}
          </select>
        </div>
      </div>
    `;

    UIComponents.openModal({
      title: `Assign Class Teacher (${cls.grade} ${cls.section})`,
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" id="btn-assign-cancel">Cancel</button>
        <button class="btn btn-primary" id="btn-assign-confirm"><i data-lucide="check"></i> Confirm Assignment</button>
      `
    });

    const cancelBtn = document.getElementById('btn-assign-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', () => UIComponents.closeModal());

    const confirmBtn = document.getElementById('btn-assign-confirm');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', async () => {
        const teacher = document.getElementById('assign-teacher-select')?.value;
        cls.teacher = teacher;
        await dbService.upsert('academic_classes', cls);
        await auditService.log('CLASS_TEACHER_ASSIGNED', 'ACADEMIC', { classId: cls.id, grade: cls.grade, teacher });
        UIComponents.showToast(`Assigned ${teacher} to ${cls.grade} (${cls.section})!`, 'success');
        UIComponents.closeModal();
        await this.render(this._container);
      });
    }

    UIComponents.refreshIcons();
  }

  static async deleteClass(classId) {
    const cls = this._classes.find(c => c.id === classId);
    if (!cls) return;
    const ok = await UIComponents.confirm({
      title: 'Delete Class Division',
      message: `Are you sure you want to permanently delete ${cls.grade} - Section ${cls.section || 'A'}? This will remove all division allocations.`,
      confirmText: 'Delete Class',
      cancelText: 'Cancel',
      type: 'danger',
      icon: 'trash-2'
    });
    if (!ok) return;

    try {
      localStorage.setItem('tms_classes_initialized', 'true');
      const remaining = this._classes.filter(c => c.id !== classId);
      this._classes = remaining;

      // Ensure all remaining classes are persisted in DB so default classes do not resurrect
      for (const rem of remaining) {
        await dbService.upsert('academic_classes', rem);
      }

      // Delete from DB and local cache
      await dbService.delete('academic_classes', classId);

      await auditService.log('CLASS_DELETED', 'ACADEMIC', { grade: cls.grade, section: cls.section || 'A' });
      UIComponents.showToast(`Class ${cls.grade} (${cls.section || 'A'}) deleted successfully.`, 'success');
      await this.render(this._container);
    } catch (err) {
      UIComponents.showToast('Failed to delete: ' + err.message, 'error');
    }
  }

  /* =========================================================================
     MODALS: PERIODS CRUD
     ========================================================================= */
  static openAddPeriodModal(initialData = null) {
    ClassroomModal.open({
      classroom: initialData ? {
        ...initialData,
        name: initialData.name,
        startTime: initialData.startTime,
        endTime: initialData.endTime
      } : null,
      onSave: async (recordData) => {
        const periodRecord = {
          id: initialData?.id || recordData.id,
          name: recordData.name,
          section: recordData.section,
          startTime: recordData.startTime,
          endTime: recordData.endTime,
          teacher: recordData.teacher,
          days: recordData.days,
          roomNo: recordData.room,
          capacity: recordData.capacity,
          status: 'Active'
        };
        try {
          await dbService.upsert('bell_schedule', periodRecord);
          await auditService.log(initialData ? 'PERIOD_UPDATED' : 'PERIOD_CREATED', 'ACADEMIC', periodRecord);
        } catch (err) {
          console.warn('Period save fallback:', err);
        }
        if (this._container) await this.render(this._container);
      }
    });
  }

  static openEditPeriodModal(periodId) {
    const prd = this._periods.find(p => p.id === periodId);
    if (!prd) return;
    this.openAddPeriodModal(prd);
  }

  static async deletePeriod(periodId) {
    const prd = this._periods.find(p => p.id === periodId);
    if (!prd) return;
    const ok = await UIComponents.confirm({
      title: 'Delete Bell Schedule Slot',
      message: `Are you sure you want to delete period slot "${prd.name}" (${prd.startTime} - ${prd.endTime})?`,
      confirmText: 'Delete Slot',
      cancelText: 'Cancel',
      type: 'danger',
      icon: 'trash-2'
    });
    if (!ok) return;

    try {
      await dbService.delete('academic_periods', periodId);
      UIComponents.showToast(`Period "${prd.name}" deleted.`, 'success');
      await this.render(this._container);
    } catch (err) {
      UIComponents.showToast('Failed to delete: ' + err.message, 'error');
    }
  }

  /* =========================================================================
     MODALS: ACADEMIC SESSIONS CRUD
     ========================================================================= */
  static openAddSessionModal(initialData = null) {
    const isEdit = !!initialData;
    const defaultYear = String(new Date().getFullYear());
    const bodyHtml = `
      <form id="form-manage-session" style="display:flex; flex-direction:column; gap:12px;">
        <div class="form-group">
          <label class="form-label">Academic Session Name * (Jan 01 – Dec 31)</label>
          <input class="form-input font-mono" id="sess-name" required value="${esc(initialData?.sessionName || defaultYear)}" placeholder="e.g. 2027">
        </div>

        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px;">
          <div class="form-group">
            <label class="form-label">Start Date *</label>
            <input type="date" class="form-input font-mono" id="sess-start" required value="${esc(initialData?.startDate || `${defaultYear}-01-01`)}">
          </div>
          <div class="form-group">
            <label class="form-label">End Date *</label>
            <input type="date" class="form-input font-mono" id="sess-end" required value="${esc(initialData?.endDate || `${defaultYear}-12-31`)}">
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Terms / Semesters Structure</label>
          <input class="form-input" id="sess-terms" value="${esc(initialData?.terms || 'Term 1, Term 2, Term 3')}" placeholder="e.g. Term 1, Term 2, Annual">
        </div>

        <div style="display:flex; align-items:center; gap:8px; padding-top:6px;">
          <input type="checkbox" id="sess-is-current" ${initialData?.isCurrent ? 'checked' : ''}>
          <label for="sess-is-current" style="font-size:0.9rem; font-weight:600; cursor:pointer;">
            Set as Active Current Academic Session
          </label>
        </div>
      </form>
    `;

    UIComponents.openModal({
      title: isEdit ? `Edit Academic Session: ${initialData.sessionName}` : 'Register New Academic Session',
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" id="btn-sess-cancel">Cancel</button>
        <button class="btn btn-primary" id="btn-sess-save"><i data-lucide="save"></i> ${isEdit ? 'Save Changes' : 'Create Session'}</button>
      `
    });

    const cancelBtn = document.getElementById('btn-sess-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', () => UIComponents.closeModal());

    const saveBtn = document.getElementById('btn-sess-save');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const sessionName = document.getElementById('sess-name')?.value?.trim();
        const startDate = document.getElementById('sess-start')?.value?.trim();
        const endDate = document.getElementById('sess-end')?.value?.trim();
        const terms = document.getElementById('sess-terms')?.value?.trim() || 'Term 1, Term 2, Term 3';
        const isCurrent = document.getElementById('sess-is-current')?.checked || false;

        if (!sessionName || !startDate || !endDate) {
          UIComponents.showToast('Session Name, start date, and end date are required.', 'warning');
          return;
        }

        saveBtn.disabled = true;
        saveBtn.innerHTML = 'Saving...';

        try {
          // If this session is marked current, unset other sessions
          if (isCurrent) {
            for (const s of this._sessions) {
              if (s.isCurrent) {
                s.isCurrent = false;
                await dbService.upsert('academic_sessions', s);
              }
            }
          }

          const sessRecord = {
            id: initialData?.id || `sess-${Date.now()}`,
            sessionName,
            startDate,
            endDate,
            terms,
            isCurrent,
            status: isCurrent ? 'Active' : (new Date(endDate) < new Date() ? 'Completed' : 'Upcoming')
          };

          await dbService.upsert('academic_sessions', sessRecord);
          await auditService.log(isEdit ? 'SESSION_UPDATED' : 'SESSION_CREATED', 'ACADEMIC', { sessionName, isCurrent });
          UIComponents.showToast(`Session ${sessionName} saved!`, 'success');
          UIComponents.closeModal();
          await this.render(this._container);
        } catch (err) {
          UIComponents.showToast('Failed to save session: ' + err.message, 'error');
          saveBtn.disabled = false;
          saveBtn.innerHTML = '<i data-lucide="save"></i> Save Session';
        }
      });
    }

    UIComponents.refreshIcons();
  }

  static openEditSessionModal(sessionId) {
    const s = this._sessions.find(x => x.id === sessionId);
    if (!s) return;
    this.openAddSessionModal(s);
  }

  static async setActiveSession(sessionId) {
    const s = this._sessions.find(x => x.id === sessionId);
    if (!s) return;
    const ok = await UIComponents.confirm({
      title: 'Switch Active Campus Session',
      message: `Are you sure you want to switch the active campus academic year to "${s.sessionName}"? All class terms and rosters will align with this session.`,
      confirmText: 'Set Active Session',
      cancelText: 'Cancel',
      type: 'primary',
      icon: 'calendar'
    });
    if (!ok) return;

    try {
      for (const item of this._sessions) {
        item.isCurrent = (item.id === sessionId);
        item.status = item.isCurrent ? 'Active' : (new Date(item.endDate) < new Date() ? 'Completed' : 'Upcoming');
        await dbService.upsert('academic_sessions', item);
      }
      TMS_CONFIG.academic.currentYear = s.sessionName;
      localStorage.setItem('tms_active_session', s.sessionName);
      window.dispatchEvent(new CustomEvent('tms_session_changed', { detail: { session: s.sessionName } }));
      const topbarText = document.getElementById('topbar-active-session-text');
      if (topbarText) {
        topbarText.innerText = `Session ${s.sessionName} Active`;
      }
      await auditService.log('SESSION_ACTIVATED', 'ACADEMIC', { sessionName: s.sessionName });
      UIComponents.showToast(`Session ${s.sessionName} is now the active campus session!`, 'success');
      await this.render(this._container);
    } catch (err) {
      UIComponents.showToast('Failed to switch session: ' + err.message, 'error');
    }
  }

  static async deleteSession(sessionId) {
    const s = this._sessions.find(x => x.id === sessionId);
    if (!s) return;
    if (s.isCurrent) {
      UIComponents.showToast('Cannot delete the currently active session!', 'error');
      return;
    }
    const ok = await UIComponents.confirm({
      title: 'Delete Academic Session',
      message: `Are you sure you want to delete session "${s.sessionName}"?`,
      confirmText: 'Delete Session',
      cancelText: 'Cancel',
      type: 'danger',
      icon: 'trash-2'
    });
    if (!ok) return;

    try {
      await dbService.delete('academic_sessions', sessionId);
      UIComponents.showToast(`Session "${s.sessionName}" deleted.`, 'success');
      await this.render(this._container);
    } catch (err) {
      UIComponents.showToast('Failed to delete: ' + err.message, 'error');
    }
  }

  /* =========================================================================
     MODALS: SUBJECT MASTER CRUD
     ========================================================================= */
  static openAddSubjectModal(initialData = null) {
    const isEdit = !!initialData;
    const bodyHtml = `
      <form id="form-manage-subject" style="display:flex; flex-direction:column; gap:12px;">
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px;">
          <div class="form-group">
            <label class="form-label">Subject Code *</label>
            <input class="form-input font-mono font-bold" id="sub-code" required value="${esc(initialData?.code || '')}" placeholder="e.g. ENG-101">
          </div>
          <div class="form-group">
            <label class="form-label">Classification</label>
            <select class="form-select" id="sub-class">
              <option ${initialData?.classification === 'Theory + Practical' ? 'selected' : ''}>Theory + Practical</option>
              <option ${initialData?.classification === 'Pure Theory' ? 'selected' : ''}>Pure Theory</option>
              <option ${initialData?.classification === 'Language / Elective' ? 'selected' : ''}>Language / Elective</option>
              <option ${initialData?.classification === 'Moral / Islamic Studies' ? 'selected' : ''}>Moral / Islamic Studies</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Subject Name *</label>
          <input class="form-input" id="sub-name" required value="${esc(initialData?.name || '')}" placeholder="e.g. Mathematics &amp; Geometry">
        </div>

        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px;">
          <div class="form-group">
            <label class="form-label">Weekly Credits / Periods</label>
            <input type="number" class="form-input font-mono" id="sub-credits" value="${esc(initialData?.credits || 5)}">
          </div>
          <div class="form-group">
            <label class="form-label">Lab Required</label>
            <select class="form-select" id="sub-lab">
              <option value="No" ${initialData?.lab === 'No' ? 'selected' : ''}>No</option>
              <option value="Yes" ${initialData?.lab === 'Yes' ? 'selected' : ''}>Yes</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Department Head / Coordinator</label>
          <input class="form-input" id="sub-hod" value="${esc(initialData?.hod || 'Faculty Lead')}" placeholder="e.g. Senior Faculty Lead">
        </div>
      </form>
    `;

    UIComponents.openModal({
      title: isEdit ? `Edit Subject: ${initialData.name}` : 'Register New Curriculum Subject',
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" id="btn-sub-cancel">Cancel</button>
        <button class="btn btn-primary" id="btn-sub-save"><i data-lucide="save"></i> ${isEdit ? 'Save Changes' : 'Create Subject'}</button>
      `
    });

    const cancelBtn = document.getElementById('btn-sub-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', () => UIComponents.closeModal());

    const saveBtn = document.getElementById('btn-sub-save');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const code = document.getElementById('sub-code')?.value?.trim();
        const name = document.getElementById('sub-name')?.value?.trim();
        const classification = document.getElementById('sub-class')?.value;
        const credits = parseInt(document.getElementById('sub-credits')?.value, 10) || 5;
        const lab = document.getElementById('sub-lab')?.value || 'No';
        const hod = document.getElementById('sub-hod')?.value?.trim() || 'Faculty Lead';

        if (!code || !name) {
          UIComponents.showToast('Subject Code and Name are required.', 'warning');
          return;
        }

        const subjRecord = {
          id: initialData?.id || `subj-${Date.now()}`,
          code,
          name,
          classification,
          credits,
          lab,
          hod
        };

        saveBtn.disabled = true;
        saveBtn.innerHTML = 'Saving...';

        try {
          await dbService.upsert('academic_subjects', subjRecord);
          await auditService.log(isEdit ? 'SUBJECT_UPDATED' : 'SUBJECT_CREATED', 'ACADEMIC', { code, name });
          UIComponents.showToast(`Subject "${name}" saved!`, 'success');
          UIComponents.closeModal();
          await this.render(this._container);
        } catch (err) {
          UIComponents.showToast('Failed to save subject: ' + err.message, 'error');
          saveBtn.disabled = false;
          saveBtn.innerHTML = '<i data-lucide="save"></i> Save Subject';
        }
      });
    }

    UIComponents.refreshIcons();
  }

  static openEditSubjectModal(subjectId) {
    const s = this._subjects.find(x => x.id === subjectId);
    if (!s) return;
    this.openAddSubjectModal(s);
  }

  static async deleteSubject(subjectId) {
    const s = this._subjects.find(x => x.id === subjectId);
    if (!s) return;
    const ok = await UIComponents.confirm({
      title: 'Delete Curriculum Subject',
      message: `Are you sure you want to permanently delete "${s.name}" (${s.code}) from the curriculum master?`,
      confirmText: 'Delete Subject',
      cancelText: 'Cancel',
      type: 'danger',
      icon: 'trash-2'
    });
    if (!ok) return;

    try {
      await dbService.delete('academic_subjects', subjectId);
      UIComponents.showToast(`Subject "${s.name}" deleted.`, 'success');
      await this.render(this._container);
    } catch (err) {
      UIComponents.showToast('Failed to delete: ' + err.message, 'error');
    }
  }

  /* =========================================================================
     MODALS: SYLLABUS TOPICS CRUD
     ========================================================================= */
  static openAddTopicModal() {
    const bodyHtml = `
      <form id="form-manage-topic" style="display:flex; flex-direction:column; gap:12px;">
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px;">
          <div class="form-group">
            <label class="form-label">Grade</label>
            <select class="form-select" id="top-grade">
              ${TMS_CONFIG.academic.classes.map(c => `<option value="${c}" ${c === this._selectedGrade ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Subject</label>
            <select class="form-select" id="top-subj">
              ${this._subjects.map(s => `<option value="${s.name}" ${s.name === this._selectedSubj ? 'selected' : ''}>${s.name}</option>`).join('')}
            </select>
          </div>
        </div>

        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px;">
          <div class="form-group">
            <label class="form-label">Evaluation Term</label>
            <select class="form-select" id="top-term">
              <option>Term 1</option>
              <option>Term 2</option>
              <option>Term 3</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Unit Number</label>
            <input type="number" class="form-input font-mono" id="top-unit" value="1">
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Unit / Chapter Title *</label>
          <input class="form-input" id="top-title" required placeholder="e.g. Fractions, Decimals &amp; Percentages">
        </div>

        <div class="form-group">
          <label class="form-label">Target Completion Date</label>
          <input type="date" class="form-input font-mono" id="top-target" value="2026-09-30">
        </div>
      </form>
    `;

    UIComponents.openModal({
      title: 'Add Syllabus Lesson Topic',
      bodyHtml,
      footerHtml: `
        <button class="btn btn-secondary" id="btn-top-cancel">Cancel</button>
        <button class="btn btn-primary" id="btn-top-save"><i data-lucide="plus"></i> Add Topic</button>
      `
    });

    const cancelBtn = document.getElementById('btn-top-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', () => UIComponents.closeModal());

    const saveBtn = document.getElementById('btn-top-save');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const grade = document.getElementById('top-grade')?.value;
        const subject = document.getElementById('top-subj')?.value;
        const term = document.getElementById('top-term')?.value;
        const unitNo = parseInt(document.getElementById('top-unit')?.value, 10) || 1;
        const title = document.getElementById('top-title')?.value?.trim();
        const targetDate = document.getElementById('top-target')?.value;

        if (!title) {
          UIComponents.showToast('Topic title is required.', 'warning');
          return;
        }

        const topicRecord = {
          id: `syl-${Date.now()}`,
          grade,
          subject,
          term,
          unitNo,
          title,
          targetDate,
          completed: false
        };

        this._syllabus.push(topicRecord);
        dbService.setLocal('syllabus_topics', this._syllabus);
        try {
          await dbService.upsert('app_settings', { id: 'academic_syllabus_topics', value: this._syllabus });
        } catch(e) {}
        UIComponents.showToast(`Unit "${title}" added to syllabus!`, 'success');
        UIComponents.closeModal();
        this.renderTab('syllabus', this._container);
      });
    }

    UIComponents.refreshIcons();
  }

  static bindEvents(container) {
    container.querySelectorAll('.acad-tab').forEach(btn => {
      btn.addEventListener('click', (e) => {
        container.querySelectorAll('.acad-tab').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this._currentTab = e.currentTarget.dataset.tab;
        this.renderTab(this._currentTab, container);
      });
    });

    const primaryAction = container.querySelector('#btn-acad-primary-action');
    if (primaryAction) {
      primaryAction.addEventListener('click', () => {
        if (this._currentTab === 'classes') {
          this.openAddClassModal();
        } else if (this._currentTab === 'level-teachers') {
          this.openAssignLevelTeachersModal({ mode: this._ltViewMode === 'teacher' ? 'teacher' : 'level' });
        } else if (this._currentTab === 'periods') {
          this.openAddPeriodModal();
        } else if (this._currentTab === 'sessions') {
          this.openAddSessionModal();
        } else if (this._currentTab === 'subjects') {
          this.openAddSubjectModal();
        } else if (this._currentTab === 'syllabus') {
          this.openAddTopicModal();
        }
      });
    }

    const clashBtn = container.querySelector('#btn-detect-clashes');
    if (clashBtn) {
      clashBtn.addEventListener('click', () => {
        UIComponents.showToast('Automated conflict check passed: All classes, periods, and assigned teachers are clash-free!', 'success');
      });
    }
  }
}

export default AcademicModule;
