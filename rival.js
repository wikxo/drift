// ============================================================================
// AI TOUGE RIVAL BATTLE ENGINE — PURE ES MODULE (ZERO DOM DEPENDENCIES)
// Handles tier-matched AI opponents, apex/overtake steering, exact 2D SAT
// car-to-car OBB hitboxes, impulse transfer, and contact time/speed penalties.
// ============================================================================

export const RIVAL_RECORDS_STORAGE_KEY = 'touge_rival_battle_records_v1';

const RIVAL_ROSTER = {
  TOUGE: [
    { name: 'KEISUKE', team: 'RedSuns', carKey: 'RX7', aggro: 0.78, accent: '#ffd43b' },
    { name: 'NAKAZATO', team: 'NightKids', carKey: 'GTR', aggro: 0.72, accent: '#60a5fa' },
    { name: 'TAKUMI', team: 'Project D', carKey: 'AE86', aggro: 0.84, accent: '#ff9e2c' }
  ],
  GT3: [
    { name: 'KLAUS', team: 'Nordschleife Works', carKey: 'AMGGT3', aggro: 0.80, accent: '#2dd4bf' },
    { name: 'WALTER', team: 'Stuttgart GT', carKey: 'GT3RS', aggro: 0.84, accent: '#4ade80' },
    { name: 'MICHELE', team: 'Group B Legends', carKey: 'QUATTRO', aggro: 0.76, accent: '#facc15' }
  ],
  HYPER: [
    { name: 'VIKTOR', team: 'Apex Lab', carKey: 'JESKO', aggro: 0.82, accent: '#fb923c' },
    { name: 'ADRIAN', team: 'AMR Works', carKey: 'VALKYRIE', aggro: 0.85, accent: '#a3e635' }
  ],
  PROTO: [
    { name: 'VALENTINO', team: 'Factory Moto', carKey: 'ZXRR', aggro: 0.84, accent: '#39e75f' },
    { name: 'AYRTON', team: 'V10 Scuderia', carKey: 'F1', aggro: 0.88, accent: '#ff4d6d' }
  ]
};

const CAR_TO_TIER = {
  AE86: 'TOUGE',
  RX7: 'TOUGE',
  GTR: 'TOUGE',
  QUATTRO: 'GT3',
  GT3RS: 'GT3',
  AMGGT3: 'GT3',
  JESKO: 'HYPER',
  VALKYRIE: 'HYPER',
  F1: 'PROTO',
  ZXRR: 'PROTO'
};

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function pickTougeRival(playerCarKey = 'AE86', seedInput = 1) {
  const tierId = CAR_TO_TIER[playerCarKey] || 'TOUGE';
  const pool = RIVAL_ROSTER[tierId] || RIVAL_ROSTER.TOUGE;
  const distinct = pool.filter((r) => r.carKey !== playerCarKey);
  const candidates = distinct.length > 0 ? distinct : pool;
  const idx = hashSeed(`${playerCarKey}::${seedInput}`) % candidates.length;
  return { ...candidates[idx], tierId };
}

export function createBattleState(rivalProfile) {
  return {
    rivalProfile,
    penaltySeconds: 0,
    penaltyCount: 0,
    slowdownTimer: 0,
    slowdownDuration: 0,
    slowdownCap: 1.0,
    contactCooldown: 0,
    lastPenaltyLabel: '',
    lastPenaltyAmount: 0,
    rivalFinished: false,
    rivalFinishTime: null,
    maxLeadMeters: 0
  };
}

export function createRivalState(course, rivalProfile, rivalSpec) {
  const nodes = course.nodes;
  const startIdx = Math.min(nodes.length - 4, course.startNodeIdx || 28);
  const n = nodes[startIdx];
  const nx = -Math.sin(n.angle);
  const ny = Math.cos(n.angle);
  // Rival launches on left lane (-34) cleanly side-by-side with player on right lane (+34)
  const startLat = -34;
  const x = n.x + nx * startLat;
  const y = n.y + ny * startLat;
  return {
    name: rivalProfile.name,
    team: rivalProfile.team,
    carKey: rivalProfile.carKey,
    accent: rivalProfile.accent,
    aggro: rivalProfile.aggro || 0.8,
    x,
    y,
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
    speed: 0,
    angle: n.angle,
    prevAngle: n.angle,
    angVel: 0,
    s: n.s,
    latOffset: startLat,
    targetLatOffset: startLat,
    nearestArrayIdx: startIdx,
    halfLen: (rivalSpec && rivalSpec.halfLen) || 22,
    halfWid: (rivalSpec && rivalSpec.halfWid) || 11,
    bodyRoll: 0,
    prevBodyRoll: 0,
    leanAngle: 0,
    prevLean: 0,
    wheelie: 0,
    prevWheelie: 0,
    rotorGlow: 0,
    braking: false,
    isDrifting: false,
    slipAngle: 0,
    finished: false,
    finishTime: null,
    knockbackVx: 0,
    knockbackVy: 0,
    laneTimer: 0,
    preferredSide: -1
  };
}

function projectOntoNodes(nodes, px, py, hintIdx) {
  const maxSegIdx = Math.max(0, nodes.length - 2);
  const safeHint = clamp(hintIdx || 0, 0, maxSegIdx);
  const searchStart = Math.max(0, safeHint - 20);
  const searchEnd = Math.min(maxSegIdx, safeHint + 42);

  let bestIdx = searchStart;
  let bestDistSq = Infinity;
  let bestT = 0;

  for (let i = searchStart; i <= searchEnd; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby || 1;
    const t = clamp(((px - a.x) * abx + (py - a.y) * aby) / abLenSq, 0, 1);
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
    cx,
    cy,
    trackAngle,
    nx,
    ny,
    kappa: n0.kappa + (n1.kappa - n0.kappa) * bestT,
    latOffset: (px - cx) * nx + (py - cy) * ny,
    halfWidth: n0.halfWidth + (n1.halfWidth - n0.halfWidth) * bestT
  };
}

/**
 * Steps the AI Touge Rival along the procedural mountain pass with corner
 * lookahead braking, apex clipping, drift animation, and clean passing logic.
 */
export function stepRivalAI(rival, course, playerCar, rivalSpec, dt, options = {}) {
  if (!rival || !course || !course.nodes || course.nodes.length < 4 || dt <= 0) return;

  rival.prevX = rival.x;
  rival.prevY = rival.y;
  rival.prevAngle = rival.angle;
  rival.prevBodyRoll = rival.bodyRoll;
  rival.prevLean = rival.leanAngle;
  rival.prevWheelie = rival.wheelie;

  const nodes = course.nodes;
  const wetness = clamp(Number(options.wetness) || 0, 0, 1);
  const runTime = Number(options.runTime) || 0;
  const maxSpeed = (rivalSpec && rivalSpec.maxSpeed) || 760;
  const accelBase = (rivalSpec && rivalSpec.accel) || 600;
  const brakeBase = (rivalSpec && rivalSpec.brakePower) || 760;
  const isBike = Boolean(rivalSpec && rivalSpec.isBike);

  const proj = projectOntoNodes(nodes, rival.x, rival.y, rival.nearestArrayIdx);
  rival.nearestArrayIdx = proj.arrayIdx;
  rival.s = proj.s;
  rival.latOffset = proj.latOffset;

  // Look ahead across 3 curvature bands to gauge upcoming hairpins & sweepers
  const scanMaxKappa = (fromOff, toOff) => {
    let maxK = 0;
    let signedSum = 0;
    let count = 0;
    const i0 = Math.min(nodes.length - 1, proj.arrayIdx + fromOff);
    const i1 = Math.min(nodes.length - 1, proj.arrayIdx + toOff);
    for (let i = i0; i <= i1; i++) {
      const k = nodes[i].kappa || 0;
      const ak = Math.abs(k);
      if (ak > maxK) maxK = ak;
      signedSum += k;
      count++;
    }
    return { maxK, avgK: count > 0 ? signedSum / count : 0 };
  };

  const nearCurve = scanMaxKappa(4, 18);
  const midCurve = scanMaxKappa(18, 46);
  const farCurve = scanMaxKappa(46, 82);
  const peakK = Math.max(nearCurve.maxK, midCurve.maxK * 0.92, farCurve.maxK * 0.72);

  // Cornering target speed calibrated to vehicle grip/downforce + rain wetness
  const gripRating = ((rivalSpec && rivalSpec.downforce) || 0) > 600
    ? 1.24
    : (((rivalSpec && rivalSpec.isGT3) || (rivalSpec && rivalSpec.isRally)) ? 1.12 : 1.0);
  const wetScale = 1.0 - wetness * 0.14;
  const cornerLatBudget = (1080 * gripRating * wetScale) * (0.94 + rival.aggro * 0.10);
  const cornerSpeedLimit = peakK > 0.00045
    ? Math.sqrt(cornerLatBudget / peakK)
    : maxSpeed;

  // Fair competitive Touge pacing: keeps 3-minute battle genuinely tight & thrilling
  const gapS = (playerCar ? playerCar.s : rival.s) - rival.s; // >0 => player ahead
  let paceMult = 0.935 + (rival.aggro - 0.75) * 0.18;
  if (gapS > 220) {
    // Slipstream / chase boost when player pulls well ahead
    paceMult += Math.min(0.11, ((gapS - 220) / 1400) * 0.11);
  } else if (gapS < -260) {
    // Slight breathing room if rival breaks far away
    paceMult -= Math.min(0.08, ((-gapS - 260) / 1400) * 0.08);
  }

  let targetSpeed = Math.min(maxSpeed * Math.min(1.03, paceMult), cornerSpeedLimit * paceMult);
  if (rival.finished) {
    targetSpeed = Math.min(targetSpeed, 140);
  }

  // Smooth acceleration & braking
  const curFwdSpeed = Math.hypot(rival.vx, rival.vy);
  const wantsBrake = curFwdSpeed > targetSpeed + 28;
  rival.braking = wantsBrake && curFwdSpeed > 90;
  if (rival.braking) {
    const decel = brakeBase * 0.92 * wetScale;
    rival.speed = Math.max(targetSpeed, curFwdSpeed - decel * dt);
    rival.rotorGlow = Math.min(1, rival.rotorGlow + dt * 2.8);
  } else {
    const powerCurve = 1.0 - clamp(curFwdSpeed / maxSpeed, 0, 1) * 0.42;
    const acc = accelBase * (0.95 + rival.aggro * 0.12) * powerCurve * wetScale;
    rival.speed = Math.min(targetSpeed, curFwdSpeed + acc * dt);
    rival.rotorGlow = Math.max(0, rival.rotorGlow - dt * 1.6);
  }

  // Dynamic racing line: apex clipping + intelligent passing lane selection around player
  const safeMargin = rival.halfWid + 12;
  const maxLat = Math.max(22, proj.halfWidth - safeMargin);
  let desiredLat = 0;

  if (Math.abs(nearCurve.avgK) > 0.0009 || Math.abs(midCurve.avgK) > 0.0012) {
    // Clip the inside apex of upcoming corner
    const turnSign = Math.sign(Math.abs(nearCurve.avgK) > 0.0009 ? nearCurve.avgK : midCurve.avgK);
    desiredLat = turnSign * maxLat * 0.62;
  } else {
    desiredLat = rival.preferredSide * maxLat * 0.24;
  }

  // Clean passing / defending: avoid driving straight through the player's bumper
  if (playerCar && Math.abs(gapS) < 160) {
    const pLat = Number(playerCar.latOffset) || 0;
    const minSideClearance = rival.halfWid + 28;
    if (Math.abs(desiredLat - pLat) < minSideClearance) {
      // Pick whichever side of the road has more room around the player
      const spaceRight = maxLat - pLat;
      const spaceLeft = maxLat + pLat;
      const passSide = spaceRight >= spaceLeft ? 1 : -1;
      desiredLat = clamp(pLat + passSide * (minSideClearance + 14), -maxLat * 0.85, maxLat * 0.85);
      rival.preferredSide = passSide;
    }
  }

  rival.targetLatOffset += (clamp(desiredLat, -maxLat * 0.88, maxLat * 0.88) - rival.targetLatOffset) * Math.min(1, dt * 3.8);

  // Aim toward a lookahead point along the track centerline + targetLatOffset
  const lookNodes = Math.round(clamp(7 + (rival.speed / 120), 7, 18));
  const aimIdx = Math.min(nodes.length - 1, proj.arrayIdx + lookNodes);
  const aimNode = nodes[aimIdx];
  const anx = -Math.sin(aimNode.angle);
  const any = Math.cos(aimNode.angle);
  const aimX = aimNode.x + anx * rival.targetLatOffset;
  const aimY = aimNode.y + any * rival.targetLatOffset;

  const desiredAngle = Math.atan2(aimY - rival.y, aimX - rival.x);
  const angleErr = wrapAngle(desiredAngle - rival.angle);
  const turnSpeed = clamp(5.2 + (rival.speed / maxSpeed) * 3.6, 5.2, 9.2);
  const prevAng = rival.angle;
  rival.angle = lerpAngle(rival.angle, desiredAngle, Math.min(1, dt * turnSpeed));
  rival.angVel = wrapAngle(rival.angle - prevAng) / Math.max(0.001, dt);

  // Decay collision knockback velocity smoothly
  const kbDamp = Math.pow(0.86, dt * 60);
  rival.knockbackVx *= kbDamp;
  rival.knockbackVy *= kbDamp;

  const fx = Math.cos(rival.angle);
  const fy = Math.sin(rival.angle);
  rival.vx = fx * rival.speed + rival.knockbackVx;
  rival.vy = fy * rival.speed + rival.knockbackVy;

  rival.x += rival.vx * dt;
  rival.y += rival.vy * dt;

  // Keep rival inside guardrails cleanly
  const postProj = projectOntoNodes(nodes, rival.x, rival.y, rival.nearestArrayIdx);
  rival.nearestArrayIdx = postProj.arrayIdx;
  rival.s = postProj.s;
  rival.latOffset = postProj.latOffset;
  const wallLim = Math.max(18, postProj.halfWidth - rival.halfWid - 4);
  if (Math.abs(postProj.latOffset) > wallLim) {
    const sign = Math.sign(postProj.latOffset);
    const over = Math.abs(postProj.latOffset) - wallLim;
    rival.x -= postProj.nx * sign * over;
    rival.y -= postProj.ny * sign * over;
    rival.latOffset = sign * wallLim;
    rival.speed *= 0.94;
    rival.knockbackVx *= 0.5;
    rival.knockbackVy *= 0.5;
  }

  // Visual drift, body roll & MotoGP lean dynamics
  const curveIntensity = Math.abs(postProj.kappa) * rival.speed;
  rival.slipAngle = clamp(angleErr * 0.8 + postProj.kappa * rival.speed * 0.16, -0.55, 0.55);
  rival.isDrifting = !isBike && rival.speed > 180 && (Math.abs(postProj.kappa) > 0.0024 || Math.abs(rival.slipAngle) > 0.22);
  const rollTarget = clamp(-postProj.kappa * rival.speed * 0.25, -1, 1);
  rival.bodyRoll += (rollTarget - rival.bodyRoll) * Math.min(1, dt * 8);
  if (isBike) {
    const leanTarget = clamp(postProj.kappa * rival.speed * 0.55, -1, 1);
    rival.leanAngle += (leanTarget - rival.leanAngle) * Math.min(1, dt * 8);
  }

  // Check if rival crossed the finish gate
  if (!rival.finished && rival.s >= course.finishS) {
    rival.finished = true;
    rival.finishTime = runTime;
  }
}

function getObbCorners(x, y, angle, halfLen, halfWid) {
  const fx = Math.cos(angle);
  const fy = Math.sin(angle);
  const rx = -fy;
  const ry = fx;
  return [
    { x: x + fx * halfLen + rx * halfWid, y: y + fy * halfLen + ry * halfWid },
    { x: x + fx * halfLen - rx * halfWid, y: y + fy * halfLen - ry * halfWid },
    { x: x - fx * halfLen - rx * halfWid, y: y - fy * halfLen - ry * halfWid },
    { x: x - fx * halfLen + rx * halfWid, y: y - fy * halfLen + ry * halfWid }
  ];
}

function projectCorners(corners, ax, ay) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 4; i++) {
    const p = corners[i].x * ax + corners[i].y * ay;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return { min, max };
}

/**
 * Exact 2D Separating Axis Theorem (SAT) oriented bounding box hitbox collision
 * between the player vehicle and the AI rival vehicle.
 */
export function resolveCarToCarOBB(playerCar, playerSpec, rival, rivalSpec) {
  const noHit = { collided: false };
  if (!playerCar || !rival) return noHit;

  const pHL = (playerSpec && playerSpec.halfLen) || 22;
  const pHW = (playerSpec && playerSpec.halfWid) || 11;
  const rHL = (rivalSpec && rivalSpec.halfLen) || rival.halfLen || 22;
  const rHW = (rivalSpec && rivalSpec.halfWid) || rival.halfWid || 11;

  // Fast bounding-circle broadphase
  const maxR = Math.hypot(pHL, pHW) + Math.hypot(rHL, rHW) + 2;
  const dx = playerCar.x - rival.x;
  const dy = playerCar.y - rival.y;
  if (dx * dx + dy * dy > maxR * maxR) return noHit;

  const pCorners = getObbCorners(playerCar.x, playerCar.y, playerCar.angle, pHL, pHW);
  const rCorners = getObbCorners(rival.x, rival.y, rival.angle, rHL, rHW);

  const pfx = Math.cos(playerCar.angle), pfy = Math.sin(playerCar.angle);
  const rfx = Math.cos(rival.angle), rfy = Math.sin(rival.angle);
  const axes = [
    [pfx, pfy],
    [-pfy, pfx],
    [rfx, rfy],
    [-rfy, rfx]
  ];

  let minOverlap = Infinity;
  let bestAxisX = 0;
  let bestAxisY = 0;

  for (let i = 0; i < 4; i++) {
    const ax = axes[i][0];
    const ay = axes[i][1];
    const pProj = projectCorners(pCorners, ax, ay);
    const rProj = projectCorners(rCorners, ax, ay);
    const overlap = Math.min(pProj.max, rProj.max) - Math.max(pProj.min, rProj.min);
    if (overlap <= 0) return noHit;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxisX = ax;
      bestAxisY = ay;
    }
  }

  // Ensure MTV points FROM rival TOWARD player
  if (dx * bestAxisX + dy * bestAxisY < 0) {
    bestAxisX = -bestAxisX;
    bestAxisY = -bestAxisY;
  }

  const contactX = (playerCar.x + rival.x) * 0.5;
  const contactY = (playerCar.y + rival.y) * 0.5;

  // Relative closing speed along the collision normal (positive when closing into each other)
  const rvx = (rival.vx || 0) - (playerCar.vx || 0);
  const rvy = (rival.vy || 0) - (playerCar.vy || 0);
  const relClosing = Math.max(0, rvx * bestAxisX + rvy * bestAxisY);
  const relTotal = Math.hypot(rvx, rvy);

  // Local-space contact point on player car (for Assetto Corsa localized part damage)
  const cxRel = contactX - playerCar.x;
  const cyRel = contactY - playerCar.y;
  const prx = -pfy;
  const pry = pfx;
  const playerLocalX = clamp(cxRel * pfx + cyRel * pfy, -pHL, pHL);
  const playerLocalY = clamp(cxRel * prx + cyRel * pry, -pHW, pHW);

  return {
    collided: true,
    overlap: minOverlap,
    mtvX: bestAxisX,
    mtvY: bestAxisY,
    contactX,
    contactY,
    relSpeed: Math.max(relClosing, relTotal * 0.55),
    relClosing,
    playerLocalX,
    playerLocalY
  };
}

/**
 * Resolves physical OBB separation, momentum impulse, and enforces the
 * Touge Rival Contact Penalty (time penalty + temporary speed limiter).
 */
export function applyCarToCarCollision(playerCar, playerSpec, rival, rivalSpec, battleState) {
  const hit = resolveCarToCarOBB(playerCar, playerSpec, rival, rivalSpec);
  if (!hit.collided) {
    return { collided: false, penalized: false };
  }

  // 1. Separate OBBs cleanly so cars never overlap or stick together
  const sep = hit.overlap + 0.6;
  playerCar.x += hit.mtvX * sep * 0.56;
  playerCar.y += hit.mtvY * sep * 0.56;
  rival.x -= hit.mtvX * sep * 0.44;
  rival.y -= hit.mtvY * sep * 0.44;

  // 2. Realistic impulse transfer along contact normal
  const impulse = Math.max(48, Math.min(240, hit.relSpeed * 0.72 + 36));
  playerCar.vx += hit.mtvX * impulse * 0.62;
  playerCar.vy += hit.mtvY * impulse * 0.62;
  rival.knockbackVx -= hit.mtvX * impulse * 0.55;
  rival.knockbackVy -= hit.mtvY * impulse * 0.55;

  // Subtle yaw kick on glancing side/corner hits
  const pfx = Math.cos(playerCar.angle), pfy = Math.sin(playerCar.angle);
  const torqueSign = Math.sign((hit.contactX - playerCar.x) * hit.mtvY - (hit.contactY - playerCar.y) * hit.mtvX) || 1;
  playerCar.angVel = (playerCar.angVel || 0) + torqueSign * Math.min(1.6, impulse / 160);
  // Slight momentum scrub from metallic impact
  const scrub = hit.relSpeed >= 165 ? 0.90 : 0.96;
  playerCar.vx *= scrub;
  playerCar.vy *= scrub;
  playerCar.speed = Math.hypot(playerCar.vx, playerCar.vy);
  // Keep forward vector reference clean (unused warning guard)
  void pfx; void pfy;

  // 3. Enforce Contact Penalty (cooldown-gated so one rub = one penalty)
  let penalized = false;
  let penaltyAdded = 0;
  let severity = 'light';
  let label = '';

  if (battleState && battleState.contactCooldown <= 0) {
    penalized = true;
    const isHeavy = hit.relSpeed >= 165;
    severity = isHeavy ? 'heavy' : 'light';
    penaltyAdded = isHeavy ? 3.0 : 1.5;
    const slowDur = isHeavy ? 2.4 : 1.4;
    const slowCap = isHeavy ? 0.58 : 0.72;
    label = isHeavy ? 'HEAVY CONTACT +3.0s' : 'CONTACT PENALTY +1.5s';

    battleState.penaltySeconds = Math.round((battleState.penaltySeconds + penaltyAdded) * 10) / 10;
    battleState.penaltyCount += 1;
    battleState.slowdownTimer = Math.max(battleState.slowdownTimer, slowDur);
    battleState.slowdownDuration = Math.max(battleState.slowdownDuration, slowDur);
    battleState.slowdownCap = Math.min(battleState.slowdownCap, slowCap);
    battleState.contactCooldown = 0.95;
    battleState.lastPenaltyLabel = label;
    battleState.lastPenaltyAmount = penaltyAdded;
  }

  return {
    collided: true,
    penalized,
    penaltyAdded,
    severity,
    label,
    hit
  };
}

export function stepBattleTimers(battleState, dt) {
  if (!battleState || dt <= 0) return;
  if (battleState.contactCooldown > 0) {
    battleState.contactCooldown = Math.max(0, battleState.contactCooldown - dt);
  }
  if (battleState.slowdownTimer > 0) {
    battleState.slowdownTimer = Math.max(0, battleState.slowdownTimer - dt);
    if (battleState.slowdownTimer <= 0) {
      battleState.slowdownCap = 1.0;
      battleState.slowdownDuration = 0;
    }
  }
}

export function evaluateBattleOutcome({
  playerTime,
  penaltySeconds = 0,
  rivalFinished = false,
  rivalFinishTime = null,
  rivalS = 0,
  finishS = 100000,
  rivalSpeed = 500
}) {
  const cleanPen = Math.max(0, Number(penaltySeconds) || 0);
  const adjustedPlayerTime = playerTime + cleanPen;

  let effectiveRivalTime;
  if (rivalFinished && Number.isFinite(rivalFinishTime)) {
    effectiveRivalTime = rivalFinishTime;
  } else {
    const remainingDist = Math.max(0, finishS - rivalS);
    const estPace = Math.max(260, Number(rivalSpeed) || 500);
    effectiveRivalTime = playerTime + remainingDist / estPace;
  }

  const marginSec = effectiveRivalTime - adjustedPlayerTime; // >0 => player won
  const won = marginSec > 0;
  const lostDueToPenalty = !won && (effectiveRivalTime - playerTime > 0) && cleanPen > 0;

  return {
    won,
    lostDueToPenalty,
    cleanRun: cleanPen === 0,
    playerRawTime: playerTime,
    penaltySeconds: cleanPen,
    playerAdjustedTime: adjustedPlayerTime,
    rivalTime: effectiveRivalTime,
    marginSec
  };
}
