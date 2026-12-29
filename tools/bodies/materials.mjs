// The surfaces of the figures: skin, fur, cloth, wraps, rope, hats, aprons. Each one returns a function for bake().
// All of them start from photos; noise is only used to move dirt, wear and stains around.
import { BI, BONES } from './human.mjs';
import { Photo, clamp, lerp, step, lum, cloud, noise } from './paint.mjs';
const N = BONES.length, DUST = [0.42, 0.36, 0.29];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const gauss = (d, r) => Math.exp(-((d / r) ** 2));
const hash = (n, s = 0) => { const v = Math.sin(n * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };

// A normal map turned into light and shade: brighter where a fold faces up or stands out, darker in the valleys.
export function relief(map, up = 1.5, hollow = 2.2, r = 2) {
  const { w, h, c, d } = map, out = Buffer.alloc(w * h), at = (x, y, j) => d[(((y + h) % h) * w + ((x + w) % w)) * c + j] / 255 - 0.5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.round(clamp(0.5 + at(x, y, 1) * up * 0.5 + at(x, y, 0) * up * 0.12 + (at(x + r, y, 0) - at(x - r, y, 0) + at(x, y - r, 1) - at(x, y + r, 1)) * hollow * 0.5) * 255);
  return new Photo(out, w, h, 1);
}
// one material over another where mask(ctx) is above zero
export const layers = (base, ...list) => (x) => { let c = base(x); for (const [mask, paint] of list) { const m = mask(x); if (m > 0.002) c = m > 0.995 ? paint(x) : mix(c, paint(x), m); } return c; };
export const bones = (...names) => { const ids = names.map((n) => BI[n]); return (w) => { let s = 0; for (const i of ids) s += w[i]; return s; }; };
export const side = (n) => [n + 'L', n + 'R'];
// flat picture coordinates on whichever plane the surface faces most
const plane = (p, n, k) => { const a = Math.abs(n[0]), b = Math.abs(n[1]), c = Math.abs(n[2]); return a > b && a > c ? [p[2] * k, p[1] * k] : b > c ? [p[0] * k, p[2] * k] : [p[0] * k, p[1] * k]; };

// tint: colour; weave: photo of the fabric, one repeat every size metres; folds: relief picture or painted folds in the garment's own layout
export function cloth({ tint, weave, size = 0.4, grain = 0.7, folds = null, depth = 1, pic = null, own = 0, level = 0, seed = 1, dust = 0.5, dustTop = 0.8, worn = 0.4, ao = 0.36, extra = null, patches = null }) {
  const a = [0, 0, 0, 1], b = [0, 0, 0, 1], wm = weave ? lum(weave.mean()) : 1, pm = pic ? level || lum(pic.mean()) : 1, pale = mix(tint, [0.5, 0.48, 0.45], 0.45);
  return (x) => {
    const p = x.p; let l = 1; if (pic) { pic.at(x.u, x.v, a); l *= clamp(1 + (lum(a) / pm - 1) * own, 0.3, 1.9); } if (folds) { folds.at(x.u, x.v, a); l *= clamp(1 + (a[0] - 0.5) * 2 * depth, 0.25, 1.9); }
    if (weave) { const q = plane(p, x.n, 1 / size); weave.at(q[0] + seed * 0.37, q[1], b); l *= 1 + (lum(b) / wm - 1) * grain; }
    const big = cloud(p, 4.2, 3, seed), mid = cloud(p, 17, 3, seed + 5), fine = cloud(p, 60, 2, seed + 9); l *= lerp(0.74, 1.2, big) * lerp(0.86, 1.12, mid);
    let base = tint, k = 1; if (patches) for (const q of patches) { const d = [p[0] - q.at[0], p[1] - q.at[1]], c = Math.cos(q.turn || 0), s = Math.sin(q.turn || 0), u = (d[0] * c + d[1] * s) / q.w, v = (d[1] * c - d[0] * s) / q.h; if (x.n[2] * (q.back ? -1 : 1) < 0.15) continue; const m = Math.max(Math.abs(u), Math.abs(v)) + (fine - 0.5) * 0.12; if (m < 0.5) { base = q.tint; k = m > 0.42 ? (Math.sin((Math.abs(u) > Math.abs(v) ? v : u) * 60) > 0 ? 0.62 : 0.9) : 1; } else if (m < 0.56) k = 0.7; }
    let c = dim(mix(base, pale, worn * step(0.5, 0.78, big) * step(0.7, 0.95, x.ao)), l * k); for (const f of [extra].flat()) if (f) c = f(x, c, l);
    c = mix(c, dim(DUST, lerp(0.55, 1.05, l * 0.5 + mid * 0.5)), clamp(dust * step(dustTop, dustTop * 0.08, p[1]) * lerp(0.35, 1.25, mid))); c = dim(c, 1 - 0.34 * step(0.56, 0.74, cloud(p, 8, 3, seed + 21)) * (0.4 + dust)); return dim(c, lerp(ao, 1, x.ao));
  };
}

// photo: skin picture in the layout of the base mesh. tone: the wanted average colour. red: wind-burnt cheeks and nose. sunk: shadows round the eyes
export function skin(E, { photo, tone, contrast = 1.35, own = 0.75, red = 0.5, grime = 0.5, sunk = 0.35, seed = 1, paint = [] }) {
  const a = [0, 0, 0, 1], b = [0, 0, 0, 1], M = photo.mean(), L = E.land, s = L.size;
  return (x) => {
    const p = x.p; photo.at(x.u, x.v, a); const l = lum(a) / lum(M), most = p[2] > L.mouth[2] - 0.06 * s && Math.hypot(p[0] * 0.62, p[1] - L.mouth[1]) < 0.021 * s ? 0.92 : 9; // the photo is nearly white inside the lips
    let c = [0, 1, 2].map((j) => tone[j] * clamp(lerp(l, a[j] / M[j], own), 0, most) ** contrast);
    const ch = Math.max(gauss(Math.hypot(Math.abs(p[0]) - 0.047 * s, p[1] - L.eye[1] + 0.036 * s), 0.024 * s), gauss(Math.hypot(p[0], p[1] - L.eye[1] + 0.034 * s) + (p[2] < L.eye[2] ? 1 : 0), 0.016 * s) * 0.8) * (p[2] > L.eye[2] - 0.03 * s ? 1 : 0) * red * lerp(0.6, 1.3, cloud(p, 60, 2, seed)); c = [c[0] * (1 + 0.16 * ch), c[1] * (1 - 0.2 * ch), c[2] * (1 - 0.24 * ch)]; const front = p[2] > L.eye[2] - 0.035 * s;
    if (front) c = dim(c, 1 - sunk * gauss(Math.hypot(Math.abs(p[0]) - L.eye[0], (p[1] - L.eye[1] + 0.005 * s) * 1.2), 0.02 * s));
    for (const o of paint) { const al = o.over.at(p, x.n, b) * (o.k ?? 1); if (al > (o.cut ?? 0.12)) c = mix(c, dim(o.tint, clamp(lum(b) / (o.mean || 0.3), 0.55, 1.6)), step(o.cut ?? 0.12, (o.cut ?? 0.12) + 0.4, al)); }
    const d = cloud(p, 34, 3, seed + 3); c = mix(c, [0.16, 0.125, 0.1], clamp(grime * (0.55 * step(0.45, 0.75, d) + 0.6 * (1 - x.ao) ** 1.4))); const gap = p[2] > L.mouth[2] - 0.09 * s ? step(0.42, 0.12, x.ao) * step(0.036 * s, 0.026 * s, Math.hypot(p[0] * 0.85, p[1] - L.mouth[1])) : 0; return dim(mix(c, [0.085, 0.028, 0.024], gap), lerp(0.42, 1, x.ao));
  };
}

// root and tip are colours; the photo decides which strand is which. short: how much skin shines through in patches. bare: skin between
// the hairs, [how much of it, its colour]
export function fur(E, { pic, root, tip, len = 0.36, contrast = 1.5, seed = 1, patchy = 0.5, short = null, bare = null, skinTone = [0.3, 0.21, 0.17] }) {
  const a = [0, 0, 0, 1], mean = lum(pic.mean());
  return (x) => {
    let i = 0, j = -1; for (let k = 1; k < N; k++) if (x.w[k] > x.w[i]) i = k; for (let k = 0; k < N; k++) if (k !== i && (j < 0 || x.w[k] > x.w[j])) j = k; const wi = x.w[i], wj = x.w[j]; let s = 0; let q = E.fur.uv(i, x.p); pic.at(q[0], -q[1] / len, a); s += lum(a) * wi; if (wj > 0.03) { q = E.fur.uv(j, x.p); pic.at(q[0], -q[1] / len, a); s += lum(a) * wj; } else s /= wi || 1; if (wj > 0.03) s /= wi + wj;
    const l = s / mean, big = cloud(x.p, 3.6, 3, seed), mid = cloud(x.p, 15, 2, seed + 7), t = clamp(0.46 + (l - 1) * contrast) * lerp(0.62, 1.2, big); let c = mix(root, tip, clamp(t)); c = mix(c, dim(root, 1.05), patchy * step(0.5, 0.75, mid) * 0.75); const h = short ? short(x) : 0; if (h > 0) c = mix(c, dim(skinTone, lerp(0.75, 1.15, l * 0.5)), h * step(0.35, 0.75, mid) * 0.8); c = dim(c, lerp(0.34, 1, x.ao)); const u = bare && bare(x); if (!u || u[0] <= 0) return c;
    return mix(c, u[1], u[0] >= 1 ? 1 : step(lerp(0.3, 1.05, u[0]), lerp(0.05, 0.75, u[0]), clamp(0.46 + (l - 1) * contrast)));
  };
}

// strips of cloth wound round limbs
export function wraps(E, names, { tint, weave, strip = 0.05, slant = 1, seed = 1, size = 0.22, dirt = 0.5 }) {
  const ids = names.map((n) => BI[n]), b = [0, 0, 0, 1], wm = lum(weave.mean());
  return (x) => {
    let i = ids[0]; for (const k of ids) if (x.w[k] > x.w[i]) i = k; const [turn, len] = E.fur.turn(i, x.p), s = len / strip + turn * slant + (noise(x.p[0] * 22, x.p[1] * 22 + seed, x.p[2] * 22) - 0.5) * 0.35 + i * 0.37, id = Math.floor(s), f = s - id; const q = plane(x.p, x.n, 1 / size); weave.at(q[0], q[1], b);
    let l = lerp(0.42, 1, step(0, 0.17, f)) * lerp(1, 0.84, step(0.55, 1, f)) * lerp(0.8, 1.12, hash(id, seed)) * (1 + (lum(b) / wm - 1) * 0.8) * lerp(0.75, 1.15, cloud(x.p, 11, 3, seed)); const c = mix(dim(tint, l), dim([0.2, 0.16, 0.12], l), dirt * step(0.42, 0.72, cloud(x.p, 14, 3, seed + 4))); return dim(c, lerp(0.36, 1, x.ao));
  };
}
// scars in the fur: list of { a: [x, y], b: [x, y], w }, seen from the front, or from behind with dir -1. The third entry tells how near one is.
export function scars(list, seed = 3, dir = 1) {
  const near = (x) => { if (x.n[2] * dir < 0.25) return [9, 0]; const px = x.p[0] + (noise(x.p[1] * 40, seed, 3) - 0.5) * 0.02, py = x.p[1]; let best = 9, along = 0; for (const s of list) { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], t = clamp(((px - s.a[0]) * dx + (py - s.a[1]) * dy) / (dx * dx + dy * dy)), d = Math.hypot(px - s.a[0] - dx * t, py - s.a[1] - dy * t) / (s.w * (0.45 + 0.75 * Math.sin(Math.PI * clamp(t, 0.06, 0.94)))); if (d < best) { best = d; along = t; } } return [best, along]; };
  return [(x) => step(2.1, 1.35, near(x)[0]) * 0.92, (x) => { const [d, t] = near(x), l = lerp(0.72, 1.12, cloud(x.p, 70, 2, seed)) * (Math.sin(t * 46) > 0.55 ? 0.82 : 1); return dim(d < 0.5 ? [0.47, 0.33, 0.29] : d < 1 ? [0.36, 0.225, 0.19] : [0.2, 0.145, 0.12], l * lerp(0.45, 1, x.ao)); }, (p, n) => near({ p, n })[0]];
}
// twisted rope; u runs along it in metres
export const rope = (tint, seed = 1, thick = 0.02) => (x) => { const s = x.u / thick / 0.9 + x.v / thick * 0.8, f = s - Math.floor(s), l = lerp(0.36, 1.1, Math.sin(Math.PI * f) ** 0.7) * lerp(0.8, 1.15, cloud(x.p, 90, 2, seed)); return dim(mix(tint, [0.2, 0.16, 0.12], 0.5 * step(0.45, 0.7, cloud(x.p, 12, 2, seed))), l * lerp(0.4, 1, x.ao)); };
export const leather = ({ pic, tint, seed = 1, dust = 0.34, dustTop = 0.2, size = 0.3 }) => cloth({ tint, weave: pic, size, grain: 0.55, seed, dust, dustTop, worn: 0.25 });
// eyes: a brown iris, whites that are not white, a shadow from the lid. film: how milky they have become
export const eyes = (E, pic, { dull = 0.74, tint = [1, 0.94, 0.88], glow = 0, film = 0 } = {}) => { const a = [0, 0, 0, 1], y = E.land.eye[1], s = E.land.size; return (x) => { pic.at(x.u, x.v, a); const lid = lerp(1, 0.55, step(0.001 * s, 0.009 * s, x.p[1] - y)), g = lum(a), w = step(0.4, 0.62, g), k = lid + glow, c = [0, 1, 2].map((j) => lerp(g * [0.62, 0.43, 0.31][j], g * dull * tint[j], w) * k); return mix(c, dim([0.4, 0.39, 0.365], lid), film); }; };

// soft folds for garments whose picture brings none: hanging ones on the body, rings round the sleeves
export const creases = (E, k = 0.5, hang = 22) => (x, c) => { const p = x.p, ids = [BI.armL, BI.armR, BI.foreL, BI.foreR]; let i = ids[0], arm = 0; for (const b of ids) { arm += x.w[b]; if (x.w[b] > x.w[i]) i = b; } let f = noise(p[0] * hang, p[1] * 2.4, p[2] * hang) * 0.65 + noise(p[0] * hang * 2.1, p[1] * 4.1 + 7, p[2] * hang * 2.1) * 0.35; if (arm > 0.3) { const [turn, len] = E.fur.turn(i, p), g = noise(len * 36, Math.cos(turn * 6.283) * 1.5 + i, Math.sin(turn * 6.283) * 1.5) * 0.65 + noise(len * 80, Math.cos(turn * 6.283) * 2.4, Math.sin(turn * 6.283) * 2.4 + i) * 0.35; f = lerp(f, g, step(0.3, 0.7, arm)); } return dim(c, lerp(1 - 0.62 * k, 1 + 0.42 * k, step(0.22, 0.78, f))); };
// stripes in the layout of a cut piece: list of [from, to, colour] in metres along u or down v
export const stripes = (list, along = 'v') => (x, c, l) => { const q = along === 'v' ? -x.v : x.u; for (const [a, b, tint] of list) if (q > a && q < b) return dim(tint, l); return c; };
// wooden, coral and turquoise beads on a string, seen from a few steps away
export const beads = (seed = 1, size = 0.013) => (x) => { const i = Math.floor(x.u / size), f = (x.u / size - i) * 2 - 1, h = hash(i, seed), c = h > 0.86 ? [0.16, 0.27, 0.27] : h > 0.5 ? [0.36, 0.13, 0.1] : [0.3, 0.2, 0.13]; return dim(c, lerp(1.15, 0.3, f * f) * lerp(0.45, 1, x.ao)); };
// ivory at the tip, brown at the gum
export const enamel = (tint = [0.52, 0.46, 0.34]) => (x) => { const t = clamp(x.v / 0.014); return dim(mix([0.2, 0.1, 0.075], tint, step(0.02, 0.5, t)), lerp(0.75, 1.15, cloud(x.p, 160, 2, 3)) * lerp(0.55, 1, x.ao)); };
export const horn = (tint = [0.13, 0.11, 0.095]) => (x) => dim(tint, lerp(0.7, 1.5, cloud(x.p, 120, 2, 4)) * lerp(0.6, 1, x.ao));

// ---- things of the region
// woven hat cloth: small stepped diamonds in dark red, black and grey-green on off-white, all of it faded
export const topi = (weave, seed = 1) => { const base = cloth({ tint: [0.47, 0.42, 0.35], weave, size: 0.12, grain: 0.5, seed, dust: 0, worn: 0.3 }), ink = [[0.29, 0.1, 0.09], [0.09, 0.09, 0.1], [0.3, 0.19, 0.09], [0.13, 0.17, 0.15]]; return (x) => { const c = base(x), u = Math.round(x.u / 0.0055), v = Math.round(x.v / 0.0055), a = Math.abs(((u % 10) + 10) % 10 - 5), b = Math.abs(((v % 9) + 9) % 9 - 4), d = a + b, row = Math.floor((v + 900) / 9); if (d >= 3 && d !== 6) return c; return dim(ink[(row + (d < 2 ? 2 : 0) + (d === 6 ? 1 : 0)) & 3], (lum(c) / 0.42) * lerp(0.8, 1.2, noise(u, v, seed))); }; };
// the striped apron of a married woman: three woven strips sewn side by side, their stripes do not meet
export const apron = (weave, seed = 1, wide = 0.36) => { const ink = [[0.33, 0.09, 0.08], [0.12, 0.13, 0.2], [0.42, 0.3, 0.13], [0.1, 0.2, 0.17], [0.4, 0.37, 0.31], [0.24, 0.08, 0.13], [0.09, 0.09, 0.1], [0.31, 0.2, 0.1]], b = [0, 0, 0, 1], wm = lum(weave.mean()); return (x) => { const strip = Math.floor((x.p[0] / wide + 0.5) * 3), y = x.p[1] + strip * 0.037 + (noise(x.p[0] * 9, seed, 1) - 0.5) * 0.012, row = Math.floor(y / 0.0125), id = Math.floor(row / (1 + Math.floor(hash(Math.floor(row / 3), strip) * 1.9))), ripe = ink[Math.floor(hash(id, strip + seed) * 8)], c = mix(ripe, dim([1, 0.95, 0.88], lum(ripe)), 0.4), q = plane(x.p, x.n, 6); weave.at(q[0], q[1], b); const seam = Math.abs((((x.p[0] / wide + 0.5) * 3) % 1) - 0.5) > 0.47 ? 0.6 : 1, l = (1 + (lum(b) / wm - 1) * 0.7) * lerp(0.7, 1.15, cloud(x.p, 9, 3, seed)) * seam; return dim(mix(c, DUST, 0.16 + 0.24 * step(0.6, 0.2, x.p[1])), l * lerp(0.4, 1, x.ao)); }; };
// quilting of a down jacket: use as `extra` of cloth()
export const quilt = (E, gap = 0.075) => (x, c) => { const y = (x.p[1] + (noise(x.p[0] * 12, x.p[1] * 5, x.p[2] * 12) - 0.5) * 0.014) / gap, arm = x.w[BI.foreL] + x.w[BI.foreR] + x.w[BI.armL] + x.w[BI.armR]; let f = y - Math.floor(y); if (arm > 0.5) { const b = x.w[BI.foreL] + x.w[BI.armL] > 0.5 ? (x.w[BI.foreL] > x.w[BI.armL] ? BI.foreL : BI.armL) : x.w[BI.foreR] > x.w[BI.armR] ? BI.foreR : BI.armR, t = E.fur.turn(b, x.p)[1] / gap; f = 1 - (t - Math.floor(t)); } const puff = Math.sin(Math.PI * f) ** 0.55, pin = Math.abs(noise(x.p[0] * 70, x.p[1] * 30, x.p[2] * 70) - 0.5); return dim(c, lerp(0.42, 1.08, puff) * lerp(1.1, 0.86, f < 0.5 ? 0.6 : 0) * (1 - pin * 0.35 * (1 - puff))); };

// ---- the picture for the cards: four tufts side by side, roots at the bottom. Light grey on purpose, the vertex colour gives the hue.
export async function furCards(photo) {
  const hair = await photo('packs/system/hair/short02/short02_diffuse.png', 512, [0.625, 0.186, 0.235, 0.254]), W = 512, H = 256, S = 3, w = W * S, h = H * S, col = new Float32Array(w * h), al = new Float32Array(w * h), a = [0, 0, 0, 1], m = lum(hair.mean()); let seed = 5; const r = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const put = (c, x0, x1, L, fat, tone) => { const u = r(), wave = r() * 6; for (let k = Math.floor(r() * r() * h * 0.16); k < L; k++) { const t = k / L, cx = lerp(x0, x1, t ** 1.7) + Math.sin(t * 5 + wave) * 1.8 * S * t, half = (fat * (1 - t) ** 0.6 + 0.45 * S) * (t < 0.1 ? 1.4 : 1), y = Math.floor(h - 1 - k); for (let x = Math.ceil(cx - half); x <= cx + half; x++) { if (y < 0 || x < c * 128 * S + 2 * S || x >= (c + 1) * 128 * S - 2 * S) continue; const e = Math.abs(x - cx) / half; hair.at(u + (x - cx) / 260, 1 - t * 0.7, a); col[y * w + x] = clamp((lum(a) / m) ** 0.8 * tone * lerp(1, 0.66, e * e) * lerp(0.72, 1.02, t)); al[y * w + x] = 1; } } };
  for (let c = 0; c < 4; c++) { // three or four bold pointed locks: they keep their shape when the picture is drawn small
    const n = 3 + (c & 1), X = (x) => (c + clamp(x, 0.04, 0.96)) * 128 * S; for (let i = 0; i < 46; i++) put(c, X(0.08 + 0.84 * r()), X(0.1 + 0.8 * r()), h * (0.14 + 0.3 * r()), (2 + r() * 1.8) * S, 0.76 + r() * 0.26);
    for (let j = 0; j < n; j++) { const x = (j + 0.5 + (r() - 0.5) * 0.4) / n, tip = x + (r() - 0.5) * 0.24, L = (0.62 + 0.36 * r()) * (1 - 0.3 * Math.abs(2 * x - 1)), tone = 0.86 + r() * 0.22, wide = 0.62 / n; for (let i = 0; i < 44; i++) { const o = (r() + r() - 1) * wide; put(c, X(x + o), X(tip + o * 0.1), h * L * (0.76 + 0.24 * r()) * (1 - (0.35 * Math.abs(o)) / wide), (2.1 + r() * 2) * S, tone * (0.8 + r() * 0.4)); } }
  }
  const out = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (y * S + j) * w + x * S + i; if (al[k]) { s += col[k]; n++; } } const o = (y * W + x) * 4, g = Math.round((n ? s / n : 0.5) * 255); out[o] = g; out[o + 1] = Math.round(g * 0.985); out[o + 2] = Math.round(g * 0.96); out[o + 3] = Math.round(Math.min(1, (n / S / S) * 1.25) * 255); } return { data: out, w: W, h: H };
}
