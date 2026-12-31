/**
 * THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — A5 Question Paper Studio
 * Exam Controller workspace to paste, structure, edit, save, duplicate, shuffle
 * and export global-standard A5 Question Papers (and confidential Answer Keys)
 * in Anek Malayalam font with full RTL Arabic & Bangla support.
 * Syncs live via Supabase (public.exam_question_papers).
 */

import { dbService } from './supabase-client.js';
import { authService } from './auth-service.js';
import { institutionService } from './institution-service.js';
import { UIComponents } from './ui-components.js';
import { formatDateDDMMYYYY, formatTime12h } from './config.js';
import { exportPdf, renderPdfWatermarkImg } from './export-utils.js';
import { TMS_LOGO } from './logo.js';

const TABLE = 'exam_question_papers';
const EXAM_CONTROLLER_NAME = 'BASITH ADANY';
const esc = (v) => UIComponents.escapeHtml(v == null ? '' : String(v));
const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const DEFAULT_INSTRUCTIONS = [
  'Read all questions carefully before writing your answers.',
  'Write your permanent TGCIS Register Number clearly on the answer sheet.',
  'All answers must be written neatly and legibly with blue or black pen.',
  'Figures on the right indicate full marks for each question.'
].join('\n');

const DEFAULT_ARABIC_INSTRUCTIONS = [
  'اقرأ جميع الأسئلة بعناية قبل البدء بالإجابة.',
  'اكتب رقم التسجيل الدائم بوضوح في ورقة الإجابة.',
  'أجب بخط واضح ومرتب مستخدماً قلماً أزرق أو أسود.',
  'الأرقام المقابلة لكل سؤال تدل على درجته الكاملة.'
].join('\n');

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const toArabicDigits = (v) => String(v ?? '').replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]);
const ARABIC_WEEKDAYS = { Sunday: 'الأحد', Monday: 'الإثنين', Tuesday: 'الثلاثاء', Wednesday: 'الأربعاء', Thursday: 'الخميس', Friday: 'الجمعة', Saturday: 'السبت' };
const ARABIC_SET_MAP = { 'SET A': 'النموذج أ', 'SET B': 'النموذج ب', 'SET C': 'النموذج ج', 'SET D': 'النموذج د', MAIN: 'الأساسي' };
const ARABIC_LEVEL_MAP = { 'LEVEL 1': 'المستوى الأول', 'LEVEL 2': 'المستوى الثاني', 'LEVEL 3': 'المستوى الثالث', 'LEVEL 4': 'المستوى الرابع', 'LEVEL 5': 'المستوى الخامس', 'LEVEL 6': 'المستوى السادس', 'LEVEL 7': 'المستوى السابع', 'LEVEL 8': 'المستوى الثامن' };
const ARABIC_OPT_LETTERS = ['أ', 'ب', 'ج', 'د'];
const ARABIC_SUBJECT_RE = /\b(fiqh|aqaid|aqeeda|sarf|nahv|thafseer|tafseer|mishkath|muqaddima|arabic|thazkiya|riyaz|mantiq|qawaid|minhaj|akhlakh|quran|hifz)\b/i;

function getDayName(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { weekday: 'long' });
}

function calcDurationLabel(start, end) {
  if (!start || !end) return '2 Hours';
  const [sh, sm = 0] = String(start).split(':').map(Number);
  const [eh, em = 0] = String(end).split(':').map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return '2 Hours';
  const mins = (eh * 60 + em) - (sh * 60 + sm);
  if (mins <= 0) return '2 Hours';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h} hr ${m} min`;
  if (h) return h === 1 ? '1 Hour' : `${h} Hours`;
  return `${m} Minutes`;
}

function hasArabicScript(text) {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(String(text || ''));
}

function generatePaperCode(paper) {
  const lvMatch = String(paper.levelOrClass || '').match(/\d+/);
  const lvTag = lvMatch ? `L${lvMatch[0]}` : (String(paper.levelOrClass || 'GEN').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() || 'GEN');
  const subTag = String(paper.subject || 'SUB').replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase() || 'SUB';
  const d = String(paper.examDate || '').replace(/-/g, '').slice(2, 6) || '2701';
  const setTag = String(paper.setLabel || 'SET A').replace(/SET\s*/i, '').replace(/[^a-z0-9]/gi, '').toUpperCase() || 'A';
  return `TGCIS-${lvTag}-${subTag}-${d}-${setTag}`;
}

function computeSectionTotal(sec) {
  const qs = Array.isArray(sec?.questions) ? sec.questions : [];
  if (!qs.length) return 0;
  const answerAny = Number(sec.answerAny || 0);
  const marksEach = Number(sec.marksEach || 0);
  if (answerAny > 0 && marksEach > 0) {
    return answerAny * marksEach;
  }
  // If internal OR choices exist, group consecutive OR-linked questions and count highest mark once
  let total = 0;
  let i = 0;
  while (i < qs.length) {
    let maxInChoice = Number(qs[i]?.marks || 0);
    while (qs[i]?.orWithNext && i + 1 < qs.length) {
      i++;
      maxInChoice = Math.max(maxInChoice, Number(qs[i]?.marks || 0));
    }
    total += maxInChoice;
    i++;
  }
  return Math.round(total * 100) / 100;
}

function computePaperTotal(paper) {
  const secs = Array.isArray(paper?.sections) ? paper.sections : [];
  const total = secs.reduce((sum, s) => sum + computeSectionTotal(s), 0);
  return Math.round(total * 100) / 100;
}

function countPaperQuestions(paper) {
  return (paper?.sections || []).reduce((sum, s) => sum + ((s.questions || []).length), 0);
}

function formatMarksFormula(sec) {
  const qs = Array.isArray(sec?.questions) ? sec.questions : [];
  const total = computeSectionTotal(sec);
  const answerAny = Number(sec.answerAny || 0);
  const marksEach = Number(sec.marksEach || 0);
  if (answerAny > 0 && marksEach > 0) {
    return `${answerAny} × ${marksEach} = ${total}`;
  }
  if (qs.length > 0 && qs.every((q) => Number(q.marks || 0) === Number(qs[0].marks || 0) && Number(qs[0].marks || 0) > 0)) {
    const m = Number(qs[0].marks);
    const nonOrCount = qs.filter((q, idx) => idx === 0 || !qs[idx - 1].orWithNext).length;
    return `${nonOrCount} × ${m} = ${total}`;
  }
  return `${total} Marks`;
}

/**
 * Smart Paste-to-Paper parser: converts raw copied text into structured sections & questions.
 */
function parsePastedQuestions(rawText) {
  const lines = String(rawText || '').replace(/\r/g, '').split('\n');
  const sections = [];
  let curSec = null;
  let curQ = null;

  const ensureSection = (title = 'PART A', instruction = 'Answer all questions.') => {
    if (!curSec) {
      curSec = {
        id: uid('sec'),
        code: title,
        title: title,
        instruction,
        type: 'short',
        answerAny: 0,
        marksEach: 0,
        questions: []
      };
      sections.push(curSec);
    }
    return curSec;
  };

  const extractMarks = (str) => {
    let text = str;
    let marks = 0;
    const m = text.match(/[\[\(]\s*(\d+(?:\.\d+)?)\s*(?:marks?|mark|m)?\s*[\]\)]\s*$/i);
    if (m) {
      marks = Number(m[1]);
      text = text.slice(0, m.index).trim();
    }
    return { text, marks };
  };

  const extractInlineMcq = (line) => {
    // Matches "a) opt1  b) opt2  c) opt3  d) opt4" or "A. ... B. ... C. ... D. ..."
    const parts = line.split(/(?=(?:^|\s+)[a-dA-D][\)\.]\s+)/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.every((p) => /^[a-dA-D][\)\.]\s+/.test(p))) {
      return parts.map((p) => p.replace(/^[a-dA-D][\)\.]\s+/, '').trim());
    }
    return null;
  };

  const isSectionHeader = (line) => {
    return /^(?:PART|SECTION|GROUP|Q\.?\s*[IVX]+)\s*[-–:.]?\s*[A-Z0-9IVX]+/i.test(line)
      || /^[IVX]+\.\s+(?:Answer|Choose|Fill|Match|Write|Short|Long|Essay|Objective|Translate|Define)/i.test(line)
      || /^(?:القسم|السؤال|الجزء)\s+(?:الأول|الثاني|الثالث|الرابع|الخامس|السادس|[١-٩\d]+)/.test(line);
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;

    // 1. Standalone OR divider (English or Arabic)
    if (/^[-–—*\s]*(?:OR|أو)[-–—*\s]*$/i.test(raw)) {
      if (curQ) curQ.orWithNext = true;
      continue;
    }

    // 2. Section header
    if (isSectionHeader(raw)) {
      let answerAny = 0;
      let marksEach = 0;
      const formulaMatch = raw.match(/(\d+)\s*[x×*]\s*(\d+)\s*=\s*\d+/i);
      if (formulaMatch) {
        answerAny = Number(formulaMatch[1]);
        marksEach = Number(formulaMatch[2]);
      }
      const anyMatch = raw.match(/answer\s+any\s+(\d+)/i);
      if (anyMatch) answerAny = Number(anyMatch[1]);

      // Split code vs title on dash/colon
      const cleanRaw = raw.replace(/\(\s*\d+\s*[x×*]\s*\d+\s*=\s*\d+\s*(?:marks?)?\s*\)/i, '').trim();
      const splitM = cleanRaw.match(/^([^–—:-]+?)\s*[–—:-]\s*(.+)$/);
      const code = splitM ? splitM[1].trim() : cleanRaw.slice(0, 12).trim();
      const title = splitM ? splitM[2].trim() : cleanRaw;

      curSec = {
        id: uid('sec'),
        code: code || `PART ${String.fromCharCode(65 + sections.length)}`,
        title: title || '',
        instruction: answerAny > 0 ? `Answer any ${answerAny} of the following.` : 'Answer all questions.',
        type: /choose|multiple\s*choice|mcq|objective/i.test(raw) ? 'mcq'
          : (/fill\s*in/i.test(raw) ? 'fill' : (/essay|long/i.test(raw) ? 'long' : 'short')),
        answerAny,
        marksEach,
        questions: []
      };
      sections.push(curSec);
      curQ = null;
      continue;
    }

    // 3. Inline MCQ options line (e.g. "a) One  b) Two  c) Three  d) Four")
    const inlineOpts = extractInlineMcq(raw);
    if (inlineOpts && curQ) {
      curQ.options = [...(curQ.options || []), ...inlineOpts].slice(0, 4);
      if (curSec && curSec.type === 'short') curSec.type = 'mcq';
      continue;
    }

    // 4. Single MCQ option line (e.g. "a) Option text", "(b) Option text", or "أ) ...")
    const singleOpt = raw.match(/^(?:\(([a-dA-Dأبجد])\)|([a-dA-Dأبجد])[\)\.\-])\s+(.+)$/);
    if (singleOpt && curQ && !/^\d+[\)\.]/.test(raw)) {
      curQ.options = curQ.options || [];
      curQ.options.push(singleOpt[3].trim());
      if (curSec && curSec.type === 'short') curSec.type = 'mcq';
      continue;
    }

    // 5. Answer key hint line (English or Arabic)
    const ansMatch = raw.match(/^(?:Ans|Answer|Key|الإجابة|الجواب)\s*[:.-]\s*(.+)$/i);
    if (ansMatch && curQ) {
      curQ.answerKey = ansMatch[1].trim();
      continue;
    }

    // 6. Numbered question line (e.g. "1. ...", "Q1) ...", "٢. ...")
    const qMatch = raw.match(/^(?:Q\.?\s*)?(\d+|[\u0660-\u0669]+)[\)\.\-:]\s+(.+)$/i);
    if (qMatch) {
      ensureSection();
      const { text, marks } = extractMarks(qMatch[2].trim());
      curQ = {
        id: uid('q'),
        text,
        marks: marks || Number(curSec.marksEach || 0) || (curSec.type === 'mcq' ? 1 : 2),
        options: [],
        answerKey: '',
        answerLines: 0,
        orWithNext: false
      };
      curSec.questions.push(curQ);
      continue;
    }

    // 7. Plain unnumbered line — treat as new question if none active, else append as continuation
    ensureSection();
    if (!curQ) {
      const { text, marks } = extractMarks(raw);
      curQ = {
        id: uid('q'),
        text,
        marks: marks || Number(curSec.marksEach || 0) || 2,
        options: [],
        answerKey: '',
        answerLines: 0,
        orWithNext: false
      };
      curSec.questions.push(curQ);
    } else if (/^[\[\(]\s*\d+\s*(?:marks?|m)?\s*[\]\)]$/i.test(raw)) {
      const m = raw.match(/(\d+(?:\.\d+)?)/);
      if (m) curQ.marks = Number(m[1]);
    } else {
      // If line starts with a question word or ends with ? treat as next question if previous already ended cleanly
      const prev = String(curQ.text || '');
      if (/\?|[\.؟]$/.test(prev) && !curQ.options?.length && raw.length > 10) {
        const { text, marks } = extractMarks(raw);
        curQ = {
          id: uid('q'),
          text,
          marks: marks || Number(curSec.marksEach || 0) || 2,
          options: [],
          answerKey: '',
          answerLines: 0,
          orWithNext: false
        };
        curSec.questions.push(curQ);
      } else {
        curQ.text += `\n${raw}`;
      }
    }
  }

  return sections.filter((s) => s.questions.length > 0);
}

export class QuestionPaperModule {
  static _container = null;
  static _papers = [];
  static _timetable = [];
  static _mode = 'list'; // 'list' | 'editor'
  static _editing = null;
  static _search = '';
  static _levelFilter = 'all';
  static _statusFilter = 'all';
  static _showPreview = true;
  static _pasteText = '';

  static _canManage() {
    const u = authService.getCurrentUser() || {};
    const role = String(u.role || '').toLowerCase();
    if (['student', 'parent'].includes(role)) return false;
    return true;
  }

  static _isAdmin() {
    const u = authService.getCurrentUser() || {};
    return Boolean(u.isSuperAdmin || ['super_admin', 'admin', 'principal', 'academic_director', 'deputy_director', 'coordinator'].includes(String(u.role || '').toLowerCase()));
  }

  static _blankPaper() {
    const u = authService.getCurrentUser() || {};
    const sid = institutionService.getActiveSchoolId();
    // Auto-fill from first scheduled timetable paper that doesn't yet have a saved question paper
    const existingKeys = new Set(
      (this._papers || []).map((x) => `${String(x.levelOrClass || '').toLowerCase()}|${String(x.subject || '').toLowerCase()}`)
    );
    const sortedTt = (this._timetable || []).slice().sort((a, b) => `${a.examDate || ''} ${a.levelOrClass || ''} ${a.subject || ''}`.localeCompare(`${b.examDate || ''} ${b.levelOrClass || ''} ${b.subject || ''}`));
    const suggested = sortedTt.find((t) => !existingKeys.has(`${String(t.levelOrClass || '').toLowerCase()}|${String(t.subject || '').toLowerCase()}`)) || sortedTt[0] || null;

    const paper = {
      id: uid('qp'),
      schoolId: (!sid || sid === 'all') ? 'tgcis' : sid,
      paperCode: '',
      setLabel: 'SET A',
      term: suggested?.term || 'CIS Final Examination, Jan - 2027',
      examStream: suggested?.examStream || 'Hostel / Madrassa Exam',
      examDate: suggested?.examDate || '',
      levelOrClass: suggested?.levelOrClass || 'Level 1',
      subject: suggested?.subject || '',
      duration: suggested ? calcDurationLabel(suggested.startTime, suggested.endTime) : '2 Hours',
      maxMarks: Number(suggested?.maxMarks ?? 100),
      passMarks: Number(suggested?.passMarks ?? 33),
      textDirection: 'auto',
      fontScale: 'standard',
      instructions: DEFAULT_INSTRUCTIONS,
      sections: [
        {
          id: uid('sec'),
          code: 'PART A',
          title: 'Objective Type Questions',
          instruction: 'Answer all questions.',
          type: 'mcq',
          answerAny: 0,
          marksEach: 1,
          questions: [
            { id: uid('q'), text: '', marks: 1, options: ['', '', '', ''], answerKey: '', answerLines: 0, orWithNext: false }
          ]
        }
      ],
      status: 'draft',
      showRegStrip: true,
      showWatermark: true,
      showBismillah: false,
      arabicNumerals: false,
      continuousNumbering: false,
      boldQuestions: false,
      arabicTerm: '',
      confidentialLabel: '',
      createdBy: u.name || u.email || 'Controller of Examinations',
      updatedAt: new Date().toISOString()
    };
    paper.paperCode = generatePaperCode(paper);
    return paper;
  }

  static _ensureArabicFonts() {
    if (typeof document === 'undefined' || document.getElementById('tgcis-ar-fonts')) return;
    const link = document.createElement('link');
    link.id = 'tgcis-ar-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Noto+Naskh+Arabic:wght@400;600;700&display=swap';
    document.head.appendChild(link);
  }

  static async render(container, ctx = {}) {
    this._container = container;
    this._ensureArabicFonts();
    if (Array.isArray(ctx.timetable)) this._timetable = ctx.timetable;

    if (!this._canManage()) {
      container.innerHTML = `
        <div class="card" style="padding:28px; text-align:center;">
          <h3 class="card-title">Restricted Area</h3>
          <p class="card-desc">Question Paper Studio is accessible to the Exam Controller, Principal, and authorised faculty only.</p>
        </div>`;
      return;
    }

    const activeSid = institutionService.getActiveSchoolId();
    const raw = await dbService.select(TABLE).catch(() => []);
    this._papers = (raw || [])
      .filter((p) => !activeSid || activeSid === 'all' || !p.schoolId || p.schoolId === activeSid)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

    if (this._mode === 'editor' && this._editing) {
      this._renderEditor(container);
    } else {
      this._mode = 'list';
      this._renderList(container);
    }
    UIComponents.refreshIcons();
  }

  /* ------------------------------------------------------------------ */
  /* VIEW 1: SAVED QUESTION PAPERS LIBRARY                              */
  /* ------------------------------------------------------------------ */
  static _renderList(container) {
    const levels = Array.from(new Set([
      ...this._papers.map((p) => p.levelOrClass),
      ...this._timetable.map((t) => t.levelOrClass)
    ].filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const q = this._search.trim().toLowerCase();
    const filtered = this._papers.filter((p) => {
      if (this._levelFilter !== 'all' && p.levelOrClass !== this._levelFilter) return false;
      if (this._statusFilter !== 'all' && (p.status || 'draft') !== this._statusFilter) return false;
      if (q) {
        const hay = `${p.subject || ''} ${p.levelOrClass || ''} ${p.paperCode || ''} ${p.term || ''} ${p.setLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const totalQs = this._papers.reduce((s, p) => s + countPaperQuestions(p), 0);
    const finalizedCount = this._papers.filter((p) => p.status === 'finalized' || p.status === 'printed').length;
    const draftCount = this._papers.filter((p) => (p.status || 'draft') === 'draft').length;

    const statusBadge = (st) => {
      if (st === 'printed') return `<span class="badge badge-success">Printed</span>`;
      if (st === 'finalized') return `<span class="badge badge-info">Finalized</span>`;
      return `<span class="badge badge-warning">Draft</span>`;
    };

    container.innerHTML = `
      <div class="qp-shell">
        <!-- Studio Banner -->
        <div class="card qp-hero">
          <div class="qp-hero-left">
            <div class="qp-hero-icon"><i data-lucide="file-text"></i></div>
            <div>
              <h3 class="card-title" style="margin:0;">A5 Question Paper Studio</h3>
              <p class="card-desc" style="margin:3px 0 0;">Create global-standard <strong>A5 (148 × 210 mm)</strong> question papers in <strong>Anek Malayalam</strong> font (with Arabic RTL &amp; Bangla support). Paste questions, edit sections, shuffle sets, and export print-ready PDFs + confidential Answer Keys.</p>
            </div>
          </div>
          <div class="qp-hero-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-new-paste"><i data-lucide="clipboard-paste"></i> Paste &amp; Build</button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-qp-new"><i data-lucide="plus"></i> New Question Paper</button>
          </div>
        </div>

        <!-- Mini Stats -->
        <div class="qp-stats-grid">
          <div class="qp-stat-card"><span class="qp-stat-val">${this._papers.length}</span><span class="qp-stat-lbl">Saved Papers</span></div>
          <div class="qp-stat-card"><span class="qp-stat-val">${draftCount}</span><span class="qp-stat-lbl">Drafts</span></div>
          <div class="qp-stat-card"><span class="qp-stat-val">${finalizedCount}</span><span class="qp-stat-lbl">Finalized / Ready</span></div>
          <div class="qp-stat-card"><span class="qp-stat-val">${totalQs}</span><span class="qp-stat-lbl">Total Questions</span></div>
        </div>

        <!-- Filter & Cards -->
        <div class="card">
          <div class="card-header ind-roster-header">
            <div class="ind-roster-header-inner">
              <div class="ind-roster-heading">
                <h3 class="card-title">Saved Question Papers</h3>
                <p class="card-desc">${filtered.length} of ${this._papers.length} paper(s) shown • Saved securely in cloud</p>
              </div>
              <div class="ind-roster-controls">
                <input type="text" class="form-input ind-roster-search" id="qp-search" placeholder="Search subject, code, level..." value="${esc(this._search)}" style="min-width:190px;">
                <select class="form-select" id="qp-filter-level" style="height:38px; min-width:120px; border-radius:12px;">
                  <option value="all" ${this._levelFilter === 'all' ? 'selected' : ''}>All Levels</option>
                  ${levels.map((lv) => `<option value="${esc(lv)}" ${this._levelFilter === lv ? 'selected' : ''}>${esc(lv)}</option>`).join('')}
                </select>
                <select class="form-select" id="qp-filter-status" style="height:38px; min-width:120px; border-radius:12px;">
                  <option value="all" ${this._statusFilter === 'all' ? 'selected' : ''}>All Status</option>
                  <option value="draft" ${this._statusFilter === 'draft' ? 'selected' : ''}>Draft</option>
                  <option value="finalized" ${this._statusFilter === 'finalized' ? 'selected' : ''}>Finalized</option>
                  <option value="printed" ${this._statusFilter === 'printed' ? 'selected' : ''}>Printed</option>
                </select>
              </div>
            </div>
          </div>

          ${filtered.length ? `
            <div class="qp-cards-grid">
              ${filtered.map((p) => {
                const qCount = countPaperQuestions(p);
                const calcMarks = computePaperTotal(p);
                const matched = Math.abs(calcMarks - Number(p.maxMarks || 0)) < 0.01;
                return `
                  <div class="qp-paper-card">
                    <div class="qp-paper-top">
                      <div>
                        <div class="qp-paper-code">${esc(p.paperCode || generatePaperCode(p))} &bull; ${esc(p.setLabel || 'SET A')}</div>
                        <div class="qp-paper-subject">${esc(String(p.subject || 'Untitled Paper').toUpperCase())}</div>
                      </div>
                      ${statusBadge(p.status)}
                    </div>
                    <div class="qp-paper-meta">
                      <span class="badge badge-info">${esc(p.levelOrClass || '—')}</span>
                      <span>${p.examDate ? esc(formatDateDDMMYYYY(p.examDate)) : 'Date TBD'}</span>
                      <span>${esc(p.duration || '2 Hours')}</span>
                    </div>
                    <div class="qp-paper-metrics">
                      <div><strong>${(p.sections || []).length}</strong> Sections</div>
                      <div><strong>${qCount}</strong> Questions</div>
                      <div style="color:${matched ? '#10b981' : '#f59e0b'};"><strong>${calcMarks}</strong> / ${esc(p.maxMarks ?? 100)} Marks</div>
                    </div>
                    <div class="qp-paper-actions">
                      <button type="button" class="btn btn-primary btn-sm btn-qp-edit" data-id="${esc(p.id)}"><i data-lucide="pencil"></i> Edit</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-qp-pdf" data-id="${esc(p.id)}" title="Download A5 Question Paper PDF"><i data-lucide="file-down"></i> A5 PDF</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-qp-key" data-id="${esc(p.id)}" title="Download Confidential Answer Key PDF"><i data-lucide="key-round"></i> Key</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-qp-dup" data-id="${esc(p.id)}" title="Duplicate as Next Set (e.g. SET B)"><i data-lucide="copy"></i></button>
                      <button type="button" class="btn btn-secondary btn-sm btn-qp-del" data-id="${esc(p.id)}" title="Delete" style="color:#ef4444;"><i data-lucide="trash-2"></i></button>
                    </div>
                  </div>`;
              }).join('')}
            </div>
          ` : `
            <div style="text-align:center; padding:40px 16px; color:var(--text-muted);">
              <i data-lucide="file-text" style="width:40px;height:40px;opacity:0.45;margin-bottom:8px;"></i>
              <p style="margin:0 0 14px; font-size:0.9rem;">No question papers created yet. Start by pasting questions from Word/WhatsApp or building from scratch.</p>
              <div style="display:inline-flex; gap:8px; flex-wrap:wrap; justify-content:center;">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-empty-paste"><i data-lucide="clipboard-paste"></i> Paste &amp; Build</button>
                <button type="button" class="btn btn-primary btn-sm" id="btn-qp-empty-new"><i data-lucide="plus"></i> Create First Paper</button>
              </div>
            </div>
          `}
        </div>
      </div>
    `;

    this._bindListEvents(container);
  }

  static _bindListEvents(container) {
    const startNew = (openPaste = false) => {
      this._editing = this._blankPaper();
      this._mode = 'editor';
      this._pasteText = '';
      this._renderEditor(container, openPaste);
      UIComponents.refreshIcons();
    };

    container.querySelector('#btn-qp-new')?.addEventListener('click', () => startNew(false));
    container.querySelector('#btn-qp-empty-new')?.addEventListener('click', () => startNew(false));
    container.querySelector('#btn-qp-new-paste')?.addEventListener('click', () => startNew(true));
    container.querySelector('#btn-qp-empty-paste')?.addEventListener('click', () => startNew(true));

    container.querySelector('#qp-search')?.addEventListener('input', (e) => {
      this._search = e.target.value;
      const caret = e.target.selectionStart;
      this._renderList(container);
      UIComponents.refreshIcons();
      const inp = container.querySelector('#qp-search');
      if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (_) {} }
    });
    container.querySelector('#qp-filter-level')?.addEventListener('change', (e) => { this._levelFilter = e.target.value; this._renderList(container); UIComponents.refreshIcons(); });
    container.querySelector('#qp-filter-status')?.addEventListener('change', (e) => { this._statusFilter = e.target.value; this._renderList(container); UIComponents.refreshIcons(); });

    container.querySelectorAll('.btn-qp-edit').forEach((b) => b.addEventListener('click', () => {
      const found = this._papers.find((p) => p.id === b.dataset.id);
      if (!found) return;
      this._editing = JSON.parse(JSON.stringify(found));
      if (!Array.isArray(this._editing.sections)) this._editing.sections = [];
      this._mode = 'editor';
      this._renderEditor(container);
      UIComponents.refreshIcons();
    }));

    container.querySelectorAll('.btn-qp-pdf').forEach((b) => b.addEventListener('click', () => {
      const found = this._papers.find((p) => p.id === b.dataset.id);
      if (found) this.exportQuestionPaperPdf(found, { isAnswerKey: false });
    }));

    container.querySelectorAll('.btn-qp-key').forEach((b) => b.addEventListener('click', () => {
      const found = this._papers.find((p) => p.id === b.dataset.id);
      if (found) this.exportQuestionPaperPdf(found, { isAnswerKey: true });
    }));

    container.querySelectorAll('.btn-qp-dup').forEach((b) => b.addEventListener('click', async () => {
      const found = this._papers.find((p) => p.id === b.dataset.id);
      if (!found) return;
      const copy = JSON.parse(JSON.stringify(found));
      copy.id = uid('qp');
      const curSet = String(copy.setLabel || 'SET A').toUpperCase();
      copy.setLabel = curSet.includes('A') ? 'SET B' : (curSet.includes('B') ? 'SET C' : (curSet.includes('C') ? 'SET D' : 'SET B'));
      copy.paperCode = generatePaperCode(copy);
      copy.status = 'draft';
      copy.updatedAt = new Date().toISOString();
      await dbService.upsert(TABLE, copy);
      UIComponents.showToast(`Duplicated as ${copy.setLabel} (${copy.paperCode})!`, 'success');
      await this.render(container);
    }));

    container.querySelectorAll('.btn-qp-del').forEach((b) => b.addEventListener('click', async () => {
      const found = this._papers.find((p) => p.id === b.dataset.id);
      if (!found) return;
      const ok = await UIComponents.confirm({
        title: `Delete Question Paper (${found.subject || 'Untitled'})?`,
        message: `Remove ${found.paperCode || ''} (${found.setLabel || 'SET A'}) permanently?`,
        confirmText: 'Delete',
        icon: 'trash-2'
      });
      if (!ok) return;
      await dbService.delete(TABLE, found.id);
      UIComponents.showToast('Question paper deleted.', 'info');
      await this.render(container);
    }));
  }

  /* ------------------------------------------------------------------ */
  /* VIEW 2: QUESTION PAPER EDITOR & LIVE A5 PREVIEW                    */
  /* ------------------------------------------------------------------ */
  static _renderEditor(container, focusPaste = false) {
    const p = this._editing;
    if (!p) return;
    const calcTotal = computePaperTotal(p);
    const maxM = Number(p.maxMarks || 0);
    const diff = Math.round((calcTotal - maxM) * 100) / 100;
    const matched = Math.abs(diff) < 0.01;
    const totalQs = countPaperQuestions(p);

    const matchedTt = (this._timetable || []).find((t) =>
      String(t.subject || '').trim().toLowerCase() === String(p.subject || '').trim().toLowerCase()
      && String(t.levelOrClass || '').trim().toLowerCase() === String(p.levelOrClass || '').trim().toLowerCase()
    );
    const ttOptions = (this._timetable || []).slice()
      .sort((a, b) => `${a.examDate || ''} ${a.levelOrClass || ''}`.localeCompare(`${b.examDate || ''} ${b.levelOrClass || ''}`))
      .map((t) => `<option value="${esc(t.id)}" ${matchedTt?.id === t.id ? 'selected' : ''}>${esc(formatDateDDMMYYYY(t.examDate))} &bull; ${esc(t.levelOrClass)} &bull; ${esc(t.subject)}</option>`)
      .join('');

    container.innerHTML = `
      <div class="qp-shell">
        <!-- Sticky Editor Header -->
        <div class="card qp-editor-bar">
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-back"><i data-lucide="arrow-left"></i> Library</button>
            <div>
              <div style="font-size:0.72rem; font-weight:800; color:var(--ind-brand, #1A659F); letter-spacing:0.06em; text-transform:uppercase;">${esc(p.paperCode || generatePaperCode(p))} &bull; ${esc(p.setLabel || 'SET A')}</div>
              <div style="font-weight:800; font-size:0.98rem;">${esc(p.subject ? p.subject.toUpperCase() : 'NEW QUESTION PAPER')}</div>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-toggle-preview"><i data-lucide="${this._showPreview ? 'eye-off' : 'eye'}"></i> ${this._showPreview ? 'Hide' : 'Show'} A5 Preview</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-export-key"><i data-lucide="key-round"></i> Answer Key</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-export-pdf"><i data-lucide="file-down"></i> Download A5 PDF</button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-qp-save"><i data-lucide="save"></i> Save Paper</button>
          </div>
        </div>

        <!-- Marks Validator Strip -->
        <div class="qp-validator ${matched ? 'is-ok' : 'is-warn'}">
          <div>
            <strong>${(p.sections || []).length}</strong> Section(s) &bull; <strong>${totalQs}</strong> Question(s) &bull; Calculated Marks: <strong>${calcTotal}</strong> / Target Max: <strong>${maxM}</strong>
          </div>
          <div style="font-weight:800; font-size:0.78rem;">
            ${matched ? 'MARKS MATCHED' : (diff > 0 ? `+${diff} MARKS OVER` : `${Math.abs(diff)} MARKS REMAINING`)}
          </div>
        </div>

        <div class="qp-workspace ${this._showPreview ? 'has-preview' : ''}">
          <!-- Left: Editor Column -->
          <div class="qp-editor-col">
            <!-- 1. Paper Metadata -->
            <div class="card qp-panel">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
                <h4 class="qp-panel-title">1. Paper Details &amp; Format</h4>
                ${ttOptions ? `
                  <select class="form-select" id="qp-pick-tt" style="height:34px; max-width:290px; border-radius:10px; font-size:0.78rem;">
                    <option value="">Auto-fill from Timetable...</option>
                    ${ttOptions}
                  </select>` : ''}
              </div>

              <div class="qp-form-grid">
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Exam Term / Title *</label>
                  <input type="text" class="form-input qp-meta" data-field="term" value="${esc(p.term || '')}">
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Subject *</label>
                  <input type="text" class="form-input qp-meta" data-field="subject" placeholder="e.g. FIQH / ENGLISH / ARABIC" value="${esc(p.subject || '')}">
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Level / Class *</label>
                  <input type="text" class="form-input qp-meta" data-field="levelOrClass" placeholder="e.g. Level 1" value="${esc(p.levelOrClass || '')}">
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Exam Date</label>
                  <input type="date" class="form-input qp-meta" data-field="examDate" value="${esc(p.examDate || '')}">
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Duration</label>
                  <input type="text" class="form-input qp-meta" data-field="duration" placeholder="e.g. 2 Hours" value="${esc(p.duration || '2 Hours')}">
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Max Marks</label>
                  <input type="number" class="form-input qp-meta" data-field="maxMarks" value="${esc(p.maxMarks ?? 100)}">
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Set Variant</label>
                  <select class="form-select qp-meta" data-field="setLabel">
                    ${['SET A', 'SET B', 'SET C', 'SET D', 'MAIN'].map((s) => `<option value="${s}" ${(p.setLabel || 'SET A') === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Paper Code</label>
                  <div style="display:flex; gap:6px;">
                    <input type="text" class="form-input qp-meta" data-field="paperCode" value="${esc(p.paperCode || '')}">
                    <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-auto-code" title="Auto-generate Paper Code"><i data-lucide="wand-2"></i></button>
                  </div>
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Status</label>
                  <select class="form-select qp-meta" data-field="status">
                    <option value="draft" ${(p.status || 'draft') === 'draft' ? 'selected' : ''}>Draft</option>
                    <option value="finalized" ${p.status === 'finalized' ? 'selected' : ''}>Finalized (Ready)</option>
                    <option value="printed" ${p.status === 'printed' ? 'selected' : ''}>Printed</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">Text Direction</label>
                  <select class="form-select qp-meta" data-field="textDirection">
                    <option value="auto" ${(p.textDirection || 'auto') === 'auto' ? 'selected' : ''}>Auto (EN / Arabic / BN)</option>
                    <option value="ltr" ${p.textDirection === 'ltr' ? 'selected' : ''}>Left to Right (LTR)</option>
                    <option value="rtl" ${p.textDirection === 'rtl' ? 'selected' : ''}>Right to Left (Arabic Paper)</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;">
                  <label class="form-label qp-lbl">A5 Font Density</label>
                  <select class="form-select qp-meta" data-field="fontScale">
                    <option value="compact" ${p.fontScale === 'compact' ? 'selected' : ''}>Compact (Fits More)</option>
                    <option value="standard" ${(p.fontScale || 'standard') === 'standard' ? 'selected' : ''}>Standard (Recommended)</option>
                    <option value="large" ${p.fontScale === 'large' ? 'selected' : ''}>Comfortable (Larger Text)</option>
                  </select>
                </div>
              </div>

              <div class="form-group" style="margin:10px 0 8px;">
                <label class="form-label qp-lbl">General Instructions (1 per line)</label>
                <textarea class="form-input qp-meta" data-field="instructions" rows="3" style="resize:vertical; line-height:1.4;">${esc(p.instructions ?? DEFAULT_INSTRUCTIONS)}</textarea>
              </div>

              <div style="display:flex; flex-wrap:wrap; gap:12px 16px; align-items:center; font-size:0.79rem; padding-top:4px; border-top:1px dashed var(--border-color, #cbd5e1);">
                <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-weight:600;">
                  <input type="checkbox" class="qp-meta-chk" data-field="showRegStrip" ${p.showRegStrip !== false ? 'checked' : ''}> Reg No. Strip (CIS26)
                </label>
                <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-weight:600;">
                  <input type="checkbox" class="qp-meta-chk" data-field="showWatermark" ${p.showWatermark !== false ? 'checked' : ''}> Logo Watermark
                </label>
                <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-weight:600;">
                  <input type="checkbox" class="qp-meta-chk" data-field="showBismillah" ${p.showBismillah ? 'checked' : ''}> Bismillah Header
                </label>
                <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-weight:600;">
                  <input type="checkbox" class="qp-meta-chk" data-field="arabicNumerals" ${p.arabicNumerals ? 'checked' : ''}> Arabic Numerals (١٢٣)
                </label>
                <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-weight:600;">
                  <input type="checkbox" class="qp-meta-chk" data-field="continuousNumbering" ${p.continuousNumbering ? 'checked' : ''}> Continuous Q. Nos
                </label>
                <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-weight:600;">
                  <input type="checkbox" class="qp-meta-chk" data-field="boldQuestions" ${p.boldQuestions ? 'checked' : ''}> Bold Questions
                </label>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-arabic-preset" title="Switch entire paper to Full Arabic RTL layout"><i data-lucide="languages"></i> Full Arabic Mode</button>
                <input type="text" class="form-input qp-meta" data-field="confidentialLabel" placeholder="Optional Stamp (e.g. CONFIDENTIAL)" value="${esc(p.confidentialLabel || '')}" style="max-width:210px; height:32px; font-size:0.78rem;">
              </div>
              ${p.textDirection === 'rtl' ? `
                <div class="form-group" style="margin:8px 0 0;">
                  <label class="form-label qp-lbl">Arabic Exam Title (Shown in RTL Letterhead)</label>
                  <input type="text" dir="rtl" class="form-input qp-meta" data-field="arabicTerm" placeholder="الامتحان النهائي — يناير ٢٠٢٧" value="${esc(p.arabicTerm || '')}">
                </div>` : ''}
            </div>

            <!-- 2. Smart Paste Box -->
            <div class="card qp-panel qp-paste-box">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                <div>
                  <h4 class="qp-panel-title" style="margin:0;">2. Smart Paste Questions</h4>
                  <p class="card-desc" style="margin:2px 0 0;">Paste raw questions from Word, PDF, Google Docs, or WhatsApp — auto-detects sections, MCQ options, marks <code>[5]</code>, <code>OR</code> choices, and Arabic text.</p>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-sample-ar"><i data-lucide="languages"></i> Arabic Sample</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-sample"><i data-lucide="sparkles"></i> EN Sample</button>
                </div>
              </div>
              <textarea id="qp-paste-input" class="form-input" rows="6" placeholder="PART A - Multiple Choice (5 x 1 = 5)&#10;1. What is the first pillar of Islam?&#10;a) Zakat  b) Shahadah  c) Hajj  d) Sawm&#10;&#10;PART B - Short Answer (3 x 5 = 15)&#10;1. Explain the fardh acts of Wudu. [5]&#10;OR&#10;2. Write five etiquettes of a student. [5]" style="width:100%; font-family:inherit; font-size:0.84rem; resize:vertical; line-height:1.45;">${esc(this._pasteText)}</textarea>
              <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; justify-content:flex-end;">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-parse-append"><i data-lucide="plus-circle"></i> Parse &amp; Append</button>
                <button type="button" class="btn btn-primary btn-sm" id="btn-qp-parse-replace"><i data-lucide="wand-2"></i> Parse &amp; Replace Sections</button>
              </div>
            </div>

            <!-- 3. Structured Sections & Questions Builder -->
            <div class="card qp-panel">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
                <h4 class="qp-panel-title" style="margin:0;">3. Sections &amp; Questions Builder</h4>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-qp-shuffle" title="Randomize question order inside every section"><i data-lucide="shuffle"></i> Shuffle Order</button>
                  <button type="button" class="btn btn-primary btn-sm" id="btn-qp-add-sec"><i data-lucide="plus"></i> Add Section</button>
                </div>
              </div>

              <div id="qp-sections-list" style="display:flex; flex-direction:column; gap:14px;">
                ${(p.sections || []).map((sec, sIdx) => `
                  <div class="qp-sec-card" data-sidx="${sIdx}">
                    <div class="qp-sec-head">
                      <div class="qp-sec-fields">
                        <input type="text" class="form-input qp-sec-inp" data-sidx="${sIdx}" data-field="code" value="${esc(sec.code || '')}" placeholder="PART A" style="width:92px; font-weight:800;">
                        <input type="text" class="form-input qp-sec-inp" data-sidx="${sIdx}" data-field="title" value="${esc(sec.title || '')}" placeholder="Section title (e.g. Short Answer)" style="flex:1; min-width:140px; font-weight:700;">
                        <select class="form-select qp-sec-inp" data-sidx="${sIdx}" data-field="type" style="width:128px;">
                          <option value="mcq" ${sec.type === 'mcq' ? 'selected' : ''}>MCQ</option>
                          <option value="short" ${(sec.type || 'short') === 'short' ? 'selected' : ''}>Short Answer</option>
                          <option value="long" ${sec.type === 'long' ? 'selected' : ''}>Long / Essay</option>
                          <option value="fill" ${sec.type === 'fill' ? 'selected' : ''}>Fill Blanks</option>
                        </select>
                      </div>
                      <div style="display:flex; gap:4px; align-items:center;">
                        <span class="badge badge-info" style="font-weight:800;">${esc(formatMarksFormula(sec))}</span>
                        <button type="button" class="btn btn-secondary btn-sm btn-sec-up" data-sidx="${sIdx}" title="Move Up" ${sIdx === 0 ? 'disabled' : ''}>&uarr;</button>
                        <button type="button" class="btn btn-secondary btn-sm btn-sec-down" data-sidx="${sIdx}" title="Move Down" ${sIdx === p.sections.length - 1 ? 'disabled' : ''}>&darr;</button>
                        <button type="button" class="btn btn-secondary btn-sm btn-sec-del" data-sidx="${sIdx}" style="color:#ef4444;" title="Delete Section"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
                      </div>
                    </div>

                    <div class="qp-sec-sub">
                      <input type="text" class="form-input qp-sec-inp" data-sidx="${sIdx}" data-field="instruction" value="${esc(sec.instruction || '')}" placeholder="Section instruction (e.g. Answer any FOUR questions)" style="flex:1; min-width:160px; height:32px; font-size:0.78rem;">
                      <label style="font-size:0.74rem; display:inline-flex; align-items:center; gap:4px; white-space:nowrap;">
                        Any <input type="number" min="0" class="form-input qp-sec-inp" data-sidx="${sIdx}" data-field="answerAny" value="${esc(sec.answerAny || 0)}" style="width:52px; height:30px; padding:2px 6px; font-size:0.78rem;">
                      </label>
                      <label style="font-size:0.74rem; display:inline-flex; align-items:center; gap:4px; white-space:nowrap;">
                        × Marks <input type="number" min="0" step="0.5" class="form-input qp-sec-inp" data-sidx="${sIdx}" data-field="marksEach" value="${esc(sec.marksEach || 0)}" style="width:56px; height:30px; padding:2px 6px; font-size:0.78rem;">
                      </label>
                    </div>

                    <div class="qp-qs-list">
                      ${(sec.questions || []).map((q, qIdx) => `
                        <div class="qp-q-row">
                          <div class="qp-q-top">
                            <span class="qp-q-num">Q${qIdx + 1}</span>
                            <textarea class="form-input qp-q-inp" dir="auto" data-sidx="${sIdx}" data-qidx="${qIdx}" data-field="text" rows="2" placeholder="Type or paste question text (English, Arabic, or Bangla)..." style="flex:1; resize:vertical; font-size:0.84rem; line-height:1.4;">${esc(q.text || '')}</textarea>
                            <div class="qp-q-side">
                              <input type="number" min="0" step="0.5" class="form-input qp-q-inp" data-sidx="${sIdx}" data-qidx="${qIdx}" data-field="marks" value="${esc(q.marks ?? 1)}" title="Marks" style="width:54px; height:32px; text-align:center; font-weight:800; padding:2px 4px;">
                              <div style="display:flex; gap:2px;">
                                <button type="button" class="btn btn-secondary btn-sm btn-q-up" data-sidx="${sIdx}" data-qidx="${qIdx}" style="padding:3px 6px; font-size:0.72rem;" ${qIdx === 0 ? 'disabled' : ''}>&uarr;</button>
                                <button type="button" class="btn btn-secondary btn-sm btn-q-down" data-sidx="${sIdx}" data-qidx="${qIdx}" style="padding:3px 6px; font-size:0.72rem;" ${qIdx === sec.questions.length - 1 ? 'disabled' : ''}>&darr;</button>
                                <button type="button" class="btn btn-secondary btn-sm btn-q-del" data-sidx="${sIdx}" data-qidx="${qIdx}" style="padding:3px 6px; color:#ef4444;" title="Delete"><i data-lucide="x" style="width:12px;height:12px;"></i></button>
                              </div>
                            </div>
                          </div>

                          ${(sec.type === 'mcq' || (q.options || []).some(Boolean)) ? `
                            <div class="qp-mcq-grid">
                              ${[0, 1, 2, 3].map((oi) => `
                                <input type="text" class="form-input qp-q-opt" dir="auto" data-sidx="${sIdx}" data-qidx="${qIdx}" data-opt="${oi}" value="${esc((q.options || [])[oi] || '')}" placeholder="Option ${String.fromCharCode(65 + oi)}" style="height:30px; font-size:0.78rem;">
                              `).join('')}
                            </div>` : ''}

                          <div class="qp-q-extras">
                            <input type="text" class="form-input qp-q-inp" dir="auto" data-sidx="${sIdx}" data-qidx="${qIdx}" data-field="answerKey" value="${esc(q.answerKey || '')}" placeholder="Secret Answer Key / Scheme note (prints on Answer Key PDF only)" style="flex:1; min-width:160px; height:28px; font-size:0.75rem;">
                            <label style="font-size:0.72rem; display:inline-flex; align-items:center; gap:4px; white-space:nowrap;">
                              Lines <input type="number" min="0" max="12" class="form-input qp-q-inp" data-sidx="${sIdx}" data-qidx="${qIdx}" data-field="answerLines" value="${esc(q.answerLines || 0)}" style="width:46px; height:26px; padding:2px 4px; font-size:0.74rem;">
                            </label>
                            <label style="font-size:0.72rem; display:inline-flex; align-items:center; gap:4px; white-space:nowrap; cursor:pointer;">
                              <input type="checkbox" class="qp-q-chk" data-sidx="${sIdx}" data-qidx="${qIdx}" data-field="orWithNext" ${q.orWithNext ? 'checked' : ''}> OR next
                            </label>
                          </div>
                        </div>
                      `).join('')}
                      <button type="button" class="btn btn-secondary btn-sm btn-q-add" data-sidx="${sIdx}" style="align-self:flex-start;"><i data-lucide="plus"></i> Add Question to ${esc(sec.code || 'Section')}</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>

          <!-- Right: Live A5 Preview Column -->
          ${this._showPreview ? `
            <div class="qp-preview-col">
              <div class="qp-preview-label">
                <span>LIVE A5 PREVIEW (148 × 210 mm &bull; Anek Font)</span>
                <span class="badge badge-info">${esc(p.setLabel || 'SET A')}</span>
              </div>
              <div class="qp-a5-frame" id="qp-live-preview">
                ${this._buildA5PaperHtml(p, { isAnswerKey: false, previewMode: true })}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    this._bindEditorEvents(container);
    if (focusPaste) {
      setTimeout(() => container.querySelector('#qp-paste-input')?.focus(), 80);
    }
  }

  static _refreshPreviewOnly(container) {
    const pv = container.querySelector('#qp-live-preview');
    if (pv && this._editing) {
      pv.innerHTML = this._buildA5PaperHtml(this._editing, { isAnswerKey: false, previewMode: true });
    }
    // Update validator bar without losing input focus
    const p = this._editing;
    if (!p) return;
    const calcTotal = computePaperTotal(p);
    const maxM = Number(p.maxMarks || 0);
    const diff = Math.round((calcTotal - maxM) * 100) / 100;
    const matched = Math.abs(diff) < 0.01;
    const bar = container.querySelector('.qp-validator');
    if (bar) {
      bar.classList.toggle('is-ok', matched);
      bar.classList.toggle('is-warn', !matched);
      bar.innerHTML = `
        <div><strong>${(p.sections || []).length}</strong> Section(s) &bull; <strong>${countPaperQuestions(p)}</strong> Question(s) &bull; Calculated Marks: <strong>${calcTotal}</strong> / Target Max: <strong>${maxM}</strong></div>
        <div style="font-weight:800; font-size:0.78rem;">${matched ? 'MARKS MATCHED' : (diff > 0 ? `+${diff} MARKS OVER` : `${Math.abs(diff)} MARKS REMAINING`)}</div>`;
    }
  }

  static _bindEditorEvents(container) {
    const p = this._editing;
    if (!p) return;

    container.querySelector('#btn-qp-back')?.addEventListener('click', () => {
      this._mode = 'list';
      this._editing = null;
      this.render(container);
    });

    container.querySelector('#btn-qp-toggle-preview')?.addEventListener('click', () => {
      this._showPreview = !this._showPreview;
      this._renderEditor(container);
      UIComponents.refreshIcons();
    });

    container.querySelector('#qp-pick-tt')?.addEventListener('change', (e) => {
      const t = (this._timetable || []).find((x) => x.id === e.target.value);
      if (!t) return;
      p.term = t.term || p.term;
      p.examStream = t.examStream || p.examStream;
      p.examDate = t.examDate || p.examDate;
      p.levelOrClass = t.levelOrClass || p.levelOrClass;
      p.subject = t.subject || p.subject;
      p.duration = calcDurationLabel(t.startTime, t.endTime);
      p.maxMarks = Number(t.maxMarks ?? p.maxMarks ?? 100);
      p.passMarks = Number(t.passMarks ?? p.passMarks ?? 33);
      p.paperCode = generatePaperCode(p);
      this._renderEditor(container);
      UIComponents.refreshIcons();
      UIComponents.showToast(`Auto-filled from timetable: ${t.levelOrClass} — ${t.subject}.`, 'success');
    });

    container.querySelector('#btn-qp-auto-code')?.addEventListener('click', () => {
      p.paperCode = generatePaperCode(p);
      this._renderEditor(container);
      UIComponents.refreshIcons();
    });

    // Metadata fields
    container.querySelectorAll('.qp-meta').forEach((el) => {
      const handler = () => {
        const f = el.dataset.field;
        p[f] = el.type === 'number' ? Number(el.value || 0) : el.value;
        if (f === 'subject' || f === 'levelOrClass') {
          const autoMatch = (this._timetable || []).find((t) =>
            String(t.subject || '').trim().toLowerCase() === String(p.subject || '').trim().toLowerCase()
            && String(t.levelOrClass || '').trim().toLowerCase() === String(p.levelOrClass || '').trim().toLowerCase()
          );
          if (autoMatch) {
            p.examDate = autoMatch.examDate || p.examDate;
            p.duration = calcDurationLabel(autoMatch.startTime, autoMatch.endTime);
            p.maxMarks = Number(autoMatch.maxMarks ?? p.maxMarks ?? 100);
            p.term = autoMatch.term || p.term;
            p.examStream = autoMatch.examStream || p.examStream;
            p.paperCode = generatePaperCode(p);
            const dateInp = container.querySelector('.qp-meta[data-field="examDate"]');
            const durInp = container.querySelector('.qp-meta[data-field="duration"]');
            const maxInp = container.querySelector('.qp-meta[data-field="maxMarks"]');
            const termInp = container.querySelector('.qp-meta[data-field="term"]');
            const codeInp = container.querySelector('.qp-meta[data-field="paperCode"]');
            if (dateInp) dateInp.value = p.examDate;
            if (durInp) durInp.value = p.duration;
            if (maxInp) maxInp.value = p.maxMarks;
            if (termInp) termInp.value = p.term;
            if (codeInp) codeInp.value = p.paperCode;
          }
        }
        if (f === 'setLabel') p.paperCode = generatePaperCode(p);
        if (f === 'textDirection') {
          if (p.textDirection === 'rtl') {
            p.showBismillah = true;
            p.arabicNumerals = true;
            if (!p.arabicTerm) p.arabicTerm = 'الامتحان النهائي — يناير ٢٠٢٧';
            if (!p.instructions || p.instructions === DEFAULT_INSTRUCTIONS) p.instructions = DEFAULT_ARABIC_INSTRUCTIONS;
          }
          this._renderEditor(container);
          UIComponents.refreshIcons();
          return;
        }
        this._refreshPreviewOnly(container);
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    });
    container.querySelector('#btn-qp-arabic-preset')?.addEventListener('click', () => {
      p.textDirection = 'rtl';
      p.showBismillah = true;
      p.arabicNumerals = true;
      p.arabicTerm = p.arabicTerm || 'الامتحان النهائي — يناير ٢٠٢٧';
      p.instructions = DEFAULT_ARABIC_INSTRUCTIONS;
      this._renderEditor(container);
      UIComponents.refreshIcons();
      UIComponents.showToast('Full Arabic RTL layout enabled!', 'success');
    });
    container.querySelectorAll('.qp-meta-chk').forEach((el) => {
      el.addEventListener('change', () => {
        p[el.dataset.field] = el.checked;
        this._refreshPreviewOnly(container);
      });
    });

    // Smart Paste
    const pasteEl = container.querySelector('#qp-paste-input');
    pasteEl?.addEventListener('input', () => { this._pasteText = pasteEl.value; });

    container.querySelector('#btn-qp-sample-ar')?.addEventListener('click', () => {
      p.textDirection = 'rtl';
      p.showBismillah = true;
      p.arabicNumerals = true;
      p.arabicTerm = p.arabicTerm || 'الامتحان النهائي — يناير ٢٠٢٧';
      p.instructions = DEFAULT_ARABIC_INSTRUCTIONS;
      this._pasteText = [
        'القسم الأول - اختر الإجابة الصحيحة (3 × 1 = 3)',
        '١. كم عدد فرائض الوضوء؟',
        'أ) ثلاثة',
        'ب) أربعة',
        'ج) خمسة',
        'د) ستة',
        'الإجابة: ب',
        '٢. ما هي أول صلاة تُصلّى في اليوم؟',
        'أ) الظهر',
        'ب) العصر',
        'ج) الفجر',
        'د) العشاء',
        'الإجابة: ج',
        '',
        'القسم الثاني - أجب عن سؤال واحد فقط (1 × 5 = 5)',
        '١. بيّن شروط صحة الصلاة باختصار. [5]',
        'أو',
        '٢. اذكر خمسة من آداب طالب العلم تجاه أستاذه. [5]'
      ].join('\n');
      this._renderEditor(container);
      UIComponents.refreshIcons();
    });

    container.querySelector('#btn-qp-sample')?.addEventListener('click', () => {
      this._pasteText = [
        'PART A - Multiple Choice Questions (3 x 1 = 3)',
        '1. How many fardh acts are there in Wudu?',
        'a) Three  b) Four  c) Five  d) Six',
        'Ans: b',
        '2. Which prayer is offered before sunrise?',
        'a) Dhuhr  b) Asr  c) Fajr  d) Isha',
        'Ans: c',
        '3. What is the first month of the Islamic calendar?',
        'a) Ramadan  b) Muharram  c) Safar  d) Rajab',
        'Ans: b',
        '',
        'PART B - Short Answer Questions (2 x 5 = 10)',
        '1. Explain the conditions (Shurut) of Salah in brief. [5]',
        'OR',
        '2. Describe five etiquettes of a student towards teachers. [5]'
      ].join('\n');
      if (pasteEl) pasteEl.value = this._pasteText;
    });

    const runParse = (replace) => {
      const text = (pasteEl?.value || '').trim();
      if (!text) {
        UIComponents.showToast('Paste your questions first.', 'warning');
        return;
      }
      const parsed = parsePastedQuestions(text);
      if (!parsed.length) {
        UIComponents.showToast('Could not detect any questions. Try numbering them (1. ...).', 'warning');
        return;
      }
      p.sections = replace ? parsed : [...(p.sections || []), ...parsed];
      const qCnt = parsed.reduce((s, x) => s + x.questions.length, 0);
      this._pasteText = '';
      this._renderEditor(container);
      UIComponents.refreshIcons();
      UIComponents.showToast(`Parsed ${parsed.length} section(s) and ${qCnt} question(s)!`, 'success');
    };
    container.querySelector('#btn-qp-parse-append')?.addEventListener('click', () => runParse(false));
    container.querySelector('#btn-qp-parse-replace')?.addEventListener('click', () => runParse(true));

    // Add / Shuffle sections
    container.querySelector('#btn-qp-add-sec')?.addEventListener('click', () => {
      const nextCode = `PART ${String.fromCharCode(65 + (p.sections?.length || 0))}`;
      p.sections = p.sections || [];
      p.sections.push({
        id: uid('sec'),
        code: nextCode,
        title: 'Short Answer Questions',
        instruction: 'Answer all questions.',
        type: 'short',
        answerAny: 0,
        marksEach: 0,
        questions: [{ id: uid('q'), text: '', marks: 2, options: [], answerKey: '', answerLines: 0, orWithNext: false }]
      });
      this._renderEditor(container);
      UIComponents.refreshIcons();
    });

    container.querySelector('#btn-qp-shuffle')?.addEventListener('click', () => {
      (p.sections || []).forEach((sec) => {
        const arr = sec.questions || [];
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        arr.forEach((q) => { q.orWithNext = false; });
      });
      this._renderEditor(container);
      UIComponents.refreshIcons();
      UIComponents.showToast('Question order shuffled inside every section!', 'success');
    });

    // Section inputs & actions
    container.querySelectorAll('.qp-sec-inp').forEach((el) => {
      const handler = () => {
        const s = p.sections[Number(el.dataset.sidx)];
        if (!s) return;
        const f = el.dataset.field;
        s[f] = el.type === 'number' ? Number(el.value || 0) : el.value;
        if (f === 'type') {
          this._renderEditor(container);
          UIComponents.refreshIcons();
          return;
        }
        this._refreshPreviewOnly(container);
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    });

    container.querySelectorAll('.btn-sec-up').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.sidx);
      if (i > 0) { [p.sections[i - 1], p.sections[i]] = [p.sections[i], p.sections[i - 1]]; this._renderEditor(container); UIComponents.refreshIcons(); }
    }));
    container.querySelectorAll('.btn-sec-down').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.sidx);
      if (i < p.sections.length - 1) { [p.sections[i + 1], p.sections[i]] = [p.sections[i], p.sections[i + 1]]; this._renderEditor(container); UIComponents.refreshIcons(); }
    }));
    container.querySelectorAll('.btn-sec-del').forEach((b) => b.addEventListener('click', () => {
      p.sections.splice(Number(b.dataset.sidx), 1);
      this._renderEditor(container);
      UIComponents.refreshIcons();
    }));

    // Question inputs & actions
    container.querySelectorAll('.qp-q-inp').forEach((el) => {
      el.addEventListener('input', () => {
        const q = p.sections[Number(el.dataset.sidx)]?.questions?.[Number(el.dataset.qidx)];
        if (!q) return;
        const f = el.dataset.field;
        q[f] = el.type === 'number' ? Number(el.value || 0) : el.value;
        this._refreshPreviewOnly(container);
      });
    });
    container.querySelectorAll('.qp-q-opt').forEach((el) => {
      el.addEventListener('input', () => {
        const q = p.sections[Number(el.dataset.sidx)]?.questions?.[Number(el.dataset.qidx)];
        if (!q) return;
        q.options = q.options || ['', '', '', ''];
        q.options[Number(el.dataset.opt)] = el.value;
        this._refreshPreviewOnly(container);
      });
    });
    container.querySelectorAll('.qp-q-chk').forEach((el) => {
      el.addEventListener('change', () => {
        const q = p.sections[Number(el.dataset.sidx)]?.questions?.[Number(el.dataset.qidx)];
        if (!q) return;
        q[el.dataset.field] = el.checked;
        this._refreshPreviewOnly(container);
      });
    });

    container.querySelectorAll('.btn-q-add').forEach((b) => b.addEventListener('click', () => {
      const s = p.sections[Number(b.dataset.sidx)];
      if (!s) return;
      s.questions = s.questions || [];
      const defMarks = Number(s.marksEach || 0) || (s.type === 'mcq' ? 1 : (s.type === 'long' ? 10 : 2));
      s.questions.push({
        id: uid('q'),
        text: '',
        marks: defMarks,
        options: s.type === 'mcq' ? ['', '', '', ''] : [],
        answerKey: '',
        answerLines: 0,
        orWithNext: false
      });
      this._renderEditor(container);
      UIComponents.refreshIcons();
    }));
    container.querySelectorAll('.btn-q-up').forEach((b) => b.addEventListener('click', () => {
      const qs = p.sections[Number(b.dataset.sidx)]?.questions || [];
      const i = Number(b.dataset.qidx);
      if (i > 0) { [qs[i - 1], qs[i]] = [qs[i], qs[i - 1]]; this._renderEditor(container); UIComponents.refreshIcons(); }
    }));
    container.querySelectorAll('.btn-q-down').forEach((b) => b.addEventListener('click', () => {
      const qs = p.sections[Number(b.dataset.sidx)]?.questions || [];
      const i = Number(b.dataset.qidx);
      if (i < qs.length - 1) { [qs[i + 1], qs[i]] = [qs[i], qs[i + 1]]; this._renderEditor(container); UIComponents.refreshIcons(); }
    }));
    container.querySelectorAll('.btn-q-del').forEach((b) => b.addEventListener('click', () => {
      const qs = p.sections[Number(b.dataset.sidx)]?.questions || [];
      qs.splice(Number(b.dataset.qidx), 1);
      this._renderEditor(container);
      UIComponents.refreshIcons();
    }));

    // Save / Export PDF / Answer Key
    container.querySelector('#btn-qp-save')?.addEventListener('click', async () => {
      if (!String(p.subject || '').trim()) {
        UIComponents.showToast('Please enter the Subject name before saving.', 'warning');
        return;
      }
      if (!p.paperCode) p.paperCode = generatePaperCode(p);
      p.updatedAt = new Date().toISOString();
      await dbService.upsert(TABLE, p);
      UIComponents.showToast(`Saved "${p.subject}" (${p.paperCode}) to cloud!`, 'success');
      const idx = this._papers.findIndex((x) => x.id === p.id);
      if (idx >= 0) this._papers[idx] = JSON.parse(JSON.stringify(p));
      else this._papers.unshift(JSON.parse(JSON.stringify(p)));
    });

    container.querySelector('#btn-qp-export-pdf')?.addEventListener('click', () => {
      this.exportQuestionPaperPdf(p, { isAnswerKey: false });
    });
    container.querySelector('#btn-qp-export-key')?.addEventListener('click', () => {
      this.exportQuestionPaperPdf(p, { isAnswerKey: true });
    });
  }

  /* ------------------------------------------------------------------ */
  /* GLOBAL-STANDARD A5 QUESTION PAPER HTML BUILDER (B&W • EN & AR RTL) */
  /* Classic University / Board Examination Layout (Portrait 148×210mm) */
  /* ------------------------------------------------------------------ */
  static _buildA5PaperHtml(paper, { isAnswerKey = false, previewMode = false } = {}) {
    const scale = paper.fontScale || 'standard';
    const isRtlPaper = paper.textDirection === 'rtl';
    const useArNum = Boolean(paper.arabicNumerals || false);
    const fmtNum = (n) => (useArNum ? toArabicDigits(n) : String(n));
    const qWeight = paper.boldQuestions ? '800' : '600';
    const baseFs = scale === 'compact' ? '9.2pt' : (scale === 'large' ? '11.4pt' : '10.3pt');
    const qFs = scale === 'compact' ? (isRtlPaper ? '10.8pt' : '9.5pt') : (scale === 'large' ? (isRtlPaper ? '14pt' : '12pt') : (isRtlPaper ? '12.6pt' : '10.8pt'));
    const optFs = scale === 'compact' ? (isRtlPaper ? '9.8pt' : '8.8pt') : (scale === 'large' ? (isRtlPaper ? '12.2pt' : '10.8pt') : (isRtlPaper ? '11.2pt' : '9.8pt'));
    const dirAttr = isRtlPaper ? 'rtl' : 'ltr';
    const fontStack = isRtlPaper
      ? "'Noto Naskh Arabic','Amiri','Traditional Arabic','Anek Malayalam',serif"
      : "'Anek Malayalam','Noto Sans Bengali','Noto Naskh Arabic','Amiri','Traditional Arabic',system-ui,sans-serif";

    const instrLines = String(paper.instructions || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const code = paper.paperCode || generatePaperCode(paper);
    const setRaw = String(paper.setLabel || 'SET A').toUpperCase();
    const setDisplay = isRtlPaper ? (ARABIC_SET_MAP[setRaw] || setRaw) : setRaw;
    const stampText = isAnswerKey
      ? (isRtlPaper ? 'سري — نموذج الإجابة وسلم التصحيح' : 'CONFIDENTIAL — ANSWER KEY / MARKING SCHEME')
      : (paper.confidentialLabel || '').trim();

    const dayEn = getDayName(paper.examDate);
    const dayLabel = isRtlPaper ? (ARABIC_WEEKDAYS[dayEn] || dayEn) : dayEn;
    const dateStr = paper.examDate
      ? `${fmtNum(formatDateDDMMYYYY(paper.examDate))}${dayLabel ? ` (${dayLabel})` : ''}`
      : '—';

    const cleanLevelRaw = String(paper.levelOrClass || '—').trim().toUpperCase();
    const cleanLevel = isRtlPaper ? (ARABIC_LEVEL_MAP[cleanLevelRaw] || cleanLevelRaw) : cleanLevelRaw;
    const cleanSubject = String(paper.subject || '—').trim().toUpperCase();
    const cleanTerm = isRtlPaper
      ? ((paper.arabicTerm || '').trim() || (hasArabicScript(paper.term) ? paper.term : 'الامتحان النهائي — يناير ٢٠٢٧'))
      : String(paper.term || 'Official Examination').trim().toUpperCase();
    const durationDisp = fmtNum(paper.duration || (isRtlPaper ? 'ساعتان' : '2 Hours'));
    const maxMarksDisp = fmtNum(paper.maxMarks ?? 100);

    const L = isRtlPaper ? {
      regNo: 'رقم التسجيل :',
      instTitle: 'كلية ثيبة غاردن للدراسات المتكاملة',
      instSub: 'THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES • TGCIS-MAJHIKHANDA',
      subject: 'المادة :',
      date: 'التاريخ :',
      levelHdr: 'المستوى',
      time: 'الزمن :',
      maxMarks: 'الدرجة العظمى :',
      instrHdr: 'تعليمات للطلاب :',
      orWord: '(أو)',
      ansPrefix: 'الإجابة : ',
      endPaper: isAnswerKey ? 'انتهى نموذج الإجابة' : 'انتهت الأسئلة',
      footerMid: 'صفحة ٠١ من ٠١',
      controller: 'مراقب الامتحانات'
    } : {
      regNo: 'REG. NO.:',
      instTitle: 'THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES',
      instSub: 'TGCIS-MAJHIKHANDA • Run by: Thaiba Heritage, Kolkata',
      subject: 'SUBJECT:',
      date: 'DATE:',
      levelHdr: 'CLASS / LEVEL',
      time: 'TIME:',
      maxMarks: 'MAX. MARKS:',
      instrHdr: 'Instructions to Candidates:',
      orWord: '(OR)',
      ansPrefix: 'Ans: ',
      endPaper: isAnswerKey ? 'END OF ANSWER KEY' : 'END OF QUESTION PAPER',
      footerMid: 'PAGE 01 OF 01',
      controller: 'Controller of Examinations'
    };

    let runningQ = 0;
    const sectionsHtml = (paper.sections || []).map((sec) => {
      const qs = Array.isArray(sec.questions) ? sec.questions : [];
      const formula = fmtNum(formatMarksFormula(sec));
      const secHeading = [sec.code, sec.title].filter(Boolean).join(isRtlPaper ? ' — ' : ' : ');
      const secHeadingDisp = isRtlPaper ? secHeading : secHeading.toUpperCase();

      const qHtml = qs.map((q, qi) => {
        runningQ += 1;
        const qDisplayNo = fmtNum(paper.continuousNumbering ? runningQ : (qi + 1));
        const qText = String(q.text || '').trim();
        const isAr = isRtlPaper || (paper.textDirection !== 'ltr' && hasArabicScript(qText));
        const opts = (q.options || []).map((o) => String(o || '').trim()).filter(Boolean);
        const linesCount = Math.min(12, Math.max(0, Number(q.answerLines || 0)));

        const ruledLines = !isAnswerKey && linesCount > 0
          ? `<div style="margin-top:4px; padding-${isAr ? 'right' : 'left'}:20px;">${Array.from({ length: linesCount }).map(() => `<div style="border-bottom:0.75px dotted #666666; height:16px;"></div>`).join('')}</div>`
          : '';

        const optsHtml = opts.length
          ? `<div style="display:grid; grid-template-columns:1fr 1fr; gap:2.5px 14px; margin:3.5px 0 0 ${isAr ? '0' : '20px'}; margin-right:${isAr ? '20px' : '0'}; font-size:${optFs}; color:#000000; line-height:1.45;" dir="${isAr ? 'rtl' : 'ltr'}">
              ${opts.map((opt, oi) => `<div><span style="font-weight:800;">(${isAr ? (ARABIC_OPT_LETTERS[oi] || String.fromCharCode(97 + oi)) : String.fromCharCode(97 + oi)})</span> ${esc(opt)}</div>`).join('')}
            </div>`
          : '';

        const keyHtml = isAnswerKey && (q.answerKey || '').trim()
          ? `<div style="margin:3.5px 0 0 ${isAr ? '0' : '20px'}; margin-right:${isAr ? '20px' : '0'}; padding:3px 7px; background:#f2f2f2; border-${isAr ? 'right' : 'left'}:2px solid #000000; font-size:8pt; color:#000000; font-weight:700;" dir="auto">${esc(L.ansPrefix)}${esc(q.answerKey)}</div>`
          : '';

        const orDiv = q.orWithNext && qi < qs.length - 1
          ? `<div style="text-align:center; font-size:${isRtlPaper ? '8.5pt' : '7.5pt'}; font-weight:900; letter-spacing:${isRtlPaper ? '0' : '0.2em'}; color:#000000; margin:4.5px 0 3px;">${esc(L.orWord)}</div>`
          : '';

        return `
          <div style="break-inside:avoid; page-break-inside:avoid; margin-bottom:${scale === 'compact' ? '7px' : '10px'};">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px;" dir="${isAr ? 'rtl' : 'ltr'}">
              <div style="flex:1; display:flex; gap:7px; align-items:flex-start; font-size:${qFs}; line-height:${isAr ? '1.65' : '1.48'}; color:#000000;">
                <span style="font-weight:900; flex-shrink:0; min-width:20px;">${esc(qDisplayNo)}.</span>
                <div style="flex:1; white-space:pre-line; font-weight:${qWeight};" dir="auto">${esc(qText || (isRtlPaper ? '(اكتب نص السؤال)' : '(Enter question text)'))}</div>
              </div>
              <span style="font-size:${isRtlPaper ? '10.2pt' : '9.6pt'}; font-weight:900; color:#000000; white-space:nowrap; flex-shrink:0; min-width:32px; text-align:${isAr ? 'left' : 'right'}; padding-top:1px;">(${esc(fmtNum(q.marks ?? 0))})</span>
            </div>
            ${optsHtml}
            ${keyHtml}
            ${ruledLines}
          </div>
          ${orDiv}`;
      }).join('');

      return `
        <div style="margin-top:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; border-top:1.5px solid #000000; border-bottom:1.5px solid #000000; background:#efefef; padding:5.5px 8px; margin-bottom:9px; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
            <div style="min-width:0;">
              <div style="font-size:${isRtlPaper ? '11.4pt' : '10.4pt'}; font-weight:900; color:#000000; letter-spacing:${isRtlPaper ? '0' : '0.03em'}; -webkit-text-stroke:0.15px #000000;">${esc(secHeadingDisp || (isRtlPaper ? 'القسم' : 'SECTION'))}</div>
              ${sec.instruction ? `<div style="font-size:${isRtlPaper ? '9.2pt' : '8.2pt'}; font-weight:600; color:#111111; font-style:${isRtlPaper ? 'normal' : 'italic'}; margin-top:1px;">${esc(sec.instruction)}</div>` : ''}
            </div>
            <div style="font-size:${isRtlPaper ? '10.2pt' : '9.8pt'}; font-weight:900; color:#000000; white-space:nowrap; flex-shrink:0;" dir="ltr">(${esc(formula)})</div>
          </div>
          ${qHtml}
        </div>`;
    }).join('');

    return `
      <div dir="${dirAttr}" style="position:relative; box-sizing:border-box; width:100%; display:flex; flex-direction:column; justify-content:space-between; ${previewMode ? 'min-height:100%; padding:14px 14px 10px;' : 'min-height:185mm; padding:4px 5px 4px;'} font-family:${fontStack}; font-size:${baseFs}; color:#000000; background:#ffffff; -webkit-print-color-adjust:exact; print-color-adjust:exact;">
        ${paper.showWatermark !== false ? `<div style="filter:grayscale(100%) contrast(1.1);">${renderPdfWatermarkImg(0.028, 155)}</div>` : ''}

        <div style="position:relative; z-index:1; flex:1;">
          ${paper.showBismillah ? `<div style="text-align:center; font-family:'Amiri','Noto Naskh Arabic','Traditional Arabic',serif; font-size:11.5pt; font-weight:700; color:#000000; margin-bottom:4px; line-height:1.3;">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>` : ''}

          <!-- Top Control Strip (Rock-solid table boxes for CIS26 + 4 digits) -->
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; color:#000000;">
            ${(!isAnswerKey && paper.showRegStrip !== false) ? `
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-weight:900; font-size:${isRtlPaper ? '9pt' : '8pt'}; white-space:nowrap;">${esc(L.regNo)}</span>
                <table dir="ltr" style="border-collapse:collapse; margin:0; padding:0;">
                  <tr>
                    <td style="border:1.3px solid #000000; background:#ededed; padding:0 6px; height:19px; font-weight:900; font-size:8.8pt; letter-spacing:0.06em; text-align:center; vertical-align:middle; -webkit-print-color-adjust:exact; print-color-adjust:exact;">CIS26</td>
                    <td style="border:1.3px solid #000000; width:19px; height:19px; background:#ffffff;">&nbsp;</td>
                    <td style="border:1.3px solid #000000; width:19px; height:19px; background:#ffffff;">&nbsp;</td>
                    <td style="border:1.3px solid #000000; width:19px; height:19px; background:#ffffff;">&nbsp;</td>
                    <td style="border:1.3px solid #000000; width:19px; height:19px; background:#ffffff;">&nbsp;</td>
                  </tr>
                </table>
              </div>
            ` : `<div dir="ltr"><span style="font-weight:800; font-size:7.6pt;">${esc(code)}</span></div>`}
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
              <span dir="ltr" style="font-size:6.8pt; font-weight:800; color:#111111;">${esc(code)}</span>
              <span style="display:inline-block; padding:2px 8px; border:1.4px solid #000000; font-size:${isRtlPaper ? '8.8pt' : '8.2pt'}; font-weight:900; background:#ededed; -webkit-print-color-adjust:exact; print-color-adjust:exact;">${esc(setDisplay)}</span>
            </div>
          </div>

          <!-- Classic Board Letterhead (Bigger & Bolder Print-Grade) -->
          <div style="border-top:2.4px solid #000000; border-bottom:1.5px solid #000000; padding:8px 4px 8px; text-align:center; margin-bottom:2px;">
            <div style="display:flex; align-items:center; justify-content:center; gap:10px;">
              <img src="${esc(TMS_LOGO.getCustomLogo())}" alt="TGCIS" style="width:42px; height:42px; object-fit:contain; flex-shrink:0; filter:grayscale(100%) contrast(1.45);" />
              <div style="text-align:center;">
                <div style="font-size:${isRtlPaper ? '14.5pt' : '11.6pt'}; font-weight:900; color:#000000; line-height:1.15; letter-spacing:${isRtlPaper ? '0' : '0.02em'}; -webkit-text-stroke:0.28px #000000;">${esc(L.instTitle)}</div>
                <div style="font-size:${isRtlPaper ? '6.6pt' : '7.5pt'}; font-weight:800; color:#000000; letter-spacing:0.055em; text-transform:uppercase; margin-top:2px;" dir="ltr">${esc(L.instSub)}</div>
              </div>
            </div>
            <div style="margin-top:6px; display:inline-block; border-bottom:1.8px solid #000000; padding:0 14px 2px; font-size:${isRtlPaper ? '11.8pt' : '10.1pt'}; font-weight:900; letter-spacing:${isRtlPaper ? '0' : '0.05em'}; color:#000000; -webkit-text-stroke:0.2px #000000;">${esc(cleanTerm)}</div>
          </div>

          ${stampText ? `<div style="text-align:center; font-size:${isRtlPaper ? '8.5pt' : '7.8pt'}; font-weight:900; letter-spacing:${isRtlPaper ? '0' : '0.12em'}; text-transform:uppercase; color:#000000; background:#f2f2f2; border:1px dashed #000000; padding:2.5px 6px; margin:5px 0 3px;">${esc(stampText)}</div>` : ''}

          <!-- Balanced Board Exam Metadata Band (Table for rock-solid vertical lines) -->
          <table style="width:100%; border-collapse:collapse; border-bottom:2px solid #000000; margin-bottom:8px; color:#000000;">
            <tr>
              <td style="padding:6px 6px 6px 2px; vertical-align:middle; width:43%; font-size:${isRtlPaper ? '9.6pt' : '8.7pt'}; line-height:1.45;">
                <div><span style="font-weight:800;">${esc(L.subject)}</span> <strong style="font-size:${isRtlPaper ? '11.8pt' : '11.2pt'}; font-weight:900; -webkit-text-stroke:0.2px #000000;">${esc(cleanSubject)}</strong></div>
                <div><span style="font-weight:800;">${esc(L.date)}</span> <strong style="font-weight:800;">${esc(dateStr)}</strong></div>
              </td>
              <td style="border-left:1.2px solid #000000; border-right:1.2px solid #000000; padding:5px 8px; text-align:center; vertical-align:middle; width:24%;">
                <div style="font-size:${isRtlPaper ? '7.8pt' : '7pt'}; font-weight:800; letter-spacing:${isRtlPaper ? '0' : '0.07em'};">${esc(L.levelHdr)}</div>
                <div style="font-size:${isRtlPaper ? '11.4pt' : '10.8pt'}; font-weight:900; line-height:1.15; -webkit-text-stroke:0.18px #000000;">${esc(cleanLevel)}</div>
              </td>
              <td style="padding:6px 2px 6px 6px; vertical-align:middle; width:33%; text-align:${isRtlPaper ? 'left' : 'right'}; font-size:${isRtlPaper ? '9.6pt' : '8.7pt'}; line-height:1.45;">
                <div><span style="font-weight:800;">${esc(L.time)}</span> <strong style="font-weight:900;">${esc(durationDisp)}</strong></div>
                <div><span style="font-weight:800;">${esc(L.maxMarks)}</span> <strong style="font-size:${isRtlPaper ? '11.4pt' : '10.8pt'}; font-weight:900; -webkit-text-stroke:0.18px #000000;">${esc(maxMarksDisp)}</strong></div>
              </td>
            </tr>
          </table>

          ${(!isAnswerKey && instrLines.length) ? `
            <div style="margin-bottom:9px; padding:0 2px; font-size:${isRtlPaper ? '9.2pt' : '8.1pt'}; color:#000000; line-height:${isRtlPaper ? '1.55' : '1.42'};">
              <div style="font-weight:900; font-size:${isRtlPaper ? '9.6pt' : '8.2pt'}; text-transform:${isRtlPaper ? 'none' : 'uppercase'}; letter-spacing:${isRtlPaper ? '0' : '0.05em'}; margin-bottom:2px;">${esc(L.instrHdr)}</div>
              <ol style="margin:0; padding-${isRtlPaper ? 'right' : 'left'}:18px;">
                ${instrLines.map((ln) => `<li style="margin-bottom:1.5px; font-weight:600;">${esc(ln)}</li>`).join('')}
              </ol>
            </div>
          ` : ''}

          <!-- Sections & Questions -->
          ${sectionsHtml || `<div style="text-align:center; padding:26px 12px; color:#555555; font-size:9.5pt;">${isRtlPaper ? 'الصق أو أضف الأسئلة لإنشاء الورقة.' : 'Paste or add questions to build your A5 question paper.'}</div>`}

          <!-- End Marker -->
          <div style="margin-top:16px; text-align:center; font-size:${isRtlPaper ? '10pt' : '8.6pt'}; font-weight:900; letter-spacing:${isRtlPaper ? '0' : '0.16em'}; color:#000000;">
            &mdash;&mdash;&nbsp; * &nbsp;${esc(L.endPaper)}&nbsp; * &nbsp;&mdash;&mdash;
          </div>
        </div>

        <!-- Bottom Pinned Footer (Preview; Print uses running @page margin boxes) -->
        <div class="qp-inflow-footer" style="position:relative; z-index:1; margin-top:14px; padding-top:5px; border-top:1.2px solid #000000; display:flex; justify-content:space-between; align-items:center; font-size:${isRtlPaper ? '8.4pt' : '7.8pt'}; color:#000000;">
          <span dir="ltr" style="font-weight:800;">${esc(code)}</span>
          <span style="font-weight:900; letter-spacing:${isRtlPaper ? '0' : '0.06em'};">${esc(L.footerMid)}</span>
          <span style="font-weight:900;">${esc(L.controller)}</span>
        </div>
      </div>`;
  }

  static exportQuestionPaperPdf(paper, { isAnswerKey = false } = {}) {
    if (!paper) return;
    const isRtlPaper = paper.textDirection === 'rtl';
    const html = this._buildA5PaperHtml(paper, { isAnswerKey, previewMode: false });
    const rawCode = paper.paperCode || generatePaperCode(paper);
    const code = rawCode.replace(/[^a-z0-9-]+/gi, '-');
    const safeCodeCss = rawCode.replace(/["\\]/g, '');
    const tag = isAnswerKey ? 'AnswerKey' : 'QuestionPaper';
    const leftTxt = isRtlPaper ? 'مراقب الامتحانات' : safeCodeCss;
    const rightTxt = isRtlPaper ? safeCodeCss : 'Controller of Examinations';
    const pageCounterExpr = isRtlPaper
      ? (paper.arabicNumerals ? '"صفحة " counter(page, arabic-indic) " من " counter(pages, arabic-indic)' : '"صفحة " counter(page, decimal-leading-zero) " من " counter(pages, decimal-leading-zero)')
      : '"PAGE " counter(page, decimal-leading-zero) " OF " counter(pages, decimal-leading-zero)';
    const footerFont = isRtlPaper ? "'Noto Naskh Arabic','Amiri','Anek Malayalam',serif" : "'Anek Malayalam',system-ui,sans-serif";

    const printStyles = `
      @import url('https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Noto+Naskh+Arabic:wght@400;600;700&display=swap');
      @media print {
        .qp-inflow-footer { display: none !important; }
        .tms-pdf-sheet {
          min-height: auto !important;
          padding: 0 !important;
          border: none !important;
          box-shadow: none !important;
        }
      }
      @page {
        size: A5 portrait;
        margin: 6mm 6mm 12mm 6mm;
        @bottom-left {
          content: "${leftTxt}";
          font-family: ${footerFont};
          font-size: 7.8pt;
          font-weight: 800;
          color: #000000;
          border-top: 1px solid #000000;
          padding-top: 3px;
          vertical-align: top;
          white-space: nowrap;
        }
        @bottom-center {
          content: ${pageCounterExpr};
          font-family: ${footerFont};
          font-size: 8pt;
          font-weight: 900;
          letter-spacing: ${isRtlPaper ? '0' : '0.06em'};
          color: #000000;
          border-top: 1px solid #000000;
          padding-top: 3px;
          vertical-align: top;
          white-space: nowrap;
        }
        @bottom-right {
          content: "${rightTxt}";
          font-family: ${footerFont};
          font-size: 7.8pt;
          font-weight: 800;
          color: #000000;
          border-top: 1px solid #000000;
          padding-top: 3px;
          vertical-align: top;
          white-space: nowrap;
        }
      }
    `;
    exportPdf(
      `${paper.subject || 'Exam'} — ${isAnswerKey ? 'Answer Key' : 'Question Paper'} (A5)`,
      html,
      {
        filename: `${tag}-${code}-A5`,
        category: 'EXM',
        pageSize: 'A5',
        orientation: 'portrait',
        showHeader: false,
        showFooter: false,
        showSerialStrip: false,
        styles: printStyles
      }
    );
  }
}

export default QuestionPaperModule;
