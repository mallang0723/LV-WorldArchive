// QA backend: the real backend entry (src/backend.js) on the in-memory fake Spindle host (tests/fake.js), seeded with a small world
// linked to chat-a. Runs in the QA script's node process; the harness page talks to it over /__rpc. No model, no network.
import { fake } from '../tests/fake.js';
import { start } from '../src/backend.js';

export async function createQaEnv() {
    const outbox = [];
    const f = fake({ lean: true, owner: 'qa-user', onSend: (m, user) => outbox.push({ m, user }) });
    f.addMessages('chat-a', [
        { role: 'user', name: '서아', content: '서아가 달빛 빵집에 들어섰다. "하루 씨, 오늘도 열었네요."' },
        { role: 'assistant', name: '하루', content: '하루가 앞치마를 털며 웃었다. "어서 와. 달빛호수 축제 준비로 바쁘지?"' },
    ]);
    const U = 'qa-user';
    await start({ ...f.api, log: { info() {} } }, { debounceMs: 0 });
    const call = async (m, p, b) => { const r = await f.rpc(m, p, b, U); if (!r.ok) throw Error(`QA seed ${m} ${p}: ${r.error}`); return r.data; };
    const w = await call('POST', 'world-archive/worlds', { name: '달빛호수 (QA)', description: '지어낸 예시 세계' });
    await call('PUT', 'world-archive/rooms/chat-a', { worldId: w.worldId });
    const mk = (type, name, extra = {}) => call('POST', `world-archive/worlds/${w.worldId}/entities`, { type, name, ...extra });
    await mk('person', '하루', { aliases: ['Haru'], fields: { appearance: '검은 머리, 갈색 눈의 빵집 사장', age: '29' }, description: '무뚝뚝하지만 다정하다' });
    await mk('person', '서아', { fields: { appearance: '밤색 단발' }, description: '단골 손님' });
    await mk('place', '달빛 빵집', { description: '호숫가의 30년 된 빵집' });
    await mk('group', '축제 준비위원회', { description: '가을 축제를 준비하는 모임' });
    await mk('rule', '호수 출입 금지', { description: '해가 진 뒤에는 호수에 들어가지 않는다' });
    outbox.length = 0;
    return {
        f, U,
        async handle(frame, user = U) {
            const before = f.sent.length;
            f.frontendHandler(frame, user, 'qa-session');
            const t0 = Date.now();
            while (Date.now() - t0 < 20000) {
                const hit = f.sent.slice(before).find(s => s.msg.requestId === frame.requestId);
                if (hit) return [hit.msg];
                await new Promise(r => setTimeout(r, 1));
            }
            return [];
        },
        drain() { return outbox.splice(0).map(x => x.m).filter(m => m.event); },
        command(id) { outbox.push({ m: { event: 'command', id } }); },
    };
}
