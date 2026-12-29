// The valley fog: how thick it is, how high it reaches, how the wind moves it, and where the sun falls on it from above.
// The drawing itself happens in the shader code of core/shared.js, inside every material.
import * as THREE from 'three';
import { G, pass, runPass } from '../core/shared.js';
import { heightGLSL } from './heightfield.js';
import { clamp, lerp, smooth, damp, rng, TAU } from '../core/util.js';

const N = 512, SWELL = 10, TILE = 460; // size of the relief picture, height of the billows, metres covered by one copy of it
const RELIEF = 0.075; // slope per point that fills the range of the stored slope

// Cloud seen from a mountain: round lumps of several sizes with soft creases between them, bent out of any regular order.
function reliefTexture(n = 256) {
  const r = rng(11), grid = (c) => { const g = new Float32Array(c * c * 2).map(() => r()); return (x, y, i) => g[((((y % c) + c) % c) * c + (((x % c) + c) % c)) * 2 + i]; };
  const waves = (c) => { const g = grid(c), at = (xi, yi, fx, fy) => { const a = g(xi, yi, 0) * TAU; return Math.cos(a) * fx + Math.sin(a) * fy; }; return (u, v) => { const x = u * c, y = v * c, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, p = fx * fx * fx * (fx * (fx * 6 - 15) + 10), q = fy * fy * fy * (fy * (fy * 6 - 15) + 10); return lerp(lerp(at(xi, yi, fx, fy), at(xi + 1, yi, fx - 1, fy), p), lerp(at(xi, yi + 1, fx, fy - 1), at(xi + 1, yi + 1, fx - 1, fy - 1), p), q); }; };
  const lumps = (c) => { const g = grid(c); return (u, v) => { const x = u * c, y = v * c, xi = Math.floor(x), yi = Math.floor(y); let s = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const dx = xi + i + g(xi + i, yi + j, 0) - x, dy = yi + j + g(xi + i, yi + j, 1) - y; s += Math.exp(-9 * (dx * dx + dy * dy)); } return Math.log(s) / 9; }; };
  const w1 = waves(3), w2 = waves(3), w3 = waves(4), w4 = waves(9), l1 = lumps(4), l2 = lumps(9), l3 = lumps(19), h = new Float32Array(n * n), p = new Uint8Array(n * n * 4); let m = 0, v = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i / n, y = j / n, a = x + w1(x, y) * 0.11, b = y + w2(x, y) * 0.11, c = a + w4(x, y) * 0.02; m += h[j * n + i] = w3(x, y) * 0.9 + l1(a, b) * 1.1 + l2(c, b) * 0.5 + l3(c, b) * 0.22; }
  m /= h.length; for (const x of h) v += (x - m) ** 2; v = Math.sqrt(v / h.length) * 2.4; for (let i = 0; i < h.length; i++) h[i] = clamp((h[i] - m) / v, -1, 1);
  const u8 = (x) => Math.round(clamp(x * 0.5 + 0.5) * 255);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, dx = h[j * n + ((i + 1) % n)] - h[j * n + ((i + n - 1) % n)], dy = h[((j + 1) % n) * n + i] - h[((j + n - 1) % n) * n + i];
    p.set([u8(h[k]), u8(dx / 2 / RELIEF), 255, u8(dy / 2 / RELIEF)], k * 4);
  }
  const t = new THREE.DataTexture(p, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export class Fog {
  constructor(renderer, hf, quality) {
    this.r = renderer; this.strip = 0; this.tick = 0; this.stale = true; this.above = 0; this.room = null; this.roomK = 0; this.moved = new THREE.Vector4(); this.sea = new THREE.Vector2(0.31, 0.62);
    this.rt = new THREE.WebGLRenderTarget(N, N, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false });
    const src = reliefTexture(), copy = pass('uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }', { t: { value: src } }); runPass(renderer, copy, this.rt); copy.dispose(); src.dispose();
    G.tFog.value = this.rt.texture; G.uSeaOff.value.z = { low: 4, medium: 6, high: 8 }[quality];
    // Mountain shadows at the height of the fog, written into the blue channel only.
    this.shade = pass(/* glsl */`
      ${heightGLSL(hf)} uniform vec3 uL; uniform float uTop; varying vec2 vUv;
      void main() {
        vec2 p = (vUv - .5) * MAPS; float l = max(length(uL.xz), .02), tn = max(uL.y, .002) / l, lit = 1., t = 8.; vec2 d = uL.xz / l;
        for (int i = 0; i < 44; i++) { float y = uTop + t * tn; if (y > 1000.) break; lit = min(lit, .5 + (y - macroH(p + d * t)) / (t * .06 + 3.)); if (lit <= 0.) break; t = t * 1.13 + 4.; }
        gl_FragColor = vec4(smoothstep(0., 1., lit));
      }`.replace('MAPS', hf.size.toFixed(1)), { ...hf.uniforms, uL: { value: new THREE.Vector3(0, 1, 0) }, uTop: { value: 212 } }, {
      blending: THREE.CustomBlending, blendSrc: THREE.ConstantColorFactor, blendDst: THREE.OneMinusConstantColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, blendColor: new THREE.Color(0, 0, 1), transparent: true,
    });
  }
  shadeSea(full) { // all at once after a jump, otherwise one strip now and then: the sun is slow
    if (this.above <= 0) { this.stale = true; return; } full ||= this.stale; this.stale = false;
    const u = this.shade.uniforms, t = this.rt, r = this.r, n = 8; if (!full && this.tick++ % 3) return; u.uL.value.copy(G.uSunDir.value); u.uTop.value = G.uFog.value.y + 4;
    t.scissorTest = !full; if (!full) { t.scissor.set(0, this.strip * N / n, N, N / n); this.strip = (this.strip + 1) % n; }
    const ac = r.autoClear; r.autoClear = false; runPass(r, this.shade, t); r.autoClear = ac; t.scissorTest = false;
  }
  // world: weather; cam: camera; room: the player's room or null; sight: 1 healthy .. 0.05; jump: the picture was cut, so nothing may glide
  update(dt, world, cam, room, sight, sunY, jump) {
    const y = cam.position.y, top = world.fogTop, w = world.wind, out = this.above = smooth(top - 4, top + 13, y), m = this.moved, sp = 0.35 + w.k * 5;
    const vis = lerp(world.vis, Math.min(world.vis, 58), out); // from above it is always a closed sea
    G.uFog.value.set(3 * (vis + 6) / (vis * vis), top, lerp(6.5, 4, out), 0.000105 * Math.exp(-Math.max(0, y - 200) / 420));
    m.x = (m.x - w.x * sp * dt * 0.0125) % 1; m.y = (m.y - w.z * sp * dt * 0.0125) % 1; m.z = (m.z - (w.x + w.z) * sp * dt * 0.026) % 1; G.uDrift.value.set(m.x, m.y, m.z, vis * 0.42);
    const s = this.sea; s.x = (s.x - w.x * (1.2 + w.k * 7) * dt * G.uSea.value.z) % 1; s.y = (s.y - w.z * (1.2 + w.k * 7) * dt * G.uSea.value.z) % 1; G.uSeaOff.value.x = s.x; G.uSeaOff.value.y = s.y;
    G.uSea.value.set(out, SWELL, 1 / TILE, SWELL * RELIEF * 256 / TILE * 2.4);
    G.uSunIn.value.set(1 / Math.max(sunY, 0.22), lerp(0.3, 0.0, out));
    // the room stays clear; walking in or out takes a moment
    if (room) { this.room = room; G.uRoom.value.set(room.x, room.z, Math.cos(room.a), Math.sin(room.a)); G.uRoomS.value.set(room.hw + 0.4, room.hd + 0.4, room.top + 0.3, 0); }
    this.roomK = jump ? (room ? 1 : 0) : damp(this.roomK, room ? 1 : 0, 3.5, dt); G.uRoomS.value.w = this.roomK > 0.01 ? this.roomK * 0.96 : 0;
    // wounds: the distance shrinks towards six metres around the hero
    // and the fog turns to darkness, so that what is close still stands out against it
    const hurt = 1 - sight, reach = 6.5 + 42 * Math.pow(sight, 2.3); G.uHurt.value.set(hurt > 0.01 ? 1 / reach : 0, 3.8, 0.2 + 9 * Math.pow(hurt, 1.1), 0.9 * Math.pow(sight, 1.3) + 0.015);
  }
  // Beyond this distance the fog hides everything, so nothing there needs to be drawn. Mountains stand up to about 32 degrees above
  // the village: once they start to show through, there is no limit.
  reach(y) { const f = G.uFog.value; return this.above > 0 || f.x * 0.75 * (f.y - y) / 0.53 < 4.2 ? 16000 : 9.2 / f.x + 6; }
}
