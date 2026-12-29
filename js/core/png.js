// Exact PNG decoder. The browser's own image pipeline may alter pixel values, which would put bumps in a heightmap.
export async function loadPNG(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  const buf = new Uint8Array(await res.arrayBuffer()), dv = new DataView(buf.buffer);
  let p = 8, w = 0, h = 0, bd = 8, ct = 0;
  const idat = [];
  while (p < buf.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(buf[p + 4], buf[p + 5], buf[p + 6], buf[p + 7]);
    if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); bd = buf[p + 16]; ct = buf[p + 17]; }
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct], bpp = (ch * bd) / 8, st = w * bpp;
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const out = new Uint8Array(st * h);
  for (let y = 0, q = 0; y < h; y++) {
    const f = raw[q++], o = y * st, u = o - st;
    if (f === 0) out.set(raw.subarray(q, q + st), o);
    else for (let x = 0; x < st; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[u + x] : 0; let v = raw[q + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else { const c = x >= bpp && y ? out[u + x - bpp] : 0, pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[o + x] = v;
    }
    q += st;
  }
  return { w, h, ch, bitDepth: bd, data: out };
}
