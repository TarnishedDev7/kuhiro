// Geometry, photo painting and baking for build-weapons.mjs: shapes are built from rows of rings, every texel is painted from
// photographs in metres, and shade and worn edges are found with rays, the way textures were made by hand for old games.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] ?? true; };
export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.resolve(String(arg('cache', path.join(ROOT, 'tools/.cache/ph')))), need = createRequire(path.resolve(String(arg('npm', ROOT)), 'x.js'));
const sharp = need('sharp'), { MeshoptSimplifier } = await import(pathToFileURL(need.resolve('meshoptimizer'))); await MeshoptSimplifier.ready;

// ---------------------------------------------------------------- numbers and vectors
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const rnd = (seed) => { let s = seed | 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const hash = (x, y = 0) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const wave = (x, y = 0) => { const a = Math.floor(x), b = Math.floor(y), u = smooth(0, 1, x - a), v = smooth(0, 1, y - b); return lerp(lerp(hash(a, b), hash(a + 1, b), u), lerp(hash(a, b + 1), hash(a + 1, b + 1), u), v); }; // smooth random, 0..1
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mid = (ps) => ps.reduce((s, p) => add(s, p, 1 / ps.length), [0, 0, 0]);
export function turn(p, axis, a, at = [0, 0, 0]) { const q = sub(p, at), u = unit(axis), c = Math.cos(a), s = Math.sin(a), x = cross(u, q), d = dot(u, q) * (1 - c); return [at[0] + q[0] * c + x[0] * s + u[0] * d, at[1] + q[1] * c + x[1] * s + u[1] * d, at[2] + q[2] * c + x[2] * s + u[2] * d]; }
// A curve through keys [[x, a, b, ...], ...]. Gives one number, or a list when a key has several.
export function K(keys) {
  const n = keys.length, many = keys[0].length > 2;
  return (x) => {
    let i = 0; while (i < n - 2 && x > keys[i + 1][0]) i++; const a = keys[i], b = keys[i + 1], p = keys[i - 1], q = keys[i + 2], h = b[0] - a[0], t = clamp((x - a[0]) / h), t2 = t * t, t3 = t2 * t;
    const out = a.slice(1).map((v, k) => { const d = (b[k + 1] - v) / h, m0 = p ? (b[k + 1] - p[k + 1]) / (b[0] - p[0]) : d, m1 = q ? (q[k + 1] - v) / (q[0] - a[0]) : d; return v * (2 * t3 - 3 * t2 + 1) + b[k + 1] * (3 * t2 - 2 * t3) + m0 * h * (t3 - 2 * t2 + t) + m1 * h * (t3 - t2); });
    return many ? out : out[0];
  };
}

// ---------------------------------------------------------------- colours: [r, g, b] from 0 to 1, as they look on a screen
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], mul = (a, k) => (typeof k === 'number' ? [a[0] * k, a[1] * k, a[2] * k] : [a[0] * k[0], a[1] * k[1], a[2] * k[2]]);
export const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, sat = (c, k) => { const l = lum(c); return [l + (c[0] - l) * k, l + (c[1] - l) * k, l + (c[2] - l) * k]; };
export const con = (c, k, at = 0.4) => [at + (c[0] - at) * k, at + (c[1] - at) * k, at + (c[2] - at) * k];

// ---------------------------------------------------------------- photographs from Poly Haven (CC0)
async function get(url, file) { const f = path.join(CACHE, file); if (fs.existsSync(f) && fs.statSync(f).size) return fs.readFileSync(f); const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' } }); if (!r.ok) throw new Error(`${r.status} ${url}`); const b = Buffer.from(await r.arrayBuffer()); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); return b; }
const list = async (id) => JSON.parse(await get(`https://api.polyhaven.com/files/${id}`, `files/${id}.json`)), used = new Set();
class Photo {
  constructor(w, h, a) { this.w = w; this.h = h; this.levels = [{ w, h, a }]; while (w > 3 && h > 3) { const W = w >> 1, H = h >> 1, b = new Float32Array(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { const i = (2 * y * w + 2 * x) * 3 + c; b[(y * W + x) * 3 + c] = (a[i] + a[i + 3] + a[i + w * 3] + a[i + w * 3 + 3]) / 4; } this.levels.push({ w: w = W, h: h = H, a: a = b }); } }
  at(x, y, lod = 0, mirror = true) { // whole pictures. Every second one is mirrored, so a cut-out never shows a seam
    const L = this.levels[clamp(Math.round(lod), 0, this.levels.length - 1)], f = (v) => { const i = Math.floor(v), r = v - i; return mirror && i & 1 ? 1 - r : r; }, u = f(x) * L.w - 0.5, v = f(y) * L.h - 0.5, x0 = clamp(Math.floor(u), 0, L.w - 1), y0 = clamp(Math.floor(v), 0, L.h - 1), x1 = Math.min(x0 + 1, L.w - 1), y1 = Math.min(y0 + 1, L.h - 1), p = clamp(u - x0), q = clamp(v - y0), o = [0, 0, 0];
    for (let c = 0; c < 3; c++) o[c] = lerp(lerp(L.a[(y0 * L.w + x0) * 3 + c], L.a[(y0 * L.w + x1) * 3 + c], p), lerp(L.a[(y1 * L.w + x0) * 3 + c], L.a[(y1 * L.w + x1) * 3 + c], p), q); return o;
  }
}
async function open(buf, crop) { let s = sharp(buf).removeAlpha(); if (crop) s = s.extract({ left: crop[0], top: crop[1], width: crop[2], height: crop[3] }); const { data, info } = await s.raw().toBuffer({ resolveWithObject: true }), a = new Float32Array(data.length); for (let i = 0; i < a.length; i++) a[i] = data[i] / 255; return new Photo(info.width, info.height, a); }
// A photo of a surface, or a piece of the texture of a scanned object (map names that file).
export async function photo(id, crop, map) {
  used.add(id); const f = await list(id); if (map === undefined && f.Diffuse) { const u = f.Diffuse['1k'].jpg; return open(await get(u.url, `tex/${path.basename(u.url)}`), crop); }
  const inc = f.gltf['1k'].gltf.include, key = Object.keys(inc).find((k) => k.includes(map || '_diff')); return open(await get(inc[key].url, `models/${id}/${key}`), crop);
}
export const texel = { m: 0.001 }; // metres covered by one texel of the piece being painted
// Lays a photo on a surface: metres = how wide it is there. Returns (x, y) in metres -> colour.
export const lay = (ph, metres, { turn: r = 0, x: ox = 0, y: oy = 0, stretch = 1 } = {}) => { const k = 1 / metres, asp = ph.w / ph.h; return (x, y) => { const a = r ? y : x, b = r ? x : y; return ph.at((a + ox) * k, ((b + oy) * k * asp) / stretch, Math.log2((texel.m * ph.w) / metres)); }; };
// The same, with the small bumps of the material lit from the upper left, because the picture itself has no light in it.
export const bump = (f, k = 1) => (x, y) => { const d = texel.m * 0.75, c = f(x, y), e = lum(f(x - d, y - d)) - lum(f(x + d, y + d)); return mul(c, clamp(1 - e * k, 0.45, 1.6)); };

// ---------------------------------------------------------------- rays
export class Bvh {
  constructor(P, I) {
    this.P = P; this.I = I; const n = I.length / 3, C = new Float32Array(n * 3), o = (this.o = Uint32Array.from({ length: n }, (_, i) => i)); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) C[i * 3 + k] = (P[I[i * 3] * 3 + k] + P[I[i * 3 + 1] * 3 + k] + P[I[i * 3 + 2] * 3 + k]) / 3; this.B = []; this.L = [];
    const build = (a, b) => {
      const id = this.L.length, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; this.L.push(null); for (let i = a; i < b; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) { const v = P[I[o[i] * 3 + j] * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } this.B[id] = [...lo, ...hi];
      if (b - a <= 4) { this.L[id] = [a, b, -1]; return id; } const s = hi.map((v, k) => v - lo[k]), ax = s.indexOf(Math.max(...s)), m = (a + b) >> 1; o.subarray(a, b).sort((p, q) => C[p * 3 + ax] - C[q * 3 + ax]); const l = build(a, m), r = build(m, b); this.L[id] = [l, r, 0]; return id;
    }; if (n) build(0, n); this.stack = new Int32Array(128);
  }
  ray(ox, oy, oz, dx, dy, dz, max = 1e9, any = false) { // { t, i, u, v } of the first hit, or null
    const { P, I, B, L, o, stack } = this, ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12); let sp = 0, best = null; if (!L.length) return null; stack[sp++] = 0;
    while (sp) {
      const id = stack[--sp], b = B[id], x1 = (b[0] - ox) * ix, x2 = (b[3] - ox) * ix, y1 = (b[1] - oy) * iy, y2 = (b[4] - oy) * iy, z1 = (b[2] - oz) * iz, z2 = (b[5] - oz) * iz, t0 = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2), 0), t1 = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2), max); if (t0 > t1) continue;
      const l = L[id]; if (l[2] === 0) { stack[sp++] = l[0]; stack[sp++] = l[1]; continue; }
      for (let q = l[0]; q < l[1]; q++) {
        const i = o[q], a = I[i * 3] * 3, c = I[i * 3 + 1] * 3, e = I[i * 3 + 2] * 3, ax = P[c] - P[a], ay = P[c + 1] - P[a + 1], az = P[c + 2] - P[a + 2], bx = P[e] - P[a], by = P[e + 1] - P[a + 1], bz = P[e + 2] - P[a + 2], px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz; if (Math.abs(det) < 1e-16) continue;
        const f = 1 / det, sx = ox - P[a], sy = oy - P[a + 1], sz = oz - P[a + 2], u = (sx * px + sy * py + sz * pz) * f; if (u < 0 || u > 1) continue; const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) * f; if (v < 0 || u + v > 1) continue;
        const t = (bx * qx + by * qy + bz * qz) * f; if (t > 1e-6 && t < max) { max = t; best = { t, i, u, v }; if (any) return best; }
      }
    }
    return best;
  }
}

// ---------------------------------------------------------------- scanned objects, used as the fine original that a simple shape is painted from
export class Scan {
  constructor(P, UV, I, ph) { Object.assign(this, { P, UV, I, ph }); }
  static async open(id, re = /./) {
    used.add(id); const f = (await list(id)).gltf['1k'].gltf, dir = `models/${id}/`, g = JSON.parse(await get(f.url, dir + path.basename(f.url))), bin = await get(f.include[g.buffers[0].uri].url, dir + g.buffers[0].uri), ph = await photo(id, null, '_diff');
    const read = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], T = { 5126: [4, 'readFloatLE'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'] }[a.componentType], st = v.byteStride || n * T[0], o = new Float64Array(a.count * n), at = (v.byteOffset || 0) + (a.byteOffset || 0); for (let q = 0; q < a.count; q++) for (let k = 0; k < n; k++) o[q * n + k] = bin[T[1]](at + q * st + k * T[0]); return o; };
    const P = [], UV = [], I = [], quat = (v, [x, y, z, w]) => { const t = cross([x, y, z], v).map((q) => q * 2), c = cross([x, y, z], t); return [v[0] + w * t[0] + c[0], v[1] + w * t[1] + c[1], v[2] + w * t[2] + c[2]]; };
    for (const n of g.nodes) { if (n.mesh === undefined || !re.test(n.name)) continue; for (const p of g.meshes[n.mesh].primitives) { const base = P.length / 3, a = read(p.attributes.POSITION), u = read(p.attributes.TEXCOORD_0); for (let i = 0; i < a.length; i += 3) { let v = [a[i], a[i + 1], a[i + 2]]; if (n.scale) v = v.map((q, k) => q * n.scale[k]); if (n.rotation) v = quat(v, n.rotation); if (n.translation) v = add(v, n.translation); P.push(...v); } for (const q of u) UV.push(q); for (const q of read(p.indices)) I.push(base + q); } }
    return new Scan(P, UV, I, ph);
  }
  // bends, moves or scales the scan: fn([x, y, z]) -> [x, y, z]
  map(fn) { const P = []; for (let i = 0; i < this.P.length; i += 3) P.push(...fn([this.P[i], this.P[i + 1], this.P[i + 2]])); return new Scan(P, this.UV, this.I, this.ph); }
  get box() { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < this.P.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], this.P[i]); hi[k] = Math.max(hi[k], this.P[i]); } return { lo, hi, size: hi.map((v, k) => v - lo[k]), mid: hi.map((v, k) => (v + lo[k]) / 2) }; }
  get bvh() { return (this.tree ||= new Bvh(this.P, this.I)); }
  // The colour of the scan nearest to a point p of the simple shape with normal n; ao of the fine surface is mixed in by k.
  colour(p, n, reach = 0.012, k = 0.55) {
    const b = this.bvh, a = add(p, n, reach); let h = b.ray(...a, -n[0], -n[1], -n[2], reach * 2.6); if (!h) { h = b.ray(...add(p, n, -reach * 0.3), ...n, reach * 2); if (!h) return null; }
    const [i, j, l] = [this.I[h.i * 3], this.I[h.i * 3 + 1], this.I[h.i * 3 + 2]], w = 1 - h.u - h.v, uv = [0, 1].map((q) => this.UV[i * 2 + q] * w + this.UV[j * 2 + q] * h.u + this.UV[l * 2 + q] * h.v); const c = this.ph.at(uv[0], uv[1], this.lod || 0, false); if (!k) return c;
    // the fine shape: how much its true surface leans away from the simple one
    const pt = (q) => [this.P[q * 3], this.P[q * 3 + 1], this.P[q * 3 + 2]], f = unit(cross(sub(pt(j), pt(i)), sub(pt(l), pt(i)))), lit = Math.abs(dot(f, unit(add(n, [0.25, 0.5, -0.1])))) , flat = Math.abs(dot(n, unit(add(n, [0.25, 0.5, -0.1])))); return mul(c, clamp(1 + (lit - flat) * k * 1.6, 0.4, 1.5));
  }
  // a coarse mesh of about n triangles that keeps the outline: { P, I }
  coarse(n) {
    const key = new Map(), P = [], ix = []; for (const i of this.I) { const p = [this.P[i * 3], this.P[i * 3 + 1], this.P[i * 3 + 2]], k = p.map((v) => Math.round(v * 2e5)).join(); if (!key.has(k)) { key.set(k, P.length / 3); P.push(...p); } ix.push(key.get(k)); }
    const [out] = MeshoptSimplifier.simplify(new Uint32Array(ix), new Float32Array(P), 3, n * 3, 1); return { P, I: [...out] };
  }
}

// ---------------------------------------------------------------- shapes
export const shapes = [];
// a: around the long side of the shape, b: along it. box: [x, y, w, h] on the 512 page. paint(c) gives the colour of a texel; without it a piece shares what another one painted there.
export class Shape {
  constructor(name, page, item = name) { Object.assign(this, { name, page, item, P: [], UV: [], ST: [], K: [], M: [], T: [] }); shapes.push(this); }
  v(p, uv, st = [0, 0], k = 0, m = [0, 0, 0]) { this.P.push(p); this.UV.push(uv); this.ST.push(st); this.K.push(k); this.M.push(m); return this.P.length - 1; }
  // out: a direction the front must look to
  tri(a, b, c, o) { if (o.out) { const n = cross(sub(this.P[b], this.P[a]), sub(this.P[c], this.P[a])); if (dot(n, o.out) < 0) [b, c] = [c, b]; } this.T.push([a, b, c, o]); }
  quad(a, b, c, d, o) { this.tri(a, b, c, o); this.tri(a, c, d, o); }
  // A skin over a row of rings (lists of points). along: the page direction of the length. face: where flat bands look to.
  loft(rings, o) {
    const n = rings[0].length, open = o.open, m = open ? n : n + 1, [X, Y, W, H] = o.box, first = this.T.length, rows = [], grow = [0], girth = rings.map((r) => { const g = [0]; for (let j = 1; j < m; j++) g.push(g[j - 1] + len(sub(r[j % n], r[j - 1]))); return g; }), big = Math.max(...girth.map((g) => g.at(-1)));
    for (let i = 1; i < rings.length; i++) grow.push(grow[i - 1] + (o.even ? 1 : len(sub(mid(rings[i]), mid(rings[i - 1]))) + 1e-6 + 0.35 * Math.abs(girth[i].at(-1) - girth[i - 1].at(-1)) / TAU)); const L = grow.at(-1);
    rings.forEach((r, i) => { const row = []; for (let j = 0; j < m; j++) { const u = grow[i] / L, v = girth[i][j] / (girth[i].at(-1) || 1), k = o.k ? (typeof o.k === 'function' ? o.k(i, j % n) : o.k) : 0; row.push(this.v(r[j % n], o.along === 'y' ? [X + v * W, Y + u * H] : [X + u * W, Y + v * H], [(o.s0 || 0) + (o.even ? u : grow[i]), v * big], k, o.m ? o.m(i, j % n) : undefined)); } rows.push(row); });
    let sign = 0; for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < m - 1; j++) { const a = this.P[rows[i][j]], b = this.P[rows[i][j + 1]], c = this.P[rows[i + 1][j]], q = cross(sub(b, a), sub(c, a)); sign += dot(q, sub(mid([a, b, c]), mid([...rings[i], ...rings[i + 1]]))); }
    const flip = (o.inside ? -1 : 1) * sign < 0; for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < m - 1; j++) { const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j + 1], d = rows[i + 1][j], same = (p, q) => len(sub(this.P[p], this.P[q])) < 1e-7, t = (p, q, r) => { if (same(p, q) || same(q, r) || same(p, r)) return; if (o.face) this.tri(p, q, r, { ...o, out: o.face }); else this.T.push(flip ? [p, r, q, o] : [p, q, r, o]); }; if ((i + j) & 1 || o.straight) { t(a, b, c); t(a, c, d); } else { t(a, b, d); t(b, c, d); } }
    if (o.capA) this.cap(rings[0], { ...o, ...o.capA, out: sub(mid(rings[0]), mid(rings[1])) }); if (o.capB) this.cap(rings.at(-1), { ...o, ...o.capB, out: sub(mid(rings.at(-1)), mid(rings.at(-2))) }); return this.T.length - first;
  }
  // closes a ring; dome lifts its middle
  cap(ring, o) {
    const c = mid(ring), out = unit(o.out), ax = unit(sub(ring[0], c)), ay = unit(cross(out, ax)), [X, Y, W, H] = o.box, q = ring.map((p) => [dot(sub(p, c), ax), dot(sub(p, c), ay)]), r = Math.max(...q.map((p) => Math.hypot(...p))), put = (p, [x, y]) => this.v(p, [X + (0.5 + x / r / 2) * W, Y + (0.5 + y / r / 2) * H], [x, y], typeof o.k === 'function' ? 0 : o.k || 0);
    const ids = ring.map((p, i) => put(p, q[i])); if (o.dome) { const m = put(add(c, out, o.dome), [0, 0]); ids.forEach((a, i) => this.tri(a, ids[(i + 1) % ids.length], m, { ...o, out })); } else for (let i = 1; i < ids.length - 1; i++) this.tri(ids[0], ids[i], ids[i + 1], { ...o, out });
  }
  // a round or flat cord along a path. r(i) or r: [half width, half thickness] or one radius
  tube(path, r, sides, o) { return this.loft(sweep(path, r, sides, o.up, o.twist), o); }
  // joins two rows of vertices with different numbers of points, both running the same way
  stitch(A, B, key, o) { let i = 0, j = 0; while (i < A.length - 1 || j < B.length - 1) { const nextA = i < A.length - 1 ? key(this.P[A[i + 1]]) : Infinity, nextB = j < B.length - 1 ? key(this.P[B[j + 1]]) : Infinity; if (nextA <= nextB) { this.tri(A[i], A[i + 1], B[j], o); i++; } else { this.tri(A[i], B[j], B[j + 1], o); j++; } } }
  // A coarse mesh of a scan, unfolded from six sides into the box.
  stone({ P, I }, o) {
    const side = [[], [], [], [], [], []], pt = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; for (let i = 0; i < I.length; i += 3) { const p = [pt(I[i]), pt(I[i + 1]), pt(I[i + 2])], n = cross(sub(p[1], p[0]), sub(p[2], p[0])), a = n.map(Math.abs), k = a.indexOf(Math.max(...a)); side[k * 2 + (n[k] < 0 ? 1 : 0)].push(p); }
    const ax = [[2, 1], [2, 1], [0, 2], [0, 2], [0, 1], [0, 1]], info = side.map((ts, s) => { const lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const t of ts) for (const p of t) for (let q = 0; q < 2; q++) { lo[q] = Math.min(lo[q], p[ax[s][q]]); hi[q] = Math.max(hi[q], p[ax[s][q]]); } return { ts, s, lo, w: ts.length ? hi[0] - lo[0] : 0, h: ts.length ? hi[1] - lo[1] : 0 }; }).filter((q) => q.ts.length).sort((a, b) => b.h - a.h);
    const [X, Y, W, H] = o.box, G = 3, fit = (k) => { let x = 0, y = 0, row = 0; for (const f of info) { const w = f.w * k + G, h = f.h * k + G; if (x + w > W && x) { x = 0; y += row; row = 0; } if (w > W) return false; f.x = x; f.y = y; x += w; row = Math.max(row, h); } return y + row <= H; }; let a = 1, b = 20000; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (fit(m)) a = m; else b = m; } fit(a);
    for (const f of info) for (const t of f.ts) { const ids = t.map((p) => { const q = [(p[ax[f.s][0]] - f.lo[0]) * a, (p[ax[f.s][1]] - f.lo[1]) * a]; return this.v(p, [X + f.x + q[0], Y + f.y + q[1]], [p[ax[f.s][0]], p[ax[f.s][1]]], o.k || 0); }); this.T.push([...ids, o]); }
  }
  // turns loose triangles into finished vertices with soft or hard edges
  finish() {
    const at = new Map(), T = this.T.filter(([a, b, c]) => len(cross(sub(this.P[b], this.P[a]), sub(this.P[c], this.P[a]))) > 1e-12), F = T.map(([a, b, c]) => cross(sub(this.P[b], this.P[a]), sub(this.P[c], this.P[a]))), key = (p) => p.map((v) => Math.round(v * 4e4)).join(); T.forEach((t, i) => { for (let j = 0; j < 3; j++) { const k = key(this.P[t[j]]); if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
    const out = new Map(), o = (this.out = { P: [], N: [], UV: [], ST: [], K: [], M: [], G: [], I: [], T: T.map((t) => t[3]) }); T.forEach((t, i) => { const lim = Math.cos(((t[3].crease ?? 55) * Math.PI) / 180), f = unit(F[i]); for (let j = 0; j < 3; j++) { let n = [0, 0, 0]; for (const q of at.get(key(this.P[t[j]]))) if (q === i || dot(unit(F[q]), f) > lim) n = add(n, F[q]); n = unit(n); const g = t[3].gloss || 0, k = `${t[j]}|${n.map((v) => Math.round(v * 200))}|${g}`; if (!out.has(k)) { out.set(k, o.P.length); o.P.push(this.P[t[j]]); o.N.push(n); o.UV.push(this.UV[t[j]]); o.ST.push(this.ST[t[j]]); o.K.push(this.K[t[j]]); o.M.push(this.M[t[j]]); o.G.push(g); } o.I.push(out.get(k)); } });
    return o;
  }
}
// rings around a path. r: number, [half width, half thickness], or a function of the step
export function sweep(path, r, sides, up = [0, 0, 1], twist = 0) {
  const n = path.length; let u = up; return path.map((p, i) => { const d = unit(sub(path[Math.min(i + 1, n - 1)], path[Math.max(i - 1, 0)])); u = unit(sub(u, d.map((v) => v * dot(u, d)))); const w = cross(d, u), q = typeof r === 'function' ? r(i, i / (n - 1)) : r, [a, b] = Array.isArray(q) ? q : [q, q]; return Array.from({ length: sides }, (_, j) => { const t = (j / sides) * TAU + twist * i + (sides === 4 ? Math.PI / 4 : 0); return add(add(p, w, Math.cos(t) * a), u, Math.sin(t) * b); }); });
}
// an oval lying across the y axis: half widths on both sides of its middle
export const oval = (y, rx, zb, zf, n = 10, { x = 0, pow = 2.25, lean = 0, from = 0 } = {}) => Array.from({ length: n }, (_, j) => { const t = (j / n) * TAU + from, c = Math.cos(t), s = Math.sin(t), f = (v) => Math.sign(v) * Math.abs(v) ** (2 / pow), z = (zf + zb) / 2 + (f(c) * (zf - zb)) / 2; return [x + f(s) * rx, y + lean * z, z]; });

// ---------------------------------------------------------------- the painter
const fast = !!arg('fast', false);
function raster(o, i, res, fn) { // calls fn for every texel of triangle i on a page of res texels
  const [a, b, c] = [o.I[i * 3], o.I[i * 3 + 1], o.I[i * 3 + 2]], k = res / 512, [A, B, C] = [o.UV[a], o.UV[b], o.UV[c]].map((q) => [q[0] * k, q[1] * k]), d = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); if (Math.abs(d) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]) - 1)), x1 = Math.min(res - 1, Math.ceil(Math.max(A[0], B[0], C[0]) + 1)), y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]) - 1)), y1 = Math.min(res - 1, Math.ceil(Math.max(A[1], B[1], C[1]) + 1)), e = 0.75, la = Math.hypot(C[0] - B[0], C[1] - B[1]) / Math.abs(d), lb = Math.hypot(C[0] - A[0], C[1] - A[1]) / Math.abs(d), lc = Math.hypot(B[0] - A[0], B[1] - A[1]) / Math.abs(d);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5 - A[0], py = y + 0.5 - A[1], v = (px * (C[1] - A[1]) - (C[0] - A[0]) * py) / d, w = ((B[0] - A[0]) * py - px * (B[1] - A[1])) / d, u = 1 - v - w; if (u < -e * la || v < -e * lb || w < -e * lc) continue; fn(y * res + x, a, b, c, u, v, w, u >= 0 && v >= 0 && w >= 0); }
}
const DIRS = Array.from({ length: fast ? 10 : 36 }, (_, i) => { const n = fast ? 10 : 36, r = Math.sqrt((i + 0.5) / n), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]; });
export async function bake(page, { grade = (c) => c, reach = 0.05, rim = 0.005 } = {}) {
  const t0 = Date.now(), list = shapes.filter((s) => s.page === page), S = fast ? 512 : 1024, G = 256, col = new Float32Array(S * S * 3), has = new Uint8Array(S * S), ao = new Float32Array(G * G), cv = new Float32Array(G * G), ok = new Uint8Array(G * G), trees = new Map();
  for (const s of list) if (!trees.has(s.item)) { const P = [], I = []; for (const q of shapes.filter((z) => z.item === s.item)) { const b = P.length / 3; for (const p of q.out.P) P.push(...p); for (const i of q.out.I) I.push(b + i); } trees.set(s.item, new Bvh(P, I)); }
  for (const s of list) { const o = s.out, tree = trees.get(s.item); for (let i = 0; i < o.T.length; i++) if (o.T[i].paint) raster(o, i, G, (j, a, b, c, u, v, w, inside) => {
    if (ok[j] === 2 || (ok[j] && !inside)) return; ok[j] = inside ? 2 : 1; const q = (X, k) => X[a][k] * u + X[b][k] * v + X[c][k] * w, p = [q(o.P, 0), q(o.P, 1), q(o.P, 2)], n = unit([q(o.N, 0), q(o.N, 1), q(o.N, 2)]), x = unit(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), y = cross(n, x), r = hash(j, 7) * TAU, cr = Math.cos(r), sr = Math.sin(r), R = o.T[i].reach || reach, e = o.T[i].rim || rim; let dark = 0, thin = 0;
    for (const d of DIRS) { const dx = d[0] * cr - d[1] * sr, dy = d[0] * sr + d[1] * cr, D = [0, 1, 2].map((k) => x[k] * dx + y[k] * dy + n[k] * d[2]), h = tree.ray(p[0] + n[0] * 6e-4, p[1] + n[1] * 6e-4, p[2] + n[2] * 6e-4, ...D, R); if (h) dark += 1 - (h.t / R) ** 0.7; const g = tree.ray(p[0] - n[0] * 3e-4, p[1] - n[1] * 3e-4, p[2] - n[2] * 3e-4, -D[0], -D[1], -D[2], e); if (g) thin += 1 - g.t / e; }
    ao[j] = 1 - dark / DIRS.length; cv[j] = thin / DIRS.length;
  }); }
  for (let pass = 0; pass < 6; pass++) { const was = ok.slice(); for (let y = 1; y < G - 1; y++) for (let x = 1; x < G - 1; x++) { const j = y * G + x; if (was[j]) continue; let n = 0, a = 0, b = 0; for (const d of [1, -1, G, -G]) if (was[j + d]) { n++; a += ao[j + d]; b += cv[j + d]; } if (n) { ao[j] = a / n; cv[j] = b / n; ok[j] = 1; } } }
  const read = (F, x, y) => { const u = clamp((x / S) * G - 0.5, 0, G - 1.001), v = clamp((y / S) * G - 0.5, 0, G - 1.001), i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j; return lerp(lerp(F[j * G + i], F[j * G + i + 1], p), lerp(F[(j + 1) * G + i], F[(j + 1) * G + i + 1], p), q); };
  for (const s of list) { const o = s.out; for (let i = 0; i < o.T.length; i++) {
    if (!o.T[i].paint) continue; const [a0, b0, c0] = [o.I[i * 3], o.I[i * 3 + 1], o.I[i * 3 + 2]], ar = len(cross(sub(o.P[b0], o.P[a0]), sub(o.P[c0], o.P[a0]))), ua = Math.abs((o.UV[b0][0] - o.UV[a0][0]) * (o.UV[c0][1] - o.UV[a0][1]) - (o.UV[c0][0] - o.UV[a0][0]) * (o.UV[b0][1] - o.UV[a0][1])) * (S / 512) ** 2; texel.m = Math.sqrt(ar / Math.max(ua, 1e-6)); const paint = o.T[i].paint;
    raster(o, i, S, (j, a, b, c, u, v, w, inside) => { if (has[j] === 2 || (has[j] && !inside)) return; has[j] = inside ? 2 : 1; const q = (X, k) => X[a][k] * u + X[b][k] * v + X[c][k] * w, x = j % S, y = (j / S) | 0, r = paint({ s: q(o.ST, 0), t: q(o.ST, 1), p: [q(o.P, 0), q(o.P, 1), q(o.P, 2)], n: unit([q(o.N, 0), q(o.N, 1), q(o.N, 2)]), ao: read(ao, x, y), cv: read(cv, x, y) }); for (let k = 0; k < 3; k++) col[j * 3 + k] = r[k]; });
  } }
  // shrink to the real size, fill the space between the pieces so that nothing bleeds in from the background
  const N = 512, f = S / N, img = new Float32Array(N * N * 3), full = new Uint8Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let n = 0; const s = [0, 0, 0]; for (let q = 0; q < f; q++) for (let p = 0; p < f; p++) { const j = (y * f + q) * S + x * f + p; if (!has[j]) continue; n++; for (let k = 0; k < 3; k++) s[k] += col[j * 3 + k]; } if (n) { full[y * N + x] = 1; for (let k = 0; k < 3; k++) img[(y * N + x) * 3 + k] = s[k] / n; } }
  for (let pass = 0; pass < 24; pass++) { const was = full.slice(); let any = false; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const j = y * N + x; if (was[j]) continue; let n = 0; const s = [0, 0, 0]; for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + p, Y = y + q, i = Y * N + X; if (X < 0 || Y < 0 || X >= N || Y >= N || !was[i]) continue; n++; for (let k = 0; k < 3; k++) s[k] += img[i * 3 + k]; } if (n) { any = true; full[j] = 1; for (let k = 0; k < 3; k++) img[j * 3 + k] = s[k] / n; } } if (!any) break; }
  const buf = Buffer.alloc(N * N * 3); for (let i = 0; i < N * N; i++) { const c = full[i] ? grade([img[i * 3], img[i * 3 + 1], img[i * 3 + 2]]) : [0.2, 0.19, 0.18]; for (let k = 0; k < 3; k++) buf[i * 3 + k] = clamp(c[k]) * 255 + 0.5; }
  const file = path.join(ROOT, `assets/tex/${page}.jpg`); fs.mkdirSync(path.dirname(file), { recursive: true }); await sharp(buf, { raw: { width: N, height: N, channels: 3 } }).sharpen({ sigma: 0.6, m1: 0.6, m2: 1.2 }).jpeg({ quality: 86, chromaSubsampling: '4:4:4' }).toFile(file); console.log(page, `${(fs.statSync(file).size / 1024).toFixed(0)} KB`, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// ---------------------------------------------------------------- output
export function writeModels(name) {
  const g = { asset: { version: '2.0', generator: 'tools/build-weapons.mjs' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [] }, bin = []; let at = 0;
  const put = (T, a, n, type, target, norm) => { const b = Buffer.from(new T(a).buffer), acc = { bufferView: g.bufferViews.length, componentType: { Float32Array: 5126, Uint16Array: 5123, Uint8Array: 5121 }[T.name], count: a.length / n, type }; if (norm) acc.normalized = true; if (type === 'VEC3' && target === 34962 && !norm) { acc.min = [0, 1, 2].map((k) => Math.min(...a.filter((_, i) => i % 3 === k))); acc.max = [0, 1, 2].map((k) => Math.max(...a.filter((_, i) => i % 3 === k))); } g.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length, target }); const pad = (4 - (b.length % 4)) % 4; bin.push(b, Buffer.alloc(pad)); at += b.length + pad; g.accessors.push(acc); return g.accessors.length - 1; };
  for (const s of shapes) { const o = s.out, at = { POSITION: put(Float32Array, o.P.flat(), 3, 'VEC3', 34962), NORMAL: put(Float32Array, o.N.flat(), 3, 'VEC3', 34962), TEXCOORD_0: put(Float32Array, o.UV.flatMap(([u, v]) => [u / 512, 1 - v / 512]), 2, 'VEC2', 34962) }; if (o.G.some(Boolean)) at._GLOSS = put(Float32Array, o.G, 1, 'SCALAR', 34962); if (o.K.some(Boolean)) at._KIND = put(Float32Array, o.K, 1, 'SCALAR', 34962); if (o.M.some((m) => len(m) > 0)) at._SHIFT = put(Float32Array, o.M.flat(), 3, 'VEC3', 34962); g.meshes.push({ name: s.name, primitives: [{ attributes: at, indices: put(Uint16Array, o.I, 1, 'SCALAR', 34963) }] }); g.scenes[0].nodes.push(g.nodes.length); g.nodes.push({ name: s.name, mesh: g.meshes.length - 1, extras: { page: s.page, ...s.extras } }); }
  g.buffers.push({ byteLength: at }); const js = Buffer.from(JSON.stringify(g)), jp = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]), body = Buffer.concat(bin), head = Buffer.alloc(20), h2 = Buffer.alloc(8); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + jp.length + body.length, 8); head.writeUInt32LE(jp.length, 12); head.write('JSON', 16); h2.writeUInt32LE(body.length, 0); h2.write('BIN\0', 4);
  const file = path.join(ROOT, `assets/models/${name}.glb`); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.concat([head, jp, h2, body])); console.log(name, `${(fs.statSync(file).size / 1024).toFixed(0)} KB`); for (const s of shapes) console.log('  ', s.name.padEnd(16), s.out.T.length, 'triangles', s.out.P.length, 'vertices');
}
export function credits(what) { const f = path.join(ROOT, 'assets/CREDITS.txt'), old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; for (const id of used) { const l = `texture ${what} - Poly Haven "${id}" - CC0 public domain - https://polyhaven.com/a/${id}\n`; if (!old.includes(l)) fs.appendFileSync(f, l); } }
