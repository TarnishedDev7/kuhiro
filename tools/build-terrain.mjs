// Bakes real elevation data of the Khumbu (Everest region, Nepal) into the game's terrain files.
//   node tools/build-terrain.mjs            writes data/height.png, data/far.png, data/masks.png, data/world.json
// You only need to run this again if you want to change the map. Downloads are cached in tools/.cache.
//
// Elevation: Copernicus DEM GLO-30 (near) and AWS Terrain Tiles (far backdrop).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { decodePNG, encodePNG } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'tools/.cache'), OUT = path.join(ROOT, 'data');
fs.mkdirSync(CACHE, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- settings
const LAT0 = 27.905, LON0 = 86.822;      // centre of the map
const SIZE = 27000;                      // metres covered by the playable map
const SCALE = 6;                         // real metres per game metre (same for height, so slopes stay real)
const BASE = 3000;                       // real altitude at game y = 0
const N = 2048;                          // height samples per side
const FAR_SIZE = 108000, FAR_N = 512;    // backdrop mountains
const MLAT = 110850, MLON = 111320 * Math.cos(LAT0 * Math.PI / 180);
const U = SIZE / SCALE, CELL = U / N;    // map size and cell size in game units

const PEAKS = [
  ['Sagarmatha (Everest)', 'सगरमाथा', 27.9881, 86.9250, 8849], ['Lhotse', 'ल्होत्से', 27.9617, 86.9330, 8516],
  ['Nuptse', 'नुप्त्से', 27.9667, 86.8900, 7861], ['Ama Dablam', 'अमा दब्लम', 27.8617, 86.8611, 6812],
  ['Pumori', 'पुमोरी', 28.0147, 86.8286, 7161], ['Taboche', 'ताबोचे', 27.8960, 86.7800, 6501],
  ['Cholatse', 'चोलात्से', 27.9189, 86.7658, 6440], ['Thamserku', 'थामसेर्कु', 27.7900, 86.7850, 6608],
  ['Kangtega', 'काङतेगा', 27.7950, 86.8180, 6782],
];
// kind: village layouts are generated around each place. houses = extra buildings besides the lodge.
const PLACES = [
  { id: 'namche', name: 'Namche Bazaar', ne: 'नाम्चे बजार', lat: 27.8046, lon: 86.7118, houses: 26, r: 62 },
  { id: 'khumjung', name: 'Khumjung', ne: 'खुम्जुङ', lat: 27.8200, lon: 86.7215, houses: 12, r: 46, gompa: 1 },
  { id: 'tengboche', name: 'Tengboche', ne: 'तेङबोचे', lat: 27.8360, lon: 86.7638, houses: 4, r: 42, gompa: 2 },
  { id: 'pangboche', name: 'Pangboche', ne: 'पाङबोचे', lat: 27.8560, lon: 86.7925, houses: 9, r: 44 },
  { id: 'dingboche', name: 'Dingboche', ne: 'दिङबोचे', lat: 27.8925, lon: 86.8305, houses: 9, r: 46 },
  { id: 'pheriche', name: 'Pheriche', ne: 'फेरिचे', lat: 27.8950, lon: 86.8188, houses: 7, r: 42 },
  { id: 'dughla', name: 'Dughla', ne: 'ठुक्ला', lat: 27.9235, lon: 86.8068, houses: 1, r: 24 },
  { id: 'lobuche', name: 'Lobuche', ne: 'लोबुचे', lat: 27.9485, lon: 86.8105, houses: 4, r: 30 },
  { id: 'gorakshep', name: 'Gorak Shep', ne: 'गोरक शेप', lat: 27.9808, lon: 86.8288, houses: 2, r: 30 },
  { id: 'basecamp', name: 'Everest Base Camp', ne: 'आधार शिविर', lat: 28.0035, lon: 86.8560, houses: 0, r: 34, camp: 1 },
  { id: 'kalapatthar', name: 'Kala Patthar', ne: 'काला पत्थर', lat: 27.9956, lon: 86.8285, houses: 0, r: 10, summit: 5645 },
];
const GORGE = [27.8335, 86.7485];           // Phunki Tenga: the suspension bridge is built somewhere near here
const VIA = { thukla: [27.9290, 86.8085], cairn: [27.9130, 86.8130] };
const ROUTES = [
  ['namche', 'khumjung', 'bridgeA'], ['bridgeB', 'tengboche', 'pangboche', 'pheriche', 'cairn', 'dughla', 'thukla', 'lobuche', 'gorakshep', 'kalapatthar'],
  ['gorakshep', 'basecamp'], ['pangboche', 'dingboche', 'pheriche'],
];
const GLACIER = [[27.9775, 86.9050], [27.9860, 86.8900], [27.9960, 86.8770], [28.0030, 86.8620], [27.9960, 86.8480], [27.9800, 86.8390], [27.9640, 86.8280], [27.9480, 86.8200], [27.9330, 86.8130]];

// ---------------------------------------------------------------- helpers
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
let seed = 1337; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10); return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v) * 2 - 1; };
const fbm = (x, y, o) => { let a = 0, s = .5; for (let i = 0; i < o; i++) { a += vnoise(x, y) * s; s *= .5; const t = x * 1.6 - y * 1.2; y = x * 1.2 + y * 1.6 + 17.3; x = t; } return a; };
const ridged = (x, y, o) => { let a = 0, s = .5, p = 1; for (let i = 0; i < o; i++) { const n = 1 - Math.abs(vnoise(x, y)); const r = n * n * p; a += r * s; p = r; s *= .5; const t = x * 1.6 - y * 1.2; y = x * 1.2 + y * 1.6 + 31.7; x = t; } return a; };
const llToU = (lat, lon) => [(lon - LON0) * MLON / SCALE, -(lat - LAT0) * MLAT / SCALE];
const time = (label) => { console.log(`${((performance.now()) / 1000).toFixed(1).padStart(6)}s  ${label}`); };

async function get(url, file) {
  const f = path.join(CACHE, file);
  if (!fs.existsSync(f)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
  return fs.readFileSync(f);
}
// Copernicus tiles: float32 GeoTIFF, deflate, floating point predictor
function readTIFF(b) {
  const off = b.readUInt32LE(4), t = {};
  for (let i = 0, n = b.readUInt16LE(off); i < n; i++) {
    const p = off + 2 + i * 12, ty = b.readUInt16LE(p + 2), c = b.readUInt32LE(p + 4), s = { 3: 2, 4: 4, 12: 8 }[ty] || 1, q = s * c <= 4 ? p + 8 : b.readUInt32LE(p + 8);
    t[b.readUInt16LE(p)] = Array.from({ length: c }, (_, k) => ty === 3 ? b.readUInt16LE(q + k * 2) : ty === 4 ? b.readUInt32LE(q + k * 4) : ty === 12 ? b.readDoubleLE(q + k * 8) : b[q + k]);
  }
  const w = t[256][0], h = t[257][0], tw = t[322][0], th = t[323][0], nx = Math.ceil(w / tw), out = new Float32Array(w * h), row = tw * 4, line = Buffer.alloc(row);
  t[324].forEach((o, k) => {
    const r = zlib.inflateSync(b.subarray(o, o + t[325][k])), ox = (k % nx) * tw, oy = Math.floor(k / nx) * th;
    for (let y = 0; y < th; y++) {
      const s = y * row;
      for (let x = 1; x < row; x++) r[s + x] = (r[s + x] + r[s + x - 1]) & 255;
      for (let x = 0; x < tw; x++) for (let q = 0; q < 4; q++) line[x * 4 + q] = r[s + (3 - q) * tw + x];
      if (oy + y < h) for (let x = 0; x < tw && ox + x < w; x++) out[(oy + y) * w + ox + x] = line.readFloatLE(x * 4);
    }
  });
  return out;
}
const cub = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

// The elevation + erosion stages are slow, so their result is cached until that part of this file changes.
const SELF = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
const STAGE = path.join(CACHE, 'eroded-' + crypto.createHash('sha1').update(SELF.slice(0, SELF.indexOf('// kind:')) + SELF.slice(SELF.indexOf('// @stage-start'), SELF.indexOf('// @stage-end'))).digest('hex').slice(0, 12) + '.bin');
const cached = fs.existsSync(STAGE) ? new Float32Array(new Uint8Array(fs.readFileSync(STAGE)).buffer) : null;

// ---------------------------------------------------------------- 1. elevation
// @stage-start
time(cached ? 'elevation data (cached)' : 'elevation data');
const cop = {};
if (!cached) for (const la of [27, 28]) cop[la] = readTIFF(await get(`https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N${la}_00_E086_00_DEM/Copernicus_DSM_COG_10_N${la}_00_E086_00_DEM.tif`, `cop_N${la}E086.tif`));
const cpx = (Y, X) => { let la = 28; if (Y >= 3600) { la = 27; Y -= 3600; } return cop[la][clamp(Y, 0, 3599) * 3600 + clamp(X, 0, 3599)]; };
const nearLL = (lat, lon) => {
  const y = (29 - lat) * 3600, x = (lon - 86) * 3600, yi = Math.floor(y), xi = Math.floor(x), fx = x - xi, r = [];
  for (let k = -1; k < 3; k++) r.push(cub(cpx(yi + k, xi - 1), cpx(yi + k, xi), cpx(yi + k, xi + 1), cpx(yi + k, xi + 2), fx));
  return cub(...r, y - yi);
};
const FZ = 10, tiles = {}, tileXY = (lat, lon) => { const n = 2 ** FZ; return [(lon + 180) / 360 * n, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n]; };
{
  const [x0, y0] = tileXY(LAT0 + FAR_SIZE / 2 / MLAT, LON0 - FAR_SIZE / 2 / MLON).map(Math.floor), [x1, y1] = tileXY(LAT0 - FAR_SIZE / 2 / MLAT, LON0 + FAR_SIZE / 2 / MLON).map(Math.floor);
  const jobs = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  await Promise.all(jobs.map(async ([x, y]) => { tiles[x + '_' + y] = decodePNG(await get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${FZ}/${x}/${y}.png`, `t${FZ}_${x}_${y}.png`)); }));
}
const tpx = (X, Y) => { const tx = X >> 8, ty = Y >> 8, t = tiles[tx + '_' + ty]; if (!t) return 3000; const i = ((Y & 255) * 256 + (X & 255)) * t.ch; return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768; };
const farLL = (lat, lon) => { let [x, y] = tileXY(lat, lon); x = x * 256 - .5; y = y * 256 - .5; const a = Math.floor(x), b = Math.floor(y); return lerp(lerp(tpx(a, b), tpx(a + 1, b), x - a), lerp(tpx(a, b + 1), tpx(a + 1, b + 1), x - a), y - b); };

const FAR = new Float32Array(FAR_N * FAR_N), FU = FAR_SIZE / SCALE;
for (let j = 0; j < FAR_N; j++) for (let i = 0; i < FAR_N; i++) FAR[j * FAR_N + i] = (farLL(LAT0 - ((j + .5) / FAR_N - .5) * FAR_SIZE / MLAT, LON0 + ((i + .5) / FAR_N - .5) * FAR_SIZE / MLON) - BASE) / SCALE;
const farAt = (x, z) => { const a = clamp((x / FU + .5) * FAR_N - .5, 0, FAR_N - 1.001), b = clamp((z / FU + .5) * FAR_N - .5, 0, FAR_N - 1.001), i = Math.floor(a), j = Math.floor(b), k = j * FAR_N + i; return lerp(lerp(FAR[k], FAR[k + 1], a - i), lerp(FAR[k + FAR_N], FAR[k + FAR_N + 1], a - i), b - j); };

// H is in game units from here on. Cell (i,j) centre is at ((i+.5)/N-.5)*U
const H = new Float32Array(N * N), pos = (i) => ((i + .5) / N - .5) * U, idx = (x) => (x / U + .5) * N - .5;
if (cached) H.set(cached); else for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = (nearLL(LAT0 - pos(j) * SCALE / MLAT, LON0 + pos(i) * SCALE / MLON) - BASE) / SCALE;
const at = (x, z, A = H, n = N) => { const a = clamp((x / U + .5) * n - .5, 0, n - 1.001), b = clamp((z / U + .5) * n - .5, 0, n - 1.001), i = Math.floor(a), j = Math.floor(b), k = j * n + i; return lerp(lerp(A[k], A[k + 1], a - i), lerp(A[k + n], A[k + n + 1], a - i), b - j); };
const around = (x, z, r, f) => { const i0 = Math.max(0, Math.ceil(idx(x - r))), i1 = Math.min(N - 1, Math.floor(idx(x + r))), j0 = Math.max(0, Math.ceil(idx(z - r))), j1 = Math.min(N - 1, Math.floor(idx(z + r))); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(pos(i) - x, pos(j) - z); if (d <= r) f(j * N + i, d, i, j); } };

// 30 m data rounds off summits. Put the real height back.
const peaks = PEAKS.map(([name, ne, lat, lon, alt]) => {
  const [x, z] = llToU(lat, lon); let m = -1e9, mi = 0;
  around(x, z, 75, (k) => { if (H[k] > m) { m = H[k]; mi = k; } });
  const px = pos(mi % N), pz = pos(Math.floor(mi / N)), add = (alt - BASE) / SCALE - m, R = 95;
  if (!cached) around(px, pz, R, (k, d) => { H[k] += add * (1 - d / R) ** 2; });
  return { name, ne, alt, x: +px.toFixed(1), z: +pz.toFixed(1), y: +((alt - BASE) / SCALE).toFixed(1) };
});

// ---------------------------------------------------------------- 2. detail the satellites cannot see
if (!cached) time('rock structure');
const slopeOf = (A, i, j) => { const l = A[j * N + Math.max(0, i - 2)], r = A[j * N + Math.min(N - 1, i + 2)], u = A[Math.max(0, j - 2) * N + i], d = A[Math.min(N - 1, j + 2) * N + i]; return Math.hypot(r - l, d - u) / (4 * CELL); };
if (!cached) {
  const src = H.slice();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = pos(i), z = pos(j), s = slopeOf(src, i, j), steep = smooth(.45, 1.15, s), y = src[k];
    const wx = x + fbm(x / 60, z / 60, 3) * 22, wz = z + fbm(x / 60 + 9, z / 60 - 5, 3) * 22;
    let add = (ridged(wx / 58, wz / 58, 5) - .42) * 13 * steep + fbm(x / 17, z / 17, 4) * (.5 + 3.2 * steep);
    // cliff bands: tilted strata that stair-step on steep faces
    const band = 15, q = (y + x * .16 - z * .1 + fbm(x / 80, z / 80, 3) * 26) / band, f = q - Math.floor(q);
    add += (smooth(.32, .68, f) - f) * band * .55 * smooth(.7, 1.3, s);
    H[k] = y + add;
  }
}
if (!cached) time('erosion');
if (!cached) {
  // droplet erosion in cell units: carves gullies that follow the real slopes
  const D = 1700000, inertia = .06, G = 4, cap = 3.2, dep = .22, ero = .28, evap = .018, brush = [];
  let bs = 0; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const w = 2.6 - Math.hypot(x, y); if (w > 0) { brush.push([y * N + x, w]); bs += w; } } brush.forEach((b) => b[1] /= bs);
  for (let k = 0; k < N * N; k++) H[k] /= CELL;
  const src = H.slice(), LIM = 3.2;
  for (let n = 0; n < D; n++) {
    let x = 4 + rnd() * (N - 9), y = 4 + rnd() * (N - 9), dx = 0, dy = 0, v = 1, w = 1, sed = 0;
    for (let s = 0; s < 46; s++) {
      const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * N + i, a = H[k], b = H[k + 1], c = H[k + N], d = H[k + N + 1];
      const gx = (b - a) * (1 - fy) + (d - c) * fy, gy = (c - a) * (1 - fx) + (d - b) * fx, h = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
      dx = dx * inertia - gx * (1 - inertia); dy = dy * inertia - gy * (1 - inertia); const l = Math.hypot(dx, dy); if (l < 1e-5) break; dx /= l; dy /= l; x += dx; y += dy;
      if (x < 4 || y < 4 || x > N - 5 || y > N - 5) break;
      const i2 = x | 0, j2 = y | 0, u = x - i2, t = y - j2, m = j2 * N + i2, h2 = (H[m] * (1 - u) + H[m + 1] * u) * (1 - t) + (H[m + N] * (1 - u) + H[m + N + 1] * u) * t, dh = h2 - h;
      const C = Math.max(-dh, .01) * v * w * cap * .16;
      if (sed > C || dh > 0) { const q = dh > 0 ? Math.min(dh, sed) : (sed - C) * dep; sed -= q; H[k] += q * (1 - fx) * (1 - fy); H[k + 1] += q * fx * (1 - fy); H[k + N] += q * (1 - fx) * fy; H[k + N + 1] += q * fx * fy; }
      else { const q = Math.min((C - sed) * ero, -dh); for (const [o, bw] of brush) { const g = k + o, e = q * bw; if (src[g] - H[g] < LIM) { H[g] -= e; sed += e; } } }
      v = Math.sqrt(Math.max(.01, v * v - dh * G * .2)); if (v > 4) v = 4; w *= 1 - evap;
    }
  }
  for (let k = 0; k < N * N; k++) H[k] *= CELL;
  for (const old of fs.readdirSync(CACHE)) if (old.startsWith('eroded-')) fs.unlinkSync(path.join(CACHE, old));
  fs.writeFileSync(STAGE, Buffer.from(H.buffer));
}
// @stage-end

// ---------------------------------------------------------------- 3. rivers (flow accumulation on a half size grid)
time('rivers');
const M = 1024, MC = U / M, mpos = (i) => ((i + .5) / M - .5) * U, L = new Float32Array(M * M);
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const a = (j * 2) * N + i * 2; L[j * M + i] = (H[a] + H[a + 1] + H[a + N] + H[a + N + 1]) / 4; }
class Heap { constructor() { this.k = []; this.v = []; } get size() { return this.k.length; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, r = V[0], k = K.pop(), v = V.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; } return r; } }
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const down = new Int32Array(M * M).fill(-1), order = [], fill = L.slice(), acc = new Float32Array(M * M).fill((SIZE / M / 1000) ** 2);
{
  const seen = new Uint8Array(M * M), hp = new Heap();
  for (let i = 0; i < M; i++) for (const k of [i, (M - 1) * M + i, i * M, i * M + M - 1]) if (!seen[k]) { seen[k] = 1; hp.push(L[k], k); }
  while (hp.size) { const k = hp.pop(); order.push(k); const i = k % M, j = (k / M) | 0; for (const [a, b] of NB) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= M || y >= M) continue; const q = y * M + x; if (seen[q]) continue; seen[q] = 1; down[q] = k; fill[q] = Math.max(L[q], fill[k] + 1e-4); hp.push(fill[q], q); } }
  for (let n = order.length - 1; n >= 0; n--) { const k = order[n]; if (down[k] >= 0) acc[down[k]] += acc[k]; }
}
const rivers = [];
{
  const MIN = 17, isR = (k) => acc[k] > MIN && fill[k] * SCALE + BASE < 4900, used = new Uint8Array(M * M);
  const heads = []; for (let k = 0; k < M * M; k++) if (isR(k)) { let up = false; const i = k % M, j = (k / M) | 0; for (const [a, b] of NB) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < M && y < M && down[y * M + x] === k && isR(y * M + x)) up = true; } if (!up) heads.push(k); }
  heads.sort((a, b) => fill[b] - fill[a]);
  for (const h of heads) {
    let p = []; for (let k = h; k >= 0; k = down[k]) { p.push([mpos(k % M), mpos((k / M) | 0), L[k], acc[k]]); if (used[k]) break; used[k] = 1; }
    if (p.length < 14) continue;
    for (let it = 0; it < 6; it++) p = p.map((q, i) => i === 0 || i === p.length - 1 ? q : [(p[i - 1][0] + 2 * q[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * q[1] + p[i + 1][1]) / 4, q[2], q[3]]);
    let y = 1e9; const R = p.map(([x, z, , a]) => { y = Math.min(y - .004, at(x, z)); return [x, z, y, clamp(.42 * Math.sqrt(a), 1.7, 7)]; });
    for (let it = 0; it < 8; it++) for (let i = 1; i < R.length - 1; i++) R[i][2] = Math.min(R[i][2], (R[i - 1][2] + R[i][2] + R[i + 1][2]) / 3);
    rivers.push(R);
  }
}
console.log('  rivers', rivers.length, 'longest', Math.max(...rivers.map((r) => r.length)));
const riverD = new Float32Array(N * N).fill(1e9), riverY = new Float32Array(N * N);
const eachSeg = (P, f) => { for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL * .6))); for (let s = 0; s < n; s++) f(a.map((v, q) => lerp(v, b[q], s / n)), i - 1 + s / n); } };
for (const R of rivers) eachSeg(R, ([x, z, y, w]) => around(x, z, w / 2 + 16, (k, d) => { const e = d - w / 2; if (e < riverD[k]) { riverD[k] = e; riverY[k] = y; } }));
for (let k = 0; k < N * N; k++) if (riverD[k] < 16) { const e = riverD[k], bed = riverY[k] - 1.5; H[k] = Math.min(H[k], lerp(bed, Math.max(H[k], bed), smooth(-.4, 9, e)) + (e > 0 ? e * .12 : 0)); }

// ---------------------------------------------------------------- 4. the trek route
time('trail');
for (const p of PLACES) {
  [p.x, p.z] = llToU(p.lat, p.lon);
  if (p.summit) { // gentlest high point on the crest
    let m = 1e9; const [cx, cz] = [p.x, p.z]; around(cx, cz, 55, (k, d, i, j) => { const x = pos(i), z = pos(j), alt = H[k] * SCALE + BASE; let v = Math.abs(alt - 5620) * .05; for (let a = 0; a < 12; a++) for (const r of [6, 13]) v += Math.max(-6, H[k] - at(x + Math.cos(a / 12 * 6.283) * r, z + Math.sin(a / 12 * 6.283) * r) < -1 ? 9 : Math.abs(H[k] - at(x + Math.cos(a / 12 * 6.283) * r, z + Math.sin(a / 12 * 6.283) * r))) * .2; if (v < m) { m = v; p.x = x; p.z = z; } }); continue; }
  // nudge to the flattest spot nearby
  let best = 1e9; const [cx, cz] = [p.x, p.z];
  for (let dz = -30; dz <= 30; dz += 6) for (let dx = -30; dx <= 30; dx += 6) { const x = cx + dx, z = cz + dz, y = at(x, z); let v = 0, wet = 0; for (let a = 0; a < 12; a++) for (const r of [10, 24]) { const X = x + Math.cos(a / 12 * 6.283) * r, Z = z + Math.sin(a / 12 * 6.283) * r; v += (at(X, Z) - y) ** 2; const k = Math.round(idx(Z)) * N + Math.round(idx(X)); if (riverD[k] < 3) wet += 60; } v += wet + Math.hypot(dx, dz) * 3; if (v < best) { best = v; p.x = x; p.z = z; } }
}
// suspension bridge: look for the best pair of level, high banks across the gorge
const big = (() => {
  const [gx, gz] = llToU(...GORGE); let best = null, bs = -1e9;
  for (const R of rivers) for (let i = 4; i < R.length - 4; i++) {
    const [x, z, y] = R[i], off = Math.hypot(x - gx, z - gz); if (off > 190) continue;
    const fx = R[i + 4][0] - R[i - 4][0], fz = R[i + 4][1] - R[i - 4][1], base = Math.atan2(fz, fx) + Math.PI / 2;
    for (let da = -.5; da <= .5; da += .125) { const c = Math.cos(base + da), s = Math.sin(base + da);
      for (let p = 16; p <= 52; p += 2) for (let q = 16; q <= 52; q += 2) { const span = p + q; if (span < 48 || span > 84) continue;
        const ya = at(x + c * p, z + s * p), yb = at(x - c * q, z - s * q), h = Math.min(ya, yb) - y; let clear = 1e9;
        for (let t = .1; t < .95; t += .1) { const d = lerp(p, -q, t), deck = lerp(ya, yb, t) - 4 * t * (1 - t) * span * .06; clear = Math.min(clear, deck - at(x + c * d, z + s * d)); }
        const sa = Math.abs(at(x + c * (p + 5), z + s * (p + 5)) - ya) + Math.abs(at(x - c * (q + 5), z - s * (q + 5)) - yb);
        const v = Math.min(h, 27) * 1.2 - Math.abs(ya - yb) * 2 - (clear < .4 ? 30 : 0) - off * .05 - sa * .8; if (v > bs) { bs = v; best = { big: true, a: [x + c * p, ya, z + s * p], b: [x - c * q, yb, z - s * q], h }; } } } }
  const k = PLACES.find((p) => p.id === 'khumjung'), t = PLACES.find((p) => p.id === 'tengboche'), side = (e) => Math.hypot(e[0] - k.x, e[2] - k.z) - Math.hypot(e[0] - t.x, e[2] - t.z);
  if (side(best.a) > side(best.b)) [best.a, best.b] = [best.b, best.a]; return best;
})();
const L2 = new Float32Array(M * M), wetM = new Uint8Array(M * M), bank = new Float32Array(M * M);
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const a = (j * 2) * N + i * 2; L2[j * M + i] = (H[a] + H[a + 1] + H[a + N] + H[a + N + 1]) / 4; const rd = Math.min(riverD[a], riverD[a + 1], riverD[a + N], riverD[a + N + 1]); wetM[j * M + i] = rd < .5 ? 1 : 0; bank[j * M + i] = 1 - smooth(1, 13, rd); }
const steps = []; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const g = (a, b) => b ? g(b, a % b) : Math.abs(a); if ((x || y) && g(x, y) === 1) steps.push([x, y, Math.hypot(x, y) * MC]); }
function route(ax, az, bx, bz) {
  const m = (v) => clamp(Math.round((v / U + .5) * M - .5), 3, M - 4), s = m(az) * M + m(ax), e = m(bz) * M + m(bx), ei = e % M, ej = (e / M) | 0;
  const g = new Float32Array(M * M).fill(1e9), from = new Int32Array(M * M).fill(-1), done = new Uint8Array(M * M), hp = new Heap(); g[s] = 0; hp.push(0, s);
  while (hp.size) { const k = hp.pop(); if (k === e) break; if (done[k]) continue; done[k] = 1; const i = k % M, j = (k / M) | 0;
    for (const [dx, dy, d] of steps) { const x = i + dx, y = j + dy; if (x < 3 || y < 3 || x > M - 4 || y > M - 4) continue; const q = y * M + x; if (done[q]) continue;
      const mid = L2[((j + dy / 2) | 0) * M + ((i + dx / 2) | 0)], dh = Math.abs(L2[q] - L2[k]) + Math.abs(mid - (L2[q] + L2[k]) / 2) * .8, sl = dh / d, cross = Math.hypot(L2[q + 1] - L2[q - 1], L2[q + M] - L2[q - M]) / (2 * MC);
      const c = g[k] + d * (1 + (sl / .2) ** 2 + Math.max(0, cross - .5) * 1.6 + bank[q] * 2.2) + (wetM[q] ? 30 : 0); if (c < g[q]) { g[q] = c; from[q] = k; hp.push(c + Math.hypot(x - ei, y - ej) * MC, q); } } }
  const p = []; for (let k = e; k >= 0; k = from[k]) p.push([mpos(k % M), mpos((k / M) | 0)]); p.reverse(); p[0] = [ax, az]; p[p.length - 1] = [bx, bz]; return p;
}
const resample = (P, d) => { const o = [P[0].slice()]; let acc2 = 0; for (let i = 1; i < P.length; i++) { let a = P[i - 1]; const b = P[i]; let l = Math.hypot(b[0] - a[0], b[1] - a[1]); while (acc2 + l >= d) { const t = (d - acc2) / l; a = a.map((v, q) => lerp(v, b[q], t)); o.push(a.slice()); l = Math.hypot(b[0] - a[0], b[1] - a[1]); acc2 = 0; } acc2 += l; } o.push(P[P.length - 1].slice()); return o; };
const XY = (id) => { if (id === 'bridgeA') return [big.a[0], big.a[2]]; if (id === 'bridgeB') return [big.b[0], big.b[2]]; const p = PLACES.find((q) => q.id === id); return p ? [p.x, p.z] : llToU(...VIA[id]); };
const bridges = [big], trails = [];
for (const r of ROUTES) {
  let P = []; const marks = [];
  for (let i = 1; i < r.length; i++) { const s = route(...XY(r[i - 1]), ...XY(r[i])); if (i > 1) s.shift(); P.push(...s); marks.push(P.length - 1); }
  P = resample(P, 3); for (let it = 0; it < 10; it++) P = P.map((q, i) => i === 0 || i === P.length - 1 ? q : [(P[i - 1][0] + 2 * q[0] + P[i + 1][0]) / 4, (P[i - 1][1] + 2 * q[1] + P[i + 1][1]) / 4]);
  P = resample(P, 3);
  const wet = P.map(([x, z]) => at(x, z, riverD)); let Y = P.map(([x, z]) => at(x, z));
  // small log bridges where the route crosses a stream
  for (let i = 1; i < P.length - 1; i++) if (wet[i] < .4) {
    let a = i - 1, b = i; while (b < P.length - 2 && wet[b] < .4) b++;
    for (let n = 0; n < 5 && a > 1 && wet[a] < 2.2; n++) a--; for (let n = 0; n < 5 && b < P.length - 2 && wet[b] < 2.2; n++) b++;
    const ry = Math.max(at(P[i][0], P[i][1], riverY), at(P[b - 1][0], P[b - 1][1], riverY)), ya = Math.max(Y[a], ry + 1.5), yb = Math.max(Y[b], ry + 1.5);
    bridges.push({ big: false, a: [P[a][0], ya, P[a][1]], b: [P[b][0], yb, P[b][1]], h: Math.min(ya, yb) - ry, t: trails.length, i0: a, i1: b });
    for (let q = a; q <= b; q++) { const t = (q - a) / (b - a); P[q] = [lerp(P[a][0], P[b][0], t), lerp(P[a][1], P[b][1], t)]; Y[q] = lerp(ya, yb, t); }
    i = b;
  }
  for (let it = 0; it < 26; it++) Y = Y.map((y, i) => i === 0 || i === Y.length - 1 ? y : (Y[i - 1] + 2 * y + Y[i + 1]) / 4);
  const len = P.reduce((s, p, i) => i ? s + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0, 0), mx = Math.max(...Y.map((y, i) => i ? Math.abs(y - Y[i - 1]) / 3 : 0));
  console.log(`  ${r[0]} -> ${r.at(-1)}: ${len.toFixed(0)} units, ${P.length} points, steepest ${(Math.atan(mx) * 57.3).toFixed(0)} deg`);
  trails.push(P.map((p, i) => [p[0], p[1], Y[i]]));
}
console.log('  bridges', bridges.map((b) => `${b.big ? 'SUSPENSION' : 'log'} ${Math.hypot(b.a[0] - b.b[0], b.a[2] - b.b[2]).toFixed(0)}u h${b.h.toFixed(1)}`).join(', '));

// flatten a walkable bench along each trail
const onBridge = (t, i) => bridges.some((b) => b.t === t && i > b.i0 + .2 && i < b.i1 - .2);
const trailD = new Float32Array(N * N).fill(1e9), trailY = new Float32Array(N * N);
trails.forEach((P, t) => eachSeg(P, ([x, z, y], s) => { if (onBridge(t, s)) return; around(x, z, 11, (k, d) => { if (d < trailD[k]) { trailD[k] = d; trailY[k] = y; } }); }));
const benchTrails = () => { for (let k = 0; k < N * N; k++) if (trailD[k] < 11 && riverD[k] > .2) H[k] = lerp(trailY[k], H[k], smooth(1.7, 9.5, trailD[k])); };
benchTrails();

// ---------------------------------------------------------------- 5. villages
time('villages');
const buildings = [], pads = [];
const nearTrail = (x, z) => { let b = 1e9, bi = null; trails.forEach((P) => P.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < b) { b = d; bi = [P, i]; } })); return [b, bi]; };
const free = (x, z, r) => buildings.every((b) => Math.hypot(b.x - x, b.z - z) > r + b.r) && at(x, z, riverD) > r + 1.5;
const grad = (x, z, e = 7) => [(at(x + e, z) - at(x - e, z)) / (2 * e), (at(x, z + e) - at(x, z - e)) / (2 * e)];
function place(p, t, w, d, tries, test) {
  // keeps the best scoring spot. Front of a building is +z in its own space.
  const r = Math.hypot(w, d) / 2; let best = null, bs = 1e9;
  for (let n = 0; n < tries; n++) {
    const a = rnd() * 6.283, q = Math.sqrt(rnd()) * p.r, x = p.x + Math.cos(a) * q, z = p.z + Math.sin(a) * q; if (!free(x, z, r + 1)) continue;
    const [td, ti] = nearTrail(x, z); if (td < r + 1.6) continue;
    const [gx, gz] = grad(x, z), s = Math.hypot(gx, gz); if (s > .62) continue;
    const v = test(q, td, s); if (v < bs) { bs = v; const T = ti[0][ti[1]]; const face = s > .12 ? Math.atan2(-gx, -gz) : Math.atan2(T[0] - x, T[1] - z); best = { p: p.id, t, x, z, w, d, r, a: face }; }
  }
  if (!best) return null;
  best.y = at(best.x, best.z); buildings.push(best); pads.push(best); return best;
}
for (const p of PLACES) {
  p.y = at(p.x, p.z); if (p.summit) continue;
  if (p.camp) { // expedition tents on the glacier
    for (let n = 0; n < 17; n++) place(p, n < 2 ? 'mess' : 'tent', n < 2 ? 6 : 3, n < 2 ? 4 : 3, 40, (q, td) => q * .5 + rnd() * 10); continue; }
  if (p.gompa) place(p, p.gompa === 2 ? 'monastery' : 'gompa', p.gompa === 2 ? 17 : 11, p.gompa === 2 ? 13 : 9, 900, (q, td, s) => q * .6 + s * 60 + Math.abs(td - 15));
  place(p, 'lodge', 10, 7.4, 900, (q, td, s) => q * .4 + s * 40 + Math.abs(td - 8) * 2);
  if (p.id !== 'dughla') place(p, 'chorten', 5, 5, 600, (q, td, s) => q * .3 + s * 20 + Math.abs(td - 6) * 2);
  for (let n = 0; n < p.houses; n++) place(p, 'house', 6.5 + rnd() * 4, 5 + rnd() * 1.4, 60, (q, td, s) => q * .35 + s * 16 + rnd() * 12);
}
console.log('  buildings', buildings.length);
for (const b of pads) around(b.x, b.z, b.r + 7, (k, d) => { if (trailD[k] < 1.7) return; const f = smooth(b.r * .94 + .5, b.r + 6.5, d); H[k] = lerp(b.y, H[k], Math.max(f, 1 - smooth(1.4, 3.4, trailD[k]))); });
for (const p of PLACES) if (p.summit) { around(p.x, p.z, 27, (k, d) => { if (trailD[k] < 1.7 && d > 9) return; H[k] = lerp(p.y, H[k], smooth(7.5, 27, d)); }); }
for (const b of buildings) b.y = at(b.x, b.z);

// ---------------------------------------------------------------- 6. blend the border into the backdrop, bake masks
time('masks');
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const e = Math.min(i, j, N - 1 - i, N - 1 - j); if (e < 90) { const k = j * N + i; H[k] = lerp(farAt(pos(i), pos(j)), H[k], smooth(2, 90, e)); } }
const K = 1024, masks = new Uint8Array(K * K * 4), KC = U / K, KH = new Float32Array(K * K);
for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { const a = (j * 2) * N + i * 2; KH[j * K + i] = (H[a] + H[a + 1] + H[a + N] + H[a + N + 1]) / 4; }
const gl = GLACIER.map(([a, b]) => llToU(a, b)), glD = new Float32Array(N * N).fill(1e9);
eachSeg(gl, ([x, z]) => around(x, z, 110, (k, d) => { if (d < glD[k]) glD[k] = d; }));
const padD = new Float32Array(N * N).fill(1e9); for (const b of pads) around(b.x, b.z, b.r + 6, (k, d) => { padD[k] = Math.min(padD[k], d - b.r); });
const DIRS = Array.from({ length: 16 }, (_, a) => [Math.cos(a / 16 * 6.28319), Math.sin(a / 16 * 6.28319)]);
for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
  const k = j * K + i, h = KH[k]; let vis = 0;
  for (const [dx, dz] of DIRS) { let t = 0; for (let s = 1, q = 1; s < 90; s = Math.ceil(s * 1.35) , q++) { const x = i + Math.round(dx * s), y = j + Math.round(dz * s); if (x < 0 || y < 0 || x >= K || y >= K) break; t = Math.max(t, (KH[y * K + x] - h) / (s * KC)); } const sn = t / Math.sqrt(1 + t * t); vis += 1 - sn; }
  const a = (j * 2) * N + i * 2, avg = (A) => (A[a] + A[a + 1] + A[a + N] + A[a + N + 1]) / 4;
  const alt = h * SCALE + BASE, sl = slopeOf(H, i * 2, j * 2), q = k * 4;
  masks[q] = 255 * Math.max(1 - smooth(.8, 3.6, avg(trailD)), .75 * (1 - smooth(-1.5, 4, avg(padD))));
  masks[q + 1] = 255 * (1 - smooth(0, 7, avg(riverD)));
  masks[q + 2] = 255 * clamp(vis / 16, 0, 1);
  masks[q + 3] = 255 * Math.max((1 - smooth(48, 82, avg(glD) + fbm(i / 9, j / 9, 3) * 22)) * (1 - smooth(.75, 1.4, sl)) * smooth(4550, 4720, alt), smooth(5000, 5250, alt) * (1 - smooth(.2, .42, sl)) * .8);
}

// ---------------------------------------------------------------- 7. write files
time('writing');
const enc16 = (A, n) => { let a = 1e9, b = -1e9; for (const v of A) { a = Math.min(a, v); b = Math.max(b, v); } const px = new Uint8Array(n * n * 2); for (let k = 0; k < n * n; k++) { const v = Math.round((A[k] - a) / (b - a) * 65535); px[k * 2] = v >> 8; px[k * 2 + 1] = v & 255; } return [encodePNG(n, n, 1, 16, px), +a.toFixed(5), +b.toFixed(5)]; };
const [hp, h0, h1] = enc16(H, N), [fp, f0, f1] = enc16(FAR, FAR_N), r1 = (v) => +v.toFixed(1), r2 = (v) => +v.toFixed(2);
fs.writeFileSync(path.join(OUT, 'height.png'), hp); fs.writeFileSync(path.join(OUT, 'far.png'), fp); fs.writeFileSync(path.join(OUT, 'masks.png'), encodePNG(K, K, 4, 8, masks));
const world = {
  scale: SCALE, base: BASE, size: U, near: [h0, h1], farSize: FU, far: [f0, f1], centre: [LAT0, LON0],
  places: PLACES.map((p) => ({ id: p.id, name: p.name, ne: p.ne, x: r1(p.x), z: r1(p.z), y: r1(at(p.x, p.z)), r: p.r })), peaks,
  buildings: buildings.map((b) => ({ p: b.p, t: b.t, x: r2(b.x), y: r2(b.y), z: r2(b.z), w: r2(b.w), d: r2(b.d), a: r2(b.a) })),
  bridges: bridges.map((b) => ({ big: !!b.big, a: b.a.map(r2), b: b.b.map(r2) })),
  trails: trails.map((P) => P.map((p) => p.map(r1)).flat()), rivers: rivers.map((R) => R.map((p) => [r1(p[0]), r1(p[1]), r2(p[2]), r1(p[3])]).flat()),
};
fs.writeFileSync(path.join(OUT, 'world.json'), JSON.stringify(world));
for (const f of ['height.png', 'far.png', 'masks.png', 'world.json']) console.log('  ' + f, (fs.statSync(path.join(OUT, f)).size / 1e6).toFixed(2) + ' MB');

if (process.argv[2]) { // optional preview image
  const px = new Uint8Array(N * N * 3), dot = (x, z, r, c) => around(x, z, r, (k) => px.set(c, k * 3));
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i, dx = (H[k + 1] - H[k - 1]) / (2 * CELL), dy = (H[k + N] - H[k - N]) / (2 * CELL), s = 30 + Math.max(0, (dx * .6 + dy * .6 + .55) / Math.hypot(dx, dy, 1)) * 225, m = ((j >> 1) * K + (i >> 1)) * 4, g = masks[m + 3] / 255; px[k * 3] = Math.min(255, s * (1 - g * .25)); px[k * 3 + 1] = Math.min(255, s * (1 - g * .1)); px[k * 3 + 2] = Math.min(255, s); if (riverD[k] < 0) px.set([40, 120, 255], k * 3); }
  trails.forEach((P) => eachSeg(P, ([x, z]) => dot(x, z, 1.6, [255, 170, 0]))); buildings.forEach((b) => dot(b.x, b.z, b.r * .7, b.t === 'lodge' ? [0, 255, 90] : [255, 30, 60])); bridges.forEach((b) => eachSeg([[b.a[0], b.a[2]], [b.b[0], b.b[2]]], ([x, z]) => dot(x, z, 2, [255, 0, 255])));
  fs.writeFileSync(process.argv[2], encodePNG(N, N, 3, 8, px));
}
time('done');
