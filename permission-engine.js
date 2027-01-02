/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Role-Based Access Control (RBAC) & Permission Engine
 *
 * Authorisation derives EXCLUSIVELY from the server-verified profile
 * (role + scope) held by authService. No email or client value can elevate
 * privileges here.
 */

import { TMS_CONFIG } from './config.js';
import { authService } from './auth-service.js';
import { WindowPermissionsService } from './window-permissions.js';

export const CAPABILITIES = {
  // Administration
  MANAGE_SETTINGS: 'manage_settings',
  VIEW_AUDIT_LOGS: 'view_audit_logs',
  MANAGE_USERS: 'manage_users',

  // Admissions
  MANAGE_ADMISSIONS: 'manage_admissions',

  // Facilities
  MANAGE_FACILITIES: 'manage_facilities',

  // Academics
  MANAGE_ACADEMICS: 'manage_academics',
  VIEW_TIMETABLE: 'view_timetable',

  // Attendance
  MARK_CLASS_ATTENDANCE: 'mark_class_attendance',
  PUNCH_STAFF_ATTENDANCE: 'punch_staff_attendance',
  VIEW_ATTENDANCE: 'view_attendance',

  // Students
  MANAGE_STUDENTS: 'manage_students',
  VIEW_STUDENTS: 'view_students',

  // Staff & HR
  MANAGE_STAFF: 'manage_staff',
  VIEW_STAFF: 'view_staff',
  MANAGE_PAYROLL: 'manage_payroll',

  // Exams
  MANAGE_EXAMS: 'manage_exams',
  ENTER_MARKS: 'enter_marks',
  VIEW_RESULTS: 'view_results',

  // Finance
  MANAGE_FINANCE: 'manage_finance',
  COLLECT_FEES: 'collect_fees',
  VIEW_INVOICES: 'view_invoices',

  // Operations & Library
  MANAGE_OPERATIONS: 'manage_operations',
  CIRCULATE_BOOKS: 'circulate_books',

  // Communication
  PUBLISH_NOTICES: 'publish_notices',
  VIEW_NOTICES: 'view_notices',

  // Reports
  VIEW_REPORTS: 'view_reports',

  // Central Management & Group of Schools
  MANAGE_GROUP_INSTITUTIONS: 'manage_group_institutions',
  SWITCH_SCHOOL_CONTEXT: 'switch_school_context',
  CENTRAL_MANAGEMENT_CONSOLE: 'central_management_console',

  // Super Admin Exclusive Privileges
  SUPER_ADMIN_CONSOLE: 'super_admin_console',
  VIEW_DEVELOPER_OPTIONS: 'view_developer_options',
  DIAGNOSE_AND_FIX_ERRORS: 'diagnose_and_fix_errors',
  VIEW_USER_SESSIONS: 'view_user_sessions',
  DATABASE_EXPLORER: 'database_explorer',
  MANAGE_SUPER_ADMIN: 'manage_super_admin'
};

export const SUPER_ADMIN_ONLY_CAPABILITIES = [
  CAPABILITIES.MANAGE_GROUP_INSTITUTIONS,
  CAPABILITIES.SWITCH_SCHOOL_CONTEXT,
  CAPABILITIES.CENTRAL_MANAGEMENT_CONSOLE,
  CAPABILITIES.SUPER_ADMIN_CONSOLE,
  CAPABILITIES.VIEW_DEVELOPER_OPTIONS,
  CAPABILITIES.DIAGNOSE_AND_FIX_ERRORS,
  CAPABILITIES.VIEW_USER_SESSIONS,
  CAPABILITIES.DATABASE_EXPLORER,
  CAPABILITIES.MANAGE_SUPER_ADMIN
];

const ROLE_CAPABILITY_MATRIX = {
  [TMS_CONFIG.roles.SUPER_ADMIN]: Object.values(CAPABILITIES),
  [TMS_CONFIG.roles.CENTRAL_ADMIN || 'central_admin']: Object.values(CAPABILITIES),

  [TMS_CONFIG.roles.ADMIN]: Object.values(CAPABILITIES).filter(c => !SUPER_ADMIN_ONLY_CAPABILITIES.includes(c)),

  [TMS_CONFIG.roles.PRINCIPAL]: [
    CAPABILITIES.VIEW_AUDIT_LOGS,
    CAPABILITIES.MANAGE_FACILITIES,
    CAPABILITIES.MANAGE_ACADEMICS,
    CAPABILITIES.VIEW_TIMETABLE,
    CAPABILITIES.MARK_CLASS_ATTENDANCE,
    CAPABILITIES.PUNCH_STAFF_ATTENDANCE,
    CAPABILITIES.VIEW_ATTENDANCE,
    CAPABILITIES.MANAGE_STUDENTS,
    CAPABILITIES.VIEW_STUDENTS,
    CAPABILITIES.MANAGE_STAFF,
    CAPABILITIES.VIEW_STAFF,
    CAPABILITIES.MANAGE_EXAMS,
    CAPABILITIES.ENTER_MARKS,
    CAPABILITIES.VIEW_RESULTS,
    CAPABILITIES.VIEW_INVOICES,
    CAPABILITIES.MANAGE_OPERATIONS,
    CAPABILITIES.CIRCULATE_BOOKS,
    CAPABILITIES.PUBLISH_NOTICES,
    CAPABILITIES.VIEW_NOTICES,
    CAPABILITIES.VIEW_REPORTS
  ],

  [TMS_CONFIG.roles.COORDINATOR]: [
    CAPABILITIES.MANAGE_ACADEMICS,
    CAPABILITIES.VIEW_TIMETABLE,
    CAPABILITIES.MARK_CLASS_ATTENDANCE,
    CAPABILITIES.VIEW_ATTENDANCE,
    CAPABILITIES.VIEW_STUDENTS,
    CAPABILITIES.MANAGE_EXAMS,
    CAPABILITIES.ENTER_MARKS,
    CAPABILITIES.VIEW_RESULTS,
    CAPABILITIES.PUBLISH_NOTICES,
    CAPABILITIES.VIEW_NOTICES,
    CAPABILITIES.VIEW_REPORTS
  ],

  [TMS_CONFIG.roles.TEACHER]: [
    CAPABILITIES.VIEW_TIMETABLE,
    CAPABILITIES.MARK_CLASS_ATTENDANCE,
    CAPABILITIES.PUNCH_STAFF_ATTENDANCE,
    CAPABILITIES.VIEW_ATTENDANCE,
    CAPABILITIES.VIEW_STUDENTS,
    CAPABILITIES.ENTER_MARKS,
    CAPABILITIES.VIEW_RESULTS,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.FINANCE]: [
    CAPABILITIES.VIEW_STUDENTS,
    CAPABILITIES.MANAGE_FINANCE,
    CAPABILITIES.COLLECT_FEES,
    CAPABILITIES.VIEW_INVOICES,
    CAPABILITIES.VIEW_REPORTS,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.ACCOUNTANT]: [
    CAPABILITIES.VIEW_STUDENTS,
    CAPABILITIES.MANAGE_FINANCE,
    CAPABILITIES.COLLECT_FEES,
    CAPABILITIES.VIEW_INVOICES,
    CAPABILITIES.VIEW_REPORTS,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.HR]: [
    CAPABILITIES.MANAGE_STAFF,
    CAPABILITIES.VIEW_STAFF,
    CAPABILITIES.MANAGE_PAYROLL,
    CAPABILITIES.VIEW_ATTENDANCE,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.LIBRARIAN]: [
    CAPABILITIES.MANAGE_OPERATIONS,
    CAPABILITIES.CIRCULATE_BOOKS,
    CAPABILITIES.VIEW_STUDENTS,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.OPERATIONS]: [
    CAPABILITIES.MANAGE_OPERATIONS,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.OFFICE_BOY]: [
    CAPABILITIES.MANAGE_ADMISSIONS,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.STUDENT]: [
    CAPABILITIES.VIEW_TIMETABLE,
    CAPABILITIES.VIEW_ATTENDANCE,
    CAPABILITIES.VIEW_RESULTS,
    CAPABILITIES.VIEW_INVOICES,
    CAPABILITIES.VIEW_NOTICES
  ],

  [TMS_CONFIG.roles.PARENT]: [
    CAPABILITIES.VIEW_TIMETABLE,
    CAPABILITIES.VIEW_ATTENDANCE,
    CAPABILITIES.VIEW_RESULTS,
    CAPABILITIES.VIEW_INVOICES,
    CAPABILITIES.VIEW_NOTICES
  ]
};

// Highest privilege level recognised by the engine.
const PRIVILEGED_MODULE_ROLES = [
  TMS_CONFIG.roles.ADMIN,
  TMS_CONFIG.roles.PRINCIPAL
];

export class PermissionEngine {
  static _user() {
    return authService.getCurrentUser();
  }

  static _isSuperAdmin(user) {
    return !!user && user.isSuperAdmin === true;
  }

  static isSuperAdmin() {
    return this._isSuperAdmin(this._user());
  }

  static can(capability) {
    const user = this._user();
    if (!user || !user.role) return false;

    // Super Admin exclusive capabilities: strictly Super Admin only
    if (SUPER_ADMIN_ONLY_CAPABILITIES.includes(capability)) {
      return this._isSuperAdmin(user);
    }

    if (this._isSuperAdmin(user)) {
      return true;
    }

    if (user.role === TMS_CONFIG.roles.ADMIN) {
      return true;
    }

    const allowed = ROLE_CAPABILITY_MATRIX[user.role] || [];
    return allowed.includes(capability);
  }

  static getScope() {
    const user = this._user();
    if (this._isSuperAdmin(user)) {
      return TMS_CONFIG.scopes.SCHOOL_WIDE;
    }
    return user?.scope || TMS_CONFIG.scopes.OWN_RECORDS;
  }

  static isSchoolWide() {
    return this.getScope() === TMS_CONFIG.scopes.SCHOOL_WIDE;
  }

  // --- Window-Level Permissions (https://tpsh.vercel.app/#users) ---
  static getWindowPermission(windowKey) {
    const user = this._user();
    return WindowPermissionsService.getWindowPermission(user, windowKey);
  }

  static hasWindowAccess(windowKey) {
    const user = this._user();
    return WindowPermissionsService.hasWindowAccess(user, windowKey);
  }

  static isWindowViewOnly(windowKey) {
    const user = this._user();
    return WindowPermissionsService.isWindowViewOnly(user, windowKey);
  }

  static isWindowFull(windowKey) {
    const user = this._user();
    return WindowPermissionsService.isWindowFull(user, windowKey);
  }

  /**
   * True when the signed-in user is scoped strictly to Exam Fee Collection
   * (Finance / Accountant / exam_fees-only staff without full Exams or Admin access).
   * Automatically becomes false once Admin enables Exams, Timetable, or other modules.
   */
  static isExamFeeOnlyFinance(userOverride = null) {
    const user = userOverride || this._user();
    if (!user || !user.role) return false;
    if (this._isSuperAdmin(user)) return false;
    const role = String(user.role || '').toLowerCase();
    if (['super_admin', 'central_admin', 'admin', 'principal', 'coordinator', 'teacher', 'academic_director', 'deputy_director', 'chairman', 'md', 'dmd', 'student', 'parent'].includes(role)) {
      return false;
    }

    // Check explicit per-user overrides ONLY (never let stale localStorage role defaults break finance lockdown)
    const rawCustom = WindowPermissionsService.getEffectiveCustomPermissions(user);
    const hasCustomExam = rawCustom && (
      Array.isArray(rawCustom)
        ? rawCustom.includes('exams')
        : (rawCustom.exams === 'full' || rawCustom.exams === 'view')
    );
    if (hasCustomExam) return false;

    const customExamFeeOff = rawCustom && !Array.isArray(rawCustom) && rawCustom.exam_fees === 'off';
    if (['finance', 'accountant'].includes(role)) {
      return !customExamFeeOff;
    }

    const examsPerm = WindowPermissionsService.getWindowPermission(user, 'exams');
    if (examsPerm === 'full' || examsPerm === 'view') return false;
    const examFeePerm = WindowPermissionsService.getWindowPermission(user, 'exam_fees');
    return examFeePerm === 'full' || examFeePerm === 'view';
  }

  static canAccessModule(moduleId) {
    const user = this._user();
    if (!user || !user.role) return false;

    // Unknown / unassigned roles get nothing.
    if (user.role === 'pending') return false;

    if (this._isSuperAdmin(user) || user.role === TMS_CONFIG.roles.ADMIN) {
      return true;
    }

    // Strict Exam-Fee-Only Finance view: Dashboard + Exam Fee Collection + My Duties & Tasks (+ any explicitly granted module)
    if (this.isExamFeeOnlyFinance(user)) {
      if (moduleId === 'dashboard' || moduleId === 'examinations' || moduleId === 'duties') return true;
      const custom = WindowPermissionsService.getEffectiveCustomPermissions(user);
      if (custom) {
        if (Array.isArray(custom)) return custom.includes(moduleId);
        if (custom[moduleId] === 'full' || custom[moduleId] === 'view') return true;
      }
      return false;
    }

    // Check Window-Level Permission override if set
    const winPerm = WindowPermissionsService.getWindowPermission(user, moduleId);
    if (winPerm === 'full' || winPerm === 'view') {
      return true;
    }
    // Allow Examinations access when user has granular Exam Fee Collection permission (opens Exam Fees tab only)
    if (moduleId === 'examinations') {
      const examFeePerm = WindowPermissionsService.getWindowPermission(user, 'exam_fees');
      const roleLower = String(user.role || '').toLowerCase();
      if (examFeePerm === 'full' || examFeePerm === 'view' || ['finance', 'accountant'].includes(roleLower)) {
        return true;
      }
    }

    if (PRIVILEGED_MODULE_ROLES.includes(user.role)) {
      return true; // Principal
    }

    const role = user.role;

    switch (moduleId) {
      case 'dashboard':
        return user.role !== TMS_CONFIG.roles.OFFICE_BOY;
      case 'admissions-entry':
        return [TMS_CONFIG.roles.OFFICE_BOY, TMS_CONFIG.roles.COORDINATOR].includes(role);
      case 'my-work':
        return [TMS_CONFIG.roles.TEACHER, TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.HR, TMS_CONFIG.roles.FINANCE, TMS_CONFIG.roles.ACCOUNTANT, TMS_CONFIG.roles.LIBRARIAN].includes(role);
      case 'duties':
        return role !== TMS_CONFIG.roles.STUDENT && role !== TMS_CONFIG.roles.PARENT;
      case 'students':
        return [TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.TEACHER, TMS_CONFIG.roles.FINANCE, TMS_CONFIG.roles.ACCOUNTANT, TMS_CONFIG.roles.LIBRARIAN].includes(role);
      case 'dormitories':
        return [TMS_CONFIG.roles.ADMIN, TMS_CONFIG.roles.PRINCIPAL, TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.OPERATIONS, TMS_CONFIG.roles.TEACHER].includes(role);
      case 'sickbay':
        return [TMS_CONFIG.roles.ADMIN, TMS_CONFIG.roles.PRINCIPAL, TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.TEACHER, TMS_CONFIG.roles.OPERATIONS, TMS_CONFIG.roles.HR].includes(role);
      case 'staff':
        return [TMS_CONFIG.roles.HR].includes(role);
      case 'academics':
      case 'timetable':
      case 'homework':
        return [TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.TEACHER, TMS_CONFIG.roles.STUDENT, TMS_CONFIG.roles.PARENT].includes(role);
      case 'id-cards':
        return [TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.TEACHER, TMS_CONFIG.roles.HR, TMS_CONFIG.roles.FINANCE].includes(role);
      case 'calendar':
        return true;
      case 'attendance':
        return [TMS_CONFIG.roles.TEACHER, TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.STUDENT, TMS_CONFIG.roles.PARENT].includes(role);
      case 'examinations':
      case 'certificates':
        return [TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.TEACHER, TMS_CONFIG.roles.FINANCE, TMS_CONFIG.roles.ACCOUNTANT, TMS_CONFIG.roles.STUDENT, TMS_CONFIG.roles.PARENT].includes(role);
      case 'finance':
        return [TMS_CONFIG.roles.FINANCE, TMS_CONFIG.roles.ACCOUNTANT, TMS_CONFIG.roles.STUDENT, TMS_CONFIG.roles.PARENT].includes(role);
      case 'pocket-money':
        return [TMS_CONFIG.roles.ADMIN, TMS_CONFIG.roles.PRINCIPAL, TMS_CONFIG.roles.FINANCE, TMS_CONFIG.roles.ACCOUNTANT, TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.OPERATIONS, TMS_CONFIG.roles.HR].includes(role);
      case 'operations':
        return [TMS_CONFIG.roles.ADMIN, TMS_CONFIG.roles.PRINCIPAL, TMS_CONFIG.roles.OPERATIONS].includes(role);
      case 'communication':
        return true;
      case 'reports':
        return [TMS_CONFIG.roles.COORDINATOR, TMS_CONFIG.roles.FINANCE, TMS_CONFIG.roles.ACCOUNTANT].includes(role);
      case 'users':
      case 'administration':
      case 'institution':
        return [TMS_CONFIG.roles.ADMIN, TMS_CONFIG.roles.PRINCIPAL].includes(role);
      default:
        return false;
    }
  }

  /**
   * Returns `null` when the current user can view ALL levels (Admin, Principal, Founder, Accountant, etc.),
   * or an array of assigned level names (e.g. ['Level 1', 'Level 2']) when restricted by staff_level_assignments.
   * Returns `[]` if a non-privileged user has no level assignments yet.
   */
  static getUserAssignedLevels(levelAssignments = [], staffDir = []) {
    const user = this._user();
    if (!user) return [];
    const role = String(user.role || '').toLowerCase().trim();
    const unrestrictedRoles = [
      'super_admin', 'central_admin', 'admin', 'principal',
      'chairman', 'founder', 'md', 'dmd', 'academic_director',
      'deputy_director', 'coordinator', 'accountant', 'finance'
    ];
    if (this._isSuperAdmin(user) || unrestrictedRoles.includes(role)) {
      return null;
    }

    const uId = String(user.id || '').trim();
    const uEmail = String(user.email || '').toLowerCase().trim();
    const uName = String(user.name || '').toLowerCase().trim();

    const matchedStaffIds = new Set();
    if (uId) matchedStaffIds.add(uId);
    (staffDir || []).forEach((st) => {
      if (!st) return;
      const sEmail = String(st.email || '').toLowerCase().trim();
      const sName = String(st.name || '').toLowerCase().trim();
      if ((uEmail && sEmail && sEmail === uEmail) || (uName && sName && sName === uName)) {
        if (st.id) matchedStaffIds.add(String(st.id).trim());
      }
    });

    const assignedSet = new Set();
    (levelAssignments || []).forEach((a) => {
      if (!a || !a.level) return;
      const aStaffId = String(a.staffId || a.staff_id || '').trim();
      const aStaffName = String(a.staffName || a.staff_name || '').toLowerCase().trim();
      if ((aStaffId && matchedStaffIds.has(aStaffId)) || (uName && aStaffName && aStaffName === uName)) {
        assignedSet.add(String(a.level).trim());
      }
    });

    if (user.assignedLevel && /^level\s*\d/i.test(String(user.assignedLevel))) {
      assignedSet.add(String(user.assignedLevel).trim());
    }
    if (user.assignedClass && /^level\s*\d/i.test(String(user.assignedClass))) {
      assignedSet.add(String(user.assignedClass).trim());
    }

    return Array.from(assignedSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  /**
   * Filters a list of students (or any level-tagged rows) strictly to the user's assigned levels.
   * When `assignedLevels` is `null` (unrestricted role) or `[]` (no level assignment), returns items unchanged.
   */
  static filterByAssignedLevels(items = [], assignedLevels = null, getLevel = (x) => x?.level) {
    if (!Array.isArray(items)) return [];
    if (!Array.isArray(assignedLevels) || assignedLevels.length === 0) return items;
    const allowed = new Set(assignedLevels.map((l) => String(l || '').trim().toLowerCase()));
    return items.filter((item) => allowed.has(String(getLevel(item) || '').trim().toLowerCase()));
  }
}

export default PermissionEngine;
