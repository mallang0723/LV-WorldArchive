// The memory library's channels (adapter/interop.js) and persistence across a restart, on the fake host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';
import { start } from '../src/backend.js';

const U = 'u1';
const data = r => { assert.ok(r.ok, `rpc failed: ${r.error}`); return r.data; };
async function boot(f) { const stop = await start(f.api, { debounceMs: 0 }); return { stop, rpc: (m, p, b, u = U) => f.rpc(m, p, b, u) }; }
async function seed(rpc) {
    const w = data(await rpc('POST', 'world-archive/worlds', { name: '달빛호수' }));
    data(await rpc('PUT', 'world-archive/rooms/chat-a', { worldId: w.worldId }));
    data(await rpc('POST', `world-archive/worlds/${w.worldId}/entities`, { type: 'person', name: '하루', aliases: ['Haru'], description: '빵집 사장' }));
    return w;
}
const ask = (f, req) => { f.rpcPool.peers.set('anon_memory_lv.wa-req', req); };
const call = async f => f.rpcPool.handlers.get('api').fn({ endpoint: 'api', requesterExtensionId: 'anon_memory_lv', effectivePermissions: ['chats', 'chat_mutation'] });

test('the api endpoint is published for the memory library only, with the permissions private chat text needs', async () => {
    const f = fake({ lean: true });
    const { stop } = await boot(f);
    const h = f.rpcPool.handlers.get('api');
    assert.ok(h);
    assert.deepEqual(h.policy.requires, ['chats', 'chat_mutation']);
    await assert.rejects(h.fn({ endpoint: 'api', requesterExtensionId: 'someone_else', effectivePermissions: [] }), /not allowed/);
    await stop();
    assert.equal(f.rpcPool.handlers.has('api'), false);
});

test('the original api over the channel: roomEntities, lookup, names, roomRelations, entity, suggest, status — same answers as the HTTP', async () => {
    const f = fake({ lean: true });
    const { rpc, stop } = await boot(f);
    const w = await seed(rpc);
    const peers = f.rpcPool.peers;
    peers.set('anon_memory_lv.wa-req', { v: 1, nonce: 'n1', userId: U, chatId: 'chat-a', op: 'roomEntities' });
    let r = await call(f);
    assert.equal(r.nonce, 'n1'); assert.equal(r.ok, true);
    assert.equal(r.data.worldId, w.worldId);
    assert.deepEqual(r.data, data(await rpc('GET', 'world-archive/rooms/chat-a/entities')));
    ask(f, { v: 1, nonce: 'n2', userId: U, chatId: 'chat-a', op: 'lookup', args: ['haru'] });
    r = await call(f);
    assert.equal(r.data.entity.name, '하루');
    ask(f, { v: 1, nonce: 'n3', userId: U, chatId: 'chat-a', op: 'roomRelations' });
    assert.deepEqual((await call(f)).data.relations, []);
    ask(f, { v: 1, nonce: 'n4', userId: U, op: 'status' });
    assert.equal((await call(f)).data.contract, 2);
    // suggest: refused while automatic updates are off, written once they are on
    ask(f, { v: 1, nonce: 'n5', userId: U, chatId: 'chat-a', op: 'suggest', args: [[{ type: 'place', name: '빵집', evidence: '하루의 빵집' }], 'memory-module'] });
    assert.equal((await call(f)).data.written, false);
    data(await rpc('PATCH', `world-archive/worlds/${w.worldId}`, { revision: w.revision, auto: { enabled: true, connectionId: 'conn-a' } }));
    r = await call(f);
    assert.equal(r.data.written, true);
    assert.ok(data(await rpc('GET', `world-archive/worlds/${w.worldId}/entities`)).entities.some(e => e.name === '빵집'));
    await stop();
});

test('the channel checks the user and the chat: a chat of another user is refused, a bad request throws, HTTP only reaches /api/world-archive', async () => {
    const f = fake({ lean: true });
    const { rpc, stop } = await boot(f);
    await seed(rpc);
    ask(f, { v: 1, nonce: 'x', userId: U, chatId: 'chat-missing', op: 'roomEntities' });
    const r = await call(f);
    assert.equal(r.ok, false); assert.equal(r.status, 404);
    // a chat that exists but is another user's (the fake's chats.get follows the host: it takes the user)
    ask(f, { v: 1, nonce: 'x', userId: 'u2', chatId: 'chat-a', op: 'roomEntities' });
    assert.equal((await call(f)).status, 404);
    ask(f, { v: 1, nonce: 'x', userId: 'u2', op: 'http', http: { method: 'PUT', path: '/api/world-archive/rooms/chat-a', body: { worldId: 'w' } } });
    assert.equal((await call(f)).status, 404);
    for (const path of ['/api/world-archive/rooms//chat-a', 'world-archive/rooms///chat-a/preview', '/api/world-archive/rooms/chat-a/', '/api/world-archive//rooms//chat-a', '/api/world-archive/rooms//chat%2Da', '/api/world-archive/rooms//chat-a?x=1']) {
        ask(f, { v: 1, nonce: 'x', userId: 'u2', op: 'http', http: { method: 'PUT', path, body: { worldId: 'w' } } });
        const bad = await call(f).catch(e => e);
        assert.equal(bad.status, 404, path);
    }
    ask(f, { v: 1, nonce: 'x', userId: U, op: 'nope' });
    await assert.rejects(call(f), /bad request/);
    ask(f, { v: 1, nonce: 'y', userId: U, op: 'http', http: { method: 'GET', path: '/api/chats/chat-a' } });
    assert.equal((await call(f)).ok, false);
    ask(f, { v: 1, nonce: 'z', userId: U, op: 'http', http: { method: 'GET', path: '/api/world-archive/worlds' } });
    assert.equal((await call(f)).data.worlds.length, 1);
    await stop();
});

test('the memory module\'s story date and language (the original asks through app.inject): over the memory library\'s endpoint when it is there, nothing when it is not', async () => {
    const f = fake({ lean: true });
    const { rpc, stop } = await boot(f);
    const w = await seed(rpc);
    f.addMessages('chat-a', [{ role: 'user', content: '안녕' }, { role: 'assistant', content: '하루가 인사했다.' }]);
    // memory library absent: the read of its endpoint fails, the original carries on without it
    assert.ok(data(await rpc('GET', 'world-archive/rooms/chat-a/preview')));
    assert.ok(f.rpcPool.reads.includes('anon_memory_lv.world-room'), 'asked once');
    assert.deepEqual(f.rpcPool.synced.get('mem-req').chatId, 'chat-a');
    // memory library present: it answers with the nonce of the request (another room: the original keeps answers 30 s per room)
    const origRead = f.api.rpcPool.read;
    f.api.rpcPool.read = async ep => { if (ep === 'anon_memory_lv.world-room') { const q = f.rpcPool.synced.get('mem-req'); return { v: 1, nonce: q.nonce, userId: q.userId, chatId: q.chatId, enabled: true, storyDate: '2026-03-05', memoryLanguage: 'en' }; } return origRead(ep); };
    f.chats.set('chat-b', { id: 'chat-b', name: 'b', metadata: {} });
    f.addMessages('chat-b', [{ role: 'user', content: '안녕' }, { role: 'assistant', content: '하루가 인사했다.' }]);
    data(await rpc('PUT', 'world-archive/rooms/chat-b', { worldId: w.worldId }));
    await f.macros.get('world').handler({ chatId: 'chat-b', userId: U });
    assert.equal(data(await rpc('GET', 'world-archive/rooms/chat-b/preview')).today.date, '2026-03-05');
    await stop();
});

test('everything survives a restart: a second backend on the same storage reads the first one\'s files', async () => {
    const f = fake({ lean: true });
    let b = await boot(f);
    const w = await seed(b.rpc);
    await b.stop();
    b = await boot(f);
    const list = data(await b.rpc('GET', `world-archive/worlds/${w.worldId}/entities`)).entities;
    assert.deepEqual(list.map(e => e.name), ['하루']);
    assert.equal(data(await b.rpc('GET', 'world-archive/rooms/chat-a')).worldId, w.worldId);
    await b.stop();
});

// R1 (SYHO-252): the host's assertRequesterCanReadEndpoint — no `requires` means any extension may read; otherwise requester AND owner both hold every permission.
const hostCanRead = (policy, requesterPerms, ownerPerms) => !(policy?.requires || []).length || policy.requires.every(p => requesterPerms.includes(p) && ownerPerms.includes(p));

test('request channel mem-req: an extension without chats/chat_mutation cannot read it; the memory library (with both) still can', async () => {
    const f = fake({ lean: true });
    const { rpc, stop } = await boot(f);
    await seed(rpc);
    f.addMessages('chat-a', [{ role: 'user', content: '안녕' }, { role: 'assistant', content: '하루가 인사했다.' }]);
    assert.ok(data(await rpc('GET', 'world-archive/rooms/chat-a/preview')));
    const policy = f.rpcPool.policies.get('mem-req');
    assert.ok(policy, 'the request channel was published');
    assert.equal(hostCanRead(policy, [], ['chats', 'chat_mutation']), false, 'a bystander without permissions');
    assert.equal(hostCanRead(policy, ['chats'], ['chats', 'chat_mutation']), false, 'a bystander with one permission');
    assert.equal(hostCanRead(policy, ['chats', 'chat_mutation'], ['chats', 'chat_mutation']), true, 'the memory library keeps working');
    await stop();
});
