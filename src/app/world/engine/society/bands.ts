/** A warband: a few wielders of one tribe, out on one errand together. Who sends them, and why: campaigns.ts. */
import * as THREE from 'three';
import type { Hollow } from '../hollow/hollow';
import type { Person } from '../people/people';
import type { Realm } from '../land/realm';
import type { Res } from './resources';
import type { Tribe } from './tribe';

const _v = new THREE.Vector3();

export type BandGoal = 'raid' | 'conquer' | 'purge' | 'aid';
type BandPhase = 'muster' | 'march' | 'act' | 'return';

export class Band {
  readonly members: Person[] = [];
  phase: BandPhase = 'muster';
  t = 0;
  phaseT = 0;
  /** Seconds the raiders have held the stockpile unopposed. */
  hold = 0;
  loot: { kind: Res; amount: number } | null = null;

  constructor(
    readonly tribe: Tribe,
    readonly goal: BandGoal,
    readonly realm: Realm,
    /** Raids and conquests: whose stockpile. */
    readonly victim: Tribe | null,
    /** Purges: the nest to tear down. */
    readonly nest: Hollow | null,
    readonly want: Res | null,
  ) {}

  /** Come to fight the people of the realm, for their goods or for all of it. */
  get attack(): boolean {
    return this.goal === 'raid' || this.goal === 'conquer';
  }

  get leader(): Person | null {
    return this.members[0] ?? null;
  }

  get objective(): THREE.Vector3 {
    if (this.attack && this.victim) return this.victim.stockpile;
    if (this.nest) return this.nest.pos;
    return this.realm.plaza;
  }

  get label(): string {
    if (this.goal === 'raid') return this.phase === 'return' ? `Carrying spoils home` : `Raiding the ${this.victim?.name}`;
    if (this.goal === 'conquer') return this.phase === 'return' ? 'Marching home from war' : `Storming ${this.realm.def.name}`;
    if (this.goal === 'purge') return 'Marching on a Hollow nest';
    return `Aiding ${this.realm.def.name}`;
  }

  /** Where a member should be now (null: free to do as they please). */
  orderFor(p: Person): { realm: Realm; pos: THREE.Vector3; why: string } | null {
    const i = this.members.indexOf(p);
    if (i < 0) return null;
    const a = (i / Math.max(1, this.members.length)) * Math.PI * 2 + 0.6;
    const ring = (c: THREE.Vector3, r: number) => _v.set(c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r).clone();
    switch (this.phase) {
      case 'muster':
        return { realm: this.tribe.realm, pos: ring(this.tribe.stockpile, 4.5), why: `Mustering a warband` };
      case 'return':
        return { realm: this.tribe.realm, pos: ring(this.tribe.stockpile, 3.5), why: this.loot ? 'Carrying spoils home' : 'Heading home' };
      default: {
        const lead = this.leader;
        // Followers keep to the leader on the way; everyone closes on the objective.
        if (lead && lead !== p && lead.realm === this.realm && lead.realm === p.realm && lead.pos.distanceTo(this.objective) > 20) {
          return { realm: this.realm, pos: ring(lead.pos, 2.5), why: this.label };
        }
        return { realm: this.realm, pos: ring(this.objective, this.attack ? 3.5 : 7), why: this.label };
      }
    }
  }
}

