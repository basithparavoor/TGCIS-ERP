/**
 * TGCIS ERP — Real In-Browser Face Detection & 128-D Neural Verification Service
 * Powered by @vladmandic/face-api (TinyFaceDetector + FaceLandmark68Tiny + FaceRecognitionNet)
 *
 * Strictly verifies faces before marking attendance:
 *   - If no face is detected in the camera frame -> NOT_FOUND
 *   - If face does not match enrolled descriptor/photo (distance > threshold) -> NOT_FOUND / MISMATCH
 *   - Never falls back to a random or default student.
 */

const FACE_API_SCRIPT = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/dist/face-api.js';
const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/model';

// Standard strict face-api Euclidean distance threshold (lower = stricter)
export const FACE_MATCH_THRESHOLD = 0.54;

let _scriptPromise = null;
let _modelsPromise = null;
const _descriptorCache = new Map(); // studentId -> { key, descriptor: Float32Array | null }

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
  if (onStatus) onStatus('Loading AI Face Recognition engine…');
  const faceapi = await loadScriptOnce();
  if (!_modelsPromise) {
    _modelsPromise = (async () => {
      if (onStatus) onStatus('Loading neural face detection models…');
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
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

export function serializeDescriptor(descriptor) {
  if (!descriptor) return '';
  const arr = Array.from(descriptor).map((n) => Number(Number(n).toFixed(5)));
  return `FD1:${JSON.stringify(arr)}`;
}

export function parseDescriptor(token) {
  if (!token || typeof token !== 'string' || !token.startsWith('FD1:')) return null;
  try {
    const arr = JSON.parse(token.slice(4));
    if (Array.isArray(arr) && arr.length === 128) {
      return new Float32Array(arr);
    }
  } catch (_) {}
  return null;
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

export function distanceToConfidence(distance) {
  if (!Number.isFinite(distance)) return 0;
  // Linear mapping: dist=0 -> 99.9%, dist=0.35 -> 78%, dist=0.54 -> 66%, dist>=1.0 -> 10%
  const score = Math.max(0, Math.min(99.9, (1 - Math.min(distance, 1.0) * 0.62) * 100));
  return Number(score.toFixed(1));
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

/**
 * Detect a single face and compute its 128-D neural descriptor from a <video>, <img>, or <canvas>.
 */
export async function detectAndDescribe(element, onStatus = null) {
  const faceapi = await ensureFaceModels(onStatus);
  if (!element) return { found: false, reason: 'NO_SOURCE' };

  const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 });
  const detection = await faceapi
    .detectSingleFace(element, opts)
    .withFaceLandmarks(true)
    .withFaceDescriptor();

  if (!detection || !detection.descriptor) {
    return { found: false, reason: 'NO_FACE' };
  }
  return {
    found: true,
    descriptor: detection.descriptor,
    box: detection.detection?.box || null,
    score: detection.detection?.score || 0
  };
}

/**
 * Resolve a student's real 128-D face descriptor from either:
 *   1. Enrolled `faceToken` / `face_token` starting with `FD1:` (instant)
 *   2. Student `photo` URL/dataURL (computed once and cached in memory)
 */
export async function getStudentDescriptor(student) {
  if (!student) return null;
  const rawToken = student.faceToken || student.face_token || '';
  const photo = student.photo || '';
  const cacheKey = `${rawToken.slice(0, 48)}|${photo.slice(0, 80)}`;

  const cached = _descriptorCache.get(student.id);
  if (cached && cached.key === cacheKey) return cached.descriptor;

  const parsed = parseDescriptor(rawToken);
  if (parsed) {
    _descriptorCache.set(student.id, { key: cacheKey, descriptor: parsed });
    return parsed;
  }

  if (photo && (photo.startsWith('data:image') || photo.startsWith('http'))) {
    try {
      const img = await loadImageForFace(photo);
      const res = await detectAndDescribe(img);
      const desc = res.found ? res.descriptor : null;
      _descriptorCache.set(student.id, { key: cacheKey, descriptor: desc });
      return desc;
    } catch (_) {
      _descriptorCache.set(student.id, { key: cacheKey, descriptor: null });
      return null;
    }
  }

  _descriptorCache.set(student.id, { key: cacheKey, descriptor: null });
  return null;
}

export function clearFaceDescriptorCache(studentId = null) {
  if (studentId) _descriptorCache.delete(studentId);
  else _descriptorCache.clear();
}

/**
 * Verify a live webcam frame against either:
 *   - `specificStudent` (1-to-1 strict check)
 *   - `students` list (1-to-N best match among enrolled faces/photos)
 */
export async function matchFrameAgainstStudents(videoEl, students = [], specificStudent = null, onStatus = null) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    return { status: 'NO_CAMERA', message: 'Camera is not active. Turn on webcam first to scan a face.' };
  }

  // Capture crisp frame to canvas so detection works reliably even if stream flickers
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(640, videoEl.videoWidth);
  canvas.height = Math.round((canvas.width / videoEl.videoWidth) * videoEl.videoHeight);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

  if (onStatus) onStatus('Scanning camera frame for a face…');
  const live = await detectAndDescribe(canvas, onStatus);
  if (!live.found) {
    return {
      status: 'NOT_FOUND',
      message: 'NOT FOUND — No face detected in camera frame. Center face clearly with good lighting and retry.'
    };
  }

  // 1-to-1 verification against a specifically selected student
  if (specificStudent) {
    if (onStatus) onStatus(`Verifying face against ${specificStudent.fullName}…`);
    const refDesc = await getStudentDescriptor(specificStudent);
    if (!refDesc) {
      return {
        status: 'NO_REFERENCE',
        student: specificStudent,
        message: `No valid enrolled face template or face photo found for ${specificStudent.fullName}. Click "Record & Enroll Student Face ID" first.`
      };
    }
    const dist = euclideanDistance(live.descriptor, refDesc);
    const conf = distanceToConfidence(dist);
    if (dist <= FACE_MATCH_THRESHOLD) {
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
      message: `NOT FOUND / MISMATCH — This face does not match ${specificStudent.fullName} (similarity ${conf}%). Attendance NOT marked.`
    };
  }

  // 1-to-N matching across all students with enrolled face templates or photos
  const candidates = (students || []).filter((s) => {
    const tok = s.faceToken || s.face_token || '';
    return tok.startsWith('FD1:') || Boolean(s.faceIdEnrolled && s.photo) || Boolean(s.photo);
  });

  if (!candidates.length) {
    return {
      status: 'NO_ENROLLED',
      message: 'NOT FOUND — No students have an enrolled Face ID or photo yet. Enroll student Face ID first.'
    };
  }

  // Prefer students with stored FD1 descriptors first for instant lookup
  candidates.sort((a, b) => {
    const aHas = (a.faceToken || a.face_token || '').startsWith('FD1:') ? 0 : 1;
    const bHas = (b.faceToken || b.face_token || '').startsWith('FD1:') ? 0 : 1;
    return aHas - bHas;
  });

  if (onStatus) onStatus(`Comparing face against ${candidates.length} enrolled profile(s)…`);

  let bestStudent = null;
  let bestDist = Infinity;
  let comparedCount = 0;

  for (const stu of candidates) {
    const refDesc = await getStudentDescriptor(stu);
    if (!refDesc) continue;
    comparedCount++;
    const dist = euclideanDistance(live.descriptor, refDesc);
    if (dist < bestDist) {
      bestDist = dist;
      bestStudent = stu;
    }
  }

  if (comparedCount === 0) {
    return {
      status: 'NO_ENROLLED',
      message: 'NOT FOUND — Enrolled student photos could not be verified for face landmarks. Re-enroll Face ID via webcam.'
    };
  }

  const conf = distanceToConfidence(bestDist);
  if (bestStudent && bestDist <= FACE_MATCH_THRESHOLD) {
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
    message: `NOT FOUND — Face detected, but it does not match any enrolled student (closest ${conf}%). Attendance NOT marked.`
  };
}

export default {
  FACE_MATCH_THRESHOLD,
  ensureFaceModels,
  detectAndDescribe,
  serializeDescriptor,
  parseDescriptor,
  euclideanDistance,
  distanceToConfidence,
  getStudentDescriptor,
  clearFaceDescriptorCache,
  matchFrameAgainstStudents
};
