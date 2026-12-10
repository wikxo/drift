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

  // 120Hz sub-stepped physics + full camera/car sub-frame interpolation for butter-smooth motion
  const FIXED_DT = 1 / 120;
  const GHOST_STRIDE = 2; // Record ghost at 60Hz (every 2nd physics step)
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
      halfLen: 22.0, // Exact visual sprite half-length (px)
      halfWid: 11.0, // Exact visual sprite half-width (px)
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
      halfLen: 25.5, // Matches front/rear wings of F1 sprite
      halfWid: 12.8, // Matches wide open-wheel F1 track width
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

  // Both current and previous camera state are tracked so camera interpolates in lockstep with the car!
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

  // Exact 4-Corner Oriented Bounding Box (OBB) Check Against Spline Guardrails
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
      [ halfLen,  halfWid], // Front-Right
      [ halfLen, -halfWid], // Front-Left
      [-halfLen,  halfWid], // Rear-Right
      [-halfLen, -halfWid]  // Rear-Left
    ];

    for (let i = 0; i < 4; i++) {
      const lx = corners[i][0];
      const ly = corners[i][1];
      const wx = car.x + fx * lx + rx * ly;
      const wy = car.y + fy * lx + ry * ly;
      const p = findClosestTrackProjection(wx, wy, hintIdx);
      // Visual guardrail beam sits at halfWidth + 2; inner rail face is exact halfWidth
      const railLimit = p.halfWidth;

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
    if (car.backfireCooldown > 0
