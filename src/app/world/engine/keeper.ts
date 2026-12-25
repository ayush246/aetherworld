/** Keeps the universe between visits: the server holds the save; a closing page leaves its last one in the browser. */
import { type AwaySummary, isUniverseSave, type UniverseSave } from './save';

export interface Recalled {
  save: UniverseSave | null;
  away: AwaySummary | null;
}

export class Keeper {
  /** Universe time of the last save known to have reached the server. */
  private kept = -1;

  /** `on` is false for a throwaway universe: nothing is loaded, nothing kept. */
  constructor(public on: boolean) {}

  /** The saved universe, if there is one. */
  async recall(): Promise<Recalled> {
    if (!this.on) return { save: null, away: null };
    await handInLastWords();
    const loaded = await loadUniverse();
    // Server unreachable: run, but don't risk overwriting a save we couldn't read.
    if (!loaded) this.on = false;
    if (loaded?.save) this.kept = loaded.save.simTime;
    return { save: loaded?.save ?? null, away: loaded?.away ?? null };
  }

  /** Send a save to the server. */
  keep(state: UniverseSave, closing = false): void {
    if (!this.on) return;
    // A closing page may not send anything this big (64 KB is the limit): leave it here as well,
    // to be handed in next time.
    if (closing) leaveLastWords(this.kept, state);
    fetch('/api/universe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) })
      .then((res) => {
        if (res.ok) this.kept = state.simTime;
      })
      .catch(() => undefined);
  }

  /** Give the universe up for good. */
  async forget(): Promise<void> {
    this.on = false;
    await fetch('/api/universe', { method: 'DELETE' }).catch(() => undefined);
  }
}

/** Where a closing page leaves its last save. */
const LAST_WORDS = 'aetherfall.last-save';

/** Keep a closing page's final save in the browser, with the save it follows on from. */
function leaveLastWords(after: number, save: UniverseSave): void {
  try {
    localStorage.setItem(LAST_WORDS, JSON.stringify({ after, save }));
  } catch {
    // No room, or storage is off: only the last few seconds are lost.
  }
}

/** Hand in what the last page left behind. The server takes it only if nothing has been saved since. */
async function handInLastWords(): Promise<void> {
  try {
    const left = localStorage.getItem(LAST_WORDS);
    if (!left) return;
    const { after, save } = JSON.parse(left) as { after: number; save: UniverseSave };
    await fetch(`/api/universe?after=${after}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(save), signal: AbortSignal.timeout(3000) });
    localStorage.removeItem(LAST_WORDS);
  } catch {
    // Unreadable, or the server is away: it stays for another time, and does no harm.
  }
}

/**
 * Ask the server for the saved universe. Resolves to the response (save may be null
 * when there is none yet), or null if the server couldn't be reached.
 */
async function loadUniverse(): Promise<{ save: UniverseSave | null; away?: AwaySummary | null } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 3000);
  try {
    const res = await fetch('/api/universe', { signal: ac.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { save: UniverseSave; away?: AwaySummary | null } | null;
    return isUniverseSave(data?.save) ? data : { save: null };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
