/**
 * THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — School Analytics & All Reports Center
 * Generates downloadable CSV & printable PDF reports across every ERP module,
 * including the Live Master Examination Timetable Matrix and Permanent Reg No. Notice Board.
 */

import { TMS_CONFIG, formatDateDDMMYYYY, formatTime12h } from './config.js';
import { dbService } from './supabase-client.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { downloadCsv, exportPdf } from './export-utils.js';
import { ExamLogisticsModule } from './exam-logistics-module.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

function getDayName(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { weekday: 'short' });
}

function fmtRange(start, end) {
  const s = start ? formatTime12h(start) : '';
  const e = end ? formatTime12h(end) : '';
  return s && e ? `${s} – ${e}` : (s || e || '—');
}

export class ReportsModule {
  static _ttStreamFilter = 'all';

  static async render(container) {
    const [rawStudents, rawStaff, rawInvoices, rawDorms, rawSickLogs, rawHalls, rawTimetable, rawInvig, rawArrangements, rawAssess, rawAtt, rawAudit, rawProfiles, rawPocketTxs] = await Promise.all([
      dbService.select('students').catch(() => []),
      dbService.select('staff_directory').catch(() => []),
      dbService.select('invoices').catch(() => []),
      dbService.select('dormitories').catch(() => []),
      dbService.select('student_sick_logs').catch(() => []),
      dbService.select('exam_halls').catch(() => []),
      dbService.select('exam_timetable').catch(() => []),
      dbService.select('exam_invigilators').catch(() => []),
      dbService.select('exam_day_arrangements').catch(() => []),
      dbService.select('exam_assessments').catch(() => []),
      dbService.select('attendance_records').catch(() => []),
      dbService.select('audit_logs').catch(() => []),
      dbService.select('profiles').catch(() => []),
      dbService.select('pocket_money_transactions').catch(() => [])
    ]);

    const students = institutionService.filterByActiveSchool(rawStudents || []);
    const invoices = institutionService.filterByActiveSchool(rawInvoices || []);
    const activeSid = institutionService.getActiveSchoolId();
    const matchSchool = (r) => !activeSid || activeSid === 'all' || !r?.schoolId || r.schoolId === activeSid;

    const staff = rawStaff || [];
    const dorms = rawDorms || [];
    const sickLogs = rawSickLogs || [];
    const halls = (rawHalls || []).filter(matchSchool);
    const timetable = (rawTimetable || []).filter(matchSchool).sort((a, b) => `${a.examDate || ''} ${a.startTime || ''}`.localeCompare(`${b.examDate || ''} ${b.startTime || ''}`));
    const invig = (rawInvig || []).filter(matchSchool);
    const arrangements = (rawArrangements || []).filter(matchSchool);
    const assessments = rawAssess || [];
    const attendance = rawAtt || [];
    const auditLogs = rawAudit || [];
    const profiles = rawProfiles || [];
    const pocketTxs = rawPocketTxs || [];

    const totalBilled = invoices.reduce((sum, inv) => sum + Number(inv.amount || 0), 0);
    const totalCollected = invoices.reduce((sum, inv) => sum + Number(inv.paid || 0), 0);
    const totalOutstanding = invoices.reduce((sum, inv) => sum + Number(inv.balance || 0), 0);
    const sickCount = students.filter((s) => Boolean(s.isSick)).length;
    const ratioValue = staff.length ? `${Math.round(students.length / staff.length)} : 1` : '—';
    const clearanceValue = totalBilled > 0 ? `${((totalCollected / totalBilled) * 100).toFixed(1)}%` : '—';

    // Real Level breakdown (Level 1-8)
    const levelCounts = new Map();
    students.forEach((s) => {
      const k = s.level || 'Unassigned Level';
      levelCounts.set(k, (levelCounts.get(k) || 0) + 1);
    });
    const levelLabels = Array.from(levelCounts.keys()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const levelValues = levelLabels.map((k) => levelCounts.get(k));

    // Build Live Master Examination Timetable Matrix
    const sf = this._ttStreamFilter || 'all';
    const filteredTimetable = sf === 'all' ? timetable : timetable.filter((t) => (t.examStream || 'School Exam') === sf);
    const ttMatrix = ExamLogisticsModule.buildMasterTimetableMatrix(filteredTimetable);
    const todayIso = new Date().toISOString().slice(0, 10);
    const ttTerms = Array.from(new Set(filteredTimetable.map((t) => t.term).filter(Boolean)));
    const ttActiveLabel = ttTerms.length === 1 ? ttTerms[0] : 'All Scheduled Exams';

    const catalog = [
      { key: 'exam-timetable', title: 'Master Examination Timetable', category: 'Exams', count: `${ttMatrix.uniqueDates.length} days · ${timetable.length} papers`, icon: 'calendar-clock', color: 'blue', desc: 'A4 Landscape matrix covering all levels, dates (DD/MM/YYYY), 12h timings, Quran Oral badge & signatures.' },
      { key: 'regno-notice', title: 'Permanent Reg No. (Notice Board)', category: 'Students & Exams', count: `${students.length} students`, icon: 'hash', color: 'blue', desc: 'All-seasons permanent Register Number (CIS26XXXX) list ready to stick on campus notice boards.' },
      { key: 'students', title: 'Student Master Roster', category: 'Students', count: `${students.length} students`, icon: 'graduation-cap', color: 'blue', desc: 'Complete directory with Level (1–8), School Class, DOB, guardian, phone, hostel & sick status.' },
      { key: 'dormitories', title: 'Dormitories & Bed Allocation', category: 'Hostel', count: `${dorms.length} rooms`, icon: 'bed-double', color: 'purple', desc: 'Room-wise bed capacity, occupied seats, seat numbers, and unassigned students list.' },
      { key: 'sickbay', title: 'Sickbay & Student Health Report', category: 'Health', count: `${sickCount} active / ${sickLogs.length} logs`, icon: 'heart-pulse', color: 'rose', desc: 'Currently sick students, reasons, care notes, recovery timestamps & emergency contacts.' },
      { key: 'exam-seating', title: 'Exam Hall Seating & Door Chart', category: 'Exams', count: `${halls.length} halls`, icon: 'layout-grid', color: 'emerald', desc: 'Bench-by-bench student seating assignments across all exam halls for door posting.' },
      { key: 'exam-invigilators', title: 'Invigilator Duty Roster', category: 'Exams', count: `${invig.length} duties`, icon: 'user-check', color: 'amber', desc: 'Assigned faculty & guest invigilators, halls, subjects, dates, timings, and roles.' },
      { key: 'exam-results', title: 'Exam Marks & Results Ledger', category: 'Exams', count: `${assessments.length} records`, icon: 'award', color: 'purple', desc: 'Subject scores, percentages, grades, pass/remedial breakdown across assessments.' },
      { key: 'attendance', title: 'Attendance Register Summary', category: 'Attendance', count: `${attendance.length} logs`, icon: 'clipboard-check', color: 'emerald', desc: 'Timestamped attendance records, methods, sessions, and marked-by staff.' },
      { key: 'finance', title: 'Fee Collection & Defaulters', category: 'Finance', count: `${invoices.length} invoices`, icon: 'indian-rupee', color: 'amber', desc: 'Invoice-level billed amount, paid amount, pending balance & term breakdown.' },
      { key: 'pocket-money', title: 'Pocket Money Ledger & Balances', category: 'Student Welfare', count: `${pocketTxs.length} entries`, icon: 'wallet', color: 'emerald', desc: 'Student trust deposits & need payouts (separate from School Fees & Finance).' },
      { key: 'staff', title: 'Staff & HR Directory', category: 'HR', count: `${staff.length} staff`, icon: 'users', color: 'blue', desc: 'Faculty & non-teaching directory with designations, departments & contacts.' },
      { key: 'audit-logs', title: 'Activity, Presence & Audit Logs', category: 'Security', count: `${auditLogs.length} logs`, icon: 'shield-check', color: 'rose', desc: 'System audit actions, user presence snapshot (`last_seen_at`), and security trail.' }
    ];

    container.innerHTML = `
      <div class="tms-content-wrapper">
        ${UIComponents.renderPageHeader({
          title: 'School Analytics & All Reports',
          subtitle: 'Live operational intelligence and one-click CSV / PDF report generator covering every module in the ERP.',
          breadcrumbs: [{ label: 'Analytics & Reports' }],
          badge: `${catalog.length} Reports Ready`,
          actionsHtml: `
            <button class="btn btn-secondary" id="btn-reports-regno-board"><i data-lucide="hash"></i> Reg No. Notice Board</button>
            <button class="btn btn-secondary" id="btn-export-reports-csv"><i data-lucide="file-spreadsheet"></i> Finance CSV</button>
            <button class="btn btn-primary" id="btn-print-executive-brief"><i data-lucide="printer"></i> Print Executive Brief</button>
          `
        })}

        <div class="kpi-grid" style="margin-bottom:22px;">
          ${UIComponents.renderKpiCard({ title: 'Active Students', value: students.length, icon: 'graduation-cap', color: 'blue', subtitle: `${sickCount} currently in sickbay` })}
          ${UIComponents.renderKpiCard({ title: 'Student-Teacher Ratio', value: ratioValue, icon: 'users', color: 'emerald', subtitle: `${staff.length} staff recorded` })}
          ${UIComponents.renderKpiCard({ title: 'Fee Clearance', value: clearanceValue, icon: 'credit-card', color: 'amber', subtitle: `₹${totalCollected.toLocaleString('en-IN')} collected` })}
          ${UIComponents.renderKpiCard({ title: 'Exam Logistics', value: `${halls.length} Halls`, icon: 'building-2', color: 'purple', subtitle: `${timetable.length} papers · ${invig.length} duties` })}
        </div>

        <!-- Real Data Charts Row -->
        <div class="reports-charts-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap:18px; margin-bottom:22px;">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Student Distribution by Level (1–8)</h3>
              <span class="badge badge-info">${students.length} Total</span>
            </div>
            ${levelLabels.length ? UIComponents.renderBarChart({
              id: 'reports-level-chart',
              data: levelValues,
              labels: levelLabels,
              height: 200,
              color: '#1A659F'
            }) : '<p style="text-align:center; color:var(--text-muted); padding:32px;">No students enrolled yet.</p>'}
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Financial Summary Snapshot</h3>
              <span class="badge badge-success">${TMS_CONFIG.academic.currentYear}</span>
            </div>
            <div class="table-responsive" style="overflow-x:hidden;">
              <table class="tms-table tms-table-compact" style="width:100%; min-width:0;">
                <thead><tr><th>Metric</th><th style="text-align:right;">Amount (₹)</th></tr></thead>
                <tbody>
                  <tr><td>Total Invoiced</td><td style="text-align:right; font-weight:700;">₹ ${totalBilled.toLocaleString('en-IN')}</td></tr>
                  <tr><td>Total Collected</td><td style="text-align:right; font-weight:700; color:#059669;">₹ ${totalCollected.toLocaleString('en-IN')}</td></tr>
                  <tr><td>Outstanding Balance</td><td style="text-align:right; font-weight:700; color:#dc2626;">₹ ${totalOutstanding.toLocaleString('en-IN')}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- Improved Live Master Examination Timetable Matrix -->
        <div class="card" style="margin-bottom:22px;">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  <h3 class="card-title" style="margin:0;">Master Examination Timetable</h3>
                  <span class="badge badge-info" style="font-weight:700;">${esc(ttActiveLabel)}</span>
                </div>
                <p class="card-desc" style="margin-top:3px;">
                  ${ttMatrix.rows.length
                    ? `${ttMatrix.uniqueDates.length} exam day(s) &bull; ${ttMatrix.totalPapers} paper(s) &bull; ${esc(ttMatrix.dateRange)} &bull; Standard timing: <strong>${esc(ttMatrix.topTime)}</strong>`
                    : 'No examination slots scheduled yet.'}
                </p>
              </div>
              <div class="ind-roster-controls">
                <select class="form-select" id="rep-tt-stream" style="height:36px; min-width:140px; border-radius:10px;">
                  <option value="all" ${sf === 'all' ? 'selected' : ''}>All Streams</option>
                  <option value="School Exam" ${sf === 'School Exam' ? 'selected' : ''}>School Exam</option>
                  <option value="Hostel / Madrassa Exam" ${sf === 'Hostel / Madrassa Exam' ? 'selected' : ''}>Hostel / Madrassa Exam</option>
                </select>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-rep-tt-csv"><i data-lucide="download"></i> CSV</button>
                <button type="button" class="btn btn-primary btn-sm" id="btn-rep-tt-pdf"><i data-lucide="file-down"></i> Download Timetable (PDF)</button>
              </div>
            </div>
          </div>

          ${ttMatrix.rows.length ? `
            <div class="table-responsive" style="border:1px solid var(--border-color); border-radius:12px;">
              <table class="tms-table tms-table-compact" style="width:100%; margin:0; min-width:680px;">
                <thead>
                  <tr>
                    <th style="width:36px; text-align:center;">#</th>
                    <th style="min-width:130px;">DATE &amp; DAY</th>
                    <th style="min-width:130px; text-align:center;">TIME</th>
                    ${ttMatrix.sortedLevels.map((lv) => `<th style="text-align:center; min-width:105px;">${esc(lv)}</th>`).join('')}
                    <th style="text-align:center; min-width:86px;">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  ${ttMatrix.rows.map((row, idx) => {
                    const statusBadge = row.examDate < todayIso
                      ? `<span class="badge badge-secondary" style="font-size:0.7rem;">Done</span>`
                      : (row.examDate === todayIso
                        ? `<span class="badge badge-success" style="font-size:0.7rem;">Today</span>`
                        : `<span class="badge badge-info" style="font-size:0.7rem;">Upcoming</span>`);
                    const rowStyle = row.isQuranDay ? 'background:rgba(26,101,159,0.06);' : '';
                    return `
                      <tr style="${rowStyle}">
                        <td style="text-align:center; font-weight:700; color:var(--text-muted);">${idx + 1}</td>
                        <td style="white-space:nowrap;">
                          <div style="font-weight:800; color:var(--text-primary);">${esc(formatDateDDMMYYYY(row.examDate))}</div>
                          <div style="font-size:0.73rem; color:var(--ind-brand, #1A659F); font-weight:600;">${esc(getDayName(row.examDate))}${row.isQuranDay ? ' &bull; Oral / Hifz' : ''}</div>
                        </td>
                        <td style="text-align:center; white-space:nowrap; font-size:0.8rem; font-weight:600;">
                          ${esc(fmtRange(row.startTime, row.endTime))}
                        </td>
                        ${ttMatrix.sortedLevels.map((lv) => {
                          const items = row.byLevel.get(lv) || [];
                          if (!items.length) return `<td style="text-align:center; color:var(--text-muted);">—</td>`;
                          return `<td style="text-align:center; font-size:0.8rem; font-weight:700;">
                            ${items.map((p) => {
                              const isQ = /\bquran|hifz\b/i.test(String(p.subject || ''));
                              return `<div>${esc(String(p.subject || '').toUpperCase())}${isQ ? ` <span class="badge badge-info" style="font-size:0.62rem; padding:1px 5px; margin-left:2px;">ORAL</span>` : ''}</div>`;
                            }).join('')}
                          </td>`;
                        }).join('')}
                        <td style="text-align:center;">${statusBadge}</td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          ` : '<p style="text-align:center; color:var(--text-muted); padding:28px;">No exam timetable entries found for this filter.</p>'}
        </div>

        <!-- All Reports Generator Center -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">All Reports Generator</h3>
              <p class="card-desc">Generate, download CSV, or print PDF reports for any campus module right from here.</p>
            </div>
            <span class="badge badge-info">${catalog.length} Available</span>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap:14px;">
            ${catalog.map((r) => `
              <div class="card" style="margin:0; padding:16px; border:1px solid var(--border-color); display:flex; flex-direction:column; gap:10px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                  <div style="display:flex; align-items:center; gap:10px;">
                    <div class="kpi-icon kpi-${r.color}" style="width:38px; height:38px; border-radius:10px; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                      <i data-lucide="${r.icon}" style="width:18px;height:18px;"></i>
                    </div>
                    <div>
                      <div style="font-weight:800; font-size:0.92rem; line-height:1.25;">${esc(r.title)}</div>
                      <div style="font-size:0.74rem; color:var(--text-muted);">${esc(r.category)} · <strong>${esc(r.count)}</strong></div>
                    </div>
                  </div>
                </div>
                <p style="margin:0; font-size:0.8rem; color:var(--text-muted); line-height:1.4; flex:1;">${esc(r.desc)}</p>
                <div style="display:flex; gap:8px;">
                  <button type="button" class="btn btn-secondary btn-sm btn-gen-csv" data-report="${r.key}" style="flex:1; justify-content:center;"><i data-lucide="download"></i> CSV</button>
                  <button type="button" class="btn btn-primary btn-sm btn-gen-pdf" data-report="${r.key}" style="flex:1; justify-content:center;"><i data-lucide="printer"></i> Print / PDF</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    this._datasets = { students, staff, invoices, dorms, sickLogs, halls, timetable, filteredTimetable, invig, arrangements, assessments, attendance, auditLogs, profiles, pocketTxs, totalBilled, totalCollected, totalOutstanding };
    this.bindEvents(container);
    UIComponents.refreshIcons();
  }

  static _buildReportData(key) {
    const d = this._datasets || {};
    const dormMap = new Map((d.dorms || []).map((x) => [x.id, x.roomName]));
    const hallMap = new Map((d.halls || []).map((x) => [x.id, `${x.hallCode} — ${x.hallName}`]));
    switch (key) {
      case 'regno-notice': {
        const sorted = (d.students || []).slice().sort((a, b) => {
          const lvCmp = String(a.level || a.grade || '').localeCompare(String(b.level || b.grade || ''), undefined, { numeric: true });
          if (lvCmp !== 0) return lvCmp;
          return String(a.admissionNo || a.fullName || '').localeCompare(String(b.admissionNo || b.fullName || ''), undefined, { numeric: true });
        });
        return {
          title: 'Permanent Register Numbers',
          headers: ['SL', 'Permanent Reg No.', 'Student Name', 'Level', 'School Class', 'Validity'],
          rows: sorted.map((s, i) => [i + 1, s.admissionNo || 'PENDING', String(s.fullName || '').toUpperCase(), s.level || '', s.grade || s.class || '', 'Permanent — All Sessions'])
        };
      }
      case 'students':
        return { title: 'Student Master Roster', headers: ['Permanent Reg No.', 'Full Name', 'Level', 'School Class', 'DOB', 'Guardian', 'Phone', 'Residential', 'Sick'], rows: (d.students || []).map((s) => [s.admissionNo || '', s.fullName || '', s.level || '', s.grade || '', s.dob ? formatDateDDMMYYYY(s.dob) : '', s.guardianName || '', s.guardianPhone || '', s.residentialStatus || '', s.isSick ? 'Yes' : 'No']) };
      case 'dormitories':
        return { title: 'Dormitories & Bed Allocation', headers: ['Reg No.', 'Student', 'Level', 'Dormitory', 'Seat No'], rows: (d.students || []).map((s) => [s.admissionNo || '', s.fullName || '', s.level || '', s.dormitoryId ? (dormMap.get(s.dormitoryId) || '') : 'Unassigned', s.dormSeatNo || '']) };
      case 'sickbay':
        return { title: 'Sickbay & Health Report', headers: ['Student', 'Reg No.', 'Reason', 'Notes', 'Status', 'Marked By', 'Marked At', 'Recovered At'], rows: (d.sickLogs || []).map((l) => [l.studentName || '', l.admissionNo || '', l.reason || '', l.notes || '', l.status || '', l.markedBy || '', l.markedAt || '', l.recoveredAt || '']) };
      case 'exam-timetable': {
        const invigByDate = new Map();
        (d.invig || []).forEach((iv) => {
          const arr = invigByDate.get(iv.examDate) || [];
          arr.push(`${iv.hallName || iv.hallId || 'Hall'}: ${iv.staffName || ''}`);
          invigByDate.set(iv.examDate, arr);
        });
        return {
          title: 'Master Examination Timetable',
          headers: ['Date', 'Day', 'Start Time', 'End Time', 'Stream', 'Term', 'Level / Class', 'Subject', 'Max Marks', 'Pass Marks', 'Assigned Evaluator / Teacher', 'Day Invigilators'],
          rows: (d.timetable || []).map((t) => [
            t.examDate ? formatDateDDMMYYYY(t.examDate) : '',
            getDayName(t.examDate),
            t.startTime ? formatTime12h(t.startTime) : '',
            t.endTime ? formatTime12h(t.endTime) : '',
            t.examStream || 'School Exam',
            t.term || '',
            t.levelOrClass || '',
            t.subject || '',
            t.maxMarks ?? 100,
            t.passMarks ?? 33,
            t.assignedTeacherName || t.assigned_teacher_name || '',
            (invigByDate.get(t.examDate) || []).join(' | ')
          ])
        };
      }
      case 'exam-seating':
        return { title: 'Exam Hall Seating Chart', headers: ['Hall', 'Seat No', 'Reg No.', 'Student', 'Level', 'School Class'], rows: (d.students || []).filter((s) => s.examHallId).map((s) => [hallMap.get(s.examHallId) || '', s.examSeatNo || '', s.admissionNo || '', s.fullName || '', s.level || '', s.grade || '']) };
      case 'exam-invigilators':
        return { title: 'Invigilator Duty Roster', headers: ['Staff / Guest', 'Role', 'Hall', 'Subject', 'Date', 'Start', 'End'], rows: (d.invig || []).map((iv) => [iv.staffName || '', iv.roleLabel || '', iv.hallName || '', iv.subject || '', iv.examDate ? formatDateDDMMYYYY(iv.examDate) : '', iv.startTime ? formatTime12h(iv.startTime) : '', iv.endTime ? formatTime12h(iv.endTime) : '']) };
      case 'exam-results':
        return { title: 'Exam Marks & Results Ledger', headers: ['Student', 'Reg No.', 'Term', 'Percentage', 'Grade'], rows: (d.assessments || []).map((a) => [a.studentName || '', a.admissionNo || '', a.term || '', a.percentage ?? '', a.grade || '']) };
      case 'attendance':
        return { title: 'Attendance Register Summary', headers: ['Date', 'Student', 'Session', 'Status', 'Method', 'Marked By'], rows: (d.attendance || []).map((a) => [a.date ? formatDateDDMMYYYY(a.date) : '', a.studentName || a.studentId || '', a.sessionLabel || a.period || '', a.status || '', a.method || '', a.markedBy || '']) };
      case 'finance':
        return { title: 'Fee Collection & Defaulters', headers: ['Invoice No', 'Student', 'Class/Level', 'Term', 'Billed (₹)', 'Paid (₹)', 'Balance (₹)'], rows: (d.invoices || []).map((i) => [i.invoiceNo || '', i.studentName || '', i.grade || '', i.term || '', i.amount || 0, i.paid || 0, i.balance || 0]) };
      case 'pocket-money':
        return { title: 'Pocket Money Ledger', headers: ['Date', 'Student', 'ID', 'Level', 'Type', 'Category', 'Mode', 'Amount (₹)', 'Status', 'Remarks'], rows: (d.pocketTxs || []).map((t) => [t.txDate ? formatDateDDMMYYYY(t.txDate) : '', t.studentName || '', t.admissionNo || '', t.level || '', t.txType || '', t.category || '', t.paymentMode || '', t.amount || 0, t.status || '', t.remarks || '']) };
      case 'staff':
        return { title: 'Staff & HR Directory', headers: ['Name', 'Role/Designation', 'Department', 'Email', 'Phone'], rows: (d.staff || []).map((s) => [s.name || s.fullName || '', s.designation || s.role || '', s.department || '', s.email || '', s.phone || '']) };
      case 'audit-logs':
        return { title: 'Activity & Audit Logs', headers: ['Timestamp', 'Actor', 'Module', 'Action'], rows: (d.auditLogs || []).slice(0, 300).map((a) => [a.createdAt || a.timestamp || '', a.actorName || a.userName || a.userEmail || 'System', a.module || a.tableName || '', a.action || a.event || '']) };
      default:
        return null;
    }
  }

  static bindEvents(container) {
    const d = this._datasets || {};

    container.querySelector('#rep-tt-stream')?.addEventListener('change', (e) => {
      this._ttStreamFilter = e.target.value;
      this.render(container);
    });

    container.querySelector('#btn-rep-tt-csv')?.addEventListener('click', () => {
      const rep = this._buildReportData('exam-timetable');
      if (!rep) return;
      downloadCsv(`TGCIS_Master_Exam_Timetable_${new Date().toISOString().slice(0, 10)}.csv`, [rep.headers, ...rep.rows]);
      UIComponents.showToast('Master Examination Timetable exported to CSV.', 'success');
    });

    container.querySelector('#btn-rep-tt-pdf')?.addEventListener('click', () => {
      const sf = this._ttStreamFilter || 'all';
      const list = d.filteredTimetable?.length ? d.filteredTimetable : (d.timetable || []);
      const terms = Array.from(new Set(list.map((t) => t.term).filter(Boolean)));
      ExamLogisticsModule.printMasterTimetablePdf({
        timetable: list,
        termLabel: terms.length === 1 ? terms[0] : 'Complete Examination Timetable',
        streamLabel: sf === 'all' ? 'All Streams' : sf
      });
    });

    container.querySelector('#btn-reports-regno-board')?.addEventListener('click', () => {
      ExamLogisticsModule.openRegNoNoticeBoardModal(d.students || []);
    });

    container.querySelectorAll('.btn-gen-csv').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rep = this._buildReportData(btn.dataset.report);
        if (!rep) return;
        downloadCsv(`TGCIS_${rep.title.replace(/[^a-z0-9]+/gi, '_')}_${new Date().toISOString().slice(0, 10)}.csv`, [rep.headers, ...rep.rows]);
        UIComponents.showToast(`${rep.title} exported as CSV.`, 'success');
      });
    });

    container.querySelectorAll('.btn-gen-pdf').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.report;
        if (key === 'exam-timetable') {
          const list = d.timetable || [];
          const terms = Array.from(new Set(list.map((t) => t.term).filter(Boolean)));
          ExamLogisticsModule.printMasterTimetablePdf({
            timetable: list,
            termLabel: terms.length === 1 ? terms[0] : 'Complete Examination Timetable',
            streamLabel: 'All Streams'
          });
          return;
        }
        if (key === 'regno-notice') {
          ExamLogisticsModule.openRegNoNoticeBoardModal(d.students || []);
          return;
        }
        const rep = this._buildReportData(key);
        if (!rep) return;
        const thead = `<tr>${rep.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>`;
        const tbody = rep.rows.length
          ? rep.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
          : `<tr><td colspan="${rep.headers.length}" style="text-align:center;">No records available.</td></tr>`;
        exportPdf(
          rep.title,
          `<p style="font-size:12px; color:#475569;">Generated on ${new Date().toLocaleString('en-IN')} · Total records: ${rep.rows.length}</p><table style="width:100%; border-collapse:collapse; font-size:11px;" border="1" cellpadding="5"><thead>${thead}</thead><tbody>${tbody}</tbody></table>`,
          { filename: rep.title.replace(/\s+/g, '-') }
        );
      });
    });

    container.querySelector('#btn-export-reports-csv')?.addEventListener('click', () => {
      const rep = this._buildReportData('finance');
      if (!rep) return;
      downloadCsv(`TGCIS_Finance_Report_${new Date().toISOString().slice(0, 10)}.csv`, [rep.headers, ...rep.rows]);
      UIComponents.showToast('Finance CSV exported.', 'success');
    });

    container.querySelector('#btn-print-executive-brief')?.addEventListener('click', () => {
      const html = `
        <div style="font-size:13px; line-height:1.6;">
          <p><strong>Active Students:</strong> ${(d.students || []).length} &nbsp;|&nbsp; <strong>Staff:</strong> ${(d.staff || []).length}</p>
          <p><strong>Dormitories:</strong> ${(d.dorms || []).length} &nbsp;|&nbsp; <strong>Exam Halls:</strong> ${(d.halls || []).length} &nbsp;|&nbsp; <strong>Scheduled Papers:</strong> ${(d.timetable || []).length}</p>
          <p><strong>Fee Billed:</strong> ₹${Number(d.totalBilled || 0).toLocaleString('en-IN')} &nbsp;|&nbsp; <strong>Collected:</strong> ₹${Number(d.totalCollected || 0).toLocaleString('en-IN')} &nbsp;|&nbsp; <strong>Outstanding:</strong> ₹${Number(d.totalOutstanding || 0).toLocaleString('en-IN')}</p>
        </div>
      `;
      exportPdf('TGCIS Executive Intelligence Brief', html, { filename: 'Executive-Brief' });
    });
  }
}

export default ReportsModule;
