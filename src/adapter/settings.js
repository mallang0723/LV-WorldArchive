// Use the same host-owned per-user storage as the archive, with a separate adapter file.
export const SETTINGS_PATH = 'world-archive/lv-settings.json';

export function mountSettings(router, storage) {
    const read = async userId => {
        if (!await storage.exists(SETTINGS_PATH, userId)) return { floatingButton: true };
        const saved = JSON.parse(await storage.read(SETTINGS_PATH, userId));
        return { floatingButton: saved?.floatingButton !== false };
    };
    router.add('GET', 'ext/settings', ({ userId }) => read(userId));
    router.add('POST', 'ext/settings', async ({ userId, body }) => {
        if (typeof body?.floatingButton !== 'boolean') {
            throw Object.assign(new Error('버튼 표시 설정은 켜기 또는 끄기여야 합니다.'), { status: 400 });
        }
        const settings = { floatingButton: body.floatingButton };
        await storage.write(SETTINGS_PATH, JSON.stringify(settings), userId);
        return { settings };
    });
}
