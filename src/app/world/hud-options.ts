import { isPlatformBrowser } from '@angular/common';
import { effect, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import type { EventKind } from './engine/ctx';
import { EVENT_KINDS } from './world-store';

export interface HudOptions {
  stats: boolean;
  power: boolean;
  realms: boolean;
  chronicle: boolean;
  map: boolean;
  card: boolean;
  caption: boolean;
  /** People may be given thoughts by the language model on this computer. */
  thinking: boolean;
  readout: 'off' | 'simple' | 'full';
  /** Percent. */
  size: number;
  glass: number;
  lines: number;
  /** Which kinds of news the chronicle shows. */
  kinds: Record<EventKind, boolean>;
}

const KEY = 'aetherfall.hud';

export const DEFAULTS: HudOptions = {
  stats: true,
  power: true,
  realms: true,
  chronicle: true,
  map: true,
  card: true,
  caption: true,
  thinking: true,
  readout: 'simple',
  size: 100,
  glass: 100,
  lines: 10,
  kinds: Object.fromEntries(Object.keys(EVENT_KINDS).map((k) => [k, true])) as Record<EventKind, boolean>,
};

/** Stored options laid over the defaults: whatever is missing or of the wrong kind stays default. */
export function mergeOptions(stored: unknown): HudOptions {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<HudOptions>;
  const out = structuredClone(DEFAULTS);
  for (const k of ['stats', 'power', 'realms', 'chronicle', 'map', 'card', 'caption', 'thinking'] as const) if (typeof s[k] === 'boolean') out[k] = s[k];
  if (s.readout === 'off' || s.readout === 'simple' || s.readout === 'full') out.readout = s.readout;
  const within = (k: 'size' | 'glass' | 'lines', lo: number, hi: number) => {
    const v = Number(s[k]);
    if (s[k] !== undefined && Number.isFinite(v)) out[k] = Math.max(lo, Math.min(hi, v));
  };
  within('size', 80, 140);
  within('glass', 0, 130);
  within('lines', 3, 20);
  for (const k of Object.keys(out.kinds) as EventKind[]) if (typeof s.kinds?.[k] === 'boolean') out.kinds[k] = s.kinds[k];
  return out;
}

/** What the HUD shows and how. Kept in this browser. */
@Injectable({ providedIn: 'root' })
export class HudOptionsStore {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly options = signal<HudOptions>(this.read());
  /** Everything put away, for watching or for pictures. Not kept. */
  readonly hidden = signal(false);

  constructor() {
    effect(() => {
      const text = JSON.stringify(this.options());
      if (!this.browser) return;
      try {
        localStorage.setItem(KEY, text);
      } catch {
        // Private windows may refuse; the options then last until the page closes.
      }
    });
  }

  reset(): void {
    this.options.set(structuredClone(DEFAULTS));
  }

  private read(): HudOptions {
    if (!this.browser) return structuredClone(DEFAULTS);
    try {
      return mergeOptions(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    } catch {
      return structuredClone(DEFAULTS);
    }
  }
}
