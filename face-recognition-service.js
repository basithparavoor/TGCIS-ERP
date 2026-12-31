/**
 * TGCIS ERP — High-Precision Face Detection & Multi-Sample 128-D Biometric Verification
 * Powered by @vladmandic/face-api (TinyFaceDetector 416 + Full FaceLandmark68Net + FaceRecognitionNet)
 *
 * Anti-false-positive safeguards:
 *   1. Full 68-point facial landmark alignment (NOT tiny landmarks)
 *   2. Strict Euclidean distance cutoffs:
 *        - 1-to-1 verification (selected student): <= 0.42
 *        - 1-to-N identification (all enrolled):   <= 0.39
 *   3. Second-best margin separation check (gap >= 0.06) to reject ambiguous look-alikes
 *   4. Multi-frame stability check (2 consecutive frames must agree <= 0.32; averaged descriptor)
 *   5. Quality gates: single face only, minimum face size, max head tilt/roll (<= 22°)
 *   6. Enrolled-only matching: NEVER blindly matches strangers against un-enrolled ID thumbnails
 *   7. Multi-sample FD2 templates (up to 3 angles) + full backward compatibility with FD1 templates
 */

const FACE_API_SCRIPT = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/dist/face-api.js';
const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/model';

// Strict research-grade Euclidean distance thresholds (lower = stricter)
export const FACE_MATCH_THRESHOLD_1TO1 = 0.42;
export const FACE_MATCH_THRESHOLD_1TON = 0.39;
export const FACE_MATCH_THRESHOLD = FACE_MATCH_THRESHOLD_1TON;
export const FACE_MARGIN_GAP = 0.06;
export const FACE_MAX_TILT_DEG = 22;
export const FACE_MIN_LIVE_BOX_PX = 100;
export const FACE_MIN_REF_BOX_PX = 56;
export const FACE_DETECTOR_SCORE_LIVE = 0.62;
export const FACE_DETECTOR_SCORE_REF = 0.55;
export const FACE_FRAME_AGREE_DIST = 0.32;

let _scriptPromise = null;
let _modelsPromise = null;
const _descriptorCache = new Map(); // studentId -> { key, descriptors: Float32Array[] }

function loadScriptOnce() {
  if (typeof window !== 'undefined' && window.faceapi) return Promise.resolve(window.faceapi);
  if (_scriptPromise) return _scriptPromise;

  _scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${FACE_API_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window.faceapi));
      existing.addEventListener('error', () => reject(new Error('Failed to load face recognition engine.')));
      return;
    }
    const s = document.createElement('script');
    s.src = FACE_API_SCRIPT;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onload = () => {
      if (window.faceapi) resolve(window.faceapi);
      else reject(new Error('Face recognition library did not initialize.'));
    };
    s.onerror = () => {
      _scriptPromise = null;
      reject(new Error('Could not load AI face models (check internet connection).'));
    };
    document.head.appendChild(s);
  });
  return _scriptPromise;
}

export async function ensureFaceModels(onStatus = null) {
  if (onStatus) onStatus('Loading high-precision AI Face ID engine…');
  const faceapi = await loadScriptOnce();
  if (!_modelsPromise) {
    _modelsPromise = (async () => {
      if (onStatus) onStatus('Loading full 68-point facial landmark & neural models…');
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
      ]);
      return faceapi;
    })().catch((err) => {
      _modelsPromise = null;
      throw err;
    });
  }
  await _modelsPromise;
  return faceapi;
}

export function isEnrolledDescriptorToken(token) {
  return typeof token === 'string' && (token.startsWith('FD2:') || token.startsWith('FD1:'));
}

export function serializeDescriptor(descriptor) {
  if (!descriptor) return '';
  const arr = Array.from(descriptor).map((n) => Number(Number(n).toFixed(5)));
  return `FD1:${JSON.stringify(arr)}`;
}

export function serializeDescriptorList(descriptors = []) {
  const valid = (descriptors || []).filter((d) => d && d.length === 128).slice(-3);
  if (!valid.length) return '';
  if (valid.length === 1) return serializeDescriptor(valid[0]);
  const packed = valid.map((d) => Array.from(d).map((n) => Number(Number(n).toFixed(5))));
  return `FD2:${JSON.stringify(packed)}`;
}

export function parseDescriptorList(token) {
  if (!token || typeof token !== 'string') return [];
  if (token.startsWith('FD2:')) {
    try {
      const list = JSON.parse(token.slice(4));
      if (Array.isArray(list)) {
        return list
          .filter((arr) => Array.isArray(arr) && arr.length === 128)
          .map((arr) => new Float32Array(arr));
      }
    } catch (_) {}
    return [];
  }
  if (token.startsWith('FD1:')) {
    try {
      const arr = JSON.parse(token.slice(4));
      if (Array.isArray(arr) && arr.length === 128) {
        return [new Float32Array(arr)];
      }
    } catch (_) {}
  }
  return [];
}

export function parseDescriptor(token) {
  const list = parseDescriptorList(token);
  return list.length ? list[0] : null;
}

export function euclideanDistance(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function averageDescriptors(descriptors) {
  const valid = (descriptors || []).filter((d) => d && d.length === 128);
  if (!valid.length) return null;
  if (valid.length === 1) return valid[0];
  const avg = new Float32Array(128);
  for (const d of valid) {
    for (let i = 0; i < 128; i++) avg[i] += d[i];
  }
  let norm = 0;
  for (let i = 0; i < 128; i++) {
    avg[i] /= valid.length;
    norm += avg[i] * avg[i];
  }
  // Re-normalize to unit sphere if descriptor magnitude > 0
  if (norm > 0 && Math.abs(Math.sqrt(norm) - 1) > 0.05) {
    const origNorm = Math.sqrt(
      Array.from(valid[0]).reduce((acc, v) => acc + v * v, 0)
    );
    const scale = origNorm / Math.sqrt(norm);
    for (let i = 0; i < 128; i++) avg[i] *= scale;
  }
  return avg;
}

/**
 * Honest similarity curve calibrated to ResNet-34 face-api Euclidean distances:
 *   dist=0.00 -> 99.9%
 *   dist=0.25 -> 91%
 *   dist=0.35 -> 80%
 *   dist=0.39 -> 74% (strict 1-to-N cutoff)
 *   dist=0.45 -> 61% (rejected)
 *   dist=0.54 -> 42% (clearly different person)
 *   dist>=0.70 -> 10%
 */
export function distanceToConfidence(distance) {
  if (!Number.isFinite(distance)) return 0;
  if (distance <= 0.25) return Number((99.9 - distance * 35.6).toFixed(1));
  if (distance <= 0.40) return Number((91.0 - (distance - 0.25) * 120).toFixed(1));
  if (distance <= 0.70) return Number(Math.max(10, 73.0 - (distance - 0.40) * 210).toFixed(1));
  return Number(Math.max(0, 10 - (distance - 0.70) * 30).toFixed(1));
}

function getEyeTiltDegrees(landmarks) {
  try {
    const leftEye = landmarks.getLeftEye();
    const rightEye = landmarks.getRightEye();
    if (!leftEye?.length || !rightEye?.length) return 0;
    const avg = (pts) => pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, y: acc.y + p.y / pts.length }), { x: 0, y: 0 });
    const l = avg(leftEye);
    const r = avg(rightEye);
    return Math.abs((Math.atan2(r.y - l.y, r.x - l.x) * 180) / Math.PI);
  } catch (_) {
    return 0;
  }
}

/**
 * Estimate horizontal head yaw ratio from 68-point facial landmarks.
 * Returns normalized ratio in [-1, +1]:
 *   ~0.0  = looking straight ahead
 *   >0.16 = turned toward image-right (viewer's right if unmirrored, viewer's left if mirrored)
 *   <-0.16 = turned toward image-left
 */
function getYawRatio(landmarks) {
  try {
    const nose = landmarks.getNose();
    const jaw = landmarks.getJawOutline();
    if (!nose?.length || !jaw || jaw.length < 17) return 0;
    const noseTip = nose[3] || nose[Math.floor(nose.length / 2)];
    const leftJaw = jaw[0];
    const rightJaw = jaw[16];
    const faceWidth = Math.max(1, Math.hypot(rightJaw.x - leftJaw.x, rightJaw.y - leftJaw.y));
    const midX = (leftJaw.x + rightJaw.x) / 2;
    return Number((((noseTip.x - midX) / faceWidth) * 2).toFixed(3));
  } catch (_) {
    return 0;
  }
}

export function classifyPose(yawRatio, isMirrored = true) {
  // Map image-space nose offset to physical viewer direction
  const effective = isMirrored ? -yawRatio : yawRatio;
  if (Math.abs(effective) <= 0.14) return 'center';
  return effective < 0 ? 'left' : 'right';
}

function loadImageForFace(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = url;
  });
}

function grabVideoCanvas(videoEl, maxWidth = 640) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(maxWidth, videoEl.videoWidth);
  canvas.height = Math.round((canvas.width / videoEl.videoWidth) * videoEl.videoHeight);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Detect a single crisp face and compute its 128-D neural descriptor from a <video>, <img>, or <canvas>.
 * Applies strict single-face, minimum-size, detector confidence, and head-tilt quality gates.
 */
export async function detectAndDescribe(element, onStatus = null, options = {}) {
  const faceapi = await ensureFaceModels(onStatus);
  if (!element) return { found: false, reason: 'NO_SOURCE' };

  const isRef = Boolean(options.isReference);
  const minScore = options.minScore ?? (isRef ? FACE_DETECTOR_SCORE_REF : FACE_DETECTOR_SCORE_LIVE);
  const minBox = options.minBoxPx ?? (isRef ? FACE_MIN_REF_BOX_PX : FACE_MIN_LIVE_BOX_PX);
  const checkSingleFace = options.strictSingleFace !== false && !isRef;

  const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: minScore });

  let detections;
  if (checkSingleFace) {
    detections = await faceapi
      .detectAllFaces(element, opts)
      .withFaceLandmarks(false)
      .withFaceDescriptors();
  } else {
    const single = await faceapi
      .detectSingleFace(element, opts)
      .withFaceLandmarks(false)
      .withFaceDescriptor();
    detections = single ? [single] : [];
  }

  if (!detections || !detections.length) {
    return { found: false, reason: 'NO_FACE' };
  }

  if (checkSingleFace && detections.length > 1) {
    // Allow multiple faces ONLY if one is clearly dominant foreground and others are tiny background
    const sorted = [...detections].sort((a, b) => (b.detection.box.width * b.detection.box.height) - (a.detection.box.width * a.detection.box.height));
    const area0 = sorted[0].detection.box.width * sorted[0].detection.box.height;
    const area1 = sorted[1].detection.box.width * sorted[1].detection.box.height;
    if (area1 > area0 * 0.35) {
      return { found: false, reason: 'TOO_MANY_FACES', count: detections.length };
    }
    detections = [sorted[0]];
  }

  const det = detections[0];
  const box = det.detection?.box;
  if (!det.descriptor || !box) return { found: false, reason: 'NO_FACE' };

  if (box.width < minBox || box.height < minBox) {
    return { found: false, reason: 'TOO_SMALL', width: Math.round(box.width) };
  }

  const tiltDeg = getEyeTiltDegrees(det.landmarks);
  const allowTurn = Boolean(options.allowTurn);
  const yawRatio = getYawRatio(det.landmarks);
  const pose = classifyPose(yawRatio, Boolean(options.isMirrored));

  if (!isRef && tiltDeg > FACE_MAX_TILT_DEG) {
    return { found: false, reason: 'TILTED', tiltDeg: Math.round(tiltDeg), yawRatio, pose };
  }

  return {
    found: true,
    descriptor: det.descriptor,
    box,
    score: det.detection?.score || 0,
    tiltDeg: Number(tiltDeg.toFixed(1)),
    yawRatio,
    pose,
    allowTurn
  };
}

/**
 * Capture 2 consecutive stable frames from a live video stream and return their averaged descriptor.
 * Rejects motion blur, camera shake, or sudden face changes between frames.
 */
async function captureStableLiveDescriptor(videoEl, onStatus = null) {
  const c1 = grabVideoCanvas(videoEl, 640);
  const f1 = await detectAndDescribe(c1, onStatus, { isReference: false, strictSingleFace: true });
  if (!f1.found) return f1;

  await delay(130);
  const c2 = grabVideoCanvas(videoEl, 640);
  const f2 = await detectAndDescribe(c2, null, { isReference: false, strictSingleFace: true });
  if (!f2.found) return f2;

  const interFrameDist = euclideanDistance(f1.descriptor, f2.descriptor);
  if (interFrameDist > FACE_FRAME_AGREE_DIST) {
    return { found: false, reason: 'UNSTABLE_FRAME', interFrameDist };
  }

  return {
    found: true,
    descriptor: averageDescriptors([f1.descriptor, f2.descriptor]),
    box: f2.box,
    score: (f1.score + f2.score) / 2,
    tiltDeg: f2.tiltDeg
  };
}

function describeFailureReason(det) {
  if (det.reason === 'TOO_MANY_FACES') {
    return 'Multiple faces detected in frame. Ensure only ONE person faces the camera and retry.';
  }
  if (det.reason === 'TOO_SMALL') {
    return 'Face is too far from the camera. Move closer so your face fills the guide oval.';
  }
  if (det.reason === 'TILTED') {
    return `Hold your head straight (tilt ${det.tiltDeg}° detected) and look directly at the camera.`;
  }
  if (det.reason === 'UNSTABLE_FRAME') {
    return 'Hold still for a moment — movement detected between frames. Please retry.';
  }
  return 'NOT FOUND — No clear face detected in camera frame. Center face in good lighting and retry.';
}

/**
 * Resolve a student's enrolled 128-D descriptor list strictly from:
 *   `faceToken` / `face_token` (`FD2:` multi-sample or `FD1:` single-sample).
 * Official student photograph (`student.photo`) is kept strictly separate and is NEVER used for Face ID matching.
 */
export async function getStudentDescriptors(student) {
  if (!student) return [];
  const rawToken = student.faceToken || student.face_token || '';
  const cacheKey = `${rawToken.slice(0, 48)}|${rawToken.length}`;

  const cached = _descriptorCache.get(student.id);
  if (cached && cached.key === cacheKey) return cached.descriptors;

  const parsedList = parseDescriptorList(rawToken);
  _descriptorCache.set(student.id, { key: cacheKey, descriptors: parsedList });
  return parsedList;
}

export async function getStudentDescriptor(student) {
  const list = await getStudentDescriptors(student);
  return list.length ? list[0] : null;
}

function scoreAgainstTemplate(liveDesc, refList, threshold) {
  if (!refList || !refList.length) return { dist: Infinity, consensusOk: false };
  const dists = refList.map((d) => euclideanDistance(liveDesc, d)).sort((a, b) => a - b);
  const best = dists[0];
  // If 3 samples exist, require at least 2 samples to agree within threshold + 0.06
  const consensusOk = dists.length >= 3 ? dists[1] <= threshold + 0.06 : true;
  return { dist: best, consensusOk };
}

export function clearFaceDescriptorCache(studentId = null) {
  if (studentId) _descriptorCache.delete(studentId);
  else _descriptorCache.clear();
}

/**
 * Strictly verify a live webcam frame against either:
 *   - `specificStudent` (1-to-1 check, threshold 0.42)
 *   - `students` list (1-to-N check across enrolled Face ID profiles ONLY, threshold 0.39 + margin gap 0.06)
 */
export async function matchFrameAgainstStudents(videoEl, students = [], specificStudent = null, onStatus = null) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    return { status: 'NO_CAMERA', message: 'Camera is not active. Turn on webcam first to scan a face.' };
  }

  if (onStatus) onStatus('Capturing stable face frame…');
  const live = await captureStableLiveDescriptor(videoEl, onStatus);
  if (!live.found) {
    return {
      status: 'NOT_FOUND',
      reason: live.reason,
      message: describeFailureReason(live)
    };
  }

  // 1-to-1 verification against a specifically selected student
  if (specificStudent) {
    if (onStatus) onStatus(`Strictly verifying face against ${specificStudent.fullName}…`);
    const refList = await getStudentDescriptors(specificStudent);
    if (!refList.length) {
      return {
        status: 'NO_REFERENCE',
        student: specificStudent,
        message: `No enrolled Face ID template found for ${specificStudent.fullName}. Click "Record & Enroll Student Face ID" first.`
      };
    }
    const { dist, consensusOk } = scoreAgainstTemplate(live.descriptor, refList, FACE_MATCH_THRESHOLD_1TO1);
    const conf = distanceToConfidence(dist);
    if (dist <= FACE_MATCH_THRESHOLD_1TO1 && consensusOk) {
      return {
        status: 'MATCHED',
        student: specificStudent,
        distance: Number(dist.toFixed(3)),
        confidence: `${conf}%`
      };
    }
    return {
      status: 'MISMATCH',
      student: specificStudent,
      distance: Number(dist.toFixed(3)),
      confidence: `${conf}%`,
      message: `MISMATCH — This face does NOT match ${specificStudent.fullName} (similarity ${conf}%, dist ${dist.toFixed(3)}). Attendance NOT marked.`
    };
  }

  // 1-to-N matching strictly across enrolled Face ID biometric templates ONLY (NEVER student.photo)
  const candidates = (students || []).filter((s) => {
    const tok = s.faceToken || s.face_token || '';
    return isEnrolledDescriptorToken(tok);
  });

  if (!candidates.length) {
    return {
      status: 'NO_ENROLLED',
      message: 'No students have a Face ID biometric template enrolled yet. Capture Face ID in Smart Biometrics first (official student photographs are separate and never used for Face ID matching).'
    };
  }

  candidates.sort((a, b) => {
    const aHas = isEnrolledDescriptorToken(a.faceToken || a.face_token || '') ? 0 : 1;
    const bHas = isEnrolledDescriptorToken(b.faceToken || b.face_token || '') ? 0 : 1;
    return aHas - bHas;
  });

  if (onStatus) onStatus(`Comparing against ${candidates.length} enrolled Face ID profile(s)…`);

  let bestStudent = null;
  let bestDist = Infinity;
  let bestConsensus = false;
  let secondBestDist = Infinity;
  let comparedCount = 0;

  for (const stu of candidates) {
    const refList = await getStudentDescriptors(stu);
    if (!refList.length) continue;
    comparedCount++;
    const { dist, consensusOk } = scoreAgainstTemplate(live.descriptor, refList, FACE_MATCH_THRESHOLD_1TON);
    if (dist < bestDist) {
      secondBestDist = bestDist;
      bestDist = dist;
      bestStudent = stu;
      bestConsensus = consensusOk;
    } else if (dist < secondBestDist) {
      secondBestDist = dist;
    }
  }

  if (comparedCount === 0) {
    return {
      status: 'NO_ENROLLED',
      message: 'Enrolled Face ID templates could not be verified. Re-enroll student Face ID via webcam.'
    };
  }

  const conf = distanceToConfidence(bestDist);
  const margin = comparedCount >= 2 && Number.isFinite(secondBestDist) ? (secondBestDist - bestDist) : Infinity;

  if (bestStudent && bestDist <= FACE_MATCH_THRESHOLD_1TON && bestConsensus) {
    // Ambiguity check: reject if another student is too close in embedding space
    if (margin < FACE_MARGIN_GAP) {
      return {
        status: 'MISMATCH',
        distance: Number(bestDist.toFixed(3)),
        confidence: `${conf}%`,
        message: `AMBIGUOUS SCAN — Two enrolled profiles scored too closely (gap ${margin.toFixed(3)}). Improve lighting, look straight ahead, and retry.`
      };
    }
    return {
      status: 'MATCHED',
      student: bestStudent,
      distance: Number(bestDist.toFixed(3)),
      confidence: `${conf}%`
    };
  }

  return {
    status: 'NOT_FOUND',
    distance: Number(bestDist.toFixed(3)),
    confidence: `${conf}%`,
    message: `NOT REGISTERED / NO MATCH — Closest similarity ${conf}% (dist ${bestDist.toFixed(3)}, requires ≤ ${FACE_MATCH_THRESHOLD_1TON}). Attendance NOT marked.`
  };
}

export default {
  FACE_MATCH_THRESHOLD,
  FACE_MATCH_THRESHOLD_1TO1,
  FACE_MATCH_THRESHOLD_1TON,
  FACE_MARGIN_GAP,
  ensureFaceModels,
  isEnrolledDescriptorToken,
  detectAndDescribe,
  classifyPose,
  serializeDescriptor,
  serializeDescriptorList,
  parseDescriptor,
  parseDescriptorList,
  euclideanDistance,
  distanceToConfidence,
  getStudentDescriptor,
  getStudentDescriptors,
  clearFaceDescriptorCache,
  matchFrameAgainstStudents
};
