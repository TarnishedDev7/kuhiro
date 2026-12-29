// The village: data/village.json turned into stone, timber and slate, and everything others need to know about it:
// what is solid, what carries, where the rooms, doors and ways are.
import * as THREE from 'three';
import { Kit, ArchMaterials } from './arch-kit.js';
import { plan, outside, shadow, FACE } from './arch-house.js';
import { inside, openingsOf } from './arch-room.js';
import { planGompa, outsideGompa, insideGompa, shadowGompa, pillars, columns } from './arch-gompa.js';
import { ruinWalls, ruinDebris } from './arch-ruin.js';
import { route, pave, stairs, kerbs, stepping, trace, dryWall } from './arch-ground.js';
import { chorten, mani, gate, GATE, bridge, BRIDGE, pole } from './arch-sacred.js';
import { Solids, Decks } from './arch-solid.js';
import { rng, clamp, damp, smooth, lerp } from '../core/util.js';

// ---- everything worth tuning
const T = {
  floor: 0.12,            // floors lie this far above the levelled ground
  near: 40, ground: 34,   // metres within which houses, and the stones on the ground, are drawn in full
  chunk: 22,              // size of the pieces the ground is cut into
  door: { swing: 1.72, speed: 3.2, reach: 1.7 }, // radians, how quickly it follows the hand, metres
};
const AJAR = { h6: 0.55, h15: 0.8, h21: 0.35, h10: 1 }; // doors that stand open when the game begins, and how far
const SHUT = { h1: 'Barred from the inside', h5: 'A padlock, rusted through and through', h9: 'It does not move', h11: 'Barred from the inside', h13: 'Nailed shut', h16: 'It does not move', h18: 'Barred from the inside', h20: 'A padlock. No key', h22: 'Nailed shut', h24: 'It does not move' };

export class Village {
  constructor(game) {
    const map = game.hf.village; this.game = game; this.layout = this.data = map; this.lanes = map.lanes; this.spots = map.spots; this.centre = { x: -506, z: 922 }; this.r = 75;
    this.solids = new Solids(); this.decks = new Decks(game.hf); this.rooms = []; this.doors = []; this.items = []; this.materials = new ArchMaterials(game.assets); this.t = 0; this.wait = 0; this.things = []; this.creak = 4; this.seen = new THREE.Vector3(1e9, 0, 0);
    this.plans = map.houses.map((h) => this.house(h)); this.walls = map.walls.map((w, i) => trace(game.hf, w, i + 1)); for (const P of this.plans) if (P.ruin) this.walls.push(...ruinWalls(game.hf, P));
    this.boundaries(); this.ways(); this.measure();
  }

  // ---------------------------------------------------------------- what is where. All of this is known before anything is drawn
  house(h) {
    const P = h.kind === 'gompa' ? planGompa(h) : plan(h), c = Math.cos(P.a), s = Math.sin(P.a), { hf } = this.game; P.y = h.y + (P.gompa ? 0.36 : P.enter ? T.floor : 0); P.ruin = h.kind === 'ruin';
    P.at = (x, z) => [P.x + x * c + z * s, P.z - x * s + z * c]; P.groundAt = (x, z) => { const q = P.at(x, z); return hf.at(q[0], q[1]) - P.y; }; if (P.ruin) return P;
    const solid = (x, z, hw, hd, y0, y1, o) => { const q = P.at(x, z); return this.solids.add(q[0], q[1], P.a, hw, hd, P.y + y0, P.y + y1, o); }; P.solid = solid; const { hw, hd, t, eave, rise } = P;
    if (!P.enter) solid(0, 0, hw, hd, -1.5, eave); else {
      for (const side of 'FRLB') { // walls with their openings: a window lets looks through, but nobody
        const wide = side === 'F' || side === 'B', half = wide ? hw : hd, sign = side === 'F' || side === 'L' ? 1 : -1, put = (u0, u1, y0, y1, o) => { const u = (u0 + u1) / 2 * sign, l = (u1 - u0) / 2; if (l < 0.01 || y1 - y0 < 0.01) return; if (wide) solid(u, (side === 'F' ? 1 : -1) * (hd - t / 2), l, t / 2, y0, y1, o); else solid((side === 'R' ? 1 : -1) * (hw - t / 2), u, t / 2, l, y0, y1, o); };
        const O = P.open[side].filter((o) => o.kind === 'bars' || o.kind === 'door').sort((a, b) => a.u0 - b.u0); let u = -half; for (const o of O) { put(u, o.u0, -1.5, eave); put(o.u0, o.u1, -1.5, o.v0); if (o.kind === 'bars') put(o.u0, o.u1, o.v0, o.v1, { ray: false }); put(o.u0, o.u1, o.v1, eave); u = o.u1; } put(u, half, -1.5, eave);
      }
      const door = P.at(P.door.x, hd - t / 2), room = { id: P.id, name: P.name || 'A house', x: P.x, z: P.z, a: P.a, y: P.y, hw: hw - t, hd: hd - t, top: P.y + P.h1, door: { x: door[0], y: P.y, z: door[1] }, inside: true, fixed: [] }; this.rooms.push(room); P.room = room;
      const floor = (x, z, w, d, y, o) => { const q = P.at(x, z); return this.decks.plate(q[0], q[1], P.a, w, d, P.y + y, o); }; floor(0, 0, hw - t, hd - t, 0, { room }); floor(P.door.x, hd - t / 2, P.door.w / 2, t / 2 + 0.03, 0, { surface: 'stone', room });
      if (P.gompa) this.porch(P, floor); else floor(P.door.x, hd + 0.3, P.door.w / 2 + 0.2, 0.32, -0.05, { surface: 'stone', sz: -0.2 });
      P.stoop = []; if (!P.gompa) { const drop = -P.groundAt(P.door.x, hd + 1.2), n = drop > 0.36 ? Math.ceil((drop - 0.1) / 0.2) : 0; for (let i = 1; i < n; i++) P.stoop.push({ x: P.door.x, y: -0.08 - (drop - 0.08) * i / n, z: hd + 0.62 + (i - 0.5) * 0.34, w: P.door.w + 0.45 + i * 0.12 }); for (const q of P.stoop) floor(q.x, q.z, q.w / 2, 0.19, q.y, { surface: 'stone' }); } // a house above its lane gets steps
      this.door(P, room, solid);
    }
    if (!P.gompa) { const q = rise / hd; solid(0, 0, hw + P.og, hd + P.oe, eave - 0.12, eave + rise * 0.3); solid(0, 0, hw + P.og, hd * 0.62, eave + rise * 0.3, eave + rise * 0.72); solid(0, 0, hw + P.og, hd * 0.3, eave + rise * 0.72, eave + rise + 0.1 * q); }
    return P;
  }
  porch(P, floor) {
    const { hw, hd, t, porch } = P, F = hd + porch, ix = hw - t; floor(0, hd + porch / 2, ix, porch / 2, 0.01, { surface: 'stone' }); floor(0, F + 0.21, 2.3, 0.21, -0.12, { surface: 'stone' }); floor(0, F + 0.6, 2.3, 0.2, -0.24, { surface: 'stone' });
    for (const e of [-1, 1]) P.solid(e * (hw - t / 2), hd + porch / 2, t / 2, porch / 2, -1.5, P.eave); for (const [x] of pillars) P.solid(x, F - 0.28, 0.15, 0.15, -0.5, 3.3); P.solid(0, F - 0.25, ix, 0.28, 3.05, P.eave); P.solid(0, porch / 2, hw + 0.9, hd + porch / 2 + 0.9, P.eave, P.eave + 1.3); P.solid(0, -0.9, 2.6, 1.8, P.eave + 1.3, 8); void columns;
  }
  door(P, room, solid) {
    const { x, w, h } = P.door, { hd, t } = P, q = P.at(x, hd - t / 2), hinge = P.at(x - w / 2 + 0.06, hd - t + 0.05), id = P.id, d = { id, x: q[0], y: P.y, z: q[1], pos: new THREE.Vector3(q[0], P.y, q[1]), a: P.a, open: false, locked: false, k: 0, room, w, h, hinge, seed: P.seed, sway: 0, side: 1, was: 0 };
    d.solid = solid(x, hd - t + 0.06, w / 2, 0.06, 0, h); this.doors.push(d); room.leaf = d; const at = (y) => new THREE.Vector3(q[0], P.y + y, q[1]);
    this.items.push({ type: 'door', id, pos: at(1.1), r: T.door.reach, door: d });
  }
  boundaries() { // field walls, terraces, ruins, and the sacred things
    const { hf } = this.game, { solids, layout: M } = this;
    for (const w of this.walls) for (let i = 1; i < w.list.length; i++) { const A = w.list[i - 1], B = w.list[i], l = Math.hypot(B.x - A.x, B.z - A.z), half = (Math.max(A.a[0], B.a[0]) + Math.max(A.a[1], B.a[1])) / 2, off = (A.a[0] + B.a[0] - A.a[1] - B.a[1]) / 4, nx = (A.nx + B.nx) / 2, nz = (A.nz + B.nz) / 2; solids.add((A.x + B.x) / 2 + nx * off, (A.z + B.z) / 2 + nz * off, Math.atan2(-(B.z - A.z), B.x - A.x), l / 2 + 0.03, half, Math.min(...A.foot, ...B.foot) - 0.6, (A.top + B.top) / 2 + 0.05); }
    for (const c of M.chortens) { solids.add(c.x, c.z, c.a, 1.16 * c.k, 1.16 * c.k, c.y - 0.5, c.y + 1 * c.k); solids.add(c.x, c.z, c.a, 0.7 * c.k, 0.7 * c.k, c.y + 1 * c.k, c.y + 3.2 * c.k); }
    for (const m of M.mani) solids.add(m.x, m.z, m.a, m.len / 2 + 0.05, 0.86, m.y - 0.5, m.y + 1.25);
    const g = M.gate, G = GATE, c = Math.cos(g.a), s = Math.sin(g.a); for (const e of [-1, 1]) { const x = e * (G.half + G.thick / 2); solids.add(g.x + x * c, g.z - x * s, g.a, G.thick / 2 + 0.04, G.deep + 0.04, g.y - 0.6, g.y + G.high); } solids.add(g.x, g.z, g.a, G.half + G.thick, G.deep, g.y + G.high, g.y + G.high + 1); solids.add(g.x, g.z, g.a, 0.6, 0.6, g.y + G.high + 1, g.y + G.high + 2.6);
    const b = this.span = (([ax, y, az], [bx, , bz]) => ({ x: ax, z: az, y, len: Math.hypot(bx - ax, bz - az), a: Math.atan2(bx - ax, bz - az) }))(M.bridge.a, M.bridge.b), mx = b.x + Math.sin(b.a) * b.len / 2, mz = b.z + Math.cos(b.a) * b.len / 2; this.decks.plate(mx, mz, b.a, BRIDGE.half + 0.05, b.len / 2 + 0.3, b.y - 0.04, { surface: 'wood', kind: 'bridge' });
    for (const e of [-1, 1]) solids.add(mx + Math.cos(b.a) * e * (BRIDGE.half + 0.1), mz - Math.sin(b.a) * e * (BRIDGE.half + 0.1), b.a, 0.06, b.len / 2, b.y - 0.4, b.y + 0.98, { ray: false });
    const p = M.anchors.find((q) => q.kind === 'flagpole'); this.pole = { x: p.x, z: p.z, y: hf.at(p.x, p.z), high: 11.5 }; solids.add(p.x, p.z, M.court.a, 0.85, 0.85, this.pole.y - 0.4, this.pole.y + 0.28, { ray: false }); solids.add(p.x, p.z, M.court.a, 0.6, 0.6, this.pole.y - 0.4, this.pole.y + 0.6); solids.add(p.x, p.z, 0, 0.1, 0.1, this.pole.y, this.pole.y + 11);
  }
  ways() { // paved ground
    const M = this.layout, rect = (q) => { const c = Math.cos(q.a), s = Math.sin(q.a); return { ...q, c, s, holds: (x, z, m = 0) => { const dx = x - q.x, dz = z - q.z; return Math.abs(dx * c - dz * s) < q.w / 2 + m && Math.abs(dx * s + dz * c) < q.d / 2 + m; } }; };
    this.square = rect(M.square); this.court = rect(M.court); for (const q of [this.square, this.court]) this.decks.plate(q.x, q.z, q.a, q.w / 2 - 0.1, q.d / 2 - 0.1, q.y + 0.045, { surface: 'stone', kind: 'slab' });
    for (const l of M.lanes) if (l.kind !== 'mud') this.decks.strip(l.pts, l.w, l.kind === 'steps' ? 0.09 : 0.05, { kind: l.kind });
  }
  // How far every place is from anything built, on a grid of one metre. Plants and rocks keep away from it.
  measure() {
    const M = this.layout, n = this.dn = M.size, [x0, z0] = M.origin, D = this.near = new Float32Array(n * n).fill(9), R = 8;
    const stamp = (ax, az, bx, bz, dist) => { for (let j = Math.max(0, Math.floor(az - R - z0)); j <= Math.min(n - 1, Math.ceil(bz + R - z0)); j++) for (let i = Math.max(0, Math.floor(ax - R - x0)); i <= Math.min(n - 1, Math.ceil(bx + R - x0)); i++) { const d = dist(x0 + i, z0 + j), k = j * n + i; if (d < D[k]) D[k] = d; } };
    const seg = (a, b, w) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz || 1; stamp(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), (x, z) => { const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - w; }); };
    const box = (q, hw, hd) => { const c = Math.cos(q.a), s = Math.sin(q.a), r = Math.hypot(hw, hd); stamp(q.x - r, q.z - r, q.x + r, q.z + r, (x, z) => { const dx = x - q.x, dz = z - q.z, u = Math.abs(dx * c - dz * s) - hw, v = Math.abs(dx * s + dz * c) - hd; return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0); }); };
    for (const h of M.houses) box(h, h.w / 2 + 0.7, h.d / 2 + 0.7); for (const q of [M.square, M.court]) box(q, q.w / 2, q.d / 2); for (const c of M.chortens) box(c, 1.6 * c.k, 1.6 * c.k); for (const m of M.mani) box(m, m.len / 2 + 0.5, 1.2); box(M.gate, 3.2, 1.8);
    for (const l of M.lanes) for (let i = 1; i < l.pts.length; i++) seg(l.pts[i - 1], l.pts[i], l.w / 2); for (const w of this.walls) for (let i = 1; i < w.list.length; i++) seg([w.list[i - 1].x, w.list[i - 1].z], [w.list[i].x, w.list[i].z], 0.45); const b = M.bridge; seg([b.a[0], b.a[2]], [b.b[0], b.b[2]], 1.6);
  }

  // ---------------------------------------------------------------- what others ask
  // pushes a standing body (feet at p) out of walls. True when it touched one
  collide(p, r = 0.38, h = 1.8) { return this.solids.collide(p, r, h); }
  blocked(ax, ay, az, bx, by, bz) { return this.solids.cast(ax, ay, az, bx, by, bz) < 1; }
  // how much of the way from a to b is free of walls, 1 = all of it
  cast(ax, ay, az, bx, by, bz) { return this.solids.cast(ax, ay, az, bx, by, bz); }
  deckAt(x, z, y) { return this.decks.at(x, z, y); }
  roomAt(x, z, y) { for (const q of this.rooms) { const dx = x - q.x, dz = z - q.z; if (dx * dx + dz * dz > 90) continue; const c = Math.cos(q.a), s = Math.sin(q.a); if (Math.abs(dx * c - dz * s) <= q.hw && Math.abs(dx * s + dz * c) <= q.hd && y > q.y - 0.6 && y < q.top) return q; } return null; }
  // metres to the next thing that was built, up to 9
  distance(x, z) { const n = this.dn, [x0, z0] = this.layout.origin, a = x - x0, b = z - z0; if (a < 0 || b < 0 || a >= n - 1 || b >= n - 1) return 9; const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = j * n + i, D = this.near; return lerp(lerp(D[k], D[k + 1], u), lerp(D[k + n], D[k + n + 1], u), v); }
  occupied(x, z, r = 0) { return this.distance(x, z) < r; }

  // ---------------------------------------------------------------- building it
  init() {
    const { scene, interact } = this.game, M = this.materials; M.finish(); const out = [], inner = [], sun = new Kit(); this.leaf = [];
    for (const P of this.plans) {
      const near = new Kit().place(P.x, P.y, P.z, P.a), far = new Kit().place(P.x, P.y, P.z, P.a), thing = { x: P.x, z: P.z, r: Math.hypot(P.w, P.d) / 2, at: T.near, near: [], far: [], inside: [] }; this.things.push(thing); if (P.ruin) { ruinDebris(near, P); out.push([thing.near, near]); continue; }
      const base = Math.min(...[-1, 1].flatMap((e) => [-1, 1].map((f) => P.groundAt(e * P.w / 2, f * P.d / 2)))); sun.place(P.x, P.y, P.z, P.a);
      if (P.gompa) { outsideGompa(near, P, false); outsideGompa(far, P, true); shadowGompa(sun, P); } else { outside(near, P, base); outside(far, P, base, true); shadow(sun, P, base); } out.push([thing.near, near], [thing.far, far]);
      if (P.pile) P.solid(P.pile[0] + P.pile[1] / 2, P.hd + 0.3, P.pile[1] / 2, 0.32, -0.5, 1.3, { ray: false }); if (P.bench) P.solid(P.bench, P.hd + 0.27, 0.86, 0.24, -0.5, 0.45);
      if (P.enter) { const k = new Kit().place(P.x, P.y, P.z, P.a), { solids, hearth } = (P.gompa ? insideGompa : inside)(k, P); inner.push([thing.inside, k]); P.room.fixed = solids; if (hearth) { const q = P.at(...hearth); P.room.hearth = { x: q[0], y: P.y + 0.06, z: q[1] }; } for (const s of solids) P.solid(s.x, s.z, s.hw, s.hd, s.y0, s.y1, { ray: s.y1 > 1.5 && !s.thin }); const leaf = new Kit(); leafOf(leaf, P.room.leaf); inner.push([this.leaf, leaf]); P.room.leaf.thing = thing; }
    }
    this.lay(out, sun); this.outer = batch(M.out, out); this.outer.receiveShadow = true; this.inner = batch(M.in, inner); this.inner.receiveShadow = true; this.doors.forEach((d, i) => { d.leaf = this.leaf[i]; });
    const s = this.sun = sun.mesh(M.shadow, { cast: true, bare: true, name: 'village shadow' }), g = s.geometry; s.frustumCulled = false; s.onBeforeRender = () => { g.drawRange.count = 0; }; s.onBeforeShadow = () => { g.drawRange.count = Infinity; }; scene.add(this.outer, this.inner, s);
    for (const [id, words] of Object.entries(SHUT)) { const P = this.plans.find((q) => q.id === id), q = P.at(P.door.x, P.hd); this.items.push({ type: 'door', id, pos: new THREE.Vector3(q[0], P.y + 1.1, q[1]), r: T.door.reach, shut: words }); }
    interact.handle('door', { label: (it) => (it.shut ? 'Try the door' : it.door.open ? 'Close' : 'Open'), can: (it) => it.shut || (it.door.locked ? 'Locked' : true), use: (it) => this.swing(it.door, !it.door.open) });
    this.load();
  }
  lay(out, sun) { // walls, paving, stairs and all that stands along the ways, cut into square pieces
    const { hf } = this.game, M = this.layout, cells = new Map(), pick = (kind) => (x, z) => { const i = Math.floor(x / T.chunk), j = Math.floor(z / T.chunk), id = i + ',' + j; let c = cells.get(id); if (!c) { c = { x: (i + 0.5) * T.chunk, z: (j + 0.5) * T.chunk, r: T.chunk * 0.71, at: T.ground, near: [], far: [], inside: [], kits: { near: new Kit(), far: new Kit() } }; cells.set(id, c); } return c.kits[kind]; }, near = pick('near'), far = pick('far');
    for (const w of this.walls) { dryWall(near, hf, w); dryWall(far, hf, w, true); }
    const open = (x, z) => !this.square.holds(x, z, -0.2) && !this.court.holds(x, z, -0.2);
    M.lanes.forEach((l, i) => { const line = route(l.pts), seed = i * 31 + 7; if (l.kind === 'slab') { pave(near, hf, line, l.w, { seed, keep: open }); kerbs(near, hf, line, l.w, seed + 1, open); } else if (l.kind === 'steps') stairs(near, hf, line, l.w, seed); else stepping(near, hf, line, l.w, seed, l.door ? 1.1 : 3.4); });
    const gompa = this.plans.find((P) => P.gompa); for (const [q, size, seed, keep] of [[this.square, 0.82, 5, () => true], [this.court, 0.86, 9, (x, z) => { const dx = x - gompa.x, dz = z - gompa.z; return Math.abs(dx * this.court.c - dz * this.court.s) > gompa.hw || dx * this.court.s + dz * this.court.c > gompa.hd + gompa.porch + 0.2; }]]) { const e = (u) => [q.x + u * q.c, q.z - u * q.s, q.y]; pave(near, hf, route([e(-q.w / 2), e(q.w / 2)]), q.d, { seed, size, keep }); }
    for (const c of cells.values()) { this.things.push(c); out.push([c.near, c.kits.near], [c.far, c.kits.far]); delete c.kits; }
    const lone = (x, y, z, a, r, near, far) => { const c = { x, z, r, at: 30, near: [], far: [], inside: [] }; this.things.push(c); for (const [list, make] of [[c.near, near], [c.far, far]]) { const k = new Kit().place(x, y, z, a); make(k); out.push([list, k]); } sun.place(x, y, z, a); };
    M.chortens.forEach((c, i) => { lone(c.x, c.y, c.z, c.a, 2, (k) => chorten(k, i + 4, c.k), (k) => chorten(k, i + 4, c.k)); sun.finish(); sun.box(0, 0.5 * c.k, 0, 2.1 * c.k, 1.4 * c.k, 2.1 * c.k); sun.box(0, 1.9 * c.k, 0, 1.2 * c.k, 1.6 * c.k, 1.2 * c.k); }); M.mani.forEach((m, i) => { lone(m.x, m.y, m.z, m.a, m.len / 2, (k) => mani(k, m.len, i + 21), (k) => mani(k, m.len, i + 21, true)); sun.box(0, 0.5, 0, m.len, 1.3, 1.2); });
    const g = M.gate; lone(g.x, g.y, g.z, g.a, 3, (k) => gate(k, 11), (k) => gate(k, 11)); for (const e of [-1, 1]) sun.box(e * (GATE.half + GATE.thick / 2), 1.6, 0, GATE.thick, 4, GATE.deep * 2); sun.box(0, GATE.high + 0.5, 0, 5.4, 0.8, 3); const b = this.span; lone(b.x, b.y, b.z, b.a, b.len, (k) => bridge(k, b.len, 3), (k) => bridge(k, b.len, 3)); sun.box(0, -0.1, b.len / 2, 2, 0.1, b.len); const p = this.pole; lone(p.x, p.y, p.z, M.court.a, 1, (k) => pole(k, p.high, 5), (k) => pole(k, p.high, 5));
  }

  // ---------------------------------------------------------------- doors
  // Opens or closes a door, by whoever. A door is not shut on somebody who stands in it.
  swing(d, open) {
    if (d.locked && open) return false; const g = this.game, near = (p) => Math.hypot(p.x - d.x, p.z - d.z) < 0.85 && Math.abs(p.y - d.y) < 2; if (!open && [...g.enemies.list, ...g.survivors.list].some((e) => near(e.pos))) return false;
    d.open = open; d.solid.on = !open; if (!open && near(g.player.pos)) d.solid.on = false; g.emit('door', { open, x: d.x, y: d.y, z: d.z, door: d }); g.emit('noise', { x: d.x, z: d.z, r: 9, kind: 'door' }); return true;
  }
  save() { return { doors: Object.fromEntries(this.doors.map((d) => [d.id, d.open ? 1 : 0])) }; }
  load(s) { for (const d of this.doors) { d.open = s?.doors?.[d.id] !== undefined ? !!s.doors[d.id] : !!AJAR[d.id]; d.solid.on = !d.open; d.wide = AJAR[d.id] || 1; d.k = d.open ? d.wide : 0; d.sway = 0; } this.wait = 0; if (this.inner) this.hang(1); }
  hang(dt) { // the leaves: on their way, or moving a little in the wind
    const w = this.game.world.wind; for (const d of this.doors) {
      const want = d.open ? d.wide : 0; d.k = damp(d.k, want, T.door.speed, dt); if (!d.solid.on && !d.open) { const p = this.game.player.pos; if (Math.hypot(p.x - d.x, p.z - d.z) > 0.85) d.solid.on = true; }
      const gust = d.open ? Math.sin(this.t * 0.9 + d.seed) * Math.sin(this.t * 0.37 + d.seed * 2) * (0.03 + 0.16 * clamp(w?.k || 0)) : 0; d.sway = damp(d.sway, gust, 2, dt); const a = d.a + (clamp(d.k + d.sway, 0, 1.12)) * T.door.swing; if (Math.abs(a - d.was) < 1e-4) continue; d.was = a; m4.makeRotationY(a).setPosition(d.hinge[0], d.y, d.hinge[1]); this.inner.setMatrixAt(d.leaf, m4);
    }
  }

  // ---------------------------------------------------------------- every frame
  update(dt) { // somewhere an open door complains
    if ((this.creak -= dt) > 0) return; const p = this.game.player.pos, k = this.game.world.wind?.k || 0; this.creak = lerp(22, 6, clamp(k)) * (0.6 + Math.random()); const d = this.doors.filter((q) => q.open && Math.hypot(q.x - p.x, q.z - p.z) < 32)[0]; if (d && k > 0.12) { d.sway += 0.05; this.game.emit('door', { creak: true, open: true, x: d.x, y: d.y, z: d.z, door: d }); }
  }
  always(dt) {
    this.t += dt; if (!this.outer) return; this.hang(dt); const { cam, world, picture } = this.game, c = cam.position, e = this.seen; if ((this.wait -= dt) > 0 && Math.abs(c.x - e.x) + Math.abs(c.z - e.z) < 3) return; this.wait = 0.15; e.copy(c); const far = Math.min(picture?.fog?.reach(c.y) ?? 400, 420), clear = clamp((world.vis - 60) / 120), more = 1 + clear * 0.8;
    for (const o of this.things) { const d = Math.hypot(o.x - c.x, o.z - c.z) - o.r, seen = d < far, near = seen && d < o.at * more; if (o.seen === seen && o.shown === near) continue; o.seen = seen; o.shown = near; const q = near || !o.far.length ? seen : false; for (const i of o.near) this.outer.setVisibleAt(i, q); for (const i of o.far) this.outer.setVisibleAt(i, seen && !near); for (const i of o.inside) this.inner.setVisibleAt(i, near); }
    for (const d of this.doors) if (d.lit !== d.thing.shown) { d.lit = d.thing.shown; this.inner.setVisibleAt(d.leaf, d.lit); }
  }
}
const m4 = new THREE.Matrix4();

// Many meshes of one material, drawn in one go. Every one of them can be shown and hidden by itself.
function batch(material, list) {
  const full = list.filter(([, k]) => k.count > 0), geo = full.map(([, k]) => k.geometry()), nv = geo.reduce((s, g) => s + g.attributes.position.count, 0), ni = geo.reduce((s, g) => s + g.index.count, 0), b = new THREE.BatchedMesh(full.length, nv, ni, material); m4.identity();
  full.forEach(([ids], i) => { const id = b.addInstance(b.addGeometry(geo[i])); b.setMatrixAt(id, m4); b.setVisibleAt(id, false); ids.push(id); geo[i].dispose(); }); b.frustumCulled = false; b.matrixAutoUpdate = false; b.name = 'village'; return b;
}
// a door of old planks. It hangs at the origin and reaches along +x
function leafOf(k, d) {
  const r = rng(d.seed), w = d.w - 0.13, h = d.h - 0.14, n = 5; k.finish({ moss: (x, y, z, mx, ny, mz, nx, nz) => (nz > 0.5 ? 0.62 : 0.24), wet: (x, y) => 0.5 * (1 - smooth(0, 0.45, y)) }); const g = 0.6 + r() * 0.25;
  for (let i = 0; i < n; i++) { const t = g * (0.85 + r() * 0.3); k.use('wood_plank', [t, t * 0.97, t * 0.92]); k.box((i + 0.5) * w / n, 0.03 + h / 2 + (r() - 0.5) * 0.02, 0, w / n - 0.008, h + (r() - 0.5) * 0.03, 0.045, { r, j: 0.004, u0: Math.floor(r() * 5) * 0.2 + 0.01 }); }
  k.use('wood_beam', g * 0.8); for (const y of [0.35, h * 0.55, h - 0.25]) k.box(w / 2, y, -0.04, w - 0.06, 0.12, 0.04, { r, j: 0.02, along: 'x' }); k.use('roof_rust', 0.5); for (const e of [-1, 1]) k.box(w - 0.12, 1.08, e * 0.035, 0.05, 0.16, 0.025, { r }); void FACE; void openingsOf;
}
