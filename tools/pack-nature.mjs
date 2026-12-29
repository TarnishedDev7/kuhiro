// Packs the baked trees, bushes and rocks into a few small files.
//   node tools/pack-nature.mjs <folder with the baked pieces> --npm <folder with sharp in node_modules>
// A baked piece is <name>.json (mesh), <name>_c.png (colour) and <name>_a.png (what is solid).
// Written: assets/tex/<set>.jpg + <set>_a.png (colour and alpha, put together again while loading), assets/models/<set>.glb (meshes without pictures)
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2), SRC = argv[0], NPM = argv[argv.indexOf('--npm') + 1], ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(path.join(path.resolve(NPM), 'x.js'))('sharp'), TEX = path.join(ROOT, 'assets/tex'), MODELS = path.join(ROOT, 'assets/models');

// Each set is one picture. twigs: below 1 thin ones stay visible when the picture gets smaller. The numbers say how sharp a piece is compared with the others (two numbers: across and up), the size of the picture decides the rest.
const SETS = {
  tree_dead: { size: [1024, 1024], quality: 86, twigs: 0.6, list: { dead_a: [1, 1.45], dead_b: [1, 1.6], dead_c: [1, 1.45] } },
  tree_pale: { size: [1024, 1024], quality: 86, twigs: 0.6, list: { dead_f: 1, birch_b: 1, stick_a: 1, stick_b: 1, stick_c: 1, plate: 0.85 } },
  tree_green: { size: [1024, 1024], quality: 86, list: { juniper_a: 1, juniper_b: 1, juniper_c: 1 } },
  tree_wood: { size: [1024, 1024], quality: 86, list: { fir_a: 1, fir_b: 1, rhodo_a: 1.1 } },
  plant_low: { size: [1024, 512], quality: 88, list: { mat_a: 1, mat_b: 1, scrub_a: 1.1, scrub_b: 1.05, grass_a: 1.15, grass_b: 1.1, grass_c: 1.1 } },
  rock_set: { size: [1024, 1024], quality: 88, solid: true, list: { rock_a: 1, rock_b: 1, rock_c: 1, rock_d: 1, rock_e: 1, rock_f: 1.05, flint: 1.1, rock_a_far: 0.75, rock_b_far: 0.75, rock_c_far: 0.75, rock_d_far: 0.75, rock_e_far: 0.75, rock_f_far: 0.8, flint_far: 0.85, rock_a_tiny: 0.8, rock_b_tiny: 0.8, rock_c_tiny: 0.8, rock_d_tiny: 0.8, rock_e_tiny: 0.8, chip: 1, stone_a: 1 } },
};
const FILES = { tree_kit: ['tree_dead', 'tree_pale', 'tree_green', 'tree_wood'], plant_kit: ['plant_low'], rock_kit: ['rock_set'] };
const FAR = { size: [1024, 512], tall: 124, low: 60, list: ['dead_a', 'dead_b', 'dead_c', 'dead_f', 'birch_b', 'juniper_a', 'juniper_b', 'juniper_c', 'fir_a', 'fir_b', 'rhodo_a', 'mat_a', 'mat_b', 'scrub_a', 'scrub_b'] }; // small pictures of whole plants from two sides
const PAD = 4; // pixels between the pieces

const lin = new Float32Array(256).map((_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4)), gam = (x) => Math.max(0, Math.min(255, Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055))));
const raw = async (f, ch) => { const { data, info } = await sharp(f).removeAlpha().toColourspace(ch === 1 ? 'b-w' : 'srgb').raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height, ch: info.channels }; };

// ---- pictures: linear light, five numbers a pixel: r g b (times known), known, solid
async function read(name) {
  const mesh = JSON.parse(fs.readFileSync(path.join(SRC, name + '.json'))), c = await raw(path.join(SRC, name + '_c.png'), 3), a = await raw(path.join(SRC, name + '_a.png'), 1), px = new Float32Array(c.w * c.h * 5);
  for (let i = 0; i < c.w * c.h; i++) { const r = c.data[i * c.ch], g = c.data[i * c.ch + 1], b = c.data[i * c.ch + 2]; if (r + g + b === 0) continue; px[i * 5] = lin[r]; px[i * 5 + 1] = lin[g]; px[i * 5 + 2] = lin[b]; px[i * 5 + 3] = 1; px[i * 5 + 4] = a.data[i * a.ch] / 255; }
  return { name, mesh, px, w: c.w, h: c.h };
}
function shrink(px, W, H, w, h) { // every new pixel is the mean of what it covers
  const run = (src, n, m, lines, step, line) => { const out = new Float32Array(m * lines * 5), k = n / m; for (let i = 0; i < m; i++) { const a = i * k, b = Math.min(n, a + k); for (let j = Math.floor(a); j < b - 1e-6; j++) { const f = (Math.min(b, j + 1) - Math.max(a, j)) / k; for (let l = 0; l < lines; l++) { const s = (j * step + l * line) * 5, o = (step === 1 ? l * m + i : i * lines + l) * 5; for (let c = 0; c < 5; c++) out[o + c] += src[s + c] * f; } } } return out; };
  return run(run(px, W, w, H, 1, W), H, h, w, w, 1);
}
function fill(px, w, h) { // carry the colours on into the empty parts, so small versions of the picture get no dark seams
  if (w <= 1 && h <= 1) return px; const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), low = shrink(px, w, h, W, H); fill(low, W, H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 5, k = px[o + 3]; if (k > 0.999) continue; const q = (Math.min(H - 1, Math.floor(y * H / h)) * W + Math.min(W - 1, Math.floor(x * W / w))) * 5, f = low[q + 3] || 1; for (let c = 0; c < 3; c++) px[o + c] += (1 - k) * low[q + c] / f; px[o + 3] = 1; }
  return px;
}
// ---- places in the picture: always the lowest free corner
function place(tiles, W, H) {
  let free = [[0, 0, W, H]]; const all = [...tiles].sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  for (const t of all) {
    const w = t.w + PAD, h = t.h + PAD; let best = null; for (const f of free) if (f[2] >= w && f[3] >= h) { const s = Math.min(f[2] - w, f[3] - h) * 4096 + Math.max(f[2] - w, f[3] - h); if (!best || s < best.s) best = { s, x: f[0], y: f[1] }; } if (!best) return false; t.x = best.x; t.y = best.y; const next = [];
    for (const [x, y, a, b] of free) { if (t.x >= x + a || t.x + w <= x || t.y >= y + b || t.y + h <= y) { next.push([x, y, a, b]); continue; } if (t.x > x) next.push([x, y, t.x - x, b]); if (t.x + w < x + a) next.push([t.x + w, y, x + a - t.x - w, b]); if (t.y > y) next.push([x, y, a, t.y - y]); if (t.y + h < y + b) next.push([x, t.y + h, a, y + b - t.y - h]); }
    free = next.filter((f, i) => !next.some((g, j) => i !== j && f[0] >= g[0] && f[1] >= g[1] && f[0] + f[2] <= g[0] + g[2] && f[1] + f[3] <= g[1] + g[3] && (j < i || f.join() !== g.join())));
  }
  return true;
}
async function write(name, tiles, [W, H], { quality, solid, twigs = 0.8 }) {
  const c = Buffer.alloc(W * H * 3, 96), a = Buffer.alloc(W * H);
  for (const t of tiles) for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const s = (y * t.w + x) * 5, o = (t.y + y) * W + t.x + x; for (let k = 0; k < 3; k++) c[o * 3 + k] = gam(t.px[s + k]); a[o] = Math.round(255 * Math.min(1, t.px[s + 4] ** twigs)); }
  await sharp(c, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(path.join(TEX, name + '.jpg'));
  if (!solid) await sharp(a, { raw: { width: W, height: H, channels: 1 } }).png({ palette: true, colours: 16, dither: 0, compressionLevel: 9 }).toFile(path.join(TEX, name + '_a.png'));
}

// ---- a whole plant as a small picture: triangles drawn by hand, four by four samples a pixel
function portrait(p, side, px) {
  const { pos, uv, idx } = p.mesh, N = 4, X = (i) => (side ? -pos[i * 3 + 2] : pos[i * 3]), D = (i) => (side ? pos[i * 3] : pos[i * 3 + 2]), Y = (i) => pos[i * 3 + 1]; let x0 = 1e9, x1 = -1e9, y1 = -1e9; for (const i of idx) { x0 = Math.min(x0, X(i)); x1 = Math.max(x1, X(i)); y1 = Math.max(y1, Y(i)); }
  const y0 = 0, k = px / Math.max(x1 - x0, y1 - y0), w = Math.ceil((x1 - x0) * k) + 2, h = Math.ceil((y1 - y0) * k) + 1, W = w * N, H = h * N, z = new Float32Array(W * H).fill(-1e9), out = new Float32Array(W * H * 5), q = k * N, sx = (i) => (X(i) - x0) * q + N, sy = (i) => (y1 - Y(i)) * q + N;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]], ax = sx(a), ay = sy(a), bx = sx(b), by = sy(b), cx = sx(c), cy = sy(c), ar = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(ar) < 1e-6) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(H - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.max(ax, bx, cx)); x++) {
      const u = ((x + 0.5 - ax) * (cy - ay) - (cx - ax) * (y + 0.5 - ay)) / ar, v = ((bx - ax) * (y + 0.5 - ay) - (x + 0.5 - ax) * (by - ay)) / ar; if (u < 0 || v < 0 || u + v > 1) continue; const s = 1 - u - v, d = D(a) * s + D(b) * u + D(c) * v, o = y * W + x; if (d < z[o]) continue;
      const tu = uv[a * 2] * s + uv[b * 2] * u + uv[c * 2] * v, tv = 1 - (uv[a * 2 + 1] * s + uv[b * 2 + 1] * u + uv[c * 2 + 1] * v), i = (Math.min(p.h - 1, Math.max(0, Math.floor(tv * p.h))) * p.w + Math.min(p.w - 1, Math.max(0, Math.floor(tu * p.w)))) * 5; if (p.px[i + 4] < 0.35) continue; z[o] = d; for (let e = 0; e < 3; e++) out[o * 5 + e] = p.px[i + e]; out[o * 5 + 3] = out[o * 5 + 4] = 1;
    }
  }
  const small = shrink(out, W, H, w, h); for (let i = 4; i < small.length; i += 5) small[i] = small[i] ** 0.72; // twigs thinner than a pixel
  return { name: p.name, side, px: fill(small, w, h), w, h, box: [x0 - 1 / k, x1 + 1 / k, y1 + 1 / k - h / k, y1 + 1 / k] };
}

// ---- meshes
function glb(meshes, extras) {
  const bin = [], views = [], acc = [], add = (arr, type, componentType, target, o = {}) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), off = bin.reduce((s, q) => s + q.length, 0); views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target, ...(o.stride ? { byteStride: o.stride } : {}) }); bin.push(b, Buffer.alloc((4 - (b.length % 4)) % 4)); acc.push({ bufferView: views.length - 1, componentType, count: o.count, type, ...(o.normalized ? { normalized: true } : {}), ...(o.min ? { min: o.min, max: o.max } : {}) }); return acc.length - 1; };
  const list = meshes.map(({ name, mesh, uv }) => {
    const n = mesh.pos.length / 3, P = new Float32Array(mesh.pos), N = new Int8Array(n * 4), T = new Uint16Array(n * 2), M = new Float32Array(n * 3), min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { N[i * 4 + k] = Math.round(mesh.nor[i * 3 + k] * 127); min[k] = Math.min(min[k], P[i * 3 + k]); max[k] = Math.max(max[k], P[i * 3 + k]); } const [u, v] = uv(mesh.uv[i * 2], mesh.uv[i * 2 + 1]); T[i * 2] = Math.round(u * 65535); T[i * 2 + 1] = Math.round(v * 65535); if (mesh.ext[i * 2] < 0) M.set([1, 0, mesh.ext[i * 2 + 1]], i * 3); else M.set([mesh.ext[i * 2] - 50, mesh.ext[i * 2 + 1], -1], i * 3); }
    return { name, primitives: [{ attributes: { POSITION: add(P, 'VEC3', 5126, 34962, { count: n, min, max }), NORMAL: add(N, 'VEC3', 5120, 34962, { count: n, stride: 4, normalized: true }), TEXCOORD_0: add(T, 'VEC2', 5123, 34962, { count: n, normalized: true }), _MORE: add(M, 'VEC3', 5126, 34962, { count: n }) }, indices: add(new Uint16Array(mesh.idx), 'SCALAR', 5123, 34963, { count: mesh.idx.length }) }] }; // _MORE: place on the bark picture and -1, or brightness, 0 and how far a twig swings
  });
  const body = Buffer.concat(bin), json = { asset: { version: '2.0' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], extras, scene: 0, scenes: [{ nodes: list.map((_, i) => i) }], nodes: list.map((m, i) => ({ name: m.name, mesh: i })), meshes: list, accessors: acc, bufferViews: views, buffers: [{ byteLength: body.length }] };
  const j = Buffer.from(JSON.stringify(json)), J = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]), head = Buffer.alloc(20), mid = Buffer.alloc(8); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + J.length + body.length, 8); head.writeUInt32LE(J.length, 12); head.write('JSON', 16); mid.writeUInt32LE(body.length, 0); mid.write('BIN\0', 4); return Buffer.concat([head, J, mid, body]);
}

const pieces = {}, rects = {}, sizes = [];
for (const [set, S] of Object.entries(SETS)) {
  const list = await Promise.all(Object.keys(S.list).map(read)); let lo = 0.1, hi = 1.2; const fit = (k) => { for (const p of list) { const [a, b] = [S.list[p.name]].flat(), f = (q) => Math.min(1, k * q); p.tw = Math.max(8, Math.round(p.w * f(a))); p.th = Math.max(8, Math.round(p.h * f(b ?? a))); } const t = list.map((p) => ({ p, w: p.tw, h: p.th })); return place(t, ...S.size) && t; };
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (fit(m)) lo = m; else hi = m; }
  const tiles = fit(lo); for (const t of tiles) { t.px = fill(shrink(t.p.px, t.p.w, t.p.h, t.w, t.h), t.w, t.h); pieces[t.p.name] = t.p; rects[t.p.name] = [t.x / S.size[0], 1 - (t.y + t.h) / S.size[1], (t.x + t.w) / S.size[0], 1 - t.y / S.size[1]]; } // u0 v0 u1 v1, v runs up
  await write(set, tiles, S.size, S); sizes.push(`${set} ${lo.toFixed(2)}`);
}
const far = FAR.list.flatMap((n) => [0, 1].map((side) => portrait(pieces[n], side, /^(mat|scrub)/.test(n) ? FAR.low : FAR.tall))); if (!place(far, ...FAR.size)) throw new Error('the far picture is too small'); await write('plant_far', far, FAR.size, { quality: 86 });
const farBook = {}; for (const f of far) (farBook[f.name] ||= [])[f.side] = { uv: [f.x / FAR.size[0], 1 - (f.y + f.h) / FAR.size[1], (f.x + f.w) / FAR.size[0], 1 - f.y / FAR.size[1]].map((v) => +v.toFixed(5)), box: f.box.map((v) => +v.toFixed(3)) };
for (const [file, sets] of Object.entries(FILES)) {
  const names = sets.flatMap((s) => Object.keys(SETS[s].list)), grass = {}; for (const n of names.filter((q) => q.startsWith('grass'))) { const { pos } = pieces[n].mesh, xs = [], ys = []; for (let i = 0; i < pos.length; i += 3) { xs.push(pos[i]); ys.push(pos[i + 1]); } grass[n] = { uv: rects[n].map((v) => +v.toFixed(5)), w: +(Math.max(...xs) - Math.min(...xs)).toFixed(3), h: +(Math.max(...ys) - Math.min(...ys)).toFixed(3) }; }
  fs.writeFileSync(path.join(MODELS, file + '.glb'), glb(names.filter((n) => !n.startsWith('grass')).map((n) => { const [a, b, c, d] = rects[n]; return { name: n, mesh: pieces[n].mesh, uv: (u, v) => [a + u * (c - a), b + v * (d - b)] }; }), file === 'plant_kit' ? { grass, far: farBook } : {}));
}
// bark and rock close up: only the light and dark of the photo, around a middle grey
async function relief(from, to, k) { const S = 256, get = async (blur) => { let q = sharp(from).resize(S, S).greyscale(); if (blur) q = q.blur(blur); return raw(await q.png().toBuffer(), 1); }, a = await get(0), b = await get(20), o = Buffer.alloc(S * S); for (let i = 0; i < o.length; i++) o[i] = Math.max(20, Math.min(235, 128 + (a.data[i * a.ch] - b.data[i * b.ch]) * k)); await sharp(o, { raw: { width: S, height: S, channels: 1 } }).jpeg({ quality: 80 }).toFile(path.join(TEX, to)); }
await relief(path.join(SRC, 'bark9.jpg'), 'tree_bark.jpg', 1.15); await relief(path.join(TEX, 'wall_rock.jpg'), 'rock_grain.jpg', 1.5);
// ---- where the scans come from
const USED = { 'tree_* (dead trees, junipers)': ['island_tree_01', 'island_tree_02', 'island_tree_03'], 'tree_* (birch)': ['tree_small_02'], 'tree_* (firs)': ['fir_sapling_medium'], 'tree_* (rhododendron)': ['searsia_lucida'], 'tree_* (sticks)': ['dry_branches_medium_01'], 'tree_* (root plate)': ['root_cluster_01'], 'plant_* (bushes)': ['wild_rooibos_bush'], 'plant_* (grass)': ['grass_medium_01', 'grass_medium_02'], 'rock_*': ['boulder_01', 'namaqualand_boulder_02', 'namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_05', 'namaqualand_boulder_06', 'stone_01'] };
const book = path.join(ROOT, 'assets/CREDITS.txt'); let text = fs.readFileSync(book, 'utf8'); for (const [what, ids] of Object.entries(USED)) for (const id of ids) { const line = `model ${what} - Poly Haven "${id}" - CC0 public domain - https://polyhaven.com/a/${id}`; if (!text.includes(line)) text = text.trimEnd() + '\n' + line + '\n'; }
{ const line = 'texture tree_bark - ambientCG "Bark009" - CC0 public domain - https://ambientcg.com/view?id=Bark009'; if (!text.includes(line)) text = text.trimEnd() + '\n' + line + '\n'; } fs.writeFileSync(book, text);
const made = [...Object.keys(SETS).flatMap((s) => [`tex/${s}.jpg`, `tex/${s}_a.png`]), 'tex/plant_far.jpg', 'tex/plant_far_a.png', 'tex/tree_bark.jpg', 'tex/rock_grain.jpg', ...Object.keys(FILES).map((f) => `models/${f}.glb`)].map((f) => path.join(ROOT, 'assets', f)).filter((f) => fs.existsSync(f)); let sum = 0;
for (const f of made) { const n = fs.statSync(f).size; sum += n; sizes.push(`${path.basename(f)} ${(n / 1024).toFixed(0)}K`); } console.log(sizes.join(', ') + `, all ${(sum / 1048576).toFixed(2)} MB`);
