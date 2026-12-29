// The clock and the weather. The weather is one long valley fog with moods: it thickens and thins so slowly that you doubt it,
// and every few minutes by day it parts for half a minute and the mountain looks into the village.
import { clamp, lerp, smooth, damp, vnoise, TAU } from '../core/util.js';

const HOUR = 40; // real seconds in one hour of the game
const DAWN = 6 + 50 / 60; // a new game starts at ten to seven in the morning
const LAT = 27.9 * Math.PI / 180, DEC = 11.5 * Math.PI / 180; // where, and the sun of late April
const TOP = 212, VILLAGE = 152; // height of the fog, height of the village
const DAY_VIS = 43, NIGHT_VIS = 25.5; // middle of the drift, metres
const FIRST = 105; // seconds until the fog parts for the first time in a new game
// how quickly each field may follow its goal, per second. Slow enough that no change has a visible beginning
const PACE = { vis: 0.3, fogTop: 0.22, storm: 0.1, cloud: 0.1, snow: 0.05, fall: 0.18, drift: 0.5, banks: 0.1, wind: 1.1 };
const EASE = 1.2; // how fast a field glides home when the test panel lets go of it

const sunHeight = (hour) => Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos((hour - 12) / 12 * Math.PI);
const between = (a, b) => a + Math.random() * (b - a);

export class World {
  constructor(game) {
    this.game = game; this.hold = {}; this.now = {}; this.slip = {}; this.held = {}; this.wind = { x: 0.7, z: -0.7, k: 0.15 };
    this.load();
  }

  save() { return { hour: this.clock, day: this.date, time: this.time, seed: this.seed, snow: this.now.snow, gap: this.gap, dry: this.dry }; }
  load(d) {
    this.clock = d?.hour ?? DAWN; this.date = d?.day ?? 1; this.time = d?.time ?? 0; this.seed = d?.seed ?? between(0, 5000);
    this.gap = d?.gap ?? FIRST; this.dry = d?.dry ?? between(500, 900); // seconds until the fog parts and until it really snows
    this.parting = this.shower = null; this.near = 0; this.look = 0; this.slip = {}; this.fresh = true; this.weather(0); if (d?.snow) this.now.snow = d.snow; this.publish(0);
  }

  // ---- what others call
  skip(hours) { this.clock += hours; this.turnDay(); this.time += hours * HOUR; this.parting = this.shower = null; this.fresh = true; this.weather(0); this.publish(0); this.game.fullSun = true; }
  open(seconds = 30) { this.parting = { t: 0, up: 9, hold: seconds, down: 14, vis: between(260, 350), sink: between(11, 17) }; this.gap = between(120, 240); }
  temperature(y = VILLAGE) { // degrees as they feel: height, time of day, sun and wind
    const warm = 0.5 + 0.5 * Math.cos((this.hour - 14.2) / 24 * TAU); return lerp(-8, 5, warm) - (y - VILLAGE) * 0.039 - this.wind.k * 6 - this.fall * 3 + this.parted * (1 - this.night) * 1.5;
  }

  update(dt) { this.clock += dt / HOUR; this.turnDay(); this.pass(dt); }
  // the title and the end screens show the same valley, so its weather goes on without the clock
  always(dt) { const m = this.game.mode; if (m === 'title' || m === 'dead' || m === 'end') this.pass(dt); }
  turnDay() { while (this.clock >= 24) { this.clock -= 24; this.date++; } }
  pass(dt) { this.time += dt; this.weather(dt); this.publish(dt); }

  // ---- the weather itself
  mood(seconds, row) { return vnoise(this.time / seconds + this.seed, row * 7.31); } // uneven noise, about -1..1, a new course every so many seconds
  weather(dt) {
    const g = this.game, p = g.player?.pos, y = p ? p.y : VILLAGE, hour = this.hold.hour ?? this.clock, night = this.night = 1 - smooth(-0.10, 0.10, sunHeight(hour)), out = smooth(TOP - 4, TOP + 13, y);
    if (p) this.surroundings(dt, p, g);
    const part = this.parted = this.part(dt, night, y), snowing = this.snowing(dt);

    // How far one sees. Worked out on a log scale, because half as far feels like as big a change as twice as far.
    const m = Math.tanh(this.mood(71, 1) * 1.15 + this.mood(27, 2) * 0.55 + this.mood(190, 3) * 0.7);
    let far = lerp(Math.log(DAY_VIS), Math.log(NIGHT_VIS), night) + m * lerp(0.39, 0.25, night) - this.near * 0.13 - snowing * 0.16;
    far += Math.log(1 + 0.75 * smooth(168, TOP - 6, y) * (1 - out)); // it gets thin on the way up
    far = Math.max(far, Math.log(lerp(29, 19.5, night))); if (part > 0) far = lerp(far, Math.log(this.parting.vis * (1 + 0.12 * this.mood(13, 4))), part);
    const top = TOP + this.mood(34, 5) * 2.6 + this.mood(13, 6) * 1.1 - part * (this.parting?.sink || 0);

    // Up the valley by day, down the valley at night, still in between. High up it always comes from the west.
    const breeze = smooth(7.5, 11, hour) * (1 - smooth(17, 20, hour)) * 1.5 - 0.5, bend = this.mood(47, 7) * 0.55 + this.mood(19, 8) * 0.2, high = smooth(185, 262, y);
    const a = -0.78 + bend, dx = lerp(Math.cos(a) * breeze, Math.cos(0.3 + bend), high), dz = lerp(Math.sin(a) * breeze, Math.sin(0.3 + bend), high), l = Math.hypot(dx, dz) || 1;
    const breath = smooth(-0.6, 0.9, this.mood(8.5, 9)), slow = 0.6 + 0.4 * this.mood(95, 10); // long breaths, and spells of stronger and weaker ones
    const k = (0.05 + 0.34 * breath * slow) * lerp(Math.min(1, 0.45 + l * 0.6), 1, high) + high * (0.22 + 0.3 * breath) + snowing * 0.16;

    const goal = this.goal ||= {}; goal.vis = far; goal.fogTop = top; goal.wx = dx / l; goal.wz = dz / l; goal.wk = clamp(k);
    goal.storm = clamp(lerp(0.33 + 0.12 * this.mood(150, 11), 0.05, out) - part * 0.2 + snowing * 0.35); goal.cloud = clamp(lerp(0.7, 0.42, out) + 0.14 * this.mood(210, 12) - part * 0.3 + snowing * 0.25);
    goal.fall = clamp((0.03 + smooth(-0.4, 0.9, this.mood(110, 13)) * 0.13) * (1 - part * 0.8) + snowing * 0.5); goal.snow = 0.16 + (snowing > 0.3 ? 0.26 : 0);
    goal.drift = smooth(0.3, 0.85, k) * smooth(195, 265, y); goal.banks = clamp(0.32 + 0.2 * this.mood(160, 14) - part * 0.15);

    const n = this.now, fresh = this.fresh, go = (f, to, pace) => { n[f] = fresh ? to : damp(n[f], to, pace, dt); };
    go('vis', goal.vis, part > 0 ? 1.4 : PACE.vis); go('fogTop', goal.fogTop, part > 0 ? 0.6 : PACE.fogTop); for (const f of ['storm', 'cloud', 'fall', 'drift', 'banks']) go(f, goal[f], PACE[f]);
    go('snow', goal.snow, goal.snow > n.snow ? PACE.snow : PACE.snow * 0.12); go('wx', goal.wx, 0.3); go('wz', goal.wz, 0.3); go('wk', goal.wk, PACE.wind); this.fresh = false;
  }
  // fog lies thicker by the river and between the houses
  surroundings(dt, p, g) {
    if ((this.look -= dt) <= 0) {
      this.look = 0.5; let walls = 0; if (g.village?.occupied) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; if (g.village.occupied(p.x + Math.cos(a) * 4, p.z + Math.sin(a) * 4, 0.5)) walls++; }
      this.wantNear = Math.max(walls / 5, smooth(140, 124, p.y) * 1.5, g.hf.mask(p.x, p.z, 1) * 1.5);
    }
    this.near = this.fresh ? this.wantNear : damp(this.near, this.wantNear, 0.25, dt);
  }
  // how far the fog has parted, 0..1
  part(dt, night, y) {
    const p = this.parting; if (!p) { if ((this.gap -= dt) > 0) return 0; if (night > 0.2 || y > TOP - 8 || (this.game.enemies?.threat || 0) > 0.4) this.gap = between(15, 60); else this.open(between(20, 40)); return 0; }
    p.t += dt; const shut = p.up + p.hold, end = shut + p.down; if (p.t >= end) { this.parting = null; return 0; } return smooth(0, p.up, p.t) * (1 - smooth(shut, end, p.t));
  }
  // real snowfall is rare
  snowing(dt) {
    const s = this.shower; if (!s) { if ((this.dry -= dt) < 0) { this.shower = { t: 0, end: between(110, 200), k: between(0.6, 1) }; this.dry = between(800, 1500); } return 0; }
    s.t += dt; if (s.t >= s.end) { this.shower = null; return 0; } return smooth(0, 30, s.t) * (1 - smooth(s.end - 45, s.end, s.t)) * s.k;
  }

  // ---- what the rest of the game reads. The test panel's own values come last, and fields it lets go of glide home
  publish(dt) {
    const h = this.hold, n = this.now, w = this.wind; if (h.hour !== undefined) this.clock = h.hour; if (this.hour !== undefined && Math.abs(this.hour - this.clock) > 0.2) this.game.fullSun = true;
    this.hour = this.clock; this.day = this.date; this.set('vis', Math.exp(n.vis), dt); for (const f of ['fogTop', 'storm', 'cloud', 'fall', 'snow', 'drift', 'banks']) this.set(f, n[f], dt);
    const l = Math.hypot(n.wx, n.wz) || 1; w.x = h.wind?.x ?? n.wx / l; w.z = h.wind?.z ?? n.wz / l; w.k = h.wind?.k ?? n.wk; if (h.night !== undefined) this.night = h.night; if (h.day !== undefined) this.day = h.day;
  }
  set(f, v, dt) {
    const h = this.hold[f]; if (h !== undefined) { this[f] = h; this.slip[f] = h - v; return; }
    const s = this.slip[f]; if (s) { const q = s * Math.exp(-EASE * dt); this.slip[f] = Math.abs(q) < 1e-3 ? 0 : q; this[f] = v + q; } else this[f] = v;
  }
}
