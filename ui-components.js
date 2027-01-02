/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — UI Components & Theme Engine
 */

import { enhanceSelect, enhanceAllSelects, startGlobalSelectObserver } from './dropdown-enhancer.js?v=34';
import { enhanceTabRailsAsDropdowns } from './tab-dropdown.js?v=51';
import { enhanceDatePicker, enhanceAllDatePickers, startGlobalDatePickerObserver } from './datepicker-enhancer.js';
import { enhanceTimePicker, enhanceAllTimePickers, startGlobalTimePickerObserver } from './timepicker-enhancer.js';

export class UIComponents {
  /**
   * Escape untrusted values before interpolating them into HTML templates.
   * Prevents stored/reflected XSS from user- or staff-supplied data.
   */
  static escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  static initTheme() {
    // Restore INDUCCION Dark Hall Mode preference (TGCIS Royal Blue OLED dark palette)
    document.body.classList.remove('dark');
    const isDark = localStorage.getItem('tgcis_dark_mode') === 'true';
    document.documentElement.classList.toggle('dark-hall-mode', isDark);
    document.body.classList.toggle('dark-hall-mode', isDark);
    localStorage.setItem('tms_theme', isDark ? 'dark' : 'light');

    const savedColor = localStorage.getItem('tms_color_theme') || 'Gold';
    const activeColor = (savedColor === 'oled') ? 'Gold' : savedColor;

    document.documentElement.setAttribute('data-theme', activeColor);
    document.body.setAttribute('data-theme', activeColor);
    localStorage.setItem('tms_color_theme', activeColor);

    this.installGlobalInterceptors();
    startGlobalSelectObserver();
    startGlobalDatePickerObserver();
    startGlobalTimePickerObserver();
  }

  static enhanceSelect(el) {
    enhanceSelect(el);
  }

  static enhanceAllSelects(root = document) {
    enhanceAllSelects(root);
  }

  static initCustomSelects() {
    startGlobalSelectObserver();
  }

  static enhanceDatePicker(el) {
    enhanceDatePicker(el);
  }

  static enhanceAllDatePickers(root = document) {
    enhanceAllDatePickers(root);
  }

  static initDatePickers() {
    startGlobalDatePickerObserver();
  }

  static enhanceTimePicker(el) {
    enhanceTimePicker(el);
  }

  static enhanceAllTimePickers(root = document) {
    enhanceAllTimePickers(root);
  }

  static initTimePickers() {
    startGlobalTimePickerObserver();
  }

  static installGlobalInterceptors() {
    if (typeof window === 'undefined' || window._tmsPopupsInstalled) return;
    window._tmsPopupsInstalled = true;

    // Intercept native browser alert with luxury UIComponents modal
    window.alert = (message) => {
      this.alert({
        title: 'Campus Notification',
        message: String(message || ''),
        buttonText: 'Got It',
        type: 'info',
        icon: 'info'
      });
    };
  }

  static setColorTheme(themeName) {
    const valid = ['Gold', 'sapphire', 'burgundy'];
    const chosen = valid.includes(themeName) ? themeName : 'Gold';
    
    document.body.classList.remove('dark');
    localStorage.setItem('tms_theme', 'light');
    document.documentElement.setAttribute('data-theme', chosen);
    document.body.setAttribute('data-theme', chosen);
    localStorage.setItem('tms_color_theme', chosen);

    const names = {
      Gold: 'Thaiba Gold (Classic Institutional)',
      sapphire: 'Royal Sapphire (Academic Blue)',
      burgundy: 'Noble Burgundy (Regal Crimson)'
    };
    this.showToast(`Active Theme: ${names[chosen]} (Premium Light Edition)`, 'success');
  }

  static toggleTheme() {
    const isDark = !document.documentElement.classList.contains('dark-hall-mode');
    document.documentElement.classList.toggle('dark-hall-mode', isDark);
    document.body.classList.toggle('dark-hall-mode', isDark);
    localStorage.setItem('tgcis_dark_mode', isDark ? 'true' : 'false');
    localStorage.setItem('tms_theme', isDark ? 'dark' : 'light');
    this.updateThemeButton();
    this.showToast(isDark ? 'Dark Hall Mode enabled' : 'Light Mode enabled', 'info');
    return isDark;
  }

  static updateThemeButton() {
    const btn = document.getElementById('btn-dark-mode-toggle');
    if (!btn) return;
    const isDark = document.documentElement.classList.contains('dark-hall-mode');
    btn.title = isDark ? 'Switch to Light Mode' : 'Switch to Dark Hall Mode';
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = isDark
      ? '<i data-lucide="sun" style="color:#38bdf8;"></i>'
      : '<i data-lucide="moon"></i>';
    this.refreshIcons();
  }

  /**
   * Universal Tab Rail Enhancer
   * Equips every tab bar and sub-tab rail with circular < and > buttons,
   * smooth mouse-wheel horizontal scrolling, and auto-centering on click.
   */
  static initTabRails(root = document) {
    if (!root) return;
    enhanceTabRailsAsDropdowns(root);
    return;
  }

  static refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      if (this._iconRaf) cancelAnimationFrame(this._iconRaf);
      this._iconRaf = requestAnimationFrame(() => {
        try { 
          window.lucide.createIcons(); 
          this.initTabRails();
        } catch (e) { /* ignore */ }
      });
    }
  }

  static showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = 'toast';
    
    let icon = 'info';
    let color = '#3b82f6';
    if (type === 'success') { icon = 'check-circle'; color = '#10b981'; }
    if (type === 'warning') { icon = 'alert-triangle'; color = '#f59e0b'; }
    if (type === 'danger' || type === 'error') { icon = 'alert-octagon'; color = '#ef4444'; }

    toast.innerHTML = `
      <i data-lucide="${icon}" style="color: ${color}; width: 20px; height: 20px;"></i>
      <span style="font-weight: 500;">${this.escapeHtml(message)}</span>
    `;

    container.appendChild(toast);
    this.refreshIcons();

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  static openModal({ title, bodyHtml, footerHtml = '', maxWidth = '', size = '' }) {
    let overlay = document.getElementById('global-modal-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'global-modal-overlay';
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal-window">
          <div class="card-header modal-header-row" style="margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; flex-wrap: nowrap; gap: 12px;">
            <h3 class="card-title" id="global-modal-title" style="margin: 0; display: flex; align-items: center; gap: 10px;"></h3>
            <button class="icon-btn" id="global-modal-close" title="Close" style="flex-shrink: 0;"><i data-lucide="x"></i></button>
          </div>
          <div id="global-modal-body" style="margin-bottom: 20px;"></div>
          <div id="global-modal-footer" style="display: flex; justify-content: flex-end; gap: 10px;"></div>
        </div>
      `;
      document.body.appendChild(overlay);

      overlay.querySelector('#global-modal-close').addEventListener('click', () => {
        this.closeModal();
      });

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay || e.target.closest?.('[data-modal-close], [data-close-modal], [data-dismiss="modal"]')) {
          this.closeModal();
        }
      });
    }

    const modalWin = overlay.querySelector('.modal-window');
    if (modalWin) {
      const sizeMap = { sm: '460px', md: '680px', lg: '920px', xl: 'min(1280px, 96vw)' };
      modalWin.style.maxWidth = maxWidth || sizeMap[String(size || '').toLowerCase()] || '680px';
    }

    const titleEl = document.getElementById('global-modal-title');
    if (titleEl) {
      if (typeof title === 'string' && title.includes('<') && title.includes('>')) {
        titleEl.innerHTML = title;
      } else {
        titleEl.textContent = title || '';
      }
    }
    document.getElementById('global-modal-body').innerHTML = bodyHtml;
    
    const footerEl = document.getElementById('global-modal-footer');
    if (footerEl) {
      if (footerHtml && footerHtml.trim()) {
        footerEl.innerHTML = footerHtml;
        footerEl.style.display = 'flex';
      } else {
        footerEl.innerHTML = '';
        footerEl.style.display = 'none';
      }
    }

    overlay.classList.add('active');
    this.refreshIcons();
  }

  static closeModal() {
    const overlay = document.getElementById('global-modal-overlay');
    if (overlay) {
      overlay.classList.remove('active');
    }
  }

  static showModal({
    title,
    content,
    bodyHtml,
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    showConfirm = true,
    showCancel = true,
    onConfirm = null,
    onCancel = null,
    maxWidth = '680px'
  }) {
    const finalBody = content || bodyHtml || '';
    const footerButtons = [];
    if (showCancel) {
      footerButtons.push(`<button type="button" class="btn btn-secondary" id="tms-modal-btn-cancel">${this.escapeHtml(cancelText)}</button>`);
    }
    if (showConfirm) {
      footerButtons.push(`<button type="button" class="btn btn-primary" id="tms-modal-btn-confirm">${this.escapeHtml(confirmText)}</button>`);
    }
    this.openModal({
      title,
      bodyHtml: finalBody,
      footerHtml: footerButtons.join(' '),
      maxWidth
    });

    const cancelBtn = document.getElementById('tms-modal-btn-cancel');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        this.closeModal();
        if (typeof onCancel === 'function') onCancel();
      });
    }

    const confirmBtn = document.getElementById('tms-modal-btn-confirm');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', async () => {
        if (typeof onConfirm === 'function') {
          const res = await onConfirm();
          if (res === false) return;
        }
        this.closeModal();
      });
    }
  }

  static renderLoading(message = 'Loading verified records...') {
    return `
      <div class="tms-animated-loader" style="padding: 48px 20px; text-align: center;">
        <div class="tms-loader-emblem-wrap" style="position: relative; width: 72px; height: 72px; margin: 0 auto 16px;">
          <div class="tms-loader-aura"></div>
          <img src="./tps-logo.png" alt="Thaiba College of Integrated Studies" class="tms-loader-img" style="width: 58px; height: 58px; object-fit: contain; position: relative; z-index: 2;">
        </div>
        <div class="tms-loader-text" style="font-family: var(--font-display, 'Anek Malayalam', sans-serif); font-weight: 700; color: #1A659F; font-size: 0.92rem; letter-spacing: 0.02em;">
          ${this.escapeHtml(message)}
        </div>
      </div>
    `;
  }

  static renderKpiCard({ title, value, icon, color = 'blue', subtitle = '', trend = null, progress = null }) {
    const esc = this.escapeHtml;
    let trendHtml = '';
    if (trend) {
      const isUp = trend.direction === 'up' || trend.value > 0;
      const trendColor = isUp ? 'text-success' : 'text-danger';
      const trendIcon = isUp ? 'trending-up' : 'trending-down';
      trendHtml = `
        <div class="kpi-trend ${trendColor}" style="display:inline-flex; align-items:center; gap:3px; font-size:0.75rem; font-weight:700; margin-top:4px;">
          <i data-lucide="${trendIcon}" style="width:13px; height:13px;"></i>
          <span>${esc(trend.label || (isUp ? '+' : '') + trend.value + '%')}</span>
        </div>
      `;
    }

    let progressHtml = '';
    if (progress !== null && progress !== undefined) {
      const pct = Math.min(100, Math.max(0, Number(progress) || 0));
      progressHtml = `
        <div class="kpi-progress-wrap" style="margin-top: 8px;">
          <div style="display:flex; justify-content:space-between; font-size:0.7rem; color:var(--text-secondary); margin-bottom:3px; font-weight:600;">
            <span>Progress</span>
            <span>${pct}%</span>
          </div>
          <div style="height:5px; background:var(--bg-canvas-subtle); border-radius:9999px; overflow:hidden;">
            <div style="width:${pct}%; height:100%; background:var(--primary); border-radius:9999px; transition:width 0.8s ease;"></div>
          </div>
        </div>
      `;
    }

    return `
      <div class="kpi-card" tabindex="0">
        <div class="kpi-icon kpi-${color}">
          <i data-lucide="${icon}"></i>
        </div>
        <div class="kpi-meta" style="flex:1; min-width:0;">
          <h3 class="kpi-value">${esc(value)}</h3>
          <p class="kpi-title">${esc(title)}</p>
          ${subtitle ? `<span class="kpi-subtitle" style="font-size: 0.72rem; color: var(--text-secondary);">${esc(subtitle)}</span>` : ''}
          ${trendHtml}
          ${progressHtml}
        </div>
      </div>
    `;
  }

  /**
   * Render standardized Page Header with title, breadcrumb, subtitle and action buttons.
   */
  static renderPageHeader({ title, subtitle = '', breadcrumbs = [], actionsHtml = '', actions = '', badge = '', icon = '' }) {
    const esc = this.escapeHtml;

    // Auto-detect module icon if not explicitly provided
    let headerIcon = icon;
    if (!headerIcon && title) {
      const t = title.toLowerCase();
      if (t.includes('workspace') || t.includes('my work')) headerIcon = 'briefcase';
      else if (t.includes('student')) headerIcon = 'graduation-cap';
      else if (t.includes('attendance') || t.includes('radar')) headerIcon = 'user-check';
      else if (t.includes('admission')) headerIcon = 'clipboard-pen';
      else if (t.includes('academic') || t.includes('curriculum')) headerIcon = 'book-open';
      else if (t.includes('timetable') || t.includes('schedule')) headerIcon = 'calendar';
      else if (t.includes('finance') || t.includes('fee')) headerIcon = 'credit-card';
      else if (t.includes('exam')) headerIcon = 'award';
      else if (t.includes('homework')) headerIcon = 'notebook-pen';
      else if (t.includes('staff') || t.includes('faculty') || t.includes('payroll')) headerIcon = 'users';
      else if (t.includes('id card') || t.includes('badge')) headerIcon = 'contact-2';
      else if (t.includes('certificate')) headerIcon = 'file-badge';
      else if (t.includes('report') || t.includes('analytics')) headerIcon = 'bar-chart-3';
      else if (t.includes('admin') || t.includes('security')) headerIcon = 'shield-check';
      else if (t.includes('institution') || t.includes('school')) headerIcon = 'school';
      else if (t.includes('communication') || t.includes('message')) headerIcon = 'message-square';
      else if (t.includes('operation')) headerIcon = 'truck';
      else if (t.includes('overview') || t.includes('dashboard')) headerIcon = 'layout-dashboard';
    }

    // Clean empty dashes or placeholder parentheses in subtitle
    const cleanSubtitle = subtitle ? subtitle.replace(/\s*\(\s*[—\-–\s]+\s*\)/g, '').trim() : '';
    const finalActions = actionsHtml || actions || '';

    const breadcrumbsHtml = breadcrumbs.length ? `
      <nav class="tms-breadcrumbs" aria-label="Breadcrumb">
        <ol class="tms-breadcrumbs-list">
          <li>
            <a href="#/dashboard" class="tms-breadcrumb-link">
              <span class="tms-breadcrumb-icon"><i data-lucide="home"></i></span>
              <span>TGCIS ERP</span>
            </a>
          </li>
          ${breadcrumbs.map((b, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            let crumbHtml;
            if (isLast) {
              crumbHtml = `<span class="tms-breadcrumb-current" aria-current="page">${esc(b.label)}</span>`;
            } else if (b.href) {
              crumbHtml = `<a href="${esc(b.href)}" class="tms-breadcrumb-link">${esc(b.label)}</a>`;
            } else {
              crumbHtml = `<span class="tms-breadcrumb-parent">${esc(b.label)}</span>`;
            }
            return `
              <li class="tms-breadcrumb-item">
                <span class="tms-breadcrumb-sep"><i data-lucide="chevron-right"></i></span>
                ${crumbHtml}
              </li>
            `;
          }).join('')}
        </ol>
      </nav>
    ` : '';

    return `
      <div class="tms-page-header">
        ${breadcrumbsHtml ? `
          <div class="tms-page-header-topbar">
            ${breadcrumbsHtml}
          </div>
        ` : ''}
        <div class="tms-page-header-main">
          <div class="tms-page-header-identity">
            ${headerIcon ? `
              <div class="tms-page-header-icon" title="${esc(title)}">
                <i data-lucide="${esc(headerIcon)}"></i>
              </div>
            ` : ''}
            <div class="tms-page-header-headings">
              <div class="tms-page-title-row">
                <h1 class="tms-page-title">${esc(title)}</h1>
                ${badge ? `<span class="tms-page-badge">${badge}</span>` : ''}
              </div>
              ${cleanSubtitle ? `<p class="tms-page-subtitle">${esc(cleanSubtitle)}</p>` : ''}
            </div>
          </div>
          ${finalActions ? `<div class="tms-page-actions">${finalActions}</div>` : ''}
        </div>
      </div>
    `;
  }

  /**
   * Render standardized filter toolbar with search, filters and export actions.
   */
  static renderToolbar({ searchId = '', searchPlaceholder = 'Search records...', filtersHtml = '', actionsHtml = '' }) {
    const esc = this.escapeHtml;
    return `
      <div class="tms-filter-toolbar">
        <div class="tms-toolbar-left">
          ${searchId ? `
            <div class="tms-toolbar-search">
              <i data-lucide="search" class="tms-search-icon"></i>
              <input type="text" class="form-input tms-search-input" id="${esc(searchId)}" placeholder="${esc(searchPlaceholder)}">
            </div>
          ` : ''}
          ${filtersHtml ? `<div class="tms-toolbar-filters">${filtersHtml}</div>` : ''}
        </div>
        ${actionsHtml ? `<div class="tms-toolbar-actions">${actionsHtml}</div>` : ''}
      </div>
    `;
  }

  /**
   * Render illustrated Empty State', title = 'No records found', description = 'There are no records matching your selected filters or criteria.', actionHtml = '' }) {
    const esc = this.escapeHtml;
    return `
      <div class="tms-empty-state" style="padding: 48px 24px; text-align: center; background: #ffffff; border-radius: 16px; border: 1.5px dashed var(--border-color); margin: 16px 0;">
        <div style="width: 64px; height: 64px; border-radius: 50%; background: rgba(26, 101, 159, 0.08); color: var(--primary); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px;">
          <i data-lucide="${esc(icon)}" style="width: 32px; height: 32px;"></i>
        </div>
        <h3 style="font-size: 1.15rem; font-weight: 700; color: var(--text-primary); margin: 0 0 6px;">${esc(title)}</h3>
        <p style="color: var(--text-secondary); font-size: 0.88rem; max-width: 440px; margin: 0 auto 16px;">${esc(description)}</p>
        ${actionHtml ? `<div>${actionHtml}</div>` : ''}
      </div>
    `;
  }

  /**
   * Render modern skeleton loaders for tables and card grids.
   */
  static renderSkeletonLoader({ type = 'table', rows = 5, cols = 4 } = {}) {
    if (type === 'cards') {
      return `
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px;">
          ${Array(rows).fill(0).map(() => `
            <div class="card tms-skeleton" style="padding: 20px;">
              <div class="skeleton-line" style="width: 40%; height: 16px; margin-bottom: 12px;"></div>
              <div class="skeleton-line" style="width: 80%; height: 24px; margin-bottom: 16px;"></div>
              <div class="skeleton-line" style="width: 60%; height: 12px;"></div>
            </div>
          `).join('')}
        </div>
      `;
    }

    return `
      <div class="table-responsive" style="background:#fff; border-radius:12px; border:1px solid var(--border-color); padding:16px;">
        <div class="skeleton-line" style="width: 100%; height: 36px; margin-bottom: 12px; border-radius:6px;"></div>
        ${Array(rows).fill(0).map(() => `
          <div style="display:flex; gap:12px; margin-bottom:10px;">
            ${Array(cols).fill(0).map(() => `<div class="skeleton-line" style="flex:1; height: 20px; border-radius:4px;"></div>`).join('')}
          </div>
        `).join('')}
      </div>
    `;
  }

  /**
   * Render high-precision responsive SVG Area Chart.
   */
  static renderAreaChart({ id = 'chart-' + Math.random().toString(36).substr(2, 6), data = [], labels = [], height = 180, strokeColor = '#1A659F', fillColor = 'rgba(26, 101, 159, 0.12)', title = '', maxOverride = null, valueSuffix = '' }) {
    if (!data || !data.length) return '';
    const maxVal = maxOverride !== null ? maxOverride : Math.max(...data, 1);
    const minVal = 0;
    const range = (maxVal - minVal) || 1;
    const width = 600;
    const topPad = 24;
    const chartHeight = height - 32;
    const usableH = Math.max(40, chartHeight - topPad);
    const padding = 36;

    const points = data.map((val, idx) => {
      const num = Number(val) || 0;
      const x = padding + (idx / (data.length - 1 || 1)) * (width - 2 * padding);
      const y = chartHeight - ((Math.min(num, maxVal) - minVal) / range) * usableH;
      return { x, y, val: num, label: labels[idx] || `Point ${idx + 1}` };
    });

    const pathD = points.reduce((acc, p, i) => i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`, '');
    const areaD = `${pathD} L ${points[points.length - 1].x} ${chartHeight} L ${points[0].x} ${chartHeight} Z`;
    const gradId = `grad-${id}`;

    return `
      <div class="tms-svg-chart-wrap" id="${id}" style="width:100%; overflow:hidden;">
        ${title ? `<div style="font-weight:700; font-size:0.85rem; color:var(--text-primary); margin-bottom:10px;">${this.escapeHtml(title)}</div>` : ''}
        <svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto; display:block;" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="${gradId}" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28" />
              <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.02" />
            </linearGradient>
          </defs>
          <!-- Grid lines -->
          <line x1="${padding}" y1="${topPad}" x2="${width - padding}" y2="${topPad}" stroke="#CBD5E1" stroke-opacity="0.55" stroke-dasharray="4 4" stroke-width="1" />
          <line x1="${padding}" y1="${topPad + usableH / 2}" x2="${width - padding}" y2="${topPad + usableH / 2}" stroke="#CBD5E1" stroke-opacity="0.55" stroke-dasharray="4 4" stroke-width="1" />
          <line x1="${padding}" y1="${chartHeight}" x2="${width - padding}" y2="${chartHeight}" stroke="#94A3B8" stroke-opacity="0.6" stroke-width="1.4" />

          <!-- Y-axis hints -->
          <text x="${padding - 6}" y="${topPad + 4}" text-anchor="end" font-size="10" font-weight="600" fill="#94A3B8">${maxVal}${valueSuffix}</text>
          <text x="${padding - 6}" y="${topPad + usableH / 2 + 4}" text-anchor="end" font-size="10" font-weight="600" fill="#94A3B8">${Math.round(maxVal / 2)}${valueSuffix}</text>
          <text x="${padding - 6}" y="${chartHeight + 3}" text-anchor="end" font-size="10" font-weight="600" fill="#94A3B8">0</text>

          <!-- Filled area & line -->
          <path d="${areaD}" fill="url(#${gradId})" />
          <path d="${pathD}" fill="none" stroke="${strokeColor}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />

          <!-- Dots & Labels -->
          ${points.map(p => `
            <g class="chart-point-group" tabindex="0">
              <circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#ffffff" stroke="${strokeColor}" stroke-width="2.5" style="cursor:pointer;" />
              ${p.val > 0 ? `<text x="${p.x}" y="${Math.max(12, p.y - 9)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="${strokeColor}">${p.val}${valueSuffix}</text>` : ''}
              <text x="${p.x}" y="${chartHeight + 19}" text-anchor="middle" font-size="11" font-weight="700" fill="#64748B">${this.escapeHtml(p.label)}</text>
              <title>${this.escapeHtml(p.label)}: ${p.val}${valueSuffix}</title>
            </g>
          `).join('')}
        </svg>
      </div>
    `;
  }

  /**
   * Render high-precision responsive SVG Bar Chart.
   */
  static renderBarChart({ id = 'bar-' + Math.random().toString(36).substr(2, 6), data = [], labels = [], height = 180, color = '#1A659F', title = '', valuePrefix = '', valueSuffix = '' }) {
    if (!data || !data.length) return '';
    const maxVal = Math.max(...data, 1);
    const width = 600;
    const topPad = 26;
    const chartHeight = height - 32;
    const usableH = Math.max(40, chartHeight - topPad);
    const padding = 24;
    const barWidth = Math.max(20, Math.min(48, ((width - 2 * padding) / data.length) * 0.56));
    const gap = (width - 2 * padding) / data.length;
    const fmtCompact = (v) => {
      const n = Number(v) || 0;
      if (n >= 100000) return `${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
      if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
      return n.toLocaleString('en-IN');
    };

    return `
      <div class="tms-svg-chart-wrap" id="${id}" style="width:100%; overflow:hidden;">
        ${title ? `<div style="font-weight:700; font-size:0.85rem; color:var(--text-primary); margin-bottom:10px;">${this.escapeHtml(title)}</div>` : ''}
        <svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto; display:block;" preserveAspectRatio="xMidYMid meet">
          <!-- Subtle gridlines & baseline -->
          <line x1="${padding}" y1="${topPad}" x2="${width - padding}" y2="${topPad}" stroke="#CBD5E1" stroke-opacity="0.45" stroke-dasharray="4 4" stroke-width="1" />
          <line x1="${padding}" y1="${topPad + usableH / 2}" x2="${width - padding}" y2="${topPad + usableH / 2}" stroke="#CBD5E1" stroke-opacity="0.45" stroke-dasharray="4 4" stroke-width="1" />
          <line x1="${padding}" y1="${chartHeight}" x2="${width - padding}" y2="${chartHeight}" stroke="#94A3B8" stroke-opacity="0.6" stroke-width="1.4" />
          
          ${data.map((val, idx) => {
            const num = Number(val) || 0;
            const barH = num > 0 ? Math.max(4, (num / maxVal) * usableH) : 0;
            const x = padding + idx * gap + (gap - barWidth) / 2;
            const y = chartHeight - barH;
            return `
              <g class="chart-bar-group" tabindex="0">
                ${barH > 0 ? `<rect x="${x}" y="${y}" width="${barWidth}" height="${barH}" rx="6" fill="${color}" style="cursor:pointer; opacity:0.92;" />` : `<rect x="${x}" y="${chartHeight - 2}" width="${barWidth}" height="2" rx="1" fill="#CBD5E1" />`}
                <text x="${x + barWidth / 2}" y="${(barH > 0 ? y : chartHeight) - 7}" text-anchor="middle" font-size="10.5" font-weight="800" fill="${num > 0 ? color : '#94A3B8'}">${valuePrefix}${fmtCompact(num)}${valueSuffix}</text>
                <text x="${x + barWidth / 2}" y="${chartHeight + 19}" text-anchor="middle" font-size="11" font-weight="700" fill="#64748B">${this.escapeHtml(labels[idx] || '')}</text>
                <title>${this.escapeHtml(labels[idx] || '')}: ${valuePrefix}${num.toLocaleString('en-IN')}${valueSuffix}</title>
              </g>
            `;
          }).join('')}
        </svg>
      </div>
    `;
  }

  /**
   * Animate a numeric counter from 0 or start to target.
   */
  static animateCounter(el, target, duration = 800, prefix = '', suffix = '') {
    if (!el) return;
    const start = 0;
    const startTime = performance.now();
    const update = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // easeOutExpo
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const current = Math.round(start + (target - start) * ease);
      el.innerText = `${prefix}${current.toLocaleString()}${suffix}`;
      if (progress < 1) requestAnimationFrame(update);
    };
    requestAnimationFrame(update);
  }

  /**
   * Premium Asynchronous Confirmation Modal.
   * Completely replaces native browser-side confirm(...) popups with a luxury UI dialog.
   * @param {Object} options
   * @param {string} options.title Modal title
   * @param {string} options.message Prompt / description
   * @param {string} [options.confirmText='Confirm'] Action button label
   * @param {string} [options.cancelText='Cancel'] Cancel button label
   * @param {string} [options.type='danger'] 'danger' | 'warning' | 'primary' | 'success'
   * @param {string} [options.icon='alert-triangle'] Lucide icon name
   * @returns {Promise<boolean>}
   */
  static confirm({
    title = 'Confirm Action',
    message = 'Are you sure you want to proceed?',
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    type = 'danger',
    icon = 'alert-triangle'
  } = {}) {
    return new Promise((resolve) => {
      const existing = document.getElementById('tms-confirm-overlay');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'tms-confirm-overlay';
      overlay.className = 'tms-confirm-overlay';

      let iconColor = '#ef4444';
      let iconBg = 'rgba(239, 68, 68, 0.1)';
      let iconBorder = 'rgba(239, 68, 68, 0.2)';
      let confirmBtnClass = 'btn-danger';

      if (type === 'primary' || type === 'info' || type === 'success') {
        iconColor = '#1A659F';
        iconBg = 'rgba(26, 101, 159, 0.1)';
        iconBorder = 'rgba(26, 101, 159, 0.2)';
        confirmBtnClass = 'btn-primary';
      } else if (type === 'warning') {
        iconColor = '#f59e0b';
        iconBg = 'rgba(245, 158, 11, 0.1)';
        iconBorder = 'rgba(245, 158, 11, 0.2)';
        confirmBtnClass = 'btn-warning';
      }

      overlay.innerHTML = `
        <div class="tms-confirm-box">
          <div class="tms-confirm-icon-wrap" style="background: ${iconBg}; border: 1px solid ${iconBorder}; color: ${iconColor};">
            <i data-lucide="${icon}" style="width: 28px; height: 28px;"></i>
          </div>
          <h3 class="tms-confirm-title">${this.escapeHtml(title)}</h3>
          <p class="tms-confirm-message">${this.escapeHtml(message)}</p>
          <div class="tms-confirm-actions">
            <button type="button" class="btn btn-secondary" id="tms-confirm-cancel">${this.escapeHtml(cancelText)}</button>
            <button type="button" class="btn ${confirmBtnClass}" id="tms-confirm-ok">${this.escapeHtml(confirmText)}</button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);
      this.refreshIcons();

      requestAnimationFrame(() => overlay.classList.add('active'));

      const cleanup = (result) => {
        overlay.classList.remove('active');
        window.removeEventListener('keydown', handleKey);
        setTimeout(() => overlay.remove(), 220);
        resolve(result);
      };

      const handleKey = (e) => {
        if (e.key === 'Escape') cleanup(false);
        if (e.key === 'Enter') cleanup(true);
      };

      window.addEventListener('keydown', handleKey);

      overlay.querySelector('#tms-confirm-cancel').addEventListener('click', () => cleanup(false));
      overlay.querySelector('#tms-confirm-ok').addEventListener('click', () => cleanup(true));
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) cleanup(false);
      });

      setTimeout(() => {
        overlay.querySelector('#tms-confirm-ok')?.focus();
      }, 50);
    });
  }

  /**
   * Premium Asynchronous Alert Modal.
   */
  static alert({
    title = 'Notification',
    message = '',
    buttonText = 'Understood',
    type = 'info',
    icon = 'info'
  } = {}) {
    return new Promise((resolve) => {
      const existing = document.getElementById('tms-confirm-overlay');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'tms-confirm-overlay';
      overlay.className = 'tms-confirm-overlay';

      let iconColor = '#1A659F';
      let iconBg = 'rgba(26, 101, 159, 0.1)';
      let iconBorder = 'rgba(26, 101, 159, 0.2)';

      if (type === 'danger' || type === 'error') {
        iconColor = '#ef4444';
        iconBg = 'rgba(239, 68, 68, 0.1)';
        iconBorder = 'rgba(239, 68, 68, 0.2)';
      } else if (type === 'warning') {
        iconColor = '#f59e0b';
        iconBg = 'rgba(245, 158, 11, 0.1)';
        iconBorder = 'rgba(245, 158, 11, 0.2)';
      }

      overlay.innerHTML = `
        <div class="tms-confirm-box">
          <div class="tms-confirm-icon-wrap" style="background: ${iconBg}; border: 1px solid ${iconBorder}; color: ${iconColor};">
            <i data-lucide="${icon}" style="width: 28px; height: 28px;"></i>
          </div>
          <h3 class="tms-confirm-title">${this.escapeHtml(title)}</h3>
          <p class="tms-confirm-message">${this.escapeHtml(message)}</p>
          <div class="tms-confirm-actions" style="justify-content: center;">
            <button type="button" class="btn btn-primary" id="tms-alert-ok" style="min-width: 140px;">${this.escapeHtml(buttonText)}</button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);
      this.refreshIcons();

      requestAnimationFrame(() => overlay.classList.add('active'));

      const cleanup = () => {
        overlay.classList.remove('active');
        window.removeEventListener('keydown', handleKey);
        setTimeout(() => overlay.remove(), 220);
        resolve();
      };

      const handleKey = (e) => {
        if (e.key === 'Escape' || e.key === 'Enter') cleanup();
      };

      window.addEventListener('keydown', handleKey);
      overlay.querySelector('#tms-alert-ok').addEventListener('click', cleanup);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) cleanup();
      });
    });
  }

  /**
   * Premium Asynchronous Input Prompt Modal (replaces native browser prompt()).
   * Matches TGCIS Royal Blue Light & Dark Hall Mode .tms-confirm-box design.
   */
  static prompt({
    title = 'Enter Value',
    message = '',
    defaultValue = '',
    placeholder = '',
    prefix = '',
    confirmText = 'OK',
    cancelText = 'Cancel',
    type = 'info',
    icon = 'edit-3'
  } = {}) {
    return new Promise((resolve) => {
      const existing = document.getElementById('tms-confirm-overlay');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'tms-confirm-overlay';
      overlay.className = 'tms-confirm-overlay';

      let iconColor = '#1A659F';
      let iconBg = 'rgba(26, 101, 159, 0.1)';
      let iconBorder = 'rgba(26, 101, 159, 0.25)';
      let btnBg = '#1A659F';
      if (type === 'danger' || type === 'error') {
        iconColor = '#ef4444';
        iconBg = 'rgba(239, 68, 68, 0.1)';
        iconBorder = 'rgba(239, 68, 68, 0.25)';
        btnBg = '#dc2626';
      } else if (type === 'warning') {
        iconColor = '#d97706';
        iconBg = 'rgba(245, 158, 11, 0.12)';
        iconBorder = 'rgba(245, 158, 11, 0.28)';
        btnBg = '#d97706';
      }

      const safeMsg = this.escapeHtml(message).replace(/\n/g, '<br>');

      overlay.innerHTML = `
        <div class="tms-confirm-box" style="text-align:left;">
          <div style="text-align:center;">
            <div class="tms-confirm-icon-wrap" style="background: ${iconBg}; border: 1px solid ${iconBorder}; color: ${iconColor};">
              <i data-lucide="${icon}" style="width: 26px; height: 26px;"></i>
            </div>
            <h3 class="tms-confirm-title">${this.escapeHtml(title)}</h3>
            ${message ? `<p class="tms-confirm-message" style="margin-bottom: 14px;">${safeMsg}</p>` : ''}
          </div>
          <div style="display:flex; align-items:stretch; border:1.5px solid #93C5FD; border-radius:12px; overflow:hidden; background:var(--surface, #fff); margin-bottom:18px; box-shadow:0 0 0 3px rgba(26,101,159,0.12);">
            ${prefix ? `<span style="display:inline-flex; align-items:center; padding:0 12px; font-weight:800; font-size:0.9rem; background:rgba(26,101,159,0.1); color:#1A659F; border-right:1px solid #93C5FD; flex-shrink:0;">${this.escapeHtml(prefix)}</span>` : ''}
            <input type="text" id="tms-prompt-input" class="form-input" value="${this.escapeHtml(defaultValue)}" placeholder="${this.escapeHtml(placeholder)}" style="border:none !important; box-shadow:none !important; border-radius:0 !important; flex:1; min-width:0; height:42px; font-weight:700; font-size:0.95rem; background:transparent;">
          </div>
          <div class="tms-confirm-actions" style="justify-content: flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" id="tms-prompt-cancel" style="border-radius:10px; font-weight:700; min-width:96px;">${this.escapeHtml(cancelText)}</button>
            <button type="button" class="btn btn-primary" id="tms-prompt-ok" style="border-radius:10px; font-weight:700; min-width:110px; background:${btnBg}; border-color:${btnBg};">${this.escapeHtml(confirmText)}</button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);
      this.refreshIcons();

      const inputEl = overlay.querySelector('#tms-prompt-input');
      requestAnimationFrame(() => {
        overlay.classList.add('active');
        if (inputEl) {
          inputEl.focus();
          try { inputEl.select(); } catch (_) {}
        }
      });

      const finish = (val) => {
        overlay.classList.remove('active');
        window.removeEventListener('keydown', handleKey);
        setTimeout(() => overlay.remove(), 220);
        resolve(val);
      };

      const handleKey = (e) => {
        if (e.key === 'Escape') finish(null);
        else if (e.key === 'Enter') {
          e.preventDefault();
          finish(inputEl ? inputEl.value : '');
        }
      };

      window.addEventListener('keydown', handleKey);
      overlay.querySelector('#tms-prompt-cancel')?.addEventListener('click', () => finish(null));
      overlay.querySelector('#tms-prompt-ok')?.addEventListener('click', () => finish(inputEl ? inputEl.value : ''));
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) finish(null);
      });
    });
  }
}

export default UIComponents;
