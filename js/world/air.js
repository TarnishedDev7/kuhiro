// What hangs in the air between the eye and the things: the glow of lamps in the fog, and wisps drifting through the lanes.
// Drawn small, against the depth of the finished frame, so nothing ever cuts through a wall or the ground with a hard edge.
import * as THREE from 'three';
import { G, ATMOS, pass, runPass } from '../core/shared.js';
import { heightGLSL } from './heightfield.js';
import { rng } from '../core/util.js';

const MAX = 6; // lamps with a glow at the same time
const LAMPS = /* glsl */`
uniform sampler2D depth; uniform vec2 uNF, uRay; uniform mat4 uInvView; uniform vec4 lamp[${MAX}]; uniform vec3 tone[${MAX}]; uniform int lamps;
float sceneAt(vec2 uv, float k) { float z = texture2D(depth, uv).r; return k * uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); } // metres to whatever is drawn there
`;

export class Air {
  constructor(game) {
    const hf = game.hf, q = game.quality; this.game = game; this.low = q === 'low'; this.list = Array.from({ length: MAX }, () => ({ d: 1e9, l: null }));
    this.u = { ...G, depth: { value: null }, uNF: { value: new THREE.Vector2(0.1, 1e4) }, uRay: { value: new THREE.Vector2(1, 1) }, lamp: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, tone: { value: Array.from({ length: MAX }, () => new THREE.Vector3()) }, lamps: { value: 0 } };
    // light scattered towards the eye, summed exactly along the ray up to the first solid thing
    this.halo = pass(/* glsl */`${ATMOS}${LAMPS} varying vec2 vUv;
      void main() {
        vec3 v = vec3((vUv * 2. - 1.) * uRay, -1.); float k = length(v), L = sceneAt(vUv, k); vec3 d = (uInvView * vec4(v / k, 0.)).xyz, sum = vec3(0.);
        for (int i = 0; i < ${MAX}; i++) { if (i >= lamps) break; vec3 o = lamp[i].xyz - uCam; float b = dot(o, d), h = sqrt(max(dot(o, o) - b * b, 0.) + .006), r = length(o);
          float n = texture2D(tFog, (o.xz + uCam.xz + d.xz * r * .2 + d.y * r) * .11 + uDrift.xy * 9.).r;
          sum += tone[i] * (atan((L - b) / h) + atan(b / h)) / h * exp(-h * .55 - uFog.x * r * .8) * .9 * lamp[i].w * (.65 + .7 * n); }
        gl_FragColor = vec4(sum, 0.);
      }`, this.u, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }); // over the wisps: the glow lies in front of them

    const n = { low: 12, medium: 28, high: 40 }[q], g = new THREE.InstancedBufferGeometry(), r = rng(5); g.instanceCount = n;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iR', new THREE.InstancedBufferAttribute(new Float32Array(n * 4).map(() => r()), 4));
    this.shift = new THREE.Vector2(); this.uw = { ...this.u, ...hf.uniforms, uShift: { value: this.shift }, uAmount: { value: 1 } };
    this.wisps = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uw, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`attribute vec4 iR; uniform vec3 uCam, uWind; uniform vec4 uFog; uniform vec2 uShift; uniform float uTime, uAmount; varying vec3 vW; varying vec2 vP; varying vec3 vR; varying vec4 vC; ${heightGLSL(hf)}
        void main() {
          const float S = 62.; vec2 p = mod(iR.xy * S + uShift * (.55 + .9 * iR.z) - uCam.xz + S * .5, S) - S * .5; float far = length(p), y = macroH(p + uCam.xz);
          float w = 8. + 9. * iR.w, h = 2.2 + 3.4 * iR.z * iR.z; vec2 side = normalize(vec2(p.y, -p.x) + 1e-3);
          vW = vec3(p.x + uCam.x + side.x * position.x * w, y - .5 + position.y * h + sin(uTime * .21 + iR.x * 40.) * .25, p.y + uCam.z + side.y * position.x * w);
          vP = position.xy; vR = vec3(iR.xz, w / h); float open = 1. / (1. + exp((y + 2. - uFog.y) / uFog.z)), reach = 3. / uFog.x;
          vC = vec4(uAmount * open * smoothstep(1.6, 6., far) * (1. - smoothstep(reach * .55, min(reach * 1.05, 30.), far)) * (.55 + .45 * sin(uTime * .13 + iR.y * 50.)), far, 0., 0.);
          gl_Position = vC.x > .01 ? projectionMatrix * viewMatrix * vec4(vW, 1.) : vec4(2., 2., 2., 1.);
        }`,
      fragmentShader: /* glsl */`${ATMOS}${LAMPS} uniform vec2 uPx; varying vec3 vW; varying vec2 vP; varying vec3 vR; varying vec4 vC;
        void main() {
          vec3 v = vW - uCam; float L = length(v); vec3 d = v / L; vec2 uv = gl_FragCoord.xy * uPx; vec3 e = vec3((uv * 2. - 1.) * uRay, -1.);
          vec2 t = vec2(vP.x * vR.z * .16 + vR.x * 7., vP.y * .20 + vR.y * 5.); float n = texture2D(tFog, t + uTime * vec2(.006, -.0035)).r * .62 + texture2D(tFog, t * 2.7 - uTime * vec2(.011, .004)).r * .38;
          vec2 c = vec2(vP.x * 2., vP.y); float a = smoothstep(.34, .80, n + .20 - c.x * c.x * .55 - c.y * .22) * (1. - smoothstep(.55, 1., abs(c.x))) * smoothstep(1., .35, c.y) * smoothstep(0., .12, c.y);
          a *= vC.x * smoothstep(0., 2.6, sceneAt(uv, length(e)) - L) * smoothstep(1.2, 4., L);
          if (uRoomS.w > 0.) { vec2 q = vW.xz - uRoom.xy; q = abs(vec2(q.x * uRoom.z - q.y * uRoom.w, q.x * uRoom.w + q.y * uRoom.z)); a *= 1. - uRoomS.w * step(q.x, uRoomS.x) * step(q.y, uRoomS.y); }
          if (a < .004) discard;
          vec3 l = (uFogCol * (1.06 + .16 * d.y) + uFogSun * pow(max(dot(d, uSunDir), 0.), 3.)); for (int i = 0; i < ${MAX}; i++) { if (i >= lamps) break; vec3 o = lamp[i].xyz - vW; l += tone[i] * 7. * lamp[i].w / (dot(o, o) + 1.6); }
          gl_FragColor = vec4(l * a, a);
        }`,
    }));
    this.uw.uPx = { value: new THREE.Vector2() }; this.wisps.material.uniforms.uPx = this.uw.uPx; this.wisps.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.wisps); this.scene.matrixWorldAutoUpdate = false;
  }
  // the few strongest lamps near the eye. A lamp is anything with pos or position, power or intensity, and perhaps a colour
  collect(cam) {
    const g = this.game, u = this.u, best = this.list, room = g.player.room, cp = cam.position, few = this.low ? 2 : MAX; for (const b of best) { b.d = 1e9; b.l = null; }
    const add = (l, k) => { const p = l.pos || l.position; if (!p || !(k > 0.02)) return; const d = p.distanceTo(cp) / Math.sqrt(k); if (d > 40) return; let i = few - 1; if (d >= best[i].d) return; while (i > 0 && d < best[i - 1].d) { best[i].d = best[i - 1].d; best[i].l = best[i - 1].l; best[i].k = best[i - 1].k; i--; } best[i].d = d; best[i].l = l; best[i].k = k; };
    const lan = g.lantern; if (lan?.light && lan.k > 0) add(lan, lan.light.intensity); for (const l of g.fires.lights || []) add(l, l.power ?? l.intensity ?? 0);
    let n = 0; const f = G.uFog.value, c = this.c ||= new THREE.Color();
    for (const b of best) { if (!b.l) break; const p = b.l.pos || b.l.position; let w = f.x / (1 + Math.exp((p.y - f.y) / f.z)); if (room && Math.hypot(p.x - room.x, p.z - room.z) < Math.max(room.hw, room.hd) * 1.2) w *= 0.3; u.lamp.value[n].set(p.x, p.y, p.z, w); if (b.l.light) c.copy(b.l.light.color); else if (b.l.color !== undefined) c.set(b.l.color); else c.setRGB(1, 0.6, 0.28); u.tone.value[n].set(c.r, c.g, c.b).multiplyScalar(b.k / (4 * Math.PI)); n++; }
    u.lamps.value = n; return n;
  }
  // draws into post.air; returns false when there is nothing in the air
  render(r, cam, post, dt) {
    const g = this.game, w = g.world.wind, u = this.u, lamps = this.collect(cam), wisps = cam.position.y < g.world.fogTop + 14; this.shift.x += w.x * (0.35 + w.k * 6) * dt; this.shift.y += w.z * (0.35 + w.k * 6) * dt;
    if (!lamps && !wisps) return false;
    const t = Math.tan(cam.fov * Math.PI / 360); u.uRay.value.set(t * cam.aspect, t); u.uNF.value.set(cam.near, cam.far); u.depth.value = post.main.depthTexture; this.uw.uPx.value.set(1 / post.air.width, 1 / post.air.height); this.uw.uAmount.value = 0.62;
    const ac = r.autoClear, auto = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false; r.setRenderTarget(post.air); r.setClearColor(0, 0); r.clear(true, false, false); if (wisps) r.render(this.scene, cam); if (lamps) runPass(r, this.halo, post.air); r.autoClear = ac; r.shadowMap.autoUpdate = auto; return true;
  }
}
