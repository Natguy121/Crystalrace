// Touch controls for phones and tablets: a move stick, drag-to-look, and
// buttons that stand in for the mouse and keyboard. Mine mode and race mode
// show different buttons.
import { input } from '../core/input.js';
import { bus } from '../core/events.js';

export const isTouchDevice = () => typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0) &&
  !window.matchMedia?.('(pointer: fine)').matches;

export function setupTouch(getMode) {
  input.touch = true;
  input.fallback = true;
  document.body.classList.add('touch');
  const layer = document.createElement('div');
  layer.id = 'touch';
  layer.innerHTML = `
    <div class="t-look" id="t-look"></div>
    <div class="t-stick" id="t-stick"><div class="t-knob" id="t-knob"></div></div>
    <div class="t-btns t-mine">
      <button data-hold="mouse" class="t-big">⛏<small>Mine</small></button>
      <button data-hold="Space">⤒<small>Jump</small></button>
      <button data-tap="KeyE">✋<small>Use</small></button>
      <button data-tap="KeyI">🎒<small>Bag</small></button>
      <button data-tap="KeyB">📖<small>Book</small></button>
    </div>
    <div class="t-btns t-race">
      <button data-hold="ShiftLeft" class="t-big">🔥<small>Boost</small></button>
      <button data-hold="Space">⤒<small>Jump</small></button>
      <button data-tap="KeyQ">✦<small>Ability</small></button>
      <button data-hold="KeyS">■<small>Brake</small></button>
    </div>`;
  document.body.appendChild(layer);

  // ---- move stick (left)
  const stick = layer.querySelector('#t-stick'), knob = layer.querySelector('#t-knob');
  let stickId = null, cx = 0, cy = 0;
  const R = 52;
  const setStick = (x, y) => {
    input.stick.x = x; input.stick.y = y;
    knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
  };
  stick.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    stickId = t.identifier;
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    moveStick(t);
    e.preventDefault();
  }, { passive: false });
  const moveStick = (t) => {
    let x = (t.clientX - cx) / R, y = (t.clientY - cy) / R;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    setStick(x, y);
  };
  window.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) moveStick(t);
      if (t.identifier === lookId) look(t);
    }
  }, { passive: false });
  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) { stickId = null; setStick(0, 0); }
      if (t.identifier === lookId) {
        lookId = null;
        // A short tap without dragging acts like a click (skip a roll, continue a reveal).
        if (performance.now() - lookT < 280 && lookMoved < 10) bus.emit('click', 0);
      }
    }
  };
  window.addEventListener('touchend', endTouch);
  window.addEventListener('touchcancel', endTouch);

  // ---- look (drag anywhere else)
  const lookEl = layer.querySelector('#t-look');
  let lookId = null, lx = 0, ly = 0, lookT = 0, lookMoved = 0;
  lookEl.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; lookT = performance.now(); lookMoved = 0; }
    e.preventDefault();
  }, { passive: false });
  const look = (t) => {
    const dx = t.clientX - lx, dy = t.clientY - ly;
    lx = t.clientX; ly = t.clientY;
    lookMoved += Math.abs(dx) + Math.abs(dy);
    input.dx += dx * 1.5; input.dy += dy * 1.5;
  };

  // ---- buttons
  for (const b of layer.querySelectorAll('button')) {
    const hold = b.dataset.hold, tap = b.dataset.tap;
    const down = (e) => {
      e.preventDefault();
      b.classList.add('on');
      if (hold === 'mouse') { input.mouseDown = true; bus.emit('click', 0); }
      else if (hold) { input.keys.add(hold); bus.emit('key', hold); }
      if (tap) bus.emit('key', tap);
    };
    const up = (e) => {
      e.preventDefault();
      b.classList.remove('on');
      if (hold === 'mouse') input.mouseDown = false;
      else if (hold) input.keys.delete(hold);
    };
    b.addEventListener('touchstart', down, { passive: false });
    b.addEventListener('touchend', up, { passive: false });
    b.addEventListener('touchcancel', up, { passive: false });
  }

  // ---- show the right set for the current mode
  let last = '';
  const tick = () => {
    const m = getMode();
    const open = !!document.querySelector('#ui .overlay') || !!document.getElementById('start');
    const state = open ? 'hidden' : m === 'race' ? 'race' : m === 'play' ? 'mine' : 'scene';
    if (state !== last) {
      layer.dataset.mode = state;
      last = state;
      if (state !== 'mine' && state !== 'race') { setStick(0, 0); input.mouseDown = false; input.keys.clear(); }
    }
    requestAnimationFrame(tick);
  };
  tick();
}
