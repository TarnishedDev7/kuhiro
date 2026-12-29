// Sun, moon, sky dome and the colour of the light at any time of day, at 28 degrees north: above the fog and inside it.
import * as THREE from 'three';
import { G, ATMOS } from '../core/shared.js';
import { clamp, lerp, smooth } from '../core/util.js';

const lin = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
// Keyed on the height of the sun (sine of its altitude). zen hor glow: the open sky. sun: direct light. sky gnd: soft light from above and below.
// fog: the inside of the fog, fsun: its brighter side. lit dim: the sea of cloud in sun and in shade.
const KEYS = [
  { s: -0.30, zen: lin(0x0a1124, 0.50), hor: lin(0x1b2840, 0.50), glow: lin(0x5f7cb0, 0.10), sun: lin(0x9ab4dc, 0.46), sky: lin(0x34476a, 0.90), gnd: lin(0x1c2434, 0.9), fog: lin(0x1d2531, 1.0), fsun: lin(0x2a3648, 0.16), lit: lin(0x6f83a6, 0.62), dim: lin(0x161f31, 1.0) },
  { s: -0.13, zen: lin(0x121b36, 0.70), hor: lin(0x343a52, 0.75), glow: lin(0x7a5a5e, 0.25), sun: lin(0x9ab4dc, 0.25), sky: lin(0x3d4c70, 0.80), gnd: lin(0x272b38, 0.7), fog: lin(0x272d38, 1.0), fsun: lin(0x4a4040, 0.12), lit: lin(0x59627e, 0.80), dim: lin(0x28304a, 1.0) },
  { s: -0.03, zen: lin(0x2b426f, 0.72), hor: lin(0xc48f78, 0.62), glow: lin(0xe8804e, 0.62), sun: lin(0xff7f48, 0.20), sky: lin(0x71809e, 0.95), gnd: lin(0x57525c, 0.8), fog: lin(0x4b4d54, 1.0), fsun: lin(0x8a604c, 0.20), lit: lin(0xb48a84, 0.85), dim: lin(0x4c5672, 1.0) },
  { s: 0.05, zen: lin(0x3d608f, 0.74), hor: lin(0xe0b48e, 0.82), glow: lin(0xf09a5c, 0.95), sun: lin(0xff9a58, 3.2), sky: lin(0x8c9cba, 1.15), gnd: lin(0x857a78, 0.9), fog: lin(0x7a7c7e, 1.0), fsun: lin(0xc09468, 0.22), lit: lin(0xffc098, 1.60), dim: lin(0x7482a0, 1.0) },
  { s: 0.18, zen: lin(0x416a9c, 0.78), hor: lin(0xdccab4, 0.88), glow: lin(0xf4c898, 0.60), sun: lin(0xffcb98, 4.2), sky: lin(0x98aeca, 1.30), gnd: lin(0x9a948c, 0.95), fog: lin(0x959a99, 1.0), fsun: lin(0xcab496, 0.20), lit: lin(0xffe0c0, 1.62), dim: lin(0x8c9bb6, 1.0) },
  { s: 0.42, zen: lin(0x3c6a9e, 0.76), hor: lin(0xb9c8d2, 0.90), glow: lin(0xf6ecdc, 0.34), sun: lin(0xffeeda, 4.8), sky: lin(0x9fb6d0, 1.40), gnd: lin(0xa4a39e, 1.0), fog: lin(0xa3a9a5, 1.0), fsun: lin(0xd2cab6, 0.14), lit: lin(0xfff3e6, 1.50), dim: lin(0x9fadc2, 1.0) },
  { s: 1.00, zen: lin(0x35649a, 0.70), hor: lin(0xb4c6d2, 0.92), glow: lin(0xffffff, 0.26), sun: lin(0xfff8ee, 5.0), sky: lin(0x9fb8d2, 1.45), gnd: lin(0xa8a8a4, 1.0), fog: lin(0xa8ada9, 1.0), fsun: lin(0xd6d4c8, 0.10), lit: lin(0xfffaf2, 1.45), dim: lin(0xaab6c6, 1.0) },
];
const FIELDS = ['zen', 'hor', 'glow', 'sun', 'sky', 'gnd', 'fog', 'fsun', 'lit', 'dim'];
const PHI = 27.9 * Math.PI / 180, DEC = 11.5 * Math.PI / 180; // latitude, late April sun

export function sunDirection(hour, out) {
  const h = (hour - 12) / 12 * Math.PI;
  const up = Math.sin(PHI) * Math.sin(DEC) + Math.cos(PHI) * Math.cos(DEC) * Math.cos(h);
  return out.set(-Math.cos(DEC) * Math.sin(h), up, -(Math.cos(PHI) * Math.sin(DEC) - Math.sin(PHI) * Math.cos(DEC) * Math.cos(h)));
}

export class Sky {
  constructor(scene, shadowSize = 2048) {
    this.c = Object.fromEntries(FIELDS.map((f) => [f, new THREE.Color()])); this.t1 = new THREE.Color(); this.t2 = new THREE.Color();
    this.sun = new THREE.Vector3(); this.moon = new THREE.Vector3(); this.light = new THREE.Vector3(0, 1, 0); this.right = new THREE.Vector3(); this.up = new THREE.Vector3(); this.tick = 0;
    this.dir = new THREE.DirectionalLight(0xffffff, 1); this.dir.castShadow = true; this.dir.layers.enableAll();
    this.setShadow(shadowSize);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1); this.hemi.layers.enableAll();
    scene.add(this.dir, this.dir.target, this.hemi);
    scene.fog = new THREE.Fog(0xffffff, 1, 2); // only switches on the shared fog code

    this.u = { ...G, uSunD: { value: this.sun }, uMoonD: { value: this.moon }, uNight: { value: 0 }, uCloud: { value: 0.35 }, uDiscs: { value: 1 }, uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; gl_Position.z *= .999999; }',
      fragmentShader: /* glsl */`
        varying vec3 vD; uniform vec3 uSunD, uMoonD, uCloudLit, uCloudDark; uniform float uNight, uCloud, uDiscs; ${ATMOS}
        float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float cl(vec2 p) { return texture2D(tFog, p).r * .52 + texture2D(tFog, p.yx * 2.3 + .3).r * .28 + texture2D(tFog, p * 5.7 + .7).r * .20; }
        void main() {
          vec3 d = normalize(vD); vec4 air = airTo(uCam + d * 15000.);
          if (air.a < .0035) { gl_FragColor = vec4(air.rgb, 1.); return; }
          vec3 col = skyBase(d);
          if (uNight > .01 && d.y > -.05) {
            vec3 q = d * 170., c = floor(q); float r = h31(c); vec3 o = vec3(h31(c + 7.), h31(c + 13.), h31(c + 29.)) * .6 + .2;
            float s = smoothstep(.30, .0, length(q - c - o)) * step(.93, r) * (.25 + 2.4 * pow(h31(c + 3.), 6.)) * (.75 + .25 * sin(uTime * 3. + r * 900.));
            vec3 band = normalize(vec3(.55, .32, .77)); float mw = exp(-pow(dot(d, band) * 3.4, 2.)) * (.35 + .9 * texture2D(tNoise, d.xz * .7 + d.y * .4).r * texture2D(tNoise, d.xy * 1.7).r);
            col += (vec3(.85, .92, 1.) * s * .9 + vec3(.15, .17, .25) * mw * .30) * uNight * smoothstep(-.02, .25, d.y);
          }
          float sd = dot(d, uSunD); col += uSunCol * smoothstep(.99990, .99996, sd) * 9. * uDiscs * step(0., uSunD.y + .03);
          float md = dot(d, uMoonD); vec3 mt = normalize(cross(uMoonD, vec3(0., 1., 0.))), mb = cross(mt, uMoonD);
          float disc = smoothstep(.99982, .99988, md); col = mix(col, vec3(.86, .90, .95) * (.7 + .8 * texture2D(tNoise, vec2(dot(d, mt), dot(d, mb)) * 8.).r), disc * uNight * uDiscs); col += vec3(.5, .6, .8) * (pow(max(md, 0.), 700.) * .20 + pow(max(md, 0.), 40.) * .02) * uNight;
          if (d.y > .0) { // thin high cloud
            vec2 p = d.xz / (d.y + .20) * .085 + uTime * .00035 * uWind.xz * (1. + uWind.y * 2.); p = vec2(p.x * .9 + p.y * .5, p.y * 1.3 - p.x * .6) + .22 * (texture2D(tFog, p * .45).ra - .5);
            float n = cl(p), cov = mix(.80, .30, uCloud), a = smoothstep(cov, cov + .42, n), l = clamp((n - cl(p + uSunDir.xz * .012)) * 4. + .55, 0., 1.);
            vec3 cc = mix(uCloudDark, uCloudLit, l) + uGlow * .8 * pow(max(dot(d, uSunDir), 0.), 9.);
            float wisp = smoothstep(.40, .95, texture2D(tFog, p * vec2(.6, 1.5) + .4).r * .6 + texture2D(tFog, p * vec2(1.7, 3.6)).r * .4) * .32 * (1. - uCloud);
            col = mix(col, cc, max(a * .75, wisp) * smoothstep(.02, .26, d.y));
          }
          gl_FragColor = vec4(col * air.a + air.rgb, 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 50;
    scene.add(this.mesh);
  }
  setShadow(size) {
    const s = this.dir.shadow, c = s.camera; s.mapSize.set(size, size); c.near = 1; c.far = 420; this.setSpan(70);
    s.bias = -0.0006; s.normalBias = 0.07; s.radius = 2.4; s.autoUpdate = false; s.needsUpdate = true; if (s.map) { s.map.dispose(); s.map = null; }
  }

  setSpan(m) { if (this.span === m) return; const c = this.dir.shadow.camera; this.span = m; c.left = c.bottom = -m; c.right = c.top = m; c.updateProjectionMatrix(); } // half the width of the shadowed square

  // storm and cloud: 0..1. above: 0 inside the fog, 1 over it. depth: metres of fog overhead. indoors: 0..1
  update(hour, storm, cloud, focus, above = 1, depth = 0, indoors = 0) {
    sunDirection(hour, this.sun); sunDirection((hour + 12.6) % 24, this.moon); this.moon.y += 0.12; this.moon.normalize();
    const sy = this.sun.y; this.day = smooth(-0.10, 0.12, sy);
    let i = 0; while (i < KEYS.length - 2 && sy > KEYS[i + 1].s) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = clamp((sy - a.s) / (b.s - a.s)), c = this.c;
    for (const f of FIELDS) c[f].copy(a[f]).lerp(b[f], t);
    // storm greys everything out
    const g = lerp(0.03, 0.50, smooth(-0.12, 0.35, sy)), grey = this.t1.setRGB(g * 0.95, g, g * 1.03);
    c.zen.lerp(grey, storm * 0.92); c.hor.lerp(grey, storm * 0.92); c.glow.multiplyScalar(1 - storm * 0.93); c.fsun.multiplyScalar(1 - storm * 0.8);
    c.sun.multiplyScalar((1 - storm * 0.9) * (1 - cloud * 0.25)); c.lit.lerp(c.dim, storm * 0.8);
    c.sky.lerp(this.t2.copy(grey).multiplyScalar(2.3), storm * 0.9); c.gnd.lerp(this.t2.copy(grey).multiplyScalar(1.6), storm * 0.8);
    // near the top of the fog the light comes through
    const near = Math.exp(-Math.max(depth, 0) / 13) * (1 - above); c.fog.lerp(this.t2.copy(c.lit).lerp(c.dim, 0.45), near * 0.8); c.fsun.multiplyScalar(1 + near * 2.5);

    const useSun = sy > -0.045; this.light.copy(useSun ? this.sun : this.moon); this.light.y = Math.max(this.light.y, 0.012); this.light.normalize();
    const v = (u, col) => u.value.set(col.r, col.g, col.b);
    const fade = useSun ? 1 : smooth(0.0, 0.2, this.moon.y); c.sun.multiplyScalar(fade);
    v(G.uZenith, c.zen); v(G.uHorizon, c.hor); v(G.uGlow, c.glow); v(G.uSunCol, c.sun); v(G.uFogCol, c.fog); v(G.uFogSun, c.fsun); v(G.uSeaLit, c.lit); v(G.uSeaDim, c.dim); G.uSunDir.value.copy(this.light);
    this.dir.color.copy(c.sun); this.dir.intensity = 1;
    // inside the fog the light comes from everywhere, mostly from above, and has the colour of the fog
    const amb = lerp(8.5, 3.5, this.day); this.hemi.color.copy(c.fog).multiplyScalar(amb).lerp(c.sky, above); this.hemi.groundColor.copy(c.fog).multiplyScalar(amb * 0.4).lerp(c.gnd, above); this.hemi.intensity = 1 - 0.42 * indoors;
    this.u.uNight.value = (1 - smooth(-0.2, -0.02, sy)) * (1 - storm); this.u.uCloud.value = clamp(cloud + storm * 0.6); this.u.uDiscs.value = 1 - storm;
    this.u.uCloudLit.value.copy(c.hor).multiplyScalar(0.62).add(this.t2.copy(c.sun).multiplyScalar(0.13)); this.u.uCloudDark.value.copy(c.zen).lerp(c.hor, 0.6).multiplyScalar(0.80);

    // Deep in the fog a small square is enough, every second frame, and at night the fog lets no shadow through at all.
    const s = this.dir.shadow; s.intensity = Math.max(above, this.day); if (s.intensity < 0.02) return; this.setSpan(above > 0 ? 70 : 42); if (this.tick++ & 1) return; s.needsUpdate = true;
    // shadow camera follows the focus in whole texel steps, so shadows do not crawl
    const d = this.dir, px = (this.span * 2) / d.shadow.mapSize.x, L = this.light, right = this.right.set(L.z, 0, -L.x).normalize(), up = this.up.crossVectors(L, right);
    const x = Math.round(focus.dot(right) / px) * px, y = Math.round(focus.dot(up) / px) * px, z = focus.dot(L);
    d.target.position.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(L, z); d.position.copy(d.target.position).addScaledVector(L, 230);
    d.target.updateMatrixWorld(); d.updateMatrixWorld();
  }
}
