// Pure Time-Attack online leaderboard helpers, payload validation, and telemetry physics utilities

export const LEGACY_LEADERBOARD_KEY = 'touge_ta_leaderboard_v1';
export const ONLINE_RESET_FLAG_KEY = 'touge_online_lb_reset_v2';
export const CALLSIGN_STORAGE_KEY = 'touge_driver_callsign_v1';
export const LOCAL_PB_STORAGE_KEY = 'touge_local_pbs_v1';

export const VALID_COURSES = ['AKINA', 'IROHAZAKA', 'USUI', 'NURBURGRING', 'SPA', 'SUZUKA'];
export const VALID_CARS = ['AE86', 'RX7', 'GTR', 'F1', 'ZXRR'];
export const DRIVER_NAME_MAX = 16;
export const DRIVER_NAME_REGEX = /^[a-zA-Z0-9 _-]+$/;
export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const CAR_META = {
  AE86: { short: 'AE86', name: 'AE86 TRUENO', classColor: '#eef2f9', accent: '#ff9e2c' },
  RX7: { short: 'RX-7', name: 'RX-7 FD3S', classColor: '#ffd43b', accent: '#ffd43b' },
  GTR: { short: 'GT-R', name: 'GT-R R32', classColor: '#9fb0c7', accent: '#7aa7e0' },
  F1: { short: 'F1-V10', name: 'F1-V10 TROLL', classColor: '#ff4d6d', accent: '#ff2e55' },
  ZXRR: { short: 'ZX-RR', name: 'ZX-RR MOTOGP', classColor: '#39e75f', accent: '#39e75f' }
};

export function formatTime(sec) {
  if (sec === null || sec === undefined || typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) {
    return '--:--.--';
  }
  const totalCs = Math.floor(sec * 100 + 1e-6);
  const m = Math.floor(totalCs / 6000);
  const s = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function sanitizeDriverName(raw, fallback = 'DRIVER') {
  if (typeof raw !== 'string') return fallback;
  // Never leak full email addresses if passed accidentally
  const withoutDomain = raw.includes('@') ? raw.split('@')[0] : raw;
  const cleaned = withoutDomain
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DRIVER_NAME_MAX)
    .toUpperCase();
  return cleaned.length > 0 ? cleaned : fallback;
}

export function buildEntryDocId(ownerId, courseId, carKey) {
  return `${ownerId}_${courseId}_${carKey}`;
}

export function sanitizeGhost(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const cleaned = [];
  for (let i = 0; i < raw.length; i++) {
    const f = raw[i];
    if (!Array.isArray(f) || f.length < 3) continue;
    const x = Number(f[0]), y = Number(f[1]), ang = Number(f[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(ang)) continue;
    const drift = f[3] ? 1 : 0;
    const s = f.length >= 5 && Number.isFinite(Number(f[4])) ? Number(f[4]) : null;
    cleaned.push(s !== null ? [x, y, ang, drift, s] : [x, y, ang, drift]);
  }
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeOnlineEntry(raw, fallbackId = null) {
  if (!raw || typeof raw !== 'object') return null;
  const ownerId = typeof raw.ownerId === 'string' && ID_REGEX.test(raw.ownerId) && raw.ownerId.length <= 128
    ? raw.ownerId
    : null;
  const courseId = typeof raw.courseId === 'string' && VALID_COURSES.includes(raw.courseId)
    ? raw.courseId
    : null;
  const carKey = typeof raw.carKey === 'string' && VALID_CARS.includes(raw.carKey)
    ? raw.carKey
    : null;
  const time = Number(raw.time);
  const driftScore = Math.round(Number(raw.driftScore));

  if (!ownerId || !courseId || !carKey) return null;
  if (!Number.isFinite(time) || time <= 0.5 || time > 3600) return null;
  if (!Number.isFinite(driftScore) || driftScore < 0 || driftScore > 10000000) return null;

  const expectedId = buildEntryDocId(ownerId, courseId, carKey);
  const id = typeof raw.id === 'string' && raw.id ? raw.id : (fallbackId || expectedId);

  return {
    id,
    ownerId,
    courseId,
    carKey,
    driverName: sanitizeDriverName(raw.driverName, 'DRIVER'),
    time: Math.round(time * 1000) / 1000,
    driftScore,
    weather: raw.weather === 'RAIN' ? 'RAIN' : 'DRY',
    isPublic: raw.isPublic === true,
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null
  };
}

export function validateOnlinePayload(payload) {
  if (!payload || typeof payload !== 'object') return { valid: false, reason: 'Invalid payload object' };
  const { ownerId, courseId, carKey, driverName, time, driftScore, weather, isPublic } = payload;

  if (typeof ownerId !== 'string' || ownerId.length < 1 || ownerId.length > 128 || !ID_REGEX.test(ownerId)) {
    return { valid: false, reason: 'Invalid ownerId' };
  }
  if (!VALID_COURSES.includes(courseId)) return { valid: false, reason: 'Invalid courseId' };
  if (!VALID_CARS.includes(carKey)) return { valid: false, reason: 'Invalid carKey' };
  if (typeof driverName !== 'string' || driverName.length < 1 || driverName.length > DRIVER_NAME_MAX || !DRIVER_NAME_REGEX.test(driverName)) {
    return { valid: false, reason: 'Invalid driverName' };
  }
  if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0.5 || time > 3600) {
    return { valid: false, reason: 'Invalid run time' };
  }
  if (typeof driftScore !== 'number' || !Number.isInteger(driftScore) || driftScore < 0 || driftScore > 10000000) {
    return { valid: false, reason: 'Invalid driftScore' };
  }
  if (weather !== 'DRY' && weather !== 'RAIN') return { valid: false, reason: 'Invalid weather' };
  if (isPublic !== true) return { valid: false, reason: 'isPublic must be true' };

  return { valid: true, reason: null };
}

export function mergePersonalBest(existingEntry, newRun) {
  const cleanTime = Math.round(Number(newRun.time) * 1000) / 1000;
  const cleanDrift = Math.max(0, Math.min(10000000, Math.round(Number(newRun.driftScore) || 0)));
  const cleanWeather = newRun.weather === 'RAIN' ? 'RAIN' : 'DRY';
  const cleanDriver = sanitizeDriverName(newRun.driverName, 'DRIVER');

  if (!existingEntry) {
    return {
      isCreate: true,
      shouldWrite: true,
      improvedTime: true,
      improvedDrift: cleanDrift > 0,
      nextTime: cleanTime,
      nextDrift: cleanDrift,
      nextWeather: cleanWeather,
      nextDriverName: cleanDriver
    };
  }

  const improvedTime = cleanTime < existingEntry.time;
  const improvedDrift = cleanDrift > existingEntry.driftScore;
  const driverChanged = cleanDriver !== existingEntry.driverName;

  return {
    isCreate: false,
    shouldWrite: improvedTime || improvedDrift || driverChanged,
    improvedTime,
    improvedDrift,
    nextTime: improvedTime ? cleanTime : existingEntry.time,
    nextDrift: improvedDrift ? cleanDrift : existingEntry.driftScore,
    nextWeather: improvedTime ? cleanWeather : existingEntry.weather,
    nextDriverName: cleanDriver
  };
}

export function queryLeaderboard(entries, { carFilter = 'ALL', sortBy = 'TIME', scope = 'ALL', currentUid = null } = {}) {
  const list = Array.isArray(entries) ? entries : [];

  // Identify fastest overall entry per car class for the #1 class badge
  const carFastestId = {};
  for (const e of list) {
    if (!carFastestId[e.carKey] || e.time < carFastestId[e.carKey].time) {
      carFastestId[e.carKey] = e;
    }
  }

  let filtered = list.slice();
  if (scope === 'PLAYER') {
    filtered = currentUid ? filtered.filter((e) => e.ownerId === currentUid) : [];
  }
  if (carFilter && carFilter !== 'ALL') {
    filtered = filtered.filter((e) => e.carKey === carFilter);
  }

  if (sortBy === 'DRIFT') {
    filtered.sort((a, b) => (b.driftScore - a.driftScore) || (a.time - b.time));
  } else {
    filtered.sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));
  }

  return filtered.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    isMine: Boolean(currentUid && entry.ownerId === currentUid),
    isClassRecord: Boolean(carFastestId[entry.carKey] && carFastestId[entry.carKey].id === entry.id)
  }));
}

export function getCarClassSummary(entries, carOrder, currentUid = null) {
  const list = Array.isArray(entries) ? entries : [];

  return carOrder.map((carKey) => {
    const carRuns = list.filter((e) => e.carKey === carKey);
    let leader = null;
    for (const e of carRuns) {
      if (!leader || e.time < leader.time) leader = e;
    }
    const myEntry = currentUid ? (carRuns.find((e) => e.ownerId === currentUid) || null) : null;

    return {
      carKey,
      short: CAR_META[carKey]?.short || carKey,
      entryCount: carRuns.length,
      bestTime: leader ? leader.time : null,
      leaderName: leader ? leader.driverName : null,
      myBestTime: myEntry ? myEntry.time : null,
      myBestDrift: myEntry ? myEntry.driftScore : 0,
      isMyLeader: Boolean(leader && currentUid && leader.ownerId === currentUid)
    };
  });
}

export function getPersonalCourseStats(entries, carKey = null, currentUid = null) {
  const list = Array.isArray(entries) ? entries : [];
  const mine = currentUid ? list.filter((e) => e.ownerId === currentUid) : [];
  const filtered = carKey ? mine.filter((e) => e.carKey === carKey) : mine;

  let bestTime = null;
  let bestTimeCar = null;
  let bestScore = 0;
  for (const e of filtered) {
    if (bestTime === null || e.time < bestTime) {
      bestTime = e.time;
      bestTimeCar = e.carKey;
    }
    if (e.driftScore > bestScore) {
      bestScore = e.driftScore;
    }
  }
  return { bestTime, bestTimeCar, bestScore, runCount: filtered.length };
}

export function sanitizeLocalPbStore(raw) {
  const clean = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;

  for (const courseId of VALID_COURSES) {
    const courseRaw = raw[courseId];
    if (!courseRaw || typeof courseRaw !== 'object' || Array.isArray(courseRaw)) continue;
    for (const carKey of VALID_CARS) {
      const rec = courseRaw[carKey];
      if (!rec || typeof rec !== 'object') continue;
      const bestTime = Number(rec.bestTime);
      const bestDrift = Math.round(Number(rec.bestDrift || 0));
      const validTime = Number.isFinite(bestTime) && bestTime > 0.5 && bestTime <= 3600
        ? Math.round(bestTime * 1000) / 1000
        : null;
      const validDrift = Number.isFinite(bestDrift) && bestDrift >= 0 && bestDrift <= 10000000
        ? bestDrift
        : 0;
      if (validTime === null && validDrift === 0) continue;
      if (!clean[courseId]) clean[courseId] = {};
      clean[courseId][carKey] = {
        bestTime: validTime,
        bestDrift: validDrift,
        weather: rec.weather === 'RAIN' ? 'RAIN' : 'DRY',
        updatedAt: typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now()
      };
    }
  }
  return clean;
}

export function recordLocalPersonalBest(store, { courseId, carKey, time, driftScore, weather }) {
  const nextStore = sanitizeLocalPbStore(store);
  if (!VALID_COURSES.includes(courseId) || !VALID_CARS.includes(carKey)) {
    return { store: nextStore, improvedTime: false, improvedDrift: false, bestTime: null, bestDrift: 0 };
  }
  const cleanTime = Math.round(Number(time) * 1000) / 1000;
  if (!Number.isFinite(cleanTime) || cleanTime <= 0.5 || cleanTime > 3600) {
    return { store: nextStore, improvedTime: false, improvedDrift: false, bestTime: null, bestDrift: 0 };
  }
  const cleanDrift = Math.max(0, Math.min(10000000, Math.round(Number(driftScore) || 0)));
  const cleanWeather = weather === 'RAIN' ? 'RAIN' : 'DRY';

  if (!nextStore[courseId]) nextStore[courseId] = {};
  const existing = nextStore[courseId][carKey] || null;
  const improvedTime = !existing || existing.bestTime === null || cleanTime < existing.bestTime;
  const improvedDrift = !existing || cleanDrift > existing.bestDrift;

  const bestTime = improvedTime ? cleanTime : existing.bestTime;
  const bestDrift = improvedDrift ? cleanDrift : existing.bestDrift;

  nextStore[courseId][carKey] = {
    bestTime,
    bestDrift,
    weather: improvedTime ? cleanWeather : existing.weather,
    updatedAt: Date.now()
  };

  return { store: nextStore, improvedTime, improvedDrift, bestTime, bestDrift };
}

export function getEffectivePersonalCourseStats({ onlineEntries, localStore, courseId, carKey = null, currentUid = null }) {
  const onlineStats = getPersonalCourseStats(onlineEntries, carKey, currentUid);
  let bestTime = onlineStats.bestTime;
  let bestTimeCar = onlineStats.bestTimeCar;
  let bestScore = onlineStats.bestScore;

  const courseLocal = localStore && localStore[courseId] ? localStore[courseId] : null;
  if (courseLocal) {
    const carsToCheck = carKey ? [carKey] : VALID_CARS;
    for (const cKey of carsToCheck) {
      const rec = courseLocal[cKey];
      if (!rec) continue;
      if (rec.bestTime !== null && (bestTime === null || rec.bestTime < bestTime)) {
        bestTime = rec.bestTime;
        bestTimeCar = cKey;
      }
      if (rec.bestDrift > bestScore) {
        bestScore = rec.bestDrift;
      }
    }
  }

  return { bestTime, bestTimeCar, bestScore };
}

export function computeGhostDelta({ ghost, ghostBestTime, tickCount, runTime, carS, carSpeed, finishS, ghostStride = 2 }) {
  if (!Array.isArray(ghost) || ghost.length === 0) return null;
  const gIdx = Math.floor(tickCount / ghostStride);
  const clampedIdx = Math.min(ghost.length - 1, Math.max(0, gIdx));
  const gf = ghost[clampedIdx];
  if (!Array.isArray(gf) || gf.length < 5 || !Number.isFinite(gf[4])) return null;

  const effSpeed = Math.max(260, Number.isFinite(carSpeed) ? carSpeed : 0);

  // If the ghost has already crossed the finish line, add elapsed time past ghostBestTime
  if (gIdx >= ghost.length - 1 && Number.isFinite(ghostBestTime) && ghostBestTime > 0) {
    const timePastFinish = Math.max(0, runTime - ghostBestTime);
    const remainingDistTime = Math.max(0, (finishS - carS) / effSpeed);
    return Math.min(99.99, timePastFinish + remainingDistTime);
  }

  const raw = (gf[4] - carS) / effSpeed;
  return Math.max(-99.99, Math.min(99.99, raw));
}

export function clampStartBarricadePos(carState, activeNodes, startNodeIdx, halfWid) {
  if (!activeNodes || activeNodes.length === 0 || activeNodes[0].id !== 0) return false;
  const barIdx = Math.max(0, Math.min(activeNodes.length - 1, startNodeIdx - 4));
  const barNode = activeNodes[barIdx];
  if (!barNode || carState.s >= barNode.s) return false;

  const maxLat = Math.max(0, barNode.halfWidth - halfWid - 2);
  const clampedLat = Math.max(-maxLat, Math.min(maxLat, carState.latOffset));

  carState.x = barNode.x + barNode.nx * clampedLat;
  carState.y = barNode.y + barNode.ny * clampedLat;
  carState.s = barNode.s;
  carState.latOffset = clampedLat;
  carState.nearestArrayIdx = barIdx;

  const backSpd = -(carState.vx * barNode.tx + carState.vy * barNode.ty);
  if (backSpd > 0) {
    carState.vx += barNode.tx * backSpd;
    carState.vy += barNode.ty * backSpd;
  }
  return true;
}

export function formatAuthError(error, hostname = (typeof window !== 'undefined' ? window.location.hostname : '')) {
  const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : '';
  switch (code) {
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window closed before finishing. If you are in an embedded preview, allow popups or open the app in a new tab.';
    case 'auth/cancelled-popup-request':
      return 'A sign-in popup was already open. Click Sign In again.';
    case 'auth/unauthorized-domain':
      return `This domain (${hostname || 'current host'}) is not authorized for Google Sign-In. Open the app from its preview URL or add it in Firebase Auth settings.`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled for this Firebase project.';
    case 'auth/network-request-failed':
      return 'Network error contacting Google Sign-In. Check your connection and try again.';
    case 'auth/web-storage-unsupported':
      return 'Browser storage is blocked in this frame. Allow cookies/storage or open the app in a new tab.';
    default:
      return code
        ? `Google Sign-In failed (${code}). Try allowing popups or opening the app in a new tab.`
        : 'Google Sign-In failed. Your personal bests are still saved locally on this device.';
  }
}

