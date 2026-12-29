// The real Khumbu elevation model: loading, sampling on the CPU, and matching textures/GLSL for the GPU.
// Round the village a much finer patch (data/village.png) takes over from the big map.
import * as THREE from 'three';
import { loadPNG } from '../core/png.js';
import { tileNoise, clamp, lerp } from '../core/util.js';

const DN = 256, DS = 0.5; // small scale bumps: tile size in samples, metres per sample

export class Heightfield {
  static async load(base = 'data/') {
    const get = (f, as) => fetch(base + f).then((r) => { if (!r.ok) throw new Error('Could not load ' + f); return r[as](); });
    return new Heightfield(...await Promise.all([get('world.json', 'json'), loadPNG(base + 'height.png'), loadPNG(base + 'far.png'), loadPNG(base + 'masks.png'), get('village.json', 'json'), loadPNG(base + 'village.png'), loadPNG(base + 'village_ground.png'), get('ranges.bin', 'arrayBuffer')]));
  }
  constructor(world, near, far, masks, village, fine, ground, ranges) {
    this.world = world; this.village = village; this.ranges = new Uint8Array(ranges); this.size = world.size; this.half = world.size / 2; this.n = near.w; this.cell = this.size / this.n;
    const un = (img, [a, b]) => { const o = new Float32Array(img.w * img.h), d = img.data, k = (b - a) / 65535; for (let i = 0; i < o.length; i++) o[i] = a + (d[i * 2] * 256 + d[i * 2 + 1]) * k; return o; };
    this.H = un(near, world.near); this.F = un(far, world.far); this.fn = far.w; this.M = masks.data; this.mn = masks.w;
    // bumps you feel underfoot: a mix of soft mounds and rubble
    const a = tileNoise(DN, 10, 4, 11), b = tileNoise(DN, 26, 3, 23, true);
    this.D = a.map((v, i) => v * 0.95 + (b[i] - 0.25) * 0.3);

    // the patch: height and roughness side by side
    const pn = this.pn = village.n, [lo, hi] = village.range, P = this.P = new Float32Array(pn * pn * 2), q = fine.data; this.ps = village.step; [this.px, this.pz] = village.origin; this.pe = (pn - 1) * this.ps; this.L = ground.data;
    for (let i = 0; i < pn * pn; i++) { P[i * 2] = lo + (q[i * 4] * 256 + q[i * 4 + 1]) * (hi - lo) / 65535; P[i * 2 + 1] = q[i * 4 + 2] / 255; }
    this.updateMasks();

    const tex = (data, n, format, type, o = {}) => { const t = new THREE.DataTexture(data, n, n, format, type); t.minFilter = t.magFilter = THREE.NearestFilter; Object.assign(t, o); t.needsUpdate = true; return t; }, mips = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true };
    this.tex = tex(this.H, this.n, THREE.RedFormat, THREE.FloatType);
    this.farTex = tex(this.F, this.fn, THREE.RedFormat, THREE.FloatType);
    this.detailTex = tex(this.D, DN, THREE.RedFormat, THREE.FloatType);
    this.maskTex = tex(this.M, this.mn, THREE.RGBAFormat, THREE.UnsignedByteType, mips);
    this.patchTex = tex(P, pn, THREE.RGFormat, THREE.FloatType);
    this.landTex = tex(this.L, pn, THREE.RGBAFormat, THREE.UnsignedByteType, { ...mips, anisotropy: 4 });
    this.uniforms = { uH: { value: this.tex }, uFarH: { value: this.farTex }, uD: { value: this.detailTex }, uMask: { value: this.maskTex }, uPatch: { value: this.patchTex }, uFarMap: { value: world.farSize } };
  }
  // the coarse masks still know the old paths; inside the patch they follow the new ones
  updateMasks() {
    const { M, mn, L, pn, ps } = this, c = this.size / mn, r = Math.round(c / ps / 2);
    for (let j = 0; j < mn; j++) for (let i = 0; i < mn; i++) {
      const x = ((i + 0.5) / mn - 0.5) * this.size, z = ((j + 0.5) / mn - 0.5) * this.size, w = this.inPatch(x, z); if (w <= 0) continue;
      const a = Math.round((x - this.px) / ps), b = Math.round((z - this.pz) / ps); let t = 0, wet = 0, n = 0;
      for (let v = Math.max(0, b - r); v <= Math.min(pn - 1, b + r); v++) for (let u = Math.max(0, a - r); u <= Math.min(pn - 1, a + r); u++) { const k = (v * pn + u) * 4; t += Math.max(L[k], L[k + 1]); wet += L[k + 3]; n++; }
      const k = (j * mn + i) * 4; M[k] = lerp(M[k], t / n, w); M[k + 1] = lerp(M[k + 1], wet / n, w);
    }
  }
  alt(y) { return y * this.world.scale + this.world.base; } // real altitude in metres
  yOf(alt) { return (alt - this.world.base) / this.world.scale; }

  // 1 inside the fine patch, 0 outside, a short blend at its border
  inPatch(x, z) { const a = x - this.px, b = z - this.pz, e = this.pe; return clamp(Math.min(a, e - a, b, e - b) * 0.25); }
  // c: 0 height, 1 roughness. Interpolated over the same triangles as the drawn mesh, so feet stand exactly on it.
  fine(x, z, c) {
    const n = this.pn, a = clamp((x - this.px) / this.ps, 0, n - 1.001), b = clamp((z - this.pz) / this.ps, 0, n - 1.001), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = (j * n + i) * 2 + c, P = this.P, p = P[k], q = P[k + n * 2 + 2];
    return v > u ? p + (P[k + n * 2] - p) * v + (q - P[k + n * 2]) * u : p + (P[k + 2] - p) * u + (q - P[k + 2]) * v;
  }
  coarse(x, z) {
    const n = this.n, H = this.H, a = clamp((x / this.size + 0.5) * n - 0.5, 0, n - 1.001), b = clamp((z / this.size + 0.5) * n - 0.5, 0, n - 1.001), i = Math.floor(a), j = Math.floor(b), k = j * n + i, u = a - i;
    return lerp(lerp(H[k], H[k + 1], u), lerp(H[k + n], H[k + n + 1], u), b - j);
  }
  macro(x, z) { const w = this.inPatch(x, z); return w >= 1 ? this.fine(x, z, 0) : w > 0 ? lerp(this.coarse(x, z), this.fine(x, z, 0), w) : this.coarse(x, z); }
  // what the ground is made of near the village: 0 trodden, 1 paved, 2 tilled soil, 3 wet gravel
  land(x, z, c) {
    if (this.inPatch(x, z) <= 0) return 0; const n = this.pn, L = this.L, a = clamp((x - this.px) / this.ps, 0, n - 1.001), b = clamp((z - this.pz) / this.ps, 0, n - 1.001), i = Math.floor(a), j = Math.floor(b), k = (j * n + i) * 4 + c, u = a - i;
    return lerp(lerp(L[k], L[k + 4], u), lerp(L[k + n * 4], L[k + n * 4 + 4], u), b - j) / 255;
  }
  mask(x, z, c) { // 0 trail, 1 river, 2 open sky, 3 glacier
    if (c < 2 && this.inPatch(x, z) >= 1) return c ? this.land(x, z, 3) : Math.max(this.land(x, z, 0), this.land(x, z, 1));
    const n = this.mn, M = this.M, a = clamp((x / this.size + 0.5) * n - 0.5, 0, n - 1.001), b = clamp((z / this.size + 0.5) * n - 0.5, 0, n - 1.001), i = Math.floor(a), j = Math.floor(b), k = (j * n + i) * 4 + c, u = a - i;
    return lerp(lerp(M[k], M[k + 4], u), lerp(M[k + n * 4], M[k + n * 4 + 4], u), b - j) / 255;
  }
  tile(px, pz) {
    const i = Math.floor(px), j = Math.floor(pz), u = px - i, v = pz - j, a = i & 255, b = (i + 1) & 255, c = (j & 255) * DN, d = ((j + 1) & 255) * DN, D = this.D, p = D[c + a], q = D[d + b];
    return v > u ? p + (D[d + a] - p) * v + (q - D[d + a]) * u : p + (D[c + b] - p) * u + (q - D[c + b]) * v;
  }
  roughness(x, z) { const w = this.inPatch(x, z); if (w >= 1) return this.fine(x, z, 1); const a = (1 - this.mask(x, z, 0) * 0.93) * (1 - this.mask(x, z, 1)); return w > 0 ? lerp(a, this.fine(x, z, 1), w) : a; }
  at(x, z) {
    const h = this.macro(x, z), a = this.roughness(x, z);
    if (a < 0.02) return h;
    const rough = 0.3 + 0.7 * clamp(this.tile(x * 0.21, z * 0.21) + 0.5);
    return h + this.tile(x / DS, z / DS) * 0.62 * rough * a;
  }
  normal(x, z, out, e = 0.7) {
    return out.set(this.at(x - e, z) - this.at(x + e, z), 2 * e, this.at(x, z - e) - this.at(x, z + e)).normalize();
  }
  slope(x, z, e = 2.2) { return Math.hypot(this.macro(x + e, z) - this.macro(x - e, z), this.macro(x, z + e) - this.macro(x, z - e)) / (2 * e); }
  // true when nothing but air is between two points
  clear(ax, ay, az, bx, by, bz, step = 5) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
    for (let i = 1; i < n; i++) { const t = i / n; if (this.macro(lerp(ax, bx, t), lerp(az, bz, t)) > lerp(ay, by, t)) return false; }
    return true;
  }
}

// Must match the JS above exactly, otherwise feet float or sink.
export const HEIGHT_GLSL = /* glsl */`
uniform highp sampler2D uH, uFarH, uD, uPatch; uniform sampler2D uMask; uniform float uFarMap;
float bil(highp sampler2D t, vec2 p, float n) {
  p = clamp(p, vec2(0.), vec2(n - 1.001)); vec2 i = floor(p), f = p - i; ivec2 a = ivec2(i);
  return mix(mix(texelFetch(t, a, 0).r, texelFetch(t, a + ivec2(1, 0), 0).r, f.x), mix(texelFetch(t, a + ivec2(0, 1), 0).r, texelFetch(t, a + ivec2(1, 1), 0).r, f.x), f.y);
}
float tileH(vec2 p) {
  vec2 i = floor(p), f = p - i; ivec2 a = ivec2(i) & 255, b = (ivec2(i) + 1) & 255; float o = texelFetch(uD, a, 0).r, q = texelFetch(uD, b, 0).r;
  if (f.y > f.x) { float c = texelFetch(uD, ivec2(a.x, b.y), 0).r; return o + (c - o) * f.y + (q - c) * f.x; }
  float c = texelFetch(uD, ivec2(b.x, a.y), 0).r; return o + (c - o) * f.x + (q - c) * f.y;
}
float patchW(vec2 p) { vec2 a = p - PATCH0, b = PATCHE - a; return clamp(min(min(a.x, a.y), min(b.x, b.y)) * .25, 0., 1.); }
vec2 patchAt(vec2 p) { // height, roughness
  p = clamp((p - PATCH0) / PATCHS, vec2(0.), vec2(PATCHN - 1.001)); vec2 i = floor(p), f = p - i; ivec2 a = ivec2(i); vec2 o = texelFetch(uPatch, a, 0).rg, q = texelFetch(uPatch, a + ivec2(1, 1), 0).rg;
  if (f.y > f.x) { vec2 c = texelFetch(uPatch, a + ivec2(0, 1), 0).rg; return o + (c - o) * f.y + (q - c) * f.x; }
  vec2 c = texelFetch(uPatch, a + ivec2(1, 0), 0).rg; return o + (c - o) * f.x + (q - c) * f.y;
}
vec4 maskAt(vec2 p) {
  p = clamp((p / MAPSIZE + .5) * 1024. - .5, vec2(0.), vec2(1022.999)); vec2 i = floor(p), f = p - i; ivec2 a = ivec2(i);
  return mix(mix(texelFetch(uMask, a, 0), texelFetch(uMask, a + ivec2(1, 0), 0), f.x), mix(texelFetch(uMask, a + ivec2(0, 1), 0), texelFetch(uMask, a + ivec2(1, 1), 0), f.x), f.y);
}
float coarseH(vec2 p) {
  if (max(abs(p.x), abs(p.y)) < MAPSIZE * .5 - 2.3) return bil(uH, (p / MAPSIZE + .5) * NEARN - .5, NEARN);
  return bil(uFarH, (p / uFarMap + .5) * 512. - .5, 512.);
}
float macroH(vec2 p) { float w = patchW(p); if (w >= 1.) return patchAt(p).r; float h = coarseH(p); return w > 0. ? mix(h, patchAt(p).r, w) : h; }
float groundH(vec2 p, float detail) {
  float w = patchW(p); vec2 q = w > 0. ? patchAt(p) : vec2(0.); float h = w >= 1. ? q.r : mix(coarseH(p), q.r, w);
  if (detail > .004) { float a = q.g; if (w < 1.) { vec4 m = maskAt(p); a = mix((1. - m.r * .93) * (1. - m.g), q.g, w); } h += tileH(p * 2.) * .62 * (.3 + .7 * clamp(tileH(p * .21) + .5, 0., 1.)) * a * detail; }
  return h;
}`;
export const heightGLSL = (hf) => HEIGHT_GLSL.replaceAll('MAPSIZE', hf.size.toFixed(1)).replaceAll('NEARN', hf.n.toFixed(1)).replaceAll('PATCH0', `vec2(${hf.px.toFixed(1)}, ${hf.pz.toFixed(1)})`).replaceAll('PATCHE', hf.pe.toFixed(3)).replaceAll('PATCHS', hf.ps.toFixed(3)).replaceAll('PATCHN', hf.pn.toFixed(1));
