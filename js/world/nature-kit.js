// What plants and stones share: their pictures and materials, and a mesh that draws hundreds of different pieces in one go.
import * as THREE from 'three';
import { soft, patch } from '../core/shared.js';

export const NEAR = 46; // metres: closer than this plants are real shapes, further away small pictures that turn to the camera
const BLEND = 5; // the last metres before that, in which one dissolves into the other
const CUT = 0.42; // how solid a leaf has to be to be drawn

// ---------------------------------------------------------------- pictures
const load = (f) => new Promise((ok, no) => { new THREE.ImageLoader().load('assets/tex/' + f, ok, undefined, () => no(new Error('missing texture ' + f))); });
function pixels(img) { const c = document.createElement('canvas'), w = c.width = img.width, h = c.height = img.height, g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h).data; }
// Colour and alpha come as two files. The smaller versions are made here, because thin twigs would fade away in ordinary ones: every version keeps the same share of solid pixels.
export async function leafPicture(name) {
  const [a, b] = await Promise.all([load(name + '.jpg'), load(name + '_a.png')]), c = pixels(a), s = pixels(b), edge = CUT * 255; let w = a.width, h = a.height, px = new Uint8Array(w * h * 4), solid = new Uint8Array(w * h), share = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = ((h - 1 - y) * w + x) * 4, i = y * w + x, o = i * 4; px[o] = c[q]; px[o + 1] = c[q + 1]; px[o + 2] = c[q + 2]; px[o + 3] = solid[i] = s[q]; if (s[q] > edge) share++; }
  share /= w * h; const levels = [{ data: px, width: w, height: h }];
  while (w > 1 || h > 1) {
    const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), out = new Uint8Array(W * H * 4), thin = new Uint8Array(W * H), sum = new Uint32Array(256);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let r = 0, g = 0, l = 0, k = 0, al = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const q = Math.min(h - 1, y * 2 + j) * w + Math.min(w - 1, x * 2 + i), f = solid[q] + 6; r += px[q * 4] * f; g += px[q * 4 + 1] * f; l += px[q * 4 + 2] * f; k += f; al += solid[q]; }
      const o = y * W + x; out[o * 4] = r / k; out[o * 4 + 1] = g / k; out[o * 4 + 2] = l / k; thin[o] = al / 4; sum[thin[o]]++;
    }
    let left = share * W * H, t = 255; while (t > 40 && left > 0) left -= sum[t--]; const up = Math.max(1, edge / t); for (let i = 0; i < thin.length; i++) out[i * 4 + 3] = Math.min(255, thin[i] * up);
    levels.push({ data: out, width: W, height: H }); px = out; solid = thin; w = W; h = H;
  }
  const t = new THREE.DataTexture(levels[0].data, a.width, a.height, THREE.RGBAFormat); t.mipmaps = levels; t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// ---------------------------------------------------------------- shapes
// Puts the named meshes of a kit behind each other into one geometry. at[name] = where each one starts, how long it is, and its box
export function merge(gltf, names) {
  const found = {}; gltf.scene.traverse((m) => { if (m.isMesh) found[m.name] = m.geometry; }); let nv = 0, ni = 0; for (const n of names) { if (!found[n]) throw new Error('nature: no piece called ' + n); nv += found[n].attributes.position.count; ni += found[n].index.count; }
  const g = shell(nv, ni), { position: P, normal: N, uv: U, _more: M } = g.attributes, at = {}; let v = 0, i = 0;
  for (const n of names) {
    const s = found[n], a = s.attributes, c = a.position.count; for (let k = 0; k < c; k++) { P.setXYZ(v + k, a.position.getX(k), a.position.getY(k), a.position.getZ(k)); N.setXYZ(v + k, a.normal.getX(k), a.normal.getY(k), a.normal.getZ(k)); U.setXY(v + k, a.uv.getX(k), a.uv.getY(k)); M.setXYZ(v + k, a._more.getX(k), a._more.getY(k), a._more.getZ(k)); }
    for (let k = 0; k < s.index.count; k++) g.index.array[i + k] = s.index.array[k] + v; s.computeBoundingBox(); at[n] = { start: i, count: s.index.count, box: s.boundingBox.clone() }; v += c; i += s.index.count;
  }
  return { geometry: g, at };
}
export function shell(nv, ni) { // an empty geometry with everything the materials below read
  const g = new THREE.BufferGeometry(), A = (n, a, s, k) => g.setAttribute(n, new THREE.BufferAttribute(a, s, k)); A('position', new Float32Array(nv * 3), 3); A('normal', new Int8Array(nv * 4), 4, true); A('uv', new Uint16Array(nv * 2), 2, true); A('_more', new Float32Array(nv * 3), 3); g.setIndex(new THREE.BufferAttribute(nv < 65536 ? new Uint16Array(ni) : new Uint32Array(ni), 1)); return g;
}

// ---------------------------------------------------------------- many pieces, one draw call
export const sight = { floor: -1e9 }; // seen from above, everything lower than this lies hidden under the sea of cloud
const VIEWS = new WeakMap(), pv = new THREE.Matrix4(); let turn = 0;
function look(camera) { // the six planes of what a camera sees, worked out again only when it has moved
  let v = VIEWS.get(camera); if (!v) VIEWS.set(camera, v = { id: 0, m: new Float64Array(16), p: new Float64Array(24) }); const e = pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements; let same = v.id > 0; for (let i = 0; i < 16; i++) if (v.m[i] !== e[i]) { v.m[i] = e[i]; same = false; } if (same) return v;
  v.id = ++turn; for (let i = 0; i < 6; i++) { const r = i >> 1, s = i & 1 ? -1 : 1, a = e[3] + s * e[r], b = e[7] + s * e[4 + r], c = e[11] + s * e[8 + r], d = e[15] + s * e[12 + r], l = 1 / Math.hypot(a, b, c); v.p[i * 4] = a * l; v.p[i * 4 + 1] = b * l; v.p[i * 4 + 2] = c * l; v.p[i * 4 + 3] = d * l; } return v;
}
const inside = (p, x, y, z, r) => { for (let i = 0; i < 24; i += 4) if (p[i] * x + p[i + 1] * y + p[i + 2] * z + p[i + 3] < -r) return false; return true; };
class List { constructor(max) { const w = Math.ceil(Math.sqrt(max)); this.starts = new Int32Array(max); this.counts = new Int32Array(max); this.ids = new Uint32Array(w * w); this.tex = new THREE.DataTexture(this.ids, w, w, THREE.RedIntegerFormat, THREE.UnsignedIntType); this.tex.needsUpdate = true; this.n = 0; this.view = -1; this.version = -1; this.floor = 0; } }

// The renderer takes this for a BatchedMesh and draws it with one call. What is drawn is chosen here: by cells, by size and distance, once for the picture and once for the shadow.
// kinds: [[piece, reach], ...] for each kind from near to far; grow: big things are seen from further away, so reach counts per unit of scale.
const CELL = 24, NONE = 255;
export class Herd extends THREE.Mesh {
  constructor(name, geometry, material, { max, at = {}, kinds = {}, grow = false, shade = 0, depth = null }) {
    super(geometry, material); this.name = name; this.isBatchedMesh = true; this.frustumCulled = false; this.matrixAutoUpdate = false; this.receiveShadow = true; this.castShadow = shade > 0; this.shade = shade; if (depth) this.customDepthMaterial = depth;
    const w = Math.max(4, Math.ceil(Math.sqrt(max * 4) / 4) * 4); this.data = new Float32Array(w * w * 4); this._matricesTexture = new THREE.DataTexture(this.data, w, w, THREE.RGBAFormat, THREE.FloatType); this._matricesTexture.needsUpdate = true; this._colorsTexture = null; this._multiDrawInstances = null;
    this.main = new List(max); this.shadow = shade ? new List(max) : null; this.use(this.main); this.bytes = geometry.index.array.BYTES_PER_ELEMENT; this.grow = grow; this.max = max; this.count = 0; this.version = 0; this.cells = new Map(); this.loose = []; this.floats = {};
    for (const k of ['X', 'Y', 'Z', 'R', 'S']) this[k] = new Float32Array(max); this.K = new Uint8Array(max).fill(NONE); this.names = Object.keys(kinds); this.kinds = this.names.map((n) => kinds[n].map(([piece, reach]) => ({ ...at[piece], reach })));
    this.boxes = this.names.map((n) => at[kinds[n][0][0]].box); this.unit = Math.max(1, ...this.kinds.map((l) => l[l.length - 1].reach));
  }
  use(l) { this._multiDrawStarts = l.starts; this._multiDrawCounts = l.counts; this._multiDrawCount = l.n; this._indirectTexture = l.tex; }
  // Adds a piece. own: four numbers of its own that its material understands. loose: it moves, so it belongs to no cell
  add(kind, m, own, s = 1, loose = false) {
    const i = this.count++; if (i >= this.max) throw new Error(this.name + ' is full'); this.K[i] = this.names.indexOf(kind); this.S[i] = s; this.set(i, m, own); if (loose) this.loose.push(i); else { const key = Math.floor(this.X[i] / CELL) * 4096 + Math.floor(this.Z[i] / CELL); let c = this.cells.get(key); if (!c) this.cells.set(key, c = { ids: [] }); c.ids.push(i); } return i;
  }
  set(i, m, own) {
    const o = i * 16, e = m.elements, b = this.boxes[this.K[i]] || this.boxes[0], q = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10])); this.data.set(e, o); if (own) { this.data[o + 3] = own[0]; this.data[o + 7] = own[1]; this.data[o + 11] = own[2]; this.data[o + 15] = 1 + own[3]; }
    const x = (b.min.x + b.max.x) / 2, y = (b.min.y + b.max.y) / 2, z = (b.min.z + b.max.z) / 2; this.X[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; this.Y[i] = e[1] * x + e[5] * y + e[9] * z + e[13]; this.Z[i] = e[2] * x + e[6] * y + e[10] * z + e[14]; this.R[i] = Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2 * q; this._matricesTexture.needsUpdate = true; this.version++;
  }
  kind(i, name) { const k = name ? this.names.indexOf(name) : NONE; if (this.K[i] !== k) { this.K[i] = k; this.version++; } } // null hides it
  finish() { for (const c of this.cells.values()) this.bound(c); this.list = [...this.cells.values()]; return this; }
  bound(c) { // the ball around a cell. Big things first, so that a far cell is done after a few of them
    let x = 0, y = 0, z = 0, far = 0; const n = c.ids.length || 1; for (const i of c.ids) { x += this.X[i] / n; y += this.Y[i] / n; z += this.Z[i] / n; const L = this.kinds[this.K[i]]; far = Math.max(far, L[L.length - 1].reach * (this.grow ? this.S[i] : 1)); } let r = 0, top = -1e9; for (const i of c.ids) { r = Math.max(r, Math.hypot(this.X[i] - x, this.Y[i] - y, this.Z[i] - z) + this.R[i]); top = Math.max(top, this.Y[i] + this.R[i]); }
    Object.assign(c, { x, y, z, r, top, far }); if (this.grow) c.ids.sort((a, b) => this.S[b] - this.S[a]);
  }
  piece(l, i, p, eye, limit) {
    const k = this.K[i]; if (k === NONE) return; const x = this.X[i], y = this.Y[i], z = this.Z[i], r = this.R[i]; const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z); if (d - r > limit || (l === this.shadow && r < 0.3) || !inside(p, x, y, z, r)) return;
    const L = this.kinds[k], f = this.grow ? this.S[i] : 1; for (let j = 0; j < L.length; j++) if (d < L[j].reach * f + (this.grow ? 0 : r)) { l.starts[l.n] = L[j].start * this.bytes; l.counts[l.n] = L[j].count; l.ids[l.n++] = i; return; }
  }
  gather(l, p, eye, limit) {
    for (const c of this.list) { const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z) - c.r; if (d > c.far || d > limit || c.top < sight.floor || !inside(p, c.x, c.y, c.z, c.r)) continue; for (const i of c.ids) { if (this.grow && d > this.S[i] * this.unit) { if (c.mixed) continue; break; } this.piece(l, i, p, eye, limit); } }
    for (const i of this.loose) this.piece(l, i, p, eye, limit);
  }
  show(l, camera, eye, limit) { const v = look(camera); if (l.view !== v.id || l.version !== this.version || l.floor !== sight.floor) { l.view = v.id; l.version = this.version; l.floor = sight.floor; l.n = 0; this.gather(l, v.p, eye, limit); l.tex.needsUpdate = true; } this.use(l); }
  onBeforeRender(r, s, camera) { this.show(this.main, camera, camera.position, 1e9); }
  onBeforeShadow(r, o, camera, light) { this.show(this.shadow, light, camera.position, this.shade); }
  raycast() {}
}
// Pieces of ground cover that are one shape per cell already. chunks: {x, y, z, r, top, start, count, reach}
export class Quilt extends Herd {
  constructor(name, geometry, material, max) { super(name, geometry, material, { max }); this.chunks = []; new THREE.Matrix4().toArray(this.data, 0); this.data[15] = 2; }
  gather(l, p, eye) { for (const c of this.chunks) { if (!c.count || c.top < sight.floor) continue; const d = Math.hypot(c.x - eye.x, c.z - eye.z); if (d - c.r > c.reach || d + c.r < (c.from || 0) || !inside(p, c.x, c.y, c.z, c.r)) continue; l.starts[l.n] = c.start * this.bytes; l.counts[l.n] = c.count; l.ids[l.n++] = 0; } }
}

// ---------------------------------------------------------------- materials
// The free corners of every matrix carry four numbers more. They are taken out before the matrix is used.
const OWN = `#include <batching_vertex>
vec4 own = vec4(batchingMatrix[0].w, batchingMatrix[1].w, batchingMatrix[2].w, batchingMatrix[3].w - 1.); batchingMatrix[0].w = batchingMatrix[1].w = batchingMatrix[2].w = 0.; batchingMatrix[3].w = 1.;`;
// plants. own: how the stem is bent (x, z), brightness, and 0 = sways, 1 = the stem stands still, -1 and 2 = the same for things that have no far picture. _more: place on the bark picture and -1, or brightness, 0 and how far this twig swings
const SWAY = `#include <begin_vertex>
vec3 hub = batchingMatrix[3].xyz; float up = position.y * position.y * (1. - clamp(own.w, 0., 1.)); vec2 wl = vec2(dot(uWind.xz, normalize(batchingMatrix[0].xz + 1e-5)), dot(uWind.xz, normalize(batchingMatrix[2].xz + 1e-5)));
transformed.xz += own.xy * up + wl * uWind.y * (up * .0024 * (.95 + .5 * sin(uTime * (1.2 + uWind.y * 2.2) + hub.x * .21 + hub.z * .17 + position.y * .3)) + max(_more.z, 0.) * (.05 + .075 * sin(uTime * (3. + uWind.y * 3.) + (hub.x + position.x) * 1.3 + (hub.z + position.z) * 1.7 + position.y * .8)));`;
const IGN = 'float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }';
export function plants(map, bark, { end = NEAR, blend = BLEND, snow = 0.3 } = {}) {
  return soft({ map, side: THREE.DoubleSide, alphaTest: CUT, alphaToCoverage: true }, {
    key: 'natPlant', snow, uniforms: { tBark: { value: bark }, uEnd: { value: new THREE.Vector2(end, blend) } },
    vert: [['#include <common>', '#include <common>\nattribute vec3 _more; varying vec3 vMore; varying vec3 vOwn;'], ['#include <batching_vertex>', OWN], ['#include <begin_vertex>', SWAY + '\nvMore = _more; vOwn = vec3(own.z, position.y * length(batchingMatrix[1].xyz), abs(own.w - .5) > 1. ? 0. : distance(dot(hub, hub) > 0. ? hub : transformed, uCam));']],
    fpars: `varying vec3 vMore; varying vec3 vOwn; uniform sampler2D tBark; uniform vec2 uEnd; ${IGN}`,
    frag: [['#include <map_fragment>', `
      if (vOwn.z > uEnd.x - ign(gl_FragCoord.xy) * uEnd.y) discard; vec4 tx = texture2D(map, vMapUv);
      if (vMore.z < -.5) { tx.a = 1.; tx.rgb *= mix(1., texture2D(tBark, vMore.xy).r * 2., .8) * mix(.6, 1., smoothstep(-.05, .6, vOwn.y)); } else tx.rgb *= vMore.x;
      diffuseColor = vec4(tx.rgb * (1. + vOwn.x), tx.a);`], ['#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);']],
  });
}
export const plantShade = () => patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { key: 'natPlantD', vert: [['#include <common>', '#include <common>\nattribute vec3 _more; uniform vec3 uWind; uniform float uTime;'], ['#include <batching_vertex>', OWN], ['#include <begin_vertex>', SWAY]] });
// stones. own: slope of the ground (x, z), how deep the stone sits in it, brightness. Near the ground it is dark, damp and earthy
export function stones(map, grain) {
  const m = soft({ map }, {
    key: 'natStone', snow: 0.6, uniforms: { tGrain: { value: grain } },
    vert: [['#include <common>', '#include <common>\nvarying vec3 vOwn, vAt, vTo;'], ['#include <batching_vertex>', OWN], ['#include <begin_vertex>', `#include <begin_vertex>
      { vec3 q = (batchingMatrix * vec4(position, 1.)).xyz - batchingMatrix[3].xyz; float sz = length(batchingMatrix[1].xyz); vOwn = vec3(own.w, q.y - own.z - dot(own.xy, q.xz), sz); vAt = position * sz; vTo = normal; }`]],
    fpars: 'varying vec3 vOwn, vAt, vTo; uniform sampler2D tGrain;',
    frag: [['#include <map_fragment>', `
      vec3 an = abs(vTo); vec2 gp = an.y > an.x && an.y > an.z ? vAt.xz : an.x > an.z ? vAt.zy : vAt.xy; float g = texture2D(tGrain, gp * .8).g, n = texture2D(tNoise, vW.xz * .35 + vW.y * .2).r;
      float foot = smoothstep(-.05, .10 + .26 * min(vOwn.z, 1.6), vOwn.y + (n - .5) * .16);
      diffuseColor.rgb = texture2D(map, vMapUv).rgb * (1. + vOwn.x) * (.45 + 1.1 * g) * mix(vec3(.36, .32, .27), vec3(1.), foot);`]],
  });
  m.defines = { OPAQUE: '' }; return m;
}
export const stoneShade = () => patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { key: 'natStoneD', vert: [['#include <batching_vertex>', OWN]] });
// Whole plants as small pictures. Each has two sides, and the one that fits better turns towards the camera. aSize: corner on the first and on the second side, height, direction of the plant; aSide: second place in the picture, brightness
export function far(map) {
  return soft({ map, side: THREE.DoubleSide, alphaTest: CUT, alphaToCoverage: true }, {
    key: 'natFar', snow: 0.3, uniforms: { uEnd: { value: new THREE.Vector2(NEAR, BLEND) } },
    vert: [['#include <common>', '#include <common>\nattribute vec4 aSize; attribute vec3 aSide; varying vec2 vFar;'], ['#include <batching_vertex>', OWN], ['#include <beginnormal_vertex>', `
      vec2 to = uCam.xz - position.xz; float gap = length(to); to /= max(gap, .01); vec2 right = vec2(to.y, -to.x), at = vec2(dot(to, vec2(cos(aSize.w), -sin(aSize.w))), dot(to, vec2(sin(aSize.w), cos(aSize.w)))); bool front = abs(at.y) >= abs(at.x);
      float cx = front ? aSize.x * sign(at.y) : aSize.y * sign(at.x); vMapUv = front ? uv : aSide.xy; vFar = vec2(aSide.z, gap);
      vec3 objectNormal = normalize(vec3(right * sign(cx) * .8 + to * .55, .35 + .5 * step(.5, aSize.z)).xzy);`], ['#include <begin_vertex>', 'vec3 transformed = position + vec3(right.x * cx, aSize.z, right.y * cx);']],
    fpars: `varying vec2 vFar; uniform vec2 uEnd; ${IGN}`, frag: [['#include <map_fragment>', 'if (vFar.y < uEnd.x - ign(gl_FragCoord.xy) * uEnd.y) discard; diffuseColor = texture2D(map, vMapUv); diffuseColor.rgb *= vFar.x;'], ['#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);']],
  });
}
