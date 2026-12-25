import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { universe } from '../testing/universe';
import { SaveStore } from './save-store';

describe('SaveStore', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'aether-'));
    file = join(dir, 'deep', 'universe.json');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('has nothing at first, and gives back what was written', async () => {
    expect(await new SaveStore(file).load()).toBeNull();
    await new SaveStore(file).write(universe({ simTime: 5 }));
    expect((await new SaveStore(file).load())?.simTime).toBe(5);
  });

  it('writes in the order asked', async () => {
    const store = new SaveStore(file);
    await Promise.all([1, 2, 3, 4].map((simTime) => store.write(universe({ simTime }))));
    expect(JSON.parse(await readFile(file, 'utf8')).simTime).toBe(4);
  });

  it('falls back to the spare, and never lets a broken save replace it', async () => {
    const store = new SaveStore(file);
    await store.write(universe({ simTime: 1 }));
    await store.write(universe({ simTime: 2 }));
    expect(JSON.parse(await readFile(store.spare, 'utf8')).simTime).toBe(1);
    await writeFile(file, '{"version":1,"peo');
    await utimes(store.spare, 0, 0);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const next = new SaveStore(file);
    expect((await next.load())?.simTime).toBe(1);
    await next.write(universe({ simTime: 3 }));
    expect(JSON.parse(await readFile(store.spare, 'utf8')).simTime).toBe(1);
  });

  it('refuses to call a broken save "none"', async () => {
    const store = new SaveStore(file);
    await store.write(universe());
    await writeFile(file, 'garbage');
    await expect(new SaveStore(file).load()).rejects.toThrow();
  });

  it('forgets everything when cleared', async () => {
    const store = new SaveStore(file);
    await store.write(universe());
    await store.write(universe());
    await store.clear();
    expect(await store.load()).toBeNull();
    expect(await store.info()).toEqual({ bytes: 0, backupAt: null });
  });
});
