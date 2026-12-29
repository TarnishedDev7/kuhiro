// People, yetis and what is between them. They all have the same bones; how they move is in humanoid.js, who looks how in body-kinds.js.
import * as THREE from 'three';
import { soft } from '../core/shared.js';
import { Moves, ORDER } from './moves.js';
import { Humanoid } from './humanoid.js';
import { KINDS } from './body-kinds.js';

const REST = { khukri: 'hipL', axe: 'hipR', bow: 'back', crossbow: 'back', autobow: 'back' }; // where a weapon goes while both hands are needed
const turned = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z)));
// Hands are modelled palm down with the arms stretched out sideways. What is swung lies in the hand as if the arm hung down, what is aimed as if it pointed forward.
const HOLD = { handR: turned([0, 1, 0], [-1, 0, 0], [0, 0, 1]).invert(), handL: turned([0, -1, 0], [1, 0, 0], [0, 0, 1]).invert(), aimR: turned([0, -1, 0], [0, 0, 1], [-1, 0, 0]), aimL: turned([0, 1, 0], [0, 0, 1], [1, 0, 0]) };
const chance = (seed) => { const x = Math.sin(seed * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); };

class Stand extends THREE.Group { updateMatrixWorld(force) { if (this.visible) super.updateMatrixWorld(force); } } // whoever is hidden costs nothing

// What all bodies of one look share: shape, picture, size, and the places on the skin where things hang
class Model {
  constructor(name, gltf, map, hair) {
    this.name = name; this.map = map; this.hair = hair; ({ kind: this.kind, height: this.height } = gltf.scene.userData); gltf.scene.traverse((o) => { if (o.isSkinnedMesh) this[/fur/.test(o.name) ? 'fur' : 'body'] = o; });
    const { bones, boneInverses } = this.body.skeleton, at = (n) => bones.find((b) => b.name === n).position; this.names = bones.map((b) => b.name); this.inverses = boneInverses; this.hips = bones.find((b) => b.name === 'hips');
    this.off = new Float32Array(ORDER.flatMap((n) => at(n).toArray())); this.thigh = at('shinL').length(); this.shin = at('footL').length(); this.leg = this.thigh + this.shin; this.sole = at('hips').y + at('legL').y + at('shinL').y + at('footL').y;
    const h = this.height, hips = at('hips'), low = hips.y + at('spine').y, y = low + at('chest').y, z = hips.z + at('spine').z + at('chest').z, p = this.body.geometry.attributes.position; let hip = 0, front = 0, back = 0, belly = 0, spine = 0;
    const J = this.body.geometry.attributes.skinIndex, W = this.body.geometry.attributes.skinWeight, trunk = bones.map((b) => /^(hips|spine|chest|leg)/.test(b.name)), own = (i) => { let k = 0; for (let n = 0; n < 4; n++) if (trunk[J.getComponent(i, n)]) k += W.getComponent(i, n); return k > 0.6; }; // arms that hang beside him do not count
    for (let i = 0; i < p.count; i++) {
      if (!own(i)) continue; const X = Math.abs(p.getX(i)), Y = p.getY(i), Z = p.getZ(i); if (Y > hips.y && Y < hips.y + 0.05 * h) { hip = Math.max(hip, X); if (X < 0.06 * h) front = Math.max(front, Z - hips.z); }
      if (X < 0.07 * h && Y > low && Y < y + 0.1 * h) { belly = Math.max(belly, Z - z); spine = Math.max(spine, z - Z); if (Y > y + 0.02 * h) back = Math.max(back, z - Z); }
    }
    this.belly = Math.max(0, belly - 0.156 * this.leg); this.spine = Math.max(0, spine - 0.156 * this.leg); // the moves were laid on the ground for a body this thick
    const palm = at('fingL').length() * 0.62, deep = (at('foreL').length() + at('handL').length()) / 0.474 * 0.022;
    this.slots = { handL: ['handL', palm, -deep, 0], handR: ['handR', -palm, -deep, 0], aimL: ['handL', palm, -deep, 0], aimR: ['handR', -palm, -deep, 0], hipL: ['hips', hip, 0.02 * h, 0], hipR: ['hips', -hip, 0.02 * h, 0], belt: ['hips', 0.05 * h, 0.03 * h, front], back: ['chest', 0, 0.06 * h, -back] };
    this.bounds = new THREE.Sphere(new THREE.Vector3(0, h * 0.45, 0), h * 0.95);
  }
}

// One skeleton with its skin. They are kept and used again
class Rig {
  constructor(model) {
    this.model = model; this.root = new THREE.Group(); this.bones = {}; const hips = model.hips.clone(true); hips.traverse((b) => { this.bones[b.name] = b; }); this.list = ORDER.map((n) => this.bones[n]); this.jaw = this.bones.jaw; this.fingers = [this.bones.fingL, this.bones.fingR];
    for (const k of ['off', 'leg', 'thigh', 'shin', 'sole', 'belly', 'spine']) this[k] = model[k]; this.scale = 1; this.slots = {}; this.full = 0; this.skeleton = new THREE.Skeleton(model.names.map((n) => this.bones[n]), model.inverses);
    this.mats = [soft({ map: model.map }, { key: 'body' })]; this.root.add(hips); const wear = (from, m) => { const o = new THREE.SkinnedMesh(from.geometry, m); o.name = from.name; o.bind(this.skeleton, from.bindMatrix); o.boundingSphere = model.bounds; o.receiveShadow = true; this.root.add(o); return o; };
    wear(model.body, this.mats[0]).castShadow = true; if (model.fur) { this.mats.push(soft({ map: model.hair, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true }, { key: 'bodyfur' })); wear(model.fur, this.mats[1]); }
  }
  slot(name) { // made when something is hung there
    if (!this.slots[name]) { const [bone, x, y, z] = this.model.slots[name], n = this.slots[name] = new THREE.Object3D(); n.name = 'slot ' + name; n.position.set(x, y, z); if (HOLD[name]) n.quaternion.copy(HOLD[name]); this.bones[bone].add(n); } return this.slots[name];
  }
  strip() { this.root.removeFromParent(); this.slots = {}; this.full = 0; for (const b of Object.values(this.bones)) for (let i = b.children.length - 1; i >= 0; i--) if (!b.children[i].isBone) b.remove(b.children[i]); for (const m of this.mats) m.color.setRGB(1, 1, 1); return this; }
  dispose() { this.skeleton.dispose(); for (const m of this.mats) m.dispose(); }
}

export class Body {
  constructor(system, kind, o) {
    this.system = system; this.game = system.game; this.seed = Math.abs(o.seed ?? ++system.made); this.group = new Stand(); this.group.name = 'body ' + kind; this.figure = new Humanoid(system.moves); this.fns = []; this.away = null; this.far = this.wait = this.turn = 0; this.size = KINDS[kind]?.bent ? 0.96 + 0.08 * chance(this.seed) : 1; this.wear(kind, system.choose(kind, { ...o, seed: this.seed }));
  }
  get playing() { return this.figure.act?.name || null; }
  wear(kind, model) {
    const K = KINDS[kind] || KINDS.villager, old = this.rig; this.kind = kind; this.look0 = model.name;
    if (old?.model !== model) { this.rig = this.system.rig(model); this.bones = this.rig.bones; this.group.add(this.rig.root); if (old) { for (const [name, n] of Object.entries(old.slots)) for (const o of [...n.children]) this.rig.slot(name).add(o); this.system.keep(old); } }
    this.rig.scale = (model.kind === kind || !K.height ? 1 : K.height / model.height) * this.size; this.rig.root.scale.setScalar(this.rig.scale); this.height = model.height * this.rig.scale; this.figure.dress(this.rig, K, this.seed);
  }
  as(kind) { this.wear(kind, this.system.models.get(`${this.look0.split('_')[0]}_${kind}`) || this.rig.model); return this; } // the same person, further gone

  // speed forward and to his right, metres a second
  move(speed, side = 0, o) { const w = this.figure.want; w.fwd = speed; w.side = side; w.ready = !!o?.ready; w.crouch = +(o?.crouch || 0); w.limp = o?.limp || 0; }
  look(point, k = 1) { const w = this.figure.want; w.gaze = point ? k : 0; if (point) { w.x = point.x; w.y = point.y; w.z = point.z; } }
  aim(pitch) { this.figure.want.aim = pitch; }
  play(name, o) { const secs = this.figure.play(name, o), a = this.figure.act; if (secs && a !== this.away?.act) { this.unstow(); if (a?.clip.stow) this.stow(a); } return secs; }
  stop(fade) { this.figure.stop(fade); }
  on(fn) { this.fns.push(fn); return () => { const i = this.fns.indexOf(fn); if (i >= 0) this.fns.splice(i, 1); }; }

  attach(object, slot) { const aimed = slot.startsWith('hand') && /bow/.test(object.name); this.rig.slot(aimed ? 'aim' + slot.slice(4) : slot).add(object); this.game.weapons?.fit?.(object, slot); return object; }
  stow(act) {
    const list = []; for (const side of act.clip.stow) for (const n of ['hand' + side, 'aim' + side]) for (const object of [...(this.rig.slots[n]?.children || [])]) { const slot = REST[object.name]; if (slot) { this.attach(object, slot); list.push({ object, slot: 'hand' + side, at: object.parent }); } }
    this.away = { act, list };
  }
  unstow() { const a = this.away; this.away = null; if (a) for (const { object, slot, at } of a.list) if (object.parent === at) this.attach(object, slot); } // unless he has changed his weapon in the meantime

  update(dt) {
    const { group: g, figure: f, rig } = this; if (!rig) return; const every = !g.visible || this.far > 26 ? 3 : this.far > 14 ? 2 : 1; this.wait += dt; if (++this.turn % every && this.wait < 0.15) return; dt = this.wait; this.wait = 0;
    const S = rig.slots, bow = S.aimL?.children.length, cross = S.aimR?.children.length; rig.full = (bow || S.handL?.children.length ? 1 : 0) | (cross || S.handR?.children.length ? 2 : 0); f.guard = bow ? 'bow' : cross ? 'xbow' : 'idle';
    g.updateWorldMatrix(false, false); f.update(dt, g.matrixWorld.elements, this.far < 26 && g.parent === this.game.scene ? this.system.ground : null); if (this.away && f.act !== this.away.act) this.unstow();
    if (f.news.length) { const news = f.news; f.news = []; for (const e of news) for (const fn of this.fns.slice()) fn(e); }
  }
  lod(distance) { this.far = distance; }
  tint(k) { for (const m of this.rig.mats) m.color.setRGB(1 - 0.34 * k, 1 - 0.27 * k, 1 - 0.17 * k); } // the blood leaves the skin
  remove() { this.group.removeFromParent(); if (this.rig) this.system.keep(this.rig); this.rig = null; this.fns.length = 0; }
}

export class Bodies {
  constructor(game) {
    this.game = game; this.kinds = Object.keys(KINDS); this.models = new Map(); this.spare = new Map(); this.made = 0;
    this.ground = (x, z, y, out) => { // what a foot at this place stands on. Under a roof that is the floor, whatever the hill does
      const { hf, village } = game, h = hf.at(x, z), d = village?.deckAt?.(x, z, y + 0.5); if (d && (d.room || d.y > h)) { out.to = d.y; out.nx = out.nz = 0; } else { out.to = h; out.nx = (hf.at(x - 0.12, z) - hf.at(x + 0.12, z)) / 0.24; out.nz = (hf.at(x, z - 0.12) - hf.at(x, z + 0.12)) / 0.24; }
      if (Math.abs(out.to - y) > 0.62) { out.to = y; out.nx = out.nz = 0; } // over an edge: as if the ground went on
    };
  }
  async preload() {
    const { assets } = this.game, hair = assets.tex('body_fur.png'), names = [...new Set(Object.values(KINDS).flatMap((K) => K.models))];
    const [data] = await Promise.all([fetch('assets/moves/moves.bin').then((r) => { if (!r.ok) throw new Error('missing moves.bin'); return r.arrayBuffer(); }), ...names.map((n) => assets.model('body_' + n).then((g) => { this.models.set(n, new Model(n, g, assets.tex('body_' + n), hair)); }, () => {}))]); this.moves = new Moves(data);
  }
  // Drawn far below in the first pictures, so that no shader has to be built when the first of them steps out of the fog
  init() { const b = this.first = this.make('turning', { seed: 1 }); b.group.position.set(0, -400, 0); b.group.traverse((m) => { m.frustumCulled = false; }); b.update(0); this.seen = 0; }
  always() { if (this.first && ++this.seen > 6) { this.first.group.traverse((m) => { m.frustumCulled = true; }); this.first.remove(); this.first = null; } }

  choose(kind, { look, name, seed }) {
    for (let k = kind; KINDS[k]; k = KINDS[k].like) { const K = KINDS[k], own = K.models.filter((n) => this.models.has(n)), want = this.models.get(look) || this.models.get(K.who?.[name]); if (want) return want; if (own.length) return this.models.get(own[seed % own.length]); }
    return this.models.values().next().value;
  }
  rig(model) { return this.spare.get(model)?.pop() || new Rig(model); }
  keep(rig) { rig.strip(); if (!this.spare.has(rig.model)) this.spare.set(rig.model, []); const s = this.spare.get(rig.model); if (s.length < 6) s.push(rig); else rig.dispose(); }
  // opts: seed, name (a person), look (a model), from (a body that becomes this kind)
  make(kind, o = {}) { if (o.from) return o.from.as(kind); const b = new Body(this, kind, o); this.game.scene.add(b.group); return b; }
}
