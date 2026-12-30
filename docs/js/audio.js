// Sound: engine tone that rises with speed, horn, crash, coin and delivery blips, a forest ambience loop,
// and per-region layers (wind on the pass, market murmur in the town, water at the lake, birds in the fields).
// The forest loop is a CC0 recording; everything else is made in the browser with the Web Audio API.
const BIRD_REGIONS = ['village', 'forest', 'plains', 'lake'];
// Region layer levels: [wind, murmur, water]
const REGION_LEVELS = {
  village: [0.02, 0.025, 0],
  forest: [0.03, 0, 0],
  mountain: [0.1, 0, 0],
  town: [0.02, 0.06, 0],
  lake: [0.05, 0, 0.09],
  plains: [0.03, 0, 0],
};

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('rr-muted') === '1';
    this.ambient = new Audio('assets/audio/forest.mp3');
    this.ambient.loop = true;
    this.ambient.volume = 0.25;
    this.ambient.preload = 'none';
    this.engineOn = false;
    this.region = '';
    this.birdTimer = null;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(ctx.destination);
      // engine: two detuned saw waves through a low-pass
      this.lp = ctx.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.frequency.value = 700;
      this.eGain = ctx.createGain();
      this.eGain.gain.value = 0;
      this.lp.connect(this.eGain);
      this.eGain.connect(this.master);
      this.o1 = ctx.createOscillator();
      this.o1.type = 'sawtooth';
      this.o2 = ctx.createOscillator();
      this.o2.type = 'sawtooth';
      this.o2.detune.value = 9;
      this.o1.connect(this.lp);
      this.o2.connect(this.lp);
      this.o1.start();
      this.o2.start();
      this.buildNoise();
      this.buildLayers();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.muted) this.ambient.play().catch(() => {});
    if (!this.birdTimer) this.scheduleBird();
  }

  // One shared noise buffer for the crash burst and the ambience layers.
  buildNoise() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  // Looped noise through a filter, an amplitude stage (which an LFO can wobble) and a region level.
  layer(type, freq, q, lfoRate, lfoDepth) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const amp = ctx.createGain();
    amp.gain.value = lfoRate ? 0.6 : 1;
    const level = ctx.createGain();
    level.gain.value = 0;
    src.connect(f);
    f.connect(amp);
    amp.connect(level);
    level.connect(this.master);
    if (lfoRate) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = lfoRate;
      const depth = ctx.createGain();
      depth.gain.value = lfoDepth;
      lfo.connect(depth);
      depth.connect(amp.gain);
      lfo.start();
    }
    src.start();
    return level;
  }

  buildLayers() {
    this.windL = this.layer('lowpass', 480, 0.7, 0.07, 0.3);
    this.murmurL = this.layer('bandpass', 950, 1.4, 2.3, 0.35);
    this.waterL = this.layer('bandpass', 280, 0.6, 0.12, 0.4);
  }

  // Called when the rickshaw enters another region (name as in track.js regionAt).
  setRegion(name) {
    if (!this.ctx || name === this.region) return;
    this.region = name;
    const lv = REGION_LEVELS[name] || REGION_LEVELS.plains;
    const t = this.ctx.currentTime;
    const m = this.muted ? 0 : 1;
    this.windL.gain.setTargetAtTime(lv[0] * m, t, 1.2);
    this.murmurL.gain.setTargetAtTime(lv[1] * m, t, 1.2);
    this.waterL.gain.setTargetAtTime(lv[2] * m, t, 1.2);
  }

  scheduleBird() {
    this.birdTimer = setTimeout(() => {
      if (this.ctx && !this.muted && BIRD_REGIONS.includes(this.region)) {
        const f = 2600 + Math.random() * 900;
        this.blip(f, f * 1.25, 0.09, 0.035);
        if (Math.random() < 0.5) setTimeout(() => this.blip(f * 1.1, f * 0.9, 0.07, 0.03), 140);
      }
      this.scheduleBird();
    }, 1500 + Math.random() * 3500);
  }

  setEngine(speedRatio, throttle) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 38 + speedRatio * 95 + throttle * 12;
    this.o1.frequency.setTargetAtTime(f, t, 0.08);
    this.o2.frequency.setTargetAtTime(f * 1.01, t, 0.08);
    this.lp.frequency.setTargetAtTime(420 + speedRatio * 1400, t, 0.1);
    this.eGain.gain.setTargetAtTime(this.muted ? 0 : 0.05 + speedRatio * 0.06, t, 0.1);
  }

  blip(f0, f1, dur = 0.12, vol = 0.18) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // Two-tone horn, a short pulse of square waves through a low-pass.
  horn() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
    g.gain.setValueAtTime(0.09, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    lp.connect(g);
    g.connect(this.master);
    for (const f of [466, 587]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      o.connect(lp);
      o.start(t);
      o.stop(t + 0.52);
    }
  }

  // Crash: a short noise burst and a low thump.
  crash() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.5);
    this.blip(160, 45, 0.35, 0.3);
  }

  coin() {
    this.blip(880, 1320, 0.1, 0.16);
  }

  deliver() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.blip(f, f * 1.01, 0.18, 0.14), i * 90));
  }

  checkpoint() {
    this.blip(440, 880, 0.25, 0.16);
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('rr-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.8;
    if (this.muted) this.ambient.pause();
    else if (this.ctx) this.ambient.play().catch(() => {});
    return this.muted;
  }
}
