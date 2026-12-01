# 세계관 설정집 0.8.5-beta (원작 fd894c3) → Lumiverse 이식 동등성 표

원작: https://github.com/tlsiddl/marinara-world-archive · 커밋 `fd894c3858dde28d618effcc89f7ec8c853580e5` · 작성자 tlsiddl · 라이선스 표기 없음(개인용 비공개 이식).
이식판: `0.8.5-beta-lv.1-v3`. 이 문서의 아래 표 중 「버튼·화면 동작」과 「서버 경로」는 `scripts/generate-parity.mjs`가 원작 파일에서 뽑아 만들고, `tests/parity.test.js`가 그 id가 빌드된 확장에 모두 있는지 확인합니다.

## 맨 위: 없음 · 대역 · 앵커(생성) 변환

### 없음 (이식하지 않음 — Marinara 서버에 끼우는 장치라 Lumiverse에는 대상이 없음)
| 원작 | 이유 |
|---|---|
| `world-archive/marinara-world-archive-runtime.cjs` (NODE_OPTIONS preload, 서버 파일 메모리 패치) | Marinara 서버 `app.js`·`macro-engine.js`에 끼우는 장치. Lumiverse는 확장이 Spindle로 설치되고 패치할 서버 파일이 없음. 매크로·라우트·일부 훅은 아래 「대역」으로 대응하며, 이미지 후처리 등 대응 불가 기능은 이 표에 명시 |
| `install.sh` · `install.ps1` (도커/직접/Termux/Windows 설치기, 업데이트·롤백·uninstall) | Marinara 서버 폴더·compose를 고치는 설치기. Lumiverse는 확장 설치 화면(GitHub 주소)이 설치·업데이트·삭제를 맡음 |
| README 「설치 확인」 로그 3줄 (`[world-archive] v… applied: …`) | preload가 찍는 줄. Lumiverse에는 확장 로그 한 줄(`API ready at /api/world-archive …`) |
| manifest `marinara.personal-extension` (`full_page_access`, `enabled:false`) | Marinara 개인 확장 형식. Lumiverse는 `spindle.json` |
| 프리셋 「프롬프트 구성」 보기에서 `{{세계}}` 섹션 확인(README 3) | Marinara 화면. Lumiverse는 자기 프롬프트 미리보기가 같은 일을 함(확장 쪽 기능 아님) |
| `illustratorFix` · `illustratorFixRetry` (프롬프트 생성 뒤 인물별 색 보정) | **없음.** Lumiverse 1.3.0에는 파서 결과와 이미지 제공자 사이의 확장 수정 훅이 없음. 완료 이벤트는 이미지 저장 후 ID·URL 통지뿐. 원작 함수 보존은 실행 연결을 의미하지 않음 |
| `@이름` 구역 지시문 | **없음.** 원작도 두 보정 훅이 연결되어 이름표를 제거할 수 있을 때만 labels를 켬. 이식판은 labels=false |
| 이미지별 외형 override를 받아 충돌하는 설정집 슬롯 제거 | **없음(호스트 연동).** 원작 함수와 이미지 외형 참조 우선 지시문은 보존. 캐릭터별 이미지 값·바인딩이 매크로/API에 노출되지 않음. 직접 값을 준 원작 계약 시험만 통과 |

Marinara 전용 삽화 훅 4개 원문과 삽화 라이브러리는 모두 보존합니다. `illustrator`·`illustratorManual`의 외형 전달은 아래 매크로 대역이며, `illustratorFix`·`illustratorFixRetry`는 실행되지 않습니다. 셸 선택 훅은 없는 상태로 원작 독립 실행 경로를 따릅니다.

### 이미지 생성 호스트 조사 (Lumiverse 1.3.0, 로컬 소스 읽기)
- `src/services/image-gen.service.ts:1542–1551`: `resolvePromptInput`이 캐릭터·페르소나 프리셋을 펼친 뒤 `buildMacroEnvForChat(userId, chatId)` → `evaluateMacros`를 호출합니다.
- `src/services/chats.service.ts:4319`: 위 환경은 `messages: []`, `generationType: normal`, `commit: false`입니다. `src/spindle/worker-host.ts:3052–3103`은 `chatId`·`commit`·`env`를 직렬화하며 사용자 id는 `env.extra.userId`에 있습니다. 이미지 여부 표시와 현재 답변은 없습니다. 따라서 `commit: false`를 이미지 판별로 오인하지 않고, 모든 `{{world_looks}}` 호출에 같은 새 동작을 적용합니다.
- `src/spindle/worker-host.ts:4060`: `chat.getMessages(chatId, { tail: 30, light: true, includeExtra: false })`는 끝 30개만 반환합니다. 어댑터는 소유자를 확인하고 이 조회를 한 번만 사용합니다. 범위 안 최신 assistant 답변이 없거나 비면 빈 문자열이며 더 과거를 조회하지 않습니다. `chat-lean-messages-v1`이 없는 호스트는 무제한 조회로 후퇴하지 않고 빈 문자열을 반환합니다.
- `image-gen.service.ts:1679` 부근의 `resolveImagePrompt`: `parsed_custom`은 펼친 프리셋 본문을 공통 parser 연결에 전달합니다. `custom`은 그대로 이미지 제공자에 보내고 `scene`은 프리셋 본문 대신 별도 장면 분석을 사용합니다. 이 외형 블록을 모델 지시로 전달할 때는 `parsed_custom`을 사용합니다.
- `image-gen.service.ts:434–594`: 프롬프트 해석 후 LoRA 처리와 제공자 호출 사이에 확장 수정 훅이 없습니다. `:709`의 `IMAGE_GEN_COMPLETE`는 저장 후 `{ assetId, chatId, imageId, imageUrl }`만 발행합니다. 완료 이벤트나 저장된 메타데이터 변경으로 생성 전 색 보정을 흉내 내지 않습니다.
- `image-gen.service.ts:354`의 공개 프리셋 조회는 main 종류만 반환합니다. `:1627` 부근의 캐릭터·페르소나 바인딩은 호스트 내부에서 사용하며 매크로 문맥에 노출하지 않습니다. 원작 `memory._illustratorImageAppearanceOverrides`에 넣을 실제 호스트 값이 없습니다.
- 원작 `marinara-world-archive-runtime.cjs:114`는 두 보정 훅이 모두 정상일 때만 labels를 켭니다. 이식판은 같은 조건에 따라 `illustratorLooks(context, false)`를 호출합니다. 이미지 외형 참조가 우선한다는 원작 지시문은 유지하지만 슬롯 충돌 제거 연동은 없음입니다.

### 대역 (같은 일을 하지만 호스트 쪽 수단이 다름)
| 원작 | 이식판의 대역 | 확인 |
|---|---|---|
| 매크로 `{{세계}}` · `{{세계외형}}` | `{{world}}`와 한글 인터셉터는 기존 동작 유지. 한글 외형은 `renderLooks`의 [외형] 글. 영문 `{{world_looks}}`만 아래 새 삽화 블록을 반환 | ✅ 매크로·인터셉터 회귀 시험 |
| 삽화 외형 주입 (0.8.5, `illustrator` · `illustratorManual`) | **대역:** 모든 `{{world_looks}}` → `src/adapter/illustrator.js` → 원작 `service.illustratorLooks`. 끝 30개 중 최신 assistant 답변을 `mainResponse`로 넘겨 그 답변에 등장한 인물만 `<world_archive_looks>` Danbooru 태그 줄로 반환. 조회 범위 내 이전 답변은 NPC 프로필 보조 자료. 답변 없음·빈 답변은 빈 문자열. 이미지 parsed_custom 프리셋과 일반 문맥 모두 동일. 장면 준비·모델 호출·전체 대화 조회 없음 | ✅ `tests/illustrator.test.js`: 실제 매크로 등록 경로·호스트 형태 문맥·재시작·인물 선택·조회 상한·사용자 권한. 실 이미지 생성은 미실행 |
| 서버 훅 `preHandler /api/generate` (답변 전 장면 파악, 1.5초) | `{{world}}`와 한글 인터셉터 안에서 같은 훅을 불러 장면을 먼저 파악하고(비동기 매크로, 호스트가 5초까지 기다림), 인터셉터는 사용자 메시지를 `userMessage`로 넘김 | ✅ 시험 |
| 서버 훅 `onResponse /api/generate` (답변 뒤 6메시지마다 읽기 예약) | `GENERATION_ENDED` 이벤트 → 마지막 메시지 몇 개만 다시 읽고(tail) 원작의 같은 훅 호출 | ✅ 시험 |
| 서버 훅 `onSend /api/chats/:id/branch` (가지 채팅이 세계관 이어받음) · `DELETE /api/chats/:id` (연결 지움) | `CHAT_FORKED` · `CHAT_DELETED` 이벤트 → 원작의 같은 훅 호출 | ✅ 시험 |
| 저장 위치 `<DATA_DIR>/world-archive` (파일) | 사용자별 확장 저장소 `world-archive/…`(같은 파일 이름·같은 JSON을 메모리 파일 트리로 읽고 쓰고 뒤에서 저장). 사용자마다 따로 | ✅ 시험(재시작 뒤 복원, 사용자 분리) |
| 대화 읽기 (Marinara DB) | Spindle `chat.getMessages`를 **200개씩 쪽으로** 한 번 읽어 이벤트로 최신 유지, 답변 뒤엔 끝 30개만 다시. 대화를 통째로 반복 조회하지 않음 | ✅ 시험 |
| 모델 호출 (Marinara 연결·키) | `generate.quiet`(연결 id만 넘김, 키는 호스트가 가짐). JSON 모드 먼저, `response_format` 거절 시 없이 다시 — 원작과 같음. DeepSeek 연결은 호스트의 `reasoning: off`(원작 `callOptions`의 thinking 끄기) | ✅ 시험 |
| 숨김 메시지 | 원작은 `hiddenFromAI` 메시지를 읽기에서 뺌(요약으로 숨긴 것은 읽음). Lumiverse의 숨김은 요약한 과거를 프롬프트에서 빼는 수단이라 **숨긴 메시지도 이야기로 읽음**(기억 서재 이식판과 같은 결정) | ⚠️ 원작과 다른 동작 — 숨김 메시지를 일부러 읽기에서 빼는 쓰임이 막힘 |
| 「번역 프리셋·단어장」 확장의 단어장(서버가 Marinara 확장 저장소에서 읽음) | LV-Translator(`st_translator`)가 채팅 메타데이터에 내놓는 단어장 글(LV-TX v1, `A = B` 줄, 해시가 맞을 때만)을 읽음. 읽기만 함 | ✅ 시험 · ⚠️ 실제 LV-Translator와 맞춰 본 적 없음 |
| 기억 서재의 이야기 날짜·기억 언어 (서버 안에서 `app.inject('/api/memory-module/chats/:id')`) | rpcPool 요청 통로(`anon_world_lv.mem-req` 게시 → `anon_memory_lv.world-room` 읽기). **기억 서재 쪽에 그 끝점이 아직 없어** 지금은 「기억 서재 없음」과 같게 동작(원작이 기억 서재 없을 때 하는 그대로: 장면 글에서 직접 날짜 읽기 · 방 언어는 글자로 판단) | ✅ 시험(가짜 기억 서재) · ⚠️ 실제 기억 서재 쪽 변경 필요(`docs/memory-library-interop.md`) |
| 서버 쪽 `globalThis.__marinaraWorldArchive.api` (같은 서버 안 다른 모듈이 부름) | rpcPool 끝점 `anon_world_lv.api`(요청 통로 `wa-req`, 기억 서재만 허용, `chats`·`chat_mutation` 권한 둘 다 필요, 채팅 소유 확인). 같은 이름·같은 모양의 함수 7개 + HTTP | ✅ 시험 · ⚠️ 기억 서재 쪽 변경 필요 |
| 화면의 `fetch('/api/world-archive/…')` · `fetch('/api/chats/:id')` | 같은 문자열을 Spindle 프런트↔백엔드 통로 프레임으로 보내는 `fetch` 대역(화면 함수의 매개변수로 가림) | ✅ 브라우저 QA |
| `localStorage['marinara-active-chat-id']` (열린 채팅) | 같은 이름을 부르면 Lumiverse의 열린 채팅 id를 돌려주는 `localStorage` 대역(다른 키는 진짜 `localStorage`) | ✅ 시험 · ✅ 브라우저 QA |
| `GET /api/chats/:id` (채팅 이름) | 백엔드 라우터가 `chats.get`으로 `{ id, name }` 답함 | ✅ 시험 |
| 매크로 결과 안의 `{{` `}}` | 호스트가 매크로 결과를 다시 풀어 읽으므로 글 속 `{{ }}` 사이에 폭 없는 공백 한 글자를 끼움(글자 모양은 그대로) | ✅ 시험 |
| 기억 서재가 문서에 다는 깃발 `data-memory-world-tab="on"` (원작 `tabShown()`: 켜져 있으면 떠 있는 티켓 버튼을 숨김, 2초마다 다시 읽음) | **있음(원작대로) — 관리자 결정 2026-11-24.** 기억 서재가 깃발을 달면 티켓 버튼은 원작처럼 숨음. 그동안은 아래 「우리 추가 기능」의 입력창 메뉴·서랍 탭, 기억 서재의 「세계관」 칸, Ctrl+K로 연다 | ✅ 브라우저 QA(깃발 켜면 숨음 · 꺼지면 돌아옴) · ✅ 7880 |
| 확장 서랍에 담김 | Lumiverse엔 그 서랍이 없음. 원작의 **WORLD ARCHIVE 티켓 버튼**(끌어서 옮기기 포함)은 원작 코드 그대로 뜨고, 덤으로 Ctrl+K 「세계관 설정집 열기」 명령이 같은 버튼을 누름 | ✅ 브라우저 QA |

### 우리 추가 기능 (원작에 없음 — 이식판이 원작 화면 위에 더한 것, 원작 화면은 그대로)
원작의 티켓 버튼이 숨거나(기억 서재와 함께일 때) 손이 닿지 않아도 설정집에 갈 수 있도록 길을 더했습니다. 모두 원작의 `#launch` 버튼을 누르는 것과 같고(창이 이미 열려 있으면 건드리지 않음), 코드는 `src/adapter/entries.js`입니다.

| 추가 | 동작 | 확인 |
|---|---|---|
| 입력창 메뉴 「세계관 설정집」 (`registerInputBarAction`) | 누르면 설정집 창을 엶 | ✅ 시험(`tests/entries.test.js`) |
| 확장 서랍 「설정집」 탭 (`registerDrawerTab`) + 「세계관 설정집 열기」 버튼 | 누르면 설정집 창을 엶 | ✅ 시험 |
| 서랍 설정 「떠다니는 버튼 표시」 | 기본 ON. OFF는 어댑터의 hidden 및 CSS로만 버튼을 숨김(원작의 주기적 갱신 뒤에도 숨김). 사용자별 확장 저장소에 저장하고 새로고침 없이 즉시 반영. 입력창 메뉴·서랍 열기는 유지. ON은 기억 서재 연동·열린 창의 원작 숨김 규칙을 유지 | ✅ 시험(`tests/settings.test.js`: 기본값·즉시 반영·재시작 복원·사용자 분리·두 진입·저장 실패·빠른 전환) |
| 서랍 설정 「프리셋에 자동으로 넣기」 | 기본 ON. 사용자별 Loom 프리셋에 {{world}} 블록을 넣고 삽입 ID를 기록. 삽입 위치 앞 category 표지로 그룹을 정하고 연속 radio 표지를 거슬러 일반·checkbox 분류 또는 지나온 최상단 radio 표지 바로 앞에 삽입하며 기존 활성 상태를 보존. 삭제한 블록은 다음 점검에 재삽입. 추적 ID 또는 정확한 매크로 본문이 있으면 비활성이어도 재삽입하지 않음. OFF는 기록된 ID 중 원문 그대로인 블록만 제거. presets 권한·확장 활성 상태를 확인하며 별도 자동 주입 확장이 켜져 있으면 보류. 블록 ID도 공통 newId()의 getRandomValues 경로 사용 | ✅ 시험(`tests/auto-insert.test.js` · `tests/settings.test.js` · `tests/uuid.test.js`) |
| Ctrl+K 「세계관 설정집 열기」 (0.8.3 이후) | 같은 버튼을 누름 | ✅ 브라우저 QA |

### 앵커(생성) 변환 — 원작 파일은 바이트 그대로, 생성물에서만
`scripts/generate-lib.mjs`, `scripts/generate-screen.mjs`가 만들고 `src/generated/`에 둠(git 제외). 원작 파일 어디에도 손대지 않음.
| 대상 | 변환 | 횟수 |
|---|---|---|
| 서버 모듈 15개(`lib/*.cjs`, `lib/vendor/{glossary,sentences,storydate}.cjs`) | 모듈마다 함수 하나로 감쌈(사용자마다 별개의 모듈 사본). `process.` → `hostProcess.`(Lumiverse 확장 검사가 `process.env` 글자를 거절), `globalThis` → `hostGlobal`(원작이 `globalThis.__marinaraWorldArchive`에 매다는 것을 사용자별 객체로) | service.cjs에서 7 + 10, 나머지 0 |
| `lib/vendor/engine.cjs` | 넣지 않음(Marinara 서버 코드를 불러오는 파일). 원작 자신의 `_test.useEngine`으로 `src/adapter/engine.js`를 끼움. 이 파일에서 `parseJsonObject` 함수 하나만 같은 글자 그대로 잘라 씀(앵커로 정확히 1곳) | 1 |
| `extension/extension.js` | 함수 `runScreen(fetch, localStorage)`로 감싸고 아래 표시 문구 앵커만 치환. 안내·라벨·title·aria-label·미리보기 제목 및 기억 서재 내 세계관 요약 포함. 동작과 한글 매크로 인터셉터는 유지 | 13종, 14곳 |

#### 화면 문구 패치 목록 (0.8.5-beta-lv.1-v3)
각 앵커의 원문 출현 횟수가 아래 값과 다르면 생성·빌드를 중단합니다. 주석은 유지하며, `tests/original.test.js`는 치환을 되돌리면 원문과 바이트가 같음을 확인합니다. `tests/screen-text.test.js`는 생성 화면과 모든 프런트엔드 번들의 비주석 문구 및 접근성 속성에서 한글 매크로가 남지 않는지 검사합니다. 등록 매크로 설명도 영문 이름을 사용합니다. 이 저장소가 등록하는 매크로는 `world` · `world_looks`이며 기억 서재 자체의 매크로·화면은 별도 확장 소스입니다.

| 원문 앵커 | 생성 화면 | 횟수 |
|---|---|---|
| `프리셋에 <b>{{세계}}</b>` | `프리셋에 <b>{{world}}</b>` | 2 |
| `프리셋의 {{세계}} 자리에` | `프리셋의 {{world}} 자리에` | 1 |
| `삽화용 외형 · {{세계외형}}</h2>` | `삽화용 외형 · {{world_looks}}</h2>` | 1 |
| `<b>{{세계외형}}</b>(또는 {{world_looks}})을 넣으면` | `<b>{{world_looks}}</b>를 넣으면` | 1 |
| `title="켜면 {{세계}}에` | `title="켜면 {{world}}에` | 1 |
| `설정집에는 두고 {{세계}}에는` | `설정집에는 두고 {{world}}에는` | 1 |
| `for="w-budget">{{세계}}에` | `for="w-budget">{{world}}에` | 1 |
| `aria-label="{{세계}}에` | `aria-label="{{world}}에` | 1 |
| `<label class="f">{{세계}} 맨 끝` | `<label class="f">{{world}} 맨 끝` | 1 |
| `for="w-names">{{세계}} 이름` | `for="w-names">{{world}} 이름` | 1 |
| `합계는 {{세계}}에` | `합계는 {{world}}에` | 1 |
| `장면과 상관없이 {{세계}}에` | `장면과 상관없이 {{world}}에` | 1 |
| `<h3>{{세계}}에 들어갈 내용</h3>` | `<h3>{{world}}에 들어갈 내용</h3>` | 1 |

0.8.5 앵커 점검: 위 화면 앵커 **13종·14곳 전부** 적용되며 역치환 바이트 비교를 유지합니다. `parseJsonObject` 앵커 1곳도 그대로입니다. 깨진 앵커·추가 화면 패치는 **0개**입니다. 기존 외형 안내 앵커의 범위를 조사까지 포함하도록 넓혀 `{{world_looks}}` 뒤를 「를」로 교정했습니다. 서버 치환은 `process.` 7곳 유지, `globalThis` 7→10곳으로 늘었습니다. 새 3곳은 프로필 후처리 선택 훅 1곳과 삽화의 셸 우선 확인 2곳이며, 모두 기존 사용자별 `hostGlobal` 치환으로 처리합니다. 새 `illustration-looks.cjs`는 치환 0곳으로 원문 전체를 포함합니다.

UUID 호환 수정(0.8.4-beta-lv.4): 추가 앵커 패치 **0개**. 원작 화면에는 금지된 UUID 접근이 없습니다. 어댑터 요청 ID 생성만 공통 `newId(ctx)`로 교체하며, 설정 시 받은 컨텍스트의 `ctx.uuid.v4()`를 우선 사용하고 없으면 `crypto.getRandomValues()`로 RFC4122 v4를 만듭니다. 원작 파일과 백엔드 UUID 호출은 유지합니다. `tests/uuid.test.js`와 빌드 검사가 프런트엔드 번들의 직접 접근 재발을 차단합니다.

### 원작과 다른 동작 (이식으로 생긴 것)
- 숨김 메시지도 읽음(위 대역 표).
- 처음 이식: `{{세계}}`는 위 방식으로 채우지만, 호스트가 `{{::세계}}`로 바꾸는 방식은 호스트 버전에 따라 달라질 수 있음.
- 사용자별 저장이라 같은 Lumiverse의 다른 사용자는 세계관을 공유하지 않음(원작은 서버 하나에 데이터 하나).

## 원작이 그대로 도는 것 (생성 화면·서버 모듈에 원문 포함)
- 화면(표시 문구 앵커 치환 외 원문 유지) `extension/extension.js` 2380줄 전체, 서버 모듈 `lib/*.cjs` 전체. 버튼·서버 경로 표의 행은 보존되며, 호스트 실행 연결의 없음·대역은 위 표와 마지막 기능 표를 따릅니다.
- 원작 시험 `tests/*.test.cjs` 308개는 vendor 안에서 **원본 그대로** 돌려 통과(정규 명령: `npm run test:upstream`). 설치기 시험(`install*.test.cjs` 3개 파일)과 preload 시험(`runtime.test.cjs`)도 원본 그대로 도는데, 이 이식판이 쓰지 않는 파일의 시험이라 결과가 이식판 동작을 보증하지는 않음.

### 이번 판 검증 (0.8.5-beta-lv.1-v3)
- 전체 54개 시험 파일: 이식 83개 + 원작 308개 = **391개 통과**, 실패·건너뜀 0개. 새 시험은 매크로에서 원작 외형 블록 도달, 최신 답변 인물만 선택, 한 번의 끝 30개 조회, 빈 답변, 권한·소유 확인, 재시작 후 사용자 문맥, 원작 override 우선순위를 검증합니다. 한글 외형 인터셉터는 기존 [외형] 글을 유지합니다.
- 정규 `UPSTREAM_WORLD=0 npm test`는 설치기 2개 파일에서 Node `spawnSync EPERM`으로 실패했습니다. 전체 파일을 각각 다시 실행해 52개는 `UPSTREAM_WORLD=0 node --test --test-isolation=none --test-reporter=tap <file>`, 설치기 `install.test.cjs`·`install-docker.test.cjs`는 `UPSTREAM_WORLD=0 bun test <file>`로 위 전체 개별 시험 수를 확인했습니다. 원작 시험은 수정하지 않았습니다.
- `bun scripts/verify-original.mjs`: 고정 커밋 Git 객체와 vendor **133개 바이트 일치, problems=0**. SHA-256·파일 목록 검사도 통과했습니다.
- `UPSTREAM_WORLD=0 bun scripts/build.mjs`: dist 두 파일 재빌드. 저장소 검사와 Lumiverse 1.3.0 로컬 `manager.service.ts`에서 추출한 원문 정적 검사 함수를 모두 통과했습니다(프런트엔드·백엔드 거부 항목 0개). 프런트엔드 UUID 접근 없음, 화면 동작·스타일 추가 없음. 97개 버튼·62개 서버 경로 보존 시험 통과.
- 이 저장소에는 TypeScript 의존성·tsconfig·tsc 검사 스크립트가 없습니다. TypeScript 진입 파일은 JS 재수출이며 Bun 빌드로 확인했습니다. 별도 tsc 검사는 해당 없음.
- 호스트는 읽기 전용으로 조사했습니다. 네트워크·포트 사용·커밋 없음. 실 이미지 생성·브라우저 QA·Marinara 실엔진 통합 시험은 실행하지 않았습니다. 표의 과거 브라우저 QA 표시는 이번 판 재검증이 아닙니다.

### 이전 판 검증 (0.8.5-beta-lv.1-v1)
- 이식 시험 77개 + 원작 시험 308개 = **385개 통과**, 실패·건너뜀 0개. 정규 `npm test`의 두 시험 glob에 속한 54개 파일을 모두 실행했습니다.
- 정규 `UPSTREAM_WORLD=0 npm test`에서 설치기 시험 2개 파일이 Node의 `spawnSync EPERM`으로 실패했습니다. 이후 전체 54개 파일을 각각 실행해, 52개 파일은 Node의 `--test --test-isolation=none`, 설치기 `install.test.cjs`와 `install-docker.test.cjs`는 Bun으로 검증했습니다. 시험 내용·판정 기준은 바꾸지 않았고 최종 전체 범위에서 실패·건너뜀은 없습니다.
- `bun scripts/verify-original.mjs`: 원작 고정 커밋의 133개 Git 객체와 바이트 비교. `UPSTREAM_WORLD=0 node scripts/verify-original.mjs`: SHA-256·파일 목록 검사. 변조·누락·추가 파일을 거부하는 회귀 시험도 통과했습니다.
- `UPSTREAM_WORLD=0 npm run build`: dist 두 파일 재빌드, 백엔드 정적 검사 및 Lumiverse 1.3.0 프런트 UUID 검사 통과. 97개 버튼·화면 동작과 62개 서버 경로 보존 확인.
- 표의 브라우저 QA 표시는 이전 판의 확인 기록입니다. 이번 작업은 네트워크 없이 진행했으며 브라우저 QA와 Marinara 실엔진 전용 `engine-illustrator.integration.cjs`는 실행하지 않았습니다. 공식 이미지 생성 프리셋의 매크로 펼침·연결 선택은 사용자가 제공한 확인 결과입니다.

## 버튼·화면 동작 (97개, 원작 `extension.js`의 `data-act` · 폼 동작 처리기)
| id | 원작 표시(첫 글자) | 이식판 |
|---|---|---|
| `add-extra` | 칸 추가 | 있음 |
| `alias` | (입력칸 · 폼 동작) | 있음 |
| `alias-move` | (입력칸 · 폼 동작) | 있음 |
| `alias-remove` | (입력칸 · 폼 동작) | 있음 |
| `applies` | (입력칸 · 폼 동작) | 있음 |
| `applies-fill` | 규칙 적용되는 곳 채우기 | 있음 |
| `applies-set` | 바꾸기 | 있음 |
| `ask` | 취소 | 있음 |
| `back-cancel` | 다시 고치기 | 있음 |
| `back-save` | 이대로 저장 | 있음 |
| `backup` | 백업 내려받기 | 있음 |
| `base` | (입력칸 · 폼 동작) | 있음 |
| `base-set` | 바꾸기 | 있음 |
| `budget` | 직접 입력 | 있음 |
| `cal-add` | 일정 더하기 | 있음 |
| `cal-gather` | 학사일정으로 모으기 | 있음 |
| `cancel` | 취소 | 있음 |
| `cell` | (입력칸 · 폼 동작) | 있음 |
| `cell-clear` | 이 칸 지우기 | 있음 |
| `cell-pending` | 적용 | 있음 |
| `cell-save` | 칸 저장 | 있음 |
| `close` | (아이콘·변수 글자) | 있음 |
| `create` | (입력칸 · 폼 동작) | 있음 |
| `create-world` | 만들기 | 있음 |
| `delete` | 지우기 | 있음 |
| `delete-world` | 지우기 | 있음 |
| `dismiss` | (아이콘·변수 글자) | 있음 |
| `drop-extra` | 빼기 | 있음 |
| `dupes` | (아이콘·변수 글자) | 있음 |
| `edit` | 고치기 | 있음 |
| `event` | (입력칸 · 폼 동작) | 있음 |
| `event-pending` | 적용 | 있음 |
| `extra` | (입력칸 · 폼 동작) | 있음 |
| `field` | (입력칸 · 폼 동작) | 있음 |
| `glossary-name` | 적용 | 있음 |
| `go` | 취소 | 있음 |
| `group-make` | (아이콘·변수 글자) | 있음 |
| `hair-fill` | 머리색 · 눈색 채우기 | 있음 |
| `hide` | (입력칸 · 폼 동작) | 있음 |
| `hide-once` | 한 번 나옴 숨기기 | 있음 |
| `link` | 이 세계관을 읽게 하기 | 있음 |
| `list-filter` | (입력칸 · 폼 동작) | 있음 |
| `list-mode` | (입력칸 · 폼 동작) | 있음 |
| `location-fill` | 장소 위치 채우기 | 있음 |
| `member-add` | 명단에 더하기 | 있음 |
| `member-off` | × | 있음 |
| `memo` | (입력칸 · 폼 동작) | 있음 |
| `merge` | 「 | 있음 |
| `name-suggest` | 바꾸기 | 있음 |
| `new` | 새 | 있음 |
| `open` | (아이콘·변수 글자) | 있음 |
| `past-prompt` | (아이콘·변수 글자) | 있음 |
| `pending` | 적용 | 있음 |
| `pending-drop` | 무시 | 있음 |
| `pick-model` | (아이콘·변수 글자) | 있음 |
| `pin` | (아이콘·변수 글자) | 있음 |
| `read-now` | 지금 읽기 | 있음 |
| `read-restart` | 다시 읽기 | 있음 |
| `rel-add` | 관계 더하기 | 있음 |
| `rel-del` | 빼기 | 있음 |
| `rel-flip` | 방향 바꾸기 | 있음 |
| `rel-keep` | 지금대로 두기 | 있음 |
| `rel-type` | 종류 바꾸기 | 있음 |
| `relation-add` | (입력칸 · 폼 동작) | 있음 |
| `relation-differs` | (입력칸 · 폼 동작) | 있음 |
| `relation-flip` | (입력칸 · 폼 동작) | 있음 |
| `relation-note` | (입력칸 · 폼 동작) | 있음 |
| `relation-remove` | (입력칸 · 폼 동작) | 있음 |
| `rename` | (입력칸 · 폼 동작) | 있음 |
| `reveal` | (입력칸 · 폼 동작) | 있음 |
| `room` | (입력칸 · 폼 동작) | 있음 |
| `room-set` | 바꾸기 | 있음 |
| `roster-more` | + | 있음 |
| `rule-kind` | 규칙 · 시스템 나눠 보기 | 있음 |
| `rumor` | (입력칸 · 폼 동작) | 있음 |
| `save` | 저장 | 있음 |
| `save-auto` | 저장 | 있음 |
| `save-world` | 저장 | 있음 |
| `score-add` | 기록하기 | 있음 |
| `score-undo` | 다시 넣기 | 있음 |
| `species-fill` | 인물 종 채우기 | 있음 |
| `tab` | (아이콘·변수 글자) | 있음 |
| `theme` | (아이콘·변수 글자) | 있음 |
| `tidy` | 잡다한 설정 정리 | 있음 |
| `tidy-clear` | 칸 비우기 | 있음 |
| `tidy-keep` | 남기기 | 있음 |
| `tidy-trash` | 휴지통으로 | 있음 |
| `topic-fill` | 규칙 주제 채우기 | 있음 |
| `topic-filter` | (아이콘·변수 글자) | 있음 |
| `topic-redo` | 주제 다시 매기기 | 있음 |
| `tt-day` | (아이콘·변수 글자) | 있음 |
| `tt-gather` | 시간표로 모으기 | 있음 |
| `undo` | 되돌리기 | 있음 |
| `unlink` | 연결 끊기 | 있음 |
| `view-lang` | 원문 | 있음 |
| `work` | (입력칸 · 폼 동작) | 있음 |
| `year` | 연도 모름 | 있음 |

## 서버 경로 (62개, 원작 `service.cjs` `/api/world-archive` 아래)
| 경로 | 이식판 |
|---|---|
| `GET /status` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/export` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/import` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PATCH /worlds/:worldId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `DELETE /worlds/:worldId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/entities` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/entities` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/group-suggestions` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/group-suggestions` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/entities/:entityId/members` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/entities/:entityId/members` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PUT /worlds/:worldId/entities/:entityId/applies-to` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PATCH /worlds/:worldId/entities/:entityId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/search` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/relations` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/scores` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /rooms/:roomId/scores` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /rooms/:roomId/scores/:eventId/undo` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/entities/:entityId/pending/:key` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/relations/recheck` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/relations` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PATCH /worlds/:worldId/relations/:relationId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `DELETE /worlds/:worldId/relations/:relationId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `DELETE /worlds/:worldId/entities/:entityId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/auto` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /rooms/:roomId/auto` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/species-fill` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PUT /worlds/:worldId/timetable/cell` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/entities/:entityId/timetable/pending` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/timetable-gather` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PUT /worlds/:worldId/calendar/event` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/entities/:entityId/calendar/pending` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/calendar-gather` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/tidy` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/tidy` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/tidy/keep` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/location-fill` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/applies-fill` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/hair-fill` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/topic-fill` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/translate` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/translate-back` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PUT /worlds/:worldId/entities/:entityId/room` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PUT /worlds/:worldId/entities/:entityId/base` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/duplicates` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/duplicates/dismiss` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/merge` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /worlds/:worldId/history` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /worlds/:worldId/history/:changeId/undo` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /connections` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/entities` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/lookup` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/names` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/relations` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/entities/:entityId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `POST /rooms/:roomId/suggest` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `PUT /rooms/:roomId` | 있음 (라우터에 그대로 올림, 같은 처리기) |
| `GET /rooms/:roomId/preview` | 있음 (라우터에 그대로 올림, 같은 처리기) |

## 기능 · 설정 (README · 화면 설명 기준)
| 원작 기능 | 이식판 |
|---|---|
| 세계관 만들기 · 방에 연결 · 연결 끊기 · 「이 방」 읽기 | 있음 |
| 세계관 정보: 이름·설명·글자 수(추천 단추)·넣는 방식(장면/전부)·자동 반영·연결(모델) 고르기·정리 언어·이름 표기 | 있음 (연결 목록은 Lumiverse 연결 프로필) |
| 정리 모델 고르기 찾기 쉽게 (0.8.4): 새 세계관 만들기 창에서 고르고, 안 골랐으면 맨 위에 안내 띠(「고르기」·「켜기」 단추 `pick-model`) | 있음 (원작 화면 그대로, 연결 목록은 Lumiverse 연결 프로필) |
| 지난 대화도 읽기 · 지금 읽기 · 다시 읽기 · 6메시지마다 자동 읽기 | 있음 (대화는 쪽으로 읽음, 대역 표) |
| 인물 · 장소 · 집단 · 규칙 · 시스템 · 일정 · 역사 · 기타 목록·카드·고치기·칸 추가 · 직접 쓴 칸 보호(sources=manual) | 있음 |
| 같은 것일 수 있음 · 서로 다른 말을 해요 · 정리 후보(잡다한 설정 정리) · 합치기 · 지우기(휴지통) | 있음 |
| 장소 위치 · 규칙 적용되는 곳 · 규칙 주제 · 인물 종 · 머리색 눈색 채우기 | 있음 (모델 호출은 `generate.quiet`) |
| 관계(더하기·종류·방향·빼기·「지금대로」) · 소속 명단 · 시간표 · 학사일정 · 점수판 · 「한 번 나옴」 | 있음 |
| 기록(변경 기록)과 하나씩 되돌리기 · 백업 내려받기 · 복원(가져오기) · 지운 세계관 `trash/` 사본 | 있음 (백업은 Blob 내려받기, 시험으로 확인) |
| 보기: 원문 · 한국어(번역해서 보기, 한국어로 고치고 되돌리기) · 영어 방 | 있음 |
| 프롬프트 넣기: 고정 → 장면 인물 → 규칙·시스템 → 자세히 → 나머지, 글자 수, 「늘 먼저 넣기」 | 있음 (`inject.cjs` 그대로) · 매크로 이름은 대역 |
| 삽화용 `{{세계외형}}` | 대역: 한글 인터셉터는 기존 [외형] 글. `{{world_looks}}`는 최신 답변 기준 새 블록(위 호스트 조사 참조) |
| NPC `<npc_profile>` 블록 읽기 | 있음 (`profile.cjs` 그대로) |
| 프로필 누락 복구 (0.8.5): 괄호 설명이 붙은 라벨·한국어 라벨 변형·같은 성의 새 인물 | 있음 (`profile.cjs` · `store.cjs` 원문, 모호한 짧은 이름은 계속 추측하지 않음) |
| 호칭 번역 오염 방지 (0.8.5): Mrs/교수/부인 등을 이름 조각으로 번역하지 않음 | 있음 (`names.cjs` 원문, 전체 이름 쌍은 보존) |
| 삽화 외형 주입 (0.8.5): 공식 프리셋으로 등장인물 외형 전달 | 대역: `{{world_looks}}`에서 원작 `illustratorLooks` 실행. 색 보정·이름 구역 지시·호스트 이미지 override 전달은 없음 |
| 기억 서재 연동 계약 v2 (`roomEntities`·`lookup`·`suggest`·`names`·`roomRelations`·`entity`, `GET /status`의 contract·features) | 대역 (rpcPool 끝점, `docs/memory-library-interop.md`) |
| 기억 서재 안 「세계관」 칸(임베디드 화면) | 이 확장은 원작 화면을 단독으로만 띄움(원작의 EMBEDDED 모드 코드는 들어 있으나 쓰지 않음). 칸은 기억 서재 쪽이 자기 사본 화면으로 보여 주며 서버 통신만 이 확장으로 연결(`docs/memory-library-interop.md`) |
| 화면·서버 판 불일치 알림 | 있음 (서버 판 `0.8.5-beta` = 화면 판, 이식판 접미사는 `ext/info`에만 노출) |
| 로그인·접근 제한(Marinara) | 대역: Lumiverse 로그인(사용자 인증) · 요청마다 사용자 id를 받아 사용자별 저장소만 읽음 |
