// Carves the village of Pangboche and the climb above it into the land, much finer than the big map can.
//   node tools/build-village.mjs          reads data/height.png + tools/village-plan.mjs, writes data/village.json, data/village.png, data/village_ground.png
// village.png: 16 bit, two channels: height, and how rough the ground is. village_ground.png: what the ground is made of.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePNG, encodePNG } from './png.mjs';
import * as P from './village-plan.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DATA = path.join(ROOT, 'data'), CACHE = path.join(ROOT, 'tools/.cache');
const { ORIGIN: [X0, Z0], STEP, N } = P;

// ---------------------------------------------------------------- helpers
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10); return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v) * 2 - 1; };
const fbm = (x, y, o = 3) => { let a = 0, s = 0.5; for (let i = 0; i < o; i++) { a += vnoise(x, y) * s; s *= 0.5; const t = x * 1.6 - y * 1.2; y = x * 1.2 + y * 1.6 + 17.3; x = t; } return a; };
let seed = 20260; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const cub = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
const X = (i) => X0 + i * STEP, Z = (j) => Z0 + j * STEP, r2 = (v) => Math.round(v * 100) / 100;
const cells = (x0, z0, x1, z1, f) => { const a = Math.max(0, Math.ceil((x0 - X0) / STEP)), b = Math.min(N - 1, Math.floor((x1 - X0) / STEP)), c = Math.max(0, Math.ceil((z0 - Z0) / STEP)), d = Math.min(N - 1, Math.floor((z1 - Z0) / STEP)); for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) f(j * N + i, X(i), Z(j)); };
const grid = (A, x, z) => { const u = clamp((x - X0) / STEP, 0, N - 1.001), v = clamp((z - Z0) / STEP, 0, N - 1.001), i = Math.floor(u), j = Math.floor(v), k = j * N + i, f = u - i, g = v - j; return lerp(lerp(A[k], A[k + 1], f), lerp(A[k + N], A[k + N + 1], f), g); };
const blur = (A, r) => { // three box passes come close to a gaussian
  let a = A.slice(), b = new Float32Array(N * N); const R = Math.max(1, Math.round(r / STEP));
  for (let it = 0; it < 3; it++) { for (let j = 0; j < N; j++) { let s = 0; for (let i = -R; i <= R; i++) s += a[j * N + clamp(i, 0, N - 1)]; for (let i = 0; i < N; i++) { b[j * N + i] = s / (2 * R + 1); s += a[j * N + Math.min(N - 1, i + R + 1)] - a[j * N + Math.max(0, i - R)]; } }
    for (let i = 0; i < N; i++) { let s = 0; for (let j = -R; j <= R; j++) s += b[clamp(j, 0, N - 1) * N + i]; for (let j = 0; j < N; j++) { a[j * N + i] = s / (2 * R + 1); s += b[Math.min(N - 1, j + R + 1) * N + i] - b[Math.max(0, j - R) * N + i]; } } }
  return a;
};
const inPoly = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)); return [Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t), t]; };
const polyD = (p, x, z) => { let d = 1e9; for (let i = 0; i < p.length; i++) d = Math.min(d, segD(x, z, p[i], p[(i + 1) % p.length])[0]); return inPoly(p, x, z) ? -d : d; };
const curve = (pts, step) => { // smooth line through the points, evenly spaced
  const o = []; for (let i = 0; i < pts.length - 1; i++) { const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)], n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 0.25)); for (let s = 0; s < n; s++) o.push(b.map((_, q) => cub(a[q], b[q], c[q], d[q], s / n))); } o.push(pts.at(-1).slice());
  const L = [0]; for (let i = 1; i < o.length; i++) L.push(L[i - 1] + Math.hypot(o[i][0] - o[i - 1][0], o[i][1] - o[i - 1][1]));
  const n = Math.max(1, Math.round(L.at(-1) / step)), out = []; for (let k = 0, i = 0; k <= n; k++) { const s = L.at(-1) * k / n; while (i < o.length - 2 && L[i + 1] < s) i++; const t = clamp((s - L[i]) / (L[i + 1] - L[i] || 1)); out.push(o[i].map((v, q) => lerp(v, o[i + 1][q], t))); } return out;
};

// ---------------------------------------------------------------- 1. the land as it was
const world = JSON.parse(fs.readFileSync(path.join(DATA, 'world.json'), 'utf8')), img = decodePNG(fs.readFileSync(path.join(DATA, 'height.png'))), BN = img.w, U = world.size;
const BIG = new Float32Array(BN * BN); for (let k = 0; k < BIG.length; k++) BIG[k] = world.near[0] + (img.data[k * 2] * 256 + img.data[k * 2 + 1]) * (world.near[1] - world.near[0]) / 65535;
// The big map already has paths and round building plots cut into it. The stage before that is the natural hillside.
const stage = fs.existsSync(CACHE) && fs.readdirSync(CACHE).find((f) => f.startsWith('eroded-')), NAT = stage ? new Float32Array(new Uint8Array(fs.readFileSync(path.join(CACHE, stage))).buffer) : BIG;
if (!stage) console.log('  natural land not in the cache (run build-terrain.mjs once): using the finished map instead');
const bigU = (x) => (x / U + 0.5) * BN - 0.5;
const bicubic = (A, x, z) => { const u = bigU(x), v = bigU(z), i = Math.floor(u), j = Math.floor(v), r = []; for (let q = -1; q < 3; q++) { const k = (j + q) * BN + i; r.push(cub(A[k - 1], A[k], A[k + 1], A[k + 2], u - i)); } return cub(...r, v - j); };
const bilinear = (A, x, z) => { const u = bigU(x), v = bigU(z), i = Math.floor(u), j = Math.floor(v), k = j * BN + i; return lerp(lerp(A[k], A[k + 1], u - i), lerp(A[k + BN], A[k + BN + 1], u - i), v - j); };
const H = new Float32Array(N * N); cells(-1e9, -1e9, 1e9, 1e9, (k, x, z) => { H[k] = bicubic(NAT, x, z); });

// ---------------------------------------------------------------- 2. river and stream
const wet = new Float32Array(N * N).fill(1e9), wetY = new Float32Array(N * N);
const wetLine = (pts, reach) => { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (Math.max(a[0], b[0]) < X0 - 20 || Math.max(a[1], b[1]) < Z0 - 20 || Math.min(a[0], b[0]) > X(N) + 20 || Math.min(a[1], b[1]) > Z(N) + 20) continue; cells(Math.min(a[0], b[0]) - reach, Math.min(a[1], b[1]) - reach, Math.max(a[0], b[0]) + reach, Math.max(a[1], b[1]) + reach, (k, x, z) => { const [d, t] = segD(x, z, a, b), e = d - lerp(a[3], b[3], t) / 2; if (e < wet[k]) { wet[k] = e; wetY[k] = lerp(a[2], b[2], t); } }); } };
const rivers = world.rivers.map((R) => { const p = []; for (let i = 0; i < R.length; i += 4) p.push([R[i], R[i + 1], R[i + 2], R[i + 3]]); return p; }); for (const R of rivers) wetLine(R, 16);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, e = wet[k]; if (e > 14) continue; const x = X(i), z = Z(j), y = wetY[k], stones = fbm(x / 1.7, z / 1.7, 3), edge = e + fbm(x / 5, z / 5, 2) * 1.6;
  const bank = edge < 0 ? y - 1.15 + smooth(-2.4, 0, edge) * 0.85 + stones * 0.35 : y - 0.3 + smooth(0, 1.5, edge) * 0.75 + stones * 0.3; H[k] = lerp(bank, Math.max(H[k], y + 0.35), smooth(1.2, 8.5, edge)); }
// the little stream only ever runs downhill
const stream = curve(P.STREAM, 1.5); { let y = 1e9; const s = blur(H, 1.2); for (const q of stream) { y = Math.min(y - 0.03, grid(s, q[0], q[1]) - 0.35); q[3] = q[2]; q[2] = y; } }
{ const e2 = wet.slice(), before = wet.slice(); wet.fill(1e9); const y2 = wetY.slice(); wetLine(stream, 7);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, e = wet[k]; if (e < 6) { const x = X(i), z = Z(j), stones = fbm(x / 1.1, z / 1.1, 3), edge = e + fbm(x / 2.5, z / 2.5, 2) * 0.7, bed = wetY[k] - 0.42 + stones * 0.25; H[k] = lerp(bed, H[k], smooth(-0.3, 2.6, edge)); } if (before[k] < e) { wet[k] = e2[k]; wetY[k] = y2[k]; } } }

// ---------------------------------------------------------------- 3. the wild hillside: cattle steps on the grass, layers and cracks in the cliffs
{ const base = blur(H, 1.2); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i, x = X(i), z = Z(j), sl = Math.hypot(base[k + 1] - base[k - 1], base[k + N] - base[k - N]) / (2 * STEP), dry = smooth(2, 7, wet[k]);
  const grass = smooth(0.26, 0.42, sl) * (1 - smooth(0.75, 1, sl)) * dry, rock = smooth(0.82, 1.25, sl) * dry, q = base[k] / 0.55 + fbm(x / 9, z / 9, 3) * 1.6, t = q - Math.floor(q), p = (base[k] + x * 0.16 - z * 0.1) / 2.3 + fbm(x / 14, z / 14, 3) * 1.3, u = p - Math.floor(p);
  H[k] += (smooth(0.45, 1, t) - t) * 0.22 * grass * smooth(-0.25, 0.35, fbm(x / 23, z / 23, 2)) + ((smooth(0.3, 0.72, u) - u) * 1.5 + (1 - Math.abs(vnoise(x / 2.6, z / 2.6)) - 0.6) * 0.9 + fbm(x / 1.5, z / 1.5, 2) * 0.5) * rock; } }

// ---------------------------------------------------------------- 4. level ground for houses, and lanes that are never steeper than a stair
const S = blur(H, 1.6), LINE = 1, MAX = 0.6, key = (p) => p[0].toFixed(1) + '|' + p[1].toFixed(1);
const pad = (x, z, a, w, d) => { const c = Math.cos(a), s = Math.sin(a), at = (u, v) => [x + c * u + s * v, z - s * u + c * v]; return { x, z, a, w, d, at, poly: [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)], mean: () => { let t = 0, n = 0; for (let u = -0.4; u < 0.5; u += 0.2) for (let v = -0.4; v < 0.5; v += 0.2) { const q = at(u * w, v * d); t += grid(S, q[0], q[1]); n++; } return t / n; }, dist(px, pz) { const dx = px - x, dz = pz - z, u = Math.abs(dx * c - dz * s) - w / 2, v = Math.abs(dx * s + dz * c) - d / 2; return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0); } }; };
const square = pad(P.SQUARE.x, P.SQUARE.z, P.SQUARE.a, P.SQUARE.w, P.SQUARE.d); square.y = square.mean();
const court = pad(P.YARD.x, P.YARD.z, P.YARD.a, P.YARD.w, P.YARD.d); court.y = court.mean() + 0.7;
const lanes = [...P.LANES, ...Object.entries(P.DOORS).map(([id, pts]) => ({ id: 'door-' + id, kind: 'mud', w: 1.3, door: true, pts }))].map((l) => ({ ...l, line: curve(l.pts, LINE) }));
const roads = lanes.filter((l) => !l.door), roadD = (x, z) => { let d = 1e9; for (const l of roads) for (let i = 1; i < l.line.length; i++) d = Math.min(d, segD(x, z, l.line[i - 1], l.line[i])[0] - l.w / 2); return d; };
const M = 0.75; // level ground around the walls of a house
const houses = P.HOUSES.map((h) => {
  if (h.kind === 'gompa') return { ...h, foot: pad(h.x, h.z, h.a, h.w, h.d), pad: pad(h.x, h.z, h.a, h.w + 2, h.d + 2), y: court.y };
  let yard = h.yard, p; for (;; yard -= 0.25) { p = pad(h.x + Math.sin(h.a) * yard / 2, h.z + Math.cos(h.a) * yard / 2, h.a, h.w + 2 * M, h.d + 2 * M + yard); if (yard <= 0.9) break; let ok = true; for (let t = -0.5; t <= 0.5 && ok; t += 0.125) for (const [u, v] of [[t, 0.5], [0.5, t], [-0.5, t]]) if (roadD(...p.at(u * p.w, v * p.d)) < 0.5) ok = false; if (ok) break; }
  return { ...h, yard, foot: pad(h.x, h.z, h.a, h.w, h.d), pad: p, y: p.mean() };
});
const nodes = new Map(), node = (p) => { const k = key(p); if (!nodes.has(k)) nodes.set(k, { x: p[0], z: p[1], y: grid(S, p[0], p[1]), next: [] }); return nodes.get(k); };
for (const l of lanes) { l.nodes = l.line.map((p, i) => (i === 0 || i === l.line.length - 1 ? node(p) : { x: p[0], z: p[1], y: grid(S, p[0], p[1]), next: [] })); for (let i = 1; i < l.nodes.length; i++) { l.nodes[i].next.push(l.nodes[i - 1]); l.nodes[i - 1].next.push(l.nodes[i]); } if (l.door) for (const n of l.nodes) { const h = houses.find((q) => 'door-' + q.id === l.id); if (h.pad.dist(n.x, n.z) < -0.2) n.fix = h.y; } }
const all = lanes.flatMap((l) => l.nodes.map((n) => [n, l])), nodeList = [...new Set(all.map(([n]) => n))];
for (const l of lanes) for (const n of [l.nodes[0], l.nodes.at(-1)]) { if (n.next.length > 1 || n.fix !== undefined) continue; let b = null, bd = 1.6; for (const [m, o] of all) { if (o === l) continue; const d = Math.hypot(m.x - n.x, m.z - n.z); if (d < bd) { bd = d; b = m; } } if (b) { b.next.push(n); n.next.push(b); } } // ends that touch another lane are tied to it
const fix = (x, z, y, r) => { for (const n of nodeList) if (Math.hypot(n.x - x, n.z - z) < r) n.fix = y; };
for (const n of nodeList) { n.y0 = n.y; if (square.dist(n.x, n.z) < 0) n.fix = square.y; if (court.dist(n.x, n.z) < 0) n.fix = court.y; }
const water = grid(wetY, (P.BRIDGE.a[0] + P.BRIDGE.b[0]) / 2, (P.BRIDGE.a[1] + P.BRIDGE.b[1]) / 2), deckY = water + 2.35; fix(...P.BRIDGE.a, deckY, 1.2); fix(...P.BRIDGE.b, deckY, 1.2);
{ let b = null, bd = 1e9; for (const q of stream) for (const n of nodeList) { const d = Math.hypot(n.x - q[0], n.z - q[1]); if (d < bd) { bd = d; b = q; } } fix(b[0], b[1], b[2] - 0.1, 1.4); } // the street fords the stream
for (let it = 0; it < 1200; it++) for (const n of nodeList) { if (n.fix !== undefined) { n.y = n.fix; continue; } let s = 0, lo = -1e9, hi = 1e9; for (const m of n.next) { const d = Math.max(0.3, Math.hypot(m.x - n.x, m.z - n.z)); s += m.y; lo = Math.max(lo, m.y - MAX * d); hi = Math.min(hi, m.y + MAX * d); } const t = lerp(s / n.next.length, n.y0, 0.05); n.y = lo > hi ? (lo + hi) / 2 : clamp(t, lo, hi); }
for (const l of lanes) l.line.forEach((p, i) => { p[2] = l.nodes[i].y; });

// distance to the nearest lane, its height, where across and along it a point lies
const laneD = new Float32Array(N * N).fill(1e9), laneY = new Float32Array(N * N), laneQ = new Float32Array(N * N), laneU = new Float32Array(N * N), laneS = new Float32Array(N * N), laneOf = new Int16Array(N * N).fill(-1);
lanes.forEach((l, li) => { const R = l.w / 2 + 4, D = new Map(); for (let i = 1; i < l.line.length; i++) { const a = l.line[i - 1], b = l.line[i]; cells(Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, (k, x, z) => { const [d, t] = segD(x, z, a, b), o = D.get(k); if (!o || d < o[0]) D.set(k, [d, lerp(a[2], b[2], t), ((x - a[0]) * (b[1] - a[1]) - (z - a[1]) * (b[0] - a[0]) > 0 ? 1 : -1) * d, i + t]); }); }
  for (const [k, [d, y, u, s]] of D) { const e = d - l.w / 2, q = (1 - smooth(0, 3.4, e)) / Math.max(0.04, d / (l.w / 2)) ** 3; if (q > 0) { laneY[k] += q * y; laneQ[k] += q; } if (e < laneD[k]) { laneD[k] = e; laneU[k] = u; laneS[k] = s; laneOf[k] = li; } } });
for (let k = 0; k < N * N; k++) if (laneQ[k] > 0) laneY[k] /= laneQ[k];

// ---------------------------------------------------------------- 5. potato fields: terraces that follow the slope, cut into plots
const C = blur(H, 2.6), zone = new Float32Array(N * N), riser = [], plots = [];
const contour = (F, level, box, ok) => { // lines where F crosses a level
  const segs = [], [x0, z0, x1, z1] = box, a = Math.floor((x0 - X0) / STEP), b = Math.ceil((x1 - X0) / STEP), c = Math.floor((z0 - Z0) / STEP), d = Math.ceil((z1 - Z0) / STEP);
  for (let j = c; j < d; j++) for (let i = a; i < b; i++) { const k = j * N + i, v = [F[k] - level, F[k + 1] - level, F[k + N + 1] - level, F[k + N] - level], e = []; if (!ok(k)) continue; const cs = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]; for (let q = 0; q < 4; q++) { const r = (q + 1) % 4; if ((v[q] > 0) !== (v[r] > 0)) { const t = v[q] / (v[q] - v[r]); e.push([X(lerp(cs[q][0], cs[r][0], t)), Z(lerp(cs[q][1], cs[r][1], t)), q % 2 === 0 ? (q === 0 ? k : k + N) * 2 : (q === 1 ? k + 1 : k) * 2 + 1]); } } for (let q = 0; q + 1 < e.length; q += 2) segs.push([e[q], e[q + 1]]); }
  const ends = new Map(); segs.forEach((s, n) => s.forEach((p) => { if (!ends.has(p[2])) ends.set(p[2], []); ends.get(p[2]).push(n); })); const used = new Set(), out = [];
  const follow = (p, line) => { for (;;) { const n = (ends.get(p[2]) || []).find((q) => !used.has(q)); if (n === undefined) return line; used.add(n); p = segs[n][0][2] === p[2] ? segs[n][1] : segs[n][0]; line.push(p); } };
  segs.forEach((s, n) => { if (used.has(n)) return; used.add(n); const f = follow(s[1], [s[0], s[1]]), r = follow(s[0], [s[0]]); out.push([...r.reverse().slice(0, -1), ...f].map((p) => [p[0], p[1]])); }); return out;
};
const simplify = (p, tol) => { if (p.length < 3) return p; let m = 0, mi = 0; const a = p[0], b = p.at(-1), same = Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6; for (let i = 1; i < p.length - 1; i++) { const d = same ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : segD(p[i][0], p[i][1], a, b)[0]; if (d > m) { m = d; mi = i; } } return m > tol ? [...simplify(p.slice(0, mi + 1), tol).slice(0, -1), ...simplify(p.slice(mi), tol)] : [a, b]; };
const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
for (const f of P.FIELDS) {
  const box = [Math.min(...f.pts.map((p) => p[0])) - 1, Math.min(...f.pts.map((p) => p[1])) - 1, Math.max(...f.pts.map((p) => p[0])) + 1, Math.max(...f.pts.map((p) => p[1])) + 1], F = new Float32Array(N * N), V = new Float32Array(N * N), strip = new Int16Array(N * N), T = new Float32Array(N * N), lab = new Int32Array(N * N), W = new Float32Array(N * N), c = Math.cos(f.turn), s = Math.sin(f.turn), sd = f.id.length * 97 + f.id.charCodeAt(0);
  const edges = []; for (let m = -40; m < 60; m++) edges.push((m + hash(m, sd) * 0.55) * f.cell);
  cells(...box, (k, x, z) => { V[k] = (x + 600) * c + (z - 900) * s + fbm(x / 19 + sd, z / 19, 2) * 5; let m = 0; while (edges[m + 1] < V[k]) m++; strip[k] = m; F[k] = (C[k] + fbm(x / 16, z / 16 + sd, 2) * 0.9) / f.step + hash(m, sd + 5); W[k] = smooth(-0.6, 2.2, -polyD(f.pts, x, z)); });
  cells(...box, (k, x, z) => { if (W[k] <= 0) return; const gr = Math.hypot(F[k + 1] - F[k - 1], F[k + N] - F[k - N]) / (2 * STEP), fw = clamp(0.62 * Math.min(gr, 1.2), 0.04, 0.5), n = Math.floor(F[k]), t = F[k] - n, warp = C[k] - F[k] * f.step, tread = (m, u) => (m + 0.5) * f.step + warp + 0.13 * f.step * (u - 0.5); // height of one plot, tilted a little to the valley
    let y = tread(n, t), edge = 1; if (t < fw / 2) { edge = smooth(-fw / 2, fw / 2, t); y = lerp(tread(n - 1, t + 1), y, edge); edge = 0; } else if (t > 1 - fw / 2) { y = lerp(y, tread(n + 1, t - 1), smooth(-fw / 2, fw / 2, t - 1)); edge = 0; }
    const rows = Math.sin((F[k] * f.step / Math.max(0.12, gr * f.step)) * 3.6) * 0.06; T[k] = y + rows * edge; lab[k] = edge && W[k] > 0.85 && laneD[k] > 0.7 && !houses.some((h) => h.pad.dist(x, z) < 0.6) ? (strip[k] + 1) * 1000 + n + 500 : 0; });
  cells(...box, (k) => { if (W[k] > 0) { H[k] = lerp(H[k], T[k], W[k]); zone[k] = Math.max(zone[k], W[k]); } });
  let lo = 1e9, hi = -1e9; cells(...box, (k) => { if (W[k] > 0.5) { lo = Math.min(lo, F[k]); hi = Math.max(hi, F[k]); } });
  for (let n = Math.floor(lo); n <= Math.ceil(hi); n++) for (const m of new Set(strip)) riser.push(...contour(F, n, box, (k) => W[k] > 0.55 && strip[k] === m && strip[k + 1] === m && strip[k + N] === m).filter((p) => p.length > 4));
  for (const e of edges) riser.push(...contour(V, e, box, (k) => W[k] > 0.55).filter((p) => p.length > 5).map((p) => Object.assign(p, { side: true })));
  const seen = new Uint8Array(N * N); cells(...box, (k0) => { if (!lab[k0] || seen[k0]) return; const st = [k0], L = lab[k0], comp = []; seen[k0] = 1; while (st.length) { const k = st.pop(); comp.push(k); for (const q of [k + 1, k - 1, k + N, k - N]) if (lab[q] === L && !seen[q]) { seen[q] = 1; st.push(q); } } if (comp.length < 90) return;
    const Q = new Float32Array(N * N); let y = 0; for (const k of comp) { Q[k] = 1; y += T[k]; } const line = contour(Q, 0.5, box, () => true).sort((a, b) => area(b) - area(a))[0], pts = simplify(line, 0.45).slice(0, -1); if (pts.length > 3 && area(pts) > 18) { const m = comp[comp.length >> 1], gx = C[m + 4] - C[m - 4], gz = C[m + 4 * N] - C[m - 4 * N]; plots.push({ pts: pts.map((p) => p.map(r2)), y: r2(y / comp.length), a: r2(Math.atan2(-gx, -gz)) }); } });
}

// ---------------------------------------------------------------- 6. cut lanes and level ground into the land
const round = (x, z, r, y) => ({ x, z, y, dist: (px, pz) => Math.hypot(px - x, pz - z) - r, r });
const small = [...P.CHORTENS.map(([x, z, , k]) => round(x, z, 1.7 * k)), round(P.SPOTS.view[0], P.SPOTS.view[1], 3.4), round(P.SPOTS.ridge[0], P.SPOTS.ridge[1], 1.8), round(P.SPOTS.well[0] + 0.4, P.SPOTS.well[1] - 1.2, 2.2), round(P.SPOTS.start[0], P.SPOTS.start[1], 1.6)].map((q) => ({ ...q, y: grid(S, q.x, q.z) }));
for (const [x, z, a, len] of P.MANI) { const m = pad(x, z, a, len + 0.8, 2.2); small.push({ ...m, y: m.mean(), r: len / 2 + 1.5 }); }
small.push({ ...pad(P.BRIDGE.a[0], P.BRIDGE.a[1] - 1, 0, 3.2, 3), y: deckY, r: 3 }, { ...pad(P.BRIDGE.b[0], P.BRIDGE.b[1] + 1, 0, 3.2, 3), y: deckY, r: 3 });
const level = [...houses.map((h) => ({ ...h.pad, y: h.y, r: Math.hypot(h.pad.w, h.pad.d) / 2, dist: h.pad.dist })), { ...square, r: 12, dist: square.dist }, { ...court, r: 14, dist: court.dist }, ...small];
const core = new Float32Array(N * N).fill(NaN), sumQ = new Float32Array(N * N), sumY = new Float32Array(N * N), maxW = new Float32Array(N * N), built = new Float32Array(N * N);
const reach = (dy) => lerp(2.4, 0.55, smooth(0.35, 0.85, Math.abs(dy))); // small differences become a bank, big ones a wall
const pull = (k, d, y) => { const f = reach(y - H[k]); if (d >= f) return; const w = 1 - smooth(0, f, d), q = w / (1.001 - w); sumQ[k] += q; sumY[k] += q * y; maxW[k] = Math.max(maxW[k], w); };
for (const p of level) cells(p.x - p.r - 3, p.z - p.r - 3, p.x + p.r + 3, p.z + p.r + 3, (k, x, z) => { const d = p.dist(x, z); if (d <= 0) { core[k] = p.y; built[k] = 1; } else pull(k, d, p.y); });
for (let k = 0; k < N * N; k++) { if (laneD[k] <= 0) core[k] = laneY[k]; else if (laneD[k] < 2.5) pull(k, laneD[k], laneY[k]); }
for (let k = 0; k < N * N; k++) { if (core[k] === core[k]) H[k] = core[k]; else if (sumQ[k] > 0) H[k] = lerp(H[k], sumY[k] / sumQ[k], maxW[k]); }
// feet have worn the middle of the paths down, in two or three braided grooves
for (let k = 0; k < N * N; k++) if (laneD[k] < 0 && !built[k]) { const l = lanes[laneOf[k]], hw = l.w / 2, u = laneU[k], s = laneS[k], rel = Math.abs(u) / hw; if (l.kind === 'mud' && !l.door) { const g = (o, p, q) => Math.exp(-(((u - o * hw * Math.sin(s * p + q)) / 0.32) ** 2)); H[k] -= (0.09 * (1 - rel * rel) + 0.07 * g(0.55, 0.13, laneOf[k]) + 0.05 * g(0.7, 0.071, laneOf[k] * 2 + 2)) * smooth(0, 3, s) * smooth(0, 3, l.line.length - 1 - s); } else H[k] -= 0.03 * (1 - rel * rel); }

// ---------------------------------------------------------------- 7. how rough the ground is, and what it is made of
const mk = decodePNG(fs.readFileSync(path.join(DATA, 'masks.png'))), mask = (x, z, c) => { const n = mk.w, u = clamp((x / U + 0.5) * n - 0.5, 0, n - 1.001), v = clamp((z / U + 0.5) * n - 0.5, 0, n - 1.001), i = Math.floor(u), j = Math.floor(v), k = (j * n + i) * 4 + c, g = u - i, d = mk.data; return lerp(lerp(d[k], d[k + 4], g), lerp(d[k + n * 4], d[k + n * 4 + 4], g), v - j) / 255; };
const rough = new Float32Array(N * N), ground = new Uint8Array(N * N * 4), slopeS = blur(H, 0.6);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, x = X(i), z = Z(j), l = laneOf[k] >= 0 ? lanes[laneOf[k]] : null, e = laneD[k];
  const inLane = l ? 1 - smooth(-0.35, 0.55, e + fbm(x / 1.3, z / 1.3, 2) * 0.35) : 0, yard = built[k] * 0.55, paved = l && l.kind !== 'mud' ? 1 : 0, stony = l && !l.door && l.kind === 'mud' ? 0.4 : 0, sq = square.dist(x, z) < 0.6 || court.dist(x, z) < 0.4 ? 1 : 0;
  rough[k] = Math.min(1 - inLane * (l ? { mud: l.door ? 0.94 : 0.86, slab: 0.95, steps: 1 }[l.kind] : 0), 1 - built[k] * 0.94, 1 - zone[k] * 0.72, l && e < 1.2 ? lerp(0.15, 1, smooth(0, 1.2, e)) : 1) * (wet[k] < 0 ? 0.6 : 1);
  const o = k * 4, sl = i > 1 && j > 1 && i < N - 2 && j < N - 2 ? Math.hypot(slopeS[k + 2] - slopeS[k - 2], slopeS[k + 2 * N] - slopeS[k - 2 * N]) / (4 * STEP) : 0;
  ground[o] = 255 * Math.max(inLane * (paved ? 0.75 : 1), yard); ground[o + 1] = 255 * clamp(Math.max(inLane * paved, inLane * stony, sq * 0.8 * built[k]));
  ground[o + 2] = 255 * zone[k] * (1 - inLane) * (1 - built[k]) * (1 - smooth(0.5, 0.9, sl)); ground[o + 3] = 255 * clamp(1 - smooth(-0.2, 3.2, wet[k] + fbm(x / 3, z / 3, 2) * 1.8)); }
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, w = smooth(1, 17, Math.min(i, j, N - 1 - i, N - 1 - j) * STEP); if (w >= 1) continue; const x = X(i), z = Z(j); H[k] = lerp(bilinear(BIG, x, z), H[k], w); rough[k] = lerp((1 - mask(x, z, 0) * 0.93) * (1 - mask(x, z, 1)), rough[k], w); }

// ---------------------------------------------------------------- 8. walls. Each point stands at y and the wall is h high, so its top is at y + h
const taken = new Uint8Array(N * N), walls = [], onLand = (x, z) => x > X0 + 4 && z > Z0 + 4 && x < X(N) - 4 && z < Z(N) - 4, idx = (x, z) => Math.round((z - Z0) / STEP) * N + Math.round((x - X0) / STEP);
const mark = (x, z, r) => cells(x - r, z - r, x + r, z + r, (k, a, b) => { if (Math.hypot(a - x, b - z) < r) taken[k] = 1; }), footD = (x, z) => { let d = 1e9; for (const h of houses) if (Math.abs(h.x - x) < 12 && Math.abs(h.z - z) < 12) d = Math.min(d, h.foot.dist(x, z)); return d; };
const wallAlong = (line, kind, o = {}) => { const p = curve(line, 0.8), run = []; let cur = null;
  p.forEach(([x, z], i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, q = 0.62, h1 = grid(H, x + nx * q, z + nz * q), h2 = grid(H, x - nx * q, z - nz * q), diff = Math.abs(h1 - h2), k = idx(x, z);
    const free = onLand(x, z) && !taken[k] && laneD[k] > 0.05 && wet[k] > 0.4 && footD(x, z) > (kind === 'retaining' ? 0.1 : 0.45) && (!o.ok || o.ok(x, z, i / (p.length - 1))), want = kind === 'retaining' ? diff > (o.min || 0.62) : diff < 0.85;
    if (free && want) (cur ||= []).push([x, z, h1, h2]); else { if (cur) run.push(cur); cur = null; } }); if (cur) run.push(cur);
  for (const r of run) { if (r.length < (kind === 'retaining' ? 3 : 4)) continue; const cap = o.cap ?? 0.16, h = kind === 'retaining' ? Math.max(...r.map((q) => Math.abs(q[2] - q[3]))) + cap + 0.12 : o.h; const pts = r.map(([x, z, h1, h2]) => [x, z, kind === 'retaining' ? Math.max(h1, h2) + cap - h : Math.min(h1, h2) - 0.04]), keep = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1); walls.push({ kind, h: r2(h), pts: keep.map((q) => q.map(r2)) }); for (const q of r) mark(q[0], q[1], 0.75); } };
const ring = (p, g) => { const q = pad(p.x, p.z, p.a, p.w + 2 * g, p.d + 2 * g).poly; return [0, 1, 2, 3].map((i) => [q[i], q[(i + 1) % 4]]); };
for (const h of houses) for (const e of ring(h.pad, 0.28)) wallAlong(e, 'retaining');
for (const s of [square, court]) for (const e of ring(s, 0.28)) wallAlong(e, 'retaining', { cap: s === court ? 0.85 : 0.45 });
for (const s of small) if (s.poly) for (const e of ring(s, 0.28)) wallAlong(e, 'retaining');
const beside = (l, side, g) => l.line.map((p, i) => { const a = l.line[Math.max(0, i - 1)], b = l.line[Math.min(l.line.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, o = side * (l.w / 2 + g); return [p[0] - (b[1] - a[1]) / L * o, p[1] + (b[0] - a[0]) / L * o]; }).filter((_, i, A) => i % 2 === 0 || i === A.length - 1);
for (const l of roads) for (const s of [1, -1]) wallAlong(beside(l, s, 0.3), 'retaining', { min: 0.72, cap: 0.1 });
for (const r of riser) wallAlong(simplify(r, 0.12), 'retaining', { min: r.side ? 0.55 : 0.5, cap: r.side ? 0.3 : 0.05 });
const walled = { h1: 1, h2: 1.05, h4: 0.95, h6: 1, h7: 1.1, h10: 1, h13: 0.9, h15: 1.05, h17: 1.05, h18: 0.9, h20: 1, h21: 0.95, h24: 0.8 };
for (const h of houses) if (walled[h.id] && h.yard > 1.5) { // a shallow yard would shut the door in
  const f = pad(h.pad.x, h.pad.z, h.a, h.pad.w, h.pad.d), v = -f.d / 2 + h.d + 2 * M, side = (u) => [f.at(u, v), f.at(u, f.d / 2)]; for (const e of [side(-f.w / 2 + 0.3), [f.at(-f.w / 2 + 0.3, f.d / 2 - 0.3), f.at(f.w / 2 - 0.3, f.d / 2 - 0.3)], side(f.w / 2 - 0.3)]) wallAlong(e, 'yard', { h: walled[h.id] }); }
for (const e of ring(court, -0.3)) wallAlong(e, 'yard', { h: 1.7, ok: (x, z) => houses.at(-3).pad.dist(x, z) > 0.2 });
for (const e of ring(square, -0.35)) wallAlong(e, 'yard', { h: 0.6, ok: (x, z) => vnoise(x / 4, z / 4) > -0.1 && z > P.SQUARE.z });
// low field walls on both sides of the ways, with gaps where they have fallen down
const sides = { 'trail-sw': [1, 0.75, 34, 200], 'street-1': [1, 1.05], 'street-2': [1, 1], 'trail-ne': [1, 0.75, 0, 74], 'west-lane': [1, 0.95], 'west-lane-2': [1, 0.85], 'fields-path': [1, 0.7], 'cross-lane': [1, 0.9], 'middle-lane': [1, 1], 'monk-lane': [1, 0.85], 'spring-lane': [1, 1], 'spring-end': [1, 0.85], 'low-lane': [1, 0.9], 'river-lane': [1, 0.9], 'climb-1': [1, 0.7], 'far-bank': [1, 0.6, 0, 20] };
for (const l of roads) { const o = sides[l.id]; if (!o) continue; for (const s of [1, -1]) wallAlong(beside(l, s, 0.42 + 0.12 * s), 'field', { h: o[1] + s * 0.06, ok: (x, z, t) => { const m = t * l.line.length; return m >= (o[2] || 0) && m <= (o[3] || 1e9) && vnoise(x / 5 + s * 9, z / 5) > -0.42; } }); }
for (const f of P.FIELDS) wallAlong([...f.pts, f.pts[0]].map((p) => p), 'field', { h: 0.75, ok: (x, z) => vnoise(x / 6, z / 6 + 40) > -0.3 && houses.every((h) => h.pad.dist(x, z) > 0.4) });

// ---------------------------------------------------------------- 9. places for the set dressing
const g = (x, z) => r2(grid(H, x, z)), anchors = [], put = (kind, x, z, a = 0, o = {}) => anchors.push({ kind, x: r2(x), z: r2(z), y: g(x, z), a: r2(a), ...o }), clear = (x, z, r) => { const k = idx(x, z); return !taken[k] && footD(x, z) > r && wet[k] > r; };
for (const h of houses) { const f = h.foot, at = (u, v) => f.at(u, v), side = h.seed % 2 ? 1 : -1, d = h.d / 2, w = h.w / 2, on = (kind, u, v, a) => { const [x, z] = at(u, v); if (clear(x, z, 0.1)) put(kind, x, z, h.a + a, { house: h.id }); };
  if (h.kind === 'gompa') { on('doorstep', 0, d + 0.6, 0); on('bench', -4, d + 0.5, 0); on('bench', 4, d + 0.5, 0); on('prayerwheels', -w - 0.55, 0, -Math.PI / 2); continue; }
  if (h.kind !== 'ruin') { on('doorstep', 1.15, d + 0.45, 0); on('bench', -w * 0.55, d + 0.42, 0); on('woodpile', w + 0.42, -d * 0.2, Math.PI / 2); on('eaves', -w - 0.42, d * 0.1, -Math.PI / 2); } else { on('hearth', 0.6, -0.4, 0); on('rubble', w + 0.5, d * 0.4, Math.PI / 2); }
  if (h.yard > 1.6) { on('yard', w * 0.45, d + 0.8 + h.yard * 0.55, 0); on('corner', -w - M + 0.9, d + h.yard - 0.1, Math.PI); on('corner', w + M - 0.9, d + h.yard - 0.1, Math.PI); } }
{ const at = (u, v) => court.at(u, v); put('flagpole', ...at(0.4, 0.6), court.a); put('hearth', ...at(7.4, -2.6), court.a); put('incense', ...at(-6.6, 1.4), court.a); put('corner', ...at(-9.6, 5), court.a + Math.PI); put('corner', ...at(9.6, 5), court.a + Math.PI); put('corner', ...at(9.6, -5), court.a);
  const q = (u, v) => square.at(u, v); put('hearth', ...q(3.6, 2.6), 0.4); put('bench', ...q(-6.6, 4.4), square.a + Math.PI); put('stall', ...q(-5.8, -4.6), square.a); put('corner', ...q(7.4, 5.4), square.a + Math.PI); put('load', ...q(-1.4, 3.4), 1.1); }
const [wx, wz] = P.SPOTS.well; put('well', wx + 0.5, wz - 1.6, P.SPOTS.well[2] + Math.PI); put('bucket', wx + 1.5, wz - 0.2, 0.6);
{ const [vx, vz] = P.SPOTS.view; put('viewpoint', vx, vz, P.SPOTS.view[2]); put('cairn', vx + 2.2, vz + 2, 0.4); put('bench', vx - 2.4, vz + 0.4, P.SPOTS.view[2] + Math.PI); put('flagpole', vx - 1.2, vz - 2.6, 0); put('cairn', ...[P.SPOTS.ridge[0] - 1.6, P.SPOTS.ridge[1] - 1.2], 0.2); put('bench', P.SPOTS.ridge[0] - 0.4, P.SPOTS.ridge[1] + 1.5, 2.6); }
put('bridge', P.BRIDGE.a[0] - 1.3, P.BRIDGE.a[1] - 1.4, 0); put('bridge', P.BRIDGE.b[0] + 1.3, P.BRIDGE.b[1] + 1.4, Math.PI);
for (const l of roads) { const climb = l.id.startsWith('climb'), gap = climb ? 17 : 13; for (let i = 5 + Math.floor(rnd() * 5); i < l.line.length - 3; i += gap + Math.floor(rnd() * 7)) { const s = rnd() < 0.5 ? 1 : -1, a = l.line[i - 1], b = l.line[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), o = climb ? l.w / 2 + 0.7 : l.w / 2 - 0.45, x = l.line[i][0] - (b[1] - a[1]) / L * o * s, z = l.line[i][1] + (b[0] - a[0]) / L * o * s; if (clear(x, z, 0.5)) put(climb ? 'cairn' : 'road', x, z, Math.atan2(b[0] - a[0], b[1] - a[1]) + (rnd() - 0.5) * 0.7, { lane: l.id }); } }
for (const p of plots) { const c = p.pts.reduce((s, q) => [s[0] + q[0] / p.pts.length, s[1] + q[1] / p.pts.length], [0, 0]); if (inPoly(p.pts, ...c) && rnd() < 0.4) put('field', c[0], c[1], rnd() * 6.28); }

// ---------------------------------------------------------------- 10. write
let lo = 1e9, hi = -1e9; for (const v of H) { lo = Math.min(lo, v); hi = Math.max(hi, v); } lo = Math.floor(lo * 10) / 10; hi = Math.ceil(hi * 10) / 10;
const px = new Uint8Array(N * N * 4); for (let k = 0; k < N * N; k++) { const v = Math.round((H[k] - lo) / (hi - lo) * 65535), a = Math.round(clamp(rough[k]) * 255) * 257; px[k * 4] = v >> 8; px[k * 4 + 1] = v & 255; px[k * 4 + 2] = a >> 8; px[k * 4 + 3] = a & 255; H[k] = lo + v * (hi - lo) / 65535; }
fs.writeFileSync(path.join(DATA, 'village.png'), encodePNG(N, N, 2, 16, px)); fs.writeFileSync(path.join(DATA, 'village_ground.png'), encodePNG(N, N, 4, 8, ground));
const laneOut = lanes.map((l) => ({ id: l.id, kind: l.kind, w: l.w, ...(l.door ? { door: true } : {}), pts: l.line.filter((_, i) => i % 2 === 0 || i === l.line.length - 1).map(([x, z, y]) => [r2(x), r2(z), l.kind === 'mud' ? g(x, z) : r2(y)]) }));
const out = {
  origin: P.ORIGIN, size: N * STEP, step: STEP, n: N, range: [lo, hi],
  houses: houses.map((h, i) => ({ id: h.id, kind: h.kind, x: h.x, z: h.z, y: r2(h.y), a: h.a, w: h.w, d: h.d, floors: h.floors, enter: h.enter, seed: 101 + i * 37, yard: r2(h.yard) })),
  lanes: laneOut, walls, fields: plots,
  chortens: P.CHORTENS.map(([x, z, a, k]) => ({ x, z, y: g(x, z), a, k })), mani: P.MANI.map(([x, z, a, len]) => ({ x, z, y: g(x, z), a, len })),
  gate: { ...P.GATE, y: g(P.GATE.x, P.GATE.z) }, bridge: { a: [P.BRIDGE.a[0], r2(deckY), P.BRIDGE.a[1]], b: [P.BRIDGE.b[0], r2(deckY), P.BRIDGE.b[1]] },
  square: { ...P.SQUARE, y: r2(square.y) }, court: { ...P.YARD, y: r2(court.y) }, stream: stream.map((p) => p.map(r2)),
  dead: P.DEAD.map(([x, z, a, len]) => ({ x, z, y: g(x, z), a, len })), flint: P.FLINT.map(([x, z]) => ({ x, z, y: g(x, z) })),
  spots: Object.fromEntries(Object.entries(P.SPOTS).map(([k, [x, z, a]]) => [k, { x, z, y: g(x, z), a }])), anchors,
};
fs.writeFileSync(path.join(DATA, 'village.json'), JSON.stringify(out));

// ---------------------------------------------------------------- report
for (const l of lanes) { let m = 0, at = null; for (let i = 1; i < l.line.length; i++) { const a = l.line[i - 1], b = l.line[i], s = Math.abs(grid(H, b[0], b[1]) - grid(H, a[0], a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]); if (s > m) { m = s; at = b; } } if (!l.door || m > 0.62) console.log('  ' + l.id.padEnd(14), l.kind.padEnd(5), String(l.line.length).padStart(4) + ' long', l.line[0][2].toFixed(1), '->', l.line.at(-1)[2].toFixed(1), 'steepest', m.toFixed(2), m > 0.62 ? 'at ' + at.map((v) => v.toFixed(1)).join(', ') : ''); }
for (const h of houses) { const d = Math.min(...h.foot.poly.map((p) => roadD(...p))); if (d < 0.4) console.log('  !! ' + h.id, 'stands', d.toFixed(2), 'from a lane'); }
const length = (k) => walls.filter((w) => !k || w.kind === k).reduce((s, w) => s + w.pts.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - w.pts[i - 1][0], p[1] - w.pts[i - 1][1]) : 0), 0), 0).toFixed(0);
console.log('  walls', walls.length, 'pieces:', length('retaining'), 'm retaining,', length('yard'), 'm yard,', length('field'), 'm field; plots', plots.length, '; anchors', anchors.length, '; range', lo, hi);
for (const f of ['village.json', 'village.png', 'village_ground.png']) console.log('  ' + f, (fs.statSync(path.join(DATA, f)).size / 1e3).toFixed(0) + ' KB');
