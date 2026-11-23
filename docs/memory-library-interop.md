# 기억 서재(Lumiverse판)와 이어 붙이는 방법

기억 서재 쪽 저장소(`~/dev/lv-memory-library`, 식별자 `anon_memory_lv`)는 **이 작업에서 건드리지 않았습니다.** 아래는 이 확장(`anon_world_lv`) 쪽에 이미 들어 있는 부분과, 기억 서재 쪽에 필요한 변경을 적은 설계입니다.

## 왜 이런 모양인가

- 원작의 기억 서재는 같은 서버 프로세스 안에서 `globalThis.__marinaraWorldArchive.api`(동기 함수 7개)를 부르고, 화면은 `/api/world-archive/*`를 직접 부릅니다. Lumiverse에서는 확장마다 **백엔드 워커가 따로**라 `globalThis`를 나눌 수 없습니다.
- 확장끼리 값을 주고받는 길은 `rpcPool`뿐이고, `read(endpoint)`에는 **인자도 사용자도 없습니다.** 그래서 기억 서재 이식판의 `reference.js`와 같은 두 단계 악수를 씁니다: 요청하는 쪽이 `<자기 id>.<통로>`에 요청을 게시하고(`sync`, 정책 `requires: ['chats', 'chat_mutation']`: 끝점과 같은 권한을 가진 확장만 읽음), 상대 끝점을 읽으면 상대가 그 통로를 읽어 답합니다. 요청에는 `nonce`를 담아 답이 그대로 돌아오는지 확인합니다. 요청하는 쪽은 호출을 **한 줄로 세워서** 해야 합니다(통로 값이 하나뿐).
- 세계관 칸의 화면(`world-panel.orig.js`)은 기억 서재 **자기 사본**을 쓰고, 서버 통신만 이 확장으로 이어 줍니다(화면을 두 번 만들지 않음).

## 이 확장이 이미 내주는 것 (`src/adapter/interop.js`)

끝점 `anon_world_lv.api` — 기억 서재만 허용(`ALLOWED`), 양쪽 모두 `chats` · `chat_mutation` 권한 필요, 요청한 `userId`의 채팅이 맞는지 `chats.get(chatId, userId)`로 확인.

요청 통로 `anon_memory_lv.wa-req`:
```
{ v: 1, nonce, userId, chatId?, op, args?, http?: { method, path, body } }
op: roomEntities | lookup(args:[name]) | suggest(args:[items, by]) | names | roomRelations | entity(args:[entityId]) | status | http
```
답: `{ v: 1, nonce, ok: true, data }` 또는 `{ v: 1, nonce, ok: false, error, status? }`. `data`는 원작 `docs/연동-계약.md`의 같은 이름 함수 · HTTP와 **같은 모양**(계약 `version: 1`, `contract: 2`). `http` op은 `/api/world-archive/…` 길만 받습니다(`GET status` 포함).

## 기억 서재 쪽에 필요한 변경 (이 저장소에서는 하지 않음)

1. **서버 쪽 동기 API 거울** — 기억 서재 서비스(`service.cjs`의 `worldLinked` · `worldRelations` · `worldArchivePeople` · `worldSpecies`)는 `globalThis.__marinaraWorldArchive?.api`를 **동기로** 읽습니다(원본 바이트 그대로 두려면 이 모양을 지켜야 함). 사용자별 인스턴스 안에 거울 객체를 만들고 비동기로 채우는 방식을 권합니다.
   ```js
   // 기억 서재 백엔드(한 사용자 인스턴스): 방별 캐시를 rpcPool로 채우고, 동기 api는 캐시만 읽음
   const cache = new Map();   // chatId -> { at, entities, relations, names }
   async function refreshWorld(userId, chatId) {           // 방을 열 때 · 정리 시작 전 · 60초 지나서
     const ask = op => waCall({ v: 1, nonce: uid(), userId, chatId, op });   // pool.sync('wa-req', req, { requires: ['chats', 'chat_mutation'] }); pool.read('anon_world_lv.api'); nonce 확인
     const e = await ask('roomEntities'); if (!e.ok) return cache.delete(chatId);
     const [r, n] = e.data.worldId ? [await ask('roomRelations'), await ask('names')] : [null, null];
     cache.set(chatId, { at: Date.now(), entities: e.data, relations: r?.data ?? { worldId: null, relations: [] }, names: n?.data ?? { names: [] } });
   }
   globalThis.__marinaraWorldArchive = { api: { version: 1, contract: 2, features: [...],
     roomEntities: id => cache.get(id)?.entities ?? { worldId: null, entities: [] },
     roomRelations: id => cache.get(id)?.relations ?? { worldId: null, relations: [] },
     names: id => cache.get(id)?.names ?? { names: [] },
     lookup: (id, name) => /* 캐시된 entities에서 원작과 같은 squash 비교 */,
     entity: (id, entityId) => /* 캐시된 entities에서 찾기 */,
     suggest: () => ({ written: false, reason: 'automatic updates off', changes: [] }) /* v1 기억 서재는 suggest를 쓰지 않음(연동 계약) */ } };
   ```
   설정집이 없으면(`api` 끝점 읽기 실패) `globalThis.__marinaraWorldArchive`를 만들지 않으면 되고, 그러면 기억 서재는 **원작이 설정집 없는 Marinara에서 하는 그대로** 동작합니다(지금 상태).
2. **화면 쪽 길** — 세계관 칸의 `LV.fetch('/api/world-archive/…')`(이미 기억 서재 백엔드로 가는 프레임)를 받는 `router.fallback('world-archive/', …)`를 기억 서재 백엔드에 더하고, `{ op: 'http', http: { method, path, body } }`로 이 확장에 넘깁니다. 끝점을 읽지 못하면 404를 돌려주면 칸이 지금처럼 숨습니다. (`GET /api/world-archive/status`의 `contract`가 2여야 칸이 켜집니다. 이 확장은 2를 돌려줍니다.)
3. **거꾸로 가는 길(원작의 `app.inject('/api/memory-module/chats/:id')`)** — 설정집이 이야기 날짜와 기억 언어를 기억 서재에서 받습니다. 기억 서재 백엔드에 끝점을 하나 더합니다:
   ```js
   pool.handle('world-room', async ctx => {            // requires: ['chats', 'chat_mutation']
     if (ctx.requesterExtensionId !== 'anon_world_lv') throw new Error('not allowed');
     const req = await pool.read('anon_world_lv.mem-req');   // { v:1, nonce, userId, chatId }
     await host.rawChat(req.userId, req.chatId);             // 채팅 소유 확인
     const room = /* 기억 서재의 GET chats/:id 와 같은 값 */;
     return { v: 1, nonce: req.nonce, userId: req.userId, chatId: req.chatId, enabled: room.enabled, storyDate: room.storyDate, memoryLanguage: room.memoryLanguage };
   }, { requires: ['chats', 'chat_mutation'] });
   ```
   설정집은 이 끝점이 없거나 `enabled:false`이면 원작이 기억 서재 없을 때 하는 대로 움직입니다(30초마다 한 번만 물음).
4. **둘 다 켜졌을 때 겹침 방지** — 원작 계약대로 `{{기억}}`(Lumiverse: `{{memory_ledger}}`)은 사건·기억만, `{{세계}}`(Lumiverse: `{{world}}`, 또는 원작 글자 그대로의 `{{세계}}`)는 설정만 넣습니다. 두 확장의 인터셉터가 서로 다른 매크로를 채우므로 부딪히지 않습니다.

## 시험

`tests/interop.test.js`가 가짜 호스트의 rpcPool로 위 통로를 시험합니다(요청 · nonce 확인 · 허용 목록 · 채팅 소유 확인 · 가짜 기억 서재의 날짜 응답). 실제 기억 서재와 맞춰 본 것은 **없습니다**(기억 서재를 건드리지 않았으므로).
