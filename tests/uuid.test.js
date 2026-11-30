import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { newId } from '../src/adapter/uuid.js';
import { createLink } from '../src/adapter/link.js';
import { planBlocks } from '../src/adapter/auto-insert.js';
import { FRONTEND_SCAN } from '../scripts/scan-patterns.mjs';
import { VERSION } from '../src/version.js';

const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function withCrypto(value, run) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value });
    try { return run(); }
    finally {
        if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
        else delete globalThis.crypto;
    }
}

test('host UUID API takes priority, preserves its receiver and propagates lifecycle errors', () => {
    const uuid = { v4() { assert.equal(this, uuid); return 'host-id'; } };
    withCrypto(undefined, () => assert.equal(newId({ uuid }), 'host-id'));
    assert.throws(() => newId({ uuid: { v4() { throw Error('inactive'); } } }), /inactive/);
});

test('older HTTP/LAN hosts need only getRandomValues and produce RFC4122 v4 identifiers', () => {
    let calls = 0;
    const crypto = { getRandomValues(bytes) {
        assert.equal(this, crypto);
        assert.equal(bytes.length, 16);
        bytes.fill(calls++ === 0 ? 0 : 255);
        return bytes;
    } };
    withCrypto(crypto, () => {
        assert.equal(newId(), '00000000-0000-4000-8000-000000000000');
        assert.equal(newId({}), 'ffffffff-ffff-4fff-bfff-ffffffffffff');
        for (const ctx of [{ uuid: {} }, { uuid: { v4: true } }, null]) assert.match(newId(ctx), v4);
    });
    const ids = new Set(Array.from({ length: 256 }, () => newId({})));
    assert.equal(ids.size, 256);
    for (const id of ids) assert.match(id, v4);
});

test('link captures its own host context for request IDs and matches replies', async () => {
    for (const host of ['first', 'second']) {
        let receive, frame;
        const ctx = {
            uuid: { v4: () => host },
            onBackendMessage(fn) { receive = fn; return () => {}; },
            sendToBackend(msg) { frame = msg; receive({ requestId: msg.requestId, ok: true, data: host }); },
        };
        const link = createLink(ctx, { now: () => 42 });
        try {
            assert.equal((await link.call('GET', '/worlds')), host);
            assert.equal(frame.requestId, `${host}:42`);
        } finally { link.dispose(); }
    }
});

test('auto-insert creates block IDs with only getRandomValues available', () => {
    withCrypto({ getRandomValues(bytes) { return bytes.fill(0); } }, () => {
        const plan = planBlocks([], [], true);
        assert.equal(plan.inserted, '00000000-0000-4000-8000-000000000000');
        assert.equal(plan.blocks[0].id, plan.inserted);
    });
});

test('frontend guard covers host access patterns, aliases, comments and computed keys', () => {
    for (const source of [
        'crypto.randomUUID()', 'window.crypto?.randomUUID()',
        'self.crypto["randomUUID"]()', 'globalThis.crypto?.[`randomUUID`]()',
        'const g = globalThis, c = g.crypto; c.randomUUID()',
        'const { crypto: c } = window; const { randomUUID: id } = c;',
        'const { "randomUUID": id } = crypto;',
        '// crypto.randomUUID()', 'crypto["randomUUID" + ""]()',
    ]) assert.ok(FRONTEND_SCAN.some(re => re.test(source)), source);
    assert.ok(!FRONTEND_SCAN.some(re => re.test('ctx.uuid.v4(); globalThis.crypto.getRandomValues(bytes)')));
});

test('every built frontend bundle is free of blocked UUID access', () => {
    const dir = new URL('../dist/', import.meta.url);
    const files = readdirSync(dir).filter(name => /^frontend.*\.js$/.test(name));
    assert.ok(files.length > 0, 'build the frontend before running tests');
    for (const file of files) {
        const source = readFileSync(new URL(file, dir), 'utf8');
        for (const re of FRONTEND_SCAN) assert.ok(!re.test(source), `${file}: ${re}`);
    }
});

test('release version agrees across manifests and both bundles', () => {
    assert.equal(VERSION, '0.8.5-beta-lv.1-v1');
    for (const file of ['package.json', 'spindle.json']) {
        assert.equal(JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).version, VERSION);
    }
    for (const entry of ['backend', 'frontend']) {
        const bundle = readFileSync(new URL(`../dist/${entry}.js`, import.meta.url), 'utf8');
        assert.ok(bundle.includes(VERSION));
    }
});
