// The insides of the houses one can enter: smoky plaster, floor boards, beams, posts, a hearth, benches and shelves.
// Light is baked into every corner of the mesh: what falls in through the windows and the door, and nothing else.
import { FACE } from './arch-house.js';
import { cuts } from './arch-kit.js';
import { rng, lerp, clamp, smooth } from '../core/util.js';

// how much grey daylight reaches a place, 0..1
export function daylight(openings, low = 0.1, gain = 5) {
  return (x, y, z, mx, ny, mz, nx, nz) => { let e = low; for (const o of openings) { const dx = o.x - x, dy = o.y - y, dz = o.z - z, q = dx * dx + dy * dy + dz * dz + 0.12, l = Math.sqrt(q), a = (dx * nx + dy * ny + dz * nz) / l, b = -(dx * o.nx + dy * (o.ny || 0) + dz * o.nz) / l; if (b > 0) e += gain * o.k * o.area * Math.max(0, a * 0.85 + 0.15) * b / (Math.PI * q + o.area); } return Math.min(1, e); };
}
export const openingsOf = (P) => ['F', 'B', 'L', 'R'].flatMap((s) => P.open[s].filter((o) => o.kind === 'bars' || o.kind === 'door').map((o) => { const [, at, n] = FACE[s](P), c = at((o.u0 + o.u1) / 2, (o.v0 + o.v1) / 2, P.t * 0.6); return { x: c[0], y: c[1], z: c[2], nx: -n[0], nz: -n[2], area: (o.u1 - o.u0) * (o.v1 - o.v0), k: o.kind === 'door' ? 0.55 : 1 }; }));

const range = (a, b, step) => { const n = Math.max(1, Math.ceil((b - a) / step)); return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n)); };
export function floorOf(k, x0, x1, z0, z1, y, up, step = 0.8) { const xs = range(x0, x1, step), zs = range(z0, z1, step); for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) { const a = [xs[i], y, zs[j + 1]], b = [xs[i + 1], y, zs[j + 1]], c = [xs[i + 1], y, zs[j]], d = [xs[i], y, zs[j]], m = k.metres, uv = (p) => [p[2] / m, p[0] / m]; if (up) k.quad(a, b, c, d, { n: [0, 1, 0], uv: [...uv(a), ...uv(b), ...uv(c), ...uv(d)] }); else k.quad(d, c, b, a, { n: [0, -1, 0], uv: [...uv(d), ...uv(c), ...uv(b), ...uv(a)] }); } }
export function innerWalls(k, P, h, o = {}) { // the plastered faces seen from the room
  for (const s of 'FRLB') { const [half, at, n] = FACE[s](P), holes = P.open[s].filter((q) => q.kind === 'bars' || q.kind === 'door').map((q) => ({ u0: -q.u1, u1: -q.u0, v0: q.v0, v1: q.v1 })), e = half - P.t; k.panel(cuts(-e, e, holes.flatMap((q) => [q.u0, q.u1]), 0.95), cuts(0, h, [...holes.flatMap((q) => [q.v0, q.v1]), ...(o.rows || [])], 0.95), holes, (u, y) => at(-u, y, P.t), [-n[0], 0, -n[2]], { u0: o.u0 || 0 }); }
}

export function inside(k, P) {
  const r = rng(P.seed + 313), iw = P.hw - P.t, id = P.hd - P.t, h = P.h1, light = daylight(openingsOf(P)), solids = [], away = P.door.x > 0 ? -1 : 1, hx = away * iw * 0.42, hz = -id + 0.62;
  const sooty = (x, y, z) => clamp(smooth(1.3, 3, y) * 0.75 + 0.9 * (1 - smooth(0.3, 1.5, Math.hypot(x - hx, (z - hz) * 0.8))) * smooth(-0.2, 0.4, y)), dirty = { moss: light, wet: sooty }, plain = { moss: light };
  k.finish(dirty).use('wall_mud', 0.95); innerWalls(k, P, h);
  k.finish({ moss: light, wet: (x, y, z) => 0.8 * (1 - smooth(0.5, 1.3, Math.hypot(x - hx, z - hz))) + 0.25 }).use('wood_dark', 1.15); floorOf(k, -iw, iw, -id, id, 0, true);
  k.finish({ moss: light, wet: () => 0.55 }).use('wood_dark', 0.8); floorOf(k, -iw, iw, -id, id, h, false, 1.1);
  // beam, posts with carved heads, joists
  const by = h - 0.27; k.finish({ moss: light, wet: () => 0.35 }).use('wood_beam', 0.72); k.box(0, by, 0, iw * 2 - 0.02, 0.2, 0.19, { r, j: 0.02, along: 'x', skip: 'xX' });
  for (let x = -iw + 0.3; x < iw - 0.1; x += 0.62 + r() * 0.12) { k.use('wood_log', 0.55 + r() * 0.2); k.pole([x, h - 0.07, -id], [x + (r() - 0.5) * 0.06, h - 0.07, id], 0.065 + r() * 0.012, 0.06, { n: 5, cap: false, u0: r() }); }
  const posts = P.w > 12 ? [-0.5, 0, 0.5] : P.w > 9.8 ? [-0.36, 0.36] : [away * 0.02]; for (const f of posts) { const x = f * iw; k.use('wood_beam', 0.85); k.box(x, (by - 0.24) / 2, 0, 0.17, by - 0.22, 0.17, { r, j: 0.03 }); k.box(x, by - 0.16, 0, 0.78, 0.13, 0.18, { r, j: 0.03, along: 'x' }); k.box(x, 0.04, 0, 0.3, 0.1, 0.3, { r, j: 0.06 }); solids.push({ x, z: 0, hw: 0.1, hd: 0.1, y0: 0, y1: h, thin: true }); }
  // hearth: three low walls of stone, clay and ash
  k.finish({ moss: light, wet: () => 0.75 }); for (const [x, z, w, d] of [[hx - 0.46, hz, 0.2, 0.86], [hx + 0.46, hz, 0.2, 0.86], [hx, hz - 0.36, 0.8, 0.2]]) k.box(x, 0.13, z, w, 0.28, d, { r, j: 0.07, skip: 'y', ...void k.use('wall_rock', 0.8) }); k.use('wall_earth', 0.55); k.quad([hx - 0.42, 0.05, hz + 0.44], [hx + 0.42, 0.05, hz + 0.44], [hx + 0.42, 0.07, hz - 0.3], [hx - 0.42, 0.07, hz - 0.3]); for (let i = 0; i < 4; i++) { const a = r() * 3; k.use('wood_log', 0.3); k.pole([hx - Math.cos(a) * 0.22, 0.09, hz + Math.sin(a) * 0.2], [hx + Math.cos(a) * 0.22, 0.13, hz - Math.sin(a) * 0.2], 0.03, 0.02, { n: 4 }); } solids.push({ x: hx, z: hz, hw: 0.55, hd: 0.45, y0: 0, y1: 0.42 });
  // a bench under the windows, shelves on the back wall, a low bed of boards
  k.finish(plain); const plank = (x, y, z, w, t, d, g) => { k.use('wood_plank', g || 0.75); k.box(x, y, z, w, t, d, { r, j: 0.03, along: w > d ? 'x' : 'z', u0: Math.floor(r() * 5) * 0.2 + 0.01 }); };
  const a = away > 0 ? P.door.x + P.door.w / 2 + 0.55 : -iw + 0.05, b = away > 0 ? iw - 0.05 : P.door.x - P.door.w / 2 - 0.55, bl = Math.min(b - a, 4.6), bx = away > 0 ? b - bl / 2 : a + bl / 2; if (bl > 1.2) { plank(bx, 0.43, id - 0.27, bl, 0.05, 0.46); plank(bx, 0.22, id - 0.08, bl, 0.36, 0.03, 0.5); for (const e of [-1, 0, 1]) plank(bx + e * (bl / 2 - 0.12), 0.2, id - 0.28, 0.07, 0.4, 0.36, 0.6); solids.push({ x: bx, z: id - 0.27, hw: bl / 2, hd: 0.24, y0: 0, y1: 0.55 }); }
  const sx = -away * Math.min(iw * 0.45, iw - 1.3), sl = 2.1; for (const y of [0.55, 1.05, 1.55]) plank(sx, y, -id + 0.17, sl, 0.035, 0.3); for (const e of [-1, 0.1, 1]) plank(sx + e * sl / 2, 0.86, -id + 0.17, 0.045, 1.72, 0.3, 0.6); solids.push({ x: sx, z: -id + 0.17, hw: sl / 2 + 0.03, hd: 0.17, y0: 0, y1: 1.75 });
  const cx = -away * (iw - 0.5); if (P.d > 5.7) { plank(cx, 0.36, 0.35, 0.86, 0.06, 1.95, 0.7); for (const e of [-1, 1]) plank(cx, 0.17, 0.35 + e * 0.86, 0.8, 0.32, 0.07, 0.55); solids.push({ x: cx, z: 0.35, hw: 0.44, hd: 0.98, y0: 0, y1: 0.5 }); }
  return { solids, hearth: [hx, hz], light };
}
