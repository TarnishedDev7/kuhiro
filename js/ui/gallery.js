// "Look at everything": every person, weapon, prop and texture on a plain grey stage, drawn by the game's renderer while the world stands still.
import * as THREE from 'three';
import { clamp } from '../core/util.js';
import { G, soft } from '../core/shared.js';
import { Controls, el, put, words, swap } from './testpanel.js';

const MOVES = ['idle', 'idle_look', 'walk', 'run', 'back', 'strafe', 'ready_idle', 'ready_walk', 'strike_1', 'strike_2', 'heavy', 'finish', 'bow_draw', 'bow_hold', 'bow_release', 'xbow_aim', 'xbow_fire', 'xbow_reload', 'hit_front', 'hit_back', 'fall_back', 'fall_front', 'get_up', 'die_back', 'die_front', 'kneel', 'sharpen', 'pickup', 'drink', 'bandage', 'push', 'cower', 'wave', 'sit', 'crouch_walk', 'carry'];
const INFECTED = ['idle', 'idle_look', 'walk', 'run', 'shamble', 'sweep', 'knock', 'twitch', 'lunge', 'grab', 'swipe', 'scream', 'feed', 'crawl', 'hit_front', 'hit_back', 'fall_back', 'fall_front', 'get_up', 'die_back', 'die_front'];
const PEOPLE = { guts: 'Guts', villager: 'Villager', turning: 'Turning', turned: 'Turned', old: 'Old one' };
const PACE = { walk: [2, 0], run: [5, 0], back: [-1.6, 0], strafe: [0, 1.6], crouch_walk: [1.2, 0], ready_walk: [1.6, 0], shamble: [1, 0] };
// half of a standing figure, feet to crown, in parts of its height
const HALF = [[0.04, 0], [0.11, 0], [0.085, 0.27], [0.08, 0.47], [0.11, 0.5], [0.15, 0.47], [0.13, 0.8], [0.05, 0.835], [0.04, 0.86], [0.065, 0.9], [0.06, 0.97], [0, 1]];

function outline(height, color) {
  const pts = [...HALF, ...HALF.slice(0, -1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => new THREE.Vector3(x * height, y * height, 0));
  return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, fog: false }));
}

export class Gallery {
  constructor(game, panel) {
    this.g = game; this.panel = panel; this.isOpen = false; this.yaw = 0.6; this.pitch = 0.15; this.zoom = 1; this.night = false; this.ruler = true; this.i = 0; this.cat = 0; this.turnOf = 0;
    const scene = this.scene = new THREE.Scene(); scene.background = new THREE.Color(0x4a4d4e); this.cam = new THREE.PerspectiveCamera(35, 1, 0.02, 400);
    this.sky = new THREE.HemisphereLight(0xd8dee2, 0x5a5248, 2.2); this.sun = new THREE.DirectionalLight(0xfff2e0, 1.6); this.sun.position.set(3, 5, 4); this.lamp = new THREE.PointLight(0xffa850, 0, 30, 1.6);
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5c5f5d, fog: false })); this.floor.position.y = -0.003;
    this.person = outline(1.75, 0xdfe3e6); this.hero = outline(2.15, 0xd0a050); this.holder = new THREE.Group();
    scene.add(this.sky, this.sun, this.lamp, this.floor, this.person, this.hero, this.holder);
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.white.needsUpdate = true;
    this.center = new THREE.Vector3(); this.radius = 1;
  }

  async open() {
    if (this.isOpen) return; this.isOpen = true; const g = this.g;
    if (!this.list) { try { this.list = await (await fetch('assets/list.json')).json(); } catch { this.list = {}; } }
    if (!this.isOpen) return;
    this.cats = this.gather(); if (!this.cats.length) { this.isOpen = false; throw new Error('nothing to show'); }
    this.build(); document.body.append(this.root); document.body.classList.add('test-gallery-on'); g.input.unlock?.();
    // the world stands still and its picture is replaced by the stage
    const a = swap(g, 'live', { get: () => false }), b = swap(g.picture, 'render', { value: () => this.render() }); this.restore = () => { b(); a(); };
    this.cat = Math.min(this.cat, this.cats.length - 1); this.last = performance.now(); await this.show(this.cat, this.i); g.auto === false && g.frame(1e-5);
  }
  close() {
    if (!this.isOpen) return; this.isOpen = false; this.turnOf++; this.drop(); this.root?.remove(); document.body.classList.remove('test-gallery-on');
    this.restore?.(); this.restore = null; this.panel.lookClosed();
    if (this.g.mode === 'play' && !this.panel.isOpen) this.g.input.lock?.();
  }

  // whatever is not there yet is simply left out
  gather() {
    const g = this.g, L = this.list, cats = [];
    const add = (name, items) => { if (items.length) cats.push({ name, items }); };
    add('People and yetis', (g.bodies?.kinds || []).map((k) => ({ type: 'body', id: k, name: PEOPLE[k] || words(k) })));
    add('Weapons and things', (g.weapons?.ids || []).map((k) => ({ type: 'weapon', id: k, name: words(k) })));
    for (const group of ['Props', 'Trees', 'Rocks']) add(group, (L.models || []).filter((m) => m.group === group).map((m) => ({ type: 'model', id: m.name, name: words(m.name), source: m.source })));
    add('Textures', (L.textures || []).map((t) => ({ type: 'tex', id: t.name, name: t.name, t })));
    return cats;
  }

  build() {
    if (this.root) return this.tabs();
    const root = this.root = el('div', 'test-gallery'), stage = this.stage = el('div', 'test-stage'), side = el('div', 'test-side'), head = el('div', 'test-head'), x = el('button', '', 'Back');
    stage.dataset.ui = side.dataset.ui = ''; this.side = side; this.legend = el('div', 'test-legend'); x.type = 'button'; x.onclick = () => this.close(); head.append(el('b', '', 'Look at everything'), x);
    this.catBox = el('div', 'keys test-tabs'); const nav = el('div', 'keys test-tabs'); this.sel = el('select');
    const prev = el('button', '', 'Previous'), next = el('button', '', 'Next'); prev.type = next.type = 'button'; prev.onclick = () => this.step(-1); next.onclick = () => this.step(1); this.sel.onchange = () => this.show(this.cat, Number(this.sel.value)); nav.append(prev, next, this.sel);
    this.body = el('div', 'test-body'); side.append(head, this.catBox, nav, this.body); root.append(stage, this.legend, side); this.tabs();
    side.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    const touch = new Map(); let gap = 0;
    stage.onpointerdown = (e) => { touch.set(e.pointerId, [e.clientX, e.clientY]); stage.setPointerCapture?.(e.pointerId); gap = 0; };
    stage.onpointerup = stage.onpointercancel = (e) => { touch.delete(e.pointerId); gap = 0; };
    stage.onpointermove = (e) => {
      const was = touch.get(e.pointerId); if (!was) return; const now = [e.clientX, e.clientY]; touch.set(e.pointerId, now);
      if (touch.size === 1) { this.yaw -= (now[0] - was[0]) * 0.008; this.pitch = clamp(this.pitch + (now[1] - was[1]) * 0.006, -0.6, 1.4); }
      else { const [p, q] = [...touch.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (gap && d) this.zoom = clamp(this.zoom * gap / d, 0.2, 4); gap = d; }
      this.still();
    };
    stage.addEventListener('wheel', (e) => { e.stopPropagation(); this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.001), 0.2, 4); this.still(); }, { passive: true });
  }
  tabs() {
    this.catBox.replaceChildren(); this.catButtons = this.cats.map((c, n) => { const b = el('button', '', c.name); b.type = 'button'; b.onclick = () => this.show(n, 0); this.catBox.append(b); return b; });
  }
  still() { if (this.g.auto === false) this.g.frame(1e-5); }
  step(d) { const n = this.cats[this.cat].items.length; this.show(this.cat, (this.i + d + n) % n); }

  drop() {
    this.body3d?.remove?.(); this.body3d = null; this.weapon = null;
    for (const f of this.trash || []) f(); this.trash = []; this.holder.clear();
  }
  async show(cat, i) {
    const turn = ++this.turnOf; this.drop(); this.cat = cat; const items = this.cats[cat].items; this.i = clamp(i, 0, items.length - 1); const it = items[this.i];
    this.catButtons.forEach((b, n) => b.setAttribute('aria-pressed', n === cat ? 'true' : 'false'));
    this.sel.replaceChildren(...items.map((x, n) => { const o = el('option', '', x.name); o.value = n; return o; })); this.sel.value = this.i;
    this.body.replaceChildren(); const c = new Controls(this.body, (fn) => { try { fn(); } catch (e) { console.warn('[viewer]', e); } this.c.sync(); this.still(); }); this.c = c;
    this.info = c.note(''); this.more = c.note(''); this.flat = it.type === 'tex'; this.tris = 0; this.triCount = '';
    let obj = null;
    try {
      if (it.type === 'body') obj = this.person3d(it, c); else if (it.type === 'weapon') obj = this.weapon3d(it, c); else if (it.type === 'model') obj = await this.model3d(it, c, turn); else obj = await this.sheet3d(it, turn);
    } catch (e) { console.warn('[viewer]', e); }
    if (turn !== this.turnOf) return;
    if (!obj) put(this.info, it.name + ': not ready yet.'); else { this.holder.add(obj); this.frame(obj); put(this.info, it.name + (this.flat ? '' : ': ' + this.count(obj).toLocaleString('en') + ' triangles')); }
    if (!this.flat) {
      c.head('Stage');
      c.pick('Light', [[false, 'Daylight'], [true, 'Lantern']], () => this.night, (v) => { this.night = v; });
      c.check('Show outlines for size', () => this.ruler, (v) => { this.ruler = v; });
    }
    put(this.legend, this.flat ? 'Drag to move, wheel or pinch to zoom.' : 'White outline: a person of 1.75 m. Amber: Guts, 2.15 m. Drag to turn, wheel or pinch to zoom.');
    this.yaw = this.flat ? 0 : 0.6; this.pitch = this.flat ? 0 : 0.15; this.zoom = 1; this.still();
  }
  person3d(it, c) {
    const b = this.body3d = this.g.bodies.make(it.id); b.group.position.set(0, 0, 0); b.group.rotation.set(0, 0, 0); b.group.visible = true; b.lod?.(0); this.pace = [0, 0]; b.update?.(0.02);
    c.head('Moves');
    c.buttons((it.id === 'guts' || it.id === 'villager' ? MOVES : INFECTED).map((name) => [words(name), () => {
      b.stop?.(0.15); this.pace = PACE[name] || [0, 0]; this.move = name;
      const len = PACE[name] || name === 'idle' ? 1 : b.play(name, {});
      put(this.more, len ? 'Playing: ' + words(name) : 'This one has no move called ' + words(name) + '.');
    }]), 'pick');
    return b.group;
  }
  weapon3d(it, c) {
    const m = this.weapon = this.g.weapons.make(it.id), k = { edge: 1, wear: 1 };
    const slider = (label, key, fn) => c.slide(label, { min: 0, max: 1, get: () => k[key], set: (v) => { k[key] = v; m[fn](v); }, show: (v) => Math.round(v * 100) + ' %' });
    const can = (fn, ...ids) => m[fn] && ids.includes(it.id); k.draw = 0;
    if (can('setEdge', 'khukri', 'axe')) slider('Sharpness', 'edge', 'setEdge'); if (can('setWear', 'axe')) slider('Soundness', 'wear', 'setWear'); if (can('setDraw', 'bow')) slider('How far it is drawn', 'draw', 'setDraw');
    if (can('setLit', 'lantern')) c.check('Lit', () => !!k.lit, (v) => { k.lit = v; m.setLit(v); });
    if (can('setShot', 'crossbow', 'autobow')) c.check('Already shot', () => !!k.shot, (v) => { k.shot = v; m.setShot(v); });
    const wrap = new THREE.Group(); wrap.add(m); m.updateMatrixWorld?.(true); m.position.y -= new THREE.Box3().setFromObject(wrap).min.y; return wrap;
  }
  async model3d(it, c, turn) {
    // some model kits come without their picture inside: it lies with the textures under the same name
    const own = (this.list.textures || []).some((t) => t.name === it.id), assets = this.g.assets;
    const g = await assets.prop(it.id, own ? { material: soft({ map: assets.tex(it.id, { clamp: true }), side: THREE.DoubleSide }, { key: 'viewer-kit' }) } : {}); if (turn !== this.turnOf) return null;
    const parts = [...g.children]; this.trash.push(() => parts.forEach((p) => p.geometry.dispose()));
    const wrap = new THREE.Group(), lay = (one) => { g.clear(); g.add(...(one < 0 ? parts : [parts[one]])); g.position.set(0, 0, 0); wrap.add(g); wrap.position.set(0, 0, 0); g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(g), m = b.getCenter(new THREE.Vector3()); g.position.set(-m.x, -b.min.y, -m.z); };
    let one = -1; lay(one);
    put(this.more, 'From: ' + (it.source || 'unknown'));
    if (parts.length > 1) {
      c.head('Pieces');
      c.pick('', [[-1, 'All'], ...parts.map((p, n) => [n, words(p.name || 'piece ' + (n + 1))])], () => one, (n) => { one = n; lay(n); this.frame(wrap); put(this.info, it.name + ': ' + this.count(wrap).toLocaleString('en') + ' triangles'); });
    }
    return wrap;
  }
  async sheet3d(it, turn) {
    const t = it.t, map = await new THREE.TextureLoader().loadAsync('assets/' + t.file);
    if (turn !== this.turnOf) { map.dispose(); return null; }
    map.colorSpace = THREE.SRGBColorSpace; const k = 2 / Math.max(map.image.width, map.image.height);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(map.image.width * k, map.image.height * k), new THREE.MeshBasicMaterial({ map, transparent: true, fog: false, side: THREE.DoubleSide })); m.position.y = map.image.height * k / 2;
    this.trash.push(() => { map.dispose(); m.geometry.dispose(); m.material.dispose(); });
    put(this.more, map.image.width + ' by ' + map.image.height + ' dots, ' + t.kb + ' KB. From: ' + t.source); return m;
  }
  count(o) {
    let n = 0; o.traverseVisible((m) => { if (m.isMesh) n += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); }); return Math.round(n);
  }
  frame(o) {
    o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) return;
    this.left = b.min.x;
    // keep the outlines in the picture, unless the thing is so small that they would push it out of sight
    if (this.ruler && !this.flat && b.max.y - b.min.y > 0.6) { b.min.x -= 1.6; b.max.y = Math.max(b.max.y, 2.15); }
    b.getCenter(this.center); this.radius = Math.max(0.12, b.getSize(new THREE.Vector3()).length() / 2);
    this.floor.scale.setScalar(Math.max(1.5, this.radius * 1.6));
  }

  render() {
    const g = this.g, r = g.renderer, now = performance.now(), dt = clamp((now - this.last) / 1000, 0.001, 0.05); this.last = now;
    const body = this.body3d; if (body) { body.move?.(this.pace[0], this.pace[1], { ready: this.move === 'ready_walk', crouch: this.move === 'crouch_walk' }); body.update?.(dt); }
    const w = innerWidth, h = innerHeight, cam = this.cam, narrow = w <= 700, fw = narrow ? w : w - 350, fh = narrow ? h * 0.42 : h;
    // the stage is centred in the part of the screen the side bar leaves free
    cam.aspect = w / h; cam.setViewOffset(w, h, (w - fw) / 2, (h - fh) / 2, w, h);
    const half = Math.tan(cam.fov * Math.PI / 360) * Math.min(fh / h, (fw / h)), d = this.radius * 1.15 / Math.sin(Math.atan(half)) * this.zoom, cp = Math.cos(this.pitch);
    cam.position.set(Math.sin(this.yaw) * cp * d, Math.sin(this.pitch) * d, Math.cos(this.yaw) * cp * d).add(this.center); cam.lookAt(this.center);
    const flat = this.flat, night = this.night && !flat;
    this.scene.background.setHex(night ? 0x08090b : 0x4a4d4e); this.sky.intensity = night ? 0.18 : 2.2; this.sun.intensity = night ? 0 : 1.6; this.lamp.intensity = night ? 3 * Math.max(1, this.radius * this.radius) : 0;
    this.lamp.position.set(this.radius * 0.9, this.center.y + this.radius * 0.4, this.radius * 1.1);
    this.floor.visible = !flat; this.person.visible = this.hero.visible = this.ruler && !flat;
    const x = (this.left ?? 0) - 0.45; this.person.position.set(x, 0, 0); this.hero.position.set(x - 0.75, 0, 0);
    // the game's materials carry its fog, mountain shadow and snow: switch those off for this one drawing
    const fog = G.uFog.value, ext = fog.x, haze = fog.w, hurt = G.uHurt.value.x, room = G.uRoomS.value.w, snow = G.uSnow.value, map = G.uSunMap.value;
    fog.x = fog.w = 0; G.uHurt.value.x = 0; G.uRoomS.value.w = 0; G.uSnow.value = 0; G.uSunMap.value = this.white;
    r.info.reset(); r.setRenderTarget(null); r.clear(); r.render(this.scene, cam);
    fog.x = ext; fog.w = haze; G.uHurt.value.x = hurt; G.uRoomS.value.w = room; G.uSnow.value = snow; G.uSunMap.value = map;
  }
}
