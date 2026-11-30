// The originals are byte-identical to the pinned upstream commit (and to a checkout of it when one is at hand).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verify } from '../scripts/verify-original.mjs';
import { readFileSync } from 'node:fs';
import { patchScreenText, SCREEN_TEXT_PATCHES } from '../scripts/generate-screen.mjs';

test('verify:original — vendor/upstream is exactly the pinned upstream tree', () => {
    const r = verify();
    assert.deepEqual(r.bad, []);
    assert.equal(r.files, 129);
    assert.equal(r.commit, '87a40676f4072ac480178c77c3915c267af124b4');
});

test('the generated screen carries only the counted display patches; reversing them restores every original byte', () => {
    const gen = readFileSync(new URL('../src/generated/screen.generated.js', import.meta.url), 'utf8');
    const orig = readFileSync(new URL('../vendor/upstream/extension/extension.js', import.meta.url), 'utf8');
    const body = gen.slice(gen.indexOf('export function runScreen(fetch, localStorage) {\n') + 'export function runScreen(fetch, localStorage) {\n'.length, -3);
    assert.equal(body, patchScreenText(orig));
    let restored = body;
    for (const [before, after, count] of [...SCREEN_TEXT_PATCHES].reverse()) {
        assert.equal(restored.split(after).length - 1, count);
        restored = restored.replaceAll(after, before);
    }
    assert.equal(restored, orig);
});

test('the generated library carries each original module with only the counted renames', () => {
    const gen = readFileSync(new URL('../src/generated/lib.generated.js', import.meta.url), 'utf8');
    for (const m of ['calendar', 'extract', 'inject', 'names', 'profile', 'roster', 'same', 'search', 'store', 'timetable', 'vendor/glossary', 'vendor/sentences', 'vendor/storydate']) {
        const orig = readFileSync(new URL(`../vendor/upstream/world-archive/lib/${m}.cjs`, import.meta.url), 'utf8');
        assert.ok(gen.includes(orig), `${m}.cjs is inside lib.generated.js unchanged`);
    }
    const svc = readFileSync(new URL('../vendor/upstream/world-archive/lib/service.cjs', import.meta.url), 'utf8');
    const renamed = svc.replace(/\bprocess\./g, 'hostProcess.').replace(/\bglobalThis\b/g, 'hostGlobal');
    assert.ok(gen.includes(renamed), 'service.cjs is inside lib.generated.js with only process./globalThis renamed');
    assert.equal((svc.match(/\bprocess\./g) || []).length, 7);
    assert.equal((svc.match(/\bglobalThis\b/g) || []).length, 7);
});
