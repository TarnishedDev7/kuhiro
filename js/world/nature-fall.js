// The dead trees. Now and then one of them gives way: it creaks, leans, tears its roots out of the ground and comes down along the slope.
import * as THREE from 'three';
import { clamp, lerp, smooth, rng, TAU } from '../core/util.js';

// ---- everything worth tuning
const T = {
  lying: [1, 6, 10, 13],       // these are down already when the game begins
  near: 15, far: 60,           // metres from him: where a tree may fall by itself
  first: [45, 85], gap: [230, 80], again: 7, // seconds until the first one, between two in calm air and in a storm, and until it looks again
  bump: 0.22, shy: 4,          // chance that a tree he runs into gives way, seconds until the next try
  warn: [2.4, 4], call: 1.1,   // seconds of creaking before it leans, when it goes by itself and when it is told to
  down: 4.35, snap: 3.2,       // seconds from the first lean to the ground, and until the stem breaks. The sound is made for exactly this
  bounce: 0.24, crush: 0.72,   // share of the speed that throws it up again; how thick the crown still is afterwards
  hurt: 35, loud: 90,
};
const HIGH = { dead_a: 5.77, dead_b: 5.41, dead_c: 7.09, dead_f: 7.56 }, THICK = { dead_a: 0.36, dead_b: 0.34, dead_c: 0.44, dead_f: 0.13 };
const axis = new THREE.Vector3(), M = new THREE.Matrix4(), A = new THREE.Matrix4(), B = new THREE.Matrix4(), at = { x: 0, y: 0, z: 0 }, between = ([a, b]) => lerp(a, b, Math.random());

export class Falls {
  constructor(nature, bones, pale) {
    this.n = nature; this.game = nature.game; this.roots = pale; const r = rng(311), hf = this.game.hf; let last = '';
    this.list = hf.village.dead.map((q, i) => {
      const fits = (q.len > 7 ? ['dead_c', 'dead_f', 'dead_a'] : q.len > 6.3 ? ['dead_a', 'dead_c', 'dead_b', 'dead_f'] : ['dead_b', 'dead_a']).filter((k) => k !== last), kind = last = fits[Math.floor(r() * fits.length)], s = q.len / HIGH[kind];
      const t = { id: 'dead-' + i, i, x: q.x, z: q.z, y: hf.at(q.x, q.z) - (0.05 + 0.22 * hf.slope(q.x, q.z, 0.6)) * s, a: q.a, len: q.len, kind, s, yaw: r() * TAU, tone: (r() - 0.5) * 0.3, edge: 0.32 * s, thick: THICK[kind] * s, turn: (r() - 0.5) * 0.3, dir: { x: 0, z: 0 }, knots: [], state: 'stand', fallen: false, t: 0 };
      t.items = (q.len > 7.3 ? ['a', 'b'] : ['a']).map((k, j) => ({ type: 'stick', id: `stick-${i}-${k}`, pos: new THREE.Vector3(), r: 2, along: j ? 0.52 : 0.8, side: (i + j) & 1 ? 1 : -1 }));
      t.herd = kind === 'dead_f' ? pale : bones; t.body = t.herd.add(kind, M.identity(), [0, 0, t.tone, -1], 1, true); t.root = kind === 'dead_f' ? -1 : pale.add('plate', M.identity(), [0, 0, 0, 2], 1, true); return t;
    });
    this.wait = 60; this.shy = 0; this.moving = null;
  }
  aim(t, a) { t.a = a; t.dir.x = Math.sin(a); t.dir.z = Math.cos(a); }
  // Puts tree and root plate where they are at this moment. tilt: radians from upright. The tree turns about the edge of its root plate, towards dir. flat: how much of the crown is left
  pose(t, tilt, flat = 1, roll = 0) {
    const { x: dx, z: dz } = t.dir, e = t.edge, f = flat - 1; axis.set(dz, 0, -dx); A.makeRotationAxis(axis, tilt).setPosition(t.x + dx * e, t.y, t.z + dz * e); const lift = smooth(0, 0.35, tilt);
    if (t.root >= 0) { const k = 0.62 * t.s; B.makeRotationY(t.yaw * 1.7).scale(axis.set(k, k, k)).setPosition(-dx * e, (0.12 * lift - 0.46) * k, -dz * e); this.roots.set(t.root, M.multiplyMatrices(A, B)); }
    B.set(1 + f * dx * dx, 0, f * dx * dz, -dx * e, 0, 1, 0, 0, f * dx * dz, 0, 1 + f * dz * dz, -dz * e, 0, 0, 0, 1); M.multiplyMatrices(A, B).multiply(B.makeRotationY(t.yaw + roll)).scale(axis.set(t.s, t.s, t.s)); t.herd.set(t.body, M, [0, 0, t.tone, tilt > 0.02 ? 2 : -1]);
  }
  // how far it can lean over before stem and crown rest on the ground
  rest(t) { const { hf } = this.game, { x, z } = t.dir, y0 = t.y + t.edge; let up = -1.1; for (let u = 1; u < t.len * 0.95; u += 0.5) up = Math.max(up, Math.atan2(hf.at(t.x + x * (u + t.edge), t.z + z * (u + t.edge)) + 0.06 + t.thick * 0.5 + 0.3 * smooth(0.45, 0.9, u / t.len) - y0, u)); return Math.PI / 2 - clamp(up, -1.1, 0.75); }
  point(t, u, tilt, out = at) { const s = Math.sin(tilt) * u, c = Math.cos(tilt) * u; out.x = t.x + t.dir.x * (s + t.edge); out.z = t.z + t.dir.z * (s + t.edge); out.y = t.y + t.edge + c; return out; }
  // Lies still from now on: a stem to walk around, except where it lies across a path, and sticks beside its crown
  settle(t) {
    const { hf, village } = this.game, tilt = this.rest(t); t.state = 'down'; t.fallen = true; this.pose(t, tilt, T.crush, t.turn); t.knots.length = 0;
    if (t.thick > 0.1) for (let u = 0.2; u < t.len * 0.55; u += 0.45) { const p = this.point(t, u, tilt), g = hf.at(p.x, p.z); if (p.y - g < 1.1 && !village.occupied(p.x, p.z, 0.8)) t.knots.push([p.x, p.z, t.thick * 0.6 * (1 - 0.6 * u / t.len), Math.max(p.y, g) + 0.35]); }
    for (const it of t.items) { let { side } = it; for (let k = 0; k < 2; k++) { this.point(t, t.len * it.along, tilt, it.pos); const off = (0.35 + 0.16 * t.len) * side; it.pos.x += t.dir.z * off; it.pos.z -= t.dir.x * off; if (!village.occupied(it.pos.x, it.pos.z, 0.3)) break; side = -side; } it.pos.y = hf.at(it.pos.x, it.pos.z) + 0.05; }
    this.n.place(t.items); if (!this.n.items.includes(t.items[0])) this.n.items.push(...t.items);
  }
  load(d) {
    const { dead } = this.game.hf.village, down = new Map(d?.down || T.lying.map((i) => [i, dead[i].a])); this.moving = null; this.wait = d?.wait ?? between(T.first); this.shy = 0;
    for (const t of this.list) { t.state = 'stand'; t.fallen = false; t.t = 0; t.knots.length = 0; for (const it of t.items) it.gone = false; this.aim(t, down.get(t.i) ?? dead[t.i].a); if (down.has(t.i)) this.settle(t); else this.pose(t, 0); }
  }
  save() { return { down: this.list.filter((t) => t.state === 'down' || t.state === 'fall').map((t) => [t.i, +t.a.toFixed(3)]), wait: Math.round(this.wait) }; }

  // ---- what happens
  fell(t, dir, warn = T.call) {
    if (!t || t.state !== 'stand') return false; if (dir) this.aim(t, Math.atan2(dir.x, dir.z)); if (this.moving) this.settle(this.moving); this.moving = t; t.state = 'creak'; t.t = 0; t.warn = warn; t.end = this.rest(t); t.k = Math.sqrt(1.5 * 9.8 / t.len); this.tell('creak', t); return true;
  }
  tell(type, t) { this.game.emit('tree', { type, x: t.x, y: t.y + 2, z: t.z, tree: t }); }
  update(dt) {
    const g = this.game, p = g.player.pos, k = clamp(g.world.wind.k); if (this.moving) return this.go(this.moving, dt); this.shy -= dt;
    if (this.shy < 0 && g.player.speed > 3.2) for (const t of this.list) if (t.state === 'stand' && Math.hypot(t.x - p.x, t.z - p.z) < t.thick + 0.75) { this.shy = T.shy; if (Math.random() < T.bump * (1 + k)) return void this.fell(t, null, 1.4); g.fires.burst({ x: t.x, y: t.y + 1.2, z: t.z }, 'splinters'); }
    if ((this.wait -= dt) > 0) return; const c = this.list.filter((t) => { const d = Math.hypot(t.x - p.x, t.z - p.z); return t.state === 'stand' && d > T.near && d < T.far; }); if (!c.length || g.player.room) { this.wait = T.again; return; }
    const t = c[Math.floor(Math.random() * c.length)]; this.aim(t, t.a + (Math.random() - 0.5) * 0.4); this.fell(t, null, between(T.warn)); this.wait = lerp(T.gap[0], T.gap[1], k) * (0.6 + Math.random() * 0.8);
  }
  go(t, dt) {
    const g = this.game, was = t.t, now = t.t += dt, past = (s) => was < s && now >= s;
    if (t.state === 'creak') { const f = now / t.warn; this.pose(t, 0.004 * f + 0.005 * Math.sin(now * 27) * Math.sin(now * 6.1) * (0.4 + f)); if (now >= t.warn) { t.state = 'fall'; t.t = 0; this.tell('fall', t); } return; }
    // falling from balance: the exact course of a rod that has stood upright and just begins to go
    const { k, end } = t, speed = 2 * k * Math.sin(end / 2) * T.bounce, pull = Math.max(0.5, k * k * Math.sin(end)), air = 2 * speed / pull; let tilt, flat = 1;
    if (now < T.down) tilt = 4 * Math.atan(Math.tan(end / 4) * Math.exp(k * (now - T.down))) + 0.006 * Math.sin(now * 23) * (now < T.snap ? now / T.snap : 0);
    else { const u = now - T.down, v = u - air; flat = 1 - (1 - T.crush) * (1 - Math.exp(-u * 13)); tilt = end - (u < air ? speed * u - pull * u * u / 2 : 0.02 * Math.exp(-v * 4) * Math.sin(v * 13)); }
    this.pose(t, tilt, flat, t.turn * clamp((now - T.down) * 3));
    for (const s of [0.9, 1.9, 2.6]) if (past(s)) g.fires.burst(this.point(t, 0.3, tilt), 'splinters');
    if (past(T.snap)) { g.fires.burst(this.point(t, 0.2, tilt), 'splinters'); g.fires.burst(this.point(t, -0.3, tilt), 'dust'); }
    if (past(T.down)) this.land(t, tilt); if (past(T.down + air)) this.dust(t, tilt, 0.55, 0.2); if (now > T.down + air + 1.4) { this.moving = null; this.settle(t); }
  }
  // earth flies up along the stem, and the frost that sat in the branches comes off as a white cloud
  dust(t, tilt, from, step) { const { hf, fires } = this.game; for (let u = from; u < 1.02; u += step) { const p = this.point(t, t.len * u, tilt); p.y = hf.at(p.x, p.z) + 0.15; fires.burst(p, 'dust', { x: t.dir.x * 0.5, y: 0.3, z: t.dir.z * 0.5 }); if (u > 0.35) for (const side of [-0.7, 0.7]) fires.burst({ x: p.x + t.dir.z * side, y: p.y + 0.35, z: p.z - t.dir.x * side }, 'snow', { x: t.dir.x * 0.4 + t.dir.z * side, y: 0.5, z: t.dir.z * 0.4 - t.dir.x * side }); } }
  land(t, tilt) {
    const g = this.game, P = g.player; this.dust(t, tilt, 0.2, 0.13); for (const u of [0.45, 0.75]) g.fires.burst(this.point(t, t.len * u, tilt), 'splinters'); const m = this.point(t, t.len / 2, tilt); g.emit('noise', { x: m.x, z: m.z, r: T.loud, kind: 'tree' }); g.tracks.mark('scuff', m.x, m.z, 0.8);
    const under = (p) => { const x = p.x - t.x, z = p.z - t.z, u = x * t.dir.x + z * t.dir.z, v = Math.abs(x * t.dir.z - z * t.dir.x); return u > 0.3 && u < t.len + 0.4 && v < (u > t.len * 0.42 ? 1.25 : 0.7); };
    const d = Math.hypot(P.pos.x - m.x, P.pos.z - m.z); P.shake(clamp(1.1 - d / 42) * 0.8); if (under(P.pos) && !P.room) g.vitals.hurt(T.hurt, 'tree', { x: t.x, y: t.y, z: t.z });
    for (const e of [...g.enemies.list]) if (!e.dead && e.pos && under(e.pos)) e.hurt?.(60, { weapon: 'tree', from: { x: t.x, y: t.y, z: t.z }, heavy: true });
  }
}
