// The things of the village: loads their shapes (prop_kit.glb) and photographs, and lays any number of them together
// into two big meshes, one for solid things and one for cloth and paper, which has holes and moves in the wind.
import * as THREE from 'three';
import { soft } from '../core/shared.js';
import { clamp } from '../core/util.js';

const SIZE = 256, COLS = 8;
export const OPEN = 0.8; // light of a thing under the open sky. Indoors it is always less
export const PLASTIC = { blue: [0.42, 0.62, 0.92], yellow: [1.2, 0.98, 0.42], white: [1.3, 1.28, 1.2], green: [0.42, 0.68, 0.5], red: [0.95, 0.38, 0.33], black: [0.24, 0.24, 0.25] };
export const CLOTH = { olive: [0.72, 0.76, 0.54], navy: [0.42, 0.52, 0.74], red: [0.9, 0.44, 0.38], ochre: [1.15, 0.9, 0.5], grey: [0.78, 0.78, 0.76], white: [1.05, 1.02, 0.94], blue: [0.56, 0.68, 0.86], green: [0.54, 0.66, 0.5], plum: [0.62, 0.44, 0.5] };

// How cloth gives way. m: metres it hangs down, its place in the gusts, metres its string swings
export const BLOW = /* glsl */`
vec3 blow(vec3 m) {
  float h = m.x, p = m.y, k = uWind.y, gust = .55 + .45 * sin(uTime * .83 + p * .13) * sin(uTime * .37 + p * .21), q = min(.9, .08 + 1.05 * k * gust), w = m.z * (.25 + .75 * k) * (.55 + .45 * sin(uTime * 1.07 + p * .1));
  return vec3(uWind.x * (h * q + w), h * (1. - sqrt(1. - q * q)) + w * .15, uWind.z * (h * q + w)) + vec3(-uWind.z, .2, uWind.x) * sin(uTime * (3.1 + 2.7 * k) + p * 1.7 - h * 8.) * h * (.04 + .2 * k);
}`;
const VPARS = 'attribute vec4 aTint; attribute vec4 aKind; varying vec2 vU; varying vec4 vT; varying float vL;\n';
const FPARS = 'uniform mediump sampler2DArray tProps; varying vec2 vU; varying vec4 vT; varying float vL;';
const LOOK = /* glsl */`
vec4 px = texture(tProps, vec3(vU, floor(vL + .5))); float grime = .80 + .40 * texture2D(tNoise, vW.xz * .37 + vW.y * vec2(.29, .21)).r;`;
const SNOW = /* glsl */`#include <emissivemap_fragment>
{ float sn = snowOn(vW, inverseTransformDirection(normal, viewMatrix)) * step(.79, vT.a) * .75; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.80, .86, .95), sn); }`;

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Matrix4(), N3 = new THREE.Matrix3();

export class PropKit {
  constructor(assets) {
    this.assets = assets; this.sheet = assets.tex('prop_kit'); this.holes = assets.tex('prop_cut.webp'); this.shapes = new Map(); this.uProps = { value: null };
    const make = (key, params, body, move) => soft(params, { key, uniforms: { tProps: this.uProps }, vpars: VPARS, fpars: FPARS,
      vert: [['#include <fog_pars_vertex>', '#include <fog_pars_vertex>\n' + BLOW], ['#include <begin_vertex>', `#include <begin_vertex>\nvU = uv; vT = vec4(aTint.rgb * 2., aTint.a); vL = aKind.x;${move}`]],
      frag: [['#include <map_fragment>', LOOK + body], ['#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vT.a * 1.25;'], ['#include <emissivemap_fragment>', SNOW]] });
    this.solid = make('prop', {}, 'diffuseColor.rgb *= px.rgb * vT.rgb * grime;', '');
    this.thin = make('propthin', { side: THREE.DoubleSide, alphaTest: 0.42 }, 'px.a *= 1. + .25 * max(0., log2(max(length(dFdx(vU)), length(dFdy(vU))) * 256.)); diffuseColor = vec4(px.rgb * vT.rgb * grime, px.a);', ' transformed += blow(vec3(aKind.y / 127.5, aKind.z * .157, aKind.w / 255.));');
  }
  async preload() {
    const { scene } = await this.assets.model('prop_kit');
    scene.traverse((m) => {
      if (!m.isMesh) return; const thin = m.name.endsWith('_thin'), id = thin ? m.name.slice(0, -5) : m.name, g = m.geometry, { position: P, normal: N, uv: U, color: K, _move: V } = g.attributes, n = P.count, part = { thin, n, p: new Float32Array(n * 3), nor: new Float32Array(n * 3), u: new Float32Array(n * 2), c: new Float32Array(n * 3), l: new Uint8Array(n), m: new Float32Array(n), i: g.index.array };
      let S = this.shapes.get(id); if (!S) this.shapes.set(id, S = { parts: [], box: new THREE.Box3() });
      for (let i = 0; i < n; i++) { A.fromBufferAttribute(P, i); S.box.expandByPoint(A); A.toArray(part.p, i * 3); part.nor[i * 3] = N.getX(i); part.nor[i * 3 + 1] = N.getY(i); part.nor[i * 3 + 2] = N.getZ(i); part.u[i * 2] = U.getX(i); part.u[i * 2 + 1] = U.getY(i); part.c[i * 3] = K.getX(i); part.c[i * 3 + 1] = K.getY(i); part.c[i * 3 + 2] = K.getZ(i); part.l[i] = Math.round(K.getW(i) * 255); part.m[i] = V ? V.getX(i) * 255 : 0; }
      S.parts.push(part);
    });
  }
  box(id) { const S = this.shapes.get(id); if (!S) throw new Error(`there is no prop called ${id}`); return S.box; }
  get flags() { return this.first; } // the pictures with holes come after all others: flags, long flag, ...
  // once the pictures have arrived they become the layers of one texture
  finish() {
    const a = this.sheet.image, b = this.holes.image; this.first = Math.round(a.height / SIZE) * COLS; const n = this.first + 8, data = new Uint8Array(SIZE * SIZE * 4 * n), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    const cut = (img, cols, from, count) => { c.width = img.width; c.height = img.height; g.drawImage(img, 0, 0); const src = g.getImageData(0, 0, c.width, c.height).data, W = c.width * 4; for (let k = 0; k < count; k++) for (let y = 0; y < SIZE; y++) { const o = (Math.floor(k / cols) * SIZE + SIZE - 1 - y) * W + (k % cols) * SIZE * 4; data.set(src.subarray(o, o + SIZE * 4), ((from + k) * SIZE + y) * SIZE * 4); } };
    cut(a, COLS, 0, this.first); cut(b, 4, this.first, 8);
    for (let k = this.first; k < n; k++) { // what is cut away takes the middle colour of the rest, or dark seams would show
      const o = k * SIZE * SIZE * 4, e = o + SIZE * SIZE * 4, s = [0, 0, 0]; let w = 0; for (let i = o; i < e; i += 4) if (data[i + 3] > 200) { s[0] += data[i]; s[1] += data[i + 1]; s[2] += data[i + 2]; w++; } for (let i = o; i < e; i += 4) if (data[i + 3] < 60) for (let q = 0; q < 3; q++) data[i + q] = s[q] / (w || 1); }
    const t = new THREE.DataArrayTexture(data, SIZE, SIZE, n); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; this.uProps.value = t; this.sheet = this.holes = null; c.width = 1;
  }
}

class Heap { constructor() { this.p = []; this.n = []; this.u = []; this.t = []; this.k = []; this.i = []; }
  get count() { return this.p.length / 3; }
  geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.n), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.u), 2)); g.setAttribute('aTint', new THREE.BufferAttribute(new Uint8Array(this.t), 4, true)); g.setAttribute('aKind', new THREE.BufferAttribute(new Uint8Array(this.k), 4)); g.setIndex(new THREE.BufferAttribute(this.count > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1)); return g; }
}
const byte = (v) => clamp(v, 0, 255), NONE = [1, 1, 1];

// Things that are shown and hidden together. It stands at x, y, z, turned by a; light(place, normal) tells how much daylight comes in, without it they stand outside.
export class Pile {
  constructor(kit, x = 0, y = 0, z = 0, a = 0, light = null) { this.kit = kit; this.a = a; this.base = new THREE.Matrix4().makeRotationY(a).setPosition(x, y, z); this.light = light; this.solid = new Heap(); this.thin = new Heap(); }
  put(id, x, y, z, ry = 0, { rx = 0, rz = 0, s = 1, tint = NONE, k = 1 } = {}) {
    this.kit.box(id); M.compose(A.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), Array.isArray(s) ? B.fromArray(s) : B.setScalar(s)); N3.setFromMatrix4(this.base); const light = this.light;
    for (const S of this.kit.shapes.get(id).parts) {
      const H = S.thin ? this.thin : this.solid, from = H.count; C.makeRotationFromQuaternion(Q);
      for (let i = 0; i < S.n; i++) {
        A.fromArray(S.p, i * 3).applyMatrix4(M); B.fromArray(S.nor, i * 3).applyMatrix4(C); let l = OPEN;
        if (light) { l = light(A.x, A.y, A.z, 0, B.y, 0, B.x, B.z); if (S.thin) l = Math.max(l, light(A.x, A.y, A.z, 0, -B.y, 0, -B.x, -B.z)); l = Math.min(l, 0.78); }
        A.applyMatrix4(this.base); B.applyMatrix3(N3); H.p.push(A.x, A.y, A.z); H.n.push(Math.round(B.x * 127), Math.round(B.y * 127), Math.round(B.z * 127), 0); H.u.push(S.u[i * 2], S.u[i * 2 + 1]);
        H.t.push(byte(S.c[i * 3] * 255 * tint[0] * k), byte(S.c[i * 3 + 1] * 255 * tint[1] * k), byte(S.c[i * 3 + 2] * 255 * tint[2] * k), l * 255); H.k.push(S.l[i], S.m[i], S.m[i] ? Math.floor(((A.x * 7 + A.z * 5) % 256 + 256) % 256) : 0, 0);
      }
      for (let i = 0; i < S.i.length; i++) H.i.push(from + S.i[i]);
    }
    return this;
  }
  // A piece of cloth made on the spot. at(u, v) -> [x, y, z, metres it hangs loose, place in the gusts, swing of its string]
  weave(nx, ny, at, layer, uv, tint, n) {
    const H = this.thin, o = H.count; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const q = at(i / nx, j / ny), w = uv(i / nx, j / ny); H.p.push(q[0], q[1], q[2]); H.n.push(Math.round(n[0] * 127), Math.round(n[1] * 127), Math.round(n[2] * 127), 0); H.u.push(w[0], w[1]); H.t.push(byte(tint[0] * 127.5), byte(tint[1] * 127.5), byte(tint[2] * 127.5), OPEN * 255); H.k.push(layer, byte(q[3] * 127.5), Math.floor(q[4]) & 255, byte(q[5] * 255)); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = o + j * (nx + 1) + i, b = a + 1, c = b + nx + 1, d = a + nx + 1; H.i.push(a, b, c, a, c, d); } return this;
  }
}

// Many piles, drawn in one go. Every one of them can be shown and hidden by itself. list: [ids, heap]
export function together(material, list, name) {
  const full = list.filter(([, h]) => h.count > 0), geo = full.map(([, h]) => h.geometry()), nv = geo.reduce((s, g) => s + g.attributes.position.count, 0), ni = geo.reduce((s, g) => s + g.index.count, 0), b = new THREE.BatchedMesh(full.length, nv, ni, material); M.identity();
  full.forEach(([ids], i) => { const id = b.addInstance(b.addGeometry(geo[i])); b.setMatrixAt(id, M); b.setVisibleAt(id, false); ids.push(id); geo[i].dispose(); }); b.sortObjects = false; b.frustumCulled = false; b.matrixAutoUpdate = false; b.receiveShadow = true; b.name = name; return b;
}
