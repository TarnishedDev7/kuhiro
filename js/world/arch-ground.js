// Everything of stone that lies or stands along the ways: paving, stairs, kerbs, and the dry walls round fields, yards and terraces.
import { rng, lerp, clamp, smooth, noise3, vnoise, TAU } from '../core/util.js';

// A line through the village that is asked by the metre.
export function route(pts) {
  const S = [0], D = []; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; D.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]); }
  return { length: S.at(-1),
    at(s, side = 0) { // side: metres to the right. Gives the place, the direction and the height
      let i = 1; while (i < S.length - 1 && S[i] < s) i++; const a = pts[i - 1], b = pts[i], t = (s - S[i - 1]) / (S[i] - S[i - 1] || 1), q = clamp(t); let tx = lerp(D[i - 1][0], D[i][0], q), tz = lerp(D[i - 1][1], D[i][1], q); const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      return { x: lerp(a[0], b[0], t) - tz * side, z: lerp(a[1], b[1], t) + tx * side, y: lerp(a[2] || 0, b[2] || 0, q), tx, tz };
    } };
}

// ---- paving. Slabs laid by hand: no two of one shape or size, each lying a little differently
const cut = (p, nx, ny, d) => { const out = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], da = a[0] * nx + a[1] * ny - d, db = b[0] * nx + b[1] * ny - d; if (da <= 0) out.push(a); if (da < 0 !== db < 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return out; };
export function pave(pick, hf, line, w, { seed = 1, size = 0.7, keep, lift = 0.05 } = {}) {
  const r = rng(seed), ns = Math.ceil(line.length / size), nv = Math.max(2, Math.round(w / size)), dv = w / nv, C = nv + 4, sites = [];
  for (let i = -2; i < ns + 2; i++) for (let j = -2; j < nv + 2; j++) sites.push(r() < 0.24 ? null : [(i + 0.5 + (r() - 0.5) * 0.95) * size, -w / 2 + (j + 0.5 + (r() - 0.5) * 0.95) * dv]);
  for (let i = 0; i < ns; i++) for (let j = 0; j < nv; j++) {
    const at = (i + 2) * C + j + 2, c = sites[at], lost = r(), [q0, q1, q2, q3, q4, q5] = [r(), r(), r(), r(), r(), r()]; if (!c || lost < 0.05) continue; const p = line.at(c[0], c[1]); if (c[0] > line.length || (keep && !keep(p.x, p.z))) continue;
    let g = 1.25 * size, P = [[c[0] - g, c[1] - g], [c[0] + g, c[1] - g], [c[0] + g, c[1] + g], [c[0] - g, c[1] + g]];
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const o = sites[at + a * C + b]; if (!o || o === c || j + b < -2 || j + b > nv + 1) continue; const nx = o[0] - c[0], ny = o[1] - c[1], l = Math.hypot(nx, ny); P = cut(P, nx / l, ny / l, ((o[0] + c[0]) * nx + (o[1] + c[1]) * ny) / 2 / l - 0.012 - 0.012 * q0); }
    P = P.filter((a, n) => { const b = P[(n + 1) % P.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.05; }); if (P.length < 3) continue;
    let area = 0; P.forEach((a, n) => { const b = P[(n + 1) % P.length]; area += a[0] * b[1] - b[0] * a[1]; }); if (Math.abs(area) < 0.05) continue; if (area > 0) P.reverse(); // so that the slab looks up
    const k = pick(p.x, p.z), y0 = hf.macro(p.x, p.z) + lift + (q1 - 0.5) * 0.028, ta = (q2 - 0.5) * 0.05, tb = (q3 - 0.5) * 0.05, ang = q4 * TAU, ca = Math.cos(ang) / 1.5, sa = Math.sin(ang) / 1.5, tone = 0.72 + q5 * 0.46, n = P.length;
    // on a slope the slab follows the ground
    const e = 0.25, fs = line.at(c[0] + e, c[1]), fv = line.at(c[0], c[1] + e), gs = (hf.macro(fs.x, fs.z) - hf.macro(p.x, p.z)) / e + ta, gv = (hf.macro(fv.x, fv.z) - hf.macro(p.x, p.z)) / e + tb, W = P.map((a) => { const o = line.at(a[0], a[1]); return [o.x, y0 + (a[0] - c[0]) * gs + (a[1] - c[1]) * gv, o.z, (a[0] - c[0]) * ca - (a[1] - c[1]) * sa + q2 * 9, (a[0] - c[0]) * sa + (a[1] - c[1]) * ca + q3 * 9]; });
    k.finish({ wet: () => 0.18 + q1 * 0.5 }).use('wall_slab', [tone, tone * 0.985, tone * 0.96]); const i0 = k.count; for (const a of W) k.v(a[0], a[1], a[2], ta, 1, tb, a[3], a[4]); for (let m = 1; m < n - 1; m++) k.i.push(i0, i0 + m, i0 + m + 1);
    const i1 = k.count; k.use('wall_slab', tone * 0.62); for (const low of [0, 1]) for (const a of W) { const dx = a[0] - p.x, dz = a[2] - p.z, l = Math.hypot(dx, dz) || 1; k.v(a[0] + dx / l * 0.016 * low, a[1] - 0.075 * low, a[2] + dz / l * 0.016 * low, dx / l * 0.8, 0.55, dz / l * 0.8, a[3] + low * 0.05, a[4] + low * 0.03); }
    for (let m = 0; m < n; m++) { const o = (m + 1) % n; k.i.push(i1 + n + m, i1 + n + o, i1 + o, i1 + n + m, i1 + o, i1 + m); }
  }
}

// one stone of a stair or kerb, given by its corners along (s) and across (v) a line. front: the side that is seen, -1 or 1 along s
function block(k, line, s0, s1, v0, v1, top, deep, front, r, tone, sides) {
  const c = (s, v, low) => { const p = line.at(s + (r() - 0.5) * 0.05, v + (r() - 0.5) * 0.04); return [p.x, top + (r() - 0.5) * 0.02 - low * deep, p.z]; }, a = c(s0, v0, 0), b = c(s0, v1, 0), d = c(s1, v1, 0), e = c(s1, v0, 0), u0 = r() * 5, t0 = r() * 5, g = [tone, tone * 0.985, tone * 0.955], lo = (p) => [p[0], p[1] - deep, p[2]];
  k.use('wall_slab', g); k.quad(a, b, d, e, { u0, v0: t0, turn: r() < 0.5 }); k.use('wall_rock', tone * 0.8); if (front < 0) k.quad(lo(a), lo(b), b, a, { u0, v0: t0 }); else k.quad(lo(d), lo(e), e, d, { u0, v0: t0 });
  if (sides & 1) k.quad(lo(e), lo(a), a, e, { u0, v0: t0 }); if (sides & 2) k.quad(lo(b), lo(d), d, b, { u0, v0: t0 });
}
// ---- stairs: long steps where the hill is gentle, short ones where it is steep
export function stairs(pick, hf, line, w, seed) {
  const r = rng(seed), y = (s) => { const p = line.at(clamp(s, 0, line.length)); return hf.macro(p.x, p.z); };
  for (let s = 0.25; s < line.length - 0.3;) {
    const g = (y(s + 0.5) - y(s - 0.1)) / 0.6, up = g >= 0 ? 1 : -1, len = clamp((0.125 + r() * 0.07) / Math.max(Math.abs(g), 0.08), 0.25, 1.05), top = Math.max(y(s), y(s + len)) + 0.02, m = line.at(s + len / 2), k = pick(m.x, m.z), wide = w * (0.93 + r() * 0.12), off = (r() - 0.5) * 0.12;
    k.finish({ wet: () => 0.25, moss: () => 0.12 }); const joints = [-wide / 2]; for (let v = -wide / 2; v < wide / 2 - 0.75;) { v += 0.55 + r() * 0.95; if (v < wide / 2 - 0.4) joints.push(v); } joints.push(wide / 2);
    for (let i = 1; i < joints.length; i++) block(k, line, up > 0 ? s - 0.05 : s - 0.1, up > 0 ? s + len + 0.1 : s + len + 0.05, joints[i - 1] + off + 0.012, joints[i] + off - 0.012, top + (r() - 0.5) * 0.03, 0.34, -up, r, 0.78 + r() * 0.4, (i === 1 ? 1 : 0) | (i === joints.length - 1 ? 2 : 0));
    for (const e of [-1, 1]) if (r() < 0.5) { const a = 0.22 + r() * 0.24, p = line.at(s + r() * len, e * (w / 2 + 0.16 + r() * 0.1)); k.finish({ wet: () => 0.2, moss: () => 0.3 + r() * 0.3 }); k.stone(p.x, Math.max(hf.macro(p.x, p.z), top - 0.3) + a * 0.2, p.z, a * 1.3, a, a, r); }
    s += len;
  }
}
// ---- kerbs of the street, and flat stones that somebody once laid into the mud
export function kerbs(pick, hf, line, w, seed, keep) { const r = rng(seed); for (const e of [-1, 1]) for (let s = r(); s < line.length - 0.3;) { const l = 0.28 + r() * 0.5, p = line.at(s + l / 2, e * (w / 2 + 0.05 + r() * 0.08)); if (r() < 0.72 && (!keep || keep(p.x, p.z))) { const k = pick(p.x, p.z), h = 0.2 + r() * 0.12; k.finish({ wet: () => 0.35, moss: () => 0.2 * r() }); k.stone(p.x, hf.macro(p.x, p.z) + 0.03 + r() * 0.05, p.z, l, h, 0.18 + r() * 0.16, r, { ry: -Math.atan2(p.tz, p.tx) + (r() - 0.5) * 0.25, top: 0.86 }); } s += l + 0.03 + r() * 0.12; } }
export function stepping(pick, hf, line, w, seed, gap) { const r = rng(seed); for (let s = r() * gap; s < line.length; s += gap * (0.45 + r() * 1.1)) { const p = line.at(s, (r() - 0.5) * w * 0.75), k = pick(p.x, p.z), a = 0.34 + r() * 0.4; k.finish({ wet: () => 0.5 }); k.stone(p.x, hf.at(p.x, p.z) - 0.012 + r() * 0.03, p.z, a * (1 + r() * 0.5), 0.12, a, r, { layer: 'wall_slab', tint: 0.8, top: 0.88, rx: 0, rz: 0 }); } }

// ---- dry walls
const HALF = { field: 0.21, yard: 0.21, retaining: 0.27, ruin: 0.27 };
// Where a wall stands and how high and thick it is there. Used by what one sees as well as by what one bumps into.
// tops: height of its top above its foot by the metre, for the broken walls of ruins
export function trace(hf, { pts, h, kind }, seed, tops) {
  const line = route(pts), L = line.length, n = Math.max(1, Math.round(L / 1.05)), out = [], half = HALF[kind];
  for (let i = 0; i <= n; i++) {
    const s = L * i / n, p = line.at(s), nx = -p.tz, nz = p.tx, end = Math.min(s, L - s), foot = [hf.macro(p.x + nx * 0.95, p.z + nz * 0.95), hf.macro(p.x - nx * 0.95, p.z - nz * 0.95)], low = Math.min(...foot);
    let top = p.y + h; if (tops) top = p.y + tops(s, L); else if (kind === 'retaining') top += vnoise(s * 0.7, seed * 3.1) * 0.06; else top = lerp(low + 0.28, top + vnoise(s * 1.1, seed * 3.1) * 0.09 + vnoise(s * 0.23, seed * 1.7) * 0.17, smooth(-0.2, 1.3, end + vnoise(seed, 3) * 0.6));
    // the bank of earth behind a terrace wall runs out under it, so its face has to stand where the bank ends
    const out1 = (q, level) => { let t = half; while (t < 1.15 && hf.macro(p.x + nx * q * t, p.z + nz * q * t) > level) t += 0.1; return t; }, a = [half, half], b = [half, half];
    for (const e of [0, 1]) { const q = e ? -1 : 1, H = top - foot[e]; if (H > 0.5) { a[e] = out1(q, top - 0.35); b[e] = Math.max(a[e] + H * 0.075, out1(q, foot[e] + 0.4)); } }
    out.push({ x: p.x, z: p.z, nx, nz, s, top, foot, a, b });
  }
  for (const f of ['a', 'b']) { const v = out.map((o) => o[f].slice()); out.forEach((o, i) => { for (const e of [0, 1]) { const l = v[Math.max(0, i - 1)][e], m = v[i][e], r = v[Math.min(n, i + 1)][e]; o[f][e] = Math.max(m, (l + m + r) / 3); } }); } // no sudden steps along the face
  return { list: out, kind, seed, L };
}
const LOOK = { field: ['wall_rubble', 'wall_dry', 'wall_rubble'], yard: ['wall_dry', 'wall_rubble'], retaining: ['wall_dry', 'wall_rubble', 'wall_dry', 'wall_block'], ruin: ['wall_dry', 'wall_rubble'] };
export function dryWall(pick, hf, T, far = false) {
  const { list, kind, seed } = T, r = rng(seed * 71 + 9), looks = LOOK[kind], look = looks[seed % looks.length], tone = 0.86 + r() * 0.26, warm = 1 + (r() - 0.5) * 0.07, tint = [tone * warm, tone, tone / warm], u0 = r() * 7, v0 = r() * 7, step = far ? 3 : 1, idx = []; for (let i = 0; i < list.length - 1; i += step) idx.push(i); idx.push(list.length - 1);
  const spot = (o, e, f) => { const q = e ? -1 : 1, bottom = o.foot[e] - 0.3, y = lerp(bottom, o.top, f); let d = lerp(o.b[e], o.a[e], Math.pow(f, 0.8)); if (!far) d += noise3(o.x * 0.9 + o.z * 0.9, y * 0.9, seed) * 0.075 * (f < 1 ? 1 : 0.5); return [o.x + o.nx * q * d, y, o.z + o.nz * q * d]; };
  for (let m = 1; m < idx.length; m++) {
    const A = list[idx[m - 1]], B = list[idx[m]], mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, k = pick(mx, mz), low = Math.min(A.foot[0], A.foot[1]); k.finish({ wet: (x, y, z) => 0.75 * (1 - smooth(-0.1, 0.55, y - low)) + 0.12 + 0.4 * smooth(0.1, 0.55, vnoise(x * 0.5 + z * 0.5, seed)) * smooth(low, A.top, y), moss: (x, y, z, nx, ny, nz) => clamp(-nz * 0.55 + ny * 0.5 + 0.08), shade: (x, y) => 0.82 + 0.18 * smooth(low - 0.2, low + 0.7, y) }).use(look, tint); const M = k.metres;
    for (const e of [0, 1]) {
      const E = Math.min(A.top - A.foot[e], B.top - B.foot[e]) + 0.3, rows = far || E < 1.35 ? 1 : Math.ceil(E / 1.15), q = e ? -1 : 1, id = k.count;
      for (let j = 0; j <= rows; j++) for (const o of [A, B]) { const p = spot(o, e, j / rows); k.v(p[0], p[1], p[2], o.nx * q, 0.14, o.nz * q, o.s / M * q + u0, p[1] / M + v0); }
      for (let j = 0; j < rows; j++) { const a = id + j * 2, b = a + 1, c = a + 3, d = a + 2; if (e) k.i.push(b, a, d, b, d, c); else k.i.push(a, b, c, a, c, d); }
    }
    const R0 = spot(A, 0, 1), R1 = spot(B, 0, 1), L1 = spot(B, 1, 1), L0 = spot(A, 1, 1); k.use(look, [tint[0] * 0.9, tint[1] * 0.9, tint[2] * 0.88]).quad(R0, R1, L1, L0, { n: [0, 1, 0], u0, v0 });
    if (m === 1) k.quad(spot(A, 1, 0), spot(A, 0, 0), R0, L0, { u0, v0 }); if (m === idx.length - 1) k.quad(spot(B, 0, 0), spot(B, 1, 0), L1, R1, { u0, v0 });
  }
  if (far) return;
  // the last course: loose stones across the top, some missing, some about to fall
  const T1 = kind === 'retaining'; for (let s = 0.1; s < T.L - 0.1;) {
    const i = clamp(Math.floor(s / T.L * (list.length - 1)), 0, list.length - 2), A = list[i], B = list[i + 1], f = clamp((s - A.s) / (B.s - A.s || 1)), l = 0.24 + r() * 0.3; s += l * (0.86 + r() * 0.3); if (r() < (T1 ? 0.36 : 0.16)) continue;
    const w = (lerp(A.a[0] + A.a[1], B.a[0] + B.a[1], f)), h = 0.11 + r() * 0.14, x = lerp(A.x, B.x, f), z = lerp(A.z, B.z, f), off = (A.a[0] - A.a[1]) / 2 + (r() - 0.5) * 0.14, y = lerp(A.top, B.top, f), k = pick(x, z), ry = Math.atan2(A.nx, A.nz) + (r() - 0.5) * 0.5, whole = r() < 0.55;
    k.finish({ moss: () => 0.12 + r() * 0.35, wet: () => 0.15 }); k.stone(x + A.nx * off, y + h * 0.34, z + A.nz * off, l * 1.06, h, whole ? w * (0.86 + r() * 0.25) : w * 0.5, r, { ry, tint: tone, along: 'x' });
  }
  if (kind !== 'retaining') for (const o of [list[0], list.at(-1)]) for (let i = 0; i < 4; i++) { const a = 0.16 + r() * 0.22, x = o.x + (r() - 0.5) * 1.7, z = o.z + (r() - 0.5) * 1.7, k = pick(x, z); k.finish({ moss: () => 0.3, wet: () => 0.3 }); k.stone(x, hf.at(x, z) + a * 0.12, z, a * 1.4, a * 0.8, a, r); }
}
