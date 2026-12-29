// Birds. Choughs sit on roofs and walls and burst into the air when anything comes near, so a flock going up
// in the fog tells you that something is moving over there. Vultures circle far out above the clouds and give
// the mountains their size.
import * as THREE from 'three';
import { soft } from '../core/shared.js';
import { rng, clamp, damp, angDiff, TAU } from '../core/util.js';

const FLOCKS = [9, 7, 11], VULTURES = 4;
const ALARM = { crouch: 4, walk: 8, run: 14, yeti: 6 }; // how close things may come before a flock goes up
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ plumage: every feather drawn by itself, with shaft and barbs
const SIZE = 512, ROW = 170; // row 0 chough wing, row 1 vulture wing, row 2 tails, body streaks and a pale patch for beak and legs
function plumage() {
  const cv = document.createElement('canvas'); cv.width = cv.height = SIZE; const g = cv.getContext('2d'), r = rng(77);
  const tone = (c, k) => `rgb(${c.map((v) => clamp(Math.round(v * k), 0, 255)).join(',')})`;
  const feather = (x, y, a, len, wid, c) => {
    const k = 0.8 + r() * 0.4; g.save(); g.translate(x, y); g.rotate(a);
    g.beginPath(); g.moveTo(0, -wid * 0.2); g.quadraticCurveTo(len * 0.55, -wid * 0.62, len * 0.94, -wid * 0.24); g.quadraticCurveTo(len * 1.03, 0, len * 0.93, wid * 0.24); g.quadraticCurveTo(len * 0.5, wid * 0.6, 0, wid * 0.24); g.closePath(); g.fillStyle = tone(c, k); g.fill(); g.clip();
    g.lineWidth = 0.8; for (let i = 0; i < len; i += 1.7) for (const s of [-1, 1]) { g.strokeStyle = tone(c, k * (0.62 + r() * 0.8)); g.globalAlpha = 0.55; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + wid * 0.6, s * wid * 0.62); g.stroke(); }
    g.globalAlpha = 0.8; g.strokeStyle = tone(c, k * 1.75); g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.93, 0); g.stroke();
    g.strokeStyle = tone(c, k * 0.4); g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, wid * 0.24); g.quadraticCurveTo(len * 0.5, wid * 0.6, len * 0.93, wid * 0.24); g.stroke(); g.restore();
  };
  const wing = (top, dark, light, fingers) => {
    const wrist = SIZE * 0.37, lead = top + 26;
    for (let i = 13; i >= 0; i--) feather(wrist - (i / 13) * (wrist - 4), lead + 26, Math.PI / 2 - 0.1 - r() * 0.1, 104 + r() * 10 - i * 1.6, 25, dark);
    for (let i = 9; i >= 0; i--) { const t = i / 9; feather(wrist + 6 + (1 - t) * 14, lead + 8 + t * 16, 0.03 + t ** 1.1 * 1.34, (fingers ? 300 : 306) * (1 - t * 0.6) - (fingers ? i % 2 : 0) * 8, fingers ? 17 : 25, dark); }
    for (let row = 0; row < 4; row++) for (let i = 0; i < 16 - row; i++) feather(6 + i * 13 + r() * 5, lead + 34 - row * 11 + r() * 3, 1.25 + r() * 0.25 - i * 0.02, 34 - row * 5, 14, light);
    for (let i = 0; i < 12; i++) feather(wrist + i * 11, lead + 4 + i * 1.6, 0.5 + r() * 0.2, 44 - i * 2, 13, light);
  };
  wing(0, [30, 31, 36], [24, 25, 30], false); wing(ROW, [46, 38, 32], [128, 108, 86], true);
  for (const [x, c, n] of [[62, [28, 29, 34], 9], [190, [48, 40, 34], 9]]) for (let i = 0; i < n; i++) { const t = (Math.abs(i - (n - 1) / 2) / ((n - 1) / 2)); feather(x + (i - (n - 1) / 2) * 5, 346, Math.PI / 2 - (i - (n - 1) / 2) * 0.075, 150 - t * 16, 21, c); }
  for (const [x, c] of [[260, [27, 28, 33]], [360, [122, 102, 82]]]) { g.fillStyle = tone(c, 0.7); g.fillRect(x - 2, 341, 98, 171); for (let i = 0; i < 260; i++) feather(x + r() * 92, 346 + r() * 150, Math.PI / 2 + (r() - 0.5) * 0.5, 15 + r() * 14, 8, c); } // body
  g.fillStyle = '#cfcac0'; g.fillRect(464, 344, 48, 168); for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(60,50,40,${r() * 0.25})`; g.fillRect(464 + r() * 48, 344 + r() * 168, 1 + r() * 5, 1); }
  const im = g.getImageData(0, 0, SIZE, SIZE), d = im.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 10) { d[i] = d[i + 1] = d[i + 2] = 34; } // no pale rims when shrunk
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), SIZE, SIZE, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// ------------------------------------------------------------------ shapes. A bird faces +z; |x| beyond the shoulder is wing and bends in the shader
class Shape {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.w = []; this.i = []; }
  v(p, n, u, v, c = [1, 1, 1], w = 0) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(u / SIZE, v / SIZE); this.c.push(...c); this.w.push(w); return this.w.length - 1; }
  loft(rings, sides, uv, c) { // rings: [z, y, radius]
    const base = this.w.length; rings.forEach(([z, y, r], k) => { for (let s = 0; s <= sides; s++) { const a = (s / sides) * TAU, n = V(Math.sin(a), Math.cos(a), 0); this.v(V(n.x * r, y + n.y * r, z), n, uv[0] + (s / sides) * uv[2], uv[1] + (k / (rings.length - 1)) * uv[3], c); } });
    for (let k = 0; k < rings.length - 1; k++) for (let s = 0; s < sides; s++) { const a = base + k * (sides + 1) + s, b = a + sides + 1; this.i.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  quad(a, b, c, d, n, uv, wing = 0) { const q = [this.v(a, n, uv[0], uv[1], undefined, wing), this.v(b, n, uv[2], uv[1], undefined, wing), this.v(c, n, uv[2], uv[3], undefined, wing), this.v(d, n, uv[0], uv[3], undefined, wing)]; this.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
  build() { const g = new THREE.InstancedBufferGeometry(), f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n); g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.u, 2)); g.setAttribute('color', f(this.c, 3)); g.setAttribute('aWing', f(this.w, 1)); g.setIndex(this.i); return g; }
}
const UP = V(0, 1, 0), YELLOW = [0.95, 0.66, 0.16], RED = [0.46, 0.17, 0.11], GREY = [0.5, 0.48, 0.44];
const WING = { chough: { root: 0.03, arm: 0.15, span: 0.42, chord: 0.2, z: 0.075 }, vulture: { root: 0.1, arm: 0.55, span: 1.36, chord: 0.66, z: 0.26 } };

function flying(kind) {
  const s = new Shape(), big = kind === 'vulture', k = big ? 2.5 : 1, w = WING[kind];
  s.loft([[-0.15, 0.004, 0.016], [-0.08, 0, 0.042], [0.02, -0.004, 0.054], [0.1, 0.004, 0.04], [0.145, 0.018, big ? 0.02 : 0.031], [0.185, 0.02, 0.021], [0.2, 0.017, 0.006]].map((q) => q.map((v) => v * k)), 6, [big ? 364 : 264, 342, 84, 150]);
  s.loft([[0.19 * k, 0.018 * k, 0.011 * k], [0.24 * k, 0.008 * k, 0.001]], 4, [470, 350, 30, 40], big ? GREY : YELLOW);
  const tz = -0.1 * k, tl = (big ? 0.12 : 0.17) * k, tw = (big ? 0.11 : 0.075) * k, u = big ? 190 : 62; s.quad(V(-tw, 0, tz), V(tw, 0, tz), V(tw, 0.004, tz - tl), V(-tw, 0.004, tz - tl), UP, [u - 58, 344, u + 58, 508]);
  const xs = [w.root, w.arm, (w.arm + w.span) / 2, w.span], v0 = big ? ROW + 4 : 4;
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) { const a = xs[i], b = xs[i + 1], ua = ((a - w.root) / (w.span - w.root)) * 508 + 2, ub = ((b - w.root) / (w.span - w.root)) * 508 + 2; s.quad(V(side * a, 0.012 * k, w.z), V(side * b, 0.012 * k, w.z), V(side * b, 0.012 * k, w.z - w.chord), V(side * a, 0.012 * k, w.z - w.chord), UP, [ua, v0, ub, v0 + ROW - 14], 1); }
  return s.build();
}
function perched() {
  const s = new Shape(), y = 0.105;
  s.loft([[-0.12, y - 0.028, 0.014], [-0.07, y - 0.012, 0.038], [0, y + 0.004, 0.052], [0.06, y + 0.03, 0.041], [0.092, y + 0.058, 0.032], [0.125, y + 0.064, 0.022], [0.14, y + 0.06, 0.006]], 6, [264, 342, 84, 150]);
  s.loft([[0.133, y + 0.062, 0.01], [0.176, y + 0.05, 0.001]], 4, [470, 350, 30, 40], YELLOW);
  for (const q of [-1, 1]) { // folded wings, tips crossing over the tail; then the legs
    s.quad(V(q * 0.01, y + 0.056, 0.045), V(q * 0.057, y + 0.01, 0.05), V(q * 0.03, y - 0.052, -0.2), V(q * -0.006, y - 0.03, -0.215), V(q * 0.6, 0.8, 0), [60, 10, 230, 150]);
    for (const [ax, az] of [[0.0028, 0], [-0.0014, 0.0028]]) s.quad(V(q * 0.022 - ax, y - 0.03, 0.004 - az), V(q * 0.022 + ax, y - 0.03, 0.004 + az), V(q * 0.024 + ax, 0, 0.02 + az), V(q * 0.024 - ax, 0, 0.02 - az), V(0, 0, 1), [470, 420, 480, 440]);
  }
  s.quad(V(-0.022, y - 0.026, -0.1), V(0.022, y - 0.026, -0.1), V(0.03, y - 0.075, -0.235), V(-0.03, y - 0.075, -0.235), UP, [36, 350, 88, 500]);
  const g = s.build(), c = g.attributes.color, u = g.attributes.uv; for (let i = 0; i < c.count; i++) if (u.getX(i) > 0.9 && u.getY(i) > 0.8) c.setXYZ(i, ...RED); return g;
}

// ------------------------------------------------------------------ one instanced mesh per shape
class Crowd {
  constructor(scene, geo, map, n, wing) {
    this.n = 0; this.max = n; this.fly = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aFly', this.fly); // flap phase, flap size, lift, -
    const w = wing || { root: 9, arm: 9 }, mat = soft({ map, vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide }, {
      key: 'bird' + (wing ? wing.span : 0), vpars: 'attribute vec4 aFly; attribute float aWing;\n',
      vert: [['#include <begin_vertex>', `vec3 transformed = vec3(position);
if (aWing > .5) { float s = sign(position.x), w = abs(position.x) - ${w.root.toFixed(3)}, L = ${(w.arm - w.root).toFixed(3)}, a = aFly.z + aFly.y * sin(aFly.x), b = a * .55 - .06 + aFly.y * .95 * sin(aFly.x - 1.);
  float i = min(w, L), o = max(w - L, 0.); transformed.x = s * (${w.root.toFixed(3)} + cos(a) * i + cos(b) * o); transformed.y += sin(a) * i + sin(b) * o; transformed.z -= o * o * ${(0.35 / (w.span || 1)).toFixed(3)}; }`]],
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, n); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.count = 0; scene.add(this.mesh);
  }
  start() { this.n = 0; }
  add(pos, yaw, pitch, roll, size, phase = 0, amp = 0, lift = 0) { if (this.n >= this.max) return; E.set(-pitch, yaw, roll, 'YXZ'); M.compose(pos, QT.setFromEuler(E), S3.setScalar(size)); this.mesh.setMatrixAt(this.n, M); this.fly.setXYZW(this.n, phase, amp, lift, 0); this.n++; }
  done() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.mesh.instanceMatrix.needsUpdate = true; this.fly.needsUpdate = true; } }
}
const M = new THREE.Matrix4(), QT = new THREE.Quaternion(), E = new THREE.Euler(), S3 = V(), A = V(), B = V();

// ------------------------------------------------------------------
export class Birds {
  constructor(game) {
    this.g = game; const map = plumage(), n = FLOCKS.reduce((a, b) => a + b, 0);
    this.sitting = new Crowd(game.scene, perched(), map, n, null); this.air = new Crowd(game.scene, flying('chough'), map, n, WING.chough); this.far = new Crowd(game.scene, flying('vulture'), map, VULTURES, WING.vulture);
    this.flocks = []; this.perches = []; this.vultures = []; this.t = 0;
  }

  init() {
    const g = this.g; this.findPerches();
    g.on('noise', (e) => { if ((e.r || 0) >= 45) this.startle(e.x, e.z, Math.min(e.r * 0.6, 60)); });
    g.on('tree', (e) => { if (e.type === 'fall') this.startle(e.x, e.z, 90); });
    const v = g.village.spots.view || { x: -720, z: 690 }, y = g.hf.at(v.x, v.z), r = rng(9);
    for (let i = 0; i < VULTURES; i++) this.vultures.push({ x: v.x + 70 + r() * 80, z: v.z - 40 + r() * 130, y: y + 2 + r() * 34, R: 38 + r() * 46, a: r() * TAU, dir: i % 3 ? 1 : -1, size: 0.9 + r() * 0.25, flap: r() * 20, phase: 0 });
    this.load();
  }

  // Looks for places to sit by dropping a line onto roofs, walls and fields. Done once while loading.
  findPerches() {
    const g = this.g, solid = [], ray = new THREE.Raycaster(), r = rng(31), hit = []; let list = [];
    g.scene.updateMatrixWorld(true); const land = g.terrain.mesh; land.traverse((m) => { m.userData.land = true; });
    g.scene.traverse((m) => { if (m.isMesh && !m.isInstancedMesh && !m.isSkinnedMesh && !m.userData.land && m.castShadow && m.visible) solid.push(m); });
    const stone = g.village.outer, was = []; // the village shows its fine or its coarse pieces by distance: look at all the fine ones while searching
    if (stone?.getVisibleAt) { for (const q of g.village.things) for (const [ids, on] of [[q.near, true], [q.far, false]]) for (const id of ids) { was.push([id, stone.getVisibleAt(id)]); stone.setVisibleAt(id, on); } solid.push(stone); }
    const drop = (x, z, walls) => { const y = g.hf.at(x, z); hit.length = 0; ray.set(A.set(x, y + 16, z), B.set(0, -1, 0)); ray.far = 18; ray.intersectObjects(solid, false, hit); const h = hit[0]; if (h && h.point.y > y + 0.35) return h.face && Math.abs(h.face.normal.y) > 0.55 ? h.point.clone() : null; return walls ? null : V(x, y, z); };
    const L = g.village.layout || g.village.data, c = g.village.centre, R = g.village.r || 60;
    const lines = []; // [x0, z0, x1, z1, only on something solid]
    for (const h of L?.houses || []) if (h.kind !== 'ruin') { const k = h.w * 0.42; lines.push([h.x - Math.cos(h.a) * k, h.z + Math.sin(h.a) * k, h.x + Math.cos(h.a) * k, h.z - Math.sin(h.a) * k, true]); }
    const roofs = lines.length;
    for (const w of L?.walls || []) for (let i = 0; i + 1 < w.pts.length; i += 3) lines.push([w.pts[i][0], w.pts[i][1], w.pts[i + 1][0], w.pts[i + 1][1], true]);
    while (lines.length < 16) { const a = r() * TAU, d = 10 + r() * R, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; lines.push([x - 3, z, x + 3, z + 2, false]); }
    const mix = (q) => q.map((l) => [r(), l]).sort((a, b) => a[0] - b[0]).map((l) => l[1]), pick = [...mix(lines.slice(0, roofs)).slice(0, 14), ...mix(lines.slice(roofs)).slice(0, 14)]; // half of them on roofs, half on walls
    for (const [x0, z0, x1, z1, walls] of pick) {
      const spots = []; for (let i = 0; i < 9 && spots.length < 7; i++) { const t = (i + r() * 0.8) / 9, p = drop(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, walls); if (p) spots.push({ p, ground: false }); }
      if (spots.length < 3) continue;
      const m = spots[0].p; for (let i = 0; i < 6; i++) { const a = r() * TAU, d = 1.5 + r() * 4.5, p = drop(m.x + Math.cos(a) * d, m.z + Math.sin(a) * d, false); if (p && p.y < g.hf.at(p.x, p.z) + 0.3 && !g.village.roomAt?.(p.x, p.z, p.y + 0.2)) spots.push({ p, ground: true }); }
      list.push({ x: m.x, z: m.z, spots });
    }
    for (const [id, on] of was) stone.setVisibleAt(id, on); this.perches = list;
  }

  load() {
    const r = rng(5), s = this.g.village.spots.start || { x: 0, z: 0 }; this.flocks = FLOCKS.map((n) => ({ birds: Array.from({ length: n }, () => ({ p: V(), v: V(), yaw: r() * TAU, pitch: 0, roll: 0, phase: r() * TAU, amp: 0, size: 1.02 + r() * 0.16, sit: true, spot: null, turn: r() * 3, want: r() * TAU, glide: r() * 2, seed: r() * 50 })), state: 'sit', t: 0, at: null, c: V(), a: r() * TAU }));
    const near = [...this.perches].sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z)).filter((p) => Math.hypot(p.x - s.x, p.z - s.z) > 16);
    this.flocks.forEach((f, i) => { const at = near[Math.min(near.length - 1, i * 4)]; if (at) this.settle(f, at, true); else f.birds.length = 0; });
  }

  settle(f, at, now) { // give every bird its own spot at a perch
    f.at = at; f.state = now ? 'sit' : 'land'; f.t = 0; const s = [...at.spots].sort(() => Math.random() - 0.5);
    f.birds.forEach((b, i) => { const q = s[i % s.length]; b.spot = q; b.home = q.p.clone(); if (i >= s.length) { b.home.x += (Math.random() - 0.5) * 0.7; b.home.z += (Math.random() - 0.5) * 0.7; } b.sit = now; if (now) b.p.copy(b.home); });
  }

  startle(x, z, r) { for (const f of this.flocks) if (f.state !== 'air' && f.at && Math.hypot(f.at.x - x, f.at.z - z) < r) this.flush(f, x, z); }

  flush(f, x, z) {
    if (f.state === 'sit') this.g.emit('birds', { x: f.at.x, z: f.at.z, y: f.birds[0]?.p.y || 0, n: f.birds.length });
    f.state = 'air'; f.t = 0; f.stay = 11 + Math.random() * 13; f.c.set(f.at.x, f.birds[0].p.y, f.at.z); f.a = Math.atan2(f.at.z - z, f.at.x - x);
    for (const b of f.birds) { b.wait = b.sit ? Math.random() * 0.45 : 0; const a = f.a + (Math.random() - 0.5) * 1.9, k = 3 + Math.random() * 3; b.v.set(Math.cos(a) * k, 4 + Math.random() * 2.5, Math.sin(a) * k); }
  }

  nextPerch(f) {
    const p = this.g.player.pos, free = this.perches.filter((q) => q !== f.at && !this.flocks.some((o) => o !== f && o.at === q) && Math.hypot(q.x - p.x, q.z - p.z) > 18); if (!free.length) return f.at;
    return free.sort((a, b) => Math.abs(Math.hypot(a.x - p.x, a.z - p.z) - 34) - Math.abs(Math.hypot(b.x - p.x, b.z - p.z) - 34))[Math.floor(Math.random() * Math.min(4, free.length))];
  }

  update(dt) {
    this.t += dt; const g = this.g, pl = g.player, reach = pl.crouch > 0.5 ? ALARM.crouch : pl.running ? ALARM.run : ALARM.walk;
    for (const f of this.flocks) {
      if (!f.at) continue; f.t += dt;
      if (f.state !== 'air') {
        const d = Math.hypot(pl.pos.x - f.at.x, pl.pos.z - f.at.z); if (d < reach + 3 && f.birds.some((b) => b.p.distanceToSquared(pl.pos) < reach * reach) && (pl.moving || d < 3)) this.flush(f, pl.pos.x, pl.pos.z);
        else for (const e of g.enemies.list) if (e.state !== 'dead' && e.pos && Math.hypot(e.pos.x - f.at.x, e.pos.z - f.at.z) < ALARM.yeti) { this.flush(f, e.pos.x, e.pos.z); break; }
      }
      if (f.state === 'air' && f.t > f.stay) this.settle(f, this.nextPerch(f), false);
      if (f.state === 'air') { f.a += dt * 0.55; f.c.set(f.at.x + Math.cos(f.a) * 12, 0, f.at.z + Math.sin(f.a) * 12); f.c.y = g.hf.at(f.c.x, f.c.z) + 12 + Math.sin(this.t * 0.4 + f.stay) * 3; }
      let down = 0; for (const b of f.birds) { if (b.sit) this.rest(b, dt, f); else this.wing(b, dt, f); if (b.sit) down++; }
      if (f.state === 'land' && down === f.birds.length) f.state = 'sit';
    }
    for (const v of this.vultures) { v.a += (v.dir * 10.5 * dt) / v.R; v.flap -= dt; if (v.flap < -2.2) v.flap = 9 + Math.random() * 16; v.phase += dt * 6.2; }
  }

  rest(b, dt, f) { // sitting: quick little turns, pecking on the ground
    if (f.state === 'air') { b.wait -= dt; if (b.wait <= 0) b.sit = false; }
    b.turn -= dt; if (b.turn < 0) { b.turn = 0.5 + Math.random() * 3.5; b.want = b.yaw + (Math.random() - 0.5) * 2; b.peck = b.spot?.ground && Math.random() < 0.55 ? 0.5 : 0; }
    b.yaw += angDiff(b.yaw, b.want) * Math.min(1, dt * 14); if (b.peck > 0) b.peck -= dt; b.pitch = damp(b.pitch, b.peck > 0 ? -0.75 : 0, 16, dt); b.roll = 0;
  }

  wing(b, dt, f) { // flying: head for the flock's circle, or for the perch when landing
    const land = f.state === 'land', to = A; let speed = 8.5;
    if (land) { to.copy(b.home); const d = b.p.distanceTo(to); if (d < 0.22) { b.sit = true; b.p.copy(b.home); b.v.set(0, 0, 0); b.want = b.yaw; b.pitch = 0; return; } to.y += clamp((d - 1.2) * 0.22, 0, 3); speed = clamp(d * 1.9, 1.1, 8.5); }
    else { const s = b.seed + this.t * 0.6; to.set(f.c.x + Math.sin(s * 1.3 + b.seed) * 5, f.c.y + Math.sin(s * 0.9 + b.seed * 2) * 3, f.c.z + Math.cos(s * 1.1 + b.seed) * 5); }
    to.sub(b.p); const far = to.length() || 1; to.multiplyScalar(speed / far); const k = land && far < 4 ? 7 : 1.9, ax = to.x - b.v.x, az = to.z - b.v.z; b.v.addScaledVector(to.sub(b.v), Math.min(1, dt * k)); b.p.addScaledVector(b.v, dt);
    const floor = this.g.hf.at(b.p.x, b.p.z) + (land ? 0.05 : 2.2); if (b.p.y < floor) { b.p.y = floor; b.v.y = Math.max(b.v.y, 0.5); }
    const flat = Math.hypot(b.v.x, b.v.z), yaw = Math.atan2(b.v.x, b.v.z); if (flat > 0.3) b.yaw += angDiff(b.yaw, yaw) * Math.min(1, dt * 7);
    b.pitch = damp(b.pitch, clamp(Math.atan2(b.v.y, flat + 0.6) * 0.7 + (land && far < 2 ? 0.7 : 0), -0.6, 0.9), 6, dt); b.roll = damp(b.roll, clamp((ax * Math.cos(b.yaw) - az * Math.sin(b.yaw)) * -0.16, -0.9, 0.9), 4, dt);
    b.glide -= dt; if (b.glide < -1.6) b.glide = 0.5 + Math.random() * 1.6; const work = f.t < 2.2 || b.v.y > 1 || (land && far < 6) || b.glide > 0; b.amp = damp(b.amp, work ? 0.85 : 0.05, 7, dt); b.phase += dt * (land && far < 3 ? 34 : f.t < 1.5 ? 31 : 21);
  }

  always() {
    const g = this.g, c = g.cam.position, under = c.y < g.world.fogTop - 4, see = under ? Math.max(g.world.vis * 1.5, 60) : 260; this.sitting.start(); this.air.start(); this.far.start();
    for (const f of this.flocks) for (const b of f.birds) if (b.p.distanceToSquared(c) < see * see) { if (b.sit) this.sitting.add(b.p, b.yaw, b.pitch, 0, b.size); else this.air.add(b.p, b.yaw, b.pitch, b.roll, b.size, b.phase, b.amp, 0.12); }
    if (!under) for (const v of this.vultures) { const s = v.dir; A.set(v.x + Math.cos(v.a) * v.R, v.y + Math.sin(v.a * 0.7 + v.R) * 5, v.z + Math.sin(v.a) * v.R); this.far.add(A, Math.atan2(-Math.sin(v.a) * s, Math.cos(v.a) * s), 0.02, s * 0.34, v.size, v.phase, v.flap < 0 ? 0.42 * Math.sin((-v.flap / 2.2) * Math.PI) : 0.02, 0.16); }
    this.sitting.done(); this.air.done(); this.far.done();
  }
}
