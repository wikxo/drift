(function () {
  'use strict';

  const {
    SECTOR_POOL,
    TougeAudio,
    TrackBuilder,
    buildFixedTimeAttackTrack
  } = window.TougeCore;

  const FIXED_DT = 1 / 60;
  const MODE_TA = 'TIME_ATTACK';
  const MODE_UNLIM = 'UNLIMITED';
  const MULT_THRESHOLDS = [0, 550, 1600, 3200, 5400];

  const STORAGE_KEYS = {
    TA_BEST_TIME: 'touge_ta_best_time_v1',
    TA_BEST_SCORE: 'touge_ta_best_score_v1',
    TA_GHOST: 'touge_ta_ghost_v1',
    UNLIM_HIGH_SCORE: 'touge_unlim_high_score_v1',
    UNLIM_MAX_SECTORS: 'touge_unlim_max_sectors_v1'
  };

  function loadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw !== null ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  function formatTime(sec) {
    if (sec === null || sec === undefined || !isFinite(sec)) return '--:--.--';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const cs = Math.floor((sec - Math.floor(sec)) * 100);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  function lerpAngle(a, b, t) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  // ==========================================================================
  // CANVAS, AUDIO & DOM REFERENCES
  // ==========================================================================
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const miniCanvas = document.getElementById('minimapCanvas');
  const miniCtx = miniCanvas.getContext('2d');
  const audio = new TougeAudio();

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // Build RPM LED bar
  const rpmStripEl = document.getElementById('rpmStrip');
  const rpmLeds = [];
  for (let i = 0; i < 14; i++) {
    const d = document.createElement('div');
    d.className = 'rpm-led';
    rpmStripEl.appendChild(d);
    rpmLeds.push(d);
  }

  const dom = {
    telemetryCard: document.getElementById('telemetryCard'),
    hudModeName: document.getElementById('hudModeName'),
    lblPrimary: document.getElementById('lblPrimary'),
    valPrimary: document.getElementById('valPrimary'),
    lblSecondary: document.getElementById('lblSecondary'),
    valSecondary: document.getElementById('valSecondary'),
    lblTertiary: document.getElementById('lblTertiary'),
    valTertiary: document.getElementById('valTertiary'),
    driftPanel: document.getElementById('driftPanel'),
    driftStatusLbl: document.getElementById('driftStatusLbl'),
    multVal: document.getElementById('multVal'),
    activeDriftVal: document.getElementById('activeDriftVal'),
    multProgressFill: document.getElementById('multProgressFill'),
    comboTimerFill: document.getElementById('comboTimerFill'),
    minimapTitle: document.getElementById('minimapTitle'),
    minimapSub: document.getElementById('minimapSub'),
    bannerToast: document.getElementById('bannerToast'),
    toastSub: document.getElementById('toastSub'),
    toastMain: document.getElementById('toastMain'),
    btnMute: document.getElementById('btnMute'),
    btnMenu: document.getElementById('btnMenu'),
    gearVal: document.getElementById('gearVal'),
    speedVal: document.getElementById('speedVal'),
    overlay: document.getElementById('overlay'),
    ovKicker: document.getElementById('ovKicker'),
    ovTitle: document.getElementById('ovTitle'),
    ovDesc: document.getElementById('ovDesc'),
    resultBanner: document.getElementById('resultBanner'),
    resHeadline: document.getElementById('resHeadline'),
    resDetails: document.getElementById('resDetails'),
    cardTimeAttack: document.getElementById('cardTimeAttack'),
    cardUnlimited: document.getElementById('cardUnlimited'),
    ovBestTime: document.getElementById('ovBestTime'),
    ovBestTaScore: document.getElementById('ovBestTaScore'),
    ovHighScore: document.getElementById('ovHighScore'),
    ovMaxSectors: document.getElementById('ovMaxSectors'),
    btnStartRun: document.getElementById('btnStartRun')
  };

  // ==========================================================================
  // STATE, RECORDS & TRACK BUFFERS
  // ==========================================================================
  const records = {
    taBestTime: loadStorage(STORAGE_KEYS.TA_BEST_TIME, null),
    taBestScore: loadStorage(STORAGE_KEYS.TA_BEST_SCORE, 0),
    taGhost: loadStorage(STORAGE_KEYS.TA_GHOST, null),
    unlimHighScore: loadStorage(STORAGE_KEYS.UNLIM_HIGH_SCORE, 0),
    unlimMaxSectors: loadStorage(STORAGE_KEYS.UNLIM_MAX_SECTORS, 0)
  };

  let gameMode = MODE_TA;
  let overlayOpen = true;
  let runFinished = false;
  let runCrashed = false;
  let runStarted = false;
  let tickCount = 0;
  let runTime = 0;

  const fixedTrack = buildFixedTimeAttackTrack();
  const unlimBuilder = new TrackBuilder();
  let activeNodes = fixedTrack.nodes;
  let unlimNextSectorId = 1;
  let unlimBag = [];

  // Precompute Mode A minimap bounding box
  const taBounds = (function () {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of fixedTrack.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    return { minX, maxX, minY, maxY };
  })();

  const MAX_SKIDS = 2600;
  let skidMarks = [];
  let skidWriteIdx = 0;
  let smokeParticles = [];
  let sparkParticles = [];
  let floatingPopups = [];
  let currentGhostRec = [];

  const keys = { up: false, down: false, left: false, right: false, handbrake: false };

  const car = {
    x: 0, y: 0, prevX: 0, prevY: 0,
    vx: 0, vy: 0,
    angle: 0, prevAngle: 0,
    angVel: 0, steer: 0, bodyRoll: 0,
    vForward: 0, vLat: 0, speed: 0, slipAngle: 0,
    isDrifting: false, braking: false, handbraking: false,
    rpmNorm: 0.2, gear: 1,
    nearestArrayIdx: 10, s: 0, prevS: 0, latOffset: 0,
    prevRearL: null, prevRearR: null, wallCooldown: 0
  };

  const scoreState = {
    totalScore: 0,
    activeRaw: 0,
    multiplier: 1,
    comboTimer: 0,
    maxComboTime: 1.55,
    sectorsCleared: 0,
    startS: 0,
    distanceMeters: 0
  };

  const cam = { x: 0, y: 0, zoom: 1.0, shake: 0, radarAngle: Math.PI * 0.5 };

  // ==========================================================================
  // UNLIMITED STREAMING & SPLINE PROJECTION
  // ==========================================================================
  function drawFromSectorBag() {
    if (unlimBag.length === 0) {
      unlimBag = [...SECTOR_POOL];
      for (let i = unlimBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [unlimBag[i], unlimBag[j]] = [unlimBag[j], unlimBag[i]];
      }
    }
    return unlimBag.pop();
  }

  function streamUnlimitedSectors() {
    while (unlimBuilder.nodes.length - car.nearestArrayIdx < 420) {
      const secId = unlimNextSectorId++;
      const tier = Math.floor((secId - 1) / 5);
      const targetHW = Math.max(74, 108 - tier * 6);
      const sharpness = Math.min(1.36, 1.0 + tier * 0.07);
      unlimBuilder.appendModularSector(drawFromSectorBag(), secId, targetHW, sharpness);
    }

    if (car.nearestArrayIdx > 180) {
      const pruneCount = car.nearestArrayIdx - 120;
      unlimBuilder.nodes.splice(0, pruneCount);
      car.nearestArrayIdx -= pruneCount;
    }
  }

  function findClosestTrackProjection(px, py, hintIdx) {
    const nodes = activeNodes;
    const searchStart = Math.max(0, hintIdx - 18);
    const searchEnd = Math.min(nodes.length - 2, hintIdx + 24);

    let bestIdx = searchStart;
    let bestDistSq = Infinity;
    let bestT = 0;

    for (let i = searchStart; i <= searchEnd; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const abLenSq = abx * abx + aby * aby || 1;
      const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (py - a.y) * aby) / abLenSq));
      const cx = a.x + abx * t;
      const cy = a.y + aby * t;
      const dSq = (px - cx) ** 2 + (py - cy) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
        bestT = t;
      }
    }

    const n0 = nodes[bestIdx];
    const n1 = nodes[bestIdx + 1];
    const cx = n0.x + (n1.x - n0.x) * bestT;
    const cy = n0.y + (n1.y - n0.y) * bestT;
    const trackAngle = lerpAngle(n0.angle, n1.angle, bestT);
    const nx = -Math.sin(trackAngle);
    const ny = Math.cos(trackAngle);

    return {
      arrayIdx: bestIdx,
      s: n0.s + (n1.s - n0.s) * bestT,
      cx, cy,
      trackAngle,
      nx, ny,
      latOffset: (px - cx) * nx + (py - cy) * ny,
      halfWidth: n0.halfWidth + (n1.halfWidth - n0.halfWidth) * bestT,
      sectorId: n0.sectorId,
      sectorName: n0.sectorName
    };
  }

  // ==========================================================================
  // HUD, OVERLAYS & MODE SWITCHING
  // ==========================================================================
  let toastTimer = null;
  function showBannerToast(sub, main, ms = 2000) {
    dom.toastSub.textContent = sub;
    dom.toastMain.textContent = main;
    dom.bannerToast.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.bannerToast.classList.remove('visible'), ms);
  }

  function addPopup(x, y, text, color = '#ff9e2c') {
    floatingPopups.push({ x, y, text, color, life: 0.95, maxLife: 0.95 });
  }

  function refreshOverlayRecords() {
    dom.ovBestTime.textContent = formatTime(records.taBestTime);
    dom.ovBestTaScore.textContent = records.taBestScore.toLocaleString();
    dom.ovHighScore.textContent = records.unlimHighScore.toLocaleString();
    dom.ovMaxSectors.textContent = records.unlimMaxSectors;

    const isTA = gameMode === MODE_TA;
    dom.cardTimeAttack.classList.toggle('selected-ta', isTA);
    dom.cardUnlimited.classList.toggle('selected-unlim', !isTA);
    dom.btnStartRun.classList.toggle('cyan-btn', !isTA);
  }

  function updateHudStaticMode() {
    const isTA = gameMode === MODE_TA;
    dom.hudModeName.textContent = isTA ? 'MODE A // TIME-ATTACK' : 'MODE B // UNLIMITED TOUGE';
    dom.hudModeName.classList.toggle('unlimited', !isTA);
    dom.telemetryCard.classList.toggle('unlimited-border', !isTA);

    dom.lblPrimary.textContent = isTA ? 'RUN TIME' : 'SECTORS';
    dom.valPrimary.className = isTA ? 'stat-val highlight' : 'stat-val cyan';
    dom.lblSecondary.textContent = isTA ? 'BEST TIME' : 'HIGH SCORE';
    dom.valSecondary.textContent = isTA ? formatTime(records.taBestTime) : records.unlimHighScore.toLocaleString();
    dom.lblTertiary.textContent = isTA ? 'DRIFT SCORE' : 'SCORE';

    dom.minimapTitle.textContent = isTA ? 'MT. AKINA PASS' : 'TOUGE RADAR';
    dom.minimapSub.textContent = isTA ? (records.taGhost ? 'GHOST ON' : 'NO GHOST') : 'AHEAD 3X';
    refreshOverlayRecords();
  }

  function setMode(newMode, launchImmediately = false) {
    gameMode = newMode;
    dom.resultBanner.classList.remove('visible', 'crash');
    resetRun();
    if (launchImmediately) {
      overlayOpen = false;
      dom.overlay.classList.add('hidden');
      showBannerToast(
        gameMode === MODE_TA ? 'MODE A // MT. AKINA' : 'MODE B // SUDDEN-DEATH',
        'HOLD GAS TO LAUNCH',
        1800
      );
    }
  }

  function openPauseMenu(kicker = 'PAUSED // SELECT DISCIPLINE', title = 'MIDNIGHT TOUGE') {
    overlayOpen = true;
    dom.ovKicker.textContent = kicker;
    dom.ovTitle.textContent = title;
    dom.btnStartRun.textContent = (runFinished || runCrashed || !runStarted)
      ? 'LAUNCH RUN [ENTER]'
      : 'RESUME / LAUNCH [ENTER]';
    refreshOverlayRecords();
    dom.overlay.classList.remove('hidden');
  }

  function completeTimeAttackRun(exactTime) {
    runFinished = true;
    let isNewBest = false;
    if (records.taBestTime === null || exactTime < records.taBestTime) {
      records.taBestTime = exactTime;
      records.taGhost = currentGhostRec;
      saveStorage(STORAGE_KEYS.TA_BEST_TIME, exactTime);
      saveStorage(STORAGE_KEYS.TA_GHOST, currentGhostRec);
      isNewBest = true;
    }
    if (scoreState.totalScore > records.taBestScore) {
      records.taBestScore = scoreState.totalScore;
      saveStorage(STORAGE_KEYS.TA_BEST_SCORE, records.taBestScore);
    }

    dom.resultBanner.className = 'result-banner visible';
    dom.resHeadline.textContent = isNewBest ? 'NEW COURSE RECORD & GHOST SAVED!' : 'MT. AKINA FINISH GATE CROSSED!';
    dom.resDetails.textContent = `Finish Time: ${formatTime(exactTime)}  |  Best: ${formatTime(records.taBestTime)}  |  Drift Score: ${scoreState.totalScore.toLocaleString()}`;
    openPauseMenu('RUN COMPLETE // TELEMETRY', isNewBest ? 'NEW RECORD!' : 'FINISH!');
  }

  function triggerUnlimitedCrash() {
    runCrashed = true;
    const cleared = Math.max(0, scoreState.sectorsCleared - 1);
    let isNewHigh = false;

    if (scoreState.totalScore > records.unlimHighScore) {
      records.unlimHighScore = scoreState.totalScore;
      saveStorage(STORAGE_KEYS.UNLIM_HIGH_SCORE, records.unlimHighScore);
      isNewHigh = true;
    }
    if (cleared > records.unlimMaxSectors) {
      records.unlimMaxSectors = cleared;
      saveStorage(STORAGE_KEYS.UNLIM_MAX_SECTORS, records.unlimMaxSectors);
    }

    dom.resultBanner.className = 'result-banner crash visible';
    dom.resHeadline.textContent = isNewHigh ? 'GUARDRAIL IMPACT // NEW HIGH SCORE!' : 'SUDDEN-DEATH // GUARDRAIL CRASH!';
    dom.resDetails.textContent = `Total Score: ${scoreState.totalScore.toLocaleString()}  |  Sectors Cleared: ${cleared}  |  Distance: ${(scoreState.distanceMeters / 1000).toFixed(2)} km`;
    setTimeout(() => {
      if (runCrashed) openPauseMenu('SUDDEN DEATH // RUN TERMINATED', 'TOUGE CRASH');
    }, 650);
  }

  function resetRun() {
    runFinished = false;
    runCrashed = false;
    runStarted = false;
    tickCount = 0;
    runTime = 0;

    skidMarks = [];
    skidWriteIdx = 0;
    smokeParticles = [];
    sparkParticles = [];
    floatingPopups = [];
    currentGhostRec = [];

    if (gameMode === MODE_TA) {
      activeNodes = fixedTrack.nodes;
      car.nearestArrayIdx = fixedTrack.startNodeIdx;
    } else {
      unlimBuilder.reset(108);
      unlimNextSectorId = 1;
      unlimBag = [];
      unlimBuilder.appendSegment(420, 0, 0, 'LAUNCH CHUTE', 108, true);
      activeNodes = unlimBuilder.nodes;
      car.nearestArrayIdx = 10;
      streamUnlimitedSectors();
    }

    const spawn = activeNodes[car.nearestArrayIdx];
    car.x = car.prevX = spawn.x;
    car.y = car.prevY = spawn.y;
    car.angle = car.prevAngle = spawn.angle;
    car.vx = car.vy = car.angVel = car.steer = car.bodyRoll = 0;
    car.vForward = car.vLat = car.speed = car.slipAngle = 0;
    car.isDrifting = car.braking = car.handbraking = false;
    car.rpmNorm = 0.18;
    car.gear = 1;
    car.s = car.prevS = spawn.s;
    car.latOffset = 0;
    car.prevRearL = car.prevRearR = null;
    car.wallCooldown = 0;

    scoreState.totalScore = 0;
    scoreState.activeRaw = 0;
    scoreState.multiplier = 1;
    scoreState.comboTimer = 0;
    scoreState.sectorsCleared = 0;
    scoreState.startS = spawn.s;
    scoreState.distanceMeters = 0;

    cam.x = car.x + Math.cos(car.angle) * 70;
    cam.y = car.y + Math.sin(car.angle) * 70;
    cam.zoom = 1.02;
    cam.shake = 0;
    cam.radarAngle = spawn.angle;

    updateHudStaticMode();
  }

  // ==========================================================================
  // CORE DRIVING, SLIP-ANGLE & COLLISION PHYSICS (60Hz FIXED STEP)
  // ==========================================================================
  function addSkidSegment(x1, y1, x2, y2, alpha) {
    const seg = { x1, y1, x2, y2, alpha };
    if (skidMarks.length < MAX_SKIDS) {
      skidMarks.push(seg);
    } else {
      skidMarks[skidWriteIdx] = seg;
      skidWriteIdx = (skidWriteIdx + 1) % MAX_SKIDS;
    }
  }

  function bankActiveDrift() {
    if (scoreState.activeRaw >= 30) {
      const gained = Math.round(scoreState.activeRaw * scoreState.multiplier);
      scoreState.totalScore += gained;
      audio.playBankChime(scoreState.multiplier);
      addPopup(car.x, car.y - 28, `BANKED +${gained.toLocaleString()}`, '#00f0ff');
    }
    scoreState.activeRaw = 0;
    scoreState.multiplier = 1;
    scoreState.comboTimer = 0;
  }

  function failActiveDrift(msg = 'COMBO LOST!') {
    if (scoreState.activeRaw >= 50) addPopup(car.x, car.y - 28, msg, '#ff2e55');
    scoreState.activeRaw = 0;
    scoreState.multiplier = 1;
    scoreState.comboTimer = 0;
  }

  function spawnSparks(x, y, nx, ny, count = 16) {
    for (let i = 0; i < count; i++) {
      const ang = Math.atan2(-ny, -nx) + (Math.random() - 0.5) * 2.4;
      const spd = 110 + Math.random() * 270;
      sparkParticles.push({
        x, y,
        vx: car.vx * 0.35 + Math.cos(ang) * spd,
        vy: car.vy * 0.35 + Math.sin(ang) * spd,
        life: 0.24 + Math.random() * 0.28,
        maxLife: 0.52
      });
    }
  }

  function stepParticles(dt) {
    for (let i = smokeParticles.length - 1; i >= 0; i--) {
      const p = smokeParticles[i];
      p.life -= dt;
      if (p.life <= 0) smokeParticles.splice(i, 1);
      else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.grow * dt;
      }
    }
    for (let i = sparkParticles.length - 1; i >= 0; i--) {
      const p = sparkParticles[i];
      p.life -= dt;
      if (p.life <= 0) sparkParticles.splice(i, 1);
      else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
      }
    }
    for (let i = floatingPopups.length - 1; i >= 0; i--) {
      const p = floatingPopups[i];
      p.life -= dt;
      p.y -= 26 * dt;
      if (p.life <= 0) floatingPopups.splice(i, 1);
    }
  }

  function stepPhysics(dt) {
    if (cam.shake > 0) cam.shake = Math.max(0, cam.shake - 34 * dt);

    if (overlayOpen || runFinished || runCrashed) {
      stepParticles(dt);
      audio.update(0.15, 0, 0, false);
      return;
    }

    car.prevX = car.x;
    car.prevY = car.y;
    car.prevAngle = car.angle;
    car.prevS = car.s;

    const throttleInput = keys.up ? 1 : 0;
    const brakeInput = keys.down ? 1 : 0;
    const steerTarget = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const handbrake = keys.handbrake;

    if (!runStarted && (throttleInput > 0 || brakeInput > 0)) {
      runStarted = true;
    }

    const steerRate = steerTarget !== 0 ? 9.5 : 11.5;
    car.steer += (steerTarget - car.steer) * Math.min(1, steerRate * dt);

    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    const rx = -fy;
    const ry = fx;

    let vForward = car.vx * fx + car.vy * fy;
    let vLat = car.vx * rx + car.vy * ry;
    const speed = Math.hypot(car.vx, car.vy);

    // Forward acceleration & braking
    const maxSpeed = 760;
    let accelF = 0;
    car.braking = false;
    car.handbraking = handbrake;

    if (throttleInput > 0) {
      const curve = 1.0 - Math.max(0, vForward / maxSpeed) * 0.58;
      accelF += 595 * curve;
    }
    if (brakeInput > 0) {
      if (vForward > 18) {
        accelF -= 750;
        car.braking = true;
      } else {
        accelF -= 290;
      }
    }
    if (handbrake) {
      accelF -= Math.sign(vForward) * Math.min(Math.abs(vForward) * 3, 220);
      car.braking = true;
    }

    const drag = vForward * 0.34 + vForward * Math.abs(vForward) * 0.00038;
    vForward = Math.max(-210, Math.min(810, vForward + (accelF - drag) * dt));

    const slipAngle = speed > 28 ? Math.atan2(vLat, Math.abs(vForward) + 12) : 0;
    const absSlip = Math.abs(slipAngle);

    // Weight transfer, handbrake yaw initiation & counter-steering assist
    const speedTurnFactor = Math.min(1, Math.abs(vForward) / 135);
    const revSign = vForward >= -10 ? 1 : -1;

    let turnAuthority = 2.95;
    if (car.braking && vForward > 80) turnAuthority *= 1.16;
    if (handbrake && vForward > 90) turnAuthority *= 1.48;

    const isCounterSteering = (car.steer * vLat > 18) && absSlip > 0.16;
    if (isCounterSteering) turnAuthority *= 1.24;

    let oversteerTorque = 0;
    if (handbrake && Math.abs(car.steer) > 0.1 && speed > 120) {
      oversteerTorque = car.steer * 1.45;
    } else if (!isCounterSteering && absSlip > 0.18 && throttleInput > 0) {
      oversteerTorque = -Math.sign(vLat) * Math.min(0.55, absSlip * 0.45);
    }

    let assistTorque = 0;
    if (absSlip > 0.22 && speed > 90) {
      const caster = absSlip > 0.95 ? 3.2 : (isCounterSteering ? 1.45 : 0.72);
      assistTorque = Math.sin(slipAngle) * caster;
    }

    const targetAngVel = (car.steer * turnAuthority * speedTurnFactor * revSign) + oversteerTorque + assistTorque;
    const angResp = handbrake ? 13.0 : (isCounterSteering ? 15.0 : 10.5);
    car.angVel += (targetAngVel - car.angVel) * Math.min(1, angResp * dt);

    // Lateral tire grip (high grip straight, controllable sliding friction sideways)
    let latGrip = 1120;
    if (handbrake) {
      latGrip = 250;
    } else if (absSlip > 0.17) {
      const slideBlend = Math.min(1, (absSlip - 0.17) / 0.42);
      latGrip = 1040 - slideBlend * 390 - (throttleInput > 0 ? 55 : 0);
    }

    const maxLatStep = latGrip * dt;
    vLat = Math.abs(vLat) <= maxLatStep ? 0 : vLat - Math.sign(vLat) * maxLatStep;
    vLat *= (1 - 0.45 * dt);

    const worldVx = vForward * fx + vLat * rx;
    const worldVy = vForward * fy + vLat * ry;

    car.angle += car.angVel * dt;

    const nfx = Math.cos(car.angle);
    const nfy = Math.sin(car.angle);
    const nrx = -nfy;
    const nry = nfx;

    const newVF = worldVx * nfx + worldVy * nfy;
    let newVL = worldVx * nrx + worldVy * nry;
    newVL = Math.abs(newVL) <= maxLatStep * 0.85 ? 0 : newVL - Math.sign(newVL) * maxLatStep * 0.85;

    car.vx = newVF * nfx + newVL * nrx;
    car.vy = newVF * nfy + newVL * nry;
    car.x += car.vx * dt;
    car.y += car.vy * dt;

    car.vForward = newVF;
    car.vLat = newVL;
    car.speed = Math.hypot(car.vx, car.vy);
    car.slipAngle = car.speed > 28 ? Math.atan2(car.vLat, Math.abs(car.vForward) + 12) : 0;

    // 2.5D Suspension Body Roll
    const targetRoll = Math.max(-1, Math.min(1, (car.vLat * 0.0032) - (car.angVel * 0.16)));
    car.bodyRoll += (targetRoll - car.bodyRoll) * Math.min(1, 10 * dt);

    // 5-Speed Close-Ratio Gearbox & RPM
    const absSpd = Math.abs(car.vForward);
    if (car.vForward < -15) {
      car.gear = 'R';
      car.rpmNorm = Math.min(0.92, 0.25 + (absSpd / 200) * 0.7);
    } else {
      const tops = [165, 300, 445, 595, 770];
      let g = 1;
      for (let i = 0; i < tops.length; i++) {
        if (absSpd > tops[i] * 0.90 && i < 4) g = i + 2;
      }
      car.gear = g;
      const gMin = g === 1 ? 0 : tops[g - 2] * 0.62;
      let rpm = 0.22 + ((absSpd - gMin) / (tops[g - 1] - gMin)) * 0.74;
      if (Math.abs(car.slipAngle) > 0.24 && throttleInput > 0) rpm += 0.12;
      car.rpmNorm = Math.max(0.18, Math.min(0.99, rpm));
    }

    // Spline Projection & Guardrail OBB Collision
    if (car.wallCooldown > 0) car.wallCooldown -= dt;
    const proj = findClosestTrackProjection(car.x, car.y, car.nearestArrayIdx);
    car.nearestArrayIdx = proj.arrayIdx;
    car.s = proj.s;
    car.latOffset = proj.latOffset;

    if (car.s < activeNodes[3].s) {
      const nStart = activeNodes[4];
      car.x = nStart.x;
      car.y = nStart.y;
      car.vx = car.vy = 0;
    }

    const relAng = car.angle - proj.trackAngle;
    const latExtent = 22 * Math.abs(Math.sin(relAng)) + 11 * Math.abs(Math.cos(relAng));
    let hitSide = 0;
    let pen = 0;
    if (proj.latOffset + latExtent > proj.halfWidth) {
      hitSide = 1;
      pen = (proj.latOffset + latExtent) - proj.halfWidth;
    } else if (proj.latOffset - latExtent < -proj.halfWidth) {
      hitSide = -1;
      pen = (-proj.halfWidth) - (proj.latOffset - latExtent);
    }

    if (hitSide !== 0) {
      const cx = car.x + proj.nx * hitSide * (latExtent - 2);
      const cy = car.y + proj.ny * hitSide * (latExtent - 2);

      if (gameMode === MODE_UNLIM && pen > 1.8) {
        spawnSparks(cx, cy, proj.nx * hitSide, proj.ny * hitSide, 34);
        audio.playCrash(1.3);
        cam.shake = 18;
        failActiveDrift('CRASHED!');
        triggerUnlimitedCrash();
        return;
      } else {
        car.x -= proj.nx * hitSide * pen;
        car.y -= proj.ny * hitSide * pen;
        const vNorm = car.vx * (proj.nx * hitSide) + car.vy * (proj.ny * hitSide);
        if (vNorm > 0) {
          car.vx -= (proj.nx * hitSide) * vNorm * 1.28;
          car.vy -= (proj.ny * hitSide) * vNorm * 1.28;
          const impact = Math.min(1, vNorm / 240);
          const damp = 0.94 - impact * 0.18;
          car.vx *= damp;
          car.vy *= damp;
          car.angle = lerpAngle(car.angle, proj.trackAngle, 0.22);
          car.angVel *= 0.4;

          if (vNorm > 35 && car.wallCooldown <= 0) {
            spawnSparks(cx, cy, proj.nx * hitSide, proj.ny * hitSide, 16);
            audio.playCrash(impact);
            cam.shake = Math.max(cam.shake, 5 + impact * 9);
            failActiveDrift('GUARDRAIL HIT!');
            car.wallCooldown = 0.14;
          }
        }
      }
    }

    // Skid Marks & Tire Smoke
    const absSlipNow = Math.abs(car.slipAngle);
    const driftingNow = (car.speed > 135 && absSlipNow > 0.20) || (handbrake && car.speed > 115 && absSlipNow > 0.11);
    car.isDrifting = driftingNow;

    const rlx = car.x - nfx * 16 - nrx * 8.5;
    const rly = car.y - nfy * 16 - nry * 8.5;
    const rrx = car.x - nfx * 16 + nrx * 8.5;
    const rry = car.y - nfy * 16 + nry * 8.5;

    if (driftingNow && car.prevRearL) {
      const alpha = Math.min(0.68, 0.20 + absSlipNow * 0.55 + (handbrake ? 0.15 : 0));
      addSkidSegment(car.prevRearL.x, car.prevRearL.y, rlx, rly, alpha);
      addSkidSegment(car.prevRearR.x, car.prevRearR.y, rrx, rry, alpha);

      if (tickCount % 2 === 0) {
        for (const [sx, sy] of [[rlx, rly], [rrx, rry]]) {
          smokeParticles.push({
            x: sx + (Math.random() - 0.5) * 4,
            y: sy + (Math.random() - 0.5) * 4,
            vx: -car.vx * 0.08 + (Math.random() - 0.5) * 26,
            vy: -car.vy * 0.08 + (Math.random() - 0.5) * 26,
            r: 4 + Math.random() * 3,
            grow: 18 + absSlipNow * 18,
            alpha: Math.min(0.42, 0.16 + absSlipNow * 0.28),
            life: 0.46 + Math.random() * 0.22,
            maxLife: 0.68
          });
        }
      }
    }
    car.prevRearL = { x: rlx, y: rly };
    car.prevRearR = { x: rrx, y: rry };

    // Drift Scoring & Combo Multiplier
    if (runStarted) {
      if (driftingNow && car.vForward > 70) {
        const wallClearance = proj.halfWidth - (Math.abs(proj.latOffset) + latExtent);
        const proxBonus = wallClearance < 24 ? 1.35 : 1.0;
        scoreState.activeRaw += (absSlipNow * 290 + (car.speed / 700) * 210) * proxBonus * dt;
        scoreState.comboTimer = scoreState.maxComboTime;

        let newMult = 1;
        for (let m = 4; m >= 1; m--) {
          if (scoreState.activeRaw >= MULT_THRESHOLDS[m]) {
            newMult = m + 1;
            break;
          }
        }
        if (newMult > scoreState.multiplier) {
          scoreState.multiplier = newMult;
          addPopup(car.x, car.y - 26, `${newMult}x MULTIPLIER!`, '#ff9e2c');
        }
      } else if (scoreState.comboTimer > 0) {
        scoreState.comboTimer -= dt;
        if (scoreState.comboTimer <= 0) bankActiveDrift();
      }

      // Tick Progression & Ghost Recording
      tickCount++;
      runTime = tickCount * FIXED_DT;
      scoreState.distanceMeters = Math.max(scoreState.distanceMeters, Math.floor((car.s - scoreState.startS) / 14));

      if (gameMode === MODE_TA) {
        if (tickCount <= 18000) {
          currentGhostRec.push([
            Math.round(car.x * 10) / 10,
            Math.round(car.y * 10) / 10,
            Math.round(car.angle * 1000) / 1000,
            car.isDrifting ? 1 : 0
          ]);
        }
        if (car.s >= fixedTrack.finishS && car.prevS < fixedTrack.finishS) {
          const frac = (fixedTrack.finishS - car.prevS) / Math.max(0.001, car.s - car.prevS);
          const exactTime = ((tickCount - 1) + frac) * FIXED_DT;
          bankActiveDrift();
          completeTimeAttackRun(exactTime);
          return;
        }
      } else {
        streamUnlimitedSectors();
        if (proj.sectorId > scoreState.sectorsCleared) {
          scoreState.sectorsCleared = proj.sectorId;
          const completed = scoreState.sectorsCleared - 1;
          if (completed > 0 && completed % 5 === 0) {
            showBannerToast(`TIER UP // ${completed} SECTORS CLEARED`, 'ROAD NARROWING & TIGHTENING!', 2200);
          } else {
            showBannerToast(`SECTOR ${scoreState.sectorsCleared}`, proj.sectorName, 1400);
          }
        }
      }
    }

    // Dynamic Look-Ahead Camera + Speed Zoom
    const targetCamX = car.x + car.vx * 0.28 + Math.cos(car.angle) * 45;
    const targetCamY = car.y + car.vy * 0.28 + Math.sin(car.angle) * 45;
    cam.x += (targetCamX - cam.x) * Math.min(1, 7.5 * dt);
    cam.y += (targetCamY - cam.y) * Math.min(1, 7.5 * dt);

    const targetZoom = 1.06 - Math.min(0.24, (car.speed / 760) * 0.24);
    cam.zoom += (targetZoom - cam.zoom) * Math.min(1, 3.5 * dt);
    cam.radarAngle = lerpAngle(cam.radarAngle, proj.trackAngle, Math.min(1, 5.5 * dt));

    const screech = driftingNow ? Math.min(1, (absSlipNow - 0.12) * 1.4 + (handbrake ? 0.35 : 0)) : 0;
    audio.update(car.rpmNorm, throttleInput, screech, true);

    stepParticles(dt);
  }

  // ==========================================================================
  // WORLD, CAR, GHOST & MINIMAP RENDERING
  // ==========================================================================
  function drawGateBanner(node, isFinish) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(node.angle);

    const hw = node.halfWidth;
    if (isFinish) {
      const sq = 12;
      const rows = Math.floor((hw * 2) / sq);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < 2; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f0f4ff' : '#121620';
          ctx.fillRect(-sq + c * sq, -hw + r * sq, sq, sq);
        }
      }
    } else {
      ctx.fillStyle = 'rgba(255, 158, 44, 0.85)';
      ctx.fillRect(-5, -hw, 10, hw * 2);
    }

    // Overhead Gantry Truss
    ctx.strokeStyle = isFinish ? '#00f0ff' : '#ff9e2c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -hw - 10);
    ctx.lineTo(0, hw + 10);
    ctx.stroke();
    ctx.restore();
  }

  function drawCarSprite(x, y, angle, roll, braking, isGhost) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    if (isGhost) {
      ctx.fillStyle = 'rgba(0, 240, 255, 0.22)';
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.78)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-22, -11, 44, 22, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeRect(-8, -8, 17, 16);
      ctx.restore();
      return;
    }

    // Headlight Dual Cone Beams
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beamGrad = ctx.createLinearGradient(18, 0, 240, 0);
    beamGrad.addColorStop(0, 'rgba(255, 244, 210, 0.30)');
    beamGrad.addColorStop(1, 'rgba(255, 244, 210, 0)');
    ctx.fillStyle = beamGrad;
    for (const yOff of [-7, 7]) {
      ctx.beginPath();
      ctx.moveTo(20, yOff);
      ctx.lineTo(240, yOff - 42);
      ctx.lineTo(240, yOff + 42);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Drop Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.roundRect(-24, -13 + roll * 2, 47, 26, 5);
    ctx.fill();

    // 80s Panda Trueno AE86 Homage Chassis
    ctx.fillStyle = '#151820'; // Black front/rear bumpers
    ctx.beginPath();
    ctx.roundRect(-22, -11, 44, 22, 3.5);
    ctx.fill();

    // Crisp White Body Shell
    ctx.fillStyle = '#eef2f9';
    ctx.fillRect(-18, -10.2, 36, 20.4);

    // Black Side Rubbing Strips
    ctx.fillStyle = '#181c24';
    ctx.fillRect(-18, -10.6, 36, 1.8);
    ctx.fillRect(-18, 8.8, 36, 1.8);

    // Pop-up Headlights
    ctx.fillStyle = '#fff5cc';
    ctx.fillRect(18, -9.2, 3.5, 4.5);
    ctx.fillRect(18, 4.7, 3.5, 4.5);

    // Cabin & Roof shifted subtly by 2.5D Body Roll
    const rShift = roll * 2.3;
    ctx.fillStyle = '#0d1320'; // Dark glass
    ctx.beginPath();
    ctx.roundRect(-14, -8.4 + rShift * 0.6, 24, 16.8, 2);
    ctx.fill();

    // White Roof Panel
    ctx.fillStyle = '#dfe6f2';
    ctx.fillRect(-10, -6.8 + rShift, 13, 13.6);

    // Hood Accent Line
    ctx.strokeStyle = 'rgba(20, 26, 38, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(10, -7.2, 8, 14.4);

    // Tail / Brake Lights + Glow
    ctx.fillStyle = braking ? '#ff1e42' : '#8f1628';
    ctx.fillRect(-22.2, -9.5, 2.5, 5.5);
    ctx.fillRect(-22.2, 4.0, 2.5, 5.5);

    if (braking) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-23, 0, 2, -26, 0, 28);
      brkGrad.addColorStop(0, 'rgba(255, 30, 66, 0.58)');
      brkGrad.addColorStop(1, 'rgba(255, 30, 66, 0)');
      ctx.fillStyle = brkGrad;
      ctx.beginPath();
      ctx.arc(-23, 0, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function renderWorld(alpha) {
    const w = window.innerWidth;
    const h = window.innerHeight;

    // Deep Midnight Mountain Abyss Background
    ctx.fillStyle = '#060911';
    ctx.fillRect(0, 0, w, h);

    const interpX = car.prevX + (car.x - car.prevX) * alpha;
    const interpY = car.prevY + (car.y - car.prevY) * alpha;
    const interpAngle = lerpAngle(car.prevAngle, car.angle, alpha);

    const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;
    const shakeY = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;

    ctx.save();
    ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // Visible Track Window around player
    const nodes = activeNodes;
    const iStart = Math.max(0, car.nearestArrayIdx - 75);
    const iEnd = Math.min(nodes.length - 1, car.nearestArrayIdx + 105);

    if (iEnd > iStart + 1) {
      // 1. Dark Forested Drop-Off Shoulder Silhouette
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        const px = n.x - n.nx * (n.halfWidth + 24);
        const py = n.y - n.ny * (n.halfWidth + 24);
        if (i === iStart) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      for (let i = iEnd; i >= iStart; i--) {
        const n = nodes[i];
        ctx.lineTo(n.x + n.nx * (n.halfWidth + 24), n.y + n.ny * (n.halfWidth + 24));
      }
      ctx.closePath();
      ctx.fillStyle = '#0c131d';
      ctx.fill();

      // 2. Dark Slate Asphalt Surface
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        const px = n.x - n.nx * n.halfWidth;
        const py = n.y - n.ny * n.halfWidth;
        if (i === iStart) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      for (let i = iEnd; i >= iStart; i--) {
        const n = nodes[i];
        ctx.lineTo(n.x + n.nx * n.halfWidth, n.y + n.ny * n.halfWidth);
      }
      ctx.closePath();
      ctx.fillStyle = '#1d222c';
      ctx.fill();

      // 3. Dashed Amber Touge Centerline
      ctx.strokeStyle = 'rgba(225, 158, 42, 0.52)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = iStart; i < iEnd; i++) {
        if (Math.floor(nodes[i].id / 2) % 2 === 0) {
          ctx.moveTo(nodes[i].x, nodes[i].y);
          ctx.lineTo(nodes[i + 1].x, nodes[i + 1].y);
        }
      }
      ctx.stroke();

      // 4. Red & White Apex Rumble Curbs on High-Curvature Corners
      ctx.lineWidth = 7;
      for (let i = iStart; i < iEnd; i++) {
        const n0 = nodes[i];
        const n1 = nodes[i + 1];
        if (Math.abs(n0.kappa) > 0.0016) {
          const innerSide = n0.kappa > 0 ? 1 : -1;
          ctx.strokeStyle = (n0.id % 2 === 0) ? '#e03838' : '#e8eef7';
          ctx.beginPath();
          ctx.moveTo(n0.x + n0.nx * innerSide * (n0.halfWidth - 4), n0.y + n0.ny * innerSide * (n0.halfWidth - 4));
          ctx.lineTo(n1.x + n1.nx * innerSide * (n1.halfWidth - 4), n1.y + n1.ny * innerSide * (n1.halfWidth - 4));
          ctx.stroke();
        }
      }

      // 5. Start & Finish Gates (Mode A)
      if (gameMode === MODE_TA) {
        if (fixedTrack.startNodeIdx >= iStart && fixedTrack.startNodeIdx <= iEnd) {
          drawGateBanner(nodes[fixedTrack.startNodeIdx], false);
        }
        if (fixedTrack.finishNodeIdx >= iStart && fixedTrack.finishNodeIdx <= iEnd) {
          drawGateBanner(nodes[fixedTrack.finishNodeIdx], true);
        }
      }

      // 6. Persistent Tire Skid Marks
      ctx.strokeStyle = '#090b10';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < skidMarks.length; i++) {
        const s = skidMarks[i];
        if (Math.abs(s.x1 - cam.x) > 1200 || Math.abs(s.y1 - cam.y) > 900) continue;
        ctx.globalAlpha = s.alpha;
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // 7. Metallic W-Beam Guardrails & Reflective Corner Posts
      for (const side of [-1, 1]) {
        ctx.strokeStyle = '#8d9fb5';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = iStart; i <= iEnd; i++) {
          const n = nodes[i];
          const gx = n.x + n.nx * side * n.halfWidth;
          const gy = n.y + n.ny * side * n.halfWidth;
          if (i === iStart) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
        }
        ctx.stroke();

        // Guardrail posts & outer hairpin reflectors
        for (let i = iStart; i <= iEnd; i += 2) {
          const n = nodes[i];
          const px = n.x + n.nx * side * (n.halfWidth + 2.5);
          const py = n.y + n.ny * side * (n.halfWidth + 2.5);
          const isOuterBend = Math.abs(n.kappa) > 0.0022 && Math.sign(n.kappa) !== side;
          ctx.fillStyle = isOuterBend ? '#ff7b29' : '#4a586b';
          ctx.fillRect(px - 2, py - 2, 4, 4);
        }
      }

      // 8. Dark Mountain Pine Tree Silhouettes
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        if (n.treeL > 0) {
          const tx = n.x - n.nx * n.treeL;
          const ty = n.y - n.ny * n.treeL;
          const r = 22 * n.treeScale;
          ctx.fillStyle = '#0b161c';
          ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#12242c';
          ctx.beginPath(); ctx.arc(tx - 3, ty - 3, r * 0.58, 0, Math.PI * 2); ctx.fill();
        }
        if (n.treeR > 0) {
          const tx = n.x + n.nx * n.treeR;
          const ty = n.y + n.ny * n.treeR;
          const r = 22 * n.treeScale;
          ctx.fillStyle = '#0b161c';
          ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#12242c';
          ctx.beginPath(); ctx.arc(tx - 3, ty - 3, r * 0.58, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // 9. Mode A Cyan Ghost Car & Light Ribbon
    if (gameMode === MODE_TA && records.taGhost && records.taGhost.length > 0) {
      const gArr = records.taGhost;
      const gIdx = Math.min(gArr.length - 1, tickCount);
      const gNext = Math.min(gArr.length - 1, tickCount + 1);

      // Trailing light ribbon
      const trailStart = Math.max(0, gIdx - 26);
      if (gIdx > trailStart) {
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let k = trailStart; k <= gIdx; k++) {
          if (k === trailStart) ctx.moveTo(gArr[k][0], gArr[k][1]);
          else ctx.lineTo(gArr[k][0], gArr[k][1]);
        }
        ctx.stroke();
      }

      const f0 = gArr[gIdx];
      const f1 = gArr[gNext];
      const gx = runStarted ? f0[0] + (f1[0] - f0[0]) * alpha : f0[0];
      const gy = runStarted ? f0[1] + (f1[1] - f0[1]) * alpha : f0[1];
      const ga = runStarted ? lerpAngle(f0[2], f1[2], alpha) : f0[2];
      drawCarSprite(gx, gy, ga, 0, false, true);
    }

    // 10. Expanding Tire Smoke Particles
    for (const p of smokeParticles) {
      const t = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = `rgba(215, 226, 240, ${p.alpha * t})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 11. Player Car
    drawCarSprite(interpX, interpY, interpAngle, car.bodyRoll, car.braking, false);

    // 12. Guardrail Impact Sparks
    ctx.lineWidth = 2;
    for (const p of sparkParticles) {
      const t = Math.max(0, p.life / p.maxLife);
      ctx.strokeStyle = t > 0.5 ? '#fff7cc' : '#ff8c24';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
      ctx.stroke();
    }

    // 13. Sodium-Vapor Streetlamp Pools at Hairpins & Chutes
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = iStart; i <= iEnd; i++) {
      const n = nodes[i];
      if (!n.hasLamp) continue;
      const side = n.kappa >= 0 ? -1 : 1;
      const poleX = n.x + n.nx * side * (n.halfWidth + 10);
      const poleY = n.y + n.ny * side * (n.halfWidth + 10);
      const poolX = n.x + n.nx * side * (n.halfWidth * 0.25);
      const poolY = n.y + n.ny * side * (n.halfWidth * 0.25);

      const grad = ctx.createRadialGradient(poolX, poolY, 8, poolX, poolY, 175);
      grad.addColorStop(0, 'rgba(255, 166, 52, 0.24)');
      grad.addColorStop(0.55, 'rgba(255, 140, 32, 0.08)');
      grad.addColorStop(1, 'rgba(255, 130, 20, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(poolX, poolY, 175, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffd28a';
      ctx.beginPath();
      ctx.arc(poleX, poleY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 14. World-Space Floating Callouts
    ctx.font = 'italic 900 15px "Courier New", monospace';
    ctx.textAlign = 'center';
    for (const p of floatingPopups) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // 15. Subtle Initial-D Peripheral Speed Lines at High Speed / High Multiplier
    if (car.speed > 560 || (car.isDrifting && scoreState.multiplier >= 3)) {
      const intensity = Math.min(0.28, ((car.speed - 520) / 300) * 0.2 + (scoreState.multiplier >= 3 ? 0.1 : 0));
      if (intensity > 0.02) {
        ctx.save();
        ctx.strokeStyle = `rgba(220, 240, 255, ${intensity})`;
        ctx.lineWidth = 1.4;
        const cx = w * 0.5;
        const cy = h * 0.5;
        const seed = Math.floor(tickCount / 2);
        for (let i = 0; i < 18; i++) {
          const a = ((i * 137.5 + seed * 29) % 360) * (Math.PI / 180);
          const rIn = Math.min(w, h) * (0.42 + (i % 3) * 0.05);
          const rOut = Math.max(w, h) * 0.78;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
          ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  function renderMinimap() {
    const mw = miniCanvas.width;
    const mh = miniCanvas.height;
    miniCtx.clearRect(0, 0, mw, mh);

    if (gameMode === MODE_TA) {
      // Full Mt. Akina Course Layout + Ghost + Player
      const pad = 14;
      const spanX = Math.max(1, taBounds.maxX - taBounds.minX);
      const spanY = Math.max(1, taBounds.maxY - taBounds.minY);
      const scale = Math.min((mw - pad * 2) / spanX, (mh - pad * 2) / spanY);
      const offX = (mw - spanX * scale) * 0.5 - taBounds.minX * scale;
      const offY = (mh - spanY * scale) * 0.5 - taBounds.minY * scale;

      miniCtx.strokeStyle = 'rgba(160, 180, 210, 0.45)';
      miniCtx.lineWidth = 2.5;
      miniCtx.beginPath();
      for (let i = 0; i < fixedTrack.nodes.length; i += 2) {
        const n = fixedTrack.nodes[i];
        const x = n.x * scale + offX;
        const y = n.y * scale + offY;
        if (i === 0) miniCtx.moveTo(x, y); else miniCtx.lineTo(x, y);
      }
      miniCtx.stroke();

      // Finish dot
      const fn = fixedTrack.nodes[fixedTrack.finishNodeIdx];
      miniCtx.fillStyle = '#fff';
      miniCtx.fillRect(fn.x * scale + offX - 3, fn.y * scale + offY - 3, 6, 6);

      // Ghost dot
      if (records.taGhost && records.taGhost.length > 0) {
        const gf = records.taGhost[Math.min(records.taGhost.length - 1, tickCount)];
        miniCtx.fillStyle = '#00f0ff';
        miniCtx.beginPath();
        miniCtx.arc(gf[0] * scale + offX, gf[1] * scale + offY, 3.2, 0, Math.PI * 2);
        miniCtx.fill();
      }

      // Player dot
      miniCtx.fillStyle = '#ff9e2c';
      miniCtx.beginPath();
      miniCtx.arc(car.x * scale + offX, car.y * scale + offY, 4, 0, Math.PI * 2);
      miniCtx.fill();

    } else {
      // Rotating Road-Ahead Radar Preview of Upcoming 2-3 Shuffled Sectors
      const radarScale = 0.021;
      miniCtx.save();
      miniCtx.translate(mw * 0.5, mh * 0.80);
      miniCtx.rotate(-cam.radarAngle - Math.PI * 0.5);

      const startI = Math.max(0, car.nearestArrayIdx - 18);
      const endI = Math.min(activeNodes.length - 1, car.nearestArrayIdx + 260);

      miniCtx.lineWidth = 3.2;
      for (let i = startI; i < endI; i += 2) {
        const n0 = activeNodes[i];
        const n1 = activeNodes[Math.min(endI, i + 2)];
        const sharp = Math.abs(n0.kappa);
        miniCtx.strokeStyle = sharp > 0.0038 ? '#ff2e55' : (sharp > 0.0018 ? '#ff9e2c' : 'rgba(190, 215, 245, 0.65)');
        miniCtx.beginPath();
        miniCtx.moveTo((n0.x - car.x) * radarScale, (n0.y - car.y) * radarScale);
        miniCtx.lineTo((n1.x - car.x) * radarScale, (n1.y - car.y) * radarScale);
        miniCtx.stroke();
      }

      // Player Chevron
      miniCtx.fillStyle = '#00f0ff';
      miniCtx.beginPath();
      miniCtx.arc(0, 0, 4, 0, Math.PI * 2);
      miniCtx.fill();
      miniCtx.restore();
    }
  }

  function updateHudTelemetry() {
    if (gameMode === MODE_TA) {
      dom.valPrimary.textContent = formatTime(runTime);
      dom.valTertiary.textContent = scoreState.totalScore.toLocaleString();
    } else {
      const cleared = Math.max(0, scoreState.sectorsCleared - 1);
      dom.valPrimary.textContent = `${cleared} (${(scoreState.distanceMeters / 1000).toFixed(1)}KM)`;
      dom.valTertiary.textContent = scoreState.totalScore.toLocaleString();
    }

    // Active Drift Panel
    const hasActiveCombo = scoreState.activeRaw >= 10 && scoreState.comboTimer > 0;
    dom.driftPanel.classList.toggle('inactive', !hasActiveCombo);
    dom.driftPanel.classList.toggle('active-pulse', car.isDrifting && hasActiveCombo);

    const displayLive = Math.round(scoreState.activeRaw * scoreState.multiplier);
    dom.activeDriftVal.textContent = `+${displayLive.toLocaleString()}`;
    dom.multVal.textContent = `${scoreState.multiplier}x`;
    dom.multVal.classList.toggle('maxed', scoreState.multiplier >= 5);
    dom.driftStatusLbl.textContent = car.isDrifting ? 'DRIFTING!' : 'CHAIN WINDOW';

    let multPct = 100;
    if (scoreState.multiplier < 5) {
      const low = MULT_THRESHOLDS[scoreState.multiplier - 1];
      const high = MULT_THRESHOLDS[scoreState.multiplier];
      multPct = Math.min(100, Math.max(0, ((scoreState.activeRaw - low) / (high - low)) * 100));
    }
    dom.multProgressFill.style.width = `${multPct}%`;
    dom.comboTimerFill.style.width = `${Math.max(0, (scoreState.comboTimer / scoreState.maxComboTime) * 100)}%`;

    // Speedometer & Tachometer LEDs
    const kmh = Math.round(car.speed * 0.245);
    dom.speedVal.textContent = kmh;
    dom.gearVal.textContent = car.gear;

    const litCount = Math.round(car.rpmNorm * rpmLeds.length);
    for (let i = 0; i < rpmLeds.length; i++) {
      if (i < litCount) {
        const cls = i < 6 ? 'on-low' : (i < 11 ? 'on-mid' : 'on-high');
        rpmLeds[i].className = `rpm-led ${cls}`;
      } else {
        rpmLeds[i].className = 'rpm-led';
      }
    }
  }

  // ==========================================================================
  // INPUT LISTENERS & UI CONTROLS
  // ==========================================================================
  function bindKey(e, isDown) {
    if (isDown) audio.init();
    const code = e.code;

    if (code === 'KeyW' || code === 'ArrowUp') keys.up = isDown;
    if (code === 'KeyS' || code === 'ArrowDown') keys.down = isDown;
    if (code === 'KeyA' || code === 'ArrowLeft') keys.left = isDown;
    if (code === 'KeyD' || code === 'ArrowRight') keys.right = isDown;
    if (code === 'Space') {
      keys.handbrake = isDown;
      e.preventDefault();
    }

    if (!isDown) return;

    if (code === 'KeyR') {
      dom.resultBanner.classList.remove('visible', 'crash');
      overlayOpen = false;
      dom.overlay.classList.add('hidden');
      resetRun();
      showBannerToast('QUICK RESTART', 'HOLD GAS TO LAUNCH', 1400);
    } else if (code === 'KeyM') {
      const nextMode = gameMode === MODE_TA ? MODE_UNLIM : MODE_TA;
      setMode(nextMode, !overlayOpen);
    } else if (code === 'Escape' || code === 'KeyP') {
      if (overlayOpen && !runFinished && !runCrashed) {
        overlayOpen = false;
        dom.overlay.classList.add('hidden');
      } else {
        openPauseMenu();
      }
    } else if (code === 'Enter' && overlayOpen) {
      dom.btnStartRun.click();
    }
  }

  window.addEventListener('keydown', (e) => bindKey(e, true));
  window.addEventListener('keyup', (e) => bindKey(e, false));

  dom.cardTimeAttack.addEventListener('click', () => {
    audio.init();
    if (gameMode !== MODE_TA) setMode(MODE_TA, false);
  });

  dom.cardUnlimited.addEventListener('click', () => {
    audio.init();
    if (gameMode !== MODE_UNLIM) setMode(MODE_UNLIM, false);
  });

  dom.btnStartRun.addEventListener('click', () => {
    audio.init();
    if (runFinished || runCrashed) {
      dom.resultBanner.classList.remove('visible', 'crash');
      resetRun();
    }
    overlayOpen = false;
    dom.overlay.classList.add('hidden');
    if (!runStarted) {
      showBannerToast(
        gameMode === MODE_TA ? 'MT. AKINA TIME-ATTACK' : 'UNLIMITED SUDDEN-DEATH',
        'HOLD GAS TO LAUNCH',
        1700
      );
    }
  });

  dom.btnMute.addEventListener('click', () => {
    audio.init();
    const muted = audio.toggleMute();
    dom.btnMute.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
    dom.btnMute.blur();
  });

  dom.btnMenu.addEventListener('click', () => {
    audio.init();
    dom.btnMenu.blur();
    openPauseMenu();
  });

  // ==========================================================================
  // FIXED-TIMESTEP 60HZ MAIN LOOP
  // ==========================================================================
  resetRun();
  refreshOverlayRecords();

  let lastFrameTime = performance.now();
  let accumulator = 0;

  function frame(now) {
    const elapsed = Math.min(0.1, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    accumulator += elapsed;

    while (accumulator >= FIXED_DT) {
      stepPhysics(FIXED_DT);
      accumulator -= FIXED_DT;
    }

    const alpha = accumulator / FIXED_DT;
    renderWorld(alpha);
    renderMinimap();
    updateHudTelemetry();

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();