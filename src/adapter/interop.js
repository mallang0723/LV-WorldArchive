// Extension <-> extension channel (Lumiverse's rpcPool: read(endpoint) has no arguments and no user, so a request is a two-step
// handshake, the same one the memory library's reference.js uses): the requester publishes `<its id>.<channel>` = { v, nonce, userId,
// chatId, ... } (sync, policy { requires: [...REQUIRES] }: ids only) and then reads the other extension's endpoint; the handler reads that request
// channel of the *requesting extension*, checks it and answers with the nonce echoed. Requesters must serialise their calls.
//
// 1) world archive -> others  (`anon_world_lv.api`): the original's `__marinaraWorldArchive.api` (version 1, contract 2) and its
//    /api/world-archive HTTP, for the memory library. Request channel of the requester: `wa-req`
//      { v:1, nonce, userId, chatId?, op: 'roomEntities'|'lookup'|'suggest'|'names'|'roomRelations'|'entity'|'status'|'http', args?, http?: {method,path,body} }
//      answer { v:1, nonce, ok:true, data } | { v:1, nonce, ok:false, error, status? }
//    Only extensions on ALLOWED may ask. The endpoint requires the `chats` and `chat_mutation` permissions of both sides.
//    The requester asserts the user; when a chatId is given, this side verifies that the chat belongs to that user before touching
//    the user's instance (the host does not vouch for the user).
// 2) others -> world archive (the reverse of the original's `app.inject('/api/memory-module/chats/:id')`): the memory library's
//    endpoint `anon_memory_lv.world-room`, request channel `anon_world_lv.mem-req` = { v:1, nonce, userId, chatId }; answer
//    { v:1, nonce, userId, chatId, enabled, storyDate, memoryLanguage }. The memory library does not offer it yet: the read fails and
//    the original's own fallback (no memory module) applies.
import { IDENTIFIER } from '../version.js';
import { normalizePath } from '../common/router.js';

export const API_ENDPOINT = 'api';
export const REQUEST_CHANNEL = 'wa-req';
export const MEMORY_REQUEST_CHANNEL = 'mem-req';
export const MEMORY_ID = 'anon_memory_lv';
export const MEMORY_ENDPOINT = 'world-room';
export const ALLOWED = [MEMORY_ID];
export const REQUIRES = ['chats', 'chat_mutation'];
const OPS = new Set(['roomEntities', 'lookup', 'suggest', 'names', 'roomRelations', 'entity', 'status', 'http']);
/** The chat id of a `rooms/:id` path of the original's HTTP surface (null when the path names no room). The path is read the way the
 *  router reads it (normalizePath, empty parts dropped, each part decoded), so `rooms//id`, `rooms/id/` and `rooms/%69d` name the same room
 *  here and there. A part that cannot be decoded names no chat: refused. */
export function roomIdOf(path) {
    const segs = normalizePath(path).path.split('/').filter(Boolean);
    const dec = s => { try { return decodeURIComponent(s); } catch { throw Object.assign(new Error('채팅을 찾지 못했습니다.'), { status: 404 }); } };
    const i = segs.findIndex(s => dec(s) === 'rooms');
    return i < 0 || i + 1 >= segs.length ? null : dec(segs[i + 1]);
}
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);

export function createApiEndpoint({ api, forUser, rawChat, log = () => {}, allowed = ALLOWED }) {
    const pool = api?.rpcPool;
    let registered = false;
    async function answer(ctx) {
        const requester = ctx?.requesterExtensionId;
        if (typeof requester !== 'string' || !allowed.includes(requester)) throw new Error('not allowed');
        const req = await pool.read(`${requester}.${REQUEST_CHANNEL}`);
        if (!isObject(req) || req.v !== 1 || typeof req.userId !== 'string' || !req.userId || typeof req.nonce !== 'string' || !OPS.has(req.op)) throw new Error('bad request');
        const base = { v: 1, nonce: req.nonce };
        try {
            if (req.chatId != null) { if (typeof req.chatId !== 'string' || !req.chatId) throw Object.assign(new Error('bad chatId'), { status: 400 }); await rawChat(req.userId, req.chatId); }
            if (req.op === 'http') { const room = roomIdOf(req.http?.path); if (room != null) await rawChat(req.userId, room); }
            const inst = forUser(req.userId);
            await inst.ready();
            if (req.op === 'http') {
                const h = req.http || {};
                const m = String(h.method || 'GET').toUpperCase();
                if (!/^\/?(api\/)?world-archive(\/|$|\?)/.test(String(h.path || ''))) throw Object.assign(new Error('only /api/world-archive'), { status: 400 });
                return { ...base, ok: true, data: await inst.handle({ method: m, path: h.path, body: h.body }) };
            }
            if (req.op === 'status') return { ...base, ok: true, data: await inst.handle({ method: 'GET', path: 'world-archive/status' }) };
            const a = Array.isArray(req.args) ? req.args : [];
            const api1 = inst.api();
            if (!req.chatId) throw Object.assign(new Error('chatId required'), { status: 400 });
            const data = await inst.run(() => req.op === 'lookup' ? api1.lookup(req.chatId, a[0]) : req.op === 'suggest' ? api1.suggest(req.chatId, a[0], a[1]) : req.op === 'entity' ? api1.entity(req.chatId, a[0]) : api1[req.op](req.chatId));
            if (req.op === 'suggest') await inst.flush();
            return { ...base, ok: true, data };
        } catch (e) { return { ...base, ok: false, error: String(e?.message || e), ...(e?.status ? { status: e.status } : {}) }; }
    }
    function publish() {
        if (registered || !pool?.handle) return registered;
        try { pool.handle(API_ENDPOINT, async ctx => { try { return await answer(ctx); } catch (e) { log(`${API_ENDPOINT} endpoint: ${e?.message || e}`); throw e; } }, { requires: [...REQUIRES] }); registered = true; } catch (e) { log(`${API_ENDPOINT} endpoint: ${e?.message || e}`); }
        return registered;
    }
    function dispose() { try { if (registered) pool?.unregister?.(API_ENDPOINT); } catch { /* shutting down */ } registered = false; }
    return { publish, dispose, answer };
}

/** The reverse direction: what the original asks the memory module through app.inject, over the rpcPool. */
export function createMemoryLink({ api, log = () => {}, uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}` }) {
    const pool = api?.rpcPool;
    let tail = Promise.resolve();
    async function ask(userId, chatId) {
        const nonce = uid();
        pool.sync(MEMORY_REQUEST_CHANNEL, { v: 1, nonce, userId, chatId }, { requires: [...REQUIRES] });
        const r = await pool.read(`${MEMORY_ID}.${MEMORY_ENDPOINT}`);
        if (!isObject(r) || r.v !== 1 || r.nonce !== nonce || r.userId !== userId || r.chatId !== chatId) throw new Error('mismatched answer');
        return r;
    }
    return {
        version: 'lv',
        /** app.inject stand-in: only GET /api/memory-module/chats/:id; anything else (or any failure) is a 404 = "not there". */
        async inject(userId, req) {
            const m = /^\/api\/memory-module\/chats\/([A-Za-z0-9_-]{1,128})$/.exec(String(req?.url || ''));
            if (!pool?.read || !pool?.sync || !m || String(req?.method || 'GET').toUpperCase() !== 'GET') return { statusCode: 404, body: '' };
            const run = tail.then(async () => {
                try { const r = await ask(userId, m[1]); return { statusCode: 200, body: JSON.stringify({ enabled: r.enabled === true, storyDate: r.storyDate ?? null, memoryLanguage: r.memoryLanguage ?? null }) }; } catch { return { statusCode: 404, body: '' }; }
            });
            tail = run.catch(() => {});
            return run;
        },
    };
}
export { IDENTIFIER };
