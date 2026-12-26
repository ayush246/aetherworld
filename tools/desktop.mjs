// `npm run desktop`: makes Aetherfall.exe in dist/desktop out of desktop/main.mjs and Electron.
// Needed once, and again after changing desktop/ or the version below; the world itself is
// read from the project's build. The first time, Electron is downloaded (about 150 MB).
import { packager } from '@electron/packager';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ELECTRON = '45.8.2';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [made] = await packager({
  dir: join(root, 'desktop'),
  out: join(root, 'dist', 'desktop'),
  name: 'Aetherfall',
  electronVersion: ELECTRON,
  platform: 'win32',
  arch: 'x64',
  icon: join(root, 'public', 'aetherfall.ico'),
  overwrite: true,
  asar: true,
  prune: false,
  win32metadata: { FileDescription: 'Aetherfall', ProductName: 'Aetherfall' },
});
console.log(`Made ${join(made, 'Aetherfall.exe')}`);
