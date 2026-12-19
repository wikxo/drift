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
  TrackBuilder,
  appendUnlimitedSceneryChunk,
  pruneSceneryBeforeNodeId,
  evaluateAmbientTraffic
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
  queryLeaderboard,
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

test('track-matched background scenery maintains strict zero-overlap clearance across all courses and Daily Maps', () => {
  const tougeKinds = new Set(['VENDING_BAY', 'TEA_HOUSE', 'OVERLOOK_DECK', 'VILLAGE_HOUSE', 'RADIO_TOWER', 'PARKED_CLUSTER']);
  const gpKinds = new Set(['PIT_GARAGE', 'GRANDSTAND', 'TIMING_TOWER', 'MARSHAL_POST', 'PADDOCK_TENT']);

  const testIds = [...COURSE_ORDER, 'DAILY_20261219', 'DAILY_20261220', 'DAILY_20261222'];
  for (const id of testIds) {
    const course = getCourse(id);
    const sc = course.scenery;
    assert.ok(sc, `${id} should include generated scenery`);
    assert.ok(sc.parallelPaths.length >= 1, `${id} should have at least 1 parallel path/pit lane`);
    assert.ok(sc.landmarks.length >= 4, `${id} should have roadside landmarks`);

    const isGp = course.category === 'GP';
    for (const path of sc.parallelPaths) {
      assert.equal(path.kind, isGp ? 'GP_PIT_LANE' : 'TOUGE_ROAD', `${id} path kind matches category`);
      assert.ok(path.points.length >= 6 && path.length >= 180, `${id} ribbon valid length`);
      const minEdgeGap = isGp ? 20 : 60;
      for (const pt of path.points) {
        for (let i = 0; i < course.nodes.length; i++) {
          const n = course.nodes[i];
          const d = Math.hypot(pt.x - n.x, pt.y - n.y);
          assert.ok(
            d >= n.halfWidth + path.halfWidth + minEdgeGap,
            `${id} parallel path overlaps node ${i}: dist=${d.toFixed(1)} < ${(n.halfWidth + path.halfWidth + minEdgeGap).toFixed(1)}`
          );
        }
      }
    }

    for (const lm of sc.landmarks) {
      assert.ok((isGp ? gpKinds : tougeKinds).has(lm.kind), `${id} landmark ${lm.kind} matches category ${course.category}`);
      for (let i = 0; i < course.nodes.length; i++) {
        const n = course.nodes[i];
        const d = Math.hypot(lm.x - n.x, lm.y - n.y);
        assert.ok(
          d >= n.halfWidth + lm.radius + 20,
          `${id} landmark ${lm.kind} overlaps node ${i}: dist=${d.toFixed(1)} < ${(n.halfWidth + lm.radius + 20).toFixed(1)}`
        );
      }
    }
  }
});

test('ambient traffic runs opposite direction on Touge parallel roads, forward in GP pit lanes, and prunes cleanly in Unlimited mode', () => {
  const akina = getCourse('AKINA');
  const tougeRoad = akina.scenery.parallelPaths.find((p) => p.kind === 'TOUGE_ROAD');
  assert.ok(tougeRoad, 'Akina should have a Touge parallel road');

  let checkedOpposite = false;
  for (let t = 0; t < 12; t += 0.4) {
    const a = evaluateAmbientTraffic(tougeRoad, t);
    const b = evaluateAmbientTraffic(tougeRoad, t + 0.05);
    if (a.length > 0 && b.length > 0) {
      const carA = a[0];
      const matchB = b.find((v) => v.colorIdx === carA.colorIdx && Math.abs(v.s - carA.s) < 60);
      if (matchB) {
        assert.equal(carA.isOpposite, true);
        assert.ok(matchB.s < carA.s, `Expected oncoming Touge car s to decrease: ${carA.s} -> ${matchB.s}`);
        checkedOpposite = true;
        break;
      }
    }
  }
  assert.equal(checkedOpposite, true, 'Should observe opposite-direction motion on Touge parallel road');

  const spa = getCourse('SPA');
  const pitLane = spa.scenery.parallelPaths.find((p) => p.kind === 'GP_PIT_LANE');
  assert.ok(pitLane, 'Spa GP should have a pit lane');
  let checkedPit = false;
  for (let t = 0; t < 12; t += 0.4) {
    const a = evaluateAmbientTraffic(pitLane, t);
    const b = evaluateAmbientTraffic(pitLane, t + 0.05);
    if (a.length > 0 && b.length > 0) {
      const carA = a[0];
      const matchB = b.find((v) => v.colorIdx === carA.colorIdx && Math.abs(v.s - carA.s) < 60);
      if (matchB) {
        assert.equal(carA.isPit, true);
        assert.ok(matchB.s > carA.s, `Expected GP pit car s to increase: ${carA.s} -> ${matchB.s}`);
        checkedPit = true;
        break;
      }
    }
  }
  assert.equal(checkedPit, true, 'Should observe forward pit-lane motion on GP pit lane');

  const tb = new TrackBuilder(true);
  tb.reset(116, 0, 0);
  tb.appendSegment(600, 0, 0, 'LAUNCH', 116, true);
  tb.appendModularSector('WIDE_SWEEPER', 1, 114, 1.0);
  tb.appendModularSector('HIGH_SPEED_KINK', 2, 112, 1.0);
  let unlimSc = appendUnlimitedSceneryChunk(null, tb.nodes, 4, tb.nodes.length - 6);
  const initialCount = unlimSc.landmarks.length + unlimSc.parallelPaths.length;
  assert.ok(initialCount > 0, 'Unlimited chunk should generate scenery');

  const cutoffId = tb.nodes[tb.nodes.length - 1].id + 10;
  unlimSc = pruneSceneryBeforeNodeId(unlimSc, cutoffId);
  assert.equal(unlimSc.landmarks.length, 0);
  assert.equal(unlimSc.parallelPaths.length, 0);
});





