// What lies outside: before the doors, along the walls, on the square, at the well and the bridge, along the ways out,
// and the prayer flags. Nobody is told what happened; it can be read from what was dropped and what was blocked.
import * as THREE from 'three';
import { FACE, skin } from './arch-house.js';
import { wheels } from './arch-gompa.js';
import { PLASTIC, CLOTH } from './dress-kit.js';
import { flags } from './dress-flags.js';
import { rng, clamp, lerp, noise3 } from '../core/util.js';

const H = Math.PI / 2, LOW = 0.39;

// A place with a handful of things. u runs along it, v out of it; things stand on the ground and lean with it
class Spot {
  constructor(D, x, z, a, { at = 26, r = 1.2, wall = -0.5 } = {}) { this.D = D; this.x = x; this.z = z; this.a = a; this.wall = wall; this.c = Math.cos(a); this.s = Math.sin(a); this.r = rng(Math.abs(Math.floor(x * 37 + z * 101)) % 99991); this.pile = D.pile({ x, z, r, at }); this.y = D.high(x, z); }
  any() { return this.r() * 6.283; }
  j(k) { return (this.r() - 0.5) * 2 * k; }
  world(u, v) { return [this.x + u * this.c + v * this.s, this.z - u * this.s + v * this.c]; }
  // o: y above the ground, flat: upright on any slope, hard: one bumps into it, else as in Pile.put
  put(id, u, v, ry = 0, { y = 0, flat = false, hard = false, ...o } = {}) {
    const [x, z] = this.world(u, v), yaw = this.a + ry, high = this.D.high, b = this.D.kit.box(id), e = clamp(Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * (typeof o.s === 'number' ? o.s : 1) * 0.4, 0.06, 0.6), c = Math.cos(yaw), q = Math.sin(yaw);
    const h = high(x, z), xp = high(x + c * e, z - q * e), xm = high(x - c * e, z + q * e), zp = high(x + q * e, z + c * e), zm = high(x - q * e, z - c * e), sx = (xp - xm) / (2 * e), sz = (zp - zm) / (2 * e); let base = Math.min(h, xp, xm, zp, zm);
    if (!flat && (o.rx || o.rz)) base = h; else if (!flat && Math.abs(sx) < 0.4 && Math.abs(sz) < 0.4) { base = Math.min(h, (xp + xm) / 2, (zp + zm) / 2); o.rz = Math.atan(sx); o.rx = -Math.atan(sz); }
    if (hard) this.D.stand(this.pile, id, x, base - 0.01 + y, z, yaw, o); else this.pile.put(id, x, base - 0.01 + y, z, yaw, o); return this;
  }
  // at a height measured from the middle of the place, for what is fixed to something
  fix(id, u, v, y, ry = 0, o = {}) { const [x, z] = this.world(u, v); this.pile.put(id, x, this.y + y, z, this.a + ry, o); return this; }
  lean(id, u, { rx = -0.16, gap = 0.17 } = {}) { return this.put(id, u, this.wall + gap, this.j(0.2), { rx, flat: true }); }
  strew(id, n, u, v, spread, o = {}) { for (let i = 0; i < n; i++) { const a = this.any(), d = Math.sqrt(this.r()) * spread; this.put(id, u + Math.cos(a) * d, v + Math.sin(a) * d, this.any(), { ...o, s: 0.85 + this.r() * 0.3 }); } return this; }
  item(type, id, u, v, y, o) { const [x, z] = this.world(u, v); this.D.item(type, id, x, this.D.high(x, z) + y, z, o); return this; }
}

// Small scenes beside the doors ...
const STEP = {
  slippers: (S) => S.put('slipper', -0.12, -0.05, 2.9 + S.j(0.3), { tint: CLOTH.plum }).put('slipper', 0.08, 0.02, 3.2 + S.j(0.3), { tint: CLOTH.plum }).lean('broom', 0.45),
  pail: (S) => S.put('pail', 0.2, 0, S.any(), { tint: PLASTIC.blue }).put('cloth', -0.4, 0.12, S.any()),
  stool: (S) => S.put('stool', 0.1, 0.15, S.any(), { rz: H, y: 0.17 }).put('cup', -0.4, 0.3, S.any(), { rz: H, y: 0.035 }),
  boots: (S) => S.put('boot', -0.15, -0.1, 3.05).put('boot', 0.12, 0.05, S.any(), { rz: H, y: 0.055 }),
  spuds: (S) => S.put('nanglo_spuds', 0.05, 0, S.any()).strew('spud', 4, 0.4, 0.3, 0.22).put('stool', -0.6, 0.05, S.any()),
  tea: (S) => S.put('block', -0.05, -0.05, S.any(), { hard: true }).put('bowl', -0.05, -0.05, 0, { y: 0.4 }).put('kettle', 0.42, 0.08, S.any()),
  basket: (S) => { const ry = 0.4 + S.j(0.4); S.put('doko_down', -0.1, 0, ry).strew('spud', 8, -0.1 + Math.sin(ry) * 0.6, Math.cos(ry) * 0.6, 0.4); },
  cans: (S) => S.put('can', -0.32, -0.08, 0.2, { tint: PLASTIC.blue }).put('can', 0.04, -0.12, -0.3, { tint: PLASTIC.yellow }).put('can', 0.48, 0.12, S.any(), { rz: H, y: 0.14, tint: PLASTIC.white }),
  kindling: (S) => S.put('block', -0.25, 0, S.any(), { hard: true }).put('kindling', 0.3, 0.12, S.any()).put('log', -0.15, 0.5, S.any()),
  leaving: (S) => S.put('duffel', -0.05, 0, 0.2 + S.j(0.3), { hard: true, tint: CLOTH.navy }).put('shoe', 0.6, 0.35, S.any(), { tint: CLOTH.grey }),
  sack: (S) => S.put('sack', -0.25, -0.1, S.any(), { hard: true }).lean('spade', 0.35),
  lantern: (S) => S.put('crate', 0, -0.08, S.j(0.12), { hard: true }).put('lantern', 0.16, -0.08, S.any(), { y: LOW }).put('bowl', -0.2, -0.05, 0, { y: LOW }),
  child: (S) => S.put('ball_flat', 0.25, 0.2, S.any()).put('slipper', -0.25, 0, S.any(), { s: 0.72, tint: CLOTH.red }).put('slipper', -0.05, 0.4, S.any(), { s: 0.72, tint: CLOTH.red }),
};
// ... under the eaves ...
const SIDE = {
  dung: (S) => S.put('dung', 0, 0.02, S.any()).strew('patty', 3, 0.5, 0.25, 0.3).lean('spade', -0.6),
  logs: (S) => S.put('logs', -0.1, -0.05, S.j(0.08), { hard: true }).put('block', 0.7, 0.05, S.any(), { hard: true }).put('kindling', -0.75, 0.2, S.any()),
  baskets: (S) => S.put('doko_wood', -0.35, -0.05, S.any(), { hard: true }).put('doko', 0.2, 0, S.any(), { hard: true }).put('nanglo', 0.75, 0.05, S.any()),
  cans: (S) => S.put('jerry', -0.35, -0.12, 0.1).put('can', 0.05, -0.05, 0.4, { tint: PLASTIC.green }).put('can', 0.4, 0.05, -0.2, { tint: PLASTIC.blue }),
  sacks: (S) => S.put('sack_low', -0.15, -0.08, 0.05, { hard: true }).put('sack_low', 0, -0.05, 0.35, { y: 0.19 }).put('sack', 0.68, -0.1, S.any(), { hard: true }),
  ladder: (S) => S.lean('ladder', -0.2, { rx: -0.22, gap: 0.6 }).lean('hoe', 0.55),
  crate: (S) => S.put('crate', -0.25, -0.1, 0.08, { hard: true }).put('carton_open', 0.45, -0.05, -0.3),
  buckets: (S) => S.put('bucket', -0.25, -0.05, S.any()).put('pail', 0.2, 0.05, S.any(), { tint: PLASTIC.green }).put('pail', 0.62, -0.05, S.any(), { rz: H, y: 0.145, tint: PLASTIC.yellow }),
  planks: (S) => S.put('planks_lean', -0.1, S.wall + 0.02, 0, { flat: true, hard: true }).lean('pick', 0.65),
  firewood: (S) => S.put('doko_wood', 0.25, -0.05, S.any(), { hard: true }).put('log', -0.3, 0.1, S.any()).put('log', -0.62, -0.1, S.any()),
};
// ... and what people let fall on the ways out
const LOST = {
  shoe: (S) => S.put('shoe', 0, 0, S.any(), { tint: CLOTH.grey }),
  basket: (S) => S.put('doko_down', 0, 0, S.any()).strew('spud', 6, 0.5, 0.3, 0.45),
  bundle: (S) => S.put('bedroll', 0, 0, S.any()).put('cloth', 0.75, 0.3, S.any()),
  bag: (S) => S.put('duffel', 0, 0, S.any(), { tint: CLOTH.ochre }).put('slipper', 0.7, -0.2, S.any(), { tint: CLOTH.ochre }),
  pot: (S) => S.put('pot1', 0, 0, S.any(), { rz: H, y: 0.14 }).put('dekchi_lid', 0.45, 0.2, S.any()),
  can: (S) => S.put('can', 0, 0, S.any(), { rz: H, y: 0.14, tint: PLASTIC.white }),
  crutch: (S) => S.put('crutch', 0, 0, S.any(), { rz: H, y: 0.05 }),
  suitcase: (S) => S.put('suitcase', 0, 0, S.any(), { rx: -H, y: 0.12 }).put('cloth', 0.6, 0.35, S.any()),
  blanket: (S) => S.put('blanket_b', 0, 0, S.any()),
  child: (S) => S.put('ball', 0, 0, S.any()).put('slipper', 0.55, 0.2, S.any(), { s: 0.72, tint: CLOTH.red }),
};
// Draws so that the same scene never comes twice within sight
class Deck {
  constructor(set, seed) { this.kinds = Object.keys(set); this.r = rng(seed); this.left = []; this.used = []; }
  draw(x, z) { if (this.left.length < 3) { const k = [...this.kinds]; for (let i = k.length - 1; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [k[i], k[j]] = [k[j], k[i]]; } this.left.push(...k); } let i = this.left.findIndex((k) => this.used.every((u) => u.k !== k || Math.hypot(u.x - x, u.z - z) > 28)); if (i < 0) i = 0; const [k] = this.left.splice(i, 1); this.used.push({ k, x, z }); return k; }
}

export function dressOutside(D) {
  const V = D.game.village, L = V.layout, plan = (id) => V.plans.find((P) => P.id === id), all = (kind) => L.anchors.filter((A) => A.kind === kind), spot = (A, o) => new Spot(D, A.x, A.z, A.a || 0, o), gompa = V.plans.find((P) => P.gompa), S3 = (x, y, z) => new THREE.Vector3(x, y, z), P0 = S3(0, 0, 0);
  const ways = L.lanes.flatMap((l) => l.pts.map((p) => [p[0], p[1], l.w / 2 + 0.9])); // points along every way, with half its width and some room

  // ---- the houses
  const step = new Deck(STEP, 7), side = new Deck(SIDE, 11);
  for (const A of L.anchors) {
    if (A.kind !== 'doorstep' && A.kind !== 'eaves') continue; const P = plan(A.house); if (!P || P.gompa || P.ruin) continue;
    const dx = A.x - P.x, dz = A.z - P.z, c = Math.cos(P.a), s = Math.sin(P.a), front = A.kind === 'doorstep', S = spot(A, { wall: front ? P.hd - (dx * s + dz * c) : dx * c - dz * s + P.hw });
    if (P.id === 'h3' && !front) S.lean('spade', -0.3).lean('pick', 0.05, { rx: -0.13 }).lean('hoe', 0.4).lean('ladder', -0.9, { rx: -0.2, gap: 0.55 }).item('loot', 'h3_tools', 0.05, S.wall + 0.3, 0.7, { kind: 'tools' }); else (front ? STEP[step.draw(A.x, A.z)] : SIDE[side.draw(A.x, A.z)])(S);
  }
  const wall = (P, pile, id, f, u, v, o = {}, off = 0.025) => { const [, at, n] = FACE[f](P), p = at(u, v, 0); skin(P).warp(p); pile.put(id, p[0] + n[0] * off, p[1], p[2] + n[2] * off, Math.atan2(n[0], n[2]), o); };
  const face = (P) => D.pile({ x: P.x, z: P.z, r: Math.hypot(P.hw, P.hd), at: 38 }, P.x, P.y, P.z, P.a);
  // boards over windows and doors: they waited inside, or somebody shut them in
  for (const id of ['h1', 'h5', 'h9', 'h11', 'h18']) { const P = plan(id), pile = face(P); for (const o of P.open.F) if (o.kind === 'win' && o.v0 < 2) { const id2 = P.seed % 2 ? 'boards' : 'boards_b', b = D.kit.box(id2); wall(P, pile, id2, 'F', (o.u0 + o.u1) / 2, (o.v0 + o.v1) / 2, { s: [(o.u1 - o.u0 + 0.35) / (b.max.x - b.min.x), (o.v1 - o.v0 + 0.25) / (b.max.y - b.min.y), 1] }); } }
  for (const id of ['h13', 'h22']) { const P = plan(id), o = P.open.F.find((q) => q.kind === 'door'); wall(P, face(P), 'boards_door', 'F', P.door.x, o ? o.v0 : 0); }
  const bare = (P, e, w, not = 1e9) => { // a piece of front wall without door, window or firewood, as near to the door as there is one
    const taken = P.open.F.filter((o) => o.v0 < 2.2).map((o) => [o.u0, o.u1]); if (P.pile) taken.push([P.pile[0], P.pile[0] + P.pile[1]]); if (not < 1e8) taken.push([not - 0.3, not + 0.3]);
    for (let d = 0.6; d < 2 * P.hw; d += 0.1) for (const k of [e, -e]) { const u = P.door.x + k * d; if (Math.abs(u) + w / 2 < P.hw - 0.3 && taken.every(([a, b]) => u + w / 2 < a - 0.12 || u - w / 2 > b + 0.12)) return u; } return P.door.x + e * 0.9;
  };
  // marks of claws, and what is left of a jacket on a nail
  for (const [id, what, e, y] of [['h16', 'claw_a', 1, 1.35], ['h24', 'claw_b', -1, 1.2], ['lodge', 'claw_a', -1, 1.45]]) { const P = plan(id), pile = face(P), u = bare(P, e, 0.6); wall(P, pile, what, 'F', u, y); if (id === 'h16') wall(P, pile, 'rag_a', 'F', bare(P, e, 0.5, u), 1.8); }

  // ---- the gate: the notice, a basket dropped just inside
  const g = L.gate, G = new Spot(D, g.x, g.z, g.a, { at: 40, r: 3 }); G.y = Math.max(g.y - 0.4, D.high(...G.world(1.975, 1.7)));
  const bulge = (x, y) => 1.31 + noise3(x * 0.5 + 7, y * 0.6, 0.65) * 0.09, rise = G.y - g.y, front = 1.975; // the masonry bends like this, see arch-sacred.js
  G.fix('plaque', front, bulge(front, 1.5 + rise), 1.28).fix('note_a', front, bulge(front, 1.5 + rise) + 0.037, 1.55).fix('claw_a', -front, bulge(-front, 1.2 + rise) + 0.01, 1.25).put('boot', 0.95, 2.4, 1.2, { rz: H, y: 0.055 }).put('doko_down', -0.5, -2.4, 2.6).strew('spud', 9, -0.2, -2.95, 0.55).item('loot', 'gate_basket', -0.5, -2.4, 0.25, { kind: 'basket' });
  const [nx, nz] = G.world(1.975, 1.35); D.item('note', 'note_gate', nx, G.y + 1.55, nz, { title: 'Notice', text: 'There is a new sickness in the village.\n\nDo not touch the sick.\nShow every bite at once.\n\nHealth Post' });

  // ---- the square: a stall, a porter's load, a fire, the curfew
  const stall = spot(all('stall')[0], { at: 40, r: 2.2 }); stall.put('stall', 0, 0, 0, { flat: true }).put('crate', 1.05, 0.65, 0.35, { hard: true }).item('loot', 'stall_crate', 1.05, 0.65, 0.4, { kind: 'crate' }).put('sack', -0.95, 0.5, 0.4, { hard: true }).fix('bowl', 0.3, -0.4, 0.755);
  { const [x, z] = stall.world(0, -0.28); D.hard(x, z, stall.a, 0.93, 0.28, stall.y, stall.y + 0.76); }
  const load = spot(all('load')[0], { at: 40 }); load.put('doko_load', 0, 0, 0.4, { hard: true }).put('doko_down', 0.95, 0.4, 1.7).strew('spud', 11, 1.6, 0.6, 0.6).put('bedroll', -0.7, 0.35, 0.8);
  const camp = (A, id) => { const S = spot(A, { at: 36, r: 1.6 }); S.put('firepit', 0, 0, S.any()).put('block', -1.0, 0.25, S.any(), { hard: true }).put('block', 0.3, -1.05, S.any(), { hard: true }).put('kettle', 0.75, 0.6, S.any()).item('hearth', id, 0, 0, 0.04, { kind: 'camp' }); return S; };
  camp(all('hearth')[1], 'camp_square').put('stool', 0.95, -0.2, 2.2); camp(all('hearth')[0], 'camp_court');
  const board = new Spot(D, -505.2, 933.9, 0.42, { at: 40 }); board.put('notice', 0, 0, 0, { flat: true, hard: true }).fix('note_b', 0, 0.075, 1.35); { const [x, z] = board.world(0, 0.1); D.item('note', 'note_square', x, board.y + 1.35, z, { title: 'Notice of curfew', text: 'Curfew, 5 pm to 6 am.\n\nNobody outside. Bar your door.\n\nVillage Committee' }); }
  for (const A of all('bench')) if (!A.house) spot(A).put('bench', 0, 0, 0, { hard: true });

  // ---- a barricade across the low lane, broken through from the other side
  const bar = new Spot(D, -514.2, 954.5, H, { at: 40, r: 2.4 });
  bar.put('sack_low', -1.2, 0.05, 0.1, { hard: true }).put('sack_low', -1.1, 0.1, -0.2, { y: 0.19, hard: true }).put('sack_low', -0.85, -0.45, 1.2, { hard: true }).put('door_leaf', -1.15, -0.35, 0.08, { rx: 0.14, flat: true, hard: true }).put('table', 1.12, 0.05, 0.12, { rz: H, y: 0.77, hard: true }).put('bench', 1.05, -0.75, 0.2, { hard: true }).put('doko_down', 0.75, 0.75, 0.9).strew('spud', 5, 0.7, 1.4, 0.35);
  bar.put('plank', 0.1, 0.45, 0.4).put('plank', -0.15, -0.3, -0.6).put('kindling', 0.2, -0.05, 1.1).fix('rag_b', 1.1, 0.44, 1.5, 0.12);

  // ---- the well: a line of cans waiting for water that nobody fetched
  const W = all('well')[0], well = new Spot(D, W.x, W.z, W.a + Math.PI, { at: 40, r: 3 }), tints = [PLASTIC.blue, PLASTIC.yellow, PLASTIC.white, PLASTIC.blue, PLASTIC.green, PLASTIC.yellow]; well.put('trough', 0, -0.8, 0, { flat: true, hard: true });
  { let v = -0.25; tints.forEach((tint, i) => { well.put('can', 1.02 + well.j(0.07) + i * 0.02, v, H + well.j(0.4), i === 4 ? { tint, rz: H, y: 0.14 } : { tint }); v += 0.25 + well.r() * well.r() * 0.3; }); } spot(all('bucket')[0]).put('bucket', 0, 0, 0.6, { rz: H, y: 0.17 });

  // ---- the bridge: the way out is closed
  const [near, over] = all('bridge'), [ax, ay, az] = L.bridge.a, [bx, , bz] = L.bridge.b, away = Math.atan2(ax - bx, az - bz); new Spot(D, near.x, near.z, Math.PI, { at: 40, r: 2 }).put('duffel', -0.4, 0.6, 1.9, { tint: CLOTH.ochre }).put('doko', -1.05, 0.5, 0.3, { hard: true });
  { let best = null, least = 1e9; for (let a = away - 1.3; a < away + 1.3; a += 0.2) for (let d = 1.4; d < 7; d += 0.4) { const x = ax + Math.sin(a) * d, z = az + Math.cos(a) * d, way = Math.min(...ways.map(([X, Z, w]) => Math.hypot(x - X, z - Z) - w)); if (way < -0.5) continue; const cost = Math.abs(D.high(x, z) - ay) * 2 + (Math.abs(D.high(x + 0.5, z) - D.high(x - 0.5, z)) + Math.abs(D.high(x, z + 0.5) - D.high(x, z - 0.5))) * 3 + d * 0.15 + Math.max(0, way) * 0.6; V.collide(P0.set(x, D.high(x, z) + 0.05, z), 0.4, 1.6); if (cost < least && Math.hypot(P0.x - x, P0.z - z) < 0.02) { least = cost; best = [x, z]; } }
    if (best) new Spot(D, best[0], best[1], away + 0.1, { at: 40 }).put('notice', 0, 0, 0, { flat: true, hard: true }).fix('note_c', 0, 0.075, 1.35); }
  spot(over).put('bedroll', 0.3, 0, 0.8).put('shoe', -0.4, 0.5, 2, { tint: CLOTH.grey });

  // ---- the monastery: shoes of everybody who went in, prayer wheels in the porch, the incense burner, a fire in the court
  const M = gompa, porch = D.pile({ x: M.x, z: M.z, r: 6, at: 26 }, M.x, M.y, M.z, M.a, () => 0.55), r = rng(23), pairs = ['slipper', 'shoe', 'slipper', 'boot', 'shoe', 'slipper', 'slipper', 'shoe', 'boot', 'slipper', 'shoe'], shoeTint = [CLOTH.plum, CLOTH.grey, CLOTH.red, null, CLOTH.navy, CLOTH.olive, CLOTH.ochre, CLOTH.grey, null, CLOTH.blue, CLOTH.green];
  let x = M.door.x + M.door.w / 2 + 0.4; pairs.forEach((id, i) => { const k = id === 'slipper' && r() < 0.35 ? 0.74 : 1, o = { s: k, tint: shoeTint[i] || undefined }, w = 0.12 * k, z = M.hd + 0.2 + r() * 0.05, tidy = r() < 0.65; porch.put(id, x, 0.01, z, Math.PI + (r() - 0.5) * 0.2, o); porch.put(id, x + w + (tidy ? 0.005 : r() * 0.05), 0.01, z + (tidy ? 0 : r() * 0.12), Math.PI + (r() - 0.5) * (tidy ? 0.15 : 0.9), o); x += w * 2 + 0.06 + r() * r() * 0.5; });
  porch.put('shoe', -(M.door.w / 2 + 0.7), 0.01, M.hd + 0.6, 2, { tint: CLOTH.grey }).put('broom', -(M.door.w / 2 + 1.6), 0.01, M.hd + 0.2, 0.1, { rx: -0.16 }).put('plaque', -(M.door.w / 2 + 0.6), 1.2, M.hd + 0.01, 0);
  { const [px, pz] = M.at(-(M.door.w / 2 + 0.6), M.hd + 0.1); D.item('note', 'note_gompa', px, M.y + 1.45, pz, { title: 'Chalked on the board by the door', text: 'Come in. Leave your shoes here. We keep the lamps burning.' }); }
  const turning = [0.9, 0, 0, 0.45, 0, 0]; wheels(M).forEach(([wx, wy, wz], i) => { const [X, Z] = M.at(wx, wz); D.wheel(X, M.y + wy, Z, 0.55, turning[i], M.a + i * 2.1); });
  spot(all('incense')[0], { at: 36 }).put('incense', 0, 0, 0, { flat: true, hard: true });

  // ---- washing nobody took in
  for (const [id, seed] of [['h4', 3], ['h20', 8]]) { const A = all('yard').find((q) => q.house === id), S = spot(A, { at: 30, r: 2.6 }), [ax, az] = S.world(-2.2, 0), [bx, bz] = S.world(2.15, 0.1), q = rng(seed), rope = D.strings.rope(S3(ax, D.high(ax, az) + 1.72, az), S3(bx, D.high(bx, bz) + 1.72, bz), 0.14, [0.5, 0.48, 0.42], 0, 8), yaw = Math.atan2(-(bz - az), bx - ax);
    S.put('stake', -2.2, 0, 0, { flat: true, hard: true }).put('stake', 2.15, 0.1, 1, { flat: true, hard: true }); let t = 0.08 + q() * 0.05; for (const what of q() < 0.5 ? ['wash_shirt', 'wash_towel', 'wash_legs', 'wash_sheet'] : ['wash_sheet', 'wash_legs', 'wash_shirt', 'wash_towel']) { const b = D.kit.box(what), w = (b.max.x - b.min.x) / 2 / 4.35; t += w; const p = rope(t); S.pile.put(what, p[0], p[1] - 0.01, p[2], yaw + (q() - 0.5) * 0.08); t += w + 0.02 + q() * 0.08; }
    S.put('cloth', 0.7, 0.55, S.any()); }

  // ---- firewood stacks can be looked through
  for (const id of ['h2', 'h7', 'h13', 'h22']) { const P = plan(id), A = P.pile ? null : all('woodpile').find((q) => q.house === id), [X, Z] = P.pile ? P.at(P.pile[0] + P.pile[1] / 2, P.hd + 0.5) : A ? [A.x, A.z] : P.at(P.hw * 0.5, P.hd + 0.5); D.item('loot', 'wood_' + id, X, D.high(X, Z) + 0.7, Z, { kind: 'wood' }); }

  // ---- lost on the ways out, stone cairns, the poles at the viewpoint
  const lost = new Deck(LOST, 19), pick = rng(31); for (const A of all('road')) if (pick() < 0.28) { const S = new Spot(D, A.x, A.z, A.a, { at: 30 }), e = pick() < 0.5 ? -1 : 1, [X, Z] = S.world(e * (0.9 + pick() * 0.4), 0); LOST[lost.draw(X, Z)](new Spot(D, X, Z, A.a, { at: 30 })); }
  for (const A of all('field')) if (pick() < 0.3) LOST[lost.draw(A.x, A.z)](spot(A, { at: 30 }));
  const aside = (A) => { const V = D.game.village; if (V.distance(A.x, A.z) > 0.5) return A; for (let r = 0.8; r < 3; r += 0.3) for (let i = 0; i < 12; i++) { const x = A.x + Math.cos(i * 0.524) * r, z = A.z + Math.sin(i * 0.524) * r; if (V.distance(x, z) > 0.5 && Math.abs(D.game.hf.at(x, z) - D.game.hf.at(A.x, A.z)) < 0.5) return { ...A, x, z, y: D.game.hf.at(x, z) }; } return A; }; // beside the way, not on it
  for (const B of all('cairn')) { const A = aside(B), S = spot(A, { at: 45 }); S.put(S.r() < 0.55 ? 'cairn_a' : 'cairn_b', 0, 0, S.any(), { s: 0.85 + S.r() * 0.35, hard: true }); }

  // ---- prayer flags
  const string = (x0, y0, z0, x1, y1, z1, F, o) => flags(D.strings, F, S3(x0, y0, z0), S3(x1, y1, z1), o), cloth = (x, z, r2 = 8) => D.pile({ x, z, r: r2, at: 60 });
  // Where a string may come down: not across a way or an open place, not through a wall
  const over2 = (q, x, z) => { const dx = x - q.x, dz = z - q.z, c = Math.cos(q.a), s = Math.sin(q.a); return Math.abs(dx * c - dz * s) < q.w / 2 && Math.abs(dx * s + dz * c) < q.d / 2; }, off = (x, z) => !over2(L.square, x, z) && !over2(L.court, x, z) && ways.every(([X, Z, w]) => Math.hypot(x - X, z - Z) > w);
  const clear = (x0, y0, z0, x1, y1, z1, sag) => { for (let t = 0.4; t < 1.01; t += 0.1) { const x = lerp(x0, x1, t), z = lerp(z0, z1, t), y = lerp(y0, y1, t) - sag * 4 * t * (1 - t), h = D.high(x, z); if (y < h + 0.05 || (y < h + 2.1 && !off(x, z))) return false; P0.set(x, y - 0.3, z); V.collide(P0, 0.15, 0.35); if (Math.hypot(P0.x - x, P0.z - z) > 0.01) return false; } return true; };
  const tie = (S, y0, n, sag, F, o) => { const ends = []; for (let i = 0; i < 80 && ends.length < n; i++) { const a = S.any(), d = 4.2 + S.r() * 2.8, dx = Math.sin(a) * d, dz = Math.cos(a) * d, [X, Z] = S.world(dx, dz), Y = D.high(X, Z) + 0.12; if (ends.some((q) => Math.cos(q - a) > 0.4) || !clear(S.x, y0, S.z, X, Y, Z, sag)) continue; ends.push(a); S.put('stone', dx, dz, S.any()); string(S.x, y0, S.z, X, Y, Z, F, { sag, ...o(ends.length) }); } };
  const C = L.court, corner = (sx, sz) => [C.x + sx * (C.w / 2 - 0.4) * Math.cos(C.a) + sz * (C.d / 2 - 0.4) * Math.sin(C.a), C.z - sx * (C.w / 2 - 0.4) * Math.sin(C.a) + sz * (C.d / 2 - 0.4) * Math.cos(C.a)], pole = V.pole, top = pole.y + pole.high - 0.5, court = cloth(pole.x, pole.z, 14);
  for (const [e, sag] of [[-1, 1.1], [1, 1.3]]) { const [X, Z] = M.at(e * (M.hw + 0.3), M.hd + 0.3); string(pole.x, top, pole.z, X, M.y + M.eave + 0.1, Z, court, { sag, seed: 41 + e, old: 0.3 }); }
  for (const e of [-1, 1]) { const [X, Z] = corner(e, 1), S = new Spot(D, X, Z, C.a, { at: 45 }); S.put('post_high', 0, 0, 0, { flat: true, hard: true }); string(pole.x, top - 0.2, pole.z, X, S.y + 4.05, Z, court, { sag: 1.2, seed: 51 + e, old: 0.55, miss: 0.1 }); }
  { const w = D.game.world.wind || {}, n = Math.hypot(w.x || 0, w.z || 0), dx = n ? w.x / n : 0.9, dz = n ? w.z / n : 0.44, tall = 6.6, y0 = top - 0.6 - tall; court.weave(1, 16, (u, v) => [pole.x + dx * (0.06 + u * 0.44), y0 + v * tall, pole.z + dz * (0.06 + u * 0.44), u * 0.5, v * 40, 0], D.kit.flags + 1, (u, v) => [u, v * tall / 0.6], [1.02, 0.98, 0.9], [-dz, 0, dx]); }
  L.chortens.forEach((c, i) => { const S = new Spot(D, c.x, c.z, c.a || 0, { at: 45, r: 7 }); tie(S, c.y + 3 * (c.k || 1), 3 - (i % 2), 0.35, cloth(c.x, c.z, 7), (k) => ({ seed: 60 + i * 5 + k, old: 0.35 + S.r() * 0.35, miss: 0.08 })); });
  { const F = cloth(g.x, g.z, 8); for (const e of [-1, 1]) for (const d of [7.2, 6.3, 5.4]) { const [X, Z] = G.world(e * d, 0.6), [px, pz] = G.world(e * 2.5, 0), Y = D.high(X, Z) + 1.72; if (!clear(px, g.y + 3.05, pz, X, Y, Z, 0.4)) continue; new Spot(D, X, Z, g.a, { at: 45 }).put('stake', 0, 0, 0, { flat: true, hard: true }); string(px, g.y + 3.05, pz, X, Y, Z, F, { sag: 0.4, seed: 81 + e, old: 0.5 }); break; } }
  { const A = plan('h5'), B = plan('h6'), ends = (P) => [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => { const [X, Z] = P.at(a * (P.hw + 0.25), b * (P.hd + 0.25)); return S3(X, P.y + P.eave - 0.05, Z); }); let best = null; for (const p of ends(A)) for (const q of ends(B)) if (!best || p.distanceTo(q) < best[0].distanceTo(best[1])) best = [p, q]; const F = cloth((best[0].x + best[1].x) / 2, (best[0].z + best[1].z) / 2, 7); flags(D.strings, F, best[0], best[1], { sag: 0.5, seed: 90, old: 0.45 }); }
  { const A = all('flagpole')[1], S = spot(A, { at: 60 }); S.put('post_high', 0, 0, 0, { flat: true, hard: true }); tie(S, S.y + 4.05, 3, 0.5, cloth(A.x, A.z, 8), (k) => ({ seed: 100 + k, old: 0.6, miss: 0.12 })); }
  { const n = Math.hypot(bx - ax, bz - az), ox = -(bz - az) / n * 1.45, oz = (bx - ax) / n * 1.45, ends = [[ax, az], [bx, bz]].map(([X, Z]) => { const S = new Spot(D, X + ox, Z + oz, 0, { at: 45 }); S.put('stake', 0, 0, 0, { flat: true, hard: true }); return S3(X + ox, S.y + 1.72, Z + oz); }); flags(D.strings, cloth((ax + bx) / 2, (az + bz) / 2, 8), ends[0], ends[1], { sag: 0.5, seed: 110, old: 0.4 }); }
}
