(function () {
  'use strict';

  const NODE_STEP = 24; // Uniform centerline arc-length spacing in px
  const PASS_AXIS = -Math.PI * 0.5; // -Y: Car drives UP the screen!
  const MAX_REL_ANGLE = 1.33; // Keeps road flowing upward so switchbacks never overlap

  // ==========================================================================
  // PROCEDURAL WEB AUDIO SYNTHESIZER
  // ==========================================================================
  class TougeAudio {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.initialized = false;
      this.noiseBuf = null;
    }

    init() {
      if (this.initialized) {
        if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.40;
      this.master.connect(this.ctx.destination);

      // Dual-Oscillator Engine Synth (supports both Twin-Cam JDM and F1 V10 scream)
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

      // Shared White-Noise Buffer
      const bufSize = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      // Filtered White-Noise Tire Screech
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

      // Ambient Midnight Rain Loop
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
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.40, this.ctx.currentTime, 0.04);
      }
      return this.muted;
    }

    update(rpmNorm, throttle, slipIntensity, active, isRain = false, pitchScale = 1.0) {
      if (!this.initialized || !this.ctx) return;
      const t = this.ctx.currentTime;

      this.rainGain.gain.setTargetAtTime(isRain ? 0.045 : 0, t, 0.15);

      if (!active) {
        this.engineGain.gain.setTargetAtTime(0, t, 0.08);
        this.screechGain.gain.setTargetAtTime(0, t, 0.06);
        return;
      }

      const baseFreq = (46 + rpmNorm * 146) * pitchScale;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.025);
      // F1 V10 adds a singing harmonic fifth instead of a sub-octave
      const harmRatio = pitchScale > 1.5 ? 1.498 : 0.502;
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * harmRatio, t, 0.025);

      const cutoff = (240 + rpmNorm * 950 + (throttle > 0 ? 370 : 0)) * (pitchScale > 1.5 ? 1.85 : 1.0);
      this.engineFilter.frequency.setTargetAtTime(cutoff, t, 0.035);
      const engVol = (0.15 + (throttle > 0 ? 0.10 : 0.02) + rpmNorm * 0.06) * (pitchScale > 1.5 ? 0.85 : 1.0);
      this.engineGain.gain.setTargetAtTime(engVol, t, 0.04);

      const slip = Math.min(1, Math.max(0, slipIntensity));
      const screechFreq = isRain ? (820 + slip * 260) : (1060 + slip * 410);
      const screechVol = isRain ? (slip * 0.14) : (slip * 0.21);
      this.screechFilter.frequency.setTargetAtTime(screechFreq, t, 0.04);
      this.screechGain.gain.setTargetAtTime(screechVol, t, 0.035);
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
  // C1-CONTINUOUS CLOTHOID / SPLINE TRACK BUILDER (UPWARD SCREEN FLOW)
  // ==========================================================================
  class TrackBuilder {
    constructor() {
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
        const rel = nextAngle - PASS_AXIS;
        if (Math.abs(rel) > 1.44) {
          nextAngle = PASS_AXIS + Math.sign(rel) * 1.44;
          this.curKappa = 0;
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

    pickTurnDir(deltaAngleMag) {
      const rel = this.curAngle - PASS_AXIS;
      if (rel > 0.32) return -1;
      if (rel < -0.32) return 1;
      if (Math.abs(rel + deltaAngleMag) > MAX_REL_ANGLE) return -1;
      if (Math.abs(rel - deltaAngleMag) > MAX_REL_ANGLE) return 1;
      return Math.random() < 0.5 ? 1 : -1;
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

  // Build Fixed Mode A Course: MT. AKINA PASS (Driving Upward)
  function buildFixedTimeAttackTrack() {
    const tb = new TrackBuilder();
    const hw = 114;
    const extraRearNodes = 18;
    tb.reset(hw, extraRearNodes * NODE_STEP, -extraRearNodes * NODE_STEP);

    tb.appendSegment(440 + extraRearNodes * NODE_STEP, 0, 0, 'AKINA START GATE', hw, true);
    tb.appendSegment(430, 1 / 430, 1, 'OPENING SWEEPER', hw, true);
    tb.appendSegment(230, 0, 1, 'OPENING SWEEPER', hw, false);

    tb.appendSegment(285, -1 / 270, 2, 'REDWOOD S-BENDS', hw, true);
    tb.appendSegment(95, 0, 2, 'REDWOOD S-BENDS', hw, false);
    tb.appendSegment(295, 1 / 260, 2, 'REDWOOD S-BENDS', hw, true);
    tb.appendSegment(270, 0, 2, 'REDWOOD S-BENDS', hw, false);

    tb.appendSegment(260, -1 / 320, 3, 'GUTTER APPROACH', hw, false);
    tb.appendSegment(230, 0, 3, 'AKINA HAIRPIN #1', hw, false);
    tb.appendSegment(520, -1 / 205, 3, 'AKINA HAIRPIN #1', hw, true);
    tb.appendSegment(270, 0, 3, 'CHUTE', hw, false);

    tb.appendSegment(530, 1 / 205, 4, 'AKINA HAIRPIN #2', hw, true);
    tb.appendSegment(250, 0, 4, 'BRIDGE STRAIGHT', hw, false);

    tb.appendSegment(270, -1 / 235, 5, 'DOUBLE APEX', hw, true);
    tb.appendSegment(120, 0, 5, 'DOUBLE APEX', hw, false);
    tb.appendSegment(270, -1 / 235, 5, 'DOUBLE APEX', hw, true);
    tb.appendSegment(260, 0, 5, 'VALLEY DROP', hw, false);

    tb.appendSegment(525, 1 / 200, 6, 'FINAL HAIRPIN #3', hw, true);
    tb.appendSegment(230, 0, 6, 'SHORT CHUTE', hw, false);
    tb.appendSegment(500, -1 / 205, 7, 'FINAL HAIRPIN #4', hw, true);

    tb.appendSegment(270, 1 / 390, 8, 'FINISH BLAST', hw, true);
    tb.appendSegment(1060, 0, 8, 'FINISH GATE', hw, true);

    const startNodeIdx = 10 + extraRearNodes;
    const finishNodeIdx = tb.nodes.length - 36;

    tb.nodes[startNodeIdx - 5].marker = 'START_BARRICADE';
    tb.nodes[startNodeIdx + 3].marker = 'START_GANTRY';
    tb.nodes[finishNodeIdx].marker = 'FINISH_GANTRY';
    tb.nodes[finishNodeIdx + 12].marker = 'END_BARRICADE';

    return {
      nodes: tb.nodes,
      startNodeIdx,
      finishNodeIdx,
      startS: tb.nodes[startNodeIdx].s,
      finishS: tb.nodes[finishNodeIdx].s
    };
  }

  window.TougeCore = {
    NODE_STEP,
    PASS_AXIS,
    SECTOR_POOL: [
      'WIDE_SWEEPER',
      'TIGHT_HAIRPIN',
      'CHICANE_SBEND',
      'HIGH_SPEED_KINK',
      'DOUBLE_APEX'
    ],
    TougeAudio,
    TrackBuilder,
    buildFixedTimeAttackTrack
  };
})();
