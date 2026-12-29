// Builds every person and yeti of the game: assets/models/body_<name>.glb and assets/tex/body_<name>.jpg.
//   node tools/build-bodies.mjs [name ...] [--src folder] [--npm folder] [--size 512]
// src holds the downloaded sources: mh (data of MakeHuman), packs (its asset packs, unpacked) and cloth (fabrics of Poly Haven), all named in
// assets/CREDITS.txt. npm is a node_modules folder with sharp and meshoptimizer.
// What each figure looks like is written in tools/bodies/recipes.mjs; this file only follows a recipe.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Base, BONES, BI, fit, V3 } from './bodies/human.mjs';
import { visible, simplify, islands, pack, toAtlas, top4, writeGLB, Rays } from './bodies/mesh.mjs';
import { Photo, bake, furMap } from './bodies/paint.mjs';
import { swell, grow, tuck, press } from './bodies/extra.mjs';
import { furCards } from './bodies/materials.mjs';
import { KINDS } from './bodies/recipes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const SRC = opt('src', path.join(HERE, '.cache/bodies')), NPM = opt('npm', path.join(HERE, '.cache/npm')), SIZE = Number(opt('size', 512)), wanted = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const need = createRequire(path.join(NPM, 'x.js')), sharp = need('sharp'), { MeshoptSimplifier } = await import(pathToFileURL(need.resolve('meshoptimizer'))); await MeshoptSimplifier.ready;
const file = (f) => path.join(SRC, f), N = BONES.length, OUT = path.join(ROOT, 'assets');
const base = new Base(SRC), photos = new Map();
const photo = (f, size = 1024, box = null) => { const k = `${f}|${size}|${box}`; if (!photos.has(k)) photos.set(k, Photo.open(sharp, file(f), size, box)); return photos.get(k); };
const random = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// A picture that lies on its own thin mesh above the skin (eyebrows, beards, hair caps) and gets painted onto what is under it.
class Overlay {
  constructor(p, pic, o = {}) { this.p = p; this.pic = pic; this.rays = new Rays([p]); this.o = o; }
  at(p, n, out) {
    const far = this.o.far || 0.05, back = this.o.back || 0.02; if (this.rays.hit(p[0] + n[0] * far, p[1] + n[1] * far, p[2] + n[2] * far, -n[0], -n[1], -n[2], far + back) === Infinity) return 0; const t = this.rays.tri[this.rays.last], q = this.p, v = [0, 1, 2].map((c) => q.idx[t * 3 + c]), P = v.map((i) => [q.pos[i * 3], q.pos[i * 3 + 1], q.pos[i * 3 + 2]]);
    const e1 = V3.sub(P[1], P[0]), e2 = V3.sub(P[2], P[0]), g = V3.cross(e1, e2), gg = V3.dot(g, g); const h = V3.sub(p, P[0]), a = V3.dot(V3.cross(h, e2), g) / gg, b = V3.dot(V3.cross(e1, h), g) / gg, c = 1 - a - b; this.pic.at(q.uv[v[0] * 2] * c + q.uv[v[1] * 2] * a + q.uv[v[2] * 2] * b, q.uv[v[0] * 2 + 1] * c + q.uv[v[1] * 2 + 1] * a + q.uv[v[2] * 2 + 1] * b, out); return out[3];
  }
}

async function build(name) {
  const R = KINDS[name], t0 = Date.now(), rnd = random(R.seed || 1); if (!R) throw new Error('no recipe ' + name);
  // the figure itself
  const P = base.shape(R.base), ys = () => { let lo = 1e9, hi = -1e9; for (const f of base.obj.faces) if (f.g === 'body') for (const v of f.v) { lo = Math.min(lo, P[v * 3 + 1]); hi = Math.max(hi, P[v * 3 + 1]); } return [lo, hi]; };
  base.curl(P, R.curl ?? 1); if (R.build) base.build(P, R.build); { const [lo, hi] = ys(), k = R.height / (hi - lo); for (let i = 0; i < P.length; i += 3) { P[i] *= k; P[i + 1] = (P[i + 1] - lo) * k; P[i + 2] *= k; } }
  const J = (b, end) => base.joint(P, b, end), marks = () => { const eye = J('eye.L'), size = (eye[0] * 2) / 0.062, mouth = J('oris05'), nose = [0, 0, -9]; for (let i = 0; i < base.n; i++) if (Math.abs(P[i * 3]) < 0.006 * size && P[i * 3 + 1] > mouth[1] && P[i * 3 + 1] < eye[1] && P[i * 3 + 2] > nose[2]) { nose[1] = P[i * 3 + 1]; nose[2] = P[i * 3 + 2]; } return { eye, size, mouth, nose, chin: J('jaw', 'tail'), top: J('head', 'tail') }; };
  if (R.sculpt) press(P, R.sculpt(marks(), base.skeleton(P))); const skel = base.skeleton(P);
  if (R.flesh) { base.build(P, R.flesh, true); press(P, R.mass((n) => skel[BI[n]].head)); for (let i = 1; i < P.length; i += 3) P[i] = Math.max(P[i], 0); } // more flesh on the same bones
  const E = { base, P, photo, fit: (f) => fit(base, P, file(f)), rnd, Overlay, skel, fur: furMap(skel), at: (n) => skel[BI[n]].head, J, land: marks() };
  // clothes and skin
  const wear = await R.wear(E), parts = wear.parts;
  if (R.swell) for (const p of parts) if (p.furry) swell(p, R.swell); tuck(parts);
  visible(parts, { ring: R.ring ?? 1, inside: wear.inside }); const occluders = parts.map((p) => ({ ...p, idx: p.idx.slice() }));
  for (const p of parts) { if (p.warp) { const keep = p.pos, lips = base.lips(); p.pos = p.warp(p); simplify(p, MeshoptSimplifier, (i) => (lips.has(p.own[i]) ? 1 : 0)); p.pos = keep; } else simplify(p, MeshoptSimplifier); }
  let floor = 1e9; for (const p of parts) for (const i of p.idx) floor = Math.min(floor, p.pos[i * 3 + 1]);
  // texture
  const list = []; for (const p of parts) { p.isl = islands(p).filter((q) => q.tris.length); list.push(...p.isl); } const px = pack(list, SIZE), pic = bake(parts, SIZE, { reach: 0.3 * (R.height / 1.7) }); fs.mkdirSync(path.join(OUT, 'tex'), { recursive: true }); fs.mkdirSync(path.join(OUT, 'models'), { recursive: true }); const tex = path.join(OUT, 'tex', `body_${name}.jpg`); await sharp(pic, { raw: { width: SIZE, height: SIZE, channels: 3 } }).sharpen({ sigma: 0.7 }).jpeg({ quality: 84, mozjpeg: true }).toFile(tex);
  // one mesh for all parts, corners shared where they agree
  const M = { name: 'body', pos: [], nrm: [], uv: [], joints: [], weights: [], idx: [] }; for (const p of parts) for (const q of p.isl) { const seen = new Map(); for (const t of q.tris) for (let c = 0; c < 3; c++) { const i = p.idx[t * 3 + c]; if (!seen.has(i)) { seen.set(i, M.pos.length / 3); M.pos.push(p.pos[i * 3], p.pos[i * 3 + 1] - floor, p.pos[i * 3 + 2]); M.nrm.push(p.nrm[i * 3], p.nrm[i * 3 + 1], p.nrm[i * 3 + 2]); const a = toAtlas(q, p.uv[i * 2], p.uv[i * 2 + 1]); M.uv.push(a[0] / SIZE, 1 - a[1] / SIZE); const [j, w] = top4(p.W, p.own[i]); M.joints.push(...j); M.weights.push(...w); } M.idx.push(seen.get(i)); } }
  const meshes = [M]; if (wear.cards) { const F = { name: 'fur', pos: [], nrm: [], uv: [], joints: [], weights: [], color: [], idx: [] }; for (const spec of wear.cards) { const src = (spec.on || parts.filter((p) => p.furry)).map((p) => occluders[parts.indexOf(p)] || p), g = grow(src, spec, rnd, occluders), at = F.pos.length / 3; for (const k of ['pos', 'nrm', 'uv', 'joints', 'weights', 'color']) for (const v of g[k]) F[k].push(v); for (const i of g.idx) F.idx.push(i + at); } for (let i = 1; i < F.pos.length; i += 3) F.pos[i] -= floor; if (F.idx.length) meshes.push(F); }
  const bonesOut = skel.map((b) => ({ ...b, head: [b.head[0], b.head[1] - floor, b.head[2]], off: b.parent < 0 ? [b.off[0], b.off[1] - floor, b.off[2]] : b.off }));
  const glb = writeGLB(meshes, bonesOut, { kind: R.kind, height: +(R.height + (R.tall || 0) - floor).toFixed(3), ...R.extras }), gf = path.join(OUT, 'models', `body_${name}.glb`); fs.writeFileSync(gf, glb);
  console.log(name.padEnd(12), parts.map((p) => `${p.name} ${p.idx.length / 3}`).join(', '), meshes[1] ? `| cards ${meshes[1].idx.length / 3}` : '', `| ${(M.idx.length + (meshes[1]?.idx.length || 0)) / 3} triangles, ${M.pos.length / 3} corners, ${px.toFixed(0)} px/m, glb ${(glb.length / 1024).toFixed(0)} KB, jpg ${(fs.statSync(tex).size / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
if (!wanted.length || wanted.includes('fur')) { const { data, w, h } = await furCards(photo); const f = path.join(OUT, 'tex', 'body_fur.png'); await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png({ palette: true, colours: 128, effort: 10 }).toFile(f); console.log('fur cards', (fs.statSync(f).size / 1024).toFixed(0) + ' KB'); }
for (const n of wanted.length ? wanted.filter((q) => q !== 'fur') : Object.keys(KINDS)) await build(n);
