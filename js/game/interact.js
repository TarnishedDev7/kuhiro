// Finds the one thing he could use right now, and carries out the simplest uses: beds, notes and hearths.
import { clamp, angDiff } from '../core/util.js';

// ---- everything worth tuning
const T = {
  reach: 1.9, spare: 0.35,          // metres: for things without a reach of their own, and how much further the current one is still held
  low: -1.4, high: 2.4,             // how far below or above his feet a thing may lie
  hero: 2.3, view: 0.85, near: 1.1, // radians to each side of where he faces and of where the camera looks. Closer than this many metres both widen
  back: 2.4, chest: 1.35,           // the camera stands about this far behind him. Walls are felt for at this height
  turn: 0.45, aim: 1,               // what a radian off his front, and off the middle of the view, counts against a whole arm's reach of distance
  keep: 0.22,                       // how much better another thing must be before the choice changes
  early: 0.25,                      // a press this many seconds before something comes into reach still counts
  scan: 0.15, wide: 6,              // seconds between two looks around, and how far they go
  grab: 0.42,                       // seconds until his hand has closed around a small thing
};
const REST = { from: 15, to: 5, morning: 6.5, evening: 18, again: 8, danger: 12, dark: 1.1, wake: 2 }; // hours of the day; hours awake before a bed heals again; metres; seconds
const HEARTH = { hold: 1.4, low: 0.35 }; // seconds; a fire takes another stick once this share of its wood is left

const LISTS = ['village', 'dressing', 'nature']; // systems that bring their own things. What happened to those is saved here, extra ones look after themselves
const value = (v, it) => (typeof v === 'function' ? v(it) : v);
const UNKNOWN = 0, YES = 1, NO = 2;

export class Interact {
  constructor(game) {
    this.game = game; this.handlers = {}; this.extra = []; this.near = []; this.pass = []; this.marks = {}; this.owner = ''; this.look = this.look.bind(this); this.reset(); this.awake = 99; this.hour = 0;
    game.on('hurt', (e) => { if (e.cause !== 'cold' && e.cause !== 'water') this.letGo(); }); game.on('mode', ({ to }) => { if (to === 'bag' || to === 'dead') this.letGo(); });
    this.handle('bed', { label: () => `Rest until ${this.until().name}`, can: () => !this.danger() || 'Not safe to sleep here', use: () => this.lieDown() });
    this.handle('note', { label: 'Read', use: (it) => { game.emit('note', { item: it }); game.ui.read?.(it); } });
    this.handle('hearth', { hold: HEARTH.hold, clip: 'kneel', label: (it) => (this.burning(it) ? 'Put on another stick' : 'Light the fire (1 stick)'), can: (it) => this.canBurn(it), use: (it) => this.burn(it) });
  }
  reset() { this.target = null; this.text = ''; this.refusal = ''; this.progress = 0; this.deed = null; this.asleep = null; this.fresh = true; this.early = 0; this.wait = 0; this.near.length = this.pass.length = 0; }

  // ---- what others call
  // o: label (text or function), hold (seconds), can(item) -> true, false or a reason in words, use(item), clip (what his body does meanwhile)
  handle(type, o) { this.handlers[type] = o; }
  add(it) { this.extra.push(it); this.wait = 0; return it; }
  remove(it) {
    let i = this.extra.indexOf(it); if (i >= 0) this.extra.splice(i, 1); if (this.target === it) this.target = null;
    i = this.near.indexOf(it); if (i >= 0) { this.near.splice(i, 1); this.pass.splice(i, 1); }
  }
  each(fn) {
    for (const s of LISTS) { const L = this.game[s].items; this.owner = s; for (let i = 0; i < L.length; i++) { L[i].key ||= `${s}:${L[i].id ?? i}`; fn(L[i]); } }
    this.owner = ''; for (let i = 0; i < this.extra.length; i++) fn(this.extra[i]);
  }
  // Remember that a thing was taken ('gone') or emptied ('searched'), also in the saved game
  mark(it, how) { it[how] = true; if (it.key) this.marks[it.key] = how; else if (how === 'gone') this.remove(it); if (this.target === it) this.target = null; this.wait = 0; }

  save() { const lit = {}; this.each((it) => { if (it.type === 'hearth' && it.key && this.burning(it)) lit[it.key] = Math.round(it.fire.fuel); }); return { marks: { ...this.marks }, awake: this.awake, lit }; }
  load({ marks = {}, awake = 99, lit = {} } = {}) {
    this.letGo(); this.reset(); this.awake = awake; this.hour = this.game.world.hour; const old = this.marks; this.marks = { ...marks };
    this.each((it) => {
      if (old[it.key]) it[old[it.key]] = false; if (this.marks[it.key]) it[this.marks[it.key]] = true;
      if (it.type === 'hearth') { it.fire?.remove(); it.fire = null; if (lit[it.key]) this.kindle(it, lit[it.key]); }
    });
  }

  // ---- choosing
  look(it) {
    if (this.owner && this.marks[it.key]) it[this.marks[it.key]] = true; // things that appear later, like the sticks of a fallen tree
    if (it.gone || it.searched) return; const p = this.game.player.pos, dx = it.pos.x - p.x, dz = it.pos.z - p.z;
    if (dx * dx + dz * dz < T.wide * T.wide) { this.near.push(it); this.pass.push(UNKNOWN); }
  }
  // lower is better, Infinity is out of the question
  score(it) {
    const p = this.game.player, q = it.pos, dx = q.x - p.pos.x, dz = q.z - p.pos.z, d = Math.hypot(dx, dz), dy = q.y - p.pos.y, mine = it === this.target, reach = (it.r || T.reach) + (mine ? T.spare : 0);
    if (d > reach || dy < T.low || dy > T.high) return Infinity; const wide = clamp(1.3 - d / T.near) * 1.4;
    const a = Math.abs(angDiff(p.facing, Math.atan2(-dx, -dz))), b = Math.abs(angDiff(p.yaw, Math.atan2(Math.sin(p.yaw) * T.back - dx, Math.cos(p.yaw) * T.back - dz))); // from him, and from the camera behind him
    if (a > T.hero + wide || b > T.view + wide) return Infinity; return d / reach + b * T.aim + a * T.turn - (mine ? T.keep : 0);
  }
  allowed(it) {
    const h = this.handlers[it.type]; if (!h || (h.can && h.can(it) === false)) return false;
    const p = this.game.player.pos, dx = it.pos.x - p.x, dz = it.pos.z - p.z, d = Math.hypot(dx, dz), k = 1 - 0.45 / Math.max(d, 0.6), y = p.y + T.chest;
    return d < 0.6 || !this.game.village.blocked(p.x, y, p.z, p.x + dx * k, y, p.z + dz * k); // not quite as far as the thing itself: it may stand against the wall
  }
  best() {
    let it = null, low = Infinity;
    for (let i = 0; i < this.near.length; i++) {
      if (this.pass[i] === NO) continue; const s = this.score(this.near[i]); if (s >= low) continue;
      if (this.pass[i] === UNKNOWN) this.pass[i] = this.allowed(this.near[i]) ? YES : NO; if (this.pass[i] === YES) { it = this.near[i]; low = s; }
    }
    return it;
  }

  update(dt) {
    const g = this.game, p = g.player, down = !!g.input.down('use'), tap = !!g.input.pressed('use'), h = g.world.hour; this.awake += (h - this.hour + 24) % 24; this.hour = h;
    if (!down) this.fresh = true; this.early = tap ? T.early : Math.max(0, this.early - dt);
    if (this.asleep) return this.sleeping(dt); if (this.deed) return this.carryOn(dt, down);
    const job = g.items.job; this.progress = job ? g.items.progress : 0;
    if (g.mode !== 'play' || p.locked || g.combat.busy || job) { this.target = null; this.refusal = ''; this.text = job?.text || ''; return; }
    const seek = (this.wait -= dt) <= 0; if (seek) { this.wait = T.scan; this.near.length = this.pass.length = 0; this.each(this.look); }
    const it = this.best(); if (it !== this.target || seek) this.name(it); if (!it || this.refusal) return;
    const o = this.handlers[it.type], hold = value(o.hold, it) || 0; if (hold ? down && this.fresh : this.early > 0) this.start(it, o, hold);
  }
  name(it) { // the words on the screen. refusal: they say why it cannot be used
    this.target = it; this.refusal = ''; if (!it) { this.text = ''; return; }
    const o = this.handlers[it.type], can = o.can ? o.can(it) : true; if (typeof can === 'string') this.refusal = can; this.text = this.refusal || (typeof o.label === 'function' ? o.label(it) : it.label || o.label) || '';
  }

  // ---- doing. Things with `hold` need the key kept down, small things are taken in one movement
  start(it, o, hold) {
    this.early = 0; this.fresh = false; if (!hold && !o.clip) { this.wait = 0; o.use(it); return; }
    const p = this.game.player, clip = value(o.clip, it), d = this.deed = { it, o, clip, t: 0, time: hold || T.grab, hold: hold > 0, last: 0, taken: false }; p.locked = true; p.face?.(it.pos);
    const secs = clip ? p.body.play(clip, { fade: 0.15, hold: d.hold }) || 0 : 0; d.last = Math.max(d.time, secs * 0.85); this.tell('start', d);
  }
  carryOn(dt, down) {
    const d = this.deed, I = this.game.input; d.t += dt; if (d.hold) this.progress = clamp(d.t / d.time); if ((d.it.gone && !d.taken) || (d.hold && !down)) return this.letGo();
    if (d.hold && d.t >= d.time) { d.taken = true; this.letGo(); d.o.use(d.it); return; }
    if (!d.taken && d.t >= d.time) { d.taken = true; this.tell('done', d); d.o.use(d.it); } // then he straightens up, unless somebody is in a hurry
    if (d.taken && (d.t >= d.last || Math.hypot(I.move.x, I.move.z) > 0.4)) this.letGo();
  }
  letGo() {
    const d = this.deed; if (!d) return; this.deed = null; this.progress = 0; this.wait = 0; this.game.player.locked = false; if (d.clip && (d.hold || d.t < d.last)) this.game.player.body.stop(0.25);
    if (d.hold || !d.taken) this.tell(d.taken ? 'done' : 'stop', d);
  }
  tell(type, d) { const q = d.it.pos; this.game.emit('work', { type, what: d.it.type, id: d.it.kind || d.it.type, time: d.time, x: q.x, y: q.y, z: q.z }); } // the same event as for slow work in items.js

  // ---- beds: time passes and wounds close a little. Lying down again soon after only passes the time
  until() { const h = this.game.world.hour, morning = h >= REST.from || h < REST.to; return { name: morning ? 'morning' : 'evening', hours: ((morning ? REST.morning : REST.evening) - h + 24) % 24 }; }
  danger() { const g = this.game, p = g.player.pos; if (g.enemies.threat > 0.15) return true; for (const e of g.enemies.list) if (e.hp > 0 && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < REST.danger) return true; return false; }
  lieDown() { const g = this.game; this.asleep = { t: 0, hours: this.until().hours, woke: false }; this.target = null; this.text = ''; g.setMode('cine'); g.ui.fade(1, REST.dark); }
  sleeping(dt) {
    const g = this.game, s = this.asleep; s.t += dt;
    if (!s.woke && s.t > REST.dark + 0.2) { s.woke = true; g.world.skip(s.hours); g.vitals.sleep(this.awake >= REST.again); this.awake = 0; this.hour = g.world.hour; g.ui.fade(0, 1.6); }
    if (s.t > REST.wake) { this.asleep = null; g.setMode('play'); g.save('rest'); }
  }

  // ---- hearths: one stick, and the room is warm for a while
  burning(it) { return !!it.fire && it.fire.fuel > 0; }
  canBurn(it) { const lit = this.burning(it); if (lit && it.fire.fuel > it.full * HEARTH.low) return false; return this.game.items.count('stick') > 0 || (lit ? false : 'One stick would light this fire'); }
  kindle(it, fuel) { it.fire = this.game.fires.add({ pos: it.pos, kind: it.kind === 'camp' ? 'camp' : 'stove', ...(fuel && { fuel }) }); it.full = Math.max(it.full || 0, it.fire.fuel); }
  burn(it) { const g = this.game; if (!g.items.take('stick')) return; it.fire?.remove(); this.kindle(it); g.fires.burst(it.pos, 'sparks'); g.emit('use', { id: 'stick' }); g.ui.toast('The fire catches'); }
}
