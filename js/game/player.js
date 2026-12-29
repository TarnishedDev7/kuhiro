// Guts on his feet: walking, running, climbing, sliding, falling, wading and bumping into things. The view over his shoulder is in camera.js.
import * as THREE from 'three';
import { Follow } from './camera.js';
import { clamp, lerp, damp, smooth, angDiff, vnoise } from '../core/util.js';

// ---- everything worth tuning. Metres, seconds, slopes as height over distance (1.11 is 48 degrees, 1.73 is 60)
const T = {
  walk: 2.6, run: 5.2, sneak: 1.3, guard: 1.5, back: 1.25, blow: 0.35,     // speeds; blow is what is left of them during a strike
  start: 11, hurry: 5.5, brake: 13, air: 1.5,                              // how quickly he gets going, from walk to run, how quickly he stops, how little he can do in the air
  turn: { stand: 8.5, run: 6.5, crouch: 6, guard: 10, start: 75 },         // turning, radians a second, and how fast the turn itself begins
  step: 0.6, drop: 0.7, gravity: 13,                                       // the highest ledge he steps on, the lowest he steps off without falling
  slide: 1.11, steep: 1.73, grip: 0.8, slip: 7,                            // where he slides, where he cannot climb, friction while sliding, top speed of a slide
  fall: { hurt: 4, kill: 14 },
  uphill: 0.75, downhill: 0.3, water: 0.55, tired: 0.18, wounds: 0.28, cold: 0.2, // what each takes from his speed at its worst
  heard: { crouch: 3, walk: 10, run: 28 },
  land: 230, margin: 45,                                                   // how far he goes from the village, and from the climb beyond it
};
const BACK = ['Nothing that way. The village is behind me.', 'Not that far. Not alone.', 'I should turn back.'];
const GROUND = { slab: 'stone', steps: 'stone', mud: 'mud' };

// Lanes and streams as strips of ground that can be asked for by place.
class Strips {
  constructor() { this.cells = new Map(); this.hit = { d: 0, strip: null }; }
  add(strip, pts, w) { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], s = { ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], w, strip }, r = w / 2 + 1; for (let x = Math.floor((Math.min(a[0], b[0]) - r) / 8); x <= Math.floor((Math.max(a[0], b[0]) + r) / 8); x++) for (let z = Math.floor((Math.min(a[1], b[1]) - r) / 8); z <= Math.floor((Math.max(a[1], b[1]) + r) / 8); z++) { const k = x * 8192 + z; if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k).push(s); } } }
  at(x, z) { // the strip he is most in the middle of, with d from 0 in the middle to 1 at the edge
    const list = this.cells.get(Math.floor(x / 8) * 8192 + Math.floor(z / 8)), h = this.hit; h.strip = null; h.d = 1; if (!list) return h;
    for (const s of list) { const px = x - s.ax, pz = z - s.az, t = clamp((px * s.dx + pz * s.dz) / (s.dx * s.dx + s.dz * s.dz || 1)), d = Math.hypot(px - s.dx * t, pz - s.dz * t) / (s.w / 2); if (d < h.d) { h.d = d; h.strip = s.strip; } } return h;
  }
}

export class Player {
  constructor(game) {
    this.game = game; this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.eye = new THREE.Vector3(); this.forward = new THREE.Vector3(0, 0, -1); this.gaze = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.facing = 0; this.height = 2.15; this.radius = 0.38; this.body = null; this.locked = false; this.surface = 'dirt'; this.room = null; this.pose = { ready: false, crouch: false, limp: 0 }; this.said = 0;
    this.lanes = new Strips(); this.waters = new Strips(); this.posts = []; this.fade = { value: new THREE.Vector2(1, 0) }; this.camera = new Follow(game, this); this.still();
    game.on('death', () => this.fallDown()); game.on('hurt', (e) => { this.stun = Math.max(this.stun, clamp(e.amount / 60, 0.1, 0.4)); this.from = e.from; });
  }
  still() { // no speed, no push, no half finished movement
    this.vel.set(0, 0, 0); Object.assign(this, { spin: 0, sx: 0, sz: 0, kx: 0, kz: 0, vy: 0, top: this.pos.y, crouch: 0, speed: 0, running: false, moving: false, grounded: true, sliding: 0, inWater: 0, slope: 0, noise: 0, stun: 0, faceT: 0, faceA: 0, stuck: 0, tick: 0, puff: 0, returning: 0, from: null, tilt: 0, lean: 0, deck: null, grade: 0, wet: 0, steam: 2 });
  }

  init() {
    const { village, bodies, hf } = this.game; this.body = bodies.make('guts'); this.fadeable(this.body.group); this.body.on((e) => { if (e.type === 'step') this.footfall(e.side); });
    for (const l of village.lanes) this.lanes.add(l, l.pts, l.w);
    const river = { deep: 1 }, stream = { deep: 0.5 }, brook = hf.village?.stream || []; // the brook that runs through the village only reaches his shins
    for (const r of hf.world.rivers) for (let i = 4; i < r.length; i += 4) this.waters.add(river, [[r[i - 4], r[i - 3]], [r[i], r[i + 1]]], r[i + 3] + 2);
    for (let i = 1; i < brook.length; i++) this.waters.add(stream, [brook[i - 1], brook[i]], brook[i][3] + 0.6);
    // the climb and the viewpoint lie outside the circle he may walk in, so they get circles of their own
    const c = village.centre, far = (x, z) => Math.hypot(x - c.x, z - c.z) > T.land - T.margin; for (const l of village.lanes) if (!String(l.id).startsWith('trail')) for (let i = 0; i < l.pts.length; i += 6) if (far(l.pts[i][0], l.pts[i][1])) this.posts.push([l.pts[i][0], l.pts[i][1]]); for (const s of Object.values(village.spots)) if (far(s.x, s.z)) this.posts.push([s.x, s.z]);
    this.load();
  }
  save() { const r = (v) => Math.round(v * 100) / 100; return { x: r(this.pos.x), y: r(this.pos.y), z: r(this.pos.z), yaw: r(this.yaw), pitch: r(this.pitch) }; }
  load(d) {
    const s = this.game.village.spots.start; this.locked = false; this.said = 0; this.pitch = d?.pitch ?? -0.02; this.fade.value.x = 1; this.hide(false); this.body?.stop?.(0); this.body?.group.rotation.set(0, 0, 0);
    if (d) this.teleport(d.x, d.z, d.yaw, d.y); else this.teleport(s.x, s.z, s.a);
  }
  teleport(x, z, yaw = this.yaw, y = 1e4) { // y picks the floor, in a house with more than one
    const { village, hf } = this.game, d = village.deckAt(x, z, y + T.step); this.pos.set(x, d ? d.y : hf.at(x, z), z); this.yaw = this.facing = yaw || 0; this.still(); this.room = village.roomAt(x, z, this.pos.y + 0.1); this.sense(0); this.camera.reset(); this.game.emit('room', { room: this.room });
  }

  // ---------------------------------------------------------------- what others may do to him
  shake(k) { this.camera.shake(k); }
  knock(dx, dz, k = 1) { const l = Math.hypot(dx, dz) || 1, v = 3.4 * Math.min(k, 4); this.kx += dx / l * v; this.kz += dz / l * v; this.stun = Math.max(this.stun, 0.12 + 0.1 * Math.min(k, 4)); this.camera.shake(0.12 * k); }
  face(point) { this.faceA = Math.atan2(-(point.x - this.pos.x), -(point.z - this.pos.z)); this.faceT = 0.6; } // call it once to turn him there, or every frame to keep him turned

  // ================================================================ every frame while the world moves
  update(dt) {
    this.camera.steer(dt); this.think(dt); const x = this.pos.x, z = this.pos.z, n = Math.max(1, Math.ceil(dt * 60 - 0.01)), h = dt / n; for (let i = 0; i < n; i++) this.step(h);
    const real = Math.hypot(this.pos.x - x, this.pos.z - z) / dt; this.speed = damp(this.speed, Math.min(real, 9), 16, dt); this.moving = this.speed > 0.25; this.sense(dt); this.release(dt);
  }

  // Nobody stays caught. Who keeps trying to walk and gets nowhere, in a gap without a way out, is set back to where he last went freely.
  release(dt) {
    const p = this.pos, g = this.game, t = this.trail ||= [], l = t[t.length - 1];
    if (this.pull) { if ((this.pull.t -= dt) <= 0) { const q = this.pull; this.pull = null; this.teleport(q.x, q.z, this.yaw, q.y); g.ui.fade(0, 0.5); } return; }
    if (this.grounded && (!l || Math.hypot(p.x - l.x, p.z - l.z) > 1.2)) { t.push({ x: p.x, y: p.y, z: p.z }); if (t.length > 30) t.shift(); }
    if (this.locked || this.want < 0.3) return; const w = this.try ||= { t: 0, x: p.x, z: p.z }; w.t += dt;
    if (Math.hypot(p.x - w.x, p.z - w.z) > 1.7) { w.t = 0; w.x = p.x; w.z = p.z; } if (w.t < 2.5) return; w.t = 0; w.x = p.x; w.z = p.z; if (this.room || !this.boxed(p)) return;
    for (let i = t.length - 1; i >= 0; i--) { const q = t[i]; if (Math.hypot(q.x - p.x, q.z - p.z) < 2 || this.boxed(q)) continue; t.length = i; this.pull = { ...q, t: 0.16 }; g.ui.fade(1, 0.15); return; }
  }
  // Is there no way to get three metres away from here on foot?
  boxed(from) {
    const { village, nature, dressing } = this.game, S = 0.25, N = 12, W = N * 2 + 1, seen = new Uint8Array(W * W), q = this.gaze, line = [[N, N, from.y]]; seen[N * W + N] = 1;
    while (line.length) { const [i, j, y] = line.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const I = i + a, J = j + b; if (I < 0 || J < 0 || I >= W || J >= W) return false; if (seen[J * W + I]) continue; seen[J * W + I] = 1;
      const x = from.x + (I - N) * S, z = from.z + (J - N) * S, d = village.deckAt(x, z, y + T.step), h = d ? d.y : this.game.hf.at(x, z); if (h - y > T.step + 0.05) continue; q.set(x, h, z);
      if (village.collide(q, this.radius - 0.03, 1.7) || dressing.collide?.(q, this.radius - 0.03, 1.7) || nature.hit(x, z, this.radius - 0.03, h)) continue; line.push([I, J, h]);
    } } return true;
  }

  // What he wants: a direction, a speed, a way to face.
  think(dt) {
    const g = this.game, { input, combat, vitals } = g, mine = g.mode === 'play' && !this.locked && !this.returning, held = this.stun > 0 || combat.grip; this.stun = Math.max(0, this.stun - dt); this.faceT = Math.max(0, this.faceT - dt); this.border(dt);
    let mx = input.move.x, mz = input.move.z, m = mine && !held ? Math.min(1, Math.hypot(mx, mz)) : 0; if (m < 0.12) m = 0; const a = this.camera.walkYaw, s = Math.sin(a), c = Math.cos(a), guard = mine && !combat.grip && input.down('ready'), low = mine && input.down('crouch');
    let wx = m ? (c * mx + s * mz) / Math.hypot(mx, mz) : 0, wz = m ? (-s * mx + c * mz) / Math.hypot(mx, mz) : 0; const busy = combat.busy > 0; if (this.returning) { wx = -Math.sin(this.home); wz = -Math.cos(this.home); m = this.returning < 3.4 ? 0.8 : 0; }
    this.crouch = damp(this.crouch, low ? 1 : 0, 9, dt);
    this.running = m > 0.45 && input.down('run') && !low && !guard && !busy && !vitals.winded && vitals.stamina > 0 && this.inWater < 0.4 && this.sliding < 0.4 && !this.returning;
    if (m && !guard && !busy && !this.locked) this.faceT = 0;

    // which way he faces: at somebody, where the camera looks, or where he goes
    const goal = this.faceT > 0 ? this.faceA : guard || this.returning ? (this.returning ? this.home : this.yaw) : m ? Math.atan2(-wx, -wz) : null, R = T.turn; let turned = 1;
    if (goal === null || held) this.spin = damp(this.spin, 0, 16, dt); else {
      const d = angDiff(this.facing, goal), max = guard || this.faceT > 0 ? R.guard : low ? R.crouch : this.speed > 3.6 ? R.run : R.stand, w = clamp(d * 13, -max, max); this.spin += clamp(w - this.spin, -R.start * dt, R.start * dt);
      if (Math.abs(this.spin * dt) > Math.abs(d) && this.spin * d > 0) { this.facing = goal; this.spin = d / dt * 0.5; } if (!guard && this.faceT <= 0) turned = 0.14 + 0.86 * smooth(-0.1, 0.8, Math.cos(d)); // a heavy body turns before it goes
    }
    this.facing += this.spin * dt; if (Math.abs(this.facing) > Math.PI) this.facing -= Math.sign(this.facing) * Math.PI * 2;

    // how fast
    let v = this.running ? T.run : low ? T.sneak : guard ? lerp(T.guard, T.back, smooth(0.2, -0.6, wx * -Math.sin(this.facing) + wz * -Math.cos(this.facing))) : T.walk; if (busy) v = Math.min(v, T.guard) * T.blow; v *= lerp(0.35, 1, m) * turned * this.pace(vitals);
    this.wx = wx; this.wz = wz; this.want = m ? v : 0; this.rate = !this.grounded ? T.air : !m ? T.brake : v > T.walk && this.speed > T.walk * 0.8 ? T.hurry : T.start;
    this.rate *= 1 - 0.7 * this.sliding;
  }
  // everything that makes the way harder
  pace(v) {
    const up = this.slope > 0 ? 1 / (1 + T.uphill * this.slope) : 1 - T.downhill * smooth(0.25, 0.9, -this.slope), wet = 1 - T.water * this.inWater, weak = 1 - T.wounds * smooth(55, 5, v.health), cold = 1 - T.cold * smooth(30, 0, v.warmth), tired = 1 - T.tired * smooth(30, 0, v.stamina);
    return up * wet * weak * cold * tired;
  }

  // ---------------------------------------------------------------- one small step in time
  step(dt) {
    const p = this.pos, v = this.vel; let ex = this.wx * this.want - v.x, ez = this.wz * this.want - v.z; const e = Math.hypot(ex, ez), a = this.rate * dt; if (e > a) { ex *= a / e; ez *= a / e; } v.x += ex; v.z += ez;
    const fade = Math.exp(-7 * dt); this.kx *= fade; this.kz *= fade; this.slip(dt);
    let mx = v.x + this.kx + this.sx, mz = v.z + this.kz + this.sz; const m = Math.hypot(mx, mz); if (m > 1e-4 && this.grounded) { // too steep to climb: what goes uphill is lost, along the slope he still gets on
      const L = 0.55, h0 = this.floor(p.x, p.z), g0 = (this.floor(p.x + mx / m * L, p.z + mz / m * L) - h0) / L; this.grade = clamp(g0, -2, 2);
      if (g0 > 1.4) { const q = 0.4, x = p.x + mx / m * L * 0.6, z = p.z + mz / m * L * 0.6, gx = this.floor(x + q, z) - this.floor(x - q, z), gz = this.floor(x, z + q) - this.floor(x, z - q), l = Math.hypot(gx, gz) || 1, up = Math.max(0, (mx * gx + mz * gz) / l) * smooth(1.4, T.steep, g0); mx -= gx / l * up; mz -= gz / l * up; }
    }
    const x0 = p.x, z0 = p.z; p.x += mx * dt; p.z += mz * dt; const free = this.clear(x0, z0, dt); this.bump(this.game.enemies.list, 0.8, dt); this.bump(this.game.survivors.list, 0.3, dt);
    if (!free) { // keep what is left of the speed along the wall
      const rx = (p.x - x0) / dt - this.kx - this.sx, rz = (p.z - z0) / dt - this.kz - this.sz, r = Math.hypot(rx, rz), k = Math.min(1, Math.hypot(v.x, v.z) / (r || 1)); v.x = rx * k; v.z = rz * k; this.kx *= 0.6; this.kz *= 0.6;
    }
    this.stand(dt, x0, z0);
  }
  // Height of what he stands on: a floor, a slab, a step or the earth.
  floor(x, z) {
    const { village, hf } = this.game, y = this.pos.y, d = village.deckAt(x, z, y + T.step), h = d && d.y <= y + T.step + 0.2 ? d.y : -1e9; if (h > -1e8 && this.room) return h; return Math.max(h, hf.at(x, z));
  }
  // The mean of three points, so a stair feels like a ramp and a bump does not throw him.
  footing() {
    const p = this.pos, h = this.floor(p.x, p.z), v = this.vel, l = Math.hypot(v.x, v.z); if (l < 0.3) return h; const x = v.x / l * 0.26, z = v.z / l * 0.26, a = this.floor(p.x + x, p.z + z), b = this.floor(p.x - x, p.z - z);
    return (h * 2 + (Math.abs(a - h) < 0.45 ? a : h) + (Math.abs(b - h) < 0.45 ? b : h)) / 4;
  }
  stand(dt, x0, z0) {
    const p = this.pos, h = this.footing();
    if (this.grounded) {
      if (h > p.y + T.step + 0.25) { p.x = x0; p.z = z0; this.vel.multiplyScalar(0.2); return; } // a face of earth or stone
      if (h < p.y - T.drop) { this.grounded = false; this.vy = 0; this.top = p.y; } else { const d = h - p.y; p.y += d * (1 - Math.exp(-(18 + 40 * smooth(0.12, 0.5, Math.abs(d))) * dt)); return; }
    }
    this.vy -= T.gravity * dt; p.y += this.vy * dt; this.top = Math.max(this.top, p.y); if (p.y > h) return;
    const drop = this.top - h, v = -this.vy; p.y = h; this.vy = 0; this.grounded = true; const k = clamp(1 - (v - 3) / 9, 0.15, 1); this.vel.multiplyScalar(k); this.game.emit('land', { v }); this.stun = Math.max(this.stun, clamp((v - 5) * 0.06, 0, 0.7));
    if (v > 4) { this.sound(v > 8 ? 22 : 12, 'land'); this.game.fires.burst(p, this.surface === 'snow' ? 'snow' : 'dust'); }
    if (drop > T.fall.hurt) this.game.vitals.hurt(drop >= T.fall.kill ? 999 : 10 + 90 * (drop - T.fall.hurt) / (T.fall.kill - T.fall.hurt), 'fall');
  }
  // Loose ground: past a certain slope it carries him down, and lets go again where it gets flatter.
  slip(dt) {
    const p = this.pos, hf = this.game.hf, l = Math.hypot(this.sx, this.sz); if (!this.grounded || this.deck || this.room) { this.sx *= 0.9; this.sz *= 0.9; this.sliding = damp(this.sliding, 0, 8, dt); return; }
    const q = 1.1, gx = (hf.macro(p.x + q, p.z) - hf.macro(p.x - q, p.z)) / (2 * q), gz = (hf.macro(p.x, p.z + q) - hf.macro(p.x, p.z - q)) / (2 * q), s = Math.hypot(gx, gz), c2 = T.gravity / (1 + s * s);
    if (l < 0.05 && s < T.slide) this.sx = this.sz = 0; else { this.sx -= gx * c2 * dt; this.sz -= gz * c2 * dt; const n = Math.hypot(this.sx, this.sz), k = Math.max(0, 1 - T.grip * c2 * dt / (n || 1)) * Math.min(1, T.slip / (n || 1)); this.sx *= k; this.sz *= k; }
    const now = Math.hypot(this.sx, this.sz); this.sliding = damp(this.sliding, smooth(0.5, 3, now), 8, dt); if (now > 1.5 && (this.puff -= dt) < 0) { this.puff = 0.28; this.game.fires.burst(p, this.surface === 'snow' ? 'snow' : 'dust'); this.sound(14, 'slide'); }
  }

  // ---------------------------------------------------------------- things in the way
  // Pushes him out of everything solid. False when he touched something.
  clear(x0, z0, dt) {
    const { village, nature, dressing } = this.game, p = this.pos, r = this.radius, h = this.crouch > 0.5 ? 1.25 : 1.7; let touched = false;
    for (let i = 0; i < 4; i++) {
      const x = p.x, z = p.z; village.collide(p, r, h); dressing.collide?.(p, r, h); const n = this.room ? null : nature.hit(p.x, p.z, r, p.y); if (n) { p.x += n[0] ?? n.x; p.z += n[1] ?? n.z; }
      if (Math.abs(p.x - x) + Math.abs(p.z - z) < 1e-4) { if (this.stuck) this.stuck = Math.max(0, this.stuck - dt); return !touched; } touched = true;
    }
    p.x = x0; p.z = z0; this.stuck += dt; if (this.stuck > 0.5) this.wriggle(); return false; // held from two sides: stay where there was room
  }
  // Something closed around him, a door or a falling tree: find the nearest free spot.
  wriggle() {
    const { village, nature, dressing } = this.game, p = this.pos, q = this.gaze; this.stuck = 0;
    for (let r = 0.25; r < 2.6; r += 0.25) for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2 + r; q.set(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r); if (village.collide(q, this.radius, 1.7) || dressing.collide?.(q, this.radius, 1.7) || nature.hit(q.x, q.z, this.radius, q.y) || Math.abs(this.floor(q.x, q.z) - p.y) > T.step) continue;
      if (r > 0.6 && village.blocked(p.x, p.y + 1, p.z, q.x, p.y + 1, q.z)) continue; p.x = q.x; p.z = q.z; return;
    }
  }
  // Bodies give way a little. Nobody can close a door or a lane by standing in it.
  bump(list, k, dt) {
    const p = this.pos; for (const e of list) {
      if (e.state === 'dead' || e.state === 'down' || e.hp <= 0) continue; const dx = p.x - e.pos.x, dz = p.z - e.pos.z, R = this.radius + (e.radius || (e.kind === 'old' ? 0.6 : 0.36)), d = Math.hypot(dx, dz); if (d >= R || Math.abs(e.pos.y - p.y) > 1.8) continue;
      const m = (R - d) * Math.min(1, 14 * k * dt), l = d || 1; p.x += (d ? dx / l : 1) * m; p.z += dz / l * m;
    }
  }

  // Past the edge of this part of the land he turns round by himself.
  border(dt) {
    const g = this.game, p = this.pos, c = g.village.centre; this.said = Math.max(0, this.said - dt);
    if (this.returning) { this.returning = Math.max(0, this.returning - dt); this.yaw += angDiff(this.yaw, this.home) * (1 - Math.exp(-2.2 * dt)); if (g.enemies.threat > 0.3) this.returning = 0; return; }
    let hx = c.x, hz = c.z, out = Math.hypot(p.x - c.x, p.z - c.z) - T.land; if (out < 0) return; // hx, hz: the part of his land that is nearest
    for (const [x, z] of this.posts) { const o = Math.hypot(p.x - x, p.z - z) - T.margin; if (o < 0) return; if (o < out) { out = o; hx = x; hz = z; } }
    if (g.mode !== 'play' || !this.grounded || g.enemies.threat > 0.3) return; const home = Math.atan2(p.x - hx, p.z - hz); if (Math.cos(angDiff(home, this.facing)) > 0.5 && out < 20) return; // already on his way back
    this.home = home; this.returning = 4; if (!this.said) { g.ui.say(BACK[this.turns = ((this.turns ?? -1) + 1) % BACK.length], 3.5); this.said = 25; }
  }

  // ---------------------------------------------------------------- what is around him, for everybody else
  sense(dt) {
    const g = this.game, p = this.pos, { village, hf } = g, room = village.roomAt(p.x, p.z, p.y + 0.1); if (room !== this.room) { this.room = room; g.emit('room', { room }); }
    const d = village.deckAt(p.x, p.z, p.y + 0.3); this.deck = d && d.y > p.y - 0.35 ? d : null;
    if ((this.tick -= dt) <= 0) { // a few times a second is enough
      this.tick = 0.12; const w = this.waters.at(p.x, p.z); this.wet = this.deck || !w.strip ? 0 : clamp(1 - w.d * w.d) * smooth(0.2, 0.55, hf.mask(p.x, p.z, 1)) * w.strip.deep; this.surface = this.ground();
    }
    this.inWater = damp(this.inWater, this.wet, 8, dt); this.slope = damp(this.slope, this.moving ? this.grade : 0, 6, dt);
    this.noise = damp(this.noise, !this.moving ? 0 : this.running ? 1 : this.crouch > 0.5 ? 0.1 : 0.35, this.running ? 8 : 4, dt);
    this.eye.set(p.x, p.y + lerp(1.95, 1.3, this.crouch), p.z); this.forward.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
  }
  // What is under his feet. The land shader decides what it looks like, this follows the same rules roughly.
  ground() {
    const g = this.game, p = this.pos, { hf, world } = g; if (this.wet > 0.25) return 'water'; const own = this.deck?.surface || this.deck?.d?.surface; if (own) return own; if (this.room) return 'wood';
    const lane = this.lanes.at(p.x, p.z).strip, cover = smooth(-38, 52, p.y - lerp(262, 40, world.snow) + vnoise(p.x * 0.09, p.z * 0.09) * 40); const paved = hf.land(p.x, p.z, 1) > 0.5; if (cover > (lane || paved ? 0.85 : 0.55)) return 'snow'; if (paved || this.deck) return 'stone'; if (lane) return GROUND[lane.kind] || 'dirt';
    if (hf.mask(p.x, p.z, 3) > 0.5) return 'ice'; if (hf.mask(p.x, p.z, 1) > 0.35) return 'gravel'; if (hf.mask(p.x, p.z, 0) > 0.45 || hf.land(p.x, p.z, 2) > 0.5) return 'dirt'; const s = hf.slope(p.x, p.z), n = vnoise(p.x * 0.21, p.z * 0.21) * 0.25; if (s + n > 0.95) return 'stone'; return p.y + n * 90 > 250 || s + n > 0.75 ? 'gravel' : 'grass';
  }
  sound(r, kind) { const p = this.pos; this.game.emit('noise', { x: p.x, z: p.z, r, kind }); }
  footfall(side) {
    if (!this.grounded || !this.game.live || !this.moving) return; const g = this.game, p = this.pos, low = this.crouch > 0.5, x = p.x + Math.cos(this.facing) * 0.15 * side, z = p.z - Math.sin(this.facing) * 0.15 * side;
    g.emit('step', { surface: this.surface, speed: this.speed, side, x, y: p.y, z, who: 'guts' }); this.sound(T.heard[low ? 'crouch' : this.running ? 'run' : 'walk'] * (this.surface === 'snow' || this.surface === 'grass' ? 0.8 : this.surface === 'gravel' || this.surface === 'water' ? 1.15 : 1), 'step'); g.tracks.add('guts', x, z, this.facing, side);
  }

  // ================================================================ every frame, also while the world stands still
  always(dt) {
    const g = this.game, b = this.body, moving = g.live || g.mode === 'title' || g.mode === 'dead' || g.mode === 'end'; if (!b) return; if (moving) this.act(b, dt);
    const f = this.fade.value; f.y = Math.random(); if (g.ui.camera?.(dt)) f.x = 1; else if (moving) { this.camera.place(dt); f.x = this.camera.fade; } b.group.visible = f.x > 0.03; this.hide(f.x < 0.6);
  }
  // His body follows what the feet do: it leans into turns and hills, and the head goes to whatever matters.
  act(b, dt) {
    const g = this.game, p = this.pos, f = this.facing, s = Math.sin(f), c = Math.cos(f), v = this.vel, k = Math.min(1, this.speed / (Math.hypot(v.x, v.z) || 1)), o = this.pose; b.group.position.copy(p); // against a wall the legs slow down with him
    this.lean = damp(this.lean, clamp(-this.spin * this.speed * 0.006, -0.09, 0.09), 8, dt); this.tilt = damp(this.tilt, clamp(this.slope, -0.8, 0.8) * 0.1 - this.sliding * 0.22, 6, dt); b.group.rotation.set(this.tilt, f + Math.PI, this.lean, 'YXZ');
    o.ready = g.combat.ready; o.crouch = this.crouch > 0.5 || this.sliding > 0.5; o.limp = smooth(45, 15, g.vitals.health); b.move((v.x * -s + v.z * -c) * k, (v.x * c - v.z * s) * k, o);
    const e = g.combat.target, i = g.interact.target, q = this.gaze; let look = 0.7; if (e) q.copy(e.pos).setY(e.pos.y + 1.6); else if (i?.pos) q.copy(i.pos); else { const d = angDiff(f, this.yaw), t = Math.cos(this.pitch); look *= smooth(2.2, 1.5, Math.abs(d)); q.set(this.eye.x - Math.sin(this.yaw) * t * 8, this.eye.y + Math.sin(this.pitch) * 8, this.eye.z - Math.cos(this.yaw) * t * 8); }
    b.look(look > 0.02 && g.mode !== 'dead' ? q : null, look); this.breathe(dt); b.lod?.(b.group.position.distanceTo(g.cam.position)); b.update(dt);
  }
  breathe(dt) { // steam from his mouth, quicker when he has been running
    const g = this.game; if ((this.steam -= dt) > 0 || g.mode === 'dead') return; this.steam = lerp(1.3, 3.8, g.vitals.stamina / 100) * (0.9 + Math.random() * 0.2); if (!this.room) g.fires.burst(this.gaze.copy(this.eye).addScaledVector(this.forward, 0.3).setY(this.eye.y - 0.08), 'breath');
  }
  fallDown() { const a = this.from ? angDiff(this.facing, Math.atan2(-(this.from.x - this.pos.x), -(this.from.z - this.pos.z))) : 0; this.vel.set(0, 0, 0); this.running = this.moving = false; this.speed = 0; this.body.play(Math.abs(a) < 1.6 ? 'die_back' : 'die_front', { hold: true }); }

  // When the camera is pushed right up to him he dissolves into grain instead of filling the picture. Prepared once, before the first frame is drawn.
  fadeable(group) {
    const done = new Set(); group.traverse((m) => {
      for (const q of m.isMesh ? [m.material].flat() : []) {
        if (done.has(q)) continue; done.add(q); const build = q.onBeforeCompile, key = q.customProgramCacheKey, uFade = this.fade; m.userData.fades = true;
        q.onBeforeCompile = (s, r) => { build.call(q, s, r); s.uniforms.uFade = uFade; s.fragmentShader = 'uniform vec2 uFade;\n' + s.fragmentShader.replace('void main() {', 'void main() {\n if (uFade.x < .99 && fract(sin(dot(floor(gl_FragCoord.xy) + uFade.y * 61., vec2(12.9898, 78.233))) * 43758.5453) > uFade.x) discard;\n'); }; q.customProgramCacheKey = () => key.call(q) + '|fade'; q.needsUpdate = true;
      }
    }); group.traverse((m) => { if (m.isMesh && done.has([m.material].flat()[0])) m.userData.fades = true; });
  }
  // what he carries cannot dissolve, so it goes out of the picture with him
  hide(on) { if (on === this.hidden || !this.body) return; this.hidden = on; this.body.group.traverse((m) => { if (!m.isMesh || m.userData.fades) return; if (on) { m.userData.was = m.visible; m.visible = false; } else if (m.userData.was !== undefined) { m.visible = m.userData.was; delete m.userData.was; } }); }
}
