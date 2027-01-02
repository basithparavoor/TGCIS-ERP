/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Institutional Event & Academic Calendar Planner
 * Comprehensive Executive Academic Calendar Suite
 * Features:
 * - Structural: Unified executive layout, generous full-width grid, zero header clipping
 * - Functional: Corrected weekend-off calculations, single-bar navigation, range selection,
 *               quick 1-click day inspection & override, weekly working days customizer
 * - UI: Apple/Fluent inspired cards, continuous pill tracks, live today beacon, refined chips
 * - Layout: Responsive single-column workspace flow, fluid day cells, no awkward empty columns
 * - Color Theme: Signature Thaiba Gold palette with amber holidays, crimson breaks, purple exams, cobalt PTMs
 */

import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h } from './config.js';
import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { TMS_LOGO } from './logo.js';
import { downloadCsv, exportPdf, renderPdfBrandHeader, renderPdfMiniFooter, renderPdfWatermarkImg, renderPrincipalSignImg } from './export-utils.js';

export const EVENT_CATEGORIES = [
  { id: 'all', name: 'All Categories', color: '#64748b', trackColor: '#f1f5f9', badgeClass: 'is-all', icon: 'layers' },
  { id: 'holiday', name: 'Official Holiday', color: '#f59e0b', trackColor: '#fef3c7', badgeClass: 'is-holiday', icon: 'sun' },
  { id: 'islamic', name: 'Islamic / Scholarly', color: '#059669', trackColor: '#dcfce7', badgeClass: 'is-islamic', icon: 'moon' },
  { id: 'hijri_month', name: 'Hijri Month Start', color: '#0284c7', trackColor: '#e0f2fe', badgeClass: 'is-hijri', icon: 'star' },
  { id: 'observance', name: 'Intl / National Day', color: '#1A659F', trackColor: '#eff6ff', badgeClass: 'is-observance', icon: 'globe' },
  { id: 'hostel_leave', name: 'School / Hostel Break', color: '#ef4444', trackColor: '#fee2e2', badgeClass: 'is-hostel-leave', icon: 'plane-takeoff' },
  { id: 'exam', name: 'Examinations & Tests', color: '#9333ea', trackColor: '#f3e8ff', badgeClass: 'is-exam', icon: 'award' },
  { id: 'ptm', name: 'Parent-Teacher Meeting (PTM)', color: '#2563eb', trackColor: '#eff6ff', badgeClass: 'is-ptm', icon: 'users' },
  { id: 'sports', name: 'Sports & Cultural Meet', color: '#ea580c', trackColor: '#ffedd5', badgeClass: 'is-sports', icon: 'trophy' },
  { id: 'working_day', name: 'Special Working Session', color: '#0d9488', trackColor: '#ccfbf1', badgeClass: 'is-special-work', icon: 'zap' },
  { id: 'fee', name: 'Fee Collection Deadline', color: '#d97706', trackColor: '#fef3c7', badgeClass: 'is-fee', icon: 'credit-card' }
];

const CALENDAR_SEED_VERSION = 'tgcis-2027-28-v1';

// Official Thaiba Garden Academic Calendar 2027-28 (imported from PDF)
const TGCIS_2027_SEED_EVENTS = [
  // JANUARY 2027
  { id: 'tgcis-2027-01-01-haytami', date: '2027-01-01', name: 'Ibn Hajar al-Haytami, d. 974 AH', type: 'islamic', description: 'Commemoration of Imam Ibn Hajar al-Haytami (d. 974 AH).' },
  { id: 'tgcis-2027-01-02-nawawi', date: '2027-01-02', name: 'Imam al-Nawawi, d. 676 AH', type: 'islamic', description: 'Commemoration of Imam al-Nawawi (d. 676 AH).' },
  { id: 'tgcis-2027-01-04-braille', date: '2027-01-04', name: 'World Braille Day', type: 'observance' },
  { id: 'tgcis-2027-01-05-isra', date: '2027-01-05', name: "Isra' and Mi'raj (27 Rajab)", type: 'islamic', description: '27 Rajab — Night Journey and Ascension.' },
  { id: 'tgcis-2027-01-07-shafii', date: '2027-01-07', name: "Imam al-Shafi'i, d. 204 AH", type: 'islamic', description: "Commemoration of Imam Muhammad ibn Idris al-Shafi'i (d. 204 AH)." },
  { id: 'tgcis-2027-01-09-shaban', date: '2027-01-09', name: "1 Sha'ban", type: 'hijri_month', description: "Beginning of the Islamic month of Sha'ban." },
  { id: 'tgcis-2027-01-12-youth', date: '2027-01-12', name: 'National Youth Day / Swami Vivekananda Jayanti', type: 'observance' },
  { id: 'tgcis-2027-01-14-poush', date: '2027-01-14', name: 'Poush Sankranti / Gangasagar Mela', type: 'holiday' },
  { id: 'tgcis-2027-01-23-netaji', date: '2027-01-23', name: 'Netaji Jayanti', type: 'holiday' },
  { id: 'tgcis-2027-01-24-edu', date: '2027-01-24', name: 'Intl Day of Education', type: 'observance' },
  { id: 'tgcis-2027-01-24-girl', date: '2027-01-24', name: 'National Girl Child Day', type: 'observance' },
  { id: 'tgcis-2027-01-25-voters', date: '2027-01-25', name: "National Voters' Day", type: 'observance' },
  { id: 'tgcis-2027-01-26-republic', date: '2027-01-26', name: 'Republic Day', type: 'holiday' },

  // FEBRUARY 2027
  { id: 'tgcis-2027-02-03-kathir', date: '2027-02-03', name: 'Hafiz Ibn Kathir, d. 774 AH', type: 'islamic' },
  { id: 'tgcis-2027-02-04-cancer', date: '2027-02-04', name: 'World Cancer Day', type: 'observance' },
  { id: 'tgcis-2027-02-05-sakhawi', date: '2027-02-05', name: 'Hafiz al-Sakhawi, d. 902 AH', type: 'islamic' },
  { id: 'tgcis-2027-02-08-ramadan', date: '2027-02-08', name: '1 Ramadan', type: 'hijri_month', description: 'Beginning of the blessed month of Ramadan.' },
  { id: 'tgcis-2027-02-11-women-sci', date: '2027-02-11', name: 'Women & Girls in Science Day', type: 'observance' },
  { id: 'tgcis-2027-02-21-mother-lang', date: '2027-02-21', name: 'Intl Mother Language Day (Bhasha Dibas)', type: 'observance' },
  { id: 'tgcis-2027-02-24-badr', date: '2027-02-24', name: 'Battle of Badr (17 Ramadan)', type: 'islamic' },

  // MARCH 2027
  { id: 'tgcis-2027-03-08-women', date: '2027-03-08', name: "Intl Women's Day", type: 'observance' },
  { id: 'tgcis-2027-03-09-eid-fitr', date: '2027-03-09', name: 'Eid al-Fitr', type: 'holiday', description: 'Celebration of Eid al-Fitr (1 Shawwal).' },
  { id: 'tgcis-2027-03-09-razi', date: '2027-03-09', name: 'Fakhr al-Din al-Razi, d. 606 AH', type: 'islamic' },
  { id: 'tgcis-2027-03-09-bukhari', date: '2027-03-09', name: 'Imam al-Bukhari, d. 256 AH', type: 'islamic' },
  { id: 'tgcis-2027-03-21-forests', date: '2027-03-21', name: 'Intl Day of Forests; Elimination of Racial Discrimination', type: 'observance' },
  { id: 'tgcis-2027-03-22-water', date: '2027-03-22', name: 'World Water Day', type: 'observance' },

  // APRIL 2027
  { id: 'tgcis-2027-04-08-dhul-qadah', date: '2027-04-08', name: "1 Dhul Qa'dah", type: 'hijri_month' },
  { id: 'tgcis-2027-04-10-dhahabi', date: '2027-04-10', name: 'Imam al-Dhahabi, d. 748 AH', type: 'islamic' },
  { id: 'tgcis-2027-04-14-ambedkar', date: '2027-04-14', name: 'Dr B.R. Ambedkar Jayanti', type: 'holiday' },
  { id: 'tgcis-2027-04-15-poila', date: '2027-04-15', name: 'Poila Boishakh – Bengali New Year (Bangla Dibas)', type: 'holiday' },
  { id: 'tgcis-2027-04-22-earth', date: '2027-04-22', name: 'Earth Day', type: 'observance' },
  { id: 'tgcis-2027-04-23-book', date: '2027-04-23', name: 'World Book Day', type: 'observance' },
  { id: 'tgcis-2027-04-24-panchayat', date: '2027-04-24', name: 'National Panchayati Raj Day', type: 'observance' },

  // MAY 2027
  { id: 'tgcis-2027-05-01-rafii', date: '2027-05-01', name: "Imam al-Rafi'i, d. 623 AH (Al-'Aziz)", type: 'islamic' },
  { id: 'tgcis-2027-05-01-labour', date: '2027-05-01', name: 'Labour Day / May Day', type: 'holiday' },
  { id: 'tgcis-2027-05-03-press', date: '2027-05-03', name: 'World Press Freedom Day', type: 'observance' },
  { id: 'tgcis-2027-05-07-dhul-hijjah', date: '2027-05-07', name: '1 Dhul Hijjah', type: 'hijri_month' },
  { id: 'tgcis-2027-05-09-rabindra', date: '2027-05-09', name: 'Rabindra Jayanti (25 Boishakh)', type: 'holiday' },
  { id: 'tgcis-2027-05-16-eid-adha', date: '2027-05-16', name: 'Eid al-Adha', type: 'holiday', description: 'Festival of Sacrifice (10 Dhul Hijjah).' },
  { id: 'tgcis-2027-05-22-raja-ram', date: '2027-05-22', name: 'Raja Ram Mohan Roy Jayanti', type: 'observance' },

  // JUNE 2027
  { id: 'tgcis-2027-06-03-asqalani', date: '2027-06-03', name: "Ibn Hajar al-'Asqalani, d. 852 AH", type: 'islamic' },
  { id: 'tgcis-2027-06-05-env', date: '2027-06-05', name: 'World Environment Day', type: 'observance' },
  { id: 'tgcis-2027-06-06-muharram', date: '2027-06-06', name: '1 Muharram', type: 'hijri_month', description: 'Islamic New Year — 1 Muharram.' },
  { id: 'tgcis-2027-06-15-ashura', date: '2027-06-15', name: 'Ashura (10 Muharram)', type: 'islamic' },
  { id: 'tgcis-2027-06-21-yoga', date: '2027-06-21', name: 'Intl Yoga Day', type: 'observance' },
  { id: 'tgcis-2027-06-26-drug', date: '2027-06-26', name: 'Intl Day Against Drug Abuse', type: 'observance' },
  { id: 'tgcis-2027-06-26-bankim', date: '2027-06-26', name: 'Bankim Chandra Chattopadhyay Jayanti', type: 'observance' },

  // JULY 2027
  { id: 'tgcis-2027-07-05-safar', date: '2027-07-05', name: '1 Safar', type: 'hijri_month' },
  { id: 'tgcis-2027-07-15-daqiq', date: '2027-07-15', name: "Ibn Daqiq al-'Eid, d. 702 AH", type: 'islamic' },
  { id: 'tgcis-2027-07-26-kargil', date: '2027-07-26', name: 'Kargil Vijay Diwas', type: 'observance' },

  // AUGUST 2027
  { id: 'tgcis-2027-08-03-rabii', date: '2027-08-03', name: "1 Rabi' I", type: 'hijri_month' },
  { id: 'tgcis-2027-08-07-baishe', date: '2027-08-07', name: 'Baishe Srabon – Tagore Death Anniversary', type: 'observance' },
  { id: 'tgcis-2027-08-09-quit-india', date: '2027-08-09', name: 'Quit India Day', type: 'observance' },
  { id: 'tgcis-2027-08-14-mawlid', date: '2027-08-14', name: "Mawlid al-Nabi ﷺ (12 Rabi' I)", type: 'holiday', description: "Birth anniversary of Prophet Muhammad ﷺ (12 Rabi' al-Awwal)." },
  { id: 'tgcis-2027-08-15-indep', date: '2027-08-15', name: 'Independence Day', type: 'holiday' },
  { id: 'tgcis-2027-08-19-humanitarian', date: '2027-08-19', name: 'World Humanitarian Day', type: 'observance' },
  { id: 'tgcis-2027-08-29-sports', date: '2027-08-29', name: 'National Sports Day', type: 'observance' },

  // SEPTEMBER 2027
  { id: 'tgcis-2027-09-01-mawardi', date: '2027-09-01', name: 'Imam al-Mawardi, d. 450 AH', type: 'islamic' },
  { id: 'tgcis-2027-09-05-teachers', date: '2027-09-05', name: "Teachers' Day", type: 'observance' },
  { id: 'tgcis-2027-09-08-literacy', date: '2027-09-08', name: 'Intl Literacy Day', type: 'observance' },
  { id: 'tgcis-2027-09-17-qushayri', date: '2027-09-17', name: 'Imam al-Qushayri, d. 465 AH', type: 'islamic' },
  { id: 'tgcis-2027-09-21-peace', date: '2027-09-21', name: 'Intl Day of Peace', type: 'observance' },
  { id: 'tgcis-2027-09-26-juwayni', date: '2027-09-26', name: 'Imam al-Haramayn al-Juwayni, d. 478 AH', type: 'islamic' },
  { id: 'tgcis-2027-09-26-salah', date: '2027-09-26', name: 'Ibn al-Salah, d. 643 AH (Muqaddimah)', type: 'islamic' },
  { id: 'tgcis-2027-09-26-vidyasagar', date: '2027-09-26', name: 'Ishwar Chandra Vidyasagar Jayanti', type: 'observance' },

  // OCTOBER 2027
  { id: 'tgcis-2027-10-01-jumada1', date: '2027-10-01', name: '1 Jumada I', type: 'hijri_month' },
  { id: 'tgcis-2027-10-02-gandhi', date: '2027-10-02', name: 'Gandhi Jayanti', type: 'holiday' },
  { id: 'tgcis-2027-10-09-izz', date: '2027-10-09', name: "Sultan al-'Ulama 'Izz ibn 'Abd al-Salam, d. 660 AH", type: 'islamic' },
  { id: 'tgcis-2027-10-10-bayhaqi', date: '2027-10-10', name: 'Imam al-Bayhaqi, d. 458 AH', type: 'islamic' },
  { id: 'tgcis-2027-10-10-mental', date: '2027-10-10', name: 'World Mental Health Day', type: 'observance' },
  { id: 'tgcis-2027-10-19-suyuti-1', date: '2027-10-19', name: 'Imam al-Suyuti, d. 911 AH', type: 'islamic' },
  { id: 'tgcis-2027-10-28-suyuti-2', date: '2027-10-28', name: 'Imam al-Suyuti, d. 911 AH', type: 'islamic' },
  { id: 'tgcis-2027-10-31-jumada2', date: '2027-10-31', name: '1 Jumada II', type: 'hijri_month' },

  // NOVEMBER 2027
  { id: 'tgcis-2027-11-02-subki', date: '2027-11-02', name: 'Taqi al-Din al-Subki, d. 756 AH', type: 'islamic' },
  { id: 'tgcis-2027-11-13-ghazali', date: '2027-11-13', name: 'Imam al-Ghazali, d. 505 AH', type: 'islamic' },
  { id: 'tgcis-2027-11-14-children', date: '2027-11-14', name: "Children's Day", type: 'observance' },
  { id: 'tgcis-2027-11-14-nanak', date: '2027-11-14', name: 'Guru Nanak Jayanti', type: 'holiday' },
  { id: 'tgcis-2027-11-20-shirazi', date: '2027-11-20', name: 'Abu Ishaq al-Shirazi, d. 476 AH', type: 'islamic' },
  { id: 'tgcis-2027-11-26-constitution', date: '2027-11-26', name: 'Constitution Day', type: 'observance' },
  { id: 'tgcis-2027-11-29-rajab', date: '2027-11-29', name: '1 Rajab', type: 'hijri_month' },

  // DECEMBER 2027
  { id: 'tgcis-2027-12-01-aids', date: '2027-12-01', name: 'World AIDS Day', type: 'observance' },
  { id: 'tgcis-2027-12-03-disabilities', date: '2027-12-03', name: 'Intl Day of Persons with Disabilities', type: 'observance' },
  { id: 'tgcis-2027-12-10-human-rights', date: '2027-12-10', name: 'Human Rights Day', type: 'observance' },
  { id: 'tgcis-2027-12-18-migrants', date: '2027-12-18', name: 'Intl Migrants Day', type: 'observance' },
  { id: 'tgcis-2027-12-21-haytami', date: '2027-12-21', name: 'Ibn Hajar al-Haytami, d. 974 AH', type: 'islamic' },
  { id: 'tgcis-2027-12-22-nawawi', date: '2027-12-22', name: 'Imam al-Nawawi, d. 676 AH', type: 'islamic' },
  { id: 'tgcis-2027-12-23-kisan', date: '2027-12-23', name: 'Kisan Diwas', type: 'observance' },
  { id: 'tgcis-2027-12-27-shafii', date: '2027-12-27', name: "Imam al-Shafi'i, d. 204 AH", type: 'islamic' },
  { id: 'tgcis-2027-12-29-shaban', date: '2027-12-29', name: "1 Sha'ban", type: 'hijri_month' }
].map((ev) => ({ ...ev, is_all_day: true, target_audience: 'all', description: ev.description || '' }));

export const DEFAULT_CALENDAR_STORE = {
  academic_year: '2027-28',
  seed_version: CALENDAR_SEED_VERSION,
  deleted_seed_ids: [],
  events: TGCIS_2027_SEED_EVENTS
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export class CalendarModule {
  static _calendarStore = null;
  static _currentDate = null;
  static _selectedDateStr = null;
  static _selectedCategory = 'all';
  static _viewMode = 'month'; // 'month' | 'year' | 'agenda'
  static _searchQuery = '';
  static _searchTimer = null;
  static _rangeStart = null;
  static _rangeEnd = null;
  static _rangeMode = false;
  static _kbdBound = false;

  /**
   * Main render entrypoint for the Academic Calendar
   */
  static async render(container) {
    this._container = container;
    await this._loadCalendar();

    if (!this._currentDate) {
      this._currentDate = new Date();
    }
    if (!this._selectedDateStr) {
      this._selectedDateStr = this._formatDate(new Date());
    }

    const year = this._currentDate.getFullYear();
    const month = this._currentDate.getMonth() + 1; // 1-12
    const monthName = MONTH_NAMES[month - 1];

    // Compute metrics
    const metrics = this._computeMonthMetrics(year, month);
    const todayInfo = this._getTodaySchedule();
    const upcomingEvents = this._getUpcomingEvents(4);
    const isYearAgenda = this._viewMode === 'agenda';
    const consolidatedEvents = isYearAgenda
      ? this._getConsolidatedEventsForYear(year)
      : this._getConsolidatedEvents(year, month);
    const yearTotalEvents = this._getFilteredEvents().filter(e => String(e.date || '').startsWith(`${year}-`)).length;

    const esc = (v) => UIComponents.escapeHtml(v || '');
    const yearOptions = Array.from(new Set([2026, 2027, 2028, 2029, 2030, year - 1, year, year + 1])).sort((a, b) => a - b);

    const renderAgendaItem = (item) => {
      const catObj = EVENT_CATEGORIES.find(c => c.id === item.type) || EVENT_CATEGORIES[1];
      const isMulti = item.startDate !== item.endDate;
      const daysCount = item.allDates ? item.allDates.length : 1;
      const dateDisplay = isMulti
        ? `${formatDateDDMMYYYY(item.startDate)} — ${formatDateDDMMYYYY(item.endDate)}`
        : formatDateDDMMYYYY(item.startDate);
      const timeDisplay = (!item.is_all_day && item.start_time && item.end_time)
        ? `${formatTime12h(item.start_time)} – ${formatTime12h(item.end_time)}`
        : 'Full Day Schedule';
      const dObj = new Date(item.startDate + 'T00:00:00');
      const dayNum = isNaN(dObj.getTime()) ? '' : String(dObj.getDate()).padStart(2, '0');
      const monShort = isNaN(dObj.getTime()) ? '' : MONTH_NAMES[dObj.getMonth()].slice(0, 3).toUpperCase();
      const wdShort = isNaN(dObj.getTime()) ? '' : ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][dObj.getDay()];

      return `
        <div class="cal-agenda-item item-${catObj.id}" style="border-left-color: ${catObj.color};">
          <div class="cal-agenda-date-tile" style="background: ${catObj.trackColor || '#F1F5F9'}; color: ${catObj.color}; border-color: ${catObj.color}35;">
            <span class="cal-tile-mon">${monShort}</span>
            <span class="cal-tile-day">${dayNum}</span>
            <span class="cal-tile-wd">${wdShort}</span>
          </div>
          <div class="cal-agenda-item-left">
            <div class="cal-agenda-item-title-row">
              <span class="cal-agenda-item-name">${esc(item.name)}</span>
              <span class="cal-agenda-category-badge" style="background: ${catObj.trackColor || '#F1F5F9'}; color: ${catObj.color}; border: 1px solid ${catObj.color}35;">
                ${esc(catObj.name)}
              </span>
              ${isMulti ? `<span class="cal-agenda-days-badge">${daysCount} Days</span>` : ''}
            </div>
            <div class="cal-agenda-item-meta">
              <span class="font-mono cal-agenda-date">${dateDisplay}</span>
              <span class="cal-agenda-time">• ${!item.is_all_day && item.start_time ? '<i data-lucide="clock"></i> ' : ''}${timeDisplay}</span>
              ${item.target_audience && item.target_audience !== 'all' ? `
                <span class="cal-agenda-audience">• Audience: <strong>${esc(item.target_audience)}</strong></span>
              ` : ''}
              ${item.description ? `<span class="cal-agenda-desc">• <em>${esc(item.description)}</em></span>` : ''}
            </div>
          </div>

          <div class="cal-agenda-item-actions">
            <button type="button" class="btn btn-secondary btn-xs btn-edit-cal-event"
              data-event-id="${esc(item.id)}"
              data-event-name="${esc(item.name)}"
              data-event-type="${esc(item.type)}"
              data-start-date="${esc(item.startDate)}"
              data-end-date="${esc(item.endDate)}"
              data-start-time="${esc(item.start_time || '')}"
              data-end-time="${esc(item.end_time || '')}"
              data-is-all-day="${item.is_all_day !== false ? 'true' : 'false'}"
              data-target-audience="${esc(item.target_audience || 'all')}"
              data-description="${esc(item.description || '')}"
              data-range-id="${esc(item.range_id || '')}"
              data-all-dates="${esc((item.allDates || []).join(','))}"
              title="Edit event">
              <i data-lucide="edit-2"></i> Edit
            </button>
            <button type="button" class="btn btn-secondary btn-xs btn-del-event"
              data-event-id="${esc(item.id)}"
              data-range-id="${esc(item.range_id || '')}"
              data-event-name="${esc(item.name)}"
              title="Delete event">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        </div>
      `;
    };

    const renderAgendaContent = () => {
      if (consolidatedEvents.length === 0) {
        return `
          <div class="cal-agenda-empty">
            <div class="cal-empty-icon">
              <i data-lucide="calendar"></i>
            </div>
            <div class="cal-empty-title">No events found for ${isYearAgenda ? year : `${monthName} ${year}`}</div>
            <p class="cal-empty-desc">
              ${this._searchQuery ? `No events match "${esc(this._searchQuery)}".` : this._selectedCategory !== 'all' ? `No events match the "${esc(this._getCategoryName(this._selectedCategory))}" filter.` : 'Regular academic working days and standard timetable are in session.'}
            </p>
            <div class="cal-empty-actions">
              <button type="button" class="btn btn-primary btn-sm" id="btn-add-first-event">
                <i data-lucide="plus"></i> Schedule an Event
              </button>
              ${(this._selectedCategory !== 'all' || this._searchQuery) ? `
                <button type="button" class="btn btn-secondary btn-sm" id="btn-reset-filters">
                  Clear Filters
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }
      if (!isYearAgenda) {
        return consolidatedEvents.map(renderAgendaItem).join('');
      }
      // Group year agenda by month
      const groups = new Map();
      for (const item of consolidatedEvents) {
        const mKey = String(item.startDate || '').slice(0, 7);
        if (!groups.has(mKey)) groups.set(mKey, []);
        groups.get(mKey).push(item);
      }
      return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([mKey, list]) => {
        const [gy, gm] = mKey.split('-').map(Number);
        const label = gm >= 1 && gm <= 12 ? `${MONTH_NAMES[gm - 1]} ${gy}` : mKey;
        return `
          <div class="cal-agenda-month-group">
            <div class="cal-agenda-month-hdr">
              <div class="cal-agenda-month-hdr-left">
                <i data-lucide="calendar-days"></i>
                <span>${label}</span>
                <span class="cal-agenda-month-cnt">${list.length}</span>
              </div>
              <button type="button" class="cal-agenda-jump-month-btn" data-jump-year="${gy}" data-jump-month="${gm}">
                Open Grid <i data-lucide="arrow-right"></i>
              </button>
            </div>
            <div class="cal-agenda-month-items">
              ${list.map(renderAgendaItem).join('')}
            </div>
          </div>
        `;
      }).join('');
    };

    container.innerHTML = `
      <div class="tms-content-wrapper cal-page-wrapper">
        
        <!-- INSTITUTIONAL EXECUTIVE PAGE HEADER -->
        <div class="cal-executive-header">
          <div class="cal-header-left">
            <div class="cal-header-brand-icon">
              <i data-lucide="calendar"></i>
            </div>
            <div class="cal-header-text">
              <div class="cal-header-title-row">
                <h1 class="cal-header-title">Academic Calendar</h1>
                <span class="cal-badge-pill">Academic Operations</span>
                <span class="cal-badge-session">Session ${esc(this._calendarStore.academic_year || TMS_CONFIG.academic?.currentYear || String(new Date().getFullYear()))}</span>
              </div>
              <p class="cal-header-subtitle">
                Schedule, Islamic dates, Hijri months, holidays &amp; hostel breaks
              </p>
            </div>
          </div>

          <!-- Header Toolbar Actions -->
          <div class="cal-header-actions">
            <button type="button" class="btn btn-secondary btn-sm cal-action-btn" id="btn-open-working-schedule" title="Configure weekly active working days">
              <i data-lucide="settings-2"></i> Working Days
            </button>
            <button type="button" class="btn ${this._rangeMode ? 'btn-primary active' : 'btn-secondary'} btn-sm cal-action-btn" id="btn-toggle-range-mode" title="Click start and end date to select a range">
              <i data-lucide="arrow-left-right"></i> Range Mode ${this._rangeMode ? '(ON)' : ''}
            </button>
            <button type="button" class="btn btn-secondary btn-sm cal-action-btn" id="btn-export-csv" title="Export calendar events to CSV / Excel">
              <i data-lucide="file-spreadsheet"></i> CSV
            </button>
            <button type="button" class="btn btn-secondary btn-sm cal-action-btn" id="btn-export-ics" title="Export .ics calendar for Google/Apple Calendar">
              <i data-lucide="download"></i> .ics
            </button>
            <button type="button" class="btn btn-secondary btn-sm cal-action-btn" id="btn-print-academic-cal" title="Print official A4 academic calendar">
              <i data-lucide="printer"></i> Print A4
            </button>
            <button type="button" class="btn btn-primary btn-sm cal-action-btn btn-add-main" id="btn-add-cal-holiday">
              <i data-lucide="plus"></i> Add Event
            </button>
          </div>
        </div>

        <!-- UNIFIED WORKSPACE LAYOUT -->
        <div class="cal-workspace-layout">
          
          <!-- TOP EXECUTIVE ROW: Today's Snapshot + Monthly Breakdown -->
          <div class="cal-top-grid">
            
            <!-- 1. TODAY'S SNAPSHOT CARD -->
            <div class="cal-today-card">
              <div class="cal-today-header">
                <span class="cal-today-schedule-title">
                  <span class="cal-radar-beacon"></span> TODAY'S SCHEDULE
                </span>
                <span class="cal-today-badge">
                  ${todayInfo.isActive ? 'Active Day' : 'Campus Off'}
                </span>
              </div>
              <div class="cal-today-body">
                <span class="cal-today-num">
                  ${todayInfo.dayNumber}
                </span>
                <div class="cal-today-text">
                  <div class="cal-today-dayname">
                    ${todayInfo.dayName}, ${todayInfo.monthName} ${todayInfo.year}
                  </div>
                  <div class="cal-today-status">
                    ${todayInfo.statusHtml}
                  </div>
                </div>
              </div>
            </div>

            <!-- 2. MONTHLY BREAKDOWN METRICS CARD -->
            <div class="cal-overview-card">
              <div class="cal-overview-header">
                <h4 class="cal-overview-title">
                  <i data-lucide="bar-chart-3"></i>
                  ${monthName} ${year} Overview
                </h4>
                <span class="badge badge-secondary cal-total-days-badge">
                  ${metrics.totalDays} Total Days • ${yearTotalEvents} Events in ${year}
                </span>
              </div>

              <!-- 4 Metrics Chips -->
              <div class="cal-metrics-grid">
                <div class="cal-metric-chip metric-total">
                  <span class="cal-metric-label">Total Days</span>
                  <div class="cal-metric-val">${metrics.totalDays}</div>
                </div>
                <div class="cal-metric-chip metric-working">
                  <span class="cal-metric-label">Working Days</span>
                  <div class="cal-metric-val text-Gold">${metrics.workingDays}</div>
                </div>
                <div class="cal-metric-chip metric-holiday">
                  <span class="cal-metric-label">Official Holidays</span>
                  <div class="cal-metric-val text-amber">${metrics.holidays}</div>
                </div>
                <div class="cal-metric-chip metric-weekend">
                  <span class="cal-metric-label">Weekend Offs</span>
                  <div class="cal-metric-val text-slate">${metrics.weekendOffs}</div>
                </div>
              </div>

              <!-- Segmented Progress Bar -->
              <div class="cal-progress-track">
                <div class="cal-progress-bar-segment segment-working" style="width: ${metrics.workingPercent}%;" title="Working Days: ${metrics.workingPercent}%"></div>
                <div class="cal-progress-bar-segment segment-holiday" style="width: ${metrics.holidayPercent}%;" title="Holidays: ${metrics.holidayPercent}%"></div>
                <div class="cal-progress-bar-segment segment-weekend" style="width: ${metrics.weekendPercent}%;" title="Weekend Offs: ${metrics.weekendPercent}%"></div>
              </div>
              <div class="cal-progress-labels">
                <span class="label-working"><i data-lucide="zap" class="ui-ico" style="width:12px;height:12px;"></i> ${metrics.workingPercent}% Working Days</span>
                <span class="label-holiday"><i data-lucide="sun" class="ui-ico" style="width:12px;height:12px;"></i> ${metrics.holidayPercent}% Holidays &amp; Recesses</span>
                <span class="label-weekend"><i data-lucide="calendar-off" class="ui-ico" style="width:12px;height:12px;"></i> ${metrics.weekendPercent}% Weekend Offs</span>
              </div>
            </div>

          </div>

          ${upcomingEvents.length > 0 ? `
          <!-- UPCOMING EVENTS SPOTLIGHT STRIP -->
          <div class="cal-upcoming-strip">
            <div class="cal-upcoming-lbl">
              <i data-lucide="sparkles"></i>
              <span>Upcoming</span>
            </div>
            <div class="cal-upcoming-list">
              ${upcomingEvents.map(ev => {
                const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
                return `
                  <button type="button" class="cal-upcoming-pill" data-jump-date="${esc(ev.date)}" style="--up-color:${cat.color};" title="${esc(ev.name)} — ${formatDateDDMMYYYY(ev.date)}">
                    <span class="cal-up-dot" style="background:${cat.color};"></span>
                    <span class="cal-up-body">
                      <span class="cal-up-name">${esc(ev.name)}</span>
                      <span class="cal-up-date">${formatDateDDMMYYYY(ev.date)}</span>
                    </span>
                    <span class="cal-up-cd ${ev.diffDays === 0 ? 'is-today' : ''}">${esc(ev.countdownLabel)}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
          ` : ''}

          <!-- UNIFIED COMMAND BAR: VIEW SWITCHER + CATEGORY DROPDOWN + SEARCH -->
          <div class="cal-toolbar-row">
            <div class="cal-view-switch" role="tablist" aria-label="Calendar View Mode">
              <button type="button" class="cal-view-btn ${this._viewMode === 'month' ? 'active' : ''}" data-view="month">
                <i data-lucide="calendar-days"></i> <span>Month Grid</span>
              </button>
              <button type="button" class="cal-view-btn ${this._viewMode === 'year' ? 'active' : ''}" data-view="year">
                <i data-lucide="layout-grid"></i> <span>Full Year ${year}</span>
              </button>
              <button type="button" class="cal-view-btn ${this._viewMode === 'agenda' ? 'active' : ''}" data-view="agenda">
                <i data-lucide="list"></i> <span>Year Agenda</span>
              </button>
            </div>

            <div class="cal-filter-rail-wrapper cal-toolbar-cat">
              <div class="cal-filters-rail" id="cal-filters-rail">
                ${EVENT_CATEGORIES.map(cat => {
                  const isActive = this._selectedCategory === cat.id;
                  const allEvs = this._calendarStore.events || [];
                  const cCount = cat.id === 'all' ? allEvs.length : allEvs.filter(e => e.type === cat.id).length;
                  const countBadge = cCount > 0 || cat.id === 'all' ? `<span class="cal-pill-count">${cCount}</span>` : '';

                  return `
                    <button type="button" class="cal-filter-pill ${isActive ? 'active' : ''}" data-cat="${cat.id}" style="--cat-color: ${cat.color};">
                      ${cat.id !== 'all' ? `<span class="cal-pill-dot" style="background: ${isActive ? '#FFFFFF' : cat.color};"></span>` : `<i data-lucide="${cat.icon || 'layers'}"></i>`}
                      <span>${cat.name}</span>
                      ${countBadge}
                    </button>
                  `;
                }).join('')}
              </div>
            </div>

            <div class="cal-search-wrap">
              <i data-lucide="search" class="cal-search-ico"></i>
              <input type="text" id="cal-search-input" class="cal-search-input"
                placeholder="Search events, scholars, holidays..."
                value="${esc(this._searchQuery)}" autocomplete="off" />
              ${this._searchQuery ? `
                <button type="button" class="cal-search-clear" id="cal-search-clear" title="Clear search">
                  <i data-lucide="x"></i>
                </button>
              ` : ''}
            </div>
          </div>

          ${this._viewMode === 'month' ? `
          <!-- COMPONENT A: FLUENT MONTH CALENDAR CARD (FULL WIDTH SPACIOUS GRID WITH EVENT CHIPS) -->
          <div class="cal-fluent-grid-card">
            
            <!-- Card Top Header with Unified Navigation -->
            <div class="cal-fluent-top-header">
              <div class="cal-fluent-title-group">
                <div class="cal-fluent-icon-badge">
                  <i data-lucide="calendar-check-2"></i>
                </div>
                <div>
                  <h3 class="cal-fluent-title">${monthName} ${year} — Event Calendar</h3>
                  <p class="cal-fluent-desc">
                    Click any date to inspect all events, edit details, or apply quick schedule overrides
                  </p>
                </div>
              </div>

              <!-- Integrated Month & Year Jump Dropdowns -->
              <div class="cal-jump-controls">
                <div class="cal-select-wrap">
                  <select id="cal-jump-month" class="cal-nav-select" title="Jump to month">
                    ${MONTH_NAMES.map((m, idx) => `
                      <option value="${idx + 1}" ${idx + 1 === month ? 'selected' : ''}>${m}</option>
                    `).join('')}
                  </select>
                  <i data-lucide="chevron-down" class="cal-select-chevron" style="display:none;"></i>
                </div>
                <div class="cal-select-wrap">
                  <select id="cal-jump-year" class="cal-nav-select" title="Jump to year">
                    ${yearOptions.map(y => `
                      <option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>
                    `).join('')}
                  </select>
                  <i data-lucide="chevron-down" class="cal-select-chevron" style="display:none;"></i>
                </div>
              </div>
            </div>

            <!-- Month & Year Navigation Bar -->
            <div class="cal-month-nav-bar">
              <button type="button" class="cal-nav-btn" id="cal-btn-prev-month" title="Previous Month">
                <i data-lucide="chevron-left"></i>
              </button>
              <div class="cal-month-center-group">
                <span class="cal-month-nav-title">
                  ${monthName} ${year}
                </span>
                <button type="button" class="cal-today-pill" id="cal-btn-today" title="Jump to Today">
                  Today
                </button>
              </div>
              <button type="button" class="cal-nav-btn" id="cal-btn-next-month" title="Next Month">
                <i data-lucide="chevron-right"></i>
              </button>
            </div>

            <!-- 7-Day Weekday Header (Mon, Tue, Wed, Thu, Fri, Sat, Sun) -->
            <div class="cal-weekday-header">
              <div class="cal-wd-col"><span>Mon</span></div>
              <div class="cal-wd-col"><span>Tue</span></div>
              <div class="cal-wd-col"><span>Wed</span></div>
              <div class="cal-wd-col"><span>Thu</span></div>
              <div class="cal-wd-col"><span>Fri</span></div>
              <div class="cal-wd-col"><span>Sat</span></div>
              <div class="cal-wd-col col-sun"><span>Sun</span></div>
            </div>

            <!-- Fluent Month Grid with In-Cell Event Chips + Mobile Dots (Swipeable on Phone) -->
            <div class="cal-month-grid cal-rich-grid" id="cal-swipe-grid">
              ${this._renderMonthGridCells(year, month)}
            </div>

            <!-- Selected Day Inline Panel (Great on Mobile & Quick Preview on Desktop) -->
            <div class="cal-day-panel" id="cal-selected-day-panel">
              ${this._renderSelectedDayPanel(this._selectedDateStr)}
            </div>

            <!-- Card Footer: Status Summary & Interactive Legend -->
            <div class="cal-fluent-footer">
              <div id="cal-range-display-text" class="cal-footer-status">
                ${this._getSelectionStatusText(year, month)}
              </div>

              <!-- Legend Indicators (All Active Categories) -->
              <div class="cal-legend-row">
                <span class="legend-item"><span class="legend-dot" style="background:#f59e0b;"></span>Official Holiday</span>
                <span class="legend-item"><span class="legend-dot" style="background:#059669;"></span>Islamic / Scholarly</span>
                <span class="legend-item"><span class="legend-dot" style="background:#0284c7;"></span>Hijri Month</span>
                <span class="legend-item"><span class="legend-dot" style="background:#1A659F;"></span>Intl / National</span>
                <span class="legend-item"><span class="legend-dot" style="background:#ef4444;"></span>Hostel Break</span>
                <span class="legend-item"><span class="legend-dot" style="background:#9333ea;"></span>Exams</span>
              </div>
            </div>

            <!-- If Range Selected: Floating Range Action Bar -->
            ${this._rangeStart ? `
              <div class="cal-range-action-bar">
                <div class="cal-range-info">
                  <i data-lucide="check-circle-2" style="width: 16px; height: 16px; color: #1A659F;"></i>
                  <span>Selected Date Span:</span>
                  <span class="cal-range-dates font-mono">${formatDateDDMMYYYY(this._rangeStart)}</span>
                  <span>to</span>
                  <span class="cal-range-dates font-mono">${formatDateDDMMYYYY(this._rangeEnd || this._rangeStart)}</span>
                  <span class="cal-range-count-badge">(${this._getRangeSpanDays()} Days)</span>
                </div>
                <div class="cal-range-btns">
                  <button type="button" class="btn btn-primary btn-xs" id="btn-action-add-holiday-range">
                    <i data-lucide="plus"></i> Add Event for Range
                  </button>
                  <button type="button" class="btn btn-secondary btn-xs" id="btn-action-clear-range">
                    Clear
                  </button>
                </div>
              </div>
            ` : ''}

          </div>
          ` : ''}

          ${this._viewMode === 'year' ? `
          <!-- COMPONENT B: FULL YEAR 12-MONTH OVERVIEW -->
          <div class="cal-fluent-grid-card cal-year-card">
            <div class="cal-fluent-top-header">
              <div class="cal-fluent-title-group">
                <div class="cal-fluent-icon-badge">
                  <i data-lucide="layout-grid"></i>
                </div>
                <div>
                  <h3 class="cal-fluent-title">${year} Full-Year Academic Overview</h3>
                  <p class="cal-fluent-desc">
                    Click any month card to open its detailed calendar grid • Colored dots mark scheduled events
                  </p>
                </div>
              </div>
              <div class="cal-jump-controls">
                <button type="button" class="cal-nav-btn" id="cal-btn-prev-year" title="Previous Year">
                  <i data-lucide="chevron-left"></i>
                </button>
                <div class="cal-select-wrap">
                  <select id="cal-jump-year" class="cal-nav-select" title="Jump to year">
                    ${yearOptions.map(y => `
                      <option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>
                    `).join('')}
                  </select>
                  <i data-lucide="chevron-down" class="cal-select-chevron" style="display:none;"></i>
                </div>
                <button type="button" class="cal-nav-btn" id="cal-btn-next-year" title="Next Year">
                  <i data-lucide="chevron-right"></i>
                </button>
              </div>
            </div>

            <div class="cal-year-grid">
              ${this._renderYearGrid(year)}
            </div>

            <div class="cal-fluent-footer">
              <div class="cal-footer-status">Showing ${yearTotalEvents} scheduled event${yearTotalEvents === 1 ? '' : 's'} across 12 months of ${year}</div>
              <div class="cal-legend-row">
                <span class="legend-item"><span class="legend-dot" style="background:#f59e0b;"></span>Holiday</span>
                <span class="legend-item"><span class="legend-dot" style="background:#059669;"></span>Islamic / Scholarly</span>
                <span class="legend-item"><span class="legend-dot" style="background:#0284c7;"></span>Hijri Month</span>
                <span class="legend-item"><span class="legend-dot" style="background:#1A659F;"></span>Intl / National</span>
                <span class="legend-item"><span class="legend-dot" style="background:#ef4444;"></span>Break</span>
                <span class="legend-item"><span class="legend-dot" style="background:#9333ea;"></span>Exams</span>
              </div>
            </div>
          </div>
          ` : ''}

          ${this._viewMode !== 'year' ? `
          <!-- SCHEDULED HOLIDAYS, EVENTS & BREAKS AGENDA -->
          <div class="cal-agenda-card-box">
            <div class="cal-agenda-header">
              <div class="cal-agenda-title-group">
                <div class="cal-agenda-icon-wrap">
                  <i data-lucide="calendar-heart"></i>
                </div>
                <div>
                  <h4 class="cal-agenda-title">
                    <span>${isYearAgenda ? `${year} Full-Year Event Agenda` : 'Scheduled Institutional Events & Holidays'}</span>
                    <span class="cal-agenda-count-badge">${consolidatedEvents.length}</span>
                  </h4>
                  <p class="cal-agenda-subtitle">
                    ${isYearAgenda ? `All matching events grouped by month for ${year}` : `Showing events for ${monthName} ${year}`}${this._selectedCategory !== 'all' ? ` • Category: ${esc(this._getCategoryName(this._selectedCategory))}` : ''}${this._searchQuery ? ` • Search: "${esc(this._searchQuery)}"` : ''}
                  </p>
                </div>
              </div>
              <div class="cal-agenda-header-actions">
                ${isYearAgenda ? `
                  <div class="cal-select-wrap">
                    <select id="cal-jump-year" class="cal-nav-select" title="Jump to year">
                      ${yearOptions.map(y => `
                        <option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>
                      `).join('')}
                    </select>
                    <i data-lucide="chevron-down" class="cal-select-chevron" style="display:none;"></i>
                  </div>
                ` : ''}
                ${(this._selectedCategory !== 'all' || this._searchQuery) ? `
                  <button type="button" class="btn btn-secondary btn-xs" id="btn-clear-category-filter">
                    Clear Filters
                  </button>
                ` : ''}
                <button type="button" class="btn btn-primary btn-sm" id="btn-add-cal-holiday-inline">
                  <i data-lucide="plus"></i> Add Event
                </button>
              </div>
            </div>

            <div class="cal-agenda-list">
              ${renderAgendaContent()}
            </div>
          </div>
          ` : ''}

        </div>

        <!-- Mobile Quick-Add Floating Action Button -->
        <button type="button" class="cal-fab-add" id="btn-cal-fab-add" title="Add Event" aria-label="Add Event">
          <i data-lucide="plus"></i>
        </button>

      </div>
    `;

    this._bindEvents();
    UIComponents.refreshIcons();
  }

  /**
   * Returns all calendar events filtered by selected category & search query
   */
  static _getFilteredEvents() {
    const q = (this._searchQuery || '').trim().toLowerCase();
    return (this._calendarStore.events || []).filter(e => {
      if (!e || !e.date) return false;
      if (this._selectedCategory !== 'all' && e.type !== this._selectedCategory) return false;
      if (q) {
        const hay = `${e.name || ''} ${e.description || ''} ${this._getCategoryName(e.type)} ${e.date} ${formatDateDDMMYYYY(e.date)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /**
   * Builds the 12 mini-month cards for the Full Year overview
   */
  static _renderYearGrid(year) {
    const todayStr = this._formatDate(new Date());
    const filtered = this._getFilteredEvents();
    const byDate = new Map();
    for (const ev of filtered) {
      if (!String(ev.date || '').startsWith(`${year}-`)) continue;
      if (!byDate.has(ev.date)) byDate.set(ev.date, []);
      byDate.get(ev.date).push(ev);
    }

    return MONTH_NAMES.map((mName, idx) => {
      const m = idx + 1;
      const mStr = String(m).padStart(2, '0');
      const totalDays = new Date(year, m, 0).getDate();
      const firstDayIdx = (new Date(year, idx, 1).getDay() + 6) % 7; // Mon=0
      const isActiveMonth = this._currentDate && this._currentDate.getFullYear() === year && this._currentDate.getMonth() === idx;

      let monthEventCount = 0;
      const cells = [];
      for (let p = 0; p < firstDayIdx; p++) {
        cells.push('<span class="cal-mini-pad"></span>');
      }
      for (let d = 1; d <= totalDays; d++) {
        const dStr = `${year}-${mStr}-${String(d).padStart(2, '0')}`;
        const dayEvs = byDate.get(dStr) || [];
        monthEventCount += dayEvs.length;
        const isToday = dStr === todayStr;
        const isSun = new Date(year, idx, d).getDay() === 0;
        const topCat = dayEvs.length ? (EVENT_CATEGORIES.find(c => c.id === dayEvs[0].type) || EVENT_CATEGORIES[1]) : null;
        const titleAttr = dayEvs.length
          ? `${formatDateDDMMYYYY(dStr)}: ${dayEvs.map(e => e.name).join(' • ')}`
          : formatDateDDMMYYYY(dStr);
        const dotHtml = dayEvs.length
          ? `<span class="cal-mini-dots">${dayEvs.slice(0, 3).map(ev => {
              const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
              return `<i style="background:${cat.color};"></i>`;
            }).join('')}</span>`
          : '';
        cells.push(`
          <span class="cal-mini-day ${isToday ? 'is-today' : ''} ${isSun ? 'is-sun' : ''} ${dayEvs.length ? 'has-ev' : ''}"
            style="${topCat && !isToday ? `background:${topCat.trackColor || 'transparent'}; color:${topCat.color};` : ''}"
            title="${UIComponents.escapeHtml(titleAttr)}">
            <em>${d}</em>${dotHtml}
          </span>
        `);
      }

      return `
        <button type="button" class="cal-mini-month ${isActiveMonth ? 'is-current-month' : ''}" data-open-year="${year}" data-open-month="${m}">
          <div class="cal-mini-month-hdr">
            <span class="cal-mini-month-name">${mName}</span>
            <span class="cal-mini-month-cnt ${monthEventCount > 0 ? 'has-events' : ''}">${monthEventCount}</span>
          </div>
          <div class="cal-mini-wd-row">
            <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span class="is-sun">S</span>
          </div>
          <div class="cal-mini-days-grid">
            ${cells.join('')}
          </div>
        </button>
      `;
    }).join('');
  }

  /**
   * Builds the rich day cells for the month grid with continuous tracks, in-cell event chips & mobile dots
   */
  static _renderMonthGridCells(year, month) {
    const todayStr = this._formatDate(new Date());
    const firstDayIndex = (new Date(year, month - 1, 1).getDay() + 6) % 7; // 0=Mon, 6=Sun
    const totalDays = new Date(year, month, 0).getDate();
    const prevMonthTotalDays = new Date(year, month - 1, 0).getDate();
    const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
    const esc = (v) => UIComponents.escapeHtml(v || '');

    // Pre-index filtered events for this month by date
    const eventsByDate = new Map();
    for (const ev of this._getFilteredEvents()) {
      if (!String(ev.date || '').startsWith(monthPrefix)) continue;
      if (!eventsByDate.has(ev.date)) eventsByDate.set(ev.date, []);
      eventsByDate.get(ev.date).push(ev);
    }

    const cells = [];

    // Preceding padding days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      cells.push({
        dayNumber: prevMonthTotalDays - i,
        isCurrentMonth: false,
        dateStr: ''
      });
    }

    // Days in current month
    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${monthPrefix}-${String(day).padStart(2, '0')}`;
      const dayInfo = this._getCalendarDayInfo(dateStr);
      const dayEvents = eventsByDate.get(dateStr) || [];

      const holidayRole = this._getTrackRole(dateStr, 'holiday');
      const hostelLeaveRole = this._getTrackRole(dateStr, 'hostel_leave');
      const examRole = this._getTrackRole(dateStr, 'exam');
      const specialWorkRole = this._getTrackRole(dateStr, 'working_day');
      const ptmRole = this._getTrackRole(dateStr, 'ptm');
      const sportsRole = this._getTrackRole(dateStr, 'sports');
      const rangeRole = this._getRangeRole(dateStr);

      cells.push({
        dayNumber: day,
        isCurrentMonth: true,
        dateStr,
        isToday: dateStr === todayStr,
        isWorkingDay: dayInfo.isWorkingDay,
        isHoliday: dayInfo.isHoliday,
        isHostelLeave: dayInfo.isHostelLeave,
        isExam: dayInfo.isExam,
        isPtm: dayInfo.isPtm,
        isSports: dayInfo.isSports,
        isSpecialWorking: dayInfo.isSpecialWorking,
        isWeekendOff: dayInfo.isWeekendOff,
        title: dayInfo.title || '',
        dayEvents,
        holidayRole,
        hostelLeaveRole,
        examRole,
        specialWorkRole,
        ptmRole,
        sportsRole,
        rangeRole,
        isMonthFirst: day === 1,
        isMonthLast: day === totalDays
      });
    }

    // Trailing padding days to finish 7-day grid
    const remaining = (7 - (cells.length % 7)) % 7;
    for (let day = 1; day <= remaining; day++) {
      cells.push({
        dayNumber: day,
        isCurrentMonth: false,
        dateStr: ''
      });
    }

    // Render cells HTML
    return cells.map(cell => {
      if (!cell.isCurrentMonth) {
        return `
          <div class="cal-pad-cell cal-rich-pad">
            <span>${cell.dayNumber}</span>
          </div>
        `;
      }

      const classList = ['cal-inst-day-cell', 'cal-day-box', 'cal-rich-cell'];
      if (cell.isMonthFirst) classList.push('is-month-first');
      if (cell.isMonthLast) classList.push('is-month-last');
      if (cell.isToday) classList.push('is-cell-today');
      if (cell.dateStr === this._selectedDateStr) classList.push('is-selected-day');
      if (cell.dayEvents.length > 0) classList.push('has-events');

      if (cell.rangeRole !== 'none') {
        classList.push(`is-range-${cell.rangeRole}`);
        if (cell.rangeRole === 'start' && this._rangeStart && !this._rangeEnd) {
          classList.push('is-range-single');
        }
      } else if (cell.hostelLeaveRole !== 'none') {
        classList.push(`is-hostel-leave-${cell.hostelLeaveRole}`);
      } else if (cell.holidayRole !== 'none') {
        classList.push(`is-holiday-${cell.holidayRole}`);
      } else if (cell.examRole !== 'none') {
        classList.push(`is-exam-${cell.examRole}`);
      } else if (cell.specialWorkRole !== 'none') {
        classList.push(`is-special-work-${cell.specialWorkRole}`);
      } else if (cell.ptmRole !== 'none') {
        classList.push(`is-ptm-${cell.ptmRole}`);
      } else if (cell.sportsRole !== 'none') {
        classList.push(`is-sports-${cell.sportsRole}`);
      } else if (cell.isWeekendOff) {
        classList.push('is-weekend-off');
      }

      const maxChips = 2;
      const shownEvents = cell.dayEvents.slice(0, maxChips);
      const extraCount = Math.max(0, cell.dayEvents.length - maxChips);

      const chipsHtml = shownEvents.map(ev => {
        const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
        return `<span class="cal-ev-chip" style="--chip-color:${cat.color}; --chip-bg:${cat.trackColor || '#F1F5F9'};" title="${esc(ev.name)} (${esc(cat.name)})"><i class="cal-ev-chip-dot" style="background:${cat.color};"></i><span class="cal-ev-chip-txt">${esc(ev.name)}</span></span>`;
      }).join('');

      const moreHtml = extraCount > 0 ? `<span class="cal-ev-more">+${extraCount} more</span>` : '';
      const dotsHtml = cell.dayEvents.length > 0
        ? `<div class="cal-ev-dots">${cell.dayEvents.slice(0, 4).map(ev => {
            const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
            return `<span class="cal-ev-dot" style="background:${cat.color};"></span>`;
          }).join('')}${cell.dayEvents.length > 4 ? '<span class="cal-ev-dot-plus">+</span>' : ''}</div>`
        : '';

      const statusDesc = cell.isHoliday ? 'Official Holiday' : cell.isHostelLeave ? 'Vacation Break' : cell.isExam ? 'Assessment Window' : cell.isSpecialWorking ? 'Special Working Day' : cell.isWorkingDay ? 'Working Day' : 'Weekend Off';
      const namesTooltip = cell.dayEvents.length ? cell.dayEvents.map(e => e.name).join(' • ') : '';
      const tooltip = `${formatDateDDMMYYYY(cell.dateStr)}: ${namesTooltip ? namesTooltip + ' — ' : ''}${statusDesc}`;

      return `
        <div class="${classList.join(' ')}" data-date="${cell.dateStr}" role="button" tabindex="0" title="${esc(tooltip)}">
          <div class="cal-rich-cell-top">
            <div class="cal-day-circle ${cell.isToday ? 'is-today' : ''}">
              ${cell.dayNumber}
            </div>
            ${cell.dayEvents.length > 0 ? `<span class="cal-cell-cnt-pill">${cell.dayEvents.length}</span>` : ''}
          </div>
          ${cell.dayEvents.length > 0 ? `<div class="cal-ev-list">${chipsHtml}${moreHtml}</div>${dotsHtml}` : ''}
        </div>
      `;
    }).join('');
  }

  /**
   * Binds user events and modal triggers
   */
  static _bindEvents() {
    const c = this._container;

    // View switcher
    c.querySelectorAll('.cal-view-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-view');
        if (mode && mode !== this._viewMode) {
          this._viewMode = mode;
          this.render(c);
        }
      });
    });

    // Live search with debounced caret preservation
    const searchInput = c.querySelector('#cal-search-input');
    searchInput?.addEventListener('input', (e) => {
      this._searchQuery = e.target.value;
      const caretPos = e.target.selectionStart || this._searchQuery.length;
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(async () => {
        await this.render(c);
        const refocused = c.querySelector('#cal-search-input');
        if (refocused) {
          refocused.focus();
          try { refocused.setSelectionRange(caretPos, caretPos); } catch (_) {}
        }
      }, 180);
    });

    c.querySelector('#cal-search-clear')?.addEventListener('click', () => {
      this._searchQuery = '';
      this.render(c);
    });

    // Year navigation in Full Year view
    c.querySelector('#cal-btn-prev-year')?.addEventListener('click', () => {
      this._currentDate.setFullYear(this._currentDate.getFullYear() - 1);
      this.render(c);
    });
    c.querySelector('#cal-btn-next-year')?.addEventListener('click', () => {
      this._currentDate.setFullYear(this._currentDate.getFullYear() + 1);
      this.render(c);
    });

    // Click mini-month card in Full Year view -> open that month's grid
    c.querySelectorAll('.cal-mini-month').forEach(btn => {
      btn.addEventListener('click', () => {
        const y = parseInt(btn.getAttribute('data-open-year'), 10);
        const m = parseInt(btn.getAttribute('data-open-month'), 10);
        this._currentDate = new Date(y, m - 1, 1);
        this._viewMode = 'month';
        this.render(c);
      });
    });

    // Open Grid button in Year Agenda month headers
    c.querySelectorAll('.cal-agenda-jump-month-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const y = parseInt(btn.getAttribute('data-jump-year'), 10);
        const m = parseInt(btn.getAttribute('data-jump-month'), 10);
        this._currentDate = new Date(y, m - 1, 1);
        this._viewMode = 'month';
        this.render(c);
      });
    });

    // Navigation
    c.querySelector('#cal-btn-prev-month')?.addEventListener('click', () => {
      this._currentDate.setMonth(this._currentDate.getMonth() - 1);
      this._rangeStart = null;
      this._rangeEnd = null;
      this.render(c);
    });

    c.querySelector('#cal-btn-next-month')?.addEventListener('click', () => {
      this._currentDate.setMonth(this._currentDate.getMonth() + 1);
      this._rangeStart = null;
      this._rangeEnd = null;
      this.render(c);
    });

    c.querySelector('#cal-btn-today')?.addEventListener('click', () => {
      this._currentDate = new Date();
      this._rangeStart = null;
      this._rangeEnd = null;
      this.render(c);
    });

    // Jump selectors
    c.querySelector('#cal-jump-month')?.addEventListener('change', (e) => {
      this._currentDate.setMonth(parseInt(e.target.value, 10) - 1);
      this.render(c);
    });

    c.querySelector('#cal-jump-year')?.addEventListener('change', (e) => {
      this._currentDate.setFullYear(parseInt(e.target.value, 10));
      this.render(c);
    });

    // Range Mode Toggle
    c.querySelector('#btn-toggle-range-mode')?.addEventListener('click', () => {
      this._rangeMode = !this._rangeMode;
      if (!this._rangeMode) {
        this._rangeStart = null;
        this._rangeEnd = null;
      }
      this.render(c);
    });

    // Category filter pills
    c.querySelectorAll('.cal-filter-pill').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this._selectedCategory = e.currentTarget.dataset.cat;
        this.render(c);
      });
    });

    c.querySelector('#btn-clear-category-filter')?.addEventListener('click', () => {
      this._selectedCategory = 'all';
      this._searchQuery = '';
      this.render(c);
    });

    c.querySelector('#btn-reset-filters')?.addEventListener('click', () => {
      this._selectedCategory = 'all';
      this._searchQuery = '';
      this.render(c);
    });

    // Upcoming event pills -> jump straight to that month & select the day
    c.querySelectorAll('.cal-upcoming-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        const dStr = btn.getAttribute('data-jump-date');
        if (!dStr) return;
        const [y, m] = dStr.split('-').map(Number);
        this._currentDate = new Date(y, m - 1, 1);
        this._selectedDateStr = dStr;
        this._viewMode = 'month';
        this.render(c);
      });
    });

    // Mobile Quick-Add FAB
    c.querySelector('#btn-cal-fab-add')?.addEventListener('click', () => {
      this._openAddEventModal(this._selectedDateStr || null, this._selectedDateStr || null);
    });

    // Selected Day Inline Panel action buttons
    const bindDayPanelEvents = () => {
      c.querySelector('#btn-dp-add-ev')?.addEventListener('click', () => {
        if (this._selectedDateStr) this._openAddEventModal(this._selectedDateStr, this._selectedDateStr);
      });
      c.querySelector('#btn-dp-manage')?.addEventListener('click', () => {
        if (this._selectedDateStr) this._openDayInspectModal(this._selectedDateStr);
      });
      c.querySelectorAll('.btn-dp-edit-ev').forEach(btn => {
        btn.addEventListener('click', () => {
          const evId = btn.getAttribute('data-ev-id');
          const ev = (this._calendarStore.events || []).find(x => String(x.id) === String(evId));
          if (!ev) return;
          this._openEditEventModal({
            id: ev.id, name: ev.name, type: ev.type,
            startDate: ev.date, endDate: ev.date,
            startTime: ev.start_time || '', endTime: ev.end_time || '',
            isAllDay: ev.is_all_day !== false,
            targetAudience: ev.target_audience || 'all',
            description: ev.description || '',
            range_id: ev.range_id || null, allDates: [ev.date]
          });
        });
      });
    };
    bindDayPanelEvents();

    // Touch swipe left/right on Month Grid for phones
    const swipeGrid = c.querySelector('#cal-swipe-grid');
    if (swipeGrid) {
      let sx = 0, sy = 0;
      swipeGrid.addEventListener('touchstart', (e) => {
        if (!e.touches || !e.touches.length) return;
        sx = e.touches[0].clientX;
        sy = e.touches[0].clientY;
      }, { passive: true });
      swipeGrid.addEventListener('touchend', (e) => {
        if (!e.changedTouches || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - sx;
        const dy = e.changedTouches[0].clientY - sy;
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          this._currentDate.setMonth(this._currentDate.getMonth() + (dx < 0 ? 1 : -1));
          this._rangeStart = null;
          this._rangeEnd = null;
          this.render(c);
        }
      }, { passive: true });
    }

    // Keyboard shortcuts (ArrowLeft/ArrowRight to navigate months, T for Today)
    if (!this._kbdBound) {
      this._kbdBound = true;
      window.addEventListener('keydown', (e) => {
        if (!this._container || !document.body.contains(this._container)) return;
        if (!this._container.querySelector('.cal-page-wrapper')) return;
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (document.querySelector('#global-modal-overlay.is-open, #global-modal-overlay[style*="display: flex"], #global-modal-overlay[style*="display:flex"]')) return;
        if (e.key === 'ArrowLeft') {
          this._currentDate.setMonth(this._currentDate.getMonth() - 1);
          this._rangeStart = null; this._rangeEnd = null;
          this.render(this._container);
        } else if (e.key === 'ArrowRight') {
          this._currentDate.setMonth(this._currentDate.getMonth() + 1);
          this._rangeStart = null; this._rangeEnd = null;
          this.render(this._container);
        } else if (e.key === 't' || e.key === 'T') {
          this._currentDate = new Date();
          this._selectedDateStr = this._formatDate(new Date());
          this._rangeStart = null; this._rangeEnd = null;
          this.render(this._container);
        }
      });
    }

    // Day cell click: range pick, mobile inline select, or desktop inspect modal
    c.querySelectorAll('.cal-inst-day-cell').forEach(cell => {
      cell.addEventListener('click', () => {
        const dateStr = cell.getAttribute('data-date');
        if (!dateStr) return;

        if (this._rangeMode) {
          if (!this._rangeStart || (this._rangeStart && this._rangeEnd)) {
            this._rangeStart = dateStr;
            this._rangeEnd = null;
          } else {
            if (dateStr < this._rangeStart) {
              this._rangeEnd = this._rangeStart;
              this._rangeStart = dateStr;
            } else {
              this._rangeEnd = dateStr;
            }
          }
          this.render(c);
        } else {
          this._selectedDateStr = dateStr;
          const isMobile = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
          if (isMobile) {
            c.querySelectorAll('.cal-inst-day-cell.is-selected-day').forEach(el => el.classList.remove('is-selected-day'));
            cell.classList.add('is-selected-day');
            const panel = c.querySelector('#cal-selected-day-panel');
            if (panel) {
              panel.innerHTML = this._renderSelectedDayPanel(dateStr);
              bindDayPanelEvents();
              UIComponents.refreshIcons();
              try { panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
            }
          } else {
            this._openDayInspectModal(dateStr);
          }
        }
      });
    });

    // Floating Range Action buttons
    c.querySelector('#btn-action-add-holiday-range')?.addEventListener('click', () => {
      this._openAddEventModal(this._rangeStart, this._rangeEnd || this._rangeStart);
    });

    c.querySelector('#btn-action-clear-range')?.addEventListener('click', () => {
      this._rangeStart = null;
      this._rangeEnd = null;
      this.render(c);
    });

    // Top buttons
    c.querySelector('#btn-open-working-schedule')?.addEventListener('click', () => {
      this._openWorkingDaysModal();
    });

    c.querySelector('#btn-add-cal-holiday')?.addEventListener('click', () => {
      this._openAddEventModal();
    });

    c.querySelector('#btn-add-cal-holiday-inline')?.addEventListener('click', () => {
      this._openAddEventModal();
    });

    c.querySelector('#btn-add-first-event')?.addEventListener('click', () => {
      this._openAddEventModal();
    });

    // Edit and Delete handlers for agenda items
    c.querySelectorAll('.btn-edit-cal-event').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = {
          id: btn.getAttribute('data-event-id'),
          name: btn.getAttribute('data-event-name'),
          type: btn.getAttribute('data-event-type'),
          startDate: btn.getAttribute('data-start-date'),
          endDate: btn.getAttribute('data-end-date'),
          startTime: btn.getAttribute('data-start-time') || '',
          endTime: btn.getAttribute('data-end-time') || '',
          isAllDay: btn.getAttribute('data-is-all-day') === 'true',
          targetAudience: btn.getAttribute('data-target-audience') || 'all',
          description: btn.getAttribute('data-description') || '',
          range_id: btn.getAttribute('data-range-id') || null,
          allDates: (btn.getAttribute('data-all-dates') || '').split(',').filter(Boolean)
        };
        this._openEditEventModal(item);
      });
    });

    c.querySelectorAll('.btn-del-event').forEach(btn => {
      btn.addEventListener('click', async () => {
        const rangeId = btn.getAttribute('data-range-id');
        const id = btn.getAttribute('data-event-id');
        const evName = btn.getAttribute('data-event-name') || 'this event';

        const ok = await UIComponents.confirm({
          title: 'Delete Calendar Event?',
          message: `Remove "${evName}" from the academic calendar?`,
          confirmText: 'Delete',
          icon: 'trash-2'
        });
        if (!ok) return;

        await this._deleteEvent({ id, rangeId: rangeId || null });
        UIComponents.showToast('Event removed from academic calendar.', 'info');
        await this.render(c);
      });
    });

    // Smartphone .ics sync & CSV export
    c.querySelector('#btn-export-csv')?.addEventListener('click', () => {
      this.exportCsvCalendar();
    });

    c.querySelector('#btn-export-ics')?.addEventListener('click', () => {
      this.exportIcsCalendar();
    });

    // Print A4 Calendar
    c.querySelector('#btn-print-academic-cal')?.addEventListener('click', () => {
      this.openPrintCalendarModal();
    });
  }

  /**
   * Quick Day Inspection & Override Modal (lists ALL events on this date + Edit/Delete)
   */
  static _openDayInspectModal(dateStr) {
    const esc = (v) => UIComponents.escapeHtml(v || '');
    const dayInfo = this._getCalendarDayInfo(dateStr);
    const dayEvents = (this._calendarStore.events || []).filter(e => e.date === dateStr);
    const dateObj = new Date(dateStr + 'T00:00:00');
    const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dateObj.getDay()];
    const formatted = `${dayName}, ${formatDateDDMMYYYY(dateStr)}`;

    const isHoliday = dayInfo.isHoliday;
    const isLeave = dayInfo.isHostelLeave;
    const isWorking = dayInfo.isWorkingDay;

    const bannerBg = isHoliday ? '#FFFBEB' : isLeave ? '#FEF2F2' : isWorking ? '#ECFDF5' : '#F8FAFC';
    const bannerBorder = isHoliday ? '#FDE68A' : isLeave ? '#FECACA' : isWorking ? '#A7F3D0' : '#CBD5E1';
    const bannerColor = isHoliday ? '#D97706' : isLeave ? '#DC2626' : isWorking ? '#059669' : '#475569';
    const statusText = isHoliday ? 'Official Holiday' : isLeave ? 'School / Hostel Break' : isWorking ? (dayInfo.isSpecialWorking ? 'Special Working Day' : 'Standard Working Day') : 'Weekend Off';
    const statusIcon = isHoliday ? '<i data-lucide="sun" class="ui-ico" style="width:18px;height:18px;"></i>' : isLeave ? '<i data-lucide="door-open" class="ui-ico" style="width:18px;height:18px;"></i>' : isWorking ? '<i data-lucide="zap" class="ui-ico" style="width:18px;height:18px;"></i>' : '<i data-lucide="calendar-off" class="ui-ico" style="width:18px;height:18px;"></i>';

    const eventsListHtml = dayEvents.length > 0 ? `
      <div class="cal-inspect-events">
        <div class="cal-inspect-section-lbl">Scheduled Events on this Date (${dayEvents.length})</div>
        <div class="cal-inspect-ev-stack">
          ${dayEvents.map(ev => {
            const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
            return `
              <div class="cal-inspect-ev-row" style="border-left: 3.5px solid ${cat.color};">
                <div class="cal-inspect-ev-info">
                  <div class="cal-inspect-ev-name">${esc(ev.name)}</div>
                  <div class="cal-inspect-ev-meta">
                    <span class="cal-agenda-category-badge" style="background:${cat.trackColor || '#F1F5F9'}; color:${cat.color}; border:1px solid ${cat.color}35;">${esc(cat.name)}</span>
                    ${!ev.is_all_day && ev.start_time && ev.end_time ? `<span>${formatTime12h(ev.start_time)} – ${formatTime12h(ev.end_time)}</span>` : '<span>Full Day</span>'}
                  </div>
                  ${ev.description ? `<div class="cal-inspect-ev-desc">${esc(ev.description)}</div>` : ''}
                </div>
                <div class="cal-inspect-ev-btns">
                  <button type="button" class="btn btn-secondary btn-xs btn-day-edit-ev" data-ev-id="${esc(ev.id)}" title="Edit"><i data-lucide="edit-2"></i></button>
                  <button type="button" class="btn btn-secondary btn-xs btn-day-del-ev" data-ev-id="${esc(ev.id)}" data-ev-name="${esc(ev.name)}" title="Delete" style="color:#DC2626;"><i data-lucide="trash-2"></i></button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : `
      <div class="cal-inspect-empty-ev">
        ${isWorking ? 'No special events scheduled — standard classes and timetable are active.' : 'No events scheduled — weekly weekend off.'}
      </div>
    `;

    const bodyHtml = `
      <div style="display: flex; flex-direction: column; gap: 0.95rem;">
        <div class="cal-inspect-banner" style="background: ${bannerBg}; border: 1.5px solid ${bannerBorder};">
          <div>
            <span style="font-size: 0.7rem; font-weight: 800; color: ${bannerColor}; text-transform: uppercase; letter-spacing: 0.05em;">${statusText}</span>
            <h4 class="cal-inspect-date" style="margin: 2px 0 0 0; font-size: 1.15rem; font-weight: 800;">${formatted}</h4>
          </div>
          <div style="width: 42px; height: 42px; border-radius: 50%; background: #FFFFFF; border: 1.5px solid ${bannerBorder}; display: flex; align-items: center; justify-content: center; color: ${bannerColor}; flex-shrink: 0;">
            ${statusIcon}
          </div>
        </div>

        ${eventsListHtml}

        <div class="cal-inspect-override-box">
          <label class="form-label" style="font-size: 0.8rem; font-weight: 800; margin-bottom: 0.4rem;">
            Quick 1-Click Override for ${formatDateDDMMYYYY(dateStr)}:
          </label>
          <input type="text" id="modal-quick-title" class="form-input" value="" placeholder="e.g. Founder's Day, Rain Holiday, Special Class" style="height: 38px; font-size: 0.85rem; margin-bottom: 0.7rem;" />
          <div style="display: flex; gap: 0.45rem; flex-wrap: wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-quick-set-holiday" style="color: #B45309; border-color: #FDE68A; background: #FFFBEB; font-weight: 700;">
              <i data-lucide="sun" class="ui-ico"></i> Holiday
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-quick-set-hostel-leave" style="color: #DC2626; border-color: #FECACA; background: #FEF2F2; font-weight: 700;">
              <i data-lucide="door-open" class="ui-ico"></i> Break / Leave
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-quick-set-working" style="color: #059669; border-color: #A7F3D0; background: #ECFDF5; font-weight: 700;">
              <i data-lucide="zap" class="ui-ico"></i> Working Day
            </button>
            ${dayEvents.length > 0 ? `
              <button type="button" class="btn btn-secondary btn-sm" id="btn-quick-reset-default" style="font-weight: 700;">
                <i data-lucide="rotate-ccw" class="ui-ico"></i> Clear All on Day
              </button>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Close</button>
      <button class="btn btn-primary" id="btn-quick-multi-day-extend"><i data-lucide="calendar-plus"></i> Add Event on Date</button>
    `;

    UIComponents.openModal({
      title: `Day Schedule — ${formatDateDDMMYYYY(dateStr)}`,
      bodyHtml,
      footerHtml
    });

    // Wire per-event Edit/Delete inside day modal
    document.querySelectorAll('.btn-day-edit-ev').forEach(btn => {
      btn.addEventListener('click', () => {
        const evId = btn.getAttribute('data-ev-id');
        const ev = dayEvents.find(x => String(x.id) === String(evId));
        if (!ev) return;
        UIComponents.closeModal();
        this._openEditEventModal({
          id: ev.id,
          name: ev.name,
          type: ev.type,
          startDate: ev.date,
          endDate: ev.date,
          startTime: ev.start_time || '',
          endTime: ev.end_time || '',
          isAllDay: ev.is_all_day !== false,
          targetAudience: ev.target_audience || 'all',
          description: ev.description || '',
          range_id: ev.range_id || null,
          allDates: [ev.date]
        });
      });
    });

    document.querySelectorAll('.btn-day-del-ev').forEach(btn => {
      btn.addEventListener('click', async () => {
        const evId = btn.getAttribute('data-ev-id');
        const evName = btn.getAttribute('data-ev-name') || 'this event';
        const ok = await UIComponents.confirm({
          title: 'Delete Event?',
          message: `Remove "${evName}" from ${formatDateDDMMYYYY(dateStr)}?`,
          confirmText: 'Delete',
          icon: 'trash-2'
        });
        if (!ok) return;
        await this._deleteEvent({ id: evId });
        UIComponents.showToast(`Removed "${evName}".`, 'info');
        await this.render(this._container);
        this._openDayInspectModal(dateStr);
      });
    });

    document.getElementById('btn-quick-set-holiday')?.addEventListener('click', async () => {
      const title = document.getElementById('modal-quick-title').value.trim() || 'Official Holiday';
      await this._setDayOverride(dateStr, { type: 'holiday', name: title });
      UIComponents.closeModal();
      UIComponents.showToast(`Set ${formatDateDDMMYYYY(dateStr)} as Official Holiday.`, 'success');
      await this.render(this._container);
    });

    document.getElementById('btn-quick-set-hostel-leave')?.addEventListener('click', async () => {
      const title = document.getElementById('modal-quick-title').value.trim() || 'School / Hostel Break';
      await this._setDayOverride(dateStr, { type: 'hostel_leave', name: title });
      UIComponents.closeModal();
      UIComponents.showToast(`Set ${formatDateDDMMYYYY(dateStr)} as Hostel / Campus Break.`, 'success');
      await this.render(this._container);
    });

    document.getElementById('btn-quick-set-working')?.addEventListener('click', async () => {
      const title = document.getElementById('modal-quick-title').value.trim() || 'Special Working Session';
      await this._setDayOverride(dateStr, { type: 'working_day', name: title });
      UIComponents.closeModal();
      UIComponents.showToast(`Set ${formatDateDDMMYYYY(dateStr)} as Special Working Day.`, 'success');
      await this.render(this._container);
    });

    document.getElementById('btn-quick-reset-default')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: 'Clear All Events on Date?',
        message: `Remove all ${dayEvents.length} event(s) on ${formatDateDDMMYYYY(dateStr)} and restore standard weekly schedule?`,
        confirmText: 'Clear Day',
        icon: 'rotate-ccw'
      });
      if (!ok) return;
      await this._removeDayOverride(dateStr);
      UIComponents.closeModal();
      UIComponents.showToast(`Reset ${formatDateDDMMYYYY(dateStr)} to standard weekly schedule.`, 'info');
      await this.render(this._container);
    });

    document.getElementById('btn-quick-multi-day-extend')?.addEventListener('click', () => {
      UIComponents.closeModal();
      this._openAddEventModal(dateStr, dateStr);
    });

    UIComponents.refreshIcons();
  }

  /**
   * Add Event / Holiday Modal with Single Day vs Date Range switcher pill
   */
  static _openAddEventModal(defaultStart = null, defaultEnd = null) {
    const isRange = !!(defaultEnd && defaultEnd !== defaultStart);
    const todayStr = this._formatDate(this._currentDate || new Date());
    const startVal = defaultStart || todayStr;
    const endVal = defaultEnd || defaultStart || todayStr;

    const bodyHtml = `
      <form id="form-add-cal-event" style="display: flex; flex-direction: column; gap: 0.95rem;">
        
        <!-- Single Day vs Date Range Switcher Pills -->
        <div class="cal-modal-tabs">
          <button type="button" class="cal-modal-tab-btn ${!isRange ? 'active' : ''}" id="tab-single-day">
            Single Day
          </button>
          <button type="button" class="cal-modal-tab-btn ${isRange ? 'active' : ''}" id="tab-multi-day">
            Multiple Days (Date Range)
          </button>
        </div>

        <!-- Single Day Input -->
        <div id="box-single-day" style="display: ${!isRange ? 'block' : 'none'};">
          <label class="form-label">Event Date *</label>
          <input type="date" class="form-input" id="ev-single-date" value="${startVal}" required>
        </div>

        <!-- Date Range Inputs -->
        <div id="box-multi-day" class="cal-form-row-2" style="display: ${isRange ? 'grid' : 'none'};">
          <div>
            <label class="form-label">Start Date *</label>
            <input type="date" class="form-input" id="ev-start-date" value="${startVal}">
          </div>
          <div>
            <label class="form-label">End Date *</label>
            <input type="date" class="form-input" id="ev-end-date" value="${endVal}">
          </div>
        </div>

        <div>
          <label class="form-label">Event / Holiday Title *</label>
          <input type="text" class="form-input" id="ev-title" placeholder="e.g. Diwali Vacation, Annual Sports Day, Term Exams" required>
        </div>

        <div class="cal-form-row-2">
          <div>
            <label class="form-label">Category / Type *</label>
            <select class="form-select" id="ev-type">
              ${EVENT_CATEGORIES.filter(c => c.id !== 'all').map(c => `
                <option value="${c.id}">${UIComponents.escapeHtml(c.name)}</option>
              `).join('')}
            </select>
          </div>
          <div>
            <label class="form-label">Target Audience</label>
            <select class="form-select" id="ev-audience">
              <option value="all">All Campus (Students, Parents, Faculty)</option>
              <option value="parents">Parents Only</option>
              <option value="students">Students Only</option>
              <option value="staff">Faculty &amp; Staff Only</option>
            </select>
          </div>
        </div>

        <!-- Time Span Configuration -->
        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 0.75rem 0.95rem;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <label style="font-size: 0.82rem; font-weight: 700; color: #334155; display: flex; align-items: center; gap: 0.5rem; cursor: pointer; margin: 0;">
              <input type="checkbox" id="ev-is-all-day" checked style="width: 16px; height: 16px; accent-color: #059669;">
              <span>All Day Off / Full Day</span>
            </label>
            <span style="font-size: 0.72rem; color: #64748B;">Uncheck for specific timings</span>
          </div>
          <div id="ev-time-box" style="display: none; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin-top: 0.5rem;">
            <div>
              <label style="font-size: 0.75rem; font-weight: 700; color: #64748B;">Start Time</label>
              <input type="time" class="form-input" id="ev-start-time" value="08:00" style="height: 36px; font-size: 0.82rem;">
            </div>
            <div>
              <label style="font-size: 0.75rem; font-weight: 700; color: #64748B;">End Time</label>
              <input type="time" class="form-input" id="ev-end-time" value="16:00" style="height: 36px; font-size: 0.82rem;">
            </div>
          </div>
        </div>

        <div>
          <label class="form-label">Description / Guidelines (Optional)</label>
          <textarea class="form-input" id="ev-desc" rows="2" placeholder="Details, circular notes, dress code, instructions..."></textarea>
        </div>

      </form>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-primary" id="btn-save-cal-event"><i data-lucide="plus-circle"></i> Add to Calendar</button>
    `;

    UIComponents.openModal({
      title: 'Schedule Institutional Event or Holiday',
      bodyHtml,
      footerHtml
    });

    let isMulti = isRange;
    const tabSingle = document.getElementById('tab-single-day');
    const tabMulti = document.getElementById('tab-multi-day');
    const boxSingle = document.getElementById('box-single-day');
    const boxMulti = document.getElementById('box-multi-day');

    tabSingle?.addEventListener('click', () => {
      isMulti = false;
      tabSingle.classList.add('active');
      tabMulti.classList.remove('active');
      boxSingle.style.display = 'block';
      boxMulti.style.display = 'none';
    });

    tabMulti?.addEventListener('click', () => {
      isMulti = true;
      tabMulti.classList.add('active');
      tabSingle.classList.remove('active');
      boxSingle.style.display = 'none';
      boxMulti.style.display = 'grid';
    });

    const isAllDayCheck = document.getElementById('ev-is-all-day');
    const timeBox = document.getElementById('ev-time-box');
    isAllDayCheck?.addEventListener('change', () => {
      timeBox.style.display = isAllDayCheck.checked ? 'none' : 'grid';
    });

    document.getElementById('btn-save-cal-event')?.addEventListener('click', async () => {
      const title = document.getElementById('ev-title').value.trim();
      if (!title) {
        UIComponents.showToast('Please enter an event or holiday title.', 'warning');
        return;
      }

      let startDate, endDate;
      if (isMulti) {
        startDate = document.getElementById('ev-start-date').value;
        endDate = document.getElementById('ev-end-date').value || startDate;
      } else {
        startDate = document.getElementById('ev-single-date').value;
        endDate = startDate;
      }

      if (!startDate) {
        UIComponents.showToast('Please choose valid dates.', 'warning');
        return;
      }

      if (endDate < startDate) {
        const tmp = startDate;
        startDate = endDate;
        endDate = tmp;
      }

      const type = document.getElementById('ev-type').value;
      const audience = document.getElementById('ev-audience').value;
      const isAllDay = isAllDayCheck.checked;
      const startTime = isAllDay ? null : document.getElementById('ev-start-time').value;
      const endTime = isAllDay ? null : document.getElementById('ev-end-time').value;
      const desc = document.getElementById('ev-desc').value.trim();

      await this._addCalendarEventRange({
        title,
        type,
        startDate,
        endDate,
        audience,
        isAllDay,
        startTime,
        endTime,
        description: desc
      });

      UIComponents.closeModal();
      UIComponents.showToast(`Added "${title}" to the academic calendar.`, 'success');
      this._rangeStart = null;
      this._rangeEnd = null;
      await this.render(this._container);
    });

    UIComponents.refreshIcons();
  }

  /**
   * Edit Event Modal
   */
  static _openEditEventModal(item) {
    const esc = (v) => UIComponents.escapeHtml(v || '');

    const bodyHtml = `
      <form id="form-edit-cal-event" style="display: flex; flex-direction: column; gap: 0.95rem;">
        <div>
          <label class="form-label">Event / Holiday Title *</label>
          <input type="text" class="form-input" id="edit-ev-title" value="${esc(item.name)}" required>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
          <div>
            <label class="form-label">Start Date *</label>
            <input type="date" class="form-input" id="edit-ev-start" value="${item.startDate}" required>
          </div>
          <div>
            <label class="form-label">End Date *</label>
            <input type="date" class="form-input" id="edit-ev-end" value="${item.endDate || item.startDate}" required>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
          <div>
            <label class="form-label">Category / Type *</label>
            <select class="form-select" id="edit-ev-type">
              ${EVENT_CATEGORIES.filter(c => c.id !== 'all').map(c => `
                <option value="${c.id}" ${item.type === c.id ? 'selected' : ''}>${esc(c.name)}</option>
              `).join('')}
            </select>
          </div>
          <div>
            <label class="form-label">Target Audience</label>
            <select class="form-select" id="edit-ev-audience">
              <option value="all" ${(item.targetAudience || 'all') === 'all' ? 'selected' : ''}>All Campus</option>
              <option value="parents" ${item.targetAudience === 'parents' ? 'selected' : ''}>Parents Only</option>
              <option value="students" ${item.targetAudience === 'students' ? 'selected' : ''}>Students Only</option>
              <option value="staff" ${item.targetAudience === 'staff' ? 'selected' : ''}>Faculty &amp; Staff Only</option>
            </select>
          </div>
        </div>

        <div>
          <label class="form-label">Description / Guidelines (Optional)</label>
          <textarea class="form-input" id="edit-ev-desc" rows="2" placeholder="Details, circular notes, instructions...">${esc(item.description || '')}</textarea>
        </div>

        <!-- Time Span Configuration -->
        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 0.75rem 0.95rem;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <label style="font-size: 0.82rem; font-weight: 700; color: #334155; display: flex; align-items: center; gap: 0.5rem; cursor: pointer; margin: 0;">
              <input type="checkbox" id="edit-ev-is-all-day" ${item.isAllDay !== false ? 'checked' : ''} style="width: 16px; height: 16px; accent-color: #059669;">
              <span>All Day Off / Full Day</span>
            </label>
            <span style="font-size: 0.72rem; color: #64748B;">Uncheck for specific timings</span>
          </div>
          <div id="edit-ev-time-box" style="display: ${item.isAllDay !== false ? 'none' : 'grid'}; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin-top: 0.5rem;">
            <div>
              <label style="font-size: 0.75rem; font-weight: 700; color: #64748B;">Start Time</label>
              <input type="time" class="form-input" id="edit-ev-start-time" value="${item.startTime || '08:00'}" style="height: 36px; font-size: 0.82rem;">
            </div>
            <div>
              <label style="font-size: 0.75rem; font-weight: 700; color: #64748B;">End Time</label>
              <input type="time" class="form-input" id="edit-ev-end-time" value="${item.endTime || '16:00'}" style="height: 36px; font-size: 0.82rem;">
            </div>
          </div>
        </div>
      </form>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-secondary" id="btn-edit-del" style="color: #EF4444;"><i data-lucide="trash-2"></i> Delete Event</button>
      <button class="btn btn-primary" id="btn-edit-save"><i data-lucide="check"></i> Save Changes</button>
    `;

    UIComponents.openModal({
      title: `Edit Event — ${item.name}`,
      bodyHtml,
      footerHtml
    });

    const isAllDayCheck = document.getElementById('edit-ev-is-all-day');
    const timeBox = document.getElementById('edit-ev-time-box');
    isAllDayCheck?.addEventListener('change', () => {
      timeBox.style.display = isAllDayCheck.checked ? 'none' : 'grid';
    });

    document.getElementById('btn-edit-del')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: 'Delete Calendar Event?',
        message: `Remove "${item.name}" from the academic calendar?`,
        confirmText: 'Delete',
        icon: 'trash-2'
      });
      if (!ok) return;
      await this._deleteEvent({ id: item.id, rangeId: item.range_id || null });
      UIComponents.closeModal();
      UIComponents.showToast('Event removed.', 'info');
      await this.render(this._container);
    });

    document.getElementById('btn-edit-save')?.addEventListener('click', async () => {
      const title = document.getElementById('edit-ev-title').value.trim();
      let startDate = document.getElementById('edit-ev-start').value;
      let endDate = document.getElementById('edit-ev-end').value || startDate;

      if (!title || !startDate) {
        UIComponents.showToast('Please provide a title and start date.', 'warning');
        return;
      }

      if (endDate < startDate) {
        const t = startDate;
        startDate = endDate;
        endDate = t;
      }

      const type = document.getElementById('edit-ev-type').value;
      const audience = document.getElementById('edit-ev-audience')?.value || 'all';
      const desc = document.getElementById('edit-ev-desc')?.value.trim() || '';
      const isAllDay = isAllDayCheck.checked;
      const startTime = isAllDay ? null : document.getElementById('edit-ev-start-time').value;
      const endTime = isAllDay ? null : document.getElementById('edit-ev-end-time').value;

      // Delete only this occurrence/range (preserving sibling events on the same day)
      await this._deleteEvent({ id: item.id, rangeId: item.range_id || null });
      await this._addCalendarEventRange({
        title,
        type,
        startDate,
        endDate,
        audience,
        isAllDay,
        startTime,
        endTime,
        description: desc
      });

      UIComponents.closeModal();
      UIComponents.showToast(`Updated "${title}".`, 'success');
      await this.render(this._container);
    });

    UIComponents.refreshIcons();
  }

  /**
   * Configure Weekly Working Days Modal (Mon-Sun toggles)
   */
  static _openWorkingDaysModal() {
    const currentDays = this._calendarStore.weekly_working_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const allDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    const bodyHtml = `
      <div style="display: flex; flex-direction: column; gap: 1rem;">
        <p style="font-size: 0.84rem; color: #64748B; margin: 0; line-height: 1.45;">
          Select which days of the week are official institutional working days. Any unselected day will automatically be treated as a weekend off.
        </p>

        <div style="display: flex; gap: 0.55rem; flex-wrap: wrap;" id="working-days-pills-box">
          ${allDays.map(d => {
            const isActive = currentDays.includes(d);
            return `
              <label class="cal-weekday-pill ${isActive ? 'active' : ''}">
                <input type="checkbox" value="${d}" ${isActive ? 'checked' : ''} style="cursor: pointer; accent-color: #059669;">
                <span>${d}</span>
              </label>
            `;
          }).join('')}
        </div>

        <div style="background: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 10px; padding: 0.75rem 0.95rem; font-size: 0.78rem; color: #065F46;">
          <strong>Tip:</strong> Selecting Mon–Sat configures a standard 6-day institutional week with Sunday off.
        </div>

        <div style="border-top: 1px solid #E2E8F0; padding-top: 0.75rem; display: flex; justify-content: space-between; align-items: center;">
          <button type="button" class="btn btn-secondary btn-xs" id="btn-restore-default-calendar" style="color: #64748B;">
            <i data-lucide="rotate-ccw"></i> Restore Default Session Events
          </button>
        </div>
      </div>
    `;

    const footerHtml = `
      <button class="btn btn-secondary" onclick="document.getElementById('global-modal-close').click()">Cancel</button>
      <button class="btn btn-primary" id="btn-save-working-days"><i data-lucide="check"></i> Save Schedule</button>
    `;

    UIComponents.openModal({
      title: 'Configure Weekly Working Days Schedule',
      bodyHtml,
      footerHtml
    });

    // Pill click highlight toggle
    document.querySelectorAll('#working-days-pills-box label.cal-weekday-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        const input = pill.querySelector('input');
        pill.classList.toggle('active', !!input?.checked);
      });
    });

    document.getElementById('btn-save-working-days')?.addEventListener('click', async () => {
      const selected = [];
      document.querySelectorAll('#working-days-pills-box input:checked').forEach(i => selected.push(i.value));

      if (selected.length === 0) {
        UIComponents.showToast('Please select at least one working day.', 'warning');
        return;
      }

      this._calendarStore.weekly_working_days = selected;
      await this._saveCalendar();

      UIComponents.closeModal();
      UIComponents.showToast('Weekly institutional working schedule updated.', 'success');
      await this.render(this._container);
    });

    document.getElementById('btn-restore-default-calendar')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: 'Restore 2027-28 Calendar?',
        message: 'Reset academic calendar to the official Thaiba Garden 2027-28 events?',
        confirmText: 'Restore Defaults',
        icon: 'rotate-ccw'
      });
      if (!ok) return;
      this._calendarStore = JSON.parse(JSON.stringify(DEFAULT_CALENDAR_STORE));
      await this._saveCalendar();
      UIComponents.closeModal();
      UIComponents.showToast('Academic calendar restored to Thaiba Garden 2027-28 defaults.', 'success');
      await this.render(this._container);
    });

    UIComponents.refreshIcons();
  }

  /**
   * Helper: returns information about today's schedule
   */
  static _getTodaySchedule() {
    const today = new Date();
    const dateStr = this._formatDate(today);
    const dayInfo = this._getCalendarDayInfo(dateStr);

    let statusHtml;
    if (dayInfo.isHoliday) {
      statusHtml = `<i data-lucide="sun" class="ui-ico"></i> Official Holiday: <strong>${UIComponents.escapeHtml(dayInfo.title || 'Campus Holiday')}</strong>`;
    } else if (dayInfo.isHostelLeave) {
      statusHtml = `<i data-lucide="door-open" class="ui-ico"></i> Scheduled Break / Recess: <strong>${UIComponents.escapeHtml(dayInfo.title || 'Campus Recess')}</strong>`;
    } else if (dayInfo.isSpecialWorking) {
      statusHtml = `<i data-lucide="zap" class="ui-ico"></i> Special Working Session: <strong>${UIComponents.escapeHtml(dayInfo.title || 'Compensatory Class')}</strong>`;
    } else if (dayInfo.isWorkingDay) {
      statusHtml = '<i data-lucide="zap" class="ui-ico"></i> Regular Academic Working Session (Classes Active)';
    } else {
      statusHtml = '<i data-lucide="calendar-off" class="ui-ico"></i> Weekend Holiday Observed';
    }

    return {
      dayNumber: today.getDate(),
      dayName: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][today.getDay()],
      monthName: MONTH_NAMES[today.getMonth()],
      year: today.getFullYear(),
      isActive: dayInfo.isWorkingDay,
      statusHtml
    };
  }

  /**
   * Computes accurate metrics for the monthly overview card
   * Correctly distinguishes official holidays from weekly weekend offs
   */
  static _computeMonthMetrics(year, month) {
    const totalDays = new Date(year, month, 0).getDate();
    let workingDays = 0;
    let holidays = 0;
    let weekendOffs = 0;
    let leaves = 0;

    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const info = this._getCalendarDayInfo(dateStr);

      if (info.isHoliday) {
        holidays++;
      } else if (info.isHostelLeave) {
        leaves++;
      } else if (info.isWeekendOff) {
        weekendOffs++;
      } else if (info.isWorkingDay) {
        workingDays++;
      } else {
        weekendOffs++;
      }
    }

    const workingPercent = Math.round((workingDays / totalDays) * 100);
    const holidayPercent = Math.round(((holidays + leaves) / totalDays) * 100);
    const weekendPercent = Math.max(0, 100 - workingPercent - holidayPercent);

    return {
      totalDays,
      workingDays,
      holidays: holidays + leaves,
      weekendOffs,
      workingPercent,
      holidayPercent,
      weekendPercent
    };
  }

  /**
   * Groups individual day events into consolidated cards for multi-day ranges (month or full year)
   */
  static _getConsolidatedEvents(year, month) {
    const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
    const matching = this._getFilteredEvents().filter(e => e.date.startsWith(monthPrefix));
    return this._consolidateEventsList(matching);
  }

  static _getConsolidatedEventsForYear(year) {
    const yearPrefix = `${year}-`;
    const matching = this._getFilteredEvents().filter(e => e.date.startsWith(yearPrefix));
    return this._consolidateEventsList(matching);
  }

  static _consolidateEventsList(matching) {
    const sorted = [...matching].sort((a, b) => a.date.localeCompare(b.date));
    const consolidated = [];
    let current = null;

    for (const ev of sorted) {
      if (!current) {
        current = {
          id: ev.id,
          name: ev.name || 'Institutional Event',
          type: ev.type || 'holiday',
          range_id: ev.range_id,
          startDate: ev.date,
          endDate: ev.date,
          allDates: [ev.date],
          allIds: [ev.id],
          start_time: ev.start_time || null,
          end_time: ev.end_time || null,
          is_all_day: ev.is_all_day !== false,
          target_audience: ev.target_audience || 'all',
          description: ev.description || ''
        };
        continue;
      }

      const sameName = (current.name || '').trim().toLowerCase() === (ev.name || '').trim().toLowerCase();
      const sameType = current.type === ev.type;
      const sameRange = !!(current.range_id && ev.range_id && current.range_id === ev.range_id);

      const prevDateObj = new Date(current.endDate + 'T00:00:00');
      prevDateObj.setDate(prevDateObj.getDate() + 1);
      const isConsecutive = this._formatDate(prevDateObj) === ev.date;

      if (sameRange || (sameName && sameType && isConsecutive)) {
        current.endDate = ev.date;
        current.allDates.push(ev.date);
        current.allIds.push(ev.id);
        if (!current.range_id && ev.range_id) current.range_id = ev.range_id;
      } else {
        consolidated.push(current);
        current = {
          id: ev.id,
          name: ev.name || 'Institutional Event',
          type: ev.type || 'holiday',
          range_id: ev.range_id,
          startDate: ev.date,
          endDate: ev.date,
          allDates: [ev.date],
          allIds: [ev.id],
          start_time: ev.start_time || null,
          end_time: ev.end_time || null,
          is_all_day: ev.is_all_day !== false,
          target_audience: ev.target_audience || 'all',
          description: ev.description || ''
        };
      }
    }

    if (current) consolidated.push(current);
    return consolidated;
  }

  /**
   * Helper: Determines day status (working day, official holiday, break, exam, weekend off)
   */
  static _getCalendarDayInfo(dateStr) {
    if (!dateStr) {
      return { isWorkingDay: false, isHoliday: false, isHostelLeave: false, isExam: false, isSpecialWorking: false, isWeekendOff: false, title: '', type: 'none' };
    }

    const events = this._calendarStore.events || [];
    const event = events.find(e => e.date === dateStr);
    const isWorking = this._isDateWorkingDay(dateStr);

    const parts = dateStr.split('-');
    let isWeeklyOff = false;
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
      isWeeklyOff = !(this._calendarStore.weekly_working_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).includes(dayName);
    }

    if (event) {
      const isHoli = event.type === 'holiday';
      const isLeave = event.type === 'hostel_leave';
      const isEx = event.type === 'exam';
      const isPtm = event.type === 'ptm';
      const isSports = event.type === 'sports';
      const isSpecial = event.type === 'working_day';

      return {
        date: dateStr,
        isWorkingDay: isWorking,
        isHoliday: isHoli,
        isHostelLeave: isLeave,
        isExam: isEx,
        isPtm,
        isSports,
        isSpecialWorking: isSpecial,
        isWeekendOff: isWeeklyOff && !isSpecial,
        title: event.name || '',
        type: event.type || 'holiday',
        start_time: event.start_time || null,
        end_time: event.end_time || null,
        is_all_day: event.is_all_day !== false,
        event
      };
    }

    return {
      date: dateStr,
      isWorkingDay: isWorking,
      isHoliday: false,
      isHostelLeave: false,
      isExam: false,
      isPtm: false,
      isSports: false,
      isSpecialWorking: false,
      isWeekendOff: isWeeklyOff,
      title: '',
      type: isWeeklyOff ? 'weekend_off' : 'working_day',
      start_time: null,
      end_time: null,
      is_all_day: true
    };
  }

  /**
   * Helper: tests if date is a working day
   */
  static _isDateWorkingDay(dateStr) {
    if (!dateStr) return false;
    const events = this._calendarStore.events || [];
    const ev = events.find(e => e.date === dateStr);

    if (ev) {
      if ((ev.type === 'holiday' || ev.type === 'hostel_leave') && ev.is_all_day !== false) {
        return false;
      }
      if (ev.type === 'working_day') {
        return true;
      }
    }

    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
      return (this._calendarStore.weekly_working_days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).includes(dayName);
    }

    return true;
  }

  /**
   * Helper: Computes role for multi-day continuous tracks ('start', 'middle', 'end', 'single', or 'none')
   */
  static _getTrackRole(dateStr, targetType) {
    const events = this._calendarStore.events || [];
    const current = events.find(e => e.date === dateStr && e.type === targetType);
    if (!current) return 'none';

    const [y, m, d] = dateStr.split('-').map(Number);
    const prevDate = this._formatDate(new Date(y, m - 1, d - 1));
    const nextDate = this._formatDate(new Date(y, m - 1, d + 1));

    const hasPrev = events.some(e => e.date === prevDate && e.type === targetType && (e.range_id === current.range_id || e.name === current.name));
    const hasNext = events.some(e => e.date === nextDate && e.type === targetType && (e.range_id === current.range_id || e.name === current.name));

    if (hasNext && !hasPrev) return 'start';
    if (hasPrev && hasNext) return 'middle';
    if (hasPrev && !hasNext) return 'end';
    return 'single';
  }

  /**
   * Helper: Computes range role for active user selection
   */
  static _getRangeRole(dateStr) {
    if (!this._rangeStart) return 'none';
    const s = this._rangeStart;
    const e = this._rangeEnd || s;

    if (s === e) {
      return dateStr === s ? 'single' : 'none';
    }

    if (dateStr === s) return 'start';
    if (dateStr === e) return 'end';
    if (dateStr > s && dateStr < e) return 'middle';
    return 'none';
  }

  static _getRangeSpanDays() {
    if (!this._rangeStart) return 1;
    const s = new Date(this._rangeStart + 'T00:00:00');
    const e = new Date((this._rangeEnd || this._rangeStart) + 'T00:00:00');
    const diffTime = Math.abs(e - s);
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }

  static _getCategoryName(id) {
    const c = EVENT_CATEGORIES.find(x => x.id === id);
    return c ? c.name : id;
  }

  /**
   * Status text helper
   */
  static _getSelectionStatusText(year, month) {
    if (this._rangeStart && this._rangeEnd) {
      return `Selected Span: ${formatDateDDMMYYYY(this._rangeStart)} to ${formatDateDDMMYYYY(this._rangeEnd)} (${this._getRangeSpanDays()} Days)`;
    }
    if (this._rangeStart) {
      return `Selected Start Date: ${formatDateDDMMYYYY(this._rangeStart)} (Click another date to complete range)`;
    }
    return `Session ${this._calendarStore.academic_year || TMS_CONFIG.academic?.currentYear || new Date().getFullYear()} • Standard academic timetable in effect`;
  }

  /**
   * Overrides or adds single day event
   */
  static async _setDayOverride(dateStr, { type, name }) {
    await this._removeDayOverride(dateStr);
    const newEv = {
      id: `cal-ovr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: dateStr,
      name,
      type,
      is_all_day: true
    };
    this._calendarStore.events.push(newEv);
    await this._saveCalendar();
  }

  /**
   * Removes override or event on a given date
   */
  static async _removeDayOverride(dateStr) {
    this._calendarStore.events = (this._calendarStore.events || []).filter(e => e.date !== dateStr);
    await this._saveCalendar();
  }

  /**
   * Adds an event spanning consecutive dates
   */
  static async _addCalendarEventRange({ title, type, startDate, endDate, audience = 'all', isAllDay = true, startTime = null, endTime = null, description = '' }) {
    const startObj = new Date(startDate + 'T00:00:00');
    const endObj = new Date(endDate + 'T00:00:00');
    const rangeId = `range-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const cur = new Date(startObj);
    while (cur <= endObj) {
      const dStr = this._formatDate(cur);
      this._calendarStore.events.push({
        id: `cal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: dStr,
        name: title,
        type,
        range_id: rangeId,
        is_all_day: isAllDay,
        start_time: startTime,
        end_time: endTime,
        target_audience: audience,
        description
      });

      cur.setDate(cur.getDate() + 1);
    }

    await this._saveCalendar();
  }

  /**
   * Deletes event or multi-day series
   */
  static async _deleteEvent({ id, rangeId, allDates }) {
    const deleted = [];
    if (!Array.isArray(this._calendarStore.deleted_seed_ids)) this._calendarStore.deleted_seed_ids = [];
    const rememberSeed = (ev) => {
      if (ev?.id) deleted.push(String(ev.id));
      if (ev?.id && String(ev.id).startsWith('tgcis-2027-') && !this._calendarStore.deleted_seed_ids.includes(ev.id)) {
        this._calendarStore.deleted_seed_ids.push(ev.id);
      }
    };
    if (rangeId) {
      this._calendarStore.events = (this._calendarStore.events || []).filter(e => {
        if (e.range_id === rangeId) { rememberSeed(e); return false; }
        return true;
      });
    } else if (allDates) {
      const datesArr = Array.isArray(allDates) ? allDates : allDates.split(',').filter(Boolean);
      this._calendarStore.events = (this._calendarStore.events || []).filter(e => {
        if (datesArr.includes(e.date)) { rememberSeed(e); return false; }
        return true;
      });
    } else if (id) {
      this._calendarStore.events = (this._calendarStore.events || []).filter(e => {
        if (String(e.id) === String(id)) { rememberSeed(e); return false; }
        return true;
      });
    }
    await this._saveCalendar();
    for (const delId of deleted) {
      try { await dbService.delete('calendar_events', delId); } catch (_) {}
    }
  }

  /**
   * Loads calendar data from localStorage, seeds Thaiba Garden 2027-28 defaults, and syncs with Supabase
   */
  static async _loadCalendar() {
    try {
      const cached = localStorage.getItem('tps_academic_calendar');
      if (cached) {
        this._calendarStore = JSON.parse(cached);
      }
    } catch (e) {
      console.warn('Failed parsing cached academic calendar:', e);
    }

    if (!this._calendarStore || !Array.isArray(this._calendarStore.events)) {
      this._calendarStore = JSON.parse(JSON.stringify(DEFAULT_CALENDAR_STORE));
    }

    // One-time non-destructive merge of the official 2027-28 PDF seed events
    const deletedSeed = new Set(Array.isArray(this._calendarStore.deleted_seed_ids) ? this._calendarStore.deleted_seed_ids : []);
    if (this._calendarStore.seed_version !== CALENDAR_SEED_VERSION || this._calendarStore.events.length === 0) {
      let added = 0;
      TGCIS_2027_SEED_EVENTS.forEach(ev => {
        if (deletedSeed.has(ev.id)) return;
        const exists = this._calendarStore.events.some(x => x.id === ev.id || (x.date === ev.date && String(x.name || '').toLowerCase() === ev.name.toLowerCase()));
        if (!exists) {
          this._calendarStore.events.push({ ...ev });
          added++;
        }
      });
      this._calendarStore.academic_year = '2027-28';
      this._calendarStore.seed_version = CALENDAR_SEED_VERSION;
      if (added > 0 || !localStorage.getItem('tps_academic_calendar')) {
        try { localStorage.setItem('tps_academic_calendar', JSON.stringify(this._calendarStore)); } catch (_) {}
      }
    }

    // Try fetching from database if available
    try {
      const dbEvents = await dbService.select('calendar_events');
      if (Array.isArray(dbEvents) && dbEvents.length > 0) {
        dbEvents.forEach(dbEv => {
          const sRaw = dbEv.start_date || dbEv.date;
          if (!sRaw) return;
          const s = String(sRaw).slice(0, 10);
          const nm = dbEv.title || dbEv.name || 'Event';
          const exists = this._calendarStore.events.some(x => x.id === dbEv.id || (x.date === s && String(x.name || '').toLowerCase() === nm.toLowerCase()));
          if (!exists) {
            this._calendarStore.events.push({
              id: dbEv.id || `db-${Date.now()}`,
              date: s,
              name: nm,
              type: dbEv.category || dbEv.type || 'holiday',
              is_all_day: dbEv.is_all_day !== false,
              start_time: dbEv.start_time || null,
              end_time: dbEv.end_time || null,
              description: dbEv.description || ''
            });
          }
        });
      }
    } catch (err) {
      // Offline or table not present; proceed with local store
    }
  }

  /**
   * Saves calendar to localStorage and database
   */
  static async _saveCalendar() {
    try {
      localStorage.setItem('tps_academic_calendar', JSON.stringify(this._calendarStore));
    } catch (e) {
      console.error('Failed saving to localStorage:', e);
    }

    try {
      if (auditService && typeof auditService.log === 'function') {
        auditService.log('UPDATE_ACADEMIC_CALENDAR', 'calendar', 'cal', 'Updated institutional calendar schedule');
      }
    } catch (e) {
      // audit log failure is non-fatal
    }
  }

  /**
   * Helper: formats Date into YYYY-MM-DD
   */
  static _formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /**
   * Returns next N upcoming events starting from today (or earliest upcoming in store)
   */
  static _getUpcomingEvents(limit = 4) {
    const todayStr = this._formatDate(new Date());
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
    const sorted = [...this._getFilteredEvents()].sort((a, b) => a.date.localeCompare(b.date));
    const future = sorted.filter(e => e.date >= todayStr);
    const list = (future.length ? future : sorted).slice(0, limit);
    return list.map(ev => {
      const evMs = new Date(`${ev.date}T00:00:00`).getTime();
      const diffDays = isNaN(evMs) ? 0 : Math.round((evMs - todayMs) / 86400000);
      const countdownLabel = diffDays === 0 ? 'Today' : diffDays === 1 ? 'Tomorrow' : diffDays > 1 ? `In ${diffDays}d` : `${Math.abs(diffDays)}d ago`;
      return { ...ev, diffDays, countdownLabel };
    });
  }

  /**
   * Compact Selected Day Agenda Strip displayed right beneath the Month Grid
   */
  static _renderSelectedDayPanel(dateStr) {
    if (!dateStr) return '';
    const esc = (v) => UIComponents.escapeHtml(v || '');
    const dayInfo = this._getCalendarDayInfo(dateStr);
    const dayEvents = (this._calendarStore.events || []).filter(e => e.date === dateStr);
    const dObj = new Date(`${dateStr}T00:00:00`);
    const dayName = isNaN(dObj.getTime()) ? '' : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dObj.getDay()];
    const statusText = dayInfo.isHoliday ? 'Official Holiday' : dayInfo.isHostelLeave ? 'Hostel Break' : dayInfo.isWorkingDay ? 'Working Day' : 'Weekend Off';
    const statusTone = dayInfo.isHoliday ? 'is-holiday' : dayInfo.isHostelLeave ? 'is-break' : dayInfo.isWorkingDay ? 'is-work' : 'is-off';

    return `
      <div class="cal-dp-hdr">
        <div class="cal-dp-title-wrap">
          <div class="cal-dp-date">${esc(dayName)}, ${formatDateDDMMYYYY(dateStr)}</div>
          <span class="cal-dp-status ${statusTone}">${statusText}</span>
        </div>
        <div class="cal-dp-actions">
          <button type="button" class="btn btn-secondary btn-xs" id="btn-dp-manage"><i data-lucide="sliders-horizontal"></i> Manage</button>
          <button type="button" class="btn btn-primary btn-xs" id="btn-dp-add-ev"><i data-lucide="plus"></i> Add</button>
        </div>
      </div>
      ${dayEvents.length > 0 ? `
        <div class="cal-dp-events">
          ${dayEvents.map(ev => {
            const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
            return `
              <div class="cal-dp-ev-item" style="border-left-color:${cat.color};">
                <div class="cal-dp-ev-main">
                  <div class="cal-dp-ev-name">${esc(ev.name)}</div>
                  <div class="cal-dp-ev-meta">
                    <span style="color:${cat.color}; font-weight:800;">${esc(cat.name)}</span>
                    ${!ev.is_all_day && ev.start_time && ev.end_time ? ` • ${formatTime12h(ev.start_time)} – ${formatTime12h(ev.end_time)}` : ' • Full Day'}
                  </div>
                </div>
                <button type="button" class="btn btn-secondary btn-xs btn-dp-edit-ev" data-ev-id="${esc(ev.id)}" title="Edit"><i data-lucide="edit-2"></i></button>
              </div>
            `;
          }).join('')}
        </div>
      ` : `<div class="cal-dp-empty">No special events scheduled on ${formatDateDDMMYYYY(dateStr)}.</div>`}
    `;
  }

  /**
   * Exports filtered calendar events to CSV / Excel
   */
  static exportCsvCalendar() {
    const sorted = [...this._getFilteredEvents()].sort((a, b) => a.date.localeCompare(b.date));
    if (!sorted.length) {
      UIComponents.showToast('No events match the current filter to export.', 'warning');
      return;
    }
    const header = ['Date', 'Event Title', 'Category', 'All Day', 'Start Time', 'End Time', 'Audience', 'Description'];
    const rows = sorted.map(ev => [
      formatDateDDMMYYYY(ev.date),
      ev.name || '',
      this._getCategoryName(ev.type),
      ev.is_all_day !== false ? 'Yes' : 'No',
      ev.start_time ? formatTime12h(ev.start_time) : '',
      ev.end_time ? formatTime12h(ev.end_time) : '',
      ev.target_audience || 'all',
      ev.description || ''
    ]);
    const session = (this._calendarStore.academic_year || String(new Date().getFullYear())).replace(/\s+/g, '_');
    downloadCsv(`TGCIS_Academic_Calendar_${session}.csv`, [header, ...rows]);
    UIComponents.showToast(`Exported ${sorted.length} event(s) to CSV.`, 'success');
  }

  /**
   * Generates and downloads RFC 5545 iCalendar (.ics) file with exclusive DTEND
   */
  static exportIcsCalendar() {
    const events = this._calendarStore.events || [];
    const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    const nextDayCompact = (ymd) => {
      const [y, m, d] = ymd.split('-').map(Number);
      const dt = new Date(y, m - 1, d + 1);
      return `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`;
    };
    let ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Thaiba Garden College of Integrated Studies//Academic Calendar//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:TGCIS Academic Calendar',
      'X-WR-TIMEZONE:Asia/Kolkata'
    ];

    events.forEach(ev => {
      const raw = String(ev.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return;
      const dtStart = raw.replace(/-/g, '');
      const dtEnd = nextDayCompact(raw);

      ics.push(
        'BEGIN:VEVENT',
        `UID:${ev.id}@tgcis.clubad.space`,
        `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
        `DTSTART;VALUE=DATE:${dtStart}`,
        `DTEND;VALUE=DATE:${dtEnd}`,
        `SUMMARY:${icsEsc(ev.name || 'School Event')}`,
        `CATEGORIES:${icsEsc(this._getCategoryName(ev.type))}`,
        `DESCRIPTION:${icsEsc(ev.description || ev.name || '')}`,
        'LOCATION:Thaiba Garden College of Integrated Studies',
        'STATUS:CONFIRMED',
        'END:VEVENT'
      );
    });

    ics.push('END:VCALENDAR');

    const blob = new Blob([ics.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `TGCIS_Academic_Calendar_${(this._calendarStore.academic_year || String(TMS_CONFIG.academic?.currentYear || new Date().getFullYear())).replace(/\s+/g, '_')}.ics`;
    link.click();
    URL.revokeObjectURL(link.href);

    UIComponents.showToast('Calendar exported (.ics)! Open the file to add to Google/Apple Calendar.', 'success');
  }

  /**
   * Official Printable Academic Calendar (A4 PDF) with mobile-friendly card preview & month-grouped structure
   */
  static openPrintCalendarModal() {
    const esc = (v) => UIComponents.escapeHtml(v || '');
    const year = (this._currentDate || new Date()).getFullYear();
    const month = (this._currentDate || new Date()).getMonth() + 1;
    const monthName = MONTH_NAMES[month - 1];
    const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
    const session = String(this._calendarStore.academic_year || TMS_CONFIG.academic?.currentYear || year);
    const allSorted = [...(this._calendarStore.events || [])].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const monthSorted = allSorted.filter(e => String(e.date || '').startsWith(monthPrefix));
    const filteredSorted = [...this._getFilteredEvents()].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const hasFilter = this._selectedCategory !== 'all' || Boolean((this._searchQuery || '').trim());
    let scope = hasFilter ? 'filtered' : 'year';

    const getList = (s) => (s === 'month' ? monthSorted : s === 'filtered' ? filteredSorted : allSorted);
    const getDayShort = (ymd) => {
      const d = new Date(`${String(ymd || '').slice(0, 10)}T00:00:00`);
      return isNaN(d.getTime()) ? '' : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    };
    const groupByMonth = (list) => {
      const map = new Map();
      list.forEach(ev => {
        const key = String(ev.date || '').slice(0, 7) || 'other';
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(ev);
      });
      return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    };
    const monthLabel = (ym) => {
      const [yStr, mStr] = String(ym || '').split('-');
      const mIdx = parseInt(mStr, 10) - 1;
      return (mIdx >= 0 && mIdx < 12) ? `${MONTH_NAMES[mIdx]} ${yStr}` : ym;
    };
    const summarize = (list) => {
      const c = { total: list.length, holiday: 0, islamic: 0, hijri_month: 0, observance: 0, other: 0 };
      list.forEach(e => {
        if (e.type === 'holiday') c.holiday++;
        else if (e.type === 'islamic') c.islamic++;
        else if (e.type === 'hijri_month') c.hijri_month++;
        else if (e.type === 'observance') c.observance++;
        else c.other++;
      });
      return c;
    };

    const buildPdfHtml = (list, sc) => {
      const sum = summarize(list);
      const groups = groupByMonth(list);
      const titleText = sc === 'month'
        ? `Academic Calendar — ${monthName} ${year}`
        : sc === 'filtered'
          ? `Academic Calendar — Filtered View (${session})`
          : `Annual Academic & Event Calendar — Session ${session}`;
      const subText = sc === 'month'
        ? `Monthly schedule for ${monthName} ${year} • ${sum.total} scheduled event(s)`
        : sc === 'filtered'
          ? `${this._selectedCategory !== 'all' ? `Category: ${this._getCategoryName(this._selectedCategory)}` : 'All Categories'}${this._searchQuery ? ` • Search: "${this._searchQuery}"` : ''} • ${sum.total} event(s)`
          : `Official institutional schedule covering ${groups.length} month(s) • ${sum.total} scheduled event(s)`;
      const refCode = `CAL-${session.replace(/\s+/g, '')}-${sc.toUpperCase()}`;

      const legendCats = EVENT_CATEGORIES.filter(c => c.id !== 'all' && list.some(e => e.type === c.id));

      return `
        <div style="font-family:'Anek Malayalam',system-ui,sans-serif; color:#0f172a; position:relative; padding:4px 2px;">
          ${renderPdfWatermarkImg()}
          ${renderPdfBrandHeader({
            badge: 'Academic Operations',
            refNo: refCode,
            date: formatDateDDMMYYYY(new Date()),
            docTitle: titleText,
            docSubtitle: subText
          })}

          <!-- Summary KPI Strip -->
          <div style="position:relative; z-index:1; display:table; width:100%; table-layout:fixed; border-collapse:separate; border-spacing:6px 0; margin:10px -6px 10px;">
            ${[
              { lbl: 'Total Events', val: sum.total, bg: '#eef5fa', bd: '#bfdbfe', col: '#1A659F' },
              { lbl: 'Official Holidays', val: sum.holiday, bg: '#fffbeb', bd: '#fde68a', col: '#b45309' },
              { lbl: 'Islamic / Scholarly', val: sum.islamic, bg: '#ecfdf5', bd: '#a7f3d0', col: '#047857' },
              { lbl: 'Hijri Months', val: sum.hijri_month, bg: '#f0f9ff', bd: '#bae6fd', col: '#0369a1' },
              { lbl: 'Observances', val: sum.observance, bg: '#f8fafc', bd: '#cbd5e1', col: '#334155' }
            ].map(k => `
              <div style="display:table-cell; background:${k.bg}; border:1px solid ${k.bd}; border-radius:7px; padding:6px 8px; text-align:center;">
                <div style="font-size:15px; font-weight:800; color:${k.col}; line-height:1.1;">${k.val}</div>
                <div style="font-size:8.5px; font-weight:700; color:#475569; text-transform:uppercase; letter-spacing:0.03em; margin-top:2px;">${k.lbl}</div>
              </div>
            `).join('')}
          </div>

          ${legendCats.length ? `
            <div style="position:relative; z-index:1; display:flex; flex-wrap:wrap; gap:6px 12px; align-items:center; padding:6px 10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; margin-bottom:12px; font-size:9px; font-weight:700; color:#334155;">
              ${legendCats.map(cat => `<span style="display:inline-flex; align-items:center; gap:4px;"><i style="display:inline-block; width:7px; height:7px; border-radius:50%; background:${cat.color};"></i>${esc(cat.name)}</span>`).join('')}
            </div>
          ` : ''}

          <!-- Month-by-Month Structured Sections -->
          ${groups.map(([ym, evs]) => `
            <div style="position:relative; z-index:1; margin-bottom:12px;">
              <div style="background:#0B2239; color:#ffffff; padding:5px 10px; border-radius:6px 6px 0 0; display:flex; justify-content:space-between; align-items:center; break-after:avoid; page-break-after:avoid;">
                <span style="font-size:10.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.05em;">${esc(monthLabel(ym))}</span>
                <span style="font-size:9px; font-weight:700; background:rgba(56,189,248,0.22); color:#bae6fd; padding:1px 7px; border-radius:999px;">${evs.length} event${evs.length === 1 ? '' : 's'}</span>
              </div>
              <table style="width:100%; border-collapse:collapse; font-size:9.5px; border:1px solid #cbd5e1; border-top:none;">
                <thead>
                  <tr style="background:#eef5fa; color:#0f172a; text-align:left;">
                    <th style="width:14%; padding:5px 8px; border:1px solid #cbd5e1; font-size:8.5px; text-transform:uppercase;">Date</th>
                    <th style="width:8%; padding:5px 6px; border:1px solid #cbd5e1; font-size:8.5px; text-transform:uppercase; text-align:center;">Day</th>
                    <th style="width:45%; padding:5px 8px; border:1px solid #cbd5e1; font-size:8.5px; text-transform:uppercase;">Event, Observance &amp; Notes</th>
                    <th style="width:21%; padding:5px 8px; border:1px solid #cbd5e1; font-size:8.5px; text-transform:uppercase;">Category</th>
                    <th style="width:12%; padding:5px 6px; border:1px solid #cbd5e1; font-size:8.5px; text-transform:uppercase; text-align:center;">Audience</th>
                  </tr>
                </thead>
                <tbody>
                  ${evs.map((ev, idx) => {
                    const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
                    const bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
                    const timeStr = (!ev.is_all_day && ev.start_time && ev.end_time) ? `${formatTime12h(ev.start_time)} – ${formatTime12h(ev.end_time)}` : '';
                    return `
                      <tr style="background:${bg}; break-inside:avoid; page-break-inside:avoid;">
                        <td style="padding:5px 8px; border:1px solid #cbd5e1; font-weight:700; white-space:nowrap; font-variant-numeric:tabular-nums;">${esc(formatDateDDMMYYYY(ev.date))}</td>
                        <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; font-weight:700; color:${getDayShort(ev.date) === 'Sun' ? '#dc2626' : '#475569'};">${esc(getDayShort(ev.date))}</td>
                        <td style="padding:5px 8px; border:1px solid #cbd5e1;">
                          <div style="font-weight:800; color:#0f172a; line-height:1.25;">${esc(ev.name)}</div>
                          ${(ev.description || timeStr) ? `<div style="font-size:8.2px; color:#64748b; margin-top:1px; line-height:1.3;">${timeStr ? `<strong>${esc(timeStr)}</strong>${ev.description ? ' • ' : ''}` : ''}${esc(ev.description || '')}</div>` : ''}
                        </td>
                        <td style="padding:5px 8px; border:1px solid #cbd5e1;">
                          <span style="display:inline-block; background:${cat.trackColor || '#f1f5f9'}; color:${cat.color}; border:1px solid ${cat.color}40; font-size:8.2px; font-weight:800; padding:1.5px 6px; border-radius:999px; white-space:nowrap;">${esc(cat.name)}</span>
                        </td>
                        <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; text-transform:capitalize; font-size:8.6px; color:#334155;">${esc(ev.target_audience || 'All')}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `).join('') || `<div style="padding:24px; text-align:center; color:#64748b; border:1px dashed #cbd5e1; border-radius:8px;">No events scheduled in this scope.</div>`}

          <!-- Official Signatories -->
          <div style="position:relative; z-index:1; display:table; width:100%; margin-top:26px; font-size:9.5px; text-align:center; break-inside:avoid; page-break-inside:avoid;">
            <div style="display:table-cell; width:40%; vertical-align:bottom; padding:0 16px;">
              <div style="border-bottom:1.2px solid #0f172a; height:32px; margin-bottom:4px;"></div>
              <strong>Academic Committee Secretary</strong>
            </div>
            <div style="display:table-cell; width:20%;"></div>
            <div style="display:table-cell; width:40%; vertical-align:bottom; padding:0 16px;">
              ${renderPrincipalSignImg(38, 'center')}
              <div style="border-bottom:1.2px solid #0f172a; margin-bottom:4px;"></div>
              <strong>Principal (Official Seal)</strong>
            </div>
          </div>

          ${renderPdfMiniFooter({ refNo: refCode, note: `${esc(TMS_CONFIG?.institution?.name || 'Thaiba Garden College of Integrated Studies')} • Generated ${formatDateDDMMYYYY(new Date())} • Session ${esc(session)}`, marginTop: '14px' })}
        </div>
      `;
    };

    const buildPreviewHtml = (list) => {
      const sum = summarize(list);
      const groups = groupByMonth(list);
      return `
        <div class="cal-pv-summary">
          <div class="cal-pv-kpi is-blue"><b>${sum.total}</b><span>Total</span></div>
          <div class="cal-pv-kpi is-amber"><b>${sum.holiday}</b><span>Holidays</span></div>
          <div class="cal-pv-kpi is-green"><b>${sum.islamic}</b><span>Islamic</span></div>
          <div class="cal-pv-kpi is-sky"><b>${sum.hijri_month}</b><span>Hijri</span></div>
          <div class="cal-pv-kpi is-slate"><b>${sum.observance}</b><span>Observances</span></div>
        </div>
        <div class="cal-pv-groups">
          ${groups.map(([ym, evs]) => `
            <div class="cal-pv-month">
              <div class="cal-pv-month-hdr">
                <span>${esc(monthLabel(ym))}</span>
                <span class="cal-pv-month-cnt">${evs.length}</span>
              </div>
              <!-- Desktop Table -->
              <div class="cal-pv-table-wrap">
                <table class="cal-pv-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Day</th>
                      <th>Event &amp; Notes</th>
                      <th>Category</th>
                      <th>Audience</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${evs.map(ev => {
                      const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
                      return `
                        <tr>
                          <td class="is-date">${esc(formatDateDDMMYYYY(ev.date))}</td>
                          <td class="is-day ${getDayShort(ev.date) === 'Sun' ? 'is-sun' : ''}">${esc(getDayShort(ev.date))}</td>
                          <td>
                            <div class="cal-pv-ev-name">${esc(ev.name)}</div>
                            ${ev.description ? `<div class="cal-pv-ev-desc">${esc(ev.description)}</div>` : ''}
                          </td>
                          <td><span class="cal-pv-cat-pill" style="background:${cat.trackColor || '#f1f5f9'}; color:${cat.color}; border-color:${cat.color}40;">${esc(cat.name)}</span></td>
                          <td class="is-aud">${esc(ev.target_audience || 'All')}</td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
              <!-- Mobile Stacked Cards (Zero Horizontal Overflow) -->
              <div class="cal-pv-cards">
                ${evs.map(ev => {
                  const cat = EVENT_CATEGORIES.find(c => c.id === ev.type) || EVENT_CATEGORIES[1];
                  const d = new Date(`${String(ev.date).slice(0, 10)}T00:00:00`);
                  const dayNum = isNaN(d.getTime()) ? '' : String(d.getDate()).padStart(2, '0');
                  return `
                    <div class="cal-pv-card" style="border-left-color:${cat.color};">
                      <div class="cal-pv-card-date" style="color:${cat.color}; background:${cat.trackColor || '#f1f5f9'};">
                        <b>${dayNum}</b>
                        <span>${esc(getDayShort(ev.date))}</span>
                      </div>
                      <div class="cal-pv-card-body">
                        <div class="cal-pv-ev-name">${esc(ev.name)}</div>
                        <div class="cal-pv-card-meta">
                          <span class="cal-pv-cat-pill" style="background:${cat.trackColor || '#f1f5f9'}; color:${cat.color}; border-color:${cat.color}40;">${esc(cat.name)}</span>
                          <span>${esc(formatDateDDMMYYYY(ev.date))}</span>
                        </div>
                        ${ev.description ? `<div class="cal-pv-ev-desc">${esc(ev.description)}</div>` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `).join('') || `<div class="cal-inspect-empty-ev">No events scheduled in this scope.</div>`}
        </div>
      `;
    };

    const bodyHtml = `
      <div class="cal-print-modal-wrap">
        <div class="cal-print-scope-bar">
          <button type="button" class="cal-pv-scope-btn ${scope === 'year' ? 'active' : ''}" data-pv-scope="year">Full Session (${allSorted.length})</button>
          <button type="button" class="cal-pv-scope-btn ${scope === 'month' ? 'active' : ''}" data-pv-scope="month">${monthName} (${monthSorted.length})</button>
          ${hasFilter ? `<button type="button" class="cal-pv-scope-btn ${scope === 'filtered' ? 'active' : ''}" data-pv-scope="filtered">Filtered (${filteredSorted.length})</button>` : ''}
        </div>
        <div id="cal-pv-content">${buildPreviewHtml(getList(scope))}</div>
      </div>
    `;

    UIComponents.openModal({
      title: 'Academic Calendar PDF Export (A4)',
      size: 'xl',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Close</button>
        <button type="button" class="btn btn-primary" id="btn-cal-export-pdf" style="background:linear-gradient(135deg,#1A659F 0%,#0F4C7A 100%); border:none;"><i data-lucide="file-down"></i> Download / Print A4 PDF</button>
      `
    });

    document.querySelectorAll('[data-pv-scope]').forEach(btn => {
      btn.addEventListener('click', () => {
        scope = btn.getAttribute('data-pv-scope') || 'year';
        document.querySelectorAll('[data-pv-scope]').forEach(b => b.classList.toggle('active', b === btn));
        const content = document.getElementById('cal-pv-content');
        if (content) content.innerHTML = buildPreviewHtml(getList(scope));
      });
    });

    document.getElementById('btn-cal-export-pdf')?.addEventListener('click', () => {
      const list = getList(scope);
      const label = scope === 'month' ? `${monthName}_${year}` : scope === 'filtered' ? `Filtered_${session}` : `Session_${session}`;
      exportPdf(`Academic Calendar — ${label.replace(/_/g, ' ')}`, buildPdfHtml(list, scope), {
        filename: `TGCIS_Academic_Calendar_${label.replace(/\s+/g, '_')}`,
        category: 'CAL',
        showHeader: false,
        showFooter: false
      });
    });

    UIComponents.refreshIcons();
  }
}

export default CalendarModule;
