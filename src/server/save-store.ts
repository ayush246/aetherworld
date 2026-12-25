/**
 * The universe on disk. Writes happen one at a time, each to a new file that then takes the old
 * one's place, so a crash or a power cut leaves either the old save or the new one, never half of
 * one. Every so often the outgoing save is kept as a spare, which is used if the save ever can't
 * be read.
 */
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isUniverseSave, type UniverseSave } from '../app/world/engine/save';

/** Least time between spare copies. */
const SPARE_EVERY = 10 * 60 * 1000;

export class SaveStore {
  private latest: UniverseSave | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private spareAt: number | null = null;
  readonly spare: string;

  constructor(readonly file: string) {
    this.spare = `${file}.bak`;
  }

  /** The current save, or null if there is none. Throws if there is one but neither it nor the spare can be read. */
  async load(): Promise<UniverseSave | null> {
    await this.queue.catch(() => undefined);
    if (this.latest) return this.latest;
    const [main, spare] = [await this.read(this.file), await this.read(this.spare)];
    if (main instanceof Error) {
      if (!spare || spare instanceof Error) throw main;
      console.error('[universe] the save could not be read; using the spare copy.', main);
      // Don't let the bad one replace the spare on the next write.
      this.spareAt = Date.now();
    }
    this.latest = main instanceof Error ? (spare as UniverseSave) : main;
    return this.latest;
  }

  /** Write a save. Calls made together are written in order. */
  write(save: UniverseSave): Promise<void> {
    return this.enqueue(async () => {
      await mkdir(dirname(this.file), { recursive: true });
      this.spareAt ??= await stat(this.spare).then((s) => s.mtimeMs, () => 0);
      const tmp = `${this.file}.tmp`;
      // flush: on the disk itself, not just in the system's cache, before it replaces the old one.
      await writeFile(tmp, JSON.stringify(save), { flush: true });
      // Only a save known to be good may become the spare.
      if (Date.now() - this.spareAt > SPARE_EVERY && this.latest) {
        await copyFile(this.file, this.spare).then(() => (this.spareAt = Date.now()), () => undefined);
      }
      await rename(tmp, this.file);
      this.latest = save;
    });
  }

  /** Forget the universe, spare copy and all. */
  clear(): Promise<void> {
    return this.enqueue(async () => {
      this.latest = null;
      this.spareAt = 0;
      await Promise.all([rm(this.file, { force: true }), rm(this.spare, { force: true })]);
    });
  }

  async info(): Promise<{ bytes: number; backupAt: number | null }> {
    const [main, spare] = await Promise.all([this.file, this.spare].map((f) => stat(f).catch(() => null)));
    return { bytes: main?.size ?? 0, backupAt: spare?.mtimeMs ?? null };
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    const run = this.queue.catch(() => undefined).then(job);
    this.queue = run;
    return run;
  }

  /** A save, null if there is no such file, or the reason it is unusable. */
  private async read(file: string): Promise<UniverseSave | Error | null> {
    try {
      const save: unknown = JSON.parse(await readFile(file, 'utf8'));
      return isUniverseSave(save) ? save : new Error(`${file} is not a saved universe`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return err instanceof Error ? err : new Error(String(err));
    }
  }
}
