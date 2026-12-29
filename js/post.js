// From the drawn frame to the screen: glow of real lights in the fog, film curve, wounded sight, a breath of the last frame,
// then grain and the crushed, dithered colour of an old frame buffer, and a soft enlargement like on an old television.
import * as THREE from 'three';
import { G, pass, runPass } from './core/shared.js';
import { rng } from './core/util.js';

const T = () => ({ value: null }), V = (x = 0, y = 0) => ({ value: new THREE.Vector2(x, y) }), F = (x = 0) => ({ value: x });
const HDR = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };

function grainTexture(n = 128) { // four independent layers of soft noise, a little coarser than one dot
  const r = rng(77), a = new Float32Array(n * n * 4), p = new Uint8Array(n * n * 4); for (let i = 0; i < a.length; i++) a[i] = r() + r() + r() - 1.5;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const at = (x, y) => a[(((j + y + n) % n) * n + ((i + x + n) % n)) * 4 + c]; p[(j * n + i) * 4 + c] = Math.max(0, Math.min(255, 127.5 + 118 * (at(0, 0) + 0.45 * (at(1, 0) + at(-1, 0) + at(0, 1) + at(0, -1))) / 1.35)); }
  const t = new THREE.DataTexture(p, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}

export class Post {
  constructor(renderer, samples = 4) {
    this.r = renderer; this.samples = samples; this.size = new THREE.Vector2(1, 1); this.flip = 0; this.fresh = true;
    this.small = pass(`uniform sampler2D t; uniform vec2 px; varying vec2 vUv; vec3 s(vec2 o) { return min(max(vec3(0.), texture2D(t, vUv + px * o).rgb), vec3(30.)); }
      void main() { gl_FragColor = vec4((s(vec2(-1., -1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1.))) * .25, 1.); }`, { t: T(), px: V() });
    // blur along px. cut: only what is brighter than anything the sun can light, so snow never glows and lamps do
    this.blur = pass(`uniform sampler2D t; uniform vec2 px; uniform float cut; varying vec2 vUv;
      vec3 s(float o) { vec3 c = texture2D(t, vUv + px * o).rgb; if (cut > 0.) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(cut, cut * 2.4, l); } return c; }
      void main() { gl_FragColor = vec4(s(0.) * .204 + (s(1.41) + s(-1.41)) * .304 * .92 + (s(3.29) + s(-3.29)) * .094 * .92 + (s(5.2) + s(-5.2)) * .016, 1.); }`, { t: T(), px: V(), cut: F() });
    this.u = {
      t: T(), air: T(), glow: T(), soft: T(), last: T(), px: V(), airK: F(1), exposure: F(1), ghost: F(0), night: F(0), lift: { value: new THREE.Vector3(0.035, 0.040, 0.046) }, bright: F(1),
      hurt: F(0), jolt: F(0), beat: F(0), lids: F(0), time: F(0), tFog: G.tFog,
    };
    this.develop = pass(/* glsl */`
      uniform sampler2D t, air, glow, soft, last, tFog; uniform vec2 px; uniform float airK, exposure, ghost, night, bright, hurt, jolt, beat, lids, time; uniform vec3 lift; varying vec2 vUv;
      vec3 light(vec2 uv) { vec3 c = max(vec3(0.), texture2D(t, uv).rgb); if (airK > 0.) { vec4 a = texture2D(air, uv); c = c * (1. - a.a) + a.rgb; } return c; }
      void main() {
        vec2 q = vUv - .5, old = vUv; float r = length(q * vec2(1.22, 1.)) * 1.55; // 0 in the middle, about 1.2 in the corners
        vec3 c = light(vUv); float w = max(hurt, jolt), creep = 0.;
        if (w > .02) { // wounds: the picture comes apart into two, loses its focus from the edges inward, and the last moment hangs on
          creep = r + (texture2D(tFog, q * vec2(.42, .30) + time * vec2(.006, .0035)).r + texture2D(tFog, q * 1.1 - time * .008).r * .5 - .78) * .85; // the dark does not come in as a ring
          float two = (.002 + .010 * w * w) * (.5 + .8 * beat) + jolt * .018; vec2 o = vec2(cos(time * .7), .35 * sin(time * 1.1)) * two;
          vec3 b = light(vUv + o) * .5 + light(vUv - o * .8) * .5; c = mix(c, b, min(.62, w * .9) + jolt * .3);
          float blurred = clamp(smoothstep(1.30 - 1.15 * w, 1.75 - .95 * w, creep) * .95 + jolt * .5 + max(0., w - .6) * .45, 0., .95); c = mix(c, texture2D(soft, vUv + o * .5).rgb, blurred);
          old = .5 + q * (1. - .012 * w * (.4 + beat));
        }
        c += texture2D(glow, vUv).rgb * .55;
        c = 1. - exp(-c * exposure * (1.18 + .5 * w * w)); c = pow(c, vec3(.4545)); // a soft shoulder, as on film
        float l = dot(c, vec3(.299, .587, .114));
        c = mix(c, c * c * (3. - 2. * c), .34); // a little contrast
        c = mix(vec3(dot(c, vec3(.299, .587, .114))), c, mix(.80, .66, night) * (1. - .92 * smoothstep(.0, .9, w))); c = mix(c, c * c * (3. - 2. * c), w * .7);
        c *= mix(mix(vec3(.970, .998, 1.004), vec3(1.008, 1.005, .966), smoothstep(.20, .62, l)), vec3(1.004, 1., .992), smoothstep(.66, .92, l)); // cold in the dark, sickly in the middle, clean in the light
        c = c * (1. - lift) + lift;
        c = pow(max(c, 0.), vec3(1. / bright));
        if (w > .02) {
          c *= 1. - smoothstep(1.32 - .98 * w, 1.80 - .72 * w, creep) * min(1., .62 + w * .42) * (1. - .12 * beat);
          c *= 1. - .16 * w * beat - jolt * .35;
          c *= 1. - .93 * smoothstep(-.12, .22, lids * .95 - .65 + abs(q.y - .03)) * step(.001, lids);
        }
        c *= 1. - .10 * smoothstep(.55, 1.25, r);
        gl_FragColor = vec4(mix(c, texture2D(last, old).rgb, ghost), 1.);
      }`, this.u);
    this.p = { t: T(), grain: { value: grainTexture() }, off: V(), amount: F(1), night: F(0) };
    this.print = pass(/* glsl */`
      uniform sampler2D t, grain; uniform vec2 off; uniform float amount, night;
      void main() {
        vec3 c = texelFetch(t, ivec2(gl_FragCoord.xy), 0).rgb; float l = dot(c, vec3(.299, .587, .114));
        vec4 g = (texture2D(grain, gl_FragCoord.xy / 128. + off) + texture2D(grain, gl_FragCoord.yx / 91. - off.yx) - 1.) * .72; /* two layers, so the repeat never shows */ float k = amount * mix(.10, .026, smoothstep(.04, .60, l)) * mix(1., 1.05, night);
        c += (g.r * .8 + g.gba * .35) * k * (.35 + .65 * smoothstep(.0, .12, l));
        ivec2 b = ivec2(gl_FragCoord.xy) & 3; int x = b.x ^ b.y; float d = float(((x & 1) << 3) | ((b.y & 1) << 2) | (x & 2) | ((b.y & 2) >> 1)) / 16. + .03125; // 4 by 4 pattern of a 16 bit frame buffer
        vec3 n = vec3(56., 64., 56.); c = floor(max(c, 0.) * n + d) / n;
        gl_FragColor = vec4(c, 1.);
      }`, this.p);
    this.s = { t: T(), px: V() };
    this.screen = pass(/* glsl */`
      uniform sampler2D t; uniform vec2 px; varying vec2 vUv; const vec3 W = vec3(.299, .587, .114);
      vec3 s(float x) { return texture2D(t, vUv + vec2(px.x * x, 0.)).rgb; }
      void main() { // brightness stays fairly sharp, colour smears sideways, as through a television cable
        vec3 a = s(-.75), b = s(.75), n = s(0.) * .4 + (a + b) * .3, w = (a + b + s(-2.4) + s(2.4)) * .25; gl_FragColor = vec4(dot(n, W) + mix(n - dot(n, W), w - dot(w, W), .7), 1.);
      }`, this.s);
  }
  setSize(w, h) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (this.size.x === w && this.size.y === h && this.main) return; this.size.set(w, h);
    this.dispose(); const rt = (a, b, o) => new THREE.WebGLRenderTarget(Math.max(2, Math.round(a)), Math.max(2, Math.round(b)), { ...HDR, ...o });
    this.main = rt(w, h, { depthBuffer: true, samples: this.samples, depthTexture: new THREE.DepthTexture(w, h) });
    this.air = rt(w / 4, h / 4); this.q = [rt(w / 4, h / 4), rt(w / 4, h / 4), rt(w / 4, h / 4), rt(w / 4, h / 4)]; this.hist = [rt(w, h), rt(w, h)]; this.out = rt(w, h, { type: THREE.UnsignedByteType });
    this.targets = [this.main, this.air, ...this.q, ...this.hist, this.out]; this.fresh = true; this.u.px.value.set(1 / w, 1 / h); this.s.px.value.set(1 / w, 1 / h);
  }
  dispose() { this.targets?.forEach((t) => { t.depthTexture?.dispose(); t.dispose(); }); }
  // main (and air, if used) are drawn. Everything else happens here.
  finish(target = null) {
    const r = this.r, u = this.u, b = this.blur.uniforms, [small, tmp, glow, soft] = this.q, ac = r.autoClear; r.autoClear = false;
    const smear = (src, out, cut, k) => { b.t.value = src.texture; b.cut.value = cut; b.px.value.set(k / small.width, 0); runPass(r, this.blur, tmp); b.t.value = tmp.texture; b.cut.value = 0; b.px.value.set(0, k / small.height); runPass(r, this.blur, out); };
    this.small.uniforms.t.value = this.main.texture; this.small.uniforms.px.value.set(1 / this.size.x, 1 / this.size.y); runPass(r, this.small, small);
    smear(small, glow, 2.3, 1.7); if (u.hurt.value > 0.02 || u.jolt.value > 0.02) smear(small, soft, 0, 1.3);
    u.t.value = this.main.texture; u.air.value = this.air.texture; u.glow.value = glow.texture; u.soft.value = soft.texture; u.last.value = this.hist[this.flip].texture; const ghost = u.ghost.value; if (this.fresh) { u.ghost.value = 0; this.fresh = false; }
    this.flip ^= 1; const h = this.hist[this.flip]; runPass(r, this.develop, h); u.ghost.value = ghost;
    this.p.t.value = h.texture; runPass(r, this.print, this.out); this.s.t.value = this.out.texture; runPass(r, this.screen, target); r.autoClear = ac;
  }
}
