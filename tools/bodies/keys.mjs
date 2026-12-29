// Moves nobody captured: poses set by hand and solved on the bones of the very body that will play them, so that two hands really meet
// on one handle and a cup really reaches the mouth.
//   x is his left, y up, z the way he faces. Angles in degrees: x bows forward, y turns to his left, z leans to his right.
// A key: { hips, spine, chest, neck, head, clavL ...: turns on top of the pose below,  at: hips moved (leg lengths),
//   R, L: hands { p, f, y, z, e, tilt }, FL, FR: feet { p: [x, z], yaw, up, tip } (leg lengths; the ball of the foot; tip lifts the heel) }.
// A hand: p where the palm is, y where the thumb points (a blade, a bow's limb), z where the knuckles point (its edge, the flight), e the elbow.
//   f: mid  from the middle of the shoulders along the axes of the world, in arm lengths (default)     chest  the same, turned with the chest
//      root from the ground under him, leg lengths     head  from the head joint, metres of a man     R, L  from the other palm along what it holds, metres
import fs from 'node:fs';
import { qmul, qinv, qnorm, qrot, qaxis, qarc, qslerp, qbasis, qlog, qexp, qtwist } from './bvh.mjs';
import { BONES, BI, V3 } from './human.mjs';

const { sub, add, mul, dot, cross, unit } = V3, DEG = Math.PI / 180, len = (v) => Math.hypot(...v), I = [0, 0, 0, 1], clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const N = BONES.length, PARENT = BONES.map(([, p]) => (p ? BI[p] : -1));
export const euler = ([x = 0, y = 0, z = 0]) => qmul(qaxis(0, 1, 0, y * DEG), qmul(qaxis(1, 0, 0, x * DEG), qaxis(0, 0, 1, z * DEG)));
export const near = (a, b) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? b.map((v) => -v) : b);
export const PALM = { along: 0.62, deep: 0.022 }; // the middle of the fist: share of the way to the knuckles, metres under them for a man (js/creatures/bodies.js uses the same)
const square = (y, z) => { const Y = unit(y), Z = unit(sub(z, mul(Y, dot(z, Y)))); return qbasis(cross(Y, Z), Y); };

export class Fig {
  constructor(file) {
    const b = fs.readFileSync(file), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))), at = Object.fromEntries(j.nodes.map((n) => [n.name, n.translation || [0, 0, 0]]));
    this.off = BONES.map(([n]) => at[n]); this.rest = this.off[0]; this.leg = len(at.shinL) + len(at.footL); this.arm = len(at.foreR) + len(at.handR); this.size = this.arm / 0.474; this.face = len(at.head) / 0.098;
    this.ankle = this.rest[1] + at.legL[1] + at.shinL[1] + at.footL[1]; this.toe = this.ankle + at.toeL[1]; this.palm = len(at.fingR) * PALM.along; this.worst = [];
  }
  world(L) { const G = []; for (let i = 0; i < N; i++) G.push(PARENT[i] < 0 ? L[i] : qmul(G[PARENT[i]], L[i])); return G; }
  local(G) { return G.map((q, i) => (PARENT[i] < 0 ? qnorm(q) : qnorm(qmul(qinv(G[PARENT[i]]), q)))); }
  place(G, H) { const P = [H]; for (let i = 1; i < N; i++) P.push(add(P[PARENT[i]], qrot(G[PARENT[i]], this.off[i]))); return P; }

  // Two bones reach for a point, the joint between them points to `out`. Returns both directions and the axis of the joint
  two(from, la, lb, want, out) {
    const d0 = sub(want, from), far = clamp(len(d0), Math.abs(la - lb) + 0.02, (la + lb) * 0.998), dir = unit(d0); let o = sub(out, mul(dir, dot(out, dir))); if (len(o) < 1e-4) o = Math.abs(dir[1]) < 0.9 ? [0, -1, 0] : [0, 0, 1]; o = unit(sub(o, mul(dir, dot(o, dir))));
    const ca = clamp((la * la + far * far - lb * lb) / (2 * la * far), -1, 1), sa = Math.sqrt(1 - ca * ca), a = add(mul(dir, ca), mul(o, sa)), mid = add(from, mul(a, la)), b = unit(sub(add(from, mul(dir, far)), mid)); return { a, b, n: unit(cross(o, dir)), short: len(d0) / (la + lb) };
  }
  frame(f, G, P) { // origin, axes and unit in which a hand is given
    if (f === 'root') return [[0, 0, 0], I, this.leg]; if (f === 'head') return [P[BI.head], G[BI.head], this.face]; if (f === 'R' || f === 'L') { const [q, p] = this.held(f, G, P); return [p, q, this.arm / 0.708]; }
    const c = add(P[BI.chest], qrot(G[BI.chest], mul(add(add(this.off[BI.clavL], this.off[BI.armL]), add(this.off[BI.clavR], this.off[BI.armR])), 0.5))); return [c, f === 'chest' ? G[BI.chest] : I, this.arm];
  }
  grip(s, tilt = 0) { const f = s === 'R' ? -1 : 1, c = Math.cos(tilt), n = Math.sin(tilt); return square([n * f, 0, c], [c * f, 0, -n]); } // axes of a held thing in the bone of the hand
  inPalm(s) { return [(s === 'R' ? -1 : 1) * this.palm, -PALM.deep * this.size, 0]; }
  held(s, G, P) { const h = BI['hand' + s]; return [qmul(G[h], this.grip(s, this.tilt?.[s])), add(P[h], qrot(G[h], this.inPalm(s)))]; }

  hand(L, H, s, t) {
    const arm = BI['arm' + s], fore = BI['fore' + s], hand = BI['hand' + s], clav = BI['clav' + s], x = s === 'R' ? -1 : 1, la = len(this.off[fore]), lb = len(this.off[hand]), G = this.world(L), P = this.place(G, H), [o, q, u] = this.frame(t.f || 'mid', G, P);
    const palm = add(o, qrot(q, mul(t.p, u))), turn = t.f === 'chest' ? q : I, e = qrot(turn, t.e || [0.55 * x, -0.8, -0.3]), c0 = L[clav]; (this.tilt ||= {})[s] = t.tilt || 0;
    let want = t.y ? qmul(qmul(q, square(t.y, t.z)), qinv(this.grip(s, t.tilt || 0))) : null, gh = want, wrist = want ? sub(palm, qrot(want, this.inPalm(s))) : palm;
    for (let k = 0; k < 4; k++) {
      const g = this.world(L), p = this.place(g, H), r = this.two(p[arm], la, lb, wrist, e), ax = s === 'R' ? [mul(r.a, -1), r.n] : [r.a, mul(r.n, -1)], ga = qbasis(ax[0], ax[1]), bx = s === 'R' ? mul(r.b, -1) : r.b; let gf = qbasis(bx, ax[1]); this.short = r.short;
      const chest = g[BI.chest], d = qrot(qinv(chest), r.a), lift = Math.max(0, d[1] + 0.25) * 0.42, pull = clamp(d[2], -0.3, 1) * 0.28; L[clav] = qnorm(qmul(qmul(c0, qaxis(0, 1, 0, -x * pull)), qaxis(0, 0, 1, x * lift)));
      const gc = qmul(chest, L[clav]); if (want) { // a wrist only bends so far
        const h = qnorm(qmul(qinv(gf), want)); let tw = near(I, qtwist(h, [1, 0, 0])), sw = near(I, qmul(h, qinv(tw))); const ta = 2 * Math.acos(clamp(tw[3], -1, 1)) / DEG, sa = 2 * Math.acos(clamp(sw[3], -1, 1)) / DEG; if (k === 3) this.worst.push([s, r.short, sa, ta]);
        if (sa > 62) sw = qslerp(I, sw, 62 / sa); if (ta > 160) tw = qslerp(I, tw, 160 / ta); gh = qmul(gf, qmul(sw, tw)); gf = qnorm(qmul(gf, qslerp(I, tw, 0.5))); wrist = sub(palm, qrot(gh, this.inPalm(s)));
      }
      L[arm] = qnorm(qmul(qinv(gc), ga)); L[fore] = qnorm(qmul(qinv(ga), gf)); L[hand] = gh ? qnorm(qmul(qinv(gf), gh)) : I;
    }
  }
  // the pose of one key without the legs
  solve(base, k) {
    const L = base.L.map((q) => [...q]), H = add(base.H, mul(k.at || [0, 0, 0], this.leg)); for (const [b] of BONES) if (k[b]) L[BI[b]] = qnorm(qmul(L[BI[b]], euler(k[b])));
    for (const s of k.L && k.R && k.R.f === 'L' ? ['L', 'R'] : ['R', 'L']) if (k[s]) this.hand(L, H, s, k[s]); return { L, H };
  }
  feet(base, k) { // where the feet are: as numbers, so that they can glide from key to key
    const G = this.world(base.L), P = this.place(G, base.H), out = []; for (const s of ['L', 'R']) { const d = qrot(G[BI['foot' + s]], [0, 0, 1]), t = P[BI['toe' + s]], o = k['F' + s] || {}; out.push(o.p?.[0] ?? t[0] / this.leg, o.p?.[1] ?? t[2] / this.leg, o.yaw ?? Math.atan2(d[0], d[2]) / DEG, o.up ?? 0, o.tip ?? 0, o.knee ?? 0); } return out;
  }
  legs(L, H, F) { // puts the feet there; hips that stand too high come down. Returns what the feet do: bit 1 left, bit 2 right on the ground
    let bits = 0, drop = 0; const g0 = L[0], spec = ['L', 'R'].map((s, i) => { const [x, z, yaw, up, tip, knee] = F.slice(i * 6, i * 6 + 6), gf = qmul(qaxis(0, 1, 0, yaw * DEG), qaxis(1, 0, 0, tip * DEG)), ball = [x * this.leg, this.toe + up * this.leg, z * this.leg], ankle = sub(ball, qrot(gf, this.off[BI['toe' + s]])), hip = add(H, qrot(g0, this.off[BI['leg' + s]])), flat = Math.hypot(ankle[0] - hip[0], ankle[2] - hip[2]), v = Math.sqrt(Math.max(0, (this.leg * 0.996) ** 2 - flat * flat)); drop = Math.max(drop, hip[1] - ankle[1] - v); if (up < 0.02) bits |= 1 << i; return { s, yaw, gf, ankle, up, knee }; });
    H[1] -= drop; for (const { s, yaw, gf, ankle, up, knee } of spec) {
      const x = s === 'L' ? 1 : -1, leg = BI['leg' + s], shin = BI['shin' + s], hip = add(H, qrot(g0, this.off[leg])), hf = qrot(g0, [0, 0, 1]), w = (yaw + x * 7 + knee) * DEG, out = unit([Math.sin(w) + hf[0] * 0.35, Math.max(0, hf[1]) * 0.5, Math.cos(w) + hf[2] * 0.35]), r = this.two(hip, len(this.off[shin]), len(this.off[BI['foot' + s]]), ankle, out), G1 = qbasis(r.n, mul(r.a, -1)), G2 = qbasis(r.n, mul(r.b, -1));
      L[leg] = qnorm(qmul(qinv(g0), G1)); L[shin] = qnorm(qmul(qinv(G1), G2)); L[BI['foot' + s]] = qnorm(qmul(qinv(G2), gf)); L[BI['toe' + s]] = up < 0.02 ? qnorm(qmul(qinv(gf), qaxis(0, 1, 0, yaw * DEG))) : I;
    } return bits;
  }

  // Keys -> 60 poses a second. Between two keys everything moves without stops; only where a movement turns round it comes to rest.
  // spec: { secs, keys: [[seconds, key or number of an earlier key], ...], loop, glue: hand that is solved anew in every frame, breath: [degrees, seconds], shake: [{ t: [from, to], deg, hz, on: [bones] }] }
  film(base, spec, HZ = 60) {
    const K = []; let last = {}; const part = (a, b) => (b && a && (!b.f || b.f === (a.f || 'mid')) ? { ...a, ...b } : b ?? a); // a hand keeps its frame until another one is named
    for (const [t, k] of spec.keys) { if (typeof k === 'number') { last = K[k].k; K.push({ ...K[k], t }); continue; } last = { ...last, ...k, R: part(last.R, k.R), L: part(last.L, k.L), FL: k.FL ? { ...last.FL, ...k.FL } : last.FL, FR: k.FR ? { ...last.FR, ...k.FR } : last.FR, flat: k.flat || t === spec.loop?.[0] }; const p = this.solve(base, last); K.push({ t, k: last, L: p.L, H: p.H, F: this.feet(base, last), g: spec.glue && last[spec.glue] ? [...last[spec.glue].p, ...(last[spec.glue].y || []), ...(last[spec.glue].z || [])] : null }); }
    const n = K.length, ring = spec.loop === true, rate = (i, of) => { // speed at key i, per second: none where the direction changes
      const has = (j) => (j >= 0 && j < n - 1), a = has(i - 1) ? i - 1 : ring ? n - 2 : -1, b = has(i) ? i : ring ? 0 : -1; if (a < 0 || b < 0 || K[i].k.flat) return null; const da = K[a + 1].t - K[a].t, db = K[b + 1].t - K[b].t, u = of(a), v = of(b); return u.map((x, c) => { const p = x / da, q = v[c] / db; return p * q <= 0 ? 0 : (2 * p * q) / (p + q); });
    }, nums = (get) => { const D = K.slice(1).map((k, i) => get(k).map((v, c) => v - get(K[i])[c])), M = K.map((_, i) => rate(i, (j) => D[j]) || D[0].map(() => 0)); return (i, u, dt) => { const u2 = u * u, u3 = u2 * u; return get(K[i]).map((v, c) => v + D[i][c] * (3 * u2 - 2 * u3) + dt * (M[i][c] * (u3 - 2 * u2 + u) + M[i + 1][c] * (u3 - u2))); }; };
    const turns = BONES.map((_, b) => { const D = K.slice(1).map((k, i) => qlog(qmul(qinv(K[i].L[b]), k.L[b]))), M = K.map((_, i) => rate(i, (j) => D[j]) || [0, 0, 0]); return (i, u, dt) => { const u2 = u * u, u3 = u2 * u; return qnorm(qmul(K[i].L[b], qexp(D[i].map((v, c) => v * (3 * u2 - 2 * u3) + dt * (M[i][c] * (u3 - 2 * u2 + u) + M[i + 1][c] * (u3 - u2)))))); }; });
    const hips = nums((k) => k.H), foot = nums((k) => k.F), glue = K.every((k) => k.g) ? nums((k) => k.g) : null, count = Math.round(spec.secs * HZ) + (ring ? 0 : 1), frames = [], bits = [];
    for (let f = 0; f < count; f++) {
      const t = f / HZ; let i = 0; while (i < n - 2 && t >= K[i + 1].t) i++; const dt = K[i + 1].t - K[i].t, u = clamp((t - K[i].t) / dt, 0, 1), L = turns.map((q) => q(i, u, dt)), H = hips(i, u, dt);
      if (spec.breath) { const [a, T] = spec.breath, s = Math.sin((t / T) * Math.PI * 2), c = Math.sin((t / T) * Math.PI * 2 - 0.7); L[BI.spine] = qmul(L[BI.spine], qaxis(1, 0, 0, -a * 0.35 * s * DEG)); L[BI.chest] = qmul(L[BI.chest], qaxis(1, 0, 0, -a * s * DEG)); L[BI.neck] = qmul(L[BI.neck], qaxis(1, 0, 0, a * 0.9 * c * DEG)); L[BI.clavL] = qmul(L[BI.clavL], qaxis(0, 0, 1, a * 0.8 * s * DEG)); L[BI.clavR] = qmul(L[BI.clavR], qaxis(0, 0, 1, -a * 0.8 * s * DEG)); H[1] += a * 0.0012 * s * this.leg; }
      for (const q of spec.shake || []) { const [a, b] = q.t || [0, spec.secs], w = q.t ? smooth(a, a + 0.08, t) * (1 - smooth(b - 0.15, b, t)) : 1; if (w > 0) q.on.forEach((name, j) => { const hz = q.t ? q.hz : Math.round(q.hz * spec.secs) / spec.secs, p = t * hz * Math.PI * 2, d = q.deg * w * DEG; L[BI[name]] = qmul(L[BI[name]], qexp([d * Math.sin(p + j * 1.7), d * 0.7 * Math.sin(p * (q.t ? 0.83 : 1) + j * 2.9 + 1), d * 0.8 * Math.sin(p * (q.t ? 1.13 : 2) + j + 2)])); }); }
      bits.push(spec.legs === false ? 3 : this.legs(L, H, foot(i, u, dt))); if (glue) { const g = glue(i, u, dt), s = spec.glue; for (const o of s === 'L' ? ['R'] : ['L']) this.tilt[o] = K[i].k[o]?.tilt || 0; L[BI['clav' + s]] = [...base.L[BI['clav' + s]]]; this.hand(L, H, s, { ...K[i].k[s], p: g.slice(0, 3), y: g.length > 3 ? g.slice(3, 6) : undefined, z: g.slice(6, 9) }); } frames.push({ L, H });
    }
    return { frames, contacts: [0, 1].map((s) => bits.map((b) => (b >> s) & 1)) };
  }
}
