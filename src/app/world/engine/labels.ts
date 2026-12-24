import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';

interface Floater {
  obj: CSS2DObject;
  t: number;
  vel: THREE.Vector3;
}

/** DOM-based floating text: damage numbers and name plates. */
export class Labels {
  readonly renderer = new CSS2DRenderer();
  private readonly floaters: Floater[] = [];
  private readonly plates: CSS2DObject[] = [];
  private readonly tmp = new THREE.Vector3();
  /** Just the labels on show, so that drawing them doesn't mean searching the whole world. */
  private readonly stage = new THREE.Scene();

  constructor(private readonly scene: THREE.Scene, container: HTMLElement) {
    this.stage.matrixWorldAutoUpdate = false;
    const el = this.renderer.domElement;
    el.style.position = 'absolute';
    el.style.inset = '0';
    el.style.pointerEvents = 'none';
    el.classList.add('labels-layer');
    container.appendChild(el);
  }

  nameplate(parent: THREE.Object3D, title: string, sub: string, color: string, y: number, range = 45): CSS2DObject {
    const div = document.createElement('div');
    div.className = 'nameplate';
    div.innerHTML = `<b style="color:${color}">${title}</b><span>${sub}</span>`;
    const obj = new CSS2DObject(div);
    obj.position.set(0, y, 0);
    parent.add(obj);
    obj.userData['range'] = range;
    this.plates.push(obj);
    return obj;
  }

  number(pos: THREE.Vector3, text: string, color: string, big = false): void {
    if (this.floaters.length > 60) this.remove(0);
    const div = document.createElement('div');
    div.className = big ? 'dmg big' : 'dmg';
    div.textContent = text;
    div.style.color = color;
    const obj = new CSS2DObject(div);
    obj.position.copy(pos);
    this.scene.add(obj);
    this.floaters.push({
      obj,
      t: 0,
      vel: new THREE.Vector3((Math.random() - 0.5) * 2, 3 + Math.random() * 1.5, (Math.random() - 0.5) * 2),
    });
  }

  render(scene: THREE.Scene, camera: THREE.Camera, dt: number): void {
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.t += dt;
      f.vel.y -= 6 * dt;
      f.obj.position.addScaledVector(f.vel, dt);
      f.obj.element.style.opacity = String(Math.max(0, 1 - f.t / 0.9));
      if (f.t > 0.9) this.remove(i);
      else f.obj.updateMatrixWorld();
    }
    const show: THREE.Object3D[] = this.floaters.map((f) => f.obj);
    for (const p of this.plates) {
      const was = p.visible;
      p.visible = false;
      if (shown(p.parent, scene)) {
        const d = p.getWorldPosition(this.tmp).distanceTo(camera.position);
        const range = p.userData['range'] as number;
        if (d < range) {
          p.visible = true;
          p.element.style.opacity = String(Math.min(1, (range - d) / (range * 0.22)));
          show.push(p);
        }
      }
      if (was && !p.visible) p.element.style.display = 'none';
    }
    this.stage.children = show;
    this.renderer.render(this.stage, camera);
  }
  setSize(w: number, h: number): void {
    this.renderer.setSize(w, h);
  }

  dispose(): void {
    this.renderer.domElement.remove();
  }

  private remove(i: number): void {
    const f = this.floaters[i];
    this.scene.remove(f.obj);
    f.obj.element.remove();
    this.floaters.splice(i, 1);
  }
}

/** Whether something is in the scene, with nothing it belongs to hidden. */
function shown(o: THREE.Object3D | null, scene: THREE.Scene): boolean {
  for (; o; o = o.parent) {
    if (o === scene) return true;
    if (!o.visible) return false;
  }
  return false;
}
