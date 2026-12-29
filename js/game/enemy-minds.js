// What the infected want. enemy-one.js does the walking, sensing and suffering, this file decides.
// A state is { in, run, out }. One rule for all of them: first a sound, then a shape, then the blow, and every blow can be seen coming.
import { clamp, lerp } from '../core/util.js';
import { rnd } from './enemy-one.js';

// ================================================================== EVERY NUMBER OF THEIR FIGHTING
// wind: how long the blow can be seen coming, never under 0.45 s. rest: the pause after it landed, miss: after it did not.
// reach: from the middle of one body to the middle of the other. arc: how far off its nose it still hits. step: how fast it leans into the blow
export const BLOWS = {
  swipe: { clip: 'swipe', wind: 0.75, dmg: 15, reach: 1.5, arc: 0.6, rest: 1.6, miss: 1.1, push: 1.6, step: 0.6 },
  leap: { clip: 'lunge', wind: 0.6, dmg: 17, reach: 1.4, arc: 0.9, rest: 1.8, miss: 1.7, push: 2.6, fly: 0.42 },
  bite: { dmg: 7, every: 0.95, times: 4, reach: 2.2, arc: 4, push: 0 },
  claws: [
    { clip: 'swipe', wind: 0.6, dmg: 18, reach: 1.85, arc: 0.5, rest: 0.3, miss: 0.35, push: 1.4, step: 1.4 },
    { clip: 'swipe', wind: 0.52, dmg: 14, reach: 1.8, arc: 0.5, rest: 0.4, miss: 0.6, push: 1.2, step: 1 },
    { clip: 'swipe', wind: 0.7, dmg: 18, reach: 1.9, arc: 0.5, rest: 1.1, miss: 1.7, push: 3, step: 2.7, close: 0.78, set: 0.2 }, // the last one comes after him: walking straight back is not enough, a step aside is
  ],
  arm: { clip: 'swipe', wind: 0.95, dmg: 40, reach: 3, arc: 0.6, rest: 1.7, miss: 1.3, push: 7, step: 1.2 },
};
const SURE = 1, CURIOUS = 0.68, UNEASY = 0.34; // how aware it must be to hunt, to come and look, to stop and listen
const SCREAM = 0.65;                            // seconds a turned one stands and screams before it runs
const GRAB = 0.42;                              // how many leaps end in a grab

// Everything that counts as being after somebody. At most four of them do so at once, two of them strike (enemies.js)
export const HUNTING = new Set(['stalk', 'circle', 'charge', 'attack', 'grab', 'retreat', 'reel', 'getup', 'down', 'feed']);
const LURCH = { lurch: true }, PLACE = { lurch: true, near: 0.22 }, CALM = { calm: true }, AROUND = { calm: true, avoid: { x: 0, z: 0, r: 9, k: 5 } };
const edge = (e) => clamp(e.sys.vis * 0.5, 9, 26); // where a body is no more than a shape in the fog
const around = (e) => { AROUND.avoid.x = e.prey.pos.x; AROUND.avoid.z = e.prey.pos.z; return AROUND; }; // a way that keeps clear of him

// ================================================================== what all of them share
function walk(e, dt, x, z, v, o) { const there = e.travel(dt, x, z, v, o); if (e.gate) { e.set('door', e.gate); return false; } return there; }
const lost = (e) => e.blocked && !e.path && !e.job; // there is no way to that place
function react(e) { // from being left alone to hunting, step by step
  if (e.aware >= SURE && e.sys.room(e)) { e.set('stalk'); return true; }
  if (e.aware > CURIOUS) { e.set('investigate'); return true; }
  if (e.aware > UNEASY && e.state === 'routine') { e.set('listen'); return true; }
  return false;
}
function lose(e, after) { if (e.lost < after) return false; e.aware = Math.min(e.aware, 0.75); e.set('investigate'); return true; }
function afraid(e, dt) { // fire holds them off for a while, never for good
  if (e.brave > 0) return false; if ((e.fireT -= dt) <= 0) { e.fireT = 0.3; e.heat = e.g.fires.fearAt?.(e.prey.pos) || 0; }
  if (e.heat < 0.3) { e.held = 0; return false; } e.held += dt; if (e.held > e.patience) { e.held = 0; e.patience = rnd(4, 8); e.brave = 9; e.say('growl'); return false; } return true;
}
function face(e, dt, a) { e.go(dt, 0, 0, -Math.sin(a), -Math.cos(a)); }

const listen = (low, high) => ({ // whatever it was doing stops, and that silence is the warning
  in(e) { e.quit(); e.still(0.35); e.span = rnd(low, high); if (e.kind !== 'turning') e.say('notice'); },
  run(e, dt) {
    if (e.t > 0.45) e.watchLast(); if (e.t > e.span * 0.45) e.stand(dt, e.last.x, e.last.z); else e.stand(dt); if (e.t < e.span * 0.6) return;
    if (react(e)) return; if (e.t > e.span && (e.aware < 0.3 || e.t > e.span * 2.5)) { e.aware = Math.min(e.aware, 0.25); e.watch(null); e.set('routine'); }
  },
});
const investigate = (near, o) => ({ // goes to where the sound came from
  in(e) { e.still(0.3); if (Math.random() < 0.5) e.say('growl'); },
  run(e, dt) {
    if (e.kind === 'turned' && e.last.y > e.sys.top + 1) return e.leave(20); if (e.aware >= SURE && e.sys.room(e)) return e.set('stalk'); const l = e.last, d = Math.hypot(l.x - e.pos.x, l.z - e.pos.z); e.watchLast();
    if (walk(e, dt, l.x, l.z, d < near ? e.k.walk : e.k.go, o) || (e.state === 'investigate' && (e.t > 40 || (e.t > 2 && lost(e))))) e.set('search');
  },
});
const search = (visits, wide, o) => ({ // looks round about, then gives up
  in(e) { e.still(); e.visits = Math.round(rnd(...visits)); e.to = null; e.wait = rnd(0.8, 1.8); e.turnTo = e.facing; if (Math.random() < 0.6) e.say('growl'); },
  run(e, dt) {
    if (e.aware >= SURE && e.sys.room(e)) return e.set('stalk'); if (e.aware > CURIOUS && e.last.t > e.since + 1.2) return e.set('investigate'); e.breathe(dt, 4, 8);
    if (e.wait > 0) { e.wait -= dt; face(e, dt, e.turnTo); return; }
    if (!e.to) { e.t = 0; if (e.visits-- <= 0) { e.aware = Math.min(e.aware, 0.2); e.watch(null); return e.set('routine'); } e.to = e.sys.near(e.last.x, e.last.z, wide, e.room); if (!e.to) { e.wait = 0.4; return; } }
    if (walk(e, dt, e.to.x, e.to.z, e.k.go, o) || e.t > 9) { e.to = null; e.wait = rnd(1, 2.8); e.turnTo = e.facing + rnd(-1.7, 1.7); }
  },
});
const door = { // a shut door. Hands remember knocking. Whoever keeps quiet behind it is left alone
  in(e, q) { e.leaf = q; e.was = e.from; e.knocks = 0; e.wait = rnd(0.4, 1); e.still(); e.quit(); },
  run(e, dt) {
    const q = e.leaf, soft = e.was === 'routine', on = soft ? 'routine' : e.aware >= SURE ? 'stalk' : 'investigate'; e.stand(dt, q.x, q.z); if (!e.sys.nav.closed(q)) return e.set(on); if ((e.wait -= dt) > 0) return;
    if (++e.knocks > (soft ? 2 : e.kind === 'turning' ? 6 : 4)) { if ((soft || e.knew > e.since + 0.6) && e.sys.open(q)) return e.set(on); e.aware = 0.3; e.lost = 99; return e.set('search'); }
    if (e.kind === 'turning' && (soft || e.knocks < 4)) { e.act('knock'); e.sound('knock', 1, 0.95); e.wait = rnd(1.1, 1.9); } else { e.cue('swipe', 0.4); e.sound('knock', 1.5, 0.62); e.say('breath'); e.wait = rnd(0.9, 1.5); }
  },
};
const SET = 0.3;
const attack = (pick, after) => { // one blow after the other, each with its own wind-up
  const next = (e) => { const b = (e.blow = e.list[++e.turnNo]); e.struck = false; e.at = e.t + b.wind; e.cue(b.clip, b.wind); e.say('attack'); };
  return {
    in(e) { e.quit(); e.list = pick(e); e.turnNo = -1; e.landed = 0; next(e); },
    run(e, dt) {
      const b = e.blow, q = e.prey.pos, dx = q.x - e.pos.x, dz = q.z - e.pos.z, d = e.far || 1;
      if (!e.struck) { // it comes no closer than the edge of its reach, and for the last moment it neither turns nor follows: a step back or aside in time is enough
        if (e.t >= e.at) { e.struck = true; if (e.strike(b)) { e.landed++; e.at = e.t + b.rest; } else e.at = e.t + b.miss; return; }
        const close = b.close || 0.92; if (d < b.reach * (close + 0.04)) { const k = Math.exp(-14 * dt); e.vx *= k; e.vz *= k; } // it came running and stops dead
        if (e.at - e.t < (b.set || SET)) e.go(dt, 0, 0); else if (d > b.reach * close) e.go(dt, dx / d * b.step, dz / d * b.step, dx, dz); else e.stand(dt, q.x, q.z); return;
      }
      e.stand(dt); if (e.t < e.at) return; if (e.turnNo + 1 < e.list.length && d < b.reach + 1.1 && !e.g.over) next(e); else after(e);
    },
  };
};
const beaten = (after) => ({
  reel: { in(e, { back } = {}) { e.quit(); e.span = clamp(e.act(back ? 'hit_back' : 'hit_front', { fade: 0.06 }), 0.55, 0.95); }, run(e, dt) { e.go(dt, 0, 0); if (e.t > e.span) after(e); } },
  down: { // some of them only seem to be dead
    in(e, { back, spent } = {}) { e.quit(); e.watch(null); e.down = true; e.vx = e.vz = 0; e.spent = !!spent; e.act(back ? 'fall_front' : 'fall_back', { fade: 0.08, hold: true }); e.say('down'); e.span = e.hp > 0 ? rnd(2.2, 3.4) : spent ? rnd(2.5, 5) : rnd(5, 10); e.stir = rnd(1.5, 3); },
    run(e, dt) { e.speed = 0; if ((e.stir -= dt) < 0) { e.stir = rnd(1.8, 3.5); if (e.t > 1.6) e.say('breath'); } if (e.t < e.span) return; if (e.hp <= 0 && e.spent) e.die(false, true); else e.set('getup'); },
  },
  getup: {
    in(e) { e.down = false; e.poise = 0; if (e.hp <= 0) { e.rose++; e.hp = e.max * 0.35; } e.span = clamp(e.act('get_up', { fade: 0.2 }), 1.1, 2.9); e.say('growl'); },
    run(e, dt) { e.stand(dt); if (e.t > e.span) after(e); },
  },
  dead: { in(e, { back, lying } = {}) { e.vx = e.vz = 0; if (!lying) { e.act(back ? 'die_front' : 'die_back', { fade: 0.08, hold: true }); e.say('down'); } }, run(e) { e.speed = 0; } },
  feed: { // the last thing he sees
    in(e) { e.still(); e.there = false; e.wait = rnd(0.5, 3); }, run(e, dt) { const p = e.g.player.pos; if ((e.wait -= dt) > 0) return e.stand(dt, p.x, p.z); if (e.there || e.travel(dt, p.x, p.z, e.k.walk, NEAR)) { e.there = true; e.stand(dt, p.x, p.z); e.loop('feed'); if ((e.breathT -= dt) < 0) { e.breathT = rnd(1.4, 3); e.say('feed'); } } },
  },
});
const NEAR = { near: 1.05, calm: true };

// ================================================================== TURNING: still somebody. Slow, unsure, then sudden
const turning = {
  hostile: HUNTING,
  routine: { // what the hands did every day of a life
    in(e) { e.still(0.5); e.watch(null); e.step = e.sys.step(e, false); e.wait = -1; e.beat = 0; },
    run(e, dt) {
      if (react(e)) return; const s = e.step; if ((e.breathT -= dt) <= 0) { e.breathT = rnd(8, 18); if (s.hum) e.sound('turning_hum', 0.9); else e.say(Math.random() < 0.45 ? 'growl' : 'breath'); }
      if (e.wait < 0) { // on the way to the next place
        if (s.with) e.loop(s.with, true); else if (Math.hypot(s.x - e.pos.x, s.z - e.pos.z) > 0.3) e.still(0.4); if (Math.hypot(s.x - e.pos.x, s.z - e.pos.z) > 0.3 && !walk(e, dt, s.x, s.z, e.k.walk * (s.pace || 1), s.t[1] ? PLACE : LURCH) && !(e.t > 3 && lost(e))) return; if (e.state !== 'routine') return;
        e.wait = rnd(s.t[0], s.t[1]); if (s.clip) e.loop(s.clip); else if (s.t[1]) e.still(0.5); return;
      }
      if (s.t[1]) face(e, dt, s.a); if (s.every && (e.beat -= dt) <= 0) { e.beat = s.every[1] * rnd(0.8, 1.25); e.sound(s.every[0], s.every[2] || 1); } if (!s.clip) e.twitch(dt); if ((e.wait -= dt) <= 0) { e.step = e.sys.step(e, true); e.wait = -1; e.t = 0; }
    },
  },
  turn: { // somebody who came with him, a moment ago
    in(e) { e.act('twitch', { hold: true, fade: 0.4 }); e.span = rnd(4.5, 6.5); e.cried = false; },
    run(e, dt) { e.stand(dt); if (!e.cried && e.t > e.span * 0.6) { e.cried = true; e.act('scream', { fade: 0.2 }); e.say('scream'); } if (e.t > e.span) { e.aware = Math.max(e.aware, 0.8); e.set('search'); } },
  },
  listen: listen(2, 3.6), investigate: investigate(0, LURCH), search: search([2, 4], 5, LURCH), door,
  stalk: { // comes closer as if it wanted to ask something
    in(e) { e.still(0.3); e.spring = rnd(2.2, 3.1); e.pause = rnd(1.5, 4); e.span = 0; if (!HUNTING.has(e.from)) { e.span = rnd(0.7, 1.3); e.say('notice'); } },
    run(e, dt) {
      const q = e.prey.pos, d = e.far; e.watchPrey(); if (e.t < e.span) return e.stand(dt, q.x, q.z); if (lose(e, 7)) return; e.breathe(dt, 3, 6);
      if (afraid(e, dt)) { if (d < 4) e.go(dt, (e.pos.x - q.x) / d * 0.7, (e.pos.z - q.z) / d * 0.7, q.x - e.pos.x, q.z - e.pos.z); else e.stand(dt, q.x, q.z); return; }
      const may = e.sys.may(e); if (may && e.los && e.cool <= 0) { if (d < 1.45) return e.set('attack'); if (d < e.spring) return e.set('charge'); }
      if (!may && d < 3) return e.stand(dt, q.x, q.z); if (d < 0.95) return e.stand(dt, q.x, q.z);
      if ((e.pause -= dt) < 0) { if (e.pause < -0.8) { e.pause = rnd(2, 5); } e.stand(dt); return; } // now and then it forgets what it wanted
      const l = e.sees || d < 5 ? q : e.last; walk(e, dt, l.x, l.z, lerp(e.k.go, e.k.chase, e.g.vitals.sight < 0.5 ? 1 : 0.35), LURCH);
    },
  },
  charge: { // the lunge: it sinks down, gathers itself and throws itself at the place where he stood
    in(e) { e.quit(); e.struck = e.flown = false; e.hit = false; e.cue('lunge', BLOWS.leap.wind); e.say('lunge'); },
    run(e, dt) {
      const b = BLOWS.leap, q = e.prey.pos, land = b.wind + b.fly; if (e.t < b.wind) { if (e.t < b.wind - 0.14) e.stand(dt, q.x, q.z); else e.go(dt, 0, 0); return; }
      if (!e.flown) { e.flown = true; const d = e.far || 1; e.dx = (q.x - e.pos.x) / d; e.dz = (q.z - e.pos.z) / d; }
      if (e.t < land && !e.struck) {
        const v = e.k.rush * lerp(1, 0.55, (e.t - b.wind) / b.fly); e.vx = e.dx * v; e.vz = e.dz * v; e.shift(dt); if (Math.hypot(q.x - e.pos.x, q.z - e.pos.z) > 1.15) return; e.struck = true;
        const held = e.prey === e.g.player && !e.g.combat.ready && Math.random() < GRAB; if (held && e.facingTo(q.x, q.z) < 1) return e.set('grab'); e.hit = e.strike(b); return;
      }
      e.go(dt, 0, 0); if (e.t > land + (e.hit ? b.rest : b.miss)) { e.cool = rnd(0.7, 2); e.sys.rest(rnd(0.5, 1.2)); e.set('stalk'); } // and needs a moment to find its feet
    },
  },
  attack: attack(() => [BLOWS.swipe], (e) => { e.cool = rnd(0.6, 1.6); e.sys.rest(rnd(0.5, 1.2)); e.set('stalk'); }),
  grab: { // holds on and bites. Five quick blows and he is free, otherwise it lets go after a while
    in(e) { e.quit(); e.vx = e.vz = 0; if (!e.g.combat.grab?.(e)) return e.set('attack'); e.act('grab', { hold: true, fade: 0.1 }); e.say('lunge'); e.wait = 0.8; e.left = BLOWS.bite.times; },
    run(e, dt) {
      const q = e.prey.pos, d = e.far || 1, near = e.radius + 0.5; if (e.g.combat.grip?.e !== e) return e.set('reel'); if (d > near) e.go(dt, (q.x - e.pos.x) / d * 1.6, (q.z - e.pos.z) / d * 1.6); else e.stand(dt, q.x, q.z);
      if ((e.wait -= dt) > 0) return; e.wait = BLOWS.bite.every; e.strike(BLOWS.bite); e.say('attack'); if (--e.left > 0 || e.g.over) return; e.cool = rnd(2, 3); e.set('reel');
    },
    out(e) { e.loosen(); },
  },
};
Object.assign(turning, beaten((e) => e.set('stalk')));

// ================================================================== TURNED: hunts by ear, keeps to the edge of what he can see
const roused = (e) => { if (e.far < 2.2 && e.cool <= 0 && e.sys.may(e) && e.los) e.set('attack'); else e.set(Math.random() < 0.6 ? 'retreat' : 'circle'); };
const turned = {
  hostile: HUNTING,
  routine: { // wanders through the fog, never quite near
    in(e) { e.still(); e.watch(null); e.wait = rnd(0, 2); e.to = null; e.dare = rnd(0.8, 2.6); e.nerve = Math.min(e.nerve, 0.4); e.passes = 0; },
    run(e, dt) {
      if (react(e)) return; e.breathe(dt, 6, 13); if (e.sys.watched(e) && e.dist < edge(e) * 1.4) { e.watchPrey(); e.stand(dt, e.prey.pos.x, e.prey.pos.z); if ((e.dare -= dt) < 0) e.set('retreat'); return; } // seen: it looks back, and is gone
      if (e.wait > 0) { e.wait -= dt; e.stand(dt); e.twitch(dt); return; } if (!e.to) { e.t = 0; if (!(e.to = e.sys.haunt(e))) { e.wait = 2; return; } }
      if (walk(e, dt, e.to.x, e.to.z, e.dist > e.sys.show ? e.k.go : e.k.walk, around(e)) || (e.state === 'routine' && (e.t > 50 || lost(e)))) { e.to = null; e.wait = rnd(2, 8); }
    },
  },
  listen: listen(0.9, 1.7), investigate: investigate(9, undefined), search: search([3, 5], 10, undefined), door,
  stalk: { // goes along with him just outside of what he sees, until it has the nerve
    in(e) { e.still(); e.wait = 0; e.to = null; e.dare = rnd(1.2, 3.4); if (!HUNTING.has(e.from)) e.say('notice'); },
    run(e, dt) {
      const q = e.prey.pos, d = e.far, R = edge(e); e.watchPrey(); if (lose(e, 9)) return; if (q.y > e.sys.top + 3) return e.leave(20); e.breathe(dt, 4, 9); e.nerve += dt * e.sys.pace;
      if (d < 6 && e.los && e.cool <= 0 && e.sys.may(e)) return e.set('charge'); // he walked right into it
      if (e.sys.watched(e) && d < R * 1.3) { e.stand(dt, q.x, q.z); if ((e.dare -= dt) < 0) { e.nerve += 0.15; e.set('retreat'); } return; } // caught in the open it stands quite still
      if (e.nerve > 1 && e.cool <= 0 && e.sys.may(e) && !afraid(e, dt)) return e.set('circle');
      if (!e.to || (e.wait -= dt) <= 0) { e.wait = rnd(2.5, 4.5); e.to = e.sys.ring(e, R, rnd(0.2, 0.7), true); }
      if (!e.to || walk(e, dt, e.to.x, e.to.z, d > R * 1.4 ? e.k.go * 1.5 : e.k.go, around(e))) e.stand(dt, q.x, q.z);
    },
  },
  circle: { // quick steps in the fog, now left, now right
    in(e) { e.still(); e.span = rnd(1.8, 4.5); e.to = null; e.wait = 0; if (Math.random() < 0.7) e.say('growl'); },
    run(e, dt) {
      const q = e.prey.pos, R = clamp(e.sys.vis * 0.36, 7, 13); e.watchPrey(); if (lose(e, 9)) return; if (e.t > 15) return e.set('retreat'); const held = afraid(e, dt);
      if (e.t > e.span && !held && e.cool <= 0 && e.sys.may(e)) return e.set('charge'); if (!e.to || (e.wait -= dt) <= 0) { e.wait = rnd(0.9, 1.7); e.to = e.sys.ring(e, R, rnd(0.6, 1), false); if (!e.to) e.side = -e.side; }
      if (!e.to || walk(e, dt, e.to.x, e.to.z, e.k.chase * 0.76, undefined)) e.stand(dt, q.x, q.z);
    },
  },
  charge: { // out of the fog, a scream, then very fast
    in(e) { e.phase = 0; e.mark = 0; e.still(0.15); },
    run(e, dt) {
      const q = e.prey.pos, d = e.far || 1; e.watchPrey(); if (e.phase < 2 && !e.sys.may(e)) return e.set('circle');
      if (e.phase === 0) { if (e.t > 6 || e.lost > 5) return e.set('circle'); if (d < 11 && e.los) { e.phase = 1; e.mark = e.t; e.quit(); e.act('scream', { fade: 0.12 }); e.say('scream'); e.sys.call(e); return; } walk(e, dt, q.x, q.z, e.k.chase, undefined); return; }
      if (e.phase === 1) { e.stand(dt, q.x, q.z); if (e.t < e.mark + SCREAM) return; e.phase = 2; e.mark = e.t; e.still(0.12); return; }
      if (d < 2.1 && e.los) return e.set('attack'); if (e.t > e.mark + 2.2 || (e.t > e.mark + 0.6 && e.speed < 1.2)) return e.set('retreat');
      if (e.sys.nav.straight(e.pos.x, e.pos.z, q.x, q.z)) e.go(dt, (q.x - e.pos.x) / d * e.k.rush, (q.z - e.pos.z) / d * e.k.rush); else walk(e, dt, q.x, q.z, e.k.rush * 0.8, undefined);
    },
  },
  attack: attack((e) => (e.prey !== e.g.player ? BLOWS.claws.slice(0, 1) : Math.random() < 0.45 ? BLOWS.claws : BLOWS.claws.slice(0, 2)), (e) => { // a hit is enough for now. Wounded or cheated of its blow it often comes again at once
    if (!e.landed && e.far < 7 && e.los && e.sys.may(e) && Math.random() < (e.hp < e.max * 0.5 ? 0.8 : 0.45)) { e.cool = 0; e.set(e.far < 2.2 ? 'attack' : 'charge'); } else { e.sys.rest(rnd(2, 3.6)); if (++e.passes >= e.will && e.angry < 10) e.leave(rnd(40, 75)); else e.set('retreat'); } }),
  retreat: { // back into the fog, to come again from another side
    in(e) { e.still(0.15); e.watch(null); e.to = null; e.hot = e.from === 'attack' || e.from === 'reel'; e.cool = Math.max(e.cool, e.hot ? rnd(1.5, 3.5) : rnd(2.5, 5)); e.nerve = Math.max(e.from === 'attack' ? 0.8 : 0.35, Math.min(e.nerve, 0.9)); e.side = Math.random() < 0.7 ? -e.side : e.side; },
    run(e, dt) {
      if (!e.to) { e.to = e.sys.ring(e, edge(e) * (e.hot ? rnd(1.05, 1.4) : rnd(1.5, 1.9)), rnd(0.2, 0.9), false) || e.sys.near(e.pos.x, e.pos.z, 12, null); if (!e.to) return e.set('circle'); }
      if (walk(e, dt, e.to.x, e.to.z, e.k.chase * 1.1, around(e)) || (e.state === 'retreat' && (e.t > 6 || lost(e)))) e.set(e.aware > UNEASY && e.lost < 12 ? (e.hot && Math.random() < 0.6 ? 'circle' : 'stalk') : 'routine');
    },
  },
};
Object.assign(turned, beaten(roused));

// ================================================================== OLD: rare. Nobody fights it, one hides from it
const old = {
  hostile: HUNTING,
  routine: { // passes by, searching
    in(e) { e.still(); e.watch(null); e.wait = rnd(0, 2); },
    run(e, dt) {
      if (react(e)) return; e.breathe(dt, 5, 8); if (e.wait > 0) { e.wait -= dt; e.stand(dt); return; } const r = e.route?.[0]; if (!r) return e.set('leave');
      if (e.travel(dt, r.x, r.z, e.k.walk, CALM) || e.t > 70 || lost(e)) { e.route.shift(); e.t = 0; e.wait = rnd(2.5, 6); e.quit(); e.act('twitch'); e.say('growl'); }
    },
  },
  listen: listen(1.2, 2.2), investigate: investigate(12, CALM), search: search([2, 4], 9, CALM),
  door: { // too big for a door. It waits before it and beats against the wall
    in(e, q) { e.leaf = q || e.leaf; e.still(); e.quit(); e.span = rnd(13, 21); e.wait = rnd(1, 2); },
    run(e, dt) {
      const q = e.leaf; if (!e.prey.room && (e.sees || e.t > 4)) return e.set(e.sees ? 'stalk' : 'search'); e.stand(dt, q.x, q.z); e.breathe(dt, 3, 5); if (e.t > e.span) { e.aware = 0.2; e.lost = 99; return e.set('leave'); }
      if ((e.wait -= dt) > 0) return; e.wait = rnd(2.8, 4.8); if (e.far < 3 && e.los) return e.set('attack'); e.cue('swipe', 0.7); e.say('attack'); e.sound('knock', 1.6, 0.4); e.sys.quake(e, 0.3);
    },
  },
  stalk: { // a roar long enough to run
    in(e) { e.quit(); e.span = 0.2; if (!HUNTING.has(e.from) && e.from !== 'door') { e.act('scream', { fade: 0.2 }); e.say('scream'); e.span = 1.9; e.sys.quake(e, 0.5); } },
    run(e, dt) {
      const q = e.prey.pos; e.watchPrey(); if (e.t < e.span) return e.stand(dt, q.x, q.z); if (lose(e, 9)) return;
      const n = e.prey.room && e.sys.gate(e.prey.room); if (n) { if (Math.hypot(n.ax - e.pos.x, n.az - e.pos.z) < 2.6 || e.travel(dt, n.ax, n.az, e.k.chase, NEAR) || lost(e)) e.set('door', n); return; }
      if (e.far < 2.8 && e.los && e.cool <= 0) return e.set('attack'); e.travel(dt, q.x, q.z, e.k.chase, undefined);
    },
  },
  leave: {
    in(e) { e.still(); e.quit(); e.watch(null); e.to = null; },
    run(e, dt) { e.breathe(dt, 5, 8); if (e.t < 9) e.aware = Math.min(e.aware, 0.3); else if (e.aware >= SURE && e.sees) return e.set('stalk'); if (!e.to || e.t > 80 || lost(e)) { e.to = e.sys.exit(e); e.t = 0; } if (!e.to || e.travel(dt, e.to.x, e.to.z, e.k.go, CALM)) { e.to = null; e.stand(dt); } if (e.dist > e.sys.show + 8) e.away = true; },
  },
  attack: attack(() => [BLOWS.arm], (e) => { e.cool = rnd(0.5, 1.2); e.set('stalk'); }),
};
Object.assign(old, beaten((e) => e.set('stalk')));

export const MINDS = { turning, turned, old };
