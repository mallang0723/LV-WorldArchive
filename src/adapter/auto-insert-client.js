import { IDENTIFIER } from '../version.js';

// The worker has neither a current-user identity at boot nor an installed-extension list API.
// The logged-in frontend reads only the host's extension status endpoint; all preset I/O stays in Spindle.
export async function readAutoInsertContext(fetchHost = globalThis.fetch) {
    try {
        const response = await fetchHost('/api/v1/spindle', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
        if (!response.ok) return null;
        const { extensions } = await response.json();
        if (!Array.isArray(extensions)) return null;
        return {
            selfEnabled: extensions.some(e => (e.identifier || e.id) === IDENTIFIER && e.enabled === true),
            externalEnabled: extensions.some(e => (e.identifier || e.id) === 'memory_autoinject_lv' && e.enabled === true),
        };
    } catch { return null; }
}

export function startAutoInsertChecks({ ctx, link, getContext, setNote, interval = setInterval, cancel = clearInterval }) {
    let alive = true, pending = null;
    const check = (reason = 'explicit') => {
        if (!alive) return Promise.resolve();
        if (pending) return pending;
        pending = (async () => {
            try {
                const autoInsertContext = await getContext();
                if (!alive) return;
                const result = await link.call('POST', 'ext/auto-insert/check', { autoInsertContext, reason });
                if (alive) setNote(result.note);
            } catch { if (alive) setNote('자동 넣기 상태를 확인하지 못했어요. 다음 확인 때 다시 시도합니다.'); }
        })().finally(() => { pending = null; });
        return pending;
    };
    // This host emits no preset create/update events. Authenticated startup, drawer opens and a one-minute poll cover them.
    const ready = check();
    let off;
    try { off = ctx.state?.subscribe?.('ui.drawer', state => { if (state?.open) void check(); }); } catch { /* older host */ }
    const timer = interval(() => { void check('periodic'); }, 60_000);
    return { ready, check, dispose() { alive = false; cancel(timer); off?.(); } };
}
