// The village as somebody feels it who walks through it: solid boxes that push back, and surfaces that carry.
import { clamp, lerp, smooth } from '../core/util.js';

const CELL = 4, REACH = 1.1; // size of a lookup cell, and the widest body that may ask
const key = (x, z) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
class Cells {
  constructor() { this.map = new Map(); }
  put(o, x0, z0, x1, z1) { for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = i * 65536 + j, l = this.map.get(k); if (l) l.push(o); else this.map.set(k, [o]); } }
  at(x, z) { return this.map.get(key(x, z)); }
}

// Boxes that stand upright, turned by a. hw reaches along their own x axis, hd along z.
export class Solids {
  constructor() { this.cells = new Cells(); this.list = []; this.asked = 0; }
  // body: stops whoever walks there, ray: hides what is behind it
  add(x, z, a, hw, hd, y0, y1, { body = true, ray = true } = {}) {
    const c = Math.cos(a), s = Math.sin(a), b = { x, z, c, s, hw, hd, y0, y1, body, ray, on: true, asked: 0 }, ex = Math.abs(hw * c) + Math.abs(hd * s) + REACH, ez = Math.abs(hw * s) + Math.abs(hd * c) + REACH;
    this.cells.put(b, x - ex, z - ez, x + ex, z + ez); this.list.push(b); return b;
  }
  // Pushes the upright cylinder at p (feet) out of everything. True when it touched something.
  collide(p, r, h) {
    const low = p.y + (h > 1 ? 0.25 : 0), high = p.y + h; let touched = false; // people step over what is lower than a stair
    for (let n = 0; n < 3; n++) {
      const list = this.cells.at(p.x, p.z); if (!list) return touched; let moved = false;
      for (let i = 0; i < list.length; i++) {
        const b = list[i]; if (!b.body || !b.on || b.y1 < low || b.y0 > high) continue;
        const dx = p.x - b.x, dz = p.z - b.z, x = dx * b.c - dz * b.s, z = dx * b.s + dz * b.c, ex = x - clamp(x, -b.hw, b.hw), ez = z - clamp(z, -b.hd, b.hd), d = Math.hypot(ex, ez); if (d >= r) continue;
        let px = 0, pz = 0; if (d > 1e-5) { px = ex * (r - d) / d; pz = ez * (r - d) / d; } else if (b.hw - Math.abs(x) < b.hd - Math.abs(z)) px = (x < 0 ? -1 : 1) * (b.hw + r) - x; else pz = (z < 0 ? -1 : 1) * (b.hd + r) - z;
        p.x += px * b.c + pz * b.s; p.z += pz * b.c - px * b.s; touched = moved = true;
      }
      if (!moved) break;
    }
    return touched;
  }
  // How far one sees from a to b, as a share of the way: 1 = all of it
  cast(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 1.8)), id = ++this.asked; let far = 1, last = -1e9;
    for (let i = 0; i <= n; i++) {
      const X = ax + dx * i / n, Z = az + dz * i / n, k = key(X, Z); if (k === last) continue; last = k; const list = this.cells.at(X, Z); if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const b = list[j]; if (!b.ray || !b.on || b.asked === id) continue; b.asked = id;
        const px = ax - b.x, pz = az - b.z; let t0 = 0, t1 = far, o = px * b.c - pz * b.s, d = dx * b.c - dz * b.s, h = b.hw;
        for (let q = 0; q < 3; q++) { // the three pairs of sides
          if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) { t0 = 2; break; } } else { const u = (-h - o) / d, v = (h - o) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 > t1) break; }
          if (q === 0) { o = px * b.s + pz * b.c; d = dx * b.s + dz * b.c; h = b.hd; } else { h = (b.y1 - b.y0) / 2; o = ay - b.y0 - h; d = dy; }
        }
        if (t0 <= t1 && t0 < far) far = t0;
      }
    }
    return far;
  }
}

// Floors, slabs and stairs. Every surface is one object for ever: { y, surface, kind, room }, only its y follows the question.
export class Decks {
  constructor(hf) { this.hf = hf; this.cells = new Cells(); }
  // a flat piece, turned by a. sx, sz: how much it rises per metre along its own axes
  plate(x, z, a, hw, hd, y, { surface = 'wood', kind = 'floor', room = null, sx = 0, sz = 0 } = {}) {
    const c = Math.cos(a), s = Math.sin(a), d = { deck: { y, surface, kind, room }, x, z, c, s, hw, hd, y, sx, sz, strip: null }, ex = Math.abs(hw * c) + Math.abs(hd * s), ez = Math.abs(hw * s) + Math.abs(hd * c); this.cells.put(d, x - ex, z - ez, x + ex, z + ez); return d.deck;
  }
  // a paved way on the ground, lying `lift` above it. It runs out at both ends
  strip(pts, w, lift, o = {}) {
    const deck = { y: 0, surface: 'stone', kind: 'slab', room: null, ...o }, S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const L = S.at(-1), r = w / 2;
    for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = S[i] - S[i - 1]; this.cells.put({ deck, strip: { ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, l, s: S[i - 1], L, r, lift } }, Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r); } return deck;
  }
  height(d, x, z) { // null beside it
    const q = d.strip;
    if (q) { const px = x - q.ax, pz = z - q.az, t = clamp(px * q.ux + pz * q.uz, 0, q.l), e = Math.hypot(px - q.ux * t, pz - q.uz * t); if (e > q.r) return null; const s = q.s + t; return this.hf.macro(x, z) + lerp(0.01, q.lift, smooth(0, 0.6, Math.min(s, q.L - s)) * smooth(0, 0.3, q.r - e)); }
    const dx = x - d.x, dz = z - d.z, u = dx * d.c - dz * d.s, v = dx * d.s + dz * d.c; return Math.abs(u) > d.hw || Math.abs(v) > d.hd ? null : d.y + u * d.sx + v * d.sz;
  }
  // the highest surface that is not above y
  at(x, z, y) {
    const list = this.cells.at(x, z); if (!list) return null; let best = null, top = -1e9;
    for (let i = 0; i < list.length; i++) { const h = this.height(list[i], x, z); if (h !== null && h <= y && h > top) { top = h; best = list[i].deck; } }
    if (best) best.y = top; return best;
  }
}
