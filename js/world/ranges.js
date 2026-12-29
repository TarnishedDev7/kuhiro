// The mountains beyond the village: a fixed mesh of right-angled triangles, each cut in half only where the eye could tell the difference.
// tools/build-ranges.mjs decides (data/ranges.bin, one bit for each triangle), this file turns the bits back into triangles.
export const BLOCK = 64; // samples along a block, the largest triangle
// each map with the blocks it leaves free (x0, z0, x1, z1): round the village the moving grids take over, and the backdrop goes round the big map
export const MAPS = [{ cells: 2048, hole: [8, 18, 15, 25] }, { cells: 512, hole: [3, 3, 5, 5] }];

// Visits the triangles of a map in a fixed order. split(mx, mz) says whether to cut the long side at that point, leaf(a.., b.., c..) gets what stays whole.
export function walk({ cells, hole }, split, leaf) {
  const [x0, z0, x1, z1] = hole.map((v) => v * BLOCK), go = (ax, az, bx, bz, cx, cz) => {
    const long = Math.max(Math.abs(ax - bx), Math.abs(az - bz)), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (long === BLOCK && ax !== bx && az !== bz && mx > x0 && mx < x1 && mz > z0 && mz < z1) return;
    if (long > BLOCK || (long > 1 && split(mx, mz))) { go(cx, cz, ax, az, mx, mz); go(bx, bz, cx, cz, mx, mz); } else leaf(ax, az, bx, bz, cx, cz);
  };
  go(0, 0, cells, cells, cells, 0); go(cells, cells, 0, 0, 0, cells);
}

// Where the free space round the village lies in the world: x0, z0, x1, z1
export const holeOf = (hf) => MAPS[0].hole.map((v) => ((v * BLOCK + 0.5) / hf.n - 0.5) * hf.size);

// position, and for each wedge of the circle round the village its triangles
export function unfold(hf, bytes, wedges) {
  const pos = [], parts = Array.from({ length: wedges }, () => []), [x0, z0, x1, z1] = holeOf(hf), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; let bit = 0;
  for (const [k, map] of MAPS.entries()) {
    const n = map.cells, w = n + 1, seen = new Int32Array(w * w), hole = map.hole.map((v) => v * BLOCK), far = k > 0, depth = far ? 90 : 14, F = hf.F, fn = hf.fn;
    const at = far ? (i) => (i / n - 0.5) * hf.world.farSize : (i) => ((Math.min(i, n) + 0.5) / n - 0.5) * hf.size;
    // between the coarse samples of the backdrop a curve keeps the summits at their height
    const f = (i, j) => F[Math.max(0, Math.min(fn - 1, j)) * fn + Math.max(0, Math.min(fn - 1, i))], row = (i, j) => (9 * (f(i - 1, j) + f(i, j)) - f(i - 2, j) - f(i + 1, j)) / 16;
    const h = far ? (i, j) => (9 * (row(i, j - 1) + row(i, j)) - row(i, j - 2) - row(i, j + 1)) / 16 : (i, j) => hf.H[Math.min(j, n - 1) * n + Math.min(i, n - 1)];
    const vert = (i, j) => { const q = j * w + i; if (!seen[q]) { pos.push(at(i), h(i, j), at(j)); seen[q] = pos.length / 3; } return seen[q] - 1; };
    const rim = (i, j) => (i === hole[0] || i === hole[2]) && j >= hole[1] && j <= hole[3] ? 1 : (j === hole[1] || j === hole[3]) && i >= hole[0] && i <= hole[2] ? 2 : 0;
    walk(map, () => (bytes[bit >> 3] >> (bit++ & 7)) & 1, (ax, az, bx, bz, dx, dz) => {
      const a = vert(ax, az), b = vert(bx, bz), c = vert(dx, dz), ang = Math.atan2(at((ax + bx + dx) / 3) - cx, at((az + bz + dz) / 3) - cz), p = parts[Math.floor((ang / (Math.PI * 2) + 1) * wedges) % wedges];
      if ((bx - ax) * (dz - az) - (bz - az) * (dx - ax) < 0) p.push(a, b, c); else p.push(a, c, b);
      for (const [px, pz, qx, qz, u, v] of [[ax, az, bx, bz, a, b], [bx, bz, dx, dz, b, c], [dx, dz, ax, az, c, a]]) { // a hem hangs down along the rim, so that no light comes through between two meshes
        if (!((px === qx && (px === hole[0] || px === hole[2])) || (pz === qz && (pz === hole[1] || pz === hole[3]))) || !rim(px, pz) || !rim(qx, qz)) continue;
        const l = pos.length / 3; pos.push(pos[u * 3], pos[u * 3 + 1] - depth, pos[u * 3 + 2], pos[v * 3], pos[v * 3 + 1] - depth, pos[v * 3 + 2]); p.push(u, v, l, v, l + 1, l, u, l, v, v, l, l + 1);
      }
    });
    bit = (bit + 7) & ~7;
  }
  return { pos: new Float32Array(pos), parts };
}
