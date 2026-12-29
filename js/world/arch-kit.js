// The building kit of the village: one texture array for every wall, roof and beam, and a small modeller
// that writes uneven stone and timber into merged meshes.
import * as THREE from 'three';
import { soft } from '../core/shared.js';
import { clamp, TAU } from '../core/util.js';

// Photo textures and the size of the photographed piece in metres. A name ending in _w is the whitewashed twin of the one before it.
const LAYERS = [
  ['wall_dry', 2], ['wall_dry_w', 2], ['wall_block', 2.2], ['wall_block_w', 2.2], ['wall_rubble', 2.7], ['wall_rubble_w', 2.7], ['wall_rock', 1.3], ['wall_slab', 1.5], ['wall_earth', 2.2], ['wall_mud', 1.9],
  ['wood_plank', 1.5], ['wood_beam', 0.7], ['wood_dark', 1.9], ['wood_log', 0.9], ['wood_ends', 1.1], ['wood_trim', 1.6], ['wood_win_a', 1], ['wood_win_b', 1],
  ['roof_slate', 3], ['roof_shake', 2.2], ['roof_tin', 2], ['roof_blue', 2], ['roof_rust', 2],
  ['paint_mani', 1], ['paint_mural', 1], ['paint_ceiling', 1], ['paint_cloth', 1], ['paint_weeds', 1],
];
export const TEX = Object.fromEntries(LAYERS.map(([n], i) => [n, i]));
const METRES = LAYERS.map((l) => l[1]), SIZE = 512;
// what a wall can be washed with: lime, red ochre (monasteries), yellow ochre, mud
export const WASH = { lime: 0, red: 1, ochre: 2, mud: 3 };
const WASH_COLOURS = [0xf4f1ea, 0x8a3a2c, 0xc79a58, 0x8d8070];

const VPARS = 'attribute vec4 aTint; attribute vec4 aMix; varying vec2 vU; varying vec4 vT; varying vec4 vX;\n';
const VMAIN = '#include <begin_vertex>\n vU = uv; vT = vec4(aTint.rgb * 2., aTint.a); vX = aMix * vec4(1., 1. / 255., 1., 1. / 255.);';
const FPARS = 'uniform mediump sampler2DArray tArch; uniform vec3 uWash[4]; varying vec2 vU; varying vec4 vT; varying vec4 vX;';
const SURFACE = /* glsl */`
float ly = floor(vX.x + .5); vec4 px = texture(tArch, vec3(vU, ly));
vec2 np = vW.xz * .19 + vW.y * vec2(.17, .13); vec4 na = texture2D(tNoise, np), nb = texture2D(tNoise, np * 3.7 + .31);
if (vX.y > .003) { // limewash or ochre over the same stones, gone in patches
  float h = na.r * .5 + nb.g * .5, k = smoothstep(h - .13, h + .13, vX.y * 1.3 - .15);
  px.rgb = mix(px.rgb, texture(tArch, vec3(vU, ly + 1.)).rgb * uWash[int(vX.z + .5)], k); }`;
const WEATHER = /* glsl */`
float dn = na.g * .55 + nb.r * .45, wet = smoothstep(dn - .3, dn + .3, vX.w * 1.35 - .17);
px.rgb *= mix(vec3(1.), vec3(.47, .47, .45), wet);
float ms = smoothstep(-.02, .3, vT.a * 1.35 - dn); px.rgb = mix(px.rgb, vec3(.155, .165, .075) * (.35 + 2.2 * dot(px.rgb, vec3(.3, .6, .1))), ms * .72);
px.rgb *= .80 + .40 * texture2D(tNoise, vW.xz * .041 + vW.y * .05).r;`;

// The shared materials. Outside: weathered. Inside: lit only by what comes through the openings (baked).
export class ArchMaterials {
  constructor(assets) {
    this.photos = LAYERS.map(([n]) => assets.tex(n === 'paint_weeds' ? n + '.png' : n)); this.uArch = { value: null };
    const uWash = { value: WASH_COLOURS.map((c) => { const q = new THREE.Color(c); return new THREE.Vector3(q.r, q.g, q.b); }) }, uniforms = { tArch: this.uArch, uWash };
    const make = (params, opts) => soft(params, { uniforms, vpars: VPARS, vert: [['#include <begin_vertex>', VMAIN]], ...opts });
    this.out = make({}, { key: 'arch', snow: 0.85, fpars: FPARS, frag: [['#include <map_fragment>', `${SURFACE}${WEATHER}\ndiffuseColor.rgb *= px.rgb * vT.rgb;`]] });
    this.cut = make({ side: THREE.DoubleSide, alphaTest: 0.42 }, { key: 'archcut', snow: 0.4, fpars: FPARS, frag: [['#include <map_fragment>', 'vec4 px = texture(tArch, vec3(vU, floor(vX.x + .5)));\ndiffuseColor = vec4(px.rgb * vT.rgb, px.a);']] });
    this.in = make({}, { key: 'archin', fpars: FPARS, frag: [
      ['#include <map_fragment>', `${SURFACE}\nfloat soot = smoothstep(0., .5, vX.w * 1.3 - nb.r * .5); px.rgb *= mix(vec3(1.), vec3(.30, .27, .24), soot);\ndiffuseColor.rgb *= px.rgb * vT.rgb;`],
      ['#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vT.a * 1.25;'],
    ] });
    // only ever seen by the sun: drawn into the shadow map, skipped in the picture
    this.shadow = soft({}, { key: 'archshadow' });
  }
  // once the photographs have arrived they become the layers of one array, so the whole village is one material
  finish() {
    const n = LAYERS.length, data = new Uint8Array(SIZE * SIZE * 4 * n), c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d', { willReadFrequently: true });
    g.setTransform(1, 0, 0, -1, 0, SIZE); // v runs upwards
    this.photos.forEach((t, i) => { g.clearRect(0, 0, SIZE, SIZE); if (t.image) g.drawImage(t.image, 0, 0, SIZE, SIZE); else { g.fillStyle = '#6b665f'; g.fillRect(0, 0, SIZE, SIZE); } data.set(g.getImageData(0, 0, SIZE, SIZE).data, i * SIZE * SIZE * 4); });
    const a = new THREE.DataArrayTexture(data, SIZE, SIZE, n); a.colorSpace = THREE.SRGBColorSpace; a.flipY = false; a.wrapS = a.wrapT = THREE.RepeatWrapping; a.minFilter = THREE.LinearMipmapLinearFilter; a.magFilter = THREE.LinearFilter; a.generateMipmaps = true; a.anisotropy = 4; a.needsUpdate = true; this.uArch.value = a; this.photos = null;
  }
}

const A = [0, 0, 0], B = [0, 0, 0];
export class Kit {
  constructor() { this.p = []; this.n = []; this.u = []; this.t = []; this.x = []; this.i = []; this.tint = [1, 1, 1]; this.warp = this.shade = this.wet = this.moss = this.wash = null; this.washId = 0; this.place(0, 0, 0, 0).use('wall_dry'); }
  place(x, y, z, a) { this.ox = x; this.oy = y; this.oz = z; this.c = Math.cos(a); this.s = Math.sin(a); return this; }
  // which texture to work with, and its tint (1 = as photographed)
  use(name, tint = 1) { this.layer = TEX[name]; this.metres = METRES[this.layer]; const t = this.tint; if (typeof tint === 'number') t[0] = t[1] = t[2] = tint; else { t[0] = tint[0]; t[1] = tint[1]; t[2] = tint[2]; } return this; }
  // How everything that follows is bent, darkened, made damp, mossy or washed; each is a function of the place in the building.
  // Indoors `moss` holds the light that reaches a place and `wet` the soot.
  finish(o = {}) { this.warp = o.warp || null; this.shade = o.shade || null; this.wet = o.wet || null; this.moss = o.moss || null; this.wash = o.wash || null; this.washId = o.washId || 0; return this; }
  get count() { return this.p.length / 3; }
  // one corner: position and normal in the space of the building, u and v in repeats of the texture
  v(x, y, z, nx, ny, nz, u, v) {
    const k = this.shade ? this.shade(x, y, z, nx, ny, nz) : 1, w = this.wash ? this.wash(x, y, z, nx, ny, nz) : 0, d = this.wet ? this.wet(x, y, z, nx, ny, nz) : 0;
    A[0] = x; A[1] = y; A[2] = z; if (this.warp) this.warp(A); const c = this.c, s = this.s, t = this.tint, mx = nx * c + nz * s, mz = -nx * s + nz * c;
    this.p.push(this.ox + A[0] * c + A[2] * s, this.oy + A[1], this.oz - A[0] * s + A[2] * c); this.n.push(mx, ny, mz); this.u.push(u, v);
    this.t.push(t[0] * k, t[1] * k, t[2] * k, this.moss ? this.moss(x, y, z, mx, ny, mz, nx, nz) : 0); this.x.push(this.layer, w, this.washId, d); return this.p.length / 3 - 1;
  }
  // four corners, counter-clockwise seen from the front. The texture lies in metres along a-b and a-d, or turned a quarter, or as given in uv
  quad(a, b, c, d, o = {}) {
    const n = o.n || this.normal(a, b, c, d), nx = n[0], ny = n[1], nz = n[2]; let U = o.uv;
    if (!U) { const m = this.metres, w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / m, h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / m, u0 = o.u0 || 0, v0 = o.v0 || 0; U = o.turn ? [u0, v0, u0, v0 + w, u0 + h, v0 + w, u0 + h, v0] : [u0, v0, u0 + w, v0, u0 + w, v0 + h, u0, v0 + h]; }
    const i = this.v(a[0], a[1], a[2], nx, ny, nz, U[0], U[1]); this.v(b[0], b[1], b[2], nx, ny, nz, U[2], U[3]); this.v(c[0], c[1], c[2], nx, ny, nz, U[4], U[5]); this.v(d[0], d[1], d[2], nx, ny, nz, U[6], U[7]);
    this.i.push(i, i + 1, i + 2, i, i + 2, i + 3); return this;
  }
  normal(a, b, c, d) { for (let i = 0; i < 3; i++) { A[i] = c[i] - a[i]; B[i] = d[i] - b[i]; } const x = A[1] * B[2] - A[2] * B[1], y = A[2] * B[0] - A[0] * B[2], z = A[0] * B[1] - A[1] * B[0], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }
  // A block, its eight corners knocked about by j (share of its size), turned by ry rx rz. top: how much it narrows upwards.
  // skip: faces left out, any of xXyYzZ (capital = positive side). along: the axis the grain of the texture follows
  box(cx, cy, cz, sx, sy, sz, o = {}) {
    const { ry = 0, rx = 0, rz = 0, j = 0, r = Math.random, skip = '', along = 'y', top = 1 } = o, C = [], ca = Math.cos(ry), sa = Math.sin(ry), cb = Math.cos(rx), sb = Math.sin(rx), cc = Math.cos(rz), sc = Math.sin(rz), u0 = o.u0 ?? r() * 7, v0 = o.v0 ?? r() * 7;
    for (let i = 0; i < 8; i++) { const k = i & 2 ? top : 1; let x = ((i & 1 ? 0.5 : -0.5) * k + (r() - 0.5) * j) * sx, y = ((i & 2 ? 0.5 : -0.5) + (r() - 0.5) * j) * sy, z = ((i & 4 ? 0.5 : -0.5) * k + (r() - 0.5) * j) * sz, t; t = x * cc - y * sc; y = x * sc + y * cc; x = t; t = y * cb - z * sb; z = y * sb + z * cb; y = t; C.push([cx + x * ca + z * sa, cy + y, cz - x * sa + z * ca]); }
    for (const [f, a, b, c, d, u] of SIDES) if (!skip.includes(f)) this.quad(C[a], C[b], C[c], C[d], { turn: along === u, u0, v0 }); return this;
  }
  // a rough stone: narrows upwards, no two alike
  stone(cx, cy, cz, sx, sy, sz, r, o = {}) { const g = (o.tint || 1) * (0.84 + r() * 0.32); this.use(o.layer || 'wall_rock', [g * (1 + (r() - 0.5) * 0.07), g, g * (0.97 + (r() - 0.5) * 0.09)]); return this.box(cx, cy, cz, sx, sy, sz, { j: 0.2, top: 0.78 + r() * 0.16, r, ry: r() * TAU, rx: (r() - 0.5) * 0.16, rz: (r() - 0.5) * 0.16, skip: 'y', ...o }); }
  // a round pole between two points, thinner at the end if r1 says so
  pole(a, b, r0, r1 = r0, o = {}) {
    const n = o.n || 5, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1, h = Math.hypot(dx, dz), ax = h > 1e-3 ? -dz / h : 1, az = h > 1e-3 ? dx / h : 0, bx = (dy * az) / L, by = (dz * ax - dx * az) / L, bz = (-dy * ax) / L, m = this.metres, u0 = o.u0 ?? 0, v0 = o.v0 ?? 0, start = this.count;
    for (let e = 0; e < 2; e++) { const p = e ? b : a, q = e ? r1 : r0; for (let i = 0; i <= n; i++) { const t = (i / n) * TAU + 0.4, c = Math.cos(t), s = Math.sin(t), nx = ax * c + bx * s, ny = by * s, nz = az * c + bz * s; this.v(p[0] + nx * q, p[1] + ny * q, p[2] + nz * q, nx, ny, nz, u0 + (i / n) * TAU * r0 / m, v0 + e * L / m); } }
    for (let i = 0; i < n; i++) { const p = start + i, q = p + n + 1; this.i.push(p, p + 1, q, p + 1, q + 1, q); }
    for (let e = o.cap === false ? 2 : o.cap === 'end' ? 1 : 0; e < 2; e++) { const p = e ? b : a, q = e ? r1 : r0, s = e ? 1 : -1, c0 = this.count; for (let i = 0; i < n; i++) { const t = (i / n) * TAU + 0.4, c = Math.cos(t), k = Math.sin(t); this.v(p[0] + (ax * c + bx * k) * q, p[1] + by * k * q, p[2] + (az * c + bz * k) * q, s * dx / L, s * dy / L, s * dz / L, u0 + c * q / m, v0 + k * q / m); } for (let i = 1; i < n - 1; i++) if (e) this.i.push(c0, c0 + i, c0 + i + 1); else this.i.push(c0, c0 + i + 1, c0 + i); }
    return this;
  }
  // A wall face as a grid with holes. us, vs: where it is divided; at(u, v) -> place; holes: [{u0, u1, v0, v1}]
  panel(us, vs, holes, at, n, o = {}) {
    const m = this.metres, w = us.length, id = new Int32Array(w * vs.length).fill(-1), get = (i, j) => { const k = j * w + i; if (id[k] < 0) { const p = at(us[i], vs[j]); id[k] = this.v(p[0], p[1], p[2], n[0], n[1], n[2], (p[3] ?? us[i]) / m + (o.u0 || 0), vs[j] / m + (o.v0 || 0)); } return id[k]; };
    for (let j = 0; j < vs.length - 1; j++) for (let i = 0; i < w - 1; i++) { const u = (us[i] + us[i + 1]) / 2, v = (vs[j] + vs[j + 1]) / 2; if (holes.some((h) => u > h.u0 && u < h.u1 && v > h.v0 && v < h.v1)) continue; const a = get(i, j), b = get(i + 1, j), c = get(i + 1, j + 1), d = get(i, j + 1); if ((i + j) & 1) this.i.push(a, b, c, a, c, d); else this.i.push(a, b, d, b, c, d); }
    return this;
  }
  // bare: only the shape, for shadows
  geometry(bare) {
    const g = new THREE.BufferGeometry(), nv = this.count, n8 = new Int8Array(nv * 4), t8 = new Uint8Array(nv * 4), x8 = new Uint8Array(nv * 4), T = this.t, X = this.x;
    for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { n8[i * 4 + k] = Math.round(clamp(this.n[i * 3 + k], -1, 1) * 127); t8[i * 4 + k] = clamp(T[i * 4 + k] * 127.5, 0, 255); } t8[i * 4 + 3] = clamp(T[i * 4 + 3]) * 255; x8[i * 4] = X[i * 4]; x8[i * 4 + 1] = clamp(X[i * 4 + 1]) * 255; x8[i * 4 + 2] = X[i * 4 + 2]; x8[i * 4 + 3] = clamp(X[i * 4 + 3]) * 255; }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(n8, 4, true)); if (!bare) { g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.u), 2)); g.setAttribute('aTint', new THREE.BufferAttribute(t8, 4, true)); g.setAttribute('aMix', new THREE.BufferAttribute(x8, 4)); }
    g.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
  mesh(material, o = {}) {
    const m = new THREE.Mesh(this.geometry(o.bare), material); m.matrixAutoUpdate = false; m.castShadow = !!o.cast; m.receiveShadow = o.receive !== false; m.name = o.name || 'arch'; return m;
  }
}
// name, four corners counter-clockwise, axis that runs along the bottom edge
const SIDES = [['X', 5, 1, 3, 7, 'z'], ['x', 0, 4, 6, 2, 'z'], ['Y', 6, 7, 3, 2, 'x'], ['y', 0, 1, 5, 4, 'x'], ['Z', 4, 5, 7, 6, 'x'], ['z', 1, 0, 2, 3, 'x']];

// where a wall face is divided: at its ends, at every opening, and often enough in between to bend
export function cuts(a, b, extra, step) { const l = [a, b, ...extra.filter((q) => q > a + 0.02 && q < b - 0.02)].sort((p, q) => p - q), out = [l[0]]; for (let i = 1; i < l.length; i++) { const d = l[i] - l[i - 1]; if (d < 0.02) continue; const n = Math.ceil(d / step); for (let k = 1; k <= n; k++) out.push(l[i - 1] + d * k / n); } return out; }
