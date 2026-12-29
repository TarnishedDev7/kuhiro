// Chortens, mani walls, the gate over the street, the bridge and the prayer pole.
import { rng, clamp, smooth, lerp, noise3, TAU } from '../core/util.js';

// something turned, by hand and not very round. rows from below upwards: [radius, height]
export function lathe(k, rows, n, { x = 0, z = 0, rough = 0.05, seed = 1, wide = 1 } = {}) {
  const id = k.count, m = k.metres, last = rows.length - 1;
  rows.forEach(([q, y], j) => { const p = rows[Math.max(0, j - 1)], o = rows[Math.min(last, j + 1)], dy = o[1] - p[1], dq = o[0] - p[0], l = Math.hypot(dy, dq) || 1; for (let i = 0; i <= n; i++) { const t = (i % n) / n * TAU + 0.2, c = Math.cos(t), s = Math.sin(t), w = q * (1 + noise3(c * 1.9 + seed, y * 1.6, s * 1.9) * rough); k.v(x + c * w, y, z + s * w, c * dy / l, -dq / l, s * dy / l, (i / n) * TAU * wide / m, y / m); } });
  for (let j = 0; j < last; j++) for (let i = 0; i < n; i++) { const a = id + j * (n + 1) + i, b = a + 1, c = b + n + 1, d = a + n + 1; k.i.push(b, a, d, b, d, c); }
}

// The small white shrine at the wayside. q: size, y: where it stands (the one on the gate stands high up)
export function chorten(k, seed, q = 1, y = 0, worn = 1) {
  const r = rng(seed), lx = (r() - 0.5) * 0.03, lz = (r() - 0.5) * 0.03, warp = (p) => { const h = p[1] - y; p[0] += lx * h + noise3(p[0] * 0.9 + seed, h * 0.9, p[2] * 0.9) * 0.06 * q; p[2] += lz * h + noise3(p[0] * 0.9, h * 0.9 + seed, p[2] * 0.9) * 0.06 * q; };
  const wash = (amount) => (px, py, pz, nx, ny) => amount * (ny > 0.6 ? 0.55 : 1) * (0.72 + 0.28 * smooth(y, y + 0.9 * q, py)), base = { warp, wet: (px, py, pz, nx, ny) => clamp(0.85 - (py - y) / (0.8 * q)) + 0.18 + (ny < 0.1 ? 0.16 : 0), moss: (px, py, pz, nx, ny, nz) => clamp(-nz * 0.5 + ny * 0.42) * (1 - smooth(1.2 * q, 2.6 * q, py - y)) };
  const tier = (w, h, at, white, layer = 'wall_rubble') => { k.finish(white ? { ...base, wash: wash(white * worn) } : base).use(layer, 1); k.box(0, at + h / 2, 0, w * q, h, w * q, { r, j: 0.035, skip: 'y', along: 'x', ry: (r() - 0.5) * 0.05, top: 0.965 }); return at + h; };
  let h = tier(2.35, 0.62 * q, y - 0.12 * q, 0.35); h = tier(1.95, 0.52 * q, h, 0.95); h = tier(2.1, 0.09 * q, h, 0, 'wall_slab'); for (const w of [1.72, 1.46, 1.2]) h = tier(w, 0.17 * q, h, 0.95);
  k.finish({ ...base, wash: wash(1.05 * worn) }).use('wall_rubble', 1); lathe(k, [[0.5, h - 0.04], [0.57, h + 0.18 * q], [0.68, h + 0.5 * q], [0.69, h + 0.72 * q], [0.56, h + 0.93 * q], [0.3, h + 1.04 * q]].map(([a, b]) => [a * q, b]), 11, { seed, rough: 0.09, wide: 0.65 * q }); h += 1 * q;
  h = tier(0.52, 0.3 * q, h, 0.95); h = tier(0.7, 0.06 * q, h, 0, 'wall_slab');
  k.finish({ warp }).use('wood_beam', [1.25, 0.86, 0.42]); const rings = []; for (let i = 0; i < 8; i++) { const a = (0.2 - i * 0.017) * q, b = h + i * 0.095 * q; rings.push([a, b], [a * 0.99, b + 0.055 * q], [a * 0.8, b + 0.065 * q]); } lathe(k, rings, 7, { seed, rough: 0.03, wide: 0.15 }); h += 0.76 * q;
  k.use('roof_rust', [0.9, 0.72, 0.4]); lathe(k, [[0.05, h - 0.05], [0.19, h + 0.02], [0.17, h + 0.06], [0.05, h + 0.09], [0.075, h + 0.17], [0.012, h + 0.32]].map(([a, b]) => [a * q, b]), 6, { rough: 0 });
}

// A long low wall that carries hundreds of carved stones. It lies along its own x axis; one passes it on the left
export function mani(k, len, seed, far) {
  const r = rng(seed), L = len / 2, warp = (p) => { p[2] += noise3(p[0] * 0.5, p[1], seed) * 0.09; p[1] += noise3(p[0] * 0.45 + seed, 0, 0) * 0.13 * smooth(0.2, 1, p[1]); }, look = { warp, wet: (x, y) => 0.8 * (1 - smooth(0, 0.5, y)) + 0.15, moss: (x, y, z, nx, ny, nz) => clamp(-nz * 0.45 + ny * 0.45) };
  k.finish(look).use('wall_dry', 0.95); const n = far ? 1 : Math.ceil(len / 1.3), us = Array.from({ length: n + 1 }, (_, i) => lerp(-L, L, i / n)), vs = [-0.35, 0.5, 1.12]; k.panel(us, vs, [], (u, y) => [u, y, 0.56 - y * 0.06], [0, 0.05, 1]); k.panel(us, vs, [], (u, y) => [-u, y, y * 0.06 - 0.56], [0, 0.05, -1]);
  for (const e of [1, -1]) k.panel([-0.55, 0.55], vs, [], (u, y) => [e * L, y, -e * u], [e, 0, 0]);
  for (let x = -L - 0.05; x < L;) { const w = Math.min(0.45 + r() * 0.6, L + 0.08 - x); k.use('wall_slab', 0.72 + r() * 0.35); k.box(x + w / 2, 1.15 + r() * 0.03, 0, w * 1.03, 0.08, 1.24 + r() * 0.12, { r, j: 0.05, along: 'x', ry: (r() - 0.5) * 0.05 }); x += w; }
  if (far) { for (const e of [1, -1]) for (let x = -L + 0.4; x < L - 0.3; x += 0.9) tablet(k, x, 0.24, e * 0.66, 0.8, 0.7, e, r, 0); return; }
  for (const e of [1, -1]) { k.use('wall_rubble', 0.9); k.box(0, 0.05, e * 0.72, len - 0.1, 0.34, 0.36, { r, along: 'x', skip: 'y' + (e > 0 ? 'z' : 'Z') }); for (let x = -L + 0.25; x < L - 0.2;) { const w = 0.3 + r() * 0.3, h = 0.34 + r() * 0.36; if (r() < 0.93) tablet(k, x + w / 2, 0.21, e * (0.67 + r() * 0.05), w, h, e, r, (r() - 0.5) * 0.16); x += w * (0.86 + r() * 0.16); } }
  for (let x = -L + 0.5; x < L - 0.4; x += 0.35 + r() * 0.75) { const e = r() < 0.5 ? 1 : -1, w = 0.26 + r() * 0.22; tablet(k, x, 1.17, e * (0.1 + r() * 0.3), w, w * (0.8 + r() * 0.5), e, r, (r() - 0.5) * 0.3); } // and more on top
}
// a carved stone leaning back against what is behind it. e: which way it looks along z
function tablet(k, x, y, z, w, h, e, r, turn) {
  const lean = 0.24 + r() * 0.12, th = 0.05, i = Math.floor(r() * 4), u = (i % 2) * 0.5, v = i < 2 ? 0.5 : 0, g = 0.8 + r() * 0.4, s = e * Math.sin(lean) * h, c = Math.cos(lean) * h, d = Math.sin(turn) * w / 2, H = w / 2, A = [x - e * H, y, z - d], B = [x + e * H, y, z + d], C = [x + e * H * 0.94, y + c, z + d - s], D = [x - e * H * 0.96, y + c * 0.97, z - d - s], n = [0, Math.sin(lean), e * Math.cos(lean)], b = (p) => [p[0], p[1] - 0.01, p[2] - e * th];
  k.use('paint_mani', g); k.quad(A, B, C, D, { n, uv: [u + 0.012, v + 0.012, u + 0.488, v + 0.012, u + 0.488, v + 0.488, u + 0.012, v + 0.488] }); k.use('wall_slab', g * 0.75); k.quad(D, C, b(C), b(D)); k.quad(B, b(B), b(C), C); k.quad(b(A), A, D, b(D));
}

// The gate at the lower end of the village: one walks through it under a painted ceiling. The street runs along z
export const GATE = { half: 1.35, thick: 1.25, deep: 1.3, high: 3.2 };
export function gate(k, seed) {
  const r = rng(seed), { half, thick, deep, high } = GATE, warp = (p) => { p[0] += noise3(p[0] * 0.5, p[1] * 0.6, p[2] * 0.5) * 0.09; p[2] += noise3(p[0] * 0.5 + 7, p[1] * 0.6, p[2] * 0.5) * 0.09; }, look = (lime, id) => ({ warp, wash: (x, y) => lime * (0.6 + 0.4 * smooth(0, 1.4, y)), washId: id, wet: (x, y) => 0.95 * (1 - smooth(0.05, 1, y)) + 0.15 + 0.3 * smooth(high - 0.7, high, y), moss: (x, y, z, nx, ny, nz) => clamp(-nz * 0.55 + ny * 0.4 + 0.08) * (1 - smooth(1.4, 3, y)) });
  for (const e of [-1, 1]) {
    const x = e * (half + thick / 2); k.finish(look(0.85, 0)).use('wall_rubble', 1);
    const face = (a, b, c, d, n) => { const m = 3; for (let i = 0; i < m; i++) { const p = (q, w) => q.map((o, j) => lerp(o, w[j], i / m)), t = (q, w) => q.map((o, j) => lerp(o, w[j], (i + 1) / m)); k.quad(p(a, d), p(b, c), t(b, c), t(a, d), { n, v0: (high + 0.4) / m * i / k.metres, u0: e }); } }, X = thick / 2, Z = deep, B = -0.4; // four faces, wide at the foot
    const q = (sx, sz, y) => [x + sx * (X + 0.08 * (1 - y / high)), y, sz * (Z + 0.08 * (1 - y / high))]; face(q(-1, 1, B), q(1, 1, B), q(1, 1, high), q(-1, 1, high), [0, 0.02, 1]); face(q(1, -1, B), q(-1, -1, B), q(-1, -1, high), q(1, -1, high), [0, 0.02, -1]); face(q(1, 1, B), q(1, -1, B), q(1, -1, high), q(1, 1, high), [1, 0.02, 0]); face(q(-1, -1, B), q(-1, 1, B), q(-1, 1, high), q(-1, -1, high), [-1, 0.02, 0]);
    k.finish({ warp }).use('paint_mural', 0.8); const ix = e * (half - 0.03); for (const z of [-0.6, 0.6]) { const p = (y, w) => [ix, y, z + w * 0.52]; if (e > 0) k.quad(p(1.35, -1), p(1.35, 1), p(2.75, 1), p(2.75, -1), { n: [-1, 0, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1].map((v, i) => (i % 2 ? v : v * 0.5 + (z > 0 ? 0.5 : 0))) }); else k.quad(p(1.35, 1), p(1.35, -1), p(2.75, -1), p(2.75, 1), { n: [1, 0, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1].map((v, i) => (i % 2 ? v : v * 0.5 + (z > 0 ? 0.5 : 0))) }); }
  }
  const W = half + thick; k.finish({ warp }); for (let i = 0; i < 6; i++) { k.use('wood_beam', 0.6 + r() * 0.2); const z = lerp(-deep + 0.12, deep - 0.12, i / 5); k.box(0, high + 0.09, z, W * 2 + 0.3, 0.17, 0.17, { r, j: 0.04, along: 'x' }); }
  k.use('paint_ceiling', 0.85); const m = half + 0.1; for (const [z0, z1] of [[-1.15, 0], [0, 1.15]]) k.quad([-m, high + 0.03, z0], [m, high + 0.03, z0], [m, high + 0.03, z1], [-m, high + 0.03, z1], { n: [0, -1, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1] });
  k.finish({ ...look(1, 1) }).use('wall_rubble', 1); k.box(0, high + 0.46, 0, W * 2 - 0.05, 0.58, deep * 2 - 0.05, { r, j: 0.02, along: 'x', skip: 'yY' }); k.finish({ warp }).use('wood_trim', 0.9); for (const e of [-1, 1]) k.box(0, high + 0.2, e * deep, W * 2 + 0.16, 0.12, 0.1, { r, along: 'x', u0: 0, v0: 0.3 });
  k.finish({ moss: () => 0.4, wet: () => 0.3 }); for (const e of [-1, 1]) for (let x = -W - 0.25; x < W + 0.2;) { const w = 0.5 + r() * 0.45; k.use('wall_slab', 0.72 + r() * 0.3); k.box(x + w / 2, high + 0.87 + r() * 0.03, e * 0.78, w * 1.04, 0.06, 1.7, { r, j: 0.05, along: 'x', rx: e * 0.2 }); x += w; }
  chorten(k, seed + 3, 0.52, high + 1.02, 0.95);
}

// Tree trunks from bank to bank, planks across, a rail on either side. Runs along z, from 0 to len
export const BRIDGE = { half: 0.95 };
export function bridge(k, len, seed) {
  const r = rng(seed), h = BRIDGE.half, sag = (z) => -0.1 * (1 - ((z / len) * 2 - 1) ** 2); k.finish({ wet: () => 0.45 });
  for (const x of [-0.62, 0, 0.62]) { k.use('wood_log', 0.62 + r() * 0.2); for (let i = 0; i < 4; i++) { const a = -0.8 + (len + 1.6) * i / 4, b = -0.8 + (len + 1.6) * (i + 1) / 4; k.pole([x, sag(clamp(a, 0, len)) - 0.24, a], [x, sag(clamp(b, 0, len)) - 0.24, b], 0.17 - i * 0.012, 0.158 - i * 0.012, { n: 6, cap: false, v0: i }); } }
  for (const e of [0, 1]) for (const [y, l] of [[-0.56, 3.6], [-0.86, 2.2]]) for (const x of [-0.7, -0.05, 0.6]) { const s = e ? len : 0, d = e ? -1 : 1; k.use('wood_log', 0.55 + r() * 0.2); k.pole([x, y - 0.14, s - d * 0.8], [x + (r() - 0.5) * 0.1, y + 0.02, s + d * (l + r() * 0.3)], 0.14, 0.12, { n: 5, cap: 'end' }); } // beams built out from the banks, one layer above the other
  for (let z = -0.25; z < len + 0.2;) { const w = 0.2 + r() * 0.12; if (r() > 0.03) { k.use('wood_plank', 0.68 + r() * 0.35); k.box((r() - 0.5) * 0.09, sag(clamp(z, 0, len)) - 0.035, z + w / 2, h * 2 + 0.1 + r() * 0.16, 0.055, w * 0.93, { r, j: 0.03, along: 'x', ry: (r() - 0.5) * 0.05, rz: (r() - 0.5) * 0.012, u0: Math.floor(r() * 5) * 0.2 + 0.01 }); } z += w; }
  for (const e of [-1, 1]) { const x = e * (h + 0.02); let last = null; for (let i = 0; i <= 6; i++) { const z = 0.1 + (len - 0.2) * i / 6 + (r() - 0.5) * 0.2, y = sag(z); k.use('wood_log', 0.8); k.pole([x, y - 0.35, z], [x + e * (0.03 + r() * 0.05), y + 0.98 + r() * 0.1, z + (r() - 0.5) * 0.08], 0.05, 0.04, { n: 5, cap: 'end' }); const p = [x + e * 0.05, y + 0.9 + r() * 0.05, z]; if (last) { k.use('wood_log', 0.9); k.pole([last[0], last[1], last[2] - 0.12], [p[0], p[1], p[2] + 0.12], 0.035, 0.03, { n: 4 }); k.pole([last[0], last[1] - 0.44, last[2]], [p[0], p[1] - 0.42 + r() * 0.05, p[2]], 0.028, 0.024, { n: 4 }); } last = p; } }
  k.finish({ wet: (x, y) => 0.9 * (1 - smooth(-2.4, -1.2, y)) + 0.2, moss: () => 0.3 }).use('wall_rubble', 0.9); for (const e of [0, 1]) { const z = e ? len + 0.75 : -0.75; for (const [y, w, d] of [[-2.7, 3.1, 2.2], [-1.7, 2.8, 1.9], [-0.62, 2.5, 1.7]]) k.box(0, y, z, w, 1.1, d, { r, j: 0.05, along: 'x', skip: 'y', top: 0.96 }); }
}

// The tall pole in the court of the monastery, on a stepped stone foot. The cloth on it belongs to the dressing.
export function pole(k, high, seed) {
  const r = rng(seed); k.finish({ moss: () => 0.2, wet: (x, y) => 0.6 * (1 - smooth(0, 0.3, y)), wash: () => 0.55 }).use('wall_rubble', 0.95); for (const [w, y, h] of [[1.7, 0.08, 0.4], [1.2, 0.4, 0.3]]) k.box(0, y, 0, w, h, w, { r, j: 0.05, skip: 'y', along: 'x' });
  k.finish().use('wood_log', 0.85); const lean = 0.1; for (let i = 0; i < 4; i++) k.pole([lean * i / 4, 0.3 + high * i / 4, 0], [lean * (i + 1) / 4, 0.3 + high * (i + 1) / 4, 0], 0.105 - i * 0.014, 0.091 - i * 0.014, { n: 7, cap: false, v0: i * 2 }); k.use('roof_rust', [1, 0.8, 0.42]); lathe(k, [[0.04, high + 0.25], [0.17, high + 0.33], [0.15, high + 0.42], [0.05, high + 0.48], [0.07, high + 0.6], [0.01, high + 0.85]], 7, { x: lean, rough: 0 });
}
