// Painting for the body builder: reads photos, mixes them into cloth, skin, fur and rope, and fills the texture of a figure.
import { Rays, openness, toAtlas } from './mesh.mjs';
import { V3, BI, BONES } from './human.mjs';
const { sub, dot, cross, unit } = V3, clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t, step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export { clamp, lerp, step };
// Dirt, wear and shade darken a figure, and the game's grey daylight does it again. This lifts the finished colour, dark cloth and fur the most,
// half by brightness (keeps the hue) and half by channel (fades it a little).
export const lift = (c) => { const up = (v) => 1.12 * Math.max(v, 0.004) ** 0.74, l = Math.max(0.004, lum(c)), k = up(l) / l; return c.map((v) => clamp((v * k + up(v)) / 2)); };

// ---- photos
export class Photo {
  constructor(d, w, h, c) { Object.assign(this, { d, w, h, c }); }
  static async open(sharp, file, size = 1024, box = null) { let s = sharp(file); if (box) { const m = await sharp(file).metadata(); s = s.extract({ left: Math.round(box[0] * m.width), top: Math.round(box[1] * m.height), width: Math.round(box[2] * m.width), height: Math.round(box[3] * m.height) }); } const { data, info } = await s.resize(size, size, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true }); return new Photo(data, info.width, info.height, info.channels); }
  // u, v as in the model files: v counts from the bottom. Repeats in both directions. Writes r g b a, each 0..1
  at(u, v, out = [0, 0, 0, 1]) {
    const { d, w, h, c } = this; let x = (u - Math.floor(u)) * w - 0.5, y = (1 - v - Math.floor(1 - v)) * h - 0.5; const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, x0 = ((xi % w) + w) % w, x1 = (x0 + 1) % w, y0 = ((yi % h) + h) % h, y1 = (y0 + 1) % h; out[3] = 1;
    for (let k = 0; k < c; k++) { const a = d[(y0 * w + x0) * c + k], b = d[(y0 * w + x1) * c + k], e = d[(y1 * w + x0) * c + k], f = d[(y1 * w + x1) * c + k]; out[k] = ((a + (b - a) * fx) * (1 - fy) + (e + (f - e) * fx) * fy) / 255; } if (c < 3) out[1] = out[2] = out[0]; return out;
  }
  mean() { const s = [0, 0, 0]; let n = 0; for (let i = 0; i < this.d.length; i += this.c * 7) { if (this.c === 4 && this.d[i + 3] < 200) continue; const g = this.c < 3; for (let k = 0; k < 3; k++) s[k] += this.d[i + (g ? 0 : k)]; n++; } return s.map((v) => v / n / 255); }
  // removes the slow changes of brightness and makes the edges meet, so that the photo can repeat
  tile(blend = 0.22) {
    const { d, w, h, c } = this, out = Buffer.from(d), bw = Math.round(w * blend), bh = Math.round(h * blend); const W = w - bw, H = h - bh, r = Buffer.alloc(W * H * c), get = (x, y, k) => d[(y * w + x) * c + k];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < c; k++) { let v = get(x, y, k); if (x < bw) { const t = step(0, 1, x / bw); v = lerp(get(x + W, y, k), v, t); } if (y < bh) { const t = step(0, 1, y / bh); let u = get(x, y + H, k); if (x < bw) u = lerp(get(x + W, y + H, k), u, step(0, 1, x / bw)); v = lerp(u, v, t); } r[(y * W + x) * c + k] = v; } void out; return new Photo(r, W, H, c);
  }
}
export const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

// ---- noise in space, so stains run across seams of the texture
const hash = (x, y, z) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - X), v = f(y - Y), w = f(z - Z); let s = 0; for (let i = 0; i < 8; i++) { const a = i & 1, b = (i >> 1) & 1, c = i >> 2; s += hash(X + a, Y + b, Z + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w); } return s; }
export const cloud = (p, k, o = 3, seed = 0) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += noise(p[0] * k + seed * 17.3, p[1] * k + seed * 9.1, p[2] * k + i * 31.7) * a; t += a; a *= 0.5; k *= 2.1; } return s / t; };

// ---- fur that grows along the limbs. Every bone is a cylinder; where two bones share the skin their fur is mixed.
export function furMap(skel) {
  const at = (n) => skel[BI[n]].head, seg = {}, down = (n, top, k) => { seg[n] = { a: [at(n)[0], top, at(n)[2]], d: [0, -1, 0], k }; }, chain = (n, m, k, from) => { const a = at(n), b = at(m); seg[n] = { a, d: unit(sub(b, a)), k, from }; };
  const top = at('head')[1] + 0.2; for (const [n, k] of [['hips', 4], ['spine', 4], ['chest', 4], ['neck', 2], ['head', 2], ['jaw', 2]]) down(n, top, k); for (const s of ['L', 'R']) { chain('clav' + s, 'arm' + s, 3, 0); chain('arm' + s, 'fore' + s, 2, 0.1); chain('fore' + s, 'hand' + s, 2, 0.4); chain('hand' + s, 'fing' + s, 1, 0.66); chain('fing' + s, 'fing' + s, 1, 0.75); seg['fing' + s].d = seg['hand' + s].d; chain('leg' + s, 'shin' + s, 3, 0.9); chain('shin' + s, 'foot' + s, 2, 1.35); chain('foot' + s, 'toe' + s, 1, 1.8); chain('toe' + s, 'toe' + s, 1, 1.9); seg['toe' + s].d = seg['foot' + s].d; }
  for (const g of Object.values(seg)) { g.x = unit(cross(g.d, Math.abs(g.d[2]) > 0.8 ? [0, 1, 0] : [0, 0, 1])); g.y = cross(g.d, g.x); } const list = BONES.map(([n]) => seg[n]);
  return { flow(b) { return list[b].d; }, turn(b, p) { const g = list[b], r = sub(p, g.a); return [Math.atan2(dot(r, g.x), dot(r, g.y)) / (Math.PI * 2), dot(r, g.d)]; }, uv(b, p) { const g = list[b], r = sub(p, g.a); return [(Math.atan2(dot(r, g.x), dot(r, g.y)) / (Math.PI * 2)) * g.k, dot(r, g.d) + (g.from || 0)]; } };
}

// ---- filling the texture
// parts carry the finished layout in part.isl; part.paint(ctx) returns a colour. ctx: p point, n normal, u v old coordinates, w bone weights, ao, part
export function bake(parts, size, { ss = 2, reach = 0.35 }) {
  const rays = new Rays(parts), img = new Float32Array(size * size * 3), cov = new Float32Array(size * size), N = BONES.length, half = size >> 1, aoMap = new Map(), ctx = { p: [0, 0, 0], n: [0, 0, 0], u: 0, v: 0, w: new Float32Array(N), ao: 1, part: null, rays };
  for (const part of parts) for (const isl of part.isl) for (const t of isl.tris) {
    const v = [0, 1, 2].map((c) => part.idx[t * 3 + c]), A = v.map((i) => toAtlas(isl, part.uv[i * 2], part.uv[i * 2 + 1])), det = (A[1][0] - A[0][0]) * (A[2][1] - A[0][1]) - (A[2][0] - A[0][0]) * (A[1][1] - A[0][1]); if (Math.abs(det) < 1e-9) continue; const x0 = Math.floor(Math.min(A[0][0], A[1][0], A[2][0])) - 1, x1 = Math.ceil(Math.max(A[0][0], A[1][0], A[2][0])) + 1, y0 = Math.floor(Math.min(A[0][1], A[1][1], A[2][1])) - 1, y1 = Math.ceil(Math.max(A[0][1], A[1][1], A[2][1])) + 1;
    for (let y = Math.max(0, y0); y < Math.min(size, y1); y++) for (let x = Math.max(0, x0); x < Math.min(size, x1); x++) for (let s = 0; s < ss * ss; s++) {
      const px = x + ((s % ss) + 0.5) / ss, py = y + (Math.floor(s / ss) + 0.5) / ss, b = ((px - A[0][0]) * (A[2][1] - A[0][1]) - (A[2][0] - A[0][0]) * (py - A[0][1])) / det, c = ((A[1][0] - A[0][0]) * (py - A[0][1]) - (px - A[0][0]) * (A[1][1] - A[0][1])) / det, a = 1 - b - c, e = -0.02; if (a < e || b < e || c < e) continue;
      for (let j = 0; j < 3; j++) { ctx.p[j] = part.pos[v[0] * 3 + j] * a + part.pos[v[1] * 3 + j] * b + part.pos[v[2] * 3 + j] * c; ctx.n[j] = part.nrm[v[0] * 3 + j] * a + part.nrm[v[1] * 3 + j] * b + part.nrm[v[2] * 3 + j] * c; } ctx.n = unit(ctx.n); ctx.u = part.uv[v[0] * 2] * a + part.uv[v[1] * 2] * b + part.uv[v[2] * 2] * c; ctx.v = part.uv[v[0] * 2 + 1] * a + part.uv[v[1] * 2 + 1] * b + part.uv[v[2] * 2 + 1] * c;
      for (let k = 0; k < N; k++) ctx.w[k] = part.W[part.own[v[0]] * N + k] * a + part.W[part.own[v[1]] * N + k] * b + part.W[part.own[v[2]] * N + k] * c;
      const ak = (Math.floor(py / 2) * half + Math.floor(px / 2)) * 64 + parts.indexOf(part); let ao = aoMap.get(ak); if (ao === undefined) { ao = openness(rays, ctx.p, ctx.n, reach, 32); aoMap.set(ak, ao); } ctx.ao = ao; ctx.part = part; const col = part.paint(ctx), i = y * size + x; for (let j = 0; j < 3; j++) img[i * 3 + j] += clamp(col[j]); cov[i]++;
    }
  }
  for (let i = 0; i < cov.length; i++) if (cov[i]) { for (let j = 0; j < 3; j++) img[i * 3 + j] /= cov[i]; cov[i] = 1; }
  for (let pass = 0; pass < 6; pass++) { const c2 = cov.slice(); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = y * size + x; if (cov[i]) continue; let n = 0; const s = [0, 0, 0]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= size || Y >= size) continue; const k = Y * size + X; if (cov[k]) { n++; for (let j = 0; j < 3; j++) s[j] += img[k * 3 + j]; } } if (n) { for (let j = 0; j < 3; j++) img[i * 3 + j] = s[j] / n; c2[i] = 1; } } cov.set(c2); }
  const m = [0, 0, 0]; let n = 0; for (let i = 0; i < cov.length; i++) if (cov[i]) { for (let j = 0; j < 3; j++) m[j] += img[i * 3 + j]; n++; } const out = Buffer.alloc(size * size * 3); const rest = lift(m.map((v) => v / n)); for (let i = 0; i < cov.length; i++) { const c = cov[i] ? lift([img[i * 3], img[i * 3 + 1], img[i * 3 + 2]]) : rest; for (let j = 0; j < 3; j++) out[i * 3 + j] = Math.round(c[j] * 255); } return out;
}
