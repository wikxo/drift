import {
  NODE_STEP,
  PASS_AXIS,
  COURSE_ORDER,
  SECTOR_POOL,
  isDailyCourseId,
  getDailyCourseId,
  getMsUntilNextDailyReset,
  formatDailyCountdown,
  formatDailyDateLabel,
  TougeAudio,
  TrackBuilder,
  getCourse,
  buildRivalBattleCourse
} from './track.js';
import {
  LEGACY_LEADERBOARD_KEY,
  ONLINE_RESET_FLAG_KEY,
  CALLSIGN_STORAGE_KEY,
  LOCAL_PB_STORAGE_KEY,
  GHOST_PREFS_STORAGE_KEY,
  GFX_QUALITY_STORAGE_KEY,
  CAR_TIERS,
  CAR_META,
  formatTime,
  buildEntryDocId,
  sanitizeDriverName,
  sanitizeGhost,
  sanitizeLocalPbStore,
  recordLocalPersonalBest,
  getEffectivePersonalCourseStats,
  getTierSummary,
  groupLeaderboardByTier,
  isTopFiveInClass,
  computeGhostDelta,
  clampStartBarricadePos,
  computeUnlimitedAtmosphere,
  computeTimeAttackAtmosphere,
  stepWeatherDynamics,
  packKeyMask,
  unpackKeyMask,
  sampleReplayFrame,
  computeReplayCamera
} from './leaderboard.js';
import {
  auth,
  formatAuthError,
  isCurrentUserAdmin,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  subscribeToCourseLeaderboard,
  submitOnlineLeaderboardRun,
  deleteUserCourseEntries,
  adminResetCourseLeaderboard,
  fetchCourseWorldRecordGhost,
  uploadCourseWorldRecordGhost,
  fetchLeaderboardRunReplay,
  uploadLeaderboardRunReplay
} from './firebase.js';
import {
  DAMAGE_STORAGE_KEY,
  FIRE_FAIL_SECONDS,
  createCarStatus,
  applyImpactDamage,
  stepCarStatusThermals,
  computeDamageEffects
} from './damage.js';
import {
  RIVAL_RECORDS_STORAGE_KEY,
  pickTougeRival,
  createBattleState,
  createRivalState,
  stepRivalAI,
  applyCarToCarCollision,
  stepBattleTimers,
  evaluateBattleOutcome
} from './rival.js';
import {
  TUNING_STORAGE_KEY,
  SUSPENSION_OPTIONS,
  TIRE_OPTIONS,
  TRANSMISSION_OPTIONS,
  BODYKIT_OPTIONS,
  WING_OPTIONS,
  HOOD_OPTIONS,
  PAINT_OPTIONS,
  UNDERGLOW_OPTIONS,
  createDefaultCarBuild,
  sanitizeCarBuild,
  sanitizeCustomStore,
  hasCustomMods,
  getBuildSummary,
  applyTuningToSpec
} from './tuning.js';

const FIXED_DT = 1 / 120;
const GHOST_STRIDE = 2; // 60Hz ghost frames
const REPLAY_STRIDE = 4; // 30Hz instant replay frames
const MODE_TA = 'TIME_ATTACK';
const MODE_BATTLE = 'RIVAL_BATTLE';
const MODE_DAILY = 'DAILY';
const MODE_UNLIM = 'UNLIMITED';
const MULT_THRESHOLDS = [0, 500, 1450, 2900, 4900];
const GUTTER_KAPPA_MIN = 0.0024;

const CAR_ORDER = ['AE86', 'RX7', 'GTR', 'QUATTRO', 'GT3RS', 'AMGGT3', 'JESKO', 'VALKYRIE', 'F1', 'ZXRR'];
const CAR_PRESETS = {
  AE86: {
    short: 'AE86', name: 'AE86 Trueno', tier: 'TOUGE', topKmh: 184,
    tagline: 'Balanced · Agile',
    summary: 'FR · 5-Speed · Lightweight Touge Legend · Balanced Drift',
    stats: { speed: 52, accel: 56, grip: 66, drift: 82 },
    maxSpeed: 750, accel: 590, brakePower: 720, turnRate: 1.98, steerRate: 5.2,
    latGrip: 780, slideGripDrop: 355, hbGrip: 245, driftKick: 1.85, downforce: 0,
    wetGripRetention: 0.78,
    gears: 5, audioPitch: 1.0, isF1: false, halfLen: 22.0, halfWid: 11.0,
    bodyColor: '#eef2f9', roofColor: '#dfe6f2', trimColor: '#181c24', stripe: true, wing: false
  },
  RX7: {
    short: 'RX-7', name: 'RX-7 FD3S', tier: 'TOUGE', topKmh: 189,
    tagline: 'High-Angle Drift',
    summary: 'FR Rotary · 5-Speed · Loose Rear · Extreme Drift Angle',
    stats: { speed: 55, accel: 60, grip: 62, drift: 96 },
    maxSpeed: 770, accel: 615, brakePower: 740, turnRate: 2.08, steerRate: 5.5,
    latGrip: 710, slideGripDrop: 385, hbGrip: 210, driftKick: 2.18, downforce: 0,
    wetGripRetention: 0.76,
    gears: 5, audioPitch: 1.16, isF1: false, halfLen: 22.0, halfWid: 11.0,
    bodyColor: '#ffd43b', roofColor: '#f0be1c', trimColor: '#1a1c22', stripe: false, wing: true
  },
  GTR: {
    short: 'GT-R', name: 'GT-R R32', tier: 'TOUGE', topKmh: 198,
    tagline: 'AWD Grip · Speed',
    summary: 'AWD Twin-Turbo · 5-Speed · Rail Grip · Controlled Drift',
    stats: { speed: 59, accel: 65, grip: 74, drift: 70 },
    maxSpeed: 810, accel: 655, brakePower: 790, turnRate: 1.94, steerRate: 5.4,
    latGrip: 895, slideGripDrop: 285, hbGrip: 285, driftKick: 1.52, downforce: 180,
    wetGripRetention: 0.84,
    gears: 5, audioPitch: 0.94, isF1: false, halfLen: 22.0, halfWid: 11.0,
    bodyColor: '#6f7c8c', roofColor: '#8795a6', trimColor: '#151922', stripe: false, wing: true
  },
  QUATTRO: {
    short: 'S1', stripName: 'Quattro S1', name: 'Audi Sport Quattro S1', tier: 'GT3', topKmh: 232,
    tagline: 'Group B · Wet Grip',
    summary: 'AWD Group B · 6-Speed Turbo Flutter · Dominant Rain Grip',
    stats: { speed: 68, accel: 76, grip: 82, drift: 84 },
    maxSpeed: 945, accel: 855, brakePower: 920, turnRate: 2.12, steerRate: 6.1,
    latGrip: 970, slideGripDrop: 255, hbGrip: 265, driftKick: 1.94, downforce: 280,
    wetGripRetention: 0.96,
    gears: 6, audioPitch: 1.08, isF1: false, isRally: true, halfLen: 21.2, halfWid: 11.4,
    bodyColor: '#f4f6fa', roofColor: '#f4f6fa', trimColor: '#181c24', stripe: false, wing: true
  },
  GT3RS: {
    short: '911 GT3', stripName: '911 GT3 R', name: 'Porsche 911 GT3 R', tier: 'GT3', topKmh: 268,
    tagline: 'GT3 · Razor Apex',
    summary: 'RR Flat-6 · 6-Speed Sequential · High Downforce · Precision Apex',
    stats: { speed: 77, accel: 81, grip: 88, drift: 72 },
    maxSpeed: 1095, accel: 960, brakePower: 1180, turnRate: 2.28, steerRate: 7.2,
    latGrip: 1240, slideGripDrop: 245, hbGrip: 330, driftKick: 1.56, downforce: 640,
    wetGripRetention: 0.84,
    gears: 6, audioPitch: 1.38, isF1: false, isGT3: true, gt3Model: 'PORSCHE',
    halfLen: 22.8, halfWid: 12.0,
    bodyColor: '#22c55e', roofColor: '#15803d', accentColor: '#f8fafc', trimColor: '#111622', stripe: true, wing: true
  },
  AMGGT3: {
    short: 'AMG GT3', stripName: 'AMG GT3 Evo', name: 'Mercedes-AMG GT3 Evo', tier: 'GT3', topKmh: 276,
    tagline: 'GT3 V8 · Endurance',
    summary: 'FR 6.2L V8 · 6-Speed Sequential · Wide Stance · Power Oversteer',
    stats: { speed: 80, accel: 83, grip: 84, drift: 79 },
    maxSpeed: 1125, accel: 990, brakePower: 1150, turnRate: 2.18, steerRate: 6.9,
    latGrip: 1180, slideGripDrop: 275, hbGrip: 310, driftKick: 1.72, downforce: 610,
    wetGripRetention: 0.83,
    gears: 6, audioPitch: 0.86, isF1: false, isGT3: true, gt3Model: 'AMG',
    halfLen: 23.6, halfWid: 12.2,
    bodyColor: '#94a3b8', roofColor: '#64748b', accentColor: '#14b8a6', trimColor: '#111622', stripe: true, wing: true
  },
  JESKO: {
    short: 'JESKO', stripName: 'Jesko Absolut', name: 'Koenigsegg Jesko Absolut', tier: 'HYPER', topKmh: 332,
    tagline: '332 km/h · Longtail',
    summary: 'MR Twin-Turbo V8 · 9-Speed LST · Low-Drag Vmax Monster',
    stats: { speed: 95, accel: 94, grip: 88, drift: 72 },
    maxSpeed: 1355, accel: 1340, brakePower: 1520, turnRate: 2.48, steerRate: 8.6,
    latGrip: 1540, slideGripDrop: 255, hbGrip: 420, driftKick: 1.54, downforce: 1020,
    wetGripRetention: 0.80,
    gears: 9, audioPitch: 1.52, isF1: false, isHyper: true, hyperModel: 'JESKO',
    halfLen: 24.4, halfWid: 12.4,
    bodyColor: '#f97316', roofColor: '#111622', accentColor: '#fed7aa', trimColor: '#0f172a', stripe: false, wing: false
  },
  VALKYRIE: {
    short: 'VALKYRIE', stripName: 'Valkyrie AMR', name: 'Aston Martin Valkyrie AMR', tier: 'HYPER', topKmh: 318,
    tagline: 'Cosworth V12 · Aero',
    summary: 'MR 6.5L V12 · 7-Speed · Venturi Ground-Effect Track Hypercar',
    stats: { speed: 91, accel: 92, grip: 95, drift: 64 },
    maxSpeed: 1298, accel: 1310, brakePower: 1680, turnRate: 2.66, steerRate: 9.8,
    latGrip: 1740, slideGripDrop: 225, hbGrip: 460, driftKick: 1.38, downforce: 1360,
    wetGripRetention: 0.82,
    gears: 7, audioPitch: 2.04, isF1: false, isHyper: true, hyperModel: 'VALKYRIE',
    halfLen: 24.8, halfWid: 12.6,
    bodyColor: '#84cc16', roofColor: '#0f172a', accentColor: '#ecfccb', trimColor: '#0c121e', stripe: false, wing: true
  },
  F1: {
    short: 'F1-V10', stripName: 'F1-V10 Troll', name: 'F1-V10 Troll Spec', tier: 'PROTO', topKmh: 350,
    tagline: '350 km/h · F1 Aero',
    summary: 'Open-Wheel V10 · 8-Speed · 0–200 in 2.1s · Maximum Downforce',
    stats: { speed: 100, accel: 100, grip: 100, drift: 58 },
    maxSpeed: 1430, accel: 1520, brakePower: 1950, turnRate: 2.85, steerRate: 11.5,
    latGrip: 1950, slideGripDrop: 240, hbGrip: 520, driftKick: 1.35, downforce: 1650,
    wetGripRetention: 0.78,
    gears: 8, audioPitch: 2.32, isF1: true, halfLen: 25.5, halfWid: 12.8,
    bodyColor: '#dc142c', roofColor: '#11151d', trimColor: '#11151d', stripe: false, wing: true
  },
  ZXRR: {
    short: 'ZX-RR', stripName: 'ZX-RR MotoGP', name: 'Kawasaki ZX-RR MotoGP', tier: 'PROTO', topKmh: 342,
    tagline: '62° Lean Physics',
    summary: 'MotoGP Inline-4 · 6-Speed · 62° Lean Cornering · Planted TC',
    stats: { speed: 98, accel: 97, grip: 94, drift: 48 },
    maxSpeed: 1395, accel: 1460, brakePower: 1560, turnRate: 2.75, steerRate: 6.8,
    latGrip: 2600, slideGripDrop: 160, hbGrip: 760, driftKick: 1.05, downforce: 1100,
    wetGripRetention: 0.88,
    gears: 6, audioPitch: 1.92, isF1: false, isBike: true,
    halfLen: 18.5, halfWid: 5.2,
    bodyColor: '#39e75f', roofColor: '#12161f', trimColor: '#10141c', stripe: false, wing: false
  }
};

function loadStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveStorage(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

function removeStorage(key) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

function getLegacyCourseStorageKeys(courseId) {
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

function getCarGhostStorageKey(courseId, carKey) {
  return `touge_ta_ghost_${courseId.toLowerCase()}_${carKey.toLowerCase()}_v4`;
}

  function lerpAngle(a, b, t) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  // ==========================================================================
  // CANVAS, GRAPHICS QUALITY, PRE-BAKED SPRITES, AUDIO & DOM REFERENCES
  // ==========================================================================
  const canvas = document.getElementById('gameCanvas');
  const mainCtx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
  let ctx = mainCtx;
  const miniCanvas = document.getElementById('minimapCanvas');
  const miniCtx = miniCanvas.getContext('2d');
  const carStatusCanvas = document.getElementById('carStatusCanvas');
  const carStatusCtx = carStatusCanvas ? carStatusCanvas.getContext('2d') : null;
  const garagePreviewCanvas = document.getElementById('garagePreviewCanvas');
  const garagePreviewCtx = garagePreviewCanvas ? garagePreviewCanvas.getContext('2d') : null;
  const customPreviewCanvas = document.getElementById('customPreviewCanvas');
  const customPreviewCtx = customPreviewCanvas ? customPreviewCanvas.getContext('2d') : null;
  const audio = new TougeAudio();

  const storedGfx = loadStorage(GFX_QUALITY_STORAGE_KEY, null);
  let gfxQuality = storedGfx === 'LOW' ? 'LOW' : 'HIGH';
  let gfxUserPinned = storedGfx === 'LOW' || storedGfx === 'HIGH';
  let gfxAutoSwitched = false;
  document.body.dataset.gfx = gfxQuality.toLowerCase();

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;

  function buildLampGlowSprite(innerColor, midColor) {
    const off = document.createElement('canvas');
    off.width = 256;
    off.height = 256;
    const octx = off.getContext('2d');
    const g = octx.createRadialGradient(128, 128, 6, 128, 128, 128);
    g.addColorStop(0, innerColor);
    g.addColorStop(0.55, midColor);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    octx.fillStyle = g;
    octx.fillRect(0, 0, 256, 256);
    return off;
  }

  const LAMP_SPRITES = {
    gpDry: buildLampGlowSprite('rgba(210, 235, 255, 0.22)', 'rgba(255, 140, 32, 0.06)'),
    gpWet: buildLampGlowSprite('rgba(210, 235, 255, 0.24)', 'rgba(130, 190, 255, 0.11)'),
    tougeDry: buildLampGlowSprite('rgba(255, 166, 52, 0.24)', 'rgba(255, 140, 32, 0.08)'),
    tougeWet: buildLampGlowSprite('rgba(255, 180, 80, 0.30)', 'rgba(130, 190, 255, 0.11)')
  };

  let initialized = false;
  function resizeCanvas() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    const dpr = gfxQuality === 'LOW' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (initialized) {
      if (replayState.active) renderReplayAtCurrentTime(0);
      else renderIdleFrame();
    }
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

  const $ = (id) => document.getElementById(id);
  const dom = {
    startLineHint: $('startLineHint'),
    telemetryCard: $('telemetryCard'), hudModeName: $('hudModeName'), hudAtmosphere: $('hudAtmosphere'),
    lblPrimary: $('lblPrimary'), valPrimary: $('valPrimary'),
    deltaRow: $('deltaRow'), lblDelta: $('lblDelta'), valDelta: $('valDelta'),
    lblSecondary: $('lblSecondary'), valSecondary: $('valSecondary'),
    lblTertiary: $('lblTertiary'), valTertiary: $('valTertiary'),
    driftPanel: $('driftPanel'), driftStatusLbl: $('driftStatusLbl'),
    multVal: $('multVal'), activeDriftVal: $('activeDriftVal'),
    multProgressFill: $('multProgressFill'), comboTimerFill: $('comboTimerFill'),
    minimapTitle: $('minimapTitle'), minimapSub: $('minimapSub'),
    paceNote: $('paceNote'), pnArrow: $('pnArrow'), pnText: $('pnText'),
    bannerToast: $('bannerToast'), toastSub: $('toastSub'), toastMain: $('toastMain'),
    btnTrackHud: $('btnTrackHud'), btnCarHud: $('btnCarHud'),
    btnWeatherHud: $('btnWeatherHud'), btnLeaderboardHud: $('btnLeaderboardHud'),
    btnGfxHud: $('btnGfxHud'), btnMute: $('btnMute'), btnMenu: $('btnMenu'),
    carStatusCard: $('carStatusCard'), carStatusDf: $('carStatusDf'),
    carStatusTemp: $('carStatusTemp'), carStatusGrip: $('carStatusGrip'), carStatusAlert: $('carStatusAlert'),
    fireWarningBanner: $('fireWarningBanner'), fireWarningTitle: $('fireWarningTitle'),
    fireWarningTimer: $('fireWarningTimer'), fireWarningSub: $('fireWarningSub'), fireWarningFill: $('fireWarningFill'),
    penaltyBanner: $('penaltyBanner'), penaltyBannerTitle: $('penaltyBannerTitle'),
    penaltyBannerAmt: $('penaltyBannerAmt'), penaltyBannerSub: $('penaltyBannerSub'), penaltyBannerFill: $('penaltyBannerFill'),
    gearVal: $('gearVal'), speedVal: $('speedVal'),
    overlay: $('overlay'), ovKicker: $('ovKicker'), ovTitle: $('ovTitle'), ovDesc: $('ovDesc'),
    resultBanner: $('resultBanner'), resHeadline: $('resHeadline'), resDetails: $('resDetails'),
    btnWatchReplay: $('btnWatchReplay'),
    btnResultSignIn: $('btnResultSignIn'), btnResultBoard: $('btnResultBoard'), resAuthError: $('resAuthError'),
    tabSetup: $('tabSetup'), tabCustom: $('tabCustom'), tabLeaderboard: $('tabLeaderboard'), lbTabBadge: $('lbTabBadge'),
    panelSetup: $('panelSetup'), panelCustom: $('panelCustom'), panelLeaderboard: $('panelLeaderboard'),
    cardTimeAttack: $('cardTimeAttack'), taCardTag: $('taCardTag'),
    cardBattle: $('cardBattle'), battleCardTag: $('battleCardTag'),
    ovBattleWins: $('ovBattleWins'), ovBattleBest: $('ovBattleBest'),
    battleBanner: $('battleBanner'), battleBannerPass: $('battleBannerPass'),
    battleBannerMeta: $('battleBannerMeta'), battleBannerRival: $('battleBannerRival'),
    btnRerollBattle: $('btnRerollBattle'),
    cardDaily: $('cardDaily'), dailyCardTag: $('dailyCardTag'), dailyCardBody: $('dailyCardBody'),
    ovDailyCarBestLbl: $('ovDailyCarBestLbl'), ovDailyBestTime: $('ovDailyBestTime'), ovDailyCountdown: $('ovDailyCountdown'),
    dailyBanner: $('dailyBanner'), dailyBannerDate: $('dailyBannerDate'), dailyBannerTitle: $('dailyBannerTitle'),
    dailyBannerMeta: $('dailyBannerMeta'), dailyBannerCountdown: $('dailyBannerCountdown'),
    cardUnlimited: $('cardUnlimited'),
    courseSelectBlock: $('courseSelectBlock'), trackGrid: $('trackGrid'),
    ovCarBestLbl: $('ovCarBestLbl'), ovBestTime: $('ovBestTime'), ovBestTaScore: $('ovBestTaScore'),
    ovHighScore: $('ovHighScore'), ovMaxSectors: $('ovMaxSectors'),
    btnTrackAKINA: $('btnTrackAKINA'), btnTrackIROHAZAKA: $('btnTrackIROHAZAKA'),
    btnTrackUSUI: $('btnTrackUSUI'), btnTrackNURBURGRING: $('btnTrackNURBURGRING'),
    btnTrackSPA: $('btnTrackSPA'), btnTrackSUZUKA: $('btnTrackSUZUKA'),
    btnOpenCustomFromGarage: $('btnOpenCustomFromGarage'),
    garageTierRail: $('garageTierRail'), garageCarStrip: $('garageCarStrip'),
    garagePreviewCaption: $('garagePreviewCaption'),
    garageCarTitle: $('garageCarTitle'), garageCarSpeed: $('garageCarSpeed'),
    statBarSpeed: $('statBarSpeed'), statBarAccel: $('statBarAccel'),
    statBarGrip: $('statBarGrip'), statBarDrift: $('statBarDrift'),
    statNumSpeed: $('statNumSpeed'), statNumAccel: $('statNumAccel'),
    statNumGrip: $('statNumGrip'), statNumDrift: $('statNumDrift'),
    carSpecSummary: $('carSpecSummary'), garageModSummary: $('garageModSummary'),
    customBuildSummary: $('customBuildSummary'), btnResetCustom: $('btnResetCustom'),
    btnCustomPrevCar: $('btnCustomPrevCar'), btnCustomNextCar: $('btnCustomNextCar'),
    customCarTier: $('customCarTier'), customCarTitle: $('customCarTitle'),
    customCarSpeed: $('customCarSpeed'), customSpeedDelta: $('customSpeedDelta'),
    cStatBarSpeed: $('cStatBarSpeed'), cStatBarAccel: $('cStatBarAccel'),
    cStatBarGrip: $('cStatBarGrip'), cStatBarDrift: $('cStatBarDrift'), cStatBarDf: $('cStatBarDf'),
    cStatNumSpeed: $('cStatNumSpeed'), cStatNumAccel: $('cStatNumAccel'),
    cStatNumGrip: $('cStatNumGrip'), cStatNumDrift: $('cStatNumDrift'), cStatNumDf: $('cStatNumDf'),
    cStatDeltaSpeed: $('cStatDeltaSpeed'), cStatDeltaAccel: $('cStatDeltaAccel'),
    cStatDeltaGrip: $('cStatDeltaGrip'), cStatDeltaDrift: $('cStatDeltaDrift'), cStatDeltaDf: $('cStatDeltaDf'),
    customSuspensionVal: $('customSuspensionVal'), customSuspensionOpts: $('customSuspensionOpts'),
    customTireVal: $('customTireVal'), customTireOpts: $('customTireOpts'),
    customTransVal: $('customTransVal'), customTransOpts: $('customTransOpts'),
    customPartNote: $('customPartNote'),
    customBodykitGroup: $('customBodykitGroup'), customBodykitVal: $('customBodykitVal'), customBodykitOpts: $('customBodykitOpts'),
    customWingVal: $('customWingVal'), customWingOpts: $('customWingOpts'),
    customHoodGroup: $('customHoodGroup'), customHoodVal: $('customHoodVal'), customHoodOpts: $('customHoodOpts'),
    customPaintLabel: $('customPaintLabel'), customPaintSwatches: $('customPaintSwatches'),
    customUnderglowLabel: $('customUnderglowLabel'), customUnderglowSwatches: $('customUnderglowSwatches'),
    surfaceGroup: $('surfaceGroup'), surfaceLabelHint: $('surfaceLabelHint'),
    btnWeatherDry: $('btnWeatherDry'), btnWeatherRain: $('btnWeatherRain'),
    btnPaceOn: $('btnPaceOn'), btnPaceOff: $('btnPaceOff'),
    ghostGroup: $('ghostGroup'), ghostLabelHint: $('ghostLabelHint'),
    btnGhostPB: $('btnGhostPB'), btnGhostWR: $('btnGhostWR'),
    gfxLabelHint: $('gfxLabelHint'), btnGfxHigh: $('btnGfxHigh'), btnGfxLow: $('btnGfxLow'),
    btnDamageOn: $('btnDamageOn'), btnDamageOff: $('btnDamageOff'),
    lbAuthSignedOut: $('lbAuthSignedOut'), lbAuthSignedIn: $('lbAuthSignedIn'),
    inputCallsign: $('inputCallsign'), btnGoogleSignIn: $('btnGoogleSignIn'), btnGoogleSignOut: $('btnGoogleSignOut'),
    lbAuthError: $('lbAuthError'),
    lbCourseBar: $('lbCourseBar'), lbActiveCourseName: $('lbActiveCourseName'),
    lbCarSummary: $('lbCarSummary'), lbCarFilters: $('lbCarFilters'),
    btnLbSortTime: $('btnLbSortTime'), btnLbSortDrift: $('btnLbSortDrift'),
    btnLbScopeAll: $('btnLbScopeAll'), btnLbScopePlayer: $('btnLbScopePlayer'),
    btnLbClear: $('btnLbClear'), btnLbAdminReset: $('btnLbAdminReset'),
    lbTableBody: $('lbTableBody'), lbEmptyState: $('lbEmptyState'),
    btnStartRun: $('btnStartRun'),
    replayBar: $('replayBar'), replayMeta: $('replayMeta'),
    replayTime: $('replayTime'), replayDuration: $('replayDuration'),
    replayScrub: $('replayScrub'), btnReplayPlay: $('btnReplayPlay'),
    btnReplayCam: $('btnReplayCam'), btnReplayClose: $('btnReplayClose'),
    replayKeyHud: $('replayKeyHud'), replayKeyTelemetry: $('replayKeyTelemetry'),
    rkW: $('rkW'), rkA: $('rkA'), rkS: $('rkS'), rkD: $('rkD'), rkSpace: $('rkSpace')
  };

  // ==========================================================================
  // STATE, ONLINE TIME-ATTACK LEADERBOARD, LOCAL PBS, GHOSTS & TRACK BUFFERS
  // ==========================================================================
  let gameMode = MODE_TA;
  let selectedCourseKey = 'AKINA';
  let dailyCourseId = getDailyCourseId();
  let activeCourse = getCourse(selectedCourseKey);
  let selectedCarKey = 'AE86';

  function isTimedMode(mode = gameMode) {
    return mode === MODE_TA || mode === MODE_DAILY;
  }

  function getActiveCourseId(mode = gameMode) {
    return mode === MODE_DAILY ? dailyCourseId : selectedCourseKey;
  }
  let isRain = false;
  let weatherState = { rainLevel: 0, surfaceWetness: 0, gripFactor: 1.0 };
  let paceNotesEnabled = true;
  let damageEnabled = loadStorage(DAMAGE_STORAGE_KEY, true) !== false;
  let customBuilds = sanitizeCustomStore(loadStorage(TUNING_STORAGE_KEY, {}));
  let customLastNote = '';

  function getCarBuild(carKey = selectedCarKey) {
    return sanitizeCarBuild(customBuilds[carKey]);
  }

  function getActiveCarSpec(carKey = selectedCarKey, useCustom = true) {
    const base = CAR_PRESETS[carKey] || CAR_PRESETS.AE86;
    if (!useCustom) return base;
    return applyTuningToSpec(base, getCarBuild(carKey));
  }

  let carStatus = createCarStatus(false);
  let lastDamageFx = computeDamageEffects(carStatus, getActiveCarSpec('AE86', true));
  let overlayOpen = true;
  let hasLaunchedOnce = false;
  let runFinished = false;
  let runCrashed = false;
  let runStarted = false;
  let tickCount = 0;
  let runTime = 0;
  let crashMenuTimer = null;

  let activeModalTab = 'SETUP';
  let lbCourseKey = 'AKINA';
  let lbTierFilter = 'ALL';
  let lbSortBy = 'TIME';
  let lbScope = 'ALL';
  let latestRunId = null;
  let clearArmed = false;
  let clearArmTimer = null;
  let adminResetArmed = false;
  let adminResetTimer = null;

  let currentUser = null;
  let authReady = false;
  let authBusy = false;
  let authError = '';
  let driverCallsign = sanitizeDriverName(loadStorage(CALLSIGN_STORAGE_KEY, ''), 'DRIVER');
  let localPbStore = sanitizeLocalPbStore(loadStorage(LOCAL_PB_STORAGE_KEY, {}));
  let ghostPrefs = (() => {
    const raw = loadStorage(GHOST_PREFS_STORAGE_KEY, null);
    return {
      pb: raw && typeof raw.pb === 'boolean' ? raw.pb : true,
      wr: raw && typeof raw.wr === 'boolean' ? raw.wr : true
    };
  })();
  let pendingOnlineRun = null;
  let lbSyncError = null;
  const onlineEntriesByCourse = {};
  let activeSubCourse = null;
  let activeSubUnsub = null;
  const carGhostCache = {};
  const wrGhostCache = {};
  const wrGhostInFlight = {};
  const lbReplayCache = {};
  const replayUploadInFlight = {};
  let lastUnlimPhaseId = 'DUSK';
  let battleSeed = Math.floor(Date.now() % 1000000000);
  let battleCourse = null;
  let battleRivalProfile = null;
  let rivalState = null;
  let battleState = null;
  let battleRecords = (() => {
    const raw = loadStorage(RIVAL_RECORDS_STORAGE_KEY, null);
    return {
      wins: Number(raw && raw.wins) || 0,
      races: Number(raw && raw.races) || 0,
      cleanWins: Number(raw && raw.cleanWins) || 0,
      bestTime: raw && Number.isFinite(raw.bestTime) ? raw.bestTime : null
    };
  })();
  let replayRec = [];
  let replayData = null;
  let frameCounter = 0;
  const perfMonitor = { emaMs: 16.6, slowFrames: 0 };
  const hudCache = {
    primary: '', secondary: '', tertiary: '', deltaShow: '', deltaLabel: '', deltaText: '', deltaCls: '',
    atmo: '', atmoPhase: '', weatherHud: '', driftPts: '', mult: '', driftLbl: '',
    multPct: -1, comboPct: -1, speed: -1, gear: '', litCount: -1,
    rkMask: -1, rkTelem: '',
    penCls: '', penTitle: '', penAmt: '', penSub: '',
    csDf: '', csDfCls: '', csTemp: '', csTempCls: '', csGrip: '', csAlert: '', csAlertCls: '', csCardCls: ''
  };
  const replayState = {
    active: false,
    playing: true,
    time: 0,
    duration: 0,
    speed: 1,
    camMode: 'TV',
    cam: null,
    rafId: null,
    lastNow: 0,
    returnTab: null
  };

  // Reset old local Time-Attack leaderboard & legacy local records once for fresh online start
  (function resetLegacyLocalLeaderboard() {
    if (loadStorage(ONLINE_RESET_FLAG_KEY, null) === 'done') return;
    removeStorage(LEGACY_LEADERBOARD_KEY);
    for (const cKey of COURSE_ORDER) {
      const legacy = getLegacyCourseStorageKeys(cKey);
      removeStorage(legacy.bestTime);
      removeStorage(legacy.bestScore);
      removeStorage(legacy.ghost);
      for (const carKey of CAR_ORDER) {
        removeStorage(getCarGhostStorageKey(cKey, carKey));
      }
    }
    saveStorage(ONLINE_RESET_FLAG_KEY, 'done');
  })();

  function getCourseEntries(courseId) {
    return onlineEntriesByCourse[courseId] || [];
  }

  function ensureCourseSubscription(courseId) {
    if (!courseId || activeSubCourse === courseId) return;
    if (activeSubUnsub) {
      activeSubUnsub();
      activeSubUnsub = null;
    }
    activeSubCourse = courseId;
    lbSyncError = null;
    activeSubUnsub = subscribeToCourseLeaderboard(
      courseId,
      (entries) => {
        onlineEntriesByCourse[courseId] = entries;
        lbSyncError = null;
        if (initialized) {
          updateHudStaticMode();
          if (overlayOpen && activeModalTab === 'LEADERBOARD') {
            renderLeaderboardUI();
          }
        }
      },
      () => {
        lbSyncError = 'Unable to reach online leaderboard. Check connection.';
        if (initialized && overlayOpen && activeModalTab === 'LEADERBOARD') {
          renderLeaderboardUI();
        }
      }
    );
  }

  function getCarGhost(courseId, carKey) {
    const cacheKey = `${courseId}::${carKey}`;
    if (!(cacheKey in carGhostCache)) {
      carGhostCache[cacheKey] = sanitizeGhost(loadStorage(getCarGhostStorageKey(courseId, carKey), null));
    }
    return carGhostCache[cacheKey];
  }

  function saveCarGhost(courseId, carKey, ghostFrames) {
    const clean = sanitizeGhost(ghostFrames);
    const cacheKey = `${courseId}::${carKey}`;
    carGhostCache[cacheKey] = clean;
    if (clean) saveStorage(getCarGhostStorageKey(courseId, carKey), clean);
    else removeStorage(getCarGhostStorageKey(courseId, carKey));
  }

  function clearCourseCarGhosts(courseId) {
    for (const cKey of CAR_ORDER) {
      const cacheKey = `${courseId}::${cKey}`;
      carGhostCache[cacheKey] = null;
      removeStorage(getCarGhostStorageKey(courseId, cKey));
    }
  }

  function getCachedWorldRecordGhost(courseId, carKey) {
    const cacheKey = `${courseId}::${carKey}`;
    return wrGhostCache[cacheKey] || null;
  }

  async function ensureWorldRecordGhost(courseId, carKey, force = false) {
    const cacheKey = `${courseId}::${carKey}`;
    if (!force && cacheKey in wrGhostCache) return wrGhostCache[cacheKey];
    if (!force && wrGhostInFlight[cacheKey]) return wrGhostInFlight[cacheKey];

    const promise = fetchCourseWorldRecordGhost(courseId, carKey)
      .then((res) => {
        wrGhostCache[cacheKey] = res || null;
        delete wrGhostInFlight[cacheKey];
        if (initialized && courseId === getActiveCourseId() && carKey === selectedCarKey) {
          updateHudStaticMode();
          if (overlayOpen) renderIdleFrame();
        }
        return wrGhostCache[cacheKey];
      })
      .catch(() => {
        delete wrGhostInFlight[cacheKey];
        if (!(cacheKey in wrGhostCache)) wrGhostCache[cacheKey] = null;
        return null;
      });
    wrGhostInFlight[cacheKey] = promise;
    return promise;
  }

  function getActiveAtmosphere(mode = gameMode, sectorProgressOverride = null, rainOverride = null) {
    if (mode === MODE_UNLIM) {
      const prog = sectorProgressOverride !== null ? sectorProgressOverride : (scoreState.distanceMeters / 260);
      const targetAtmo = computeUnlimitedAtmosphere(prog, 3);
      if (sectorProgressOverride !== null) return targetAtmo;
      const liveRain = weatherState.rainLevel;
      const liveWet = weatherState.surfaceWetness;
      return {
        ...targetAtmo,
        rainIntensity: liveRain,
        surfaceWetness: liveWet,
        gripFactor: 1.0 - 0.22 * liveWet
      };
    }
    if (rainOverride !== null) {
      const level = typeof rainOverride === 'number' ? rainOverride : (rainOverride ? 1 : 0);
      return computeTimeAttackAtmosphere(level, level);
    }
    return computeTimeAttackAtmosphere(weatherState.rainLevel, weatherState.surfaceWetness);
  }

  function getActiveCourseRecord(courseIdOverride = null) {
    const cid = courseIdOverride || getActiveCourseId();
    const entries = getCourseEntries(cid);
    const uid = currentUser ? currentUser.uid : null;
    const carStats = getEffectivePersonalCourseStats({
      onlineEntries: entries,
      localStore: localPbStore,
      courseId: cid,
      carKey: selectedCarKey,
      currentUid: uid
    });
    const courseStats = getEffectivePersonalCourseStats({
      onlineEntries: entries,
      localStore: localPbStore,
      courseId: cid,
      carKey: null,
      currentUid: uid
    });
    return {
      bestTime: carStats.bestTime,
      bestScore: courseStats.bestScore,
      carBestScore: carStats.bestScore,
      overallBestTime: courseStats.bestTime,
      ghost: getCarGhost(cid, selectedCarKey),
      wrGhost: getCachedWorldRecordGhost(cid, selectedCarKey)
    };
  }

  function safeNonNegInt(val) {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }

  const unlimRecords = {
    highScore: safeNonNegInt(loadStorage('touge_unlim_high_score_v2', 0)),
    maxSectors: safeNonNegInt(loadStorage('touge_unlim_max_sectors_v2', 0))
  };

  function syncBodyState() {
    if (replayState.active) {
      document.body.dataset.state = 'replay';
    } else if (!overlayOpen) {
      document.body.dataset.state = 'playing';
    } else if (runFinished || runCrashed) {
      document.body.dataset.state = 'gameover';
    } else if (hasLaunchedOnce) {
      document.body.dataset.state = 'paused';
    } else {
      document.body.dataset.state = 'title';
    }
  }

  function clearInputKeys() {
    keys.up = false;
    keys.down = false;
    keys.left = false;
    keys.right = false;
    keys.handbrake = false;
  }

  const unlimBuilder = new TrackBuilder(true);
  let activeNodes = activeCourse.nodes;
  let unlimNextSectorId = 1;
  let unlimBag = [];

  const MAX_SKIDS_HIGH = 1200;
  const MAX_SKIDS_LOW = 360;
  function getMaxSkids() {
    return gfxQuality === 'LOW' ? MAX_SKIDS_LOW : MAX_SKIDS_HIGH;
  }
  let skidMarks = [];
  let skidWriteIdx = 0;
  let smokeParticles = [];
  let sparkParticles = [];
  let flameParticles = [];
  let debrisParticles = [];
  let floatingPopups = [];
  let tailTrailL = [];
  let tailTrailR = [];
  let tailTrailC = [];
  let currentGhostRec = [];

  const rainDrops = [];
  for (let i = 0; i < 110; i++) {
    rainDrops.push({
      x: Math.random() * 1920, y: Math.random() * 1080,
      len: 14 + Math.random() * 18, spd: 760 + Math.random() * 340
    });
  }

  const keys = { up: false, down: false, left: false, right: false, handbrake: false };

  const car = {
    x: 0, y: 0, prevX: 0, prevY: 0, vx: 0, vy: 0,
    angle: PASS_AXIS, prevAngle: PASS_AXIS, angVel: 0, steer: 0,
    bodyRoll: 0, prevBodyRoll: 0, leanAngle: 0, prevLean: 0, wheelie: 0, prevWheelie: 0,
    vForward: 0, vLat: 0, speed: 0, slipAngle: 0,
    isDrifting: false, braking: false, handbraking: false,
    inGutter: false, rotorGlow: 0, rpmNorm: 0.2, gear: 1, prevGear: 1, prevThrottle: 0,
    nearestArrayIdx: 28, s: 0, prevS: 0, latOffset: 0,
    prevRearL: null, prevRearR: null,
    wallCooldown: 0, wallTapCooldown: 0, wallFlashTimer: 0,
    backfireCooldown: 0, flutterCooldown: 0, gutterPopupCooldown: 0
  };

  const scoreState = {
    totalScore: 0, activeRaw: 0, multiplier: 1,
    comboTimer: 0, maxComboTime: 1.85,
    sectorsCleared: 0, startS: 0, distanceMeters: 0, smoothedDelta: 0
  };

  const cam = {
    x: 0, y: 0, prevX: 0, prevY: 0,
    zoom: 1.0, prevZoom: 1.0, shake: 0, radarAngle: PASS_AXIS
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
    if (car.nearestArrayIdx > 760) {
      const pruneCount = car.nearestArrayIdx - 680;
      unlimBuilder.nodes.splice(0, pruneCount);
      car.nearestArrayIdx -= pruneCount;
      for (let i = 0; i < replayRec.length; i++) {
        replayRec[i].nodeIdx = Math.max(0, replayRec[i].nodeIdx - pruneCount);
      }
    }
  }

  function findClosestTrackProjection(px, py, hintIdx) {
    const nodes = activeNodes;
    const maxSegIdx = Math.max(0, nodes.length - 2);
    const safeHint = Math.max(0, Math.min(maxSegIdx, hintIdx || 0));
    const searchStart = Math.max(0, Math.min(maxSegIdx, safeHint - 22));
    const searchEnd = Math.max(searchStart, Math.min(maxSegIdx, safeHint + 40));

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
      cx, cy, trackAngle, nx, ny,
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

    let maxOverRight = 0, maxOverLeft = 0;
    let rightCorner = null, leftCorner = null;
    let minClearance = Infinity;

    const corners = [
      [halfLen, halfWid], [halfLen, -halfWid],
      [-halfLen, halfWid], [-halfLen, -halfWid]
    ];

    for (let i = 0; i < 4; i++) {
      const wx = car.x + fx * corners[i][0] + rx * corners[i][1];
      const wy = car.y + fy * corners[i][0] + ry * corners[i][1];
      const p = findClosestTrackProjection(wx, wy, hintIdx);
      const railLimit = p.halfWidth; // Visual guardrail sits at halfWidth + 2

      const overR = p.latOffset - railLimit;
      const overL = -p.latOffset - railLimit;
      const clearance = railLimit - Math.abs(p.latOffset);
      if (clearance < minClearance) minClearance = clearance;

      if (overR > maxOverRight) { maxOverRight = overR; rightCorner = { wx, wy, localX: corners[i][0], localY: corners[i][1], proj: p }; }
      if (overL > maxOverLeft) { maxOverLeft = overL; leftCorner = { wx, wy, localX: corners[i][0], localY: corners[i][1], proj: p }; }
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

  function resetClearArm() {
    clearArmed = false;
    if (clearArmTimer) {
      clearTimeout(clearArmTimer);
      clearArmTimer = null;
    }
    if (dom.btnLbClear) {
      dom.btnLbClear.classList.remove('armed');
      dom.btnLbClear.textContent = 'Delete My Times';
    }
  }

  function resetAdminArm() {
    adminResetArmed = false;
    if (adminResetTimer) {
      clearTimeout(adminResetTimer);
      adminResetTimer = null;
    }
    if (dom.btnLbAdminReset) {
      dom.btnLbAdminReset.classList.remove('armed');
      dom.btnLbAdminReset.textContent = 'Reset Course';
    }
  }

  function renderAuthBar() {
    const signedIn = Boolean(currentUser);
    if (dom.lbAuthSignedOut) dom.lbAuthSignedOut.classList.toggle('hidden', signedIn);
    if (dom.lbAuthSignedIn) dom.lbAuthSignedIn.classList.toggle('hidden', !signedIn);
    if (dom.btnGoogleSignIn) {
      dom.btnGoogleSignIn.classList.toggle('hidden', signedIn);
      dom.btnGoogleSignIn.disabled = authBusy;
      dom.btnGoogleSignIn.textContent = authBusy ? 'Signing in...' : 'Sign In with Google';
    }
    if (dom.btnGoogleSignOut) dom.btnGoogleSignOut.classList.toggle('hidden', !signedIn);
    if (dom.inputCallsign && signedIn && document.activeElement !== dom.inputCallsign) {
      dom.inputCallsign.value = driverCallsign;
    }
    if (dom.btnResultSignIn) {
      dom.btnResultSignIn.classList.toggle('hidden', signedIn || !pendingOnlineRun);
      dom.btnResultSignIn.disabled = authBusy;
      dom.btnResultSignIn.textContent = authBusy ? 'Signing in...' : 'Sign In to Post Online';
    }
    const showErr = Boolean(authError) && !signedIn;
    if (dom.lbAuthError) {
      dom.lbAuthError.textContent = showErr ? authError : '';
      dom.lbAuthError.classList.toggle('hidden', !showErr);
    }
    if (dom.resAuthError) {
      dom.resAuthError.textContent = showErr ? authError : '';
      dom.resAuthError.classList.toggle('hidden', !showErr || !pendingOnlineRun);
    }
  }

  function setModalTab(tabName) {
    activeModalTab = tabName === 'LEADERBOARD' ? 'LEADERBOARD' : (tabName === 'CUSTOM' ? 'CUSTOM' : 'SETUP');
    const isSetup = activeModalTab === 'SETUP';
    const isCustom = activeModalTab === 'CUSTOM';
    const isBoard = activeModalTab === 'LEADERBOARD';
    if (dom.tabSetup) {
      dom.tabSetup.classList.toggle('active', isSetup);
      dom.tabSetup.setAttribute('aria-selected', String(isSetup));
    }
    if (dom.tabCustom) {
      dom.tabCustom.classList.toggle('active', isCustom);
      dom.tabCustom.setAttribute('aria-selected', String(isCustom));
    }
    if (dom.tabLeaderboard) {
      dom.tabLeaderboard.classList.toggle('active', isBoard);
      dom.tabLeaderboard.setAttribute('aria-selected', String(isBoard));
    }
    if (dom.panelSetup) dom.panelSetup.classList.toggle('hidden', !isSetup);
    if (dom.panelCustom) dom.panelCustom.classList.toggle('hidden', !isCustom);
    if (dom.panelLeaderboard) dom.panelLeaderboard.classList.toggle('hidden', !isBoard);
    if (dom.ovDesc) dom.ovDesc.classList.toggle('hidden', !isSetup);

    if (!runFinished && !runCrashed) {
      const canResume = hasLaunchedOnce && runStarted;
      if (dom.ovKicker) {
        dom.ovKicker.textContent = isBoard
          ? 'Online Standings'
          : (isCustom ? 'Workshop · Tuning & Aero Mods' : (canResume ? 'Paused' : 'Mountain Pass & Grand Prix'));
      }
      if (dom.ovTitle) {
        dom.ovTitle.textContent = isBoard ? 'LEADERBOARD' : (isCustom ? 'TUNE & MODS' : 'MIDNIGHT TOUGE');
      }
    }

    if (isBoard) {
      ensureCourseSubscription(lbCourseKey);
      renderLeaderboardUI();
    } else if (isCustom) {
      renderCustomShopUI();
      resetClearArm();
      resetAdminArm();
    } else {
      ensureCourseSubscription(getActiveCourseId());
      renderGarageSelector();
      resetClearArm();
      resetAdminArm();
    }
  }

  const CAR_DOT_CLASS = {
    AE86: 'dot-ae86',
    RX7: 'dot-rx7',
    GTR: 'dot-gtr',
    QUATTRO: 'dot-quattro',
    GT3RS: 'dot-gt3rs',
    AMGGT3: 'dot-amggt3',
    JESKO: 'dot-jesko',
    VALKYRIE: 'dot-valkyrie',
    F1: 'dot-f1',
    ZXRR: 'dot-bike'
  };

  let activeGarageTierId = CAR_PRESETS.AE86.tier;

  function renderGaragePreview(carKey) {
    if (!garagePreviewCanvas || !garagePreviewCtx) return;
    const g = garagePreviewCtx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = 224;
    const cssH = 104;
    if (garagePreviewCanvas.width !== cssW * dpr || garagePreviewCanvas.height !== cssH * dpr) {
      garagePreviewCanvas.width = cssW * dpr;
      garagePreviewCanvas.height = cssH * dpr;
    }

    const spec = getActiveCarSpec(carKey, true);
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const bgGrad = g.createLinearGradient(0, 0, cssW, cssH);
    bgGrad.addColorStop(0, '#0c121e');
    bgGrad.addColorStop(1, '#121b2b');
    g.fillStyle = bgGrad;
    g.fillRect(0, 0, cssW, cssH);

    g.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    g.lineWidth = 1;
    for (let x = 20; x < cssW; x += 24) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, cssH); g.stroke();
    }
    for (let y = 20; y < cssH; y += 24) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(cssW, y); g.stroke();
    }

    const spot = g.createRadialGradient(cssW * 0.48, cssH * 0.52, 8, cssW * 0.48, cssH * 0.52, 84);
    spot.addColorStop(0, 'rgba(245, 158, 11, 0.12)');
    spot.addColorStop(0.6, 'rgba(56, 189, 248, 0.05)');
    spot.addColorStop(1, 'rgba(11, 15, 23, 0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, cssW, cssH);

    g.strokeStyle = 'rgba(245, 158, 11, 0.22)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(14, cssH - 12); g.lineTo(42, cssH - 12);
    g.moveTo(cssW - 42, 12); g.lineTo(cssW - 14, 12);
    g.stroke();

    try {
      ctx = g;
      g.save();
      g.translate(cssW * 0.48, cssH * 0.52);
      const previewScale = spec.isBike ? 2.15 : (spec.isF1 ? 2.0 : 2.12);
      g.scale(previewScale, previewScale);
      drawCarSprite(0, 0, -0.22, 0, false, null, 0, spec.isBike ? 0.14 : 0, 0, carKey, 0.55, 0, 0, null, spec);
      g.restore();
    } finally {
      ctx = mainCtx;
    }

    g.restore();
  }

  function renderCustomPreview(carKey) {
    if (!customPreviewCanvas || !customPreviewCtx) return;
    const g = customPreviewCtx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = 380;
    const cssH = 156;
    if (customPreviewCanvas.width !== cssW * dpr || customPreviewCanvas.height !== cssH * dpr) {
      customPreviewCanvas.width = cssW * dpr;
      customPreviewCanvas.height = cssH * dpr;
    }

    const spec = getActiveCarSpec(carKey, true);
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Dark workshop turntable bay
    const bgGrad = g.createLinearGradient(0, 0, cssW, cssH);
    bgGrad.addColorStop(0, '#090e18');
    bgGrad.addColorStop(1, '#121b2c');
    g.fillStyle = bgGrad;
    g.fillRect(0, 0, cssW, cssH);

    // Crisp workshop bay alignment grid
    g.strokeStyle = 'rgba(148, 163, 184, 0.065)';
    g.lineWidth = 1;
    for (let x = 22; x < cssW; x += 26) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, cssH); g.stroke();
    }
    for (let y = 18; y < cssH; y += 26) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(cssW, y); g.stroke();
    }

    // Turntable ring & floor light bounce
    g.strokeStyle = 'rgba(245, 158, 11, 0.18)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.ellipse(cssW * 0.48, cssH * 0.53, 134, 58, 0, 0, Math.PI * 2);
    g.stroke();

    const spot = g.createRadialGradient(cssW * 0.48, cssH * 0.53, 10, cssW * 0.48, cssH * 0.53, 138);
    if (spec.underglowRgb) {
      const [ur, ug, ub] = spec.underglowRgb;
      spot.addColorStop(0, `rgba(${ur}, ${ug}, ${ub}, 0.24)`);
      spot.addColorStop(0.55, `rgba(${ur}, ${ug}, ${ub}, 0.08)`);
    } else {
      spot.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
      spot.addColorStop(0.55, 'rgba(56, 189, 248, 0.05)');
    }
    spot.addColorStop(1, 'rgba(9, 14, 24, 0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, cssW, cssH);

    // Corner calibration brackets
    g.strokeStyle = 'rgba(245, 158, 11, 0.30)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(14, 24); g.lineTo(14, 14); g.lineTo(28, 14);
    g.moveTo(cssW - 28, 14); g.lineTo(cssW - 14, 14); g.lineTo(cssW - 14, 24);
    g.moveTo(14, cssH - 24); g.lineTo(14, cssH - 14); g.lineTo(28, cssH - 14);
    g.moveTo(cssW - 28, cssH - 14); g.lineTo(cssW - 14, cssH - 14); g.lineTo(cssW - 14, cssH - 24);
    g.stroke();

    // Render large high-detail live top-down customized car
    try {
      ctx = g;
      g.save();
      g.translate(cssW * 0.47, cssH * 0.53);
      const scale = spec.isBike ? 3.2 : (spec.isF1 ? 2.75 : 2.95);
      g.scale(scale, scale);
      drawCarSprite(0, 0, -0.18, 0, false, null, 0, spec.isBike ? 0.18 : 0, 0, carKey, 0.62, 0, 0, null, spec);
      g.restore();
    } finally {
      ctx = mainCtx;
    }

    g.restore();
  }

  function setCarBuildPart(carKey, partKey, value, noteText = '') {
    const next = sanitizeCarBuild({ ...getCarBuild(carKey), [partKey]: value });
    if (hasCustomMods(next)) {
      customBuilds[carKey] = next;
    } else {
      delete customBuilds[carKey];
    }
    saveStorage(TUNING_STORAGE_KEY, customBuilds);
    customLastNote = noteText || '';
    renderCustomShopUI();
    renderGarageSelector();
    if (overlayOpen) {
      renderIdleFrame();
    }
  }

  function resetCarBuild(carKey) {
    delete customBuilds[carKey];
    saveStorage(TUNING_STORAGE_KEY, customBuilds);
    customLastNote = 'Restored to factory OEM spec.';
    renderCustomShopUI();
    renderGarageSelector();
    if (overlayOpen) {
      renderIdleFrame();
    }
  }

  function formatDeltaEl(el, delta) {
    if (!el) return;
    if (!delta) {
      el.textContent = '';
      el.className = 'custom-delta';
    } else if (delta > 0) {
      el.textContent = `+${delta}`;
      el.className = 'custom-delta pos';
    } else {
      el.textContent = `${delta}`;
      el.className = 'custom-delta neg';
    }
  }

  function renderCustomShopUI() {
    if (!dom.panelCustom) return;
    const carKey = selectedCarKey;
    const baseSpec = CAR_PRESETS[carKey] || CAR_PRESETS.AE86;
    const tunedSpec = getActiveCarSpec(carKey, true);
    const build = tunedSpec.customBuild || createDefaultCarBuild();
    const tierObj = CAR_TIERS.find((t) => t.id === baseSpec.tier) || CAR_TIERS[0];

    if (dom.customCarTier) dom.customCarTier.textContent = tierObj.name.toUpperCase();
    if (dom.customCarTitle) dom.customCarTitle.textContent = baseSpec.name;
    if (dom.customCarSpeed) dom.customCarSpeed.textContent = String(tunedSpec.topKmh);
    formatDeltaEl(dom.customSpeedDelta, tunedSpec.topKmh - baseSpec.topKmh);

    const bSt = baseSpec.stats || { speed: 60, accel: 60, grip: 60, drift: 60 };
    const tSt = tunedSpec.stats || bSt;
    if (dom.cStatBarSpeed) dom.cStatBarSpeed.style.width = `${tSt.speed}%`;
    if (dom.cStatBarAccel) dom.cStatBarAccel.style.width = `${tSt.accel}%`;
    if (dom.cStatBarGrip) dom.cStatBarGrip.style.width = `${tSt.grip}%`;
    if (dom.cStatBarDrift) dom.cStatBarDrift.style.width = `${tSt.drift}%`;
    if (dom.cStatNumSpeed) dom.cStatNumSpeed.textContent = String(tSt.speed);
    if (dom.cStatNumAccel) dom.cStatNumAccel.textContent = String(tSt.accel);
    if (dom.cStatNumGrip) dom.cStatNumGrip.textContent = String(tSt.grip);
    if (dom.cStatNumDrift) dom.cStatNumDrift.textContent = String(tSt.drift);
    formatDeltaEl(dom.cStatDeltaSpeed, tSt.speed - bSt.speed);
    formatDeltaEl(dom.cStatDeltaAccel, tSt.accel - bSt.accel);
    formatDeltaEl(dom.cStatDeltaGrip, tSt.grip - bSt.grip);
    formatDeltaEl(dom.cStatDeltaDrift, tSt.drift - bSt.drift);

    // Downforce bar normalized up to 1000
    const baseDf = Math.round(baseSpec.downforce || 0);
    const tunedDf = Math.round(tunedSpec.downforce || 0);
    const dfPct = Math.min(100, Math.round((tunedDf / 950) * 100));
    if (dom.cStatBarDf) dom.cStatBarDf.style.width = `${dfPct}%`;
    if (dom.cStatNumDf) dom.cStatNumDf.textContent = String(tunedDf);
    formatDeltaEl(dom.cStatDeltaDf, tunedDf - baseDf);

    if (dom.customBuildSummary) dom.customBuildSummary.textContent = getBuildSummary(build);
    if (dom.btnResetCustom) dom.btnResetCustom.disabled = !hasCustomMods(build);

    const renderOptButtons = (container, valEl, options, partKey, activeId) => {
      if (!container) return;
      container.innerHTML = '';
      const activeOpt = options.find((o) => o.id === activeId) || options[0];
      if (valEl) valEl.textContent = activeOpt.label;
      for (const opt of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isAct = opt.id === activeId;
        btn.className = `custom-opt-btn${isAct ? ' active' : ''}`;
        btn.setAttribute('aria-pressed', String(isAct));
        btn.dataset.part = partKey;
        btn.dataset.val = opt.id;
        btn.innerHTML = `<strong>${opt.label}</strong><span>${opt.short || ''}</span>`;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          setCarBuildPart(carKey, partKey, opt.id, opt.desc || `${opt.label} equipped.`);
          btn.blur();
        });
        container.appendChild(btn);
      }
    };

    renderOptButtons(dom.customSuspensionOpts, dom.customSuspensionVal, SUSPENSION_OPTIONS, 'suspension', build.suspension);
    renderOptButtons(dom.customTireOpts, dom.customTireVal, TIRE_OPTIONS, 'tires', build.tires);
    renderOptButtons(dom.customTransOpts, dom.customTransVal, TRANSMISSION_OPTIONS, 'transmission', build.transmission);
    renderOptButtons(dom.customBodykitOpts, dom.customBodykitVal, BODYKIT_OPTIONS, 'bodykit', build.bodykit);
    renderOptButtons(dom.customWingOpts, dom.customWingVal, WING_OPTIONS, 'wing', build.wing);
    renderOptButtons(dom.customHoodOpts, dom.customHoodVal, HOOD_OPTIONS, 'hood', build.hood);

    const hideBodyParts = Boolean(baseSpec.isBike || baseSpec.isF1);
    if (dom.customBodykitGroup) dom.customBodykitGroup.classList.toggle('dimmed', hideBodyParts);
    if (dom.customHoodGroup) dom.customHoodGroup.classList.toggle('dimmed', hideBodyParts);

    // Paint swatches
    if (dom.customPaintSwatches) {
      dom.customPaintSwatches.innerHTML = '';
      const activePaint = PAINT_OPTIONS.find((p) => p.id === build.paint) || PAINT_OPTIONS[0];
      if (dom.customPaintLabel) dom.customPaintLabel.textContent = activePaint.label;
      for (const p of PAINT_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isAct = p.id === build.paint;
        btn.className = `custom-swatch-btn${isAct ? ' active' : ''}`;
        btn.style.background = p.swatch;
        btn.title = p.label;
        btn.setAttribute('aria-label', `Paint ${p.label}`);
        btn.setAttribute('aria-pressed', String(isAct));
        btn.dataset.paint = p.id;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          setCarBuildPart(carKey, 'paint', p.id, `${p.label} body finish applied.`);
          btn.blur();
        });
        dom.customPaintSwatches.appendChild(btn);
      }
    }

    // Underglow swatches
    if (dom.customUnderglowSwatches) {
      dom.customUnderglowSwatches.innerHTML = '';
      const activeGlow = UNDERGLOW_OPTIONS.find((u) => u.id === build.underglow) || UNDERGLOW_OPTIONS[0];
      if (dom.customUnderglowLabel) dom.customUnderglowLabel.textContent = activeGlow.label;
      for (const u of UNDERGLOW_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isAct = u.id === build.underglow;
        btn.className = `custom-swatch-btn${u.id === 'NONE' ? ' is-off' : ''}${isAct ? ' active' : ''}`;
        if (u.id !== 'NONE') btn.style.background = u.swatch;
        btn.title = `Underglow: ${u.label}`;
        btn.setAttribute('aria-label', `Underglow ${u.label}`);
        btn.setAttribute('aria-pressed', String(isAct));
        btn.dataset.underglow = u.id;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          setCarBuildPart(
            carKey,
            'underglow',
            u.id,
            u.id === 'NONE' ? 'Underglow kit disabled.' : `${u.label} neon underglow kit installed.`
          );
          btn.blur();
        });
        dom.customUnderglowSwatches.appendChild(btn);
      }
    }

    if (dom.customPartNote) {
      if (customLastNote) {
        dom.customPartNote.textContent = customLastNote;
      } else if (hideBodyParts) {
        dom.customPartNote.textContent = 'Suspension, tire compound, gearbox, paint & underglow active on open-chassis machines.';
      } else {
        const susp = SUSPENSION_OPTIONS.find((o) => o.id === build.suspension) || SUSPENSION_OPTIONS[0];
        const tire = TIRE_OPTIONS.find((o) => o.id === build.tires) || TIRE_OPTIONS[0];
        dom.customPartNote.textContent = `${susp.desc} · ${tire.desc}`;
      }
    }

    renderCustomPreview(carKey);
  }

  function renderGarageSelector() {
    const spec = getActiveCarSpec(selectedCarKey, true);
    const build = spec.customBuild || createDefaultCarBuild();
    const tierObj = CAR_TIERS.find((t) => t.id === activeGarageTierId) || CAR_TIERS[0];

    if (dom.garageTierRail) {
      dom.garageTierRail.innerHTML = '';
      for (const tier of CAR_TIERS) {
        const isActive = tier.id === tierObj.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `tier-btn${isActive ? ' active' : ''}`;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(isActive));
        btn.dataset.tier = tier.id;
        btn.innerHTML = `
          <div class="tier-btn-head">
            <span class="tier-name">${tier.name}</span>
          </div>
          <span class="tier-sub">${tier.subtitle}</span>
        `;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          activeGarageTierId = tier.id;
          if (!tier.cars.includes(selectedCarKey)) {
            selectCar(tier.cars[0], false);
          } else {
            renderGarageSelector();
          }
          btn.blur();
        });
        dom.garageTierRail.appendChild(btn);
      }
    }

    if (dom.garageCarStrip) {
      dom.garageCarStrip.innerHTML = '';
      dom.garageCarStrip.classList.toggle('cols-2', tierObj.cars.length <= 2);
      for (const carKey of tierObj.cars) {
        const cSpec = getActiveCarSpec(carKey, true);
        if (!cSpec) continue;
        const isSel = carKey === selectedCarKey;
        const modded = hasCustomMods(cSpec.customBuild);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-car-card${isSel ? ' active' : ''}`;
        card.id = `btnCar${carKey}`;
        card.dataset.car = carKey;
        card.setAttribute('aria-pressed', String(isSel));
        const dotCls = CAR_DOT_CLASS[carKey] || 'dot-ae86';
        const stripLabel = cSpec.stripName || cSpec.name;
        card.innerHTML = `
          <div class="gcc-top">
            <span class="gcc-name"><span class="cat-dot ${dotCls}" aria-hidden="true"></span>${stripLabel}</span>
            <span class="gcc-kmh">${cSpec.topKmh}</span>
          </div>
          <span class="gcc-sub">${modded ? 'Tuned · ' + cSpec.tagline : cSpec.tagline}</span>
        `;
        card.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          selectCar(carKey, false);
          card.blur();
        });
        dom.garageCarStrip.appendChild(card);
      }
    }

    const carTier = CAR_TIERS.find((t) => t.id === spec.tier) || tierObj;
    if (dom.garagePreviewCaption) {
      dom.garagePreviewCaption.textContent = carTier.name.toUpperCase();
    }
    if (dom.garageCarTitle) dom.garageCarTitle.textContent = spec.name;
    if (dom.garageCarSpeed) dom.garageCarSpeed.innerHTML = `${spec.topKmh} <span>KM/H</span>`;
    if (dom.carSpecSummary) dom.carSpecSummary.textContent = spec.summary;
    if (dom.garageModSummary) {
      const modded = hasCustomMods(build);
      dom.garageModSummary.classList.toggle('hidden', !modded);
      dom.garageModSummary.textContent = modded ? `Build: ${getBuildSummary(build)}` : '';
    }

    const st = spec.stats || { speed: 60, accel: 60, grip: 60, drift: 60 };
    if (dom.statBarSpeed) dom.statBarSpeed.style.width = `${st.speed}%`;
    if (dom.statBarAccel) dom.statBarAccel.style.width = `${st.accel}%`;
    if (dom.statBarGrip) dom.statBarGrip.style.width = `${st.grip}%`;
    if (dom.statBarDrift) dom.statBarDrift.style.width = `${st.drift}%`;
    if (dom.statNumSpeed) dom.statNumSpeed.textContent = String(st.speed);
    if (dom.statNumAccel) dom.statNumAccel.textContent = String(st.accel);
    if (dom.statNumGrip) dom.statNumGrip.textContent = String(st.grip);
    if (dom.statNumDrift) dom.statNumDrift.textContent = String(st.drift);

    renderGaragePreview(selectedCarKey);
  }

  function formatCourseLabel(name) {
    return name
      .toLowerCase()
      .replace(/\b\w/g, (m) => m.toUpperCase())
      .replace(/\bGp\b/g, 'GP');
  }

  function renderLeaderboardUI() {
    if (!dom.lbTableBody) return;
    renderAuthBar();

    const lbCourse = getCourse(lbCourseKey);
    const courseEntries = getCourseEntries(lbCourseKey);
    const uid = currentUser ? currentUser.uid : null;
    if (dom.lbActiveCourseName) {
      dom.lbActiveCourseName.textContent = isDailyCourseId(lbCourseKey)
        ? `Daily · ${formatCourseLabel(lbCourse.name)} (${formatDailyDateLabel(lbCourseKey)})`
        : formatCourseLabel(lbCourse.name);
    }

    // Course switcher strip (Today's Daily + 6 permanent circuits)
    if (dom.lbCourseBar) {
      dom.lbCourseBar.innerHTML = '';

      const dailyBtn = document.createElement('button');
      dailyBtn.type = 'button';
      dailyBtn.className = `lb-course-btn daily-course-btn${lbCourseKey === dailyCourseId ? ' active' : ''}`;
      dailyBtn.textContent = `Daily · ${formatDailyDateLabel(dailyCourseId)}`;
      dailyBtn.setAttribute('aria-pressed', String(lbCourseKey === dailyCourseId));
      dailyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        try { audio.init(); } catch {}
        dailyCourseId = getDailyCourseId();
        lbCourseKey = dailyCourseId;
        resetClearArm();
        resetAdminArm();
        ensureCourseSubscription(lbCourseKey);
        renderLeaderboardUI();
        dailyBtn.blur();
      });
      dom.lbCourseBar.appendChild(dailyBtn);

      for (const cKey of COURSE_ORDER) {
        const course = getCourse(cKey);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lb-course-btn${lbCourseKey === cKey ? ' active' : ''}`;
        btn.textContent = formatCourseLabel(course.name);
        btn.setAttribute('aria-pressed', String(lbCourseKey === cKey));
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          lbCourseKey = cKey;
          resetClearArm();
          resetAdminArm();
          ensureCourseSubscription(lbCourseKey);
          renderLeaderboardUI();
          btn.blur();
        });
        dom.lbCourseBar.appendChild(btn);
      }
    }

    // Per-tier record summary cards (T1–T4)
    const tierSummaries = getTierSummary(courseEntries, uid);
    if (dom.lbCarSummary) {
      dom.lbCarSummary.innerHTML = '';
      for (const s of tierSummaries) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `lb-car-card tier-${s.tierId}${lbTierFilter === s.tierId ? ' active' : ''}`;
        card.setAttribute('aria-pressed', String(lbTierFilter === s.tierId));
        card.dataset.tier = s.tierId;

        const subLine = s.leaderName
          ? (s.isMyLeader ? 'You (#1)' : `#1 ${s.leaderName}`)
          : 'No record yet';

        card.innerHTML = `
          <div class="lb-cc-head">
            <span class="lb-cc-name">${s.name}</span>
            <span class="lb-cc-runs">${s.entryCount}</span>
          </div>
          <div class="lb-cc-time${s.bestTime === null ? ' empty' : ''}">${formatTime(s.bestTime)}</div>
          <div class="lb-cc-rival${s.isMyLeader ? ' beaten' : ''}">${subLine}</div>
        `;
        card.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          lbTierFilter = (lbTierFilter === s.tierId) ? 'ALL' : s.tierId;
          renderLeaderboardUI();
          card.blur();
        });
        dom.lbCarSummary.appendChild(card);
      }
    }

    // Tier filter chips (All Tiers + tier names)
    if (dom.lbCarFilters) {
      dom.lbCarFilters.innerHTML = '';
      const filterOpts = [
        { key: 'ALL', label: 'All Tiers' },
        ...[...CAR_TIERS].reverse().map((t) => ({ key: t.id, label: t.name }))
      ];
      for (const opt of filterOpts) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `lb-chip${lbTierFilter === opt.key ? ' active' : ''}`;
        chip.textContent = opt.label;
        chip.dataset.tierFilter = opt.key;
        chip.setAttribute('aria-pressed', String(lbTierFilter === opt.key));
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          try { audio.init(); } catch {}
          lbTierFilter = opt.key;
          renderLeaderboardUI();
          chip.blur();
        });
        dom.lbCarFilters.appendChild(chip);
      }
    }

    if (dom.btnLbSortTime) dom.btnLbSortTime.classList.toggle('active', lbSortBy === 'TIME');
    if (dom.btnLbSortDrift) dom.btnLbSortDrift.classList.toggle('active', lbSortBy === 'DRIFT');
    if (dom.btnLbScopeAll) dom.btnLbScopeAll.classList.toggle('active', lbScope === 'ALL');
    if (dom.btnLbScopePlayer) dom.btnLbScopePlayer.classList.toggle('active', lbScope === 'PLAYER');

    const myCourseEntries = uid ? courseEntries.filter((e) => e.ownerId === uid) : [];
    if (dom.btnLbClear) {
      dom.btnLbClear.classList.toggle('hidden', !uid || myCourseEntries.length === 0);
    }
    if (dom.btnLbAdminReset) {
      dom.btnLbAdminReset.classList.toggle('hidden', !isCurrentUserAdmin(currentUser) || courseEntries.length === 0);
    }

    const tierSections = groupLeaderboardByTier(courseEntries, {
      tierFilter: lbTierFilter,
      sortBy: lbSortBy,
      scope: lbScope,
      currentUid: uid
    });

    const selectedCount = String(getCourseEntries(getActiveCourseId()).length);
    if (dom.lbTabBadge) dom.lbTabBadge.textContent = selectedCount;

    dom.lbTableBody.innerHTML = '';
    if (tierSections.length === 0) {
      if (dom.lbEmptyState) {
        const isDailyLb = isDailyCourseId(lbCourseKey);
        const activeTierObj = lbTierFilter !== 'ALL' ? CAR_TIERS.find((t) => t.id === lbTierFilter) : null;
        if (lbSyncError) {
          dom.lbEmptyState.textContent = lbSyncError;
        } else if (lbScope === 'PLAYER' && !uid) {
          dom.lbEmptyState.textContent = 'Sign in with Google to view and submit your online times.';
        } else if (activeTierObj) {
          dom.lbEmptyState.textContent = lbScope === 'PLAYER'
            ? `No personal online times in ${activeTierObj.name} on this circuit yet.`
            : `No online runs in ${activeTierObj.name} on this circuit yet.`;
        } else if (lbScope === 'PLAYER') {
          dom.lbEmptyState.textContent = isDailyLb
            ? 'No personal online times on today\'s Daily Map yet. Launch Daily Map to set one.'
            : 'No personal online times on this circuit yet. Launch Time-Attack to record one.';
        } else {
          dom.lbEmptyState.textContent = isDailyLb
            ? 'No online runs on today\'s Daily Map yet. Sign in and launch Daily Map to claim #1.'
            : 'No online runs on this circuit yet. Sign in and launch Time-Attack to claim #1.';
        }
        dom.lbEmptyState.classList.remove('hidden');
      }
      return;
    }
    if (dom.lbEmptyState) dom.lbEmptyState.classList.add('hidden');

    for (const section of tierSections) {
      const { tier, rows } = section;
      const groupTr = document.createElement('tr');
      groupTr.className = `lb-tier-group-row tier-${tier.id}`;
      const groupTd = document.createElement('td');
      groupTd.colSpan = 7;
      groupTd.innerHTML = `
        <div class="lb-tier-group-bar">
          <span class="lb-tier-group-title">
            <span>${tier.name}</span>
            <span class="lb-tier-group-sub">${tier.subtitle}</span>
          </span>
          <span class="lb-tier-group-count">${rows.length} ${rows.length === 1 ? 'run' : 'runs'}</span>
        </div>
      `;
      groupTr.appendChild(groupTd);
      dom.lbTableBody.appendChild(groupTr);

      for (const row of rows) {
        const tr = document.createElement('tr');
        const isLatest = latestRunId && row.id === latestRunId;
        if (row.isMine) tr.classList.add('row-you');
        if (isLatest) tr.classList.add('row-latest');

        const rankCls = row.rank <= 3 ? ` rank-${row.rank}` : '';
        const carShort = CAR_META[row.carKey]?.short || row.carKey;
        const dotCls = CAR_DOT_CLASS[row.carKey] || 'dot-ae86';

        const tdRank = document.createElement('td');
        tdRank.className = `rank-cell${rankCls}`;
        tdRank.textContent = `${row.rank}`;

        const tdCar = document.createElement('td');
        const carBadge = document.createElement('span');
        carBadge.className = 'car-badge';
        const dot = document.createElement('span');
        dot.className = `cat-dot ${dotCls}`;
        dot.setAttribute('aria-hidden', 'true');
        carBadge.append(dot, document.createTextNode(carShort));
        tdCar.appendChild(carBadge);

        const tdDriver = document.createElement('td');
        const driverWrap = document.createElement('div');
        driverWrap.className = 'driver-cell';

        const nameSpan = document.createElement('span');
        nameSpan.textContent = row.driverName;
        driverWrap.appendChild(nameSpan);

        if (row.isMine) {
          const youTag = document.createElement('span');
          youTag.className = 'inline-marker marker-you';
          youTag.textContent = 'You';
          driverWrap.appendChild(youTag);
        }

        if (row.isTierRecord) {
          const wrTag = document.createElement('span');
          wrTag.className = 'inline-marker marker-wr';
          wrTag.textContent = 'Tier #1';
          driverWrap.appendChild(wrTag);
        }

        if (isLatest) {
          const newTag = document.createElement('span');
          newTag.className = 'inline-marker marker-new';
          newTag.textContent = 'New';
          driverWrap.appendChild(newTag);
        }
        tdDriver.appendChild(driverWrap);

        const tdTime = document.createElement('td');
        tdTime.className = 'num-col';
        tdTime.textContent = formatTime(row.time);

        const tdDrift = document.createElement('td');
        tdDrift.className = 'num-col';
        tdDrift.textContent = row.driftScore.toLocaleString();

        const tdSurf = document.createElement('td');
        tdSurf.className = row.weather === 'RAIN' ? 'surf-rain' : 'surf-dry';
        tdSurf.textContent = row.weather === 'RAIN' ? 'Rain' : 'Dry';

        const tdReplay = document.createElement('td');
        tdReplay.className = 'replay-col';
        if (row.classRank <= 5) {
          const repBtn = document.createElement('button');
          repBtn.type = 'button';
          repBtn.className = 'lb-replay-btn';
          if (lbReplayCache[row.id] === null && !replayUploadInFlight[row.id]) {
            repBtn.textContent = 'No Replay';
            repBtn.disabled = true;
            repBtn.title = 'Run predates leaderboard replay archiving';
          } else {
            repBtn.textContent = 'Watch';
            repBtn.setAttribute('aria-label', `Watch ${row.driverName} ${carShort} replay`);
            repBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              try { audio.init(); } catch {}
              openLeaderboardReplay(row, repBtn);
              repBtn.blur();
            });
          }
          tdReplay.appendChild(repBtn);
        } else {
          const dash = document.createElement('span');
          dash.className = 'lb-replay-dash';
          dash.setAttribute('aria-hidden', 'true');
          dash.textContent = '—';
          tdReplay.appendChild(dash);
        }

        tr.append(tdRank, tdCar, tdDriver, tdTime, tdDrift, tdSurf, tdReplay);
        dom.lbTableBody.appendChild(tr);
      }
    }
  }

  async function openLeaderboardReplay(row, btnEl) {
    if (!row || !row.id) return;

    if (replayUploadInFlight[row.id]) {
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.classList.add('loading');
        btnEl.textContent = 'Loading...';
      }
      try {
        await replayUploadInFlight[row.id];
      } catch {}
      if (btnEl) {
        btnEl.classList.remove('loading');
        btnEl.textContent = 'Watch';
        btnEl.disabled = false;
      }
    }

    if (lbReplayCache[row.id] === null) {
      if (btnEl) {
        btnEl.textContent = 'No Replay';
        btnEl.disabled = true;
      }
      return;
    }

    let rep = lbReplayCache[row.id];
    if (!rep) {
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.classList.add('loading');
        btnEl.textContent = 'Loading...';
      }
      try {
        rep = await fetchLeaderboardRunReplay(row.id);
      } catch (err) {
        console.warn('Failed to fetch leaderboard replay:', err);
        rep = null;
      }
      if (btnEl) btnEl.classList.remove('loading');

      if (!rep || !Array.isArray(rep.frames) || rep.frames.length < 2) {
        lbReplayCache[row.id] = null;
        if (btnEl) {
          btnEl.textContent = 'No Replay';
          btnEl.disabled = true;
          btnEl.title = 'Run predates leaderboard replay archiving';
        }
        return;
      }
      lbReplayCache[row.id] = rep;
      if (btnEl) {
        btnEl.textContent = 'Watch';
        btnEl.disabled = false;
      }
    }

    const courseObj = getCourse(row.courseId);
    replayData = {
      frames: rep.frames,
      nodes: courseObj.nodes,
      mode: isDailyCourseId(row.courseId) ? MODE_DAILY : MODE_TA,
      courseKey: row.courseId,
      carKey: row.carKey,
      weather: rep.weather === 'RAIN' ? 'RAIN' : 'DRY',
      pbGhost: null,
      wrGhost: null,
      wasCrash: false,
      driverName: row.driverName,
      runTime: rep.time
    };
    replayState.returnTab = 'LEADERBOARD';
    openReplay();
  }

  function ensureBattleStage(forceReroll = false) {
    if (forceReroll) {
      battleSeed = ((battleSeed + 104729 + Math.floor(Math.random() * 99991)) >>> 0) || 1;
    }
    const spec = CAR_PRESETS[selectedCarKey] || CAR_PRESETS.AE86;
    if (!battleCourse || forceReroll || battleCourse._carKey !== selectedCarKey) {
      battleCourse = buildRivalBattleCourse(battleSeed, {
        targetSeconds: 180,
        carMaxSpeed: spec.maxSpeed
      });
      battleCourse._carKey = selectedCarKey;
      battleRivalProfile = pickTougeRival(selectedCarKey, battleSeed);
    }
    return battleCourse;
  }

  function refreshSetupUI() {
    const spec = CAR_PRESETS[selectedCarKey];
    const courseLabel = formatCourseLabel(activeCourse.name);
    const isTA = gameMode === MODE_TA;
    const isBattle = gameMode === MODE_BATTLE;
    const isDaily = gameMode === MODE_DAILY;
    const isTimed = isTimedMode();
    const supportsManualWeather = gameMode !== MODE_UNLIM;
    const atmo = getActiveAtmosphere();

    activeGarageTierId = spec.tier || activeGarageTierId;
    renderGarageSelector();
    if (activeModalTab === 'CUSTOM') {
      renderCustomShopUI();
    }

    for (const cKey of COURSE_ORDER) {
      const btn = dom[`btnTrack${cKey}`];
      if (btn) btn.classList.toggle('active', isTA && selectedCourseKey === cKey);
    }
    if (dom.courseSelectBlock) {
      dom.courseSelectBlock.classList.toggle('dimmed', !isTA);
      dom.courseSelectBlock.classList.toggle('hidden', isBattle);
    }

    if (dom.dailyBanner) {
      dom.dailyBanner.classList.toggle('hidden', !isDaily);
      if (isDaily) {
        const dc = getCourse(dailyCourseId);
        if (dom.dailyBannerDate) dom.dailyBannerDate.textContent = `DAILY · ${formatDailyDateLabel(dailyCourseId)}`;
        if (dom.dailyBannerTitle) dom.dailyBannerTitle.textContent = dc.name;
        if (dom.dailyBannerMeta) {
          dom.dailyBannerMeta.textContent = `${dc.dailyArchetype || 'Daily Stage'} · ${dc.sectorCount || 7} Sectors · ${dc.lengthKm || 2.1} km · Drill with R`;
        }
        if (dom.dailyBannerCountdown) {
          dom.dailyBannerCountdown.textContent = formatDailyCountdown(getMsUntilNextDailyReset());
        }
      }
    }

    if (dom.battleBanner) {
      dom.battleBanner.classList.toggle('hidden', !isBattle);
      if (isBattle) {
        const bc = ensureBattleStage(false);
        const rProf = battleRivalProfile || pickTougeRival(selectedCarKey, battleSeed);
        const rSpec = CAR_PRESETS[rProf.carKey] || CAR_PRESETS.RX7;
        const estMin = ((bc.estimatedSeconds || 180) / 60).toFixed(1);
        if (dom.battleBannerPass) dom.battleBannerPass.textContent = bc.name;
        if (dom.battleBannerMeta) {
          dom.battleBannerMeta.textContent = `~${estMin} min · ${bc.lengthKm || 11.4} km · ${bc.sectorCount || 26} Sectors · Contact Penalties On`;
        }
        if (dom.battleBannerRival) {
          dom.battleBannerRival.textContent = '';
          const prefix = document.createTextNode('Rival: ');
          const nameEl = document.createElement('strong');
          nameEl.textContent = rProf.name;
          const suffix = document.createTextNode(` · ${rSpec.name} (${rProf.team}) · Side-by-Side Launch`);
          dom.battleBannerRival.append(prefix, nameEl, suffix);
        }
      }
    }

    if (dom.btnTrackHud) {
      dom.btnTrackHud.style.display = (isTimed || isBattle) ? 'inline-block' : 'none';
      dom.btnTrackHud.textContent = isBattle
        ? `New Pass`
        : (isDaily ? `Daily · ${courseLabel}` : courseLabel);
    }

    if (dom.btnCarHud) {
      dom.btnCarHud.textContent = spec.short;
      dom.btnCarHud.classList.toggle('quattro-on', !!spec.isRally);
      dom.btnCarHud.classList.toggle('gt3-on', !!spec.isGT3);
      dom.btnCarHud.classList.toggle('hyper-on', !!spec.isHyper);
      dom.btnCarHud.classList.toggle('f1-on', !!spec.isF1);
      dom.btnCarHud.classList.toggle('bike-on', !!spec.isBike);
    }

    if (dom.surfaceGroup) dom.surfaceGroup.classList.toggle('dimmed', !supportsManualWeather);
    if (dom.surfaceLabelHint) dom.surfaceLabelHint.textContent = supportsManualWeather ? 'Key T' : 'Dynamic Cycle';
    if (dom.btnWeatherDry) dom.btnWeatherDry.classList.toggle('active', supportsManualWeather && !isRain);
    if (dom.btnWeatherRain) dom.btnWeatherRain.classList.toggle('active-rain', supportsManualWeather && isRain);
    if (dom.btnWeatherHud) {
      dom.btnWeatherHud.textContent = atmo.label;
      dom.btnWeatherHud.classList.toggle('rain-on', atmo.rainIntensity > 0.2 || atmo.surfaceWetness > 0.35);
    }

    if (dom.btnPaceOn) dom.btnPaceOn.classList.toggle('active', paceNotesEnabled);
    if (dom.btnPaceOff) dom.btnPaceOff.classList.toggle('active', !paceNotesEnabled);
    if (!paceNotesEnabled && dom.paceNote) dom.paceNote.classList.remove('visible', 'danger');

    if (dom.ghostGroup) dom.ghostGroup.classList.toggle('dimmed', !isTimed);
    if (dom.ghostLabelHint) dom.ghostLabelHint.textContent = isBattle ? '1v1 AI' : (isDaily ? 'Daily Map' : 'Time-Attack');
    if (dom.btnGhostPB) {
      dom.btnGhostPB.classList.toggle('active-pb', ghostPrefs.pb);
      dom.btnGhostPB.setAttribute('aria-pressed', String(ghostPrefs.pb));
    }
    if (dom.btnGhostWR) {
      dom.btnGhostWR.classList.toggle('active-wr', ghostPrefs.wr);
      dom.btnGhostWR.setAttribute('aria-pressed', String(ghostPrefs.wr));
    }

    const isLowGfx = gfxQuality === 'LOW';
    if (dom.btnGfxHigh) {
      dom.btnGfxHigh.classList.toggle('active', !isLowGfx);
      dom.btnGfxHigh.setAttribute('aria-pressed', String(!isLowGfx));
    }
    if (dom.btnGfxLow) {
      dom.btnGfxLow.classList.toggle('active', isLowGfx);
      dom.btnGfxLow.setAttribute('aria-pressed', String(isLowGfx));
    }
    if (dom.gfxLabelHint) {
      dom.gfxLabelHint.textContent = gfxAutoSwitched ? 'Auto-Low' : 'Auto-Opt';
    }
    if (dom.btnGfxHud) {
      dom.btnGfxHud.textContent = isLowGfx ? 'GFX: Low' : 'GFX: High';
      dom.btnGfxHud.classList.toggle('gfx-low', isLowGfx);
    }

    if (dom.btnDamageOn) {
      dom.btnDamageOn.classList.toggle('active', damageEnabled);
      dom.btnDamageOn.setAttribute('aria-pressed', String(damageEnabled));
    }
    if (dom.btnDamageOff) {
      dom.btnDamageOff.classList.toggle('active', !damageEnabled);
      dom.btnDamageOff.setAttribute('aria-pressed', String(!damageEnabled));
    }
  }

  function setDamageEnabled(enabled, announce = false) {
    damageEnabled = Boolean(enabled);
    saveStorage(DAMAGE_STORAGE_KEY, damageEnabled);
    const spec = CAR_PRESETS[selectedCarKey] || CAR_PRESETS.AE86;
    if (!damageEnabled) {
      carStatus = createCarStatus(Boolean(spec.isBike));
      debrisParticles = [];
    }
    lastDamageFx = computeDamageEffects(damageEnabled ? carStatus : null, spec);
    refreshSetupUI();
    renderCarStatusHud(true);
    if (initialized && overlayOpen) renderIdleFrame();
    if (announce) {
      showBannerToast('Damage Model', damageEnabled ? 'Realistic Parts & Aero' : 'Damage Off', 1400);
    }
  }

  function setGraphicsQuality(mode, fromUser = true, announce = false) {
    const next = mode === 'LOW' ? 'LOW' : 'HIGH';
    gfxQuality = next;
    if (fromUser) {
      gfxUserPinned = true;
      gfxAutoSwitched = false;
      saveStorage(GFX_QUALITY_STORAGE_KEY, next);
    } else if (next === 'LOW') {
      gfxAutoSwitched = true;
    }
    perfMonitor.slowFrames = 0;
    document.body.dataset.gfx = next.toLowerCase();

    if (next === 'LOW') {
      const cap = MAX_SKIDS_LOW;
      if (skidMarks.length > cap) {
        skidMarks = skidMarks.slice(-cap);
        skidWriteIdx = 0;
      }
      if (smokeParticles.length > 45) smokeParticles.length = 45;
      if (sparkParticles.length > 40) sparkParticles.length = 40;
      tailTrailL = [];
      tailTrailR = [];
      tailTrailC = [];
    }

    resizeCanvas();
    refreshSetupUI();
    if (announce) {
      showBannerToast('Graphics Quality', next === 'LOW' ? 'Low (Fast FPS)' : 'High (Full FX)', 1400);
    }
  }

  function toggleGhostPref(kind) {
    const k = String(kind || '').toUpperCase();
    if (k === 'PB') ghostPrefs.pb = !ghostPrefs.pb;
    else if (k === 'WR') ghostPrefs.wr = !ghostPrefs.wr;
    saveStorage(GHOST_PREFS_STORAGE_KEY, ghostPrefs);
    refreshSetupUI();
    updateHudStaticMode();
    if (initialized && overlayOpen) renderIdleFrame();
  }

  function selectCourse(courseKey, announce = false) {
    if (!COURSE_ORDER.includes(courseKey)) return;
    selectedCourseKey = courseKey;
    lbCourseKey = courseKey;
    activeCourse = getCourse(courseKey);
    if (gameMode !== MODE_TA) gameMode = MODE_TA;
    ensureCourseSubscription(courseKey);
    ensureWorldRecordGhost(courseKey, selectedCarKey);
    dom.resultBanner.classList.remove('visible', 'crash');
    resetRun();
    if (announce) showBannerToast(activeCourse.tag, activeCourse.name, 1500);
  }

  function selectCar(key, announce = false) {
    if (!CAR_PRESETS[key]) return;
    const changed = selectedCarKey !== key;
    selectedCarKey = key;
    tailTrailL = []; tailTrailR = []; tailTrailC = [];
    car.leanAngle = car.prevLean = car.wheelie = car.prevWheelie = 0;
    car.prevRearL = car.prevRearR = null;
    ensureWorldRecordGhost(getActiveCourseId(), key);
    if (gameMode !== MODE_DAILY) ensureWorldRecordGhost(dailyCourseId, key);

    if (changed) {
      const nextSpec = getActiveCarSpec(key, true);
      carStatus = createCarStatus(Boolean(nextSpec.isBike));
      lastDamageFx = computeDamageEffects(damageEnabled ? carStatus : null, nextSpec);
      debrisParticles = [];
      customLastNote = '';
    }

    if (changed && gameMode === MODE_BATTLE) {
      ensureBattleStage(false);
      dom.resultBanner.classList.remove('visible', 'crash');
      resetRun();
    } else if (changed && isTimedMode() && runStarted && !runFinished && !runCrashed) {
      dom.resultBanner.classList.remove('visible', 'crash');
      resetRun();
    } else {
      refreshSetupUI();
      updateHudStaticMode();
    }

    if (announce) {
      const chosen = CAR_PRESETS[key];
      const sub = chosen.isF1
        ? 'Grand Prix V10 Spec'
        : (chosen.isBike
          ? 'MotoGP 2-Wheel Spec'
          : (chosen.isHyper
            ? 'Hypercar Aero Spec'
            : (chosen.isGT3
              ? 'GT3 Endurance Spec'
              : (chosen.isRally ? 'Group B Rally Legend' : 'Touge Street Spec'))));
      showBannerToast(sub, chosen.name, 1300);
    }
  }

  function setWeather(rain, announce = false) {
    if (gameMode === MODE_UNLIM) {
      if (announce) showBannerToast('Dynamic Weather', 'Unlimited Mode Auto-Cycles', 1400);
      return;
    }
    isRain = !!rain;
    // Snap immediately when choosing pre-race weather in setup menu;
    // transition smoothly when switching live on track.
    if (overlayOpen && !runStarted) {
      const level = isRain ? 1 : 0;
      weatherState = { rainLevel: level, surfaceWetness: level, gripFactor: 1.0 - 0.22 * level };
    }
    refreshSetupUI();
    if (initialized && overlayOpen) renderIdleFrame();
    if (announce) {
      const liveTransition = !overlayOpen || runStarted;
      const msg = liveTransition
        ? (isRain ? 'Rain Moving In' : 'Skies Clearing')
        : (isRain ? 'Midnight Rain' : 'Dry Asphalt');
      showBannerToast('Surface Conditions', msg, 1500);
    }
  }

  function setPaceNotes(enabled) {
    paceNotesEnabled = !!enabled;
    refreshSetupUI();
  }

  function refreshOverlayRecords() {
    const taRec = getActiveCourseRecord(selectedCourseKey);
    const dailyRec = getActiveCourseRecord(dailyCourseId);
    const taCourse = getCourse(selectedCourseKey);
    const dailyCourse = getCourse(dailyCourseId);
    const spec = CAR_PRESETS[selectedCarKey];
    const taCourseLabel = formatCourseLabel(taCourse.name);
    const dailyCourseLabel = formatCourseLabel(dailyCourse.name);

    if (dom.taCardTag) dom.taCardTag.textContent = `${taCourseLabel} · ${spec.short} Ghost`;
    if (dom.ovCarBestLbl) dom.ovCarBestLbl.textContent = `${spec.short} Best`;
    dom.ovBestTime.textContent = formatTime(taRec.bestTime);
    dom.ovBestTaScore.textContent = (taRec.bestScore || 0).toLocaleString();

    if (dom.dailyCardTag) dom.dailyCardTag.textContent = `${formatDailyDateLabel(dailyCourseId)} · ${dailyCourseLabel}`;
    if (dom.ovDailyCarBestLbl) dom.ovDailyCarBestLbl.textContent = `${spec.short} Best`;
    if (dom.ovDailyBestTime) dom.ovDailyBestTime.textContent = formatTime(dailyRec.bestTime);
    if (dom.ovDailyCountdown) dom.ovDailyCountdown.textContent = formatDailyCountdown(getMsUntilNextDailyReset());

    dom.ovHighScore.textContent = unlimRecords.highScore.toLocaleString();
    dom.ovMaxSectors.textContent = unlimRecords.maxSectors;

    const previewRival = battleRivalProfile || pickTougeRival(selectedCarKey, battleSeed);
    const previewRivalCar = CAR_PRESETS[previewRival.carKey] || CAR_PRESETS.RX7;
    if (dom.battleCardTag) dom.battleCardTag.textContent = `~3 Min · vs ${previewRival.name} (${previewRivalCar.short})`;
    if (dom.ovBattleWins) dom.ovBattleWins.textContent = String(battleRecords.wins || 0);
    if (dom.ovBattleBest) dom.ovBattleBest.textContent = formatTime(battleRecords.bestTime);

    const isTA = gameMode === MODE_TA;
    const isBattle = gameMode === MODE_BATTLE;
    const isDaily = gameMode === MODE_DAILY;
    const isUnlim = gameMode === MODE_UNLIM;
    dom.cardTimeAttack.classList.toggle('selected-ta', isTA);
    dom.cardTimeAttack.setAttribute('aria-pressed', String(isTA));
    if (dom.cardBattle) {
      dom.cardBattle.classList.toggle('selected-battle', isBattle);
      dom.cardBattle.setAttribute('aria-pressed', String(isBattle));
    }
    if (dom.cardDaily) {
      dom.cardDaily.classList.toggle('selected-daily', isDaily);
      dom.cardDaily.setAttribute('aria-pressed', String(isDaily));
    }
    dom.cardUnlimited.classList.toggle('selected-unlim', isUnlim);
    dom.cardUnlimited.setAttribute('aria-pressed', String(isUnlim));
    dom.btnStartRun.classList.toggle('cyan-btn', isUnlim);
    dom.btnStartRun.classList.toggle('emerald-btn', isDaily);
    dom.btnStartRun.classList.toggle('crimson-btn', isBattle);

    const totalCourseEntries = String(getCourseEntries(getActiveCourseId()).length);
    if (dom.lbTabBadge) dom.lbTabBadge.textContent = totalCourseEntries;

    refreshSetupUI();
    renderAuthBar();
    if (activeModalTab === 'LEADERBOARD') renderLeaderboardUI();
    if (initialized && overlayOpen) renderIdleFrame();
  }

  function updateHudStaticMode() {
    const isTimed = isTimedMode();
    const isBattle = gameMode === MODE_BATTLE;
    const isDaily = gameMode === MODE_DAILY;
    const isUnlim = gameMode === MODE_UNLIM;
    const spec = CAR_PRESETS[selectedCarKey];
    const rec = getActiveCourseRecord();

    dom.hudModeName.textContent = isBattle
      ? `RIVAL BATTLE · ${activeCourse.name}`
      : (isDaily
        ? `DAILY · ${activeCourse.name} · ${spec.short}`
        : (isTimed ? `${activeCourse.name} · ${spec.short}` : `UNLIMITED · ${spec.short}`));
    dom.hudModeName.classList.toggle('unlimited', isUnlim);
    dom.hudModeName.classList.toggle('daily', isDaily);
    dom.hudModeName.classList.toggle('battle', isBattle);
    dom.telemetryCard.classList.toggle('unlimited-border', isUnlim);
    dom.telemetryCard.classList.toggle('daily-border', isDaily);
    dom.telemetryCard.classList.toggle('battle-border', isBattle);
    if (dom.hudAtmosphere) dom.hudAtmosphere.classList.toggle('hidden', !isUnlim);

    if (isBattle) {
      dom.lblPrimary.textContent = 'Battle Time';
      dom.valPrimary.className = 'stat-val highlight';
      dom.lblSecondary.textContent = 'Progress';
      dom.valSecondary.textContent = '0%';
      dom.lblTertiary.textContent = 'Penalties';
      dom.valTertiary.textContent = '0.0s';
      dom.valTertiary.classList.remove('penalty-active');
    } else {
      dom.lblPrimary.textContent = isTimed ? 'Run Time' : 'Sectors';
      dom.valPrimary.className = isDaily ? 'stat-val emerald' : (isTimed ? 'stat-val highlight' : 'stat-val cyan');
      dom.lblSecondary.textContent = isTimed ? `${spec.short} Best` : 'High Score';
      dom.valSecondary.textContent = isTimed ? formatTime(rec.bestTime) : unlimRecords.highScore.toLocaleString();
      dom.lblTertiary.textContent = isTimed ? 'Drift Score' : 'Score';
      dom.valTertiary.classList.remove('penalty-active');
    }

    const hasPB = ghostPrefs.pb && Boolean(rec.ghost && rec.ghost.length > 0);
    const hasWR = ghostPrefs.wr && Boolean(rec.wrGhost && rec.wrGhost.frames && rec.wrGhost.frames.length > 0);
    const ghostStatus = (hasWR && hasPB) ? 'WR + PB' : (hasWR ? 'WR Ghost' : (hasPB ? 'PB Ghost' : 'No Ghost'));
    const rProf = battleRivalProfile || pickTougeRival(selectedCarKey, battleSeed);
    dom.minimapTitle.textContent = isBattle
      ? activeCourse.name
      : (isDaily ? `DAILY · ${activeCourse.name}` : (isTimed ? activeCourse.name : 'Touge Radar'));
    dom.minimapSub.textContent = isBattle
      ? `vs ${rProf.name}`
      : (isTimed ? ghostStatus : 'Ahead 3x');
    refreshOverlayRecords();
  }

  function launchGame(announceBanner = true) {
    if (replayState.active) closeReplay();
    if (runFinished || runCrashed) {
      dom.resultBanner.classList.remove('visible', 'crash');
      resetRun();
    }
    hasLaunchedOnce = true;
    overlayOpen = false;
    dom.overlay.classList.add('hidden');
    clearInputKeys();
    syncBodyState();
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (announceBanner && !runStarted) {
      const isTimed = isTimedMode();
      const isBattle = gameMode === MODE_BATTLE;
      const rProf = battleRivalProfile || pickTougeRival(selectedCarKey, battleSeed);
      const rCar = CAR_PRESETS[rProf.carKey] || CAR_PRESETS.RX7;
      const subText = isBattle
        ? `vs ${rProf.name} (${rCar.short})`
        : (isTimed
          ? `${CAR_PRESETS[selectedCarKey].name} · ${isRain ? 'Rain' : 'Dry'}`
          : `${CAR_PRESETS[selectedCarKey].name} · Dynamic Weather`);
      const bannerTitle = isBattle
        ? `Rival Battle · ${activeCourse.name}`
        : (gameMode === MODE_DAILY
          ? `Daily · ${activeCourse.name}`
          : (gameMode === MODE_TA ? `${activeCourse.name} · Time-Attack` : 'Unlimited Sudden-Death'));
      showBannerToast(bannerTitle, subText, 1900);
    }
    ensureLoopRunning();
  }

  function setMode(newMode, launchImmediately = false) {
    gameMode = newMode;
    if (newMode === MODE_DAILY) {
      dailyCourseId = getDailyCourseId();
      lbCourseKey = dailyCourseId;
      ensureCourseSubscription(dailyCourseId);
      ensureWorldRecordGhost(dailyCourseId, selectedCarKey);
    } else if (newMode === MODE_TA) {
      lbCourseKey = selectedCourseKey;
      ensureCourseSubscription(selectedCourseKey);
      ensureWorldRecordGhost(selectedCourseKey, selectedCarKey);
    } else if (newMode === MODE_BATTLE) {
      ensureBattleStage(false);
    }
    dom.resultBanner.classList.remove('visible', 'crash');
    resetRun();
    if (launchImmediately) {
      launchGame(false);
      const bannerTitle = gameMode === MODE_BATTLE
        ? `Rival Battle · ${activeCourse.name}`
        : (gameMode === MODE_DAILY
          ? `Daily Map · ${activeCourse.name}`
          : (gameMode === MODE_TA ? `Time-Attack · ${activeCourse.name}` : 'Unlimited Sudden-Death'));
      showBannerToast(bannerTitle, 'Hold Gas to Launch', 1800);
    }
  }

  function syncDailyClock() {
    const todayId = getDailyCourseId();
    const rolledOver = todayId !== dailyCourseId;
    if (rolledOver) {
      const prevDailyId = dailyCourseId;
      dailyCourseId = todayId;
      if (lbCourseKey === prevDailyId) {
        lbCourseKey = dailyCourseId;
        ensureCourseSubscription(dailyCourseId);
      }
      if (gameMode === MODE_DAILY) {
        ensureCourseSubscription(dailyCourseId);
        ensureWorldRecordGhost(dailyCourseId, selectedCarKey);
        if (overlayOpen || !runStarted) {
          resetRun();
        }
        const nextCourse = getCourse(dailyCourseId);
        showBannerToast('New Daily Map Live!', nextCourse.name, 2600);
      }
      if (initialized) refreshOverlayRecords();
      return;
    }

    if (overlayOpen) {
      const cd = formatDailyCountdown(getMsUntilNextDailyReset());
      if (dom.ovDailyCountdown) dom.ovDailyCountdown.textContent = cd;
      if (dom.dailyBannerCountdown && gameMode === MODE_DAILY) dom.dailyBannerCountdown.textContent = cd;
    }
  }

  function openPauseMenu(kicker = 'Mountain Pass & Grand Prix', title = 'MIDNIGHT TOUGE', tab = 'SETUP') {
    overlayOpen = true;
    clearInputKeys();
    const spec = CAR_PRESETS[selectedCarKey];
    const atmo = getActiveAtmosphere();
    audio.update(0.15, 0, 0, false, atmo.rainIntensity, spec.audioPitch, Boolean(spec.isRally));
    dom.ovKicker.textContent = kicker;
    dom.ovTitle.textContent = title;
    const canResume = hasLaunchedOnce && runStarted && !runFinished && !runCrashed;
    dom.btnStartRun.textContent = canResume ? 'Resume Run [Enter]' : 'Launch Run [Enter]';
    lbCourseKey = getActiveCourseId();
    refreshOverlayRecords();
    setModalTab(tab);
    dom.overlay.classList.remove('hidden');
    syncBodyState();
    renderIdleFrame();
  }

  async function postOnlineRun(runPayload, ghostFrames = null, replayFramesSnapshot = null) {
    const spec = CAR_PRESETS[runPayload.carKey] || CAR_PRESETS.AE86;
    const course = getCourse(runPayload.courseId);

    if (!currentUser) {
      pendingOnlineRun = { ...runPayload, ghostFrames, replayFrames: replayFramesSnapshot };
      dom.resHeadline.textContent = runPayload.localImprovedTime
        ? `New Local ${spec.short} Personal Best on ${course.name}`
        : `${course.name} Finished · Saved Locally`;
      dom.resDetails.textContent = `Time ${formatTime(runPayload.time)} · Local ${spec.short} Best ${formatTime(runPayload.localBestTime)} · Drift ${runPayload.driftScore.toLocaleString()}`;
      renderAuthBar();
      return;
    }

    pendingOnlineRun = null;
    dom.resHeadline.textContent = `Submitting ${spec.short} time to leaderboard...`;
    renderAuthBar();

    const expectedEntryId = buildEntryDocId(currentUser.uid, runPayload.courseId, runPayload.carKey);
    let resolveUploadGate = null;
    const hasReplayFrames = Array.isArray(replayFramesSnapshot) && replayFramesSnapshot.length >= 2;
    if (hasReplayFrames) {
      if (lbReplayCache[expectedEntryId] === null) delete lbReplayCache[expectedEntryId];
      replayUploadInFlight[expectedEntryId] = new Promise((resolve) => {
        resolveUploadGate = resolve;
      });
    }

    try {
      const res = await submitOnlineLeaderboardRun({
        user: currentUser,
        courseId: runPayload.courseId,
        carKey: runPayload.carKey,
        time: runPayload.time,
        driftScore: runPayload.driftScore,
        weather: runPayload.weather,
        driverName: driverCallsign
      });

      if (res.improvedTime && ghostFrames && ghostFrames.length > 0) {
        saveCarGhost(runPayload.courseId, runPayload.carKey, ghostFrames);
      }

      latestRunId = res.entryId;
      let newWorldRecord = false;
      if (ghostFrames && ghostFrames.length >= 2) {
        try {
          const wrRes = await uploadCourseWorldRecordGhost({
            user: currentUser,
            courseId: runPayload.courseId,
            carKey: runPayload.carKey,
            driverName: driverCallsign,
            time: runPayload.time,
            weather: runPayload.weather,
            ghostFrames,
            sourceStride: GHOST_STRIDE
          });
          if (wrRes && wrRes.uploaded) {
            newWorldRecord = true;
            ensureWorldRecordGhost(runPayload.courseId, runPayload.carKey, true);
          }
        } catch (wrErr) {
          console.warn('Skipped WR ghost sync:', wrErr);
        }
      }

      // Archive Top-5 class replay with keystroke mask when setting/improving a PB,
      // or backfill an existing Top-5 entry that does not have an archived replay yet.
      const effectiveBestTime = Number.isFinite(res.bestTime)
        ? Math.min(runPayload.time, res.bestTime)
        : runPayload.time;
      if (
        hasReplayFrames &&
        isTopFiveInClass(
          getCourseEntries(runPayload.courseId),
          runPayload.courseId,
          runPayload.carKey,
          effectiveBestTime,
          currentUser.uid
        )
      ) {
        try {
          const upRes = await uploadLeaderboardRunReplay({
            user: currentUser,
            courseId: runPayload.courseId,
            carKey: runPayload.carKey,
            driverName: driverCallsign,
            time: runPayload.time,
            weather: runPayload.weather,
            replayFrames: replayFramesSnapshot,
            onlyIfMissing: !res.improvedTime
          });
          if (upRes && upRes.uploaded) {
            lbReplayCache[res.entryId] = {
              id: res.entryId,
              ownerId: currentUser.uid,
              courseId: runPayload.courseId,
              carKey: runPayload.carKey,
              driverName: sanitizeDriverName(driverCallsign, 'DRIVER'),
              time: Math.round(Number(runPayload.time) * 1000) / 1000,
              weather: runPayload.weather === 'RAIN' ? 'RAIN' : 'DRY',
              frames: Array.isArray(upRes.frames) && upRes.frames.length >= 2 ? upRes.frames : replayFramesSnapshot
            };
          } else if (upRes && upRes.reason === 'already_exists') {
            delete lbReplayCache[res.entryId];
          } else {
            console.warn('Top-5 replay archive skipped:', upRes?.reason);
          }
        } catch (repErr) {
          console.warn('Skipped Top-5 replay archive:', repErr);
        }
      }

      dom.resHeadline.textContent = newWorldRecord
        ? `New #1 World Record Ghost on ${course.name} · ${spec.short}`
        : (res.improvedTime
          ? `New Online ${spec.short} Personal Best on ${course.name}`
          : (res.improvedDrift
            ? `New Online ${spec.short} Drift Best on ${course.name}`
            : `${course.name} Finish Gate Crossed · ${spec.short}`));
      dom.resDetails.textContent = `Time ${formatTime(runPayload.time)} · Online ${spec.short} Best ${formatTime(res.bestTime)} · Drift ${runPayload.driftScore.toLocaleString()}`;
      updateHudStaticMode();
      renderLeaderboardUI();
    } catch (err) {
      dom.resHeadline.textContent = `${course.name} Finished — Saved Locally (Sync Error)`;
      dom.resDetails.textContent = `Time ${formatTime(runPayload.time)} · Local ${spec.short} Best ${formatTime(runPayload.localBestTime)} · Could not upload online.`;
      console.error('Failed to submit online Time-Attack run:', err);
    } finally {
      if (resolveUploadGate) {
        delete replayUploadInFlight[expectedEntryId];
        resolveUploadGate();
      }
    }
  }

  function snapshotReplayData(wasCrash) {
    const frames = replayRec.slice();
    if (frames.length < 2) {
      replayData = null;
      if (dom.btnWatchReplay) dom.btnWatchReplay.classList.add('hidden');
      return;
    }
    const timed = isTimedMode();
    const activeCid = getActiveCourseId();
    const rec = timed ? getActiveCourseRecord(activeCid) : null;
    replayData = {
      frames,
      nodes: timed ? activeCourse.nodes : activeNodes.slice(),
      mode: gameMode,
      courseKey: activeCid,
      carKey: selectedCarKey,
      weather: isRain ? 'RAIN' : 'DRY',
      pbGhost: rec && rec.ghost ? rec.ghost.slice() : null,
      wrGhost: rec && rec.wrGhost ? rec.wrGhost : null,
      wasCrash
    };
    if (dom.btnWatchReplay) dom.btnWatchReplay.classList.remove('hidden');
  }

  function completeTimeAttackRun(exactTime) {
    runFinished = true;
    const activeCid = getActiveCourseId();
    const spec = CAR_PRESETS[selectedCarKey];
    const ghostSnapshot = currentGhostRec.length > 0 ? currentGhostRec.slice() : null;
    const driftScore = Math.round(scoreState.totalScore);
    const weather = isRain ? 'RAIN' : 'DRY';

    // Capture final replay frame at exact finish before saving PB ghost
    recordReplaySample();
    snapshotReplayData(false);
    const replaySnapshot = replayRec.length >= 2 ? replayRec.slice() : null;

    // Always persist personal best locally first (never uploaded unless signed in)
    const localRes = recordLocalPersonalBest(localPbStore, {
      courseId: activeCid,
      carKey: selectedCarKey,
      time: exactTime,
      driftScore,
      weather
    });
    localPbStore = localRes.store;
    saveStorage(LOCAL_PB_STORAGE_KEY, localPbStore);

    if (ghostSnapshot && (localRes.improvedTime || !getCarGhost(activeCid, selectedCarKey))) {
      saveCarGhost(activeCid, selectedCarKey, ghostSnapshot);
    }

    lbCourseKey = activeCid;
    lbTierFilter = 'ALL';
    ensureCourseSubscription(lbCourseKey);
    updateHudStaticMode();

    dom.resultBanner.className = 'result-banner visible';
    if (dom.btnResultBoard) dom.btnResultBoard.style.display = 'inline-block';

    const runPayload = {
      courseId: activeCid,
      carKey: selectedCarKey,
      time: exactTime,
      driftScore,
      weather,
      localImprovedTime: localRes.improvedTime,
      localBestTime: localRes.bestTime
    };

    if (!currentUser) {
      pendingOnlineRun = { ...runPayload, ghostFrames: ghostSnapshot, replayFrames: replaySnapshot };
      dom.resHeadline.textContent = localRes.improvedTime
        ? `New Local ${spec.short} Personal Best on ${activeCourse.name}`
        : `${activeCourse.name} Finished · Saved Locally`;
      dom.resDetails.textContent = `Time ${formatTime(exactTime)} · Local ${spec.short} Best ${formatTime(localRes.bestTime)} · Drift ${driftScore.toLocaleString()}`;
      openPauseMenu('Run Complete', 'FINISH', 'LEADERBOARD');
      return;
    }

    dom.resHeadline.textContent = `${activeCourse.name} Finish Gate Crossed · ${spec.short}`;
    dom.resDetails.textContent = `Time ${formatTime(exactTime)} · Drift ${driftScore.toLocaleString()} · ${spec.short}`;

    openPauseMenu('Run Complete', 'FINISH', 'LEADERBOARD');
    postOnlineRun(runPayload, ghostSnapshot, replaySnapshot);
  }

  function completeRivalBattle(exactTime) {
    runFinished = true;
    recordReplaySample();
    snapshotReplayData(false);

    const rName = rivalState ? rivalState.name : 'RIVAL';
    const outcome = evaluateBattleOutcome({
      playerTime: exactTime,
      penaltySeconds: battleState ? battleState.penaltySeconds : 0,
      rivalFinished: Boolean(rivalState && rivalState.finished),
      rivalFinishTime: rivalState ? rivalState.finishTime : null,
      rivalS: rivalState ? rivalState.s : 0,
      finishS: activeCourse.finishS,
      rivalSpeed: rivalState ? Math.max(280, rivalState.speed) : 520
    });

    battleRecords.races = (battleRecords.races || 0) + 1;
    if (outcome.won) {
      battleRecords.wins = (battleRecords.wins || 0) + 1;
      if (outcome.cleanRun) battleRecords.cleanWins = (battleRecords.cleanWins || 0) + 1;
      if (battleRecords.bestTime === null || outcome.playerAdjustedTime < battleRecords.bestTime) {
        battleRecords.bestTime = outcome.playerAdjustedTime;
      }
    }
    saveStorage(RIVAL_RECORDS_STORAGE_KEY, battleRecords);

    if (dom.penaltyBanner) dom.penaltyBanner.className = 'penalty-banner';
    dom.resultBanner.className = outcome.won ? 'result-banner visible' : 'result-banner crash visible';
    if (dom.btnResultBoard) dom.btnResultBoard.style.display = 'none';
    if (dom.btnResultSignIn) dom.btnResultSignIn.classList.add('hidden');

    if (outcome.won) {
      dom.resHeadline.textContent = outcome.cleanRun
        ? `Victory — ${rName} Defeated (Clean Run)`
        : `Victory — ${rName} Defeated on ${activeCourse.name}`;
    } else if (outcome.lostDueToPenalty) {
      dom.resHeadline.textContent = `Defeat by Contact Penalties (+${outcome.penaltySeconds.toFixed(1)}s)`;
    } else {
      dom.resHeadline.textContent = `Defeat — ${rName} Took ${activeCourse.name}`;
    }

    const marginAbs = Math.abs(outcome.marginSec).toFixed(2);
    const marginStr = outcome.won ? `Won by ${marginAbs}s` : `Lost by ${marginAbs}s`;
    const penStr = outcome.penaltySeconds > 0
      ? `Penalties +${outcome.penaltySeconds.toFixed(1)}s (${battleState ? battleState.penaltyCount : 0}x)`
      : 'Clean Race (0.0s Pen)';
    dom.resDetails.textContent = `Raw ${formatTime(outcome.playerRawTime)} · ${penStr} · Final ${formatTime(outcome.playerAdjustedTime)} vs ${rName} ${formatTime(outcome.rivalTime)} · ${marginStr}`;

    updateHudStaticMode();
    openPauseMenu(
      'Rival Battle Complete',
      outcome.won ? 'VICTORY' : (outcome.lostDueToPenalty ? 'PENALTY DEFEAT' : 'DEFEAT'),
      'SETUP'
    );
  }

  function triggerUnlimitedCrash() {
    runCrashed = true;
    recordReplaySample();
    snapshotReplayData(true);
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
    if (dom.btnResultBoard) dom.btnResultBoard.style.display = 'none';
    dom.resHeadline.textContent = isNewHigh ? 'Guardrail Impact — New High Score' : 'Sudden Death — Guardrail Crash';
    dom.resDetails.textContent = `Score ${scoreState.totalScore.toLocaleString()} · Sectors ${cleared} · Distance ${(scoreState.distanceMeters / 1000).toFixed(2)} km`;

    if (crashMenuTimer) clearTimeout(crashMenuTimer);
    crashMenuTimer = setTimeout(() => {
      crashMenuTimer = null;
      if (runCrashed) openPauseMenu('Sudden Death', 'RUN ENDED', 'SETUP');
    }, 650);
  }

  function getEngineBayOffset(spec) {
    const isRearMid = Boolean(spec.isF1 || spec.isHyper || spec.gt3Model === 'PORSCHE');
    return spec.isBike ? 4 : (isRearMid ? -8 : 13);
  }

  function triggerFireFailure() {
    if (runCrashed || runFinished) return;
    runCrashed = true;
    recordReplaySample();
    snapshotReplayData(true);

    const spec = CAR_PRESETS[selectedCarKey] || CAR_PRESETS.AE86;
    const nfx = Math.cos(car.angle), nfy = Math.sin(car.angle);
    const bayDist = getEngineBayOffset(spec);
    const hx = car.x + nfx * bayDist;
    const hy = car.y + nfy * bayDist;

    // Final burnout flare-up burst
    spawnCarFireParticles(hx, hy, nfx, nfy, 1.35, true);
    spawnSparks(hx, hy, nfx, nfy, gfxQuality === 'LOW' ? 14 : 28);
    audio.playCrash(1.38);
    cam.shake = 18;
    failActiveDrift('VEHICLE BURNED OUT');

    dom.resultBanner.className = 'result-banner crash visible';
    if (dom.btnResultBoard) dom.btnResultBoard.style.display = 'none';

    if (gameMode === MODE_UNLIM) {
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
      dom.resHeadline.textContent = isNewHigh
        ? 'Vehicle Burned Out — New High Score'
        : 'Run Failed — Vehicle Destroyed by Fire';
      dom.resDetails.textContent = `Score ${scoreState.totalScore.toLocaleString()} · Sectors ${cleared} · Engine Fire Burnout`;
    } else {
      dom.resHeadline.textContent = 'Run Failed — Vehicle Destroyed by Fire';
      dom.resDetails.textContent = `${activeCourse.name} · ${spec.short} · Elapsed ${formatTime(runTime)} · Press R to Retry`;
    }

    renderCarStatusHud(true);

    if (crashMenuTimer) clearTimeout(crashMenuTimer);
    crashMenuTimer = setTimeout(() => {
      crashMenuTimer = null;
      if (runCrashed) openPauseMenu('Run Failed', 'FIRE BURNOUT', 'SETUP');
    }, 780);
  }

  function recordReplaySample() {
    const sample = {
      t: runTime,
      x: car.x,
      y: car.y,
      vx: car.vx,
      vy: car.vy,
      angle: car.angle,
      roll: car.bodyRoll,
      lean: car.leanAngle,
      wheelie: car.wheelie,
      rotorGlow: car.rotorGlow,
      speed: car.speed,
      rpmNorm: car.rpmNorm,
      gear: car.gear,
      braking: car.braking,
      isDrifting: car.isDrifting,
      inGutter: car.inGutter,
      nodeIdx: car.nearestArrayIdx,
      tickCount,
      sectorProgress: gameMode === MODE_UNLIM ? (scoreState.distanceMeters / 260) : 0,
      keysMask: packKeyMask(keys)
    };
    if (replayRec.length > 0 && sample.t <= replayRec[replayRec.length - 1].t + 1e-6) {
      replayRec[replayRec.length - 1] = sample;
    } else {
      replayRec.push(sample);
    }
    const maxLen = gameMode === MODE_UNLIM ? 600 : 4800;
    if (replayRec.length > maxLen) {
      replayRec.splice(0, replayRec.length - maxLen);
    }
  }

  function resetRun() {
    if (crashMenuTimer) {
      clearTimeout(crashMenuTimer);
      crashMenuTimer = null;
    }
    runFinished = false; runCrashed = false; runStarted = false;
    tickCount = 0; runTime = 0;
    lastUnlimPhaseId = 'DUSK';
    if (gameMode === MODE_DAILY) {
      dailyCourseId = getDailyCourseId();
    }
    const initialRain = (gameMode !== MODE_UNLIM && isRain) ? 1 : 0;
    weatherState = {
      rainLevel: initialRain,
      surfaceWetness: initialRain,
      gripFactor: 1.0 - 0.22 * initialRain
    };

    skidMarks = []; skidWriteIdx = 0;
    smokeParticles = []; sparkParticles = []; flameParticles = []; debrisParticles = []; floatingPopups = [];
    tailTrailL = []; tailTrailR = []; tailTrailC = [];
    const activeSpec = getActiveCarSpec(selectedCarKey, true);
    carStatus = createCarStatus(Boolean(activeSpec.isBike));
    lastDamageFx = computeDamageEffects(damageEnabled ? carStatus : null, activeSpec);
    currentGhostRec = [];
    replayRec = [];
    replayData = null;
    if (dom.btnWatchReplay) dom.btnWatchReplay.classList.add('hidden');
    if (dom.penaltyBanner) dom.penaltyBanner.className = 'penalty-banner';
    hudCache.penCls = '';

    let spawnLatOffset = 0;
    if (isTimedMode()) {
      activeCourse = getCourse(getActiveCourseId());
      activeNodes = activeCourse.nodes;
      car.nearestArrayIdx = activeCourse.startNodeIdx;
      rivalState = null;
      battleState = null;
    } else if (gameMode === MODE_BATTLE) {
      activeCourse = ensureBattleStage(false);
      activeNodes = activeCourse.nodes;
      car.nearestArrayIdx = activeCourse.startNodeIdx;
      const rProf = battleRivalProfile || pickTougeRival(selectedCarKey, battleSeed);
      const rSpec = CAR_PRESETS[rProf.carKey] || CAR_PRESETS.RX7;
      battleState = createBattleState(rProf);
      rivalState = createRivalState(activeCourse, rProf, rSpec);
      // Player starts on the right lane (+34) cleanly alongside rival on left lane (-34)
      spawnLatOffset = 34;
    } else {
      rivalState = null;
      battleState = null;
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
    const spawnNx = -Math.sin(spawn.angle);
    const spawnNy = Math.cos(spawn.angle);
    car.x = car.prevX = spawn.x + spawnNx * spawnLatOffset;
    car.y = car.prevY = spawn.y + spawnNy * spawnLatOffset;
    car.angle = car.prevAngle = spawn.angle;
    car.vx = car.vy = car.angVel = car.steer = 0;
    car.bodyRoll = car.prevBodyRoll = 0;
    car.leanAngle = car.prevLean = car.wheelie = car.prevWheelie = 0;
    car.vForward = car.vLat = car.speed = car.slipAngle = 0;
    car.isDrifting = car.braking = car.handbraking = car.inGutter = false;
    car.rotorGlow = 0; car.rpmNorm = 0.18;
    car.gear = car.prevGear = 1; car.prevThrottle = 0;
    car.s = car.prevS = spawn.s; car.latOffset = spawnLatOffset;
    car.prevRearL = car.prevRearR = null;
    car.wallCooldown = car.wallTapCooldown = car.wallFlashTimer = 0;
    car.backfireCooldown = car.flutterCooldown = car.gutterPopupCooldown = 0;

    scoreState.totalScore = 0; scoreState.activeRaw = 0; scoreState.multiplier = 1;
    scoreState.comboTimer = 0; scoreState.sectorsCleared = 0;
    scoreState.startS = spawn.s; scoreState.distanceMeters = 0; scoreState.smoothedDelta = 0;

    cam.x = cam.prevX = car.x + Math.cos(car.angle) * 95;
    cam.y = cam.prevY = car.y + Math.sin(car.angle) * 95;
    cam.zoom = cam.prevZoom = 1.02;
    cam.shake = 0;
    cam.radarAngle = spawn.angle;

    if (dom.paceNote) dom.paceNote.classList.remove('visible', 'danger');
    updateHudStaticMode();
    renderCarStatusHud(true);
    syncBodyState();
  }

  // ==========================================================================
  // PARTICLES, TAILLIGHT TRAILS & SCORING HELPERS
  // ==========================================================================
  function addSkidSegment(x1, y1, x2, y2, alpha) {
    const cap = getMaxSkids();
    const seg = { x1, y1, x2, y2, alpha };
    if (skidMarks.length < cap) skidMarks.push(seg);
    else { skidMarks[skidWriteIdx % cap] = seg; skidWriteIdx = (skidWriteIdx + 1) % cap; }
  }

  function bankActiveDrift() {
    if (scoreState.activeRaw >= 25) {
      const gained = Math.round(scoreState.activeRaw * scoreState.multiplier);
      scoreState.totalScore += gained;
      audio.playBankChime(scoreState.multiplier);
      addPopup(car.x, car.y - 28, `BANKED +${gained.toLocaleString()}`, '#00f0ff');
    }
    scoreState.activeRaw = 0; scoreState.multiplier = 1; scoreState.comboTimer = 0;
  }

  function failActiveDrift(msg = 'COMBO LOST!') {
    if (scoreState.activeRaw >= 45) addPopup(car.x, car.y - 28, msg, '#ff2e55');
    scoreState.activeRaw = 0; scoreState.multiplier = 1; scoreState.comboTimer = 0;
  }

  function spawnSparks(x, y, nx, ny, count = 16) {
    const low = gfxQuality === 'LOW';
    const cap = low ? 40 : 120;
    const emit = low ? Math.max(2, Math.round(count * 0.45)) : count;
    for (let i = 0; i < emit; i++) {
      if (sparkParticles.length >= cap) break;
      const ang = Math.atan2(-ny, -nx) + (Math.random() - 0.5) * 2.4;
      const spd = 110 + Math.random() * 270;
      sparkParticles.push({
        x, y,
        vx: car.vx * 0.35 + Math.cos(ang) * spd,
        vy: car.vy * 0.35 + Math.sin(ang) * spd,
        life: 0.24 + Math.random() * 0.28, maxLife: 0.52
      });
    }
  }

  function spawnBackfire(fx, fy, rx, ry, isF1 = false) {
    audio.playBackfire();
    const pipeX = car.x - fx * (isF1 ? 25 : 22) + rx * (isF1 ? 0 : 5.5);
    const pipeY = car.y - fy * (isF1 ? 25 : 22) + ry * (isF1 ? 0 : 5.5);
    for (let i = 0; i < (isF1 ? 8 : 6); i++) {
      const ang = car.angle + Math.PI + (Math.random() - 0.5) * 0.42;
      const spd = 100 + Math.random() * 160;
      flameParticles.push({
        x: pipeX, y: pipeY,
        vx: car.vx * 0.5 + Math.cos(ang) * spd,
        vy: car.vy * 0.5 + Math.sin(ang) * spd,
        r: (isF1 ? 4.2 : 3.5) + Math.random() * 3.5,
        life: 0.08 + Math.random() * 0.09, maxLife: 0.17,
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

  function spawnDebrisShards(x, y, nx, ny, partKey, spec) {
    const low = gfxQuality === 'LOW';
    const cap = low ? 18 : 64;
    const count = low ? 4 : 9;
    const isCarbon = partKey === 'frontAero' || partKey === 'rearAero';
    const primaryColor = isCarbon
      ? ((spec.isF1 || spec.isRally) ? spec.bodyColor : '#151b26')
      : (spec.bodyColor || '#cbd5e1');
    const accentColor = spec.accentColor || spec.trimColor || '#334155';

    for (let i = 0; i < count; i++) {
      if (debrisParticles.length >= cap) debrisParticles.shift();
      const ang = Math.atan2(-ny, -nx) + (Math.random() - 0.5) * 2.1;
      const spd = 75 + Math.random() * 210;
      debrisParticles.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: car.vx * 0.45 + Math.cos(ang) * spd,
        vy: car.vy * 0.45 + Math.sin(ang) * spd,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 18,
        w: (isCarbon ? 4.5 : 3.8) + Math.random() * 4.5,
        h: 2.0 + Math.random() * 2.8,
        color: i % 3 === 0 ? accentColor : primaryColor,
        life: 1.6 + Math.random() * 1.1,
        maxLife: 2.7
      });
    }
  }

  function spawnHoodSmoke(x, y, isSteam, intensity) {
    const cap = gfxQuality === 'LOW' ? 45 : 140;
    if (smokeParticles.length >= cap) return;
    smokeParticles.push({
      x: x + (Math.random() - 0.5) * 5,
      y: y + (Math.random() - 0.5) * 5,
      vx: car.vx * 0.12 + (Math.random() - 0.5) * 24,
      vy: car.vy * 0.12 + (Math.random() - 0.5) * 24,
      r: 3.5 + Math.random() * 2.5,
      grow: 14 + intensity * 14,
      alpha: Math.min(0.44, 0.15 + intensity * 0.25),
      life: 0.42 + Math.random() * 0.26,
      maxLife: 0.68,
      wet: 0,
      tint: isSteam ? 'steam' : 'engine'
    });
  }

  function spawnCarFireParticles(hx, hy, nfx, nfy, intensity = 0.7, isBurst = false) {
    const isLow = gfxQuality === 'LOW';
    const flameCap = isLow ? 34 : 95;
    const smokeCap = isLow ? 50 : 150;
    const count = isBurst ? (isLow ? 8 : 16) : (isLow ? 1 : (intensity > 0.75 ? 3 : 2));

    for (let i = 0; i < count; i++) {
      if (flameParticles.length >= flameCap) flameParticles.shift();
      const spread = isBurst ? 9 : (4.5 + intensity * 3.5);
      const trailBack = isBurst ? (Math.random() - 0.5) * 95 : -(32 + car.speed * 0.14 + Math.random() * 42);
      const toneRoll = Math.random();
      const fireTone = toneRoll < 0.28 ? 'core' : (toneRoll < 0.72 ? 'mid' : 'outer');
      flameParticles.push({
        x: hx + (Math.random() - 0.5) * spread,
        y: hy + (Math.random() - 0.5) * spread,
        vx: car.vx * 0.28 + nfx * trailBack + (Math.random() - 0.5) * (isBurst ? 110 : 34),
        vy: car.vy * 0.28 + nfy * trailBack + (Math.random() - 0.5) * (isBurst ? 110 : 34),
        r: (fireTone === 'core' ? 3.2 : (fireTone === 'mid' ? 5.2 : 6.8)) * (0.72 + intensity * 0.42) + Math.random() * 2.2,
        life: (isBurst ? 0.34 : 0.20) + Math.random() * 0.16,
        maxLife: isBurst ? 0.50 : 0.36,
        blueCore: false,
        fireTone,
        aboveCar: true
      });
    }

    // Thick dark charcoal smoke rising off the fire
    if (smokeParticles.length < smokeCap && (isBurst || Math.random() < (isLow ? 0.45 : 0.75))) {
      const smokeCount = isBurst ? (isLow ? 4 : 8) : 1;
      for (let i = 0; i < smokeCount; i++) {
        smokeParticles.push({
          x: hx + (Math.random() - 0.5) * 7,
          y: hy + (Math.random() - 0.5) * 7,
          vx: car.vx * 0.15 - nfx * (18 + Math.random() * 28) + (Math.random() - 0.5) * 32,
          vy: car.vy * 0.15 - nfy * (18 + Math.random() * 28) + (Math.random() - 0.5) * 32,
          r: 4.5 + intensity * 3.0 + Math.random() * 2.5,
          grow: 18 + intensity * 16,
          alpha: Math.min(0.62, 0.28 + intensity * 0.28),
          life: 0.48 + Math.random() * 0.32,
          maxLife: 0.80,
          wet: 0,
          tint: 'fireSmoke'
        });
      }
    }

    // Floating glowing embers
    if (!isLow && (isBurst || Math.random() < 0.35)) {
      spawnSparks(hx, hy, -nfx, -nfy, isBurst ? 10 : 1);
    }
  }

  function stepParticles(dt) {
    stepTailTrail(tailTrailL, dt);
    stepTailTrail(tailTrailR, dt);
    stepTailTrail(tailTrailC, dt);

    const damp94 = Math.pow(0.94, dt * 60);
    const damp92 = Math.pow(0.92, dt * 60);
    const dampDebris = Math.pow(0.955, dt * 60);

    for (let i = smokeParticles.length - 1; i >= 0; i--) {
      const p = smokeParticles[i];
      p.life -= dt;
      if (p.life <= 0) smokeParticles.splice(i, 1);
      else { p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.grow * dt; }
    }
    for (let i = sparkParticles.length - 1; i >= 0; i--) {
      const p = sparkParticles[i];
      p.life -= dt;
      if (p.life <= 0) sparkParticles.splice(i, 1);
      else { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= damp94; p.vy *= damp94; }
    }
    for (let i = flameParticles.length - 1; i >= 0; i--) {
      const p = flameParticles[i];
      p.life -= dt;
      if (p.life <= 0) flameParticles.splice(i, 1);
      else { p.x += p.vx * dt; p.y += p.vy * dt; p.r *= damp92; }
    }
    for (let i = debrisParticles.length - 1; i >= 0; i--) {
      const d = debrisParticles[i];
      d.life -= dt;
      if (d.life <= 0) debrisParticles.splice(i, 1);
      else {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vx *= dampDebris;
        d.vy *= dampDebris;
        d.rot += d.vRot * dt;
        d.vRot *= dampDebris;
      }
    }
    for (let i = floatingPopups.length - 1; i >= 0; i--) {
      const p = floatingPopups[i];
      p.life -= dt; p.y -= 26 * dt;
      if (p.life <= 0) floatingPopups.splice(i, 1);
    }
    const atmoRain = getActiveAtmosphere().rainIntensity;
    if (atmoRain > 0.005) {
      const w = viewW, h = viewH;
      const spdScale = 0.65 + 0.35 * Math.min(1, atmoRain);
      const dropLimit = gfxQuality === 'LOW' ? Math.floor(rainDrops.length * 0.5) : rainDrops.length;
      for (let i = 0; i < dropLimit; i++) {
        const r = rainDrops[i];
        r.x -= r.spd * spdScale * 0.24 * dt; r.y += r.spd * spdScale * dt;
        if (r.y > h + 20) { r.y = -20; r.x = Math.random() * (w + 260); }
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
    if (car.flutterCooldown > 0) car.flutterCooldown = Math.max(0, car.flutterCooldown - dt);
    if (car.gutterPopupCooldown > 0) car.gutterPopupCooldown = Math.max(0, car.gutterPopupCooldown - dt);

    const spec = getActiveCarSpec(selectedCarKey, true);
    if (!overlayOpen && !runFinished && !runCrashed) {
      if (gameMode === MODE_UNLIM) {
        const targetUnlim = computeUnlimitedAtmosphere(scoreState.distanceMeters / 260, 3);
        weatherState = stepWeatherDynamics(weatherState, {
          targetRain: targetUnlim.rainIntensity,
          targetWetness: targetUnlim.surfaceWetness,
          dt
        });
      } else {
        weatherState = stepWeatherDynamics(weatherState, {
          targetRain: isRain ? 1 : 0,
          dt
        });
      }
    }
    const activeAtmo = getActiveAtmosphere();
    const wetness = Number.isFinite(activeAtmo.surfaceWetness)
      ? activeAtmo.surfaceWetness
      : Math.max(0, Math.min(1, (1 - activeAtmo.gripFactor) / 0.22));

    car.prevX = car.x; car.prevY = car.y;
    car.prevAngle = car.angle; car.prevBodyRoll = car.bodyRoll;
    car.prevLean = car.leanAngle; car.prevWheelie = car.wheelie; car.prevS = car.s;
    cam.prevX = cam.x; cam.prevY = cam.y; cam.prevZoom = cam.zoom;
    if (overlayOpen || runFinished || runCrashed) {
      stepParticles(dt);
      audio.update(0.15, 0, 0, false, activeAtmo.rainIntensity, spec.audioPitch, Boolean(spec.isRally));
      return;
    }

    const throttleInput = keys.up ? 1 : 0;
    const brakeInput = keys.down ? 1 : 0;
    const steerTarget = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const handbrake = keys.handbrake;

    if (!runStarted && (throttleInput > 0 || brakeInput > 0)) {
      runStarted = true;
      recordReplaySample();
    }

    const curFx = Math.cos(car.angle), curFy = Math.sin(car.angle);
    const curVF = car.vx * curFx + car.vy * curFy;
    const curVL = car.vx * (-curFy) + car.vy * curFx;
    const prevSpeed = Math.hypot(car.vx, car.vy);
    const preSlip = prevSpeed > 25 ? Math.atan2(curVL, Math.abs(curVF) + 12) : 0;
    const absPreSlip = Math.abs(preSlip);
    const maxSpeed = spec.maxSpeed;
    const damageFx = damageEnabled
      ? computeDamageEffects(carStatus, spec)
      : computeDamageEffects(null, spec);
    lastDamageFx = damageFx;

    if (gameMode === MODE_BATTLE && battleState) {
      stepBattleTimers(battleState, dt);
    }
    const penaltyPowerCap = (gameMode === MODE_BATTLE && battleState && battleState.slowdownTimer > 0)
      ? battleState.slowdownCap
      : 1.0;

    let nfx, nfy, nrx, nry, vForward, vLat;

    if (spec.isBike) {
      const maxLean = 1.08 - wetness * 0.14;
      const standUpFactor = (brakeInput > 0 && !handbrake) ? 0.82 : 1.0;
      const targetLean = steerTarget * maxLean * standUpFactor;
      // Progressive lean-in for binary keyboard controls, brisk upright snap-back on release
      const leanRate = steerTarget !== 0 ? 5.6 : 9.6;
      car.leanAngle += (targetLean - car.leanAngle) * Math.min(1, leanRate * dt);
      const leanNorm = Math.max(-1, Math.min(1, car.leanAngle / Math.max(0.2, maxLean)));
      car.steer = leanNorm;

      // Full MotoGP slick tire lateral grip — zero grip drop when throttling at full lean
      const spdRef = Math.max(0, curVF);
      let latGrip = (spec.latGrip * damageFx.latGripMult)
        + (spec.downforce * damageFx.totalDownforceMult) * Math.pow(spdRef / maxSpeed, 1.15);
      if (handbrake) {
        latGrip = spec.hbGrip * Math.max(0.55, damageFx.latGripMult);
      }
      const bikeRetention = spec.wetGripRetention ?? 0.88;
      if (wetness > 0.001) latGrip *= (1 - wetness * (1 - bikeRetention));
      if (car.inGutter) latGrip *= 1.24;

      const speedFactor = Math.min(1, Math.abs(curVF) / 100);
      const revSign = curVF >= -10 ? 1 : -1;
      const highSpdRadiusScale = 1.0 / (1.0 + Math.pow(prevSpeed / 980, 1.25));
      const shapedLean = Math.sign(leanNorm) * Math.pow(Math.abs(leanNorm), 1.15);
      let camberYaw = shapedLean * (spec.turnRate * damageFx.turnRateMult) * speedFactor * (0.48 + 0.52 * highSpdRadiusScale) * revSign;
      if (brakeInput > 0 && !handbrake && curVF > 110) camberYaw *= 1.10;
      if (car.inGutter) camberYaw *= 1.12;
      if (damageEnabled && prevSpeed > 65) {
        const wobbleYaw = damageFx.wobble > 0 ? Math.sin(tickCount * 0.28) * damageFx.wobble * 0.16 : 0;
        camberYaw += (damageFx.steerPull * 0.65 + wobbleYaw) * speedFactor * revSign;
      }

      // Traction-matched yaw cap (with acceleration lookahead) so full-lean throttling never breaks traction
      const lookaheadSpeed = Math.max(200, prevSpeed, curVF + (throttleInput > 0 ? 140 : 0));
      const maxGripYaw = (latGrip * 0.90) / lookaheadSpeed;
      if (!handbrake && prevSpeed > 150 && Math.abs(camberYaw) > maxGripYaw) {
        camberYaw = Math.sign(camberYaw) * maxGripYaw;
      }

      const rearSlideKick = (handbrake && prevSpeed > 110 && Math.abs(leanNorm) > 0.12)
        ? (Math.sign(car.leanAngle) * 1.15 * (1 + damageFx.oversteerAdd) * Math.max(0.2, 1 - absPreSlip / 0.58))
        : 0;
      const gyroGain = (handbrake
        ? (absPreSlip > 0.52 ? 3.2 : 0.7)
        : (absPreSlip > 0.12 ? 7.2 : 4.2)) * damageFx.rearStabilityMult;
      const gyroStabilize = absPreSlip > 0.02 ? Math.sin(preSlip) * gyroGain : 0;

      const yawResp = handbrake ? 14.0 : 18.0;
      car.angVel += ((camberYaw + rearSlideKick + gyroStabilize) - car.angVel) * Math.min(1, yawResp * dt);
      if (!handbrake && prevSpeed > 150 && Math.abs(car.angVel) > maxGripYaw) {
        car.angVel = Math.sign(car.angVel) * maxGripYaw;
      }
      car.angle += car.angVel * dt;

      nfx = Math.cos(car.angle); nfy = Math.sin(car.angle);
      nrx = -nfy; nry = nfx;
      vForward = car.vx * nfx + car.vy * nfy;
      vLat = car.vx * nrx + car.vy * nry;

      let accelF = 0;
      car.braking = false; car.handbraking = handbrake;
      if (throttleInput > 0) {
        const leanPowerCut = 1.0 - Math.pow(Math.abs(leanNorm), 2) * 0.12;
        const powerCurve = 1.0 - Math.max(0, vForward / maxSpeed) * 0.36;
        accelF += spec.accel * damageFx.powerMult * penaltyPowerCap * powerCurve * leanPowerCut * (car.inGutter ? 1.05 : 1.0);
      }
      if (brakeInput > 0) {
        const wetBrakeScale = 1 - wetness * 0.05;
        if (vForward > 18) { accelF -= spec.brakePower * damageFx.brakeMult * wetBrakeScale; car.braking = true; }
        else accelF -= 240;
      }
      if (handbrake) {
        accelF -= Math.sign(vForward) * Math.min(Math.abs(vForward) * 2.1, 195);
        car.braking = true;
      }

      const targetWheelie = (throttleInput > 0 && !car.braking && vForward > 60 && vForward < 680 && Math.abs(car.leanAngle) < 0.35) ? 1 : 0;
      car.wheelie += (targetWheelie - car.wheelie) * Math.min(1, 7.5 * dt);

      const targetRotor = (car.braking && Math.abs(vForward) > 120) ? Math.min(1, Math.abs(vForward) / 420) : 0;
      car.rotorGlow += (targetRotor - car.rotorGlow) * Math.min(1, (targetRotor > car.rotorGlow ? 9.5 : 3.2) * dt);

      const tuckDrag = ((Math.abs(car.leanAngle) < 0.25 && throttleInput > 0) ? 0.00021 : 0.00027) * (spec.dragMult || 1) * damageFx.dragMult;
      const drag = vForward * (0.26 * (0.8 + 0.2 * damageFx.dragMult)) + vForward * Math.abs(vForward) * tuckDrag;
      const penSpeedCap = penaltyPowerCap < 1.0 ? maxSpeed * (0.58 + 0.42 * penaltyPowerCap) : (maxSpeed + 45);
      if (penaltyPowerCap < 1.0 && vForward > penSpeedCap) {
        accelF -= Math.min(480, (vForward - penSpeedCap) * 3.2);
      }
      vForward = Math.max(-160, Math.min(maxSpeed + 45, vForward + (accelF - drag) * dt));

      const maxLatStep = latGrip * dt;
      vLat = Math.abs(vLat) <= maxLatStep ? 0 : vLat - Math.sign(vLat) * maxLatStep;
      // Strong lateral tire alignment kills any residual slip immediately unless Spacebar handbrake is held
      vLat *= Math.max(0, 1 - (handbrake ? 1.15 : 12.0 * damageFx.rearStabilityMult) * dt);

      if (Math.abs(leanNorm) > 0.84 && prevSpeed > 220 && tickCount % 5 === 0) {
        const kneeSide = Math.sign(car.leanAngle);
        spawnSparks(car.x + nrx * kneeSide * 7, car.y + nry * kneeSide * 7, -nrx * kneeSide, -nry * kneeSide, 2);
      }

      car.bodyRoll = leanNorm;
    } else {
      const isAero = Boolean(spec.isF1 || spec.isHyper);
      const steerBuildRate = steerTarget !== 0 ? spec.steerRate : (spec.steerRate * 1.6);
      car.steer += (steerTarget - car.steer) * Math.min(1, steerBuildRate * dt);
      const shapedSteer = Math.sign(car.steer) * Math.pow(Math.abs(car.steer), isAero ? 1.10 : (spec.isGT3 ? 1.18 : 1.25));

      const speedTurnFactor = Math.min(1, Math.abs(curVF) / (isAero ? 98 : 130));
      const speedRatio = Math.min(1.1, prevSpeed / Math.max(200, maxSpeed));
      const revSign = curVF >= -10 ? 1 : -1;
      const calmMax = spec.isF1 ? 0.14 : (spec.isHyper ? 0.17 : (spec.isGT3 ? 0.20 : 0.24));
      const highSpeedCalm = 1.0 - Math.min(calmMax, speedRatio * calmMax) * (1 - Math.min(1, absPreSlip * 2));
      // Front aero loss & front wheel damage reduce turn-in authority (stronger understeer at speed)
      const frontAeroTurnScale = 1 - (1 - damageFx.turnRateMult) * (0.52 + 0.48 * speedRatio);
      let turnRate = spec.turnRate * highSpeedCalm * frontAeroTurnScale;

      if (brakeInput > 0 && curVF > 90) turnRate *= isAero ? 1.18 : 1.14;
      if (handbrake && curVF > 70) turnRate *= 1.75;
      if (car.inGutter) turnRate *= 1.16;

      const isSteeringIntoSlide = (shapedSteer * preSlip < -0.02) && absPreSlip > 0.14;
      const isCounterSteering = (shapedSteer * preSlip > 0.02) && absPreSlip > 0.14;
      let steerYawCmd = shapedSteer * turnRate * speedTurnFactor * revSign;
      if (damageEnabled && prevSpeed > 55) {
        const pullYaw = damageFx.steerPull * (0.45 + 0.70 * speedRatio) * speedTurnFactor * revSign;
        const wobbleYaw = damageFx.wobble > 0 ? Math.sin(tickCount * 0.24) * damageFx.wobble * 0.18 * speedTurnFactor : 0;
        steerYawCmd += pullYaw + wobbleYaw;
      }

      if (isSteeringIntoSlide) {
        const maxHoldAngle = handbrake ? 1.18 : 0.92;
        const minFloor = handbrake ? 0.22 : 0.12;
        steerYawCmd *= Math.max(minFloor, 1.0 - Math.pow(absPreSlip / maxHoldAngle, 1.8));
      } else if (isCounterSteering) {
        steerYawCmd *= 0.92;
      }

      let driftKick = 0;
      const rearOversteerMult = 1 + damageFx.oversteerAdd * (0.45 + 0.75 * speedRatio);
      if (handbrake && Math.abs(shapedSteer) > 0.1 && prevSpeed > 90) {
        driftKick = shapedSteer * spec.driftKick * rearOversteerMult * Math.max(0.25, 1 - absPreSlip / 1.12);
      } else if (!spec.isF1 && Math.abs(car.steer) > 0.58 && curVF > 210 && absPreSlip < 0.48) {
        const kickMult = spec.isHyper ? 0.12 : (spec.isGT3 ? 0.155 : 0.195);
        driftKick = shapedSteer * (spec.driftKick * kickMult * rearOversteerMult);
      } else if (spec.isF1 && damageFx.rearDownforceMult < 0.65 && Math.abs(car.steer) > 0.5 && curVF > 420 && absPreSlip < 0.42) {
        // Losing the rear wing on an F1 car makes high-speed sweepers genuinely loose!
        driftKick = shapedSteer * (spec.driftKick * 0.22 * (1 - damageFx.rearDownforceMult) * speedRatio);
      }

      let casterAssist = 0;
      if (absPreSlip > 0.12 && prevSpeed > 80) {
        const overRotated = absPreSlip > (handbrake ? 1.05 : 0.82);
        const baseCaster = overRotated ? 2.65 : (spec.isF1 ? 1.8 : (spec.isHyper ? 1.48 : (spec.isGT3 ? 1.28 : 1.08)));
        const rearStab = 0.38 + 0.62 * damageFx.rearStabilityMult;
        casterAssist = Math.sin(preSlip) * baseCaster * rearStab * ((handbrake && !overRotated) ? 0.22 : 1.0) * (isCounterSteering ? 0.55 : 1.0);
      }

      const angResponse = spec.isF1 ? 18.0 : (spec.isHyper ? 14.5 : (spec.isGT3 ? 11.2 : (handbrake ? 13.5 : 8.0)));
      car.angVel += ((steerYawCmd + driftKick + casterAssist) - car.angVel) * Math.min(1, angResponse * dt);
      car.angle += car.angVel * dt;

      nfx = Math.cos(car.angle); nfy = Math.sin(car.angle);
      nrx = -nfy; nry = nfx;
      vForward = car.vx * nfx + car.vy * nfy;
      vLat = car.vx * nrx + car.vy * nry;

      let accelF = 0;
      car.braking = false; car.handbraking = handbrake;
      if (throttleInput > 0) {
        const powerCurve = 1.0 - Math.max(0, vForward / maxSpeed) * (spec.isF1 ? 0.42 : (spec.isHyper ? 0.46 : (spec.isGT3 ? 0.51 : 0.56)));
        const rallyWetBoost = spec.isRally ? (1.0 + 0.05 * wetness) : 1.0;
        accelF += spec.accel * damageFx.powerMult * penaltyPowerCap * powerCurve * (absPreSlip > 0.16 ? 1.15 : 1.0) * (car.inGutter ? 1.08 : 1.0) * rallyWetBoost;
      }
      if (brakeInput > 0) {
        const wetBrakeScale = 1 - wetness * (spec.isRally ? 0.03 : 0.07);
        if (vForward > 18) {
          const aeroBrake = (spec.isF1 ? 0.55 : (spec.isHyper ? 0.36 : (spec.isGT3 ? 0.20 : 0))) * damageFx.aeroBrakeMult;
          accelF -= spec.brakePower * damageFx.brakeMult * wetBrakeScale * (1 + (vForward / maxSpeed) * aeroBrake);
          car.braking = true;
        } else accelF -= 280;
      }
      if (handbrake) {
        accelF -= Math.sign(vForward) * Math.min(Math.abs(vForward) * 2.0, 145);
        car.braking = true;
      }

      const targetRotor = (car.braking && Math.abs(vForward) > 120) ? Math.min(1, Math.abs(vForward) / 420) : 0;
      car.rotorGlow += (targetRotor - car.rotorGlow) * Math.min(1, (targetRotor > car.rotorGlow ? 9.5 : 3.2) * dt);

      const baseAeroDragK = spec.isF1 ? 0.00026 : (spec.isHyper ? 0.00028 : (spec.isGT3 ? 0.00033 : 0.00037));
      const aeroDragK = baseAeroDragK * (spec.dragMult || 1) * damageFx.dragMult;
      const rollDragK = 0.30 * (0.78 + 0.22 * damageFx.dragMult);
      const drag = vForward * rollDragK + vForward * Math.abs(vForward) * aeroDragK;
      const penSpeedCap = penaltyPowerCap < 1.0 ? maxSpeed * (0.58 + 0.42 * penaltyPowerCap) : (maxSpeed + 45);
      if (penaltyPowerCap < 1.0 && vForward > penSpeedCap) {
        accelF -= Math.min(480, (vForward - penSpeedCap) * 3.2);
      }
      vForward = Math.max(-210, Math.min(maxSpeed + 45, vForward + (accelF - drag) * dt));

      const slipNow = Math.hypot(vForward, vLat) > 25 ? Math.atan2(vLat, Math.abs(vForward) + 12) : 0;
      const absSlip = Math.abs(slipNow);
      const hardCornering = !spec.isF1 && Math.abs(car.steer) > 0.55 && vForward > 200;

      let latGrip = (spec.latGrip * damageFx.latGripMult)
        + ((spec.downforce * damageFx.totalDownforceMult) * Math.pow(Math.max(0, vForward) / maxSpeed, 1.35));
      if (handbrake) latGrip = spec.hbGrip * Math.max(0.55, damageFx.latGripMult);
      else if (absSlip > 0.11 || hardCornering) {
        const slideBlend = Math.min(1, Math.max((absSlip - 0.11) / 0.34, hardCornering ? 0.65 : 0));
        latGrip = (latGrip - 20) - slideBlend * spec.slideGripDrop - ((throttleInput > 0 && !spec.isF1) ? (spec.isHyper ? 20 : 35) : 0);
      }
      const carRetention = spec.wetGripRetention ?? 0.78;
      if (wetness > 0.001) latGrip *= (1 - wetness * (1 - carRetention));
      if (car.inGutter) latGrip *= 1.42;

      const maxLatStep = Math.max(60, latGrip) * dt;
      vLat = Math.abs(vLat) <= maxLatStep ? 0 : vLat - Math.sign(vLat) * maxLatStep;
      const latDamp = (spec.isF1 ? 0.75 : (spec.isHyper ? 0.58 : (spec.isGT3 ? 0.45 : 0.32))) * damageFx.rearStabilityMult;
      vLat *= (1 - latDamp * dt);

      car.leanAngle = 0; car.wheelie = 0;
      const baseRollScale = spec.isF1 ? 0.25 : (spec.isHyper ? 0.36 : (spec.isGT3 ? 0.54 : 1.0));
      const rollScale = baseRollScale * (spec.rollScaleMult || 1);
      const targetRoll = Math.max(-1, Math.min(1, ((vLat * 0.0032) - (car.angVel * 0.16)) * rollScale));
      car.bodyRoll += (targetRoll - car.bodyRoll) * Math.min(1, 9.5 * dt);
    }

    car.vx = vForward * nfx + vLat * nrx;
    car.vy = vForward * nfy + vLat * nry;
    car.x += car.vx * dt;
    car.y += car.vy * dt;

    car.vForward = vForward; car.vLat = vLat;
    car.speed = Math.hypot(car.vx, car.vy);
    car.slipAngle = car.speed > 25 ? Math.atan2(car.vLat, Math.abs(car.vForward) + 12) : 0;

    // Gearbox, RPM, Backfire & Group B Turbo Flutter (5, 6, 7, 8, or 9 gears)
    const absSpd = Math.abs(car.vForward);
    if (car.vForward < -15) {
      car.gear = 'R';
      car.rpmNorm = Math.min(0.92, 0.25 + (absSpd / 200) * 0.7);
    } else {
      let tops;
      if (spec.gears === 9) {
        tops = [215, 345, 480, 620, 765, 915, 1065, 1215, 1375].map((v) => v * (maxSpeed / 1355));
      } else if (spec.gears === 8) {
        tops = [280, 440, 600, 770, 940, 1110, 1280, 1460];
      } else if (spec.gears === 7) {
        tops = [240, 410, 585, 760, 940, 1125, 1315].map((v) => v * (maxSpeed / 1298));
      } else if (spec.gears === 6) {
        tops = spec.isBike
          ? [330, 560, 780, 995, 1205, 1410]
          : [195, 345, 495, 650, 805, 960].map((v) => v * (maxSpeed / 945));
      } else {
        tops = [165, 300, 445, 590, 760].map((v) => v * (maxSpeed / 750));
      }
      let g = 1;
      for (let i = 0; i < tops.length - 1; i++) if (absSpd > tops[i] * 0.91) g = i + 2;
      car.gear = g;
      const gMin = g === 1 ? 0 : tops[g - 2] * ((spec.isF1 || spec.isHyper) ? 0.72 : 0.62);
      let rpm = 0.22 + ((absSpd - gMin) / Math.max(1, tops[g - 1] - gMin)) * 0.75;
      if (Math.abs(car.slipAngle) > 0.18 && throttleInput > 0) rpm += 0.12;
      car.rpmNorm = Math.max(0.18, Math.min(0.99, rpm));
    }

    const liftedAtHighRpm = car.prevThrottle > 0 && throttleInput === 0 && car.rpmNorm > 0.70;
    const liftedAtBoostRpm = car.prevThrottle > 0 && throttleInput === 0 && car.rpmNorm > 0.54;
    const shiftedGear = typeof car.gear === 'number' && typeof car.prevGear === 'number' && car.gear !== car.prevGear && car.speed > 175;
    if ((liftedAtHighRpm || shiftedGear) && car.backfireCooldown <= 0) {
      spawnBackfire(nfx, nfy, nrx, nry, Boolean(spec.isF1 || spec.isHyper || spec.shiftPopBoost));
      const baseCd = spec.isF1 ? 0.22 : ((spec.isHyper || spec.isGT3 || spec.isRally) ? 0.26 : 0.34);
      car.backfireCooldown = spec.shiftPopBoost ? baseCd * 0.76 : baseCd;
    }
    if (spec.isRally && (liftedAtBoostRpm || shiftedGear) && car.flutterCooldown <= 0) {
      audio.playTurboFlutter(Math.max(0.55, car.rpmNorm));
      car.flutterCooldown = 0.42;
    }
    car.prevGear = car.gear;
    car.prevThrottle = throttleInput;

    // Glowing Taillight Trails (skipped in Low GFX to save additive strokes)
    if (gfxQuality !== 'LOW' && car.speed > 90 && tickCount % 2 === 0) {
      const maxLife = car.braking ? 0.36 : 0.22;
      const intensity = Math.min(1, (car.speed - 90) / 380);
      const tailDist = spec.isF1 ? 25.0 : (spec.isHyper ? 23.8 : (spec.isGT3 ? 22.8 : 21.5));
      const tailSpan = spec.isF1 ? 8.5 : ((spec.isHyper || spec.isGT3) ? 8.2 : 7.0);

      if (spec.isBike) {
        tailTrailC.push({ x: car.x - nfx * 18.5, y: car.y - nfy * 18.5, life: maxLife, maxLife, intensity, braking: car.braking });
      } else {
        tailTrailL.push({ x: car.x - nfx * tailDist - nrx * tailSpan, y: car.y - nfy * tailDist - nry * tailSpan, life: maxLife, maxLife, intensity, braking: car.braking });
        tailTrailR.push({ x: car.x - nfx * tailDist + nrx * tailSpan, y: car.y - nfy * tailDist + nry * tailSpan, life: maxLife, maxLife, intensity, braking: car.braking });
        if ((spec.isF1 || spec.isHyper) && (car.braking || (Math.floor(tickCount / 8) % 2 === 0 && throttleInput === 0))) {
          tailTrailC.push({ x: car.x - nfx * (tailDist + 0.5), y: car.y - nfy * (tailDist + 0.5), life: 0.32, maxLife: 0.32, intensity: 1.0, braking: true });
        }
      }
    }
    // Spline Projection & Exact 4-Corner OBB Guardrail Collision
    if (car.wallCooldown > 0) car.wallCooldown -= dt;
    let proj = findClosestTrackProjection(car.x, car.y, car.nearestArrayIdx);
    car.nearestArrayIdx = proj.arrayIdx;
    car.s = proj.s;
    car.latOffset = proj.latOffset;

    const startIdxRef = (isTimedMode() || gameMode === MODE_BATTLE) ? activeCourse.startNodeIdx : 28;
    if (clampStartBarricadePos(car, activeNodes, startIdxRef, spec.halfWid)) {
      proj = findClosestTrackProjection(car.x, car.y, car.nearestArrayIdx);
      car.nearestArrayIdx = proj.arrayIdx;
      car.s = proj.s;
      car.latOffset = proj.latOffset;
    }

    const courseHasGutters = gameMode === MODE_UNLIM || gameMode === MODE_BATTLE || activeCourse.hasGutters;
    const wasInGutter = car.inGutter;
    if (courseHasGutters && Math.abs(proj.kappa) > GUTTER_KAPPA_MIN && car.speed > 130) {
      const innerDist = proj.latOffset * (proj.kappa > 0 ? 1 : -1);
      car.inGutter = (innerDist > proj.halfWidth - 26 && innerDist < proj.halfWidth + 1);
    } else car.inGutter = false;

    if (car.inGutter && !wasInGutter) {
      audio.playGutterClunk();
      cam.shake = Math.max(cam.shake, 3.2);
      if (car.gutterPopupCooldown <= 0) {
        addPopup(car.x, car.y - 30, (gameMode === MODE_TA && selectedCourseKey === 'NURBURGRING') ? 'KARUSSELL HOOK!' : 'GUTTER HOOK!', '#00f0ff');
        car.gutterPopupCooldown = 1.6;
      }
      if (runStarted) { scoreState.activeRaw += 120; scoreState.comboTimer = scoreState.maxComboTime; }
    }

    const obb = evaluateCarOBB(spec.halfLen, spec.halfWid, car.nearestArrayIdx);
    let hitSide = 0, pen = 0, hitCorner = null;
    if (obb.maxOverRight > 0 && obb.maxOverRight >= obb.maxOverLeft) {
      hitSide = 1; pen = obb.maxOverRight; hitCorner = obb.rightCorner;
    } else if (obb.maxOverLeft > 0) {
      hitSide = -1; pen = obb.maxOverLeft; hitCorner = obb.leftCorner;
    }

    if (hitSide !== 0 && hitCorner) {
      const cProj = hitCorner.proj;
      const wnX = cProj.nx * hitSide, wnY = cProj.ny * hitSide;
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
        const preImpactSpeed = Math.hypot(car.vx, car.vy);
        car.vx -= wnX * vNorm * 1.06;
        car.vy -= wnY * vNorm * 1.06;
        const isHeavyHit = vNorm > 145;
        const impact = Math.min(1, vNorm / 260);
        const damp = isHeavyHit ? (0.93 - impact * 0.10) : 0.992;
        car.vx *= damp; car.vy *= damp;
        car.angle = lerpAngle(car.angle, cProj.trackAngle, spec.isBike ? (isHeavyHit ? 0.36 : 0.18) : (isHeavyHit ? 0.20 : 0.065));
        car.angVel *= isHeavyHit ? 0.45 : 0.80;

        if (vNorm > 28 && car.wallCooldown <= 0) {
          if (vNorm > 42) {
            spawnSparks(hitCorner.wx, hitCorner.wy, wnX, wnY, isHeavyHit ? 16 : 6);
            audio.playCrash(isHeavyHit ? impact : impact * 0.42);
            cam.shake = Math.max(cam.shake, isHeavyHit ? (4 + impact * 7) : 2.2);
            if (isHeavyHit) failActiveDrift('HARD IMPACT!');
          }
          if (damageEnabled) {
            const dmgRes = applyImpactDamage(carStatus, {
              localX: hitCorner.localX,
              localY: hitCorner.localY,
              vNorm,
              scrapeSpeed: preImpactSpeed,
              impactSpeedKmh: preImpactSpeed * 0.245,
              halfLen: spec.halfLen,
              halfWid: spec.halfWid,
              isBike: Boolean(spec.isBike)
            }, spec);
            if (dmgRes.detachedParts.length > 0) {
              for (const partKey of dmgRes.detachedParts) {
                spawnDebrisShards(hitCorner.wx, hitCorner.wy, wnX, wnY, partKey, spec);
              }
              cam.shake = Math.max(cam.shake, 7.5);
            }
            if (dmgRes.ignitedFire) {
              const bayDist = getEngineBayOffset(spec);
              spawnCarFireParticles(car.x + nfx * bayDist, car.y + nfy * bayDist, nfx, nfy, 0.85, true);
              audio.playBackfire();
              cam.shake = Math.max(cam.shake, 10.5);
              showBannerToast('CRITICAL DAMAGE', `ENGINE FIRE · ${FIRE_FAIL_SECONDS}s TO BURNOUT`, 2400);
            }
            if (dmgRes.events.length > 0) {
              const topEvt = dmgRes.events[dmgRes.events.length - 1];
              addPopup(
                hitCorner.wx,
                hitCorner.wy - 22,
                `${topEvt.label}!`,
                topEvt.severity === 'crit' ? '#ff4d6d' : '#fbbf24'
              );
            }
          }
          car.wallCooldown = 0.14;
        }
      } else if (car.speed > 130 && tickCount % 6 === 0) {
        spawnSparks(hitCorner.wx, hitCorner.wy, wnX, wnY, 3);
        if (damageEnabled && tickCount % 12 === 0) {
          const scrapeRes = applyImpactDamage(carStatus, {
            localX: hitCorner.localX,
            localY: hitCorner.localY,
            vNorm: 0,
            scrapeSpeed: car.speed,
            halfLen: spec.halfLen,
            halfWid: spec.halfWid,
            isBike: Boolean(spec.isBike)
          }, spec);
          for (const partKey of scrapeRes.detachedParts) {
            spawnDebrisShards(hitCorner.wx, hitCorner.wy, wnX, wnY, partKey, spec);
          }
          if (scrapeRes.events.length > 0) {
            addPopup(hitCorner.wx, hitCorner.wy - 22, `${scrapeRes.events[0].label}!`, '#ff4d6d');
          }
        }
      }

      proj = findClosestTrackProjection(car.x, car.y, car.nearestArrayIdx);
      car.nearestArrayIdx = proj.arrayIdx;
      car.s = proj.s;
      car.latOffset = proj.latOffset;
    }

    // Assetto Corsa Tire Thermals/Wear + BeamNG Radiator/Engine Cooling, Fire & Burnout FX
    if (damageEnabled) {
      const thermRes = stepCarStatusThermals(carStatus, {
        speed: car.speed,
        maxSpeed,
        slipAngle: car.slipAngle,
        steer: car.steer,
        throttle: throttleInput,
        braking: car.braking,
        handbrake,
        wetness
      }, dt);

      const bayDist = getEngineBayOffset(spec);
      const hx = car.x + nfx * bayDist;
      const hy = car.y + nfy * bayDist;

      if (thermRes.ignitedNow) {
        spawnCarFireParticles(hx, hy, nfx, nfy, 0.85, true);
        audio.playBackfire();
        cam.shake = Math.max(cam.shake, 9.5);
        addPopup(car.x, car.y - 26, 'ENGINE FIRE!', '#ff4d6d');
        showBannerToast('OVERHEAT IGNITION', `ENGINE FIRE · ${FIRE_FAIL_SECONDS}s TO BURNOUT`, 2400);
      }

      if (carStatus.onFire) {
        const fireInterval = gfxQuality === 'LOW' ? 5 : 2;
        if (tickCount % fireInterval === 0) {
          const fireInt = 0.45 + 0.55 * Math.min(1, carStatus.fireTimer / FIRE_FAIL_SECONDS);
          spawnCarFireParticles(hx, hy, nfx, nfy, fireInt, false);
        }
      }

      if (thermRes.burnedOutNow) {
        triggerFireFailure();
        return;
      }

      // Blown tire rim sparks
      if (damageFx.rimSparkWheels.length > 0 && car.speed > 75 && tickCount % (gfxQuality === 'LOW' ? 10 : 5) === 0) {
        const wheelOffs = spec.isBike
          ? { fl: [13, 0], rl: [-15, 0] }
          : { fl: [13, -10.5], fr: [13, 10.5], rl: [-14, -10.5], rr: [-14, 10.5] };
        for (const wk of damageFx.rimSparkWheels) {
          const off = wheelOffs[wk];
          if (!off) continue;
          const wx = car.x + nfx * off[0] + nrx * off[1];
          const wy = car.y + nfy * off[0] + nry * off[1];
          spawnSparks(wx, wy, nfx, nfy, 2);
        }
      }

      // Damaged radiator steam / damaged engine smoke from hood or engine bay
      const hoodFx = Math.max(damageFx.steamIntensity, damageFx.smokeIntensity);
      if (!carStatus.onFire && hoodFx > 0.08 && tickCount % (gfxQuality === 'LOW' ? 14 : 7) === 0) {
        spawnHoodSmoke(hx, hy, damageFx.steamIntensity >= damageFx.smokeIntensity, hoodFx);
      }
    }

    // AI Touge Rival Driver + Exact 2D SAT Car-to-Car OBB Hitbox & Contact Penalties
    if (gameMode === MODE_BATTLE && rivalState && battleState) {
      const rivalSpec = CAR_PRESETS[rivalState.carKey] || CAR_PRESETS.RX7;
      if (runStarted) {
        stepRivalAI(rivalState, activeCourse, car, rivalSpec, dt, { wetness, runTime });

        // Subtle tire smoke when AI rival drifts through mountain hairpins
        const smokeCap = gfxQuality === 'LOW' ? 45 : 140;
        if (rivalState.isDrifting && tickCount % (gfxQuality === 'LOW' ? 14 : 7) === 0 && smokeParticles.length < smokeCap) {
          const rfx = Math.cos(rivalState.angle), rfy = Math.sin(rivalState.angle);
          smokeParticles.push({
            x: rivalState.x - rfx * 16 + (Math.random() - 0.5) * 6,
            y: rivalState.y - rfy * 16 + (Math.random() - 0.5) * 6,
            vx: -rivalState.vx * 0.08 + (Math.random() - 0.5) * 22,
            vy: -rivalState.vy * 0.08 + (Math.random() - 0.5) * 22,
            r: 4 + Math.random() * 2.5, grow: 16,
            alpha: 0.24, life: 0.42, maxLife: 0.56, wet: wetness
          });
        }

        if (rivalState.finished && !battleState.rivalFinished) {
          battleState.rivalFinished = true;
          battleState.rivalFinishTime = rivalState.finishTime;
          showBannerToast(`${rivalState.name} CROSSED FINISH`, 'PUSH TO THE LINE!', 1800);
        }
      }

      const colRes = applyCarToCarCollision(car, spec, rivalState, rivalSpec, battleState);
      if (colRes.collided) {
        const hit = colRes.hit;
        spawnSparks(hit.contactX, hit.contactY, -hit.mtvX, -hit.mtvY, colRes.severity === 'heavy' ? 18 : 10);
        audio.playCrash(Math.min(1, Math.max(0.28, hit.relSpeed / 260)));
        cam.shake = Math.max(cam.shake, Math.min(11, 3.2 + hit.relSpeed / 36));

        // Re-project player smoothly after OBB separation
        const sepProj = findClosestTrackProjection(car.x, car.y, car.nearestArrayIdx);
        car.nearestArrayIdx = sepProj.arrayIdx;
        car.s = sepProj.s;
        car.latOffset = sepProj.latOffset;

        // Feed localized car-to-car impact into Assetto Corsa / BeamNG damage model
        if (damageEnabled && hit.relSpeed > 45) {
          const dmgRes = applyImpactDamage(carStatus, {
            localX: hit.playerLocalX,
            localY: hit.playerLocalY,
            vNorm: hit.relSpeed * 0.92,
            halfLen: spec.halfLen,
            halfWid: spec.halfWid,
            impactSpeedKmh: Math.max(car.speed, hit.relSpeed) * 0.245
          }, spec);
          if (dmgRes.detachedParts && dmgRes.detachedParts.length > 0) {
            spawnCarDebris(hit.contactX, hit.contactY, -hit.mtvX, -hit.mtvY, dmgRes.detachedParts, spec);
          }
          if (dmgRes.ignitedFire) {
            const bayDist = getEngineBayOffset(spec);
            spawnCarFireParticles(car.x + nfx * bayDist, car.y + nfy * bayDist, nfx, nfy, 1.0, true);
            audio.playBackfire();
            addPopup(car.x, car.y - 26, 'ENGINE FIRE!', '#ff4d6d');
          }
        }

        if (colRes.penalized) {
          failActiveDrift('CONTACT PENALTY!');
          const pColor = colRes.severity === 'heavy' ? '#ff2e55' : '#ff9e2c';
          addPopup(car.x, car.y - 50, colRes.label, pColor);
          showBannerToast(
            colRes.severity === 'heavy' ? 'HEAVY RIVAL CONTACT' : 'RIVAL CONTACT PENALTY',
            `+${colRes.penaltyAdded.toFixed(1)}s TIME · POWER CUT`,
            1600
          );
        }
      }
    }

    // Drift Detection, Skid Marks & Tire Smoke
    const absSlipNow = Math.abs(car.slipAngle);
    const driftingNow = spec.isBike
      ? (handbrake && car.speed > 100 && absSlipNow > 0.09) || (car.speed > 115 && absSlipNow > 0.32)
      : ((car.speed > 115 && absSlipNow > 0.15) || (handbrake && car.speed > 100 && absSlipNow > 0.09));
    car.isDrifting = driftingNow;

    const tireSpan = spec.isBike ? 0 : 8.5;
    const rlx = car.x - nfx * 15 - nrx * tireSpan, rly = car.y - nfy * 15 - nry * tireSpan;
    const rrx = car.x - nfx * 15 + nrx * tireSpan, rry = car.y - nfy * 15 + nry * tireSpan;

    if (driftingNow) {
      if (car.prevRearL && tickCount % 2 === 0) {
        const dSqL = (rlx - car.prevRearL.x) ** 2 + (rly - car.prevRearL.y) ** 2;
        if (dSqL < 3600) {
          const skidAlpha = Math.min(0.68, 0.20 + absSlipNow * 0.58 + (handbrake ? 0.15 : 0)) * (1.0 - 0.45 * wetness);
          addSkidSegment(car.prevRearL.x, car.prevRearL.y, rlx, rly, skidAlpha);
          if (!spec.isBike && car.prevRearR) {
            addSkidSegment(car.prevRearR.x, car.prevRearR.y, rrx, rry, skidAlpha);
          }
        }
        car.prevRearL = { x: rlx, y: rly }; car.prevRearR = { x: rrx, y: rry };
      } else if (!car.prevRearL) {
        car.prevRearL = { x: rlx, y: rly }; car.prevRearR = { x: rrx, y: rry };
      }
      const smokeInterval = gfxQuality === 'LOW' ? 8 : 4;
      const smokeCap = gfxQuality === 'LOW' ? 45 : 140;
      if (tickCount % smokeInterval === 0 && smokeParticles.length < smokeCap) {
        const smokePoints = spec.isBike ? [[rlx, rly]] : [[rlx, rly], [rrx, rry]];
        for (const [sx, sy] of smokePoints) {
          if (smokeParticles.length >= smokeCap) break;
          smokeParticles.push({
            x: sx + (Math.random() - 0.5) * 4, y: sy + (Math.random() - 0.5) * 4,
            vx: -car.vx * 0.08 + (Math.random() - 0.5) * 26, vy: -car.vy * 0.08 + (Math.random() - 0.5) * 26,
            r: 4 + Math.random() * 3, grow: 18 + absSlipNow * 18,
            alpha: Math.min(0.42, 0.16 + absSlipNow * 0.28),
            life: 0.46 + Math.random() * 0.22, maxLife: 0.68, wet: wetness
          });
        }
      }
    } else {
      car.prevRearL = { x: rlx, y: rly }; car.prevRearR = { x: rrx, y: rry };
    }

    // Drift Scoring, Ghost Recording & Instant Replay Sampling
    if (runStarted) {
      if (driftingNow && car.vForward > 60) {
        const wallClearance = Math.max(0, obb.minClearance);
        const proxBonus = wallClearance < 18 ? 1.35 : 1.0;
        if (wallClearance < 16) {
          car.wallFlashTimer = 0.28;
          if (car.wallTapCooldown <= 0) {
            addPopup(car.x, car.y - 36, wallClearance < 4 ? 'WALL KISS! 1.35x' : 'CLOSE CALL! 1.35x', '#ffe066');
            car.wallTapCooldown = 1.35;
          }
        }
        scoreState.activeRaw += (absSlipNow * 310 + (Math.min(car.speed, 900) / 700) * 220) * proxBonus * (car.inGutter ? 1.25 : 1.0) * dt;
        scoreState.comboTimer = scoreState.maxComboTime;

        let newMult = 1;
        for (let m = 4; m >= 1; m--) if (scoreState.activeRaw >= MULT_THRESHOLDS[m]) { newMult = m + 1; break; }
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

      if (tickCount % REPLAY_STRIDE === 0) {
        recordReplaySample();
      }

      if (isTimedMode()) {
        if (tickCount % GHOST_STRIDE === 0 && currentGhostRec.length <= 24000) {
          currentGhostRec.push([
            Math.round(car.x * 10) / 10, Math.round(car.y * 10) / 10,
            Math.round(car.angle * 1000) / 1000, car.isDrifting ? 1 : 0, Math.round(car.s)
          ]);
        }
        if (car.s >= activeCourse.finishS && car.prevS < activeCourse.finishS) {
          const frac = (activeCourse.finishS - car.prevS) / Math.max(0.001, car.s - car.prevS);
          const exactTime = ((tickCount - 1) + frac) * FIXED_DT;
          bankActiveDrift();
          completeTimeAttackRun(exactTime);
          return;
        }
      } else if (gameMode === MODE_BATTLE) {
        if (car.s >= activeCourse.finishS && car.prevS < activeCourse.finishS) {
          const frac = (activeCourse.finishS - car.prevS) / Math.max(0.001, car.s - car.prevS);
          const exactTime = ((tickCount - 1) + frac) * FIXED_DT;
          bankActiveDrift();
          completeRivalBattle(exactTime);
          return;
        }
      } else {
        streamUnlimitedSectors();
        const nextAtmo = getActiveAtmosphere(MODE_UNLIM);
        if (nextAtmo.phaseId !== lastUnlimPhaseId) {
          lastUnlimPhaseId = nextAtmo.phaseId;
          showBannerToast('Weather & Time Shift', nextAtmo.label, 1900);
        }
        if (proj.sectorId > scoreState.sectorsCleared) {
          scoreState.sectorsCleared = proj.sectorId;
          const completed = scoreState.sectorsCleared - 1;
          if (completed > 0 && completed % 15 === 0) showBannerToast(`TIER UP // ${completed} SECTORS CLEARED`, 'ROAD NARROWING & TIGHTENING!', 2200);
          else showBannerToast(`SECTOR ${scoreState.sectorsCleared}`, proj.sectorName, 1400);
        }
      }
    }

    const lookVelScale = (spec.isF1 || spec.isHyper) ? 0.28 : 0.31;
    const lookFwd = spec.isF1 ? 110 : (spec.isHyper ? 102 : (spec.isGT3 ? 90 : 80));
    const camFollow = 1 - Math.exp(-9.0 * dt);
    cam.x += ((car.x + car.vx * lookVelScale + Math.cos(car.angle) * lookFwd) - cam.x) * camFollow;
    cam.y += ((car.y + car.vy * lookVelScale + Math.sin(car.angle) * lookFwd) - cam.y) * camFollow;

    const targetZoom = 1.04 - Math.min(0.42, (car.speed / 1380) * 0.42);
    cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-4.0 * dt));
    cam.radarAngle = lerpAngle(cam.radarAngle, proj.trackAngle, 1 - Math.exp(-5.5 * dt));

    const screech = driftingNow ? Math.min(1, (absSlipNow - 0.10) * 1.4 + (handbrake ? 0.32 : 0)) : 0;
    audio.update(car.rpmNorm, throttleInput, screech, true, activeAtmo.rainIntensity, spec.audioPitch, Boolean(spec.isRally));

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
    const endIdx = Math.min(nodes.length - 1, startIdx + Math.round(28 + (car.speed / 750) * 34));
    let maxPosK = 0, maxNegK = 0, firstDir = 0;

    for (let i = startIdx; i <= endIdx; i++) {
      const k = nodes[i].kappa;
      if (k > maxPosK) maxPosK = k;
      if (-k > maxNegK) maxNegK = -k;
      if (firstDir === 0 && Math.abs(k) > 0.0020) firstDir = Math.sign(k);
    }

    const peak = Math.max(maxPosK, maxNegK);
    if (peak < 0.0020) { dom.paceNote.classList.remove('visible', 'danger'); return; }

    let arrow = '', text = '', danger = false;
    if (peak > 0.0037) {
      const isRight = (maxPosK >= maxNegK);
      arrow = isRight ? '»' : '«'; text = isRight ? 'HAIRPIN RIGHT' : 'HAIRPIN LEFT'; danger = true;
    } else if (maxPosK > 0.0020 && maxNegK > 0.0020) {
      arrow = firstDir > 0 ? '↱↰' : '↰↱'; text = 'CHICANE / ESSES';
    } else {
      const isRight = (maxPosK >= maxNegK);
      arrow = isRight ? '›' : '‹'; text = isRight ? 'FAST RIGHT' : 'FAST LEFT';
    }

    dom.pnArrow.textContent = arrow;
    dom.pnText.textContent = text;
    dom.paceNote.classList.add('visible');
    dom.paceNote.classList.toggle('danger', danger);
  }

  // ==========================================================================
  // RENDERING (NO WHITE SPEED LINES VFX)
  // ==========================================================================
  function drawGlowingTailRibbon(trail) {
    if (trail.length < 2) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = 1; i < trail.length; i++) {
      const p0 = trail[i - 1], p1 = trail[i];
      if ((p1.x - p0.x) ** 2 + (p1.y - p0.y) ** 2 > 8000) continue;
      const t = Math.max(0, p1.life / p1.maxLife);
      const strength = t * p1.intensity;
      if (strength < 0.02) continue;

      ctx.strokeStyle = `rgba(255, 24, 58, ${strength * (p1.braking ? 0.42 : 0.24)})`;
      ctx.lineWidth = (p1.braking ? 11.5 : 6.0) * (0.35 + t * 0.65);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();

      ctx.strokeStyle = p1.braking ? `rgba(255, 165, 180, ${strength * 0.85})` : `rgba(255, 55, 85, ${strength * 0.55})`;
      ctx.lineWidth = (p1.braking ? 3.2 : 1.8) * (0.4 + t * 0.6);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    }
    ctx.restore();
  }

  function drawGateRoadPaint(node, isFinish) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(node.angle + Math.PI * 0.5);
    const hw = node.halfWidth;
    if (isFinish) {
      const sq = 12, cols = Math.floor((hw * 2) / sq);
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
      ctx.fillStyle = 'rgba(235, 242, 255, 0.24)';
      ctx.font = '700 20px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('START', 0, -24);
    }
    ctx.restore();
  }

  function drawRoadBarricade(node) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(node.angle + Math.PI * 0.5);
    const hw = node.halfWidth, span = (hw - 8) * 2;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(-hw + 6, -6, span + 4, 16);

    ctx.save();
    ctx.beginPath(); ctx.rect(-hw + 8, -7, span, 12); ctx.clip();
    ctx.fillStyle = '#e5a922'; ctx.fillRect(-hw + 8, -7, span, 12);
    ctx.fillStyle = '#151820';
    for (let x = -hw - 16; x < hw + 16; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, -9); ctx.lineTo(x + 12, -9); ctx.lineTo(x + 2, 7); ctx.lineTo(x - 10, 7);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = '#384354'; ctx.lineWidth = 1.5;
    ctx.strokeRect(-hw + 8, -7, span, 12);

    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(performance.now() * 0.0045));
    for (const bx of [-hw * 0.55, hw * 0.55]) {
      ctx.fillStyle = '#ffaa22';
      ctx.beginPath(); ctx.arc(bx, -1, 3.6, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(bx, -1, 1, bx, -1, 24);
      g.addColorStop(0, `rgba(255, 165, 30, ${0.55 * pulse})`);
      g.addColorStop(1, 'rgba(255, 165, 30, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(bx, -1, 24, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawOverheadGantry(node, isFinish, courseObj = activeCourse, modeVal = gameMode) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(node.angle + Math.PI * 0.5);
    const postX = node.halfWidth + 13;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.40)';
    ctx.fillRect(-postX, 6, postX * 2, 14);

    ctx.fillStyle = '#5c6b80';
    ctx.fillRect(-postX - 5, -7, 10, 14); ctx.fillRect(postX - 5, -7, 10, 14);
    ctx.fillStyle = '#2c3545';
    ctx.fillRect(-postX, -5, postX * 2, 10);
    ctx.strokeStyle = '#7e92ad'; ctx.lineWidth = 1.5;
    ctx.strokeRect(-postX, -5, postX * 2, 10);

    const signW = isFinish ? 176 : 224, signH = 28;
    const isGP = isTimedMode(modeVal) && courseObj.category === 'GP';
    const isDailyGate = modeVal === MODE_DAILY;
    const isBattleGate = modeVal === MODE_BATTLE;
    ctx.fillStyle = isFinish ? '#101826' : (isBattleGate ? '#4c141c' : (isDailyGate ? '#0b4436' : (isGP ? '#172238' : '#0f5c3a')));
    ctx.beginPath(); ctx.roundRect(-signW * 0.5, -signH * 0.5, signW, signH, 4); ctx.fill();

    ctx.strokeStyle = isFinish ? '#00f0ff' : (isBattleGate ? '#f87171' : (isDailyGate ? '#34d399' : (isGP ? '#37e37b' : '#eef5ff')));
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-signW * 0.5 + 2.5, -signH * 0.5 + 2.5, signW - 5, signH - 5, 2.5); ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = isFinish
      ? `FINISH · ${courseObj.name}`
      : (isBattleGate
        ? `RIVAL BATTLE · ${courseObj.name}`
        : (isDailyGate ? `DAILY · ${courseObj.name}` : (modeVal === MODE_TA ? courseObj.name : 'TOUGE SHUFFLE')));
    ctx.fillText(label, 0, 0.5);
    ctx.restore();
  }

  function drawF1Sprite(spec, braking, rotorGlow, headlightScale = 1, activeTick = tickCount, dmg = null) {
    const low = gfxQuality === 'LOW';
    const bodyCol = (spec && spec.bodyColor) || '#dc142c';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beamAlpha = Math.min(0.5, 0.38 * headlightScale);
    if (low) {
      ctx.fillStyle = `rgba(235, 248, 255, ${(beamAlpha * 0.38).toFixed(3)})`;
    } else {
      const beamGrad = ctx.createLinearGradient(22, 0, 340, 0);
      beamGrad.addColorStop(0, `rgba(235, 248, 255, ${beamAlpha})`);
      beamGrad.addColorStop(1, 'rgba(235, 248, 255, 0)');
      ctx.fillStyle = beamGrad;
    }
    ctx.beginPath(); ctx.moveTo(24, -4); ctx.lineTo(340, -68); ctx.lineTo(340, 68); ctx.lineTo(24, 4); ctx.closePath(); ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath(); ctx.roundRect(-26, -13, 52, 26, 6); ctx.fill();

    if (rotorGlow > 0.05) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 78, 20, ${rotorGlow * 0.9})`;
      for (const [wx, wy] of [[14, -9], [14, 9], [-16, -9.5], [-16, 9.5]]) {
        ctx.beginPath(); ctx.arc(wx, wy, 4.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    ctx.strokeStyle = '#384152'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(14, -10.5); ctx.lineTo(14, 10.5); ctx.moveTo(-16, -11.5); ctx.lineTo(-16, 11.5); ctx.stroke();

    const f1Wheels = [
      { key: 'fl', x: 10, y: -12.6, w: 9.5, h: 4.5 }, { key: 'fr', x: 10, y: 8.1, w: 9.5, h: 4.5 },
      { key: 'rl', x: -20.5, y: -13.0, w: 10.5, h: 5.2 }, { key: 'rr', x: -20.5, y: 7.8, w: 10.5, h: 5.2 }
    ];
    for (const wh of f1Wheels) {
      const blown = Boolean(dmg && dmg.wheels[wh.key] && dmg.wheels[wh.key].blown);
      ctx.fillStyle = blown ? '#334155' : '#0e1016';
      ctx.beginPath(); ctx.roundRect(wh.x, wh.y, wh.w, wh.h, 1.5); ctx.fill();
      ctx.strokeStyle = blown ? '#fbbf24' : '#ff2a4b';
      ctx.lineWidth = 0.8; ctx.strokeRect(wh.x + 2, wh.y + 0.8, wh.w - 4, wh.h - 1.6);
    }

    if (!dmg || !dmg.detached.frontAero) {
      ctx.fillStyle = '#181d26'; ctx.fillRect(21, -12.2, 4.5, 24.4);
      ctx.fillStyle = bodyCol; ctx.fillRect(22, -12.5, 3, 2.2); ctx.fillRect(22, 10.3, 3, 2.2);
    } else {
      // Torn nosecone carbon stub
      ctx.fillStyle = '#1f2937'; ctx.fillRect(21, -3.4, 3.2, 6.8);
    }
    ctx.fillStyle = '#12161f'; ctx.beginPath(); ctx.roundRect(-19, -9.0, 26, 18.0, 3); ctx.fill();

    ctx.fillStyle = bodyCol;
    ctx.beginPath();
    ctx.moveTo(-18, -7.8); ctx.lineTo(4, -7.8); ctx.lineTo(10, -4.5); ctx.lineTo(25, -2.2);
    ctx.lineTo(25, 2.2); ctx.lineTo(10, 4.5); ctx.lineTo(4, 7.8); ctx.lineTo(-18, 7.8);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#ffffff'; ctx.fillRect(9, -1.3, 12, 2.6);
    ctx.fillStyle = '#0b0e14'; ctx.beginPath(); ctx.ellipse(-1, 0, 6.2, 3.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe033'; ctx.beginPath(); ctx.arc(-2.5, 0, 2.7, 0, Math.PI * 2); ctx.fill();

    const hasCustomWing = Boolean(spec && spec.customBuild && spec.customBuild.wing !== 'STOCK');
    if (!hasCustomWing && (!dmg || !dmg.detached.rearAero)) {
      ctx.fillStyle = '#151a24'; ctx.fillRect(-25.5, -10.5, 5.5, 21);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(-24.5, -8.5, 2.2, 17);
      ctx.fillStyle = braking ? '#ff1e42' : '#9c162b';
      ctx.fillRect(-25.8, -10.2, 1.8, 3.6); ctx.fillRect(-25.8, 6.6, 1.8, 3.6);
    }

    if (braking || (Math.floor(activeTick / 8) % 2 === 0)) {
      ctx.fillStyle = '#ff2244'; ctx.fillRect(-26.0, -1.6, 2.2, 3.2);
    }
    if (braking && !low) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-26, 0, 2, -29, 0, 32);
      brkGrad.addColorStop(0, 'rgba(255, 25, 60, 0.72)'); brkGrad.addColorStop(1, 'rgba(255, 25, 60, 0)');
      ctx.fillStyle = brkGrad; ctx.beginPath(); ctx.arc(-26, 0, 32, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  function drawMotoGPSprite(spec, lean, braking, rotorGlow, wheelie = 0, headlightScale = 1) {
    const low = gfxQuality === 'LOW';
    const bikeCol = (spec && spec.bodyColor) || '#39e75f';
    const latShift = lean * 5.2; // Bike & rider visibly lean sideways into the apex!
    const wheelieScale = 1 + wheelie * 0.07;
    ctx.scale(wheelieScale, 1 + wheelie * 0.03);

    // Single HID nose projector headlight beam
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beamLen = 290 + wheelie * 45;
    const beamAlpha = Math.min(0.48, 0.36 * headlightScale);
    if (low) {
      ctx.fillStyle = `rgba(220, 255, 230, ${(beamAlpha * 0.38).toFixed(3)})`;
    } else {
      const beamGrad = ctx.createLinearGradient(16, 0, beamLen, 0);
      beamGrad.addColorStop(0, `rgba(220, 255, 230, ${beamAlpha})`);
      beamGrad.addColorStop(1, 'rgba(220, 255, 230, 0)');
      ctx.fillStyle = beamGrad;
    }
    ctx.beginPath();
    ctx.moveTo(18, -2.5); ctx.lineTo(beamLen, -44); ctx.lineTo(beamLen, 44); ctx.lineTo(18, 2.5);
    ctx.closePath(); ctx.fill();
    ctx.restore();

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath(); ctx.ellipse(-1 - wheelie * 2.5, latShift * 0.65, 20, 6.2, 0, 0, Math.PI * 2); ctx.fill();

    // Front & Rear Bridgestone MotoGP Slick Tires
    ctx.fillStyle = '#0d1016';
    ctx.beginPath(); ctx.roundRect(10.5, -2.2 + latShift * 0.18, 9.5, 4.4, 2); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-20.0, -2.8 + latShift * 0.18, 10.5, 5.6, 2.2); ctx.fill();

    // Glowing front carbon brake disc
    if (rotorGlow > 0.05) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 85, 20, ${rotorGlow * 0.9})`;
      ctx.beginPath(); ctx.arc(14.5, latShift * 0.2, 3.6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Gold Öhlins Front Forks & Clip-on Handlebars
    ctx.strokeStyle = '#e8b931'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(8, -3.8 + latShift * 0.45); ctx.lineTo(15, -2.0 + latShift * 0.2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, 3.8 + latShift * 0.45); ctx.lineTo(15, 2.0 + latShift * 0.2); ctx.stroke();
    ctx.strokeStyle = '#7e8ba3'; ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(7.5, -6.5 + latShift * 0.5); ctx.lineTo(9.5, 6.5 + latShift * 0.5); ctx.stroke();

    // Akrapovič Under-Tail Titanium Exhaust
    ctx.fillStyle = '#5c6678';
    ctx.fillRect(-20.5, 1.6 + latShift * 0.4, 6.5, 2.2);

    // Aero Fairing & Tail Cowl
    ctx.fillStyle = bikeCol;
    ctx.beginPath();
    ctx.moveTo(18.5, latShift * 0.55);
    ctx.lineTo(8.5, -5.2 + latShift * 0.7);
    ctx.lineTo(-6.0, -4.6 + latShift * 0.65);
    ctx.lineTo(-18.5, -2.2 + latShift * 0.5);
    ctx.lineTo(-18.5, 2.2 + latShift * 0.5);
    ctx.lineTo(-6.0, 4.6 + latShift * 0.65);
    ctx.lineTo(8.5, 5.2 + latShift * 0.7);
    ctx.closePath();
    ctx.fill();

    // Carbon Side Slashes & Tinted Bubble Windscreen
    ctx.fillStyle = '#10151e';
    ctx.fillRect(-5, -4.4 + latShift * 0.65, 9, 1.4);
    ctx.fillRect(-5, 3.0 + latShift * 0.65, 9, 1.4);
    ctx.fillStyle = 'rgba(180, 235, 255, 0.45)';
    ctx.beginPath(); ctx.ellipse(10.5, latShift * 0.65, 4.2, 2.6, 0, 0, Math.PI * 2); ctx.fill();

    // Rider Hanging Off Inside of Bike + Knee Puck Out!
    const riderShift = lean * 8.4;
    if (Math.abs(lean) > 0.25) {
      const kSide = Math.sign(lean);
      ctx.fillStyle = '#181e29';
      ctx.beginPath();
      ctx.ellipse(-2.5, riderShift + kSide * 3.2, 3.8, 2.5, kSide * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bikeCol;
      ctx.beginPath();
      ctx.arc(-2.2, riderShift + kSide * 5.0, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rider Torso (Black/Accent Factory Leathers)
    ctx.fillStyle = '#151a24';
    ctx.beginPath(); ctx.ellipse(-4.5, riderShift * 0.82, 7.2, 4.1, lean * 0.18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = bikeCol;
    ctx.fillRect(-9.5, -2.2 + riderShift * 0.82, 6.5, 4.4);

    // Rider Helmet
    ctx.fillStyle = bikeCol;
    ctx.beginPath(); ctx.arc(2.5, riderShift * 0.95, 3.7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111622';
    ctx.fillRect(3.2, -2.4 + riderShift * 0.95, 2.4, 4.8);

    // Single Rear LED Tail/Brake Light
    ctx.fillStyle = braking ? '#ff1e42' : '#a8142b';
    ctx.fillRect(-19.5, -1.5 + latShift * 0.5, 2.0, 3.0);
    if (braking && !low) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-19.5, latShift * 0.5, 1, -22, latShift * 0.5, 24);
      brkGrad.addColorStop(0, 'rgba(255, 25, 60, 0.75)');
      brkGrad.addColorStop(1, 'rgba(255, 25, 60, 0)');
      ctx.fillStyle = brkGrad;
      ctx.beginPath(); ctx.arc(-19.5, latShift * 0.5, 24, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawQuattroSprite(spec, roll, braking, rotorGlow, headlightScale = 1, dmg = null) {
    const low = gfxQuality === 'LOW';
    const customPaint = Boolean(spec && spec.customBuild && spec.customBuild.paint !== 'STOCK');
    const bodyCol = (spec && spec.bodyColor) || '#f5f7fb';
    const roofCol = (spec && spec.roofColor) || '#f5f7fb';
    // Wide Quad-Pod Group B Rally High-Beams
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beamAlpha = Math.min(0.55, 0.38 * headlightScale);
    if (low) {
      ctx.fillStyle = `rgba(255, 246, 198, ${(beamAlpha * 0.36).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(22, -9); ctx.lineTo(300, -68); ctx.lineTo(300, 68); ctx.lineTo(22, 9);
      ctx.closePath(); ctx.fill();
    } else {
      const beamGrad = ctx.createLinearGradient(20, 0, 315, 0);
      beamGrad.addColorStop(0, `rgba(255, 246, 198, ${beamAlpha})`);
      beamGrad.addColorStop(1, 'rgba(255, 246, 198, 0)');
      ctx.fillStyle = beamGrad;
      for (const yOff of [-8.5, -3.2, 3.2, 8.5]) {
        ctx.beginPath();
        ctx.moveTo(22, yOff);
        ctx.lineTo(315, yOff - 52);
        ctx.lineTo(315, yOff + 52);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath(); ctx.roundRect(-24, -13.5 + roll * 2, 49, 27, 4.5); ctx.fill();

    // Hot carbon/steel rally brake discs
    if (rotorGlow > 0.06) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 82, 22, ${rotorGlow * 0.85})`;
      for (const [wx, wy] of [[12.5, -12], [12.5, 12], [-13.5, -12], [-13.5, 12]]) {
        ctx.beginPath(); ctx.arc(wx, wy, 4.0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Boxy Group B Wide-Body Fender Arches
    ctx.fillStyle = '#181e29';
    ctx.beginPath(); ctx.roundRect(-22.5, -12.4, 45.5, 24.8, 3); ctx.fill();

    // Body Shell
    ctx.fillStyle = bodyCol;
    ctx.beginPath(); ctx.roundRect(-21.5, -11.5, 44.5, 23.0, 2.5); ctx.fill();

    // Iconic Audi Sport Rally Livery (preserved in stock paint, subtle accent in custom paint)
    if (!customPaint) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(-21.5, -11.5, 44.5, 23.0, 2.5); ctx.clip();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(4, -12); ctx.lineTo(15.5, -12); ctx.lineTo(10, 12); ctx.lineTo(-1.5, 12);
      ctx.closePath(); ctx.fill();
      ctx.fillRect(-21.5, -11.5, 44.5, 2.0);
      ctx.fillRect(-21.5, 9.5, 44.5, 2.0);

      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(-4, -12); ctx.lineTo(4.2, -12); ctx.lineTo(-1.3, 12); ctx.lineTo(-9.5, 12);
      ctx.closePath(); ctx.fill();

      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(-10.5, -12); ctx.lineTo(-3.8, -12); ctx.lineTo(-9.3, 12); ctx.lineTo(-16, 12);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // Protruding Group B Snow-Plow Front Air Dam & Yellow Splitter
    if (!dmg || !dmg.detached.frontAero) {
      ctx.fillStyle = customPaint ? '#181e29' : '#facc15';
      ctx.fillRect(21.5, -11.4, 3.2, 22.8);
      ctx.fillStyle = '#111622';
      ctx.fillRect(19.2, -9.8, 2.6, 19.6);
    }

    // 4 Iconic Circular Group B Rally Headlamp Pods on the Nose
    ctx.fillStyle = '#fff9d6';
    for (const py of [-7.8, -2.8, 2.8, 7.8]) {
      ctx.beginPath(); ctx.arc(21.8, py, 1.9, 0, Math.PI * 2); ctx.fill();
    }

    // Greenhouse Cabin, Roof Scoop & Roll Shift
    const rShift = roll * 2.2;
    ctx.fillStyle = '#0d1320';
    ctx.beginPath(); ctx.roundRect(-13.5, -8.5 + rShift * 0.6, 22.5, 17.0, 2); ctx.fill();
    ctx.fillStyle = roofCol;
    ctx.fillRect(-9.5, -7.0 + rShift, 12.0, 14.0);
    if (!customPaint) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-9.5, -7.0 + rShift, 3.2, 14.0);
    }
    ctx.fillStyle = '#141a24';
    ctx.fillRect(-2.5, -2.0 + rShift, 4.2, 4.0);

    // Hood louvres
    ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.fillRect(11.5, -6.5, 5.5, 2.0);
    ctx.fillRect(11.5, 4.5, 5.5, 2.0);

    // Massive Boxed Group B Rear Bi-Plane Wing with Yellow Endplates
    const hasCustomWing = Boolean(spec && spec.customBuild && spec.customBuild.wing !== 'STOCK');
    if (!hasCustomWing && (!dmg || !dmg.detached.rearAero)) {
      ctx.fillStyle = '#141923';
      ctx.fillRect(-23.8, -11.4, 5.2, 22.8);
      ctx.fillStyle = bodyCol;
      ctx.fillRect(-22.6, -10.2, 2.2, 20.4);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-24.2, -12.0, 6.2, 2.0);
      ctx.fillRect(-24.2, 10.0, 6.2, 2.0);
    }

    // Wide Rally Brake Lights
    ctx.fillStyle = braking ? '#ff1e42' : '#9c162b';
    ctx.fillRect(-23.0, -9.2, 2.2, 5.4);
    ctx.fillRect(-23.0, 3.8, 2.2, 5.4);
    if (braking && !low) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-24, 0, 2, -28, 0, 32);
      brkGrad.addColorStop(0, 'rgba(255, 30, 66, 0.72)');
      brkGrad.addColorStop(1, 'rgba(255, 30, 66, 0)');
      ctx.fillStyle = brkGrad;
      ctx.beginPath(); ctx.arc(-24, 0, 32, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawGT3Sprite(spec, roll, braking, rotorGlow, headlightScale = 1, rainLevel = 0, dmg = null) {
    const low = gfxQuality === 'LOW';
    const isAMG = spec.gt3Model === 'AMG';
    const len = isAMG ? 23.6 : 22.8;
    const wid = isAMG ? 12.2 : 12.0;

    // Yellow endurance GT3 LED headlight beams
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const wetMix = Math.max(0, Math.min(1, rainLevel));
    const beamAlpha = Math.min(0.48, (0.32 + 0.06 * wetMix) * headlightScale);
    if (low) {
      ctx.fillStyle = `rgba(254, 240, 138, ${(beamAlpha * 0.38).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(len, -8.5); ctx.lineTo(265, -58); ctx.lineTo(265, 58); ctx.lineTo(len, 8.5); ctx.closePath(); ctx.fill();
    } else {
      const beamGrad = ctx.createLinearGradient(len - 2, 0, 275, 0);
      beamGrad.addColorStop(0, `rgba(254, 240, 138, ${beamAlpha.toFixed(3)})`);
      beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = beamGrad;
      for (const yOff of [-8, 8]) {
        ctx.beginPath(); ctx.moveTo(len, yOff); ctx.lineTo(275, yOff - 48); ctx.lineTo(275, yOff + 48); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath(); ctx.roundRect(-len - 2, -wid - 1 + roll * 1.8, len * 2 + 4, wid * 2 + 2, 5); ctx.fill();

    // Glowing carbon-ceramic brake rotors
    if (rotorGlow > 0.06) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 72, 24, ${rotorGlow * 0.8})`;
      for (const [wx, wy] of [[13, -wid], [13, wid], [-14, -wid], [-14, wid]]) {
        ctx.beginPath(); ctx.arc(wx, wy, 4.0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Exposed carbon front splitter & dive planes (hidden when detached)
    if (!dmg || !dmg.detached.frontAero) {
      ctx.fillStyle = '#0c1018';
      ctx.beginPath(); ctx.roundRect(len - 3, -wid - 0.6, 5.2, wid * 2 + 1.2, 2); ctx.fill();
      ctx.fillStyle = spec.accentColor || '#f8fafc';
      ctx.fillRect(len + 0.6, -wid - 0.3, 1.3, 4.2);
      ctx.fillRect(len + 0.6, wid - 3.9, 1.3, 4.2);
    }

    // Wide flared GT3 fenders & body shell
    ctx.fillStyle = spec.trimColor;
    ctx.beginPath(); ctx.roundRect(-len, -wid, len * 2, wid * 2, 4.5); ctx.fill();
    ctx.fillStyle = spec.bodyColor;
    ctx.beginPath(); ctx.roundRect(-len + 1.6, -wid + 1.1, len * 2 - 3.2, wid * 2 - 2.2, 3.8); ctx.fill();

    // Center & side GT3 racing livery stripes
    ctx.fillStyle = spec.accentColor || '#f8fafc';
    if (isAMG) {
      ctx.fillRect(-len + 3, -wid + 1.4, len * 2 - 6, 2.0);
      ctx.fillRect(-len + 3, wid - 3.4, len * 2 - 6, 2.0);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(4, -3.2, len - 6, 6.4);
      ctx.fillStyle = spec.accentColor;
      ctx.fillRect(4, -0.9, len - 6, 1.8);
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-len + 3, -4.4, len * 2 - 6, 8.8);
      ctx.fillStyle = spec.accentColor;
      ctx.fillRect(-len + 3, -5.4, len * 2 - 6, 1.1);
      ctx.fillRect(-len + 3, 4.3, len * 2 - 6, 1.1);
    }

    // Hood radiator extractor vents & front fender louvres
    ctx.fillStyle = 'rgba(10, 14, 22, 0.85)';
    if (isAMG) {
      ctx.fillRect(10.5, -7.8, 7.0, 2.6);
      ctx.fillRect(10.5, 5.2, 7.0, 2.6);
    } else {
      ctx.fillRect(12.0, -5.5, 5.2, 11.0);
    }
    ctx.fillRect(11.5, -wid + 1.6, 5.5, 1.2);
    ctx.fillRect(11.5, wid - 2.8, 5.5, 1.2);

    // Yellow GT3 endurance headlamps
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(len - 3.6, -wid + 2.0, 3.2, 4.2);
    ctx.fillRect(len - 3.6, wid - 6.2, 3.2, 4.2);

    // Cabin greenhouse (set back on AMG long-hood, centered on 911 GT3)
    const rShift = roll * 1.6;
    const cabX = isAMG ? -15.5 : -13.0;
    const cabLen = isAMG ? 21.5 : 22.5;
    ctx.fillStyle = '#0c111d';
    ctx.beginPath(); ctx.roundRect(cabX, -8.4 + rShift * 0.6, cabLen, 16.8, 3.2); ctx.fill();
    ctx.fillStyle = spec.roofColor;
    ctx.beginPath(); ctx.roundRect(cabX + 4.0, -6.5 + rShift, 11.5, 13.0, 2); ctx.fill();
    // Roof safety number plate
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cabX + 7.2, -3.4 + rShift, 5.0, 6.8);

    // Wide carbon swan-neck GT3 rear wing & endplates (hidden when detached or replaced by custom wing)
    const hasCustomWing = Boolean(spec && spec.customBuild && spec.customBuild.wing !== 'STOCK');
    if (!hasCustomWing && (!dmg || !dmg.detached.rearAero)) {
      ctx.fillStyle = '#111622';
      ctx.fillRect(-len - 2.4, -wid - 0.5, 4.8, wid * 2 + 1.0);
      ctx.fillStyle = spec.accentColor || '#f8fafc';
      ctx.fillRect(-len - 2.8, -wid - 0.9, 5.8, 1.5);
      ctx.fillRect(-len - 2.8, wid - 0.6, 5.8, 1.5);
      // Swan-neck uprights
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-len + 1.4, -4.6, 3.2, 1.2);
      ctx.fillRect(-len + 1.4, 3.4, 3.2, 1.2);
    }

    // Full-width GT3 LED tailbar
    ctx.fillStyle = braking ? '#ff1e42' : '#9c162b';
    ctx.fillRect(-len - 0.5, -9.4, 2.0, 18.8);
    if (braking && !low) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-len - 1, 0, 2, -len - 5, 0, 32);
      brkGrad.addColorStop(0, 'rgba(255, 30, 66, 0.72)');
      brkGrad.addColorStop(1, 'rgba(255, 30, 66, 0)');
      ctx.fillStyle = brkGrad;
      ctx.beginPath(); ctx.arc(-len - 1, 0, 32, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawHypercarSprite(spec, roll, braking, rotorGlow, headlightScale = 1, rainLevel = 0, dmg = null) {
    const low = gfxQuality === 'LOW';
    const isValkyrie = spec.hyperModel === 'VALKYRIE';
    const len = isValkyrie ? 24.8 : 24.4;
    const wid = isValkyrie ? 12.6 : 12.4;

    // Crisp laser-white hypercar headlight beams
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const wetMix = Math.max(0, Math.min(1, rainLevel));
    const beamAlpha = Math.min(0.48, (0.34 + 0.05 * wetMix) * headlightScale);
    if (low) {
      ctx.fillStyle = `rgba(224, 242, 254, ${(beamAlpha * 0.38).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(len, -8); ctx.lineTo(285, -58); ctx.lineTo(285, 58); ctx.lineTo(len, 8); ctx.closePath(); ctx.fill();
    } else {
      const beamGrad = ctx.createLinearGradient(len - 2, 0, 290, 0);
      beamGrad.addColorStop(0, `rgba(224, 242, 254, ${beamAlpha.toFixed(3)})`);
      beamGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
      ctx.fillStyle = beamGrad;
      for (const yOff of [-8, 8]) {
        ctx.beginPath(); ctx.moveTo(len, yOff); ctx.lineTo(290, yOff - 48); ctx.lineTo(290, yOff + 48); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.beginPath(); ctx.roundRect(-len - 2, -wid - 1 + roll * 1.4, len * 2 + 4, wid * 2 + 2, 7); ctx.fill();

    // Carbon-ceramic rotor glow
    if (rotorGlow > 0.06) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 80, 28, ${rotorGlow * 0.82})`;
      for (const [wx, wy] of [[14, -wid], [14, wid], [-14, -wid], [-14, wid]]) {
        ctx.beginPath(); ctx.arc(wx, wy, 4.1, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Exposed carbon Venturi underfloor & front aero splitter
    ctx.fillStyle = '#0a0f18';
    ctx.beginPath();
    ctx.moveTo(len + 2.4, -7.5);
    ctx.lineTo(len - 2.0, -wid - 0.4);
    ctx.lineTo(-len - 1.5, -wid + 0.5);
    ctx.lineTo(-len - 1.5, wid - 0.5);
    ctx.lineTo(len - 2.0, wid + 0.4);
    ctx.lineTo(len + 2.4, 7.5);
    ctx.closePath();
    ctx.fill();

    // Sculpted hypercar body shell (tapered teardrop nose & pinched waist)
    ctx.fillStyle = spec.bodyColor;
    ctx.beginPath();
    ctx.moveTo(len + 0.6, -5.8);
    ctx.quadraticCurveTo(len - 2, -wid + 0.4, 8, -wid + 0.6);
    ctx.quadraticCurveTo(-2, -wid + 2.4, -10, -wid + 0.8);
    ctx.lineTo(-len + 1, -wid + 2.0);
    ctx.lineTo(-len + 1, wid - 2.0);
    ctx.lineTo(-10, wid - 0.8);
    ctx.quadraticCurveTo(-2, wid - 2.4, 8, wid - 0.6);
    ctx.quadraticCurveTo(len - 2, wid - 0.4, len + 0.6, 5.8);
    ctx.closePath();
    ctx.fill();

    // Deep dark Venturi side channels / air intakes
    ctx.fillStyle = '#0c121e';
    ctx.beginPath();
    ctx.roundRect(-8.5, -wid + 0.9, 15.5, 3.0, 1.5);
    ctx.roundRect(-8.5, wid - 3.9, 15.5, 3.0, 1.5);
    ctx.fill();

    // Exposed carbon center spine & engine louver bay
    ctx.fillStyle = '#111622';
    ctx.beginPath();
    ctx.roundRect(-len + 2.2, -4.6, len * 1.32, 9.2, 3);
    ctx.fill();

    // Teardrop fighter-jet glass canopy
    const rShift = roll * 1.2;
    ctx.fillStyle = '#060a12';
    ctx.beginPath();
    ctx.ellipse(2.5, rShift * 0.7, 11.2, isValkyrie ? 5.6 : 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(6.5, rShift * 0.7, 5.2, -1.05, 1.05);
    ctx.stroke();

    // Accent aero trim & model-specific rear aero (hidden when detached or replaced by custom wing)
    const hasCustomWing = Boolean(spec && spec.customBuild && spec.customBuild.wing !== 'STOCK');
    if (isValkyrie) {
      // Valkyrie AMR Pro: central dorsal shark fin + full-width active AMR wing
      ctx.fillStyle = spec.bodyColor;
      ctx.fillRect(-len + 2, -1.1 + rShift * 0.5, 14.5, 2.2);
      if (!hasCustomWing && (!dmg || !dmg.detached.rearAero)) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-len - 2.2, -wid - 0.3, 4.6, wid * 2 + 0.6);
        ctx.fillStyle = spec.bodyColor;
        ctx.fillRect(-len - 2.5, -wid - 0.6, 5.4, 1.4);
        ctx.fillRect(-len - 2.5, wid - 0.8, 5.4, 1.4);
      }
    } else {
      // Jesko Absolut: low-drag longtail with iconic twin F-15 vertical rear fins
      ctx.fillStyle = spec.accentColor || '#fed7aa';
      ctx.fillRect(-len + 3, -0.7, 12, 1.4);
      if (!hasCustomWing && (!dmg || !dmg.detached.rearAero)) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-len - 2.8, -5.8, 8.8, 1.7);
        ctx.fillRect(-len - 2.8, 4.1, 8.8, 1.7);
        ctx.fillStyle = spec.bodyColor;
        ctx.fillRect(-len - 2.8, -5.8, 4.2, 0.9);
        ctx.fillRect(-len - 2.8, 4.9, 4.2, 0.9);
      }
    }

    // Razor LED headlamp blades
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(len - 5.2, -wid + 2.4, 4.5, 1.8);
    ctx.fillRect(len - 5.2, wid - 4.2, 4.5, 1.8);

    // Rear diffuser & LED tail blades
    ctx.fillStyle = braking ? '#ff1e42' : '#9c162b';
    ctx.fillRect(-len - 0.2, -9.2, 2.2, 5.6);
    ctx.fillRect(-len - 0.2, 3.6, 2.2, 5.6);
    if (braking && !low) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-len - 2, 0, 2, -len - 6, 0, 34);
      brkGrad.addColorStop(0, 'rgba(255, 30, 66, 0.78)');
      brkGrad.addColorStop(1, 'rgba(255, 30, 66, 0)');
      ctx.fillStyle = brkGrad;
      ctx.beginPath(); ctx.arc(-len - 2, 0, 34, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawSpriteDamageOverlay(spec, dmg, activeTick = tickCount) {
    if (!dmg || !dmg.parts) return;
    const p = dmg.parts;
    const d = dmg.detached;
    const len = spec.halfLen || 22;
    const wid = spec.halfWid || 11;

    // Torn / crumpled left fender or fairing
    if (d.fenderL || p.fenderL < 0.65) {
      const torn = d.fenderL;
      ctx.fillStyle = torn ? '#090d14' : 'rgba(12, 16, 24, 0.75)';
      ctx.beginPath();
      ctx.moveTo(len * 0.75, -wid - 0.4);
      ctx.lineTo(len * 0.2, -wid + (torn ? 3.8 : 2.1));
      ctx.lineTo(-len * 0.35, -wid + (torn ? 3.2 : 1.7));
      ctx.lineTo(-len * 0.72, -wid - 0.4);
      ctx.closePath();
      ctx.fill();
      if (torn) {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(len * 0.55, -wid + 1.8);
        ctx.lineTo(0, -wid + 3.4);
        ctx.lineTo(-len * 0.5, -wid + 1.8);
        ctx.stroke();
      }
    }

    // Torn / crumpled right fender or fairing
    if (d.fenderR || p.fenderR < 0.65) {
      const torn = d.fenderR;
      ctx.fillStyle = torn ? '#090d14' : 'rgba(12, 16, 24, 0.75)';
      ctx.beginPath();
      ctx.moveTo(len * 0.75, wid + 0.4);
      ctx.lineTo(len * 0.2, wid - (torn ? 3.8 : 2.1));
      ctx.lineTo(-len * 0.35, wid - (torn ? 3.2 : 1.7));
      ctx.lineTo(-len * 0.72, wid + 0.4);
      ctx.closePath();
      ctx.fill();
      if (torn) {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(len * 0.55, wid - 1.8);
        ctx.lineTo(0, wid - 3.4);
        ctx.lineTo(-len * 0.5, wid - 1.8);
        ctx.stroke();
      }
    }

    // Cracked / crumpled front nose when frontAero heavily damaged
    if (d.frontAero || p.frontAero < 0.55) {
      ctx.fillStyle = d.frontAero ? '#0b0f17' : 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(len - 3.6, -wid * 0.72, 4.2, wid * 1.44);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(len - 2.5, -wid * 0.45);
      ctx.lineTo(len - 5.2, -1.2);
      ctx.lineTo(len - 2.2, wid * 0.4);
      ctx.stroke();
    }

    // Exposed silver rim spark flash on blown tires
    if (!spec.isBike && dmg.wheels) {
      const wPos = {
        fl: [len * 0.58, -wid + 0.5],
        fr: [len * 0.58, wid - 0.5],
        rl: [-len * 0.60, -wid + 0.5],
        rr: [-len * 0.60, wid - 0.5]
      };
      for (const [wk, pos] of Object.entries(wPos)) {
        if (dmg.wheels[wk] && dmg.wheels[wk].blown) {
          ctx.fillStyle = (Math.floor(activeTick / 3) % 2 === 0) ? '#fbbf24' : '#94a3b8';
          ctx.fillRect(pos[0] - 3.2, pos[1] - 1.4, 6.4, 2.8);
        }
      }
    }

    // Active engine fire glow & flickering flame core on chassis
    if (dmg.onFire) {
      const bayX = getEngineBayOffset(spec);
      const fireProg = Math.min(1, (dmg.fireTimer || 0) / FIRE_FAIL_SECONDS);
      const flicker = 0.85 + 0.30 * Math.sin(activeTick * 0.78) + 0.15 * Math.cos(activeTick * 1.43);
      const glowR = (14 + fireProg * 10) * flicker;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (gfxQuality !== 'LOW') {
        const g = ctx.createRadialGradient(bayX, 0, 1, bayX, 0, glowR);
        g.addColorStop(0, 'rgba(254, 240, 138, 0.88)');
        g.addColorStop(0.35, 'rgba(249, 115, 22, 0.56)');
        g.addColorStop(0.75, 'rgba(220, 38, 38, 0.24)');
        g.addColorStop(1, 'rgba(220, 38, 38, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bayX, 0, glowR, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(249, 115, 22, 0.42)';
        ctx.beginPath();
        ctx.arc(bayX, 0, glowR * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
      // Bright licking core directly on engine hood/deck
      ctx.fillStyle = 'rgba(254, 249, 195, 0.92)';
      ctx.beginPath();
      ctx.ellipse(bayX - 1.5, Math.sin(activeTick * 1.1) * 1.4, (4.2 + fireProg * 2.4) * flicker, 2.8 + fireProg * 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCustomUnderglow(spec, roll = 0, low = false) {
    if (!spec || !spec.underglowRgb) return;
    const [r, g, b] = spec.underglowRgb;
    const len = (spec.halfLen || 22) + (spec.isBike ? 4 : 9.5);
    const wid = (spec.halfWid || 11) + (spec.isBike ? 4.5 : 8.5) + (spec.visualWidthAdd || 0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (low) {
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.24)`;
      ctx.beginPath();
      ctx.ellipse(0, roll * 1.1, len + 2, wid + 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.42)`;
      ctx.beginPath();
      ctx.roundRect(-(spec.halfLen || 22) - 2.5, -(spec.halfWid || 11) - 3.0 - (spec.visualWidthAdd || 0), ((spec.halfLen || 22) + 2.5) * 2, ((spec.halfWid || 11) + 3.0 + (spec.visualWidthAdd || 0)) * 2, 6);
      ctx.fill();
    } else {
      ctx.save();
      ctx.scale(1, wid / Math.max(1, len));
      const grad = ctx.createRadialGradient(0, roll * 1.2, 4, 0, roll * 1.2, len + 4);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.62)`);
      grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.28)`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, roll * 1.2, len + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Bright neon LED strips along rocker edges
      const hL = spec.halfLen || 22;
      const hW = (spec.halfWid || 11) + (spec.visualWidthAdd || 0);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.72)`;
      ctx.fillRect(-hL * 0.72, -hW - 2.0, hL * 1.44, 2.2);
      ctx.fillRect(-hL * 0.72, hW - 0.2, hL * 1.44, 2.2);
      ctx.fillRect(hL - 0.8, -hW * 0.72, 2.2, hW * 1.44);
      ctx.fillRect(-hL - 1.4, -hW * 0.72, 2.2, hW * 1.44);
    }
    ctx.restore();
  }

  function drawCustomBodyKit(spec, damageState = null) {
    const build = spec && spec.customBuild;
    if (!build || build.bodykit === 'STOCK' || spec.isBike || spec.isF1) return;
    const kit = build.bodykit;
    const len = spec.halfLen || 22;
    const wid = spec.halfWid || 11;
    const frontIntact = !damageState || !damageState.detached.frontAero;

    // Front carbon splitter
    if (frontIntact) {
      const splitExt = kit === 'GT_AERO' ? 4.4 : (kit === 'WIDEBODY' ? 3.5 : 2.6);
      const splitWid = wid + (kit === 'LIP_KIT' ? 0.6 : 2.4);
      ctx.fillStyle = '#0d121c';
      ctx.beginPath();
      ctx.roundRect(len - 2.2, -splitWid, splitExt + 2.2, splitWid * 2, 2.2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // GT Aero front dive-plane canards + metallic splitter rods
      if (kit === 'GT_AERO') {
        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.moveTo(len - 3.5, -splitWid - 1.5);
        ctx.lineTo(len + 1.8, -splitWid + 0.5);
        ctx.lineTo(len - 1.0, -splitWid + 2.2);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(len - 3.5, splitWid + 1.5);
        ctx.lineTo(len + 1.8, splitWid - 0.5);
        ctx.lineTo(len - 1.0, splitWid - 2.2);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(len - 1, -4.6); ctx.lineTo(len + 3.6, -4.6);
        ctx.moveTo(len - 1, 4.6); ctx.lineTo(len + 3.6, 4.6);
        ctx.stroke();
      }
    }

    // Side skirts
    const skirtOut = kit === 'LIP_KIT' ? 1.1 : 2.1;
    ctx.fillStyle = '#0d121c';
    ctx.fillRect(-len * 0.52, -wid - skirtOut, len * 1.04, skirtOut + 0.8);
    ctx.fillRect(-len * 0.52, wid - 0.8, len * 1.04, skirtOut + 0.8);

    // Widebody overfender flares around all 4 wheel arches
    if (kit === 'WIDEBODY' || kit === 'GT_AERO') {
      const flareOut = kit === 'GT_AERO' ? 2.8 : 2.5;
      const arches = [
        { x: len * 0.54, w: 12.2 },
        { x: -len * 0.56, w: 13.0 }
      ];
      for (const a of arches) {
        // Carbon outer lip
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.roundRect(a.x - a.w * 0.5, -wid - flareOut - 0.5, a.w, (wid + flareOut + 0.5) * 2, 3.2);
        ctx.fill();
        // Body-colored widebody arch flare
        ctx.fillStyle = spec.bodyColor || '#f1f5f9';
        ctx.beginPath();
        ctx.roundRect(a.x - a.w * 0.44, -wid - flareOut + 0.3, a.w * 0.88, (wid + flareOut - 0.3) * 2, 2.4);
        ctx.fill();
        // Subtle overfender bolt/cut line accent
        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.fillRect(a.x - a.w * 0.32, -wid - flareOut + 1.2, a.w * 0.64, 0.8);
        ctx.fillRect(a.x - a.w * 0.32, wid + flareOut - 2.0, a.w * 0.64, 0.8);
      }
    }

    // GT Aero rear carbon diffuser strakes
    if (kit === 'GT_AERO') {
      ctx.fillStyle = '#0c1018';
      ctx.fillRect(-len - 2.8, -wid * 0.82, 3.4, wid * 1.64);
      ctx.fillStyle = '#475569';
      for (const fy of [-6.0, -2.0, 2.0, 6.0]) {
        ctx.fillRect(-len - 3.4, fy - 0.45, 3.2, 0.9);
      }
    }
  }

  function drawCustomAeroOverlay(spec, roll = 0, damageState = null) {
    const build = spec && spec.customBuild;
    if (!build) return;
    const len = spec.halfLen || 22;
    const wid = spec.halfWid || 11;

    // Carbon / Vented Carbon Hood (for closed-body 4-wheel cars)
    if ((build.hood === 'CARBON' || build.hood === 'VENTED') && !spec.isBike && !spec.isF1) {
      const hx = spec.isHyper ? 10.5 : 9.6;
      const hw = Math.max(6.5, len - hx - 2.4);
      const hh = (wid - 2.8) * 2;
      ctx.save();
      ctx.fillStyle = '#141a24';
      ctx.beginPath();
      ctx.roundRect(hx, -hh * 0.5, hw, hh, 2.0);
      ctx.fill();

      // Carbon diagonal weave highlights
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let gx = hx + 1.8; gx < hx + hw - 0.5; gx += 2.6) {
        ctx.moveTo(gx, -hh * 0.45);
        ctx.lineTo(gx - 1.4, hh * 0.45);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(hx + 0.3, -hh * 0.5 + 0.3, hw - 0.6, hh - 0.6);

      if (build.hood === 'VENTED') {
        // Twin dark extractor louvre vents
        ctx.fillStyle = '#070a10';
        const vw = Math.max(3.6, hw * 0.52);
        const vx = hx + (hw - vw) * 0.5;
        ctx.fillRect(vx, -hh * 0.36, vw, 2.8);
        ctx.fillRect(vx, hh * 0.36 - 2.8, vw, 2.8);
        ctx.fillStyle = '#475569';
        for (let sx = vx + 1.1; sx < vx + vw - 0.6; sx += 1.6) {
          ctx.fillRect(sx, -hh * 0.34, 0.55, 2.4);
          ctx.fillRect(sx, hh * 0.36 - 2.6, 0.55, 2.4);
        }
      }
      ctx.restore();
    }

    // Custom Rear Wings (respects Assetto Corsa rearAero detachment!)
    if (build.wing !== 'STOCK' && (!damageState || !damageState.detached.rearAero)) {
      const wing = build.wing;
      if (spec.isBike) {
        // Compact MotoGP tail winglet for bikes
        const wSpan = wing === 'TIME_ATTACK' ? 7.6 : (wing === 'GT_CARBON' ? 6.2 : 4.6);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-19.5, -wSpan * 0.5, 2.6, wSpan);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-19.8, -wSpan * 0.5 - 0.4, 3.0, 0.8);
        ctx.fillRect(-19.8, wSpan * 0.5 - 0.4, 3.0, 0.8);
      } else if (wing === 'DUCKTAIL') {
        const halfSpan = wid + (spec.visualWidthAdd ? 0.8 : 0.0);
        ctx.fillStyle = spec.bodyColor || '#f1f5f9';
        ctx.beginPath();
        ctx.roundRect(-len - 1.2, -halfSpan + 0.8, 3.6, (halfSpan - 0.8) * 2, 1.4);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-len - 1.6, -halfSpan + 1.4, 1.4, (halfSpan - 1.4) * 2);
      } else if (wing === 'GT_CARBON') {
        const halfSpan = wid + 3.3 + (spec.visualWidthAdd ? 0.9 : 0);
        // Twin uprights
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(-len + 0.5, -5.0, 3.6, 1.3);
        ctx.fillRect(-len + 0.5, 3.7, 3.6, 1.3);
        // Wide carbon mainplane blade
        ctx.fillStyle = '#111622';
        ctx.beginPath();
        ctx.roundRect(-len - 3.0, -halfSpan, 4.6, halfSpan * 2, 1.2);
        ctx.fill();
        ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
        ctx.fillRect(-len - 1.4, -halfSpan + 1.2, 1.0, halfSpan * 2 - 2.4);
        // Endplates
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-len - 3.6, -halfSpan - 0.7, 6.0, 1.5);
        ctx.fillRect(-len - 3.6, halfSpan - 0.8, 6.0, 1.5);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-len - 3.6, -halfSpan - 0.7, 1.6, 1.5);
        ctx.fillRect(-len - 3.6, halfSpan - 0.8, 1.6, 1.5);
      } else if (wing === 'TIME_ATTACK') {
        const halfSpan = wid + 4.9 + (spec.visualWidthAdd ? 1.1 : 0);
        // Swan-neck billet struts
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(-len - 0.8, -5.4, 5.2, 1.4);
        ctx.fillRect(-len - 0.8, 4.0, 5.2, 1.4);
        // Dual-plane massive Time-Attack carbon airfoil
        ctx.fillStyle = '#0b101b';
        ctx.beginPath();
        ctx.roundRect(-len - 4.4, -halfSpan, 6.2, halfSpan * 2, 1.4);
        ctx.fill();
        // Upper flap & Gurney lip
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-len - 4.2, -halfSpan + 1.0, 2.2, halfSpan * 2 - 2.0);
        ctx.fillStyle = 'rgba(248, 250, 252, 0.28)';
        ctx.fillRect(-len - 1.2, -halfSpan + 1.0, 0.9, halfSpan * 2 - 2.0);
        // Tall sculpted aero endplates with accent trim
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-len - 5.2, -halfSpan - 0.9, 8.0, 1.9);
        ctx.fillRect(-len - 5.2, halfSpan - 1.0, 8.0, 1.9);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-len - 5.2, -halfSpan - 0.9, 2.2, 1.9);
        ctx.fillRect(-len - 5.2, halfSpan - 1.0, 2.2, 1.9);
      }
    }
  }

  function drawCarSprite(
    x, y, angle, roll, braking, ghostMode,
    rotorGlow = 0, lean = 0, wheelie = 0,
    carKeyOverride = null, headlightScale = 1, rainLevel = 0, activeTick = tickCount, damageState = null,
    customSpecOverride = null
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const spec = customSpecOverride || CAR_PRESETS[carKeyOverride || selectedCarKey] || CAR_PRESETS.AE86;
    if (ghostMode) {
      const isWR = ghostMode === 'WR';
      ctx.fillStyle = isWR ? 'rgba(250, 204, 21, 0.24)' : 'rgba(0, 240, 255, 0.22)';
      ctx.strokeStyle = isWR ? 'rgba(250, 204, 21, 0.92)' : 'rgba(0, 240, 255, 0.82)';
      ctx.lineWidth = isWR ? 2.1 : 1.8;
      if (spec.isBike) {
        ctx.beginPath(); ctx.roundRect(-19, -5.5, 38, 11, 5); ctx.fill(); ctx.stroke();
      } else if (spec.isF1) {
        ctx.beginPath(); ctx.roundRect(-25, -12, 50, 24, 5); ctx.fill(); ctx.stroke();
        ctx.strokeRect(-10, -5, 20, 10);
      } else if (spec.isHyper) {
        ctx.beginPath(); ctx.roundRect(-24.5, -12.4, 49, 24.8, 7); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(2, 0, 10, 5.5, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (spec.isGT3) {
        ctx.beginPath(); ctx.roundRect(-23.5, -12, 47, 24, 4); ctx.fill(); ctx.stroke();
        ctx.strokeRect(-11, -7.5, 19, 15);
      } else if (spec.isRally) {
        ctx.beginPath(); ctx.roundRect(-23.5, -12, 47, 24, 3); ctx.fill(); ctx.stroke();
        ctx.strokeRect(-10, -8, 17, 16);
      } else {
        ctx.beginPath(); ctx.roundRect(-22, -11, 44, 22, 4); ctx.fill(); ctx.stroke();
        ctx.strokeRect(-8, -8, 17, 16);
      }
      ctx.restore();
      return;
    }

    const low = gfxQuality === 'LOW';
    const effHeadlight = (damageState && damageState.detached.frontAero)
      ? headlightScale * (Math.floor(activeTick / 6) % 3 === 0 ? 0.45 : 0.68)
      : headlightScale;

    // 1) Underglow neon layer (beneath shadow & chassis across all 10 machines)
    if (spec.underglowRgb) {
      drawCustomUnderglow(spec, roll, low);
    }

    if (spec.isF1) {
      drawF1Sprite(spec, braking, rotorGlow, effHeadlight, activeTick, damageState);
      drawCustomAeroOverlay(spec, roll, damageState);
      if (damageState) drawSpriteDamageOverlay(spec, damageState, activeTick);
      ctx.restore();
      return;
    }
    if (spec.isBike) {
      drawMotoGPSprite(spec, lean, braking, rotorGlow, wheelie, effHeadlight);
      drawCustomAeroOverlay(spec, roll, damageState);
      if (damageState) drawSpriteDamageOverlay(spec, damageState, activeTick);
      ctx.restore();
      return;
    }

    // 2) Body kit under-layer (splitter, skirts, widebody overfenders, GT canards & diffuser)
    drawCustomBodyKit(spec, damageState);

    if (spec.isRally) {
      drawQuattroSprite(spec, roll, braking, rotorGlow, effHeadlight, damageState);
      drawCustomAeroOverlay(spec, roll, damageState);
      if (damageState) drawSpriteDamageOverlay(spec, damageState, activeTick);
      ctx.restore();
      return;
    }
    if (spec.isGT3) {
      drawGT3Sprite(spec, roll, braking, rotorGlow, effHeadlight, rainLevel, damageState);
      drawCustomAeroOverlay(spec, roll, damageState);
      if (damageState) drawSpriteDamageOverlay(spec, damageState, activeTick);
      ctx.restore();
      return;
    }
    if (spec.isHyper) {
      drawHypercarSprite(spec, roll, braking, rotorGlow, effHeadlight, rainLevel, damageState);
      drawCustomAeroOverlay(spec, roll, damageState);
      if (damageState) drawSpriteDamageOverlay(spec, damageState, activeTick);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const wetMix = Math.max(0, Math.min(1, rainLevel));
    const beamR = Math.round(255 - 35 * wetMix);
    const beamG = 244;
    const beamB = Math.round(210 + 45 * wetMix);
    const beamAlpha = Math.min(0.48, (0.30 + 0.06 * wetMix) * effHeadlight);
    if (low) {
      ctx.fillStyle = `rgba(${beamR}, ${beamG}, ${beamB}, ${(beamAlpha * 0.38).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(20, -8); ctx.lineTo(250, -56); ctx.lineTo(250, 56); ctx.lineTo(20, 8); ctx.closePath(); ctx.fill();
    } else {
      const beamGrad = ctx.createLinearGradient(18, 0, 260, 0);
      beamGrad.addColorStop(0, `rgba(${beamR}, ${beamG}, ${beamB}, ${beamAlpha.toFixed(3)})`);
      beamGrad.addColorStop(1, `rgba(${beamR}, ${beamG}, ${beamB}, 0)`);
      ctx.fillStyle = beamGrad;
      for (const yOff of [-7, 7]) {
        ctx.beginPath(); ctx.moveTo(20, yOff); ctx.lineTo(260, yOff - 46); ctx.lineTo(260, yOff + 46); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath(); ctx.roundRect(-23, -12 + roll * 2, 46, 24, 5); ctx.fill();

    if (rotorGlow > 0.06) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 72, 24, ${rotorGlow * 0.75})`;
      for (const [wx, wy] of [[12, -11], [12, 11], [-13, -11], [-13, 11]]) {
        ctx.beginPath(); ctx.arc(wx, wy, 3.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    ctx.fillStyle = spec.trimColor;
    ctx.beginPath(); ctx.roundRect(-22, -11, 44, 22, 3.5); ctx.fill();
    ctx.fillStyle = spec.bodyColor;
    ctx.fillRect(-18, -10.2, 36, 20.4);

    if (spec.stripe) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(-18, -10.6, 36, 1.8); ctx.fillRect(-18, 8.8, 36, 1.8);
    }

    ctx.fillStyle = '#fff5cc';
    ctx.fillRect(18, -9.2, 3.5, 4.5); ctx.fillRect(18, 4.7, 3.5, 4.5);

    const rShift = roll * 2.3;
    ctx.fillStyle = '#0d1320';
    ctx.beginPath(); ctx.roundRect(-14, -8.4 + rShift * 0.6, 24, 16.8, 2); ctx.fill();
    ctx.fillStyle = spec.roofColor;
    ctx.fillRect(-10, -6.8 + rShift, 13, 13.6);
    ctx.strokeStyle = 'rgba(20, 26, 38, 0.35)'; ctx.lineWidth = 1;
    ctx.strokeRect(10, -7.2, 8, 14.4);

    const hasCustomWing = Boolean(spec.customBuild && spec.customBuild.wing !== 'STOCK');
    if (spec.wing && !hasCustomWing && (!damageState || !damageState.detached.rearAero)) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(-21.5, -10.4, 3.5, 20.8);
    }

    ctx.fillStyle = braking ? '#ff1e42' : '#8f1628';
    ctx.fillRect(-22.2, -9.5, 2.5, 5.5); ctx.fillRect(-22.2, 4.0, 2.5, 5.5);

    if (braking && !low) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const brkGrad = ctx.createRadialGradient(-23, 0, 2, -26, 0, 30);
      brkGrad.addColorStop(0, 'rgba(255, 30, 66, 0.65)'); brkGrad.addColorStop(1, 'rgba(255, 30, 66, 0)');
      ctx.fillStyle = brkGrad; ctx.beginPath(); ctx.arc(-23, 0, 30, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 3) Carbon/Vented hood + Custom Rear Wing overlay
    drawCustomAeroOverlay(spec, roll, damageState);

    if (damageState) drawSpriteDamageOverlay(spec, damageState, activeTick);
    ctx.restore();
  }

  function drawGhostRun({ frames, stride, tickVal, subAlpha, started, modeTag, label, carKeyVal }) {
    if (!frames || frames.length === 0) return;
    const isWR = modeTag === 'WR';
    const gFloat = (tickVal + subAlpha) / Math.max(1, stride);
    const gIdx = Math.min(frames.length - 1, Math.floor(gFloat));
    const gNext = Math.min(frames.length - 1, gIdx + 1);
    const gSub = gFloat - Math.floor(gFloat);

    const trailStart = Math.max(0, gIdx - 26);
    if (gIdx > trailStart) {
      ctx.strokeStyle = isWR ? 'rgba(250, 204, 21, 0.42)' : 'rgba(0, 240, 255, 0.35)';
      ctx.lineWidth = isWR ? 3.4 : 2.8;
      ctx.beginPath();
      for (let k = trailStart; k <= gIdx; k++) {
        if (k === trailStart) ctx.moveTo(frames[k][0], frames[k][1]);
        else ctx.lineTo(frames[k][0], frames[k][1]);
      }
      ctx.stroke();
    }

    const f0 = frames[gIdx], f1 = frames[gNext];
    const gx = started ? f0[0] + (f1[0] - f0[0]) * gSub : f0[0];
    const gy = started ? f0[1] + (f1[1] - f0[1]) * gSub : f0[1];
    const gAng = started ? lerpAngle(f0[2], f1[2], gSub) : f0[2];

    drawCarSprite(gx, gy, gAng, 0, false, modeTag, 0, 0, 0, carKeyVal, 1, 0, tickVal);

    if (label) {
      ctx.save();
      ctx.font = '700 11px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const padX = 6;
      const textW = ctx.measureText(label).width;
      const boxW = textW + padX * 2;
      const boxY = gy - 34;
      ctx.fillStyle = isWR ? 'rgba(28, 22, 6, 0.82)' : 'rgba(6, 22, 30, 0.78)';
      ctx.strokeStyle = isWR ? 'rgba(250, 204, 21, 0.72)' : 'rgba(0, 240, 255, 0.60)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(gx - boxW * 0.5, boxY, boxW, 15, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isWR ? '#fde047' : '#67e8f9';
      ctx.fillText(label, gx, boxY + 13);
      ctx.restore();
    }
  }

  function renderWorld(alpha, replayOverride = null) {
    const w = viewW, h = viewH;
    const isLowGfx = gfxQuality === 'LOW';
    const isReplay = Boolean(replayOverride);
    const mode = isReplay ? replayOverride.mode : gameMode;
    const course = isReplay ? getCourse(replayOverride.courseKey) : activeCourse;
    const carKeyVal = isReplay ? replayOverride.carKey : selectedCarKey;
    const nodes = isReplay ? replayOverride.nodes : activeNodes;

    const rFrame = isReplay ? replayOverride.frame : null;
    const atmo = isReplay
      ? getActiveAtmosphere(mode, rFrame.sectorProgress, replayOverride.weather === 'RAIN')
      : getActiveAtmosphere();
    const rainLevel = atmo.rainIntensity;
    const wetLevel = Number.isFinite(atmo.surfaceWetness)
      ? atmo.surfaceWetness
      : Math.max(0, Math.min(1, (1 - atmo.gripFactor) / 0.22));

    ctx.fillStyle = atmo.skyColor;
    ctx.fillRect(0, 0, w, h);

    const interpX = isReplay ? rFrame.x : (car.prevX + (car.x - car.prevX) * alpha);
    const interpY = isReplay ? rFrame.y : (car.prevY + (car.y - car.prevY) * alpha);
    const interpAngle = isReplay ? rFrame.angle : lerpAngle(car.prevAngle, car.angle, alpha);
    const interpRoll = isReplay ? rFrame.roll : (car.prevBodyRoll + (car.bodyRoll - car.prevBodyRoll) * alpha);
    const interpLean = isReplay ? rFrame.lean : (car.prevLean + (car.leanAngle - car.prevLean) * alpha);
    const interpWheelie = isReplay ? rFrame.wheelie : (car.prevWheelie + (car.wheelie - car.prevWheelie) * alpha);
    const isBrakingNow = isReplay ? rFrame.braking : car.braking;
    const rotorNow = isReplay ? rFrame.rotorGlow : car.rotorGlow;
    const refIdx = Math.max(0, Math.min(nodes.length - 1, isReplay ? rFrame.nodeIdx : car.nearestArrayIdx));
    const refTick = isReplay ? rFrame.tickCount : tickCount;

    const interpCamX = isReplay ? replayOverride.camX : (cam.prevX + (cam.x - cam.prevX) * alpha);
    const interpCamY = isReplay ? replayOverride.camY : (cam.prevY + (cam.y - cam.prevY) * alpha);
    const interpZoom = isReplay ? replayOverride.zoom : (cam.prevZoom + (cam.zoom - cam.prevZoom) * alpha);

    const shakeX = (!isReplay && cam.shake > 0) ? (Math.random() - 0.5) * cam.shake : 0;
    const shakeY = (!isReplay && cam.shake > 0) ? (Math.random() - 0.5) * cam.shake : 0;

    ctx.save();
    ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
    ctx.scale(interpZoom, interpZoom);
    ctx.translate(-interpCamX, -interpCamY);

    const iStart = Math.max(0, refIdx - 95);
    const iEnd = Math.min(nodes.length - 1, refIdx + 165);
    const isGPCourse = isTimedMode(mode) && course.category === 'GP';
    const hasGutters = mode === MODE_UNLIM || course.hasGutters;
    const overheadGantries = [];

    if (iEnd > iStart + 1) {
      // Shoulder
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i], px = n.x - n.nx * (n.halfWidth + 24), py = n.y - n.ny * (n.halfWidth + 24);
        if (i === iStart) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      for (let i = iEnd; i >= iStart; i--) {
        const n = nodes[i]; ctx.lineTo(n.x + n.nx * (n.halfWidth + 24), n.y + n.ny * (n.halfWidth + 24));
      }
      ctx.closePath();
      if (isGPCourse) {
        const sr = Math.round(15 - 5 * wetLevel);
        const sg = Math.round(27 - 7 * wetLevel);
        const sb = Math.round(21 - 5 * wetLevel);
        ctx.fillStyle = `rgb(${sr}, ${sg}, ${sb})`;
      } else {
        ctx.fillStyle = atmo.shoulderColor;
      }
      ctx.fill();

      // Asphalt
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i], px = n.x - n.nx * n.halfWidth, py = n.y - n.ny * n.halfWidth;
        if (i === iStart) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      for (let i = iEnd; i >= iStart; i--) {
        const n = nodes[i]; ctx.lineTo(n.x + n.nx * n.halfWidth, n.y + n.ny * n.halfWidth);
      }
      ctx.closePath();
      ctx.fillStyle = atmo.asphaltColor;
      ctx.fill();
      if (wetLevel > 0.02) {
        ctx.fillStyle = `rgba(95, 148, 205, ${(wetLevel * 0.055).toFixed(3)})`;
        ctx.fill();
      }

      // Centerline or FIA White Track Limits
      if (isGPCourse) {
        ctx.strokeStyle = 'rgba(230, 238, 250, 0.45)';
        ctx.lineWidth = 2.2;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          for (let i = iStart; i <= iEnd; i++) {
            const n = nodes[i], lx = n.x + n.nx * side * (n.halfWidth - 6), ly = n.y + n.ny * side * (n.halfWidth - 6);
            if (i === iStart) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
          }
          ctx.stroke();
        }
      } else {
        const lineG = Math.round(158 + 7 * wetLevel);
        const lineB = Math.round(42 + 10 * wetLevel);
        const lineA = (0.52 - 0.10 * wetLevel).toFixed(3);
        ctx.strokeStyle = `rgba(225, ${lineG}, ${lineB}, ${lineA})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = iStart; i < iEnd; i++) {
          if (Math.floor(nodes[i].id / 2) % 2 === 0) { ctx.moveTo(nodes[i].x, nodes[i].y); ctx.lineTo(nodes[i + 1].x, nodes[i + 1].y); }
        }
        ctx.stroke();
      }

      // Gutters & Apex Kerbs (batched by style for minimal Canvas2D draw calls)
      if (hasGutters) {
        ctx.lineWidth = 14; ctx.strokeStyle = '#090d14';
        ctx.beginPath();
        for (let i = iStart; i < iEnd; i++) {
          const n0 = nodes[i], n1 = nodes[i + 1];
          if (Math.abs(n0.kappa) <= GUTTER_KAPPA_MIN) continue;
          const s = n0.kappa > 0 ? 1 : -1;
          ctx.moveTo(n0.x + n0.nx * s * (n0.halfWidth - 11), n0.y + n0.ny * s * (n0.halfWidth - 11));
          ctx.lineTo(n1.x + n1.nx * s * (n1.halfWidth - 11), n1.y + n1.ny * s * (n1.halfWidth - 11));
        }
        ctx.stroke();

        ctx.lineWidth = 2;
        for (let parity = 0; parity < 2; parity++) {
          ctx.strokeStyle = parity === 0 ? 'rgba(0, 240, 255, 0.36)' : 'rgba(130, 155, 185, 0.25)';
          ctx.beginPath();
          for (let i = iStart; i < iEnd; i++) {
            const n0 = nodes[i], n1 = nodes[i + 1];
            if (Math.abs(n0.kappa) <= GUTTER_KAPPA_MIN || (n0.id % 2) !== parity) continue;
            const s = n0.kappa > 0 ? 1 : -1;
            ctx.moveTo(n0.x + n0.nx * s * (n0.halfWidth - 18), n0.y + n0.ny * s * (n0.halfWidth - 18));
            ctx.lineTo(n1.x + n1.nx * s * (n1.halfWidth - 18), n1.y + n1.ny * s * (n1.halfWidth - 18));
          }
          ctx.stroke();
        }
      }

      ctx.lineWidth = isGPCourse ? 8 : 6;
      for (let parity = 0; parity < 2; parity++) {
        ctx.strokeStyle = parity === 0 ? '#e03838' : '#e8eef7';
        ctx.beginPath();
        for (let i = iStart; i < iEnd; i++) {
          const n0 = nodes[i], n1 = nodes[i + 1];
          if (Math.abs(n0.kappa) <= 0.0012 || (n0.id % 2) !== parity) continue;
          const s = n0.kappa > 0 ? 1 : -1;
          ctx.moveTo(n0.x + n0.nx * s * (n0.halfWidth - 4), n0.y + n0.ny * s * (n0.halfWidth - 4));
          ctx.lineTo(n1.x + n1.nx * s * (n1.halfWidth - 4), n1.y + n1.ny * s * (n1.halfWidth - 4));
        }
        ctx.stroke();
      }

      if (isGPCourse) {
        ctx.lineWidth = 7;
        for (let parity = 0; parity < 2; parity++) {
          ctx.strokeStyle = parity === 0 ? '#e8eef7' : '#e03838';
          ctx.beginPath();
          for (let i = iStart; i < iEnd; i++) {
            const n0 = nodes[i], n1 = nodes[i + 1];
            if (Math.abs(n0.kappa) <= 0.0018 || (n0.id % 2) !== parity) continue;
            const s = n0.kappa > 0 ? -1 : 1;
            ctx.moveTo(n0.x + n0.nx * s * (n0.halfWidth - 3.5), n0.y + n0.ny * s * (n0.halfWidth - 3.5));
            ctx.lineTo(n1.x + n1.nx * s * (n1.halfWidth - 3.5), n1.y + n1.ny * s * (n1.halfWidth - 3.5));
          }
          ctx.stroke();
        }
      }

      // Gate Paint & Barricades
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        if (!n.marker) continue;
        if (n.marker === 'START_BARRICADE' || n.marker === 'END_BARRICADE') drawRoadBarricade(n);
        else if (n.marker === 'START_GANTRY') { drawGateRoadPaint(n, false); overheadGantries.push({ node: n, isFinish: false }); }
        else if (n.marker === 'FINISH_GANTRY') { drawGateRoadPaint(n, true); overheadGantries.push({ node: n, isFinish: true }); }
      }

      // Tire Skid Marks (alpha-bucketed into 3 batched strokes for high FPS)
      if (!isReplay && skidMarks.length > 0) {
        const cap = getMaxSkids();
        const skidCount = skidMarks.length;
        const isRingFull = skidCount >= cap;
        const cullX = (w * 0.5) / interpZoom + 180;
        const cullY = (h * 0.5) / interpZoom + 180;
        ctx.strokeStyle = '#090b10';
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        const bandAlphas = [0.22, 0.44, 0.68];
        for (let b = 0; b < 3; b++) {
          ctx.globalAlpha = bandAlphas[b];
          ctx.beginPath();
          let drawn = false;
          for (let i = 0; i < skidCount; i++) {
            const s = skidMarks[i];
            if (Math.abs(s.x1 - interpCamX) > cullX || Math.abs(s.y1 - interpCamY) > cullY) continue;
            const fade = isRingFull ? Math.min(1, (((i - skidWriteIdx + cap) % cap) / cap) * 4.0) : 1;
            const a = s.alpha * fade;
            const bucket = a < 0.28 ? 0 : (a < 0.50 ? 1 : 2);
            if (bucket !== b) continue;
            ctx.moveTo(s.x1, s.y1);
            ctx.lineTo(s.x2, s.y2);
            drawn = true;
          }
          if (drawn) ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Guardrails (posts batched by color to avoid per-post state thrashing)
      for (const side of [-1, 1]) {
        ctx.strokeStyle = 'rgba(145, 165, 192, 0.78)'; ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let i = iStart; i <= iEnd; i++) {
          const n = nodes[i], gx = n.x + n.nx * side * (n.halfWidth + 2), gy = n.y + n.ny * side * (n.halfWidth + 2);
          if (i === iStart) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
        }
        ctx.stroke();

        ctx.fillStyle = '#3d4a5c';
        for (let i = iStart; i <= iEnd; i += 2) {
          const n = nodes[i];
          if (Math.abs(n.kappa) > 0.0020 && Math.sign(n.kappa) !== side) continue;
          const px = n.x + n.nx * side * (n.halfWidth + 4.5), py = n.y + n.ny * side * (n.halfWidth + 4.5);
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }

        ctx.fillStyle = '#ff7b29';
        for (let i = iStart; i <= iEnd; i += 2) {
          const n = nodes[i];
          if (!(Math.abs(n.kappa) > 0.0020 && Math.sign(n.kappa) !== side)) continue;
          const px = n.x + n.nx * side * (n.halfWidth + 4.5), py = n.y + n.ny * side * (n.halfWidth + 4.5);
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }
      }

      // Trees (batched outer & inner foliage with camera culling)
      const treeCullX = (w * 0.5) / interpZoom + 140;
      const treeCullY = (h * 0.5) / interpZoom + 140;
      ctx.fillStyle = '#0b161c';
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        if (n.treeL > 0) {
          const tx = n.x - n.nx * n.treeL, ty = n.y - n.ny * n.treeL;
          if (Math.abs(tx - interpCamX) <= treeCullX && Math.abs(ty - interpCamY) <= treeCullY) {
            const r = 22 * n.treeScale;
            ctx.moveTo(tx + r, ty); ctx.arc(tx, ty, r, 0, Math.PI * 2);
          }
        }
        if (n.treeR > 0) {
          const tx = n.x + n.nx * n.treeR, ty = n.y + n.ny * n.treeR;
          if (Math.abs(tx - interpCamX) <= treeCullX && Math.abs(ty - interpCamY) <= treeCullY) {
            const r = 22 * n.treeScale;
            ctx.moveTo(tx + r, ty); ctx.arc(tx, ty, r, 0, Math.PI * 2);
          }
        }
      }
      ctx.fill();

      ctx.fillStyle = '#12242c';
      ctx.beginPath();
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        if (n.treeL > 0) {
          const tx = n.x - n.nx * n.treeL - 3, ty = n.y - n.ny * n.treeL - 3;
          if (Math.abs(tx - interpCamX) <= treeCullX && Math.abs(ty - interpCamY) <= treeCullY) {
            const r = 22 * n.treeScale * 0.58;
            ctx.moveTo(tx + r, ty); ctx.arc(tx, ty, r, 0, Math.PI * 2);
          }
        }
        if (n.treeR > 0) {
          const tx = n.x + n.nx * n.treeR - 3, ty = n.y + n.ny * n.treeR - 3;
          if (Math.abs(tx - interpCamX) <= treeCullX && Math.abs(ty - interpCamY) <= treeCullY) {
            const r = 22 * n.treeScale * 0.58;
            ctx.moveTo(tx + r, ty); ctx.arc(tx, ty, r, 0, Math.PI * 2);
          }
        }
      }
      ctx.fill();
    }

    // Dual Ghost Cars (Cyan PB Ghost + Gold #1 WR Ghost with independent toggles)
    if (isTimedMode(mode)) {
      const activeRec = isReplay ? null : getActiveCourseRecord();
      const pbFrames = isReplay ? replayOverride.pbGhost : (activeRec ? activeRec.ghost : null);
      const wrObj = isReplay ? replayOverride.wrGhost : (activeRec ? activeRec.wrGhost : null);
      const gStarted = isReplay ? true : runStarted;
      const gAlpha = isReplay ? 0 : ((overlayOpen || runFinished || !runStarted) ? 0 : alpha);

      if (ghostPrefs.pb && pbFrames && pbFrames.length > 0) {
        drawGhostRun({
          frames: pbFrames,
          stride: GHOST_STRIDE,
          tickVal: refTick,
          subAlpha: gAlpha,
          started: gStarted,
          modeTag: 'PB',
          label: 'PB',
          carKeyVal
        });
      }
      if (ghostPrefs.wr && wrObj && wrObj.frames && wrObj.frames.length > 0) {
        drawGhostRun({
          frames: wrObj.frames,
          stride: wrObj.stride || GHOST_STRIDE,
          tickVal: refTick,
          subAlpha: gAlpha,
          started: gStarted,
          modeTag: 'WR',
          label: `#1 ${wrObj.driverName || 'WR'}`,
          carKeyVal
        });
      }
    }

    if (!isReplay) {
      // Smoke / Wet Spray / Radiator Steam / Engine Smoke
      for (const p of smokeParticles) {
        const t = Math.max(0, p.life / p.maxLife);
        if (p.tint === 'steam') {
          ctx.fillStyle = `rgba(232, 244, 255, ${(p.alpha * t * 1.15).toFixed(3)})`;
        } else if (p.tint === 'fireSmoke') {
          ctx.fillStyle = `rgba(24, 26, 32, ${(p.alpha * t * 1.25).toFixed(3)})`;
        } else if (p.tint === 'engine') {
          ctx.fillStyle = `rgba(74, 82, 96, ${(p.alpha * t * 1.25).toFixed(3)})`;
        } else {
          const wMix = typeof p.wet === 'number' ? p.wet : (p.wet ? 1 : 0);
          const pr = Math.round(215 - 45 * wMix);
          const pg = Math.round(226 - 16 * wMix);
          const pb = Math.round(240 + 5 * wMix);
          const pa = p.alpha * t * (1 - 0.15 * wMix);
          ctx.fillStyle = `rgba(${pr}, ${pg}, ${pb}, ${pa.toFixed(3)})`;
        }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }

      // Detached bodywork & carbon aero debris shards on track
      for (const d of debrisParticles) {
        const t = Math.min(1, Math.max(0, d.life / Math.min(0.6, d.maxLife)));
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.rot);
        ctx.globalAlpha = t;
        ctx.fillStyle = d.color;
        ctx.fillRect(-d.w * 0.5, -d.h * 0.5, d.w, d.h);
        ctx.restore();
      }

      // Brake & Taillight Trails (skipped in Low GFX)
      if (!isLowGfx) {
        drawGlowingTailRibbon(tailTrailL);
        drawGlowingTailRibbon(tailTrailR);
        drawGlowingTailRibbon(tailTrailC);
      }

      // Exhaust Backfire (under/behind car)
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const p of flameParticles) {
        if (p.aboveCar) continue;
        const t = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.blueCore ? `rgba(120, 220, 255, ${t * 0.9})` : `rgba(255, 130, 30, ${t * 0.9})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // AI Touge Rival Vehicle (with real OBB hitbox + floating callsign tag)
    let rivalScreenInfo = null;
    if (mode === MODE_BATTLE && rivalState && !isReplay) {
      const rAlpha = (overlayOpen || runFinished || runCrashed || !runStarted) ? 0 : alpha;
      const rX = rivalState.prevX + (rivalState.x - rivalState.prevX) * rAlpha;
      const rY = rivalState.prevY + (rivalState.y - rivalState.prevY) * rAlpha;
      const rAng = lerpAngle(rivalState.prevAngle, rivalState.angle, rAlpha);
      const rRoll = rivalState.prevBodyRoll + (rivalState.bodyRoll - rivalState.prevBodyRoll) * rAlpha;
      const rLean = rivalState.prevLean + (rivalState.leanAngle - rivalState.prevLean) * rAlpha;
      const rWheelie = rivalState.prevWheelie + (rivalState.wheelie - rivalState.prevWheelie) * rAlpha;
      drawCarSprite(
        rX, rY, rAng, rRoll, rivalState.braking, false,
        rivalState.rotorGlow, rLean, rWheelie, rivalState.carKey,
        atmo.headlightIntensity, rainLevel, refTick, null
      );

      // Subtle floating callsign tag above the rival vehicle
      const rSpec = CAR_PRESETS[rivalState.carKey] || CAR_PRESETS.RX7;
      ctx.save();
      ctx.translate(rX, rY - 26);
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tagTxt = `${rivalState.name} · ${rSpec.short}`;
      const tagW = ctx.measureText(tagTxt).width + 10;
      ctx.fillStyle = 'rgba(11, 15, 23, 0.82)';
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-tagW * 0.5, -9, tagW, 18, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.fillText(tagTxt, 0, 0.5);
      ctx.restore();

      rivalScreenInfo = {
        sx: w * 0.5 + (rX - interpCamX) * interpZoom,
        sy: h * 0.5 + (rY - interpCamY) * interpZoom,
        gapM: Math.round((car.s - rivalState.s) / 14),
        name: rivalState.name
      };
    }

    // Player Car (with custom visual mods, live aero/fender/wheel damage & fire glow)
    drawCarSprite(
      interpX, interpY, interpAngle, interpRoll, isBrakingNow, false,
      rotorNow, interpLean, interpWheelie, carKeyVal, atmo.headlightIntensity, rainLevel, refTick,
      (!isReplay && damageEnabled) ? carStatus : null,
      isReplay ? null : getActiveCarSpec(carKeyVal, true)
    );

    // Engine Fire Flames rising above the car chassis
    if (!isReplay && flameParticles.length > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const p of flameParticles) {
        if (!p.aboveCar) continue;
        const t = Math.max(0, p.life / p.maxLife);
        if (p.fireTone === 'core') {
          ctx.fillStyle = `rgba(254, 240, 138, ${(t * 0.95).toFixed(3)})`;
        } else if (p.fireTone === 'mid') {
          ctx.fillStyle = `rgba(251, 146, 60, ${(t * 0.90).toFixed(3)})`;
        } else {
          ctx.fillStyle = `rgba(239, 68, 68, ${(t * 0.85).toFixed(3)})`;
        }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Overhead Gantries
    for (const g of overheadGantries) drawOverheadGantry(g.node, g.isFinish, course, mode);

    if (!isReplay) {
      // Sparks & Embers
      ctx.lineWidth = 2;
      for (const p of sparkParticles) {
        const t = Math.max(0, p.life / p.maxLife);
        ctx.strokeStyle = t > 0.5 ? '#fff7cc' : '#ff8c24';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
      }
    }

    // Streetlamps (pre-baked offscreen glow sprites smoothly crossfaded with wetLevel)
    if (atmo.lampIntensity > 0.05) {
      const lampCullX = (w * 0.5) / interpZoom + 240;
      const lampCullY = (h * 0.5) / interpZoom + 240;
      const dryLamp = isGPCourse ? LAMP_SPRITES.gpDry : LAMP_SPRITES.tougeDry;
      const wetLamp = isGPCourse ? LAMP_SPRITES.gpWet : LAMP_SPRITES.tougeWet;
      const radius = 175 + 30 * wetLevel;
      const diam = radius * 2;
      const baseAlpha = Math.min(1, atmo.lampIntensity);
      const bulbColor = isGPCourse ? '#e6f4ff' : '#ffd28a';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = iStart; i <= iEnd; i++) {
        const n = nodes[i];
        if (!n.hasLamp) continue;
        const side = n.kappa >= 0 ? -1 : 1;
        const poolX = n.x + n.nx * side * (n.halfWidth * 0.25), poolY = n.y + n.ny * side * (n.halfWidth * 0.25);
        if (Math.abs(poolX - interpCamX) > lampCullX || Math.abs(poolY - interpCamY) > lampCullY) continue;
        const poleX = n.x + n.nx * side * (n.halfWidth + 10), poleY = n.y + n.ny * side * (n.halfWidth + 10);
        if (!isLowGfx) {
          if (wetLevel < 0.96) {
            ctx.globalAlpha = baseAlpha * (1 - wetLevel);
            ctx.drawImage(dryLamp, poolX - radius, poolY - radius, diam, diam);
          }
          if (wetLevel > 0.04) {
            ctx.globalAlpha = baseAlpha * wetLevel;
            ctx.drawImage(wetLamp, poolX - radius, poolY - radius, diam, diam);
          }
        } else {
          ctx.globalAlpha = baseAlpha;
          ctx.drawImage(wetLevel > 0.5 ? wetLamp : dryLamp, poolX - radius * 0.72, poolY - radius * 0.72, diam * 0.72, diam * 0.72);
        }
        ctx.globalAlpha = baseAlpha;
        ctx.fillStyle = bulbColor;
        ctx.beginPath(); ctx.arc(poleX, poleY, 4.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    if (!isReplay) {
      // Popups
      ctx.font = 'italic 800 17px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      for (const p of floatingPopups) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, p.y);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Dynamic Time-of-Day Ambient Wash (Dusk / Dawn / Rain / Fog in Unlimited Shuffle)
    if (atmo.ambientWashColor && !atmo.ambientWashColor.endsWith(', 0)')) {
      ctx.save();
      ctx.fillStyle = atmo.ambientWashColor;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Dynamic Mountain Fog Veil (headlight-piercing radial aperture around the car)
    if (atmo.fogDensity > 0.04) {
      const carScreenX = w * 0.5 + (interpX - interpCamX) * interpZoom + Math.cos(interpAngle) * 52 * interpZoom;
      const carScreenY = h * 0.5 + (interpY - interpCamY) * interpZoom + Math.sin(interpAngle) * 52 * interpZoom;
      const [fr, fg, fb] = atmo.fogRgb || [172, 194, 214];
      const innerR = Math.max(85, 145 * interpZoom);
      const outerR = Math.max(w, h) * 0.62;
      const fogGrad = ctx.createRadialGradient(carScreenX, carScreenY, innerR, carScreenX, carScreenY, outerR);
      fogGrad.addColorStop(0, `rgba(${fr}, ${fg}, ${fb}, 0)`);
      fogGrad.addColorStop(0.45, `rgba(${fr}, ${fg}, ${fb}, ${(atmo.fogDensity * 0.36).toFixed(3)})`);
      fogGrad.addColorStop(1, `rgba(${fr}, ${fg}, ${fb}, ${(atmo.fogDensity * 0.80).toFixed(3)})`);
      ctx.save();
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Rain Overlay (progressive drizzle -> downpour scaling with no sudden pop-in)
    if (rainLevel > 0.005) {
      const clampedRain = Math.min(1, rainLevel);
      const baseDrops = isLowGfx ? Math.floor(rainDrops.length * 0.5) : rainDrops.length;
      const dropLimit = Math.round(baseDrops * Math.pow(clampedRain, 1.45));
      if (dropLimit > 0) {
        const lenScale = 0.45 + 0.55 * clampedRain;
        const rainAlpha = 0.25 * Math.pow(clampedRain, 0.85);
        ctx.save();
        ctx.strokeStyle = `rgba(185, 220, 255, ${rainAlpha.toFixed(3)})`;
        ctx.lineWidth = 0.85 + 0.4 * clampedRain;
        ctx.beginPath();
        for (let i = 0; i < dropLimit; i++) {
          const r = rainDrops[i];
          const segLen = r.len * lenScale;
          ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - segLen * 0.24, r.y + segLen);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Off-screen Rival Directional Indicator (Rival Battle only)
    if (rivalScreenInfo && !overlayOpen && !runFinished && !runCrashed) {
      const pad = 42;
      const offScreen = rivalScreenInfo.sx < pad || rivalScreenInfo.sx > w - pad
        || rivalScreenInfo.sy < pad || rivalScreenInfo.sy > h - pad;
      if (offScreen) {
        const cx = w * 0.5, cy = h * 0.5;
        const dx = rivalScreenInfo.sx - cx, dy = rivalScreenInfo.sy - cy;
        const ang = Math.atan2(dy, dx);
        const rx = Math.max(1, w * 0.5 - 52);
        const ry = Math.max(1, h * 0.5 - 88);
        const t = 1 / Math.max(Math.abs(Math.cos(ang)) / rx, Math.abs(Math.sin(ang)) / ry, 0.0001);
        const ix = cx + Math.cos(ang) * t;
        const iy = cy + Math.sin(ang) * t;
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(ang);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-6, -6);
        ctx.lineTo(-4, 0);
        ctx.lineTo(-6, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const distTxt = `${rivalScreenInfo.name} ${Math.abs(rivalScreenInfo.gapM)}m`;
        const lx = Math.max(58, Math.min(w - 58, ix - Math.cos(ang) * 26));
        const ly = Math.max(82, Math.min(h - 92, iy - Math.sin(ang) * 20));
        const lw = ctx.measureText(distTxt).width + 10;
        ctx.fillStyle = 'rgba(19, 26, 38, 0.88)';
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(lx - lw * 0.5, ly - 8.5, lw, 17, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fca5a5';
        ctx.fillText(distTxt, lx, ly + 0.5);
        ctx.restore();
      }
    }
  }

  function renderMinimap() {
    const mw = miniCanvas.width, mh = miniCanvas.height;
    miniCtx.clearRect(0, 0, mw, mh);

    if (isTimedMode()) {
      const b = activeCourse.bounds, pad = 14;
      const spanX = Math.max(1, b.maxX - b.minX), spanY = Math.max(1, b.maxY - b.minY);
      const scale = Math.min((mw - pad * 2) / spanX, (mh - pad * 2) / spanY);
      const offX = (mw - spanX * scale) * 0.5 - b.minX * scale;
      const offY = (mh - spanY * scale) * 0.5 - b.minY * scale;

      miniCtx.strokeStyle = 'rgba(160, 180, 210, 0.45)'; miniCtx.lineWidth = 2.4;
      miniCtx.beginPath();
      const step = activeCourse.nodes.length > 600 ? 3 : 2;
      for (let i = 0; i < activeCourse.nodes.length; i += step) {
        const n = activeCourse.nodes[i], x = n.x * scale + offX, y = n.y * scale + offY;
        if (i === 0) miniCtx.moveTo(x, y); else miniCtx.lineTo(x, y);
      }
      miniCtx.stroke();

      const fn = activeCourse.nodes[activeCourse.finishNodeIdx];
      miniCtx.fillStyle = '#fff';
      miniCtx.fillRect(fn.x * scale + offX - 3, fn.y * scale + offY - 3, 6, 6);

      const rec = getActiveCourseRecord();
      if (ghostPrefs.pb && rec.ghost && rec.ghost.length > 0) {
        const gf = rec.ghost[Math.min(rec.ghost.length - 1, Math.floor(tickCount / GHOST_STRIDE))];
        miniCtx.fillStyle = '#00f0ff';
        miniCtx.beginPath(); miniCtx.arc(gf[0] * scale + offX, gf[1] * scale + offY, 3.2, 0, Math.PI * 2); miniCtx.fill();
      }
      if (ghostPrefs.wr && rec.wrGhost && rec.wrGhost.frames && rec.wrGhost.frames.length > 0) {
        const wFrames = rec.wrGhost.frames;
        const wf = wFrames[Math.min(wFrames.length - 1, Math.floor(tickCount / Math.max(1, rec.wrGhost.stride || GHOST_STRIDE)))];
        miniCtx.fillStyle = '#facc15';
        miniCtx.beginPath(); miniCtx.arc(wf[0] * scale + offX, wf[1] * scale + offY, 3.6, 0, Math.PI * 2); miniCtx.fill();
      }

      const dotColor = selectedCarKey === 'F1' ? '#ff2e55' : (selectedCarKey === 'ZXRR' ? '#39e75f' : (selectedCarKey === 'QUATTRO' ? '#facc15' : '#ff9e2c'));
      miniCtx.fillStyle = dotColor;
      miniCtx.beginPath(); miniCtx.arc(car.x * scale + offX, car.y * scale + offY, 4, 0, Math.PI * 2); miniCtx.fill();
    } else {
      const radarScale = 0.021;
      miniCtx.save();
      miniCtx.translate(mw * 0.5, mh * 0.80);
      miniCtx.rotate(-cam.radarAngle - Math.PI * 0.5);
      const startI = Math.max(0, car.nearestArrayIdx - 18);
      const endI = Math.min(activeNodes.length - 1, car.nearestArrayIdx + 280);
      miniCtx.lineWidth = 3.2;
      for (let i = startI; i < endI; i += 2) {
        const n0 = activeNodes[i], n1 = activeNodes[Math.min(endI, i + 2)];
        const sharp = Math.abs(n0.kappa);
        miniCtx.strokeStyle = sharp > 0.0036 ? '#ff2e55' : (sharp > 0.0017 ? '#ff9e2c' : 'rgba(190, 215, 245, 0.65)');
        miniCtx.beginPath();
        miniCtx.moveTo((n0.x - car.x) * radarScale, (n0.y - car.y) * radarScale);
        miniCtx.lineTo((n1.x - car.x) * radarScale, (n1.y - car.y) * radarScale);
        miniCtx.stroke();
      }
      const unlimDotColor = selectedCarKey === 'F1' ? '#ff2e55' : (selectedCarKey === 'ZXRR' ? '#39e75f' : (selectedCarKey === 'QUATTRO' ? '#facc15' : '#00f0ff'));
      if (gameMode === MODE_BATTLE && rivalState) {
        if (activeCourse.finishNodeIdx >= startI && activeCourse.finishNodeIdx <= endI) {
          const fn = activeNodes[activeCourse.finishNodeIdx];
          miniCtx.fillStyle = '#ffffff';
          miniCtx.fillRect((fn.x - car.x) * radarScale - 3, (fn.y - car.y) * radarScale - 3, 6, 6);
        }
        const rx = (rivalState.x - car.x) * radarScale;
        const ry = (rivalState.y - car.y) * radarScale;
        miniCtx.fillStyle = '#ef4444';
        miniCtx.beginPath(); miniCtx.arc(rx, ry, 4.2, 0, Math.PI * 2); miniCtx.fill();
        miniCtx.strokeStyle = '#fef2f2';
        miniCtx.lineWidth = 1.1;
        miniCtx.stroke();
      }
      miniCtx.fillStyle = gameMode === MODE_BATTLE ? '#f59e0b' : unlimDotColor;
      miniCtx.beginPath(); miniCtx.arc(0, 0, 4, 0, Math.PI * 2); miniCtx.fill();
      miniCtx.restore();

      // Marathon Stage Progress Bar (Rival vs Player from 0% to 100%)
      if (gameMode === MODE_BATTLE && rivalState && activeCourse) {
        const spanS = Math.max(1, activeCourse.finishS - activeCourse.startS);
        const pFrac = Math.max(0, Math.min(1, (car.s - activeCourse.startS) / spanS));
        const rFrac = Math.max(0, Math.min(1, (rivalState.s - activeCourse.startS) / spanS));
        const bx = 10, bw = mw - 20, by = mh - 10;
        miniCtx.fillStyle = 'rgba(11, 15, 23, 0.85)';
        miniCtx.fillRect(bx - 2, by - 5, bw + 4, 10);
        miniCtx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        miniCtx.fillRect(bx, by - 1.5, bw, 3);
        miniCtx.fillStyle = '#ef4444';
        miniCtx.beginPath(); miniCtx.arc(bx + bw * rFrac, by, 3.2, 0, Math.PI * 2); miniCtx.fill();
        miniCtx.fillStyle = '#f59e0b';
        miniCtx.beginPath(); miniCtx.arc(bx + bw * pFrac, by, 3.2, 0, Math.PI * 2); miniCtx.fill();
      }
    }
  }

  function updateHudTelemetry() {
    if (isTimedMode()) {
      const nextPrimary = formatTime(runTime);
      if (hudCache.primary !== nextPrimary) {
        hudCache.primary = nextPrimary;
        dom.valPrimary.textContent = nextPrimary;
      }
      const nextTertiary = scoreState.totalScore.toLocaleString();
      if (hudCache.tertiary !== nextTertiary) {
        hudCache.tertiary = nextTertiary;
        dom.valTertiary.textContent = nextTertiary;
      }
      const rec = getActiveCourseRecord();
      const useWrDelta = Boolean(ghostPrefs.wr && rec.wrGhost && rec.wrGhost.frames && rec.wrGhost.frames.length > 0);
      const usePbDelta = Boolean(!useWrDelta && ghostPrefs.pb && rec.ghost && rec.ghost.length > 0);
      if ((useWrDelta || usePbDelta) && runStarted) {
        const targetFrames = useWrDelta ? rec.wrGhost.frames : rec.ghost;
        const targetBest = useWrDelta ? rec.wrGhost.time : rec.bestTime;
        const targetStride = useWrDelta ? (rec.wrGhost.stride || GHOST_STRIDE) : GHOST_STRIDE;
        const nextDeltaLbl = useWrDelta ? 'WR Delta' : 'PB Delta';
        if (dom.lblDelta && hudCache.deltaLabel !== nextDeltaLbl) {
          hudCache.deltaLabel = nextDeltaLbl;
          dom.lblDelta.textContent = nextDeltaLbl;
        }
        const rawDelta = computeGhostDelta({
          ghost: targetFrames,
          ghostBestTime: targetBest,
          tickCount,
          runTime,
          carS: car.s,
          carSpeed: car.speed,
          finishS: activeCourse.finishS,
          ghostStride: targetStride
        });
        if (rawDelta !== null) {
          if (hudCache.deltaShow !== 'flex') {
            hudCache.deltaShow = 'flex';
            dom.deltaRow.style.display = 'flex';
          }
          scoreState.smoothedDelta += (rawDelta - scoreState.smoothedDelta) * 0.14;
          const d = scoreState.smoothedDelta;
          const nextDeltaTxt = `${d <= 0 ? '-' : '+'}${Math.abs(d).toFixed(2)}s`;
          const nextDeltaCls = d <= 0 ? 'stat-val ahead' : 'stat-val behind';
          if (hudCache.deltaText !== nextDeltaTxt) {
            hudCache.deltaText = nextDeltaTxt;
            dom.valDelta.textContent = nextDeltaTxt;
          }
          if (hudCache.deltaCls !== nextDeltaCls) {
            hudCache.deltaCls = nextDeltaCls;
            dom.valDelta.className = nextDeltaCls;
          }
        } else if (hudCache.deltaShow !== 'none') {
          hudCache.deltaShow = 'none';
          dom.deltaRow.style.display = 'none';
        }
      } else if (hudCache.deltaShow !== 'none') {
        hudCache.deltaShow = 'none';
        dom.deltaRow.style.display = 'none';
      }
      const taAtmo = getActiveAtmosphere();
      if (dom.btnWeatherHud) {
        if (hudCache.weatherHud !== taAtmo.label) {
          hudCache.weatherHud = taAtmo.label;
          dom.btnWeatherHud.textContent = taAtmo.label;
        }
        dom.btnWeatherHud.classList.toggle('rain-on', taAtmo.rainIntensity > 0.2 || taAtmo.surfaceWetness > 0.35);
      }
    } else if (gameMode === MODE_BATTLE && battleState && rivalState) {
      const nextPrimary = formatTime(runTime);
      if (hudCache.primary !== nextPrimary) {
        hudCache.primary = nextPrimary;
        dom.valPrimary.textContent = nextPrimary;
      }
      const spanS = Math.max(1, activeCourse.finishS - activeCourse.startS);
      const pct = Math.max(0, Math.min(100, Math.round(((car.s - activeCourse.startS) / spanS) * 100)));
      const nextSecondary = `${pct}%`;
      if (hudCache.secondary !== nextSecondary) {
        hudCache.secondary = nextSecondary;
        dom.valSecondary.textContent = nextSecondary;
      }
      const pen = battleState.penaltySeconds || 0;
      const nextTertiary = pen > 0 ? `+${pen.toFixed(1)}s` : '0.0s';
      if (hudCache.tertiary !== nextTertiary) {
        hudCache.tertiary = nextTertiary;
        dom.valTertiary.textContent = nextTertiary;
        dom.valTertiary.classList.toggle('penalty-active', pen > 0);
      }
      const nextDeltaLbl = `vs ${rivalState.name}`;
      if (dom.lblDelta && hudCache.deltaLabel !== nextDeltaLbl) {
        hudCache.deltaLabel = nextDeltaLbl;
        dom.lblDelta.textContent = nextDeltaLbl;
      }
      if (hudCache.deltaShow !== 'flex') {
        hudCache.deltaShow = 'flex';
        dom.deltaRow.style.display = 'flex';
      }
      const gapM = Math.round((car.s - rivalState.s) / 14);
      const nextDeltaTxt = gapM >= 0 ? `+${gapM}m LEAD` : `${gapM}m CHASE`;
      const nextDeltaCls = gapM >= 0 ? 'stat-val ahead' : 'stat-val behind';
      if (hudCache.deltaText !== nextDeltaTxt) {
        hudCache.deltaText = nextDeltaTxt;
        dom.valDelta.textContent = nextDeltaTxt;
      }
      if (hudCache.deltaCls !== nextDeltaCls) {
        hudCache.deltaCls = nextDeltaCls;
        dom.valDelta.className = nextDeltaCls;
      }
      const bAtmo = getActiveAtmosphere();
      if (dom.btnWeatherHud) {
        if (hudCache.weatherHud !== bAtmo.label) {
          hudCache.weatherHud = bAtmo.label;
          dom.btnWeatherHud.textContent = bAtmo.label;
        }
        dom.btnWeatherHud.classList.toggle('rain-on', bAtmo.rainIntensity > 0.2 || bAtmo.surfaceWetness > 0.35);
      }
    } else {
      const cleared = Math.max(0, scoreState.sectorsCleared - 1);
      const nextPrimary = `${cleared} (${(scoreState.distanceMeters / 1000).toFixed(1)}KM)`;
      if (hudCache.primary !== nextPrimary) {
        hudCache.primary = nextPrimary;
        dom.valPrimary.textContent = nextPrimary;
      }
      const nextTertiary = scoreState.totalScore.toLocaleString();
      if (hudCache.tertiary !== nextTertiary) {
        hudCache.tertiary = nextTertiary;
        dom.valTertiary.textContent = nextTertiary;
      }
      if (hudCache.deltaShow !== 'none') {
        hudCache.deltaShow = 'none';
        dom.deltaRow.style.display = 'none';
      }
      const atmo = getActiveAtmosphere();
      if (dom.hudAtmosphere && (hudCache.atmo !== atmo.label || hudCache.atmoPhase !== atmo.phaseId)) {
        hudCache.atmo = atmo.label;
        hudCache.atmoPhase = atmo.phaseId;
        dom.hudAtmosphere.textContent = atmo.label;
        dom.hudAtmosphere.classList.remove('atmo-rain', 'atmo-fog', 'atmo-warm');
        if (atmo.phaseId === 'RAIN') dom.hudAtmosphere.classList.add('atmo-rain');
        else if (atmo.phaseId === 'FOG') dom.hudAtmosphere.classList.add('atmo-fog');
        else if (atmo.phaseId === 'DUSK' || atmo.phaseId === 'DAWN') dom.hudAtmosphere.classList.add('atmo-warm');
      }
      if (dom.btnWeatherHud) {
        if (hudCache.weatherHud !== atmo.label) {
          hudCache.weatherHud = atmo.label;
          dom.btnWeatherHud.textContent = atmo.label;
        }
        dom.btnWeatherHud.classList.toggle('rain-on', atmo.rainIntensity > 0.2 || atmo.surfaceWetness > 0.35);
      }
    }

    // Sync Rival Battle Contact Penalty Slowdown Banner (yields to Engine Fire if on fire)
    if (dom.penaltyBanner) {
      const showPenalty = Boolean(
        gameMode === MODE_BATTLE
        && battleState
        && battleState.slowdownTimer > 0
        && !(damageEnabled && carStatus.onFire)
        && !overlayOpen
        && !runFinished
        && !runCrashed
        && !replayState.active
      );
      const isHeavy = Boolean(battleState && battleState.lastPenaltyAmount >= 3.0);
      const nextPenCls = showPenalty
        ? (isHeavy ? 'penalty-banner visible heavy' : 'penalty-banner visible')
        : 'penalty-banner';
      if (hudCache.penCls !== nextPenCls) {
        hudCache.penCls = nextPenCls;
        dom.penaltyBanner.className = nextPenCls;
      }
      if (showPenalty) {
        const nextTitle = isHeavy ? 'Heavy Contact' : 'Contact Penalty';
        if (dom.penaltyBannerTitle && hudCache.penTitle !== nextTitle) {
          hudCache.penTitle = nextTitle;
          dom.penaltyBannerTitle.textContent = nextTitle;
        }
        const nextAmt = `+${battleState.lastPenaltyAmount.toFixed(1)}s`;
        if (dom.penaltyBannerAmt && hudCache.penAmt !== nextAmt) {
          hudCache.penAmt = nextAmt;
          dom.penaltyBannerAmt.textContent = nextAmt;
        }
        const nextSub = `Power Cut ${battleState.slowdownTimer.toFixed(1)}s`;
        if (dom.penaltyBannerSub && hudCache.penSub !== nextSub) {
          hudCache.penSub = nextSub;
          dom.penaltyBannerSub.textContent = nextSub;
        }
        if (dom.penaltyBannerFill) {
          const ratio = Math.max(0, Math.min(1, battleState.slowdownTimer / Math.max(0.1, battleState.slowdownDuration)));
          dom.penaltyBannerFill.style.transform = `scaleX(${ratio.toFixed(3)})`;
        }
      }
    }

    const hasActiveCombo = scoreState.activeRaw >= 10 && scoreState.comboTimer > 0;
    dom.driftPanel.classList.toggle('inactive', !hasActiveCombo);
    dom.driftPanel.classList.toggle('active-pulse', car.isDrifting && hasActiveCombo);
    dom.driftPanel.classList.toggle('wall-flash', car.wallFlashTimer > 0);

    const nextDriftPts = `+${Math.round(scoreState.activeRaw * scoreState.multiplier).toLocaleString()}`;
    if (hudCache.driftPts !== nextDriftPts) {
      hudCache.driftPts = nextDriftPts;
      dom.activeDriftVal.textContent = nextDriftPts;
    }
    const nextMult = `${scoreState.multiplier}x`;
    if (hudCache.mult !== nextMult) {
      hudCache.mult = nextMult;
      dom.multVal.textContent = nextMult;
      dom.multVal.classList.toggle('maxed', scoreState.multiplier >= 5);
    }
    const nextDriftLbl = car.inGutter ? 'Gutter Hook' : (car.isDrifting ? 'Drifting' : 'Chain Window');
    if (hudCache.driftLbl !== nextDriftLbl) {
      hudCache.driftLbl = nextDriftLbl;
      dom.driftStatusLbl.textContent = nextDriftLbl;
    }

    if (dom.startLineHint) {
      dom.startLineHint.classList.toggle('hidden-hint', runStarted || overlayOpen);
    }

    let multPct = 100;
    if (scoreState.multiplier < 5) {
      const low = MULT_THRESHOLDS[scoreState.multiplier - 1], high = MULT_THRESHOLDS[scoreState.multiplier];
      multPct = Math.min(100, Math.max(0, ((scoreState.activeRaw - low) / (high - low)) * 100));
    }
    const roundedMultPct = Math.round(multPct);
    if (hudCache.multPct !== roundedMultPct) {
      hudCache.multPct = roundedMultPct;
      dom.multProgressFill.style.width = `${roundedMultPct}%`;
    }
    const roundedComboPct = Math.round(Math.max(0, (scoreState.comboTimer / scoreState.maxComboTime) * 100));
    if (hudCache.comboPct !== roundedComboPct) {
      hudCache.comboPct = roundedComboPct;
      dom.comboTimerFill.style.width = `${roundedComboPct}%`;
    }

    const kmh = Math.round(car.speed * 0.245);
    if (hudCache.speed !== kmh) {
      hudCache.speed = kmh;
      dom.speedVal.textContent = kmh;
    }
    const gearStr = String(car.gear);
    if (hudCache.gear !== gearStr) {
      hudCache.gear = gearStr;
      dom.gearVal.textContent = gearStr;
    }

    const litCount = Math.round(car.rpmNorm * rpmLeds.length);
    if (hudCache.litCount !== litCount) {
      hudCache.litCount = litCount;
      for (let i = 0; i < rpmLeds.length; i++) {
        rpmLeds[i].className = i < litCount ? `rpm-led ${i < 6 ? 'on-low' : (i < 11 ? 'on-mid' : 'on-high')}` : 'rpm-led';
      }
    }
    updatePaceNotes();
    if (frameCounter % 3 === 0) renderCarStatusHud(false);
  }

  // ==========================================================================
  // ASSETTO CORSA-STYLE CAR STATUS HUD SCHEMATIC RENDERER
  // ==========================================================================
  function getPartStatusColor(val, detached = false, flash = 0) {
    if (flash > 0.35) return '#ffffff';
    if (detached) return '#ef4444';
    if (val >= 0.85) return '#334155'; // Calm healthy slate outline/fill (Assetto Corsa style)
    if (val >= 0.62) return '#eab308'; // Light damage yellow
    if (val >= 0.34) return '#f97316'; // Moderate damage orange
    return '#ef4444';                  // Severe/critical crimson
  }

  function getTireTempColor(temp, blown = false) {
    if (blown) return '#ef4444';
    if (temp < 58) return '#38bdf8';   // Cold blue
    if (temp <= 98) return '#10b981';  // Optimal emerald
    if (temp <= 114) return '#f59e0b'; // Hot amber
    return '#ef4444';                  // Overheated crimson
  }

  function renderCarStatusHud(forceText = false) {
    if (!carStatusCtx || !carStatusCanvas) return;
    const spec = getActiveCarSpec(selectedCarKey, true);
    const st = carStatus;
    const fx = damageEnabled ? computeDamageEffects(st, spec) : computeDamageEffects(null, spec);
    lastDamageFx = fx;

    // 1. Sync compact telemetry labels (cached to avoid DOM churn)
    const nextDf = damageEnabled ? `DF ${fx.totalDownforcePct}%` : 'SIM OFF';
    const nextDfCls = !damageEnabled
      ? 'cs-df muted'
      : (fx.totalDownforcePct < 55 ? 'cs-df crit' : (fx.totalDownforcePct < 88 ? 'cs-df warn' : 'cs-df'));
    if (dom.carStatusDf && (forceText || hudCache.csDf !== nextDf)) {
      hudCache.csDf = nextDf;
      dom.carStatusDf.textContent = nextDf;
    }
    if (dom.carStatusDf && (forceText || hudCache.csDfCls !== nextDfCls)) {
      hudCache.csDfCls = nextDfCls;
      dom.carStatusDf.className = nextDfCls;
    }

    const engC = Math.round(damageEnabled ? st.engineTemp : 88);
    const nextTemp = `${engC}°C`;
    const nextTempCls = engC >= 115 ? 'crit' : (engC >= 103 ? 'warn' : '');
    if (dom.carStatusTemp && (forceText || hudCache.csTemp !== nextTemp)) {
      hudCache.csTemp = nextTemp;
      dom.carStatusTemp.textContent = nextTemp;
    }
    if (dom.carStatusTemp && (forceText || hudCache.csTempCls !== nextTempCls)) {
      hudCache.csTempCls = nextTempCls;
      dom.carStatusTemp.className = nextTempCls;
    }

    const gripPct = Math.round(fx.latGripMult * 100);
    const nextGrip = `GRIP ${gripPct}%`;
    if (dom.carStatusGrip && (forceText || hudCache.csGrip !== nextGrip)) {
      hudCache.csGrip = nextGrip;
      dom.carStatusGrip.textContent = nextGrip;
    }

    let alertTxt = 'All Systems OK';
    let alertCls = 'cs-alert';
    let cardCls = 'car-status-card';
    if (!damageEnabled) {
      alertTxt = 'Damage Disabled';
      cardCls = 'car-status-card dmg-off';
    } else if (st.onFire) {
      alertTxt = st.burnedOut ? 'BURNED OUT' : `FIRE · ${st.fireRemaining.toFixed(1)}s`;
      alertCls = 'cs-alert crit';
      cardCls = 'car-status-card dmg-fire';
    } else if (st.alertTimer > 0 && st.lastAlert) {
      alertTxt = st.lastAlert;
      alertCls = st.alertSeverity === 'crit' ? 'cs-alert crit' : 'cs-alert warn';
      cardCls = st.alertSeverity === 'crit' ? 'car-status-card dmg-crit' : 'car-status-card dmg-warn';
    } else if (fx.overallHealthPct < 96) {
      if (fx.aeroBalance !== 'BALANCED') alertTxt = fx.aeroBalance;
      else if (fx.rimSparkWheels.length > 0) alertTxt = 'Blown Tire';
      else if (st.engineTemp > 106) alertTxt = 'Overheating';
      else alertTxt = `Health ${fx.overallHealthPct}%`;
      const isCrit = fx.overallHealthPct < 60 || fx.rimSparkWheels.length > 0 || st.engineTemp > 115;
      alertCls = isCrit ? 'cs-alert crit' : 'cs-alert warn';
      cardCls = isCrit ? 'car-status-card dmg-crit' : 'car-status-card dmg-warn';
    }

    // Sync urgent bottom-center Engine Fire countdown banner
    const showFireBanner = Boolean(damageEnabled && st.onFire && !overlayOpen && !runFinished && !replayState.active);
    if (dom.fireWarningBanner) {
      const nextFwCls = showFireBanner
        ? (st.fireRemaining <= 3.5 ? 'fire-warning-banner visible urgent' : 'fire-warning-banner visible')
        : 'fire-warning-banner';
      if (forceText || hudCache.fwCls !== nextFwCls) {
        hudCache.fwCls = nextFwCls;
        dom.fireWarningBanner.className = nextFwCls;
      }
      if (showFireBanner) {
        const fwTimeStr = st.burnedOut ? '0.0s' : `${st.fireRemaining.toFixed(1)}s`;
        if (dom.fireWarningTimer && (forceText || hudCache.fwTime !== fwTimeStr)) {
          hudCache.fwTime = fwTimeStr;
          dom.fireWarningTimer.textContent = fwTimeStr;
        }
        const fwSubStr = st.burnedOut
          ? 'Vehicle Destroyed'
          : (gameMode === MODE_UNLIM ? 'Burnout Imminent' : 'Reach Finish Before Burnout');
        if (dom.fireWarningSub && (forceText || hudCache.fwSub !== fwSubStr)) {
          hudCache.fwSub = fwSubStr;
          dom.fireWarningSub.textContent = fwSubStr;
        }
        if (dom.fireWarningFill) {
          const ratio = Math.max(0, Math.min(1, st.fireRemaining / FIRE_FAIL_SECONDS));
          dom.fireWarningFill.style.transform = `scaleX(${ratio.toFixed(3)})`;
        }
      }
    }

    if (dom.carStatusAlert && (forceText || hudCache.csAlert !== alertTxt)) {
      hudCache.csAlert = alertTxt;
      dom.carStatusAlert.textContent = alertTxt;
    }
    if (dom.carStatusAlert && (forceText || hudCache.csAlertCls !== alertCls)) {
      hudCache.csAlertCls = alertCls;
      dom.carStatusAlert.className = alertCls;
    }
    if (dom.carStatusCard && (forceText || hudCache.csCardCls !== cardCls)) {
      hudCache.csCardCls = cardCls;
      dom.carStatusCard.className = cardCls;
    }

    // 2. Draw crisp Assetto Corsa top-down vehicle schematic
    const c = carStatusCtx;
    const cw = carStatusCanvas.width;
    const ch = carStatusCanvas.height;
    c.clearRect(0, 0, cw, ch);

    const cx = cw * 0.5;
    const cy = ch * 0.5 + 1;
    const p = st.parts;
    const d = st.detached;
    const f = st.impactFlash;
    const w = st.wheels;

    // Subtle schematic axis crosshairs
    c.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(cx, 6); c.lineTo(cx, ch - 6);
    c.moveTo(10, cy); c.lineTo(cw - 10, cy);
    c.stroke();

    const drawMissingX = (x, y, sz) => {
      c.strokeStyle = '#ef4444';
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(x - sz, y - sz); c.lineTo(x + sz, y + sz);
      c.moveTo(x + sz, y - sz); c.lineTo(x - sz, y + sz);
      c.stroke();
    };

    if (st.isBike) {
      // 2-Wheel MotoGP Schematic
      const drawWheelBike = (wk, yPos, h) => {
        const wh = w[wk];
        const tempCol = damageEnabled ? getTireTempColor(wh.temp, wh.blown) : '#10b981';
        const fillCol = !damageEnabled
          ? '#1e293b'
          : (wh.blown ? 'rgba(239, 68, 68, 0.22)' : (wh.health < 0.85 ? getPartStatusColor(wh.health, false, f[wk]) : '#1e293b'));
        c.fillStyle = fillCol;
        c.strokeStyle = tempCol;
        c.lineWidth = 2;
        c.beginPath();
        c.roundRect(cx - 7, yPos - h * 0.5, 14, h, 4);
        c.fill();
        c.stroke();
        if (damageEnabled && wh.blown) drawMissingX(cx, yPos, 4);
      };

      // Forks / Swingarm suspension links
      c.strokeStyle = damageEnabled ? getPartStatusColor(w.fl.susp, false, f.fl) : '#475569';
      c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(cx - 8, 30); c.lineTo(cx - 8, 42); c.moveTo(cx + 8, 30); c.lineTo(cx + 8, 42); c.stroke();
      c.strokeStyle = damageEnabled ? getPartStatusColor(w.rl.susp, false, f.rl) : '#475569';
      c.beginPath(); c.moveTo(cx - 7, 74); c.lineTo(cx - 7, 86); c.moveTo(cx + 7, 74); c.lineTo(cx + 7, 86); c.stroke();

      drawWheelBike('fl', 23, 20);
      drawWheelBike('rl', 91, 22);

      // Nose fairing (frontAero)
      c.save();
      if (damageEnabled && d.frontAero) c.setLineDash([3, 2]);
      c.strokeStyle = damageEnabled ? getPartStatusColor(p.frontAero, d.frontAero, f.frontAero) : '#475569';
      c.fillStyle = damageEnabled && !d.frontAero && p.frontAero < 0.85 ? `${getPartStatusColor(p.frontAero)}44` : 'rgba(51, 65, 85, 0.25)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(cx, 33); c.lineTo(cx + 15, 44); c.lineTo(cx - 15, 44); c.closePath();
      c.fill(); c.stroke();
      c.restore();
      if (damageEnabled && d.frontAero) drawMissingX(cx, 39, 3.5);

      // Left & Right side fairings
      for (const [key, side] of [['fenderL', -1], ['fenderR', 1]]) {
        c.save();
        if (damageEnabled && d[key]) c.setLineDash([3, 2]);
        c.strokeStyle = damageEnabled ? getPartStatusColor(p[key], d[key], f[key]) : '#475569';
        c.lineWidth = 3.2;
        c.beginPath();
        c.moveTo(cx + side * 15, 45);
        c.lineTo(cx + side * 16, 73);
        c.stroke();
        c.restore();
      }

      // Tail cowl (rearAero)
      c.save();
      if (damageEnabled && d.rearAero) c.setLineDash([3, 2]);
      c.strokeStyle = damageEnabled ? getPartStatusColor(p.rearAero, d.rearAero, f.rearAero) : '#475569';
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(cx - 11, 74); c.lineTo(cx + 11, 74); c.lineTo(cx + 6, 86); c.lineTo(cx - 6, 86); c.closePath();
      c.stroke();
      c.restore();

      // Engine & Radiator core
      c.fillStyle = damageEnabled
        ? (st.onFire ? ((Math.floor(tickCount / 4) % 2 === 0) ? '#f97316' : '#fef08a') : getPartStatusColor(Math.min(p.engine, p.radiator), false, Math.max(f.engine, f.radiator)))
        : '#334155';
      c.beginPath(); c.roundRect(cx - 8, 49, 16, 20, 3); c.fill();
      return;
    }

    // 4-Wheel Car Schematic (Assetto Corsa Style)
    const bodyW = 34;
    const bodyH = 66;
    const bx = cx - bodyW * 0.5;
    const by = cy - bodyH * 0.5;

    // 1. Suspension wishbones (4 corners — bend slightly when susp < 0.72!)
    const suspCorners = [
      { key: 'fl', x0: bx + 2, y0: by + 13, x1: bx - 14, y1: by + 13 },
      { key: 'fr', x0: bx + bodyW - 2, y0: by + 13, x1: bx + bodyW + 14, y1: by + 13 },
      { key: 'rl', x0: bx + 2, y0: by + bodyH - 14, x1: bx - 14, y1: by + bodyH - 14 },
      { key: 'rr', x0: bx + bodyW - 2, y0: by + bodyH - 14, x1: bx + bodyW + 14, y1: by + bodyH - 14 }
    ];
    for (const sc of suspCorners) {
      const wh = w[sc.key];
      const bendY = damageEnabled && wh.susp < 0.75 ? (1 - wh.susp) * 5.5 : 0;
      c.strokeStyle = damageEnabled ? getPartStatusColor(wh.susp, false, f[sc.key]) : '#475569';
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(sc.x0, sc.y0 - 3);
      c.lineTo(sc.x1, sc.y1 + bendY);
      c.moveTo(sc.x0, sc.y0 + 3);
      c.lineTo(sc.x1, sc.y1 + bendY);
      c.stroke();
    }

    // 2. Central chassis outline (cabin + monocoque)
    c.fillStyle = 'rgba(30, 41, 59, 0.55)';
    c.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.roundRect(bx + 3, by + 5, bodyW - 6, bodyH - 10, 6);
    c.fill();
    c.stroke();

    // Windshield hint
    c.fillStyle = 'rgba(148, 163, 184, 0.16)';
    c.beginPath();
    c.roundRect(cx - 10, cy - 11, 20, 16, 3);
    c.fill();

    // 3. Radiator (front bar), Engine block, Gearbox block
    const radCol = damageEnabled ? getPartStatusColor(p.radiator, false, f.radiator) : '#334155';
    c.fillStyle = radCol;
    c.fillRect(cx - 10, by + 8, 20, 4);

    const engCol = damageEnabled
      ? (st.onFire ? ((Math.floor(tickCount / 4) % 2 === 0) ? '#f97316' : '#ef4444') : getPartStatusColor(p.engine, false, f.engine))
      : '#334155';
    c.fillStyle = engCol;
    c.beginPath(); c.roundRect(cx - 7, by + 15, 14, 12, 2); c.fill();
    if (damageEnabled && st.onFire) {
      c.fillStyle = (Math.floor(tickCount / 3) % 2 === 0) ? '#fef08a' : '#fbbf24';
      c.beginPath(); c.roundRect(cx - 4, by + 17, 8, 8, 2); c.fill();
    }

    const gbxCol = damageEnabled ? getPartStatusColor(p.gearbox, false, f.gearbox) : '#334155';
    c.fillStyle = gbxCol;
    c.beginPath(); c.roundRect(cx - 5, by + bodyH - 22, 10, 12, 2); c.fill();

    // 4. Front Aero Wing / Splitter bar
    c.save();
    if (damageEnabled && d.frontAero) c.setLineDash([4, 3]);
    const frontCol = damageEnabled ? getPartStatusColor(p.frontAero, d.frontAero, f.frontAero) : '#475569';
    c.fillStyle = damageEnabled && !d.frontAero && p.frontAero < 0.85 ? `${frontCol}55` : 'rgba(51, 65, 85, 0.35)';
    c.strokeStyle = frontCol;
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(cx - 26, by - 9, 52, 8, 3);
    if (!damageEnabled || !d.frontAero) c.fill();
    c.stroke();
    c.restore();
    if (damageEnabled && d.frontAero) drawMissingX(cx, by - 5, 4);

    // 5. Rear Aero Wing / Diffuser bar
    c.save();
    if (damageEnabled && d.rearAero) c.setLineDash([4, 3]);
    const rearCol = damageEnabled ? getPartStatusColor(p.rearAero, d.rearAero, f.rearAero) : '#475569';
    c.fillStyle = damageEnabled && !d.rearAero && p.rearAero < 0.85 ? `${rearCol}55` : 'rgba(51, 65, 85, 0.35)';
    c.strokeStyle = rearCol;
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(cx - 25, by + bodyH + 1, 50, 8, 2.5);
    if (!damageEnabled || !d.rearAero) c.fill();
    c.stroke();
    c.restore();
    if (damageEnabled && d.rearAero) drawMissingX(cx, by + bodyH + 5, 4);

    // 6. Left & Right Fenders / Side Aero Skirts
    const drawFender = (key, xPos) => {
      c.save();
      if (damageEnabled && d[key]) c.setLineDash([4, 3]);
      const col = damageEnabled ? getPartStatusColor(p[key], d[key], f[key]) : '#475569';
      c.fillStyle = damageEnabled && !d[key] && p[key] < 0.85 ? `${col}55` : 'rgba(51, 65, 85, 0.35)';
      c.strokeStyle = col;
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(xPos, by + 6, 7, bodyH - 12, 3);
      if (!damageEnabled || !d[key]) c.fill();
      c.stroke();
      c.restore();
      if (damageEnabled && d[key]) drawMissingX(xPos + 3.5, cy, 3.2);
    };
    drawFender('fenderL', bx - 5);
    drawFender('fenderR', bx + bodyW - 2);

    // 7. 4 Wheels (Outer border = AC Tire Temp; Inner fill = Wheel structural health / wear; X = Blown!)
    const wheelBoxes = [
      { key: 'fl', x: bx - 22, y: by + 3 },
      { key: 'fr', x: bx + bodyW + 10, y: by + 3 },
      { key: 'rl', x: bx - 22, y: by + bodyH - 23 },
      { key: 'rr', x: bx + bodyW + 10, y: by + bodyH - 23 }
    ];
    for (const wb of wheelBoxes) {
      const wh = w[wb.key];
      const tempCol = damageEnabled ? getTireTempColor(wh.temp, wh.blown) : '#10b981';
      const healthCol = !damageEnabled
        ? '#1e293b'
        : (wh.blown ? 'rgba(239, 68, 68, 0.22)' : (wh.health < 0.85 ? `${getPartStatusColor(wh.health, false, f[wb.key])}88` : '#1e293b'));
      c.fillStyle = healthCol;
      c.strokeStyle = tempCol;
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(wb.x, wb.y, 12, 20, 3);
      c.fill();
      c.stroke();

      // Subtle inner tread wear bar on healthy/non-blown tire
      if (damageEnabled && !wh.blown && wh.wear > 0.05) {
        const remainH = Math.max(2, (1 - wh.wear) * 14);
        c.fillStyle = tempCol;
        c.globalAlpha = 0.55;
        c.fillRect(wb.x + 3, wb.y + 3 + (14 - remainH), 6, remainH);
        c.globalAlpha = 1;
      }
      if (damageEnabled && wh.blown) {
        drawMissingX(wb.x + 6, wb.y + 10, 3.8);
      }
    }
  }

  // ==========================================================================
  // INSTANT REPLAY CAMERA PLAYER (TV ZOOM / CHASE, SLOW-MO & SCRUB)
  // ==========================================================================
  const replaySpeedBtns = Array.from(document.querySelectorAll('[data-replay-speed]'));

  function syncReplayUI() {
    if (dom.replayTime) dom.replayTime.textContent = formatTime(replayState.time);
    if (dom.replayDuration) dom.replayDuration.textContent = formatTime(replayState.duration);
    if (dom.replayScrub && replayState.duration > 0) {
      dom.replayScrub.value = String(Math.round((replayState.time / replayState.duration) * 1000));
    }
    if (dom.btnReplayPlay) {
      dom.btnReplayPlay.textContent = replayState.playing
        ? 'Pause'
        : (replayState.time >= replayState.duration - 0.02 ? 'Replay' : 'Play');
    }
    if (dom.btnReplayCam) {
      dom.btnReplayCam.textContent = replayState.camMode === 'TV' ? 'Cam: TV Zoom' : 'Cam: Chase';
    }
    for (const btn of replaySpeedBtns) {
      const spd = Number(btn.getAttribute('data-replay-speed'));
      btn.classList.toggle('active', Math.abs(spd - replayState.speed) < 0.01);
    }
  }

  function syncReplayKeyHud(keysMask, gear, speed) {
    const mask = Number(keysMask) || 0;
    if (hudCache.rkMask !== mask) {
      hudCache.rkMask = mask;
      const st = unpackKeyMask(mask);
      if (dom.rkW) dom.rkW.classList.toggle('active', st.up);
      if (dom.rkA) dom.rkA.classList.toggle('active', st.left);
      if (dom.rkS) dom.rkS.classList.toggle('active', st.down);
      if (dom.rkD) dom.rkD.classList.toggle('active', st.right);
      if (dom.rkSpace) dom.rkSpace.classList.toggle('active', st.handbrake);
    }
    const kmh = Math.round((Number(speed) || 0) * 0.245);
    const gLabel = gear === 'R' ? 'R' : `G${gear || 1}`;
    const telem = `${gLabel} · ${kmh} KM/H`;
    if (dom.replayKeyTelemetry && hudCache.rkTelem !== telem) {
      hudCache.rkTelem = telem;
      dom.replayKeyTelemetry.textContent = telem;
    }
  }

  function renderReplayAtCurrentTime(dt = 0) {
    if (!replayData || !replayData.frames || replayData.frames.length < 2) return;
    const frameObj = sampleReplayFrame(replayData.frames, replayState.time);
    const aheadObj = sampleReplayFrame(replayData.frames, Math.min(replayState.duration, replayState.time + 0.55));
    if (!frameObj) return;

    replayState.cam = computeReplayCamera(frameObj, aheadObj, replayState.camMode, replayState.cam, Math.max(1 / 120, dt || 1 / 60));

    // Advance rain streaks smoothly during slow-mo replays when wet
    const atmo = getActiveAtmosphere(replayData.mode, frameObj.sectorProgress, replayData.weather === 'RAIN');
    if (dt > 0 && atmo.rainIntensity > 0.005) {
      const w = viewW, h = viewH;
      const spdScale = 0.65 + 0.35 * Math.min(1, atmo.rainIntensity);
      const rainDt = dt * (replayState.playing ? replayState.speed : 0.15) * spdScale;
      const dropLimit = gfxQuality === 'LOW' ? Math.floor(rainDrops.length * 0.5) : rainDrops.length;
      for (let i = 0; i < dropLimit; i++) {
        const r = rainDrops[i];
        r.x -= r.spd * 0.24 * rainDt;
        r.y += r.spd * rainDt;
        if (r.y > h + 20) { r.y = -20; r.x = Math.random() * (w + 260); }
        if (r.x < -30) r.x += w + 260;
      }
    }

    renderWorld(0, {
      frame: frameObj,
      camX: replayState.cam.x,
      camY: replayState.cam.y,
      zoom: replayState.cam.zoom,
      nodes: replayData.nodes,
      mode: replayData.mode,
      courseKey: replayData.courseKey,
      carKey: replayData.carKey,
      weather: replayData.weather,
      pbGhost: replayData.pbGhost,
      wrGhost: replayData.wrGhost
    });
    syncReplayKeyHud(frameObj.keysMask || 0, frameObj.gear, frameObj.speed);
    syncReplayUI();
  }

  function replayFrameLoop(now) {
    if (!replayState.active || !replayState.playing) {
      replayState.rafId = null;
      return;
    }
    const rawDt = Math.min(0.05, Math.max(0, (now - replayState.lastNow) / 1000));
    replayState.lastNow = now;

    replayState.time = Math.min(replayState.duration, replayState.time + rawDt * replayState.speed);
    if (replayState.time >= replayState.duration) {
      replayState.playing = false;
    }

    renderReplayAtCurrentTime(rawDt);
    if (replayState.active && replayState.playing) {
      replayState.rafId = requestAnimationFrame(replayFrameLoop);
    } else {
      replayState.rafId = null;
    }
  }

  function openReplay() {
    if (!replayData || !replayData.frames || replayData.frames.length < 2) return;
    if (window.__tougeRafId) {
      cancelAnimationFrame(window.__tougeRafId);
      window.__tougeRafId = null;
    }
    if (replayState.rafId) {
      cancelAnimationFrame(replayState.rafId);
      replayState.rafId = null;
    }

    const firstT = replayData.frames[0].t;
    const lastT = replayData.frames[replayData.frames.length - 1].t;
    replayState.active = true;
    replayState.playing = true;
    replayState.time = 0;
    replayState.duration = Math.max(0.05, lastT - firstT);
    replayState.speed = 1;
    replayState.camMode = 'TV';
    replayState.cam = null;
    replayState.lastNow = performance.now();
    hudCache.rkMask = -1;
    hudCache.rkTelem = '';

    const spec = CAR_PRESETS[replayData.carKey] || CAR_PRESETS.AE86;
    const courseLabel = isTimedMode(replayData.mode)
      ? `${isDailyCourseId(replayData.courseKey) ? 'DAILY · ' : ''}${getCourse(replayData.courseKey).name.toUpperCase()}`
      : 'UNLIMITED SHUFFLE';
    if (dom.replayMeta) {
      const driverSuffix = replayData.driverName ? ` · ${replayData.driverName}` : '';
      const crashSuffix = replayData.wasCrash ? ' · IMPACT' : '';
      dom.replayMeta.textContent = `${courseLabel} · ${spec.short}${driverSuffix}${crashSuffix}`;
    }

    overlayOpen = true;
    dom.overlay.classList.add('hidden');
    if (dom.replayBar) dom.replayBar.classList.remove('hidden');
    if (dom.replayKeyHud) dom.replayKeyHud.classList.remove('hidden');
    syncBodyState();
    audio.update(0.15, 0, 0, false, 0, spec.audioPitch, Boolean(spec.isRally));
    clearInputKeys();

    renderReplayAtCurrentTime(0);
    replayState.rafId = requestAnimationFrame(replayFrameLoop);
  }

  function closeReplay(reopenOverlay = true) {
    if (!replayState.active) return;
    replayState.active = false;
    if (replayState.rafId) {
      cancelAnimationFrame(replayState.rafId);
      replayState.rafId = null;
    }
    if (dom.replayBar) dom.replayBar.classList.add('hidden');
    if (dom.replayKeyHud) dom.replayKeyHud.classList.add('hidden');
    const returnTab = replayState.returnTab;
    replayState.returnTab = null;
    if (reopenOverlay) {
      overlayOpen = true;
      dom.overlay.classList.remove('hidden');
      if (returnTab) setModalTab(returnTab);
      syncBodyState();
      renderIdleFrame();
    }
  }

  function toggleReplayPlay() {
    if (!replayState.active) return;
    if (!replayState.playing && replayState.time >= replayState.duration - 0.02) {
      replayState.time = 0;
      replayState.cam = null;
    }
    replayState.playing = !replayState.playing;
    replayState.lastNow = performance.now();
    syncReplayUI();
    if (replayState.playing && !replayState.rafId) {
      replayState.rafId = requestAnimationFrame(replayFrameLoop);
    }
  }

  function setReplaySpeed(spd) {
    if (!replayState.active) return;
    replayState.speed = spd;
    syncReplayUI();
  }

  function toggleReplayCam() {
    if (!replayState.active) return;
    replayState.camMode = replayState.camMode === 'TV' ? 'CHASE' : 'TV';
    replayState.cam = null;
    renderReplayAtCurrentTime(0);
  }

  // ==========================================================================
  // INPUT LISTENERS, BUTTON BINDINGS & MAIN LOOP
  // ==========================================================================
  function bindKey(e, isDown) {
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
      if (activeEl !== dom.replayScrub) {
        if (isDown && e.code === 'Escape') activeEl.blur();
        return;
      }
    }
    if (isDown) {
      try { audio.init(); } catch {}
    }
    const code = e.code;

    // Instant Replay keyboard transport controls
    if (replayState.active) {
      if (!isDown) return;
      if (code === 'Escape') {
        e.preventDefault();
        closeReplay(true);
      } else if (code === 'Space' && !e.repeat) {
        e.preventDefault();
        toggleReplayPlay();
      } else if (code === 'KeyC' && !e.repeat) {
        e.preventDefault();
        toggleReplayCam();
      } else if (code === 'ArrowLeft') {
        e.preventDefault();
        replayState.time = Math.max(0, replayState.time - 1.0);
        replayState.cam = null;
        renderReplayAtCurrentTime(0);
      } else if (code === 'ArrowRight') {
        e.preventDefault();
        replayState.time = Math.min(replayState.duration, replayState.time + 1.0);
        replayState.cam = null;
        renderReplayAtCurrentTime(0);
      }
      return;
    }

    if (code === 'KeyW' || code === 'ArrowUp') {
      keys.up = isDown;
      if (!overlayOpen && code === 'ArrowUp') e.preventDefault();
    }
    if (code === 'KeyS' || code === 'ArrowDown') {
      keys.down = isDown;
      if (!overlayOpen && code === 'ArrowDown') e.preventDefault();
    }
    if (code === 'KeyA' || code === 'ArrowLeft') {
      keys.left = isDown;
      if (!overlayOpen && code === 'ArrowLeft') e.preventDefault();
    }
    if (code === 'KeyD' || code === 'ArrowRight') {
      keys.right = isDown;
      if (!overlayOpen && code === 'ArrowRight') e.preventDefault();
    }
    if (code === 'Space') {
      if (!overlayOpen) {
        keys.handbrake = isDown;
        e.preventDefault();
      } else if (isDown && !e.repeat && document.activeElement === document.body) {
        e.preventDefault();
        launchGame(true);
        return;
      }
    }

    if (!isDown || e.repeat) return;

    if (!(overlayOpen && activeModalTab === 'LEADERBOARD')) {
      const digitMap = {
        Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4,
        Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8, Digit0: 9
      };
      if (Object.prototype.hasOwnProperty.call(digitMap, code)) {
        const key = CAR_ORDER[digitMap[code]];
        if (key) selectCar(key, !overlayOpen);
      }
    }

    if (code === 'KeyT') {
      setWeather(!isRain, !overlayOpen);
    } else if (code === 'KeyL') {
      if (overlayOpen && activeModalTab === 'LEADERBOARD') {
        setModalTab('SETUP');
      } else {
        openPauseMenu('Online Standings', 'LEADERBOARD', 'LEADERBOARD');
      }
    } else if (code === 'KeyR') {
      dom.resultBanner.classList.remove('visible', 'crash');
      resetRun();
      launchGame(false);
      showBannerToast('Quick Restart', 'Hold Gas to Launch', 1400);
    } else if (code === 'KeyM') {
      const nextMode = gameMode === MODE_TA
        ? MODE_BATTLE
        : (gameMode === MODE_BATTLE ? MODE_DAILY : (gameMode === MODE_DAILY ? MODE_UNLIM : MODE_TA));
      setMode(nextMode, !overlayOpen);
    } else if (code === 'Escape' || code === 'KeyP') {
      if (overlayOpen && !runFinished && !runCrashed && hasLaunchedOnce) {
        launchGame(false);
      } else if (!overlayOpen) {
        openPauseMenu('Paused', 'MIDNIGHT TOUGE', 'SETUP');
      }
    } else if (code === 'Enter' && overlayOpen) {
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      if (activeTag !== 'BUTTON') {
        e.preventDefault();
        launchGame(true);
      }
    }
  }

  window.addEventListener('keydown', (e) => bindKey(e, true));
  window.addEventListener('keyup', (e) => bindKey(e, false));
  window.addEventListener('blur', clearInputKeys);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInputKeys();
  });

  function bindBtn(el, handler) {
    if (!el) return;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      try { audio.init(); } catch {}
      handler();
      el.blur();
    });
  }

  async function handleGoogleSignIn(e) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    if (authBusy) return;
    authBusy = true;
    authError = '';
    renderAuthBar();

    try {
      const cred = await signInWithGoogle();
      const signedInUser = (cred && cred.user) || auth.currentUser || null;
      if (signedInUser) {
        currentUser = signedInUser;
        if (!loadStorage(CALLSIGN_STORAGE_KEY, null)) {
          const preferred = signedInUser.displayName ? signedInUser.displayName.split(' ')[0] : 'DRIVER';
          driverCallsign = sanitizeDriverName(preferred, 'DRIVER');
        }
      }
      authError = '';
      renderAuthBar();
      updateHudStaticMode();
      if (overlayOpen && activeModalTab === 'LEADERBOARD') {
        renderLeaderboardUI();
      }
      if (signedInUser && pendingOnlineRun) {
        const toPost = pendingOnlineRun;
        pendingOnlineRun = null;
        await postOnlineRun(toPost, toPost.ghostFrames || null, toPost.replayFrames || null);
      }
    } catch (err) {
      authError = formatAuthError(err);
      console.error('Google sign-in failed:', err);
    } finally {
      authBusy = false;
      renderAuthBar();
    }
  }

  function syncMuteLabels(muted) {
    if (dom.btnMute) dom.btnMute.textContent = muted ? 'SFX Off' : 'SFX On';
  }

  bindBtn(dom.tabSetup, () => setModalTab('SETUP'));
  bindBtn(dom.tabCustom, () => setModalTab('CUSTOM'));
  bindBtn(dom.tabLeaderboard, () => setModalTab('LEADERBOARD'));
  bindBtn(dom.btnOpenCustomFromGarage, () => setModalTab('CUSTOM'));
  bindBtn(dom.btnCustomPrevCar, () => {
    const idx = CAR_ORDER.indexOf(selectedCarKey);
    const prevKey = CAR_ORDER[(idx - 1 + CAR_ORDER.length) % CAR_ORDER.length];
    selectCar(prevKey, false);
  });
  bindBtn(dom.btnCustomNextCar, () => {
    const idx = CAR_ORDER.indexOf(selectedCarKey);
    const nextKey = CAR_ORDER[(idx + 1) % CAR_ORDER.length];
    selectCar(nextKey, false);
  });
  bindBtn(dom.btnResetCustom, () => resetCarBuild(selectedCarKey));
  bindBtn(dom.btnResultBoard, () => setModalTab('LEADERBOARD'));
  if (dom.btnResultSignIn) dom.btnResultSignIn.addEventListener('click', handleGoogleSignIn);
  if (dom.btnGoogleSignIn) dom.btnGoogleSignIn.addEventListener('click', handleGoogleSignIn);
  bindBtn(dom.btnGoogleSignOut, async () => {
    try {
      await signOutUser();
      authError = '';
      latestRunId = null;
      resetClearArm();
      resetAdminArm();
      renderAuthBar();
    } catch (err) {
      console.error('Sign-out failed:', err);
    }
  });
  bindBtn(dom.btnLeaderboardHud, () => openPauseMenu('Online Standings', 'LEADERBOARD', 'LEADERBOARD'));

  if (dom.inputCallsign) {
    const commitCallsign = () => {
      driverCallsign = sanitizeDriverName(dom.inputCallsign.value, 'DRIVER');
      dom.inputCallsign.value = driverCallsign;
      saveStorage(CALLSIGN_STORAGE_KEY, driverCallsign);
      renderAuthBar();
    };
    dom.inputCallsign.addEventListener('blur', commitCallsign);
    dom.inputCallsign.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        commitCallsign();
        dom.inputCallsign.blur();
      }
    });
  }

  bindBtn(dom.btnLbSortTime, () => { lbSortBy = 'TIME'; renderLeaderboardUI(); });
  bindBtn(dom.btnLbSortDrift, () => { lbSortBy = 'DRIFT'; renderLeaderboardUI(); });
  bindBtn(dom.btnLbScopeAll, () => { lbScope = 'ALL'; renderLeaderboardUI(); });
  bindBtn(dom.btnLbScopePlayer, () => { lbScope = 'PLAYER'; renderLeaderboardUI(); });
  bindBtn(dom.btnLbClear, async () => {
    if (!currentUser) return;
    if (!clearArmed) {
      clearArmed = true;
      dom.btnLbClear.classList.add('armed');
      dom.btnLbClear.textContent = 'Confirm Delete?';
      if (clearArmTimer) clearTimeout(clearArmTimer);
      clearArmTimer = setTimeout(resetClearArm, 3000);
      return;
    }
    resetClearArm();
    try {
      await deleteUserCourseEntries(currentUser, lbCourseKey, CAR_ORDER);
      clearCourseCarGhosts(lbCourseKey);
      for (const cKey of CAR_ORDER) {
        delete lbReplayCache[`${currentUser.uid}_${lbCourseKey}_${cKey}`];
      }
      latestRunId = null;
      updateHudStaticMode();
      renderLeaderboardUI();
    } catch (err) {
      console.error('Failed to delete personal course entries:', err);
    }
  });

  bindBtn(dom.btnLbAdminReset, async () => {
    if (!isCurrentUserAdmin(currentUser)) return;
    if (!adminResetArmed) {
      adminResetArmed = true;
      dom.btnLbAdminReset.classList.add('armed');
      dom.btnLbAdminReset.textContent = 'Confirm Reset?';
      if (adminResetTimer) clearTimeout(adminResetTimer);
      adminResetTimer = setTimeout(resetAdminArm, 3000);
      return;
    }
    resetAdminArm();
    try {
      await adminResetCourseLeaderboard(lbCourseKey);
      for (const cKey of CAR_ORDER) {
        delete wrGhostCache[`${lbCourseKey}::${cKey}`];
      }
      for (const key of Object.keys(lbReplayCache)) {
        if (key.includes(`_${lbCourseKey}_`)) delete lbReplayCache[key];
      }
      latestRunId = null;
      updateHudStaticMode();
      renderLeaderboardUI();
    } catch (err) {
      console.error('Failed to reset course leaderboard:', err);
    }
  });

  bindBtn(dom.cardTimeAttack, () => { if (gameMode !== MODE_TA) setMode(MODE_TA, false); });
  bindBtn(dom.cardBattle, () => { if (gameMode !== MODE_BATTLE) setMode(MODE_BATTLE, false); });
  bindBtn(dom.cardDaily, () => { if (gameMode !== MODE_DAILY) setMode(MODE_DAILY, false); });
  bindBtn(dom.cardUnlimited, () => { if (gameMode !== MODE_UNLIM) setMode(MODE_UNLIM, false); });
  bindBtn(dom.btnRerollBattle, () => {
    ensureBattleStage(true);
    dom.resultBanner.classList.remove('visible', 'crash');
    resetRun();
  });

  for (const cKey of COURSE_ORDER) {
    bindBtn(dom[`btnTrack${cKey}`], () => selectCourse(cKey, false));
  }
  bindBtn(dom.btnTrackHud, () => {
    if (gameMode === MODE_BATTLE) {
      ensureBattleStage(true);
      dom.resultBanner.classList.remove('visible', 'crash');
      resetRun();
      showBannerToast(`New Rival Pass`, activeCourse.name, 1600);
      return;
    }
    if (gameMode === MODE_DAILY) {
      showBannerToast(
        `Daily · ${activeCourse.name}`,
        `Next map in ${formatDailyCountdown(getMsUntilNextDailyReset())} · Press M to switch mode`,
        1800
      );
      return;
    }
    const nextIdx = (COURSE_ORDER.indexOf(selectedCourseKey) + 1) % COURSE_ORDER.length;
    selectCourse(COURSE_ORDER[nextIdx], true);
  });

  bindBtn(dom.btnWeatherDry, () => setWeather(false));
  bindBtn(dom.btnWeatherRain, () => setWeather(true));
  bindBtn(dom.btnPaceOn, () => setPaceNotes(true));
  bindBtn(dom.btnPaceOff, () => setPaceNotes(false));
  bindBtn(dom.btnGhostPB, () => toggleGhostPref('PB'));
  bindBtn(dom.btnGhostWR, () => toggleGhostPref('WR'));
  bindBtn(dom.btnGfxHigh, () => setGraphicsQuality('HIGH', true, false));
  bindBtn(dom.btnGfxLow, () => setGraphicsQuality('LOW', true, false));
  bindBtn(dom.btnGfxHud, () => setGraphicsQuality(gfxQuality === 'LOW' ? 'HIGH' : 'LOW', true, true));
  bindBtn(dom.btnDamageOn, () => setDamageEnabled(true, false));
  bindBtn(dom.btnDamageOff, () => setDamageEnabled(false, false));

  bindBtn(dom.btnWatchReplay, () => {
    replayState.returnTab = null;
    openReplay();
  });
  bindBtn(dom.btnReplayPlay, () => toggleReplayPlay());
  bindBtn(dom.btnReplayCam, () => toggleReplayCam());
  bindBtn(dom.btnReplayClose, () => closeReplay(true));
  for (const btn of replaySpeedBtns) {
    bindBtn(btn, () => setReplaySpeed(Number(btn.getAttribute('data-replay-speed')) || 1));
  }
  if (dom.replayScrub) {
    dom.replayScrub.addEventListener('input', () => {
      if (!replayState.active || replayState.duration <= 0) return;
      const frac = Math.max(0, Math.min(1, Number(dom.replayScrub.value) / 1000));
      const nextT = frac * replayState.duration;
      if (Math.abs(nextT - replayState.time) > 0.35) replayState.cam = null;
      replayState.time = nextT;
      replayState.playing = false;
      renderReplayAtCurrentTime(0);
    });
  }

  bindBtn(dom.btnCarHud, () => {
    const nextIdx = (CAR_ORDER.indexOf(selectedCarKey) + 1) % CAR_ORDER.length;
    selectCar(CAR_ORDER[nextIdx], true);
  });
  bindBtn(dom.btnWeatherHud, () => setWeather(!isRain, true));

  bindBtn(dom.btnStartRun, () => launchGame(true));

  bindBtn(dom.btnMute, () => syncMuteLabels(audio.toggleMute()));
  bindBtn(dom.btnMenu, () => openPauseMenu('Paused', 'MIDNIGHT TOUGE', 'SETUP'));

  // Kill any previously running game loop before starting
  if (window.__tougeRafId) {
    cancelAnimationFrame(window.__tougeRafId);
    window.__tougeRafId = null;
  }

  let lastFrameTime = performance.now();
  let accumulator = 0;

  function renderIdleFrame() {
    if (replayState.active || !activeNodes || activeNodes.length < 2) return;
    renderWorld(0);
    renderMinimap();
    updateHudTelemetry();
    renderCarStatusHud(true);
  }

  function ensureLoopRunning() {
    if (window.__tougeRafId) return;
    lastFrameTime = performance.now();
    accumulator = 0;
    window.__tougeRafId = requestAnimationFrame(frame);
  }

  function frame(now) {
    if (overlayOpen) {
      window.__tougeRafId = null;
      return;
    }

    const rawMs = Math.max(0, now - lastFrameTime);
    const elapsed = Math.min(0.05, rawMs / 1000);
    lastFrameTime = now;
    accumulator += elapsed;

    // Sustained-lag auto-optimizer: if High GFX drops under ~29fps for ~3s, drop to Low automatically
    if (runStarted && !gfxUserPinned && gfxQuality === 'HIGH' && rawMs > 0 && rawMs < 250) {
      perfMonitor.emaMs = perfMonitor.emaMs * 0.92 + rawMs * 0.08;
      if (perfMonitor.emaMs > 34) {
        perfMonitor.slowFrames++;
        if (perfMonitor.slowFrames >= 180) {
          setGraphicsQuality('LOW', false, false);
          showBannerToast('Performance Mode', 'Auto-Switched to Low Graphics', 2200);
        }
      } else if (perfMonitor.slowFrames > 0) {
        perfMonitor.slowFrames = Math.max(0, perfMonitor.slowFrames - 2);
      }
    }

    let subSteps = 0;
    while (accumulator >= FIXED_DT && subSteps < 6) {
      stepPhysics(FIXED_DT);
      accumulator -= FIXED_DT;
      subSteps++;
    }

    frameCounter++;
    const alpha = Math.min(1, accumulator / FIXED_DT);
    renderWorld(alpha);
    const miniStride = gfxQuality === 'LOW' ? 4 : 2;
    if (frameCounter % miniStride === 0) renderMinimap();
    updateHudTelemetry();

    if (!overlayOpen) {
      window.__tougeRafId = requestAnimationFrame(frame);
    } else {
      window.__tougeRafId = null;
    }
  }

  initialized = true;
  resetRun();
  refreshOverlayRecords();

  // Start live public online leaderboard subscription & #1 WR Ghost lookup for the active course
  ensureCourseSubscription(getActiveCourseId());
  ensureWorldRecordGhost(getActiveCourseId(), selectedCarKey);
  ensureWorldRecordGhost(dailyCourseId, selectedCarKey);

  // Live 1s countdown updater & automatic UTC midnight rollover detector for Daily Map
  if (window.__tougeDailyInterval) clearInterval(window.__tougeDailyInterval);
  window.__tougeDailyInterval = setInterval(syncDailyClock, 1000);

  // Track Google Auth readiness and sync user callsign + online PB displays
  subscribeToAuth((user) => {
    authReady = true;
    currentUser = user || null;
    if (user) {
      authError = '';
      if (!loadStorage(CALLSIGN_STORAGE_KEY, null)) {
        const preferred = user.displayName ? user.displayName.split(' ')[0] : 'DRIVER';
        driverCallsign = sanitizeDriverName(preferred, 'DRIVER');
      }
    }
    renderAuthBar();
    updateHudStaticMode();
    if (overlayOpen && activeModalTab === 'LEADERBOARD') {
      renderLeaderboardUI();
    }
  });

  // Support ?autostart=1 for immediate launch into gameplay
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('autostart') === '1') {
    launchGame(false);
  } else {
    syncBodyState();
    renderIdleFrame();
  }
