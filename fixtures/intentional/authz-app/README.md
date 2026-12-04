# authz-app (권한 검사 재현용)

Next.js app router + Supabase + Firebase로 만든 주문 관리 서비스. 권한 검사(2026-12-04) 항목마다 문제를 하나씩 심었다.
도구는 실제 DB에 접속하지 않고 SQL·규칙·코드만 본다. 개인정보 폼·결제는 넣지 않아 다른 의무와 섞이지 않게 했다.

| # | 심은 문제 | 위치 | 기대 결과 |
|---|---|---|---|
| 1 | 로그인만 확인하는 수정 정책 (`for update to authenticated using (true)`) | `supabase/migrations/0001_orders.sql:11` | `security/authz-owner-check` 실패 → 차단 |
| 2 | 로그인만 확인하는 조회 정책 (`using (auth.uid() is not null)`) | 같은 파일 15줄 | `security/authz-login-only` 확인 필요 |
| 3 | 공개 버킷 `receipts` (`storage.buckets` `public = true`) | 같은 파일 23줄 | `security/public-storage` 확인 필요 |
| 4 | 호출한 사람을 확인하지 않는 `security definer` 함수 `delete_order` | 같은 파일 26줄 | `security/privileged-functions` 확인 필요 |
| 5 | Firebase `allow write: if request.auth != null` (`/notes`) | `firestore.rules:7` | `security/authz-owner-check` 실패 → 차단 |
| 6 | Firebase 수정 규칙이 기존 작성자만 확인 (`/posts`, 작성자 필드 바꿔치기) | `firestore.rules:13` | `security/authz-login-only` 확인 필요 |
| 7 | 관리자 API(`service_role` 사용)가 로그인만 보고 관리자 여부는 확인하지 않음 | `app/api/admin/users/route.ts` | `security/admin-api` 확인 필요 |
| 8 | `[id]` API가 로그인만 확인하고 주문 소유자는 확인하지 않음 | `app/api/orders/[id]/route.ts` | `security/idor` 확인 필요 |

로그인 신호 (2026-12-04 보강 뒤): `auth.uid()` 정책, `request.auth` 규칙, `supabase.auth.getUser()`는 **약한** 로그인 신호다.
개인정보 입력 폼은 없으므로 `privacy/policy-page`, `privacy/consent-checkbox`, `privacy/minimal-collection`은
"로그인 기능은 있지만 입력란을 찾지 못했습니다" **확인 필요**가 되고(차단 아님), `ux/terms-page`는 적용되어 약관 페이지(`app/terms`)로 통과한다.
`privacy/account-deletion`은 로그인 세션으로 검사하지 않았으므로 N/A. 판정은 ⛔ 차단 59점 (차단 사유는 `security/authz-owner-check` 하나).

일부러 넣은 "통과해야 하는" 요소:

| 요소 | 위치 | 확인하는 것 |
|---|---|---|
| 본인 주문만 추가 (`with check (auth.uid() = user_id)`) | `0001_orders.sql:19` | 소유자 조건은 로그인만 확인으로 보지 않는다 |
| 가입 트리거 함수 (`returns trigger ... security definer`) | `0001_orders.sql:32` | RPC로 부를 수 없는 트리거 함수는 제외 |
| 작성자 비교 읽기 규칙, 새 값까지 보는 추가 규칙 | `firestore.rules` | 소유자 비교는 통과 |
| RLS를 켠 테이블 | `0001_orders.sql:8` | `security/db-access` 통과 |
