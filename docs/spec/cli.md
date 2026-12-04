# CLI 명세

## 1. 명령

```bash
vibe-signoff scan [dir]            # 기본 dir = 현재 폴더
vibe-signoff checklist [dir]       # 수동 체크리스트 (점수 제외)
vibe-signoff fix --rule <id> [dir] # 해당 의무의 AI 수정 프롬프트 출력
vibe-signoff explain <id>          # 법적 근거, L·I·P와 가중치 근거 출력
vibe-signoff knowledge --stale <일> # verified_at이 N일보다 오래된 항목 목록
vibe-signoff login [dir] --live <url> [--browser <name>]  # 직접 로그인해 세션 저장 (scan --live가 다시 씀)
```

### 1.2 login (로그인 뒤 화면 크롤링, 2026-12-04 방법 A)

- 보이는 브라우저 창(`headless: false`)으로 `--live` 주소를 연다. **사람이 직접 로그인**하고 터미널에서 Enter를 누르면 브라우저 세션(Playwright storageState: 쿠키·localStorage)만 저장한다. 도구는 입력란을 채우거나 비밀번호를 읽지 않는다.
- 저장 위치: **사용자 홈** `~/.vibe-signoff/sessions/<폴더 이름>-<절대 경로 SHA-256 앞 8자>.json` (프로젝트 폴더 밖 → zip 공유·제출 때 딸려 나가지 않음, 자동 `.gitignore`가 필요 없다). 경로 해시는 소문자로 만들어 Windows 드라이브 문자 대소문자가 달라도 같은 프로젝트다. 파일 권한 0600(Windows는 무시). 내용: `{ version: 1, origin, created_at, state }` (zod 검증).
- `scan --live`는 같은 프로젝트의 세션이 있으면 자동으로 쓴다. 쓰지 않는 경우(경고만 하고 로그인 없이 검사): 저장 후 **7일** 초과, 파일이 깨짐, 세션 origin이 `--live` origin과 다름, `--no-session`.
- 세션으로 크롤하면: 모든 방문 페이지에 `session: true`, 리포트 `options.session: true`와 안내("테스트 계정·스테이징 환경 권장"), Fact `live_session`. 로그인 화면 글자는 판정에는 쓰되 리포트에는 "(로그인 화면 글자 생략)"으로만 보인다. 세션에 원래 있던 쿠키는 동의 전 추적 쿠키로 세지 않는다.
- 위험한 링크 건너뛰기(세션과 상관없이 `--live` 전체): `services.yaml` `crawl_skip`의 단어(로그아웃·삭제·탈퇴·결제·구독 취소·초기화·승인, logout·delete·withdraw·unsubscribe·cancel·reset·approve·confirm·checkout·pay 등)가 주소(경로·해시·쿼리) 또는 링크 글자에 있으면, `/api/`·로그인 콜백 경로, `?action=`·`?delete=` 쿼리. 영어는 낱말 앞부분 비교(pay → payments도 건너뜀, display는 방문), 한글은 띄어쓰기 무시 포함 비교. 시작 주소는 예외. 건너뛴 주소는 리포트 `notes`에 개수와 경로(앞 5개)로 알린다.
- 방법 B(환경 변수의 테스트 계정으로 자동 로그인)는 나중에.
- 사람이 하는 확인(자동화 불가): `login`을 실행해 창이 뜨는지, 로그인 후 Enter → 홈 아래 파일이 생기는지, `scan --live` 결과에 로그인 뒤 화면이 방문 목록에 있는지.

### 1.1 scan 외 명령 (8단계)

- `fix --rule <id> [dir]`: 정적 검사(네트워크·브라우저 없이)로 그 의무의 결과를 만들고, AI 코딩 도구에 붙여 넣을 수정 요청문을 출력한다. 위치·위치 옆 내용·찾아본 곳·해결 방향·처리방침 포함 항목이 들어간다. **비밀값은 리포트에 이미 마스킹된 값(앞 4자 + `****`)만** 쓴다. 통과·N/A면 "고칠 내용이 없습니다". 없는 id면 종료 코드 2.
- `explain <id>`: 지식 베이스만 읽어 메시지, L·I·P와 등급·가중치, 근거 법령·조문 상태·`references` 후보·`technical_reference`, 해결 방법을 보여 준다.
- `checklist [dir]`: `knowledge/kr/checklist.yaml`의 수동 항목(`check: manual`, 점수 제외)을 하나씩 묻는다. 질문마다 도구가 자료를 보여 준다 (이미지 파일·외부 이미지 목록, 법령별 결과 요약, 보안 결과 요약). 답은 `<dir>/signoff.checklist.json`에 저장되고 다음 `scan` 리포트의 `checklist`에 참고용으로 붙는다. 터미널이 아니거나 `--print`면 묻지 않고 보여 주기만 한다.
- `knowledge --stale <일>`: 조문이 미확인이거나 `verified_at`이 N일보다 오래된 의무 목록 (기본 365).
- 도움말·명령줄 오류는 한국어다 ("사용법:", "옵션:", "알 수 없는 옵션입니다: …"). 명령줄 오류는 종료 코드 2.

## 2. scan 옵션

| 옵션 | 기본 | 설명 |
|---|---|---|
| `--live <url>` | 없음 | 렌더링 검사. 이 URL과 같은 origin의 링크만 따라간다. 최대 20페이지. `playwright`·`@axe-core/playwright`가 필요하다 (선택 설치, 아래 6장) |
| `--browser <chrome\|msedge\|chromium>` | 자동 | `--live`에 쓸 브라우저. 주지 않으면 설치된 Chrome → Edge → Playwright Chromium 순서로 찾는다 (6장). `--live` 없이 쓰면 종료 코드 2 |
| `--no-session` | 꺼짐 | `vibe-signoff login`으로 저장한 로그인 세션을 쓰지 않는다 (1.2) |
| `--no-network` | 꺼짐 | OSV 조회 등 모든 외부 요청을 끈다. 외부 요청은 OSV 두 가지뿐이다: ① `POST /v1/querybatch` (패키지 이름·버전·생태계) ② 취약점이 있을 때 `GET /v1/vulns/{id}` (보내는 것은 취약점 id뿐, 같은 id는 한 번, 동시 8개까지, 심각도 확인용, 2026-12-05). (OSV에 보내는 패키지는 앱마다 찾은 `package-lock.json`에서 모은다: 앱 폴더에 있으면 그것, 없으면 가까운 위 폴더. 같은 이름@버전은 한 번만, 2026-12-05) `--live`의 대상 URL 접속은 예외. OSV에는 `package-lock.json`의 공개 레지스트리 패키지 **이름·버전·생태계만** 보내고(사용자 코드·파일 경로·프로젝트 이름은 보내지 않는다), 리포트에 "OSV에 패키지 이름·버전 N개를 조회했습니다" 한 줄을 남긴다. lock 파일이 없거나 조회에 실패하면 경고만 하고 의존성 검사는 N/A |
| `--ai` | 꺼짐 | LLM 의미 검사 (기획서 4.6). 켤 때 무엇을 보내는지 먼저 출력한다 |
| `--region <kr\|global>` | `kr` | 지역 기준 (쿠키 동의 등) |
| `--format <terminal\|json\|markdown\|html\|sarif>` | `terminal` | 리포트 형식. markdown은 PR 댓글·이슈용, html은 파일 하나로 여는 보고서(모든 값 이스케이프, 외부 리소스 없음), sarif는 GitHub 코드 스캐닝용 (report-schema.md 4장) |
| `--output <file>` | 표준 출력 | 리포트 저장 경로 |
| `--config <file>` | `<dir>/signoff.config.json` | 설정 파일 |

명령줄 옵션이 설정 파일보다 우선한다.

## 3. 설정 파일 `signoff.config.json`

zod로 검증한다. 모르는 키는 오류(종료 코드 2).

```jsonc
{
  "region": "kr",
  "audience": "public",            // 서비스 성격: "public"(기본) | "internal"(혼자·내부에서 쓰는 도구)
  "weightMode": "grade",          // "grade": 등급 가중치 10/5/3/1, "raw": L×I×P 값 그대로
  "factors": {                    // 의무별 L·I·P 덮어쓰기
    "ux/button-labels": { "L": 1, "I": 1, "P": 2 }
  },
  "disable": ["advertising/unsupported-claims"],  // 끈 의무는 N/A로 표시하고 이유를 남김
  "pages": {                      // 페이지 직접 지정 (가장 우선)
    "privacyPolicy": "https://example.notion.site/privacy",
    "terms": "/terms",
    "refundPolicy": "/refund",
    "visit": ["/#/plan", "/#/rates"]   // --live에서 추가로 방문할 같은 origin 주소 (판정용 페이지 종류는 아님)
  },
  "confirmations": {              // 반자동 항목을 사람이 확인한 결과
    "privacy/minimal-collection": "pass"
  },
  "ignorePaths": ["legacy/**"],
  "allowSecrets": ["docs/examples/**", "src/demo.ts:12"]   // 키 탐지 예외: "경로 glob" 또는 "경로:줄"
}
```

- `allowSecrets`: 키처럼 보이지만 키가 아닌 값의 예외 (2026-12-05). 코드에서는 그 줄 끝이나 **주석만 있는** 바로 윗줄에 `vibe-signoff-ignore`(예: `// vibe-signoff-ignore`, `.env`는 `# vibe-signoff-ignore`)를 써도 된다. 예외는 확실한 키·확인 필요 모두에 적용되고, 남용을 막기 위해 리포트 `notes`에 "키 탐지 예외 처리 N건 (주석 a건, 설정 b건)"을 항상 표시한다. 찾은 키를 서비스에 보내 유효한지 확인하는 기능은 없다 (비밀값 외부 전송 금지).

- `audience` (2026-12-05): `"internal"`이면 일반 사용자 대상 의무(지식 베이스에서 `audience: public`인 개인정보 10개와 `ux/terms-page`)를 N/A(`naReason: "audience"`)로 둔다. 원래 적용됐을 의무만 센다(적용 조건이 거짓이면 지금처럼 `trigger`). 보안·접근성은 그대로, 결제 SDK가 있으면 commerce·광고 의무도 그대로 적용한다. 리포트 맨 위에 "내부용으로 설정됨 — 개인정보·약관 의무 N개를 검사하지 않았습니다"를 항상 표시하고 JSON `options.audience`에 남긴다. 기본값은 `public`(지금과 같다).
- `pages.visit`: `--live`에서 추가로 방문할 주소 목록. 코드에서 조합하는 해시 주소(`` `#/${name}` ``)처럼 정적 분석으로 못 찾는 화면을 직접 적는다. 같은 origin만 열고, 해시 라우트(`#/…`)는 다른 화면으로 본다. `--live`로 1페이지만 방문했는데 해시 라우팅 흔적이 있으면 리포트에 이 설정을 안내한다.
- `pages` 값(`visit` 제외)은 `PageRoute { source: "config", kind }`로 들어간다 (`privacyPolicy` → `privacy`, `terms` → `terms`, `refundPolicy` → `refund`). **정적 흔적(`trace`) 판정보다 우선해 통과한다.** `--live`에서는 같은 origin 주소만 열고 응답으로 판정한다: 200 + 본문에 흔적 있음 통과, 200 + 흔적 없음 확인 필요(SPA 대비), 404·410 확실한 실패, 401·403·로그인 리다이렉트·5xx 확인 필요. 외부 URL은 열지 않고 통과하되 "설정으로 지정됨(미검증)"으로 표시한다 (`evidence-dsl.md` 3.5).
- `confirmations`는 `check: semi`이거나 치명(critical) 등급인 의무, 또는 `confirmable: true`인 의무에만 쓸 수 있다. 그 외 의무에 쓰면 경고만 하고 무시한다. `fail`이면 차단, `pass`면 통과로 확정된다. 상위 의무가 `pass`가 아니어서 `na`가 된 하위 의무(`depends_on`)의 값은 무시한다 ([docs/scoring.md](../scoring.md) 3장).

렌더링 검사 하나(axe, 키보드)가 실패해도 그 의무만 확인 필요로 두고 경고를 남긴 뒤 나머지 결과를 그대로 낸다. 종료 코드 2는 검사 자체를 할 수 없을 때만이다 (폴더 없음, 설정·지식 베이스 오류, 패키지·브라우저 없음, `--live` 시작 주소를 열 수 없음).

## 4. 종료 코드

| 코드 | 의미 |
|---|---|
| 0 | `ready`(배포 가능) 또는 `ready_with_fixes`(보완 후 배포 권장) |
| 1 | `needs_work`(보완 필요) 또는 `blocked`(배포 차단) |
| 2 | 실행 오류 (설정 파일 오류, 지식 베이스 스키마 오류, 폴더 없음 등) |
| 3 | `reference`(참고용): 지원 범위 밖 유형(모바일·데스크톱 앱 등, `services.yaml` `unsupported`)이라 판정하지 않음 |

지원 범위 밖 유형이면 리포트 맨 위에 "⚠️ 지원 범위 밖: 모바일 앱 (Expo)" 경고를 쓰고, 점수와 항목은 참고용으로만 보여 준다. 웹 기준 해결 방법(`fix`)은 표시하지 않는다 (예: React Native 이미지는 `alt`가 아니라 `accessibilityLabel`). 점수는 웹 기준으로 같은 식(차단 상한 없이)으로 계산하되, 터미널에는 "참고 점수 N / 100 (신뢰 낮음)", "영역별 (참고)"로 표시한다. JSON `score.total`은 그대로 둔다. CI에서 종료 코드 3을 성공으로 볼지는 사용하는 쪽이 정한다.

`checklist`, `fix`, `explain`, `knowledge`는 성공 시 0, 오류 시 2.

## 5. 출력 원칙

- 모든 메시지는 한국어. "위법·불법·위반입니다" 대신 "확인 필요", "~가 보이지 않습니다".
- 비밀값은 앞 4자 + `****`.
- 리포트 끝에 면책 문구: "이 결과는 자동으로 확인 가능한 항목의 통과 여부이며, 법률 자문이 아니고 법적·보안적 완전성을 보장하지 않습니다."

## 6. 렌더링 검사 준비 (`--live`)

`playwright`와 `@axe-core/playwright`는 **선택 설치**다 (optional peer dependency). 기본 설치에는 들어가지 않고, `--live`를 쓸 때만 불러온다.

- 패키지가 없으면: "`--live`에는 playwright와 @axe-core/playwright가 필요합니다. `npm i -D playwright @axe-core/playwright` 후 `npx playwright install chromium`을 실행하세요." → 종료 코드 2
- 브라우저: 설치된 **Chrome → Edge**(Playwright의 `channel` 기능) → **Playwright Chromium**(`npx playwright install chromium`으로 받은 것) 순서로 실행해 본다. 모두 안 되면: "렌더링에 쓸 브라우저를 찾지 못했습니다. Chrome이나 Edge를 설치하거나 `npx playwright install chromium`을 실행하세요 (--browser로 고를 수 있습니다)." → 종료 코드 2
- `--browser chrome|msedge|chromium`: 그 브라우저만 쓴다. 실행하지 못하면 "Chrome을(를) 실행하지 못했습니다. …" → 종료 코드 2
- `--live` URL은 `http:` 또는 `https:`여야 한다. 아니면 종료 코드 2.

