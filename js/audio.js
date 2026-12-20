// 音效：默认用 WebAudio 合成；若 audio/ 目录下有同名 .ogg 采样则优先使用
const SAMPLE_NAMES = ['ambience', 'roar', 'roar2', 'pain', 'gun', 'bash', 'glass', 'gate'];

export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.buffers = {};
    this.alarmLevel = 0;
  }

  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? 0.85 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    // 远处声音：低通 + 衰减（像是隔着墙从别的摄像头麦克风传来）
    this.far = ctx.createBiquadFilter();
    this.far.type = 'lowpass'; this.far.frequency.value = 650;
    this.farGain = ctx.createGain(); this.farGain.gain.value = 0.32;
    this.far.connect(this.farGain).connect(this.master);
    // 白噪声缓冲
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbience();
    this.loadSamples();
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, 0.05);
  }

  async loadSamples() {
    for (const n of SAMPLE_NAMES) {
      try {
        const r = await fetch(`audio/${n}.ogg`);
        if (!r.ok) continue;
        const buf = await this.ctx.decodeAudioData(await r.arrayBuffer());
        this.buffers[n] = buf;
        if (n === 'ambience') this.startAmbienceSample();
      } catch { /* 没有采样就用合成音 */ }
    }
  }

  startAmbience() {
    const ctx = this.ctx;
    const rumble = this.src(this.noise, true);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
    const rg = ctx.createGain(); rg.gain.value = 0.16;
    rumble.connect(lp).connect(rg).connect(this.master);
    rumble.start();
    this.ambRumble = rg;
    const hum = ctx.createOscillator(); hum.frequency.value = 50;
    const hum2 = ctx.createOscillator(); hum2.frequency.value = 100;
    const hg = ctx.createGain(); hg.gain.value = 0.018;
    hum.connect(hg); hum2.connect(hg); hg.connect(this.master);
    hum.start(); hum2.start();
    // 显像管底噪
    const hiss = this.src(this.noise, true);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000;
    const hsg = ctx.createGain(); hsg.gain.value = 0.012;
    hiss.connect(hp).connect(hsg).connect(this.master);
    hiss.start();
    // 警报
    this.alarmOsc = ctx.createOscillator(); this.alarmOsc.type = 'square'; this.alarmOsc.frequency.value = 620;
    const alp = ctx.createBiquadFilter(); alp.type = 'lowpass'; alp.frequency.value = 1400;
    this.alarmGain = ctx.createGain(); this.alarmGain.gain.value = 0;
    this.alarmOsc.connect(alp).connect(this.alarmGain).connect(this.master);
    this.alarmOsc.start();
    let hi = false;
    setInterval(() => {
      hi = !hi;
      const t = ctx.currentTime;
      this.alarmOsc.frequency.setValueAtTime(hi ? 780 : 620, t);
      const lvl = this.alarmLevel;
      this.alarmGain.gain.setTargetAtTime(hi ? lvl : lvl * 0.4, t, 0.02);
    }, 420);
  }

  startAmbienceSample() {
    const s = this.src(this.buffers.ambience, true);
    const g = this.ctx.createGain(); g.gain.value = 0.7;
    s.connect(g).connect(this.master);
    s.start();
    this.ambRumble?.gain.setTargetAtTime(0.05, this.ctx.currentTime, 1);
  }

  setAlarm(level) { this.alarmLevel = level; }

  src(buffer, loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer; s.loop = loop;
    return s;
  }
  out(near) { return near ? this.master : this.far; }
  env(g, t, a, peak, dec, sustain = 0.0001) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + a + dec);
  }
  noiseHit(t, { type = 'bandpass', freq = 1000, q = 1, a = 0.002, peak = 0.5, dec = 0.2, dest, sweepTo = null }) {
    const ctx = this.ctx;
    const s = this.src(this.noise);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + a + dec);
    const g = ctx.createGain();
    this.env(g, t, a, peak, dec);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * Math.max(0, 1.9 - a - dec), a + dec + 0.05);
  }
  tone(t, { type = 'sine', freq = 440, to = null, a = 0.003, peak = 0.3, dec = 0.3, dest }) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + dec);
    const g = ctx.createGain();
    this.env(g, t, a, peak, dec);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + a + dec + 0.05);
  }
  sample(name, dest, { vol = 1, rate = 1 } = {}) {
    const b = this.buffers[name];
    if (!b) return false;
    const s = this.src(b);
    s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol;
    s.connect(g).connect(dest);
    s.start();
    return true;
  }

  play(name, { near = true, vol = 1 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + 0.005;
    const dest = this.out(near);
    const v = vol;
    switch (name) {
      case 'static':
        this.noiseHit(t, { freq: 2600, q: 0.6, peak: 0.3 * v, dec: 0.28, dest: this.master });
        break;
      case 'click':
        this.tone(t, { type: 'square', freq: 1800, peak: 0.08 * v, dec: 0.02, dest: this.master });
        break;
      case 'beep':
        this.tone(t, { freq: 1150, peak: 0.1 * v, dec: 0.08, dest: this.master });
        break;
      case 'squelch':
        this.noiseHit(t, { freq: 1800, q: 1.2, peak: 0.12 * v, dec: 0.12, dest: this.master });
        this.tone(t + 0.02, { freq: 1400, peak: 0.05 * v, dec: 0.05, dest: this.master });
        break;
      case 'alert':
        this.tone(t, { type: 'square', freq: 880, peak: 0.06 * v, dec: 0.12, dest: this.master });
        this.tone(t + 0.16, { type: 'square', freq: 880, peak: 0.06 * v, dec: 0.12, dest: this.master });
        break;
      case 'gun':
        if (this.sample('gun', dest, { vol: 0.9 * v, rate: 0.9 + Math.random() * 0.2 })) break;
        this.noiseHit(t, { type: 'lowpass', freq: 5000, a: 0.001, peak: 0.9 * v, dec: 0.16, dest, sweepTo: 600 });
        this.tone(t, { freq: 150, to: 40, a: 0.001, peak: 0.8 * v, dec: 0.18, dest });
        this.noiseHit(t + 0.05, { type: 'bandpass', freq: 400, q: 0.5, peak: 0.12 * v, dec: 0.5, dest });
        break;
      case 'roar':
      case 'pain': {
        const smp = name === 'pain' ? 'pain' : (Math.random() < 0.5 && this.buffers.roar2 ? 'roar2' : 'roar');
        if (this.sample(smp, dest, { vol: v, rate: 0.88 + Math.random() * 0.2 })) break;
        const ctx = this.ctx;
        const hi = name === 'pain';
        const dur = hi ? 0.9 : 1.7;
        const shaper = ctx.createWaveShaper();
        const curve = new Float32Array(256);
        for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 4); }
        shaper.curve = curve;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = hi ? 1600 : 750;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5 * v, t + 0.15);
        g.gain.setValueAtTime(0.5 * v, t + dur * 0.6);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        shaper.connect(lp).connect(g).connect(dest);
        const lfo = ctx.createOscillator(); lfo.frequency.value = 8 + Math.random() * 6;
        const lg = ctx.createGain(); lg.gain.value = hi ? 18 : 9;
        lfo.connect(lg);
        [hi ? 120 : 52, hi ? 181 : 79, hi ? 240 : 107].forEach((f) => {
          const o = ctx.createOscillator(); o.type = 'sawtooth';
          o.frequency.setValueAtTime(f * 1.15, t);
          o.frequency.exponentialRampToValueAtTime(f * 0.8, t + dur);
          lg.connect(o.frequency);
          o.connect(shaper); o.start(t); o.stop(t + dur + 0.05);
        });
        lfo.start(t); lfo.stop(t + dur + 0.05);
        this.noiseHit(t, { freq: hi ? 1200 : 450, q: 1.5, a: 0.1, peak: 0.35 * v, dec: dur, dest });
        break;
      }
      case 'bash':
        if (this.sample('bash', dest, { vol: v, rate: 0.9 + Math.random() * 0.2 })) break;
        this.tone(t, { freq: 75, to: 38, a: 0.002, peak: 0.9 * v, dec: 0.35, dest });
        this.noiseHit(t, { freq: 1100, q: 3, peak: 0.45 * v, dec: 0.22, dest });
        this.tone(t, { type: 'triangle', freq: 310 + Math.random() * 60, peak: 0.12 * v, dec: 0.6, dest });
        break;
      case 'gate':
        if (this.sample('gate', dest, { vol: v, rate: 0.9 + Math.random() * 0.15 })) break;
        this.tone(t, { freq: 60, to: 30, a: 0.002, peak: 1.0 * v, dec: 0.5, dest });
        this.noiseHit(t, { freq: 700, q: 2, peak: 0.5 * v, dec: 0.35, dest });
        this.tone(t, { type: 'triangle', freq: 180, peak: 0.16 * v, dec: 1.0, dest });
        this.tone(t, { type: 'triangle', freq: 271, peak: 0.08 * v, dec: 0.8, dest });
        break;
      case 'crash':
        this.tone(t, { freq: 55, to: 25, a: 0.002, peak: 1.0 * v, dec: 0.9, dest });
        this.noiseHit(t, { type: 'lowpass', freq: 3000, peak: 0.8 * v, dec: 0.9, dest, sweepTo: 200 });
        for (let i = 0; i < 4; i++) this.tone(t + Math.random() * 0.3, { type: 'triangle', freq: 200 + Math.random() * 400, peak: 0.1 * v, dec: 0.7, dest });
        break;
      case 'glass':
        if (this.sample('glass', dest, { vol: v })) break;
        for (let i = 0; i < 16; i++) {
          const tt = t + Math.random() * 0.7;
          this.noiseHit(tt, { type: 'highpass', freq: 4000 + Math.random() * 4000, q: 4, peak: 0.25 * v, dec: 0.06, dest });
          this.tone(tt, { freq: 2500 + Math.random() * 4000, peak: 0.05 * v, dec: 0.25, dest });
        }
        this.tone(t, { freq: 90, to: 40, peak: 0.6 * v, dec: 0.3, dest });
        break;
      case 'crack':
        for (let i = 0; i < 4; i++) this.noiseHit(t + i * 0.05, { type: 'highpass', freq: 5000, q: 2, peak: 0.2 * v, dec: 0.04, dest });
        this.tone(t, { freq: 3200, peak: 0.05 * v, dec: 0.4, dest });
        break;
      case 'tankBang':
        this.tone(t, { freq: 95, to: 50, peak: 0.6 * v, dec: 0.22, dest });
        this.tone(t, { freq: 1800, peak: 0.04 * v, dec: 0.5, dest });
        break;
      case 'swipe':
        this.noiseHit(t, { freq: 600, q: 1, a: 0.02, peak: 0.4 * v, dec: 0.15, dest, sweepTo: 2400 });
        this.tone(t + 0.1, { freq: 120, to: 60, peak: 0.5 * v, dec: 0.15, dest });
        break;
      case 'hurt':
        this.noiseHit(t, { freq: 1500, q: 0.8, peak: 0.25 * v, dec: 0.25, dest: this.master });
        break;
      case 'death':
        for (let i = 0; i < 6; i++) this.noiseHit(t + i * 0.12, { freq: 1200 + Math.random() * 800, q: 1, peak: 0.25, dec: 0.1, dest: this.master });
        this.tone(t + 0.8, { type: 'sine', freq: 1000, peak: 0.07, dec: 1.4, dest: this.master });
        break;
      case 'lock':
        this.tone(t, { freq: 220, to: 120, peak: 0.4 * v, dec: 0.08, dest });
        this.noiseHit(t + 0.05, { type: 'highpass', freq: 3000, peak: 0.2 * v, dec: 0.03, dest });
        break;
      case 'clang':
        this.tone(t, { type: 'triangle', freq: 420, peak: 0.3 * v, dec: 0.5, dest });
        this.tone(t, { type: 'triangle', freq: 637, peak: 0.2 * v, dec: 0.4, dest });
        this.noiseHit(t, { type: 'highpass', freq: 2000, peak: 0.3 * v, dec: 0.03, dest });
        break;
      case 'dart':
        this.noiseHit(t, { type: 'highpass', freq: 2500, peak: 0.4 * v, dec: 0.08, dest });
        this.tone(t + 0.15, { freq: 80, to: 40, peak: 0.5 * v, dec: 0.5, dest });
        break;
      case 'feedback':
        this.tone(t, { freq: 1150, peak: 0.08, dec: 0.08, dest: this.master });
        this.tone(t + 0.1, { freq: 2200, to: 2350, a: 0.2, peak: 0.03, dec: 0.6, dest: this.master });
        break;
      case 'seal':
        this.noiseHit(t, { type: 'lowpass', freq: 220, a: 0.3, peak: 0.6 * v, dec: 1.4, dest });
        this.tone(t, { freq: 48, to: 35, a: 0.3, peak: 0.6 * v, dec: 1.4, dest });
        this.play('crash', { near, vol: 0.8 });
        break;
      case 'print':
        // 针式打印机：一串急促的针头敲击 + 走纸电机
        for (let i = 0; i < 34; i++) this.noiseHit(t + i * 0.045 + Math.random() * 0.015, { type: 'bandpass', freq: 2600 + Math.random() * 1800, q: 4, peak: 0.14 * v, dec: 0.02, dest: this.master });
        this.tone(t, { type: 'square', freq: 95, to: 80, a: 0.05, peak: 0.025 * v, dec: 1.6, dest: this.master });
        break;
      case 'chime':
        this.tone(t, { type: 'triangle', freq: 988, peak: 0.07 * v, dec: 0.25, dest: this.master });
        this.tone(t + 0.12, { type: 'triangle', freq: 1318, peak: 0.07 * v, dec: 0.4, dest: this.master });
        break;
      case 'cycle':
        // 气闸泄压 / 复压的嘶嘶声
        this.noiseHit(t, { type: 'bandpass', freq: 2200, q: 0.7, a: 0.25, peak: 0.25 * v, dec: 2.0, dest, sweepTo: 500 });
        this.tone(t, { freq: 140, to: 90, a: 0.2, peak: 0.12 * v, dec: 2.0, dest });
        break;
      case 'vent':
        this.play('lock', { near, vol: 1 });
        this.noiseHit(t + 0.2, { type: 'lowpass', freq: 6000, a: 0.05, peak: 0.9 * v, dec: 2.2, dest, sweepTo: 150 });
        this.tone(t + 0.2, { freq: 70, to: 28, a: 0.05, peak: 0.8 * v, dec: 2.0, dest });
        this.play('roar', { near, vol: 0.8 });
        break;
      case 'win':
        [523, 659, 784, 1046].forEach((f, i) => this.tone(t + i * 0.18, { type: 'triangle', freq: f, peak: 0.12, dec: 0.9, dest: this.master }));
        break;
      case 'lose':
        [220, 207, 196, 147].forEach((f, i) => this.tone(t + i * 0.45, { type: 'sawtooth', freq: f, peak: 0.07, dec: 1.2, dest: this.master }));
        break;
    }
  }
}
