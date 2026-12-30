/**
 * TGCIS ERP — Universal Segmented Tab Bar → Organized Dropdown Switcher
 *
 * Converts multi-tab rails (3+ tabs) across EVERY module into a clean,
 * mobile- & desktop-friendly dropdown switcher with icons, live count badges,
 * and a body-portaled fixed menu (zero clipping, zero layout shift).
 *
 * The original tab <button> elements stay in the hidden DOM so every module's
 * existing event listeners, RBAC guards, and badge counters keep working 100%.
 */

const CHEVRON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
const CHECK_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

let _globalListenersBound = false;

function closeTabDdMenu(host) {
  if (!host) return;
  host.classList.remove('is-open');
  const trig = host.querySelector('.tms-tab-dd-trigger');
  if (trig) trig.setAttribute('aria-expanded', 'false');
  const menu = host.__tabDdMenu;
  if (menu) {
    menu.classList.remove('is-open');
    menu.style.setProperty('display', 'none', 'important');
    if (menu.parentElement === document.body) {
      if (document.contains(host)) host.appendChild(menu);
      else menu.remove();
    }
  }
}

function closeAllTabDdMenus(except = null) {
  document.querySelectorAll('.tms-tab-dd-host.is-open').forEach((h) => {
    if (h !== except) closeTabDdMenu(h);
  });
  // Clean up orphaned portaled menus left after route re-renders
  document.querySelectorAll('.tms-tab-dd-menu.is-portal').forEach((m) => {
    if (!m.__ownerHost || !document.contains(m.__ownerHost)) m.remove();
  });
}

function bindGlobalListeners() {
  if (_globalListenersBound || typeof document === 'undefined') return;
  _globalListenersBound = true;

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.tms-tab-dd-host') && !e.target.closest('.tms-tab-dd-menu')) {
      closeAllTabDdMenus();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllTabDdMenus();
  });
  window.addEventListener('resize', () => {
    const openHost = document.querySelector('.tms-tab-dd-host.is-open');
    if (openHost && openHost.__reposition) openHost.__reposition();
  }, { passive: true });
  window.addEventListener('scroll', (e) => {
    if (e.target?.classList?.contains?.('tms-tab-dd-menu') || e.target?.closest?.('.tms-tab-dd-menu')) return;
    const openHost = document.querySelector('.tms-tab-dd-host.is-open');
    if (openHost && openHost.__reposition) openHost.__reposition();
  }, true);
}

function extractTabMeta(btn) {
  const iconEl = btn.querySelector('svg, [data-lucide]');
  const badgeEl = btn.querySelector('.tab-badge, .badge, .pill-badge, .count-badge, .cal-pill-count');
  let label = '';
  const spanLabel = btn.querySelector('span:not(.tab-badge):not(.badge):not(.pill-badge):not(.count-badge):not(.cal-pill-count)');
  if (spanLabel) {
    label = spanLabel.textContent.trim();
  } else {
    const clone = btn.cloneNode(true);
    clone.querySelectorAll('svg, i, .tab-badge, .badge, .pill-badge, .count-badge, .cal-pill-count').forEach((n) => n.remove());
    label = clone.textContent.trim();
  }
  const badge = badgeEl ? badgeEl.textContent.trim() : '';
  const badgeVisible = badgeEl ? badgeEl.style.display !== 'none' && badge !== '' : false;
  const iconHtml = iconEl ? iconEl.outerHTML : '';
  const isActive = btn.classList.contains('active') || btn.getAttribute('aria-selected') === 'true';
  return { label: label || 'Section', badge, badgeVisible, iconHtml, isActive, btn };
}

function getTabButtons(rail) {
  return Array.from(rail.querySelectorAll('button')).filter((b) => {
    if (b.classList.contains('tms-tab-nav-btn')) return false;
    if (b.closest('.tms-tab-dd-host')) return false;
    return true;
  });
}

export function enhanceTabRailsAsDropdowns(root = document) {
  if (!root || !root.querySelectorAll) return;
  bindGlobalListeners();

  const rails = root.querySelectorAll(
    '.tms-segmented-tabs, .tms-subtab-rail, .user-sub-tabs-bar, .tms-tab-scroll-rail, .tms-tab-bar, .cal-filters-rail'
  );

  rails.forEach((rail) => {
    if (rail.dataset.tmsDdEnhanced === 'true') return;
    if (rail.closest('.tms-tab-dd-host, .tms-tab-dd-menu, .modal-window .view-toggle, .tms-view-toggle')) return;

    const buttons = getTabButtons(rail);
    // Allow 2+ buttons for full-page tab scroll rails (e.g. Timetable Matrix | Proxy Engine),
    // while keeping tiny inline 2-item toggles (e.g. Cards | Table) inline.
    const isScrollTabRail = rail.classList.contains('tms-tab-scroll-rail') || rail.classList.contains('tms-tab-bar') || rail.classList.contains('cal-filters-rail');
    const minButtons = isScrollTabRail ? 2 : 3;
    if (buttons.length < minButtons) return;

    rail.dataset.tmsDdEnhanced = 'true';

    // Hide original rail & any scroll arrow buttons inside wrapper
    const scrollWrap = rail.closest('.tms-tab-scroll-wrapper, .tms-subtab-container-wrap, .tms-tab-rail-wrapper, .cal-filter-rail-wrapper');
    const targetToHide = scrollWrap || rail;
    targetToHide.classList.add('tms-tab-rail-hidden');
    if (scrollWrap) {
      scrollWrap.querySelectorAll('.tms-tab-nav-btn, .tms-subtab-nav-btn').forEach((b) => {
        b.style.setProperty('display', 'none', 'important');
      });
    }

    // Build sleek Section Switcher Dropdown right before the hidden rail
    const host = document.createElement('div');
    host.className = 'tms-tab-dd-host';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'tms-tab-dd-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    const metaWrap = document.createElement('div');
    metaWrap.className = 'tms-tab-dd-current';

    const rightWrap = document.createElement('div');
    rightWrap.className = 'tms-tab-dd-right';
    const countMeta = document.createElement('span');
    countMeta.className = 'tms-tab-dd-count-hint';
    const arrow = document.createElement('span');
    arrow.className = 'tms-tab-dd-arrow';
    arrow.innerHTML = CHEVRON_SVG;
    rightWrap.appendChild(countMeta);
    rightWrap.appendChild(arrow);

    trigger.appendChild(metaWrap);
    trigger.appendChild(rightWrap);
    host.appendChild(trigger);

    const menu = document.createElement('div');
    menu.className = 'tms-tab-dd-menu';
    menu.setAttribute('role', 'listbox');
    menu.style.display = 'none';
    host.appendChild(menu);

    host.__tabDdMenu = menu;
    menu.__ownerHost = host;

    targetToHide.parentNode.insertBefore(host, targetToHide);

    const syncUi = () => {
      const btns = getTabButtons(rail);
      const metas = btns.map(extractTabMeta);
      const active = metas.find((m) => m.isActive) || metas[0];
      if (!active) return;

      metaWrap.innerHTML = `
        ${active.iconHtml ? `<span class="tms-tab-dd-icon">${active.iconHtml}</span>` : ''}
        <span class="tms-tab-dd-label"></span>
        ${active.badgeVisible ? `<span class="tms-tab-dd-badge"></span>` : ''}
      `;
      const lbl = metaWrap.querySelector('.tms-tab-dd-label');
      if (lbl) lbl.textContent = active.label;
      const bdg = metaWrap.querySelector('.tms-tab-dd-badge');
      if (bdg) bdg.textContent = active.badge;
      countMeta.textContent = `${metas.length} views`;

      menu.innerHTML = '';
      metas.forEach((m) => {
        const opt = document.createElement('button');
        opt.type = 'button';
        opt.className = 'tms-tab-dd-option' + (m.isActive ? ' is-active' : '');
        opt.setAttribute('role', 'option');
        opt.setAttribute('aria-selected', m.isActive ? 'true' : 'false');

        const left = document.createElement('span');
        left.className = 'tms-tab-dd-opt-left';
        left.innerHTML = m.iconHtml ? `<span class="tms-tab-dd-opt-icon">${m.iconHtml}</span>` : '';
        const txt = document.createElement('span');
        txt.className = 'tms-tab-dd-opt-label';
        txt.textContent = m.label;
        left.appendChild(txt);

        const right = document.createElement('span');
        right.className = 'tms-tab-dd-opt-right';
        if (m.badgeVisible) {
          const ob = document.createElement('span');
          ob.className = 'tms-tab-dd-opt-badge';
          ob.textContent = m.badge;
          right.appendChild(ob);
        }
        if (m.isActive) {
          const ck = document.createElement('span');
          ck.className = 'tms-tab-dd-opt-check';
          ck.innerHTML = CHECK_SVG;
          right.appendChild(ck);
        }

        opt.appendChild(left);
        opt.appendChild(right);
        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          closeTabDdMenu(host);
          if (!m.isActive) m.btn.click();
          setTimeout(syncUi, 60);
        });
        menu.appendChild(opt);
      });
    };

    const reposition = () => {
      if (!document.contains(host) || !document.contains(trigger)) {
        closeTabDdMenu(host);
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const width = Math.max(rect.width, 240);
      menu.style.setProperty('position', 'fixed', 'important');
      menu.style.setProperty('z-index', '999999', 'important');
      menu.style.setProperty('min-width', `${Math.round(rect.width)}px`, 'important');
      menu.style.setProperty('width', `${Math.round(Math.min(width, window.innerWidth - 20))}px`, 'important');
      menu.style.setProperty('max-width', `${Math.round(Math.min(420, window.innerWidth - 20))}px`, 'important');

      let left = rect.left;
      if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;
      if (left < 12) left = 12;
      menu.style.setProperty('left', `${Math.round(left)}px`, 'important');

      const estHeight = Math.min(340, getTabButtons(rail).length * 44 + 16);
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      if (spaceBelow < estHeight + 12 && spaceAbove > 140) {
        menu.style.setProperty('top', 'auto', 'important');
        menu.style.setProperty('bottom', `${Math.round(Math.max(8, window.innerHeight - rect.top + 6))}px`, 'important');
        menu.style.setProperty('max-height', `${Math.round(Math.max(120, Math.min(340, spaceAbove - 18)))}px`, 'important');
      } else {
        menu.style.setProperty('top', `${Math.round(rect.bottom + 6)}px`, 'important');
        menu.style.setProperty('bottom', 'auto', 'important');
        menu.style.setProperty('max-height', `${Math.round(Math.max(140, Math.min(340, spaceBelow - 18)))}px`, 'important');
      }
    };
    host.__reposition = reposition;

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (host.classList.contains('is-open')) {
        closeTabDdMenu(host);
        return;
      }
      closeAllTabDdMenus(host);
      syncUi();
      host.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.classList.add('is-portal', 'is-open');
      document.body.appendChild(menu);
      menu.style.setProperty('display', 'block', 'important');
      menu.style.setProperty('visibility', 'visible', 'important');
      menu.style.setProperty('opacity', '1', 'important');
      menu.style.setProperty('pointer-events', 'auto', 'important');
      reposition();
    });

    // Keep dropdown trigger synced whenever module switches active tab or updates badges
    const obs = new MutationObserver(() => {
      if (!document.contains(rail)) {
        obs.disconnect();
        closeTabDdMenu(host);
        return;
      }
      syncUi();
    });
    obs.observe(rail, { attributes: true, attributeFilter: ['class', 'style'], childList: true, subtree: true, characterData: true });

    syncUi();
  });
}
