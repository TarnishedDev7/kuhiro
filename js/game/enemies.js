// The infestation: who stands where, who may strike, when the next one comes. One of them is enemy-one.js, what it wants is enemy-minds.js.
import * as THREE from 'three';
import { clamp, damp, lerp, angDiff, smooth } from '../core/util.js';
import { soft } from '../core/shared.js';
import { Enemy, rnd } from './enemy-one.js';
import { MINDS, HUNTING } from './enemy-minds.js';
import { Nav, LANE, LEDGE, ROOM, WIDE } from './enemy-nav.js';

// ================================================================== EVERY NUMBER OF THE INFESTATION
// Pairs are the least and the most, in seconds or metres
const RULES = {
  active: 4, strikers: 2, lying: 8,              // so many are after him at most, so many strike at once, so many dead stay on the ground
  turning: 14,                                   // people who still stand where they lived
  quiet: { secs: 120, r: 95 },                   // for this long nothing is hostile so near to the start
  turned: { day: 3, night: 4, gap: [100, 170], far: [62, 108] }, // how many roam, how long until another one comes, how far away it appears
  ring: { day: [44, 70], night: [25, 42], calm: [58, 88] },      // how near to him they roam
  scent: { day: [70, 120], night: [35, 70] },    // time between two of them finding his trail
  nerve: 1 / 16,                                 // a second: how fast a turned one grows bold
  calm: { day: [35, 65], night: [18, 36] },      // time without an attack after a fight
  din: { fade: 0.011, step: 0.0125 },            // how fast noise is forgotten, and what one running step adds
  old: { gap: 480, first: 240, deep: [22.5, 4], high: 232, stay: 75, night: 1 / 70 }, // seconds between two visits; the hours it walks; the upper path, and how long he may be on it (the view itself is left in peace); chance a second at night
};
const STRIKING = new Set(['charge', 'attack', 'grab']);
const FEAR = { attack: 1, grab: 1, charge: 1, circle: 0.8, door: 0.8, reel: 0.8, getup: 0.8, down: 0.6, stalk: 0.55, retreat: 0.5, investigate: 0.4, search: 0.35, listen: 0.25, turn: 0.7 }; // how much each state frightens
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), range = (r, night) => rnd(...(night ? r.night : r.day));

export class Enemies {
  constructor(game) { this.g = game; this.nav = new Nav(game); this.minds = MINDS; this.list = []; this.pool = { turning: [], turned: [], old: [] }; this.posts = []; this.gates = new Map(); this.trees = []; this.frame = 0; this.vis = 40; this.show = 56; this.top = 214; this.edge = this.dim = 1; this.reset(); }
  reset(d = {}) { Object.assign(this, { threat: 0, t: 0, din: 0, calm: 0, fight: 0, lull: 0, again: 60, scent: 150, oldT: 0, high: 0, slow: 0, night: 0, pace: 0, giant: null, mute: false, caller: null }, d); }

  async init() {
    const g = this.g; this.nav.survey(); await this.nav.build(() => new Promise((r) => setTimeout(r, 0))); const s = g.village.spots; this.start = s.start; this.refuge = s.gompa; this.posts = places(this);
    for (const q of this.nav.gates) if (q.room) this.gates.set(q.room, { x: q.x, z: q.z, ax: this.nav.X(q.a), az: this.nav.Z(q.a) });
    this.any = (c) => !(this.nav.tag[c] & ROOM) && this.nav.part[c] === this.nav.main && Math.hypot(this.nav.X(c) - this.refuge.x, this.nav.Z(c) - this.refuge.z) > 19; this.free = (c) => this.nav.Y[c] < this.top && this.any(c); // only the old one leaves the fog this.ledge = (c) => (this.nav.tag[c] & LEDGE) !== 0 && this.free(c);
    this.props = props(g); for (const p of this.posts) this.pool.turning.push(this.body('turning', p.seed)); for (let i = 0; i < RULES.turned.night; i++) this.pool.turned.push(this.body('turned', 500 + i)); this.pool.old.push(this.body('old', 900)); // so nobody has to be made while he runs
    g.on('noise', (d) => this.heard(d)); g.on('tree', (d) => { if (d.type !== 'fall') return; this.heard({ x: d.x, z: d.z, r: 75, kind: 'tree' }); this.trees.push({ x: d.x, z: d.z, t: 3 }); });
  }

  // ---- what others call
  spawn(kind, x, z, o = {}) { // from: the body of a survivor who turns. It is taken over and removed here
    if (!MINDS[kind] || !this.nav.n) return null; const old = o.from, a = old?.group ? old.group.rotation.y + Math.PI : o.a, e = new Enemy(this, kind, x, z, { ...o, a, y: o.y ?? old?.group?.position.y, name: o.name ?? old?.name ?? old?.opts?.name });
    e.home = { x, z }; this.list.push(e); e.dist = far(e.pos, this.g.player.pos); if (kind === 'old') { this.route(e); this.giant = e; } if (old) { if (e.body !== old) old.remove?.(); e.set('turn'); } else e.set('routine'); return e;
  }
  nearest(pos) { let best = null, low = Infinity; for (const e of this.list) { if (e.dead) continue; const d = far(e.pos, pos); if (d < low) { low = d; best = e; } } return best; }
  path(from, to) { return this.nav.ready ? this.nav.find(from, to) : null; } // points { x, y, z }, at a door also its gate
  clear() { for (const e of this.list) e.remove(); this.list.length = 0; this.giant = null; this.threat = 0; }

  save() { const { t, din, calm, again, scent, oldT } = this; return { t, din, calm, again, scent, oldT, list: this.list.filter((e) => e.kind !== 'old' || e.dead).map((e) => e.save()) }; }
  load(d) {
    this.clear(); this.trees.length = 0; const { list, ...rest } = d || {}; this.reset(rest); this.weather(); if (list) for (const s of list) this.restore(s); else this.settle();
  }
  restore(s) {
    const e = this.spawn(s.k, s.x, s.z, { y: s.y, a: s.a, seed: s.seed, name: s.name, look: s.look, post: this.posts.find((p) => p.id === s.post) }); if (!e) return; e.hp = s.hp; e.rose = s.rose || 0; if (!s.dead) { if (e.hp <= 0) e.hp = 1; return; }
    e.hp = 0; e.dead = e.down = true; e.state = 'dead'; e.t = 99; e.lay = 1; e.act('die_back', { fade: 0, speed: 30, hold: true }); e.body.update(1); e.place(0);
  }
  settle() { // the first morning
    const { yeti } = this.g.diff, n = Math.round(RULES.turning * lerp(1, yeti, 0.5)); for (const p of this.posts.slice(0, n)) { const s = p.steps[0]; this.spawn('turning', s.x, s.z, { a: s.a, y: s.y, seed: p.seed, post: p }); }
    for (let i = this.wanted(); i--;) { const c = this.nav.random(this.g.village.centre.x, this.g.village.centre.z, 25, 95, (k) => this.free(k) && Math.hypot(this.nav.X(k) - this.start.x, this.nav.Z(k) - this.start.z) > 90, 40); if (c >= 0) this.spawn('turned', this.nav.X(c), this.nav.Z(c)); }
  }
  wanted() { return clamp(Math.round((this.night > 0.5 ? RULES.turned.night : RULES.turned.day) * lerp(1, this.g.diff.yeti, 0.7)), 2, 5); }

  // ---- bodies. They are used again
  body(kind, seed, name, from, look) { const b = this.g.bodies.make(kind, { seed, name, from, look }); b.seed0 = seed; b.name0 = name; b.group.visible = false; return b; }
  dress(kind, { seed, name, post, from, look }) {
    const P = this.pool[kind], i = P.findIndex((q) => (look ? q.look0 === look : name ? q.name0 === name : q.seed0 === seed && !q.name0)), b = from ? this.body(kind, seed, name, from) : i >= 0 ? P.splice(i, 1)[0] : P.length && kind !== 'turning' ? P.pop() : this.body(kind, seed, name, null, look);
    b.group.visible = true; b.stop?.(0); b.look?.(null, 0); if (post?.with) { const [make, slot] = post.with; b.held0 = b.attach?.(make === 'broom' ? this.props.broom.clone() : this.props.basket.clone(), slot) || null; } return b;
  }
  undress(e) { const b = e.body; b.held0?.removeFromParent?.(); b.held0 = null; b.stop?.(0); b.group.visible = false; if (this.pool[e.kind].length < 18) this.pool[e.kind].push(b); else b.remove?.(); }

  // ---- what each of them asks
  stand(x, z, y) { const d = this.g.village.deckAt(x, z, y + 0.65), h = this.g.hf.at(x, z); return !d ? h : d.room ? d.y : d.y > h - 0.3 ? Math.max(d.y, h) : h; }
  roomOf(e) { const c = this.nav.cell(e.pos.x, e.pos.z); return c >= 0 && this.nav.tag[c] & WIDE ? null : this.g.village.roomAt(e.pos.x, e.pos.z, e.pos.y + 0.2); }
  quiet() { return this.t < RULES.quiet.secs && far(this.g.player.pos, this.start) < RULES.quiet.r; }
  room(e) { if (e.angry > 0) return true; if (this.quiet()) return false; let n = 0; for (const q of this.list) if (q !== e && HUNTING.has(q.state)) n++; return n < RULES.active; } // is there a place left for one more to hunt him
  may(e) { // is it its turn. Two at once, but only one of the fast ones unless the game is hard
    if (this.giant && this.giant !== e && this.giant.hostile) return false; if (e.kind === 'turned' && e.prey.pos.y > this.top + 2) return false; if (this.lull > 0 && !STRIKING.has(e.state)) return false; let n = 0, fast = 0; for (const q of this.list) if (q !== e && STRIKING.has(q.state)) { n++; if (q.kind === 'turned') fast++; } return n < RULES.strikers && (e.kind !== 'turned' || !fast || this.g.diff.yeti > 1.2);
  }
  rest(secs) { let n = 0; for (const e of this.list) if (e.kind === 'turned' && HUNTING.has(e.state)) n++; this.lull = Math.max(this.lull, secs * (1 + 0.9 * Math.max(0, n - 1))); } // nobody strikes for this long, longer when there are many
  watched(e) { const p = this.g.player; return e.prey === p && e.los && e.dist < this.vis * 0.62 && Math.abs(angDiff(p.yaw, Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z))) < 0.42; } // does he look at it
  at(c) { return c < 0 ? null : { x: this.nav.X(c), z: this.nav.Z(c) }; }
  near(x, z, r, room) { return this.at(this.nav.random(x, z, Math.min(1.5, r * 0.3), r, (c) => room ? this.nav.tag[c] & ROOM : !(this.nav.tag[c] & ROOM))); }
  ring(e, R, turn, behind) { // a place this far from its prey, some way round from where it stands now. Terrace walls to look down from come first
    const q = e.prey.pos, a0 = Math.atan2(e.pos.x - q.x, e.pos.z - q.z), a = behind && e.prey === this.g.player ? a0 + clamp(angDiff(a0, this.g.player.yaw), -turn, turn) : a0 + e.side * turn;
    for (const k of [1, 0.8, 1.2]) { const x = q.x + Math.sin(a) * R * k, z = q.z + Math.cos(a) * R * k; let c = this.nav.nearest(x, z, 3.5, null, this.ledge); if (c < 0) c = this.nav.nearest(x, z, 3.5, null, this.free); if (c >= 0) return this.at(c); }
    e.side = -e.side; return null;
  }
  haunt(e) { // where a roaming one goes next
    const p = this.g.player.pos, R = this.calm > 0 ? RULES.ring.calm : this.night > 0.5 ? RULES.ring.night : RULES.ring.day, { nav } = this; let best = -1, top = -1e9;
    for (let i = 0; i < 5; i++) { const c = nav.random(p.x, p.z, R[0], R[1], this.free, 3); if (c < 0) continue; const s = (nav.tag[c] & LANE ? 0.5 : 0) + (nav.tag[c] & LEDGE ? 0.8 : 0) + Math.random() - Math.hypot(nav.X(c) - e.pos.x, nav.Z(c) - e.pos.z) / 60; if (s > top) { top = s; best = c; } } return this.at(best);
  }
  step(e, next) { // what somebody who is turning does now. At night some of them leave their place
    const P = e.post?.steps; if (!P || (this.night > 0.6 && e.seed % 5 < 2)) { const q = this.near(e.home.x, e.home.z, 18, e.room) || e.pos; return { x: q.x, z: q.z, a: rnd(0, 6.28), t: [2, 7] }; }
    if (next || e.turnAt === undefined) e.turnAt = ((e.turnAt ?? -1) + 1) % P.length; return P[e.turnAt];
  }
  gate(room) { return this.gates.get(room) || null; }
  open(q) { this.mute = true; const done = this.g.village.swing(q.door, true); this.mute = false; return done; }
  call(e) { this.caller = e; this.g.emit('noise', { x: e.pos.x, z: e.pos.z, r: 24, kind: 'yeti' }); this.caller = null; } // its scream brings others
  quake(e, k) { this.g.player.shake(k * (1 - smooth(8, 42, e.dist))); }
  exit() { const p = this.g.player.pos; return this.at(this.nav.random(p.x, p.z, 95, 150, (c) => this.any(c) && this.nav.tag[c] & WIDE, 24)); }
  route(e) { const p = this.g.player.pos, wide = (c) => this.any(c) && (this.nav.tag[c] & (WIDE | LANE)) === (WIDE | LANE); e.route = [[11, 20], [22, 45], [12, 30]].map(([a, b]) => this.at(this.nav.random(p.x, p.z, a, b, wide, 24))).filter(Boolean); } // passes close by him, more than once
  hidden(c) { const p = this.g.player.pos, x = this.nav.X(c), y = this.nav.Y[c] + 1.6, z = this.nav.Z(c); if (p.y > this.top && y < this.top - 5) return true; return Math.hypot(x - p.x, z - p.z) > this.show || this.g.village.blocked(p.x, p.y + 1.9, p.z, x, y, z) || !this.g.hf.clear(p.x, p.y + 1.9, p.z, x, y, z, 3); }
  fallen(e) { if (e === this.giant) this.giant = null; }
  heard({ x, z, r = 10, kind }) {
    if (this.mute || !this.g.live) return; const p = this.g.player, his = Math.hypot(p.pos.x - x, p.pos.z - z) < 3, inside = his ? p.room : this.g.village.roomAt(x, z, this.nav.floor(x, z) + 0.3); if (his && r > 13) this.din = Math.min(1.6, this.din + RULES.din.step * (kind === 'step' ? r / 28 : r / 7));
    for (const e of this.list) if (!e.dead && e !== this.caller) e.hear(x, z, r, kind, inside);
  }

  // ---- every frame
  weather() { const w = this.g.world, out = smooth(w.fogTop - 2, w.fogTop + 9, this.g.player.pos.y); this.vis = lerp(clamp(w.vis, 18, 75), 75, out); this.show = lerp(clamp(w.vis + 4, 28, 240), 240, out); this.top = w.fogTop + 2; // above the fog one sees far
    this.night = w.night || 0; this.dim = lerp(1, 0.8, this.night); this.edge = (1 + 0.2 * this.night) * lerp(1, this.g.diff.yeti, 0.5); }
  update(dt) {
    const p = this.g.player.pos; this.t += dt; this.lull = Math.max(0, this.lull - dt); this.weather(); if ((this.slow -= dt) <= 0) { this.slow = 0.5; this.direct(0.5); }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i]; e.dist = Math.hypot(e.pos.x - p.x, e.pos.z - p.z); if (e.dead) { if (e.t < 5) e.think(dt); continue; }
      if (e.dist < this.show || e.hostile) { e.think(dt + e.owed); e.owed = 0; } else if (e.kind !== 'turning' || e.state !== 'routine' || e.aware > 0.3) { if ((e.owed += dt) > 0.25) { e.think(e.owed); e.owed = 0; } } else e.aware = Math.max(0, e.aware - dt * 0.05); // far away it only exists
      if (e.away) this.vanish(e);
    }
    this.nav.tick(240); this.apart(dt); this.frighten(dt);
  }
  vanish(e) { const i = this.list.indexOf(e); if (i < 0) return; this.list.splice(i, 1); e.remove(); if (e === this.giant) this.giant = null; }
  apart(dt) { // they do not walk through each other
    const L = this.list; for (let i = 0; i < L.length; i++) { const a = L[i]; if (a.down || a.dist > this.show) continue; for (let j = i + 1; j < L.length; j++) { const b = L[j]; if (b.down) continue; const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, R = a.radius + b.radius + 0.15, d = dx * dx + dz * dz; if (d < 1e-6) { a.pos.x += 0.02; continue; } if (!(d < R * R)) continue; const l = Math.sqrt(d), m = Math.min(R - l, 1.6 * dt) / l * 0.5; a.pos.x -= dx * m; a.pos.z -= dz * m; b.pos.x += dx * m; b.pos.z += dz * m; } }
  }
  frighten(dt) {
    let t = 0; for (const e of this.list) { if (e.dead || e.dist > 70) continue; let k = (FEAR[e.state] || 0) * (1 - smooth(8, 46, e.dist)); if (e.kind === 'old') k = Math.max(k, 0.85 * (1 - smooth(14, 62, e.dist))); else if (!k && e.dist < 9) k = 0.12; if (k > t) t = k; } this.threat = damp(this.threat, t, t > this.threat ? 2.5 : 0.4, dt);
  }

  // ---- the director: dread first, then a fight, then time to breathe
  direct(dt) {
    const { g, nav } = this, p = g.player.pos, night = this.night > 0.5, D = g.diff.yeti; this.din = Math.max(0, this.din - RULES.din.fade * dt); this.calm = Math.max(0, this.calm - dt);
    let fight = false, roam = 0, lying = 0, next = null, low = 1e9; for (const e of this.list) { if (e.dead) { lying++; continue; } if (STRIKING.has(e.state)) fight = true; if (e.kind === 'turned') { roam++; if (e.state === 'routine' && e.dist < low) { low = e.dist; next = e; } } if (e.dist < 70) this.quarry(e); }
    if (fight) this.fight = 18; else if (this.fight > 0 && (this.fight -= dt) <= 0) { this.calm = range(RULES.calm, night) / D; for (const e of this.list) if (e.kind === 'turned' && e.hostile && !e.down && e.angry <= 0) e.leave(this.calm * rnd(0.7, 1.1)); } // it is over, they are gone as they came
    this.pace = this.calm > 0 ? 0 : RULES.nerve * (1 + 0.7 * this.night) * D * (g.vitals.sight < 0.5 ? 1.3 : 1);
    if (!this.quiet() && this.calm <= 0 && p.y < this.top && (this.scent -= dt) <= 0) { this.scent = range(RULES.scent, night) / D; if (next) { Object.assign(next.last, { x: p.x + rnd(-6, 6), y: p.y, z: p.z + rnd(-6, 6), t: this.t }); next.aware = 0.72; next.lost = 0; next.set('investigate'); } } // one of them has found his trail
    if (roam >= this.wanted()) this.again = Math.max(this.again, rnd(...RULES.turned.gap) / D); else if ((this.again -= dt) <= 0 && !this.quiet()) { const c = nav.random(p.x, p.z, ...RULES.turned.far, (k) => this.free(k) && this.hidden(k), 20); if (c >= 0) { this.spawn('turned', nav.X(c), nav.Z(c)); this.again = rnd(...RULES.turned.gap) / D; } }
    if (lying > RULES.lying) { let out = null; for (const e of this.list) if (e.dead && e.t > 4 && (!out || (e.dist > this.show && out.dist <= this.show))) out = e; if (out) this.vanish(out); } // the oldest one he cannot see
    for (let i = this.trees.length - 1; i >= 0; i--) { const q = this.trees[i]; if ((q.t -= dt) <= 0) { this.trees.splice(i, 1); nav.redo(q.x, q.z, 9); } } this.visit(dt);
  }
  quarry(e) { // the player, or somebody weaker who is nearer
    const him = this.g.player; let best = him, low = e.dist * (e.prey === him ? 0.85 : 1.1); if (e.angry <= 0) for (const s of this.g.survivors.list) { if (!s.hurt || !s.body || !/follow|wait|flee/.test(s.state)) continue; const d = far(s.pos, e.pos) * (e.prey === s ? 0.8 : 1.15); if (d < 26 && d < low) { low = d; best = s; } }
    if (best !== e.prey) { e.prey = best; e.losT = 0; e.los = false; }
  }
  visit(dt) { // the old one
    const O = RULES.old, { g } = this, p = g.player, h = g.world.hour, deep = h > O.deep[0] || h < O.deep[1]; this.high = p.pos.y > O.high && !p.room && far(p.pos, g.village.spots.view) > 45 ? this.high + dt : Math.max(0, this.high - dt * 2); if (this.giant) { this.oldT = O.gap; return; } if ((this.oldT -= dt) > 0 || this.t < O.first || this.quiet()) return;
    if (!(this.din >= (this.night > 0.5 ? 1 : 1.35) || this.high > O.stay || (deep && Math.random() < O.night * dt * g.diff.yeti))) return; const { nav } = this, c = nav.random(p.pos.x, p.pos.z, 66, 112, (k) => this.any(k) && nav.tag[k] & WIDE && this.hidden(k), 30); if (c < 0) return;
    this.din = this.high = 0; const e = this.spawn('old', nav.X(c), nav.Z(c)); if (e) e.sound('far_call', 0.8);
  }

  always(dt) {
    const { g } = this, m = g.mode; if (!g.live && m !== 'dead') return; if (m === 'dead') { this.nav.tick(240); for (const e of this.list) { if (e.down || e.dist > 30) continue; if (e.hostile && e.state !== 'feed') e.set('feed'); e.think(dt); } } // they go on without him
    const c = g.cam.position; this.frame++;
    for (const e of this.list) {
      const b = e.body, d = Math.hypot(c.x - e.pos.x, c.z - e.pos.z), on = d < this.show + 4; if (b.group.visible !== on) b.group.visible = on; if (!on || (e.dead && e.t > 5)) continue;
      const n = d < 24 ? 1 : d < 48 ? 2 : 3; e.skip += dt; if ((this.frame + e.id) % n) continue; e.animate(e.skip); e.skip = 0; b.lod?.(d);
    }
  }
}

// ================================================================== the places of the day
// Each of them still does one thing, again and again. Everything is measured from what stands in the village.
function places({ g, nav }) {
  const V = g.village, M = V.layout, out = [], A = (kind, house) => M.anchors.find((q) => q.kind === kind && (!house || q.house === house)), lane = (id) => M.lanes.find((l) => l.id === id).pts, main = (c) => nav.part[c] === nav.main;
  const front = (id) => { const h = M.houses.find((q) => q.id === id), d = V.doors.find((q) => q.id === id) || V.items.find((q) => q.type === 'door' && q.id === id); return { x: d ? d.pos.x : h.x, z: d ? d.pos.z : h.z, a: h.a }; }; // the middle of its door
  const off = (q, f, r = 0) => [q.x + Math.sin(q.a) * f + Math.cos(q.a) * r, q.z + Math.cos(q.a) * f - Math.sin(q.a) * r]; // f metres out from the wall, r along it
  const step = ([x, z], o, tx, tz) => { const c = nav.nearest(x, z, 3, null, main); if (c < 0) return null; const free = Math.hypot(nav.X(c) - x, nav.Z(c) - z) < 0.75 && nav.push(x, nav.Y[c], z, 0.3) < 0.02, X = free ? x : nav.X(c), Z = free ? z : nav.Z(c); return { x: X, y: nav.Y[c], z: Z, a: tx === undefined ? 0 : Math.atan2(X - tx, Z - tz), t: [0, 0], ...o }; }; // tx, tz: what it looks at
  const post = (id, steps, held) => { const s = steps.filter(Boolean); if (s.length) out.push({ id, steps: s, with: held, seed: 101 + out.length * 37 }); }, PI = Math.PI, SWEEP = { clip: 'sweep', every: ['broom', 1.25, 1] };
  { const d = front('h4'); post('broom', [step(off(d, 0.5), { a: d.a, t: [7, 12], ...SWEEP }), step(off(d, 1.5, 1.4), { a: d.a + 2.2, t: [2, 5] }), step(off(d, 1.6, -1.3), { a: d.a + 0.6, t: [6, 10], ...SWEEP }), step(off(d, 0.9), { a: d.a + PI, t: [3, 7] })], ['broom', 'handR']); }
  { const L = lane('middle-steps'), a = L[1], b = L[L.length - 2]; post('porter', [step(a, { with: 'carry', t: [3, 6] }, b[0], b[1]), step(b, { with: 'carry', t: [3, 6] }, a[0], a[1])], ['basket', 'back']); }
  { const d = front('h5'), at = off(d, 0.5); post('knocker', [step(at, { a: d.a, clip: 'knock', t: [3.4, 3.4], every: ['knock', 1.05, 1] }), step(at, { a: d.a, t: [6, 12] }), step(at, { a: d.a, clip: 'knock', t: [2.3, 2.3], every: ['knock', 1.05, 1] }), step(off(d, 1.7), { a: d.a, t: [4, 8] })]); }
  { const c = M.chortens[1], n = 10, r = 1.16 * c.k + 1.15; post('kora', Array.from({ length: n }, (_, i) => step([c.x + Math.sin(i / n * 2 * PI) * r, c.z - Math.cos(i / n * 2 * PI) * r], { hum: true, pace: 1.1, t: i === 0 ? [3, 6] : [0, 0] }, c.x, c.z))); } // clockwise, as one goes round a chorten
  { const h = V.rooms.find((r) => r.id === 'h6'), q = h?.hearth; if (q) { const dx = q.x - h.door.x, dz = q.z - h.door.z, l = Math.hypot(dx, dz) || 1; post('hearth', [step([q.x + dz / l * 0.9, q.z - dx / l * 0.9], { clip: 'sit', t: [30, 60] }, q.x, q.z)]); } }
  { const e = A('eaves', 'h10'); post('wall', [step(off(e, 0.3), { a: e.a, t: [25, 50] })]); }
  { const w = A('well'), d = front('h13'); post('water', [step(off(w, -1.1), { clip: 'pickup', t: [5, 9] }, w.x, w.z), step(off(w, -1.4), { t: [2, 4] }, w.x, w.z), step(off(d, 0.8), { with: 'carry', a: d.a, t: [4, 7] })]); }
  { const y = A('yard', 'h22'); post('cradle', [step(off(y, 0), { hum: true, clip: 'carry', a: y.a + PI, t: [15, 28] }), step(off(y, 0.6, 1.3), { hum: true, with: 'carry', a: y.a + 2.4, t: [6, 12] })]); }
  { const s = A('stall'); post('stall', [step(off(s, -1), { a: s.a + PI, t: [7, 14] }), step(off(s, -1), { a: s.a + PI, clip: 'wave', t: [1.8, 2.6] }), step(off(s, -1), { a: s.a + PI, clip: 'pickup', t: [2, 3] })]); }
  { const f = M.anchors.filter((q) => q.kind === 'field' && Math.hypot(q.x + 568, q.z - 916) < 12).slice(0, 3); post('field', f.map((q) => step([q.x, q.z], { a: q.a, clip: 'pickup', t: [5, 11] }))); }
  { const w = A('woodpile', 'h2'); post('logs', [step(off(w, 0.9), { a: w.a, clip: 'pickup', t: [3, 5] }), step(off(w, 2.6, 0.6), { with: 'carry', a: w.a + PI, t: [2, 4] })]); }
  { const r = A('rubble'), y = A('yard', 'h12'); post('mason', [step(off(r, 0.7), { clip: 'pickup', t: [3, 6] }, r.x, r.z), step(off(y, -0.4), { with: 'carry', a: y.a, t: [3, 6] })]); }
  { const b = M.anchors.filter((q) => q.kind === 'bridge')[1]; post('river', [step([b.x, b.z], { t: [25, 50] }, b.x - 4, b.z - 7)]); }
  { const L = lane('trail-ne'), a = L[7], b = L[24]; post('trail', [step(a, { with: 'carry', t: [4, 8] }, b[0], b[1]), step(b, { with: 'carry', t: [4, 8] }, a[0], a[1])], ['basket', 'back']); }
  { const r = V.rooms.find((q) => q.id === 'h21'); if (r) { const c = Math.cos(r.a), s = Math.sin(r.a), at = (x, z) => [r.x + x * c + z * s, r.z - x * s + z * c], k = at(-r.hw, -r.hd); post('corner', [step(at(-r.hw + 0.7, -r.hd + 0.7), { t: [30, 60] }, k[0], k[1])]); } }
  { const d = front('h24'); post('step', [step(off(d, 0.4), { a: d.a + PI, t: [20, 40] }), step(off(d, 1.8), { a: d.a, t: [5, 9] })]); }
  return out;
}

// What they still hold: a bundle of grass to sweep with, and the basket every porter carries, empty now
function props({ assets }) {
  const straw = soft({ map: assets.tex('roof_shake', { repeat: [1, 1] }), color: 0xffe6b8, side: THREE.DoubleSide }, { key: 'enemyprop' }), mesh = (geo) => { const m = new THREE.Mesh(geo, straw); m.castShadow = true; return m; }, broom = new THREE.Group(), basket = new THREE.Group();
  const stem = new THREE.CylinderGeometry(0.02, 0.026, 0.78, 6, 1, true), fan = new THREE.CylinderGeometry(0.03, 0.15, 0.62, 9, 2, true), held = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.217, -0.352, -0.91).normalize()); // held: the way the hand points while it sweeps, so that the straw is on the ground
    stem.translate(0, 0.15, 0); fan.rotateX(Math.PI); fan.scale(1, 1, 0.45); fan.translate(0, 0.83, 0); stem.applyQuaternion(held); fan.applyQuaternion(held); broom.add(mesh(stem), mesh(fan));
  const wall = new THREE.CylinderGeometry(0.27, 0.15, 0.56, 11, 3, true), p = wall.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setXYZ(i, p.getX(i) * (1 + 0.05 * Math.sin(i * 2.7)), y + 0.02 * Math.sin(i * 1.9), p.getZ(i) * 0.86); } wall.computeVertexNormals(); const floor = new THREE.CircleGeometry(0.15, 9); floor.rotateX(-Math.PI / 2); floor.translate(0, -0.27, 0); basket.add(mesh(wall), mesh(floor)); basket.position.set(0, 0, -0.24);
  return { broom, basket };
}
