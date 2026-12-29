// The insides of the houses. Each belongs to somebody: what stands there tells who, and how they left.
// A room is laid out as if its door were always on the left: u runs from the bed to the hearth side, z from the back wall to the door.
import { daylight, openingsOf } from './arch-room.js';
import { PLASTIC, CLOTH } from './dress-kit.js';
import { rng } from '../core/util.js';

const H = Math.PI / 2, BOARDS = [0.568, 1.068, 1.568], TOP = 0.76, LOW = 0.36; // tops of the wall shelf, of a table and of a low table

class Room {
  constructor(D, P) {
    this.D = D; this.P = P; this.m = P.door.x > 0 ? -1 : 1; this.iw = P.hw - P.t; this.id = P.hd - P.t; this.r = rng(P.seed * 7 + 13);
    const light = P.gompa ? daylight([...openingsOf(P), { x: 0, y: 4, z: -0.9, nx: 0, ny: -1, nz: 0, area: 7, k: 0.8 }], 0.12, 4.2) : daylight(openingsOf(P));
    this.pile = D.pile({ x: P.x, z: P.z, r: Math.hypot(this.iw, this.id), at: 15 }, P.x, P.y, P.z, P.a, light);
  }
  // o: y above the floor, rx rz tilt, s size, tint, hard: one bumps into it
  put(id, u, z, ry = 0, { y = 0, hard = false, ...o } = {}) { const m = this.m; if (o.rz) o.rz *= m; if (hard) this.D.stand(this.pile, id, m * u, y, z, m * ry, o); else this.pile.put(id, m * u, y, z, m * ry, o); return this; }
  strew(id, n, u, z, spread, o = {}) { for (let i = 0; i < n; i++) { const a = this.r() * 6.283, d = Math.sqrt(this.r()) * spread; this.put(id, u + Math.cos(a) * d, z + Math.sin(a) * d * 0.8, this.r() * 6.283, { ...o, s: 0.9 + this.r() * 0.2 }); } return this; }
  item(type, id, u, z, y = 0.4, o = {}) { const [x, w] = this.P.at(this.m * u, z); this.D.item(type, id, x, this.P.y + y, w, o); return this; }
  loot(id, kind, u, z, y) { return this.item('loot', id, u, z, y, { kind }); }
  // the three boards on the back wall, from the lowest up. '' leaves a gap
  shelf(u, rows, id) {
    rows.forEach((row, j) => { let x = u - 0.95 + this.r() * 0.12; for (const what of row) { if (!what) { x += 0.15 + this.r() * 0.3; continue; } const b = this.D.kit.box(what), w = (b.max.x - b.min.x) / 2; if (x + 2 * w > u + 1) break; this.put(what, x + w, -this.id + 0.13 + this.r() * 0.05, (this.r() - 0.5) * 0.8, { y: BOARDS[j] }); x += 2 * w + 0.02 + this.r() * this.r() * 0.35; } });
    return id ? this.loot(id, 'shelf', u, -this.id + 0.35, 1) : this;
  }
  // iron ring over the fire with what was cooking, firewood beside it
  hearth(pot) { const u = this.iw * 0.42, z = -this.id + 0.62, h = this.P.room.hearth; this.put('odhan', u, z, this.r() * 6, { y: 0.06 }); if (pot) this.put(pot, u, z, this.r() * 6, { y: 0.33 }); this.put('logs', u + 0.95, -this.id + 0.33, (this.r() - 0.5) * 0.15, { hard: true }); this.D.item('hearth', 'hearth_' + this.P.id, h.x, h.y, h.z); return this; }
  runner(u, b = false) { return this.put(b ? 'runner_b' : 'runner', u, this.id - 0.27, (this.r() - 0.5) * 0.06, { y: 0.012 }); }
  bed(what) { const u = 0.5 - this.iw; if (what) this.pile.put(what, this.m * u, 0, 0.35, this.m > 0 ? 0 : Math.PI); return this.item('bed', 'bed_' + this.P.id, u, 0.35, 0.5); }
}

const ROOMS = {
  // traders with children. They had begun to pack
  h2(R) {
    R.bed('bed_thrown').hearth('dekchi').shelf(-2.15, [['pot1', 'pot2', '', 'dekchi', 'tin'], ['thermos', 'plates', 'tin', '', 'jug', 'bowl', 'cup'], ['tin', 'oil', '', 'bowl', 'kettle']]).runner(1.3).runner(3.5, true);
    R.put('sack', -4.3, -2.3, 0.2, { hard: true }).put('sack_open', -3.72, -2.35, 0.4, { hard: true }).put('sack_low', -4.25, -1.6, 0.1, { hard: true }).put('sack_low', -4.2, -1.55, 0.4, { y: 0.19 }).strew('spud', 7, -3.3, -1.75, 0.45).loot('h2_sack', 'sack', -3.72, -2.35, 0.4);
    R.put('chest', 4.53, -0.55, -H, { hard: true }).loot('h2_chest', 'chest', 4.4, -0.55, 0.4).put('cabinet', 4.475, 1, -H, { hard: true }).put('plates', 4.45, 0.75, 0, { y: 1.18 }).put('thermos', 4.5, 1.2, 0, { y: 1.18 });
    R.put('table_low', 2.55, 1.78, 0.05, { hard: true }).put('thermos', 2.35, 1.72, 0.4, { y: LOW }).put('cup', 2.7, 1.86, 1, { y: LOW }).put('cup', 2.86, 1.68, 2, { y: LOW });
    R.put('carton', -0.75, -2.5, 0.1, { hard: true }).put('carton', -0.27, -2.53, -0.2, { hard: true }).put('carton_open', -0.55, -2.48, 0.3, { y: 0.29 }).put('can', 0.35, -2.55, 0.2, { tint: PLASTIC.blue }).put('can', 0.68, -2.5, -0.4, { tint: PLASTIC.yellow });
    R.put('crate', -0.95, 1.55, 0.35, { hard: true }).put('stool', 0.7, -0.9, 0.5, { rz: H, y: 0.17 }).put('ball', 1.45, 0.6, 1);
  },
  // weavers
  h4(R) {
    R.bed('bed_thrown').hearth('kettle').shelf(-1.88, [['dekchi', 'pot1', '', 'plates'], ['thermos', 'tin', '', 'cup', 'cup', 'bowl'], ['yarn', 'yarn', '', 'jug', 'yarn', 'tin']], 'h4_shelf').runner(0.6, true).runner(2.7).put('folded', 3.75, 2.11, 0.1, { y: 0.455 });
    R.put('loom', 3.76, -0.15, -H, { hard: true }).strew('yarn', 4, 2.95, 0, 0.35).put('nanglo', 2.7, 0.75, 0.6).strew('yarn', 4, 2.7, 0.75, 0.16, { y: 0.05 });
    R.put('doko', 3.78, -1.5, 0.3, { hard: true }).strew('yarn', 5, 3.78, -1.5, 0.1, { y: 0.32 }).loot('h4_basket', 'basket', 3.78, -1.5, 0.45).put('rugroll', 3.6, -2.14, 0.06, { hard: true });
    R.put('carpet', 1.3, 0.95, 0.05).put('table_low', 1.35, 1.4, 0, { hard: true }).put('thermos', 1.15, 1.35, 0, { y: LOW }).put('cup', 1.52, 1.45, 1, { y: LOW }).put('bowl', 1.65, 1.3, 2, { y: LOW }).put('sack', -3.75, -1.95, 0.4, { hard: true }).put('broom', -0.95, 2.2, 0.1, { rx: 0.18 });
  },
  // a porter. Everything he owned he carried on his back
  h6(R) {
    R.hearth('pot1').shelf(-1.79, [['pot2', '', 'jug'], ['plates', 'bowl', '', 'cup', 'tin'], ['tin', 'oil', '', '', 'cup']]).runner(1.1).runner(2.9, true).put('lantern', 3.55, 2.02, 0.3, { y: 0.467 });
    R.put('mat', -3.5, 0.1, 0.04).put('blanket_b', -3.42, 0.35, 0.3, { y: 0.06 }).put('bedroll', -3.5, -0.66, 0.1, { y: 0.06 }).item('bed', 'bed_h6', -3.5, 0.1, 0.3);
    R.put('doko_load', 3.45, -0.25, 0.5, { hard: true }).put('doko', 3.6, 0.6, 1.2, { hard: true }).loot('h6_basket', 'basket', 3.6, 0.6, 0.4).put('doko_down', 2.85, 1.05, -0.6).strew('spud', 5, 2.57, 1.45, 0.3);
    R.put('duffel', -0.33, -2.02, 0.1, { hard: true, tint: CLOTH.navy }).put('duffel', 0.45, -1.98, -0.2, { hard: true, tint: CLOTH.olive }).put('pack', 3.79, -1.3, -H, { tint: CLOTH.red }).loot('h6_bag', 'bag', 3.7, -1.3, 0.4).put('carton', -2.3, -2.05, 0.1);
    R.put('table_low', 1.4, 1.05, 0.1, { hard: true }).put('plates', 1.6, 1.1, 0, { y: LOW }).put('cup', 1.25, 1, 0, { y: LOW }).put('stool', 0.7, 1.2, 0.7).put('stool', 1.75, 0.5, -0.4).put('boot', -1.05, 2.05, 0.2).put('boot', -0.9, 2, -0.1).put('slipper', -1.15, 1.72, 2.6, { tint: CLOTH.grey }).put('slipper', -0.95, 1.66, 2.3, { tint: CLOTH.grey });
  },
  // the inn. The tea on the tables was never drunk
  lodge(R) {
    R.bed('bed_thrown').hearth('dekchi').shelf(-2.92, [['dekchi', 'dekchi', '', 'pot2'], ['plates', 'plates', '', 'thermos', 'jug'], ['cup', 'cup', 'cup', '', 'tin', 'bowl', 'bowl', 'tin']], 'lodge_shelf').runner(2.75).runner(4.6, true);
    R.put('table', 3.1, 2.3, 0.02, { hard: true }).put('thermos', 2.72, 2.35, 0, { y: TOP }).put('cup', 3.2, 2.15, 1, { y: TOP }).put('cup', 3.45, 2.42, 2, { y: TOP }).put('plates', 3.68, 2.25, 0, { y: TOP }).put('bench', 3, 1.55, 0.04, { hard: true }).put('runner', 3, 1.55, 0.04);
    R.put('table', 5.35, 2.22, -0.05, { hard: true }).put('thermos', 5.62, 2.35, 0, { y: TOP }).put('cup', 5, 2.1, 1, { y: TOP }).put('cup', 5.2, 2.35, 2, { y: TOP }).put('cup', 5.8, 2.02, 0.5, { y: TOP + 0.035, rz: H }).put('bench', 5.2, 1.25, 0.2, { rx: -H, y: 0.2, hard: true });
    const k = Math.min(1, (R.P.h1 - 0.03) / 3.02); R.put('stove', -3.9, 1.35, 0.1, { hard: true }).put('pipe', -3.9, 1.35, 0.1, { s: [1, k, 1] }).put('chair', -4.95, 1.85, 2.07, { hard: true }).put('chair', -2.8, 1.35, -1.45, { hard: true }).put('chair', -4.65, 0.4, 0.8, { rz: H, y: 0.32, hard: true });
    R.put('table', 0.25, -2.76, 0, { hard: true }).put('radio', -0.12, -2.85, 0.2, { y: TOP }).put('kettle', 0.42, -2.8, 1, { y: TOP }).put('tin', 0.7, -2.9, 0, { y: TOP }).put('tin', 0.83, -2.8, 0.6, { y: TOP }).put('book_open', -0.35, -2.62, 0.15, { y: TOP }).put('carton', 1.32, -2.95, 0.1, { hard: true }).put('carton', 1.3, -2.93, 0.3, { y: 0.29 }).put('can', -0.85, -3, 0.2, { tint: PLASTIC.blue }).put('can', -1.17, -2.97, -0.3, { tint: PLASTIC.white });
    R.item('note', 'note_lodge', -0.35, -2.6, 0.85, { title: 'In the guest book', text: 'Kitchen closed. Boil your own water, the wood is by the stove.\n\nIf somebody knocks after dark, ask for the name first. If there is no answer, do not open.' });
    R.put('chest', -5.3, -2.85, 0.04, { hard: true }).loot('lodge_chest', 'chest', -5.3, -2.75, 0.4).put('duffel', -5.6, 2.95, 0.1, { hard: true, tint: CLOTH.olive }).put('suitcase', -4.85, 3, Math.PI, { hard: true }).put('pack', -4.25, 3.03, Math.PI, { tint: CLOTH.blue }).loot('lodge_bag', 'bag', -4.25, 2.95, 0.4);
    R.put('cabinet', 6.17, -0.6, -H, { hard: true }).put('plates', 6.15, -0.9, 0, { y: 1.18 }).put('jug', 6.17, -0.35, 0, { y: 1.18 }).put('thangka', 6.44, 0.95, -H, { y: 1.6 });
  },
  // two old people and their altar
  h7(R) {
    R.bed('bed_made').hearth('kettle').shelf(-1.93, [['pot1', 'dekchi', '', 'pot2'], ['plates', 'cup', 'cup', '', 'bowl', 'thermos'], ['tin', '', 'oil', 'jug']], 'h7_shelf').runner(0.8, true).runner(3);
    R.put('crutch', -4.02, -1.05, 0.2, { rz: 0.14 }).put('stool', 1.1, -1.15, 0.4).put('stool', 2.5, -1.2, -0.5).put('cabinet', 3.97, -0.1, -H, { hard: true }).put('bowls', 3.88, -0.1, -H, { y: 1.18 }).put('lamp', 4.05, 0.28, 0, { y: 1.18 }).put('lamp', 4.05, -0.45, 0, { y: 1.18 }).put('wheel_hand', 4.05, 0.05, 0.5, { y: 1.18 }).put('thangka', 4.245, -0.1, -H, { y: 1.72 });
    R.put('churn', 3.85, -2.15, 0).put('chest', 0.1, -2.2, 0.03, { hard: true }).loot('h7_chest', 'chest', 0.1, -2.1, 0.4).put('table_low', 1.5, 1.45, -0.05, { hard: true }).put('thermos', 1.72, 1.4, 0, { y: LOW }).put('cup', 1.3, 1.52, 0.5, { y: LOW + 0.035, rz: H }).put('broom', -0.8, 2.3, 0.1, { rx: 0.18 }).put('slipper', -1, 2.2, 2.9, { tint: CLOTH.plum }).put('slipper', -0.88, 2.22, 3.2, { tint: CLOTH.plum });
  },
  // a carpenter in the middle of his work
  h10(R) {
    R.bed('bed_thrown').hearth('pot1').shelf(-1.66, [['tin', 'oil', '', 'dekchi'], ['plates', '', 'thermos', 'cup'], ['tin', 'tin', 'oil', '', 'jug']]).runner(1.2);
    R.put('table', 3.26, 0.15, -H, { hard: true }).put('saw', 3.3, 0.25, 0.4, { y: TOP }).put('litter', 3.25, -0.1, 0, { y: TOP, s: 0.5 }).put('litter', 2.35, 0.2, 0.3).put('planks_lean', 3.67, -1.35, -H, { hard: true }).put('planks', 1.35, 1.4, 0.06).put('block', 2.75, -1.1, 0.4, { hard: true });
    R.put('crate', 0.1, -2.12, 0.05, { hard: true }).loot('h10_crate', 'crate', 0.1, -2.05, 0.4).put('spade', -3.35, -2.18, 0, { rx: -0.16 }).put('pick', -3.05, -2.2, 0.2, { rx: -0.13 }).put('hoe', -2.8, -2.2, -0.1, { rx: -0.15 }).loot('h10_tools', 'tools', -3.1, -2, 0.7);
  },
  // the teacher. The children had their lessons here
  h15(R) {
    R.bed('bed_thrown').hearth('kettle').shelf(-2.06, [['books', 'books', '', 'books'], ['thermos', 'cup', 'bowl', '', 'tin'], ['books', '', 'clock', 'cup']], 'h15_shelf').runner(2.9);
    R.put('chalkboard', 4.4, 0.15, -H, { rx: -0.18 }).put('bench', 3.35, 0.2, H, { s: 0.8, hard: true }).put('bench', 2.6, 0.35, H + 0.06, { s: 0.8, hard: true }).put('book_open', 2.05, 0.75, 0.8).put('book', 2.95, 1.1, 1.2).put('ball', -0.35, 0.9, 1);
    R.put('table_low', 0.2, -2.38, 0, { hard: true }).put('books', -0.02, -2.38, 0.3, { y: LOW }).put('book_open', 0.38, -2.33, -0.15, { y: LOW }).item('note', 'note_school', 0.38, -2.25, 0.45, { title: 'Class register', text: 'Monday: 14 present.\nTuesday: 11.\nWednesday: 6.\nThursday: 2. Sent them home before the light went.' });
    R.put('pack', 1.1, 2.41, Math.PI, { y: 0.455, s: 0.75, tint: CLOTH.blue }).loot('h15_bag', 'bag', 1.1, 2.35, 0.8);
  },
  // the health post, the night the beds ran out
  h17(R) {
    R.bed('').hearth('dekchi').shelf(-1.84, [['medbox', '', 'pail'], ['tin', 'tin', 'tin', '', 'jug'], ['bowl', 'bowl', '', 'tin', 'oil']]).put('cloth', -3.5, 0.6, 0.4, { y: 0.39 });
    R.put('table', 3.65, -0.35, -H, { hard: true }).put('medbox', 3.62, -0.12, -H, { y: TOP }).put('lantern', 3.72, -0.72, 0, { y: TOP }).put('bowl', 3.5, -0.9, 0, { y: TOP }).loot('h17_medbox', 'bag', 3.55, -0.12, 0.85);
    R.put('mat', 0.55, 0.85, H).put('blanket_a', 0.7, 0.9, 0.8, { y: 0.05 }).put('mat', 2.6, 1.15, H + 0.05).put('blanket_c', 2.5, 1.2, 2, { y: 0.05 }).put('pail', 1.78, 0.3, 0, { tint: PLASTIC.blue }).put('chair', 2.95, -0.55, H, { hard: true }).put('bucket', -0.5, -2.2, 0.3);
    R.put('plaque', -0.3, -2.46, 0, { y: 1.2 }).put('note_a', -0.3, -2.425, 0, { y: 1.47 }).put('claw_a', -4.06, 1.75, H, { y: 1.25 });
  },
  // herders, down from the high pasture for the winter
  h21(R) {
    R.hearth('pot1').shelf(-1.61, [['pot1', '', 'dekchi'], ['jug', 'tin', '', 'bowl', 'bowl'], ['cup', '', 'tin']]).runner(1.4).put('mat', -3.1, 0.2, 0.03).put('blanket_c', -3, 0.3, 0.6, { y: 0.06 }).item('bed', 'bed_h21', -3.1, 0.2, 0.3);
    R.put('churn', 3.2, -1.95, 0).put('bucket', 2.95, -1.45, 0.5).put('chest', 3.33, 0.1, -H, { hard: true }).loot('h21_chest', 'chest', 3.2, 0.1, 0.4).put('doko_dung', 3.2, -0.95, 0.4, { hard: true }).put('sack', -3.2, -1.8, 0.3, { hard: true }).loot('h21_sack', 'sack', -3.2, -1.7, 0.5);
    R.put('table_low', 1.3, 1.1, 0, { hard: true }).put('bowl', 1.2, 1.05, 0, { y: LOW }).put('stool', 1.25, 0.6, 0.3).put('litter', 0.3, -0.6, 0.3).strew('patty', 3, 2.9, -0.5, 0.25);
  },
  // the monastery hall. People slept here together; nobody is left
  gompa(R) {
    R.put('mat', -5.3, 2, 0.02).put('blanket_a', -5.25, 1.9, 0.4, { y: 0.06 }).put('mat', -4.2, 1.95, -0.06).put('blanket_b', -4.25, 2.1, 1.9, { y: 0.06 }).put('bedroll', -4.2, 1.15, 0.1, { y: 0.06 }).put('bowl', -4.72, 1.45, 0).item('bed', 'bed_gompa', -4.2, 1.95, 0.3);
    R.put('mat', 2.9, 2, 0.05).put('folded', 2.9, 1.3, 0.1, { y: 0.06 }).put('mat', 4, 1.9, -0.03).put('blanket_c', 4.05, 2.05, 2.4, { y: 0.06 }).put('mat', 5.2, 2.05, 0.08).put('blanket_a', 5.2, 2.2, 3.4, { y: 0.06 }).put('cup', 4.6, 1.5, 0).put('slipper', 3.45, 2.75, 1.4, { tint: CLOTH.ochre });
    R.put('pack', -2.1, 2.72, Math.PI, { tint: CLOTH.ochre }).loot('gompa_bag', 'bag', -2.1, 2.6, 0.4).put('carton', -1.45, 2.72, 0.2).put('can', 1.25, 2.72, 0.1, { tint: PLASTIC.blue }).put('can', 1.58, 2.7, -0.5, { tint: PLASTIC.yellow });
  },
};

export function dressRooms(D) { const { plans, rooms } = D.game.village; for (const q of rooms) ROOMS[q.id]?.(new Room(D, plans.find((P) => P.id === q.id))); }
