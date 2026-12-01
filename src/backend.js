// 세계관 설정집 (Lumiverse) — backend entry. The Spindle worker exposes the API as global `spindle`.
// Wires: per-user instances of the pinned upstream library (adapter/instance.js), the router for the screen's requests, the
// {{world}} / {{world_looks}} macros and an interceptor that fills the original's spelling {{세계}} / {{세계외형}}, the events the
// original hung on Marinara's server (a reply ended, a chat branched, a chat deleted), the Ctrl+K command, and the rpcPool endpoints
// for the memory library.
import { createRouter } from './common/router.js';
import { createUserInstance } from './adapter/instance.js';
import { mountSettings } from './adapter/settings.js';
import { createAutoInsert } from './adapter/auto-insert.js';
import { createApiEndpoint, createMemoryLink, roomIdOf } from './adapter/interop.js';
import { wrapHostError } from './adapter/engine.js';
import { VERSION, IDENTIFIER } from './version.js';

export const MACROS = [
    { name: 'world', description: '세계관 설정집이 정리한 설정(이 채팅에 연결한 세계관). 프리셋에 {{world}}를 넣으세요.', looks: false },
    { name: 'world_looks', description: '장면에 나온 인물의 외형만(삽화용). 삽화 프롬프트에 {{world_looks}}를 넣으세요.', looks: true },
];
/** The original's own spellings: Lumiverse's macro lexer only knows [a-zA-Z0-9_-] names, so these stay text and the interceptor fills them. */
// Observed on Lumiverse 1.x (dry run, no model): its macro parser turns the nameless `{{세계}}` into `{{::세계}}` (the text of a chat message at least),
// so both forms are filled, the longer name first.
export const KOREAN = [['{{::세계외형}}', true], ['{{세계외형}}', true], ['{{::세계}}', false], ['{{세계}}', false]];
export const COMMANDS = [{ id: 'open-world', label: '세계관 설정집 열기', description: '세계관·설정을 보고 고칩니다', keywords: ['세계관', '설정집', 'world', 'archive'], scope: 'global' }];

/** A macro result is expanded again by the host: braces in the text must not look like macros. */
export function sanitize(text, max = 120000) {
    let out = String(text || '').replace(/\{\{/g, '{​{').replace(/\}\}/g, '}​}');
    if (out.length > max) { const cut = out.lastIndexOf('\n', max); out = out.slice(0, cut > 0 ? cut : max); }
    return out.trim();
}
const textOf = m => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map(p => p?.text || '').join('') : '');

export function start(api, options = {}) {
    const log = m => { try { api.log?.info?.(String(m)); } catch { /* optional */ } };
    const users = new Map();
    const memory = createMemoryLink({ api, log });
    const timers = new Set();
    function forUser(userId) {
        if (typeof userId !== 'string' || !userId) throw Object.assign(new Error('userId required'), { status: 401 });
        let inst = users.get(userId);
        if (!inst) { inst = createUserInstance({ api, userId, log, debounceMs: options.debounceMs, memory }); users.set(userId, inst); }
        return inst;
    }
    async function rawChat(userId, chatId) {
        let c;
        try { c = await api.chats.get(chatId, userId); } catch (e) { throw wrapHostError(e); }
        if (!c) throw Object.assign(new Error('채팅을 찾지 못했습니다.'), { status: 404 });
        return c;
    }

    const router = createRouter();
    const autoInsert = createAutoInsert({ api, macroReady: () => macrosOn });
    mountSettings(router, api.userStorage, autoInsert);
    router.add('POST', 'ext/auto-insert/check', async ({ userId, body }) => ({
        note: await autoInsert.check(userId, body.autoInsertContext, body.reason),
    }));
    // The screen's own requests: /api/world-archive/* go to the user's instance (the original's routes), /api/chats/:id is the one
    // Marinara route the screen reads (the room's name).
    router.fallback('world-archive/', async ({ userId, method, path, query, body }) => {
        // Every /rooms/:id path names a chat: the user must own it (the original trusts the id; on Lumiverse a room is a host chat).
        const room = roomIdOf(path);
        if (room != null) await rawChat(userId, room);
        const inst = forUser(userId);
        await inst.ready();
        return inst.handle({ method, path: Object.keys(query || {}).length ? `${path}?${new URLSearchParams(query)}` : path, body: body ?? {} });
    });
    router.add('GET', 'chats/:id', async ({ userId, params }) => { const c = await rawChat(userId, params.id); return { id: c.id, name: c.name || '' }; });
    router.add('GET', 'ext/info', async ({ userId }) => ({ version: VERSION, permissions: Object.fromEntries(['generation', 'chats', 'chat_mutation', 'characters', 'interceptor', 'presets'].map(p => [p, api.permissions?.has ? api.permissions.has(p) : true])), userId: !!userId }));
    const disposers = [router.attach(api)];
    const endpoint = createApiEndpoint({ api, forUser, rawChat, log });
    endpoint.publish();
    disposers.push(() => endpoint.dispose());

    /** The user whose instance has this room linked to a world and who owns the chat (a macro context comes without a user id on this host:
     *  a link alone proves nothing, so the host's own ownership check decides; the first match wins). */
    async function ownerOf(chatId) {
        for (const inst of users.values()) {
            try { if (inst.svc.roomEntities(chatId)?.worldId) { await rawChat(inst.userId, chatId); return inst; } } catch { /* instance not ready, or the chat is not this user's */ }
        }
        return null;
    }
    async function renderFor(userId, chatId, opts) {
        const inst = userId ? forUser(userId) : await ownerOf(chatId);
        // No user on the macro context (older host) and no loaded instance knows the room: leave the original's own spelling,
        // the interceptor (which always has the user) fills it.
        if (!inst) return opts?.looks ? '{{세계외형}}' : '{{세계}}';
        return sanitize(await inst.renderWorld(chatId, opts));
    }
    async function renderLooksFor(ctx, chatId) {
        // Lumiverse 1.3.0 serializes the owner in env.extra.userId, including image preset calls.
        const userId = ctx?.userId || ctx?.env?.extra?.userId;
        const inst = userId ? forUser(userId) : await ownerOf(chatId);
        return inst ? sanitize(await inst.renderIllustrator(chatId)) : '';
    }

    let offInterceptor = null, offEnded = null, offPerm = null, offCommands = null, macrosOn = false;
    const handler = async (messages, ctx) => {
        try {
            const chatId = ctx?.chatId, userId = ctx?.userId;
            if (typeof chatId !== 'string' || !chatId || typeof userId !== 'string' || !userId) return messages;
            if (!messages.some(m => KOREAN.some(([k]) => textOf(m).includes(k)))) return messages;
            const last = [...messages].reverse().find(m => m.role === 'user');
            const userMessage = ctx.generationType === 'normal' ? textOf(last) : '';
            const cache = new Map();
            const get = async looks => { if (!cache.has(looks)) cache.set(looks, await renderFor(userId, chatId, { userMessage, looks })); return cache.get(looks); };
            const out = [];
            for (const m of messages) {
                let t = textOf(m);
                if (!KOREAN.some(([k]) => t.includes(k))) { out.push(m); continue; }
                for (const [k, looks] of KOREAN) if (t.includes(k)) { const v = await get(looks); t = t.split(k).join(v); }
                out.push({ ...m, content: t });
            }
            return { messages: out, breakdown: [] };
        } catch (error) { log(`interceptor failed, prompt left as it was: ${error?.message || error}`); return messages; }
    };
    function wire() {
        if (!offInterceptor && (!api.permissions?.has || api.permissions.has('interceptor'))) {
            try { offInterceptor = api.registerInterceptor(handler, 90); } catch (e) { log(`registerInterceptor: ${e?.message || e}`); }
        }
        if (!macrosOn) {
            try {
                for (const def of MACROS) api.registerMacro({
                    name: def.name, category: `extension:${IDENTIFIER}`, description: def.description, returnType: 'string', volatile: true, args: [],
                    // Async pull handler (5 s host timeout). Only world_looks uses the latest reply instead of scene preparation.
                    handler: async ctx => { try { const id = ctx?.chatId || ctx?.env?.chat?.id; return id ? await (def.looks ? renderLooksFor(ctx, id) : renderFor(ctx?.userId, id, { looks: false })) : ''; } catch (e) { log(`{{${def.name}}}: ${e?.message || e}`); return ''; } },
                });
                macrosOn = true;
            } catch (e) { log(`registerMacro: ${e?.message || e}`); }
        }
        if (!offEnded && (!api.permissions?.has || api.permissions.has('generation'))) {
            offEnded = api.on('GENERATION_ENDED', (payload, userId) => {
                try {
                    if (!payload || typeof payload.chatId !== 'string' || !userId || payload.error) return;
                    if (payload.generationType === 'impersonate' || payload.generationType === 'quiet') return;
                    const inst = forUser(userId);
                    inst.afterReply(payload.chatId).catch(e => log(`reply hook: ${e?.message || e}`));
                } catch (e) { log(`GENERATION_ENDED: ${e?.message || e}`); }
            });
        }
    }
    const offs = [];
    const on = (event, fn) => { try { const off = api.on(event, fn); if (typeof off === 'function') offs.push(off); } catch (e) { log(`${event}: ${e?.message || e}`); } };
    on('CHAT_FORKED', async (payload, userId) => { try { if (payload?.sourceChatId && payload?.forkedChatId && userId) await forUser(userId).branched(payload.sourceChatId, payload.forkedChatId); } catch (e) { log(`CHAT_FORKED: ${e?.message || e}`); } });
    on('CHAT_DELETED', async (payload, userId) => { try { const id = payload?.id; if (typeof id === 'string' && userId) { const inst = forUser(userId); await inst.chatDeleted(id); inst.eng.dropChat(id); } } catch (e) { log(`CHAT_DELETED: ${e?.message || e}`); } });
    for (const type of ['MESSAGE_SENT', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED', 'SWIPE_EDITED']) on(type, (payload, userId) => { try { if (userId && users.has(userId)) users.get(userId).onMessage(type, payload); } catch (e) { log(`${type}: ${e?.message || e}`); } });
    wire();
    try { offPerm = api.permissions?.onChanged?.(() => wire()); } catch { /* optional */ }
    try {
        api.commands.register(COMMANDS);
        offCommands = api.commands.onInvoked(id => { try { api.sendToFrontend({ event: 'command', id }); } catch (e) { log(`command ${id}: ${e?.message || e}`); } });
    } catch (e) { log(`commands: ${e?.message || e}`); }

    return async () => {
        await autoInsert.dispose();
        for (const d of [offInterceptor, offEnded, offPerm, offCommands, ...offs, ...disposers]) { try { d?.(); } catch { /* ignore */ } }
        for (const def of MACROS) { try { api.unregisterMacro?.(def.name); } catch { /* ignore */ } }
        for (const t of timers) clearTimeout(t);
        for (const inst of users.values()) { try { await inst.flush(); } catch { /* reported by flush callers */ } inst.dispose(); }
    };
}

if (typeof spindle !== 'undefined') start(spindle);
