// Small maths helpers and deterministic noise.
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const TAU = Math.PI * 2;
export const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
export const pick = (a, r = Math.random) => a[Math.floor(r() * a.length)];

export function rng(seed) {
  let s = seed | 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash2 = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v) * 2 - 1;
}
export function fbm(x, y, o = 4) {
  let a = 0, s = 0.5;
  for (let i = 0; i < o; i++) { a += vnoise(x, y) * s; s *= 0.5; const t = x * 1.6 - y * 1.2; y = x * 1.2 + y * 1.6 + 17.3; x = t; }
  return a;
}
export function noise3(x, y, z) {
  const zi = Math.floor(z), f = z - zi, w = f * f * (3 - 2 * f);
  return lerp(vnoise(x + zi * 37.2, y + zi * 17.7), vnoise(x + (zi + 1) * 37.2, y + (zi + 1) * 17.7), w);
}
// Periodic noise field, used for tiling textures. Returns values around 0 (-1..1).
export function tileNoise(n, cells, octaves, seed, ridge = false) {
  const out = new Float32Array(n * n); let amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    const c = cells << o, r = rng(seed + o * 101), lat = new Float32Array(c * c).map(() => r() * 2 - 1);
    for (let j = 0; j < n; j++) {
      const y = (j / n) * c, yi = Math.floor(y), fy = y - yi, v = fy * fy * fy * (fy * (fy * 6 - 15) + 10), a = (yi % c) * c, b = ((yi + 1) % c) * c;
      for (let i = 0; i < n; i++) {
        const x = (i / n) * c, xi = Math.floor(x), fx = x - xi, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), p = xi % c, q = (xi + 1) % c;
        let k = lerp(lerp(lat[a + p], lat[a + q], u), lerp(lat[b + p], lat[b + q], u), v);
        if (ridge) k = 1 - 2 * Math.abs(k) * 1.4;
        out[j * n + i] += k * amp;
      }
    }
    total += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
export const nextFrame = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); requestAnimationFrame(() => c.port2.postMessage(0)); setTimeout(r, 60); });
