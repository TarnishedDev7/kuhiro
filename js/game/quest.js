// What there is to do, said plainly: find them, bring them in, sit out the night, climb above the fog.
import * as THREE from 'three';

const GOALS = {
  find: 'Find people who are still alive',
  bring: 'Bring them to the monastery',
  night: 'Go back to the monastery',
  dawn: 'Climb to the viewpoint',
};
const PLACES = [
  { id: 'square', r: 14, name: 'Pangboche', ne: 'पाङबोचे' },
  { id: 'gompa', r: 14, name: 'The Monastery', ne: 'गुम्बा' },
  { id: 'bridge', r: 10, name: 'The River Bridge', ne: 'पुल' },
  { id: 'ridge', r: 12, name: 'The Ridge', ne: 'डाँडा' },
  { id: 'view', r: 12, name: 'Above the Cloud', ne: 'बादलमाथि' },
];
const WANDER = 240, FIRST_LIGHT = 5.9;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Quest {
  constructor(game) {
    this.game = game; this.objective = { text: '' }; this.target = null; this.result = null; this.point = new THREE.Vector3();
  }
  init() { this.load(); }
  save() { return { stage: this.stage, seen: [...this.seen], wander: this.wander, pointed: this.pointed }; }
  load(d) {
    this.seen = new Set(d?.seen); this.wander = d?.wander || 0; this.pointed = !!d?.pointed;
    this.result = null; this.night = 0; this.atDoor = true; this.stage = ''; this.objective.text = ''; this.target = null;
    this.set(d?.stage || 'find');
  }
  set(stage) {
    if (stage === this.stage) return;
    this.stage = stage; this.objective.text = GOALS[stage];
    const spot = stage === 'dawn' ? 'view' : stage === 'find' ? null : 'gompa';
    this.target = spot ? this.point.copy(this.game.village.spots[spot]) : null;
    this.game.emit('objective', { text: this.objective.text });
  }
  names() {
    const list = this.game.survivors.list;
    return { saved: list.filter((s) => s.state === 'saved' && !s.bitten).map((s) => s.name), lost: list.filter((s) => s.state !== 'saved' || s.bitten).map((s) => s.name) };
  }
  update(dt) {
    const g = this.game, p = g.player.pos, spots = g.village.spots, people = g.survivors;
    for (const q of PLACES) {
      const s = spots[q.id];
      if (!s || this.seen.has(q.id) || flat(s, p) > q.r || Math.abs(s.y - p.y) > 6) continue;
      this.seen.add(q.id); g.ui.banner(q.name, q.ne); g.emit('place', { id: q.id });
    }
    // a save each time he comes to the monastery door
    const home = flat(spots.gompa, p);
    if (home < 8 && !this.atDoor && g.enemies.threat < 0.2) { this.atDoor = true; g.save('gompa'); }
    else if (home > 25) this.atDoor = false;

    if (this.night > 0) return this.sleep(dt);
    if (this.stage === 'dawn') {
      const v = spots.view;
      if (flat(v, p) < 6 && Math.abs(v.y - p.y) < 4) { this.result = this.names(); g.finish('test'); }
      return;
    }
    if (people.resolved) {
      this.set('night');
      if (home < 14 && g.enemies.threat < 0.2) { this.night = 0.01; people.speak('Bar the door. We wait for light.', people.saved ? people.list.find((s) => s.state === 'saved').name : 'Guts', true); }
      return;
    }
    const walking = people.list.some((s) => s.state === 'follow' || s.state === 'wait' || s.state === 'flee');
    this.set(walking ? 'bring' : 'find');
    if (walking || people.list.some((s) => s.seen)) this.wander = 0;
    else if (!this.pointed && (this.wander += dt) > WANDER && people.speak('People hide. Listen at doors.', 'Guts')) this.pointed = true;
  }
  // the door is barred, the night goes by, and it is first light
  sleep(dt) {
    const g = this.game, before = this.night;
    this.night += dt;
    if (before < 4 && this.night >= 4) g.ui.fade(1, 1.5);
    if (before < 6 && this.night >= 6) {
      g.world.skip?.((FIRST_LIGHT - g.world.hour + 24) % 24); g.fullSun = true;
      g.ui.fade(0, 2); this.night = 0; this.set('dawn');
      g.ui.toast('First light'); g.save('rest');
    }
  }
}
