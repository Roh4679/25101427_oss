# subfolder-app (하위 폴더 앱)

Next.js app router 앱이 저장소 루트가 아니라 **`web/` 안에** 있는 동네 클래스 예약 서비스. 하위 폴더 앱 인식(2026-12-05)을 확인하는 fixture다.
루트로 검사해도 `web/`을 앱으로 찾아 프레임워크 `next-app`, 라우트, 서비스 의존성을 `web/` 기준으로 읽어야 한다.
(실사용에서 앱이 `web/` 안에 있어 framework unknown·라우트 0개·OSV 건너뜀이 나온 문제의 재현. 실제 프로젝트 코드는 쓰지 않고 새로 만든 가짜 앱이다.)

## 심은 문제

| # | 문제 | 위치 | 걸려야 하는 의무 |
|---|---|---|---|
| 1 | 선택 동의(마케팅 수신)가 `useState(true)`로 미리 체크됨 | `web/app/signup/page.tsx` | `privacy/consent-checkbox` → **차단** |
| 2 | Supabase(해외 서버 가능)를 쓰는데 처리방침에 국외 이전 안내가 없음 | `web/package.json`, `web/app/privacy/page.tsx` | `privacy/overseas-transfer` → 확인 필요 |
| 3 | 처리방침에 "처리의 위탁 및 국외 이전" 항목이 없음 (2와 같은 원인) | `web/app/privacy/page.tsx` | `privacy/policy-contents` → 확인 필요 |

예상 판정: ⛔ 차단 59점 (차단 사유 `privacy/consent-checkbox` 하나). 정답 초안은 `expected.draft.json` (사용자 확정 전).

## 일부러 넣은 "통과해야 하는" 요소

- 처리방침(`web/app/privacy/page.tsx`)·약관(`web/app/terms/page.tsx`) 페이지와 푸터 링크 → 루트에서 검사해도 페이지로 찾아야 한다 (`privacy/policy-page`, `ux/terms-page` 통과).
- 필수 동의 체크박스 있음.
- 루트에는 `README.md`와 `.gitignore`만 있다. 루트 `package.json`이 없어도 앱을 찾아야 한다.
