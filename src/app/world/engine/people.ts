import * as THREE from 'three';
import type { Ctx, SelectedView } from './ctx';
import { Actor, turn } from './actor';
import type { Gate, Realm } from './realm';
import type { Home, Spot } from './architecture';
import { animateRig, buildRig, type Rig } from './character';
import type { Weapon } from './weapons';
import type { Discipline } from './powers';
import type { Bridge } from './universe';
import type { Way } from './land';
import { Ride, rideFor } from './rides';
import { dressCitizen, dressFighter, type Garb } from './garb';
import { nativeFaction } from './factions';
import { rankFor, type SavedPerson } from './save';
import { BRAIN_TICK, IN, N_IN, N_OUT, moveOf, type Move } from './brain';
import { attitude, MENTOR_RACES, pickRace, raceById, raceName, RACES, type RaceDef } from './races';
import { disposeBody, dressLite, dressRig, type Look } from './race-look';
import { RisenBody, raceModelReady, risenReady, type RisenClip } from './risen';
import type { Building } from './structures';
import { HUNGER_CITIZEN, HUNGER_WIELDER, RES_COLOR, tribeName, type Band, type Carry, type Res, type ResourceNode, type Tower, type Tribe } from './society';
import { RECIPES, type Making } from './works';
import { wetness } from './surfaces';

export type PersonKind = 'citizen' | 'wielder' | 'mentor';

/** What a starving citizen will drop to go and eat. */
const HUNGER_BREAKS: ReadonlySet<string> = new Set(['idle', 'wander', 'chat', 'watch', 'home', 'shop', 'work', 'rest', 'rebuild', 'gather', 'construct', 'haul', 'gate', 'make']);
const WIELDER_HUNGER_BREAKS: ReadonlySet<string> = new Set(['idle', 'wander', 'train', 'meditate', 'chat', 'watch', 'rest', 'make']);

type State =
  | 'idle' | 'wander' | 'train' | 'meditate' | 'spar' | 'fight' | 'gate'
  | 'chat' | 'watch' | 'flee' | 'dead' | 'transit'
  | 'home' | 'shelter' | 'shop' | 'work' | 'rest' | 'rebuild'
  | 'gather' | 'haul' | 'eat' | 'construct' | 'march' | 'retreat' | 'make';

/** Loads carried on the back: a bundle tinted by what it is. */
const carryGeo = new THREE.BoxGeometry(0.42, 0.34, 0.26);
carryGeo.userData['shared'] = true;
const carryMats = new Map<Res, THREE.Material>();
function carryMat(r: Res): THREE.Material {
  let m = carryMats.get(r);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: RES_COLOR[r], roughness: 0.8, emissive: r === 'aether' ? RES_COLOR[r] : 0, emissiveIntensity: r === 'aether' ? 1.2 : 0 });
    m.userData['shared'] = true;
    carryMats.set(r, m);
  }
  return m;
}

// ------------------------------------------------------------------ names

/** Furthest a ranged fighter stands from a sparring partner. */
const SPAR_RANGE = 9;
const JOBS = ['Data Weaver', 'Courier', 'Archivist', 'Merchant', 'Glitch Hunter', 'Signal Monk', 'Builder', 'Pilgrim', 'Scholar', 'Musician', 'Cartographer', 'Packet Runner', 'Gardener', 'Tinkerer'];
const TRAITS = [
  'Speaks rarely, strikes precisely.', 'Hums old boot sequences while fighting.', 'Keeps a ledger of every rift closed.',
  'Looking for a worthy rival.', 'Was once swept out to sea and came back changed.', 'Trains before every sunrise cycle.',
  'Collects fragments of deleted worlds.', 'Believes the Hollow can be reasoned with.', 'Never refuses a duel.',
  'Wants to map every road in the world.', 'Hates the silence of the open sea.', 'Writes poetry in machine code.',
];
const CIT_TRAITS = [
  'Always on the way somewhere.', 'Knows every rumour in the Nexus.', 'Dreams of one day summoning a weapon.',
  'Watches every duel they can find.', 'Moved realms three times this cycle.', 'Keeps a tiny garden of glowing moss.',
  'Afraid of the Hollow, but more afraid of boredom.', 'Trades stories for spare energy.',
];
const MENTORS: Record<string, string> = {
  elemental: 'Ysolde Ashwind',
  psychic: 'Kael Mirrorsight',
  arcane: 'Orrin Starweave',
  engineer: 'Brannoc Gearheart',
  void: 'Nyx Hollowmere',
  bastion: 'Aldric Dawnward',
  phantom: 'Sereth Thousandface',
  tempo: 'Vex Quicksilver',
  seismic: 'Gorund Deepchord',
  wildcaller: 'Tamsin Fernhowl',
};

const FOOTFALL = new THREE.Vector3(0, 0.5, 0);

/** Trades that make things by calling. */
const RECIPE_TRADES = new Set(['Builder', 'Tinkerer', 'Gardener', 'Musician', 'Scholar', 'Data Weaver']);

const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

// --------------------------------------------------------------- lite rig

interface LiteRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  phase: number;
  /** Standing pelvis height and forward hunch (set by race). */
  hip: number;
  lean: number;
}

const share = <T extends THREE.BufferGeometry>(g: T): T => {
  g.userData['shared'] = true;
  return g;
};
const LITE = {
  torso: share(new THREE.CapsuleGeometry(0.2, 0.42, 3, 8)),
  head: share(new THREE.SphereGeometry(0.15, 10, 8)),
  limb: share(new THREE.CapsuleGeometry(0.06, 0.42, 3, 6).translate(0, -0.27, 0)),
  leg: share(new THREE.CapsuleGeometry(0.075, 0.6, 3, 6).translate(0, -0.36, 0)),
  band: share(new THREE.TorusGeometry(0.21, 0.02, 4, 16).rotateX(Math.PI / 2)),
};

function buildLite(cloth: number, skin: number, accent: number): LiteRig {
  const clothM = new THREE.MeshStandardMaterial({ color: cloth, roughness: 0.85 });
  const skinM = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.6 });
  const accM = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: accent, emissiveIntensity: 2.2 });
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.92;
  root.add(body);
  const torso = new THREE.Mesh(LITE.torso, clothM);
  torso.position.y = 0.3;
  torso.castShadow = true;
  body.add(torso);
  const band = new THREE.Mesh(LITE.band, accM);
  band.position.y = 0.12;
  body.add(band);
  const head = new THREE.Mesh(LITE.head, skinM);
  head.position.y = 0.78;
  head.castShadow = true;
  body.add(head);
  const mk = (geo: THREE.BufferGeometry, x: number, y: number, mat: THREE.Material) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    g.add(m);
    body.add(g);
    return g;
  };
  const armL = mk(LITE.limb, -0.27, 0.56, clothM);
  const armR = mk(LITE.limb, 0.27, 0.56, clothM);
  const legL = mk(LITE.leg, -0.1, 0.02, clothM);
  const legR = mk(LITE.leg, 0.1, 0.02, clothM);
  return { root, body, head, armL, armR, legL, legR, phase: Math.random() * 6, hip: 0.92, lean: 0 };
}

function animateLite(r: LiteRig, speed: number, dt: number, time: number, wave: number, cower: number, ride = false): void {
  const stride = Math.min(1, speed / 5);
  r.phase += dt * (4 + speed * 1.6);
  const s = Math.sin(r.phase);
  const k = 1 - Math.exp(-dt * 12);
  const L = THREE.MathUtils.lerp;
  r.legL.rotation.x = L(r.legL.rotation.x, s * 0.8 * stride, k);
  r.legR.rotation.x = L(r.legR.rotation.x, -s * 0.8 * stride, k);
  r.armL.rotation.x = L(r.armL.rotation.x, -s * 0.6 * stride + Math.sin(time * 2) * 0.03, k);
  const waveR = wave > 0 ? -2.4 + Math.sin(time * 9) * 0.3 : s * 0.6 * stride;
  r.armR.rotation.x = L(r.armR.rotation.x, waveR, k);
  r.armR.rotation.z = L(r.armR.rotation.z, wave > 0 ? 0.3 : 0, k);
  r.body.position.y = r.hip + Math.abs(Math.cos(r.phase)) * 0.05 * stride - cower * 0.1;
  r.body.rotation.x = L(r.body.rotation.x, r.lean + stride * 0.12 + cower * 0.3, k);
  // Astride a horse, or back on foot.
  r.legL.rotation.z = ride ? 0.45 : 0;
  r.legR.rotation.z = ride ? -0.45 : 0;
  if (ride) {
    r.legL.rotation.x = r.legR.rotation.x = -0.5;
    r.armL.rotation.x = r.armR.rotation.x = -0.9;
  }
}

// ------------------------------------------------------------------ person

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

interface Transit {
  road: Bridge;
  reversed: boolean;
  u: number;
  /** Metres a second. */
  pace: number;
  from: Realm;
  dest: Realm;
  ride: Ride;
  way: Way;
  /** Seconds of being held up by pirates still to go. */
  snag: number;
}

export class Person extends Actor {
  readonly team = 'people' as const;
  radius = 0.45;
  height = 1.8;
  name: string;
  title: string;
  bio: string;
  readonly home: Realm;
  readonly color: number;
  readonly css: string;
  activity = 'Arriving';
  state: State = 'idle';
  stateT = 0;
  // Powers
  energy = 100;
  maxEnergy = 100;
  readonly cd = [0, 0, 0, 0];
  weapon: Weapon | null = null;
  /** The person's weapon, built once and reused for every summon (rebuilding leaked GPU geometry). */
  private armory: Weapon | null = null;
  /** A spar has just been agreed: walk up to the partner before the first blow. */
  private sparOpening = false;
  private summonT = 0;
  private sheatheT = 0;
  private gcd = 0;
  castPose = 0;
  swing = 0;
  recoil = 0;
  dash: THREE.Vector3 | null = null;
  speedBoost = 1;
  /** Cooldown recovery multiplier (speed powers). */
  haste = 1;
  /** Living summons and illusions this person controls. */
  summons = 0;
  private tasks: ((dt: number) => boolean)[] = [];
  // Story
  wins = 0;
  losses = 0;
  /** Sim time before which this wielder will not start or accept a spar. */
  nextSpar = 15 + Math.random() * 60;
  traveled = 0;
  /** Realm we are trying to reach (possibly via several hops). */
  plan: Realm | null = null;
  planWhy = '';
  // AI scratch
  target: Actor | null = null;
  partner: Person | null = null;
  private goal = new THREE.Vector3();
  /** 0 standing … 1 full stride. */
  private gait = 0;
  private gate: Gate | null = null;
  private strafe = 1;
  private strafeT = 0;
  private transit: Transit | null = null;
  private respawnT = 0;
  private walkSpeed: number;
  private readonly prev = new THREE.Vector3();
  private speedNow = 0;
  private thinkT = Math.random() * 0.3;
  // Residents: their job, the building they're going into, the spot they're visiting.
  job: Spot | null = null;
  private homeRef: Home | null = null;
  private spot: Spot | null = null;
  private insideT = 0;
  private dwell = 0;
  // Learned tactics (brain.ts): this person's network slot, its latest inputs and decision.
  brainSlot = -1;
  /** Set by the trainer to take this person out of the world for a while. */
  benched = false;
  private readonly brainIn = new Float32Array(N_IN);
  readonly brainOut = new Float32Array(N_OUT);
  private brainT = Math.random() * BRAIN_TICK;
  private askedPass = -1;
  private askedAt = -1;
  private answeredAt = -1;
  // Race
  race: RaceDef;
  /** Body scale for this person (race build, age variation, a grandmaster's presence). */
  baseScale = 1;
  private readonly baseHp: number;
  /** Racial run-speed multiplier and health regained per second (halved for fighters). */
  private raceSpeed = 1;
  private raceRegen = 0;
  private readonly baseWalk: number;
  // Visuals
  private rig: Rig | null = null;
  private lite: LiteRig | null = null;
  private risenBody: RisenBody | null = null;
  private look: Look | null = null;
  private garb: Garb | null = null;
  /** A fallen Risen lies where it collapsed for a moment before it fades. */
  private corpseT = 0;
  /** The ruin this resident is helping to rebuild. */
  private site: Building | null = null;
  // Survival and society (society.ts).
  /** 0 just ate … 1 starving (and losing health). */
  hunger = Math.random() * 0.45;
  /** Goods on their back, and where they are taking them. */
  carry: Carry | null = null;
  /** The warband this wielder marches with. */
  band: Band | null = null;
  /** Sim time before which a beaten stockpile guard won't face another raider. */
  raidRest = 0;
  /** The current duel is a fight over a stockpile, not a friendly spar. */
  raidDuel = false;
  /** What they have set out to make (works.ts); kept while they are called away. */
  making: Making | null = null;
  private node: ResourceNode | null = null;
  private tower: Tower | null = null;
  private eatAt: Tribe | null = null;
  private carryMesh: THREE.Mesh | null = null;
  private retreatAt = 0;
  private wave = 0;
  private camDist = 0;
  private plateSub: Element | null = null;
  private plateName: Element | null = null;

  constructor(
    ctx: Ctx,
    readonly kind: PersonKind,
    realm: Realm,
    readonly discipline: Discipline | null,
    name?: string,
  ) {
    super(realm);
    this.home = realm;
    const disc = discipline;
    this.color = disc ? disc.color : realm.def.color;
    this.css = disc ? disc.css : realm.def.css;
    this.race = kind === 'mentor' && disc ? RACES[MENTOR_RACES[disc.id] ?? 'human'] : pickRace(realm.def.id, kind !== 'citizen');
    if (kind === 'citizen') {
      this.name = name ?? raceName(this.race);
      this.title = pick(JOBS);
      this.bio = this.describe(`${this.title.toLowerCase()} of ${realm.def.name}.`, pick(CIT_TRAITS));
      this.baseHp = 60;
      this.baseWalk = 1.8 + Math.random() * 1.2;
    } else {
      this.name = name ?? (kind === 'mentor' && disc ? MENTORS[disc.id] : raceName(this.race));
      this.title = '';
      this.bio = kind === 'mentor'
        ? `${this.race.name} grandmaster of the ${disc!.name} discipline, keeper of the ${realm.def.name} shrine. Teaches any wielder who earns it.`
        : this.describe(`${disc!.name} wielder of ${realm.def.name}.`, pick(TRAITS));
      this.baseHp = kind === 'mentor' ? 320 : 170;
      this.maxEnergy = this.energy = kind === 'mentor' ? 140 : 100;
      this.baseWalk = kind === 'mentor' ? 3 : 3.4 + Math.random() * 0.8;
    }
    this.walkSpeed = this.baseWalk;
    this.applyRace(this.race);
    if (kind !== 'citizen') {
      this.refreshTitle();
      const plate = ctx.labels.nameplate(this.group, this.name, this.title, this.css, kind === 'mentor' ? 2.35 : 2.25);
      this.plateSub = plate.element.querySelector('span');
      this.plateName = plate.element.querySelector('b');
    }
    this.attachHpBar(this.color, 2.05);
    ctx.scene.add(this.group);
  }

  get isWielder(): boolean {
    return this.kind !== 'citizen';
  }

  /** A bio line that names the person's people, with a racial trait now and then. */
  private describe(role: string, trait: string): string {
    const r = this.race;
    return `${r.name} ${role[0].toLowerCase()}${role.slice(1)} ${Math.random() < 0.45 ? pick(r.traits) : trait}`;
  }

  /** Become a member of `race`: stats, size and a freshly built body. */
  private applyRace(race: RaceDef): void {
    this.race = race;
    // Races follow homelands and homelands follow disciplines, so a fighter's racial edge is
    // kept to half: enough to show, not enough to decide which discipline wins.
    const k = this.isWielder ? 0.5 : 1;
    this.maxHp = this.hp = Math.round(this.baseHp * (1 + (race.hp - 1) * k));
    this.walkSpeed = this.baseWalk * (1 + (race.speed - 1) * k);
    this.burnResist = race.burnResist * k;
    this.raceSpeed = 1 + (race.speed - 1) * k;
    this.raceRegen = race.regen * k;
    this.buildBody();
  }

  private buildBody(): void {
    if (this.rig) {
      this.rig.root.removeFromParent();
      disposeBody(this.rig.root);
      this.rig = null;
    }
    if (this.lite) {
      this.lite.root.removeFromParent();
      disposeBody(this.lite.root);
      this.lite = null;
    }
    this.risenBody?.dispose();
    this.risenBody = null;
    const race = this.race;
    const skin = pick(race.skins);
    if (this.kind === 'citizen') {
      if (race.model ? risenReady() : raceModelReady(race.id)) {
        this.risenBody = new RisenBody(this.id, race.model ? undefined : race.id);
        this.group.add(this.risenBody.root);
        this.look = null;
      } else {
        // Risen without their models fall back to a pale, shrouded figure.
        const cloth = race.model
          ? 0x2a2630
          : new THREE.Color().setHSL(Math.random(), 0.15 + Math.random() * 0.2, 0.18 + Math.random() * 0.18).getHex();
        this.lite = buildLite(cloth, skin, this.home.def.color);
        this.look = dressLite(this.lite, race, skin);
        this.group.add(this.lite.root);
      }
      this.baseScale = race.scale.citizen * (0.92 + Math.random() * 0.16);
      this.height = 1.7 * this.baseScale;
    } else {
      const hue = new THREE.Color(this.color).getHSL({ h: 0, s: 0, l: 0 }).h;
      const cloth = new THREE.Color().setHSL(hue + (Math.random() - 0.5) * 0.08, 0.35, this.kind === 'mentor' ? 0.12 : 0.16 + Math.random() * 0.1);
      const cloth2 = new THREE.Color().setHSL(Math.random(), 0.1, 0.1 + Math.random() * 0.1);
      this.rig = buildRig({ cloth, cloth2, skin, accent: this.color });
      this.look = dressRig(this.rig, race, skin);
      this.group.add(this.rig.root);
      this.baseScale = race.scale.wielder * (this.kind === 'mentor' ? 1.12 : 1);
      this.height = 1.8 * this.baseScale;
    }
    this.radius = 0.45 * Math.max(1, this.baseScale);
    this.group.scale.setScalar(this.baseScale);
    this.dress();
  }

  /** Put on the clothes of their craft or trade, in the colours of their homeland's faction. */
  private dress(): void {
    this.garb?.strip();
    this.garb = null;
    const realm = this.home.def.id;
    if (this.rig && this.discipline) this.garb = dressFighter(this.rig, this.discipline.id, realm, this.kind === 'mentor');
    else if (this.risenBody) this.garb = dressCitizen(this.risenBody.root, this.risenBody.body, this.race.id, this.title, realm, this.id);
  }

  refreshTitle(): void {
    if (!this.discipline) return;
    if (this.kind === 'mentor') {
      this.title = `Grandmaster · ${this.discipline.name}`;
      return;
    }
    this.title = `${this.discipline.name} ${rankFor(this.wins, this.kills)}`;
    if (this.plateSub) this.plateSub.textContent = this.title;
  }

  /** Persistent-universe snapshot of who this person is and what they've done. */
  toSave(): SavedPerson {
    return {
      kind: this.kind,
      disc: this.discipline?.id ?? null,
      discName: this.discipline?.name ?? null,
      css: this.css,
      home: this.home.def.id,
      realm: this.realm.def.id,
      name: this.name,
      race: this.race.id,
      bio: this.bio,
      title: this.kind === 'citizen' ? this.title : undefined,
      wins: this.wins,
      losses: this.losses,
      kills: this.kills,
      traveled: this.traveled,
    };
  }

  /** Become the saved person, standing somewhere in `realm`. */
  applySave(sp: SavedPerson, realm: Realm): void {
    // People saved before races existed keep the race they were just given (and their name).
    const race = raceById(sp.race);
    if (race && race !== this.race && !(race.model && this.isWielder)) this.applyRace(race);
    this.name = sp.name;
    // Merchants and guards keep the title of the job they were given in this world.
    if (!this.job) {
      // Saves from before races: name the person's people at the start of their bio (once).
      const had = Object.values(RACES).find((r) => sp.bio.startsWith(`${r.name} `));
      const rest = had ? sp.bio.slice(had.name.length + 1) : sp.bio;
      this.bio = race ? sp.bio : `${this.race.name} ${rest[0].toLowerCase()}${rest.slice(1)}`;
    }
    if (this.kind === 'citizen' && sp.title && !this.job) {
      this.title = sp.title;
      this.dress();
    }
    if (this.job) this.bio = `${this.race.name} ${this.title.toLowerCase()} of ${this.home.def.name}.`;
    this.wins = sp.wins | 0;
    this.losses = sp.losses | 0;
    this.kills = sp.kills | 0;
    this.traveled = sp.traveled | 0;
    this.realm = realm;
    this.plan = null;
    const p = this.kind === 'mentor' && realm === this.home ? realm.shrine.clone() : realm.randomPoint(14);
    p.y = realm.height(p.x, p.z);
    this.teleport(p);
    if (this.plateName) this.plateName.textContent = this.name;
    this.refreshTitle();
    this.setState('idle', `Living in ${realm.def.name}`);
  }

  // ---------------------------------------------------------- power API

  muzzle(): THREE.Vector3 {
    if (this.weapon) return this.weapon.tip.getWorldPosition(new THREE.Vector3());
    if (this.rig) return this.rig.handR.getWorldPosition(new THREE.Vector3());
    return this.center.clone();
  }

  /** Muzzle of the left-hand weapon (falls back to the main one). */
  offMuzzle(): THREE.Vector3 {
    if (this.weapon?.offTip) return this.weapon.offTip.getWorldPosition(new THREE.Vector3());
    return this.muzzle();
  }

  /**
   * A translucent copy of this person's body and weapon, for illusions and afterimages.
   * Placed where the person stands; the caller adds it to the scene (usually via fx.add)
   * and may fade `material.opacity`.
   */
  ghost(color = this.color, opacity = 0.5): { obj: THREE.Group; material: THREE.MeshBasicMaterial } {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.4), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const obj = new THREE.Group();
    if (this.rig) {
      const body = this.rig.root.clone(true);
      body.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.userData['shared'] = true;
        m.material = material;
        m.castShadow = false;
      });
      obj.add(body);
    }
    obj.position.copy(this.pos);
    obj.rotation.y = this.yaw;
    obj.scale.copy(this.group.scale);
    return { obj, material };
  }

  addTask(fn: (dt: number) => boolean): void {
    this.tasks.push(fn);
  }

  teleport(p: THREE.Vector3): void {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.airborne = false;
    this.center.copy(p).setY(p.y + this.height * 0.5);
  }

  summon(ctx: Ctx): void {
    if (this.weapon || !this.discipline || !this.rig) return;
    this.weapon = this.armory ??= this.discipline.buildWeapon();
    this.weapon.group.scale.setScalar(0.01);
    this.rig.handR.add(this.weapon.group);
    if (this.weapon.offhand) {
      this.weapon.offhand.scale.setScalar(0.01);
      this.rig.handL.add(this.weapon.offhand);
    }
    this.summonT = 0;
    if (this.camDist < 60) {
      ctx.sfx.play('summon', this.center, 0.5);
      ctx.glow.emit({ pos: this.muzzle(), count: 30, speed: 3, color: this.color, size: 0.35, life: 0.5, intensity: 3 });
    }
  }

  dismiss(ctx: Ctx): void {
    if (!this.weapon) return;
    const p = this.muzzle();
    if (this.camDist < 60) {
      ctx.glow.emit({ pos: p, count: 20, speed: 2, color: this.color, size: 0.3, life: 0.5, intensity: 3 });
      ctx.sfx.play('dismiss', p, 0.3);
    }
    this.weapon.group.removeFromParent();
    this.weapon.offhand?.removeFromParent();
    this.weapon = null;
  }

  // -------------------------------------------------------------- update

  update(ctx: Ctx, dt: number): void {
    if (this.benched) return;
    this.camDist = this.pos.distanceTo(ctx.camera.position);
    this.runTasks(dt);
    if (!this.alive) {
      // A fallen Risen collapses into a heap of bones before it fades.
      if (this.corpseT > 0) {
        this.corpseT -= dt;
        this.risenBody?.update(dt);
        if (this.corpseT <= 0) this.group.visible = false;
      }
      this.respawnT -= dt;
      if (this.respawnT <= 0) this.respawn(ctx);
      return;
    }
    if (this.transit) {
      this.updateTransit(ctx, dt);
      this.syncVisual(ctx.camera);
      return;
    }
    this.prev.copy(this.pos);
    this.physics(ctx, dt);
    if (!this.alive) return;

    for (let i = 0; i < 4; i++) this.cd[i] = Math.max(0, this.cd[i] - dt * this.haste);
    const regen = this.state === 'meditate' && this.stateT > 2 ? 28 : this.kind === 'mentor' ? 15 : 10;
    this.energy = Math.min(this.maxEnergy, this.energy + regen * dt);
    // Hunger: everyone but the grandmasters must eat; the starving waste away.
    if (this.kind !== 'mentor') {
      const was = this.hunger;
      this.hunger = Math.min(1.2, this.hunger + (dt / (this.kind === 'citizen' ? HUNGER_CITIZEN : HUNGER_WIELDER)) * (this.hidden ? 0.5 : 1));
      if (was < 1 && this.hunger >= 1) ctx.sim.society.stats.starving++;
    }
    const starving = this.hunger >= 1;
    if (starving) {
      this.hp -= (this.kind === 'citizen' ? 0.35 : 0.5) * dt;
      if (this.hp <= 0) {
        ctx.sim.kill(this, null, false, 'starved');
        return;
      }
    } else if (this.hurtT > 6) this.hp = Math.min(this.maxHp, this.hp + (this.state === 'meditate' ? 12 : this.state === 'retreat' ? 10 : 3) * dt);
    // Trolls knit their wounds even mid-fight.
    if (this.raceRegen > 0) this.hp = Math.min(this.maxHp, this.hp + this.raceRegen * dt);
    this.swing = Math.max(0, this.swing - dt * 3);
    this.recoil = Math.max(0, this.recoil - dt * 6);
    this.castPose = Math.max(0, this.castPose - dt * 1.4);
    this.wave = Math.max(0, this.wave - dt);
    this.gcd -= dt;

    if (this.dash) {
      this.pos.addScaledVector(this.dash, dt);
      this.clampInside(2);
      this.pos.y = this.realm.height(this.pos.x, this.pos.z);
    } else if (!this.held && this.stun <= 0 && !this.airborne) {
      this.stateT += dt;
      if (this.kind === 'citizen') this.thinkCitizen(ctx, dt);
      else this.thinkWielder(ctx, dt);
      this.avoidObstacles();
    }

    // Weapon visual.
    if (this.weapon) {
      this.summonT = Math.min(1, this.summonT + dt * 3);
      const s = this.summonT < 1 ? 1 - Math.pow(1 - this.summonT, 3) : 1;
      this.weapon.group.scale.setScalar(Math.max(0.01, s * (1 + this.recoil * 0.08)));
      this.weapon.offhand?.scale.setScalar(Math.max(0.01, s * (1 + this.recoil * 0.08)));
      if (this.camDist < 120) this.weapon.update(dt, ctx.time, this.castPose);
      const busy = this.state === 'fight' || this.state === 'spar' || this.state === 'train';
      this.sheatheT = busy ? 0 : this.sheatheT + dt;
      if (this.sheatheT > 6) this.dismiss(ctx);
    }

    // Animation (level of detail by camera distance).
    const moved = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z) / Math.max(dt, 1e-4);
    this.speedNow += (moved - this.speedNow) * Math.min(1, dt * 10);
    // Off-camera or far-away people are not drawn, so don't pose their rigs either.
    const seen = this.camDist < 260 && this.onScreen(ctx, 2.5);
    this.group.visible = seen;
    if (seen) this.garb?.show(this.camDist < 60);
    if (seen && this.camDist < 140) {
      if (this.rig) {
        animateRig(this.rig, {
          speed: this.speedNow,
          airborne: this.airborne,
          cast: Math.min(1, this.castPose * 1.6 + this.swing),
          hover: this.kind === 'mentor',
          dt,
          time: ctx.time + this.id,
          pose: this.discipline?.pose,
          cape: this.camDist < 45,
          sit: this.state === 'meditate' && this.stateT > 1.5 && this.speedNow < 0.5,
        });
        if (this.swing > 0) this.rig.torso.rotation.y = Math.sin(this.swing * Math.PI) * -0.9;
      } else if (this.lite) {
        animateLite(this.lite, this.speedNow, dt, ctx.time, this.wave, this.state === 'flee' ? 1 : 0);
      } else if (this.risenBody) {
        const [clip, speed] = this.risenClip();
        this.risenBody.play(clip, 0.3, speed);
        this.risenBody.update(dt);
      }
      const tail = this.look?.tail;
      if (tail && this.camDist < 60) {
        const t = ctx.time * 2.2 + this.id;
        tail.rotation.y = Math.sin(t) * (0.35 + Math.min(1, this.speedNow / 5) * 0.3);
        tail.rotation.x = Math.sin(t * 0.7) * 0.15;
      }
    }
    // Running feet kick up a little of the ground.
    if (seen && this.camDist < 40 && this.speedNow > 3.6 && !this.airborne && wetness.value < 0.3 && Math.random() < dt * 7) {
      ctx.smoke.emit({ pos: this.pos, count: 1, speed: 0.5, spread: 0.2, vel: FOOTFALL, color: this.realm.groundColor(), size: 0.18, sizeEnd: 0.75, life: 0.7, drag: 2 });
    }
    if (this.kind === 'mentor' && this.camDist < 80 && Math.random() < dt * 4) {
      ctx.glow.emit({ pos: this.center, count: 1, spread: 0.6, speed: 0.4, vel: new THREE.Vector3(0, 1.2, 0), color: this.color, size: 0.25, life: 1.2, intensity: 2 });
    }
    this.syncVisual(ctx.camera);
  }

  /** Which clip a Risen plays for what it is doing, and how fast. */
  private risenClip(): [RisenClip, number] {
    const v = this.speedNow;
    if (v > 3.2) return ['Running_A', Math.min(1.5, v / 5)];
    if (v > 0.3) return [this.race.model ? 'Walking_D_Skeletons' : 'Walking_A', Math.min(1.6, Math.max(0.6, v / 2))];
    if (this.wave > 0) return ['Cheer', 1];
    switch (this.state) {
      case 'rest': return ['Sit_Floor_Idle', 1];
      case 'watch': return ['Cheer', 0.8];
      case 'work': return ['Interact', 0.7];
      case 'rebuild':
      case 'construct':
      case 'make': return [this.stateT % 5 < 3.5 ? 'Interact' : 'PickUp', 0.9];
      case 'gather': return [this.stateT % 4 < 2.5 ? 'PickUp' : 'Interact', 1];
      case 'eat': return ['Sit_Floor_Idle', 1];
      case 'chat': return [this.stateT % 6 < 3 ? 'Interact' : 'Idle_B', 0.8];
      case 'flee': return ['Running_A', 1.2];
      default: return [this.id % 2 ? 'Idle' : 'Idle_B', 1];
    }
  }

  private runTasks(dt: number): void {
    for (let i = this.tasks.length - 1; i >= 0; i--) {
      if (!this.tasks[i](dt)) this.tasks.splice(i, 1);
    }
  }

  private setState(s: State, activity?: string): void {
    if (this.state === 'gather' && s !== 'gather' && this.node) {
      this.node.claimed = Math.max(0, this.node.claimed - 1);
      this.node = null;
    }
    this.state = s;
    this.stateT = 0;
    if (activity) this.activity = activity;
  }

  /** Walk in a direction without turning (for strafing / backing off). */
  private step(dx: number, dz: number, speed: number, dt: number): void {
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    this.travel(dx / len, dz / len, speed * (this.slow > 0 ? 0.45 : 1) * dt, len, dt);
    this.clampInside(4);
  }

  private clampInside(margin: number): void {
    const r = this.realm;
    const d = r.distToCenter(this.pos);
    const max = r.walkRadius - margin;
    if (d > max) {
      const k = max / d;
      this.pos.x = r.center.x + (this.pos.x - r.center.x) * k;
      this.pos.z = r.center.z + (this.pos.z - r.center.z) * k;
    }
  }

  private avoidObstacles(): void {
    this.realm.obstacles.pushOut(this.pos, this.radius);
  }

  private go(target: THREE.Vector3, speed: number, dt: number): number {
    // Walkers set off and pull up gradually; running for your life is another matter.
    let k = 1;
    if (this.state !== 'flee' && this.state !== 'shelter' && this.state !== 'retreat') {
      this.gait = this.speedNow < 0.15 && this.gait > 0.5 ? 0 : Math.min(1, this.gait + dt * 2.2);
      const left = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
      k = Math.min(0.35 + this.gait * 0.65, Math.max(0.5, left / 1.4));
    }
    return this.moveToward(target, speed * this.speedBoost * k, dt, 7);
  }

  private pointNear(c: THREE.Vector3, rMin: number, rMax: number): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2;
    const rr = rMin + Math.random() * (rMax - rMin);
    const p = new THREE.Vector3(c.x + Math.cos(a) * rr, 0, c.z + Math.sin(a) * rr);
    if (!this.realm.contains(p.x, p.z, 6)) p.lerp(this.realm.center, 0.3);
    p.y = this.realm.height(p.x, p.z);
    return p;
  }

  private nearestHollow(ctx: Ctx, r: number): Actor | null {
    let best: Actor | null = null;
    let bd = r * r;
    for (const a of ctx.sim.actors) {
      if (a.team !== 'hollow' || !a.alive || a.hidden || a.realm !== this.realm) continue;
      const d = a.pos.distanceToSquared(this.pos);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }

  // -------------------------------------------------------- wielder AI

  private thinkWielder(ctx: Ctx, dt: number): void {
    const sim = ctx.sim;
    // Threat check a few times per second.
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.3 + Math.random() * 0.2;
      if (this.state !== 'fight' && this.state !== 'gate') {
        // Falling back: only turn on something that has caught up.
        const foe = this.nearestHollow(ctx, this.state === 'retreat' ? 6 : this.kind === 'mentor' ? 70 : 60);
        if (foe) {
          if (this.duelWith) sim.endDuel(this, this.duelWith as Person, null);
          this.target = foe;
          this.setState('fight');
        } else if (this.band && this.hunger >= 1 && !this.duelWith) {
          // Starving on campaign: drop out of the warband and find food.
          sim.society.leave(this, 'Too hungry to fight on');
        } else if (this.hunger > 0.88 && !this.band && !this.duelWith && WIELDER_HUNGER_BREAKS.has(this.state)) {
          // Too hungry to keep training: go and eat.
          const soc = sim.society;
          const here = soc.tribeOf(this.realm);
          const home = soc.tribeOf(this.home);
          if (here.store.food >= 1 && (here === home || home.relation(here) > -0.3 || this.hunger >= 1)) {
            this.releasePartner();
            this.beginEat(here);
          }
        }
      }
    }
    switch (this.state) {
      case 'fight': {
        const t = this.target;
        if (!t || !t.alive || t.hidden || t.realm !== this.realm || t.pos.distanceTo(this.pos) > 95) {
          this.target = this.nearestHollow(ctx, 70);
          if (!this.target) {
            this.setState('idle', 'Catching breath');
            this.stateT = -1.5;
          }
          return;
        }
        // Badly hurt: fall back toward a tower, the stockpile or the shrine to recover, then return.
        if (this.kind === 'wielder' && this.hp < this.maxHp * 0.22 && ctx.sim.time > this.retreatAt) {
          this.retreatAt = ctx.sim.time + 50;
          this.goal.copy(this.safePlace(ctx, t));
          ctx.sim.society.stats.retreats++;
          this.setState('retreat', 'Falling back to recover');
          return;
        }
        this.activity = `Fighting a ${t.name}`;
        this.combat(ctx, dt, t, false);
        return;
      }
      case 'retreat': {
        const far = this.go(this.goal, 5.2 * this.raceSpeed, dt) > 1.5;
        this.activity = far ? 'Falling back to recover' : 'Recovering';
        if ((!far && this.hp > this.maxHp * 0.65) || this.stateT > 28) this.setState('idle', 'Back on their feet');
        return;
      }
      case 'march': {
        const order = this.band?.orderFor(this);
        if (!order || order.realm !== this.realm) {
          this.setState('idle');
          this.stateT = 5;
          return;
        }
        this.goal.copy(order.pos);
        this.activity = order.why;
        if (this.go(this.goal, this.walkSpeed * 1.35, dt) < 1.2) {
          this.faceToward(this.band!.objective, dt, 4);
          if (this.stateT > 6) this.setState('idle');
        } else if (this.stateT > 60) this.setState('idle');
        return;
      }
      case 'eat':
        this.doEat(ctx, dt);
        return;
      case 'make':
        this.doMake(ctx, dt);
        return;
      case 'spar': {
        const p = this.duelWith as Person | null;
        if (!p || !p.alive || p.duelWith !== this || p.realm !== this.realm) {
          if (this.duelWith) sim.endDuel(this, this.duelWith as Person, null);
          this.setState('idle');
          return;
        }
        this.activity = this.raidDuel ? `Fighting ${p.name} for ${this.realm.def.name}` : `Sparring with ${p.name}`;
        this.combat(ctx, dt, p, true);
        return;
      }
      case 'wander':
        this.activity = this.kind === 'mentor' ? 'Walking the shrine grounds' : 'Wandering';
        if (this.go(this.goal, this.walkSpeed, dt) < 1 || this.stateT > 30) this.setState('idle');
        return;
      case 'train': {
        const spot = this.realm.training;
        if (this.go(this.goal, this.walkSpeed * 1.4, dt) > 0.8 && this.stateT < 15) {
          this.activity = 'Heading to the training grounds';
          return;
        }
        this.activity = 'Training';
        this.summon(ctx);
        this.faceToward(spot, dt, 6);
        if (this.gcd <= 0 && this.discipline) {
          this.gcd = 1.1 + Math.random() * 1.2;
          const aim = spot.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 1 + Math.random() * 2, (Math.random() - 0.5) * 4));
          const idx = Math.random() < 0.18 && this.discipline.id !== 'engineer' && this.discipline.id !== 'void' ? 2 : 0;
          const ab = this.discipline.abilities[idx];
          if (this.cd[idx] <= 0 && this.energy > ab.cost + 20 && ab.cast(ctx, this, null, aim)) {
            this.energy -= ab.cost;
            this.cd[idx] = ab.cooldown;
            this.castPose = 1;
          }
        }
        if (this.stateT > 16 + Math.random() * 10) this.setState('idle');
        return;
      }
      case 'meditate': {
        if (this.go(this.goal, this.walkSpeed, dt) > 0.5) {
          this.activity = 'Walking to the shrine';
          this.stateT = Math.min(this.stateT, 0.5);
          return;
        }
        this.activity = this.kind === 'mentor' ? 'Meditating at the shrine' : 'Meditating';
        this.faceToward(this.realm.shrine, dt, 2);
        if (this.camDist < 60 && Math.random() < dt * 3) {
          const a = Math.random() * Math.PI * 2;
          const o = new THREE.Vector3(Math.cos(a) * 1.4, 0.2, Math.sin(a) * 1.4);
          ctx.glow.emit({ pos: this.pos.clone().add(o), count: 1, vel: o.clone().multiplyScalar(-0.6).setY(1), speed: 0, color: this.color, size: 0.25, life: 1.4, intensity: 2.5, drag: 0 });
        }
        if (this.stateT > (this.kind === 'mentor' ? 40 : 14 + Math.random() * 8)) this.setState('idle');
        return;
      }
      case 'gate':
        this.walkToGate(ctx, dt, this.walkSpeed * 1.5);
        return;
      case 'idle':
      default:
        if (this.stateT < 0.8 + Math.random() * 2) return;
        this.decideWielder(ctx);
    }
  }

  private decideWielder(ctx: Ctx): void {
    const r = this.realm;
    if (this.kind === 'mentor') {
      if (this.tryMake(ctx, 0.08)) return;
      const roll = Math.random();
      if (roll < 0.5) {
        this.goal.copy(r.shrine);
        this.setState('meditate');
      } else if (roll < 0.8) {
        this.goal.copy(this.pointNear(r.shrine, 10, 28));
        this.setState('wander');
      } else {
        this.goal.copy(this.pointNear(r.training, 9, 12));
        this.setState('train');
      }
      return;
    }
    // Hungry: eat at home, or wherever friends keep food.
    if (this.hunger > 0.75 && !this.band) {
      const here = ctx.sim.society.tribeOf(r);
      const home = ctx.sim.society.tribeOf(this.home);
      if (here.store.food >= 1 && (here === home || home.relation(here) > -0.3 || this.hunger >= 1)) {
        this.beginEat(here);
        return;
      }
      if (this.hunger > 0.85 && r !== this.home && home.store.food >= 1) {
        this.plan = this.home;
        this.planWhy = 'Going home to eat';
      }
    }
    // A warband's orders come first.
    const order = this.band?.orderFor(this);
    if (order) {
      if (order.realm !== r) {
        this.plan = order.realm;
        this.planWhy = order.why;
        if (this.routeTo(ctx, order.realm)) return;
      } else {
        this.goal.copy(order.pos);
        this.setState('march', order.why);
        return;
      }
    }
    if (this.plan && this.plan !== r) {
      if (this.routeTo(ctx, this.plan)) return;
      this.plan = null;
    }
    this.plan = null;
    if (this.tryMake(ctx, 0.12)) return;
    const roll = Math.random();
    if (roll < 0.15 && ctx.sim.time > this.nextSpar && ctx.sim.activeDuels() < 3) {
      const partner = this.findSparPartner(ctx);
      if (partner) {
        ctx.sim.startDuel(this, partner);
        return;
      }
    }
    if (roll < 0.32) {
      this.goal.copy(this.pointNear(r.training, 9, 13));
      this.setState('train');
    } else if (roll < 0.44) {
      this.goal.copy(this.pointNear(r.shrine, 2.5, r.def.id === 'nexus' ? 12 : 4.5));
      this.setState('meditate');
    } else if (roll < 0.58 && r.gates.length) {
      const g = pick(r.gates);
      this.plan = g.dest;
      this.planWhy = 'Journeying';
      this.routeTo(ctx, g.dest);
    } else {
      this.goal.copy(Math.random() < 0.5 && r.pois.length ? pick(r.pois) : r.randomPoint(12));
      this.setState('wander');
    }
  }

  private findSparPartner(ctx: Ctx): Person | null {
    if (this.hp < this.maxHp * 0.8) return null;
    let first: Person | null = null;
    // Old feuds run deep: a rival people's fighter is challenged first when one is about.
    const grudge = Math.random() < 0.6;
    for (const p of ctx.sim.people) {
      if (p === this || p.kind !== 'wielder' || !p.alive || p.realm !== this.realm || p.transit || p.band) continue;
      if (p.duelWith || p.state === 'fight' || p.state === 'gate' || p.state === 'make' || p.hp < p.maxHp * 0.8 || ctx.sim.time < p.nextSpar) continue;
      if (p.pos.distanceTo(this.pos) > 50) continue;
      if (!grudge || attitude(this.race.id, p.race.id) < 0) return p;
      first ??= p;
    }
    return first;
  }

  beginSpar(other: Person, now: number, raid = false): void {
    this.sparOpening = true;
    this.raidDuel = raid;
    if (!raid) this.nextSpar = now + 50 + Math.random() * 60;
    this.duelWith = other;
    this.target = other;
    this.setState('spar', raid ? `Fighting ${other.name} over the stockpile` : `Sparring with ${other.name}`);
  }

  endSpar(): void {
    this.duelWith = null;
    this.raidDuel = false;
    if (this.state === 'spar') {
      this.setState('idle');
      this.stateT = -2;
    }
  }

  /** Send this wielder to another realm with a reason shown in the HUD. */
  summonTo(ctx: Ctx, dest: Realm, why: string): void {
    if (!this.alive || this.transit || this.realm === dest || this.state === 'fight') return;
    if (this.duelWith) ctx.sim.endDuel(this, this.duelWith as Person, null);
    this.plan = dest;
    this.planWhy = why;
    this.routeTo(ctx, dest);
  }

  private routeTo(ctx: Ctx, dest: Realm): boolean {
    const hop = ctx.sim.nextHop(this.realm, dest);
    const g = hop ? this.realm.gateTo(hop) : undefined;
    if (!g) return false;
    this.gate = g;
    this.setState('gate', `${this.planWhy || 'Travelling'} → ${dest.def.name}`);
    return true;
  }

  private walkToGate(ctx: Ctx, dt: number, speed: number): void {
    const g = this.gate;
    if (!g) {
      this.setState('idle');
      return;
    }
    if (this.go(g.pos, speed, dt) < 2.2 || this.stateT > 60) this.beginTransit(ctx, g);
  }

  // -------------------------------------------------------------- combat

  private combat(ctx: Ctx, dt: number, t: Actor, duel: boolean): void {
    const disc = this.discipline!;
    this.summon(ctx);
    const dx = t.pos.x - this.pos.x;
    const dz = t.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    // Spars are fought up close: ranged fighters step in to at most SPAR_RANGE and nobody
    // backs away, so melee disciplines are not simply kited around the ring.
    const melee = disc.prefRange < 6;
    // Opening of a spar: both fighters approach to a fair distance before anyone attacks,
    // so a ranged fighter gets no free volleys while a melee fighter crosses the ground.
    if (duel && this.sparOpening) {
      if (d > 8 && this.stateT < 10) {
        this.step(dx, dz, 4.5 * this.speedBoost * this.raceSpeed, dt);
        this.faceToward(t.pos, dt, 10);
        return;
      }
      this.sparOpening = false;
    }
    const pref = duel ? Math.min(disc.prefRange, SPAR_RANGE) : disc.prefRange * (this.kind === 'mentor' ? 1.1 : 1);
    const run = (duel ? (melee ? 5.4 : 4.5) : 5.6) * this.speedBoost * this.raceSpeed;
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafeT = 1.2 + Math.random() * 2.5;
      this.strafe = Math.random() < 0.5 ? -1 : 1;
    }
    // Melee fighters must close to within their basic attack's reach; ranged ones have slack.
    const slack = melee ? 0.4 : duel ? 1.5 : 3;
    // The hand-written movement rule; the learned brain sees it and may follow or overrule it.
    const ruleMove: Move = d > pref + slack ? 0 : !duel && d < pref * 0.55 && pref > 6 ? 2 : 1;
    const live = this.think(ctx, dt, t, d, duel, ruleMove);
    let move: Move = live ? moveOf(this.brainOut) : ruleMove;
    if (duel && move === 2) move = 1; // nobody backs away in a spar
    if (move === 0 && d < 1.2) move = 1; // already on top of the target
    if (move === 0) this.step(dx, dz, run, dt);
    else if (move === 2) this.step(-dx, -dz, run * 0.8, dt);
    else this.step(-dz * this.strafe, dx * this.strafe, run * 0.45, dt);
    this.faceToward(t.pos, dt, 10);
    if (this.gcd > 0) return;
    this.gcd = 0.15;
    const crowd = live ? 0 : ctx.sim.hostilesNear(this, t.center, 9).length;
    const near = live ? 0 : ctx.sim.hostilesNear(this, this.center, 9).length;
    for (let i = 3; i >= 0; i--) {
      if (duel && i === 3) continue;
      const ab = disc.abilities[i];
      if (this.cd[i] > 0 || this.energy < ab.cost || d > ab.range) continue;
      if (ab.allow && !ab.allow(this)) continue;
      if (live ? this.brainOut[i] <= 0 : !this.wants(disc.id, i, t, d, crowd, near)) continue;
      if (i > 0 && Math.random() < 0.35) continue;
      if (!ab.cast(ctx, this, t, t.center.clone())) continue;
      this.energy -= ab.cost;
      this.cd[i] = ab.cooldown * (duel ? 1.4 : 1);
      this.castPose = 1;
      this.gcd = 0.45 + Math.random() * 0.4;
      ctx.sim.ping(this.center, i === 3 ? 10 : i > 0 ? 2.5 : 1, this);
      ctx.sim.stats.casts[disc.id] = (ctx.sim.stats.casts[disc.id] ?? 0) + 1;
      if (i === 3) {
        ctx.sim.stats.ultimates[disc.id] = (ctx.sim.stats.ultimates[disc.id] ?? 0) + 1;
        ctx.sim.event('ultimate', `${this.name} unleashed ${ab.name}`, this.css, this.realm);
        if (this.camDist < 90) ctx.shake = Math.max(ctx.shake, 0.25);
      }
      return;
    }
  }

  /**
   * Feed the learned brain what this fighter sees (every BRAIN_TICK) and report whether a
   * recent decision is available in brainOut. Without one the hand-written rules decide.
   */
  private think(ctx: Ctx, dt: number, t: Actor, d: number, duel: boolean, ruleMove: Move): boolean {
    const brains = ctx.sim.brains;
    if (this.brainSlot < 0 || !brains.ready) return false;
    const now = ctx.sim.time;
    this.brainT -= dt;
    if (this.brainT <= 0) {
      this.brainT = BRAIN_TICK;
      if (this.askedPass >= 0 && brains.passes > this.askedPass) this.answeredAt = this.askedAt;
      this.features(ctx, t, d, duel, ruleMove);
      brains.request(this.brainSlot, this.brainIn, this.brainOut);
      this.askedPass = brains.passes;
      this.askedAt = now;
    }
    const at = brains.passes > this.askedPass ? this.askedAt : this.answeredAt;
    return at >= 0 && now - at < 0.6;
  }

  private features(ctx: Ctx, t: Actor, d: number, duel: boolean, ruleMove: Move): void {
    const x = this.brainIn;
    const disc = this.discipline!;
    const pm = (b: boolean) => (b ? 1 : -1);
    const crowd = ctx.sim.hostilesNear(this, t.center, 9).length;
    const near = ctx.sim.hostilesNear(this, this.center, 9).length;
    const hpK = this.hp / this.maxHp;
    const tHpK = t.hp / Math.max(1, t.maxHp);
    x[IN.bias] = 1;
    x[IN.dist] = Math.min(2, d / 20);
    x[IN.hp] = hpK * 2 - 1;
    x[IN.targetHp] = tHpK * 2 - 1;
    x[IN.energy] = (this.energy / this.maxEnergy) * 2 - 1;
    for (let i = 0; i < 4; i++) {
      const ab = disc.abilities[i];
      const usable = !(duel && i === 3) && (!ab.allow || ab.allow(this));
      x[IN.ready + i] = pm(usable && this.cd[i] <= 0 && this.energy >= ab.cost && d <= ab.range);
      x[IN.rule + i] = pm(usable && this.wants(disc.id, i, t, d, crowd, near));
    }
    for (let k = 0; k < 3; k++) x[IN.ruleMove + k] = pm(ruleMove === k);
    x[IN.duel] = pm(duel);
    x[IN.targetHollow] = pm(t.team === 'hollow');
    x[IN.targetBig] = pm(t.maxHp >= 250);
    x[IN.crowd] = Math.min(2, crowd / 3);
    x[IN.near] = Math.min(2, near / 3);
    x[IN.impaired] = pm(this.stun > 0 || this.slow > 0 || this.held);
    x[IN.targetImpaired] = pm(t.stun > 0 || t.slow > 0 || t.held || t.airborne);
    x[IN.defence] = pm(this.shield > 0 || this.invuln > 0 || this.armor > 0);
    const tp = t instanceof Person ? t.discipline : null;
    x[IN.targetMelee] = tp ? pm(tp.prefRange < 6) : 0;
    x[IN.hpLead] = hpK - tHpK;
  }

  private wants(disc: string, i: number, t: Actor, d: number, crowd: number, near: number): boolean {
    const hpK = this.hp / this.maxHp;
    const ab = this.discipline?.abilities[i];
    if (ab?.want) return ab.want(this, t, d, crowd, near);
    if (i === 3) {
      if (disc === 'void') return near >= 2 || (t.maxHp >= 250 && d < 10);
      if (disc === 'arcane') return near >= 3 || (t.maxHp >= 250 && d < 12);
      return crowd >= 3 || t.maxHp >= 250;
    }
    switch (`${disc}.${i}`) {
      case 'psychic.2': return d < 8 || near >= 2;
      case 'psychic.1': return t.height <= 3.5 || Math.random() < 0.3;
      case 'arcane.1': return d > 13 || (d < 4 && hpK < 0.5);
      case 'arcane.2': return hpK < 0.7 && this.shield <= 0;
      case 'engineer.1': return crowd >= 2 || Math.random() < 0.4;
      case 'engineer.2': return crowd >= 2 || t.maxHp >= 150;
      case 'void.1': return d > 5 && d < 16;
      case 'void.2': return crowd >= 2 || d > 6;
      default: return true;
    }
  }

  // -------------------------------------------------------- citizen AI

  private thinkCitizen(ctx: Ctx, dt: number): void {
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.35 + Math.random() * 0.25;
      const threat = this.nearestHollow(ctx, this.hidden ? 30 : 20);
      if (this.hidden) {
        // Indoors: stay in while anything prowls outside.
        if (threat) {
          this.state = 'shelter';
          this.insideT = Math.max(this.insideT, 5);
        } else if (this.hunger > 0.9 && this.state === 'home') this.goOutside();
      } else if (threat && this.state !== 'gate' && this.state !== 'shelter') {
        this.releasePartner();
        // Run indoors if a door is near and not past the Hollow; otherwise just run.
        const h = this.nearestHome(40);
        if (h && h.door.distanceTo(threat.pos) > 8 && h.door.distanceTo(threat.pos) > h.door.distanceTo(this.pos) * 0.8) {
          this.homeRef = h;
          this.setState('shelter', 'Running for cover');
        } else if (this.state !== 'flee') this.setState('flee');
        this.target = threat;
      } else if (this.hunger > 0.85 && !threat && HUNGER_BREAKS.has(this.state)) {
        // (Goods on their back stay there: they carry on hauling once fed.)
        // Too hungry to keep at it: put down the work (or get up from bed) and go eat.
        const soc = ctx.sim.society;
        const here = soc.tribeOf(this.realm);
        const home = soc.tribeOf(this.home);
        if (here.store.food >= 1 && (here === home || home.relation(here) > -0.3 || this.hunger >= 1)) {
          if (this.hidden) this.goOutside();
          this.releasePartner();
          this.beginEat(here);
        } else if (this.realm !== this.home && home.store.food >= 1 && this.state !== 'home') {
          this.planWhy = 'Going home to eat';
          this.routeTo(ctx, this.home);
        }
      }
    }
    switch (this.state) {
      case 'home':
      case 'shelter': {
        const h = this.homeRef;
        const shelter = this.state === 'shelter';
        if (!h) {
          this.setState('idle');
          return;
        }
        // The house came down: whoever was inside scrambles out of the rubble.
        if (h.ruined) {
          if (this.hidden) this.goOutside();
          this.setState(shelter ? 'flee' : 'idle', 'Their house is in ruins');
          return;
        }
        if (!this.hidden) {
          this.activity = shelter ? 'Running for cover' : this.realm === this.home ? 'Heading home' : 'Calling on a friend';
          if (this.go(h.door, shelter ? 5.8 * this.raceSpeed : this.walkSpeed, dt) < 1.1) {
            this.goInside(shelter ? 6 : ctx.sim.day.isNight ? 45 + Math.random() * 70 : 12 + Math.random() * 25);
          } else if (this.stateT > (shelter ? 20 : 60)) {
            this.setState(shelter ? 'flee' : 'idle');
          }
          return;
        }
        const night = ctx.sim.day.isNight;
        this.activity = shelter ? 'Sheltering indoors' : this.realm !== this.home ? 'Visiting' : night ? 'Asleep at home' : 'At home';
        this.insideT -= dt;
        if (this.insideT <= 0 || this.stateT > (night ? 240 : 150)) this.goOutside();
        return;
      }
      case 'shop': {
        const s = this.spot;
        if (!s) {
          this.setState('idle');
          return;
        }
        this.activity =
          s.doing ? s.doing : s.kind === 'stall' ? 'Browsing the market' : s.kind === 'bench' ? 'Resting on a bench' : s.kind === 'well' ? 'Drawing water at the well' : 'Taking in the view';
        if (this.go(this.goal, this.walkSpeed, dt) < 0.4) {
          this.faceToward(s.look, dt, 4);
          if (s.kind === 'stall' && Math.random() < dt * 0.25) this.wave = 0.8;
        }
        if (this.stateT > this.dwell) this.setState('idle');
        return;
      }
      case 'work': {
        const s = this.job;
        if (!s || this.realm !== this.home) {
          this.setState('idle');
          return;
        }
        const guard = s.kind === 'post';
        this.activity = guard ? 'Standing guard at the gate' : 'Selling wares at the market';
        if (this.go(s.pos, this.walkSpeed * 1.2, dt) < 0.4) {
          this.faceToward(s.look, dt, 4);
          // Merchants call out to passers-by.
          if (!guard && Math.random() < dt * 0.35) this.wave = 1;
        }
        if (this.stateT > this.dwell) this.setState('idle');
        return;
      }
      case 'flee': {
        const t = this.target;
        if (!t || !t.alive || t.realm !== this.realm || t.pos.distanceTo(this.pos) > 34) {
          this.setState('idle', 'Catching breath');
          return;
        }
        this.activity = `Fleeing a ${t.name}`;
        _a.copy(this.pos).sub(t.pos).setY(0).normalize();
        const edge = this.realm.distToCenter(this.pos) / this.realm.walkRadius;
        if (edge > 0.7) {
          _b.copy(this.realm.center).sub(this.pos).setY(0).normalize();
          _a.lerp(_b, (edge - 0.7) * 3).normalize();
        }
        this.goal.copy(this.pos).addScaledVector(_a, 5);
        this.go(this.goal, 5.8 * this.raceSpeed, dt);
        return;
      }
      case 'rebuild': {
        const b = this.site;
        if (!b || b.state === 'standing' || this.stateT > this.dwell) {
          this.site = null;
          this.setState('idle', b && b.state === 'standing' ? 'Admiring the rebuilt house' : 'Resting from the rebuilding');
          return;
        }
        if (this.go(this.goal, this.walkSpeed * 1.15, dt) > 0.7) {
          this.activity = 'Going to help rebuild a house';
          if (this.stateT > 45) this.setState('idle');
          return;
        }
        if (b.state !== 'ruin') return;
        this.faceToward(b.pos, dt, 4);
        this.activity = `Rebuilding a house · ${Math.floor(b.progress * 100)}%`;
        // Timber and stone from the stockpile make the work go faster.
        this.realm.structures.work(b, dt * ctx.sim.society.buildBoost(this.realm, dt), ctx.sim.time);
        // Procedural bodies swing an arm at the work (model bodies play their own clips).
        if (this.lite && Math.random() < dt * 0.8) this.wave = 0.6;
        // A little dust from the work, only where someone might see it.
        if (this.camDist < 70 && Math.random() < dt * 1.2) {
          ctx.smoke.emit({ pos: this.goal.clone().lerp(b.pos, 0.4).setY(b.pos.y + 0.3), count: 2, speed: 0.8, spread: 0.6, color: 0x8a7e70, size: 0.6, sizeEnd: 1.6, life: 1.2, drag: 2 });
        }
        return;
      }
      case 'gather': {
        const n = this.node;
        if (!n || n.amount < 1) {
          this.setState('idle', 'Nothing left to gather');
          return;
        }
        const verb = n.kind === 'wood' ? 'Felling a tree' : n.kind === 'stone' ? 'Quarrying stone' : n.kind === 'food' ? 'Picking fruit' : 'Harvesting aether';
        if (this.go(this.goal, this.walkSpeed * 1.1, dt) > 0.6) {
          this.activity = `Going to gather ${n.kind}`;
          if (this.stateT > 70) this.setState('idle');
          return;
        }
        // dwell counts down the work once there.
        this.dwell -= dt;
        this.faceToward(n.pos, dt, 4);
        this.activity = verb;
        if (this.lite && Math.random() < dt * 1.2) this.wave = 0.5;
        if (this.camDist < 60 && Math.random() < dt * 2) {
          const at = this.pos.clone().lerp(n.pos, 0.6).setY(n.pos.y + (n.kind === 'wood' ? 1.2 : 0.5));
          if (n.kind === 'aether') ctx.glow.emit({ pos: at, count: 2, speed: 1.2, color: n.realm.def.color, size: 0.25, life: 0.6, intensity: 2.5, sprite: 'star' });
          else ctx.smoke.emit({ pos: at, count: 1, speed: 1, spread: 0.3, color: n.kind === 'wood' ? 0x8a6a42 : n.kind === 'stone' ? 0x8a8a90 : 0x6a8a4a, size: 0.35, sizeEnd: 0.8, life: 0.8, gravity: 3, drag: 1 });
        }
        if (this.dwell <= 0) {
          const got = n.take(2 + Math.floor(Math.random() * 2) + (this.title === 'Builder' || this.title === 'Gardener' ? 1 : 0));
          n.claimed = Math.max(0, n.claimed - 1);
          this.node = null;
          if (got > 0) {
            ctx.sim.society.stats.gathered[n.kind] += got;
            this.setCarry(ctx, { kind: n.kind, amount: got, to: ctx.sim.society.tribeOf(this.home) });
            this.setState('haul');
          } else this.setState('idle');
        }
        return;
      }
      case 'haul': {
        const c = this.carry;
        if (!c) {
          this.setState('idle');
          return;
        }
        if (c.to.realm !== this.realm) {
          this.planWhy = c.to.realm === this.home ? 'Carrying goods home' : `Caravan to the ${c.to.name}`;
          if (!this.routeTo(ctx, c.to.realm)) this.setCarry(ctx, null);
          return;
        }
        this.activity = c.to.realm === this.home ? `Hauling ${c.amount} ${c.kind} to the stockpile` : `Bringing ${c.amount} ${c.kind} to trade`;
        if (this.go(this.goal, this.walkSpeed * 1.05, dt) < 0.8 || this.stateT > 90) {
          if (c.to.realm === this.home) {
            c.to.add(c.kind, c.amount);
            this.setCarry(ctx, null);
            this.setState('idle', `Stored ${c.amount} ${c.kind}`);
          } else {
            ctx.sim.society.trade(this, c.to);
            this.setCarry(ctx, this.carry);
            this.setState('idle', 'Traded');
          }
          this.stateT = -1;
        }
        return;
      }
      case 'eat':
        this.doEat(ctx, dt);
        return;
      case 'make':
        this.doMake(ctx, dt);
        return;
      case 'construct': {
        const t = this.tower;
        if (!t || t.built || this.stateT > this.dwell) {
          this.tower = null;
          this.setState('idle', t?.built ? 'Admiring the new watchtower' : 'Resting from the building');
          return;
        }
        if (this.go(this.goal, this.walkSpeed * 1.15, dt) > 0.7) {
          this.activity = 'Going to help build a watchtower';
          return;
        }
        this.faceToward(t.pos, dt, 4);
        this.activity = `Building a watchtower · ${Math.floor(t.progress * 100)}%`;
        ctx.sim.society.workTower(t, dt);
        if (this.lite && Math.random() < dt * 0.8) this.wave = 0.6;
        return;
      }
      case 'wander':
        this.activity = this.race.nocturnal && ctx.sim.day.isNight ? 'Roaming the night' : 'Strolling';
        if (this.go(this.goal, this.walkSpeed, dt) < 0.8 || this.stateT > 40) this.setState('idle');
        return;
      case 'rest':
        if (this.go(this.goal, this.walkSpeed, dt) > 0.6 && this.stateT < 30) {
          this.activity = 'Looking for shade';
          return;
        }
        this.activity = 'Dormant until dusk';
        if (this.stateT > this.dwell || ctx.sim.day.isNight) this.setState('idle');
        return;
      case 'chat': {
        const p = this.partner;
        if (!p || !p.alive || p.partner !== this || p.state !== 'chat') {
          this.partner = null;
          this.setState('idle');
          return;
        }
        this.activity = `Chatting with ${p.name.split(' ')[0]}`;
        if (this.go(this.goal, this.walkSpeed, dt) < 0.3) {
          this.faceToward(p.pos, dt, 5);
          if (Math.random() < dt * 0.4) this.wave = 1.2;
        }
        if (this.stateT > 9 + (this.id % 7)) this.releasePartner();
        return;
      }
      case 'watch': {
        const w = this.target as Person | null;
        if (!w || !w.alive || !w.duelWith || this.stateT > 25) {
          this.setState('idle');
          return;
        }
        this.activity = `Watching ${w.name.split(' ')[0]}'s duel`;
        if (this.go(this.goal, this.walkSpeed * 1.3, dt) < 0.5) {
          this.faceToward(w.pos, dt, 4);
          if (Math.random() < dt * 0.3) this.wave = 0.8;
        }
        return;
      }
      case 'gate':
        this.walkToGate(ctx, dt, this.walkSpeed * 1.2);
        return;
      case 'idle':
      default:
        if (this.stateT < 1.5 + (this.id % 5)) {
          if (this.stateT > 1) this.activity = 'Idling';
          return;
        }
        this.decideCitizen(ctx);
    }
  }

  // ------------------------------------------------------------ survival

  /** Take what they carry toward its destination's stockpile. */
  private beginHaul(): void {
    const c = this.carry;
    if (!c) return;
    const s = c.to.stockpile;
    const a = (this.id * 1.7) % (Math.PI * 2);
    this.goal.set(s.x + Math.cos(a) * 3.2, 0, s.z + Math.sin(a) * 3.2);
    this.goal.y = c.to.realm.height(this.goal.x, this.goal.z);
    this.setState('haul');
  }

  private beginEat(t: Tribe): void {
    this.eatAt = t;
    const s = t.stockpile;
    const a = (this.id * 2.3) % (Math.PI * 2);
    this.goal.set(s.x + Math.cos(a) * 3.6, 0, s.z + Math.sin(a) * 3.6);
    this.goal.y = t.realm.height(this.goal.x, this.goal.z);
    this.dwell = 0;
    this.setState('eat', `Going to eat at the ${t.name}' stockpile`);
  }

  /** Walk to the stockpile, take a meal, sit a moment. */
  private doEat(ctx: Ctx, dt: number): void {
    const t = this.eatAt;
    if (!t || t.realm !== this.realm) {
      this.setState('idle');
      return;
    }
    if (this.dwell <= 0) {
      if (this.go(this.goal, this.walkSpeed * (this.hunger > 0.9 ? 1.3 : 1), dt) > 0.8 && this.stateT < 60) {
        this.activity = this.hunger >= 1 ? 'Starving · looking for food' : `Going to eat at the ${t.name}' stockpile`;
        return;
      }
      if (t.take('food', 1) < 1) {
        this.setState('idle', 'The stores are empty');
        return;
      }
      ctx.sim.society.stats.eaten++;
      this.hunger = Math.max(0, this.hunger - 0.9);
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.15);
      this.dwell = 4 + Math.random() * 4;
    }
    this.activity = 'Eating';
    this.faceToward(t.stockpile, dt, 3);
    this.dwell -= dt;
    if (this.dwell <= 0) this.setState('idle', 'Fed');
  }

  /** Take up what they are making, or think of something to make. */
  private tryMake(ctx: Ctx, chance: number): boolean {
    const works = ctx.sim.society.works;
    if (this.hunger > 0.75 || (this.kind === 'citizen' && ctx.sim.day.isNight && !this.race.nocturnal)) return false;
    if (!this.making) {
      if (this.realm !== this.home || Math.random() > chance) return false;
      this.making = works.propose(this);
      if (!this.making) return false;
    }
    const m = this.making;
    if (m.work && !m.work.open) {
      this.making = null;
      return false;
    }
    if (this.realm !== this.home) {
      this.planWhy = 'Going back to their work';
      return this.routeTo(ctx, this.home);
    }
    if (m.paid) this.standBy(m.work?.pos ?? m.pos, RECIPES[m.kind].r + 1);
    else this.standBy(ctx.sim.society.tribeOf(this.home).stockpile, 3.4);
    this.dwell = 45 + Math.random() * 45;
    this.setState('make');
    return true;
  }

  /** Aim for a place beside something, a different side for each person. */
  private standBy(c: THREE.Vector3, d: number): void {
    const a = (this.id * 2.399) % (Math.PI * 2);
    this.goal.set(c.x + Math.cos(a) * d, 0, c.z + Math.sin(a) * d);
    this.goal.y = this.realm.height(this.goal.x, this.goal.z);
  }

  /** Fetch the materials, carry them to the spot, and build. */
  private doMake(ctx: Ctx, dt: number): void {
    const m = this.making;
    const works = ctx.sim.society.works;
    if (!m || this.realm !== this.home) {
      this.setState('idle');
      return;
    }
    const what = RECIPES[m.kind].what;
    const drop = (why: string) => {
      works.refund(this, m);
      this.making = null;
      this.setCarry(ctx, null);
      this.setState('idle', why);
    };
    const left = this.go(this.goal, this.walkSpeed * 1.1, dt);
    // Close enough, or something is in the way of the exact spot.
    const there = left < 0.8 || (left < 5 && this.stateT > 30);
    if (!there) {
      this.activity = !m.paid ? `Fetching materials for ${what}` : m.work ? `Going to work on ${m.work.name}` : `Carrying materials for ${what}`;
      if (this.stateT > 110) drop('Gave up on the idea');
      return;
    }
    if (!m.paid) {
      if (!works.pay(this, m)) {
        drop('Not enough materials');
        return;
      }
      const [kind, amount] = (Object.entries(m.cost) as [Res, number][]).sort((a, b) => b[1] - a[1])[0];
      this.setCarry(ctx, { kind, amount, to: ctx.sim.society.tribeOf(this.home) });
      this.standBy(m.pos, RECIPES[m.kind].r + 1);
      this.stateT = 0;
      return;
    }
    if (!m.work) {
      if (!works.begin(this, m)) {
        drop('Found no room for it');
        return;
      }
      this.setCarry(ctx, null);
      this.stateT = 0;
    }
    const w = m.work!;
    this.faceToward(w.pos, dt, 4);
    this.activity = `${m.helper ? 'Helping with' : w.level ? 'Improving' : 'Making'} ${w.name} · ${Math.floor(w.progress * 100)}%`;
    if (Math.random() < dt * 0.8) {
      if (this.rig) this.swing = 0.7;
      else this.wave = 0.6;
    }
    if (this.camDist < 60 && Math.random() < dt * 1.5) {
      const at = this.goal.clone().lerp(w.pos, 0.5).setY(w.pos.y + 0.4 + w.progress);
      if (m.kind === 'font' || m.kind === 'ward') ctx.glow.emit({ pos: at, count: 2, speed: 1, color: this.home.def.color, size: 0.22, life: 0.6, intensity: 2.5, sprite: 'star' });
      else ctx.smoke.emit({ pos: at, count: 1, speed: 0.8, spread: 0.4, color: 0x9a8e80, size: 0.4, sizeEnd: 1.1, life: 0.9, drag: 2 });
    }
    if (works.labour(w, dt)) {
      this.making = null;
      this.setState('idle', `Finished ${w.name}`);
      this.wave = 1.5;
      this.stateT = -2;
    } else if (this.stateT > this.dwell) this.setState('idle', 'Resting from the work');
  }

  /** Put a load on their back (or take it off). */
  private setCarry(ctx: Ctx, c: Carry | null): void {
    this.carry = c;
    if (this.carryMesh) {
      this.group.remove(this.carryMesh);
      this.carryMesh = null;
    }
    if (!c) return;
    const m = new THREE.Mesh(carryGeo, carryMat(c.kind));
    m.position.set(0, (this.height * 0.68) / Math.max(0.5, this.baseScale), -0.3);
    m.scale.setScalar(Math.min(1.4, 0.7 + c.amount * 0.12));
    m.castShadow = true;
    this.group.add(m);
    this.carryMesh = m;
    void ctx;
  }

  /** Somewhere to recover: a finished tower, the stockpile or the shrine, whichever is away from the foe. */
  private safePlace(ctx: Ctx, foe: Actor): THREE.Vector3 {
    const tribe = ctx.sim.society.tribeOf(this.realm);
    const options = [this.realm.shrine, tribe.stockpile, ...tribe.towers.filter((t) => t.built).map((t) => t.pos)];
    let best = this.realm.shrine;
    let bs = -Infinity;
    for (const o of options) {
      const s = o.distanceTo(foe.pos) - o.distanceTo(this.pos) * 0.6;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    return this.pointNear(best, 2, 5);
  }

  private releasePartner(): void {
    const p = this.partner;
    this.partner = null;
    if (p && p.partner === this) {
      p.partner = null;
      if (p.state === 'chat') p.setState('idle');
    }
    if (this.state === 'chat') this.setState('idle');
  }

  /** The nearest building door within `range`, if any. */
  private nearestHome(range: number): Home | null {
    let best: Home | null = null;
    let bd = range * range;
    for (const h of this.realm.homes) {
      if (h.ruined) continue;
      const d = h.door.distanceToSquared(this.pos);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }

  private goInside(seconds: number): void {
    this.releasePartner();
    this.insideT = seconds;
    this.hidden = true;
    this.group.visible = false;
  }

  private goOutside(): void {
    this.hidden = false;
    this.group.visible = true;
    if (this.homeRef) this.teleport(this.homeRef.door);
    this.setState('idle', 'Stepped outside');
    this.stateT = -1;
  }

  /** Assign a job at a spot of the home realm (merchant at a stall, guard at a gate). */
  setJob(spot: Spot): void {
    this.job = spot;
    spot.worker = this;
    this.title = spot.kind === 'post' ? 'Gate Guard' : 'Merchant';
    this.dress();
    this.bio = this.describe(`${this.title.toLowerCase()} of ${this.home.def.name}.`, pick(CIT_TRAITS));
  }

  /** Maybe go and help raise a ruin on this realm. */
  private tryRebuild(ctx: Ctx, myHome: Home | null): boolean {
    const ruins = this.realm.structures.list;
    let best: Building | null = null;
    let bestScore = 0;
    for (const b of ruins) {
      if (b.state !== 'ruin') continue;
      const d = b.pos.distanceTo(this.pos);
      if (d > 140) continue;
      const mine = b.home !== null && b.home === myHome;
      const active = ctx.sim.time - b.workedAt < 8;
      const builder = this.title === 'Builder' || this.title === 'Tinkerer';
      const chance = mine ? 0.65 : builder ? 0.6 : active ? 0.3 : 0.12;
      const score = chance * (1 - d / 180);
      if (score > bestScore) {
        bestScore = score;
        best = b;
      }
    }
    if (!best || Math.random() > bestScore) return false;
    this.site = best;
    const a = (this.id * 2.399) % (Math.PI * 2);
    this.goal.set(best.pos.x + Math.cos(a) * (best.r + 1.6), 0, best.pos.z + Math.sin(a) * (best.r + 1.6));
    this.goal.y = this.realm.height(this.goal.x, this.goal.z);
    this.dwell = 50 + Math.random() * 70;
    this.setState('rebuild', 'Going to help rebuild a house');
    return true;
  }

  private decideCitizen(ctx: Ctx): void {
    const r = this.realm;
    // After dark the market closes and most people turn in; the gate guards keep watch.
    const night = ctx.sim.day.isNight;
    const nocturnal = this.race.nocturnal;
    // Something they set out to make comes before new errands (but not before food or sleep).
    if (this.making && this.tryMake(ctx, 1)) return;
    // Goods on their back go where they were going first.
    if (this.carry && !this.making) {
      this.beginHaul();
      return;
    }
    // Survival and the tribe's needs: eat, gather, build, trade, or go where there's food.
    const task = this.job && r === this.home && this.hunger < 0.6 ? null : ctx.sim.society.citizenTask(this);
    if (task) {
      switch (task.kind) {
        case 'eat':
          this.beginEat(task.tribe);
          return;
        case 'migrate':
          this.planWhy = `Looking for food in ${task.tribe.realm.def.name}`;
          if (this.routeTo(ctx, task.tribe.realm)) return;
          break;
        case 'gather': {
          const n = task.node;
          n.claimed++;
          this.node = n;
          const a = Math.atan2(this.pos.z - n.pos.z, this.pos.x - n.pos.x) + (Math.random() - 0.5);
          const reach = n.kind === 'stone' ? 2.1 * n.size : n.kind === 'wood' ? 1.4 : 1.5;
          this.goal.set(n.pos.x + Math.cos(a) * reach, 0, n.pos.z + Math.sin(a) * reach);
          this.goal.y = r.height(this.goal.x, this.goal.z);
          this.dwell = 7 + Math.random() * 4;
          this.setState('gather', `Going to gather ${n.kind}`);
          this.node = n;
          return;
        }
        case 'build': {
          const t = task.tower;
          this.tower = t;
          const a = (this.id * 2.399) % (Math.PI * 2);
          this.goal.set(t.pos.x + Math.cos(a) * 3.4, 0, t.pos.z + Math.sin(a) * 3.4);
          this.goal.y = r.height(this.goal.x, this.goal.z);
          this.dwell = 40 + Math.random() * 40;
          this.setState('construct', 'Going to help build a watchtower');
          return;
        }
        case 'trade': {
          const c = task.caravan;
          const home = ctx.sim.society.tribeOf(this.home);
          if (home.caravan !== c) break;
          home.caravan = null;
          const amount = home.take(c.give, c.amount);
          if (amount < 1) break;
          this.setCarry(ctx, { kind: c.give, amount: Math.round(amount), to: c.partner, want: c.want });
          this.beginHaul();
          return;
        }
      }
    }
    // Visitors drift home again.
    if (r !== this.home && Math.random() < 0.3 && !(this.hunger > 0.4 && ctx.sim.society.tribeOf(r).store.food >= 1)) {
      this.planWhy = 'Heading home';
      if (this.routeTo(ctx, this.home)) return;
    }
    const myHome = r.homes.length ? r.homes[(this.id * 7 + r.def.seed) % r.homes.length] : null;
    if (night && !nocturnal && myHome && !myHome.ruined && r === this.home && (this.job ? this.job.kind !== 'post' : Math.random() < 0.6)) {
      this.homeRef = myHome;
      this.setState('home');
      return;
    }
    // Fallen houses get rebuilt: builders first, then anyone whose own home fell, then
    // neighbours lending a hand (more readily once a site is already under way).
    if ((!night || nocturnal) && !this.job && this.tryRebuild(ctx, myHome)) return;
    // A mind to make something of their own.
    if (!this.job && this.tryMake(ctx, RECIPE_TRADES.has(this.title) ? 0.4 : 0.2)) return;
    // The Risen sit very still through the day, somewhere quiet, and walk at night.
    if (nocturnal && !night && !this.job && Math.random() < 0.5) {
      this.goal.copy(r.pois.length && Math.random() < 0.5 ? this.pointNear(pick(r.pois), 3, 8) : r.randomPoint(14));
      this.dwell = 25 + Math.random() * 45;
      this.setState('rest', 'Dormant until dusk');
      return;
    }
    // Workers spend most of their time at their post.
    if (this.job && r === this.home && Math.random() < (night ? 0.85 : 0.65)) {
      this.dwell = 40 + Math.random() * 50;
      this.setState('work');
      return;
    }
    const roll = Math.random();
    if (roll >= 0.42 && roll < 0.56 && myHome && !myHome.ruined) {
      // Home (one of the buildings here, the same one each time).
      this.homeRef = myHome;
      this.setState('home');
      return;
    }
    if (roll >= 0.56 && roll < 0.7 && r.spots.length) {
      const choices = r.spots.filter((s) => s.kind !== 'vendor' && s.kind !== 'post');
      if (choices.length) {
        const s = pick(choices);
        this.spot = s;
        this.goal.copy(s.pos);
        this.goal.x += (Math.random() - 0.5) * 1.2;
        this.goal.z += (Math.random() - 0.5) * 1.2;
        this.dwell = 6 + Math.random() * 12;
        this.setState('shop');
        return;
      }
    }
    if (roll < 0.2) {
      // Watch a nearby duel.
      for (const p of ctx.sim.people) {
        if (p.realm === r && p.duelWith && p.alive && p.pos.distanceTo(this.pos) < 70) {
          this.target = p;
          const mid = p.pos.clone().lerp(p.duelWith.pos, 0.5);
          this.goal.copy(this.pointNear(mid, 13, 18));
          this.setState('watch');
          return;
        }
      }
    }
    if (roll < 0.42) {
      for (const p of ctx.sim.people) {
        if (p === this || p.kind !== 'citizen' || !p.alive || p.realm !== r || p.partner || p.transit) continue;
        if (p.state !== 'idle' && p.state !== 'wander') continue;
        // Old feuds: they pass each other without a word.
        if (attitude(this.race.id, p.race.id) < 0) continue;
        if (p.pos.distanceTo(this.pos) > 22) continue;
        const mid = this.pos.clone().lerp(p.pos, 0.5);
        const off = p.pos.clone().sub(this.pos).setY(0).normalize().multiplyScalar(0.75);
        this.partner = p;
        p.partner = this;
        this.goal.copy(mid).sub(off);
        p.goal.copy(mid).add(off);
        this.goal.y = r.height(this.goal.x, this.goal.z);
        p.goal.y = r.height(p.goal.x, p.goal.z);
        this.setState('chat');
        p.setState('chat');
        return;
      }
    }
    if (roll > 0.92 && r.gates.length && !this.job) {
      const g = pick(r.gates);
      this.planWhy = 'Visiting';
      this.gate = g;
      this.setState('gate', `Visiting ${g.dest.def.name}`);
      return;
    }
    this.goal.copy(r.pois.length && Math.random() < 0.6 ? this.pointNear(pick(r.pois), 0, 5) : r.randomPoint(10));
    this.setState('wander');
  }

  // ------------------------------------------------------------- travel

  private beginTransit(ctx: Ctx, g: Gate): void {
    const br = ctx.universe.bridgeBetween(this.realm, g.dest);
    if (!br) {
      this.setState('idle');
      return;
    }
    this.releasePartner();
    if (this.duelWith) ctx.sim.endDuel(this, this.duelWith as Person, null);
    this.dismiss(ctx);
    if (this.camDist < 80) {
      ctx.sfx.play('blink', this.center, 0.6);
      ctx.fx.ring(g.pos, this.color, 3, 0.5);
    }
    ctx.glow.emit({ pos: this.center, count: 30, speed: 3, spread: 0.4, color: this.color, size: 0.35, life: 0.6, intensity: 3 });
    this.hidden = true;
    this.group.visible = false;
    const ride = new Ride(this.id, this.color, rideFor(this.race.id, this.discipline?.id ?? null, this.id, !!this.risenBody));
    ctx.scene.add(ride.group);
    this.transit = { road: br.bridge, reversed: br.reversed, u: 0, pace: this.isWielder ? 40 : 32, from: this.realm, dest: g.dest, ride, way: 'road', snag: 0 };
    this.state = 'transit';
    this.activity = `Riding to ${g.dest.def.name}`;
    this.tumble = 0;
  }

  private updateTransit(ctx: Ctx, dt: number): void {
    const t = this.transit!;
    const { road, ride } = t;
    // Gather speed on the way out, rein in on the way in.
    t.snag = Math.max(0, t.snag - dt);
    const pace = t.pace * Math.min(1, 0.3 + Math.min(t.u, 1 - t.u) * 14) * (t.snag > 0 ? 0.2 : 1);
    t.u = Math.min(1, t.u + (dt * pace) / road.length);
    const u = t.reversed ? 1 - t.u : t.u;
    road.curve.getPointAt(u, this.pos);
    const way = road.wayAt(u);
    if (way !== t.way) {
      t.way = way;
      ride.set(way);
      this.activity = `${way === 'sea' ? 'Sailing' : 'Riding'} to ${t.dest.def.name}`;
    }
    this.camDist = this.pos.distanceTo(ctx.camera.position);
    ride.group.visible = this.camDist < 900;
    this.group.visible = this.camDist < 260;
    if (this.group.visible) this.garb?.show(this.camDist < 60);
    if (ride.group.visible) {
      road.curve.getPointAt(THREE.MathUtils.clamp(u + (t.reversed ? -1 : 1) * (5 / road.length), 0, 1), _a);
      const dx = _a.x - this.pos.x;
      const dz = _a.z - this.pos.z;
      const run = Math.hypot(dx, dz);
      if (run > 0.01) {
        this.yaw += turn(this.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 6);
        ride.group.rotation.set(way === 'sea' ? 0 : -Math.atan2(_a.y - this.pos.y, run) * 0.8, this.yaw, 0, 'YXZ');
      }
      ride.group.position.copy(this.pos);
      ride.update(dt, pace);
      if (this.camDist < 140 && Math.random() < dt * 14) {
        if (way === 'sea') ctx.smoke.emit({ pos: this.pos, count: 2, spread: 1.3, speed: 0.5, color: 0xc4d8e4, size: 0.5, sizeEnd: 2.4, life: 1.6, drag: 1 });
        else if (wetness.value < 0.3) ctx.smoke.emit({ pos: this.pos, count: 1, spread: 0.4, speed: 0.6, vel: FOOTFALL, color: 0x7a6a54, size: 0.3, sizeEnd: 1.5, life: 1, drag: 2 });
      }
    }
    this.pos.y += ride.seat;
    if (this.group.visible && this.camDist < 140) {
      if (this.rig) animateRig(this.rig, { speed: 0, airborne: false, cast: 0, hover: false, dt, time: ctx.time + this.id, cape: this.camDist < 45, ride: ride.astride });
      else if (this.lite) animateLite(this.lite, 0, dt, ctx.time, 0, 0, ride.astride);
      else if (this.risenBody) {
        this.risenBody.play(way === 'sea' ? 'Idle' : 'Sit_Floor_Idle', 0.3);
        this.risenBody.update(dt);
      }
    }
    if (t.u < 1) return;
    // Arrive.
    this.dismount(ctx);
    const dest = t.dest;
    this.realm = dest;
    const back = dest.gateTo(t.from);
    const base = back ? back.pos.clone().addScaledVector(back.dir, -4) : dest.randomPoint(15);
    base.x += (Math.random() - 0.5) * 3;
    base.z += (Math.random() - 0.5) * 3;
    base.y = dest.height(base.x, base.z);
    this.teleport(base);
    this.hidden = false;
    this.group.visible = true;
    this.traveled++;
    this.gate = null;
    if (this.camDist < 80) ctx.sfx.play('blink', this.center, 0.5);
    ctx.glow.emit({ pos: this.center, count: 30, speed: 3, spread: 0.4, color: this.color, size: 0.35, life: 0.6, intensity: 3 });
    if (this.isWielder) {
      ctx.sim.event('travel', `${this.name} arrived in ${dest.def.name}`, this.css, dest);
      ctx.sim.ping(this.center, 1.5, this);
    }
    if (this.plan === dest) this.plan = null;
    this.setState('idle', `Arrived in ${dest.def.name}`);
    this.stateT = -0.5;
  }

  /** Out on the water, where pirates can reach them. */
  get atSea(): boolean {
    return this.transit?.way === 'sea';
  }

  /** Pirates' shots across the bow: hardly moving for `seconds`. */
  snag(seconds: number): void {
    if (this.transit) this.transit.snag = Math.max(this.transit.snag, seconds);
  }

  /** Pirates take what they carry (returned, if anything) and leave them bruised but alive. */
  robbed(ctx: Ctx): Carry | null {
    const lost = this.carry;
    this.setCarry(ctx, null);
    this.hp = Math.max(this.maxHp * 0.2, this.hp - this.maxHp * 0.25);
    return lost;
  }

  /** Leave the horse or ship behind. */
  private dismount(ctx: Ctx): void {
    if (this.transit) ctx.scene.remove(this.transit.ride.group);
    this.transit = null;
  }

  // ------------------------------------------------------ death & life

  die(ctx: Ctx): void {
    this.alive = false;
    this.releasePartner();
    this.duelWith = null;
    this.target = null;
    this.dash = null;
    this.held = false;
    this.dismiss(ctx);
    this.raidDuel = false;
    // Whatever they carried is lost; whatever they were doing is abandoned.
    this.setCarry(ctx, null);
    this.making = null;
    if (this.node) {
      this.node.claimed = Math.max(0, this.node.claimed - 1);
      this.node = null;
    }
    this.dismount(ctx);
    // Derez: dissolve into voxels of light.
    ctx.glow.emit({ pos: this.center, count: 80, spread: 0.5, speed: 2, vel: new THREE.Vector3(0, 3, 0), color: this.color, color2: 0xffffff, size: 0.35, life: 1.4, intensity: 3, gravity: -2, drag: 1, sprite: 'shard' });
    ctx.fx.ring(this.pos, this.color, 2.5, 0.6);
    if (this.camDist < 70) ctx.sfx.play('dismiss', this.center, 0.7);
    if (this.risenBody && !this.hidden) {
      this.risenBody.play('Death_C_Skeletons', 0.1);
      this.corpseT = 2.6;
    } else this.group.visible = false;
    this.state = 'dead';
    this.activity = this.kind === 'mentor' ? 'Reforming at the shrine' : this.race.model ? 'Collapsed · will rise again at the Nexus' : 'Derezzed · rebuilding at the Nexus';
    this.respawnT = this.kind === 'citizen' ? 14 + Math.random() * 10 : 20 + Math.random() * 12;
    this.losses++;
  }

  private respawn(ctx: Ctx): void {
    const home = this.kind === 'mentor' ? this.home : ctx.sim.nexus;
    this.realm = home;
    const p = this.pointNear(home.plaza, home.def.id === 'nexus' ? 10 : 3, home.def.id === 'nexus' ? 18 : 6);
    this.teleport(p);
    this.hp = this.maxHp;
    this.energy = this.maxEnergy;
    this.hunger = Math.min(this.hunger, 0.3);
    this.alive = true;
    this.hidden = false;
    this.burn = this.slow = this.stun = this.shield = this.armor = 0;
    this.haste = this.speedBoost = 1;
    this.group.scale.setScalar(this.baseScale);
    this.flung = this.airborne = this.held = false;
    this.invuln = 2;
    this.group.visible = true;
    this.corpseT = 0;
    this.risenBody?.play(this.race.model ? 'Skeletons_Awaken_Floor' : 'Idle', 0);
    this.plan = this.kind === 'wielder' && this.home !== home && Math.random() < 0.6 ? this.home : null;
    this.planWhy = 'Returning home';
    this.setState('idle', 'Rebuilt');
    ctx.fx.beam(p.clone().setY(p.y + 30), p, this.color, 0.4, 0.6, 3);
    ctx.glow.emit({ pos: this.center, count: 50, spread: 0.6, speed: 2, color: this.color, size: 0.35, life: 0.8, intensity: 3 });
  }

  // ------------------------------------------------------ training hooks

  /** Trainer: take this person out of the world (frozen, invisible, untargetable) or back. */
  setBenched(ctx: Ctx, on: boolean): void {
    if (on) {
      if (this.duelWith) ctx.sim.endDuel(this, this.duelWith as Person, null);
      this.releasePartner();
      this.dismiss(ctx);
      this.dismount(ctx);
    }
    this.benched = on;
    this.corpseT = 0;
    this.hidden = on || !this.alive;
    this.group.visible = !this.hidden;
  }

  /** Trainer: revive at full strength at a given spot, ready for a fresh episode. */
  resetAt(realm: Realm, pos: THREE.Vector3): void {
    this.realm = realm;
    this.teleport(pos);
    this.vel.set(0, 0, 0);
    this.hp = this.maxHp;
    this.energy = this.maxEnergy;
    this.cd.fill(0);
    this.alive = true;
    this.hidden = false;
    this.group.visible = true;
    this.burn = this.slow = this.stun = this.shield = this.armor = this.invuln = 0;
    this.haste = this.speedBoost = 1;
    this.flung = this.airborne = this.held = false;
    this.dash = null;
    this.target = null;
    this.duelWith = null;
    this.plan = null;
    this.hunger = 0;
    this.raidDuel = false;
    this.nextSpar = Infinity;
    this.askedPass = this.askedAt = this.answeredAt = -1;
    this.setState('idle', 'Training');
  }

  view(): SelectedView {
    return {
      name: this.name,
      title: `${this.race.name} · ${this.title}`,
      color: this.css,
      realm: this.transit ? (this.transit.way === 'sea' ? 'At sea' : 'On the road') : this.realm.def.name,
      activity: this.activity,
      hp: Math.max(0, this.hp / this.maxHp),
      energy: this.isWielder ? this.energy / this.maxEnergy : -1,
      kills: this.kills,
      wins: this.wins,
      traveled: this.traveled,
      bio: this.bio,
      weapon: this.discipline ? this.discipline.weaponName : null,
      tribe: [tribeName(this.home.def.id), nativeFaction(this.home.def.id)?.name].filter(Boolean).join(' · '),
      hunger: this.kind === 'mentor' ? 0 : Math.min(1, this.hunger),
      carrying: this.carry ? `${this.carry.amount} ${this.carry.kind}` : null,
      band: this.band ? this.band.label : null,
    };
  }

  get inTransit(): boolean {
    return this.transit !== null;
  }
}
