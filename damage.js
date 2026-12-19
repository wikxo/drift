// ============================================================================
// ASSETTO CORSA + BEAMNG-INSPIRED LOCALIZED DAMAGE, AERO & WHEEL SIMULATION
// Pure ES module (zero DOM dependencies) for deterministic physics & unit tests
// ============================================================================

export const DAMAGE_STORAGE_KEY = 'touge_damage_sim_v1';
export const FIRE_FAIL_SECONDS = 10.0;
export const FIRE_SPEED_KMH_THRESHOLD = 300;

const WHEEL_KEYS_CAR = ['fl', 'fr', 'rl', 'rr'];
const WHEEL_KEYS_BIKE = ['fl', 'rl'];

const WHEEL_LABELS_CAR = { fl: 'FL', fr: 'FR', rl: 'RL', rr: 'RR' };
const WHEEL_LABELS_BIKE = { fl: 'FRONT', rl: 'REAR' };

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function makeWheel() {
  return {
    health: 1.0, // Structural tire + rim integrity (<= 0.16 => blown tire)
    susp: 1.0,   // Wishbone / tie-rod / fork alignment integrity (< 0.65 => steering pull)
    wear: 0.0,   // Rubber tread wear (0 = fresh, 1 = bald)
    temp: 52.0,  // Tire surface temp in °C (optimal 65–98°C)
    blown: false
  };
}

export function createCarStatus(isBike = false) {
  return {
    isBike: Boolean(isBike),
    parts: {
      frontAero: 1.0, // Front splitter / front wing / nose fairing
      rearAero: 1.0,  // Rear wing / diffuser / tail cowl
      fenderL: 1.0,   // Left fender & side aero skirt / left fairing
      fenderR: 1.0,   // Right fender & side aero skirt / right fairing
      engine: 1.0,    // Power unit / engine block
      radiator: 1.0,  // Cooling radiator (damage causes engine overheat + steam)
      gearbox: 1.0,   // Transmission / sequential diff
      brakes: 1.0     // Brake hydraulics / calipers
    },
    detached: {
      frontAero: false,
      rearAero: false,
      fenderL: false,
      fenderR: false
    },
    wheels: {
      fl: makeWheel(),
      fr: makeWheel(),
      rl: makeWheel(),
      rr: makeWheel()
    },
    engineTemp: 88.0, // Coolant temp in °C (88–96 optimal, >108 overheating)
    brakeTemp: 190.0, // Brake disc temp in °C
    onFire: false,
    fireTimer: 0,
    fireRemaining: FIRE_FAIL_SECONDS,
    burnedOut: false,
    fireReason: '',
    totalHits: 0,
    lastHitZone: null,
    lastAlert: '',
    alertSeverity: 'info', // 'info' | 'warn' | 'crit'
    alertTimer: 0,
    impactFlash: {
      frontAero: 0,
      rearAero: 0,
      fenderL: 0,
      fenderR: 0,
      engine: 0,
      radiator: 0,
      gearbox: 0,
      fl: 0,
      fr: 0,
      rl: 0,
      rr: 0
    }
  };
}

export function getActiveWheelKeys(status) {
  return status && status.isBike ? WHEEL_KEYS_BIKE : WHEEL_KEYS_CAR;
}

function setAlert(status, label, severity = 'warn', duration = 3.2) {
  // Never overwrite a fresh critical alert with a lower-severity warning in the same frame
  if (status.alertTimer > 2.6 && status.alertSeverity === 'crit' && severity !== 'crit') return;
  status.lastAlert = label;
  status.alertSeverity = severity;
  status.alertTimer = duration;
}

function igniteVehicle(status, reason) {
  if (!status || status.onFire) return false;
  status.onFire = true;
  status.fireTimer = 0;
  status.fireRemaining = FIRE_FAIL_SECONDS;
  status.burnedOut = false;
  status.fireReason = reason || 'CRITICAL DAMAGE';
  if (status.impactFlash) {
    status.impactFlash.engine = 1;
    status.impactFlash.radiator = Math.max(status.impactFlash.radiator || 0, 0.85);
  }
  setAlert(status, 'ENGINE FIRE!', 'crit', 4.5);
  return true;
}

function getStructuralHealthAvg(status) {
  const p = status.parts;
  const w = status.wheels;
  const activeWheels = getActiveWheelKeys(status);
  let wheelAvg = 0;
  for (const wk of activeWheels) {
    wheelAvg += 0.55 * w[wk].health + 0.45 * w[wk].susp;
  }
  wheelAvg /= activeWheels.length;
  const aeroAvg = 0.28 * p.frontAero + 0.28 * p.rearAero + 0.22 * p.fenderL + 0.22 * p.fenderR;
  return 0.34 * aeroAvg + 0.30 * wheelAvg + 0.18 * p.engine + 0.10 * p.radiator + 0.04 * p.gearbox + 0.04 * p.brakes;
}

/**
 * Applies localized mechanical, aerodynamic, fender, and wheel/suspension damage
 * based on the exact local-space impact corner and normal impact speed.
 */
export function applyImpactDamage(status, impact, spec = {}) {
  const result = {
    damaged: false,
    severity: 'none',
    zone: null,
    events: [],
    detachedParts: [],
    ignitedFire: false
  };
  if (!status || !impact) return result;

  const isBike = Boolean(status.isBike || spec.isBike);
  const halfLen = Math.max(8, Number(impact.halfLen) || spec.halfLen || 22);
  const halfWid = Math.max(4, Number(impact.halfWid) || spec.halfWid || 11);
  const vNorm = Math.max(0, Number(impact.vNorm) || 0);
  const scrapeSpeed = Math.max(0, Number(impact.scrapeSpeed) || 0);
  const isScrapeOnly = vNorm <= 26;

  if (isScrapeOnly && scrapeSpeed < 130) return result;

  const nx = clamp((Number(impact.localX) || 0) / halfLen, -1, 1);
  const ny = clamp((Number(impact.localY) || 0) / halfWid, -1, 1);

  const isFront = nx > 0.22;
  const isRear = nx < -0.22;
  const isLeft = ny < -0.18;
  const isRight = ny > 0.18;

  // Aero fragility: open-wheel F1 & track-aero GT3/Hypercars lose wings easier on hard hits
  const aeroFragility = spec.isF1 ? 1.38 : ((spec.isHyper || spec.isGT3) ? 1.16 : 0.94);
  const impactSpeedKmh = Number(impact.impactSpeedKmh) > 0
    ? Number(impact.impactSpeedKmh)
    : (scrapeSpeed * 0.245);
  const hitForce = isScrapeOnly
    ? Math.min(0.11, ((scrapeSpeed - 110) / 900) * 0.065)
    : Math.min(1.65, Math.pow(Math.max(0, vNorm - 22) / 140, 1.24));

  if (hitForce <= 0.008) return result;

  const p = status.parts;
  const w = status.wheels;
  const flash = status.impactFlash;
  const wheelLabels = isBike ? WHEEL_LABELS_BIKE : WHEEL_LABELS_CAR;

  const prevRad = p.radiator;
  const prevGbx = p.gearbox;
  const prevEng = p.engine;
  const prevSusp = { fl: w.fl.susp, fr: w.fr.susp, rl: w.rl.susp, rr: w.rr.susp };

  const damagePart = (key, amt) => {
    if (amt <= 0) return;
    p[key] = clamp(p[key] - amt, 0, 1);
    if (key in flash) flash[key] = Math.max(flash[key], Math.min(1, 0.45 + amt * 2.2));
  };

  const damageWheel = (wk, hAmt, sAmt) => {
    const wh = w[wk];
    if (!wh) return;
    wh.health = clamp(wh.health - hAmt, 0, 1);
    wh.susp = clamp(wh.susp - sAmt, 0, 1);
    flash[wk] = Math.max(flash[wk], Math.min(1, 0.45 + (hAmt + sAmt) * 1.6));
    if (!wh.blown && wh.health <= 0.16) {
      wh.blown = true;
      const lbl = `${wheelLabels[wk] || wk.toUpperCase()} TIRE BLOWN`;
      result.events.push({ type: 'BLOWN', wheel: wk, label: lbl, severity: 'crit' });
      setAlert(status, lbl, 'crit', 4.0);
    } else if (prevSusp[wk] >= 0.60 && wh.susp < 0.60) {
      const lbl = isBike
        ? (wk === 'fl' ? 'FRONT FORK BENT' : 'SWINGARM BENT')
        : `${wheelLabels[wk]} SUSP BENT`;
      result.events.push({ type: 'SUSP', wheel: wk, label: lbl, severity: 'warn' });
      setAlert(status, lbl, 'warn', 3.4);
    }
  };

  // Determine exact impact zone & distribute localized damage
  if (isFront) {
    result.zone = isLeft ? 'FL' : (isRight ? 'FR' : 'FRONT');
    damagePart('frontAero', hitForce * 0.46 * aeroFragility);
    damagePart('radiator', hitForce * (isScrapeOnly ? 0.05 : 0.22));
    damagePart('engine', hitForce * (isScrapeOnly ? 0.02 : 0.11));
    damagePart('brakes', hitForce * 0.14);

    if (isLeft) {
      damagePart('fenderL', hitForce * 0.44);
      damageWheel('fl', hitForce * 0.40, hitForce * 0.36);
    } else if (isRight) {
      damagePart('fenderR', hitForce * 0.44);
      damageWheel(isBike ? 'fl' : 'fr', hitForce * 0.40, hitForce * 0.36);
    } else {
      damagePart('fenderL', hitForce * 0.22);
      damagePart('fenderR', hitForce * 0.22);
      damageWheel('fl', hitForce * 0.26, hitForce * 0.22);
      if (!isBike) damageWheel('fr', hitForce * 0.26, hitForce * 0.22);
    }
  } else if (isRear) {
    result.zone = isLeft ? 'RL' : (isRight ? 'RR' : 'REAR');
    damagePart('rearAero', hitForce * 0.46 * aeroFragility);
    damagePart('gearbox', hitForce * (isScrapeOnly ? 0.04 : 0.20));
    damagePart('engine', hitForce * (isScrapeOnly ? 0.02 : 0.08));

    if (isLeft) {
      damagePart('fenderL', hitForce * 0.36);
      damageWheel('rl', hitForce * 0.42, hitForce * 0.36);
    } else if (isRight) {
      damagePart('fenderR', hitForce * 0.36);
      damageWheel(isBike ? 'rl' : 'rr', hitForce * 0.42, hitForce * 0.36);
    } else {
      damagePart('fenderL', hitForce * 0.20);
      damagePart('fenderR', hitForce * 0.20);
      damageWheel('rl', hitForce * 0.26, hitForce * 0.22);
      if (!isBike) damageWheel('rr', hitForce * 0.26, hitForce * 0.22);
    }
  } else {
    // Pure side swipe / guardrail grind
    const sideLeft = isLeft || (!isRight && ny <= 0);
    result.zone = sideLeft ? 'SIDE_L' : 'SIDE_R';
    damagePart(sideLeft ? 'fenderL' : 'fenderR', hitForce * 0.56);
    if (isBike) {
      damageWheel('fl', hitForce * 0.22, hitForce * 0.20);
      damageWheel('rl', hitForce * 0.22, hitForce * 0.20);
    } else if (sideLeft) {
      damageWheel('fl', hitForce * 0.28, hitForce * 0.24);
      damageWheel('rl', hitForce * 0.24, hitForce * 0.20);
    } else {
      damageWheel('fr', hitForce * 0.28, hitForce * 0.24);
      damageWheel('rr', hitForce * 0.24, hitForce * 0.20);
    }
  }

  // Check aero / fender detachments (triggers flying debris + visible missing parts!)
  const checkDetach = (partKey, threshold, label) => {
    if (!status.detached[partKey] && p[partKey] <= threshold) {
      status.detached[partKey] = true;
      p[partKey] = 0;
      result.detachedParts.push(partKey);
      result.events.push({ type: 'DETACH', part: partKey, label, severity: 'crit' });
      setAlert(status, label, 'crit', 4.0);
    }
  };

  checkDetach(
    'frontAero',
    0.16,
    spec.isF1 ? 'FRONT WING LOST' : (isBike ? 'NOSE FAIRING TORN' : (spec.isGT3 || spec.isHyper ? 'SPLITTER LOST' : 'FRONT BUMPER LOST'))
  );
  checkDetach(
    'rearAero',
    0.16,
    isBike ? 'TAIL COWL LOST' : ((spec.isF1 || spec.isGT3 || spec.isHyper || spec.wing) ? 'REAR WING LOST' : 'REAR BUMPER LOST')
  );
  checkDetach('fenderL', 0.18, isBike ? 'L FAIRING TORN' : 'L FENDER BROKEN');
  checkDetach('fenderR', 0.18, isBike ? 'R FAIRING TORN' : 'R FENDER BROKEN');

  // Mechanical subsystem alerts
  if (prevRad >= 0.48 && p.radiator < 0.48) {
    result.events.push({ type: 'MECH', part: 'radiator', label: 'RADIATOR LEAK', severity: 'warn' });
    setAlert(status, 'RADIATOR LEAK', 'warn', 3.5);
  }
  if (prevGbx >= 0.52 && p.gearbox < 0.52) {
    result.events.push({ type: 'MECH', part: 'gearbox', label: 'GEARBOX DAMAGED', severity: 'warn' });
    setAlert(status, 'GEARBOX DAMAGED', 'warn', 3.5);
  }
  if (prevEng >= 0.50 && p.engine < 0.50) {
    result.events.push({ type: 'MECH', part: 'engine', label: 'ENGINE DAMAGED', severity: 'crit' });
    setAlert(status, 'ENGINE DAMAGED', 'crit', 3.8);
  }

  // Fire only ignites on extreme catastrophic damage:
  // 1) Full-speed 300+ km/h direct wall crash, OR
  // 2) Entire car severely wrecked (structural health <= 24%), OR
  // 3) Engine block completely destroyed (<= 10%)
  if (!status.onFire && !isScrapeOnly) {
    const structHealth = getStructuralHealthAvg(status);
    const isFullSpeedWallSlam = impactSpeedKmh >= FIRE_SPEED_KMH_THRESHOLD && vNorm >= 240;
    let fireReason = null;
    if (isFullSpeedWallSlam) {
      damagePart('engine', 0.45);
      damagePart('radiator', 0.55);
      fireReason = '300+ KM/H WALL IMPACT';
    } else if (structHealth <= 0.24) {
      fireReason = 'TOTAL VEHICLE DAMAGE';
    } else if (p.engine <= 0.10) {
      fireReason = 'ENGINE DESTROYED';
    }
    if (fireReason && igniteVehicle(status, fireReason)) {
      result.ignitedFire = true;
      result.events.push({ type: 'FIRE', part: 'engine', label: 'ENGINE FIRE!', severity: 'crit' });
    }
  }

  if (!isScrapeOnly) {
    status.totalHits++;
    status.lastHitZone = result.zone;
  }

  result.damaged = true;
  result.severity = (result.ignitedFire || result.detachedParts.length > 0 || result.events.some((e) => e.severity === 'crit') || vNorm > 135)
    ? 'crit'
    : (vNorm > 72 ? 'med' : 'light');

  if (result.events.length === 0 && !isScrapeOnly && vNorm > 68) {
    const zoneName = result.zone === 'FL' ? 'FRONT-LEFT IMPACT'
      : (result.zone === 'FR' ? 'FRONT-RIGHT IMPACT'
        : (result.zone === 'RL' ? 'REAR-LEFT IMPACT'
          : (result.zone === 'RR' ? 'REAR-RIGHT IMPACT' : 'BODYWORK DAMAGE')));
    setAlert(status, zoneName, 'warn', 2.4);
  }

  return result;
}

/**
 * Steps Assetto Corsa-style tire temps/wear, brake heat, and BeamNG-style radiator/engine cooling.
 */
export function stepCarStatusThermals(status, telemetry, dt) {
  const out = { ignitedNow: false, burnedOutNow: false };
  if (!status || dt <= 0) return out;

  const speed = Math.max(0, Number(telemetry.speed) || 0);
  const maxSpeed = Math.max(200, Number(telemetry.maxSpeed) || 800);
  const speedNorm = clamp(speed / maxSpeed, 0, 1.15);
  const absSlip = Math.abs(Number(telemetry.slipAngle) || 0);
  const latLoad = clamp(Number(telemetry.steer) || 0, -1, 1); // +right turn loads left tires
  const throttle = Number(telemetry.throttle) > 0 ? 1 : 0;
  const braking = Boolean(telemetry.braking);
  const handbrake = Boolean(telemetry.handbrake);
  const wetness = clamp(Number(telemetry.wetness) || 0, 0, 1);

  const ambientTemp = 34 - wetness * 10;
  const keys = getActiveWheelKeys(status);

  for (const wk of keys) {
    const wh = status.wheels[wk];
    const isRear = wk === 'rl' || wk === 'rr';
    const isLeft = wk === 'fl' || wk === 'rl';
    // Outside wheels carry higher cornering load
    const cornerLoad = status.isBike
      ? Math.abs(latLoad)
      : clamp(0.65 + (isLeft ? latLoad : -latLoad) * 0.55, 0.25, 1.35);

    const slipHeat = absSlip * speedNorm * (isRear ? 34 : 20) * (handbrake && isRear ? 1.55 : 1.0);
    const rollHeat = speedNorm * 4.8 * cornerLoad;
    const brakeHeat = braking && speed > 60 ? (isRear ? 7 : 13) * speedNorm : 0;
    const blownHeat = wh.blown && speed > 45 ? 18 * speedNorm : 0;
    const coolRate = (0.045 + speedNorm * 0.055 + wetness * 0.055) * (wh.temp - ambientTemp);

    wh.temp = clamp(wh.temp + (slipHeat + rollHeat + brakeHeat + blownHeat - coolRate) * dt, ambientTemp, 138);

    // Gradual tread wear during heavy drifting or locked handbrake slides
    if (speed > 80 && (absSlip > 0.14 || (handbrake && isRear) || wh.temp > 106)) {
      const wearRate = (absSlip * 0.0095 + (wh.temp > 106 ? 0.004 : 0) + (handbrake && isRear ? 0.008 : 0))
        * (isRear ? 1.25 : 0.72)
        * (1 - wetness * 0.35);
      wh.wear = clamp(wh.wear + wearRate * dt, 0, 1);
    }
  }

  // Brake disc temperature
  const targetBrakeHeat = braking && speed > 70 ? (420 + speedNorm * 360) : 165;
  const brakeRate = braking ? 1.35 : (0.45 + speedNorm * 0.45);
  status.brakeTemp += (targetBrakeHeat - status.brakeTemp) * Math.min(1, brakeRate * dt);

  // BeamNG-style Radiator & Engine Coolant Thermal Simulation
  const rad = status.parts.radiator;
  const eng = status.parts.engine;
  const healthyTarget = 88 + throttle * 6 + speedNorm * 4;
  if (status.onFire) {
    status.engineTemp = clamp(status.engineTemp + 14.0 * dt, 98, 148);
  } else if (rad < 0.78 || eng < 0.65) {
    const heatGen = ((1 - rad) * 10.5 + (1 - eng) * 5.0) * (0.35 + throttle * 0.95);
    const airflowCool = (0.12 + speedNorm * 0.28) * rad * Math.max(0, status.engineTemp - 86);
    status.engineTemp = clamp(status.engineTemp + (heatGen - airflowCool) * dt, 78, 136);
  } else {
    status.engineTemp += (healthyTarget - status.engineTemp) * Math.min(1, 0.5 * dt);
  }

  // Sustained severe overheating gradually degrades the engine and only ignites once cooked to failure
  if (!status.onFire && status.engineTemp > 116) {
    const cookRate = ((status.engineTemp - 116) / 20) * 0.016;
    status.parts.engine = clamp(status.parts.engine - cookRate * dt, 0.12, 1);
    if (status.engineTemp >= 134 && status.parts.engine <= 0.18) {
      if (igniteVehicle(status, 'CRITICAL OVERHEAT')) {
        out.ignitedNow = true;
      }
    } else if (status.alertTimer <= 0) {
      setAlert(status, 'ENGINE OVERHEATING', 'crit', 2.2);
    }
  }

  // Active engine fire: 10-second burnout countdown until total run failure
  if (status.onFire && !status.burnedOut) {
    status.fireTimer = Math.min(FIRE_FAIL_SECONDS, status.fireTimer + dt);
    status.fireRemaining = Math.max(0, FIRE_FAIL_SECONDS - status.fireTimer);
    status.parts.engine = clamp(status.parts.engine - 0.045 * dt, 0.04, 1);
    if (status.fireTimer >= FIRE_FAIL_SECONDS) {
      status.burnedOut = true;
      status.fireRemaining = 0;
      status.parts.engine = 0;
      setAlert(status, 'VEHICLE BURNED OUT', 'crit', 5.0);
      out.burnedOutNow = true;
    }
  }

  // Decay alert timer & schematic impact flash
  if (status.alertTimer > 0) status.alertTimer = Math.max(0, status.alertTimer - dt);
  for (const k of Object.keys(status.impactFlash)) {
    if (status.impactFlash[k] > 0) {
      status.impactFlash[k] = Math.max(0, status.impactFlash[k] - dt * 2.8);
    }
  }

  return out;
}

/**
 * Evaluates a single tire's temperature-to-grip factor (Assetto Corsa bell curve).
 * Optimal window: 65–98°C gives up to 1.02x; cold < 55°C ~0.96x; overheated > 112°C ~0.90x.
 */
export function getTireTempGripFactor(temp) {
  if (temp < 65) {
    return 0.94 + clamp((temp - 24) / 41, 0, 1) * 0.08;
  }
  if (temp <= 98) {
    return 1.02;
  }
  return clamp(1.02 - ((temp - 98) / 36) * 0.13, 0.87, 1.02);
}

/**
 * Computes concrete physics multipliers & steering/aero balance effects from current Car Status.
 * Distinct parts cause distinct handling changes:
 * - Front aero lost/damaged -> lower front downforce, high-speed understeer (lower turn-in)
 * - Rear aero lost/damaged  -> lower rear downforce, loose high-speed rear (more drift kick, weaker stability)
 * - Left/Right fender torn  -> asymmetric aero loss, extra aerodynamic drag, subtle pull toward broken side
 * - Bent suspension         -> steering pull toward bent corner, reduced cornering grip
 * - Blown tire              -> sharp grip drop, heavy drag, wheel wobble, rim sparks
 * - Radiator/Engine damage  -> overheating power loss + hood steam/smoke
 */
export function computeDamageEffects(status, spec = {}) {
  if (!status) {
    return {
      frontDownforceMult: 1,
      rearDownforceMult: 1,
      totalDownforceMult: 1,
      totalDownforcePct: 100,
      dragMult: 1,
      turnRateMult: 1,
      rearStabilityMult: 1,
      oversteerAdd: 0,
      latGripMult: 1,
      steerPull: 0,
      powerMult: 1,
      brakeMult: 1,
      aeroBrakeMult: 1,
      wobble: 0,
      smokeIntensity: 0,
      steamIntensity: 0,
      onFire: false,
      burnedOut: false,
      fireIntensity: 0,
      fireRemaining: FIRE_FAIL_SECONDS,
      rimSparkWheels: [],
      overallHealthPct: 100,
      aeroBalance: 'BALANCED'
    };
  }

  const p = status.parts;
  const d = status.detached;
  const w = status.wheels;
  const isBike = Boolean(status.isBike || spec.isBike);

  // 1. Part-specific aerodynamic downforce
  const frontAeroEff = d.frontAero ? 0.10 : (0.24 + 0.76 * p.frontAero);
  const rearAeroEff = d.rearAero ? 0.10 : (0.24 + 0.76 * p.rearAero);
  const fenderLEff = d.fenderL ? 0.18 : (0.35 + 0.65 * p.fenderL);
  const fenderREff = d.fenderR ? 0.18 : (0.35 + 0.65 * p.fenderR);
  const sideAeroEff = 0.5 * (fenderLEff + fenderREff);

  const frontDownforceMult = clamp(frontAeroEff * (0.76 + 0.24 * sideAeroEff), 0.08, 1.0);
  const rearDownforceMult = clamp(rearAeroEff * (0.76 + 0.24 * sideAeroEff), 0.08, 1.0);
  const totalDownforceMult = clamp(
    0.40 * frontDownforceMult + 0.42 * rearDownforceMult + 0.18 * sideAeroEff,
    0.10,
    1.0
  );

  // Broken fenders & detached aero panels disrupt airflow and raise drag significantly
  const dragMult = 1.0
    + (1 - fenderLEff) * 0.24
    + (1 - fenderREff) * 0.24
    + (1 - frontAeroEff) * 0.14
    + (1 - rearAeroEff) * 0.08;

  // 2. Wheel, suspension, tire temperature & wear aggregation
  const wheelScore = (wh) => {
    const structGrip = wh.blown ? 0.30 : (0.58 + 0.42 * wh.health);
    const suspGrip = 0.74 + 0.26 * wh.susp;
    const tempGrip = getTireTempGripFactor(wh.temp);
    const wearGrip = 1.0 - wh.wear * 0.14;
    return clamp(structGrip * suspGrip * tempGrip * wearGrip, 0.24, 1.03);
  };

  let frontWheelGrip, rearWheelGrip;
  let suspPull = 0;
  let blownCount = 0;
  const rimSparkWheels = [];

  if (isBike) {
    frontWheelGrip = wheelScore(w.fl);
    rearWheelGrip = wheelScore(w.rl);
    if (w.fl.blown) { blownCount++; rimSparkWheels.push('fl'); }
    if (w.rl.blown) { blownCount++; rimSparkWheels.push('rl'); }
    // Bent fork causes subtle asymmetric drift pull
    if (w.fl.susp < 0.85) suspPull += (0.85 - w.fl.susp) * 0.14;
  } else {
    frontWheelGrip = 0.5 * (wheelScore(w.fl) + wheelScore(w.fr));
    rearWheelGrip = 0.5 * (wheelScore(w.rl) + wheelScore(w.rr));
    for (const wk of WHEEL_KEYS_CAR) {
      if (w[wk].blown) {
        blownCount++;
        rimSparkWheels.push(wk);
      }
    }
    // Bent left suspension or blown left tire pulls LEFT (-); right pulls RIGHT (+)
    const leftDragBias = (1 - w.fl.susp) * 0.34 + (1 - w.rl.susp) * 0.16 + (w.fl.blown ? 0.32 : 0) + (w.rl.blown ? 0.16 : 0);
    const rightDragBias = (1 - w.fr.susp) * 0.34 + (1 - w.rr.susp) * 0.16 + (w.fr.blown ? 0.32 : 0) + (w.rr.blown ? 0.16 : 0);
    suspPull = rightDragBias - leftDragBias;
  }

  // Asymmetric broken fender adds high-speed aero yaw pull toward the broken (higher-drag) side
  const fenderPull = (fenderLEff - fenderREff) * 0.22; // fenderR broken => fenderLEff > fenderREff => pulls right (+)
  const steerPull = clamp(suspPull + fenderPull, -0.52, 0.52);

  // 3. Part-specific handling balance:
  // Front aero loss -> understeer (reduced turn-in authority)
  // Rear aero loss  -> oversteer (reduced rear stability, stronger tail-out drift kick)
  const aeroWeight = (spec.downforce || 0) > 400 ? 1.0 : ((spec.downforce || 0) > 100 ? 0.72 : 0.45);
  const frontLoss = 1 - frontDownforceMult;
  const rearLoss = 1 - rearDownforceMult;

  const turnRateMult = clamp(
    (1 - frontLoss * (0.14 + 0.16 * aeroWeight)) * (0.72 + 0.28 * frontWheelGrip),
    0.58,
    1.03
  );
  const rearStabilityMult = clamp(
    (1 - rearLoss * (0.22 + 0.28 * aeroWeight)) * (0.68 + 0.32 * rearWheelGrip),
    0.42,
    1.03
  );
  const oversteerAdd = clamp(
    rearLoss * (0.18 + 0.28 * aeroWeight) + Math.max(0, 1 - rearWheelGrip) * 0.24,
    0,
    0.55
  );

  const latGripMult = clamp(0.48 * frontWheelGrip + 0.52 * rearWheelGrip, 0.38, 1.03);

  // 4. Powertrain & Braking
  const onFire = Boolean(status.onFire);
  const burnedOut = Boolean(status.burnedOut);
  const fireProgress = onFire ? clamp(status.fireTimer / FIRE_FAIL_SECONDS, 0, 1) : 0;
  const fireIntensity = onFire ? (burnedOut ? 1.0 : (0.45 + 0.55 * fireProgress)) : 0;
  const fireRemaining = onFire ? clamp(status.fireRemaining, 0, FIRE_FAIL_SECONDS) : FIRE_FAIL_SECONDS;

  const overheatCut = status.engineTemp > 106
    ? clamp((status.engineTemp - 106) / 28, 0, 1) * 0.28
    : 0;
  const firePowerCut = onFire ? fireIntensity * 0.22 : 0;
  const engMult = 0.62 + 0.38 * p.engine;
  const gbxMult = 0.84 + 0.16 * p.gearbox;
  const powerMult = burnedOut ? 0 : clamp((engMult - overheatCut - firePowerCut) * gbxMult, 0.32, 1.0);

  const brakeFade = status.brakeTemp > 640 ? clamp((status.brakeTemp - 640) / 240, 0, 1) * 0.14 : 0;
  const brakeMult = clamp((0.62 + 0.38 * p.brakes - brakeFade) * (0.65 + 0.35 * frontWheelGrip), 0.45, 1.0);
  const aeroBrakeMult = clamp(0.45 * frontDownforceMult + 0.55 * rearDownforceMult, 0.15, 1.0);

  const wobble = clamp(
    blownCount * 0.45 + (isBike ? (1 - w.fl.susp) * 0.35 : ((2 - w.fl.susp - w.fr.susp) * 0.24)),
    0,
    1
  );

  // Hood steam (radiator) & dark smoke (engine)
  const steamIntensity = clamp(
    (status.engineTemp > 104 ? (status.engineTemp - 104) / 24 : 0) + (p.radiator < 0.52 ? (0.52 - p.radiator) * 0.8 : 0),
    0,
    1
  );
  const smokeIntensity = clamp(
    Math.max(p.engine < 0.62 ? (0.62 - p.engine) / 0.55 : 0, onFire ? 0.55 + 0.45 * fireIntensity : 0),
    0,
    1
  );

  // Overall mechanical + aero health summary
  const activeWheels = getActiveWheelKeys(status);
  let wheelAvg = 0;
  for (const wk of activeWheels) {
    wheelAvg += 0.55 * w[wk].health + 0.45 * w[wk].susp;
  }
  wheelAvg /= activeWheels.length;

  const overallHealth = clamp(
    totalDownforceMult * 0.34
      + wheelAvg * 0.32
      + p.engine * 0.14
      + p.radiator * 0.08
      + p.gearbox * 0.06
      + p.brakes * 0.06,
    0,
    1
  );

  let aeroBalance = 'BALANCED';
  if (frontLoss > 0.28 && rearLoss > 0.28) aeroBalance = 'AERO LOSS';
  else if (frontLoss - rearLoss > 0.18) aeroBalance = 'UNDERSTEER';
  else if (rearLoss - frontLoss > 0.18) aeroBalance = 'OVERSTEER';
  else if (Math.abs(fenderLEff - fenderREff) > 0.26) {
    aeroBalance = fenderLEff < fenderREff ? 'PULL LEFT' : 'PULL RIGHT';
  }

  return {
    frontDownforceMult,
    rearDownforceMult,
    totalDownforceMult,
    totalDownforcePct: Math.round(totalDownforceMult * 100),
    dragMult: dragMult + blownCount * 0.18,
    turnRateMult,
    rearStabilityMult,
    oversteerAdd,
    latGripMult,
    steerPull,
    powerMult,
    brakeMult,
    aeroBrakeMult,
    wobble,
    smokeIntensity,
    steamIntensity,
    onFire,
    burnedOut,
    fireIntensity,
    fireRemaining,
    rimSparkWheels,
    overallHealthPct: Math.round(overallHealth * 100),
    aeroBalance
  };
}
