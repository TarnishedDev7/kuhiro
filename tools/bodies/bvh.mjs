// Reads a BVH motion capture file and gives world positions and rotations of its joints.
import fs from 'node:fs';

export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qnorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
export const qrot = (q, v) => { const [x, y, z, w] = q, [a, b, c] = v, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; };
export const qaxis = (x, y, z, a) => { const s = Math.sin(a / 2), l = Math.hypot(x, y, z) || 1; return [x / l * s, y / l * s, z / l * s, Math.cos(a / 2)]; };
export const qarc = (a, b) => { // shortest rotation that takes direction a to direction b
  const la = Math.hypot(...a), lb = Math.hypot(...b), d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb); if (d < -0.99999) return Math.abs(a[0]) < 0.9 * la ? qaxis(0, a[2], -a[1], Math.PI) : qaxis(-a[2], 0, a[0], Math.PI);
  return qnorm([(a[1] * b[2] - a[2] * b[1]) / (la * lb), (a[2] * b[0] - a[0] * b[2]) / (la * lb), (a[0] * b[1] - a[1] * b[0]) / (la * lb), 1 + d]);
};
export const qslerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1; } let k0 = 1 - t, k1 = t; if (d < 0.9995) { const th = Math.acos(d), sn = Math.sin(th); k0 = Math.sin(k0 * th) / sn; k1 = Math.sin(k1 * th) / sn; } return qnorm([a[0] * k0 + b[0] * k1 * s, a[1] * k0 + b[1] * k1 * s, a[2] * k0 + b[2] * k1 * s, a[3] * k0 + b[3] * k1 * s]); };

export function readBVH(file) {
  const tok = fs.readFileSync(file, 'utf8'), cut = tok.indexOf('MOTION'), head = tok.slice(0, cut).split(/\s+/), joints = [], stack = []; let i = 0, ch = 0, last = null;
  while (i < head.length) {
    const t = head[i];
    if (t === 'ROOT' || t === 'JOINT') { last = { name: head[i + 1], parent: stack.length ? stack[stack.length - 1] : -1, off: [0, 0, 0], ch: [], at: 0 }; joints.push(last); i += 2; }
    else if (t === 'End') { last = { name: joints[stack[stack.length - 1]].name + '_end', parent: stack[stack.length - 1], off: [0, 0, 0], ch: [], at: 0, end: true }; joints.push(last); i += 2; }
    else if (t === '{') { stack.push(joints.indexOf(last)); i++; } else if (t === '}') { stack.pop(); i++; }
    else if (t === 'OFFSET') { last.off = [+head[i + 1], +head[i + 2], +head[i + 3]]; i += 4; }
    else if (t === 'CHANNELS') { const n = +head[i + 1]; last.ch = head.slice(i + 2, i + 2 + n); last.at = ch; ch += n; i += 2 + n; } else i++;
  }
  const lines = tok.slice(cut).split('\n'), dt = parseFloat(lines.find((l) => /Frame Time/.test(l)).split(':')[1]), rows = []; for (const l of lines.slice(3)) { const v = l.trim(); if (v) rows.push(Float32Array.from(v.split(/\s+/).map(Number))); }
  const R = Math.PI / 180, ix = Object.fromEntries(joints.map((j, k) => [j.name, k]));
  // world position (metres) and rotation of every joint in one frame; UNIT turns the file's units into metres
  const UNIT = 0.056444, AX = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
  const pose = (f) => { const row = rows[Math.max(0, Math.min(rows.length - 1, f))], P = [], Q = []; joints.forEach((j, k) => { let q = [0, 0, 0, 1], t = j.off; if (j.ch.length) { const p = [...j.off]; let moved = false; j.ch.forEach((c, n) => { const v = row[j.at + n]; if (c.endsWith('position')) { p['XYZ'.indexOf(c[0])] = v; moved = true; } else q = qmul(q, qaxis(...AX[c[0]], v * R)); }); if (moved) t = p; } if (j.parent < 0) { P[k] = t.map((v) => v * UNIT); Q[k] = q; } else { const w = qrot(Q[j.parent], t); P[k] = P[j.parent].map((v, n) => v + w[n] * UNIT); Q[k] = qmul(Q[j.parent], q); } }); return { P, Q }; };
  return { joints, ix, frames: rows.length, dt, pose };
}
export const qbasis = (x, y) => { // the rotation that turns the x and y axis into these two directions (at right angles to each other)
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t = m[0] + m[4] + m[8]; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; } else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; } else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; }
  return qnorm(q);
};
export const qlog = (q) => { const w = q[3] < 0 ? -1 : 1, s = Math.hypot(q[0], q[1], q[2]), a = s < 1e-7 ? 2 : (2 * Math.atan2(s, q[3] * w)) / s; return [q[0] * w * a, q[1] * w * a, q[2] * w * a]; }; // as an axis times an angle
export const qexp = (v) => { const a = Math.hypot(...v), k = a < 1e-7 ? 0.5 : Math.sin(a / 2) / a; return [v[0] * k, v[1] * k, v[2] * k, Math.cos(a / 2)]; };
export const qtwist = (q, ax) => { const d = q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2], t = [ax[0] * d, ax[1] * d, ax[2] * d, q[3]], l = Math.hypot(...t); return l < 1e-6 ? [0, 0, 0, 1] : t.map((v) => v / l); }; // the part of a turn that goes round the axis
