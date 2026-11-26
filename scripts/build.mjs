// Builds dist/backend.js and dist/frontend.js with Bun: verify the originals, generate the library factory and the screen from the
// unmodified originals, bundle the backend (--target bun) and the frontend (--target browser), both --format esm, then check the
// backend bundle against Lumiverse's static scan and the frontend against the UUID guard. BUN_BIN overrides the bun executable.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { verify } from './verify-original.mjs';
import { generateLib } from './generate-lib.mjs';
import { generateScreen } from './generate-screen.mjs';

const r = verify('./');
if (r.bad.length) { console.error('original files differ from their pins:\n' + r.bad.join('\n')); process.exit(1); }
generateLib();
generateScreen();
const bun = process.env.BUN_BIN || 'bun';
mkdirSync('dist', { recursive: true });
for (const [entry, target] of [['backend', 'bun'], ['frontend', 'browser']]) {
    const p = spawnSync(bun, ['build', `src/${entry}.ts`, '--outfile', `dist/${entry}.js`, '--target', target, '--format', 'esm'], { stdio: 'inherit' });
    if (p.error || p.status !== 0) throw p.error || Error(`Bun build failed: status=${p.status} signal=${p.signal}`);
}
import { SCAN, FRONTEND_SCAN } from './scan-patterns.mjs';
const out = readFileSync('dist/backend.js', 'utf8');
const hits = SCAN.filter(re => re.test(out)).map(String);
if (hits.length) { console.error('dist/backend.js would be refused by the host scanner:\n' + hits.join('\n')); process.exit(1); }
const frontend = readFileSync('dist/frontend.js', 'utf8');
if (FRONTEND_SCAN.some(re => re.test(frontend))) throw Error('dist/frontend.js contains a blocked frontend UUID access');
console.log(JSON.stringify({ ok: true, artifacts: ['dist/backend.js', 'dist/frontend.js'] }));
