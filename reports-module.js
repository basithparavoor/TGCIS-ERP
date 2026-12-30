/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — School Analytics & All Reports Center
 * Generates downloadable CSV & printable PDF reports across every ERP module.
 */

import { TMS_CONFIG } from './config.js';
import { dbService } from './supabase-client.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { downloadCsv, exportPdf, formatPdfFilename } from './export-utils.js';

const esc = (v) => UIComponents.escapeHtml(v ?? '');

export class ReportsModule {
  static async render(container) {
    const [rawStudents, rawStaff, rawInvoices, rawDorms, rawSickLogs, rawHalls, rawTimetable, rawInvig, rawAssess, rawAtt, rawAudit, rawProfiles, rawPocketTxs] = await Promise.all([
      dbService.select('students').catch(() => []),
      dbService.select('staff_directory').catch(() => []),
      dbService.select('invoices').catch(() => []),
      dbService.select('dormitories').catch(() => []),
      dbService.select('student_sick_logs').catch(() => []),
      dbService.select('exam_halls').catch(() => []),
      dbService.select('exam_timetable').catch(() => []),
      dbService.select('exam_invigilators').catch(() => []),
      dbService.select('exam_assessments').catch(() => []),
      dbService.select('attendance_records').catch(() => []),
      dbService.select('audit_logs').catch(() => []),
      dbService.select('profiles').catch(() => []),
      dbService.select('pocket_money_transactions').catch(() => [])
    ]);

    const students = institutionService.filterByActiveSchool(rawStudents || []);
    const invoices = institutionService.filterByActiveSchool(rawInvoices || []);
    const staff = rawStaff || [];
    const dorms = rawDorms || [];
    const sickLogs = rawSickLogs || [];
    const halls = rawHalls || [];
    const timetable = rawTimetable || [];
    const invig = rawInvig || [];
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
    const levelLabels = Array.from(levelCounts.keys()).sort();
    const levelValues = levelLabels.map((k) => levelCounts.get(k));

    const catalog = [
      { key: 'students', title: 'Student Master Roster', category: 'Students', count: `${students.length} students`, icon: 'graduation-cap', color: 'blue', desc: 'Complete directory with Level (1–8), School Class, DOB, guardian, phone, hostel & sick status.' },
      { key: 'dormitories', title: 'Dormitories & Bed Allocation', category: 'Hostel', count: `${dorms.length} rooms`, icon: 'bed-double', color: 'purple', desc: 'Room-wise bed capacity, occupied seats, seat numbers, and unassigned students list.' },
      { key: 'sickbay', title: 'Sickbay & Student Health Report', category: 'Health', count: `${sickCount} active / ${sickLogs.length} logs`, icon: 'heart-pulse', color: 'rose', desc: 'Currently sick students, reasons, care notes, recovery timestamps & emergency contacts.' },
      { key: 'exam-timetable', title: 'Examination Timetable', category: 'Exams', count: `${timetable.length} slots`, icon: 'calendar-clock', color: 'blue', desc: 'Scheduled exam dates, timings, subjects, levels/classes, marks, halls & invigilators.' },
      { key: 'exam-seating', title: 'Exam Hall Seating & Door Chart', category: 'Exams', count: `${halls.length} halls`, icon: 'layout-grid', color: 'emerald', desc: 'Bench-by-bench student seating assignments across all exam halls for door posting.' },
      { key: 'exam-invigilators', title: 'Invigilator Duty Roster', category: 'Exams', count: `${invig.length} duties`, icon: 'user-check', color: 'amber', desc: 'Assigned faculty invigilators, halls, subjects, dates, timings, and roles.' },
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

    this._datasets = { students, staff, invoices, dorms, sickLogs, halls, timetable, invig, assessments, attendance, auditLogs, profiles, pocketTxs, totalBilled, totalCollected, totalOutstanding };
    this.bindEvents(container);
    UIComponents.refreshIcons();
  }

  static _buildReportData(key) {
    const d = this._datasets || {};
    const dormMap = new Map((d.dorms || []).map((x) => [x.id, x.roomName]));
    const hallMap = new Map((d.halls || []).map((x) => [x.id, `${x.hallCode} — ${x.hallName}`]));
    switch (key) {
      case 'students':
        return { title: 'Student Master Roster', headers: ['Admission No', 'Full Name', 'Level', 'School Class', 'Section', 'DOB', 'Guardian', 'Phone', 'Residential', 'Sick'], rows: (d.students || []).map((s) => [s.admissionNo || '', s.fullName || '', s.level || '', s.grade || '', s.section || '', s.dob || '', s.guardianName || '', s.guardianPhone || '', s.residentialStatus || '', s.isSick ? 'Yes' : 'No']) };
      case 'dormitories':
        return { title: 'Dormitories & Bed Allocation', headers: ['Admission No', 'Student', 'Level', 'Dormitory', 'Seat No'], rows: (d.students || []).map((s) => [s.admissionNo || '', s.fullName || '', s.level || '', s.dormitoryId ? (dormMap.get(s.dormitoryId) || '') : 'Unassigned', s.dormSeatNo || '']) };
      case 'sickbay':
        return { title: 'Sickbay & Health Report', headers: ['Student', 'Admission No', 'Reason', 'Notes', 'Status', 'Marked By', 'Marked At', 'Recovered At'], rows: (d.sickLogs || []).map((l) => [l.studentName || '', l.admissionNo || '', l.reason || '', l.notes || '', l.status || '', l.markedBy || '', l.markedAt || '', l.recoveredAt || '']) };
      case 'exam-timetable':
        return { title: 'Examination Timetable', headers: ['Date', 'Start', 'End', 'Term', 'Subject', 'Level/Class', 'Max', 'Pass', 'Hall', 'Invigilator'], rows: (d.timetable || []).map((t) => [t.examDate || '', t.startTime || '', t.endTime || '', t.term || '', t.subject || '', t.levelOrClass || '', t.maxMarks ?? 100, t.passMarks ?? 33, t.hallName || '', t.invigilatorName || '']) };
      case 'exam-seating':
        return { title: 'Exam Hall Seating Chart', headers: ['Hall', 'Seat No', 'Admission No', 'Student', 'Level', 'School Class'], rows: (d.students || []).filter((s) => s.examHallId).map((s) => [hallMap.get(s.examHallId) || '', s.examSeatNo || '', s.admissionNo || '', s.fullName || '', s.level || '', s.grade || '']) };
      case 'exam-invigilators':
        return { title: 'Invigilator Duty Roster', headers: ['Staff', 'Role', 'Hall', 'Subject', 'Date', 'Start', 'End'], rows: (d.invig || []).map((iv) => [iv.staffName || '', iv.roleLabel || '', iv.hallName || '', iv.subject || '', iv.examDate || '', iv.startTime || '', iv.endTime || '']) };
      case 'exam-results':
        return { title: 'Exam Marks & Results Ledger', headers: ['Student', 'Admission No', 'Term', 'Percentage', 'Grade'], rows: (d.assessments || []).map((a) => [a.studentName || '', a.admissionNo || '', a.term || '', a.percentage ?? '', a.grade || '']) };
      case 'attendance':
        return { title: 'Attendance Register Summary', headers: ['Date', 'Student', 'Session', 'Status', 'Method', 'Marked By'], rows: (d.attendance || []).map((a) => [a.date || '', a.studentName || a.studentId || '', a.sessionLabel || a.period || '', a.status || '', a.method || '', a.markedBy || '']) };
      case 'finance':
        return { title: 'Fee Collection & Defaulters', headers: ['Invoice No', 'Student', 'Class/Level', 'Term', 'Billed (₹)', 'Paid (₹)', 'Balance (₹)'], rows: (d.invoices || []).map((i) => [i.invoiceNo || '', i.studentName || '', i.grade || '', i.term || '', i.amount || 0, i.paid || 0, i.balance || 0]) };
      case 'pocket-money':
        return { title: 'Pocket Money Ledger', headers: ['Date', 'Student', 'ID', 'Level', 'Type', 'Category', 'Mode', 'Amount (₹)', 'Status', 'Remarks'], rows: (d.pocketTxs || []).map((t) => [t.txDate || '', t.studentName || '', t.admissionNo || '', t.level || '', t.txType || '', t.category || '', t.paymentMode || '', t.amount || 0, t.status || '', t.remarks || '']) };
      case 'staff':
        return { title: 'Staff & HR Directory', headers: ['Name', 'Role/Designation', 'Department', 'Email', 'Phone'], rows: (d.staff || []).map((s) => [s.name || s.fullName || '', s.designation || s.role || '', s.department || '', s.email || '', s.phone || '']) };
      case 'audit-logs':
        return { title: 'Activity & Audit Logs', headers: ['Timestamp', 'Actor', 'Module', 'Action'], rows: (d.auditLogs || []).slice(0, 300).map((a) => [a.createdAt || a.timestamp || '', a.actorName || a.userName || a.userEmail || 'System', a.module || a.tableName || '', a.action || a.event || '']) };
      default:
        return null;
    }
  }

  static bindEvents(container) {
    container.querySelectorAll('.btn-gen-csv').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rep = this._buildReportData(btn.dataset.report);
        if (!rep) return;
        downloadCsv(`TGCIS-${rep.title.replace(/[^a-z0-9]+/gi, '-')}-${new Date().toISOString().slice(0, 10)}.csv`, [rep.headers, ...rep.rows]);
        UIComponents.showToast(`${rep.title} exported as CSV.`, 'success');
      });
    });

    container.querySelectorAll('.btn-gen-pdf').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rep = this._buildReportData(btn.dataset.report);
        if (!rep) return;
        const thead = `<tr>${rep.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>`;
        const tbody = rep.rows.length
          ? rep.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
          : `<tr><td colspan="${rep.headers.length}" style="text-align:center;">No records available.</td></tr>`;
        exportPdf(
          formatPdfFilename(rep.title.replace(/\s+/g, '-')),
          rep.title,
          `<p style="font-size:12px; color:#475569;">Generated on ${new Date().toLocaleString('en-IN')} · Total records: ${rep.rows.length}</p><table style="width:100%; border-collapse:collapse; font-size:11px;" border="1" cellpadding="5"><thead>${thead}</thead><tbody>${tbody}</tbody></table>`
        );
      });
    });

    container.querySelector('#btn-export-reports-csv')?.addEventListener('click', () => {
      const rep = this._buildReportData('finance');
      if (!rep) return;
      downloadCsv(`TGCIS-Finance-Report-${new Date().toISOString().slice(0, 10)}.csv`, [rep.headers, ...rep.rows]);
      UIComponents.showToast('Finance CSV exported.', 'success');
    });

    container.querySelector('#btn-print-executive-brief')?.addEventListener('click', () => {
      const d = this._datasets || {};
      const html = `
        <div style="font-size:13px; line-height:1.6;">
          <p><strong>Active Students:</strong> ${(d.students || []).length} &nbsp;|&nbsp; <strong>Staff:</strong> ${(d.staff || []).length}</p>
          <p><strong>Dormitories:</strong> ${(d.dorms || []).length} &nbsp;|&nbsp; <strong>Exam Halls:</strong> ${(d.halls || []).length} &nbsp;|&nbsp; <strong>Scheduled Papers:</strong> ${(d.timetable || []).length}</p>
          <p><strong>Fee Billed:</strong> ₹${Number(d.totalBilled || 0).toLocaleString('en-IN')} &nbsp;|&nbsp; <strong>Collected:</strong> ₹${Number(d.totalCollected || 0).toLocaleString('en-IN')} &nbsp;|&nbsp; <strong>Outstanding:</strong> ₹${Number(d.totalOutstanding || 0).toLocaleString('en-IN')}</p>
        </div>
      `;
      exportPdf(formatPdfFilename('Executive-Brief'), 'TGCIS Executive Intelligence Brief', html);
    });
  }
}

export default ReportsModule;
