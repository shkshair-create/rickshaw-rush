// Keyboard and on-screen touch controls feed the same flags.
const KEY_MAP = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  gas: ['ArrowUp', 'KeyW'],
  brake: ['ArrowDown', 'KeyS'],
  boost: ['KeyB'],
  drift: ['Space', 'ShiftLeft', 'ShiftRight'], // hold to slide round corners (handbrake)
};

export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, boost: false, drift: false };
    this.onAction = null; // called with 'restart' | 'mute' | 'pause'
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === 'KeyR' && this.onAction) this.onAction('restart');
      if (e.code === 'KeyM' && this.onAction) this.onAction('mute');
      if ((e.code === 'KeyP' || e.code === 'Escape') && this.onAction) this.onAction('pause');
      if (e.code === 'Enter' && this.onAction) this.onAction('enter');
      if (e.code === 'KeyH' && this.onAction) this.onAction('horn');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.querySelectorAll('[data-ctl]').forEach((el) => {
      const name = el.dataset.ctl;
      const down = (e) => {
        e.preventDefault();
        if (name === 'horn') {
          if (this.onAction) this.onAction('horn');
          return;
        }
        this.touch[name] = true;
        el.classList.add('on');
        if (this.onTouch) this.onTouch();
      };
      const up = (e) => {
        e.preventDefault();
        if (name === 'horn') return;
        this.touch[name] = false;
        el.classList.remove('on');
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    });
  }

  held(name) {
    if (this.touch[name]) return true;
    return KEY_MAP[name].some((k) => this.keys.has(k));
  }

  // -1..1, positive = left
  get steer() {
    return (this.held('left') ? 1 : 0) - (this.held('right') ? 1 : 0);
  }
  get gas() {
    return this.held('gas');
  }
  get brake() {
    return this.held('brake');
  }
  get boost() {
    return this.held('boost');
  }
  get drift() {
    return this.held('drift');
  }
}
