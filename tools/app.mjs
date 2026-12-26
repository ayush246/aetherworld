// `npm run app` (or the desktop shortcut): Aetherfall in a window of its own, with the real save.
// Starts the built universe, opens it in an Edge or Chrome app window, and stops when that closes.
// Build first with `npm run build` whenever the code changes. Aetherfall.exe (tools/desktop.mjs) does the same
// without a browser; this is for when that is not there or not wanted.
//
//   --data <file>    use another save (for tests)
//   --query <text>   added to the address, e.g. demo
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const port = process.env.PORT || '4300';
const url = `http://localhost:${port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A profile of its own keeps this window apart from everyday browsing, so we can tell when it closes.
const home = join(process.env.LOCALAPPDATA ?? root, 'Aetherfall');
const profile = join(home, 'window');
mkdirSync(profile, { recursive: true });

/** What happened, for when nothing appears: %LOCALAPPDATA%\Aetherfall\app.log. */
const logFile = join(home, 'app.log');
function log(text) {
  try {
    if (existsSync(logFile) && statSync(logFile).size > 200_000) unlinkSync(logFile);
    appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${text}\n`);
  } catch {
    // Never let the log stop the app.
  }
}
process.on('uncaughtException', (err) => fail(`Aetherfall could not start: ${err.stack ?? err}`));
process.on('exit', (code) => log(`launcher exits, code ${code}`));
log(`launcher starts, node ${process.version} at ${process.execPath}`);

/**
 * Whether a browser is running on our profile. It keeps this file locked while it does; one left
 * behind by a crash is not locked, and is simply removed.
 */
function windowOpen() {
  try {
    unlinkSync(join(profile, 'lockfile'));
    return false;
  } catch (err) {
    return err.code !== 'ENOENT';
  }
}

/** Whether Aetherfall.exe is open: like a browser, it keeps a file of its own locked. */
function desktopOpen() {
  try {
    closeSync(openSync(join(home, 'desktop', 'lockfile'), 'r+'));
    return false;
  } catch (err) {
    return err.code !== 'ENOENT';
  }
}

/** Started from the shortcut there is no console to read, so problems get a message box. */
function fail(text) {
  console.error(text);
  log(`failed: ${text}`);
  spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      'Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show($env:AETHERFALL_MSG, "Aetherfall")',
    ],
    {
      env: { ...process.env, AETHERFALL_MSG: text },
      windowsHide: true,
    },
  );
  process.exit(1);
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

const browser = [
  [process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'],
  [process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'],
  [process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'],
  [process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'],
]
  .map(([dir, exe]) => join(dir ?? '', exe))
  .find((p) => existsSync(p));
if (!browser) fail('Neither Microsoft Edge nor Google Chrome was found.');

const server = join(root, 'dist', 'ui-section', 'server', 'server.mjs');
if (!existsSync(server)) fail('No build found. Run "npm run build" in the project folder first.');

let own = null;
process.on('exit', () => own?.kill());
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));

/** Use the server that is running (npm start, or a second click), or start one. */
async function serve() {
  const found = await probe();
  log(`port ${port} is ${found}`);
  if (found === 'other') fail(`Port ${port} is in use by another program.`);
  if (found === 'up') return;
  const env = {
    ...process.env,
    PORT: port,
    NG_ALLOWED_HOSTS: process.env.NG_ALLOWED_HOSTS || 'localhost',
  };
  // The real save, never a test save left over in the environment.
  delete env.UNIVERSE_DATA;
  if (arg('data')) env.UNIVERSE_DATA = resolve(arg('data'));
  const child = spawn(process.execPath, [server], {
    cwd: root,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  own = child;
  let ended = false;
  child.on('exit', (code) => {
    ended = true;
    if (own === child) own = null;
    log(`server ended, code ${code}`);
  });
  const until = Date.now() + 20000;
  while ((await probe()) !== 'up') {
    if (ended || Date.now() > until)
      fail(
        'The Aetherfall server did not start. Run "npm start" in the project folder to see why.',
      );
    await sleep(200);
  }
  log('server is up');
}

if (!arg('data') && desktopOpen())
  fail(
    "Aetherfall is already open. Close that window first: two would write over each other's save.",
  );

await serve();
const win = spawn(
  browser,
  [
    `--app=${url}${arg('query') ? `?${arg('query')}` : ''}`,
    `--user-data-dir=${profile}`,
    '--start-maximized',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
  ],
  { stdio: 'ignore' },
);
let running = true;
win.on('error', (err) => fail(`The window could not be opened: ${err.message}`));
win.on('exit', (code) => {
  running = false;
  log(`browser process ended, code ${code}, window open: ${windowOpen()}`);
});

// The browser may pass the window to another process of its own and end at once, and a second click
// may open a new window just as this one closes. So stop only when no window has been open for a
// while (which also lets the server finish the last save), and if the server was another launcher's
// and has gone, take over.
for (let shut = 0, tick = 1; shut < 3000; tick++) {
  await sleep(500);
  shut = running || windowOpen() ? 0 : shut + 500;
  if (!shut && !own && tick % 4 === 0 && (await probe()) === 'down') await serve();
}
process.exit(0);
