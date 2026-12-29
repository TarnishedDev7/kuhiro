// Where the infected can walk. A grid of cells about 1 m wide is made once at load from the village and the land.
// One shared path finder works through requests a little at a time, so no frame ever pays for a whole search.
import * as THREE from 'three';

const DX = [1, 1, 0, -1, -1, -1, 0, 1], DZ = [0, 1, 1, 1, 0, -1, -1, -1]; // the eight neighbours, opposite = (d + 4) & 7
const LEN = DX.map((x, i) => Math.hypot(x, DZ[i]));
const BODY = 0.33;   // half the width of a body squeezing through a gap
const BROAD = 0.95;  // the same for the old one
const TRIES = [[0, 0], [0.26, 0], [-0.26, 0], [0, 0.26], [0, -0.26], [0.42, 0.42], [-0.42, 0.42], [0.42, -0.42], [-0.42, -0.42], [0.44, 0], [-0.44, 0], [0, 0.44], [0, -0.44]];
export const NEAR = 1, ROOM = 2, LEDGE = 4, LANE = 8, WIDE = 16;

export class Nav {
  constructor(game) { this.g = game; this.p = new THREE.Vector3(); this.queue = []; this.job = null; this.gates = []; this.gateOf = new Map(); this.ready = false; }

  // ---- asking the world
  ground(x, z) { return this.g.hf.at(x, z); }
  // the lowest floor that is not under the earth, or the earth itself
  floor(x, z) {
    const v = this.g.village, g = this.ground(x, z); let low = null, y = 1e4;
    for (let i = 0; i < 4; i++) { const d = v.deckAt(x, z, y); if (!d || d.y < g - 0.3) break; low = d.y; y = d.y - 1.7; }
    if (low === null) return g; if (low - g > 2.2 && this.g.hf.mask(x, z, 1) < 0.25) return g; return Math.max(low, g);
  }
  // how far walls, trees and rocks push a body of this size away. The answer is left in this.p
  push(x, y, z, r, h = 1.6) {
    const p = this.p.set(x, y, z), g = this.g; if (g.village.distance(x, z) < r + 0.8) g.village.collide(p, r, h); g.dressing.collide?.(p, r, h);
    const t = g.nature.hit?.(p.x, p.z, r, y); if (t) { p.x += t[0] ?? t.x ?? 0; p.z += t[1] ?? t.z ?? 0; }
    return Math.abs(p.x - x) + Math.abs(p.z - z);
  }

  // ---- building the grid
  // It covers the village and a strip along every way that leaves it, the rest of the mountain stays out
  survey() {
    const M = this.g.village.layout, spots = Object.values(M.spots); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; const see = (x, z) => { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); };
    for (const l of M.lanes) for (const q of l.pts) see(q[0], q[1]); for (const q of [...spots, ...M.houses]) see(q.x, q.z); this.area(x0 - 14, z0 - 14, x1 + 14, z1 + 14);
    const want = this.want = new Uint8Array(this.n), wet = this.brook = new Uint8Array(this.n);
    const stamp = (map, x, z, r) => { for (let j = Math.max(0, Math.floor(z - r - this.z0)); j <= Math.min(this.h - 1, z + r - this.z0); j++) for (let i = Math.max(0, Math.floor(x - r - this.x0)); i <= Math.min(this.w - 1, x + r - this.x0); i++) if ((this.x0 + i + 0.5 - x) ** 2 + (this.z0 + j + 0.5 - z) ** 2 < r * r) map[j * this.w + i] = 1; };
    for (const l of M.lanes) for (let i = 0; i < l.pts.length; i += 2) stamp(want, l.pts[i][0], l.pts[i][1], /^(trail|climb|far)/.test(l.id) ? 13 : 20); for (const h of M.houses) stamp(want, h.x, h.z, 17); for (const q of spots) stamp(want, q.x, q.z, 15);
    for (const [x, z, , w] of M.stream || []) stamp(wet, x, z, w + 2.4); for (const l of M.lanes) for (const [x, z] of l.pts) stamp(wet, x, z, l.w / 2 + 1.3); // where a way goes through water, so do they
  }
  area(x0, z0, x1, z1) {
    this.x0 = Math.floor(x0); this.z0 = Math.floor(z0); const w = this.w = Math.ceil(x1 - this.x0), h = this.h = Math.ceil(z1 - this.z0), n = this.n = w * h;
    this.Y = new Float32Array(n); this.ox = new Int8Array(n); this.oz = new Int8Array(n); this.open = new Uint8Array(n); this.tag = new Uint8Array(n); this.link = new Uint8Array(n); this.leap = new Uint8Array(n); this.far = new Uint8Array(n); this.cost = new Uint8Array(n); this.part = new Uint16Array(n);
    this.stamp = new Uint32Array(n); this.shut = new Uint32Array(n); this.gen = 0; this.G = new Float32Array(n); this.F = new Float32Array(n); this.from = new Int32Array(n); this.slot = new Int32Array(n); this.heap = new Int32Array(n + 1); this.size = 0;
    this.step = DX.map((x, i) => x + DZ[i] * w);
  }
  cell(x, z) { const i = Math.floor(x - this.x0), j = Math.floor(z - this.z0); return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i; }
  X(c) { return this.x0 + (c % this.w) + 0.5 + this.ox[c] / 250; }
  Z(c) { return this.z0 + Math.floor(c / this.w) + 0.5 + this.oz[c] / 250; }

  async build(rest) { // rest() lets the browser breathe between slices
    const t = { last: performance.now() }, pause = async () => { if (performance.now() - t.last > 12) { await rest(); t.last = performance.now(); } };
    for (let j = 0; j < this.h; j++) { for (let i = 0; i < this.w; i++) this.settle(j * this.w + i, i, j); if (j % 4 === 3) await pause(); }
    this.lanes(); await pause();
    for (let j = 1; j < this.h - 1; j++) { for (let i = 1; i < this.w - 1; i++) { const c = j * this.w + i; if (this.open[c]) this.join(c); } if (j % 4 === 3) await pause(); }
    this.doorways(); await pause(); this.islands(); await pause();
    for (let j = 3; j < this.h - 3; j++) { for (let i = 3; i < this.w - 3; i++) { const c = j * this.w + i; if (this.open[c]) this.edges(c); } if (j % 8 === 7) await pause(); }
    this.ready = true;
  }
  // finds a spot in the cell where a body fits
  settle(c, i, j) {
    if (this.want && !this.want[c]) return; const x = this.x0 + i + 0.5, z = this.z0 + j + 0.5, { hf, village } = this.g, y = this.floor(x, z); this.Y[c] = y;
    if (hf.mask(x, z, 1) > 0.3 && y - this.ground(x, z) < 0.4 && !this.brook?.[c]) return; // the river. The brook in the village can be waded
    if (this.push(x, y, z, BROAD) < 0.01) { this.open[c] = 1; this.tag[c] = WIDE; return; }
    for (const [a, b] of TRIES) {
      let px = x + a, pz = z + b, m = this.push(px, y, pz, BODY); if (m > 0.01) { px = this.p.x; pz = this.p.z; if (Math.abs(px - x) > 0.49 || Math.abs(pz - z) > 0.49 || this.push(px, y, pz, BODY - 0.02) > 0.01) continue; }
      this.Y[c] = this.floor(px, pz); this.ox[c] = Math.round((px - x) * 250); this.oz[c] = Math.round((pz - z) * 250); this.open[c] = 1; this.tag[c] = NEAR | (village.roomAt(px, pz, this.Y[c] + 0.2) ? ROOM : 0); return;
    }
  }
  lanes() { // people keep to the paths, even now
    for (const l of this.g.village.lanes || []) {
      const P = l.pts || []; for (let i = 1; i < P.length; i++) { const [ax, az] = P[i - 1], [bx, bz] = P[i], n = Math.ceil(Math.hypot(bx - ax, bz - az)), r = Math.ceil((l.w || 2) / 2); for (let k = 0; k <= n; k++) for (let u = -r; u <= r; u++) for (let v = -r; v <= r; v++) { const c = this.cell(ax + (bx - ax) * k / n + u, az + (bz - az) * k / n + v); if (c >= 0) this.tag[c] |= LANE; } }
    }
  }
  join(c) {
    const x = this.X(c), z = this.Z(c), y = this.Y[c];
    for (let d = 0; d < 4; d++) {
      const k = c + this.step[d]; if (!this.open[k]) continue; const bx = this.X(k), bz = this.Z(k), by = this.Y[k], l = Math.hypot(bx - x, bz - z), lane = this.tag[c] & this.tag[k] & LANE;
      if (Math.abs(by - y) > (lane ? 1.2 : 0.85) * Math.max(l, 0.8)) continue;
      if ((this.tag[c] | this.tag[k]) & NEAR && !this.gap(x, y, z, bx, by, bz, l)) continue;
      this.link[c] |= 1 << d; this.link[k] |= 1 << (d + 4);
    }
    const near = !(this.tag[c] & WIDE); this.cost[c] = (this.tag[c] & LANE ? 0 : 5) + (near ? 5 : 0);
  }
  gap(ax, ay, az, bx, by, bz, l) { const n = Math.max(2, Math.ceil(l / 0.3)); for (let i = 1; i < n; i++) { const t = i / n; if (this.push(ax + (bx - ax) * t, ay + (by - ay) * t + 0.1, az + (bz - az) * t, BODY - 0.1) > 0.03) return false; } return true; }

  // A door is a bridge between a spot outside and a spot inside. The leaf itself may be shut while the grid is made.
  doorways() {
    const { village } = this.g, seen = [];
    for (const d of village.doors || []) this.gate(d.pos?.x ?? d.x, d.pos?.z ?? d.z, d.pos?.y ?? d.y, d.a ?? d.yaw, d, seen);
    for (const r of village.rooms || []) if (r.door) this.gate(r.door.x, r.door.z, r.door.y ?? r.y, null, null, seen, r);
  }
  gate(x, z, y, a, door, seen, room = door?.room) {
    if (seen.some((s) => Math.hypot(s.x - x, s.z - z) < 0.8)) return;
    if (a === undefined || a === null) { if (!room) return; const c = Math.cos(room.a), s = Math.sin(room.a), dx = x - room.x, dz = z - room.z, lx = (dx * c - dz * s) / room.hw, lz = (dx * s + dz * c) / room.hd; a = room.a + (Math.abs(lx) > Math.abs(lz) ? (lx > 0 ? Math.PI / 2 : -Math.PI / 2) : lz > 0 ? 0 : Math.PI); }
    const nx = Math.sin(a), nz = Math.cos(a), A = this.nearest(x + nx * 1.2, z + nz * 1.2, 1.6, y ?? null, (c) => (this.X(c) - x) * nx + (this.Z(c) - z) * nz > 0.35), B = this.nearest(x - nx * 1.2, z - nz * 1.2, 1.6, y ?? null, (c) => (this.X(c) - x) * nx + (this.Z(c) - z) * nz < -0.35);
    const q = { x, z, y: y ?? this.floor(x, z), nx, nz, door, room, a: A, b: B }; seen.push(q); if (A < 0 || B < 0) return;
    this.gates.push(q); for (const [f, t] of [[A, B], [B, A]]) { if (!this.gateOf.has(f)) this.gateOf.set(f, []); this.gateOf.get(f).push({ to: t, gate: q }); }
  }

  islands() { // which cells hang together. Doors count as open
    let id = 0; const st = [], big = []; this.main = 0;
    for (let s = 0; s < this.n; s++) {
      if (!this.open[s] || this.part[s]) continue; id = Math.min(id + 1, 65535); let count = 0; st.push(s); this.part[s] = id;
      while (st.length) { const c = st.pop(); count++; for (let d = 0; d < 8; d++) if (this.link[c] & (1 << d)) { const k = c + this.step[d]; if (!this.part[k]) { this.part[k] = id; st.push(k); } } for (const g of this.gateOf.get(c) || []) if (!this.part[g.to]) { this.part[g.to] = id; st.push(g.to); } }
      big[id] = count; if (count > (big[this.main] || 0)) this.main = id;
    } this.parts = big;
  }
  edges(c) { // edges to look down from, and low walls that something quick can jump over
    const y = this.Y[c], x = this.X(c), z = this.Z(c), { village } = this.g; if (this.part[c] !== this.main || this.tag[c] & ROOM) return;
    for (let d = 0; d < 8; d++) {
      const s = this.step[d], k1 = c + s, k2 = k1 + s; if (this.open[k2] && y - this.Y[k2] > 1.05 && y - this.Y[k2] < 4 && !(this.link[k1] & (1 << d) && this.link[c] & (1 << d))) this.tag[c] |= LEDGE;
      if (this.link[c] & (1 << d) || this.tag[c] & WIDE) continue;
      for (const [k, bits] of [[k2, this.leap], [k2 + s, this.far]]) {
        if (!this.open[k] || this.part[k] !== this.main || this.tag[k] & ROOM) continue; const Y = this.Y[k]; if (Y - y > 1.5 || y - Y > 2.4) continue; const top = Math.max(y, Y) + 1.45, X = this.X(k), Z = this.Z(k);
        if (village.blocked(x, top, z, X, top, Z) || this.g.nature.hit?.((x + X) / 2, (z + Z) / 2, 0.3, top)) continue; bits[c] |= 1 << d; break;
      }
    }
  }

  // Something fell down here or was moved away: look at these cells again
  redo(x, z, r) {
    const i0 = Math.max(1, Math.floor(x - r - this.x0)), i1 = Math.min(this.w - 2, Math.floor(x + r - this.x0)), j0 = Math.max(1, Math.floor(z - r - this.z0)), j1 = Math.min(this.h - 2, Math.floor(z + r - this.z0));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const c = j * this.w + i, lane = this.tag[c] & LANE; for (let d = 0; d < 8; d++) this.link[c + this.step[d]] &= ~(1 << ((d + 4) & 7)); this.link[c] = this.open[c] = this.leap[c] = this.far[c] = 0; this.settle(c, i, j); this.tag[c] |= lane; if (this.open[c] && !this.part[c]) this.part[c] = this.main; }
    for (let j = Math.max(1, j0 - 1); j <= Math.min(this.h - 2, j1 + 1); j++) for (let i = Math.max(1, i0 - 1); i <= Math.min(this.w - 2, i1 + 1); i++) { const c = j * this.w + i; if (this.open[c]) this.join(c); }
  }

  // ---- questions
  roomy(x, z) { const c = this.cell(x, z); return c >= 0 && this.open[c] === 1 && (this.tag[c] & WIDE) !== 0; } // nothing here to bump into
  nearest(x, z, r = 3, y = null, ok = null) { // the closest open cell
    let best = -1, bd = 1e9; const R = Math.ceil(r), i0 = Math.floor(x - this.x0), j0 = Math.floor(z - this.z0);
    for (let j = Math.max(0, j0 - R); j <= Math.min(this.h - 1, j0 + R); j++) for (let i = Math.max(0, i0 - R); i <= Math.min(this.w - 1, i0 + R); i++) { const c = j * this.w + i; if (!this.open[c] || (y !== null && Math.abs(this.Y[c] - y) > 1.4)) continue; const d = (this.X(c) - x) ** 2 + (this.Z(c) - z) ** 2; if (d < bd && d <= r * r && (!ok || ok(c))) { bd = d; best = c; } }
    return best;
  }
  inside(x, z) { const c = this.cell(x, z); return c >= 0 && this.open[c] ? c : -1; }
  // can one simply walk straight from a to b
  straight(ax, az, bx, bz, broad = false) {
    let c = this.cell(ax, az); if (c < 0 || !this.open[c]) return false; const l = Math.hypot(bx - ax, bz - az), n = Math.ceil(l / 0.4), sx = (bx - ax) / n, sz = (bz - az) / n;
    for (let i = 1; i <= n; i++) {
      const x = ax + sx * i, z = az + sz * i, k = this.cell(x, z);
      if (k !== c) { if (k < 0) return false; const d = this.step.indexOf(k - c); if (d < 0 || !(this.link[c] & (1 << d))) return false; c = k; if (broad && !(this.tag[c] & WIDE)) return false; }
      if (this.tag[c] & NEAR && this.push(x, this.Y[c], z, BODY - 0.05) > 0.03) return false;
    }
    return true;
  }
  // a random open cell between two distances of a point that passes a test
  random(x, z, r0, r1, ok, tries = 14) { for (let i = 0; i < tries; i++) { const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0), c = this.nearest(x + Math.sin(a) * r, z + Math.cos(a) * r, 2); if (c >= 0 && this.part[c] === this.main && (!ok || ok(c))) return c; } return -1; }

  // ---- path finding. job: { ax az bx bz, leap, broad, near, avoid: {x z r k}, done(points | null) }
  ask(job) { this.queue.push(job); return job; }
  // the whole way at once, for others who cannot wait. A list of points, or null
  find(a, b) {
    if (this.job) { this.queue.unshift(this.job); this.job = null; } const j = { ax: a.x, az: a.z, ay: a.y ?? null, bx: b.x, bz: b.z, by: b.y ?? null, max: 40000 }; if (!this.start(j)) return null;
    while (!j.over) this.run(j, 4000); return j.part ? null : this.trace(j);
  }
  drop(job) { if (!job) return; job.dead = true; if (this.job === job) this.job = null; }
  tick(budget = 260) { // expands at most this many cells
    while (budget > 0) {
      if (!this.job) { let j; do { j = this.queue.shift(); if (!j) return; } while (j.dead); if (!this.start(j)) { j.done(null); continue; } this.job = j; }
      const j = this.job; budget = this.run(j, budget); if (!j.over) return; this.job = null; j.done(this.trace(j));
    }
  }
  start(j) {
    j.s = this.nearest(j.ax, j.az, 2.5, j.ay ?? null); j.e = this.nearest(j.bx, j.bz, 3, j.by ?? null); if (j.s < 0 || j.e < 0) return false; if (this.part[j.s] !== this.part[j.e] && !j.leap) return false;
    this.gen++; this.size = 0; j.ex = this.X(j.e); j.ez = this.Z(j.e); j.best = j.s; j.bh = 1e9; j.n = 0; j.over = false; this.G[j.s] = 0; this.stamp[j.s] = this.gen; this.from[j.s] = -1; this.put(j.s, this.guess(j, j.s)); return true;
  }
  guess(j, c) { const a = Math.abs((c % this.w) - (j.e % this.w)), b = Math.abs(Math.floor(c / this.w) - Math.floor(j.e / this.w)); return (a > b ? a + b * 0.414 : b + a * 0.414) * 1.12; }
  run(j, budget) {
    const { link, step, tag, cost, Y, G, gen, shut } = this, near2 = (j.near || 0) ** 2;
    while (budget-- > 0) {
      if (!this.size || j.n > (j.max || 9000)) { j.over = true; j.part = true; return budget; }
      const c = this.take(); if (shut[c] === gen) continue; shut[c] = gen; j.n++;
      const h = this.F[c] - G[c]; if (h < j.bh) { j.bh = h; j.best = c; }
      if (c === j.e || (near2 && (this.X(c) - j.ex) ** 2 + (this.Z(c) - j.ez) ** 2 < near2)) { j.best = c; j.over = true; return budget; }
      const bits = link[c]; for (let d = 0; d < 8; d++) if (bits & (1 << d)) { const k = c + step[d]; if (shut[k] !== gen && !(j.broad && !(tag[k] & WIDE) && this.tight(j, k))) this.visit(j, c, k, LEN[d] * (1 + cost[k] / 16) + Math.abs(Y[k] - Y[c]) * 0.9); }
      const gs = this.gateOf.get(c); if (gs && !j.broad) for (const g of gs) this.visit(j, c, g.to, 2.6 + (g.gate.door && this.closed(g.gate) ? 9 : 0));
      if (j.leap) { const a = this.leap[c], b = this.far[c]; if (a | b) for (let d = 0; d < 8; d++) { if (a & (1 << d)) this.visit(j, c, c + step[d] * 2, LEN[d] * 2 + 3.5); if (b & (1 << d)) this.visit(j, c, c + step[d] * 3, LEN[d] * 3 + 4); } }
    }
    return 0;
  }
  tight(j, c) { return c !== j.e && this.push(this.X(c), this.Y[c], this.Z(c), 0.7) > 0.05; }
  closed(q) { const d = q.door; return !!d && !(d.open === true || d.open > 0.5 || d.broken); }
  visit(j, c, k, w) {
    if (j.avoid) { const a = j.avoid, d = Math.hypot(this.x0 + (k % this.w) - a.x, this.z0 + Math.floor(k / this.w) - a.z); if (d < a.r) w *= 1 + a.k * (1 - d / a.r); }
    const g = this.G[c] + w; if (this.stamp[k] === this.gen && g >= this.G[k]) return;
    const known = this.stamp[k] === this.gen && this.slot[k] > 0; this.stamp[k] = this.gen; this.G[k] = g; this.from[k] = c; this.put(k, g + this.guess(j, k), known);
  }
  // a binary heap of cells ordered by F
  put(c, f, known = false) { this.F[c] = f; let i = known ? this.slot[c] : ++this.size; const { heap, F, slot } = this; while (i > 1) { const p = i >> 1, q = heap[p]; if (F[q] <= f) break; heap[i] = q; slot[q] = i; i = p; } heap[i] = c; slot[c] = i; }
  take() { const { heap, F, slot } = this, top = heap[1], c = heap[this.size--]; slot[top] = 0; if (this.size) { let i = 1; const f = F[c]; for (;;) { let k = i * 2; if (k > this.size) break; if (k < this.size && F[heap[k + 1]] < F[heap[k]]) k++; if (F[heap[k]] >= f) break; heap[i] = heap[k]; slot[heap[i]] = i; i = k; } heap[i] = c; slot[c] = i; } return top; }

  // turns the chain of cells into a short list of points. A point can carry a gate to pass or a jump to make
  trace(j) {
    const chain = []; for (let c = j.best; c >= 0; c = this.from[c]) chain.push(c); chain.reverse(); const out = [], at = (c) => ({ x: this.X(c), y: this.Y[c], z: this.Z(c) });
    let i = 0; while (i < chain.length - 1) {
      const c = chain[i], n = chain[i + 1], gate = this.gateOf.get(c)?.find((g) => g.to === n)?.gate, d = this.step.indexOf(n - c);
      if (d < 0 || !(this.link[c] & (1 << d))) { if (gate) out.push(at(c), { x: gate.x, y: gate.y, z: gate.z, gate }, at(n)); else { out.push(at(c), { ...at(n), jump: true }); } i++; continue; }
      let k = i + 1; const x = this.X(c), z = this.Z(c); // go as far as a straight line allows, looking further in growing steps
      for (let s = 2; i + s < chain.length && s < 40; s = Math.ceil(s * 1.4)) { if (this.brk(chain, i, i + s) || !this.straight(x, z, this.X(chain[i + s]), this.Z(chain[i + s]), j.broad)) break; k = i + s; }
      out.push(at(chain[k])); i = k;
    }
    if (!out.length) out.push(at(j.best)); out.part = !!j.part; out.cost = this.G[j.best]; return out;
  }
  brk(chain, a, b) { for (let i = a; i < b; i++) { const d = this.step.indexOf(chain[i + 1] - chain[i]); if (d < 0 || !(this.link[chain[i]] & (1 << d))) return true; } return false; }
}

