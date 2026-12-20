import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COURSE_ORDER,
  getCourse,
  isDailyCourseId,
  getDailyDateKey,
  getDailyCourseId,
  getMsUntilNextDailyReset,
  formatDailyCountdown,
  formatDailyDateLabel,
  buildDailyCourse,
  buildRivalBattleCourse
} from '../track.js';
import {
  VALID_CARS,
  CAR_TIERS,
  CAR_META,
  isValidCourseId,
  formatTime,
  sanitizeDriverName,
  buildEntryDocId,
  sanitizeOnlineEntry,
  validateOnlinePayload,
  mergePersonalBest,
  sanitizeLocalPbStore,
  recordLocalPersonalBest,
  getEffectivePersonalCourseStats,
  formatAuthError,
  getCarTierId,
  queryLeaderboard,
  groupLeaderboardByTier,
  getTierSummary,
  getCarClassSummary,
  getPersonalCourseStats,
  computeGhostDelta,
  clampStartBarricadePos,
  buildCourseGhostDocId,
  encodeCompactGhost,
  decodeCompactGhost,
  validateCourseGhostPayload,
  UNLIMITED_PHASES,
  computeUnlimitedAtmosphere,
  computeTimeAttackAtmosphere,
  stepWeatherDynamics,
  KEY_BITS,
  packKeyMask,
  unpackKeyMask,
  isTopFiveInClass,
  encodeRunReplayFrames,
  decodeRunReplayFrames,
  validateRunReplayPayload,
  sampleReplayFrame,
  computeReplayCamera
} from '../leaderboard.js';
import {
  FIRE_FAIL_SECONDS,
  FIRE_SPEED_KMH_THRESHOLD,
  createCarStatus,
  getActiveWheelKeys,
  applyImpactDamage,
  stepCarStatusThermals,
  getTireTempGripFactor,
  computeDamageEffects
} from '../damage.js';
import {
  createDefaultCarBuild,
  sanitizeCarBuild,
  sanitizeCustomStore,
  hasCustomMods,
  getBuildSummary,
  applyTuningToSpec
} from '../tuning.js';
import {
  pickTougeRival,
  createBattleState,
  createRivalState,
  stepRivalAI,
  resolveCarToCarOBB,
  applyCarToCarCollision,
  stepBattleTimers,
  evaluateBattleOutcome
} from '../rival.js';

const CAR_ORDER = ['AE86', 'RX7', 'GTR', 'QUATTRO', 'GT3RS', 'AMGGT3', 'JESKO', 'VALKYRIE', 'F1', 'ZXRR'];

test('all 6 courses build cleanly with valid geometry and no folds', () => {
  assert.equal(COURSE_ORDER.length, 6);
  for (const key of COURSE_ORDER) {
    const course = getCourse(key);
    assert.ok(course.nodes.length > 100, `${key} should have >100 nodes`);
    for (let i = 0; i < course.nodes.length; i++) {
      const n = course.nodes[i];
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.s), `${key}[${i}] finite`);
      assert.ok(n.halfWidth > 50, `${key}[${i}] valid road width`);
      if (i > 0) {
        const prev = course.nodes[i - 1];
        const dx = n.x - prev.x;
        const dy = n.y - prev.y;
        const step = Math.hypot(dx, dy);
        assert.ok(step > 1 && step < 100, `${key}[${i}] step sanity`);
      }
    }
  }
});

test('online leaderboard queries rank, filter by car/player, and start clean with no fake rivals', () => {
  // Fresh online board starts completely empty (0 entries)
  assert.equal(queryLeaderboard([], { carFilter: 'ALL', sortBy: 'TIME', scope: 'ALL' }).length, 0);

  const entries = [
    sanitizeOnlineEntry({
      ownerId: 'uid_takumi', courseId: 'AKINA', carKey: 'AE86', driverName: 'TAKUMI',
      time: 18.25, driftScore: 9800, weather: 'DRY', isPublic: true
    }),
    sanitizeOnlineEntry({
      ownerId: 'uid_keisuke', courseId: 'AKINA', carKey: 'RX7', driverName: 'KEISUKE',
      time: 17.4, driftScore: 14200, weather: 'RAIN', isPublic: true
    }),
    sanitizeOnlineEntry({
      ownerId: 'uid_takumi', courseId: 'AKINA', carKey: 'F1', driverName: 'TAKUMI',
      time: 11.05, driftScore: 4100, weather: 'DRY', isPublic: true
    }),
    sanitizeOnlineEntry({
      ownerId: 'uid_rider', courseId: 'AKINA', carKey: 'ZXRR', driverName: 'GREEN NINJA',
      time: 12.75, driftScore: 3900, weather: 'DRY', isPublic: true
    })
  ];

  // Overall sorted by TIME
  const byTime = queryLeaderboard(entries, { carFilter: 'ALL', sortBy: 'TIME', scope: 'ALL', currentUid: 'uid_takumi' });
  assert.equal(byTime.length, 4);
  assert.equal(byTime[0].carKey, 'F1');
  assert.equal(byTime[0].isMine, true);
  assert.equal(byTime[0].isClassRecord, true);
  assert.equal(byTime[1].carKey, 'ZXRR');
  assert.equal(byTime[1].isMine, false);

  // Filtered by AE86
  const ae86Only = queryLeaderboard(entries, { carFilter: 'AE86', sortBy: 'TIME', scope: 'ALL', currentUid: 'uid_takumi' });
  assert.equal(ae86Only.length, 1);
  assert.equal(ae86Only[0].driverName, 'TAKUMI');

  // Sorted by DRIFT
  const byDrift = queryLeaderboard(entries, { carFilter: 'ALL', sortBy: 'DRIFT', scope: 'ALL', currentUid: 'uid_takumi' });
  assert.equal(byDrift[0].carKey, 'RX7');
  assert.equal(byDrift[0].driftScore, 14200);

  // Scoped to MY TIMES
  const mine = queryLeaderboard(entries, { carFilter: 'ALL', sortBy: 'TIME', scope: 'PLAYER', currentUid: 'uid_takumi' });
  assert.equal(mine.length, 2);
  assert.deepEqual(mine.map((r) => r.carKey), ['F1', 'AE86']);

  // Per-car summary
  const summary = getCarClassSummary(entries, CAR_ORDER, 'uid_takumi');
  assert.equal(summary.length, 10);
  assert.equal(summary.find((s) => s.carKey === 'F1').isMyLeader, true);
  assert.equal(summary.find((s) => s.carKey === 'GTR').bestTime, null);
  assert.equal(summary.find((s) => s.carKey === 'QUATTRO').entryCount, 0);

  // Personal stats per car
  const f1Stats = getPersonalCourseStats(entries, 'F1', 'uid_takumi');
  assert.equal(f1Stats.bestTime, 11.05);
  assert.equal(formatTime(f1Stats.bestTime), '00:11.05');
  assert.ok(CAR_META.ZXRR);
  assert.ok(CAR_META.QUATTRO);
  assert.equal(CAR_META.QUATTRO.short, 'S1');
  assert.equal(CAR_META.QUATTRO.name, 'QUATTRO S1');
});

test('driver callsign sanitization strips emails and unsafe characters and payload validation matches rules', () => {
  assert.equal(sanitizeDriverName('ekulhuang@gmail.com'), 'EKULHUANG');
  assert.equal(sanitizeDriverName('  Takumi!! #86  '), 'TAKUMI 86');
  assert.equal(sanitizeDriverName('!!!'), 'DRIVER');
  assert.equal(buildEntryDocId('uid_1', 'AKINA', 'AE86'), 'uid_1_AKINA_AE86');

  const valid = validateOnlinePayload({
    ownerId: 'uid_1', courseId: 'AKINA', carKey: 'AE86', driverName: 'TAKUMI',
    time: 18.2, driftScore: 9500, weather: 'DRY', isPublic: true
  });
  assert.equal(valid.valid, true);

  // Dirty Dozen checks mirror firestore.rules
  assert.equal(validateOnlinePayload({
    ownerId: 'uid_1', courseId: 'MOON', carKey: 'AE86', driverName: 'TAKUMI',
    time: 18.2, driftScore: 9500, weather: 'DRY', isPublic: true
  }).valid, false);
  assert.equal(validateOnlinePayload({
    ownerId: 'uid_1', courseId: 'AKINA', carKey: 'AE86', driverName: 'TAKUMI',
    time: 0.2, driftScore: 9500, weather: 'DRY', isPublic: true
  }).valid, false);
  assert.equal(validateOnlinePayload({
    ownerId: 'uid_1', courseId: 'AKINA', carKey: 'AE86', driverName: 'TAKUMI',
    time: 18.2, driftScore: -5, weather: 'DRY', isPublic: true
  }).valid, false);
  assert.equal(validateOnlinePayload({
    ownerId: 'uid_1', courseId: 'AKINA', carKey: 'AE86', driverName: 'TAKUMI',
    time: 18.2, driftScore: 100, weather: 'DRY', isPublic: false
  }).valid, false);
});

test('mergePersonalBest preserves fastest time and highest drift score while skipping no-op writes', () => {
  const first = mergePersonalBest(null, { time: 20.5, driftScore: 5000, weather: 'DRY', driverName: 'TAKUMI' });
  assert.equal(first.isCreate, true);
  assert.equal(first.shouldWrite, true);

  const existing = { time: 20.5, driftScore: 5000, weather: 'DRY', driverName: 'TAKUMI' };

  // Slower time & lower drift -> no-op write skipped
  const worse = mergePersonalBest(existing, { time: 22.0, driftScore: 3000, weather: 'RAIN', driverName: 'TAKUMI' });
  assert.equal(worse.shouldWrite, false);

  // Slower time but higher drift -> keeps faster time, updates drift
  const driftPB = mergePersonalBest(existing, { time: 21.4, driftScore: 12000, weather: 'RAIN', driverName: 'TAKUMI' });
  assert.equal(driftPB.shouldWrite, true);
  assert.equal(driftPB.improvedTime, false);
  assert.equal(driftPB.improvedDrift, true);
  assert.equal(driftPB.nextTime, 20.5);
  assert.equal(driftPB.nextDrift, 12000);
  assert.equal(driftPB.nextWeather, 'DRY');

  // Faster time -> updates time and weather, keeps higher drift
  const timePB = mergePersonalBest(existing, { time: 18.9, driftScore: 4200, weather: 'RAIN', driverName: 'TAKUMI' });
  assert.equal(timePB.shouldWrite, true);
  assert.equal(timePB.improvedTime, true);
  assert.equal(timePB.nextTime, 18.9);
  assert.equal(timePB.nextDrift, 5000);
  assert.equal(timePB.nextWeather, 'RAIN');
});

test('local personal best store persists fastest time and highest drift without requiring sign-in', () => {
  // Invalid data is stripped cleanly
  const sanitized = sanitizeLocalPbStore({
    AKINA: { AE86: { bestTime: -5, bestDrift: 0 }, BADCAR: { bestTime: 10, bestDrift: 500 } },
    BOGUS_COURSE: { AE86: { bestTime: 12, bestDrift: 100 } }
  });
  assert.deepEqual(sanitized, {});

  // First local run sets PB
  const r1 = recordLocalPersonalBest({}, {
    courseId: 'AKINA', carKey: 'AE86', time: 42.35, driftScore: 8400, weather: 'DRY'
  });
  assert.equal(r1.improvedTime, true);
  assert.equal(r1.improvedDrift, true);
  assert.equal(r1.bestTime, 42.35);
  assert.equal(r1.bestDrift, 8400);

  // Slower run with higher drift keeps fastest time and updates drift
  const r2 = recordLocalPersonalBest(r1.store, {
    courseId: 'AKINA', carKey: 'AE86', time: 45.1, driftScore: 12650, weather: 'RAIN'
  });
  assert.equal(r2.improvedTime, false);
  assert.equal(r2.improvedDrift, true);
  assert.equal(r2.bestTime, 42.35);
  assert.equal(r2.bestDrift, 12650);
  assert.equal(r2.store.AKINA.AE86.weather, 'DRY');

  // Invalid run does not corrupt store
  const invalid = recordLocalPersonalBest(r2.store, {
    courseId: 'AKINA', carKey: 'AE86', time: 0.1, driftScore: 99999, weather: 'DRY'
  });
  assert.equal(invalid.improvedTime, false);
  assert.equal(invalid.store.AKINA.AE86.bestTime, 42.35);

  // Signed-out effective stats read from localStore even when online entries are empty
  const signedOutStats = getEffectivePersonalCourseStats({
    onlineEntries: [],
    localStore: r2.store,
    courseId: 'AKINA',
    carKey: 'AE86',
    currentUid: null
  });
  assert.equal(signedOutStats.bestTime, 42.35);
  assert.equal(signedOutStats.bestScore, 12650);

  // Signed-in effective stats take the fastest across local & online
  const onlineEntries = [
    sanitizeOnlineEntry({
      ownerId: 'uid_1', courseId: 'AKINA', carKey: 'AE86', driverName: 'TAKUMI',
      time: 40.12, driftScore: 9000, weather: 'DRY', isPublic: true
    })
  ];
  const mergedStats = getEffectivePersonalCourseStats({
    onlineEntries,
    localStore: r2.store,
    courseId: 'AKINA',
    carKey: 'AE86',
    currentUid: 'uid_1'
  });
  assert.equal(mergedStats.bestTime, 40.12);
  assert.equal(mergedStats.bestScore, 12650);
});

test('formatAuthError returns clear actionable messages for popup and domain errors', () => {
  assert.match(formatAuthError({ code: 'auth/popup-blocked' }), /popup was blocked/i);
  assert.match(formatAuthError({ code: 'auth/popup-closed-by-user' }), /closed before finishing/i);
  assert.match(formatAuthError({ code: 'auth/unauthorized-domain' }, 'example.test'), /example\.test/);
  assert.match(formatAuthError(new Error('unknown')), /saved locally/i);
});

test('computeGhostDelta remains accurate after ghost crosses finish line', () => {
  const ghost = [
    [0, 0, 0, 0, 100],
    [0, -100, 0, 0, 600],
    [0, -200, 0, 0, 1000]
  ];
  const delta = computeGhostDelta({
    ghost,
    ghostBestTime: 10.0,
    tickCount: 20,
    runTime: 12.5,
    carS: 800,
    carSpeed: 400,
    finishS: 1000,
    ghostStride: 2
  });
  assert.ok(delta > 2.9 && delta < 3.1, `Expected ~3.0s behind, got ${delta}`);
});

test('clampStartBarricadePos stops reverse cleanly without oscillating backward', () => {
  const nodes = [];
  for (let i = 0; i < 12; i++) {
    nodes.push({ id: i, x: 0, y: -i * 24, s: i * 24, tx: 0, ty: -1, nx: 1, ny: 0, halfWidth: 110 });
  }
  const carState = { x: 20, y: -20, s: 20, vx: 0, vy: 150, latOffset: 20, nearestArrayIdx: 1 };
  const clamped = clampStartBarricadePos(carState, nodes, 8, 11);
  assert.equal(clamped, true);
  assert.equal(carState.s, nodes[4].s);
  assert.equal(carState.y, nodes[4].y);
  assert.equal(carState.vy, 0);
});

test('compact WR ghost codec encodes, downsamples, decodes, and validates cleanly', () => {
  assert.equal(buildCourseGhostDocId('AKINA', 'QUATTRO'), 'AKINA_QUATTRO');

  const rawFrames = [];
  for (let i = 0; i < 40; i++) {
    rawFrames.push([i * 12.4, -i * 25.8, -1.57 + i * 0.01, i * 0.05, i * 28.5]);
  }
  const encoded = encodeCompactGhost(rawFrames, 2, 1600);
  assert.ok(encoded);
  assert.ok(encoded.frameCount >= 2);
  assert.ok(encoded.ghostData.length > 10 && encoded.ghostData.length < 120000);

  const decoded = decodeCompactGhost(encoded.ghostData);
  assert.equal(decoded.length, encoded.frameCount);
  assert.ok(Math.abs(decoded[0][0] - rawFrames[0][0]) <= 1);
  assert.ok(Math.abs(decoded[decoded.length - 1][4] - rawFrames[rawFrames.length - 1][4]) <= 1);

  const valid = validateCourseGhostPayload({
    ownerId: 'uid_wr',
    courseId: 'AKINA',
    carKey: 'QUATTRO',
    driverName: 'MICHELE',
    time: 16.42,
    weather: 'RAIN',
    stride: encoded.stride,
    frameCount: encoded.frameCount,
    ghostData: encoded.ghostData,
    isPublic: true
  });
  assert.equal(valid.valid, true);

  // Reject invalid carKey or missing ghostData
  assert.equal(validateCourseGhostPayload({
    ownerId: 'uid_wr',
    courseId: 'AKINA',
    carKey: 'INVALID',
    driverName: 'MICHELE',
    time: 16.42,
    weather: 'RAIN',
    stride: 2,
    frameCount: 10,
    ghostData: encoded.ghostData,
    isPublic: true
  }).valid, false);
});

test('Unlimited Shuffle dynamic atmosphere smoothly cycles through Dusk, Night, Rain, Fog, and Dawn', () => {
  assert.equal(UNLIMITED_PHASES.length, 5);
  const dusk = computeUnlimitedAtmosphere(0.2, 3);
  const night = computeUnlimitedAtmosphere(3.2, 3);
  const rain = computeUnlimitedAtmosphere(6.2, 3);
  const fog = computeUnlimitedAtmosphere(9.2, 3);
  const dawn = computeUnlimitedAtmosphere(12.2, 3);
  const wrapDusk = computeUnlimitedAtmosphere(15.2, 3);

  assert.equal(dusk.phaseId, 'DUSK');
  assert.equal(night.phaseId, 'NIGHT');
  assert.equal(rain.phaseId, 'RAIN');
  assert.ok(rain.rainIntensity > 0.9 && rain.gripFactor < 0.85);
  assert.equal(fog.phaseId, 'FOG');
  assert.ok(fog.fogDensity > 0.65);
  assert.equal(dawn.phaseId, 'DAWN');
  assert.equal(wrapDusk.phaseId, 'DUSK');

  // Mid-transition between Night and Rain blends smoothly with rain easing in and traction lagging behind
  const earlyWet = computeUnlimitedAtmosphere(4.6, 3);
  const transition = computeUnlimitedAtmosphere(5.4, 3);
  assert.ok(earlyWet.blend > 0 && earlyWet.rainIntensity > 0 && earlyWet.rainIntensity < 0.25);
  assert.ok(earlyWet.surfaceWetness < earlyWet.rainIntensity, 'traction loss should start gentler than initial rainfall');
  assert.ok(transition.blend > 0 && transition.blend < 1);
  assert.ok(transition.rainIntensity > earlyWet.rainIntensity && transition.rainIntensity < 1);
  assert.ok(transition.gripFactor < earlyWet.gripFactor && transition.gripFactor > 0.78);
});

test('Dry-to-rain weather dynamics ramp rainfall and lose traction gradually rather than snapping', () => {
  let state = { rainLevel: 0, surfaceWetness: 0, gripFactor: 1.0 };

  // Step 1 second into rain: light drizzle only, almost full dry traction still intact
  for (let i = 0; i < 60; i++) {
    state = stepWeatherDynamics(state, { targetRain: 1, dt: 1 / 60 });
  }
  const atmo1s = computeTimeAttackAtmosphere(state.rainLevel, state.surfaceWetness);
  assert.ok(state.rainLevel > 0.05 && state.rainLevel < 0.2, `1s rainLevel=${state.rainLevel}`);
  assert.ok(atmo1s.rainIntensity > 0 && atmo1s.rainIntensity < 0.08, `1s visual drizzle should be subtle (${atmo1s.rainIntensity})`);
  assert.ok(state.gripFactor > 0.985 && state.gripFactor < 1.0, `1s grip should barely drop yet (${state.gripFactor})`);
  assert.equal(atmo1s.label, 'Drizzle');

  // Step to 4.5 seconds total: moderate rain, noticeable but partial traction loss
  for (let i = 0; i < 210; i++) {
    state = stepWeatherDynamics(state, { targetRain: 1, dt: 1 / 60 });
  }
  const grip4_5s = state.gripFactor;
  assert.ok(grip4_5s > 0.85 && grip4_5s < 0.98, `4.5s grip should be mid-transition (${grip4_5s})`);

  // Step to 16 seconds total: reaches full rain and full wet traction loss (0.78)
  for (let i = 0; i < 690; i++) {
    state = stepWeatherDynamics(state, { targetRain: 1, dt: 1 / 60 });
  }
  assert.equal(state.rainLevel, 1);
  assert.ok(Math.abs(state.gripFactor - 0.78) < 0.005, `soaked grip should settle at 0.78 (${state.gripFactor})`);
  assert.equal(computeTimeAttackAtmosphere(state.rainLevel, state.surfaceWetness).label, 'Rain');

  // Switching back to dry clears skies and dries asphalt progressively (no instant dry snap)
  for (let i = 0; i < 120; i++) {
    state = stepWeatherDynamics(state, { targetRain: 0, dt: 1 / 60 });
  }
  assert.ok(state.rainLevel > 0.5 && state.rainLevel < 0.85, `2s drying rainLevel=${state.rainLevel}`);
  assert.ok(state.gripFactor > 0.78 && state.gripFactor < 0.86, `2s drying grip=${state.gripFactor}`);
});

test('Instant Replay sampler and TV Zoom / Chase camera director interpolate smoothly', () => {
  const frames = [
    { t: 0.0, x: 0, y: 0, vx: 0, vy: -400, angle: -Math.PI / 2, roll: 0, lean: 0, wheelie: 0, rotorGlow: 0, speed: 400, rpmNorm: 0.5, gear: 2, braking: false, isDrifting: false, inGutter: false, nodeIdx: 10, tickCount: 0, sectorProgress: 0 },
    { t: 1.0, x: 20, y: -400, vx: 60, vy: -500, angle: -1.35, roll: 0.4, lean: 0.2, wheelie: 0, rotorGlow: 0.6, speed: 500, rpmNorm: 0.8, gear: 3, braking: true, isDrifting: true, inGutter: false, nodeIdx: 26, tickCount: 120, sectorProgress: 1.5 }
  ];

  const mid = sampleReplayFrame(frames, 0.5);
  assert.ok(Math.abs(mid.x - 10) < 0.01);
  assert.ok(Math.abs(mid.y + 200) < 0.01);
  assert.equal(mid.nodeIdx, 18);
  assert.equal(mid.tickCount, 60);

  const tvCam = computeReplayCamera(mid, frames[1], 'TV', null, 1 / 60);
  const chaseCam = computeReplayCamera(mid, frames[1], 'CHASE', null, 1 / 60);
  assert.ok(Number.isFinite(tvCam.x) && Number.isFinite(tvCam.zoom));
  assert.ok(tvCam.zoom > 0.7 && tvCam.zoom <= 1.45);
  assert.ok(Number.isFinite(chaseCam.x) && Number.isFinite(chaseCam.zoom));
});

test('keystroke bitmask packs and unpacks WASD + Space accurately', () => {
  assert.equal(packKeyMask({ up: false, down: false, left: false, right: false, handbrake: false }), 0);
  const mask = packKeyMask({ up: true, down: false, left: false, right: true, handbrake: true });
  assert.equal(mask, KEY_BITS.UP | KEY_BITS.RIGHT | KEY_BITS.HANDBRAKE);
  assert.deepEqual(unpackKeyMask(mask), {
    up: true,
    down: false,
    left: false,
    right: true,
    handbrake: true
  });
});

test('Top 5 per course/car classRank and isTopFiveInClass gate replays accurately', () => {
  const entries = [
    { ownerId: 'u1', courseId: 'AKINA', carKey: 'AE86', driverName: 'D1', time: 18.1, driftScore: 1000, weather: 'DRY', isPublic: true },
    { ownerId: 'u2', courseId: 'AKINA', carKey: 'AE86', driverName: 'D2', time: 18.5, driftScore: 2000, weather: 'DRY', isPublic: true },
    { ownerId: 'u3', courseId: 'AKINA', carKey: 'AE86', driverName: 'D3', time: 19.0, driftScore: 3000, weather: 'DRY', isPublic: true },
    { ownerId: 'u4', courseId: 'AKINA', carKey: 'AE86', driverName: 'D4', time: 19.5, driftScore: 4000, weather: 'DRY', isPublic: true },
    { ownerId: 'u5', courseId: 'AKINA', carKey: 'AE86', driverName: 'D5', time: 20.0, driftScore: 5000, weather: 'DRY', isPublic: true },
    { ownerId: 'u6', courseId: 'AKINA', carKey: 'AE86', driverName: 'D6', time: 20.5, driftScore: 99999, weather: 'DRY', isPublic: true },
    { ownerId: 'u7', courseId: 'AKINA', carKey: 'QUATTRO', driverName: 'R1', time: 16.0, driftScore: 3000, weather: 'RAIN', isPublic: true }
  ].map(sanitizeOnlineEntry);

  const byDrift = queryLeaderboard(entries, { carFilter: 'ALL', sortBy: 'DRIFT', scope: 'ALL' });
  const d6Row = byDrift.find((r) => r.driverName === 'D6');
  const r1Row = byDrift.find((r) => r.driverName === 'R1');
  assert.equal(d6Row.classRank, 6, '6th fastest AE86 stays classRank 6 even when sorted by Drift');
  assert.equal(r1Row.classRank, 1, 'Fastest QUATTRO has classRank 1');

  assert.equal(isTopFiveInClass(entries, 'AKINA', 'AE86', 19.8, 'u_new'), true);
  assert.equal(isTopFiveInClass(entries, 'AKINA', 'AE86', 20.2, 'u_new'), false);
  assert.equal(isTopFiveInClass(entries, 'AKINA', 'AE86', 19.9, 'u5'), true);
  assert.equal(isTopFiveInClass(entries, 'AKINA', 'QUATTRO', 25.0, 'u_new'), true);
  // Existing Top-5 owner finishing a slower run still qualifies for missing-replay backfill via effectiveBestTime
  const slowerBackfillBest = Math.min(22.4, 18.1);
  assert.equal(isTopFiveInClass(entries, 'AKINA', 'AE86', slowerBackfillBest, 'u1'), true);
  // Existing 6th-place owner finishing a slower run does not qualify
  const sixthBackfillBest = Math.min(22.4, 20.5);
  assert.equal(isTopFiveInClass(entries, 'AKINA', 'AE86', sixthBackfillBest, 'u6'), false);
});

test('runReplay native-list codec encodes, downsamples, decodes, preserves keysMask, and validates', () => {
  const raw = [];
  for (let i = 0; i < 60; i++) {
    raw.push({
      t: i * 0.05,
      x: i * 10.5,
      y: -i * 18.2,
      angle: -1.57 + i * 0.005,
      roll: 0.12,
      lean: 0,
      wheelie: 0,
      rotorGlow: i > 40 ? 0.5 : 0,
      speed: 420,
      gear: i < 5 ? 'R' : 3,
      braking: i > 40,
      isDrifting: i > 20,
      inGutter: false,
      nodeIdx: 20 + i,
      tickCount: i * 6,
      keysMask: packKeyMask({ up: true, down: i > 40, left: false, right: i > 20, handbrake: i > 30 })
    });
  }

  const encoded = encodeRunReplayFrames(raw, 40);
  assert.ok(encoded);
  assert.ok(Array.isArray(encoded.frames));
  assert.ok(encoded.frames.length <= 40 && encoded.frames.length >= 2);
  assert.equal(typeof encoded.frames[0], 'string');

  const decoded = decodeRunReplayFrames(encoded.frames);
  assert.equal(decoded.length, encoded.frames.length);
  assert.equal(decoded[0].gear, 'R');
  assert.equal(decoded[decoded.length - 1].gear, 3);
  assert.equal(decoded[decoded.length - 1].keysMask, raw[raw.length - 1].keysMask);

  // sampleReplayFrame preserves keysMask and derives vx/vy fallback cleanly
  const sampled = sampleReplayFrame(decoded, 1.25);
  assert.ok(Number.isFinite(sampled.vx) && Number.isFinite(sampled.vy));
  assert.ok(sampled.keysMask > 0);

  const valid = validateRunReplayPayload({
    ownerId: 'uid_top',
    courseId: 'AKINA',
    carKey: 'QUATTRO',
    driverName: 'WIKXO',
    time: 16.5,
    weather: 'RAIN',
    frameCount: encoded.frameCount,
    frames: encoded.frames,
    isPublic: true
  });
  assert.equal(valid.valid, true);

  assert.equal(validateRunReplayPayload({
    ownerId: 'uid_top',
    courseId: 'AKINA',
    carKey: 'QUATTRO',
    driverName: 'WIKXO',
    time: 16.5,
    weather: 'RAIN',
    frameCount: 1,
    frames: ['0,0,0'],
    isPublic: true
  }).valid, false);
});

test('Daily Map generator is deterministic per UTC day, changes on the next day, and builds valid geometry', () => {
  const day1 = new Date('2026-12-19T14:30:00Z');
  const day1Later = new Date('2026-12-19T23:59:55Z');
  const day2 = new Date('2026-12-20T00:00:05Z');

  assert.equal(getDailyDateKey(day1), '20261219');
  assert.equal(getDailyCourseId(day1), 'DAILY_20261219');
  assert.equal(getDailyCourseId(day1Later), 'DAILY_20261219');
  assert.equal(getDailyCourseId(day2), 'DAILY_20261220');
  assert.equal(formatDailyDateLabel('DAILY_20261219'), 'DEC 19');
  assert.equal(formatDailyCountdown(getMsUntilNextDailyReset(day1Later)), '00:00:05');

  const c1a = buildDailyCourse('20261219');
  const c1b = getCourse('DAILY_20261219');
  const c2 = getCourse('DAILY_20261220');

  // Same day produces identical track geometry & metadata
  assert.equal(c1a.id, 'DAILY_20261219');
  assert.equal(c1a.isDaily, true);
  assert.equal(c1a.name, c1b.name);
  assert.equal(c1a.nodes.length, c1b.nodes.length);
  assert.equal(c1a.finishS, c1b.finishS);
  assert.equal(c1a.nodes[120].x, c1b.nodes[120].x);
  assert.equal(c1a.nodes[120].y, c1b.nodes[120].y);

  // Next day produces a different map
  assert.equal(c2.id, 'DAILY_20261220');
  const differs = c1a.name !== c2.name
    || c1a.nodes.length !== c2.nodes.length
    || Math.abs(c1a.nodes[120].x - c2.nodes[120].x) > 1
    || Math.abs(c1a.nodes[120].y - c2.nodes[120].y) > 1;
  assert.equal(differs, true, 'consecutive days should generate distinct daily maps');

  // Every node across several consecutive daily maps is finite with valid step spacing & markers
  for (const key of ['20261219', '20261220', '20261221', '20261222', '20261223']) {
    const course = buildDailyCourse(key);
    assert.ok(course.nodes.length > 200, `${key} should have >200 nodes`);
    assert.ok(course.finishS > course.startS + 4000, `${key} should have substantial length`);
    assert.equal(course.nodes[course.startNodeIdx + 3].marker, 'START_GANTRY');
    assert.equal(course.nodes[course.finishNodeIdx].marker, 'FINISH_GANTRY');
    for (let i = 0; i < course.nodes.length; i++) {
      const n = course.nodes[i];
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.s));
      assert.ok(n.halfWidth >= 80 && n.halfWidth <= 170);
      if (i > 0) {
        const step = Math.hypot(n.x - course.nodes[i - 1].x, n.y - course.nodes[i - 1].y);
        assert.ok(step > 1 && step < 100, `${key}[${i}] step sanity`);
      }
    }
  }
});

test('Daily course IDs pass leaderboard, ghost, replay, and local PB validation while malformed daily IDs fail', () => {
  assert.equal(isDailyCourseId('DAILY_20261219'), true);
  assert.equal(isValidCourseId('DAILY_20261219'), true);
  assert.equal(isValidCourseId('DAILY_20269999'), false);
  assert.equal(isValidCourseId('DAILY_19990101'), false);
  assert.equal(isValidCourseId('DAILY_abc'), false);

  const onlineRes = validateOnlinePayload({
    ownerId: 'uid_daily',
    courseId: 'DAILY_20261219',
    carKey: 'AE86',
    driverName: 'DRILLER',
    time: 34.56,
    driftScore: 6200,
    weather: 'DRY',
    isPublic: true
  });
  assert.equal(onlineRes.valid, true);

  const ghostRes = validateCourseGhostPayload({
    ownerId: 'uid_daily',
    courseId: 'DAILY_20261219',
    carKey: 'AE86',
    driverName: 'DRILLER',
    time: 34.56,
    weather: 'DRY',
    stride: 6,
    frameCount: 2,
    ghostData: '[[0,0,-1.57,0,0],[0,-24,-1.57,0,24]]',
    isPublic: true
  });
  assert.equal(ghostRes.valid, true);

  const replayRes = validateRunReplayPayload({
    ownerId: 'uid_daily',
    courseId: 'DAILY_20261219',
    carKey: 'AE86',
    driverName: 'DRILLER',
    time: 34.56,
    weather: 'DRY',
    frameCount: 2,
    frames: ['0,0,0,-1.57,0,0,0,0,0,1,0,10,0,1', '0.1,0,-20,-1.57,0,0,0,0,200,2,0,11,12,1'],
    isPublic: true
  });
  assert.equal(replayRes.valid, true);

  const pb1 = recordLocalPersonalBest({}, {
    courseId: 'DAILY_20261219',
    carKey: 'AE86',
    time: 36.1,
    driftScore: 4100,
    weather: 'DRY'
  });
  assert.equal(pb1.improvedTime, true);
  assert.equal(pb1.store.DAILY_20261219.AE86.bestTime, 36.1);

  const pb2 = recordLocalPersonalBest(pb1.store, {
    courseId: 'DAILY_20261219',
    carKey: 'AE86',
    time: 34.8,
    driftScore: 5200,
    weather: 'DRY'
  });
  assert.equal(pb2.improvedTime, true);
  assert.equal(pb2.store.DAILY_20261219.AE86.bestTime, 34.8);
});

test('leaderboard replay codec eliminates 10Hz back-and-forth jitter on both legacy and new replays', () => {
  // Simulate a high-speed 30Hz run (1400 px/s, FIXED_DT = 1/120, REPLAY_STRIDE = 4)
  const trueSpeed = 1400;
  const legacyPacked = [];
  const rawFrames = [];
  for (let i = 0; i < 60; i++) {
    const tick = i * 4;
    const trueT = tick / 120;
    const trueX = trueSpeed * trueT;
    const trueY = 80 * Math.sin(trueT * 1.4);
    rawFrames.push({
      t: trueT,
      x: trueX,
      y: trueY,
      angle: Math.atan2(80 * 1.4 * Math.cos(trueT * 1.4), trueSpeed),
      roll: 0,
      lean: 0,
      wheelie: 0,
      rotorGlow: 0,
      speed: trueSpeed,
      gear: 6,
      braking: false,
      isDrifting: false,
      inGutter: false,
      nodeIdx: 10 + i,
      tickCount: tick,
      keysMask: 1
    });
    // Legacy format had 0.01s t rounding and integer x, y rounding
    const qT = Math.round(trueT * 100) / 100;
    const qX = Math.round(trueX);
    const qY = Math.round(trueY);
    legacyPacked.push(`${qT},${qX},${qY},0,0,0,0,0,1400,6,0,${10 + i},${tick},1`);
  }

  // Legacy already-stored Firestore replay recovers exact tickCount/120 timing with < 0.5px error
  const decodedLegacy = decodeRunReplayFrames(legacyPacked);
  assert.ok(decodedLegacy && decodedLegacy.length === 60);
  let maxLegacyErr = 0;
  for (let k = 10; k < 100; k++) {
    const tPlay = k / 60;
    const s = sampleReplayFrame(decodedLegacy, tPlay);
    const expectedX = trueSpeed * tPlay;
    const expectedY = 80 * Math.sin(tPlay * 1.4);
    const err = Math.hypot(s.x - expectedX, s.y - expectedY);
    if (err > maxLegacyErr) maxLegacyErr = err;
  }
  assert.ok(maxLegacyErr < 0.55, `Legacy replay jitter too large: ${maxLegacyErr.toFixed(3)}px`);

  // Newly encoded replay has sub-0.1px error across 60fps playback
  const encodedNew = encodeRunReplayFrames(rawFrames, 2400);
  assert.ok(encodedNew && encodedNew.frames.length === 60);
  const decodedNew = decodeRunReplayFrames(encodedNew.frames);
  let maxNewErr = 0;
  for (let k = 10; k < 100; k++) {
    const tPlay = k / 60;
    const s = sampleReplayFrame(decodedNew, tPlay);
    const expectedX = trueSpeed * tPlay;
    const expectedY = 80 * Math.sin(tPlay * 1.4);
    const err = Math.hypot(s.x - expectedX, s.y - expectedY);
    if (err > maxNewErr) maxNewErr = err;
  }
  assert.ok(maxNewErr < 0.12, `New replay jitter too large: ${maxNewErr.toFixed(3)}px`);
});

test('real Nürburgring Nordschleife has iconic sectors, safe corner radii, and zero overlapping segments', () => {
  const ring = getCourse('NURBURGRING');
  assert.equal(ring.id, 'NURBURGRING');
  assert.ok(ring.nodes.length > 900, 'Nordschleife should have >900 nodes');
  assert.ok(ring.finishS - ring.startS > 24000, 'Nordschleife race length should exceed 24,000px');

  const sectors = new Set(ring.nodes.map((n) => n.sectorName));
  for (const landmark of ['FLUGPLATZ CREST', 'SCHWEDENKREUZ', 'FUCHSRÖHRE', 'CARACCIOLA KARUSSELL', 'DÖTTINGER HÖHE']) {
    assert.ok(sectors.has(landmark), `Nordschleife should include ${landmark}`);
  }

  let minRadius = Infinity;
  for (let i = 1; i < ring.nodes.length - 1; i++) {
    const k = Math.abs(ring.nodes[i].kappa || 0);
    if (k > 1e-6) minRadius = Math.min(minRadius, 1 / k);
  }
  assert.ok(minRadius >= 150, `Nordschleife min corner radius too tight: ${minRadius.toFixed(1)}px`);

  let minEdgeClearance = Infinity;
  for (let i = 0; i < ring.nodes.length; i += 3) {
    for (let j = i + 34; j < ring.nodes.length; j += 3) {
      const a = ring.nodes[i];
      const b = ring.nodes[j];
      const clear = Math.hypot(a.x - b.x, a.y - b.y) - a.halfWidth - b.halfWidth;
      if (clear < minEdgeClearance) minEdgeClearance = clear;
    }
  }
  assert.ok(minEdgeClearance >= 50, `Nordschleife segments overlap or pinch: ${minEdgeClearance.toFixed(1)}px`);
});

test('car tiers partition all 10 vehicles including GT3 and Hypercars and pass Firestore payload validation', () => {
  assert.equal(CAR_TIERS.length, 4);
  const flattened = CAR_TIERS.flatMap((t) => t.cars);
  assert.deepEqual(flattened, VALID_CARS);
  assert.equal(VALID_CARS.length, 10);

  for (const carKey of ['GT3RS', 'AMGGT3', 'JESKO', 'VALKYRIE']) {
    assert.ok(CAR_META[carKey], `CAR_META missing ${carKey}`);
    const res = validateOnlinePayload({
      ownerId: 'uid_gt3',
      courseId: 'NURBURGRING',
      carKey,
      driverName: 'RINGMASTER',
      time: 31.42,
      driftScore: 4200,
      weather: 'DRY',
      isPublic: true
    });
    assert.equal(res.valid, true, `${carKey} online payload should validate`);

    const repRes = validateRunReplayPayload({
      ownerId: 'uid_gt3',
      courseId: 'NURBURGRING',
      carKey,
      driverName: 'RINGMASTER',
      time: 31.42,
      weather: 'DRY',
      frameCount: 2,
      frames: ['0,0,0,-1.57,0,0,0,0,0,1,0,22,0,1', '0.033,0,-20,-1.57,0,0,0,0,260,2,0,23,4,1'],
      isPublic: true
    });
    assert.equal(repRes.valid, true, `${carKey} replay payload should validate`);
  }
});

test('online leaderboard categorizes records, filters, and table standings by car tiers', () => {
  assert.equal(getCarTierId('AE86'), 'TOUGE');
  assert.equal(getCarTierId('GT3RS'), 'GT3');
  assert.equal(getCarTierId('JESKO'), 'HYPER');
  assert.equal(getCarTierId('F1'), 'PROTO');

  const entries = [
    sanitizeOnlineEntry({ ownerId: 'u1', courseId: 'NURBURGRING', carKey: 'AE86', driverName: 'TAKUMI', time: 62.5, driftScore: 9200, weather: 'DRY', isPublic: true }),
    sanitizeOnlineEntry({ ownerId: 'u2', courseId: 'NURBURGRING', carKey: 'RX7', driverName: 'KEISUKE', time: 60.1, driftScore: 14500, weather: 'DRY', isPublic: true }),
    sanitizeOnlineEntry({ ownerId: 'u3', courseId: 'NURBURGRING', carKey: 'GT3RS', driverName: 'KLAUS', time: 48.2, driftScore: 4100, weather: 'DRY', isPublic: true }),
    sanitizeOnlineEntry({ ownerId: 'u1', courseId: 'NURBURGRING', carKey: 'AMGGT3', driverName: 'TAKUMI', time: 49.0, driftScore: 5300, weather: 'RAIN', isPublic: true }),
    sanitizeOnlineEntry({ ownerId: 'u4', courseId: 'NURBURGRING', carKey: 'F1', driverName: 'MAX', time: 37.4, driftScore: 2100, weather: 'DRY', isPublic: true })
  ];

  const summaries = getTierSummary(entries, 'u1');
  assert.equal(summaries.length, 4);
  assert.deepEqual(summaries.map((s) => s.tierId), ['PROTO', 'HYPER', 'GT3', 'TOUGE']);

  const t1 = summaries.find((s) => s.tierId === 'TOUGE');
  assert.equal(t1.entryCount, 2);
  assert.equal(t1.bestTime, 60.1);
  assert.equal(t1.leaderName, 'KEISUKE');
  assert.equal(t1.leaderCarKey, 'RX7');
  assert.equal(t1.isMyLeader, false);

  const t2 = summaries.find((s) => s.tierId === 'GT3');
  assert.equal(t2.entryCount, 2);
  assert.equal(t2.bestTime, 48.2);
  assert.equal(t2.myBestTime, 49.0);

  const t3 = summaries.find((s) => s.tierId === 'HYPER');
  assert.equal(t3.entryCount, 0);
  assert.equal(t3.bestTime, null);

  // Grouped view puts highest tiers on top and omits empty tiers when tierFilter === 'ALL'
  const allGroups = groupLeaderboardByTier(entries, { tierFilter: 'ALL', sortBy: 'TIME', scope: 'ALL', currentUid: 'u1' });
  assert.deepEqual(allGroups.map((g) => g.tier.id), ['PROTO', 'GT3', 'TOUGE']);
  const tougeGroup = allGroups.find((g) => g.tier.id === 'TOUGE');
  assert.equal(tougeGroup.rows[0].rank, 1);
  assert.equal(tougeGroup.rows[0].carKey, 'RX7');
  assert.equal(tougeGroup.rows[0].isTierRecord, true);
  assert.equal(tougeGroup.rows[1].rank, 2);
  assert.equal(tougeGroup.rows[1].carKey, 'AE86');
  assert.equal(tougeGroup.rows[1].isTierRecord, false);

  // Filtering to GT3 returns only GT3 tier entries
  const gt3Only = groupLeaderboardByTier(entries, { tierFilter: 'GT3', sortBy: 'DRIFT', scope: 'ALL', currentUid: 'u1' });
  assert.equal(gt3Only.length, 1);
  assert.equal(gt3Only[0].tier.id, 'GT3');
  assert.deepEqual(gt3Only[0].rows.map((r) => r.carKey), ['AMGGT3', 'GT3RS']);
  assert.equal(gt3Only[0].rows[0].isTierRecord, false);
  assert.equal(gt3Only[0].rows[1].isTierRecord, true);
});

test('localized impact damage maps accurately to front-left, rear-right, and side zones', () => {
  const flStatus = createCarStatus(false);
  const flHit = applyImpactDamage(flStatus, {
    localX: 22,
    localY: -11,
    halfLen: 22,
    halfWid: 11,
    vNorm: 140
  }, { isGT3: true, downforce: 750 });

  assert.equal(flHit.damaged, true);
  assert.equal(flHit.zone, 'FL');
  assert.ok(flStatus.parts.frontAero < 1, 'frontAero should take damage on FL hit');
  assert.ok(flStatus.parts.fenderL < 1, 'fenderL should take damage on FL hit');
  assert.ok(flStatus.parts.radiator < 1, 'radiator should take damage on FL hit');
  assert.ok(flStatus.wheels.fl.health < 1 && flStatus.wheels.fl.susp < 1, 'FL wheel & susp should take damage');
  assert.equal(flStatus.parts.rearAero, 1, 'rearAero should remain untouched on FL hit');
  assert.equal(flStatus.parts.fenderR, 1, 'fenderR should remain untouched on FL hit');
  assert.equal(flStatus.wheels.rr.health, 1, 'RR wheel should remain untouched on FL hit');

  const rrStatus = createCarStatus(false);
  const rrHit = applyImpactDamage(rrStatus, {
    localX: -22,
    localY: 11,
    halfLen: 22,
    halfWid: 11,
    vNorm: 140
  }, { isGT3: true, downforce: 750 });

  assert.equal(rrHit.damaged, true);
  assert.equal(rrHit.zone, 'RR');
  assert.ok(rrStatus.parts.rearAero < 1, 'rearAero should take damage on RR hit');
  assert.ok(rrStatus.parts.fenderR < 1, 'fenderR should take damage on RR hit');
  assert.ok(rrStatus.parts.gearbox < 1, 'gearbox should take damage on RR hit');
  assert.ok(rrStatus.wheels.rr.health < 1 && rrStatus.wheels.rr.susp < 1, 'RR wheel & susp should take damage');
  assert.equal(rrStatus.parts.frontAero, 1, 'frontAero should remain untouched on RR hit');
  assert.equal(rrStatus.parts.fenderL, 1, 'fenderL should remain untouched on RR hit');
  assert.equal(rrStatus.wheels.fl.health, 1, 'FL wheel should remain untouched on RR hit');
});

test('part-specific aero and fender loss produces distinct downforce and handling behavior', () => {
  const gt3Spec = { isGT3: true, downforce: 780 };
  const cleanFx = computeDamageEffects(createCarStatus(false), gt3Spec);
  assert.equal(cleanFx.totalDownforcePct, 100);
  assert.equal(cleanFx.aeroBalance, 'BALANCED');
  assert.equal(cleanFx.steerPull, 0);

  // Front wing / splitter broken off -> understeer & front downforce loss
  const frontLost = createCarStatus(false);
  frontLost.parts.frontAero = 0;
  frontLost.detached.frontAero = true;
  const frontFx = computeDamageEffects(frontLost, gt3Spec);
  assert.ok(frontFx.frontDownforceMult < 0.25, 'front downforce should drop sharply');
  assert.equal(frontFx.rearDownforceMult, 1, 'rear downforce should stay full');
  assert.ok(frontFx.turnRateMult < cleanFx.turnRateMult - 0.15, 'losing front aero should induce understeer');
  assert.equal(frontFx.aeroBalance, 'UNDERSTEER');
  assert.equal(frontFx.oversteerAdd, cleanFx.oversteerAdd, 'front aero loss alone should not add rear oversteer');

  // Rear wing broken off -> oversteer & rear downforce loss
  const rearLost = createCarStatus(false);
  rearLost.parts.rearAero = 0;
  rearLost.detached.rearAero = true;
  const rearFx = computeDamageEffects(rearLost, gt3Spec);
  assert.ok(rearFx.rearDownforceMult < 0.25, 'rear downforce should drop sharply');
  assert.equal(rearFx.frontDownforceMult, 1, 'front downforce should stay full');
  assert.ok(rearFx.rearStabilityMult < cleanFx.rearStabilityMult - 0.25, 'losing rear wing should loosen rear stability');
  assert.ok(rearFx.oversteerAdd > 0.25, 'losing rear wing should add high-speed oversteer');
  assert.equal(rearFx.aeroBalance, 'OVERSTEER');
  assert.ok(rearFx.aeroBrakeMult < frontFx.aeroBrakeMult, 'rear aero loss reduces aero braking more than front');

  // Left vs Right broken fender -> asymmetric drag, downforce loss, and opposite directional yaw pull
  const leftFenderLost = createCarStatus(false);
  leftFenderLost.parts.fenderL = 0;
  leftFenderLost.detached.fenderL = true;
  const leftFx = computeDamageEffects(leftFenderLost, gt3Spec);
  assert.ok(leftFx.totalDownforcePct < 90, 'broken left fender should reduce total downforce');
  assert.ok(leftFx.dragMult > 1.15, 'broken left fender should increase drag');
  assert.ok(leftFx.steerPull < -0.1, 'broken left fender should pull steering left');
  assert.equal(leftFx.aeroBalance, 'PULL LEFT');

  const rightFenderLost = createCarStatus(false);
  rightFenderLost.parts.fenderR = 0;
  rightFenderLost.detached.fenderR = true;
  const rightFx = computeDamageEffects(rightFenderLost, gt3Spec);
  assert.ok(rightFx.steerPull > 0.1, 'broken right fender should pull steering right');
  assert.equal(rightFx.aeroBalance, 'PULL RIGHT');
  assert.ok(Math.abs(leftFx.steerPull + rightFx.steerPull) < 1e-6, 'left and right fender pull should be symmetric');
});

test('wheels, blown tires, tire temperature bell curve, and BeamNG radiator overheating work accurately', () => {
  // AC Tire temperature bell curve: optimal (65-98C) > cold (30C) and overheated (130C)
  const coldGrip = getTireTempGripFactor(30);
  const optGrip = getTireTempGripFactor(82);
  const hotGrip = getTireTempGripFactor(130);
  assert.ok(optGrip > coldGrip, 'optimal tire temp should grip better than cold tires');
  assert.ok(optGrip > hotGrip, 'optimal tire temp should grip better than overheated tires');

  // Blown tire & bent suspension
  const status = createCarStatus(false);
  status.wheels.fl.health = 0.05;
  status.wheels.fl.blown = true;
  status.wheels.fl.susp = 0.35;
  const blownFx = computeDamageEffects(status, { downforce: 300 });
  assert.deepEqual(blownFx.rimSparkWheels, ['fl']);
  assert.ok(blownFx.latGripMult < 0.88, 'blown FL tire should drop lateral grip');
  assert.ok(blownFx.dragMult > 1.15, 'blown tire should add rolling drag');
  assert.ok(blownFx.wobble > 0.4, 'blown tire + bent suspension should induce steering wobble');
  assert.ok(blownFx.steerPull < -0.3, 'damaged FL wheel/susp should pull strongly left');

  // BeamNG radiator leak -> engine overheating under throttle -> steam & power cut
  const heatStatus = createCarStatus(false);
  heatStatus.parts.radiator = 0.20;
  for (let i = 0; i < 60; i++) {
    stepCarStatusThermals(heatStatus, {
      speed: 450,
      maxSpeed: 800,
      slipAngle: 0.25,
      steer: 0.5,
      throttle: 1,
      braking: false,
      handbrake: false,
      wetness: 0
    }, 0.2);
  }
  assert.ok(heatStatus.engineTemp > 112, `damaged radiator should overheat engine (got ${heatStatus.engineTemp.toFixed(1)}C)`);
  assert.ok(heatStatus.wheels.rl.temp > 65, 'drifting should warm rear tires');
  assert.ok(heatStatus.wheels.rl.wear > 0, 'sustained drifting should accumulate tread wear');

  const heatFx = computeDamageEffects(heatStatus, {});
  assert.ok(heatFx.steamIntensity > 0.4, 'overheating radiator should emit hood steam');
  assert.ok(heatFx.powerMult < 0.90, 'overheated engine should lose power');

  // MotoGP 2-wheel status tracks only fl and rl wheels cleanly
  const bike = createCarStatus(true);
  assert.deepEqual(getActiveWheelKeys(bike), ['fl', 'rl']);
  const bikeHit = applyImpactDamage(bike, {
    localX: 16,
    localY: 5,
    halfLen: 16,
    halfWid: 5,
    vNorm: 200
  }, { isBike: true });
  assert.equal(bikeHit.damaged, true);
  assert.ok(bike.wheels.fl.health < 1, 'bike front-right impact should damage single front wheel (fl)');
  assert.equal(bike.wheels.fr.health, 1, 'unused bike fr wheel should stay untouched');
});

test('fire only ignites on total car destruction or 300+ km/h wall slam and fails run after 10 seconds', () => {
  assert.equal(FIRE_FAIL_SECONDS, 10.0);
  assert.equal(FIRE_SPEED_KMH_THRESHOLD, 300);

  // 1. Moderate bumps / 3 normal touge hits at ~150 km/h must NOT catch fire prematurely
  const normal = createCarStatus(false);
  for (let i = 0; i < 3; i++) {
    const res = applyImpactDamage(normal, {
      localX: 22,
      localY: -9,
      halfLen: 22,
      halfWid: 11,
      vNorm: 150,
      impactSpeedKmh: 155
    }, { isGT3: true, downforce: 750 });
    assert.equal(res.ignitedFire, false, `moderate bump #${i + 1} should not ignite fire`);
  }
  assert.equal(normal.onFire, false, 'normal touge bumps should not cause premature engine fire');

  // 2. Light glancing scrape even at 315 km/h must NOT ignite, but a full-speed 300+ km/h wall slam DOES
  const fastCar = createCarStatus(false);
  const graze = applyImpactDamage(fastCar, {
    localX: 0,
    localY: -11,
    halfLen: 22,
    halfWid: 11,
    vNorm: 65,
    impactSpeedKmh: 315
  }, { isHyper: true, downforce: 900 });
  assert.equal(graze.ignitedFire, false, 'glancing wall graze at 315 km/h should not immediately ignite');
  assert.equal(fastCar.onFire, false);

  const slam = applyImpactDamage(fastCar, {
    localX: 22,
    localY: -8,
    halfLen: 22,
    halfWid: 11,
    vNorm: 265,
    impactSpeedKmh: 315
  }, { isHyper: true, downforce: 900 });
  assert.equal(slam.ignitedFire, true, '300+ km/h full-speed wall slam should immediately ignite fire');
  assert.equal(fastCar.onFire, true);
  assert.equal(fastCar.fireRemaining, 10.0);

  // 3. Entire car wrecked across all parts also ignites fire and burns out at 10.0s
  const wrecked = createCarStatus(false);
  wrecked.parts.frontAero = 0;
  wrecked.detached.frontAero = true;
  wrecked.parts.rearAero = 0;
  wrecked.detached.rearAero = true;
  wrecked.parts.fenderL = 0;
  wrecked.detached.fenderL = true;
  wrecked.parts.fenderR = 0.1;
  wrecked.parts.radiator = 0.15;
  wrecked.parts.engine = 0.30;
  for (const wk of ['fl', 'fr', 'rl', 'rr']) {
    wrecked.wheels[wk].health = 0.2;
    wrecked.wheels[wk].susp = 0.25;
  }
  const finalBlow = applyImpactDamage(wrecked, {
    localX: -22,
    localY: 9,
    halfLen: 22,
    halfWid: 11,
    vNorm: 145,
    impactSpeedKmh: 160
  }, { isGT3: true, downforce: 750 });
  assert.equal(finalBlow.ignitedFire, true, 'wrecking the entire car should ignite fire');
  assert.equal(wrecked.onFire, true);

  // Mid-burn (5s elapsed): still alive with ~5.0s remaining, elevated fireIntensity, reduced power
  let burnedOutTriggered = false;
  for (let i = 0; i < 50; i++) {
    const tRes = stepCarStatusThermals(wrecked, { speed: 320, maxSpeed: 800, throttle: 1, slipAngle: 0, steer: 0 }, 0.1);
    if (tRes.burnedOutNow) burnedOutTriggered = true;
  }
  assert.equal(burnedOutTriggered, false, 'car should not burn out after only 5 seconds');
  assert.ok(Math.abs(wrecked.fireRemaining - 5.0) < 0.05, `expected ~5.0s remaining, got ${wrecked.fireRemaining}`);
  const midFx = computeDamageEffects(wrecked, {});
  assert.equal(midFx.onFire, true);
  assert.equal(midFx.burnedOut, false);
  assert.ok(midFx.fireIntensity > 0.65, 'fire intensity should ramp up mid-burn');
  assert.ok(midFx.powerMult < 0.72, 'active fire should noticeably cut engine power');

  // Remaining 5s: triggers burnedOutNow at 10 seconds and cuts power to 0
  for (let i = 0; i < 52 && !burnedOutTriggered; i++) {
    const tRes = stepCarStatusThermals(wrecked, { speed: 320, maxSpeed: 800, throttle: 1, slipAngle: 0, steer: 0 }, 0.1);
    if (tRes.burnedOutNow) burnedOutTriggered = true;
  }
  assert.equal(burnedOutTriggered, true, 'fire should trigger burnout run failure at 10 seconds');
  assert.equal(wrecked.burnedOut, true);
  assert.equal(wrecked.fireRemaining, 0);
  const deadFx = computeDamageEffects(wrecked, {});
  assert.equal(deadFx.burnedOut, true);
  assert.equal(deadFx.powerMult, 0, 'burned out engine should produce zero power');

  // 4. Sustained critical overheating only ignites once engine is cooked near failure
  const hot = createCarStatus(false);
  hot.parts.radiator = 0.02;
  hot.parts.engine = 0.17;
  hot.engineTemp = 133.5;
  let overheatIgnited = false;
  for (let i = 0; i < 15 && !overheatIgnited; i++) {
    const tRes = stepCarStatusThermals(hot, { speed: 200, maxSpeed: 800, throttle: 1, slipAngle: 0, steer: 0 }, 0.2);
    if (tRes.ignitedNow) overheatIgnited = true;
  }
  assert.equal(overheatIgnited, true, 'extreme overheat on a ruined engine should ignite fire');
  assert.equal(hot.onFire, true);
});

test('buildRivalBattleCourse generates a ~3-minute non-overlapping random mountain pass scaled to car pace', () => {
  const tougePass = buildRivalBattleCourse(424242, { targetSeconds: 180, carMaxSpeed: 750 });
  const hyperPass = buildRivalBattleCourse(424242, { targetSeconds: 180, carMaxSpeed: 1280 });
  const otherSeedPass = buildRivalBattleCourse(987654, { targetSeconds: 180, carMaxSpeed: 750 });

  assert.equal(tougePass.isRivalBattle, true);
  assert.ok(tougePass.nodes.length >= 3500, `expected marathon node count >= 3500, got ${tougePass.nodes.length}`);
  assert.ok(tougePass.finishS - tougePass.startS >= 88000, `touge marathon should be >= 88,000 units (~3 min), got ${tougePass.finishS - tougePass.startS}`);
  assert.ok(hyperPass.finishS - hyperPass.startS > (tougePass.finishS - tougePass.startS) * 1.4, 'hypercar ~3-min pass should scale longer than street tier');
  assert.equal(tougePass.nodes[tougePass.startNodeIdx + 3].marker, 'START_GANTRY');
  assert.equal(tougePass.nodes[tougePass.finishNodeIdx].marker, 'FINISH_GANTRY');

  // Distinct seeds generate distinct passes
  const differs = tougePass.name !== otherSeedPass.name
    || tougePass.nodes.length !== otherSeedPass.nodes.length
    || Math.abs(tougePass.nodes[400].x - otherSeedPass.nodes[400].x) > 5;
  assert.equal(differs, true, 'different seeds should produce distinct random passes');

  // Verify every node is finite, wide enough for 2-wide racing, and strictly forward-monotonic (zero overlap)
  const dirX = Math.cos(-Math.PI * 0.5);
  const dirY = Math.sin(-Math.PI * 0.5);
  let prevProj = -Infinity;
  for (let i = 0; i < tougePass.nodes.length; i++) {
    const n = tougePass.nodes[i];
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.s));
    assert.ok(n.halfWidth >= 106 && n.halfWidth <= 145, `wide 2-car width expected, got ${n.halfWidth}`);
    const fwdProj = n.x * dirX + n.y * dirY;
    assert.ok(fwdProj > prevProj - 1e-6, `node ${i} should advance strictly along pass axis without looping back`);
    prevProj = fwdProj;
  }
});

test('AI touge rival drives cleanly along the pass, detects real OBB collisions, and enforces contact penalties', () => {
  const pass = buildRivalBattleCourse(1337, { targetSeconds: 180, carMaxSpeed: 760 });
  const rivalProf = pickTougeRival('AE86', 1337);
  assert.equal(rivalProf.tierId, 'TOUGE');
  assert.notEqual(rivalProf.carKey, 'AE86', 'rival should drive a distinct car within the same tier');

  const rivalSpec = { maxSpeed: 770, accel: 615, brakePower: 740, halfLen: 22, halfWid: 11, downforce: 0 };
  const playerSpec = { maxSpeed: 750, accel: 590, brakePower: 720, halfLen: 22, halfWid: 11, downforce: 0 };
  const battle = createBattleState(rivalProf);
  const rival = createRivalState(pass, rivalProf, rivalSpec);

  // Spawn player cleanly in right lane (+34) next to rival in left lane (-34) -> zero initial collision
  const spawn = pass.nodes[pass.startNodeIdx];
  const snx = -Math.sin(spawn.angle);
  const sny = Math.cos(spawn.angle);
  const player = {
    x: spawn.x + snx * 34,
    y: spawn.y + sny * 34,
    vx: 0,
    vy: 0,
    speed: 0,
    angle: spawn.angle,
    angVel: 0,
    s: spawn.s,
    latOffset: 34
  };

  assert.equal(resolveCarToCarOBB(player, playerSpec, rival, rivalSpec).collided, false, 'side-by-side launch lanes must not collide');

  // Drive AI rival for 2 seconds -> must accelerate smoothly and stay within track guardrails
  for (let i = 0; i < 120; i++) {
    stepRivalAI(rival, pass, player, rivalSpec, 1 / 60, { wetness: 0, runTime: i / 60 });
  }
  assert.ok(rival.speed > 320, `AI rival should accelerate strongly (got ${rival.speed.toFixed(1)})`);
  assert.ok(rival.s > spawn.s + 250, 'AI rival should advance down the pass');
  const curNode = pass.nodes[rival.nearestArrayIdx];
  assert.ok(Math.abs(rival.latOffset) <= curNode.halfWidth, 'AI rival must stay inside guardrails');

  // Force a real OBB overlap (light side rub) -> separates cars + adds +1.5s penalty & slowdown
  player.x = rival.x + 12;
  player.y = rival.y;
  player.angle = rival.angle;
  player.vx = rival.vx - 80;
  player.vy = rival.vy;
  const lightHit = applyCarToCarCollision(player, playerSpec, rival, rivalSpec, battle);
  assert.equal(lightHit.collided, true, 'overlapping OBBs must trigger real collision');
  assert.equal(lightHit.penalized, true, 'first contact must award penalty');
  assert.equal(lightHit.penaltyAdded, 1.5);
  assert.equal(battle.penaltySeconds, 1.5);
  assert.ok(battle.slowdownTimer > 1.0 && battle.slowdownCap < 0.8, 'contact penalty should trigger speed limiter');

  // Immediate next tick while contactCooldown > 0 must NOT double-penalize the same rub
  player.x = rival.x + 8;
  player.y = rival.y;
  const spamHit = applyCarToCarCollision(player, playerSpec, rival, rivalSpec, battle);
  assert.equal(spamHit.collided, true);
  assert.equal(spamHit.penalized, false, 'cooldown should prevent double-penalizing the same rub');
  assert.equal(battle.penaltySeconds, 1.5);

  // Expire cooldown & trigger heavy ram (relSpeed >= 165) -> +3.0s heavy penalty
  stepBattleTimers(battle, 1.1);
  player.x = rival.x + 10;
  player.y = rival.y;
  player.vx = rival.vx - 260;
  player.vy = rival.vy;
  const heavyHit = applyCarToCarCollision(player, playerSpec, rival, rivalSpec, battle);
  assert.equal(heavyHit.penalized, true);
  assert.equal(heavyHit.severity, 'heavy');
  assert.equal(heavyHit.penaltyAdded, 3.0);
  assert.equal(battle.penaltySeconds, 4.5);

  // Evaluate outcomes: clean win, penalty-induced defeat, and raw defeat
  const cleanWin = evaluateBattleOutcome({
    playerTime: 178.2,
    penaltySeconds: 0,
    rivalFinished: true,
    rivalFinishTime: 180.4
  });
  assert.equal(cleanWin.won, true);
  assert.equal(cleanWin.cleanRun, true);

  const penDefeat = evaluateBattleOutcome({
    playerTime: 178.2,
    penaltySeconds: 4.5,
    rivalFinished: true,
    rivalFinishTime: 180.4
  });
  assert.equal(penDefeat.won, false);
  assert.equal(penDefeat.lostDueToPenalty, true, 'crossing first but losing after penalties should flag lostDueToPenalty');
  assert.equal(penDefeat.playerAdjustedTime, 182.7);
});

test('car tuning & customization engine sanitizes builds and derives real mechanical + aero + visual changes without mutating base specs', () => {
  const def = createDefaultCarBuild();
  assert.equal(hasCustomMods(def), false);
  assert.equal(getBuildSummary(def), 'Factory Stock Spec');

  const clean = sanitizeCarBuild({
    suspension: 'INVALID_COIL',
    tires: 'FULL_SLICK',
    transmission: 'SEQ_RACE',
    bodykit: 'WIDEBODY',
    wing: 'TIME_ATTACK',
    hood: 'VENTED',
    paint: 'CRIMSON',
    underglow: 'CYAN'
  });
  assert.equal(clean.suspension, 'STOCK');
  assert.equal(clean.tires, 'FULL_SLICK');
  assert.equal(clean.bodykit, 'WIDEBODY');
  assert.equal(clean.wing, 'TIME_ATTACK');
  assert.equal(hasCustomMods(clean), true);
  assert.ok(getBuildSummary(clean).includes('Widebody'));
  assert.ok(getBuildSummary(clean).includes('Big Wing'));
  assert.ok(getBuildSummary(clean).includes('Cyan Glow'));

  const store = sanitizeCustomStore({ AE86: clean, '': { paint: 'CRIMSON' } });
  assert.deepEqual(Object.keys(store), ['AE86']);

  const baseAe86 = {
    name: 'AE86 Trueno',
    topKmh: 184,
    stats: { speed: 52, accel: 56, grip: 66, drift: 82 },
    maxSpeed: 750,
    accel: 590,
    brakePower: 720,
    turnRate: 1.98,
    steerRate: 5.2,
    latGrip: 780,
    slideGripDrop: 355,
    hbGrip: 245,
    driftKick: 1.85,
    downforce: 0,
    wetGripRetention: 0.78,
    audioPitch: 1.0,
    bodyColor: '#eef2f9',
    roofColor: '#dfe6f2'
  };
  const baseSnapshot = JSON.stringify(baseAe86);

  const timeAttack = applyTuningToSpec(baseAe86, {
    suspension: 'TRACK_STIFF',
    tires: 'FULL_SLICK',
    transmission: 'SEQ_RACE',
    bodykit: 'WIDEBODY',
    wing: 'TIME_ATTACK',
    hood: 'VENTED',
    paint: 'CRIMSON',
    underglow: 'CYAN'
  });
  assert.equal(JSON.stringify(baseAe86), baseSnapshot, 'applyTuningToSpec must never mutate baseSpec');
  assert.ok(timeAttack.latGrip > baseAe86.latGrip + 150, 'track stiff + slicks + widebody should strongly raise lateral grip');
  assert.ok(timeAttack.rollScaleMult < 0.6, 'track stiff suspension should cut body roll sharply');
  assert.ok(timeAttack.downforce >= 300, 'widebody + big wing should add substantial downforce');
  assert.ok(timeAttack.dragMult > 1.05, 'widebody + big wing should add realistic aero drag');
  assert.ok(timeAttack.wetGripRetention < baseAe86.wetGripRetention, 'full slicks should trade away wet-surface retention');
  assert.equal(timeAttack.shiftPopBoost, true, 'sequential gearbox should enable rapid-shift backfire boost');
  assert.equal(timeAttack.bodyColor, '#dc2626');
  assert.deepEqual(timeAttack.underglowRgb, [56, 189, 248]);
  assert.ok(timeAttack.visualWidthAdd > 2.0, 'widebody should expand visual arch width');

  const driftSpec = applyTuningToSpec(baseAe86, {
    suspension: 'DRIFT_ANGLE',
    tires: 'DRIFT_HARD',
    transmission: 'CLOSE_RATIO'
  });
  assert.ok(driftSpec.driftKick > baseAe86.driftKick * 1.35, 'drift spec + hard tires should dramatically boost drift kick');
  assert.ok(driftSpec.accel > baseAe86.accel, 'close-ratio gearbox should increase acceleration');
  assert.ok(driftSpec.maxSpeed < baseAe86.maxSpeed, 'close-ratio gearbox should trade off top speed');
  assert.ok(driftSpec.stats.drift > baseAe86.stats.drift);

  const rainHighway = applyTuningToSpec(baseAe86, {
    tires: 'WET_RAIN',
    transmission: 'LONG_GEAR'
  });
  assert.ok(rainHighway.wetGripRetention > baseAe86.wetGripRetention + 0.1, 'rain tread should strongly improve wet grip retention');
  assert.ok(rainHighway.maxSpeed > baseAe86.maxSpeed + 40, 'long-ratio gearbox should increase top speed');
  assert.ok(rainHighway.topKmh > baseAe86.topKmh);

  const bikeSpec = applyTuningToSpec({ ...baseAe86, isBike: true, downforce: 120 }, {
    bodykit: 'GT_AERO',
    wing: 'GT_CARBON',
    underglow: 'VIOLET'
  });
  assert.equal(bikeSpec.visualWidthAdd, 0, 'bikes must not gain 4-wheel widebody visual width');
  assert.ok(bikeSpec.downforce < 200, 'bikes should not inherit 4-wheel GT bodykit downforce');
  assert.deepEqual(bikeSpec.underglowRgb, [168, 85, 247], 'bikes should still receive custom underglow');
});





