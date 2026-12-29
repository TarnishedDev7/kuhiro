// Keyboard, mouse, gamepad and touch turned into a few named actions, so nothing else in the game has to know about devices.
//   move {x right, z back}, length up to 1      look {x right, y down} in radians, for this update only
//   down(action) held now      pressed(action) true for exactly one update      device 'mouse' | 'pad' | 'touch'
//   fake = {move, look, action: true | 'tap'} takes the place of the devices, for tests
import { clamp } from '../core/util.js';

const KEYS = {
  ShiftLeft: 'run', ShiftRight: 'run', ControlLeft: 'crouch', ControlRight: 'crouch', KeyC: 'crouch', KeyE: 'use', KeyF: 'lantern', KeyR: 'reload', KeyQ: 'next', KeyH: 'heal', KeyV: 'view',
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Digit4: 'slot4', Digit5: 'slot5', Tab: 'bag', KeyI: 'bag', Escape: 'back', F1: 'test', Backquote: 'test', Space: 'strike',
};
const WALK = { KeyW: ['z', -1], KeyS: ['z', 1], KeyA: ['x', -1], KeyD: ['x', 1] };
const TURN = { ArrowLeft: ['u', -1], ArrowRight: ['u', 1], ArrowUp: ['v', -1], ArrowDown: ['v', 1] }; // for people without a mouse, or without mouse lock
const PAD = ['use', 'crouch', 'reload', 'lantern', 'view', 'run', 'ready', 'strike', 'bag', 'back', 'run', 'crouch', 'lantern', 'heal', 'next', 'next'];
const STAY = new Set(['run', 'crouch', 'ready', 'view']); // held through a menu; anything else has to be pressed again
const MOUSE = 0.0023, FINGER = 0.0052, STICK = 2.7, ARROWS = 1.9; // radians per pixel, per pixel, per second, per second
const TAP = 300; // milliseconds: a shorter press on crouch stays on, a longer one lasts as long as it is held
const CONTROLS = 'button,a,input,select,textarea,label,summary,[role=button],[contenteditable],[data-ui]';

export class Input {
  constructor(game) {
    this.game = game; this.canvas = document.getElementById('view'); this.move = { x: 0, z: 0 }; this.look = { x: 0, y: 0 }; this.fake = null;
    this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
    this.held = new Map(); this.queue = new Set(); this.hits = new Set(); this.on = new Set(); this.faked = new Set(); // held: source -> action
    this.keys = new Set(); this.last = { x: 0, z: 0, u: 0, v: 0 }; this.turned = 0; this.lx = this.ly = 0; this.low = false; this.lowAt = 0; this.fresh = false;
    this.locked = false; this.granted = false; this.refusals = 0; this.asked = -1e9; this.lostAt = -1e9; this.letGo = false; this.drag = null; this.click = null;
    this.fingers = new Map(); this.stick = { on: false, x: 0, y: 0, dx: 0, dy: 0, r: 56, run: false }; this.buttons = []; this.claimed = false; this.unclaimed = 0; this.touchedAt = -1e9;
    this.padOn = false; this.padWas = []; this.padMove = { x: 0, z: 0 }; this.padRun = false; this.padTurn = 0;
    const add = (target, type, fn, o) => target.addEventListener(type, fn.bind(this), o);
    add(window, 'keydown', this.key); add(window, 'keyup', this.key); add(window, 'blur', this.release); add(document, 'visibilitychange', this.release);
    add(window, 'mousedown', this.mouse); add(window, 'mouseup', this.mouse); add(window, 'mousemove', this.slide);
    add(window, 'contextmenu', (e) => { if (game.live || e.target === this.canvas) e.preventDefault(); }); add(window, 'wheel', (e) => { if (game.live) e.preventDefault(); }, { passive: false }); // Ctrl and the wheel would zoom the page
    for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) add(window, t, this.touch, { passive: false });
    add(document, 'pointerlockchange', this.lockChanged); add(document, 'pointerlockerror', this.lockRefused); add(window, 'gamepadconnected', () => { this.padOn = true; });
    // Ctrl is crouch and W is forward, and together they close the tab: have the browser ask first
    add(window, 'beforeunload', (e) => { if (this.held.has('ControlLeft') && game.mode === 'play') e.preventDefault(); });
    this.layout(); game.on('resize', () => this.layout()); game.on('mode', (m) => this.modeChanged(m)); game.on('begin', () => { this.low = this.padRun = false; });
  }

  down(a) { return this.on.has(a); }
  pressed(a) { return this.hits.has(a); }

  // Whatever came in since the last update becomes valid now, and stays valid for one update.
  // In menus only always() runs, so whichever of the two comes first does the work.
  update(dt) { this.latch(dt); this.fresh = true; }
  always(dt) { if (!this.fresh) this.latch(dt); this.fresh = false; if (this.device === 'touch') this.paint(); }
  latch(dt) {
    const { move, look, on, hits, stick } = this, { live, settings } = this.game; on.clear(); hits.clear(); this.readPad(dt);
    if (this.click && performance.now() - this.click.t > 220) { this.click = null; this.press('mouse0', 'strike'); } // held still without mouse lock: a held blow, not a look
    for (const a of this.queue) { hits.add(a); on.add(a); } this.queue.clear(); for (const a of this.held.values()) on.add(a);
    if (this.low) on.add('crouch'); if (this.padRun || stick.run) on.add('run');

    move.x = this.axis(WALK, 'x') + this.padMove.x + stick.dx; move.z = this.axis(WALK, 'z') + this.padMove.z + stick.dy; const l = Math.hypot(move.x, move.z); if (l > 1) { move.x /= l; move.z /= l; }
    const u = this.axis(TURN, 'u'), v = this.axis(TURN, 'v'); this.turned = u || v ? Math.min(1, this.turned + dt * 4) : 0; const t = ARROWS * (0.35 + 0.65 * this.turned) * dt * settings.sens;
    look.x = live ? this.lx + u * t : 0; look.y = live ? (this.ly + v * t * 0.7) * (settings.invert ? -1 : 1) : 0; this.lx = this.ly = 0;
    if (this.fake) this.pretend(this.fake);
  }
  axis(map, k) { let a = 0, n = 0; for (const c in map) if (map[c][0] === k && this.keys.has(c)) { a = map[c][1]; n++; } return n > 1 ? this.last[k] : a; } // both ways at once: the later key wins
  pretend(f) {
    const { move, look, on, hits, faked } = this; if (f.move) { move.x = f.move.x || 0; move.z = f.move.z || 0; } if (f.look) { look.x += f.look.x || 0; look.y += f.look.y || 0; }
    for (const a of faked) if (!f[a]) faked.delete(a);
    for (const a in f) if (f[a] && a !== 'move' && a !== 'look') { on.add(a); if (f[a] === 'tap') { hits.add(a); f[a] = false; } else if (!faked.has(a)) { hits.add(a); faked.add(a); } }
  }

  press(source, action) { if (this.held.has(source)) return; this.held.set(source, action); this.queue.add(action); if (action === 'run') this.low = false; }
  let(source) { this.held.delete(source); }
  // A tap on crouch stays on until the next one, and holding it works too.
  squat(down) {
    if (!down) { if (this.low && performance.now() - this.lowAt > TAP) this.low = false; return; }
    this.queue.add('crouch'); this.low = !this.low; this.lowAt = performance.now();
  }
  release() { this.held.clear(); this.queue.clear(); this.keys.clear(); this.drag = this.click = null; this.lx = this.ly = 0; this.padRun = false; this.padWas = []; this.liftFingers(); }
  liftFingers() { this.fingers.clear(); Object.assign(this.stick, { on: false, dx: 0, dy: 0, run: false }); }
  modeChanged({ from, to }) {
    this.queue.clear(); this.hits.clear(); this.lx = this.ly = 0; this.click = null; for (const [s, a] of this.held) if (!STAY.has(a)) this.held.delete(s); // the press that opened a menu must not also close it
    const live = to === 'play' || to === 'cine', was = from === 'play' || from === 'cine'; if (live === was) return; document.body.style.touchAction = live ? 'none' : '';
    if (live) { document.activeElement?.blur?.(); if (this.granted) this.lock(); } else { this.liftFingers(); this.unlock(); }
  }

  // ---------------------------------------------------------------- keyboard
  key(e) {
    const c = e.code, a = KEYS[c], m = WALK[c] || TURN[c], live = this.game.live;
    if (e.type === 'keyup') { this.keys.delete(c); this.let(c); if (c === 'KeyC') this.squat(false); if (e.key === 'Meta') this.release(); return; } // a Mac never reports the release of keys held with Cmd
    if (e.target instanceof Element && e.target.matches('input:not([type=range]):not([type=checkbox]),textarea,select,[contenteditable]') && a !== 'back' && c !== 'F1') return; // somebody is typing
    // keep the browser out of the game, but leave Tab and Space to the menus
    if (live ? a || m || c === 'Enter' || c === 'Slash' || c === 'Quote' : c === 'F1' || (a === 'bag' && this.game.mode === 'bag')) e.preventDefault();
    if (e.metaKey) return; this.device = 'mouse';
    if (m) { if (!e.repeat) this.last[m[0]] = m[1]; this.keys.add(c); return; }
    if (e.repeat && a !== 'run') return; // walking and running go on after a menu while the key is still down
    if (a === 'back' && performance.now() - this.lostAt < 400) return; // this Esc has already paused the game by letting go of the mouse
    if (c === 'KeyC') this.squat(true); else if (a) this.press(c, a);
  }

  // ---------------------------------------------------------------- mouse
  // With mouse lock: move to look, left strikes, right raises the weapon. Without it: drag to look, a click that does not drag strikes.
  onControl(e) { return e.target instanceof Element && !!e.target.closest(CONTROLS); }
  mouse(e) {
    if (performance.now() - this.touchedAt < 900) return; const b = e.button, src = 'mouse' + b; // phones repeat every touch as a mouse click
    if (e.type === 'mouseup') { if (b === 0 && this.click) { this.click = null; this.queue.add('strike'); } if (!e.buttons) this.drag = null; this.let(src); return; }
    if (!this.game.live || this.onControl(e)) return; e.preventDefault(); this.device = 'mouse'; if (b > 2) return;
    if (!this.locked) {
      const first = this.refusals === 0; if (this.granted || this.refusals < 2) this.lock(); if (first && this.refusals === 0) return; // this click only takes hold of the mouse
      this.drag = { x: e.clientX, y: e.clientY }; if (b === 0 && !this.on.has('ready')) { this.click = { x: e.clientX, y: e.clientY, t: performance.now() }; return; }
    }
    if (b === 0) this.press(src, 'strike'); else if (b === 2) this.press(src, 'ready');
  }
  slide(e) {
    const d = this.drag; let x, y;
    if (this.locked) { x = e.movementX; y = e.movementY; if (Math.abs(x) > innerWidth * 0.4 || Math.abs(y) > innerHeight * 0.5) return; } // some systems report one huge jump when the mouse is locked
    else if (d) { if (this.click && Math.hypot(e.clientX - this.click.x, e.clientY - this.click.y) < 5) return; this.click = null; x = e.clientX - d.x; y = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; } else return;
    const k = MOUSE * this.game.settings.sens; this.lx += x * k; this.ly += y * k; this.device = 'mouse';
  }

  lock() {
    if (this.locked || this.device === 'touch' || performance.now() - this.asked < 3000) return; if (!this.canvas.requestPointerLock) { this.refusals = 9; return; }
    this.asked = performance.now(); try { this.canvas.requestPointerLock()?.catch?.(() => this.lockRefused()); } catch { this.lockRefused(); }
  }
  unlock() { if (!this.locked) return; this.letGo = true; document.exitPointerLock(); }
  lockChanged() {
    const now = document.pointerLockElement === this.canvas; this.asked = -1e9; if (now === this.locked) return; this.locked = now; this.drag = this.click = null;
    if (now) { this.granted = true; this.refusals = 0; this.letGo = false; if (!this.game.live) this.unlock(); return; }
    if (!this.letGo) { this.release(); this.lostAt = performance.now(); if (this.game.mode === 'play') this.game.setMode('pause'); } this.letGo = false;
  }
  lockRefused() {
    if (this.asked < 0) return; this.asked = -1e9; this.refusals++;
    if (this.granted && this.refusals === 1) setTimeout(() => { if (this.game.mode === 'play' && !document.hidden) this.lock(); }, 1400); // browsers refuse for about a second after Esc
  }

  // ---------------------------------------------------------------- gamepad
  readPad(dt) {
    if (!this.padOn) return; let p = null; for (const q of navigator.getGamepads()) if (q?.connected && q.axes.length >= 4) { p = q; break; } if (!p) { this.padMove.x = this.padMove.z = 0; return; }
    const curve = (x, y, dead) => { const l = Math.hypot(x, y), k = l < dead ? 0 : clamp((l - dead) / (0.95 - dead)) / l; return [x * k, y * k]; };
    const [x, z] = curve(p.axes[0], p.axes[1], 0.18), [u, v] = curve(p.axes[2], p.axes[3], 0.13), walk = Math.hypot(x, z), turn = Math.hypot(u, v); this.padMove.x = x; this.padMove.z = z;
    this.padTurn = turn > 0.92 ? Math.min(1, this.padTurn + dt * 2.2) : 0; const k = STICK * turn * (1 + 0.5 * this.padTurn) * dt * this.game.settings.sens; this.lx += u * k; this.ly += v * k * 0.62; // slow near the middle, faster the longer it is pushed all the way
    if (walk < 0.35) this.padRun = false; if (walk > 0.1 || turn > 0.1) this.device = 'pad';
    PAD.forEach((name, i) => {
      const b = p.buttons[i], now = !!b && (b.pressed || b.value > 0.4); if (now === !!this.padWas[i]) return; this.padWas[i] = now; if (now) this.device = 'pad';
      const a = i === 1 && !this.game.live ? 'back' : name; if (a === 'crouch') this.squat(now); else if (i === 10) { if (now) { this.padRun = true; this.low = false; } } else if (now) this.press('pad' + i, a); else this.let('pad' + i);
    });
  }

  // ---------------------------------------------------------------- touch
  // Left side: a stick wherever the thumb lands, pushed far out it runs. Right side: drag to look. Buttons for the rest.
  layout() {
    const w = innerWidth, h = innerHeight, u = clamp(Math.min(w, h) / 390, 0.8, 1.5), at = (id, label, x, y, r) => ({ id, action: id, label, x: x < 0 ? w + x * u : x * u, y: y < 0 ? h + y * u : y * u, r: r * u }); this.stick.r = 52 * u;
    this.buttons = [
      at('strike', 'Strike', -66, -84, 38), at('ready', 'Ready', -152, -56, 29), at('use', 'Use', -146, -128, 27), at('crouch', 'Low', -62, -164, 23), at('next', 'Next', -118, -186, 21), at('reload', 'Load', -206, -106, 21),
      at('bag', 'Bag', -38, 36, 22), at('back', 'Menu', -92, 36, 22), at('lantern', 'Light', 38, 36, 22), at('heal', 'Dress', 92, 36, 22),
    ];
  }
  get touchUI() { this.claimed = true; return this.buttons; } // whoever reads this draws the buttons, so this file does not have to
  touch(e) {
    this.touchedAt = performance.now(); this.device = 'touch'; const end = e.type === 'touchend' || e.type === 'touchcancel'; let ours = false;
    for (const t of e.changedTouches) {
      if (e.type === 'touchstart') ours = this.fingerDown(t, e) || ours;
      else { const f = this.fingers.get(t.identifier); if (!f) continue; ours = true; if (end) { this.fingerUp(f); this.fingers.delete(t.identifier); } else this.fingerMove(f, t.clientX, t.clientY); }
    }
    if (ours && e.cancelable) e.preventDefault(); // no scrolling, no zoom, no imitation of a mouse
  }
  fingerDown(t, e) {
    if (!this.game.live) return false; const x = t.clientX, y = t.clientY, s = this.stick, b = this.buttons.find((q) => Math.hypot(q.x - x, q.y - y) < q.r * 1.2); if (!b && this.onControl(e)) return false;
    const stick = !b && !s.on && x < innerWidth * 0.45; this.fingers.set(t.identifier, { x, y, b, stick });
    if (stick) Object.assign(s, { on: true, x, y, dx: 0, dy: 0, run: false });
    else if (b?.id === 'crouch') this.squat(true); else if (b?.id === 'ready' && this.held.has('touch:ready')) this.let('touch:ready'); else if (b) this.press('touch:' + b.id, b.action); // ready stays on until the next tap
    return true;
  }
  fingerMove(f, x, y) {
    if (!f.stick) { const k = FINGER * this.game.settings.sens; this.lx += (x - f.x) * k; this.ly += (y - f.y) * k; f.x = x; f.y = y; return; } // also from a button: a thumb resting on strike can still aim
    const s = this.stick; let dx = (x - s.x) / s.r, dy = (y - s.y) / s.r; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } if (l < 0.16) dx = dy = 0;
    s.dx = dx; s.dy = dy; s.run = l > (s.run ? 1.25 : 1.6); if (s.run) { this.low = false; this.let('touch:ready'); }
  }
  fingerUp(f) { if (f.stick) Object.assign(this.stick, { on: false, dx: 0, dy: 0, run: false }); else if (f.b?.id === 'crouch') this.squat(false); else if (f.b && f.b.id !== 'ready') this.let('touch:' + f.b.id); }
  // Plain rings, only when the interface does not draw the buttons itself.
  paint() {
    const { live } = this.game, s = this.stick; if (this.claimed || (live && !this.layer && ++this.unclaimed < 30)) { this.layer?.remove(); return; }
    if (!this.layer) {
      this.layer = document.createElement('div'); this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;font:12px/1 serif;color:#cfcabd';
      this.rings = [...this.buttons, { label: '' }].map((b) => { const q = document.createElement('div'); q.textContent = b.label; q.style.cssText = 'position:absolute;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:1px solid #cfcabd88;border-radius:50%;background:#14161855'; this.layer.append(q); return q; }); document.getElementById('ui').append(this.layer);
    }
    this.layer.hidden = !live; if (!live) return;
    this.rings.forEach((q, i) => { const b = this.buttons[i], r = b ? b.r : s.r * 0.5, x = b ? b.x : s.x + s.dx * s.r, y = b ? b.y : s.y + s.dy * s.r; q.style.left = x - r + 'px'; q.style.top = y - r + 'px'; q.style.width = q.style.height = r * 2 + 'px'; q.style.opacity = b ? (this.on.has(b.action) ? 1 : 0.6) : s.on ? 0.8 : 0; });
  }
}
