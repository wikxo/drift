// Pure Time-Attack online leaderboard helpers, payload validation, and telemetry physics utilities

export const LEGACY_LEADERBOARD_KEY = 'touge_ta_leaderboard_v1';
export const ONLINE_RESET_FLAG_KEY = 'touge_online_lb_reset_v2';
export const CALLSIGN_STORAGE_KEY = 'touge_driver_callsign_v1';
export const LOCAL_PB_STORAGE_KEY = 'touge_local_pbs_v1';
export const GHOST_PREFS_STORAGE_KEY = 'touge_ghost_prefs_v1';
export const GFX_QUALITY_STORAGE_KEY = 'touge_gfx_quality_v1';

export const KEY_BITS = Object.freeze({
  UP: 1,
  LEFT: 2,
  DOWN: 4,
  RIGHT: 8,
  HANDBRAKE: 16
});

export function packKeyMask(keys) {
  if (!keys || typeof keys !== 'object') return 0;
  let mask = 0;
  if (keys.up) mask |= KEY_BITS.UP;
  if (keys.left) mask |= KEY_BITS.LEFT;
  if (keys.down) mask |= KEY_BITS.DOWN;
  if (keys.right) mask |= KEY_BITS.RIGHT;
  if (keys.handbrake) mask |= KEY_BITS.HANDBRAKE;
  return mask;
}

export function unpackKeyMask(mask) {
  const m = Number.isFinite(mask) ? (Math.round(mask) & 31) : 0;
  return {
    up: Boolean(m & KEY_BITS.UP),
    left: Boolean(m & KEY_BITS.LEFT),
    down: Boolean(m & KEY_BITS.DOWN),
    right: Boolean(m & KEY_BITS.RIGHT),
    handbrake: Boolean(m & KEY_BITS.HANDBRAKE)
  };
}

export const VALID_COURSES = ['AKINA', 'IROHAZAKA', 'USUI', 'NURBURGRING', 'SPA', 'SUZUKA'];
export const DAILY_COURSE_REGEX = /^DAILY_20[2-9][0-9](0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$/;
export const VALID_CARS = ['AE86', 'RX7', 'GTR', 'QUATTRO', 'GT3RS', 'AMGGT3', 'JESKO', 'VALKYRIE', 'F1', 'ZXRR'];
export const DRIVER_NAME_MAX = 16;
export const DRIVER_NAME_REGEX = /^[a-zA-Z0-9 _-]+$/;
export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export function isValidCourseId(courseId) {
  return typeof courseId === 'string' && (VALID_COURSES.includes(courseId) || DAILY_COURSE_REGEX.test(courseId));
}

export const CAR_TIERS = [
  { id: 'TOUGE', code: 'T1', name: 'Touge Street', subtitle: '184–198 km/h', cars: ['AE86', 'RX7', 'GTR'] },
  { id: 'GT3', code: 'T2', name: 'Rally & GT3', subtitle: '232–276 km/h', cars: ['QUATTRO', 'GT3RS', 'AMGGT3'] },
  { id: 'HYPER', code: 'T3', name: 'Hypercar', subtitle: '318–332 km/h', cars: ['JESKO', 'VALKYRIE'] },
  { id: 'PROTO', code: 'T4', name: 'Prototype', subtitle: '342–350 km/h', cars: ['F1', 'ZXRR'] }
];

export const CAR_META = {
  AE86: { short: 'AE86', name: 'AE86 TRUENO', tier: 'TOUGE', classColor: '#eef2f9', accent: '#ff9e2c' },
  RX7: { short: 'RX-7', name: 'RX-7 FD3S', tier: 'TOUGE', classColor: '#ffd43b', accent: '#ffd43b' },
  GTR: { short: 'GT-R', name: 'GT-R R32', tier: 'TOUGE', classColor: '#9fb0c7', accent: '#7aa7e0' },
  QUATTRO: { short: 'S1', name: 'QUATTRO S1', tier: 'GT3', classColor: '#facc15', accent: '#facc15' },
  GT3RS: { short: '911 GT3', name: '911 GT3 R', tier: 'GT3', classColor: '#4ade80', accent: '#22c55e' },
  AMGGT3: { short: 'AMG GT3', name: 'AMG GT3 EVO', tier: 'GT3', classColor: '#2dd4bf', accent: '#14b8a6' },
  JESKO: { short: 'JESKO', name: 'JESKO ABSOLUT', tier: 'HYPER', classColor: '#fb923c', accent: '#f97316' },
  VALKYRIE: { short: 'VALKYRIE', name: 'VALKYRIE AMR', tier: 'HYPER', classColor: '#a3e635', accent: '#84cc16' },
  F1: { short: 'F1-V10', name: 'F1-V10 TROLL', tier: 'PROTO', classColor: '#ff4d6d', accent: '#ff2e55' },
  ZXRR: { short: 'ZX-RR', name: 'ZX-RR MOTOGP', tier: 'PROTO', classColor: '#39e75f', accent: '#39e75f' }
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
  const courseId = isValidCourseId(raw.courseId)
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
  if (!isValidCourseId(courseId)) return { valid: false, reason: 'Invalid courseId' };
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

export function getCarTierId(carKey) {
  return CAR_META[carKey]?.tier || null;
}

export function queryLeaderboard(entries, { carFilter = 'ALL', tierFilter = 'ALL', sortBy = 'TIME', scope = 'ALL', currentUid = null } = {}) {
  const list = Array.isArray(entries) ? entries : [];

  // Identify fastest overall entry per car class for the #1 class badge
  const carFastestId = {};
  const tierFastestId = {};
  for (const e of list) {
    if (!carFastestId[e.carKey] || e.time < carFastestId[e.carKey].time) {
      carFastestId[e.carKey] = e;
    }
    const tId = getCarTierId(e.carKey);
    if (tId && (!tierFastestId[tId] || e.time < tierFastestId[tId].time)) {
      tierFastestId[tId] = e;
    }
  }

  // Compute per-car time rank (1..N within each vehicle class on this course)
  const classRankById = {};
  const byCar = {};
  const tierRankById = {};
  const byTier = {};
  for (const entry of list) {
    if (!byCar[entry.carKey]) byCar[entry.carKey] = [];
    byCar[entry.carKey].push(entry);
    const tId = getCarTierId(entry.carKey);
    if (tId) {
      if (!byTier[tId]) byTier[tId] = [];
      byTier[tId].push(entry);
    }
  }
  for (const carKey of Object.keys(byCar)) {
    const sortedCar = byCar[carKey].slice().sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));
    sortedCar.forEach((e, idx) => {
      classRankById[e.id] = idx + 1;
    });
  }
  for (const tId of Object.keys(byTier)) {
    const sortedTier = byTier[tId].slice().sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));
    sortedTier.forEach((e, idx) => {
      tierRankById[e.id] = idx + 1;
    });
  }

  let filtered = list.slice();
  if (scope === 'PLAYER') {
    filtered = currentUid ? filtered.filter((e) => e.ownerId === currentUid) : [];
  }
  if (tierFilter && tierFilter !== 'ALL') {
    filtered = filtered.filter((e) => getCarTierId(e.carKey) === tierFilter);
  }
  if (carFilter && carFilter !== 'ALL') {
    filtered = filtered.filter((e) => e.carKey === carFilter);
  }

  if (sortBy === 'DRIFT') {
    filtered.sort((a, b) => (b.driftScore - a.driftScore) || (a.time - b.time));
  } else {
    filtered.sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));
  }

  return filtered.map((entry, idx) => {
    const tId = getCarTierId(entry.carKey);
    return {
      ...entry,
      tierId: tId,
      rank: idx + 1,
      classRank: classRankById[entry.id] || 999,
      tierRank: tierRankById[entry.id] || 999,
      isMine: Boolean(currentUid && entry.ownerId === currentUid),
      isClassRecord: Boolean(carFastestId[entry.carKey] && carFastestId[entry.carKey].id === entry.id),
      isTierRecord: Boolean(tId && tierFastestId[tId] && tierFastestId[tId].id === entry.id)
    };
  });
}

export function groupLeaderboardByTier(entries, { tierFilter = 'ALL', sortBy = 'TIME', scope = 'ALL', currentUid = null } = {}) {
  const orderedTiers = [...CAR_TIERS].reverse();
  const targetTiers = (tierFilter && tierFilter !== 'ALL')
    ? orderedTiers.filter((t) => t.id === tierFilter)
    : orderedTiers;

  const sections = [];
  for (const tier of targetTiers) {
    const rows = queryLeaderboard(entries, {
      tierFilter: tier.id,
      sortBy,
      scope,
      currentUid
    });
    if (rows.length > 0) {
      sections.push({ tier, rows });
    }
  }
  return sections;
}

export function isTopFiveInClass(entries, courseId, carKey, candidateTime, ownerId = null) {
  if (!Number.isFinite(candidateTime) || candidateTime <= 0.5) return false;
  const list = Array.isArray(entries) ? entries : [];
  const rivals = list
    .filter((e) => e && e.courseId === courseId && e.carKey === carKey && (!ownerId || e.ownerId !== ownerId))
    .sort((a, b) => a.time - b.time);
  if (rivals.length < 5) return true;
  return candidateTime <= rivals[4].time;
}

export function getTierSummary(entries, currentUid = null) {
  const list = Array.isArray(entries) ? entries : [];

  return [...CAR_TIERS].reverse().map((tier) => {
    const tierRuns = list.filter((e) => getCarTierId(e.carKey) === tier.id);
    let leader = null;
    for (const e of tierRuns) {
      if (!leader || e.time < leader.time) leader = e;
    }
    const myRuns = currentUid ? tierRuns.filter((e) => e.ownerId === currentUid) : [];
    let myBestTime = null;
    let myBestDrift = 0;
    for (const e of myRuns) {
      if (myBestTime === null || e.time < myBestTime) myBestTime = e.time;
      if (e.driftScore > myBestDrift) myBestDrift = e.driftScore;
    }

    return {
      tierId: tier.id,
      code: tier.code,
      name: tier.name,
      subtitle: tier.subtitle,
      cars: tier.cars,
      entryCount: tierRuns.length,
      bestTime: leader ? leader.time : null,
      leaderName: leader ? leader.driverName : null,
      leaderCarKey: leader ? leader.carKey : null,
      leaderCarShort: leader ? (CAR_META[leader.carKey]?.short || leader.carKey) : null,
      myBestTime,
      myBestDrift,
      isMyLeader: Boolean(leader && currentUid && leader.ownerId === currentUid)
    };
  });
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

  const validKeys = Object.keys(raw).filter((k) => isValidCourseId(k));
  const permanentKeys = validKeys.filter((k) => VALID_COURSES.includes(k));
  const dailyKeys = validKeys
    .filter((k) => DAILY_COURSE_REGEX.test(k))
    .sort()
    .slice(-14);

  for (const courseId of [...permanentKeys, ...dailyKeys]) {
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
  if (!isValidCourseId(courseId) || !VALID_CARS.includes(carKey)) {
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

// ==========================================================================
// WORLD RECORD GHOST CODEC & VALIDATION
// ==========================================================================
export function buildCourseGhostDocId(courseId, carKey) {
  return `${courseId}_${carKey}`;
}

export function encodeCompactGhost(rawFrames, sourceStride = 2, maxBytes = 110000) {
  const clean = sanitizeGhost(rawFrames);
  if (!clean || clean.length < 2) return null;

  // Target ~20Hz (stride 6 at 120Hz physics); step up stride if very long run exceeds byte budget
  const baseStep = Math.max(1, Math.round(6 / Math.max(1, sourceStride)));
  let step = baseStep;
  while (step <= 12) {
    const sampled = [];
    for (let i = 0; i < clean.length; i += step) {
      const f = clean[i];
      const entry = [
        Math.round(f[0]),
        Math.round(f[1]),
        Math.round(f[2] * 100) / 100,
        f[3] ? 1 : 0
      ];
      if (f.length >= 5 && Number.isFinite(f[4])) entry.push(Math.round(f[4]));
      sampled.push(entry);
    }
    const last = clean[clean.length - 1];
    const lastSample = sampled[sampled.length - 1];
    if (!lastSample || lastSample[0] !== Math.round(last[0]) || lastSample[1] !== Math.round(last[1])) {
      const entry = [
        Math.round(last[0]),
        Math.round(last[1]),
        Math.round(last[2] * 100) / 100,
        last[3] ? 1 : 0
      ];
      if (last.length >= 5 && Number.isFinite(last[4])) entry.push(Math.round(last[4]));
      sampled.push(entry);
    }
    const stride = sourceStride * step;
    if (sampled.length <= 4000 && stride <= 24) {
      const ghostData = JSON.stringify(sampled);
      if (ghostData.length <= maxBytes) {
        return { ghostData, stride, frameCount: sampled.length };
      }
    }
    step++;
  }
  return null;
}

export function decodeCompactGhost(ghostData) {
  if (typeof ghostData !== 'string' || ghostData.length < 2 || ghostData.length > 120000) return null;
  try {
    const parsed = JSON.parse(ghostData);
    return sanitizeGhost(parsed);
  } catch {
    return null;
  }
}

export function validateCourseGhostPayload(payload) {
  if (!payload || typeof payload !== 'object') return { valid: false, reason: 'Invalid payload object' };
  const { ownerId, courseId, carKey, driverName, time, weather, stride, frameCount, ghostData, isPublic } = payload;

  if (typeof ownerId !== 'string' || ownerId.length < 1 || ownerId.length > 128 || !ID_REGEX.test(ownerId)) {
    return { valid: false, reason: 'Invalid ownerId' };
  }
  if (!isValidCourseId(courseId)) return { valid: false, reason: 'Invalid courseId' };
  if (!VALID_CARS.includes(carKey)) return { valid: false, reason: 'Invalid carKey' };
  if (typeof driverName !== 'string' || driverName.length < 1 || driverName.length > DRIVER_NAME_MAX || !DRIVER_NAME_REGEX.test(driverName)) {
    return { valid: false, reason: 'Invalid driverName' };
  }
  if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0.5 || time > 3600) {
    return { valid: false, reason: 'Invalid run time' };
  }
  if (weather !== 'DRY' && weather !== 'RAIN') return { valid: false, reason: 'Invalid weather' };
  if (typeof stride !== 'number' || !Number.isInteger(stride) || stride < 2 || stride > 24) {
    return { valid: false, reason: 'Invalid stride' };
  }
  if (typeof frameCount !== 'number' || !Number.isInteger(frameCount) || frameCount < 2 || frameCount > 4000) {
    return { valid: false, reason: 'Invalid frameCount' };
  }
  if (typeof ghostData !== 'string' || ghostData.length < 2 || ghostData.length > 120000) {
    return { valid: false, reason: 'Invalid ghostData size' };
  }
  if (isPublic !== true) return { valid: false, reason: 'isPublic must be true' };
  return { valid: true, reason: null };
}

// ==========================================================================
// UNLIMITED SHUFFLE DYNAMIC WEATHER & TIME-OF-DAY CYCLE
// ==========================================================================
export const UNLIMITED_PHASES = [
  {
    id: 'DUSK',
    label: 'Dusk',
    sky: [22, 20, 38],
    shoulder: [21, 27, 41],
    asphalt: [37, 42, 54],
    ambientWash: [245, 130, 62, 0.11],
    fogColor: [44, 34, 58],
    rainIntensity: 0,
    fogDensity: 0.08,
    lampIntensity: 0.55,
    headlightIntensity: 0.65,
    gripFactor: 1.0
  },
  {
    id: 'NIGHT',
    label: 'Midnight',
    sky: [11, 15, 23],
    shoulder: [12, 19, 29],
    asphalt: [29, 34, 44],
    ambientWash: [12, 24, 48, 0.0],
    fogColor: [14, 20, 32],
    rainIntensity: 0,
    fogDensity: 0.0,
    lampIntensity: 1.0,
    headlightIntensity: 1.0,
    gripFactor: 1.0
  },
  {
    id: 'RAIN',
    label: 'Midnight Rain',
    sky: [6, 10, 18],
    shoulder: [8, 14, 23],
    asphalt: [19, 25, 36],
    ambientWash: [30, 82, 135, 0.10],
    fogColor: [16, 28, 46],
    rainIntensity: 1.0,
    fogDensity: 0.18,
    lampIntensity: 1.15,
    headlightIntensity: 1.15,
    gripFactor: 0.78
  },
  {
    id: 'FOG',
    label: 'Mountain Fog',
    sky: [18, 25, 35],
    shoulder: [20, 29, 40],
    asphalt: [28, 35, 45],
    ambientWash: [165, 190, 215, 0.10],
    fogColor: [172, 194, 214],
    rainIntensity: 0.12,
    fogDensity: 0.78,
    lampIntensity: 0.85,
    headlightIntensity: 1.25,
    gripFactor: 0.90
  },
  {
    id: 'DAWN',
    label: 'Dawn',
    sky: [26, 33, 52],
    shoulder: [26, 36, 52],
    asphalt: [42, 49, 62],
    ambientWash: [255, 168, 108, 0.14],
    fogColor: [98, 92, 118],
    rainIntensity: 0,
    fogDensity: 0.12,
    lampIntensity: 0.35,
    headlightIntensity: 0.48,
    gripFactor: 0.99
  }
];

function lerpNum(a, b, t) {
  return a + (b - a) * t;
}

function lerpRgb(c0, c1, t) {
  const r = Math.round(lerpNum(c0[0], c1[0], t));
  const g = Math.round(lerpNum(c0[1], c1[1], t));
  const b = Math.round(lerpNum(c0[2], c1[2], t));
  return `rgb(${r}, ${g}, ${b})`;
}

function lerpRgba(c0, c1, t) {
  const r = Math.round(lerpNum(c0[0], c1[0], t));
  const g = Math.round(lerpNum(c0[1], c1[1], t));
  const b = Math.round(lerpNum(c0[2], c1[2], t));
  const a = Math.round(lerpNum(c0[3], c1[3], t) * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : (v >= 1 ? 1 : v);
}

export function computeUnlimitedAtmosphere(sectorProgress = 0, sectorsPerPhase = 3) {
  const safeProg = Number.isFinite(sectorProgress) && sectorProgress > 0 ? sectorProgress : 0;
  const phaseFloat = safeProg / Math.max(1, sectorsPerPhase);
  const count = UNLIMITED_PHASES.length;
  const baseIdx = Math.floor(phaseFloat) % count;
  const nextIdx = (baseIdx + 1) % count;
  const localFrac = phaseFloat - Math.floor(phaseFloat);

  // Hold steady for the first 30% of each phase, then smoothly blend across the remaining 70%
  const blendStart = 0.30;
  const rawT = localFrac <= blendStart ? 0 : (localFrac - blendStart) / (1 - blendStart);
  const t = rawT * rawT * (3 - 2 * rawT);

  const p0 = UNLIMITED_PHASES[baseIdx];
  const p1 = UNLIMITED_PHASES[nextIdx];
  const active = t >= 0.58 ? p1 : p0;

  // Rain builds gently from subtle drizzle instead of appearing abruptly;
  // road traction saturates slightly behind initial rainfall and dries out progressively.
  const rainT = p1.rainIntensity > p0.rainIntensity
    ? Math.pow(t, 1.85)
    : (p1.rainIntensity < p0.rainIntensity ? Math.pow(t, 0.85) : t);
  const gripT = p1.gripFactor < p0.gripFactor
    ? Math.pow(t, 2.2)
    : (p1.gripFactor > p0.gripFactor ? Math.pow(t, 1.35) : t);

  const rainIntensity = lerpNum(p0.rainIntensity, p1.rainIntensity, rainT);
  const gripFactor = lerpNum(p0.gripFactor, p1.gripFactor, gripT);
  const surfaceWetness = clamp01((1 - gripFactor) / 0.22);

  return {
    phaseId: active.id,
    label: active.label,
    blend: t,
    skyColor: lerpRgb(p0.sky, p1.sky, t),
    shoulderColor: lerpRgb(p0.shoulder, p1.shoulder, t),
    asphaltColor: lerpRgb(p0.asphalt, p1.asphalt, gripT),
    ambientWashColor: lerpRgba(p0.ambientWash, p1.ambientWash, t),
    fogRgb: [
      Math.round(lerpNum(p0.fogColor[0], p1.fogColor[0], t)),
      Math.round(lerpNum(p0.fogColor[1], p1.fogColor[1], t)),
      Math.round(lerpNum(p0.fogColor[2], p1.fogColor[2], t))
    ],
    rainIntensity,
    fogDensity: lerpNum(p0.fogDensity, p1.fogDensity, t),
    lampIntensity: lerpNum(p0.lampIntensity, p1.lampIntensity, t),
    headlightIntensity: lerpNum(p0.headlightIntensity, p1.headlightIntensity, t),
    gripFactor,
    surfaceWetness
  };
}

export function computeTimeAttackAtmosphere(rainBlend = 0, surfaceWetness = rainBlend) {
  const r = clamp01(rainBlend);
  const w = clamp01(surfaceWetness);
  const skyT = Math.pow(r, 0.78);
  const rainIntensity = Math.pow(r, 1.65);
  const gripFactor = 1.0 - 0.22 * w;
  const washAlpha = Math.round(0.08 * skyT * 1000) / 1000;

  let label = 'Dry';
  if (r >= 0.72) label = 'Rain';
  else if (r > 0.04 && r >= w - 0.02) label = 'Drizzle';
  else if (w > 0.08) label = 'Damp';

  return {
    phaseId: r >= 0.5 ? 'RAIN' : 'NIGHT',
    label,
    blend: r,
    skyColor: lerpRgb([11, 15, 23], [6, 10, 18], skyT),
    shoulderColor: lerpRgb([12, 19, 29], [8, 14, 23], skyT),
    asphaltColor: lerpRgb([29, 34, 44], [19, 25, 36], w),
    ambientWashColor: washAlpha > 0 ? `rgba(30, 82, 135, ${washAlpha})` : null,
    fogRgb: [
      Math.round(lerpNum(14, 16, skyT)),
      Math.round(lerpNum(20, 28, skyT)),
      Math.round(lerpNum(32, 46, skyT))
    ],
    rainIntensity,
    fogDensity: Math.round(0.08 * skyT * 1000) / 1000,
    lampIntensity: lerpNum(1.0, 1.12, skyT),
    headlightIntensity: lerpNum(1.0, 1.12, skyT),
    gripFactor,
    surfaceWetness: w
  };
}

export function stepWeatherDynamics(state, { targetRain = 0, targetWetness = null, dt = 0 } = {}) {
  const curRain = clamp01(state ? state.rainLevel : 0);
  const curWet = clamp01(state ? state.surfaceWetness : curRain);
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
  const dstRain = clamp01(targetRain);

  let nextRain = curRain;
  if (safeDt > 0) {
    if (dstRain > curRain) {
      // Dry -> Rain builds gradually over ~8.5 seconds so rain never appears abruptly
      nextRain = Math.min(dstRain, curRain + (safeDt / 8.5));
    } else if (dstRain < curRain) {
      // Rain -> Dry clears smoothly over ~6.5 seconds
      nextRain = Math.max(dstRain, curRain - (safeDt / 6.5));
    }
  }

  const desiredWet = targetWetness !== null && targetWetness !== undefined
    ? clamp01(targetWetness)
    : Math.pow(nextRain, 1.25);

  let nextWet = curWet;
  if (safeDt > 0) {
    if (desiredWet > curWet) {
      // Asphalt saturates progressively: slow during light drizzle, faster under heavy rain
      const wetRate = 0.025 + 0.105 * Math.max(nextRain, desiredWet);
      nextWet = Math.min(desiredWet, curWet + wetRate * safeDt);
    } else if (desiredWet < curWet) {
      // Asphalt dries out gradually after rain eases off
      nextWet = Math.max(desiredWet, curWet - 0.085 * safeDt);
    }
  }

  return {
    rainLevel: nextRain,
    surfaceWetness: nextWet,
    gripFactor: 1.0 - 0.22 * nextWet
  };
}

// ==========================================================================
// INSTANT REPLAY FRAME SAMPLING & TV-ZOOM CAMERA DIRECTOR
// ==========================================================================
function lerpAngleRad(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function computeReplayTangent(fPrev, fCur, fNext, secX, secY) {
  if (!fPrev || !fNext) return { vx: secX, vy: secY };
  const h0 = fCur.t - fPrev.t;
  const h1 = fNext.t - fCur.t;
  if (h0 <= 1e-4 || h1 <= 1e-4) return { vx: secX, vy: secY };

  const v0x = (fCur.x - fPrev.x) / h0;
  const v0y = (fCur.y - fPrev.y) / h0;
  const v1x = (fNext.x - fCur.x) / h1;
  const v1y = (fNext.y - fCur.y) / h1;

  // Avoid overshoot on abrupt stops or guardrail bounces
  if (v0x * v1x + v0y * v1y <= 0) return { vx: secX, vy: secY };

  // Time-weighted quadratic derivative (exact for non-uniform intervals & constant accel)
  let tx = (h0 * v1x + h1 * v0x) / (h0 + h1);
  let ty = (h0 * v1y + h1 * v0y) / (h0 + h1);

  const secMag = Math.hypot(secX, secY);
  const tMag = Math.hypot(tx, ty);
  if (secMag > 1e-3 && tMag > secMag * 2.0) {
    const scale = (secMag * 2.0) / tMag;
    tx *= scale;
    ty *= scale;
  }
  return { vx: tx, vy: ty };
}

export function sampleReplayFrame(frames, timeSec) {
  if (!Array.isArray(frames) || frames.length === 0) return null;
  if (frames.length === 1) {
    return { ...frames[0], idx: 0, duration: 0, progress: 1 };
  }

  const startT = frames[0].t;
  const endT = frames[frames.length - 1].t;
  const duration = Math.max(0.001, endT - startT);
  const clamped = Math.max(startT, Math.min(endT, startT + Math.max(0, timeSec)));

  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= clamped) lo = mid;
    else hi = mid;
  }

  const f0 = frames[lo];
  const f1 = frames[hi];
  const span = Math.max(1e-5, f1.t - f0.t);
  const a = Math.max(0, Math.min(1, (clamped - f0.t) / span));

  const x0 = f0.x, y0 = f0.y;
  const x1 = f1.x, y1 = f1.y;
  const secX = (x1 - x0) / span;
  const secY = (y1 - y0) / span;

  // C1 Cubic Hermite spline for silky-smooth motion across 15Hz-30Hz keyframes
  const fPrev = lo > 0 ? frames[lo - 1] : null;
  const fNext = hi < frames.length - 1 ? frames[hi + 1] : null;
  const m0 = computeReplayTangent(fPrev, f0, f1, secX, secY);
  const m1 = computeReplayTangent(f0, f1, fNext, secX, secY);

  const a2 = a * a;
  const a3 = a2 * a;
  const h00 = 2 * a3 - 3 * a2 + 1;
  const h10 = a3 - 2 * a2 + a;
  const h01 = -2 * a3 + 3 * a2;
  const h11 = a3 - a2;

  const sx = h00 * x0 + h10 * (m0.vx * span) + h01 * x1 + h11 * (m1.vx * span);
  const sy = h00 * y0 + h10 * (m0.vy * span) + h01 * y1 + h11 * (m1.vy * span);

  const dh00 = 6 * a2 - 6 * a;
  const dh10 = 3 * a2 - 4 * a + 1;
  const dh01 = -6 * a2 + 6 * a;
  const dh11 = 3 * a2 - 2 * a;
  const splineVx = (dh00 * x0 + dh01 * x1) / span + dh10 * m0.vx + dh11 * m1.vx;
  const splineVy = (dh00 * y0 + dh01 * y1) / span + dh10 * m0.vy + dh11 * m1.vy;

  const vx = Number.isFinite(splineVx) ? splineVx : (Number.isFinite(f0.vx) && Number.isFinite(f1.vx) ? lerpNum(f0.vx, f1.vx, a) : secX);
  const vy = Number.isFinite(splineVy) ? splineVy : (Number.isFinite(f0.vy) && Number.isFinite(f1.vy) ? lerpNum(f0.vy, f1.vy, a) : secY);
  const speed = Number.isFinite(f0.speed) && Number.isFinite(f1.speed)
    ? lerpNum(f0.speed, f1.speed, a)
    : Math.hypot(vx, vy);

  return {
    t: clamped,
    relTime: clamped - startT,
    duration,
    progress: (clamped - startT) / duration,
    idx: lo,
    x: sx,
    y: sy,
    vx,
    vy,
    angle: lerpAngleRad(f0.angle, f1.angle, a),
    roll: lerpNum(f0.roll || 0, f1.roll || 0, a),
    lean: lerpNum(f0.lean || 0, f1.lean || 0, a),
    wheelie: lerpNum(f0.wheelie || 0, f1.wheelie || 0, a),
    rotorGlow: lerpNum(f0.rotorGlow || 0, f1.rotorGlow || 0, a),
    speed,
    rpmNorm: lerpNum(f0.rpmNorm || 0, f1.rpmNorm || 0, a),
    gear: a < 0.5 ? (f0.gear || 1) : (f1.gear || 1),
    braking: a < 0.5 ? Boolean(f0.braking) : Boolean(f1.braking),
    isDrifting: a < 0.5 ? Boolean(f0.isDrifting) : Boolean(f1.isDrifting),
    inGutter: a < 0.5 ? Boolean(f0.inGutter) : Boolean(f1.inGutter),
    nodeIdx: Math.round(lerpNum(f0.nodeIdx || 0, f1.nodeIdx || 0, a)),
    tickCount: Math.round(lerpNum(f0.tickCount || 0, f1.tickCount || 0, a)),
    sectorProgress: lerpNum(f0.sectorProgress || 0, f1.sectorProgress || 0, a),
    keysMask: a < 0.5 ? ((f0.keysMask || 0) & 31) : ((f1.keysMask || 0) & 31)
  };
}

// ==========================================================================
// TOP 5 LEADERBOARD RUN REPLAY CODEC & VALIDATION (NATIVE LIST, ZERO JSON)
// ==========================================================================
function packSingleReplayFrame(f) {
  // High-precision timestamps (0.1ms), sub-pixel coords (0.1px), and fine heading (0.001 rad)
  // prevent periodic speed-sawtooth jitter during leaderboard replay playback.
  const t = Math.round((Number(f.t) || 0) * 10000) / 10000;
  const x = Math.round((Number(f.x) || 0) * 10) / 10;
  const y = Math.round((Number(f.y) || 0) * 10) / 10;
  const ang = Math.round((Number(f.angle) || 0) * 1000) / 1000;
  const roll = Math.round((Number(f.roll) || 0) * 100) / 100;
  const lean = Math.round((Number(f.lean) || 0) * 100) / 100;
  const wheelie = Math.round((Number(f.wheelie) || 0) * 100) / 100;
  const rotor = Math.round((Number(f.rotorGlow) || 0) * 10) / 10;
  const spd = Math.round(Number(f.speed) || 0);
  const gear = f.gear === 'R' ? 0 : Math.max(1, Math.min(8, Math.round(Number(f.gear) || 1)));
  const flags = (f.braking ? 1 : 0) | (f.isDrifting ? 2 : 0) | (f.inGutter ? 4 : 0);
  const nodeIdx = Math.max(0, Math.round(Number(f.nodeIdx) || 0));
  const tick = Math.max(0, Math.round(Number(f.tickCount) || 0));
  const keysMask = Math.max(0, Math.min(31, Math.round(Number(f.keysMask) || 0)));
  return `${t},${x},${y},${ang},${roll},${lean},${wheelie},${rotor},${spd},${gear},${flags},${nodeIdx},${tick},${keysMask}`;
}

export function encodeRunReplayFrames(rawFrames, maxFrames = 2400) {
  if (!Array.isArray(rawFrames) || rawFrames.length < 2) return null;
  const cap = Math.max(2, Math.min(2400, Math.floor(maxFrames)));

  // Keep full 30Hz up to cap (80s at 30Hz); uniformly downsample longer runs across full span
  const step = rawFrames.length > cap
    ? Math.max(2, Math.ceil((rawFrames.length - 1) / (cap - 1)))
    : 1;

  const packed = [];
  let prevT = -Infinity;
  for (let i = 0; i < rawFrames.length; i += step) {
    const f = rawFrames[i];
    const ft = Number(f && f.t);
    if (Number.isFinite(ft) && ft <= prevT + 1e-6) continue;
    const s = packSingleReplayFrame(f);
    if (s.length <= 120) {
      packed.push(s);
      if (Number.isFinite(ft)) prevT = ft;
    }
    if (packed.length >= cap - 1) break;
  }

  const lastFrame = rawFrames[rawFrames.length - 1];
  const lastStr = packSingleReplayFrame(lastFrame);
  if (lastStr.length <= 120 && (packed.length === 0 || packed[packed.length - 1] !== lastStr)) {
    const lastT = Number(lastFrame && lastFrame.t);
    if (packed.length > 0 && Number.isFinite(lastT) && lastT <= prevT + 1e-6) {
      packed[packed.length - 1] = lastStr;
    } else if (packed.length >= cap) {
      packed[cap - 1] = lastStr;
    } else {
      packed.push(lastStr);
    }
  }

  if (packed.length < 2) return null;
  return { frames: packed, frameCount: packed.length };
}

export function decodeRunReplayFrames(packedList) {
  if (!Array.isArray(packedList) || packedList.length < 2 || packedList.length > 2400) return null;
  const out = [];
  let allIntegerCoords = true;

  for (const item of packedList) {
    if (typeof item !== 'string' || item.length < 5 || item.length > 120) continue;
    const parts = item.split(',');
    if (parts.length < 14) continue;
    const rawT = Number(parts[0]);
    const x = Number(parts[1]);
    const y = Number(parts[2]);
    const angle = Number(parts[3]);
    const roll = Number(parts[4]);
    const lean = Number(parts[5]);
    const wheelie = Number(parts[6]);
    const rotorGlow = Number(parts[7]);
    const speed = Number(parts[8]);
    const gear = Number(parts[9]);
    const flags = Number(parts[10]);
    const nodeIdx = Number(parts[11]);
    const tickCount = Number(parts[12]);
    const keysMask = Number(parts[13]);
    if (!Number.isFinite(rawT) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) continue;

    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      allIntegerCoords = false;
    }

    const cleanTick = Number.isFinite(tickCount) ? Math.max(0, Math.round(tickCount)) : 0;
    // Recover exact 120Hz physics clock timestamp (tickCount / 120) when consistent with stored t.
    // This eliminates the 10Hz speed-sawtooth jitter on legacy replays stored with 0.01s t rounding.
    const tickTime = cleanTick / 120;
    const t = Math.abs(tickTime - rawT) <= 0.012 ? tickTime : rawT;

    const frame = {
      t,
      x,
      y,
      vx: Math.cos(angle) * (Number.isFinite(speed) ? speed : 0),
      vy: Math.sin(angle) * (Number.isFinite(speed) ? speed : 0),
      angle,
      roll: Number.isFinite(roll) ? roll : 0,
      lean: Number.isFinite(lean) ? lean : 0,
      wheelie: Number.isFinite(wheelie) ? wheelie : 0,
      rotorGlow: Number.isFinite(rotorGlow) ? rotorGlow : 0,
      speed: Number.isFinite(speed) ? speed : 0,
      rpmNorm: 0.5,
      gear: Number.isFinite(gear) ? (Math.round(gear) === 0 ? 'R' : Math.max(1, Math.min(8, Math.round(gear)))) : 1,
      braking: Boolean(flags & 1),
      isDrifting: Boolean(flags & 2),
      inGutter: Boolean(flags & 4),
      nodeIdx: Number.isFinite(nodeIdx) ? Math.max(0, Math.round(nodeIdx)) : 0,
      tickCount: cleanTick,
      sectorProgress: 0,
      keysMask: Number.isFinite(keysMask) ? (Math.round(keysMask) & 31) : 0
    };

    // Enforce strictly increasing timestamps (deduplicate same-tick finish/start samples)
    if (out.length > 0 && frame.t <= out[out.length - 1].t + 1e-6) {
      out[out.length - 1] = frame;
    } else {
      out.push(frame);
    }
  }

  if (out.length < 2) return null;

  // For legacy Firestore replays with integer-rounded (x, y), apply curvature-preserving
  // 5-point Savitzky-Golay sub-pixel de-quantization on uniform spans (exact on lines/curves).
  if (allIntegerCoords && out.length >= 5) {
    const srcX = out.map((f) => f.x);
    const srcY = out.map((f) => f.y);
    for (let i = 2; i < out.length - 2; i++) {
      const dt1 = out[i - 1].t - out[i - 2].t;
      const dt2 = out[i].t - out[i - 1].t;
      const dt3 = out[i + 1].t - out[i].t;
      const dt4 = out[i + 2].t - out[i + 1].t;
      const dtMax = Math.max(dt1, dt2, dt3, dt4);
      const dtMin = Math.min(dt1, dt2, dt3, dt4);
      if (dtMin > 1e-4 && (dtMax - dtMin) <= 0.004) {
        const sx = (-3 * srcX[i - 2] + 12 * srcX[i - 1] + 17 * srcX[i] + 12 * srcX[i + 1] - 3 * srcX[i + 2]) / 35;
        const sy = (-3 * srcY[i - 2] + 12 * srcY[i - 1] + 17 * srcY[i] + 12 * srcY[i + 1] - 3 * srcY[i + 2]) / 35;
        // Clamp shift to <= 0.5px (maximum integer quantization error) so true motion is never blurred
        const dx = sx - srcX[i];
        const dy = sy - srcY[i];
        const d = Math.hypot(dx, dy);
        if (d <= 0.55) {
          out[i].x = sx;
          out[i].y = sy;
        }
      }
    }
  }

  // Reconstruct true trajectory velocity (vx, vy) from decoded path so Chase camera & tangents
  // align with real travel direction rather than car heading during high-angle drifts.
  for (let i = 0; i < out.length; i++) {
    if (i === 0) {
      const dt = Math.max(1e-4, out[1].t - out[0].t);
      out[i].vx = (out[1].x - out[0].x) / dt;
      out[i].vy = (out[1].y - out[0].y) / dt;
    } else if (i === out.length - 1) {
      const dt = Math.max(1e-4, out[i].t - out[i - 1].t);
      out[i].vx = (out[i].x - out[i - 1].x) / dt;
      out[i].vy = (out[i].y - out[i - 1].y) / dt;
    } else {
      const h0 = Math.max(1e-4, out[i].t - out[i - 1].t);
      const h1 = Math.max(1e-4, out[i + 1].t - out[i].t);
      const v0x = (out[i].x - out[i - 1].x) / h0;
      const v0y = (out[i].y - out[i - 1].y) / h0;
      const v1x = (out[i + 1].x - out[i].x) / h1;
      const v1y = (out[i + 1].y - out[i].y) / h1;
      out[i].vx = (h0 * v1x + h1 * v0x) / (h0 + h1);
      out[i].vy = (h0 * v1y + h1 * v0y) / (h0 + h1);
    }
  }

  return out;
}

export function validateRunReplayPayload(payload) {
  if (!payload || typeof payload !== 'object') return { valid: false, reason: 'Invalid payload object' };
  const { ownerId, courseId, carKey, driverName, time, weather, frameCount, frames, isPublic } = payload;

  if (typeof ownerId !== 'string' || ownerId.length < 1 || ownerId.length > 128 || !ID_REGEX.test(ownerId)) {
    return { valid: false, reason: 'Invalid ownerId' };
  }
  if (!isValidCourseId(courseId)) return { valid: false, reason: 'Invalid courseId' };
  if (!VALID_CARS.includes(carKey)) return { valid: false, reason: 'Invalid carKey' };
  if (typeof driverName !== 'string' || driverName.length < 1 || driverName.length > DRIVER_NAME_MAX || !DRIVER_NAME_REGEX.test(driverName)) {
    return { valid: false, reason: 'Invalid driverName' };
  }
  if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0.5 || time > 3600) {
    return { valid: false, reason: 'Invalid time' };
  }
  if (weather !== 'DRY' && weather !== 'RAIN') return { valid: false, reason: 'Invalid weather' };
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > 2400) {
    return { valid: false, reason: 'Invalid frames list' };
  }
  if (typeof frameCount !== 'number' || !Number.isInteger(frameCount) || frameCount !== frames.length) {
    return { valid: false, reason: 'Invalid frameCount' };
  }
  if (typeof frames[0] !== 'string' || frames[0].length < 5 || frames[0].length > 120) {
    return { valid: false, reason: 'Invalid packed frame entry' };
  }
  if (isPublic !== true) return { valid: false, reason: 'isPublic must be true' };
  return { valid: true, reason: null };
}

export function computeReplayCamera(frame, aheadFrame, mode = 'TV', prevCam = null, dt = 1 / 60) {
  if (!frame) return prevCam || { x: 0, y: 0, zoom: 1.0 };

  let targetX;
  let targetY;
  let targetZoom;

  if (mode === 'TV') {
    // Cinematic broadcast telephoto framing: leads toward upcoming apex, zooms in tighter during drifts/slow corners
    const lead = aheadFrame || frame;
    const driftLead = frame.isDrifting ? 0.42 : 0.28;
    const sweepX = Math.cos(frame.angle + Math.PI * 0.5) * Math.sin(frame.relTime * 0.55) * 38;
    const sweepY = Math.sin(frame.angle + Math.PI * 0.5) * Math.sin(frame.relTime * 0.55) * 38;
    targetX = lerpNum(frame.x, lead.x, driftLead) + sweepX;
    targetY = lerpNum(frame.y, lead.y, driftLead) + sweepY;
    const speedNorm = Math.min(1, frame.speed / 1200);
    const driftBoost = frame.isDrifting ? 0.14 : 0;
    targetZoom = Math.max(0.76, Math.min(1.42, 1.24 - speedNorm * 0.40 + driftBoost));
  } else {
    targetX = frame.x + frame.vx * 0.26 + Math.cos(frame.angle) * 75;
    targetY = frame.y + frame.vy * 0.26 + Math.sin(frame.angle) * 75;
    targetZoom = 1.04 - Math.min(0.40, (frame.speed / 1380) * 0.40);
  }

  if (!prevCam) {
    return { x: targetX, y: targetY, zoom: targetZoom };
  }

  const posSmooth = 1 - Math.exp(-(mode === 'TV' ? 4.2 : 8.5) * Math.max(0.001, dt));
  const zoomSmooth = 1 - Math.exp(-(mode === 'TV' ? 2.6 : 4.0) * Math.max(0.001, dt));
  return {
    x: lerpNum(prevCam.x, targetX, posSmooth),
    y: lerpNum(prevCam.y, targetY, posSmooth),
    zoom: lerpNum(prevCam.zoom, targetZoom, zoomSmooth)
  };
}


