import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planBlocks, createAutoInsert, INSERTED_PATH, AUTO_NOTES } from '../src/adapter/auto-insert.js';
import { readAutoInsertContext, startAutoInsertChecks } from '../src/adapter/auto-insert-client.js';
import { SETTINGS_PATH } from '../src/adapter/settings.js';
import { start } from '../src/backend.js';
import { fake } from './fake.js';
import { normalizeCategoryBlockStates } from './helpers/host-category-normalization.js';

const context = { selfEnabled: true, externalEnabled: false };
const block = (id, extra = {}) => ({ id, name: id, content: '', role: 'system', enabled: true, marker: null, group: null, ...extra });
const preset = (id, blocks = []) => ({ id, provider: 'loom', engine: 'custom', cache_revision: 1, prompt_order: blocks, metadata: { keep: true }, parameters: { temperature: 0.8 } });
const insert = blocks => {
    const before = structuredClone(blocks);
    const result = planBlocks(blocks, [], true, () => 'new').blocks;
    assert.deepEqual(blocks, before, 'planning leaves its input untouched');
    assert.deepEqual(result.filter(b => b.id !== 'new'), before, 'saved existing blocks stay unchanged');
    const baseline = structuredClone(before);
    const assembled = structuredClone(result);
    normalizeCategoryBlockStates(baseline);
    normalizeCategoryBlockStates(assembled);
    assert.equal(assembled.find(b => b.id === 'new').enabled, true, 'NEW remains enabled after assembly');
    assert.deepEqual(assembled.filter(b => b.id !== 'new'), baseline, 'assembly preserves existing radio selections');
    return result;
};
const order = blocks => blocks.map(b => b.id);

test('placement: above history, end of leading system run, or very top', () => {
    assert.deepEqual(order(insert([block('a'), block('u', { role: 'user' }), block('h', { marker: 'chat_history' })])), ['a', 'u', 'new', 'h']);
    assert.deepEqual(order(insert([block('a'), block('b'), block('u', { role: 'user' }), block('c')])), ['a', 'b', 'new', 'u', 'c']);
    assert.deepEqual(order(insert([block('u', { role: 'user' }), block('a')])), ['new', 'u', 'a']);
    assert.deepEqual(order(insert([block('a'), block('b')])), ['a', 'b', 'new']);
    assert.deepEqual(order(insert([])), ['new']);
    const world = insert([])[0];
    assert.equal(world.name, '🌍 World'); assert.equal(world.content, '{{world}}');
});

test('placement inherits Chat History grouping in legacy and explicit Default-like presets', () => {
    for (const group of [undefined, 'persona']) {
        const blocks = [
            block('system'),
            block('persona', { name: 'Persona and scenario', marker: 'category' }),
            block('scenario', { group }),
            block('history', { name: 'Chat History', marker: 'chat_history', group }),
            block('examples', { name: 'Example Messages', group }),
            block('narrative', { marker: 'category' }),
        ];
        const result = insert(blocks);
        assert.deepEqual(order(result), ['system', 'persona', 'scenario', 'new', 'history', 'examples', 'narrative']);
        assert.equal(result[3].group, 'persona');
        assert.deepEqual(result.filter(b => b.id !== 'new'), blocks);
    }
});

test('placement assigns groups by the preceding category for memory, fallback and append', () => {
    const category = block('c', { marker: 'category' });
    const cases = [
        [[category, block('m', { name: '📚 Memory', content: '{{memory_ledger}}', group: 'c' }), block('h', { marker: 'chat_history' })], 'c'],
        [[category, block('a', { group: undefined }), block('u', { role: 'user', group: undefined })], 'c'],
        [[category, block('a', { group: 'c' })], 'c'],
        [[category, block('a', { group: undefined })], 'c'],
        [[block('u', { role: 'user', group: 'c' }), category], null],
        [[category, block('h', { marker: 'chat_history', group: null })], 'c'],
        [[block('a'), category, block('u', { role: 'user', group: 'c' })], null],
        [[], null],
    ];
    for (const [blocks, expected] of cases) {
        assert.equal(insert(blocks).find(b => b.id === 'new').group, expected);
    }
});

test('enabled memory takes priority; disabled blocks and categories are not placement anchors', () => {
    const memory = block('m', { name: '📚 Memory', content: '{{memory_ledger}}' });
    const history = block('h', { marker: 'chat_history' });
    assert.deepEqual(order(insert([block('a'), memory, history])), ['a', 'new', 'm', 'h']);
    assert.deepEqual(order(insert([block('a'), { ...memory, enabled: false }, history])), ['a', 'm', 'new', 'h']);
    const cat = block('c', { marker: 'category', enabled: false });
    const hiddenMacro = block('w', { group: 'c', content: 'prefix {{world}} suffix' });
    assert.deepEqual(order(insert([cat, hiddenMacro, { ...memory, group: 'c' }, history])), ['c', 'w', 'm', 'new', 'h']);
    assert.deepEqual(order(insert([block('u', { enabled: false, role: 'user' }), block('a')])), ['u', 'a', 'new']);
    assert.deepEqual(order(insert([block('a'), { ...history, enabled: false }, block('u', { role: 'user' })])), ['a', 'new', 'h', 'u']);
    // An inserted block remains present on subsequent checks.
    const result = insert([cat, hiddenMacro]);
    assert.equal(planBlocks(result, ['new'], true), null);
});

test('tracked IDs and exact macro blocks count as present regardless of activation', () => {
    for (const enabled of [true, false]) {
        for (const content of ['{{world}}', 'user edited content']) {
            assert.equal(planBlocks([block('ours', { content, enabled })], ['ours'], true), null);
        }
        assert.equal(planBlocks([block('manual', { content: '{{world}}', enabled })], [], true), null);
    }
    assert.equal(planBlocks([
        block('c', { marker: 'category', enabled: false }),
        block('manual', { content: '{{world}}', group: 'c' }),
    ], [], true), null);
    for (const content of ['prefix {{world}} suffix', '{{세계}}']) {
        assert.ok(planBlocks([block('manual', { content, enabled: false })], [], true));
    }
    assert.ok(planBlocks([], ['missing'], true));
});

test('any enabled macro skips insertion; moving an inserted block never moves it back', () => {
    for (const macro of ['{{world}}', '{{세계}}']) {
        assert.equal(planBlocks([block('a'), block('h', { marker: 'chat_history' }), block('w', { role: 'assistant', content: `prefix ${macro} suffix` })], [], true), null);
    }
    const blocks = insert([block('a'), block('h', { marker: 'chat_history' })]);
    const world = blocks.splice(1, 1)[0]; blocks.push(world);
    assert.equal(planBlocks(blocks, ['new'], true), null);
    assert.deepEqual(order(blocks), ['a', 'h', 'new']);
});

test('OFF removes only recorded IDs whose content is still exactly world', () => {
    const blocks = [block('ours', { content: '{{world}}', enabled: false }), block('other', { content: '{{world}}' }), block('edited', { content: '{{world}} ' }), block('alias', { content: '{{세계}}' })];
    assert.deepEqual(order(planBlocks(blocks, ['ours', 'edited', 'alias'], false).blocks), ['other', 'edited', 'alias']);
    assert.equal(planBlocks(blocks, [], false), null);
});

function fixture(rows = [preset('p')]) {
    const f = fake();
    const data = new Map([['u1', rows.map(row => structuredClone(row))], ['u2', [preset('private')]]]);
    const calls = [], writes = [];
    let beforeUpdate, permission = true, macro = true, time = 0;
    f.api.permissions.has = p => p !== 'presets' || permission;
    f.api.presets = {
        async list({ userId, limit, offset }) {
            calls.push(['list', userId, offset]);
            const rows = data.get(userId) || [];
            return { data: structuredClone(rows.slice(offset, offset + limit)), total: rows.length };
        },
        async get(id, userId) { calls.push(['get', userId, id]); return structuredClone(data.get(userId)?.find(p => p.id === id) || null); },
        async update(id, patch, userId) {
            const p = data.get(userId).find(p => p.id === id);
            await beforeUpdate?.(p, patch);
            assert.ok(Number.isInteger(patch.expected_cache_revision));
            if (p.cache_revision !== patch.expected_cache_revision) throw Object.assign(new Error('revision conflict'), { code: 'PRESET_REVISION_CONFLICT' });
            writes.push({ id, patch: structuredClone(patch), userId });
            p.prompt_order = structuredClone(patch.prompt_order); p.cache_revision++;
            // Same sorting behavior as host: every write moves its row to the front.
            data.set(userId, [p, ...data.get(userId).filter(row => row !== p)]);
            return structuredClone(p);
        },
    };
    const make = () => createAutoInsert({ api: f.api, macroReady: () => macro, now: () => time });
    return { f, data, calls, writes, make, setPermission(v) { permission = v; }, setMacro(v) { macro = v; }, setTime(v) { time = v; }, beforeUpdate(fn) { beforeUpdate = fn; } };
}

test('permission, enabled external extension, unknown status, self disabled, and unregistered macro are no-ops', async () => {
    const t = fixture(), service = t.make();
    assert.equal(await service.check('u1', { ...context, externalEnabled: true }), AUTO_NOTES.external);
    t.setPermission(false);
    assert.equal(await service.check('u1', context), AUTO_NOTES.permission);
    t.setPermission(true); t.setMacro(false);
    await service.check('u1', context); t.setMacro(true);
    await service.check('u1', null);
    await service.check('u1', { ...context, selfEnabled: false });
    await service.check('', context);
    assert.deepEqual(t.calls, []); assert.equal(t.f.files.size, 0);
    await service.dispose();
});

test('all pages, user isolation, revision-only patches, batched journal and no repeated writes', async () => {
    const t = fixture(Array.from({ length: 205 }, (_, i) => preset(`p${i}`)));
    t.data.get('u1').push({ ...preset('legacy'), provider: 'other', engine: 'other' });
    const storageWrite = t.f.api.userStorage.write;
    let journalWrites = 0;
    t.f.api.userStorage.write = async (...args) => { if (args[0] === INSERTED_PATH) journalWrites++; return storageWrite(...args); };
    const service = t.make();
    await Promise.all([service.check('u1', context), service.check('u1', context)]);
    assert.equal(t.writes.length, 205); assert.equal(journalWrites, 1);
    assert.equal(t.data.get('u2')[0].prompt_order.length, 0);
    assert.equal(t.data.get('u1').find(p => p.id === 'legacy').prompt_order.length, 0);
    for (const write of t.writes) assert.deepEqual(Object.keys(write.patch).sort(), ['expected_cache_revision', 'prompt_order']);
    assert.deepEqual(t.data.get('u1')[0].metadata, { keep: true });
    await service.dispose();
});

test('durable ownership survives restart, move and OFF; manual and edited blocks survive', async () => {
    const t = fixture(), service = t.make();
    await service.check('u1', context); await service.dispose();
    const row = t.data.get('u1')[0], owned = row.prompt_order[0];
    row.prompt_order = [block('h', { marker: 'chat_history' }), owned, block('manual', { content: '{{world}}' })];
    const restarted = t.make();
    await restarted.check('u1', context);
    assert.equal(t.writes.length, 1);
    t.f.files.set(`u1:${SETTINGS_PATH}`, JSON.stringify({ autoInsert: false }));
    await restarted.check('u1', { ...context, externalEnabled: true });
    assert.equal(t.writes.length, 1);
    await restarted.check('u1', context);
    assert.deepEqual(order(row.prompt_order), ['h', 'manual']);
    await restarted.dispose();
});

test('disabled inserted block survives restart and repeated checks without duplicates; OFF still removes it', async () => {
    const t = fixture([preset('p', [block('h', { marker: 'chat_history' })])]);
    const service = t.make();
    await service.check('u1', context);
    await service.dispose();
    const row = t.data.get('u1')[0], ours = row.prompt_order[0];
    ours.enabled = false;
    row.cache_revision++;
    const snapshot = structuredClone(row.prompt_order);
    const journal = t.f.files.get(`u1:${INSERTED_PATH}`);
    const restarted = t.make();
    await restarted.check('u1', context);
    t.setTime(60_000);
    await restarted.check('u1', context, 'periodic');
    assert.equal(t.writes.length, 1);
    assert.deepEqual(row.prompt_order, snapshot);
    assert.equal(t.f.files.get(`u1:${INSERTED_PATH}`), journal);
    row.prompt_order.push(block('manual', { content: '{{world}}', enabled: false }));
    t.f.files.set(`u1:${SETTINGS_PATH}`, JSON.stringify({ autoInsert: false }));
    await restarted.check('u1', context);
    assert.deepEqual(order(row.prompt_order), ['h', 'manual']);
    await restarted.dispose();
});

test('revision conflict preserves concurrent edits and retries with a fresh read', async () => {
    const t = fixture(), service = t.make();
    t.beforeUpdate(p => { p.prompt_order.push(block('concurrent')); p.cache_revision++; t.beforeUpdate(null); });
    assert.equal(await service.check('u1', context), AUTO_NOTES.failed);
    assert.deepEqual(order(t.data.get('u1')[0].prompt_order), ['concurrent']);
    await service.check('u1', context);
    assert.equal(t.writes.length, 1);
    assert.equal(t.data.get('u1')[0].prompt_order[0].id, 'concurrent');
    const owned = JSON.parse(t.f.files.get(`u1:${INSERTED_PATH}`));
    assert.equal(owned.p.length, 1);
    await service.dispose();
});

test('deleting our block reinserts it on the next check unless auto-insert is OFF', async () => {
    const t = fixture([preset('p', [block('h', { marker: 'chat_history' })])]);
    const service = t.make();
    try {
        await service.check('u1', context);
        const row = t.data.get('u1')[0], deleted = row.prompt_order[0].id;
        row.prompt_order = row.prompt_order.filter(b => b.id !== deleted);
        row.cache_revision++;
        t.setTime(60_000);
        await service.check('u1', context, 'periodic');
        assert.equal(t.writes.length, 2);
        assert.equal(row.prompt_order[0].content, '{{world}}');
        assert.notEqual(row.prompt_order[0].id, deleted);
        assert.equal(row.prompt_order[1].enabled, true);
        t.f.files.set(`u1:${SETTINGS_PATH}`, JSON.stringify({ autoInsert: false }));
        await service.check('u1', context);
        t.setTime(120_000);
        await service.check('u1', context, 'periodic');
        assert.deepEqual(order(row.prompt_order), ['h']);
        assert.equal(t.writes.length, 3);
    } finally { await service.dispose(); }
});

test('journal failure prevents preset insertion; interrupted commit retains cleanup ownership', async () => {
    const t = fixture(), service = t.make();
    const write = t.f.api.userStorage.write;
    t.f.api.userStorage.write = async () => { throw Error('unavailable'); };
    assert.equal(await service.check('u1', context), AUTO_NOTES.failed);
    assert.equal(t.writes.length, 0);
    t.f.api.userStorage.write = write;
    const update = t.f.api.presets.update;
    t.f.api.presets.update = async (...args) => { await update(...args); throw Error('reply lost'); };
    await service.check('u1', context); await service.dispose();
    t.f.api.presets.update = update;
    t.f.files.set(`u1:${SETTINGS_PATH}`, JSON.stringify({ autoInsert: false }));
    const restarted = t.make(); await restarted.check('u1', context);
    assert.equal(t.data.get('u1')[0].prompt_order.length, 0);
    await restarted.dispose();
});

test('periodic scans run at most once per minute per user, and stop after disposal', async () => {
    const t = fixture(), service = t.make();
    await service.check('u1', context);
    const count = t.calls.length;
    t.setTime(59_999); await service.check('u1', context, 'periodic');
    assert.equal(t.calls.length, count);
    t.setTime(60_000); await service.check('u1', context, 'periodic');
    assert.ok(t.calls.length > count);
    await service.dispose(); const stopped = t.calls.length;
    await service.check('u1', context); assert.equal(t.calls.length, stopped);
});

test('settings route toggles default ON and OFF without losing the floating button preference', async () => {
    const t = fixture(), stop = start(t.f.api);
    try {
        await t.f.rpc('POST', 'ext/auto-insert/check', { autoInsertContext: context });
        assert.equal(t.writes.length, 1);
        await t.f.rpc('POST', 'ext/settings', { floatingButton: false });
        const response = await t.f.rpc('POST', 'ext/settings', { autoInsert: false, autoInsertContext: context });
        assert.deepEqual(response.data.settings, { floatingButton: false, autoInsert: false });
        assert.equal(t.data.get('u1')[0].prompt_order.length, 0);
        assert.equal((await t.f.rpc('POST', 'ext/settings', { autoInsert: 'false' })).status, 400);
    } finally { await stop(); }
});

test('extension status uses host identifiers and enabled flag, failing closed on unreadable status', async () => {
    let requested;
    const read = extensions => readAutoInsertContext(async (...args) => { requested = args; return { ok: true, json: async () => ({ extensions }) }; });
    assert.deepEqual(await read([{ id: 'opaque', identifier: 'anon_world_lv', enabled: true }, { identifier: 'memory_autoinject_lv', enabled: true }]), { selfEnabled: true, externalEnabled: true });
    assert.equal(requested[0], '/api/v1/spindle');
    assert.equal((await read([{ identifier: 'memory_autoinject_lv', enabled: false }])).externalEnabled, false);
    assert.equal(await readAutoInsertContext(async () => { throw Error('offline'); }), null);
});

test('frontend startup, drawer and minute timer trigger checks; cleanup removes timer and subscription', async () => {
    let drawer, tick, delay, cancelled, unsubscribed = false;
    const calls = [], notes = [];
    const checks = startAutoInsertChecks({
        ctx: { state: { subscribe(key, fn) { assert.equal(key, 'ui.drawer'); drawer = fn; return () => { unsubscribed = true; }; } } },
        link: { async call(...args) { calls.push(args); return { note: 'ready' }; } },
        getContext: async () => context, setNote: note => notes.push(note),
        interval(fn, ms) { tick = fn; delay = ms; return 42; }, cancel(id) { cancelled = id; },
    });
    await checks.ready; assert.equal(calls.length, 1); assert.equal(delay, 60_000);
    drawer({ open: true }); await checks.check(); assert.equal(calls.length, 2);
    tick(); await checks.check(); assert.equal(calls[2][2].reason, 'periodic');
    checks.dispose(); tick(); await checks.check();
    assert.equal(calls.length, 3); assert.equal(cancelled, 42); assert.ok(unsubscribed); assert.equal(notes.length, 3);
});


test('radio history anchor: insert before the group without changing any existing enabled state', () => {
    for (const group of [undefined, 'radio']) {
        const blocks = [
            block('context', { marker: 'category', categoryMode: 'checkbox' }),
            block('system', { group: 'context' }),
            block('radio', { marker: 'category', categoryMode: 'radio' }),
            block('choice', { group, enabled: false }),
            block('history', { marker: 'chat_history', group }),
            block('other', { group, enabled: false }),
            block('next', { marker: 'category' }),
        ];
        const before = structuredClone(blocks);
        blocks.forEach(Object.freeze);
        Object.freeze(blocks);
        const result = insert(blocks);
        assert.deepEqual(result.map(b => b.id), ['context', 'system', 'new', 'radio', 'choice', 'history', 'other', 'next']);
        assert.equal(result[2].group, 'context');
        assert.equal(result[2].enabled, true);
        assert.equal(result.find(b => b.id === 'history').enabled, true);
        assert.deepEqual(result.filter(b => b.id !== 'new'), before);
    }
});

test('radio fallback moves above the category, including append and empty categories', () => {
    const radio = block('radio', { marker: 'category', categoryMode: 'radio' });
    for (const [blocks, expected] of [
        [[radio, block('s', { group: 'radio' })], ['new', 'radio', 's']],
        [[radio, block('s', { group: 'radio' }), block('off', { group: 'radio', enabled: false })], ['new', 'radio', 's', 'off']],
        [[radio, block('s', { group: 'radio' }), ...['x', 'y', 'z'].map(id => block(id, { group: 'radio', enabled: false }))], ['new', 'radio', 's', 'x', 'y', 'z']],
    ]) {
        const before = structuredClone(blocks);
        const result = insert(blocks);
        assert.deepEqual(result.map(b => b.id), expected);
        const added = result.find(b => b.id === 'new');
        assert.equal(added.group, null);
        assert.equal(added.enabled, true);
        assert.deepEqual(result.filter(b => b.id !== 'new'), before);
    }
    const result = insert([radio]);
    assert.equal(result.find(b => b.id === 'new').group, null);
});

test('non-radio categories retain history placement regardless of explicit groups', () => {
    for (const categoryMode of [undefined, null, 'checkbox']) {
        const group = 'category';
        const blocks = [block('category', { marker: 'category', categoryMode }), block('history', { marker: 'chat_history', group })];
        const before = structuredClone(blocks);
        const result = insert(blocks);
        assert.deepEqual(result.map(b => b.id), ['category', 'new', 'history']);
        assert.equal(result[1].group, group);
        assert.equal(result[1].enabled, true);
        assert.deepEqual(result.filter(b => b.id !== 'new'), before);
    }
});

test('Memory anchor in a radio category also stays intact and enabled', () => {
    const blocks = [block('radio', { marker: 'category', categoryMode: 'radio' }),
        block('memory', { name: '📚 Memory', content: '{{memory_ledger}}', group: 'radio' }),
        block('h', { marker: 'chat_history', group: null })];
    const before = structuredClone(blocks);
    const result = insert(blocks);
    assert.deepEqual(order(result), ['new', 'radio', 'memory', 'h']);
    assert.equal(result[0].group, null);
    assert.equal(result[0].enabled, true);
    assert.deepEqual(result.slice(1), before);
});


test('R-A: cross consecutive radio markers until a normal category or before the topmost radio marker', () => {
    for (const categoryMode of [undefined, null, 'checkbox', 'radio']) {
        for (const group of [undefined, null, 'r2', 'incorrect']) {
            const prefix = [block('root'), block('r1', { marker: 'category', categoryMode }), block('selected')];
            const blocks = [...prefix, block('r2', { marker: 'category', categoryMode: 'radio' }),
                block('off', { enabled: false }), block('h', { marker: 'chat_history', group })];
            blocks.forEach(Object.freeze);
            Object.freeze(blocks);
            const next = insert(blocks);
            const index = categoryMode === 'radio' ? 1 : 3;
            assert.equal(next[index].id, 'new');
            assert.equal(next[index].group, categoryMode === 'radio' ? null : 'r1');
            const assembled = structuredClone(next);
            normalizeCategoryBlockStates(assembled);
            for (const id of ['new', 'selected', 'h']) assert.equal(assembled.find(b => b.id === id).enabled, true);
            // Deletion still reinserts at the same safe position on the next check.
            const deleted = next.filter(b => b.id !== 'new');
            assert.deepEqual(planBlocks(deleted, ['new'], true, () => 'new').blocks, next);
        }
    }
});

for (const worldFirst of [true, false]) {
    test(`radio placement preserves leading system and World above Memory: ${worldFirst ? 'World first' : 'Memory first'}`, () => {
        for (const selected of ['s', 'h']) {
            const blocks = [block('sys0'), block('r', { marker: 'category', categoryMode: 'radio' }),
                block('s', { group: 'r', enabled: selected === 's' }),
                block('h', { marker: 'chat_history', group: 'r', enabled: selected === 'h' })];
            // Simulate Memory's insertion immediately before the topmost radio marker.
            const insertMemory = rows => {
                const index = rows.findIndex(b => b.id === 'r');
                return [...rows.slice(0, index), block('memory', { name: '📚 Memory', content: '{{memory_ledger}}' }), ...rows.slice(index)];
            };
            const next = worldFirst ? insertMemory(insert(blocks)) : insert(insertMemory(blocks));
            assert.deepEqual(order(next), ['sys0', 'new', 'memory', 'r', 's', 'h']);
            for (const id of ['new', 'memory']) assert.equal(next.find(b => b.id === id).group, null);
            assert.deepEqual(next.filter(b => !['new', 'memory'].includes(b.id)), blocks);
            const baseline = structuredClone(blocks);
            const assembled = structuredClone(next);
            normalizeCategoryBlockStates(baseline);
            normalizeCategoryBlockStates(assembled);
            for (const id of ['sys0', 'new', 'memory', selected]) assert.equal(assembled.find(b => b.id === id).enabled, true);
            assert.deepEqual(assembled.filter(b => !['new', 'memory'].includes(b.id)), baseline);
        }
    });
}

test('R-B: radio tails and next-category boundaries never become insertion exits', () => {
    for (const group of [undefined, null, 'r', 'incorrect']) {
        const radio = block('r', { marker: 'category', categoryMode: 'radio' });
        for (const tail of [
            [block('s', { group }), block('u', { group, role: 'user', enabled: false })],
            [block('s', { group }), block('t', { group })],
            [block('s', { group }), block('t', { group }), block('n', { marker: 'category' }), block('u', { role: 'user' })],
            [block('s', { group }), block('u', { group, role: 'user' })],
            [],
        ]) {
            const blocks = [radio, ...tail];
            const next = insert(blocks);
            assert.deepEqual(order(next), ['new', ...order(blocks)]);
            assert.equal(next[0].group, null);
            const assembled = structuredClone(next);
            normalizeCategoryBlockStates(assembled);
            assert.equal(assembled[0].enabled, true);
            if (tail.length) assert.equal(assembled.find(b => b.id === 's').enabled, true);
        }
    }
});

test('normal and checkbox history ignores stale group fields and keeps existing enabled blocks', () => {
    for (const categoryMode of [undefined, null, 'checkbox']) {
        for (const group of [undefined, null, 'c', 'incorrect']) {
            const blocks = [block('c', { marker: 'category', categoryMode }), block('s'),
                block('h', { marker: 'chat_history', group }), block('off', { enabled: false })];
            const next = insert(blocks);
            assert.deepEqual(order(next), ['c', 's', 'new', 'h', 'off']);
            assert.equal(next[2].group, 'c');
        }
    }
});
