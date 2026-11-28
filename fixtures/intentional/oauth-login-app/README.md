# oauth-login-app (소셜 로그인만 있는 앱)

Next.js app router + Supabase Google 로그인으로 만든 북클럽 서비스. **입력란(`<input>`)이 하나도 없지만 로그인 기능이 있는** 앱이다.
실제 프로젝트(SleepCoach)에서 "개인정보: 해당 없음"으로 나온 문제를 재현한다. N/A는 "문제없음"처럼 읽혀서 위험하다.

## 심은 문제

| # | 문제 | 위치 | 걸려야 하는 의무 |
|---|---|---|---|
| 1 | 소셜 로그인으로 이용자 정보(이메일·이름 등)를 받는데 처리방침이 없음. 폼이 없어 개인정보 수집을 정적으로 확정할 수 없음 | `app/login/page.tsx` (`supabase.auth.signInWithOAuth`), `@supabase/ssr` | `privacy/policy-page` → **확인 필요** (차단 아님: 인증 신호만으로는 확실하지 않다) |
| 2 | 같은 이유 | — | `privacy/consent-checkbox`, `privacy/minimal-collection` → 확인 필요 |
| 3 | 처리방침이 확인되지 않음 | — | `privacy/policy-contents` → N/A (`depends_on`) |

## 일부러 넣은 "통과해야 하는" 요소

- 약관 페이지와 푸터 링크 → `ux/terms-page` 통과.
- Supabase를 쓰지만 마이그레이션 SQL도 `.from()` 호출도 없음(인증만 사용) → `security/db-access` 통과 (T86).
- 버튼 문구 "Google로 시작하기" → 통과.
