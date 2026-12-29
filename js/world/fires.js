// Everything warm, and everything that flies about in the air. Fires give light, heat and courage; particles do the rest.
// All light in the game that is not the sky, the lantern excepted, comes from four lamps made here once.
import * as THREE from 'three';
import { Flames, MOST } from './flames.js';
import { Particles, BITS } from './particles.js';
import { clamp, lerp, smooth, damp, vnoise, pick, TAU } from '../core/util.js';

const LAMPS = 4;
const GLOW = { fire: new THREE.Color(1, 0.47, 0.17), torch: new THREE.Color(1, 0.44, 0.145), lamp: new THREE.Color(1, 0.57, 0.24) };
// power: candela. up: height of the light over the fire. warm, brave: metres within which it heals the cold and keeps yetis off
const KINDS = {
  camp: { power: 8.5, dist: 15, up: 0.62, warm: 5, heat: 1, brave: 5.5, smoke: 1.5, embers: 2.2, fuel: 240, tall: 0.75, color: GLOW.fire },
  hearth: { power: 6, dist: 9, up: 0.42, warm: 5.5, heat: 1, brave: 4, smoke: 0.8, embers: 1.1, fuel: 240, tall: 0.5, color: GLOW.fire },
  barrel: { power: 8.5, dist: 15, up: 1.2, warm: 4.5, heat: 1, brave: 5.5, smoke: 1.5, embers: 2.6, fuel: Infinity, tall: 1.1, color: GLOW.fire },
  torch: { power: 5, dist: 11, up: 0.55, warm: 1.8, heat: 0.4, brave: 3, smoke: 0.7, embers: 0.7, fuel: Infinity, tall: 0.45, color: GLOW.torch },
  lamp: { power: 0.75, dist: 6, up: 0.3, warm: 0.8, heat: 0.1, brave: 0.5, smoke: 0, embers: 0, fuel: Infinity, tall: 0.1, color: GLOW.lamp },
};
KINDS.stove = KINDS.hearth;
const SAME = { hearth: 'hearth', stove: 'hearth', fireplace: 'hearth', camp: 'camp', campfire: 'camp', fire: 'camp', torch: 'torch', lamp: 'lamp', lamps: 'lamp', butter: 'lamp', barrel: 'barrel', drum: 'barrel' };
const LOW = 30; // seconds before the end in which a fire sinks to embers
const NO = { x: 0, y: 0, z: 0 };

// uneven light of a flame, around 1. calm: 0 a gust in every moment .. 1 a lamp behind glass
export function flicker(t, seed, calm = 0) {
  const dip = smooth(0.35, 0.85, vnoise(t * 0.6 + seed, 5.5)) * 0.22; return 1 + (vnoise(t * 1.7 + seed, 3.3) * 0.13 + vnoise(t * 5.3 + seed, 9.1) * 0.10 + vnoise(t * 12 + seed, 17.7) * 0.06 - dip) * (1 - calm);
}

export class Fires {
  constructor(game) {
    this.game = game; this.list = []; this.wishes = []; this.pipes = []; this.time = 0; this.seed = 1; this.dirty = false; this.started = false; this.last = { snow: -9, dust: -9, breath: -9, sparks: -9, blood: -9, splinters: -9, stone: -9 }; this.at = {}; this.steam = new Map(); this.sort = 0;
    this.flames = new Flames(game); this.bits = new Particles(game, game.quality === 'low' ? 480 : 720);
    // The four lamps. They are never added, removed or hidden again: that would make every shader in the game start over.
    this.lamps = Array.from({ length: LAMPS }, () => { const l = new THREE.PointLight(0xffffff, 0, 10, 1.7); l.position.set(0, -500, 0); game.scene.add(l); return { light: l, wish: null, k: 0 }; });
    this.lights = this.lamps.map(({ light }) => ({ pos: light.position, color: light.color, power: 0, dist: 0 })); // what others may read: the lit ones have power above 0
    game.on('work', (e) => { if (e.type === 'stroke' && e.what === 'sharpen') this.whet(e); });
    game.on('hit', (e) => { if (e.what === 'stone' && (e.weapon === 'khukri' || e.weapon === 'axe')) this.burst(e, 'sparks'); });
    game.on('step', (e) => { if (e.surface === 'snow' && e.speed > 3.6) this.burst(e, 'kick'); });
  }
  preload() { return this.flames.preload(); }
  init() { this.started = true; this.build(); }

  // ---------------------------------------------------------------- fires
  // o: pos (where it stands), kind: camp hearth stove barrel torch lamp, a (yaw: a torch looks away from its wall), fuel in seconds, for lamps also n, rows, len, rise.
  // What is added before the game starts burns in every game; what comes later is forgotten when one is loaded.
  add(o) {
    const kind = SAME[o.kind] || 'camp', K = KINDS[kind], p = o.pos, old = this.list.find((f) => f.kind === kind && Math.hypot(f.pos.x - p.x, f.pos.z - p.z) < 0.25 && Math.abs(f.pos.y - p.y) < 0.6); if (old) { old.fuel = Math.max(old.fuel, o.fuel ?? K.fuel); old.lit = true; return old; }
    const f = { ...o, kind, pos: new THREE.Vector3(p.x, p.y, p.z), fuel: o.fuel ?? K.fuel, lit: o.lit !== false, level: o.lit === false ? 0 : this.started ? 0.02 : 1, ember: 0, r: K.warm, heat: 1, seed: (this.seed = (this.seed * 48271) % 2147483647), late: this.started, slot: -1, puff: Math.random(), spit: Math.random() };
    f.first = f.fuel; f.ember = f.level; f.K = K; f.remove = () => this.drop(f); f.wish = this.light({ pos: new THREE.Vector3(), color: K.color, power: 0, dist: K.dist, own: f }); this.list.push(f); this.dirty = true; if (this.started) this.build(); return f;
  }
  drop(f) { const i = this.list.indexOf(f); if (i < 0) return; this.list.splice(i, 1); f.wish.remove(); f.lit = false; f.fuel = 0; this.dirty = true; }
  build() {
    if (!this.dirty || !this.flames.kit) return; this.dirty = false; const V = this.game.village, taken = new Set(this.list.map((f) => f.slot)); let next = 0;
    this.list = this.list.filter((f) => { if (f.slot >= 0) return true; while (taken.has(next)) next++; if (next >= MOST) return false; taken.add(next); f.slot = next; return true; });
    for (const f of this.list) if (!f.pile) {
      const p = f.pos; f.room = V?.roomAt?.(p.x, p.z, p.y + 0.2) || null; if (f.kind === 'hearth' || f.kind === 'camp' || f.kind === 'barrel') { const d = V?.deckAt?.(p.x, p.z, p.y + 0.3), g = d ? d.y : this.game.hf.at(p.x, p.z); if (Math.abs(g - p.y) < 1) p.y = g; } // it burns on the ground, not where the hand reaches
      if (f.kind === 'hearth') p.y += 0.05; this.flames.make(f); const w = f.wish.pos; w.copy(p); w.y += f.K.up; const c = Math.cos(f.a || 0), s = Math.sin(f.a || 0); if (f.a !== undefined && f.kind !== 'camp') { const z = f.kind === 'torch' ? 0.42 : f.kind === 'lamp' ? 0.22 : 0.12; w.x += s * z; w.z += c * z; } f.top = f.spots[0] ? new THREE.Vector3(p.x + f.spots[0][0] * c + f.spots[0][2] * s, p.y + f.spots[0][1], p.z - f.spots[0][0] * s + f.spots[0][2] * c) : p.clone();
    }
    this.flames.rebuild(this.list);
  }
  burning(f) { return f.lit && f.fuel > 0; }

  // ---------------------------------------------------------------- what fire does to the living
  // how warm it is there, 0..1. A burning hearth warms its whole room, but nothing beyond the wall
  heatAt(p) {
    let h = 0, room; for (const f of this.list) { if (f.level < 0.05) continue; const d = Math.hypot(f.pos.x - p.x, f.pos.z - p.z, (f.pos.y - p.y) * 0.7); if (d > f.K.warm * 1.6) continue; if (f.room && room === undefined) room = this.game.village.roomAt?.(p.x, p.z, p.y + 0.2) || null; if (f.room && room !== f.room) continue; h += f.K.heat * f.level * Math.max(1 - smooth(f.K.warm * 0.35, f.K.warm, d), f.room && f.kind === 'hearth' ? 0.55 : 0); } return Math.min(h, 1);
  }
  // how little a yeti likes to come here, 0..1
  fearAt(p) { let h = 0; for (const f of this.list) { if (f.level < 0.05) continue; h = Math.max(h, f.level * (1 - smooth(f.K.brave * 0.5, f.K.brave, Math.hypot(f.pos.x - p.x, f.pos.z - p.z, f.pos.y - p.y)))); } return h; }
  nearest(p, max = Infinity, kind) { let best = null, m = max; for (const f of this.list) { if (f.level < 0.05 || (kind && f.kind !== SAME[kind])) continue; const d = Math.hypot(f.pos.x - p.x, f.pos.z - p.z, f.pos.y - p.y); if (d < m) { m = d; best = f; } } return best; }

  // ---------------------------------------------------------------- light
  // A wish for light: pos may be moved and power changed at any time. The four most important wishes get a lamp.
  light(o) { const w = { flicker: 0, dist: 10, color: GLOW.fire, ...o, worth: 0, seed: Math.random() * 99 }; w.remove = () => { const i = this.wishes.indexOf(w); if (i >= 0) this.wishes.splice(i, 1); }; if (!w.color.isColor) w.color = new THREE.Color(w.color); this.wishes.push(w); return w; }
  shine(dt) {
    const c = this.game.cam.position, L = this.lamps;
    if ((this.sort -= dt) <= 0 || this.fresh) { // who deserves a lamp changes slowly
      this.sort = 0.2; for (const w of this.wishes) { const d = Math.hypot(w.pos.x - c.x, w.pos.y - c.y, w.pos.z - c.z); w.worth = d > 90 ? 0 : w.power / (1 + (d / 7) ** 2) * (L.some((l) => l.wish === w) ? 1.35 : 1); }
      this.wishes.sort((a, b) => b.worth - a.worth); for (let i = 0; i < this.wishes.length; i++) this.wishes[i].on = i < LAMPS && this.wishes[i].worth > 0.0005;
    }
    for (const l of L) { const w = l.wish; if (w && (!w.on || !this.wishes.includes(w))) { l.k = this.fresh ? 0 : l.k - dt * 2.5; if (l.k <= 0) { l.k = 0; l.wish = null; } } else if (w) l.k = this.fresh ? 1 : Math.min(1, l.k + dt * 1.6); }
    for (let i = 0; i < this.wishes.length && i < LAMPS; i++) { const w = this.wishes[i]; if (!w.on || L.some((l) => l.wish === w)) continue; const l = L.find((q) => !q.wish); if (l) { l.wish = w; l.k = this.fresh ? 1 : 0; l.light.color.copy(w.color); l.light.distance = w.dist; } }
    L.forEach((l, i) => {
      const w = l.wish, out = this.lights[i]; if (!w) { l.light.intensity = out.power = 0; return; }
      const j = w.own ? 0.02 : 0, t = this.time, f = w.own ? 1 : w.flicker ? 1 + (flicker(t, w.seed) - 1) * w.flicker * 2 : 1; l.light.position.set(w.pos.x + vnoise(t * 3.1 + w.seed, 1) * j, w.pos.y + vnoise(t * 3.7 + w.seed, 2) * j * 1.5, w.pos.z + vnoise(t * 2.9 + w.seed, 3) * j); l.light.intensity = out.power = w.power * f * l.k * l.k; out.dist = w.dist;
    }); this.fresh = false;
  }

  // ---------------------------------------------------------------- every frame
  update(dt) {
    this.time += dt; if (this.dirty) this.build(); const c = this.game.cam.position, U = this.flames.level.value, wind = this.game.world.wind, k = wind.k;
    for (const f of this.list) {
      if (f.lit && f.fuel !== Infinity) f.fuel = Math.max(0, f.fuel - dt); const alive = f.lit && f.fuel > 0, want = alive ? 0.35 + 0.65 * smooth(0, LOW, f.fuel) : 0;
      f.level = damp(f.level, want, want > f.level ? 0.9 : 0.6, dt); if (!alive && f.level < 0.01) f.level = 0; f.ember = damp(f.ember, alive ? 1 : 0, alive ? 0.5 : 0.045, dt);
      const s = flicker(this.time, f.seed % 977, f.kind === 'lamp' ? 0.6 : f.room ? 0.35 : 0.15 - k * 0.6); f.heat = f.level; U[f.slot].set(f.level, s, f.ember * (0.85 + 0.15 * s), 0); f.wish.power = f.K.power * f.level * s * (f.kind === 'lamp' ? Math.pow((f.n || 1) * (f.rows || 1), 0.6) : 1);
      const d = Math.hypot(f.pos.x - c.x, f.pos.z - c.z); if (d < 45 && f.level > 0.1 && f.top) this.breathe(f, dt, k);
    }
    for (let i = this.pipes.length - 1; i >= 0; i--) { const p = this.pipes[i]; p.time -= dt; if (p.time <= 0) { this.pipes.splice(i, 1); continue; } p.wait -= dt * p.rate; if (p.wait < 0 && Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < 70) { p.wait += 0.7 + Math.random() * 0.6; this.wisp(p.pos.x, p.pos.y, p.pos.z, p.size, p.life, p.alpha, p.shade, p.rise, 1); } else if (p.wait < 0) p.wait = 0; }
    this.steamOf(dt); this.bits.update(dt, wind); this.shine(dt);
  }
  // smoke and embers of one fire
  breathe(f, dt, wind) {
    const K = f.K, t = f.top, open = f.room ? 0 : 1; f.puff -= dt * K.smoke * lerp(0.5, 1, f.level); f.spit -= dt * K.embers * f.level * (0.6 + wind);
    if (f.puff < 0) { f.puff += 0.6 + Math.random() * 0.8; const q = K.tall * f.level; this.wisp(t.x + (Math.random() - 0.5) * 0.16, t.y + q, t.z + (Math.random() - 0.5) * 0.16, (f.kind === 'torch' ? 0.13 : 0.24) * (0.8 + Math.random() * 0.4), f.room ? 3.2 : 5 + Math.random() * 2.5, f.kind === 'torch' ? 0.17 : 0.2, 0.34, f.room ? 0.42 : 0.62, open); }
    if (f.spit < 0) { f.spit += 0.4 + Math.random() * 1.1; const n = Math.random() < 0.1 ? 5 : 1; for (let i = 0; i < n; i++) this.ember(t.x + (Math.random() - 0.5) * 0.2, t.y + 0.08, t.z + (Math.random() - 0.5) * 0.2, n > 1 ? 1.5 : 1); }
  }
  wisp(x, y, z, size, life, alpha, shade, rise, open) { this.bits.add(pick(BITS.smoke), x, y, z, (Math.random() - 0.5) * 0.12, rise * 1.25, (Math.random() - 0.5) * 0.12, life, 1.5, rise, 0.55 * open + 0.02, -1e4, size, size * (open ? 6 : 3.6) * (0.85 + Math.random() * 0.4), shade, shade * 0.97, shade * 0.94, alpha, 0, 0, open); }
  ember(x, y, z, k) { const r = Math.random(), s = 0.010 + r * r * 0.016; this.bits.add(BITS.ember[0], x, y, z, (Math.random() - 0.5) * 0.9 * k, 0.7 + Math.random() * 1.1 * k, (Math.random() - 0.5) * 0.9 * k, 0.9 + Math.random() * 1.7, 1.1, 0.5 + Math.random() * 0.4, 0.5, -1e4, s, s * 0.4, 1, 0.9, 0.8, 1, 1, 0.35); }

  // A thin column of smoke, over a roof for example. o: rate per second, size, life, alpha, shade, rise, time (seconds it goes on). Asking again at the same place changes nothing.
  smoke(pos, o = {}) {
    const old = this.pipes.find((p) => Math.abs(p.pos.x - pos.x) + Math.abs(p.pos.z - pos.z) + Math.abs(p.pos.y - pos.y) < 0.3); if (old) { Object.assign(old, o, { time: o.time ?? old.time }); return old; }
    const p = { rate: 1.1, size: 0.3, life: 8, alpha: 0.24, shade: 0.42, rise: 0.55, time: Infinity, ...o, pos: { x: pos.x, y: pos.y, z: pos.z }, wait: 0, late: this.started }; p.remove = () => { const i = this.pipes.indexOf(p); if (i >= 0) this.pipes.splice(i, 1); }; this.pipes.push(p); return p;
  }

  // ---------------------------------------------------------------- bursts
  ground(x, z, y) { const h = this.game.hf.at(x, z), d = this.game.village?.deckAt?.(x, z, y + 0.25); return d && d.y > h - 0.05 && d.y < y + 0.6 ? d.y : h; }
  // kind: snow dust breath sparks blood splinters stone. dir: where it flies, if somebody knows
  burst(pos, kind, dir = null) {
    const { x, y, z } = pos, t = this.time, w = this.at[kind]; if (t - this.last[kind] < 0.09 && w && Math.abs(w.x - x) + Math.abs(w.y - y) + Math.abs(w.z - z) < 0.4) return; // two systems telling of the same blow
    this.last[kind] = t; const at = this.at[kind] ||= { x, y, z }; at.x = x; at.y = y; at.z = z; const c = this.game.cam.position; if (Math.hypot(x - c.x, z - c.z) > 45) return;
    const V = this.game.village, open = V?.roomAt?.(x, z, y) ? 0.2 : 1, d = dir && dir.x !== undefined ? dir : NO; this[kind + 'At']?.(x, y, z, d, open, this.ground(x, z, y));
  }
  // solid pieces fall, lie for a moment and are gone
  pieces(n, cells, x, y, z, d, open, g, { speed = 2, up = 2, size = 0.02, drag = 0.5, life = 3, tint = [1, 1, 1], stretch = 0, spread = 1, alpha = 1, grow = 1 }) {
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, q = speed * (0.3 + Math.random()) * spread, vx = Math.cos(a) * q * 0.6 + d.x * speed * (0.5 + Math.random()), vz = Math.sin(a) * q * 0.6 + d.z * speed * (0.5 + Math.random()), vy = up * (0.25 + Math.random()) + d.y * speed * 0.6, fall = -9.8 / drag, s = size * (0.5 + Math.random() * 0.9), k = 0.75 + Math.random() * 0.45; this.bits.add(pick(cells), x + (Math.random() - 0.5) * 0.06, y + (Math.random() - 0.5) * 0.06, z + (Math.random() - 0.5) * 0.06, vx, vy, vz, life * (0.7 + Math.random() * 0.6), drag, fall, 0, g, s, s * grow, tint[0] * k, tint[1] * k, tint[2] * k, alpha, 0, stretch, open, Particles.landing(y, vy, drag, fall, g + s * 0.3)); }
  }
  puff(n, cells, x, y, z, d, open, g, { size = 0.25, grown = 0.9, life = 1.6, alpha = 0.5, tint = [1, 1, 1], speed = 0.7, rise = 0.1, wind = 0.6 }) {
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, q = speed * (0.4 + Math.random() * 0.9), s = 0.7 + Math.random() * 0.6; this.bits.add(pick(cells), x + Math.cos(a) * size * 0.3, y + size * 0.25, z + Math.sin(a) * size * 0.3, Math.cos(a) * q + d.x * speed, rise * 3 * Math.random() + d.y * speed, Math.sin(a) * q + d.z * speed, life * s, 2.6, rise, wind, g, size * s, grown * s, tint[0], tint[1], tint[2], alpha * (0.7 + Math.random() * 0.4), 0, 0, open); }
  }
  snowAt(x, y, z, d, open, g) { this.puff(4, BITS.powder, x, y, z, d, open, g, { size: 0.22, grown: 0.85, life: 1.5, alpha: 0.6, tint: [0.86, 0.9, 0.96], speed: 0.9 }); this.pieces(9, BITS.clump, x, y + 0.05, z, d, open, g, { speed: 1.5, up: 2.1, size: 0.035, drag: 0.8, life: 1.6, tint: [0.85, 0.89, 0.95] }); }
  kickAt(x, y, z, d, open, g) { this.puff(1, BITS.powder, x, y, z, d, open, g, { size: 0.14, grown: 0.42, life: 0.8, alpha: 0.34, tint: [0.86, 0.9, 0.96], speed: 0.5 }); this.pieces(3, BITS.clump, x, y + 0.03, z, d, open, g, { speed: 0.9, up: 1.5, size: 0.022, drag: 0.8, life: 0.9, tint: [0.85, 0.89, 0.95] }); }
  dustAt(x, y, z, d, open, g) { this.puff(4, BITS.powder, x, y, z, d, open, g, { size: 0.24, grown: 0.95, life: 1.9, alpha: 0.4, tint: [0.36, 0.31, 0.25], speed: 0.8, rise: 0.06 }); this.pieces(6, BITS.crumb, x, y + 0.04, z, d, open, g, { speed: 1.5, up: 1.8, size: 0.022, life: 2.2, tint: [0.9, 0.85, 0.8] }); }
  stoneAt(x, y, z, d, open, g) { this.puff(2, BITS.powder, x, y, z, d, open, g, { size: 0.10, grown: 0.42, life: 1.1, alpha: 0.42, tint: [0.5, 0.49, 0.47], speed: 0.6 }); this.pieces(9, BITS.chip, x, y, z, d, open, g, { speed: 2.4, up: 2, size: 0.024, life: 3.4, drag: 0.35, tint: [0.8, 0.8, 0.8] }); }
  splintersAt(x, y, z, d, open, g) { this.puff(1, BITS.powder, x, y, z, d, open, g, { size: 0.08, grown: 0.3, life: 0.9, alpha: 0.26, tint: [0.5, 0.43, 0.34], speed: 0.5 }); this.pieces(8, BITS.splinter, x, y, z, d, open, g, { speed: 2.2, up: 2.2, size: 0.075, life: 3.4, drag: 0.7, tint: [1, 0.95, 0.88] }); this.pieces(4, BITS.bark, x, y, z, d, open, g, { speed: 1.6, up: 1.5, size: 0.05, life: 3, drag: 0.7 }); }
  bloodAt(x, y, z, d, open, g) { this.pieces(14, BITS.drop, x, y, z, d, open, g, { speed: 1.9, up: 1.7, size: 0.034, life: 1.15, drag: 0.45, tint: [0.62, 0.5, 0.5], stretch: 0.55 }); this.puff(2, BITS.breath, x, y, z, d, open, -1e4, { size: 0.10, grown: 0.34, life: 0.42, alpha: 0.6, tint: [0.16, 0.012, 0.012], speed: 0.8, rise: -0.4, wind: 0.1 }); }
  sparksAt(x, y, z, d, open, g, n = 11) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, q = 1.2 + Math.random() * 3.4, vy = 0.4 + Math.random() * 2.4 + d.y * 2, drag = 1.4, fall = -7, s = 0.005 + Math.random() * 0.005; this.bits.add(BITS.spark[0], x, y, z, Math.cos(a) * q * 0.7 + d.x * q, vy, Math.sin(a) * q * 0.7 + d.z * q, 0.22 + Math.random() * 0.4, drag, fall, 0, g, s, s * 0.7, 1, 0.95, 0.85, 1, 1, 1.4, open, Particles.landing(y, vy, drag, fall, g)); } }
  breathAt(x, y, z, d, open) {
    if (this.game.world.temperature?.(y) > 9) return; const P = this.game.player, h = d !== NO ? d : this.mouth(x, z, P); // a warm cloud that is pushed out, slows down at once and hangs in the air
    for (let i = 0; i < 3; i++) { const v = 0.75 - i * 0.2, s = 0.75 + Math.random() * 0.4; this.bits.add(pick(BITS.breath), x + h.x * i * 0.03, y - 0.02 * i, z + h.z * i * 0.03, h.x * v + (Math.random() - 0.5) * 0.1, 0.02 + Math.random() * 0.06, h.z * v + (Math.random() - 0.5) * 0.1, 1.5 + Math.random() * 0.8, 2.4, 0.10, 0.5, -1e4, 0.07 * s, 0.40 * s, 0.82, 0.86, 0.9, 0.30, 0, 0, Math.max(open, 0.35)); }
  }
  mouth(x, z, P) { if (P && Math.hypot(P.pos.x - x, P.pos.z - z) < 1.3) return P.forward; for (const s of ['enemies', 'survivors']) for (const e of this.game[s]?.list || []) if (e.pos && Math.hypot(e.pos.x - x, e.pos.z - z) < 1.6) return (this.way ||= new THREE.Vector3()).set(-Math.sin(e.facing || 0), 0, -Math.cos(e.facing || 0)); return NO; }
  whet({ x, y, z }) { const f = this.game.player.forward; this.sparksAt(x + f.x * 0.45, y + 0.85, z + f.z * 0.45, { x: f.x * 0.4, y: 0, z: f.z * 0.4 }, 1, y, 3); } // two or three sparks for a stroke of the stone

  // Yetis and people breathe too. The hero's steam comes from player.js
  steamOf(dt) {
    if ((this.puffs = (this.puffs || 0) - dt) > 0) return; this.puffs = 0.25; const c = this.game.player?.pos; if (!c) return;
    for (const s of ['enemies', 'survivors']) for (const e of this.game[s]?.list || []) {
      if (!e.pos || e.dead || e.hp <= 0 || e.state === 'dead' || Math.hypot(e.pos.x - c.x, e.pos.z - c.z) > 20) continue; const t = this.steam.get(e) ?? Math.random() * 3; if (t > 0) { this.steam.set(e, t - 0.25); continue; }
      const h = e.body?.height || 1.7, big = h / 1.8; this.steam.set(e, (e.speed > 2 ? 1.2 : 2.6) * big + Math.random()); const fx = -Math.sin(e.facing || 0), fz = -Math.cos(e.facing || 0); this.last.breath = -9; this.burst((this.lip ||= new THREE.Vector3()).set(e.pos.x + fx * 0.28 * big, e.pos.y + h * 0.86, e.pos.z + fz * 0.28 * big), 'breath');
    }
  }

  // Which hearth burns is remembered by interact.js, so nothing of that is saved here
  load() {
    this.bits.clear(); this.steam.clear(); this.time = 0; for (const k in this.last) this.last[k] = -9; for (const f of [...this.list]) if (f.late) this.drop(f); this.pipes = this.pipes.filter((p) => !p.late); this.wishes = this.wishes.filter((w) => w.own || !w.late);
    for (const f of this.list) { f.fuel = f.first; f.lit = f.lit0 !== false; f.level = f.ember = f.lit && f.fuel > 0 ? 1 : 0; } this.fresh = true; this.dirty = true;
  }
}
