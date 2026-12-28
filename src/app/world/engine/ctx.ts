import type * as THREE from 'three';
import type { Particles } from './drawing/particles';
import type { Effects } from './drawing/effects';
import type { Sfx } from './sound/audio';
import type { Projectiles } from './powers/projectiles';
import type { Labels } from './drawing/labels';
import type { Simulation } from './sim';
import type { Universe } from './drawing/universe';
import type { Landscape } from './land/landscape';
import type { AwaySummary } from './save';
import type { Kind } from './things/matter';
import type { WorkEntry } from './society/works';
import type { Wildlife } from './nature/wildlife';
import type { Pirates } from './ships/pirates';
import type { Skyships } from './ships/skyships';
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

export type EventKind = 'combat' | 'rift' | 'duel' | 'travel' | 'ultimate' | 'fall' | 'life' | 'victory' | 'craft' | 'war' | 'pirate' | 'wild' | 'deed' | 'show' | 'venture';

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

/** A market, theatre, arena or the like, for the powers panel. */
export interface PlaceView {
  /** What to pass to WorldHandle.visit(). */
  key: string;
  name: string;
  label: string;
  icon: string;
  realm: string;
  realmId: string;
  css: string;
  /** Who is there now. */
  people: number;
  /** What is on (null: nothing in particular). */
  on: string | null;
}

/** A party out hunting, exploring, or after a lair. */
export interface VentureView {
  /** What to pass to WorldHandle.visit(). */
  key: string;
  kind: 'hunt' | 'bounty' | 'explore' | 'trek';
  who: string;
  css: string;
  text: string;
  /** What moves whoever leads it. */
  why: string;
  where: string;
}

/** A camp of outlaws, a nest of Hollow glass, or an old place worth seeing, out in the open country. */
export interface LairView {
  key: string;
  name: string;
  what: 'camp' | 'glass' | 'sight';
  realm: string;
  css: string;
  /** Who holds it, or that nobody does. */
  text: string;
  hoard: number;
  held: boolean;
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
  places: PlaceView[];
  ventures: VentureView[];
  lairs: LairView[];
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
  coins: number;
  carrying: string | null;
  band: string | null;
  /** What is in their hands, what they are like, what they are best at (null: nothing much). */
  holding: string | null;
  nature: string;
  skill: string | null;
  friends: string[];
  rivals: string[];
  /** The latest thing they remember, and the last thing they thought. */
  memory: string | null;
  thought: string | null;
  /** How well known they are, what moves them, how good their gear is, and the draughts on their belt. */
  fame: string;
  famed: number;
  motive: string | null;
  gear: string | null;
  draughts: number;
  /** Share of the way to becoming a fighter (null: not in training). */
  training: { disc: string; done: number } | null;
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
  /** What the selected person is after, and the fellowship they belong to. */
  aim: string;
  fellowship: { name: string; css: string; members: number } | null;
  /** Id of the person being followed, if any. */
  followedId: number | null;
  /** What the selected person has made. */
  made: WorkEntry[];
  fps: number;
  /** Time of day in the universe, e.g. "Dusk · 18:40". */
  clock: string;
  /** Which combat tactics are running, e.g. "Learned tactics · gen 60". */
  tactics: string;
  /** Where people's thoughts come from: "qwen3.5:4b", or why there are none. */
  thinking: string;
  /** What the observer has in hand. */
  tool: Tool | null;
}

/** What a click on the world does: puts one of these down, or acts on what is there. */
export type Tool = Kind | 'fire' | 'water' | 'grab';

/** The world from above, for the map: metres, with the Nexus at 0, 0. */
export interface MapView {
  /** `place`: where it is, if not on the land. */
  realms: { id: string; name: string; css: string; x: number; z: number; r: number; place: 'sea' | 'sky' | 'cave' | null }[];
  /** Width of the square world. */
  size: number;
}

/** What moves on the map. */
export interface MapMarks {
  camera: { x: number; z: number; /** Radians, clockwise from north (−z). */ heading: number };
  ships: { key: string; name: string; x: number; z: number; css: string }[];
  /** Where fighting is going on. */
  trouble: { x: number; z: number }[];
  /** Lairs in the open country, held or empty, and parties abroad. */
  lairs: { key: string; name: string; x: number; z: number; held: boolean }[];
  parties: { key: string; name: string; x: number; z: number; css: string }[];
}

export interface PerfView {
  fps: number;
  /** Processor milliseconds per frame, averaged. */
  frameMs: number;
  draws: number;
  triangles: number;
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
  /** Take up a tool (null: put it away). */
  setTool(t: Tool | null): void;
  /** Whether people's thoughts may be asked of the language model. */
  setThinking(on: boolean): void;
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
  /** Fly to a ship, the pirates' cove or a herd ("sea:3", "sky:1", "cove", "wild:arcane:deer", "place:nexus-arena"). */
  visit(key: string): boolean;
  toggleMute(): boolean;
  /** Something hides the whole world: keep it running, but don't draw it. */
  setCovered(covered: boolean): void;
  /** False if this universe is not being saved (a throwaway one, or the save could not be read). */
  readonly saving: boolean;
  map(): MapView;
  mapMarks(): MapMarks;
  /** Colours of an n × n picture of the land seen from above, RGBA, north at the top. */
  mapImage(n: number): Uint8ClampedArray<ArrayBuffer>;
  perf(): PerfView;
  /** Forget the saved universe and reload into a fresh one. */
  newUniverse(): Promise<void>;
}
