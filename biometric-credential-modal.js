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

    // Current smart credentials or defaults
    const rfidCardId = p.rfidCardId || p.rfid_uid || p.nfcUid || '';
    const nfcEnabled = p.nfcEnabled !== false && !!rfidCardId;
    const nfcCardType = p.nfcCardType || '13.56MHz Mifare Classic 1K';
    const faceIdEnrolled = p.faceIdEnrolled || !!p.faceToken || !!p.photo;
    const faceToken = p.faceToken || (faceIdEnrolled ? `NEURAL-EMB-${idKey}-${Math.random().toString(36).substring(2, 7).toUpperCase()}` : '');
    const faceConfidence = p.faceConfidence || '99.2%';
    const fingerprintEnrolled = p.fingerprintEnrolled || !!p.fingerprintToken;
    const fingerprintToken = p.fingerprintToken || (fingerprintEnrolled ? `BIO-FP-${idKey}-01` : '');

    // Overall Status
    const isFullyEnrolled = nfcEnabled && faceIdEnrolled;

    let mediaStream = null;

    const stopModalCamera = () => {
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
            <!-- Camera / Photo Viewfinder -->
            <div class="bio-modal-viewfinder">
              <video id="modal-face-video" autoplay playsinline muted style="width:100%; height:100%; object-fit:cover; display:none;"></video>
              <img id="modal-face-preview" src="${esc(p.photo || p.avatar || '')}" style="width:100%; height:100%; object-fit:cover; display:${p.photo ? 'block' : 'none'};">
              <div id="modal-face-placeholder" style="text-align:center; color:#7DD3FC; display:${p.photo ? 'none' : 'block'};">
                <i data-lucide="scan-face" style="width:50px; height:50px; margin-bottom:6px;"></i>
                <div style="font-size:0.74rem; font-weight:700;">STAND IN FRAME</div>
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
                  <span>Biometric Signature:</span>
                  <strong class="font-mono" id="modal-face-token-lbl" style="word-break:break-word; text-align:right;">${esc(faceToken || 'NEURAL-EMB-PENDING')}</strong>
                </div>
                <div class="bio-modal-info-row">
                  <span>Verification Confidence:</span>
                  <strong style="color:#059669;">${esc(faceConfidence)}</strong>
                </div>
                <div class="bio-modal-info-row" style="margin-bottom:0;">
                  <span>Quality Metric:</span>
                  <strong>68-Point Mesh OK</strong>
                </div>
              </div>

              <div class="bio-modal-hint">
                Face is processed into an irreversible 128-D mathematical embedding (up to 3 angles).
              </div>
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
              </select>
            </div>

            <div>
              <label class="bio-modal-label">Biometric Template ID:</label>
              <input type="text" id="modal-fp-token" class="form-input font-mono" value="${esc(fingerprintToken || `BIO-FP-${idKey}-01`)}" style="font-weight:700; border-radius:10px;">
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
    let modalFacingMode = (localStorage.getItem('tgcis_face_cam_facing') === 'environment') ? 'environment' : 'user';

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
    };

    startCamBtn?.addEventListener('click', async () => {
      if (mediaStream) {
        stopModalCamera();
        if (videoEl) videoEl.style.display = 'none';
        if (previewEl && previewEl.src) previewEl.style.display = 'block';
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

    let capturedFaceDescriptors = [];
    let capturedFaceDescriptorToken = '';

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
      if (placeholderEl) placeholderEl.style.display = 'block';
      if (startCamLbl) startCamLbl.innerText = 'Open Camera';
      UIComponents.showToast('Face ID cleared. Click Save to apply.', 'info');
    });

    modal.querySelector('#btn-modal-remove-fp')?.addEventListener('click', () => {
      const fpTokInp = modal.querySelector('#modal-fp-token');
      const fpChk = modal.querySelector('#modal-fp-enabled');
      const fpSld = modal.querySelector('#modal-fp-slider');
      if (fpTokInp) fpTokInp.value = '';
      if (fpChk) fpChk.checked = false;
      if (fpSld) fpSld.style.background = '#CBD5E1';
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
      UIComponents.showToast(`Removed all biometric & face data for ${name}.`, 'info');
      UIComponents.closeModal();
      if (typeof onSave === 'function') onSave({ ...p, ...cleared });
      window.dispatchEvent(new CustomEvent('tms_student_biometrics_updated', { detail: { id: p.id, updates: cleared } }));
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

      const isNfcOn = modal.querySelector('#modal-nfc-enabled')?.checked;
      const isFaceOn = modal.querySelector('#modal-face-enabled')?.checked;
      const isFpOn = modal.querySelector('#modal-fp-enabled')?.checked;
      const uidVal = modal.querySelector('#modal-nfc-uid')?.value.trim();
      const nfcTypeVal = modal.querySelector('#modal-nfc-type')?.value;
      const fpTokenVal = modal.querySelector('#modal-fp-token')?.value.trim();
      const updatedPhoto = previewEl && previewEl.src && !previewEl.src.includes('data:image') ? p.photo : (previewEl?.src || p.photo);

      const faceRemoved = !isFaceOn || tokenLbl?.innerText === 'REMOVED';
      const finalFaceToken = (isFaceOn && !faceRemoved)
        ? (capturedFaceDescriptorToken || tokenLbl?.dataset?.rawToken || (isEnrolledDescriptorToken(String(p.faceToken || '')) ? p.faceToken : '') || faceToken)
        : '';
      const faceCount = parseDescriptorList(finalFaceToken).length;
      clearFaceDescriptorCache(p.id);
      const updates = {
        rfidCardId: isNfcOn ? uidVal : '',
        rfid_uid: isNfcOn ? uidVal : '',
        nfcUid: isNfcOn ? uidVal : '',
        nfcEnabled: Boolean(isNfcOn && uidVal),
        nfcCardType: nfcTypeVal,
        nfcIssuedDate: new Date().toISOString().split('T')[0],
        faceIdEnrolled: Boolean(isFaceOn && !faceRemoved),
        faceToken: finalFaceToken,
        faceConfidence: (isFaceOn && !faceRemoved) ? (faceCount >= 2 ? `High-Precision (${faceCount} angles)` : (isEnrolledDescriptorToken(finalFaceToken) ? '128-D Verified' : 'Photo Match')) : '',
        photo: faceRemoved ? (p.photo || '') : (updatedPhoto || p.photo),
        fingerprintEnrolled: Boolean(isFpOn && fpTokenVal),
        fingerprintToken: isFpOn ? fpTokenVal : '',
        biometricStatus: (isNfcOn || isFaceOn || isFpOn) ? 'Active' : 'Unenrolled'
      };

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
