// Полностью процедурный звук: осцилляторы, шум, фильтры и дисторшн. Без файлов.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.started = false;
    this.volume = 0.55;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    // Буфер белого шума на 2 секунды
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;

    this._startDrone();
    this.started = true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  _ok() {
    return !!(this.ctx && !this.muted);
  }

  _noise(dur, { type = 'lowpass', freq = 1200, q = 0.8, gain = 0.4, attack = 0.004, decay = dur, rate = 1 } = {}) {
    if (!this._ok()) return;
    const t = this._now();
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.playbackRate.value = rate;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(freq, t);
    flt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + attack + decay + 0.05);
    return { src, flt, g };
  }

  _osc(type, f0, f1, dur, gain = 0.2, { attack = 0.005, hold = 0, detune = 0, filter = 0 } = {}) {
    if (!this._ok()) return;
    const t = this._now();
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + hold + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + dur);
    let node = osc;
    if (filter > 0) {
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = filter;
      node.connect(flt);
      node = flt;
    }
    node.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + attack + hold + dur + 0.05);
  }

  _click(freq = 2400, gain = 0.12, dur = 0.05) {
    this._noise(dur, { type: 'highpass', freq, gain, attack: 0.001, decay: dur });
  }

  _startDrone() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this.ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(0.055, t + 3);
    out.connect(this.master);

    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 240;
    flt.Q.value = 4;
    flt.connect(out);

    const freqs = [41.2, 55, 82.4];
    freqs.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = f;
      o.detune.value = i * 7 - 7;
      const g = this.ctx.createGain();
      g.gain.value = i === 2 ? 0.25 : 0.5;
      o.connect(g).connect(flt);
      o.start(t);
    });

    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 110;
    lfo.connect(lfoGain).connect(flt.frequency);
    lfo.start(t);
  }

  shotgun() {
    this._noise(0.36, { type: 'lowpass', freq: 2400, q: 0.9, gain: 0.85, decay: 0.34 });
    this._osc('sine', 92, 34, 0.3, 0.8, { attack: 0.002, filter: 900 });
    this._osc('square', 180, 60, 0.12, 0.25, { attack: 0.001, filter: 700 });
    this._click(3200, 0.2, 0.04);
  }

  pump() {
    if (!this._ok()) return;
    const t = this._now();
    this._noise(0.06, { type: 'bandpass', freq: 1900, q: 5, gain: 0.35, attack: 0.002 });
    setTimeout(() => this._noise(0.07, { type: 'bandpass', freq: 1100, q: 6, gain: 0.3, attack: 0.002 }), 110);
  }

  plasma() {
    this._osc('sawtooth', 940, 210, 0.16, 0.16, { filter: 3400, attack: 0.002 });
    this._osc('square', 1500, 320, 0.1, 0.07, { filter: 5200, attack: 0.001 });
    this._noise(0.08, { type: 'highpass', freq: 2400, gain: 0.14, attack: 0.001 });
  }

  blade() {
    this._noise(0.16, { type: 'bandpass', freq: 900, q: 2.2, gain: 0.3, attack: 0.01, rate: 1.8 });
    this._osc('sine', 260, 90, 0.2, 0.15, { attack: 0.005 });
    this._click(4200, 0.08, 0.05);
  }

  dash() {
    this._noise(0.3, { type: 'bandpass', freq: 500, q: 1.2, gain: 0.3, attack: 0.02, rate: 1.4 });
    this._osc('sine', 120, 320, 0.22, 0.08, { attack: 0.01 });
  }

  jump() {
    this._osc('triangle', 220, 320, 0.09, 0.06, { attack: 0.002 });
  }

  step() {
    this._noise(0.07, { type: 'lowpass', freq: 420, gain: 0.16, attack: 0.002, decay: 0.06 });
  }

  hitmarker() {
    this._osc('square', 1500, 1500, 0.045, 0.07, { attack: 0.001 });
    this._osc('sine', 2400, 2400, 0.04, 0.05, { attack: 0.001 });
  }

  hurt() {
    this._noise(0.22, { type: 'lowpass', freq: 620, gain: 0.4, attack: 0.003 });
    this._osc('sawtooth', 150, 62, 0.26, 0.22, { filter: 500, attack: 0.004 });
  }

  pickup() {
    this._osc('sine', 620, 620, 0.08, 0.12, { attack: 0.002 });
    setTimeout(() => this._osc('sine', 960, 960, 0.12, 0.12, { attack: 0.002 }), 70);
  }

  enemyShot() {
    this._osc('sawtooth', 300, 900, 0.18, 0.12, { filter: 1800, attack: 0.01 });
    this._osc('sine', 900, 200, 0.25, 0.1, { attack: 0.01 });
  }

  enemyDeath() {
    this._noise(0.4, { type: 'lowpass', freq: 1400, gain: 0.45, attack: 0.005 });
    this._osc('sawtooth', 210, 45, 0.4, 0.24, { filter: 900, attack: 0.003 });
  }

  deflect() {
    this._osc('triangle', 2100, 1800, 0.22, 0.16, { attack: 0.002 });
    this._osc('sine', 3200, 2800, 0.16, 0.08, { attack: 0.002 });
  }

  wave() {
    this._osc('sawtooth', 55, 55, 1.1, 0.26, { attack: 0.08, hold: 0.2, filter: 320 });
    this._osc('sawtooth', 82.5, 82.5, 1.0, 0.18, { attack: 0.1, hold: 0.2, filter: 400, detune: 8 });
    this._noise(0.8, { type: 'lowpass', freq: 500, gain: 0.2, attack: 0.1 });
  }

  empty() {
    this._click(1800, 0.1, 0.03);
  }
}
