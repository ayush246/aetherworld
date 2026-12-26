/** The universe API: the save itself, and statistics drawn from it and from its history. */
import express, { type Request, type Response, type Router } from 'express';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { catchUp, isUniverseSave, MIN_AWAY_SECONDS, type UniverseSave } from '../app/world/engine/save';
import { peopleOf, summaryOf, type ServerInfo } from '../shared/stats';
import { History } from './history';
import { isAsk, Thinker } from './mind';
import { SaveStore } from './save-store';

/** Points on a chart: more than this can't be told apart on screen. */
const CHART_POINTS = 240;
const PAGE = 100;
/** Keeps a quiet stream from being closed by anything in between. */
const HEARTBEAT = 25_000;

const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 100) : '');
const count = (v: unknown): number => Math.max(0, Number(v) || 0);

export function universeApi(dataFile: string): { router: Router; close(): void } {
  const store = new SaveStore(dataFile);
  const listeners = new Set<Response>();
  const thinker = new Thinker();
  // Opened on first use: the build imports this file too, and has no business making databases.
  let opened: History | null = null;
  const history = (): History => {
    if (!opened) {
      mkdirSync(dirname(dataFile), { recursive: true });
      opened = new History(dataFile.replace(/(\.json)?$/, '.history.db'));
    }
    return opened;
  };
  /** History is a bonus: trouble with it must never cost anyone their save. */
  const remember = (save: UniverseSave): void => {
    try {
      history().record(save);
    } catch (err) {
      console.error('[universe] could not record history:', err);
    }
    for (const res of listeners) res.write(`event: saved\ndata: ${save.savedAt}\n\n`);
  };

  const router = express.Router();
  router.use(express.json({ limit: '2mb', type: ['application/json', 'text/plain'] }));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  /** Load the universe, first writing the history of the time it was closed. */
  router.get('/universe', async (_req, res) => {
    let save: UniverseSave | null;
    try {
      save = await store.load();
    } catch (err) {
      // Not "no save": the world would then start afresh and write over what might be mended.
      console.error('[universe] could not load save:', err);
      res.status(500).json({ error: 'The saved universe could not be read.' });
      return;
    }
    if (!save) {
      res.json({ save: null, away: null });
      return;
    }
    const awaySeconds = (Date.now() - save.savedAt) / 1000;
    if (awaySeconds < MIN_AWAY_SECONDS) {
      res.json({ save, away: null });
      return;
    }
    const result = catchUp(save, awaySeconds);
    result.save.savedAt = Date.now();
    // Persist the caught-up universe so a reload doesn't generate the same gap twice.
    await store.write(result.save);
    // The moment it was closed, then the moment it opened again.
    remember(save);
    remember(result.save);
    res.json(result);
  });

  /**
   * Save the universe. With `after`, it is what a page that was closing could not send: the last
   * moments since the save made at that universe time, wanted only if that is still the newest.
   */
  router.post('/universe', async (req, res) => {
    const body: unknown = req.body;
    if (!isUniverseSave(body)) {
      res.status(400).json({ error: 'invalid save' });
      return;
    }
    const { after } = req.query;
    if (after === undefined) body.savedAt = Date.now();
    else {
      const now = await store.load().catch(() => null);
      if (now?.simTime !== Number(after) || body.simTime <= now.simTime) {
        // The usual case: the closing page got its save through after all.
        res.json({ taken: false });
        return;
      }
      // When it really was, so that the time away since is counted.
      body.savedAt = Math.min(Date.now(), Math.max(now.savedAt, body.savedAt));
    }
    try {
      await store.write(body);
    } catch (err) {
      console.error('[universe] could not write save:', err);
      res.status(500).json({ error: 'write failed' });
      return;
    }
    res.status(204).end();
    remember(body);
  });

  /** Forget the universe and its past; the next load starts a fresh one. */
  router.delete('/universe', async (_req, res) => {
    await store.clear();
    history().clear();
    res.status(204).end();
  });

  // ------------------------------------------------------------ thoughts

  /** Which language model there is to think with, if any. */
  router.get('/mind', async (_req, res) => {
    res.json({ model: await thinker.ready() });
  });

  /** Somebody's next ambition, or a few words between two people. 204: nothing this time. */
  router.post('/mind', async (req, res) => {
    if (!isAsk(req.body)) {
      res.status(400).json({ error: 'invalid question' });
      return;
    }
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const answer = await thinker.think(req.body, gone.signal);
    if (gone.signal.aborted) return;
    if (answer) res.json(answer);
    else res.status(204).end();
  });

  // ---------------------------------------------------------- statistics

  /** Answer from the current save, or 404 if there is no universe yet. */
  const fromSave =
    (view: (save: UniverseSave) => unknown) =>
    async (_req: Request, res: Response): Promise<void> => {
      const save = await store.load();
      if (save) res.json(view(save));
      else res.status(404).json({ error: 'There is no universe yet.' });
    };
  router.get('/stats/summary', fromSave(summaryOf));
  router.get('/stats/people', fromSave(peopleOf));

  router.get('/stats/history', (req, res) => {
    res.json(history().samples(count(req.query['hours']) * 3600, CHART_POINTS));
  });

  router.get('/stats/chronicle', (req, res) => {
    const { q, kind, realm, time, id } = req.query;
    res.json(history().chronicle({ text: text(q), kind: text(kind), realm: text(realm), limit: PAGE, before: id ? { time: count(time), id: count(id) } : undefined }));
  });

  router.get('/stats/server', async (_req, res) => {
    const [save, past] = [await store.info(), history().info()];
    const info: ServerInfo = {
      node: process.version,
      uptime: process.uptime(),
      memory: process.memoryUsage.rss(),
      saveBytes: save.bytes,
      backupAt: save.backupAt,
      historyBytes: past.bytes,
      samples: past.samples,
      events: past.events,
    };
    res.json(info);
  });

  /** Tells open pages the moment there is something new, so they needn't keep asking. */
  router.get('/stats/stream', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
    res.flushHeaders();
    listeners.add(res);
    const beat = setInterval(() => res.write(':\n\n'), HEARTBEAT);
    req.on('close', () => {
      clearInterval(beat);
      listeners.delete(res);
    });
  });

  return {
    router,
    close() {
      for (const res of listeners) res.end();
      opened?.close();
      opened = null;
    },
  };
}
