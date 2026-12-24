import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { catchUp, isUniverseSave, MIN_AWAY_SECONDS } from './app/world/engine/save';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();

/**
 * Persistent universe API. The save lives in ./data/universe.json (relative to where the
 * server is started) unless UNIVERSE_DATA points elsewhere.
 */
const dataFile = process.env['UNIVERSE_DATA'] || join(process.cwd(), 'data', 'universe.json');

async function writeSave(body: unknown): Promise<void> {
  await mkdir(join(dataFile, '..'), { recursive: true });
  const tmp = `${dataFile}.tmp`;
  await writeFile(tmp, JSON.stringify(body));
  await rename(tmp, dataFile);
}

const api = express.Router();
api.use(express.json({ limit: '2mb', type: ['application/json', 'text/plain'] }));

/** Load the universe, first writing the history of the time it was closed. */
api.get('/universe', async (_req, res) => {
  let raw: string;
  try {
    raw = await readFile(dataFile, 'utf8');
  } catch {
    res.json({ save: null, away: null });
    return;
  }
  try {
    const save = JSON.parse(raw);
    if (!isUniverseSave(save)) throw new Error('unrecognised save format');
    const awaySeconds = (Date.now() - save.savedAt) / 1000;
    if (awaySeconds < MIN_AWAY_SECONDS) {
      res.json({ save, away: null });
      return;
    }
    const result = catchUp(save, awaySeconds);
    result.save.savedAt = Date.now();
    // Persist the caught-up universe so a reload doesn't generate the same gap twice.
    await writeSave(result.save);
    res.json(result);
  } catch (err) {
    console.error('[universe] could not load save:', err);
    res.json({ save: null, away: null, error: 'Saved universe was unreadable; starting fresh.' });
  }
});

/** Save the universe (also used by navigator.sendBeacon when the tab closes). */
api.post('/universe', async (req, res) => {
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  if (!isUniverseSave(body)) {
    res.status(400).json({ error: 'invalid save' });
    return;
  }
  body.savedAt = Date.now();
  try {
    await writeSave(body);
    res.status(204).end();
  } catch (err) {
    console.error('[universe] could not write save:', err);
    res.status(500).json({ error: 'write failed' });
  }
});

/** Forget the universe; the next load starts a fresh one. */
api.delete('/universe', async (_req, res) => {
  await rm(dataFile, { force: true });
  res.status(204).end();
});

app.use('/api', api);

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
