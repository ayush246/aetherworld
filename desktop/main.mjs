// Aetherfall as a Windows program of its own (made by `npm run desktop`, see tools/desktop.mjs).
// Starts the built universe with the real save, shows it, and stops it when the window closes.
// The program holds no copy of the world: it uses the project's build and save, so `npm run build`
// is all it takes to change what it shows.
//
//   --data <file>    use another save (for tests)
//   --query <text>   added to the address, e.g. demo
//   AETHERFALL_HOME  keep the window's own files elsewhere (for tests)
import { app, BrowserWindow, dialog, session, shell } from 'electron';
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const port = process.env.PORT || '4300';
const url = `http://localhost:${port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const shared = join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'Aetherfall');
const home = process.env.AETHERFALL_HOME || join(shared, 'desktop');
mkdirSync(home, { recursive: true });
app.setPath('userData', home);
app.commandLine.appendSwitch('force_high_performance_gpu');

/** What happened, for when nothing appears: app.log, beside the folder of the window's own files. */
const logFile = join(dirname(home), 'app.log');
function log(text) {
  try {
    if (existsSync(logFile) && statSync(logFile).size > 200_000) unlinkSync(logFile);
    appendFileSync(logFile, `${new Date().toISOString()} [desktop ${process.pid}] ${text}\n`);
  } catch {
    // Never let the log stop the app.
  }
}

let own = null;
let window = null;
process.on('exit', () => own?.kill());

function fail(text) {
  log(`failed: ${text}`);
  dialog.showErrorBox('Aetherfall', text);
  app.exit(1);
}
process.on('uncaughtException', (err) =>
  fail(`Aetherfall ran into a problem: ${err.stack ?? err}`),
);
process.on('unhandledRejection', (err) =>
  fail(`Aetherfall ran into a problem: ${err?.stack ?? err}`),
);

/** The project's folder: the nearest one above the program that holds a build. */
function findRoot() {
  for (
    let dir = dirname(app.isPackaged ? process.execPath : fileURLToPath(import.meta.url));
    ;
    dir = dirname(dir)
  ) {
    if (existsSync(join(dir, 'dist', 'ui-section', 'server', 'server.mjs'))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

/** Whether the Edge version (tools/app.mjs) is open: its browser keeps this file locked. */
function edgeOpen() {
  try {
    closeSync(openSync(join(shared, 'window', 'lockfile'), 'r+'));
    return false;
  } catch (err) {
    return err.code !== 'ENOENT';
  }
}

/** The first time, take over the HUD options (and last moments) that the Edge version kept. */
function moveIn() {
  const to = join(home, 'Local Storage');
  const from = join(shared, 'window', 'Default', 'Local Storage');
  if (process.env.AETHERFALL_HOME && !process.env.AETHERFALL_MOVE_IN) return;
  if (existsSync(to) || !existsSync(from) || edgeOpen()) return;
  try {
    cpSync(from, to, { recursive: true, filter: (f) => !f.endsWith('LOCK') });
    log('took over the options of the Edge version');
  } catch (err) {
    log(`could not take over the options of the Edge version: ${err.message}`);
  }
}

/** 'up' if Aetherfall answers, 'other' if something else does, 'down' if nothing does. */
async function probe() {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return (await res.text()).includes('<title>Aetherfall</title>') ? 'up' : 'other';
  } catch {
    return 'down';
  }
}

/** Use the server that is running (npm start), or start one. Returns whether there is one. */
async function serve(root) {
  const found = await probe();
  log(`port ${port} is ${found}`);
  if (found === 'other') return fail(`Port ${port} is in use by another program.`);
  if (found === 'up') return true;
  const env = {
    ...process.env,
    PORT: port,
    NG_ALLOWED_HOSTS: process.env.NG_ALLOWED_HOSTS || 'localhost',
    ELECTRON_RUN_AS_NODE: '1',
  };
  // The real save, never a test save left over in the environment.
  delete env.UNIVERSE_DATA;
  if (arg('data')) env.UNIVERSE_DATA = resolve(arg('data'));
  const child = spawn(
    process.execPath,
    [join(root, 'dist', 'ui-section', 'server', 'server.mjs')],
    { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  );
  own = child;
  let ended = false;
  child.stderr.on('data', (d) => log(`server: ${String(d).trim().slice(0, 2000)}`));
  child.on('exit', (code) => {
    ended = true;
    if (own === child) own = null;
    log(`server ended, code ${code}`);
  });
  const until = Date.now() + 20_000;
  while ((await probe()) !== 'up') {
    if (ended || Date.now() > until)
      return fail(`The Aetherfall server did not start. See ${logFile}.`);
    await sleep(100);
  }
  log('server is up');
  return true;
}

function open() {
  window = new BrowserWindow({
    show: false,
    width: 1600,
    height: 900,
    backgroundColor: '#02030a',
    title: 'Aetherfall',
    autoHideMenuBar: true,
  });
  window.removeMenu();
  // Shows it as well.
  window.maximize();
  const { webContents } = window;

  // F11: the whole screen, and back.
  webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat || input.key !== 'F11') return;
    window.setFullScreen(!window.isFullScreen());
    e.preventDefault();
  });
  // This window is for the world only; anything else opens in the browser.
  webContents.setWindowOpenHandler(({ url: to }) => {
    if (/^https?:/.test(to)) void shell.openExternal(to);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (e) => {
    if (new URL(e.url).origin !== new URL(url).origin) e.preventDefault();
  });

  // A page that dies is brought back from the last save, but not over and over.
  let deaths = [];
  webContents.on('render-process-gone', (_, { reason, exitCode }) => {
    log(`page ended: ${reason}, code ${exitCode}`);
    if (reason === 'clean-exit') return;
    deaths = [...deaths.filter((t) => Date.now() - t < 300_000), Date.now()];
    if (deaths.length > 3)
      fail(
        'The world stopped several times in a row. Your save is safe; please start Aetherfall again.',
      );
    else setTimeout(() => window?.webContents.reload(), 500);
  });
  window.on('closed', () => (window = null));
  void window
    .loadURL(`${url}${arg('query') ? `?${arg('query')}` : ''}`)
    .catch((err) => fail(`The world could not be shown: ${err.message}`));
}

if (!app.requestSingleInstanceLock()) app.exit(0);
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('child-process-gone', (_, d) =>
    log(`${d.type} process ended: ${d.reason}, code ${d.exitCode}`),
  );

  // The last save is still on its way when the window closes.
  let done = false;
  app.on('before-quit', (e) => {
    if (done) return;
    e.preventDefault();
    done = true;
    session.defaultSession.flushStorageData();
    setTimeout(() => app.quit(), own ? 1500 : 200);
  });
  app.on('quit', () => log('closed'));

  moveIn();
  // Not awaited: Electron is only ready once this file has run to its end.
  void app.whenReady().then(start);
}

async function start() {
  log(
    `starts, Electron ${process.versions.electron}, Chromium ${process.versions.chrome}, node ${process.version}`,
  );
  const allowed = new Set(['pointerLock', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((_, what, answer) =>
    answer(allowed.has(what)),
  );
  const root = findRoot();
  if (!root) return fail('No build found. Run "npm run build" in the project folder first.');
  if (!process.env.AETHERFALL_HOME && edgeOpen())
    return fail(
      "Aetherfall is already open in its Edge window. Close that one first: two windows would write over each other's save.",
    );
  if (await serve(root)) open();
}
