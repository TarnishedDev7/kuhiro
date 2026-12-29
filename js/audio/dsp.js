// Sound arithmetic without any audio context: reading files, long loops from short recordings, bells, rooms.
import { RATE } from './bank.js';

export function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// 16 bit mono PCM. Our own files only, so nothing else needs to be understood.
export function wav(bytes) {
  const v = new DataView(bytes); let p = 12;
  while (p + 8 <= v.byteLength) {
    const id = v.getUint32(p), n = v.getUint32(p + 4, true); p += 8;
    if (id === 0x64617461) { const c = Math.min(n, v.byteLength - p) >> 1, i16 = new Int16Array(bytes, p, c), o = new Float32Array(c); for (let i = 0; i < c; i++) o[i] = i16[i] / 32768; return o; }
    p += n + (n & 1);
  }
  throw new Error('not a sound file');
}

export function buffer(data, rate = RATE) { const b = new AudioBuffer({ length: data.length, sampleRate: rate, numberOfChannels: 1 }); b.copyToChannel(data, 0); return b; }

// Two seconds of wind become twenty: overlapping pieces taken from ever other places, wrapped round so that the loop has no seam.
// With `sync` (longest wavelength in samples) each piece is slid until its waves meet those already there, so a held note stays one note.
export function weave(src, seconds, { grain = 0.7, seed = 1, rate = 1, spread = 0, sync = 0 } = {}) {
  const r = rng(seed), n = Math.round(seconds * RATE), g = Math.min(Math.floor((src.length - 2 - sync) / (rate * (1 + spread))), Math.round(grain * RATE)) & ~1, hop = g >> 1, count = Math.max(2, Math.round(n / hop)), len = count * hop, out = new Float32Array(len), win = new Float32Array(g);
  for (let i = 0; i < g; i++) { const w = Math.sin(Math.PI * (i + 0.5) / g); win[i] = sync ? w * w : w; } // waves that meet add up directly, unrelated ones by their power
  const like = (from, q, o, i0) => { let c = 0, e = 1e-6; for (let i = i0; i < i0 + hop; i += 5) { const v = src[(from + i * q) | 0], u = out[(o + i) % len]; c += v * u; e += v * v; } return c / Math.sqrt(e); };
  let last = -1;
  for (let k = 0; k < count; k++) {
    const q = rate * (1 + (r() * 2 - 1) * spread), room = src.length - 2 - sync - Math.ceil(g * q), o = k * hop; let from = r() * room; if (last >= 0 && Math.abs(from - last) < room * 0.15) from = (from + room * 0.5) % Math.max(1, room); last = from;
    if (sync && k) { let best = -1e9, at = from; for (let d = 0; d < sync; d += 2) { const c = like(from + d, q, o, 0) + (k === count - 1 ? like(from + d, q, o, hop) : 0); if (c > best) { best = c; at = from + d; } } from = at; }
    for (let i = 0; i < g; i++) { const p = from + i * q, a = p | 0, s = src[a] + (src[a + 1] - src[a]) * (p - a), at = o + i; out[at < len ? at : at - len] += s * win[i]; }
  }
  return out;
}

// A struck body as the sum of its ringing partials: [hertz, level, seconds to fall by 1/e]
export function ring(partials, seconds, { from = 0, into = null, fade = 0.004 } = {}) {
  const n = Math.round(seconds * RATE), out = into || new Float32Array(n), a0 = Math.round(from * RATE), f = Math.max(1, Math.round(fade * RATE));
  for (const [hz, level, tau] of partials) {
    if (hz > RATE * 0.48) continue; const w = 2 * Math.PI * hz / RATE, d = Math.exp(-1 / (tau * RATE)), c = 2 * Math.cos(w) * d, e = d * d; let y1 = 0, y2 = -level * Math.sin(w) / d; const end = Math.min(out.length, a0 + Math.round(tau * 7 * RATE));
    for (let i = a0; i < end; i++) { const y = c * y1 - e * y2; y2 = y1; y1 = y; const k = i - a0; out[i] += k < f ? y * k / f : y; }
  }
  return out;
}

// A played note: the recorded beginning, then the same strings ringing on as measured from the full recording.
// Every partial is a pair a hair apart, which gives the slow beating of an old piano.
export function note(attack, tone, seconds, beat) {
  const n = Math.round(seconds * RATE), out = new Float32Array(n), at = Math.round(tone.at * RATE), over = Math.min(attack.length - at, Math.round(0.16 * RATE)), tail = new Float32Array(n);
  const pairs = []; for (const [hz, level, tau] of tone.p) pairs.push([hz - beat * (0.6 + hz / 900), level * 0.6, tau], [hz + beat * 0.5, level * 0.5, tau * 1.25]);
  ring(pairs, seconds, { from: tone.at, into: tail, fade: 0.001 });
  for (let i = 0; i < n; i++) { const k = i < at ? 1 : i < at + over ? Math.cos((i - at) / over * Math.PI / 2) : 0; out[i] = (i < attack.length ? attack[i] * k : 0) + tail[i] * Math.sqrt(1 - k * k); }
  for (let i = 0, m = Math.round(0.05 * RATE); i < m; i++) out[n - 1 - i] *= i / m; return out;
}

export const add = (out, x, at = 0, gain = 1) => { const a = Math.round(at * RATE), n = Math.min(x.length, out.length - a); for (let i = Math.max(0, -a); i < n; i++) out[a + i] += x[i] * gain; return out; };
// Brings a sound to a loudness (its loudest twentieth of a second, rumble not counted) and rounds off what would clip.
export function level(x, to = -16) {
  const w = Math.round(RATE * 0.05), a = 1 - Math.exp(-2 * Math.PI * 110 / RATE); let y = 0, s = 0, m = 1e-9; const q = new Float32Array(w);
  for (let i = 0; i < x.length; i++) { y += (x[i] - y) * a; const v = (x[i] - y) ** 2; s += v - q[i % w]; q[i % w] = v; if (s > m) m = s; }
  const g = Math.pow(10, to / 20) / Math.sqrt(m / w); for (let i = 0; i < x.length; i++) { const v = x[i] * g, u = Math.abs(v); x[i] = u > 0.6 ? Math.sign(v) * (0.6 + 0.35 * Math.tanh((u - 0.6) / 0.35)) : v; } return x;
}

// The answer of a place to a clap: a few clear echoes, then a cloud of them that loses its brightness as it dies.
export function room(rate, { seconds, early = [], tail = 1, dark = 2500, start = 0.01, build = 0.01, seed = 1 }) {
  const n = Math.round(seconds * rate), b = new AudioBuffer({ length: n, sampleRate: rate, numberOfChannels: 2 });
  for (let c = 0; c < 2; c++) {
    const o = b.getChannelData(c), r = rng(seed * 7 + c * 31 + 3), s0 = Math.round(start * rate); let y = 0, z = 0;
    for (let i = s0; i < n; i++) { const t = (i - s0) / rate, k = Math.exp(-6.9 * t / seconds), a = 1 - Math.exp(-2 * Math.PI * dark * (0.12 + 0.88 * k) / rate); y += ((r() * 2 - 1) - y) * a; z += (y - z) * 0.004; o[i] = (y - z) * k * Math.min(1, t / build) * tail; }
    for (const [t, g, lp, side = 0] of early) { const at = Math.round((t + (c ? 0.0006 : 0) * (side || 1)) * rate), k = g * (side ? (side > 0) === (c === 1) ? 1 : 0.35 : 0.8), a = 1 - Math.exp(-2 * Math.PI * lp / rate), m = Math.min(n - at, Math.round(rate / lp * 6)); let v = 0; for (let i = 0; i < m; i++) { v += ((i === 0 ? 1 / a : 0) - v) * a; if (at + i < n) o[at + i] += v * a * k * 2; } }
  }
  return b;
}
