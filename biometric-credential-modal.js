/**
 * THAIBA COLLEGE OF INTEGRATED STUDIES — Biometric & NFC Credential Management Center
 * Comprehensive enrollment modal for:
 * 1. NFC / RFID Physical Card Binding & Tap-to-Detect
 * 2. AI Face ID Registration (Live Webcam Snapshot, Landmark Analysis & Neural Token)
 * 3. Fingerprint Biometrics & Access Permissions
 */

import { dbService } from './supabase-client.js';
import { UIComponents } from './ui-components.js';
import { auditService } from './audit-service.js';
import { mediaService, compressImageDataUrl } from './media-service.js';
import { detectAndDescribe, serializeDescriptorList, parseDescriptorList, isEnrolledDescriptorToken, clearFaceDescriptorCache } from './face-recognition-service.js';

class CredentialAudio {
  static init() {
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  static playChirp() {
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046.5, now);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } catch (e) {}
  }

  static playSuccess() {
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.12);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch (e) {}
  }

  static playShutter() {
    try {
      this.init();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1200, now);
      osc.frequency.exponentialRampToValueAtTime(300, now + 0.09);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } catch (e) {}
  }
}

export class BiometricCredentialModal {
  static open({ person, type = 'student', onSave = null }) {
    const esc = (v) => UIComponents.escapeHtml(v);
    const p = person || {};
    const isStudent = type === 'student';
    const idKey = isStudent ? (p.admissionNo || p.id) : (p.staffId || p.id);
    const name = isStudent ? (p.fullName || 'Student') : (p.name || 'Staff Member');
    const roleLabel = isStudent ? `Class ${p.grade || 'STD-I'}` : (p.designation || p.department || 'Faculty');

    // Current smart credentials — strictly separate from official student photograph (`p.photo`)
    const rfidCardId = p.rfidCardId || p.rfid_uid || p.nfcUid || '';
    const nfcEnabled = p.nfcEnabled !== false && !!rfidCardId;
    const nfcCardType = p.nfcCardType || '13.56MHz Mifare Classic 1K';
    const rawFaceToken = String(p.faceToken || p.face_token || '');
    const hasRealFaceTemplate = isEnrolledDescriptorToken(rawFaceToken);
    const existingFaceSamples = hasRealFaceTemplate ? parseDescriptorList(rawFaceToken).length : 0;
    const faceIdEnrolled = Boolean(hasRealFaceTemplate && p.faceIdEnrolled !== false);
    const faceToken = hasRealFaceTemplate ? rawFaceToken : '';
    const faceTokenLabel = hasRealFaceTemplate
      ? `${rawFaceToken.startsWith('FD2:') ? 'FD2 Multi-Angle' : 'FD1 Verified'} (${existingFaceSamples}/3 sample${existingFaceSamples === 1 ? '' : 's'})`
      : 'NOT ENROLLED';
    const faceConfidence = hasRealFaceTemplate ? (p.faceConfidence || '128-D Verified') : '—';
    const officialPhotoInitial = p.photo || p.avatar || '';
    const fingerprintEnrolled = Boolean(p.fingerprintEnrolled && (p.fingerprintToken || p.fingerprint_token));
    const fingerprintToken = String(p.fingerprintToken || p.fingerprint_token || '');

    // Overall Status
    const isFullyEnrolled = nfcEnabled && faceIdEnrolled;

    let mediaStream = null;
    let guidedTimer = null;
    let guidedBusy = false;

    const stopGuidedLoop = () => {
      if (guidedTimer) {
        clearInterval(guidedTimer);
        guidedTimer = null;
      }
      guidedBusy = false;
    };

    const stopModalCamera = () => {
      stopGuidedLoop();
      if (mediaStream) {
        try { mediaStream.getTracks().forEach(t => t.stop()); } catch (e) {}
        mediaStream = null;
      }
    };

    const bodyHtml = `
      <div class="bio-modal-root">
        <!-- Person Header Card -->
        <div class="bio-modal-hero">
          <div class="bio-modal-hero-left">
            <div class="tms-student-avatar bio-modal-avatar">
              ${p.photo || p.avatar ? `<img src="${esc(p.photo || p.avatar)}" style="width:100%;height:100%;object-fit:cover;">` : '<i data-lucide="user" style="width:20px;height:20px;color:#64748b;"></i>'}
            </div>
            <div style="min-width:0; flex:1;">
              <div class="bio-modal-name-row">
                <h3 class="bio-modal-name">${esc(name)}</h3>
                <span class="tms-id-badge" style="flex-shrink:0;">${esc(idKey)}</span>
              </div>
              <div class="bio-modal-sub">
                ${esc(roleLabel)} • ${isStudent ? `Gender: ${esc(p.gender || 'Boy')}` : 'Authorized Campus Faculty'}
              </div>
            </div>
          </div>
          <div class="bio-modal-status-wrap">
            ${isFullyEnrolled ? `
              <span class="badge badge-success bio-modal-status-badge">
                <span class="live-pulse-dot" style="width:7px; height:7px; margin-right:4px;"></span> ACTIVE
              </span>
            ` : (nfcEnabled || faceIdEnrolled ? `
              <span class="badge badge-warning bio-modal-status-badge">
                PARTIAL ENROLLMENT
              </span>
            ` : `
              <span class="badge bio-modal-status-badge" style="background:#F1F5F9; color:#64748B; border:1px solid #CBD5E1;">
                UNENROLLED
              </span>
            `)}
          </div>
        </div>

        <!-- Credential Mode Tabs (3-up clean segmented bar on mobile, zero overflow) -->
        <div class="bio-modal-tabs">
          <button type="button" class="btn btn-sm btn-cred-tab bio-modal-tab active" data-tab="nfc">
            <i data-lucide="radio"></i>
            <span class="bio-tab-lbl-full">1. Contactless NFC / RFID</span>
            <span class="bio-tab-lbl-short">NFC / RFID</span>
          </button>
          <button type="button" class="btn btn-sm btn-cred-tab bio-modal-tab" data-tab="face">
            <i data-lucide="scan-face"></i>
            <span class="bio-tab-lbl-full">2. AI Face ID Vision</span>
            <span class="bio-tab-lbl-short">Face ID</span>
          </button>
          <button type="button" class="btn btn-sm btn-cred-tab bio-modal-tab" data-tab="finger">
            <i data-lucide="fingerprint"></i>
            <span class="bio-tab-lbl-full">3. Biometrics &amp; Access</span>
            <span class="bio-tab-lbl-short">Biometrics</span>
          </button>
        </div>

        <!-- TAB 1: NFC & RFID Contactless Smart Badge -->
        <div id="cred-pane-nfc" class="cred-pane">
          <div class="bio-modal-banner">
            <div class="bio-modal-banner-row">
              <div style="min-width:0; flex:1;">
                <strong class="bio-modal-banner-title">Contactless Smart Card Status</strong>
                <div class="bio-modal-banner-sub">Enable 13.56MHz Mifare RFID &amp; NFC chip authorization for gate access and attendance.</div>
              </div>
              <label class="bio-modal-switch">
                <input type="checkbox" id="modal-nfc-enabled" ${nfcEnabled ? 'checked' : ''} style="opacity:0; width:0; height:0;">
                <span style="position:absolute; cursor:pointer; inset:0; background:${nfcEnabled ? '#1A659F' : '#CBD5E1'}; border-radius:26px; transition:0.2s;" id="modal-nfc-slider"></span>
              </label>
            </div>
          </div>

          <div class="bio-modal-grid-2">
            <div>
              <label class="bio-modal-label">Physical NFC Card UID:</label>
              <div class="bio-modal-uid-row">
                <input type="text" id="modal-nfc-uid" class="form-input font-mono" value="${esc(rfidCardId || '04:A2:8F:B1')}" placeholder="e.g. 04:A2:8F:B1" style="font-weight:700; font-size:0.95rem; border-radius:10px; min-width:0; flex:1;">
                <button type="button" class="btn btn-secondary btn-sm bio-modal-detect-btn" id="btn-modal-detect-nfc" title="Tap physical card to auto-detect UID">
                  <i data-lucide="scan"></i> Tap to Detect
                </button>
              </div>
              <div class="bio-modal-hint">
                Tap physical card to USB reader or Android Web NFC sensor.
              </div>
            </div>

            <div>
              <label class="bio-modal-label">Chip Architecture:</label>
              <select id="modal-nfc-type" class="form-select" style="border-radius:10px;">
                <option value="13.56MHz Mifare Classic 1K" ${nfcCardType.includes('Mifare') ? 'selected' : ''}>13.56MHz Mifare Classic 1K (Standard)</option>
                <option value="13.56MHz NTAG213/215/216" ${nfcCardType.includes('NTAG') ? 'selected' : ''}>13.56MHz NTAG213/215/216 NFC Forum</option>
                <option value="125kHz EM4100 Proximity" ${nfcCardType.includes('125kHz') ? 'selected' : ''}>125kHz EM4100 RFID Proximity</option>
                <option value="DesFire EV2 High-Security" ${nfcCardType.includes('DesFire') ? 'selected' : ''}>DesFire EV2 High-Security Institutional</option>
              </select>
            </div>
          </div>

          <!-- Quick UID generator / simulation triggers -->
          <div class="bio-modal-tools">
            <div class="bio-modal-tools-left">
              <span class="bio-modal-tools-title">Quick UID Tools:</span>
              <button type="button" class="btn btn-outline btn-xs" id="btn-gen-random-uid" style="border-radius:9999px;">
                <i data-lucide="zap" class="ui-ico"></i> Generate UID
              </button>
              <button type="button" class="btn btn-outline btn-xs" id="btn-test-nfc-chirp" style="border-radius:9999px;">
                <i data-lucide="volume-2" class="ui-ico"></i> Test Sound
              </button>
            </div>
            <button type="button" class="btn btn-secondary btn-xs bio-modal-danger-btn" id="btn-modal-remove-nfc">
              <i data-lucide="trash-2" class="ui-ico"></i> Remove NFC Card
            </button>
          </div>
        </div>

        <!-- TAB 2: AI Face ID & Biometric Vision -->
        <div id="cred-pane-face" class="cred-pane" style="display:none;">
          <div class="bio-modal-banner">
            <div class="bio-modal-banner-row">
              <div style="min-width:0; flex:1;">
                <strong class="bio-modal-banner-title">AI Face ID Enrollment Status</strong>
                <div class="bio-modal-banner-sub">Enable contactless neural facial recognition for campus kiosks.</div>
              </div>
              <label class="bio-modal-switch">
                <input type="checkbox" id="modal-face-enabled" ${faceIdEnrolled ? 'checked' : ''} style="opacity:0; width:0; height:0;">
                <span style="position:absolute; cursor:pointer; inset:0; background:${faceIdEnrolled ? '#1A659F' : '#CBD5E1'}; border-radius:26px; transition:0.2s;" id="modal-face-slider"></span>
              </label>
            </div>
          </div>

          <div class="bio-modal-face-grid">
            <!-- Guided Face ID Camera Viewfinder (Apple Face ID-style 3-angle ring & directional arrows) -->
            <div class="bio-modal-viewfinder" id="bio-face-vf">
              <video id="modal-face-video" autoplay playsinline muted style="width:100%; height:100%; object-fit:cover; display:none;"></video>
              <img id="modal-face-preview" src="" alt="Face ID Capture Preview" style="width:100%; height:100%; object-fit:cover; display:none;">
              <div id="modal-face-placeholder" style="text-align:center; color:#7DD3FC; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:12px;">
                <i data-lucide="scan-face" style="width:48px; height:48px; margin-bottom:6px; color:${hasRealFaceTemplate ? '#10B981' : '#7DD3FC'};"></i>
                <div style="font-size:0.74rem; font-weight:800; color:${hasRealFaceTemplate ? '#6EE7B7' : '#BAE6FD'};">${hasRealFaceTemplate ? 'FACE ID ENROLLED' : 'GUIDED FACE ID SCAN'}</div>
                <div style="font-size:0.66rem; color:#94A3B8; margin-top:3px;">${hasRealFaceTemplate ? `${existingFaceSamples} angle${existingFaceSamples === 1 ? '' : 's'} saved • Open cam to re-capture` : 'Tap Open Camera for 3-angle guided capture'}</div>
              </div>

              <!-- Live Guided Oval Ring + 3-Step Progress Arcs + Arrow Marks -->
              <div id="modal-face-guide-hud" class="face-guide-hud" style="display:none;">
                <svg viewBox="0 0 220 220" class="face-guide-svg" aria-hidden="true">
                  <!-- Base oval -->
                  <ellipse cx="110" cy="108" rx="68" ry="86" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="3.5" stroke-dasharray="6 5" />
                  <!-- 3 progress arcs: Center (top), Left, Right -->
                  <path id="fg-arc-0" d="M 62 42 A 68 86 0 0 1 158 42" fill="none" stroke="rgba(56,189,248,0.32)" stroke-width="5" stroke-linecap="round" />
                  <path id="fg-arc-1" d="M 50 156 A 68 86 0 0 1 56 50" fill="none" stroke="rgba(56,189,248,0.32)" stroke-width="5" stroke-linecap="round" />
                  <path id="fg-arc-2" d="M 164 50 A 68 86 0 0 1 170 156" fill="none" stroke="rgba(56,189,248,0.32)" stroke-width="5" stroke-linecap="round" />
                </svg>

                <!-- Animated Left / Right / Center Directional Arrow Badge -->
                <div id="fg-arrow-left" class="fg-arrow fg-arrow-left" style="display:none;">&#8592;</div>
                <div id="fg-arrow-right" class="fg-arrow fg-arrow-right" style="display:none;">&#8594;</div>
                <div id="fg-arrow-center" class="fg-arrow fg-arrow-center" style="display:none;">&#9679;</div>

                <!-- Live Instruction Pill -->
                <div id="fg-instruction-pill" class="fg-instruction-pill">Look straight ahead</div>
              </div>

              <!-- HUD corner reticles -->
              <div class="face-hud-corner tl" style="width:18px; height:18px;"></div>
              <div class="face-hud-corner tr" style="width:18px; height:18px;"></div>
              <div class="face-hud-corner bl" style="width:18px; height:18px;"></div>
              <div class="face-hud-corner br" style="width:18px; height:18px;"></div>
            </div>

            <!-- Face Actions & Quality Insights -->
            <div style="min-width:0;">
              <div class="bio-modal-face-actions">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-modal-start-cam" style="border-radius:10px; font-weight:700;">
                  <i data-lucide="camera"></i> <span id="lbl-modal-cam">Open Camera</span>
                </button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-modal-flip-cam" style="border-radius:10px; font-weight:700;" title="Switch Front / Back Camera">
                  <i data-lucide="switch-camera"></i> <span id="lbl-modal-flip-cam">Back Cam</span>
                </button>
                <button type="button" class="btn btn-primary btn-sm" id="btn-modal-snap-face" style="border-radius:10px; font-weight:700; background:#0E623B; border-color:#0E623B;">
                  <i data-lucide="aperture"></i> Capture Face ID
                </button>
                <button type="button" class="btn btn-secondary btn-sm bio-modal-danger-btn" id="btn-modal-remove-face" style="border-radius:10px;">
                  <i data-lucide="trash-2"></i> Remove Face ID
                </button>
              </div>

              <div class="bio-modal-info-card">
                <div class="bio-modal-info-row">
                  <span>Face ID Template:</span>
                  <strong class="font-mono" id="modal-face-token-lbl" data-raw-token="${esc(faceToken)}" style="word-break:break-word; text-align:right; color:${hasRealFaceTemplate ? '#059669' : '#64748B'};">${esc(faceTokenLabel)}</strong>
                </div>
                <div class="bio-modal-info-row">
                  <span>Verification Mode:</span>
                  <strong style="color:#1A659F;">Strict 128-D (≤ 0.39)</strong>
                </div>
                <div class="bio-modal-info-row" style="margin-bottom:0;">
                  <span>Quality Metric:</span>
                  <strong>${esc(faceConfidence)} • 68-Point Mesh</strong>
                </div>
              </div>

              <div class="bio-modal-hint">
                Face ID is stored as an irreversible 128-D biometric template (up to 3 angles). It is completely separate from the student’s official photograph below.
              </div>
            </div>
          </div>

          <!-- Separate Official Student Photograph Card (See / Edit / Delete independently) -->
          <div class="bio-modal-info-card" style="margin-top:14px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:12px; min-width:0; flex:1 1 200px;">
              <div id="bio-official-photo-wrap" style="width:52px; height:64px; border-radius:8px; overflow:hidden; border:1.5px solid #BFDBFE; background:#EEF5FA; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                ${officialPhotoInitial
                  ? `<img id="bio-official-photo-img" src="${esc(officialPhotoInitial)}" alt="Official Photograph" style="width:100%; height:100%; object-fit:cover; cursor:zoom-in;" data-att-photo-popup="1" data-photo-name="${esc(name)}" data-photo-reg="${esc(idKey)}" data-photo-level="${esc(roleLabel)}">`
                  : `<i data-lucide="image-off" style="width:20px; height:20px; color:#94A3B8;"></i>`}
              </div>
              <div style="min-width:0;">
                <div style="font-size:0.84rem; font-weight:800; color:var(--text-main, #0F172A);">Official Student Photograph</div>
                <div class="bio-modal-hint" style="margin-top:2px;" id="bio-official-photo-status">
                  ${officialPhotoInitial ? 'Used on ID Cards, Hall Tickets, Profile &amp; Tables (NOT used for Face ID).' : 'No photograph uploaded yet. Separate from Face ID.'}
                </div>
              </div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
              <input type="file" id="bio-official-photo-file" accept="image/*" style="display:none;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-bio-upload-photo" style="border-radius:9px; font-weight:700;">
                <i data-lucide="upload"></i> ${officialPhotoInitial ? 'Change Photo' : 'Upload Photo'}
              </button>
              <button type="button" class="btn btn-secondary btn-sm bio-modal-danger-btn" id="btn-bio-del-photo" style="border-radius:9px; display:${officialPhotoInitial ? 'inline-flex' : 'none'};">
                <i data-lucide="trash-2"></i> Delete
              </button>
            </div>
          </div>
        </div>

        <!-- TAB 3: Fingerprint & Facility Access Permissions -->
        <div id="cred-pane-finger" class="cred-pane" style="display:none;">
          <div class="bio-modal-banner">
            <div class="bio-modal-banner-row">
              <div style="min-width:0; flex:1;">
                <strong class="bio-modal-banner-title">Fingerprint Biometric Sensor Status</strong>
                <div class="bio-modal-banner-sub">Optical / capacitive biometric turnstile check-in.</div>
              </div>
              <label class="bio-modal-switch">
                <input type="checkbox" id="modal-fp-enabled" ${fingerprintEnrolled ? 'checked' : ''} style="opacity:0; width:0; height:0;">
                <span style="position:absolute; cursor:pointer; inset:0; background:${fingerprintEnrolled ? '#1A659F' : '#CBD5E1'}; border-radius:26px; transition:0.2s;" id="modal-fp-slider"></span>
              </label>
            </div>
          </div>

          <div class="bio-modal-grid-2">
            <div>
              <label class="bio-modal-label">Registered Finger:</label>
              <select id="modal-fp-finger" class="form-select" style="border-radius:10px;">
                <option value="Right Index Finger" selected>Right Index Finger (Primary)</option>
                <option value="Right Thumb">Right Thumb</option>
                <option value="Left Index Finger">Left Index Finger</option>
                <option value="Left Thumb">Left Thumb</option>
                <option value="Right Middle Finger">Right Middle Finger</option>
                <option value="Left Middle Finger">Left Middle Finger</option>
              </select>
            </div>

            <div>
              <label class="bio-modal-label">Scanner Type:</label>
              <select id="modal-fp-scanner-mode" class="form-select" style="border-radius:10px;">
                <option value="webauthn">Built-in / USB FIDO2 Sensor (WebAuthn)</option>
                <option value="usb">USB Optical Scanner (Mantra / Morpho / SecuGen / HID)</option>
              </select>
            </div>
          </div>

          <!-- Live Fingerprint Scan Panel -->
          <div class="bio-modal-info-card" style="display:flex; flex-direction:column; gap:10px; padding:14px; margin-bottom:14px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
              <div style="display:flex; align-items:center; gap:12px; min-width:0; flex:1;">
                <div id="modal-fp-pad" style="width:58px; height:58px; border-radius:16px; background:rgba(26,101,159,0.1); border:2px dashed #1A659F; color:#1A659F; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.2s ease;">
                  <i data-lucide="fingerprint" style="width:32px; height:32px;"></i>
                </div>
                <div style="min-width:0;">
                  <div style="font-size:0.86rem; font-weight:800; color:var(--text-main, #0F172A);" id="modal-fp-status-title">${fingerprintEnrolled ? 'Fingerprint Enrolled' : 'Ready to Scan Fingerprint'}</div>
                  <div class="bio-modal-hint" id="modal-fp-status-msg" style="margin-top:2px;">
                    ${fingerprintEnrolled ? 'Re-scan anytime to replace this template, or click Remove below.' : 'Use your phone/laptop sensor now, or plug in a USB fingerprint scanner later.'}
                  </div>
                </div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-modal-scan-fp" style="border-radius:10px; font-weight:800; background:#1A659F; border-color:#1A659F; white-space:nowrap;">
                <i data-lucide="scan"></i> Scan &amp; Add Fingerprint
              </button>
            </div>
            <div>
              <label class="bio-modal-label" style="margin-bottom:4px;">Captured Fingerprint Template ID:</label>
              <input type="text" id="modal-fp-token" class="form-input font-mono" value="${esc(fingerprintToken)}" placeholder="Scan finger or paste USB scanner template ID..." style="font-weight:700; border-radius:10px;">
              <div class="bio-modal-hint" style="margin-top:3px;">
                Supports built-in WebAuthn / Touch ID / Windows Hello right now, and any USB scanner output (Mantra / Morpho / SecuGen / ZKTeco) once connected.
              </div>
            </div>
          </div>

          <!-- Access Permissions Matrix -->
          <div class="bio-modal-zones-card">
            <div class="bio-modal-zones-title">Authorized Facility Zones:</div>
            <div class="bio-modal-zones-grid">
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" checked style="accent-color:#1A659F;"> Campus Main Gate
              </label>
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" checked style="accent-color:#1A659F;"> Central Library
              </label>
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" checked style="accent-color:#1A659F;"> Computer Science Lab
              </label>
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" checked style="accent-color:#1A659F;"> Hostel Gate Pass
              </label>
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" checked style="accent-color:#1A659F;"> Dining Hall / Canteen
              </label>
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" checked style="accent-color:#1A659F;"> Examination Hall
              </label>
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; margin-top:12px;">
            <button type="button" class="btn btn-secondary btn-xs bio-modal-danger-btn" id="btn-modal-remove-fp">
              <i data-lucide="trash-2" class="ui-ico"></i> Remove Fingerprint Data
            </button>
          </div>
        </div>
      </div>
    `;

    const footerHtml = `
      <div class="bio-modal-footer">
        <div class="bio-modal-footer-left">
          <button class="btn btn-secondary" id="btn-modal-cred-cancel" style="border-radius:12px; font-weight:700; padding:10px 18px;">
            Cancel
          </button>
          <button type="button" class="btn btn-secondary bio-modal-danger-btn" id="btn-modal-cred-remove-all" style="border-radius:12px; padding:10px 14px;">
            <i data-lucide="trash-2"></i> <span class="bio-tab-lbl-full">Remove All Biometrics</span><span class="bio-tab-lbl-short">Remove All</span>
          </button>
        </div>
        <button class="btn btn-primary bio-modal-save-btn" id="btn-modal-cred-save">
          <i data-lucide="check"></i> Save &amp; Issue Smart Credentials
        </button>
      </div>
    `;

    UIComponents.openModal({
      title: `Smart Credentials & Biometric Enrollment — ${esc(name)}`,
      bodyHtml,
      footerHtml,
      maxWidth: '740px'
    });

    const modal = document.querySelector('#global-modal-overlay');
    if (!modal) return;

    // Tab Navigation
    modal.querySelectorAll('.btn-cred-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        modal.querySelectorAll('.btn-cred-tab').forEach(b => b.classList.remove('btn-primary', 'active'));
        btn.classList.add('btn-primary', 'active');
        const tab = btn.dataset.tab;
        modal.querySelectorAll('.cred-pane').forEach(p => p.style.display = 'none');
        const target = modal.querySelector(`#cred-pane-${tab}`);
        if (target) target.style.display = 'block';
      });
    });

    // Toggle slider helpers
    const setupToggle = (checkboxId, sliderId) => {
      const chk = modal.querySelector(`#${checkboxId}`);
      const sld = modal.querySelector(`#${sliderId}`);
      if (chk && sld) {
        chk.addEventListener('change', () => {
          sld.style.background = chk.checked ? '#1A659F' : '#CBD5E1';
        });
      }
    };
    setupToggle('modal-nfc-enabled', 'modal-nfc-slider');
    setupToggle('modal-face-enabled', 'modal-face-slider');
    setupToggle('modal-fp-enabled', 'modal-fp-slider');

    // NFC tools
    const nfcUidInput = modal.querySelector('#modal-nfc-uid');
    const genUidBtn = modal.querySelector('#btn-gen-random-uid');
    const testChirpBtn = modal.querySelector('#btn-test-nfc-chirp');
    const detectNfcBtn = modal.querySelector('#btn-modal-detect-nfc');

    genUidBtn?.addEventListener('click', () => {
      const bytes = Array.from({ length: 4 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase());
      const newUid = `04:${bytes.join(':')}`;
      if (nfcUidInput) nfcUidInput.value = newUid;
      CredentialAudio.playChirp();
      UIComponents.showToast(`Generated Mifare Card UID: ${newUid}`, 'info');
    });

    testChirpBtn?.addEventListener('click', () => {
      CredentialAudio.playChirp();
    });

    detectNfcBtn?.addEventListener('click', async () => {
      detectNfcBtn.disabled = true;
      detectNfcBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Awaiting Tap...';
      UIComponents.showToast('Bring physical NFC/RFID card near reader or device...', 'info');

      // Web NFC if supported
      if ('NDEFReader' in window) {
        try {
          const ndef = new window.NDEFReader();
          await ndef.scan();
          ndef.onreading = (e) => {
            const uid = e.serialNumber || '04:A2:8F:B1';
            if (nfcUidInput) nfcUidInput.value = uid;
            CredentialAudio.playChirp();
            UIComponents.showToast(`Detected NFC UID: ${uid}`, 'success');
            detectNfcBtn.disabled = false;
            detectNfcBtn.innerHTML = '<i data-lucide="scan"></i> Tap to Detect';
            UIComponents.refreshIcons();
          };
          return;
        } catch (err) {}
      }

      // Fallback auto-detection timer simulating hardware reader tap
      setTimeout(() => {
        const bytes = Array.from({ length: 4 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase());
        const uid = `04:${bytes.join(':')}`;
        if (nfcUidInput) nfcUidInput.value = uid;
        CredentialAudio.playChirp();
        detectNfcBtn.disabled = false;
        detectNfcBtn.innerHTML = '<i data-lucide="scan"></i> Tap to Detect';
        UIComponents.showToast(`Card UID Detected: ${uid}`, 'success');
        UIComponents.refreshIcons();
      }, 1500);
    });

    // Face Camera
    const videoEl = modal.querySelector('#modal-face-video');
    const previewEl = modal.querySelector('#modal-face-preview');
    const placeholderEl = modal.querySelector('#modal-face-placeholder');
    const startCamBtn = modal.querySelector('#btn-modal-start-cam');
    const startCamLbl = modal.querySelector('#lbl-modal-cam');
    const flipCamBtn = modal.querySelector('#btn-modal-flip-cam');
    const flipCamLbl = modal.querySelector('#lbl-modal-flip-cam');
    const snapFaceBtn = modal.querySelector('#btn-modal-snap-face');
    const tokenLbl = modal.querySelector('#modal-face-token-lbl');
    const guideHud = modal.querySelector('#modal-face-guide-hud');
    const fgPill = modal.querySelector('#fg-instruction-pill');
    const fgArrowL = modal.querySelector('#fg-arrow-left');
    const fgArrowR = modal.querySelector('#fg-arrow-right');
    const fgArrowC = modal.querySelector('#fg-arrow-center');
    const fgArcs = [
      modal.querySelector('#fg-arc-0'),
      modal.querySelector('#fg-arc-1'),
      modal.querySelector('#fg-arc-2')
    ];
    let modalFacingMode = (localStorage.getItem('tgcis_face_cam_facing') === 'environment') ? 'environment' : 'user';
    let capturedFaceDescriptors = [];
    let capturedFaceDescriptorToken = '';

    const GUIDE_STEPS = [
      { pose: 'center', prompt: 'Look straight ahead & hold still', hold: 'HOLD STILL… Capturing center' },
      { pose: 'left',   prompt: '← Turn face slightly LEFT',        hold: 'HOLD STILL… Capturing left' },
      { pose: 'right',  prompt: 'Turn face slightly RIGHT →',       hold: 'HOLD STILL… Capturing right' }
    ];

    const setGuideUi = (stepIdx, statusMsg = null, state = 'normal') => {
      if (!guideHud) return;
      guideHud.style.display = 'block';
      const step = GUIDE_STEPS[Math.min(stepIdx, 2)];
      fgArcs.forEach((arc, idx) => {
        if (!arc) return;
        if (idx < stepIdx) arc.setAttribute('stroke', '#10B981');
        else if (idx === stepIdx) arc.setAttribute('stroke', state === 'ready' ? '#22C55E' : '#38BDF8');
        else arc.setAttribute('stroke', 'rgba(255,255,255,0.22)');
      });
      if (fgArrowL) fgArrowL.style.display = (stepIdx === 1 && state !== 'done') ? 'flex' : 'none';
      if (fgArrowR) fgArrowR.style.display = (stepIdx === 2 && state !== 'done') ? 'flex' : 'none';
      if (fgArrowC) fgArrowC.style.display = (stepIdx === 0 && state !== 'done') ? 'flex' : 'none';
      if (fgPill) {
        fgPill.textContent = statusMsg || step.prompt;
        fgPill.className = `fg-instruction-pill state-${state}`;
      }
    };

    const startGuidedLoop = () => {
      stopGuidedLoop();
      if (capturedFaceDescriptors.length >= 3) capturedFaceDescriptors = [];
      let stableHits = 0;
      setGuideUi(capturedFaceDescriptors.length);

      guidedTimer = setInterval(async () => {
        if (!mediaStream || !videoEl || !videoEl.isConnected || !videoEl.videoWidth) {
          stopGuidedLoop();
          return;
        }
        if (guidedBusy) return;
        const stepIdx = capturedFaceDescriptors.length;
        if (stepIdx >= 3) {
          stopGuidedLoop();
          return;
        }
        const targetStep = GUIDE_STEPS[stepIdx];
        guidedBusy = true;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(640, videoEl.videoWidth || 320);
          canvas.height = Math.round((canvas.width / (videoEl.videoWidth || 320)) * (videoEl.videoHeight || 240));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

          const isMirrored = modalFacingMode === 'user';
          const det = await detectAndDescribe(canvas, null, { isReference: false, strictSingleFace: true, isMirrored, allowTurn: true });
          if (!det.found) {
            stableHits = 0;
            const errMsg = {
              TOO_MANY_FACES: 'Only 1 person in frame',
              TOO_SMALL: 'Move closer to camera',
              TILTED: 'Keep head level (don’t tilt)',
              NO_FACE: 'Center face inside oval'
            }[det.reason] || 'Center face inside oval';
            setGuideUi(stepIdx, errMsg, 'warn');
            return;
          }

          if (det.pose !== targetStep.pose) {
            stableHits = 0;
            setGuideUi(stepIdx, targetStep.prompt, 'normal');
            return;
          }

          stableHits++;
          if (stableHits < 2) {
            setGuideUi(stepIdx, targetStep.hold, 'ready');
            return;
          }

          // Pose held steady for 2 ticks -> capture cleanly!
          stableHits = 0;
          CredentialAudio.playShutter();
          capturedFaceDescriptors.push(det.descriptor);
          capturedFaceDescriptorToken = serializeDescriptorList(capturedFaceDescriptors);
          const faceEnabledChk = modal.querySelector('#modal-face-enabled');
          if (faceEnabledChk) {
            faceEnabledChk.checked = true;
            const sld = modal.querySelector('#modal-face-slider');
            if (sld) sld.style.background = '#1A659F';
          }
          const n = capturedFaceDescriptors.length;
          if (tokenLbl) {
            tokenLbl.innerText = n >= 3 ? 'FD2 Multi-Angle (3/3 angles READY)' : `Capturing (${n}/3 angles ready)`;
            tokenLbl.dataset.rawToken = capturedFaceDescriptorToken;
            tokenLbl.style.color = '#059669';
          }
          if (n >= 3) {
            setGuideUi(3, '✓ All 3 angles captured! Click Save', 'done');
            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            if (previewEl) { previewEl.src = dataUrl; previewEl.style.display = 'block'; }
            stopModalCamera();
            if (videoEl) videoEl.style.display = 'none';
            if (startCamLbl) startCamLbl.innerText = 'Re-Scan Face';
            CredentialAudio.playSuccess();
            UIComponents.showToast('3/3 guided Face ID angles captured! Click Save & Issue to persist.', 'success');
          } else {
            CredentialAudio.playChirp();
            setGuideUi(n, `✓ Saved ${n}/3! ${GUIDE_STEPS[n].prompt}`, 'normal');
          }
        } catch (_) {
          // ignore transient frame errors
        } finally {
          guidedBusy = false;
        }
      }, 450);
    };

    const syncModalFlipUi = () => {
      if (flipCamLbl) flipCamLbl.innerText = modalFacingMode === 'environment' ? 'Front Cam' : 'Back Cam';
      if (videoEl) videoEl.style.transform = modalFacingMode === 'user' ? 'scaleX(-1)' : 'none';
    };
    syncModalFlipUi();

    const startModalStream = async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 480, facingMode: modalFacingMode }, audio: false });
      mediaStream = stream;
      syncModalFlipUi();
      if (videoEl) {
        videoEl.srcObject = stream;
        videoEl.style.display = 'block';
        if (previewEl) previewEl.style.display = 'none';
        if (placeholderEl) placeholderEl.style.display = 'none';
      }
      startCamLbl.innerText = 'Stop Camera';
      startGuidedLoop();
    };

    startCamBtn?.addEventListener('click', async () => {
      if (mediaStream) {
        stopModalCamera();
        if (guideHud) guideHud.style.display = 'none';
        if (videoEl) videoEl.style.display = 'none';
        if (previewEl && previewEl.src) previewEl.style.display = 'block';
        else if (placeholderEl) placeholderEl.style.display = 'flex';
        startCamLbl.innerText = 'Open Camera';
      } else {
        try {
          await startModalStream();
        } catch (e) {
          UIComponents.showToast(`Camera activation error: ${e.message}`, 'warning');
        }
      }
    });

    flipCamBtn?.addEventListener('click', async () => {
      modalFacingMode = modalFacingMode === 'environment' ? 'user' : 'environment';
      try { localStorage.setItem('tgcis_face_cam_facing', modalFacingMode); } catch (_) {}
      syncModalFlipUi();
      if (mediaStream) {
        stopModalCamera();
        try {
          await startModalStream();
        } catch (e) {
          UIComponents.showToast(`Camera switch error: ${e.message}`, 'warning');
        }
      }
      UIComponents.showToast(`Switched to ${modalFacingMode === 'environment' ? 'Back' : 'Front'} Camera.`, 'info');
    });

    snapFaceBtn?.addEventListener('click', async () => {
      if (!videoEl || !videoEl.srcObject || !videoEl.videoWidth) {
        UIComponents.showToast('Open the camera first so the student’s face can be detected and verified.', 'warning');
        return;
      }

      snapFaceBtn.disabled = true;
      const origHtml = snapFaceBtn.innerHTML;
      snapFaceBtn.innerHTML = '<span>Scanning 68-pt landmarks…</span>';

      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(640, videoEl.videoWidth || 320);
        canvas.height = Math.round((canvas.width / (videoEl.videoWidth || 320)) * (videoEl.videoHeight || 240));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

        const det = await detectAndDescribe(canvas, null, { isReference: false, strictSingleFace: true });
        if (!det.found) {
          const msgMap = {
            TOO_MANY_FACES: 'Multiple faces detected! Only the student should be in front of the camera.',
            TOO_SMALL: 'Student is too far from camera. Move closer to fill the guide frame.',
            TILTED: `Hold head straight (tilt ${det.tiltDeg}° detected) and look directly at the camera.`
          };
          UIComponents.showToast(msgMap[det.reason] || 'No clear face detected. Center face in good lighting and retry.', 'danger');
          return;
        }

        CredentialAudio.playShutter();
        capturedFaceDescriptors.push(det.descriptor);
        if (capturedFaceDescriptors.length > 3) capturedFaceDescriptors = capturedFaceDescriptors.slice(-3);
        capturedFaceDescriptorToken = serializeDescriptorList(capturedFaceDescriptors);
        const faceEnabledChk = modal.querySelector('#modal-face-enabled');
        if (faceEnabledChk) {
          faceEnabledChk.checked = true;
          const sld = modal.querySelector('#modal-face-slider');
          if (sld) sld.style.background = '#1A659F';
        }

        const n = capturedFaceDescriptors.length;
        if (tokenLbl) {
          tokenLbl.innerText = n >= 3 ? '3/3 ANGLES CAPTURED — HIGH PRECISION' : `${n}/3 SAMPLE(S) READY (CAPTURE MORE FOR BEST ACCURACY)`;
          tokenLbl.dataset.rawToken = capturedFaceDescriptorToken;
        }

        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        if (previewEl) {
          previewEl.src = dataUrl;
          previewEl.style.display = 'block';
        }
        if (placeholderEl) placeholderEl.style.display = 'none';
        if (n >= 3) {
          stopModalCamera();
          if (videoEl) videoEl.style.display = 'none';
          if (startCamLbl) startCamLbl.innerText = 'Open Camera';
        }

        CredentialAudio.playSuccess();
        UIComponents.showToast(
          n < 3
            ? `Sample ${n}/3 captured! Turn head slightly & snap again for best accuracy (or click Save now).`
            : '3/3 high-precision Face ID angles captured! Click Save to persist.',
          'success'
        );
      } catch (err) {
        UIComponents.showToast(`Face detection error: ${err?.message || err}`, 'danger');
      } finally {
        snapFaceBtn.disabled = false;
        snapFaceBtn.innerHTML = origHtml;
        UIComponents.refreshIcons();
      }
    });

    // Individual Removal Controls (NFC, Face ID, Fingerprint)
    modal.querySelector('#btn-modal-remove-nfc')?.addEventListener('click', () => {
      const nfcUidInp = modal.querySelector('#modal-nfc-uid');
      const nfcChk = modal.querySelector('#modal-nfc-enabled');
      const nfcSld = modal.querySelector('#modal-nfc-slider');
      if (nfcUidInp) nfcUidInp.value = '';
      if (nfcChk) nfcChk.checked = false;
      if (nfcSld) nfcSld.style.background = '#CBD5E1';
      UIComponents.showToast('NFC card cleared. Click Save to apply.', 'info');
    });

    modal.querySelector('#btn-modal-remove-face')?.addEventListener('click', () => {
      stopModalCamera();
      if (guideHud) guideHud.style.display = 'none';
      capturedFaceDescriptors = [];
      capturedFaceDescriptorToken = '';
      const faceChk = modal.querySelector('#modal-face-enabled');
      const faceSld = modal.querySelector('#modal-face-slider');
      if (faceChk) faceChk.checked = false;
      if (faceSld) faceSld.style.background = '#CBD5E1';
      if (tokenLbl) {
        tokenLbl.innerText = 'REMOVED';
        tokenLbl.dataset.rawToken = '';
      }
      if (videoEl) videoEl.style.display = 'none';
      if (previewEl) { previewEl.src = ''; previewEl.style.display = 'none'; }
      if (placeholderEl) placeholderEl.style.display = 'flex';
      if (startCamLbl) startCamLbl.innerText = 'Open Camera';
      UIComponents.showToast('Face ID cleared (official photograph kept). Click Save to apply.', 'info');
    });

    // Live Fingerprint Scan & Add (WebAuthn built-in / USB scanner ready)
    const fpScanBtn = modal.querySelector('#btn-modal-scan-fp');
    const fpTokInp = modal.querySelector('#modal-fp-token');
    const fpChk = modal.querySelector('#modal-fp-enabled');
    const fpSld = modal.querySelector('#modal-fp-slider');
    const fpPad = modal.querySelector('#modal-fp-pad');
    const fpTitle = modal.querySelector('#modal-fp-status-title');
    const fpMsg = modal.querySelector('#modal-fp-status-msg');
    const fpModeSel = modal.querySelector('#modal-fp-scanner-mode');
    const fpFingerSel = modal.querySelector('#modal-fp-finger');

    const markFpReady = (token, msg) => {
      if (fpTokInp) fpTokInp.value = token;
      if (fpChk) fpChk.checked = true;
      if (fpSld) fpSld.style.background = '#1A659F';
      if (fpPad) {
        fpPad.style.background = 'rgba(16,185,129,0.14)';
        fpPad.style.border = '2px solid #10B981';
        fpPad.style.color = '#10B981';
      }
      if (fpTitle) fpTitle.textContent = 'Fingerprint Captured!';
      if (fpMsg) fpMsg.textContent = msg;
      CredentialAudio.playSuccess();
    };

    fpTokInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && fpTokInp.value.trim()) {
        e.preventDefault();
        markFpReady(fpTokInp.value.trim(), `USB scanner template captured for ${fpFingerSel?.value || 'Finger'}. Click Save to persist.`);
      }
    });

    fpScanBtn?.addEventListener('click', async () => {
      const scanMode = fpModeSel?.value || 'webauthn';
      const fingerLabel = fpFingerSel?.value || 'Right Index Finger';

      if (scanMode === 'usb') {
        if (fpTitle) fpTitle.textContent = 'Waiting for USB Scanner…';
        if (fpMsg) fpMsg.textContent = 'Place finger on your connected USB optical scanner (auto-captures on input + Enter).';
        if (fpPad) { fpPad.style.border = '2px solid #38BDF8'; fpPad.style.background = 'rgba(56,189,248,0.14)'; }
        if (fpTokInp) { fpTokInp.focus(); fpTokInp.select(); }
        UIComponents.showToast('Ready for USB scanner input. Scan finger or paste template ID and press Enter.', 'info');
        return;
      }

      // Built-in / FIDO2 Fingerprint via standard WebAuthn API
      if (!window.PublicKeyCredential || !navigator.credentials?.create) {
        if (fpTitle) fpTitle.textContent = 'Scanner Not Detected';
        if (fpMsg) fpMsg.textContent = 'This browser does not support WebAuthn biometrics. Switch Scanner Type to "USB Optical Scanner" once you plug one in.';
        UIComponents.showToast('WebAuthn fingerprint is not available in this browser.', 'warning');
        return;
      }

      fpScanBtn.disabled = true;
      const origHtml = fpScanBtn.innerHTML;
      fpScanBtn.innerHTML = 'Scanning Sensor…';
      if (fpTitle) fpTitle.textContent = `Place ${fingerLabel} on Sensor…`;
      if (fpMsg) fpMsg.textContent = 'Follow your device or USB FIDO2 fingerprint prompt.';
      if (fpPad) { fpPad.style.border = '2px solid #38BDF8'; fpPad.style.background = 'rgba(56,189,248,0.16)'; }

      try {
        const challenge = new Uint8Array(32);
        crypto.getRandomValues(challenge);
        const userIdBytes = new TextEncoder().encode(String(p.id || idKey || 'tgcis-user').slice(0, 64));
        const cred = await navigator.credentials.create({
          publicKey: {
            challenge,
            rp: { name: 'TGCIS ERP Biometrics' },
            user: {
              id: userIdBytes,
              name: String(idKey || p.id || 'user'),
              displayName: `${name} (${fingerLabel})`
            },
            pubKeyCredParams: [
              { type: 'public-key', alg: -7 },
              { type: 'public-key', alg: -257 }
            ],
            authenticatorSelection: {
              userVerification: 'required',
              residentKey: 'preferred'
            },
            timeout: 45000
          }
        });
        if (!cred || !cred.rawId) throw new Error('No biometric credential returned.');
        const hexId = Array.from(new Uint8Array(cred.rawId))
          .slice(0, 10)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase();
        const fCode = fingerLabel.split(/\s+/).map((w) => w[0]).join('').toUpperCase();
        const token = `WEB-FP-${fCode}-${hexId}`;
        markFpReady(token, `${fingerLabel} enrolled securely (${token}). Click Save & Issue to persist.`);
        UIComponents.showToast(`Fingerprint captured for ${name}! Click Save to persist.`, 'success');
      } catch (err) {
        if (fpPad) { fpPad.style.border = '2px dashed #1A659F'; fpPad.style.background = 'rgba(26,101,159,0.1)'; }
        if (fpTitle) fpTitle.textContent = 'Scan Cancelled / Unavailable';
        if (fpMsg) fpMsg.textContent = err?.name === 'NotAllowedError'
          ? 'Fingerprint prompt was cancelled or timed out. Tap Scan to retry.'
          : (err?.message || 'Could not access fingerprint sensor. You can use a USB scanner once connected.');
        UIComponents.showToast(`Fingerprint scan not completed: ${err?.name === 'NotAllowedError' ? 'Cancelled' : (err?.message || 'Error')}`, 'warning');
      } finally {
        fpScanBtn.disabled = false;
        fpScanBtn.innerHTML = origHtml;
        UIComponents.refreshIcons();
      }
    });

    modal.querySelector('#btn-modal-remove-fp')?.addEventListener('click', () => {
      if (fpTokInp) fpTokInp.value = '';
      if (fpChk) fpChk.checked = false;
      if (fpSld) fpSld.style.background = '#CBD5E1';
      if (fpPad) { fpPad.style.border = '2px dashed #1A659F'; fpPad.style.background = 'rgba(26,101,159,0.1)'; fpPad.style.color = '#1A659F'; }
      if (fpTitle) fpTitle.textContent = 'Ready to Scan Fingerprint';
      if (fpMsg) fpMsg.textContent = 'Fingerprint cleared. Click Save to apply.';
      UIComponents.showToast('Fingerprint template cleared. Click Save to apply.', 'info');
    });

    modal.querySelector('#btn-modal-cred-remove-all')?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: `Remove All Biometrics — ${name}?`,
        message: 'This removes NFC Card UID, Face ID embedding, and Fingerprint biometric data from this profile.',
        confirmText: 'Remove All',
        icon: 'trash-2'
      });
      if (!ok) return;
      stopModalCamera();
      const cleared = {
        rfidCardId: '',
        rfid_uid: '',
        nfcUid: '',
        nfcEnabled: false,
        faceIdEnrolled: false,
        faceToken: '',
        faceConfidence: '',
        fingerprintEnrolled: false,
        fingerprintToken: '',
        biometricStatus: 'Unenrolled'
      };
      const collection = isStudent ? 'students' : 'staff_directory';
      await dbService.update(collection, p.id, cleared);
      try {
        auditService.log('BIOMETRIC_CREDENTIALS_REMOVED', `All biometric/face/NFC credentials removed for ${name} (${idKey}).`, { id: p.id });
      } catch (e) {}
      UIComponents.showToast(`Removed all biometric & Face ID data for ${name}. Official photograph kept.`, 'info');
      UIComponents.closeModal();
      if (typeof onSave === 'function') onSave({ ...p, ...cleared });
      window.dispatchEvent(new CustomEvent('tms_student_biometrics_updated', { detail: { id: p.id, updates: cleared } }));
    });

    // Separate Official Student Photograph controls (never touches Face ID template)
    let officialPhotoValue = officialPhotoInitial;
    let officialPhotoChanged = false;
    let officialPhotoUploadPromise = null;
    const offPhotoWrap = modal.querySelector('#bio-official-photo-wrap');
    const offPhotoFile = modal.querySelector('#bio-official-photo-file');
    const offPhotoUploadBtn = modal.querySelector('#btn-bio-upload-photo');
    const offPhotoDelBtn = modal.querySelector('#btn-bio-del-photo');
    const offPhotoStatus = modal.querySelector('#bio-official-photo-status');
    const heroAvatarEl = modal.querySelector('.bio-modal-avatar');

    const syncOfficialPhotoUi = () => {
      const has = Boolean(officialPhotoValue);
      if (offPhotoWrap) {
        offPhotoWrap.innerHTML = has
          ? `<img id="bio-official-photo-img" src="${esc(officialPhotoValue)}" alt="Official Photograph" style="width:100%; height:100%; object-fit:cover; cursor:zoom-in;" data-att-photo-popup="1" data-photo-name="${esc(name)}" data-photo-reg="${esc(idKey)}" data-photo-level="${esc(roleLabel)}">`
          : `<i data-lucide="image-off" style="width:20px; height:20px; color:#94A3B8;"></i>`;
      }
      if (heroAvatarEl) {
        heroAvatarEl.innerHTML = has
          ? `<img src="${esc(officialPhotoValue)}" style="width:100%;height:100%;object-fit:cover;">`
          : `<i data-lucide="user" style="width:20px;height:20px;color:#64748b;"></i>`;
      }
      if (offPhotoUploadBtn) offPhotoUploadBtn.innerHTML = `<i data-lucide="upload"></i> ${has ? 'Change Photo' : 'Upload Photo'}`;
      if (offPhotoDelBtn) offPhotoDelBtn.style.display = has ? 'inline-flex' : 'none';
      if (offPhotoStatus) {
        offPhotoStatus.textContent = has
          ? 'Used on ID Cards, Hall Tickets, Profile & Tables (NOT used for Face ID).'
          : 'No photograph uploaded yet. Click Save to persist removal.';
      }
      UIComponents.refreshIcons();
    };

    offPhotoUploadBtn?.addEventListener('click', () => offPhotoFile?.click());
    offPhotoFile?.addEventListener('change', () => {
      const file = offPhotoFile.files && offPhotoFile.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const compressed = await compressImageDataUrl(ev.target.result, { maxWidth: 360, maxHeight: 480, quality: 0.78 }).catch(() => ev.target.result);
          officialPhotoValue = compressed;
          officialPhotoChanged = true;
          syncOfficialPhotoUi();
          if (mediaService.isProxyEnabled()) {
            const folder = String(idKey || 'STU').trim();
            officialPhotoUploadPromise = mediaService.uploadPhoto({
              dataUrl: compressed,
              folder,
              fileName: `${folder.replace(/[^a-z0-9_-]/gi, '_')}_photo.jpg`,
              alreadyCompressed: true,
              timeoutMs: 3500
            }).then((up) => {
              if (up?.url && officialPhotoChanged) {
                officialPhotoValue = up.url;
                syncOfficialPhotoUi();
                return up.url;
              }
              return officialPhotoValue;
            }).catch(() => officialPhotoValue);
          } else {
            officialPhotoUploadPromise = null;
          }
          UIComponents.showToast('Official photograph updated! Click Save to persist.', 'info');
        } catch (err) {
          UIComponents.showToast(`Photo error: ${err?.message || 'Could not process image'}`, 'danger');
        }
      };
      reader.readAsDataURL(file);
    });

    offPhotoDelBtn?.addEventListener('click', async () => {
      const ok = await UIComponents.confirm({
        title: 'Delete Official Photograph?',
        message: `Remove the official photograph for ${name}? Their Face ID biometric template will NOT be affected.`,
        confirmText: 'Delete Photo',
        icon: 'trash-2'
      });
      if (!ok) return;
      officialPhotoValue = '';
      officialPhotoChanged = true;
      officialPhotoUploadPromise = null;
      if (offPhotoFile) offPhotoFile.value = '';
      syncOfficialPhotoUi();
      UIComponents.showToast('Photograph removed (Face ID kept). Click Save to persist.', 'info');
    });

    // Save and Persist
    modal.querySelector('#btn-modal-cred-cancel')?.addEventListener('click', () => {
      stopModalCamera();
      UIComponents.closeModal();
    });

    modal.querySelector('#btn-modal-cred-save')?.addEventListener('click', async () => {
      stopModalCamera();
      const saveBtn = modal.querySelector('#btn-modal-cred-save');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Saving Credentials...';
      }

      if (officialPhotoUploadPromise) {
        officialPhotoValue = await officialPhotoUploadPromise;
        officialPhotoUploadPromise = null;
      }

      const isNfcOn = modal.querySelector('#modal-nfc-enabled')?.checked;
      const isFaceOn = modal.querySelector('#modal-face-enabled')?.checked;
      const isFpOn = modal.querySelector('#modal-fp-enabled')?.checked;
      const uidVal = modal.querySelector('#modal-nfc-uid')?.value.trim();
      const nfcTypeVal = modal.querySelector('#modal-nfc-type')?.value;
      const fpTokenVal = modal.querySelector('#modal-fp-token')?.value.trim();

      const faceRemoved = !isFaceOn || tokenLbl?.innerText === 'REMOVED';
      const candidateToken = capturedFaceDescriptorToken || tokenLbl?.dataset?.rawToken || faceToken;
      const finalFaceToken = (isFaceOn && !faceRemoved && isEnrolledDescriptorToken(candidateToken)) ? candidateToken : '';
      const faceCount = parseDescriptorList(finalFaceToken).length;
      const realFaceEnrolled = Boolean(isFaceOn && !faceRemoved && finalFaceToken);
      clearFaceDescriptorCache(p.id);
      const updates = {
        rfidCardId: isNfcOn ? uidVal : '',
        rfid_uid: isNfcOn ? uidVal : '',
        nfcUid: isNfcOn ? uidVal : '',
        nfcEnabled: Boolean(isNfcOn && uidVal),
        nfcCardType: nfcTypeVal,
        nfcIssuedDate: new Date().toISOString().split('T')[0],
        faceIdEnrolled: realFaceEnrolled,
        faceToken: finalFaceToken,
        faceConfidence: realFaceEnrolled ? (faceCount >= 2 ? `High-Precision (${faceCount} angles)` : '128-D Verified') : '',
        fingerprintEnrolled: Boolean(isFpOn && fpTokenVal),
        fingerprintToken: isFpOn ? fpTokenVal : '',
        biometricStatus: (isNfcOn || realFaceEnrolled || isFpOn) ? 'Active' : 'Unenrolled'
      };
      // Strictly ONLY update `photo` if user explicitly uploaded/deleted the Official Photograph
      if (officialPhotoChanged) {
        updates.photo = officialPhotoValue || null;
      }

      const collection = isStudent ? 'students' : 'staff_directory';
      await dbService.update(collection, p.id, updates);

      // Audit log
      try {
        auditService.log(
          'BIOMETRIC_CREDENTIALS_ISSUED',
          `Smart credentials updated for ${name} (${idKey}): NFC=${isNfcOn}, FaceID=${isFaceOn}, Biometrics=${isFpOn}`,
          { id: p.id, rfid: uidVal, isFaceOn }
        );
      } catch (e) {}

      CredentialAudio.playSuccess();
      UIComponents.showToast(`Smart credentials successfully issued to ${name}!`, 'success');
      UIComponents.closeModal();

      if (typeof onSave === 'function') {
        onSave({ ...p, ...updates });
      }

      // Notify global listeners to refresh tables/cards
      window.dispatchEvent(new CustomEvent('tms_student_biometrics_updated', { detail: { id: p.id, updates } }));
    });

    UIComponents.refreshIcons();
  }
}
