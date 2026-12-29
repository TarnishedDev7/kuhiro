// The interface: which menu is up, what little is shown in play, and the long quiet shot behind the title.
import { SCREENS, TITLE, el } from './screens.js';
import { BagView } from './bagview.js';

const MODE_SCREEN = { title: 'title', pause: 'pause', bag: 'bag', read: 'read', dead: 'dead', end: 'end' };
const SHOT = 45, TURN_OVER = 1.6; // seconds a title picture is held, and the dark between two
const STREET = { x: -511.6, z: 943.2, yaw: -1.23 }; // the paved yard between the houses
const HINTS = { // once each, by device
  walk: { mouse: 'W A S D to walk. The mouse looks. Shift runs.', pad: 'Left stick to walk, right stick to look.', touch: 'Left thumb walks. Drag on the right to look.' },
  bag: { mouse: 'Tab opens the bag.', pad: 'Back opens the bag.', touch: 'Bag, above, shows what he carries.' },
  aim: { mouse: 'Hold the right button to aim, then the left to shoot.', pad: 'Hold the left trigger to aim, the right to shoot.', touch: 'Ready to aim, then Strike to shoot.' },
  heal: { mouse: 'H dresses a wound.', pad: 'Down on the pad dresses a wound.', touch: 'Dress binds a wound.' },
  lantern: { mouse: 'F lights the lantern.', pad: 'Y lights the lantern.', touch: 'Light opens the lantern.' },
};

export class UI {
  constructor(game) {
    this.game = game; this.root = document.getElementById('ui'); this.view = new BagView(game); this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.screen = null; this.name = ''; this.from = []; this.note = null; this.cause = ''; this.picked = ''; this.shot = 0; this.shotT = 0; this.held = null; this.heard = false; this.pad = {};
    const add = (tag, cls, parent = this.hud) => { const e = el(tag, cls); parent.append(e); return e; };
    this.veil = add('div', 'veil', this.root); this.hud = add('div', 'hud', this.root);
    this.prompt = add('div', 'prompt'); this.key = add('b', '', this.prompt); this.what = add('span', '', this.prompt); this.line = add('div', 'rule', this.prompt); this.bar = add('i', '', this.line);
    this.subtitle = add('p', 'say quiet'); this.toasts = add('div', 'toasts'); this.place = add('div', 'banner quiet'); this.hint = add('p', 'hint quiet'); this.ammo = add('p', 'ammo'); this.mark = add('p', 'saving quiet'); this.mark.textContent = 'saved';
    this.touch = add('div', 'touch'); this.rings = [];
    this.fader = add('div', 'veil', this.root); // above everything, for fade()
    document.title = TITLE; const t = document.querySelector('.load-title'); if (t) t.textContent = TITLE;
    this.clear();

    game.on('mode', (m) => this.modeChanged(m)); game.on('ready', () => document.getElementById('load')?.classList.add('done'));
    game.on('death', ({ cause }) => { this.cause = cause; if (this.name === 'dead') this.render(); });
    game.on('note', ({ item }) => this.read(item)); game.on('save', () => { this.t.mark = 1.8; });
    game.on('item', ({ id }) => { this.teach('bag'); if (/bow/.test(id)) this.teach('aim'); });
    game.on('hurt', (e) => { if (e.cause !== 'cold' && e.cause !== 'water') this.teach('heal'); });
    game.on('resize', () => this.placeCursor());
    const wake = () => { if (!this.heard) { this.heard = true; game.audio?.resume?.(); } };
    addEventListener('pointerdown', wake, true); addEventListener('keydown', (e) => { wake(); this.keydown(e); }, true);
    addEventListener('game:error', () => { this.root.textContent = ''; });
  }

  // ---------------------------------------------------------------- what others call
  say(text, secs, who) {
    if (!text) return; this.game.emit('say', { text, who }); if (!this.game.settings.captions) return;
    this.subtitle.textContent = ''; if (who) this.subtitle.append(el('em', '', who)); this.subtitle.append(text); this.t.say = secs || Math.max(2.5, text.length * 0.07);
  }
  toast(text) {
    if (!text) return; this.game.emit('toast', { text }); let p = [...this.toasts.children].find((c) => c.textContent === text);
    if (!p) { p = el('p', '', text); this.toasts.append(p); while (this.toasts.children.length > 3) this.toasts.firstChild.remove(); } p.t = 3.2; p.classList.remove('quiet');
  }
  banner(title, ne) { this.place.textContent = ''; this.place.append(el('p', 'big', title)); if (ne) this.place.append(el('p', 'ne', ne)); this.t.banner = 5; }
  fade(to, secs = 1) { const s = this.fader.style; s.transition = `opacity ${secs}s linear`; void this.fader.offsetWidth; s.opacity = to; return new Promise((r) => setTimeout(r, secs * 1000)); }
  read(item) { if (this.game.mode === 'read') return; this.note = typeof item === 'string' ? { text: item } : item; this.opened = true; this.game.setMode('read'); }

  // The player's camera asks every frame whether the interface wants the view. Only behind the title.
  camera(dt) {
    const g = this.game; if (g.mode !== 'title' || g.freecam || !g.village?.spots?.view) return false;
    const still = this.still.matches; this.shotT += dt;
    if (!still && this.shotT > SHOT) { this.shot ^= 1; this.shotT = 0; this.aim(); }
    const k = still ? 0 : this.shotT / SHOT, v = g.village.spots.view, cam = g.cam;
    const yaw = this.shot ? Math.atan2(-(636 - v.x), -(799 - v.z)) : STREET.yaw, ahead = this.shot ? 0 : k * 1.2; // towards Ama Dablam from the top
    const x = (this.shot ? v.x : STREET.x) - Math.sin(yaw) * ahead, z = (this.shot ? v.z : STREET.z) - Math.cos(yaw) * ahead;
    cam.position.set(x, g.hf.at(x, z) + (this.shot ? 2.2 : 1.55), z); cam.rotation.set(this.shot ? 0.05 + k * 0.02 : 0.03, yaw + (this.shot ? (k - 0.5) * 0.06 : 0), 0);
    const fov = this.shot ? 38 : 46; if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    return true;
  }
  // the weather of the title picture, laid over the world's own and taken away again
  aim() {
    const w = this.game.world; if (!w) return; this.held ||= { ...(w.hold || {}) };
    w.hold = { ...this.held, ...(this.shot ? { hour: 7, vis: 70, storm: 0.1, cloud: 0.4 } : { hour: 8, vis: 42, storm: 0.3, cloud: 0.8 }) }; this.game.fullSun = true;
  }

  // ---------------------------------------------------------------- menus
  modeChanged({ from, to }) {
    if (from === 'title' && this.held) { this.game.world.hold = this.held; this.held = null; this.game.fullSun = true; const c = this.game.cam; c.fov = this.game.settings.fov; c.updateProjectionMatrix(); }
    if (to === 'title') { this.clear(); this.shot = 0; this.shotT = 0; this.aim(); }
    if (from === 'bag') { this.view.clear(); this.view.stage = null; }
    this.from.length = 0; this.show(MODE_SCREEN[to] || null);
  }
  show(name) {
    const old = this.screen; this.screen = null; this.name = name || ''; old?.remove(); if (!name) return;
    const [fill, cls] = SCREENS[name], s = this.screen = el('section', 'screen ' + cls); s.dataset.screen = name; this.root.insertBefore(s, this.fader); fill(this, s);
    s.addEventListener('focusin', () => this.placeCursor()); s.addEventListener('pointerover', (e) => { const b = e.target.closest('button'); if (b && e.pointerType === 'mouse') b.focus({ preventScroll: true }); });
    if (old) s.classList.add('on'); else { void s.offsetWidth; s.classList.add('on'); }
    const first = (name === 'bag' && s.querySelector(`[data-id="${this.picked}"]`)) || s.querySelector('.line button:last-of-type') || s.querySelector('button'); first?.focus({ preventScroll: true });
    this.placeCursor();
  }
  render() { this.show(this.name); }
  open(name) { this.from.push(this.name); this.show(name); }
  back() { if (this.from.length) this.show(this.from.pop()); else if (['pause', 'bag', 'read'].includes(this.game.mode)) this.resume(); }
  resume() { this.game.setMode('play'); this.game.input.lock?.(); }
  start(o) { const g = this.game; g.audio?.resume?.(); this.fader.style.transition = 'none'; this.fader.style.opacity = 1; g.begin(o); g.input.lock?.(); this.fade(0, 2.2); }
  placeCursor() {
    const c = this.screen?.querySelector('.cursor'); if (!c) return; const f = document.activeElement;
    if (f?.parentElement !== c.parentElement) { c.style.opacity = 0; return; }
    c.style.opacity = 1; c.style.transform = `translate(0, ${f.offsetTop + f.offsetHeight * 0.55}px)`;
  }
  move(d) {
    const all = [...this.screen.querySelectorAll('button')], at = document.activeElement, row = at?.closest('.line');
    const list = row ? [...this.screen.querySelectorAll('.line button:last-of-type'), this.screen.querySelector('.back')] : all;
    const i = list.indexOf(row ? row.querySelector('button:last-of-type') : at); list[(i + d + list.length) % list.length]?.focus(); document.activeElement?.scrollIntoView?.({ block: 'nearest' });
  }
  side(d) {
    const row = document.activeElement?.closest('.line'); if (row) return row.step(d);
    if (this.name !== 'bag') return; const to = d > 0 ? this.screen.querySelector('.detail button') : this.screen.querySelector(`[data-id="${this.picked}"]`); to?.focus();
  }
  keydown(e) {
    if (!this.screen || this.game.test?.isOpen || e.ctrlKey || e.metaKey || e.altKey) return; const c = e.code;
    if (c === 'ArrowUp' || c === 'KeyW') this.move(-1); else if (c === 'ArrowDown' || c === 'KeyS') this.move(1); else if (c === 'ArrowLeft' || c === 'KeyA') this.side(-1); else if (c === 'ArrowRight' || c === 'KeyD') this.side(1); else return;
    e.preventDefault();
  }
  readPad() { // in menus the pad is read here: the game only knows its buttons by what they do in play
    const p = [...(navigator.getGamepads?.() || [])].find((q) => q?.connected); if (!p) return;
    const now = { up: p.buttons[12]?.pressed || p.axes[1] < -0.6, down: p.buttons[13]?.pressed || p.axes[1] > 0.6, left: p.buttons[14]?.pressed || p.axes[0] < -0.6, right: p.buttons[15]?.pressed || p.axes[0] > 0.6, ok: p.buttons[0]?.pressed };
    const hit = (k) => now[k] && !this.pad[k];
    if (this.screen && !this.game.test?.isOpen) { if (hit('up')) this.move(-1); if (hit('down')) this.move(1); if (hit('left')) this.side(-1); if (hit('right')) this.side(1); if (hit('ok') && this.screen.contains(document.activeElement)) document.activeElement.click(); }
    this.pad = now;
  }

  // ---------------------------------------------------------------- in play
  teach(id) { if (this.seen.has(id) || !this.game.live) return; this.seen.add(id); this.lessons.push(id); }
  clear() {
    this.t = { say: 0, banner: 0, hint: 0, mark: 0, gap: 3 }; this.seen = new Set(); this.lessons = []; this.toasts.textContent = '';
    for (const e of [this.subtitle, this.place, this.hint, this.mark]) e.classList.add('quiet'); this.fader.style.transition = 'none'; this.fader.style.opacity = 0;
  }
  save() { return { seen: [...this.seen] }; }
  load(d) { this.clear(); this.note = null; this.cause = ''; this.picked = ''; for (const id of d?.seen || []) this.seen.add(id); }

  always(dt) {
    const g = this.game, I = g.input, mode = g.mode;
    this.readPad();
    if (!g.test?.isOpen) {
      if (I.pressed('back')) { if (mode === 'play') g.setMode('pause'); else if (this.screen && mode !== 'dead' && mode !== 'end') this.back(); }
      else if (I.pressed('bag')) { if (mode === 'play') g.setMode('bag'); else if (mode === 'bag') this.resume(); }
      else if (mode === 'read' && I.pressed('use') && !this.opened) this.resume(); // not with the same press that opened it
      this.opened = false;
    }
    if (g.mode === 'bag') this.view.request(dt, this.still.matches);
    // the dark between the two title pictures
    this.veil.style.opacity = g.mode === 'title' && !this.still.matches ? Math.max(0, 1 - Math.min(this.shotT, SHOT - this.shotT) / TURN_OVER) : 0;
    this.drawHud(dt);
  }
  drawHud(dt) {
    const g = this.game, live = g.live, play = g.mode === 'play', t = this.t, I = g.input, device = I.device || 'mouse'; this.hud.hidden = !live; if (!live) return;
    const act = g.interact, text = (play && act?.text) || '';
    this.prompt.hidden = !text;
    if (text) {
      if (this.what.textContent !== text) this.what.textContent = text;
      const key = act.refusal || g.items?.job || device === 'touch' ? '' : device === 'pad' ? 'A' : 'E'; this.key.hidden = !key; if (this.key.textContent !== key) this.key.textContent = key;
      this.line.hidden = !(act.progress > 0); this.bar.style.transform = `scaleX(${act.progress || 0})`;
    }
    for (const k in t) t[k] -= dt;
    this.subtitle.classList.toggle('quiet', t.say <= 0 || !g.settings.captions); this.place.classList.toggle('quiet', t.banner <= 0); this.mark.classList.toggle('quiet', t.mark <= 0);
    for (let i = this.toasts.children.length - 1; i >= 0; i--) { const p = this.toasts.children[i]; p.t -= dt; if (p.t <= 0) p.classList.add('quiet'); if (p.t <= -0.8) p.remove(); }
    if (play) { this.teach('walk'); if (g.world?.night > 0.6 && g.lantern?.have) this.teach('lantern'); }
    if (play && this.lessons.length && t.hint <= -1 && t.gap <= 0) { this.hint.textContent = HINTS[this.lessons.shift()][device]; t.hint = 6; }
    this.hint.classList.toggle('quiet', t.hint <= 0);
    let ammo = ''; if (play && g.combat?.aiming) { const n = g.items.count('arrow'); ammo = n === 1 ? '1 arrow' : n ? `${n} arrows` : 'No arrows'; }
    if (this.ammo.textContent !== ammo) this.ammo.textContent = ammo;
    this.drawTouch(play && device === 'touch');
  }
  drawTouch(on) {
    this.touch.hidden = !on; if (!on) return; const I = this.game.input, buttons = I.touchUI, s = I.stick;
    while (this.rings.length <= buttons.length) { const q = el('span'); this.rings.push(q); this.touch.append(q); }
    for (let i = 0; i <= buttons.length; i++) {
      const b = buttons[i], q = this.rings[i], r = b ? b.r : s.r * 0.5, x = b ? b.x : s.x + s.dx * s.r, y = b ? b.y : s.y + s.dy * s.r;
      q.hidden = !b && !s.on; if (b && q.textContent !== b.label) q.textContent = b.label; q.classList.toggle('held', !!b && I.down(b.action));
      q.style.left = `${x - r}px`; q.style.top = `${y - r}px`; q.style.width = q.style.height = `${r * 2}px`;
    }
  }
}
