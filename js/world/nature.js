// Everything that grows or lies about: trees, bushes, dry grass, boulders and rubble, the dead trees that can fall, and the sticks and stones worth picking up.
import * as THREE from 'three';
import { NEAR, leafPicture, merge, Herd, Quilt, plants, plantShade, stones, stoneShade, far, sight } from './nature-kit.js';
import { Plan, TREES, ROCKS, stand, foot } from './nature-place.js';
import { Ground } from './nature-ground.js';
import { Falls } from './nature-fall.js';
import { rng, smooth, TAU } from '../core/util.js';

const DEAD = ['dead_a', 'dead_b', 'dead_c'], STICKS = ['stick_a', 'stick_b', 'stick_c'], LOW = ['mat_a', 'mat_b', 'scrub_a', 'scrub_b'];
const STONES = 12, APART = 30, m = new THREE.Matrix4(), BLOCK = 8;

export class Nature {
  constructor(game) { this.game = game; this.items = []; this.dead = []; this.things = []; this.fixed = []; this.grid = new Map(); this.push = [0, 0]; game.on('item', () => { this.stale = 2; }); game.on('begin', () => { this.stale = 2; }); }
  async preload() {
    const A = this.game.assets, [dead, pale, green, wood, low, small, trees, bushes, rocks] = await Promise.all([leafPicture('tree_dead'), leafPicture('tree_pale'), leafPicture('tree_green'), leafPicture('tree_wood'), leafPicture('plant_low'), leafPicture('plant_far'), A.model('tree_kit'), A.model('plant_kit'), A.model('rock_kit')]);
    this.stuff = { dead, pale, green, wood, low, small, trees, bushes, rocks, rock: A.tex('rock_set', { clamp: true }), bark: A.tex('tree_bark', { srgb: false }), grain: A.tex('rock_grain', { srgb: false }) };
  }
  init() {
    const { game, stuff: S } = this, { hf, scene, quality } = game, plan = this.plan = new Plan(game), of = (re) => plan.trees.filter((t) => re.test(t.kind)), birch = of(/birch/), green = of(/juniper/), wood = of(/fir|rhodo/), GREEN = Object.keys(TREES).filter((k) => /juniper/.test(k)), WOOD = Object.keys(TREES).filter((k) => /fir|rhodo/.test(k)), one = (list, reach) => Object.fromEntries(list.map((k) => [k, [[k, reach]]]));
    const deadKit = merge(S.trees, DEAD), paleKit = merge(S.trees, ['dead_f', 'birch_b', ...STICKS, 'plate']), greenKit = merge(S.trees, GREEN), woodKit = merge(S.trees, WOOD), lowKit = merge(S.bushes, LOW), stoneKit = merge(S.rocks, [...'abcdef'].flatMap((k) => ['rock_' + k, `rock_${k}_far`, ...(k === 'f' ? [] : [`rock_${k}_tiny`])]).concat('flint', 'flint_far', 'chip', 'stone_a')), depth = plantShade();
    this.bones = new Herd('nature dead trees', deadKit.geometry, plants(S.dead, S.bark), { max: 40, at: deadKit.at, kinds: one(DEAD, 420), shade: 60, depth });
    this.pale = new Herd('nature birches', paleKit.geometry, plants(S.pale, S.bark), { max: birch.length + 230, at: paleKit.at, kinds: { ...one(['birch_b'], NEAR), ...one(['dead_f', 'plate'], 420), ...one(STICKS, 34) }, shade: 60, depth });
    this.wood = new Herd('nature firs', woodKit.geometry, plants(S.wood, S.bark), { max: wood.length || 1, at: woodKit.at, kinds: one(WOOD, NEAR), shade: 60, depth });
    this.green = new Herd('nature junipers', greenKit.geometry, plants(S.green, S.bark), { max: green.length || 1, at: greenKit.at, kinds: one(GREEN, NEAR), shade: 60, depth });
    this.low = new Herd('nature bushes', lowKit.geometry, plants(S.low, S.bark), { max: plan.low.length || 1, at: lowKit.at, kinds: one(LOW, NEAR), shade: 26, depth });
    const steps = Object.fromEntries([...'abcdef'].map((k) => [k, [['rock_' + k, 15], [`rock_${k}_far`, k === 'f' ? 300 : 54], ...(k === 'f' ? [] : [[`rock_${k}_tiny`, 420]])]])); this.rocks = new Herd('nature stones', stoneKit.geometry, stones(S.rock, S.grain), { max: plan.rocks.length + 140, at: stoneKit.at, kinds: { ...steps, flint: [['flint', 26], ['flint_far', 300]], chip: [['chip', 30]], stone: [['stone_a', 36]] }, grow: true, shade: 60, depth: stoneShade() });
    for (const [herd, list] of [[this.pale, birch], [this.green, green], [this.wood, wood], [this.low, plan.low]]) for (const t of list) herd.add(t.kind, stand(hf, m, t.x, t.y, t.z, t.yaw, t.s * t.flip, t.tall, t.s, t.lean), t.own, t.s);
    for (const o of plan.rocks) this.rocks.add(o.kind, plan.matrix(o, m), foot(hf, o.x, o.y, o.z, Math.max(0.4, o.s), o.tone), o.s);
    for (const t of plan.trees) { const r = TREES[t.kind][1] * t.s; this.block(t.x, t.z, r, r, 0, t.y + TREES[t.kind][0] * t.tall * 0.8); }
    for (const o of plan.rocks) { const [, high, a, b] = ROCKS[o.kind], top = o.y + high * o.sy * 0.9; if (top - hf.at(o.x, o.z) > 0.5 && Math.min(o.sx * a, o.sz * b) > 0.28) this.block(o.x, o.z, a * o.sx * 0.86, b * o.sz * 0.86, o.yaw, top); }
    this.far = this.pictures(far(S.small), S.bushes.userData.far, plan); this.falls = new Falls(this, this.bones, this.pale); this.dead = this.falls.list; this.fixed = [...this.flints(), ...this.loose()];
    this.herds = [this.bones, this.pale, this.green, this.wood, this.low, this.rocks]; for (const h of this.herds) scene.add(h.finish()); scene.add(this.far); this.ground = new Ground(this, plants(S.low, S.bark, { end: 33, blend: 9, snow: 0.1 }), this.rocks.material, S.bushes.userData.grass, stoneKit); scene.add(this.ground.mesh, this.ground.bits); this.load();
  }

  // Small pictures of all plants, for the distance. One shape for every square of land
  pictures(material, book, plan) {
    const cells = new Map(), put = (list, reach) => { for (const t of list) { const key = `${Math.floor(t.x / 48)},${Math.floor(t.z / 48)},${reach}`; if (!cells.has(key)) cells.set(key, { reach, list: [] }); cells.get(key).list.push(t); } }; put(plan.trees, 1500); put(plan.low, this.game.quality === 'low' ? 170 : 330);
    const n = plan.trees.length + plan.low.length, g = new THREE.BufferGeometry(), A = (k, a, s, u) => { g.setAttribute(k, new THREE.BufferAttribute(a, s, u)); return a; }, P = A('position', new Float32Array(n * 12), 3), U = A('uv', new Uint16Array(n * 8), 2, true), Z = A('aSize', new Float32Array(n * 16), 4), W = A('aSide', new Float32Array(n * 12), 3), I = new Uint32Array(n * 6), chunks = []; let i = 0;
    for (const c of cells.values()) {
      const start = i * 6; let x = 0, y = 0, z = 0, r = 0, top = -1e9; for (const t of c.list) { x += t.x / c.list.length; y += (t.y + t.tall * 3) / c.list.length; z += t.z / c.list.length; }
      for (const t of c.list) {
        const [a, b] = book[t.kind], v = i * 4; for (let q = 0; q < 4; q++) { const e = q === 1 || q === 2 ? 1 : 0, h = q > 1 ? 1 : 0, o = v + q; P.set([t.x, t.y, t.z], o * 3); U.set([a.uv[e * 2] * 65535, a.uv[1 + h * 2] * 65535], o * 2); Z.set([a.box[e] * t.s * t.flip, b.box[e] * t.s, a.box[2 + h] * t.tall, t.yaw], o * 4); W.set([b.uv[e * 2], b.uv[1 + h * 2], 1 + t.own[2]], o * 3); }
        I.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6); i++; const high = a.box[3] * t.tall; r = Math.max(r, Math.hypot(t.x - x, t.y - y, t.z - z) + high + 2); top = Math.max(top, t.y + high);
      }
      chunks.push({ x, y, z, r, top, start, count: c.list.length * 6, reach: c.reach, from: NEAR - 6 });
    }
    g.setIndex(new THREE.BufferAttribute(I, 1)); const q = new Quilt('nature far plants', g, material, chunks.length); q.chunks = chunks; q.receiveShadow = false; return q;
  }

  // ---- things to pick up. it: the item, parts: what lies there, per: pieces for each one he can take
  show(it, herd, parts, per = 1) { this.things.push({ it, herd, parts, per, n: -1, amount: 1 }); return it; }
  place(items) { // sticks beside a fallen crown
    const { hf } = this.game; for (const it of items) { const r = rng(it.id.split('').reduce((s, c) => s * 31 + c.charCodeAt(0) | 0, 7)); let th = this.things.find((q) => q.it === it); if (!th) { this.show(it, this.pale, Array.from({ length: 8 }, (_, i) => ({ kind: STICKS[(i + (r() * 3 | 0)) % 3], id: this.pale.add('stick_a', m.identity(), [0, 0, 0, 2], 1, true) })), 2); th = this.things[this.things.length - 1]; } const a0 = r() * TAU; th.parts.forEach((p, i) => { const a = a0 + (r() - 0.5) * 1.5 + (i & 1 ? Math.PI : 0), x = it.pos.x + (r() - 0.5) * 0.7, z = it.pos.z + (r() - 0.5) * 0.7, s = 1 + r() * 0.35; this.pale.kind(p.id, p.kind); this.pale.set(p.id, stand(hf, m, x, hf.at(x, z) - 0.015 + i * 0.022, z, a, s, s, s, 1, 0.4), [0, 0, 0.35 + r() * 0.35, 2]); }); th.n = -1; } this.stale = 2;
  }
  flints() { // dark rock that splits into sharp pieces: an outcrop and what has come off it
    const { hf } = this.game, r = rng(91); return hf.village.flint.map((f, i) => {
      const gx = hf.macro(f.x - 2, f.z) - hf.macro(f.x + 2, f.z), gz = hf.macro(f.x, f.z - 2) - hf.macro(f.x, f.z + 2), l = Math.hypot(gx, gz) || 1, dx = l > 0.05 ? gx / l : 0, dz = l > 0.05 ? gz / l : 1, s = 0.62 + r() * 0.26, yaw = Math.atan2(dx, dz) + (r() - 0.5) * 0.5, y = hf.at(f.x, f.z) - 0.1; this.rocks.add('flint', stand(hf, m, f.x, y, f.z, yaw, s, s * (0.85 + r() * 0.3), s, 0.4, 1), foot(hf, f.x, y, f.z, 0.8, 0.1), s); this.block(f.x, f.z, 1.2 * s, 0.85 * s, yaw, y + 1.7 * s);
      const x = f.x + dx * (0.55 + s * 0.85), z = f.z + dz * (0.55 + s * 0.85), parts = Array.from({ length: 9 }, () => { const a = r() * TAU, d = 0.12 + r() * 0.55, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, k = 0.8 + r() * 0.8, Y = hf.at(X, Z) + 0.015; return { kind: 'chip', id: this.rocks.add('chip', stand(hf, m, X, Y, Z, r() * TAU, k, k, k, 0.9, 0.3), foot(hf, X, Y - 0.06, Z, 0.3, 0.6), 1, true) }; });
      return this.show({ type: 'flint', id: 'flint-' + i, pos: new THREE.Vector3(x, hf.at(x, z) + 0.05, z), r: 2.3 }, this.rocks, parts, 3);
    });
  }
  loose() { // stones that fit the hand lie beside the paths, far from each other
    const { hf, village } = this.game, { lanes, spots } = hf.village, r = rng(777), out = [], L = lanes.filter((l) => l.pts.length > 5); for (let k = 0; k < 6000 && out.length < STONES; k++) {
      const l = L[Math.floor(r() * L.length)], j = 1 + Math.floor(r() * (l.pts.length - 2)), a = l.pts[j - 1], b = l.pts[j + 1], dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1, off = (l.w / 2 + 0.45 + r() * 1.5) * (r() < 0.5 ? -1 : 1), x = l.pts[j][0] - dz / d * off, z = l.pts[j][1] + dx / d * off, free = village.distance(x, z);
      if (free < 0.3 || free > 3 || hf.slope(x, z) > 0.65 || hf.mask(x, z, 1) > 0.1 || this.hit(x, z, 0.4) || village.blocked(l.pts[j][0], l.pts[j][2] + 0.5, l.pts[j][1], x, hf.at(x, z) + 0.5, z) || out.some((o) => Math.hypot(o.pos.x - x, o.pos.z - z) < APART) || Object.values(spots).some((s) => Math.hypot(s.x - x, s.z - z) < 4)) continue;
      const y = hf.at(x, z) - 0.012, s = 1.15 + r() * 0.35, it = { type: 'stone', id: 'stone-' + out.length, pos: new THREE.Vector3(x, y + 0.06, z) }; out.push(this.show(it, this.rocks, [{ kind: 'stone', id: this.rocks.add('stone', stand(hf, m, x, y, z, r() * TAU, s, s, s, 0.7, 0.3), foot(hf, x, y - 0.05, z, 0.3, 0.12), 1, true) }]));
    }
    return out;
  }
  lying() { // only as much lies there as he can still take
    const { items } = this.game, fresh = this.stale > 0 && --this.stale === 0; for (const t of this.things) { if (fresh) t.amount = items.amount?.(t.it) ?? 2; const n = t.it.gone || !this.items.includes(t.it) ? 0 : Math.min(t.parts.length, t.amount * t.per); if (n === t.n) continue; t.n = n; t.parts.forEach((p, i) => t.herd.kind(p.id, i < n ? p.kind : null)); }
  }

  // ---- what others call
  block(x, z, a, b, yaw, top) { const R = Math.max(a, b) + 0.9, o = { x, z, a, b, c: Math.cos(yaw), s: Math.sin(yaw), top }; for (let i = Math.floor((x - R) / BLOCK); i <= Math.floor((x + R) / BLOCK); i++) for (let j = Math.floor((z - R) / BLOCK); j <= Math.floor((z + R) / BLOCK); j++) { const k = i * 4096 + j; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(o); } }
  // Pushes a round thing out of stems and boulders: [x, z], always the same array, or null. y: height of its feet; what ends below that is not in the way
  hit(x, z, r, y = -1e9) {
    const L = this.grid.get(Math.floor(x / BLOCK) * 4096 + Math.floor(z / BLOCK)), o = this.push;
    if (L) for (let i = 0; i < L.length; i++) { const b = L[i]; if (y > b.top) continue; const dx = x - b.x, dz = z - b.z, e = Math.hypot((dx * b.c - dz * b.s) / (b.a + r), (dx * b.s + dz * b.c) / (b.b + r)); if (e < 1 && e > 1e-4) { o[0] = dx * (1 / e - 1); o[1] = dz * (1 / e - 1); return o; } }
    for (let i = 0; i < this.dead.length; i++) {
      const t = this.dead[i], dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz); if (d > t.len + 1 || y > t.y + t.len * 0.8) continue; const R = t.thick * 0.8 + r; if (d < R && d > 1e-4 && y < t.y + (t.fallen ? 1 : 9)) { o[0] = dx / d * (R - d); o[1] = dz / d * (R - d); return o; }
      for (const [X, Z, q, top] of t.knots) { const a = x - X, b = z - Z, c = Math.hypot(a, b); if (c < q + r && c > 1e-4 && y < top) { o[0] = a / c * (q + r - c); o[1] = b / c * (q + r - c); return o; } }
    }
    return null;
  }
  fell(tree, dir) { return this.falls.fell(tree, dir); } // lets a dead tree fall towards dir {x, z}, or the way it leans
  save() { return this.falls.save(); }
  load(d) { this.items.length = 0; this.items.push(...this.fixed); for (const it of this.fixed) it.gone = false; this.falls.load(d); this.stale = 2; }
  update(dt) { this.falls.update(dt); }
  always() {
    const { cam, world } = this.game, thick = 1 - smooth(110, 170, world.vis); sight.floor = thick > 0.5 && cam.position.y > world.fogTop + 9 ? Math.round(world.fogTop - 15) : -1e9; this.lying(); this.ground.update(cam.position);
  }
}
