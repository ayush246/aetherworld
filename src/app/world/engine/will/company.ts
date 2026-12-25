/** The company people keep: feasts, music and oaths round a fire, and the fellowships that come of them. */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import { pick } from '../maths';
import type { Person } from '../people/people';
import { about, first, type Quest } from './quest';
import type { Realm } from '../land/realm';
import type { Simulation } from '../sim';
import { owned } from '../society/tribe';

/** People round a fire or a drummer. */
export interface Gathering {
  kind: 'feast' | 'music' | 'oath';
  realm: Realm;
  at: THREE.Vector3;
  host: Person;
  until: number;
  guests: Set<Person>;
}

export interface Fellowship {
  name: string;
  css: string;
  founder: string;
  realm: string;
  members: string[];
}

const FELLOW_A = ['Lantern', 'Ember', 'Quiet', 'Silver', 'Crooked', 'Wandering', 'Thorn', 'Morning', 'Iron', 'Laughing', 'Hidden', 'River'];
const FELLOW_B = ['Company', 'Circle', 'Hands', 'Hearth', 'Watch', 'Table', 'Kin', 'Lodge', 'Band', 'Keepers'];
const FELLOW_CSS = ['#ffd27a', '#8fe8c0', '#ff9d8a', '#b7b0ff', '#8fd0ff', '#f0a8d8', '#c8e07a', '#e8c0a0'];
const _v = new THREE.Vector3();

export class Company {
  readonly fellowships: Fellowship[] = [];
  readonly gatherings: Gathering[] = [];

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation) {}

  fellowshipOf(name: string): Fellowship | null {
    return this.fellowships.find((f) => f.members.includes(name)) ?? null;
  }

  /** Start a fellowship. */
  found(p: Person, q: Quest): string | null {
    if (this.fellowshipOf(p.name) || this.fellowships.length >= 12) return null;
    const taken = new Set(this.fellowships.map((f) => f.name));
    let name = '';
    for (let i = 0; i < 20 && (!name || taken.has(name)); i++) name = `The ${pick(FELLOW_A)} ${pick(FELLOW_B)}`;
    this.fellowships.push({ name, css: FELLOW_CSS[this.fellowships.length % FELLOW_CSS.length], founder: p.name, realm: p.home.def.id, members: [p.name] });
    this.gather(p, q, 'oath', 45);
    p.will.remember(`Founded ${name}`, 0.8, this.sim.time);
    return name;
  }

  /** Friends of a member are asked in. */
  welcome(a: Person, b: Person): void {
    const fa = this.fellowshipOf(a.name), fb = this.fellowshipOf(b.name);
    if (!!fa === !!fb) return;
    const [f, p, by] = fa ? [fa, b, a] : [fb!, a, b];
    if (f.members.length >= 12 || p.will.likes(by.name) < 0.22 || p.kind === 'mentor') return;
    f.members.push(p.name);
    p.will.remember(`Joined ${f.name}`, 0.5, this.sim.time);
  }

  /** Call people together round what the quest has set up. */
  gather(p: Person, q: Quest, kind: Gathering['kind'], seconds: number): void {
    const g: Gathering = { kind, realm: p.realm, at: q.at.clone(), host: p, until: this.sim.time + seconds, guests: new Set() };
    this.gatherings.push(g);
    q.gathering = g;
    q.steps = [...q.steps.slice(0, q.i + 1), { id: 'stay', cost: 0 }];
    // Those near enough to notice think about it at once.
    for (const x of this.sim.people) if (!x.quest && about(p, x, 90)) x.willAt = Math.min(x.willAt, this.sim.time);
  }

  /** Being there, as host or guest. False once it is over. */
  attend(p: Person, q: Quest, dt: number): boolean {
    const g = q.gathering;
    if (!g || this.sim.time > g.until) return false;
    const host = g.host === p;
    p.activity = g.kind === 'music' ? (host ? 'Playing the drum' : `Dancing to ${owned(first(g.host))} drum`) : g.kind === 'feast' ? (host ? 'Hosting a feast' : `Feasting with ${first(g.host)}`) : host ? 'Swearing in a fellowship' : `Listening to ${first(g.host)}`;
    if (Math.random() < dt * (g.kind === 'music' ? 1.1 : 0.35)) p.wave = 1;
    if (host) {
      if (g.kind === 'music' && Math.random() < dt * 2 && p.camDist < 70) this.ctx.glow.emit({ pos: p.center, count: 1, speed: 0.6, vel: _v.set(0, 1.4, 0), color: p.color, size: 0.3, life: 1.2, intensity: 2.5, sprite: 'star' });
      return true;
    }
    if (g.guests.has(p)) return true;
    // Just arrived.
    const now = this.sim.time;
    p.will.bond(g.host.name, 0.14);
    g.host.will.bond(p.name, 0.1);
    for (const x of [...g.guests].slice(-3)) {
      p.will.bond(x.name, 0.07);
      x.will.bond(p.name, 0.07);
    }
    g.guests.add(p);
    if (g.kind === 'feast') p.hunger = Math.max(0, p.hunger - 0.5);
    p.will.remember(g.kind === 'feast' ? `Ate at ${owned(g.host.name)} fire` : g.kind === 'music' ? `Danced to ${owned(g.host.name)} drum` : `Heard ${g.host.name} speak`, 0.3, now);
    if (g.kind === 'oath') this.welcome(g.host, p);
    return true;
  }

  update(): void {
    for (let i = this.gatherings.length - 1; i >= 0; i--) {
      const g = this.gatherings[i];
      if (this.sim.time > g.until || !g.host.alive || g.host.quest?.gathering !== g) {
        g.until = Math.min(g.until, this.sim.time);
        this.gatherings.splice(i, 1);
      }
    }
  }

  load(saved: unknown): void {
    if (!Array.isArray(saved)) return;
    for (const f of (saved as Fellowship[]).slice(0, 16)) {
      if (typeof f?.name === 'string' && Array.isArray(f.members)) this.fellowships.push({ name: f.name, css: String(f.css), founder: String(f.founder), realm: String(f.realm), members: f.members.filter((m) => typeof m === 'string').slice(0, 12) });
    }
  }
}
