// Everything small that flies: smoke, embers, sparks, powder snow, dust, breath, chips, splinters and drops.
// One pool, one picture, one draw call. A piece is written once when it is born; its whole flight is worked out on the graphics card.
import * as THREE from 'three';
import { G, ATMOS } from '../core/shared.js';

const SIZE = 24; // numbers per piece
// Cells in assets/tex/fx_bits.png, 8 to a row. The upper four rows hold soft puffs two cells wide, the lower four hard little things.
export const BITS = { smoke: [0, 2, 4, 6], powder: [16, 18], breath: [20, 22], clump: [32, 33, 34, 35], chip: [36, 37, 38, 39], splinter: [40, 41, 42, 43, 44, 45], bark: [46, 47], drop: [48, 49, 50, 51, 52, 53], spark: [54], ember: [55], crumb: [56, 57, 58, 59], flake: [60, 61, 62, 63] };

const VERT = /* glsl */`
#include <common>
#include <lights_pars_begin>
${ATMOS}
uniform mat4 uInvView;
attribute vec4 iPos, iVel, iMove, iLook, iTint; // place and birth | speed and life | drag, final speed up, share of the wind, height of the ground | cell, size, final size, turn | colour and opacity
attribute vec4 iMore; // glow, stretch along the flight, open sky 0..1, second on which it lands
uniform vec3 uBlow; uniform float uNow;
varying vec2 vUv; varying vec4 vTint, vAir; varying vec3 vLit; varying float vGlow, vLow;
vec3 lightAt(vec3 v, float open) { // the light of the place, the same for every side of a speck
  vec3 l = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
    l += mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, .7) * open;
  #endif
  #if NUM_DIR_LIGHTS > 0
    l += directionalLights[0].color * .45 * open * sunVis(uCam) * sunIn(uCam);
  #endif
  IncidentLight d;
  #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) { getPointLightInfo(pointLights[i], v, d); l += min(d.color, vec3(9.)) * .8; }
  #endif
  #if NUM_SPOT_LIGHTS > 0
    for (int i = 0; i < NUM_SPOT_LIGHTS; i++) { getSpotLightInfo(spotLights[i], v, d); l += min(d.color, vec3(9.)) * .8; }
  #endif
  return l * RECIPROCAL_PI;
}
void main() {
  float age = uNow - iPos.w, life = iVel.w, q = age / life; vGlow = iMore.x;
  if (age < 0. || q >= 1.) { gl_Position = vec4(2., 2., 2., 1.); vUv = vec2(0.); vTint = vAir = vec4(0.); vLit = vec3(0.); vLow = 1.; return; }
  // drag towards the final speed: exact for any moment, so nothing has to be stepped
  float t = min(age, iMore.w), k = iMove.x, e = exp(-k * t); vec3 end = vec3(uBlow.x * iMove.z, iMove.y, uBlow.z * iMove.z), p = iPos.xyz + end * t + (iVel.xyz - end) * (1. - e) / k, v = end + (iVel.xyz - end) * e;
  float soft = iLook.x < 31.5 ? 1. : 0., sw = iPos.w * 7.13 + iPos.x * 3.1; p += soft * vec3(sin(age * 1.3 + sw), 0., cos(age * 1.05 + sw * 1.7)) * min(age, 5.) * .055 * (1. + iLook.z);
  float size = mix(iLook.y, iLook.z, 1. - (1. - q) * (1. - q)), turn = iLook.w * (iMore.w > age ? 1. + age * 6. * (1. - soft) + age * .16 * soft : 1. + iMore.w * 6.);
  vec2 c = position.xy; vec4 mv = viewMatrix * vec4(p, 1.); vec2 ax = vec2(cos(turn), sin(turn)); float along = 1.;
  if (iMore.y > 0.) { vec2 w = (viewMatrix * vec4(v, 0.)).xy; float l = length(w); ax = l > .001 ? w / l : ax; along = 1. + iMore.y * l; }
  mv.xy += (ax * c.x * along + vec2(-ax.y, ax.x) * c.y) * size; vec3 w = (uInvView * mv).xyz; gl_Position = projectionMatrix * mv;
  vec2 cell = vec2(mod(iLook.x, 8.), floor(iLook.x / 8.)); float span = cell.y < 4. ? 2. : 1.; vUv = vec2((cell.x + (c.x + .5) * span) / 8., 1. - (cell.y + (.5 - c.y) * span) / 8.);
  float fade = soft > .5 ? smoothstep(0., .14, q) * pow(1. - q, 1.35) : 1. - smoothstep(.8, 1., q); fade *= soft > .5 ? smoothstep(.25, 1.1, -mv.z) : 1.; // nothing soft may slap into the lens
  vTint = vec4(iTint.rgb * mix(vec3(1.), vec3(.85, .3, .1), vGlow * q * q), iTint.a * fade); // what glows cools down to red
  vLit = lightAt(mv.xyz, iMore.z); vAir = airTo(w); vLow = soft > .5 ? (w.y - iMove.w) / (size * .3) + .15 : 1.;
}`;
const FRAG = /* glsl */`
uniform sampler2D tBits; varying vec2 vUv; varying vec4 vTint, vAir; varying vec3 vLit; varying float vGlow, vLow;
void main() {
  vec4 t = texture2D(tBits, vUv); float a = t.a * vTint.a * clamp(vLow, 0., 1.); if (a < .004) discard; vec3 c = t.rgb * vTint.rgb;
  gl_FragColor = vec4(mix((c * vLit * vAir.a + vAir.rgb) * a, c * a * 7. * vAir.a, vGlow), a * (1. - vGlow));
}`;

export class Particles {
  constructor(game, count = 720) {
    this.game = game; this.n = count; this.next = 0; this.data = new Float32Array(count * SIZE); this.low = 1e9; this.high = -1; this.last = 0;
    const geo = this.geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, SIZE); this.buffer.setUsage(THREE.DynamicDrawUsage); ['iPos', 'iVel', 'iMove', 'iLook', 'iTint', 'iMore'].forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4))); geo.instanceCount = count;
    this.now = { value: 0 }; this.blow = { value: new THREE.Vector3() }; for (let i = 0; i < count; i++) this.data[i * SIZE + 3] = -1e6;
    const uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...G, uNow: this.now, uBlow: this.blow, tBits: { value: game.assets.tex('fx_bits.png', { clamp: true }) } };
    const mat = new THREE.ShaderMaterial({ uniforms, lights: true, fog: false, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 61; game.scene.add(this.mesh);
  }

  // One piece. Everything that flies goes through here; the arguments are numbers so that nothing is thrown away.
  add(tile, x, y, z, vx, vy, vz, life, drag, rise, wind, ground, size, grown, r, g, b, a, glow = 0, stretch = 0, open = 1, lands = 1e6) {
    const o = this.next * SIZE, d = this.data, t = this.now.value;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = t; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life; d[o + 8] = drag; d[o + 9] = rise; d[o + 10] = wind; d[o + 11] = ground;
    d[o + 12] = tile; d[o + 13] = size; d[o + 14] = grown; d[o + 15] = Math.random() * 6.283; d[o + 16] = r; d[o + 17] = g; d[o + 18] = b; d[o + 19] = a; d[o + 20] = glow; d[o + 21] = stretch; d[o + 22] = open; d[o + 23] = lands;
    this.low = Math.min(this.low, this.next); this.high = Math.max(this.high, this.next); this.next = (this.next + 1) % this.n; this.last = Math.max(this.last, t + life);
  }
  // second on which a heavy piece reaches the ground
  static landing(y, vy, drag, rise, ground) {
    const h = (t) => y + rise * t + (vy - rise) * (1 - Math.exp(-drag * t)) / drag - ground; if (h(0) <= 0) return 0; let a = 0, b = 0.05; while (h(b) > 0 && b < 6) { a = b; b *= 1.5; } for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (h(m) > 0) a = m; else b = m; } return b;
  }

  update(dt, wind) { // while the world moves
    this.now.value += dt; const s = 0.35 + wind.k * 6; this.blow.value.set(wind.x * s, 0, wind.z * s); this.mesh.visible = this.now.value < this.last;
    if (this.high < 0) return; const b = this.buffer; b.clearUpdateRanges(); b.addUpdateRange(this.low * SIZE, (this.high - this.low + 1) * SIZE); b.needsUpdate = true; this.low = 1e9; this.high = -1;
  }
  clear() { for (let i = 0; i < this.n; i++) this.data[i * SIZE + 3] = -1e6; this.low = 0; this.high = this.n - 1; this.last = 0; }
}
