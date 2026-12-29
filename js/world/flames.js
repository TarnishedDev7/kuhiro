// How a fire looks: layers of filmed flames, and under them what really burns, glowing logs on ash, an oil drum, a torch, rows of butter lamps.
// All flames are one draw call and all fire places another, however many burn.
import * as THREE from 'three';
import { G, ATMOS, soft } from '../core/shared.js';
import { rng, lerp, clamp, vnoise, smooth, TAU } from '../core/util.js';

export const MOST = 40; // fire places at one time
const SPRITES = 220;
// Cells of assets/tex/fx_kit.jpg as left, top, width, height, measured from the top left corner
const CELL = { coal: [0, 0.5, 0.5, 0.5], ash: [0.5, 0.5, 0.25, 0.25], rag: [0.75, 0.5, 0.25, 0.25], brass: [0.5, 0.75, 0.25, 0.25], wood: [0.75, 0.75, 0.25, 0.25] };

// ---------------------------------------------------------------- flames
const VERT = /* glsl */`
#include <common>
${ATMOS}
uniform mat4 uInvView; uniform vec4 uFire[${MOST}];
attribute vec4 iAt, iForm, iKind; // foot and number of the fire | width, height, first picture, speed | mirrored, strength, how far the wind bends it, 1 for the still flame of a lamp
varying vec2 vA, vB; varying float vMix; varying vec4 vLight;
void main() {
  vec4 f = uFire[int(iAt.w + .5)]; vec3 to = uCam - iAt.xyz; float far = length(to.xz), t = position.y, live = f.x * iKind.y;
  if (live < .01) { gl_Position = vec4(2., 2., 2., 1.); vA = vB = vec2(0.); vMix = 0.; vLight = vec4(0.); return; }
  vec3 rt = vec3(to.z, 0., -to.x) / max(far, .01), up = normalize(mix(vec3(0., 1., 0.), uInvView[1].xyz, .3)); float lamp = iKind.w, s = sin(uTime * 2.3 + iForm.z) * .5 + sin(uTime * 3.7 + iForm.z * 2.1) * .3;
  float h = iForm.y * mix(.4, 1., f.x) * mix(.82 + .18 * f.y, .93 + .07 * f.y, lamp), bend = iKind.z * uWind.y * (1.1 + .5 * s);
  vec3 p = iAt.xyz + rt * position.x * iForm.x * (.75 + .25 * f.x) + up * t * h + (vec3(uWind.x, 0., uWind.z) * bend * t * t + rt * s * mix(.03, .10, lamp) * t * t) * h;
  vec4 mv = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
  float frame = uTime * 22. * iForm.w + iForm.z * 7.31, a = floor(frame), x = position.x * iKind.x + .5; vMix = smoothstep(.2, .8, frame - a);
  if (lamp > .5) { float c = mod(floor(iForm.z * 3.), 8.); vA = vB = vec2((c + x) / 8., (128. / 1664.) * t); vMix = 0.; }
  else { vec2 q = mod(vec2(a, a + 1.), 64.); vA = vec2((mod(q.x, 8.) + x) / 8., 1. - (floor(q.x / 8.) + 1. - t) * 192. / 1664.); vB = vec2((mod(q.y, 8.) + x) / 8., 1. - (floor(q.y / 8.) + 1. - t) * 192. / 1664.); }
  vLight = vec4(mix(vec3(.82, .5, .28), vec3(2.6, 2.3, 1.9), lamp) * live * f.y, airTo(p).a);
}`;
const FRAG = /* glsl */`
uniform sampler2D tFire; varying vec2 vA, vB; varying float vMix; varying vec4 vLight;
void main() { vec3 c = mix(texture2D(tFire, vA).rgb, texture2D(tFire, vB).rgb, vMix); gl_FragColor = vec4(c * vLight.rgb * vLight.a, 0.); }`;

// ---------------------------------------------------------------- things that burn
class Pile { // collects triangles in the space of one fire
  constructor(seed) { this.r = rng(seed); this.pos = []; this.nor = []; this.uv = []; this.col = []; this.heat = []; this.index = []; }
  vert(x, y, z, nx, ny, nz, u, v, cell, shade, heat, tint) { const [a, b, w, h] = cell; this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(a + (0.02 + clamp(u) * 0.96) * w, 1 - b - (0.02 + clamp(v) * 0.96) * h); const t = tint || [1, 1, 1]; this.col.push(shade * t[0], shade * t[1], shade * t[2]); this.heat.push(heat); return this.heat.length - 1; }
  // a crooked round piece of wood from a to b. hot(t, up) says how much it glows, shade(t) how bright it is
  log(a, b, r0, r1, { cell = CELL.coal, n = 7, k = 4, bend = 0.05, hot = () => 0, shade = () => 1, tint, cap = true } = {}) {
    const r = this.r, A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), D = B.clone().sub(A), L = D.length(); D.normalize(); const U = new THREE.Vector3(0, 1, 0); if (Math.abs(D.y) > 0.9) U.set(1, 0, 0); const S = new THREE.Vector3().crossVectors(D, U).normalize(); U.crossVectors(S, D);
    const bx = (r() - 0.5) * 2 * bend * L, by = (r() - 0.5) * bend * L, sd = r() * 90, u0 = r(), rows = [];
    for (let i = 0; i <= k; i++) {
      const t = i / k, row = [], cx = Math.sin(t * Math.PI) * bx, cy = Math.sin(t * Math.PI) * by, R = lerp(r0, r1, t) * (0.9 + 0.2 * r());
      for (let j = 0; j <= n; j++) { const q = (j % n) / n * TAU + 0.3, c = Math.cos(q), s = Math.sin(q), w = R * (1 + 0.16 * vnoise(sd + c * 1.7 + t * 4, s * 1.7 + 9)), x = S.x * c + U.x * s, y = S.y * c + U.y * s, z = S.z * c + U.z * s; row.push(this.vert(A.x + D.x * L * t + S.x * cx + U.x * cy + x * w, A.y + D.y * L * t + S.y * cx + U.y * cy + y * w, A.z + D.z * L * t + S.z * cx + U.z * cy + z * w, x, y, z, (u0 + j / n) % 1.0001 * 0.98, t, cell, shade(t) * (0.72 + 0.28 * y), hot(t, y), tint)); }
      rows.push(row);
    }
    for (let i = 0; i < k; i++) for (let j = 0; j < n; j++) { const [a0, a1, b0, b1] = [rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i + 1][j + 1]]; this.index.push(a0, b0, a1, a1, b0, b1); }
    if (cap) for (const e of [0, k]) { const sg = e ? 1 : -1, c = e ? B : A, m = this.vert(c.x, c.y, c.z, D.x * sg, D.y * sg, D.z * sg, 0.5, 0.5, cell, shade(e / k) * 1.25, hot(e / k, 0), tint), ring = rows[e].map((q) => this.vert(this.pos[q * 3], this.pos[q * 3 + 1], this.pos[q * 3 + 2], D.x * sg, D.y * sg, D.z * sg, 0.5 + 0.4 * (this.nor[q * 3] * S.x + this.nor[q * 3 + 1] * S.y + this.nor[q * 3 + 2] * S.z), 0.5 + 0.4 * (this.nor[q * 3] * U.x + this.nor[q * 3 + 1] * U.y + this.nor[q * 3 + 2] * U.z), cell, shade(e / k) * 1.1, hot(e / k, 0), tint)); for (let j = 0; j < n; j++) if (e) this.index.push(m, ring[j], ring[j + 1]); else this.index.push(m, ring[j + 1], ring[j]); }
  }
  // a low heap of ash with an uneven edge
  heap(R, h, y0, hot) {
    const r = this.r, n = 13, sd = r() * 90, rings = [0.3, 0.62, 0.86, 1.06], c = this.vert(0, y0 + h, 0, 0, 1, 0, 0.5, 0.5, CELL.ash, 1, hot, null); let last = null;
    rings.forEach((q, i) => { const row = []; for (let j = 0; j < n; j++) { const a = j / n * TAU, w = R * q * (1 + 0.26 * vnoise(Math.cos(a) * 1.6 + sd, Math.sin(a) * 1.6)), x = Math.cos(a) * w, z = Math.sin(a) * w; row.push(this.vert(x, y0 + (i === 3 ? -0.03 : h * (1 - q * q) + 0.012 * vnoise(x * 19 + sd, z * 19)), z, x / R * 0.5, 1, z / R * 0.5, 0.5 + x / R * 0.46, 0.5 + z / R * 0.46, CELL.ash, i === 3 ? 0.5 : 0.95 - 0.12 * i, hot * Math.max(0, 1 - q * 1.35), null)); } for (let j = 0; j < n; j++) { const k = (j + 1) % n; if (last) this.index.push(last[j], last[k], row[j], last[k], row[k], row[j]); else this.index.push(c, row[k], row[j]); } last = row; });
  }
  coal(x, y, z, s, hot) { const r = this.r, a = r() * TAU, d = [Math.cos(a) * s, (r() - 0.5) * s, Math.sin(a) * s]; this.log([x - d[0], y - d[1], z - d[2]], [x + d[0], y + d[1], z + d[2]], s * (0.55 + r() * 0.3), s * (0.4 + r() * 0.35), { n: 5, k: 1, bend: 0, hot: () => hot, shade: () => 0.9 }); }
  // a scanned thing from fx_kit.glb
  scan(geo, turn, scale, { shade = () => 1, hot = () => 0, y = 0 } = {}) {
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, c = Math.cos(turn), s = Math.sin(turn), o = this.heat.length;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i) * scale, h = P.getY(i) * scale, z = P.getZ(i) * scale, a = N.getX(i), b = N.getZ(i), k = shade(x, h, z, N.getY(i)); this.pos.push(x * c + z * s, h + y, -x * s + z * c); this.nor.push(a * c + b * s, N.getY(i), -a * s + b * c); this.uv.push(U.getX(i), U.getY(i)); this.col.push(k, k, k); this.heat.push(hot(x, h, z, a, b)); }
    for (let i = 0; i < geo.index.count; i++) this.index.push(o + geo.index.getX(i));
  }
  cup(x, y, z, s) { // butter lamp: a small brass goblet with butter in it
    const rings = [[0.020, 0], [0.019, 0.004], [0.007, 0.012], [0.008, 0.022], [0.020, 0.036], [0.025, 0.048], [0.0215, 0.047], [0.021, 0.043]], n = 7; let last = null, a0 = this.r() * TAU;
    rings.forEach(([q, h], i) => { const row = [], nx = i < 3 ? 0.8 : i < 6 ? 0.85 : -0.2, ny = i === 1 || i === 2 ? 0.6 : i === 4 ? -0.5 : i > 5 ? 1 : 0.1, butter = i === 7; for (let j = 0; j <= n; j++) { const a = a0 + j / n * TAU; row.push(this.vert(x + Math.cos(a) * q * s, y + h * s, z + Math.sin(a) * q * s, Math.cos(a) * nx, ny, Math.sin(a) * nx, j / n, i / 8, CELL.brass, butter ? 1.5 : 0.62 + 0.4 * (h / 0.048), butter ? 0.12 : 0, butter ? [1.25, 1.35, 1.7] : null)); } if (last) for (let j = 0; j < n; j++) this.index.push(last[j], row[j], last[j + 1], last[j + 1], row[j], row[j + 1]); last = row; });
    const c = this.vert(x, y + 0.043 * s, z, 0, 1, 0, 0.5, 0.95, CELL.brass, 1.7, 0.3, [1.25, 1.35, 1.7]); for (let j = 0; j < n; j++) this.index.push(c, last[j + 1], last[j]);
  }
}

// What stands where a fire of each kind burns, and which flames go on it: [x, y, z, width, strength, bend]
const BUILD = {
  wood(p, R, y0, n, big) { // a burnt down fire of real logs, their inner ends in the glow
    const r = p.r; p.heap(R * 0.95, 0.05 * big, y0, 0.95); const a0 = r() * TAU;
    for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU + (r() - 0.5) * 0.7, w = (0.034 + r() * 0.02) * big, out = R * (0.95 + r() * 0.35), inn = R * (0.12 + r() * 0.25), lift = y0 + w + (i % 3) * 0.045 * big + 0.02, fresh = r() < 0.6; p.log([Math.cos(a) * out, lift, Math.sin(a) * out], [-Math.cos(a) * inn, lift + (0.05 + r() * 0.07) * big, -Math.sin(a) * inn], w * 1.1, w * 0.7, { n: 6, k: 4, hot: (t, up) => clamp(t * 1.5 - 0.45) * (0.75 - 0.35 * up), shade: (t) => lerp(fresh ? 1.9 : 1.15, 0.8, smooth(0.1, 0.6, t)), tint: fresh ? [1.08, 1, 0.9] : null }); }
    for (let i = 0; i < 9; i++) { const a = r() * TAU, q = Math.sqrt(r()) * R * 0.75; p.coal(Math.cos(a) * q, y0 + 0.035 * big, Math.sin(a) * q, (0.016 + r() * 0.02) * big, clamp(1.15 - q / R * 1.2)); }
  },
  camp(p, kit) { p.scan(kit.pit, p.r() * TAU, 1, { shade: (x, y, z, up) => { const d = Math.hypot(x, z); return (0.45 + 0.6 * smooth(0.3, 0.72, d)) * (0.7 + 0.3 * up); }, y: -0.14 }); BUILD.wood(p, 0.36, 0.03, 6, 1.25); return [[0, 0.05, 0, 0.66, 1, 0.9], [0.11, 0.04, 0.09, 0.46, 0.8, 0.9], [-0.13, 0.05, 0.04, 0.42, 0.8, 0.9], [0.02, 0.04, -0.15, 0.48, 0.75, 0.9], [-0.05, 0.07, 0.13, 0.32, 0.7, 0.9]]; },
  hearth(p) { BUILD.wood(p, 0.24, 0.02, 5, 0.85); return [[0, 0.03, 0, 0.46, 1, 0], [0.08, 0.03, 0.05, 0.31, 0.8, 0], [-0.09, 0.04, 0.02, 0.29, 0.8, 0], [0.01, 0.05, 0.09, 0.21, 0.7, 0]]; },
  barrel(p, kit) {
    p.scan(kit.barrel, p.r() * TAU, 1, { shade: (x, y, z, up) => 0.42 + 0.5 * smooth(0, 0.35, y) - 0.25 * smooth(0.6, 0.87, y) * (Math.hypot(x, z) < 0.27 ? 1 : 0.3) + up * 0.05, hot: (x, y, z, nx, nz) => { const inside = nx * x + nz * z < 0 ? 1 : 0; return inside ? 0.55 * smooth(0.45, 0.75, y) : y > 0.05 && y < 0.24 ? 0.5 : 0; } });
    const r = p.r; for (let i = 0; i < 6; i++) { const a = r() * TAU, l = 0.16 + r() * 0.2; p.log([Math.cos(a) * 0.08, 0.5, Math.sin(a) * 0.08], [Math.cos(a) * 0.21, 0.78 + l * 0.8, Math.sin(a) * 0.21], 0.028, 0.02, { n: 5, k: 3, hot: (t) => 0.9 - t * 0.9, shade: (t) => 0.8 + t * 0.7 }); }
    p.heap(0.25, 0.05, 0.56, 1); for (let i = 0; i < 7; i++) { const a = r() * TAU, q = 0.34 + r() * r() * 0.3; p.coal(Math.cos(a) * q, 0.008, Math.sin(a) * q, 0.01 + r() * 0.014, 0); }
    return [[0, 0.62, 0, 0.54, 1, 1], [0.08, 0.6, 0.06, 0.4, 0.85, 1], [-0.09, 0.6, 0.02, 0.38, 0.85, 1], [0.01, 0.62, -0.1, 0.42, 0.8, 1]];
  },
  torch(p, kit, f) { // on a wall it leans out of an iron ring, otherwise it stands in the ground
    const wall = f.a !== undefined, y1 = wall ? 0.34 : 1.5, z1 = wall ? 0.3 : 0.04, z0 = wall ? 0.05 : 0, y0 = wall ? -0.2 : -0.12, at = (t) => [0, lerp(y0, y1, t), lerp(z0, z1, t)];
    p.log(at(0), at(1), 0.02, 0.025, { cell: CELL.wood, n: 6, k: 4, bend: 0.02, shade: (t) => 1.1 - 0.75 * smooth(0.55, 0.95, t) }); p.log(at(wall ? 0.74 : 0.9), at(wall ? 1.12 : 1.05), 0.036, 0.047, { cell: CELL.rag, n: 8, k: 4, bend: 0.03, hot: (t) => smooth(0.3, 0.9, t) * 0.9, shade: (t) => 1 - 0.55 * t });
    if (wall) { p.log([0, 0.0, -0.03], [0, 0.05, 0.16], 0.012, 0.012, { n: 5, k: 1, bend: 0, shade: () => 1.2, tint: [1.15, 0.95, 0.8] }); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, b = (i + 1) / 6 * TAU; p.log([Math.cos(a) * 0.036, 0.05 - Math.sin(a) * 0.016, 0.16 + Math.sin(a) * 0.036], [Math.cos(b) * 0.036, 0.05 - Math.sin(b) * 0.016, 0.16 + Math.sin(b) * 0.036], 0.007, 0.007, { n: 4, k: 1, bend: 0, cap: false, shade: () => 1.2, tint: [1.15, 0.95, 0.8] }); } }
    const h = at(wall ? 1.02 : 1.02); return [[h[0], h[1] - 0.05, h[2], 0.24, 1, 1.5], [h[0] + 0.012, h[1] - 0.04, h[2] + 0.012, 0.17, 0.85, 1.5], [h[0] - 0.012, h[1] - 0.02, h[2] - 0.006, 0.13, 0.7, 1.5]];
  },
  lamp(p, kit, f) { // rows of lamps, set down by hand: not on a ruler, some smaller, some burnt out
    const r = p.r, n = f.n || 1, rows = f.rows || 1, len = f.len ?? n * 0.095, out = []; for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const s = 1.05 + r() * 0.45, x = n > 1 ? (i / (n - 1) - 0.5) * len + (r() - 0.5) * 0.022 : 0, z = -j * 0.115 + (r() - 0.5) * 0.02, y = j * (f.rise || 0); p.cup(x, y, z, s); if (n * rows < 4 || r() > 0.14) out.push([x + (r() - 0.5) * 0.006, y + 0.046 * s, z, 0.045 + r() * 0.022, 0.75 + r() * 0.35, 0.12, 1]); }
    return out;
  },
};
BUILD.stove = BUILD.hearth;

export class Flames {
  constructor(game) {
    this.game = game; this.kit = null; this.level = { value: Array.from({ length: MOST }, () => new THREE.Vector4()) }; this.glow = { value: G.uTime.value };
    const geo = this.geo = new THREE.InstancedBufferGeometry(), at = [], ix = []; for (let i = 0; i <= 5; i++) { at.push(-0.5, i / 5, 0, 0.5, i / 5, 0); if (i) { const a = i * 2 - 2; ix.push(a, a + 1, a + 3, a, a + 3, a + 2); } } geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(at), 3)); geo.setIndex(ix);
    for (const n of ['iAt', 'iForm', 'iKind']) geo.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(SPRITES * 4), 4)); geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ uniforms: { ...G, uFire: this.level, tFire: { value: game.assets.tex('fx_fire', { clamp: true, aniso: 2 }) } }, fog: false, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.fire = new THREE.Mesh(geo, mat); this.fire.frustumCulled = false; this.fire.renderOrder = 62; game.scene.add(this.fire);
    // charcoal glows in its cracks: the darker the picture, the hotter
    const burnt = soft({ map: game.assets.tex('fx_kit', { clamp: true }), vertexColors: true, side: THREE.DoubleSide }, {
      key: 'burnt', uniforms: { uFire: this.level }, vpars: `attribute vec2 aGlow; varying vec3 vGlow; uniform vec4 uFire[${MOST}];\n`, vert: [['#include <begin_vertex>', '#include <begin_vertex>\n{ vec4 f = uFire[int(aGlow.y + .5)]; vGlow = vec3(aGlow.x * f.z, f.y, aGlow.y); }']],
      fpars: 'varying vec3 vGlow;', frag: [['#include <emissivemap_fragment>', `if (vGlow.x > .004) { float l = dot(diffuseColor.rgb, vec3(.3, .6, .1)) / max(dot(vColor.rgb, vec3(.333)), .05), n = texture2D(tNoise, vW.xz * 2.1 + vW.y * 1.7 + uTime * .035).r, crack = smoothstep(.16, .012, l);
        float e = vGlow.x * (.10 + .95 * crack) * smoothstep(.18, .75, n * .75 + vGlow.x * .55) * (.6 + .4 * vGlow.y); totalEmissiveRadiance += mix(vec3(1.6, .16, .015), vec3(4.2, 1.35, .28), clamp(e * 1.3, 0., 1.)) * e * 1.5; }`]],
    });
    this.base = new THREE.Mesh(new THREE.BufferGeometry(), burnt); this.base.castShadow = this.base.receiveShadow = true; this.base.visible = false; game.scene.add(this.base);
  }
  async preload() { const { scene } = await this.game.assets.model('fx_kit'); this.kit = {}; scene.traverse((m) => { if (m.isMesh) this.kit[m.name] = m.geometry; }); }

  // Builds the look of one fire. f: kind, pos, a, seed
  make(f) { const p = new Pile(f.seed), spots = BUILD[f.kind](p, this.kit, f); f.pile = p; f.spots = spots; }
  // Everything again after a fire was added or taken away
  rebuild(list) {
    const A = this.geo.attributes, at = A.iAt.array, form = A.iForm.array, kind = A.iKind.array; let n = 0, v = 0, t = 0; for (const f of list) { v += f.pile.heat.length; t += f.pile.index.length; }
    const pos = new Float32Array(v * 3), nor = new Float32Array(v * 3), col = new Float32Array(v * 3), uv = new Float32Array(v * 2), glow = new Float32Array(v * 2), index = new Uint32Array(t); v = t = 0;
    for (const f of list) {
      const p = f.pile, c = Math.cos(f.a || 0), s = Math.sin(f.a || 0), r = rng(f.seed + 5), { x, y, z } = f.pos, m = p.heat.length;
      for (let i = 0; i < m; i++) { const a = p.pos[i * 3], b = p.pos[i * 3 + 2], e = p.nor[i * 3], g = p.nor[i * 3 + 2], o = (v + i) * 3; pos[o] = x + a * c + b * s; pos[o + 1] = y + p.pos[i * 3 + 1]; pos[o + 2] = z - a * s + b * c; nor[o] = e * c + g * s; nor[o + 1] = p.nor[i * 3 + 1]; nor[o + 2] = -e * s + g * c; glow[(v + i) * 2] = p.heat[i]; glow[(v + i) * 2 + 1] = f.slot; }
      col.set(p.col, v * 3); uv.set(p.uv, v * 2); for (let i = 0; i < p.index.length; i++) index[t + i] = v + p.index[i]; v += m; t += p.index.length;
      for (const [a, h, b, w, k, bend, lamp = 0] of f.spots) { if (n >= SPRITES) break; at.set([x + a * c + b * s, y + h, z - a * s + b * c, f.slot], n * 4); form.set([w, w * (lamp ? 1.35 : 2) * (lamp ? 1 : 0.92 + r() * 0.16), r() * 64, lamp ? 1 : 0.88 + r() * 0.26], n * 4); kind.set([r() < 0.5 ? -1 : 1, k, f.room ? 0 : bend, lamp], n * 4); n++; }
    }
    this.geo.instanceCount = n; this.fire.visible = n > 0; for (const q of ['iAt', 'iForm', 'iKind']) A[q].needsUpdate = true;
    this.base.geometry.dispose(); const g = this.base.geometry = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 2)); g.setIndex(new THREE.BufferAttribute(index, 1)); this.base.visible = v > 0; if (v) g.computeBoundingSphere();
  }
}
