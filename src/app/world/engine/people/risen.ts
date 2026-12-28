import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { reshape, reshapeClip } from './proportions';

/** Models are packed with gltfpack (meshopt compression); every loader needs the decoder. */
function newLoader(): GLTFLoader {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}

/**
 * The Risen: undead residents built from 3D models instead of procedural shapes.
 * Models: KayKit Character Pack: Skeletons by Kay Lousberg (www.kaylousberg.com), CC0 1.0,
 * slimmed by tools/models.mjs into public/models/risen (four bodies + one shared clip set).
 */

const BODIES = ['minion', 'warrior', 'mage', 'rogue'];
/** The models are about 2.2-2.6 units tall; this brings a Minion to about 1.8 m. */
export const BODY_SCALE = 0.82;

let protos: THREE.Object3D[] = [];
const clips = new Map<string, THREE.AnimationClip>();
let loading: Promise<boolean> | null = null;

/**
 * Living races' citizen bodies: KayKit Character Pack: Adventurers by Kay Lousberg, CC0 1.0,
 * re-skinned per race by tools/blender/races.py (ears, tusks, horns, beards, tails, skin tones).
 * They share the Risen's 41-bone rig, so the same clips drive them.
 */
const RACE_BODIES: Record<string, string[]> = {
  human: ['human_knight', 'human_barbarian', 'human_mage', 'human_rogue'],
  elf: ['elf_mage', 'elf_rogue'],
  halfelf: ['halfelf_knight', 'halfelf_rogue'],
  dwarf: ['dwarf_knight', 'dwarf_barbarian'],
  orc: ['orc_barbarian', 'orc_knight'],
  troll: ['troll_barbarian'],
  demon: ['demon_rogue', 'demon_mage'],
  merfolk: ['merfolk_mage', 'merfolk_rogue'],
  skyfolk: ['skyfolk_mage', 'skyfolk_knight'],
  deepfolk: ['deepfolk_barbarian', 'deepfolk_rogue'],
};
/** Per-race shape on top of the uniform scale: dwarves are broad. */
const RACE_SHAPE: Record<string, [number, number, number]> = { dwarf: [1.18, 1, 1.18], troll: [1.1, 1, 1.1], deepfolk: [1.08, 0.94, 1.08] };
const raceProtos = new Map<string, THREE.Object3D[]>();
let raceLoading: Promise<boolean> | null = null;

export function risenReady(): boolean {
  return protos.length > 0 && clips.size > 0;
}

/** Whether a living race has model bodies (needs the shared clips too). */
export function raceModelReady(race: string): boolean {
  return risenReady() && (raceProtos.get(race)?.length ?? 0) > 0;
}

function prepare(scene: THREE.Object3D): THREE.Object3D {
  reshape(scene);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    // Bodies share geometry and materials; never dispose them per person.
    m.geometry.userData['shared'] = true;
    const list = Array.isArray(m.material) ? m.material : [m.material];
    for (const x of list) x.userData['shared'] = true;
    // Skinned bounds don't follow the pose; skip per-mesh culling (the person is culled as a whole).
    m.frustumCulled = false;
  });
  return scene;
}

/** Load the living races' bodies once. Any race whose files fail keeps procedural bodies. */
export function loadRaceModels(base = '/models/races'): Promise<boolean> {
  raceLoading ??= (async () => {
    const loader = newLoader();
    const jobs = Object.entries(RACE_BODIES).flatMap(([race, names]) =>
      names.map(async (n) => {
        try {
          const g = await loader.loadAsync(`${base}/${n}.glb`);
          const list = raceProtos.get(race) ?? [];
          g.scene.userData['body'] = n;
          list.push(prepare(g.scene));
          raceProtos.set(race, list);
        } catch (e) {
          console.warn(`Race model ${n} unavailable.`, e);
        }
      }),
    );
    await Promise.all(jobs);
    return raceProtos.size > 0;
  })();
  return raceLoading;
}

/** Load the Risen models once. Resolves false (and the Risen fall back to procedural bodies) on failure. */
export function loadRisen(base = '/models/risen'): Promise<boolean> {
  loading ??= (async () => {
    try {
      const loader = newLoader();
      const [anims, ...bodies] = await Promise.all([
        loader.loadAsync(`${base}/risen-anims.glb`),
        ...BODIES.map((b) => loader.loadAsync(`${base}/${b}.glb`)),
      ]);
      protos = bodies.map((g) => prepare(g.scene));
      const parents = new Map<string, string>();
      protos[0].traverse((o) => parents.set(o.name, o.parent?.name ?? ''));
      for (const c of anims.animations) {
        reshapeClip(c, parents);
        clips.set(c.name, c);
      }
      return true;
    } catch (e) {
      console.warn('Risen models unavailable, using procedural bodies instead.', e);
      protos = [];
      return false;
    }
  })();
  return loading;
}

/** A body of its own to pose (not on show), by its model's name. */
export function bodyNamed(name: string): THREE.Object3D | null {
  for (const list of raceProtos.values()) {
    const p = list.find((x) => x.userData['body'] === name);
    if (p) return cloneSkinned(p);
  }
  return null;
}

export const clipNamed = (name: RisenClip): THREE.AnimationClip | undefined => clips.get(name);

export type RisenClip =
  | 'Idle' | 'Idle_B' | 'Walking_D_Skeletons' | 'Walking_A' | 'Running_A' | 'Interact' | 'Cheer' | 'Taunt'
  | 'Sit_Floor_Idle' | 'Lie_Idle' | 'Hit_A' | 'Death_C_Skeletons' | 'Skeletons_Awaken_Floor' | 'Spellcasting' | 'PickUp';

const ONCE = new Set<RisenClip>(['Death_C_Skeletons', 'Skeletons_Awaken_Floor', 'Hit_A', 'PickUp']);

/** Clips that go by steps. */
const STEPS = /^(Walking|Running)/;

/** Geometry and materials are shared, but every body has bones of its own, kept in a texture. */
export function freeBones(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.dispose();
  });
}

/** One animated model body: a Risen, or (given a living race) one of that race's citizens. */
export class RisenBody {
  readonly root: THREE.Object3D;
  /** The model's name, such as "elf_mage" (empty for the Risen). */
  readonly body: string;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<RisenClip, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentName: RisenClip | null = null;
  /** A one-shot clip is playing; looping requests wait until it ends. */
  private busy = 0;

  constructor(variant: number, race?: string) {
    const list = (race && raceProtos.get(race)) || protos;
    const proto = list[((variant % list.length) + list.length) % list.length];
    this.root = cloneSkinned(proto);
    this.body = String(proto.userData['body'] ?? '');
    const [sx, sy, sz] = (race && RACE_SHAPE[race]) || [1, 1, 1];
    this.root.scale.set(BODY_SCALE * sx, BODY_SCALE * sy, BODY_SCALE * sz);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.play('Idle', 0);
  }

  /** Cross-fade to a clip. One-shot clips (death, awakening) hold their last frame. */
  play(name: RisenClip, fade = 0.25, speed = 1): void {
    if (this.busy > 0 && !ONCE.has(name)) return;
    if (this.currentName === name) {
      if (this.current) this.current.timeScale = speed;
      return;
    }
    const clip = clips.get(name);
    if (!clip) return;
    let a = this.actions.get(name);
    if (!a) {
      a = this.mixer.clipAction(clip);
      if (ONCE.has(name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions.set(name, a);
    }
    a.reset();
    // From walk to run and back in step, so the legs don't tangle while the two blend.
    if (this.current && STEPS.test(name) && STEPS.test(this.currentName ?? '')) a.time = (this.current.time / this.current.getClip().duration) * clip.duration;
    a.timeScale = speed;
    a.play();
    if (this.current && fade > 0) this.current.crossFadeTo(a, fade, false);
    else if (this.current) this.current.stop();
    this.current = a;
    this.currentName = name;
    this.busy = ONCE.has(name) ? clip.duration / speed : 0;
  }

  get playing(): RisenClip | null {
    return this.currentName;
  }

  update(dt: number): void {
    if (this.busy > 0) this.busy = Math.max(0, this.busy - dt);
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.root.removeFromParent();
    freeBones(this.root);
  }
}
