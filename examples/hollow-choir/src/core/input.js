// Ввод: клавиатура + мышь (Pointer Lock), тач (стик/свайп/кнопки), геймпад.

export class Input {
  constructor({ onPause } = {}) {
    this.onPause = onPause || (() => {});

    this.keys = new Set();
    this.move = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };
    this.firing = false;
    this.jumpQueued = false;
    this.dashQueued = false;
    this.weaponSlot = -1;
    this.weaponNext = false;

    this.isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.locked = false;
    this.enabled = false;
    this.sensitivity = 0.0022;

    this.stick = { x: 0, y: 0, active: false, id: null };
    this.lookTouch = { id: null, lastX: 0, lastY: 0 };

    this.gamepadPrev = {};
    this._bindKeyboard();
    this._bindPointer();
    if (this.isTouch) this._bindTouch();
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') {
        e.preventDefault();
        this.jumpQueued = true;
      }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.dashQueued = true;
      if (e.code === 'Digit1') this.weaponSlot = 0;
      if (e.code === 'Digit2') this.weaponSlot = 1;
      if (e.code === 'Digit3') this.weaponSlot = 2;
      if (e.code === 'KeyQ') this.weaponNext = true;
      if (e.code === 'Escape') this.onPause();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.firing = false;
    });
  }

  _bindPointer() {
    const canvas = document.getElementById('c');
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.look.x += e.movementX;
      this.look.y += e.movementY;
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.locked) this.firing = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
    });
    window.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      this.weaponNext = true;
      this.wheelDir = Math.sign(e.deltaY);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) this.firing = false;
    });
    canvas.addEventListener('click', () => {
      if (!this.isTouch && !this.locked && this.enabled) this.lock();
    });
  }

  _bindTouch() {
    const stick = document.getElementById('stick');
    const knob = document.getElementById('stickKnob');
    const lookZone = document.getElementById('lookZone');
    const fire = document.getElementById('btnFire');
    const dash = document.getElementById('btnDash');
    const jump = document.getElementById('btnJump');
    const swap = document.getElementById('btnSwap');
    const pauseBtn = document.getElementById('btnPause');

    const resetStick = () => {
      this.stick.active = false;
      this.stick.id = null;
      this.stick.x = 0;
      this.stick.y = 0;
      knob.style.transform = '';
    };

    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.stick.active = true;
      this.stick.id = e.pointerId;
      stick.setPointerCapture(e.pointerId);
    });
    stick.addEventListener('pointermove', (e) => {
      if (!this.stick.active || e.pointerId !== this.stick.id) return;
      const rect = stick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = (e.clientX - cx) / (rect.width / 2);
      let dy = (e.clientY - cy) / (rect.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      this.stick.x = dx;
      this.stick.y = -dy;
      knob.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
    });
    stick.addEventListener('pointerup', resetStick);
    stick.addEventListener('pointercancel', resetStick);

    lookZone.addEventListener('pointerdown', (e) => {
      this.lookTouch.id = e.pointerId;
      this.lookTouch.lastX = e.clientX;
      this.lookTouch.lastY = e.clientY;
      lookZone.setPointerCapture(e.pointerId);
    });
    lookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookTouch.id) return;
      const dx = e.clientX - this.lookTouch.lastX;
      const dy = e.clientY - this.lookTouch.lastY;
      this.lookTouch.lastX = e.clientX;
      this.lookTouch.lastY = e.clientY;
      this.look.x += dx * 1.7;
      this.look.y += dy * 1.7;
    });
    const endLook = (e) => {
      if (e.pointerId === this.lookTouch.id) this.lookTouch.id = null;
    };
    lookZone.addEventListener('pointerup', endLook);
    lookZone.addEventListener('pointercancel', endLook);

    const hold = (el, on, off) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        on();
      });
      el.addEventListener('pointerup', (e) => {
        e.stopPropagation();
        if (off) off();
      });
      el.addEventListener('pointercancel', () => { if (off) off(); });
      el.addEventListener('pointerleave', () => { if (off) off(); });
    };

    hold(fire, () => { this.firing = true; }, () => { this.firing = false; });
    hold(dash, () => { this.dashQueued = true; });
    hold(jump, () => { this.jumpQueued = true; });
    hold(swap, () => { this.weaponNext = true; });
    if (pauseBtn) hold(pauseBtn, () => this.onPause());
  }

  lock() {
    const canvas = document.getElementById('c');
    if (document.pointerLockElement !== canvas) {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    }
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _pollGamepad() {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    let pad = null;
    for (const p of pads) {
      if (p && p.connected) { pad = p; break; }
    }
    if (!pad) return;
    const dz = (v) => (Math.abs(v) < 0.16 ? 0 : v);
    const ax = dz(pad.axes[0] || 0);
    const ay = dz(pad.axes[1] || 0);
    if (ax || ay) {
      this.move.x = ax;
      this.move.y = -ay;
    }
    const rx = dz(pad.axes[2] || 0);
    const ry = dz(pad.axes[3] || 0);
    this.look.x += rx * 14;
    this.look.y += ry * 14;

    const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
    const prev = this.gamepadPrev;
    const edge = (i) => b(i) && !prev[i];
    this.gamepadPrev = {
      0: b(0), 1: b(1), 2: b(2), 5: b(5), 7: b(7), 9: b(9),
    };
    if (b(7)) this.firing = true;
    else if (prev[7]) this.firing = false;
    if (edge(0)) this.jumpQueued = true;
    if (edge(1)) this.dashQueued = true;
    if (edge(5)) this.weaponNext = true;
    if (edge(9)) this.onPause();
  }

  update() {
    const k = this.keys;
    if (!this.stick.active) {
      this.move.x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      this.move.y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    } else {
      this.move.x = this.stick.x;
      this.move.y = this.stick.y;
    }
    this._pollGamepad();
  }

  get isMoving() {
    return Math.abs(this.move.x) > 0.05 || Math.abs(this.move.y) > 0.05;
  }

  consumeLook() {
    const out = { x: this.look.x, y: this.look.y };
    this.look.x = 0;
    this.look.y = 0;
    return out;
  }

  consumeJump() {
    const v = this.jumpQueued;
    this.jumpQueued = false;
    return v;
  }

  consumeDash() {
    const v = this.dashQueued;
    this.dashQueued = false;
    return v;
  }

  consumeWeaponRequest() {
    if (this.weaponSlot >= 0) {
      const v = this.weaponSlot;
      this.weaponSlot = -1;
      this.weaponNext = false;
      this.wheelDir = 0;
      return { slot: v };
    }
    if (this.weaponNext) {
      this.weaponNext = false;
      const dir = this.wheelDir || 1;
      this.wheelDir = 0;
      return { wheel: dir };
    }
    return null;
  }
}
