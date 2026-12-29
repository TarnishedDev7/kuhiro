// Tiny static server so the game can load its files. Usage: node tools/serve.mjs [port] [--open]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.woff2': 'font/woff2',
};
let port = Number(process.argv.find((a) => /^\d+$/.test(a))) || 5173;

function locate(url) { // the file for a request, or null when it points outside the game folder
  let name; try { name = decodeURIComponent(url.split('?')[0]); } catch { return null; }
  const file = path.join(ROOT, name);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
  return fs.existsSync(file) && fs.statSync(file).isDirectory() ? path.join(file, 'index.html') : file;
}

const server = http.createServer((req, res) => {
  const file = locate(req.url);
  if (!file) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
  });
});
server.on('error', (e) => { if (e.code === 'EADDRINUSE') server.listen(++port, '127.0.0.1'); else throw e; });
server.on('listening', () => {
  const url = `http://localhost:${port}/`;
  console.log(`\n  The game is running at ${url}\n  Keep this window open while you play. Close it to stop.\n`);
  if (process.argv.includes('--open')) spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
});
server.listen(port, '127.0.0.1');
