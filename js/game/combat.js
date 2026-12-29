// Fighting: raise the weapon, strike, finish what lies on the ground. No combos and no lock-on, just a few heavy blows that cost breath.
// Weapon, healing and pick-up keys belong to items.js. Here are only: ready, strike and reload.
import * as THREE from 'three';
import { Arrows, FLIGHT, alive, lying, shape, tumble } from './arrows.js';
import { clamp, lerp, angDiff, TAU } from '../core/util.js';

// ================================================================== EVERY NUMBER OF THE FIGHTING
// Damage is counted in the same points as a yeti's life: turning 58, turned 96 (enemy-one.js).
// Seconds, metres and degrees. edge, wear: 1 is sharp and tight, 0 is blunt and broken. breath: out of 100.
//   hit    how long until it lands              free   from then on he can walk again    next   and strike again
//   arc    how wide it sweeps in front of him   push   how far it throws a yeti back
//   stop   how long both freeze when it lands   edge, wear   what one hit on flesh costs
export const WEAPONS = {
  khukri: {
    hand: 'handR', rest: 'hipL', reach: 1.9,
    quick: { clips: ['strike_1', 'strike_2'], hit: 0.3, free: 0.42, next: 0.58, dmg: 15, breath: 7, push: 1.2, arc: 105, edge: 0.08, stop: 0.045, shake: 0.18 },
    heavy: { clips: ['heavy'], hit: 0.6, free: 0.85, next: 1.1, dmg: 29, breath: 18, push: 2.8, arc: 70, edge: 0.14, stop: 0.07, shake: 0.45 },
  },
  axe: {
    hand: 'handR', rest: 'hipR', reach: 2.2,
    quick: { clips: ['heavy'], hit: 0.72, free: 0.98, next: 1.25, dmg: 30, breath: 15, push: 2, arc: 85, edge: 0.07, wear: 0.08, stop: 0.065, shake: 0.42 },
    heavy: { clips: ['heavy'], hit: 1, free: 1.3, next: 1.65, dmg: 48, breath: 27, push: 3.6, arc: 70, edge: 0.11, wear: 0.14, stop: 0.07, shake: 0.7 },
  },
  // The pairs run from the weakest pull to a full one. draw: seconds for a full pull. nock: seconds to set the next arrow.
  bow: { hand: 'handL', rest: 'back', draw: 1.1, nock: 0.75, least: 0.22, speed: [15, 46], dmg: [6, 36], spread: [4, 0.35], heard: 3, shake: 0.06 },
  crossbow: { hand: 'handR', rest: 'back', box: 1, speed: 60, dmg: 62, spread: 0.2, reload: 3.4, heard: 24, shake: 0.4 },
  autobow: { hand: 'handR', rest: 'back', box: 6, every: 0.33, speed: 32, dmg: 12, spread: [1.3, 4.5], reload: 2.8, heard: 10, shake: 0.12 }, // spread: first arrow, sixth arrow
};
export const FINISH = { clips: ['finish'], hit: 0.75, free: 1.15, next: 1.35, dmg: 60, breath: 10, push: 0, edge: 0.05, wear: 0.06, stop: 0.07, shake: 0.7, reach: 2.1 }; // to something on the ground
export const SHOVE = { clips: ['strike_1'], hit: 0.3, free: 0.5, next: 0.8, dmg: 6, breath: 8, push: 2.4, arc: 80, stop: 0.045, shake: 0.2, reach: 1.7 }; // with a bow in his hands he can only push them off
export const RULES = {
  hold: 0.2,                                // strike kept down this long turns the blow into a heavy one
  hip: 0.65,                                // damage of a swing without raising the weapon first
  blunt: 0.45, bite: 0.65, slip: 0.1,       // damage left without an edge; an edge above this cuts fully; below this the blade slides off
  tired: { dmg: 0.7, pace: 0.72 },          // a blow without breath is weaker and slower
  hard: { wood: 2, stone: 4 },              // hitting these costs this many times the edge and wear of flesh
  see: 6, near: 1.8,                        // how far he turns to a yeti by himself; one standing this close comes before one on the ground
  guard: { less: 0.67, breath: 11, arc: 75 }, // weapon raised and not striking: this much of a blow from the front gets through
  daze: 0.42,                               // seconds he cannot strike after being hit
  shiver: { after: 3, over: 2.5, breath: 5 }, // the arm that holds the bow begins to shake, breath a second at full pull
  zero: 16,                                 // up to this distance an arrow goes where the dot is. Farther away it falls short
  grip: 5,                                  // quick strikes to get out of a grab
  dull: 0.3, slack: 0.35,                   // edge and wear at which he notices
};
const RANGED = new Set(['bow', 'crossbow', 'autobow']), ORDER = Object.keys(WEAPONS), TIMERS = ['busy', 'rest', 'wait', 'heat'], DEG = Math.PI / 180;
const v = new THREE.Vector3(), ray = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3(), muzzle = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), near = { x: 0, z: 0 };

// what is left of the damage at this edge: it holds for a long time, then it goes quickly
export const cut = (edge) => lerp(RULES.blunt, 1, Math.sin(clamp(edge / RULES.bite) * Math.PI / 2));

export class Combat {
  constructor(game) { this.g = game; this.arrows = new Arrows(game); this.models = {}; this.clips = {}; this.heads = []; this.reset(); }
  reset() {
    Object.assign(this, { ready: false, aiming: false, busy: 0, draw: 0, target: null, weapon: 'khukri', loading: 0 }); // what other systems read
    Object.assign(this, { blow: null, job: null, grip: null, guarded: false, stale: true, queued: 0, held: 0, rest: 0, turn: 0, pull: 0, pulling: false, wait: 0, heat: 0, clock: 0, sx: null, sy: 0, told: {} });
  }

  init() {
    const g = this.g; this.arrows.init(); for (const id of ORDER) this.models[id] = g.weapons.make(id); this.sheath = g.weapons.sheath(); this.quiver = g.weapons.quiver();
    const d = this.dot = document.createElement('div'); Object.assign(d.style, { position: 'absolute', left: '50%', top: '50%', width: '3px', height: '3px', margin: '-1.5px 0 0 -1.5px', borderRadius: '50%', background: '#d8d4c8', boxShadow: '0 0 2px #000', opacity: 0.8, pointerEvents: 'none', display: 'none' });
    g.on('equip', ({ id }) => this.take(id)); g.on('item', ({ id }) => { if (WEAPONS[id] || id === 'arrow') this.dress(); });
    g.on('hurt', (e) => this.struck(e)); g.on('mode', ({ to: mode }) => { this.stale = true; this.queued = 0; if (mode !== 'play') this.dot.style.display = 'none'; });
    const { vitals } = g, hurt = vitals.hurt; vitals.hurt = (n, cause = 'yeti', at = null) => hurt.call(vitals, this.guard(n, cause, at), cause, at); // every blow meets the raised weapon first
    this.wire(); this.dress(); this.show();
  }
  save() { return { arrows: this.arrows.save(), heads: this.heads.map((h) => h.pos.toArray().map((n) => +n.toFixed(2))) }; }
  load(d = {}) {
    this.reset(); this.arrows.load(d.arrows); while (this.heads.length) this.lift(this.heads[0]); for (const p of d.heads || []) this.lay(v.fromArray(p));
    const { equipped } = this.g.items; this.weapon = this.usable(equipped) ? equipped : 'khukri'; this.wire(); this.dress(); this.show();
  }
  wire() { const b = this.g.player.body; if (!b || b === this.body) return; this.body = b; b.on((e) => { const k = this.blow; if (e.type === 'hit' && k && !k.done && e.name === k.clip) { this.clips[k.clip].cue ||= k.t * k.speed; this.land(); } }); }

  // ---------------------------------------------------------------- every frame
  update(dt) {
    const g = this.g, I = g.input, P = g.player, free = g.mode === 'play' && !P.locked, down = I.down('strike'); this.clock += dt;
    if (!down) this.stale = false; // a button still held from a menu does nothing until he lets go of it
    for (const k of TIMERS) this[k] = Math.max(0, this[k] - dt); if (!this.blow?.done) this.queued = Math.max(0, this.queued - dt); // a press after the blow has landed waits for its turn, an earlier one is soon forgotten
    this.held = down && !this.stale ? this.held + dt : 0;
    if (free && !this.stale && I.pressed('strike')) this.queued = 0.35;
    this.ready = free && !this.grip && I.down('ready'); const aim = this.ready && RANGED.has(this.weapon); if (aim !== this.aiming) this.raise(aim);
    this.face(); if (this.blow) this.follow(dt); if (this.job) this.loadUp(dt, free); for (const h of this.heads) if (h.item?.gone) { this.lift(h); break; } else if (!h.item && tumble(g, h, dt)) this.settle(h);
    if (this.grip) this.struggle(); else if (free) { if (RANGED.has(this.weapon) && I.pressed('reload')) this.reload(); if (this.aiming) this.shoot(dt); else if (this.queued > 0 && this.busy <= 0 && this.rest <= 0) this.strike(); }
    this.arrows.update(dt);
  }

  // ---------------------------------------------------------------- stance: whom he faces
  face() {
    const g = this.g, P = g.player; let best = null, least = Infinity;
    if (this.ready && !this.aiming) for (const e of g.enemies.list) {
      if (!alive(e)) continue; const dx = e.pos.x - P.pos.x, dz = e.pos.z - P.pos.z, d = Math.hypot(dx, dz); if (d > RULES.see || Math.abs(e.pos.y - P.pos.y) > 2.4) continue;
      const a = Math.abs(angDiff(P.yaw, Math.atan2(-dx, -dz))); if (a > (d < 2 ? 2.1 : 1.3)) continue;
      const cost = d + a * 1.7 + (lying(e) ? RULES.near : 0) - (e === this.target ? 0.8 : 0); // staying with the same one keeps him from twitching between two
      if (cost < least && !this.walled(e)) { least = cost; best = e; }
    }
    this.target = best; const b = this.blow;
    if (this.aiming || (b && !b.done && !best && !b.victim)) this.ahead(); else if (best && !b?.done) P.face(best.pos);
  }
  ahead() { const P = this.g.player; P.face(v.set(P.pos.x - Math.sin(P.yaw) * 4, P.pos.y, P.pos.z - Math.cos(P.yaw) * 4)); }
  walled(e) { const P = this.g.player.pos; return this.g.village.blocked(P.x, P.y + 1.3, P.z, e.pos.x, e.pos.y + (lying(e) ? 0.4 : 1.1), e.pos.z); }
  barred(S) { const P = this.g.player.pos, dx = P.x - near.x, dz = P.z - near.z, k = S.r / (Math.hypot(dx, dz) || 1); from.set(P.x, P.y + 1.3, P.z); to.set(near.x + dx * k, lerp(S.ay, Math.max(S.ay, S.hy), 0.6), near.z + dz * k); return !!this.arrows.firstWall(from, to); } // the same for the blade itself, felt more finely
  // Distance from him to the surface of a body. Leaves the nearest spot of its middle line in `near`.
  gap(e) {
    const P = this.g.player.pos, S = shape(e), ux = S.hx - S.ax, uz = S.hz - S.az, L = ux * ux + uz * uz, k = L > 0.01 ? clamp(((P.x - S.ax) * ux + (P.z - S.az) * uz) / L) : 0;
    near.x = S.ax + ux * k; near.z = S.az + uz * k; return Math.hypot(near.x - P.x, near.z - P.z) - S.r;
  }
  off() { const P = this.g.player; return angDiff(P.facing, Math.atan2(P.pos.x - near.x, P.pos.z - near.z)); } // angle between where he faces and `near`

  // ---------------------------------------------------------------- blows
  strike() {
    this.queued = 0; const low = this.onGround(); if (low) return this.swing('finish', FINISH, 0, low);
    if (RANGED.has(this.weapon)) this.swing('shove', SHOVE); else this.swing('quick', WEAPONS[this.weapon].quick);
  }
  onGround() { // somebody lying in front of his feet, unless another one stands closer than is good for him
    let low = null; for (const e of this.g.enemies.list) { if (!alive(e)) continue; const d = this.gap(e), a = Math.abs(this.off()); if (lying(e) ? d < FINISH.reach - 0.2 && a < 1.2 : d < RULES.near && a < 1.4) { if (!lying(e)) return null; low = e; } } return low;
  }
  swing(kind, B, paid = 0, victim = null) {
    const g = this.g, P = g.player, fresh = g.vitals.spend(B.breath - paid), pace = fresh ? 1 : RULES.tired.pace, clip = B.clips[this.turn++ % B.clips.length], raised = this.ready;
    this.blow = { kind, B, clip, victim, raised, t: 0, hit: B.hit / pace, len: 0, speed: 1, done: false, power: (fresh ? 1 : RULES.tired.dmg) * (raised || kind === 'finish' || kind === 'shove' ? 1 : RULES.hip) };
    this.busy = B.free / pace; this.rest = B.next / pace; this.cue(this.blow, kind === 'heavy' ? 0.14 : 0.07); if (victim) P.face(victim.pos);
    const f = P.facing, d = this.target ? this.gap(this.target) : 9; if (d > 0.8 && kind !== 'finish') { P.vel.x -= Math.sin(f) * 2.4; P.vel.z -= Math.cos(f) * 2.4; } // the blow takes him half a step forward
    g.emit('strike', { weapon: this.weapon, kind, heavy: kind !== 'quick' && kind !== 'shove', loose: this.loose(), pos: P.pos, dir: P.forward });
  }
  own(name) { return (this.clips[name] ||= { secs: this.body.play(name) || 1, cue: 0 }); } // a clip's own length, and the moment in it when the blow lands
  play(name, secs, o) { const k = this.own(name); this.body.play(name, { ...o, speed: k.secs / secs }); } // in the given time, whatever its own length is
  cue(b, fade) { const k = this.own(b.clip), speed = (k.cue || k.secs * 0.42) / b.hit; b.speed = speed; b.len = k.secs / speed; this.body.play(b.clip, { fade, speed }); } // so that the blow lands when the table says
  follow(dt) {
    const b = this.blow; b.t += dt; if (b.kind === 'quick' && !b.done && this.ready && this.held > RULES.hold) return this.swing('heavy', WEAPONS[this.weapon].heavy, b.B.breath); // the button stays down: the whole body goes into it
    if (!b.done && b.t > b.hit * 1.6 + 0.05) this.land(); // should the body ever miss its cue
    if (b.done && b.t >= Math.max(b.len, b.B.next)) this.blow = null;
  }
  land() { // the moment the weapon meets something
    const b = this.blow, reach = b.B.reach || WEAPONS[this.weapon].reach; b.done = true;
    const e = b.victim ? (alive(b.victim) && this.gap(b.victim) < reach ? b.victim : null) : this.sweep(reach, b.B.arc * DEG / 2); if (e) this.hit(e, b); else if (!b.victim) this.clang(b, reach);
  }
  // The blade sweeps an arc in front of him. The yeti he faces comes first, otherwise the one it reaches first.
  sweep(reach, half) {
    const y = this.g.player.pos.y, way = this.turn % 2 ? 1 : -1; let best = null, first = Infinity;
    for (const e of this.g.enemies.list) {
      if (!alive(e) || lying(e)) continue; const d = this.gap(e), S = shape(e); if (d > reach || Math.max(S.ay, S.hy) + 0.2 < y + 0.1 || S.ay > y + 2.4) continue;
      const a = this.off(), wide = Math.asin(S.r / Math.max(d + S.r, S.r)); if (Math.abs(a) > half + wide || this.barred(S)) continue;
      const order = e === this.target ? -9 : a * way; if (order < first) { first = order; best = e; }
    }
    return best;
  }
  hit(e, b) {
    const g = this.g, P = g.player, { B, kind } = b, st = g.items.state[this.weapon], edge = st?.edge ?? 1, slip = edge < RULES.slip && kind !== 'finish' && kind !== 'shove', heavy = B === WEAPONS[this.weapon].heavy || kind === 'finish';
    this.gap(e); const S = shape(e), a = Math.atan2(P.pos.x - near.x, P.pos.z - near.z), tall = e.body?.height || e.height || 1.8, y = lying(e) ? S.ay + 0.3 : clamp(P.pos.y + (heavy ? 1.6 : 1.35), S.ay + 0.25, S.ay + tall * 0.79);
    const point = new THREE.Vector3(near.x + Math.sin(a) * S.r, y, near.z + Math.cos(a) * S.r), dmg = B.dmg * b.power * (kind === 'finish' || kind === 'shove' ? 1 : cut(edge)), what = kind === 'shove' ? 'shove' : slip ? 'blunt' : heavy || this.weapon === 'axe' ? 'bone' : 'flesh';
    e.hurt(dmg, { weapon: this.weapon, from: P.pos, point, heavy: heavy && !slip, dir: new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)), push: B.push, finish: kind === 'finish', blunt: slip });
    if (what === 'flesh' || what === 'bone') this.stain(point, a, heavy ? 0.34 : 0.18);
    this.freeze(this.body, B.stop); this.freeze(e.body, B.stop); this.busy += B.stop; this.rest += B.stop; P.shake(B.shake); this.loud('fight', heavy ? 9 : 6, P.pos); g.emit('hit', { x: point.x, y, z: point.z, what, weapon: this.weapon, dmg, heavy, loose: this.loose(), enemy: e }); this.wear(B, 1);
  }
  stain(p, a, r) { for (let i = r > 0.3 ? 3 : 1; i--; r *= 0.5) { const w = a + Math.PI + (Math.random() - 0.5) * 1.1, d = 0.2 + Math.random() * 0.9; this.g.tracks.mark('blood', p.x + Math.sin(w) * d, p.z + Math.cos(w) * d, r * (0.8 + Math.random() * 0.5)); } } // behind the one who was hit
  clang(b, reach) { // nothing alive in the way: perhaps a wall, a tree or a rock
    const g = this.g, P = g.player; from.set(P.pos.x, P.pos.y + 1.25, P.pos.z);
    for (const a of [0, 0.3, -0.3]) {
      const f = P.facing + a; to.set(from.x - Math.sin(f) * (reach - 0.25), from.y, from.z - Math.cos(f) * (reach - 0.25)); const w = this.arrows.firstWall(from, to); if (!w || !RULES.hard[w.what]) continue;
      v.lerpVectors(from, to, w.t); g.fires.burst(v, w.what === 'stone' ? 'stone' : 'splinters'); g.emit('hit', { x: v.x, y: v.y, z: v.z, what: w.what, weapon: this.weapon, dmg: 0, loose: this.loose() }); this.loud('bang', w.what === 'stone' ? 16 : 11, v);
      this.freeze(this.body, 0.07); this.busy += 0.2; this.rest += 0.2; P.shake(0.35); this.wear(b.B, RULES.hard[w.what]); return;
    }
  }
  loud(kind, r, p) { this.g.emit('noise', { x: p.x, z: p.z, r, kind }); }
  // A blow that lands stops both bodies for an instant. Most of its weight comes from this.
  freeze(body, secs) {
    if (!body) return; if (body.stopped === undefined) { const { update } = body; body.update = function hold(dt) { const k = Math.min(dt, this.stopped); this.stopped -= k; update.call(this, dt - k); }; }
    body.stopped = secs;
  }

  // ---------------------------------------------------------------- what fighting does to the weapon
  loose() { return this.weapon === 'axe' ? 1 - this.g.items.state.axe.wear : 0; }
  wear(B, k) {
    const id = this.weapon, st = this.g.items.state[id]; if (st?.edge === undefined) return; st.edge = Math.max(0, st.edge - (B.edge || 0) * k); if (B.wear) st.wear = Math.max(0, st.wear - B.wear * k); this.show();
    if (id === 'axe' && st.wear <= 0) return this.snap(); this.tell(st.edge < RULES.dull, id, `The ${id} is getting dull. A stone would sharpen it.`); if (id === 'axe') this.tell(st.wear < RULES.slack, 'slack', 'The stone on the axe is working loose.');
  }
  tell(on, key, text) { if (on && !this.told[key]) this.g.ui.toast(text); this.told[key] = on; } // once, until it is good again
  show() { const s = this.g.items.state, m = this.models; m.khukri.setEdge(s.khukri.edge); m.axe.setEdge(s.axe.edge); m.axe.setWear(s.axe.wear); m.crossbow.setShot(!s.crossbow.loaded); }
  snap() { // the binding gives way and the stone flies off. Who searches the snow for it gets it back
    const g = this.g, P = g.player, h = this.lay(v.set(P.pos.x - Math.sin(P.facing) * 0.9, P.pos.y + 1.5, P.pos.z - Math.cos(P.facing) * 0.9), false); h.vel.set(-Math.sin(P.facing) * 3 + (Math.random() - 0.5) * 5, 3.5, -Math.cos(P.facing) * 3 + (Math.random() - 0.5) * 5); h.spin = 14;
    g.emit('break', { id: 'axe', x: h.pos.x, y: h.pos.y, z: h.pos.z }); this.loud('bang', 10, P.pos); g.ui.toast('The axe came apart. It needs a stick and a stone.'); this.told = {}; g.items.equip('khukri');
  }
  lay(pos, still = true) { const mesh = this.g.weapons.ground('stone'), h = { mesh, pos: pos.clone(), vel: new THREE.Vector3(), rot: mesh.quaternion, spin: 0, item: null }; this.g.scene.add(mesh); mesh.position.copy(pos); this.heads.push(h); if (still) this.settle(h); return h; }
  settle(h) { h.mesh.position.copy(h.pos); h.item = this.g.interact.add({ type: 'stone', id: 'axe-head', pos: h.pos, r: 1.8, n: 1, label: 'Take the stone from the axe' }); }
  lift(h) { h.mesh.removeFromParent(); if (h.item) this.g.interact.remove(h.item); this.heads.splice(this.heads.indexOf(h), 1); }

  // ---------------------------------------------------------------- what he carries where
  usable(id) { const I = this.g.items; return id === 'khukri' || (!!WEAPONS[id] && I.count(id) > 0 && !(id === 'axe' && I.state.axe.wear <= 0)); }
  take(id) { if (!this.usable(id)) id = 'khukri'; if (id !== this.weapon) { if (this.aiming) this.raise(false); this.letGo(); this.blow = this.job = null; this.loading = 0; this.weapon = id; this.busy = Math.max(this.busy, 0.35); } this.dress(); this.show(); }
  dress() { // everything he owns hangs somewhere on him. Only one bow fits on his back
    const b = this.body; if (!b) return; let back = null; if (RANGED.has(this.weapon)) back = this.weapon; const bows = ORDER.filter((id) => RANGED.has(id) && this.g.items.count(id) > 0);
    for (const id of ORDER) { const m = this.models[id], W = WEAPONS[id]; let slot = id === this.weapon ? W.hand : id === 'khukri' || this.g.items.count(id) > 0 ? W.rest : null; if (slot === 'back') { if (back) slot = null; back ||= id; } if (slot) b.attach(m, slot); else m.removeFromParent(); }
    b.attach(this.sheath, 'hipL'); if (bows.length) b.attach(this.quiver, 'back'); else this.quiver.removeFromParent();
  }

  // ---------------------------------------------------------------- bows
  raise(on) {
    this.aiming = on; this.sx = null; const b = this.body; this.dot.style.display = on ? '' : 'none'; if (on && !this.dot.isConnected) (this.g.ui.root || document.body).append(this.dot);
    if (on) { if (this.weapon !== 'bow') this.play('xbow_aim', 0.3, { upper: true, hold: true }); return; } this.letGo(); b.aim(0); if (/bow/.test(b.playing || '') && !this.job) b.stop(0.2);
  }
  letGo() { this.pulling = false; this.pull = this.draw = 0; this.models.bow.setDraw(0); }
  shoot(dt) {
    const g = this.g, id = this.weapon, W = WEAPONS[id]; this.body.aim(g.player.pitch); this.sway(); if (this.busy > 0 || this.job) return;
    if (id === 'bow') return this.bow(W, dt); const st = g.items.state[id], first = this.queued > 0; if (!first && !(id === 'autobow' && this.held > 0)) return;
    if (st.loaded < 1) { if (first) this.reload(); this.queued = 0; return; } if (this.wait > 0) return;
    this.queued = 0; st.loaded--; this.show(); this.play('xbow_fire', id === 'crossbow' ? 0.5 : 0.3, { upper: true });
    if (id === 'crossbow') { this.busy = 0.4; this.release(W.speed, W.dmg, W.spread, W); } else { this.wait = W.every; this.release(W.speed, W.dmg, lerp(...W.spread, clamp(this.heat / 2)), W); this.heat = Math.min(2, this.heat + 0.7); }
  }
  bow(W, dt) {
    const g = this.g; if (this.wait > 0) return;
    if (!this.pulling) { if (this.held <= 0 && this.queued <= 0) return; if (!g.items.count('arrow')) return this.empty(); this.queued = 0; this.pulling = true; this.play('bow_draw', W.draw, { upper: true, hold: true }); }
    if (this.held > 0) { this.pull += dt; const t = clamp(this.pull / W.draw); this.draw = 1 - (1 - t) ** 1.6; this.models.bow.setDraw(this.draw); if (t >= 1) { g.vitals.spend(RULES.shiver.breath * dt); if (this.body.playing === 'bow_draw') this.body.play('bow_hold', { upper: true, hold: true, fade: 0.2 }); } return; } // the last bit of a pull is the hardest
    const k = this.draw; this.letGo(); if (k < W.least) return this.body.stop(0.2); // barely drawn: he lets the string down again and keeps the arrow
    g.items.take('arrow'); this.wait = W.nock; this.play('bow_release', 0.5, { upper: true }); this.release(lerp(...W.speed, k), lerp(...W.dmg, k ** 1.4), lerp(...W.spread, k), W);
  }
  empty() { if (this.queued > 0) this.g.ui.toast('No arrows left.'); this.queued = 0; }
  release(speed, dmg, spread, W) {
    const g = this.g, P = g.player, id = this.weapon; this.sight(W.speed[1] || W.speed); // off by a little, anywhere inside a narrow cone
    const a = Math.random() * TAU, r = Math.tan(spread * DEG) * Math.sqrt(Math.random()); side.set(-dir.z, 0, dir.x).normalize(); v.crossVectors(side, dir); dir.addScaledVector(side, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
    this.arrows.shoot(muzzle, dir, speed, dmg, id); P.shake(W.shake); g.emit('shot', { weapon: id, pos: muzzle.clone(), dir: dir.clone() }); this.loud('shot', W.heard, P.pos);
  }
  // From the bow to whatever lies under the dot in the middle of the screen
  sight(full) {
    const { cam, player: P } = this.g, s = Math.sin(P.yaw), c = Math.cos(P.yaw), A = this.arrows; cam.getWorldDirection(ray); muzzle.set(P.eye.x + c * 0.18 - s * 0.55, P.eye.y - 0.12, P.eye.z - s * 0.18 - c * 0.55); if (A.firstWall(P.eye, muzzle)) muzzle.copy(P.eye);
    from.copy(cam.position).addScaledVector(ray, Math.max(0.3, v.subVectors(muzzle, cam.position).dot(ray))); to.copy(cam.position).addScaledVector(ray, 70); // what is beside or behind him does not count
    const who = A.firstBody(from, to, 0.03), wall = A.firstWall(from, to); dir.lerpVectors(from, to, Math.min(who?.t ?? 1, wall?.t ?? 1)).sub(muzzle); const far = Math.min(dir.length(), RULES.zero); dir.normalize(); dir.y += FLIGHT.gravity * far / (2 * full * full); dir.normalize();
  }
  sway() { // the whole view moves with his arm, so the dot never lies
    const { player: P, vitals: V } = this.g, R = RULES.shiver, t = this.clock, tired = clamp((this.pull - R.after) / R.over), slow = 0.0025 + 0.004 * (1 - V.stamina / 100) + 0.004 * (1 - V.health / 100) + 0.009 * tired, fast = 0.004 * tired;
    const x = (Math.sin(t * 1.1) + 0.6 * Math.sin(t * 2.3 + 1)) * slow + Math.sin(t * 29) * fast, y = (Math.sin(t * 0.9 + 2) + 0.6 * Math.sin(t * 1.9)) * slow * 0.8 + Math.sin(t * 37) * fast; if (this.sx !== null) { P.yaw += x - this.sx; P.pitch += y - this.sy; } this.sx = x; this.sy = y;
  }
  reload() { // both hands and a long moment. Running, a blow or another weapon ends it
    const g = this.g, id = this.weapon, W = WEAPONS[id], st = g.items.state[id]; if (!W.box || this.job || this.busy > 0) return; const n = Math.min(W.box - st.loaded, g.items.count('arrow')); if (n < 1) { if (st.loaded < W.box) this.g.ui.toast('No arrows left.'); return; }
    this.job = { t: 0, n, W, st }; this.play('xbow_reload', W.reload, { upper: true }); g.emit('reload', { weapon: id, step: 'start' });
  }
  loadUp(dt, free) {
    const j = this.job, g = this.g; if (!free || g.player.running || this.grip) { this.job = null; this.loading = 0; this.body.stop(0.2); return; }
    j.t += dt; this.loading = clamp(j.t / j.W.reload); if (this.loading < 1) return; g.items.take('arrow', j.n); j.st.loaded += j.n; this.job = null; this.loading = 0; this.show(); g.emit('reload', { weapon: this.weapon, step: 'done' }); this.loud('bang', 7, g.player.pos); if (this.aiming) this.play('xbow_aim', 0.3, { upper: true, hold: true });
  }

  // ---------------------------------------------------------------- being hit
  guard(n, cause, at) { // what is left of a blow when the raised weapon is in its way
    this.guarded = false; const p = at?.pos || at, P = this.g.player, G = RULES.guard, V = this.g.vitals; if (cause !== 'yeti' || !p || !this.ready || this.aiming || this.blow || V.grace > 0) return n;
    if (Math.abs(angDiff(P.facing, Math.atan2(P.pos.x - p.x, P.pos.z - p.z))) > G.arc * DEG || !V.spend(G.breath)) return n;
    this.guarded = true; this.g.emit('hit', { x: P.pos.x - Math.sin(P.facing) * 0.6, y: P.pos.y + 1.5, z: P.pos.z - Math.cos(P.facing) * 0.6, what: 'guard', weapon: this.weapon, dmg: 0 }); return n * G.less;
  }
  struck({ amount, cause, from: at }) {
    if (cause !== 'yeti' && cause !== 'tree') return; const g = this.g, P = g.player, p = at?.pos || at, soft = this.guarded; this.guarded = false; P.shake(clamp(amount / 28, 0.25, 1) * (soft ? 0.6 : 1)); this.freeze(this.body, 0.055); if (soft) return;
    const front = !p || Math.abs(angDiff(P.facing, Math.atan2(P.pos.x - p.x, P.pos.z - p.z))) < 1.6; if (this.blow && !this.blow.done) this.blow = null; this.job = null; this.loading = 0; this.queued = 0; this.letGo(); this.wait = 0;
    this.rest = 0; this.busy = Math.max(this.busy, RULES.daze); this.play(front ? 'hit_front' : 'hit_back', 0.6, { fade: 0.05 });
  }

  // ---------------------------------------------------------------- being held. A yeti that has got hold of him calls grab(itself)
  grab(e, need = RULES.grip) { if (this.grip) return false; this.letGo(); this.blow = this.job = null; this.loading = 0; this.queued = 0; this.grip = { e, need, left: need }; return true; }
  letFree() { this.grip = null; } // the yeti lets go by itself
  struggle() {
    const G = this.grip, g = this.g, P = g.player; if (!alive(G.e) || lying(G.e) || this.gap(G.e) > 1.6) return this.letFree(); if (this.queued <= 0) return;
    this.queued = 0; G.left--; P.shake(0.25); g.emit('strike', { weapon: this.weapon, kind: 'struggle', heavy: false, loose: 0, pos: P.pos, dir: P.forward }); if (G.left > 0) return;
    this.grip = null; this.busy = 0.25; P.shake(0.5); G.e.hurt(SHOVE.dmg * 2, { weapon: this.weapon, from: P.pos, point: v.set(G.e.pos.x, G.e.pos.y + 1.2, G.e.pos.z).clone(), heavy: true, push: 3, free: true });
  }
}
