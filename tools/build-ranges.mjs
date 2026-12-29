// Thins the big maps out to the triangles that can be told apart from the village and the climb: node tools/build-ranges.mjs
// Needs data/height.png, far.png, world.json and village.json, writes data/ranges.bin. Run it again when one of them has changed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './png.mjs';
import { BLOCK, MAPS, walk } from '../js/world/ranges.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'), read = (f) => fs.readFileSync(path.join(DATA, f)), world = JSON.parse(read('world.json')), village = JSON.parse(read('village.json'));
const POINT = 2 * Math.tan(29 * Math.PI / 180) / 648; // the angle one point of the picture covers
const INNER = 0.3, HIDDEN = 0.1, FOGGY = 0.25, FOG = world.fogTop || 212; // how much an error counts inside a face, where nobody sees it, and below the clouds

const load = (f, [lo, hi]) => { const p = decodePNG(read(f)), o = new Float32Array(p.w * p.h), d = p.data; for (let i = 0; i < o.length; i++) o[i] = lo + (d[i * 2] * 256 + d[i * 2 + 1]) * (hi - lo) / 65535; return { n: p.w, h: o }; };
const near = load('height.png', world.near), far = load('far.png', world.far);

// where people stand: the whole climb above the fog, and a few places in the village
const eyes = []; for (const l of village.lanes) if (/^climb/.test(l.id)) for (const p of l.pts) if (p[2] > FOG - 12) { const e = eyes.at(-1); if (!e || Math.hypot(e[0] - p[0], e[1] - p[1]) > 25) eyes.push([p[0], p[1], p[2] + 2.4]); }
for (const k of ['view', 'ridge', 'start', 'square', 'gompa']) { const s = village.spots[k]; eyes.push([s.x, s.z, s.y + 2.4]); }

// 1 on edges against the sky or a farther face, INNER on faces in view, HIDDEN elsewhere
function sight(H, w, at) {
  const see = new Float32Array(w * w).fill(HIDDEN), top = new Float32Array(w * w), inv = (at(w - 1) - at(0)) / (w - 1);
  for (const [ex, ez, ey] of eyes) {
    const ci = Math.round((ex - at(0)) / inv), cj = Math.round((ez - at(0)) / inv), slope = (i, j) => (H[j * w + i] - ey) / (Math.hypot(i - ci, j - cj) * inv + 1);
    const visit = (i, j, r) => {
      if (i < 0 || j < 0 || i >= w || j >= w) return; const s = slope(i, j); let hor = -1e9, pi = i, pj = j;
      if (r > 1) { const u = ci + (i - ci) * (r - 1) / r, v = cj + (j - cj) * (r - 1) / r, a = Math.floor(u), b = Math.floor(v), c = Math.min(Math.ceil(u), w - 1), d = Math.min(Math.ceil(v), w - 1), f = u - a + v - b; hor = top[b * w + a] * (1 - f) + top[d * w + c] * f; pi = Math.round(u); pj = Math.round(v); }
      const k = j * w + i, q = pj * w + pi; top[k] = Math.max(s, hor); if (s > hor - 0.004) see[k] = Math.max(see[k], INNER); else if (r > 1 && slope(pi, pj) > hor - 0.0015) see[q] = 1;
    };
    top[cj * w + ci] = -1e9; for (let r = 1; r < w; r++) { for (let q = -r; q <= r; q++) { visit(ci + q, cj - r, r); visit(ci + q, cj + r, r); } for (let q = -r + 1; q < r; q++) { visit(ci - r, cj + q, r); visit(ci + r, cj + q, r); } }
  }
  return see;
}

// The error of every possible cut, in points of the picture. Larger triangles inherit the errors of the smaller ones, so that neighbours always fit together.
function errors(H, w, at, see) {
  const E = new Float32Array(w * w), n = w - 1, own = (i, j, a, b, c, d) => {
    const k = j * w + i, x = at(i), z = at(j); let r = 1e9; for (const e of eyes) r = Math.min(r, Math.hypot(e[0] - x, e[1] - z)); const s = Math.max(see[k], see[b * w + a], see[d * w + c]);
    return Math.abs(H[k] - (H[b * w + a] + H[d * w + c]) / 2) * s * (H[k] < FOG - 14 ? FOGGY : 1) / (Math.max(r, 60) * POINT);
  };
  for (let s = 1; s < n; s *= 2) {
    const q = s / 2; for (let j = 0; j <= n; j += s) for (let i = 0; i <= n; i += s) { const u = (i / s) & 1, v = (j / s) & 1; if (u === v) continue;
      let e = u ? own(i, j, i - s, j, i + s, j) : own(i, j, i, j - s, i, j + s); if (s > 1) for (const [a, b] of [[-q, -q], [q, -q], [-q, q], [q, q]]) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x <= n && y <= n) e = Math.max(e, E[y * w + x]); } E[j * w + i] = e; }
    for (let j = s; j < n; j += 2 * s) for (let i = s; i < n; i += 2 * s) { const a = ((i - s) / (2 * s)) & 1 ? i - s : i + s, b = ((j - s) / (2 * s)) & 1 ? j - s : j + s; E[j * w + i] = Math.max(own(i, j, a, b, 2 * i - a, 2 * j - b), E[j * w + i - s], E[j * w + i + s], E[(j - s) * w + i], E[(j + s) * w + i]); }
  }
  return E;
}

const out = [];
for (const [k, map] of MAPS.entries()) {
  const n = map.cells, w = n + 1, H = new Float32Array(w * w), at = k ? (i) => (i / n - 0.5) * world.farSize : (i) => ((i + 0.5) / n - 0.5) * world.size, F = k ? far : near;
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) H[j * w + i] = F.h[Math.min(j, n - 1) * n + Math.min(i, n - 1)];
  const E = errors(H, w, at, sight(H, w, at)), bits = []; let leaves = 0; walk(map, (x, z) => { const b = E[z * w + x] > 0.5 ? 1 : 0; bits.push(b); return b; }, () => leaves++);
  const bytes = Buffer.alloc((bits.length + 7) >> 3); bits.forEach((b, i) => { if (b) bytes[i >> 3] |= 1 << (i & 7); }); out.push(bytes); console.log(k ? 'backdrop' : 'big map', leaves, 'triangles,', bytes.length, 'bytes');
}
fs.writeFileSync(path.join(DATA, 'ranges.bin'), Buffer.concat(out));
