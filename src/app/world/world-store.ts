import { computed, Injectable, signal, type Signal } from '@angular/core';
import type { EventKind, HudState, MapMarks, MapView, PerfView, ResumeInfo, Tool, WorldHandle } from './engine/ctx';
import { same } from './same';

export type Panel = 'people' | 'works' | 'powers' | 'options' | 'keys' | 'sandbox';

export const EVENT_KINDS: Record<EventKind, { icon: string; label: string }> = {
  combat: { icon: 'swords', label: 'Combat' },
  rift: { icon: 'blur_on', label: 'Rifts' },
  duel: { icon: 'sports_martial_arts', label: 'Spars' },
  travel: { icon: 'conversion_path', label: 'Journeys' },
  ultimate: { icon: 'bolt', label: 'Ultimates' },
  fall: { icon: 'heart_broken', label: 'Losses' },
  life: { icon: 'auto_awesome', label: 'Life' },
  victory: { icon: 'verified_user', label: 'Victories' },
  craft: { icon: 'construction', label: 'Creations' },
  war: { icon: 'flag', label: 'Wars' },
  pirate: { icon: 'sailing', label: 'Pirates' },
  wild: { icon: 'pets', label: 'Wildlife' },
  deed: { icon: 'emoji_people', label: 'Deeds' },
  show: { icon: 'theater_comedy', label: 'Shows' },
  venture: { icon: 'hiking', label: 'Ventures' },
};

/**
 * The running world, as the rest of the app sees it. The world reports its whole state ten times a
 * second; each part of the HUD reads a slice of it, and is only drawn again when its own slice
 * says something new.
 */
@Injectable({ providedIn: 'root' })
export class WorldStore {
  private readonly handle = signal<WorldHandle | null>(null);
  private readonly hud = signal<HudState | null>(null);

  readonly progress = signal(0);
  readonly progressLabel = signal('Preparing');
  readonly error = signal<string | null>(null);
  /** Set when a saved universe was continued. */
  readonly resume = signal<ResumeInfo | null>(null);
  readonly started = signal(false);
  readonly muted = signal(false);
  readonly ready = computed(() => this.handle() !== null);
  /** Running and reporting. */
  readonly live = computed(() => this.started() && this.hud() !== null);
  readonly saving = computed(() => this.handle()?.saving ?? true);

  readonly simTime = this.slice((h) => Math.floor(h.simTime), 0);
  readonly counts = this.slice(({ wielders, citizens, hollow, rifts, defeated }) => ({ wielders, citizens, hollow, rifts, defeated }), null);
  readonly realms = this.slice((h) => h.realms, []);
  /** Newest first. What has been reported never changes, so the newest one's id tells lists apart. */
  readonly events = computed(() => this.hud()?.events ?? [], { equal: (a, b) => a.length === b.length && a[0]?.id === b[0]?.id });
  readonly selected = this.slice((h) => h.selected, null);
  readonly made = this.slice((h) => h.made, []);
  readonly followedId = this.slice((h) => h.followedId, null);
  readonly mode = this.slice((h) => h.mode, 'director');
  readonly caption = this.slice((h) => h.caption, '');
  readonly speed = this.slice((h) => h.speed, 1);
  readonly mouseLook = this.slice((h) => h.mouseLook, false);
  readonly fps = this.slice((h) => h.fps, 0);
  readonly clock = this.slice((h) => h.clock, '');
  readonly aim = this.slice((h) => h.aim, '');
  readonly fellowship = this.slice((h) => h.fellowship, null);
  readonly thinking = this.slice((h) => h.thinking, '');
  readonly tool = this.slice((h) => h.tool, null);
  readonly tactics = this.slice((h) => h.tactics, '');

  /** The one panel open over the world, if any. */
  readonly panel = signal<Panel | null>(null);

  private slice<T>(pick: (h: HudState) => T, none: T): Signal<T> {
    return computed(
      () => {
        const h = this.hud();
        return h ? pick(h) : none;
      },
      { equal: same },
    );
  }

  /** Build the world inside `stage`. The returned function takes it down again, even half-built. */
  open(stage: HTMLElement): () => void {
    let gone = false;
    void (async () => {
      try {
        const { createWorld } = await import('./engine/world');
        const handle = await createWorld(stage, {
          onProgress: (p, label) => {
            this.progress.set(p);
            this.progressLabel.set(label);
          },
          onState: (s) => this.hud.set(s),
          onResume: (info) => this.resume.set(info),
        });
        if (gone) handle.dispose();
        else this.handle.set(handle);
      } catch (e) {
        console.error(e);
        this.error.set(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      gone = true;
      this.handle()?.dispose();
      this.handle.set(null);
      this.hud.set(null);
      this.started.set(false);
    };
  }

  start(): void {
    this.handle()?.start();
    this.started.set(this.ready());
  }

  setCovered(covered: boolean): void {
    this.handle()?.setCovered(covered);
  }

  setSpeed(s: number): void {
    this.handle()?.setSpeed(s);
  }

  setTool(t: Tool | null): void {
    this.handle()?.setTool(t);
  }

  setThinking(on: boolean): void {
    this.handle()?.setThinking(on);
  }

  togglePause(): void {
    this.setSpeed(this.speed() > 0 ? 0 : 1);
  }

  setMode(m: 'director' | 'free'): void {
    this.handle()?.setMode(m);
  }

  followNext(): void {
    this.handle()?.followNext();
  }

  followStep(dir: 1 | -1): void {
    this.handle()?.followStep(dir);
  }

  followId(id: number): boolean {
    return this.handle()?.followId(id) ?? false;
  }

  followName(name: string): boolean {
    const p = this.handle()?.people().find((q) => q.name === name && q.alive);
    return !!p && this.followId(p.id);
  }

  focusRealm(id: string): void {
    this.handle()?.focusRealm(id);
  }

  /** Fly to a ship, the pirates' cove or a herd (see WorldHandle.visit). */
  visit(key: string): void {
    this.handle()?.visit(key);
  }

  visitWork(id: string): void {
    this.handle()?.visitWork(id);
  }

  toggleMute(): void {
    const h = this.handle();
    if (h) this.muted.set(h.toggleMute());
  }

  togglePanel(p: Panel): void {
    this.panel.update((open) => (open === p ? null : p));
  }

  async newUniverse(): Promise<void> {
    await this.handle()?.newUniverse();
  }

  // Read on demand by whatever shows them, as they are costly or change all the time.
  readonly people = () => this.handle()?.people() ?? [];
  readonly works = () => this.handle()?.works() ?? [];
  readonly powers = () => this.handle()?.powers() ?? null;
  readonly map = (): MapView | null => this.handle()?.map() ?? null;
  readonly mapMarks = (): MapMarks | null => this.handle()?.mapMarks() ?? null;
  readonly mapImage = (n: number) => this.handle()?.mapImage(n) ?? null;
  readonly perf = (): PerfView | null => this.handle()?.perf() ?? null;
}
