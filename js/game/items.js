// What he carries, and the slow work of keeping it usable: sharpening, mending, making arrows.
// Nothing is endless. The village holds a fixed amount of everything, dealt out anew over its containers in every game.
import { clamp, rng } from '../core/util.js';

// ================================================================== EVERY NUMBER OF THE THINGS HE CARRIES
export const DEFS = {
  khukri: { name: 'Khukri', kind: 'weapon', slot: 1, max: 1, one: 'a khukri', desc: 'It has never left his side.' },
  axe: { name: 'Makeshift axe', kind: 'weapon', slot: 2, max: 1, one: 'a makeshift axe', desc: 'A stone tied to a stick. It will not last.' },
  bow: { name: 'Bow', kind: 'weapon', slot: 3, max: 1, one: 'a bow', desc: 'Quiet, if the hand is steady.' },
  crossbow: { name: 'Crossbow', kind: 'weapon', slot: 4, max: 1, one: 'a crossbow', desc: 'One heavy shot, then a long wait.' },
  autobow: { name: 'Automatic bow', kind: 'weapon', slot: 5, max: 1, one: 'an automatic bow', desc: 'It loads itself, and empties the quiver just as fast.' },
  arrow: { name: 'Arrow', kind: 'ammo', slot: 0, max: 20, one: 'an arrow', many: 'arrows', desc: 'A straight stick with a sharp stone on the end.' },
  stick: { name: 'Stick', kind: 'material', slot: 0, max: 10, one: 'a stick', many: 'sticks', desc: 'Dead wood, dry and straight enough.' },
  stone: { name: 'Stone', kind: 'material', slot: 0, max: 4, one: 'a stone', many: 'stones', desc: 'Flat and gritty. It lasts for two sharpenings.' },
  flint: { name: 'Arrowhead stone', kind: 'material', slot: 0, max: 10, one: 'an arrowhead stone', many: 'arrowhead stones', desc: 'Dark stone that breaks sharp.' },
  cord: { name: 'Cord', kind: 'material', slot: 0, max: 2, one: 'a length of cord', many: 'lengths of cord', desc: 'Twisted yak hair, enough to tie one axe.' },
  dressing: { name: 'Dressing', kind: 'aid', slot: 0, max: 4, one: 'a dressing', many: 'dressings', desc: 'Clean cloth, torn into strips.' },
  food: { name: 'Food', kind: 'aid', slot: 0, max: 3, one: 'some food', many: 'meals', desc: 'Cold potatoes and dried cheese.' },
  tea: { name: 'Butter tea', kind: 'aid', slot: 0, max: 3, one: 'a flask of tea', many: 'flasks of tea', desc: 'Salt and butter, and still some warmth in the flask.' },
  kerosene: { name: 'Kerosene', kind: 'aid', slot: 0, max: 3, one: 'a can of kerosene', many: 'cans of kerosene', desc: 'One fill for the lantern.' },
};
const START = { khukri: 1, dressing: 1 }; // what he arrives with
const FRESH = { khukri: { edge: 1 }, axe: { edge: 1, wear: 1 }, crossbow: { loaded: 0 }, autobow: { loaded: 0 }, stone: { used: 0 } }; // 1 is sharp and whole, 0 is dull and broken. used: a stone that has done one of its two sharpenings

// Slow work. time: seconds. heard: metres. every: seconds between two strokes. clip: what his body does. What a blow costs an edge stands in combat.js
const WORK = {
  arrow: { time: 1.5, cost: { stick: 1, flint: 1 }, heard: 5, every: 0.7, clip: 'kneel', text: 'Making arrows' },
  axe: { time: 7, cost: { stick: 1, stone: 1, cord: 1 }, heard: 8, every: 1.4, clip: 'kneel', text: 'Tying an axe' },
  repair: { time: 5, cost: { stick: 1, stone: 1 }, heard: 10, every: 1.1, clip: 'kneel', text: 'Mending the axe' },
  sharpen: { time: 4, cost: { stone: 1 }, heard: 14, every: 0.8, clip: 'sharpen', text: 'Sharpening' },
};
const MENDED = 0.7; // edge of the axe after a new stone was tied on, unless it was sharper
const USE = {
  dressing: { time: 2.6, clip: 'bandage', text: 'Dressing the wound', heal: 45 },
  tea: { time: 2.2, clip: 'drink', text: 'Drinking', warm: 35, steady: 90 },
  food: { time: 2.4, clip: 'drink', text: 'Eating', heal: 12, warm: 8, breath: true },
  kerosene: { time: 2.4, clip: 'kneel', text: 'Filling the lantern', oil: 1 },
};
const QUIET = 0.5;  // work needs a threat below this
const SEARCH = 0.9, BREAK = 1.2, CRACK = 9; // seconds to go through a container and to break off arrowhead stone, and how far that is heard
const PICK = { stick: [2, 4], flint: [2, 3], stone: [1, 1] }; // how many lie in one place, when the place itself does not say

// What all containers of the village hold together at normal difficulty, and how many lie in one place.
const VILLAGE = { dressing: [6, 1], food: [4, 1], tea: [4, 1], kerosene: [4, 1], arrow: [4, 2], stick: [6, 2], stone: [2, 1], flint: [2, 1] };
const MOST = 3; // different things in one container
// How likely each kind of container is to hold what. Kinds that are not named here use `any`.
const KINDS = {
  any: { dressing: 1, food: 1, tea: 1, kerosene: 1, arrow: 0.5, stick: 0.5, stone: 0.3, flint: 0.3 },
  shelf: { food: 3, tea: 3, kerosene: 2, dressing: 1 },
  chest: { dressing: 4, arrow: 2, food: 1, kerosene: 1, flint: 0.6 },
  basket: { stick: 3, food: 2, flint: 1.5, stone: 1, arrow: 1 },
  sack: { food: 4, tea: 1, stone: 0.5 },
  crate: { kerosene: 3, food: 2, dressing: 1, arrow: 1 },
  bag: { dressing: 4, food: 2, tea: 2, arrow: 0.5 },
  wood: { stick: 8, stone: 0.5 },
  tools: { stone: 3, flint: 3, stick: 2, kerosene: 1, arrow: 1 },
};
// Things that lie in the village exactly once. ids: the containers to use, by id, first one that exists. If none does, the best one near
// `where` is taken: a house or spot of data/village.json, or [x, z]. inside: it has to be a room.
const FINDS = [
  { give: { cord: 1, stick: 1 }, ids: [], where: 'gate', like: ['wood', 'tools', 'basket'] },
  { give: { axe: 1 }, ids: [], where: 'h3', like: ['wood', 'tools', 'chest'] },
  { give: { bow: 1, arrow: 3 }, ids: [], where: 'lodge', like: ['chest', 'shelf'], inside: true },
  { give: { crossbow: 1, arrow: 2 }, ids: [], where: 'h10', like: ['chest', 'crate'], inside: true },
  { give: { autobow: 1, arrow: 3 }, ids: [], where: 'h21', like: ['chest', 'crate'], inside: true },
];

// ==================================================================
const ORDER = Object.keys(DEFS), WEAPONS = ORDER.filter((id) => DEFS[id].slot), SLOT = Object.fromEntries(WEAPONS.map((id) => [id, 'slot' + DEFS[id].slot]));
const words = (id, n) => (n === 1 ? DEFS[id].one : `${n} ${DEFS[id].many}`);
const sentence = (pairs) => { const w = pairs.map(([id, n]) => words(id, n)), s = w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w.at(-1)}` : w[0]; return s.charAt(0).toUpperCase() + s.slice(1); };
const clone = (o) => JSON.parse(JSON.stringify(o));
const hash = (s) => { let h = 7; for (const c of String(s)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h; };

export class Items {
  constructor(game) {
    this.game = game; this.defs = DEFS; this.job = null; this.wish = ''; this.fill();
    game.on('hurt', (e) => { if (e.cause !== 'cold' && e.cause !== 'water') this.stop(); }); game.on('mode', ({ to }) => { if (to === 'bag' || to === 'dead') this.stop(); }); // he puts his work down to look into the bag
  }
  async preload() { this.map = await (await fetch('data/village.json')).json(); }
  init() {
    const I = this.game.interact, some = (one, many) => (it) => (this.amount(it) > 1 ? many : one), low = (it) => it.pos.y - this.game.player.pos.y < 0.75;
    I.handle('loot', { hold: SEARCH, clip: (it) => (low(it) ? 'kneel' : 'pickup'), label: (it) => it.label || 'Search', use: (it) => this.open(it) });
    I.handle('stick', { clip: 'pickup', label: some('Take the stick', 'Take the sticks'), can: () => this.room('stick'), use: (it) => this.collect(it) });
    I.handle('stone', { clip: 'pickup', label: some('Take the stone', 'Take the stones'), can: () => this.room('stone'), use: (it) => this.collect(it) });
    I.handle('flint', { hold: BREAK, clip: 'kneel', label: 'Break off arrowhead stone', can: () => this.room('flint'), use: (it) => { this.game.emit('noise', { x: it.pos.x, z: it.pos.z, r: CRACK, kind: 'stone' }); this.collect(it); } });
    I.handle('arrow', { clip: 'pickup', label: (it) => it.label || 'Take the arrow', can: () => this.room('arrow'), use: (it) => { this.say([['arrow', this.add('arrow', this.game.combat.arrows.collect(it))]]); I.mark(it, 'gone'); } });
  }

  // ---------------------------------------------------------------- saving. A new game deals the village out anew
  fill({ bag = START, equipped = 'khukri', state = {}, seed = (Math.random() * 1e9) | 0, inside = {}, left = {} } = {}) { Object.assign(this, { bag: { ...bag }, equipped, state: { ...clone(FRESH), ...clone(state) }, seed, inside: clone(inside), left: { ...left } }); }
  save() { const { bag, equipped, state, seed, inside, left } = this; return clone({ bag, equipped, state, seed, inside, left }); }
  load(d) { this.stop(); this.wish = ''; this.fill(d); if (!d?.inside) this.deal(); }

  // ---------------------------------------------------------------- the bag
  count(id) { return this.bag[id] || 0; }
  space(id) { return DEFS[id].max - this.count(id); }
  room(id) { return this.space(id) > 0 ? true : `You cannot carry more ${DEFS[id].many}`; }
  // returns how many fitted
  add(id, n = 1) {
    if (!DEFS[id]) return 0; const had = this.count(id), got = Math.min(n, this.space(id)); if (got <= 0) return 0;
    this.bag[id] = had + got; if (!had && DEFS[id].slot) this.state[id] = { ...FRESH[id] }; this.game.emit('item', { id, n: got }); return got;
  }
  take(id, n = 1) { if (id === 'khukri' || this.count(id) < n) return false; this.bag[id] -= n; if (!this.bag[id] && this.equipped === id) this.equip('khukri'); return true; }
  broken(id) { return id === 'axe' && this.state.axe.wear <= 0; }
  equip(id) {
    if (!DEFS[id]?.slot || !this.count(id)) return false; if (this.broken(id)) return this.no('The axe is broken. It needs a stick and a stone.');
    if (this.equipped !== id) { this.equipped = id; this.game.emit('equip', { id }); } return true;
  }
  after(id) { const own = WEAPONS.filter((k) => this.count(k) && !this.broken(k)); return own[(own.indexOf(id) + 1) % own.length]; } // the next weapon he could take in hand
  // for the bag on the screen, in a fixed order
  list() { return ORDER.filter((id) => this.count(id)).map((id) => ({ id, n: this.count(id), def: DEFS[id], equipped: id === this.equipped, condition: this.condition(id), state: this.state[id] })); }
  condition(id) {
    const s = this.state[id]; if (!s) return ''; if (id === 'stone') return s.used ? 'One is half worn' : ''; if ('loaded' in s) return s.loaded ? `${sentence([['arrow', Math.round(s.loaded)]])} loaded` : 'Not loaded'; if (!('edge' in s)) return '';
    if (this.broken(id)) return 'Broken'; const edge = s.edge > 0.65 ? 'Sharp' : s.edge > 0.3 ? 'Losing its edge' : 'Dull'; return s.wear < 0.35 ? `${edge}, and the head is loose` : edge;
  }
  no(text) { this.game.ui.toast(text); return false; }
  say(pairs) { pairs = pairs.filter(([, n]) => n > 0); if (pairs.length) this.game.ui.toast(sentence(pairs)); }

  // ---------------------------------------------------------------- slow work with both hands. Any blow ends it, and so does any wish to move or fight
  // Why something cannot be done now, in words for the screen, empty when it can. what: arrow, axe, sharpen, repair, use
  why(what, id) {
    const g = this.game, s = this.state[id]; if (this.job || g.interact.deed || g.player.locked || !g.player.grounded) return 'Not now'; if (g.player.inWater > 0.4) return 'Not in the water';
    if (what === 'use') return this.useless(id); if (g.enemies.threat > QUIET) return 'Not with something this close';
    if (what === 'sharpen') { if (!this.count(id) || s?.edge === undefined) return 'Nothing to sharpen'; if (this.broken(id)) return 'It has to be mended first'; if (s.edge > 0.95) return 'It is sharp enough'; }
    if (what === 'repair') { if (!this.count('axe')) return 'Nothing to mend'; if (this.state.axe.wear > 0.95) return 'It holds well enough'; }
    if (what === 'axe' && this.count('axe')) return 'One axe is enough'; if (what === 'arrow' && !this.space('arrow')) return this.room('arrow');
    const miss = Object.entries(WORK[what].cost).filter(([k, n]) => this.count(k) < n); return miss.length ? `Needs ${sentence(miss).toLowerCase()}` : '';
  }
  useless(id) {
    const { vitals: v, lantern } = this.game; if (!USE[id]) return 'Nothing to do with that'; if (!this.count(id)) return `No ${DEFS[id].name.toLowerCase()} left`;
    if (id === 'dressing' && v.health > 99) return 'No wound to dress'; if (id === 'food' && v.health > 99 && v.stamina > 95) return 'Not hungry'; if (id === 'tea' && v.warmth > 92 && v.fear < 0.15) return 'Not cold enough to waste it';
    return id !== 'kerosene' ? '' : !lantern.have ? 'Nothing to fill' : lantern.oil > 0.9 ? 'The lantern is full' : '';
  }
  // All of these return the seconds it will take, or false
  craft(id = 'arrow', n = 1) {
    if (id !== 'arrow' && id !== 'axe') return false; const w = WORK[id], why = this.why(id); if (why) return this.no(why); let made = 0;
    const turns = Math.max(1, Math.min(n, this.space(id), ...Object.entries(w.cost).map(([k, c]) => Math.floor(this.count(k) / c))));
    return this.start(id, { ...w, turns, text: id === 'arrow' && turns === 1 ? 'Making an arrow' : w.text, each: () => { this.pay(w.cost); made += this.add(id); }, end: () => { this.say([[id, made]]); if (made && id === 'axe') this.equip('axe'); } });
  }
  sharpen(id = this.equipped) {
    const why = this.why('sharpen', id); if (why) return this.no(why); this.equip(id);
    return this.start('sharpen', { ...WORK.sharpen, id, text: `Sharpening the ${id}`, each: () => { const s = this.state.stone; if (s.used) this.pay(WORK.sharpen.cost); else s.used = 1; this.state[id].edge = 1; this.no(`The ${id} is sharp again`); } });
  }
  repair(id = 'axe') {
    const why = this.why('repair', id); if (why) return this.no(why);
    return this.start('repair', { ...WORK.repair, id, each: () => { this.pay(WORK.repair.cost); const s = this.state.axe; s.wear = 1; s.edge = Math.max(s.edge, MENDED); this.no('It will hold for a while'); } });
  }
  pay(cost) { for (const id in cost) { this.take(id, cost[id]); if (id === 'stone') this.state.stone.used = 0; } } // the half worn stone goes first: it still makes an axe head
  use(id) {
    if (DEFS[id]?.slot) return this.equip(id); const why = this.why('use', id); if (why) return this.no(why); const u = USE[id];
    return this.start('use', { ...u, id, each: () => {
      const { vitals: v, lantern } = this.game; this.take(id); if (u.heal) v.heal(u.heal); if (u.warm) v.warm(u.warm); if (u.breath) v.stamina = 100; if (u.steady) v.soothe(u.steady); if (u.oil) lantern.oil = u.oil; this.game.emit('use', { id });
    } });
  }

  get progress() { const j = this.job; return j ? clamp((j.done + j.t / j.time) / j.turns) : 0; }
  // event `work` {type, what, id, time, x, y, z}, for sound and for anyone who wants to watch. type: start, stroke, done, stop. what: arrow, axe, repair, sharpen, use, or the type of the thing in his hands (loot, stick ...)
  tell(type, j) { const p = this.game.player.pos; this.game.emit('work', { type, what: j.what, id: j.id || j.what, time: j.time, x: p.x, y: p.y, z: p.z }); }
  start(what, job) {
    const g = this.game, j = this.job = { turns: 1, ...job, what, t: 0, done: 0, tick: 0.35, free: false, begun: false };
    if (g.mode === 'bag') g.setMode('play'); return j.time * j.turns; // it takes its time out there, so the bag closes
  }
  stop() { const j = this.job; if (!j) return; this.job = null; if (!j.begun) return; this.game.player.locked = false; this.game.player.body.stop(0.25); this.tell(j.done >= j.turns ? 'done' : 'stop', j); j.end?.(); }
  toil(dt, j) {
    const g = this.game, I = g.input, p = g.player; if (!j.begun) { if (g.combat.busy) return; j.begun = p.locked = true; p.body.play(j.clip, { fade: 0.25, hold: true }); this.tell('start', j); } // first the blow or the drawing of a weapon comes to its end
    const push = Math.hypot(I.move.x, I.move.z) > 0.4; if (!push) j.free = true; // the key he was still holding when he began does not count
    if ((push && j.free) || I.pressed('strike') || I.pressed('ready')) return this.stop();
    if (j.heard && (j.tick -= dt) <= 0) { j.tick += j.every; this.tell('stroke', j); g.emit('noise', { x: p.pos.x, z: p.pos.z, r: j.heard, kind: j.what === 'sharpen' ? 'sharpen' : 'craft' }); }
    if ((j.t += dt) < j.time) return; j.t -= j.time; j.done++; j.each(); if (j.done >= j.turns) this.stop();
  }

  // The keys for weapons and for the quick dressing are read here and nowhere else.
  // What was asked for during a blow, or while another weapon is still being drawn, happens as soon as his hands are free
  update(dt) {
    const { input: I, combat, player, mode } = this.game; if (mode !== 'play') { this.wish = ''; this.stop(); return; }
    let want = ''; for (const id of WEAPONS) if (I.pressed(SLOT[id])) want = id; if (I.pressed('next')) want = this.after(DEFS[this.wish]?.slot ? this.wish : this.equipped);
    if (want) this.stop(); else if (I.pressed('heal') && !this.job) want = 'dressing'; if (want) this.wish = want;
    if (this.job) return this.toil(dt, this.job); if (this.wish && !player.locked && !combat.busy) { const id = this.wish; this.wish = ''; this.use(id); }
  }

  // ---------------------------------------------------------------- finding things
  // Sticks and stones lying about. What does not fit in the bag stays where it is
  amount(it) {
    const key = it.key || it.id; if (this.left[key]) return this.left[key]; const r = rng(this.seed + hash(key)), [a, b] = PICK[it.type] || [1, 1], n = it.n ?? Math.floor(a + r() * (b - a + 1));
    return Math.max(1, Math.floor(n * this.game.diff.loot + r()));
  }
  collect(it) { const id = it.type, key = it.key || it.id, all = this.amount(it), got = this.add(id, all); if (got < all) this.left[key] = all - got; else { delete this.left[key]; this.game.interact.mark(it, 'gone'); } this.say([[id, got]]); }
  // A container. One that has `give: {id: n}` holds exactly that
  open(box) {
    const inside = this.inside[box.key] || (box.inside ||= box.give ? { ...box.give } : this.roll(box)), got = [], stay = [];
    for (const [id, n] of Object.entries(inside)) { const k = this.receive(id, n); if (k) got.push([id, k]); if (k < n) stay.push([id, inside[id] = n - k]); else delete inside[id]; }
    this.say(got); if (stay.length) this.no(`No room for ${sentence(stay).toLowerCase()}`); else { if (!got.length) this.no('Nothing left'); this.game.interact.mark(box, 'searched'); }
  }
  receive(id, n) { if (id === 'axe' && this.count('axe')) { this.state.axe = { ...FRESH.axe }; return n; } return this.add(id, n); } // a second axe takes the place of the worn one

  boxes() {
    const g = this.game, out = [];
    g.interact.each((it) => { if (it.type === 'loot' && it.key) out.push({ id: it.id, key: it.key, kind: it.kind, give: it.give, x: it.pos.x, z: it.pos.z, inside: !!g.village.roomAt(it.pos.x, it.pos.z, it.pos.y), n: it.give ? MOST : 0 }); });
    return out.sort((a, b) => (a.key < b.key ? -1 : 1));
  }
  spot(name) { return Array.isArray(name) ? { x: name[0], z: name[1] } : this.map.houses.find((h) => h.id === name) || this.map.spots[name] || this.map.spots.start; }
  // the container for a thing that must exist: the named one, else the best near the place, counted in metres
  home(find, boxes) {
    const at = this.spot(find.where), cost = (b) => Math.hypot(b.x - at.x, b.z - at.z) + (find.like.includes(b.kind) ? 0 : 6) + (find.inside && !b.inside ? 25 : 0), free = boxes.filter((b) => !b.n);
    for (const id of find.ids) { const b = free.find((q) => q.id === id); if (b) return b; } return free.reduce((a, b) => (!a || cost(b) < cost(a) ? b : a), null);
  }
  deal() {
    const boxes = this.boxes(), r = rng(this.seed), put = (b, id, n) => { const o = this.inside[b.key]; o[id] = (o[id] || 0) + n; b.n++; }; for (const b of boxes) this.inside[b.key] = { ...b.give };
    for (const f of FINDS) { const b = this.home(f, boxes); if (b) for (const id in f.give) put(b, id, f.give[id]); }
    for (const id in VILLAGE) {
      const [all, lot] = VILLAGE[id]; let n = Math.floor(all * this.game.diff.loot + r());
      while (n > 0) { // a full container is less and less likely to get another thing
        const w = boxes.map((b) => (b.n >= MOST ? 0 : ((KINDS[b.kind] || KINDS.any)[id] || 0.04) / (1 + 1.5 * b.n * b.n))), sum = w.reduce((a, b) => a + b, 0); if (!sum) break;
        let k = r() * sum, i = 0; while (i < w.length - 1 && (k -= w[i]) > 0) i++; put(boxes[i], id, Math.min(n, lot)); n -= lot;
      }
    }
  }
  roll(box) { const r = rng(this.seed + hash(box.id)), out = {}, kind = KINDS[box.kind] || KINDS.any; for (const id in kind) if (r() < kind[id] * 0.12 * this.game.diff.loot) out[id] = 1; return out; } // for containers that did not exist when the game began
}
