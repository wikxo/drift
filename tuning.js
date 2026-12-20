// ============================================================================
// MIDNIGHT TOUGE — CAR CUSTOMIZING & TUNING ENGINE (PURE ES MODULE)
// Handles per-car mechanical setups (Suspension, Tires, Transmission) and
// visual/aero mod parts (Body Kit, Rear Wing, Hood, Paint, Underglow).
// ============================================================================

export const TUNING_STORAGE_KEY = 'touge_car_custom_v1';

export const SUSPENSION_OPTIONS = [
  {
    id: 'STOCK',
    label: 'Stock',
    short: 'Factory',
    desc: 'Balanced OEM spring & damper rates',
    turnRateMult: 1.0,
    steerRateMult: 1.0,
    latGripMult: 1.0,
    slideGripDropMult: 1.0,
    hbGripMult: 1.0,
    driftKickMult: 1.0,
    rollScaleMult: 1.0
  },
  {
    id: 'STREET_COIL',
    label: 'Coilovers',
    short: 'Street',
    desc: 'Lowered stance · sharper turn-in & less roll',
    turnRateMult: 1.05,
    steerRateMult: 1.08,
    latGripMult: 1.04,
    slideGripDropMult: 0.96,
    hbGripMult: 1.0,
    driftKickMult: 1.02,
    rollScaleMult: 0.74
  },
  {
    id: 'TRACK_STIFF',
    label: 'Track Stiff',
    short: 'Circuit',
    desc: 'Razor apex response · minimal body roll',
    turnRateMult: 1.09,
    steerRateMult: 1.15,
    latGripMult: 1.08,
    slideGripDropMult: 0.90,
    hbGripMult: 1.05,
    driftKickMult: 0.94,
    rollScaleMult: 0.50
  },
  {
    id: 'DRIFT_ANGLE',
    label: 'Drift Spec',
    short: 'Angle Kit',
    desc: 'High steering lock · effortless deep touge slides',
    turnRateMult: 1.06,
    steerRateMult: 1.14,
    latGripMult: 0.97,
    slideGripDropMult: 1.16,
    hbGripMult: 0.84,
    driftKickMult: 1.24,
    rollScaleMult: 1.12
  }
];

export const TIRE_OPTIONS = [
  {
    id: 'STREET',
    label: 'Street',
    short: 'All-Season',
    desc: 'Balanced dry & wet touge compound',
    latGripMult: 1.0,
    brakeMult: 1.0,
    accelMult: 1.0,
    slideGripDropMult: 1.0,
    driftKickMult: 1.0,
    wetRetentionDelta: 0
  },
  {
    id: 'SEMI_SLICK',
    label: 'Semi-Slick',
    short: '200TW',
    desc: 'Strong dry grip & braking · slight wet trade-off',
    latGripMult: 1.10,
    brakeMult: 1.07,
    accelMult: 1.03,
    slideGripDropMult: 0.94,
    driftKickMult: 0.96,
    wetRetentionDelta: -0.05
  },
  {
    id: 'FULL_SLICK',
    label: 'Racing Slick',
    short: 'Max Dry',
    desc: 'Extreme dry cornering · slippery in rain',
    latGripMult: 1.18,
    brakeMult: 1.13,
    accelMult: 1.06,
    slideGripDropMult: 0.86,
    driftKickMult: 0.90,
    wetRetentionDelta: -0.14
  },
  {
    id: 'WET_RAIN',
    label: 'Rain Tread',
    short: 'Full Wet',
    desc: 'Deep grooves for dominant wet-surface traction',
    latGripMult: 0.96,
    brakeMult: 1.03,
    accelMult: 1.0,
    slideGripDropMult: 0.95,
    driftKickMult: 0.96,
    wetRetentionDelta: 0.16
  },
  {
    id: 'DRIFT_HARD',
    label: 'Drift Hard',
    short: 'Long Slide',
    desc: 'Hard rear compound for huge sustained drift angles',
    latGripMult: 0.90,
    brakeMult: 0.96,
    accelMult: 0.99,
    slideGripDropMult: 1.24,
    driftKickMult: 1.18,
    wetRetentionDelta: -0.04
  }
];

export const TRANSMISSION_OPTIONS = [
  {
    id: 'STOCK',
    label: 'Stock',
    short: 'OEM',
    desc: 'Factory gear ratios & final drive',
    accelMult: 1.0,
    maxSpeedMult: 1.0,
    audioPitchMult: 1.0,
    shiftPopBoost: false
  },
  {
    id: 'CLOSE_RATIO',
    label: 'Close-Ratio',
    short: 'Touge',
    desc: 'Short gears · explosive hairpin exit, lower Vmax',
    accelMult: 1.10,
    maxSpeedMult: 0.95,
    audioPitchMult: 1.05,
    shiftPopBoost: false
  },
  {
    id: 'LONG_GEAR',
    label: 'Long-Ratio',
    short: 'Top End',
    desc: 'Tall final drive · higher Vmax on fast straights',
    accelMult: 0.94,
    maxSpeedMult: 1.08,
    audioPitchMult: 0.95,
    shiftPopBoost: false
  },
  {
    id: 'SEQ_RACE',
    label: 'Sequential',
    short: 'Dog-Box',
    desc: 'Motorsport rapid shifts · stronger accel & top speed',
    accelMult: 1.07,
    maxSpeedMult: 1.03,
    audioPitchMult: 1.04,
    shiftPopBoost: true
  }
];

export const BODYKIT_OPTIONS = [
  {
    id: 'STOCK',
    label: 'Stock Body',
    short: 'OEM',
    desc: 'Clean factory body lines',
    downforceAdd: 0,
    latGripMult: 1.0,
    turnRateMult: 1.0,
    dragMult: 1.0,
    visualWidthAdd: 0
  },
  {
    id: 'LIP_KIT',
    label: 'Street Lip',
    short: 'Splitter',
    desc: 'Carbon front chin splitter & side skirts',
    downforceAdd: 45,
    latGripMult: 1.015,
    turnRateMult: 1.01,
    dragMult: 1.01,
    visualWidthAdd: 0.4
  },
  {
    id: 'WIDEBODY',
    label: 'Widebody',
    short: 'Overfender',
    desc: 'Flared wide arches, wider track & deep splitter',
    downforceAdd: 85,
    latGripMult: 1.045,
    turnRateMult: 1.02,
    dragMult: 1.025,
    visualWidthAdd: 2.2
  },
  {
    id: 'GT_AERO',
    label: 'GT Aero',
    short: 'Time-Attack',
    desc: 'Widebody + front canards + rear diffuser fins',
    downforceAdd: 145,
    latGripMult: 1.06,
    turnRateMult: 1.035,
    dragMult: 1.045,
    visualWidthAdd: 2.5
  }
];

export const WING_OPTIONS = [
  {
    id: 'STOCK',
    label: 'Stock',
    short: 'OEM',
    desc: 'Factory decklid or standard spoiler',
    downforceAdd: 0,
    maxSpeedMult: 1.0,
    dragMult: 1.0
  },
  {
    id: 'DUCKTAIL',
    label: 'Ducktail',
    short: 'Lip',
    desc: 'Low-drag integrated rear lip spoiler',
    downforceAdd: 40,
    maxSpeedMult: 0.996,
    dragMult: 1.01
  },
  {
    id: 'GT_CARBON',
    label: 'GT Carbon',
    short: 'GT Wing',
    desc: 'Wide carbon blade with twin aluminum uprights',
    downforceAdd: 145,
    maxSpeedMult: 0.985,
    dragMult: 1.035
  },
  {
    id: 'TIME_ATTACK',
    label: 'Big Wing',
    short: 'Dual Aero',
    desc: 'Oversized swan-neck wing · peak rear stability',
    downforceAdd: 240,
    maxSpeedMult: 0.972,
    dragMult: 1.06
  }
];

export const HOOD_OPTIONS = [
  { id: 'STOCK', label: 'Stock', short: 'OEM' },
  { id: 'CARBON', label: 'Carbon', short: 'CF' },
  { id: 'VENTED', label: 'Vented CF', short: 'Louvres' }
];

export const PAINT_OPTIONS = [
  { id: 'STOCK', label: 'Factory', body: null, roof: null, swatch: 'linear-gradient(135deg, #e2e8f0 0%, #475569 100%)' },
  { id: 'PEARL', label: 'Pearl White', body: '#f1f5f9', roof: '#dce4ef', swatch: '#f1f5f9' },
  { id: 'MIDNIGHT', label: 'Midnight', body: '#1e293b', roof: '#0f172a', swatch: '#1e293b' },
  { id: 'CRIMSON', label: 'Crimson', body: '#dc2626', roof: '#991b1b', swatch: '#dc2626' },
  { id: 'SUNBURST', label: 'Sunburst', body: '#f59e0b', roof: '#b45309', swatch: '#f59e0b' },
  { id: 'COBALT', label: 'Bayside', body: '#2563eb', roof: '#1d4ed8', swatch: '#2563eb' },
  { id: 'EMERALD', label: 'Emerald', body: '#059669', roof: '#065f46', swatch: '#059669' },
  { id: 'VIOLET', label: 'Midnight Purple', body: '#7c3aed', roof: '#4c1d95', swatch: '#7c3aed' }
];

export const UNDERGLOW_OPTIONS = [
  { id: 'NONE', label: 'Off', color: null, rgb: null, swatch: 'transparent' },
  { id: 'CYAN', label: 'Cyan', color: '#38bdf8', rgb: [56, 189, 248], swatch: '#38bdf8' },
  { id: 'AMBER', label: 'Amber', color: '#f59e0b', rgb: [245, 158, 11], swatch: '#f59e0b' },
  { id: 'CRIMSON', label: 'Crimson', color: '#ef4444', rgb: [239, 68, 68], swatch: '#ef4444' },
  { id: 'VIOLET', label: 'Violet', color: '#a855f7', rgb: [168, 85, 247], swatch: '#a855f7' },
  { id: 'EMERALD', label: 'Acid Green', color: '#10b981', rgb: [16, 185, 129], swatch: '#10b981' },
  { id: 'WHITE', label: 'Ice White', color: '#e2e8f0', rgb: [226, 232, 240], swatch: '#e2e8f0' }
];

export function createDefaultCarBuild() {
  return {
    suspension: 'STOCK',
    tires: 'STREET',
    transmission: 'STOCK',
    bodykit: 'STOCK',
    wing: 'STOCK',
    hood: 'STOCK',
    paint: 'STOCK',
    underglow: 'NONE'
  };
}

function findOption(list, id) {
  return list.find((o) => o.id === id) || list[0];
}

export function sanitizeCarBuild(raw) {
  const def = createDefaultCarBuild();
  if (!raw || typeof raw !== 'object') return def;
  return {
    suspension: findOption(SUSPENSION_OPTIONS, raw.suspension).id,
    tires: findOption(TIRE_OPTIONS, raw.tires).id,
    transmission: findOption(TRANSMISSION_OPTIONS, raw.transmission).id,
    bodykit: findOption(BODYKIT_OPTIONS, raw.bodykit).id,
    wing: findOption(WING_OPTIONS, raw.wing).id,
    hood: findOption(HOOD_OPTIONS, raw.hood).id,
    paint: findOption(PAINT_OPTIONS, raw.paint).id,
    underglow: findOption(UNDERGLOW_OPTIONS, raw.underglow).id
  };
}

export function sanitizeCustomStore(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [carKey, build] of Object.entries(raw)) {
    if (typeof carKey === 'string' && carKey.length > 0 && carKey.length <= 16) {
      out[carKey] = sanitizeCarBuild(build);
    }
  }
  return out;
}

export function hasCustomMods(build) {
  const b = sanitizeCarBuild(build);
  const d = createDefaultCarBuild();
  return Object.keys(d).some((k) => b[k] !== d[k]);
}

export function getUnderglowSpec(underglowId) {
  return findOption(UNDERGLOW_OPTIONS, underglowId);
}

export function getPaintSpec(paintId) {
  return findOption(PAINT_OPTIONS, paintId);
}

export function getBuildSummary(build) {
  const b = sanitizeCarBuild(build);
  const parts = [];
  if (b.suspension !== 'STOCK') parts.push(findOption(SUSPENSION_OPTIONS, b.suspension).label);
  if (b.tires !== 'STREET') parts.push(findOption(TIRE_OPTIONS, b.tires).label);
  if (b.transmission !== 'STOCK') parts.push(findOption(TRANSMISSION_OPTIONS, b.transmission).label);
  if (b.bodykit !== 'STOCK') parts.push(findOption(BODYKIT_OPTIONS, b.bodykit).label);
  if (b.wing !== 'STOCK') parts.push(findOption(WING_OPTIONS, b.wing).label);
  if (b.hood !== 'STOCK') parts.push(findOption(HOOD_OPTIONS, b.hood).label);
  if (b.paint !== 'STOCK') parts.push(findOption(PAINT_OPTIONS, b.paint).label);
  if (b.underglow !== 'NONE') parts.push(`${findOption(UNDERGLOW_OPTIONS, b.underglow).label} Glow`);
  return parts.length > 0 ? parts.join(' · ') : 'Factory Stock Spec';
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Pure derivation: combines a base CAR_PRESETS spec with a player's custom
 * tuning & visual build, returning an effective spec without mutating baseSpec.
 */
export function applyTuningToSpec(baseSpec, rawBuild) {
  if (!baseSpec) return null;
  const build = sanitizeCarBuild(rawBuild);

  const susp = findOption(SUSPENSION_OPTIONS, build.suspension);
  const tire = findOption(TIRE_OPTIONS, build.tires);
  const trans = findOption(TRANSMISSION_OPTIONS, build.transmission);
  const kit = findOption(BODYKIT_OPTIONS, build.bodykit);
  const wing = findOption(WING_OPTIONS, build.wing);
  const paint = findOption(PAINT_OPTIONS, build.paint);
  const glow = findOption(UNDERGLOW_OPTIONS, build.underglow);

  // Bikes don't sprout 4-wheel widebody arches, though they still benefit from suspension/tires/trans/paint/glow
  const isBike = Boolean(baseSpec.isBike);
  const kitDf = isBike ? 0 : kit.downforceAdd;
  const kitLat = isBike ? 1.0 : kit.latGripMult;
  const kitTurn = isBike ? 1.0 : kit.turnRateMult;
  const kitDrag = isBike ? 1.0 : kit.dragMult;
  const wingDf = isBike ? Math.round(wing.downforceAdd * 0.25) : wing.downforceAdd;
  const wingMaxSpd = isBike ? 1.0 : wing.maxSpeedMult;
  const wingDrag = isBike ? 1.0 : wing.dragMult;

  const maxSpeed = Math.round(baseSpec.maxSpeed * trans.maxSpeedMult * wingMaxSpd);
  const accel = Math.round(baseSpec.accel * trans.accelMult * tire.accelMult);
  const brakePower = Math.round(baseSpec.brakePower * tire.brakeMult);
  const turnRate = Number((baseSpec.turnRate * susp.turnRateMult * kitTurn).toFixed(3));
  const steerRate = Number((baseSpec.steerRate * susp.steerRateMult).toFixed(2));
  const latGrip = Math.round(baseSpec.latGrip * susp.latGripMult * tire.latGripMult * kitLat);
  const slideGripDrop = Math.round(baseSpec.slideGripDrop * susp.slideGripDropMult * tire.slideGripDropMult);
  const hbGrip = Math.round(baseSpec.hbGrip * susp.hbGripMult);
  const driftKick = Number((baseSpec.driftKick * susp.driftKickMult * tire.driftKickMult).toFixed(3));
  const downforce = Math.round((baseSpec.downforce || 0) + kitDf + wingDf);
  const wetGripRetention = clamp((baseSpec.wetGripRetention ?? 0.78) + tire.wetRetentionDelta, 0.56, 0.99);
  const audioPitch = Number((baseSpec.audioPitch * trans.audioPitchMult).toFixed(3));
  const topKmh = Math.round(maxSpeed * 0.245);
  const dragMult = Number((kitDrag * wingDrag).toFixed(4));
  const rollScaleMult = susp.rollScaleMult;

  // Derive live garage stat bars (0-100) from base stats + genuine tuning deltas
  const baseSt = baseSpec.stats || { speed: 60, accel: 60, grip: 60, drift: 60 };
  const speedDelta = Math.round(((maxSpeed / Math.max(1, baseSpec.maxSpeed)) - 1) * 105);
  const accelDelta = Math.round(((accel / Math.max(1, baseSpec.accel)) - 1) * 95);
  const gripDelta = Math.round((((latGrip / Math.max(1, baseSpec.latGrip)) - 1) * 75) + ((kitDf + wingDf) / 48));
  const driftDelta = Math.round(
    ((driftKick / Math.max(0.1, baseSpec.driftKick)) - 1) * 48
    + ((slideGripDrop / Math.max(1, baseSpec.slideGripDrop)) - 1) * 32
  );

  const stats = {
    speed: clamp(baseSt.speed + speedDelta, 20, 100),
    accel: clamp(baseSt.accel + accelDelta, 20, 100),
    grip: clamp(baseSt.grip + gripDelta, 20, 100),
    drift: clamp(baseSt.drift + driftDelta, 20, 100)
  };

  return {
    ...baseSpec,
    maxSpeed,
    accel,
    brakePower,
    turnRate,
    steerRate,
    latGrip,
    slideGripDrop,
    hbGrip,
    driftKick,
    downforce,
    wetGripRetention,
    audioPitch,
    topKmh,
    stats,
    bodyColor: paint.body || baseSpec.bodyColor,
    roofColor: paint.roof || baseSpec.roofColor,
    dragMult,
    rollScaleMult,
    shiftPopBoost: trans.shiftPopBoost,
    customBuild: build,
    underglowColor: glow.color,
    underglowRgb: glow.rgb,
    visualWidthAdd: isBike ? 0 : kit.visualWidthAdd
  };
}
