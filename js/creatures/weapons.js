// What he carries. Models and their painted pages come from tools/build-weapons.mjs: y runs along the grip, +z is the edge or the flight,
// the origin is in the palm. Moving parts are bent in the vertex shader (_kind says which part, _shift where to), so one mesh each is enough.
import * as THREE from 'three';
import { soft } from '../core/shared.js';
import { clamp } from '../core/util.js';

const PI = Math.PI;
const IDS = ['khukri', 'axe', 'bow', 'crossbow', 'autobow', 'arrow', 'stick', 'stone', 'flint', 'dressing', 'tea', 'food', 'kerosene', 'lantern', 'bolt', 'sticks', 'cord', 'arrow_broken'];

// Where a thing sits on a body slot: p metres and r radians (order ZYX: about x first), in body axes (x his left, y up, z forward)
// with the slot at the origin: the palm, the hip bone's side at belt height, or the middle of the shoulder blades.
const OFFSETS = {
  handR: { khukri: { p: [0, 0, 0], r: [PI / 2 + 0.35, 0, 0] }, axe: { p: [0, 0, 0], r: [PI / 2 + 0.5, 0, 0] }, crossbow: { p: [0, 0, 0], r: [0.25, 0, 0] }, autobow: { p: [0, 0, 0], r: [0.25, 0, 0] } },
  handL: { bow: { p: [0, 0, 0], r: [0.2, 0, 0.1] }, lantern: { p: [0, -0.02, 0], r: [0, 0, 0] } },
  hipL: { sheath: { p: [0.04, 0.02, 0], r: [0.55, 0, 0.12] }, lantern: { p: [0.07, -0.02, 0.06], r: [0, 0, 0] } },
  hipR: { axe: { p: [-0.06, -0.3, 0], r: [-0.12, PI, -0.1] } },
  back: { bow: { p: [0, 0, -0.07], r: [0, PI / 2, 0.65] }, crossbow: { p: [0, 0, -0.11], r: [PI / 2, PI, 0.35] }, autobow: { p: [0, 0, -0.11], r: [PI / 2, PI, 0.35] }, quiver: { p: [-0.08, -0.05, -0.01], r: [0, PI, 0.5] } },
  belt: { tea: { p: [0, -0.12, 0.04], r: [0, 0, 0] }, cord: { p: [0, 0, 0.02], r: [PI / 2, 0, 0] } },
};
{ // the khukri at his hip is the sheath's place, turned blade down into it
  const s = OFFSETS.hipL.sheath, e = new THREE.Euler(...s.r, 'ZYX'), m = new THREE.Matrix4().makeRotationFromEuler(e).setPosition(...s.p);
  m.multiply(new THREE.Matrix4().makeRotationZ(PI).setPosition(0, 0.072, 0));
  const p = new THREE.Vector3().setFromMatrixPosition(m), r = new THREE.Euler().setFromRotationMatrix(m, 'ZYX');
  OFFSETS.hipL.khukri = { p: p.toArray(), r: [r.x, r.y, r.z] };
}

// How a thing lies on the ground: rotation, then it is set down on its lowest point
const LIE = { khukri: [0, 0, PI / 2], axe: [0, 0, PI / 2], bow: [0, 0, PI / 2], sheath: [0, 0, PI / 2], crossbow: [0, 0, 0.12], autobow: [0, 0, 0.1], quiver: [-PI / 2, 0, 0.1], stick: [PI / 2, 0, 0], sticks: [PI / 2, 0, 0] };

// ---------------------------------------------------------------- vertex patches. uP is the state of one piece, see the setters
const is = (n) => `abs(_kind - ${n}.) < .5`;
const MOVES = {
  // uP.x nicks
  khukri: `if (${is(1)}) transformed += _shift * uP.x;`,
  // uP.x looseness 0..1, uP.y broken, uP.z frayed, uP.w cracked
  axe: `{ float a = uP.x * .3;
    if ((${is(1)}) || (${is(4)})) { vec3 q = transformed - vec3(0., .41, 0.); q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz; q.xy = mat2(cos(a * .5), sin(a * .5), -sin(a * .5), cos(a * .5)) * q.xy; transformed = q + vec3(0., .41 + uP.x * .012, 0.); }
    if (${is(2)}) transformed.xz *= 1. + uP.x * .1;
    if (${is(3)}) transformed += _shift * (1. - uP.z);
    if (${is(4)}) transformed += _shift * (1. - uP.w);
    if (uP.y > .5 ? (_kind > .5 && _kind < 5.5 && !(${is(3)})) : _kind > 5.5) transformed = vec3(0.); }`,
  // uP.x draw. Limbs bend towards the archer, the string (stored 1 m behind, y = -1..1) spans the nocks
  bow: `{ float d = uP.x, A = .15 + .17 * d;
    if (${is(1)}) { float f = clamp((abs(position.y) - .1) / .675, 0., 1.); f *= f; transformed.z -= A * f; transformed.y -= sign(position.y) * f * (.02 + .05 * d); }
    if (${is(2)}) { float q = position.y, zt = -A * .92 - .004; transformed.y = q * (.748 - .92 * (.02 + .05 * d)); transformed.z = position.z + 1. + mix(mix(zt, -.66, d), zt, abs(q)); } }`,
  crossbow: `{ float d = uP.x, A = .06 + .075 * d;
    if (${is(1)}) { float f = clamp((abs(position.x) - .05) / .37, 0., 1.); f *= f; transformed.z -= A * f; transformed.x -= sign(position.x) * f * (.01 + .022 * d); }
    if (${is(2)}) { float q = position.x, zt = .425 - A * .885; transformed.x = q * (.405 - .885 * (.01 + .022 * d)); transformed.z = position.z + 1. + mix(mix(zt, .114, d), zt, abs(q)); transformed.y = position.y + mix(.1005, .077, abs(q)); } }`,
  // uP.x draw, uP.y lever swing 0..1, uP.z arrows left
  autobow: `{ float d = uP.x, A = .045 + .05 * d;
    if (${is(1)}) { float f = clamp((abs(position.x) - .05) / .28, 0., 1.); f *= f; transformed.z -= A * f; transformed.x -= sign(position.x) * f * (.008 + .016 * d); }
    if (${is(2)}) { float q = position.x, zt = .372 - A * .9; transformed.x = q * (.318 - .9 * (.008 + .016 * d)); transformed.z = position.z + 1. + mix(mix(zt, .13, d), zt, abs(q)); transformed.y = position.y + mix(.088, .067, abs(q)); }
    if ((${is(3)}) || _kind > 10.5) transformed.z += .035 * uP.y;
    if (${is(4)}) { float a = .5 * uP.y; vec2 q = transformed.yz - vec2(.052, -.066); transformed.yz = vec2(cos(a) * q.x - sin(a) * q.y, sin(a) * q.x + cos(a) * q.y) + vec2(.052, -.066); }
    if (_kind > 10.5 + uP.z) transformed = vec3(0.); }`,
};

export class Weapons {
  constructor(game) {
    this.game = game; this.ids = IDS.slice(); this.offsets = OFFSETS; this.icons = new Map(); this.shared = new Map(); this.shotAt = -1e9;
  }
  async preload() {
    const gltf = await this.game.assets.model('w_items'); this.nodes = new Map(); this.tex = {};
    for (const n of gltf.scene.children) { this.nodes.set(n.name, n); const page = n.userData.page; this.tex[page] ||= this.game.assets.tex(page, { clamp: true }); }
  }
  init() { this.game.on('shot', (e) => { if (e.weapon === 'autobow') this.shotAt = performance.now(); }); }

  // ---------------------------------------------------------------- materials
  plain(page) {
    if (!this.shared.has(page)) this.shared.set(page, soft({ map: this.tex[page] }, { key: 'wpn' }));
    return this.shared.get(page);
  }
  // Own material for a piece with a state; the program is shared between all pieces of the same type.
  moving(type, node, u, flat = false) {
    const x = node.userData, stated = !!x.states, step = x.step || [0, 0];
    const pars = `attribute float _kind, _gloss;\nattribute vec3 _shift;\nuniform vec4 uP;\nuniform float uState;\nvarying float vGloss;\n`;
    const uvShift = stated ? `if (${type === 'axe' ? is(1) : '_gloss > .9'}) vMapUv += uState * vec2(${step[0].toFixed(6)}, ${(-step[1]).toFixed(6)});` : '';
    const vert = [['#include <uv_vertex>', `#include <uv_vertex>\nvGloss = _gloss; ${uvShift}`], ['#include <begin_vertex>', `#include <begin_vertex>\n${MOVES[type]}`]];
    // a dull sheen that slides over ground steel as it turns, nothing glossy
    const frag = [['#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ndiffuseColor.rgb *= 1. + vGloss * .9 * pow(max(0., dot(normal, normalize(vec3(.35, .75, .55)))), 10.);']];
    const uniforms = { uP: u.uP, uState: u.uState };
    let mat;
    if (flat) { // for icons: no weather
      mat = new THREE.MeshLambertMaterial({ map: this.tex[x.page], fog: false });
      mat.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms); s.vertexShader = pars + vert.reduce((q, [a, b]) => q.replace(a, b), s.vertexShader); };
      mat.customProgramCacheKey = () => `wicon-${type}`;
    } else mat = soft({ map: this.tex[x.page] }, { key: `w-${type}`, uniforms, vpars: pars, vert, frag, fpars: 'varying float vGloss;\n' });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms); s.vertexShader = pars + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVES[type]}`); };
    depth.customProgramCacheKey = () => `wdepth-${type}`;
    return { mat, depth };
  }
  mesh(name, material) {
    const src = this.nodes.get(name), m = new THREE.Mesh(src.geometry, material || this.plain(src.userData.page));
    m.name = name; m.castShadow = m.receiveShadow = true; return m;
  }

  // ---------------------------------------------------------------- pieces
  make(id, { state, flat = false } = {}) {
    const g = new THREE.Group(); g.name = id;
    g.setEdge = g.setWear = g.setDraw = g.setShot = g.setLit = () => {};
    if (!this.nodes.has(id)) return g;
    let main;
    if (MOVES[id]) {
      const u = { uP: { value: new THREE.Vector4() }, uState: { value: 0 } }, P = u.uP.value, { mat, depth } = this.moving(id, this.nodes.get(id), u, flat);
      main = this.mesh(id, mat); main.customDepthMaterial = depth; main.frustumCulled = false; g.add(main);
      this[`rig_${id}`](g, P, u.uState, flat);
    } else if (id === 'lantern') this.lantern(g, flat);
    else g.add(this.mesh(id, flat ? this.flat(this.nodes.get(id)) : null));
    if (state) { if (state.edge !== undefined) g.setEdge(state.edge); if (state.wear !== undefined) g.setWear(state.wear); if (state.draw !== undefined) g.setDraw(state.draw); if (state.shot !== undefined) g.setShot(state.shot, state.left); if (state.lit !== undefined) g.setLit(state.lit); }
    return g;
  }
  flat(node) { return new THREE.MeshLambertMaterial({ map: this.tex[node.userData.page], fog: false }); }

  rig_khukri(g, P, state) { g.setEdge = (e) => { state.value = e > 0.66 ? 0 : e > 0.33 ? 1 : 2; P.x = e > 0.33 ? 0 : 1; }; }
  rig_axe(g, P, state) {
    g.setEdge = (e) => { state.value = e > 0.5 ? 0 : 1; };
    g.setWear = (w) => { P.set(clamp((0.75 - w) / 0.75, 0, 1) ** 1.3, w <= 0 ? 1 : 0, w < 0.55 ? 1 : 0, w < 0.3 ? 1 : 0); };
    g.setWear(1);
  }
  rig_bow(g, P, state, flat) {
    const arrow = this.mesh('arrow', flat ? this.flat(this.nodes.get('arrow')) : null); arrow.visible = false; g.add(arrow);
    g.setDraw = (d) => { d = clamp(d, 0, 1); P.x = d; arrow.visible = d > 0.02; const zt = -(0.15 + 0.17 * d) * 0.92 - 0.004; arrow.position.set(-0.023, 0.02, zt + (-0.66 - zt) * d + 0.37); };
  }
  rig_crossbow(g, P, state, flat) {
    const bolt = this.mesh('bolt', flat ? this.flat(this.nodes.get('bolt')) : null); bolt.position.set(0, 0.104, 0.114 + 0.23); g.add(bolt);
    g.setDraw = (d) => { P.x = clamp(d, 0, 1); bolt.visible = P.x > 0.98; };
    g.setShot = (s) => g.setDraw(1 - s); // 0 loaded, 1 just shot
    g.setDraw(1);
  }
  // setShot(t, left): t runs 0..1 through one turn of the lever. Until somebody calls it, the piece follows the shots and the box by itself.
  rig_autobow(g, P, state, flat) {
    let manual = flat;
    const pose = (t, left) => { const swing = t > 0 && t < 1 ? Math.sin(t * PI) : 0, draw = left <= 0 && (t <= 0 || t >= 1) ? 0 : t <= 0 || t >= 1 ? 1 : t < 0.12 ? 1 - t / 0.12 : (t - 0.12) / 0.88; P.set(draw, swing, left, 0); };
    g.setShot = (t, left = 6) => { manual = true; pose(t, left); };
    g.setDraw = (d) => { manual = true; P.x = clamp(d, 0, 1); };
    pose(0, 6);
    g.children[0].onBeforeRender = () => { if (!manual) pose(Math.min(1, (performance.now() - this.shotAt) / 300), this.game.items.state.autobow.loaded); };
  }
  lantern(g, flat) {
    const node = this.nodes.get('lantern'), map = this.tex[node.userData.page];
    const mat = (o, key) => (flat ? new THREE.MeshLambertMaterial({ map, fog: false, ...o }) : soft({ map, ...o }, { key }));
    const glass = mat({ transparent: true, opacity: 0.38, depthWrite: false, emissive: 0xffa448, emissiveMap: map, emissiveIntensity: 0 }, 'wglass');
    const flame = this.mesh('lantern_flame', mat({ color: 0x000000, emissive: 0xffffff, emissiveMap: map }, 'wflame')), pane = this.mesh('lantern_glass', glass);
    flame.castShadow = pane.castShadow = false; flame.visible = false; g.add(this.mesh('lantern', flat ? this.flat(node) : null), flame, pane);
    g.setLit = (k) => { flame.visible = k > 0.02; flame.material.emissiveIntensity = 1.6 * k; glass.emissiveIntensity = 0.7 * k; };
  }

  sheath() { const g = new THREE.Group(); g.name = 'sheath'; g.add(this.mesh('sheath')); return g; }
  // quiver(n) shows n feathered ends; without n it follows what is in his bag
  quiver(n) {
    const g = new THREE.Group(), body = this.mesh('quiver'), ends = []; g.name = 'quiver'; g.add(body);
    for (let i = 0; i < 12; i++) { // spread unevenly over the mouth
      const a = this.mesh('quiver_arrow'), col = (i * 5) % 4, row = (i * 7) % 3;
      a.position.set((col - 1.5) * 0.027 + Math.sin(i * 7.3) * 0.008, 0.105 + Math.sin(i * 3.7) * 0.022, 0.045 + row * 0.03 + Math.cos(i * 5.1) * 0.008);
      a.rotation.set(Math.sin(i * 2.9) * 0.07 + (row - 1) * 0.05, i * 2.4, (1.5 - col) * 0.05 + Math.sin(i * 4.3) * 0.04); a.castShadow = false; ends.push(a); g.add(a);
    }
    g.setCount = (k) => { for (let i = 0; i < ends.length; i++) ends[i].visible = i < k; };
    g.setCount(n ?? 8); if (n === undefined) body.onBeforeRender = () => g.setCount(this.game.items.count('arrow'));
    return g;
  }

  // Puts an object made here where it belongs on a slot, relative to the slot node
  fit(object, slot) {
    const o = OFFSETS[slot]?.[object.name]; object.position.set(0, 0, 0); object.rotation.set(0, 0, 0);
    if (o) { object.position.fromArray(o.p); object.rotation.set(o.r[0], o.r[1], o.r[2], 'ZYX'); }
    return object;
  }

  // A lying thing: origin on the ground under its middle. The returned group is free to be moved and turned.
  ground(id) {
    const g = new THREE.Group(), thing = id === 'quiver' ? this.quiver(5) : id === 'sheath' ? this.sheath() : this.make(id); g.name = id; g.add(thing);
    thing.rotation.set(...(LIE[id] || [0, 0, 0]), 'ZYX');
    const box = this.bounds(thing); if (!box.isEmpty()) thing.position.set(-(box.min.x + box.max.x) / 2, -box.min.y - 0.003, -(box.min.z + box.max.z) / 2);
    return g;
  }
  // Box of what is seen, without the strings waiting behind the bows and the parts of a broken axe
  bounds(object) {
    const box = new THREE.Box3(), v = new THREE.Vector3(); object.updateMatrixWorld(true);
    object.traverse((m) => {
      if (!m.isMesh || !m.visible) return; const p = m.geometry.attributes.position, k = m.geometry.attributes._kind;
      for (let i = 0; i < p.count; i++) { const kind = k ? k.getX(i) : 0; if ((kind === 2 && /bow/.test(m.name)) || (m.name === 'axe' && kind > 5)) continue; box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)); }
    });
    return box;
  }

  // A small picture for the bag, drawn once with the game's renderer into its own target. Returns a canvas.
  icon(id, size = 96) {
    const key = `${id}|${size}`; if (this.icons.has(key)) return this.icons.get(key);
    const thing = id === 'sheath' || id === 'quiver' ? this[id]() : this.make(id, { flat: true });
    if (id === 'sheath' || id === 'quiver') thing.traverse((m) => { if (m.isMesh) m.material = this.flat(this.nodes.get(m.name)); });
    if (!thing.children.length) return null;
    const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(0xfff2e0, 2.2); sun.position.set(2, 3, 1.5);
    scene.add(thing, sun, new THREE.HemisphereLight(0xc8d2dc, 0x4a4038, 1.7));
    // show the broad side, long things from corner to corner
    const long = /^(khukri|axe|bow|stick|sticks|sheath)$/.test(id), flight = /^(arrow|bolt|arrow_broken)$/.test(id), box = this.bounds(thing), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
    const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0.01, 20), from = long || flight ? [1, 0.12, 0.12] : /bow/.test(id) ? [0.8, 1, -0.3] : [0.7, 0.55, 1];
    cam.position.set(...from).normalize().multiplyScalar(5).add(c); cam.lookAt(c);
    if (long) cam.rotateZ(PI / 4); else if (flight) cam.rotateZ(-PI / 4);
    const R = this.game.renderer, S = size * 2, target = new THREE.WebGLRenderTarget(S, S), old = R.getRenderTarget(), colour = R.getClearColor(new THREE.Color()), alpha = R.getClearAlpha();
    R.setRenderTarget(target); R.setClearColor(0x000000, 0); R.clear(); R.render(scene, cam);
    const px = new Uint8Array(S * S * 4); R.readRenderTargetPixels(target, 0, 0, S, S, px);
    R.setRenderTarget(old); R.setClearColor(colour, alpha); target.dispose();
    thing.traverse((m) => { if (m.isMesh) m.material.dispose(); });
    // the target holds linear light, bottom row first
    const big = document.createElement('canvas'); big.width = big.height = S; const img = big.getContext('2d').createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = ((S - 1 - y) * S + x) * 4, b = (y * S + x) * 4; for (let q = 0; q < 3; q++) img.data[b + q] = 255 * (px[a + q] / 255) ** (1 / 2.2); img.data[b + 3] = px[a + 3]; }
    big.getContext('2d').putImageData(img, 0, 0);
    const out = document.createElement('canvas'); out.width = out.height = size; out.getContext('2d').drawImage(big, 0, 0, size, size);
    this.icons.set(key, out); return out;
  }
}
