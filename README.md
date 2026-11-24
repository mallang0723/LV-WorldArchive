# 세계관 설정집 (Lumiverse) — `anon_world_lv`

> **비공식 Lumiverse 이식판 · 원작 tlsiddl · 개인용 비공개**
> - 원작: 세계관 설정집 / marinara-world-archive — 작성자 [tlsiddl](https://github.com/tlsiddl) — https://github.com/tlsiddl/marinara-world-archive (커밋 `87a4067`, 판 0.8.4-beta)
> - 원작에 라이선스 표기가 없어 **공개·재배포하지 않는 개인용 이식**입니다. 원작에 대한 소유권을 주장하지 않으며, 원작자 · Lumiverse · Marinara와 관계가 없습니다. 이 저장소에는 라이선스 파일을 두지 않습니다.
> - 판: `0.8.4-beta-lv.2-v1`

롤플레이 대화를 읽어 **인물 · 장소 · 집단 · 규칙 · 시스템 · 일정**을 근거 문장과 함께 정리하고, 프롬프트의 `{{world}}` 자리에 넣어 주는 확장입니다. 화면 · 서버 모듈은 원작을 **바이트 그대로** 가져와(`vendor/upstream/`) 쓰고, Lumiverse와 다른 부분만 `src/adapter/`가 메웁니다. 무엇이 없고 무엇이 대역인지는 [docs/marinara-world-archive-87a4067-parity.md](docs/marinara-world-archive-87a4067-parity.md) 맨 위에 있습니다.

## 쓰는 법

1. 확장을 설치하고 켠 뒤 권한(`generation` · `chats` · `chat_mutation` · `characters` · `interceptor`)을 허용합니다.
2. 화면 오른쪽 아래의 **WORLD ARCHIVE 티켓 버튼**으로 화면을 엽니다. 버튼이 가려졌거나 손이 닿지 않으면 입력창 메뉴의 「세계관 설정집」, 확장 서랍의 「설정집」 탭(열기 버튼), Ctrl+K 「세계관 설정집 열기」도 같은 화면을 엽니다(뒤의 둘은 이식판이 더한 길, 원작 화면은 그대로). 이후 쓰는 법은 원작과 같습니다: 새 세계관 만들기 → 채팅에 연결 → 세계관 정보에서 자동 반영과 연결(모델) 고르기 → 「지난 대화도 읽기」.
3. **프리셋에 `{{world}}`를 넣습니다**(Lumiverse 매크로 이름은 영문 · 숫자 · `_` · `-`만 되어 원작의 `{{세계}}`는 그대로 매크로가 될 수 없습니다). 원작의 글자 `{{세계}}` · `{{세계외형}}`을 프리셋에 이미 써 두었다면 인터셉터가 같은 내용으로 채웁니다. 삽화용은 `{{world_looks}}`. 이걸 빠뜨리면 설정이 정리돼도 답변에 들어가지 않습니다.
4. 데이터는 사용자별 확장 저장소(`world-archive/…`)에 원작과 같은 파일 모양으로 저장되고, 화면의 백업 내려받기 · 복원이 그대로 있습니다.

## 설치 (비공개)

원격 비공개 저장소 `mallang0723/LV-WorldArchive`(main · staging)에 올라 있습니다. 설치 파일(`dist/backend.js` · `dist/frontend.js`)은 저장소에 들어 있어 빌드 없이 설치됩니다.

Lumiverse의 설치 API는 `https://` 주소만 받고, 이 저장소는 비공개라 인증이 필요하므로 주소로는 설치되지 않습니다. 대신 이렇게 합니다.

1. 저장소를 clone합니다(`git clone https://github.com/mallang0723/LV-WorldArchive.git`, 인증된 계정으로).
2. 이 폴더를 Lumiverse의 확장 폴더에 복사합니다(`spindle.json`이 들어 있는 폴더째).
3. 소유자(관리자) 계정으로 `POST /api/v1/spindle/import-local`(본문 없음)을 불러 가져옵니다. 이후 켜고 권한을 허용하는 것은 위 「쓰는 법」 1번과 같습니다.

## 바뀐 점 (CHANGELOG)

- **0.8.4-beta-lv.2-v1** — 떠 있는 WORLD ARCHIVE 버튼이 기억 서재와 함께 켜진 채팅 화면에서 안 보이던 것을 고침. 원작은 기억 서재가 문서에 `data-memory-world-tab="on"`을 달아 두면(기억 서재 안에 같은 화면의 「세계관」 칸이 있다는 뜻) 이 버튼을 숨기는데(`extension.js` `tabShown()`, 2초마다 다시 읽음), Lumiverse에서는 그 칸이 기억 서재 창 안에만 있어 채팅 화면에서는 갈 길이 없었습니다. 원작 화면에는 `document`를 대역(`src/adapter/page.js`)으로 넘겨 그 깃발 하나만 없는 것으로 읽히게 했고, 원작 파일은 그대로입니다. 우리 추가 길 둘: 입력창 메뉴 「세계관 설정집」 · 확장 서랍 「설정집」 탭(열기 버튼).
- 0.8.4-beta-lv.1 — 원작 0.8.4-beta(87a4067) 통이식.

## 기억 서재와 함께 쓰기

기억 서재(`anon_memory_lv`)가 이 확장을 찾는 길은 [docs/memory-library-interop.md](docs/memory-library-interop.md)에 있습니다. 이 확장 쪽은 준비되어 있고, 기억 서재 쪽에는 그 문서의 변경이 필요합니다. 그 변경 전까지 기억 서재의 「세계관」 칸은 숨겨져 있고(원작이 설정집 없을 때와 같음) 둘은 서로 영향 없이 함께 켜질 수 있습니다.

## 만드는 사람을 위해

```sh
npm test               # 원본 검사(verify:original) + 이식 시험 + 원작 시험 292개(vendor 안, 원본 그대로)
npm run build          # dist/backend.js · dist/frontend.js (Bun)
npm run verify:original
PLAYWRIGHT_MODULE=… CHROMIUM_BIN=… npm run qa:browser
```

- `vendor/upstream/` — 원작 커밋 `87a4067`의 모든 파일, 바이트 그대로. `vendor/PINS.json`이 파일마다 sha256을 핀으로 가지고, `verify:original`이 원작 저장소 사본(있으면)과도 비교합니다. 이 폴더는 고치지 않습니다.
- `scripts/generate-lib.mjs` · `generate-screen.mjs` — 원작을 감싸는 생성물(`src/generated/`). 원본 글자는 그대로, 세어 둔 이름 바꾸기 둘(`process.`, `globalThis`)뿐.
- `src/adapter/` — 호스트 차이: 저장소(vfs), 대화 읽기·모델 호출(engine), 사용자별 인스턴스(instance), 확장끼리 통로(interop), 화면 통로(link).
- 시험 · 검수 기록: `docs/`.
