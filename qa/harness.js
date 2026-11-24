// Browser QA stub of the Lumiverse frontend: the built dist/frontend.js against a stand-in ctx; its backend channel goes to the QA
// script's node process (qa/backend-env.mjs) through /__rpc and /__poll.
import { setup } from '../dist/frontend.js';

const USER = 'qa-user';
const listeners = new Set();
const toFrontend = m => { for (const fn of [...listeners]) fn(m); };
let activeChat = 'chat-a';
async function post(url, body) { return (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(); }
let polling = true;
(async function poll() { while (polling) { try { const { events } = await (await fetch('./__poll')).json(); for (const m of events || []) toFrontend(m); } catch { /* closing */ } await new Promise(r => setTimeout(r, 200)); } })();
const entries = { tab: null, action: null, click: null };
const ctx = {
    ui: {
        registerDrawerTab: o => (entries.tab = { opts: o, root: document.createElement('div'), destroy() {} }),
        registerInputBarAction: o => (entries.action = { opts: o, destroy() {}, onClick(f) { entries.click = f; return () => {}; } }),
    },
    getActiveChat: () => ({ chatId: activeChat, characterId: 'char-haru' }),
    state: { get: () => ({ chatId: activeChat }), subscribe() { return () => {}; } },
    onBackendMessage(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    sendToBackend(m) { post('./__rpc', { frame: JSON.parse(JSON.stringify(m)), user: USER }).then(({ replies }) => { for (const r of replies || []) toFrontend(r); }).catch(() => {}); },
};
let dispose = setup(ctx);
window.qa = { ctx, entries, switchChat: id => { activeChat = id; }, remount() { dispose?.(); dispose = setup(ctx); }, dispose() { dispose?.(); dispose = null; }, stop() { polling = false; }, ready: true };
