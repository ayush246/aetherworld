import * as THREE from 'three';
import { Actor, turn } from '../actor';
import type { Home, Spot } from '../land/architecture';
import type { Band } from '../society/bands';
import { BRAIN_TICK, N_IN, N_OUT } from './brain';
import { animateRig, buildRig, type Rig } from './character';
import { thinkCitizen } from './citizen';
import type { Ctx, SelectedView } from '../ctx';
import { beginHaul, setCarry } from './errands';
import { nativeFaction } from '../society/factions';
import { dressCitizen, dressFighter, type Garb } from './garb';
import type { LiteRig } from './lite';
import { animateLite, buildLite } from './lite';
import { CIT_TRAITS, JOBS, MENTORS, TRAITS } from './lore';
import { pick } from '../maths';
import { MATTER } from '../things/matter';
import { type Discipline, disciplineById } from '../powers/powers';
import type { Outing } from '../society/outings';
import type { Venture } from '../society/ventures';
import { BELT, fameOf, FOR, GEAR, type Lot, MEND, type Motive, motiveOf, nerve, PURSE, stake } from './renown';
import type { Quest } from '../will/quest';
import { disposeBody, dressLite, dressRig, type Look } from './race-look';
import { MENTOR_RACES, pickRace, raceById, type RaceDef, raceName, RACES } from './races';
import type { Way } from '../land/land';
import type { Gate, Realm } from '../land/realm';
import type { ResourceNode } from '../society/resources';
import { STRIDE } from './proportions';
import { raceModelReady, RisenBody, type RisenClip, risenReady } from './risen';
import { rankFor, type SavedPerson } from '../save';
import type { Building } from '../land/structures';
import { wetness } from '../drawing/surfaces';
import type { Thing } from '../things/things';
import type { Transit } from './travel';
import { dismount, updateTransit, WIELDER_PACE } from './travel';
import { type Carry, type Tower, type Tribe, tribeName } from '../society/tribe';
import { type Weapon, woodenSword } from './weapons';
import { thinkWielder } from './wielder';
import { Will } from '../will/will';
import { type Making } from '../society/works';

/** Seconds of sim time from fed to starving. */
const HUNGER_CITIZEN = 480;
const HUNGER_WIELDER = 720;

export type PersonKind = 'citizen' | 'wielder' | 'mentor';

export type State =
  | 'idle' | 'wander' | 'train' | 'meditate' | 'spar' | 'fight' | 'gate'
  | 'chat' | 'watch' | 'flee' | 'dead' | 'transit'
  | 'home' | 'shelter' | 'shop' | 'work' | 'rest' | 'rebuild'
  | 'gather' | 'haul' | 'eat' | 'construct' | 'march' | 'retreat' | 'make' | 'pursue' | 'heed' | 'outing' | 'venture';

const FOOTFALL = new THREE.Vector3(0, 0.5, 0);

/**
 * A person: who they are, their body, and what they can do with it (walk, carry, summon, die).
 * What they do with their time is decided elsewhere and acts on them from outside: citizen.ts and
 * wielder.ts by role, errands.ts and travel.ts for both, combat.ts in a fight, and deeds.ts for
 * what they want for themselves.
 */
/** Where somebody on their way between realms is, by how they go. */
const ABROAD: Record<Way, string> = { road: 'On the road', bridge: 'On the road', sea: 'At sea', air: 'In the air', dive: 'Under the waves', shaft: 'On the deep rail' };

export class Person extends Actor {
  readonly team = 'people' as const;
  radius = 0.45;
  height = 1.8;
  name: string;
  title: string;
  bio: string;
  readonly home: Realm;
  color: number;
  css: string;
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
  sparOpening = false;
  private summonT = 0;
  private sheatheT = 0;
  gcd = 0;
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
  /** Sim time before which they have no wish to travel for its own sake. */
  restlessAt = 0;
  // AI scratch
  target: Actor | null = null;
  partner: Person | null = null;
  readonly goal = new THREE.Vector3();
  /** 0 standing … 1 full stride. */
  private gait = 0;
  gate: Gate | null = null;
  strafe = 1;
  strafeT = 0;
  transit: Transit | null = null;
  private respawnT = 0;
  walkSpeed: number;
  private readonly prev = new THREE.Vector3();
  private speedNow = 0;
  thinkT = Math.random() * 0.3;
  // Residents: their job, the building they're going into, the spot they're visiting.
  job: Spot | null = null;
  homeRef: Home | null = null;
  spot: Spot | null = null;
  insideT = 0;
  dwell = 0;
  // Learned tactics (brain.ts): this person's network slot, its latest inputs and decision.
  brainSlot = -1;
  /** What they lean toward in spars, learned from earlier ones (minds.ts). */
  habits: Float32Array | null = null;
  /** Set by the trainer to take this person out of the world for a while. */
  benched = false;
  readonly brainIn = new Float32Array(N_IN);
  readonly brainOut = new Float32Array(N_OUT);
  brainT = Math.random() * BRAIN_TICK;
  askedPass = -1;
  askedAt = -1;
  answeredAt = -1;
  // Race
  race: RaceDef;
  /** Body scale for this person (race build, age variation, a grandmaster's presence). */
  baseScale = 1;
  private baseHp: number;
  /** Racial run-speed multiplier and health regained per second (halved for fighters). */
  raceSpeed = 1;
  private raceRegen = 0;
  private baseWalk: number;
  // Visuals
  rig: Rig | null = null;
  lite: LiteRig | null = null;
  risenBody: RisenBody | null = null;
  private look: Look | null = null;
  garb: Garb | null = null;
  /** A fallen Risen lies where it collapsed for a moment before it fades. */
  private corpseT = 0;
  /** The ruin this resident is helping to rebuild. */
  site: Building | null = null;
  /** What they are like, whom they care about, what they remember (will.ts). */
  readonly will: Will;
  /** What they are about of their own accord (deeds.ts), and when they will next think of something. */
  quest: Quest | null = null;
  willAt = 0;
  /** What they are doing at a market, a tavern, a theatre (outings.ts), and the coins on them. */
  outing: Outing | null = null;
  purse = 2 + Math.floor(Math.random() * 7);
  /** The party they are out with (ventures.ts), and the universe time before which they stay at home. */
  venture: Venture | null = null;
  roamAt = Math.random() * 240;
  /** How well known they are, how good their arms are, and the draughts on their belt (renown.ts). */
  fame = 0;
  gear = 0;
  draughts = 0;
  private supAt = 0;
  /** Universe time until which they have had enough of danger. */
  private shakenUntil = -1;
  /** A citizen learning to fight: which discipline, and how far along (0…1). */
  drill: { disc: string; done: number } | null = null;
  private stick: THREE.Mesh | null = null;
  /** What they have in their hands. */
  holding: Thing | null = null;
  private heeding: Person | null = null;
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
  node: ResourceNode | null = null;
  tower: Tower | null = null;
  eatAt: Tribe | null = null;
  carryMesh: THREE.Mesh | null = null;
  retreatAt = 0;
  wave = 0;
  camDist = 0;
  private plateSub: Element | null = null;
  private plateName: Element | null = null;

  constructor(
    ctx: Ctx,
    public kind: PersonKind,
    realm: Realm,
    public discipline: Discipline | null,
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
    this.will = new Will(this.name);
    this.willAt = 20 + Math.random() * 200;
    this.walkSpeed = this.baseWalk;
    this.applyRace(this.race);
    if (kind !== 'citizen') {
      this.refreshTitle();
      this.hangPlate(ctx);
    }
    this.attachHpBar(this.color, 2.05);
    ctx.scene.add(this.group);
  }

  private hangPlate(ctx: Ctx): void {
    const plate = ctx.labels.nameplate(this.group, this.name, this.title, this.css, this.kind === 'mentor' ? 2.35 : 2.25);
    this.plateSub = plate.element.querySelector('span');
    this.plateName = plate.element.querySelector('b');
  }

  /** A citizen has learned to fight: from now on they are a wielder of `disc`, with what that takes. */
  become(ctx: Ctx, disc: Discipline, race = this.race): void {
    if (this.kind !== 'citizen') return;
    this.releasePartner();
    this.practise(false);
    this.kind = 'wielder';
    this.discipline = disc;
    this.color = disc.color;
    this.css = disc.css;
    this.drill = null;
    this.baseHp = 170;
    this.baseWalk = 3.4 + Math.random() * 0.8;
    this.maxEnergy = this.energy = 100;
    this.applyRace(race);
    this.bio = this.describe(`${disc.name} wielder of ${this.home.def.name}, once ${/^[AEIOU]/.test(this.title) ? 'an' : 'a'} ${this.title.toLowerCase()}.`, pick(TRAITS));
    this.refreshTitle();
    this.hangPlate(ctx);
    this.nextSpar = ctx.sim.time + 60;
    ctx.sim.enlist(this);
    this.setState('idle', 'A fighter at last');
  }

  /** Take a wooden sword to the training ground, or put it away. */
  private practise(on: boolean): void {
    if (!on) {
      this.stick?.removeFromParent();
      this.stick = null;
    } else if (!this.stick && this.risenBody) this.stick = woodenSword(this.risenBody.root);
  }

  // ------------------------------------------------------------ what moves them

  private lot(): Lot {
    return { health: this.hp / this.maxHp, hunger: this.hunger, purse: this.purse, fame: this.fame, shaken: this.shakenUntil > 0, is: (t) => this.will.is(t) };
  }

  /** Money, a name, or staying alive: what weighs most with them now. */
  motive(): Motive {
    return motiveOf(this.lot());
  }

  /** What they and another would put up on a spar. */
  stakeWith(o: Person): number {
    return stake(this.lot(), o.lot());
  }

  earn(coins: number, fame: number): void {
    this.purse = Math.min(PURSE, this.purse + coins);
    this.fame += fame;
  }

  /** How much health they fall back at, with this many against them and beside them. */
  nerve(foes: number, friends: number): number {
    return this.shakenUntil > 0 ? 0.42 : nerve(this.will.is('bold'), foes, friends);
  }

  /** Drink a draught, if there is one. */
  sup(ctx: Ctx): boolean {
    if (!this.draughts || ctx.sim.time < this.supAt) return false;
    this.draughts--;
    this.supAt = ctx.sim.time + 14;
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * MEND);
    this.wave = 0.6;
    if (this.camDist < 90) ctx.glow.emit({ pos: this.center, count: 26, spread: 0.5, speed: 1.2, vel: new THREE.Vector3(0, 2, 0), color: 0x7affa0, size: 0.3, life: 0.9, intensity: 3, sprite: 'star' });
    return true;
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
      // Whoever is out in the open country is at home again when the universe resumes.
      realm: (this.realm.isWilds ? this.home : this.realm).def.id,
      name: this.name,
      race: this.race.id,
      bio: this.bio,
      title: this.kind === 'citizen' ? this.title : undefined,
      wins: this.wins,
      losses: this.losses,
      kills: this.kills,
      traveled: this.traveled,
      coins: this.purse,
      fame: this.fame || undefined,
      belt: this.draughts || undefined,
      gear: this.gear || undefined,
      drill: this.drill ? [this.drill.disc, +this.drill.done.toFixed(3)] : undefined,
      will: this.will.save(),
    };
  }

  /** Become the saved person, standing somewhere in `realm`. */
  applySave(sp: SavedPerson, realm: Realm): void {
    // People saved before races existed keep the race they were just given (and their name).
    const race = raceById(sp.race);
    if (race && race !== this.race && !(race.model && this.isWielder)) this.applyRace(race);
    this.name = sp.name;
    this.will.become(sp.name, sp.will);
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
    if (typeof sp.coins === 'number' && sp.coins >= 0) this.purse = Math.min(PURSE, Math.floor(sp.coins));
    // Fighters from before there was fame are known for what they had already done.
    this.fame = Number.isFinite(sp.fame) ? Math.max(0, sp.fame!) : this.isWielder ? Math.round(this.wins * 0.6 + this.kills * 0.1) : 0;
    this.draughts = Math.min(BELT, Math.max(0, sp.belt! | 0));
    this.gear = Math.min(GEAR.length - 1, Math.max(0, sp.gear! | 0));
    if (this.kind === 'citizen' && Array.isArray(sp.drill) && disciplineById(sp.drill[0])) this.drill = { disc: sp.drill[0], done: Math.min(0.99, Math.max(0, Number(sp.drill[1]) || 0)) };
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
    // Hands free for the fight.
    this.letGo();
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
      updateTransit(this, ctx, dt);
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
      this.hunger = Math.min(1.2, this.hunger + (dt / (this.kind === 'citizen' ? HUNGER_CITIZEN : HUNGER_WIELDER)) * (this.hidden ? 0.5 : this.realm.isWilds ? 0.3 : 1)); // whoever is out in the country lives off it
      if (was < 1 && this.hunger >= 1) ctx.sim.society.stats.starving++;
    }
    const starving = this.hunger >= 1;
    if (this.shakenUntil > 0 && ctx.sim.time > this.shakenUntil) this.shakenUntil = -1;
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
      this.tread(dt);
    } else if (!this.held && this.stun <= 0 && !this.airborne) {
      this.stateT += dt;
      if (this.kind === 'citizen') thinkCitizen(this, ctx, dt);
      else thinkWielder(this, ctx, dt);
      if (!this.perched) this.avoidObstacles();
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
          speed: this.perched ? 0 : this.speedNow,
          airborne: this.airborne,
          cast: Math.min(1, this.castPose * 1.6 + this.swing + (this.holding ? 0.35 : 0) + (this.perched && this.wave > 0 ? 0.8 : 0)),
          hover: this.kind === 'mentor',
          dt,
          time: ctx.time + this.id,
          pose: this.discipline?.pose,
          cape: this.camDist < 45,
          sit: this.perched || (this.state === 'meditate' && this.stateT > 1.5 && this.speedNow < 0.5),
        });
        if (this.swing > 0) this.rig.torso.rotation.y = Math.sin(this.swing * Math.PI) * -0.9;
      } else if (this.lite) {
        animateLite(this.lite, this.perched ? 0 : this.speedNow, dt, ctx.time, this.wave, this.state === 'flee' ? 1 : 0, false, this.holding !== null);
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
    if (this.perched) return this.wave > 0 && this.outing?.mount === -1 ? ['Cheer', 1] : ['Sit_Floor_Idle', 1];
    // Not back and forth between walk and run at the border.
    if (v > (this.risenBody?.playing === 'Running_A' ? 2.8 : 3.4)) return ['Running_A', Math.min(1.5, v / (5 * STRIDE))];
    if (v > 0.3) return [this.race.model ? 'Walking_D_Skeletons' : 'Walking_A', Math.min(1.6, Math.max(0.6, v / (2 * STRIDE)))];
    if (this.wave > 0) return ['Cheer', 1];
    switch (this.state) {
      case 'rest': return ['Sit_Floor_Idle', 1];
      // Cut, thrust, and a word with oneself about it.
      case 'train': return [this.stateT % 5 < 3.6 ? 'Interact' : 'Taunt', 1.5];
      case 'venture': return [this.stateT % 6 < 2 ? 'Interact' : 'Idle_B', 0.9];
      case 'watch': return ['Cheer', 0.8];
      case 'work': return ['Interact', 0.7];
      case 'rebuild':
      case 'construct':
      case 'make': return [this.stateT % 5 < 3.5 ? 'Interact' : 'PickUp', 0.9];
      case 'gather': return [this.stateT % 4 < 2.5 ? 'PickUp' : 'Interact', 1];
      case 'eat': return ['Sit_Floor_Idle', 1];
      case 'heed':
      case 'pursue':
      case 'chat': return [this.stateT % 6 < 3 ? 'Interact' : 'Idle_B', 0.8];
      case 'outing': {
        const o = this.outing;
        if (o?.role === 'perform' && o.show?.phase === 'on') return [(['Interact', 'Taunt', 'Spellcasting', 'Interact'] as const)[Math.floor(this.stateT / 3 + this.id) % 4], 0.8];
        return [o?.role === 'keep' || o?.spot ? (this.stateT % 7 < 3 ? 'Interact' : 'Idle_B') : 'Idle', 0.8];
      }
      case 'flee': return ['Running_A', 1.2];
      default: return [this.id % 2 ? 'Idle' : 'Idle_B', 1];
    }
  }

  private runTasks(dt: number): void {
    for (let i = this.tasks.length - 1; i >= 0; i--) {
      if (!this.tasks[i](dt)) this.tasks.splice(i, 1);
    }
  }

  /** Sit down here. */
  perch(): void {
    this.perched = true;
    this.vel.set(0, 0, 0);
    if (this.weapon) this.sheatheT = 7;
  }

  /** Settle into a seat, or keep up with one that moves. */
  sitAt(at: THREE.Vector3, yaw: number, dt: number): void {
    const near = this.pos.distanceToSquared(at) < 0.04;
    if (near) this.pos.copy(at);
    else this.pos.lerp(at, 1 - Math.exp(-7 * dt));
    this.yaw += turn(this.yaw, yaw) * Math.min(1, dt * 7);
  }

  setState(s: State, activity?: string): void {
    if (this.outing && s !== 'outing') this.leaveOuting();
    if (this.state === 'gather' && s !== 'gather' && this.node) {
      this.node.claimed = Math.max(0, this.node.claimed - 1);
      this.node = null;
    }
    if (this.kind === 'citizen' && (s === 'train') !== (this.stick !== null)) this.practise(s === 'train');
    this.state = s;
    this.stateT = 0;
    if (activity) this.activity = activity;
  }

  /** Give up their seat, counter or part. */
  private leaveOuting(): void {
    const o = this.outing!;
    this.outing = null;
    this.perched = false;
    if (o.seat?.by === this) o.seat.by = null;
    if (o.spot?.worker === this) o.spot.worker = null;
    o.show?.crowd.delete(this);
  }

  /** Walk in a direction without turning (for strafing / backing off). */
  step(dx: number, dz: number, speed: number, dt: number): void {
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
    this.realm.obstacles.pushOut(this.pos, this.girth);
  }

  go(target: THREE.Vector3, speed: number, dt: number): number {
    // Walkers set off and pull up gradually; running for your life is another matter.
    let k = 1;
    if (this.state !== 'flee' && this.state !== 'shelter' && this.state !== 'retreat') {
      this.gait = this.speedNow < 0.15 && this.gait > 0.5 ? 0 : Math.min(1, this.gait + dt * 2.2);
      const left = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
      k = Math.min(0.35 + this.gait * 0.65, Math.max(0.5, left / 1.4));
    }
    return this.moveToward(target, speed * this.speedBoost * k, dt, 7);
  }

  pointNear(c: THREE.Vector3, rMin: number, rMax: number): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2;
    const rr = rMin + Math.random() * (rMax - rMin);
    const p = new THREE.Vector3(c.x + Math.cos(a) * rr, 0, c.z + Math.sin(a) * rr);
    if (!this.realm.contains(p.x, p.z, 6)) p.lerp(this.realm.isWilds ? c : this.realm.center, this.realm.isWilds ? 1 : 0.3);
    p.y = this.realm.height(p.x, p.z);
    return p;
  }

  nearestHollow(ctx: Ctx, r: number): Actor | null {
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

  /** Roughly how many seconds it would take to get to the middle of another realm next door (Infinity: it isn't next door). */
  timeTo(ctx: Ctx, dest: Realm): number {
    const g = this.realm.gateTo(dest);
    const road = g && ctx.universe.bridgeBetween(this.realm, dest);
    if (!road) return Infinity;
    const walk = this.pos.distanceTo(g.pos) + dest.walkRadius * 0.6;
    return walk / (this.walkSpeed * 1.5) + road.bridge.length / WIELDER_PACE + 4;
  }

  /** Send this wielder to another realm with a reason shown in the HUD. */
  summonTo(ctx: Ctx, dest: Realm, why: string): void {
    if (!this.alive || this.transit || this.venture || this.realm === dest || this.state === 'fight') return;
    if (this.duelWith) ctx.sim.endDuel(this, this.duelWith as Person, null);
    this.plan = dest;
    this.planWhy = why;
    this.routeTo(ctx, dest);
  }

  routeTo(ctx: Ctx, dest: Realm): boolean {
    const hop = ctx.sim.nextHop(this.realm, dest);
    const g = hop ? this.realm.gateTo(hop) : undefined;
    if (!g) return false;
    this.gate = g;
    this.setState('gate', `${this.planWhy || 'Travelling'} → ${dest.def.name}`);
    return true;
  }

  // -------------------------------------------------------------- combat

  // -------------------------------------------------------- citizen AI

  // ------------------------------------------------------------ survival

  // ------------------------------------------------ of their own accord (deeds.ts)

  pursue(why: string): void {
    this.releasePartner();
    this.setState('pursue', why);
  }

  /** Walk toward a place at `k` times their usual pace. */
  stride(to: THREE.Vector3, k: number, dt: number): void {
    // (Fighters stroll no faster than others when nothing presses.)
    this.go(to, Math.min(this.walkSpeed, 3.2) * k * (this.holding ? 1 - MATTER[this.holding.kind].mass * 0.012 : 1), dt);
  }

  /** A place to stand beside something. */
  beside(c: THREE.Vector3, d: number): THREE.Vector3 {
    this.standBy(c, d);
    return this.goal.clone();
  }

  /** The house here that is theirs: always the same one. */
  dwelling(): Home | null {
    const { homes, def } = this.realm;
    return homes.length ? homes[(this.id * 7 + def.seed) % homes.length] : null;
  }

  /** Their own front door, if they are at home and it still stands. */
  door(): THREE.Vector3 | null {
    const h = this.realm === this.home ? this.dwelling() : null;
    return h && !h.ruined ? h.door : null;
  }

  /** Stop and listen to somebody, unless there is something better to do. */
  heed(by: Person, seconds: number): void {
    if (this.state === 'heed') {
      if (this.heeding === by) this.dwell = this.stateT + seconds;
      return;
    }
    if (this.partner || (this.state !== 'idle' && this.state !== 'wander' && this.state !== 'rest' && this.state !== 'watch' && this.state !== 'shop' && this.state !== 'train' && this.state !== 'meditate')) return;
    this.heeding = by;
    this.dwell = seconds;
    this.setState('heed', `Talking with ${by.name.split(' ')[0]}`);
  }

  heedOn(dt: number): void {
    const by = this.heeding;
    if (!by || !by.alive || by.realm !== this.realm || this.stateT > Math.min(this.dwell, 40)) {
      this.heeding = null;
      this.setState('idle');
      return;
    }
    this.faceToward(by.pos, dt, 5);
    if (Math.random() < dt * 0.35) this.wave = 1;
  }

  /** Put down whatever is in their hands. */
  letGo(): void {
    const t = this.holding;
    if (!t) return;
    this.holding = null;
    t.holder = null;
    t.claimed = 0;
    t.idle = 0;
    t.resting = false;
    t.vel.set(0, 0, 0);
  }

  takeHome(ctx: Ctx, load: Carry): void {
    setCarry(this, ctx, load);
    if (this.realm === load.to.realm) beginHaul(this);
    else {
      this.planWhy = 'Making off with the loot';
      if (!this.routeTo(ctx, load.to.realm)) this.setState('idle');
    }
  }

  /** Aim for a place beside something: a different side for each person, but one they can get to. */
  standBy(c: THREE.Vector3, d: number, r: Realm = this.realm): void {
    // Where there is no room close by, a little farther off.
    for (let i = 0; i < 24; i++) {
      const a = this.id * 2.399 + (i * Math.PI) / 4 + (i >> 3) * 0.26;
      const off = d + (i >> 3) * 1.4;
      const x = c.x + Math.cos(a) * off;
      const z = c.z + Math.sin(a) * off;
      const good = !r.obstacles.blocked(x, z, this.radius) && r.reach.has(x, z);
      if (i === 0 || good) this.goal.set(x, r.height(x, z), z);
      if (good) return;
    }
  }

  releasePartner(): void {
    const p = this.partner;
    this.partner = null;
    if (p?.partner === this) {
      p.partner = null;
      if (p.state === 'chat') p.setState('idle');
    }
    if (this.state === 'chat') this.setState('idle');
  }

  /** Assign a job at a spot of the home realm (merchant at a stall, guard at a gate). */
  setJob(spot: Spot): void {
    this.job = spot;
    spot.worker = this;
    this.title = spot.kind === 'post' ? 'Gate Guard' : 'Merchant';
    this.dress();
    this.bio = this.describe(`${this.title.toLowerCase()} of ${this.home.def.name}.`, pick(CIT_TRAITS));
  }

  // ------------------------------------------------------------- travel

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
    setCarry(this, ctx, null);
    this.hp = Math.max(this.maxHp * 0.2, this.hp - this.maxHp * 0.25);
    return lost;
  }

  // ------------------------------------------------------ death & life

  die(ctx: Ctx): void {
    this.alive = false;
    if (this.outing) this.leaveOuting();
    this.releasePartner();
    this.duelWith = null;
    this.target = null;
    this.dash = null;
    this.held = false;
    this.dismiss(ctx);
    this.raidDuel = false;
    // Whatever they carried is lost; whatever they were doing is abandoned.
    setCarry(this, ctx, null);
    this.letGo();
    this.quest = null;
    this.making = null;
    this.practise(false);
    // Once burned: they keep out of trouble for a while, and part of what they had on them is gone.
    this.shakenUntil = ctx.sim.time + 200;
    this.purse -= Math.floor(this.purse * 0.15);
    if (this.node) {
      this.node.claimed = Math.max(0, this.node.claimed - 1);
      this.node = null;
    }
    dismount(this, ctx);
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
      dismount(this, ctx);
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
      realm: this.transit ? ABROAD[this.transit.way] : this.realm.def.name,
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
      coins: this.kind === 'mentor' ? 0 : this.purse,
      carrying: this.carry ? `${this.carry.amount} ${this.carry.kind}` : null,
      band: this.band ? this.band.label : null,
      holding: this.holding ? MATTER[this.holding.kind].what : null,
      nature: this.will.nature(),
      skill: this.will.can(this.will.best()) > 0.3 ? this.will.best() : null,
      friends: this.will.friends().slice(0, 3),
      rivals: this.will.rivals().slice(0, 2),
      memory: this.will.memories[0]?.text ?? null,
      thought: this.will.thought || null,
      fame: fameOf(this.fame),
      famed: Math.round(this.fame),
      motive: this.kind === 'mentor' ? null : FOR[this.motive()],
      gear: this.gear ? GEAR[this.gear].name : null,
      draughts: this.draughts,
      training: this.drill ? { disc: disciplineById(this.drill.disc)?.name ?? '', done: this.drill.done } : null,
    };
  }

  get inTransit(): boolean {
    return this.transit !== null;
  }
}
