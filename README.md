# 세계관 설정집 (Lumiverse) — `anon_world_lv`

> **원작자 허락을 받아 공개하는 비공식 Lumiverse 이식판 · 원작 tlsiddl**
> - 원작: 세계관 설정집 / marinara-world-archive — 작성자 [tlsiddl](https://github.com/tlsiddl) — https://github.com/tlsiddl/marinara-world-archive (커밋 `87a4067`, 판 0.8.4-beta)
> - 원작자가 원작 글 댓글에서 Lumiverse 변환과 기억 서재 연동을 허락했습니다. 원작에 대한 소유권을 주장하지 않으며, 원작자 · Lumiverse · Marinara와 관계가 없습니다. 원작에 라이선스 표기가 없어 이 저장소에도 라이선스 파일을 두지 않습니다.
> - 판: `0.8.4-beta-lv.4`

롤플레이 대화를 읽어 **인물 · 장소 · 집단 · 규칙 · 시스템 · 일정**을 근거 문장과 함께 정리하고, 프롬프트의 `{{world}}` 자리에 넣어 주는 확장입니다. 화면 · 서버 모듈은 원작을 **바이트 그대로** 가져와(`vendor/upstream/`) 쓰고, Lumiverse와 다른 부분만 `src/adapter/`가 메웁니다. 무엇이 없고 무엇이 대역인지는 [docs/marinara-world-archive-87a4067-parity.md](docs/marinara-world-archive-87a4067-parity.md) 맨 위에 있습니다.

## 쓰는 법

1. 확장을 설치하고 켠 뒤 권한(`generation` · `chats` · `chat_mutation` · `characters` · `interceptor`)을 허용합니다.
2. 화면 오른쪽 아래의 **WORLD ARCHIVE 티켓 버튼**으로 화면을 엽니다. 기억 서재가 함께 설치돼 있으면 원작대로 이 버튼은 숨습니다. 그때는 입력창 메뉴의 「세계관 설정집」, 확장 서랍의 「설정집」 탭(열기 버튼), 기억 서재의 「세계관」 칸, Ctrl+K 「세계관 설정집 열기」로 엽니다(앞의 둘은 이식판이 더한 길, 원작 화면은 그대로). 이후 쓰는 법은 원작과 같습니다: 새 세계관 만들기 → 채팅에 연결 → 세계관 정보에서 자동 반영과 연결(모델) 고르기 → 「지난 대화도 읽기」.
   확장 서랍의 「설정집」 탭 → **설정 → 「떠다니는 버튼 표시」**에서 버튼을 끌 수 있습니다(기본 ON). 변경은 새로고침 없이 즉시 반영되고 사용자별 확장 저장소에 저장됩니다. OFF여도 입력창 메뉴 「세계관 설정집」과 서랍의 열기 버튼은 그대로 사용할 수 있습니다. 다시 켜면 원작의 표시 규칙으로 돌아갑니다(기억 서재 연동이나 창이 열린 동안에는 숨김).
3. **프리셋에 `{{world}}`를 넣습니다**(Lumiverse 매크로 이름은 영문 · 숫자 · `_` · `-`만 되어 원작의 `{{세계}}`는 그대로 매크로가 될 수 없습니다). 원작의 글자 `{{세계}}` · `{{세계외형}}`을 프리셋에 이미 써 두었다면 인터셉터가 같은 내용으로 채웁니다. 삽화용은 `{{world_looks}}`. 이걸 빠뜨리면 설정이 정리돼도 답변에 들어가지 않습니다.
4. 데이터는 사용자별 확장 저장소(`world-archive/…`)에 원작과 같은 파일 모양으로 저장되고, 화면의 백업 내려받기 · 복원이 그대로 있습니다.

## 설치

Lumiverse 확장 설치 화면에 https://github.com/mallang0723/LV-WorldArchive 주소를 입력해 설치합니다. **`main`은 정식판, `staging`은 시험판**입니다. 설치 파일(`dist/backend.js` · `dist/frontend.js`)은 저장소에 들어 있어 빌드 없이 설치됩니다. 설치 후 확장을 켜고 위 「쓰는 법」 1번의 권한을 허용합니다.

로컬 설치도 가능합니다. 저장소를 clone한 뒤 `spindle.json`이 들어 있는 폴더째 Lumiverse의 확장 폴더에 복사하고, 소유자(관리자) 계정으로 `POST /api/v1/spindle/import-local`(본문 없음)을 호출해 가져옵니다.

## 바뀐 점 (CHANGELOG)

- **0.8.4-beta-lv.4** — Lumiverse 1.3.0 프런트엔드 시작 검사 대응. 요청 ID는 `newId(ctx)`에서 `ctx.uuid.v4()`를 우선 사용하고, API가 없는 1.2.5 개발판·HTTP/LAN에서는 `crypto.getRandomValues()`로 UUID v4를 만듭니다. 빌드와 시험에 프런트엔드 번들 회귀 검사를 추가했습니다. 원작 화면에는 대상 호출이 없어 앵커 패치 추가는 없습니다.

- **0.8.4-beta-lv.3** — 서랍 설정에 「떠다니는 버튼 표시」 추가(기본 ON, 사용자별 저장, 즉시 반영). OFF는 어댑터 CSS로만 버튼을 숨기며 입력창 메뉴·서랍 열기는 유지합니다. 원본 파일은 바이트 그대로입니다.

- **0.8.4-beta-lv.2** (staging 0.8.4-beta-lv.2-v1과 코드 동일) — 우리 추가 진입 둘(입력창 메뉴 「세계관 설정집」 · 확장 서랍 「설정집」 탭). 기억 서재가 문서에 `data-memory-world-tab="on"`을 달면 원작이 떠 있는 WORLD ARCHIVE 버튼을 숨기는데(`extension.js` `tabShown()`), 이것은 원작대로 두기로 했습니다(관리자 결정 2026-11-24). 버튼이 숨은 동안에는 새 진입이나 기억 서재의 「세계관」 칸으로 엽니다.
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
