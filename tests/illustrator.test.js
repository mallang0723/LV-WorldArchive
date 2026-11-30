import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUserInstance } from '../src/adapter/instance.js';
import { fake } from './fake.js';

test('generated illustration module keeps appearance corrections and shell markers isolated per user', () => {
    const f = fake({ lean: true });
    const users = ['u1', 'u2'].map(userId => createUserInstance({ api: f.api, userId }));
    const context = { chatId: 'shared-id', mainResponse: 'Mira opens the door.', recentMessages: [], characters: [] };
    try {
        for (const [i, inst] of users.entries()) {
            inst.svc._test.useStore({
                roomWorldId: id => id === context.chatId ? 'world' : null,
                readEntities: () => ({ entities: [{
                    entityId: 'person', type: 'person', status: 'confirmed', name: 'Mira', aliases: [],
                    fields: { hair: i ? 'blonde' : 'black', eyes: i ? 'green' : 'blue' },
                }], relations: [] }),
            });
            assert.match(inst.svc.illustratorLooks(context, true), i ? /blonde hair/ : /black hair/);
        }
        const prompt = '@Mira, 1girl, red hair, red eyes';
        assert.match(users[0].svc.illustratorFix(context.chatId, prompt), /black hair/);
        assert.match(users[1].svc.illustratorFix(context.chatId, prompt), /blonde hair/);
        users[0].hostGlobal.__shellWorldLooks = {};
        assert.equal(users[0].svc.illustratorLooks(context, true), '');
        assert.equal(users[0].svc.illustratorFix(context.chatId, prompt), prompt);
        assert.match(users[1].svc.illustratorLooks(context, true), /blonde hair/);
        assert.equal(users[1].svc.illustratorLooks({ ...context, chatId: 'unlinked' }, true), '');
    } finally { for (const inst of users) inst.dispose(); }
});
