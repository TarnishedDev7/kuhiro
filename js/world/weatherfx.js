// Falling snow, snow blowing along the ground, thin cloud lying against the peaks and the plume off Everest.
import * as THREE from 'three';
import { G, ATMOS } from '../core/shared.js';
import { heightGLSL } from './heightfield.js';
import { rng } from '../core/util.js';

const inst = (corners, idx, n, r, k = 4) => {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3)); g.setIndex(idx);
  g.setAttribute('iR', new THREE.InstancedBufferAttribute(new Float32Array(n * k).map(() => r()), k)); g.instanceCount = n; return g;
};
const QUAD = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], QI = [0, 1, 2, 0, 2, 3];
const mk = (vertexShader, fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide });

export class WeatherFX {
  constructor(scene, hf, quality) {
    const r = rng(21), n = { low: 900, medium: 2200, high: 3600 }[quality], glsl = heightGLSL(hf), H = hf.uniforms;
    this.fall = { value: 0 }; this.drift = { value: 0 }; this.cloud = { value: 0.4 }; this.off = { value: new THREE.Vector3() }; this.dOff = { value: new THREE.Vector2() }; this.cOff = { value: new THREE.Vector2() };
    this.vel = { value: new THREE.Vector3(0, -1, 0) };
    const add = (geo, mat, order) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = order; scene.add(m); return m; };

    // Snow in a box that travels with the eye. Close flakes hang and sway, none is ever smaller than one line of the picture.
    this.snow = add(inst(QUAD, QI, n, r), mk(/* glsl */`
      attribute vec4 iR; uniform vec3 uCam, uOff, uVel; uniform float uFall, uTime, uPix; uniform vec4 uRoom, uRoomS; varying vec2 vP; varying float vA; varying vec3 vW;
      void main() {
        const vec3 S = vec3(30., 16., 30.); vec3 p = iR.xyz * S + uOff * (.55 + .8 * iR.w); float a = uTime * (.5 + iR.z) + iR.w * 40.; p.xz += vec2(sin(a), cos(a * .83)) * (.25 + .5 * iR.x);
        p = mod(p - uCam + S * .5, S) - S * .5; float d = length(p); vec3 w = p + uCam;
        vec2 q = w.xz - uRoom.xy; q = abs(vec2(q.x * uRoom.z - q.y * uRoom.w, q.x * uRoom.w + q.y * uRoom.z)); float inside = step(.01, uRoomS.w) * step(q.x, uRoomS.x) * step(q.y, uRoomS.y) * step(w.y, uRoomS.z);
        vec4 v = viewMatrix * vec4(w, 1.); vec2 vv = (viewMatrix * vec4(uVel, 0.)).xy; float sp = length(vv); vec2 ax = sp > .01 ? vv / sp : vec2(0., 1.);
        float real = (.010 + .017 * iR.x * iR.x), sz = max(real, d * uPix * .62);
        vA = step(iR.w, uFall) * smoothstep(.35, 1.3, d) * (1. - smoothstep(9., 14.5, d)) * (1. - inside) * min(1., real / sz * 1.5);
        vP = position.xy * 2.; v.xy += (ax * position.x * (1. + sp * .006 / sz) + vec2(-ax.y, ax.x) * position.y) * sz * 2. * (vA > 0. ? 1. : 0.); vW = w; gl_Position = projectionMatrix * v;
      }`, `varying vec2 vP; varying float vA; varying vec3 vW; ${ATMOS} void main() { float a = smoothstep(1., .25, length(vP)) * vA; if (a < .01) discard; vec3 c = mix(uFogCol * 1.55, uHorizon * .7 + uSunCol * .10, uSea.x); gl_FragColor = vec4(aerial(c, vW), a * .8); }`,
      { ...G, uOff: this.off, uVel: this.vel, uFall: this.fall, uPix: { value: 0.002 } }), 60);

    // low streamers of snow racing over the ground
    const strip = [], si = []; for (let i = 0; i <= 5; i++) for (const s of [-0.5, 0.5]) strip.push(i / 5 - 0.5, s, 0); for (let i = 0; i < 5; i++) si.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    this.spin = add(inst(strip, si, { low: 40, medium: 90, high: 150 }[quality], r), mk(/* glsl */`
      attribute vec4 iR; uniform vec3 uCam, uWind; uniform vec2 uDOff; uniform float uDriftK, uTime, uSnow; varying vec2 vP; varying float vA, vR; varying vec3 vW; ${glsl}
      void main() {
        const float S = 110.; vec2 p = iR.xy * S + uDOff * (.7 + .6 * iR.z); p = mod(p - uCam.xz + S * .5, S) - S * .5; float d = length(p); vec2 w = normalize(uWind.xz + 1e-4), c = p + uCam.xz, q = c + w * position.x * (7. + 9. * iR.w) + vec2(-w.y, w.x) * position.y * (1.6 + 2.6 * iR.z);
        float h = groundH(q, 0.); vec3 g = vec3(q.x, h + .22 + .7 * iR.w * (.5 + position.x), q.y); float hh = groundH(c, 0.);
        vA = uDriftK * smoothstep(3., 12., d) * (1. - smoothstep(38., 54., d)) * smoothstep(-10., 90., hh - mix(262., 40., uSnow)) * (.5 + .5 * iR.x); vP = vec2(position.x + .5, position.y + .5); vR = iR.w; vW = g; gl_Position = projectionMatrix * viewMatrix * vec4(g, 1.);
      }`, `varying vec2 vP; varying float vA, vR; varying vec3 vW; ${ATMOS} void main() { float n = texture2D(tFog, vec2(vP.x * .32 - uTime * .22 + vR * 7., vP.y * .55 + vR * 3.)).r * .6 + texture2D(tFog, vec2(vP.x * .9 - uTime * .6, vP.y * 1.9 + vR)).r * .4;
        float a = smoothstep(.40, .78, n) * smoothstep(0., .3, vP.x) * smoothstep(1., .55, vP.x) * smoothstep(0., .35, vP.y) * smoothstep(1., .65, vP.y) * vA; if (a < .004) discard; gl_FragColor = vec4(aerial(uHorizon * .8 + uSunCol * .15 * sunVis(vW), vW), a * .8); }`,
      { ...G, ...H, uDOff: this.dOff, uDriftK: this.drift }), 58);

    // long thin layers of cloud against the flanks, only seen from above the fog
    this.banks = add(inst(QUAD, QI, { low: 10, medium: 18, high: 26 }[quality], r), mk(/* glsl */`
      attribute vec4 iR; uniform vec3 uCam; uniform vec4 uSea, uFog; uniform vec2 uCOff; uniform float uCloudA; varying vec2 vP; varying float vA, vR; varying vec3 vW;
      void main() {
        const float S = 5200.; vec2 p = mod(iR.xy * S + uCOff - uCam.xz + S * .5, S) - S * .5; float d = length(p); vec3 c = vec3(p.x + uCam.x, uFog.y + 26. + 150. * iR.z * iR.z, p.y + uCam.z); vec2 s = normalize(vec2(p.y, -p.x) + 1e-3);
        vW = c + vec3(s.x, 0., s.y) * position.x * (420. + 620. * iR.w) + vec3(0., position.y * (34. + 46. * iR.x), 0.); vA = uSea.x * step(iR.w, uCloudA * 1.2) * smoothstep(420., 900., d) * (1. - smoothstep(2000., 2600., d)); vP = position.xy + .5; vR = iR.x; gl_Position = vA > .01 ? projectionMatrix * viewMatrix * vec4(vW, 1.) : vec4(2., 2., 2., 1.);
      }`, `varying vec2 vP; varying float vA, vR; varying vec3 vW; ${ATMOS} ${glsl} void main() { vec2 q = vP - .5; float n = texture2D(tFog, vP * vec2(.85, .12) + vR * 9. + uTime * .0008).r * .6 + texture2D(tFog, vP * vec2(2.9, .34) + vR * 5. - uTime * .0012).r * .4;
        float e = abs(q.y) * 2. + (n - .5) * .7, a = smoothstep(.95, .1, e) * smoothstep(.5, .05, abs(q.x)) * smoothstep(.30, .62, n); a *= vA * smoothstep(0., 40., vW.y - macroH(vW.xz)); if (a < .006) discard;
        gl_FragColor = vec4(aerial(mix(uSeaDim, uSeaLit, clamp(.55 + q.y * .8 + (n - .5), 0., 1.) * .8), vW), a * .36); }`,
      { ...G, ...H, uCOff: this.cOff, uCloudA: this.cloud }), 54);

    // jet stream plume off the highest summits
    const pk = hf.world.peaks.filter((p) => p.alt > 7800), pg = inst(QUAD, QI, pk.length, r), at = new Float32Array(pk.length * 4); pk.forEach((p, i) => at.set([p.x, p.y, p.z, (p.alt - 7400) / 1450], i * 4)); pg.setAttribute('iP', new THREE.InstancedBufferAttribute(at, 4));
    this.plume = add(pg, mk(/* glsl */`
      attribute vec4 iP; uniform vec3 uCam; varying vec2 vP; varying float vR; varying vec3 vW;
      void main() { vec3 a = normalize(vec3(.94, .05, .33)), o = iP.xyz, to = normalize(uCam - o), up = cross(to, a); up /= max(length(up), .05); if (up.y < 0.) up = -up; float t = position.x + .5; vP = vec2(t, position.y + .5); vR = iP.w; vW = o + a * (t * 470. * iP.w - 6.) + up * (position.y * (16. + 150. * t) * iP.w + 26. * t * iP.w); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
      `varying vec2 vP; varying float vR; varying vec3 vW; ${ATMOS} void main() { float n = texture2D(tFog, vec2(vP.x * .55 - uTime * .035, vP.y * .32 + vR)).r * .6 + texture2D(tFog, vec2(vP.x * 1.7 - uTime * .09, vP.y * .8)).r * .4; float a = smoothstep(.30, .72, n + .14 - vP.x * .22) * smoothstep(0., .05, vP.x) * pow(max(1. - vP.x, 0.), 1.3) * smoothstep(0., .42, vP.y) * smoothstep(1., .55, vP.y); if (a < .005) discard; gl_FragColor = vec4(aerial(uHorizon * .55 + uSunCol * .27, vW), a * .7); }`, { ...G }), 53);
  }
  // wind: {x, z, k}  fall: 0..1  drift: 0..1  pix: size of one picture line at distance 1  above: 0 in the fog .. 1 over it
  update(dt, wind, fall, drift, cloud, pix, above) {
    const s = 0.25 + wind.k * 9, v = this.vel.value.set(wind.x * s, -0.55 - wind.k * 1.6 - fall * 0.35, wind.z * s), o = this.off.value.addScaledVector(v, dt); this.snow.material.uniforms.uPix.value = pix;
    this.dOff.value.x += wind.x * dt * (3 + wind.k * 20); this.dOff.value.y += wind.z * dt * (3 + wind.k * 20); this.cOff.value.x += wind.x * dt * (2 + wind.k * 7); this.cOff.value.y += wind.z * dt * (2 + wind.k * 7);
    if (Math.abs(o.x) > 6000) o.x %= 6000; if (Math.abs(o.y) > 3200) o.y %= 3200; if (Math.abs(o.z) > 6000) o.z %= 6000; // whole boxes, so the jump does not show
    this.fall.value = fall; this.drift.value = drift; this.cloud.value = cloud; this.snow.visible = fall > 0.004; this.spin.visible = drift > 0.02; this.banks.visible = above > 0.01 && cloud > 0.02; this.plume.visible = above > 0.01;
  }
}
