/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Enterprise Export Utilities & PDF Engine
 * Professional High-DPI Print-to-PDF, Standardized Filenames,
 * Institutional Header/Footer Branding, and UTF-8 CSV Exporter.
 */

import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h, formatDateTime12h } from './config.js';
import { TMS_LOGO } from './logo.js';
import { dbService } from './supabase-client.js';

const attrEsc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

/**
 * Official TGCIS Principal (NASEEB NURANI) signature image helpers.
 */
export function principalSignUrl() {
  try { return new URL('./assets/principal-sign.png', window.location.href).href; } catch (_) { return './assets/principal-sign.png'; }
}

export function renderPrincipalSignImg(maxH = 42, align = 'center', invert = false) {
  const jc = align === 'right' ? 'flex-end' : align === 'left' ? 'flex-start' : 'center';
  const style = invert
    ? `max-height:${maxH}px; max-width:110px; width:auto; height:auto; object-fit:contain; display:block; filter:brightness(0) invert(1);`
    : `max-height:${maxH}px; max-width:118px; width:auto; height:auto; object-fit:contain; display:block; mix-blend-mode:multiply;`;
  return `<div style="display:flex; align-items:flex-end; justify-content:${jc}; height:${maxH + 2}px; margin-bottom:2px;"><img src="${attrEsc(principalSignUrl())}" alt="Principal Signature" style="${style}" /></div>`;
}

function csvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Official TGCIS Document Categories for separate sequential serial numbering.
 */
export const DOC_CATEGORIES = {
  ADM: { code: 'ADM', label: 'Admissions', pattern: /admission|affidavit|merit|intake|transfer|enroll/i },
  EXM: { code: 'EXM', label: 'Examinations', pattern: /exam|hall\s*ticket|door\s*sheet|sign\s*sheet|marklist|progress\s*report|result|timetable|notice\s*board|invigilat/i },
  FIN: { code: 'FIN', label: 'Finance & Accounts', pattern: /invoice|challan|defaulter|aging|fee\s*receipt|bursar|finance|payroll|salary/i },
  PKM: { code: 'PKM', label: 'Pocket Money', pattern: /pocket\s*money|pocketmoney|wallet|allowance/i },
  ATT: { code: 'ATT', label: 'Attendance & Leave', pattern: /attendance|gate\s*pass|leave|outpass|roll\s*call|sickbay/i },
  CRT: { code: 'CRT', label: 'Certificates', pattern: /certificate|bonafide|character|conduct|\btc\b/i },
  IDC: { code: 'IDC', label: 'ID Cards', pattern: /id\s*card|pvc\s*card|badge/i },
  STF: { code: 'STF', label: 'Staff & HR', pattern: /staff|appointment|faculty|credential|teacher/i },
  COM: { code: 'COM', label: 'Circulars & Notices', pattern: /circular|bulletin|announcement|dispatch|notice/i },
  RPT: { code: 'RPT', label: 'Reports & Analytics', pattern: /report|brief|summary|snapshot|directory|register|ledger|audit|dormitor/i },
  DOC: { code: 'DOC', label: 'General Document', pattern: /.*/ }
};

/**
 * Infer a TGCIS document category code from explicit code or document metadata text.
 */
export function resolveDocCategory(explicitCode, ...hints) {
  const raw = String(explicitCode || '').trim().toUpperCase();
  if (raw && DOC_CATEGORIES[raw]) return DOC_CATEGORIES[raw];

  const hay = hints.filter(Boolean).join(' ');
  const order = ['PKM', 'EXM', 'ADM', 'FIN', 'ATT', 'CRT', 'IDC', 'STF', 'COM', 'RPT'];
  for (const key of order) {
    if (DOC_CATEGORIES[key].pattern.test(hay)) return DOC_CATEGORIES[key];
  }
  return DOC_CATEGORIES.DOC;
}

/**
 * Sync local document serial counters with shared Supabase `document_serials` table.
 * Called silently on app boot & exportPdf so phones and PCs share one global sequence.
 */
export async function syncCloudDocumentSerials(categoryCode = null, year = null) {
  const client = dbService.getClient?.();
  if (!client || (typeof navigator !== 'undefined' && navigator.onLine === false)) return null;
  const yr = String(year || TMS_CONFIG?.academic?.currentYear || new Date().getFullYear());
  try {
    if (categoryCode) {
      const { data: seq, error } = await client.rpc('next_document_serial', { p_category: categoryCode, p_year: yr });
      if (!error && typeof seq === 'number' && seq > 0) {
        const storageKey = `tgcis_doc_serials_${yr}`;
        let counters = {};
        try { counters = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (_) {}
        counters[categoryCode] = Math.max(seq, Number(counters[categoryCode] || 0));
        localStorage.setItem(storageKey, JSON.stringify(counters));
        return seq;
      }
    }
    const { data, error } = await client.from('document_serials').select('category_code,last_seq').eq('year', yr);
    if (!error && Array.isArray(data)) {
      const storageKey = `tgcis_doc_serials_${yr}`;
      let counters = {};
      try { counters = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (_) {}
      data.forEach((r) => {
        const c = String(r.category_code || '').toUpperCase();
        if (c) counters[c] = Math.max(Number(r.last_seq || 0), Number(counters[c] || 0));
      });
      localStorage.setItem(storageKey, JSON.stringify(counters));
      return counters;
    }
  } catch (_) {}
  return null;
}

/**
 * Allocate the next sequential document serial number for a given category & year.
 * Format: TGCIS-<CAT>-<YYYY>-<0001>
 * Stored in `tgcis_doc_serials_<YYYY>` and synced to Supabase `document_serials` RPC.
 */
export function nextDocumentSerial(categoryOrHint = 'DOC', options = {}) {
  const cat = resolveDocCategory(categoryOrHint, categoryOrHint);
  const year = String(options.year || TMS_CONFIG?.academic?.currentYear || new Date().getFullYear());
  const storageKey = `tgcis_doc_serials_${year}`;
  let counters = {};
  try {
    counters = JSON.parse(localStorage.getItem(storageKey) || '{}') || {};
  } catch (_) {
    counters = {};
  }
  const current = Math.max(0, parseInt(counters[cat.code] || 0, 10) || 0);
  const next = current + 1;
  if (!options.peek) {
    counters[cat.code] = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify(counters));
    } catch (_) { /* storage unavailable */ }
    // Fire-and-forget cloud global counter increment so next PDFs stay synchronized across devices
    syncCloudDocumentSerials(cat.code, year).catch(() => {});
  }
  const seq = String(next).padStart(4, '0');
  return {
    serialNo: `TGCIS-${cat.code}-${year}-${seq}`,
    categoryCode: cat.code,
    categoryLabel: cat.label,
    sequence: seq,
    year
  };
}

/**
 * Return current per-category serial counters for the active year.
 */
export function getDocumentSerialSummary(year = null) {
  const y = String(year || TMS_CONFIG?.academic?.currentYear || new Date().getFullYear());
  let counters = {};
  try {
    counters = JSON.parse(localStorage.getItem(`tgcis_doc_serials_${y}`) || '{}') || {};
  } catch (_) {
    counters = {};
  }
  return Object.values(DOC_CATEGORIES).map((cat) => ({
    code: cat.code,
    label: cat.label,
    count: parseInt(counters[cat.code] || 0, 10) || 0,
    lastSerial: counters[cat.code] ? `TGCIS-${cat.code}-${y}-${String(counters[cat.code]).padStart(4, '0')}` : null
  }));
}

/**
 * Standardize and sanitize a clean, safe filename for PDF & CSV downloads.
 * Always starts with TGCIS_. Legacy TMS_/TMS- prefixes are replaced automatically.
 * Format: TGCIS_<CategoryCode>_<Serial>_<DocType>_<Identifier>_<Date>
 * @param {string} docType - e.g. 'Admission_Form', 'Fee_Receipt', 'Report_Card'
 * @param {string} [identifier=''] - e.g. 'APP-2027-0104', 'INV-102', 'Grade-5'
 * @param {string} [extraDate=''] - e.g. '2027-03-15'
 * @param {object} [options] - Optional { category, serialNo }
 * @returns {string} Clean, safe filename without illegal filesystem characters
 */
export function formatPdfFilename(docType, identifier = '', extraDate = '', options = {}) {
  const sanitize = (s) => String(s || '')
    .trim()
    .replace(/[\\/:*?"<>|#%&{}\\$!'@`=+~]/g, '-')
    .replace(/[\s_]+/g, '_')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^_+|_+$/g, '');

  // Strip any legacy TMS_ / TMS- / TGCIS_ / TGCIS- prefix so output always begins cleanly with TGCIS_
  let baseType = sanitize(docType || 'Document').replace(/^(tms|tgcis)[_-]+/i, '');
  if (!baseType) baseType = 'Document';

  const parts = ['TGCIS'];
  const catCode = options?.category ? String(options.category).trim().toUpperCase() : '';
  if (catCode && DOC_CATEGORIES[catCode] && !baseType.toUpperCase().startsWith(`${catCode}_`)) {
    parts.push(catCode);
  }
  if (options?.serialNo) {
    const cleanSer = sanitize(options.serialNo).replace(/^TGCIS[_-]+/i, '');
    if (cleanSer) parts.push(cleanSer);
  }

  parts.push(baseType);

  const cleanId = sanitize(identifier).replace(/^(tms|tgcis)[_-]+/i, '');
  if (cleanId && !baseType.toLowerCase().includes(cleanId.toLowerCase())) {
    parts.push(cleanId);
  }

  const cleanDate = sanitize(extraDate);
  if (cleanDate) {
    parts.push(cleanDate);
  }

  return parts.join('_').replace(/_+/g, '_').slice(0, 120);
}

/**
 * Download rows as an Excel-safe, UTF-8 BOM encoded CSV file.
 * @param {string} filename
 * @param {Array<Array<any>>} rows - First row is treated as the header.
 */
export function downloadCsv(filename, rows) {
  const cleanName = formatPdfFilename(filename.replace(/\.csv$/i, ''));
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${cleanName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Resolve the active TGCIS institution logo to an absolute URL safe for print popups.
 */
export function resolvePdfLogoUrl() {
  const fallback = './tps-logo.png';
  try {
    const rawLogo = (typeof TMS_LOGO !== 'undefined' && TMS_LOGO.getCustomLogo)
      ? (TMS_LOGO.getCustomLogo() || fallback)
      : fallback;
    return new URL(rawLogo, document.baseURI).href;
  } catch (e) {
    return fallback;
  }
}

/**
 * Resolve standardized TGCIS institution metadata for PDF headers and footers.
 */
export function getPdfInstitutionMeta(opts = {}) {
  const primarySchool = TMS_CONFIG?.group?.schools?.[0] || {};
  const inst = TMS_CONFIG?.institution || {};
  const addrObj = inst.address || primarySchool.address || {};
  const contactObj = inst.contact || primarySchool.contact || {};
  const campusLabel = opts.campusLabel || primarySchool.shortName || 'TGCIS Majhikhanda';
  const name = opts.institutionName || inst.name || primarySchool.name || 'THAIBA COLLEGE OF INTEGRATED STUDIES';
  const trust = opts.tagline || inst.tagline || `Run by : ${TMS_CONFIG?.group?.trust || 'Thaiba Heritage, Kolkata'} • ${campusLabel}`;
  const regNo = opts.regNo || inst.regNo || TMS_CONFIG?.group?.regNo || 'IV 01894/2011';
  const address = opts.address || `${addrObj.campus || 'Baghait, Tapan'}, ${addrObj.district || 'Dakshin Dinajpur'} - ${addrObj.pin || '733127'} (W.B.)`;
  const phone1 = contactObj.phone1 || contactObj.phone || '+91 8653382851';
  const phone2 = contactObj.phone2 || '+91 8167782851';
  const email = contactObj.email || 'tgcis@thaibagarden.com';
  const website = String(opts.website || contactObj.website || 'tgcis.clubad.space').replace(/^https?:\/\//, '');
  const contact = opts.contact || `Helpline: ${phone1}${phone2 && phone2 !== phone1 ? `, ${phone2}` : ''} • Email: ${email}`;
  return { name, trust, regNo, address, phone1, phone2, email, website, contact, campusLabel };
}

/**
 * Render a faint centered emblem watermark for custom PDF cards/pages.
 */
export function renderPdfWatermarkImg(opacity = 0.045, size = 240) {
  const logoSrc = resolvePdfLogoUrl();
  return `<img src="${attrEsc(logoSrc)}" alt="" aria-hidden="true" style="position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); width:${size}px; height:${size}px; object-fit:contain; opacity:${opacity}; pointer-events:none; z-index:0;">`;
}

/**
 * Render a crisp, reusable TGCIS Royal Blue branded header for custom A4 PDFs,
 * receipts, hall tickets, gate passes, marklists, and notice sheets.
 */
export function renderPdfBrandHeader(opts = {}) {
  const meta = getPdfInstitutionMeta(opts);
  const logoSrc = resolvePdfLogoUrl();
  const compact = Boolean(opts.compact);
  const logoSize = Number(opts.logoSize || (compact ? 46 : 60));
  const titleSize = compact ? '14.5px' : '18.5px';
  const badge = opts.badge || '';
  const docTitle = opts.docTitle || '';
  const docSubtitle = opts.docSubtitle || '';
  const rightHtml = opts.rightHtml || '';
  const dateText = opts.date || formatDateDDMMYYYY(new Date());
  const refNo = opts.refNo || '';

  return `
    <div style="position:relative; z-index:1; margin-bottom:${compact ? '8px' : '12px'}; font-family:'Anek Malayalam',system-ui,sans-serif;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:${compact ? '10px' : '14px'};">
        <div style="width:${logoSize}px; height:${logoSize}px; flex-shrink:0; display:flex; align-items:center; justify-content:center; padding:3px; border:1px solid #cbd5e1; border-radius:10px; background:#ffffff;">
          <img src="${attrEsc(logoSrc)}" alt="TGCIS Logo" style="max-width:100%; max-height:100%; object-fit:contain;" onerror="this.style.display='none'">
        </div>
        <div style="flex:1; text-align:${rightHtml ? 'left' : 'center'}; min-width:0;">
          <div style="font-size:${compact ? '7.8px' : '8.8px'}; font-weight:700; color:#1A659F; text-transform:uppercase; letter-spacing:0.06em; line-height:1.2;">${attrEsc(meta.trust)}</div>
          <div style="font-size:${titleSize}; font-weight:900; color:#0b2239; letter-spacing:0.02em; line-height:1.15; text-transform:uppercase; margin:1px 0;">${attrEsc(meta.name)}</div>
          <div style="font-size:${compact ? '8px' : '8.8px'}; color:#334155; line-height:1.25;">
            ${attrEsc(meta.address)}
            <span style="display:inline-block; margin-left:4px; padding:0.5px 5px; background:#eef5fa; border:1px solid #bfdbfe; border-radius:3px; font-weight:700; color:#0b2239; font-size:${compact ? '7.2px' : '7.8px'};">Regd. No. ${attrEsc(meta.regNo)}</span>
          </div>
          ${compact ? '' : `<div style="font-size:8.2px; color:#64748b; margin-top:1px;">${attrEsc(meta.contact)} • Web: <strong style="color:#0b2239;">${attrEsc(meta.website)}</strong></div>`}
        </div>
        ${rightHtml ? `<div style="flex-shrink:0;">${rightHtml}</div>` : `
          <div style="min-width:${compact ? '82px' : '102px'}; text-align:right; flex-shrink:0;">
            ${badge ? `<div style="display:inline-block; padding:2.5px 7px; background:#eef5fa; border:1.5px solid #1A659F; color:#1A659F; border-radius:4px; font-size:${compact ? '7.2px' : '8px'}; font-weight:800; text-transform:uppercase; letter-spacing:0.05em;">${attrEsc(badge)}</div>` : ''}
            <div style="font-size:${compact ? '7.5px' : '8.2px'}; color:#475569; margin-top:3px;">Date: <strong>${attrEsc(dateText)}</strong></div>
            ${refNo ? `<div style="font-size:${compact ? '7.4px' : '8px'}; color:#0b2239; margin-top:1px;">Ref: <strong>${attrEsc(refNo)}</strong></div>` : ''}
          </div>
        `}
      </div>
      <div style="display:flex; height:${compact ? '3px' : '4px'}; width:100%; margin:${compact ? '6px 0 7px' : '9px 0 10px'}; border-radius:2px; overflow:hidden;">
        <div style="flex:5; background:#1A659F;"></div>
        <div style="flex:2; background:#38bdf8;"></div>
        <div style="flex:3; background:#0b2239;"></div>
      </div>
      ${docTitle ? `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; background:#f4f8fc; border:1px solid #bfdbfe; border-left:4px solid #1A659F; padding:${compact ? '4px 9px' : '6px 12px'}; border-radius:4px;">
          <div>
            <div style="font-size:${compact ? '10.2px' : '12.5px'}; font-weight:800; color:#0b2239; text-transform:uppercase; letter-spacing:0.04em; line-height:1.2;">${attrEsc(docTitle)}</div>
            ${docSubtitle ? `<div style="font-size:${compact ? '8px' : '9.2px'}; color:#475569; margin-top:1px;">${attrEsc(docSubtitle)}</div>` : ''}
          </div>
          <div style="font-size:${compact ? '8px' : '9px'}; color:#1A659F; font-weight:700; white-space:nowrap;">Session ${attrEsc(TMS_CONFIG?.academic?.currentYear || String(new Date().getFullYear()))}</div>
        </div>
      ` : ''}
    </div>
  `;
}

/**
 * Render a compact branded verification footer with small logo mark & DD/MM/YYYY 12h timestamp.
 */
export function renderPdfMiniFooter(opts = {}) {
  const logoSrc = resolvePdfLogoUrl();
  const meta = getPdfInstitutionMeta(opts);
  const now = new Date();
  const stamp = opts.issuedAt || `${formatDateDDMMYYYY(now)}, ${formatTime12h(now)}`;
  const note = opts.note || 'Official Computer Generated Record';
  const refNo = opts.refNo || '';

  return `
    <div style="position:relative; z-index:1; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; border-top:1px dashed #cbd5e1; margin-top:${opts.marginTop || '14px'}; padding-top:6px; font-size:7.8px; color:#64748b; font-family:'Anek Malayalam',system-ui,sans-serif;">
      <div style="display:flex; align-items:center; gap:5px;">
        <img src="${attrEsc(logoSrc)}" alt="" style="width:14px; height:14px; object-fit:contain; opacity:0.85;" onerror="this.style.display='none'">
        <strong style="color:#0b2239;">${attrEsc(meta.campusLabel)}</strong>
        <span>• ${attrEsc(note)}</span>
      </div>
      <div>Verify: <strong style="color:#1A659F;">${attrEsc(meta.website)}</strong>${refNo ? ` • Ref: <strong>${attrEsc(refNo)}</strong>` : ''}</div>
      <div>Issued: <strong>${attrEsc(stamp)}</strong></div>
    </div>
  `;
}

/**
 * Render standard institutional branding header for official PDF documents.
 */
export function renderDocumentHeader(opts = {}) {
  const meta = getPdfInstitutionMeta(opts);
  const badge = opts.badge || opts.categoryLabel || 'Official Record';
  const title = opts.title || '';
  const subtitle = opts.subtitle || '';
  const docRef = opts.documentId || opts.refNo || '';
  const serialNo = opts.serialNo || '';
  const categoryLabel = opts.categoryLabel || '';
  const currentDate = opts.date || formatDateDDMMYYYY(new Date());
  const logoSrc = resolvePdfLogoUrl();

  return `
    <header class="tms-doc-header">
      <div class="tms-header-grid">
        <div class="tms-header-logo-wrap">
          <img src="${attrEsc(logoSrc)}" alt="${attrEsc(meta.name)}" class="tms-header-logo" onerror="this.style.display='none'">
        </div>
        <div class="tms-header-center">
          <div class="tms-inst-sub">${attrEsc(meta.trust)}</div>
          <h1 class="tms-inst-name">${attrEsc(meta.name)}</h1>
          <div class="tms-inst-address">
            ${attrEsc(meta.address)}
            <span class="tms-reg-pill">Regd. No. : ${attrEsc(meta.regNo)}</span>
          </div>
          <div class="tms-inst-contact">
            ${attrEsc(meta.contact)} • Web: <strong>${attrEsc(meta.website)}</strong>
          </div>
        </div>
        <div class="tms-header-badge-col" style="width:142px;">
          <div class="tms-doc-badge">${attrEsc(badge)}</div>
          ${categoryLabel && categoryLabel !== badge ? `<div class="tms-meta-date" style="font-size:7.6px;color:#1A659F;font-weight:700;">Category: ${attrEsc(categoryLabel)}</div>` : ''}
          ${serialNo ? `<div class="tms-meta-ref" style="font-size:7.8px;color:#0b2239;">Serial: <strong>${attrEsc(serialNo)}</strong></div>` : ''}
          <div class="tms-meta-date">Date: <strong>${attrEsc(currentDate)}</strong></div>
          ${docRef && docRef !== serialNo ? `<div class="tms-meta-ref">Ref: <span class="font-mono"><strong>${attrEsc(docRef)}</strong></span></div>` : ''}
        </div>
      </div>

      <div class="tms-header-accent-band">
        <div class="tms-accent-emerald"></div>
        <div class="tms-accent-gold"></div>
        <div class="tms-accent-navy"></div>
      </div>

      ${title ? `
        <div class="tms-doc-banner">
          <div>
            <h2 class="tms-doc-heading">${attrEsc(title)}</h2>
            ${subtitle ? `<div class="tms-doc-meta">${attrEsc(subtitle)}</div>` : ''}
          </div>
          <div class="tms-doc-session">Academic Session: <strong>${attrEsc(TMS_CONFIG?.academic?.currentYear || String(new Date().getFullYear()))}</strong> (${attrEsc(TMS_CONFIG?.academic?.cycle || 'Jan 01 – Dec 31')})</div>
        </div>
      ` : ''}
    </header>
  `;
}

/**
 * Render standard institutional branding footer with security verification & optional signatures.
 */
export function renderDocumentFooter(opts = {}) {
  const signatures = Array.isArray(opts.signatures) ? opts.signatures : [];
  const meta = getPdfInstitutionMeta(opts);
  const logoSrc = resolvePdfLogoUrl();
  const issuedStamp = formatDateTime12h(new Date());
  const serialNo = opts.serialNo || '';

  const sigsHtml = signatures.length ? `
    <div class="tms-signatures-row">
      ${signatures.map((title) => `
        <div class="tms-sig-block">
          <div class="tms-sig-line"></div>
          <div class="tms-sig-title">${attrEsc(title)}</div>
        </div>
      `).join('')}
    </div>
  ` : '';

  return `
    <footer class="tms-doc-footer">
      ${sigsHtml}
      <div class="tms-footer-meta-row">
        <div class="tms-footer-left" style="display:flex; align-items:center; gap:6px;">
          <img src="${attrEsc(logoSrc)}" alt="" style="width:15px; height:15px; object-fit:contain; opacity:0.85;" onerror="this.style.display='none'">
          <strong>${attrEsc(meta.name)} (${attrEsc(meta.campusLabel)})</strong>
          <span class="tms-footer-dim">• Official Record</span>
        </div>
        <div class="tms-footer-center">
          <span>${serialNo ? `Serial: <strong style="color:#0b2239;">${attrEsc(serialNo)}</strong> • ` : ''}Verify: <strong style="color:#1A659F;">${attrEsc(meta.website)}</strong></span>
        </div>
        <div class="tms-footer-right">
          <span>Issued: <strong>${attrEsc(issuedStamp)}</strong></span>
        </div>
      </div>
    </footer>
  `;
}

/**
 * Build a structured, high-contrast Key/Value table for printable documents.
 * @param {Array<[string, any]>} pairs
 * @param {object} [options] - { columns: 2 | 4 }
 */
export function kvTable(pairs, options = {}) {
  const formatVal = (v) => {
    if (v === null || v === undefined || v === '') return '&mdash;';
    return String(v);
  };

  const cols = options.columns || 2;
  if (cols === 4) {
    let rows = '';
    for (let i = 0; i < pairs.length; i += 2) {
      const p1 = pairs[i] || ['', ''];
      const p2 = pairs[i + 1] || ['', ''];
      rows += `
        <tr>
          <th style="width:18%;">${attrEsc(p1[0])}</th>
          <td style="width:32%;">${formatVal(p1[1])}</td>
          <th style="width:18%;">${attrEsc(p2[0])}</th>
          <td style="width:32%;">${formatVal(p2[1])}</td>
        </tr>`;
    }
    return `<table class="tms-kv-table tms-kv-4col"><tbody>${rows}</tbody></table>`;
  }

  return `
    <table class="tms-kv-table">
      <tbody>
        ${pairs.map(([k, v]) => `
          <tr>
            <th style="width:30%;">${attrEsc(k)}</th>
            <td>${formatVal(v)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>`;
}

/**
 * Open a high-DPI, print-ready popup window and trigger PDF print/export.
 * The user can then click "Save as PDF" with a clean, standardized filename.
 *
 * @param {string} title - Primary document title or filename descriptor
 * @param {string} bodyHtml - Main HTML payload
 * @param {object} [options] - Extended formatting options
 * @param {string} [options.filename] - Custom standardized filename (omitting .pdf)
 * @param {string} [options.subtitle] - Subtitle beneath the title
 * @param {string} [options.badge] - Category/status badge ('Official Record', 'Confidential', etc.)
 * @param {string} [options.documentId] - Optional tracking/reference code
 * @param {boolean} [options.showHeader=true] - Whether to render standard institutional header
 * @param {boolean} [options.showFooter=true] - Whether to render standard institutional footer
 * @param {Array<string>} [options.signatures] - Array of signature titles for footer
 * @param {string} [options.orientation='portrait'] - 'portrait' or 'landscape'
 * @param {string} [options.watermark] - Optional faint background watermark
 * @param {boolean} [options.autoPrint=true] - Whether to trigger window.print() automatically
 */
export function exportPdf(title, bodyHtml, options = {}) {
  const win = window.open('', '_blank');
  if (!win) {
    alert('Please allow pop-ups for this site to export the PDF document.');
    return;
  }

  const rawSize = String(options.pageSize || 'A4').toUpperCase();
  const orientation = (options.orientation === 'landscape' || rawSize.includes('LANDSCAPE')) ? 'landscape' : 'portrait';
  const pageSize = rawSize.includes('A5') ? 'A5' : 'A4';
  const sheetWidthMm = pageSize === 'A5'
    ? (orientation === 'landscape' ? '200mm' : '148mm')
    : (orientation === 'landscape' ? '287mm' : '210mm');
  const pageMargin = pageSize === 'A5' ? '6mm 6mm 7mm 6mm' : '10mm 10mm 12mm 10mm';
  const showHeader = options.showHeader !== false;
  const showFooter = options.showFooter !== false;
  const autoPrint = options.autoPrint !== false;

  // Determine category & allocate sequential serial number (separate per category & year)
  const resolvedCat = resolveDocCategory(options.category, options.badge, title, options.filename);
  const serialMeta = options.serialNo
    ? {
        serialNo: options.serialNo,
        categoryCode: resolvedCat.code,
        categoryLabel: resolvedCat.label,
        sequence: String(options.serialNo).split('-').pop() || '0001'
      }
    : nextDocumentSerial(resolvedCat.code);

  // Resolve sanitized filename starting with TGCIS_<CAT>_<YEAR-SEQ>_<Name>
  const yearSeqToken = `${serialMeta.year || TMS_CONFIG?.academic?.currentYear || new Date().getFullYear()}-${serialMeta.sequence}`;
  const defaultFilename = options.filename
    ? formatPdfFilename(options.filename, '', '', { category: serialMeta.categoryCode, serialNo: yearSeqToken })
    : formatPdfFilename(title, options.documentId || options.id, '', { category: serialMeta.categoryCode, serialNo: yearSeqToken });

  // Resolve application stylesheet & local Anek Malayalam font against current origin
  let cssHref = '';
  let anekFontHref = '';
  try {
    cssHref = new URL('app.css', document.baseURI).href;
    anekFontHref = new URL('fonts/AnekMalayalam-Regular.ttf', document.baseURI).href;
  } catch (e) {
    cssHref = 'app.css';
    anekFontHref = './fonts/AnekMalayalam-Regular.ttf';
  }

  // Header and footer generation
  const headerHtml = showHeader
    ? renderDocumentHeader({
        title: title || '',
        subtitle: options.subtitle || '',
        badge: options.badge || serialMeta.categoryLabel,
        categoryLabel: serialMeta.categoryLabel,
        serialNo: serialMeta.serialNo,
        documentId: options.documentId || options.refNo || '',
        date: options.date
      })
    : '';

  const customSerialStripHtml = !showHeader && options.showSerialStrip !== false
    ? `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; padding:4px 10px; background:#f4f8fc; border:1px solid #bfdbfe; border-radius:6px; font-size:8.5px; color:#0b2239; font-family:'Anek Malayalam',system-ui,sans-serif;">
         <div><strong style="color:#1A659F; text-transform:uppercase; letter-spacing:0.05em;">Category:</strong> <strong>${attrEsc(serialMeta.categoryLabel)} (${attrEsc(serialMeta.categoryCode)})</strong></div>
         <div><strong style="color:#1A659F; text-transform:uppercase; letter-spacing:0.05em;">Doc Serial No:</strong> <strong>${attrEsc(serialMeta.serialNo)}</strong></div>
       </div>`
    : '';

  const footerHtml = showFooter
    ? renderDocumentFooter({
        signatures: options.signatures || [],
        serialNo: serialMeta.serialNo
      })
    : '';

  const logoSrc = resolvePdfLogoUrl();
  const watermarkHtml = options.watermark
    ? `<div class="tms-watermark-overlay">${attrEsc(options.watermark)}</div>`
    : (options.showWatermark !== false && showHeader
      ? `<img src="${attrEsc(logoSrc)}" alt="" aria-hidden="true" class="tms-logo-watermark">`
      : '');

  const hasBengali = /[\u0980-\u09FF]/.test(String(bodyHtml || '')) || options.loadBengali === true;
  const hasArabic = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(bodyHtml || '')) || options.loadArabic === true;
  const fontFamilies = [];
  if (hasBengali) fontFamilies.push('family=Noto+Sans+Bengali:wght@400;500;600;700;800');
  if (hasArabic) fontFamilies.push('family=Noto+Naskh+Arabic:wght@400;500;600;700');
  const extraFontLinks = fontFamilies.length
    ? `  <link rel="preconnect" href="https://fonts.googleapis.com">\n  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fontFamilies.join('&')}&display=swap">\n`
    : '';

  const hasQr = options.loadQr === true || /tgcis-qr-box/.test(String(bodyHtml || ''));
  let qrScriptHref = './vendor/qrcode.min.js';
  try { qrScriptHref = new URL('vendor/qrcode.min.js', document.baseURI).href; } catch (e) {}
  const qrScriptTag = hasQr ? `  <script src="${qrScriptHref}"><\/script>\n` : '';

  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${attrEsc(defaultFilename)}</title>
  <link rel="preload" href="${anekFontHref}" as="font" type="font/ttf" crossorigin>
${extraFontLinks}${qrScriptTag}  <link rel="stylesheet" href="${cssHref}">
  <style>
    @font-face {
      font-family: 'Anek Malayalam';
      src: url('${anekFontHref}') format('truetype');
      font-weight: 100 900;
      font-style: normal;
      font-display: block;
    }

    *, *::before, *::after {
      box-sizing: border-box;
      font-family: 'Anek Malayalam', 'Noto Sans Bengali', 'Noto Naskh Arabic', system-ui, -apple-system, sans-serif;
    }

    .bn-txt, .bn-txt * {
      font-family: 'Noto Sans Bengali', 'Nirmala UI', 'Vrinda', 'Lohit Bengali', sans-serif !important;
    }

    .ar-txt, .ar-txt * {
      font-family: 'Noto Naskh Arabic', 'Traditional Arabic', 'Segoe UI', serif !important;
      direction: rtl;
      unicode-bidi: isolate;
    }

    .tgcis-qr-box img, .tgcis-qr-box canvas {
      display: block;
      width: 100% !important;
      height: 100% !important;
      image-rendering: pixelated;
      image-rendering: crisp-edges;
    }

    @page {
      size: ${pageSize} ${orientation};
      margin: ${pageMargin};
    }

    html, body {
      margin: 0;
      padding: 0;
      background: linear-gradient(180deg, #e2e8f0 0%, #eef2f6 100%);
      color: #0f172a;
      font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif !important;
      font-size: 11px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    /* Executive Print Preview Toolbar (Screen Only) */
    .tms-pdf-toolbar {
      position: sticky;
      top: 0;
      z-index: 9999;
      background: linear-gradient(135deg, #0b2239 0%, #134e7a 100%);
      color: #ffffff;
      padding: 12px 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      box-shadow: 0 8px 24px rgba(11, 34, 57, 0.28);
      border-bottom: 2px solid #38bdf8;
    }

    .tms-toolbar-info {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }

    .tms-toolbar-badge {
      background: rgba(56, 189, 248, 0.22);
      border: 1px solid rgba(186, 230, 253, 0.45);
      color: #e0f2fe;
      font-size: 10px;
      font-weight: 800;
      padding: 4px 10px;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      white-space: nowrap;
    }

    .tms-toolbar-title {
      font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;
      font-weight: 700;
      font-size: 13.5px;
      color: #ffffff;
      letter-spacing: 0.01em;
      overflow-wrap: anywhere;
      line-height: 1.25;
    }

    .tms-toolbar-sub {
      font-size: 10.5px;
      color: #bae6fd;
      font-weight: 600;
      margin-top: 2px;
      line-height: 1.25;
    }

    .tms-toolbar-meta {
      min-width: 0;
      flex: 1;
    }

    .tms-toolbar-badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 2px;
    }

    .tms-toolbar-actions {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-shrink: 0;
    }

    .tms-sheet-scroller {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      padding: 16px 12px 28px;
      display: flex;
      justify-content: center;
    }

    .tms-btn-zoom {
      display: none;
    }

    /* Mobile Print Preview Polish (Screen Only — Print remains pure A4) */
    @media screen and (max-width: 768px) {
      .tms-pdf-toolbar {
        padding: 10px 12px;
        gap: 10px;
        flex-direction: column;
        align-items: stretch;
      }
      .tms-toolbar-info {
        gap: 10px;
        width: 100%;
        align-items: flex-start;
      }
      .tms-toolbar-logo {
        width: 32px !important;
        height: 32px !important;
      }
      .tms-toolbar-badge {
        font-size: 9px;
        padding: 2.5px 8px;
      }
      .tms-toolbar-title {
        font-size: 12px;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .tms-toolbar-sub {
        font-size: 9.5px;
      }
      .tms-toolbar-actions {
        display: grid;
        grid-template-columns: auto auto 1fr;
        gap: 7px;
        width: 100%;
      }
      .tms-btn {
        min-height: 40px;
        padding: 8px 12px;
        font-size: 11.5px;
        justify-content: center;
        white-space: nowrap;
      }
      .tms-btn-zoom {
        display: inline-flex;
      }
      .tms-toolbar-tip {
        padding: 6px 12px;
        font-size: 10px;
        line-height: 1.35;
        text-align: left;
      }
      .tms-sheet-scroller {
        padding: 10px 8px 24px;
        justify-content: flex-start;
        align-items: flex-start;
      }
      .tms-pdf-sheet {
        width: ${sheetWidthMm} !important;
        min-width: ${sheetWidthMm} !important;
        max-width: none !important;
        margin: 0 auto !important;
        padding: 10mm 11mm !important;
        border-radius: 6px;
        flex-shrink: 0;
        transform-origin: top left;
      }
      .tms-sheet-scroller.is-fit {
        overflow-x: hidden;
        justify-content: center;
      }
      .tms-sheet-scroller.is-fit .tms-pdf-sheet {
        margin: 0 !important;
      }
    }

    .tms-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 9px 18px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      border: none;
      transition: all 0.15s ease;
      font-family: inherit;
    }

    .tms-btn-primary {
      background: linear-gradient(135deg, #1A659F 0%, #2563eb 100%);
      color: #ffffff;
      border: 1px solid rgba(186, 230, 253, 0.4);
      box-shadow: 0 4px 12px rgba(26, 101, 159, 0.42);
    }
    .tms-btn-primary:hover {
      background: linear-gradient(135deg, #134e7a 0%, #1d4ed8 100%);
      transform: translateY(-1px);
    }

    .tms-btn-secondary {
      background: rgba(255, 255, 255, 0.12);
      color: #f1f5f9;
      border: 1px solid rgba(255, 255, 255, 0.25);
    }
    .tms-btn-secondary:hover {
      background: rgba(255, 255, 255, 0.22);
    }

    .tms-toolbar-tip {
      background: #eff6ff;
      color: #1e3a5f;
      border-bottom: 1px solid #bfdbfe;
      padding: 7px 24px;
      font-size: 11px;
      text-align: center;
      font-weight: 500;
    }

    /* Document Sheet Wrapper */
    .tms-pdf-sheet {
      max-width: ${sheetWidthMm};
      margin: 16px auto;
      background: #ffffff;
      padding: ${pageSize === 'A5' ? '6mm 7mm' : '12mm 14mm'};
      box-shadow: 0 10px 30px rgba(0,0,0,0.1);
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      position: relative;
      min-height: ${pageSize === 'A5' ? (orientation === 'landscape' ? '138mm' : '198mm') : (orientation === 'landscape' ? '190mm' : '285mm')};
      box-sizing: border-box;
    }

    /* Print Overrides */
    @media print {
      html, body {
        background: #ffffff !important;
        padding: 0 !important;
      }
      .no-print, .tms-pdf-toolbar, .tms-toolbar-tip {
        display: none !important;
      }
      .tms-sheet-scroller {
        display: block !important;
        overflow: visible !important;
        padding: 0 !important;
        margin: 0 !important;
        height: auto !important;
      }
      .tms-pdf-sheet {
        max-width: 100% !important;
        min-width: 0 !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        box-shadow: none !important;
        min-height: auto !important;
        zoom: 1 !important;
        transform: none !important;
      }
    }

    /* Header Styling */
    .tms-doc-header {
      margin-bottom: 14px;
      position: relative;
    }

    .tms-header-grid {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }

    .tms-header-logo-wrap {
      width: 68px;
      height: 68px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 4px;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      background: #ffffff;
    }

    .tms-header-logo {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }

    .tms-header-center {
      flex: 1;
      text-align: center;
    }

    .tms-inst-sub {
      font-size: 9px;
      font-weight: 700;
      color: #1A659F;
      text-transform: uppercase;
      letter-spacing: 0.7px;
      margin-bottom: 2px;
    }

    .tms-inst-name {
      font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;
      font-size: 20px;
      font-weight: 900;
      color: #0b2239;
      letter-spacing: 0.5px;
      line-height: 1.15;
      margin: 0 0 2px 0;
      text-transform: uppercase;
    }

    .tms-inst-address {
      font-size: 9px;
      color: #334155;
      margin-bottom: 2px;
    }

    .tms-reg-pill {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 6px;
      background: #eef5fa;
      border: 1px solid #bfdbfe;
      border-radius: 3px;
      font-weight: 700;
      font-size: 8px;
      color: #0b2239;
    }

    .tms-inst-contact {
      font-size: 8.5px;
      color: #64748b;
    }

    .tms-header-badge-col {
      width: 108px;
      text-align: right;
      flex-shrink: 0;
    }

    .tms-doc-badge {
      display: inline-block;
      padding: 3px 8px;
      background: #eef5fa;
      border: 1.5px solid #1A659F;
      color: #1A659F;
      border-radius: 4px;
      font-size: 8.2px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }

    .tms-meta-date, .tms-meta-ref {
      font-size: 8.5px;
      color: #475569;
      margin-top: 4px;
    }

    .tms-header-accent-band {
      display: flex;
      height: 4px;
      width: 100%;
      margin: 10px 0 12px 0;
      border-radius: 2px;
      overflow: hidden;
    }
    .tms-accent-emerald { flex: 5; background: #1A659F; }
    .tms-accent-gold { flex: 2; background: #38bdf8; }
    .tms-accent-navy { flex: 3; background: #0b2239; }

    .tms-doc-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      background: #f4f8fc;
      border: 1px solid #bfdbfe;
      border-left: 4px solid #1A659F;
      padding: 7px 12px;
      margin-bottom: 14px;
      border-radius: 4px;
    }

    .tms-doc-heading {
      font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;
      font-size: 13.5px;
      font-weight: 800;
      color: #0f172a;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin: 0;
    }

    .tms-doc-meta {
      font-size: 9.5px;
      color: #64748b;
      margin-top: 1px;
    }

    .tms-doc-session {
      font-size: 9.5px;
      color: #334155;
    }

    /* Content Tables & Elements */
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
    }

    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
      font-size: 10px;
    }

    th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
    }

    .tms-kv-table th {
      background: #f8fafc;
      color: #334155;
      font-weight: 700;
      text-align: left;
      border: 1px solid #e2e8f0;
      font-size: 10px;
    }
    .tms-kv-table td {
      border: 1px solid #e2e8f0;
      font-size: 10px;
    }

    .font-mono {
      font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;
    }

    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 8.5px;
      font-weight: 700;
    }
    .badge-success { background: #dcfce7; color: #15803d; }
    .badge-info { background: #e0f2fe; color: #0369a1; }
    .badge-warning { background: #fef3c7; color: #b45309; }
    .badge-danger { background: #fee2e2; color: #b91c1c; }

    /* Footer Styling */
    .tms-doc-footer {
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1.5px solid #cbd5e1;
      font-size: 8.5px;
      color: #64748b;
      page-break-inside: avoid;
    }

    .tms-signatures-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-bottom: 22px;
      padding-top: 28px;
    }

    .tms-sig-block {
      text-align: center;
      min-width: 140px;
    }

    .tms-sig-line {
      border-top: 1.5px solid #0f172a;
      margin-bottom: 4px;
    }

    .tms-sig-title {
      font-size: 9px;
      font-weight: 700;
      color: #0f172a;
    }

    .tms-footer-meta-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 1px dashed #cbd5e1;
      padding-top: 6px;
    }

    .page-break {
      page-break-after: always;
      break-after: page;
    }

    .avoid-break {
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .tms-logo-watermark {
      position: absolute;
      top: 52%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 300px;
      height: 300px;
      object-fit: contain;
      opacity: 0.04;
      pointer-events: none;
      z-index: 0;
    }

    .tms-doc-header, .tms-doc-footer, .tms-pdf-sheet > table, .tms-pdf-sheet > div {
      position: relative;
      z-index: 1;
    }

    /* Watermark */
    .tms-watermark-overlay {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-35deg);
      font-size: 64px;
      font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;
      font-weight: 900;
      color: rgba(15, 23, 42, 0.04);
      pointer-events: none;
      z-index: 0;
      white-space: nowrap;
      text-transform: uppercase;
      letter-spacing: 6px;
    }
  </style>
  ${options.styles ? `<style>${options.styles}</style>` : ''}
</head>
<body>
  <!-- Print Screen Toolbar -->
  <div class="tms-pdf-toolbar no-print">
    <div class="tms-toolbar-info">
      <img src="${attrEsc(logoSrc)}" alt="TGCIS" class="tms-toolbar-logo" style="width:30px; height:30px; object-fit:contain; background:#ffffff; border-radius:7px; padding:2px; flex-shrink:0;" onerror="this.style.display='none'">
      <div class="tms-toolbar-meta">
        <div class="tms-toolbar-badge-row">
          <span class="tms-toolbar-badge">TGCIS ERP • ${attrEsc(serialMeta.categoryCode)} • ${pageSize} ${orientation.toUpperCase()}</span>
        </div>
        <div class="tms-toolbar-title">${attrEsc(defaultFilename)}</div>
        <div class="tms-toolbar-sub">Category: ${attrEsc(serialMeta.categoryLabel)} • Serial: ${attrEsc(serialMeta.serialNo)}</div>
      </div>
    </div>
    <div class="tms-toolbar-actions">
      <button class="tms-btn tms-btn-secondary" onclick="window.close()" title="Close document preview">
        Close
      </button>
      <button class="tms-btn tms-btn-secondary tms-btn-zoom" id="btn-toggle-fit" type="button" title="Toggle Fit-to-Screen vs Actual ${pageSize} size">
        Actual ${pageSize}
      </button>
      <button class="tms-btn tms-btn-primary" onclick="window.print()" title="Print or Save as PDF (Ctrl + P)">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;margin-right:2px;"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>Print / Save PDF
      </button>
    </div>
  </div>

  <div class="tms-toolbar-tip no-print">
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;margin-right:4px;"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg><strong>Tip:</strong> Select <strong>"Save as PDF"</strong>, Paper Size <strong>A4</strong>, and turn ON <strong>"Background graphics"</strong> for sharp logos &amp; colors.
  </div>

  <div class="tms-sheet-scroller" id="tms-sheet-scroller">
    <main class="tms-pdf-sheet" id="tms-pdf-sheet">
      ${watermarkHtml}
      ${customSerialStripHtml}
      ${headerHtml}
      ${bodyHtml}
      ${footerHtml}
    </main>
  </div>

  <script>
    (function () {
      var scroller = document.getElementById('tms-sheet-scroller');
      var sheet = document.getElementById('tms-pdf-sheet');
      var btnFit = document.getElementById('btn-toggle-fit');
      var fitMode = true;

      function applyMobileScale() {
        if (!scroller || !sheet) return;
        if (window.innerWidth > 768) {
          scroller.classList.remove('is-fit');
          scroller.style.height = '';
          sheet.style.transform = '';
          sheet.style.marginBottom = '';
          return;
        }
        if (!fitMode) {
          scroller.classList.remove('is-fit');
          scroller.style.height = '';
          sheet.style.transform = 'none';
          sheet.style.marginBottom = '';
          if (btnFit) btnFit.textContent = 'Fit Screen';
          return;
        }
        scroller.classList.add('is-fit');
        sheet.style.transform = 'none';
        var avail = Math.max(240, window.innerWidth - 16);
        var naturalW = sheet.scrollWidth || sheet.offsetWidth || 794;
        var scale = Math.min(1, avail / naturalW);
        sheet.style.transformOrigin = 'top center';
        sheet.style.transform = 'scale(' + scale.toFixed(4) + ')';
        var scaledH = Math.ceil((sheet.offsetHeight || 1000) * scale);
        scroller.style.height = (scaledH + 34) + 'px';
        if (btnFit) btnFit.textContent = 'Actual A4';
      }

      if (btnFit) {
        btnFit.addEventListener('click', function () {
          fitMode = !fitMode;
          applyMobileScale();
        });
      }
      window.addEventListener('resize', applyMobileScale);
      window.addEventListener('beforeprint', function () {
        if (scroller) { scroller.style.height = ''; scroller.classList.remove('is-fit'); }
        if (sheet) { sheet.style.transform = 'none'; }
      });
      window.addEventListener('afterprint', applyMobileScale);
      window.addEventListener('load', function () {
        setTimeout(applyMobileScale, 40);
        if (document.fonts && document.fonts.ready) {
          document.fonts.ready.then(function () { setTimeout(applyMobileScale, 40); });
        }
      });
      applyMobileScale();
    })();
  <\/script>

  ${hasQr ? `<script>
    (function () {
      function renderAllQrs() {
        if (!window.QRCode) return;
        document.querySelectorAll('.tgcis-qr-box[data-qr]').forEach(function (el) {
          if (el.dataset.qrRendered === '1') return;
          var txt = el.getAttribute('data-qr') || '';
          var sz = parseInt(el.getAttribute('data-size') || '180', 10) || 180;
          if (!txt) return;
          el.innerHTML = '';
          new window.QRCode(el, {
            text: txt,
            width: sz,
            height: sz,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: window.QRCode.CorrectLevel.M
          });
          el.dataset.qrRendered = '1';
        });
      }
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', renderAllQrs);
      } else {
        renderAllQrs();
      }
      window.addEventListener('load', renderAllQrs);
      window.addEventListener('beforeprint', renderAllQrs);
    })();
  <\/script>` : ''}

  ${autoPrint ? `<script>
    window.addEventListener('load', function() {
      var trigger = function() { setTimeout(function() { window.print(); }, 250); };
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(trigger, trigger);
      } else {
        trigger();
      }
    });
  <\/script>` : ''}
</body>
</html>`;

  win.document.open();
  win.document.write(fullHtml);
  win.document.close();
  win.focus();
}

/**
 * Universal Native Web Share API helper with clipboard fallback
 */
export async function shareContent({ title, text, url }) {
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({
        title: title || 'Thaiba College of Integrated Studies',
        text: text || '',
        url: url || window.location.href
      });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
    }
  }
  const sharePayload = `${title ? '*' + title + '*\n' : ''}${text || ''}${url ? '\n' + url : ''}`;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(sharePayload);
      return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

export default {
  downloadCsv,
  exportPdf,
  formatPdfFilename,
  renderDocumentHeader,
  renderDocumentFooter,
  kvTable,
  shareContent,
  DOC_CATEGORIES,
  resolveDocCategory,
  nextDocumentSerial,
  syncCloudDocumentSerials,
  getDocumentSerialSummary
};
