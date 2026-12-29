// The kerosene lantern on the hero's belt: one warm light that hangs and swings like a real weight, flickers, and burns its oil.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft, patch } from '../core/shared.js';
import { clamp, damp, smooth, vnoise } from '../core/util.js';

const FILL = 15 * 60; // seconds one filling burns
const LONG = 0.25; // metres from the hook to the flame
const POWER = 11, FAR = 11; // strength of the light, metres until it ends
const WARM = new THREE.Color(1, 0.56, 0.22), UP = new THREE.Vector3(0, 1, 0);

// Shape: hook at the origin, everything hangs below it. A storm lantern: tank, burner, glass, chimney, two side tubes, wire handle.
function model() {
  const turn = (pts, n, tone) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y - 0.375)), n), p = g.attributes.position, uv = g.attributes.uv, c = []; for (let i = 0; i < p.count; i++) { uv.setXY(i, uv.getX(i) * 1.6 + 0.1, p.getY(i) * 2.6); const k = tone(p.getY(i) + 0.375); c.push(k, k, k); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g; };
  const wire = (pts, r, seg, k) => { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y - 0.375, 0)), false, 'catmullrom', 0.3), seg, r, 4), uv = g.attributes.uv, c = []; for (let i = 0; i < uv.count; i++) { uv.setXY(i, uv.getX(i) * 0.8, uv.getY(i) * 0.12 + 0.3); c.push(k, k, k); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g; };
  const tank = turn([[0, 0.001], [0.060, 0], [0.067, 0.007], [0.066, 0.040], [0.056, 0.053], [0.032, 0.060], [0.027, 0.072], [0.037, 0.078], [0.036, 0.084], [0, 0.085]], 11, (y) => 0.55 + 0.45 * smooth(0, 0.03, y) - 0.25 * smooth(0.055, 0.075, y));
  const hood = turn([[0.030, 0.166], [0.039, 0.170], [0.033, 0.181], [0.025, 0.200], [0.044, 0.205], [0.043, 0.212], [0.023, 0.221], [0.023, 0.233], [0.031, 0.238], [0.014, 0.248], [0, 0.249]], 11, (y) => 0.62 + 0.38 * smooth(0.17, 0.215, y));
  const side = (s) => wire([[s * 0.058, 0.036], [s * 0.073, 0.046], [s * 0.078, 0.10], [s * 0.074, 0.168], [s * 0.056, 0.198], [s * 0.028, 0.206]], 0.0075, 9, 0.8);
  return mergeGeometries([tank, hood, side(1), side(-1), wire([[0.052, 0.198], [0.060, 0.24], [0.052, 0.305], [0.022, 0.358], [0, 0.375], [-0.022, 0.358], [-0.052, 0.305], [-0.060, 0.24], [-0.052, 0.198]], 0.0022, 14, 0.6)]);
}

export class Lantern {
  constructor(game) {
    this.game = game; this.pos = new THREE.Vector3(); this.on = false; this.have = true; this.oil = 1; this.glow = 0; this.t = 0; this.body = null; this.frame = 0;
    this.hook = new THREE.Object3D(); this.at = new THREE.Vector3(); this.bob = new THREE.Vector3(1e6, 0, 0); this.last = new THREE.Vector3(); this.next = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0); this.yaw = new THREE.Quaternion();
    this.group = new THREE.Group(); this.group.name = 'lantern';
    this.metal = soft({ map: game.assets.tex('prop_lantern'), vertexColors: true, side: THREE.DoubleSide }, { key: 'lantern' });
    const body = new THREE.Mesh(model(), this.metal); body.receiveShadow = true;
    this.glass = soft({ map: game.assets.tex('prop_lantern'), color: 0x9a9a90, transparent: true, opacity: 0.26, depthWrite: false, emissive: 0xffffff }, { key: 'lantern' });
    const globe = new THREE.Mesh(new THREE.LatheGeometry([[0.029, 0.084], [0.043, 0.104], [0.046, 0.122], [0.038, 0.148], [0.029, 0.167]].map(([r, y]) => new THREE.Vector2(r, y - 0.375)), 10), this.glass);
    this.fire = patch(new THREE.MeshBasicMaterial({ color: 0xffffff }), { key: 'flame' });
    this.flame = new THREE.Mesh(new THREE.LatheGeometry([[0.001, -0.014], [0.009, -0.006], [0.0085, 0.004], [0.004, 0.018], [0.0005, 0.031]].map(([r, y]) => new THREE.Vector2(r, y)), 6), this.fire); this.flame.position.y = -LONG - 0.012;
    globe.renderOrder = 3; this.group.add(body, globe, this.flame); game.scene.add(this.group);
    // the light exists from the start and only changes its strength: a new light would make every shader compile again
    this.light = new THREE.PointLight(WARM, 0, FAR, 2); this.light.layers.enableAll(); this.shadows = game.quality === 'high'; game.scene.add(this.light);
    if (this.shadows) { const s = this.light.shadow; this.light.castShadow = true; s.mapSize.set(256, 256); s.camera.near = 0.16; s.camera.far = FAR; s.bias = -0.012; s.normalBias = 0.03; s.radius = 3; s.autoUpdate = false; s.needsUpdate = true; }
  }
  init() { this.load(); }
  save() { return { on: this.on, have: this.have, oil: +this.oil.toFixed(4) }; }
  load({ on = false, have = true, oil = 1 } = {}) { Object.assign(this, { on, have, oil }); this.glow = on ? 1 : 0; this.bob.x = 1e6; this.group.visible = have; }

  toggle(want = !this.on) {
    if (want && !this.have) return false;
    if (want && this.oil <= 0) { this.game.ui?.toast?.('The lantern is empty'); return false; }
    if (want !== this.on) { this.on = want; this.game.emit('lantern', { on: want }); } return this.on;
  }
  update(dt) {
    if (this.game.input.pressed('lantern') && !this.game.player.locked) this.toggle();
    if (!this.on) return; this.oil = Math.max(0, this.oil - dt / FILL); if (this.oil <= 0) { this.toggle(false); this.game.ui?.toast?.('The lantern has burned out'); }
  }
  always(dt) {
    this.group.visible = this.have; const p = this.game.player; this.t += dt;
    if (p.body && p.body !== this.body) { this.body = p.body; this.body.attach(this.hook, 'hipL'); }
    if (dt > 0) this.hang(dt, p); this.burn(dt);
  }
  // a weight on a short wire: it is dragged along by the hip, swings on when he stops and never passes through his leg
  hang(dt, p) {
    const s = Math.sin(p.facing), c = Math.cos(p.facing), a = this.at, b = this.bob, l = this.last, n = this.next;
    if (this.body) { this.hook.updateWorldMatrix(true, false); a.setFromMatrixPosition(this.hook.matrixWorld); a.x -= c * 0.07; a.z += s * 0.07; } else a.set(p.pos.x - c * 0.32, p.pos.y + p.height * 0.47, p.pos.z + s * 0.32);
    if (b.distanceToSquared(a) > 0.6) { b.copy(a).y -= LONG; l.copy(b); }
    const steps = Math.min(4, Math.ceil(dt / 0.012)), h = dt / steps, keep = Math.exp(-1.5 * h);
    for (let i = 0; i < steps; i++) { n.copy(b).sub(l).multiplyScalar(keep).add(b); n.y -= 9.8 * h * h; l.copy(b); n.sub(a).setLength(LONG); const into = -n.x * c + n.z * s; if (into < -0.02) { n.x += c * (into + 0.02); n.z -= s * (into + 0.02); } b.copy(n).add(a); }
    this.up.copy(a).sub(b).normalize(); this.group.position.copy(a); this.group.quaternion.setFromUnitVectors(UP, this.up).multiply(this.yaw.setFromAxisAngle(UP, p.facing + 0.5)); this.pos.copy(b);
  }
  burn(dt) {
    const t = this.t, low = 1 - smooth(0, 0.12, this.oil), calm = 1 + 0.07 * vnoise(t * 3.1, 2.7) + 0.05 * vnoise(t * 11, 9.1), gasp = low * Math.max(0, vnoise(t * 5, 31) * 1.7 + 0.15) * 0.75;
    this.glow = damp(this.glow, this.on ? 1 : 0, this.on ? 5 : 11, dt); const k = this.glow < 0.004 ? 0 : this.glow * calm * (1 - gasp) * (1 - 0.3 * low); this.k = k;
    this.light.intensity = POWER * k; this.light.position.copy(this.pos); this.flame.visible = k > 0; this.flame.scale.set(0.9 + 0.2 * k, k * (1 + 0.2 * vnoise(t * 9, 5)), 0.9 + 0.2 * k); this.fire.color.setRGB(16, 8.5, 2.8).multiplyScalar(0.4 + 0.6 * k); this.glass.emissive.setRGB(4.6, 2.2, 0.62).multiplyScalar(k);
    if (this.shadows && k > 0 && (this.frame ^= 1)) this.light.shadow.needsUpdate = true;
  }
}
