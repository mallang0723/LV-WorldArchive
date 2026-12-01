// The built-from-source backend on the fake Spindle host (tests/fake.js): no host, no model provider, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fake } from './fake.js';
import { start, KOREAN, sanitize } from '../src/backend.js';

const U = 'u1';
const wait = ms => new Promise(r => setTimeout(r, ms));
async function boot(opts = {}) {
    const f = fake({ lean: true, ...opts });
    const stop = await start(f.api, { debounceMs: 0 });
    const rpc = async (method, path, body, user = U) => (await f.rpc(method, path, body, user));
    return { f, stop, rpc };
}
const data = r => { assert.ok(r.ok, `rpc failed: ${r.error}`); return r.data; };
async function world(rpc, f, chat = 'chat-a') {
    const w = data(await rpc('POST', 'world-archive/worlds', { name: '달빛호수' }));
    data(await rpc('PUT', `world-archive/rooms/${chat}`, { worldId: w.worldId }));
    data(await rpc('POST', `world-archive/worlds/${w.worldId}/entities`, { type: 'person', name: '하루', fields: { appearance: '검은 머리의 빵집 사장' }, description: '무뚝뚝하다' }));
    data(await rpc('POST', `world-archive/worlds/${w.worldId}/entities`, { type: 'place', name: '빵집', description: '30년 된 가게' }));
    return w;
}

test('status: the screen compares the server version with its own (the upstream one, no -lv suffix)', async () => {
    const { rpc, stop } = await boot();
    const s = data(await rpc('GET', 'world-archive/status'));
    assert.equal(s.version, '0.8.5-beta');
    assert.equal(s.contract, 2);
    await stop();
});

test('a world: create, link a room, settings, preview, and the data lands in the user storage', async () => {
    const { f, rpc, stop } = await boot();
    f.addMessages('chat-a', [{ role: 'user', content: '하루, 빵집 열었어?' }, { role: 'assistant', content: '하루는 빵집 문을 열었다.' }]);
    const w = await world(rpc, f);
    const pv = data(await rpc('GET', 'world-archive/rooms/chat-a/preview'));
    assert.match(pv.text, /하루/);
    assert.ok([...f.files.keys()].some(k => k.startsWith(`${U}:world-archive/`)), 'files in storage');
    assert.deepEqual(data(await rpc('GET', 'world-archive/rooms/chat-a/entities')).worldId, w.worldId);
    await stop();
});

test('{{world}} macro answers with the original render, per room', async () => {
    const { f, rpc, stop } = await boot();
    f.addMessages('chat-a', [{ role: 'user', content: '하루가 빵집에 있어' }, { role: 'assistant', content: '하루는 빵집 문을 열었다.' }]);
    await world(rpc, f);
    const m = f.macros.get('world');
    assert.ok(m && f.macros.get('world_looks'));
    const text = await m.handler({ chatId: 'chat-a', userId: U });
    assert.match(text, /하루/);
    assert.equal(await m.handler({ chatId: 'chat-none', userId: U }), '');
    await stop();
});

test('{{world_looks}} supplies scene appearances to a preset and stays scoped to the chat owner', async () => {
    const { f, rpc, stop } = await boot();
    try {
        f.addMessages('chat-a', [{ role: 'assistant', content: '하루는 빵집 문을 열었다.' }]);
        const w = await world(rpc, f);
        data(await rpc('POST', `world-archive/worlds/${w.worldId}/entities`, {
            type: 'person', name: '서아', fields: { appearance: '금발에 초록 눈' },
        }));
        const macro = f.macros.get('world_looks');
        const text = await macro.handler({ chatId: 'chat-a' });
        assert.match(text, /하루/);
        assert.match(text, /<world_archive_looks>/);
        assert.match(text, /black hair/);
        assert.doesNotMatch(text, /서아|금발/);
        assert.equal(await macro.handler({ chatId: 'chat-none', userId: U }), '');
        assert.equal(await macro.handler({ chatId: 'chat-a', userId: 'u2' }), '');
        assert.ok(f.state.messageReads.every(r => r && (r.limit != null || r.tail != null)));
        assert.equal(f.state.modelCalls.length, 0);
    } finally { await stop(); }
});

test('the original spelling {{세계}} / {{세계외형}} is filled by the interceptor', async () => {
    const { f, rpc, stop } = await boot();
    f.addMessages('chat-a', [{ role: 'user', content: '하루가 빵집에 있어' }, { role: 'assistant', content: '하루는 빵집 문을 열었다.' }]);
    await world(rpc, f);
    const prompt = [{ role: 'system', content: '앞\n{{세계}}\n뒤' }, { role: 'system', content: '{{세계외형}}' }, { role: 'user', content: '안녕' }];
    const out = await f.intercept(prompt, { userId: U, chatId: 'chat-a' });
    assert.match(out.messages[0].content, /하루/);
    assert.ok(!out.messages[0].content.includes('{{세계}}'));
    assert.ok(!out.messages[1].content.includes('{{세계외형}}'));
    assert.match(out.messages[1].content, /\[외형\]/);
    assert.doesNotMatch(out.messages[1].content, /<world_archive_looks>/);
    assert.equal(out.messages[2].content, '안녕');
    // a prompt without the spellings is returned as it came
    const plain = [{ role: 'user', content: 'x' }];
    assert.deepEqual((await f.intercept(plain, { userId: U })).messages, plain);
    // no world linked: the spelling is removed, not left in the prompt
    const none = await f.intercept([{ role: 'system', content: 'a{{세계}}b' }], { userId: U, chatId: 'chat-none' });
    assert.equal(none.messages[0].content, 'ab');
    assert.deepEqual(KOREAN.map(k => k[0]), ['{{::세계외형}}', '{{세계외형}}', '{{::세계}}', '{{세계}}']);
    // the form Lumiverse's macro parser leaves (seen on a real host: {{세계}} comes out as {{::세계}})
    const seen = await f.intercept([{ role: 'system', content: 'x {{::세계}} y {{::세계외형}} z' }], { userId: U, chatId: 'chat-a' });
    assert.ok(!seen.messages[0].content.includes('{{') && /하루/.test(seen.messages[0].content));
    await stop();
});

test('braces inside the world text cannot become macros', () => {
    assert.ok(!sanitize('{{user}} 와 {{char}}').includes('{{'));
});

test('users are separate: another user sees nothing of this one', async () => {
    const { f, rpc, stop } = await boot();
    await world(rpc, f);
    const other = data(await rpc('GET', 'world-archive/worlds', undefined, 'u2'));
    assert.deepEqual(other.worlds, []);
    await stop();
});

test('automatic reading: a reply ends, the model is asked with the chat read through pages, items land with their evidence', async () => {
    const { f, rpc, stop } = await boot();
    const w = data(await rpc('POST', 'world-archive/worlds', { name: '달빛호수' }));
    data(await rpc('PUT', 'world-archive/rooms/chat-a', { worldId: w.worldId }));
    const conn = f.connections[0].id;
    data(await rpc('PATCH', `world-archive/worlds/${w.worldId}`, { revision: w.revision, auto: { enabled: true, connectionId: conn } }));
    f.addMessages('chat-a', Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: i % 2 ? `서아는 달빛호수 근처 은방울 카페에서 일했다. ${i}` : `서아는 은방울 카페 이야기를 했다 ${i}` })));
    for (const m of f.messages.get('chat-a')) f.emit('MESSAGE_SENT', { chatId: 'chat-a', message: m }, U);   // the host's events keep the snapshot current
    f.model = async () => JSON.stringify({ items: [{ type: 'place', name: '은방울 카페', fields: {}, memo: '달빛호수 근처의 카페', evidence: '서아는 달빛호수 근처 은방울 카페에서 일했다.' }], relations: [], timetable: [], calendar: [] });
    const read = data(await rpc('POST', 'world-archive/rooms/chat-a/auto', { all: true }));
    void read;
    await wait(200);
    const list = data(await rpc('GET', `world-archive/worlds/${w.worldId}/entities`)).entities;
    assert.ok(f.state.modelCalls.length >= 1, 'the model was asked');
    assert.equal(f.state.modelCalls[0].connection_id, conn);
    assert.ok(list.some(e => e.name === '은방울 카페'), JSON.stringify(list.map(e => e.name)));
    // reading went through pages, not a bare read of the whole chat
    assert.ok(f.state.messageReads.length > 0);
    assert.ok(f.state.messageReads.every(r => r && (r.limit != null || r.tail != null)), JSON.stringify(f.state.messageReads));
    await stop();
});

test('a branch inherits the world, a deleted chat loses its link', async () => {
    const { f, rpc, stop } = await boot();
    await world(rpc, f);
    f.chats.set('chat-b', { id: 'chat-b', name: 'b', metadata: {} });
    f.emit('CHAT_FORKED', { sourceChatId: 'chat-a', forkedChatId: 'chat-b' }, U);
    await wait(50);
    assert.ok(data(await rpc('GET', 'world-archive/rooms/chat-b')).worldId);
    f.emit('CHAT_DELETED', { id: 'chat-b' }, U);
    await wait(50);
    assert.equal(data(await rpc('GET', 'world-archive/rooms/chat-b')).worldId ?? null, null);
    await stop();
});

test('GET /api/chats/:id answers the room name for the screen; a chat that is not the user\'s is refused', async () => {
    const { f, rpc, stop } = await boot();
    const r = data(await rpc('GET', 'chats/chat-a'));
    assert.equal(r.id, 'chat-a');
    const miss = await rpc('GET', 'chats/nope');
    assert.equal(miss.ok, false);
    await stop();
});

test('dist/backend.js passes the host\'s static scan (regexes copied from Lumiverse)', async () => {
    if (!existsSync(new URL('../dist/backend.js', import.meta.url))) return;
    const src = readFileSync(new URL('../dist/backend.js', import.meta.url), 'utf8');
    const { SCAN } = await import('../scripts/scan-patterns.mjs');
    for (const re of SCAN) assert.ok(!re.test(src), `dist/backend.js matches ${re}`);
});

// Lumiverse's macro context has no user id; the host's chat ownership is what keeps one user's world out of another's chat (SYHO-247 condition 1).
test('another user cannot link a chat that is not theirs; the userless {{world}} macro only serves the chat\'s owner', async () => {
    const { f, rpc, stop } = await boot();
    f.addMessages('chat-a', [{ role: 'user', content: '하루가 빵집에 있어' }, { role: 'assistant', content: '하루는 빵집 문을 열었다.' }]);
    await world(rpc, f);                                              // u1 links chat-a, which is u1's
    const intruder = data(await rpc('POST', 'world-archive/worlds', { name: '침입자 세계' }, 'u2'));
    for (const [m, p, b] of [['PUT', 'world-archive/rooms/chat-a', { worldId: intruder.worldId }], ['GET', 'world-archive/rooms/chat-a/preview'], ['GET', 'world-archive/rooms/chat-a/entities'], ['POST', 'world-archive/rooms/chat-a/auto', { all: true }]]) {
        const r = await rpc(m, p, b, 'u2');
        assert.equal(r.ok, false, `${m} ${p} must be refused`); assert.equal(r.status, 404);
    }
    // the same refusal whatever the spelling: the check and the router read one normalised path (SYHO-250 condition 1)
    for (const p of ['world-archive/rooms//chat-a', 'world-archive/rooms///chat-a', '/world-archive/rooms/chat-a/', 'world-archive//rooms//chat-a/preview', 'api/world-archive/rooms//chat-a/entities', '/api/world-archive//rooms/chat-a', 'world-archive/rooms/chat%2Da', 'world-archive/rooms//chat%2Da/names', 'world-archive/rooms/chat-a?x=1', 'world-archive/rooms//chat-a?x=1', 'world-archive/%72ooms//chat-a', 'world-archive/rooms/chat-a#/preview']) {
        for (const m of ['GET', 'PUT']) {
            const r = await rpc(m, p, m === 'PUT' ? { worldId: intruder.worldId } : undefined, 'u2');
            assert.equal(r.ok, false, `${m} ${p} must be refused`); assert.equal(r.status, 404, `${m} ${p}`);
        }
    }
    // the host has no user on the macro context: the answer is u1's world for u1's chat, never u2's
    f.chats.set('chat-u2', { id: 'chat-u2', name: 'u2방', owner: 'u2', metadata: {} });
    f.addMessages('chat-u2', [{ role: 'user', content: '안녕' }]);
    data(await rpc('PUT', 'world-archive/rooms/chat-u2', { worldId: intruder.worldId }, 'u2'));   // u2 links their own: allowed
    const text = await f.macros.get('world').handler({ chatId: 'chat-a' });                      // no userId
    assert.match(text, /하루/); assert.ok(!text.includes('침입자'));
    assert.match(await f.macros.get('world').handler({ chatId: 'chat-u2' }), /침입자/);
    // a link planted before the check (u2's storage names a chat that is not u2's) is not served either
    f.chats.get('chat-u2').owner = 'u1';
    assert.equal(await f.macros.get('world').handler({ chatId: 'chat-u2' }), '{{세계}}');
    await stop();
});
