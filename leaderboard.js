// Pure Time-Attack per-car leaderboard, record persistence, and telemetry helpers

export const LEADERBOARD_STORAGE_KEY = 'touge_ta_leaderboard_v1';
export const MAX_ENTRIES_PER_COURSE = 40;

export const CAR_META = {
  AE86: { short: 'AE86', name: 'AE86 TRUENO', classColor: '#eef2f9', accent: '#ff9e2c' },
  RX7: { short: 'RX-7', name: 'RX-7 FD3S', classColor: '#ffd43b', accent: '#ffd43b' },
  GTR: { short: 'GT-R', name: 'GT-R R32', classColor: '#9fb0c7', accent: '#7aa7e0' },
  F1: { short: 'F1-V10', name: 'F1-V10 TROLL', classColor: '#ff4d6d', accent: '#ff2e55' },
  ZXRR: { short: 'ZX-RR', name: 'ZX-RR MOTOGP', classColor: '#39e75f', accent: '#39e75f' }
};

export const BENCHMARK_TIMES = {
  AKINA: [
    { carKey: 'F1', time: 11.42, driftScore: 3400, driver: 'GP TESTER', weather: 'DRY' },
    { carKey: 'ZXRR', time: 12.88, driftScore: 2950, driver: 'KAWASAKI PRO', weather: 'DRY' },
    { carKey: 'GTR', time: 16.25, driftScore: 6100, driver: 'NIGHT KIDS', weather: 'DRY' },
    { carKey: 'RX7', time: 17.18, driftScore: 9450, driver: 'REDSUNS FD', weather: 'DRY' },
    { carKey: 'AE86', time: 17.85, driftScore: 8800, driver: 'TOFU SPEC', weather: 'DRY' }
  ],
  IROHAZAKA: [
    { carKey: 'F1', time: 12.64, driftScore: 3900, driver: 'GP TESTER', weather: 'DRY' },
    { carKey: 'ZXRR', time: 13.95, driftScore: 3200, driver: 'KAWASAKI PRO', weather: 'DRY' },
    { carKey: 'GTR', time: 17.42, driftScore: 7200, driver: 'EMPEROR', weather: 'DRY' },
    { carKey: 'RX7', time: 18.14, driftScore: 10850, driver: 'REDSUNS FD', weather: 'DRY' },
    { carKey: 'AE86', time: 18.78, driftScore: 9900, driver: 'TOFU SPEC', weather: 'DRY' }
  ],
  USUI: [
    { carKey: 'F1', time: 10.84, driftScore: 3100, driver: 'GP TESTER', weather: 'DRY' },
    { carKey: 'ZXRR', time: 12.15, driftScore: 2700, driver: 'KAWASAKI PRO', weather: 'DRY' },
    { carKey: 'GTR', time: 15.26, driftScore: 5600, driver: 'IMPACT BLUE', weather: 'DRY' },
    { carKey: 'RX7', time: 15.98, driftScore: 8600, driver: 'REDSUNS FD', weather: 'DRY' },
    { carKey: 'AE86', time: 16.54, driftScore: 8150, driver: 'TOFU SPEC', weather: 'DRY' }
  ],
  NURBURGRING: [
    { carKey: 'F1', time: 25.82, driftScore: 6800, driver: 'GP TESTER', weather: 'DRY' },
    { carKey: 'ZXRR', time: 28.44, driftScore: 5900, driver: 'KAWASAKI PRO', weather: 'DRY' },
    { carKey: 'GTR', time: 36.92, driftScore: 13200, driver: 'RING SPEC', weather: 'DRY' },
    { carKey: 'RX7', time: 38.45, driftScore: 19400, driver: 'REDSUNS FD', weather: 'DRY' },
    { carKey: 'AE86', time: 39.84, driftScore: 17600, driver: 'TOFU SPEC', weather: 'DRY' }
  ],
  SPA: [
    { carKey: 'F1', time: 22.46, driftScore: 5400, driver: 'GP TESTER', weather: 'DRY' },
    { carKey: 'ZXRR', time: 24.92, driftScore: 4800, driver: 'KAWASAKI PRO', weather: 'DRY' },
    { carKey: 'GTR', time: 32.64, driftScore: 10800, driver: 'ARDENNES GT', weather: 'DRY' },
    { carKey: 'RX7', time: 34.12, driftScore: 15600, driver: 'REDSUNS FD', weather: 'DRY' },
    { carKey: 'AE86', time: 35.48, driftScore: 14200, driver: 'TOFU SPEC', weather: 'DRY' }
  ],
  SUZUKA: [
    { carKey: 'F1', time: 21.14, driftScore: 5100, driver: 'GP TESTER', weather: 'DRY' },
    { carKey: 'ZXRR', time: 23.56, driftScore: 4500, driver: 'KAWASAKI PRO', weather: 'DRY' },
    { carKey: 'GTR', time: 30.28, driftScore: 9900, driver: 'SUZUKA GT', weather: 'DRY' },
    { carKey: 'RX7', time: 31.65, driftScore: 14800, driver: 'REDSUNS FD', weather: 'DRY' },
    { carKey: 'AE86', time: 32.84, driftScore: 13500, driver: 'TOFU SPEC', weather: 'DRY' }
  ]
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

export function sanitizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const courseId = typeof raw.courseId === 'string' ? raw.courseId : null;
  const carKey = typeof raw.carKey === 'string' && CAR_META[raw.carKey] ? raw.carKey : null;
  const time = Number(raw.time);
  const driftScore = Number(raw.driftScore);
  if (!courseId || !carKey || !Number.isFinite(time) || time <= 0) return null;

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `run_${courseId}_${carKey}_${Math.round(time * 1000)}`,
    courseId,
    carKey,
    time: Math.round(time * 1000) / 1000,
    driftScore: Number.isFinite(driftScore) && driftScore >= 0 ? Math.round(driftScore) : 0,
    weather: raw.weather === 'RAIN' ? 'RAIN' : 'DRY',
    driver: typeof raw.driver === 'string' && raw.driver.trim() ? raw.driver.trim().slice(0, 18) : 'YOU',
    timestamp: Number.isFinite(Number(raw.timestamp)) ? Number(raw.timestamp) : Date.now(),
    isBenchmark: false
  };
}

export function createEmptyLeaderboardStore() {
  return { version: 1, courses: {} };
}

export function normalizeLeaderboardStore(raw) {
  const store = createEmptyLeaderboardStore();
  if (!raw || typeof raw !== 'object' || !raw.courses || typeof raw.courses !== 'object') {
    return store;
  }
  for (const [courseId, entries] of Object.entries(raw.courses)) {
    if (!Array.isArray(entries)) continue;
    const valid = [];
    for (const item of entries) {
      const clean = sanitizeEntry({ ...item, courseId });
      if (clean) valid.push(clean);
    }
    if (valid.length > 0) {
      valid.sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));
      store.courses[courseId] = valid.slice(0, MAX_ENTRIES_PER_COURSE);
    }
  }
  return store;
}

export function getBenchmarkEntries(courseId) {
  const list = BENCHMARK_TIMES[courseId] || [];
  return list.map((b) => ({
    id: `bench_${courseId}_${b.carKey}`,
    courseId,
    carKey: b.carKey,
    time: b.time,
    driftScore: b.driftScore,
    weather: b.weather || 'DRY',
    driver: b.driver || 'RIVAL',
    timestamp: 0,
    isBenchmark: true
  }));
}

export function recordTimeAttackEntry(store, run) {
  const clean = sanitizeEntry({
    ...run,
    id: run.id || `you_${run.courseId}_${run.carKey}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    driver: 'YOU',
    timestamp: run.timestamp || Date.now()
  });
  if (!clean) {
    return { entry: null, isNewCarBestTime: false, isNewCourseBestTime: false, isNewCarBestDrift: false, overallRank: null, carRank: null };
  }

  if (!store.courses[clean.courseId]) {
    store.courses[clean.courseId] = [];
  }
  const courseList = store.courses[clean.courseId];

  const prevCourseBestTime = courseList.reduce((best, e) => (best === null || e.time < best ? e.time : best), null);
  const prevCarEntries = courseList.filter((e) => e.carKey === clean.carKey);
  const prevCarBestTime = prevCarEntries.reduce((best, e) => (best === null || e.time < best ? e.time : best), null);
  const prevCarBestDrift = prevCarEntries.reduce((best, e) => Math.max(best, e.driftScore), 0);

  const isNewCourseBestTime = prevCourseBestTime === null || clean.time < prevCourseBestTime;
  const isNewCarBestTime = prevCarBestTime === null || clean.time < prevCarBestTime;
  const isNewCarBestDrift = clean.driftScore > prevCarBestDrift && clean.driftScore > 0;

  courseList.push(clean);
  courseList.sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));

  // Keep best entry per car guaranteed even if list exceeds MAX_ENTRIES_PER_COURSE
  if (courseList.length > MAX_ENTRIES_PER_COURSE) {
    const kept = [];
    const seenCarBest = new Set();
    for (const e of courseList) {
      if (kept.length < MAX_ENTRIES_PER_COURSE || !seenCarBest.has(e.carKey)) {
        kept.push(e);
        seenCarBest.add(e.carKey);
      }
    }
    kept.sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));
    store.courses[clean.courseId] = kept;
  }

  const allBoard = queryLeaderboard(store, { courseId: clean.courseId, carFilter: 'ALL', sortBy: 'TIME', scope: 'ALL' });
  const carBoard = queryLeaderboard(store, { courseId: clean.courseId, carFilter: clean.carKey, sortBy: 'TIME', scope: 'ALL' });
  const overallRow = allBoard.find((r) => r.id === clean.id);
  const carRow = carBoard.find((r) => r.id === clean.id);

  return {
    entry: clean,
    isNewCarBestTime,
    isNewCourseBestTime,
    isNewCarBestDrift,
    overallRank: overallRow ? overallRow.rank : null,
    carRank: carRow ? carRow.rank : null
  };
}

export function queryLeaderboard(store, { courseId, carFilter = 'ALL', sortBy = 'TIME', scope = 'ALL' } = {}) {
  const playerEntries = (store && store.courses && Array.isArray(store.courses[courseId]))
    ? store.courses[courseId]
    : [];
  const benchEntries = scope === 'PLAYER' ? [] : getBenchmarkEntries(courseId);

  let combined = [...playerEntries, ...benchEntries];
  if (carFilter && carFilter !== 'ALL') {
    combined = combined.filter((e) => e.carKey === carFilter);
  }

  if (sortBy === 'DRIFT') {
    combined.sort((a, b) => (b.driftScore - a.driftScore) || (a.time - b.time));
  } else {
    combined.sort((a, b) => (a.time - b.time) || (b.driftScore - a.driftScore));
  }

  // Track each car's fastest player entry ID for subtle PB badge
  const playerCarBestId = {};
  for (const e of playerEntries) {
    if (!playerCarBestId[e.carKey] || e.time < playerCarBestId[e.carKey].time) {
      playerCarBestId[e.carKey] = e;
    }
  }

  return combined.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    isCarPB: !entry.isBenchmark && playerCarBestId[entry.carKey] && playerCarBestId[entry.carKey].id === entry.id
  }));
}

export function getCarClassSummary(store, courseId, carOrder) {
  const playerEntries = (store && store.courses && Array.isArray(store.courses[courseId]))
    ? store.courses[courseId]
    : [];
  const benchEntries = getBenchmarkEntries(courseId);

  return carOrder.map((carKey) => {
    const pRuns = playerEntries.filter((e) => e.carKey === carKey);
    const pBestTime = pRuns.reduce((best, e) => (best === null || e.time < best ? e.time : best), null);
    const pBestDrift = pRuns.reduce((best, e) => Math.max(best, e.driftScore), 0);
    const bench = benchEntries.find((b) => b.carKey === carKey) || null;
    const beatsRival = pBestTime !== null && bench !== null && pBestTime < bench.time;

    return {
      carKey,
      short: CAR_META[carKey]?.short || carKey,
      bestTime: pBestTime,
      bestDrift: pBestDrift,
      runCount: pRuns.length,
      rivalTime: bench ? bench.time : null,
      beatsRival
    };
  });
}

export function getPersonalCourseStats(store, courseId, carKey = null) {
  const entries = (store && store.courses && Array.isArray(store.courses[courseId]))
    ? store.courses[courseId]
    : [];
  const filtered = carKey ? entries.filter((e) => e.carKey === carKey) : entries;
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

export function clearCoursePlayerEntries(store, courseId) {
  if (!store || !store.courses) return;
  if (courseId) {
    delete store.courses[courseId];
  } else {
    store.courses = {};
  }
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
