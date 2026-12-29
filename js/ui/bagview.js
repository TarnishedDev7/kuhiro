// The thing he has picked out of the bag, turning slowly on slate, drawn by the game's own renderer over the finished picture.
import * as THREE from 'three';

export class BagView {
  constructor(game) {
    this.game = game; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(28, 1, 0.05, 50); this.cam.position.set(0, 0.5, 4.4); this.cam.lookAt(0, 0, 0);
    this.back = new THREE.Scene(); this.back.background = game.assets.tex('ui_slate', { repeat: true });
    const key = new THREE.DirectionalLight(0xfff0dc, 2.4); key.position.set(-2, 3, 2); this.scene.add(key, new THREE.HemisphereLight(0x8f9aa6, 0x1c1814, 1.3));
    this.holder = new THREE.Group(); this.scene.add(this.holder); this.mats = []; this.id = null; this.stage = null; this.angle = 0.6;
  }
  clear() { this.holder.clear(); for (const m of this.mats) m.dispose(); this.mats.length = 0; this.id = null; }
  show(id) {
    if (id === this.id) return; this.clear(); this.id = id; this.angle = 0.6; let obj = null; try { obj = this.game.weapons?.make?.(id); } catch (e) { this.game.fault('bag', e); }
    if (!obj?.isObject3D) return;
    // own plain materials: the world's ones would be rebuilt every time they met these other lights
    const own = (m) => { const c = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.color || 0xffffff, vertexColors: m.vertexColors, alphaTest: m.alphaTest, side: m.side, fog: false }); this.mats.push(c); return c; };
    obj.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material); });
    const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), k = 1.7 / (Math.max(size.x, size.y, size.z) || 1);
    obj.position.sub(box.getCenter(new THREE.Vector3())); const tilt = new THREE.Group(); tilt.add(obj); tilt.scale.setScalar(k); tilt.rotation.z = size.y > size.x * 2 && size.y > size.z * 2 ? -0.7 : 0; this.holder.add(tilt);
  }
  request(dt, still) { if (!still) this.angle += dt * 0.5; }
  // drawn by the game in place of the world. True when it has filled the picture
  draw() {
    if (this.game.mode !== 'bag' || !this.stage) return false; const r = this.game.renderer, w = innerWidth, h = innerHeight, b = this.stage.getBoundingClientRect(), t = this.back.background;
    const tile = 1100; t.repeat.set(w / tile, h / tile); r.setRenderTarget(null); r.setViewport(0, 0, w, h); r.clear(); r.render(this.back, this.cam);
    if (b.width < 2 || b.height < 2) return true; this.holder.rotation.y = this.angle; this.cam.aspect = b.width / b.height; this.cam.fov = b.width < b.height ? 28 / Math.max(0.5, b.width / b.height) : 28; this.cam.updateProjectionMatrix();
    r.clearDepth(); r.setViewport(b.left, h - b.bottom, b.width, b.height); r.render(this.scene, this.cam); r.setViewport(0, 0, w, h); return true;
  }
}
