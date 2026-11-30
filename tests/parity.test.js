// Parity rows are made from the original; every id of them must be in the built extension, and every route of the original is mounted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buttons, routes } from '../scripts/generate-parity.mjs';
import { fake } from './fake.js';
import { createUserInstance } from '../src/adapter/instance.js';

const dist = readFileSync(new URL('../dist/frontend.js', import.meta.url), 'utf8');
test('every button / form handler of the original screen is in dist/frontend.js', () => {
    const b = buttons();
    assert.ok(b.length >= 90, `found ${b.length}`);
    for (const { id } of b) assert.ok(dist.includes(`"${id}"`) || dist.includes(`'${id}'`) || dist.includes(`${id}:`) || dist.includes(`data-act=\\"${id}\\"`) || dist.includes(`data-act="${id}"`), `button ${id} missing from dist/frontend.js`);
});
test('every route of the original is mounted on the router (same method, same path)', () => {
    const f = fake({ lean: true });
    const inst = createUserInstance({ api: f.api, userId: 'u1', debounceMs: 0 });
    const mounted = new Set(inst.router.list());
    const rows = routes();
    assert.ok(rows.length >= 60, `found ${rows.length}`);
    for (const row of rows) { const [m, p] = row.split(' '); assert.ok(mounted.has(`${m} world-archive${p}`), `route ${row} not mounted`); }
});

// When the original is updated, the renamed `process.` / `globalThis` spots are counted again by hand (R5 of the 0.8.3-beta-lv.1 review):
// the only place is service.cjs, 7 + 10; a change here means a new use to look at, not just to re-pin.
test('the renames (process. / globalThis) happen only where they were checked: service.cjs 7 + 10', async () => {
    const { generateLib } = await import('../scripts/generate-lib.mjs');
    const counts = generateLib();
    const hit = Object.entries(counts).filter(([, c]) => c.process || c.globalThis).map(([m, c]) => `${m}:${c.process}/${c.globalThis}`);
    assert.deepEqual(hit, ['service:7/10']);
});
