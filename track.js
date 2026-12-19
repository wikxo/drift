export const NODE_STEP = 24; // Uniform centerline arc-length spacing in px
export const PASS_AXIS = -Math.PI * 0.5; // -Y: Car launches UP the screen
const MAX_REL_ANGLE = 1.33; // Used only for procedural Unlimited mode to prevent overlap

// ==========================================================================
// PROCEDURAL WEB AUDIO SYNTHESIZER
// ==========================================================================
export class TougeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;
    this.noiseBuf = null;
  }

  init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.40;
      this.master.connect(this.ctx.destination);

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 340;
      this.engineFilter.Q.value = 2.4;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc1.start();
      this.engineOsc2.start();

      const bufSize = Math.max(1, Math.floor((this.ctx.sampleRate || 44100) * 2));
      this.noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate || 44100);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuf;
      noiseSrc.loop = true;

      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1200;
      this.screechFilter.Q.value = 6.5;

      const screechPeak = this.ctx.createBiquadFilter();
      screechPeak.type = 'peaking';
      screechPeak.frequency.value = 2100;
      screechPeak.gain.value = 7;

      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;

      noiseSrc.connect(this.screechFilter);
      this.screechFilter.connect(screechPeak);
      screechPeak.connect(this.screechGain);
      this.screechGain.connect(this.master);
      noiseSrc.start();

      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuf;
      rainSrc.loop = true;

      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 2400;
      rainFilter.Q.value = 0.7;

      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;

      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.master);
      rainSrc.start();

      this.initialized = true;
    } catch {
      this.ctx = null;
      this.initialized = false;
    }
  }

    toggleMute() {
      this.muted = !this.muted;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.40, this.ctx.currentTime, 0.04);
      }
      return this.muted;
    }

    update(rpmNorm, throttle, slipIntensity, active, rainInput = false, pitchScale = 1.0, isRally = false) {
      if (!this.initialized || !this.ctx) return;
      const t = this.ctx.currentTime;

      const rainLevel = typeof rainInput === 'number'
        ? Math.max(0, Math.min(1, rainInput))
        : (rainInput ? 1 : 0);
      this.rainGain.gain.setTargetAtTime(rainLevel * 0.048, t, 0.15);

      if (!active) {
        this.engineGain.gain.setTargetAtTime(0, t, 0.08);
        this.screechGain.gain.setTargetAtTime(0, t, 0.06);
        return;
      }

      const baseFreq = (46 + rpmNorm * 146) * pitchScale;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.025);
      // Group B inline-5 warble (1.252) vs high-rev V10/MotoGP vs inline-4/6
      const harmRatio = isRally ? 1.252 : (pitchScale > 1.5 ? 1.498 : 0.502);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * harmRatio, t, 0.025);

      const cutoff = (240 + rpmNorm * 950 + (throttle > 0 ? 370 : 0)) * (pitchScale > 1.5 ? 1.85 : (isRally ? 1.18 : 1.0));
      this.engineFilter.frequency.setTargetAtTime(cutoff, t, 0.035);
      const engVol = (0.15 + (throttle > 0 ? 0.10 : 0.02) + rpmNorm * 0.06) * (pitchScale > 1.5 ? 0.85 : 1.0);
      this.engineGain.gain.setTargetAtTime(engVol, t, 0.04);

      const slip = Math.min(1, Math.max(0, slipIntensity));
      const screechFreq = (1060 - rainLevel * 240) + slip * (410 - rainLevel * 150);
      const screechVol = slip * (0.21 - rainLevel * 0.07);
      this.screechFilter.frequency.setTargetAtTime(screechFreq, t, 0.04);
      this.screechGain.gain.setTargetAtTime(screechVol, t, 0.035);
    }

    playTurboFlutter(intensity = 1.0) {
      if (!this.initialized || !this.ctx || this.muted || !this.noiseBuf) return;
      const t = this.ctx.currentTime;
      const clamped = Math.max(0.4, Math.min(1.2, intensity));
      const pulses = 5;

      // Iconic Group B wastegate compressor surge ("stutututu")
      for (let i = 0; i < pulses; i++) {
        const start = t + i * 0.046;
        const decay = Math.pow(0.74, i);
        const freq = 2150 - i * 185;

        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.setValueAtTime(freq, start);
        flt.frequency.exponentialRampToValueAtTime(freq * 0.72, start + 0.04);
        flt.Q.value = 9.5;

        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.24 * clamped * decay, start + 0.009);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.042);

        src.connect(flt);
        flt.connect(g);
        g.connect(this.master);
        src.start(start, (i * 0.17) % 1.2, 0.048);

        // Subtle metallic chirp overtone
        const chirp = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        chirp.type = 'sine';
        chirp.frequency.setValueAtTime(freq * 0.92, start);
        chirp.frequency.exponentialRampToValueAtTime(freq * 0.65, start + 0.038);
        cg.gain.setValueAtTime(0.055 * clamped * decay, start);
        cg.gain.exponentialRampToValueAtTime(0.001, start + 0.04);
        chirp.connect(cg);
        cg.connect(this.master);
        chirp.start(start);
        chirp.stop(start + 0.044);
      }
    }

    playBackfire() {
      if (!this.initialized || !this.ctx || this.muted || !this.noiseBuf) return;
      const t = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.085);
      oscGain.gain.setValueAtTime(0.28, t);
      oscGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(oscGain);
      oscGain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.095);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 680;
      flt.Q.value = 1.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.master);
      src.start(t, Math.random() * 1.2, 0.12);
    }

    playGutterClunk() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const t = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(165, t);
      osc.frequency.exponentialRampToValueAtTime(58, t + 0.12);
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.14);
    }

    playCrash(intensity = 1) {
      if (!this.initialized || !this.ctx || this.muted) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(170 * (0.8 + intensity * 0.4), t);
      osc.frequency.exponentialRampToValueAtTime(36, t + 0.27);
      gain.gain.setValueAtTime(Math.min(0.55, 0.24 + intensity * 0.3), t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.29);
    }

    playBankChime(mult = 1) {
      if (!this.initialized || !this.ctx || this.muted) return;
      const t = this.ctx.currentTime;
      const base = 440 + (mult - 1) * 85;
      [base, base * 1.25].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t + idx * 0.055);
        gain.gain.setValueAtTime(0.15, t + idx * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.055 + 0.22);
        osc.connect(gain);
        gain.connect(this.master);
        osc.start(t + idx * 0.055);
        osc.stop(t + idx * 0.055 + 0.24);
      });
    }
  }

  // ==========================================================================
  // C1-CONTINUOUS CLOTHOID / SPLINE TRACK BUILDER
  // ==========================================================================
  export class TrackBuilder {
    constructor(clampAngle = true, rng = Math.random) {
      this.clampAngle = clampAngle;
      this.rng = typeof rng === 'function' ? rng : Math.random;
      this.reset(114);
    }

    reset(halfWidth = 114, startY = 0, startS = 0) {
      this.nodes = [];
      this.nextNodeId = 0;
      this.curX = 0;
      this.curY = startY;
      this.curAngle = PASS_AXIS;
      this.curKappa = 0;
      this.curS = startS;
      this.curHalfWidth = halfWidth;
      this.pushNode(0, 'START CHUTE', false);
    }

    pushNode(sectorId, sectorName, hasLamp = false) {
      const id = this.nextNodeId++;
      const nx = -Math.sin(this.curAngle);
      const ny = Math.cos(this.curAngle);

      const h1 = Math.sin(id * 12.9898) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(id * 78.233 + 3.1) * 29432.123;
      const r2 = h2 - Math.floor(h2);

      this.nodes.push({
        id,
        x: this.curX,
        y: this.curY,
        angle: this.curAngle,
        tx: Math.cos(this.curAngle),
        ty: Math.sin(this.curAngle),
        nx,
        ny,
        kappa: this.curKappa,
        s: this.curS,
        halfWidth: this.curHalfWidth,
        sectorId,
        sectorName,
        hasLamp,
        marker: null,
        treeL: (id % 2 === 0) ? (this.curHalfWidth + 48 + r1 * 125) : 0,
        treeR: (id % 2 === 1) ? (this.curHalfWidth + 48 + r2 * 125) : 0,
        treeScale: 0.78 + r1 * 0.55
      });
    }

    appendSegment(lengthPx, targetKappa, sectorId, sectorName, targetHalfWidth = this.curHalfWidth, lampAtApex = false) {
      const steps = Math.max(2, Math.round(lengthPx / NODE_STEP));
      const startKappa = this.curKappa;
      const startHW = this.curHalfWidth;
      const midStep = Math.floor(steps * 0.5);

      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const blend = t < 0.22 ? (t / 0.22) : (t > 0.78 ? (1 - (t - 0.78) / 0.22) : 1);
        const k = t < 0.22
          ? startKappa + (targetKappa - startKappa) * blend
          : (t > 0.78 ? targetKappa * blend : targetKappa);

        this.curKappa = k;
        this.curHalfWidth = startHW + (targetHalfWidth - startHW) * t;

        let nextAngle = this.curAngle + k * NODE_STEP;
        if (this.clampAngle) {
          const rel = nextAngle - PASS_AXIS;
          if (Math.abs(rel) > 1.44) {
            nextAngle = PASS_AXIS + Math.sign(rel) * 1.44;
            this.curKappa = 0;
          }
        }

        const midAngle = 0.5 * (this.curAngle + nextAngle);
        this.curX += Math.cos(midAngle) * NODE_STEP;
        this.curY += Math.sin(midAngle) * NODE_STEP;
        this.curAngle = nextAngle;
        this.curS += NODE_STEP;

        const placeLamp = (lampAtApex && i === midStep) || (Math.abs(k) < 0.0005 && this.nextNodeId % 28 === 0);
        this.pushNode(sectorId, sectorName, placeLamp);
      }
      this.curKappa = 0;
    }

    // Appends a turn by exact degrees (positive = right, negative = left) and radius
    appendTurnDeg(deg, radius, sectorId, sectorName, targetHalfWidth = this.curHalfWidth, lampAtApex = true) {
      const rad = (deg * Math.PI) / 180;
      const dir = Math.sign(rad);
      // Account for 0.78 effective integral factor from clothoid entry/exit tapers
      const arcLen = Math.max(72, (Math.abs(rad) * radius) / 0.78);
      this.appendSegment(arcLen, dir / radius, sectorId, sectorName, targetHalfWidth, lampAtApex);
    }

    pickTurnDir(deltaAngleMag) {
      const rel = this.curAngle - PASS_AXIS;
      if (rel > 0.32) return -1;
      if (rel < -0.32) return 1;
      if (Math.abs(rel + deltaAngleMag) > MAX_REL_ANGLE) return -1;
      if (Math.abs(rel - deltaAngleMag) > MAX_REL_ANGLE) return 1;
      return this.rng() < 0.5 ? 1 : -1;
    }

    appendModularSector(type, sectorId, targetHalfWidth, sharpness = 1.0) {
      const rel = this.curAngle - PASS_AXIS;

      if (type === 'WIDE_SWEEPER') {
        const name = 'WIDE SWEEPER';
        const dir = this.pickTurnDir(1.05);
        const radius = 485 / sharpness;
        this.appendSegment(190, 0, sectorId, name, targetHalfWidth, false);
        this.appendSegment(510, dir / radius, sectorId, name, targetHalfWidth, true);
        this.appendSegment(170, 0, sectorId, name, targetHalfWidth, false);

      } else if (type === 'TIGHT_HAIRPIN') {
        const name = 'TIGHT 180 HAIRPIN';
        const outDir = rel >= 0 ? 1 : -1;
        const prepDelta = (outDir * 1.28) - rel;
        if (Math.abs(prepDelta) > 0.12) {
          const prepLen = Math.max(160, Math.abs(prepDelta) * 260);
          this.appendSegment(prepLen, prepDelta / prepLen, sectorId, name, targetHalfWidth, false);
        }
        this.appendSegment(200, 0, sectorId, name, targetHalfWidth, false);
        const hairpinDir = -outDir;
        const radius = Math.max(targetHalfWidth + 74, 215 / sharpness);
        const arcLen = 2.60 * radius;
        this.appendSegment(arcLen, (hairpinDir * 1.14) / radius, sectorId, name, targetHalfWidth, true);
        this.appendSegment(200, 0, sectorId, name, targetHalfWidth, false);

      } else if (type === 'CHICANE_SBEND') {
        const name = 'CHICANE S-BEND';
        const dir = this.pickTurnDir(0.75);
        const radius = Math.max(targetHalfWidth + 86, 290 / sharpness);
        this.appendSegment(150, 0, sectorId, name, targetHalfWidth, false);
        this.appendSegment(290, dir / radius, sectorId, name, targetHalfWidth, true);
        this.appendSegment(80, 0, sectorId, name, targetHalfWidth, false);
        this.appendSegment(290, -dir / radius, sectorId, name, targetHalfWidth, true);
        this.appendSegment(150, 0, sectorId, name, targetHalfWidth, false);

      } else if (type === 'HIGH_SPEED_KINK') {
        const name = 'HIGH-SPEED KINK';
        const dir = this.pickTurnDir(0.58);
        const radius = Math.max(targetHalfWidth + 98, 325 / sharpness);
        this.appendSegment(350, 0, sectorId, name, targetHalfWidth, false);
        this.appendSegment(200, dir / radius, sectorId, name, targetHalfWidth, true);
        this.appendSegment(300, 0, sectorId, name, targetHalfWidth, false);

      } else if (type === 'DOUBLE_APEX') {
        const name = 'DOUBLE-APEX SWITCHBACK';
        const outDir = rel >= 0 ? 1 : -1;
        const prepDelta = (outDir * 1.15) - rel;
        if (Math.abs(prepDelta) > 0.15) {
          const prepLen = Math.max(144, Math.abs(prepDelta) * 250);
          this.appendSegment(prepLen, prepDelta / prepLen, sectorId, name, targetHalfWidth, false);
        }
        const turnDir = -outDir;
        const radius = Math.max(targetHalfWidth + 78, 245 / sharpness);
        this.appendSegment(160, 0, sectorId, name, targetHalfWidth, false);
        this.appendSegment(265, turnDir / radius, sectorId, name, targetHalfWidth, true);
        this.appendSegment(120, 0, sectorId, name, targetHalfWidth, false);
        this.appendSegment(265, turnDir / radius, sectorId, name, targetHalfWidth, true);
        this.appendSegment(160, 0, sectorId, name, targetHalfWidth, false);
      }
    }
  }

  function computeBounds(nodes) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    return { minX, maxX, minY, maxY };
  }

  // ==========================================================================
  // CLEARANCE-SAFE BACKGROUND SCENERY, PARALLEL ROADS & AMBIENT TRAFFIC
  // ==========================================================================
  const SCENERY_GRID_CELL = 260;

  function buildNodeSpatialGrid(nodes) {
    const cells = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const cx = Math.floor(n.x / SCENERY_GRID_CELL);
      const cy = Math.floor(n.y / SCENERY_GRID_CELL);
      const key = `${cx},${cy}`;
      let bucket = cells.get(key);
      if (!bucket) {
        bucket = [];
        cells.set(key, bucket);
      }
      bucket.push(i);
    }
    return { cells, nodes };
  }

  function hasTrackClearance(grid, x, y, clearancePad, ignoreRange = null, relaxedPad = clearancePad) {
    const cx = Math.floor(x / SCENERY_GRID_CELL);
    const cy = Math.floor(y / SCENERY_GRID_CELL);
    const span = Math.max(1, Math.ceil((clearancePad + 165) / SCENERY_GRID_CELL));
    const { cells, nodes } = grid;
    for (let gx = cx - span; gx <= cx + span; gx++) {
      for (let gy = cy - span; gy <= cy + span; gy++) {
        const bucket = cells.get(`${gx},${gy}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          const n = nodes[idx];
          const isIgnored = ignoreRange && idx >= ignoreRange.min && idx <= ignoreRange.max;
          const req = n.halfWidth + (isIgnored ? relaxedPad : clearancePad);
          const dx = x - n.x;
          const dy = y - n.y;
          if (dx * dx + dy * dy < req * req) return false;
        }
      }
    }
    return true;
  }

  function isClearOfParallelPaths(paths, x, y, clearancePad, skipPathId = -1) {
    for (let p = 0; p < paths.length; p++) {
      const path = paths[p];
      if (path.id === skipPathId) continue;
      const pad = clearancePad + path.halfWidth;
      if (x < path.minX - pad || x > path.maxX + pad || y < path.minY - pad || y > path.maxY + pad) {
        continue;
      }
      const pts = path.points;
      const reqSq = pad * pad;
      for (let i = 0; i < pts.length; i++) {
        const dx = x - pts[i].x;
        const dy = y - pts[i].y;
        if (dx * dx + dy * dy < reqSq) return false;
      }
    }
    return true;
  }

  function isClearOfLandmarks(landmarks, x, y, radius, gap = 24) {
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      const req = lm.radius + radius + gap;
      const dx = x - lm.x;
      const dy = y - lm.y;
      if (dx * dx + dy * dy < req * req) return false;
    }
    return true;
  }

  function finalizeParallelRibbon(rawPts, meta) {
    if (rawPts.length < 6) return null;
    const points = [];
    let s = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < rawPts.length; i++) {
      const p = rawPts[i];
      if (i > 0) {
        s += Math.hypot(p.x - rawPts[i - 1].x, p.y - rawPts[i - 1].y);
      }
      const prev = rawPts[Math.max(0, i - 1)];
      const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
      const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
      const tx = Math.cos(ang);
      const ty = Math.sin(ang);
      const nx = -ty;
      const ny = tx;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      points.push({
        x: p.x,
        y: p.y,
        tx,
        ty,
        nx,
        ny,
        s,
        nodeId: p.nodeId
      });
    }
    if (s < 180) return null;
    return {
      ...meta,
      points,
      length: s,
      minX,
      maxX,
      minY,
      maxY,
      nodeStartId: rawPts[0].nodeId,
      nodeEndId: rawPts[rawPts.length - 1].nodeId
    };
  }

  function suppressOverlappingTrees(nodes, fromIdx, toIdx, parallelPaths, landmarks) {
    const start = Math.max(0, fromIdx);
    const end = Math.min(nodes.length - 1, toIdx);
    for (let i = start; i <= end; i++) {
      const n = nodes[i];
      for (const sideKey of ['treeL', 'treeR']) {
        const dist = n[sideKey];
        if (!dist || dist <= 0) continue;
        const sign = sideKey === 'treeL' ? -1 : 1;
        const tx = n.x + n.nx * sign * dist;
        const ty = n.y + n.ny * sign * dist;
        let blocked = false;
        for (let p = 0; p < parallelPaths.length; p++) {
          const path = parallelPaths[p];
          const pad = path.halfWidth + 36;
          if (tx < path.minX - pad || tx > path.maxX + pad || ty < path.minY - pad || ty > path.maxY + pad) continue;
          const padSq = pad * pad;
          const pts = path.points;
          for (let k = 0; k < pts.length; k++) {
            const dx = tx - pts[k].x;
            const dy = ty - pts[k].y;
            if (dx * dx + dy * dy < padSq) {
              blocked = true;
              break;
            }
          }
          if (blocked) break;
        }
        if (!blocked) {
          for (let m = 0; m < landmarks.length; m++) {
            const lm = landmarks[m];
            const pad = lm.radius + 26;
            const dx = tx - lm.x;
            const dy = ty - lm.y;
            if (dx * dx + dy * dy < pad * pad) {
              blocked = true;
              break;
            }
          }
        }
        if (blocked) n[sideKey] = 0;
      }
    }
  }

  const LANDMARK_SPECS = {
    // Touge Mountain Pass architecture
    VENDING_BAY:    { radius: 52, width: 88,  height: 54, isKeyLandmark: true },
    TEA_HOUSE:      { radius: 66, width: 112, height: 74, isKeyLandmark: true },
    OVERLOOK_DECK:  { radius: 54, width: 92,  height: 52, isKeyLandmark: true },
    VILLAGE_HOUSE:  { radius: 56, width: 92,  height: 62, isKeyLandmark: false },
    RADIO_TOWER:    { radius: 38, width: 52,  height: 52, isKeyLandmark: true },
    PARKED_CLUSTER: { radius: 48, width: 84,  height: 46, isKeyLandmark: false },
    // Grand Prix Circuit architecture
    PIT_GARAGE:     { radius: 74, width: 144, height: 60, isKeyLandmark: true },
    GRANDSTAND:     { radius: 76, width: 152, height: 64, isKeyLandmark: true },
    TIMING_TOWER:   { radius: 46, width: 64,  height: 64, isKeyLandmark: true },
    MARSHAL_POST:   { radius: 30, width: 42,  height: 36, isKeyLandmark: false },
    PADDOCK_TENT:   { radius: 54, width: 96,  height: 58, isKeyLandmark: false }
  };

  function makeLandmark(id, kind, x, y, angle, side, scale, seed, nodeId) {
    const spec = LANDMARK_SPECS[kind] || { radius: 48, width: 76, height: 50, isKeyLandmark: false };
    const radius = spec.radius * scale;
    return {
      id,
      kind,
      x,
      y,
      angle,
      side,
      scale,
      radius,
      width: spec.width * scale,
      height: spec.height * scale,
      seed,
      isKeyLandmark: spec.isKeyLandmark,
      nodeId,
      minX: x - radius,
      maxX: x + radius,
      minY: y - radius,
      maxY: y + radius
    };
  }

  export function buildCourseScenery(nodes, options = {}) {
    const category = options.category === 'GP' ? 'GP' : 'TOUGE';
    const courseId = String(options.courseId || 'TOUGE');
    const startNodeIdx = Number.isFinite(options.startNodeIdx) ? options.startNodeIdx : 22;
    const finishNodeIdx = Number.isFinite(options.finishNodeIdx) ? options.finishNodeIdx : Math.max(startNodeIdx + 20, nodes.length - 28);
    const fromIdx = Math.max(4, options.fromIdx ?? 4);
    const toIdx = Math.min(nodes.length - 6, options.toIdx ?? (nodes.length - 6));

    const existingPaths = options.existingPaths || [];
    const existingLandmarks = options.existingLandmarks || [];
    const parallelPaths = existingPaths.slice();
    const landmarks = existingLandmarks.slice();
    const addedPaths = [];
    const addedLandmarks = [];

    let nextPathId = options.nextPathId || (parallelPaths.length + 1);
    let nextLandmarkId = options.nextLandmarkId || (landmarks.length + 1);

    const rng = createSeededRng(hashSeedString(`SCENERY::${courseId}::${category}::${nodes[fromIdx]?.id || 0}`));
    const grid = buildNodeSpatialGrid(nodes);

    if (category === 'GP') {
      // 1. GP Parallel Pit Lanes (Start/Finish straight + optional finish straight complex)
      const pitHalfWidth = 34;
      const pitOffsetExtra = 64; // inner edge at halfWidth + 30 (6px beyond shoulder + 24px pit wall/apron)
      const pitCandidates = [];

      if (fromIdx <= startNodeIdx + 20 && toIdx >= startNodeIdx) {
        pitCandidates.push({
          a: Math.max(4, startNodeIdx - 12),
          b: Math.min(nodes.length - 8, startNodeIdx + 34),
          isStartPit: true
        });
      }
      if (finishNodeIdx - startNodeIdx > 90 && fromIdx <= finishNodeIdx && toIdx >= finishNodeIdx - 34) {
        pitCandidates.push({
          a: Math.max(startNodeIdx + 44, finishNodeIdx - 34),
          b: Math.min(nodes.length - 8, finishNodeIdx + 8),
          isStartPit: false
        });
      }

      for (const cand of pitCandidates) {
        let bestRibbon = null;
        let bestSide = 1;
        for (const side of [1, -1]) {
          const raw = [];
          for (let i = cand.a; i <= cand.b; i++) {
            const n = nodes[i];
            if (Math.abs(n.kappa) > 0.0024) {
              if (raw.length >= 12) break;
              raw.length = 0;
              continue;
            }
            const dist = n.halfWidth + pitOffsetExtra;
            const px = n.x + n.nx * side * dist;
            const py = n.y + n.ny * side * dist;
            const ok = hasTrackClearance(
              grid,
              px,
              py,
              pitHalfWidth + 56,
              { min: Math.max(0, i - 16), max: Math.min(nodes.length - 1, i + 16) },
              pitHalfWidth + 24
            );
            if (!ok) {
              if (raw.length >= 12) break;
              raw.length = 0;
              continue;
            }
            if (raw.length > 0) {
              const prev = raw[raw.length - 1];
              const step = Math.hypot(px - prev.x, py - prev.y);
              if (step < 10 || step > 70) {
                if (raw.length >= 12) break;
                raw.length = 0;
                continue;
              }
            }
            raw.push({ x: px, y: py, nodeId: n.id, nodeIdx: i });
          }
          if (raw.length >= 12 && (!bestRibbon || raw.length > bestRibbon.length)) {
            bestRibbon = raw;
            bestSide = side;
          }
        }

        if (bestRibbon) {
          const ribbon = finalizeParallelRibbon(bestRibbon, {
            id: nextPathId++,
            kind: 'GP_PIT_LANE',
            halfWidth: pitHalfWidth,
            side: bestSide,
            speed: 112 + rng() * 18,
            vehicleCount: bestRibbon.length >= 24 ? 2 : 1,
            seed: rng(),
            isStartPit: cand.isStartPit
          });
          if (ribbon) {
            parallelPaths.push(ribbon);
            addedPaths.push(ribbon);

            // Place Pit Garage buildings + Timing Tower hugging the outer apron of the pit lane
            const garageSpacing = 9;
            const midIdx = Math.floor(ribbon.points.length * 0.45);
            for (let k = 4; k < ribbon.points.length - 4; k += garageSpacing) {
              const pt = ribbon.points[k];
              const isTowerSpot = cand.isStartPit && Math.abs(k - midIdx) < garageSpacing * 0.6;
              const kind = isTowerSpot ? 'TIMING_TOWER' : 'PIT_GARAGE';
              const spec = LANDMARK_SPECS[kind];
              const outDist = pitHalfWidth + spec.height * 0.5 + 22;
              const lx = pt.x + pt.nx * bestSide * outDist;
              const ly = pt.y + pt.ny * bestSide * outDist;
              const ang = Math.atan2(pt.ty, pt.tx);
              if (
                hasTrackClearance(grid, lx, ly, spec.radius + 32)
                && isClearOfParallelPaths(parallelPaths, lx, ly, spec.radius + 10, ribbon.id)
                && isClearOfLandmarks(landmarks, lx, ly, spec.radius, 12)
              ) {
                const lm = makeLandmark(nextLandmarkId++, kind, lx, ly, ang, bestSide, 1.0, rng(), pt.nodeId);
                landmarks.push(lm);
                addedLandmarks.push(lm);
              }
            }

            // Place opposite-side main grandstand facing the pit lane on the start straight
            if (cand.isStartPit && bestRibbon.length >= 14) {
              const oppSide = -bestSide;
              for (const frac of [0.28, 0.72]) {
                const idx = bestRibbon[Math.floor(bestRibbon.length * frac)].nodeIdx;
                const n = nodes[idx];
                const spec = LANDMARK_SPECS.GRANDSTAND;
                const dist = n.halfWidth + 104;
                const lx = n.x + n.nx * oppSide * dist;
                const ly = n.y + n.ny * oppSide * dist;
                if (
                  hasTrackClearance(grid, lx, ly, spec.radius + 26)
                  && isClearOfParallelPaths(parallelPaths, lx, ly, spec.radius + 20)
                  && isClearOfLandmarks(landmarks, lx, ly, spec.radius, 22)
                ) {
                  const lm = makeLandmark(nextLandmarkId++, 'GRANDSTAND', lx, ly, n.angle, oppSide, 1.0, rng(), n.id);
                  landmarks.push(lm);
                  addedLandmarks.push(lm);
                }
              }
            }
          }
        }
      }

      // 2. GP Trackside Landmarks along the rest of the circuit (Grandstands, Paddock Tents, Marshal Posts)
      const stepStride = nodes.length > 900 ? 22 : 16;
      for (let i = fromIdx + 8; i <= toIdx - 6; i += stepStride) {
        const n = nodes[i];
        const absK = Math.abs(n.kappa);
        const preferredSide = absK > 0.0014 ? -Math.sign(n.kappa) : (rng() < 0.5 ? 1 : -1);
        let kind;
        if (absK > 0.0024) {
          kind = rng() < 0.65 ? 'MARSHAL_POST' : 'GRANDSTAND';
        } else if (absK < 0.0009) {
          kind = rng() < 0.58 ? 'GRANDSTAND' : 'PADDOCK_TENT';
        } else {
          kind = rng() < 0.45 ? 'GRANDSTAND' : (rng() < 0.72 ? 'PADDOCK_TENT' : 'MARSHAL_POST');
        }
        const scale = kind === 'GRANDSTAND' ? (0.92 + rng() * 0.22) : (0.9 + rng() * 0.2);
        const spec = LANDMARK_SPECS[kind];
        const rad = spec.radius * scale;
        const margin = kind === 'MARSHAL_POST' ? 76 : (kind === 'GRANDSTAND' ? 114 : 112);

        for (const side of [preferredSide, -preferredSide]) {
          const dist = n.halfWidth + margin + rng() * 24;
          const lx = n.x + n.nx * side * dist;
          const ly = n.y + n.ny * side * dist;
          if (
            hasTrackClearance(grid, lx, ly, rad + 28)
            && isClearOfParallelPaths(parallelPaths, lx, ly, rad + 24)
            && isClearOfLandmarks(landmarks, lx, ly, rad, 40)
          ) {
            const lm = makeLandmark(nextLandmarkId++, kind, lx, ly, n.angle, side, scale, rng(), n.id);
            landmarks.push(lm);
            addedLandmarks.push(lm);
            break;
          }
        }
      }
    } else {
      // ======================================================================
      // TOUGE MOUNTAIN PASS: Parallel Valley Roads + Japanese Roadside Scenes
      // ======================================================================
      const roadHalfWidth = 30;
      const minRibbonNodes = 10;
      const maxRibbonNodes = 44;
      let cooldownUntil = Math.max(fromIdx + 4, startNodeIdx - 2);
      let sideToggle = rng() < 0.5 ? 1 : -1;

      for (let i = cooldownUntil; i <= toIdx - minRibbonNodes; i++) {
        if (i < cooldownUntil) continue;
        const n0 = nodes[i];
        if (Math.abs(n0.kappa) > 0.0022) continue;

        // Prefer outer side of gentle bends so parallel offset expands cleanly
        const firstSide = Math.abs(n0.kappa) > 0.0005 ? -Math.sign(n0.kappa) : sideToggle;
        let chosenRaw = null;
        let chosenSide = firstSide;

        for (const side of [firstSide, -firstSide]) {
          const raw = [];
          const baseExtra = 162 + rng() * 24;
          for (let j = i; j < Math.min(toIdx, i + maxRibbonNodes); j++) {
            const nj = nodes[j];
            if (Math.abs(nj.kappa) > 0.0023) break;
            const wave = Math.sin((j - i) * 0.14) * 10;
            const dist = nj.halfWidth + baseExtra + wave;
            const px = nj.x + nj.nx * side * dist;
            const py = nj.y + nj.ny * side * dist;
            if (!hasTrackClearance(grid, px, py, roadHalfWidth + 68)) break;
            if (!isClearOfParallelPaths(parallelPaths, px, py, roadHalfWidth + 46)) break;
            if (raw.length > 0) {
              const prev = raw[raw.length - 1];
              const step = Math.hypot(px - prev.x, py - prev.y);
              if (step < 10 || step > 68) break;
            }
            raw.push({ x: px, y: py, nodeId: nj.id });
          }
          if (raw.length >= minRibbonNodes) {
            chosenRaw = raw;
            chosenSide = side;
            break;
          }
        }

        if (chosenRaw) {
          const ribbon = finalizeParallelRibbon(chosenRaw, {
            id: nextPathId++,
            kind: 'TOUGE_ROAD',
            halfWidth: roadHalfWidth,
            side: chosenSide,
            speed: 220 + rng() * 75,
            vehicleCount: chosenRaw.length >= 30 ? 4 : (chosenRaw.length >= 18 ? 3 : 2),
            seed: rng()
          });
          if (ribbon) {
            parallelPaths.push(ribbon);
            addedPaths.push(ribbon);
            sideToggle = -chosenSide;
            cooldownUntil = i + chosenRaw.length + 22;
          }
        }
      }

      // Guaranteed signature rest-stop Vending Bay near start line (if in range)
      if (fromIdx <= startNodeIdx + 8 && toIdx >= startNodeIdx) {
        let placedStartBay = false;
        for (const delta of [4, 1, 8, -2, 12]) {
          const idx = Math.max(4, Math.min(nodes.length - 6, startNodeIdx + delta));
          const n = nodes[idx];
          const spec = LANDMARK_SPECS.VENDING_BAY;
          for (const side of [1, -1]) {
            const dist = n.halfWidth + 88;
            const lx = n.x + n.nx * side * dist;
            const ly = n.y + n.ny * side * dist;
            if (
              hasTrackClearance(grid, lx, ly, spec.radius + 26)
              && isClearOfParallelPaths(parallelPaths, lx, ly, spec.radius + 24)
              && isClearOfLandmarks(landmarks, lx, ly, spec.radius, 24)
            ) {
              const lm = makeLandmark(nextLandmarkId++, 'VENDING_BAY', lx, ly, n.angle, side, 1.0, rng(), n.id);
              landmarks.push(lm);
              addedLandmarks.push(lm);
              placedStartBay = true;
              break;
            }
          }
          if (placedStartBay) break;
        }
      }

      // Roadside Touge Buildings, Tea Houses, Overlooks, Radio Towers & Parked Turnouts
      const stride = 15;
      const tougeFallbackCycle = ['TEA_HOUSE', 'VILLAGE_HOUSE', 'OVERLOOK_DECK', 'PARKED_CLUSTER', 'RADIO_TOWER', 'VENDING_BAY'];
      let lastKind = landmarks.length > 0 ? landmarks[landmarks.length - 1].kind : '';
      for (let i = fromIdx + 6; i <= toIdx - 6; i += stride) {
        const n = nodes[i];
        const absK = Math.abs(n.kappa);
        const preferredSide = absK > 0.0012 ? -Math.sign(n.kappa) : (rng() < 0.5 ? 1 : -1);

        let kind;
        const roll = rng();
        if (absK > 0.0024) {
          kind = roll < 0.44 ? 'OVERLOOK_DECK' : (roll < 0.72 ? 'RADIO_TOWER' : 'TEA_HOUSE');
        } else {
          if (roll < 0.28) kind = 'TEA_HOUSE';
          else if (roll < 0.52) kind = 'VILLAGE_HOUSE';
          else if (roll < 0.64) kind = 'VENDING_BAY';
          else if (roll < 0.80) kind = 'PARKED_CLUSTER';
          else if (roll < 0.91) kind = 'OVERLOOK_DECK';
          else kind = 'RADIO_TOWER';
        }
        if (kind === lastKind) {
          const idxCycle = tougeFallbackCycle.indexOf(kind);
          kind = tougeFallbackCycle[(idxCycle + 1) % tougeFallbackCycle.length];
        }

        const scale = 0.88 + rng() * 0.24;
        const spec = LANDMARK_SPECS[kind];
        const rad = spec.radius * scale;
        const baseMargin = (kind === 'VILLAGE_HOUSE' || kind === 'RADIO_TOWER') ? 116 : 94;

        for (const side of [preferredSide, -preferredSide]) {
          const dist = n.halfWidth + baseMargin + rng() * 28;
          const lx = n.x + n.nx * side * dist;
          const ly = n.y + n.ny * side * dist;
          if (
            hasTrackClearance(grid, lx, ly, rad + 28)
            && isClearOfParallelPaths(parallelPaths, lx, ly, rad + 24)
            && isClearOfLandmarks(landmarks, lx, ly, rad, 38)
          ) {
            const lm = makeLandmark(nextLandmarkId++, kind, lx, ly, n.angle, side, scale, rng(), n.id);
            landmarks.push(lm);
            addedLandmarks.push(lm);
            lastKind = kind;
            break;
          }
        }
      }
    }

    suppressOverlappingTrees(nodes, fromIdx, toIdx, addedPaths.length ? parallelPaths : existingPaths, addedLandmarks.length ? landmarks : existingLandmarks);

    return {
      category,
      parallelPaths,
      landmarks,
      nextPathId,
      nextLandmarkId
    };
  }

  export function appendUnlimitedSceneryChunk(scenery, nodes, fromIdx, toIdx) {
    const base = scenery || {
      category: 'TOUGE',
      parallelPaths: [],
      landmarks: [],
      nextPathId: 1,
      nextLandmarkId: 1
    };
    if (toIdx <= fromIdx + 4) return base;
    return buildCourseScenery(nodes, {
      category: 'TOUGE',
      courseId: 'UNLIMITED',
      startNodeIdx: 28,
      finishNodeIdx: nodes.length - 6,
      fromIdx,
      toIdx,
      existingPaths: base.parallelPaths,
      existingLandmarks: base.landmarks,
      nextPathId: base.nextPathId,
      nextLandmarkId: base.nextLandmarkId
    });
  }

  export function pruneSceneryBeforeNodeId(scenery, minNodeId) {
    if (!scenery) return scenery;
    scenery.parallelPaths = scenery.parallelPaths.filter((p) => p.nodeEndId >= minNodeId);
    scenery.landmarks = scenery.landmarks.filter((l) => l.nodeId >= minNodeId);
    return scenery;
  }

  function sampleRibbonAtS(path, sQuery) {
    const pts = path.points;
    const clampedS = Math.max(0, Math.min(path.length, sQuery));
    let lo = 0;
    let hi = pts.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].s <= clampedS) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const span = Math.max(1e-5, b.s - a.s);
    const t = Math.max(0, Math.min(1, (clampedS - a.s) / span));
    const tx = a.tx + (b.tx - a.tx) * t;
    const ty = a.ty + (b.ty - a.ty) * t;
    const len = Math.hypot(tx, ty) || 1;
    const ux = tx / len;
    const uy = ty / len;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      tx: ux,
      ty: uy,
      nx: -uy,
      ny: ux
    };
  }

  export function evaluateAmbientTraffic(path, timeSec) {
    if (!path || !path.points || path.points.length < 2 || path.length < 180) return [];
    const t = Number.isFinite(timeSec) ? timeSec : 0;
    const isPit = path.kind === 'GP_PIT_LANE';
    const isOpposite = !isPit;
    const count = Math.max(1, path.vehicleCount || (isPit ? 1 : 2));
    const speed = path.speed || (isPit ? 115 : 250);
    const padBuffer = isPit ? 90 : 140;
    const cycleLen = path.length + padBuffer;
    const fadeDist = isPit ? 75 : 115;
    const seedOffset = (path.seed || 0.37) * cycleLen;
    const laneShift = isPit ? (-path.side * 6) : -7;

    const cars = [];
    for (let i = 0; i < count; i++) {
      const phase = seedOffset + (i / count) * cycleLen;
      let rawPos;
      if (isOpposite) {
        rawPos = ((phase - t * speed) % cycleLen + cycleLen) % cycleLen;
      } else {
        rawPos = ((phase + t * speed) % cycleLen + cycleLen) % cycleLen;
      }
      const s = rawPos - padBuffer * 0.5;
      if (s < 0 || s > path.length) continue;

      const fade = Math.max(0, Math.min(1, s / fadeDist, (path.length - s) / fadeDist));
      if (fade <= 0.02) continue;

      const sample = sampleRibbonAtS(path, s);
      const dirX = isOpposite ? -sample.tx : sample.tx;
      const dirY = isOpposite ? -sample.ty : sample.ty;
      cars.push({
        x: sample.x + sample.nx * laneShift,
        y: sample.y + sample.ny * laneShift,
        angle: Math.atan2(dirY, dirX),
        s,
        alpha: fade,
        isOpposite,
        isPit,
        colorIdx: (Math.floor((path.id * 7 + i * 3)) % 5)
      });
    }
    return cars;
  }

  function finalizeCourse(tb, extraRearNodes, meta) {
    const startNodeIdx = 10 + extraRearNodes;
    const finishNodeIdx = tb.nodes.length - 36;

    tb.nodes[startNodeIdx - 5].marker = 'START_BARRICADE';
    tb.nodes[startNodeIdx + 3].marker = 'START_GANTRY';
    tb.nodes[finishNodeIdx].marker = 'FINISH_GANTRY';
    tb.nodes[finishNodeIdx + 12].marker = 'END_BARRICADE';

    const scenery = buildCourseScenery(tb.nodes, {
      category: meta.category,
      courseId: meta.id,
      startNodeIdx,
      finishNodeIdx
    });

    return {
      ...meta,
      nodes: tb.nodes,
      bounds: computeBounds(tb.nodes),
      scenery,
      startNodeIdx,
      finishNodeIdx,
      startS: tb.nodes[startNodeIdx].s,
      finishS: tb.nodes[finishNodeIdx].s
    };
  }

  // ==========================================================================
  // 1. MT. AKINA (Initial D Classic - 5 Consecutive Hairpins + Gutter Hooks)
  // ==========================================================================
  function buildAkinaTrack() {
    const tb = new TrackBuilder(true);
    const hw = 114;
    const extraRear = 18;
    tb.reset(hw, extraRear * NODE_STEP, -extraRear * NODE_STEP);

    tb.appendSegment(440 + extraRear * NODE_STEP, 0, 0, 'AKINA START TOWER', hw, true);
    tb.appendSegment(430, 1 / 430, 1, 'OPENING SWEEPER', hw, true);
    tb.appendSegment(230, 0, 1, 'OPENING SWEEPER', hw, false);

    tb.appendSegment(285, -1 / 270, 2, 'REDWOOD S-BENDS', hw, true);
    tb.appendSegment(95, 0, 2, 'REDWOOD S-BENDS', hw, false);
    tb.appendSegment(295, 1 / 260, 2, 'REDWOOD S-BENDS', hw, true);
    tb.appendSegment(270, 0, 2, 'REDWOOD S-BENDS', hw, false);

    tb.appendSegment(260, -1 / 320, 3, 'GUTTER APPROACH', hw, false);
    tb.appendSegment(230, 0, 3, '5-HAIRPIN #1', hw, false);
    tb.appendSegment(520, -1 / 205, 3, '5-HAIRPIN #1', hw, true);
    tb.appendSegment(260, 0, 3, 'CHUTE #1', hw, false);

    tb.appendSegment(530, 1 / 205, 4, '5-HAIRPIN #2', hw, true);
    tb.appendSegment(260, 0, 4, 'CHUTE #2', hw, false);

    tb.appendSegment(525, -1 / 202, 5, '5-HAIRPIN #3', hw, true);
    tb.appendSegment(250, 0, 5, 'CHUTE #3', hw, false);

    tb.appendSegment(525, 1 / 200, 6, '5-HAIRPIN #4', hw, true);
    tb.appendSegment(230, 0, 6, 'SHORT CHUTE', hw, false);
    tb.appendSegment(505, -1 / 205, 7, '5-HAIRPIN #5', hw, true);

    tb.appendSegment(270, 1 / 390, 8, 'HOTEL FINISH BLAST', hw, true);
    tb.appendSegment(1060, 0, 8, 'FINISH GATE', hw, true);

    return finalizeCourse(tb, extraRear, {
      id: 'AKINA',
      name: 'MT. AKINA',
      tag: 'INITIAL D // 5 HAIRPINS',
      category: 'TOUGE',
      hasGutters: true
    });
  }

 // ==========================================================================
  // 2. IROHAZAKA (Initial D Emperor Home - Relentless Tight Switchback Ladder)
  // ==========================================================================
  function buildIrohazakaTrack() {
    const tb = new TrackBuilder(true);
    const hw = 100; // Narrow, technical mountain ledges
    const extraRear = 18;
    tb.reset(hw, extraRear * NODE_STEP, -extraRear * NODE_STEP);

    tb.appendSegment(420 + extraRear * NODE_STEP, 0, 0, 'AKECHIDAIRA SUMMIT', hw, true);
    tb.appendSegment(290, 1 / 260, 1, 'ENTRY DROP', hw, true);
    tb.appendSegment(220, 0, 1, 'UPPER LEDGE', hw, false);

    // 7 relentless rhythmic switchbacks (spaced so hairpins never overlap)
    for (let i = 1; i <= 7; i++) {
      const dir = (i % 2 === 1) ? -1 : 1;
      const rad = 195 + (i % 2) * 10;
      tb.appendSegment(460, dir / rad, i + 1, `IROHA HAIRPIN #${i}`, hw, true);
      tb.appendSegment(i === 4 ? 360 : 280, 0, i + 1, i === 4 ? 'BRIDGE JUMP CHUTE' : `DROP CHUTE #${i}`, hw, false);
    }

    tb.appendSegment(240, -1 / 310, 9, 'VALLEY EXIT', hw, true);
    tb.appendSegment(1040, 0, 9, 'CHUZENJI FINISH', hw, true);

    return finalizeCourse(tb, extraRear, {
      id: 'IROHAZAKA',
      name: 'IROHAZAKA',
      tag: 'INITIAL D // SWITCHBACKS',
      category: 'TOUGE',
      hasGutters: false
    });
  }
  // ==========================================================================
  // 3. USUI PASS (Initial D Impact Blue - Technical S-Bends + Iconic C-121)
  // ==========================================================================
  function buildUsuiTrack() {
    const tb = new TrackBuilder(false);
    const hw = 108;
    const extraRear = 18;
    tb.reset(hw, extraRear * NODE_STEP, -extraRear * NODE_STEP);

    tb.appendSegment(450 + extraRear * NODE_STEP, 0, 0, 'KARUIZAWA START', hw, true);
    tb.appendTurnDeg(52, 310, 1, 'USUI S-BEND 1', hw, true);
    tb.appendSegment(90, 0, 1, 'USUI S-BEND 1', hw, false);
    tb.appendTurnDeg(-64, 290, 1, 'USUI S-BEND 2', hw, true);
    tb.appendSegment(120, 0, 1, 'FOREST APPROACH', hw, false);

    tb.appendTurnDeg(85, 250, 2, 'OLD BRIDGE BEND', hw, true);
    tb.appendSegment(240, 0, 2, 'MEGANEBASHI STRAIGHT', hw, false);
    tb.appendTurnDeg(-115, 215, 3, 'HAIRPIN CURVE 45', hw, true);
    tb.appendSegment(220, 0, 3, 'C-121 APPROACH', hw, false);

    // Famous C-121: Long sweeping double-apex wide exit corner
    tb.appendTurnDeg(78, 410, 4, 'C-121 ENTRY', hw + 8, true);
    tb.appendTurnDeg(68, 330, 4, 'C-121 LATE APEX', hw - 4, true);
    tb.appendSegment(320, 0, 5, 'C-121 EXIT BLAST', hw, false);

    tb.appendTurnDeg(-62, 275, 6, 'RHYTHM CHICANE L', hw, true);
    tb.appendTurnDeg(62, 275, 6, 'RHYTHM CHICANE R', hw, true);
    tb.appendSegment(140, 0, 6, 'FINAL APPROACH', hw, false);
    tb.appendTurnDeg(-95, 230, 7, 'FINAL SWITCHBACK', hw, true);
    tb.appendSegment(1050, 0, 8, 'YOKOKAWA FINISH', hw, true);

    return finalizeCourse(tb, extraRear, {
      id: 'USUI',
      name: 'USUI PASS',
      tag: 'INITIAL D // C-121 APEX',
      category: 'TOUGE',
      hasGutters: true
    });
  }

  // ==========================================================================
  // 4. REAL NÜRBURGRING NORDSCHLEIFE (True 20.8 km Green Hell Circuit Layout)
  // ==========================================================================
  function evalCentripetalCatmullRom(p0, p1, p2, p3, u) {
    const alpha = 0.5;
    const d01 = Math.max(1e-3, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const d12 = Math.max(1e-3, Math.hypot(p2.x - p1.x, p2.y - p1.y));
    const d23 = Math.max(1e-3, Math.hypot(p3.x - p2.x, p3.y - p2.y));

    const t0 = 0;
    const t1 = t0 + Math.pow(d01, alpha);
    const t2 = t1 + Math.pow(d12, alpha);
    const t3 = t2 + Math.pow(d23, alpha);
    const t = t1 + (t2 - t1) * u;

    const lerpPt = (a, b, ta, tb) => {
      const denom = Math.max(1e-6, tb - ta);
      const w = (t - ta) / denom;
      return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w };
    };

    const A1 = lerpPt(p0, p1, t0, t1);
    const A2 = lerpPt(p1, p2, t1, t2);
    const A3 = lerpPt(p2, p3, t2, t3);
    const B1 = lerpPt(A1, A2, t0, t2);
    const B2 = lerpPt(A2, A3, t1, t3);
    return lerpPt(B1, B2, t1, t2);
  }

  function buildSplineCourse(waypoints, scalePx, meta) {
    // 1. Sample dense curve across centripetal Catmull-Rom spans
    const pts = waypoints.map((w) => ({
      x: w.x * scalePx,
      y: w.y * scalePx,
      hw: w.hw || 120,
      sectorId: w.sectorId || 0,
      sectorName: w.sectorName || 'TRACK',
      lamp: Boolean(w.lamp)
    }));

    const dense = [];
    const subPerSeg = 26;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const startK = i === 0 ? 0 : 1;
      for (let k = startK; k <= subPerSeg; k++) {
        const u = k / subPerSeg;
        const pos = evalCentripetalCatmullRom(p0, p1, p2, p3, u);
        dense.push({
          x: pos.x,
          y: pos.y,
          hw: p1.hw + (p2.hw - p1.hw) * u,
          sectorId: u < 0.5 ? p1.sectorId : p2.sectorId,
          sectorName: u < 0.5 ? p1.sectorName : p2.sectorName,
          lamp: u < 0.5 ? p1.lamp : p2.lamp
        });
      }
    }

    // 2. Resample to uniform NODE_STEP arc length
    const cumS = [0];
    for (let i = 1; i < dense.length; i++) {
      cumS.push(cumS[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y));
    }
    const totalLen = cumS[cumS.length - 1];
    const count = Math.max(120, Math.floor(totalLen / NODE_STEP));

    const sampled = [];
    let j = 0;
    for (let i = 0; i <= count; i++) {
      const targetS = (i / count) * totalLen;
      while (j < cumS.length - 2 && cumS[j + 1] < targetS) j++;
      const segLen = Math.max(1e-5, cumS[j + 1] - cumS[j]);
      const a = Math.max(0, Math.min(1, (targetS - cumS[j]) / segLen));
      const pA = dense[j];
      const pB = dense[j + 1];
      sampled.push({
        x: pA.x + (pB.x - pA.x) * a,
        y: pA.y + (pB.y - pA.y) * a,
        hw: pA.hw + (pB.hw - pA.hw) * a,
        s: targetS,
        sectorId: a < 0.5 ? pA.sectorId : pB.sectorId,
        sectorName: a < 0.5 ? pA.sectorName : pB.sectorName,
        lamp: a < 0.5 ? pA.lamp : pB.lamp
      });
    }

    // 2b. Gentle interior Laplacian smoothing to keep inner guardrail radius safely above road halfWidth
    const smoothPasses = meta.smoothPasses ?? 10;
    const lockMargin = 18;
    for (let pass = 0; pass < smoothPasses; pass++) {
      const nextX = new Float64Array(sampled.length);
      const nextY = new Float64Array(sampled.length);
      for (let i = 0; i < sampled.length; i++) {
        if (i < lockMargin || i >= sampled.length - lockMargin) {
          nextX[i] = sampled[i].x;
          nextY[i] = sampled[i].y;
        } else {
          nextX[i] = sampled[i].x * 0.5 + (sampled[i - 1].x + sampled[i + 1].x) * 0.25;
          nextY[i] = sampled[i].y * 0.5 + (sampled[i - 1].y + sampled[i + 1].y) * 0.25;
        }
      }
      for (let i = lockMargin; i < sampled.length - lockMargin; i++) {
        sampled[i].x = nextX[i];
        sampled[i].y = nextY[i];
      }
    }
    sampled[0].s = 0;
    for (let i = 1; i < sampled.length; i++) {
      sampled[i].s = sampled[i - 1].s + Math.hypot(sampled[i].x - sampled[i - 1].x, sampled[i].y - sampled[i - 1].y);
    }

    // 3. Build TrackBuilder-compatible node objects with exact tangents, normals & curvature
    const nodes = [];
    for (let i = 0; i < sampled.length; i++) {
      const prev = sampled[Math.max(0, i - 1)];
      const cur = sampled[i];
      const next = sampled[Math.min(sampled.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const angle = Math.atan2(dy, dx);
      const tx = Math.cos(angle);
      const ty = Math.sin(angle);
      const nx = -ty;
      const ny = tx;

      const h1 = Math.sin(i * 12.9898) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(i * 78.233 + 3.1) * 29432.123;
      const r2 = h2 - Math.floor(h2);

      nodes.push({
        id: i,
        x: cur.x,
        y: cur.y,
        angle,
        tx,
        ty,
        nx,
        ny,
        kappa: 0,
        s: cur.s,
        halfWidth: cur.hw,
        sectorId: cur.sectorId,
        sectorName: cur.sectorName,
        hasLamp: (i % 18 === 0) || (cur.lamp && i % 9 === 0),
        marker: null,
        treeL: (i % 2 === 0) ? (cur.hw + 52 + r1 * 125) : 0,
        treeR: (i % 2 === 1) ? (cur.hw + 52 + r2 * 125) : 0,
        treeScale: 0.78 + r1 * 0.55
      });
    }

    // Compute smooth curvature kappa = dAngle / ds
    for (let i = 1; i < nodes.length - 1; i++) {
      let dAng = nodes[i + 1].angle - nodes[i - 1].angle;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      const ds = Math.max(1e-3, nodes[i + 1].s - nodes[i - 1].s);
      nodes[i].kappa = dAng / ds;
    }

    const startNodeIdx = 22;
    const finishNodeIdx = nodes.length - 28;
    nodes[startNodeIdx - 5].marker = 'START_BARRICADE';
    nodes[startNodeIdx + 3].marker = 'START_GANTRY';
    nodes[finishNodeIdx].marker = 'FINISH_GANTRY';
    nodes[finishNodeIdx + 12].marker = 'END_BARRICADE';

    const scenery = buildCourseScenery(nodes, {
      category: meta.category,
      courseId: meta.id,
      startNodeIdx,
      finishNodeIdx
    });

    return {
      ...meta,
      nodes,
      bounds: computeBounds(nodes),
      scenery,
      startNodeIdx,
      finishNodeIdx,
      startS: nodes[startNodeIdx].s,
      finishS: nodes[finishNodeIdx].s
    };
  }

  function buildNurburgringTrack() {
    const hw = 122;
    // Real Nürburgring Nordschleife (20.832 km) clockwise GPS-proportioned silhouette:
    // T13 Start -> Sabine-Schmitz-Kurve -> Hatzenbach -> Hocheichen -> Flugplatz ->
    // Schwedenkreuz -> Aremberg -> Fuchsröhre -> Adenauer Forst -> Metzgesfeld ->
    // Kallenhard -> Wehrseifen -> Ex-Mühle -> Bergwerk -> Kesselchen -> Klostertal ->
    // Caracciola-Karussell -> Hohe Acht -> Wippermann -> Eschbach -> Brünnchen ->
    // Pflanzgarten -> Schwalbenschwanz -> Galgenkopf -> Döttinger Höhe -> Tiergarten
    const waypoints = [
      // T13 Start Straight heading SW toward Sabine-Schmitz-Kurve
      { x: -0.22, y: 0.48, hw: hw + 8, sectorId: 0, sectorName: 'T13 START STRAIGHT', lamp: true },
      { x: -0.58, y: 0.72, hw: hw + 6, sectorId: 0, sectorName: 'T13 START STRAIGHT', lamp: true },
      { x: -0.96, y: 0.86, hw: hw + 2, sectorId: 0, sectorName: 'SABINE-SCHMITZ-KURVE', lamp: true },
      // Hatzenbach Esses (SW technical lobe)
      { x: -1.32, y: 0.70, hw, sectorId: 1, sectorName: 'HATZENBACH ENTRY', lamp: true },
      { x: -1.52, y: 0.36, hw: hw - 4, sectorId: 1, sectorName: 'HATZENBACH ESSES', lamp: true },
      { x: -1.42, y: 0.00, hw: hw - 4, sectorId: 1, sectorName: 'HATZENBACH ESSES', lamp: true },
      { x: -1.72, y: -0.32, hw: hw - 4, sectorId: 1, sectorName: 'HATZENBACH BOW', lamp: true },
      // Hocheichen -> Quiddelbacher Höhe -> Flugplatz
      { x: -1.92, y: -0.74, hw, sectorId: 2, sectorName: 'HOCHEICHEN', lamp: true },
      { x: -1.70, y: -1.20, hw, sectorId: 2, sectorName: 'QUIDDELBACHER HÖHE' },
      { x: -1.52, y: -1.68, hw: hw + 2, sectorId: 2, sectorName: 'FLUGPLATZ CREST', lamp: true },
      { x: -1.14, y: -2.02, hw, sectorId: 2, sectorName: 'FLUGPLATZ DOUBLE-R', lamp: true },
      // Schwedenkreuz flat-out kink -> Aremberg right hairpin
      { x: -0.68, y: -2.42, hw: hw + 4, sectorId: 3, sectorName: 'SCHWEDENKREUZ', lamp: true },
      { x: -0.44, y: -2.96, hw: hw + 2, sectorId: 3, sectorName: 'SCHWEDENKREUZ KINK', lamp: true },
      { x: -0.06, y: -3.38, hw, sectorId: 3, sectorName: 'AREMBERG', lamp: true },
      { x: 0.42, y: -3.20, hw, sectorId: 3, sectorName: 'AREMBERG EXIT', lamp: true },
      // Fuchsröhre plunging compression valley -> Adenauer Forst chicane
      { x: 0.72, y: -2.74, hw: hw - 4, sectorId: 4, sectorName: 'FUCHSRÖHRE', lamp: true },
      { x: 1.12, y: -2.44, hw: hw - 4, sectorId: 4, sectorName: 'FUCHSRÖHRE DIP', lamp: true },
      { x: 1.56, y: -2.62, hw, sectorId: 4, sectorName: 'ADENAUER CLIMB' },
      { x: 1.72, y: -3.08, hw: hw - 6, sectorId: 4, sectorName: 'ADENAUER FORST L', lamp: true },
      { x: 1.48, y: -3.50, hw: hw - 6, sectorId: 4, sectorName: 'ADENAUER FORST R', lamp: true },
      // Metzgesfeld -> Kallenhard
      { x: 1.82, y: -3.92, hw, sectorId: 5, sectorName: 'METZGESFELD', lamp: true },
      { x: 2.16, y: -4.34, hw, sectorId: 5, sectorName: 'METZGESFELD SWEEP', lamp: true },
      { x: 2.66, y: -4.42, hw, sectorId: 5, sectorName: 'KALLENHARD', lamp: true },
      { x: 2.98, y: -4.04, hw: hw - 4, sectorId: 5, sectorName: 'MISS-HIT-MISS', lamp: true },
      // Wehrseifen -> Breitscheid -> Ex-Mühle -> Bergwerk
      { x: 3.30, y: -3.66, hw: hw - 6, sectorId: 6, sectorName: 'WEHRSEIFEN DROP', lamp: true },
      { x: 3.68, y: -3.68, hw: hw - 6, sectorId: 6, sectorName: 'WEHRSEIFEN', lamp: true },
      { x: 4.02, y: -3.38, hw: hw - 4, sectorId: 6, sectorName: 'BREITSCHEID BRIDGE', lamp: true },
      { x: 4.44, y: -3.44, hw, sectorId: 6, sectorName: 'EX-MÜHLE', lamp: true },
      { x: 4.86, y: -3.54, hw, sectorId: 7, sectorName: 'BERGWERK', lamp: true },
      { x: 5.22, y: -3.18, hw, sectorId: 7, sectorName: 'BERGWERK EXIT', lamp: true },
      // Kesselchen uphill flat-out blast -> Klostertal -> Steilstrecke
      { x: 5.66, y: -2.90, hw: hw + 4, sectorId: 7, sectorName: 'KESSELCHEN BLAST' },
      { x: 6.18, y: -2.74, hw: hw + 4, sectorId: 7, sectorName: 'MUTKURVE', lamp: true },
      { x: 6.66, y: -2.44, hw: hw + 2, sectorId: 8, sectorName: 'KLOSTERTAL', lamp: true },
      { x: 6.86, y: -1.96, hw, sectorId: 8, sectorName: 'STEILSTRECKEN', lamp: true },
      // Iconic 210° Banked Caracciola-Karussell!
      { x: 6.46, y: -1.68, hw: hw - 6, sectorId: 8, sectorName: 'KARUSSELL ENTRY', lamp: true },
      { x: 6.12, y: -1.40, hw: hw - 8, sectorId: 8, sectorName: 'CARACCIOLA KARUSSELL', lamp: true },
      { x: 6.32, y: -1.04, hw: hw - 8, sectorId: 8, sectorName: 'CARACCIOLA KARUSSELL', lamp: true },
      // Hohe Acht -> Hedwigshöhe -> Wippermann -> Eschbach
      { x: 6.76, y: -0.84, hw, sectorId: 9, sectorName: 'HOHE ACHT', lamp: true },
      { x: 6.66, y: -0.36, hw, sectorId: 9, sectorName: 'HEDWIGSHÖHE', lamp: true },
      { x: 6.18, y: -0.18, hw, sectorId: 9, sectorName: 'WIPPERMANN', lamp: true },
      { x: 5.74, y: -0.44, hw: hw - 4, sectorId: 9, sectorName: 'WIPPERMANN ESSES', lamp: true },
      { x: 5.30, y: -0.14, hw, sectorId: 9, sectorName: 'ESCHBACH', lamp: true },
      // Brünnchen -> Eiskurve -> Pflanzgarten I & II
      { x: 4.86, y: -0.26, hw, sectorId: 10, sectorName: 'BRÜNNCHEN 1', lamp: true },
      { x: 4.50, y: 0.06, hw, sectorId: 10, sectorName: 'BRÜNNCHEN 2', lamp: true },
      { x: 4.24, y: 0.50, hw, sectorId: 10, sectorName: 'EISKURVE', lamp: true },
      { x: 3.78, y: 0.66, hw, sectorId: 10, sectorName: 'PFLANZGARTEN I', lamp: true },
      { x: 3.36, y: 1.02, hw, sectorId: 11, sectorName: 'PFLANZGARTEN JUMP', lamp: true },
      { x: 2.90, y: 0.98, hw, sectorId: 11, sectorName: 'PFLANZGARTEN II', lamp: true },
      // Stefan-Bellof-S -> Schwalbenschwanz -> Kleines Karussell -> Galgenkopf
      { x: 2.52, y: 1.38, hw, sectorId: 11, sectorName: 'STEFAN-BELLOF-S', lamp: true },
      { x: 2.12, y: 1.66, hw, sectorId: 11, sectorName: 'SCHWALBENSCHWANZ', lamp: true },
      { x: 1.68, y: 1.88, hw: hw - 4, sectorId: 12, sectorName: 'KLEINES KARUSSELL', lamp: true },
      { x: 1.24, y: 1.64, hw, sectorId: 12, sectorName: 'GALGENKOPF', lamp: true },
      // Legendary Long Döttinger Höhe Vmax Straight -> Antoniusbuche -> Tiergarten Finish!
      { x: 1.12, y: 1.20, hw: hw + 8, sectorId: 13, sectorName: 'DÖTTINGER HÖHE', lamp: true },
      { x: 0.88, y: 0.90, hw: hw + 10, sectorId: 13, sectorName: 'DÖTTINGER HÖHE', lamp: true },
      { x: 0.54, y: 0.64, hw: hw + 10, sectorId: 13, sectorName: 'ANTONIUSBUCHE', lamp: true },
      { x: 0.22, y: 0.42, hw: hw + 8, sectorId: 13, sectorName: 'TIERGARTEN FINISH', lamp: true },
      { x: -0.02, y: 0.26, hw: hw + 8, sectorId: 13, sectorName: 'TIERGARTEN FINISH', lamp: true }
    ];

    return buildSplineCourse(waypoints, 1140, {
      id: 'NURBURGRING',
      name: 'NORDSCHLEIFE',
      tag: '20.8 KM // GREEN HELL',
      category: 'GP',
      hasGutters: true,
      smoothPasses: 14
    });
  }

  // ==========================================================================
  // 5. SPA-FRANCORCHAMPS (F1 Grand Prix - Eau Rouge, Kemmel, Pouhon, Bus Stop)
  // ==========================================================================
  function buildSpaTrack() {
    const tb = new TrackBuilder(false);
    const hw = 132; // Wide F1 Grand Prix asphalt
    const extraRear = 18;
    tb.reset(hw, extraRear * NODE_STEP, -extraRear * NODE_STEP);

    // Pit Straight -> La Source Hairpin
    tb.appendSegment(520 + extraRear * NODE_STEP, 0, 0, 'SPA GRID STRAIGHT', hw, true);
    tb.appendTurnDeg(148, 215, 1, 'LA SOURCE HAIRPIN', hw, true);
    tb.appendSegment(360, 0, 1, 'EAU ROUGE RUN', hw, false);

    // Iconic Eau Rouge / Raidillon high-speed Left-Right-Left uphill complex
    tb.appendTurnDeg(-38, 430, 2, 'EAU ROUGE', hw, true);
    tb.appendTurnDeg(56, 460, 2, 'RAIDILLON CLIMB', hw, true);
    tb.appendTurnDeg(-24, 580, 2, 'RAIDILLON CREST', hw, true);

    // Kemmel Straight -> Les Combes Chicane
    tb.appendSegment(920, 0, 3, 'KEMMEL STRAIGHT', hw + 6, true);
    tb.appendTurnDeg(78, 260, 4, 'LES COMBES R', hw, true);
    tb.appendTurnDeg(-74, 265, 4, 'LES COMBES L', hw, true);
    tb.appendTurnDeg(55, 290, 4, 'MALMEDY', hw, true);

    // Rivage (Bruxelles) 180 sweeper -> Speaker's Corner -> Pouhon Double-Left
    tb.appendSegment(260, 0, 5, 'BRUXELLES APPROACH', hw, false);
    tb.appendTurnDeg(142, 265, 5, 'BRUXELLES / RIVAGE', hw, true);
    tb.appendSegment(180, 0, 5, 'NO NAME APPROACH', hw, false);
    tb.appendTurnDeg(-82, 290, 5, 'SPEAKERS CORNER', hw, true);
    tb.appendSegment(360, 0, 6, 'POUHON DESCENT', hw, false);
    tb.appendTurnDeg(-68, 440, 6, 'POUHON APEX 1', hw + 4, true);
    tb.appendSegment(90, 0, 6, 'POUHON MID', hw + 4, false);
    tb.appendTurnDeg(-56, 430, 6, 'POUHON APEX 2', hw + 4, true);

    // Campus / Fagnes & Stavelot
    tb.appendSegment(290, 0, 7, 'FAGNES STRAIGHT', hw, false);
    tb.appendTurnDeg(76, 285, 7, 'CAMPUS / FAGNES R', hw, true);
    tb.appendTurnDeg(-76, 285, 7, 'CAMPUS / FAGNES L', hw, true);
    tb.appendSegment(210, 0, 7, 'STAVELOT ENTRY', hw, false);
    tb.appendTurnDeg(86, 360, 7, 'STAVELOT', hw, true);

    // Blanchimont flat-out sweepers -> Bus Stop Chicane
    tb.appendSegment(560, 0, 8, 'PAUL FRÈRE BLAST', hw + 4, false);
    tb.appendTurnDeg(-36, 680, 8, 'BLANCHIMONT 1', hw, true);
    tb.appendSegment(180, 0, 8, 'BLANCHIMONT MID', hw, false);
    tb.appendTurnDeg(-42, 640, 8, 'BLANCHIMONT 2', hw, true);
    tb.appendSegment(340, 0, 9, 'BUS STOP BRAKING', hw, false);
    tb.appendTurnDeg(86, 210, 9, 'BUS STOP CHICANE R', hw - 6, true);
    tb.appendTurnDeg(-88, 210, 9, 'BUS STOP CHICANE L', hw - 6, true);

    tb.appendSegment(1060, 0, 10, 'SPA FINISH LINE', hw, true);

    return finalizeCourse(tb, extraRear, {
      id: 'SPA',
      name: 'SPA GP',
      tag: 'F1 GP // EAU ROUGE',
      category: 'GP',
      hasGutters: false
    });
  }

  // ==========================================================================
  // 6. SUZUKA CIRCUIT (F1 Japanese GP - Esses, Degners, Spoon, 130R, Casio)
  // ==========================================================================
  function buildSuzukaTrack() {
    const tb = new TrackBuilder(false);
    const hw = 128;
    const extraRear = 18;
    tb.reset(hw, extraRear * NODE_STEP, -extraRear * NODE_STEP);

    // Main Straight -> Turn 1 & Turn 2
    tb.appendSegment(560 + extraRear * NODE_STEP, 0, 0, 'SUZUKA MAIN STRAIGHT', hw, true);
    tb.appendTurnDeg(62, 390, 1, 'FIRST CURVE (T1)', hw, true);
    tb.appendTurnDeg(66, 275, 1, 'SECOND CURVE (T2)', hw, true);
    tb.appendSegment(140, 0, 2, 'ESSES ENTRY', hw, false);

    // Famous Suzuka S-Curves (Turns 3-6) + Dunlop Curve
    tb.appendTurnDeg(-58, 320, 2, 'SUZUKA S-CURVE 1', hw, true);
    tb.appendTurnDeg(64, 320, 2, 'SUZUKA S-CURVE 2', hw, true);
    tb.appendTurnDeg(-66, 315, 2, 'SUZUKA S-CURVE 3', hw, true);
    tb.appendTurnDeg(60, 325, 2, 'GYAKU-BANK', hw, true);
    tb.appendTurnDeg(-84, 430, 3, 'DUNLOP CURVE', hw, true);

    // Degner 1 & Degner 2
    tb.appendSegment(260, 0, 4, 'DEGNER APPROACH', hw, false);
    tb.appendTurnDeg(58, 285, 4, 'DEGNER 1', hw - 4, true);
    tb.appendSegment(150, 0, 4, 'DEGNER SHORT', hw - 4, false);
    tb.appendTurnDeg(86, 240, 4, 'DEGNER 2', hw - 4, true);

    // Underpass -> Hairpin -> 200R -> Spoon Curve
    tb.appendSegment(320, 0, 5, 'CROSSOVER APPROACH', hw, false);
    tb.appendTurnDeg(34, 480, 5, '110R KINK', hw, false);
    tb.appendTurnDeg(-156, 198, 5, 'SUZUKA HAIRPIN', hw - 4, true);
    tb.appendSegment(240, 0, 6, '200R RUN', hw, false);
    tb.appendTurnDeg(48, 560, 6, '200R SWEEPER', hw, true);
    tb.appendSegment(260, 0, 6, 'SPOON BRAKING', hw, false);

    // Double-Apex Spoon Curve
    tb.appendTurnDeg(-86, 330, 7, 'SPOON APEX 1', hw, true);
    tb.appendSegment(120, 0, 7, 'SPOON MID', hw, false);
    tb.appendTurnDeg(-76, 355, 7, 'SPOON APEX 2', hw, true);

    // Back Straight -> Legendary Flat-Out 130R -> Casio Triangle Chicane
    tb.appendSegment(880, 0, 8, 'BACK STRAIGHT', hw + 6, true);
    tb.appendTurnDeg(-54, 620, 9, '130R FLAT-OUT!', hw + 4, true);
    tb.appendSegment(320, 0, 9, 'CASIO BRAKING ZONE', hw, false);
    tb.appendTurnDeg(84, 200, 9, 'CASIO TRIANGLE R', hw - 6, true);
    tb.appendTurnDeg(-86, 200, 9, 'CASIO TRIANGLE L', hw - 6, true);
    tb.appendTurnDeg(34, 380, 10, 'FINAL CURVE', hw, true);

    tb.appendSegment(1060, 0, 10, 'SUZUKA FINISH', hw, true);

    return finalizeCourse(tb, extraRear, {
      id: 'SUZUKA',
      name: 'SUZUKA GP',
      tag: 'F1 GP // ESSES & 130R',
      category: 'GP',
      hasGutters: false
    });
  }

  export const DAILY_COURSE_ID_REGEX = /^DAILY_20[2-9][0-9](0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$/;

  export function isDailyCourseId(courseId) {
    return typeof courseId === 'string' && DAILY_COURSE_ID_REGEX.test(courseId);
  }

  export function getDailyDateKey(date = new Date()) {
    const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  export function getDailyCourseId(date = new Date()) {
    return `DAILY_${getDailyDateKey(date)}`;
  }

  export function getMsUntilNextDailyReset(date = new Date()) {
    const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
    const nextMidnightUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
    return Math.max(0, nextMidnightUtc - d.getTime());
  }

  export function formatDailyCountdown(ms) {
    const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  export function formatDailyDateLabel(dateKeyOrId) {
    const raw = String(dateKeyOrId || '').replace(/^DAILY_/, '');
    if (!/^\d{8}$/.test(raw)) return 'TODAY';
    const monthIdx = Math.max(0, Math.min(11, parseInt(raw.slice(4, 6), 10) - 1));
    const dayNum = parseInt(raw.slice(6, 8), 10);
    return `${MONTH_SHORT[monthIdx]} ${dayNum}`;
  }

  function hashSeedString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function createSeededRng(seed) {
    let a = (seed >>> 0) || 1;
    return function nextRand() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DAILY_STAGE_PREFIXES = [
    'KUROGANE', 'HAKONE', 'MYOGI', 'TSUKUBA', 'MOMIJI',
    'SHOUMARU', 'TATEYAMA', 'KIRIFURI', 'ASHINOKO', 'SHIRAKAWA',
    'HARUNA', 'YATSU', 'AZUMA', 'TAKAO', 'MIKAWA',
    'KISO', 'FUJIYAMA', 'NANATSU', 'NIKKO', 'ZAO'
  ];

  const DAILY_TOUGE_SUFFIXES = ['PASS', 'RIDGE', 'TOUGE', 'DESCENT', 'SUMMIT', 'GORGE', 'CREST'];
  const DAILY_GP_SUFFIXES = ['CIRCUIT', 'RING', 'EXPRESS', 'SPEEDWAY', 'GP'];

  const DAILY_ARCHETYPES = [
    {
      id: 'TECH_TOUGE',
      label: 'Technical Touge',
      category: 'TOUGE',
      hasGutters: true,
      hwMin: 104,
      hwMax: 114,
      sharpMin: 1.02,
      sharpMax: 1.18,
      sectorsMin: 6,
      sectorsMax: 7,
      pool: ['TIGHT_HAIRPIN', 'DOUBLE_APEX', 'CHICANE_SBEND', 'WIDE_SWEEPER', 'TIGHT_HAIRPIN', 'CHICANE_SBEND']
    },
    {
      id: 'EXPRESS_PASS',
      label: 'High-Speed Pass',
      category: 'TOUGE',
      hasGutters: true,
      hwMin: 114,
      hwMax: 124,
      sharpMin: 0.88,
      sharpMax: 1.04,
      sectorsMin: 7,
      sectorsMax: 8,
      pool: ['WIDE_SWEEPER', 'HIGH_SPEED_KINK', 'CHICANE_SBEND', 'DOUBLE_APEX', 'WIDE_SWEEPER', 'HIGH_SPEED_KINK']
    },
    {
      id: 'SWITCHBACK_SPRINT',
      label: 'Switchback Sprint',
      category: 'TOUGE',
      hasGutters: true,
      hwMin: 100,
      hwMax: 110,
      sharpMin: 1.08,
      sharpMax: 1.24,
      sectorsMin: 6,
      sectorsMax: 7,
      pool: ['TIGHT_HAIRPIN', 'DOUBLE_APEX', 'TIGHT_HAIRPIN', 'CHICANE_SBEND', 'DOUBLE_APEX', 'HIGH_SPEED_KINK']
    },
    {
      id: 'DAILY_GP',
      label: 'Grand Prix Stage',
      category: 'GP',
      hasGutters: false,
      hwMin: 134,
      hwMax: 148,
      sharpMin: 0.84,
      sharpMax: 0.99,
      sectorsMin: 7,
      sectorsMax: 8,
      pool: ['WIDE_SWEEPER', 'HIGH_SPEED_KINK', 'CHICANE_SBEND', 'DOUBLE_APEX', 'WIDE_SWEEPER', 'CHICANE_SBEND']
    }
  ];

  export function buildDailyCourse(dateKeyOrId = getDailyDateKey()) {
    const rawKey = String(dateKeyOrId || '').replace(/^DAILY_/, '');
    const dateKey = /^\d{8}$/.test(rawKey) ? rawKey : getDailyDateKey();
    const courseId = `DAILY_${dateKey}`;
    const rng = createSeededRng(hashSeedString(`MIDNIGHT_TOUGE_DAILY::${dateKey}`));

    const archetype = DAILY_ARCHETYPES[Math.floor(rng() * DAILY_ARCHETYPES.length)];
    const prefix = DAILY_STAGE_PREFIXES[Math.floor(rng() * DAILY_STAGE_PREFIXES.length)];
    const suffixes = archetype.category === 'GP' ? DAILY_GP_SUFFIXES : DAILY_TOUGE_SUFFIXES;
    const suffix = suffixes[Math.floor(rng() * suffixes.length)];
    const stageName = `${prefix} ${suffix}`;

    const baseHw = Math.round(archetype.hwMin + rng() * (archetype.hwMax - archetype.hwMin));
    const sectorCount = archetype.sectorsMin + Math.floor(rng() * (archetype.sectorsMax - archetype.sectorsMin + 1));

    const tb = new TrackBuilder(true, rng);
    const extraRear = 18;
    tb.reset(baseHw + 4, extraRear * NODE_STEP, -extraRear * NODE_STEP);

    const launchLen = Math.round(520 + rng() * 180);
    tb.appendSegment(launchLen + extraRear * NODE_STEP, 0, 0, 'DAILY LAUNCH', baseHw + 4, true);

    let lastType = '';
    for (let s = 1; s <= sectorCount; s++) {
      let pick = archetype.pool[Math.floor(rng() * archetype.pool.length)];
      if (pick === lastType) {
        pick = archetype.pool[(archetype.pool.indexOf(pick) + 1) % archetype.pool.length];
      }
      lastType = pick;

      const widthJitter = Math.round((rng() - 0.5) * 14);
      const sectorHw = Math.max(96, Math.min(154, baseHw + widthJitter));
      const sharpness = archetype.sharpMin + rng() * (archetype.sharpMax - archetype.sharpMin);
      tb.appendModularSector(pick, s, sectorHw, sharpness);

      if (s < sectorCount && rng() < 0.45) {
        const breatherLen = Math.round(180 + rng() * 240);
        tb.appendSegment(breatherLen, 0, s, 'CONNECTOR STRAIGHT', baseHw, false);
      }
    }

    // Re-align smoothly toward PASS_AXIS before the final finish sprint
    const relEnd = tb.curAngle - PASS_AXIS;
    if (Math.abs(relEnd) > 0.14) {
      const alignDeg = (-relEnd * 180) / Math.PI;
      tb.appendTurnDeg(alignDeg, Math.max(baseHw + 180, 340), sectorCount + 1, 'FINAL EXIT', baseHw + 2, true);
    }

    const finishLen = Math.round(920 + rng() * 140);
    tb.appendSegment(finishLen, 0, sectorCount + 1, `${prefix} FINISH`, baseHw + 4, true);

    const course = finalizeCourse(tb, extraRear, {
      id: courseId,
      name: stageName,
      tag: `DAILY ${formatDailyDateLabel(dateKey)} // ${archetype.label.toUpperCase()}`,
      category: archetype.category,
      hasGutters: archetype.hasGutters,
      isDaily: true,
      dailyDateKey: dateKey,
      dailyArchetype: archetype.label,
      sectorCount
    });
    course.lengthKm = Math.round(((course.finishS - course.startS) / 14000) * 100) / 100;
    return course;
  }

  export const COURSE_ORDER = ['AKINA', 'IROHAZAKA', 'USUI', 'NURBURGRING', 'SPA', 'SUZUKA'];
  export const SECTOR_POOL = [
    'WIDE_SWEEPER',
    'TIGHT_HAIRPIN',
    'CHICANE_SBEND',
    'HIGH_SPEED_KINK',
    'DOUBLE_APEX'
  ];

  const COURSE_BUILDERS = {
    AKINA: buildAkinaTrack,
    IROHAZAKA: buildIrohazakaTrack,
    USUI: buildUsuiTrack,
    NURBURGRING: buildNurburgringTrack,
    SPA: buildSpaTrack,
    SUZUKA: buildSuzukaTrack
  };

  const courseCache = {};
  export function getCourse(courseId) {
    if (isDailyCourseId(courseId)) {
      if (!courseCache[courseId]) {
        courseCache[courseId] = buildDailyCourse(courseId);
      }
      return courseCache[courseId];
    }
    const id = COURSE_BUILDERS[courseId] ? courseId : 'AKINA';
    if (!courseCache[id]) {
      courseCache[id] = COURSE_BUILDERS[id]();
    }
    return courseCache[id];
  }

  export const TougeCore = {
    NODE_STEP,
    PASS_AXIS,
    COURSE_ORDER,
    SECTOR_POOL,
    DAILY_COURSE_ID_REGEX,
    isDailyCourseId,
    getDailyDateKey,
    getDailyCourseId,
    getMsUntilNextDailyReset,
    formatDailyCountdown,
    formatDailyDateLabel,
    buildDailyCourse,
    buildCourseScenery,
    appendUnlimitedSceneryChunk,
    pruneSceneryBeforeNodeId,
    evaluateAmbientTraffic,
    TougeAudio,
    TrackBuilder,
    getCourse
  };

  if (typeof window !== 'undefined') {
    window.TougeCore = TougeCore;
  }
