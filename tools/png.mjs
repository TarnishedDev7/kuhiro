// Minimal PNG reader/writer (8 and 16 bit, non-interlaced). No dependencies.
import zlib from 'node:zlib';

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => {
  let c = ~0;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};
const paeth = (a, b, c) => {
  const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

export function decodePNG(buf) {
  let p = 8, w, h, bd, ct;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bd = d[8]; ct = d[9]; }
    if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct], bpp = (ch * bd) / 8, stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat)), out = new Uint8Array(stride * h);
  let q = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[q++], o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[o - stride + x] : 0, c = x >= bpp && y ? out[o - stride + x - bpp] : 0;
      let v = raw[q++];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) v += paeth(a, b, c);
      out[o + x] = v;
    }
  }
  return { w, h, ch, bitDepth: bd, data: out };
}

// px: Uint8Array of interleaved bytes (16 bit samples are big-endian)
export function encodePNG(w, h, ch, bitDepth, px) {
  const bpp = (ch * bitDepth) / 8, stride = w * bpp, raw = Buffer.alloc((stride + 1) * h), t = [new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride)];
  for (let y = 0; y < h; y++) {
    const o = y * stride, sums = [0, 0, 0];
    for (let x = 0; x < stride; x++) {
      const v = px[o + x], a = x >= bpp ? px[o + x - bpp] : 0, b = y ? px[o - stride + x] : 0, c = x >= bpp && y ? px[o - stride + x - bpp] : 0;
      t[0][x] = v - a; t[1][x] = v - b; t[2][x] = v - paeth(a, b, c);
      for (let k = 0; k < 3; k++) sums[k] += t[k][x] < 128 ? t[k][x] : 256 - t[k][x];
    }
    const best = sums.indexOf(Math.min(...sums));
    raw[y * (stride + 1)] = [1, 2, 4][best];
    raw.set(t[best], y * (stride + 1) + 1);
  }
  const chunk = (type, d) => {
    const b = Buffer.alloc(12 + d.length);
    b.writeUInt32BE(d.length, 0); b.write(type, 4, 'latin1'); b.set(d, 8);
    b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = bitDepth; ihdr[9] = { 1: 0, 2: 4, 3: 2, 4: 6 }[ch];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 7 })), chunk('IEND', Buffer.alloc(0))]);
}
