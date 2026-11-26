// Use the same host-owned per-user storage as the archive, with a separate adapter file.
export const SETTINGS_PATH = 'world-archive/lv-settings.json';

export async function readSettings(storage, userId) {
    const saved = await storage.exists(SETTINGS_PATH, userId) ? JSON.parse(await storage.read(SETTINGS_PATH, userId)) : {};
    return { floatingButton: saved?.floatingButton !== false, autoInsert: saved?.autoInsert !== false };
}

export function mountSettings(router, storage, autoInsert) {
    const queues = new Map();
    router.add('GET', 'ext/settings', ({ userId }) => readSettings(storage, userId));
    router.add('POST', 'ext/settings', async ({ userId, body }) => {
        const keys = ['floatingButton', 'autoInsert'].filter(k => Object.hasOwn(body, k));
        if (!keys.length || keys.some(k => typeof body[k] !== 'boolean')) {
            throw Object.assign(new Error('설정은 켜기 또는 끄기여야 합니다.'), { status: 400 });
        }
        const next = (queues.get(userId) || Promise.resolve()).then(async () => {
            const settings = await readSettings(storage, userId);
            for (const key of keys) settings[key] = body[key];
            await storage.write(SETTINGS_PATH, JSON.stringify(settings), userId);
            const autoInsertNote = keys.includes('autoInsert') ? await autoInsert?.check(userId, body.autoInsertContext) : undefined;
            return { settings, autoInsertNote };
        });
        queues.set(userId, next.catch(() => {}));
        return next;
    });
}
