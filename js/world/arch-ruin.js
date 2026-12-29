// What is left of a house whose roof fell in long ago: broken walls, a doorway, rubble, a few beams.
import { rng, lerp, clamp, vnoise, smooth } from '../core/util.js';
import { trace } from './arch-ground.js';

// The four walls as pieces for the dry wall builder. One corner has come down, the others stand higher.
export function ruinWalls(hf, P) {
  const r = rng(P.seed), c = Math.cos(P.a), s = Math.sin(P.a), hw = P.w / 2 - 0.27, hd = P.d / 2 - 0.27, low = Math.floor(r() * 4), high = [0, 1, 2, 3].map((i) => (i === low ? 0.35 : 1.3 + r() * 1.25)), corner = [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]], door = (P.seed % 2 ? 0.25 : -0.3) * hw, out = []; P.gap = door;
  const piece = (a, b, ha, hb, n) => { const pts = [a, b].map(([x, z]) => [P.x + x * c + z * s, P.z - x * s + z * c, P.y]), L = Math.hypot(a[0] - b[0], a[1] - b[1]); out.push(trace(hf, { pts, h: 0, kind: 'ruin' }, P.seed + n, (q) => clamp(lerp(ha, hb, smooth(0, 1, q / L)) + vnoise(q * 1.25, P.seed + n * 7) * 0.32 - 0.5 * smooth(0.25, 0.7, vnoise(q * 0.6 + 5, P.seed + n)), 0.22, 2.7))); };
  piece(corner[0], [door - 0.6, hd], high[0], 1.5, 1); piece([door + 0.6, hd], corner[1], 1.35, high[1], 2); for (let i = 1; i < 4; i++) piece(corner[i], corner[(i + 1) % 4], high[i], high[(i + 1) % 4], i + 2); P.fallen = corner[low]; return out;
}
export function ruinDebris(k, P) {
  const r = rng(P.seed + 9), hw = P.w / 2 - 0.6, hd = P.d / 2 - 0.6, [fx, fz] = P.fallen; k.finish({ moss: () => 0.15 + r() * 0.5, wet: () => 0.35 });
  for (let i = 0; i < 46; i++) { const heap = i < 30, a = r() * 6.28, q = Math.pow(r(), 0.7) * 1.9, x = heap ? fx * 0.92 + Math.cos(a) * q : (r() * 2 - 1) * hw, z = heap ? fz * 0.92 + Math.sin(a) * q : (r() * 2 - 1) * hd, b = 0.18 + r() * 0.3; if (!heap && Math.abs(x) < hw - 0.5 && Math.abs(z) < hd - 0.5 && r() < 0.6) continue; if (Math.abs(x - P.gap) < 0.7 && z > hd - 0.6) continue; k.stone(x, P.groundAt(x, z) + b * 0.12 + (heap ? 0.42 * (1 - q / 1.9) * r() : 0), z, b * 1.4, b * 0.75, b, r); }
  for (let i = 0; i < 4; i++) { const x = (r() - 0.5) * hw, z = -hd + 0.2 + r(), l = 1.8 + r() * 1.4, t = (r() - 0.5) * 1.6; k.finish({ wet: () => 0.5 }).use('wood_beam', 0.5 + r() * 0.15); k.pole([x, P.groundAt(x, z) + 1.1 * (i < 2 ? 1 : 0.1), z], [x + Math.sin(t) * l, P.groundAt(x + Math.sin(t) * l, z + Math.cos(t) * l) + 0.08, z + Math.cos(t) * l], 0.085, 0.07, { n: 5 }); }
}
