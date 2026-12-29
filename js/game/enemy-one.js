// One infected: its body, its senses, how it moves and how it takes a beating.
// What it wants is decided by the states in enemy-minds.js.
import * as THREE from 'three';
import { clamp, damp, lerp, angDiff, smooth, TAU } from '../core/util.js';

export const rnd = (a, b) => a + Math.random() * (b - a);

// speeds in metres a second. eyes: how much of the visible distance it can see. ears: how much farther it hears than a sound carries.
// notice: how fast it understands what it sees. reel, fall: how much pain in a short time makes it stagger or fall
export const KINDS = {
  turning: { hp: 58, r: 0.34, h: 1.72, walk: 0.62, go: 0.95, chase: 1.7, rush: 5.4, turn: 3.4, acc: 5, eyes: 0.15, ears: 1, notice: 0.5, reel: 24, fall: 52, print: 'boot' },
  turned: { hp: 96, r: 0.42, h: 2, walk: 1.25, go: 2.2, chase: 4.4, rush: 7.2, turn: 6, acc: 7, eyes: 0.62, ears: 1.55, notice: 0.9, reel: 34, fall: 72, print: 'yeti' },
  old: { hp: 950, r: 0.8, h: 3.1, walk: 1.2, go: 1.7, chase: 4.2, rush: 4.6, turn: 1.9, acc: 2.4, eyes: 0.7, ears: 1.3, notice: 0.6, reel: 130, fall: 1e9, print: 'yeti', broad: true },
};
const LOUD = { step: 0.3, tree: 0.9, shot: 0.6, door: 0.4, yeti: 0.4, fight: 0.4, bang: 0.5, stone: 0.6, sharpen: 0.3, craft: 0.25, arrow: 0.45, call: 0.6 }; // how much a sound matters, for equal loudness
const ODD = new Set(['tree', 'arrow', 'yeti', 'door']); // makes them come and look, but does not tell them who it was

let serial = 0;
const V = new THREE.Vector3(), N = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), LEVEL = new THREE.Quaternion();
const PLAIN = {}, HOLD = { hold: true, fade: 0.35 }, HOLD_UP = { hold: true, fade: 0.35, upper: true }, TWITCH = { upper: true }, CUES = {};

export class Enemy {
  constructor(sys, kind, x, z, o = {}) {
    this.sys = sys; this.g = sys.g; this.kind = kind; this.k = KINDS[kind]; this.id = ++serial; this.minds = sys.minds[kind]; this.seed = o.seed ?? Math.floor(Math.random() * 1e6);
    this.radius = this.k.r; this.height = this.k.h; this.odd = (this.seed % 997) / 10; this.post = o.post || null; this.name = o.name; // name: the survivor it used to be
    this.pos = new THREE.Vector3(x, o.y ?? sys.nav.floor(x, z), z); this.facing = o.a ?? rnd(0, TAU); this.vx = this.vz = this.vy = this.speed = 0; this.air = null; this.push = null; this.lay = 0;
    this.max = this.hp = this.k.hp * lerp(1, this.g.diff.yeti, 0.6); this.poise = 0; this.dead = this.down = false; this.rose = 0;
    this.prey = this.g.player; this.aware = 0; this.gain = 0; this.sees = this.los = false; this.losT = Math.random() * 0.3; this.last = { x, y: this.pos.y, z, t: -99 }; this.dist = this.far = 1e9; this.lost = 0; this.knew = -99; this.bored = 0; this.passes = 0; this.will = Math.round(rnd(2.6, 5.4)); // bored: seconds in which nothing makes it hunt, passes: how often it came, will: how often it comes at most
    this.state = ''; this.from = ''; this.t = this.since = 0; this.owed = this.skip = 0; this.cool = this.brave = this.angry = this.nerve = this.wait = this.held = this.heat = this.fireT = 0; this.patience = rnd(4, 8); this.side = Math.random() < 0.5 ? -1 : 1;
    this.path = this.job = this.goal = this.gate = this.to = this.dodge = null; this.lineT = this.moved = this.watchT = this.stuck = 0; this.line = this.blocked = false; this.spot = new THREE.Vector3(); this.gait = { ready: false, crouch: false, limp: 0 };
    this.breathT = rnd(2, 6); this.twitchT = rnd(3, 9); this.room = null; this.body = sys.dress(kind, { ...o, seed: this.seed }); this.look = o.look || (o.from && this.body.look0) || undefined; this.listen = this.body.on?.((e) => this.felt(e)); this.room = sys.roomOf(this); this.place(0); // whoever he once knew keeps that face after loading
  }
  get hostile() { return this.minds.hostile.has(this.state); }

  // ---- states
  set(name, data) {
    const old = this.minds[this.state], next = this.minds[name]; if (!next) throw new Error(`${this.kind} has no state ${name}`);
    this.from = this.state; old?.out?.(this, name); this.state = name; this.t = 0; this.since = this.sys.t; this.gate = null; next.in?.(this, data);
  }
  think(dt) {
    if (this.air) return this.fly(dt);
    this.t += dt; this.cool = Math.max(0, this.cool - dt); this.brave = Math.max(0, this.brave - dt); this.angry = Math.max(0, this.angry - dt); this.bored = Math.max(0, this.bored - dt); this.poise = Math.max(0, this.poise - dt * this.k.reel * 0.45);
    this.sense(dt); if (this.push) this.slide(dt); this.minds[this.state].run(this, dt); this.place(dt);
  }

  // ---- senses. The prey is the player, or a survivor who is nearer
  sense(dt) {
    const { g, sys, k, prey: q } = this, dx = q.pos.x - this.pos.x, dz = q.pos.z - this.pos.z, d = this.far = Math.hypot(dx, dz); this.sees = false; this.gain = 0; if (this.dead || this.down || g.over) return;
    const hero = q === g.player, front = d > 0.01 ? (-Math.sin(this.facing) * dx - Math.cos(this.facing) * dz) / d : 1, lamp = hero && g.lantern.on, hunting = this.hostile; let gain = 0;
    // eyes: the fog limits them as it limits ours. Crouching, standing still and darkness help him, a lantern betrays him
    const range = Math.max(hunting ? 5 : 0, k.eyes * sys.vis * (hunting ? 1.35 : 1) * lerp(1, 0.55, q.crouch || 0) * ((q.speed || 0) < 0.2 ? 0.75 : 1) * (lamp ? 1.55 : sys.dim));
    if (d < range) {
      const cone = this.kind === 'turning' ? (front > 0.3 ? 1 : front > -0.2 ? 0.2 : 0) : front > 0.1 ? 1 : front > -0.5 ? 0.45 : 0.1;
      if (cone && this.clear(dt)) { const s = (1 - d / range) * cone; gain += (0.25 + s) * k.notice * 1.4; this.sees = true; }
    }
    // somebody this close is felt, and so is the light of a lantern on the skin
    if (d < k.r + 1.2 && Math.abs(q.pos.y - this.pos.y) < 1.5 && this.clear(dt)) gain += front > 0 || (q.speed || 0) > 1.8 ? 1.3 : 0.3;
    if (lamp && d < 7 && this.clear(dt)) gain += 0.34 * (1 - d / 8.5);
    gain *= sys.edge; this.gain = gain;
    if (gain > 0.03) { const l = this.last, err = this.sees ? 0 : d * 0.1; l.x = q.pos.x + rnd(-err, err); l.y = q.pos.y; l.z = q.pos.z + rnd(-err, err); l.t = this.knew = sys.t; this.lost = 0; } else this.lost += dt;
    // when enough of them are after him already, the rest only look up
    if (gain > 0.02) this.aware = Math.max(this.aware, Math.min(this.bored > 0 ? 0.3 : hunting || sys.room(this) ? 1.25 : 0.55, this.aware + gain * dt)); else this.aware = Math.max(0, this.aware - dt * (hunting ? 0.05 : 0.085));
  }
  clear(dt = 0) { // nothing but air and fog between its eyes and the prey
    this.losT -= dt; if (this.losT > 0) return this.los; this.losT = rnd(0.2, 0.3); const q = this.prey, a = this.pos, b = q.pos, ya = a.y + this.height * 0.88, yb = b.y + (q.height || 1.7) * lerp(0.88, 0.5, q.crouch || 0);
    return (this.los = !this.g.village.blocked(a.x, ya, a.z, b.x, yb, b.z) && this.g.hf.clear(a.x, ya, a.z, b.x, yb, b.z, 3));
  }
  hear(x, z, r, kind, inside) { // a sound that carries r metres. Walls swallow a good part of it
    if (this.dead || this.down) return; const d = Math.hypot(x - this.pos.x, z - this.pos.z), R = r * this.k.ears * (inside === this.room ? 1 : 0.6); if (d >= R) return;
    const s = (1 - d / R) * (LOUD[kind] ?? 0.4) * (kind === 'step' ? clamp(r / 14, 0.7, 2) : 1) * this.sys.edge + (kind === 'tree' ? 0.4 : 0); if (s < 0.02) return; const free = this.hostile || this.sys.room(this);
    this.aware = Math.max(this.aware, Math.min(this.bored > 0 ? 0.3 : !free ? 0.55 : ODD.has(kind) ? 0.95 : 1.1, this.aware + s)); if (this.sees) return;
    const err = d * 0.12, l = this.last; l.x = x + rnd(-err, err); l.z = z + rnd(-err, err); l.y = this.sys.nav.floor(l.x, l.z); l.t = this.sys.t; if (!ODD.has(kind)) { this.knew = this.sys.t; this.lost = Math.min(this.lost, 2); }
  }
  head(out) { return out.set(this.pos.x, this.pos.y + this.height * 0.9, this.pos.z); }
  watch(p, k = 1) { this.body.look?.(p, k); } // turns only the head
  watchPrey(k = 1) { const q = this.prey; if (q.eye) this.watch(q.eye, k); else this.watch(this.spot.copy(q.pos).setY(q.pos.y + 1.5), k); }
  watchLast(k = 1) { const l = this.last; this.watch(this.spot.set(l.x, l.y + 1.5, l.z), k); }

  // ---- moving
  // wx, wz: wanted velocity. fx, fz: a direction to face while moving, otherwise it looks where it goes
  go(dt, wx, wz, fx, fz) {
    const k = this.k, want = Math.hypot(wx, wz), side = fx !== undefined; let a = this.facing; if (side) a = Math.atan2(-fx, -fz); else if (want > 0.05) a = Math.atan2(-wx, -wz);
    const da = angDiff(this.facing, a), rate = k.turn * dt; this.facing += clamp(da, -rate, rate);
    if (!side && want > 0.05) { const c = Math.max(0.12, Math.cos(da)), s = want * c, b = clamp(want / 9, 0, 0.6); wx = lerp(wx / want, -Math.sin(this.facing), b) * s; wz = lerp(wz / want, -Math.cos(this.facing), b) * s; }
    const f = 1 - Math.exp(-k.acc * dt); this.vx += (wx - this.vx) * f; this.vz += (wz - this.vz) * f; this.shift(dt);
  }
  shift(dt) {
    const p = this.pos, { nav } = this.sys, x0 = p.x, z0 = p.z; if (!Number.isFinite(this.vx + this.vz)) { this.g.fault?.('enemies', `${this.kind} lost its way in ${this.state}`); this.vx = this.vz = 0; } p.x += this.vx * dt; p.z += this.vz * dt; // one bad number would spread to everybody it touches
    if (!nav.roomy(p.x, p.z) && nav.push(p.x, p.y, p.z, this.radius, this.height * 0.85) > 0.001) { p.x = nav.p.x; p.z = nav.p.z; }
    const y = this.sys.stand(p.x, p.z, p.y), rise = y - p.y;
    if (rise > 0.95) { p.x = x0; p.z = z0; this.vx = this.vz = 0; } // a ledge it cannot step onto
    else if (rise > -0.6) { p.y = damp(p.y, y, 16, dt); this.vy = 0; } else { this.vy -= 14 * dt; p.y = Math.max(y, p.y + this.vy * dt); }
    const m = Math.hypot(p.x - x0, p.z - z0); this.speed = damp(this.speed, dt > 0 ? m / dt : 0, 12, dt); this.moved += m; this.room = this.sys.roomOf(this);
  }
  stand(dt, x, z) { if (x === undefined) this.go(dt, 0, 0); else this.go(dt, 0, 0, x - this.pos.x, z - this.pos.z); } // stays, and turns towards a point if one is given
  facingTo(x, z) { return Math.abs(angDiff(this.facing, Math.atan2(-(x - this.pos.x), -(z - this.pos.z)))); }

  // walks to a point, straight when it can and along a path when it cannot. True on arrival
  travel(dt, x, z, speed, o = PLAIN) {
    const p = this.pos, { nav } = this.sys, d = Math.hypot(x - p.x, z - p.z); if (d < (o.near ?? 0.45)) { this.quit(); this.stand(dt); return true; }
    this.lineT -= dt; if (this.lineT <= 0) { this.lineT = rnd(0.22, 0.34); this.line = d < 34 && nav.straight(p.x, p.z, x, z, this.k.broad); }
    if (this.unstick(dt, speed)) return false;
    if (this.line) { if (this.path || this.job) this.quit(true); this.blocked = false; this.steer(dt, (x - p.x) / d, (z - p.z) / d, d < 1 && !o.pass ? speed * Math.max(0.45, d) : speed, o); return false; }
    const goal = this.goal, off = goal ? Math.hypot(goal.x - x, goal.z - z) : 1e9;
    if (!this.job && (!this.path || off > Math.max(1.2, d * 0.22)) && (!goal || this.sys.t - goal.t > 0.5)) this.ask(x, z, o);
    if (!this.path) { this.go(dt, this.vx * 0.9, this.vz * 0.9); return false; }
    return this.follow(dt, speed, o);
  }
  ask(x, z, o) {
    const p = this.pos; this.goal = { x, z, t: this.sys.t };
    this.job = this.sys.nav.ask({ ax: p.x, az: p.z, ay: p.y, bx: x, bz: z, leap: this.kind === 'turned' && !o.calm, broad: this.k.broad, avoid: o.avoid, done: (path) => { this.job = null; this.path = path; this.at = 0; this.blocked = !path || path.part; if (!path && this.goal) this.goal.t = this.sys.t + 1; } });
  }
  quit(keep) { this.sys.nav.drop(this.job); this.job = this.path = null; if (!keep) { this.goal = null; this.blocked = false; } }
  follow(dt, speed, o) {
    const P = this.path, p = this.pos; let q = P[this.at]; if (!q) { this.path = null; return false; }
    let dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); const n = P[this.at + 1];
    if (q.gate && d < 1.25 && this.sys.nav.closed(q.gate)) { this.gate = q.gate; this.stand(dt, q.x, q.z); return false; } // the state decides what to do about a shut door
    if (q.jump && this.at > 0) { this.jump(q); this.at++; return false; }
    const reach = q.gate || n?.gate || n?.jump ? 0.22 : clamp(speed * 0.16, 0.3, 0.8);
    if (d < reach || (n && !n.gate && !q.gate && !n.jump && d < 1.1 && (n.x - q.x) * dx + (n.z - q.z) * dz < 0)) { this.at++; q = P[this.at]; if (!q) { this.path = null; return false; } dx = q.x - p.x; dz = q.z - p.z; d = Math.hypot(dx, dz) || 1; }
    this.steer(dt, dx / (d || 1), dz / (d || 1), speed, o); return false;
  }
  steer(dt, dx, dz, speed, o) {
    if (o.lurch) speed *= 0.62 + 0.62 * smooth(-0.35, 0.6, Math.sin(this.sys.t * 2.1 + this.odd) + 0.6 * Math.sin(this.sys.t * 5.3 + this.odd * 3)); // uneven, like somebody relearning how to walk
    this.go(dt, dx * speed, dz * speed);
  }
  unstick(dt, speed) { // not getting anywhere: take a step to the side, then think again
    if (this.dodge) { const q = this.dodge; q.t -= dt; this.go(dt, q.x, q.z); if (q.t <= 0) this.dodge = null; return true; }
    this.watchT += dt; if (this.watchT < 0.7) return false; const ok = this.moved > speed * this.watchT * 0.2 || this.job; this.moved = 0; this.watchT = 0; if (ok) { this.stuck = 0; return false; }
    this.stuck++; if (this.stuck < 2) return false; this.quit(); this.lineT = 0.6; this.line = false;
    const a = rnd(0, TAU); this.dodge = { x: Math.sin(a) * Math.max(speed, 1), z: Math.cos(a) * Math.max(speed, 1), t: rnd(0.25, 0.5) }; if (this.stuck > 6) this.rescue(); return true;
  }
  rescue() { // wedged for good: if nobody is looking, stand somewhere sensible
    const { nav } = this.sys, c = nav.nearest(this.pos.x, this.pos.z, 4, null, (k) => nav.part[k] === nav.main); if (c >= 0 && this.dist > 9) { this.pos.set(nav.X(c), nav.Y[c], nav.Z(c)); this.stuck = 0; }
  }
  jump(q) { const p = this.pos, d = Math.hypot(q.x - p.x, q.z - p.z), T = 0.34 + d * 0.085; this.air = { x: p.x, y: p.y, z: p.z, q, t: 0, T, h: 0.75 + Math.max(0, q.y - p.y) * 0.5 }; this.facing = Math.atan2(-(q.x - p.x), -(q.z - p.z)); this.act('lunge', { fade: 0.08 }); }
  fly(dt) {
    const a = this.air, k = Math.min(1, (a.t += dt) / a.T); this.pos.set(lerp(a.x, a.q.x, k), lerp(a.y, a.q.y, k) + 4 * a.h * k * (1 - k), lerp(a.z, a.q.z, k)); this.speed = 4;
    if (k >= 1) { this.air = null; this.body.stop?.(0.15); this.say('step', true); this.g.fires.burst?.(this.pos, 'dust'); } this.place(dt);
  }
  slide(dt) { const q = this.push, { vx, vz } = this; if (q.k < 0.06) { this.push = null; return; } this.vx = q.x * q.k; this.vz = q.z * q.k; this.shift(dt); this.vx = vx; this.vz = vz; q.k *= Math.exp(-7 * dt); } // thrown back by a blow
  place(dt) { // whoever lies on the ground lies along the slope
    const b = this.body.group; b.position.copy(this.pos); if (!this.down && this.lay < 0.01) { b.rotation.set(0, this.facing + Math.PI, 0); return; }
    this.lay = damp(this.lay, this.down ? 1 : 0, 5, dt); if (this.room) N.copy(UP); else this.g.hf.normal(this.pos.x, this.pos.z, N); b.quaternion.setFromAxisAngle(UP, this.facing + Math.PI); b.quaternion.premultiply(Q.copy(LEVEL).slerp(LEAN.setFromUnitVectors(UP, N), this.lay));
  }

  // ---- body
  act(name, o) { return this.body.play?.(name, o) || 0; }
  loop(name, upper) { if (this.body.playing !== name) this.act(name, upper ? HOLD_UP : HOLD); }
  still(fade = 0.25) { if (this.body.playing) this.body.stop?.(fade); }
  cue(name, wind) { // plays a clip so that its blow lands after so many seconds, whatever its own length is
    const C = (CUES[this.kind + name] ||= { secs: this.act(name) || 1, at: 0 }), speed = clamp((C.at || C.secs * 0.45) / wind, 0.4, 2.5); this.act(name, { fade: 0.1, speed }); this.cued = { C, name, t: this.sys.t, speed };
  }
  felt(e) { // what the body reports back
    if (this.gone) return; const c = this.cued;
    if (e.type === 'step') { this.say('step'); this.g.tracks.add(this.k.print, this.pos.x + Math.cos(this.facing) * 0.14 * (e.side || 1), this.pos.z - Math.sin(this.facing) * 0.14 * (e.side || 1), this.facing, e.side); }
    if (e.type === 'hit' && c && c.name === e.name && !c.C.at) c.C.at = Math.max(0.1, (this.sys.t - c.t) * c.speed);
  }
  animate(dt) { const s = Math.sin(this.facing), c = Math.cos(this.facing); this.body.move(-(this.vx * s + this.vz * c), this.vx * c - this.vz * s, this.gait); this.body.update(dt); }
  say(type, heavy = false) { const p = this.pos; this.g.emit('enemy', { type, enemy: this, x: p.x, y: p.y + this.height * 0.85, z: p.z, heavy }); }
  sound(name, vol = 1, rate = 1) { const p = this.pos; this.g.audio.play?.(name, { pos: { x: p.x, y: p.y + 1.2, z: p.z }, vol, rate }); }
  breathe(dt, low, high) { this.breathT -= dt; if (this.breathT > 0) return; this.breathT = rnd(low, high); this.say('breath'); }
  twitch(dt) { this.twitchT -= dt; if (this.twitchT > 0) return; this.twitchT = rnd(4, 11); if (!this.body.playing) this.act('twitch', TWITCH); }

  // ---- giving and taking a beating
  strike(b) { // one blow at whoever it hunts. True when it landed
    const q = this.prey, { g } = this, p = this.pos, dx = q.pos.x - p.x, dz = q.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
    if (d > b.reach || Math.abs(q.pos.y - p.y) > this.height * 0.8 || this.facingTo(q.pos.x, q.pos.z) > b.arc || g.village.blocked(p.x, p.y + 1.2, p.z, q.pos.x, q.pos.y + 1.2, q.pos.z)) return false;
    if (q !== g.player) { q.hurt(b.dmg, { from: this }); return true; }
    g.vitals.hurt(b.dmg, 'yeti', this); if (b.push) g.player.knock(dx / d, dz / d, b.push); return true;
  }
  leave(secs) { this.bored = secs; this.passes = 0; this.nerve = 0; this.aware = Math.min(this.aware, 0.3); this.set('retreat'); } // has had enough for now
  loosen() { const c = this.g.combat; if (c.grip?.e === this) c.letFree(); }
  hurt(n, { from, point, heavy, push } = {}) {
    if (this.dead || !(n > 0)) return 0; const { sys } = this, lying = this.down, f = from?.pos || from || this.g.player.pos, dx = this.pos.x - f.x, dz = this.pos.z - f.z, l = Math.hypot(dx, dz) || 1, back = -Math.sin(this.facing) * dx - Math.cos(this.facing) * dz > 0;
    const unseen = !this.hostile && !lying, high = point && point.y > this.pos.y + this.height * 0.82; let dmg = n * (lying ? 1.8 : 1) * (unseen ? 1.6 : 1) * (high && !lying ? 1.35 : 1); if (this.kind === 'old') dmg *= 0.8;
    this.hp -= dmg; this.poise += dmg * (heavy ? 1.5 : 1) * (this.state === 'charge' ? 1.4 : this.state === 'attack' && this.struck ? 1.7 : 1); this.aware = 1.25; this.angry = 14; this.bored = 0; Object.assign(this.last, { x: f.x, y: f.y ?? this.pos.y, z: f.z, t: sys.t }); this.lost = 0; if (!lying) this.prey = this.g.player;
    this.push = { x: dx / l, z: dz / l, k: (push ? push * 1.7 : heavy ? 3 : 1.6) * (this.kind === 'old' ? 0.15 : 1) }; this.g.fires.burst?.(point || this.head(V), 'blood'); this.say('hurt', !!heavy);
    if (this.hp <= 0) { if (lying || high || this.kind === 'old' || this.hp < -this.max * 0.3) this.die(back, lying); else this.set('down', { back, spent: Math.random() > (this.rose ? 0 : this.kind === 'turned' ? 0.5 : 0.35) * this.g.diff.yeti }); return dmg; }
    if (lying) { if (this.state === 'down') this.act('twitch', { fade: 0.05 }); return dmg; }
    if (this.poise > this.k.fall || (heavy && this.poise > this.k.fall * 0.62)) { this.poise = 0; this.set('down', { back }); } else if (this.poise > this.k.reel || (heavy && this.kind !== 'old')) { this.poise *= 0.5; this.set('reel', { back }); } else { this.act(back ? 'hit_back' : 'hit_front', { fade: 0.05, upper: true }); if (!this.hostile) this.set('stalk'); }
    return dmg;
  }
  die(back, lying) {
    if (this.dead) return; this.loosen(); this.dead = this.down = true; this.hp = 0; this.quit(); this.watch(null); this.g.tracks.mark?.('blood', this.pos.x, this.pos.z, 0.5); this.set('dead', { back, lying }); this.sys.fallen(this);
  }
  remove() { this.gone = true; this.loosen(); this.quit(); if (typeof this.listen === 'function') this.listen(); this.sys.undress(this); }
  save() { const r = (v) => Math.round(v * 100) / 100, p = this.pos; return { k: this.kind, x: r(p.x), y: r(p.y), z: r(p.z), a: r(this.facing), hp: r(this.hp), dead: this.dead || undefined, post: this.post?.id, rose: this.rose || undefined, seed: this.seed, name: this.name, look: this.look }; }
}
const LEAN = new THREE.Quaternion();
