// Photo textures (assets/tex/*.jpg) and models (assets/models/*.glb). Everything is cached, so asking twice costs nothing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { soft } from './shared.js';

export class Assets {
  constructor() { this.textures = new Map(); this.models = new Map(); this.waiting = []; this.gltf = new GLTFLoader(); this.images = new THREE.ImageLoader(); this.missing = []; }

  // Returns the texture at once and fills it in when the file arrives. name is the file name without folder; .jpg is assumed.
  tex(name, { repeat = 1, srgb = true, aniso = 4, clamp = false, near = false } = {}) {
    const key = `${name}|${repeat}|${srgb}|${clamp}|${near}`; if (this.textures.has(key)) return this.textures.get(key);
    const t = new THREE.Texture(), url = `assets/tex/${name.includes('.') ? name : name + '.jpg'}`; t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; if (Array.isArray(repeat)) t.repeat.set(...repeat); else t.repeat.setScalar(repeat); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; if (near) t.magFilter = THREE.NearestFilter;
    this.textures.set(key, t); this.waiting.push(new Promise((ok) => this.images.load(url, (img) => { t.image = img; t.needsUpdate = true; ok(); }, undefined, () => { this.missing.push(url); console.error('missing texture ' + url); ok(); }))); return t;
  }
  // The raw model: { scene, animations }. Shared, so clone before changing it.
  model(name) {
    if (!this.models.has(name)) { const p = this.gltf.loadAsync(`assets/models/${name}.glb`).catch((e) => { this.missing.push(name); throw new Error(`missing model ${name}: ${e.message}`); }); this.models.set(name, p); this.waiting.push(p.then(() => {}, () => {})); } return this.models.get(name);
  }
  // A static prop, flattened to a list of { geometry, material } with materials that take the game's fog. Good for instancing and merging.
  async parts(name, opts = {}) {
    const g = await this.model(name), out = []; g.scene.updateMatrixWorld(true);
    g.scene.traverse((m) => { if (!m.isMesh) return; const geometry = m.geometry.clone().applyMatrix4(m.matrixWorld), s = m.material, cut = s.alphaTest > 0 || s.transparent; out.push({ name: m.name, geometry, material: opts.material || soft({ map: s.map || null, color: s.color, side: s.side, vertexColors: !!geometry.attributes.color, alphaTest: cut ? 0.45 : 0 }, { key: `prop${cut ? 'A' : ''}`, snow: opts.snow || 0 }) }); });
    return out;
  }
  async prop(name, opts = {}) { const g = new THREE.Group(); for (const p of await this.parts(name, opts)) { const m = new THREE.Mesh(p.geometry, p.material); m.name = p.name; m.castShadow = opts.cast !== false; m.receiveShadow = true; g.add(m); } return g; }
  async ready() { while (this.waiting.length) await Promise.all(this.waiting.splice(0)); }
}
