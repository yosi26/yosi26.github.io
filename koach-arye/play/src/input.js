// Input: keyboard/mouse with pointer lock + touch controls (virtual stick, look pad, buttons)
import { settings } from './settings.js';
import { isTouch } from './util.js';

export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.keys = new Set(); this.pressed = new Set(); this.mouse = { dx: 0, dy: 0, l: false, r: false, wheel: 0, lPressed: false, rPressed: false };
    this.touch = isTouch(); this.move = { x: 0, y: 0 }; this.enabled = false;
    this.tbtn = {}; this.tpress = new Set();
    window.addEventListener('keydown', e => { if (!this.enabled) return; if (['Tab', 'Space'].includes(e.code)) e.preventDefault(); if (!this.keys.has(e.code)) this.pressed.add(e.code); this.keys.add(e.code); });
    window.addEventListener('keyup', e => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; });
    document.addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    canvas.addEventListener('mousedown', e => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== canvas && !this.touch) { canvas.requestPointerLock?.(); return; }
      if (e.button === 0) { this.mouse.l = true; this.mouse.lPressed = true; } if (e.button === 2) { this.mouse.r = true; this.mouse.rPressed = true; }
    });
    window.addEventListener('mouseup', e => { if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('wheel', e => { if (this.enabled) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; this.onLockChange?.(this.locked); });
    if (this.touch) { document.body.classList.add('touch'); this.buildTouch(); }
  }
  reset() { this.keys.clear(); this.tbtn = {}; this.tpress.clear(); this.move.x = this.move.y = 0; this.mouse.l = this.mouse.r = false; }
  lock() { if (!this.touch) this.canvas.requestPointerLock?.(); }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(code) { return this.keys.has(code) || this.tbtn[code]; }
  hit(code) { return this.pressed.has(code) || this.tpress.has(code); }
  endFrame() { this.pressed.clear(); this.tpress.clear(); this.mouse.dx = this.mouse.dy = 0; this.mouse.wheel = 0; this.mouse.lPressed = this.mouse.rPressed = false; this.lookDX = this.lookDY = 0; }
  // movement vector (x: right, y: forward)
  axis() {
    let x = 0, y = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1; if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1; if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.touch) { x += this.move.x; y += this.move.y; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } return { x, y };
  }
  look() { // radians delta
    const s = 0.0022 * settings.sens; const inv = settings.invertY ? -1 : 1;
    let dx = this.mouse.dx * s, dy = this.mouse.dy * s * inv;
    if (this.touch) { dx += (this.lookDX || 0) * 0.006 * settings.touchSens; dy += (this.lookDY || 0) * 0.006 * settings.touchSens * inv; }
    return { dx, dy };
  }
  get fire() { return this.mouse.l || this.tbtn.fire; }
  get firePressed() { return this.mouse.lPressed || this.tpress.has('fire'); }
  get aim() { return this.mouse.r || this.tbtn.aim; }
  get aimPressed() { return this.mouse.rPressed || this.tpress.has('aim'); }

  buildTouch() {
    const root = document.getElementById('touch'); if (!root) return; root.classList.add('on');
    // joystick
    const stick = root.querySelector('.stick'), knob = root.querySelector('.knob'); let sid = null, sc = null;
    stick.addEventListener('touchstart', e => { const t = e.changedTouches[0]; sid = t.identifier; const r = stick.getBoundingClientRect(); sc = [r.left + r.width / 2, r.top + r.height / 2]; e.preventDefault(); }, { passive: false });
    const moveStick = (t) => { const dx = t.clientX - sc[0], dy = t.clientY - sc[1]; const R = 55; const l = Math.min(R, Math.hypot(dx, dy)); const a = Math.atan2(dy, dx); knob.style.transform = `translate(${Math.cos(a) * l}px, ${Math.sin(a) * l}px)`; this.move.x = Math.cos(a) * l / R; this.move.y = -Math.sin(a) * l / R; this.tbtn.ShiftLeft = l / R > 0.95 && this.move.y > 0.7; };
    window.addEventListener('touchmove', e => { for (const t of e.changedTouches) { if (t.identifier === sid) moveStick(t); if (t.identifier === this.lookId) { this.lookDX = (this.lookDX || 0) + t.clientX - this.lookLast[0]; this.lookDY = (this.lookDY || 0) + t.clientY - this.lookLast[1]; this.lookLast = [t.clientX, t.clientY]; } } }, { passive: true });
    const end = e => { for (const t of e.changedTouches) { if (t.identifier === sid) { sid = null; this.move.x = this.move.y = 0; knob.style.transform = ''; this.tbtn.ShiftLeft = false; } if (t.identifier === this.lookId) this.lookId = null; } };
    window.addEventListener('touchend', end); window.addEventListener('touchcancel', end);
    // look pad
    const pad = root.querySelector('.lookpad');
    pad.addEventListener('touchstart', e => { const t = e.changedTouches[0]; this.lookId = t.identifier; this.lookLast = [t.clientX, t.clientY]; e.preventDefault(); }, { passive: false });
    // buttons
    root.querySelectorAll('[data-btn]').forEach(b => {
      const k = b.dataset.btn; const hold = b.dataset.hold === '1';
      b.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); this.tpress.add(k); if (hold || k === 'jump' || k === 'crouch') this.tbtn[k] = true; /* jump/crouch double as the drone's ⬆/⬇ altitude buttons, which need a held state */ b.classList.add('down');
        const t = e.changedTouches[0]; if (k === 'fire') { this.lookId = t.identifier; this.lookLast = [t.clientX, t.clientY]; } }, { passive: false });
      b.addEventListener('touchend', e => { e.preventDefault(); this.tbtn[k] = false; b.classList.remove('down'); }, { passive: false });
      b.addEventListener('touchcancel', () => { this.tbtn[k] = false; b.classList.remove('down'); });
    });
  }
}
