// The human base: MakeHuman's CC0 mesh with its shape targets, joints, bone weights and fitted clothes, all brought down to
// our own small skeleton. Everything here is in metres, y up, facing +z, the left hand on the +x side.
import fs from 'node:fs';
import path from 'node:path';
import { qarc, qrot, qinv, qmul, qnorm, qaxis } from './bvh.mjs';

export const BONES = [
  ['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'], ['jaw', 'head'],
  ...['L', 'R'].flatMap((s) => [['clav' + s, 'chest'], ['arm' + s, 'clav' + s], ['fore' + s, 'arm' + s], ['hand' + s, 'fore' + s], ['fing' + s, 'hand' + s]]),
  ...['L', 'R'].flatMap((s) => [['leg' + s, 'hips'], ['shin' + s, 'leg' + s], ['foot' + s, 'shin' + s], ['toe' + s, 'foot' + s]]),
];
export const BI = Object.fromEntries(BONES.map(([n], i) => [n, i]));
const PARENT = BONES.map(([, p]) => (p ? BI[p] : -1));

// Bones of the source rig that start one of ours. Every other source bone belongs to its nearest ancestor in this list.
const START = { root: 'hips', spine04: 'spine', spine02: 'chest', neck01: 'neck', head: 'head', jaw: 'jaw' };
for (const s of ['L', 'R']) {
  Object.assign(START, { [`clavicle.${s}`]: 'clav' + s, [`upperarm01.${s}`]: 'arm' + s, [`lowerarm01.${s}`]: 'fore' + s, [`wrist.${s}`]: 'hand' + s, [`upperleg01.${s}`]: 'leg' + s, [`lowerleg01.${s}`]: 'shin' + s, [`foot.${s}`]: 'foot' + s });
  for (let f = 2; f <= 5; f++) START[`finger${f}-1.${s}`] = 'fing' + s;
  for (let t = 1; t <= 5; t++) START[`toe${t}-1.${s}`] = 'toe' + s;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1)), mean = (l) => mul(l.reduce(add, [0, 0, 0]), 1 / l.length);
export const V3 = { sub, add, mul, dot, cross, unit, mean };

export function readObj(file) {
  const v = [], t = [], faces = []; let g = '';
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') v.push([+p[1], +p[2], +p[3]]); else if (p[0] === 'vt') t.push([+p[1], +p[2]]); else if (p[0] === 'g' || p[0] === 'o') g = p.slice(1).join(' ');
    else if (p[0] === 'f') { const c = p.slice(1).map((q) => q.split('/')); faces.push({ v: c.map((q) => +q[0] - 1), t: c.map((q) => (q[1] ? +q[1] - 1 : 0)), g }); }
  }
  return { v, t, faces };
}

export class Base {
  constructor(src) {
    this.src = src; this.obj = readObj(path.join(src, 'mh/3dobjs/base.obj')); this.n = this.obj.v.length; this.targets = new Map();
    const rig = JSON.parse(fs.readFileSync(path.join(src, 'mh/rigs/default.mhskel'), 'utf8')), raw = JSON.parse(fs.readFileSync(path.join(src, 'mh/rigs/default_weights.mhw'), 'utf8')).weights; this.rig = rig; this.raw = raw;
    const own = (b) => { while (b && !START[b]) b = rig.bones[b].parent; return BI[START[b] || 'hips']; };
    this.W = new Float32Array(this.n * BONES.length); for (const [b, list] of Object.entries(raw)) { const k = own(b); for (const [i, w] of list) this.W[i * BONES.length + k] += w; }
    for (let i = 0; i < this.n; i++) { let s = 0; for (let k = 0; k < BONES.length; k++) s += this.W[i * BONES.length + k]; if (s < 1e-6) this.W[i * BONES.length] = 1; else for (let k = 0; k < BONES.length; k++) this.W[i * BONES.length + k] /= s; }
  }
  target(name) {
    if (!this.targets.has(name)) { const out = []; for (const l of fs.readFileSync(path.join(this.src, 'mh/targets', name + '.target'), 'utf8').split('\n')) { if (!l || l[0] === '#') continue; const p = l.trim().split(/\s+/).map(Number); if (p.length === 4) out.push(p); } this.targets.set(name, out); }
    return this.targets.get(name);
  }
  // r: { male, old, muscle, weight, height, prop: each 0..1, race: {asian: 1}, more: { 'nose/nose-width1-incr': 0.4 } }
  shape(r) {
    const P = new Float64Array(this.n * 3); this.obj.v.forEach((v, i) => { P[i * 3] = v[0]; P[i * 3 + 1] = v[1]; P[i * 3 + 2] = v[2]; });
    const put = (name, w) => { if (Math.abs(w) < 1e-4) return; for (const [i, x, y, z] of this.target(name)) { P[i * 3] += x * w; P[i * 3 + 1] += y * w; P[i * 3 + 2] += z * w; } };
    const two = (k, a, b) => [[a, 1 - k], [b, k]], tri = (k, lo, mid, hi) => [[lo, Math.max(0, 1 - 2 * k)], [mid, 1 - Math.abs(2 * k - 1)], [hi, Math.max(0, 2 * k - 1)]];
    const G = two(r.male, 'female', 'male'), A = two(r.old, 'young', 'old'), M = tri(r.muscle, 'minmuscle', 'averagemuscle', 'maxmuscle'), E = tri(r.weight, 'minweight', 'averageweight', 'maxweight'), H = tri(r.height ?? 0.5, 'minheight', '', 'maxheight'), O = tri(r.prop ?? 0.6, 'uncommonproportions', '', 'idealproportions');
    const total = Object.values(r.race).reduce((a, b) => a + b, 0);
    for (const [g, gw] of G) for (const [a, aw] of A) {
      for (const [race, w] of Object.entries(r.race)) put(`macrodetails/${race}-${g}-${a}`, gw * aw * w / total);
      for (const [m, mw] of M) for (const [e, ew] of E) { const w = gw * aw * mw * ew; if (w < 1e-4) continue; put(`macrodetails/universal-${g}-${a}-${m}-${e}`, w); for (const [h, hw] of H) if (h) put(`macrodetails/height/${g}-${a}-${m}-${e}-${h}`, w * hw); for (const [o, ow] of O) if (o) put(`macrodetails/proportions/${g}-${a}-${m}-${e}-${o}`, w * ow); }
    }
    for (const [name, w] of Object.entries(r.more || {})) { if (name.includes('*')) { put(name.replace('*', 'l'), w); put(name.replace('*', 'r'), w); } else put(name, w); }
    for (let i = 0; i < P.length; i++) P[i] *= 0.1; return P;
  }
  at(P, i) { return [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; }
  joint(P, bone, end = 'head') { return mean(this.rig.joints[this.rig.bones[bone][end]].map((i) => this.at(P, i))); }

  // The line where the lips meet: pairs of vertices that touch while the mouth is shut and part when it opens. Kept when triangles are saved.
  lips() {
    if (this.line) return this.line; const down = new Map(this.target('expression/units/asian/mouth-open').map(([i, , y]) => [i, y])), v = this.obj.v, m = mean(this.rig.joints[this.rig.bones.oris05.head].map((i) => v[i])), skin = new Set(this.obj.faces.filter((f) => f.g === 'body').flatMap((f) => f.v)), near = [...skin].filter((i) => Math.abs(v[i][0]) < 0.3 && Math.abs(v[i][1] - m[1]) < 0.16 && v[i][2] > m[2] - 0.3), low = near.filter((i) => (down.get(i) || 0) < -0.1), top = near.filter((i) => (down.get(i) || 0) > -0.05), best = new Map();
    for (const a of low) for (const b of top) { if (Math.hypot(...sub(v[a], v[b])) > 0.03) continue; const k = Math.round(v[a][0] / 0.045); if (!best.has(k) || best.get(k)[2] < v[a][2]) best.set(k, [a, b, v[a][2]]); } this.line = new Set([...best.values()].flatMap((p) => p.slice(0, 2))); return this.line;
  }
  // Bends the fingers into a relaxed hand, so that one joint is enough later to close it round a handle.
  curl(P, k = 1) {
    for (const s of ['L', 'R']) for (let f = 1; f <= 5; f++) {
      const heads = [1, 2, 3].map((j) => this.joint(P, `finger${f}-${j}.${s}`)), tip = this.joint(P, `finger${f}-3.${s}`, 'tail'), d0 = unit(sub(heads[1], heads[0])); let axis = unit(cross(d0, sub(tip, heads[1]))); const a = f === 1 ? [0, 0.12, 0.2] : [0.1, 0.52, 0.42];
      if (f > 1) { const wrist = this.joint(P, `wrist.${s}`), side = unit(sub(this.joint(P, `finger5-1.${s}`), this.joint(P, `finger2-1.${s}`))), palm = unit(cross(sub(heads[0], wrist), side)); axis = unit(cross(d0, dot(palm, sub(tip, heads[1])) > 0 ? palm : mul(palm, -1))); }
      for (let j = 0; j < 3; j++) { const q = qaxis(...axis, a[j] * k), c = this.joint(P, `finger${f}-${j + 1}.${s}`), names = [1, 2, 3].filter((n) => n > j).map((n) => `finger${f}-${n}.${s}`), w = new Map(); for (const n of names) for (const [i, x] of this.raw[n]) w.set(i, (w.get(i) || 0) + x); for (const [i, x] of w) { const p = this.at(P, i), r = add(c, qrot(q, sub(p, c))); for (let n = 0; n < 3; n++) P[i * 3 + n] += (r[n] - p[n]) * Math.min(1, x); } }
    }
  }
  heads(P) {
    const J = (b) => this.joint(P, b), h = {}, hipL = J('upperleg01.L'), hipR = J('upperleg01.R'), mid = mean([hipL, hipR]);
    h.hips = [0, mid[1] + 0.035, mid[2] - 0.005]; h.spine = J('spine04'); h.chest = J('spine02'); h.neck = J('neck01'); h.head = J('head'); h.jaw = J('jaw');
    for (const s of ['L', 'R']) { h['clav' + s] = J('clavicle.' + s); h['arm' + s] = J('upperarm01.' + s); h['fore' + s] = J('lowerarm01.' + s); h['hand' + s] = J('wrist.' + s); h['fing' + s] = mean([2, 3, 4, 5].map((f) => J(`finger${f}-1.${s}`))); h['leg' + s] = J('upperleg01.' + s); h['shin' + s] = J('lowerleg01.' + s); h['foot' + s] = J('foot.' + s); h['toe' + s] = mean([1, 2, 3, 4, 5].map((t) => J(`toe${t}-1.${s}`))); }
    return h;
  }
  // Changes the build bone by bone: { arm: { len: 1.1, fat: 1.2 }, ... }. fat may be [side, depth]. Children move along with their parents,
  // or no joint moves at all (still): then only the flesh changes and every move still fits.
  // flat makes a hand thinner between palm and back, so that a big hand does not swallow the handle it holds.
  build(P, B = {}, still = false) {
    const h = this.heads(P), dir = {}, X = BONES.map(() => null), next = { hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head' };
    for (const [n] of BONES) { const s = n.slice(-1), k = n.slice(0, -1), c = next[n] || (/[LR]$/.test(n) && { clav: 'arm', arm: 'fore', fore: 'hand', hand: 'fing', leg: 'shin', shin: 'foot', foot: 'toe' }[k] + s); dir[n] = h[c] ? unit(sub(h[c], h[n])) : n === 'head' || n === 'jaw' ? [0, 1, 0] : /^fing/.test(n) ? unit(sub(h[n], h['hand' + s])) : [0, 0, 1]; }
    const palm = Object.fromEntries(['L', 'R'].map((s) => [s, unit(cross(sub(this.joint(P, `finger2-1.${s}`), h['hand' + s]), sub(this.joint(P, `finger5-1.${s}`), h['hand' + s])))]));
    const scaled = (n, v0) => { const o = B[n] || B[n.slice(0, -1)]; if (!o) return v0; const u = palm[n.slice(-1)], v = o.flat ? add(v0, mul(u, dot(v0, u) * (o.flat - 1))) : v0, d = dir[n], len = o.len ?? 1, f = o.fat ?? 1, [fx, fz] = Array.isArray(f) ? f : [f, f], along = dot(v, d), r = sub(v, mul(d, along)); if (fx === fz) return add(mul(d, along * len), mul(r, fx)); let a = unit(cross(d, [0, 0, 1])); const b = cross(a, d); return add(mul(d, along * len), add(mul(a, dot(r, a) * fx), mul(b, dot(r, b) * fz))); };
    BONES.forEach(([n], i) => { const p = PARENT[i]; X[i] = p < 0 || still ? h[n] : add(X[p], scaled(BONES[p][0], sub(h[n], h[BONES[p][0]]))); const m = (B[n] || B[n.slice(0, -1)])?.move; if (m) X[i] = add(X[i], [/R$/.test(n) ? -m[0] : m[0], m[1], m[2]]); });
    const N = BONES.length; for (let i = 0; i < this.n; i++) { const p = this.at(P, i); let o = [0, 0, 0]; for (let k = 0; k < N; k++) { const w = this.W[i * N + k]; if (w > 0) o = add(o, mul(add(X[k], scaled(BONES[k][0], sub(p, h[BONES[k][0]]))), w)); } P[i * 3] = o[0]; P[i * 3 + 1] = o[1]; P[i * 3 + 2] = o[2]; }
  }
  // The rest pose of our skeleton is a T-pose in which no bone is turned; the mesh was modelled in another pose. This finds, for every
  // bone, where it starts and how far the modelled pose is turned away from the T-pose. All moves work on any figure because of it.
  skeleton(P) {
    const h = this.heads(P), q = BONES.map(() => [0, 0, 0, 1]), basis = (x, y) => { x = unit(x); const z = unit(cross(x, y)), b = cross(z, x); return fromAxes(x, b, z); };
    for (const s of ['L', 'R']) {
      const T = s === 'L' ? [1, 0, 0] : [-1, 0, 0]; q[BI['arm' + s]] = qarc(T, sub(h['fore' + s], h['arm' + s])); q[BI['fore' + s]] = qarc(T, sub(h['hand' + s], h['fore' + s]));
      const wrist = h['hand' + s], a = this.joint(P, `finger2-1.${s}`), b = this.joint(P, `finger5-1.${s}`); let up = unit(cross(sub(a, wrist), sub(b, wrist))); if (s === 'R') up = mul(up, -1); // back of the hand
      const now = basis(sub(h['fing' + s], wrist), up), rest = basis(T, [0, 1, 0]); q[BI['hand' + s]] = q[BI['fing' + s]] = qnorm(qmul(now, qinv(rest)));
      q[BI['leg' + s]] = qarc([0, -1, 0], sub(h['shin' + s], h['leg' + s])); q[BI['shin' + s]] = qarc([0, -1, 0], sub(h['foot' + s], h['shin' + s]));
    }
    return BONES.map(([name], i) => { const p = PARENT[i], at = h[name]; return { name, parent: p, head: at, q: q[i], off: p < 0 ? at : qrot(qinv(q[p]), sub(at, h[BONES[p][0]])) }; });
  }
}
function fromAxes(x, y, z) { // rotation whose columns are these axes
  const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t = m[0] + m[4] + m[8]; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; } else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; } else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; }
  return qnorm(q);
}

// A piece of clothing, hair or teeth in MakeHuman's format: every vertex hangs on a triangle of the base mesh.
export function fit(base, P, file) {
  const dir = path.dirname(file), lines = fs.readFileSync(file, 'utf8').split('\n'), bind = [], scale = {}, gone = new Set(); let mode = '', objFile = '';
  for (const raw of lines) {
    const p = raw.trim().split(/\s+/); if (!p[0] || p[0][0] === '#') continue;
    if (p[0] === 'obj_file') objFile = p[1]; else if (/^[xyz]_scale$/.test(p[0])) scale[p[0][0]] = p.slice(1).map(Number); else if (p[0] === 'verts') mode = 'verts'; else if (p[0] === 'delete_verts') mode = 'del'; else if (p[0] === 'weights') mode = '';
    else if (mode === 'verts' && /^\d/.test(p[0])) bind.push(p.map(Number)); else if (mode === 'del') for (let i = 0; i < p.length; i++) { if (p[i + 1] === '-') { for (let k = +p[i]; k <= +p[i + 2]; k++) gone.add(k); i += 2; } else if (/^\d+$/.test(p[i])) gone.add(+p[i]); }
  }
  const S = ['x', 'y', 'z'].map((a, n) => (scale[a] ? Math.abs(P[scale[a][0] * 3 + n] - P[scale[a][1] * 3 + n]) / scale[a][2] : 0.1)), obj = readObj(path.join(dir, objFile)), N = BONES.length, V = new Float64Array(obj.v.length * 3), W = new Float32Array(obj.v.length * N);
  for (let i = 0; i < obj.v.length; i++) {
    const b = bind[i]; if (!b) throw new Error(`${file}: vertex ${i} is not bound`);
    if (b.length === 1) { for (let n = 0; n < 3; n++) V[i * 3 + n] = P[b[0] * 3 + n]; for (let k = 0; k < N; k++) W[i * N + k] = base.W[b[0] * N + k]; continue; }
    for (let j = 0; j < 3; j++) { for (let n = 0; n < 3; n++) V[i * 3 + n] += P[b[j] * 3 + n] * b[3 + j]; for (let k = 0; k < N; k++) W[i * N + k] += base.W[b[j] * N + k] * b[3 + j]; }
    for (let n = 0; n < 3; n++) V[i * 3 + n] += (b[6 + n] || 0) * S[n]; let s = 0; for (let k = 0; k < N; k++) { W[i * N + k] = Math.max(0, W[i * N + k]); s += W[i * N + k]; } for (let k = 0; k < N; k++) W[i * N + k] /= s || 1;
  }
  return { V, W, t: obj.t, faces: obj.faces, gone };
}
