// What the menus say. Each function fills one screen; the class UI decides which one is up.
import { DIFFICULTY } from '../game/game.js';

export const TITLE = 'Kuhiro', TITLE_NE = 'कुहिरो';
const SOURCES = 'Mountains from Copernicus DEM (ESA) through Terrain Tiles on AWS. Surfaces and models from Poly Haven and ambientCG. People from MakeHuman. Movement from CMU Motion Capture.';
const ABOUT = ['For those who walk and look. Wounds are lighter and there is more to find.', 'As it was meant. Little to spare.', 'Those who know the mountain get no help from it. Hard blows, deep cold, very little.'];

export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (text, fn, cls) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
function menu(entries) {
  const m = el('nav', 'menu'); m.append(el('i', 'cursor'));
  for (const e of entries) { if (!e) continue; const [text, fn, note] = e; m.append(button(text, fn)); if (note) m.append(el('p', 'note', note)); }
  return m;
}
const back = (ui) => button('Back', () => ui.back(), 'back');

function title(ui, root) {
  const g = ui.game, saved = g.saved();
  root.append(el('h1', '', TITLE), el('p', 'ne', TITLE_NE), menu([
    saved && ['Continue', () => ui.start({ resume: true })], ['New game', () => ui.open('difficulty')], ['Options', () => ui.open('options')], ['Controls', () => ui.open('controls')],
    g.test?.open && ['Test room', () => { g.audio?.resume?.(); g.test.open(); }],
  ]), el('p', 'foot', SOURCES));
}
function difficulty(ui, root) {
  root.append(el('h2', '', 'New game'), menu([...DIFFICULTY.map((d, i) => [d.name, () => ui.start({ difficulty: i }), ABOUT[i]]), ['Back', () => ui.back()]]));
  if (ui.game.saved()) root.append(el('p', 'foot', 'The saved game will be written over.'));
}
function pause(ui, root) {
  const q = ui.game.quest?.objective?.text;
  root.append(el('h2', '', 'Paused'), ...(q ? [el('p', 'note', q)] : []), menu([
    ['Go on', () => ui.resume()], ['Bag', () => ui.game.setMode('bag')], ['Options', () => ui.open('options')], ['Controls', () => ui.open('controls')], ['Leave to the title', () => ui.game.setMode('title')],
  ]), el('p', 'foot', 'The game keeps itself at certain moments. Leaving loses what happened since the last one.'));
}

const pct = (v) => (v <= 0 ? 'Off' : `${Math.round(v * 100)} of 100`);
const times = (v) => (v <= 0 ? 'Off' : Math.abs(v - 1) < 0.01 ? 'As made' : `${Math.round(v * 100)} per cent`);
const steps = (min, max, step) => { const a = []; for (let i = 0; min + i * step <= max + 1e-6; i++) a.push(Math.round((min + i * step) * 100) / 100); return a; };
const OPTIONS = [
  ['lines', 'Lines in the picture', [0, 360, 480, 540, 720, 900, 1080], (v) => (v ? String(v) : 'By quality')],
  ['quality', 'Quality', ['auto', 'low', 'medium', 'high'], (v) => ({ auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High' })[v], 'Takes hold when the page is loaded again.'],
  ['sens', 'Mouse and stick speed', steps(0.3, 2.5, 0.1), times],
  ['invert', 'Up and down', [false, true], (v) => (v ? 'Inverted' : 'Direct')],
  ['volume', 'Volume', steps(0, 1, 0.1), pct], ['music', 'Music', steps(0, 1, 0.1), pct],
  ['fov', 'Field of view', steps(46, 80, 2), (v) => `${v} degrees`],
  ['shake', 'Camera shake', steps(0, 1.5, 0.25), times], ['grain', 'Film grain', steps(0, 2, 0.25), times], ['bright', 'Brightness', steps(0.7, 1.5, 0.05), times],
  ['captions', 'Captions', [true, false], (v) => (v ? 'On' : 'Off')],
];
function options(ui, root) {
  const g = ui.game, box = el('div', 'lines'); root.append(el('h2', '', 'Options'), box);
  for (const [key, name, values, words, note] of OPTIONS) {
    const row = el('div', 'line'), out = el('span'); row.dataset.key = key;
    const at = () => { const v = g.settings[key]; if (typeof v !== 'number') return Math.max(0, values.indexOf(v)); let best = 0; values.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(values[best] - v)) best = i; }); return best; };
    const set = (d) => {
      let i = at() + d; i = typeof values[0] === 'number' && key !== 'lines' ? Math.min(values.length - 1, Math.max(0, i)) : (i + values.length) % values.length;
      g.settings[key] = values[i]; out.textContent = words(values[i]); g.saveSettings(); if (key === 'lines') dispatchEvent(new Event('resize'));
    };
    row.step = set; out.textContent = words(g.settings[key]);
    const less = button('less', () => set(-1)), more = button('more', () => set(1)); less.setAttribute('aria-label', `${name}: less`); more.setAttribute('aria-label', `${name}: more`);
    row.append(el('b', '', name), less, out, more); row.firstChild.style.fontWeight = 'normal'; if (note) row.append(el('span', 'note', note)); box.append(row);
  }
  root.append(back(ui));
}

const CONTROLS = [
  ['', 'Keyboard and mouse', 'Gamepad'], ['Walk', 'W A S D', 'Left stick'], ['Look', 'Mouse, or arrow keys', 'Right stick'], ['Run', 'Shift', 'Press left stick, or left bumper'], ['Keep low', 'C or Ctrl', 'B'],
  ['Raise weapon, aim', 'Right button', 'Left trigger'], ['Strike, shoot', 'Left button or Space', 'Right trigger'], ['Use, take', 'E', 'A'], ['Load', 'R', 'X'], ['Next weapon', 'Q, or 1 to 5', 'Left or right on the pad'],
  ['Dress a wound', 'H', 'Down on the pad'], ['Lantern', 'F', 'Y, or up on the pad'], ['Look around', 'Hold V', 'Right bumper'], ['Bag', 'Tab or I', 'Back'], ['Pause', 'Esc', 'Start'],
];
function controls(ui, root) {
  const t = el('table'); for (const [i, r] of CONTROLS.entries()) { const tr = el('tr'); for (const c of r) tr.append(el(i ? 'td' : 'th', '', c)); t.append(tr); }
  root.append(el('h2', '', 'Controls'), t, el('p', 'note', 'On a touch screen: the left thumb walks, pushed far it runs. Drag on the right to look. The rest are named on the screen.'), back(ui));
}

const hurtWord = (h) => (h > 80 ? 'Unhurt' : h > 50 ? 'Hurt' : h > 22 ? 'Badly hurt' : 'Barely standing');
const coldWord = (w) => (w > 75 ? 'Warm enough' : w > 50 ? 'Feeling the cold' : w > 25 ? 'Cold to the bone' : 'Freezing');
export const savedNames = (g) => (g.survivors?.list || []).filter((s) => s.state === 'saved').map((s) => s.name);

function actions(items, it) {
  const a = [], id = it.id, blocked = (what) => items.why(what, id);
  if (it.def.slot && !it.equipped) a.push(['Equip', '', () => items.equip(id)]);
  if (it.def.kind === 'aid') a.push(['Use', blocked('use'), () => items.use(id)]);
  if (id === 'khukri' || id === 'axe') a.push(['Sharpen', blocked('sharpen'), () => items.sharpen(id)]);
  if (id === 'axe') a.push(['Repair', blocked('repair'), () => items.repair(id)]);
  if (id === 'arrow' || id === 'stick' || id === 'flint') a.push(['Make arrows', blocked('arrow'), () => items.craft('arrow', 5)]);
  if ((id === 'stick' || id === 'stone' || id === 'cord') && !items.count('axe')) a.push(['Tie an axe', blocked('axe'), () => items.craft('axe')]);
  return a;
}
function bag(ui, root) {
  const g = ui.game, list = g.items.list?.() || [], m = el('nav', 'menu'), stage = el('div', 'stage'), detail = el('div', 'detail'), state = el('div', 'state'); m.append(el('i', 'cursor'));
  const pick = (it) => {
    if (!it) return; ui.picked = it.id; ui.view.show(it.id); detail.textContent = '';
    detail.append(el('h2', '', it.def.name), el('p', '', it.def.desc)); if (it.condition) detail.append(el('p', 'note', it.condition)); if (it.equipped) detail.append(el('p', 'note', 'In his hand.'));
    const acts = el('div', 'acts'); for (const [name, why, run] of actions(g.items, it)) {
      const b = button(name, () => { if (why) return; run(); if (g.mode === 'bag') ui.render(); }); if (why) b.setAttribute('aria-disabled', 'true'); acts.append(b); if (why) acts.append(el('p', 'note', why));
    }
    detail.append(acts);
  };
  for (const it of list) {
    const b = button('', () => { pick(it); detail.querySelector('button')?.focus(); }); b.append(el('span', '', it.def.name)); if (it.def.max > 1) b.append(el('span', '', String(it.n)));
    b.dataset.id = it.id; b.addEventListener('focus', () => pick(it)); m.append(b);
  }
  const v = g.vitals || {}, names = savedNames(g);
  state.append(el('span', '', hurtWord(v.health ?? 100)), el('span', '', coldWord(v.warmth ?? 100)), el('span', '', names.length ? `Brought to safety: ${names.join(', ')}` : 'Nobody brought to safety yet'), button('Close', () => ui.resume()));
  root.append(m, stage, detail, state); ui.view.stage = stage;
  pick(list.find((i) => i.id === ui.picked) || list.find((i) => i.equipped) || list[0]);
}

function read(ui, root) {
  const n = ui.note || {}, sheet = el('article', 'sheet'), body = n.text || n.body || ui.game.quest?.note?.(n) || 'The writing has washed away.';
  if (n.title) sheet.append(el('h2', '', n.title)); for (const p of [].concat(body)) sheet.append(el('p', '', p));
  root.append(sheet, button('Put it down', () => ui.resume(), 'back'));
}

const DEATH = { cold: 'The cold took him.', water: 'The river took him.', fall: 'He fell, and did not get up.' };
function dead(ui, root) {
  root.append(el('p', '', DEATH[ui.cause] || 'The fog closed over him.'), menu([['Try again', () => ui.start({ resume: !!ui.game.saved() })], ['Leave', () => ui.game.setMode('title')]]));
}
function end(ui, root) {
  const names = savedNames(ui.game);
  root.append(el('h2', '', 'The end of this test'), el('p', '', names.length ? `Brought to the monastery: ${names.join(', ')}.` : 'Nobody was brought to the monastery.'),
    el('p', '', 'There is one village so far. Thank you for walking through it.'), menu([['Back to the title', () => ui.game.setMode('title')]]), el('p', 'foot', SOURCES));
}

export const SCREENS = {
  title: [title, 'title'], difficulty: [difficulty, 'title'], options: [options, 'paper-bg'], controls: [controls, 'wool-bg'], pause: [pause, 'shade'],
  bag: [bag, 'bag'], read: [read, 'shade read'], dead: [dead, 'dead'], end: [end, 'end peak-bg'],
};
