// Writes assets/list.json, which the viewer in the test room reads. Run again after adding assets: node tools/list-assets.mjs
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../assets/', import.meta.url));
const files = (dir, re) => (existsSync(root + dir) ? readdirSync(root + dir).filter((f) => re.test(f)).sort() : []);

const sources = {};
for (const line of existsSync(root + 'CREDITS.txt') ? readFileSync(root + 'CREDITS.txt', 'utf8').split(/\r?\n/) : []) {
  const m = line.match(/^(?:texture|model)\s+(\S+)\s+-\s+(.+?)\s+-\s+CC0/i);
  if (m) (sources[m[1]] ||= new Set()).add(m[2]);
}
const source = (name) => [...(sources[name] || [])].join(', ') || 'made for this game';

function size(b) { // width and height from the file's own header
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const k = b[i + 1];
    if (k >= 0xc0 && k <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return [0, 0];
}

const textures = files('tex/', /\.(jpg|png)$/i).map((file) => {
  const b = readFileSync(root + 'tex/' + file), name = file.replace(/\.\w+$/, ''), [w, h] = size(b);
  return { name, file: 'tex/' + file, w, h, kb: Math.round(b.length / 1024), source: source(name) };
});
// bodies and weapons are shown through the game's own code, with their moves and wear
const models = files('models/', /\.glb$/i).filter((f) => !f.startsWith('body_') && f !== 'w_items.glb').map((file) => {
  const name = file.replace(/\.glb$/i, '');
  return { name, group: name.startsWith('tree_') ? 'Trees' : name.startsWith('rock_') ? 'Rocks' : 'Props', source: source(name) };
});
writeFileSync(root + 'list.json', JSON.stringify({ textures, models }, null, 1));
console.log(`${textures.length} textures, ${models.length} models`);
