import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE_ORDER, getCourse } from '../track.js';
import {
  formatTime,
  sanitizeGhost,
  createEmptyLeaderboardStore,
  normalizeLeaderboardStore,
  recordTimeAttackEntry,
  queryLeaderboard,
  getCarClassSummary,
  getPersonalCourseStats,
  clearCoursePlayerEntries,
  computeGhostDelta,
  clampStartBarricadePos
} from '../leaderboard.js';

const CAR_ORDER = ['AE86', 'RX7', 'GTR', 'F1', 'ZXRR'];

test('all 6 courses build cleanly with valid geometry and no folds', () => {
  assert.equal(COURSE_ORDER.length, 6);
  for (const id of COURSE_ORDER) {
    const course = getCourse(id);
    assert.ok(course.nodes.length > 100, `${id} should have > 100 nodes`);
    assert.ok(course.finishS > course.startS, `${id} finishS > startS`);
    assert.equal(course.nodes[course.startNodeIdx - 5].marker, 'START_BARRICADE');
    assert.equal(course.nodes[course.finishNodeIdx].marker, 'FINISH_GANTRY');
    for (const n of course.nodes) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.s));
      const ak = Math.abs(n.kappa);
      if (ak > 0) {
        assert.ok(1 / ak >= n.halfWidth + 24, `${id} node ${n.id} radius should exceed shoulder width`);
      }
    }
  }
});

test('leaderboard stores, ranks, and filters scores across different cars in Time-Attack', () => {
  const store = createEmptyLeaderboardStore();

  const r1 = recordTimeAttackEntry(store, {
    courseId: 'AKINA',
    carKey: 'AE86',
    time: 16.90,
    driftScore: 11200,
    weather: 'DRY'
  });
  assert.equal(r1.isNewCarBestTime, true);
  assert.equal(r1.isNewCourseBestTime, true);

  const r2 = recordTimeAttackEntry(store, {
    courseId: 'AKINA',
    carKey: 'F1',
    time: 10.85,
    driftScore: 4100,
    weather: 'DRY'
  });
  assert.equal(r2.isNewCarBestTime, true);
  assert.equal(r2.isNewCourseBestTime, true);
  assert.equal(r2.overallRank, 1);

  const r3 = recordTimeAttackEntry(store, {
    courseId: 'AKINA',
    carKey: 'RX7',
    time: 17.50,
    driftScore: 15800,
    weather: 'RAIN'
  });
  assert.equal(r3.isNewCarBestTime, true);
  assert.equal(r3.isNewCourseBestTime, false);

  // Slower AE86 run should not steal AE86 PB badge
  const r4 = recordTimeAttackEntry(store, {
    courseId: 'AKINA',
    carKey: 'AE86',
    time: 18.40,
    driftScore: 7000,
    weather: 'DRY'
  });
  assert.equal(r4.isNewCarBestTime, false);

  // Player-only time sort: F1 -> AE86 (16.90) -> RX7 (17.50) -> AE86 (18.40)
  const playerByTime = queryLeaderboard(store, { courseId: 'AKINA', carFilter: 'ALL', sortBy: 'TIME', scope: 'PLAYER' });
  assert.deepEqual(playerByTime.map((r) => r.carKey), ['F1', 'AE86', 'RX7', 'AE86']);
  assert.equal(playerByTime[1].isCarPB, true);
  assert.equal(playerByTime[3].isCarPB, false);

  // Player-only drift sort: RX7 (15800) -> AE86 (11200) -> AE86 (7000) -> F1 (4100)
  const playerByDrift = queryLeaderboard(store, { courseId: 'AKINA', carFilter: 'ALL', sortBy: 'DRIFT', scope: 'PLAYER' });
  assert.equal(playerByDrift[0].carKey, 'RX7');
  assert.equal(playerByDrift[0].driftScore, 15800);

  // Car filter isolates AE86 runs (2 player + 1 rival)
  const ae86All = queryLeaderboard(store, { courseId: 'AKINA', carFilter: 'AE86', sortBy: 'TIME', scope: 'ALL' });
  assert.equal(ae86All.length, 3);
  assert.ok(ae86All.every((r) => r.carKey === 'AE86'));
  assert.equal(ae86All[0].time, 16.90);

  // Car class summary reflects per-car personal bests and rival comparisons
  const summary = getCarClassSummary(store, 'AKINA', CAR_ORDER);
  const f1Sum = summary.find((s) => s.carKey === 'F1');
  const ae86Sum = summary.find((s) => s.carKey === 'AE86');
  const gtrSum = summary.find((s) => s.carKey === 'GTR');
  assert.equal(f1Sum.beatsRival, true);
  assert.equal(ae86Sum.runCount, 2);
  assert.equal(ae86Sum.beatsRival, true);
  assert.equal(gtrSum.bestTime, null);
  assert.equal(gtrSum.runCount, 0);

  // Clear AKINA does not erase SPA
  recordTimeAttackEntry(store, { courseId: 'SPA', carKey: 'ZXRR', time: 23.10, driftScore: 5200, weather: 'DRY' });
  clearCoursePlayerEntries(store, 'AKINA');
  assert.equal(getPersonalCourseStats(store, 'AKINA').runCount, 0);
  assert.equal(getPersonalCourseStats(store, 'SPA', 'ZXRR').bestTime, 23.10);
});

test('corrupted localStorage payloads are sanitized safely', () => {
  const normalized = normalizeLeaderboardStore({
    courses: {
      AKINA: [
        null,
        { carKey: 'INVALID', time: 12 },
        { carKey: 'AE86', time: -5, driftScore: 100 },
        { carKey: 'GTR', time: 15.25, driftScore: 'not-a-number', weather: 'SNOW' }
      ]
    }
  });
  assert.equal(normalized.courses.AKINA.length, 1);
  assert.equal(normalized.courses.AKINA[0].carKey, 'GTR');
  assert.equal(normalized.courses.AKINA[0].driftScore, 0);
  assert.equal(normalized.courses.AKINA[0].weather, 'DRY');

  assert.equal(sanitizeGhost('corrupt'), null);
  assert.equal(sanitizeGhost([[NaN, 1, 2]]), null);
  assert.deepEqual(sanitizeGhost([[10, 20, 0.5, 1, 100]]), [[10, 20, 0.5, 1, 100]]);
  assert.equal(formatTime(null), '--:--.--');
  assert.equal(formatTime(72.345), '01:12.34');
});

test('computeGhostDelta remains accurate after ghost crosses finish line', () => {
  const ghost = [
    [0, 0, -1.57, 0, 0],
    [0, -500, -1.57, 0, 500],
    [0, -1000, -1.57, 0, 1000]
  ];
  // Mid-run: player ahead of ghost -> negative delta
  const ahead = computeGhostDelta({
    ghost,
    ghostBestTime: 10.0,
    tickCount: 2, // gIdx = 1 -> ghost at s=500
    runTime: 5.0,
    carS: 750,
    carSpeed: 500,
    finishS: 1000,
    ghostStride: 2
  });
  assert.equal(ahead, -0.5);

  // Post-ghost-finish: ghost finished at 10.0s, player at 15.0s with 250px left at 500px/s -> +5.5s behind
  const postFinish = computeGhostDelta({
    ghost,
    ghostBestTime: 10.0,
    tickCount: 1800, // well past ghost.length
    runTime: 15.0,
    carS: 750,
    carSpeed: 500,
    finishS: 1000,
    ghostStride: 2
  });
  assert.equal(postFinish, 5.5);
});

test('clampStartBarricadePos stops reverse cleanly without oscillating backward', () => {
  const course = getCourse('AKINA');
  const barNode = course.nodes[course.startNodeIdx - 4];
  const carState = {
    x: barNode.x,
    y: barNode.y + 40,
    vx: 0,
    vy: 120, // moving backward (+Y when track points -Y)
    s: barNode.s - 30,
    latOffset: 300, // outside road width
    nearestArrayIdx: course.startNodeIdx - 5
  };

  const clamped = clampStartBarricadePos(carState, course.nodes, course.startNodeIdx, 11);
  assert.equal(clamped, true);
  assert.equal(carState.s, barNode.s);
  assert.ok(Math.abs(carState.latOffset) <= barNode.halfWidth - 11);
  // Backward velocity component along -trackTangent must be zeroed
  const forwardVel = carState.vx * barNode.tx + carState.vy * barNode.ty;
  assert.ok(forwardVel >= -1e-6);

  // Calling again at the clamped position should NOT trigger again
  const second = clampStartBarricadePos(carState, course.nodes, course.startNodeIdx, 11);
  assert.equal(second, false);
});
