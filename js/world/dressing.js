// What people left behind: the insides of the houses, the things before their doors and along the ways, prayer flags, notices.
// dress-kit.js holds the shapes, dress-rooms.js and dress-out.js say what lies where. Nothing here ever moves by hand, so it is all built once.
import * as THREE from 'three';
import { PropKit, Pile, together } from './dress-kit.js';
import { Strings } from './dress-flags.js';
import { dressRooms } from './dress-rooms.js';
import { dressOutside } from './dress-out.js';
import { Solids } from './arch-solid.js';
import { clamp } from '../core/util.js';

const LABEL = { shelf: 'Search the shelf', chest: 'Search the chest', basket: 'Look into the basket', sack: 'Look into the sack', crate: 'Search the crate', bag: 'Search the bag', wood: 'Look through the firewood', tools: 'Look through the tools' };
const BOX = new THREE.Box3(), TILT = new THREE.Matrix4(), EUL = new THREE.Euler(), V = new THREE.Vector3();
const TURN = 0.55; // radians a second a prayer wheel turns in a fresh wind

export class Dressing {
  constructor(game) { this.game = game; this.items = []; this.solids = new Solids(); this.kit = new PropKit(game.assets); this.strings = new Strings(); this.things = []; this.wheels = []; this.wait = 0; this.seen = new THREE.Vector3(1e9, 0, 0); this.place = new THREE.Matrix4();
    // butter lamps burn on the monastery altar. Fires that are there from the start have to be known before the fires are set up
    const P = game.village.plans.find((q) => q.gompa), [x, z] = P.at(0, 0.85 - (P.hd - P.t)); game.fires.add({ kind: 'lamp', pos: new THREE.Vector3(x, P.y + 0.98, z), a: P.a, n: 9, rows: 2, len: 2.2 });
  }
  preload() { return this.kit.preload(); }
  init() {
    const { hf, village } = this.game; this.high = (x, z) => { const y = hf.at(x, z), d = village.deckAt(x, z, y + 1.5); return d ? Math.max(y, d.y) : y; };
    this.kit.finish(); dressRooms(this); dressOutside(this);
    this.solid = together(this.kit.solid, this.things.map((t) => [t.solid, t.pile.solid]), 'props'); this.solid.castShadow = true; this.thin = together(this.kit.thin, this.things.map((t) => [t.thin, t.pile.thin]), 'cloth'); this.lines = this.strings.mesh(); this.game.scene.add(this.solid, this.thin, this.lines);
    for (const t of this.things) delete t.pile; for (const w of this.wheels) this.turn(w); this.load();
  }

  // ---- for the two files that fill the village
  // a new pile that is drawn while the camera is nearer than `at` metres to its rim
  pile({ x, z, r, at }, ...place) { const pile = new Pile(this.kit, ...place); this.things.push({ x, z, r, at, pile, solid: [], thin: [], shown: false }); return pile; }
  hard(x, z, a, hw, hd, y0, y1) { this.solids.add(x, z, a, hw, hd, y0, y1, { ray: false }); }
  // like Pile.put, but one bumps into it
  stand(pile, id, x, y, z, ry = 0, o = {}) {
    pile.put(id, x, y, z, ry, o); const s = o.s || 1; TILT.makeRotationFromEuler(EUL.set(o.rx || 0, 0, o.rz || 0, 'YXZ')).scale(Array.isArray(s) ? V.fromArray(s) : V.setScalar(s)); const b = BOX.copy(this.kit.box(id)).applyMatrix4(TILT), cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, c = Math.cos(ry), q = Math.sin(ry);
    V.set(x + cx * c + cz * q, y + b.min.y, z - cx * q + cz * c).applyMatrix4(pile.base); this.hard(V.x, V.z, pile.a + ry, (b.max.x - b.min.x) / 2, (b.max.z - b.min.z) / 2, V.y, V.y + b.max.y - b.min.y);
  }
  item(type, id, x, y, z, o = {}) { const it = { type, id, pos: new THREE.Vector3(x, y, z), r: 1.7, ...o }; if (type === 'loot') it.label ||= LABEL[it.kind]; this.items.push(it); return it; }
  // a prayer wheel on its axle. wind: how readily it turns, 0 = stuck
  wheel(x, y, z, light, wind, a) { const pile = this.pile({ x, z, r: 0.3, at: 24 }, 0, 0, 0, 0, () => light); pile.put('wheel_big', 0, 0, 0, 0); this.wheels.push({ x, y, z, wind, a, thing: this.things.at(-1) }); }

  // ---- what others ask
  collide(p, r = 0.38, h = 1.8) { return this.solids.collide(p, r, h); }
  save() { return {}; } // who searched what is remembered by interact.js
  load() { this.wait = 0; this.seen.x = 1e9; }

  turn(w) { this.solid.setMatrixAt(w.thing.solid[0], this.place.makeRotationY(w.a).setPosition(w.x, w.y, w.z)); }
  always(dt) {
    if (!this.solid) return; const { cam, world } = this.game, c = cam.position, k = world.wind?.k || 0; for (const w of this.wheels) if (w.wind && w.thing.shown) { w.a += dt * TURN * w.wind * (0.25 + k) * (0.6 + 0.4 * Math.sin(this.game.clock * 0.31 + w.x)); this.turn(w); }
    if ((this.wait -= dt) > 0 && Math.abs(c.x - this.seen.x) + Math.abs(c.z - this.seen.z) < 2) return; this.wait = 0.2; this.seen.copy(c); const more = 1 + clamp((world.vis - 60) / 120) * 0.8;
    for (const t of this.things) { const show = Math.hypot(t.x - c.x, t.z - c.z) - t.r < t.at * more; if (show === t.shown) continue; t.shown = show; for (const i of t.solid) this.solid.setVisibleAt(i, show); for (const i of t.thin) this.thin.setVisibleAt(i, show); }
  }
}
