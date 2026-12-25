/**
 * Factions: the five powers that contend for the realms. Each begins with two homelands; the
 * Nexus stands apart and belongs to nobody.
 *
 * - Every pair of factions has a front between them where tension builds (from raids, old
 *   grudges, ambition and fear of whoever is strongest) until it breaks into war.
 * - At war, their tribes send warbands to storm each other's realms (campaigns.ts). A stormed realm
 *   changes hands: its new holder's colours go up and its people fight for them.
 * - Conquest does not last by itself. Occupied realms grow restless: fastest under a holder they
 *   hate, that is weak at home, that has taken many, or that lets them go hungry. In the end they
 *   rise and go back to their own people. A strong holder on good terms may keep one for hours. Wars wear both sides
 *   out and end in a truce, and everyone turns on a power that grows too great.
 *
 * Rules only, no three.js: campaigns.ts supplies how strong each realm is and acts on the news.
 */

export type FactionId = 'cinder' | 'verdant' | 'iron' | 'veil' | 'tempest';

export interface FactionDef {
  id: FactionId;
  name: string;
  color: number;
  css: string;
  /** Second colour, for trim. */
  trim: number;
  motto: string;
  /** How quick to quarrel, 0…1. */
  temper: number;
  homes: [string, string];
}

export const FACTIONS: readonly FactionDef[] = [
  { id: 'cinder', name: 'Cinder Pact', color: 0xc8361e, css: '#ff6a48', trim: 0xe0a040, motto: 'What burns, bends.', temper: 0.9, homes: ['ember', 'shatter'] },
  { id: 'verdant', name: 'Verdant Accord', color: 0x2f8a4a, css: '#62d98a', trim: 0xd8d090, motto: 'Root, branch and claw.', temper: 0.35, homes: ['arcane', 'wild'] },
  { id: 'iron', name: 'Iron Concord', color: 0xb8862a, css: '#ffc95a', trim: 0x4a4e58, motto: 'The wall remembers.', temper: 0.5, homes: ['forge', 'citadel'] },
  { id: 'veil', name: 'Veiled Court', color: 0x6a34a8, css: '#b98aff', trim: 0x30d0b0, motto: 'You will not see us win.', temper: 0.7, homes: ['umbra', 'mirage'] },
  { id: 'tempest', name: 'Tempest League', color: 0x2a62b8, css: '#6fb0ff', trim: 0xe86ad0, motto: 'Think first. Strike first.', temper: 0.6, homes: ['mind', 'circuit'] },
];

export function factionById(id: string | null | undefined): FactionDef | null {
  return FACTIONS.find((f) => f.id === id) ?? null;
}

/** The faction a realm belongs to by birth (null for the Nexus). */
export function nativeFaction(realm: string): FactionDef | null {
  return FACTIONS.find((f) => f.homes.includes(realm)) ?? null;
}

/** Seconds a truce holds, and about how long both sides can keep a war going. */
const TRUCE = 600;
const WAR_LASTS = 800;
/** Seconds of occupation before a realm rises, under a holder no stronger than itself and neither liked nor hated. */
const RESTLESS = 900;

export interface Front {
  a: FactionId;
  b: FactionId;
  war: boolean;
  /** 0 calm … 1 war. */
  tension: number;
  /** During a war: how worn out both sides are, 0…1. */
  weary: number;
  /** Sim time until which a truce holds. */
  truce: number;
}

export type FactionNews =
  | { kind: 'war'; a: FactionDef; b: FactionDef; feared: boolean }
  | { kind: 'truce'; a: FactionDef; b: FactionDef }
  | { kind: 'revolt'; realm: string; from: FactionDef; to: FactionDef };

export interface FactionsSave {
  held: Record<string, FactionId>;
  unrest: Record<string, number>;
  fronts: { a: FactionId; b: FactionId; war: boolean; tension: number; weary: number; truce: number }[];
}

export class Factions {
  private readonly held = new Map<string, FactionDef>();
  /** 0 content … 1 in revolt, for realms held by someone other than their own people. */
  readonly unrest = new Map<string, number>();
  readonly fronts: Front[] = [];

  constructor(rand: () => number = Math.random) {
    for (const f of FACTIONS) for (const h of f.homes) this.held.set(h, f);
    FACTIONS.forEach((a, i) => {
      for (const b of FACTIONS.slice(i + 1)) this.fronts.push({ a: a.id, b: b.id, war: false, tension: 0.1 + rand() * 0.6, weary: 0, truce: 0 });
    });
    // Somewhere it is already close to breaking.
    const near = this.fronts[Math.floor(rand() * this.fronts.length)];
    if (near) near.tension = 0.92;
  }

  holder(realm: string): FactionDef | null {
    return this.held.get(realm) ?? null;
  }

  occupied(realm: string): boolean {
    return this.holder(realm) !== nativeFaction(realm);
  }

  realmsOf(f: FactionDef): string[] {
    return [...this.held].filter(([, h]) => h === f).map(([r]) => r);
  }

  front(a: FactionDef, b: FactionDef): Front | null {
    return this.fronts.find((x) => (x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id)) ?? null;
  }

  atWar(a: FactionDef | null, b: FactionDef | null): boolean {
    return !!a && !!b && a !== b && !!this.front(a, b)?.war;
  }

  enemies(f: FactionDef): FactionDef[] {
    return FACTIONS.filter((o) => this.atWar(f, o));
  }

  /** Not fighting each other, and fighting the same enemy. */
  allied(a: FactionDef, b: FactionDef): boolean {
    return a !== b && !this.atWar(a, b) && this.enemies(a).some((e) => this.atWar(b, e));
  }

  /** Something happened that one side will hold against the other (or, below 0, in its favour). */
  provoke(a: FactionDef | null, b: FactionDef | null, by: number): void {
    const f = a && b && a !== b ? this.front(a, b) : null;
    if (f && !f.war) f.tension = Math.max(0, Math.min(1, f.tension + by));
  }

  /** `by` has stormed a realm. */
  capture(realm: string, by: FactionDef): void {
    const from = this.holder(realm);
    if (!from || from === by) return;
    this.held.set(realm, by);
    if (this.occupied(realm)) this.unrest.set(realm, 0);
    else this.unrest.delete(realm);
    const f = this.front(from, by);
    if (f) f.weary = Math.min(1, f.weary + 0.3);
  }

  /** Each faction's share of all power (they add up to 1), from how strong each realm is. */
  shares(strength: (realm: string) => number): Map<FactionId, number> {
    const out = new Map<FactionId, number>(FACTIONS.map((f) => [f.id, 0]));
    let total = 0;
    for (const [realm, f] of this.held) {
      // Unwilling subjects are worth less.
      const s = Math.max(0.01, strength(realm)) * (1 - 0.6 * (this.unrest.get(realm) ?? 0));
      out.set(f.id, out.get(f.id)! + s);
      total += s;
    }
    for (const [k, v] of out) out.set(k, v / total);
    return out;
  }

  /**
   * Let time pass. `strength` is how strong a realm is; `grudge` how badly two factions' peoples
   * get on (-1 friends … 1 enemies); `hardship` how badly a realm's people are doing (0 … 1).
   */
  tick(now: number, dt: number, strength: (realm: string) => number, grudge: (a: FactionDef, b: FactionDef) => number, hardship: (realm: string) => number = () => 0): FactionNews[] {
    const news: FactionNews[] = [];
    const share = this.shares(strength);
    const wars = (f: FactionDef) => this.enemies(f).length;
    for (const f of this.fronts) {
      const a = factionById(f.a)!;
      const b = factionById(f.b)!;
      const standing = this.realmsOf(a).length > 0 && this.realmsOf(b).length > 0;
      if (f.war) {
        f.weary += dt / WAR_LASTS;
        if (f.weary < 1 && standing) continue;
        f.war = false;
        f.weary = 0;
        f.tension = 0.1;
        f.truce = now + TRUCE;
        news.push({ kind: 'truce', a, b });
        continue;
      }
      if (now < f.truce || !standing) continue;
      // Fear of the strongest: past three tenths of all power, everyone else grows wary.
      const top = Math.max(share.get(a.id)!, share.get(b.id)!);
      const fear = Math.max(0, top - 0.3);
      const pace = 0.00005 + 0.0004 * ((a.temper + b.temper) / 2) + 0.0005 * grudge(a, b) + 0.008 * fear;
      // Fighting on the same side eases old quarrels.
      f.tension = Math.max(0, f.tension + dt * (this.allied(a, b) ? -0.0008 : pace));
      if (f.tension < 1) continue;
      f.tension = 1;
      // One war at a time, unless it is to bring down whoever is on top.
      const feared = fear > 0.05;
      const strong = share.get(a.id)! > share.get(b.id)! ? a : b;
      const weak = strong === a ? b : a;
      if (wars(weak) > 0 || wars(strong) > (feared ? 2 : 0)) continue;
      f.war = true;
      f.weary = 0;
      news.push({ kind: 'war', a: weak, b: strong, feared });
    }
    for (const [realm, holder] of this.held) {
      const own = nativeFaction(realm)!;
      if (own === holder) continue;
      const taken = this.realmsOf(holder).filter((r) => this.occupied(r)).length;
      const willing = this.realmsOf(holder).filter((r) => !this.occupied(r));
      // How the holder's own realms measure up to this one: a power with nothing behind it holds nobody down.
      const might = willing.reduce((s, r) => s + strength(r), 0) / Math.max(0.01, 2 * strength(realm));
      const pressure = 1.6 - 0.6 * Math.min(2, might) + 0.9 * grudge(own, holder) + 0.3 * (taken - 1) + 0.8 * hardship(realm);
      const u = (this.unrest.get(realm) ?? 0) + (dt / RESTLESS) * Math.max(0.15, Math.min(2.5, pressure));
      this.unrest.set(realm, u);
      if (u < 1) continue;
      this.held.set(realm, own);
      this.unrest.delete(realm);
      news.push({ kind: 'revolt', realm, from: holder, to: own });
    }
    return news;
  }

  save(): FactionsSave {
    const r = (x: number) => Math.round(x * 1000) / 1000;
    return {
      held: Object.fromEntries([...this.held].map(([k, f]) => [k, f.id])),
      unrest: Object.fromEntries([...this.unrest].map(([k, v]) => [k, r(v)])),
      fronts: this.fronts.map((f) => ({ ...f, tension: r(f.tension), weary: r(f.weary), truce: Math.round(f.truce) })),
    };
  }

  /** Anything missing or malformed keeps its starting value. */
  load(s: Partial<FactionsSave> | undefined): void {
    if (!s || typeof s !== 'object') return;
    const unit = (v: unknown) => Math.max(0, Math.min(1, Number(v) || 0));
    for (const realm of this.held.keys()) {
      const f = factionById(s.held?.[realm]);
      if (f) this.held.set(realm, f);
      if (this.occupied(realm)) this.unrest.set(realm, unit(s.unrest?.[realm]));
      else this.unrest.delete(realm);
    }
    for (const f of this.fronts) {
      const was = Array.isArray(s.fronts) ? s.fronts.find((x) => x?.a === f.a && x?.b === f.b) : null;
      if (!was) continue;
      f.war = !!was.war;
      f.tension = unit(was.tension);
      f.weary = unit(was.weary);
      f.truce = Number(was.truce) || 0;
    }
  }
}
