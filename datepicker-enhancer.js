/**
 * THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Universal 3D-Badge Date Picker
 * INDUCCION-style calendar modal themed in TGCIS Royal Blue (#1A659F / #0F4C81 / #38BDF8),
 * with full Light & Dark Hall Mode support.
 * Auto-enhances every <input type="date"> and [data-datepicker].
 */

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const CHEVRON_DOWN_SVG = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 10l5 5 5-5z"/></svg>`;
const CHEVRON_LEFT_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`;
const CHEVRON_RIGHT_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;
const CALENDAR_INPUT_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`;

let activeOverlay = null;

function ensureStyles() {
  if (typeof document === 'undefined') return;
  const old = document.getElementById('tms-tps-datepicker-styles');
  if (old) old.remove();

  const style = document.createElement('style');
  style.id = 'tms-tps-datepicker-styles';
  style.textContent = `
/* Universal Date Input Field & Trigger */
.tps-date-input-wrapper {
  position: relative !important;
  display: flex !important;
  align-items: center !important;
  width: 100% !important;
  min-width: 158px !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
  cursor: pointer !important;
}

.tps-date-input-wrapper.is-inline {
  width: auto !important;
  flex: 0 0 auto !important;
  min-width: 162px !important;
}

.tps-date-input-field {
  cursor: pointer !important;
  background-color: #FFFFFF !important;
  border: 1.5px solid #E2E8F0 !important;
  border-radius: 9999px !important;
  padding: 8px 40px 8px 14px !important;
  min-height: 40px !important;
  width: 100% !important;
  min-width: 158px !important;
  box-sizing: border-box !important;
  font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif !important;
  font-size: 0.88rem !important;
  font-weight: 600 !important;
  color: #0F172A !important;
  outline: none !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: clip !important;
  font-variant-numeric: tabular-nums !important;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease !important;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04) !important;
}

.tps-date-input-field:hover:not(:disabled) {
  border-color: #1A659F !important;
  background-color: #F8FAFC !important;
}

.tps-date-input-field:focus {
  border-color: #1A659F !important;
  box-shadow: 0 0 0 3px rgba(26, 101, 159, 0.16) !important;
}

.tps-date-input-field:disabled,
.tps-date-input-field.is-readonly {
  background-color: #F1F5F9 !important;
  color: #64748B !important;
  cursor: default !important;
}

.tps-date-icon {
  position: absolute !important;
  right: 12px !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
  width: 18px !important;
  height: 18px !important;
  color: #1A659F !important;
  pointer-events: none !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
}

@media (max-width: 600px) {
  .tps-date-input-wrapper:not(.is-inline),
  .tps-date-input-wrapper:not(.is-inline) .tps-date-input-field {
    min-width: 0 !important;
  }
  .tps-date-input-field {
    padding: 8px 34px 8px 11px !important;
    font-size: 0.82rem !important;
  }
  .tps-date-icon {
    right: 10px !important;
    width: 16px !important;
    height: 16px !important;
  }
}

/* Modal Overlay (matches Time Picker) */
.tps-cal-overlay {
  position: fixed !important;
  inset: 0 !important;
  z-index: 999999 !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  padding: 16px !important;
  background: rgba(11, 34, 57, 0.42) !important;
  backdrop-filter: blur(4px) !important;
  -webkit-backdrop-filter: blur(4px) !important;
  animation: tpsCalFade 0.16s ease !important;
}

@keyframes tpsCalFade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes tpsCalPop {
  from { opacity: 0; transform: scale(0.96) translateY(6px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}

/* INDUCCION-Style Calendar Card */
.tps-calendar-popup {
  position: relative !important;
  width: min(352px, 100%) !important;
  max-width: 100% !important;
  background: #FFFFFF !important;
  border: 1px solid #E2E8F0 !important;
  border-radius: 28px !important;
  padding: 22px 24px 18px !important;
  box-shadow: 0 24px 60px rgba(11, 34, 57, 0.24), 0 6px 18px rgba(11, 34, 57, 0.08) !important;
  font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif !important;
  color: #0F172A !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  box-sizing: border-box !important;
  animation: tpsCalPop 0.18s cubic-bezier(0.16, 1, 0.3, 1) !important;
}

.tps-cal-top-section {
  display: flex !important;
  align-items: flex-start !important;
  justify-content: space-between !important;
  gap: 12px !important;
  margin-bottom: 18px !important;
}

.tps-cal-top-left {
  display: flex !important;
  flex-direction: column !important;
  gap: 10px !important;
  min-width: 0 !important;
}

.tps-cal-kicker {
  font-size: 0.72rem !important;
  font-weight: 800 !important;
  letter-spacing: 0.1em !important;
  text-transform: uppercase !important;
  color: #1A659F !important;
  line-height: 1.2 !important;
  margin: 0 !important;
}

.tps-cal-pills-row {
  display: flex !important;
  align-items: center !important;
  gap: 8px !important;
  flex-wrap: wrap !important;
}

.tps-cal-pill-btn {
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
  background: #FFFFFF !important;
  border: 1px solid #E2E8F0 !important;
  border-radius: 9999px !important;
  padding: 6px 12px 6px 14px !important;
  font-size: 0.88rem !important;
  font-weight: 700 !important;
  color: #0F172A !important;
  cursor: pointer !important;
  transition: all 0.16s ease !important;
  outline: none !important;
  font-family: inherit !important;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04) !important;
}

.tps-cal-pill-btn:hover {
  background: #EEF5FA !important;
  border-color: #1A659F !important;
  color: #1A659F !important;
}

.tps-cal-pill-btn svg {
  color: #64748B !important;
  transition: color 0.16s ease, transform 0.16s ease !important;
  flex-shrink: 0 !important;
}

.tps-cal-pill-btn:hover svg {
  color: #1A659F !important;
  transform: translateY(1px) !important;
}

/* 3D Floating Royal Blue Calendar Badge */
.tps-cal-badge-card {
  position: relative !important;
  width: 58px !important;
  height: 62px !important;
  background: linear-gradient(155deg, #2579B8 0%, #1A659F 55%, #0F4C81 100%) !important;
  border-radius: 16px !important;
  display: flex !important;
  flex-direction: column !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 1px !important;
  padding-top: 4px !important;
  box-shadow: 0 12px 24px rgba(26, 101, 159, 0.34), inset 0 1px 1px rgba(255, 255, 255, 0.45) !important;
  flex-shrink: 0 !important;
  margin-top: 2px !important;
  box-sizing: border-box !important;
}

.tps-cal-badge-tabs {
  position: absolute !important;
  top: -6px !important;
  left: 0 !important;
  right: 0 !important;
  display: flex !important;
  justify-content: space-between !important;
  padding: 0 13px !important;
}

.tps-cal-badge-tabs .tps-cal-tab {
  width: 6px !important;
  height: 12px !important;
  background: #FFFFFF !important;
  border: 1.5px solid #0F4C81 !important;
  border-radius: 4px !important;
  box-shadow: 0 1px 3px rgba(11, 34, 57, 0.25) !important;
}

.tps-cal-badge-month {
  font-size: 0.66rem !important;
  font-weight: 800 !important;
  letter-spacing: 0.08em !important;
  text-transform: uppercase !important;
  color: rgba(255, 255, 255, 0.94) !important;
  line-height: 1 !important;
}

.tps-cal-badge-num {
  font-size: 1.55rem !important;
  font-weight: 800 !important;
  color: #FFFFFF !important;
  letter-spacing: -0.03em !important;
  line-height: 1.05 !important;
  text-shadow: 0 1px 2px rgba(11, 34, 57, 0.2) !important;
}

/* Weekday Row */
.tps-cal-weekdays {
  display: grid !important;
  grid-template-columns: repeat(7, 1fr) !important;
  text-align: center !important;
  margin: 0 0 8px !important;
}

.tps-cal-weekdays span {
  font-size: 0.7rem !important;
  font-weight: 700 !important;
  color: #64748B !important;
  letter-spacing: 0.04em !important;
  padding: 4px 0 !important;
}

.tps-cal-weekdays span.weekday-sun {
  color: #1A659F !important;
  font-weight: 800 !important;
}

/* Days Grid */
.tps-cal-days-grid {
  display: grid !important;
  grid-template-columns: repeat(7, 1fr) !important;
  gap: 2px !important;
  row-gap: 4px !important;
  margin-bottom: 14px !important;
}

.tps-cal-day {
  width: 38px !important;
  height: 38px !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  font-size: 0.88rem !important;
  font-weight: 700 !important;
  cursor: pointer !important;
  border-radius: 50% !important;
  border: 1.5px solid transparent !important;
  transition: background-color 0.14s ease, color 0.14s ease, transform 0.14s ease, box-shadow 0.14s ease !important;
  margin: 0 auto !important;
  position: relative !important;
  box-sizing: border-box !important;
}

.tps-cal-day.current-month {
  color: #0F172A !important;
}

.tps-cal-day.other-month {
  color: #94A3B8 !important;
  font-weight: 500 !important;
}

.tps-cal-day:hover:not(.selected) {
  background: #EEF5FA !important;
  color: #1A659F !important;
}

.tps-cal-day.today:not(.selected) {
  color: #1A659F !important;
  font-weight: 800 !important;
  border-color: #1A659F !important;
}

.tps-cal-day.selected {
  background: #1A659F !important;
  color: #FFFFFF !important;
  font-weight: 800 !important;
  border-color: #1A659F !important;
  box-shadow: 0 8px 18px rgba(26, 101, 159, 0.38) !important;
  transform: scale(1.04) !important;
}

/* Footer Bar */
.tps-cal-footer {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  border-top: 1px solid #E2E8F0 !important;
  padding-top: 12px !important;
  gap: 8px !important;
}

.tps-cal-footer-group {
  display: flex !important;
  align-items: center !important;
  gap: 4px !important;
}

.tps-cal-btn-text {
  border: none !important;
  background: transparent !important;
  padding: 7px 10px !important;
  font-family: inherit !important;
  font-size: 0.85rem !important;
  font-weight: 700 !important;
  color: #64748B !important;
  cursor: pointer !important;
  border-radius: 10px !important;
  transition: background-color 0.14s ease, color 0.14s ease !important;
}

.tps-cal-btn-text:hover {
  background: #F1F5F9 !important;
  color: #0F172A !important;
}

.tps-cal-btn-apply {
  border: none !important;
  background: linear-gradient(135deg, #1A659F, #0F4C81) !important;
  color: #FFFFFF !important;
  padding: 9px 22px !important;
  border-radius: 9999px !important;
  font-family: inherit !important;
  font-size: 0.88rem !important;
  font-weight: 800 !important;
  cursor: pointer !important;
  box-shadow: 0 8px 20px rgba(26, 101, 159, 0.3) !important;
  transition: filter 0.15s ease, transform 0.12s ease !important;
  outline: none !important;
}

.tps-cal-btn-apply:hover {
  filter: brightness(1.07) !important;
}

.tps-cal-btn-apply:active {
  transform: translateY(1px) !important;
}

/* Sub-views: Month and Year 3x4 grids */
.tps-cal-header {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 8px !important;
  margin-bottom: 12px !important;
}

.tps-cal-title {
  font-size: 0.96rem !important;
  font-weight: 800 !important;
  color: #0F172A !important;
  letter-spacing: -0.01em !important;
}

.tps-cal-nav-btn {
  width: 34px !important;
  height: 34px !important;
  border-radius: 50% !important;
  border: 1px solid #E2E8F0 !important;
  background: #FFFFFF !important;
  color: #334155 !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  cursor: pointer !important;
  transition: all 0.15s ease !important;
  padding: 0 !important;
}

.tps-cal-nav-btn:hover {
  background: #EEF5FA !important;
  color: #1A659F !important;
  border-color: #1A659F !important;
}

.tps-cal-grid-select {
  display: grid !important;
  grid-template-columns: repeat(3, 1fr) !important;
  gap: 8px !important;
  padding: 4px 0 14px !important;
}

.tps-cal-grid-item {
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  padding: 13px 8px !important;
  font-size: 0.88rem !important;
  font-weight: 700 !important;
  color: #1E293B !important;
  background: #F8FAFC !important;
  border: 1px solid #E2E8F0 !important;
  border-radius: 14px !important;
  cursor: pointer !important;
  transition: all 0.15s ease !important;
  text-align: center !important;
}

.tps-cal-grid-item:hover {
  background: #EEF5FA !important;
  border-color: #1A659F !important;
  color: #1A659F !important;
}

.tps-cal-grid-item.selected {
  background: #1A659F !important;
  color: #FFFFFF !important;
  border-color: #1A659F !important;
  box-shadow: 0 6px 14px rgba(26, 101, 159, 0.34) !important;
}

.tps-cal-back-link {
  border: none !important;
  background: transparent !important;
  padding: 7px 6px !important;
  font-family: inherit !important;
  font-size: 0.85rem !important;
  font-weight: 700 !important;
  color: #1A659F !important;
  cursor: pointer !important;
  border-radius: 8px !important;
}

.tps-cal-back-link:hover {
  background: #EEF5FA !important;
}

/* ================= Dark Hall Mode ================= */
html.dark-hall-mode .tps-date-input-field,
body.dark-hall-mode .tps-date-input-field {
  background-color: #141C27 !important;
  border-color: #263549 !important;
  color: #F8FAFC !important;
}

html.dark-hall-mode .tps-date-input-field:hover:not(:disabled),
body.dark-hall-mode .tps-date-input-field:hover:not(:disabled) {
  background-color: #192433 !important;
  border-color: #38BDF8 !important;
}

html.dark-hall-mode .tps-date-input-field:disabled,
html.dark-hall-mode .tps-date-input-field.is-readonly,
body.dark-hall-mode .tps-date-input-field:disabled,
body.dark-hall-mode .tps-date-input-field.is-readonly {
  background-color: #0F1722 !important;
  color: #94A3B8 !important;
}

html.dark-hall-mode .tps-date-icon,
body.dark-hall-mode .tps-date-icon {
  color: #38BDF8 !important;
}

html.dark-hall-mode .tps-calendar-popup,
body.dark-hall-mode .tps-calendar-popup {
  background: #111822 !important;
  border-color: #263549 !important;
  color: #F8FAFC !important;
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.55) !important;
}

html.dark-hall-mode .tps-cal-kicker,
body.dark-hall-mode .tps-cal-kicker {
  color: #7DD3FC !important;
}

html.dark-hall-mode .tps-cal-pill-btn,
body.dark-hall-mode .tps-cal-pill-btn {
  background: #141C27 !important;
  border-color: #263549 !important;
  color: #F8FAFC !important;
}

html.dark-hall-mode .tps-cal-pill-btn:hover,
body.dark-hall-mode .tps-cal-pill-btn:hover {
  background: rgba(26, 101, 159, 0.28) !important;
  border-color: #38BDF8 !important;
  color: #BAE6FD !important;
}

html.dark-hall-mode .tps-cal-pill-btn svg,
body.dark-hall-mode .tps-cal-pill-btn svg {
  color: #94A3B8 !important;
}

html.dark-hall-mode .tps-cal-badge-tabs .tps-cal-tab,
body.dark-hall-mode .tps-cal-badge-tabs .tps-cal-tab {
  background: #E2E8F0 !important;
  border-color: #111822 !important;
}

html.dark-hall-mode .tps-cal-weekdays span,
body.dark-hall-mode .tps-cal-weekdays span {
  color: #94A3B8 !important;
}

html.dark-hall-mode .tps-cal-weekdays span.weekday-sun,
body.dark-hall-mode .tps-cal-weekdays span.weekday-sun {
  color: #38BDF8 !important;
}

html.dark-hall-mode .tps-cal-day.current-month,
body.dark-hall-mode .tps-cal-day.current-month {
  color: #F1F5F9 !important;
}

html.dark-hall-mode .tps-cal-day.other-month,
body.dark-hall-mode .tps-cal-day.other-month {
  color: #475569 !important;
}

html.dark-hall-mode .tps-cal-day:hover:not(.selected),
body.dark-hall-mode .tps-cal-day:hover:not(.selected) {
  background: rgba(56, 189, 248, 0.14) !important;
  color: #BAE6FD !important;
}

html.dark-hall-mode .tps-cal-day.today:not(.selected),
body.dark-hall-mode .tps-cal-day.today:not(.selected) {
  color: #38BDF8 !important;
  border-color: #38BDF8 !important;
}

html.dark-hall-mode .tps-cal-day.selected,
body.dark-hall-mode .tps-cal-day.selected {
  background: #1A659F !important;
  border-color: #38BDF8 !important;
  color: #FFFFFF !important;
  box-shadow: 0 8px 20px rgba(26, 101, 159, 0.45) !important;
}

html.dark-hall-mode .tps-cal-footer,
body.dark-hall-mode .tps-cal-footer {
  border-top-color: #263549 !important;
}

html.dark-hall-mode .tps-cal-btn-text,
body.dark-hall-mode .tps-cal-btn-text {
  color: #94A3B8 !important;
}

html.dark-hall-mode .tps-cal-btn-text:hover,
body.dark-hall-mode .tps-cal-btn-text:hover {
  background: #1B2635 !important;
  color: #F8FAFC !important;
}

html.dark-hall-mode .tps-cal-title,
body.dark-hall-mode .tps-cal-title {
  color: #F8FAFC !important;
}

html.dark-hall-mode .tps-cal-nav-btn,
body.dark-hall-mode .tps-cal-nav-btn {
  background: #141C27 !important;
  border-color: #263549 !important;
  color: #CBD5E1 !important;
}

html.dark-hall-mode .tps-cal-nav-btn:hover,
body.dark-hall-mode .tps-cal-nav-btn:hover {
  background: rgba(26, 101, 159, 0.25) !important;
  border-color: #38BDF8 !important;
  color: #BAE6FD !important;
}

html.dark-hall-mode .tps-cal-grid-item,
body.dark-hall-mode .tps-cal-grid-item {
  background: #141C27 !important;
  border-color: #263549 !important;
  color: #E2E8F0 !important;
}

html.dark-hall-mode .tps-cal-grid-item:hover,
body.dark-hall-mode .tps-cal-grid-item:hover {
  background: rgba(26, 101, 159, 0.25) !important;
  border-color: #38BDF8 !important;
  color: #BAE6FD !important;
}

html.dark-hall-mode .tps-cal-grid-item.selected,
body.dark-hall-mode .tps-cal-grid-item.selected {
  background: #1A659F !important;
  border-color: #38BDF8 !important;
  color: #FFFFFF !important;
}

html.dark-hall-mode .tps-cal-back-link,
body.dark-hall-mode .tps-cal-back-link {
  color: #7DD3FC !important;
}

html.dark-hall-mode .tps-cal-back-link:hover,
body.dark-hall-mode .tps-cal-back-link:hover {
  background: rgba(56, 189, 248, 0.14) !important;
}
`;
  document.head.appendChild(style);
}
ensureStyles();

function padZero(n) {
  return String(n).padStart(2, '0');
}

function parseDate(v) {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const str = String(v).trim();
  const parts = str.split('T')[0].split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) return new Date(y, m, d);
  }
  const dt = new Date(str);
  return isNaN(dt.getTime()) ? null : dt;
}

function formatIso(d) {
  if (!d || isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${padZero(d.getMonth() + 1)}-${padZero(d.getDate())}`;
}

function formatDisplay(d) {
  if (!d || isNaN(d.getTime())) return '';
  return `${padZero(d.getDate())}/${padZero(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function getDaysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

function closePopup() {
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeOverlay) closePopup();
  });
}

export function openDatePickerModal(input) {
  ensureStyles();
  closePopup();

  const curDate = parseDate(input.value) || new Date();
  let viewYear = curDate.getFullYear();
  let viewMonth = curDate.getMonth();
  let selectedDate = new Date(curDate.getFullYear(), curDate.getMonth(), curDate.getDate());
  let currentView = 'days'; // 'days' | 'months' | 'years'
  let decadeStart = Math.floor(viewYear / 12) * 12;

  const overlay = document.createElement('div');
  overlay.className = 'tps-cal-overlay';
  overlay.__forInput = input;

  const popup = document.createElement('div');
  popup.className = 'tps-calendar-popup';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-modal', 'true');
  popup.setAttribute('aria-label', 'Select Date');
  overlay.appendChild(popup);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closePopup();
  });

  function render() {
    if (currentView === 'years') renderYears();
    else if (currentView === 'months') renderMonths();
    else renderDays();
  }

  function applySelection() {
    const iso = formatIso(selectedDate);
    input.value = iso;
    input.setAttribute('data-date-raw', iso);
    input.setAttribute('data-date-formatted', formatDisplay(selectedDate));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    closePopup();
  }

  function clearSelection() {
    input.value = '';
    input.removeAttribute('data-date-raw');
    input.removeAttribute('data-date-formatted');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    closePopup();
  }

  function renderDays() {
    const daysInCur = getDaysInMonth(viewYear, viewMonth);
    const firstDayIndex = new Date(viewYear, viewMonth, 1).getDay(); // 0 = Sun
    const daysInPrev = getDaysInMonth(viewYear, viewMonth - 1);
    const today = new Date();
    const isTodayMonth = today.getFullYear() === viewYear && today.getMonth() === viewMonth;
    const todayDate = today.getDate();

    let gridHtml = '';

    // 1. Leading previous-month days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const b = daysInPrev - i;
      gridHtml += `<div class="tps-cal-day other-month" data-nav="prev" data-day="${b}">${b}</div>`;
    }

    // 2. Current-month days
    for (let c = 1; c <= daysInCur; c++) {
      const isSel = selectedDate.getFullYear() === viewYear &&
                    selectedDate.getMonth() === viewMonth &&
                    selectedDate.getDate() === c;
      const isTod = isTodayMonth && c === todayDate;

      let cls = 'tps-cal-day current-month';
      if (isSel) cls += ' selected';
      if (isTod) cls += ' today';

      gridHtml += `<div class="${cls}" data-day="${c}">${c}</div>`;
    }

    // 3. Trailing next-month days to always render 6 clean rows (42 cells)
    const totalCells = firstDayIndex + daysInCur;
    const trailing = 42 - totalCells;
    for (let c = 1; c <= trailing; c++) {
      gridHtml += `<div class="tps-cal-day other-month" data-nav="next" data-day="${c}">${c}</div>`;
    }

    popup.innerHTML = `
      <div class="tps-cal-top-section">
        <div class="tps-cal-top-left">
          <div class="tps-cal-kicker">SELECT DATE</div>
          <div class="tps-cal-pills-row">
            <button type="button" class="tps-cal-pill-btn btn-trigger-month">
              <span>${MONTH_NAMES_SHORT[viewMonth]}</span>
              ${CHEVRON_DOWN_SVG}
            </button>
            <button type="button" class="tps-cal-pill-btn btn-trigger-year">
              <span>${viewYear}</span>
              ${CHEVRON_DOWN_SVG}
            </button>
          </div>
        </div>

        <div class="tps-cal-badge-card" aria-hidden="true">
          <div class="tps-cal-badge-tabs">
            <div class="tps-cal-tab"></div>
            <div class="tps-cal-tab"></div>
          </div>
          <div class="tps-cal-badge-month">${MONTH_NAMES_UPPER[selectedDate.getMonth()]}</div>
          <div class="tps-cal-badge-num">${selectedDate.getDate()}</div>
        </div>
      </div>

      <div class="tps-cal-weekdays">
        <span class="weekday-sun">SUN</span>
        <span>MON</span>
        <span>TUE</span>
        <span>WED</span>
        <span>THU</span>
        <span>FRI</span>
        <span>SAT</span>
      </div>

      <div class="tps-cal-days-grid">
        ${gridHtml}
      </div>

      <div class="tps-cal-footer">
        <div class="tps-cal-footer-group">
          <button type="button" class="tps-cal-btn-text btn-cal-clear">Clear</button>
          <button type="button" class="tps-cal-btn-text btn-cal-today">Today</button>
        </div>
        <div class="tps-cal-footer-group">
          <button type="button" class="tps-cal-btn-text btn-cal-cancel">Cancel</button>
          <button type="button" class="tps-cal-btn-apply btn-cal-apply">Apply</button>
        </div>
      </div>
    `;

    popup.querySelector('.btn-trigger-month').addEventListener('click', (e) => {
      e.stopPropagation();
      currentView = 'months';
      render();
    });

    popup.querySelector('.btn-trigger-year').addEventListener('click', (e) => {
      e.stopPropagation();
      decadeStart = Math.floor(viewYear / 12) * 12;
      currentView = 'years';
      render();
    });

    popup.querySelectorAll('.tps-cal-day').forEach((cell) => {
      cell.addEventListener('click', (e) => {
        e.stopPropagation();
        const nav = cell.getAttribute('data-nav');
        const day = parseInt(cell.getAttribute('data-day'), 10);

        if (nav === 'prev') {
          viewMonth--;
          if (viewMonth < 0) { viewMonth = 11; viewYear--; }
          selectedDate = new Date(viewYear, viewMonth, day);
          render();
        } else if (nav === 'next') {
          viewMonth++;
          if (viewMonth > 11) { viewMonth = 0; viewYear++; }
          selectedDate = new Date(viewYear, viewMonth, day);
          render();
        } else {
          selectedDate = new Date(viewYear, viewMonth, day);
          popup.querySelectorAll('.tps-cal-day.selected').forEach((d) => d.classList.remove('selected'));
          cell.classList.add('selected');
          const badgeMonth = popup.querySelector('.tps-cal-badge-month');
          const badgeNum = popup.querySelector('.tps-cal-badge-num');
          if (badgeMonth) badgeMonth.textContent = MONTH_NAMES_UPPER[selectedDate.getMonth()];
          if (badgeNum) badgeNum.textContent = String(day);
        }
      });

      cell.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        applySelection();
      });
    });

    popup.querySelector('.btn-cal-clear').addEventListener('click', (e) => {
      e.stopPropagation();
      clearSelection();
    });

    popup.querySelector('.btn-cal-today').addEventListener('click', (e) => {
      e.stopPropagation();
      const now = new Date();
      viewYear = now.getFullYear();
      viewMonth = now.getMonth();
      selectedDate = new Date(viewYear, viewMonth, now.getDate());
      render();
    });

    popup.querySelector('.btn-cal-cancel').addEventListener('click', (e) => {
      e.stopPropagation();
      closePopup();
    });

    popup.querySelector('.btn-cal-apply').addEventListener('click', (e) => {
      e.stopPropagation();
      applySelection();
    });
  }

  function renderMonths() {
    let gridHtml = '';
    MONTH_NAMES_SHORT.forEach((mName, idx) => {
      const isSel = selectedDate.getFullYear() === viewYear && selectedDate.getMonth() === idx;
      gridHtml += `<div class="tps-cal-grid-item ${isSel ? 'selected' : ''}" data-month="${idx}">${mName}</div>`;
    });

    popup.innerHTML = `
      <div class="tps-cal-header">
        <button type="button" class="tps-cal-nav-btn btn-prev-m-year" title="Previous Year">
          ${CHEVRON_LEFT_SVG}
        </button>
        <span class="tps-cal-title">Select Month (${viewYear})</span>
        <button type="button" class="tps-cal-nav-btn btn-next-m-year" title="Next Year">
          ${CHEVRON_RIGHT_SVG}
        </button>
      </div>

      <div class="tps-cal-grid-select">
        ${gridHtml}
      </div>

      <div class="tps-cal-footer">
        <button type="button" class="tps-cal-back-link btn-back-days">← Back to Days</button>
        <button type="button" class="tps-cal-btn-text btn-cal-cancel">Cancel</button>
      </div>
    `;

    popup.querySelector('.btn-prev-m-year').addEventListener('click', (e) => {
      e.stopPropagation();
      viewYear--;
      render();
    });

    popup.querySelector('.btn-next-m-year').addEventListener('click', (e) => {
      e.stopPropagation();
      viewYear++;
      render();
    });

    popup.querySelector('.btn-back-days').addEventListener('click', (e) => {
      e.stopPropagation();
      currentView = 'days';
      render();
    });

    popup.querySelector('.btn-cal-cancel').addEventListener('click', (e) => {
      e.stopPropagation();
      closePopup();
    });

    popup.querySelectorAll('.tps-cal-grid-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        viewMonth = parseInt(item.getAttribute('data-month'), 10);
        const maxDay = getDaysInMonth(viewYear, viewMonth);
        selectedDate = new Date(viewYear, viewMonth, Math.min(selectedDate.getDate(), maxDay));
        currentView = 'days';
        render();
      });
    });
  }

  function renderYears() {
    let gridHtml = '';
    for (let y = decadeStart; y < decadeStart + 12; y++) {
      const isSel = selectedDate.getFullYear() === y;
      gridHtml += `<div class="tps-cal-grid-item ${isSel ? 'selected' : ''}" data-year="${y}">${y}</div>`;
    }

    popup.innerHTML = `
      <div class="tps-cal-header">
        <button type="button" class="tps-cal-nav-btn btn-prev-decade" title="Previous 12 Years">
          ${CHEVRON_LEFT_SVG}
        </button>
        <span class="tps-cal-title">${decadeStart} – ${decadeStart + 11}</span>
        <button type="button" class="tps-cal-nav-btn btn-next-decade" title="Next 12 Years">
          ${CHEVRON_RIGHT_SVG}
        </button>
      </div>

      <div class="tps-cal-grid-select">
        ${gridHtml}
      </div>

      <div class="tps-cal-footer">
        <button type="button" class="tps-cal-back-link btn-back-days">← Back to Days</button>
        <button type="button" class="tps-cal-btn-text btn-cal-cancel">Cancel</button>
      </div>
    `;

    popup.querySelector('.btn-prev-decade').addEventListener('click', (e) => {
      e.stopPropagation();
      decadeStart -= 12;
      render();
    });

    popup.querySelector('.btn-next-decade').addEventListener('click', (e) => {
      e.stopPropagation();
      decadeStart += 12;
      render();
    });

    popup.querySelector('.btn-back-days').addEventListener('click', (e) => {
      e.stopPropagation();
      currentView = 'days';
      render();
    });

    popup.querySelector('.btn-cal-cancel').addEventListener('click', (e) => {
      e.stopPropagation();
      closePopup();
    });

    popup.querySelectorAll('.tps-cal-grid-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        viewYear = parseInt(item.getAttribute('data-year'), 10);
        const maxDay = getDaysInMonth(viewYear, viewMonth);
        selectedDate = new Date(viewYear, viewMonth, Math.min(selectedDate.getDate(), maxDay));
        currentView = 'days';
        render();
      });
    });
  }

  document.body.appendChild(overlay);
  activeOverlay = overlay;
  render();
}

/**
 * Enhance an input[type="date"] element with the INDUCCION-style Royal Blue calendar modal.
 */
export function enhanceDatePicker(input) {
  if (!input) return;
  if (input.dataset.tpsDatepickerEnhanced === 'true') return;
  if (input.classList.contains('no-custom-datepicker')) return;

  ensureStyles();

  const wasReadonly = input.hasAttribute('readonly');
  input.dataset.tpsDatepickerEnhanced = 'true';
  input.dataset.datepickerEnhanced = 'true';
  input.dataset.tpsWasReadonly = wasReadonly ? '1' : '0';

  if (input.type === 'date') {
    input.type = 'text';
  }
  input.readOnly = true;
  input.classList.add('tps-date-input-field');
  if (wasReadonly) input.classList.add('is-readonly');

  if (input.value) {
    const parsed = parseDate(input.value);
    if (parsed) {
      const iso = formatIso(parsed);
      input.value = iso;
      input.setAttribute('data-date-raw', iso);
      input.setAttribute('data-date-formatted', formatDisplay(parsed));
    }
  }

  // Wrap input with trigger & icon if not already wrapped
  const origInlineWidth = input.style.width || '';
  const parentStyle = input.parentElement ? window.getComputedStyle(input.parentElement) : null;
  const isInFlexRow = Boolean(parentStyle && (parentStyle.display === 'flex' || parentStyle.display === 'inline-flex') && !String(parentStyle.flexDirection || '').startsWith('column'));
  const wantInline = origInlineWidth === 'auto' || isInFlexRow;

  let wrapper = input.parentElement;
  if (!wrapper || !wrapper.classList.contains('tps-date-input-wrapper')) {
    wrapper = document.createElement('div');
    wrapper.className = 'tps-date-input-wrapper tps-date-picker-trigger' + (wantInline ? ' is-inline' : '');
    if (wantInline) {
      input.style.width = '';
    }
    input.parentNode.insertBefore(wrapper, input);
    wrapper.appendChild(input);

    const iconSpan = document.createElement('span');
    iconSpan.className = 'tps-date-icon';
    iconSpan.innerHTML = CALENDAR_INPUT_ICON_SVG;
    wrapper.appendChild(iconSpan);
  } else {
    wrapper.classList.add('tps-date-picker-trigger');
    if (wantInline) wrapper.classList.add('is-inline');
  }

  function triggerHandler(e) {
    if (input.disabled || input.dataset.tpsWasReadonly === '1') return;
    e.stopPropagation();
    e.preventDefault();
    openDatePickerModal(input);
  }

  wrapper.addEventListener('click', triggerHandler);
  input.addEventListener('click', triggerHandler);

  wrapper.setAttribute('tabindex', '0');
  wrapper.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerHandler(e);
    }
  });
}

/**
 * Enhance all date inputs in a given root container.
 */
export function enhanceAllDatePickers(root = document) {
  if (!root || !root.querySelectorAll) return;
  const inputs = root.querySelectorAll('input[type="date"], input[data-datepicker], .tps-date-input-field:not([data-tps-datepicker-enhanced])');
  inputs.forEach(enhanceDatePicker);
}

/**
 * MutationObserver to automatically enhance dynamically created date inputs.
 */
let datePickerObserver = null;
export function startGlobalDatePickerObserver() {
  if (typeof MutationObserver === 'undefined') return;
  if (datePickerObserver) return;

  datePickerObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType === 1) {
          if (node.matches && (node.matches('input[type="date"]') || node.matches('input[data-datepicker]'))) {
            enhanceDatePicker(node);
          } else if (node.querySelectorAll) {
            enhanceAllDatePickers(node);
          }
        }
      }
    }
  });

  datePickerObserver.observe(document.body || document.documentElement, {
    childList: true,
    subtree: true
  });
}

// Auto-run on boot
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      enhanceAllDatePickers();
      startGlobalDatePickerObserver();
    });
  } else {
    enhanceAllDatePickers();
    startGlobalDatePickerObserver();
  }
}
