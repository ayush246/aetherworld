/** What the world is drawn with: the renderer, the scene, the camera, and the light of sky and sun. */
import * as THREE from 'three';
import './drawing/look';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const EXPOSURE = 0.85;
/** Metres of ground the shadow map covers. */
const SHADOW_SPAN = 120;
/** Shadow map size: 3 cm a texel. */
const SHADOW = 4096;

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  hemi: THREE.HemisphereLight;
  /** The sun by day, the moon by night. */
  star: THREE.DirectionalLight;
  /** Shine from `dir`, with the shadows on what the camera looks at (or left where they are). */
  light(dir: THREE.Vector3, follow?: boolean): void;
  dispose(): void;
}

export function createStage(container: HTMLElement): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Tone mapping runs in the post chain (post.ts); exposure still comes from the renderer.
  renderer.toneMappingExposure = EXPOSURE;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.classList.add('world-canvas');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x02030a);
  const camera = new THREE.PerspectiveCamera(58, container.clientWidth / container.clientHeight, 0.1, 9000);
  scene.fog = new THREE.FogExp2(0x060914, 0.00065);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.22;

  const hemi = new THREE.HemisphereLight(0x8fb4ff, 0x1a1428, 1.1);
  scene.add(hemi);
  const star = new THREE.DirectionalLight(0xd6e4ff, 2.2);
  star.castShadow = true;
  // Drawn when world.ts asks for it.
  star.shadow.autoUpdate = false;
  star.shadow.needsUpdate = true;
  star.shadow.mapSize.set(SHADOW, SHADOW);
  const sc = star.shadow.camera;
  sc.left = -SHADOW_SPAN / 2;
  sc.right = SHADOW_SPAN / 2;
  sc.top = SHADOW_SPAN / 2;
  sc.bottom = -SHADOW_SPAN / 2;
  sc.near = 1;
  sc.far = 400;
  star.shadow.bias = -0.0004;
  star.shadow.normalBias = 0.05;
  scene.add(star, star.target);

  const fwd = new THREE.Vector3();
  const focus = star.target.position;
  return {
    renderer, scene, camera, hemi, star,
    light(dir, follow = true) {
      if (follow) {
        camera.getWorldDirection(fwd);
        focus.copy(camera.position).addScaledVector(fwd, 30);
        // Snap to texels to avoid shimmer.
        const texel = SHADOW_SPAN / SHADOW;
        focus.x = Math.round(focus.x / texel) * texel;
        focus.z = Math.round(focus.z / texel) * texel;
      }
      star.position.copy(focus).addScaledVector(dir, 200);
    },
    dispose() {
      renderer.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.domElement.remove();
    },
  };
}
