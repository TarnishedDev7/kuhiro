// Dry grass and small stones around the camera. The ground is cut into squares; as he walks on, the squares left behind are planted again in front of him.
import * as THREE from 'three';
import { Herd, Quilt, shell } from './nature-kit.js';
import { stand, foot } from './nature-place.js';
import { clamp, smooth, rng, fbm, TAU } from '../core/util.js';

const CELL = 8, N = 9, REACH = 33; // metres of a square, squares to a side, how far grass is drawn
const AMOUNT = { low: [44, 7], medium: [80, 12], high: [112, 16] }; // tufts and stones in a square at most
const CRUMBS = ['a', 'b', 'd', 'e'], NONE = [0, 0, 0, 0], m = new THREE.Matrix4(), v = new THREE.Vector3(), mod = (a) => ((a % N) + N) % N;

export class Ground {
  constructor(nature, leaf, stone, grass, rocks) {
    this.n = nature; this.hf = nature.game.hf; this.village = nature.game.village; [this.tufts, this.stones] = AMOUNT[nature.game.quality]; this.grass = ['grass_a', 'grass_b', 'grass_c'].map((k) => grass[k]);
    const nv = this.tufts * 12, ni = this.tufts * 18, g = shell(N * N * nv, N * N * ni), ix = g.index.array; for (let i = 0; i < N * N * this.tufts * 3; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    for (const a of Object.values(g.attributes)) a.setUsage(THREE.DynamicDrawUsage); this.nv = nv; this.ni = ni; this.mesh = new Quilt('nature grass', g, leaf, N * N); this.bits = new Herd('nature crumbs', rocks.geometry, stone, { max: N * N * this.stones, at: rocks.at, grow: true, kinds: Object.fromEntries(CRUMBS.map((k) => [k, [[`rock_${k}_tiny`, 420]]])) });
    this.slots = Array.from({ length: N * N }, (_, i) => { const c = { x: 0, y: 0, z: 0, r: CELL, top: 1e9, start: i * ni, count: 0, reach: REACH, cx: 1e9, cz: 1e9, ids: [] }; for (let j = 0; j < this.stones; j++) c.ids.push(this.bits.add('a', m.identity(), NONE, 1, true)); this.mesh.chunks.push(c); return c; }); this.bits.loose.length = 0; this.bits.list = this.slots.map((c) => ({ x: 0, y: 0, z: 0, r: CELL, top: 1e9, far: 40, mixed: true, ids: c.ids })); this.wait = [];
  }
  // plants up to `most` squares that are new around the camera
  update(cam, most = 1) {
    const i = Math.round(cam.x / CELL - 0.5), j = Math.round(cam.z / CELL - 0.5); if (i !== this.i || j !== this.j) { this.i = i; this.j = j; const h = N >> 1; this.wait.length = 0; for (let b = -h; b <= h; b++) for (let a = -h; a <= h; a++) { const c = this.slots[mod(i + a) + N * mod(j + b)]; if (c.cx !== i + a || c.cz !== j + b) this.wait.push([a * a + b * b, i + a, j + b]); } this.wait.sort((p, q) => q[0] - p[0]); if (this.wait.length > 40) most = 1e3; }
    while (this.wait.length && most-- > 0) { const [, a, b] = this.wait.pop(); this.sow(mod(a) + N * mod(b), a, b); }
  }
  sow(slot, cx, cz) {
    const c = this.slots[slot], { hf, village } = this, r = rng(cx * 7349 + cz * 9151 + 17), g = this.mesh.geometry, { position: P, normal: D, uv: U, _more: M } = g.attributes, at = slot * this.nv; let k = 0, lo = 1e9, hi = -1e9; c.cx = cx; c.cz = cz;
    for (let t = 0; t < this.tufts; t++) {
      const x = (cx + r()) * CELL, z = (cz + r()) * CELL, a = r(), b = r(), turn = r() * TAU, size = r(), y = hf.at(x, z), path = hf.mask(x, z, 0), near = village.distance(x, z); if (near < 0.22 || path > 0.2 || hf.mask(x, z, 1) > 0.22) continue;
      const patchy = fbm(x / 6.5, z / 6.5, 2), broad = fbm(x / 31 + 7, z / 31, 2), hem = near < 1.3 ? 0.35 : 0, tilled = hf.land(x, z, 2); let cover = clamp(0.66 + patchy * 1.4 + broad * 0.7 + hem) * (1 - smooth(0.02, 0.2, path) * 0.85) * (1 - 0.86 * smooth(0.2, 0.6, tilled)) * (1 - 0.72 * smooth(238, 300, y)); if (a > cover || hf.slope(x, z, 1.2) > 1.2) continue; cover = clamp(cover);
      const G = this.grass[b < 0.42 ? 0 : b < 0.78 ? 1 : 2], s = (0.62 + 0.62 * size) * (0.75 + 0.4 * cover) * (1 - 0.32 * smooth(200, 260, y)) * (hem ? 1.15 : 1), h = G.h * s, half = G.w * s * 0.42, tone = 0.56 + 0.32 * size + patchy * 0.36 + (tilled > 0.3 ? 0.1 : 0), lx = (r() - 0.5) * 0.3 * h, lz = (r() - 0.5) * 0.3 * h; hf.normal(x, z, v, 0.6); lo = Math.min(lo, y); hi = Math.max(hi, y + h);
      for (let e = 0; e < 3; e++) { // three upright pictures close to each other
        const f = turn + e * 1.05 + r() * 0.8, dx = Math.cos(f) * half, dz = Math.sin(f) * half, ox = (r() - 0.5) * 0.8, oz = (r() - 0.5) * 0.8, o = at + k * 4; k++;
        for (let q = 0; q < 4; q++) { const side = q === 0 || q === 3 ? -1 : 1, top = q > 1 ? 1 : 0, X = x + ox + dx * side, Z = z + oz + dz * side, gy = top ? 0 : hf.at(X, Z); P.setXYZ(o + q, X + lx * top, top ? 0 : gy - 0.035, Z + lz * top); D.setXYZ(o + q, v.x, v.y, v.z); U.setXY(o + q, side < 0 ? G.uv[0] : G.uv[2], top ? G.uv[3] : G.uv[1]); M.setXYZ(o + q, tone, 0, top * Math.min(1, h * 1.6)); }
        P.array[(o + 2) * 3 + 1] = P.array[(o + 1) * 3 + 1] + h; P.array[(o + 3) * 3 + 1] = P.array[o * 3 + 1] + h;
      }
    }
    c.count = k * 6; c.x = (cx + 0.5) * CELL; c.z = (cz + 0.5) * CELL; c.y = k ? (lo + hi) / 2 : hf.at(c.x, c.z); c.r = Math.hypot(CELL * 0.75, k ? (hi - lo) / 2 : 1); c.top = c.y + c.r; for (const a of [P, D, U, M]) { a.addUpdateRange(at * a.itemSize, k * 4 * a.itemSize); a.needsUpdate = true; } this.mesh.version++;
    // small stones: many in scree, by the water and beside the paths, few in the grass
    const L = this.bits.list[slot]; let y0 = 0; for (const id of c.ids) {
      const x = (cx + r()) * CELL, z = (cz + r()) * CELL, a = r(), b = r(), y = hf.at(x, z), path = hf.mask(x, z, 0), wet = hf.mask(x, z, 1), near = village.distance(x, z), want = 0.22 + 0.55 * smooth(214, 246, y) * smooth(0.1, 0.5, hf.slope(x, z)) + 0.6 * smooth(0.05, 0.3, wet) + (path > 0.03 && path < 0.5 ? 0.3 : 0) + (near > 0.15 && near < 0.9 ? 0.2 : 0) + 0.7 * fbm(x / 9 - 4, z / 9, 2); y0 += y / this.stones;
      if (a > want || near < 0.12 || path > 0.6 || wet > 0.8) { this.bits.kind(id, null); continue; } const size = (0.05 + 0.24 * b ** 4) * (path > 0.2 ? 0.6 : 1), s = size / 2.5, deep = y - size * (0.1 + 0.1 * r()); this.bits.S[id] = s; this.bits.kind(id, CRUMBS[Math.floor(b * 97) % 4]); this.bits.set(id, stand(hf, m, x, deep, z, r() * TAU, s, s * (0.8 + r() * 0.5), s, 0.8), foot(hf, x, deep, z, 0.2, -0.26 + (r() - 0.5) * 0.3), s);
    }
    L.x = c.x; L.y = y0; L.z = c.z; L.r = Math.hypot(CELL * 0.75, 4); L.top = y0 + 6;
  }
}
