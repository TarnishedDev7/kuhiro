// Draws the landscape: nested grids round the camera for the village and its slopes, a fixed mesh for the mountains beyond, painted with photographs of real ground.
import * as THREE from 'three';
import { G, soft, pass, runPass } from '../core/shared.js';
import { heightGLSL } from './heightfield.js';
import { holeOf, unfold } from './ranges.js';
import { tileNoise, clamp } from '../core/util.js';

// Ground photos (assets/tex/ground_*.jpg), the colour each one is brought to, the width of one picture in metres, and how much of its own colour it keeps.
const LAYERS = [
  ['earth', [108, 98, 86], 2.7, 0.7], ['trail', [124, 117, 107], 2.4, 0.7], ['gravel', [107, 102, 95], 2.2, 0.6], ['grass', [112, 106, 91], 2.5, 0.6], ['field', [86, 77, 66], 2.6, 0.8],
  ['heath', [78, 74, 61], 2.3, 0.5], ['rock', [103, 98, 94], 6, 0.8], ['snow', [216, 221, 228], 5, 0.5], ['paving', [104, 100, 94], 2.8, 0.8],
];
const PX = 512, SECTORS = 16, TAU = Math.PI * 2;
// Half width of each nested grid in cells. The cells double in size from grid to grid, starting at half a metre.
const RINGS = { low: [40, 48, 48, 48, 48, 48], medium: [56, 64, 64, 72, 96], high: [64, 64, 72, 88, 96] };

function noiseTextures() {
  const n = 512, a = tileNoise(n, 5, 6, 3), b = tileNoise(n, 6, 6, 41, true), c = tileNoise(n, 64, 3, 77), d = tileNoise(n, 18, 3, 91, true);
  const pix = new Uint8Array(n * n * 4), nor = new Uint8Array(n * n * 4), u8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const rock = b.map((v, i) => v * 0.8 + d[i] * 0.25 + c[i] * 0.16), soft = a.map((v, i) => v * 0.8 + c[i] * 0.07);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, r = j * n + ((i + 1) % n), l = j * n + ((i + n - 1) % n), t = ((j + 1) % n) * n + i, q = ((j + n - 1) % n) * n + i;
    pix.set([u8(0.5 + a[k] * 1.05), u8(0.5 + rock[k] * 0.62), u8(0.5 + c[k] * 0.8), u8(0.5 + d[k] * 0.6)], k * 4);
    nor.set([u8(0.5 - (rock[r] - rock[l]) * 2.1), u8(0.5 - (rock[t] - rock[q]) * 2.1), u8(0.5 - (soft[r] - soft[l]) * 5), u8(0.5 - (soft[t] - soft[q]) * 5)], k * 4);
  }
  const tex = (p) => { const t = new THREE.DataTexture(p, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
  return [tex(pix), tex(nor)];
}

// The grids are cut into wedges like a cake, near rings first, so that only what the camera looks at (and the fog lets through) is drawn.
function cake(half) {
  const pos = [], parts = Array.from({ length: SECTORS + 1 }, () => []), ends = parts.map(() => []);
  half.forEach((h, L) => {
    const w = h * 2 + 1, map = new Int32Array(w * w).fill(-1), in0 = L ? half[L - 1] / 2 : 0, hole = (i, j) => L > 0 && i >= -in0 + 1 && i < in0 && j >= -in0 + 1 && j < in0;
    const vert = (i, j) => { const k = (j + h) * w + i + h; if (map[k] < 0) { map[k] = pos.length / 3; pos.push(i, L, j); } return map[k]; };
    for (let j = -h; j < h; j++) for (let i = -h; i < h; i++) {
      if (hole(i, j)) continue; const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1), x = i + 0.5, z = j + 0.5;
      const s = L === 0 && Math.abs(x) < 7 && Math.abs(z) < 7 ? SECTORS : Math.floor((Math.atan2(x, z) / TAU + 1) * SECTORS) % SECTORS; parts[s].push(a, c, d, a, d, b);
    }
    parts.forEach((p, s) => ends[s].push(p.length));
  });
  return wedges(new Float32Array(pos), parts).map((g, s) => { g.userData.ends = ends[s]; return g; });
}
function wedges(pos, parts) { const position = new THREE.BufferAttribute(pos, 3); return parts.map((idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', position); g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1)); return g; }); }

export class Terrain {
  constructor(renderer, hf, quality, assets) {
    this.renderer = renderer; this.hf = hf;
    const glsl = heightGLSL(hf), [tNoise, tNorm] = noiseTextures();
    G.tNoise.value = tNoise; G.uMap.value = hf.size; this.tNorm = tNorm;

    // slope + sky visibility + hollows, filtered for smooth shading at any distance: the big map, the backdrop and the village
    const rt = (n) => new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy: 8 });
    this.macro = rt(hf.n); this.farMacro = rt(512); this.near = rt(hf.pn);
    const slopePass = pass(/* glsl */`
      uniform highp sampler2D uT; uniform sampler2D uMask; uniform float n, cell, kind; uniform vec3 uAt;
      float h(ivec2 p) { return texelFetch(uT, clamp(p, ivec2(0), ivec2(int(n) - 1)), 0).r; }
      varying vec2 vUv;
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy); float c = h(p);
        float a = h(p + ivec2(-1,-1)), b = h(p + ivec2(0,-1)), d = h(p + ivec2(1,-1)), e = h(p + ivec2(-1,0)), f = h(p + ivec2(1,0)), g = h(p + ivec2(-1,1)), i = h(p + ivec2(0,1)), j = h(p + ivec2(1,1));
        float dx = (d + 2.*f + j - a - 2.*e - g) / (8. * cell), dz = (g + 2.*i + j - a - 2.*b - d) / (8. * cell), sky = .85;
        int w = int(round(6.6 / min(cell, 2.2))); float lap = (h(p + ivec2(w,0)) + h(p - ivec2(w,0)) + h(p + ivec2(0,w)) + h(p - ivec2(0,w)) - 4. * c) / (3. * float(w) * cell);
        if (kind > 1.5) { // corners between walls, steps and ground are darker
          float o = 0.; for (int q = 0; q < 14; q++) { float w = float(q) * .4488, t = 0.; vec2 v = vec2(cos(w), sin(w)); for (float r = 1.4; r < 15.; r *= 1.55) t = max(t, (h(p + ivec2(round(v * r))) - c) / (r * cell)); o += 1. - t / sqrt(1. + t * t); }
          sky = o / 14. * (.35 + .65 * texture2D(uMask, (uAt.xy + (vec2(p) * cell)) / uAt.z + .5).b);
        } else if (kind > .5) sky = texture2D(uMask, vUv).b;
        gl_FragColor = vec4(dx, dz, sky, clamp(lap, -4., 4.));
      }`, { uT: { value: hf.tex }, uMask: hf.uniforms.uMask, n: { value: hf.n }, cell: { value: hf.cell }, kind: { value: 1 }, uAt: { value: new THREE.Vector3(hf.px, hf.pz, hf.size) } });
    const slopes = (T, n, cell, kind, target) => { const u = slopePass.uniforms; u.uT.value = T; u.n.value = n; u.cell.value = cell; u.kind.value = kind; runPass(renderer, slopePass, target); };
    slopes(hf.tex, hf.n, hf.cell, 1, this.macro); slopes(hf.farTex, 512, hf.world.farSize / 512, 0, this.farMacro); slopes(hf.patchTex, hf.pn, hf.ps, 2, this.near); slopePass.dispose();

    // shadows cast by the mountains themselves, refreshed a strip at a time
    this.sunRT = new THREE.WebGLRenderTarget(1024, 1024, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    G.uSunMap.value = this.sunRT.texture;
    this.sunPass = pass(/* glsl */`
      ${glsl} uniform vec3 uL; varying vec2 vUv;
      void main() {
        vec2 p = (vUv - .5) * MAPS; float h = coarseH(p) + 1.2, l = max(length(uL.xz), .02), tn = max(uL.y, .002) / l, lit = 1., t = 6.; vec2 d = uL.xz / l;
        for (int i = 0; i < 72; i++) { float y = h + t * tn; if (y > 1010.) break; lit = min(lit, .5 + (y - coarseH(p + d * t)) / (t * .045 + 1.)); if (lit <= 0.) break; t *= 1.078; t += 2.; }
        gl_FragColor = vec4(vec3(smoothstep(0., 1., clamp(lit, 0., 1.))), 1.);
      }`.replace('MAPS', hf.size.toFixed(1)), { ...hf.uniforms, uL: { value: new THREE.Vector3(0, 1, 0) } });
    this.strip = 0; this.tickN = 0;

    this.photos = new THREE.DataArrayTexture(new Uint8Array(LAYERS.length * 4).fill(128), 1, 1, LAYERS.length); this.photos.needsUpdate = true;
    this.u = { tGround: { value: this.photos }, uTint: { value: LAYERS.map(([, c]) => new THREE.Vector3(...c.map((v) => (v / 255) ** 2.2))) }, uHalf: { value: new Float32Array(8) }, uMid: { value: new THREE.Vector2() } };
    if (assets) assets.waiting.push(this.loadPhotos(assets));

    this.mesh = new THREE.Group(); this.mesh.name = 'terrain'; this.mesh.matrixAutoUpdate = false; this.rings = []; this.hole = holeOf(hf);
    const far = unfold(hf, hf.ranges, SECTORS); for (let i = 1; i < far.pos.length; i += 3) far.pos[i] += 2000; // the mark by which the shader knows the fixed mesh
    this.ranges = wedges(far.pos, far.parts).map((g, s) => this.part(g, s)); this.setQuality(quality, glsl);
  }

  // All photos go into one layered texture. Alpha holds how high a point stands, taken from its brightness, so that stones stay on top where two grounds meet.
  async loadPhotos(assets) {
    const n = LAYERS.length, data = new Uint8Array(PX * PX * 4 * n), cv = document.createElement('canvas'); cv.width = cv.height = PX; const c = cv.getContext('2d', { willReadFrequently: true });
    await Promise.all(LAYERS.map(async ([name, colour, , keep], k) => {
      const url = `assets/tex/ground_${name}.jpg`; let img; try { img = await assets.images.loadAsync(url); } catch { assets.missing.push(url); console.error('missing texture ' + url); return; }
      c.drawImage(img, 0, 0, PX, PX); const d = c.getImageData(0, 0, PX, PX).data, m = [0, 0, 0], N = PX * PX; let s = 0, s2 = 0;
      for (let i = 0; i < N * 4; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; s += l; s2 += l * l; } const mean = s / N, dev = Math.sqrt(s2 / N - mean * mean), low = name === 'snow' ? mean * 0.94 : 0;
      for (let i = 0; i < N * 4; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; for (let q = 0; q < 3; q++) { d[i + q] = l < low ? low : l + (d[i + q] - l) * keep; m[q] += (d[i + q] / 255) ** 2.2; } d[i + 3] = clamp(0.5 + (l - mean) / dev * 0.19) * 255; }
      data.set(d, k * PX * PX * 4); this.u.uTint.value[k].set(...colour.map((v, q) => (v / 255) ** 2.2 / (m[q] / N)));
    }));
    const t = new THREE.DataArrayTexture(data, PX, PX, n); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 6; t.needsUpdate = true;
    this.photos.dispose(); this.photos = this.u.tGround.value = t;
  }

  setQuality(q, glsl = heightGLSL(this.hf)) {
    const half = RINGS[q] || RINGS.medium; if (this.quality === q) return; this.quality = q; this.half = half; half.forEach((h, i) => { this.u.uHalf.value[i] = h; });
    this.extent = half.at(-1) * 0.5 * 2 ** (half.length - 1);
    for (const m of this.rings) { m.geometry.dispose(); m.removeFromParent(); } this.material?.dispose(); this.material = this.paint(glsl, q === 'low');
    this.rings = cake(half).map((g, s) => this.part(g, s)); for (const m of this.ranges) m.material = this.material;
  }
  part(g, sector) { const m = new THREE.Mesh(g, this.material); m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.sector = sector; this.mesh.add(m); return m; }

  paint(glsl, low) {
    const { hf } = this, m = soft({ color: 0xffffff }, {
      key: 'terrain' + (low ? 'L' : ''),
      uniforms: { ...hf.uniforms, ...this.u, tMacro: { value: this.macro.texture }, tFarMacro: { value: this.farMacro.texture }, tNear: { value: this.near.texture }, tNorm: { value: this.tNorm }, uLand: { value: hf.landTex } },
      vert: [
        ['#include <common>', `#include <common>\n#include <fog_pars_vertex>\nuniform float uHalf[8]; uniform vec2 uMid;\n${glsl}`],
        ['\n#include <fog_pars_vertex>\n#include <normal_pars_vertex>', '\n#include <normal_pars_vertex>'],
        ['#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0., 1., 0.);'],
        ['#include <begin_vertex>', /* glsl */`
          vec3 transformed = position - vec3(0., 2000., 0.);
          if (position.y < 100.) {
            float gs = .5 * exp2(position.y), gh = uHalf[int(position.y + .5)]; vec2 gc = floor(uMid / (2. * gs)) * 2. * gs, gp = gc + position.xz * gs;
            vec2 gr = abs(gp - uMid) / (gs * gh); float gm = clamp((max(gr.x, gr.y) - .66) / .24, 0., 1.);
            gp = clamp(gp - fract(position.xz * .5) * 2. * gs * gm, HOLE0, HOLE1);
            transformed = vec3(gp.x, groundH(gp, 1. - smoothstep(50., 95., distance(gp, uCam.xz))), gp.y);
          }`.replace('HOLE0', `vec2(${this.hole[0].toFixed(3)}, ${this.hole[1].toFixed(3)})`).replace('HOLE1', `vec2(${this.hole[2].toFixed(3)}, ${this.hole[3].toFixed(3)})`)],
      ],
      fpars: /* glsl */`
        ${low ? '#define LOW' : ''}
        uniform sampler2D tMacro, tFarMacro, tNear, tNorm, uMask, uLand; uniform mediump sampler2DArray tGround; uniform float uFarMap; uniform vec3 uTint[${LAYERS.length}];
        const float SIZE[${LAYERS.length}] = float[${LAYERS.length}](${LAYERS.map(([, , s]) => (1 / s).toFixed(4)).join(', ')});
        vec3 rgb(float r, float g, float b) { return pow(vec3(r, g, b) / 255., vec3(2.2)); }
        vec3 gN, gDx, gDy; float gAO, gDist; vec2 gW; ivec2 gI;
        void put(int i, float w) { if (w > gW.x) { gW = vec2(w, gW.x); gI = ivec2(i, gI.x); } else if (w > gW.y) { gW.y = w; gI.y = i; } }
        // one photo, shifted from patch to patch so that no repeat shows. k is slow noise that decides where the patches lie.
        vec4 shifted(float i, vec2 p, vec2 dx, vec2 dy, float k) {
          float l = k * 11., n = floor(l), f = l - n; vec4 a, b;
          if (f < .66) { a = textureGrad(tGround, vec3(p + sin(vec2(3., 7.) * n) * 3., i), dx, dy); if (f <= .34) return a; }
          b = textureGrad(tGround, vec3(p + sin(vec2(3., 7.) * (n + 1.)) * 3., i), dx, dy); if (f >= .66) return b;
          float t = (f - .34) / .32; return mix(a, b, clamp(t + (b.a - a.a) * 5. * t * (1. - t), 0., 1.));
        }
        // the photo at a size that suits the distance: true to scale near by, larger patterns further off
        vec4 photo(int i, vec2 p, vec2 dx, vec2 dy, float k0, float k1) {
          float l = max(log2(gDist / 22.) / 2.6, 0.), n = floor(l), f = smoothstep(.5, 1., l - n), s = SIZE[i] * exp2(-2.6 * n);
          if (f >= 1.) { n += 1.; s *= .1649; f = 0.; }
          vec4 a = shifted(float(i), p * s, dx * s, dy * s, n < .5 ? k0 : k1); if (f <= 0.) return a; s *= .1649; return mix(a, shifted(float(i), p * s + .3, dx * s, dy * s, k1), f);
        }
        vec4 cliff(vec3 P, vec3 N, float k0, float k1) { // rock is projected from the side it faces
          vec3 w = pow(abs(N) + vec3(0., -.12, 0.), vec3(7.)); w /= w.x + w.y + w.z; vec4 c = vec4(0.); float s = 0.;
          if (w.x > .12) { c += photo(6, P.zy, gDx.zy, gDy.zy, k0, k1) * w.x; s += w.x; } if (w.z > .12) { c += photo(6, P.xy + 3.7, gDx.xy, gDy.xy, k0, k1) * w.z; s += w.z; } if (w.y > .12) { c += photo(6, P.xz + 1.3, gDx.xz, gDy.xz, k0, k1) * w.y; s += w.y; }
          return c / s;
        }
        vec3 surface(vec3 P) {
          gDist = distance(P, uCam); gDx = dFdx(P); gDy = dFdy(P); gN = vec3(0., 1., 0.); gAO = 1.; gW = vec2(0.); gI = ivec2(3);
          vec2 muv = P.xz / uMap + .5;
          float inside = step(max(abs(P.x), abs(P.z)), uMap * .5 - 6.);
          vec4 mac = inside > .5 ? textureGrad(tMacro, muv, gDx.xz / uMap, gDy.xz / uMap) : textureGrad(tFarMacro, P.xz / uFarMap + .5, gDx.xz / uFarMap, gDy.xz / uFarMap), msk = texture2D(uMask, muv) * inside, land = vec4(0.);
          vec2 e = P.xz - PATCH0, e2 = PATCHE - e; float pw = clamp(min(min(e.x, e.y), min(e2.x, e2.y)) * .25, 0., 1.);
          if (pw > 0.) { vec2 q = (e / PATCHS + .5) / PATCHN, dx = gDx.xz / (PATCHS * PATCHN), dy = gDy.xz / (PATCHS * PATCHN); mac = mix(mac, textureGrad(tNear, q, dx, dy), pw); land = textureGrad(uLand, q, dx, dy); }
          vec3 N = normalize(vec3(-mac.x, 1., -mac.y)); vec4 big = texture2D(tNoise, P.xz * .0042 + .1), mid = texture2D(tNoise, P.xz * .027 + .4);
          float steep = 1. - N.y, y = P.y + (big.r - .5) * 60. + (mid.r - .5) * 26., n1 = mid.g - .5, n2 = big.g - .5, near = 1. - smoothstep(20., 60., gDist);

          // which grounds meet here
          float path = mix(msk.r, land.r, pw), paved = land.g * pw, field = land.b * pw, wet = mix(msk.g, land.a, pw), fine = (texture2D(tNoise, P.xz * .19).b - .5) * near;
          float rock = smoothstep(.21, .33, steep + n1 * .16 + n2 * .08), clump = mid.a * .42 + mid.b * .2 + big.b * .38 - .5;
          // bushes stand in clumps, closer in hollows and on the shaded north side. Where sheep and wind leave little, soil and stones show.
          float lush = clamp(mac.w * .35, -.2, .2) - N.z * .4 + (big.r - .5) * .7, bare = smoothstep(.12, .36, (mid.r - .5) * .6 + clump * .7 - lush * .4);
          float stones = max(smoothstep(225., 330., y + clump * 50.), smoothstep(.12, .2, steep + clump * .1) * smoothstep(196., 262., y)) * .9; stones = max(stones, smoothstep(.12, .34, n2 * .7 + clump * .7 + steep * .6 - .08) * .75);
          float heath = smoothstep(-.08, .2, lush + clump * .85 - .05) * (1. - smoothstep(238., 300., y));
          path = smoothstep(.22, .7, path + fine * .5 + (mid.a - .5) * .22 * near); paved = smoothstep(.25, .8, paved + fine * .3); wet = smoothstep(.2, .75, wet + fine * .4);
          float wild = (1. - rock) * (1. - path) * (1. - field) * (1. - wet) * (1. - paved);
          float worn = land.g * pw, dust = path * (1. - smoothstep(.12, .35, worn + step(pw, 0.) * .4 + n1 * .2)); put(3, wild * (1. - heath) * (1. - stones) * (1. - bare * .75)); put(5, wild * heath * (1. - stones)); put(2, max(wild * stones, wet * (1. - path) * (1. - rock * .7))); put(6, rock * (1. - path)); put(4, field * (1. - path) * (1. - rock));
          put(8, path * smoothstep(.45, .75, worn)); put(1, (path - dust) * (1. - smoothstep(.45, .75, worn))); put(0, max(dust, wild * (1. - heath) * (1. - stones) * bare * .8));

          // snow settles in hollows and on gentle faces, wind strips ridges and cliffs. High up ice clings even to steep faces, in flutes, only the very highest summits are blown bare
          bool ew = abs(N.x) > abs(N.z); vec2 wall = ew ? P.zy : P.xy, wdx = ew ? gDx.zy : gDx.xy, wdy = ew ? gDy.zy : gDy.xy, sq = vec2(1., .17);
          vec4 streak = vec4(.5); if (y > 180. || uSnow > .35) streak = textureGrad(tNoise, wall * sq * .031, wdx * sq * .031, wdy * sq * .031);
          float cover = smoothstep(-34., 146., P.y - snowLine() + (big.r - .5) * 95. + n1 * 46. + clump * 40. + mac.w * 90. - N.z * 26.); cover = max(cover, smoothstep(415., 540., P.y));
          float high = smoothstep(400., 510., P.y), bald = smoothstep(720., 860., P.y), beds = (P.y + P.x * .16 - P.z * .1 + big.r * 40.) * .46, calm = 1. - smoothstep(.7, 2.2, (abs(gDx.y) + abs(gDy.y)) * .46);
          float hold = smoothstep(.50, .69, N.y - (streak.g - .5) * .5 - (streak.r - .5) * .22 + high * (.14 - .3 * bald) + mac.w * .16 + sin(beds) * calm * .05 + clump * .3 * (1. - high)), snow = cover * hold;
          snow *= 1. - .62 * path * (1. - uSnow * .6); snow *= 1. - smoothstep(.55, .95, wet); snow *= 1. - .34 * msk.a * step(P.y, 460.) * (1. - uSnow * .8);

          vec3 col = vec3(0.); float hgt = .5, k0 = mid.r, k1 = big.r;
          if (snow < .97) {
            vec4 a = gI.x == 6 ? cliff(P, N, k0, k1) : photo(gI.x, P.xz, gDx.xz, gDy.xz, k0, k1); a.rgb *= uTint[gI.x]; hgt = a.a;
            float lead = gW.x - gW.y; vec3 warm = mix(vec3(.90, .95, .90), vec3(1.10, .98, .88), clamp(big.g * 1.5 - .25 + n1 * .5, 0., 1.)); // every hillside has its own tone
            if (gI.x == 3 || gI.x == 5) a.rgb *= warm;
            bool mild = gI.x != 6 && gI.y != 6 && gI.x + gI.y > 4 && gI.x != 8 && gI.y != 8; float soft = mild ? .42 : .14; // plants fade into each other, stone does not
            if (lead < (mild ? .95 : .55)) { vec4 b = gI.y == 6 ? cliff(P, N, k0, k1) : photo(gI.y, P.xz, gDx.xz, gDy.xz, k0, k1); b.rgb *= uTint[gI.y]; if (gI.y == 3 || gI.y == 5) b.rgb *= warm; float t = smoothstep(-soft, soft, (b.a - a.a) * (mild ? 1.3 : .5) - lead); a = mix(a, b, t); }
            col = a.rgb; if (gI.x == 6) { // layers in the cliffs, and the Yellow Band under the summit of Everest
              float bed = sin(beds + a.a * 2.3) * calm, bed2 = sin((P.y - P.x * .07 + P.z * .12 + mid.r * 14.) * .11 + 1.); col *= .92 + .13 * bed + .12 * bed2; col = mix(col, col * vec3(1.16, .98, .82), smoothstep(.5, .75, big.g) * .7);
              col *= 1. - .28 * high; col = mix(col, rgb(168., 144., 102.) * (.6 + .8 * a.a), smoothstep(862., 874., P.y + a.a * 12.) * (1. - smoothstep(902., 918., P.y + a.a * 12.)) * .8 * inside); }
            col *= mix(1., .82 + .36 * mid.b, .6) * (1. - .42 * wet) * (.88 + .24 * big.b);
          }
          // glacier: grey rubble over blue ice
          float ice = msk.a * smoothstep(.45, .62, mid.r + steep * .9 - .06); col = mix(col, mix(rgb(118., 114., 108.), rgb(88., 85., 83.), hgt) * (.7 + .6 * mid.b), msk.a * .8); col = mix(col, mix(rgb(112., 156., 178.), rgb(200., 220., 230.), hgt), ice * .85);
          float lay = smoothstep(.0, .34, snow * 1.3 - .3 - hgt * .34);
          if (lay > 0.) { vec3 s = uTint[7] * .39; if (gDist < 260.) s = mix(photo(7, P.xz, gDx.xz, gDy.xz, k0, k1).rgb * uTint[7], s, smoothstep(160., 260., gDist)); s *= mix(vec3(.93, .97, 1.03), vec3(1.), big.r); s = mix(s, s * vec3(.62, .82, .96), high * smoothstep(.22, .6, -mac.w) * smoothstep(.42, .6, streak.r) * .8); col = mix(col, s, lay); } // blue ice where glaciers break off

          // relief too small for the grid, and shade in the corners
          #ifndef LOW
          float rel = max(max(rock, smoothstep(300., 420., P.y)), lay) * (1. - path); if (rel > .05 && gDist < 2600.) { float f = gDist < 60. ? .13 : gDist < 420. ? .034 : .009; vec4 t = textureGrad(tNorm, wall * f, wdx * f, wdy * f) - .5; vec2 b = mix(t.rg * 1.5, t.ba * .7, lay); N = normalize(N + (ew ? vec3(0., b.y, b.x) : vec3(b.x, b.y, 0.)) * rel); }
          #endif
          if (high * lay > .02) { float f = textureGrad(tNorm, wall * sq * .031, wdx * sq * .031, wdy * sq * .031).r - .5; f *= high * lay * smoothstep(.9, .7, N.y) * 2.; N = normalize(N + (ew ? vec3(0., 0., f) : vec3(f, 0., 0.))); }
          gN = N; gAO = clamp(mac.z * mac.z * 1.2, 0., 1.) * mix(1., .72 + .56 * hgt, near); col *= mix(1., clamp(.45 + mac.z * .75, 0., 1.), pw * near);
          return col;
        }`.replaceAll('PATCH0', `vec2(${hf.px.toFixed(1)}, ${hf.pz.toFixed(1)})`).replaceAll('PATCHE', hf.pe.toFixed(3)).replaceAll('PATCHS', hf.ps.toFixed(3)).replaceAll('PATCHN', hf.pn.toFixed(1)),
      frag: [
        ['#include <map_fragment>', 'diffuseColor.rgb = surface(vW);'],
        ['#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);'],
        ['#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO;'],
      ],
    });
    m.defines = { OPAQUE: '' }; return m; // what the fog hides needs no paint
  }

  // Leaves out the wedges behind the camera and, in fog, everything too far away to be seen.
  cull(cam) {
    const e = this.view ||= new THREE.Euler(0, 0, 0, 'YXZ'), { x, y, z } = cam.position, f = G.uFog.value, [x0, z0, x1, z1] = this.hole, R = this.extent, mid = this.u.uMid.value; e.setFromRotationMatrix(cam.matrixWorld);
    mid.set(clamp(x, x1 - R, x0 + R), clamp(z, z1 - R, z0 + R)); const away = Math.hypot(mid.x - x, mid.y - z) > 0.5; // the grids always reach the fixed mesh, however far the camera goes
    const t = Math.tan(cam.fov * Math.PI / 360), k = Math.cos(e.x) - t * Math.abs(Math.sin(e.x)), open = k < 0.08 ? 9 : Math.atan2(t * cam.aspect, k) + 0.09;
    const reach = (f.y - y) * f.x > 2.7 ? 7.8 / f.x + 6 : 1e9, n = this.half.findIndex((h, L) => h * 0.5 * 2 ** L * 0.92 > reach), rings = n < 0 ? this.half.length : n + 1;
    const seen = (s, wide) => { const d = ((s + 0.5) / SECTORS) * TAU - e.y - Math.PI; return Math.abs(d - Math.round(d / TAU) * TAU) < open + Math.PI / SECTORS + wide; };
    for (const m of this.rings) { const s = m.userData.sector; m.visible = s === SECTORS || away || seen(s, 0); m.geometry.setDrawRange(0, m.geometry.userData.ends[rings - 1]); }
    for (const m of this.ranges) m.visible = reach > 1e8 && (away || seen(m.userData.sector, 0.3));
    this.fogged = reach < 1e8;
  }

  // Called once a frame by the picture. full = redo the whole shadow map now (after a time skip).
  updateSun(dir, full = false) {
    const g = window.game; if (g?.cam) this.cull(g.cam);
    const n = this.quality === 'low' ? 32 : 16, r = this.renderer, t = this.sunRT; this.sunPass.uniforms.uL.value.copy(dir);
    if (full) { t.scissorTest = false; runPass(r, this.sunPass, t); return; }
    if (this.fogged && this.tickN++ % 4) return; // under the fog nobody sees these shadows move
    t.scissorTest = true; t.scissor.set(0, this.strip * 1024 / n, 1024, 1024 / n);
    const ac = r.autoClear; r.autoClear = false; runPass(r, this.sunPass, t); r.autoClear = ac; t.scissorTest = false;
    this.strip = (this.strip + 1) % n;
  }
}
