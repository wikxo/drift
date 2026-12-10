(function () {
  'use strict';

  const {
    NODE_STEP,
    PASS_AXIS,
    COURSE_ORDER,
    SECTOR_POOL,
    TougeAudio,
    TrackBuilder,
    getCourse
  } = window.TougeCore;

  // 120Hz sub-stepped physics + full camera/car sub-frame interpolation
  const FIXED_DT = 1 / 120;
  const GHOST_STRIDE = 2; // Record/replay ghost at 60Hz (every 2nd 120Hz step)
  const MODE_TA = 'TIME_ATTACK';
  const MODE_UNLIM = 'UNLIMITED';
  const MULT_THRESHOLDS = [0, 500, 1450, 2900, 4900];
  const GUTTER_KAPPA_MIN = 0.0024;

  const CAR_ORDER = ['AE86', 'RX7', 'GTR', 'F1'];
  const CAR_PRESETS = {
    AE86: {
      short: 'AE86',
      name: 'AE86 TRUENO',
      summary: 'SPD: 184 KM/H  |  GRIP: HIGH  |  DRIFT: BALANCED  |  5-SPD',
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
      gears: 5,
      audioPitch: 1.0,
      isF1: false,
      halfLen: 22.0,
      halfWid: 11.0,
      bodyColor: '#eef2f9',
      roofColor: '#dfe6f2',
      trimColor: '#181c24',
      stripe: true,
      wing: false
    },
    RX7: {
      short: 'RX-7',
      name: 'RX-7 FD3S',
      summary: 'SPD: 189 KM/H  |  GRIP: LOOSE  |  DRIFT: EXTREME ANGLE  |  5-SPD',
      maxSpeed: 770,
      accel: 615,
      brakePower: 740,
      turnRate: 2.08,
      steerRate: 5.5,
      latGrip: 710,
      slideGripDrop: 385,
      hbGrip: 210,
      driftKick: 2.18,
      downforce: 0,
      gears: 5,
      audioPitch: 1.16,
      isF1: false,
      halfLen: 22.0,
      halfWid: 11.0,
      bodyColor: '#ffd43b',
      roofColor: '#f0be1c',
      trimColor: '#1a1c22',
      stripe: false,
      wing: true
    },
    GTR: {
      short: 'GT-R',
      name: 'GT-R R32',
      summary: 'SPD: 198 KM/H  |  GRIP: AWD RAIL  |  DRIFT: CONTROLLED  |  5-SPD',
      maxSpeed: 810,
      accel: 655,
      brakePower: 790,
      turnRate: 1.94,
      steerRate: 5.4,
      latGrip: 895,
      slideGripDrop: 285,
      hbGrip: 285,
      driftKick: 1.52,
      downforce: 180,
      gears: 5,
      audioPitch: 0.94,
      isF1: false,
      halfLen: 22.0,
      halfWid: 11.0,
      bodyColor: '#6f7c8c',
      roofColor: '#8795a6',
      trimColor: '#151922',
      stripe: false,
      wing: true
    },
    F1: {
      short: 'F1-V10',
      name: 'F1-V10 TROLL SPEC',
      summary: 'SPD: 350 KM/H  |  0-200: 2.1s  |  5G AERO DOWNFORCE  |  8-SPD V10',
      maxSpeed: 1430,
      accel: 1520,
      brakePower: 1950,
      turnRate: 2.85,
      steerRate: 11.5,
      latGrip: 1950,
      slideGripDrop: 240,
      hbGrip: 520,
      driftKick: 1.35,
      downforce: 1650,
      gears: 8,
      audioPitch: 2.32,
      isF1: true,
      halfLen: 25.5,
      halfWid: 12.8,
      bodyColor: '#dc142c',
      roofColor: '#11151d',
      trimColor: '#11151d',
      stripe: false,
      wing: true
    }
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

  function getCourseStorageKeys(courseId) {
    if (courseId === 'AKINA') {
      return {
        bestTime: 'touge_ta_best_time_v2',
        bestScore: 'touge_ta_best_score_v2',
        ghost: 'touge_ta_ghost_v2'
      };
    }
    const low = courseId.toLowerCase();
    return {
      bestTime: `touge_ta_best_time_${low}_v3`,
      bestScore: `touge_ta_best_score_${low}_v3`,
      ghost: `touge_ta_ghost_${low}_v3`
    };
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
    deltaRow: document.getElementById('deltaRow'),
    valDelta: document.getElementById('valDelta'),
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
    paceNote: document.getElementById('paceNote'),
    pnArrow: document.getElementById('pnArrow'),
    pnText: document.getElementById('pnText'),
    bannerToast: document.getElementById('bannerToast'),
    toastSub: document.getElementById('toastSub'),
    toastMain: document.getElementById('toastMain'),
    btnTrackHud: document.getElementById('btnTrackHud'),
    btnCarHud: document.getElementById('btnCarHud'),
    btnWeatherHud: document.getElementById('btnWeatherHud'),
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
    taCardTag: document.getElementById('taCardTag'),
    cardUnlimited: document.getElementById('cardUnlimited'),
    courseSelectBlock: document.getElementById('courseSelectBlock'),
    trackGrid: document.getElementById('trackGrid'),
    carGrid: document.getElementById('carGrid'),
    ovBestTime: document.getElementById('ovBestTime'),
    ovBestTaScore: document.getElementById('ovBestTaScore'),
    ovHighScore: document.getElementById('ovHighScore'),
    ovMaxSectors: document.getElementById('ovMaxSectors'),
    btnTrackAKINA: document.getElementById('btnTrackAKINA'),
    btnTrackIROHAZAKA: document.getElementById('btnTrackIROHAZAKA'),
    btnTrackUSUI: document.getElementById('btnTrackUSUI'),
    btnTrackNURBURGRING: document.getElementById('btnTrackNURBURGRING'),
    btnTrackSPA: document.getElementById('btnTrackSPA'),
    btnTrackSUZUKA: document.getElementById('btnTrackSUZUKA'),
    btnCarAE86: document.getElementById('btnCarAE86'),
    btnCarRX7: document.getElementById('btnCarRX7'),
    btnCarGTR: document.getElementById('btnCarGTR'),
    btnCarF1: document.getElementById('btnCarF1'),
    carSpecSummary: document.getElementById('carSpecSummary'),
    btnWeatherDry: document.getElementById('btnWeatherDry'),
    btnWeatherRain: document.getElementById('btnWeatherRain'),
    btnPaceOn: document.getElementById('btnPaceOn'),
    btnPaceOff: document.getElementById('btnPaceOff'),
    btnStartRun: document.getElementById('btnStartRun')
  };

  // ==========================================================================
  // STATE, PER-COURSE RECORDS & TRACK BUFFERS
  // ==========================================================================
  let gameMode = MODE_TA;
  let selectedCourseKey = 'AKINA';
  let activeCourse = getCourse(selectedCourseKey);
  let selectedCarKey = 'AE86';
  let isRain = false;
  let paceNotesEnabled = true;
  let overlayOpen = true;
  let runFinished = false;
  let runCrashed = false;
  let runStarted = false;
  let tickCount = 0;
  let runTime = 0;

  const courseRecordsMap = {};
  function getActiveCourseRecord() {
    if (!courseRecordsMap[selectedCourseKey]) {
      const sk = getCourseStorageKeys(selectedCourseKey);
      courseRecordsMap[selectedCourseKey] = {
        bestTime: loadStorage(sk.bestTime, null),
        bestScore: loadStorage(sk.bestScore, 0),
        ghost: loadStorage(sk.ghost, null)
      };
    }
    return courseRecordsMap[selectedCourseKey];
  }

  const unlimRecords = {
    highScore: loadStorage('touge_unlim_high_score_v2', 0),
    maxSectors: loadStorage('touge_unlim_max_sectors_v2', 0)
  };

  const unlimBuilder = new TrackBuilder(true);
  let activeNodes = activeCourse.nodes;
  let unlimNextSectorId = 1;
  let unlimBag = [];

  const MAX_SKIDS = 2600;
  let skidMarks = [];
  let skidWriteIdx = 0;
  let smokeParticles = [];
  let sparkParticles = [];
  let flameParticles = [];
  let floatingPopups = [];
  let tailTrailL = [];
  let tailTrailR = [];
  let tailTrailC = [];
  let currentGhostRec = [];

  const rainDrops = [];
  for (let i = 0; i < 110; i++) {
    rainDrops.push({
      x: Math.random() * 1920,
      y: Math.random() * 1080,
      len: 14 + Math.random() * 18,
      spd: 760 + Math.random() * 340
    });
  }

  const keys = { up: false, down: false, left: false, right: false, handbrake: false };

  const car = {
    x: 0, y: 0, prevX: 0, prevY: 0,
    vx: 0, vy: 0,
    angle: PASS_AXIS, prevAngle: PASS_AXIS,
    angVel: 0, steer: 0,
    bodyRoll: 0, prevBodyRoll: 0,
    vForward: 0, vLat: 0, speed: 0, slipAngle: 0,
    isDrifting: false, braking: false, handbraking: false,
    inGutter: false, rotorGlow: 0,
    rpmNorm: 0.2, gear: 1, prevGear: 1, prevThrottle: 0,
    nearestArrayIdx: 28, s: 0, prevS: 0, latOffset: 0,
    prevRearL: null, prevRearR: null,
    wallCooldown: 0, wallTapCooldown: 0, wallFlashTimer: 0,
    backfireCooldown: 0, gutterPopupCooldown: 0
  };

  const scoreState = {
    totalScore: 0,
    activeRaw: 0,
    multiplier: 1,
    comboTimer: 0,
    maxComboTime: 1.85,
    sectorsCleared: 0,
    startS: 0,
    distanceMeters: 0,
    smoothedDelta: 0
  };

  const cam = {
    x: 0, y: 0, prevX: 0, prevY: 0,
    zoom: 1.0, prevZoom: 1.0,
    shake: 0, radarAngle: PASS_AXIS
  };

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
    while (unlimBuilder.nodes.length - car.nearestArrayIdx < 480) {
      const secId = unlimNextSectorId++;
      const tier = Math.floor((secId - 1) / 15);
      const targetHW = Math.max(80, 116 - tier * 1.2);
      const sharpness = Math.min(1.34, 1.0 + tier * 0.065);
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
    const searchStart = Math.max(0, hintIdx - 22);
    const searchEnd = Math.min(nodes.length - 2, hintIdx + 40);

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
      kappa: n0.kappa + (n1.kappa - n0.kappa) * bestT,
      latOffset: (px - cx) * nx + (py - cy) * ny,
      halfWidth: n0.halfWidth + (n1.halfWidth - n0.halfWidth) * bestT,
      sectorId: n0.sectorId,
      sectorName: n0.sectorName
    };
  }

  // Exact 4-Corner Oriented Bounding Box (OBB) Check Against Guardrails
  function evaluateCarOBB(halfLen, halfWid, hintIdx) {
    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    const rx = -fy;
    const ry = fx;

    let maxOverRight = 0;
    let maxOverLeft = 0;
    let rightCorner = null;
    let leftCorner = null;
    let minClearance = Infinity;

    const corners = [
      [halfLen, halfWid],
      [halfLen, -halfWid],
      [-halfLen, halfWid],
      [-halfLen, -halfWid]
    ];

    for (let i = 0; i < 4; i++) {
      const lx = corners[i][0];
      const ly = corners[i][1];
      const wx = car.x + fx * lx + rx * ly;
      const wy = car.y + fy * lx + ry * ly;
      const p = findClosestTrackProjection(wx, wy, hintIdx);
      const railLimit = p.halfWidth; // Guardrail beam drawn at halfWidth + 2

      const overR = p.latOffset - railLimit;
      const overL = -p.latOffset - railLimit;
      const clearance = railLimit - Math.abs(p.latOffset);
      if (clearance < minClearance) minClearance = clearance;

      if (overR > maxOverRight) {
        maxOverRight = overR;
        rightCorner = { wx, wy, proj: p };
      }
      if (overL > maxOverLeft) {
        maxOverLeft = overL;
        leftCorner = { wx, wy, proj: p };
      }
    }

    return { maxOverRight, maxOverLeft, rightCorner, leftCorner, minClearance };
  }

  // ==========================================================================
  // HUD, OVERLAYS & SETUP CONTROLS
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

  function refreshSetupUI() {
    const spec = CAR_PRESETS[selectedCarKey];
    if (dom.btnCarAE86) dom.btnCarAE86.classList.toggle('active', selectedCarKey === 'AE86');
    if (dom.btnCarRX7) dom.btnCarRX7.classList.toggle('active', selectedCarKey === 'RX7');
    if (dom.btnCarGTR) dom.btnCarGTR.classList.toggle('active', selectedCarKey === 'GTR');
    if (dom.btnCarF1) dom.btnCarF1.classList.toggle('active', selectedCarKey === 'F1');

    for (const cKey of COURSE_ORDER) {
      const btn = dom[`btnTrack${cKey}`];
      if (btn) btn.classList.toggle('active', selectedCourseKey === cKey);
    }
    if (dom.courseSelectBlock) {
      dom.courseSelectBlock.classList.toggle('dimmed', gameMode !== MODE_TA);
    }
    if (dom.btnTrackHud) {
      dom.btnTrackHud.style.display = gameMode === MODE_TA ? 'inline-block' : 'none';
      dom.btnTrackHud.textContent = `MAP: ${activeCourse.name}`;
    }

    if (dom.carSpecSummary) {
      dom.carSpecSummary.textContent = spec.summary;
      dom.carSpecSummary.style.color = spec.isF1 ? '#ff6b86' : 'var(--amber)';
    }
    if (dom.btnCarHud) {
      dom.btnCarHud.textContent = `CAR: ${spec.short}`;
      dom.btnCarHud.classList.toggle('f1-on', spec.isF1);
    }

    if (dom.btnWeatherDry) dom.btnWeatherDry.classList.toggle('active', !isRain);
    if (dom.btnWeatherRain) dom.btnWeatherRain.classList.toggle('active-rain', isRain);
    if (dom.btnWeatherHud) {
      dom.btnWeatherHud.textContent = isRain ? 'RAIN' : 'DRY';
      dom.btnWeatherHud.classList.toggle('rain-on', isRain);
    }

    if (dom.btnPaceOn) dom.btnPaceOn.classList.toggle('active', paceNotesEnabled);
    if (dom.btnPaceOff) dom.btnPaceOff.classList.toggle('active', !paceNotesEnabled);
    if (!paceNotesEnabled && dom.paceNote) {
      dom.paceNote.classList.remove('visible', 'danger');
    }
  }

  function selectCourse(courseKey, announce = false) {
    if (!COURSE_ORDER.includes(courseKey)) return;
    selectedCourseKey = courseKey;
    activeCourse = getCourse(courseKey);
    if (gameMode !== MODE_TA) gameMode = MODE_TA;
    dom.resultBanner.classList.remove('visible', 'crash');
    resetRun();
    if (announce) {
      showBannerToast(activeCourse.tag, activeCourse.name, 1500);
    }
  }

  function selectCar(key, announce = false) {
    if (!CAR_PRESETS[key]) return;
    selectedCarKey = key;
    tailTrailL = [];
    tailTrailR = [];
    tailTrailC = [];
    refreshSetupUI();
    updateHudStaticMode();
    if (announce) {
      showBannerToast(
        key === 'F1' ? 'GRAND PRIX V10 SPEC!' : 'CHASSIS SWITCHED',
        CAR_PRESETS[key].name,
        1300
      );
    }
  }

  function setWeather(rain, announce = false) {
    isRain = !!rain;
    refreshSetupUI();
    if (announce) {
      showBannerToast('SURFACE CONDITIONS', isRain ? 'MIDNIGHT RAIN // SLICK' : 'DRY ASPHALT // MAX GRIP', 1300);
    }
  }

  function setPaceNotes(enabled) {
    paceNotesEnabled = !!enabled;
    refreshSetupUI();
  }

  function refreshOverlayRecords() {
    const rec = getActiveCourseRecord();
    if (dom.taCardTag) dom.taCardTag.textContent = `MODE A // ${activeCourse.name} + GHOST`;
    dom.ovBestTime.textContent = formatTime(rec.bestTime);
    dom.ovBestTaScore.textContent = rec.bestScore.toLocaleString();
    dom.ovHighScore.textContent = unlimRecords.highScore.toLocaleString();
    dom.ovMaxSectors.textContent = unlimRecords.maxSectors;

    const isTA = gameMode === MODE_TA;
    dom.cardTimeAttack.classList.toggle('selected-ta', isTA);
    dom.cardUnlimited.classList.toggle('selected-unlim', !isTA);
    dom.btnStartRun.classList.toggle('cyan-btn', !isTA);
    refreshSetupUI();
  }

  function updateHudStaticMode() {
    const isTA = gameMode === MODE_TA;
    const spec = CAR_PRESETS[selectedCarKey];
    const rec = getActiveCourseRecord();

    dom.hudModeName.textContent = isTA ? `${activeCourse.name} // ${spec.short}` : `UNLIMITED // ${spec.short}`;
    dom.hudModeName.classList.toggle('unlimited', !isTA);
    dom.telemetryCard.classList.toggle('unlimited-border', !isTA);

    dom.lblPrimary.textContent = isTA ? 'RUN TIME' : 'SECTORS';
    dom.valPrimary.className = isTA ? 'stat-val highlight' : 'stat-val cyan';
    dom.lblSecondary.textContent = isTA ? 'BEST TIME' : 'HIGH SCORE';
    dom.valSecondary.textContent = isTA ? formatTime(rec.bestTime) : unlimRecords.highScore.toLocaleString();
    dom.lblTertiary.textContent = isTA ? 'DRIFT SCORE' : 'SCORE';

    dom.minimapTitle.textContent = isTA ? activeCourse.name : 'TOUGE RADAR';
    dom.minimapSub.textContent = isTA ? (rec.ghost ? 'GHOST ON' : 'NO GHOST') : 'AHEAD 3X';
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
        gameMode === MODE_TA ? `TIME-ATTACK // ${activeCourse.name}` : 'MODE B // SUDDEN-DEATH',
        'HOLD GAS TO LAUNCH',
        1800
      );
    }
  }

  function openPauseMenu(kicker = 'PAUSED // SELECT CIRCUIT & CHASSIS', title = 'MIDNIGHT TOUGE') {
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
    const rec = getActiveCourseRecord();
    const sk = getCourseStorageKeys(selectedCourseKey);
    let isNewBest = false;

    if (rec.bestTime === null || exactTime < rec.bestTime) {
      rec.bestTime = exactTime;
      rec.ghost = currentGhostRec;
      saveStorage(sk.bestTime, exactTime);
      saveStorage(sk.ghost, currentGhostRec);
      isNewBest = true;
    }
    if (scoreState.totalScore > rec.bestScore) {
      rec.bestScore = scoreState.totalScore;
      saveStorage(sk.bestScore, rec.bestScore);
    }

    dom.resultBanner.className = 'result-banner visible';
    dom.resHeadline.textContent = isNewBest
      ? `NEW ${activeCourse.name} RECORD & GHOST SAVED!`
      : `${activeCourse.name} FINISH GATE CROSSED!`;
    dom.resDetails.textContent = `Finish Time: ${formatTime(exactTime)}  |  Best: ${formatTime(rec.bestTime)}  |  Drift Score: ${scoreState.totalScore.toLocaleString()}`;
    openPauseMenu('RUN COMPLETE // TELEMETRY', isNewBest ? 'NEW RECORD!' : 'FINISH!');
  }

  function triggerUnlimitedCrash() {
    runCrashed = true;
    const cleared = Math.max(0, scoreState.sectorsCleared - 1);
    let isNewHigh = false;

    if (scoreState.totalScore > unlimRecords.highScore) {
      unlimRecords.highScore = scoreState.totalScore;
      saveStorage('touge_unlim_high_score_v2', unlimRecords.highScore);
      isNewHigh = true;
    }
    if (cleared > unlimRecords.maxSectors) {
      unlimRecords.maxSectors = cleared;
      saveStorage('touge_unlim_max_sectors_v2', unlimRecords.maxSectors);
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
    flameParticles = [];
    floatingPopups = [];
    tailTrailL = [];
    tailTrailR = [];
    tailTrailC = [];
    currentGhostRec = [];

    if (gameMode === MODE_TA) {
      activeCourse = getCourse(selectedCourseKey);
      activeNodes = activeCourse.nodes;
      car.nearestArrayIdx = activeCourse.startNodeIdx;
    } else {
      const extraRearNodes = 18;
      unlimBuilder.reset(116, extraRearNodes * NODE_STEP, -extraRearNodes * NODE_STEP);
      unlimNextSectorId = 1;
      unlimBag = [];
      unlimBuilder.appendSegment(440 + extraRearNodes * NODE_STEP, 0, 0, 'LAUNCH CHUTE', 116, true);
      const startIdx = 10 + extraRearNodes;
      unlimBuilder.nodes[startIdx - 5].marker = 'START_BARRICADE';
      unlimBuilder.nodes[startIdx + 3].marker = 'START_GANTRY';
      activeNodes = unlimBuilder.nodes;
      car.nearestArrayIdx = startIdx;
      streamUnlimitedSectors();
    }

    const spawn = activeNodes[car.nearestArrayIdx];
    car.x = car.prevX = spawn.x;
    car.y = car.prevY = spawn.y;
    car.angle = car.prevAngle = spawn.angle;
    car.vx = car.vy = car.angVel = car.steer = 0;
    car.bodyRoll = car.prevBodyRoll = 0;
    car.vForward = car.vLat = car.speed = car.slipAngle = 0;
    car.isDrifting = car.braking = car.handbraking = car.inGutter = false;
    car.rotorGlow = 0;
    car.rpmNorm = 0.18;
    car.gear = car.prevGear = 1;
    car.prevThrottle = 0;
    car.s = car.prevS = spawn.s;
    car.latOffset = 0;
    car.prevRearL = car.prevRearR = null;
    car.wallCooldown = car.wallTapCooldown = car.wallFlashTimer = 0;
    car.backfireCooldown = car.gutterPopupCooldown = 0;

    scoreState.totalScore = 0;
    scoreState.activeRaw = 0;
    scoreState.multiplier = 1;
    scoreState.comboTimer = 0;
    scoreState.sectorsCleared = 0;
    scoreState.startS = spawn.s;
    scoreState.distanceMeters = 0;
    scoreState.smoothedDelta = 0;

    cam.x = cam.prevX = car.x + Math.cos(car.angle) * 95;
    cam.y = cam.prevY = car.y + Math.sin(car.angle) * 95;
    cam.zoom = cam.prevZoom = 1.02;
    cam.shake = 0;
    cam.radarAngle = spawn.angle;

    if (dom.paceNote) dom.paceNote.classList.remove('visible', 'danger');
    updateHudStaticMode();
  }

  // ==========================================================================
  // PARTICLES, TAILLIGHT TRAILS & SCORING HELPERS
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
    if (scoreState.activeRaw >= 25) {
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
    if (scoreState.activeRaw >= 45) addPopup(car.x, car.y - 28, msg, '#ff2e55');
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

  function spawnBackfire(fx, fy, rx, ry, isF1 = false) {
    audio.playBackfire();
    const pipeX = car.x - fx * (isF1 ? 25 : 22) + rx * (isF1 ? 0 : 5.5);
    const pipeY = car.y - fy * (isF1 ? 25 : 22) + ry * (isF1 ? 0 : 5.5);
    for (let i = 0; i < (isF1 ? 8 : 6); i++) {
      const spread = (Math.random() - 0.5) * 0.42;
      const ang = car.angle + Math.PI + spread;
      const spd = 100 + Math.random() * 160;
      flameParticles.push({
        x: pipeX,
        y: pipeY,
        vx: car.vx * 0.5 + Math.cos(ang) * spd,
        vy: car.vy * 0.5 + Math.sin(ang) * spd,
        r: (isF1 ? 4.2 : 3.5) + Math.random() * 3.5,
        life: 0.08 + Math.random() * 0.09,
        maxLife: 0.17,
        blueCore: isF1 ? (i < 5) : (i < 2)
      });
    }
  }

  function stepTailTrail(arr, dt) {
    for (let i = arr.length - 1; i >= 0; i--) {
      arr[i].life -= dt;
      if (arr[i].life <= 0) arr.splice(i, 1);
    }
  }

  function stepParticles(dt) {
    stepTailTrail(tailTrailL, dt);
    stepTailTrail(tailTrailR, dt);
    stepTailTrail(tailTrailC, dt);

    const damp94 = Math.pow(0.94, dt * 60);
    const damp92 = Math.pow(0.92, dt * 60);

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
        p.vx *= damp94;
        p.vy *= damp94;
      }
    }
    for (let i = flameParticles.length - 1; i >= 0; i--) {
      const p = flameParticles[i];
      p.life -= dt;
      if (p.life <= 0) flameParticles.splice(i, 1);
      else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r *= damp92;
      }
    }
    for (let i = floatingPopups.length - 1; i >= 0; i--) {
      const p = floatingPopups[i];
      p.life -= dt;
      p.y -= 26 * dt;
      if (p.life <= 0) floatingPopups.splice(i, 1);
    }
    if (isRain) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (const r of rainDrops) {
        r.x -= r.spd * 0.24 * dt;
        r.y += r.spd * dt;
        if (r.y > h + 20) {
          r.y = -20;
          r.x = Math.random() * (w + 260);
        }
        if (r.x < -30) r.x += w + 260;
      }
    }
  }

  // ==========================================================================
  // PHYSICS ENGINE (120Hz SUB-STEPPED + 4-CORNER OBB BARRIER ACCURACY)
  // ==========================================================================
  function stepPhysics(dt) {
    if (cam.shake > 0) cam.shake = Math.max(0, cam.shake - 34 * dt);
    if (car.wallFlashTimer > 0) car.wallFlashTimer = Math.max(0, car.wallFlashTimer - dt);
    if (car.wallTapCooldown > 0) car.wallTapCooldown = Math.max(0, car.wallTapCooldown - dt);
    if (car.backfireCooldown > 0) car.backfireCooldown = Math.max(0, car.backfireCooldown - dt);
    if (car.gutterPopupCooldown > 0) car.gutterPopupCooldown = Math.max(0, car.gutterPopupCooldown - dt);

    const spec = CAR_PRESETS[selectedCarKey];

    // Snapshot previous state for sub-frame interpolation
    car.prevX = car.x;
    car.prevY = car.y;
    car.prevAngle = car.angle;
    car.prevBodyRoll = car.bodyRoll;
    car.prevS = car.s;
    cam.prevX = cam.x;
    cam.prevY = cam.y;
    cam.prevZoom = cam.zoom;

    if (overlayOpen || runFinished || runCrashed) {
      stepParticles(dt);
      audio.update(0.15, 0, 0, false, isRain, spec.audioPitch);
      return;
    }

    const throttleInput = keys.up ? 1 : 0;
    const brakeInput = keys.down ? 1 : 0;
    const steerTarget = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const handbrake = keys.handbrake;

    if (!runStarted && (throttleInput > 0 || brakeInput > 0)) {
      runStarted = true;
    }

    // 1. Progressive Steering Input
    const steerBuildRate = steerTarget !== 0 ? spec.steerRate : (spec.steerRate * 1.6);
    car.steer += (steerTarget - car.steer) * Math.min(1, steerBuildRate * dt);
    const steerExp = spec.isF1 ? 1.08 : 1.25;
    const shapedSteer = Math.sign(car.steer) * Math.pow(Math.abs(car.steer), steerExp);

    const curFx = Math.cos(car.angle);
    const curFy = Math.sin(car.angle);
    const curRx = -curFy;
    const curRy = curFx;
    const curVF = car.vx * curFx + car.vy * curFy;
    const curVL = car.vx * curRx + car.vy * curRy;
    const prevSpeed = Math.hypot(car.vx, car.vy);

    const preSlip = prevSpeed > 25 ? Math.atan2(curVL, Math.abs(curVF) + 12) : 0;
    const absPreSlip = Math.abs(preSlip);

    // 2. Angular Dynamics
    const maxSpeed = spec.maxSpeed;
    const speedTurnFactor = Math.min(1, Math.abs(curVF) / (spec.isF1 ? 95 : 130));
    const revSign = curVF >= -10 ? 1 : -1;

    const calmMax = spec.isF1 ? 0.14 : 0.24;
    const highSpeedCalm = 1.0 - Math.min(calmMax, (prevSpeed / maxSpeed) * calmMax) * (1 - Math.min(1, absPreSlip * 2));
    let turnRate = spec.turnRate * highSpeedCalm;

    if (brakeInput > 0 && curVF > 90) turnRate *= spec.isF1 ? 1.18 : 1.14;
    if (handbrake && curVF > 70) turnRate *= 1.75;
    if (car.inGutter) turnRate *= 1.16;

    const isSteeringIntoSlide = (shapedSteer * preSlip < -0.02) && absPreSlip > 0.14;
    const isCounterSteering = (shapedSteer * preSlip > 0.02) && absPreSlip > 0.14;

    let steerYawCmd = shapedSteer * turnRate * speedTurnFactor * revSign;

    if (isSteeringIntoSlide) {
      const maxHoldAngle = handbrake ? 1.18 : 0.92;
      const minFloor = handbrake ? 0.22 : 0.12;
      const angleHoldCap = Math.max(minFloor, 1.0 - Math.pow(absPreSlip / maxHoldAngle, 1.8));
      steerYawCmd *= angleHoldCap;
    } else if (isCounterSteering) {
      steerYawCmd *= 0.92;
    }

    let driftKick = 0;
    if (handbrake && Math.abs(shapedSteer) > 0.1 && prevSpeed > 90) {
      driftKick = shapedSteer * spec.driftKick * Math.max(0.25, 1 - absPreSlip / 1.12);
    } else if (!spec.isF1 && Math.abs(car.steer) > 0.58 && curVF > 210 && absPreSlip < 0.48) {
      driftKick = shapedSteer * (spec.driftKick * 0.195);
    }

    let casterAssist = 0;
    if (absPreSlip > 0.12 && prevSpeed > 80) {
      const overRotated = absPreSlip > (handbrake ? 1.05 : 0.82);
      const baseCaster = overRotated ? 2.65 : (spec.isF1 ? 1.8 : 1.08);
      const hbScale = (handbrake && !overRotated) ? 0.22 : 1.0;
      const counterScale = isCounterSteering ? 0.55 : 1.0;
      casterAssist = Math.sin(preSlip) * baseCaster * hbScale * counterScale;
    }

    const targetAngVel = steerYawCmd + driftKick + casterAssist;
    const angResponse = spec.isF1 ? 18.0 : (handbrake ? 13.5 : 8.0);
    car.angVel += (targetAngVel - car.angVel) * Math.min(1, angResponse * dt);
    car.angle += car.angVel * dt;

    // 3. Velocity Decomposition
    const nfx = Math.cos(car.angle);
    const nfy = Math.sin(car.angle);
    const nrx = -nfy;
    const nry = nfx;

    let vForward = car.vx * nfx + car.vy * nfy;
    let vLat = car.vx * nrx + car.vy * nry;

    // 4. Longitudinal Acceleration & Braking
    let accelF = 0;
    car.braking = false;
    car.handbraking = handbrake;

    if (throttleInput > 0) {
      const powerCurve = 1.0 - Math.max(0, vForward / maxSpeed) * (spec.isF1 ? 0.42 : 0.56);
      const driftThrustBoost = absPreSlip > 0.16 ? 1.15 : 1.0;
      const gutterBoost = car.inGutter ? 1.08 : 1.0;
      accelF += spec.accel * powerCurve * driftThrustBoost * gutterBoost;
    }
    if (brakeInput > 0) {
      if (vForward > 18) {
        const aeroBrake = spec.isF1 ? (1 + (vForward / maxSpeed) * 0.55) : 1.0;
        accelF -= spec.brakePower * aeroBrake;
        car.braking = true;
      } else {
        accelF -= 280;
      }
    }
    if (handbrake) {
      accelF -= Math.sign(vForward) * Math.min(Math.abs(vForward) * 2.0, 145);
      car.braking = true;
    }

    const targetRotor = (car.braking && Math.abs(vForward) > 120) ? Math.min(1, Math.abs(vForward) / 420) : 0;
    car.rotorGlow += (targetRotor - car.rotorGlow) * Math.min(1, (targetRotor > car.rotorGlow ? 9.5 : 3.2) * dt);

    const dragCoeff = spec.isF1 ? 0.00026 : 0.00037;
    const drag = vForward * 0.30 + vForward * Math.abs(vForward) * dragCoeff;
    vForward = Math.max(-210, Math.min(maxSpeed + 45, vForward + (accelF - drag) * dt));

    // 5. Lateral Tire Grip + Speed-Scaled Aero Downforce
    const slipNow = Math.hypot(vForward, vLat) > 25 ? Math.atan2(vLat, Math.abs(vForward) + 12) : 0;
    const absSlip = Math.abs(slipNow);
    const hardCornering = !spec.isF1 && Math.abs(car.steer) > 0.55 && vForward > 200;

    let latGrip = spec.latGrip + (spec.downforce * Math.pow(Math.max(0, vForward) / maxSpeed, 1.35));
    if (handbrake) {
      latGrip = spec.hbGrip;
    } else if (absSlip > 0.11 || hardCornering) {
      const slideBlend = Math.min(1, Math.max((absSlip - 0.11) / 0.34, hardCornering ? 0.65 : 0));
      latGrip = (latGrip - 20) - slideBlend * spec.slideGripDrop;
      if (throttleInput > 0 && !spec.isF1) latGrip -= 35;
    }

    if (isRain) latGrip *= 0.78;
    if (car.inGutter) latGrip *= 1.42;

    const maxLatStep = latGrip * dt;
    vLat = Math.abs(vLat) <= maxLatStep ? 0 : vLat - Math.sign(vLat) * maxLatStep;
    vLat *= (1 - (spec.isF1 ? 0.75 : 0.32) * dt);

    car.vx = vForward * nfx + vLat * nrx;
    car.vy = vForward * nfy + vLat * nry;
    car.x += car.vx * dt;
    car.y += car.vy * dt;

    car.vForward = vForward;
    car.vLat = vLat;
    car.speed = Math.hypot(car.vx, car.vy);
    car.slipAngle = car.speed > 25 ? Math.atan2(car.vLat, Math.abs(car.vForward) + 12) : 0;

    const rollScale = spec.isF1 ? 0.25 : 1.0;
    const targetRoll = Math.max(-1, Math.min(1, ((car.vLat * 0.0032) - (car.angVel * 0.16)) * rollScale));
    car.bodyRoll += (targetRoll - car.bodyRoll) * Math.min(1, 9.5 * dt);

    // 5-Speed / 8-Speed Gearbox, RPM & Exhaust Backfire
    const absSpd = Math.abs(car.vForward);
    if (car.vForward < -15) {
      car.gear = 'R';
      car.rpmNorm = Math.min(0.92, 0.25 + (absSpd / 200) * 0.7);
    } else {
      const tops = spec.gears === 8
        ? [280, 440, 600, 770, 940, 1110, 1280, 1460]
        : [165, 300, 445, 590, 760].map(v => v * (maxSpeed / 750));

      let g = 1;
      for (let i = 0; i < tops.length - 1; i++) {
        if (absSpd > tops[i] * 0.91) g = i + 2;
      }
      car.gear = g;
      const gMin = g === 1 ? 0 : tops[g - 2] * (spec.isF1 ? 0.72 : 0.62);
      let rpm = 0.22 + ((absSpd - gMin) / Math.max(1, tops[g - 1] - gMin)) * 0.75;
      if (Math.abs(car.slipAngle) > 0.18 && throttleInput > 0) rpm += 0.12;
      car.rpmNorm = Math.max(0.18, Math.min(0.99, rpm));
    }

    const liftedAtHighRpm = car.prevThrottle > 0 && throttleInput === 0 && car.rpmNorm > 0.70;
    const shiftedGear = typeof car.gear === 'number' && typeof car.prevGear === 'number' && car.gear !== car.prevGear && car.speed > 175;
    if ((liftedAtHighRpm || shiftedGear) && car.backfireCooldown <= 0) {
      spawnBackfire(nfx, nfy, nrx, nry, spec.isF1);
      car.backfireCooldown = spec.isF1 ? 0.22 : 0.34;
    }
    car.prevGear = car.gear;
    car.prevThrottle = throttleInput;

    // Emit Glowing Night-Time Taillight / Brake Trails (60Hz cadence)
    if (car.speed > 55 && tickCount % 2 === 0) {
      const tailDist = spec.isF1 ? 23.5 : 21.5;
      const tailSpan = spec.isF1 ? 8.2 : 6.8;
      const intensity = car.braking ? 1.0 : (car.isDrifting ? 0.42 : Math.min(0.32, (car.speed / 650) * 0.28));
      const maxLife = car.braking ? 0.46 : 0.24;

      const tlx = car.x - nfx * tailDist - nrx * tailSpan;
      const tly = car.y - nfy * tailDist - nry * tailSpan;
      const trx = car.x - nfx * tailDist + nrx * tailSpan;
      const tryy = car.y - nfy * tailDist + nry * tailSpan;

      tailTrailL.push({ x: tlx, y: tly, life: maxLife, maxLife, intensity, braking: car.braking });
      tailTrailR.push({ x: trx, y: tryy, life: maxLife, maxLife, intensity, braking: car.braking });

      if (spec.isF1) {
        const blink = car.braking || (Math.floor(tickCount / 8) % 2 === 0 && throttleInput === 0);
        if (blink) {
          tailTrailC.push({
            x: car.x - nfx * 25.5,
            y: car.y - nfy * 25.5,
            life: 0.32,
            maxLife: 0.32,
            intensity: 1.0,
            braking: true
          });
        }
      }
    }

    // Spline Projection, Start Barricade & Exact 4-Corner OBB Guardrail Collision
    if (car.wallCooldown > 0) car.wallCooldown -= dt;
    let proj = findClosestTrackProjection(car.x, car.y, car.nearestArrayIdx);
    car.nearestArrayIdx = proj.arrayIdx;
    car.s = proj.s;
    car.latOffset = proj.latOffset;

    const minAllowedS = scoreState.startS - 92;
    if (activeNodes[0].id === 0 && car.s < minAllowedS) {
      const barNode = activeNodes[Math.min(activeNodes.length - 1, 24)];
      car.x = barNode.x + barNode.nx * proj.latOffset;
      car.y = barNode.y + barNode.ny * proj.latOffset;
      if (car.vy > 0) {
        car.vx *= 0.4;
        car.vy = 0;
      }
    }

    // Gutter Hook Detection (only on courses with Touge gutters or Unlimited mode)
    const courseHasGutters = gameMode === MODE_UNLIM || activeCourse.hasGutters;
    const wasInGutter = car.inGutter;
    if (courseHasGutters && Math.abs(proj.kappa) > GUTTER_KAPPA_MIN && car.speed > 130) {
      const innerSide = proj.kappa > 0 ? 1 : -1;
      const innerDistFromCenter = proj.latOffset * innerSide;
      car.inGutter = (innerDistFromCenter > proj.halfWidth - 26 && innerDistFromCenter < proj.halfWidth + 1);
    } else {
      car.inGutter = false;
    }

    if (car.inGutter && !wasInGutter) {
      audio.playGutterClunk();
      cam.shake = Math.max(cam.shake, 3.2);
      if (car.gutterPopupCooldown <= 0) {
        const lbl = (gameMode === MODE_TA && selectedCourseKey === 'NURBURGRING') ? 'KARUSSELL HOOK!' : 'GUTTER HOOK!';
        addPopup(car.x, car.y - 30, lbl, '#00f0ff');
        car.gutterPopupCooldown = 1.6;
      }
      if (runStarted) {
        scoreState.activeRaw += 120;
        scoreState.comboTimer = scoreState.maxComboTime;
      }
    }

    // Accurate 4-Corner Oriented Bounding Box Collision (Zero Barrier Breaking!)
    const obb = evaluateCarOBB(spec.halfLen, spec.halfWid, car.nearestArrayIdx);
    let hitSide = 0;
    let pen = 0;
    let hitCorner = null;

    if (obb.maxOverRight > 0 && obb.maxOverRight >= obb.maxOverLeft) {
      hitSide = 1;
      pen = obb.maxOverRight;
      hitCorner = obb.rightCorner;
    } else if (obb.maxOverLeft > 0) {
      hitSide = -1;
      pen = obb.maxOverLeft;
      hitCorner = obb.leftCorner;
    }

    if (hitSide !== 0 && hitCorner) {
      const cProj = hitCorner.proj;
      const wnX = cProj.nx * hitSide;
      const wnY = cProj.ny * hitSide;

      // Exact flush position correction so no corner ever pokes past the guardrail
      car.x -= wnX * pen;
      car.y -= wnY * pen;

      const vNorm = car.vx * wnX + car.vy * wnY;

      if (gameMode === MODE_UNLIM && vNorm > 175) {
        spawnSparks(hitCorner.wx, hitCorner.wy, wnX, wnY, 34);
        audio.playCrash(1.3);
        cam.shake = 18;
        failActiveDrift('CRASHED!');
        triggerUnlimitedCrash();
        return;
      }

      if (vNorm > 0) {
        // Crisp wall-glide along barrier tangent
        car.vx -= wnX * vNorm * 1.06;
        car.vy -= wnY * vNorm * 1.06;

        const isHeavyHit = vNorm > 145;
        const impact = Math.min(1, vNorm / 260);
        const damp = isHeavyHit ? (0.93 - impact * 0.10) : 0.992;
        car.vx *= damp;
        car.vy *= damp;

        // Gently align nose parallel to rail so corner doesn't dig back in
        car.angle = lerpAngle(car.angle, cProj.trackAngle, isHeavyHit ? 0.20 : 0.065);
        car.angVel *= isHeavyHit ? 0.45 : 0.80;

        if (vNorm > 42 && car.wallCooldown <= 0) {
          spawnSparks(hitCorner.wx, hitCorner.wy, wnX, wnY, isHeavyHit ? 16 : 6);
          audio.playCrash(isHeavyHit ? impact : impact * 0.42);
          cam.shake = Math.max(cam.shake, isHeavyHit ? (4 + impact * 7) : 2.2);
          if (isHeavyHit) failActiveDrift('HARD IMPACT!');
          car.wallCooldown = 0.14;
        }
      } else if (car.speed > 130 && tickCount % 6 === 0) {
        // Light rail-scrape sparks when sliding flush along guardrail
        spawnSparks(hitCorner.wx, hitCorner.wy, wnX, wnY, 3);
      }

      proj = findClosestTrackProjection(car.x, car.y, car.nearestArrayIdx);
      car.nearestArrayIdx = proj.arrayIdx;
      car.s = proj.s;
      car.latOffset = proj.latOffset;
    }

    // Drift Detection, Skid Marks & Tire Smoke / Rain Spray
    const absSlipNow = Math.abs(car.slipAngle);
    const driftingNow = (car.speed > 115 && absSlipNow > 0.15) || (handbrake && car.speed > 100 && absSlipNow > 0.09);
    car.isDrifting = driftingNow;

    const rlx = car.x - nfx * 16 - nrx * 8.5;
    const rly = car.y - nfy * 16 - nry * 8.5;
    const rrx = car.x - nfx * 16 + nrx * 8.5;
    const rry = car.y - nfy * 16 + nry * 8.5;

    if (driftingNow) {
      if (car.prevRearL && tickCount % 2 === 0) {
        const alpha = Math.min(0.68, 0.20 + absSlipNow * 0.58 + (handbrake ? 0.15 : 0)) * (isRain ? 0.55 : 1.0);
        addSkidSegment(car.prevRearL.x, car.prevRearL.y, rlx, rly, alpha);
        addSkidSegment(car.prevRearR.x, car.prevRearR.y, rrx, rry, alpha);
        car.prevRearL = { x: rlx, y: rly };
        car.prevRearR = { x: rrx, y: rry };
      } else if (!car.prevRearL) {
        car.prevRearL = { x: rlx, y: rly };
        car.prevRearR = { x: rrx, y: rry };
      }

      if (tickCount % 4 === 0) {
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
            maxLife: 0.68,
            wet: isRain
          });
        }
      }
    } else {
      car.prevRearL = { x: rlx, y: rly };
      car.prevRearR = { x: rrx, y: rry };
    }

    // Drift Scoring, Wall-Tap Callouts & Combo Multiplier
    if (runStarted) {
      if (driftingNow && car.vForward > 60) {
        const wallClearance = Math.max(0, obb.minClearance);
        const proxBonus = wallClearance < 18 ? 1.35 : 1.0;

        if (wallClearance < 16) {
          car.wallFlashTimer = 0.28;
          if (car.wallTapCooldown <= 0) {
            const label = wallClearance < 4 ? 'WALL KISS! 1.35x' : 'CLOSE CALL! 1.35x';
            addPopup(car.x, car.y - 36, label, '#ffe066');
            car.wallTapCooldown = 1.35;
          }
        }

        const gutterBonus = car.inGutter ? 1.25 : 1.0;
        scoreState.activeRaw += (absSlipNow * 310 + (Math.min(car.speed, 900) / 700) * 220) * proxBonus * gutterBonus * dt;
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

      tickCount++;
      runTime = tickCount * FIXED_DT;
      scoreState.distanceMeters = Math.max(scoreState.distanceMeters, Math.floor((car.s - scoreState.startS) / 14));

      if (gameMode === MODE_TA) {
        if (tickCount % GHOST_STRIDE === 0 && currentGhostRec.length <= 24000) {
          currentGhostRec.push([
            Math.round(car.x * 10) / 10,
            Math.round(car.y * 10) / 10,
            Math.round(car.angle * 1000) / 1000,
            car.isDrifting ? 1 : 0,
            Math.round(car.s)
          ]);
        }
        if (car.s >= activeCourse.finishS && car.prevS < activeCourse.finishS) {
          const frac = (activeCourse.finishS - car.prevS) / Math.max(0.001, car.s - car.prevS);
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
          if (completed > 0 && completed % 15 === 0) {
            showBannerToast(`TIER UP // ${completed} SECTORS CLEARED`, 'ROAD NARROWING & TIGHTENING!', 2200);
          } else {
            showBannerToast(`SECTOR ${scoreState.sectorsCleared}`, proj.sectorName, 1400);
          }
        }
      }
    }

    // Smooth Exponential Look-Ahead Camera
    const lookVelScale = spec.isF1 ? 0.28 : 0.31;
    const lookFwd = spec.isF1 ? 110 : 80;
    const targetCamX = car.x + car.vx * lookVelScale + Math.cos(car.angle) * lookFwd;
    const targetCamY = car.y + car.vy * lookVelScale + Math.sin(car.angle) * lookFwd;
    const camFollow = 1 - Math.exp(-9.0 * dt);
    cam.x += (targetCamX - cam.x) * camFollow;
    cam.y += (targetCamY - cam.y) * camFollow;

    const speedZoomDrop = Math.min(0.42, (car.speed / 1380) * 0.42);
    const targetZoom = 1.04 - speedZoomDrop;
    cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-4.0 * dt));
    cam.radarAngle = lerpAngle(cam.radarAngle, proj.trackAngle, 1 - Math.exp(-5.5 * dt));

    const screech = driftingNow ? Math.min(1, (absSlipNow - 0.10) * 1.4 + (handbrake ? 0.32 : 0)) : 0;
    audio.update(car.rpmNorm, throttleInput, screech, true, isRain, spec.audioPitch);

    stepParticles(dt);
  }

  // ==========================================================================
  // PACE-NOTE LOOKAHEAD DETECTOR
  // ==========================================================================
  function updatePaceNotes() {
    if (!paceNotesEnabled || overlayOpen || runFinished || runCrashed || !runStarted) {
      if (dom.paceNote) dom.paceNote.classList.remove('visible', 'danger');
      return;
    }

    const nodes = activeNodes;
    const startIdx = Math.min(nodes.length - 1, car.nearestArrayIdx + 10);
    const lookCount = Math.round(28 + (car.speed / 750) * 34);
    const endIdx = Math.min(nodes.length - 1, startIdx + lookCount);

    let maxPosK = 0;
    let maxNegK = 0;
    let firstDir = 0;

    for (let i = startIdx; i <= endIdx; i++) {
      const k = nodes[i].kappa;
      if (k > maxPosK) maxPosK = k;
      if (-k > maxNegK) maxNegK = -k;
      if (firstDir === 0 && Math.abs(k) > 0.0020) firstDir = Math.sign(k);
    }

    const peak = Math.max(maxPosK, maxNegK);
    if (peak < 0.0020) {
      dom.paceNote.classList.remove('visible', 'danger');
      return;
    }

    let arrow = '';
    let text = '';
    let danger = false;

    if (peak > 0.0037) {
      const isRight = (maxPosK >= maxNegK);
      arrow = isRight ? '»' : '«';
      text = isRight ? 'HAIRPIN RIGHT' : 'HAIRPIN LEFT';
      danger = true;
    } else if (maxPosK > 0.0020 && maxNegK > 0.0020) {
      arrow = firstDir > 0 ? '↱↰' : '↰↱';
      text = 'CHICANE / ESSES';
      danger = false;
    } else {
      const isRight = (maxPosK >= maxNegK);
      arrow = isRight ? '›' : '‹';
      text = isRight ? 'FAST RIGHT' : 'FAST LEFT';
      danger = false;
    }

    dom.pnArrow.textContent = arrow;
    dom.pnText.textContent = text;
    dom.paceNote.classList.add('visible');
    dom.paceNote.classList.toggle('danger', danger);
  }

  // ==========================================================================
  // ROAD SIGNS, BARRICADES, GANTRIES, GLOWING BRAKE TRAILS & CAR RENDERING
  // ==========================================================================
  function drawGlowingTailRibbon(trail) {
    if (trail.length < 2) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < trail.length; i++) {
      const p0 = trail[i - 1];
      const p1 = trail[i];
      if ((p1.x - p0.x) ** 2 + (p1.y - p0.y) ** 2 > 8000) continue;

      const t = Math.max(0, p1.life / p1.maxLife);
      const strength = t * p1.intensity;
      if (strength < 0.02) continue;

      ctx.strokeStyle = `rgba(255, 24, 58, ${strength * (p1.braking ? 0.42 : 0.24)})`;
      ctx.lineWidth = (p1.braking ? 11.5 : 6.0) * (0.35 + t * 0.65);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      ctx.strokeStyle = p1.braking
        ? `rgba(255, 165, 180, ${strength * 0.85})`
        : `rgba(255, 55, 85, ${strength * 0.55})`;
      ctx.lineWidth = (p1.braking ? 3.2 : 1.8) * (0.4 + t * 0.6);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawGateRoadPaint(node, isFinish) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(node.angle + Math.PI * 0.5);

    const hw = node.halfWidth;
    if (isFinish) {
      const sq = 12;
      const cols = Math.floor((hw * 2) / sq);
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < 2; r++) {
          ctx.fillStyle = (c + r) % 2 === 0 ? '#f0f4ff' : '#121620';
          ctx.fillRect(-hw + c * sq, -sq + r * sq, sq, sq);
        }
      }
    } else {
      ctx.fillStyle = 'rgba(240, 245, 255, 0.85)';
      ctx.fillRect(-hw + 4, -4, (hw - 4) * 2, 8);

      ctx.strokeStyle = 'rgba(255, 158, 44, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-26, 22, 52, 62);

      ctx.fillStyle = 'rgba(235, 242, 255, 0.22)';
      ctx.font = 'bold 18px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('START', 0, -24);
    }
    ctx.restore();
  }

  function drawRoadBarricade(node) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(node.angle + Math.PI * 0.5);

    const hw = node.halfWidth;
    const span = (hw - 8) * 2;

    ctx.strokeStyle = 'rgba(255, 180, 40, 0.20)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = -hw + 14; x < hw - 14; x += 22) {
      ctx.moveTo(x, 12);
      ctx.lineTo(x + 12, 34);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(-hw + 6, -6, span + 4, 16);

    ctx.save();
    ctx.beginPath();
    ctx.rect(-hw + 8, -7, span, 12);
    ctx.clip();
    ctx.fillStyle = '#e5a922';
    ctx.fillRect(-hw + 8, -7, span, 12);
    ctx.fillStyle = '#151820';
    for (let x = -hw - 16; x < hw + 16; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, -9);
      ctx.lineTo(x + 12, -9);
      ctx.lineTo(x + 2, 7);
      ctx.lineTo(x - 10, 7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = '#384354';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-hw + 8, -7, span, 12);

    for (const cx of [-hw * 0.62, -hw * 0.22, hw * 0.22, hw * 0.62]) {
      ctx.fillStyle = '#ff5a1f';
      ctx.beginPath();
      ctx.arc(cx, -16, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f2f6ff';
      ctx.beginPath();
      ctx.arc(cx, -16, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(performance.now() * 0.0045));
    for (const bx of [-hw * 0.55, hw * 0.55]) {
      ctx.fillStyle = '#ffaa22';
      ctx.beginPath();
      ctx.arc(bx, -1, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(bx, -1, 1, bx, -1, 24);
      g.addColorStop(0, `rgba(255, 165, 30, ${0.55 * pulse})`);
      g.addColorStop(1, 'rgba(255, 165, 30, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, -1, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawOverheadGantry(node, isFinish) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(node.angle + Math.PI * 0.5);

    const hw = node.halfWidth;
    const postX = hw + 13;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.40)';
    ctx.fillRect(-postX, 6, postX * 2, 14);

    ctx.fillStyle = '#5c6b80';
    ctx.fillRect(-postX - 5, -7, 10, 14);
    ctx.fillRect(postX - 5, -7, 10, 14);
    ctx.strokeStyle = '#9db0c9';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-postX - 5, -7, 10, 14);
    ctx.strokeRect(postX - 5, -7, 10, 14);

    ctx.fillStyle = '#2c3545';
    ctx.fillRect(-postX, -5, postX * 2, 10);
    ctx.strokeStyle = '#7e92ad';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-postX, -5, postX * 2, 10);

    const signW = isFinish ? 168 : 196;
    const signH = 28;
    const isGP = gameMode === MODE_TA && activeCourse.category === 'GP';
    ctx.fillStyle = isFinish ? '#101826' : (isGP ? '#172238' : '#0f5c3a');
    ctx.beginPath();
    ctx.roundRect(-signW * 0.5, -signH * 0.5, signW, signH, 4);
    ctx.fill();

    ctx.strokeStyle = isFinish ? '#00f0ff' : (isGP ? '#37e37b' : '#eef5ff');
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-signW * 0.5 + 2.5, -signH * 0.5 + 2.5, signW - 5, signH - 5, 2.5);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = isFinish
      ? `FINISH // ${activeCourse.name}`
      : (gameMode === MODE_TA ? `▲ ${activeCourse.name} ▲` : '▲ TOUGE SHUFFLE ▲');
    ctx.fillText(label, 0, 0.5);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glowColor = isFinish ? 'rgba(0, 240, 255, 0.22)' : 'rgba(255, 195, 95, 0.20)';
    for (const lx of [-signW * 0.34, signW * 0.34]) {
      const lg = ctx.createRadialGradient(lx, 0, 2, lx, 0, 34);
      lg.addColorStop(0, glowColor);
      lg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, 0, 34, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.restore();
  }

  function drawF1Sprite(braking, rotorGlow) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beamGrad = ctx.createLinearGradient(22, 0, 340, 0);
    beamGrad.addColorStop(0, 'rgba(235, 248, 255, 0.38)');
    beamGrad.addColorStop(1, 'rgba(235, 248, 255, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(24, -4);
    ctx.lineTo(340, -68);
    ctx.lineTo(340, 68);
    ctx.lineTo(24, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.roundRect(-26, -13, 52, 26, 6);
    ctx.fill();

    if (rotorGlow > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 78, 20, ${rotorGlow * 0.9})`;
      for (const [wx, wy] of [[14, -9], [14, 9], [-16, -9.5], [-16, 9.5]]) {
        ctx.beginPath();
        ctx.arc(wx, wy, 4.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.strokeStyle = '#384152';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(14, -10.5); ctx.lineTo(14, 10.5);
    ctx.moveTo(-16, -11.5); ctx.lineTo(-16, 11.5);
    ctx.stroke();

    const wheels = [
      { x: 10, y: -12.6, w: 9.5, h: 4.5 },
      { x: 10, y: 8.1, w: 9.5, h: 4.5 },
      { x: -20.5, y: -13.0, w: 10.5, h: 5.2 },
      { x: -20.5, y: 7.8, w: 10.5, h: 5.2 }
    ];
    for (const wh of wheels) {
      ctx.fillStyle = '#0e1016';
      ctx.beginPath();
      ctx.roundRect(wh.x, wh.y, wh.w, wh.h, 1.5);
      ctx.fill();
      ctx.strokeStyle = '#ff2a4b';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(wh.x + 2, wh.y + 0.8, wh.w - 4, wh.h - 1.6);
    }

    ctx.fillStyle = '#181d26';
    ctx.fillRect(21, -12.2, 4.5, 24.4);
    ctx.fillStyle = '#dc142c';
    ctx.fillRect(22, -12.5, 3, 2.2);
    ctx.fillRect(22, 10.3, 3, 2.2);

    ctx.fillStyle = '#12161f';
    ctx.beginPath();
    ctx.roundRect(-19, -9.0, 26, 18.0, 3);
    ctx.fill();

    ctx.fillStyle = '#dc142c';
    ctx.beginPath();
    ctx.moveTo(-18, -7.8);
    ctx.lineTo(4, -7.8);
    ctx.lineTo(10, -4.5);
    ctx.lineTo(25, -2.2);
    ctx.lineTo(25, 2.2);
    ctx.lineTo(10, 4.5);
    ctx.lineTo(4, 7.8);
    ctx.lineTo(-18, 7.8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(9, -1.3, 12, 2.6);

    ctx.fillStyle = '#0b0e14';
    ctx.beginPath();
    ctx.ellipse(-1, 0, 6.2, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffe033';
    ctx.beginPath();
    ctx.arc(-2.5, 0, 2.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#151a24';
    ctx.fillRect(-25.5, -10.5, 5.5, 21);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-24.5, -8.5, 2.2, 17);

    ctx.fillStyle = braking ? '#ff1e42' : '#9c162b';
    ctx.fillRect(-25.8, -10.2, 1.8, 3.6);
    ctx.fillRect(-25.8, 6.6, 1.8, 3.6);

    const fiaOn = braking || (Math.floor(tickCount / 8) % 2 === 0);
    if (fiaOn) {
      ctx.fillStyle = '#ff2244';
      ctx.fillRect(-26.0, -1.6, 2.2, 3.2);
    }

    if (braking) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-26, 0, 2, -29, 0, 32);
      brkGrad.addColorStop(0, 'rgba(255, 25, 60, 0.72)');
      brkGrad.addColorStop(1, 'rgba(255, 25, 60, 0)');
      ctx.fillStyle = brkGrad;
      ctx.beginPath();
      ctx.arc(-26, 0, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCarSprite(x, y, angle, roll, braking, isGhost, rotorGlow = 0) {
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

    const spec = CAR_PRESETS[selectedCarKey];
    if (spec.isF1) {
      drawF1Sprite(braking, rotorGlow);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beamGrad = ctx.createLinearGradient(18, 0, 260, 0);
    beamGrad.addColorStop(0, isRain ? 'rgba(220, 244, 255, 0.36)' : 'rgba(255, 244, 210, 0.30)');
    beamGrad.addColorStop(1, 'rgba(255, 244, 210, 0)');
    ctx.fillStyle = beamGrad;
    for (const yOff of [-7, 7]) {
      ctx.beginPath();
      ctx.moveTo(20, yOff);
      ctx.lineTo(260, yOff - 46);
      ctx.lineTo(260, yOff + 46);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.roundRect(-23, -12 + roll * 2, 46, 24, 5);
    ctx.fill();

    if (rotorGlow > 0.06) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 72, 24, ${rotorGlow * 0.75})`;
      for (const [wx, wy] of [[12, -11], [12, 11], [-13, -11], [-13, 11]]) {
        ctx.beginPath();
        ctx.arc(wx, wy, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.fillStyle = spec.trimColor;
    ctx.beginPath();
    ctx.roundRect(-22, -11, 44, 22, 3.5);
    ctx.fill();

    ctx.fillStyle = spec.bodyColor;
    ctx.fillRect(-18, -10.2, 36, 20.4);

    if (spec.stripe) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(-18, -10.6, 36, 1.8);
      ctx.fillRect(-18, 8.8, 36, 1.8);
    }

    ctx.fillStyle = '#fff5cc';
    ctx.fillRect(18, -9.2, 3.5, 4.5);
    ctx.fillRect(18, 4.7, 3.5, 4.5);

    const rShift = roll * 2.3;
    ctx.fillStyle = '#0d1320';
    ctx.beginPath();
    ctx.roundRect(-14, -8.4 + rShift * 0.6, 24, 16.8, 2);
    ctx.fill();

    ctx.fillStyle = spec.roofColor;
    ctx.fillRect(-10, -6.8 + rShift, 13, 13.6);

    ctx.strokeStyle = 'rgba(20, 26, 38, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(10, -7.2, 8, 14.4);

    if (spec.wing) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(-21.5, -10.4, 3.5, 20.8);
    }

    ctx.fillStyle = braking ? '#ff1e42' : '#8f1628';
    ctx.fillRect(-22.2, -9.5, 2.5, 5.5);
    ctx.fillRect(-22.2, 4.0, 2.5, 5.5);

    if (braking) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-23, 0, 2, -26, 0, 30);
      brkGrad.addColorStop(0, 'rgba(255, 30, 66, 0.65)');
      brkGrad.addColorStop(1, 'rgba(255, 30, 66, 0)');
      ctx.fillStyle = brkGrad;
      ctx.beginPath();
      ctx.arc(-23, 0, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function renderWorld(alpha) {
    const w = window.innerWidth;
    const h = window.innerHeight;

    ctx.fillStyle = isRain ? '#04070e' : '#060911';
    ctx.fillRect(0, 0, w, h);

    // Sub-frame interpolate car AND camera together so motion is silky smooth at any Hz
    const interpX = car.prevX + (car.x - car.prevX) * alpha;
    const interpY = car.prevY + (car.y - car.prevY) * alpha;
    const interpAngle = lerpAngle(car.prevAngle, car.angle, alpha);
    const interpRoll = car.prevBodyRoll + (car.bodyRoll - car.prevBodyRoll) * alpha;

    const interpCamX = cam.prevX + (cam.x - cam.prevX) * alpha;
    const interpCamY = cam.prevY + (cam.y - cam.prevY) * alpha;
    const interpZoom = cam.prevZoom + (cam.zoom - cam.prevZoom) * alpha;

    const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;
    const shakeY = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;

    ctx.save();
    ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
    ctx.scale(interpZoom, interpZoom);
    ctx.translate(-interpCamX, -interpCamY);

    const nodes = activeNodes;
    const iStart = Math.max(0, car.nearestArrayIdx - 90);
    const iEnd = Math.min(nodes.length - 1, car.nearestArrayIdx + 160);
    const isGPCourse = gameMode === MODE_TA && activeCourse.category === 'GP';
    const hasGutters = gameMode === MODE_UNLIM || activeCourse.hasGutters;

    const overheadGantries = [];

    if (iEnd > iStart + 1) {
      // 1. Dark Forested / Circuit Run-Off Shoulder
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
      ctx.fillStyle = isGPCourse ? (isRain ? '#0a1410' : '#0f1b15') : (isRain ? '#080e17' : '#0c131d');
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
      ctx.fillStyle = isRain ? '#131924' : '#1d222c';
      ctx.fill();

      // 3. Road Markings: Touge Dashed Centerline OR FIA White Track Limits
      if (isGPCourse) {
        ctx.strokeStyle = 'rgba(230, 238, 250, 0.45)';
        ctx.lineWidth = 2.2;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          for (let i = iStart; i <= iEnd; i++) {
            const n = nodes[i];
            const lx = n.x + n.nx * side * (n.halfWidth - 6);
            const ly = n.y + n.ny * side * (n.halfWidth - 6);
            if (i === iStart) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
          }
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = isRain ? 'rgba(225, 165, 52, 0.42)' : 'rgba(225, 158, 42, 0.52)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = iStart; i < iEnd; i++) {
          if (Math.floor(nodes[i].id / 2) % 2 === 0) {
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[i + 1].x, nodes[i + 1].y);
          }
        }
        ctx.stroke();
      }

      // 4. Apex Curbs & Inner Drainage Gutters / FIA Red-White Kerbs
      for (let i = iStart; i < iEnd; i++) {
        const n0 = nodes[i];
        const n1 = nodes[i + 1];
        const absK = Math.abs(n0.kappa);
        if (absK > 0.0012) {
          const innerSide = n0.kappa > 0 ? 1 : -1;

          if (hasGutters && absK > GUTTER_KAPPA_MIN) {
            ctx.lineWidth = 14;
            ctx.strokeStyle = '#090d14';
            ctx.beginPath();
            ctx.moveTo(n0.x + n0.nx * innerSide * (n0.halfWidth - 11), n0.y + n0.ny * innerSide * (n0.halfWidth - 11));
            ctx.lineTo(n1.x + n1.nx * innerSide * (n1.halfWidth - 11), n1.y + n1.ny * innerSide * (n1.halfWidth - 11));
            ctx.stroke();

            ctx.lineWidth = 2;
            ctx.strokeStyle = (n0.id % 2 === 0) ? 'rgba(0, 240, 255, 0.36)' : 'rgba(130, 155, 185, 0.25)';
            ctx.beginPath();
            ctx.moveTo(n0.x + n0.nx * innerSide * (n0.halfWidth - 18), n0.y + n0.ny * innerSide * (n0.halfWidth - 18));
            ctx.lineTo(n1.x + n1.nx * innerSide * (n1.halfWidth - 18), n1.y + n1.ny * innerSide * (n1.halfWidth - 18));
            ctx.stroke();
          }

          // Inner apex kerb
          ctx.lineWidth = isGPCourse ? 8 : 6;
          ctx.strokeStyle = (n0.id % 2 === 0) ? '#e03838' : '#e8eef7';
          ctx.beginPath();
          ctx.moveTo(n0.x + n0.nx * innerSide * (n0.halfWidth - 4), n0.y + n0.ny * innerSide * (n0.halfWidth - 4));
          ctx.lineTo(n1.x + n1.nx * innerSide * (n1.halfWidth - 4), n1.y + n1.ny * innerSide * (n1.halfWidth - 4));
          ctx.stroke();

          // GP outer exit kerb
          if (isGPCourse && absK > 0.0018) {
            const outerSide = -innerSide;
            ctx.lineWidth = 7;
            ctx.strokeStyle = (n0.id % 2 === 0) ? '#e8eef7' : '#e03838';
            ctx.beginPath();
            ctx.moveTo(n0.x + n0.nx * outerSide * (n0.halfWidth - 3.5), n0.y + n0.ny * outerSide * (n0.halfWidth - 3.5));
            ctx.lineTo(n1.x + n1.nx * outerSide * (n1.halfWidth - 3.5), n1.y + n1.ny * outerSide * (n1.halfWidth - 3.5));
            ctx.stroke();
          }
        }
      }

      // 5. Road Surface Gate Paint & Barricades
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        if (!n.marker) continue;
        if (n.marker === 'START_BARRICADE' || n.marker === 'END_BARRICADE') {
          drawRoadBarricade(n);
        } else if (n.marker === 'START_GANTRY') {
          drawGateRoadPaint(n, false);
          overheadGantries.push({ node: n, isFinish: false });
        } else if (n.marker === 'FINISH_GANTRY') {
          drawGateRoadPaint(n, true);
          overheadGantries.push({ node: n, isFinish: true });
        }
      }

      // 6. Persistent Tire Skid Marks
      ctx.strokeStyle = '#090b10';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      const skidCount = skidMarks.length;
      const isRingFull = skidCount === MAX_SKIDS;
      for (let i = 0; i < skidCount; i++) {
        const s = skidMarks[i];
        if (Math.abs(s.x1 - interpCamX) > 1600 || Math.abs(s.y1 - interpCamY) > 1300) continue;
        let fade = 1;
        if (isRingFull) {
          const ageNorm = ((i - skidWriteIdx + MAX_SKIDS) % MAX_SKIDS) / MAX_SKIDS;
          fade = Math.min(1, ageNorm * 4.0);
        }
        ctx.globalAlpha = s.alpha * fade;
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // 7. Steel Guardrails & Corner Reflectors
      for (const side of [-1, 1]) {
        ctx.strokeStyle = 'rgba(145, 165, 192, 0.78)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let i = iStart; i <= iEnd; i++) {
          const n = nodes[i];
          const gx = n.x + n.nx * side * (n.halfWidth + 2);
          const gy = n.y + n.ny * side * (n.halfWidth + 2);
          if (i === iStart) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
        }
        ctx.stroke();

        for (let i = iStart; i <= iEnd; i += 2) {
          const n = nodes[i];
          const px = n.x + n.nx * side * (n.halfWidth + 4.5);
          const py = n.y + n.ny * side * (n.halfWidth + 4.5);
          const isOuterBend = Math.abs(n.kappa) > 0.0020 && Math.sign(n.kappa) !== side;
          ctx.fillStyle = isOuterBend ? '#ff7b29' : '#3d4a5c';
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }
      }

      // 8. Mountain Pine Tree Silhouettes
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

    // 9. Mode A Cyan Ghost Car & Light Ribbon (60Hz frames smoothly interpolated)
    const activeRec = getActiveCourseRecord();
    if (gameMode === MODE_TA && activeRec.ghost && activeRec.ghost.length > 0) {
      const gArr = activeRec.ghost;
      const gFloat = (tickCount + alpha) / GHOST_STRIDE;
      const gIdx = Math.min(gArr.length - 1, Math.floor(gFloat));
      const gNext = Math.min(gArr.length - 1, gIdx + 1);
      const gSub = gFloat - Math.floor(gFloat);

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
      const gx = runStarted ? f0[0] + (f1[0] - f0[0]) * gSub : f0[0];
      const gy = runStarted ? f0[1] + (f1[1] - f0[1]) * gSub : f0[1];
      const ga = runStarted ? lerpAngle(f0[2], f1[2], gSub) : f0[2];
      drawCarSprite(gx, gy, ga, 0, false, true);
    }

    // 10. Expanding Tire Smoke / Rain Spray
    for (const p of smokeParticles) {
      const t = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.wet
        ? `rgba(170, 210, 245, ${p.alpha * t * 0.85})`
        : `rgba(215, 226, 240, ${p.alpha * t})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 11. Glowing Night-Time Brake & Taillight Trails
    drawGlowingTailRibbon(tailTrailL);
    drawGlowingTailRibbon(tailTrailR);
    drawGlowingTailRibbon(tailTrailC);

    // 12. Exhaust Backfire Flames
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of flameParticles) {
      const t = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.blueCore
        ? `rgba(120, 220, 255, ${t * 0.9})`
        : `rgba(255, 130, 30, ${t * 0.9})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 13. Player Car
    drawCarSprite(interpX, interpY, interpAngle, interpRoll, car.braking, false, car.rotorGlow);

    // 14. Overhead Road Sign Gantries
    for (const g of overheadGantries) {
      drawOverheadGantry(g.node, g.isFinish);
    }

    // 15. Guardrail Sparks
    ctx.lineWidth = 2;
    for (const p of sparkParticles) {
      const t = Math.max(0, p.life / p.maxLife);
      ctx.strokeStyle = t > 0.5 ? '#fff7cc' : '#ff8c24';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
      ctx.stroke();
    }

    // 16. Sodium-Vapor / Floodlight Pools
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

      const radius = isRain ? 205 : 175;
      const grad = ctx.createRadialGradient(poolX, poolY, 8, poolX, poolY, radius);
      grad.addColorStop(0, isGPCourse ? 'rgba(210, 235, 255, 0.22)' : (isRain ? 'rgba(255, 180, 80, 0.30)' : 'rgba(255, 166, 52, 0.24)'));
      grad.addColorStop(0.55, isRain ? 'rgba(130, 190, 255, 0.11)' : 'rgba(255, 140, 32, 0.08)');
      grad.addColorStop(1, 'rgba(255, 130, 20, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(poolX, poolY, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isGPCourse ? '#e6f4ff' : '#ffd28a';
      ctx.beginPath();
      ctx.arc(poleX, poleY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 17. Floating Callouts
    ctx.font = 'italic 900 15px "Courier New", monospace';
    ctx.textAlign = 'center';
    for (const p of floatingPopups) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // 18. Midnight Rain Viewport Overlay
    if (isRain) {
      ctx.save();
      ctx.strokeStyle = 'rgba(185, 220, 255, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const r of rainDrops) {
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x - r.len * 0.24, r.y + r.len);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function renderMinimap() {
    const mw = miniCanvas.width;
    const mh = miniCanvas.height;
    miniCtx.clearRect(0, 0, mw, mh);

    if (gameMode === MODE_TA) {
      const b = activeCourse.bounds;
      const pad = 14;
      const spanX = Math.max(1, b.maxX - b.minX);
      const spanY = Math.max(1, b.maxY - b.minY);
      const scale = Math.min((mw - pad * 2) / spanX, (mh - pad * 2) / spanY);
      const offX = (mw - spanX * scale) * 0.5 - b.minX * scale;
      const offY = (mh - spanY * scale) * 0.5 - b.minY * scale;

      miniCtx.strokeStyle = 'rgba(160, 180, 210, 0.45)';
      miniCtx.lineWidth = 2.4;
      miniCtx.beginPath();
      const step = activeCourse.nodes.length > 600 ? 3 : 2;
      for (let i = 0; i < activeCourse.nodes.length; i += step) {
        const n = activeCourse.nodes[i];
        const x = n.x * scale + offX;
        const y = n.y * scale + offY;
        if (i === 0) miniCtx.moveTo(x, y); else miniCtx.lineTo(x, y);
      }
      miniCtx.stroke();

      const fn = activeCourse.nodes[activeCourse.finishNodeIdx];
      miniCtx.fillStyle = '#fff';
      miniCtx.fillRect(fn.x * scale + offX - 3, fn.y * scale + offY - 3, 6, 6);

      const rec = getActiveCourseRecord();
      if (rec.ghost && rec.ghost.length > 0) {
        const gIdx = Math.min(rec.ghost.length - 1, Math.floor(tickCount / GHOST_STRIDE));
        const gf = rec.ghost[gIdx];
        miniCtx.fillStyle = '#00f0ff';
        miniCtx.beginPath();
        miniCtx.arc(gf[0] * scale + offX, gf[1] * scale + offY, 3.2, 0, Math.PI * 2);
        miniCtx.fill();
      }

      miniCtx.fillStyle = selectedCarKey === 'F1' ? '#ff2e55' : '#ff9e2c';
      miniCtx.beginPath();
      miniCtx.arc(car.x * scale + offX, car.y * scale + offY, 4, 0, Math.PI * 2);
      miniCtx.fill();

    } else {
      const radarScale = 0.021;
      miniCtx.save();
      miniCtx.translate(mw * 0.5, mh * 0.80);
      miniCtx.rotate(-cam.radarAngle - Math.PI * 0.5);

      const startI = Math.max(0, car.nearestArrayIdx - 18);
      const endI = Math.min(activeNodes.length - 1, car.nearestArrayIdx + 280);

      miniCtx.lineWidth = 3.2;
      for (let i = startI; i < endI; i += 2) {
        const n0 = activeNodes[i];
        const n1 = activeNodes[Math.min(endI, i + 2)];
        const sharp = Math.abs(n0.kappa);
        miniCtx.strokeStyle = sharp > 0.0036 ? '#ff2e55' : (sharp > 0.0017 ? '#ff9e2c' : 'rgba(190, 215, 245, 0.65)');
        miniCtx.beginPath();
        miniCtx.moveTo((n0.x - car.x) * radarScale, (n0.y - car.y) * radarScale);
        miniCtx.lineTo((n1.x - car.x) * radarScale, (n1.y - car.y) * radarScale);
        miniCtx.stroke();
      }

      miniCtx.fillStyle = selectedCarKey === 'F1' ? '#ff2e55' : '#00f0ff';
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

      const rec = getActiveCourseRecord();
      if (rec.ghost && rec.ghost.length > 0 && runStarted) {
        const gIdx = Math.min(rec.ghost.length - 1, Math.floor(tickCount / GHOST_STRIDE));
        const gf = rec.ghost[gIdx];
        if (gf.length >= 5) {
          dom.deltaRow.style.display = 'flex';
          const rawDelta = (gf[4] - car.s) / Math.max(260, car.speed);
          scoreState.smoothedDelta += (rawDelta - scoreState.smoothedDelta) * 0.14;
          const d = scoreState.smoothedDelta;
          const sign = d <= 0 ? '-' : '+';
          dom.valDelta.textContent = `${sign}${Math.abs(d).toFixed(2)}s`;
          dom.valDelta.className = d <= 0 ? 'stat-val ahead' : 'stat-val behind';
        } else {
          dom.deltaRow.style.display = 'none';
        }
      } else {
        dom.deltaRow.style.display = 'none';
      }
    } else {
      const cleared = Math.max(0, scoreState.sectorsCleared - 1);
      dom.valPrimary.textContent = `${cleared} (${(scoreState.distanceMeters / 1000).toFixed(1)}KM)`;
      dom.valTertiary.textContent = scoreState.totalScore.toLocaleString();
      dom.deltaRow.style.display = 'none';
    }

    const hasActiveCombo = scoreState.activeRaw >= 10 && scoreState.comboTimer > 0;
    dom.driftPanel.classList.toggle('inactive', !hasActiveCombo);
    dom.driftPanel.classList.toggle('active-pulse', car.isDrifting && hasActiveCombo);
    dom.driftPanel.classList.toggle('wall-flash', car.wallFlashTimer > 0);

    const displayLive = Math.round(scoreState.activeRaw * scoreState.multiplier);
    dom.activeDriftVal.textContent = `+${displayLive.toLocaleString()}`;
    dom.multVal.textContent = `${scoreState.multiplier}x`;
    dom.multVal.classList.toggle('maxed', scoreState.multiplier >= 5);
    dom.driftStatusLbl.textContent = car.inGutter ? 'GUTTER HOOK!' : (car.isDrifting ? 'DRIFTING!' : 'CHAIN WINDOW');

    let multPct = 100;
    if (scoreState.multiplier < 5) {
      const low = MULT_THRESHOLDS[scoreState.multiplier - 1];
      const high = MULT_THRESHOLDS[scoreState.multiplier];
      multPct = Math.min(100, Math.max(0, ((scoreState.activeRaw - low) / (high - low)) * 100));
    }
    dom.multProgressFill.style.width = `${multPct}%`;
    dom.comboTimerFill.style.width = `${Math.max(0, (scoreState.comboTimer / scoreState.maxComboTime) * 100)}%`;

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

    updatePaceNotes();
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

    if (overlayOpen) {
      if (code === 'Digit1') selectCar('AE86');
      else if (code === 'Digit2') selectCar('RX7');
      else if (code === 'Digit3') selectCar('GTR');
      else if (code === 'Digit4') selectCar('F1');
    }

    if (code === 'KeyT') {
      setWeather(!isRain, !overlayOpen);
    } else if (code === 'KeyR') {
      dom.resultBanner.classList.remove('visible', 'crash');
      overlayOpen = false;
      dom.overlay.classList.add('hidden');
      resetRun();
      showBannerToast('QUICK RESTART', 'HOLD GAS TO LAUNCH', 1400);
    } else if (code === 'KeyM') {
      const nextMode = gameMode === MODE_TA ? MODE_UNLIM : MODE_TA;
      setMode(nextMode, !overlayOpen);
    } else if (code === 'Escape' || code === 'KeyP') {
