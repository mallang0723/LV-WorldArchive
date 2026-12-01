// One instance of the pinned upstream library per user: its `fs` is the synchronous in-memory tree of that user's storage
// (vfs.js), its engine is Lumiverse (engine.js), its `app` is a Fastify look-alike that only records the original's routes and
// hooks (the original calls `attach(app)` itself, exactly as Marinara's server does), and its `process` / `globalThis` are the
// instance's own objects (see scripts/generate-lib.mjs).
import path from 'node:path';
import crypto from 'node:crypto';
import { createLib } from '../generated/lib.generated.js';
import { createVfs, ROOT } from './vfs.js';
import { createEngine } from './engine.js';
import { createRouter } from '../common/router.js';
import { renderIllustratorLooks } from './illustrator.js';
import { UPSTREAM_VERSION } from '../version.js';

/** A minimal Fastify look-alike: records routes and hooks. */
export function collectRoutes(register) {
    const routes = [], hooks = [];
    const injectors = { fn: null };
    const make = prefix => {
        const app = {
            register(fn, opts = {}) { return fn(make(prefix + (opts.prefix || ''))); },
            addHook(name, fn) { hooks.push({ name, fn }); },
            decorate() {},
            inject: (...a) => (injectors.fn ? injectors.fn(...a) : Promise.resolve({ statusCode: 404, body: '' })),
        };
        for (const method of ['get', 'post', 'put', 'patch', 'delete']) app[method] = (p, ...rest) => routes.push({ method: method.toUpperCase(), path: prefix + p, handler: rest.at(-1) });
        return app;
    };
    register(make(''));
    return { routes, hooks, injectors };
}

const replyShim = () => ({ statusCode: 200, payload: undefined, code(n) { this.statusCode = n; return this; }, status(n) { this.statusCode = n; return this; }, send(x) { this.payload = x; return x; }, header() { return this; }, type() { return this; } });

export function createUserInstance({ api, userId, log = () => {}, debounceMs, memory = null }) {
    const vfs = createVfs({ storage: api.userStorage, userId, log, ...(debounceMs != null ? { debounceMs } : {}) });
    const eng = createEngine({ api, userId, log });
    const hostProcess = { env: { WORLD_ARCHIVE_DATA_DIR: ROOT }, argv: ['lumiverse-extension'], cwd: () => '/', stderr: { write: s => log(String(s).trimEnd()) } };
    // What the original hangs on globalThis in Marinara: its version/patch report (the screen compares `version` with its own),
    // and the memory module's marker (the original asks the memory module for the story date only when it is there).
    const hostGlobal = { __marinaraWorldArchive: { version: UPSTREAM_VERSION, patches: { macro: 'ok', app: 'ok' } } };
    if (memory) hostGlobal.__marinaraMemory = { version: memory.version || 'lv' };
    const node = name => {
        if (name === 'node:fs' || name === 'fs') return vfs.fs;
        if (name === 'node:path' || name === 'path') return path;
        if (name === 'node:crypto' || name === 'crypto') return crypto;
        throw Error(`library asked for an unknown module: ${name}`);
    };
    const lib = createLib({ node, hostProcess, hostGlobal });
    const svc = lib.service;
    svc._test.useEngine(eng.api);
    const { routes, hooks, injectors } = collectRoutes(app => svc.attach(app));
    if (memory) injectors.fn = req => memory.inject(userId, req);
    const run = fn => vfs.run(fn);
    const hook = name => hooks.filter(h => h.name === name).map(h => h.fn);

    const router = createRouter();
    async function invoke(route, ctx) {
        let reply;
        const out = await run(() => {
            reply = replyShim();
            const req = { params: ctx.params || {}, body: ctx.body || {}, query: ctx.query || {}, method: route.method, raw: { url: '/api/' + ctx.path }, headers: {} };
            return route.handler(req, reply);
        });
        if (route.method !== 'GET') {
            const saved = await vfs.flush();
            if (saved.failed.length) throw Object.assign(new Error(`세계관 파일을 저장하지 못했습니다(${saved.failed.join(', ')}): ${saved.errors[0] || ''} 다시 시도해 주세요.`), { status: 500 });
        }
        if (reply.statusCode >= 400) throw Object.assign(new Error(String(out?.error || reply.payload?.error || '요청을 처리하지 못했습니다.')), { status: reply.statusCode });
        return out;
    }
    for (const r of routes) router.add(r.method, r.path.replace(/^\/api\//, ''), ctx => invoke(r, ctx));

    return {
        userId, svc, X: svc._test, vfs, eng, routes, router, run, hostGlobal,
        ready: () => vfs.init(),
        handle: frame => router.handle(frame, userId),
        flush: () => vfs.flush(),
        async renderIllustrator(chatId) {
            await vfs.init();
            return renderIllustratorLooks({ api, userId, svc, run }, chatId);
        },
        /** The original's `{{세계}}` for a room, after the same scene work its preHandler does before a reply. */
        async renderWorld(chatId, { userMessage = '', looks = false } = {}) {
            await vfs.init();
            for (const fn of hook('preHandler')) await fn({ method: 'POST', raw: { url: '/api/generate' }, body: { chatId, userMessage } });
            return run(() => (looks ? svc.renderLooks({ chatId }) : svc.render({ chatId })));
        },
        /** After a reply: the original's onResponse hook schedules the reading (and refreshes the scene). */
        async afterReply(chatId) {
            await vfs.init();
            await eng.refreshTail(chatId);
            for (const fn of hook('onResponse')) await run(() => fn({ method: 'POST', raw: { url: '/api/generate' }, body: { chatId } }, { statusCode: 200 }));
        },
        /** A branch (CHAT_FORKED) inherits the source room's world; a deleted chat drops its link: the original's onSend hook. */
        async branched(sourceId, forkedId) {
            await vfs.init();
            for (const fn of hook('onSend')) await run(() => new Promise(res => fn({ method: 'POST', raw: { url: `/api/chats/${sourceId}/branch` } }, { statusCode: 200 }, { id: forkedId }, res)));
        },
        async chatDeleted(chatId) {
            await vfs.init();
            for (const fn of hook('onSend')) await run(() => new Promise(res => fn({ method: 'DELETE', raw: { url: `/api/chats/${chatId}` } }, { statusCode: 200 }, '', res)));
        },
        onMessage: (type, payload) => eng.onMessage(type, payload),
        api: () => ({ roomEntities: c => svc.roomEntities(c), lookup: (c, n) => svc.lookup(c, n), suggest: (c, i, by) => svc.suggest(c, i, by), names: c => svc.names(c), roomRelations: c => svc.roomRelations(c), entity: (c, id) => svc.entity(c, id) }),
        dispose() { /* the original's reading timers (4 s) end by themselves */ },
    };
}
