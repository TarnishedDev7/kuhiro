// Decides what grows and lies where. Everything follows from the shape of the land and a fixed seed, so it is the same in every game.
import * as THREE from 'three';
import { clamp, lerp, smooth, rng, fbm, hash2, TAU } from '../core/util.js';

// ---- everything worth tuning
const T = {
  x: -545, z: 885, near: 330, wide: 640, // middle of the planted land, how far it is planted closely, and thinly
  trees: 226, bushes: 238,               // no tree and no bush above these heights
  fans: 34, high: 18, lone: 52,          // streams of rubble below steep places, more of them around the viewpoint; single great boulders
};
// height of the shapes at scale 1, how thick the stem is, and how much room it needs
export const TREES = { juniper_a: [6.7, 0.36, 3.1], juniper_b: [8.2, 0.42, 3.1], juniper_c: [5.1, 0.34, 2.5], birch_b: [7.7, 0.16, 1.7], fir_a: [12.2, 0.17, 2.3], fir_b: [9.6, 0.15, 2.0], rhodo_a: [3.4, 0.14, 1.5] };
export const ROCKS = { a: [2.4, 1.32, 0.83, 1.2], b: [2.52, 1.24, 1.03, 1.26], c: [2.6, 1.96, 1.3, 1.29], d: [2.6, 1.03, 1.3, 0.71], e: [2.2, 1.18, 0.61, 1.1], f: [3.15, 1.11, 1.55, 0.78] }; // longest side, height, half width, half depth

const Y = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(), q = new THREE.Quaternion(), w = new THREE.Quaternion(), p = new THREE.Vector3(), k = new THREE.Vector3();
// Stands a shape on the ground. lean: 0 upright .. 1 square to the slope
export function stand(hf, m, x, y, z, yaw, sx, sy, sz, lean = 0, e = 0.8) { q.setFromAxisAngle(Y, yaw); if (lean > 0) { hf.normal(x, z, n, e).lerp(Y, 1 - lean).normalize(); q.premultiply(w.setFromUnitVectors(Y, n)); } return m.compose(p.set(x, y, z), q, k.set(sx, sy, sz)); }
// slope of the ground and how deep a thing at height y sits in it, for the dark foot of stones
export const foot = (hf, x, y, z, e, tone) => [(hf.at(x + e, z) - hf.at(x - e, z)) / (2 * e), (hf.at(x, z + e) - hf.at(x, z - e)) / (2 * e), hf.at(x, z) - y, tone];

export class Plan {
  constructor(game) {
    this.hf = game.hf; this.village = game.village; this.land = game.hf.village; this.trees = []; this.low = []; this.rocks = []; this.taken = new Map();
    const { dead, spots, houses, flint } = this.land; this.lines = dead.map((d) => ({ x: d.x, z: d.z, dx: Math.sin(d.a), dz: Math.cos(d.a), len: d.len + 1 })); this.houses = houses;
    this.free = [...Object.entries(spots).map(([id, s]) => ({ x: s.x, z: s.z, r: id === 'view' ? 11 : id === 'ridge' ? 7 : 4 })), ...flint.map((f) => ({ x: f.x, z: f.z, r: 3.4 }))];
    this.plants(); this.stones();
  }
  // ---- room
  // is a round thing of this size clear of everything people made or need?
  open(x, z, r, lane = 0.4) {
    const { village, hf } = this; if (village.occupied(x, z, Math.min(r + lane, 8.5)) || hf.land(x, z, 2) > 0.25 || hf.mask(x, z, 0) > 0.14) return false;
    for (const s of this.free) if ((x - s.x) ** 2 + (z - s.z) ** 2 < (s.r + r) ** 2) return false;
    for (const l of this.lines) { const t = clamp((x - l.x) * l.dx + (z - l.z) * l.dz, 0, l.len); if ((x - l.x - l.dx * t) ** 2 + (z - l.z - l.dz * t) ** 2 < (r + 1.1) ** 2) return false; } return true; // dead trees need room to fall
  }
  house(x, z, r) { for (const h of this.houses) { const dx = x - h.x, dz = z - h.z; if (dx * dx + dz * dz > 400) continue; const c = Math.cos(h.a), s = Math.sin(h.a), a = Math.max(Math.abs(dx * c - dz * s) - h.w / 2, 0), b = Math.max(Math.abs(dx * s + dz * c) - h.d / 2, 0); if (a * a + b * b < r * r) return true; } return false; }
  take(x, z, r) { // keeps things of one kind apart from each other
    const i = Math.floor(x / 6), j = Math.floor(z / 6); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const o of this.taken.get(a * 4096 + b) || []) if ((o[0] - x) ** 2 + (o[1] - z) ** 2 < (o[2] + r) ** 2) return false;
    const key = i * 4096 + j; if (!this.taken.has(key)) this.taken.set(key, []); this.taken.get(key).push([x, z, r]); return true;
  }
  // every point of a shaken grid, close together near the village and wide apart far from it
  *points(step, wide, seed) {
    const R = T.wide, N = T.near; for (const [s, a, b] of [[step, 0, N], [wide, N, R]]) for (let z = -b; z < b; z += s) for (let x = -b; x < b; x += s) { const i = Math.round(x * 7) + seed, j = Math.round(z * 7), X = T.x + x + (hash2(i, j) - 0.5) * s * 1.8, Z = T.z + z + (hash2(j + 91, i) - 0.5) * s * 1.8, d = Math.hypot(X - T.x, Z - T.z); if (d < a || d >= b) continue; yield { x: X, z: Z, d, u: hash2(i + 3, j + 17), v: hash2(j + 5, i + 31), far: a > 0 }; }
  }
  water(x, z) { let m = 0; for (let i = 0; i < 8; i++) { const a = i * TAU / 8, r = i & 1 ? 13 : 26; m = Math.max(m, this.hf.mask(x + Math.cos(a) * r, z + Math.sin(a) * r, 1)); } return m; }

  // ---- plants
  plants() {
    const { hf, village } = this, g = this.land.spots.gompa;
    for (const c of this.points(4.4, 8, 11)) {
      const { x, z, u, v } = c, y = hf.macro(x, z); if (y > T.trees || y < 60) continue; const a = fbm(x / 44 + 3, z / 44 - 7, 3), b = fbm(x / 26 - 9, z / 26 + 4, 3);
      const north = clamp(0.5 + (hf.macro(x, z + 9) - hf.macro(x, z - 9)) / 20), wood = clamp(smooth(0.42, 0.78, north) * (1 - smooth(172, 204, y)) + (c.far ? 0 : smooth(0.2, 0.6, this.water(x, z)) * 0.55)), home = c.far ? 0 : smooth(9, 5, village.distance(x, z)), grove = 1 - smooth(20, 64, Math.hypot(x - g.x, z - g.z)), dense = c.far ? 2.4 : 1;
      const fir = 0.40 * wood * smooth(-0.14, 0.14, a), rhodo = fir + 0.17 * wood * smooth(0.16, -0.12, b), birch = rhodo + 0.15 * smooth(-0.02, 0.2, b) * (1 - smooth(186, 214, y)) * (0.45 + north * 0.7) * (1 - 0.6 * home) + 0.07 * grove + 0.03 * home * smooth(-0.1, 0.2, b), juniper = birch + (0.07 * smooth(-0.12, 0.2, -a) + 0.55 * grove * smooth(-0.34, 0, b) + 0.16 * home) * (1 - smooth(200, T.trees, y)) * (1 - 0.7 * wood);
      if (u > juniper * dense || hf.slope(x, z) > 1.05 || hf.mask(x, z, 1) > 0.2) continue; const roll = u / dense, kind = roll < fir ? (v < 0.55 ? 'fir_a' : 'fir_b') : roll < rhodo ? 'rhodo_a' : roll < birch ? 'birch_b' : v < 0.36 ? 'juniper_a' : v < 0.66 ? 'juniper_b' : 'juniper_c';
      const age = hash2(x * 13, z * 7), high = smooth(168, 224, y), s = kind[0] === 'f' ? 0.42 + 0.62 * age : kind[0] === 'b' ? 0.5 + 0.55 * age : kind[0] === 'r' ? 0.65 + 0.7 * age : (0.44 + 0.58 * age) * lerp(1, 0.6, high) + 0.14 * grove, room = TREES[kind][2] * s;
      if (!c.far && (!this.open(x, z, room * 0.5, 0.7) || this.house(x, z, room * 0.85 + 0.4))) continue; if (!this.take(x, z, room * (kind[0] === 'r' ? 0.7 : 0.85))) continue; this.trees.push(this.plant(kind, x, z, s, v, 0.05 + 0.3 * hf.slope(x, z, 0.6)));
    }
    for (const c of this.points(3.1, 9, 57)) { // low bushes
      const { x, z, u, v } = c, y = hf.macro(x, z); if (y > T.bushes || y < 100 || (c.far && y < 188)) continue; const a = fbm(x / 21 + 31, z / 21 + 8, 3), b = fbm(x / 60 - 3, z / 60 + 12, 2), edge = c.far ? 0 : village.distance(x, z), hem = edge > 0.6 && edge < 2.6 ? 0.2 : 0, top = 1 - smooth(214, T.bushes, y);
      const mat = 0.55 * smooth(-0.04, 0.24, a) * smooth(132, 160, y) * top * (0.35 + 0.65 * smooth(-0.2, 0.15, b)), scrub = mat + (0.34 * smooth(-0.06, 0.24, -a) + hem) * top; if (u > scrub || hf.slope(x, z) > 1.15 || hf.mask(x, z, 1) > 0.15) continue;
      const kind = u < mat ? (v < 0.6 ? 'mat_a' : 'mat_b') : v < 0.55 ? 'scrub_a' : 'scrub_b', age = hash2(x * 17, z * 5), s = (kind[0] === 'm' ? 0.34 + 0.72 * age * age : 0.5 + 0.75 * age) * (c.far ? 1.5 : 1); if (!c.far && !this.open(x, z, s * (kind[0] === 'm' ? 1.0 : 0.6), kind[0] === 'm' ? 0.35 : 0.2)) continue; this.low.push(this.plant(kind, x, z, s, v, 0.05, kind[0] === 'm' ? 0.85 : 0.35));
    }
  }
  plant(kind, x, z, s, v, sink, lean = 0) { const r = hash2(x * 29, z * 11), bend = kind[0] === 's' || kind[0] === 'm' ? 0 : 0.02; return { kind, x, z, y: this.hf.at(x, z) - sink * s, s, yaw: r * TAU, flip: (r * 57 | 0) & 1 ? -1 : 1, tall: s * (0.88 + 0.26 * hash2(z * 3, x * 41)), lean, own: [(v - 0.5) * bend, (r - 0.5) * bend, (hash2(x * 5, z * 23) - 0.5) * 0.36, 0] }; }

  // ---- stones
  // size: the longest side in metres. sink: share of the height that is buried
  rock(kind, x, z, size, r, { sink = 0.2 + r() * 0.24, lane = 0.35, tone = 0, wild = 0.35, apart = 0 } = {}) {
    const { hf } = this; if (!this.open(x, z, size * 0.46, lane) || (apart && !this.take(x, z, apart))) return null; const [long, high] = ROCKS[kind], s = size / long, slope = hf.slope(x, z, Math.max(0.6, size * 0.4)); if (slope > 1.5) return null;
    const e = Math.max(0.35, size * 0.38), lean = 0.6 + r() * 0.4; hf.normal(x, z, n, e).lerp(Y, 1 - lean); let y = hf.at(x, z); for (let i = 0; i < 4; i++) { const a = i * TAU / 4, dx = Math.cos(a) * e, dz = Math.sin(a) * e; y = Math.min(y, hf.at(x + dx, z + dz) + (n.x * dx + n.z * dz) / n.y); } y -= s * high * sink; // no edge of it may hang in the air
    const o = { kind, x, z, y, s, sx: s * (0.86 + r() * 0.3), sy: s * (0.84 + r() * 0.34), sz: s * (0.86 + r() * 0.3), yaw: r() * TAU, lean, tip: (r() - 0.5) * wild, tone: tone + (r() - 0.5) * 0.24 }; this.rocks.push(o); return o;
  }
  stones() {
    const { hf } = this, r = rng(4127), bell = () => (r() + r() + r() - 1.5) / 1.5, R = T.near, few = (a) => a[Math.floor(r() * a.length)];
    // rubble comes down from steep places, spreads, and leaves its biggest pieces at the bottom
    const tops = []; for (let i = 0; i < 1600 && tops.length < T.fans; i++) { const x = T.x + (r() * 2 - 1) * R, z = T.z + (r() * 2 - 1) * R, y = hf.macro(x, z); if (y < 116 || y > 330 || hf.slope(x, z, 4) < 0.62 || tops.some((t) => Math.hypot(t.x - x, t.z - z) < 42)) continue; tops.push({ x, z }); }
    const v = this.land.spots.view; for (let i = 0, k = 0; i < 1500 && k < T.high; i++) { const a = r() * TAU, d = 30 + 250 * r(), x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d, y = hf.macro(x, z); if (y < 222 || y > 345 || hf.slope(x, z, 4) < 0.4 || tops.some((t) => Math.hypot(t.x - x, t.z - z) < 30)) continue; tops.push({ x, z }); k++; } // what one sees from up there
    for (const t of tops) {
      let { x, z } = t, dx = 0, dz = 0, flat = 0; const steps = 14 + Math.floor(r() * 24), much = 0.8 + r() * 1.5; for (let i = 0; i < steps && flat < 5; i++) {
        const gx = hf.macro(x + 4, z) - hf.macro(x - 4, z), gz = hf.macro(x, z + 4) - hf.macro(x, z - 4), g = Math.hypot(gx, gz) || 1, a = i / steps; if (g / 8 < 0.2) flat++; dx = dx * 0.5 - gx / g * 0.5; dz = dz * 0.5 - gz / g * 0.5; const l = Math.hypot(dx, dz) || 1; x += dx / l * 3; z += dz / l * 3;
        for (let j = much * (1 + 2.2 * a) * (r() + 0.4); j > 0; j--) { const side = bell() * (1.4 + a * 9), on = (r() - 0.5) * 4, big = r() ** 7, size = 0.2 + 0.42 * a * r() + 0.2 * r() + big * (0.9 + 2.4 * a); this.rock(size > 1.5 ? few(['c', 'b', 'a', 'f']) : few(['a', 'b', 'b', 'c', 'e']), x + dx / l * on - dz / l * side, z + dz / l * on + dx / l * side, size, r, { tone: -0.24 }); }
      }
    }
    // stones gather in hollows, along the water, and as scree on the high slopes
    for (const c of this.points(3.6, 12, 201)) {
      const { x, z, u, v } = c, y = hf.macro(x, z); if (y > 420 || y < 80) continue;
      if (c.far) { if (y < 196) continue; const s = hf.slope(x, z, 5); if (u > 0.05 + 0.16 * smooth(0.3, 0.8, s) * smooth(-0.1, 0.2, fbm(x / 60, z / 60, 2)) || s > 1.4) continue; this.rock(few(['a', 'b', 'c', 'c', 'f']), x, z, 1.4 + 4.2 * v ** 4, r, { tone: -0.24 }); continue; }
      const wet = hf.mask(x, z, 1), e = 4.5, hollow = (hf.macro(x + e, z) + hf.macro(x - e, z) + hf.macro(x, z + e) + hf.macro(x, z - e)) / 4 - y;
      const clump = fbm(x / 13 + 5, z / 13 + 2, 3), a = smooth(0.08, 0.7, hollow) * 0.6 * smooth(-0.12, 0.2, clump), b = wet > 0.08 && wet < 0.75 ? 0.4 : 0, sl = hf.slope(x, z, 3), d = smooth(218, 246, y) * smooth(0.2, 0.62, sl) * smooth(0, 0.26, clump) * 0.62; if (u > a + b + d + 0.055 * smooth(0, 0.3, clump) + 0.11 * smooth(214, 236, y) * smooth(-0.15, 0.25, clump) + 0.006) continue;
      const size = b > a + d ? 0.3 + 1.7 * v ** 3 : 0.18 + 0.5 * v * v + 1.7 * v ** 14 + (y > 214 ? 0.9 * v ** 4 : 0); this.rock(b > a + d ? few(['d', 'e', 'd', 'b']) : few(['a', 'b', 'b', 'c', 'e', 'f']), x, z, size, r, { tone: b > a + d ? -0.34 : -0.24, lane: 0.25 });
    }
    // great boulders that came down long ago, with their crumbs around them
    for (let i = 0, m = 0; i < 900 && m < T.lone; i++) {
      const x = T.x + (r() * 2 - 1) * R * 0.9, z = T.z + (r() * 2 - 1) * R * 0.9, y = hf.macro(x, z); if (y < 118 || y > 320 || hf.slope(x, z, 4) > 0.75) continue; const size = 1.9 + 2.9 * r() ** 2, big = this.rock(few(['c', 'a', 'b', 'c', 'f']), x, z, size, r, { sink: 0.3 + r() * 0.2, lane: 1.2, tone: -0.28, wild: 0.6, apart: 9 }); if (!big) continue; m++;
      for (let j = 3 + r() * 7; j > 0; j--) { const a = r() * TAU, d = size * (0.55 + r() * r() * 1.6); this.rock(few(['a', 'b', 'c', 'e']), x + Math.cos(a) * d, z + Math.sin(a) * d, 0.16 + 0.55 * r() ** 2, r, { tone: -0.26 }); }
    }
    // what was cleared off the fields lies in heaps at their corners
    this.land.fields.forEach((f, i) => { if (i % 3 === 1) return; const c = f.pts[Math.floor(r() * f.pts.length)], m = f.pts.reduce((s, v) => [s[0] + v[0] / f.pts.length, s[1] + v[1] / f.pts.length], [0, 0]), l = Math.hypot(c[0] - m[0], c[1] - m[1]) || 1, x = c[0] + (c[0] - m[0]) / l * 1.6, z = c[1] + (c[1] - m[1]) / l * 1.6; for (let j = 0; j < 14; j++) { this.rock(few(['a', 'b', 'c', 'e']), x + bell() * 1.3, z + bell() * 1.3, 0.2 + r() * 0.34, r, { sink: 0.08 + r() * 0.2, tone: -0.24, lane: 0.3 }); } });
  }
  matrix(o, m) { stand(this.hf, m, o.x, o.y, o.z, o.yaw, o.sx, o.sy, o.sz, o.lean, Math.max(0.35, o.s * ROCKS[o.kind][0] * 0.38)); return m.multiply(tip.makeRotationFromEuler(turn.set(o.tip, 0, o.tip * 0.7))); }
}
const tip = new THREE.Matrix4(), turn = new THREE.Euler();
