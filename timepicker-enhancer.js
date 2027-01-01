/**
 * THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Universal Circular Clock Time Picker
 * INDUCCION-style analog clock modal themed in TGCIS Royal Blue (#1A659F / #0B2239 / #38BDF8),
 * with full Light & Dark Hall Mode support.
 * Auto-enhances every <input type="time"> (skipping readonly/disabled fields).
 */

const CLOCK_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;

let activeOverlay = null;

function ensureStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('tgcis-timepicker-styles')) return;
  const style = document.createElement('style');
  style.id = 'tgcis-timepicker-styles';
  style.textContent = `
.tgcis-time-wrap {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 128px;
  max-width: 100%;
}
.tgcis-time-wrap.is-inline {
  width: auto;
  flex: 0 0 auto;
  min-width: 132px;
}
.tgcis-time-trigger {
  width: 100%;
  min-width: 128px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  background: #FFFFFF;
  border: 1.5px solid #E2E8F0;
  border-radius: 9999px;
  padding: 8px 12px 8px 14px;
  min-height: 40px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;
  font-size: 0.88rem;
  font-weight: 600;
  color: #0F172A;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.tgcis-time-trigger > span:first-child {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: clip;
  flex-shrink: 0;
}
.tgcis-time-trigger:hover {
  border-color: #1A659F;
}
.tgcis-time-trigger:focus-visible {
  outline: none;
  border-color: #1A659F;
  box-shadow: 0 0 0 3px rgba(26, 101, 159, 0.16);
}
.tgcis-time-trigger.is-placeholder {
  color: #94A3B8;
  font-weight: 500;
}
.tgcis-time-trigger.is-readonly {
  background: #F1F5F9;
  color: #475569;
  cursor: default;
}
.tgcis-time-trigger-icon {
  color: #1A659F;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}
@media (max-width: 600px) {
  .tgcis-time-wrap:not(.is-inline),
  .tgcis-time-wrap:not(.is-inline) .tgcis-time-trigger {
    min-width: 0;
  }
  .tgcis-time-trigger {
    padding: 8px 10px 8px 11px;
    font-size: 0.82rem;
    gap: 5px;
  }
}
.tgcis-tp-overlay {
  position: fixed;
  inset: 0;
  z-index: 999999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(11, 34, 57, 0.42);
  backdrop-filter: blur(4px);
  animation: tgcisTpFade 0.16s ease;
}
@keyframes tgcisTpFade {
  from { opacity: 0; }
  to { opacity: 1; }
}
.tgcis-tp-card {
  width: min(336px, 100%);
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 26px;
  padding: 20px 22px 18px;
  box-shadow: 0 24px 60px rgba(11, 34, 57, 0.24);
  font-family: 'Anek Malayalam', system-ui, -apple-system, sans-serif;
  color: #0F172A;
  user-select: none;
  -webkit-user-select: none;
}
.tgcis-tp-kicker {
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #1A659F;
  margin-bottom: 12px;
}
.tgcis-tp-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 18px;
}
.tgcis-tp-readout {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tgcis-tp-digit {
  min-width: 60px;
  height: 52px;
  border-radius: 14px;
  border: 1.5px solid #E2E8F0;
  background: #F8FAFC;
  color: #0F172A;
  font-family: inherit;
  font-size: 1.65rem;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.16s ease;
}
.tgcis-tp-digit.is-active {
  background: #EEF5FA;
  border-color: #1A659F;
  color: #1A659F;
}
.tgcis-tp-colon {
  font-size: 1.5rem;
  font-weight: 800;
  color: #64748B;
}
.tgcis-tp-ampm {
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid #E2E8F0;
  background: #F8FAFC;
}
.tgcis-tp-ampm button {
  border: none;
  background: transparent;
  padding: 5px 10px;
  font-family: inherit;
  font-size: 0.72rem;
  font-weight: 800;
  color: #64748B;
  cursor: pointer;
  transition: all 0.15s ease;
}
.tgcis-tp-ampm button.is-active {
  background: #1A659F;
  color: #FFFFFF;
}
.tgcis-tp-badge {
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: linear-gradient(135deg, #1A659F, #0F4C81);
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 18px rgba(26, 101, 159, 0.3);
  flex-shrink: 0;
}
.tgcis-tp-clock {
  position: relative;
  width: 232px;
  height: 232px;
  border-radius: 50%;
  background: #F4F8FC;
  border: 1px solid #E2E8F0;
  margin: 0 auto 18px;
  touch-action: none;
  cursor: pointer;
}
.tgcis-tp-center-dot {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #1A659F;
  transform: translate(-50%, -50%);
  z-index: 3;
}
.tgcis-tp-hand {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 2.5px;
  height: 88px;
  background: #1A659F;
  transform-origin: center bottom;
  border-radius: 2px;
  z-index: 2;
  pointer-events: none;
}
.tgcis-tp-hand-knob {
  position: absolute;
  left: 50%;
  top: -18px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #1A659F;
  transform: translateX(-50%);
  box-shadow: 0 6px 16px rgba(26, 101, 159, 0.38);
}
.tgcis-tp-num {
  position: absolute;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.84rem;
  font-weight: 700;
  color: #0F172A;
  transform: translate(-50%, -50%);
  z-index: 4;
  pointer-events: none;
  transition: color 0.12s ease;
}
.tgcis-tp-num.is-selected {
  color: #FFFFFF;
  font-weight: 800;
}
.tgcis-tp-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid #E2E8F0;
  padding-top: 12px;
  gap: 8px;
}
.tgcis-tp-btn-text {
  border: none;
  background: transparent;
  padding: 7px 10px;
  font-family: inherit;
  font-size: 0.86rem;
  font-weight: 700;
  color: #64748B;
  cursor: pointer;
  border-radius: 10px;
}
.tgcis-tp-btn-text:hover {
  background: #F1F5F9;
  color: #0F172A;
}
.tgcis-tp-btn-apply {
  border: none;
  background: linear-gradient(135deg, #1A659F, #0F4C81);
  color: #FFFFFF;
  padding: 9px 22px;
  border-radius: 9999px;
  font-family: inherit;
  font-size: 0.88rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 8px 18px rgba(26, 101, 159, 0.28);
}
.tgcis-tp-btn-apply:hover {
  filter: brightness(1.06);
}

/* Dark Hall Mode */
html.dark-hall-mode .tgcis-time-trigger,
body.dark-hall-mode .tgcis-time-trigger {
  background: #141C27;
  border-color: #263549;
  color: #F8FAFC;
}
html.dark-hall-mode .tgcis-time-trigger.is-readonly,
body.dark-hall-mode .tgcis-time-trigger.is-readonly {
  background: #0F1722;
  color: #94A3B8;
}
html.dark-hall-mode .tgcis-time-trigger-icon,
body.dark-hall-mode .tgcis-time-trigger-icon {
  color: #38BDF8;
}
html.dark-hall-mode .tgcis-tp-card,
body.dark-hall-mode .tgcis-tp-card {
  background: #111822;
  border-color: #263549;
  color: #F8FAFC;
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.55);
}
html.dark-hall-mode .tgcis-tp-kicker,
body.dark-hall-mode .tgcis-tp-kicker {
  color: #7DD3FC;
}
html.dark-hall-mode .tgcis-tp-digit,
body.dark-hall-mode .tgcis-tp-digit {
  background: #141C27;
  border-color: #263549;
  color: #F8FAFC;
}
html.dark-hall-mode .tgcis-tp-digit.is-active,
body.dark-hall-mode .tgcis-tp-digit.is-active {
  background: rgba(26, 101, 159, 0.25);
  border-color: #38BDF8;
  color: #BAE6FD;
}
html.dark-hall-mode .tgcis-tp-ampm,
body.dark-hall-mode .tgcis-tp-ampm {
  background: #141C27;
  border-color: #263549;
}
html.dark-hall-mode .tgcis-tp-ampm button,
body.dark-hall-mode .tgcis-tp-ampm button {
  color: #94A3B8;
}
html.dark-hall-mode .tgcis-tp-ampm button.is-active,
body.dark-hall-mode .tgcis-tp-ampm button.is-active {
  background: #1A659F;
  color: #FFFFFF;
}
html.dark-hall-mode .tgcis-tp-clock,
body.dark-hall-mode .tgcis-tp-clock {
  background: #141C27;
  border-color: #263549;
}
html.dark-hall-mode .tgcis-tp-num,
body.dark-hall-mode .tgcis-tp-num {
  color: #E2E8F0;
}
html.dark-hall-mode .tgcis-tp-footer,
body.dark-hall-mode .tgcis-tp-footer {
  border-top-color: #263549;
}
html.dark-hall-mode .tgcis-tp-btn-text:hover,
body.dark-hall-mode .tgcis-tp-btn-text:hover {
  background: #1B2635;
  color: #F8FAFC;
}
`;
  document.head.appendChild(style);
}

function parseHHMM(val) {
  const m = String(val || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return { hour12: 9, minute: 0, ampm: 'AM', hasVal: false };
  const h24 = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute: min, ampm, hasVal: true };
}

function toDisplay12(val) {
  const p = parseHHMM(val);
  if (!p.hasVal) return 'Select time';
  return `${String(p.hour12).padStart(2, '0')}:${String(p.minute).padStart(2, '0')} ${p.ampm}`;
}

function toValue24(hour12, minute, ampm) {
  let h24 = Number(hour12) % 12;
  if (ampm === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function closeActivePicker() {
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeOverlay) closeActivePicker();
  });
}

export function openTimePickerModal(input, syncTrigger) {
  ensureStyles();
  closeActivePicker();

  const parsed = parseHHMM(input.value);
  let hour12 = parsed.hasVal ? parsed.hour12 : 9;
  let minute = parsed.hasVal ? parsed.minute : 0;
  let ampm = parsed.hasVal ? parsed.ampm : 'AM';
  let mode = 'hour'; // 'hour' | 'minute'

  const overlay = document.createElement('div');
  overlay.className = 'tgcis-tp-overlay';
  overlay.innerHTML = `
    <div class="tgcis-tp-card" role="dialog" aria-modal="true" aria-label="Select Time">
      <div class="tgcis-tp-kicker">SELECT TIME</div>
      <div class="tgcis-tp-top">
        <div class="tgcis-tp-readout">
          <button type="button" class="tgcis-tp-digit is-active" data-tp-mode="hour">09</button>
          <span class="tgcis-tp-colon">:</span>
          <button type="button" class="tgcis-tp-digit" data-tp-mode="minute">00</button>
          <div class="tgcis-tp-ampm">
            <button type="button" data-tp-ampm="AM">AM</button>
            <button type="button" data-tp-ampm="PM">PM</button>
          </div>
        </div>
        <div class="tgcis-tp-badge">${CLOCK_ICON_SVG}</div>
      </div>
      <div class="tgcis-tp-clock" data-tp-clock>
        <div class="tgcis-tp-hand" data-tp-hand><div class="tgcis-tp-hand-knob"></div></div>
        <div class="tgcis-tp-center-dot"></div>
        <div data-tp-nums></div>
      </div>
      <div class="tgcis-tp-footer">
        <button type="button" class="tgcis-tp-btn-text" data-tp-clear>Clear</button>
        <div style="display:flex; gap:6px; align-items:center;">
          <button type="button" class="tgcis-tp-btn-text" data-tp-cancel>Cancel</button>
          <button type="button" class="tgcis-tp-btn-apply" data-tp-apply>Apply</button>
        </div>
      </div>
    </div>
  `;

  const hrBtn = overlay.querySelector('[data-tp-mode="hour"]');
  const minBtn = overlay.querySelector('[data-tp-mode="minute"]');
  const amBtn = overlay.querySelector('[data-tp-ampm="AM"]');
  const pmBtn = overlay.querySelector('[data-tp-ampm="PM"]');
  const clockEl = overlay.querySelector('[data-tp-clock]');
  const handEl = overlay.querySelector('[data-tp-hand]');
  const numsEl = overlay.querySelector('[data-tp-nums]');

  const RADIUS = 88;
  const CENTER = 116;

  const renderDial = () => {
    hrBtn.textContent = String(hour12).padStart(2, '0');
    minBtn.textContent = String(minute).padStart(2, '0');
    hrBtn.classList.toggle('is-active', mode === 'hour');
    minBtn.classList.toggle('is-active', mode === 'minute');
    amBtn.classList.toggle('is-active', ampm === 'AM');
    pmBtn.classList.toggle('is-active', ampm === 'PM');

    const deg = mode === 'hour' ? (hour12 % 12) * 30 : minute * 6;
    handEl.style.transform = `translate(-50%, -100%) rotate(${deg}deg)`;

    const labels = mode === 'hour'
      ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
      : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

    numsEl.innerHTML = labels.map((num, idx) => {
      const ang = (idx * 30 - 90) * (Math.PI / 180);
      const x = CENTER + RADIUS * Math.cos(ang);
      const y = CENTER + RADIUS * Math.sin(ang);
      const isSel = mode === 'hour' ? (hour12 === num) : (minute === num);
      const txt = mode === 'hour' ? String(num) : String(num).padStart(2, '0');
      return `<span class="tgcis-tp-num ${isSel ? 'is-selected' : ''}" style="left:${x}px; top:${y}px;">${txt}</span>`;
    }).join('');
  };

  const applyPointer = (clientX, clientY) => {
    const rect = clockEl.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    let angle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
    if (angle < 0) angle += 360;
    if (mode === 'hour') {
      const step = Math.round(angle / 30) % 12;
      hour12 = step === 0 ? 12 : step;
    } else {
      minute = Math.round(angle / 6) % 60;
    }
    renderDial();
  };

  let dragging = false;
  clockEl.addEventListener('pointerdown', (e) => {
    dragging = true;
    clockEl.setPointerCapture?.(e.pointerId);
    applyPointer(e.clientX, e.clientY);
  });
  clockEl.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    applyPointer(e.clientX, e.clientY);
  });
  clockEl.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    if (mode === 'hour') {
      mode = 'minute';
      renderDial();
    }
  });

  hrBtn.addEventListener('click', () => { mode = 'hour'; renderDial(); });
  minBtn.addEventListener('click', () => { mode = 'minute'; renderDial(); });
  amBtn.addEventListener('click', () => { ampm = 'AM'; renderDial(); });
  pmBtn.addEventListener('click', () => { ampm = 'PM'; renderDial(); });

  overlay.querySelector('[data-tp-clear]').addEventListener('click', () => {
    input.value = '';
    syncTrigger();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    closeActivePicker();
  });
  overlay.querySelector('[data-tp-cancel]').addEventListener('click', closeActivePicker);
  overlay.querySelector('[data-tp-apply]').addEventListener('click', () => {
    input.value = toValue24(hour12, minute, ampm);
    syncTrigger();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    closeActivePicker();
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeActivePicker();
  });

  renderDial();
  document.body.appendChild(overlay);
  activeOverlay = overlay;
}

export function enhanceTimePicker(input) {
  if (!input || input.dataset.tgcisTpEnhanced === '1') return;
  if (input.type !== 'time') return;
  ensureStyles();

  input.dataset.tgcisTpEnhanced = '1';
  const origInlineWidth = input.style.width || '';
  const parentStyle = input.parentElement ? window.getComputedStyle(input.parentElement) : null;
  const isInFlexRow = Boolean(parentStyle && (parentStyle.display === 'flex' || parentStyle.display === 'inline-flex') && !String(parentStyle.flexDirection || '').startsWith('column'));
  const wantInline = origInlineWidth === 'auto' || isInFlexRow;

  const wrap = document.createElement('div');
  wrap.className = 'tgcis-time-wrap' + (wantInline ? ' is-inline' : '');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'tgcis-time-trigger';

  const textSpan = document.createElement('span');
  const iconSpan = document.createElement('span');
  iconSpan.className = 'tgcis-time-trigger-icon';
  iconSpan.innerHTML = CLOCK_ICON_SVG;

  trigger.appendChild(textSpan);
  trigger.appendChild(iconSpan);

  const syncTrigger = () => {
    const val = input.value || '';
    textSpan.textContent = toDisplay12(val);
    trigger.classList.toggle('is-placeholder', !val);
    const ro = input.hasAttribute('readonly') || input.disabled;
    trigger.classList.toggle('is-readonly', ro);
  };

  // Intercept programmatic .value updates so auto-detected times update trigger immediately!
  const protoDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if (protoDesc && protoDesc.set && protoDesc.get) {
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() { return protoDesc.get.call(this); },
      set(v) {
        protoDesc.set.call(this, v);
        syncTrigger();
      }
    });
  }

  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  wrap.appendChild(trigger);
  input.style.display = 'none';
  syncTrigger();

  trigger.addEventListener('click', () => {
    if (input.hasAttribute('readonly') || input.disabled) return;
    openTimePickerModal(input, syncTrigger);
  });
  input.addEventListener('change', syncTrigger);
  input.addEventListener('input', syncTrigger);
}

export function enhanceAllTimePickers(root = document) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('input[type="time"]:not([data-tgcis-tp-enhanced="1"])').forEach(enhanceTimePicker);
}

let observerStarted = false;
export function startGlobalTimePickerObserver() {
  if (typeof MutationObserver === 'undefined' || observerStarted) return;
  observerStarted = true;
  enhanceAllTimePickers(document);
  const obs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches && node.matches('input[type="time"]')) enhanceTimePicker(node);
        else if (node.querySelectorAll) enhanceAllTimePickers(node);
      }
    }
  });
  obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
}
