// The score: short note lists, written for this game, played live on the recorded instruments.
// An event is [seconds, instrument, midi note, length, strength]; a cue is {list, len} and may repeat.
const NOTE = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const midi = (s) => NOTE[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0) + 12 * (+s.at(-1) + 1);

// "d4:1.5 a4:1.5" at `beat` seconds a beat; "-" is a rest. Returns where the line ends.
function line(list, inst, text, at, beat, vel = 1, shift = 0) {
  for (const w of text.trim().split(/\s+/)) { const [n, d] = w.split(':'), len = +d * beat; if (n !== '-') list.push([at, inst, midi(n) + shift, len, vel]); at += len; }
  return at;
}
// one chord a bar: held on strings, and broken slowly on the lute
function bed(list, chords, at, bar, { pad = 0.7, pluck = 0 } = {}) {
  chords.forEach((c, i) => { const n = c.split(' ').map(midi), t = at + i * bar; if (pad) n.forEach((m, k) => list.push([t, 'strings', m, bar * 1.15, pad * (k ? 0.6 : 1)])); if (pluck) [0, 1, 2].forEach((k) => list.push([t + k * bar / 3, 'lute', n[k % n.length] + (k ? 12 : 0), bar, pluck * (k ? 0.6 : 0.9)])); });
}

// The tune of the valley: D, three to the bar, with the one bright b natural.
const A = 'd4:1.5 a4:1.5 g4:2 f4:1 e4:1 f4:1 d4:1 a3:3 d4:1.5 a4:1.5 c5:2 b4:1 g4:1 a4:1 f4:1 e4:3';
const A2 = 'd4:1.5 a4:1.5 g4:2 f4:1 e4:1 f4:1 d4:1 a3:3 d4:1.5 a4:1.5 c5:2 b4:1 f4:1 e4:1 c4:1 d4:3';
const B = 'f4:1 a4:1 d5:1 c5:2 a4:1 a#4:1.5 g4:1.5 a4:3 d5:1 e5:1 f5:1 e5:2 c5:1 d5:1 b4:1 g4:1 a4:3';
const HA = ['d2 a2 f3', 'g2 d3 a#3', 'c2 g2 e3', 'a2 e3 c4', 'd2 a2 f3', 'f2 c3 a3', 'g2 d3 b3', 'a2 e3 c#4'];
const HA2 = [...HA.slice(0, 6), 'c2 g2 e3', 'd2 a2 f3'];
const HB = ['d2 a2 f3', 'f2 c3 a3', 'g2 d3 a#3', 'a2 e3 c4', 'a#1 f2 d3', 'c2 g2 e3', 'g2 d3 b3', 'a2 e3 c#4'];

function title() {
  const beat = 60 / 72, bar = beat * 3, L = []; let t = 0;
  bed(L, ['d2 a2', 'd2 a2', 'c2 g2', 'd2 a2'], t, bar, { pluck: 0.5 }); t += bar * 4;
  line(L, 'piano', A, t, beat, 1); bed(L, HA, t, bar, { pad: 0.35, pluck: 0.3 }); t += bar * 8;
  line(L, 'flute', A2, t, beat, 0.8); bed(L, HA2, t, bar, { pad: 0.55, pluck: 0.45 }); t += bar * 8;
  line(L, 'flute', B, t, beat, 0.85); line(L, 'piano', B, t, beat, 0.4, -12); bed(L, HB, t, bar, { pad: 0.75 }); L.push([t, 'drum', 0, 1, 0.5], [t + bar * 4, 'drum', 0, 1, 0.6]); t += bar * 8;
  line(L, 'piano', A2, t, beat, 0.7); bed(L, HA2, t, bar, { pad: 0.3 }); t += bar * 8;
  return { list: L, len: t + 1 };
}

// Day: one small thought, then a long while of nothing.
const DAY = [['lute', 'd4:1.5 a4:1.5 g4:3'], ['flute', 'a4:2 c5:1 b4:4'], ['piano', 'e4:1 f4:1 d4:1 a3:4'], ['lute', 'a3:1 d4:1 e4:1 d4:4'], ['flute', 'd5:3 a4:5'], ['piano', 'd4:1.5 a4:4']];
function day(r) { const L = [], [inst, text] = DAY[r(DAY.length)]; const end = line(L, inst, text, 1, 0.9, 0.75); return { list: L, len: end + 30 + r(35) }; }
// Night: something low that stays, and a few keys that do not agree with it.
const NIGHT = ['a4:2 g#4:6', 'd5:3 - :2 c#5:6', 'f4:2 e4:2 a#3:5', 'a3:1.5 d#4:6'];
function night(r) { const L = [], low = [38, 36, 34][r(3)]; L.push([0, 'strings', low, 16, 0.6], [2, 'strings', low + 7, 12, 0.3]); line(L, 'piano', NIGHT[r(NIGHT.length)], 5 + r(4), 1, 0.55); return { list: L, len: 30 + r(30) }; }
// The monastery: a warm old turn in G, the only place where the music rests.
function gompa() {
  const L = [], beat = 0.95, bar = beat * 4; line(L, 'flute', 'b4:2 d5:1 e5:1 d5:3 b4:1 a4:2 b4:1 g4:1 a4:4 b4:2 d5:1 g5:1 e5:3 d5:1 b4:1.5 a4:1.5 e4:1 g4:4', 2, beat, 0.7);
  bed(L, ['g2 d3 b3', 'g2 d3 b3', 'c3 g3 e4', 'd3 a3', 'g2 d3 b3', 'c3 g3 e4', 'e2 b2 g3', 'g2 d3 b3'], 2, bar, { pad: 0.55, pluck: 0.3 }); L.push([0, 'bell', 0, 6, 0.5]);
  return { list: L, len: 2 + bar * 8 + 12 };
}
// Out of the fog: everything opens, low first, the whole width of D major, then the valley tune made bright.
function open() {
  const L = [], beat = 1.1; [[0, 38, 0.9], [1.5, 45, 0.7], [3, 54, 0.65], [4.5, 62, 0.55], [6, 69, 0.5]].forEach(([t, m, v]) => L.push([t, 'strings', m, 24 - t, v]));
  L.push([0, 'horn', 38, 9, 0.5], [6, 'drum', 0, 1, 0.4]); line(L, 'flute', 'd5:1.5 a5:1.5 g5:2 f#5:1 e5:1 f#5:1 d5:1 a4:6', 7, beat, 0.75); line(L, 'piano', 'd3:3 a3:3 f#4:3 e4:6', 7, beat, 0.6);
  return { list: L, len: 55 };
}
function death() { const L = []; line(L, 'piano', 'a3:2 f3:2 e3:3 - :1 d3:6', 1.5, 1.05, 0.85); L.push([1.5, 'strings', 38, 14, 0.7], [5, 'strings', 45, 10, 0.35], [9, 'strings', 53, 7, 0.3], [0.2, 'drum', 0, 1, 0.7]); return { list: L, len: 0 }; }
function ending() {
  const L = [], beat = 0.9, bar = beat * 3, H = ['d2 a2 f#3', 'g2 d3 b3', 'a2 e3 c#4', 'd3 a3 f#4', 'd2 a2 f#3', 'f#2 c#3 a3', 'g2 d3 b3', 'a2 e3 c#4'];
  const M = 'd4:1.5 a4:1.5 g4:2 f#4:1 e4:1 f#4:1 d4:1 a3:3 d4:1.5 a4:1.5 c#5:2 b4:1 g4:1 a4:1 f#4:1 e4:3';
  line(L, 'piano', M, 2, beat, 0.9); bed(L, H, 2, bar, { pad: 0.45, pluck: 0.35 }); const t = 2 + bar * 8;
  line(L, 'flute', M, t, beat, 0.8, 0); bed(L, H, t, bar, { pad: 0.7, pluck: 0.4 }); const u = t + bar * 8;
  bed(L, ['d2 a2 f#3'], u, 10, { pad: 0.8 }); line(L, 'piano', 'd4:1.5 a4:1.5 d5:6', u, beat, 0.8); L.push([u, 'bell', 0, 6, 0.6]);
  return { list: L, len: 0 };
}
function saved() { const L = []; line(L, 'lute', 'g4:1 b4:1 d5:1 e5:3', 0.2, 0.45, 0.8); L.push([0.2, 'strings', 43, 5, 0.4]); return { list: L, len: 0 }; }

// `first`: seconds before the first note. `level` brings the states to sit right against the wind.
export const CUES = {
  title: { make: title, first: 0.5, level: 0.8 }, day: { make: day, first: 25, level: 0.65 }, night: { make: night, first: 8, level: 0.6 },
  gompa: { make: gompa, first: 1, level: 0.7 }, open: { make: open, first: 0.2, level: 0.8 }, death: { make: death, first: 0, level: 0.85 },
  ending: { make: ending, first: 1, level: 0.8 }, saved: { make: saved, first: 0, level: 0.7 }, silent: null,
};
