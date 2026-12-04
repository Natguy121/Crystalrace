// A small second renderer for rotating 3D previews inside the shop and
// collection book panels, plus thumbnail snapshots for the book grid.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export class Preview {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.7;
    this.camera = new THREE.PerspectiveCamera(32, 4 / 3, 0.05, 50);
    this.camera.position.set(0, 0.25, 2.4);
    this.camera.lookAt(0, 0, 0);
    const key = new THREE.DirectionalLight(0xffe2c0, 2.4);
    key.position.set(2, 3, 2);
    const rim = new THREE.DirectionalLight(0x88aaff, 2.0);
    rim.position.set(-2, 1, -2);
    this.scene.add(key, rim, new THREE.AmbientLight(0x404050, 0.6));
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.item = null;
    this.running = false;
    this.t = 0;
    this.spin = true;
    this.thumbRenderer = null;
  }

  mount(el) {
    el.appendChild(this.canvas);
    this.resize(el);
    this.running = true;
  }

  resize(el) {
    const r = el.getBoundingClientRect();
    const w = Math.max(64, r.width), h = Math.max(48, r.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** item = { group, update?(t), fit?: number, offsetY?: number } */
  show(item) {
    this.clear();
    this.item = item;
    this.pivot.add(item.group);
    item.group.traverse((o) => {
      const m = o.material;
      if (m && m.uniforms && m.uniforms.uHasEnv) m.uniforms.uHasEnv.value = 0;
    });
    const box = new THREE.Box3().setFromObject(item.group);
    const size = box.getSize(new THREE.Vector3()).length() || 1;
    const center = box.getCenter(new THREE.Vector3());
    item.group.position.sub(center);
    const fit = item.fit ?? 1;
    this.camera.position.set(0, size * 0.18, size * 1.55 * fit);
    this.camera.lookAt(0, 0, 0);
  }

  clear() {
    if (this.item) { this.pivot.remove(this.item.group); this.item.dispose?.(); this.item = null; }
  }

  stop() {
    this.running = false;
    this.clear();
    if (this.canvas.parentElement) this.canvas.parentElement.removeChild(this.canvas);
  }

  update(dt) {
    if (!this.running || !this.item) return;
    this.t += dt;
    if (this.spin) this.pivot.rotation.y += dt * 0.7;
    this.item.update?.(this.t, dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Render a still image of an item; `silhouette` draws it as a dark shape. */
  snapshot(item, size = 112, silhouette = false) {
    const prevSize = this.renderer.getSize(new THREE.Vector2());
    const prevAspect = this.camera.aspect;
    const prevItem = this.item;
    if (prevItem) this.pivot.remove(prevItem.group);
    this.item = null;
    this.pivot.add(item.group);
    const box = new THREE.Box3().setFromObject(item.group);
    const sz = box.getSize(new THREE.Vector3()).length() || 1;
    item.group.position.sub(box.getCenter(new THREE.Vector3()));
    const cp = this.camera.position.clone();
    this.camera.position.set(0, sz * 0.18, sz * 1.45);
    this.camera.lookAt(0, 0, 0);
    this.renderer.setSize(size, size, false);
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    const rot = this.pivot.rotation.y;
    this.pivot.rotation.y = 0.5;
    item.update?.(0.8, 0);
    if (silhouette) this.scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0x0b0b0e });
    item.group.traverse((o) => { if (o.isSprite) o.visible = !silhouette; const m = o.material; if (m && m.uniforms && m.uniforms.uHasEnv) m.uniforms.uHasEnv.value = 0; });
    this.renderer.render(this.scene, this.camera);
    const url = this.canvas.toDataURL('image/png');
    if (silhouette) { this.scene.overrideMaterial.dispose(); this.scene.overrideMaterial = null; }
    this.pivot.remove(item.group);
    item.dispose?.();
    this.pivot.rotation.y = rot;
    this.camera.position.copy(cp);
    this.renderer.setSize(prevSize.x, prevSize.y, false);
    this.camera.aspect = prevAspect;
    this.camera.updateProjectionMatrix();
    if (prevItem) { this.pivot.add(prevItem.group); this.item = prevItem; }
    return url;
  }
}
