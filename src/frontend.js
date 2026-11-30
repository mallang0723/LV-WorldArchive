// 세계관 설정집 (Lumiverse) — frontend entry: the original screen with display-only patches (see scripts/generate-screen.mjs), started with a
// `fetch` that speaks to the backend over the extension channel and a `localStorage` that answers the open chat from Lumiverse.
import { createLink, createFetch } from './adapter/link.js';
import { addEntries } from './adapter/entries.js';
import { setLauncherVisible } from './adapter/launcher.js';
import { createSettingsCard } from './adapter/settings-card.js';
import { readAutoInsertContext, startAutoInsertChecks } from './adapter/auto-insert-client.js';
import { runScreen } from './generated/screen.generated.js';

export const ACTIVE_CHAT_KEY = 'marinara-active-chat-id';   // where the original reads "the chat the person is looking at"
export const ROOT_ID = 'marinara-world-archive-root';       // the original's own host element (its launcher button lives in its shadow root)

export function setup(ctx, opts = {}) {
    const doc = opts.document || globalThis.document;
    const win = opts.window || globalThis.window;
    const link = createLink(ctx, opts.link);
    /** The chat the person is looking at. Subscriptions give no first value: read it when asked. */
    const getChatId = () => {
        try { const c = ctx.getActiveChat?.(); if (c && typeof c.chatId === 'string') return c.chatId; } catch { /* older host */ }
        try { return ctx.state?.get?.('chat.active')?.chatId || ''; } catch { return ''; }
    };
    const real = (() => { try { return win.localStorage; } catch { return null; } })();
    const storage = {
        getItem: k => (k === ACTIVE_CHAT_KEY ? getChatId() || null : (() => { try { return real ? real.getItem(k) : null; } catch { return null; } })()),
        setItem: (k, v) => { if (k !== ACTIVE_CHAT_KEY) { try { real?.setItem(k, v); } catch { /* unavailable */ } } },
        removeItem: k => { if (k !== ACTIVE_CHAT_KEY) { try { real?.removeItem(k); } catch { /* unavailable */ } } },
    };
    runScreen(createFetch(link), storage);
    // Ctrl+K "세계관 설정집 열기": the original's launcher button, pressed.
    const launcher = () => doc.getElementById(ROOT_ID)?.shadowRoot?.querySelector('#launch');
    const open = () => { try { launcher()?.click(); } catch { /* not mounted */ } };
    // Our own entries (input bar menu · drawer tab): the same button, pressed; only when the window is closed.
    const isOpen = () => { try { return launcher()?.getAttribute('aria-expanded') === 'true'; } catch { return false; } };
    const getContext = () => readAutoInsertContext(win.fetch.bind(win));
    const settings = createSettingsCard({ link, doc, getAutoInsertContext: getContext, setFloatingButtonVisible: visible => setLauncherVisible(launcher(), visible) });
    const autoChecks = startAutoInsertChecks({ ctx, link, getContext, setNote: settings.setAutoInsertNote });
    const offEntries = addEntries({ ctx, open, isOpen, doc, settingsCard: settings.card });
    const off = link.onEvent(msg => { if (msg?.event === 'command' && msg.id === 'open-world') open(); });
    return () => {
        autoChecks.dispose();
        settings.dispose();
        try { off(); } catch { /* ignore */ }
        try { offEntries(); } catch { /* ignore */ }
        try { doc.getElementById(ROOT_ID)?.remove(); } catch { /* ignore */ }
        link.dispose();
    };
}
