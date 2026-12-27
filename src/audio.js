import { clamp } from './utils.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.started = false;
    this.time = 0;
    this.nextAmbient = 10;
    this.heartTimer = 0;
    this.lastStep = 0;
    this.noiseBuffer = null;
    this.ambientNodes = [];
    this.listener = { x: 0, z: 0, yaw: 0 };
  }

  async start() {
    if (this.started) {
      if (this.ctx?.state === 'suspended') await this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(this.ctx.destination);
    this.noiseBuffer = this.makeNoiseBuffer(3);
    this.started = true;
    this.buildAmbience();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  makeNoiseBuffer(seconds) {
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(2, Math.floor(rate * seconds), rate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let last = 0;
      for (let i = 0; i < data.length; i += 1) {
        const white = Math.random() * 2 - 1;
        last = last * 0.985 + white * 0.015;
        data[i] = white * 0.45 + last * 2.2;
      }
    }
    return buffer;
  }

  buildAmbience() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    // Low water pressure hum.
    const hum = ctx.createOscillator();
    const humGain = ctx.createGain();
    hum.type = 'sine';
    hum.frequency.value = 41.2;
    humGain.gain.value = 0.012;
    hum.connect(humGain).connect(this.master);
    hum.start();
    const hum2 = ctx.createOscillator();
    const hum2Gain = ctx.createGain();
    hum2.type = 'triangle';
    hum2.frequency.value = 55.7;
    hum2Gain.gain.value = 0.006;
    hum2.connect(hum2Gain).connect(this.master);
    hum2.start();

    // Water lapping.
    const lapping = ctx.createBufferSource();
    lapping.buffer = this.noiseBuffer;
    lapping.loop = true;
    const lapFilter = ctx.createBiquadFilter();
    lapFilter.type = 'lowpass';
    lapFilter.frequency.value = 520;
    lapFilter.Q.value = 0.7;
    const lapGain = ctx.createGain();
    lapGain.gain.value = 0.03;
    const lapLfo = ctx.createOscillator();
    const lapLfoGain = ctx.createGain();
    lapLfo.frequency.value = 0.13;
    lapLfoGain.gain.value = 0.016;
    lapLfo.connect(lapLfoGain).connect(lapGain.gain);
    lapLfo.start();
    lapping.connect(lapFilter).connect(lapGain).connect(this.master);
    lapping.start();

    // Cold wind through dead trees.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 840;
    windFilter.Q.value = 0.4;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.011;
    const windLfo = ctx.createOscillator();
    const windLfoGain = ctx.createGain();
    windLfo.frequency.value = 0.071;
    windLfoGain.gain.value = 0.008;
    windLfo.connect(windLfoGain).connect(windGain.gain);
    windLfo.start();
    wind.connect(windFilter).connect(windGain).connect(this.master);
    wind.start();

    this.ambientNodes.push(hum, hum2, lapping, lapLfo, wind, windLfo);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.08);
    }
  }

  setListener(x, z, yaw) {
    this.listener.x = x;
    this.listener.z = z;
    this.listener.yaw = yaw;
  }

  panFor(x, z) {
    const dx = x - this.listener.x;
    const dz = z - this.listener.z;
    const rightX = Math.cos(this.listener.yaw);
    const rightZ = -Math.sin(this.listener.yaw);
    const len = Math.max(0.001, Math.hypot(dx, dz));
    return {
      pan: clamp((dx * rightX + dz * rightZ) / len, -1, 1) * 0.8,
      distance: len,
    };
  }

  noiseBurst({ duration = 0.4, gain = 0.15, filter = 'bandpass', frequency = 800, q = 0.8, delay = 0, pan = 0, rate = 1 } = {}) {
    if (!this.started) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(frequency, t);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  tone({ frequency = 220, endFrequency = null, duration = 0.3, gain = 0.1, type = 'sine', delay = 0, pan = 0, attack = 0.01 } = {}) {
    if (!this.started) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t);
    if (endFrequency) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), t + duration);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    p.pan.value = pan;
    osc.connect(g).connect(p).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.03);
  }

  update(dt, { danger = 0, inWater = false, moving = false, speed = 0 } = {}) {
    if (!this.started) return;
    this.time += dt;
    // Occasional far-off creaks and pipe knocks.
    this.nextAmbient -= dt;
    if (this.nextAmbient <= 0) {
      this.nextAmbient = 11 + Math.random() * 19;
      const pan = Math.random() * 1.6 - 0.8;
      if (Math.random() < 0.55) {
        this.tone({ frequency: 170 + Math.random() * 160, endFrequency: 100, duration: 1.2, gain: 0.018, type: 'triangle', pan, attack: 0.15 });
      } else {
        this.noiseBurst({ duration: 1.8, gain: 0.012, filter: 'lowpass', frequency: 260, pan });
      }
    }
    if (danger > 0.25) {
      this.heartTimer -= dt;
      if (this.heartTimer <= 0) {
        this.heartTimer = 1.05 - danger * 0.54;
        this.tone({ frequency: 55, endFrequency: 38, duration: 0.18, gain: 0.055 + danger * 0.04, type: 'sine' });
        this.tone({ frequency: 61, endFrequency: 42, duration: 0.15, gain: 0.03 + danger * 0.02, type: 'sine', delay: 0.2 });
      }
    }
    if (inWater && moving) {
      this.lastStep -= dt;
      if (this.lastStep <= 0) {
        this.lastStep = 0.68 - speed * 0.04;
        this.waterStep(0.4 + Math.random() * 0.4);
      }
    }
  }

  footstep(surface = 'concrete', sprint = false) {
    if (!this.started) return;
    const pan = Math.random() * 0.22 - 0.11;
    if (surface === 'platform') {
      this.tone({ frequency: 145 + Math.random() * 25, endFrequency: 90, duration: 0.12, gain: sprint ? 0.06 : 0.037, type: 'triangle', pan });
      this.noiseBurst({ duration: 0.08, gain: 0.025, filter: 'bandpass', frequency: 430, q: 1.4, pan });
    } else if (surface === 'water') {
      this.waterStep(0.7);
    } else {
      this.noiseBurst({ duration: sprint ? 0.12 : 0.09, gain: sprint ? 0.05 : 0.034, filter: 'lowpass', frequency: 380, q: 0.7, pan });
      this.tone({ frequency: 72, endFrequency: 48, duration: 0.11, gain: sprint ? 0.04 : 0.025, type: 'sine', pan });
    }
  }

  jump() {
    this.noiseBurst({ duration: 0.12, gain: 0.035, filter: 'highpass', frequency: 900 });
    this.tone({ frequency: 160, endFrequency: 230, duration: 0.1, gain: 0.018, type: 'sine' });
  }

  land(surface = 'platform') {
    if (!this.started) return;
    if (surface === 'water') {
      this.splash(1);
      return;
    }
    this.tone({ frequency: surface === 'platform' ? 118 : 73, endFrequency: 52, duration: 0.2, gain: 0.07, type: 'sine' });
    this.noiseBurst({ duration: 0.15, gain: 0.06, filter: 'lowpass', frequency: 520, q: 0.8 });
  }

  splash(power = 1) {
    if (!this.started) return;
    const gain = 0.11 + power * 0.12;
    this.noiseBurst({ duration: 0.5 + power * 0.2, gain, filter: 'bandpass', frequency: 1000, q: 0.55, rate: 1.4 });
    this.noiseBurst({ duration: 0.32, gain: gain * 0.7, filter: 'lowpass', frequency: 500, q: 0.8 });
    this.tone({ frequency: 210, endFrequency: 65, duration: 0.4, gain: 0.045 * power, type: 'sine' });
  }

  waterStep(power = 1) {
    if (!this.started) return;
    this.noiseBurst({ duration: 0.2, gain: 0.025 * power, filter: 'bandpass', frequency: 700 + Math.random() * 400, q: 0.8 });
  }

  pickupStone() {
    this.tone({ frequency: 480, endFrequency: 660, duration: 0.09, gain: 0.045, type: 'triangle' });
    this.noiseBurst({ duration: 0.08, gain: 0.02, filter: 'highpass', frequency: 1500 });
  }

  throwStone(charge = 0.5) {
    if (!this.started) return;
    this.noiseBurst({ duration: 0.22 + charge * 0.1, gain: 0.04 + charge * 0.03, filter: 'bandpass', frequency: 460 + charge * 500, q: 0.6 });
    this.tone({ frequency: 120, endFrequency: 80, duration: 0.13, gain: 0.02, type: 'sine' });
  }

  stoneLand(water = false, distance = 20) {
    if (!this.started) return;
    const vol = clamp(1 - distance / 80, 0.08, 1);
    if (water) {
      this.noiseBurst({ duration: 0.3, gain: 0.045 * vol, filter: 'bandpass', frequency: 1150, q: 0.7 });
      this.tone({ frequency: 160, endFrequency: 70, duration: 0.2, gain: 0.02 * vol, type: 'sine' });
    } else {
      this.tone({ frequency: 400, endFrequency: 120, duration: 0.15, gain: 0.04 * vol, type: 'square' });
      this.noiseBurst({ duration: 0.1, gain: 0.03 * vol, filter: 'lowpass', frequency: 900 });
    }
  }

  codeDigit(index = 0) {
    if (!this.started) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const f = notes[Math.min(index, 3)];
    this.tone({ frequency: f, endFrequency: f * 1.01, duration: 0.65, gain: 0.055, type: 'sine' });
    this.tone({ frequency: f * 2, endFrequency: f * 2, duration: 0.4, gain: 0.018, type: 'triangle', delay: 0.02 });
  }

  keyPress() {
    this.tone({ frequency: 880, endFrequency: 760, duration: 0.055, gain: 0.025, type: 'square' });
  }

  keyError() {
    this.tone({ frequency: 160, endFrequency: 120, duration: 0.22, gain: 0.07, type: 'sawtooth' });
    this.tone({ frequency: 118, endFrequency: 94, duration: 0.28, gain: 0.055, type: 'square', delay: 0.12 });
  }

  keypadOpen() {
    this.tone({ frequency: 220, endFrequency: 440, duration: 0.1, gain: 0.03, type: 'square' });
  }

  monsterGrowl(distance = 20, x = null, z = null) {
    if (!this.started) return;
    const pan = x === null ? 0 : this.panFor(x, z).pan;
    const vol = clamp(1 - distance / 110, 0.06, 1);
    this.tone({ frequency: 62, endFrequency: 42, duration: 1.1 + Math.random() * 0.4, gain: 0.055 * vol, type: 'sawtooth', pan, attack: 0.12 });
    this.tone({ frequency: 45, endFrequency: 30, duration: 1.5, gain: 0.045 * vol, type: 'sine', pan });
    this.noiseBurst({ duration: 1.3, gain: 0.035 * vol, filter: 'lowpass', frequency: 320, pan, rate: 0.7 });
  }

  monsterRoar(distance = 20, x = null, z = null) {
    if (!this.started) return;
    const pan = x === null ? 0 : this.panFor(x, z).pan;
    const vol = clamp(1 - distance / 150, 0.08, 1);
    this.tone({ frequency: 83, endFrequency: 38, duration: 2.4, gain: 0.13 * vol, type: 'sawtooth', pan, attack: 0.05 });
    this.tone({ frequency: 48, endFrequency: 26, duration: 2.7, gain: 0.11 * vol, type: 'square', pan, attack: 0.1 });
    this.tone({ frequency: 128, endFrequency: 54, duration: 1.7, gain: 0.06 * vol, type: 'triangle', pan, delay: 0.08 });
    this.noiseBurst({ duration: 2.2, gain: 0.12 * vol, filter: 'lowpass', frequency: 480, pan, rate: 0.55 });
    this.noiseBurst({ duration: 0.9, gain: 0.085 * vol, filter: 'bandpass', frequency: 380, pan, rate: 0.8 });
  }

  monsterStep(distance = 20, x = null, z = null, inWater = false) {
    if (!this.started) return;
    const pan = x === null ? 0 : this.panFor(x, z).pan;
    const vol = clamp(1 - distance / 75, 0, 1);
    if (vol <= 0.01) return;
    if (inWater) {
      this.noiseBurst({ duration: 0.4, gain: 0.05 * vol, filter: 'bandpass', frequency: 600, q: 0.6, pan });
    }
    this.tone({ frequency: 58, endFrequency: 29, duration: 0.35, gain: 0.13 * vol, type: 'sine', pan });
    this.noiseBurst({ duration: 0.14, gain: 0.05 * vol, filter: 'lowpass', frequency: 270, pan });
  }

  gateAlarm() {
    if (!this.started) return;
    for (let i = 0; i < 3; i += 1) {
      this.tone({ frequency: 360, endFrequency: 300, duration: 0.18, gain: 0.05, type: 'square', delay: i * 0.28 });
      this.tone({ frequency: 250, endFrequency: 210, duration: 0.18, gain: 0.035, type: 'sawtooth', delay: i * 0.28 + 0.13 });
    }
  }

  doorOpen() {
    if (!this.started) return;
    this.tone({ frequency: 42, endFrequency: 24, duration: 2.7, gain: 0.12, type: 'sawtooth', attack: 0.25 });
    this.noiseBurst({ duration: 2.2, gain: 0.08, filter: 'lowpass', frequency: 300, rate: 0.6 });
    this.tone({ frequency: 120, endFrequency: 780, duration: 1.5, gain: 0.03, type: 'sine', delay: 0.4 });
  }

  win() {
    if (!this.started) return;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((f, i) => {
      this.tone({ frequency: f, duration: 2.8, gain: 0.045, type: 'sine', delay: i * 0.18, attack: 0.05 });
      this.tone({ frequency: f * 2, duration: 1.4, gain: 0.018, type: 'triangle', delay: i * 0.18 });
    });
  }

  lose() {
    if (!this.started) return;
    this.tone({ frequency: 72, endFrequency: 28, duration: 2.8, gain: 0.16, type: 'sawtooth', attack: 0.02 });
    this.tone({ frequency: 114, endFrequency: 51, duration: 2.1, gain: 0.08, type: 'square' });
    this.noiseBurst({ duration: 2.5, gain: 0.1, filter: 'lowpass', frequency: 420, rate: 0.5 });
  }

  mazeDrip(x = null, z = null) {
    if (!this.started) return;
    const pan = x === null ? Math.random() * 1.2 - 0.6 : this.panFor(x, z).pan;
    const vol = x === null ? 0.018 : clamp(1 - this.panFor(x, z).distance / 45, 0.08, 1) * 0.025;
    const f = 760 + Math.random() * 700;
    this.tone({ frequency: f, endFrequency: f * 0.75, duration: 0.11, gain: vol, type: 'sine', pan });
    this.tone({ frequency: f * 1.53, endFrequency: f, duration: 0.16, gain: vol * 0.36, type: 'sine', delay: 0.09, pan });
    this.tone({ frequency: 62, endFrequency: 42, duration: 0.22, gain: vol * 0.25, type: 'sine', delay: 0.03, pan });
  }

  gateSluice(distance = 20) {
    if (!this.started) return;
    const vol = clamp(1 - distance / 80, 0.25, 1);
    this.tone({ frequency: 54, endFrequency: 28, duration: 2.2, gain: 0.12 * vol, type: 'sawtooth', attack: 0.1 });
    this.noiseBurst({ duration: 2.0, gain: 0.075 * vol, filter: 'lowpass', frequency: 330, rate: 0.6 });
    this.tone({ frequency: 180, endFrequency: 110, duration: 0.8, gain: 0.035 * vol, type: 'triangle', delay: 0.15 });
    this.waterDrain(vol);
  }

  waterDrain(vol = 1) {
    if (!this.started) return;
    this.noiseBurst({ duration: 4.8, gain: 0.055 * vol, filter: 'bandpass', frequency: 440, q: 0.5, rate: 0.55 });
    this.noiseBurst({ duration: 3.6, gain: 0.035 * vol, filter: 'highpass', frequency: 1300, rate: 0.8, pan: 0.2 });
    this.tone({ frequency: 44, endFrequency: 31, duration: 4.4, gain: 0.055 * vol, type: 'sine', attack: 0.2 });
  }

  lockerOpen() {
    if (!this.started) return;
    this.noiseBurst({ duration: 0.18, gain: 0.035, filter: 'bandpass', frequency: 1250, q: 1.4 });
    this.tone({ frequency: 160, endFrequency: 108, duration: 0.25, gain: 0.055, type: 'triangle' });
    this.tone({ frequency: 85, endFrequency: 55, duration: 0.35, gain: 0.06, type: 'sine', delay: 0.06 });
  }

  lockerClose() {
    if (!this.started) return;
    this.tone({ frequency: 110, endFrequency: 52, duration: 0.24, gain: 0.09, type: 'triangle' });
    this.noiseBurst({ duration: 0.22, gain: 0.06, filter: 'lowpass', frequency: 520, rate: 0.8 });
    this.tone({ frequency: 280, endFrequency: 160, duration: 0.1, gain: 0.02, type: 'square', delay: 0.03 });
  }

  halfZombieGrowl(x = null, z = null, intensity = 0.7) {
    if (!this.started) return;
    const pan = x === null ? 0 : this.panFor(x, z).pan;
    const vol = x === null ? intensity : clamp(1 - this.panFor(x, z).distance / 55, 0.06, 1) * intensity;
    this.tone({ frequency: 78, endFrequency: 48, duration: 0.75 + Math.random() * 0.5, gain: 0.045 * vol, type: 'sawtooth', pan, attack: 0.06 });
    this.tone({ frequency: 52, endFrequency: 37, duration: 1.2, gain: 0.035 * vol, type: 'square', pan });
    this.noiseBurst({ duration: 0.7, gain: 0.028 * vol, filter: 'bandpass', frequency: 580, q: 0.7, pan, rate: 0.8 });
  }

  halfZombiePaddle(x = null, z = null) {
    if (!this.started) return;
    const info = x === null ? { pan: Math.random() * 0.8 - 0.4, distance: 5 } : this.panFor(x, z);
    const vol = clamp(1 - info.distance / 30, 0, 1);
    if (vol <= 0.02) return;
    this.noiseBurst({ duration: 0.32, gain: 0.028 * vol, filter: 'bandpass', frequency: 620 + Math.random() * 300, q: 0.7, pan: info.pan, rate: 0.8 });
    this.tone({ frequency: 48, endFrequency: 31, duration: 0.25, gain: 0.025 * vol, type: 'sine', pan: info.pan });
  }

  halfZombieConfused(x = null, z = null) {
    if (!this.started) return;
    const pan = x === null ? 0 : this.panFor(x, z).pan;
    this.tone({ frequency: 125, endFrequency: 82, duration: 0.6, gain: 0.035, type: 'triangle', pan });
    this.noiseBurst({ duration: 0.35, gain: 0.015, filter: 'bandpass', frequency: 900, q: 1.1, pan });
  }

  halfZombieDeath(x = null, z = null) {
    if (!this.started) return;
    const info = x === null ? { pan: 0, distance: 0 } : this.panFor(x, z);
    const vol = clamp(1 - info.distance / 70, 0.18, 1);
    this.tone({ frequency: 330, endFrequency: 48, duration: 2.4, gain: 0.09 * vol, type: 'sawtooth', pan: info.pan, attack: 0.02 });
    this.tone({ frequency: 160, endFrequency: 34, duration: 3.2, gain: 0.08 * vol, type: 'square', pan: info.pan, delay: 0.1 });
    this.noiseBurst({ duration: 2.8, gain: 0.07 * vol, filter: 'lowpass', frequency: 420, rate: 0.5, pan: info.pan });
    this.waterDrain(0.45);
  }

  exitUnlock() {
    if (!this.started) return;
    this.tone({ frequency: 201, endFrequency: 404, duration: 1.4, gain: 0.04, type: 'sine', attack: 0.05 });
    this.tone({ frequency: 604, endFrequency: 806, duration: 1.7, gain: 0.025, type: 'triangle', delay: 0.15 });
    this.noiseBurst({ duration: 1.2, gain: 0.03, filter: 'bandpass', frequency: 1100, q: 0.5 });
  }

  trophyFanfare() {
    if (!this.started) return;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99];
    notes.forEach((f, i) => {
      this.tone({ frequency: f, duration: 3.4, gain: 0.04, type: 'sine', delay: i * 0.16, attack: 0.03 });
      this.tone({ frequency: f * 2, duration: 1.8, gain: 0.014, type: 'triangle', delay: i * 0.16 });
    });
    this.tone({ frequency: 196, duration: 4.2, gain: 0.03, type: 'sine', attack: 0.2 });
    this.tone({ frequency: 392, duration: 3.0, gain: 0.018, type: 'triangle', delay: 0.2 });
  }

  thunder(delay = 0) {
    if (!this.started) return;
    const pan = Math.random() * 1.2 - 0.6;
    this.noiseBurst({ duration: 3.2, gain: 0.07, filter: 'lowpass', frequency: 220, delay, pan, rate: 0.45 });
    this.tone({ frequency: 34, endFrequency: 22, duration: 4, gain: 0.06, type: 'sine', delay, pan });
  }
}
