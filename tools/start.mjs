// `npm start`: runs the built universe on http://localhost:4300 with the real save (data/universe.json).
// Build first with `npm run build` whenever the code changes. Override the port with PORT=xxxx.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = join(root, 'dist', 'ui-section', 'server', 'server.mjs');
if (!existsSync(server)) {
  console.error('No build found. Run `npm run build` first.');
  process.exit(1);
}
const env = { ...process.env, PORT: process.env.PORT || '4300', NG_ALLOWED_HOSTS: process.env.NG_ALLOWED_HOSTS || 'localhost' };
// The real save, never a test save left over in the environment.
delete env.UNIVERSE_DATA;
console.log(`Aetherfall: http://localhost:${env.PORT}  (Ctrl+C to stop)`);
const child = spawn(process.execPath, [server], { cwd: root, env, stdio: 'inherit' });
// Pass Ctrl+C on so the server can save before it exits.
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
