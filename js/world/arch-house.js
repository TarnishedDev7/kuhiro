// The stone houses of the upper Khumbu. plan() decides everything about a house from its entry in village.json,
// the build functions turn that plan into geometry: near, far, inside, and the shape that throws the shadow.
import { cuts } from './arch-kit.js';
import { rng, lerp, clamp, smooth, noise3, TAU } from '../core/util.js';

// What makes each house different. lime: how much whitewash is left below and above. roof: slate shake plank tin blue green rust
const STYLE = {
  h1: { stone: 'wall_rubble', lime: [0.05, 0.86], roof: 'blue', trim: 'blue', door: -0.45, wins: 4, wood: 0.5, dung: 1 },
  h2: { stone: 'wall_block', lime: [0.12, 0.95], roof: 'plank', trim: 'green', door: 0.42, wins: 5, bench: 1, wood: -0.55, name: 'The long house' },
  h3: { stone: 'wall_rubble', roof: 'shake', door: 0.1, wide: 1, leanto: 1 },
  h4: { stone: 'wall_dry', lime: [0.5, 0.88], roof: 'rust', trim: 'brown', door: -0.5, wins: 5, bench: 1, dung: 1, name: 'House with the rusty roof' },
  h5: { stone: 'wall_block', lime: [0.78, 0.8], roof: 'slate', trim: 'red', door: 0.3, wins: 2, wood: -0.6 },
  h6: { stone: 'wall_dry', lime: [0, 0.6], roof: 'slate', trim: 'blue', door: 0.48, wins: 4, wood: -0.4, ladder: 1, name: 'House on the square' },
  lodge: { stone: 'wall_block', lime: [0.85, 0.95], roof: 'green', trim: 'green', door: -0.12, wins: 7, bench: 1, wood: 0.72, name: 'The lodge' },
  h7: { stone: 'wall_rubble', lime: [0, 0.92], roof: 'tin', trim: 'blue', door: -0.42, wins: 5, wood: 0.5, name: 'House above the bend' },
  h8: { stone: 'wall_dry', roof: 'plank', door: -0.2, wide: 1 },
  h9: { stone: 'wall_rubble', lime: [0.45, 0.45], roof: 'shake', trim: 'brown', door: -0.35, wins: 2, bricked: 1, dung: 1 },
  h10: { stone: 'wall_block', lime: [0.02, 0.78], roof: 'blue', trim: 'brown', door: 0.36, wins: 4, bench: 1, name: 'House with the blue roof' },
  h11: { stone: 'wall_dry', lime: [0.55, 0.55], roof: 'rust', trim: 'green', door: 0.4, wins: 2, leanto: 1 },
  h13: { stone: 'wall_rubble', roof: 'slate', trim: 'brown', door: -0.3, wins: 2, wood: 0.5 },
  h15: { stone: 'wall_dry', lime: [0.3, 1], roof: 'slate', trim: 'red', door: -0.36, wins: 5, bench: 1, wood: 0.45, ladder: 1, name: 'The old house' },
  h16: { stone: 'wall_block', lime: [0.62, 0.62], roof: 'tin', trim: 'blue', door: 0.25, wins: 2, dung: 1 },
  h17: { stone: 'wall_rubble', lime: [0, 0.82], roof: 'shake', trim: 'green', door: 0.46, wins: 4, wood: -0.5, name: 'The upper house' },
  h18: { stone: 'wall_dry', lime: [0.35, 0.35], roof: 'plank', trim: 'brown', door: -0.4, wins: 2, bricked: 1 },
  h19: { stone: 'wall_rubble', roof: 'plank', door: 0.25, wide: 1, broken: 1 },
  h20: { stone: 'wall_block', lime: [0.08, 0.88], roof: 'green', trim: 'blue', door: 0.45, wins: 4, dung: 1 },
  h21: { stone: 'wall_dry', lime: [0.5, 0.5], roof: 'slate', trim: 'brown', door: -0.4, wins: 1, bench: 1, name: 'The small house' },
  h22: { stone: 'wall_rubble', roof: 'tin', trim: 'red', door: 0.35, wins: 1, wood: -0.4 },
  h23: { stone: 'wall_dry', roof: 'shake', door: -0.15, wide: 1 },
  h24: { stone: 'wall_block', lime: [0.42, 0.42], roof: 'rust', trim: 'brown', door: 0.3, wins: 2 },
};
export const PAINT = { blue: [0.62, 0.85, 1.05], green: [0.66, 0.9, 0.7], brown: [1, 0.8, 0.62], red: [1.05, 0.55, 0.45], grey: [0.95, 0.93, 0.88] };
const DOOR = { w: 1.25, h: 2.35 };
const TIN = { tin: ['roof_tin', [1, 1, 1]], blue: ['roof_blue', [1, 1, 1]], rust: ['roof_rust', [1, 1, 1]], green: ['roof_tin', [0.62, 0.86, 0.68]] };

export function plan(h) {
  const st = { stone: 'wall_dry', lime: [0, 0], roof: 'slate', trim: 'brown', door: 0, wins: 2, ...STYLE[h.id] }, r = rng(h.seed * 977 + 5), two = h.floors > 1, barn = h.kind === 'barn', hw = h.w / 2, hd = h.d / 2, t = h.enter ? 0.52 : 0.45;
  const h1 = h.enter ? 3 + r() * 0.06 : two ? 2.2 + r() * 0.2 : barn ? 2 + r() * 0.2 : 2.3 + r() * 0.2, h2 = two ? 2.05 + r() * 0.2 : 0.12, eave = h1 + (two ? 0.2 + h2 : h2), rise = hd * (0.33 + r() * 0.1), P = { ...h, st, two, barn, hw, hd, t, h1, eave, rise, oe: 0.48 + r() * 0.18, og: 0.34 + r() * 0.2, seed: h.seed };
  P.lean = [(r() - 0.5) * 0.022, (r() - 0.5) * 0.016]; P.sag = (0.06 + r() * 0.13) * (h.w / 9); P.tilt = (r() - 0.5) * 0.1; if (h.enter) P.lean = P.lean.map((q) => q * 0.4);
  // openings of every wall, u runs to the right as seen from outside
  const open = P.open = { F: [], B: [], L: [], R: [] }, add = (s, u, w, v0, v1, kind, o = {}) => { open[s].push({ u0: u - w / 2, u1: u + w / 2, v0, v1, kind, ...o }); };
  const dw = h.enter ? DOOR.w : st.wide ? 1.35 : 0.95, dh = h.enter ? DOOR.h : st.wide ? 1.7 : 1.72 + r() * 0.08, dx = clamp(st.door * hw, -hw + t + dw / 2 + 0.25, hw - t - dw / 2 - 0.25); P.door = { x: dx, w: dw, h: dh }; add('F', dx, dw, 0, dh, 'door');
  const free = (list, u, w) => list.every((o) => u + w / 2 + 0.3 < o.u0 || u - w / 2 - 0.3 > o.u1);
  if (h.enter) { // real windows, wide enough to light the room
    const w = 0.95; for (const u of (h.w > 9.8 ? [-0.62, -0.2, 0.22, 0.62] : [-0.5, 0.02, 0.5]).map((q) => q * (hw - 0.4) + (r() - 0.5) * 0.3)) if (free(open.F, u, w)) add('F', u, w, 0.95 + r() * 0.08, 1.95 + r() * 0.08, 'bars'); if (h.d > 5.5) add(dx > 0 ? 'L' : 'R', (r() - 0.5) * 0.8, 0.8, 1.05, 1.9, 'bars');
  } else if (!two && !barn) { for (let i = 0; i < 6 && open.F.length < st.wins + 1; i++) { const u = lerp(-0.62, 0.62, (i * 0.37 + r() * 0.2) % 1) * hw; if (free(open.F, u, 0.9)) add('F', u, 0.82 + r() * 0.14, 0.95 + r() * 0.1, 1.85 + r() * 0.12, st.bricked && open.F.length === 2 ? 'brick' : 'win'); } }
  else if (two) { const u = dx > 0 ? -0.35 * hw : 0.4 * hw; add('F', u, 0.5, 1.05, 1.55, 'slit'); } else add('F', dx > 0 ? -0.5 * hw : 0.55 * hw, 0.4, 1.1, 1.45, 'slit');
  if (two) { const n = st.wins, y = h1 + 0.2 + 0.62, gap = (h.w - 1.5) / n; for (let i = 0; i < n; i++) add('F', (i - (n - 1) / 2) * gap + (r() - 0.5) * 0.18, 0.86 + r() * 0.16, y + (r() - 0.5) * 0.07, y + 1.08 + (r() - 0.5) * 0.12, r() < 0.08 ? 'brick' : 'win'); for (const s of ['L', 'R']) if (r() < 0.6) add(s, (r() - 0.5) * 1.4, 0.8, y, y + 0.95, 'win'); }
  if (!barn && r() < 0.4) add('B', (r() - 0.5) * h.w * 0.5, 0.45, (two ? h1 + 0.9 : 1.2), (two ? h1 + 1.4 : 1.65), 'slit');
  for (const l of Object.values(open)) for (const o of l) o.win = Math.floor(r() * 8);
  return P;
}

// ---- how a house is bent, darkened and stained
export function skin(P) {
  const { hw, hd, eave, rise, seed } = P, [lx, lz] = P.lean, amp = P.enter ? 0.03 : 0.055, sx = seed * 3.7;
  const warp = (p) => {
    const [x, y, z] = p, w = amp * smooth(-0.3, 1, y);
    p[0] = x * (1 - 0.012 * y / hw) + lx * y + noise3(x * 0.42 + sx, y * 0.55, z * 0.42) * w; p[2] = z * (1 - 0.014 * y / hd) + lz * y + noise3(x * 0.42, y * 0.55 + sx, z * 0.42 + 9) * w;
    p[1] = y - (P.sag * Math.max(0, 1 - (x / (hw + 0.5)) ** 2) + P.tilt * (x / hw) * 0.5 + noise3(x * 0.8 + sx, 3, z * 0.5) * 0.03) * smooth(P.enter ? P.h1 + 0.3 : 1.4, eave + 0.2, y);
  };
  const [lo, hi] = P.st.lime, washed = (x, y, z, nx, ny, nz) => { if (ny < -0.5) return 0; const k = lerp(lo, hi, smooth(P.h1 - 0.3, P.h1 + 0.4, y)) * smooth(-0.1, 0.55, y); return k * (nz < -0.5 ? 0.4 : Math.abs(nx) > 0.5 ? 0.88 : 1); };
  return {
    warp, wash: hi + lo > 0 ? washed : null,
    shade: (x, y, z, nx, ny) => (Math.abs(ny) > 0.6 ? 0.8 : (1 - 0.42 * smooth(eave - 1.05, eave + 0.05, y) * (1 - smooth(eave + 0.1, eave + rise, y))) * (0.8 + 0.2 * smooth(-0.3, 0.8, y))),
    wet: (x, y, z, nx, ny, nz) => clamp(1 - smooth(0.02, 0.75 + 0.3 * noise3(x, seed, z), y)) * 0.95 + (nz > 0.5 ? 0.22 * smooth(eave - 0.7, eave, y) : 0),
    moss: (x, y, z, nx, ny, nz) => clamp(-nz * 0.7 + 0.1) * (1 - smooth(0.4, 2.8, y)) * 0.85 + clamp(ny) * 0.4,
  };
}

// ---- outside
const FACE = { // the four walls: place of (u, y) at depth d behind the outer face, and the way they look
  F: (P) => [P.hw, (u, y, d = 0) => [u, y, P.hd - d], [0, 0, 1]], B: (P) => [P.hw, (u, y, d = 0) => [-u, y, d - P.hd], [0, 0, -1]],
  R: (P) => [P.hd, (u, y, d = 0) => [P.hw - d, y, -u], [1, 0, 0]], L: (P) => [P.hd, (u, y, d = 0) => [d - P.hw, y, u], [-1, 0, 0]],
};

export function outside(k, P, base, far = false) {
  const S = skin(P), r = rng(P.seed + 71), { st, eave, rise, hd } = P, bot = Math.min(-0.3, base - 0.35), stoneTint = 0.94 + r() * 0.16, mid = P.two ? [P.h1 - 0.3, P.h1 + 0.35] : [];
  for (const s of 'FRLB') {
    const [half, at, n] = FACE[s](P), O = far ? [] : P.open[s], ue = [], ve = [0.05, 0.8, ...mid, eave - 0.6]; for (const o of O) { ue.push(o.u0, o.u1); ve.push(o.v0, o.v1); }
    k.finish(S).use(st.stone, stoneTint); const us = cuts(-half, half, ue, far ? 5 : 1.7), vs = cuts(bot, eave, ve, far ? 4 : 1.6), uv = { u0: r() * 5, v0: r() * 5 }; k.panel(us, vs, O, at, n, uv);
    if (s === 'R' || s === 'L') { // the gable
      const N = far ? 1 : 3, vg = Array.from({ length: N + 1 }, (_, i) => eave + rise * i / N * 1.02), boards = (st.roof === 'plank' || st.roof === 'shake') && P.seed % 3 === 0; if (boards) { k.use('wood_plank', 0.75); k.wash = null; }
      k.panel(far ? [-hd, hd] : cuts(-hd, hd, [], 1.6), vg, [], (u, y) => { const w = u * (1 - (y - eave) / (rise * 1.02)); return [...at(w, y), w]; }, n, uv);
    }
    if (far) for (const o of P.open[s]) flatOpening(k, P, o, at, n); else for (const o of O) opening(k, P, S, o, at, n, r);
  }
  if (!far) corners(k, P, S, r, base);
  roof(k, P, S, r, far); if (!far) extras(k, P, S, rng(P.seed + 5), base);
}
function flatOpening(k, P, o, at, n) { const f = (u, y) => at(u, y, -0.03), door = o.kind === 'door'; if (o.kind === 'brick') return; k.finish({ warp: k.warp }).use(door ? 'wood_dark' : 'wood_win_a', door ? 0.55 : 1); k.quad(f(o.u0, o.v0), f(o.u1, o.v0), f(o.u1, o.v1), f(o.u0, o.v1), { n, uv: door ? null : windowUV(o) }); }
const windowUV = (o) => { const i = o.win % 4, u = (i % 2) * 0.5, v = i < 2 ? 0.5 : 0; return [u + 0.004, v + 0.004, u + 0.496, v + 0.004, u + 0.496, v + 0.496, u + 0.004, v + 0.496]; };

// a hole in the wall with real depth, and what fills it
function opening(k, P, S, o, at, n, r) {
  const { u0, u1, v0, v1, kind } = o, deep = kind === 'bars' || (kind === 'door' && P.enter) ? P.t : kind === 'brick' ? 0.1 : 0.2 + r() * 0.05, w = u1 - u0, paint = PAINT[P.st.trim], q = (a, b, c, d) => k.quad(a, b, c, d);
  k.finish({ ...S, shade: () => 0.62 }).use(P.st.stone, 1);
  q(at(u0, v0), at(u0, v0, deep), at(u0, v1, deep), at(u0, v1)); q(at(u1, v0, deep), at(u1, v0), at(u1, v1), at(u1, v1, deep)); k.finish({ warp: S.warp }).use('wall_slab', 0.75); q(at(u0, v0), at(u1, v0), at(u1, v0, deep), at(u0, v0, deep)); k.use('wood_beam', 0.38); q(at(u0, v1, deep), at(u1, v1, deep), at(u1, v1), at(u0, v1));
  const local = (uc, yc, d, su, sy, sd, opt) => { const c = at(uc, yc, d), side = Math.abs(n[0]) > 0.5; k.box(c[0], c[1], c[2], side ? sd : su, sy, side ? su : sd, { r, j: 0.05, along: side ? 'z' : 'x', ...opt }); }, up = { along: 'y' };
  const beam = (tint) => k.use('wood_beam', tint);
  if (kind === 'brick') { k.finish(S).use('wall_rubble', 0.85); k.quad(at(u0, v0, deep), at(u1, v0, deep), at(u1, v1, deep), at(u0, v1, deep), { n, u0: r() * 3, v0: r() * 3 }); beam(0.7); local((u0 + u1) / 2, v1 + 0.06, 0.03, w + 0.36, 0.13, 0.12, { skip: 'z' }); return; }
  beam(0.75); local((u0 + u1) / 2, v1 + 0.075, 0.05, w + 0.42 + r() * 0.16, 0.15, 0.2, { rz: (r() - 0.5) * 0.02 }); // lintel
  if (kind === 'slit') { k.use('wood_dark', 0.18); k.quad(at(u0, v0, deep), at(u1, v0, deep), at(u1, v1, deep), at(u0, v1, deep), { n }); beam(0.6); local((u0 + u1) / 2, (v0 + v1) / 2, 0.12, 0.05, v1 - v0, 0.05, up); return; }
  if (kind === 'door') {
    beam(0.62); for (const s of [-1, 1]) local(s < 0 ? u0 + 0.05 : u1 - 0.05, v1 / 2, deep - 0.05, 0.11, v1, 0.12, up); local((u0 + u1) / 2, v1 - 0.05, deep - 0.05, w, 0.1, 0.12, {});
    if (P.enter) return; const door = P.seed % 4 === 0 ? [paint[0] * 0.72, paint[1] * 0.72, paint[2] * 0.72] : 0.52 + r() * 0.2; k.use('wood_plank', door); const m = 0.1; k.quad(at(u0 + m, 0, deep), at(u1 - m, 0, deep), at(u1 - m, v1 - m, deep), at(u0 + m, v1 - m, deep), { n, u0: r() * 4, v0: r() * 4 }); beam(0.5); for (const y of [0.35, v1 - 0.45]) local((u0 + u1) / 2, y, deep - 0.03, w - 0.24, 0.1, 0.04, {}); return;
  }
  const mid = (u0 + u1) / 2, h = v1 - v0;
  if (kind === 'win') { k.use(o.win < 4 ? 'wood_win_a' : 'wood_win_b', 1); k.quad(at(u0, v0, deep), at(u1, v0, deep), at(u1, v1, deep), at(u0, v1, deep), { n, uv: windowUV(o) }); }
  else { // an open lattice you can look through
    k.finish({ warp: S.warp }).use('wood_beam', [paint[0] * 0.66, paint[1] * 0.66, paint[2] * 0.66]); const d = 0.14; for (const s of [-1, 1]) local(s < 0 ? u0 + 0.045 : u1 - 0.045, (v0 + v1) / 2, d, 0.09, h, 0.08, up); for (const y of [v0 + 0.045, v1 - 0.045]) local(mid, y, d, w - 0.18, 0.09, 0.08, {});
    for (let i = 1; i < 3; i++) local(u0 + w * i / 3, (v0 + v1) / 2, d, 0.045, h - 0.18, 0.045, up); local(mid, v0 + h * 0.62, d - 0.01, w - 0.18, 0.045, 0.045, {});
  }
  const c = [paint[0] * 0.8, paint[1] * 0.8, paint[2] * 0.8]; k.use('wood_beam', c); local(mid, v0 - 0.035, 0.03, w + 0.24, 0.07, 0.2, {}); // sill
  if (kind === 'win' && P.two && P.seed % 5 !== 1) { k.use('wood_beam', [c[0] * 1.1, c[1] * 1.1, c[2] * 1.1]); local(mid, v1 + 0.2, 0, w + 0.5, 0.1, 0.24, { skip: '' }); k.use('wood_beam', [0.95, 0.88, 0.78]); local(mid, v1 + 0.28, -0.04, w + 0.6, 0.06, 0.3, {}); } // the little carved roof over an upstairs window
}

// corner stones, long and short in turn, some standing proud of the wall
function corners(k, P, S, r, base) {
  const { hw, hd, eave } = P, white = S.wash; for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    let long = r() < 0.5; for (let y = Math.max(base, -0.6) + r() * 0.2; y < eave - 0.35;) {
      const h = 0.2 + r() * 0.2; if (r() < (sz > 0 ? 0.62 : 0.4)) { const a = long ? 0.42 + r() * 0.26 : 0.24 + r() * 0.1, b = long ? 0.24 + r() * 0.08 : 0.4 + r() * 0.2, o = 0.02 + r() * 0.045, w = white ? clamp(white(sx * hw, y, sz * hd, 0, 0, 1) * 1.3 - 0.25) : 0, g = (0.86 + r() * 0.3) * (1 - w) + 1.75 * w * (0.9 + r() * 0.1);
        k.finish({ warp: S.warp, shade: S.shade, wet: S.wet, moss: S.moss }).use('wall_rock', [g, g * 0.985, g * (w ? 0.95 : 0.96)]); k.box(sx * (hw + o - a / 2), y + h / 2, sz * (hd + o - b / 2), a, h, b, { r, j: 0.09, skip: (sx > 0 ? 'x' : 'X') + (sz > 0 ? 'z' : 'Z'), along: 'x' }); }
      y += h + 0.03; long = !long; }
  }
}

// ---- roofs. A point of a slope: side 1 is the front, z the distance from the ridge line, up the height above the rafters
const slope = (P) => { const q = P.rise / P.hd, l = Math.hypot(1, q), ny = 1 / l, nz = q / l; return { l, ny, nz, at: (s, x, z, up = 0) => [x, P.eave + P.rise - z * q + 0.05 + up * ny, s * (z + up * nz)] }; };
function sheet(k, sl, s, x0, x1, z0, z1, up0, up1, th, o = {}) { // one plate on a slope: z0 its lower edge, z1 its upper; ends: draw the narrow ends too
  const A = s > 0 ? x0 : x1, B = s > 0 ? x1 : x0, a = sl.at(s, A, z0 + (o.da || 0), up0), b = sl.at(s, B, z0 + (o.db || 0), up0), c = sl.at(s, B, z1, up1), d = sl.at(s, A, z1, up1), n = [0, sl.ny, s * sl.nz], uv = { n, u0: o.u0 || 0, v0: o.v0 || 0 }; k.quad(a, b, c, d, uv);
  if (!th) return; const t = k.tint.slice(); for (let i = 0; i < 3; i++) k.tint[i] *= 0.5; const lo = (p) => [p[0], p[1] - th * sl.ny, p[2] - s * th * sl.nz], a1 = lo(a), b1 = lo(b); k.quad(a1, b1, b, a, { u0: uv.u0, v0: uv.v0 }); if (o.ends !== false) { if (s > 0 ? o.right : o.left) k.quad(b1, lo(c), c, b); if (s > 0 ? o.left : o.right) k.quad(lo(d), a1, a, d); } for (let i = 0; i < 3; i++) k.tint[i] = t[i];
}
function roof(k, P, S, r, far) {
  const { st, hw, hd, oe, og } = P, sl = slope(P), W = hw + og, Z = hd + oe, bare = { warp: S.warp }, up = { ...bare, moss: (x, y, z, nx, ny, nz) => clamp(-nz * 1.6) * 0.42 + 0.12, wet: (x, y, z) => 0.35 * smooth(Z * 0.6, Z, Math.abs(z)) }, kind = st.roof, tin = TIN[kind];
  k.finish(up);
  if (far) { const [n, t] = tin || [kind === 'plank' ? 'wood_plank' : kind === 'shake' ? 'roof_shake' : 'roof_slate', [1, 1, 1]]; k.use(n, t); for (const s of [1, -1]) for (let i = 0; i < 4; i++) sheet(k, sl, s, lerp(-W, W, i / 4), lerp(-W, W, (i + 1) / 4), Z, 0, 0.09, 0.09, 0.1, { ends: false, u0: i * W / 2 / k.metres }); under(k, P, sl, W, Z, bare); return; }
  under(k, P, sl, W, Z, bare); timbers(k, P, sl, r, bare); k.finish(up);
  const hole = st.broken ? [0.1 * W, 0.6 * W] : null;
  if (tin) {
    const [name, c] = tin, w = 0.8, n = Math.ceil(2 * W / w), rows = Z * sl.l > 3 ? 2 : 1;
    for (const s of [1, -1]) for (let q = 0; q < rows; q++) for (let i = 0; i < n; i++) {
      const x0 = -W + i * (2 * W / n) - 0.03, x1 = x0 + 2 * W / n + 0.06, odd = r(), other = odd < 0.06 ? 'roof_rust' : odd < 0.1 ? 'roof_tin' : name, g = 0.82 + r() * 0.3, z0 = q ? Z * 0.5 + 0.08 : Z + (r() - 0.5) * 0.1, z1 = q || rows === 1 ? 0 : Z * 0.5, lift = r() < 0.12 ? 0.05 + r() * 0.05 : 0;
      k.use(other, other === name ? [c[0] * g, c[1] * g, c[2] * g] : g); const e = 0.02 + (i & 1) * 0.012 + q * 0.014; sheet(k, sl, s, x0, x1, z0, z1, e + lift, e, 0.018, { u0: r() * 3, v0: r() * 3, da: (r() - 0.5) * 0.05, db: (r() - 0.5) * 0.05, left: i === 0, right: i === n - 1 });
    }
    k.use(name === 'roof_blue' ? 'roof_tin' : name, [c[0] * 0.9, c[1] * 0.9, c[2] * 0.9]); for (const s of [1, -1]) for (let i = 0; i < 4; i++) sheet(k, sl, s, lerp(-W, W, i / 4) - 0.04, lerp(-W, W, (i + 1) / 4) + 0.04, 0.24, -0.01, 0.05 + (i & 1) * 0.01, 0.06, 0, { u0: r() * 3, v0: r() * 3 });
  } else if (kind === 'plank') {
    const w = 0.56, n = Math.ceil(2 * W / w), rows = Math.max(2, Math.round(Z * sl.l / 1.35));
    for (const s of [1, -1]) for (let q = 0; q < rows; q++) for (let i = 0; i < n; i++) {
      const x0 = -W + i * (2 * W / n) + (r() - 0.5) * 0.05, x1 = x0 + 2 * W / n + 0.02; if (hole && s > 0 && x0 > hole[0] && x1 < hole[1] && q > 0) continue; if (r() < 0.025) continue; const z0 = lerp(Z, 0, q / rows) + 0.07 + (r() - 0.5) * 0.16, z1 = lerp(Z, 0, (q + 1) / rows), g = 0.72 + r() * 0.5, e = 0.05 + (i & 1) * 0.015; k.use('wood_plank', [g * 1.02, g, g * 0.95]);
      sheet(k, sl, s, x0, x1, z0, z1 - 0.05, e + 0.045, e, 0.04, { u0: Math.floor(r() * 5) * 0.2 + 0.01, v0: r() * 3, da: (r() - 0.5) * 0.09, db: (r() - 0.5) * 0.09, left: r() < 0.5 || i === 0, right: r() < 0.5 || i === n - 1 });
    }
    k.use('wood_plank', 0.8); for (const s of [1, -1]) for (let i = 0; i < 5; i++) sheet(k, sl, s, lerp(-W, W, i / 5) - 0.05, lerp(-W, W, (i + 1) / 5) + 0.05, 0.22, -0.02, 0.11, 0.12, 0.03, { turn: 1, u0: r(), v0: r() });
  } else {
    const name = kind === 'shake' ? 'roof_shake' : 'roof_slate', g0 = 0.95 + r() * 0.14, n = Math.ceil(2 * W / 1.8); k.use(name, g0); const v = r() * 3; // the photographed roof, with loose pieces at the edges and here and there
    for (const s of [1, -1]) for (let i = 0; i < n; i++) sheet(k, sl, s, lerp(-W, W, i / n), lerp(-W, W, (i + 1) / n), Z - 0.06, 0, 0.05, 0.05, 0.05, { u0: (lerp(-W, W, i / n) + 20) * (s > 0 ? 1 : -1) / k.metres, v0: v, ends: false });
    const piece = (s, x, z, w, l, e) => { const g = 0.72 + r() * 0.5; if (kind === 'shake') k.use('wood_plank', [g, g * 0.98, g * 0.92]); else k.use('wall_slab', [g * 0.92, g * 0.94, g * 0.97]); sheet(k, sl, s, x - w / 2, x + w / 2, z, z - l, e + 0.025, e, 0.035, { u0: r() * 5, v0: r() * 5, da: (r() - 0.5) * 0.09, db: (r() - 0.5) * 0.09, left: true, right: true }); };
    for (const s of [1, -1]) { for (let x = -W; x < W;) { const w = 0.36 + r() * 0.34; piece(s, x + w / 2, Z + 0.02 + r() * 0.1, w + 0.02, 0.5 + r() * 0.2, 0.05 + r() * 0.02); x += w; } for (const e of [-1, 1]) for (let z = Z - 0.35; z > 0.2; z -= 0.4 + r() * 0.2) piece(s, e * (W - 0.12 + r() * 0.08), z, 0.4 + r() * 0.2, 0.55, 0.055); for (let i = 0; i < hw * 1.3; i++) piece(s, (r() - 0.5) * 2 * W * 0.9, 0.5 + r() * (Z - 1), 0.4 + r() * 0.3, 0.5, 0.055 + r() * 0.03); }
    for (let x = -W; x < W;) { const w = 0.5 + r() * 0.4; for (const s of [1, -1]) piece(s, x + w / 2, 0.24 + r() * 0.05, w, 0.26, 0.085 + r() * 0.02); x += w; }
  }
  load(k, P, sl, r, W, Z, bare, kind);
}
// what one sees from below: boards, darkened by smoke
function under(k, P, sl, W, Z, bare) { k.finish(bare).use('wood_dark', 0.62); for (const s of [1, -1]) for (let i = 0; i < 2; i++) { const x0 = lerp(-W, W, i / 2) + (i ? 0 : 0.02), x1 = lerp(-W, W, (i + 1) / 2) - (i ? 0.02 : 0), a = sl.at(s, x0, Z - 0.07, -0.02), b = sl.at(s, x1, Z - 0.07, -0.02), c = sl.at(s, x1, 0, -0.02), d = sl.at(s, x0, 0, -0.02); if (s > 0) k.quad(b, a, d, c); else k.quad(a, b, c, d); } }
function timbers(k, P, sl, r, bare) {
  const { hw, hd, oe, og } = P, n = Math.round(P.w / 0.85); k.finish({ ...bare, shade: (x, y, z) => lerp(0.5, 0.95, smooth(hd, hd + oe, Math.abs(z))) });
  for (const s of [1, -1]) for (let i = 0; i <= n; i++) { const x = lerp(-hw + 0.08, hw - 0.08, i / n) + (r() - 0.5) * 0.16, q = 0.042 + r() * 0.02; k.use('wood_log', 0.75 + r() * 0.3); k.pole(sl.at(s, x, hd - 0.12, -0.05), sl.at(s, x + (r() - 0.5) * 0.05, hd + oe - 0.1 - r() * 0.12, -0.05), q, q * 0.9, { n: 4, cap: 'end', u0: r() * 3 }); }
  k.finish(bare); for (const e of [1, -1]) for (const [s, z] of [[1, 0.05], [1, hd * 0.52], [-1, hd * 0.52], [1, hd + 0.05], [-1, hd + 0.05]]) { k.use('wood_beam', 0.6 + r() * 0.2); k.pole(sl.at(s, e * (hw - 0.15), z, -0.09), sl.at(s, e * (hw + og - 0.06 - r() * 0.1), z, -0.09), 0.075 + r() * 0.02, 0.07, { n: 4, cap: 'end' }); }
}
// poles and stones that keep the roof on when the wind blows
function load(k, P, sl, r, W, Z, bare, kind) {
  const top = kind === 'plank' ? 0.13 : 0.1; for (const s of [1, -1]) { const rows = [0.86, 0.45]; for (const f of rows) { const z = Z * f; k.finish(bare); if (kind !== 'slate') { let x = -W + 0.1 + r() * 0.4; while (x < W - 1.2) { const l = Math.min(W - 0.1 - x, 2.2 + r() * 2.4); k.use('wood_log', 0.8 + r() * 0.3); k.pole(sl.at(s, x, z + (r() - 0.5) * 0.12, top + 0.02), sl.at(s, x + l, z + (r() - 0.5) * 0.12, top + 0.03), 0.045, 0.035, { n: 4 }); x += l - 0.2 + (r() < 0.3 ? 0.9 : 0); } }
    for (let x = -W + 0.3 + r() * 0.8; x < W - 0.2; x += 0.7 + r() * 1.5) { const a = 0.16 + r() * 0.2, p = sl.at(s, x, z - 0.12 - r() * 0.1, top + a * 0.22); k.stone(p[0], p[1], p[2], a * (1 + r() * 0.6), a * 0.62, a * (0.8 + r() * 0.4), r, { rx: s * 0.33 }); } } }
}

// ---- what stands and hangs around the house
function extras(k, P, S, r, base) {
  const { st, hw, hd, eave } = P, ground = Math.min(0, base + 0.25), wood = (x0, w, top) => { // split firewood under the eaves
    let x = x0; k.finish({ wet: (x, y) => 0.7 * (1 - smooth(ground, ground + 0.4, y)) }); while (x < x0 + w - 0.2) { const q = Math.min(0.5 + r() * 0.4, x0 + w - x), h = top * (0.78 + r() * 0.25), d = 0.5 + r() * 0.1; k.use('wood_ends', 0.85 + r() * 0.15); const z = hd + 0.03 + d; k.quad([x, ground, z], [x + q, ground, z], [x + q, h, z], [x, h, z], { n: [0, 0, 1], u0: x + 9, v0: 0.2 }); k.use('wood_log', 0.8); k.quad([x, h, z], [x + q, h, z], [x + q, h, hd], [x, h, hd], { u0: r(), turn: 0 }); k.quad([x + q, ground, z], [x + q, ground, hd], [x + q, h, hd], [x + q, h, z]); k.quad([x, ground, hd], [x, ground, z], [x, h, z], [x, h, hd]); for (let i = 0; i < 3; i++) { const lx = x + r() * q; k.use('wood_log', 0.8 + r() * 0.3); k.pole([lx, h + 0.04 + r() * 0.05, hd + 0.05], [lx + (r() - 0.5) * 0.14, h + 0.05 + r() * 0.05, z + r() * 0.1], 0.05 + r() * 0.02, 0.05, { n: 4, cap: 'end' }); } x += q; }
  };
  if (st.wood !== undefined) { const w = 1.5 + r() * 1.1, x = clamp(st.wood * hw, -hw + 0.1, hw - w - 0.1), d = P.door, x0 = Math.abs(x + w / 2 - d.x) < w / 2 + d.w / 2 + 0.25 ? (d.x > 0 ? d.x - d.w / 2 - 0.3 - w : d.x + d.w / 2 + 0.3) : x, low = P.open.F.some((o) => o.v0 < 1.4 && o.kind !== 'door' && o.u1 > x0 && o.u0 < x0 + w); wood(clamp(x0, -hw + 0.05, hw - w), w, low ? 0.85 : 1.35 + r() * 0.35); P.pile = [clamp(x0, -hw + 0.05, hw - w), w]; }
  for (const q of P.stoop || []) { k.finish(); for (const e of [-0.27, 0.25]) k.stone(q.x + e * q.w, q.y - 0.13, q.z, q.w * 0.5, 0.26, 0.4, r, { layer: 'wall_slab', ry: (r() - 0.5) * 0.06 }); }
  if (st.bench) { const s = P.door.x > 0 ? -1 : 1, x = P.door.x + s * (P.door.w / 2 + 1.05); if (Math.abs(x) + 0.8 < hw && !(P.pile && x + 0.9 > P.pile[0] && x - 0.9 < P.pile[0] + P.pile[1])) { P.bench = x; k.finish({ wet: (x2, y) => 0.6 * (1 - smooth(ground, ground + 0.3, y)) }); for (const q of [-0.6, 0.55]) k.stone(x + q, ground + 0.2, hd + 0.26, 0.34, 0.5 - ground * 0.5, 0.36, r, { ry: r() * 0.3 }); k.stone(x, 0.44, hd + 0.27, 1.75, 0.13, 0.48, r, { layer: 'wall_slab', ry: (r() - 0.5) * 0.06, j: 0.08, top: 0.97, skip: '' }); } }
  if (st.dung) for (let i = 0, n = 13 + r() * 8; i < n; i++) { const u = -hw + 0.5 + r() * (P.w * 0.42), y = 0.85 + Math.floor(r() * 4) * 0.27 + r() * 0.08, a = 0.09 + r() * 0.04, side = P.seed & 1 ? 1 : -1, x = side * -u; if (P.open.F.some((o) => x > o.u0 - 0.3 && x < o.u1 + 0.3 && y > o.v0 - 0.3 && y < o.v1 + 0.3) || (P.pile && x > P.pile[0] - 0.1 && x < P.pile[0] + P.pile[1] + 0.1)) continue; k.finish({ warp: S.warp }).use('wall_earth', [0.62, 0.5, 0.36]); disc(k, x, y, hd + 0.03, a, r); }
  if (st.ladder) { const x = P.door.x + (P.door.x > 0 ? -1 : 1) * 2.3, top = Math.min(eave - 0.2, P.h1 + 1.2); k.finish(); for (const s of [-0.2, 0.2]) { k.use('wood_log', 0.95); k.pole([x + s, ground - 0.05, hd + 1.05], [x + s * 0.85, top, hd + 0.1], 0.04, 0.032, { n: 4 }); } for (let y = 0.35; y < top - 0.2; y += 0.34 + r() * 0.04) { const f = (y - ground) / (top - ground), z = lerp(hd + 1.05, hd + 0.1, f); k.pole([x - 0.22, y, z], [x + 0.22, y + (r() - 0.5) * 0.04, z], 0.022, 0.022, { n: 4, cap: false }); } }
  // stones that have come out of the wall and lie at its foot
  k.finish({ moss: () => 0.25 }); for (let i = 0; i < 7; i++) { const s = r() < 0.5 ? 1 : -1, front = r() < 0.5, x = front ? (r() * 2 - 1) * hw : s * (hw + 0.1 + r() * 0.35), z = front ? s * (hd + 0.1 + r() * 0.35) : (r() * 2 - 1) * hd, a = 0.14 + r() * 0.24; if (front && s > 0 && Math.abs(x - P.door.x) < 1.2) continue; const y = P.groundAt(x, z); k.stone(x, y + a * 0.12, z, a * 1.3, a * 0.7, a, r); }
}
function disc(k, x, y, z, a, r) { const n = 7, c = k.v(x, y, z + 0.03, 0, 0, 1, 0.5, 0.5), f = k.count; for (let i = 0; i < n; i++) { const t = i / n * TAU, q = a * (0.85 + r() * 0.3); k.v(x + Math.cos(t) * q, y + Math.sin(t) * q, z - 0.02, Math.cos(t) * 0.7, Math.sin(t) * 0.7, 0.4, 0.5 + Math.cos(t) * 0.06, 0.5 + Math.sin(t) * 0.06); } for (let i = 0; i < n; i++) k.i.push(c, f + i, f + (i + 1) % n); }

// ---- the shape that throws the shadow: walls a hand narrower than the real ones, open where the house is open
export function shadow(k, P, base) {
  const S = skin(P), sl = slope(P), { hw, hd, eave, rise, og, oe } = P, q = { ...P, hw: hw - 0.1, hd: hd - 0.1 }; k.finish({ warp: S.warp });
  for (const s of 'FRLB') { const [half, at, n] = FACE[s](q), O = P.enter ? P.open[s].filter((o) => o.kind === 'bars' || o.kind === 'door') : [], e = O.flatMap((o) => [o.u0, o.u1]), f = O.flatMap((o) => [o.v0, o.v1]); k.panel(cuts(-half, half, e, 20), cuts(base - 0.3, eave, f, 20), O, at, n); if (s === 'R' || s === 'L') k.panel([-half, half], [eave, eave + rise], [], (u, y) => at(u * (1 - (y - eave) / rise), y), n); }
  const W = hw + og - 0.05, Z = hd + oe - 0.05; for (const s of [1, -1]) for (let i = 0; i < 3; i++) { sheet(k, sl, s, lerp(-W, W, i / 3), lerp(-W, W, (i + 1) / 3), Z, 0, 0.03, 0.03, 0); const a = sl.at(s, lerp(-W, W, i / 3), Z, 0), b = sl.at(s, lerp(-W, W, (i + 1) / 3), Z, 0), c = sl.at(s, lerp(-W, W, (i + 1) / 3), 0, 0), d = sl.at(s, lerp(-W, W, i / 3), 0, 0); if (s > 0) k.quad(b, a, d, c); else k.quad(a, b, c, d); }
}
export { FACE, DOOR, slope, sheet, disc };
