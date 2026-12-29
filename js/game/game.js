// The shared game object: events, modes, settings and saving. Every system receives it as its only constructor argument.
const SAVE = 'yetigame.save.1', SETTINGS = 'yetigame.settings.1';

export const DIFFICULTY = [
  { id: 'trekker', name: 'Trekker', dmg: 0.6, cold: 0.6, hunger: 0.7, yeti: 0.7, loot: 1.4 },
  { id: 'climber', name: 'Climber', dmg: 1, cold: 1, hunger: 1, yeti: 1, loot: 1 },
  { id: 'sherpa', name: 'Sherpa', dmg: 1.5, cold: 1.35, hunger: 1.25, yeti: 1.35, loot: 0.7 },
];
const DEFAULTS = { quality: 'auto', sens: 1, invert: false, volume: 0.8, music: 0.7, fov: 58, shake: 1, grain: 1, captions: true, bright: 1, lines: 0 };

export class Game {
  constructor() {
    this.handlers = new Map(); this.sys = {}; this.mode = 'load'; this.difficulty = 1; this.played = 0; this.clock = 0; this.dt = 0; this.auto = true; this.freecam = null; this.memory = null; this.faults = new Set();
    this.settings = { ...DEFAULTS }; try { Object.assign(this.settings, JSON.parse(localStorage.getItem(SETTINGS) || '{}')); } catch { /* storage can be blocked */ }
  }
  // ---- events
  on(name, fn) { if (!this.handlers.has(name)) this.handlers.set(name, new Set()); this.handlers.get(name).add(fn); return () => this.handlers.get(name).delete(fn); }
  emit(name, data = {}) { for (const fn of this.handlers.get(name) || []) try { fn(data); } catch (e) { this.fault(name, e); } }
  // One broken part must never stop the whole game: say what happened once and carry on.
  fault(where, e) { const t = `[${where}] ${e.stack || e}`; if (this.faults.has(t)) return; this.faults.add(t); console.error(t); }

  // ---- modes: load, title, play, cine (scripted, player has no control), read, bag, map, pause, dead, end
  get live() { return this.mode === 'play' || this.mode === 'cine'; } // the world only moves in these
  setMode(to) { const from = this.mode; if (from === to) return; this.mode = to; this.emit('mode', { from, to }); }
  get diff() { return DIFFICULTY[this.difficulty]; }
  saveSettings() { try { localStorage.setItem(SETTINGS, JSON.stringify(this.settings)); } catch { /* fine */ } this.emit('settings', this.settings); }

  // ---- saving. Each system may have save() -> plain data and load(data | undefined), where undefined means a fresh start
  snapshot() { const d = { v: 1, when: Date.now(), difficulty: this.difficulty, played: this.played, sys: {} }; for (const [k, s] of Object.entries(this.sys)) if (s.save) d.sys[k] = s.save(); return d; }
  save(why = '') { this.memory = this.snapshot(); try { localStorage.setItem(SAVE, JSON.stringify(this.memory)); } catch { /* kept in memory instead */ } this.emit('save', { why }); }
  saved() { try { const s = localStorage.getItem(SAVE); if (s) return JSON.parse(s); } catch { /* fall through */ } return this.memory; }
  forget() { this.memory = null; try { localStorage.removeItem(SAVE); } catch { /* fine */ } }

  begin({ resume = false, difficulty = this.difficulty, data = null } = {}) {
    const d = data || (resume ? this.saved() : null); this.difficulty = d ? d.difficulty : difficulty; this.played = d ? d.played : 0; this.over = false;
    for (const [k, s] of Object.entries(this.sys)) try { s.load?.(d?.sys[k]); } catch (e) { this.fault(k, e); }
    this.fullSun = true; this.setMode('play'); this.emit('begin', { resume: !!d });
  }
  die(cause) { if (this.over) return; this.over = true; this.setMode('dead'); this.emit('death', { cause }); }
  finish(id) { if (this.over) return; this.over = true; this.setMode('end'); this.emit('ending', { id }); }
}
