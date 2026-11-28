# oauth-login-app (소셜 로그인만 있는 앱)

인증 신호 강도 (사용자 결정 2026-11-29): 로그인·가입 **함수 호출**은 강한 신호(개인정보 수집 확정), 인증 **라이브러리 설치나 Login 이름만** 있으면 약한 신호(확인 필요).

Next.js app router + Supabase Google 로그인으로 만든 북클럽 서비스. **입력란(`<input>`)이 하나도 없지만 로그인 기능이 있는** 앱이다.
실제 프로젝트(SleepCoach)에서 "개인정보: 해당 없음"으로 나온 문제를 재현한다. N/A는 "문제없음"처럼 읽혀서 위험하다.

## 심은 문제

| # | 문제 | 위치 | 걸려야 하는 의무 |
|---|---|---|---|
| 1 | 소셜 로그인으로 이용자 정보(최소 이메일·식별자)를 받는데 처리방침이 없음 | `app/login/page.tsx` (`supabase.auth.signInWithOAuth` = 강한 인증 신호) | 개인정보 수집 확정 → `privacy/policy-page` **차단** (흔적 없음 = 확실한 부재) |
| 2 | 입력 폼이 없어 동의 절차를 확인할 수 없음 | — | `privacy/consent-checkbox` → 확인 필요 (차단 아님) |
| 2b | 화면에 보이는 수집 항목이 없음 | — | `privacy/minimal-collection` → 통과 |
| 3 | 처리방침이 확인되지 않음 | — | `privacy/policy-contents` → N/A (`depends_on`) |

## 일부러 넣은 "통과해야 하는" 요소

- 약관 페이지와 푸터 링크 → `ux/terms-page` 통과.
- Supabase를 쓰지만 마이그레이션 SQL도 `.from()` 호출도 없음(인증만 사용) → `security/db-access` 통과 (T86).
- 버튼 문구 "Google로 시작하기" → 통과.
