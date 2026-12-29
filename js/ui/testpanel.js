// The test room: a panel to try out the village, the light, the weapons, the people and the yetis while the game runs.
// Nothing is built before it is opened for the first time. Closed, with nothing switched on, it is one key check a frame.
import * as THREE from 'three';
import { clamp, lerp, damp, angDiff } from '../core/util.js';

const STORE = 'yetigame.test.1';
const NORMAL = () => ({ tab: 'world', hold: {}, safe: false, breath: false, calm: false, where: 'near', frozen: false, speed: 9, lens: 0, clean: false });
const TABS = [['world', 'World'], ['places', 'Go to'], ['hero', 'Guts'], ['yetis', 'Yetis'], ['people', 'People'], ['trees', 'Trees'], ['camera', 'Camera'], ['picture', 'Picture'], ['numbers', 'Numbers']];

// Ready-made weather. Whatever is not named here goes back to what the game would do by itself.
const WEATHER = [
  ['Morning fog', { hour: 6.9, vis: 42, storm: 0.25, cloud: 0.55, fall: 0, drift: 0.05, banks: 0.5, snow: 0.15, wind: 0.08 }],
  ['White noon', { hour: 12.4, vis: 27, storm: 0.7, cloud: 0.95, fall: 0.14, drift: 0.1, banks: 0.6, snow: 0.22, wind: 0.14 }],
  ['Dusk', { hour: 18.1, vis: 48, storm: 0.15, cloud: 0.5, fall: 0, drift: 0.05, banks: 0.5, snow: 0.15, wind: 0.2 }],
  ['Night', { hour: 22.5, vis: 24, storm: 0.3, cloud: 0.4, fall: 0.05, drift: 0.05, banks: 0.4, snow: 0.18, wind: 0.12 }],
  ['Clear day, for scenery', { hour: 9.3, vis: 9000, storm: 0, cloud: 0.22, fall: 0, drift: 0.05, banks: 0.35, snow: 0.18, wind: 0.2 }],
];
const PLACES = { start: 'Where Guts arrives', gate: 'Gate', square: 'Square', lodge: 'Lodge', well: 'Well', bridge: 'Bridge', yard: 'Monastery yard', gompa: 'Monastery', hut: 'Ruined hut', ridge: 'Ridge on the way up', view: 'Viewpoint above the fog' };
const KINDS = { turning: ['Turning', 'a villager, still dressed', 4.5], turned: ['Turned', 'mostly yeti', 5.5], old: ['Old one', 'a real yeti, 3 metres tall', 8] };
const GIVE = [['axe', 1, 'Axe'], ['bow', 1, 'Bow'], ['crossbow', 1, 'Crossbow'], ['autobow', 1, 'Automatic bow'], ['arrow', 10, '10 arrows'], ['flint', 5, '5 arrowhead stones'], ['stick', 5, '5 sticks'], ['stone', 3, '3 stones'], ['dressing', 3, '3 dressings'], ['food', 1, 'Food'], ['tea', 1, 'Butter tea'], ['kerosene', 1, 'Kerosene']];
const PICTURE = { lines: 0, grain: 1, bright: 1, fov: 58 }; // the picture settings of a new player
const DRAG = 0.0042; // radians per pixel when the view is turned by dragging

const store = { // automatic tests share one browser, so they must not hand their settings to each other
  read(g) { try { return g.dev ? null : JSON.parse(localStorage.getItem(STORE)); } catch { return null; } },
  write(g, d) { try { if (!g.dev) localStorage.setItem(STORE, JSON.stringify(d)); } catch { /* it still works for this visit */ } },
};
const el = (tag, cls = '', text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const words = (id) => { const t = String(id).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); };
const metres = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
const clock = (h) => { const m = Math.round((((h % 24) + 24) % 24) * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const grade = (v, ...steps) => { let t = steps[1]; for (let i = 0; i < steps.length; i += 2) if (v >= steps[i]) t = steps[i + 1]; return t; };
// Put something else in the place of a field or method for a while. Calling the result puts the old one back, wherever it came from.
const swap = (o, name, d) => { const own = Object.getOwnPropertyDescriptor(o, name); Object.defineProperty(o, name, { configurable: true, enumerable: !!own?.enumerable, ...('get' in d ? {} : { writable: true }), ...d }); return () => { if (own) Object.defineProperty(o, name, own); else delete o[name]; }; };

// ------------------------------------------------------------------ controls
// Every control that shows something changing also knows how to read it again, so the panel always tells the truth.
class Controls {
  constructor(box, attempt) { this.box = box; this.attempt = attempt; this.live = []; }
  sync() { for (const f of this.live) f(); }
  watch(f) { this.live.push(f); f(); }
  add(e) { this.box.append(e); return e; }
  head(text) { this.add(el('h3', '', text)); }
  note(text, cls = 'note') { const e = this.add(el('p', cls)); if (typeof text === 'function') this.watch(() => put(e, text() || '')); else e.textContent = text; return e; }
  // list: [label, what it does, is it pressed in?]
  buttons(list, cls = '') {
    const row = this.add(el('div', 'keys ' + cls));
    for (const [label, fn, on] of list) { const b = el('button', '', label); b.type = 'button'; b.onclick = () => this.attempt(fn); row.append(b); if (on) this.watch(() => b.setAttribute('aria-pressed', on() ? 'true' : 'false')); }
    return row;
  }
  pick(label, list, get, set) { if (label) this.add(el('div', 'label', label)); return this.buttons(list.map(([v, text]) => [text, () => set(v), () => get() === v]), 'pick'); }
  check(label, get, set) {
    const l = this.add(el('label', 'check')), i = el('input'); i.type = 'checkbox'; i.onchange = () => this.attempt(() => set(i.checked));
    l.append(i, el('span', '', label)); this.watch(() => { i.checked = !!get(); }); return i;
  }
  // log: equal steps of the hand are equal factors, for things that reach from 10 metres to 10 kilometres
  slide(label, { min, max, get, set, show, log = false }) {
    const l = this.add(el('label', 'slide')), i = el('input'), v = el('output'), t = el('span', 'top'), N = 1000; Object.assign(i, { type: 'range', min: 0, max: N, step: 1 }); t.append(el('span', '', label), v); l.append(t, i);
    const to = (x) => (log ? min * (max / min) ** (x / N) : lerp(min, max, x / N)), from = (y) => Math.round(N * clamp(log ? Math.log(Math.max(y, 1e-6) / min) / Math.log(max / min) : (y - min) / (max - min)));
    let held = false; i.onpointerdown = () => { held = true; }; i.onpointerup = i.onpointercancel = i.onchange = () => { held = false; };
    const tell = (y) => { put(v, show(y)); i.setAttribute('aria-valuetext', v.textContent); };
    i.oninput = () => this.attempt(() => { set(to(Number(i.value))); tell(get()); });
    this.watch(() => { const y = get(); tell(y); if (!held && Number(i.value) !== from(y)) i.value = from(y); }); return i;
  }
  // Rows that come and go. Only rebuilt when one is added or removed, so a button never disappears under the finger.
  rows(read, empty) {
    const box = this.add(el('div', 'rows')); let was = null, texts = [];
    this.watch(() => {
      const list = read(), now = list.map((r) => r.id + r.keys.map((k) => k[0])).join('|');
      if (now !== was) {
        was = now; box.replaceChildren(); texts = [];
        list.forEach((r, n) => { const e = el('div', 'row'), a = el('b'), b = el('span'), k = el('div', 'keys'); r.keys.forEach(([label], i) => { const q = el('button', '', label); q.type = 'button'; q.onclick = () => this.attempt(() => read()[n]?.keys[i]?.[1]()); k.append(q); }); e.append(a, b, k); box.append(e); texts.push([a, b]); });
        if (!list.length) box.append(el('p', 'note', empty));
      }
      list.forEach((r, n) => { put(texts[n][0], r.name); put(texts[n][1], r.text); });
    });
  }
}
export { Controls, el, put, words, swap };

// ------------------------------------------------------------------ measuring
// Hooks into the frame only while somebody looks at the numbers: when its work starts, when its picture is done, and how long the graphics card took.
class Probe {
  constructor(g) { this.g = g; this.gaps = new Float32Array(150); this.reset(); }
  reset() { this.n = 0; this.gaps.fill(0); this.last = 0; this.gap = this.cpu = this.gpu = this.calls = this.tris = 0; }
  start(each = null) {
    this.each = each; if (this.undo) return; this.reset();
    const g = this.g, p = g.picture, info = g.renderer.info, gl = g.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), draw = p.render, free = [], sent = []; let dt = g.dt, at = 0;
    // main.js writes the length of the step first thing in every frame
    const a = swap(g, 'dt', { get: () => dt, set: (v) => { dt = v; at = performance.now(); if (this.last) this.gaps[this.n++ % this.gaps.length] = this.gap = at - this.last; this.last = at; } });
    const b = swap(p, 'render', { value: () => {
      const q = ext && sent.length < 6 ? free.pop() || gl.createQuery() : null; info.reset(); if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      try { draw.call(p); } finally { if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); sent.push(q); } }
      this.cpu = performance.now() - at; this.calls = info.render.calls; this.tris = info.render.triangles;
      while (sent.length && gl.getQueryParameter(sent[0], gl.QUERY_RESULT_AVAILABLE)) { const d = sent.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) this.gpu = gl.getQueryParameter(d, gl.QUERY_RESULT) / 1e6; free.push(d); }
      this.each?.(this);
    } });
    info.autoReset = false; this.undo = () => { a(); b(); g.dt = dt; info.autoReset = true; for (const q of [...free, ...sent]) gl.deleteQuery(q); };
  }
  stop() { this.undo?.(); this.undo = this.each = null; }
  get mean() { let s = 0, n = 0; for (const v of this.gaps) if (v) { s += v; n++; } return n ? s / n : 0; }
  get worst() { return Math.max(...this.gaps); }
}

// ------------------------------------------------------------------ the panel
export class TestPanel {
  constructor(game) {
    this.g = game; this.s = { ...NORMAL(), ...store.read(game) }; this.isOpen = false; this.pace = 1; this.real = 0; this.floor = 100; this.mine = new Set(); this.probe = new Probe(game);
    this.keys = new Set(); this.vel = new THREE.Vector3(); this.want = new THREE.Vector3(); this.undo = {};
    game.on('mode', (m) => this.modeChanged(m)); game.on('begin', () => this.remind());
  }
  init() { this.apply(); }
  load() { // every new start, retry and continue
    this.race?.stop(); this.gallery?.close(); this.land(); this.setPace(1); this.mine.clear(); this.floor = 100; this.apply();
  }

  // ---- open and close
  toggle() { if (this.gallery?.isOpen) this.gallery.close(); else if (this.isOpen) this.close(); else this.open(); }
  open(tab) {
    const g = this.g; if (g.mode === 'load') return; if (tab) this.s.tab = tab; if (this.isOpen) { this.show(this.s.tab); return; }
    this.race?.stop(); if (g.mode === 'title') { this.sandbox(); g.begin(); } else if (!g.live && ['pause', 'bag', 'read', 'map'].includes(g.mode)) g.setMode('play');
    this.isOpen = true; this.build(); this.root.hidden = this.cover.hidden = false; this.fob.hidden = true; this.show(this.s.tab); this.free(); this.hint();
  }
  close() {
    if (!this.isOpen) return; this.isOpen = false; this.root.hidden = true; this.cover.hidden = !this.fly; this.probe.stop(); this.keys.clear(); this.keep(); this.fob.hidden = this.g.input.device !== 'touch';
    if (this.root.contains(document.activeElement)) document.activeElement.blur(); if (this.g.mode === 'play') this.g.input.lock?.(); this.hint();
  }
  free() { this.g.input.unlock?.(); }
  // Started from the title, the test room is a game of its own: it never writes over the saved one.
  sandbox() {
    const g = this.g; if (this.undo.save) return; const a = swap(g, 'save', { value: (why = '') => { g.memory = g.snapshot(); g.emit('save', { why }); } }), b = swap(g, 'saved', { value: () => g.memory });
    g.memory = null; this.undo.save = () => { a(); b(); g.memory = null; };
  }
  modeChanged({ to }) {
    if (to === 'title') { this.close(); this.land(); this.setPace(1); this.undo.save?.(); this.undo.save = null; } else if (this.isOpen && ['bag', 'read', 'pause', 'map', 'load'].includes(to)) this.close();
    if (this.isOpen) { this.free(); this.c?.sync(); }
  }
  remind() { const s = this.s, on = [s.safe && 'cannot be hurt', s.breath && 'endless breath', s.calm && 'no yetis come', Object.keys(s.hold).length && 'your own weather'].filter(Boolean); if (on.length && !this.isOpen) this.g.ui.toast?.(`Test room still on: ${on.join(', ')}. F1 to change.`); }

  // ---- every frame
  always(dt) {
    if (this.g.input.pressed('test')) this.toggle();
    if (!this.busy && !this.isOpen && !this.fly) return;
    const { g, s } = this, v = g.vitals, now = performance.now();
    if (s.safe && v.health < this.floor) v.health = this.floor; if (s.breath) { v.stamina = 100; v.winded = false; }
    if (s.calm) this.quiet(); if (this.fly) this.soar(this.driver ? this.real : dt);
    if (this.isOpen && now - (this.syncAt || 0) > 180) { this.syncAt = now; this.c.sync(); }
  }
  // What was switched on, put to work. Safe to call as often as you like.
  apply() {
    const { g, s, undo } = this, w = g.world, own = Object.keys(s.hold).length > 0;
    if (own || this.held) { w.hold = { ...s.hold }; this.held = own; if (!g.live) { const { wind, ...rest } = w.hold; Object.assign(w, rest); if (wind) w.wind.k = wind.k; } }
    if (s.frozen && !undo.frozen && g.enemies) undo.frozen = swap(g.enemies, 'update', { value: () => {} }); else if (!s.frozen && undo.frozen) { undo.frozen(); undo.frozen = null; }
    if (s.safe && !undo.safe) { const a = swap(g.vitals, 'hurt', { value: () => 0 }), b = swap(g, 'die', { value: () => {} }); undo.safe = () => { a(); b(); }; this.floor = Math.max(1, g.vitals.health); } else if (!s.safe && undo.safe) { undo.safe(); undo.safe = null; }
    document.body.classList.toggle('test-clean', s.clean); if (s.clean) this.style();
    this.busy = s.safe || s.breath || s.calm;
  }
  keep() { store.write(this.g, this.s); }
  set(o) { Object.assign(this.s, o); this.apply(); this.keep(); }

  // ---- time. Slowed down or stopped, this panel draws the frames instead of main.js.
  setPace(k) {
    this.pace = k; if (k === 0 && !this.undo.live) this.undo.live = swap(this.g, 'live', { get: () => false }); else if (k > 0 && this.undo.live) { this.undo.live(); this.undo.live = null; }
    this.drive(k !== 1);
  }
  drive(on) {
    const g = this.g; if (on === !!this.driver) return; if (!on) { this.driver = null; g.auto = this.auto; return; }
    this.auto = g.auto; g.auto = false; let last = performance.now();
    const turn = this.driver = (now) => { if (this.driver !== turn) return; requestAnimationFrame(turn); this.real = clamp((now - last) / 1000, 0.001, 0.05); last = now; if (!document.hidden) g.frame(Math.max(this.real * this.pace, 1e-5)); };
    requestAnimationFrame(turn);
  }

  // ---- the parts of the panel
  style() {
    if (this.sheet) return; this.sheet = el('link'); this.sheet.rel = 'stylesheet'; this.sheet.href = new URL('../../css/test.css', import.meta.url).href; document.head.append(this.sheet);
  }
  build() {
    if (this.root) return; this.style();
    const root = this.root = el('div', 'test-panel'), head = el('div', 'test-head'), x = el('button', '', 'Close'), tabs = el('div', 'keys test-tabs');
    this.body = el('div', 'test-body'); this.foot = el('p', 'test-foot'); this.cover = el('div', 'test-cover'); this.fob = el('button', 'test-fob', 'Test'); this.strip = el('div', 'test-strip');
    for (const e of [root, this.cover, this.fob, this.strip]) e.dataset.ui = ''; root.hidden = this.cover.hidden = this.fob.hidden = this.strip.hidden = true;
    x.type = this.fob.type = 'button'; x.onclick = () => this.close(); this.fob.onclick = () => this.open(); head.append(el('b', '', 'Test room'), x);
    this.tabs = TABS.map(([id, name]) => { const b = el('button', '', name); b.type = 'button'; b.onclick = () => this.attempt(() => this.show(id)); tabs.append(b); return [id, b]; });
    const reset = el('button', 'test-reset', 'Back to normal'); reset.type = 'button'; reset.onclick = () => this.attempt(() => this.normal());
    const view = el('button', 'test-reset', 'Look at everything'); view.type = 'button'; view.onclick = () => this.look();
    root.append(head, tabs, this.body, this.foot, view, reset); document.body.append(this.cover, root, this.fob, this.strip);
    // the game keeps the wheel to itself while it runs, and a clicked button must not answer the Space key later
    root.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true }); root.addEventListener('click', (e) => { if (e.detail) e.target.closest?.('button')?.blur(); });
    // dragging beside the panel turns the view
    let last = null; const c = this.cover;
    c.onpointerdown = (e) => { last = [e.clientX, e.clientY]; c.setPointerCapture?.(e.pointerId); };
    c.onpointerup = c.onpointercancel = () => { last = null; };
    c.onpointermove = (e) => { if (!last) return; const dx = (e.clientX - last[0]) * DRAG, dy = (e.clientY - last[1]) * DRAG; last = [e.clientX, e.clientY]; this.turn(dx, dy); };
    addEventListener('keydown', (e) => this.keys.add(e.code)); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
  }
  turn(dx, dy) { const c = this.fly || this.g.player; if (!c) return; c.yaw -= dx; c.pitch = clamp(c.pitch - dy, -1.35, 1.35); if (!this.g.live && !this.driver) this.redraw(); }
  redraw() { if (this.g.auto === false) this.g.frame?.(1e-5); }
  // One broken or missing system must never take the panel down with it.
  attempt(fn) {
    try { fn(); } catch (e) { console.warn('[test]', e); this.tell('That did not work. This part of the game may not be ready yet.'); }
    this.c?.sync();
  }
  tell(text) { if (this.foot) { put(this.foot, text); this.toldAt = performance.now(); } }
  hint() { if (this.foot) put(this.foot, this.fly ? 'Free camera: W A S D to fly, Space up, C down, drag to look.' : 'F1 closes. Drag beside the panel to look around.'); }
  show(tab) {
    if (!TABS.some(([id]) => id === tab)) tab = 'world'; this.s.tab = tab; this.probe.stop();
    for (const [id, b] of this.tabs) b.setAttribute('aria-pressed', id === tab ? 'true' : 'false');
    this.body.replaceChildren(); this.body.scrollTop = 0; this.c = new Controls(this.body, (fn) => this.attempt(fn));
    try { this['tab_' + tab](this.c); } catch (e) { console.warn('[test]', e); this.c.note('This part of the game is not ready yet.'); }
    this.keep();
  }
  normal() {
    const g = this.g; this.race?.stop(); this.gallery?.close(); this.land(); this.setPace(1);
    this.s = { ...NORMAL(), tab: this.s.tab }; g.world.hold = {}; this.held = false; this.apply();
    Object.assign(g.settings, PICTURE); g.saveSettings?.(); dispatchEvent(new Event('resize')); g.vitals?.heal?.(100); g.vitals?.warm?.(100); g.fullSun = true; this.keep(); this.show(this.s.tab);
    this.tell('Everything is back to normal. Things you were given stay in the bag.');
  }

  // ---- world
  now(f) { return this.s.hold[f] ?? this.g.world[f]; }
  weather(f, v) { this.s.hold[f] = v; this.apply(); if (!this.g.live) this.redraw(); this.keep(); }
  release(f) { delete this.s.hold[f]; this.g.world.hold = { ...this.s.hold }; this.apply(); this.keep(); }
  setHour(h) {
    const g = this.g, w = g.world; if (this.s.hold.hour !== undefined) this.s.hold.hour = h; else if (w.hold) delete w.hold.hour;
    w.clock = h; w.hour = h; g.fullSun = true; this.apply(); this.keep(); if (!g.live) this.redraw();
  }
  preset(p) {
    const { hour, wind, ...rest } = p, stopped = this.s.hold.hour !== undefined;
    this.s.hold = { ...rest, wind: { k: wind } }; if (stopped) this.s.hold.hour = hour; this.g.world.hold = {}; this.setHour(hour);
    this.g.world.parting = null;
  }
  tab_world(c) {
    const w = () => this.g.world;
    c.head('Time'); c.note(() => 'The clock says ' + clock(w().hour ?? 0));
    c.slide('Time of day', { min: 0, max: 23.99, get: () => this.now('hour') ?? 0, set: (v) => this.setHour(v), show: clock });
    c.check('Stop the clock', () => this.s.hold.hour !== undefined, (on) => (on ? this.weather('hour', w().hour) : this.release('hour')));
    c.head('Ready-made weather'); c.buttons(WEATHER.map(([name, p]) => [name, () => this.preset(p)]));
    c.head('Air');
    c.slide('How far you can see', { min: 10, max: 9000, log: true, get: () => this.now('vis') ?? 40, set: (v) => this.weather('vis', v), show: metres });
    c.slide('Height of the fog', { min: 150, max: 300, get: () => this.now('fogTop') ?? 212, set: (v) => this.weather('fogTop', v), show: (v) => Math.round(v * 6 + 3000) + ' m up' });
    c.slide('Wind', { min: 0, max: 1, get: () => this.s.hold.wind?.k ?? w().wind?.k ?? 0, set: (v) => this.weather('wind', { k: v }), show: (v) => grade(v, 0, 'still', 0.1, 'light', 0.35, 'strong', 0.7, 'storm') });
    c.slide('Snowfall', { min: 0, max: 1, get: () => this.now('fall') ?? 0, set: (v) => this.weather('fall', v), show: (v) => grade(v, 0, 'none', 0.03, 'a few flakes', 0.3, 'snowing', 0.7, 'heavy') });
    c.buttons([['Part the fog now', () => { this.release('vis'); w().open?.(30); this.tell('The fog is opening. It takes about ten seconds.'); if (!this.g.live) this.tell('Set speed to Normal to watch the fog open.'); }], ['Let the weather run by itself', () => { this.s.hold = {}; w().hold = {}; this.held = false; this.keep(); }]]);
  }

  // ---- places
  go(x, z, yaw, y) { this.land(); this.g.player.teleport(x, z, yaw, y); this.g.fullSun = true; this.redraw(); }
  tab_places(c) {
    const v = this.g.village;
    c.head('Places'); c.buttons(Object.entries(v.spots || {}).map(([id, p]) => [PLACES[id] || words(id), () => this.go(p.x, p.z, p.a ?? p.yaw ?? 0)]));
    c.head('Houses you can go into');
    const rooms = v.rooms || [], seen = {};
    if (!rooms.length) return void c.note('No house can be entered yet.');
    c.buttons(rooms.map((r, i) => {
      let name = r.name ? words(r.name) : 'House ' + (i + 1); seen[name] = (seen[name] || 0) + 1; if (seen[name] > 1) name += ' ' + seen[name];
      return [name, () => { const p = r.inside && typeof r.inside === 'object' && 'x' in r.inside ? r.inside : r, d = r.door || p; this.go(p.x, p.z, Math.atan2(d.x - p.x, d.z - p.z), (r.y ?? 1e4) + 0.3); }];
    }));
  }

  // ---- Guts
  tab_hero(c) {
    const g = this.g, v = () => g.vitals;
    c.head('Body');
    c.check('Cannot be hurt', () => this.s.safe, (on) => this.set({ safe: on }));
    c.check('Endless breath', () => this.s.breath, (on) => this.set({ breath: on }));
    c.slide('How wounded he is', { min: 0, max: 0.99, get: () => 1 - (v().health ?? 100) / 100, set: (k) => { v().health = this.floor = 100 * (1 - k); this.redraw(); }, show: (k) => grade(k, 0, 'unhurt', 0.05, 'scratched', 0.35, 'hurt', 0.65, 'badly hurt', 0.9, 'nearly dead') });
    c.buttons([['Heal him', () => { v().heal(100); this.floor = 100; }], ['Warm him', () => v().warm(100)]]);
    c.head('Give him'); c.buttons(GIVE.map(([id, n, name]) => [name, () => { const got = g.items.add(id, n); this.tell(got === 0 || got === false ? 'He cannot carry more of that.' : 'Given: ' + name); }]));
    c.head('Blades'); c.buttons([['Sharp', () => this.blades(1, 1)], ['Blunt', () => this.blades(0.1, 0.4)], ['Broken', () => this.blades(0, 0)]]);
    c.note('Broken means the axe breaks. The khukri never breaks, it only goes dull.');
  }
  blades(edge, wear) { const s = this.g.items.state; if (s.khukri) s.khukri.edge = edge; if (s.axe) { s.axe.edge = edge; s.axe.wear = wear; } this.tell('Done.'); }

  // ---- yetis
  ahead(dist, side = 0) { const p = this.g.player, s = Math.sin(p.yaw), c = Math.cos(p.yaw); return [p.pos.x - s * dist + c * side, p.pos.z - c * dist - s * side]; }
  spawn(kind) {
    const [x, z] = this.ahead(this.s.where === 'near' ? KINDS[kind][2] : 25, (Math.random() - 0.5) * 2), p = this.g.player.pos;
    const e = this.g.enemies.spawn(kind, x, z, { a: Math.atan2(p.x - x, p.z - z) });
    if (!e) return this.tell('Yetis are not ready yet.');
    this.mine.add(e);
    if (this.s.frozen) { e.body?.group?.position.copy(e.pos); if (e.body?.group) e.body.group.rotation.y = Math.atan2(p.x - x, p.z - z); e.body?.update?.(0.02); }
    this.tell(KINDS[kind][0] + ' is there, in front of you.'); this.redraw();
  }
  quiet() { const list = this.g.enemies?.list; if (!list) return; for (let i = list.length - 1; i >= 0; i--) { const e = list[i]; if (this.mine.has(e)) continue; e.remove?.(); if (list[i] === e) list.splice(i, 1); } }
  tab_yetis(c) {
    c.note(() => { const n = this.g.enemies?.list?.length || 0; return n === 1 ? '1 yeti is about.' : n + ' yetis are about.'; });
    c.pick('Where', [['near', 'Near'], ['far', '25 m off, in the fog']], () => this.s.where, (where) => this.set({ where }));
    c.pick('How', [[false, 'Awake'], [true, 'Frozen still']], () => this.s.frozen, (frozen) => this.set({ frozen }));
    c.head('Bring one'); c.buttons(Object.entries(KINDS).map(([id, [name, what]]) => [name + ': ' + what, () => this.spawn(id)]), 'pick');
    c.buttons([['Remove all yetis', () => { this.g.enemies.clear(); this.mine.clear(); this.redraw(); }]]);
    c.head('Infestation');
    c.check('Yetis come by themselves', () => !this.s.calm, (on) => this.set({ calm: !on }));
  }

  // ---- people
  tab_people(c) {
    const g = this.g;
    c.head('Survivors');
    c.rows(() => (g.survivors?.list || []).map((p, i) => ({
      id: p.name || i, name: p.name || 'Someone ' + (i + 1), text: words(p.state || 'here') + (p.bitten ? ', bitten' : ''),
      keys: [['Go there', () => { this.go(p.pos.x + 1.6, p.pos.z + 1.6, Math.atan2(1.6, 1.6)); }], ['Bring here', () => { const [x, z] = this.ahead(2); p.pos.set(x, g.village.deckAt(x, z, g.player.pos.y + 0.6)?.y ?? g.hf.at(x, z), z); p.body?.group?.position.copy(p.pos); this.redraw(); }], ['Make bitten', () => { if (g.survivors.bite) g.survivors.bite(p); else p.bitten = true; }]],
    })), 'Nobody is here yet.');
  }

  // ---- trees
  deadTree() {
    const p = this.g.player.pos, at = (t) => t.pos || t; let best = null, d = Infinity;
    for (const t of this.g.nature?.dead || []) { if (t.fallen || t.state === 'down' || t.down === true) continue; const q = at(t), k = Math.hypot(q.x - p.x, q.z - p.z); if (k < d) { d = k; best = t; } }
    return best && { t: best, d, x: at(best).x, z: at(best).z };
  }
  tab_trees(c) {
    c.head('Dead trees');
    c.note(() => { const n = this.deadTree(); return n ? 'The nearest dead tree is ' + metres(n.d) + ' away.' : 'No dead tree is left standing, or trees are not ready yet.'; });
    c.buttons([['Make it fall', () => { const n = this.deadTree(); if (!n) return this.tell('There is no dead tree to fell.'); const p = this.g.player.pos, l = n.d || 1; this.g.nature.fell(n.t, new THREE.Vector3(-(n.z - p.z) / l, 0, (n.x - p.x) / l)); this.tell('It is going.'); }],
      ['Take me to it', () => { const n = this.deadTree(); if (!n) return this.tell('There is no dead tree.'); this.go(n.x + 6, n.z + 6, Math.atan2(6, 6)); }]]);
  }

  // ---- camera
  takeOff() {
    const g = this.g, cam = g.cam; if (this.fly) return;
    this.style(); this.fly = g.freecam = { x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: cam.rotation.y, pitch: cam.rotation.x, fov: this.s.lens || 0 };
    this.wasLocked = g.player.locked; g.player.locked = true; this.cover.hidden = false; this.hint(); this.redraw();
  }
  land() {
    if (!this.fly) return; const g = this.g; this.fly = null; g.freecam = null; if (g.player) g.player.locked = this.wasLocked || false;
    g.cam.fov = g.settings.fov; g.cam.updateProjectionMatrix(); if (this.cover) this.cover.hidden = !this.isOpen; this.hint();
  }
  soar(dt) {
    const g = this.g, f = this.fly, k = this.keys, i = g.input; if (g.freecam !== f) g.freecam = f; g.player.locked = true;
    if (i.look && g.live) this.turn(i.look.x, i.look.y);
    const ax = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) || i.move?.x || 0, az = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0) || i.move?.z || 0;
    const up = (k.has('Space') || this.rise > 0 ? 1 : 0) - (k.has('KeyC') || this.rise < 0 ? 1 : 0), sp = this.s.speed * (k.has('ShiftLeft') ? 3 : 1) * dt;
    const s = Math.sin(f.yaw), c = Math.cos(f.yaw), cp = Math.cos(f.pitch);
    f.x += (c * ax + s * az * cp) * sp; f.z += (-s * ax + c * az * cp) * sp; f.y += (up - az * Math.sin(f.pitch)) * sp;
    f.y = Math.max(f.y, g.hf.at(f.x, f.z) + 0.3);
  }
  snap() {
    const g = this.g; g.frame(1e-5);
    g.renderer.domElement.toBlob((blob) => {
      if (!blob) return this.tell('The picture could not be taken.');
      if (this.shot) URL.revokeObjectURL(this.shot); this.shot = URL.createObjectURL(blob); if (this.s.tab === 'camera') this.show('camera'); this.tell('Picture taken. It is shown above.');
    }, 'image/png');
  }
  tab_camera(c) {
    const g = this.g;
    c.head('Free camera'); c.check('Fly the camera freely', () => !!this.fly, (on) => (on ? this.takeOff() : this.land()));
    c.note('W A S D fly, Space goes up, C goes down, Shift is faster. Drag beside the panel to look. Close the panel to see it all.');
    const row = c.buttons([['Hold to go up', () => {}], ['Hold to go down', () => {}]]);
    [...row.children].forEach((b, n) => { b.onpointerdown = () => { this.rise = n ? -1 : 1; }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => { this.rise = 0; }; });
    c.slide('Flying speed', { min: 1, max: 80, log: true, get: () => this.s.speed, set: (v) => this.set({ speed: v }), show: (v) => Math.round(v) + ' m a second' });
    c.head('View');
    c.slide('Field of view', { min: 25, max: 100, get: () => g.settings.fov, set: (v) => { g.settings.fov = Math.round(v); if (this.fly) this.fly.fov = 0; g.saveSettings?.(); g.cam.fov = g.settings.fov; g.cam.updateProjectionMatrix(); this.redraw(); }, show: (v) => Math.round(v) + ' degrees' });
    c.check('Hide the interface', () => this.s.clean, (on) => this.set({ clean: on }));
    c.pick('Speed of the world', [[1, 'Normal'], [0.5, 'Half'], [0.2, 'Slow motion'], [0, 'Stopped']], () => this.pace, (k) => this.setPace(k));
    c.head('Picture'); c.buttons([['Take a picture', () => this.snap()]]);
    if (this.shot) { const a = c.add(el('a', 'shot')), img = el('img'); a.href = this.shot; a.target = '_blank'; a.rel = 'noopener'; img.src = this.shot; img.alt = 'The picture just taken'; a.append(img, el('span', '', 'Open the picture')); }
    c.head('Viewer'); c.buttons([['Look at everything', () => this.look()]]);
  }
  async look() {
    this.race?.stop(); this.land(); this.setPace(1); this.probe.stop();
    try {
      if (!this.gallery) this.gallery = new (await import('./gallery.js')).Gallery(this.g, this);
      this.root.hidden = this.cover.hidden = true; await this.gallery.open();
    } catch (e) { console.warn('[test]', e); this.root.hidden = this.cover.hidden = false; this.tell('The viewer could not be opened.'); }
  }
  lookClosed() { if (this.isOpen) { this.root.hidden = this.cover.hidden = false; this.c?.sync(); this.redraw(); } }

  // ---- picture
  tab_picture(c) {
    const g = this.g, st = g.settings, save = () => { g.saveSettings?.(); this.redraw(); };
    c.head('Sharpness'); c.pick('Lines in the picture', [[0, 'Automatic'], [360, '360'], [540, '540'], [720, '720'], [2160, 'Full']], () => st.lines || 0, (v) => { st.lines = v; save(); dispatchEvent(new Event('resize')); });
    c.pick('Quality', [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], () => st.quality || 'auto', (v) => { st.quality = v; save(); this.tell('Press "Reload the game" for the new quality.'); });
    c.buttons([['Reload the game', () => location.reload()]]);
    c.head('Film');
    c.slide('Grain', { min: 0, max: 2, get: () => st.grain ?? 1, set: (v) => { st.grain = v; save(); }, show: (v) => Math.round(v * 100) + ' %' });
    c.slide('Brightness', { min: 0.6, max: 1.6, get: () => st.bright || 1, set: (v) => { st.bright = v; save(); }, show: (v) => Math.round(v * 100) + ' %' });
  }

  // ---- numbers
  tab_numbers(c) {
    const p = this.probe, g = this.g, graph = el('canvas', 'graph'); graph.width = 300; graph.height = 60;
    const paint = () => {
      const x = graph.getContext('2d'), n = p.gaps.length; x.clearRect(0, 0, 300, 60); x.fillStyle = '#8b9a8e';
      for (let i = 0; i < n; i++) { const v = p.gaps[(p.n + i) % n]; if (v) x.fillRect(i * 2, 60 - Math.min(60, v * 1.2), 2, Math.min(60, v * 1.2)); }
      x.fillStyle = '#c9a15a'; x.fillRect(0, 40, 300, 1);
    };
    p.start(); c.head('Right now');
    c.note(() => (p.mean ? 'Frames per second: ' + Math.round(1000 / p.mean) : 'Measuring...'));
    c.note(() => 'Milliseconds a frame: ' + p.mean.toFixed(1) + ' (game code ' + p.cpu.toFixed(1) + (p.gpu ? ', graphics card ' + p.gpu.toFixed(1) : '') + ')');
    c.note(() => 'Draw calls: ' + p.calls + '     Triangles: ' + p.tris.toLocaleString('en'));
    c.note(() => { const q = g.player.pos; return 'Position: x ' + q.x.toFixed(1) + ', z ' + q.z.toFixed(1) + ', height ' + Math.round(q.y * 6 + 3000) + ' m'; });
    c.add(graph); c.watch(paint); c.note('Lower bars are better. The line is 60 frames a second.');
    c.head('Speed test'); c.buttons([['Start the 20 second test', () => this.speedTest()]]);
    c.note(() => this.result || 'Guts turns all the way round while the frames are counted.');
  }
  speedTest() {
    const g = this.g; if (this.race) return; this.land(); this.setPace(1); if (g.mode !== 'play') g.setMode('play'); this.close();
    const times = [], stop = el('button', '', 'Stop'), label = el('span'); let t = 0, last = performance.now();
    stop.type = 'button'; this.strip.replaceChildren(label, stop); this.strip.hidden = false;
    const race = this.race = { stop: () => { if (this.race !== race) return; this.race = null; this.strip.hidden = true; this.probe.stop(); } };
    stop.onclick = () => race.stop();
    this.probe.start(() => {
      const now = performance.now(), dt = (now - last) / 1000; last = now; if (dt > 1) return; t += dt; times.push(dt * 1000); g.player.yaw += dt * Math.PI / 10;
      put(label, 'Speed test: ' + Math.max(0, Math.ceil(20 - t)) + ' seconds left');
      if (t < 20) return;
      const sorted = times.sort((a, b) => a - b), mean = sorted.reduce((a, b) => a + b, 0) / sorted.length, fps = 1000 / mean, low = 1000 / sorted[Math.floor(sorted.length * 0.99)];
      this.result = grade(fps, 0, 'Too slow to enjoy. Choose Low quality under Picture.', 25, 'Playable but choppy. Try a lower quality.', 40, 'Fine, a little uneven at times.', 55, 'Smooth.') + ' Average ' + Math.round(fps) + ' frames a second, worst moments ' + Math.round(low) + '.';
      // not from inside the frame that is being drawn
      setTimeout(() => { race.stop(); this.open('numbers'); });
    });
  }
}
