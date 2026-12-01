import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUserInstance } from '../src/adapter/instance.js';
import { fake } from './fake.js';
import { start } from '../src/backend.js';
import { LOOKS_TAIL } from '../src/adapter/illustrator.js';

async function bootIllustrator(t, options = {}) {
    const f = fake({ lean: true, ...options });
    let stop = start(f.api, { debounceMs: 0 });
    t.after(() => stop());
    const rpc = async (method, path, body) => {
        const result = await f.rpc(method, path, body, 'u1');
        assert.equal(result.ok, true, result.error);
        return result.data;
    };
    const world = await rpc('POST', 'world-archive/worlds', { name: 'Illustration' });
    await rpc('PUT', 'world-archive/rooms/chat-a', { worldId: world.worldId });
    for (const [name, hair, eyes] of [['Mira', 'black', 'blue'], ['Nora', 'blonde', 'green']]) {
        await rpc('POST', `world-archive/worlds/${world.worldId}/entities`, { type: 'person', name, fields: { hair, eyes } });
    }
    return {
        f,
        // Image preset evaluation uses an empty message environment, commit=false, and the owner in env.extra.
        context: { commit: false, env: { chat: { id: 'chat-a', lastCharMessage: '' }, extra: { userId: 'u1', messages: [] }, system: { lastGenerationType: 'normal' } } },
        render: ctx => f.macros.get('world_looks').handler(ctx),
        restart: async () => { await stop(); stop = start(f.api, { debounceMs: 0 }); },
    };
}

test('image preset macro reaches upstream looks with only the latest assistant cast and one bounded read', async t => {
    const { f, context, render, restart } = await bootIllustrator(t);
    f.addMessages('chat-a', [
        ...Array.from({ length: 80 }, () => ({ role: 'assistant', content: 'Nora walks home.' })),
        { role: 'assistant', content: 'Mira opens the door.' },
        { role: 'user', content: 'Where is Nora?' },
        { role: 'system', content: 'Nora has blonde hair.' },
    ]);
    f.messages.get('chat-a').at(-1).role = 'system';
    // A fresh worker must resolve the owner from the real serialized environment, without an already loaded instance.
    await restart();
    f.state.messageReads = [];
    const block = await render(context);
    assert.match(block, /^<world_archive_looks>/);
    assert.match(block, /Mira — hair: black hair \/ eyes: blue eyes/);
    assert.doesNotMatch(block, /Nora|blonde hair|green eyes|\[외형\]|@Name/);
    assert.match(block, /The character appearance reference wins where it already names these traits\./);
    assert.deepEqual(f.state.messageReads, [{ tail: LOOKS_TAIL, light: true, includeExtra: false }]);
    assert.equal(f.state.modelCalls.length, 0);
    assert.equal(await render({ chatId: 'chat-a', userId: 'u1', commit: true }), block, 'ordinary contexts use the same block');
    f.addMessages('chat-a', [{ role: 'assistant', content: 'Nora arrives.' }]);
    const next = await render(context);
    assert.match(next, /Nora — hair: blonde hair \/ eyes: green eyes/);
    assert.doesNotMatch(next, /Mira|black hair|blue eyes/);
    assert.equal(f.state.messageReads.length, 3);
    assert.ok(f.state.messageReads.every(read => read.tail === LOOKS_TAIL && read.limit == null));
});

test('looks macro is empty without a reply in its bounded window and never revives an empty latest reply', async t => {
    const { f, context, render } = await bootIllustrator(t);
    for (const messages of [
        [],
        [{ role: 'user', content: 'Mira' }],
        [{ role: 'assistant', content: 'Mira' }, { role: 'assistant', content: ' ' }],
        [{ role: 'assistant', content: 'Mira' }, { role: 'assistant', content: 'Nobody enters.' }],
        [{ role: 'assistant', content: 'Mira' }, ...Array.from({ length: LOOKS_TAIL }, () => ({ role: 'user', content: 'Mira' }))],
    ]) {
        f.messages.set('chat-a', []);
        f.addMessages('chat-a', messages);
        f.state.messageReads = [];
        assert.equal(await render(context), '');
        assert.equal(f.state.messageReads.length, 1);
        assert.equal(f.state.messageReads[0].tail, LOOKS_TAIL);
    }
    assert.equal(await render({}), '');
    assert.equal(await render({ chatId: 'unknown' }), '');
});

test('looks macro never falls back to an unbounded read or bypasses permissions and ownership', async t => {
    const { f, context, render } = await bootIllustrator(t, { lean: false });
    f.addMessages('chat-a', [{ role: 'assistant', content: 'Mira' }]);
    f.state.messageReads = [];
    assert.equal(await render(context), '');
    assert.deepEqual(f.state.messageReads, []);
    f.api.host = { capabilities: { 'chat-lean-messages-v1': 1 } };
    assert.equal(await render({ ...context, env: { ...context.env, extra: { userId: 'u2' } } }), '');
    assert.deepEqual(f.state.messageReads, []);
    f.state.denied.push('chat_mutation');
    assert.equal(await render(context), '');
    assert.deepEqual(f.state.messageReads, []);
});

test('bundled upstream service honours image-specific values when supplied, without enabling unavailable fix labels', () => {
    const f = fake({ lean: true });
    const inst = createUserInstance({ api: f.api, userId: 'u1' });
    try {
        inst.svc._test.useStore({
            roomWorldId: () => 'world',
            readEntities: () => ({ entities: [{ entityId: 'mira', type: 'person', status: 'confirmed', name: 'Mira', aliases: [], fields: { hair: 'black', eyes: 'blue' } }], relations: [] }),
        });
        const context = { chatId: 'chat-a', mainResponse: 'Mira arrives.', characters: [{ id: 'card', name: 'Mira' }] };
        assert.match(inst.svc.illustratorLooks(context, false), /hair: black hair/);
        const block = inst.svc.illustratorLooks({ ...context, memory: { _illustratorImageAppearanceOverrides: { card: 'red hair' } } }, false);
        assert.doesNotMatch(block, /black hair|@Name/);
        assert.match(block, /Mira — eyes: blue eyes/);
        const prompt = '@Mira, red hair, red eyes';
        assert.equal(inst.svc.illustratorFix(context.chatId, prompt), prompt, 'labels=false does not arm a fake correction hook');
    } finally { inst.dispose(); }
});

test('generated illustration module keeps appearance corrections and shell markers isolated per user', () => {
    const f = fake({ lean: true });
    const users = ['u1', 'u2'].map(userId => createUserInstance({ api: f.api, userId }));
    const context = { chatId: 'shared-id', mainResponse: 'Mira opens the door.', recentMessages: [], characters: [] };
    try {
        for (const [i, inst] of users.entries()) {
            inst.svc._test.useStore({
                roomWorldId: id => id === context.chatId ? 'world' : null,
                readEntities: () => ({ entities: [{
                    entityId: 'person', type: 'person', status: 'confirmed', name: 'Mira', aliases: [],
                    fields: { hair: i ? 'blonde' : 'black', eyes: i ? 'green' : 'blue' },
                }], relations: [] }),
            });
            assert.match(inst.svc.illustratorLooks(context, true), i ? /blonde hair/ : /black hair/);
        }
        const prompt = '@Mira, 1girl, red hair, red eyes';
        assert.match(users[0].svc.illustratorFix(context.chatId, prompt), /black hair/);
        assert.match(users[1].svc.illustratorFix(context.chatId, prompt), /blonde hair/);
        users[0].hostGlobal.__shellWorldLooks = {};
        assert.equal(users[0].svc.illustratorLooks(context, true), '');
        assert.equal(users[0].svc.illustratorFix(context.chatId, prompt), prompt);
        assert.match(users[1].svc.illustratorLooks(context, true), /blonde hair/);
        assert.equal(users[1].svc.illustratorLooks({ ...context, chatId: 'unlinked' }, true), '');
    } finally { for (const inst of users) inst.dispose(); }
});
