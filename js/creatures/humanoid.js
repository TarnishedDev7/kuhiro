// How a body moves: mixes the recorded moves, keeps the feet where they stepped, turns head and weapon to where he looks.
// All of it is done on flat lists of numbers that every body shares; only the end result is kept and written to the bones.
import { Quaternion } from 'three';
import { PARENT, N, SIZE, sample, grounded, even, mirror } from './moves.js';

const T = new Float64Array(SIZE), U = new Float64Array(SIZE); // the pose that is being made, and one to lay over it
const W = new Float64Array(N * 4), P = new Float64Array(N * 3), E = new Float64Array(4), F = new Float64Array(4), clips = [], share = new Float64Array(8);
const HIPS = 3, SPINE = 7, CHEST = 2, NECK = 3, HEAD = 4, CLAV = [5, 9], LEG = 13; // the first two are places in a pose, the others numbers of bones
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }, damp = (rate, dt) => 1 - Math.exp(-rate * dt), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- turns, as four numbers somewhere in a list
const mul = (a, i, b, j, o, k) => { const x = a[i], y = a[i + 1], z = a[i + 2], w = a[i + 3], X = b[j], Y = b[j + 1], Z = b[j + 2], V = b[j + 3]; o[k] = x * V + w * X + y * Z - z * Y; o[k + 1] = y * V + w * Y + z * X - x * Z; o[k + 2] = z * V + w * Z + x * Y - y * X; o[k + 3] = w * V - x * X - y * Y - z * Z; };
const rel = (a, i, b, j, o, k) => { const x = -a[i], y = -a[i + 1], z = -a[i + 2], w = a[i + 3], X = b[j], Y = b[j + 1], Z = b[j + 2], V = b[j + 3]; o[k] = x * V + w * X + y * Z - z * Y; o[k + 1] = y * V + w * Y + z * X - x * Z; o[k + 2] = z * V + w * Z + x * Y - y * X; o[k + 3] = w * V - x * X - y * Y - z * Z; }; // from a to b
const mix = (a, i, b, j, k, o, q) => { const s = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3] < 0 ? -k : k, r = 1 - k, x = a[i] * r + b[j] * s, y = a[i + 1] * r + b[j + 1] * s, z = a[i + 2] * r + b[j + 2] * s, w = a[i + 3] * r + b[j + 3] * s, l = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1); o[q] = x * l; o[q + 1] = y * l; o[q + 2] = z * l; o[q + 3] = w * l; };
const about = (x, y, z, angle, o, k = 0) => { const s = Math.sin(angle / 2); o[k] = x * s; o[k + 1] = y * s; o[k + 2] = z * s; o[k + 3] = Math.cos(angle / 2); };

// Lays U over T: `up` for the body above the hips, `low` for hips and legs. The back keeps the direction it has in U, whatever the hips do below it.
function lay(up, low) {
  if (up > 0.999 && low > 0.999) { T.set(U); return; }
  for (let i = 0; i < 3; i++) T[i] += (U[i] - T[i]) * low; mix(T, HIPS, U, HIPS, low, T, HIPS); mul(U, HIPS, U, SPINE, F, 0); rel(T, HIPS, F, 0, F, 0); mix(T, SPINE, F, 0, up, T, SPINE);
  for (let q = SPINE + 4; q < 3 + LEG * 4; q += 4) mix(T, q, U, q, up, T, q); if (low > 0.001) for (let q = 3 + LEG * 4; q < SIZE; q += 4) mix(T, q, U, q, low, T, q);
}

let count = 0, total = 0, cycle = 0, mean = 0, least = 0; // the ways of walking that are mixed at the moment
const put = (c, w, slow) => { if (!c || w < 0.008) return; clips[count] = c; share[count++] = w; total += w; cycle += w * c.speed * c.secs; mean += w * c.speed; least += w * slow; };

const NONE = new Quaternion(), foot = (leg, bit) => ({ leg, bit, on: false, x: 0, z: 0, yaw: 0, ox: 0, oz: 0, oy: 0, hop: 0, sx: 1e9, sz: 1e9, to: 0, h: NaN, nx: 0, nz: 0, px: 0, pz: 0 });
const ORDINARY = { fade: 0.15, speed: 1, hold: false, upper: false };

export class Humanoid {
  constructor(moves) {
    this.moves = moves; this.shown = new Float32Array(SIZE); this.gap = new Float32Array(SIZE); this.crook = new Float32Array(20); this.feet = [foot(LEG, 1), foot(LEG + 4, 2)]; this.middle = { sx: 1e9, sz: 1e9, to: 0, nx: 0, nz: 0 };
    this.want = { fwd: 0, side: 0, ready: false, crouch: 0, limp: 0, aim: 0, x: 0, y: 0, z: 0, gaze: 0 }; this.way = [1, 0, 0, 0]; this.news = []; this.guard = 'idle'; this.phase = this.clock = 0; this.still();
  }
  still() { this.act = this.extra = null; this.crouch = this.limp = this.ready = this.stride = this.veer = this.lie = this.lift = this.spin = this.aimed = this.lookY = this.lookX = this.jaw = 0; this.x = NaN; this.ik = 1; this.jolt = 0; this.gapT = this.gapLen = 1; this.bits = 3; this.front = false; this.fingers = [0.25, 0.25]; }
  // A skeleton to move and the habits of its owner
  dress(rig, K, seed) {
    const M = this.moves, find = (n) => M.find(n, K.moves), r = (i) => { const x = Math.sin(seed * 12.99 + i * 78.23 + 1.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
    this.rig = rig; this.K = K; this.legs = rig.leg * rig.scale; this.idle = find(K.idle); this.gaits = K.gaits.map(find).filter(Boolean); this.low = find('crouch'); this.sneak = find('crouch_walk'); this.lame = find('limp'); this.back = find('back'); this.left = find('strafe'); this.right = find('strafe_r');
    this.guards = { idle: find('ready_idle'), bow: find('ready_bow'), xbow: find('ready_xbow') }; this.clock = Math.abs(r(9)) * 6; this.phase = Math.abs(r(8)); this.odd = r(7) > 0;
    const b = K.bent, c = this.crook; [[0.05 + r(1) * 0.05, r(2) * 0.12, r(3) * 0.13], [0, r(4) * 0.12, -r(3) * 0.06], [0.08, r(5) * 0.24, r(6) * 0.24], [0, 0, 0.1 * r(10)], [0, 0, 0.12 * r(11)]].forEach(([x, y, z], i) => { const l = Math.hypot(x, y, z) || 1; about(x / l, y / l, z / l, l * b, c, i * 4); }); this.bent = b > 0;
  }

  play(name, o = ORDINARY) {
    const { fade = 0.15, speed = 1, hold = false, upper = false } = o, front = /^(fall|die)_/.test(name) ? /front/.test(name) : this.front, walk = name === 'ready_walk';
    const clip = this.moves.find(walk ? 'ready_idle' : name === 'get_up' && front ? 'get_up_front' : name, this.K.moves); if (!clip) return 0; const rate = speed * this.K.pace;
    // a flinch lies on top of everything else. It breaks off a blow, but not what he was told to go on doing
    if (clip.add) { this.extra = { name, clip, t: 0, rate }; if (!upper && this.act && !this.act.hold && !this.act.clip.lie) this.stop(0.14); return clip.secs / rate; }
    this.front = front; this.act = { name, clip, t: -1e-4, rate, hold, upper: upper || walk, over: false, low: 1 }; this.jolt = Math.max(0, fade); return clip.secs / rate;
  }
  stop(fade = 0.2) { if (fade <= 0) { this.act = this.extra = null; this.jolt = this.lie = 0; } else if (this.act) { this.jolt = Math.max(fade, this.lie > 0.5 ? 0.4 : this.act.clip.out || 0); this.act = null; } }
  tell(type, name, side = 0) { this.news.push({ type, name, side: this.flip ? -side : side }); }

  // m: where the body is in the world. ground(x, z, y, out) gives height and slope, null leaves the feet as they were recorded.
  update(dt, m, ground) {
    this.flip = this.bent && this.odd && !this.rig.full; this.moved(dt, m); this.clock += dt * this.K.pace; T.fill(0);
    this.go(dt); this.wary(dt); this.doing(dt); if (this.flip) { mirror(T); this.bits = ((this.bits & 1) << 1) | (this.bits >> 1); } this.ease(dt); this.flinch(dt);
    if (this.bent) for (let i = 0; i < 5; i++) { const q = 3 + (i < 2 ? i + 1 : i === 2 ? NECK : CLAV[i - 3]) * 4; mul(T, q, this.crook, i * 4, T, q); }
    this.chain(0, N); this.turn(dt, m); this.stand(dt, m, ground); this.write(dt, m, ground);
  }
  // What happened to him since the last time: a jump in height is a step up or down, his body follows it softly
  moved(dt, m) {
    const x = m[12], y = m[13], z = m[14], yaw = Math.atan2(m[8], m[10]), far = Math.hypot(x - this.x, z - this.z), up = y - this.y;
    if (far < 1.5 && Math.abs(up) < 1.2) { if (dt > 0) this.spin += (wrap(yaw - this.yaw) / dt - this.spin) * damp(10, dt); const may = far * 1.2 + 0.03; if (Math.abs(up) > may) this.lift = clamp(this.lift - up + Math.sign(up) * may, -0.5, 0.5); }
    else { this.lift = this.spin = 0; this.middle.sx = 1e9; for (const f of this.feet) { f.on = false; f.ox = f.oz = f.oy = f.hop = 0; f.sx = 1e9; f.h = NaN; } }
    this.x = x; this.y = y; this.z = z; this.yaw = yaw;
  }

  // ---------------------------------------------------------------- standing, walking, running: all on one beat, the left foot comes down at 0
  go(dt) {
    const { K, want, way: d, gaits: G } = this, u = want.fwd / this.legs, s = want.side / this.legs, v = Math.hypot(u, s), all = Math.abs(u) + Math.abs(s), soft = damp(11, dt);
    this.crouch += (want.crouch - this.crouch) * damp(7, dt); this.limp += (want.limp - this.limp) * damp(4, dt); const low = this.crouch < 0.005 ? 0 : this.crouch, up = 1 - low; let veer = 0, sense = 1;
    if (v > 0.06) {
      d[0] += (Math.max(0, u) / all - d[0]) * soft; d[1] += (Math.max(0, -u) / all - d[1]) * soft; d[2] += (Math.max(0, -s) / all - d[2]) * soft; d[3] += (Math.max(0, s) / all - d[3]) * soft;
      const turns = K.side ? low : 1; if (turns) { veer = Math.atan2(s, u); if (Math.abs(veer) > 1.75) { veer -= Math.sign(veer) * Math.PI; if (turns > 0.5) sense = -1; } veer *= turns; }
    }
    this.veer += (veer - this.veer) * soft; count = total = cycle = mean = least = 0; const f = K.side ? d[0] : 1; let i = 0; while (i < G.length - 2 && v > G[i + 1].speed) i++;
    const a = G[i], b = G[i + 1], k = b ? clamp((v - a.speed) / (b.speed - a.speed), 0, 1) : 0, lame = this.limp * (1 - smooth(1.8, 2.8, v));
    put(a, up * f * (1 - k) * (1 - lame), G[0].speed); put(b, up * f * k * (1 - lame), G[0].speed); put(this.lame, up * f * lame, this.lame.speed * 0.5); put(this.sneak, low, this.sneak.speed);
    if (K.side) { put(this.back, up * d[1], this.back.speed); put(this.left, up * d[2], this.left.speed); put(this.right, up * d[3], this.right.speed); }
    cycle /= total; mean /= total; least /= total;
    // slower than the slowest walk: shorter steps. Faster than the fastest: longer ones. The beat makes up for the rest, so that the feet keep pace with the ground
    const far = v < least ? Math.sqrt(v / least) : 1 + clamp((v / mean - 1) * 0.5, 0, 0.22); this.stride += (far - this.stride) * damp(13, dt); const st = this.stride < 0.01 ? 0 : this.stride, was = this.phase; this.phase += Math.min(2.4, v / (cycle * clamp(st, 0.25, 1.3))) * sense * dt;
    let main = 0; for (let j = 0; j < count; j++) { if (share[j] > share[main]) main = j; if (st) sample(clips[j], this.phase * clips[j].secs, share[j] / total * st, T); }
    if (st !== 1) { if (up > 0.008) sample(this.idle, this.clock, (1 - st) * up, T); if (low) sample(this.low, this.clock, (1 - st) * low, T); } even(T);
    const c = clips[main]; this.bits = st < 0.2 ? 3 : grounded(c, this.phase * c.secs); if (st > 0.22 && !(this.act?.low > 0.5)) for (let j = 0; j < c.phase.length; j++) if (Math.floor(was - c.phase[j][0]) !== Math.floor(this.phase - c.phase[j][0])) this.tell('step', '', c.phase[j][1]);
    if (Math.abs(this.veer) > 0.02) { mul(T, HIPS, T, SPINE, F, 0); about(0, 1, 0, -this.veer * 0.25, E); mul(E, 0, F, 0, F, 0); about(0, 1, 0, -this.veer, E); mul(E, 0, T, HIPS, T, HIPS); rel(T, HIPS, F, 0, T, SPINE); }
  }
  // Weapon up, on guard
  wary(dt) {
    this.ready += ((this.want.ready ? 1 : 0) - this.ready) * damp(9, dt); const r = this.ready * (1 - smooth(2.4, 3.8, Math.hypot(this.want.fwd, this.want.side))); if (r < 0.01) return;
    U.fill(0); sample(this.guards[this.guard], this.clock, 1, U); even(U); lay(r * 0.9, r * (1 - Math.min(1, this.stride * 1.6)));
  }
  // ---------------------------------------------------------------- one thing after another
  cues(a, from, to) { const c = a.clip; if (c.hit) for (const h of c.hit) if (h > from && h <= to) this.tell('hit', a.name); if (c.steps && a.low > 0.5) for (const [h, side] of c.steps) if (h > from && h <= to) this.tell('step', a.name, side); }
  doing(dt) {
    const a = this.act; let lie = 0; if (a) {
      const c = a.clip, v = Math.hypot(this.want.fwd, this.want.side), rate = a.rate * (c.speed && v > 0.05 ? clamp(v / this.legs / c.speed, 0.4, 2.5) : 1), from = a.t; let t = from + dt * rate; this.cues(a, from, t);
      if (c.loop || (c.ring && a.hold)) { const [r0, r1] = c.loop ? [0, c.secs] : c.ring; if (t >= r1) { if (a.hold) { t = r0 + ((t - r0) % (r1 - r0)); this.cues(a, r0 - 1e-6, t); } else return this.done(a); } }
      else if (t >= c.secs) { if (!a.hold) return this.done(a); t = c.secs; if (!a.over) { a.over = true; this.tell('end', a.name); } }
      a.t = t; a.low = c.whole || c.lie ? 1 : a.upper ? 1 - smooth(0.15, 0.6, v) : 1 - smooth(0.7, 1.6, v); U.fill(0); sample(c, t, 1, U); even(U); lay(1, a.low); if (a.low > 0.5) this.bits = grounded(c, t); if (c.lie) lie = clamp((t - c.lie[0]) / (c.lie[1] - c.lie[0]), 0, 1);
    }
    this.lie += (lie - this.lie) * damp(14, dt); if (this.lie < 0.002) this.lie = 0;
  }
  done(a) { this.act = null; this.jolt = Math.max(0.22, a.clip.out || 0); this.tell('end', a.name); }
  // From one thing to the next: what is left of the old pose is a difference that fades away
  ease(dt) {
    const { shown, gap } = this; if (this.jolt > 0) { for (let i = 0; i < 3; i++) gap[i] = shown[i] - T[i]; for (let q = 3; q < SIZE; q += 4) { rel(T, q, shown, q, F, 0); const s = F[3] < 0 ? -1 : 1; for (let i = 0; i < 4; i++) gap[q + i] = F[i] * s; } this.gapT = 0; this.gapLen = this.jolt; } else if (this.jolt === 0) this.gapT = this.gapLen;
    this.jolt = -1; if (this.gapT < this.gapLen) { this.gapT += dt; const k = 1 - smooth(0, 1, this.gapT / this.gapLen); if (k > 0) { for (let i = 0; i < 3; i++) T[i] += gap[i] * k; for (let q = 3; q < SIZE; q += 4) { for (let i = 0; i < 3; i++) F[i] = gap[q + i] * k; F[3] = 1 - k + gap[q + 3] * k; mul(T, q, F, 0, T, q); } even(T); } }
    shown.set(T);
  }
  flinch(dt) {
    const x = this.extra; if (!x) return; x.t += dt * x.rate; if (x.t >= x.clip.secs) { this.extra = null; this.tell('end', x.name); return; }
    U.fill(0); sample(x.clip, x.t, 1, U); even(U); const k = 1 - this.lie * 0.5; for (let i = 0; i < 3; i++) T[i] += U[i] * k; for (let q = 3; q < SIZE; q += 4) { for (let i = 0; i < 3; i++) F[i] = U[q + i] * k; F[3] = 1 - k + U[q + 3] * k; mul(T, q, F, 0, T, q); } even(T);
  }

  // ---------------------------------------------------------------- where every bone is, in the body's own space
  chain(from, to) {
    const { off, leg } = this.rig; for (let b = from; b < to; b++) {
      const p = PARENT[b], i = b * 3; if (p < 0) { for (let k = 0; k < 4; k++) W[k] = T[HIPS + k]; for (let k = 0; k < 3; k++) P[k] = off[k] + T[k] * leg; continue; }
      const w = p * 4, j = p * 3, x = off[i], y = off[i + 1], z = off[i + 2], X = W[w], Y = W[w + 1], Z = W[w + 2], V = W[w + 3], a = 2 * (Y * z - Z * y), c = 2 * (Z * x - X * z), d = 2 * (X * y - Y * x);
      P[i] = P[j] + x + V * a + Y * d - Z * c; P[i + 1] = P[j + 1] + y + V * c + Z * a - X * d; P[i + 2] = P[j + 2] + z + V * d + X * c - Y * a; mul(W, w, T, 3 + b * 4, W, b * 4);
    }
  }
  bend(b) { const w = b * 4, p = PARENT[b] * 4; this.chain(b, b + 1); mul(E, 0, W, w, W, w); rel(W, p, W, w, T, 3 + w); } // turns a bone by E, seen from outside
  // Weapon up and down with the eyes, the head to what he looks at
  turn(dt, m) {
    const { want } = this, a = this.act, s = this.rig.scale; this.aimed += (want.aim - this.aimed) * damp(16, dt); let y = 0, x = 0;
    if (want.gaze > 0.01 && this.lie < 0.3 && !a?.clip.lie) {
      const h = HEAD * 3, hx = P[h] * s, hy = P[h + 1] * s + this.lift, hz = P[h + 2] * s, dx = want.x - m[12], dy = want.y - m[13], dz = want.z - m[14], gx = dx * m[0] + dy * m[1] + dz * m[2] - hx, gy = dx * m[4] + dy * m[5] + dz * m[6] - hy, gz = dx * m[8] + dy * m[9] + dz * m[10] - hz;
      const q = HEAD * 4, c = CHEST * 4, fx = 2 * (W[q] * W[q + 2] + W[q + 3] * W[q + 1]), fy = 2 * (W[q + 1] * W[q + 2] - W[q + 3] * W[q]), fz = 1 - 2 * (W[q] * W[q] + W[q + 1] * W[q + 1]), body = Math.atan2(2 * (W[c] * W[c + 2] + W[c + 3] * W[c + 1]), 1 - 2 * (W[c] * W[c] + W[c + 1] * W[c + 1]));
      const off = wrap(Math.atan2(gx, gz) - body); if (Math.abs(off) < 2.3) { const k = want.gaze * (!a || a.upper ? 1 : a.clip.whole ? 0.3 : 0.6); y = wrap(body + clamp(off, -1.2, 1.2) - Math.atan2(fx, fz)) * k; x = (clamp(Math.atan2(gy, Math.hypot(gx, gz)), -0.6, 0.6) - Math.asin(clamp(fy, -1, 1))) * k; }
    }
    this.lookY += (clamp(y, -1.4, 1.4) - this.lookY) * damp(7, dt); this.lookX += (clamp(x, -0.9, 0.9) - this.lookX) * damp(7, dt); const aim = Math.abs(this.aimed) > 0.004, look = Math.abs(this.lookY) + Math.abs(this.lookX) > 0.004; if (!aim && !look) return;
    if (aim) { about(1, 0, 0, -this.aimed * 0.35, E); this.bend(1); about(1, 0, 0, -this.aimed * 0.65, E); this.bend(CHEST); } else this.chain(1, CHEST + 1);
    if (look) for (let b = NECK; b <= HEAD; b++) { const k = b === NECK ? 0.4 : 0.6, c = CHEST * 4, yaw = Math.atan2(2 * (W[c] * W[c + 2] + W[c + 3] * W[c + 1]), 1 - 2 * (W[c] * W[c] + W[c + 1] * W[c + 1])); about(Math.cos(yaw), 0, -Math.sin(yaw), -this.lookX * k, E); about(0, 1, 0, this.lookY * k, F); mul(F, 0, E, 0, E, 0); this.bend(b); }
  }

  // ---------------------------------------------------------------- feet
  stand(dt, m, ground) {
    const { rig, middle: c, legs } = this, s = rig.scale, y0 = m[13]; let lift = 0; if (ground && (Math.abs(m[12] - c.sx) + Math.abs(m[14] - c.sz) > 0.04)) { c.sx = m[12]; c.sz = m[14]; ground(c.sx, c.sz, y0, c); }
    const on = ground && y0 - c.to < 0.3 ? 1 - smooth(0, 0.5, this.lie) : 0; this.ik += (on - this.ik) * damp(on ? 9 : 16, dt); if (!ground) this.ik = 0;
    if (this.ik > 0.02) { let down = 1e9; for (const f of this.feet) down = Math.min(down, Number.isNaN(f.h) ? 0 : (f.h - y0) * (this.bits & f.bit ? 1 : 0.35)); lift = clamp(down, -0.42 * legs, 0.3 * legs) * this.ik; } // the lower foot decides
    if (this.lie > 0) { const w = CHEST * 4, up = 2 * (W[w + 1] * W[w + 2] - W[w + 3] * W[w]); lift += this.lie * s * (rig.belly + (rig.spine - rig.belly) * (up * 0.5 + 0.5)); } // thick bodies lie higher
    this.lift += (lift - this.lift) * damp(12, dt); if (this.ik > 0.02) for (const f of this.feet) this.step(f, dt, m, ground, y0, s);
  }
  step(f, dt, m, ground, y0, s) {
    const i = (f.leg + 2) * 3, { rig, legs } = this, ay = P[i + 1] * s, ax = P[i + 3] * s, az = P[i + 5] * s, h = ay + this.lift, wx = m[0] * ax + m[4] * h + m[8] * az + m[12], wz = m[2] * ax + m[6] * h + m[10] * az + m[14]; let up = 0; // the ball of the foot is what stays, the heel may lift
    if (f.hop > 0) { // a small step to where the foot belongs
      f.hop = Math.min(1, f.hop + dt / 0.26); const k = 1 - smooth(0, 1, f.hop); f.ox = f.x * k; f.oz = f.z * k; f.oy = f.yaw * k; up = Math.sin(Math.PI * f.hop) * 0.055 * legs; if (f.hop >= 1) { f.hop = 0; f.on = false; }
    } else if (this.bits & f.bit) { // it stands: the ground keeps it
      if (!f.on) { f.on = true; f.x = wx + f.ox; f.z = wz + f.oz; f.yaw = this.yaw + f.oy; } f.ox = f.x - wx; f.oz = f.z - wz; f.oy = wrap(f.yaw - this.yaw);
      const far = Math.hypot(f.ox, f.oz), most = 0.24 * legs; if (far > most) { f.ox *= most / far; f.oz *= most / far; f.x = wx + f.ox; f.z = wz + f.oz; } if (Math.abs(f.oy) > 0.6) { f.oy = Math.sign(f.oy) * 0.6; f.yaw = this.yaw + f.oy; }
      if (this.stride < 0.2 && (far > 0.09 * legs || Math.abs(f.oy) > 0.42) && !this.feet[f.bit & 1].hop) { f.hop = 1e-6; f.x = f.ox; f.z = f.oz; f.yaw = f.oy; }
    } else { f.on = false; const k = Math.exp(-12 * dt); f.ox *= k; f.oz *= k; f.oy *= k; }
    const x = wx + f.ox, z = wz + f.oz; if (Math.abs(x - f.sx) + Math.abs(z - f.sz) > 0.03 || Math.abs(y0 - f.to) > 0.4) { f.sx = x; f.sz = z; ground(x, z, y0, f); }
    if (Number.isNaN(f.h)) { f.h = f.to; f.px = f.nx; f.pz = f.nz; } f.h += (f.to - f.h) * damp(f.to > f.h ? 24 : 16, dt); const q = damp(12, dt); f.px += (f.nx - f.px) * q; f.pz += (f.nz - f.pz) * q;
    const bx = (P[i] - P[i + 3]) * s, bz = (P[i + 2] - P[i + 5]) * s, cos = Math.cos(f.oy), sin = Math.sin(f.oy), hx = bx * cos + bz * sin, hz = bz * cos - bx * sin, dx = x - m[12] + m[0] * hx + m[8] * hz, dy = f.h + ay + up - y0, dz = z - m[14] + m[2] * hx + m[10] * hz, k = this.ik, tx = (dx * m[0] + dy * m[1] + dz * m[2]) / s, ty = (dx * m[4] + dy * m[5] + dz * m[6] - this.lift) / s, tz = (dx * m[8] + dy * m[9] + dz * m[10]) / s;
    // a foot that is down lies along the slope: up x normal is the axis, as long as its sine
    const flat = k * clamp(1.4 - (P[i + 1] - rig.sole) / (0.1 * rig.leg), 0, 1), ex = (f.pz * m[0] - f.px * m[2]) * flat, ez = (f.pz * m[8] - f.px * m[10]) * flat, l = Math.hypot(ex, ez); if (l > 1e-3) about(ex / l, 0, ez / l, Math.atan(l), E); else about(0, 1, 0, 0, E); about(0, 1, 0, f.oy * k, F); mul(E, 0, F, 0, F, 0);
    this.reach(f.leg, P[i] + (tx - P[i]) * k, P[i + 1] + (ty - P[i + 1]) * k, P[i + 2] + (tz - P[i + 2]) * k);
  }
  // Two bones and the angle between them: the leg stays in the plane it was bent in. F turns the foot
  reach(leg, tx, ty, tz) {
    const h = leg * 3, w = leg * 4, { thigh: a, shin: b } = this.rig, hx = P[h], hy = P[h + 1], hz = P[h + 2], ux = P[h + 3] - hx, uy = P[h + 4] - hy, uz = P[h + 5] - hz, vx = P[h + 6] - P[h + 3], vy = P[h + 7] - P[h + 4], vz = P[h + 8] - P[h + 5], dx = tx - hx, dy = ty - hy, dz = tz - hz, len = clamp(Math.hypot(dx, dy, dz), 0.3 * (a + b), 0.998 * (a + b));
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const bent = Math.atan2(Math.hypot(nx, ny, nz), ux * vx + uy * vy + uz * vz), e = 0.03 * a * b; nx += e * (1 - 2 * (W[w + 1] ** 2 + W[w + 2] ** 2)); ny += e * 2 * (W[w] * W[w + 1] + W[w + 3] * W[w + 2]); nz += e * 2 * (W[w] * W[w + 2] - W[w + 3] * W[w + 1]);
    const n = Math.hypot(nx, ny, nz) || 1; about(nx / n, ny / n, nz / n, Math.acos(clamp((len * len - a * a - b * b) / (2 * a * b), -1, 1)) - bent, E); mul(E, 0, W, w + 4, W, w + 4);
    const p = 2 * (E[1] * vz - E[2] * vy), q = 2 * (E[2] * vx - E[0] * vz), r = 2 * (E[0] * vy - E[1] * vx), x = ux + vx + E[3] * p + E[1] * r - E[2] * q, y = uy + vy + E[3] * q + E[2] * p - E[0] * r, z = uz + vz + E[3] * r + E[0] * q - E[1] * p; // where the ankle is now, seen from the hip
    E[0] = y * dz - z * dy; E[1] = z * dx - x * dz; E[2] = x * dy - y * dx; E[3] = Math.hypot(x, y, z) * Math.hypot(dx, dy, dz) + x * dx + y * dy + z * dz; const g = 1 / (Math.hypot(E[0], E[1], E[2], E[3]) || 1); for (let i = 0; i < 4; i++) E[i] *= g;
    mul(E, 0, W, w, W, w); mul(E, 0, W, w + 4, W, w + 4); mul(F, 0, W, w + 8, W, w + 8); rel(W, 0, W, w, T, 3 + w); rel(W, w, W, w + 4, T, 7 + w); rel(W, w + 4, W, w + 8, T, 11 + w);
  }

  write(dt, m) {
    const { rig, K } = this, B = rig.list; for (let b = 0, q = 3; b < N; b++, q += 4) B[b].quaternion.set(T[q], T[q + 1], T[q + 2], T[q + 3]); B[0].position.set(P[0], P[1], P[2]); rig.root.position.y = this.lift;
    const curve = this.act?.clip.jaw; let open = this.bent ? 0.1 + 0.05 * Math.sin(this.clock * 1.7) : 0; if (curve) { const t = this.act.t; let i = 1; while (i < curve.length - 1 && t > curve[i][0]) i++; const [a, x] = curve[i - 1], [b, y] = curve[i]; open += x + (y - x) * clamp((t - a) / (b - a || 1), 0, 1); }
    this.jaw += (open - this.jaw) * damp(20, dt); rig.jaw.quaternion.set(Math.sin(this.jaw / 2), 0, 0, Math.cos(this.jaw / 2)); const k = damp(10, dt);
    for (let i = 0; i < 2; i++) { const g = (this.fingers[i] += ((rig.full & (i + 1) ? 1.15 : K.claws) - this.fingers[i]) * k) / 2; rig.fingers[i].quaternion.set(0, 0, i ? Math.sin(g) : -Math.sin(g), Math.cos(g)); }
    // on a slope a body that lies is turned with it, unless whoever owns it has done that already
    const c = this.middle; if (this.lie > 0 && this.ik < 0.5 && c.sx < 1e8) { const l = 1 / Math.hypot(c.nx, 1, c.nz), nx = c.nx * l, ny = l, nz = c.nz * l, x = nx * m[0] + ny * m[1] + nz * m[2], y = nx * m[4] + ny * m[5] + nz * m[6], z = nx * m[8] + ny * m[9] + nz * m[10], e = 1 / Math.hypot(z, x, 1 + y); rig.root.quaternion.set(z * e, 0, -x * e, (1 + y) * e); if (this.lie < 1) rig.root.quaternion.slerp(NONE, 1 - this.lie); } else if (rig.root.quaternion.w !== 1) rig.root.quaternion.copy(NONE);
  }
}
