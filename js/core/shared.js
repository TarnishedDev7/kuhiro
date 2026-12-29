// Uniforms and shader code shared by every material: the valley fog, the haze of the high air, mountain shadows, snow cover.
import * as THREE from 'three';

const v2 = (x = 0, y = 0) => ({ value: new THREE.Vector2(x, y) }), v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) }), v4 = (x = 0, y = 0, z = 0, w = 0) => ({ value: new THREE.Vector4(x, y, z, w) });
export const G = {
  uTime: { value: 0 }, uCam: v3(), uInvView: { value: new THREE.Matrix4() },
  uSunDir: v3(0, 1, 0), uSunCol: v3(1, 1, 1), uGlow: v3(), uZenith: v3(), uHorizon: v3(),
  uFog: v4(0.08, 212, 6, 0.0001), // extinction per metre in full fog, height of its top, softness of the top, haze per metre
  uFogCol: v3(0.4, 0.42, 0.4), uFogSun: v3(), // colour inside the fog, extra glow towards the light
  uDrift: v4(), // where the wind has carried the two sizes of unevenness
  uSea: v4(0, 9, 1 / 420, 3), // 0 in the fog .. 1 above it, height of the billows, tiles per metre, slope of the billows
  uSeaOff: v4(0, 0, 6, 0.0025), // where the billows have drifted, search steps, texels per metre of distance
  uSeaLit: v3(1, 1, 1), uSeaDim: v3(0.5, 0.55, 0.6), // sunlit and shaded side of the sea of cloud
  uSunIn: v2(1, 0.3), // how steeply light has to come through the fog, share that always gets through
  uHurt: v4(0, 3.4, 4, 0.5), // wounded sight: 1 / distance, where it starts, strongest fog, darkness
  uRoom: v4(0, 0, 1, 0), uRoomS: v4(), // the room the player is in stays free of fog: x, z, cos, sin | half width, half depth, top, strength
  uMap: { value: 4500 }, uSnow: { value: 0 }, uWind: v3(1, 0.3, 0), // wind: x, strength, z
  uSunMap: { value: null }, tNoise: { value: null }, tFog: { value: null }, // tFog: r relief, g and a its slope, b sun on the sea of cloud
};

export const ATMOS = /* glsl */`
uniform vec3 uCam, uSunDir, uSunCol, uGlow, uZenith, uHorizon, uWind, uFogCol, uFogSun, uSeaLit, uSeaDim;
uniform vec4 uFog, uDrift, uSea, uSeaOff, uHurt, uRoom, uRoomS;
uniform vec2 uSunIn;
uniform float uMap, uTime, uSnow;
uniform sampler2D uSunMap, tNoise, tFog;
vec3 skyBase(vec3 d) {
  float h = clamp(d.y, 0., 1.), s = max(dot(d, uSunDir), 0.);
  vec3 c = mix(uHorizon, uZenith, 1. - pow(1. - h, 3.));
  return c + uGlow * (.22 * pow(s, 5.) + .5 * pow(s, 48.)) * (1. - h * .5);
}
float softplus(float x) { return max(x, 0.) + log(1. + exp(-abs(x))); }
// mean density (0..1) of the fog between the heights a and b. The soft top is a logistic curve, so this is exact.
float fogMean(float a, float b, float top) {
  float p = (top - a) / uFog.z, q = (top - b) / uFog.z;
  return abs(p - q) > .02 ? (softplus(p) - softplus(q)) / (p - q) : 1. / (1. + exp(-p));
}
float roomPath(vec3 d, float L) { // metres of the ray that run through the player's room
  vec2 o = uCam.xz - uRoom.xy; vec3 O = vec3(o.x * uRoom.z - o.y * uRoom.w, uCam.y - uRoomS.z + 3., o.x * uRoom.w + o.y * uRoom.z), D = vec3(d.x * uRoom.z - d.z * uRoom.w, d.y, d.x * uRoom.w + d.z * uRoom.z);
  vec3 m = 1. / (D + step(abs(D), vec3(1e-4)) * 2e-4), k = abs(m) * vec3(uRoomS.x, 3., uRoomS.y), a = -m * O - k, b = -m * O + k;
  return max(min(min(b.x, b.y), min(b.z, L)) - max(max(a.x, a.y), max(a.z, 0.)), 0.);
}
float swell(vec2 p, float lod) { return textureLod(tFog, p * uSea.z + uSeaOff.xy, lod).r * 2. - 1.; }
// The sea of cloud: where a ray going down meets its relief, and the tone there. Returns the tone and the height of the surface.
vec4 cloudSea(vec3 d, float L, inout float seen) {
  vec3 n = vec3(0., 1., 0.); float lit = 1., h = 0., s = max(dot(d, uSunDir), 0.);
  if (d.y < -.0015) {
    float A = uSea.y, t = clamp((uFog.y + A - uCam.y) / d.y, 0., L), e = min(clamp((uFog.y - A - uCam.y) / d.y, 0., L), t + 620.), st = (e - t) / uSeaOff.z, last = 0.;
    float lod = clamp(log2(t * uSeaOff.w / sqrt(max(-d.y, .02))), 0., 6.), y = uCam.y - uFog.y, g = y + d.y * t - A * swell(uCam.xz + d.xz * t, lod);
    for (int i = 0; i < 8; i++) { if (g < 0. || float(i) >= uSeaOff.z) break; last = g; t += st; g = y + d.y * t - A * swell(uCam.xz + d.xz * t, lod); }
    if (g < 0. && last > 0.) t += st * g / (last - g);
    seen = t; vec2 p = uCam.xz + d.xz * t; float open = (1. - smoothstep(2000., 5200., t)) * smoothstep(0., .03, -d.y); // flat again towards the horizon, so nothing shows a line at eye level
    vec4 b = textureLod(tFog, p * uSea.z + uSeaOff.xy, lod) * 2. - 1., f = textureLod(tFog, vec2(p.x * .8 + p.y * .6, p.y * .8 - p.x * .6) * uSea.z * 3.3 - uSeaOff.yx * 1.7, lod + 1.2) * 2. - 1.;
    vec2 k = (b.ga + vec2(f.g * .8 - f.a * .6, f.g * .6 + f.a * .8) * .55) * uSea.w * open;
    n = normalize(vec3(-k.x, 1., -k.y)); h = (b.r + f.r * .22) * open;
    vec2 m = p / uMap + .5, r = uSunDir.xz / max(length(uSunDir.xz), .05);
    lit = max(textureLod(tFog, m, 1.5).b, step(.49, max(abs(m.x - .5), abs(m.y - .5))));
    lit *= 1. - .75 * smoothstep(-1.5, 7., (swell(p + r * 38., lod + 1.) - b.r) * A - 38. * uSunDir.y / max(length(uSunDir.xz), .05)) * open;
  }
  float k = clamp((dot(n, uSunDir) + .2) / 1.2, 0., 1.) * lit;
  return vec4(mix(uSeaDim * (1. + .10 * h), uSeaLit, k) * (1. + .15 * h) + uGlow * (.10 * pow(s, 4.) + .22 * pow(s, 26.)) * (.4 + .6 * lit), uFog.y + uSea.y * h);
}
// What the air between the eye and p adds (rgb) and how much of p still arrives (a).
vec4 airTo(vec3 p) {
  vec3 v = p - uCam; float L = max(length(v), .001), len = L, seen = L, top = uFog.y; vec3 d = v / L;
  if (uRoomS.w > 0.) len = max(L - roomPath(d, L) * uRoomS.w, 0.);
  // two slow noises, looked up part of the way to p, make the fog come and go
  vec3 q = uCam + d * min(L, uDrift.w); float n = texture2D(tFog, (q.xz + q.y * vec2(.9, -.7)) * .0125 + uDrift.xy).r * .6 + texture2D(tFog, (q.zx + q.y * vec2(-.6, .8)) * .031 + uDrift.yz).r * .4; n = smoothstep(.27, .73, n);
  float s = max(dot(d, uSunDir), 0.), od = uFog.x * len * len / (len + 6.) * mix(mix(.62, 1.38, n), 1., uSea.x);
  vec3 c = (uFogCol * (1. + .16 * d.y) + uFogSun * (s * s * s)) * (.945 + .11 * n), H = vec3(0.);
  if (uSea.x > 0.) { vec4 w = cloudSea(d, L, seen); top = mix(top, w.a, uSea.x); c = mix(c, w.rgb, uSea.x); }
  od *= fogMean(uCam.y, p.y, top); float a = exp(-od); vec3 rgb = c * (1. - a);
  // blue haze of the high air, thinner higher up. It lies in front of the sea of cloud, but behind the fog you stand in
  if (a + uSea.x > .003) {
    float x = seen * d.y / 420., z = exp(-uFog.w * seen * (abs(x) > .001 ? (1. - exp(-x)) / x : 1.));
    H = skyBase(normalize(vec3(d.x, max(d.y, 0.) * .4 + .03, d.z))) * (1. - z); rgb = mix(rgb + H * a, rgb * z + H, uSea.x); a *= z;
  }
  if (uHurt.x > 0.) { // wounds: a dark fog of your own closes in, starting where the hero stands
    float w = max(L - uHurt.y, 0.) * uHurt.x * (.8 + .4 * n); w = exp(-uHurt.z * (1. - exp(-w * w * 3. / uHurt.z))); rgb = mix(c * uHurt.w, rgb, w); a *= w;
  }
  return vec4(rgb, a);
}
vec3 aerial(vec3 col, vec3 p) { vec4 a = airTo(p); return col * a.a + a.rgb; }
float sunVis(vec3 p) { // past the mountains
  vec2 uv = p.xz / uMap + .5;
  vec2 e = smoothstep(vec2(0.), vec2(.01), uv) * smoothstep(vec2(0.), vec2(.01), 1. - uv);
  return mix(1., texture2D(uSunMap, uv).r, e.x * e.y);
}
float sunIn(vec3 p) { return max(uSunIn.y, exp(-uFog.x * uFog.z * softplus((uFog.y - p.y) / uFog.z) * uSunIn.x)); } // down through the fog
float snowLine() { return mix(262., 40., uSnow); }
// how much snow lies on a surface at p with world normal n
float snowOn(vec3 p, vec3 n) {
  float k = texture2D(tNoise, p.xz * .031 + p.y * .02).r;
  float cover = smoothstep(-20., 146., p.y - snowLine() + (k - .5) * 95.); // as slowly as on the ground beside it
  return cover * smoothstep(.34, .72, n.y + (texture2D(tNoise, p.xz * .23 + p.y * .11).g - .5) * .35);
}`;

const C = THREE.ShaderChunk;
C.fog_pars_vertex = `#ifdef USE_FOG
varying vec3 vW; uniform mat4 uInvView; uniform vec3 uCam, uWind; uniform float uTime;
#endif`;
C.fog_vertex = `#ifdef USE_FOG
vW = (uInvView * mvPosition).xyz;
#endif`;
C.fog_pars_fragment = `#ifdef USE_FOG
varying vec3 vW; vec4 gAir;
${ATMOS}
#endif`;
// The fog comes first: whatever it hides completely is painted in its colour at once, without textures or light.
C.clipping_planes_fragment = `#ifdef USE_FOG
gAir = airTo(vW);
#ifdef OPAQUE
if (gAir.a < .0035) { gl_FragColor = vec4(gAir.rgb, 1.); return; }
#endif
#endif
` + C.clipping_planes_fragment;
// Next to pixels that stopped early the graphics card may have worked with undefined slopes, so broken numbers are caught here before a blur can spread them.
C.fog_fragment = `#ifdef USE_FOG
gl_FragColor.rgb = min(max(vec3(0.), gl_FragColor.rgb), vec3(60.));
#ifdef FOG_ADD
gl_FragColor.rgb *= gAir.a;
#else
gl_FragColor.rgb = gl_FragColor.rgb * gAir.a + gAir.rgb;
#endif
#endif`;
const sunHook = 'getDirectionalLightInfo( directionalLight, directLight );';
if (!C.lights_fragment_begin.includes(sunHook)) throw new Error('three.js changed: sun shadow hook not found');
C.lights_fragment_begin = C.lights_fragment_begin.replace(sunHook, sunHook + `
#ifdef USE_FOG
directLight.color *= sunVis(vW) * sunIn(vW);
#endif`);

// Lamps: softened close up, so a wall or a leg right beside the flame is bright but not burned out.
const near = 'float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );'; if (!C.lights_pars_begin.includes(near)) throw new Error('three.js changed: lamp falloff not found');
C.lights_pars_begin = C.lights_pars_begin.replace(near, 'float distanceFalloff = 1.0 / ( pow( lightDistance, decayExponent ) + 0.22 );');

const swap = (src, pairs, what) => {
  for (const [a, b] of pairs || []) { if (!src.includes(a)) throw new Error(`shader hook missing in ${what}: ${a}`); src = src.replace(a, () => b); }
  return src;
};
const SNOW_FRAG = `#include <emissivemap_fragment>
{ float sn = snowOn(vW, inverseTransformDirection(normal, viewMatrix)) * SNOW_AMOUNT;
  vec2 sg = texture2D(tNoise, vW.xz * .9 + vW.y * .37).rg, sf = texture2D(tNoise, vW.zx * 3.7 + vW.y * 1.3).rg; // blown thin: it lies in patches, grainy, with stone showing through
  sn *= smoothstep(.62 - sn * .5, .95 - sn * .35, sg.r * .65 + sf.g * .35 + .18);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.60, .65, .72) * (.62 + .55 * sf.r) + diffuseColor.rgb * .12, sn); }`;

// Every material in the world goes through here so it gets the shared uniforms.
// opts: vert/frag = [[find, replace]], uniforms, key (needed when two patched materials differ), snow = 0..1
export function patch(mat, opts = {}) {
  if (mat.blending === THREE.AdditiveBlending) mat.defines = { ...mat.defines, FOG_ADD: '' }; // light fades out in fog instead of turning into it
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, opts.uniforms || {});
    s.vertexShader = (opts.vpars || '') + swap(s.vertexShader, opts.vert, opts.key);
    let f = swap(s.fragmentShader, opts.frag, opts.key);
    if (opts.snow) f = swap(f, [['#include <emissivemap_fragment>', SNOW_FRAG.replace('SNOW_AMOUNT', opts.snow.toFixed(2))]], opts.key);
    if (opts.fpars) f = swap(f, [['#include <fog_pars_fragment>', '#include <fog_pars_fragment>\n' + opts.fpars]], opts.key);
    s.fragmentShader = f;
  };
  const key = `${opts.key || 'g'}|${opts.snow || 0}`;
  mat.customProgramCacheKey = () => key;
  return mat;
}
export const soft = (params, opts) => patch(new THREE.MeshLambertMaterial(params), { ...opts, key: 'L' + (opts?.key || '') }); // cloth and leaves: no shine
export const std = (params, opts) => patch(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...params }), opts);
// Strings, ropes and wires for THREE.Line / LineSegments. thick = real thickness in metres: far away they get fainter, as a thin thing does, instead of staying one pixel wide.
export function line({ thick = 0.012, ...params } = {}, opts = {}) {
  return patch(new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, ...params }), {
    ...opts, key: 'line' + (opts.key || ''), uniforms: { uThick: { value: thick }, uLines, ...opts.uniforms }, fpars: 'uniform float uThick, uLines;\n' + (opts.fpars || ''),
    frag: [['#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= clamp(uThick * uLines / distance(vW, uCam), 0., 1.);'], ...(opts.frag || [])],
  });
}
export const uLines = { value: 500 }; // picture lines per unit of view at distance 1, set by the picture

// Full screen passes
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadGeo = new THREE.BufferGeometry();
quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const quad = new THREE.Mesh(quadGeo); quad.frustumCulled = false;
export const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy*.5+.5; gl_Position = vec4(position.xy,0.,1.); }',
  fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra,
});
export function runPass(renderer, material, target) {
  quad.material = material; const old = renderer.getRenderTarget();
  renderer.setRenderTarget(target); renderer.render(quad, quadCam); renderer.setRenderTarget(old);
}
