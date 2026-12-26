/**
 * Now and then somebody has a thought of their own, from a language model on this computer (by way
 * of the server: src/server/mind.ts). It chooses among what they could do anyway, and the planner
 * carries it out; the world never waits for an answer and doesn't mind if none comes.
 *
 * A model at work takes so much of the processor's memory traffic that the picture runs at little more
 * than half its speed (70 to 40 frames a second), however few threads it has. So people only think
 * while nobody is watching the world move: when it is paused, or behind the statistics.
 */
import type { AmbitionAnswer, Mind, MindAsk, TalkAnswer } from '../../../../shared/mind';
import type { Person } from '../people/people';
import type { Choice } from './quest';
import type { Simulation } from '../sim';
import { goalText } from './will';

/** Real seconds between thoughts, and between looks for a model while there is none. */
const EVERY = 10;
const RETRY = 45;

export class Thoughts {
  on = true;
  /** For the options panel. */
  status = 'Thinks while the world is paused or you read the statistics';
  private wait = 4;
  private model: string | null = null;
  private asking: AbortController | null = null;
  /** When each was last given a thought, so that it goes round. */
  private readonly had = new WeakMap<Person, number>();
  private n = 0;

  constructor(private readonly sim: Simulation) {}

  /** The world is being watched again: drop a thought that isn't finished. */
  hush(): void {
    this.asking?.abort();
  }

  /** `focus` is whoever the observer is looking at. `real` seconds have passed, with nobody watching. */
  update(real: number, focus: Person | null, at: { distanceTo(p: Person['pos']): number }): void {
    if (!this.on || this.asking) return;
    this.wait -= real;
    if (this.wait > 0) return;
    this.wait = EVERY;
    this.asking = new AbortController();
    void this.think(focus, at)
      .catch(() => undefined)
      .finally(() => (this.asking = null));
  }

  private async think(focus: Person | null, at: { distanceTo(p: Person['pos']): number }): Promise<void> {
    if (!this.model) {
      const res = await fetch('/api/mind', { signal: AbortSignal.timeout(4000) });
      this.model = res.ok ? ((await res.json()) as { model: string | null }).model : null;
      this.status = this.model ? `${this.model} · thinks while the world is paused or you read the statistics, so as not to slow it down` : 'No language model found: people follow their own plans';
      if (!this.model) {
        this.wait = RETRY;
        return;
      }
    }
    const p = this.next(focus, at);
    if (!p) return;
    this.had.set(p, this.sim.time);
    const other = this.sim.people.find((q) => q !== p && q.alive && q.realm === p.realm && (q === p.partner || (p.quest?.goal === 'join' && q === p.quest.gathering?.host)));
    if (other && ++this.n % 2) await this.talk(p, other);
    else await this.ambition(p);
  }

  /** Whoever is being watched first, then those who matter near the camera. */
  private next(focus: Person | null, at: { distanceTo(p: Person['pos']): number }): Person | null {
    const { sim } = this;
    let best: Person | null = null;
    let bs = -Infinity;
    for (const p of sim.people) {
      if (!p.alive || p.kind === 'mentor' || p.inTransit || p.venture) continue;
      const since = sim.time - (this.had.get(p) ?? sim.time - 900);
      if (since < 60) continue;
      const f = sim.deeds.company.fellowshipOf(p.name);
      const score = Math.min(since, 900) / 300 + (p === focus ? 6 : 0) + (at.distanceTo(p.pos) < 120 ? 1.5 : 0) + (f?.founder === p.name ? 1.5 : 0) + Math.min(1, p.wins / 20) + Math.random();
      if (score > bs) {
        bs = score;
        best = p;
      }
    }
    return best;
  }

  private mind(p: Person): Mind {
    const w = p.will;
    const f = this.sim.deeds.company.fellowshipOf(p.name);
    return {
      name: p.name,
      title: `${p.race.name} ${p.title}${f ? ` (${f.founder === p.name ? 'founder' : 'member'} of ${f.name})` : ''}`,
      home: p.home.def.name,
      nature: w.nature(),
      mood: w.mood > 0.4 ? 'glad' : w.mood > -0.1 ? 'even' : w.mood > -0.5 ? 'troubled' : 'bitter',
      friends: w.friends().slice(0, 4),
      rivals: w.rivals().slice(0, 3),
      memories: w.memories.slice(0, 5).map((m) => m.text),
    };
  }

  private scene(p: Person): string {
    const { sim } = this;
    const t = sim.society.tribeOf(p.realm);
    return `It is ${sim.day.label().split(' ·')[0].toLowerCase()} in ${p.realm.def.name}.${sim.besieged(p.realm) ? ' The Hollow are about.' : ''}${t.need('food') > 0.7 ? ' Food is short.' : ''}`;
  }

  private async ask<T>(body: MindAsk): Promise<T | null> {
    const res = await fetch('/api/mind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(50_000), ...(this.asking ? [this.asking.signal] : [])]) });
    if (res.status === 200) return (await res.json()) as T;
    // 204: nothing this time. See whether the model is still there before asking again.
    this.model = null;
    return null;
  }

  private async ambition(p: Person): Promise<void> {
    const { sim } = this;
    const seen = new Set<string>();
    const choices: Choice[] = p.hidden ? [] : sim.deeds.prospects.options(p, 6).map((o) => o.choice).filter((c) => {
      const t = this.say(c);
      return !seen.has(t) && !!seen.add(t);
    });
    if (choices.length < 2) return;
    const a = await this.ask<AmbitionAnswer>({ kind: 'ambition', who: this.mind(p), scene: this.scene(p), choices: choices.map((c) => this.say(c)) });
    const c = a && choices[a.choice];
    if (!a || !c || !p.alive) return;
    p.will.thought = a.thought;
    p.will.ambition = { goal: c.goal, ...(c.who && { who: c.who.name }), ...(c.where && { where: c.where.def.id }), until: sim.time + 600 };
    if (!p.quest) p.willAt = Math.min(p.willAt, sim.time + 5);
  }

  private async talk(p: Person, q: Person): Promise<void> {
    const like = p.will.likes(q.name) + q.will.likes(p.name);
    const a = await this.ask<TalkAnswer>({ kind: 'talk', a: this.mind(p), b: this.mind(q), between: like > 0.6 ? 'friends' : like < -0.4 ? 'rivals' : like > 0.1 ? 'acquaintances' : 'near strangers', scene: this.scene(p) });
    if (!a) return;
    const by = a.after === 'closer' ? 0.12 : a.after === 'apart' ? -0.15 : 0;
    for (const [x, y, own, other] of [[p, q, a.first, a.second], [q, p, a.second, a.first]] as const) {
      x.will.bond(y.name, by);
      x.will.thought = own;
      x.will.remember(`${y.name} said: “${other}”`.slice(0, 200), by, this.sim.time);
    }
  }

  private say(c: Choice): string {
    return goalText(c.goal, c.who?.name, c.where?.def.name);
  }
}
