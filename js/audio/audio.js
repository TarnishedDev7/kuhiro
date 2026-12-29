// The run-time side of sound: the graph, the voices, the beds of wind and water, what events sound like, and when music plays.
import { clamp, lerp, smooth } from '../core/util.js';
import { Kit } from './kit.js';
import { RECIPES, bells } from './recipes.js';
import { room } from './dsp.js';
import { TONES } from './bank.js';
import { CUES } from './music.js';

const MAX = 32, LOOK = 0.4;
// recordings used as they are, with the loudness they are brought to
const RAW = { step_dirt: -22, step_gravel: -21, step_stone: -22, step_grass: -24, step_snow: -21, step_wood: -20, step_mud: -20, step_water: -19, scuff: -24, thump: -13, fall: -12, cloth: -25, gear: -25,
  breath: -26, effort: -18, pain: -14, swing: -18, draw: -21, flesh: -12, glance: -16, chop: -13, crack: -18, sticks: -21, stones: -20, ratchet: -22, scrape: -22, rip: -20, creak: -22, door: -16, knock: -19, broom: -28, branches: -22,
  paper: -24, raven: -19, fox: -22, yak: -20, yakbell: -24, cough: -19, sob: -22, pant: -23, grunt: -18, joints: -20, wet: -22, sniff: -24 };
// metres at which a sound is still at full strength; everything else is 3
const REACH = { old_step: 14, old_roar: 30, old_breath: 7, old_growl: 12, old_die: 20, old_hurt: 10, old_swipe: 6, turned_roar: 14, turning_scream: 12, turned_die: 8, far_call: 200, tree_fall: 25, tree_creak: 10, avalanche: 500, long_horn: 300, hand_bell: 8, gong: 40, call_out: 14, wings: 8, chough: 8 };
const SPEECH = { notice: 4, growl: 3, scream: 6, lunge: 0.6, attack: 0.6, hurt: 0.35, down: 2, breath: 1.2, step: 0 };
const VOICES = {
  turning: { notice: ['turning_name'], growl: ['turning_hum', 'turning_sob', 'turning_name', 'murmur'], scream: ['turning_scream'], lunge: ['turning_grab'], attack: ['turning_grab'], hurt: ['turning_hurt'], down: ['turning_die'], breath: ['turning_breath', 'turning_breath', 'turning_sob', 'turning_hum'] },
  turned: { notice: ['turned_click'], growl: ['turned_growl'], scream: ['turned_roar'], lunge: ['turned_bark'], attack: ['turned_bark'], hurt: ['turned_hurt'], down: ['turned_die'], breath: ['turned_breath', 'turned_breath', 'turned_click'], feed: ['feed'] },
  old: { notice: ['old_growl'], growl: ['old_growl'], scream: ['old_roar'], lunge: ['old_swipe'], attack: ['old_swipe'], hurt: ['old_hurt'], down: ['old_die'], breath: ['old_breath'] },
};
const ARROWS = { bow: 'bow_shot', crossbow: 'xbow_shot', autobow: 'auto_shot' };
const pick = (a) => a[Math.random() * a.length | 0];
const between = (a, b) => a + Math.random() * (b - a);

export class Audio {
  constructor(game) {
    this.game = game; this.kit = new Kit(); this.sounds = {}; this.ctx = null; this.voices = []; this.beds = {}; this.last = new Map(); this.ready = null;
    this.reset(); this.listen();
    if (typeof window !== 'undefined') {
      // a click may come before anyone calls resume(), and a refused start is tried again at the next one
      const wake = () => this.resume(); addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true);
      document.addEventListener('visibilitychange', () => { if (!this.ctx) return; const p = document.hidden ? this.ctx.suspend() : this.ctx.resume(); p.catch(() => {}); });
    }
  }
  reset() {
    this.t = 0; this.slow = 0; this.breathT = 3; this.heartT = 1; this.rareT = between(50, 110); this.draw = 0; this.paused = false; this.held = []; this.cue = 'silent'; this.queue = []; this.above = false; this.openT = 0; this.indoor = 0; this.tense = 0; this.pulseT = 0; this.droneT = 0; this.death = false; this.end = false;
    this.last?.clear();
  }

  // ---- loading: recordings now, the built sounds in the background so the title does not wait
  async preload() {
    if (!(await this.kit.load())) return;
    for (const [name, db] of Object.entries(RAW)) { const list = this.kit.cut[name]; if (!list) continue; this.sounds[name] = list.map((b) => ({ b, g: fit(b.getChannelData(0), db) })); }
    this.ready = this.build().catch((e) => console.warn(`[sound] ${e.message}`));
  }
  async build() {
    await this.kit.weave(); await this.kit.cook(RECIPES);
    for (const [k, v] of Object.entries(this.kit.made)) this.sounds[k] = v.map((b) => ({ b, g: 1 }));
    const B = bells(), db = { hand_bell: -20, gong: -18, glass: -24 };
    for (const [k, v] of Object.entries(B)) this.sounds[k] = v.map((b) => ({ b, g: fit(b.getChannelData(0), db[k]) }));
    this.drum = (this.kit.cut.drum || []).map((b) => ({ b, g: fit(b.getChannelData(0), -15) }));
    this.tunes = {};
    for (const [inst, level] of [['piano', -17], ['lute', -18]]) this.tunes[inst] = (this.kit.notes[inst] || []).map((b, i) => ({ b, g: fit(b.getChannelData(0), level), m: TONES[inst][i].m + TONES[inst][i].c / 100 }));
    for (const [inst, level] of [['strings', -23], ['flute', -21], ['horn', -20]]) this.tunes[inst] = TONES[inst].map((t, i) => { const b = this.kit.loops[`${inst}${i}`]; return { b, g: fit(b.getChannelData(0), level), m: t.m + t.c / 100 }; });
  }

  init() {
    // where the river can be heard from
    const hf = this.game.hf; this.water = [];
    if (hf?.mask) for (let x = -900; x <= -150; x += 14) for (let z = 650; z <= 1250; z += 14) if (hf.mask(x, z, 1) > 0.5) this.water.push(x, z);
    const s = this.game.village?.spots || {}; this.flags = ['gompa', 'view', 'ridge', 'gate', 'bridge'].map((k) => s[k]).filter(Boolean);
  }
  save() { return {}; }
  load() { this.stopAll(); this.reset(); }

  resume() {
    try {
      if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; this.mount(new AC({ latencyHint: 'interactive' })); }
      if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().catch(() => {});
    } catch (e) { console.warn(`[sound] ${e.message}`); this.ctx = null; }
  }

  // the whole graph on any context (the tests render it offline)
  mount(c) {
    this.ctx = c; this.voices = []; this.beds = {}; this.queue = []; this.cue = 'silent'; this.group = null;
    const gain = (to, v = 1) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const low = (to, hz) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = hz; f.Q.value = 0.5; f.connect(to); return f; };
    // limiter: a fast compressor, its own make-up gain taken off again, and a soft ceiling
    const clip = c.createWaveShaper(), curve = new Float32Array(2049).map((_, i) => { const x = i / 1024 - 1, u = Math.abs(x); return u < 0.8 ? x : Math.sign(x) * (0.8 + 0.17 * Math.tanh((u - 0.8) / 0.17)); }); clip.curve = curve; clip.connect(c.destination);
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -7; lim.knee.value = 3; lim.ratio.value = 16; lim.attack.value = 0.003; lim.release.value = 0.22; lim.connect(gain(clip, 0.7));
    this.master = gain(lim, 0); this.ui = gain(this.master); this.music = gain(this.master, 0); this.stage = gain(this.music);
    this.dull = low(this.master, 19000); this.world = gain(this.dull); this.sfx = gain(this.world); this.walls = low(this.world, 19000); this.amb = gain(this.walls, 1.8);
    this.send = gain(this.sfx); this.wet = [];
    const places = [{ seconds: 2.8, early: [[0.13, 0.22, 2200, 1], [0.27, 0.16, 1500, -1], [0.46, 0.1, 900, 1]], tail: 0.1, dark: 1800, start: 0.05, build: 0.2 }, { seconds: 0.5, early: [[0.008, 0.45, 4200, 1], [0.015, 0.35, 3200, -1]], tail: 0.35, dark: 3000 }];
    places.forEach((p, i) => { const v = c.createConvolver(); v.buffer = room(c.sampleRate, p); const g = gain(this.world, i ? 0 : 0.6); v.connect(g); this.send.connect(v); this.wet.push(g); });
    this.stageSend = gain(this.music, 1); const hall = c.createConvolver(); hall.buffer = room(c.sampleRate, { seconds: 3.2, tail: 0.5, dark: 2600, start: 0.02, build: 0.06, seed: 9 }); this.stageSend.disconnect(); this.stageSend.connect(hall); hall.connect(gain(this.music, 0.45));
    this.volumes(true);
  }
  volumes(now) {
    const s = this.game.settings, v = clamp(s.volume ?? 0.8, 0, 1), m = clamp(s.music ?? 0.7, 0, 1);
    if (!now && v === this.vol && m === this.mus) return; this.vol = v; this.mus = m;
    this.set(this.master.gain, v, now ? 0.02 : 0.08); this.set(this.music.gain, m * 1.1, now ? 0.02 : 0.08);
  }
  set(param, v, tau = 0.3) { param.setTargetAtTime(v, this.ctx.currentTime, tau); }

  // ---- voices
  // one sound into the graph, or nothing if 32 louder ones are already going
  voice(b, { g = 1, rate = 1, at, to = this.sfx, hz = 0, pan = 0, wet = 0, offset = 0, loop = false, dur, attack = 0.004, release = 0.03, send = this.send } = {}) {
    const c = this.ctx, t = at ?? c.currentTime; if (!b || !(g > 0.0004)) return null;
    const list = this.voices; for (let i = list.length - 1; i >= 0; i--) if (list[i].end <= t) list.splice(i, 1);
    if (list.length + this.running() >= MAX) { let q = 0; for (let i = 1; i < list.length; i++) if (list[i].g < list[q].g) q = i; if (!list.length || list[q].g > g) return null; this.fade(list[q], t); list.splice(q, 1); }
    const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; s.loop = loop;
    const len = dur ?? (b.duration - offset) / rate, a = Math.min(attack, len * 0.5), r = Math.min(release, len * 0.5), amp = c.createGain();
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(g, t + a); amp.gain.setValueAtTime(g, t + len - r); amp.gain.linearRampToValueAtTime(0, t + len);
    let n = s; const join = (x) => { n.connect(x); n = x; }; join(amp);
    if (hz && hz < 15000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = hz; f.Q.value = 0.4; join(f); }
    if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; join(p); }
    n.connect(to); if (wet > 0.01 && send) { const w = c.createGain(); w.gain.value = wet; n.connect(w); w.connect(send); }
    s.start(t, offset); s.stop(t + len + 0.02);
    const v = { s, amp, g, b, rate, t, end: t + len, offset, loop, o: { to, hz, pan, wet, send, release: r } }; list.push(v); return v;
  }
  fade(v, t = this.ctx.currentTime) { const g = v.amp.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.012); try { v.s.stop(t + 0.07); } catch { /* already over */ } }
  running() { let n = 0; for (const k in this.beds) if (this.beds[k].src) n++; return n; }
  stopAll() { if (!this.ctx) return; for (const v of this.voices) this.fade(v); this.voices.length = 0; this.queue.length = 0; this.held.length = 0; this.cue = 'silent'; this.newStage(0.2); }

  // what the air, the walls and the distance leave of a sound at pos
  place(pos, reach) {
    const e = this.game.cam.matrixWorld.elements, lx = e[12], ly = e[13], lz = e[14], dx = pos.x - lx, dy = (pos.y ?? ly - 1) - ly, dz = pos.z - lz, d = Math.hypot(dx, dy, dz);
    const flat = Math.hypot(dx, dz) || 1, side = (dx * e[0] + dz * e[2]) / flat, front = -(dx * e[8] + dz * e[10]) / flat, vis = this.game.world?.vis ?? 60;
    let g = reach / (reach + Math.max(0, d - reach) * 0.85), hz = 18000 / (1 + Math.max(0, d - reach) / (6 + vis * 0.28));
    if (front < 0) hz *= 1 + front * 0.45;
    const V = this.game.village;
    if (V && d > 1.5 && d < 70) {
      const inA = V.roomAt?.(lx, lz, ly - 0.3), inB = V.roomAt?.(pos.x, pos.z, (pos.y ?? ly) - 0.3);
      if (inA !== inB) { g *= 0.55; hz = Math.min(hz, 750); } else if (V.blocked?.(lx, ly, lz, pos.x, (pos.y ?? ly - 1) + 0.3, pos.z)) { g *= 0.55; hz = Math.min(hz, 1100); }
    }
    return { g, hz: Math.max(250, hz), pan: clamp(side * 0.85 * smooth(0.4, 2.5, d), -1, 1), wet: clamp(0.1 + d / 60, 0.1, 0.7), d };
  }

  play(name, { pos, vol = 1, rate = 1, at, v, hz, pan, wet } = {}) {
    const list = this.sounds[name]; if (!this.ctx || !list?.length) return null;
    if (this.ctx.state !== 'running' && !this.offline) return null;
    let i = v ?? (Math.random() * list.length | 0); if (v === undefined && list.length > 1 && i === this.last.get(name)) i = (i + 1) % list.length; this.last.set(name, i);
    const s = list[i % list.length], ui = name.startsWith('ui_') || (this.paused && !pos && this.game.mode !== 'pause'); // what is done in the bag is still heard
    if (this.paused && !ui) return null;
    let g = s.g * vol, f = hz || 0, p = pan || 0, w = wet ?? (ui ? 0 : 0.12);
    if (pos) { const q = this.place(pos, REACH[name] || 3); g *= q.g; f = q.hz; p = q.pan; w = q.wet; }
    return this.voice(s.b, { g, rate: rate * (ui ? 1 : between(0.97, 1.03)), at, hz: f, pan: p, wet: w, to: ui ? this.ui : this.sfx });
  }
  // later, by the audio clock
  soon(sec, name, o = {}) { if (this.ctx) this.play(name, { ...o, at: this.ctx.currentTime + sec }); }
  // not more often than every `gap` seconds for this thing
  every(key, gap) { const k = this.last.get(key); if (k !== undefined && this.t - k < gap) return false; this.last.set(key, this.t); return true; }

  // ---- events
  listen() {
    const g = this.game, on = (n, f) => g.on(n, (d) => { if (this.ctx) f(d || {}); });
    on('step', (d) => {
      const who = String(d.who || ''), small = /surviv|villager/.test(who), name = `step_${d.surface === 'ice' ? 'stone' : d.surface || 'dirt'}`, run = (d.speed || 2) > 3.8, pos = small ? d : undefined;
      this.play(this.sounds[name] ? name : 'step_dirt', { pos, vol: (run ? 1.1 : d.speed < 1.6 ? 0.35 : 0.65) * (small ? 0.7 : 1), rate: small ? 1.08 : 0.86, pan: small ? 0 : d.side === 'L' || d.side < 0 ? -0.08 : 0.08, wet: 0.08 });
      if (small) return; if (run) { this.play('thump', { vol: 0.14, rate: 1.1, hz: 500 }); if (Math.random() < 0.35) this.play('gear', { vol: 0.4 }); } else if (Math.random() < 0.12) this.play('cloth', { vol: 0.35 });
    });
    on('land', (d) => { const k = clamp(Math.abs(d.v || 4) / 9, 0.15, 1); this.play('thump', { vol: k, rate: 0.85 }); this.play('cloth', { vol: k }); if (k > 0.6) this.play('effort', { vol: k * 0.6, rate: 0.82 }); });
    on('strike', (d) => { const axe = d.weapon === 'axe'; this.play('swing', { vol: d.heavy ? 1.1 : 0.8, rate: axe ? 0.72 : 1 }); if (d.heavy || Math.random() < 0.4) this.play('effort', { vol: d.heavy ? 0.8 : 0.4, rate: 0.82 }); });
    on('hit', (d) => this.hit(d));
    on('shot', (d) => this.play(ARROWS[d.weapon] || 'bow_shot'));
    on('reload', (d) => { if (d.step === 'done') this.play('tap', { vol: 0.7 }); else this.play('xbow_crank', { rate: d.weapon === 'autobow' ? 1.3 : 1 }); });
    on('equip', (d) => { this.play(d.id === 'khukri' ? 'draw' : 'gear', { vol: 0.8 }); this.play('cloth', { vol: 0.6 }); });
    on('break', () => this.play('axe_break'));
    on('work', (d) => this.work(d));
    on('item', (d) => this.play(d.id === 'stick' ? 'sticks' : d.id === 'stone' || d.id === 'flint' ? 'stones' : d.id === 'arrow' ? 'tap' : 'drop_item', { vol: 0.6 }));
    on('use', (d) => this.play({ dressing: 'bandage', food: 'eat', tea: 'drink', kerosene: 'wrap', stick: 'whittle' }[d.id] || 'wrap'));
    on('hurt', (d) => {
      if (/cold|frost|hunger|starv/.test(d.cause || '')) { if (this.every('shiver', 6)) this.play('shiver'); return; }
      const k = clamp((d.amount || 10) / 30, 0.25, 1); this.play('blow_in', { vol: 0.5 + k * 0.5 }); this.play('pain', { vol: 0.4 + k * 0.6, rate: 0.84, v: Math.random() * 3 | 0 }); if (k > 0.75 && this.every('ears', 9)) this.play('hit_ears', { vol: 0.8 });
    });
    on('heal', () => this.soon(0.2, 'breath', { rate: 0.82, vol: 1.2, v: 2 }));
    on('death', () => { this.play('pain', { v: 3, rate: 0.75 }); this.soon(0.7, 'fall', { rate: 0.8 }); this.death = true; });
    on('ending', () => { this.end = true; });
    on('door', (d) => this.play(d.creak ? 'timber' : d.open ? 'door_open' : 'door_shut', { pos: d, vol: d.creak ? 0.7 : 1 }));
    on('tree', (d) => this.play(d.type === 'fall' ? 'tree_fall' : 'tree_creak', { pos: d }));
    on('lantern', (d) => this.play(d.on ? 'strike_light' : 'tap', { vol: d.on ? 1 : 0.6 }));
    on('enemy', (d) => this.enemy(d));
    on('survivor', (d) => {
      const pos = d.s?.pos || { x: d.x, z: d.z };
      if (d.type === 'call' && this.every(d.s || 'call', 5)) this.play('call_out', { pos });
      else if (d.type === 'follow') this.play('cough_fit', { pos, vol: 0.7 });
      else if (d.type === 'bitten') this.play('turning_sob', { pos });
      else if (d.type === 'turn') this.play('turning_scream', { pos });
      else if (d.type === 'saved') this.cueOnce('saved');
      else if (d.type === 'dead') this.soon(2.5, 'raven', { pos, vol: 0.8 });
    });
    on('birds', (d) => { const pos = { x: d.x, y: d.y || undefined, z: d.z }; if (!this.every('birds', 2)) return; this.play('wings', { pos }); this.play('chough', { pos }); this.soon(0.7, 'chough', { pos, vol: 0.7 }); });
    on('room', (d) => { if (d.room && this.every('floor', 12)) this.soon(1.5, 'timber', { vol: 0.5, pan: between(-0.6, 0.6) }); });
    on('place', () => { if (this.every('place', 30)) this.play('glass', { vol: 0.6 }); });
    on('objective', () => { if (this.every('objective', 8)) this.play('hand_bell', { v: 2, vol: 0.35 }); });
    on('note', () => this.play('ui_page'));
    on('mode', (d) => { if (d.to === 'bag') this.play('ui_bag'); else if (d.from === 'bag' || d.from === 'read') this.play('ui_back'); });
    on('settings', () => this.volumes());
  }
  hit(d) {
    const pos = d, what = d.what;
    if (ARROWS[d.weapon]) { this.play(what === 'wood' ? 'arrow_wood' : what === 'stone' ? 'arrow_stone' : what === 'flesh' || what === 'bone' ? 'arrow_flesh' : 'arrow_earth', { pos, rate: what === 'snow' ? 0.85 : 1 }); return; }
    if (what === 'guard') { this.play('glance', { vol: 0.8, rate: 0.8 }); this.play('thump', { vol: 0.7 }); }
    else if (what === 'flesh' || what === 'bone') { this.play(d.weapon === 'axe' ? 'axe_flesh' : 'flesh', { pos }); if (what === 'bone') this.play('crack', { pos, rate: 0.85 }); if (d.weapon === 'axe' && d.loose > 0.5) this.play('axe_loose', { vol: 0.8 }); }
    else if (what === 'wood') { this.play('chop', { pos }); if (d.weapon === 'axe' && d.loose > 0.5) this.play('axe_loose'); }
    else if (what === 'stone') this.play('glance', { pos });
    else this.play('thump', { pos, rate: what === 'snow' ? 0.7 : 1 });
  }
  work(d) {
    const w = String(d.what);
    if (d.type === 'start') { const n = w === 'bed' ? 'wrap' : w === 'loot' || w === 'survivor' ? 'cloth' : null; if (n) this.play(n, { vol: 0.8 }); }
    else if (d.type === 'stroke') this.play(w === 'sharpen' ? 'whet' : w === 'arrow' ? 'whittle' : w === 'flint' ? 'arrow_stone' : w === 'axe' || w === 'repair' ? 'tap' : 'wrap', { vol: 0.85 });
    else if (d.type === 'done') { if (w === 'arrow' || w === 'repair' || w === 'axe') this.play('tap'); else if (w === 'stick') this.play('sticks'); else if (w === 'stone' || w === 'flint') this.play('stones'); }
  }
  enemy(d) {
    const e = d.enemy, kind = e?.kind || 'turned', type = d.type, key = e || kind;
    if (type === 'step') {
      if (kind === 'old') { this.play('old_step', { pos: d }); return; }
      const s = this.game.village?.roomAt?.(d.x, d.z, d.y - 1) ? 'step_wood' : 'step_dirt', foot = { x: d.x, y: d.y - 1.2, z: d.z };
      this.play(s, { pos: foot, vol: d.heavy ? 1.2 : 0.75, rate: kind === 'turned' ? 0.82 : 1 }); if (kind === 'turning' && Math.random() < 0.4) this.play('scuff', { pos: foot, rate: 0.8 }); else if (d.heavy) this.play('thump', { pos: foot });
      return;
    }
    const names = VOICES[kind]?.[type]; if (!names) return;
    // one throat: the same cry is not repeated at once, and breath and muttering keep quiet while it sounds
    if (!this.every(`${type}${this.id(key)}`, SPEECH[type] ?? 1)) return;
    const mouth = this.id(key);
    if ((type === 'breath' || type === 'growl') && this.t < (this.last.get(`busy${mouth}`) || 0)) return;
    const name = pick(names), v = this.play(name, { pos: d, vol: type === 'breath' ? 0.8 : 1 });
    if (v) this.last.set(`busy${mouth}`, this.t + Math.min(6, v.b.duration));
  }
  id(o) { if (typeof o !== 'object') return o; this.ids ||= new WeakMap(); let n = this.ids.get(o); if (!n) this.ids.set(o, n = this.count = (this.count || 0) + 1); return n; }

  // ---- every frame
  always(dt) {
    const c = this.ctx; if (!c || (c.state !== 'running' && !this.offline)) return;
    const g = this.game, mode = g.mode, paused = mode === 'pause' || mode === 'bag' || mode === 'read';
    this.volumes(); if (paused !== this.paused) this.pause(paused);
    if (paused) return;
    this.t += dt;
    if (mode === 'play' || mode === 'cine') this.body(dt);
    if ((this.slow -= dt) <= 0) { this.slow = 0.1; this.ambience(); this.score(); }
    this.pump(c.currentTime + LOOK);
  }
  pause(on) {
    this.paused = on; const c = this.ctx, t = c.currentTime;
    this.set(this.world.gain, on ? 0 : 1, on ? 0.03 : 0.15); this.set(this.stage.gain, on ? 0 : 1, on ? 0.05 : 0.4);
    if (on) { this.since = t; this.held = this.voices.filter((v) => v.o.to !== this.ui && v.end > t); for (const v of this.held) this.fade(v, t); this.voices = this.voices.filter((v) => !this.held.includes(v)); return; }
    for (const v of this.held) {
      const done = Math.max(0, this.since - v.t), left = v.end - Math.max(v.t, this.since); if (left < 0.05) continue;
      const offset = v.loop ? 0 : v.offset + done * v.rate; if (!v.loop && offset >= v.b.duration) continue;
      this.voice(v.b, { ...v.o, g: v.g, rate: v.rate, offset, loop: v.loop, dur: left, at: t + Math.max(0, v.t - this.since), attack: 0.12 });
    }
    this.held = []; for (const e of this.queue) e[0] += t - this.since;
  }

  // a loop that exists only while it can be heard
  bed(key, loop, gain, { pan = 0, hz = 0, rate = 1 } = {}) {
    let b = this.beds[key]; const c = this.ctx;
    if (!b) b = this.beds[key] = { src: null, amp: null, f: null, p: null, quiet: 0 };
    if (!b.src) {
      const buf = this.kit.loops[loop]; if (gain < 0.004 || !buf || this.voices.length + this.running() >= MAX) return;
      b.src = c.createBufferSource(); b.src.buffer = buf; b.src.loop = true; b.amp = c.createGain(); b.amp.gain.value = 0; b.f = c.createBiquadFilter(); b.f.type = 'lowpass'; b.f.Q.value = 0.4; b.f.frequency.value = hz || 18000; b.p = c.createStereoPanner();
      b.src.connect(b.f).connect(b.amp).connect(b.p).connect(this.amb); b.src.start(c.currentTime, Math.random() * buf.duration * 0.9); b.quiet = 0;
    }
    this.set(b.amp.gain, gain, 0.5); this.set(b.p.pan, pan, 0.3); this.set(b.f.frequency, hz || 18000, 0.5); this.set(b.src.playbackRate, rate, 1);
    if (gain < 0.004) { if (++b.quiet > 30) { b.src.stop(); b.p.disconnect(); b.src = null; } } else b.quiet = 0;
  }
  ambience() {
    const g = this.game, w = g.world || {}, e = g.cam.matrixWorld.elements, x = e[12], y = e[13], z = e[14], t = this.t, V = g.village;
    const inside = V?.roomAt?.(x, z, y - 0.3) || (g.player?.room && g.mode !== 'title') ? 1 : 0;
    if (inside !== this.indoor) { this.indoor = inside; this.set(this.walls.frequency, inside ? 520 : 19000, 0.25); this.set(this.wet[0].gain, inside ? 0 : 0.6); this.set(this.wet[1].gain, inside ? 0.55 : 0); }
    const k = clamp(w.wind?.k ?? 0.2, 0, 1), top = w.fogTop ?? 212, above = smooth(top - 3, top + 22, y), lane = V?.centre ? 1 - smooth(45, 95, Math.hypot(x - V.centre.x, z - V.centre.z)) : 0;
    // long breaths: two slow swells that never line up
    const gust = clamp(0.55 + 0.3 * Math.sin(t * 0.33 + Math.sin(t * 0.071) * 2) + 0.2 * Math.sin(t * 0.83 + 2), 0.08, 1), force = (0.25 + k * 0.9) * (inside ? 0.65 : 1);
    const wx = w.wind?.x ?? 0.7, wz = w.wind?.z ?? -0.7, from = -clamp(wx * e[0] + wz * e[2], -1, 1) * 0.35;
    this.bed('body', 'windBody', force * gust * lerp(0.2, 0.09, above), { pan: from, hz: lerp(1500, 3200, k) });
    this.bed('howl', 'windHowl', force * gust * gust * (0.03 + 0.11 * k * lane + 0.05 * above), { pan: -from, rate: lerp(0.92, 1.12, above) });
    this.bed('low', 'windLow', (0.05 + 0.12 * above + 0.08 * k) * (0.6 + 0.4 * gust), { hz: lerp(900, 420, above) });
    this.bed('thin', 'hiss', above * force * (0.015 + 0.04 * gust), { pan: from * 1.6, hz: 9000 });
    let d2 = 1e12, rx = 0, rz = 0; const r = this.water || []; for (let i = 0; i < r.length; i += 2) { const dx = r[i] - x, dz = r[i + 1] - z, q = dx * dx + dz * dz; if (q < d2) { d2 = q; rx = dx; rz = dz; } }
    const rd = Math.sqrt(d2), rg = rd < 500 ? 18 / (18 + rd) * (1 - above * 0.7) : 0, rp = rd < 500 ? clamp((rx * e[0] + rz * e[2]) / (rd || 1), -1, 1) * smooth(5, 30, rd) * 0.7 : 0;
    this.bed('river', 'river', rg * rg * 0.55, { pan: rp, hz: 9000 / (1 + rd / 30) }); this.bed('riverLow', 'riverLow', rg * 0.13, { pan: rp * 0.6, hz: 700 });
    let fd = 1e9, fx = 0, fz = 0; for (const s of this.flags || []) { const d = Math.hypot(s.x - x, s.z - z, (s.y ?? y) - y); if (d < fd) { fd = d; fx = s.x - x; fz = s.z - z; } }
    this.bed('flags', 'flags', fd < 40 ? (1 - fd / 40) ** 2 * (0.05 + 0.3 * k) * (0.4 + 0.6 * gust) : 0, { pan: clamp((fx * e[0] + fz * e[2]) / (fd || 1), -1, 1) * 0.7, rate: 0.9 + 0.25 * gust });
    const F = g.fires, p = g.player?.pos; let fg = 0, fp = 0;
    if (F?.list && p) { let best = 14, f = null; for (const q of F.list) { if (q.kind === 'lamp' || q.level < 0.05) continue; const d = Math.hypot(q.pos.x - p.x, q.pos.z - p.z, q.pos.y - p.y); if (d < best) { best = d; f = q; } } if (f) { fg = 0.3 * (1 - best / 14) ** 1.5 * (f.level ?? 1); fp = clamp(((f.pos.x - x) * e[0] + (f.pos.z - z) * e[2]) / (best || 1), -1, 1) * 0.6; if (Math.random() < 0.025) this.play('ember', { vol: fg * 3, pan: fp }); } }
    this.bed('fire', 'fire', fg, { pan: fp });
  }

  // the hero's own breath and heart, the bow creaking, and hearing that goes with the sight
  body(dt) {
    const g = this.game, v = g.vitals, draw = g.combat?.draw || 0;
    if (draw > 0.05 && this.draw <= 0.05 && g.combat.weapon !== 'crossbow') this.play('bow_draw'); this.draw = draw;
    this.rare(dt); if (!v) return;
    const sight = v.sight ?? 1, fear = v.fear || 0, tired = clamp(1 - (v.stamina ?? 100) / 100, 0, 1), cold = clamp((40 - (v.warmth ?? 100)) / 40, 0, 1), hurt = clamp((0.6 - sight) / 0.55, 0, 1);
    this.set(this.dull.frequency, 19000 * Math.pow(900 / 19000, clamp((0.7 - sight) / 0.62, 0, 1)), 0.2);
    if ((this.breathT -= dt) <= 0) {
      const need = Math.max(tired, fear * 0.7, hurt * 0.8);
      if (cold > 0.25 && need < 0.6) { this.play('shiver', { vol: cold }); this.breathT = between(5, 10) - cold * 3; }
      else if (need > 0.32) { if (need > 0.65) this.play('pant', { vol: need, rate: 0.86 }); else this.play('breath', { vol: need * 1.3, rate: 0.85 }); this.breathT = lerp(3.4, 1.0, need) * between(0.9, 1.15); }
      else this.breathT = 0.5;
    }
    const beat = Math.max(hurt, (fear - 0.65) * 2);
    if (beat > 0.05 && (this.heartT -= dt) <= 0) { this.play('heart', { vol: 0.35 + 0.65 * clamp(beat, 0, 1), wet: 0, to: this.ui }); this.heartT = lerp(1.15, 0.62, clamp(beat, 0, 1)); }
  }

  // one sound without a cause, minutes apart
  rare(dt) {
    if ((this.rareT -= dt) > 0) return;
    const g = this.game, p = g.player?.pos;
    if (!p || this.indoor || (g.enemies?.threat || 0) > 0.2) { this.rareT = 20; return; }
    this.rareT = between(100, 260);
    const night = (g.world?.night ?? 0) > 0.5, what = pick(night ? ['bell', 'rock', 'knock', 'fox', 'call', 'knock'] : ['bell', 'raven', 'rock', 'horn', 'knock', 'raven', 'yak', 'avalanche']);
    this.single(what);
  }
  single(what) {
    const a = Math.random() * Math.PI * 2, p = this.game.player.pos, far = (d) => ({ x: p.x + Math.cos(a) * d, y: p.y + 4, z: p.z + Math.sin(a) * d }), pan = Math.cos(a) * 0.7, o = { pan, wet: 0.6 };
    if (what === 'bell') { const v = Math.random() * 3 | 0; this.play('hand_bell', { ...o, v, vol: 0.45, hz: 2600 }); this.soon(2.6, 'hand_bell', { ...o, v, vol: 0.3, hz: 2200 }); }
    else if (what === 'raven') { this.play('raven', { ...o, vol: 0.7, hz: 3500 }); this.soon(0.9, 'raven', { ...o, vol: 0.45, hz: 3000 }); }
    else if (what === 'rock') { for (let i = 0; i < 4; i++) this.soon(i * 0.45 + Math.random() * 0.3, 'stones', { ...o, vol: 0.55 - i * 0.1, rate: between(0.5, 0.8), hz: 1200 }); this.soon(0.2, 'fall', { ...o, vol: 0.2, rate: 0.5, hz: 350 }); }
    else if (what === 'horn') this.play('long_horn', { ...o, vol: 0.8 });
    else if (what === 'knock') { const q = far(14); this.play('knock', { pos: q, rate: 0.8 }); this.soon(0.55, 'knock', { pos: q, rate: 0.8, vol: 0.8 }); if (Math.random() < 0.5) this.soon(1.1, 'knock', { pos: q, rate: 0.78, vol: 0.6 }); }
    else if (what === 'fox') this.play('fox', { ...o, vol: 0.5, hz: 3000 });
    else if (what === 'call') this.play('far_call', { ...o, vol: 0.8 });
    else if (what === 'yak') { this.play('yakbell', { ...o, vol: 0.5, hz: 3000 }); this.soon(1.4, 'yakbell', { ...o, vol: 0.35, hz: 2600 }); if (Math.random() < 0.4) this.soon(2.5, 'yak', { ...o, vol: 0.5, hz: 1800 }); }
    else this.play('avalanche', { ...o, vol: 0.8 });
  }

  // ---- music
  newStage(tau = 1.2) {
    const c = this.ctx, old = this.group;
    if (old) { old.g.gain.setTargetAtTime(0, c.currentTime, tau); old.w.gain.setTargetAtTime(0, c.currentTime, tau); }
    const g = c.createGain(), w = c.createGain(); g.connect(this.stage); w.gain.value = 1; w.connect(this.stageSend); this.group = { g, w }; this.queue.length = 0;
  }
  setCue(name, at) {
    if (!this.tunes) return; this.newStage(name === 'death' ? 0.4 : 1.4); this.cue = name;
    const cue = CUES[name]; if (cue) { this.group.g.gain.value = cue.level; this.nextAt = (at ?? this.ctx.currentTime) + cue.first; }
  }
  cueOnce(name) { const cue = CUES[name], t = this.ctx.currentTime; if (!this.group || !this.tunes) return; for (const e of cue.make((n) => Math.random() * n | 0).list) this.note([e[0] + t, e[1], e[2], e[3], e[4] * cue.level]); }
  score() {
    const g = this.game, mode = g.mode, w = g.world || {}, p = g.player?.pos, threat = mode === 'play' ? clamp(g.enemies?.threat || 0, 0, 1) : 0;
    this.tense = threat;
    let cue = 'silent';
    if (mode === 'title') cue = 'title'; else if (mode === 'dead' || this.death) cue = 'death'; else if (mode === 'end' || this.end) cue = 'ending';
    else if ((mode === 'play' || mode === 'cine') && p) {
      const top = w.fogTop ?? 212, gompa = g.village?.spots?.gompa;
      if (p.y > top + 4) { if (!this.above) this.openT = this.t + 70; this.above = true; } else if (p.y < top - 8) this.above = false;
      if (threat > 0.15) cue = 'silent';
      else if (this.above && this.t < this.openT) cue = 'open';
      else if (gompa && Math.hypot(p.x - gompa.x, p.z - gompa.z) < (this.cue === 'gompa' ? 30 : 22) && Math.abs(p.y - gompa.y) < 9) cue = 'gompa';
      else cue = (w.night ?? 0) > 0.5 ? 'night' : 'day';
    }
    if (cue !== this.cue) this.setCue(cue);
  }
  // notes are made only shortly before they sound, so a pause or a change of mood costs nothing
  pump(until) {
    const cue = CUES[this.cue];
    if (cue && this.nextAt !== Infinity && this.nextAt <= until) {
      const c = cue.make((n) => Math.random() * n | 0), t = this.nextAt; for (const e of c.list) this.queue.push([e[0] + t, e[1], e[2], e[3], e[4]]);
      this.queue.sort((a, b) => a[0] - b[0]); this.nextAt = c.len ? t + c.len : Infinity;
    }
    while (this.queue.length && this.queue[0][0] <= until) this.note(this.queue.shift());
    this.threat(until);
  }
  note([t, inst, m, len, vel]) {
    const to = this.group.g, send = this.group.w, at = Math.max(t, this.ctx.currentTime), o = { at, to, send, wet: 0.5 };
    if (inst === 'drum') { const s = this.drum[m % this.drum.length]; if (s) this.voice(s.b, { ...o, g: s.g * vel }); return; }
    if (inst === 'bell') { const s = this.sounds.hand_bell?.[0]; if (s) this.voice(s.b, { ...o, g: s.g * vel }); return; }
    const set = this.tunes?.[inst]; if (!set?.length) return;
    let s = set[0]; for (const q of set) if (Math.abs(q.m - m) < Math.abs(s.m - m)) s = q;
    const rate = Math.pow(2, (m - s.m) / 12), pan = inst === 'piano' ? (m - 62) / 80 : inst === 'lute' ? -0.3 : inst === 'flute' ? 0.2 : inst === 'strings' ? (m % 7 - 3) / 10 : 0;
    if (inst === 'piano' || inst === 'lute') this.voice(s.b, { ...o, g: s.g * vel, rate, pan });
    else this.voice(s.b, { ...o, g: s.g * vel, rate, pan, loop: true, offset: Math.random() * s.b.duration * 0.8, dur: len + (inst === 'flute' ? 0.25 : 1.6), attack: inst === 'flute' ? 0.14 : 1.4, release: inst === 'flute' ? 0.3 : 2 });
  }
  // the threat layer: a low rubbing drone, then a drum that quickens, then a high string that will not settle
  threat(until) {
    const k = this.tense, now = this.ctx.currentTime;
    if (k < 0.1 || !this.tunes || !this.group) { this.droneT = Math.min(this.droneT, now); this.pulseT = 0; return; }
    const note = (t, inst, m, len, vel) => this.note([t, inst, m, len, vel]);
    if (this.droneT <= until) { const t = Math.max(now, this.droneT); note(t, 'strings', 38, 5, 0.35 + k * 0.6); note(t + 0.4, 'strings', 39, 4.6, k * 0.55); if (k > 0.65) note(t + 1, 'strings', k > 0.85 ? 75 : 74, 3.5, (k - 0.5) * 0.7); this.droneT = t + 4.6; }
    if (k > 0.35 && this.pulseT <= until) { const t = Math.max(now, this.pulseT), gap = lerp(1.7, 0.55, (k - 0.35) / 0.65); note(t, 'drum', 1, 1, 0.25 + k * 0.55); if (k > 0.7) note(t + gap * 0.3, 'drum', 1, 1, k * 0.35); this.pulseT = t + gap; }
  }
}

// the gain that brings a recording's loudest twentieth of a second to `db`, without clipping it
function fit(x, db) {
  const w = 1100; let m = 1e-9, peak = 1e-6;
  for (let a = 0; a < x.length; a += w >> 1) { let s = 0; const end = Math.min(x.length, a + w); for (let i = a; i < end; i++) { const v = x[i]; s += v * v; if (v > peak) peak = v; else if (-v > peak) peak = -v; } if (s / w > m) m = s / w; }
  return Math.min(Math.pow(10, db / 20) / Math.sqrt(m), 0.92 / peak);
}
