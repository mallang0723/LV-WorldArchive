// Independent port feature. Preset access is always scoped to the authenticated channel user.
import { newId } from './uuid.js';
import { readSettings } from './settings.js';

export const INSERTED_PATH = 'world-archive/lv-inserted-blocks.json';
export const AUTO_NOTES = {
    external: '자동 주입 확장이 켜져 있어 그쪽이 넣습니다. 이 기능을 쓰려면 그 확장을 끄세요',
    permission: '프리셋 권한이 없어 자동으로 넣거나 지울 수 없어요. 확장 권한에서 presets를 허용해 주세요.',
    unavailable: '확장 상태를 확인하지 못해 자동 넣기를 보류했어요.',
    failed: '일부 프리셋을 처리하지 못했어요. 다음 확인 때 다시 시도합니다.',
};

// LoomBuilder.inferGroupAtIndex: explicit null is root; legacy blocks without
// group inherit the preceding category (as in the built-in Default preset).
function groupAtIndex(blocks, index) {
    const neighbor = blocks[index];
    if (!neighbor || neighbor.marker === 'category') return null;
    if (neighbor.group !== undefined) return neighbor.group;
    for (let i = index - 1; i >= 0; i--) {
        if (blocks[i].marker === 'category') return blocks[i].id;
    }
    return null;
}

function outsideRadioGroup(blocks, index, group, aboveAnchor) {
    const start = blocks.findIndex(b => b.id === group && b.marker === 'category' && b.categoryMode === 'radio');
    if (start === -1) return { index, group };
    let first = start, end = start + 1, category = null;
    blocks.forEach((b, i) => {
        if (b.marker === 'category') category = b.id;
        else if ((b.group === undefined ? category : b.group) === group) {
            first = Math.min(first, i);
            end = Math.max(end, i + 1);
        }
    });
    // Preserve "above anchor"; otherwise choose the closest group boundary.
    // Loom normalizes explicit null as root. Never add a second radio choice
    // or normalize existing blocks here: that could disable Chat History.
    return { index: aboveAnchor || index - first <= end - index ? first : end, group: null };
}

export function planBlocks(blocks, ownedIds, enabled, makeId = newId) {
    const owned = new Set(ownedIds);
    if (!enabled) {
        const next = blocks.filter(b => !(owned.has(b.id) && b.content === '{{world}}'));
        return next.length === blocks.length ? null : { blocks: next };
    }
    // Respect blocks the user disabled or edited, including disabled categories.
    // Only the broader "macro elsewhere" check below depends on activation.
    if (blocks.some(b => owned.has(b.id) || b.content === '{{world}}')) return null;
    const categories = new Map(blocks.filter(b => b.marker === 'category').map(b => [b.id, b]));
    let category = null;
    const active = [];
    blocks.forEach((b, index) => {
        if (b.marker === 'category') category = b;
        const parent = b.marker === 'category' ? null : (b.group === undefined ? category : categories.get(b.group));
        if (b.enabled !== false && parent?.enabled !== false) active.push({ block: b, index });
    });
    if (active.some(({ block: b }) => /\{\{(?:world|세계)\}\}/.test(b.content || ''))) return null;
    const target = active.find(({ block: b }) => b.name === '📚 Memory' && b.content?.includes('{{memory_ledger}}'))
        || active.find(({ block: b }) => b.marker === 'chat_history');
    let index = 0;
    if (target) index = target.index;
    else {
        for (const entry of active) {
            if (entry.block.marker === 'category') continue;
            if (entry.block.role !== 'system') break;
            index = entry.index + 1;
        }
    }
    const placement = outsideRadioGroup(blocks, index, groupAtIndex(blocks, Math.min(index, blocks.length - 1)), !!target);
    index = placement.index;
    const block = {
        id: makeId(), name: '🌍 World', content: '{{world}}', role: 'system', enabled: true,
        position: 'pre_history', depth: 0, marker: null, isLocked: false,
        color: null, injectionTrigger: [], group: placement.group,
    };
    return { blocks: [...blocks.slice(0, index), block, ...blocks.slice(index)], inserted: block.id };
}

export function createAutoInsert({ api, macroReady, now = Date.now }) {
    const queues = new Map(), periodic = new Map();
    let alive = true;
    async function run(userId, context, reason) {
        if (!alive) return '';
        if (context?.externalEnabled === true) return AUTO_NOTES.external;
        if (api.permissions?.has?.('presets') !== true) return AUTO_NOTES.permission;
        if (context?.externalEnabled !== false || context?.selfEnabled !== true || !macroReady()) return AUTO_NOTES.unavailable;
        if (reason === 'periodic' && now() - (periodic.get(userId) ?? -Infinity) < 60_000) return '';
        periodic.set(userId, now());
        const enabled = (await readSettings(api.userStorage, userId)).autoInsert;
        const storage = api.userStorage;
        const records = await storage.exists(INSERTED_PATH, userId)
            ? JSON.parse(await storage.read(INSERTED_PATH, userId)) : {};
        // Finish pagination before writes: updates change the host's list sort order.
        const presets = new Map();
        for (let offset = 0; alive;) {
            const page = await api.presets.list({ userId, limit: 200, offset });
            for (const p of page.data) if (p.provider === 'loom' || p.engine === 'loom') presets.set(p.id, p);
            offset += page.data.length;
            if (!page.data.length || offset >= page.total) break;
        }
        let failed = false, journalChanged = false;
        const changes = [];
        for (const [id, snapshot] of presets) {
            if (!alive || !macroReady() || !api.permissions.has('presets')) break;
            try {
                const owned = Object.hasOwn(records, id) && Array.isArray(records[id]) ? records[id] : [];
                // List already contains blocks: unchanged presets need no extra reads or writes on the minute poll.
                if (!Array.isArray(snapshot.prompt_order) || !planBlocks(snapshot.prompt_order, owned, enabled, () => 'candidate')) continue;
                // One revision-checked patch per preset, preserving every other field.
                const preset = await api.presets.get(id, userId);
                if (!preset || !Array.isArray(preset.prompt_order) || !Number.isInteger(preset.cache_revision)) continue;
                const plan = planBlocks(preset.prompt_order, owned, enabled);
                if (!plan) continue;
                if (plan.inserted) {
                    // Discard absent stale IDs from previous failed attempts; retain every existing owned block.
                    const retained = owned.filter(blockId => preset.prompt_order.some(b => b.id === blockId));
                    Object.defineProperty(records, id, { value: [...retained, plan.inserted], enumerable: true, writable: true, configurable: true });
                    journalChanged = true;
                }
                changes.push({ id, plan, revision: preset.cache_revision });
            } catch { failed = true; }
        }
        // Batch the write-ahead journal before any preset commits, so interrupted writes remain removable.
        if (journalChanged) await storage.write(INSERTED_PATH, JSON.stringify(records), userId);
        let cleaned = false;
        for (const { id, plan, revision } of changes) {
            if (!alive || !macroReady() || !api.permissions.has('presets')) break;
            try {
                await api.presets.update(id, { prompt_order: plan.blocks, expected_cache_revision: revision }, userId);
                if (!enabled) {
                    delete records[id];
                    cleaned = true;
                }
            } catch { failed = true; }
        }
        if (cleaned) await storage.write(INSERTED_PATH, JSON.stringify(records), userId);
        return failed ? AUTO_NOTES.failed : '';
    }
    return {
        check(userId, context, reason = 'explicit') {
            if (typeof userId !== 'string' || !userId) return Promise.resolve(AUTO_NOTES.unavailable);
            const previous = queues.get(userId) || Promise.resolve();
            const next = previous.then(() => run(userId, context, reason)).catch(() => AUTO_NOTES.failed);
            queues.set(userId, next);
            void next.then(() => { if (queues.get(userId) === next) queues.delete(userId); });
            return next;
        },
        async dispose() { alive = false; await Promise.all(queues.values()); },
    };
}
