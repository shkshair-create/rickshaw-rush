// Keyboard and on-screen touch controls feed the same flags.
const KEY_MAP = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  gas: ['ArrowUp', 'KeyW'],
  brake: ['ArrowDown', 'KeyS'],
  boost: ['KeyB'],
  drift: ['Space', 'ShiftLeft', 'ShiftRight'], // hold to slide round corners (handbrake)
  run: ['ShiftLeft', 'ShiftRight'], // on foot: hold to run
  block: ['KeyQ'], // on foot: hold to guard
};
const TAP_NAMES = ['horn', 'use', 'jump', 'punch', 'kick']; // fire once on press, not held

export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, boost: false, drift: false, run: false, block: false };
    this.jumpQ = false; // a jump was pressed since the last takeJump()
    this.punchQ = false; // F or the punch button was pressed since the last takeFight()
    this.kickQ = false; // G or the kick button was pressed since the last takeFight()
    this.stick = { x: 0, y: 0 }; // on-screen joystick for walking, -1..1
    this.onAction = null; // called with 'restart' | 'mute' | 'pause' | 'photo' | 'enter' | 'horn' | 'use' | 'keys'
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'Space' && !e.repeat) this.jumpQ = true;
      if (e.code === 'KeyF' && !e.repeat) this.punchQ = true;
      if (e.code === 'KeyG' && !e.repeat) this.kickQ = true;
      if (e.code === 'KeyE' && !e.repeat && this.onAction) this.onAction('use');
      this.keys.add(e.code);
      if (e.code === 'KeyR' && this.onAction) this.onAction('restart');
      if (e.code === 'KeyM' && this.onAction) this.onAction('mute');
      if (e.code === 'KeyP' && this.onAction) this.onAction('photo');
      if (e.code === 'KeyK' && !e.repeat && this.onAction) this.onAction('keys');
      if (e.code === 'Escape' && this.onAction) this.onAction('pause');
      if (e.code === 'Enter' && this.onAction) this.onAction('enter');
      if (e.code === 'KeyH' && this.onAction) this.onAction('horn');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.querySelectorAll('[data-ctl]').forEach((el) => {
      const name = el.dataset.ctl;
      const down = (e) => {
        e.preventDefault();
        if (name === 'horn' || name === 'use') {
          if (this.onAction) this.onAction(name);
          return;
        }
        if (name === 'jump' || name === 'punch' || name === 'kick') {
          if (name === 'jump') this.jumpQ = true;
          if (name === 'punch') this.punchQ = true;
          if (name === 'kick') this.kickQ = true;
          el.classList.add('on');
          setTimeout(() => el.classList.remove('on'), 160);
          return;
        }
        this.touch[name] = true;
        el.classList.add('on');
        if (this.onTouch) this.onTouch();
      };
      const up = (e) => {
        e.preventDefault();
        if (TAP_NAMES.includes(name)) return;
        this.touch[name] = false;
        el.classList.remove('on');
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    // Virtual joystick (bottom left on the phone layout, shown on foot)
    const stick = document.getElementById('stick');
    if (stick) {
      const knob = stick.querySelector('.knob');
      const R = 50; // px the knob may travel
      let id = null;
      const aim = (e) => {
        const r = stick.getBoundingClientRect();
        let dx = (e.clientX - (r.left + r.width / 2)) / R;
        let dy = -(e.clientY - (r.top + r.height / 2)) / R;
        const l = Math.hypot(dx, dy);
        if (l > 1) {
          dx /= l;
          dy /= l;
        }
        this.stick = { x: dx, y: dy };
        if (knob) knob.style.transform = 'translate(' + (dx * R).toFixed(1) + 'px, ' + (-dy * R).toFixed(1) + 'px)';
      };
      const end = (e) => {
        if (e.pointerId !== id) return;
        id = null;
        this.stick = { x: 0, y: 0 };
        if (knob) knob.style.transform = '';
      };
      stick.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        id = e.pointerId;
        stick.setPointerCapture(e.pointerId);
        aim(e);
      });
      stick.addEventListener('pointermove', (e) => {
        if (e.pointerId !== id) return;
        e.preventDefault();
        aim(e);
      });
      stick.addEventListener('pointerup', end);
      stick.addEventListener('pointercancel', end);
    }
  }

  // Walking direction from keys and joystick: x right, y forward, each -1..1
  get move() {
    const x = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0) + this.stick.x;
    const y = (this.held('gas') ? 1 : 0) - (this.held('brake') ? 1 : 0) + this.stick.y;
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  }

  // True once per jump press (Space or the jump button)
  takeJump() {
    const j = this.jumpQ;
    this.jumpQ = false;
    return j;
  }

  // Punch and kick presses since the last call (F / G or the on-screen buttons)
  takeFight() {
    const f = { punch: this.punchQ, kick: this.kickQ };
    this.punchQ = false;
    this.kickQ = false;
    return f;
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
