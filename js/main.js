// Starts everything and runs the loop.
import * as THREE from 'three';
import { Game } from './game/game.js';
import { Assets } from './core/assets.js';
import { Heightfield } from './world/heightfield.js';
import { Terrain } from './world/terrain.js';
import { Sky } from './world/sky.js';
import { WeatherFX } from './world/weatherfx.js';
import { Post } from './post.js';
import { Picture } from './picture.js';
import { nextFrame, clamp } from './core/util.js';

// Name on the game object, file, class. This is also the order they update in.
const SYSTEMS = [
  ['input', './game/input.js', 'Input'], ['world', './game/world.js', 'World'], ['fires', './world/fires.js', 'Fires'], ['tracks', './world/tracks.js', 'Tracks'],
  ['village', './world/village.js', 'Village'], ['dressing', './world/dressing.js', 'Dressing'], ['nature', './world/nature.js', 'Nature'], ['bodies', './creatures/bodies.js', 'Bodies'], ['weapons', './creatures/weapons.js', 'Weapons'],
  ['player', './game/player.js', 'Player'], ['vitals', './game/vitals.js', 'Vitals'], ['items', './game/items.js', 'Items'], ['interact', './game/interact.js', 'Interact'], ['combat', './game/combat.js', 'Combat'], ['lantern', './game/lantern.js', 'Lantern'],
  ['enemies', './game/enemies.js', 'Enemies'], ['survivors', './game/survivors.js', 'Survivors'], ['birds', './creatures/birds.js', 'Birds'], ['quest', './game/quest.js', 'Quest'],
  ['audio', './audio/audio.js', 'Audio'], ['ui', './ui/ui.js', 'UI'], ['test', './ui/testpanel.js', 'TestPanel'],
];
// For testing, in the address: ?dev reports faults instead of stopping, &auto starts at once, &manual lets a script drive (game.step, game.frame), &quality=low|medium|high
const Q = new URLSearchParams(location.search), DEV = Q.has('dev');
const game = new Game(); window.game = game; game.dev = DEV; game.list = [];
const progress = (k, text) => { game.loading = { k, text }; window.dispatchEvent(new CustomEvent('game:load', { detail: game.loading })); };

function guessQuality(gl) {
  const e = gl.getExtension('WEBGL_debug_renderer_info'), n = e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; game.gpu = n;
  if (matchMedia('(pointer: coarse)').matches || /SwiftShader|llvmpipe|Basic Render/i.test(n)) return 'low';
  if (/Intel|Mali|Adreno|Apple GPU/i.test(n) && !/Arc/i.test(n)) return /Iris|Apple/i.test(n) ? 'medium' : 'low';
  return 'high';
}

async function boot() {
  progress(0.02, 'Loading the mountains');
  const r = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: false, powerPreference: 'high-performance' }); game.renderer = r; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.autoClear = false;
  const q = game.quality = Q.get('quality') || (game.settings.quality === 'auto' ? guessQuality(r.getContext()) : game.settings.quality);
  const hf = game.hf = await Heightfield.load('data/'); progress(0.3, 'Loading the mountains'); await nextFrame();
  const scene = game.scene = new THREE.Scene(), cam = game.cam = new THREE.PerspectiveCamera(game.settings.fov, innerWidth / innerHeight, 0.12, 16000); cam.rotation.order = 'YXZ'; scene.add(cam);
  game.assets = new Assets(); game.terrain = new Terrain(r, hf, q, game.assets); scene.add(game.terrain.mesh); game.sky = new Sky(scene, { low: 1024, medium: 1024, high: 2048 }[q]);
  game.fx = new WeatherFX(scene, hf, q); game.post = new Post(r, q === 'low' ? 0 : 4); game.picture = new Picture(game); progress(0.4, 'Loading the village'); await nextFrame();
  const parts = await Promise.all(SYSTEMS.map(async ([, file, name]) => (await import(file))[name]));
  for (const [i, [key]] of SYSTEMS.entries()) { game.sys[key] = game[key] = new parts[i](game); game.list.push(game[key]); progress(0.4 + (i / SYSTEMS.length) * 0.2, 'Loading the village'); if (i % 4 === 3) await nextFrame(); }
  await Promise.all(game.list.map(async (s) => { try { await s.preload?.(); } catch (e) { if (!DEV) throw e; game.fault(s.constructor.name, e); } })); await game.assets.ready(); progress(0.85, 'Letting the fog in'); await nextFrame();
  for (const s of game.list) try { await s.init?.(); } catch (e) { if (!DEV) throw e; game.fault(s.constructor.name, e); }
  await game.assets.ready(); resize(); addEventListener('resize', resize); await nextFrame();
  game.setMode('title'); game.fullSun = true; tick(1 / 60); draw(1 / 60); progress(1, ''); game.ready = true; game.emit('ready');
  if (Q.has('auto')) game.begin({ difficulty: Number(Q.get('difficulty') ?? 1) });
  if (Q.has('manual')) game.auto = false; requestAnimationFrame(frame); carryOver();
}

// Where the page is replaced by a newer one while somebody plays, he goes on where he was, paused.
function carryOver() {
  const hot = window.claude?.hot; if (!hot) return; const back = (d) => { if (d?.game) { game.begin({ data: d.game }); game.setMode('pause'); } };
  hot.snapshot?.(() => ({ game: game.mode === 'title' || game.over ? null : game.snapshot() })); if (hot.ready) hot.ready(back); else back(hot.data);
}

function resize() { const w = innerWidth, h = innerHeight; game.renderer.setPixelRatio(1); game.renderer.setSize(w, h, false); game.picture.resize(w, h); game.cam.aspect = w / h; game.cam.updateProjectionMatrix(); game.emit('resize', { w, h }); }
let slow = 0, count = 0, since = 0;
function adapt(ms) { // draw fewer lines when the machine cannot keep up
  since += ms; count++; if (since < 2500) return; const avg = since / count; since = count = 0; slow = avg > 22 ? slow + 1 : avg < 14 ? slow - 1 : 0;
  const p = game.picture; if (slow >= 2 && p.scale > 0.6) { p.scale = clamp(p.scale - 0.12, 0.6, 1); slow = 0; resize(); } else if (slow <= -4 && p.scale < 1) { p.scale = clamp(p.scale + 0.12, 0.6, 1); slow = 0; resize(); }
}

function tick(dt) { // move the world on by dt seconds
  game.dt = dt; game.clock += dt;
  if (game.live) { game.played += dt; for (const s of game.list) { try { s.update?.(dt); } catch (e) { game.fault(s.constructor.name, e); } if (!game.live) break; } }
  for (const s of game.list) { try { s.always?.(dt); } catch (e) { game.fault(s.constructor.name, e); } if (s === game.player) fly(); }
}
function fly() { // the free camera takes over right after the player's own camera, so everything later in the frame sees it
  const c = game.freecam; if (!c) return; game.cam.position.set(c.x, c.y ?? game.hf.at(c.x, c.z) + (c.up ?? 1.7), c.z); game.cam.rotation.set(c.pitch || 0, c.yaw || 0, 0);
  const f = c.fov || game.settings.fov; if (game.cam.fov !== f) { game.cam.fov = f; game.cam.updateProjectionMatrix(); }
}
function draw(dt) {
  fly();
  if (game.ui.view?.draw?.()) return; // the open bag covers the whole picture, so the world need not be drawn
  game.picture.update(dt); game.picture.render();
}
let last = 0;
function frame(now) { requestAnimationFrame(frame); const ms = now - last; last = now; if (!game.auto || document.hidden) return; const dt = clamp(ms / 1000, 0.001, 0.05), moving = game.live || game.mode === 'title' || game.mode === 'dead' || game.mode === 'end'; tick(dt); draw(moving ? dt : 0); if (ms < 200) adapt(ms); }

// For testing by hand or by script: run the world without drawing, or draw exactly one frame.
game.step = (seconds, dt = 1 / 30) => { for (let t = 0; t < seconds - 1e-6; t += dt) tick(dt); };
game.frame = (dt = 1 / 60) => { tick(dt); draw(dt); };

boot().catch((e) => { console.error(e.stack || e); window.dispatchEvent(new CustomEvent('game:error', { detail: e })); });
