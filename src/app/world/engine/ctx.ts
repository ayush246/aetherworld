import type * as THREE from 'three';
import type { Particles } from './particles';
import type { Effects } from './effects';
import type { Sfx } from './audio';
import type { Projectiles } from './projectiles';
import type { Labels } from './labels';
import type { Simulation } from './sim';
import type { Universe } from './universe';
import type { Landscape } from './landscape';
import type { AwaySummary } from './save';
import type { WorkEntry } from './works';
import type { Wildlife } from './wildlife';
import type { Pirates } from './pirates';
import type { Skyships } from './skyships';
export type { AwaySummary } from './save';

export interface Ctx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  glow: Particles;
  smoke: Particles;
  fx: Effects;
  sfx: Sfx;
  labels: Labels;
  projectiles: Projectiles;
  sim: Simulation;
  universe: Universe;
  /** Everything between the realms (absent in training runs). */
  landscape?: Landscape;
  /** The animals, the ships at sea and the ships in the sky (absent in training runs). */
  wild?: Wildlife;
  pirates?: Pirates;
  sky?: Skyships;
  /** Simulation seconds elapsed. */
  time: number;
  shake: number;
  /** The camera's view volume from the last frame; things outside it skip visual work. */
  frustum: THREE.Frustum;
}

export type EventKind = 'combat' | 'rift' | 'duel' | 'travel' | 'ultimate' | 'fall' | 'life' | 'victory' | 'craft' | 'war' | 'pirate' | 'wild';

export interface SimEvent {
  id: number;
  time: number;
  kind: EventKind;
  text: string;
  color: string;
  realm: string;
}

export interface RealmView {
  id: string;
  name: string;
  subtitle: string;
  color: string;
  wielders: number;
  citizens: number;
  hollow: number;
  underAttack: boolean;
  /** The realm's tribe, its stores (food, wood, stone, aether) and what it is up to. */
  tribe: string;
  stores: number[];
  status: string;
  /** The faction that holds the realm (null: nobody, as with the Nexus). */
  holder: { name: string; css: string; occupied: boolean } | null;
}

/** A ship at sea or in the sky, for the powers panel. */
export interface VesselView {
  /** What to pass to WorldHandle.visit(). */
  key: string;
  name: string;
  /** Captain or owner. */
  under: string;
  css: string;
  activity: string;
  /** 0 sunk … 1 sound. */
  hull: number;
}

/** Who holds what, who fights whom, and how the seas and the wild are doing. */
export interface PowersView {
  factions: { id: string; name: string; css: string; motto: string; share: number; realms: { id: string; name: string; taken: boolean; unrest: number }[]; foes: string[] }[];
  wars: { a: string; b: string; aCss: string; bCss: string; weary: number }[];
  /** The pair closest to war, while there is peace between them. */
  brewing: { a: string; b: string; tension: number } | null;
  hoard: number;
  taken: number;
  sunk: number;
  pirates: VesselView[];
  navy: VesselView[];
  sky: VesselView[];
  wild: { realm: string; realmId: string; color: string; counts: { id: string; name: string; n: number }[] }[];
}

export interface SelectedView {
  name: string;
  title: string;
  color: string;
  realm: string;
  activity: string;
  hp: number;
  energy: number;
  kills: number;
  wins: number;
  traveled: number;
  bio: string;
  weapon: string | null;
  /** Their tribe, how hungry they are (0 fed … 1 starving), what they carry, their warband. */
  tribe: string;
  hunger: number;
  carrying: string | null;
  band: string | null;
}

/** One row of the people list. */
export interface PersonEntry {
  id: number;
  name: string;
  /** "Elf · Arcane Adept", "Dwarf · Builder". */
  title: string;
  kind: 'citizen' | 'wielder' | 'mentor';
  realm: string;
  realmId: string;
  activity: string;
  color: string;
  alive: boolean;
  /** Indoors, travelling or otherwise out of sight right now. */
  away: boolean;
}

export interface HudState {
  realms: RealmView[];
  events: SimEvent[];
  wielders: number;
  citizens: number;
  hollow: number;
  rifts: number;
  defeated: number;
  simTime: number;
  speed: number;
  mode: 'director' | 'free' | 'follow';
  /** Mouse is captured for free-camera mouse look. */
  mouseLook: boolean;
  caption: string;
  selected: SelectedView | null;
  /** Id of the person being followed, if any. */
  followedId: number | null;
  /** What the selected person has made. */
  made: WorkEntry[];
  fps: number;
  /** Time of day in the universe, e.g. "Dusk · 18:40". */
  clock: string;
  /** Which combat tactics are running, e.g. "Learned tactics · gen 60". */
  tactics: string;
}

export interface WorldCallbacks {
  onState(s: HudState): void;
  onProgress(p: number, label: string): void;
  /** Called once while loading, if a saved universe was continued. */
  onResume?(info: ResumeInfo): void;
}

export interface ResumeInfo {
  simTime: number;
  restored: number;
  /** History generated for the time the universe was closed (null if it was brief). */
  away: AwaySummary | null;
}

export interface WorldHandle {
  start(): void;
  dispose(): void;
  setSpeed(s: number): void;
  setMode(m: 'director' | 'free'): void;
  focusRealm(id: string): void;
  followNext(): void;
  /** Follow the previous / next person on the same realm. */
  followStep(dir: 1 | -1): void;
  /** Follow a particular person (an id from people()). */
  followId(id: number): boolean;
  /** Everyone in the universe, for the "choose who to follow" list. */
  people(): PersonEntry[];
  /** Everything people have made, for the creations list. */
  works(): WorkEntry[];
  /** Fly to something somebody made (an id from works()). */
  visitWork(id: string): boolean;
  /** Factions, wars, pirates and wildlife, for the powers panel. */
  powers(): PowersView;
  /** Fly to a ship, the pirates' cove or a herd ("sea:3", "sky:1", "cove", "wild:arcane:deer"). */
  visit(key: string): boolean;
  toggleMute(): boolean;
  /** Forget the saved universe and reload into a fresh one. */
  newUniverse(): Promise<void>;
}
