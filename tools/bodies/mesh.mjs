// Mesh work for the body builder: triangles, rays, hiding what cannot be seen, simplifying, texture layout and writing GLB.
import { BONES, V3 } from './human.mjs';
const N = BONES.length;

// { V, W, t, faces } -> triangles whose corners are unique in position and texture coordinate, with smooth normals
export function part(name, src, { keep, flip = false, tris = 0, ...rest } = {}) {
  const map = new Map(), pos = [], uv = [], own = [], idx = [], tag = [];
  const at = (v, t) => { const k = v * 1e6 + t; let i = map.get(k); if (i === undefined) { i = own.length; map.set(k, i); own.push(v); pos.push(src.V[v * 3], src.V[v * 3 + 1], src.V[v * 3 + 2]); const q = src.t[t] || [0, 0]; uv.push(q[0], q[1]); } return i; };
  const d2 = (a, b) => { let s = 0; for (let n = 0; n < 3; n++) s += (src.V[a * 3 + n] - src.V[b * 3 + n]) ** 2; return s; };
  src.faces.forEach((f, fi) => {
    if (keep && !keep(f, fi)) return; const c = f.v.map((v, k) => [v, f.t[k]]); if (flip) c.reverse();
    if (c.length === 4 && d2(c[1][0], c[3][0]) < d2(c[0][0], c[2][0])) c.push(c.shift()); // the shorter diagonal
    for (let k = 2; k < c.length; k++) { idx.push(at(...c[0]), at(...c[k - 1]), at(...c[k])); tag.push(fi); }
  });
  const p = { name, pos: Float64Array.from(pos), uv: Float64Array.from(uv), own: Int32Array.from(own), idx: Uint32Array.from(idx), tag, W: src.W, budget: tris, ...rest }; normals(p); return p;
}
export function normals(p) {
  const top = Math.max(-1, ...chunkMax(p.own)) + 1, acc = new Float64Array(top * 3), { pos, idx, own } = p;
  for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; for (const k of [idx[i], idx[i + 1], idx[i + 2]]) for (let j = 0; j < 3; j++) acc[own[k] * 3 + j] += n[j]; }
  p.nrm = new Float64Array(pos.length); for (let i = 0; i < own.length; i++) { const o = own[i] * 3, l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1; for (let j = 0; j < 3; j++) p.nrm[i * 3 + j] = acc[o + j] / l; }
}
const chunkMax = (a) => { let m = -1; for (const v of a) if (v > m) m = v; return [m]; };

// ---- rays
export class Rays { // a bounding box tree over the triangles of several parts
  constructor(parts) {
    let n = 0; for (const p of parts) n += p.idx.length / 3; const T = (this.T = new Float64Array(n * 9)), C = new Float64Array(n * 3); this.who = new Int32Array(n); this.tri = new Int32Array(n); let k = 0;
    parts.forEach((p, pi) => { for (let i = 0; i < p.idx.length; i += 3) { for (let c = 0; c < 3; c++) for (let j = 0; j < 3; j++) T[k * 9 + c * 3 + j] = p.pos[p.idx[i + c] * 3 + j]; for (let j = 0; j < 3; j++) C[k * 3 + j] = (T[k * 9 + j] + T[k * 9 + 3 + j] + T[k * 9 + 6 + j]) / 3; this.who[k] = pi; this.tri[k] = i / 3; k++; } });
    const ids = (this.ids = Int32Array.from({ length: n }, (_, i) => i)), nodes = (this.nodes = []);
    const grow = (a, b) => {
      const id = nodes.length, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; nodes.push(null); for (let i = a; i < b; i++) for (let c = 0; c < 9; c++) { const v = T[ids[i] * 9 + c], j = c % 3; if (v < lo[j]) lo[j] = v; if (v > hi[j]) hi[j] = v; }
      if (b - a <= 4) { nodes[id] = [...lo, ...hi, a, b, 0]; return id; } let ax = 0; for (let j = 1; j < 3; j++) if (hi[j] - lo[j] > hi[ax] - lo[ax]) ax = j; const s = Array.from(ids.subarray(a, b)).sort((x, y) => C[x * 3 + ax] - C[y * 3 + ax]); ids.set(s, a); const m = (a + b) >> 1; const l = grow(a, m), r = grow(m, b); nodes[id] = [...lo, ...hi, l, r, 1]; return id;
    }; if (n) grow(0, n); this.B = Float64Array.from(nodes.flat()); this.stack = new Int32Array(128);
  }
  normal() { const T = this.T, q = this.last * 9, a = [T[q + 3] - T[q], T[q + 4] - T[q + 1], T[q + 5] - T[q + 2]], b = [T[q + 6] - T[q], T[q + 7] - T[q + 1], T[q + 8] - T[q + 2]]; return V3.unit(V3.cross(a, b)); } // of the triangle hit last
  // distance to the nearest triangle along the ray, or Infinity. any: stop at the first one found. skip(part, triangle) leaves some out
  hit(ox, oy, oz, dx, dy, dz, max = 1e9, any = false, skip = null) {
    dx ||= 1e-9; dy ||= 1e-9; dz ||= 1e-9; const { B, T, ids, stack } = this, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 0, best = max; this.last = -1; if (!B.length) return Infinity; stack[sp++] = 0;
    while (sp) {
      const o = stack[--sp] * 9; let t0 = 1e-5, t1 = best, a = (B[o] - ox) * ix, b = (B[o + 3] - ox) * ix; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; a = (B[o + 1] - oy) * iy; b = (B[o + 4] - oy) * iy; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; a = (B[o + 2] - oz) * iz; b = (B[o + 5] - oz) * iz; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue;
      if (B[o + 8]) { stack[sp++] = B[o + 6]; stack[sp++] = B[o + 7]; continue; }
      for (let i = B[o + 6]; i < B[o + 7]; i++) {
        const id = ids[i], q = id * 9, e1x = T[q + 3] - T[q], e1y = T[q + 4] - T[q + 1], e1z = T[q + 5] - T[q + 2], e2x = T[q + 6] - T[q], e2y = T[q + 7] - T[q + 1], e2z = T[q + 8] - T[q + 2], px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (det > -1e-14 && det < 1e-14) continue;
        const inv = 1 / det, sx = ox - T[q], sy = oy - T[q + 1], sz = oz - T[q + 2], u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue; const cx = sy * e1z - sz * e1y, cy = sz * e1x - sx * e1z, cz = sx * e1y - sy * e1x, v = (dx * cx + dy * cy + dz * cz) * inv; if (v < 0 || u + v > 1) continue; const t = (e2x * cx + e2y * cy + e2z * cz) * inv;
        if (t > 1e-5 && t < best && !(skip && skip(this.who[id], this.tri[id]))) { best = t; this.last = id; this.lastDet = det; if (any) return t; }
      }
    }
    return best < max ? best : Infinity;
  }
}
const DIRS = Array.from({ length: 96 }, (_, i) => { const y = 1 - (2 * i + 1) / 96, a = i * 2.399963, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; });
// How open the space above a point is, 0..1, for baked shading
export function openness(rays, p, n, reach = 0.4, count = 48) {
  let s = 0, w = 0; const st = 96 / count; for (let i = 0; i < 96; i += st) { let [x, y, z] = DIRS[i]; let d = x * n[0] + y * n[1] + z * n[2]; if (d < 0) { x = -x; y = -y; z = -z; d = -d; } if (d < 0.05) continue; const t = rays.hit(p[0] + n[0] * 0.003, p[1] + n[1] * 0.003, p[2] + n[2] * 0.003, x, y, z, reach); w += d; s += d * (t === Infinity ? 1 : Math.min(1, t / reach) ** 1.5 * 0.85); } return w ? s / w : 1;
}
// Marks the triangles somebody standing outside could ever see, plus one ring around them so that seams stay closed in motion.
export function visible(parts, { ring = 1, inside = null } = {}) {
  const rays = new Rays(parts);
  for (const p of parts) {
    const n = p.idx.length / 3, see = new Uint8Array(n), few = p.furry ? 0 : 2; // a figure without clothes keeps its folds, or they would open as holes
    for (let i = 0; i < n; i++) {
      if (inside && inside(p, i)) { see[i] = 1; continue; } const v = [0, 1, 2].map((c) => p.idx[i * 3 + c] * 3), P = p.pos, A = (j) => P[v[0] + j], e1 = [0, 1, 2].map((j) => P[v[1] + j] - A(j)), e2 = [0, 1, 2].map((j) => P[v[2] + j] - A(j)), g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...g) || 1;
      let out = 0; for (const [a, b] of [[0.33, 0.33], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8]]) { const o = [0, 1, 2].map((j) => A(j) + e1[j] * a + e2[j] * b + (g[j] / l) * 0.0015); for (let k = 0; k < 96; k += 2) { const d = DIRS[k]; if (d[1] < -0.55 || (d[0] * g[0] + d[1] * g[1] + d[2] * g[2]) / l < 0.08) continue; if (rays.hit(o[0], o[1], o[2], d[0], d[1], d[2], 3, true) === Infinity) out++; } if (out > few) break; }
      see[i] = out > few ? 1 : 0;
    }
    for (let r = 0; r < (p.ring ?? ring); r++) { const near = new Set(); for (let i = 0; i < n; i++) if (see[i]) for (let c = 0; c < 3; c++) near.add(p.own[p.idx[i * 3 + c]]); for (let i = 0; i < n; i++) if (!see[i] && [0, 1, 2].some((c) => near.has(p.own[p.idx[i * 3 + c]]))) see[i] = 1; }
    drop(p, (i) => !see[i]);
  }
}
export function drop(p, bad) { const idx = [], tag = []; for (let i = 0; i < p.idx.length / 3; i++) if (!bad(i)) { idx.push(p.idx[i * 3], p.idx[i * 3 + 1], p.idx[i * 3 + 2]); tag.push(p.tag[i]); } p.idx = Uint32Array.from(idx); p.tag = tag; }
export const centre = (p, i) => [0, 1, 2].map((j) => (p.pos[p.idx[i * 3] * 3 + j] + p.pos[p.idx[i * 3 + 1] * 3 + j] + p.pos[p.idx[i * 3 + 2] * 3 + j]) / 3);

// ---- fewer triangles. The corners that remain are original ones, so their texture coordinates and weights stay exact.
export function simplify(p, simplifier, weightOf = null) {
  const target = p.budget; if (!target || p.idx.length / 3 <= target) return p; const n = p.own.length, pos = Float32Array.from(p.pos), at = new Float32Array(n * 5), lock = new Uint8Array(n); let lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { lo[j] = Math.min(lo[j], p.uv[i * 2 + j]); hi[j] = Math.max(hi[j], p.uv[i * 2 + j]); }
  for (let i = 0; i < n; i++) { for (let j = 0; j < 3; j++) at[i * 5 + j] = p.nrm[i * 3 + j]; for (let j = 0; j < 2; j++) at[i * 5 + 3 + j] = (p.uv[i * 2 + j] - lo[j]) / Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-6); if (weightOf && weightOf(i) > 0) lock[i] = 1; }
  const [idx] = simplifier.simplifyWithAttributes(p.idx, pos, 3, at, 5, [0.25, 0.25, 0.25, 0.4, 0.4], weightOf ? lock : null, target * 3, 1, ['Regularize']); const old = new Map(); for (let i = 0; i < p.idx.length; i += 3) old.set(p.idx[i], p.tag[i / 3]); p.idx = idx; p.tag = Array.from({ length: idx.length / 3 }, (_, i) => old.get(idx[i * 3])); return p;
}

// ---- texture layout: every connected piece of the old layout becomes one piece of the new one. zone(centre) cuts a part into areas with their
// own scale (a face needs more pixels than a back), stack lets all pieces of a part share one place (teeth, claws).
export function islands(p) {
  const n = p.own.length, zone = Array.from({ length: p.idx.length / 3 }, (_, i) => (p.zone ? p.zone(centre(p, i)) : 0)), up = Int32Array.from({ length: n * (Math.max(0, ...zone) + 1) }, (_, i) => i), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }, at = (i) => p.idx[i] + zone[Math.floor(i / 3)] * n; for (let i = 0; i < p.idx.length; i += 3) { up[find(at(i))] = find(at(i + 1)); up[find(at(i))] = find(at(i + 2)); }
  const m = new Map(); for (let i = 0; i < p.idx.length; i += 3) { const r = p.stack ? 0 : find(at(i)); if (!m.has(r)) m.set(r, []); m.get(r).push(i / 3); }
  return [...m.values()].map((tris) => {
    let real = 0, flat = 0; const lo = [1e9, 1e9], hi = [-1e9, -1e9], near = [1e9, 1e9, 1e9], far = [-1e9, -1e9, -1e9]; for (const t of tris) { const [a, b, c] = [0, 1, 2].map((k) => p.idx[t * 3 + k]); const e = (i, j, q) => p.pos[j * 3 + q] - p.pos[i * 3 + q], u = [0, 1, 2].map((q) => e(a, b, q)), v = [0, 1, 2].map((q) => e(a, c, q)); real += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; const f = (i, j, q) => p.uv[j * 2 + q] - p.uv[i * 2 + q]; flat += Math.abs(f(a, b, 0) * f(a, c, 1) - f(a, b, 1) * f(a, c, 0)) / 2; for (const i of [a, b, c]) { for (let q = 0; q < 2; q++) { lo[q] = Math.min(lo[q], p.uv[i * 2 + q]); hi[q] = Math.max(hi[q], p.uv[i * 2 + q]); } for (let q = 0; q < 3; q++) { near[q] = Math.min(near[q], p.pos[i * 3 + q]); far[q] = Math.max(far[q], p.pos[i * 3 + q]); } } }
    const c = centre(p, tris[tris.length >> 1]), size = Math.hypot(far[0] - near[0], far[1] - near[1], far[2] - near[2]), k = Math.min(Math.sqrt(real / Math.max(flat, 1e-12)), (1.8 * size) / Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-9)) * (typeof p.detail === 'function' ? p.detail(c, zone[tris[0]]) : p.detail || 1); return { p, tris, lo, hi, w: (hi[0] - lo[0]) * k, h: (hi[1] - lo[1]) * k, k };
  });
}
// Finds the largest scale at which all pieces fit into the square; puts x, y, turned and pixels per unit on each piece.
export function pack(list, size, pad = 3) {
  const order = [...list].sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  const place = (s) => {
    let free = [[0, 0, size, size]]; const put = []; for (const q of order) { const w = q.w * s + pad * 2, h = q.h * s + pad * 2; let best = null; for (const [x, y, fw, fh] of free) for (const turn of [0, 1]) { const a = turn ? h : w, b = turn ? w : h; if (a > fw || b > fh) continue; const score = Math.min(fw - a, fh - b) + y * 0.02; if (!best || score < best.score) best = { x, y, a, b, turn, score }; } if (!best) return null; put.push(best); const next = []; for (const [x, y, fw, fh] of free) { const X = x + fw, Y = y + fh, bx = best.x + best.a, by = best.y + best.b; if (best.x >= X || bx <= x || best.y >= Y || by <= y) { next.push([x, y, fw, fh]); continue; } if (best.x > x) next.push([x, y, best.x - x, fh]); if (bx < X) next.push([bx, y, X - bx, fh]); if (best.y > y) next.push([x, y, fw, best.y - y]); if (by < Y) next.push([x, by, fw, Y - by]); } free = next.filter((r, i) => r[2] > 2 && r[3] > 2 && !next.some((o, j) => i !== j && o[0] <= r[0] && o[1] <= r[1] && o[0] + o[2] >= r[0] + r[2] && o[1] + o[3] >= r[1] + r[3] && (i > j || o[0] !== r[0] || o[1] !== r[1] || o[2] !== r[2] || o[3] !== r[3]))); } return put;
  };
  let lo = 1, hi = 4000, best = null, sc = 0; for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2, r = place(m); if (r) { best = r; sc = m; lo = m; } else hi = m; } order.forEach((q, i) => Object.assign(q, { x: best[i].x + pad, y: best[i].y + pad, turn: best[i].turn, s: sc * q.k })); return sc;
}
export const toAtlas = (q, u, v) => { const a = (u - q.lo[0]) * q.s, b = (q.hi[1] - v) * q.s; return q.turn ? [q.x + b, q.y + a] : [q.x + a, q.y + b]; };

// ---- writing
export function top4(W, v) { const list = []; for (let k = 0; k < N; k++) if (W[v * N + k] > 0.004) list.push([W[v * N + k], k]); list.sort((a, b) => b[0] - a[0]); list.length = Math.min(4, list.length); let s = 0; for (const [w] of list) s += w; const w8 = list.map(([w]) => Math.round((w / s) * 255)); w8[0] += 255 - w8.reduce((a, b) => a + b, 0); const j = list.map(([, k]) => k); while (j.length < 4) { j.push(0); w8.push(0); } return [j, w8]; }

// meshes: [{ name, pos, nrm, uv, joints, weights, color?, idx }] all sharing one skeleton
export function writeGLB(meshes, skeleton, extras) {
  const chunks = [], views = [], acc = []; let off = 0;
  const add = (arr, comp, type, count, target, norm, box) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), padN = (4 - (b.length % 4)) % 4; views.push({ buffer: 0, byteOffset: off, byteLength: b.length, ...(target ? { target } : {}) }); chunks.push(b, Buffer.alloc(padN)); off += b.length + padN; const a = { bufferView: views.length - 1, componentType: comp, count, type }; if (norm) a.normalized = true; if (box) Object.assign(a, box); acc.push(a); return acc.length - 1; };
  const nodes = skeleton.map((b, i) => ({ name: b.name, translation: b.off.map((v) => +v.toFixed(6)), children: skeleton.map((c, k) => (c.parent === i ? k : -1)).filter((k) => k >= 0) })); nodes.forEach((n) => { if (!n.children.length) delete n.children; });
  const ibm = new Float32Array(skeleton.length * 16); skeleton.forEach((b, i) => { const [x, y, z, w] = [-b.q[0], -b.q[1], -b.q[2], b.q[3]], m = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1], h = b.head; for (let r = 0; r < 3; r++) m[12 + r] = -(m[r] * h[0] + m[4 + r] * h[1] + m[8 + r] * h[2]); ibm.set(m, i * 16); });
  const skin = { joints: skeleton.map((_, i) => i), skeleton: 0, inverseBindMatrices: add(ibm, 5126, 'MAT4', skeleton.length) }, out = { asset: { version: '2.0', generator: 'build-bodies' }, scene: 0, scenes: [{ nodes: [0] }], nodes, skins: [skin], meshes: [], materials: [{ name: 'body' }] };
  for (const m of meshes) {
    const n = m.pos.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); }
    const nq = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) nq[i * 4 + j] = Math.round(Math.max(-1, Math.min(1, m.nrm[i * 3 + j])) * 127); const at = { POSITION: add(Float32Array.from(m.pos), 5126, 'VEC3', n, 34962, false, { min: lo, max: hi }) }; at.NORMAL = add(nq, 5120, 'VEC3', n, 34962, true); views[views.length - 1].byteStride = 4; at.TEXCOORD_0 = add(Float32Array.from(m.uv), 5126, 'VEC2', n, 34962); at.JOINTS_0 = add(Uint8Array.from(m.joints), 5121, 'VEC4', n, 34962); at.WEIGHTS_0 = add(Uint8Array.from(m.weights), 5121, 'VEC4', n, 34962, true); if (m.color) at.COLOR_0 = add(Uint16Array.from(m.color), 5123, 'VEC4', n, 34962, true);
    out.meshes.push({ name: m.name, primitives: [{ attributes: at, indices: add(Uint16Array.from(m.idx), 5123, 'SCALAR', m.idx.length, 34963), material: 0 }] }); out.scenes[0].nodes.push(out.nodes.length); out.nodes.push({ name: m.name, mesh: out.meshes.length - 1, skin: 0 });
  }
  out.scenes[0].extras = extras; out.accessors = acc; out.bufferViews = views; const bin = Buffer.concat(chunks); out.buffers = [{ byteLength: bin.length }]; let js = Buffer.from(JSON.stringify(out)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(12), h1 = Buffer.alloc(8), h2 = Buffer.alloc(8); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + bin.length, 8); h1.writeUInt32LE(js.length, 0); h1.writeUInt32LE(0x4e4f534a, 4); h2.writeUInt32LE(bin.length, 0); h2.writeUInt32LE(0x004e4942, 4); return Buffer.concat([head, h1, js, h2, bin]);
}
