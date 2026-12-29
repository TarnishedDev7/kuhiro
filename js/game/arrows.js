// Arrows that really fly: they drop, the wind leans on them, they stay in wood, earth and bodies, and about half can be used again.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, TAU } from '../core/util.js';

// ------------------------------------------------------------------ the numbers of an arrow in the air
export const FLIGHT = {
  gravity: 9.8,         // how fast it drops
  drag: 0.007,          // share of its speed the air takes on every metre
  wind: 1.8,            // sideways push in a full storm, metres per second per second
  life: 5,              // seconds in the air before it is forgotten
  head: 2.25,           // damage on the head. A yeti adds a third to any high hit by itself, so it is three times in the end
  limb: 0.6,            // damage on arms and legs. The body counts 1
  graze: 0.05,          // a body is this much wider for arrows than it looks, so a near thing counts
  deep: 0.13,           // how far the point goes in
  keep: { earth: 0.65, snow: 0.7, wood: 0.5, body: 0.45 }, // chance that it can be used again. On stone it always breaks
  max: 48,              // arrows left in the world. Past this the oldest one goes
  perBody: 6,           // arrows seen in one body
  rest: 1.6,            // seconds after death until they can be pulled out
};

const UP = new THREE.Vector3(0, 1, 0), FORE = new THREE.Vector3(0, 0, 1), size = new THREE.Vector3(1, 1, 1);
const next = new THREE.Vector3(), v = new THREE.Vector3(), p3 = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m4 = new THREE.Matrix4();

export const alive = (e) => !e.dead && e.state !== 'dead';
export const lying = (e) => alive(e) && (e.down === true || e.state === 'down');

// A body the way blades and arrows see it: a thick line from the feet to the head, and a ball for the head.
// It follows the real head bone, so it fits in every pose: bent, crawling or flat on the ground.
const S = { ax: 0, ay: 0, az: 0, hx: 0, hy: 0, hz: 0, r: 0, hr: 0 };
export function shape(e) {
  const h = e.body?.height || e.height || 1.8, k = h / 1.8, head = e.body?.bones?.head;
  S.ax = S.hx = e.pos.x; S.ay = e.pos.y; S.hy = e.pos.y + (lying(e) ? 0.3 : h * 0.92); S.az = S.hz = e.pos.z; S.r = 0.28 * k; S.hr = 0.15 * k;
  if (head) { head.updateWorldMatrix(true, false); const w = head.matrixWorld.elements; S.hx = w[12]; S.hy = w[13] + 0.05 * k; S.hz = w[14]; }
  return S;
}

// Something thrown aside falls, bounces once and lies still. True when it has come to rest.
export function tumble(g, s, dt) {
  s.vel.y -= FLIGHT.gravity * dt; s.pos.addScaledVector(s.vel, dt); s.rot.premultiply(q.setFromAxisAngle(v.set(s.vel.z, 0.3, -s.vel.x).normalize(), s.spin * dt)); s.mesh?.position.copy(s.pos);
  const { x, y, z } = s.pos, deck = g.village.deckAt(x, z, y + 0.4), ground = Math.max(g.hf.at(x, z), deck ? deck.y : -1e9) + 0.02; if (y > ground) return false; s.pos.y = ground;
  if (s.vel.y > -1.2) return true; s.vel.set(s.vel.x * 0.5, s.vel.y * -0.25, s.vel.z * 0.5); s.spin *= 0.4; return false;
}

export class Arrows {
  constructor(game) { this.g = game; this.list = []; this.stuck = new Map(); this.serial = 0; } // stuck: enemy -> { shafts, t: seconds since it died, item }

  init() {
    this.shaft = this.model();
    const m = this.mesh = new THREE.InstancedMesh(this.shaft.geometry, this.shaft.material, FLIGHT.max); m.count = 0; m.frustumCulled = false; this.g.scene.add(m);
  }
  // One geometry for every arrow, with the point at the origin and the shaft running back along -z.
  model() {
    const g = this.g.weapons.make('arrow'), parts = []; let material = null; g.updateMatrixWorld(true);
    g.traverse((o) => { if (o.isMesh) { material ||= o.material; parts.push((o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld)); } });
    const geometry = parts.length > 1 ? mergeGeometries(parts) : parts[0]; geometry.computeBoundingBox(); const s = geometry.boundingBox.getSize(v);
    if (s.y > s.z) geometry.rotateX(Math.PI / 2); // drawn standing up: lay it down, point forward
    geometry.computeBoundingBox(); geometry.translate(0, 0, -geometry.boundingBox.max.z); geometry.computeBoundingSphere(); return { geometry, material };
  }

  // ---------------------------------------------------------------- shooting
  shoot(from, dir, speed, dmg, weapon) {
    const s = this.make('fly', from); s.vel.copy(dir).multiplyScalar(speed); Object.assign(s, { dmg, speed, weapon }); this.turn(s); this.show(s); return s;
  }
  make(state, pos) { return { state, pos: pos.clone(), vel: new THREE.Vector3(), rot: new THREE.Quaternion(), t: 0, shiver: 0, spin: 0, len: 1, item: null }; }
  turn(s) { s.rot.setFromUnitVectors(FORE, v.copy(s.vel).normalize()); }
  show(s) { if (this.list.length >= FLIGHT.max) this.drop(this.list.find((o) => o.state !== 'fly') || this.list[0]); this.list.push(s); this.mesh.count = this.list.length; this.place(s, this.list.length - 1); }
  place(s, i) { // write one arrow into the shared mesh
    q.copy(s.rot); if (s.shiver > 0) q.multiply(q2.setFromAxisAngle(UP, Math.sin(s.shiver * 90) * s.shiver * 0.35)); // a stuck shaft shivers for a moment
    size.z = s.len; this.mesh.setMatrixAt(i, m4.compose(s.pos, q, size)); this.mesh.instanceMatrix.needsUpdate = true;
  }
  drop(s) { // forget an arrow. The last one takes its place in the mesh
    const i = this.list.indexOf(s); if (i < 0) return; if (s.item) this.g.interact.remove(s.item);
    const last = this.list.pop(); if (last !== s) { this.list[i] = last; this.place(last, i); } this.mesh.count = this.list.length;
  }

  // ---------------------------------------------------------------- flying
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i]; s.t += dt;
      if (s.state === 'fly') this.fly(s, dt); else if (s.state === 'fall') this.fall(s, dt); else if (s.shiver > 0) s.shiver = Math.max(0, s.shiver - dt); else { if (s.state === 'broken' && s.t > 40) this.drop(s); continue; }
      if (this.list[i] === s) this.place(s, i);
    }
    if (this.stuck.size) this.watchBodies(dt);
  }
  fly(s, dt) {
    const w = this.g.world.wind, push = w.k * FLIGHT.wind * dt; s.vel.x += w.x * push; s.vel.z += w.z * push; s.vel.y -= FLIGHT.gravity * dt; s.vel.multiplyScalar(1 - Math.min(0.5, FLIGHT.drag * s.vel.length() * dt));
    next.copy(s.pos).addScaledVector(s.vel, dt); this.turn(s);
    const who = this.firstBody(s.pos, next), wall = this.firstWall(s.pos, next);
    if (who && (!wall || who.t <= wall.t)) this.intoBody(s, who); else if (wall) this.intoWall(s, wall);
    else { s.pos.copy(next); s.len = clamp(0.9 + s.vel.length() * dt * 0.6, 1, 1.7); if (s.t > FLIGHT.life) this.drop(s); } // a little longer in flight: that is how the eye sees it
  }
  // The first living body between two points: { t: how far along, e, part }. wide makes it more forgiving.
  firstBody(from, to, wide = FLIGHT.graze) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, L = Math.hypot(dx, dy, dz) || 1e-3; let best = null;
    for (const e of this.g.enemies.list) {
      if (!alive(e)) continue; const B = shape(e); if (Math.hypot(B.ax - from.x, B.az - from.z) > L + 4) continue;
      const t = clamp(((B.hx - from.x) * dx + (B.hy - from.y) * dy + (B.hz - from.z) * dz) / (L * L)), d = Math.hypot(from.x + dx * t - B.hx, from.y + dy * t - B.hy, from.z + dz * t - B.hz), r = B.hr + wide;
      const hit = d < r ? { t: t - Math.sqrt(r * r - d * d) / L, part: 'head' } : this.trunk(B, from, dx, dy, dz, L, wide);
      if (hit && (!best || hit.t < best.t)) best = { t: Math.max(0, hit.t), part: hit.part, e };
    }
    return best;
  }
  trunk(B, p, dx, dy, dz, L, wide) { // closest approach of the path to the line from feet to head
    const ux = B.hx - B.ax, uy = B.hy - B.ay, uz = B.hz - B.az, wx = p.x - B.ax, wy = p.y - B.ay, wz = p.z - B.az, A = L * L, E = ux * ux + uy * uy + uz * uz || 1e-6, C = dx * wx + dy * wy + dz * wz, F = ux * wx + uy * wy + uz * wz, D = dx * ux + dy * uy + dz * uz, den = A * E - D * D;
    let t = den > 1e-9 ? clamp((D * F - C * E) / den) : 0, k = (D * t + F) / E; if (k < 0) { k = 0; t = clamp(-C / A); } else if (k > 1) { k = 1; t = clamp((D - C) / A); }
    const d = Math.hypot(wx + dx * t - ux * k, wy + dy * t - uy * k, wz + dz * t - uz * k), legs = k < 0.42, r = B.r * (legs ? 0.82 : 1) + wide; if (d > r) return null;
    return { t: t - Math.sqrt(r * r - d * d) / L, part: legs || d > B.r * 0.88 ? 'limb' : 'body' };
  }
  // The first wall, tree, stone or piece of ground between two points: { t, what }.
  firstWall(from, to) {
    const n = Math.max(1, Math.ceil(from.distanceTo(to) / 0.22)), at = (t) => this.solid(lerp(from.x, to.x, t), lerp(from.y, to.y, t), lerp(from.z, to.z, t), from.y);
    for (let i = 1; i <= n; i++) {
      let hi = i / n, what = at(hi); if (!what) continue;
      for (let lo = (i - 1) / n, k = 0; k < 5; k++) { const mid = (lo + hi) / 2, w = at(mid); if (w) { hi = mid; what = w; } else lo = mid; } // the exact spot, by halving
      return { t: hi, what };
    }
    return null;
  }
  // What stands at this point: stone, wood, earth, snow or nothing. was: its height a moment ago, to notice a floor in between.
  solid(x, y, z, was = y) {
    const { hf, village, nature, world } = this.g; if (y < hf.at(x, z)) return hf.normal(x, z, v).y < 0.62 ? 'stone' : world.snow > 0.5 ? 'snow' : 'earth';
    const deck = village.deckAt(x, z, Math.max(y, was) + 0.02); if (deck && y < deck.y && was > deck.y - 0.3) return village.roomAt(x, z, deck.y + 0.1) ? 'wood' : 'stone';
    if (village.collide(p3.set(x, y, z), 0.02, 0.02)) return this.nearDoor(x, z) ? 'wood' : 'stone';
    return nature.hit(x, z, 0.02, y) ? (nature.hit(x, z, 0.02, y + 2.5) ? 'wood' : 'stone') : null; // trees reach higher than boulders
  }
  nearDoor(x, z) { for (const d of this.g.village.doors) if (!d.open && Math.hypot(d.x - x, d.z - z) < 0.75) return true; return false; }

  // ---------------------------------------------------------------- arriving
  intoBody(s, { e, part, t }) {
    const g = this.g, dir = s.vel.clone().normalize(), dmg = s.dmg * clamp(s.vel.length() / s.speed, 0.4, 1) * (part === 'head' ? FLIGHT.head : part === 'limb' ? FLIGHT.limb : 1), a = Math.random() * TAU;
    const point = s.pos.lerp(next, t).addScaledVector(dir, FLIGHT.deep); s.len = 1; this.pin(s, e); this.drop(s);
    e.hurt(dmg, { weapon: s.weapon, from: g.player.pos, point, dir, part, heavy: s.dmg >= 40 }); g.tracks.mark('blood', point.x + Math.cos(a) * 0.3, point.z + Math.sin(a) * 0.3, 0.12 + Math.random() * 0.12);
    g.emit('hit', { x: point.x, y: point.y, z: point.z, what: part === 'head' ? 'bone' : 'flesh', weapon: s.weapon, dmg, part, enemy: e });
  }
  pin(s, e) { // the arrow stays in the nearest bone and moves with the body
    let k = this.stuck.get(e); if (!k) this.stuck.set(e, (k = { shafts: [], t: 0, item: null })); if (k.shafts.length >= FLIGHT.perBody) k.shafts.shift().mesh.removeFromParent();
    const mesh = new THREE.Mesh(this.shaft.geometry, this.shaft.material), whole = Math.random() < FLIGHT.keep.body; mesh.position.copy(s.pos); mesh.quaternion.copy(s.rot); if (!whole) mesh.scale.z = 0.45; // a snapped shaft: nothing to pull out
    let bone = e.body?.group || this.g.scene, least = Infinity;
    for (const o of Object.values(e.body?.bones || {})) { o.updateWorldMatrix(true, false); const d = v.setFromMatrixPosition(o.matrixWorld).distanceToSquared(s.pos); if (d < least) { least = d; bone = o; } }
    bone.updateWorldMatrix(true, false); bone.attach(mesh); k.shafts.push({ mesh, whole });
  }
  watchBodies(dt) { // once a body lies still its arrows can be pulled out. When the body is gone they are gone too
    for (const [e, k] of this.stuck) {
      if (!this.g.enemies.list.includes(e)) { this.forget(e); continue; } if (alive(e)) { k.t = 0; continue; }
      const was = k.t; k.t += dt; if (was > FLIGHT.rest || k.t <= FLIGHT.rest) continue; const whole = k.shafts.filter((o) => o.whole); if (whole.length) k.item = this.offer(whole[0].mesh.getWorldPosition(new THREE.Vector3()), whole.length, { from: e });
    }
  }
  forget(e) { const k = this.stuck.get(e); if (k.item) this.g.interact.remove(k.item); for (const o of k.shafts) o.mesh.removeFromParent(); this.stuck.delete(e); }
  intoWall(s, { t, what }) {
    const g = this.g; s.pos.lerp(next, t); s.len = 1; s.t = 0; const { x, y, z } = s.pos;
    if (what === 'stone') { // it snaps and jumps back
      s.state = 'fall'; s.len = 0.55; s.vel.multiplyScalar(-0.12); s.vel.x += (Math.random() - 0.5) * 2.4; s.vel.y += 1.6 + Math.random(); s.vel.z += (Math.random() - 0.5) * 2.4; s.spin = 9 + Math.random() * 9;
    } else {
      s.pos.addScaledVector(v.copy(s.vel).normalize(), FLIGHT.deep); s.shiver = what === 'wood' ? 0.34 : 0.14;
      if (Math.random() < FLIGHT.keep[what]) { s.state = 'stuck'; s.item = this.offer(s.pos, 1, { shaft: s }); } else { s.state = 'broken'; s.len = 0.45; }
    }
    g.fires.burst(s.pos, { stone: 'splinters', wood: 'splinters', snow: 'snow', earth: 'dust' }[what]); g.emit('hit', { x, y, z, what, weapon: s.weapon, dmg: 0 }); g.emit('noise', { x, z, r: what === 'stone' ? 8 : 5, kind: 'arrow' });
  }
  fall(s, dt) { if (tumble(this.g, s, dt)) { s.state = 'broken'; s.t = 0; s.rot.setFromAxisAngle(UP, Math.random() * TAU); } } // a broken one tumbles to the ground and lies there for a while

  // ---------------------------------------------------------------- collecting and saving
  offer(pos, n, o) { return this.g.interact.add({ type: 'arrow', id: `arrow-${++this.serial}`, pos, r: 1.8, n, label: n > 1 ? `Pull out ${n} arrows` : o.from ? 'Pull out the arrow' : 'Take the arrow', ...o }); }
  collect(item) { // the hero picks it up (items.js calls this). Returns how many arrows that were
    if (item.shaft) this.drop(item.shaft); else { this.g.interact.remove(item); const k = this.stuck.get(item.from); if (k) { k.item = null; k.shafts = k.shafts.filter((o) => { if (o.whole) o.mesh.removeFromParent(); return !o.whole; }); } } return item.n || 1;
  }
  clear() { while (this.list.length) this.drop(this.list[0]); for (const e of [...this.stuck.keys()]) this.forget(e); }
  save() { // those in dead bodies are saved as if they lay beside them
    const out = this.list.filter((s) => s.state === 'stuck').map((s) => [...s.pos, ...s.rot]); for (const { item } of this.stuck.values()) if (item) for (let i = 0; i < item.n; i++) out.push([...item.pos, 0, 0, 0, 1]); return out.map((a) => a.map((n) => +n.toFixed(3)));
  }
  load(list = []) { this.clear(); for (const [x, y, z, ...r] of list) { const s = this.make('stuck', v.set(x, y, z)); s.rot.fromArray(r); s.item = this.offer(s.pos, 1, { shaft: s }); this.show(s); } }
}
