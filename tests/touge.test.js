import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE_ORDER, getCourse } from '../track.js';
import {
  CAR_META,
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
  clampStartBarricadePos
} from '../leaderboard.js';

const CAR_ORDER = ['AE86', 'RX7', 'GTR', 'F1', 'ZXRR'];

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
  assert.equal(summary.length, 5);
  assert.equal(summary.find((s) => s.carKey === 'F1').isMyLeader, true);
  assert.equal(summary.find((s) => s.carKey === 'GTR').bestTime, null);
  assert.equal(summary.find((s) => s.carKey === 'GTR').entryCount, 0);

  // Personal stats per car
  const f1Stats = getPersonalCourseStats(entries, 'F1', 'uid_takumi');
  assert.equal(f1Stats.bestTime, 11.05);
  assert.equal(formatTime(f1Stats.bestTime), '00:11.05');
  assert.ok(CAR_META.ZXRR);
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
