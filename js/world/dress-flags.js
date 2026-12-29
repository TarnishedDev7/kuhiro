// Everything that hangs on strings: prayer flags, washing lines, ropes. The strings are lines, the flags cloth in the pile they are given.
import * as THREE from 'three';
import { line } from '../core/shared.js';
import { BLOW } from './dress-kit.js';
import { rng, lerp, clamp } from '../core/util.js';

// sky, wind, fire, water, earth: always in this order
const COLOURS = [[0.34, 0.50, 0.80], [1.10, 1.08, 1.00], [0.86, 0.30, 0.24], [0.38, 0.62, 0.42], [1.10, 0.88, 0.36]], PALE = [0.92, 0.90, 0.85];

export class Strings {
  constructor() { this.p = []; this.c = []; this.k = []; }
  // From a to b, hanging through by `sag`. Returns the curve. swing: metres its middle moves in the wind
  rope(a, b, sag, colour = [0.42, 0.38, 0.30], swing = 0, n = Math.max(4, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.9))) {
    const place = Math.floor(((a.x * 11 + a.z * 7) % 256 + 256) % 256), at = (t) => { const h = 4 * t * (1 - t); return [lerp(a.x, b.x, t), lerp(a.y, b.y, t) - sag * h, lerp(a.z, b.z, t), h * swing, place + t * 60]; }; let last = null;
    for (let i = 0; i <= n; i++) { const q = at(i / n); if (last) for (const e of [last, q]) { this.p.push(e[0], e[1], e[2]); this.c.push(...colour); this.k.push(0, Math.floor(e[4]) & 255, clamp(e[3]) * 255, 0); } last = q; } return at;
  }
  mesh() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 3)); g.setAttribute('aKind', new THREE.BufferAttribute(new Uint8Array(this.k), 4));
    const m = new THREE.LineSegments(g, line({ vertexColors: true, thick: 0.009 }, { key: 'dress', vpars: 'attribute vec4 aKind;\n', vert: [['#include <fog_pars_vertex>', '#include <fog_pars_vertex>\n' + BLOW], ['#include <begin_vertex>', '#include <begin_vertex>\ntransformed += blow(vec3(0., aKind.y * .157, aKind.z / 255.));']] }));
    m.frustumCulled = false; m.matrixAutoUpdate = false; m.name = 'strings'; return m;
  }
}

// A string of prayer flags. old: 0 new .. 1 bleached by sun and snow, miss: share of flags the wind has taken
export function flags(strings, pile, a, b, { sag = 0.6, seed = 1, old = 0.4, size = 0.27, miss = 0.06, swing = 0.22 } = {}) {
  const r = rng(seed), L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), at = strings.rope(a, b, sag, [0.50, 0.48, 0.42], swing), n = Math.floor((L - 0.5) / (size * 1.07)), h0 = Math.hypot(b.x - a.x, b.z - a.z) || 1, side = [-(b.z - a.z) / h0, 0, (b.x - a.x) / h0], first = Math.floor(r() * 5), layer = pile.kit.flags;
  for (let i = 0; i < n; i++) {
    if (r() < miss) continue; const w = size * (0.93 + r() * 0.05) / L, t0 = 0.25 / L + (i + r() * 0.04) * (1 - 0.5 / L) / n, c = COLOURS[(i + first) % 5], f = clamp(old * (0.55 + r() * 0.8)), k = 0.72 + r() * 0.25, tint = c.map((v, q) => lerp(v, PALE[q], f) * k), h = size * (1.0 + r() * 0.14), q = Math.floor(r() * 4), u0 = (q % 2) * 0.5, v0 = q < 2 ? 0.5 : 0, mirror = r() < 0.5;
    pile.weave(1, 3, (u, v) => { const e = at(t0 + u * w); return [e[0], e[1] - h * (1 - v), e[2], h * (1 - v), e[4] + u * 2, e[3]]; }, layer, (u, v) => [u0 + (mirror ? 1 - u : u) * 0.5, v0 + v * 0.498], tint, side);
  }
}
