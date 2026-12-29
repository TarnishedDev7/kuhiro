// Pieces that no pack offers: belts, scarves, shawls, hats, straps, teeth, claws, and the cards that make fur and hair stand out from the outline.
import { BI, BONES, V3 } from './human.mjs';
import { Rays, normals } from './mesh.mjs';
import { noise, lerp, step, lift as brighten } from './paint.mjs';
const { sub, add, mul, dot, cross, unit } = V3, N = BONES.length;
export const TAU = Math.PI * 2;

// how far from an upright axis the outermost cloth or skin is, in direction a
const outer = (rays, c, a, max = 0.6, skip = null) => { const d = [Math.sin(a), 0, Math.cos(a)], t = rays.hit(c[0] + d[0] * max, c[1], c[2] + d[2] * max, -d[0], 0, -d[2], max, false, skip); return t === Infinity ? 0 : max - t; };
// Cloth does not follow hollows: lifts a row of radii until it runs straight between its high points.
const taut = (r, times, closed) => { for (let k = 0; k < times; k++) { const o = r.slice(), n = r.length; for (let i = 0; i < n; i++) if (closed || (i && i < n - 1)) r[i] = Math.max(o[i], (o[(i + n - 1) % n] + o[(i + 1) % n]) / 2); } return r; };
// bone weights of the nearest vertex underneath that hangs on one of the wanted bones
export function borrow(parts, p, W, i, only) {
  let best = 1e9, src = null, s = 0; const ok = only && only.map((b) => BI[b]), fits = (q, k) => { if (!ok) return true; let w = 0; for (const b of ok) w += q.W[q.own[k] * N + b]; return w > 0.3; };
  for (const q of parts) for (let k = 0; k < q.own.length; k++) { if (!fits(q, k)) continue; const d = (q.pos[k * 3] - p[0]) ** 2 + (q.pos[k * 3 + 1] - p[1]) ** 2 + (q.pos[k * 3 + 2] - p[2]) ** 2; if (d < best) { best = d; src = [q.W, q.own[k]]; } }
  if (!src) { W[i * N + ok[0]] = 1; return; }
  for (let k = 0; k < N; k++) { const w = only && !only.includes(BONES[k][0]) ? 0 : src[0][src[1] * N + k]; W[i * N + k] = w; s += w; }
  for (let k = 0; k < N; k++) W[i * N + k] /= s;
}
const weigh = (parts, V, only) => { const n = V.length / 3, W = new Float32Array(n * N); for (let i = 0; i < n; i++) borrow(parts, V.slice(i * 3, i * 3 + 3), W, i, typeof only === 'function' ? only(i) : only); return W; };
const all = (n, bone) => { const W = new Float32Array(n * N); for (let i = 0; i < n; i++) W[i * N + BI[bone]] = 1; return W; };
// The skirt pack hangs every corner on the nearest leg, so the cloth tears into steps when somebody runs. The long dress of the
// other pack moves well: a skirt takes its weights from there, averaged over what lies around each corner.
export function skirted(src, dress, E, r = 0.05, calf = 0.65) {
  const hip = E.at('hips')[1], n = dress.V.length / 3, d = new Float64Array(n), to = new Float64Array(N), D = dress.V;
  for (let i = 0; i < src.V.length / 3; i++) {
    const [x, y, z] = src.V.subarray(i * 3, i * 3 + 3), down = step(hip, hip - 0.15, y); if (down <= 0) continue; let min = 1e9, sum = 0; to.fill(0);
    for (let j = 0; j < n; j++) { d[j] = (D[j * 3] - x) ** 2 + 4 * (D[j * 3 + 1] - y) ** 2 + (D[j * 3 + 2] - z) ** 2; if (d[j] < min) min = d[j]; }
    for (let j = 0; j < n; j++) { const q = (d[j] - min) / (2 * r * r); if (q > 7) continue; const w = Math.exp(-q); sum += w; for (let k = 0; k < N; k++) to[k] += dress.W[j * N + k] * w; }
    for (const s of ['L', 'R']) { const c = to[BI['shin' + s]] * (1 - calf); to[BI['shin' + s]] -= c; to[BI['leg' + s]] += c; }
    for (let k = 0; k < N; k++) src.W[i * N + k] = lerp(src.W[i * N + k], to[k] / sum, down);
  }
  return src;
}
export function join(list) { const o = { V: [], W: [], t: [], faces: [] }; for (const s of list) { const v = o.V.length / 3, t = o.t.length; for (const x of s.V) o.V.push(x); for (const x of s.W) o.W.push(x); o.t.push(...s.t); for (const f of s.faces) o.faces.push({ v: f.v.map((i) => i + v), t: f.t.map((i) => i + t) }); } return { ...o, V: Float64Array.from(o.V), W: Float32Array.from(o.W) }; }

// Cloth lying round an upright axis c. rows from top to bottom: { y, out: distance from what is underneath, or r: fixed radius, min, max,
// a: [from, to] angles (0 is the front, missing: all the way round), tilt: front higher, lean: left higher, side: both sides higher }.
// span pulls it straight over hollows, top { x, y, z } closes it above. uv in metres.
export function wrap(parts, { c, rows, segs = 18, rough = 0, seed = 1, only = null, span = 0, skip = null, top = null }) {
  const rays = new Rays(parts), V = [], t = [], faces = [], ids = [], turn = (r, i) => (r.a ? lerp(r.a[0], r.a[1], i / segs) : (i / segs) * TAU); let wide = 0, down = 0;
  rows.forEach((r, j) => {
    const ring = !r.a, y = (a) => c[1] + r.y + (r.tilt || 0) * Math.cos(a) + (r.lean || 0) * Math.sin(a) + (r.side || 0) * Math.sin(a) ** 2, id = []; let len = 0, old = null;
    const R = taut(Array.from({ length: ring ? segs : segs + 1 }, (_, i) => { const a = turn(r, i); return r.r ?? Math.max(r.min || 0, outer(rays, [c[0], y(a), c[2]], a, r.max || 0.6, skip) + r.out); }), span, ring);
    for (let i = 0; i <= segs; i++) { const a = turn(r, i), k = ring && i === segs ? 0 : i, rad = R[k] + (noise(Math.cos(a) * 2 + seed, y(a) * 9, Math.sin(a) * 2) - 0.5) * rough, p = [c[0] + Math.sin(a) * rad, y(a) + (noise(Math.cos(a) * 3, seed * 3.1 + j, Math.sin(a) * 3) - 0.5) * rough * 0.7, c[2] + Math.cos(a) * rad]; if (k === i) { id.push(V.length / 3); V.push(...p); } else id.push(id[0]); if (old) len += Math.hypot(...sub(p, old)); old = p; }
    ids.push(id); wide = Math.max(wide, (len * TAU) / (r.a ? r.a[1] - r.a[0] : TAU));
  });
  const at = (j, i) => V.slice(ids[j][i] * 3, ids[j][i] * 3 + 3);
  rows.forEach((r, j) => { if (j) { let s = 0; for (let i = 0; i <= segs; i++) s += Math.hypot(...sub(at(j, i), at(j - 1, i))); down += s / (segs + 1); } for (let i = 0; i <= segs; i++) t.push([(turn(r, i) / TAU) * wide, -down]); });
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < segs; i++) { const k = j * (segs + 1) + i; faces.push({ v: [ids[j][i], ids[j + 1][i], ids[j + 1][i + 1], ids[j][i + 1]], t: [k, k + segs + 1, k + segs + 2, k + 1] }); }
  if (top) { const v = V.length / 3; V.push(c[0] + (top.x || 0), c[1] + top.y, c[2] + (top.z || 0)); for (let i = 0; i < segs; i++) { t.push([((i + 0.5) / segs) * wide, 0.05]); faces.push({ v: [v, ids[0][i], ids[0][i + 1]], t: [t.length - 1, i, i + 1] }); } }
  return { V: Float64Array.from(V), W: weigh(parts, V, only), t, faces };
}
// A closed band in a slanted plane, over the left shoulder and under the right arm. rows { at: distance towards the neck, out } from the neck outwards.
export function sash(parts, { c, slant, rows, segs = 20, rough = 0, seed = 1, only = null, span = 3, skip = null, max = 0.7 }) {
  const rays = new Rays(parts), L = [Math.cos(slant), Math.sin(slant), 0], M = [-Math.sin(slant), Math.cos(slant), 0], V = [], t = [], faces = []; let down = 0;
  rows.forEach((r, j) => {
    const o = add(c, mul(M, r.at)), dir = (i) => { const a = (i / segs) * TAU; return [L[0] * Math.sin(a), L[1] * Math.sin(a), Math.cos(a)]; }, R = taut(Array.from({ length: segs }, (_, i) => { const d = dir(i), h = rays.hit(o[0] + d[0] * max, o[1] + d[1] * max, o[2] + d[2] * max, -d[0], -d[1], -d[2], max, false, skip); return (h === Infinity ? 0 : max - h) + r.out; }), span, true);
    if (j) down += Math.abs(r.at - rows[j - 1].at) * 1.15 + 0.004; for (let i = 0; i <= segs; i++) { if (i < segs) { const d = dir(i); V.push(...add(o, mul(d, R[i] + (noise(d[0] * 3 + seed, d[1] * 3 + j, d[2] * 3) - 0.5) * rough))); } t.push([(i / segs) * 1.25, -down]); }
    if (j) for (let i = 0; i < segs; i++) { const a = (j - 1) * segs, b = j * segs, k = (j - 1) * (segs + 1) + i, e = (i + 1) % segs; faces.push({ v: [a + i, b + i, b + e, a + e], t: [k, k + segs + 1, k + segs + 2, k + 1] }); }
  });
  return { V: Float64Array.from(V), W: weigh(parts, V, only), t, faces };
}
// A strip of cloth hanging from a point: scarf ends, apron strings, rope ends.
export function strip(parts, { path, w, only, seed = 0, twist = 0 }) {
  const V = [], t = [], faces = []; let len = 0; path.forEach((p, i) => { if (i) len += Math.hypot(...sub(p, path[i - 1])); const s = Array.isArray(w) ? lerp(w[0], w[1], i / (path.length - 1)) : w, a = twist * i, side = [Math.cos(a) * s, (noise(i, seed, 2) - 0.5) * 0.02, Math.sin(a) * s]; for (const k of [-1, 1]) { V.push(...add(p, mul(side, k / 2))); t.push([(k / 2) * s, -len]); } if (i) { const a0 = i * 2; faces.push({ v: [a0 - 2, a0, a0 + 1, a0 - 1], t: [a0 - 2, a0, a0 + 1, a0 - 1] }); } });
  return { V: Float64Array.from(V), W: weigh(parts, V, only), t, faces };
}
// A band along any path: pts [{ p, n: outward, w: width }]. Head straps, sashes thrown over a shoulder.
export function ribbon(parts, pts, only = null) {
  const V = [], t = [], faces = []; let len = 0; pts.forEach((q, i) => { const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p, side = unit(cross(q.n, unit(sub(b, a)))); if (i) len += Math.hypot(...sub(q.p, pts[i - 1].p)); for (const k of [-1, 1]) { V.push(...add(q.p, mul(side, (k * q.w) / 2))); t.push([(k * q.w) / 2, -len]); } if (i) { const o = i * 2; faces.push({ v: [o - 2, o, o + 1, o - 1], t: [o - 2, o, o + 1, o - 1] }); } });
  return { V: Float64Array.from(V), W: weigh(parts, V, only), t, faces };
}
// A round thing along a path with a radius for every point: plait, bedroll, rope. flat squeezes it from front to back.
export function tube(parts, path, r, { segs = 6, flat = 1, only = null, ref = [0, 0, 1] } = {}) {
  const V = [], t = [], faces = []; let len = 0; path.forEach((p, i) => { const d = unit(sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)])), x = unit(cross(ref, d)), y = cross(d, x); if (i) len += Math.hypot(...sub(p, path[i - 1])); for (let k = 0; k <= segs; k++) { const a = (k / segs) * TAU; if (k < segs) V.push(...add(p, add(mul(x, Math.cos(a) * r[i]), mul(y, Math.sin(a) * r[i] * flat)))); t.push([(k / segs) * TAU * Math.max(...r), -len]); } if (i) for (let k = 0; k < segs; k++) { const a = (i - 1) * segs, b = i * segs, e = (k + 1) % segs, q = (i - 1) * (segs + 1) + k; faces.push({ v: [a + k, a + e, b + e, b + k], t: [q, q + 1, q + segs + 2, q + segs + 1] }); } });
  return { V: Float64Array.from(V), W: weigh(parts, V, only), t, faces };
}
// A soft cap: rows of { y, f front radius, s side radius, b back radius, x shift, z shift, tilt } from the rim upwards, closed on top. over: heads it must not cut
export function cap(c, rows, segs = 14, seed = 1, rough = 0.004, over = null, gap = 0.006) {
  const V = [], t = [], faces = [], n = rows.length, rays = over && new Rays(over); let up = 0;
  rows.forEach((r, j) => { if (j) up += Math.hypot(r.y - rows[j - 1].y, r.f - rows[j - 1].f); for (let i = 0; i <= segs; i++) { const a = (i / segs) * TAU, z = Math.cos(a), x = Math.sin(a), y = c[1] + r.y + (r.tilt || 0) * z + (r.lean || 0) * x, d = (noise(x * 2 + seed, j * 3.3, z * 2) - 0.5) * rough * 2, R = Math.max(1 / Math.hypot(x / r.s, z / (z > 0 ? r.f : r.b)) + d, rays && j < n - 1 ? outer(rays, [c[0], y, c[2]], a) + gap : 0); if (i < segs) V.push(c[0] + x * R + (r.x || 0), y + d, c[2] + z * R + (r.z || 0)); t.push([(i / segs) * 0.56, up]); } });
  const top = rows[n - 1]; V.push(c[0] + (top.x || 0), c[1] + top.y + (top.dome ?? 0), c[2] + (top.z || 0)); for (let i = 0; i < segs; i++) t.push([((i + 0.5) / segs) * 0.56, up + 0.06]);
  for (let j = 0; j + 1 < n; j++) for (let i = 0; i < segs; i++) { const a = j * segs + i, b = j * segs + ((i + 1) % segs), ta = j * (segs + 1) + i; faces.push({ v: [a, b, b + segs, a + segs], t: [ta, ta + 1, ta + segs + 2, ta + segs + 1] }); } for (let i = 0; i < segs; i++) { const a = (n - 1) * segs + i, b = (n - 1) * segs + ((i + 1) % segs), ta = (n - 1) * (segs + 1) + i; faces.push({ v: [a, b, n * segs], t: [ta, ta + 1, n * (segs + 1) + i] }); }
  return { V: Float64Array.from(V), W: all(V.length / 3, 'head'), t, faces };
}
// One row of teeth on an arc: at the middle of the gum in front, wide half the width, deep how far the arc goes back, dir -1 hangs down, 1 stands up.
export function fangs(rnd, { at, wide, deep, n, len, dir, bone, lean = 0.2 }) {
  const V = [], t = [], faces = [], S = 1.15; for (let i = 0; i < n; i++) {
    const k = ((i + 0.5) / n) * 2 - 1 + (rnd() - 0.5) * 0.06, a = k * S, b = [at[0] + (wide * Math.sin(a)) / Math.sin(S), at[1] + (rnd() - 0.5) * len[0] * 0.2, at[2] - deep * (1 - Math.cos(a)) * 1.7], o = [Math.sin(a * 0.8), 0, Math.cos(a * 0.8)], g = [o[2], 0, -o[0]], w = ((wide * 2.9) / n) * lerp(0.8, 1.2, rnd()), eye = Math.abs(Math.abs(k) - 0.42) < 1.05 / n, L = lerp(len[0], len[1], rnd()) * (eye ? 1.65 : 1), slim = eye ? 0.28 : lerp(0.55, 0.95, rnd()), tilt = (rnd() - 0.5) * 0.5 * w, v = V.length / 3, q = t.length;
    for (const [e, s] of [[0, 1], [1, slim]]) for (const h of [-1, 0, 1]) { V.push(...add(b, add(mul(g, h * w * 0.5 * s + e * tilt), add([0, dir * L * e, 0], mul(o, (h ? 0 : w * 0.3 * s) + e * L * lean))))); t.push([(h + 1) * 0.004, e * 0.014]); }
    for (const h of [0, 1]) { const f = [v + h, v + h + 1, v + h + 4, v + h + 3], P = f.map((m) => V.slice(m * 3, m * 3 + 3)), out = dot(cross(sub(P[1], P[0]), sub(P[2], P[0])), o) > 0, u = [q + h, q + h + 1, q + h + 4, q + h + 3]; faces.push({ v: out ? f : f.reverse(), t: out ? u : u.reverse() }); }
  }
  return { V: Float64Array.from(V), W: all(V.length / 3, bone), t, faces };
}
// a short blunt claw at the end of a finger
export function claw(p, d, r, len, bone) { d = unit(d); const x = unit(cross(d, [0.1, 1, 0.2])), y = cross(d, x), V = [], t = [[0.5 * r, len]], faces = []; for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; V.push(...add(sub(p, mul(d, r * 0.8)), add(mul(x, Math.cos(a) * r), mul(y, Math.sin(a) * r)))); t.push([i * r, 0]); } V.push(...add(p, add(mul(d, len), [0, -len * 0.35, 0]))); for (let i = 0; i < 4; i++) faces.push({ v: [i, (i + 1) % 4, 4], t: [i + 1, i < 3 ? i + 2 : 1, 0] }); return { V: Float64Array.from(V), W: all(5, bone), t, faces }; }

// ---- cards. spec: { count, w, len, lift, where(p, n, w) 0..1, flow(p, n, w) direction, col(p, k) colour at the root (k 0) and tip (k 1), vary }
export function grow(parts, spec, rnd, occluders) {
  const tris = [], area = []; let sum = 0; for (const q of parts) for (let i = 0; i < q.idx.length; i += 3) { const v = [0, 1, 2].map((k) => q.idx[i + k]), P = v.map((k) => [q.pos[k * 3], q.pos[k * 3 + 1], q.pos[k * 3 + 2]]), g = cross(sub(P[1], P[0]), sub(P[2], P[0])), a = Math.hypot(...g) / 2; if (a < 1e-9) continue; sum += a; tris.push([q, v, P]); area.push(sum); }
  const rays = new Rays(occluders || parts), M = { pos: [], nrm: [], uv: [], joints: [], weights: [], color: [], idx: [] }, made = [], w = new Float32Array(N), of = (f, ...a) => (typeof f === 'function' ? f(...a) : f); let tries = 0;
  while (made.length < spec.count && tries++ < spec.count * 260) {
    const r = rnd() * sum; let lo = 0, hi = area.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (area[m] < r) lo = m + 1; else hi = m; } const [q, v, P] = tris[lo]; let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; } const k = [1 - a - b, a, b], p = [0, 1, 2].map((j) => P[0][j] * k[0] + P[1][j] * k[1] + P[2][j] * k[2]), n = unit([0, 1, 2].map((j) => q.nrm[v[0] * 3 + j] * k[0] + q.nrm[v[1] * 3 + j] * k[1] + q.nrm[v[2] * 3 + j] * k[2])); w.fill(0); for (let j = 0; j < 3; j++) for (let m = 0; m < N; m++) w[m] += q.W[q.own[v[j]] * N + m] * k[j];
    const d = spec.where(p, n, w); if (rnd() > d) continue; const L = of(spec.len, p, n, w) * lerp(0.72, 1.28, rnd()), wide = of(spec.w, p, n, w) * lerp(0.8, 1.25, rnd()), gap = (wide * (spec.gap ?? 0.34)) / Math.sqrt(Math.max(d, 0.2)); if (made.some((o) => Math.hypot(...sub(o, p)) < gap)) continue; made.push(p);
    let f = spec.flow(p, n, w); f = unit(sub(f, mul(n, dot(f, n)))); const turn = (rnd() - 0.5) * (spec.mess ?? 0.7), s0 = cross(n, f); f = unit(add(mul(f, Math.cos(turn)), mul(s0, Math.sin(turn)))); const side = unit(cross(f, n)), lift = of(spec.lift, p, n, w) * lerp(0.6, 1.4, rnd()), dir = unit(add(mul(f, Math.cos(lift)), mul(n, Math.sin(lift)))), root = sub(p, add(mul(n, 0.006), mul(f, L * 0.2)));
    const rows = spec.rows || 2, V0 = M.pos.length / 3, col = Math.floor(rnd() * 4), mir = rnd() < 0.5, droop = spec.droop ?? 0.25, wt = [...w].map((x, i) => [x, i]).sort((x, y) => y[0] - x[0]).slice(0, 4), ws = wt.reduce((x, y) => x + y[0], 0), w8 = wt.map(([x]) => Math.round((x / ws) * 255)); w8[0] += 255 - w8.reduce((x, y) => x + y, 0); let open = 0; for (let i = 0; i < 12; i++) { const e = unit([n[0] + (rnd() - 0.5) * 1.6, n[1] + (rnd() - 0.5) * 1.6 + 0.2, n[2] + (rnd() - 0.5) * 1.6]); open += rays.hit(p[0] + n[0] * 0.01, p[1] + n[1] * 0.01, p[2] + n[2] * 0.01, ...e, 0.35, true) === Infinity ? 1 : 0; } const shade = lerp(0.5, 1, open / 12) * (1 + (rnd() - 0.5) * (spec.vary ?? 0.4)), nn = unit(add(n, [0, 0.12, 0]));
    for (let j = 0; j < rows; j++) { const t = j / (rows - 1), c = add(root, add(mul(dir, L * t), [0, -L * droop * t * t, 0])), W2 = wide * lerp(1, spec.taper ?? 0.8, t), rgb = spec.col(p, t); for (const e of [-1, 1]) { M.pos.push(...add(c, mul(side, (e * W2) / 2))); M.nrm.push(...nn); M.uv.push((col + ((e > 0) !== mir ? 0.97 : 0.03)) / 4, 0.02 + t * 0.96); M.joints.push(...wt.map((x) => x[1])); M.weights.push(...w8); M.color.push(...brighten(rgb.map((x) => x * shade)).map((x) => Math.round(x ** 2.2 * 65535)), 65535); } if (j) { const o = V0 + j * 2; M.idx.push(o - 2, o - 1, o + 1, o - 2, o + 1, o); } }
  }
  return M;
}

// ---- changing what is there
// Moves the surface outwards along its normals, for shaggy fur and padded cloth.
export function swell(p, how) { const w = new Float32Array(N), seen = new Map(); for (let i = 0; i < p.own.length; i++) { const o = p.own[i]; let q = seen.get(o); if (!q) { for (let k = 0; k < N; k++) w[k] = p.W[o * N + k]; const at = [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]], n = [p.nrm[i * 3], p.nrm[i * 3 + 1], p.nrm[i * 3 + 2]]; q = mul(n, how(at, n, w)); seen.set(o, q); } for (let j = 0; j < 3; j++) p.pos[i * 3 + j] += q[j]; } normals(p); return p; }
// Keeps every layer a little below the layers worn over it, so that nothing pokes through. Parts carry layer: 0 skin, 1 trousers, 2 coat and so on.
// The outermost go first, or an inner one would end up below the skin. still(point) names places that must not move, such as the face.
export function tuck(parts, gap = 0.007, deep = 0.035) {
  for (const p of [...parts].sort((a, b) => (b.layer || 0) - (a.layer || 0))) { const over = parts.filter((q) => (q.layer || 0) > (p.layer || 0)); if (!over.length || p.free) continue; const rays = new Rays(over), done = new Map(); for (let i = 0; i < p.own.length; i++) { const o = p.own[i], P = [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]], n = [p.nrm[i * 3], p.nrm[i * 3 + 1], p.nrm[i * 3 + 2]]; let d = done.get(o); if (d === undefined && p.still?.(P)) done.set(o, (d = 0)); if (d === undefined) { const t = rays.hit(...sub(P, mul(n, deep)), ...n, deep * 2); d = t === Infinity || Math.abs(dot(rays.normal(), n)) < 0.4 ? 0 : Math.max(-deep, Math.min(0, t - deep - gap)); done.set(o, d); } if (d) for (let j = 0; j < 3; j++) p.pos[i * 3 + j] += n[j] * d; } normals(p); }
}
// Soft pushes on a figure before it is dressed: [{ at, r, by: [x, y, z], grow: [x, y, z], both: also on the other side }]
export function press(P, list) { for (const b of list) for (const m of b.both ? [1, -1] : [1]) for (let i = 0; i < P.length; i += 3) { const q = [P[i] * m - b.at[0], P[i + 1] - b.at[1], P[i + 2] - b.at[2]], d = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2]) / (b.r * b.r); if (d >= 1) continue; const k = (1 - d) ** 2, s = b.by || [0, 0, 0], g = b.grow || [1, 1, 1]; P[i] += (s[0] + q[0] * (g[0] - 1)) * k * m; P[i + 1] += (s[1] + q[1] * (g[1] - 1)) * k; P[i + 2] += (s[2] + q[2] * (g[2] - 1)) * k; } }
