// Turns motion capture and hand-set poses into the moves of all figures: assets/moves/moves.bin.
//   node tools/build-moves.mjs --src <folder with cmu/*.bvh>
// The captures are from the CMU library (free for all uses). Which take becomes which move, and every pose set by hand, is written in
// tools/bodies/moves.mjs. A take is turned to face +z, laid on our bones by the directions of its own, looped where it must repeat and freed
// of sliding feet. Lengths are stored in leg lengths, so the same move fits a child and a giant.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBVH, qmul, qinv, qnorm, qrot, qarc, qslerp, qaxis, qtwist } from './bodies/bvh.mjs';
import { BONES, BI, V3 } from './bodies/human.mjs';
import { Fig, N, PARENT, near } from './bodies/keys.mjs';
import { MOVES, POSES } from './bodies/moves.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const SRC = opt('src', path.join(HERE, '.cache/bodies')), OUT = path.join(HERE, '../assets/moves'), MODELS = path.join(HERE, '../assets/models'), quiet = args.includes('--quiet'), { sub, add, mul, dot, unit } = V3;
const KEEP = BONES.map(([n]) => n).filter((n) => !/^(jaw|fing)/.test(n)), HZ = 60, SIDES = ['L', 'R'], len = (v) => Math.hypot(...v), flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]), step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, copy = (q) => ({ L: q.L.map((r) => [...r]), H: [...q.H] });
const man = new Fig(path.join(MODELS, 'body_farmer.glb')), guts = new Fig(path.join(MODELS, 'body_guts.glb')), OFF = man.off, LEG = man.leg, TOE = man.toe, ANKLE = man.ankle;

const FROM = { hips: 'Hips', spine: 'Spine', chest: 'Spine1', neck: 'Neck', head: 'Head' }; for (const [s, L] of [['L', 'Left'], ['R', 'Right']]) Object.assign(FROM, { ['clav' + s]: L + 'Shoulder', ['arm' + s]: L + 'Arm', ['fore' + s]: L + 'ForeArm', ['hand' + s]: L + 'Hand', ['leg' + s]: L + 'UpLeg', ['shin' + s]: L + 'Leg', ['foot' + s]: L + 'Foot', ['toe' + s]: L + 'ToeBase' });
const CHILD = { arm: 'ForeArm', fore: 'Hand', leg: 'Leg', shin: 'Foot' };

// One take on our bones, 60 poses a second: { L: rotations, H: hips }, from `pad` seconds before to after the part that is wanted.
function lay(m) {
  const V = readBVH(path.join(SRC, `cmu/${m.src}.bvh`)), T0 = V.pose(0), ix = V.ix, pad = 1, [from, to] = m.t, n = Math.round((to - from + pad * 2) * HZ), a = pad * HZ, b = n - pad * HZ - 1;
  const legS = len(sub(T0.P[ix.LeftLeg], T0.P[ix.LeftUpLeg])) + len(sub(T0.P[ix.LeftFoot], T0.P[ix.LeftLeg])), R = LEG / legS, raw = Array.from({ length: n }, (_, f) => V.pose(1 + Math.max(0, Math.min(V.frames - 2, Math.round((from - pad + f / HZ) / V.dt)))));
  const A = BONES.map(([q]) => { const s = q.slice(-1), c = CHILD[q.slice(0, -1)]; if (!c || !/[LR]$/.test(q)) return [0, 0, 0, 1]; const d = unit(sub(T0.P[ix[(s === 'L' ? 'Left' : 'Right') + c]], T0.P[ix[FROM[q]]])); return qarc(/^(arm|fore)/.test(q) ? [s === 'L' ? 1 : -1, 0, 0] : [0, -1, 0], d); });
  const low = raw.slice(a, b + 1).map((p) => Math.min(p.P[ix.LeftToeBase][1], p.P[ix.RightToeBase][1])).sort((x, y) => x - y), ground = low[Math.floor(low.length * 0.12)], hip = (f) => raw[f].P[ix.Hips];
  let yaw; if (m.path !== undefined) { const d = sub(hip(b), hip(a)); yaw = Math.atan2(d[0], d[2]) - (m.path * Math.PI) / 180; } else { let x = 0, z = 0; const g = m.look === undefined ? 0 : Math.round((m.look - from + pad) * HZ), [i, j] = g ? [g - 9, g + 9] : m.end ? [b - 18, b] : [a, a + 18]; for (let f = i; f <= Math.min(n - 1, j); f++) for (const k of [ix.Hips, ix.Spine1]) { const d = qrot(qmul(raw[f].Q[k], qinv(T0.Q[k])), [0, 0, 1]); x += d[0]; z += d[2]; } yaw = Math.atan2(x, z); } yaw -= ((m.turn || 0) * Math.PI) / 180;
  const Y = qaxis(0, 1, 0, -yaw), o = hip(m.look !== undefined ? Math.round((m.look - from + pad) * HZ) : m.end ? b : a), frames = raw.map((p) => {
    const D = BONES.map(([q], i) => { const j = ix[FROM[q]]; return j === undefined ? null : qmul(qmul(Y, qmul(p.Q[j], qinv(T0.Q[j]))), A[i]); }); for (let i = 0; i < N; i++) if (!D[i]) D[i] = D[PARENT[i]];
    for (const s of SIDES) { // shoulders follow a lifted arm, the forearm takes half of the turn of the hand
      const x = s === 'L' ? 1 : -1, c = BI['clav' + s], f = BI['fore' + s], d = qrot(D[BI['arm' + s]], [x, 0, 0]), up = dot(d, qrot(D[BI.chest], [0, 1, 0])); D[c] = qmul(D[c], qaxis(0, 0, 1, x * Math.max(0, up + 0.25) * 0.42)); D[f] = qnorm(qmul(D[f], qslerp([0, 0, 0, 1], near([0, 0, 0, 1], qtwist(qmul(qinv(D[f]), D[BI['hand' + s]]), [1, 0, 0])), 0.5)));
    }
    const hj = mul(add(p.P[ix.LeftUpLeg], p.P[ix.RightUpLeg]), 0.5), q = qrot(Y, sub(hj, [o[0], ground, o[2]])); return { G: D, H: sub(mul(q, R), qrot(D[0], mul(add(OFF[BI.legL], OFF[BI.legR]), 0.5))) };
  });
  let contacts = m.path !== undefined ? gait(frames, m) : rest(frames, m);
  SIDES.forEach((s, k) => { // the soles of a take are not always flat: the mean angle of the resting foot becomes flat
    const i = BI['foot' + s]; let up = [0, 0, 0], c = 0; frames.forEach((q, f) => { if (contacts[k][f] === 2 && contacts[k][f - 3] === 2 && contacts[k][f + 3] === 2) { up = add(up, qrot(qinv(q.G[i]), [0, 1, 0])); c++; } }); if (c > 5 && m.sole !== false) { const fix = qinv(qarc(unit(up), [0, 1, 0])); for (const q of frames) for (const j of [i, BI['toe' + s]]) q.G[j] = qnorm(qmul(q.G[j], fix)); }
  });
  { let e = [], P; frames.forEach((q, f) => { if (contacts[0][f] < 2 && contacts[1][f] < 2) return; P = man.place(q.G, q.H); SIDES.forEach((s, k) => { if (contacts[k][f] === 2) e.push(P[BI['toe' + s]][1] - TOE); }); }); e.sort((x, y) => x - y); const d = e.length ? e[Math.floor(e.length / 2)] : 0; for (const q of frames) q.H = [q.H[0], q.H[1] - d, q.H[2]]; } // hips so high that the resting foot has the right height
  let out = { frames: frames.map((q) => ({ L: man.local(q.G), H: q.H })), contacts, a, b }; if (m.warp) out = bent(out, m, pad); return out;
}
// Another pace: warp is a list of [second in the move, second in the take]
function bent({ frames, contacts }, m, pad) {
  const W = m.warp, T = W[W.length - 1][0], n = Math.round(T * HZ) + 1, D = W.slice(1).map((w, i) => (w[1] - W[i][1]) / (w[0] - W[i][0])), M = W.map((_, i) => (i === 0 ? D[0] * (m.soft ? 0 : 1) : i === W.length - 1 ? 0 : D[i - 1] * D[i] <= 0 ? 0 : (2 * D[i - 1] * D[i]) / (D[i - 1] + D[i]))), F = [], C = [[], []];
  for (let f = 0; f < n; f++) { const t = f / HZ; let i = 0; while (i < W.length - 2 && t >= W[i + 1][0]) i++; const h = W[i + 1][0] - W[i][0], u = Math.min(1, (t - W[i][0]) / h), u2 = u * u, u3 = u2 * u, s = W[i][1] * (2 * u3 - 3 * u2 + 1) + W[i + 1][1] * (3 * u2 - 2 * u3) + h * (M[i] * (u3 - 2 * u2 + u) + M[i + 1] * (u3 - u2)), x = Math.max(0, Math.min(frames.length - 1.001, (s - m.t[0] + pad) * HZ)), j = Math.floor(x), k = x - j, A = frames[j], B = frames[j + 1]; F.push({ L: A.L.map((q, g) => qslerp(q, near(q, B.L[g]), k)), H: add(mul(A.H, 1 - k), mul(B.H, k)) }); for (const g of [0, 1]) C[g].push(contacts[g][j]); }
  return { frames: F, contacts: C, a: 0, b: n - 1 };
}
const tidy = (c, least = 5) => { for (let pass = 0; pass < 2; pass++) for (let i = 0, j; i < c.length; i = j) { for (j = i; j < c.length && (c[j] > 0) === (c[i] > 0); j++); if (j - i < least && i > 0 && j < c.length) for (let k = i; k < j; k++) c[k] = c[i] > 0 ? 0 : c[i - 1] || 1; } return c; }; // gaps and blips shorter than a twelfth of a second are errors
// Which foot carries weight: 2 the ball is down, 1 only the heel. On a way it lands where it reaches farthest ahead and leaves where it lags farthest behind
function gait(frames, m) {
  if (m.free) return [0, 1].map(() => new Array(frames.length).fill(0));
  const w = (m.path * Math.PI) / 180, dir = [Math.sin(w), 0, Math.cos(w)], P = frames.map((q) => man.place(q.G, q.H)), n = frames.length; return SIDES.map((s) => {
    const heel = BI['foot' + s], toe = BI['toe' + s], along = (j) => { const v = P.map((p) => dot(sub(p[j], p[0]), dir)); return v.map((_, f) => { let a = 0; for (let i = -2; i <= 2; i++) a += v[Math.max(0, Math.min(n - 1, f + i))]; return a / 5; }); }, h = along(heel), t = along(toe), W = Math.round((m.pace || 0.2) * HZ), c = new Array(n).fill(0), peak = (v, f, x) => { for (let i = -W; i <= W; i++) { const g = f + i; if (g >= 0 && g < n && v[g] * x > v[f] * x) return false; } return true; }, low = P.map((p) => Math.min(p[toe][1] - TOE, p[heel][1] - ANKLE)), sure = low.slice(HZ, n - HZ).sort((a, b) => a - b), base = sure[Math.floor(sure.length * 0.2)], H = m.high || 0.045;
    for (let f = W; f < n - 3; f++) { if (!peak(h, f, 1) || h[f] < 0) continue; let e = f + 4; while (e < n - 1 && !peak(t, e, -1)) e++; let i = f; while (i < e && low[i] - base > H) i++; for (; i < e && low[i] - base < H + 0.05; i++) c[i] = P[i][toe][1] - TOE - base < 0.035 ? 2 : 1; f = e; } return tidy(c);
  });
}
function rest(frames, m) { // on the spot: a foot that is low and still
  const P = frames.map((q) => man.place(q.G, q.H)), n = frames.length, G = m.grip ?? 0.42; return SIDES.map((s) => { const heel = BI['foot' + s], toe = BI['toe' + s], sp = (j, f) => { const a = Math.max(0, f - 2), b = Math.min(n - 1, f + 2); return (len(sub(P[b][j], P[a][j])) / (b - a)) * HZ; }, lo = (j) => P.map((p) => p[j][1]).sort((a, b) => a - b)[Math.floor(n * 0.1)], ty = lo(toe), hy = lo(heel); return tidy(P.map((p, f) => (p[toe][1] - ty < 0.045 && sp(toe, f) < G ? 2 : p[heel][1] - hy < 0.045 && sp(heel, f) < G * 1.25 ? 1 : 0))); });
}

// Keeps the feet where they stand: the ball of the foot stays put while it carries weight, knees follow. go: how far he moves on per frame (moves on the spot)
function plant(frames, contacts, go = [0, 0, 0]) {
  const n = frames.length, G = frames.map((q) => man.world(q.L)), P = frames.map((q, f) => man.place(G[f], add(q.H, mul(go, f)))), fix = [0, 1].map(() => new Array(n).fill(null));
  SIDES.forEach((s, k) => { const foot = BI['foot' + s], toe = BI['toe' + s], C = contacts[k]; for (let i = 0, j; i < n; i = j) {
    for (j = i; j < n && (C[j] > 0) === (C[i] > 0); j++); if (!(C[i] > 0)) continue; let c = [0, 0, 0], m = 0; for (let f = i; f < j; f++) if (C[f] === 2) { const w = 1 + Math.min(f - i, j - 1 - f); c = add(c, mul(P[f][toe], w)); m += w; }
    let first = i; while (first < j - 1 && C[first] !== 2) first++; if (!m) { first = (i + j) >> 1; c = add(P[first][foot], qrot(G[first][foot], OFF[toe])); m = 1; } c = mul(c, 1 / m); c[1] = TOE; const start = sub(c, qrot(G[first][foot], OFF[toe])); for (let f = i; f < j; f++) fix[k][f] = sub(f >= first ? sub(c, qrot(G[f][foot], OFF[toe])) : start, P[f][foot]);
  } });
  for (const F of fix) { let last = -1; for (let f = 0; f <= n; f++) if (f === n || F[f]) { if (last < 0 && f < n) for (let g = 0; g < f; g++) F[g] = mul(F[f], step(0, 1, 1 - (f - g) / Math.max(20, f))); else if (f === n && last >= 0) for (let g = last + 1; g < n; g++) F[g] = mul(F[last], 1 - step(0, 1, (g - last) / Math.max(20, n - last))); else if (last >= 0) for (let g = last + 1; g < f; g++) { const t = step(0, 1, (g - last) / (f - last)); F[g] = add(mul(F[last], 1 - t), mul(F[f], t)); } last = f; } for (let f = 0; f < n; f++) F[f] ||= [0, 0, 0]; }
  // a leg that cannot reach pulls the hips down a little, softly
  const drop = new Float64Array(n), reach = LEG * 0.997; for (let f = 0; f < n; f++) SIDES.forEach((s, k) => { const h = P[f][BI['leg' + s]], a = add(P[f][BI['foot' + s]], fix[k][f]), v = Math.sqrt(Math.max(0, reach * reach - flat(a, h) ** 2)), d = h[1] - a[1] - v; if (d > drop[f]) drop[f] = d; }); const soft = drop.map((_, f) => { let s = 0, w = 0; for (let i = -7; i <= 7; i++) { const k = 8 - Math.abs(i); s += drop[Math.max(0, Math.min(n - 1, f + i))] * k; w += k; } return Math.max(s / w, drop[f] * 0.6); });
  frames.forEach((q, f) => {
    const g = G[f], hips = [P[f][0][0], P[f][0][1] - soft[f], P[f][0][2]], p = man.place(g, hips);
    SIDES.forEach((s, k) => { const foot = BI['foot' + s]; let want = add(P[f][foot], fix[k][f]); const low = want[1] + qrot(g[foot], OFF[BI['toe' + s]])[1]; if (low < TOE) want = [want[0], want[1] + TOE - low, want[2]]; if (want[1] < ANKLE * 0.96) want[1] = ANKLE * 0.96; bend(g, p, BI['leg' + s], BI['shin' + s], foot, want); }); q.L = man.local(g); q.H = sub(hips, mul(go, f));
  });
}
function bend(g, p, a, b, c, want) { // two bones reach for a point; the plane of the bend stays as it was
  const la = len(OFF[b]), lb = len(OFF[c]), d0 = sub(want, p[a]), d = Math.min(len(d0), (la + lb) * 0.9995), dir = unit(d0); let pole = sub(p[b], p[a]); pole = sub(pole, mul(dir, dot(pole, dir))); if (len(pole) < 1e-4) pole = qrot(g[a], [0, 0, 1]); pole = unit(pole); const ca = Math.max(-1, Math.min(1, (la * la + d * d - lb * lb) / (2 * la * d))), knee = add(p[a], add(mul(dir, la * ca), mul(pole, la * Math.sqrt(1 - ca * ca)))), end = add(p[a], mul(dir, d));
  g[a] = qnorm(qmul(qarc(unit(sub(p[b], p[a])), unit(sub(knee, p[a]))), g[a])); g[b] = qnorm(qmul(qarc(qrot(g[b], unit(OFF[c])), unit(sub(end, knee))), g[b])); p[b] = knee; p[c] = end;
}

function loop(name, m, { frames, contacts, a, b }) {
  const sh = frames.map((q) => man.place(man.world(q.L), [0, q.H[1], 0])), last = frames.length - 1, cost = (i, j) => { let s = 0; for (let k = 0; k < N; k++) { const u = sub(sh[Math.min(last, i + 3)][k], sh[Math.max(0, i - 3)][k]), v = sub(sh[Math.min(last, j + 3)][k], sh[Math.max(0, j - 3)][k]); s += len(sub(sh[i][k], sh[j][k])) + len(sub(u, v)) * 1.5; } return s / N; };
  const goes = m.path !== undefined, cycle = goes && !m.free, [lo, hi] = m.loop.map((t) => Math.round(t * HZ)), mix = Math.round((m.mix || (cycle ? 0.2 : 0.6)) * HZ), starts = []; if (m.half) return halves(name, m, frames, contacts, lo, hi, mix); if (cycle) { const c = contacts[0]; for (let f = 1; f < c.length; f++) if (c[f] && !c[f - 1]) starts.push(f); } else for (let f = a; f <= b; f += 3) starts.push(f); let best = null;
  for (const i of starts) for (const j of cycle ? starts : Array.from({ length: Math.floor((hi - lo) / 3) + 1 }, (_, k) => i + lo + k * 3)) { if (i < Math.max(a - 6, mix) || j > b + 6 || j - i < lo || j - i > hi || j >= last) continue; const c = cost(i, j); if (!best || c < best.c) best = { i, j, c }; }
  if (!best) throw new Error(`${name}: no loop found, left foot lands at ${starts.map((f) => (f / HZ + m.t[0] - 1).toFixed(2)).join(' ')}`);
  const { i, j } = best, n = j - i, go = sub(frames[j].H, frames[i].H), w = ((m.path || 0) * Math.PI) / 180, dir = [Math.sin(w), 0, Math.cos(w)], V = goes ? mul(dir, dot(go, dir) / n) : [0, 0, 0], v = [go[0] / n, 0, go[2] / n], out = [], c2 = [[], []];
  for (let f = 0; f < n; f++) { const k = step(n - mix, n, f), A = frames[i + f], B = frames[Math.max(0, i + f - n)], x = sub(sub(A.H, frames[i].H), mul(v, f)), y = sub(sub(B.H, frames[i].H), mul(v, f - n)); out.push({ L: A.L.map((q, g) => (k > 0 ? qslerp(q, near(q, B.L[g]), k) : [...q])), H: [x[0] * (1 - k) + y[0] * k, frames[i].H[1] + x[1] * (1 - k) + y[1] * k, x[2] * (1 - k) + y[2] * k] }); for (const g of [0, 1]) c2[g].push(contacts[g][i + f]); } // the last part melts into what came before the start
  return round(m, out, c2, V, dir, `loop error ${(best.c * 100).toFixed(1)} cm, from ${(m.t[0] - 1 + i / HZ).toFixed(2)} s`);
}
function round(m, out, c2, V, dir, note) { // the last touches of a loop: its place, the length of its steps, feet that agree across the seam
  const n = out.length, mx = out.reduce((s, q) => s + q.H[0], 0) / n, mz = out.reduce((s, q) => s + q.H[2], 0) / n, long = m.stride || 1, go = mul(V, long); for (const q of out) q.H = [q.H[0] - mx, q.H[1], q.H[2] - mz];
  if (long !== 1) for (const q of out) { const g = man.world(q.L), p = man.place(g, q.H); for (const s of SIDES) bend(g, p, BI['leg' + s], BI['shin' + s], BI['foot' + s], add(p[BI['foot' + s]], mul(dir, dot(sub(p[BI['foot' + s]], p[0]), dir) * (long - 1)))); q.L = man.local(g); }
  const three = [0, 1, 2].flatMap(() => out.map(copy)); if (m.plant !== false) plant(three, c2.map((c) => [...c, ...c, ...c]), go); return { frames: three.slice(n, 2 * n), contacts: c2, speed: len(go) * HZ, note };
}
// One step and its mirror image: an even cycle from a take that is too short for a whole one
function halves(name, m, frames, contacts, lo, hi, mix) {
  const flip = (q) => { const o = { frames: [copy(q)], contacts: [] }; mirror(o); return o.frames[0]; }, sh = (q) => man.place(man.world(q.L), [0, q.H[1], 0]), hits = contacts.flatMap((c, k) => c.flatMap((v, f) => (f && v && !c[f - 1] ? [[f, k]] : []))); let best = null;
  for (const [i, k] of hits) for (const [j, l] of hits) { if (k === l || j - i < lo / 2 || j - i > hi / 2 || i < mix || j > frames.length - 60) continue; const a = sh(frames[i]), b = sh(flip(frames[j])), c = a.reduce((s, p, g) => s + len(sub(p, b[g])), 0) / N; if (!best || c < best.c) best = { i, j, k, c }; } if (!best) throw new Error(`${name}: no step found among ${hits.map(([q, k]) => (q / HZ + m.t[0] - 1).toFixed(2) + 'LR'[k]).join(' ')}`);
  const { i, j, k } = best, n = j - i, A = frames[i].H, B = frames[j].H, v = (B[2] - A[2]) / n, cx = (A[0] + B[0]) / 2; let out = [], c = [[], []];
  for (let f = 0; f < n; f++) { const w = step(n - mix, n, f), a = frames[i + f], b = flip({ L: frames[i + f - n].L, H: [frames[i + f - n].H[0] - cx, frames[i + f - n].H[1], frames[i + f - n].H[2] - A[2] - v * (f - n)] }), h = [a.H[0] - cx, a.H[1], a.H[2] - A[2] - v * f]; out.push({ L: a.L.map((q, g) => qslerp(q, near(q, b.L[g]), w)), H: add(mul(h, 1 - w), mul(b.H, w)) }); for (const g of [0, 1]) c[g].push(contacts[g][i + f]); }
  if (k) { out = out.map(flip); c.reverse(); } return round(m, [...out, ...out.map(flip)], [[...c[0], ...c[1]], [...c[1], ...c[0]]], [0, 0, v], [0, 0, 1], `half error ${(best.c * 100).toFixed(1)} cm, from ${(m.t[0] - 1 + i / HZ).toFixed(2)} s`);
}
const mirror = ({ frames, contacts }) => { for (const q of frames) { const L = q.L.slice(); BONES.forEach(([b], i) => { const r = L[/L$/.test(b) ? BI[b.slice(0, -1) + 'R'] : /R$/.test(b) ? BI[b.slice(0, -1) + 'L'] : i]; q.L[i] = [r[0], -r[1], -r[2], r[3]]; }); q.H = [-q.H[0], q.H[1], q.H[2]]; } contacts.reverse(); };
const turned = (c) => { const n = c.frames.length, q = c.contacts[0]; let f = 0; while (f < n && !(q[f] && !q[(f + n - 1) % n])) f++; if (f < n) { c.frames = [...c.frames.slice(f), ...c.frames.slice(0, f)]; c.contacts = c.contacts.map((q) => [...q.slice(f), ...q.slice(0, f)]); } }; // a cycle starts when the left foot comes down
// Nothing of a body lies under the ground or hangs above it: it falls until the first part touches
const PARTS = [['hips', 0.115], ['chest', 0.125], ['armL', 0.075], ['armR', 0.075], ['foreL', 0.045], ['foreR', 0.045], ['handL', 0.03], ['handR', 0.03], ['shinL', 0.055], ['shinR', 0.055], ['footL', 0.055], ['footR', 0.055], ['toeL', 0.03], ['toeR', 0.03]];
function ground(frames) {
  const n = frames.length, d = frames.map((q) => { const G = man.world(q.L), P = man.place(G, q.H), low = (1 - step(0.35, 0.75, q.H[1] / LEG)), top = add(P[BI.head], qrot(G[BI.head], [0, 0.09, 0.02])); let up = 0.09 - top[1]; for (const [b, r] of PARTS) up = Math.max(up, r - P[BI[b]][1]); return up > 0 ? up : up * low; });
  frames.forEach((q, f) => { let s = 0, w = 0; for (let i = -4; i <= 4; i++) { const k = 5 - Math.abs(i); s += d[Math.max(0, Math.min(n - 1, f + i))] * k; w += k; } q.H = [q.H[0], q.H[1] + s / w, q.H[2]]; });
}


const goesOn = (m) => m.path !== undefined && !m.free, made = {}, scaled = (fig, q) => ({ L: q.L.map((r) => [...r]), H: add(fig.rest, mul(sub(q.H, man.rest), fig.leg / LEG)) });
for (const [name, m] of Object.entries(MOVES)) {
  const take = lay(m); let c; if (m.loop) { try { c = { ...loop(name, m, take), loop: 1 }; } catch (e) { console.log(e.message); continue; } } else { c = { frames: take.frames.slice(take.a, take.b + 1), contacts: take.contacts.map((q) => q.slice(take.a, take.b + 1)) }; if (m.plant !== false) plant(c.frames, c.contacts); if (m.lies) ground(c.frames); const h0 = c.frames[m.end ? c.frames.length - 1 : 0].H, k = m.root ?? 1; for (const q of c.frames) q.H = [(q.H[0] - h0[0]) * k + man.rest[0], q.H[1], (q.H[2] - h0[2]) * k + man.rest[2]]; c.hit = [m.hit ?? []].flat().map((t) => (m.warp ? t : t - m.t[0])); }
  if (m.loop) for (const q of c.frames) q.H = [q.H[0] + man.rest[0], q.H[1], q.H[2] + man.rest[2]]; if (m.drift) c.frames.forEach((q, f) => { const [z, a, b] = m.drift; q.H = [q.H[0], q.H[1], q.H[2] + z * step(a, b, f / HZ)]; }); if (m.mirror) { mirror(c); if (m.loop && goesOn(m)) turned(c); } if (m.after) m.after(c, { man, HZ, step, made }); made[name] = { ...c, fig: man, m };
}
for (const [name, p] of Object.entries(POSES)) for (const [tag, fig] of p.for === 'both' ? [['_m', man], ['_g', guts]] : [['', p.for === 'man' ? man : guts]]) {
  const from = made[p.on || 'idle'] || made[(p.on || 'idle') + tag], q = from.frames[Math.round((p.at || 0) * HZ)], base = from.fig === fig ? copy(q) : scaled(fig, q); fig.worst = []; const spec = p.spec(fig, base, made), c = p.add ? extra(fig, spec) : fig.film(base, spec); if (spec.after) spec.after(c.frames, fig);
  made[name + tag] = { ...c, fig, loop: spec.loop === true ? 1 : 0, hit: [spec.hit ?? []].flat(), m: { fps: p.fps || 20, set: { ...p.set, ...(Array.isArray(spec.loop) ? { ring: spec.loop } : {}), ...(p.add ? { add: 1 } : {}) } } };
  const bad = fig.worst.filter((w) => w[1] > 1.02 || w[2] > 85 || w[3] > 165); if (bad.length && !quiet) console.log(`  ${name + tag}: hands that cannot get there: ${[...new Set(bad.map((w) => `${w[0]} reach ${w[1].toFixed(2)} wrist ${w[2].toFixed(0)} twist ${w[3].toFixed(0)}`))].slice(0, 5).join(' | ')}`);
}
function extra(fig, spec) { // moves that go on top of whatever he is doing: only the turns themselves
  const base = { L: BONES.map(() => [0, 0, 0, 1]), H: [...fig.rest] }; return fig.film(base, { ...spec, legs: false });
}

// ---- writing: hips, feet on the ground, then per bone three numbers: the largest of the four is left out, two of the others carry in their lowest bit which one it was
const bin = [], clips = {}; let total = 0; for (const [name, c] of Object.entries(made)) {
  const { fig } = c, fps = c.m.fps || 15, src = c.frames, T = c.loop ? src.length / HZ : (src.length - 1) / HZ, n = c.loop ? Math.max(4, Math.round(T * fps)) : Math.max(2, Math.round(T * fps) + 1), rate = c.loop ? n / T : (n - 1) / T, at = (i) => (c.loop ? i % src.length : Math.min(src.length - 1, i)), buf = new Int16Array(n * (4 + KEEP.length * 3)); let o = 0;
  for (let f = 0; f < n; f++) {
    const x = (f / rate) * HZ, i = Math.floor(x + 1e-6), k = x - i, a = src[at(i)], b = src[at(i + 1)], H = add(mul(a.H, 1 - k), mul(b.H, k)); for (let j = 0; j < 3; j++) buf[o++] = Math.round(((H[j] - fig.rest[j]) / fig.leg) * 8192); buf[o++] = (c.contacts[0][at(i)] ? 1 : 0) | (c.contacts[1][at(i)] ? 2 : 0);
    for (const q of KEEP) { let r = qslerp(a.L[BI[q]], near(a.L[BI[q]], b.L[BI[q]]), k), big = 0; for (let g = 1; g < 4; g++) if (Math.abs(r[g]) > Math.abs(r[big])) big = g; if (r[big] < 0) r = r.map((v) => -v); const three = [0, 1, 2, 3].filter((g) => g !== big).map((g) => Math.round(r[g] * 1.41421 * 16383) << 1); three[0] |= big & 1; three[1] |= big >> 1; for (const v of three) buf[o++] = v; }
  }
  const steps = []; if (c.m.path !== undefined) c.contacts.forEach((q, k) => { for (let f = 0; f < q.length; f++) if (q[f] && !q[(f + q.length - 1) % q.length]) steps.push([+(f / HZ).toFixed(3), k ? 1 : -1]); }); steps.sort((a, b) => a[0] - b[0]);
  clips[name] = { at: total, n, rate: +rate.toFixed(4), secs: +T.toFixed(3), ...(c.loop ? { loop: 1 } : {}), ...(c.speed > 0.05 ? { speed: +(c.speed / LEG).toFixed(3) } : {}), ...(c.hit?.length ? { hit: c.hit.map((t) => +t.toFixed(3)) } : {}), ...(steps.length ? { steps } : {}), ...(c.m.set || {}) }; total += buf.length; bin.push(Buffer.from(buf.buffer));
  if (!quiet) { const e = man.place(man.world(src[src.length - 1].L), src[src.length - 1].H), s = man.place(man.world(src[0].L), src[0].H), lie = (p) => (p[BI.head][1] < 0.6 * LEG ? ` head ${((Math.atan2(p[BI.head][0] - p[0][0], p[BI.head][2] - p[0][2]) * 180) / Math.PI).toFixed(0)} deg hips ${p[0].map((v) => v.toFixed(2))}` : ''); console.log(name.padEnd(12), `${T.toFixed(2)} s`, `${n} poses`, c.speed ? `${(c.speed / LEG).toFixed(2)} legs/s` : '', c.hit?.length ? 'hit ' + c.hit.map((t) => t.toFixed(2)) : '', steps.length ? 'steps ' + steps.map(([t, q]) => t.toFixed(2) + (q > 0 ? 'R' : 'L')).join(' ') : '', c.note || '', lie(s) && `lies at first${lie(s)}`, lie(e) && `lies at last${lie(e)}`); }
}
let head = Buffer.from(JSON.stringify({ bones: KEEP, clips })); head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]); const size = Buffer.alloc(4); size.writeUInt32LE(head.length); fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'moves.bin'), Buffer.concat([size, head, ...bin])); console.log(Object.keys(clips).length, 'moves,', ((total * 2 + head.length) / 1024).toFixed(0), 'KB');
