/**
 * The food web of one realm. Grass grows; rabbits, deer and boar graze it down; foxes take
 * rabbits; wolves take deer, boar and rabbits; bears live on berries, carrion and what they can
 * catch. What dies feeds the scavengers and then the grass.
 *
 * Every animal is an individual with energy that runs down and is topped up only by eating. Well
 * fed ones breed, hungry ones starve, old ones die. Nothing sets the numbers of a species: they
 * rise and fall with its food and its hunters. When a species has died out in a realm, a few
 * wander in from the country outside once there is something for them to live on.
 *
 * Under the sea, in the sky and under the ground other animals play the same six parts.
 *
 * Rules only, no three.js: wildlife.ts draws the animals and supplies the ground.
 */

/** The part each plays in its food web, called after those that play it on land. */
export type Role = 'rabbit' | 'deer' | 'boar' | 'fox' | 'wolf' | 'bear';
export type SpeciesId =
  | Role
  | 'silverfin' | 'manta' | 'turtle' | 'eel' | 'shark' | 'longneck'
  | 'puffling' | 'cloudram' | 'drifter' | 'falcon' | 'gryphon' | 'roc'
  | 'glowmoth' | 'stoneback' | 'digger' | 'bat' | 'stalker' | 'wyrm';

export interface Species {
  id: SpeciesId;
  role: Role;
  name: string;
  plural: string;
  /** Metres over the ground at which it swims or flies about; 0 for those that go on foot. */
  aloft: number;
  grazes: boolean;
  berries: boolean;
  carrion: boolean;
  prey: SpeciesId[];
  /** Energy (0…1) used per second. */
  burn: number;
  walk: number;
  run: number;
  /** Metres at which it notices food or danger. */
  sight: number;
  litter: [number, number];
  /** Seconds to grow up, between litters, and to live. */
  mature: number;
  rest: number;
  life: number;
  /** Meat on the body, in meals of a wolf. */
  meat: number;
  /** Share of a full belly one unit of meat is worth to it. */
  fill: number;
  start: number;
  /** Most the realm has room for. */
  cap: number;
  radius: number;
}

const LAND: Record<Role, Omit<Species, 'role' | 'aloft'>> = {
  rabbit: { id: 'rabbit', name: 'Rabbit', plural: 'rabbits', grazes: true, berries: false, carrion: false, prey: [], burn: 1 / 200, walk: 1.5, run: 7.4, sight: 13, litter: [2, 4], mature: 80, rest: 125, life: 800, meat: 0.35, fill: 0, start: 10, cap: 30, radius: 0.25 },
  deer: { id: 'deer', name: 'Deer', plural: 'deer', grazes: true, berries: false, carrion: false, prey: [], burn: 1 / 280, walk: 1.4, run: 9.4, sight: 24, litter: [1, 2], mature: 170, rest: 290, life: 1700, meat: 2, fill: 0, start: 6, cap: 16, radius: 0.6 },
  boar: { id: 'boar', name: 'Boar', plural: 'boar', grazes: true, berries: false, carrion: true, prey: [], burn: 1 / 300, walk: 1.3, run: 6.9, sight: 15, litter: [1, 3], mature: 170, rest: 330, life: 1600, meat: 1.7, fill: 0.5, start: 4, cap: 10, radius: 0.55 },
  fox: { id: 'fox', name: 'Fox', plural: 'foxes', grazes: false, berries: false, carrion: true, prey: ['rabbit'], burn: 1 / 210, walk: 1.8, run: 8.2, sight: 30, litter: [1, 2], mature: 180, rest: 330, life: 1100, meat: 0.5, fill: 1, start: 2, cap: 8, radius: 0.35 },
  wolf: { id: 'wolf', name: 'Wolf', plural: 'wolves', grazes: false, berries: false, carrion: true, prey: ['deer', 'boar', 'rabbit'], burn: 1 / 170, walk: 2, run: 9.7, sight: 42, litter: [1, 2], mature: 240, rest: 430, life: 1500, meat: 1.2, fill: 0.42, start: 3, cap: 9, radius: 0.5 },
  bear: { id: 'bear', name: 'Bear', plural: 'bears', grazes: false, berries: true, carrion: true, prey: ['boar', 'deer'], burn: 1 / 420, walk: 1.4, run: 7.8, sight: 34, litter: [1, 1], mature: 420, rest: 800, life: 3200, meat: 3, fill: 0.5, start: 1, cap: 3, radius: 0.95 },
};
const ROLES = Object.keys(LAND) as Role[];

/** Who plays each part, in the order above, on the land, under the sea, in the sky and under the ground. */
const CASTS: Record<'land' | 'sea' | 'sky' | 'cave', readonly [id: SpeciesId, name: string, plural: string, aloft: number][]> = {
  land: ROLES.map((r) => [r, LAND[r].name, LAND[r].plural, 0]),
  sea: [['silverfin', 'Silverfin', 'silverfins', 2.4], ['manta', 'Manta', 'mantas', 4.5], ['turtle', 'Turtle', 'turtles', 3], ['eel', 'Eel', 'eels', 0.7], ['shark', 'Shark', 'sharks', 4], ['longneck', 'Longneck', 'longnecks', 7]],
  sky: [['puffling', 'Puffling', 'pufflings', 1.6], ['cloudram', 'Cloudram', 'cloudrams', 0], ['drifter', 'Drifter', 'drifters', 6], ['falcon', 'Falcon', 'falcons', 10], ['gryphon', 'Gryphon', 'gryphons', 8], ['roc', 'Roc', 'rocs', 17]],
  cave: [['glowmoth', 'Glowmoth', 'glowmoths', 2.2], ['stoneback', 'Stoneback', 'stonebacks', 0], ['digger', 'Digger', 'diggers', 0], ['bat', 'Bat', 'bats', 6], ['stalker', 'Stalker', 'stalkers', 0], ['wyrm', 'Wyrm', 'wyrms', 0.05]],
};

/** Every web is the one that was tuned on land, with other animals in it. */
export const SPECIES = Object.fromEntries(
  Object.values(CASTS).flatMap((cast) =>
    cast.map(([id, name, plural, aloft], i): [SpeciesId, Species] => {
      const like = LAND[ROLES[i]];
      return [id, { ...like, id, role: ROLES[i], name, plural, aloft, ...(id === 'eel' && { radius: 0.9 }), prey: like.prey.map((p) => cast[ROLES.indexOf(p as Role)][0]) }];
    }),
  ),
) as Record<SpeciesId, Species>;
export const SPECIES_IDS = Object.keys(SPECIES) as SpeciesId[];

const ELSEWHERE: Record<string, keyof typeof CASTS> = { abyss: 'sea', aerie: 'sky', under: 'cave' };
/** The animals of a realm. */
export const faunaOf = (realm: string): SpeciesId[] => CASTS[ELSEWHERE[realm] ?? 'land'].map(([id]) => id);

/** The ground the animals live on, and what else is on it. */
export interface Habitat {
  x: number;
  z: number;
  /** Radius they may roam. */
  radius: number;
  /** How well grass grows, 0…1. */
  fertility: number;
  /** Who lives here (the animals of the land, if not said). */
  fauna?: readonly SpeciesId[];
  /** Keep a body of radius r out of anything solid. */
  pushOut(p: { x: number; z: number }, r: number): void;
  /** Ripe berries within reach: takes up to n and returns how many. */
  berries?(x: number, z: number, reach: number, n: number): number;
  /** The nearest bush with ripe berries, if any is within `range`. */
  bush?(x: number, z: number, range: number): { x: number; z: number } | null;
  /** The nearest person within `range` (grazers keep away from them). */
  person?(x: number, z: number, range: number): { x: number; z: number } | null;
}

export type AnimalState = 'roam' | 'graze' | 'flee' | 'hunt' | 'eat' | 'rest';

export interface Animal {
  id: number;
  sp: Species;
  x: number;
  z: number;
  yaw: number;
  /** Metres a second it is moving right now. */
  speed: number;
  energy: number;
  age: number;
  state: AnimalState;
  gx: number;
  gz: number;
  target: Animal | null;
  meal: Carcass | null;
  /** 0 spent … 1 fresh; running uses it up. */
  wind: number;
  thinkT: number;
  breedT: number;
  alive: boolean;
}

export interface Carcass {
  sp: Species;
  x: number;
  z: number;
  yaw: number;
  meat: number;
  /** Seconds since it fell. */
  t: number;
  size: number;
}

export type WildNews =
  | { kind: 'kill'; hunter: Species; prey: Species; x: number; z: number }
  | { kind: 'gone'; species: Species }
  | { kind: 'returned'; species: Species }
  | { kind: 'many'; species: Species };

/** The realm's grass is kept in a square of this many cells a side. */
const G = 10;
/** Too few left to find: the last of a hunted species keep to burrows and thickets. */
const HIDDEN = 2;
/** Seconds, on average, before the last of a kind is joined by another. */
const LONELY = 90;
/** Seconds a carcass lasts. */
const ROT = 110;

let nextId = 1;

/** Full grown is 1; young start at 0.45. */
export function sizeOf(a: Animal): number {
  return 0.45 + 0.55 * Math.min(1, a.age / a.sp.mature);
}

export class Ecology {
  readonly animals: Animal[] = [];
  readonly carcasses: Carcass[] = [];
  /** Grass per cell, 0 bare … 1 lush. */
  readonly grass = new Float32Array(G * G).fill(0.7);
  readonly news: WildNews[] = [];
  readonly tally = { born: 0, starved: 0, aged: 0, hunted: 0, arrived: 0 };
  private readonly missing = new Map<SpeciesId, number>();
  private growT = 0;
  private readonly crowded = new Set<SpeciesId>();
  readonly fauna: readonly SpeciesId[];

  constructor(readonly land: Habitat, private readonly rand: () => number = Math.random, counts?: Partial<Record<SpeciesId, number>>) {
    this.fauna = land.fauna ?? ROLES;
    for (const id of this.fauna) {
      const sp = SPECIES[id];
      const n = counts ? Math.max(0, Math.min(sp.cap, Math.round(Number(counts[id]) || 0))) : Math.round(sp.start * (0.45 + 0.75 * land.fertility));
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * land.radius * 0.9;
        this.add(sp, land.x + Math.cos(a) * r, land.z + Math.sin(a) * r, sp.mature * (0.5 + rand() * 1.5), 0.55 + rand() * 0.4);
      }
    }
  }

  count(id: SpeciesId): number {
    let n = 0;
    for (const a of this.animals) if (a.sp.id === id) n++;
    return n;
  }

  counts(): Record<SpeciesId, number> {
    const out = Object.fromEntries(this.fauna.map((s) => [s, 0])) as Record<SpeciesId, number>;
    for (const a of this.animals) out[a.sp.id]++;
    return out;
  }

  /** How much of the grass is standing, 0…1. */
  get pasture(): number {
    let s = 0;
    for (const g of this.grass) s += g;
    return s / this.grass.length;
  }

  private add(sp: Species, x: number, z: number, age: number, energy: number): Animal {
    const a: Animal = {
      id: nextId++, sp, x, z, yaw: this.rand() * Math.PI * 2, speed: 0, energy, age, state: 'roam', gx: x, gz: z,
      target: null, meal: null, wind: 1, thinkT: this.rand(), breedT: sp.rest * (0.3 + this.rand() * 0.7), alive: true,
    };
    this.keepIn(a);
    this.animals.push(a);
    return a;
  }

  private keepIn(a: Animal): void {
    const { land } = this;
    land.pushOut(a, a.sp.radius);
    const dx = a.x - land.x;
    const dz = a.z - land.z;
    const d = Math.hypot(dx, dz);
    if (d > land.radius) {
      a.x = land.x + (dx / d) * land.radius;
      a.z = land.z + (dz / d) * land.radius;
      if (a.state !== 'flee') a.thinkT = 0;
    }
  }

  private cell(x: number, z: number): number {
    const { land } = this;
    const at = (v: number) => Math.max(0, Math.min(G - 1, Math.floor(((v / land.radius) * 0.5 + 0.5) * G)));
    return at(z - land.z) * G + at(x - land.x);
  }

  // ------------------------------------------------------------------ time

  update(dt: number): void {
    this.growT += dt;
    if (this.growT >= 1) {
      this.grow(this.growT);
      this.growT = 0;
    }
    for (let i = this.carcasses.length - 1; i >= 0; i--) {
      const c = this.carcasses[i];
      c.t += dt;
      if (c.meat > 0.02 && c.t < ROT) continue;
      // Back to the earth.
      const k = this.cell(c.x, c.z);
      this.grass[k] = Math.min(1, this.grass[k] + 0.25);
      this.carcasses.splice(i, 1);
    }
    // Births append to the list: only those here at the start take a turn.
    const n = this.animals.length;
    for (let i = 0; i < n; i++) if (this.animals[i].alive) this.live(this.animals[i], dt);
    for (let i = this.animals.length - 1; i >= 0; i--) if (!this.animals[i].alive) this.animals.splice(i, 1);
  }

  private grow(dt: number): void {
    const { grass, land } = this;
    const r = 0.0052 * (0.3 + land.fertility);
    for (let i = 0; i < grass.length; i++) grass[i] = Math.min(1, grass[i] + (r * grass[i] * (1 - grass[i]) + 0.0001) * dt);
    // Those who have died out find their way back when there is a living to be made, and the last
    // of a kind is joined by another from over the border: alone, it could never recover.
    const now = this.counts();
    const living = (sp: Species) =>
      sp.prey.length ? sp.prey.reduce((s, p) => s + now[p] * SPECIES[p].meat, 0) > (sp.berries ? 2 : 2.4) : this.pasture > 0.35;
    for (const id of this.fauna) {
      const sp = SPECIES[id];
      if (now[id]) {
        this.missing.delete(id);
        if (now[id] >= sp.cap * 0.9 && !this.crowded.has(id)) {
          this.crowded.add(id);
          this.news.push({ kind: 'many', species: sp });
        } else if (now[id] < sp.cap * 0.5) this.crowded.delete(id);
        if (now[id] === 1 && living(sp) && this.rand() < dt / LONELY) this.arrive(sp, 1);
        continue;
      }
      const t = this.missing.get(id);
      if (t === undefined) {
        this.missing.set(id, 0);
        this.news.push({ kind: 'gone', species: sp });
        continue;
      }
      this.missing.set(id, t + dt);
      if (t < 150 || !living(sp) || this.rand() > dt / 60) continue;
      this.arrive(sp, sp.role === 'rabbit' ? 4 : 2);
      this.news.push({ kind: 'returned', species: sp });
    }
  }

  /** Some of a kind come in over the border together. */
  private arrive(sp: Species, n: number): void {
    const { land } = this;
    const a = this.rand() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      this.add(sp, land.x + Math.cos(a + i * 0.04) * land.radius * 0.97, land.z + Math.sin(a + i * 0.04) * land.radius * 0.97, sp.mature, 0.75);
      this.tally.arrived++;
    }
  }

  private live(a: Animal, dt: number): void {
    const sp = a.sp;
    a.age += dt;
    a.breedT -= dt;
    // Running costs more than standing about.
    a.energy -= sp.burn * dt * (a.speed > sp.walk * 1.5 ? 2.2 : 1) * (a.age < sp.mature ? 0.8 : 1);
    if (a.energy <= 0) return this.die(a, 'starved');
    if (a.age > sp.life) return this.die(a, 'aged');
    a.thinkT -= dt;
    if (a.thinkT <= 0) {
      a.thinkT = 0.5 + this.rand() * 0.5;
      this.think(a);
    }
    switch (a.state) {
      case 'graze': {
        a.speed = 0;
        const k = this.cell(a.x, a.z);
        const bite = Math.min(this.grass[k], 0.011 * dt * (0.4 + sp.meat * 0.45));
        this.grass[k] -= bite;
        a.energy = Math.min(1, a.energy + (bite / (0.4 + sp.meat * 0.45)) * 1.15);
        break;
      }
      case 'eat': {
        a.speed = 0;
        if (a.meal) {
          const bite = Math.min(a.meal.meat, dt * 0.09);
          a.meal.meat -= bite;
          a.energy = Math.min(1, a.energy + bite * sp.fill);
        }
        break;
      }
      case 'rest':
        a.speed = 0;
        a.wind = Math.min(1, a.wind + dt * 0.1);
        break;
      case 'flee':
        a.wind = Math.max(0, a.wind - dt / 14);
        this.move(a, sp.run * (0.72 + 0.28 * Math.min(1, a.wind * 2)), dt);
        break;
      case 'hunt':
        this.chase(a, dt);
        break;
      default:
        a.wind = Math.min(1, a.wind + dt * 0.06);
        this.move(a, sp.walk, dt);
    }
    if (a.breedT <= 0 && a.energy > 0.7 && a.age > sp.mature) this.breed(a);
  }

  /** Step toward the goal. True on arrival. */
  private move(a: Animal, speed: number, dt: number): boolean {
    const dx = a.gx - a.x;
    const dz = a.gz - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.6) {
      a.speed = 0;
      return true;
    }
    const want = Math.atan2(dx, dz);
    let turn = ((want - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    if (turn < -Math.PI) turn += Math.PI * 2;
    a.yaw += turn * Math.min(1, dt * 7);
    const step = Math.min(d, speed * dt);
    a.x += (dx / d) * step;
    a.z += (dz / d) * step;
    a.speed = speed;
    this.keepIn(a);
    return false;
  }

  private chase(a: Animal, dt: number): void {
    const t = a.target;
    if (!t?.alive) {
      a.target = null;
      a.state = 'roam';
      a.thinkT = 0;
      return;
    }
    a.gx = t.x;
    a.gz = t.z;
    const d = Math.hypot(t.x - a.x, t.z - a.z);
    const near = d < 16;
    // Stalk, then sprint.
    if (near) a.wind = Math.max(0, a.wind - dt / 9);
    this.move(a, near ? a.sp.run * (0.7 + 0.3 * Math.min(1, a.wind * 2)) : a.sp.walk * 1.4, dt);
    if (Math.hypot(t.x - a.x, t.z - a.z) < a.sp.radius + t.sp.radius + 0.5) {
      // The young, the old and the weak are easiest; boar turn and fight.
      const p = 0.5 + 0.25 * (1 - t.energy) + (sizeOf(t) < 0.8 ? 0.2 : 0) - (t.sp.role === 'boar' ? 0.15 : 0);
      if (this.rand() < p) {
        this.tally.hunted++;
        const c = this.fall(t);
        this.news.push({ kind: 'kill', hunter: a.sp, prey: t.sp, x: t.x, z: t.z });
        a.target = null;
        a.meal = c;
        a.state = 'eat';
      } else {
        t.wind = 1;
        a.wind *= 0.4;
        a.energy -= 0.02;
      }
    }
    if (a.wind <= 0.02) {
      a.target = null;
      a.state = 'rest';
      a.thinkT = 6 + this.rand() * 5;
    }
  }

  private fall(a: Animal): Carcass {
    a.alive = false;
    const c: Carcass = { sp: a.sp, x: a.x, z: a.z, yaw: a.yaw, meat: a.sp.meat * sizeOf(a), t: 0, size: sizeOf(a) };
    this.carcasses.push(c);
    return c;
  }

  /** Brought down by a hunter, who takes the meat. */
  slay(a: Animal): void {
    if (!a.alive) return;
    this.tally.hunted++;
    this.fall(a).meat = 0.1;
  }

  private die(a: Animal, how: 'starved' | 'aged'): void {
    this.tally[how]++;
    this.fall(a);
  }

  private breed(a: Animal): void {
    const sp = a.sp;
    a.breedT = sp.rest * (0.8 + this.rand() * 0.4);
    const room = sp.cap - this.count(sp.id);
    const n = Math.min(room, sp.litter[0] + Math.floor(this.rand() * (sp.litter[1] - sp.litter[0] + 1)));
    for (let i = 0; i < n; i++) {
      this.add(sp, a.x + (this.rand() - 0.5) * 2, a.z + (this.rand() - 0.5) * 2, 0, 0.6);
      this.tally.born++;
      a.energy -= 0.12;
    }
  }

  // ------------------------------------------------------------------ choices

  private think(a: Animal): void {
    const sp = a.sp;
    if (sp.grazes) {
      const foe = this.danger(a);
      if (foe) {
        const dx = a.x - foe.x;
        const dz = a.z - foe.z;
        const d = Math.hypot(dx, dz) || 1;
        // Away, veering, and round the rim rather than into it.
        const side = (a.id % 2 ? 1 : -1) * 0.5;
        a.gx = a.x + (dx / d - (dz / d) * side) * 22 + (this.land.x - a.x) * 0.12;
        a.gz = a.z + (dz / d + (dx / d) * side) * 22 + (this.land.z - a.z) * 0.12;
        a.state = 'flee';
        a.thinkT = 0.35 + this.rand() * 0.3;
        return;
      }
    }
    if (a.state === 'hunt' && a.target?.alive && a.wind > 0.05) return;
    if (a.state === 'eat' && a.meal && a.meal.meat > 0.02 && a.energy < 0.98) return;
    a.meal = null;
    if (sp.carrion && a.energy < 0.8) {
      const c = this.nearest(this.carcasses, a, sp.sight, (q) => q.meat > 0.05);
      if (c) {
        if (Math.hypot(c.x - a.x, c.z - a.z) < 1.6) {
          a.meal = c;
          a.state = 'eat';
        } else this.head(a, c.x, c.z);
        return;
      }
    }
    if (sp.berries && a.energy < 0.75 && this.land.bush) {
      const b = this.land.bush(a.x, a.z, 70);
      if (b) {
        if (Math.hypot(b.x - a.x, b.z - a.z) < 2.6) {
          a.energy = Math.min(1, a.energy + 0.14 * (this.land.berries?.(b.x, b.z, 0.5, 1) ?? 0));
          a.state = 'rest';
          a.thinkT = 2.5;
        } else this.head(a, b.x, b.z);
        return;
      }
    }
    if (sp.prey.length && a.energy < 0.62) {
      const left = this.counts();
      let best: Animal | null = null;
      let bs = Infinity;
      for (const q of this.animals) {
        const rank = sp.prey.indexOf(q.sp.id);
        if (rank < 0 || !q.alive || left[q.sp.id] <= HIDDEN) continue;
        const d = Math.hypot(q.x - a.x, q.z - a.z);
        const s = d * (0.6 + 0.4 * sizeOf(q)) + rank * 9;
        if (d < sp.sight && s < bs) {
          bs = s;
          best = q;
        }
      }
      if (best) {
        a.target = best;
        a.state = 'hunt';
        return;
      }
    }
    if (sp.grazes && a.energy < 0.93) {
      const here = this.grass[this.cell(a.x, a.z)];
      if (here > 0.14) {
        a.state = 'graze';
        a.thinkT = 2 + this.rand() * 3;
        return;
      }
      // Greener somewhere near?
      let bx = 0, bz = 0, bg = here;
      for (let i = 0; i < 5; i++) {
        const t = this.rand() * Math.PI * 2;
        const r = 10 + this.rand() * 26;
        const x = a.x + Math.cos(t) * r;
        const z = a.z + Math.sin(t) * r;
        if (Math.hypot(x - this.land.x, z - this.land.z) > this.land.radius) continue;
        const g = this.grass[this.cell(x, z)];
        if (g > bg) {
          bg = g;
          bx = x;
          bz = z;
        }
      }
      if (bg > here) return this.head(a, bx, bz);
    }
    // Still on the way somewhere, or time to choose somewhere new: near its own kind, mostly.
    if (a.state === 'roam' && Math.hypot(a.gx - a.x, a.gz - a.z) > 1.5) return;
    if (this.rand() < 0.4) {
      a.state = 'rest';
      a.thinkT = 2 + this.rand() * 5;
      return;
    }
    const kin = this.rand() < 0.65 ? this.nearest(this.animals, a, 80, (q) => q !== a && q.sp === sp) : null;
    const c = kin ?? a;
    const t = this.rand() * Math.PI * 2;
    const r = 4 + this.rand() * (kin ? 9 : 26);
    this.head(a, c.x + Math.cos(t) * r, c.z + Math.sin(t) * r);
  }

  private head(a: Animal, x: number, z: number): void {
    const dx = x - this.land.x;
    const dz = z - this.land.z;
    const k = Math.min(1, (this.land.radius * 0.96) / (Math.hypot(dx, dz) || 1));
    a.gx = this.land.x + dx * k;
    a.gz = this.land.z + dz * k;
    a.state = 'roam';
  }

  private danger(a: Animal): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null;
    let bd = a.sp.sight;
    for (const q of this.animals) {
      if (!q.alive || !q.sp.prey.includes(a.sp.id)) continue;
      const d = Math.hypot(q.x - a.x, q.z - a.z);
      // One that is not hunting is let come closer.
      if (d < bd && (q.state === 'hunt' || d < a.sp.sight * 0.35)) {
        bd = d;
        best = q;
      }
    }
    return best ?? this.land.person?.(a.x, a.z, a.sp.role === 'boar' ? 3.5 : 6) ?? null;
  }

  private nearest<T extends { x: number; z: number }>(list: readonly T[], a: Animal, range: number, ok: (q: T) => boolean): T | null {
    let best: T | null = null;
    let bd = range;
    for (const q of list) {
      if (!ok(q)) continue;
      const d = Math.hypot(q.x - a.x, q.z - a.z);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    return best;
  }
}
