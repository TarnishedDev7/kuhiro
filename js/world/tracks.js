// Prints and marks on the ground: feet in snow and mud, blood, scuffs, something dragged. One instanced draw of small sheets
// that are bent to the ground where they land, laid over it by multiplying, so whatever is underneath stays itself.
import * as THREE from 'three';
import { G, ATMOS } from '../core/shared.js';
import { clamp, lerp, smooth, vnoise } from '../core/util.js';

const MOST = 300;
const FOOT = { guts: 0, yeti: 2, boot: 4, yak: 6 }; // columns of fx_prints.jpg: soft, then hard
const SCALE = { guts: 1.15, yeti: 1.45, boot: 0.9, yak: 1 };
const LIFE = { print: 420, scuff: 500, drag: 700, blood: 900 }; // seconds in dry weather
// how well a surface keeps a print
const KEEPS = { snow: 1, mud: 0.95, dirt: 0.5, gravel: 0.3, grass: 0.16, stone: 0.08, wood: 0.1, ice: 0.12, water: 0 };

const VERT = /* glsl */`
#include <common>
${ATMOS}
uniform float uWear;
attribute vec3 iHa, iHb, iHc; // heights of a 3 x 3 grid, back to front
attribute vec4 iA, iB; // x, z, yaw, tile | width (below zero: mirrored), length, born, life
attribute float iK; // strength
varying vec2 vUv; varying vec4 vK;
void main() {
  float age = (uWear - iB.z) / iB.w, k = iK * (1. - smoothstep(.5, 1., age));
  if (k < .01) { gl_Position = vec4(2., 2., 2., 1.); vUv = vec2(0.); vK = vec4(0.); return; }
  int c = int(position.x + 1.5), r = int(position.z + 1.5);
  float h = r == 0 ? iHa[c] : r == 1 ? iHb[c] : iHc[c], co = cos(iA.z), si = sin(iA.z), w = abs(iB.x), mir = sign(iB.x);
  vec2 right = vec2(co, -si), fwd = vec2(-si, -co), o = right * position.x * w * .5 + fwd * position.z * iB.y * .5;
  vec3 p = vec3(iA.x + o.x, h + .014, iA.y + o.y);
  vec4 mv = viewMatrix * vec4(p, 1.); mv.xyz *= .998; gl_Position = projectionMatrix * mv; // drawn a hair nearer, so it never fights the ground
  float t = iA.w, u = .5 + position.x * .5 * mir, v = .5 + position.z * .5;
  vUv = t < 8. ? vec2((t + u) / 8., .5 + v * .5) : vec2((t - 8. + u) / 8., .25 + v * .25);
  vec2 sun = uSunDir.xz; vK = vec4(k * airTo(p).a, dot(right, sun) * mir, dot(fwd, sun), t);
}`;
const FRAG = /* glsl */`
uniform sampler2D tPrint; uniform float uBlood; varying vec2 vUv; varying vec4 vK;
void main() {
  vec3 s = texture2D(tPrint, vUv).rgb - .502; vec3 m;
  if (vK.w > 7.5 && vK.w < 11.5) m = mix(vec3(1.), vec3(.36, .035, .028), clamp(-s.b * 2.3, 0., 1.) * vK.x); // blood
  else {
    float l = s.b * 1.9 + dot(s.rg, vK.yz) * 1.4;
    m = 1. + clamp(l, -.72, .45) * vK.x * (l < 0. ? vec3(1.08, 1., .9) : vec3(1.)); // hollows in snow go blue
  }
  gl_FragColor = vec4(m * .5, 1.);
}`;

export class Tracks {
  constructor(game) {
    this.game = game; this.wear = { value: 0 }; 
    const geo = this.geo = new THREE.InstancedBufferGeometry(), at = [], ix = [];
    for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) at.push(c, 0, r);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) { const a = r * 3 + c; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geo.setIndex(ix);
    const inst = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * n), n); geo.setAttribute(name, a); return a; };
    this.ha = inst('iHa', 3); this.hb = inst('iHb', 3); this.hc = inst('iHc', 3); this.a = inst('iA', 4); this.b = inst('iB', 4); this.k = inst('iK', 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...G, uWear: this.wear, tPrint: { value: game.assets.tex('fx_prints', { clamp: true, aniso: 4, srgb: false }) } },
      vertexShader: VERT, fragmentShader: FRAG, fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; game.scene.add(this.mesh);
    this.clear();
  }
  load() { this.clear(); }
  clear() { this.n = this.next = 0; this.last = null; this.wear.value = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
  // snow fills everything in, much faster while it falls
  update(dt) { this.wear.value += dt * (1 + (this.game.world.fall || 0) * 7); }

  // the walking surface under x, z, seen from about the height y
  ground(x, z, y) { const h = this.game.hf.at(x, z), d = this.game.village?.deckAt?.(x, z, y + 0.25); return d && d.y > h - 0.05 ? d.y : h; }
  // height of whoever made it: the hero if it is at his feet, else the ground
  level(x, z) { const p = this.game.player?.pos, h = this.game.hf.at(x, z); return p && Math.abs(p.x - x) + Math.abs(p.z - z) < 3 ? p.y : h + 0.5; }
  surface(x, z, y) {
    const g = this.game, P = g.player; if (P?.pos && Math.abs(P.pos.x - x) + Math.abs(P.pos.z - z) < 1.2) return P.surface;
    if (this.ground(x, z, y) > g.hf.at(x, z) + 0.06) return 'stone';
    if (y - lerp(262, 40, g.world.snow || 0) + vnoise(x * 0.09, z * 0.09) * 40 > 20) return 'snow';
    return g.hf.mask(x, z, 0) > 0.4 ? 'mud' : 'grass';
  }

  add(kind, x, z, yaw = 0, side = 1) {
    const col = FOOT[kind]; if (col === undefined) return;
    const y = this.level(x, z), s = this.surface(x, z, y), keeps = KEEPS[s] ?? 0.4; if (!keeps) return;
    const k = SCALE[kind], left = side === 'L' || side === 'l' || side === 'left' || side < 0 || side === 0;
    this.put(x, z, y, yaw, col + (s === 'snow' ? 0 : 1), (left ? -0.32 : 0.32) * k, 0.64 * k, keeps, LIFE.print);
  }
  mark(kind, x, z, r = 0.25) {
    const y = this.level(x, z), s = this.surface(x, z, y); if (s === 'water') return;
    if (kind === 'blood') this.put(x, z, y, Math.random() * 6.283, 8 + (r > 0.3 ? 3 : Math.random() * 3 | 0), r * 2, r * 2, s === 'stone' ? 0.85 : 1, LIFE.blood);
    else {
      const drag = kind === 'drag', soft = s === 'snow' ? 0 : 1, keeps = clamp((KEEPS[s] ?? 0.4) * 1.25);
      // a drag runs along the way it was pulled: the last two drags give it, a lone one lies anyhow
      let yaw = Math.random() * 6.283; if (drag) { const q = this.last ||= { x: 1e9, z: 0 }; if (Math.hypot(x - q.x, z - q.z) < 3) yaw = Math.atan2(q.x - x, q.z - z); q.x = x; q.z = z; }
      this.put(x, z, y, yaw, (drag ? 14 : 12) + soft, r * 2, r * 2 * (drag ? 1.5 : 1), keeps, drag ? LIFE.drag : LIFE.scuff);
    }
  }
  put(x, z, y, yaw, tile, w, len, strength, life) {
    const i = this.next; this.next = (i + 1) % MOST; this.n = Math.min(MOST, this.n + 1);
    const co = Math.cos(yaw), si = Math.sin(yaw), hw = Math.abs(w) / 2, hl = len / 2, mid = this.ground(x, z, y);
    [this.ha, this.hb, this.hc].forEach((row, r) => {
      for (let c = 0; c < 3; c++) {
        const u = (c - 1) * hw, v = (r - 1) * hl, h = this.ground(x + co * u - si * v, z - si * u - co * v, mid);
        row.array[i * 3 + c] = Math.abs(h - mid) > 0.25 ? mid : h; // do not hang down over an edge
      }
      row.needsUpdate = true;
    });
    this.a.array.set([x, z, yaw, tile], i * 4); this.b.array.set([w, len, this.wear.value, life], i * 4); this.k.array[i] = strength;
    this.a.needsUpdate = this.b.needsUpdate = this.k.needsUpdate = true;
    this.geo.instanceCount = this.n; this.mesh.visible = true;
  }
}
