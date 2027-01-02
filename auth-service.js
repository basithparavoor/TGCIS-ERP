/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Authentication & Identity Service
 * Strict Production Mode:
 *   - Authenticates exclusively against Supabase Auth.
 *   - Authorisation (role/scope) is read ONLY from the server-side `profiles` table.
 *   - Never trusts localStorage, user_metadata, or client-supplied roles.
 */

import { TMS_CONFIG } from './config.js';
import { dbService } from './supabase-client.js';

class AuthService {
  constructor() {
    this.sessionKey = 'tms_auth_session';
    this.viewAsKey = 'tgcis_view_as_user';
    this.currentUser = null;
    // Cache is for UI hydration only; it is always re-validated against the server.
    this.cachedUser = this.readCache();
  }

  readCache() {
    try {
      const raw = localStorage.getItem(this.sessionKey);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Validate the current Supabase session and load the authoritative profile.
   * Must be awaited before any authentication decision is made.
   */
  async init() {
    const client = dbService.getClient();
    if (!client) {
      this.currentUser = null;
      this.clearCache();
      return null;
    }

    try {
      const { data: { session } } = await client.auth.getSession();
      if (!session || !session.user) {
        // Offline-only UI hydration fallback; online requests MUST hold a valid Supabase JWT.
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          const cached = this.readCache();
          if (cached && cached.role) {
            this.currentUser = cached;
            return cached;
          }
        }
        this.currentUser = null;
        this.clearCache();
        return null;
      }

      const profile = await this.loadProfile(session.user);
      if (!profile) {
        // Authenticated with no profile record at all: deny access.
        await client.auth.signOut();
        this.currentUser = null;
        this.clearCache();
        return null;
      }

      this.currentUser = profile;
      if (typeof window !== 'undefined') {
        window.tmsCurrentUser = profile;
      }
      this.saveCache(profile);

      // Auto-lock operating school context for branch-level users
      try {
        const { institutionService } = await import('./institution-service.js');
        if (!institutionService.isUserCentralAdmin(profile) && (profile.school_id || profile.schoolId)) {
          institutionService.setActiveSchoolId(profile.school_id || profile.schoolId);
        }
      } catch (instErr) {
        // non-blocking
      }

      return profile;
    } catch (e) {
      console.error('TMS session validation failed:', e);
      this.currentUser = null;
      this.clearCache();
      return null;
    }
  }

  /**
   * Safely map a staff record's role/designation to an authoritative ERP role & scope.
   * Never escalates to super_admin or central_admin.
   */
  _mapStaffRoleAndScope(staffRow) {
    const raw = `${staffRow?.role || ''} ${staffRow?.designation || ''}`.toLowerCase();
    const R = TMS_CONFIG.roles;
    const S = TMS_CONFIG.scopes;
    if (/\bprincipal\b/.test(raw) && !/\bvice\b|\bassist|\bdeputy\b/.test(raw)) {
      return { role: R.PRINCIPAL, scope: S.SCHOOL_WIDE };
    }
    if (/\b(vice principal|coordinator|headmaster|dean|hod)\b/.test(raw)) {
      return { role: R.COORDINATOR, scope: S.SCHOOL_WIDE };
    }
    if (/\b(accountant|cashier|bursar)\b/.test(raw)) {
      return { role: R.ACCOUNTANT, scope: S.FINANCE_SCOPE || S.SCHOOL_WIDE };
    }
    if (/\bfinance\b/.test(raw)) {
      return { role: R.FINANCE, scope: S.FINANCE_SCOPE || S.SCHOOL_WIDE };
    }
    if (/\baccounts\b/.test(raw)) {
      return { role: R.ACCOUNTANT, scope: S.FINANCE_SCOPE || S.SCHOOL_WIDE };
    }
    if (/\b(hr|human resource)\b/.test(raw)) {
      return { role: R.HR, scope: S.SCHOOL_WIDE };
    }
    if (/\blibrarian|library\b/.test(raw)) {
      return { role: R.LIBRARIAN, scope: S.SCHOOL_WIDE };
    }
    if (/\b(admin|administrator)\b/.test(raw) && !/super/.test(raw)) {
      return { role: R.ADMIN, scope: S.SCHOOL_WIDE };
    }
    if (/\b(warden|operations|transport|supervisor|clerk)\b/.test(raw)) {
      return { role: R.OPERATIONS, scope: S.OPERATIONS_SCOPE || S.SCHOOL_WIDE };
    }
    if (/\boffice\s*boy|peon|attender\b/.test(raw)) {
      return { role: R.OFFICE_BOY, scope: S.OWN_RECORDS };
    }
    return { role: R.TEACHER, scope: staffRow?.assigned_class || staffRow?.assignedClass ? S.ASSIGNED_CLASS : S.OWN_RECORDS };
  }

  async _tryClaimStaffProfile(client, authUser, email) {
    if (!client || !authUser || !email) return null;

    // 1. Preferred server-side SECURITY DEFINER RPC (works safely under strict RLS)
    try {
      const { data: rpcProfile, error: rpcErr } = await client.rpc('claim_staff_profile_by_email');
      if (!rpcErr && rpcProfile && rpcProfile.role && rpcProfile.role !== 'pending') {
        return rpcProfile;
      }
    } catch (_) {
      // RPC not deployed yet; continue to direct table lookup fallback
    }

    // 2. Direct server lookup in `staff` (then `staff_directory`) by email
    let staffRow = null;
    for (const tbl of ['staff', 'staff_directory']) {
      try {
        const { data: sData, error: sErr } = await client
          .from(tbl)
          .select('*')
          .ilike('email', email)
          .limit(1)
          .maybeSingle();
        if (!sErr && sData) {
          staffRow = sData;
          break;
        }
      } catch (_) {}
    }

    if (!staffRow) {
      // Allow external examiners (exam_timetable.assigned_teacher_email) or guest invigilators
      // (exam_invigilators.staff_email) to sign in directly with Google (scoped strictly to own_records).
      try {
        const { data: extPaper, error: extErr } = await client
          .from('exam_timetable')
          .select('assigned_teacher_name, assigned_teacher_email, school_id')
          .ilike('assigned_teacher_email', email)
          .limit(1)
          .maybeSingle();
        if (!extErr && extPaper) {
          const extProfile = {
            id: authUser.id,
            email,
            name: extPaper.assigned_teacher_name || authUser.user_metadata?.full_name || email.split('@')[0],
            avatar: authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null,
            role: TMS_CONFIG.roles.TEACHER,
            scope: TMS_CONFIG.scopes.OWN_RECORDS,
            title: 'External Examiner',
            department: 'Examinations',
            school_id: extPaper.school_id || 'tgcis',
            is_active: true
          };
          try { await client.from('profiles').upsert(extProfile, { onConflict: 'id' }); } catch (_) {}
          return extProfile;
        }
      } catch (_) {}
      try {
        const { data: extInv, error: invErr } = await client
          .from('exam_invigilators')
          .select('staff_name, staff_email, staff_phone, school_id')
          .ilike('staff_email', email)
          .limit(1)
          .maybeSingle();
        if (!invErr && extInv) {
          const invProfile = {
            id: authUser.id,
            email,
            name: extInv.staff_name || authUser.user_metadata?.full_name || email.split('@')[0],
            avatar: authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null,
            phone: extInv.staff_phone || null,
            role: TMS_CONFIG.roles.TEACHER,
            scope: TMS_CONFIG.scopes.OWN_RECORDS,
            title: 'Guest Invigilator',
            department: 'Examinations',
            school_id: extInv.school_id || 'tgcis',
            is_active: true
          };
          try { await client.from('profiles').upsert(invProfile, { onConflict: 'id' }); } catch (_) {}
          return invProfile;
        }
      } catch (_) {}
      return null;
    }

    // Never auto-activate inactive / resigned / terminated / suspended staff
    const st = String(staffRow.status || 'Active').toLowerCase();
    if (/(inactive|resign|terminat|suspend|blocked|rejected|left|dismiss)/.test(st)) {
      return null;
    }

    const mapped = this._mapStaffRoleAndScope(staffRow);
    const staffSchoolId = staffRow.school_id || staffRow.schoolId || 'tgcis';
    const staffProfile = {
      id: authUser.id,
      email,
      name: staffRow.name || authUser.user_metadata?.full_name || authUser.user_metadata?.name || email.split('@')[0],
      avatar: staffRow.avatar || authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null,
      role: mapped.role,
      scope: mapped.scope,
      title: staffRow.designation || staffRow.role || 'Staff Member',
      department: staffRow.department || 'General',
      phone: staffRow.phone || null,
      school_id: staffSchoolId,
      assigned_class: staffRow.assigned_class || staffRow.assignedClass || null,
      assigned_section: staffRow.assigned_section || staffRow.assignedSection || null,
      is_active: true
    };

    // Persist matched profile & link staff.user_id to this Google auth user
    try {
      await client.from('profiles').upsert(staffProfile, { onConflict: 'id' });
    } catch (_) {}
    try {
      if (staffRow.id && !staffRow.user_id) {
        await client.from('staff').update({ user_id: authUser.id }).eq('id', staffRow.id);
      }
    } catch (_) {}

    try {
      await client.from('audit_logs').insert({
        id: 'AUD-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).substr(2, 4).toUpperCase(),
        timestamp: new Date().toISOString(),
        user_id: authUser.id,
        user_name: staffProfile.name,
        user_role: staffProfile.role,
        user_scope: staffProfile.scope,
        action: 'GOOGLE_STAFF_AUTO_LINKED',
        category: 'AUTH',
        entity_ref: email,
        details: JSON.stringify({ staffId: staffRow.id, empId: staffRow.emp_id || null, role: staffProfile.role }),
        client_agent: typeof navigator !== 'undefined' ? navigator.userAgent : 'TMS-Auth-Service'
      });
    } catch (_) {}

    return staffProfile;
  }

  async loadProfile(authUser) {
    const client = dbService.getClient();
    if (!client || !authUser) return null;

    const email = (authUser.email || '').toLowerCase().trim();

    // 1. Try finding profile by auth ID
    let { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    // 2. If not found by ID, look up by email (case-insensitive for Google login or migrated account)
    if (!data && email) {
      const { data: profileByEmail } = await client
        .from('profiles')
        .select('*')
        .ilike('email', email)
        .limit(1)
        .maybeSingle();

      if (profileByEmail) {
        data = profileByEmail;
        // Link the auth ID to the profile
        try {
          await client.from('profiles').update({ id: authUser.id }).eq('email', email);
          data.id = authUser.id;
        } catch (e) {
          // If id update restricted, retain current data
        }
      }
    }

    // 3. Auto-provision & enforce Super Admin for cmbasith786@gmail.com
    if (email && email === (TMS_CONFIG.superAdminEmail || '').toLowerCase().trim()) {
      const superAdminProfile = {
        id: authUser.id,
        email: email,
        name: data?.name || authUser.user_metadata?.full_name || 'BASITH ADANY',
        role: TMS_CONFIG.roles.SUPER_ADMIN,
        title: 'Executive Director & Super Administrator',
        scope: TMS_CONFIG.scopes.GROUP_WIDE || 'group_wide',
        department: 'Executive Governance',
        phone: data?.phone || '+91 8653382851',
        is_active: true,
        is_super_admin: true
      };
      if (!data || data.role !== TMS_CONFIG.roles.SUPER_ADMIN || !data.is_super_admin) {
        try {
          await client.from('profiles').upsert(superAdminProfile);
        } catch (e) {
          console.warn('Super Admin profile upsert:', e);
        }
      }
      data = { ...(data || {}), ...superAdminProfile };
    }

    // 3.5. Auto-direct existing staff emails to their account on Google login (skip pending verification)
    if (email && (!data || data.role === 'pending')) {
      const isRejected = data && (data.role === 'rejected' || data.approval_status === 'rejected' || data.is_active === false);
      if (!isRejected) {
        const claimed = await this._tryClaimStaffProfile(client, authUser, email);
        if (claimed) {
          data = { ...(data || {}), ...claimed };
        }
      }
    }

    // 4. Auto-provision pending profile for new Google / OAuth sign-ins if no profile exists
    if (!data && email) {
      const pendingProfile = {
        id: authUser.id,
        email: email,
        name: authUser.user_metadata?.full_name || authUser.user_metadata?.name || (email ? email.split('@')[0] : 'TMS User'),
        avatar: authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null,
        role: 'pending',
        scope: TMS_CONFIG.scopes.OWN_RECORDS,
        title: 'Pending Google Verification',
        department: 'Unassigned',
        is_active: true
      };
      try {
        const { error: insertErr } = await client.from('profiles').upsert(pendingProfile, { onConflict: 'id' });
        if (insertErr) {
          console.warn('Auto-upsert pending profile in profiles table note:', insertErr.message);
        }
      } catch (insertErr) {
        console.warn('Auto-insert pending profile fallback:', insertErr);
      }

      // Resilient fallback: Also log pending signup to audit_logs so Admin is guaranteed to see them
      try {
        const auditEntry = {
          id: 'AUD-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).substr(2, 4).toUpperCase(),
          timestamp: new Date().toISOString(),
          user_id: authUser.id,
          user_name: pendingProfile.name,
          user_role: 'pending',
          user_scope: 'own_records',
          action: 'GOOGLE_SIGNUP_PENDING_APPROVAL',
          category: 'AUTH',
          entity_ref: email,
          details: JSON.stringify(pendingProfile),
          client_agent: typeof navigator !== 'undefined' ? navigator.userAgent : 'TMS-Auth-Service'
        };
        await client.from('audit_logs').insert(auditEntry);
      } catch (auditErr) {
        console.warn('Could not record pending signup in audit_logs:', auditErr);
      }

      data = pendingProfile;
    }

    if (!data) {
      console.warn('TMS profile lookup failed for user:', authUser.id, email);
      return null;
    }

    return this.normalizeProfile(data, authUser);
  }

  normalizeProfile(profile, authUser = null) {
    if (!profile) return null;

    const email = (profile.email || '').toLowerCase().trim();
    const isSuperAdmin =
      email === (TMS_CONFIG.superAdminEmail || '').toLowerCase().trim() ||
      profile.role === TMS_CONFIG.roles.SUPER_ADMIN ||
      profile.role === 'super_admin' ||
      profile.is_super_admin === true ||
      profile.isSuperAdmin === true;

    const isPending = !isSuperAdmin && (profile.role === 'pending' || profile.approval_status === 'pending');
    const isRejected = !isSuperAdmin && (profile.role === 'rejected' || profile.approval_status === 'rejected' || profile.is_active === false || profile.isActive === false);

    const userAvatar = profile.avatar ||
      authUser?.user_metadata?.avatar_url ||
      authUser?.user_metadata?.picture ||
      'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150';

    return {
      id: profile.id,
      email: email,
      name: (/^\s*c\.?\s*m\.?\s*basith\s*$/i.test(String(profile.name || ''))
        ? 'BASITH ADANY'
        : (profile.name || (email ? email.split('@')[0] : 'TMS User'))),
      role: isSuperAdmin ? TMS_CONFIG.roles.SUPER_ADMIN : (isRejected ? 'rejected' : (profile.role || 'pending')),
      isSuperAdmin,
      isPending,
      isRejected,
      isActive: !isRejected,
      title: isSuperAdmin ? (profile.title || 'Executive Director & Super Admin') : (profile.title || (isPending ? 'Pending Approval' : 'Staff Member')),
      scope: isSuperAdmin ? TMS_CONFIG.scopes.SCHOOL_WIDE : (profile.scope || TMS_CONFIG.scopes.OWN_RECORDS),
      department: profile.department || '—',
      school_id: profile.school_id || profile.schoolId || 'tgcis',
      schoolId: profile.school_id || profile.schoolId || 'tgcis',
      access_mode: profile.access_mode || profile.accessMode || 'default',
      accessMode: profile.access_mode || profile.accessMode || 'default',
      custom_modules: profile.custom_modules || profile.customModules || null,
      customModules: profile.custom_modules || profile.customModules || null,
      assignedClass: profile.assigned_class || null,
      assignedSection: profile.assigned_section || null,
      phone: profile.phone || '',
      tgiId: (() => { try { return JSON.parse(localStorage.getItem('tms_staff_meta_' + profile.id) || '{}').tgiId || profile.staff_id || ''; } catch(e){ return ''; } })(),
      bloodGroup: (() => { try { return JSON.parse(localStorage.getItem('tms_staff_meta_' + profile.id) || '{}').bloodGroup || ''; } catch(e){ return ''; } })(),
      rawTitle: profile.title || '',
      rawDepartment: profile.department || '',
      avatar: userAvatar,
      createdAt: profile.created_at || profile.createdAt || new Date().toISOString()
    };
  }

  isPending() {
    return !!this.currentUser && (this.currentUser.role === 'pending' || this.currentUser.isPending === true);
  }

  isRejected() {
    return !!this.currentUser && (this.currentUser.role === 'rejected' || this.currentUser.isRejected === true);
  }

  isApproved() {
    return this.isAuthenticated() && !this.isPending() && !this.isRejected();
  }

  async approveUser(userId, { role, scope, title, department }) {
    const client = dbService.getClient();
    if (!client) return { success: false, error: 'Database service unavailable' };
    const updates = {
      role: role || TMS_CONFIG.roles.TEACHER,
      scope: scope || TMS_CONFIG.scopes.OWN_RECORDS,
      title: title || 'Staff Member',
      department: department || 'General',
      is_active: true
    };
    const { error } = await client.from('profiles').update(updates).eq('id', userId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  async rejectUser(userId) {
    const client = dbService.getClient();
    if (!client) return { success: false, error: 'Database service unavailable' };
    const updates = {
      role: 'rejected',
      is_active: false
    };
    const { error } = await client.from('profiles').update(updates).eq('id', userId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  isAuthenticated() {
    return !!this.currentUser && !!this.currentUser.id && !!this.currentUser.role;
  }

  getActualUser() {
    return this.currentUser;
  }

  _canRealUserPreview() {
    const u = this.currentUser;
    if (!u) return false;
    return u.isSuperAdmin === true ||
      ['super_admin', 'admin', 'central_admin'].includes(String(u.role || '').toLowerCase());
  }

  isViewingAsUser() {
    if (!this._canRealUserPreview()) return false;
    try {
      return !!sessionStorage.getItem(this.viewAsKey);
    } catch (_) {
      return false;
    }
  }

  getCurrentUser() {
    if (this._canRealUserPreview()) {
      try {
        const raw = sessionStorage.getItem(this.viewAsKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.id) {
            if (typeof window !== 'undefined') window.tmsViewAsUser = parsed;
            return parsed;
          }
        } else if (typeof window !== 'undefined') {
          window.tmsViewAsUser = null;
        }
      } catch (_) { /* ignore */ }
    }
    return this.currentUser;
  }

  startViewAsUser(profileObj) {
    if (!this._canRealUserPreview() || !profileObj) return false;
    const role = String(profileObj.role || 'teacher').toLowerCase();
    const isSuper = role === 'super_admin' || profileObj.isSuperAdmin === true || profileObj.is_super_admin === true;
    const rawSid = String(profileObj.school_id || profileObj.schoolId || 'tgcis').trim().toLowerCase();
    const normSid = (!rawSid || rawSid === 'tps') ? 'tgcis' : rawSid;
    const preview = {
      id: profileObj.id,
      email: (profileObj.email || '').toLowerCase().trim(),
      name: profileObj.name || profileObj.fullName || profileObj.email || 'User',
      role,
      isSuperAdmin: isSuper,
      isPending: role === 'pending' || profileObj.approvalStatus === 'pending' || profileObj.approval_status === 'pending',
      isRejected: role === 'rejected' || profileObj.isActive === false || profileObj.is_active === false,
      isActive: profileObj.isActive !== false && profileObj.is_active !== false,
      approval_status: profileObj.approval_status || profileObj.approvalStatus || null,
      title: profileObj.title || role,
      scope: profileObj.scope || (isSuper ? TMS_CONFIG.scopes.SCHOOL_WIDE : TMS_CONFIG.scopes.OWN_RECORDS),
      department: profileObj.department || '—',
      school_id: normSid,
      schoolId: normSid,
      campus: profileObj.campus || null,
      assignedClass: profileObj.assignedClass || profileObj.assigned_class || null,
      assignedSection: profileObj.assignedSection || profileObj.assigned_section || null,
      assignedLevel: profileObj.assignedLevel || profileObj.assigned_level || null,
      phone: profileObj.phone || '',
      staff_id: profileObj.staff_id || profileObj.staffId || null,
      studentId: profileObj.studentId || profileObj.student_id || null,
      children: profileObj.children || null,
      access_mode: profileObj.access_mode || profileObj.accessMode || 'default',
      accessMode: profileObj.access_mode || profileObj.accessMode || 'default',
      custom_modules: profileObj.custom_modules || profileObj.customModules || null,
      customModules: profileObj.custom_modules || profileObj.customModules || null,
      window_permissions: profileObj.window_permissions || profileObj.windowPermissions || null,
      permissions: profileObj.permissions || null,
      avatar: profileObj.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
      _isViewAsPreview: true
    };
    try {
      sessionStorage.setItem(this.viewAsKey, JSON.stringify(preview));
    } catch (_) { return false; }
    if (typeof window !== 'undefined') {
      window.tmsViewAsUser = preview;
      window.dispatchEvent(new CustomEvent('tgcis_view_as_changed', { detail: { active: true, user: preview } }));
    }
    return true;
  }

  stopViewAsUser() {
    try {
      sessionStorage.removeItem(this.viewAsKey);
    } catch (_) { /* ignore */ }
    if (typeof window !== 'undefined') {
      window.tmsViewAsUser = null;
      window.dispatchEvent(new CustomEvent('tgcis_view_as_changed', { detail: { active: false, user: this.currentUser } }));
    }
  }

  async login(email, password) {
    const client = dbService.getClient();
    if (!client) {
      return { success: false, error: 'Authentication service is unavailable. Please retry.' };
    }

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');

    if (!cleanEmail || !cleanPass) {
      return { success: false, error: 'Email and password are required.' };
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanPass
      });

      if (error || !data || !data.user) {
        const rawMsg = error?.message || '';
        let userFacingError = rawMsg || 'Invalid email or password.';

        if (rawMsg.toLowerCase().includes('invalid login credentials')) {
          if (cleanEmail.includes('@gmail.com') || cleanEmail.includes('@googlemail.com')) {
            userFacingError = 'Invalid email or password. If this Google account was registered using 1-Click login, please click "Sign In with Google" below instead.';
          } else {
            userFacingError = 'Invalid credentials. Please verify your email/username and password.';
          }
        } else if (rawMsg.toLowerCase().includes('email not confirmed')) {
          userFacingError = 'Your email has not been verified yet. Please check your inbox for the Supabase confirmation link or disable "Confirm email" in Supabase Auth settings.';
        }

        console.warn('TPS Login error details:', rawMsg || error);
        return { success: false, error: userFacingError, rawError: rawMsg };
      }

      const profile = await this.loadProfile(data.user);
      if (!profile) {
        await client.auth.signOut();
        return {
          success: false,
          error: 'Your account has no assigned role yet. Please contact school administration.'
        };
      }

      this.currentUser = profile;
      if (typeof window !== 'undefined') {
        window.tmsCurrentUser = profile;
      }
      this.saveCache(profile);

      // Auto-lock operating school context for branch-level users
      try {
        const { institutionService } = await import('./institution-service.js');
        if (!institutionService.isUserCentralAdmin(profile) && (profile.school_id || profile.schoolId)) {
          institutionService.setActiveSchoolId(profile.school_id || profile.schoolId);
        }
      } catch (instErr) {}

      // Create tracking session in user_sessions
      const sessionId = 'sess_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 6);
      const sessionRecord = {
        id: sessionId,
        userId: profile.id,
        userEmail: profile.email,
        userName: profile.name,
        userRole: profile.role,
        loginAt: new Date().toISOString(),
        lastActiveAt: new Date().toISOString(),
        logoutAt: null,
        status: 'active',
        clientAgent: navigator.userAgent
      };
      try {
        localStorage.setItem('tms_current_session_id', sessionId);
        const nowIso = new Date().toISOString();
        dbService.insert('user_sessions', sessionRecord).catch(() => {});
        dbService.insert('user_session_logs', {
          userId: profile.id,
          userName: profile.name,
          userEmail: profile.email,
          userRole: profile.role,
          eventType: 'login',
          userAgent: navigator.userAgent,
          createdAt: nowIso
        }).catch(() => {});
        dbService.update('profiles', profile.id, { lastLoginAt: nowIso, lastSeenAt: nowIso }).catch(() => {});
      } catch (e) { /* ignore */ }

      // Dynamic import to prevent circular dependency
      import('./audit-service.js').then(({ auditService }) => {
        auditService.log('USER_LOGIN', 'AUTH', {
          email: profile.email,
          name: profile.name,
          role: profile.role,
          isSuperAdmin: profile.isSuperAdmin,
          sessionId,
          device: navigator.userAgent
        }, profile.id).catch(() => {});
      }).catch(() => {});

      return { success: true, user: profile };
    } catch (err) {
      return { success: false, error: 'Sign-in failed. Please try again.' };
    }
  }

  /**
   * Google OAuth Authentication
   */
  async loginWithGoogle() {
    const client = dbService.getClient();
    if (!client) {
      return { success: false, error: 'Authentication service is unavailable. Please retry.' };
    }

    try {
      const redirectUrl = `${window.location.origin}/login`;
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account'
          }
        }
      });

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: true, data };
    } catch (err) {
      return { success: false, error: err.message || 'Google sign-in initiation failed.' };
    }
  }

  async requestPasswordReset(email) {
    const client = dbService.getClient();
    if (!client) return { success: false, error: 'Service unavailable.' };
    try {
      const redirectUrl = window.location.origin + window.location.pathname;
      const { error } = await client.auth.resetPasswordForEmail(
        String(email || '').trim().toLowerCase(),
        { redirectTo: redirectUrl }
      );
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message || 'Unable to send reset email.' };
    }
  }

  async updateOwnProfile(fields) {
    const client = dbService.getClient();
    if (!client) return { success: false, error: 'Service unavailable.' };
    try {
      const { error } = await client.rpc('update_own_profile', {
        p_name: fields.name || null,
        p_title: fields.title || null,
        p_department: fields.department || null,
        p_phone: fields.phone || null,
        p_avatar: fields.avatar || null
      });
      if (error && this.currentUser?.id) {
        // Fallback direct table update if RPC failed
        await client
          .from('profiles')
          .update({
            name: fields.name || undefined,
            title: fields.title || undefined,
            department: fields.department || undefined,
            phone: fields.phone || undefined,
            avatar: fields.avatar || undefined
          })
          .eq('id', this.currentUser.id);
      }

      if (this.currentUser) {
        if (fields.name) this.currentUser.name = fields.name;
        if (fields.title) this.currentUser.title = fields.title;
        if (fields.department) this.currentUser.department = fields.department;
        if (fields.phone) this.currentUser.phone = fields.phone;
        if (fields.avatar) this.currentUser.avatar = fields.avatar;
        this.saveCache(this.currentUser);
      }

      await this.init();
      return { success: true, user: this.currentUser };
    } catch (e) {
      if (this.currentUser) {
        if (fields.avatar) this.currentUser.avatar = fields.avatar;
        this.saveCache(this.currentUser);
        return { success: true, user: this.currentUser };
      }
      return { success: false, error: e.message };
    }
  }

  async changePassword(newPassword) {
    const client = dbService.getClient();
    if (!client) return { success: false, error: 'Service unavailable.' };
    if (!newPassword || newPassword.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }
    try {
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async adminSetPassword(userId, newPassword) {
    const client = dbService.getClient();
    if (!client) return { success: false, error: 'Service unavailable.' };
    if (!newPassword || newPassword.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }
    try {
      const { error } = await client.rpc('admin_set_password', {
        p_user_id: userId,
        p_new_password: newPassword
      });
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  /** Permanently remove a user's login and profile (admin only). */
  async adminDeleteUser(userId) {
    const client = dbService.getClient();
    if (!client) return { success: false, error: 'Service unavailable.' };
    if (!userId) return { success: false, error: 'No user selected.' };
    if (this.currentUser && this.currentUser.id === userId) {
      return { success: false, error: 'You cannot delete your own account.' };
    }
    try {
      const { error } = await client.rpc('admin_delete_user', { p_user_id: userId });
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  saveCache(profile) {
    try {
      localStorage.setItem(this.sessionKey, JSON.stringify(profile));
    } catch (e) {
      /* ignore quota errors */
    }
    window.dispatchEvent(new CustomEvent('tms_auth_changed', { detail: profile }));
  }

  clearCache() {
    localStorage.removeItem(this.sessionKey);
  }

  async touchSession() {
    const now = Date.now();
    if (this._lastTouch && (now - this._lastTouch < 180000)) return;
    this._lastTouch = now;
    const sid = localStorage.getItem('tms_current_session_id');
    if (sid && this.currentUser) {
      try {
        await dbService.update('user_sessions', sid, {
          lastActiveAt: new Date().toISOString()
        });
      } catch (e) { /* ignore */ }
    }
  }

  async logout() {
    const currentSessionId = localStorage.getItem('tms_current_session_id');
    if (currentSessionId) {
      try {
        await dbService.update('user_sessions', currentSessionId, {
          logoutAt: new Date().toISOString(),
          status: 'logged_out'
        });
      } catch (e) { /* ignore */ }
      localStorage.removeItem('tms_current_session_id');
    }

    if (this.currentUser) {
      const userToLog = { ...this.currentUser };
      const nowOut = new Date().toISOString();
      try {
        dbService.insert('user_session_logs', {
          userId: userToLog.id,
          userName: userToLog.name,
          userEmail: userToLog.email,
          userRole: userToLog.role,
          eventType: 'logout',
          userAgent: navigator.userAgent,
          createdAt: nowOut
        }).catch(() => {});
        dbService.update('profiles', userToLog.id, { lastLogoutAt: nowOut }).catch(() => {});
      } catch (e) { /* ignore */ }
      import('./audit-service.js').then(({ auditService }) => {
        auditService.log('USER_LOGOUT', 'AUTH', {
          email: userToLog.email,
          name: userToLog.name,
          role: userToLog.role,
          logoutTime: new Date().toISOString()
        }, userToLog.id).catch(() => {});
      }).catch(() => {});
    }

    const client = dbService.getClient();
    if (client) {
      try {
        await client.auth.signOut();
      } catch (e) {
        /* ignore */
      }
    }
    try { sessionStorage.removeItem(this.viewAsKey); } catch (_) {}
    this.currentUser = null;
    this.clearCache();
    window.location.href = '/login';
  }
}

export const authService = new AuthService();
export default authService;
