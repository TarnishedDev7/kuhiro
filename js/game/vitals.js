// The state of his body: wounds, sight, breath, cold and fear. There is no health bar, sight is the health bar.
import { clamp, damp } from '../core/util.js';

// ---- everything worth tuning
const T = {
  sight: [[0, 0.05], [5, 0.06], [20, 0.17], [40, 0.38], [60, 0.6], [80, 0.82], [100, 1]], // health -> how much he still sees
  close: 7, open: 0.6,                                    // a second: a wound closes in at once, a dressing opens slowly
  dip: { min: 0.18, per: 0.01, max: 0.55, back: 6 },      // the short blackout of a blow: at least, per point of damage, at most, how fast it passes
  grace: 0.75,                                            // seconds after a yeti's blow in which the next one does nothing
  mend: { rate: 0.4, step: 25, wait: 8, threat: 0.15, warmth: 50 }, // slow recovery, only up to the next quarter, only when safe and warm
  breath: { run: 8.5, uphill: 6, rest: 26, walk: 15, wait: 0.6, winded: 25 }, // stamina a second; seconds before it returns; how much he needs before he can run again
  cold: {
    start: 88, day: 16, night: 40, storm: 10, wind: 24, height: 24, fall: 6, water: 75, // what each takes away from 100 at its worst
    low: 160, high: 290,                                  // height matters between these two (y)
    room: 28, run: 14, fire: 110,                         // what gives it back: walls, running, a fire close by
    cool: 1 / 240, warm: 1 / 18, wet: 1 / 25,             // how quickly he follows, a second
    numb: 15, bite: 0.5,                                  // below this it wounds; health a second when he is frozen through
  },
  fear: { threat: 0.85, dark: 0.3, hurt: 0.35, room: 0.65, light: 0.6, steady: 0.5, up: 1.8, down: 0.25 },
  sleep: { heal: 30, warmth: 85 },
};
const SCALE = { yeti: 'dmg', tree: 'dmg', fall: 'dmg', cold: 'cold', water: 'cold' }; // which difficulty setting counts for which cause

// how much he sees at a given health
export function seen(health) {
  const c = T.sight; let i = 1; while (i < c.length - 1 && health > c[i][0]) i++;
  const [a, x] = c[i - 1], [b, y] = c[i]; return x + (y - x) * clamp((health - a) / (b - a));
}

export class Vitals {
  constructor(game) { this.game = game; this.load(); }
  save() { const { health, stamina, warmth } = this; return { health, stamina, warmth }; }
  load({ health = 100, stamina = 100, warmth = T.cold.start } = {}) {
    Object.assign(this, { health, stamina, warmth, fear: 0, dip: 0, grace: 0, idle: 9, calm: 0, frost: 0, steady: 0, heat: 0, winded: false });
    this.clear = this.sight = seen(health); // clear is sight without the short dips
  }

  // ---- what others call
  hurt(n, cause = 'yeti', from = null) {
    const g = this.game; if (!(n > 0) || this.health <= 0 || !g.live) return 0;
    if (cause === 'yeti') { if (this.grace > 0) return 0; this.grace = T.grace; }
    n *= g.diff[SCALE[cause] || 'dmg']; this.health = Math.max(0, this.health - n);
    if (cause !== 'cold') { this.calm = 0; this.dip = Math.max(this.dip, Math.min(T.dip.max, T.dip.min + n * T.dip.per)); }
    g.emit('hurt', { amount: n, cause, from }); if (this.health <= 0) g.die(cause); return n;
  }
  heal(n) { if (this.health <= 0) return; const was = this.health; this.health = Math.min(100, was + n); this.game.emit('heal', { amount: this.health - was }); }
  warm(n) { this.warmth = clamp(this.warmth + n, 0, 100); }
  spend(n) { this.idle = 0; this.stamina = Math.max(0, this.stamina - n); if (this.stamina === 0) this.winded = true; return this.stamina > 0; } // false when he has no breath left for it
  soothe(seconds) { this.fear *= 0.5; this.steady = Math.max(this.steady, seconds); }
  sleep(rested = true) { this.stamina = 100; this.winded = false; this.fear = 0; this.warmth = Math.max(this.warmth, T.sleep.warmth); if (rested) this.heal(T.sleep.heal); }

  update(dt) {
    const g = this.game, p = g.player; this.grace = Math.max(0, this.grace - dt); this.steady = Math.max(0, this.steady - dt); this.calm += dt;
    this.heat = clamp(g.fires.heatAt(p.pos) || 0);
    this.breathe(dt, p); this.freeze(dt, p, g.world); if (!g.live) return; this.mend(dt); this.dread(dt, p, g);
  }
  breathe(dt, p) {
    const B = T.breath, k = this.warmth < 30 ? 0.6 : 1; this.idle += dt;
    if (p.running && p.moving) this.spend((B.run + B.uphill * clamp(p.slope)) * dt);
    else if (this.idle > B.wait) this.stamina = Math.min(100, this.stamina + (p.moving ? B.walk : B.rest) * k * dt);
    if (this.stamina > B.winded) this.winded = false;
  }
  // warmth drifts towards what the place and the hour allow, so by day he is never in danger and by night he has time
  comfort(p, w) {
    const C = T.cold, open = p.room ? 0 : 1;
    const loss = C.day + C.night * w.night + open * (C.storm * w.storm + C.wind * w.wind.k + C.height * clamp((p.pos.y - C.low) / (C.high - C.low)) + C.fall * w.fall) + C.water * p.inWater;
    return clamp(100 - loss * this.game.diff.cold + (p.room ? C.room : 0) + (p.running ? C.run : 0) + C.fire * this.heat, 0, 100);
  }
  freeze(dt, p, w) {
    const C = T.cold, to = this.comfort(p, w), k = to > this.warmth ? C.warm : p.inWater > 0.3 ? C.wet : C.cool; this.warmth = damp(this.warmth, to, k, dt);
    if (this.warmth >= C.numb) { this.frost = 0; return; }
    this.frost += (1 - this.warmth / C.numb) * C.bite * dt; if (this.frost > 2) { this.frost -= 2; this.hurt(2, 'cold'); } // in small lumps, so the event does not fire every frame
  }
  mend(dt) {
    const M = T.mend; if (this.calm < M.wait || this.warmth < M.warmth || this.game.enemies.threat > M.threat || this.health >= 100) return;
    this.health = Math.min(Math.ceil(this.health / M.step - 1e-6) * M.step, this.health + M.rate * dt);
  }
  dread(dt, p, g) {
    const F = T.fear, light = Math.max(this.heat, g.lantern.on ? 0.75 : 0);
    let want = F.threat * g.enemies.threat + F.dark * g.world.night * (1 - light * F.light) + F.hurt * (1 - this.clear);
    want = clamp(want * (p.room ? F.room : 1) * (1 - light * 0.2) * (this.steady ? F.steady : 1));
    this.fear = damp(this.fear, want, want > this.fear ? F.up : F.down * (p.room || light > 0.5 ? 2 : 1), dt);
  }
  // sight also moves while he falls dead, so the fog closes completely
  always(dt) {
    if (!this.game.live && this.game.mode !== 'dead') return; const to = seen(this.health);
    this.clear = damp(this.clear, to, to < this.clear ? T.close : T.open, dt); this.dip = damp(this.dip, 0, T.dip.back, dt);
    this.sight = clamp(this.clear * (1 - this.dip), 0.05, 1);
  }
}
