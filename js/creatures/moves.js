// The library of moves (assets/moves/moves.bin, made by tools/build-moves.mjs), unpacked so that blending them is only adding numbers.
// One pose: hips moved from where they stand (3 numbers, in leg lengths), then the turn of each bone (4 numbers).
export const ORDER = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'toeL', 'legR', 'shinR', 'footR', 'toeR'];
export const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19];
export const N = ORDER.length, SIZE = 3 + N * 4;
const TWIN = ORDER.map((b) => ORDER.indexOf(/L$/.test(b) ? b.slice(0, -1) + 'R' : /R$/.test(b) ? b.slice(0, -1) + 'L' : b)), other = new Float32Array(SIZE);

export class Moves {
  constructor(buffer) {
    const length = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))), raw = new Int16Array(buffer, 4 + length); this.clips = new Map();
    if (head.bones.join() !== ORDER.join()) throw new Error('moves.bin was made for other bones');
    for (const [name, c] of Object.entries(head.clips)) this.clips.set(name, this.unpack(name, c, raw));
  }
  unpack(name, c, raw) {
    const { n } = c, data = new Float32Array(n * SIZE), ground = new Uint8Array(n), v = [0, 0, 0, 0]; let i = c.at, o = 0;
    for (let f = 0; f < n; f++) {
      for (let k = 0; k < 3; k++) data[o++] = raw[i++] / 8192; ground[f] = raw[i++];
      for (let b = 0; b < N; b++, i += 3, o += 4) { // the largest number was left out, the lowest bits say which one it was
        const big = (raw[i] & 1) | ((raw[i + 1] & 1) << 1); let sum = 0; for (let k = 0, j = 0; k < 4; k++) if (k !== big) { v[k] = (raw[i + j++] >> 1) / 23169; sum += v[k] * v[k]; } v[big] = Math.sqrt(Math.max(0, 1 - sum));
        const p = o - SIZE, sign = f && v[0] * data[p] + v[1] * data[p + 1] + v[2] * data[p + 2] + v[3] * data[p + 3] < 0 ? -1 : 1; for (let k = 0; k < 4; k++) data[o + k] = v[k] * sign;
      }
    }
    return { ...c, name, data, ground, phase: (c.steps || []).map(([t, side]) => [t / c.secs, side]) };
  }
  // Some moves exist once for people (m) and once for the big bodies (g), because hands have to meet
  find(name, build) { return this.clips.get(`${name}_${build}`) || this.clips.get(name) || null; }
}

// Adds a share of the pose at t seconds to `out`. A share below nothing takes away: a longer stride is more of the walk and less than none of standing
export function sample(c, t, share, out) {
  const { data: D, n } = c, x = t * c.rate; let i = Math.floor(x), k = x - i, j; if (c.loop) { i %= n; if (i < 0) i += n; j = i + 1 === n ? 0 : i + 1; } else if (i >= n - 1) { i = j = n - 1; k = 0; } else if (i < 0) { i = j = 0; k = 0; } else j = i + 1;
  const a = i * SIZE, b = j * SIZE, v = k * share, u = share - v; for (let q = 0; q < 3; q++) out[q] += D[a + q] * u + D[b + q] * v;
  for (let q = 3; q < SIZE; q += 4) {
    const p = a + q, r = b + q, s = D[p] * D[r] + D[p + 1] * D[r + 1] + D[p + 2] * D[r + 2] + D[p + 3] * D[r + 3] < 0 ? -v : v, X = D[p] * u + D[r] * s, Y = D[p + 1] * u + D[r + 1] * s, Z = D[p + 2] * u + D[r + 2] * s, W = D[p + 3] * u + D[r + 3] * s;
    if ((out[q] * X + out[q + 1] * Y + out[q + 2] * Z + out[q + 3] * W < 0) !== (share < 0)) { out[q] -= X; out[q + 1] -= Y; out[q + 2] -= Z; out[q + 3] -= W; } else { out[q] += X; out[q + 1] += Y; out[q + 2] += Z; out[q + 3] += W; }
  }
}
export const grounded = (c, t) => { const i = Math.floor(t * c.rate); return c.ground[c.loop ? ((i % c.n) + c.n) % c.n : Math.max(0, Math.min(c.n - 1, i))]; };
export function even(p) { for (let q = 3; q < SIZE; q += 4) { const l = 1 / (Math.sqrt(p[q] * p[q] + p[q + 1] * p[q + 1] + p[q + 2] * p[q + 2] + p[q + 3] * p[q + 3]) || 1); p[q] *= l; p[q + 1] *= l; p[q + 2] *= l; p[q + 3] *= l; } }
export function mirror(p) { // left becomes right
  other.set(p); p[0] = -other[0]; for (let b = 0; b < N; b++) { const o = 3 + b * 4, s = 3 + TWIN[b] * 4; p[o] = other[s]; p[o + 1] = -other[s + 1]; p[o + 2] = -other[s + 2]; p[o + 3] = other[s + 3]; }
}
