// Turns the state of the game into a picture: sky, fog, weather, how much the hero still sees, then the camera effects.
import * as THREE from 'three';
import { G, uLines } from './core/shared.js';
import { Fog } from './world/fog.js';
import { Air } from './world/air.js';
import { clamp, damp, lerp, smooth } from './core/util.js';

const LINES = { low: 432, medium: 540, high: 648 };
const bump = (x, at, w) => Math.exp(-(((x - at) / w) ** 2));

export class Picture {
  constructor(game) {
    this.game = game; this.scale = 1; this.fog = new Fog(game.renderer, game.hf, game.quality); this.air = new Air(game); this.dt = 0;
    this.was = new THREE.Vector3(1e9, 0, 0); this.turned = new THREE.Quaternion();
    this.jolt = 0; this.phase = 0; this.beat = 0; this.blink = 4; this.eye = 1; // eye: how far the eye has opened to the dark
    game.on('hurt', (e) => { this.jolt = Math.max(this.jolt, clamp((e.amount || 0) / 22, 0.05, 1)); }); game.on('begin', () => { this.jolt = 0; this.blink = 4; this.was.x = 1e9; });
  }
  // the picture is drawn with few lines, like a console of the time, and softly enlarged
  resize(w, h) { const lines = (this.game.settings.lines || LINES[this.game.quality]) * this.scale, H = Math.min(h, lines); this.game.post.setSize(w * H / h, H); }
  update(dt) {
    const g = this.game, { cam, world, player, sky, vitals } = g; cam.updateMatrixWorld(); this.dt = dt;
    const jump = this.jump = this.was.distanceToSquared(cam.position) > 9 || this.turned.angleTo(cam.quaternion) > 0.6; this.was.copy(cam.position); this.turned.copy(cam.quaternion);
    G.uCam.value.copy(cam.position); G.uInvView.value.copy(cam.matrixWorld); G.uTime.value += dt; G.uSnow.value = world.snow; G.uWind.value.set(world.wind.x, world.wind.k, world.wind.z);
    uLines.value = g.post.size.y / (2 * Math.tan(cam.fov * Math.PI / 360)); G.uSeaOff.value.w = 512 / 460 / uLines.value;
    this.fog.update(dt, world, cam, player.room, vitals.sight * (1 - this.jolt * 0.35), sky.sun.y, jump);
    sky.update(world.hour, world.storm, world.cloud, cam.position, this.fog.above, world.fogTop - cam.position.y, this.fog.roomK); g.terrain.updateSun(G.uSunDir.value, !!g.fullSun); this.fog.shadeSea(!!g.fullSun); g.fullSun = false;
    g.fx.update(dt, world.wind, world.fall, world.drift, world.banks, 1 / uLines.value, this.fog.above);
    const far = this.fog.reach(cam.position.y); if (Math.abs(far - cam.far) > 1) { cam.far = far; cam.updateProjectionMatrix(); }
    this.see(dt, player.room, jump);
  }
  // the hero's eyes: used to the dark or dazzled, and what wounds do to them
  see(dt, room, jump) {
    const g = this.game, u = g.post.u, night = 1 - g.sky.day, hurt = Math.pow(1 - g.vitals.sight, 0.75), above = this.fog.above;
    const want = lerp(room ? 1.5 : lerp(1, 0.94, above), room ? 1.6 : 1.3, night); this.eye = jump ? want : damp(this.eye, want, want > this.eye ? 0.9 : 1.6, dt);
    this.jolt = damp(this.jolt, 0, 5.5, dt); if (this.jolt < 0.01) this.jolt = 0;
    this.phase = (this.phase + dt * lerp(1.1, 1.85, hurt)) % 1; this.beat = bump(this.phase, 0.1, 0.055) + 0.6 * bump(this.phase, 0.33, 0.07); // two strokes, then rest
    let lids = 0; if (hurt > 0.7) { this.blink -= dt; if (this.blink < 0) { const t = -this.blink; lids = t < 0.28 ? smooth(0, 0.28, t) : 1 - smooth(0.42, 1.05, t); if (t > 1.05) this.blink = lerp(6.5, 3.4, smooth(0.7, 0.95, hurt)) * (0.7 + Math.random() * 0.6); } } else this.blink = 3;
    u.exposure.value = this.eye; u.bright.value = g.settings.bright || 1; u.night.value = night; u.time.value = G.uTime.value;
    u.hurt.value = hurt; u.jolt.value = this.jolt; u.beat.value = this.beat * smooth(0.1, 0.5, hurt); u.lids.value = lids;
    const dim = night * (1 - above * 0.3), k = room ? 0.6 : 1; u.lift.value.set(lerp(0.034, 0.004, dim) * k, lerp(0.040, 0.006, dim) * k, lerp(0.047, 0.011, dim) * k);
    // a little of the last picture stays in the next one; hurt, it stays much longer
    const hang = 0.012 + 0.085 * hurt * hurt * (0.45 + 0.55 * u.beat.value) + this.jolt * 0.05; u.ghost.value = jump || dt <= 0 ? 0 : Math.min(0.9, Math.exp(-dt / hang));
    const film = Math.floor(G.uTime.value * 24) * 0.618; g.post.p.off.value.set((film * 7.13) % 1, (film * 3.77) % 1); g.post.p.amount.value = g.settings.grain ?? 1; g.post.p.night.value = night;
  }
  render() {
    const g = this.game, { renderer: r, post, cam, scene } = g; r.setRenderTarget(post.main); r.clear(); r.render(scene, cam);
    post.u.airK.value = this.air.render(r, cam, post, this.dt) ? 1 : 0; post.finish();
  }
}
