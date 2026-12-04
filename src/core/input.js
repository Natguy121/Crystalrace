// Keyboard and mouse state, plus pointer lock handling.
import { bus } from './events.js';

export const input = {
  keys: new Set(),
  mouseDown: false,
  rightDown: false,
  dx: 0,
  dy: 0,
  locked: false,
  fallback: false,
  touch: false,
  stick: { x: 0, y: 0 }, // touch move stick, -1..1 (y down is back)
  enabled: true,
  canvas: null,
  init(canvas) {
    this.canvas = canvas;
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
      if (['Space', 'Tab', 'F2', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) bus.emit('key', e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.rightDown = true;
      bus.emit('click', e.button);
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightDown = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      // Without pointer lock (for example inside a sandboxed frame) the view
      // turns while a mouse button is held: drag to look.
      if (!this.locked && !(this.fallback && (this.mouseDown || this.rightDown))) return;
      this.dx += e.movementX || 0;
      this.dy += e.movementY || 0;
    });
    document.addEventListener('pointerlockerror', () => { if (!this.fallback) { this.fallback = true; bus.emit('lockfail'); } });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) this.mouseDown = false;
      bus.emit('lock', this.locked);
    });
  },
  lock() {
    if (this.locked || this.touch) return;
    // A refusal (sandboxed frame, or no user gesture) switches on drag-to-look;
    // later clicks still try again, so a working lock takes over when it can.
    const fail = () => { if (!this.fallback) { this.fallback = true; bus.emit('lockfail'); } };
    try {
      if (!this.canvas.requestPointerLock) { fail(); return; }
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(fail);
    } catch (e) { fail(); }
  },
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  },
  down(code) { return this.enabled && this.keys.has(code); },
  consumeMouse() {
    const d = [this.dx, this.dy];
    this.dx = 0; this.dy = 0;
    return d;
  },
};
