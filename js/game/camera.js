// The view over his right shoulder. It turns at once, follows with a little weight, stays out of walls and earth,
// and steps back by itself when there is something to see.
import { clamp, lerp, damp, smooth, angDiff, vnoise } from '../core/util.js';

// ---- how far behind him, how far to his right, how high above his feet, and how many degrees the lens is wider than the setting
const VIEWS = {
  walk: [3.1, 0.55, 1.6, 0], run: [3.45, 0.5, 1.56, 3], crouch: [2.7, 0.55, 1.12, 0], room: [2.15, 0.45, 1.62, 5], guard: [2.7, 0.62, 1.64, 0],
  aim: [1.7, 0.62, 1.74, -9], look: [2, 1.1, 1.9, -14], far: [7.4, 1.5, 2.7, -5], dead: [4.1, 0.1, 0.9, -4],
};
const RATE = { aim: 11, guard: 8, run: 3, far: 0.45, dead: 0.8 }; // how fast a view is taken, a second. The others: 5
const BALL = 0.22, RISE = 0.3;                                    // size of the camera for walls; how steeply it may climb over the ground behind him
const LOW = -1.15, HIGH = 1.05;                                   // how far he can look down and up
const FAR = { first: 3, wait: 9, stay: 24, rest: 40, after: 12 }; // seconds: calm needed the first time and later, how long it lasts, pause afterwards, pause after a look around

export class Follow {
  constructor(game, player) {
    this.game = game; this.p = player; this.now = [...VIEWS.walk]; this.q = { x: 0, y: 0, z: 0 }; this.fade = 1; this.t = Math.random() * 50;
    game.on('step', (e) => { if (e.who === 'guts') this.dipV -= Math.min(0.5, 0.1 + this.p.speed * 0.045); });
    game.on('land', ({ v }) => { this.dipV -= Math.min(4.5, v * 0.42); this.shake(clamp((v - 5) / 14, 0, 0.6)); });
    game.on('hurt', (e) => { if (e.cause !== 'cold') this.stagger(e); });
    this.reset();
  }
  reset() { // cut to the place behind him, no gliding
    Object.assign(this, { x: this.p.pos.x, y: this.p.pos.y, z: this.p.pos.z, d: VIEWS.walk[0], side: VIEWS.walk[1], off: 0, over: 0, rise: 0, spin: 0, trauma: 0, dip: 0, dipV: 0, roll: 0, rollV: 0, kick: 0, kickV: 0, still: 9, calm: 0, far: 0, pause: 0, seen: false, base: null, home: null, breath: 0, steep: RISE });
    for (let i = 0; i < 4; i++) this.now[i] = VIEWS.walk[i];
  }
  shake(k) { this.trauma = Math.min(1, this.trauma + k); }
  stagger({ amount, from }) { // the head goes the way the blow pushes it
    const a = from ? angDiff(this.p.yaw, Math.atan2(-(from.x - this.p.pos.x), -(from.z - this.p.pos.z))) : Math.random() - 0.5, k = clamp(amount / 30, 0.25, 1), s = Math.sin(a) || 0.3; this.rollV += s * 1.6 * k; this.kickV -= s * 1.3 * k; this.shake(0.25 + 0.4 * k);
  }
  get walkYaw() { return this.base ?? this.p.yaw; } // while he looks around his feet keep going the old way

  // ---------------------------------------------------------------- turning, before he moves
  steer(dt) {
    const g = this.game, p = this.p, { look, device } = g.input, own = g.mode === 'play' && !p.returning, lens = Math.tan(g.cam.fov * Math.PI / 360) / Math.tan(g.settings.fov * Math.PI / 360), k = Math.min(1, lens) * (g.combat.aiming ? 0.85 : 1);
    const lx = own ? look.x * k : 0, ly = own ? look.y * k : 0, touched = Math.abs(lx) + Math.abs(ly) > 1e-4, was = p.yaw; this.still = touched ? 0 : this.still + dt;
    p.yaw -= lx; p.pitch = clamp(p.pitch - ly, LOW, HIGH);

    const around = own && g.input.down('view') && !g.combat.aiming; if (around && this.base === null) { this.base = p.yaw; this.home = null; }
    if (!around && this.base !== null) { if (p.moving) this.home = this.base; this.base = null; } // he has been walking: swing back behind him
    if (this.home !== null) { const d = angDiff(p.yaw, this.home); p.yaw += d * (1 - Math.exp(-9 * dt)); if (Math.abs(d) < 0.02 || touched) this.home = null; }

    if (own && !around && this.still > 0.6) {
      const e = g.combat.target; // keep the one he is fighting in the picture
      if (e && !g.combat.aiming) { const d = angDiff(p.yaw, Math.atan2(-(e.pos.x - p.pos.x), -(e.pos.z - p.pos.z))); if (Math.abs(d) > 0.2) p.yaw += (d - Math.sign(d) * 0.2) * (1 - Math.exp(-1.6 * dt)); }
      else if (device !== 'mouse' && p.moving && !g.input.down('ready') && this.still > 1.2) { // thumbs are busy: swing behind him by itself
        const d = angDiff(p.yaw, p.facing); if (Math.abs(d) < 2.3) p.yaw += Math.sin(d) * 0.9 * Math.min(1, p.speed / 2.6) * dt; p.pitch = damp(p.pitch, clamp(p.slope * 0.35 - 0.04, -0.3, 0.25), 0.7, dt);
      }
    }
    if (p.yaw > Math.PI) { p.yaw -= Math.PI * 2; if (this.base !== null) this.base -= Math.PI * 2; } else if (p.yaw < -Math.PI) { p.yaw += Math.PI * 2; if (this.base !== null) this.base += Math.PI * 2; }
    this.spin = damp(this.spin, angDiff(was, p.yaw) / Math.max(dt, 1e-3), 14, dt); this.scenery(dt, touched);
  }

  // Alone, unhurt, above the fog and in no hurry: let him become small in front of the mountains.
  scenery(dt, touched) {
    const g = this.game, p = this.p, w = g.world, open = !p.room && (p.pos.y > w.fogTop + 3 || w.vis > 150);
    const safe = open && g.mode === 'play' && g.enemies.threat < 0.05 && g.vitals.sight > 0.8 && !p.running && !p.locked && p.crouch < 0.1 && p.grounded && !g.combat.busy && !g.interact.target && !g.input.down('ready') && !g.input.down('view') && !this.near(35);
    if (!safe || touched) { if (this.far > 0) this.pause = FAR.after; this.far = 0; this.calm = 0; return; }
    this.pause = Math.max(0, this.pause - dt);
    if (this.far > 0) { this.far -= dt; if (this.far <= 0) this.pause = FAR.rest; return; }
    if (p.moving && !this.pause) this.calm += dt; if (this.calm > (this.seen ? FAR.wait : FAR.first)) { this.far = FAR.stay; this.calm = 0; this.seen = true; }
  }
  near(r) { const p = this.p.pos; for (const e of this.game.enemies.list) if (e.state !== 'dead' && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < r) return true; return false; }

  // ---------------------------------------------------------------- placing it, after everything has moved
  view() {
    const g = this.game, p = this.p; if (g.mode === 'dead') return 'dead'; if (this.base !== null) return 'look'; if (g.combat.aiming) return 'aim'; if (this.far > 0) return 'far';
    if (g.combat.ready) return 'guard'; if (p.room) return 'room'; if (p.crouch > 0.5) return 'crouch'; return p.running && p.speed > 3.4 ? 'run' : 'walk';
  }
  place(dt) {
    const g = this.game, p = this.p, cam = g.cam, name = this.view(), V = VIEWS[name], n = this.now, steady = name === 'aim', k = 1 - Math.exp(-(RATE[name] || (n[0] > 4.2 ? 4 : 5)) * dt);
    for (let i = 0; i < 4; i++) { let to = V[i]; if (p.room && name !== 'room') to = Math.min(to, i === 0 ? 2.4 : i === 1 ? 0.55 : i === 2 ? 1.7 : 6); n[i] += (to - n[i]) * k; }
    // follow his feet: sideways firmly, up and down softly, so steps and bumps do not reach the eye
    const f = 1 - Math.exp(-(steady ? 24 : 15) * dt), u = 1 - Math.exp(-(p.grounded ? 9 : 14) * dt); this.x += (p.pos.x - this.x) * f; this.z += (p.pos.z - this.z) * f; this.y += (p.pos.y - this.y) * u; this.y = clamp(this.y, p.pos.y - 0.7, p.pos.y + 0.7);

    const yaw = p.yaw, sy = Math.sin(yaw), cy = Math.cos(yaw), narrow = Math.min(1, cam.aspect / 1.3), tilt = p.pitch * (p.pitch < 0 ? 0.92 : lerp(0.5, 0.8, steady ? 1 : 0)), room = p.room;
    let py = this.y + n[2]; if (room) py = Math.min(py, room.top - 0.35);
    this.steep = RISE * (1 - smooth(0.1, 0.6, p.pitch)); // looking up at something it comes closer instead, or he would sink out of the picture
    // first out to the shoulder, then back
    const want = n[1] * narrow, out = this.sweep(this.x, py, this.z, cy, 0, -sy, want, false); this.side = out < this.side ? out : damp(this.side, out, 4, dt);
    const ax = this.x + cy * this.side, az = this.z - sy * this.side, ct = Math.cos(tilt), dx = sy * ct, dy = -Math.sin(tilt), dz = cy * ct, free = this.reach(ax, py, az, dx, dy, dz, n[0]), rise = this.need, over = this.over;
    if (free < this.d) this.d = free; else this.d = damp(this.d, free, 3, dt); this.off = damp(this.off, over, 10, dt); // in at once, out slowly
    if (Math.abs(this.spin) > 0.3 || p.speed > 1) { // look where the camera will be in a moment and begin to come in before it touches
      const a = yaw + this.spin * 0.16, s2 = Math.sin(a), c2 = Math.cos(a), soon = this.reach(this.x + p.vel.x * 0.16 + c2 * this.side, py, this.z + p.vel.z * 0.16 - s2 * this.side, s2 * ct, dy, c2 * ct, n[0]); if (soon < this.d) this.d = damp(this.d, Math.max(soon, 0.9), 7, dt);
    }
    this.rise = damp(this.rise, rise, rise > this.rise ? 14 : 3, dt);
    this.spring(dt); const lift = this.rise * this.d + this.dip * Math.min(1, this.d);
    const q = this.q; q.x = ax + dx * this.d + cy * this.off; q.z = az + dz * this.d - sy * this.off; q.y = py + dy * this.d + lift; if (room) q.y = Math.min(q.y, room.top - 0.2); if (this.d > 0.4) { q.y -= BALL; g.village.collide(q, BALL * 0.9, BALL * 2); q.y += BALL; } cam.position.set(q.x, q.y, q.z);
    const e = this.life(dt, steady); cam.rotation.set(p.pitch + e.x, yaw + e.y, e.z); this.lens(n[3]);
    this.fade = damp(this.fade, smooth(0.62, 1.25, Math.hypot(this.d, this.side)), 16, dt);
  }

  // The way back from his shoulder. Where a wall crosses it at an angle the camera slides along the wall, as long as it still sees him. this.over is how far that takes it aside.
  reach(ax, ay, az, dx, dy, dz, len) {
    const straight = this.sweep(ax, ay, az, dx, dy, dz, len, true), climb = this.need; this.over = 0; if (straight > len - 0.05) return straight;
    const { village, dressing } = this.game, q = this.q, flat = Math.hypot(dx, dz) || 1, ux = dx / flat, uz = dz / flat; let x = ax, z = az, got = 0, over = 0;
    for (let s = 0.2; s < len + 0.19; s += 0.2) {
      q.x = x + dx * 0.2; q.z = z + dz * 0.2; q.y = ay + (dy + climb) * Math.min(s, len) - BALL; for (let i = 0; i < 2; i++) { village.collide(q, BALL, BALL * 2); dressing.collide?.(q, BALL * 0.6, BALL * 2); }
      const nx = q.x, nz = q.z, along = (nx - ax) * ux + (nz - az) * uz; if (along < got + 0.05) break; if (!this.free(ax, ay, az, (nx - ax) / along * flat, dy, (nz - az) / along * flat, along / flat, true)) break; // no way on, or earth and stone
      x = nx; z = nz; got = along; over = (nx - ax) * uz - (nz - az) * ux; if (Math.abs(over) > 1.1) break;
    }
    got /= flat; if (got < straight + 0.25 || !this.sees(ax, ay, az, x, ay + (dy + climb) * got, z)) { this.need = climb; return straight; } this.over = over; return Math.min(got, len);
  }
  sees(ax, ay, az, bx, by, bz) { const { village } = this.game, q = this.q, n = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.18); for (let i = 1; i < n; i++) { const t = i / n; q.x = lerp(ax, bx, t); q.y = lerp(ay, by, t) - 0.06; q.z = lerp(az, bz, t); if (village.collide(q, 0.06, 0.12)) return false; } return true; }
  // How far a small ball gets from a in the direction d before it touches something. With ground, this.need becomes the climb it takes to stay above the earth.
  sweep(ax, ay, az, dx, dy, dz, len, ground) {
    this.need = 0; let last = 0, s = 0; const STEP = 0.2;
    while (s < len) {
      s = Math.min(len, s + STEP); if (this.free(ax, ay, az, dx, dy, dz, s, ground)) { last = s; continue; }
      let lo = last, hi = s; for (let i = 0; i < 4; i++) { const m = (lo + hi) / 2; if (this.free(ax, ay, az, dx, dy, dz, m, ground)) lo = m; else hi = m; } return lo; // exact, so it does not tremble along a wall
    }
    return len;
  }
  free(ax, ay, az, dx, dy, dz, s, ground) {
    const g = this.game, room = this.p.room, x = ax + dx * s, z = az + dz * s; let y = ay + dy * s;
    if (ground) { const d = g.village.deckAt(x, z, y + 0.3), h = room ? (d ? d.y : -1e9) : Math.max(d ? d.y : -1e9, g.hf.at(x, z)), need = (h + 0.34 - y) / s; if (need > this.steep && s > 0.5) return false; if (need > this.need) this.need = Math.min(need, this.steep); y += this.need * s; }
    const q = this.q; q.x = x; q.y = y - BALL; q.z = z; if (g.village.collide(q, BALL, BALL * 2)) return false; if (g.dressing.collide?.(q, BALL * 0.6, BALL * 2)) return false;
    if (room) return true; const n = g.nature.hit(x, z, 0.05, y - 0.3); return !n || Math.hypot(n[0] ?? n.x, n[1] ?? n.z) < 0.4; // big rocks stop it, thin trunks do not
  }

  spring(dt) { // dip after a landing, roll and turn after a blow
    const n = Math.max(1, Math.ceil(dt * 90)), h = dt / n;
    for (let i = 0; i < n; i++) { this.dipV += (-90 * this.dip - 15 * this.dipV) * h; this.dip += this.dipV * h; this.rollV += (-70 * this.roll - 11 * this.rollV) * h; this.roll += this.rollV * h; this.kickV += (-60 * this.kick - 13 * this.kickV) * h; this.kick += this.kickV * h; }
  }
  // Breath, a hand that is never quite still, and shaking.
  life(dt, steady) {
    const g = this.game, k = g.settings.shake, tired = 1 - g.vitals.stamina / 100, sore = 1 - g.vitals.health / 100, e = this.e ||= { x: 0, y: 0, z: 0 }; this.t += dt; this.breath += dt * (1.3 + 2.6 * tired + 0.8 * sore); this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const a = (0.0018 + 0.0055 * tired + 0.0035 * sore) * (steady ? 0.35 : 1), h = 0.0022 * (steady ? 0.3 : 1), T = this.trauma ** 2 * 0.055, t = this.t;
    e.x = k * (Math.sin(this.breath) * a + vnoise(t * 0.31, 3) * h + vnoise(t * 17, 11) * T); e.y = k * (Math.sin(this.breath * 0.5 + 1) * a * 0.6 + vnoise(t * 0.27, 7) * h + vnoise(t * 15, 23) * T + this.kick * 0.5); e.z = k * (vnoise(t * 0.22, 13) * h * 0.8 + vnoise(t * 14, 31) * T * 0.9 + this.roll * 0.45);
    if (g.mode === 'dead') e.z += 0.05; return e;
  }
  lens(wider) {
    const cam = this.game.cam; let f = this.game.settings.fov + wider; if (cam.aspect < 1) f = Math.min(82, f + (1 - cam.aspect) * 34); // a phone held upright would otherwise see through a slit
    if (Math.abs(cam.fov - f) > 0.02) { cam.fov = f; cam.updateProjectionMatrix(); }
  }
}
