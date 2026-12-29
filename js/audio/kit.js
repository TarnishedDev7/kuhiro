// Everything that can be heard, as buffers: the recordings, cut from their files, and what is built out of them while the game loads.
import { RATE, BANK, TONES } from './bank.js';
import { wav, buffer, weave, note, level } from './dsp.js';

const URL_BASE = 'assets/snd/';
const rest = () => new Promise((r) => setTimeout(r));

export class Kit {
  constructor() { this.raw = {}; this.cut = {}; this.made = {}; this.loops = {}; this.notes = {}; this.ok = false; }

  async load() {
    if (typeof AudioBuffer === 'undefined' || typeof OfflineAudioContext === 'undefined') return false;
    await Promise.all(Object.keys(BANK).map(async (name) => {
      try { const r = await fetch(`${URL_BASE}${name}.wav`); if (!r.ok) throw new Error(`${r.status}`); const x = wav(await r.arrayBuffer()); this.raw[name] = x; this.cut[name] = BANK[name].map(([a, n]) => buffer(x.subarray(a, a + n))); } catch (e) { console.warn(`[sound] ${name}: ${e.message}`); }
    }));
    this.ok = true; return true;
  }
  data(name, i) { const b = this.cut[name]?.[i]; return b ? b.getChannelData(0) : new Float32Array(64); }

  // Long loops. Work is done in slices so the loading picture keeps moving.
  async weave() {
    const L = (key, name, i, seconds, o) => { this.loops[key] = buffer(weave(this.data(name, i), seconds, o)); };
    const jobs = [
      () => L('windBody', 'wind', 1, 19, { grain: 1.1, seed: 3 }), () => L('windHowl', 'wind', 0, 23, { grain: 1.5, seed: 5 }), () => L('windLow', 'wind', 2, 13, { grain: 0.9, seed: 7 }),
      () => L('river', 'river', 0, 15, { grain: 0.8, seed: 11 }), () => L('riverLow', 'river', 1, 11, { grain: 0.5, seed: 13 }), () => L('fire', 'fire', 0, 13, { grain: 0.55, seed: 17 }),
      () => L('flags', 'flag', 0, 14, { grain: 0.8, seed: 19, spread: 0.12 }), () => L('rumble', 'rumble', 0, 12, { grain: 1.1, seed: 23, rate: 0.6 }), () => L('hiss', 'wind', 0, 9, { grain: 0.3, seed: 29, rate: 1.6 }),
      () => L('metal', 'metal', 0, 14, { grain: 0.9, seed: 31, spread: 0.004 }), () => L('gong', 'metal', 1, 12, { grain: 0.7, seed: 37, spread: 0.004 }),
      () => { this.loops.voice = buffer(weave(this.data('moan', 0).subarray(1.05 * RATE, 2.12 * RATE), 6, { grain: 0.42, seed: 71, sync: 210 })); },
      ...TONES.strings.map((_, i) => () => L(`strings${i}`, 'strings', i, 9, { grain: 0.62, seed: 41 + i, spread: 0.0015, sync: 420 })),
      ...TONES.flute.map((_, i) => () => L(`flute${i}`, 'flute', i, 6, { grain: 0.5, seed: 53 + i, sync: 80 })),
      ...TONES.horn.map((_, i) => () => L(`horn${i}`, 'horn', i, 7, { grain: 0.6, seed: 61 + i, sync: 340 })),
      ...TONES.piano.map((t, i) => () => { (this.notes.piano ||= [])[i] = buffer(note(this.data('piano', i), t, 6.5 - i * 0.6, 0.22)); }),
      ...TONES.lute.map((t, i) => () => { (this.notes.lute ||= [])[i] = buffer(note(this.data('lute', i), t, 3.6 - i * 0.3, 0.12)); }),
    ];
    let t = performance.now(); for (const j of jobs) { j(); if (performance.now() - t > 9) { await rest(); t = performance.now(); } }
  }

  // Recipes are small sound graphs, rendered once off the main thread. A few run side by side.
  async cook(recipes) {
    const todo = Object.entries(recipes).flatMap(([name, r]) => Array.from({ length: r.n || 1 }, (_, v) => [name, r, v])); let at = 0;
    const lane = async () => { while (at < todo.length) { const [name, r, v] = todo[at++]; try { const b = await this.render(r.s, (p) => r.make(p, v), 7 + at * 13); level(b.getChannelData(0), r.db ?? -16); (this.made[name] ||= [])[v] = b; } catch (e) { console.warn(`[sound] ${name}: ${e.message}`); } } };
    await Promise.all([lane(), lane(), lane(), lane()]); for (const k of Object.keys(this.made)) this.made[k] = this.made[k].filter(Boolean);
  }
  render(seconds, make, seed) { const c = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE); make(new Patch(c, this, seed)); return c.startRendering(); }
}

let soft = null; const curve = () => soft ||= new Float32Array(1025).map((_, i) => { const x = (i / 512 - 1) * 3; return Math.tanh(x) / Math.tanh(3); });

// The bench on which recipes are put together
class Patch {
  constructor(c, kit, seed) { this.c = c; this.kit = kit; let s = seed * 7919 + 1; this.r = (a = 0, b = 1) => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return a + (b - a) * (s >> 8) / 8388607; }; this.out = c.destination; }
  param(p, list, at) { p.setValueAtTime(list[0][1], Math.max(0, at + list[0][0])); for (let i = 1; i < list.length; i++) p.linearRampToValueAtTime(list[i][1], Math.max(0, at + list[i][0])); }
  // filters, drive, trembling and level, in that order
  chain(src, at, dur, o) {
    let n = src; const c = this.c, join = (x) => { n.connect(x); n = x; };
    for (const [k, type] of [['hp', 'highpass'], ['lp', 'lowpass'], ['bp', 'bandpass']]) if (o[k]) for (let i = 0; i < (o.steep || 1); i++) { const f = c.createBiquadFilter(); f.type = type; f.Q.value = o.q ?? (type === 'bandpass' ? 2 : 0.6); if (Array.isArray(o[k])) this.param(f.frequency, o[k], at); else f.frequency.value = o[k]; join(f); }
    if (o.drive) { const a = c.createGain(), w = c.createWaveShaper(); a.gain.value = o.drive; w.curve = curve(); join(a); join(w); }
    if (o.shake) { const [hz, depth] = o.shake, g = c.createGain(), l = c.createOscillator(), d = c.createGain(); l.frequency.value = hz; d.gain.value = depth / 2; g.gain.value = 1 - depth / 2; l.connect(d).connect(g.gain); l.start(at); join(g); }
    const g = c.createGain(), v = o.gain ?? 1; if (o.env) this.param(g.gain, o.env.map(([t, x]) => [t, x * v]), at); else { const i = o.in ?? 0.003, e = o.off ?? 0.03; this.param(g.gain, [[0, 0], [Math.min(i, dur * 0.5), v], [Math.max(i, dur - e), v], [dur, 0]], at); } join(g); g.connect(o.to || this.out); return g;
  }
  play(name, i, at = 0, o = {}) { // a recording; `name` may also be a loop or something already made
    const k = this.kit, b = k.cut[name]?.[i] || k.made[name]?.[i] || k.loops[name]; if (!b) return null; const s = this.c.createBufferSource(); s.buffer = b; const r = o.rate ?? 1, mean = Array.isArray(r) ? r.reduce((a, x) => a + x[1], 0) / r.length : r;
    if (Array.isArray(r)) this.param(s.playbackRate, r, at); else s.playbackRate.value = r; s.loop = !!o.loop || !!k.loops[name]; const dur = o.dur ?? (b.duration - (o.from || 0)) / mean; this.chain(s, at, dur, o); s.start(at, o.from || 0); s.stop(at + dur + 0.05); return s;
  }
  tone(hz, at, dur, o = {}) { const s = this.c.createOscillator(); s.type = o.type || 'sine'; if (Array.isArray(hz)) this.param(s.frequency, hz, at); else s.frequency.value = hz; this.chain(s, at, dur, o); s.start(at); s.stop(at + dur + 0.05); return s; }
  noise(at, dur, o = {}) { const b = this.kit.hush ||= buffer(new Float32Array(RATE * 2).map(() => Math.random() * 2 - 1)), s = this.c.createBufferSource(); s.buffer = b; s.loop = true; this.chain(s, at, dur, o); s.start(at, this.r(0, 1.5)); s.stop(at + dur + 0.05); return s; }
  // many repeats of one thing at uneven moments: falling stones, wingbeats, crackle
  scatter(n, from, to, fn, lean = 1) { for (let i = 0; i < n; i++) fn(from + (to - from) * Math.pow(this.r(), lean), i); }
  hall(seconds, wet, dark = 2200) { // everything sent here also rings on in a space
    const c = this.c, n = Math.round(seconds * RATE), b = new AudioBuffer({ length: n, sampleRate: RATE, numberOfChannels: 1 }), d = b.getChannelData(0); let y = 0; for (let i = 0; i < n; i++) { const k = Math.exp(-6.9 * i / n); y += (this.r(-1, 1) - y) * (1 - Math.exp(-2 * Math.PI * dark * (0.15 + 0.85 * k) / RATE)); d[i] = y * k; }
    const v = c.createConvolver(), g = c.createGain(), inn = c.createGain(); v.buffer = b; g.gain.value = wet; inn.connect(c.destination); inn.connect(v); v.connect(g).connect(c.destination); this.out = inn; return inn;
  }
}
