// The five still hiding in the village: finding them, winning their trust, walking them up to the monastery.
import * as THREE from 'three';
import { clamp, angDiff } from '../core/util.js';

// room: hides indoors. at: hides outdoors, near this point.
const PEOPLE = [
  { id: 'phurba', name: 'Phurba', age: 74, who: 'Grew potatoes here all his life.', room: 'h17', corner: 0, pair: 'doma', gift: { flint: 3 } },
  { id: 'doma', name: 'Doma', age: 69, who: 'His wife. She would not leave without him.', room: 'h17', corner: 1, pair: 'phurba', gift: { tea: 1, food: 1 } },
  { id: 'bikash', name: 'Bikash', age: 23, who: 'A porter, up from the lower valley with a load.', at: [-487, 929], gift: { stick: 4 } },
  { id: 'lobsang', name: 'Lobsang', age: 57, who: 'A monk. He came down to sit with a sick man.', room: 'h10', corner: 1, gift: { dressing: 2 } },
  { id: 'kamala', name: 'Kamala', age: 41, who: 'Cooked for the trekkers at the lodge.', room: 'lodge', corner: 0, gift: { food: 2, kerosene: 1 } },
];
export const LINES = {
  call: ['Who is out there?', 'Please. Go away.', 'Is someone there?', 'I can hear you walking.', 'Ama... is it morning?'],
  afraid: ['No. No, stay back.', 'Please, I have nothing.', 'Don\'t. Please don\'t.', 'Get away from me!'],
  soften: ['You... understood me?', 'You are not like them.', 'Your eyes. You have a man\'s eyes.'],
  follow: ['All right. I\'ll come.', 'You go first.', 'Not too fast, please.', 'I\'m behind you.', 'Let\'s go, then.'],
  wait: ['I\'ll stay here.', 'Don\'t be long.', 'You will come back?', 'All right. I\'ll wait.'],
  hush: ['Shh. Something\'s there.', 'Did you hear that?', 'Don\'t move.'],
  flee: ['Run!', 'It\'s here!', 'Help me!'],
  bitten: ['It bit me.', 'My arm... it got my arm.', 'It\'s not deep. Is it?'],
  worse: ['I\'m so cold.', 'My hands feel wrong.', 'Don\'t look at me like that.', 'I can smell you.'],
  turning: ['Get back. Get back from me.'],
  cured: ['That\'s better. Thank you.', 'It\'s stopped burning.'],
  home: ['The door. We made it.', 'I thought I would not see it again.', 'Thank you. Truly.'],
  gift: ['Take this. You need it more.', 'I saved these. Here.', 'It\'s not much.'],
};
export const GUTS = { calm: ['Not hurting you.', 'Still me.', 'Easy. Easy.'], go: ['Stay close.', 'With me.'], stay: ['Wait here.'], lost: ['Too late.', 'Sorry.'] };
const NAMES = Object.keys(LINES);
const WALK = 2.5, RUN = 4.2, SICK = 150, NEAR = 45, TRUST = { reach: 4.5, crouch: 2.5, stand: 6 };
const GONE = (s) => s.state === 'turned' || s.state === 'dead';
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Survivors {
  constructor(game) {
    this.game = game; this.list = []; this.crumbs = []; this.last = {}; this.hush = 0;
  }
  init() {
    const g = this.game;
    this.graph();
    this.list = PEOPLE.map((def, i) => {
      const s = { ...def, index: i, def, pos: new THREE.Vector3(), home: new THREE.Vector3(), radius: 0.3 };
      s.hurt = (n, o) => this.hurt(s, o);
      s.item = { type: 'survivor', s, pos: s.pos, r: 2.3, id: s.id };
      this.hiding(s);
      g.interact.add?.(s.item);
      return s;
    });
    g.interact.handle?.('survivor', {
      label: ({ s }) => this.cures(s) ? `Dress ${s.name}'s wound` : s.state === 'saved' ? `Speak to ${s.name}` : s.state === 'follow' ? `Tell ${s.name} to wait` : `Tell ${s.name} to follow`,
      can: ({ s }) => !!s && !GONE(s) && (this.cures(s) || (s.state === 'saved' ? !s.given && !s.walking : s.trusted && s.state !== 'flee')),
      hold: ({ s }) => this.cures(s) ? 2.6 : 0,
      clip: ({ s }) => this.cures(s) ? 'bandage' : null,
      use: ({ s }) => this.use(s),
    });
    this.load();
  }

  get saved() { return this.list.filter((s) => s.state === 'saved').length; }
  get resolved() { return this.list.length > 0 && this.list.every((s) => s.state === 'saved' || GONE(s)); }
  cures(s) { return s.bitten && !GONE(s) && this.game.items.count('dressing') > 0; }

  // ---- words: one voice at a time, never the same line twice running
  speak(pool, who, must = false) {
    if (this.quiet > 0) { if (must) this.next = [pool, who]; return false; }
    const options = Array.isArray(pool) ? pool : [pool];
    const fresh = options.filter((t) => t !== this.said), text = ((a) => a[Math.floor(Math.random() * a.length)])(fresh.length ? fresh : options);
    if (text === this.said) return false;
    const secs = clamp(1.4 + text.length * 0.05, 2, 4.5);
    this.said = text; this.quiet = secs + 0.4;
    this.game.ui.say(text, secs, who);
    return true;
  }
  line(s, key, must) { return this.speak(LINES[key], s.seen ? s.name : 'A voice', must); }
  guts(key) { if (this.gutsWait <= 0 && this.speak(GUTS[key], 'Guts')) this.gutsWait = 40; }
  event(type, s) { this.game.emit('survivor', { type, s, x: s.pos.x, z: s.pos.z }); }

  // ---- where they hide
  room(id) { return this.game.village.rooms.find((r) => r.id === id); }
  local(r, x, z) { const c = Math.cos(r.a), n = Math.sin(r.a); return { x: r.x + x * c + z * n, y: r.y, z: r.z - x * n + z * c }; }
  // the first of the wanted places that the walls and furniture leave free
  free(tries) {
    const v = this.game.village, p = new THREE.Vector3(), best = new THREE.Vector3(); let low = Infinity;
    for (const t of tries) {
      p.set(t.x, t.y, t.z); v.collide(p, 0.32, 1.2);
      const off = Math.hypot(p.x - t.x, p.z - t.z);
      if (off < low) { low = off; best.copy(p); }
      if (off < 0.05) break;
    }
    return best;
  }
  spotIn(r, corner) {
    const side = corner ? 1 : -1, tries = [];
    for (const back of [0.6, 1.1, 1.7, 2.4]) for (const out of [0.6, 1.2, 2]) tries.push(this.local(r, side * (r.hw - out), -(r.hd - back)));
    return this.free(tries);
  }
  hiding(s) {
    const r = s.room && this.room(s.room);
    if (r) s.home.copy(this.spotIn(r, s.corner));
    else {
      const [x, z] = s.at || [this.game.village.centre.x, this.game.village.centre.z], tries = [];
      for (let k = 0; k < 24; k++) { const a = k * 2.4, d = k * 0.25, X = x + Math.sin(a) * d, Z = z + Math.cos(a) * d; tries.push({ x: X, y: this.ground(X, Z, 1e4), z: Z }); }
      s.home.copy(this.free(tries));
    }
    s.home.y = this.ground(s.home.x, s.home.z, s.home.y + 0.5);
    s.face = r ? Math.atan2(r.door.x - s.home.x, r.door.z - s.home.z) : 2.2;
  }
  ground(x, z, y) { const d = this.game.village.deckAt(x, z, y); return d ? d.y : this.game.hf.at(x, z); }

  // ---- save and load
  save() {
    return { list: this.list.map((s) => ({ state: s.state, p: [s.pos.x, s.pos.y, s.pos.z], f: s.facing, trusted: s.trusted, seen: s.seen, bitten: s.bitten, ill: s.ill, hits: s.hits, given: s.given })) };
  }
  load(d) {
    this.crumbs.length = 0; this.quiet = 0; this.next = null; this.said = ''; this.gutsWait = 0; this.hush = 0;
    for (const s of this.list) {
      const k = d?.list?.[s.index];
      s.body?.remove(); s.body = this.game.bodies.make('villager', { seed: s.index + 3, name: s.id });
      Object.assign(s, { state: 'hidden', trusted: false, seen: false, bitten: false, ill: 0, hits: 0, given: false, trust: 0, path: null, walking: false, speed: 0, clip: '', call: 3 + s.index * 2, stuck: 0, calm: 0, since: 0, closest: Infinity, facing: s.face, hp: 1, mutter: 20 });
      s.pos.copy(s.home);
      if (k) {
        Object.assign(s, { state: k.state, facing: k.f, trusted: k.trusted, seen: k.seen, bitten: k.bitten, ill: k.ill, hits: k.hits, given: k.given });
        s.pos.fromArray(k.p);
        if (s.state === 'flee') s.state = 'wait';
      }
      if (GONE(s)) s.hp = 0;
      if (s.state === 'saved') { s.pos.copy(this.seat(s)); s.facing = this.room('gompa')?.a ?? 0; }
      if (s.state === 'turned') { s.body.remove(); s.body = null; }
      this.place(s);
      if (s.state === 'dead') this.pose(s, 'die_front');
    }
  }

  // ---- what happens to them
  hurt(s, o) {
    if (GONE(s) || s.state === 'saved') return;
    s.hits++; s.trusted = true; s.seen = true;
    if (s.hits >= 4) { s.state = 'dead'; s.hp = 0; s.bitten = false; s.clip = ''; this.pose(s, 'die_front'); this.event('dead', s); this.guts('lost'); return; }
    if (!s.bitten) this.bite(s); else s.ill = Math.max(8, s.ill - 30);
    s.body.play('hit_front');
    this.flee(s);
  }
  bite(s) { if (GONE(s) || s.state === 'saved' || s.bitten) return; s.bitten = true; s.ill = SICK; this.event('bitten', s); this.line(s, 'bitten', true); }
  flee(s) {
    if (s.state === 'flee') return;
    let best = null, low = Infinity;
    for (const r of this.game.village.rooms) { const d = flat(r.door, s.pos); if (d < low) { low = d; best = r; } }
    s.state = 'flee'; s.calm = 0; s.clip = '';
    s.path = best ? this.route(s.pos, this.spotIn(best, s.index % 2)) : null;
    this.line(s, 'flee', true);
  }
  turn(s) {
    const body = s.body;
    s.state = 'turned'; s.hp = 0; s.bitten = false;
    this.event('turn', s);
    // the enemy takes the body over; without one there is nothing left to show
    if (!this.game.enemies.spawn('turning', s.pos.x, s.pos.z, { from: body })) body.remove();
    s.body = null;
    this.guts('lost');
  }
  use(s) {
    const g = this.game;
    if (this.cures(s)) { g.items.take('dressing'); s.bitten = false; s.ill = 0; this.line(s, 'cured', true); return; }
    if (s.state === 'saved') {
      let got = 0;
      for (const [id, n] of Object.entries(s.gift)) got += g.items.add(id, n);
      if (!got) { g.ui.toast('You cannot carry any more'); return; }
      s.given = true; this.line(s, 'gift', true); return;
    }
    if (s.state === 'follow') { s.state = 'wait'; s.path = null; this.line(s, 'wait', true); this.guts('stay'); this.event('call', s); }
    else { s.state = 'follow'; this.line(s, 'follow', true); this.event('follow', s); }
  }
  trustNow(s) {
    s.trusted = true; s.state = 'follow'; s.clip = ''; s.body.stop(0.3);
    this.event('follow', s); this.line(s, 'soften', true);
    const mate = this.list.find((m) => m.id === s.pair);
    if (mate && !mate.trusted && !GONE(mate) && flat(mate.pos, s.pos) < 8) { mate.seen = true; mate.trusted = true; mate.state = 'follow'; mate.clip = ''; mate.body.stop(0.3); this.event('follow', mate); }
  }

  // ---- the monastery hall
  seat(s) {
    const r = this.room('gompa');
    if (!r) { const q = this.game.village.spots.gompa; return new THREE.Vector3(q.x + s.index - 2, q.y, q.z); }
    const x = (s.index - 2) * r.hw * 0.34, z = -r.hd * 0.1 + (s.index % 2) * 0.9;
    const p = this.free([0, 0.5, 1, -0.6, 1.6].map((k) => this.local(r, x, z + k)));
    p.y = this.ground(p.x, p.z, r.y + 0.5);
    return p;
  }
  arrive(s) {
    const r = this.room('gompa'), seat = this.seat(s);
    s.state = 'saved'; s.walking = true; s.bitten = s.bitten && s.ill > 0; s.stuck = 0;
    if (r) { this.open(r.leaf); s.path = [this.step(r, 1.4), this.step(r, -1), seat]; } else s.path = [seat];
    this.event('saved', s); this.line(s, 'home', true);
    this.game.save('gompa');
  }
  step(r, out) { return { x: r.door.x + Math.sin(r.a) * out, y: r.y, z: r.door.z + Math.cos(r.a) * out }; }
  open(leaf) { if (leaf && !leaf.open) this.game.village.swing?.(leaf, true); }

  // ---- finding the way
  graph() {
    const nodes = [];
    for (const lane of this.game.village.lanes) lane.pts.forEach(([x, z, y], i) => {
      const n = { x, y, z, to: [] };
      if (i) { const p = nodes[nodes.length - 1]; n.to.push(p); p.to.push(n); }
      nodes.push(n);
    });
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      if (Math.hypot(a.x - b.x, a.z - b.z) < 3.2 && !a.to.includes(b)) { a.to.push(b); b.to.push(a); }
    }
    this.nodes = nodes;
  }
  nearest(p) { let best = null, low = Infinity; for (const n of this.nodes) { const d = flat(n, p); if (d < low) { low = d; best = n; } } return best; }
  lanePath(from, to) {
    const a = this.nearest(from), b = this.nearest(to);
    if (!a || !b) return [to];
    const cost = new Map([[a, 0]]), back = new Map(), open = new Set([a]);
    while (open.size) {
      let n = null; for (const m of open) if (!n || cost.get(m) < cost.get(n)) n = m;
      if (n === b) break;
      open.delete(n);
      for (const m of n.to) { const c = cost.get(n) + flat(n, m); if (c < (cost.get(m) ?? Infinity)) { cost.set(m, c); back.set(m, n); open.add(m); } }
    }
    const path = [to];
    for (let n = b; n; n = back.get(n)) path.unshift(n);
    return path;
  }
  route(from, to) {
    const v = this.game.village, a = v.roomAt(from.x, from.z, (from.y ?? 0) + 0.2), b = v.roomAt(to.x, to.z, (to.y ?? 0) + 0.2);
    if (a && a === b) return [to];
    const found = this.game.enemies.path?.(from, to);
    if (found?.length) return found.map((q) => Array.isArray(q) ? { x: q[0], z: q[q.length - 1] } : q);
    // somebody already on the threshold must not be sent back in to line up with it
    const past = a && (from.x - a.door.x) * Math.sin(a.a) + (from.z - a.door.z) * Math.cos(a.a) > -0.45 && Math.abs((from.x - a.door.x) * Math.cos(a.a) - (from.z - a.door.z) * Math.sin(a.a)) < 0.15;
    const out = a ? [...(past ? [] : [this.step(a, -0.8)]), this.step(a, 1.2)] : [], into = b ? [this.step(b, 1.2), this.step(b, -0.8), to] : [to];
    const mid = this.lanePath(out[out.length - 1] || from, into[0]);
    return [...out, ...mid.slice(0, -1), ...into];
  }

  // ---- moving
  // one stride towards a point; returns how far it still is
  walk(s, to, speed, dt) {
    const v = this.game.village, dx = to.x - s.pos.x, dz = to.z - s.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return d;
    const m = Math.min(d, speed * dt), x = s.pos.x, z = s.pos.z;
    s.pos.x += dx / d * m; s.pos.z += dz / d * m;
    v.collide(s.pos, 0.26, 1.6);
    s.pos.y = this.ground(s.pos.x, s.pos.z, s.pos.y + 0.6);
    const moved = Math.hypot(s.pos.x - x, s.pos.z - z);
    s.stuck = moved < m * 0.4 ? s.stuck + dt : Math.max(0, s.stuck - dt);
    s.speed = moved / dt;
    s.facing += angDiff(s.facing, Math.atan2(dx, dz)) * Math.min(1, dt * 10);
    for (const door of v.doors) if (!door.open && door.solid && Math.abs(door.solid.x - s.pos.x) < 1.2 && Math.abs(door.solid.z - s.pos.z) < 1.2) this.open(door);
    return d - m;
  }
  // follow s.path; returns true at its end
  along(s, speed, dt) {
    const q = s.path?.[0];
    if (!q) return true;
    if (this.walk(s, q, speed, dt) < 0.45) { s.path.shift(); s.stuck = 0; }
    else if (s.stuck > 2.5) { // wedged: a stumble to the next point is better than standing for ever
      s.pos.set(q.x, this.ground(q.x, q.z, (q.y ?? s.pos.y) + 0.8), q.z); s.path.shift(); s.stuck = 0;
    }
    return !s.path.length;
  }
  clear(a, b) { return !this.game.village.blocked(a.x, a.y + 0.6, a.z, b.x, b.y + 0.6, b.z); }
  follow(s, place, speed, dt) {
    const v = this.game.village, p = this.game.player.pos, d = flat(s.pos, p), gap = 1.9 + place * 1.1;
    if (d > 40) return; // lost him: stays where they are
    const apart = v.roomAt(s.pos.x, s.pos.z, s.pos.y + 0.2) !== v.roomAt(p.x, p.z, p.y + 0.2);
    if (d < gap && !apart && Math.abs(s.pos.y - p.y) < 1.5) { s.path = null; s.stuck = s.since = 0; return; }
    if (d < s.closest - 0.5 || !(s.closest < Infinity)) { s.closest = d; s.since = 0; } else s.since += dt;
    if (s.path) { if (this.along(s, speed, dt) || flat(s.path[s.path.length - 1], p) > 10) s.path = null; return; }
    // a window lets a look through, so walls between are taken by the door, and no headway means think again
    if (apart || s.since > 2.5 || s.stuck > 1.2) { s.path = this.route(s.pos, p.clone()); s.stuck = s.since = 0; s.closest = d; return; }
    let to = d < 9 && this.clear(s.pos, p) ? p : null;
    // otherwise the newest of his footprints that can be walked to straight
    for (let i = this.crumbs.length - 1; !to && i >= 0; i--) { const c = this.crumbs[i]; if (flat(c, s.pos) < 9 && this.clear(s.pos, c)) to = this.crumbs[flat(c, s.pos) < 0.7 ? Math.min(i + 1, this.crumbs.length - 1) : i]; }
    if (to) this.walk(s, to, speed, dt);
    else s.since = 9;
  }
  // standing people get out of doorways and out from under his feet
  giveWay(s, dt) {
    const g = this.game, p = g.player.pos;
    let from = flat(s.pos, p) < 0.75 ? p : null;
    for (const r of g.village.rooms) if (flat(r.door, s.pos) < 1 && Math.abs(r.y - s.pos.y) < 1.5) from = r.door;
    if (!from) return;
    const dx = s.pos.x - from.x, dz = s.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
    this.walk(s, { x: s.pos.x + dx / d, z: s.pos.z + (d > 0.01 ? dz / d : 1) }, 1.2, dt);
  }

  pose(s, clip) {
    if (s.clip === clip) return;
    s.clip = clip;
    if (clip) s.body.play(clip, { fade: 0.3, hold: true }); else s.body.stop(0.25);
  }
  place(s) {
    if (!s.body) return;
    s.body.group.position.copy(s.pos); s.body.group.rotation.y = s.facing; s.body.update(0);
  }
  danger(s) {
    let low = Infinity;
    for (const e of this.game.enemies.list) if (e.hp > 0 && e.state !== 'dead') low = Math.min(low, flat(e.pos, s.pos));
    return low;
  }

  // not yet trusting: he is a yeti to them until he makes himself small and waits
  meet(s, d, dt) {
    const g = this.game, p = g.player, near = d < TRUST.reach && Math.abs(p.pos.y - s.pos.y) < 1.5 && this.clear(s.pos, p.pos);
    if (d < 9 && !s.seen && (near || (d < 7 && this.clear(s.pos, p.pos)))) { s.seen = true; this.line(s, 'afraid', true); }
    const armed = g.combat.ready, low = p.crouch > 0.5;
    if (near && !armed && (low || !p.moving)) s.trust += dt / (low ? TRUST.crouch : TRUST.stand);
    else s.trust = Math.max(0, s.trust - dt * (armed && near ? 1 : 0.1));
    if (s.trust > 0.5 && !s.soothed) { s.soothed = true; this.guts('calm'); }
    if (s.trust >= 1) return this.trustNow(s);
    if (!s.seen || d > 9) { this.pose(s, 'cower'); return; }
    s.facing += angDiff(s.facing, Math.atan2(p.pos.x - s.pos.x, p.pos.z - s.pos.z)) * Math.min(1, dt * 4);
    if (d < 3 && !low && (armed || p.moving) && flat(s.pos, s.home) < 1.2) { // backs off, but not out of the hiding place
      this.pose(s, '');
      const face = s.facing;
      this.walk(s, { x: s.pos.x * 2 - p.pos.x, z: s.pos.z * 2 - p.pos.z }, 0.8, dt);
      s.facing = face; s.speed = -s.speed;
    } else this.pose(s, 'cower');
    if (armed && near && (s.mutter -= dt) < 0) { s.mutter = 7; this.line(s, 'afraid'); }
  }

  update(dt) {
    const g = this.game, p = g.player.pos, gompa = g.village.spots.gompa;
    this.quiet -= dt; this.gutsWait -= dt; this.hush -= dt;
    if (this.quiet <= 0 && this.next) { const [pool, who] = this.next; this.next = null; this.speak(pool, who); }
    const tail = this.crumbs[this.crumbs.length - 1];
    if (!tail || flat(tail, p) > 0.7) {
      if (tail && flat(tail, p) > 6) this.crumbs.length = 0;
      this.crumbs.push(p.clone()); if (this.crumbs.length > 60) this.crumbs.shift();
    }
    let place = 0;
    for (const s of this.list) {
      if (!s.body) continue;
      const d = flat(s.pos, p), far = d > NEAR && !s.walking && s.state !== 'flee';
      s.body.group.visible = !far;
      if (far) continue;
      s.speed = 0;
      s.radius = s.state === 'follow' ? 0.15 : 0.3; // so that nobody can pin him in a doorway
      const enemy = s.state === 'saved' || GONE(s) ? Infinity : this.danger(s);
      if (s.bitten && !GONE(s)) {
        // left alone they hold on, so that it happens where he can see it
        s.ill = Math.max(d > 20 ? 8 : 0, s.ill - dt);
        if ((s.mutter -= dt) < 0 && s.ill >= 9) { s.mutter = 24; this.line(s, 'worse'); g.audio.play('cough', { pos: s.pos }); g.emit('noise', { x: s.pos.x, z: s.pos.z, r: 7, kind: 'cough' }); }
        if (s.ill < 9 && !s.warned) { s.warned = true; this.line(s, 'turning', true); s.body.play('twitch'); }
        if (s.ill <= 0) { this.turn(s); continue; }
      } else s.warned = false;

      if (s.state === 'hidden') {
        if ((s.call -= dt) < 0 && d < 16) { s.call = 9 + Math.random() * 7; g.audio.play('cough', { pos: s.pos }); this.event('call', s); if (d < 12 && d > TRUST.reach) this.line(s, 'call'); }
        this.meet(s, d, dt);
      } else if (s.state === 'follow' || s.state === 'wait') {
        if (enemy < 2) this.flee(s);
        else if (enemy < 14) {
          this.pose(s, '');
          if (this.hush <= 0) { this.hush = 25; this.line(s, 'hush'); }
        } else if (s.state === 'follow') {
          this.follow(s, place++, (d > 6 ? RUN : WALK) * (s.bitten ? 0.65 : 1), dt);
          if (flat(s.pos, gompa) < 11 && Math.abs(s.pos.y - gompa.y) < 4) this.arrive(s);
          if (s.speed > 0.1) s.clip = '';
        }
        if (s.state === 'wait' || s.state === 'follow') { if (s.speed < 0.1) this.giveWay(s, dt); }
      } else if (s.state === 'flee') {
        const done = this.along(s, RUN * (s.bitten ? 0.65 : 1), dt);
        s.calm = enemy > 14 ? s.calm + dt : 0;
        if (done && s.calm > 6) s.state = 'wait';
      } else if (s.state === 'saved') {
        if (s.walking) { if (this.along(s, WALK, dt)) { s.walking = false; s.facing = this.room('gompa')?.a ?? s.facing; } }
        else this.pose(s, s.bitten ? 'cower' : 'sit');
      }
      if (!s.body) continue;
      s.body.group.position.copy(s.pos); s.body.group.rotation.y = s.facing;
      const low = enemy < 14 && s.state !== 'flee' && s.state !== 'hidden';
      s.body.move(s.speed, 0, { crouch: low, limp: s.bitten ? 0.7 : 0 });
      s.body.lod(d); s.body.update(dt);
    }
  }
}
