/**
 * TGCIS ERP — Universal INDUCCION-Style Table Tools Bar
 * Adds the sleek toolbar above every qualifying table.tms-table:
 *   [ Filters (N) ]   [ ( Sort: Newest Added v ) ( Asc/Desc ) ]   [ Columns (X/Y) ]
 *
 * - Body-portaled popovers (zero clipping, zero layout shift)
 * - Smart auto-detected filters from real column values
 * - Natural alphanumeric + numeric sorting (CIS260001 < CIS260010)
 * - Persistent column visibility saved per route/table in localStorage
 * - Works seamlessly with table-pagination.js & Student Directory
 */

const FUNNEL_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`;
const CHEV_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
const SORT_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/></svg>`;
const COLS_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/></svg>`;
const CHECK_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

let _openPop = null;
let _globalBound = false;

function closePop() {
  if (!_openPop) return;
  _openPop.el.remove();
  _openPop.btn.classList.remove('is-open');
  _openPop = null;
}

function bindGlobal() {
  if (_globalBound || typeof document === 'undefined') return;
  _globalBound = true;
  document.addEventListener('click', (e) => {
    if (!_openPop) return;
    if (e.target.closest('.ind-tt-popover') || e.target.closest('.ind-tt-btn, .ind-tt-sort-btn')) return;
    closePop();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePop();
  });
  window.addEventListener('resize', closePop, { passive: true });
}

function openPopover(anchorBtn, contentEl, width = 260) {
  if (_openPop && _openPop.btn === anchorBtn) {
    closePop();
    return;
  }
  closePop();

  const pop = document.createElement('div');
  pop.className = 'ind-tt-popover';
  pop.style.width = `${Math.min(width, window.innerWidth - 20)}px`;
  pop.appendChild(contentEl);
  document.body.appendChild(pop);

  const rect = anchorBtn.getBoundingClientRect();
  let left = rect.left;
  const popW = Math.min(width, window.innerWidth - 20);
  if (left + popW > window.innerWidth - 12) left = window.innerWidth - popW - 12;
  if (left < 12) left = 12;
  pop.style.left = `${Math.round(left)}px`;

  const estH = Math.min(340, pop.scrollHeight || 220);
  const spaceBelow = window.innerHeight - rect.bottom;
  if (spaceBelow < estH + 12 && rect.top > 160) {
    pop.style.bottom = `${Math.round(Math.max(8, window.innerHeight - rect.top + 6))}px`;
    pop.style.top = 'auto';
    pop.style.maxHeight = `${Math.round(Math.max(140, Math.min(340, rect.top - 18)))}px`;
  } else {
    pop.style.top = `${Math.round(rect.bottom + 6)}px`;
    pop.style.bottom = 'auto';
    pop.style.maxHeight = `${Math.round(Math.max(160, Math.min(340, spaceBelow - 18)))}px`;
  }

  anchorBtn.classList.add('is-open');
  _openPop = { btn: anchorBtn, el: pop };
}

function cleanLabel(th, idx) {
  const txt = (th.textContent || '').replace(/\s+/g, ' ').trim();
  if (!txt) return th.querySelector('input[type="checkbox"]') ? 'Select' : `Column ${idx + 1}`;
  return txt.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
}

function cellText(tr, colIdx) {
  const td = tr.children[colIdx];
  if (!td) return '';
  return (td.textContent || '').replace(/\s+/g, ' ').trim();
}

function compareValues(a, b, dir) {
  const mult = dir === 'asc' ? 1 : -1;
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const numA = parseFloat(a.replace(/[₹,\s]/g, ''));
  const numB = parseFloat(b.replace(/[₹,\s]/g, ''));
  if (!isNaN(numA) && !isNaN(numB) && /^[\d₹.,\s-]+$/.test(a) && /^[\d₹.,\s-]+$/.test(b)) {
    return (numA - numB) * mult;
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) * mult;
}

function tableKey(table) {
  const route = (window.location.hash || '#/home').replace(/[^a-zA-Z0-9_-]/g, '_');
  const headers = Array.from(table.querySelectorAll('thead th')).map((t) => (t.textContent || '').trim()).join('|').slice(0, 48);
  return `tgcis_tt_${route}_${table.id || headers.replace(/[^a-zA-Z0-9]/g, '_')}`;
}

export function enhanceTableWithTools(table) {
  if (!table || table.dataset.indToolsAttached === 'true') return;
  if (table.closest('#apt-printable-document, .print-sheet, .modal-window, .pvc-card-side')) return;
  if (table.id === 'timetable-matrix-table') return;
  const thead = table.querySelector('thead');
  const tbody = table.querySelector('tbody');
  if (!thead || !tbody) return;
  const ths = Array.from(thead.querySelectorAll('tr th'));
  const origRows = Array.from(tbody.querySelectorAll('tr'));
  if (ths.length < 3 || origRows.length < 2) return;
  if (origRows.length === 1 && origRows[0].children.length === 1) return; // empty state row

  bindGlobal();
  table.dataset.indToolsAttached = 'true';

  const uid = `tt-${Math.random().toString(36).slice(2, 8)}`;
  table.dataset.indTtId = uid;

  // Build column descriptors
  const columns = ths.map((th, idx) => {
    const isCheckbox = Boolean(th.querySelector('input[type="checkbox"]'));
    const raw = (th.textContent || '').trim().toUpperCase();
    const isAction = raw === 'ACTION' || raw === 'ACTIONS';
    return {
      idx,
      label: cleanLabel(th, idx),
      locked: isCheckbox || isAction,
      skipFilter: isCheckbox || isAction
    };
  });

  // Load persisted hidden columns
  const storageKey = tableKey(table);
  let hiddenSet = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) hiddenSet = new Set(saved.filter((i) => Number.isInteger(i) && i >= 0 && i < columns.length && !columns[i].locked));
  } catch (_) {}

  // Dynamic style tag for hiding columns cleanly across header + body
  const colStyle = document.createElement('style');
  colStyle.dataset.forTt = uid;
  document.head.appendChild(colStyle);

  const applyColumns = () => {
    if (!hiddenSet.size) {
      colStyle.textContent = '';
    } else {
      const rules = Array.from(hiddenSet).map((idx) =>
        `table[data-ind-tt-id="${uid}"] tr > :nth-child(${idx + 1}) { display: none !important; }`
      ).join('\n');
      colStyle.textContent = rules;
    }
    const visCount = columns.length - hiddenSet.size;
    colsBtn.querySelector('.ind-tt-cols-label').textContent = `Columns (${visCount}/${columns.length})`;
  };

  // Detect filterable columns (2 to 24 unique short values)
  const filterMeta = columns
    .filter((c) => !c.skipFilter)
    .map((c) => {
      const vals = Array.from(new Set(
        origRows.map((r) => cellText(r, c.idx)).filter((v) => v && v !== '—' && v.length <= 36)
      )).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      return vals.length >= 2 && vals.length <= 24 ? { ...c, values: vals } : null;
    })
    .filter(Boolean)
    .slice(0, 6);

  // State
  const activeFilters = {}; // colIdx -> value
  let sortCol = 'default'; // 'default' | colIdx
  let sortDir = 'desc';

  // Record original DOM order
  origRows.forEach((r, i) => { r.dataset.indOrigIdx = String(i); });

  const applySortAndFilters = () => {
    // 1. Apply Filters via data-ind-filter-hidden (respected by table-pagination.js!)
    const activeEntries = Object.entries(activeFilters).filter(([, v]) => v && v !== '__all__');
    const filterCount = activeEntries.length;
    filtersBtn.querySelector('.ind-tt-filters-label').textContent = filterCount > 0 ? `Filters (${filterCount})` : 'Filters';
    filtersBtn.classList.toggle('has-active', filterCount > 0);

    const rows = Array.from(tbody.querySelectorAll('tr'));
    rows.forEach((r) => {
      if (r.children.length === 1 && r.children[0].colSpan > 1) return;
      const ok = activeEntries.every(([ci, val]) => cellText(r, Number(ci)) === val);
      if (ok) {
        delete r.dataset.indFilterHidden;
        if (!table.dataset.indPaginated) r.style.display = '';
      } else {
        r.dataset.indFilterHidden = 'true';
        r.style.display = 'none';
      }
    });

    // 2. Sort DOM rows cleanly
    const sortable = rows.filter((r) => !(r.children.length === 1 && r.children[0].colSpan > 1));
    sortable.sort((a, b) => {
      if (sortCol === 'default') {
        const diff = Number(a.dataset.indOrigIdx || 0) - Number(b.dataset.indOrigIdx || 0);
        return sortDir === 'desc' ? -diff : diff;
      }
      return compareValues(cellText(a, sortCol), cellText(b, sortCol), sortDir);
    });
    const frag = document.createDocumentFragment();
    sortable.forEach((r) => frag.appendChild(r));
    tbody.appendChild(frag);

    // 3. Re-sync pagination if present
    table.dispatchEvent(new CustomEvent('tgcis_table_tools_changed', { bubbles: true, detail: { sortCol, sortDir, filterCount } }));
    const pgMount = table.closest('.table-responsive')?.nextElementSibling;
    if (pgMount?.classList?.contains('ind-auto-pg-mount')) {
      const ev = new Event('change', { bubbles: false });
      const szSel = pgMount.querySelector('[data-pg-size]');
      if (szSel) szSel.dispatchEvent(ev);
    }
    // Re-sync Student Directory synced pagination if on students table
    if (table.id === 'students-table') {
      const stuSearch = document.getElementById('search-student-input');
      if (stuSearch) stuSearch.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  // Build sleek INDUCCION-style toolbar matching user's screenshot
  const bar = document.createElement('div');
  bar.className = 'ind-tt-bar';
  bar.dataset.forTt = uid;

  // Filters button
  const filtersBtn = document.createElement('button');
  filtersBtn.type = 'button';
  filtersBtn.className = 'ind-tt-btn ind-tt-filters-btn';
  filtersBtn.innerHTML = `${FUNNEL_SVG}<span class="ind-tt-filters-label">Filters</span>`;

  // Grouped Sort Pill: ( Sort: Newest Added v ) ( ↑↓ Desc ↓ )
  const sortGroup = document.createElement('div');
  sortGroup.className = 'ind-tt-sort-group';
  const sortFieldBtn = document.createElement('button');
  sortFieldBtn.type = 'button';
  sortFieldBtn.className = 'ind-tt-sort-btn ind-tt-sort-field';
  sortFieldBtn.innerHTML = `<span class="ind-tt-sort-text">Sort: Default</span>${CHEV_SVG}`;
  const sortDirBtn = document.createElement('button');
  sortDirBtn.type = 'button';
  sortDirBtn.className = 'ind-tt-sort-btn ind-tt-sort-dir';
  sortDirBtn.innerHTML = `${SORT_SVG}<span class="ind-tt-dir-text">Desc ↓</span>`;
  sortGroup.appendChild(sortFieldBtn);
  sortGroup.appendChild(sortDirBtn);

  // Columns button
  const colsBtn = document.createElement('button');
  colsBtn.type = 'button';
  colsBtn.className = 'ind-tt-btn ind-tt-cols-btn';
  colsBtn.innerHTML = `${COLS_SVG}<span class="ind-tt-cols-label">Columns (${columns.length}/${columns.length})</span>`;

  bar.appendChild(filtersBtn);
  bar.appendChild(sortGroup);
  bar.appendChild(colsBtn);

  // Mount toolbar right before the table-responsive container
  const tableWrap = table.closest('.table-responsive') || table;
  tableWrap.parentNode.insertBefore(bar, tableWrap);

  // Wire Filters Popover
  filtersBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wrap = document.createElement('div');
    wrap.className = 'ind-tt-pop-inner';

    const head = document.createElement('div');
    head.className = 'ind-tt-pop-head';
    head.innerHTML = `<span>Filter Rows</span>`;
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ind-tt-link-btn';
    clearBtn.textContent = 'Clear All';
    clearBtn.addEventListener('click', () => {
      Object.keys(activeFilters).forEach((k) => delete activeFilters[k]);
      wrap.querySelectorAll('.ind-tt-dd-val').forEach((v) => { v.textContent = v.dataset.allLabel; });
      wrap.querySelectorAll('.ind-tt-dd-opt').forEach((o) => {
        o.classList.toggle('is-active', o.dataset.val === '__all__');
      });
      applySortAndFilters();
    });
    head.appendChild(clearBtn);
    wrap.appendChild(head);

    if (!filterMeta.length) {
      const empty = document.createElement('div');
      empty.className = 'ind-tt-pop-empty';
      empty.textContent = 'No categorical filter values detected in this table.';
      wrap.appendChild(empty);
    } else {
      filterMeta.forEach((fm) => {
        const fg = document.createElement('div');
        fg.className = 'ind-tt-filter-row';
        const lbl = document.createElement('label');
        lbl.textContent = fm.label;

        const allLabel = `All ${fm.label}`;
        const ddWrap = document.createElement('div');
        ddWrap.className = 'ind-tt-dd';

        const trig = document.createElement('button');
        trig.type = 'button';
        trig.className = 'ind-tt-dd-trigger';
        const valSpan = document.createElement('span');
        valSpan.className = 'ind-tt-dd-val';
        valSpan.dataset.allLabel = allLabel;
        valSpan.textContent = activeFilters[fm.idx] || allLabel;
        const chev = document.createElement('span');
        chev.className = 'ind-tt-dd-chev';
        chev.innerHTML = CHEV_SVG;
        trig.appendChild(valSpan);
        trig.appendChild(chev);

        const list = document.createElement('div');
        list.className = 'ind-tt-dd-list';

        const addOpt = (val, text) => {
          const opt = document.createElement('button');
          opt.type = 'button';
          opt.dataset.val = val;
          const isAct = (val === '__all__' && !activeFilters[fm.idx]) || activeFilters[fm.idx] === val;
          opt.className = 'ind-tt-dd-opt' + (isAct ? ' is-active' : '');
          const txt = document.createElement('span');
          txt.textContent = text;
          const ck = document.createElement('span');
          ck.className = 'ind-tt-dd-ck';
          ck.innerHTML = CHECK_SVG;
          opt.appendChild(txt);
          opt.appendChild(ck);
          opt.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (val === '__all__') delete activeFilters[fm.idx];
            else activeFilters[fm.idx] = val;
            valSpan.textContent = text;
            list.querySelectorAll('.ind-tt-dd-opt').forEach((o) => o.classList.toggle('is-active', o === opt));
            ddWrap.classList.remove('is-open');
            applySortAndFilters();
          });
          list.appendChild(opt);
        };

        addOpt('__all__', allLabel);
        fm.values.forEach((val) => addOpt(val, val));

        trig.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const opening = !ddWrap.classList.contains('is-open');
          wrap.querySelectorAll('.ind-tt-dd.is-open').forEach((d) => d.classList.remove('is-open'));
          if (opening) ddWrap.classList.add('is-open');
        });

        ddWrap.appendChild(trig);
        ddWrap.appendChild(list);
        fg.appendChild(lbl);
        fg.appendChild(ddWrap);
        wrap.appendChild(fg);
      });
    }

    openPopover(filtersBtn, wrap, 270);
  });

  // Wire Sort Field Popover
  sortFieldBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wrap = document.createElement('div');
    wrap.className = 'ind-tt-pop-list';

    const opts = [
      { key: 'default', label: 'Default / Newest Added' },
      ...columns.filter((c) => !c.skipFilter).map((c) => ({ key: c.idx, label: c.label }))
    ];

    opts.forEach((o) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isAct = sortCol === o.key;
      btn.className = 'ind-tt-pop-item' + (isAct ? ' is-active' : '');
      btn.innerHTML = `<span>${o.label}</span>${isAct ? CHECK_SVG : ''}`;
      btn.addEventListener('click', () => {
        sortCol = o.key;
        sortFieldBtn.querySelector('.ind-tt-sort-text').textContent = `Sort: ${o.key === 'default' ? 'Newest Added' : o.label}`;
        if (o.key !== 'default' && sortDir === 'desc') sortDir = 'asc';
        sortDirBtn.querySelector('.ind-tt-dir-text').textContent = sortDir === 'asc' ? 'Asc ↑' : 'Desc ↓';
        closePop();
        applySortAndFilters();
      });
      wrap.appendChild(btn);
    });

    openPopover(sortFieldBtn, wrap, 240);
  });

  // Wire Sort Direction Toggle
  sortDirBtn.addEventListener('click', () => {
    sortDir = sortDir === 'desc' ? 'asc' : 'desc';
    sortDirBtn.querySelector('.ind-tt-dir-text').textContent = sortDir === 'asc' ? 'Asc ↑' : 'Desc ↓';
    applySortAndFilters();
  });

  // Wire Columns Visibility Popover
  colsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wrap = document.createElement('div');
    wrap.className = 'ind-tt-pop-inner';

    const head = document.createElement('div');
    head.className = 'ind-tt-pop-head';
    head.innerHTML = `<span>Visible Columns</span>`;
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'ind-tt-link-btn';
    resetBtn.textContent = 'Show All';
    resetBtn.addEventListener('click', () => {
      hiddenSet.clear();
      try { localStorage.removeItem(storageKey); } catch (_) {}
      wrap.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = true; });
      applyColumns();
    });
    head.appendChild(resetBtn);
    wrap.appendChild(head);

    columns.forEach((c) => {
      const row = document.createElement('label');
      row.className = 'ind-tt-col-item' + (c.locked ? ' is-locked' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !hiddenSet.has(c.idx);
      cb.disabled = c.locked;
      cb.addEventListener('change', () => {
        if (cb.checked) hiddenSet.delete(c.idx);
        else hiddenSet.add(c.idx);
        try { localStorage.setItem(storageKey, JSON.stringify(Array.from(hiddenSet))); } catch (_) {}
        applyColumns();
      });
      const span = document.createElement('span');
      span.textContent = c.label + (c.locked ? ' (fixed)' : '');
      row.appendChild(cb);
      row.appendChild(span);
      wrap.appendChild(row);
    });

    openPopover(colsBtn, wrap, 240);
  });

  // Cleanup style tag if table disappears on route switch
  const cleaner = new MutationObserver(() => {
    if (!document.contains(table)) {
      colStyle.remove();
      cleaner.disconnect();
    }
  });
  cleaner.observe(document.body, { childList: true, subtree: true });

  applyColumns();
}

export function stampTableDataLabels(table) {
  if (!table || !table.querySelector) return;
  if (table.closest('#apt-printable-document, .print-sheet, .pvc-card-side')) return;
  if (table.id === 'timetable-matrix-table') return;
  const thead = table.querySelector('thead');
  const tbody = table.querySelector('tbody');
  if (!thead || !tbody) return;
  const ths = Array.from(thead.querySelectorAll('tr th'));
  if (!ths.length) return;
  const labels = ths.map((th) => {
    if (th.querySelector('input[type="checkbox"]')) return '__CHECK__';
    const raw = (th.textContent || '').replace(/\s+/g, ' ').trim();
    return raw || '';
  });
  // Stamp table class for 2-col compact snapshots (no need to stack a 2-col table)
  if (ths.length <= 2) {
    table.classList.add('tms-table-compact');
  } else {
    table.classList.add('ind-auto-card-table');
  }
  const rows = Array.from(tbody.querySelectorAll('tr'));
  rows.forEach((tr) => {
    const tds = Array.from(tr.children);
    if (tds.length === 1 && tds[0].hasAttribute('colspan')) return;
    tds.forEach((td, i) => {
      const lbl = labels[i] ?? '';
      if (lbl === '__CHECK__') {
        td.setAttribute('data-cell-role', 'check');
        td.removeAttribute('data-label');
      } else if (/^actions?$|^1-click action$|^operate$|^manage$/i.test(lbl)) {
        td.setAttribute('data-cell-role', 'actions');
        td.setAttribute('data-label', lbl);
      } else {
        td.setAttribute('data-label', lbl);
        if (i === 0 || (i === 1 && labels[0] === '__CHECK__')) {
          td.setAttribute('data-cell-role', 'primary');
        }
      }
    });
  });
}

export function startAutoTableTools(root = document.body) {
  if (typeof window === 'undefined' || window._indTableToolsStarted) return;
  window._indTableToolsStarted = true;

  let timer = null;
  const scan = () => {
    document.querySelectorAll('table.tms-table').forEach((tbl) => {
      stampTableDataLabels(tbl);
      enhanceTableWithTools(tbl);
    });
  };

  const mo = new MutationObserver(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(scan, 200);
  });
  mo.observe(root, { childList: true, subtree: true });
  setTimeout(scan, 260);
}
