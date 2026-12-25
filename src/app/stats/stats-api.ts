import { httpResource, type HttpResourceRequest } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, Injectable, linkedSignal, signal, type Signal, untracked } from '@angular/core';
import type { ChroniclePage, PersonStat, Sample, ServerInfo, Summary } from '../../shared/stats';

/** Something fetched that stays on screen while a newer version is on its way. */
export interface Live<T> {
  value: Signal<T | undefined>;
  error: Signal<string | null>;
}

export const RANGES = [
  { hours: 1, label: 'Last hour' },
  { hours: 6, label: '6 hours' },
  { hours: 24, label: '24 hours' },
  { hours: 0, label: 'All time' },
] as const;

export type PeopleSort = 'name' | 'role' | 'faction' | 'realm' | 'score' | 'wins' | 'losses' | 'purged' | 'journeys';

/**
 * Statistics from the server, fetched again whenever the universe is saved. Provided by the
 * statistics shell, so it lives, and listens to the server, only while those pages are open.
 */
@Injectable()
export class StatsApi {
  /** Counts the saves heard of: whatever reads it is fetched afresh. */
  private readonly saves = signal(0);
  readonly connected = signal(false);
  /** The stretch of universe time the charts cover, in hours (0: everything). */
  readonly hours = signal(6);

  /** Filters and order of the people table; here so that they are still set on the way back from a person. */
  readonly peopleView = signal<{ q: string; kind: string; race: string; faction: string; sort: PeopleSort; desc: boolean }>({ q: '', kind: '', race: '', faction: '', sort: 'score', desc: true });

  readonly summary = this.live<Summary>(() => '/api/stats/summary');
  readonly people = this.live<PersonStat[]>(() => '/api/stats/people');
  readonly history = this.live<Sample[]>(() => ({ url: '/api/stats/history', params: { hours: this.hours() } }));
  readonly server = this.live<ServerInfo>(() => '/api/stats/server');

  readonly samples = computed(() => this.history.value() ?? []);
  readonly times = computed(() => this.samples().map((s) => s.t));

  constructor() {
    // Live updates are for browsers; the server only ever sends the empty page.
    if (typeof EventSource === 'undefined') return;
    let stream: EventSource | null = null;
    const listen = () => {
      stream?.close();
      stream = new EventSource('/api/stats/stream');
      stream.addEventListener('open', () => this.connected.set(true));
      stream.addEventListener('error', () => this.connected.set(false));
      stream.addEventListener('saved', () => this.saves.update((n) => n + 1));
    };
    // The browser keeps pages that were left in memory, for its Back button, streams and all. It allows
    // six connections to a server, so after six such pages nothing would load any more.
    const left = () => stream?.close();
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      listen();
      this.saves.update((n) => n + 1);
    };
    listen();
    window.addEventListener('pagehide', left);
    window.addEventListener('pageshow', back);
    inject(DestroyRef).onDestroy(() => {
      left();
      window.removeEventListener('pagehide', left);
      window.removeEventListener('pageshow', back);
    });
  }

  /** News, newest first. Must be called where injection is possible. */
  chronicle(filter: () => { q?: string; kind?: string; realm?: string }): Live<ChroniclePage> {
    return this.live<ChroniclePage>(() => ({ url: '/api/stats/chronicle', params: { ...filter() } }));
  }

  private live<T>(request: () => string | HttpResourceRequest): Live<T> {
    const res = httpResource<T>(() => {
      const r = request();
      return typeof r === 'string' ? { url: r } : r;
    });
    let first = true;
    effect(() => {
      this.saves();
      if (first) first = false;
      else untracked(() => res.reload());
    });
    const value = linkedSignal<T | undefined, T | undefined>({
      source: () => (res.hasValue() ? res.value() : undefined),
      computation: (now, before) => now ?? before?.value,
    });
    return {
      value,
      error: computed(() => {
        const err = res.error();
        if (!err) return null;
        return res.statusCode() === 404 ? 'There is no universe yet. Enter the world first, and its story will gather here.' : 'The server is not answering. Is Aetherfall still running?';
      }),
    };
  }
}
