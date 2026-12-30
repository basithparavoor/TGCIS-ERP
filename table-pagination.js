/**
 * TGCIS ERP — INDUCCION TablePagination & Data View Engine
 * Exact adaptation of INDUCCION/components/TablePagination.tsx
 */

export function buildPageNumbers(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('dots');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push('dots');
  pages.push(total);
  return pages;
}

export function renderTablePagination({
  page = 1,
  pageSize = 10,
  totalItems = 0,
  pageSizeOptions = [5, 10, 25, 50, 100],
  idPrefix = 'ind-pg'
} = {}) {
  if (!totalItems || totalItems <= 0) return '';

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  return `
    <div class="ind-pagination" data-ind-pg="${idPrefix}">
      <div class="ind-pg-left">
        <span class="ind-pg-label">Rows per page</span>
        <select class="ind-pg-select" data-pg-size aria-label="Rows per page">
          ${pageSizeOptions.map((opt) => `
            <option value="${opt}" ${opt === pageSize ? 'selected' : ''}>${opt}</option>
          `).join('')}
        </select>
      </div>
      <div class="ind-pg-right">
        <span class="ind-pg-range">${startItem} - ${endItem} of ${totalItems}</span>
        <div class="ind-pg-controls">
          <button type="button" class="ind-pg-btn" data-pg-go="${safePage - 1}" ${safePage <= 1 ? 'disabled' : ''} aria-label="Previous page">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          ${pageNumbers.map((item) => (
            item === 'dots'
              ? `<span class="ind-pg-dots">…</span>`
              : `<button type="button" class="ind-pg-btn ind-pg-num ${item === safePage ? 'is-active' : ''}" data-pg-go="${item}" ${item === safePage ? 'aria-current="page"' : ''}>${item}</button>`
          )).join('')}
          <button type="button" class="ind-pg-btn" data-pg-go="${safePage + 1}" ${safePage >= totalPages ? 'disabled' : ''} aria-label="Next page">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Bind pagination controls inside a host container element.
 */
export function bindPaginationEvents(hostEl, { onPageChange, onPageSizeChange }) {
  if (!hostEl) return;
  if (typeof window !== 'undefined' && window.TMSDropdownEnhancer?.enhanceAllSelects) {
    window.TMSDropdownEnhancer.enhanceAllSelects(hostEl);
  }
  const sel = hostEl.querySelector('[data-pg-size]');
  if (sel) {
    sel.addEventListener('change', (e) => {
      const next = Number(e.target.value) || 10;
      if (typeof onPageSizeChange === 'function') onPageSizeChange(next);
    });
  }
  hostEl.querySelectorAll('[data-pg-go]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const next = Number(btn.dataset.pgGo);
      if (Number.isFinite(next) && typeof onPageChange === 'function') onPageChange(next);
    });
  });
}

/**
 * Automatically attaches INDUCCION-style TablePagination to any qualifying
 * table.tms-table (10+ data rows, not inside print views or already paginated).
 */
export function enhanceTableWithPagination(table, { defaultPageSize = 10, pageSizeOptions = [10, 25, 50, 100] } = {}) {
  if (!table || table.dataset.indPaginated === 'true') return;
  if (table.closest('#apt-printable-document, .print-sheet, .modal-window')) return;
  const tbody = table.querySelector('tbody');
  if (!tbody) return;
  const allRows = Array.from(tbody.querySelectorAll('tr'));
  if (allRows.length <= defaultPageSize) return;

  table.dataset.indPaginated = 'true';
  const mount = document.createElement('div');
  mount.className = 'ind-auto-pg-mount';
  const wrapper = table.closest('.table-responsive') || table;
  wrapper.insertAdjacentElement('afterend', mount);

  let page = 1;
  let pageSize = defaultPageSize;

  const getFilteredRows = () =>
    Array.from(tbody.querySelectorAll('tr')).filter((r) => r.dataset.indFilterHidden !== 'true');

  const apply = () => {
    const filtered = getFilteredRows();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (page > totalPages) page = 1;
    const start = (page - 1) * pageSize;
    const end = start + pageSize;

    allRows.forEach((r) => {
      if (r.dataset.indFilterHidden === 'true') {
        r.style.display = 'none';
      }
    });
    filtered.forEach((r, idx) => {
      r.style.display = idx >= start && idx < end ? '' : 'none';
    });

    mount.innerHTML = renderTablePagination({
      page,
      pageSize,
      totalItems: total,
      pageSizeOptions,
      idPrefix: `auto-${Math.random().toString(36).slice(2, 7)}`
    });
    bindPaginationEvents(mount, {
      onPageChange: (p) => { page = p; apply(); },
      onPageSizeChange: (sz) => { pageSize = sz; page = 1; apply(); }
    });
  };

  apply();
}

export function startAutoTablePagination(root = document.body) {
  if (typeof window === 'undefined' || window._indAutoPgStarted) return;
  window._indAutoPgStarted = true;

  let timer = null;
  const scan = () => {
    document.querySelectorAll('table.tms-table').forEach((tbl) => {
      enhanceTableWithPagination(tbl);
    });
  };

  const mo = new MutationObserver(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(scan, 180);
  });
  mo.observe(root, { childList: true, subtree: true });
  setTimeout(scan, 250);
}
