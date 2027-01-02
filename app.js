/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Main ERP Controller & Router
 * Hash Router: #/module/tab
 * Strict Authentication Mode & Official TMS Branding
 */

import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h, formatDateTime12h } from './config.js';
import { authService } from './auth-service.js';
import { PermissionEngine } from './permission-engine.js';
import { UIComponents } from './ui-components.js';
import { startAutoTablePagination } from './table-pagination.js';
import { startAutoTableTools } from './table-tools.js?v=70';
import { AppointmentLetterModal } from './appointment-letter-modal.js';
import { dbService } from './supabase-client.js';
import { TMS_LOGO } from './logo.js';
import { exportPdf, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg, syncCloudDocumentSerials } from './export-utils.js';
import { realtimeSync } from './realtime-sync.js';

// Import Functional Modules
import { UsersModule } from './users-module.js';
import { AdminModule } from './admin-module.js';
import { InstitutionModule } from './institution-module.js';
import { MyWorkModule } from './my-work-module.js';
import { DutiesModule } from './duties-module.js';
import { AttendanceModule } from './attendance-module.js?v=7';
import { StudentModule } from './student-module.js';
import { DormitoriesModule } from './dormitories-module.js';
import { SickbayModule } from './sickbay-module.js';
import { StudentLeaveModule } from './student-leave-module.js';
import { PocketMoneyModule } from './pocket-money-module.js';
import { StaffModule } from './staff-module.js';
import { AcademicModule, syncActiveAcademicSession } from './academic-module.js';
import { ExaminationModule } from './examination-module.js';
import { FinanceModule } from './finance-module.js';
import { CommunicationModule } from './communication-module.js';
import { OperationsModule } from './operations-module.js';
import { ReportsModule } from './reports-module.js';
import { AdmissionsEntryModule } from './admissions-entry-module.js';
import { NotificationCenter } from './notification-center.js';
import { TimetableModule } from './timetable-module.js';
import { CertificatesModule } from './certificates-module.js';
import { IdCardsModule } from './id-cards-module.js';
import { CalendarModule } from './calendar-module.js';
import { HomeworkModule } from './homework-module.js';
import { WhatsAppService } from './whatsapp-service.js';
import { websiteService } from './website-service.js';
import { admissionService } from './admission-service.js';
import { OnboardingService } from './onboarding-service.js';
import { brandingService } from './branding-service.js';
import { institutionService } from './institution-service.js';
import { checkMigration } from './migration-check.js';

/** Escape untrusted values before putting them into an HTML template. */
const esc = (v) => UIComponents.escapeHtml(v);
const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150';

export class AppController {
  constructor() {
    this.currentRoute = '';
    this.init();
  }

  async init() {
    UIComponents.initTheme();

    // Validate the server-side session before rendering or touching data.
    await authService.init();

    // Strict Authentication Guard
    if (!authService.isAuthenticated()) {
      window.location.href = '/login';
      return;
    }

    const currentUser = authService.getCurrentUser() || {};
    if (currentUser.role === 'pending' || currentUser.isPending || currentUser.role === 'rejected' || currentUser.isRejected) {
      window.location.href = '/login';
      return;
    }
    if (currentUser.role === TMS_CONFIG.roles.PARENT) {
      window.location.href = '/parent';
      return;
    }
    if (currentUser.role === TMS_CONFIG.roles.STUDENT) {
      window.location.href = '/student';
      return;
    }

    // Synchronize the currently active campus academic session
    await syncActiveAcademicSession();

    // Load the institute logo (cached value already applied at import time).
    brandingService.refresh().then(() => {
      const logoHost = document.getElementById('shell-logo');
      if (logoHost) logoHost.innerHTML = TMS_LOGO.emblemSvg(42);
    });

    // Warn clearly if the add-on migration has not been applied yet.
    checkMigration();

    // Sync shared cloud document serial counters & start Supabase Realtime live sync.
    syncCloudDocumentSerials().catch(() => {});
    realtimeSync.start();

    this.renderShell();
    this.bindGlobalEvents();
    await NotificationCenter.init();

    const user = authService.getCurrentUser() || {};
    if (user.role === TMS_CONFIG.roles.OFFICE_BOY &&
        (!window.location.hash || window.location.hash === '#/dashboard' || window.location.hash === '#/')) {
      window.location.hash = '#/admissions-entry';
    }

    const isStaff = user && ![TMS_CONFIG.roles.PARENT, TMS_CONFIG.roles.STUDENT, 'parent', 'student'].includes((user.role || '').toLowerCase());
    if (user && user.id && isStaff) {
      OnboardingService.recordFirstLogin(user).catch(e => console.warn('First login record error:', e));
    }

    this.initRouter();
  }

  renderShell() {
    const user = authService.getCurrentUser() || {};
    if (user && !institutionService.isUserCentralAdmin(user) && (user.school_id || user.schoolId)) {
      institutionService.setActiveSchoolId(user.school_id || user.schoolId);
    }
    const isCentral = institutionService.isCentralManagementMode();
    const activeSchool = institutionService.getActiveSchool();
    const brandTitle = isCentral ? 'TGCIS' : (activeSchool.shortName || activeSchool.name || 'TGCIS');
    const brandSub = isCentral ? 'Central ERP' : (activeSchool.code ? `Campus ERP • ${activeSchool.code}` : 'Campus ERP');
    const root = document.getElementById('app-root');
    if (!root) return;

    root.innerHTML = `
      <div class="ambient-mesh">
        <div class="mesh-glow-1"></div>
        <div class="mesh-glow-2"></div>
      </div>

      <div class="sidebar-backdrop" id="sidebar-backdrop"></div>

      <div class="app-container">
        <!-- Sidebar Navigation -->
        <aside class="app-sidebar" id="app-sidebar">
          <div class="sidebar-header">
            <div class="sidebar-brand-box" id="sidebar-brand-box">
              <span id="shell-logo" class="sidebar-brand-logo-wrap">${TMS_LOGO.emblemSvg(30)}</span>
              <div class="brand-info">
                <h2 title="${esc(brandTitle)}">${esc(brandTitle)}</h2>
                <p title="${esc(brandSub)}">${esc(brandSub)}</p>
              </div>
            </div>
            <button class="sidebar-collapse-btn desktop-only" id="sidebar-collapse-btn" title="Collapse Sidebar (Ctrl+B)">
              <i data-lucide="panel-left-close"></i>
            </button>
          </div>

          <nav class="sidebar-nav" id="sidebar-nav-items">
            <!-- Dynamically populated based on RBAC -->
          </nav>

          <div class="sidebar-footer">
            <button type="button" class="sidebar-shortcuts-btn" id="sidebar-shortcuts-btn" title="Quick Command Palette (Ctrl+K)">
              <span style="display:inline-flex; align-items:center; gap:8px;">
                <i data-lucide="keyboard" style="width:14px; height:14px; color:#bae6fd;"></i>
                <span class="sidebar-shortcuts-label">Quick Command</span>
              </span>
              <kbd>Ctrl+K</kbd>
            </button>
            <div class="user-footer-wrap">
              <div class="user-mini-card" id="user-mini-card" role="button" tabindex="0" title="Edit my profile" style="cursor:pointer;">
                <img id="user-mini-avatar" src="${esc(user.avatar || DEFAULT_AVATAR)}" alt="Avatar">
                <div class="user-details-mini" style="min-width: 0; flex: 1;">
                  <div class="name" id="user-mini-name" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(user.name || 'TGCIS Authorized')}</div>
                  <div class="role" id="user-mini-role" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(user.isSuperAdmin ? 'Super Admin' : (user.title || user.role))}</div>
                </div>
              </div>
              <button class="sidebar-signout-btn" id="btn-logout" title="Sign Out">
                <i data-lucide="log-out" style="width: 14px; height: 14px;"></i>
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </aside>

        <!-- Main Workspace -->
        <main class="app-main">
          <!-- View As User Preview Banner (Admin / Super Admin only) -->
          <div id="view-as-user-banner" style="display:none;"></div>
          <!-- Topbar -->
          <header class="app-topbar">
            <div class="topbar-left">
              <button class="mobile-header-menu-btn" id="mobile-header-menu-btn" title="Navigation Menu" aria-label="Open Navigation Menu">
                <i data-lucide="menu"></i>
              </button>
              <div class="topbar-meta">
                <div class="topbar-meta-title" id="topbar-page-title">Executive Dashboard</div>
                <div class="topbar-meta-subtitle" id="topbar-page-subtitle">Live campus operational overview</div>
              </div>
            </div>

            <div class="topbar-right">
              <div class="topbar-branch-switcher-wrap topbar-hide-mobile" id="topbar-branch-switcher-wrap" style="display: flex; align-items: center;"></div>

              <div class="search-bar-trigger" id="global-search-trigger" title="Search / Jump (Ctrl+K)">
                <i data-lucide="command" style="width: 13px; height: 13px;"></i>
                <span>Search / Jump</span>
                <span class="kbd-shortcut">Ctrl+K</span>
              </div>

              <button type="button" class="topbar-pill-btn" id="btn-dark-mode-toggle" title="Switch to Dark Hall Mode" aria-label="Toggle Dark Hall Mode">
                <i data-lucide="moon"></i>
              </button>

              <button type="button" class="topbar-pill-btn notification-bell-btn" id="notification-bell" title="Notifications & Announcements" style="position: relative;">
                <i data-lucide="bell"></i>
                <span id="notification-badge" class="tms-notif-badge" style="display: none;">0</span>
              </button>

              <div class="ticker-badge topbar-hide-mobile" title="Session Active & Secure">
                <span style="width: 7px; height: 7px; border-radius: 50%; background: #1A659F; display: inline-block; animation: badgePulse 2s infinite;"></span>
                <span id="topbar-active-session-text">Session ${TMS_CONFIG.academic.currentYear}</span>
              </div>

              <div class="topbar-user-avatar" id="topbar-user-avatar" role="button" tabindex="0" title="My Profile" style="cursor: pointer; display: flex; align-items: center; padding: 2px; border-radius: 9999px;">
                <img src="${esc(user.avatar || DEFAULT_AVATAR)}" alt="Avatar" style="width: 34px; height: 34px; border-radius: 10px; object-fit: cover; border: 1px solid var(--border-color);">
              </div>
            </div>
          </header>

          <!-- Module Viewport -->
          <div class="app-viewport" id="app-viewport">
            <!-- Dynamic module content injected here -->
          </div>
        </main>
      </div>

      <!-- Mobile Bottom Navigation -->
      <nav class="mobile-bottom-nav" id="mobile-bottom-nav">
        <a href="#/dashboard" class="mobile-nav-item active" data-module="dashboard">
          <i data-lucide="layout-dashboard"></i>
          <span>Overview</span>
        </a>
        <a href="#/students" class="mobile-nav-item" data-module="students">
          <i data-lucide="graduation-cap"></i>
          <span>Students</span>
        </a>
        <a href="#/attendance" class="mobile-nav-item" data-module="attendance">
          <i data-lucide="user-check"></i>
          <span>Radar</span>
        </a>
        <a href="#/finance" class="mobile-nav-item" data-module="finance">
          <i data-lucide="credit-card"></i>
          <span>Fees</span>
        </a>
        <a href="#/my-work" class="mobile-nav-item" data-module="my-work">
          <i data-lucide="briefcase"></i>
          <span>Workspace</span>
        </a>
      </nav>
    `;

    this.renderBranchSwitcher();
    this.populateSidebarNav();
    this.renderViewAsBanner();

    window.addEventListener('tms_hostel_toggled', () => {
      this.populateSidebarNav();
    });

    // Wire INDUCCION Dark Hall Mode toggle button
    document.getElementById('btn-dark-mode-toggle')?.addEventListener('click', () => {
      UIComponents.toggleTheme();
    });
    UIComponents.updateThemeButton();
    startAutoTablePagination();
    startAutoTableTools();
// Live presence heartbeat for Activity & Online Users monitor (every 2 min)
if (!window._tgcisPresenceTimer) {
  const pingPresence = async () => {
    try {
      const u = authService.getActualUser ? authService.getActualUser() : authService.getCurrentUser();
      if (u && u.id) {
        await dbService.update('profiles', u.id, { lastSeenAt: new Date().toISOString() });
      }
    } catch (_) {}
  };
  setTimeout(pingPresence, 4000);
  window._tgcisPresenceTimer = setInterval(pingPresence, 120000);
}

    // Wire sidebar Quick Command button to Ctrl+K palette
    document.getElementById('sidebar-shortcuts-btn')?.addEventListener('click', () => {
      document.getElementById('global-search-trigger')?.click();
    });

        // Bind avatar click in topbar to profile
    document.getElementById('topbar-user-avatar')?.addEventListener('click', () => this.openMyProfile());

    // Restore collapsed sidebar state on desktop
    const savedCollapsed = localStorage.getItem('tms_sidebar_collapsed') === 'true';
    if (savedCollapsed && window.innerWidth >= 993) {
      const sb = document.getElementById('app-sidebar');
      if (sb) sb.classList.add('collapsed');
      const collapseBtn = document.getElementById('sidebar-collapse-btn');
      if (collapseBtn) {
        collapseBtn.innerHTML = '<i data-lucide="panel-left-open"></i>';
        collapseBtn.title = 'Expand Sidebar (Ctrl+B)';
      }
    }

    UIComponents.refreshIcons();
  }

  toggleDesktopSidebar(force = null) {
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;
    const isCollapsed = force !== null ? force : !sidebar.classList.contains('collapsed');
    if (isCollapsed) {
      sidebar.classList.add('collapsed');
      localStorage.setItem('tms_sidebar_collapsed', 'true');
    } else {
      sidebar.classList.remove('collapsed');
      localStorage.setItem('tms_sidebar_collapsed', 'false');
    }

    const collapseBtn = document.getElementById('sidebar-collapse-btn');
    if (collapseBtn) {
      collapseBtn.innerHTML = isCollapsed ? '<i data-lucide="panel-left-open"></i>' : '<i data-lucide="panel-left-close"></i>';
      collapseBtn.title = isCollapsed ? 'Expand Sidebar (Ctrl+B)' : 'Collapse Sidebar (Ctrl+B)';
    }
    UIComponents.refreshIcons();
  }

  populateSidebarNav() {
    const nav = document.getElementById('sidebar-nav-items');
    if (!nav) return;

    const user = authService.getCurrentUser() || {};
    const isCentralAdmin = institutionService.isUserCentralAdmin(user);

    const navSections = [
      {
        title: 'Campus Core',
        items: [
          { id: 'dashboard', label: 'Overview Dashboard', icon: 'layout-dashboard', module: 'dashboard' },
          { id: 'duties', label: (user.isSuperAdmin || ['super_admin', 'central_admin', 'admin', 'principal', 'academic_director', 'deputy_director', 'coordinator'].includes(String(user.role || '').toLowerCase())) ? 'Staff Duties & Tasks' : 'My Duties & Tasks', icon: 'clipboard-list', module: 'duties' },
          { id: 'my-work', label: 'Staff Workspace', icon: 'briefcase', module: 'my-work' },
          { id: 'admissions-entry', label: 'Admission Entry', icon: 'clipboard-pen', module: 'admissions-entry' }
        ]
      },
      {
        title: 'Students & Attendance',
        items: [
          { id: 'students', label: 'Student Directory', icon: 'graduation-cap', module: 'students' },
          { id: 'dormitories', label: 'Dormitories & Seats', icon: 'bed-double', module: 'dormitories' },
          { id: 'sickbay', label: 'Sickbay & Health', icon: 'heart-pulse', module: 'sickbay' },
          { id: 'student-leave', label: 'Student Leave & Outpass', icon: 'door-open', module: 'student-leave' },
          { id: 'pocket-money', label: 'Pocket Money', icon: 'wallet', module: 'pocket-money' },
          { id: 'id-cards', label: 'ID Cards & Badges', icon: 'contact-2', module: 'id-cards' },
          { id: 'attendance', label: 'Attendance & Radar', icon: 'user-check', module: 'attendance' }
        ]
      },
      {
        title: 'Academics & Operations',
        items: [
          { id: 'academics', label: 'Academic & Timetable', icon: 'book-open', module: 'academics' },
          { id: 'timetable', label: 'Class Timetables', icon: 'calendar-days', module: 'timetable' },
          { id: 'homework', label: 'Homework Diary', icon: 'book-check', module: 'homework' },
          { id: 'calendar', label: 'Academic Calendar', icon: 'calendar', module: 'calendar' },
          { id: 'examinations', label: 'Examinations', icon: 'award', module: 'examinations' },
          { id: 'certificates', label: 'Certificates (TC & Merit)', icon: 'file-check', module: 'certificates' },
          { id: 'operations', label: websiteService.isHostelEnabled() ? 'Hostel & Operations' : 'Campus Operations', icon: websiteService.isHostelEnabled() ? 'home' : 'truck', module: 'operations' }
        ]
      },
      {
        title: 'Finance & Administration',
        items: [
          { id: 'finance', label: 'Finance & Accounts', icon: 'credit-card', module: 'finance' },
          { id: 'staff', label: 'Staff & HR', icon: 'users', module: 'staff' },
          { id: 'communication', label: 'Notice & Bulletins', icon: 'message-square', module: 'communication' },
          { id: 'reports', label: 'Analytics & Reports', icon: 'bar-chart-3', module: 'reports' },
          { id: 'institution', label: isCentralAdmin ? 'Central & Schools' : 'Campus Facilities', icon: 'building-2', module: 'institution' },
          { id: 'users', label: 'User & Permissions', icon: 'shield-check', module: 'users' },
          { id: 'administration', label: 'School Administration', icon: 'settings', module: 'administration' }
        ]
      }
    ];

    const isExamFeeOnly = PermissionEngine.isExamFeeOnlyFinance();
    let html = '';
    navSections.forEach(section => {
      const authorized = section.items.filter(item => PermissionEngine.canAccessModule(item.module));
      if (authorized.length > 0) {
        html += `<div class="sidebar-group-title">${isExamFeeOnly && section.title === 'Academics & Operations' ? 'Exam Fee Desk' : section.title}</div>`;
        authorized.forEach(item => {
          const dispLabel = (isExamFeeOnly && item.module === 'examinations') ? 'Exam Fee Collection' : item.label;
          const dispIcon = (isExamFeeOnly && item.module === 'examinations') ? 'indian-rupee' : item.icon;
          html += `
            <a class="nav-item" href="#/${item.module}" data-module="${item.module}" data-tooltip="${esc(dispLabel)}">
              <i data-lucide="${dispIcon}"></i>
              <span>${dispLabel}</span>
              <i data-lucide="chevron-right" class="nav-active-chevron"></i>
            </a>
          `;
        });
      }
    });

    if (!isExamFeeOnly) {
      html += `
        <div class="sidebar-group-title" style="margin-top: 14px;">Dedicated Portals</div>
        <a class="nav-item" href="/admission" target="_blank" data-tooltip="Admission Form (A4)">
          <i data-lucide="file-text"></i>
          <span>Admission Form (A4)</span>
        </a>
      `;
    }

    nav.innerHTML = html;

    // Also scope mobile bottom navigation strictly for Exam-Fee-Only Finance users
    const mobileNav = document.getElementById('mobile-bottom-nav');
    if (mobileNav) {
      if (isExamFeeOnly) {
        mobileNav.innerHTML = `
          <a href="#/dashboard" class="mobile-nav-item" data-module="dashboard">
            <i data-lucide="layout-dashboard"></i>
            <span>Overview</span>
          </a>
          <a href="#/examinations" class="mobile-nav-item" data-module="examinations">
            <i data-lucide="indian-rupee"></i>
            <span>Exam Fees</span>
          </a>
          <a href="#/duties" class="mobile-nav-item" data-module="duties">
            <i data-lucide="clipboard-list"></i>
            <span>My Duties</span>
          </a>
        `;
      } else {
        mobileNav.innerHTML = `
          <a href="#/dashboard" class="mobile-nav-item" data-module="dashboard">
            <i data-lucide="layout-dashboard"></i>
            <span>Overview</span>
          </a>
          <a href="#/students" class="mobile-nav-item" data-module="students">
            <i data-lucide="graduation-cap"></i>
            <span>Students</span>
          </a>
          <a href="#/attendance" class="mobile-nav-item" data-module="attendance">
            <i data-lucide="user-check"></i>
            <span>Radar</span>
          </a>
          <a href="#/finance" class="mobile-nav-item" data-module="finance">
            <i data-lucide="credit-card"></i>
            <span>Fees</span>
          </a>
          <a href="#/my-work" class="mobile-nav-item" data-module="my-work">
            <i data-lucide="briefcase"></i>
            <span>Workspace</span>
          </a>
        `;
      }
      const activeHashMod = (window.location.hash || '#/dashboard').replace(/^#\/?/, '').split(/[/?]/)[0] || 'dashboard';
      mobileNav.querySelectorAll('.mobile-nav-item').forEach((el) => {
        el.classList.toggle('active', el.dataset.module === activeHashMod);
      });
    }

    UIComponents.refreshIcons();
  }

  
  renderBranchSwitcher() {
    const wrap = document.getElementById('topbar-branch-switcher-wrap');
    if (!wrap) return;

    const user = authService.getCurrentUser() || {};
    const isCentralAdmin = institutionService.isUserCentralAdmin(user);
    const activeSchool = institutionService.getActiveSchool();
    const isCentral = institutionService.isCentralManagementMode();
    const esc = (v) => UIComponents.escapeHtml(v);

    if (isCentralAdmin) {
      wrap.innerHTML = `
        <button class="branch-switcher-btn" id="btn-topbar-branch-switcher" title="Switch Operating Context (Central Group HQ or Branch)" style="display: inline-flex; align-items: center; gap: 8px; font-weight: 700; border-radius: 10px; background: #ffffff; color: #0f172a; border: 1.5px solid #e2e8f0; padding: 6px 14px; cursor: pointer; transition: all 0.2s ease; box-shadow: 0 2px 6px rgba(15,23,42,0.04); font-size: 0.82rem; margin-right: 6px;">
          <div style="width: 24px; height: 24px; border-radius: 6px; background: ${isCentral ? '#eff6ff' : '#ddebf5'}; color: ${isCentral ? '#2563eb' : '#1A659F'}; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;">
            <i data-lucide="${isCentral ? 'layers' : 'building-2'}" style="width: 14px; height: 14px;"></i>
          </div>
          <span style="white-space: nowrap; max-width: 180px; overflow: hidden; text-overflow: ellipsis; font-weight: 700; color: #0f172a;">
            ${esc(activeSchool.shortName || activeSchool.name)}
          </span>
          <span style="display: inline-flex; align-items: center; justify-content: center; background: ${isCentral ? '#eff6ff' : '#f8fafc'}; color: ${isCentral ? '#2563eb' : '#475569'}; border: 1px solid ${isCentral ? '#bfdbfe' : '#e2e8f0'}; padding: 2px 7px; border-radius: 6px; font-size: 0.68rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.03em;">
            ${isCentral ? 'CENTRAL HQ' : 'BRANCH'}
          </span>
          <i data-lucide="chevron-down" style="width: 13px; height: 13px; color: #94a3b8;"></i>
        </button>
      `;

      wrap.querySelector('#btn-topbar-branch-switcher')?.addEventListener('click', () => {
        this.openSchoolSwitcherModal();
      });
    } else {
      wrap.innerHTML = `
        <div style="display: inline-flex; align-items: center; gap: 6px; font-weight: 700; border-radius: 10px; background: #f8fafc; color: #334155; border: 1px solid #e2e8f0; padding: 6px 12px; font-size: 0.8rem; margin-right: 6px;">
          <i data-lucide="building-2" style="width: 15px; height: 15px; color: #1A659F;"></i>
          <span style="white-space: nowrap; max-width: 160px; overflow: hidden; text-overflow: ellipsis;">
            ${esc(activeSchool.shortName || activeSchool.name)}
          </span>
          <span style="font-size: 0.68rem; color: #64748b; font-weight: 700;">BRANCH</span>
        </div>
      `;
    }

    UIComponents.refreshIcons();
  }

  openSchoolSwitcherModal() {
    const esc = (v) => UIComponents.escapeHtml(v);
    const schools = institutionService.getSchools();
    const activeId = institutionService.getActiveSchoolId();
    const groupProfile = institutionService.getGroupProfile();

    UIComponents.openModal({
      title: '<div style="display:flex;align-items:center;gap:10px;"><i data-lucide="layers" style="color:#1A659F;width:22px;height:22px;"></i><span>Central Management — Switch Operating Context</span></div>',
      bodyHtml: `
        <div style="display: flex; flex-direction: column; gap: 16px;">
          <p style="font-size: 0.86rem; color: #64748b; margin: 0;">
            Select whether you want to operate in <strong>Central Management Mode</strong> (governing all sub-managements) or drill down directly into a specific <strong>School Branch</strong>.
          </p>

          <!-- Central Management HQ Option -->
          <div class="switcher-hq-card" data-id="all" style="background: ${activeId === 'all' ? '#eff6ff' : '#ffffff'}; color: #0f172a; border: 2px solid ${activeId === 'all' ? '#3b82f6' : '#e2e8f0'}; border-radius: 14px; padding: 16px; cursor: pointer; transition: all 0.2s ease; box-shadow: 0 2px 8px rgba(15,23,42,0.03);">
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;">
              <div style="display: flex; align-items: center; gap: 12px;">
                <div style="width: 40px; height: 40px; border-radius: 10px; background: ${activeId === 'all' ? '#dbeafe' : '#eff6ff'}; color: #2563eb; display: flex; align-items: center; justify-content: center; font-size: 1.2rem;">
                  <i data-lucide="landmark" class="ui-ico" style="width:20px;height:20px;"></i>
                </div>
                <div>
                  <div style="font-size: 1rem; font-weight: 800;">Central Group HQ — Consolidated Overview</div>
                  <div style="font-size: 0.78rem; color: #64748b; margin-top: 2px;">
                    ${esc(groupProfile.shortName || 'TGCIS')} &bull; ${esc(groupProfile.trust)}
                  </div>
                </div>
              </div>
              ${activeId === 'all' ? '<span class="badge badge-info">Active Console</span>' : '<button class="btn btn-secondary btn-sm" style="pointer-events:none;">Switch to Central</button>'}
            </div>
            <div style="font-size: 0.78rem; color: #64748b; margin-top: 10px; padding-top: 8px; border-top: 1px solid #e2e8f0;">
              Access group consolidated KPIs, cross-school analytics, centralized audit trail, and all branch directories.
            </div>
          </div>

          <!-- Sub-Managements / Schools List -->
          <div>
            <div style="font-size: 0.82rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 10px;">
              Campuses (Member Campuses)
            </div>
            <div style="display: grid; grid-template-columns: 1fr; gap: 10px;">
              ${schools.map(s => {
                const isSelected = activeId === s.id;
                return `
                  <div class="switcher-school-card" data-id="${esc(s.id)}" style="background: ${isSelected ? '#ddebf5' : '#ffffff'}; border: 2px solid ${isSelected ? '#1A659F' : '#e2e8f0'}; border-radius: 12px; padding: 14px; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 12px; transition: all 0.2s ease;">
                    <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
                      <div style="width: 38px; height: 38px; border-radius: 10px; background: ${s.themeColor ? s.themeColor + '18' : '#f1f5f9'}; color: ${s.themeColor || '#1A659F'}; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 0.88rem; flex-shrink: 0;">
                        ${esc(s.logoBadge || s.code?.substring(0, 3) || 'SCH')}
                      </div>
                      <div style="min-width: 0;">
                        <div style="font-weight: 800; font-size: 0.95rem; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                          ${esc(s.name)}
                        </div>
                        <div style="font-size: 0.75rem; color: #64748b;">
                          Code: <span class="font-mono" style="font-weight: 700;">${esc(s.code)}</span> &bull; Head: ${esc(s.principal || 'BASITH ADANY')}
                        </div>
                      </div>
                    </div>
                    ${isSelected ? '<span class="badge badge-success">Selected Branch</span>' : '<button class="btn btn-secondary btn-sm" style="pointer-events:none;">Switch</button>'}
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" id="switcher-close">Close</button>
        <button class="btn btn-primary" id="switcher-register-new"><i data-lucide="plus-circle"></i> Register New School</button>
      `
    });

    document.getElementById('switcher-close')?.addEventListener('click', () => UIComponents.closeModal());
    document.getElementById('switcher-register-new')?.addEventListener('click', () => {
      UIComponents.closeModal();
      window.location.hash = '#/institution';
      setTimeout(() => {
        InstitutionModule.openSchoolModal(null, document.getElementById('app-viewport'));
      }, 250);
    });

    const handleSelect = (schId) => {
      const switched = institutionService.setActiveSchoolId(schId);
      UIComponents.showToast(`Switched operating context to ${switched.name}!`, 'success');
      UIComponents.closeModal();
      this.renderBranchSwitcher();
      this.handleRoute();
    };

    document.querySelectorAll('.switcher-hq-card, .switcher-school-card').forEach(card => {
      card.addEventListener('click', () => {
        handleSelect(card.dataset.id);
      });
    });

    UIComponents.refreshIcons();
  }

  renderViewAsBanner() {
    const banner = document.getElementById('view-as-user-banner');
    if (!banner) return;
    if (!authService.isViewingAsUser()) {
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }
    const pv = authService.getCurrentUser() || {};
    const actual = authService.getActualUser ? (authService.getActualUser() || {}) : {};
    const pvSchool = institutionService.getActiveSchool ? institutionService.getActiveSchool() : null;
    const pvCampus = pvSchool ? (pvSchool.code || pvSchool.shortName || '') : '';
    banner.style.display = 'flex';
    banner.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:8px 18px; background:linear-gradient(90deg, #0f172a 0%, #1A659F 100%); color:#f8fafc; font-size:0.82rem; font-weight:600; border-bottom:2px solid #38bdf8; z-index:45; position:sticky; top:0;';
    banner.innerHTML = `
      <div style="display:flex; align-items:center; gap:9px; min-width:0;">
        <span style="display:inline-flex; align-items:center; justify-content:center; width:24px; height:24px; border-radius:7px; background:rgba(56,189,248,0.22); color:#bae6fd; flex-shrink:0;">
          <i data-lucide="eye" style="width:14px; height:14px;"></i>
        </span>
        <span style="overflow:hidden; text-overflow:ellipsis;">
          Viewing as: <strong style="color:#fff;">${esc(pv.name || pv.email || 'User')}</strong>
          <span style="display:inline-block; margin-left:6px; padding:1px 8px; border-radius:999px; background:rgba(255,255,255,0.16); color:#e0f2fe; font-size:0.72rem; text-transform:uppercase; letter-spacing:0.03em;">${esc(String(pv.role || 'user').replace(/_/g, ' '))}</span>
          ${pvCampus ? `<span style="display:inline-block; margin-left:6px; padding:1px 8px; border-radius:999px; background:rgba(56,189,248,0.2); color:#bae6fd; font-size:0.7rem;">${esc(pvCampus)}</span>` : ''}
          <span style="opacity:0.78; margin-left:8px; font-weight:500;">(Signed in as ${esc(actual.name || actual.email || 'Admin')})</span>
        </span>
      </div>
      <button type="button" id="btn-exit-view-as" style="display:inline-flex; align-items:center; gap:6px; padding:5px 12px; border-radius:8px; border:1px solid rgba(186,230,253,0.5); background:rgba(255,255,255,0.14); color:#fff; font-weight:700; font-size:0.78rem; cursor:pointer; white-space:nowrap;">
        <i data-lucide="log-out" style="width:13px; height:13px;"></i>
        Exit View
      </button>
    `;
    banner.querySelector('#btn-exit-view-as')?.addEventListener('click', () => {
      authService.stopViewAsUser();
      UIComponents.showToast('Returned to your Admin account view.', 'info');
    });
    UIComponents.refreshIcons();
  }

  syncUserIdentityUI() {
    const u = authService.getCurrentUser() || {};
    const nameEl = document.getElementById('user-mini-name');
    const roleEl = document.getElementById('user-mini-role');
    const avEl = document.getElementById('user-mini-avatar');
    const topAv = document.querySelector('#topbar-user-avatar img');
    if (nameEl) nameEl.textContent = u.name || 'TGCIS Authorized';
    if (roleEl) roleEl.textContent = u.isSuperAdmin ? 'Super Admin' : (u.title || u.role || '');
    if (avEl) avEl.src = u.avatar || DEFAULT_AVATAR;
    if (topAv) topAv.src = u.avatar || DEFAULT_AVATAR;
  }

  bindGlobalEvents() {
    window.addEventListener('tgcis_view_as_changed', () => {
      institutionService.syncConfigWithActiveSchool();
      const brandH2 = document.querySelector('#sidebar-brand-box h2');
      const brandP = document.querySelector('#sidebar-brand-box p');
      const isCentralNow = institutionService.isCentralManagementMode();
      const currentSchool = institutionService.getActiveSchool();
      if (brandH2) {
        const newTitle = isCentralNow ? 'TGCIS' : (currentSchool.shortName || currentSchool.name);
        brandH2.innerText = newTitle;
        brandH2.title = newTitle;
      }
      if (brandP) {
        const newSub = isCentralNow ? 'Central ERP' : (currentSchool.code ? `Campus ERP • ${currentSchool.code}` : 'Campus ERP');
        brandP.innerText = newSub;
        brandP.title = newSub;
      }
      this.renderViewAsBanner();
      this.syncUserIdentityUI();
      this.renderBranchSwitcher();
      this.populateSidebarNav();
      const curMod = (window.location.hash || '#/dashboard').replace(/^#\/?/, '').split(/[/?]/)[0] || 'dashboard';
      if (curMod === 'dashboard') {
        this.handleRoute();
      } else {
        window.location.hash = '#/dashboard';
      }
    });

    window.addEventListener('tms_school_switched', () => {
      this.renderBranchSwitcher();
      const brandH2 = document.querySelector('#sidebar-brand-box h2');
      const brandP = document.querySelector('#sidebar-brand-box p');
      const isCentralNow = institutionService.isCentralManagementMode();
      const currentSchool = institutionService.getActiveSchool();
      const newTitle = isCentralNow ? 'TGCIS' : (currentSchool.shortName || currentSchool.name);
      const newSub = isCentralNow ? 'Central ERP' : (currentSchool.code ? `Campus ERP • ${currentSchool.code}` : 'Campus ERP');
      if (brandH2) {
        brandH2.innerText = newTitle;
        brandH2.title = newTitle;
      }
      if (brandP) {
        brandP.innerText = newSub;
        brandP.title = newSub;
      }
      this.populateSidebarNav();
      this.handleRoute();
    });

    window.addEventListener('tms_session_changed', (e) => {
      const sess = e?.detail?.session;
      if (sess) {
        TMS_CONFIG.academic.currentYear = sess;
        const topbarText = document.getElementById('topbar-active-session-text');
        if (topbarText) {
          topbarText.innerText = `Session ${sess} Active`;
        }
      }
    });

    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const mobileHeaderBtn = document.getElementById('mobile-header-menu-btn');

    // Desktop sidebar toggle
    const collapseBtn = document.getElementById('sidebar-collapse-btn');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', () => this.toggleDesktopSidebar());
    }

    // Mobile header menu button to toggle sidebar
    if (mobileHeaderBtn && sidebar && backdrop) {
      mobileHeaderBtn.addEventListener('click', () => {
        sidebar.classList.toggle('open');
        backdrop.classList.toggle('active');
      });
    }

    // Ctrl+B shortcut to toggle sidebar
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (activeTag !== 'input' && activeTag !== 'textarea') {
          e.preventDefault();
          this.toggleDesktopSidebar();
        }
      }
    });

    if (sidebar && backdrop) {
      backdrop.addEventListener('click', () => {
        sidebar.classList.remove('open');
        backdrop.classList.remove('active');
      });
    }

    const logoutBtn = document.getElementById('btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        const confirmed = await UIComponents.confirm({
          title: 'Sign Out of TGCIS ERP?',
          message: 'Are you sure you want to end your current session? You will be safely signed out of Thaiba College of Integrated Studies Campus Gateway.',
          confirmText: 'Sign Out',
          cancelText: 'Stay Signed In',
          type: 'danger',
          icon: 'log-out'
        });
        if (confirmed) {
          authService.logout();
        }
      });
    }

    const miniCard = document.getElementById('user-mini-card');
    if (miniCard) {
      miniCard.addEventListener('click', () => this.openMyProfile());
      miniCard.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.openMyProfile(); }
      });
    }

    // Universal Command Palette (Ctrl + K)
    const searchTrigger = document.getElementById('global-search-trigger');
    const openCommandPalette = () => {
      UIComponents.openModal({
        title: 'Universal Command Palette',
        bodyHtml: `
          <div style="margin-bottom: 12px; position: relative;">
            <input type="text" class="form-input" id="cmd-palette-input" placeholder="Search students, invoices, staff, or actions (e.g. 'kiosk', 'fees', 'tc')..." autofocus style="font-size: 1rem; padding: 12px 16px; border-radius: 10px; border-color: var(--primary);">
          </div>

          <div id="cmd-palette-results" style="max-height: 380px; overflow-y: auto; font-size: 0.85rem; padding-right: 4px;">
            <!-- Rendered by live script -->
          </div>
        `
      });

      const input = document.getElementById('cmd-palette-input');
      const results = document.getElementById('cmd-palette-results');
      if (!input || !results) return;

      const renderQuickActions = () => {
        results.innerHTML = `
          <div style="font-size: 0.74rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 8px; letter-spacing: 0.5px;">
            Institutional Quick Actions &amp; Navigation:
          </div>
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 8px;">
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="kiosk" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="scan" style="color: #1A659F;"></i>
              <div><strong>Launch QR Kiosk</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Attendance Terminal</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="challan" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="layers" style="color: #2563eb;"></i>
              <div><strong>3-Part Fee Challan</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Print Bank Slips</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="timetable" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="calendar-days" style="color: #f59e0b;"></i>
              <div><strong>Class Timetable</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Weekly Period Matrix</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="tc" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="file-check" style="color: #991b1b;"></i>
              <div><strong>Transfer Certificate</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Issue Official TC</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="reports" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="award" style="color: #1A659F;"></i>
              <div><strong>Exam Gradebook</strong><div style="font-size: 0.7rem; color: var(--text-muted);">CBSE Progress Reports</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="id-cards" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="contact-2" style="color: #1A659F;"></i>
              <div><strong>ID Cards Studio</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Batch A4 Badges</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="homework" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="book-check" style="color: #2563eb;"></i>
              <div><strong>Homework Diary</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Daily Tasks &amp; Broadcast</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="calendar" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="calendar" style="color: #9333ea;"></i>
              <div><strong>Academic Calendar</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Holidays &amp; .ics Sync</div></div>
            </button>
            <button class="btn btn-secondary btn-sm cmd-action-btn" data-action="backup" style="justify-content: flex-start; padding: 10px; text-align: left;">
              <i data-lucide="database" style="color: #6366f1;"></i>
              <div><strong>Data Backup</strong><div style="font-size: 0.7rem; color: var(--text-muted);">Download Full JSON</div></div>
            </button>
          </div>
        `;
        UIComponents.refreshIcons();

        results.querySelectorAll('.cmd-action-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const act = btn.dataset.action;
            UIComponents.closeModal();
            if (act === 'kiosk') {
              window.location.hash = '#/attendance';
              setTimeout(() => document.getElementById('btn-qr-scanner')?.click(), 250);
            } else if (act === 'challan') {
              window.location.hash = '#/finance';
              setTimeout(() => document.getElementById('btn-generate-challan')?.click(), 250);
            } else if (act === 'timetable') {
              window.location.hash = '#/timetable';
            } else if (act === 'tc') {
              window.location.hash = '#/certificates';
              setTimeout(() => document.getElementById('btn-new-tc')?.click(), 250);
            } else if (act === 'id-cards') {
              window.location.hash = '#/id-cards';
            } else if (act === 'homework') {
              window.location.hash = '#/homework';
            } else if (act === 'calendar') {
              window.location.hash = '#/calendar';
            } else if (act === 'reports') {
              window.location.hash = '#/examinations';
            } else if (act === 'backup') {
              window.location.hash = '#/administration';
              setTimeout(() => document.querySelector('[data-tab="backup"]')?.click(), 300);
            }
          });
        });
      };

      renderQuickActions();

      let debounceTimer;
      input.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(async () => {
          const q = input.value.trim().toLowerCase();
          if (!q) {
            renderQuickActions();
            return;
          }

          results.innerHTML = `<div style="text-align:center; padding:16px; color:var(--text-muted); font-size:0.85rem;"><i data-lucide="loader" class="animate-spin"></i> Searching...</div>`;
          UIComponents.refreshIcons();

          const [students, invoices, staff] = await Promise.all([
            dbService.select('students'),
            dbService.select('invoices'),
            dbService.select('staff_directory')
          ]);

          const matchedStudents = students.filter(s => 
            (s.fullName || '').toLowerCase().includes(q) || 
            (s.admissionNo || '').toLowerCase().includes(q) ||
            (s.grade || '').toLowerCase().includes(q)
          ).slice(0, 5);

          const matchedInvoices = invoices.filter(i => 
            (i.invoiceNo || '').toLowerCase().includes(q) || 
            (i.studentName || '').toLowerCase().includes(q)
          ).slice(0, 5);

          const matchedStaff = staff.filter(st => 
            (st.name || '').toLowerCase().includes(q) || 
            (st.designation || '').toLowerCase().includes(q)
          ).slice(0, 4);

          let html = '';

          if (matchedStudents.length) {
            html += `<div style="font-weight: 700; color: #1A659F; font-size: 0.78rem; text-transform: uppercase; margin: 8px 0 4px;">Students (${matchedStudents.length}):</div>`;
            matchedStudents.forEach(s => {
              html += `
                <div style="display:flex; justify-content:space-between; align-items:center; padding: 8px 10px; border-bottom: 1px solid var(--border-color); background: var(--bg-subtle, #f8fafc); border-radius: 6px; margin-bottom: 4px;">
                  <div>
                    <strong>${esc(s.fullName)}</strong>
                    <span style="color: var(--text-muted); font-size: 0.75rem; margin-left: 6px;">(${esc(s.admissionNo)} • ${esc(s.grade)})</span>
                  </div>
                  <div style="display: flex; gap: 4px;">
                    <button class="btn btn-secondary btn-sm cmd-wa-student" data-phone="${esc(s.phone || s.parentPhone || '')}" data-name="${esc(s.fullName)}" title="WhatsApp Contact" style="padding: 2px 6px; color: #1A659F;">
                      <i data-lucide="message-circle" style="width: 13px; height: 13px;"></i>
                    </button>
                    <button class="btn btn-secondary btn-sm cmd-view-student" data-id="${esc(s.id)}" style="padding: 2px 8px; font-size: 0.72rem;">View Profile</button>
                  </div>
                </div>
              `;
            });
          }

          if (matchedInvoices.length) {
            html += `<div style="font-weight: 700; color: #2563eb; font-size: 0.78rem; text-transform: uppercase; margin: 12px 0 4px;">Fee Invoices (${matchedInvoices.length}):</div>`;
            matchedInvoices.forEach(inv => {
              html += `
                <div style="display:flex; justify-content:space-between; align-items:center; padding: 8px 10px; border-bottom: 1px solid var(--border-color); background: var(--bg-subtle, #f8fafc); border-radius: 6px; margin-bottom: 4px;">
                  <div>
                    <span class="font-mono" style="font-weight: 700;">${esc(inv.invoiceNo)}</span>
                    <span style="margin-left: 6px;">${esc(inv.studentName)}</span>
                    <span style="color: ${inv.balance > 0 ? '#ef4444' : '#1A659F'}; font-weight: 700; margin-left: 6px;">(₹ ${(inv.balance || inv.amount || 0).toLocaleString()})</span>
                  </div>
                  <div style="display: flex; gap: 4px;">
                    ${inv.balance > 0 ? `
                      <button class="btn btn-secondary btn-sm cmd-wa-invoice" data-name="${esc(inv.studentName)}" data-inv="${esc(inv.invoiceNo)}" data-bal="${esc(inv.balance)}" data-due="${esc(inv.dueDate || '')}" title="WhatsApp Reminder" style="padding: 2px 6px; color: #1A659F;">
                        <i data-lucide="message-circle" style="width: 13px; height: 13px;"></i>
                      </button>
                    ` : ''}
                    <button class="btn btn-secondary btn-sm cmd-view-finance" style="padding: 2px 8px; font-size: 0.72rem;">Ledger</button>
                  </div>
                </div>
              `;
            });
          }

          if (matchedStaff.length) {
            html += `<div style="font-weight: 700; color: #6366f1; font-size: 0.78rem; text-transform: uppercase; margin: 12px 0 4px;">Faculty &amp; Staff (${matchedStaff.length}):</div>`;
            matchedStaff.forEach(st => {
              html += `
                <div style="display:flex; justify-content:space-between; align-items:center; padding: 8px 10px; border-bottom: 1px solid var(--border-color); background: var(--bg-subtle, #f8fafc); border-radius: 6px; margin-bottom: 4px;">
                  <div>
                    <strong>${esc(st.name)}</strong>
                    <span style="color: var(--text-muted); font-size: 0.75rem; margin-left: 6px;">(${esc(st.designation || 'Faculty')})</span>
                  </div>
                </div>
              `;
            });
          }

          if (!html) {
            html = `<p style="color: var(--text-muted); text-align: center; padding: 24px;">No records found matching "${esc(q)}".</p>`;
          }

          results.innerHTML = html;
          UIComponents.refreshIcons();

          results.querySelectorAll('.cmd-view-student').forEach(b => {
            b.addEventListener('click', () => {
              UIComponents.closeModal();
              window.location.hash = '#/students';
            });
          });

          results.querySelectorAll('.cmd-view-finance').forEach(b => {
            b.addEventListener('click', () => {
              UIComponents.closeModal();
              window.location.hash = '#/finance';
            });
          });

          results.querySelectorAll('.cmd-wa-student').forEach(b => {
            b.addEventListener('click', () => {
              const phone = b.dataset.phone;
              const name = b.dataset.name;
              WhatsAppService.openChat(phone, `*${TMS_CONFIG.institution.name}*\nDear Parent of ${name},\nGreetings from the school administration.`);
            });
          });

          results.querySelectorAll('.cmd-wa-invoice').forEach(b => {
            b.addEventListener('click', () => {
              WhatsAppService.sendFeeReminder({
                studentName: b.dataset.name,
                invoiceNo: b.dataset.inv,
                balance: parseFloat(b.dataset.bal) || 0,
                dueDate: b.dataset.due
              });
            });
          });
        }, 150);
      });
    };

    if (searchTrigger) searchTrigger.addEventListener('click', openCommandPalette);
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCommandPalette();
      }
    });
  }
  /** Institutional User Profile & Staff Onboarding modal */
  async openMyProfile(opts = {}) {
    const isFirstLogin = opts.isFirstLogin === true;
    const user = authService.currentUser || {};
    let pendingAvatar = null;

    // Load onboarding configuration and staff metadata
    const config = await OnboardingService.getConfig();
    const staffMeta = await OnboardingService.getStaffMeta(user.id);
    const eligibility = await OnboardingService.checkEditEligibility(user);

    // Identity and Display Attributes
    const isSuperAdmin = eligibility.isSuperAdmin;
    const roleDisplayName = user.title || (user.role ? (user.role.charAt(0).toUpperCase() + user.role.slice(1).replace(/_/g, ' ')) : 'Staff Member');
    const authorityBadge = (user.role || 'STAFF').toUpperCase().replace(/_/g, ' ');
    const tgiIdRaw = staffMeta.tgiId || user.staffId || '';
    const staffIdDisplay = tgiIdRaw ? (tgiIdRaw.startsWith('TMS') ? tgiIdRaw : `TMS-${tgiIdRaw.replace(/^TGI-?/i, '')}`) : '';
    const staffIdBadgeText = staffIdDisplay || 'Staff ID: Pending';

    // Phone parsing (extract last 10 digits and format 5-5)
    const rawPhoneDigits = (user.phone || staffMeta.phone || '').replace(/\D/g, '').slice(-10);
    const initialPhoneFormatted = OnboardingService.formatPhone55(rawPhoneDigits);

    // Blood group
    const initialBloodGroup = staffMeta.bloodGroup || '';
    const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

    // Questions configured by School Admin (fix any placeholder typos)
    const questions = (config.questions || []).map(q => {
      let ph = q.placeholder || '';
      ph = ph.replace(/Englisl/gi, 'English');
      return { ...q, placeholder: ph };
    });
    const answers = staffMeta.answers || {};

    const canEdit = eligibility.isEligible;

    const bodyHtml = `
      <div class="inst-profile-modal-body">
        ${isFirstLogin ? `
        <div class="inst-first-login-banner">
          <div class="inst-first-login-icon">
            <i data-lucide="shield-check"></i>
          </div>
          <div>
            <div class="inst-first-login-title">Initial Staff Onboarding &amp; Profile Setup</div>
            <div class="inst-first-login-desc">
              Welcome to <strong>THAIBA COLLEGE OF INTEGRATED STUDIES</strong>. Please review and complete your institutional credentials. You have a <strong>${eligibility.daysRemaining}-day edit window</strong> from your initial login to update profile data.
            </div>
          </div>
        </div>
        ` : ''}

        <!-- Top Executive Identity Hero Card -->
        <div class="inst-profile-hero-card">
          <div class="inst-avatar-wrapper">
            <img id="pf-avatar" class="inst-avatar-img" src="${esc(user.avatar || DEFAULT_AVATAR)}" alt="Staff Avatar">
            ${canEdit ? `
            <label for="pf-avatar-file" class="inst-avatar-camera-btn" title="Change Profile Photograph">
              <i data-lucide="camera"></i>
            </label>
            <input type="file" id="pf-avatar-file" accept="image/*" style="display:none;">
            ` : ''}
          </div>
          <div class="inst-hero-details">
            <div class="inst-hero-header-row">
              <h3 class="inst-hero-name">${esc(user.name || 'Staff Member')}</h3>
              <div class="inst-hero-badges">
                <span class="inst-badge-role"><i data-lucide="shield-check"></i> ${esc(authorityBadge)}</span>
                <span class="inst-badge-id font-mono">${esc(staffIdBadgeText)}</span>
              </div>
            </div>
            <div class="inst-hero-email">
              <i data-lucide="mail"></i>
              <span>${esc(user.email || '—')}</span>
            </div>
            <div class="inst-hero-affiliation">
              <span class="inst-org-pill"><i data-lucide="school"></i> THAIBA COLLEGE OF INTEGRATED STUDIES • Enterprise Campus Core</span>
            </div>
          </div>
        </div>

        <!-- Section 1: Core Institutional Credentials -->
        <div class="inst-section-divider">
          <div class="inst-section-title">
            <i data-lucide="user"></i>
            <span>Institutional Credentials &amp; Identity</span>
          </div>
          <div class="inst-section-line"></div>
        </div>

        <div class="inst-form-grid">
          <!-- 1. Full Name -->
          <div class="form-group inst-field-group">
            <label class="form-label inst-label" for="pf-name">Full Name <span class="req-star">*</span></label>
            <input class="form-input inst-input" id="pf-name" value="${esc(user.name || '')}" placeholder="Enter your full name" ${canEdit ? '' : 'disabled'}>
          </div>

          <!-- 2. Institutional Role (Read-only as assigned by Super Admin) -->
          <div class="form-group inst-field-group">
            <label class="form-label inst-label">Institutional Role <span class="req-star">*</span></label>
            <div class="inst-readonly-box" title="${esc(roleDisplayName)}">
              <i data-lucide="shield" class="inst-field-icon"></i>
              <span class="inst-readonly-val">${esc(roleDisplayName)}</span>
              <span class="inst-readonly-badge">Assigned by Admin</span>
            </div>
            <div class="inst-help-text">Read-only role managed by Administration</div>
          </div>

          <!-- 3. Institutional Staff ID (Read-only as allocated by School Admin) -->
          <div class="form-group inst-field-group">
            <label class="form-label inst-label">Institutional Staff ID</label>
            <div class="inst-input-addon-wrap">
              <span class="inst-addon-label font-mono">TMS</span>
              <input type="text" id="pf-tgi-display" class="form-input inst-addon-field font-mono" value="${esc(staffIdDisplay ? staffIdDisplay.replace(/^TMS-?/i, '') : '')}" placeholder="${staffIdDisplay ? '' : 'Pending assignment by School Admin'}" readonly>
              <span class="inst-field-lock" title="Allocated by Admin"><i data-lucide="lock"></i></span>
            </div>
            <div class="inst-help-text">Official staff identification number</div>
          </div>

          <!-- 4. Phone Number (Auto-formatted 5-5 digits with fixed +91) -->
          <div class="form-group inst-field-group">
            <label class="form-label inst-label" for="pf-phone">Phone Number <span class="req-star">*</span></label>
            <div class="inst-input-addon-wrap">
              <span class="inst-addon-flag">🇮🇳 +91</span>
              <input type="tel" id="pf-phone" class="form-input inst-addon-field font-mono" maxlength="11" placeholder="98470 55667" value="${esc(initialPhoneFormatted)}" ${canEdit ? '' : 'disabled'}>
            </div>
            <div class="inst-help-text">Standard 10-digit mobile (formatted 5–5)</div>
          </div>

          <!-- 5. Blood Group -->
          <div class="form-group inst-field-group">
            <label class="form-label inst-label" for="pf-blood-group">Blood Group <span class="req-star">*</span></label>
            <select class="form-select inst-select" id="pf-blood-group" ${canEdit ? '' : 'disabled'}>
              <option value="">— Select Blood Group —</option>
              ${bloodGroups.map(bg => `<option value="${bg}" ${initialBloodGroup === bg ? 'selected' : ''}>${bg}</option>`).join('')}
            </select>
            <div class="inst-help-text">For campus medical emergency register</div>
          </div>

          <!-- 6. Department / Wing (Read-only) -->
          <div class="form-group inst-field-group">
            <label class="form-label inst-label">Department / Wing</label>
            <div class="inst-readonly-box">
              <i data-lucide="building-2" class="inst-field-icon"></i>
              <span class="inst-readonly-val">${esc(user.department || 'Campus Operations & Faculty')}</span>
            </div>
            <div class="inst-help-text">Institutional wing or faculty department</div>
          </div>
        </div>

        <!-- Section 2: Dynamic Admin-Configured Onboarding Questions -->
        ${questions.length > 0 ? `
        <div class="inst-section-divider">
          <div class="inst-section-title">
            <i data-lucide="file-badge"></i>
            <span>Professional &amp; Onboarding Details</span>
          </div>
          <div class="inst-section-line"></div>
        </div>

        <div class="inst-form-grid">
          ${questions.map((q) => {
            const val = answers[q.id] || '';
            const isReq = q.required === true;
            const reqAsterisk = isReq ? '<span class="req-star">*</span>' : '';
            let inputHtml = '';
            if (q.type === 'textarea') {
              inputHtml = `<textarea class="form-input inst-textarea pf-question-inp" data-qid="${esc(q.id)}" data-req="${isReq}" rows="2" placeholder="${esc(q.placeholder || '')}" ${canEdit ? '' : 'disabled'}>${esc(val)}</textarea>`;
            } else if (q.type === 'select') {
              const opts = Array.isArray(q.options) ? q.options : (q.options ? q.options.split(',').map(s => s.trim()) : []);
              inputHtml = `
                <select class="form-select inst-select pf-question-inp" data-qid="${esc(q.id)}" data-req="${isReq}" ${canEdit ? '' : 'disabled'}>
                  <option value="">— Select ${esc(q.label)} —</option>
                  ${opts.map(o => `<option value="${esc(o)}" ${val === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
                </select>
              `;
            } else {
              inputHtml = `<input type="${esc(q.type || 'text')}" class="form-input inst-input pf-question-inp" data-qid="${esc(q.id)}" data-req="${isReq}" value="${esc(val)}" placeholder="${esc(q.placeholder || '')}" ${canEdit ? '' : 'disabled'}>`;
            }
            return `
              <div class="form-group inst-field-group ${q.type === 'textarea' ? 'full-width' : ''}">
                <label class="form-label inst-label">${esc(q.label)} ${reqAsterisk}</label>
                ${inputHtml}
                ${q.subtext ? `<div class="inst-help-text">${esc(q.subtext)}</div>` : ''}
              </div>
            `;
          }).join('')}
        </div>
        ` : ''}

        <!-- Section 3: Verification & Governance Dashboard -->
        <div class="inst-credential-grid">
          <div class="inst-cred-item">
            <span class="inst-cred-label"><i data-lucide="mail"></i> Registered Email</span>
            <span class="inst-cred-val font-mono">${esc(user.email || '—')}</span>
          </div>
          <div class="inst-cred-item">
            <span class="inst-cred-label"><i data-lucide="shield"></i> Authority Level</span>
            <span class="inst-cred-val">${esc(authorityBadge)}</span>
          </div>
          <div class="inst-cred-item">
            <span class="inst-cred-label"><i data-lucide="check-circle-2"></i> Account Status</span>
            <span class="inst-cred-badge badge-active"><span class="badge-dot"></span> Approved &amp; Active</span>
          </div>
          <div class="inst-cred-item">
            <span class="inst-cred-label"><i data-lucide="database"></i> System Verification</span>
            <span class="inst-cred-badge badge-verified"><i data-lucide="check"></i> Verified</span>
          </div>
        </div>

        <!-- Section 4: Grace Period / Editing Policy Banner -->
        ${isSuperAdmin ? `
        <div class="inst-notice-card notice-admin">
          <i data-lucide="shield-check" class="notice-icon"></i>
          <div>
            <strong>Super Administrator Authority:</strong> Permanent editing, access governance, and profile management permissions active.
          </div>
        </div>
        ` : canEdit ? `
        <div class="inst-notice-card notice-active">
          <i data-lucide="clock" class="notice-icon"></i>
          <div>
            <strong>Profile Edit Window Active:</strong> You have <strong>${eligibility.daysRemaining} days remaining</strong> (until ${esc(eligibility.formattedDeadline)}) to review and complete your details.
          </div>
        </div>
        ` : `
        <div class="inst-notice-card notice-locked">
          <i data-lucide="lock" class="notice-icon"></i>
          <div>
            <strong>Profile Locked:</strong> The self-editing grace window from your initial login has ended. To update details, please contact School Administration.
          </div>
        </div>
        `}

        <!-- Validation Warning Banner -->
        <div id="pf-validation-warning" class="inst-warning-banner" style="display:none;">
          <i data-lucide="alert-circle" class="warning-icon"></i>
          <span id="pf-validation-text"></span>
        </div>

        <!-- Section 5: Account Security & Password Drawer -->
        <div class="inst-password-section">
          <button type="button" class="btn btn-secondary btn-sm inst-pw-toggle-btn" id="pf-toggle-pw">
            <i data-lucide="key-round"></i>
            <span>Change Account Password</span>
            <i data-lucide="chevron-down" class="toggle-arrow"></i>
          </button>
          <div id="pf-pw-drawer" class="inst-pw-drawer" style="display:none;">
            <div class="inst-pw-drawer-inner">
              <input type="password" class="form-input inst-input" id="pf-new-password" placeholder="Enter new password (min 6 characters)">
              <button class="btn btn-primary" id="pf-change-password">
                <i data-lucide="check"></i>
                <span>Update Password</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const footerHtml = `
      <div class="inst-modal-footer-wrap">
        <button class="btn btn-secondary inst-btn-cancel" id="pf-cancel">Cancel</button>
        <button class="btn btn-primary inst-btn-save" id="pf-save" ${canEdit ? '' : 'disabled'}>
          <i data-lucide="save"></i>
          <span>Save Institutional Profile</span>
        </button>
      </div>
    `;

    UIComponents.openModal({ 
      title: '<div style="display:flex;align-items:center;gap:10px;"><i data-lucide="user-cog" style="color:#1A659F;width:22px;height:22px;"></i><span>Institutional User Profile</span></div>', 
      bodyHtml, 
      footerHtml, 
      maxWidth: '740px' 
    });

    // Handle Phone Auto-formatting (5-5 digits)
    const phoneInp = document.getElementById('pf-phone');
    if (phoneInp) {
      phoneInp.addEventListener('input', (e) => {
        const raw = e.target.value.replace(/\D/g, '').slice(0, 10);
        e.target.value = OnboardingService.formatPhone55(raw);
        validateInputs();
      });
    }

    // Toggle Password Drawer
    const togglePwBtn = document.getElementById('pf-toggle-pw');
    const pwDrawer = document.getElementById('pf-pw-drawer');
    if (togglePwBtn && pwDrawer) {
      togglePwBtn.addEventListener('click', () => {
        const isHidden = pwDrawer.style.display === 'none';
        pwDrawer.style.display = isHidden ? 'block' : 'none';
        const arr = togglePwBtn.querySelector('.toggle-arrow');
        if (arr) arr.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
      });
    }

    // Live Validation Function
    const validateInputs = () => {
      const nameVal = (document.getElementById('pf-name')?.value || '').trim();
      const rawPhone = (document.getElementById('pf-phone')?.value || '').replace(/\D/g, '');
      const bloodGroupVal = document.getElementById('pf-blood-group')?.value || '';

      const missing = [];
      if (!nameVal) missing.push('Full Name');
      if (rawPhone.length < 10) missing.push(`10–digit Phone (${rawPhone.length}/10)`);
      if (!bloodGroupVal) missing.push('Blood Group');

      // Check required dynamic questions
      document.querySelectorAll('.pf-question-inp').forEach((inp) => {
        if (inp.dataset.req === 'true' && !inp.value.trim()) {
          const label = inp.closest('.form-group')?.querySelector('.form-label')?.innerText?.replace('*', '').trim() || 'Required Onboarding Question';
          if (!missing.includes(label)) missing.push(label);
        }
      });

      const warningBanner = document.getElementById('pf-validation-warning');
      const warningText = document.getElementById('pf-validation-text');
      const saveBtn = document.getElementById('pf-save');

      if (missing.length > 0) {
        if (warningBanner && warningText) {
          warningBanner.style.display = 'flex';
          warningText.innerHTML = `Please complete required fields before saving: <strong>${esc(missing.join(', '))}</strong>`;
        }
        if (saveBtn && canEdit) saveBtn.disabled = true;
        return false;
      } else {
        if (warningBanner) warningBanner.style.display = 'none';
        if (saveBtn && canEdit) saveBtn.disabled = false;
        return true;
      }
    };

    // Attach validation listeners
    document.getElementById('pf-name')?.addEventListener('input', validateInputs);
    document.getElementById('pf-blood-group')?.addEventListener('change', validateInputs);
    document.querySelectorAll('.pf-question-inp').forEach((inp) => {
      inp.addEventListener('input', validateInputs);
      inp.addEventListener('change', validateInputs);
    });

    // Run initial validation check
    validateInputs();

    // Photo file change handler
    const fileInp = document.getElementById('pf-avatar-file');
    if (fileInp) {
      fileInp.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        // Instant local preview
        const reader = new FileReader();
        reader.onload = (re) => {
          const dataUrl = re.target.result;
          pendingAvatar = dataUrl;
          const img = document.getElementById('pf-avatar');
          if (img) img.src = dataUrl;
        };
        reader.readAsDataURL(file);

        // Upload to Supabase Storage
        try {
          const path = `users/${user.id}-${Date.now()}-${admissionService.sanitizeFileName(file.name)}`;
          const res = await admissionService.uploadFile('avatars', path, file);
          if (!res.error) {
            const publicUrl = admissionService.getPublicUrl('avatars', res.path);
            if (publicUrl) pendingAvatar = publicUrl;
          }
        } catch (err) {
          console.warn('Storage upload notice:', err.message);
        }

        UIComponents.showToast('Profile photo ready — remember to save profile.', 'success');
      });
    }

    // Cancel modal
    document.getElementById('pf-cancel')?.addEventListener('click', () => UIComponents.closeModal());

    // Password Update Handler
    document.getElementById('pf-change-password')?.addEventListener('click', async () => {
      const pw = (document.getElementById('pf-new-password')?.value || '').trim();
      if (!pw || pw.length < 6) {
        UIComponents.showToast('Password must be at least 6 characters.', 'warning');
        return;
      }
      const r = await authService.changePassword(pw);
      if (r.success) {
        document.getElementById('pf-new-password').value = '';
        if (pwDrawer) pwDrawer.style.display = 'none';
        UIComponents.showToast('Password updated successfully.', 'success');
      } else {
        UIComponents.showToast(`Could not update password: ${r.error}`, 'danger');
      }
    });

    // Save Institutional Profile
    document.getElementById('pf-save')?.addEventListener('click', async () => {
      if (!canEdit) {
        UIComponents.showToast('Profile editing period has expired. Please contact school administration.', 'warning');
        return;
      }

      if (!validateInputs()) {
        UIComponents.showToast('Please complete all required fields.', 'warning');
        return;
      }

      const avatarToSave = pendingAvatar || user.avatar || DEFAULT_AVATAR;
      const rawPhone = (document.getElementById('pf-phone')?.value || '').replace(/\D/g, '').slice(-10);
      const formattedPhone = rawPhone ? `+91 ${rawPhone}` : '';
      const nameVal = (document.getElementById('pf-name')?.value || '').trim();
      const bloodGroupVal = document.getElementById('pf-blood-group')?.value || '';

      // Collect answers to dynamic questions
      const questionAnswers = {};
      document.querySelectorAll('.pf-question-inp').forEach((inp) => {
        const qid = inp.dataset.qid;
        if (qid) questionAnswers[qid] = inp.value.trim();
      });

      // 1. Update Core User Profile
      const fields = {
        name: nameVal,
        phone: formattedPhone,
        avatar: avatarToSave
      };

      const r = await authService.updateOwnProfile(fields);
      if (!r.success) {
        UIComponents.showToast(`Could not save profile: ${r.error}`, 'danger');
        return;
      }

      // 2. Save Staff Metadata (Blood Group, Dynamic Answers, Mark Onboarding Complete)
      await OnboardingService.saveStaffMeta(user.id, {
        bloodGroup: bloodGroupVal,
        answers: questionAnswers,
        phone: rawPhone,
        onboardingCompleted: true
      });

      // Update sidebar & topbar representations
      const updated = r.user || fields;
      const nameEl = document.getElementById('user-mini-name');
      const avatarEl = document.getElementById('user-mini-avatar');
      const topbarAvatar = document.getElementById('topbar-user-avatar');
      if (nameEl && updated.name) nameEl.innerText = updated.name;
      if (avatarEl && avatarToSave) avatarEl.src = avatarToSave;
      if (topbarAvatar && avatarToSave) topbarAvatar.src = avatarToSave;

      UIComponents.showToast('Institutional Profile updated successfully!', 'success');
      UIComponents.closeModal();
    });

    UIComponents.refreshIcons();
    // Enhance select inside modal if available
    const modalEl = document.querySelector('.modal-content, .inst-profile-modal-body');
    if (modalEl && typeof UIComponents.enhanceAllSelects === 'function') {
      UIComponents.enhanceAllSelects(modalEl);
    }
  }

    initRouter() {
    window.addEventListener('hashchange', () => this.handleRoute());
    if (!window.location.hash) {
      window.location.hash = '#/dashboard';
    } else {
      this.handleRoute();
    }
  }

  async handleRoute() {
    authService.touchSession().catch(() => {});
    const rawHash = window.location.hash.replace(/^#\/?/, '') || 'dashboard';
    const hash = rawHash;
    const [moduleName] = hash.split('/');
    const viewport = document.getElementById('app-viewport');
    if (!viewport) return;

    const moduleLabels = {
      'dashboard': 'Overview Dashboard',
      'duties': 'My Duties & Tasks',
      'my-work': 'Staff Workspace',
      'admissions-entry': 'Admission Entry',
      'students': 'Student Directory',
      'id-cards': 'ID Cards & Badges',
      'attendance': 'Attendance & Radar',
      'academics': 'Academic & Curriculum',
      'timetable': 'Class Timetables',
      'homework': 'Homework Diary',
      'calendar': 'Academic Calendar',
      'examinations': 'Examinations',
      'certificates': 'Certificates (TC & Merit)',
      'finance': 'Finance & Accounts',
      'pocket-money': 'Pocket Money Ledger',
      'staff': 'Staff & HR',
      'operations': 'Campus Operations',
      'communication': 'Notice & Bulletins',
      'reports': 'School Analytics',
      'institution': 'Campus Facilities',
      'users': 'User Accounts & Permissions',
      'administration': 'School Administration'
    };

    const moduleSubtitles = {
      'dashboard': 'Live institutional operational overview',
      'duties': 'Assigned tasks, duties & exam invigilation',
      'my-work': 'Assigned periods, duties, attendance & tasks',
      'admissions-entry': 'Applications, entrance scoring & intake desk',
      'students': 'Registrations, profiles, edits & exports',
      'id-cards': 'Smart PVC badges, QR & NFC credentials',
      'attendance': 'QR kiosk, NFC tap, Face Vision & register',
      'academics': 'Classes, subjects, syllabus & sessions',
      'timetable': 'Weekly period matrix & room schedules',
      'homework': 'Daily assignments & student follow-ups',
      'calendar': 'Terms, holidays & institutional events',
      'examinations': 'Exam schedules, hall tickets & mark sheets',
      'certificates': 'Transfer certificates & merit awards',
      'finance': 'Fee invoices, collections & ledger',
      'staff': 'Faculty directory, payroll & appointment letters',
      'operations': 'Hostel wings, transport & campus logistics',
      'communication': 'Notices, bulletins & parent broadcasts',
      'reports': 'Analytics, insights & data exports',
      'institution': 'Campuses, facilities & trust governance',
      'users': 'Access governance, roles & permissions',
      'administration': 'Global configuration & central controls'
    };
    const isExamFeeOnlyNav = PermissionEngine.isExamFeeOnlyFinance();
    const currentLabel = (isExamFeeOnlyNav && moduleName === 'examinations')
      ? 'Exam Fee Collection'
      : (moduleLabels[moduleName] || 'Overview Dashboard');
    const currentSub = (isExamFeeOnlyNav && moduleName === 'examinations')
      ? 'Collect, verify & print exam fee receipts'
      : (moduleSubtitles[moduleName] || 'Thaiba College of Integrated Studies');
    const topbarTitleEl = document.getElementById('topbar-page-title');
    const topbarSubEl = document.getElementById('topbar-page-subtitle');
    if (topbarTitleEl) topbarTitleEl.textContent = currentLabel;
    if (topbarSubEl) topbarSubEl.textContent = currentSub;


    document.querySelectorAll('.nav-item').forEach(item => {
      if (item.dataset.module === moduleName) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    document.querySelectorAll('.mobile-nav-item').forEach(item => {
      if (item.dataset.module === moduleName) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    // Close mobile drawer when navigating
    const sidebarEl = document.getElementById('app-sidebar');
    const backdropEl = document.getElementById('sidebar-backdrop');
    if (sidebarEl && backdropEl && sidebarEl.classList.contains('open')) {
      sidebarEl.classList.remove('open');
      backdropEl.classList.remove('active');
    }

    if (!PermissionEngine.canAccessModule(moduleName)) {
      viewport.innerHTML = `
        <div class="card" style="text-align: center; padding: 60px 20px;">
          <i data-lucide="shield-alert" style="width: 56px; height: 56px; color: #ef4444; margin: 0 auto 16px;"></i>
          <h2>Access Restricted by School Security Policy</h2>
          <p style="color: var(--text-muted); max-width: 500px; margin: 8px auto 20px;">
            Your authenticated role does not possess capability authorization for module: <strong>${esc(moduleName)}</strong>.
          </p>
          <a href="#/dashboard" class="btn btn-primary">Return to Overview Dashboard</a>
        </div>
      `;
      UIComponents.refreshIcons();
      return;
    }

    switch (moduleName) {
      case 'dashboard':
        await this.renderDashboard(viewport);
        break;
      case 'duties':
        await DutiesModule.render(viewport);
        break;
      case 'my-work':
        await MyWorkModule.render(viewport);
        break;
      case 'admissions-entry':
        await AdmissionsEntryModule.render(viewport);
        break;
      case 'students':
        await StudentModule.render(viewport);
        break;
      case 'dormitories':
        await DormitoriesModule.render(viewport);
        break;
      case 'sickbay':
        await SickbayModule.render(viewport);
        break;
      case 'student-leave':
        await StudentLeaveModule.render(viewport);
        break;
      case 'id-cards':
        await IdCardsModule.render(viewport);
        break;
      case 'attendance':
        await AttendanceModule.render(viewport);
        break;
      case 'academics':
        await AcademicModule.render(viewport);
        break;
      case 'timetable':
        await TimetableModule.render(viewport);
        break;
      case 'homework':
        await HomeworkModule.render(viewport);
        break;
      case 'calendar':
        await CalendarModule.render(viewport);
        break;
      case 'examinations':
        await ExaminationModule.render(viewport);
        break;
      case 'certificates':
        await CertificatesModule.render(viewport);
        break;
      case 'finance':
        await FinanceModule.render(viewport);
        break;
      case 'pocket-money':
        await PocketMoneyModule.render(viewport);
        break;
      case 'staff':
        await StaffModule.render(viewport);
        break;
      case 'operations':
        await OperationsModule.render(viewport);
        break;
      case 'communication':
        await CommunicationModule.render(viewport);
        break;
      case 'reports':
        await ReportsModule.render(viewport);
        break;
      case 'institution':
        await InstitutionModule.render(viewport);
        break;
      case 'users':
        await UsersModule.render(viewport);
        break;
      case 'administration':
        await AdminModule.render(viewport);
        break;
      default:
        await this.renderDashboard(viewport);
    }

    UIComponents.refreshIcons();
  }

  async renderDashboard(container) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const [rawStudents, rawStaff, rawInvoices, rawAttendance, rawApplications, rawGeneralSessions, rawLeaves, rawExamFees, rawExamTimetable, rawExamFeeConfigs] = await Promise.all([
      dbService.select('students'),
      dbService.select('staff_directory'),
      dbService.select('invoices'),
      dbService.select('attendance_records'),
      dbService.select('admissions_applications').catch(() => []),
      dbService.select('general_attendance_sessions').catch(() => []),
      dbService.select('student_leaves').catch(() => []),
      dbService.select('exam_fee_payments').catch(() => []),
      dbService.select('exam_timetable').catch(() => []),
      dbService.select('exam_fee_configs').catch(() => [])
    ]);
    const user = authService.getCurrentUser() || {};

    // Dedicated Financial & Exam Fee Dashboard for Finance / Exam-Fee-Only staff (no academic/attendance/admission clutter)
    if (PermissionEngine.isExamFeeOnlyFinance(user)) {
      const pad2f = (n) => String(n).padStart(2, '0');
      const nowF = new Date();
      const hrF = nowF.getHours();
      const greetF = hrF < 12 ? 'Good morning' : (hrF < 17 ? 'Good afternoon' : 'Good evening');
      const schoolStudents = institutionService.filterByActiveSchool(rawStudents || []);
      const stuList = schoolStudents.length > 0 ? schoolStudents : (rawStudents || []);
      const schoolIdF = String(institutionService.getActiveSchoolId() || 'tgcis').toLowerCase();
      const matchSch = (r) => {
        const rs = String(r?.schoolId || r?.school_id || 'tgcis').toLowerCase();
        return schoolIdF === 'all' || rs === schoolIdF;
      };
      const feeCfgs = (rawExamFeeConfigs || []).filter(matchSch);
      const feePays = (rawExamFees || []).filter(matchSch).filter(p => !p.status || p.status === 'paid');
      const terms = Array.from(new Set([
        ...(rawExamTimetable || []).filter(matchSch).map(t => t.term),
        ...feeCfgs.map(c => c.term),
        ...feePays.map(p => p.term)
      ].filter(Boolean))).sort();
      const activeTerm = terms[terms.length - 1] || 'Term 1 Exam';
      const termPays = feePays.filter(p => !p.term || p.term === activeTerm);
      const paidByStu = new Map();
      termPays.forEach(p => {
        const key = String(p.studentId || p.student_id || '');
        if (key) paidByStu.set(key, p);
      });
      const getExpected = (stu) => {
        const lv = stu?.level || stu?.grade || '';
        const exact = feeCfgs.find(c => c.term === activeTerm && c.levelOrClass === lv);
        if (exact) return Number(exact.amount || 0);
        const def = feeCfgs.find(c => c.term === activeTerm && c.levelOrClass === 'All');
        return Number(def?.amount || 0);
      };
      const expectedTotal = stuList.reduce((s, stu) => s + getExpected(stu), 0);
      const collectedTerm = termPays.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
      const collectedAll = feePays.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
      const paidCount = stuList.filter(stu => paidByStu.has(String(stu.id))).length;
      const pendingCount = Math.max(0, stuList.length - paidCount);
      const pendingAmount = Math.max(0, expectedTotal - collectedTerm);
      const ratePct = expectedTotal > 0 ? Math.min(100, Math.round((collectedTerm / expectedTotal) * 100)) : (stuList.length ? Math.round((paidCount / stuList.length) * 100) : 0);

      // 6-Month Live Exam Fee Collection Trend
      const mNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const mKeys = [], mLabels = [], mTotals = new Map();
      for (let i = 5; i >= 0; i--) {
        const md = new Date(nowF.getFullYear(), nowF.getMonth() - i, 1);
        const k = `${md.getFullYear()}-${pad2f(md.getMonth() + 1)}`;
        mKeys.push(k); mLabels.push(mNames[md.getMonth()]); mTotals.set(k, 0);
      }
      const exYm = (raw) => {
        if (!raw) return '';
        const m = String(raw).match(/^(\d{4})-(\d{2})/);
        if (m) return `${m[1]}-${m[2]}`;
        const d = new Date(raw);
        return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad2f(d.getMonth() + 1)}`;
      };
      feePays.forEach(p => {
        const k = exYm(p.paidAt || p.paid_at || p.date || p.createdAt);
        if (mTotals.has(k)) mTotals.set(k, mTotals.get(k) + (parseFloat(p.amount) || 0));
      });
      const mData = mKeys.map(k => Math.round(mTotals.get(k) || 0));

      // Level-wise Exam Fee Collection Progress
      const lvMap = new Map();
      for (let lv = 1; lv <= 8; lv++) lvMap.set(`Level ${lv}`, { total: 0, paid: 0, amt: 0 });
      stuList.forEach(stu => {
        const rawLv = String(stu.level || stu.grade || '').trim();
        const m = rawLv.match(/level\s*(\d+)/i);
        const k = m ? `Level ${m[1]}` : (rawLv || 'Unassigned');
        if (!lvMap.has(k)) lvMap.set(k, { total: 0, paid: 0, amt: 0 });
        const b = lvMap.get(k);
        b.total++;
        const pay = paidByStu.get(String(stu.id));
        if (pay) { b.paid++; b.amt += parseFloat(pay.amount) || 0; }
      });
      const lvRows = Array.from(lvMap.entries())
        .filter(([k, v]) => /^Level [1-8]$/.test(k) || v.total > 0)
        .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
        .map(([name, v]) => ({ name, ...v, pct: v.total ? Math.round((v.paid / v.total) * 100) : 0 }));

      // Recent 10 Exam Fee Receipts
      const recentPays = [...feePays]
        .sort((a, b) => String(b.paidAt || b.createdAt || '').localeCompare(String(a.paidAt || a.createdAt || '')))
        .slice(0, 10);

      container.innerHTML = `
        <div class="tms-content-wrapper">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:16px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="badge badge-info" style="font-size:0.75rem;"><i data-lucide="indian-rupee" style="width:12px; height:12px;"></i> Exam Fee Finance Desk</span>
              <span style="font-size:0.8rem; color:var(--text-secondary);">${nowF.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            </div>
            <a href="#/examinations" class="btn btn-primary btn-sm"><i data-lucide="indian-rupee"></i> <span>Collect Exam Fees</span></a>
          </div>

          <div style="background:linear-gradient(120deg, #0B2239 0%, #1A659F 60%, #134E7A 100%); border-radius:18px; padding:24px 26px; color:#FFFFFF; margin-bottom:20px; box-shadow:0 16px 36px -10px rgba(26,101,159,0.28);">
            <div style="font-size:0.72rem; font-weight:800; text-transform:uppercase; letter-spacing:0.12em; color:#BAE6FD; margin-bottom:6px;">Finance &amp; Exam Fee Collection Portal</div>
            <h2 style="margin:0 0 4px 0; font-size:clamp(1.2rem, 2.5vw, 1.65rem); font-weight:800; color:#FFFFFF;">${greetF}, ${esc(user.name || 'Finance Officer')}</h2>
            <p style="margin:0 0 18px 0; font-size:0.85rem; color:rgba(255,255,255,0.8);">Active Term: <strong>${esc(activeTerm)}</strong> &bull; Viewing all ${stuList.length} enrolled students for exam fee collection.</p>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; border-top:1px solid rgba(255,255,255,0.16); padding-top:14px;">
              <div style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.16); border-radius:12px; padding:10px 14px;">
                <div style="font-size:0.68rem; font-weight:700; text-transform:uppercase; color:#BAE6FD;">Collected (Term)</div>
                <div style="font-size:1.35rem; font-weight:900; color:#FFFFFF;">₹${collectedTerm.toLocaleString('en-IN')}</div>
              </div>
              <div style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.16); border-radius:12px; padding:10px 14px;">
                <div style="font-size:0.68rem; font-weight:700; text-transform:uppercase; color:#BAE6FD;">Pending Amount</div>
                <div style="font-size:1.35rem; font-weight:900; color:#FDE68A;">₹${pendingAmount.toLocaleString('en-IN')}</div>
              </div>
              <div style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.16); border-radius:12px; padding:10px 14px;">
                <div style="font-size:0.68rem; font-weight:700; text-transform:uppercase; color:#BAE6FD;">Students Paid</div>
                <div style="font-size:1.35rem; font-weight:900; color:#FFFFFF;">${paidCount} <span style="font-size:0.8rem; color:#BAE6FD;">/ ${stuList.length}</span></div>
              </div>
              <div style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.16); border-radius:12px; padding:10px 14px;">
                <div style="font-size:0.68rem; font-weight:700; text-transform:uppercase; color:#BAE6FD;">Collection Rate</div>
                <div style="font-size:1.35rem; font-weight:900; color:#6EE7B7;">${ratePct}%</div>
              </div>
            </div>
          </div>

          <div class="kpi-grid" style="margin-bottom:20px;">
            ${UIComponents.renderKpiCard({ title: 'Expected Exam Fee', value: `₹${expectedTotal.toLocaleString('en-IN')}`, icon: 'receipt', color: 'blue', subtitle: activeTerm })}
            ${UIComponents.renderKpiCard({ title: 'Collected (All Time)', value: `₹${collectedAll.toLocaleString('en-IN')}`, icon: 'check-circle-2', color: 'emerald', subtitle: `${feePays.length} receipt(s)` })}
            ${UIComponents.renderKpiCard({ title: 'Pending Students', value: pendingCount, icon: 'clock', color: 'amber', subtitle: 'Yet to pay this term' })}
            ${UIComponents.renderKpiCard({ title: 'Total Students', value: stuList.length, icon: 'users', color: 'purple', subtitle: 'All levels available' })}
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap:20px; margin-bottom:20px;">
            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title" style="display:flex; align-items:center; gap:8px;"><i data-lucide="bar-chart-3" style="width:18px; height:18px; color:#1A659F;"></i> Monthly Exam Fee Collections</h3>
                  <p class="card-desc">Live Exam Fee Receipts (Last 6 Months)</p>
                </div>
                <span class="badge badge-info">₹${collectedAll.toLocaleString('en-IN')}</span>
              </div>
              ${UIComponents.renderBarChart({ id: 'fin-exam-fee-chart', data: mData, labels: mLabels, height: 205, color: '#1A659F', valuePrefix: '₹' })}
            </div>

            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title" style="display:flex; align-items:center; gap:8px;"><i data-lucide="layers" style="width:18px; height:18px; color:#1A659F;"></i> Level-wise Collection Progress</h3>
                  <p class="card-desc">${esc(activeTerm)} • Paid vs Enrolled</p>
                </div>
                <span class="badge badge-secondary">${paidCount}/${stuList.length} Paid</span>
              </div>
              <div style="display:flex; flex-direction:column; gap:10px; padding:6px 0;">
                ${lvRows.map(r => `
                  <div>
                    <div style="display:flex; justify-content:space-between; font-size:0.82rem; font-weight:700; color:var(--text-primary); margin-bottom:4px;">
                      <span>${esc(r.name)}</span>
                      <span style="font-variant-numeric:tabular-nums;">${r.paid}/${r.total} <span style="color:#1A659F;">₹${r.amt.toLocaleString('en-IN')}</span></span>
                    </div>
                    <div style="height:8px; background:var(--bg-canvas-subtle, #EEF2F6); border-radius:9999px; overflow:hidden;">
                      <div style="width:${r.paid > 0 ? Math.max(4, r.pct) : 0}%; height:100%; background:linear-gradient(90deg, #1A659F 0%, #38BDF8 100%); border-radius:9999px;"></div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title" style="display:flex; align-items:center; gap:8px;"><i data-lucide="receipt" style="width:18px; height:18px; color:#1A659F;"></i> Recent Exam Fee Receipts</h3>
                <p class="card-desc">Latest collected examination fee payments</p>
              </div>
              <a href="#/examinations" class="btn btn-secondary btn-sm">Open Full Collection Table →</a>
            </div>
            <div class="table-responsive">
              <table class="tms-table">
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Student</th>
                    <th>Level</th>
                    <th>Term</th>
                    <th>Mode</th>
                    <th>Date</th>
                    <th style="text-align:right;">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  ${recentPays.length ? recentPays.map(p => `
                    <tr>
                      <td class="font-mono" style="font-weight:700;">${esc(p.receiptNo || p.id || '—')}</td>
                      <td><strong>${esc(p.studentName || 'Student')}</strong><div style="font-size:0.72rem; color:var(--text-muted);">${esc(p.admissionNo || '')}</div></td>
                      <td>${esc(p.level || p.grade || '—')}</td>
                      <td>${esc(p.term || activeTerm)}</td>
                      <td>${esc(p.paymentMode || p.mode || 'Cash')}</td>
                      <td>${esc(p.paidAt || p.date || p.createdAt ? new Date(p.paidAt || p.date || p.createdAt).toLocaleDateString('en-GB') : '—')}</td>
                      <td style="text-align:right; font-weight:800; color:#059669;">₹${(parseFloat(p.amount) || 0).toLocaleString('en-IN')}</td>
                    </tr>
                  `).join('') : `<tr><td colspan="7" style="text-align:center; padding:26px; color:var(--text-muted);">No exam fee payments collected yet. Click <strong>Collect Exam Fees</strong> to start.</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
      UIComponents.refreshIcons();
      return;
    }
    const isCentral = institutionService.isCentralManagementMode();
    const isCentralAdmin = institutionService.isUserCentralAdmin(user);
    const activeSchool = institutionService.getActiveSchool();
    const groupProfile = institutionService.getGroupProfile();
    const schools = institutionService.getSchools();

    const students = isCentral ? rawStudents : institutionService.filterByActiveSchool(rawStudents);
    const staff = isCentral ? rawStaff : institutionService.filterByActiveSchool(rawStaff);
    const invoices = isCentral ? rawInvoices : institutionService.filterByActiveSchool(rawInvoices);
    const attendance = isCentral ? rawAttendance : institutionService.filterByActiveSchool(rawAttendance);
    const applications = isCentral ? rawApplications : institutionService.filterByActiveSchool(rawApplications);
    const generalSessions = isCentral ? rawGeneralSessions : (rawGeneralSessions || []).filter(s => !s.schoolId || s.schoolId === (activeSchool?.id || 'tgcis'));
    const leaves = isCentral ? rawLeaves : institutionService.filterByActiveSchool(rawLeaves);
    const examFees = isCentral ? rawExamFees : (rawExamFees || []).filter(p => !p.schoolId || p.schoolId === (activeSchool?.id || 'tgcis'));
    const examTimetable = isCentral ? rawExamTimetable : (rawExamTimetable || []).filter(t => !t.schoolId || t.schoolId === (activeSchool?.id || 'tgcis'));

    const pad2 = (n) => String(n).padStart(2, '0');
    const toLocalYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const today = new Date();
    const todayStr = toLocalYmd(today);
    const studentById = new Map();
    const studentByAdm = new Map();
    (students || []).forEach(s => {
      if (s.id) studentById.set(String(s.id), s);
      if (s.admissionNo) studentByAdm.set(String(s.admissionNo).toLowerCase(), s);
    });
    const isOfficialLv = (lv) => {
      if (!lv) return false;
      if (lv.isOfficial === true || lv.is_official === true) return true;
      return /official\s*leave|on\s*duty/i.test(String(lv.leaveType || lv.leave_type || ''));
    };
    const getLeaveForDate = (stu, dtStr) => {
      if (!stu) return null;
      const matches = (leaves || []).filter(l => {
        const hit = (l.studentId && String(l.studentId) === String(stu.id))
          || (stu.admissionNo && l.admissionNo && String(l.admissionNo).toLowerCase() === String(stu.admissionNo).toLowerCase());
        if (!hit) return false;
        const st = String(l.status || '').toUpperCase();
        if (st !== 'APPROVED_ON_LEAVE' && st !== 'RETURNED') return false;
        const fromD = String(l.fromDate || '').slice(0, 10);
        if (fromD && dtStr < fromD) return false;
        if (!l.actualReturn && !l.returnedAt) return true;
        const toD = String(l.toDate || l.fromDate || '').slice(0, 10);
        return dtStr <= toD;
      });
      return matches.find(isOfficialLv) || matches[0] || null;
    };

    // Build per-date status map combining BOTH general_attendance_sessions & attendance_records
    const buildDayStatusMap = (dtStr) => {
      const map = new Map();
      const applyMark = (sid, adm, rawSt) => {
        const stu = (sid && studentById.get(String(sid))) || (adm && studentByAdm.get(String(adm).toLowerCase())) || null;
        if (!stu) return;
        let st = String(rawSt || '').toLowerCase();
        if (st === 'official_leave' || st === 'official' || st === 'excused') st = 'present';
        else if (st === 'leave') st = isOfficialLv(getLeaveForDate(stu, dtStr)) ? 'present' : 'leave';
        else if (st === 'sick') st = 'leave';
        if (['present', 'late', 'leave', 'absent'].includes(st)) map.set(stu.id, st);
      };
      (attendance || []).forEach(r => {
        if (String(r.date || '').slice(0, 10) !== dtStr) return;
        applyMark(r.studentId || r.student_id, r.admissionNo || r.admission_no, r.status);
      });
      (generalSessions || []).filter(s => String(s.date || '').slice(0, 10) === dtStr)
        .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')))
        .forEach(sess => {
          let entries = sess.entries;
          if (typeof entries === 'string') { try { entries = JSON.parse(entries); } catch (_) { entries = []; } }
          (Array.isArray(entries) ? entries : []).forEach(e => {
            applyMark(e.studentId || e.student_id, e.admissionNo || e.admission_no, e.status);
          });
        });
      // Include active leaves on todayStr if student wasn't marked in a session yet
      if (dtStr === todayStr) {
        (students || []).forEach(stu => {
          if (map.has(stu.id)) return;
          const lv = getLeaveForDate(stu, dtStr);
          if (lv && !lv.actualReturn && !lv.returnedAt) {
            map.set(stu.id, isOfficialLv(lv) ? 'present' : 'leave');
          }
        });
      }
      return map;
    };

    const todayStatusMap = buildDayStatusMap(todayStr);
    let presentCountCalc = 0, lateStudents = 0, leaveStudents = 0, absentCountCalc = 0;
    todayStatusMap.forEach((st) => {
      if (st === 'present') presentCountCalc++;
      else if (st === 'late') lateStudents++;
      else if (st === 'leave') leaveStudents++;
      else if (st === 'absent') absentCountCalc++;
    });
    const presentStudents = presentCountCalc + lateStudents;
    const markedTodayCount = presentCountCalc + lateStudents + leaveStudents + absentCountCalc;
    const hasTodaySession = markedTodayCount > 0;
    const attPercent = hasTodaySession ? Math.round((presentStudents / markedTodayCount) * 100) : 0;
    const absentees = absentCountCalc;

    const invoiceCollected = (invoices || []).reduce((acc, i) => acc + (parseFloat(i.paid) || 0), 0);
    const examFeeCollected = (examFees || []).filter(p => !p.status || p.status === 'paid').reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0);
    const totalCollected = invoiceCollected + examFeeCollected;
    const totalDue = (invoices || []).reduce((acc, i) => acc + (parseFloat(i.balance) || 0), 0);
    const feeRatio = (totalCollected + totalDue > 0) ? Math.round((totalCollected / (totalCollected + totalDue)) * 100) : 0;

    // Greeting according to time of day
    const hour = today.getHours();
    const timeGreeting = hour < 12 ? 'Good morning' : (hour < 17 ? 'Good afternoon' : 'Good evening');

    // REAL 7-day Attendance Trend Data (from general_attendance_sessions + attendance_records)
    const dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const trendLabels = [];
    const trendData = [];
    let trendSum = 0, trendActiveDays = 0;
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const ymd = toLocalYmd(d);
      trendLabels.push(i === 0 ? 'Today' : dayNamesShort[d.getDay()]);
      const dMap = buildDayStatusMap(ymd);
      let dp = 0, dDen = 0;
      dMap.forEach((st) => {
        if (st === 'present' || st === 'late') { dp++; dDen++; }
        else if (st === 'absent' || st === 'leave') { dDen++; }
      });
      const pct = dDen > 0 ? Math.round((dp / dDen) * 100) : 0;
      trendData.push(pct);
      if (dDen > 0) { trendSum += pct; trendActiveDays++; }
    }
    const trendAvgLabel = trendActiveDays > 0 ? `Average ${Math.round(trendSum / trendActiveDays)}%` : 'No Sessions Yet';

    // REAL Monthly Fee + Exam Fee Collections (last 6 months dynamically!)
    const monNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthKeys = [];
    const monthLabels = [];
    const monthTotals = new Map();
    for (let i = 5; i >= 0; i--) {
      const md = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const key = `${md.getFullYear()}-${pad2(md.getMonth() + 1)}`;
      monthKeys.push(key);
      monthLabels.push(monNames[md.getMonth()]);
      monthTotals.set(key, 0);
    }
    const extractYm = (raw) => {
      if (!raw) return '';
      const s = String(raw).trim();
      const iso = s.match(/^(\d{4})-(\d{2})/);
      if (iso) return `${iso[1]}-${iso[2]}`;
      const d = new Date(s);
      return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    };
    (invoices || []).forEach(inv => {
      const paid = parseFloat(inv.paid) || 0;
      if (paid <= 0) return;
      const ym = extractYm(inv.paidAt || inv.paid_at || inv.paymentDate || inv.date || inv.updatedAt || inv.createdAt);
      if (monthTotals.has(ym)) monthTotals.set(ym, monthTotals.get(ym) + paid);
    });
    (examFees || []).forEach(p => {
      if (p.status && p.status !== 'paid') return;
      const amt = parseFloat(p.amount) || 0;
      if (amt <= 0) return;
      const ym = extractYm(p.paidAt || p.paid_at || p.date || p.createdAt);
      if (monthTotals.has(ym)) monthTotals.set(ym, monthTotals.get(ym) + amt);
    });
    const monthData = monthKeys.map(k => Math.round(monthTotals.get(k) || 0));

    // REAL Level-wise Student Distribution (TGCIS Levels 1–8!)
    const totalStudentCount = students.length || 0;
    const levelCounts = new Map();
    for (let lv = 1; lv <= 8; lv++) levelCounts.set(`Level ${lv}`, 0);
    students.forEach(s => {
      const rawLv = String(s.level || s.grade || '').trim();
      const m = rawLv.match(/level\s*(\d+)/i);
      const key = m ? `Level ${m[1]}` : (rawLv || 'Unassigned');
      levelCounts.set(key, (levelCounts.get(key) || 0) + 1);
    });
    const classDistribution = Array.from(levelCounts.entries())
      .filter(([name, cnt]) => /^Level [1-8]$/.test(name) || cnt > 0)
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([name, count]) => ({
        name,
        count,
        pct: totalStudentCount ? Math.round((count / totalStudentCount) * 100) : 0
      }));

    // Live Campus Metrics (Strict Real Data — Boys-Only Institution)
    const boysCount = students.length;
    const pendingAdmissions = (applications || []).filter(a => (a.status || '').toLowerCase() === 'pending').length;

    // SVG Half-Donut Arc Geometry (Semi-circle radius = 80, circumference length = 251.3)
    const arcTotal = markedTodayCount;
    const lenPresent = arcTotal > 0 ? Math.min(251.3, (presentCountCalc / arcTotal) * 251.3) : 0;
    const lenLate = arcTotal > 0 ? Math.min(251.3 - lenPresent, (lateStudents / arcTotal) * 251.3) : 0;
    const lenLeave = arcTotal > 0 ? Math.min(251.3 - (lenPresent + lenLate), (leaveStudents / arcTotal) * 251.3) : 0;
    const lenAbsent = arcTotal > 0 ? Math.max(0, 251.3 - (lenPresent + lenLate + lenLeave)) : 0;

    const offsetLate = -lenPresent;
    const offsetLeave = -(lenPresent + lenLate);
    const offsetAbsent = -(lenPresent + lenLate + lenLeave);

    // Live Exam Snapshot for Academic Performance Card
    const totalPapersCount = (examTimetable || []).length;
    const publishedPapersCount = (examTimetable || []).filter(t => String(t.marksStatus || '').toLowerCase() === 'published').length;
    const upcomingPaper = [...(examTimetable || [])]
      .filter(t => String(t.examDate || '').slice(0, 10) >= todayStr)
      .sort((a, b) => String(a.examDate || '').localeCompare(String(b.examDate || '')))[0] || null;
    const examPaidCount = (examFees || []).filter(p => !p.status || p.status === 'paid').length;

    // Students with special attendance or leave status today
    const activeStatusStudents = [];
    todayStatusMap.forEach((st, sid) => {
      if (st === 'absent' || st === 'leave' || st === 'late') {
        const stu = studentById.get(String(sid)) || {};
        activeStatusStudents.push({
          id: sid,
          name: stu.fullName || stu.name || 'Student',
          avatar: stu.photo || stu.avatar || null,
          status: st
        });
      }
    });

    const isPrivacyInitial = localStorage.getItem('tms_privacy_mode') === 'true';
    const totalGroupStudents = rawStudents.length;
    const totalGroupStaff = rawStaff.length;
    const totalGroupCollections = (rawInvoices || []).reduce((sum, inv) => sum + (parseFloat(inv.paid) || 0), 0);

    container.innerHTML = `
      <div class="tms-content-wrapper">
        <!-- Top Executive Bar -->
        <div class="dash-exec-topbar" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <span class="badge badge-success" style="font-size:0.75rem;"><i data-lucide="shield-check" style="width:12px; height:12px;"></i> Official Campus Gateway</span>
            <span style="font-size:0.8rem; color:var(--text-secondary);">${today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
          </div>
          <div class="dash-quick-btns">
            <button class="btn btn-secondary btn-sm" id="btn-print-morning-pulse">
              <i data-lucide="printer"></i> <span>Executive Pulse</span>
            </button>
            <a href="/admission" target="_blank" class="btn btn-secondary btn-sm">
              <i data-lucide="file-plus" style="color: #1A659F;"></i> <span>Admission Portal</span>
            </a>
            <a href="#/attendance" class="btn btn-primary btn-sm">
              <i data-lucide="scan"></i> <span>Gate Kiosk</span>
            </a>
          </div>
        </div>

        ${isCentral ? `
        <!-- Central Management Directorate Hero Banner (INDUCCION Style, TGCIS Royal Blue) -->
        <div class="group-central-banner" style="background: linear-gradient(110deg, #0D2847 0%, #1A659F 55%, #134E7A 100%); border-radius: 16px; padding: 26px 28px; color: #ffffff; margin-bottom: 22px; box-shadow: 0 20px 45px -12px rgba(26,101,159,0.22); position: relative; overflow: hidden; border: 1px solid rgba(255,255,255,0.12);">
          <div style="position: absolute; right: -48px; top: -48px; width: 224px; height: 224px; border-radius: 50%; background: rgba(56,189,248,0.22); filter: blur(48px); pointer-events: none;"></div>

          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:16px; position:relative; z-index:2; margin-bottom: 20px;">
            <div>
              <div style="display:inline-flex; align-items:center; gap:8px; background:rgba(255,255,255,0.1); border:1px solid rgba(186,230,253,0.35); padding:5px 14px; border-radius:999px; font-size:0.7rem; font-weight:700; color:#bae6fd; text-transform:uppercase; letter-spacing:0.14em; margin-bottom:12px;">
                <i data-lucide="shield-check" style="width:13px;height:13px;color:#bae6fd;"></i> Central Management Directorate &bull; Controlling Authority
              </div>
              <h2 style="font-size:clamp(1.18rem, 2.5vw, 1.65rem); font-weight:800; margin:0 0 6px 0; color:#ffffff; letter-spacing:-0.02em; line-height:1.2;">
                ${esc(groupProfile.name)}
              </h2>
              <p style="font-size:0.88rem; color:rgba(255,255,255,0.78); margin:0; max-width:680px; line-height:1.55;">
                Controlling, directing and governing all affiliated campuses and academic units under central trust administration.
              </p>
            </div>
          </div>

          <!-- Frosted Quick KPI Bar -->
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 145px), 1fr)); gap:12px; position:relative; z-index:2; border-top:1px solid rgba(255,255,255,0.14); padding-top:18px;">
            <div style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.14); border-radius:12px; padding:12px 16px; backdrop-filter:blur(6px);">
              <div style="font-size:0.7rem; color:rgba(255,255,255,0.68); font-weight:700; text-transform:uppercase; letter-spacing:0.08em;">Operating Campuses</div>
              <div style="font-size:1.5rem; font-weight:800; color:#ffffff; margin-top:2px;">${schools.length} <span style="font-size:0.76rem; font-weight:600; color:#bae6fd;">Institutions</span></div>
            </div>
            <div style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.14); border-radius:12px; padding:12px 16px; backdrop-filter:blur(6px);">
              <div style="font-size:0.7rem; color:rgba(255,255,255,0.68); font-weight:700; text-transform:uppercase; letter-spacing:0.08em;">Group Enrollment</div>
              <div style="font-size:1.5rem; font-weight:800; color:#ffffff; margin-top:2px;">${totalGroupStudents} <span style="font-size:0.76rem; font-weight:600; color:#bae6fd;">Scholars</span></div>
            </div>
            <div style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.14); border-radius:12px; padding:12px 16px; backdrop-filter:blur(6px);">
              <div style="font-size:0.7rem; color:rgba(255,255,255,0.68); font-weight:700; text-transform:uppercase; letter-spacing:0.08em;">Faculty &amp; Staff</div>
              <div style="font-size:1.5rem; font-weight:800; color:#ffffff; margin-top:2px;">${totalGroupStaff} <span style="font-size:0.76rem; font-weight:600; color:#bae6fd;">Members</span></div>
            </div>
            <div style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.14); border-radius:12px; padding:12px 16px; backdrop-filter:blur(6px);">
              <div style="font-size:0.7rem; color:rgba(255,255,255,0.68); font-weight:700; text-transform:uppercase; letter-spacing:0.08em;">Fee Collections</div>
              <div style="font-size:1.5rem; font-weight:800; color:#bae6fd; margin-top:2px;">₹${totalGroupCollections.toLocaleString()}</div>
            </div>
          </div>
        </div>

        <!-- Campuses & Institutional Units Showcase Card -->
        <div class="card" style="margin-bottom: 22px; border: 1.5px solid #e2e8f0; border-radius: 16px; box-shadow: 0 4px 20px rgba(15,23,42,0.05); overflow:hidden;">
          <div class="card-header" style="flex-wrap: wrap; gap: 12px; padding: 18px 22px; border-bottom: 1px solid #f1f5f9; background: #ffffff;">
            <div>
              <h3 class="card-title" style="display:flex; align-items:center; gap:8px; font-size:1.15rem; font-weight:800; color:#0f172a; margin:0;">
                <i data-lucide="layers" style="color:#1A659F; width:20px; height:20px;"></i>
                Campuses &amp; Institutional Units Matrix
              </h3>
              <p class="card-desc" style="font-size:0.82rem; color:#64748b; margin:3px 0 0 0;">
                Live operational status, enrollment census, faculty deployment, and financial collections across campuses.
              </p>
            </div>
            <div class="campus-matrix-controls" style="display:flex; align-items:center; gap:10px;">
              <!-- View Switcher -->
              <div class="campus-matrix-toggle" style="display:inline-flex; background:#f1f5f9; padding:3px; border-radius:8px; border:1px solid #e2e8f0; gap:2px;">
                <button type="button" class="btn-campus-toggle active" data-view="cards" style="padding:5px 12px; font-size:0.76rem; font-weight:700; border:none; border-radius:6px; cursor:pointer; background:#1A659F; color:#ffffff; display:inline-flex; align-items:center; gap:5px; transition:all 0.15s;">
                  <i data-lucide="grid" style="width:13px;height:13px;"></i> Cards
                </button>
                <button type="button" class="btn-campus-toggle" data-view="table" style="padding:5px 12px; font-size:0.76rem; font-weight:700; border:none; border-radius:6px; cursor:pointer; background:transparent; color:#64748b; display:inline-flex; align-items:center; gap:5px; transition:all 0.15s;">
                  <i data-lucide="list" style="width:13px;height:13px;"></i> Table
                </button>
              </div>
              <a href="#/institution" class="btn btn-secondary btn-sm btn-manage-campuses" style="display:inline-flex; align-items:center; gap:6px; font-weight:700;">
                <i data-lucide="sliders" style="width:13px;height:13px;"></i> Manage Campuses &rarr;
              </a>
            </div>
          </div>

          <div class="campus-matrix-body" style="padding: 20px 22px;">
            <!-- 1. Executive Campus Cards Grid View -->
            <div id="campus-cards-view" class="dash-campus-cards-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 18px;">
              ${schools.map(sch => {
                const schStudents = rawStudents.filter(s => (s.school_id || s.schoolId || 'tgcis').toLowerCase() === sch.id.toLowerCase());
                const schStaff = rawStaff.filter(s => (s.school_id || s.schoolId || 'tgcis').toLowerCase() === sch.id.toLowerCase());
                const schInvoices = rawInvoices.filter(i => (i.school_id || i.schoolId || 'tgcis').toLowerCase() === sch.id.toLowerCase());
                const schCollected = schInvoices.reduce((sum, inv) => sum + (parseFloat(inv.paid) || 0), 0);

                return `
                  <div style="background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 14px; padding: 18px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: 0 2px 10px rgba(15,23,42,0.02); transition: all 0.2s ease;">
                    <div>
                      <!-- Card Header -->
                      <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px;">
                        <div style="display: flex; align-items: center; gap: 12px;">
                          ${sch.logo ? `
                          <div style="width: 48px; height: 48px; border-radius: 12px; background: #ffffff; border: 1.5px solid #e2e8f0; display: flex; align-items: center; justify-content: center; padding: 4px; flex-shrink: 0; box-shadow: 0 2px 6px rgba(0,0,0,0.04);">
                            <img src="${esc(sch.logo)}" alt="${esc(sch.name)}" style="max-width: 100%; max-height: 100%; object-fit: contain;">
                          </div>
                        ` : `
                          <div style="min-width: 54px; height: 42px; padding: 0 8px; border-radius: 10px; background: rgba(26,101,159,0.1); color: #1A659F; border: 1.5px solid rgba(26,101,159,0.25); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.82rem; flex-shrink: 0; letter-spacing: 0.04em;">
                            ${esc(sch.logoBadge || sch.code?.substring(0,5) || 'CAMPUS')}
                          </div>
                        `}
                          <div>
                            <strong style="font-size: 0.98rem; color: #0f172a; line-height: 1.3; display: block;">${esc(sch.name)}</strong>
                            <div style="display: flex; align-items: center; gap: 6px; margin-top: 3px;">
                              <span style="font-size: 0.72rem; font-weight: 800; color: #1A659F; text-transform: uppercase;">${esc(sch.code)}</span>
                              <span style="font-size: 0.72rem; color: #94a3b8;">&bull;</span>
                              <span style="font-size: 0.72rem; color: #64748b; font-weight: 600;">${esc(sch.board || 'Affiliated Unit')}</span>
                            </div>
                          </div>
                        </div>
                        <span class="badge ${sch.status === 'Active' ? 'badge-success' : 'badge-warning'}" style="font-size: 0.68rem; font-weight: 800; flex-shrink: 0;">
                          ${esc(sch.status || 'Active')}
                        </span>
                      </div>

                      <!-- Head & Location info -->
                      <div style="background: #f8fafc; border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; border: 1px solid #f1f5f9;">
                        <div style="display: flex; align-items: center; gap: 6px; font-size: 0.78rem; color: #475569; margin-bottom: 4px;">
                          <i data-lucide="user" style="width: 13px; height: 13px; color: #64748b;"></i>
                          <span>Campus Head:</span>
                          <strong style="color: #0f172a;">${esc(sch.principal || 'BASITH ADANY')}</strong>
                        </div>
                        <div style="display: flex; align-items: center; gap: 6px; font-size: 0.74rem; color: #64748b;">
                          <i data-lucide="map-pin" style="width: 13px; height: 13px; color: #94a3b8;"></i>
                          <span>${esc(sch.address?.campus || sch.address?.district || 'Baghait, Tapan, Dakshin Dinajpur')}</span>
                        </div>
                      </div>

                      <!-- 3-Pillar Metrics Strip -->
                      <div class="dash-campus-metrics" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; background: #ffffff; border: 1.5px solid #edf2f7; border-radius: 10px; padding: 10px 6px; margin-bottom: 16px; text-align: center;">
                        <div>
                          <div style="font-size: 0.68rem; text-transform: uppercase; font-weight: 700; color: #64748b;">Scholars</div>
                          <div style="font-size: 1.15rem; font-weight: 800; color: #0f172a; margin-top: 1px;">${schStudents.length}</div>
                        </div>
                        <div style="border-left: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0;">
                          <div style="font-size: 0.68rem; text-transform: uppercase; font-weight: 700; color: #64748b;">Faculty</div>
                          <div style="font-size: 1.15rem; font-weight: 800; color: #0f172a; margin-top: 1px;">${schStaff.length}</div>
                        </div>
                        <div>
                          <div style="font-size: 0.68rem; text-transform: uppercase; font-weight: 700; color: #64748b;">Collections</div>
                          <div style="font-size: 1.12rem; font-weight: 800; color: #059669; margin-top: 1px;">₹${schCollected.toLocaleString()}</div>
                        </div>
                      </div>
                    </div>

                    <!-- Action Button -->
                    <button class="btn btn-primary btn-drill-school" data-id="${esc(sch.id)}" style="width: 100%; justify-content: center; background: #1A659F; border-color: #1A659F; font-weight: 700; padding: 9px 16px; border-radius: 8px; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 2px 8px rgba(26,101,159,0.25);">
                      <i data-lucide="compass" style="width: 16px; height: 16px;"></i> Launch Campus Console &rarr;
                    </button>
                  </div>
                `;
              }).join('')}
            </div>

            <!-- 2. Clean Detailed Table View (Alternative) -->
            <div id="campus-table-view" style="display: none;">
              <div class="table-responsive" style="margin: 0; border: 1px solid #e2e8f0; border-radius: 10px;">
                <table class="tms-table" style="margin: 0;">
                  <thead>
                    <tr>
                      <th>Campus Unit</th>
                      <th>Campus Code</th>
                      <th>Campus Head</th>
                      <th>Scholars</th>
                      <th>Faculty &amp; Staff</th>
                      <th>Fee Collections</th>
                      <th>Status</th>
                      <th style="text-align: right;">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${schools.map(sch => {
                      const schStudents = rawStudents.filter(s => (s.school_id || s.schoolId || 'tgcis').toLowerCase() === sch.id.toLowerCase());
                      const schStaff = rawStaff.filter(s => (s.school_id || s.schoolId || 'tgcis').toLowerCase() === sch.id.toLowerCase());
                      const schInvoices = rawInvoices.filter(i => (i.school_id || i.schoolId || 'tgcis').toLowerCase() === sch.id.toLowerCase());
                      const schCollected = schInvoices.reduce((sum, inv) => sum + (parseFloat(inv.paid) || 0), 0);

                      return `
                        <tr>
                          <td>
                            <div style="display: flex; align-items: center; gap: 12px;">
                              ${sch.logo ? `
                                <div style="width: 42px; height: 42px; border-radius: 9px; background: #ffffff; border: 1.5px solid #e2e8f0; display: flex; align-items: center; justify-content: center; padding: 3px; flex-shrink: 0; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
                                  <img src="${esc(sch.logo)}" alt="${esc(sch.name)}" style="max-width: 100%; max-height: 100%; object-fit: contain;">
                                </div>
                              ` : `
                                <div style="min-width: 52px; height: 36px; padding: 0 8px; border-radius: 8px; background: rgba(26,101,159,0.1); color: #1A659F; border: 1.5px solid rgba(26,101,159,0.22); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.76rem; flex-shrink: 0; letter-spacing: 0.04em;">
                                  ${esc(sch.logoBadge || sch.code?.substring(0,5) || 'CAMPUS')}
                                </div>
                              `}
                              <div style="min-width: 0;">
                                <strong style="color: #0f172a; font-size: 0.90rem; display: block; line-height: 1.35; white-space: normal;">${esc(sch.name)}</strong>
                                <div style="font-size: 0.73rem; color: #64748b; margin-top: 2px;">${esc(sch.address?.district || 'Dakshin Dinajpur')}</div>
                              </div>
                            </div>
                          </td>
                          <td><span class="font-mono" style="font-weight: 700; font-size: 0.8rem; color: #1A659F;">${esc(sch.code)}</span></td>
                          <td><span style="font-weight: 600; font-size: 0.84rem;">${esc(sch.principal || 'BASITH ADANY')}</span></td>
                          <td><strong style="font-size: 0.88rem;">${schStudents.length}</strong> <span style="font-size:0.75rem; color:#64748b;">Scholars</span></td>
                          <td><span style="font-size: 0.84rem;">${schStaff.length} Staff</span></td>
                          <td><strong style="color: #059669; font-size: 0.88rem;">₹${schCollected.toLocaleString()}</strong></td>
                          <td><span class="badge ${sch.status === 'Active' ? 'badge-success' : 'badge-warning'}">${esc(sch.status || 'Active')}</span></td>
                          <td style="text-align: right;">
                            <button class="btn btn-primary btn-sm btn-drill-school" data-id="${esc(sch.id)}" style="background: #1A659F; border-color: #1A659F; padding: 5px 12px; font-size: 0.78rem; font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                              <i data-lucide="compass" style="width: 14px; height: 14px;"></i> Open Console
                            </button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
        ` : `
        <!-- Active Campus Console Header Banner -->
        <div class="campus-banner" style="background: linear-gradient(135deg, #ffffff 0%, #f0f7ff 100%); border-radius: 16px; padding: 18px 24px; margin-bottom: 20px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px; border: 1.5px solid #bfdbfe; box-shadow: 0 4px 16px rgba(26, 101, 159, 0.08);">
          <div style="display: flex; align-items: center; gap: 14px;">
            <div style="width: 44px; height: 44px; border-radius: 12px; background: #1A659F; color: #ffffff; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 0.95rem; box-shadow: 0 4px 12px rgba(26,101,159,0.3); flex-shrink: 0;">
              ${esc(activeSchool.logoBadge || activeSchool.code?.substring(0,3) || 'SCH')}
            </div>
            <div>
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #1A659F; display: inline-flex; align-items: center; gap: 4px;">
                  <i data-lucide="compass" style="width: 13px; height: 13px;"></i> Operating Campus Console
                </span>
                <span class="badge badge-success" style="font-size: 0.68rem; font-weight: 800;">Live Active</span>
              </div>
              <h3 style="margin: 3px 0 0 0; font-size: 1.25rem; font-weight: 900; color: #0f172a;">
                ${esc(activeSchool.name)} <span style="font-size: 0.88rem; font-weight: 700; color: #1A659F;">(${esc(activeSchool.code)})</span>
              </h3>
              <div style="font-size: 0.78rem; color: #64748b; margin-top: 2px;">
                Campus Head: <strong>${esc(activeSchool.principal || 'BASITH ADANY')}</strong> &bull; Location: ${esc(activeSchool.address?.district || 'Dakshin Dinajpur')}
              </div>
            </div>
          </div>
          ${isCentralAdmin ? `
            <button class="btn btn-secondary btn-sm" id="btn-return-central-hq" style="font-weight: 700; display: inline-flex; align-items: center; gap: 8px; border-color: #cbd5e1; background: #ffffff; box-shadow: 0 2px 6px rgba(0,0,0,0.04);">
              <i data-lucide="arrow-left" style="width: 15px; height: 15px; color: #1A659F;"></i> <span>Return to Central Directorate</span>
            </button>
          ` : ''}
        </div>
        `}
        <!-- 1. Dark Contrast Executive Hero Card (TPSH Adaptation) -->
        <div class="m-hero-card">
          <div class="m-hero-top-row">
            <a href="${pendingAdmissions > 0 ? '/admission' : '#/attendance'}" class="m-hero-brand-pill ${pendingAdmissions > 0 ? 'has-alert' : ''}" id="m-hero-brand-pill" title="Official Institutional Real-Time Synchronization">
              <span class="m-hero-live-indicator"></span>
              <span class="m-hero-brand-text">
                ${pendingAdmissions > 0 ? `${pendingAdmissions} Admissions Pending Review` : `THAIBA COLLEGE OF INTEGRATED STUDIES • CAMPUS LIVE`}
              </span>
            </a>
            <button class="m-hero-eye-btn" id="m-hero-eye-toggle" title="Toggle metrics privacy display" aria-label="Toggle metrics display">
              <i data-lucide="${isPrivacyInitial ? 'eye-off' : 'eye'}" style="width: 18px; height: 18px;"></i>
            </button>
          </div>

          <div class="m-hero-metric-body">
            <span class="m-hero-metric-label">TOTAL CAMPUS LEARNERS ENROLLED • SESSION ${TMS_CONFIG.academic.currentYear}</span>
            <div class="m-hero-metric-row">
              <span class="m-hero-big-number" id="m-hero-val">${isPrivacyInitial ? '••••' : totalStudentCount}</span>
              <span class="m-hero-unit">Active Students</span>
            </div>
            <div class="m-hero-trend-badge">
              <span>Boys: ${boysCount} (Hostellers)</span>
              <span class="m-hero-trend-sep">•</span>
              <span>Primary, Middle & Senior Wings</span>
            </div>
          </div>

          <div class="m-hero-footer-stats">
            <div class="m-hero-f-stat">
              <span class="m-hero-f-label">Morning Turnout</span>
              <span class="m-hero-f-val" id="m-hero-turnout-val" style="color: #059669;">${isPrivacyInitial ? '••%' : attPercent + '%'}</span>
            </div>
            <div class="m-hero-f-stat">
              <span class="m-hero-f-label">Faculty & Staff</span>
              <span class="m-hero-f-val" id="m-hero-staff-val">${isPrivacyInitial ? '••' : staff.length + ' Active'}</span>
            </div>
            <div class="m-hero-f-stat">
              <span class="m-hero-f-label">Fee Realization</span>
              <span class="m-hero-f-val" id="m-hero-fee-val" style="color: #D97706;">${isPrivacyInitial ? '₹ ••••••' : '₹ ' + totalCollected.toLocaleString()}</span>
            </div>
            <div class="m-hero-f-stat" style="cursor: pointer;" onclick="window.location.hash='#/timetable'" title="View Live Period & Classroom Allocations">
              <span class="m-hero-f-label">Timetable Slots</span>
              <span class="m-hero-f-val" style="color: #2563EB;">Period 3 Live →</span>
            </div>
          </div>
        </div>

        <!-- 2. Middle Row: Campus Presence Radar + Touch Bento Grid Quick Actions -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 20px; margin-bottom: 24px;">
          <!-- Left: Campus Presence Donut Arc Gauge Card (TPSH Adaptation) -->
          <div class="m-gauge-card">
            <div class="m-gauge-header">
              <div>
                <h4 class="m-gauge-title">Campus Presence Radar</h4>
                <span class="m-gauge-sub">Live student occupancy breakdown</span>
              </div>
              <span class="m-gauge-badge">${hasTodaySession ? `${attPercent}% Present` : 'Awaiting Roll Call'}</span>
            </div>

            <div class="m-gauge-visual-wrap">
              <svg class="m-gauge-svg" viewBox="0 0 200 115">
                <!-- Full background track -->
                <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#E2E8F0" stroke-width="18" stroke-linecap="round"/>
                <!-- 1. Present segment (Green) -->
                ${lenPresent > 0 ? `
                  <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#059669" stroke-width="18" stroke-linecap="round" stroke-dasharray="${lenPresent.toFixed(1)} 251.3" stroke-dashoffset="0"/>
                ` : ''}
                <!-- 2. Late segment (Amber) -->
                ${lenLate > 0 ? `
                  <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#D97706" stroke-width="18" stroke-linecap="round" stroke-dasharray="${lenLate.toFixed(1)} 251.3" stroke-dashoffset="${offsetLate.toFixed(1)}"/>
                ` : ''}
                <!-- 3. Leave / Pass segment (Blue) -->
                ${lenLeave > 0 ? `
                  <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#1A659F" stroke-width="18" stroke-linecap="round" stroke-dasharray="${lenLeave.toFixed(1)} 251.3" stroke-dashoffset="${offsetLeave.toFixed(1)}"/>
                ` : ''}
                <!-- 4. Absent segment (Red) -->
                ${lenAbsent > 0 ? `
                  <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#EF4444" stroke-width="18" stroke-linecap="round" stroke-dasharray="${lenAbsent.toFixed(1)} 251.3" stroke-dashoffset="${offsetAbsent.toFixed(1)}"/>
                ` : ''}
              </svg>
              <div class="m-gauge-center-content">
                <span class="m-gauge-center-val">${hasTodaySession ? `${attPercent}%` : '—'}</span>
                <span class="m-gauge-center-lbl">${hasTodaySession ? `${markedTodayCount} Marked` : 'No Roll Call Yet'}</span>
              </div>
            </div>

            <div class="m-gauge-legend-row">
              <div class="m-gauge-leg-item">
                <div class="m-leg-header"><span class="m-leg-dot Gold"></span><span class="m-leg-name">Present</span></div>
                <span class="m-leg-count">${presentCountCalc}</span>
              </div>
              <div class="m-gauge-leg-item">
                <div class="m-leg-header"><span class="m-leg-dot amber"></span><span class="m-leg-name">Late</span></div>
                <span class="m-leg-count">${lateStudents}</span>
              </div>
              <div class="m-gauge-leg-item">
                <div class="m-leg-header"><span class="m-leg-dot blue"></span><span class="m-leg-name">Leave</span></div>
                <span class="m-leg-count">${leaveStudents}</span>
              </div>
              <div class="m-gauge-leg-item">
                <div class="m-leg-header"><span class="m-leg-dot red"></span><span class="m-leg-name">Absent</span></div>
                <span class="m-leg-count">${absentCountCalc}</span>
              </div>
            </div>
          </div>

          <!-- Right: Touch-First 2x2 Bento Grid Quick Actions -->
          <div class="m-section-block" style="margin-bottom: 0;">
            <div class="m-section-header">
              <h3 class="m-section-title">Quick Actions</h3>
              <span class="m-section-tag">Essential Workflows</span>
            </div>

            <div class="m-actions-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 1fr; align-items: stretch;">
              <!-- Admission Tile -->
              <a href="/admission" target="_blank" class="m-action-tile">
                <div class="m-action-icon-wrap mint">
                  <i data-lucide="file-plus" style="width: 22px; height: 22px;"></i>
                </div>
                <div class="m-action-meta">
                  <div class="m-action-name-row">
                    <span class="m-action-name">Admissions</span>
                    ${pendingAdmissions > 0 ? `<span class="m-action-badge">${pendingAdmissions}</span>` : ''}
                  </div>
                  <span class="m-action-desc">${pendingAdmissions > 0 ? `${pendingAdmissions} awaiting review` : 'Official A4 intake'}</span>
                </div>
              </a>

              <!-- Attendance Kiosk Tile -->
              <a href="#/attendance" class="m-action-tile">
                <div class="m-action-icon-wrap blue">
                  <i data-lucide="scan" style="width: 22px; height: 22px;"></i>
                </div>
                <div class="m-action-meta">
                  <div class="m-action-name-row">
                    <span class="m-action-name">Gate Kiosk</span>
                  </div>
                  <span class="m-action-desc">Live QR radar scanner</span>
                </div>
              </a>

              <!-- Fee Counter Tile -->
              <a href="#/finance" class="m-action-tile">
                <div class="m-action-icon-wrap amber">
                  <i data-lucide="receipt" style="width: 22px; height: 22px;"></i>
                </div>
                <div class="m-action-meta">
                  <div class="m-action-name-row">
                    <span class="m-action-name">Cash Counter</span>
                  </div>
                  <span class="m-action-desc">₹ ${totalDue.toLocaleString()} pending</span>
                </div>
              </a>

              <!-- Timetable Slots Tile -->
              <a href="#/timetable" class="m-action-tile">
                <div class="m-action-icon-wrap purple">
                  <i data-lucide="calendar" style="width: 22px; height: 22px;"></i>
                </div>
                <div class="m-action-meta">
                  <div class="m-action-name-row">
                    <span class="m-action-name">Timetable</span>
                  </div>
                  <span class="m-action-desc">Classroom teaching slots</span>
                </div>
              </a>
            </div>
          </div>
        </div>

        <!-- 3. Daily Absentee & Leave Register Horizontal Carousel (TPSH Adaptation) -->
        <div class="m-section-block">
          <div class="m-section-header">
            <div style="display: flex; align-items: center; gap: 8px;">
              <h3 class="m-section-title">Daily Absentee &amp; Leave Register</h3>
              <span class="m-leave-count-pill">${activeStatusStudents.length}</span>
            </div>
            <a href="#/attendance" class="m-section-link">Attendance Register →</a>
          </div>

          ${activeStatusStudents.length === 0 ? `
            <div style="padding: 14px 16px; background: #eef5fa; border: 1.5px solid #bfdbfe; border-radius: 14px; color: #134e7a; font-size: 0.84rem; font-weight: 600; display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box;">
              <i data-lucide="check-circle-2" style="width: 20px; height: 20px; color: #1A659F; flex-shrink: 0;"></i>
              <span>All campus learners accounted for today. Zero unexcused absentees.</span>
            </div>
          ` : `
            <div class="m-residents-scroll">
              ${activeStatusStudents.map(st => `
                <a href="#/students" class="m-res-item" title="${esc(st.name)} (${esc(st.status)})">
                  <div class="m-res-avatar-wrap">
                    <div class="m-res-avatar ${st.status}">
                      ${st.avatar ? `<img src="${esc(st.avatar)}" alt="${esc(st.name)}">` : `<span>${(st.name[0] || 'S').toUpperCase()}</span>`}
                    </div>
                    <span class="m-res-badge-dot ${st.status === 'absent' ? 'dot-red' : (st.status === 'leave' ? 'dot-blue' : 'dot-amber')}"></span>
                  </div>
                  <span class="m-res-name">${esc(st.name.split(' ')[0])}</span>
                  <span class="m-res-status-pill status-${st.status}">${esc(st.status)}</span>
                </a>
              `).join('')}
            </div>
          `}
        </div>

        <!-- Section 3: Institutional Statistics (KPI Row) -->
        <div class="kpi-grid">
          ${UIComponents.renderKpiCard({
            title: 'Total Enrolled Students',
            value: `${students.length}`,
            icon: 'users',
            color: 'Gold',
            subtitle: `Academic Session ${TMS_CONFIG.academic.currentYear}`,
            trend: { direction: 'neutral', label: students.length ? `${students.length} Active` : 'Awaiting Enrollment' }
          })}
          ${UIComponents.renderKpiCard({
            title: 'Faculty & Employees',
            value: `${staff.length}`,
            icon: 'briefcase',
            color: 'blue',
            subtitle: 'Verified Campus Personnel',
            trend: { direction: 'neutral', label: staff.length ? `${staff.length} on duty` : 'No Personnel Logged' }
          })}
          ${UIComponents.renderKpiCard({
            title: 'Total Fee Realization',
            value: `₹ ${totalCollected.toLocaleString()}`,
            icon: 'credit-card',
            color: 'amber',
            subtitle: 'Collections Realized',
            progress: feeRatio
          })}
          ${UIComponents.renderKpiCard({
            title: 'Campus Geofence Status',
            value: 'Active',
            icon: 'map-pin',
            color: 'rose',
            subtitle: 'Baghait 300m Zone Enforced'
          })}
        </div>

        <!-- Section 4: Analytics and Insights (Interactive Visualizations) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 24px; margin-bottom: 24px;">
          <!-- Chart 1: Attendance Trends -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title" style="display:flex; align-items:center; gap:8px;">
                  <i data-lucide="trending-up" style="width:18px; height:18px; color:#1A659F;"></i>
                  Student Attendance Trends
                </h3>
                <p class="card-desc">7-Day Campus-wide Student Turnout Percentage</p>
              </div>
              <span class="badge ${trendActiveDays > 0 ? 'badge-success' : 'badge-secondary'}">${trendAvgLabel}</span>
            </div>
            ${UIComponents.renderAreaChart({
              id: 'dash-att-trend',
              data: trendData,
              labels: trendLabels,
              height: 205,
              strokeColor: '#1A659F',
              fillColor: 'rgba(26, 101, 159, 0.15)',
              maxOverride: 100,
              valueSuffix: '%'
            })}
          </div>

          <!-- Chart 2: Monthly Fee Collections -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title" style="display:flex; align-items:center; gap:8px;">
                  <i data-lucide="bar-chart-3" style="width:18px; height:18px; color:#1A659F;"></i>
                  Monthly Fee Collections
                </h3>
                <p class="card-desc">Live Tuition + Exam Fee Inflow (Last 6 Months)</p>
              </div>
              <span class="badge badge-info">₹${totalCollected.toLocaleString('en-IN')} Total</span>
            </div>
            ${UIComponents.renderBarChart({
              id: 'dash-fee-chart',
              data: monthData,
              labels: monthLabels,
              height: 205,
              color: '#1A659F',
              valuePrefix: '₹'
            })}
          </div>
        </div>

        <!-- Second Row of Analytics: Distribution & Performance -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 24px; margin-bottom: 24px;">
          <!-- Level-wise Distribution -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title" style="display:flex; align-items:center; gap:8px;">
                  <i data-lucide="pie-chart" style="width:18px; height:18px; color:#1A659F;"></i>
                  Level-wise Student Distribution
                </h3>
                <p class="card-desc">Live Enrollment Across Academic Levels (Levels 1–8)</p>
              </div>
              <span class="badge badge-secondary">${students.length} Total</span>
            </div>
            <div style="display:flex; flex-direction:column; gap:10px; padding: 6px 0;">
              ${classDistribution.map(cd => `
                <div>
                  <div style="display:flex; justify-content:space-between; font-size:0.84rem; font-weight:700; color:var(--text-primary); margin-bottom:4px;">
                    <span>${esc(cd.name)}</span>
                    <span style="font-variant-numeric:tabular-nums;">${cd.count} <span style="color:var(--text-muted); font-weight:600;">(${cd.pct}%)</span></span>
                  </div>
                  <div style="height:8px; background:var(--bg-canvas-subtle, #EEF2F6); border-radius:9999px; overflow:hidden;">
                    <div style="width:${cd.count > 0 ? Math.max(4, cd.pct) : 0}%; height:100%; background:linear-gradient(90deg, #1A659F 0%, #38BDF8 100%); border-radius:9999px; transition:width 0.3s ease;"></div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Examinations & Assessment Snapshot -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title" style="display:flex; align-items:center; gap:8px;">
                  <i data-lucide="award" style="width:18px; height:18px; color:#1A659F;"></i>
                  Examinations &amp; Assessment Overview
                </h3>
                <p class="card-desc">Live Papers, Exam Fee Collection &amp; Published Results</p>
              </div>
              <span class="badge badge-secondary">Session ${TMS_CONFIG.academic.currentYear}</span>
            </div>
            <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; margin:8px 0 12px;">
              <div style="padding:12px 14px; border-radius:12px; border:1px solid var(--border-color, #E2E8F0); background:var(--bg-subtle, #F8FAFC);">
                <div style="font-size:0.7rem; font-weight:800; text-transform:uppercase; color:var(--text-muted, #64748B); letter-spacing:0.04em;">Scheduled Papers</div>
                <div style="font-size:1.35rem; font-weight:900; color:var(--text-primary, #0F172A); margin-top:2px;">${totalPapersCount}</div>
              </div>
              <div style="padding:12px 14px; border-radius:12px; border:1px solid var(--border-color, #E2E8F0); background:var(--bg-subtle, #F8FAFC);">
                <div style="font-size:0.7rem; font-weight:800; text-transform:uppercase; color:var(--text-muted, #64748B); letter-spacing:0.04em;">Results Published</div>
                <div style="font-size:1.35rem; font-weight:900; color:#1A659F; margin-top:2px;">${publishedPapersCount} <span style="font-size:0.78rem; color:var(--text-muted, #64748B); font-weight:600;">/ ${totalPapersCount}</span></div>
              </div>
              <div style="padding:12px 14px; border-radius:12px; border:1px solid var(--border-color, #E2E8F0); background:var(--bg-subtle, #F8FAFC);">
                <div style="font-size:0.7rem; font-weight:800; text-transform:uppercase; color:var(--text-muted, #64748B); letter-spacing:0.04em;">Exam Fee Paid</div>
                <div style="font-size:1.35rem; font-weight:900; color:#059669; margin-top:2px;">${examPaidCount} <span style="font-size:0.78rem; color:var(--text-muted, #64748B); font-weight:600;">/ ${students.length}</span></div>
              </div>
              <div style="padding:12px 14px; border-radius:12px; border:1px solid var(--border-color, #E2E8F0); background:var(--bg-subtle, #F8FAFC);">
                <div style="font-size:0.7rem; font-weight:800; text-transform:uppercase; color:var(--text-muted, #64748B); letter-spacing:0.04em;">Exam Fee Collected</div>
                <div style="font-size:1.35rem; font-weight:900; color:#1A659F; margin-top:2px;">₹${examFeeCollected.toLocaleString('en-IN')}</div>
              </div>
            </div>
            ${upcomingPaper ? `
              <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border-radius:11px; background:rgba(26,101,159,0.08); border:1px solid rgba(26,101,159,0.22); font-size:0.8rem;">
                <div style="min-width:0;">
                  <div style="font-size:0.68rem; font-weight:800; text-transform:uppercase; color:#1A659F;">Next Scheduled Paper</div>
                  <div style="font-weight:800; color:var(--text-primary, #0F172A);">${esc(upcomingPaper.subject || 'Exam Paper')} <span style="font-weight:600; color:var(--text-muted, #64748B);">• ${esc(upcomingPaper.levelOrClass || '')}</span></div>
                </div>
                <a href="#/examinations" class="btn btn-primary btn-xs" style="white-space:nowrap;">Open Exams →</a>
              </div>
            ` : `
              <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border-radius:11px; background:var(--bg-subtle, #F8FAFC); border:1px dashed var(--border-color, #CBD5E1); font-size:0.8rem; color:var(--text-muted, #64748B);">
                <span>No upcoming papers scheduled yet.</span>
                <a href="#/examinations" class="btn btn-secondary btn-xs" style="white-space:nowrap;">Open Exams →</a>
              </div>
            `}
          </div>
        </div>

        <!-- Section 5: Authorized Quick Actions Hub -->
        <div style="margin-bottom: 24px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
            <h2 style="font-size: 1.15rem; font-weight: 700; color: var(--text-primary); margin:0;">
              Authorized Administrative Shortcuts
            </h2>
            <span style="font-size:0.8rem; color:var(--text-secondary);">Direct Module Operations</span>
          </div>
          <div class="auth-shortcuts-grid">
            <a href="/admission" target="_blank" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#ecfdf5; color:#1A659F; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="file-plus" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">Admission Form</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">Official A4 Portal</div>
              </div>
            </a>

            <a href="#/students" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#eff6ff; color:#3b82f6; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="graduation-cap" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">Student Directory</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">Profiles & Rosters</div>
              </div>
            </a>

            <a href="#/attendance" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#eef5fa; color:#1A659F; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="scan" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">QR Gate Kiosk</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">Live Radar Scanner</div>
              </div>
            </a>

            <a href="#/finance" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#fffbeb; color:#f59e0b; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="receipt" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">Fee Cash Counter</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">3-Part Bank Challan</div>
              </div>
            </a>

            <a href="#/examinations" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#fef2f2; color:#ef4444; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="award" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">Examinations</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">CBSE Grade Cards</div>
              </div>
            </a>

            <a href="#/id-cards" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#f5f3ff; color:#8b5cf6; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="contact-2" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">ID Cards Studio</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">Batch PVC Badges</div>
              </div>
            </a>

            <a href="#/homework" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#eff6ff; color:#2563eb; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="book-check" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">Homework Diary</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">Daily Tasks Broadcast</div>
              </div>
            </a>

            <a href="#/administration" class="card auth-shortcut-card">
              <div style="width:40px; height:40px; border-radius:10px; background:#f8fafc; color:#475569; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="settings" style="width:20px; height:20px;"></i>
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:0.88rem; color:var(--text-primary);">School Admin</div>
                <div style="font-size:0.74rem; color:var(--text-secondary);">Settings & Controls</div>
              </div>
            </a>
          </div>
        </div>

        <!-- Section 6 & 7: Recent Activities Timeline & Institution Profile -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 24px;">
          <!-- Recent Activities -->
          <div class="card">
            <div class="card-header">
              <h3 class="card-title" style="display:flex; align-items:center; gap:8px;">
                <i data-lucide="clock" style="width:18px; height:18px; color:#1A659F;"></i>
                Recent Institutional Activity
              </h3>
              <span class="badge badge-success">Live Feed</span>
            </div>
            <div class="tms-timeline">
              <div class="tms-timeline-item">
                <div class="tms-timeline-badge" style="background:#ecfdf5; border-color:#F2D88C; color:#1A659F;">
                  <i data-lucide="user-check" style="width:16px; height:16px;"></i>
                </div>
                <div class="tms-timeline-content">
                  <div class="tms-timeline-title">Morning QR Attendance Session Initialized</div>
                  <div class="tms-timeline-meta">
                    <span>Gate 01 Terminal</span>
                    <span>•</span>
                    <span>Today, 08:30 AM</span>
                  </div>
                </div>
              </div>

              <div class="tms-timeline-item">
                <div class="tms-timeline-badge" style="background:#eff6ff; border-color:#bfdbfe; color:#3b82f6;">
                  <i data-lucide="receipt" style="width:16px; height:16px;"></i>
                </div>
                <div class="tms-timeline-content">
                  <div class="tms-timeline-title">Fee Receipts Synchronized with Accounts Ledger</div>
                  <div class="tms-timeline-meta">
                    <span>Finance Cash Counter</span>
                    <span>•</span>
                    <span>Today, 10:15 AM</span>
                  </div>
                </div>
              </div>

              <div class="tms-timeline-item">
                <div class="tms-timeline-badge" style="background:#fffbeb; border-color:#fde68a; color:#f59e0b;">
                  <i data-lucide="clipboard-pen" style="width:16px; height:16px;"></i>
                </div>
                <div class="tms-timeline-content">
                  <div class="tms-timeline-title">New Online Admission Application Received</div>
                  <div class="tms-timeline-meta">
                    <span>${applications.length ? applications.length + ' Total Applications' : 'Under Verification'}</span>
                    <span>•</span>
                    <span>Yesterday</span>
                  </div>
                </div>
              </div>

              <div class="tms-timeline-item">
                <div class="tms-timeline-badge" style="background:#f5f3ff; border-color:#ddd6fe; color:#8b5cf6;">
                  <i data-lucide="shield-check" style="width:16px; height:16px;"></i>
                </div>
                <div class="tms-timeline-content">
                  <div class="tms-timeline-title">Campus Geofence Security Perimeter Verified</div>
                  <div class="tms-timeline-meta">
                    <span>300m Radius GPS Active</span>
                    <span>•</span>
                    <span>Continuous</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Institution Profile -->
          <div class="card">
            <div class="card-header">
              <h3 class="card-title" style="display:flex; align-items:center; gap:8px;">
                <i data-lucide="building" style="width:18px; height:18px; color:#1A659F;"></i>
                Institution Profile &amp; Campus Status
              </h3>
              <span class="badge badge-info">Dakshin Dinajpur</span>
            </div>
            <div style="font-size: 0.88rem; line-height: 1.65;">
              <div style="padding-bottom: 12px; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); display:flex; align-items:flex-start; gap:10px;">
                <i data-lucide="file-check-2" style="width:18px; height:18px; color:#1A659F; flex-shrink:0; margin-top:3px;"></i>
                <div>
                  <strong>Official Registration / Trust:</strong>
                  <div style="color:var(--text-secondary); font-size:0.84rem;">Regd. No. IV 01894/2011 • Run by Thaiba Heritage, Kolkata</div>
                </div>
              </div>

              <div style="padding-bottom: 12px; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); display:flex; align-items:flex-start; gap:10px;">
                <i data-lucide="map-pin" style="width:18px; height:18px; color:#3b82f6; flex-shrink:0; margin-top:3px;"></i>
                <div>
                  <strong>Campus Location:</strong>
                  <div style="color:var(--text-secondary); font-size:0.84rem;">Baghait, Tapan, Dakshin Dinajpur, West Bengal 733127</div>
                </div>
              </div>

              <div style="padding-bottom: 12px; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); display:flex; align-items:flex-start; gap:10px;">
                <i data-lucide="phone" style="width:18px; height:18px; color:#f59e0b; flex-shrink:0; margin-top:3px;"></i>
                <div>
                  <strong>Institutional Contact &amp; Support:</strong>
                  <div style="color:var(--text-secondary); font-size:0.84rem;">+91 8653382851 / +91 8167782851 • tps@thaibagarden.com</div>
                </div>
              </div>

              <div style="display:flex; align-items:flex-start; gap:10px;">
                <i data-lucide="user-check" style="width:18px; height:18px; color:#8b5cf6; flex-shrink:0; margin-top:3px;"></i>
                <div>
                  <strong>Super Administrator:</strong>
                  <div style="color:var(--text-secondary); font-size:0.84rem;">BASITH ADANY (${TMS_CONFIG.superAdminEmail})</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Privacy Eye Toggle (TPSH Adaptation)
    const eyeBtn = container.querySelector('#m-hero-eye-toggle');
    if (eyeBtn) {
      eyeBtn.addEventListener('click', () => {
        const cur = localStorage.getItem('tms_privacy_mode') === 'true';
        const next = !cur;
        localStorage.setItem('tms_privacy_mode', String(next));

        const valEl = container.querySelector('#m-hero-val');
        const turnEl = container.querySelector('#m-hero-turnout-val');
        const staffEl = container.querySelector('#m-hero-staff-val');
        const feeEl = container.querySelector('#m-hero-fee-val');

        if (valEl) valEl.textContent = next ? '••••' : totalStudentCount;
        if (turnEl) turnEl.textContent = next ? '••%' : `${attPercent}%`;
        if (staffEl) staffEl.textContent = next ? '••' : `${staff.length} Active`;
        if (feeEl) feeEl.textContent = next ? '₹ ••••••' : `₹ ${totalCollected.toLocaleString()}`;

        eyeBtn.innerHTML = next 
          ? '<i data-lucide="eye-off" style="width:18px; height:18px;"></i>' 
          : '<i data-lucide="eye" style="width:18px; height:18px;"></i>';
        UIComponents.refreshIcons();
      });
    }

    // Central Directorate Campus Console Drill-down
    container.querySelectorAll('.btn-drill-school').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const schId = e.currentTarget.dataset.id;
        if (schId) {
          const switched = institutionService.setActiveSchoolId(schId);
          UIComponents.showToast(`Switched operating console to ${switched.name}`, 'success');
          this.renderBranchSwitcher();
          this.handleRoute();
        }
      });
    });

    // Central Add New Campus Modal trigger
    const addCampusBtn = container.querySelector('#btn-central-add-school');
    if (addCampusBtn) {
      addCampusBtn.addEventListener('click', () => {
        window.location.hash = '#/institution';
        setTimeout(() => {
          InstitutionModule.openSchoolModal(null, document.getElementById('app-viewport'));
        }, 200);
      });
    }

    // Return to Central Group HQ button
    const returnHqBtn = container.querySelector('#btn-return-central-hq');
    if (returnHqBtn) {
      returnHqBtn.addEventListener('click', () => {
        institutionService.setActiveSchoolId('all');
        UIComponents.showToast('Returned to Central Management Directorate', 'info');
        this.renderBranchSwitcher();
        this.handleRoute();
      });
    }

    // Campus View Toggle (Cards vs Table)
    const cardsView = container.querySelector('#campus-cards-view');
    const tableView = container.querySelector('#campus-table-view');
    container.querySelectorAll('.btn-campus-toggle').forEach(toggleBtn => {
      toggleBtn.addEventListener('click', () => {
        const mode = toggleBtn.dataset.view;
        container.querySelectorAll('.btn-campus-toggle').forEach(b => {
          if (b.dataset.view === mode) {
            b.style.background = '#1A659F';
            b.style.color = '#ffffff';
          } else {
            b.style.background = 'transparent';
            b.style.color = '#64748b';
          }
        });
        if (cardsView && tableView) {
          if (mode === 'cards') {
            cardsView.style.display = 'grid';
            tableView.style.display = 'none';
          } else {
            cardsView.style.display = 'none';
            tableView.style.display = 'block';
          }
        }
      });
    });

    // Principal Executive Pulse Briefing Modal (Live ERP Data • Anek Malayalam • Exportable PDF)
    const pulseBtn = container.querySelector('#btn-print-morning-pulse');
    if (pulseBtn) {
      pulseBtn.addEventListener('click', async () => {
        const now = new Date();
        const hr = now.getHours();
        const periodLabel = hr < 12 ? 'Morning' : (hr < 17 ? 'Afternoon' : 'Evening');
        const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const dateStr = formatDateDDMMYYYY(now);
        const timeStr = formatTime12h(now);
        const activeSchool = institutionService.getActiveSchool?.() || {};
        const isCentralPulse = Boolean(institutionService.isCentralManagementMode?.());
        const campusName = isCentralPulse
          ? 'TGCIS Central Directorate'
          : (activeSchool.shortName || activeSchool.name || 'TGCIS Majhikhanda');
        const rawPrincipal = activeSchool.principal || '';
        const isChouminiCampus = String(activeSchool.id || '').toLowerCase().includes('choumini') || String(activeSchool.code || '').toLowerCase().includes('choumini');
        const principalName = isCentralPulse
          ? 'BASITH ADANY'
          : ((!rawPrincipal || /suhair/i.test(rawPrincipal))
              ? (isChouminiCampus ? 'Murshid Alimi' : 'NASEEB NURANI')
              : rawPrincipal);
        const principalTitle = isCentralPulse
          ? 'Executive Director • Central Office'
          : (isChouminiCampus ? 'Principal • TGCIS Choumini' : 'Principal • TGCIS-MAJHIKHANDA');
        const founderName = 'SUHAIRUDHEEN NURANI';

        const [
          liveLeaves,
          liveGenSessions,
          liveAdmissions,
          liveExams,
          livePmTx
        ] = await Promise.all([
          dbService.select('student_leaves').catch(() => []),
          dbService.select('general_attendance_sessions').catch(() => []),
          dbService.select('induccion_passed_candidates').catch(() => []),
          dbService.select('exam_timetable').catch(() => []),
          dbService.select('pocket_money_transactions').catch(() => [])
        ]);

        const totalStu = (students || []).length;
        const activeLeaves = (liveLeaves || []).filter((l) => l.status === 'APPROVED_ON_LEAVE' && !l.actualReturn);
        const sickStudents = (students || []).filter((s) => Boolean(s.isSick));
        const faceEnrolled = (students || []).filter((s) => Boolean(s.faceIdEnrolled || s.faceToken || s.face_token)).length;
        const nfcEnrolled = (students || []).filter((s) => Boolean(s.rfidCardId || s.rfid_uid || s.nfcUid || s.nfc_uid)).length;
        const orphansCount = (students || []).filter((s) => Boolean(s.isOrphan || s.is_orphan || String(s.category || '').toUpperCase() === 'ORPHAN')).length;

        const todayGen = (liveGenSessions || []).filter((g) => g.date === todayIso);
        const pendingAdm = (liveAdmissions || []).filter((c) => !['approved', 'rejected'].includes(String(c.pipelineStage || '').toLowerCase()));
        const upcomingExams = (liveExams || [])
          .filter((e) => e.examDate && e.examDate >= todayIso)
          .sort((a, b) => String(a.examDate).localeCompare(String(b.examDate)));
        const nextExamDate = upcomingExams[0]?.examDate || null;
        const nextExamPapers = nextExamDate ? upcomingExams.filter((e) => e.examDate === nextExamDate) : [];

        let pmIn = 0, pmOut = 0;
        (livePmTx || []).forEach((tx) => {
          if (tx.status && tx.status !== 'verified') return;
          if (tx.txType === 'credit') pmIn += Number(tx.amount || 0);
          else if (tx.txType === 'debit') pmOut += Number(tx.amount || 0);
        });
        const pmNet = pmIn - pmOut;

        const absentCount = Math.max(0, totalStu - presentStudents - activeLeaves.length - sickStudents.length);
        const directives = [];
        if (activeLeaves.length > 0) directives.push(`${activeLeaves.length} student(s) currently out on approved Gate Pass / Leave — pending return verification.`);
        if (sickStudents.length > 0) directives.push(`${sickStudents.length} student(s) currently registered in Sickbay / Infirmary requiring follow-up.`);
        if (pendingAdm.length > 0) directives.push(`${pendingAdm.length} admission intake candidate(s) awaiting completion across Desk 1–3.`);
        const missingBio = Math.max(0, totalStu - faceEnrolled);
        if (missingBio > 0) directives.push(`${missingBio} of ${totalStu} student(s) pending Face ID / biometric enrollment.`);
        if (totalDue > 0) directives.push(`Outstanding academic fee dues stand at ₹${Number(totalDue).toLocaleString('en-IN')} — follow up via Finance & Accounts.`);
        else directives.push(`All academic fee invoices are currently settled with zero pending balance.`);
        if (nextExamDate) directives.push(`Next examination scheduled on ${formatDateDDMMYYYY(nextExamDate)} (${nextExamPapers.length} paper(s)).`);
        if (todayGen.length > 0) directives.push(`${todayGen.length} General Attendance session(s) completed today.`);
        else directives.push(`No General Attendance session logged yet today — use Attendance → General Attendance.`);

        const pulseDocHtml = `
          <div id="morning-pulse-print" style="position:relative; overflow:hidden; background:#ffffff; color:#0f172a; padding:22px; border:2px solid #1A659F; border-radius:14px; font-family:'Anek Malayalam',system-ui,-apple-system,sans-serif !important;">
            ${renderPdfWatermarkImg(0.04, 280)}
            ${renderPdfBrandHeader({
              compact: true,
              logoSize: 54,
              badge: `${periodLabel} Pulse`,
              date: dateStr,
              refNo: `${timeStr}`,
              campusLabel: campusName,
              docTitle: `${periodLabel} Executive Campus Pulse Briefing`,
              docSubtitle: `${campusName} • Office of the Principal • Generated ${dateStr}, ${timeStr}`
            })}

            <!-- Primary KPI Grid -->
            <div style="position:relative; z-index:1; display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 155px), 1fr)); gap:10px; margin-bottom:14px;">
              <div style="background:linear-gradient(135deg, #0B2239 0%, #1A659F 100%); color:#ffffff; padding:13px 14px; border-radius:12px;">
                <div style="font-size:0.65rem; font-weight:700; color:#BAE6FD; text-transform:uppercase; letter-spacing:0.06em;">Student Muster</div>
                <div style="font-size:1.45rem; font-weight:900; line-height:1.15; margin:2px 0;">${attPercent}% Present</div>
                <div style="font-size:0.74rem; color:#E0F2FE;">${presentStudents} / ${totalStu} Enrolled</div>
                <div style="height:5px; background:rgba(255,255,255,0.2); border-radius:999px; margin-top:7px; overflow:hidden;">
                  <div style="height:100%; width:${Math.min(100, Number(attPercent) || 0)}%; background:#38BDF8; border-radius:999px;"></div>
                </div>
              </div>

              <div style="background:#F8FAFC; border:1.5px solid #E2E8F0; padding:13px 14px; border-radius:12px;">
                <div style="font-size:0.65rem; font-weight:800; color:#64748B; text-transform:uppercase; letter-spacing:0.05em;">Status Breakdown</div>
                <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:5px; margin-top:6px; text-align:center;">
                  <div style="background:#FEF2F2; border-radius:8px; padding:4px 2px;"><div style="font-size:0.58rem; font-weight:800; color:#B91C1C;">UNMARK</div><div style="font-size:0.98rem; font-weight:900; color:#DC2626;">${absentCount}</div></div>
                  <div style="background:#FFFBEB; border-radius:8px; padding:4px 2px;"><div style="font-size:0.58rem; font-weight:800; color:#B45309;">LEAVE</div><div style="font-size:0.98rem; font-weight:900; color:#D97706;">${activeLeaves.length}</div></div>
                  <div style="background:#FFF1F2; border-radius:8px; padding:4px 2px;"><div style="font-size:0.58rem; font-weight:800; color:#BE123C;">SICK</div><div style="font-size:0.98rem; font-weight:900; color:#E11D48;">${sickStudents.length}</div></div>
                </div>
              </div>

              <div style="background:#F8FAFC; border:1.5px solid #E2E8F0; padding:13px 14px; border-radius:12px;">
                <div style="font-size:0.65rem; font-weight:800; color:#64748B; text-transform:uppercase; letter-spacing:0.05em;">Faculty &amp; Staff</div>
                <div style="font-size:1.38rem; font-weight:900; color:#1A659F; line-height:1.15; margin:2px 0;">${(staff || []).length} Active</div>
                <div style="font-size:0.74rem; color:#475569;">${orphansCount} orphan-support students</div>
              </div>

              <div style="background:#F8FAFC; border:1.5px solid #E2E8F0; padding:13px 14px; border-radius:12px;">
                <div style="font-size:0.65rem; font-weight:800; color:#64748B; text-transform:uppercase; letter-spacing:0.05em;">Academic Fees</div>
                <div style="font-size:1.38rem; font-weight:900; color:#059669; line-height:1.15; margin:2px 0;">₹${Number(totalCollected || 0).toLocaleString('en-IN')}</div>
                <div style="font-size:0.74rem; color:#475569;">₹${Number(totalDue || 0).toLocaleString('en-IN')} pending dues</div>
              </div>

              <div style="background:#F8FAFC; border:1.5px solid #E2E8F0; padding:13px 14px; border-radius:12px;">
                <div style="font-size:0.65rem; font-weight:800; color:#64748B; text-transform:uppercase; letter-spacing:0.05em;">Biometrics &amp; IDs</div>
                <div style="font-size:1.25rem; font-weight:900; color:#0B2239; line-height:1.2; margin:2px 0;">Face: ${faceEnrolled}/${totalStu}</div>
                <div style="font-size:0.74rem; color:#475569;">NFC Bound: <strong>${nfcEnrolled}</strong></div>
              </div>

              <div style="background:#F8FAFC; border:1.5px solid #E2E8F0; padding:13px 14px; border-radius:12px;">
                <div style="font-size:0.65rem; font-weight:800; color:#64748B; text-transform:uppercase; letter-spacing:0.05em;">Intake &amp; Exams</div>
                <div style="font-size:1.22rem; font-weight:900; color:#1A659F; line-height:1.2; margin:2px 0;">${pendingAdm.length} Pending Intake</div>
                <div style="font-size:0.74rem; color:#475569;">${nextExamDate ? `Next Exam: ${esc(formatDateDDMMYYYY(nextExamDate))}` : 'No upcoming exams'}</div>
              </div>
            </div>

            <!-- Today's General Attendance Sessions -->
            ${todayGen.length ? `
              <div style="position:relative; z-index:1; border:1px solid #BFDBFE; background:#F4F8FC; border-radius:10px; padding:11px 14px; margin-bottom:12px;">
                <div style="font-size:0.72rem; font-weight:800; color:#1A659F; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">Today's General Attendance Sessions (${todayGen.length})</div>
                <div style="display:flex; flex-direction:column; gap:5px;">
                  ${todayGen.slice(0, 5).map((g) => {
                    const c = g.counts || { present: 0, absent: 0, leave: 0, sick: 0, total: 0 };
                    return `<div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; font-size:0.78rem; padding:4px 8px; background:#FFFFFF; border:1px solid #DBEAFE; border-radius:7px;">
                      <strong>${esc(g.sessionName)}</strong>
                      <span style="color:#475569;">${esc(g.levelScope === 'ALL' ? 'All Students' : (g.levelScope || ''))} • ${esc(g.time ? formatTime12h(g.time) : '')}</span>
                      <span style="font-weight:800; color:#059669;">P:${c.present} <span style="color:#DC2626;">A:${c.absent}</span> <span style="color:#D97706;">L:${c.leave || 0}</span> <span style="color:#E11D48;">S:${c.sick || 0}</span></span>
                    </div>`;
                  }).join('')}
                </div>
              </div>
            ` : ''}

            <!-- Separate Pocket Money Custody Strip -->
            ${pmIn > 0 || pmOut > 0 ? `
              <div style="position:relative; z-index:1; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:8px 13px; background:#EEF5FA; border:1px solid #CBD5E1; border-radius:9px; font-size:0.76rem; margin-bottom:12px;">
                <strong style="color:#0B2239;">Pocket Money Custody (Separate from Fees)</strong>
                <span>Collected: <strong>₹${pmIn.toLocaleString('en-IN')}</strong> • Issued: <strong>₹${pmOut.toLocaleString('en-IN')}</strong> • Balance Held: <strong style="color:#1A659F;">₹${pmNet.toLocaleString('en-IN')}</strong></span>
              </div>
            ` : ''}

            <!-- Live Directives -->
            <div style="position:relative; z-index:1; border:1.5px solid #E2E8F0; border-left:4px solid #1A659F; border-radius:10px; padding:12px 15px; margin-bottom:18px; background:#FFFFFF;">
              <strong style="color:#0B2239; font-size:0.84rem; display:block; margin-bottom:6px; text-transform:uppercase; letter-spacing:0.03em;">Live Actionable Campus Directives</strong>
              <ul style="font-size:0.8rem; color:#334155; margin:0; padding-left:18px; line-height:1.6;">
                ${directives.map((d) => `<li>${esc(d)}</li>`).join('')}
              </ul>
            </div>

            <!-- Signatories -->
            <div style="position:relative; z-index:1; display:flex; justify-content:space-between; align-items:flex-end; flex-wrap:wrap; gap:20px; padding-top:26px; font-size:0.8rem; text-align:center;">
              <div style="flex:1; min-width:140px;">
                <div style="border-bottom:1.5px solid #0B2239; margin-bottom:5px; height:24px;"></div>
                <strong style="color:#0B2239;">${esc(founderName)}</strong>
                <div style="font-size:0.7rem; color:#64748B;">Founder</div>
              </div>
              <div style="flex:1; min-width:140px;">
                <div style="border-bottom:1.5px solid #0B2239; margin-bottom:5px; height:24px;"></div>
                <strong style="color:#1A659F;">${esc(principalName)}</strong>
                <div style="font-size:0.7rem; color:#64748B;">${esc(principalTitle)}</div>
              </div>
            </div>

            ${renderPdfMiniFooter({ campusLabel: campusName, note: `${periodLabel} Executive Pulse Briefing`, marginTop: '16px' })}
          </div>
        `;

        UIComponents.openModal({
          title: `Principal's ${periodLabel} Campus Pulse Briefing`,
          maxWidth: '780px',
          bodyHtml: `<div style="font-family:'Anek Malayalam',system-ui,sans-serif !important;">${pulseDocHtml}</div>`,
          footerHtml: `
            <button type="button" class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
            <button type="button" class="btn btn-primary" id="btn-pulse-export-pdf" style="background:linear-gradient(135deg, #1A659F 0%, #134e7a 100%); border:none; font-weight:700;"><i data-lucide="printer"></i> Print / Save A4 PDF</button>
          `
        });

        document.getElementById('btn-pulse-export-pdf')?.addEventListener('click', () => {
          exportPdf(`${periodLabel} Campus Pulse Briefing`, pulseDocHtml, {
            filename: `Campus-Pulse-${periodLabel}-${todayIso}`,
            category: 'RPT',
            showHeader: false,
            showFooter: false
          });
        });

        UIComponents.refreshIcons();
      });
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.tmsApp = new AppController();
});
