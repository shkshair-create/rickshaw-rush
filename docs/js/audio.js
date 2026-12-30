// Sound: engine tone that rises with speed, short coin and delivery blips, forest ambience loop.
// All sound is made in the browser except the forest loop (a CC0 recording).
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('rr-muted') === '1';
    this.ambient = new Audio('assets/audio/forest.mp3');
    this.ambient.loop = true;
    this.ambient.volume = 0.25;
    this.ambient.preload = 'none';
    this.engineOn = false;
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
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.muted) this.ambient.play().catch(() => {});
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
