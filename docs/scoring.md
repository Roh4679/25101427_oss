# 점수 모델

`src/score/`가 구현하는 규칙의 **단일 기준**이다. 다른 문서는 이 문서를 가리키기만 한다. 가중치 산정 근거(L×I×P)는 기획서 5.1·5.2를 따른다.

## 1. 원칙

> **치명 항목은 근거가 확실할 때만 자동 차단한다.**

- 확실한 부재: 의무별로 정의된 흔적 패턴(`trace`)이 프로젝트 전체(`--live`면 렌더링한 페이지 포함)에 없음 → 실패, 차단
- 불확실함: 흔적은 있는데 장치(페이지, 고지 문구 등)를 다 확인하지 못함 → 확인 필요(0.5), 차단하지 않음
- 사람이 확인한 결과(`confirmations`)가 있으면 그것이 가장 우선한다

기획서 6.8의 "페이지 완화 규칙"은 이 원칙의 한 경우다. 흔적은 있는데 정적 분석으로 페이지를 못 찾은 것은 불확실한 실패로 본다.

## 2. 입력

평가기(`src/knowledge/`)가 의무마다 내는 값 (`evidence-dsl.md` 3.2):

```ts
{ id, applicable, outcome: "pass" | "partial" | "unknown" | "fail", score, certain: boolean, reasons, findings }
```

`certain`은 `outcome`이 `pass`가 아닐 때만 의미가 있다. 정하는 규칙은 `evidence-dsl.md` 3.3.

## 3. 계산 순서

1. **N/A**: trigger 거짓, 설정 `disable`, live 전용 의무를 정적 모드로 실행 → `na`. 계산에서 뺀다. (하위 의무의 N/A는 5번에서 정한다)
   - live 전용 의무: 모든 증거에 `mode: live`가 붙은 의무.
   - 이유가 여럿이면 `disabled` > `mode` > `trigger` 순으로 하나만 적는다. 이미 `na`인 하위 의무는 5번에서도 원래 이유를 유지한다.
2. **위험도·등급·가중치**: `risk = L×I×P`.

   | risk | grade | 가중치 (`grade` 모드) |
   |---|---|---|
   | 18 이상 | critical | 10 |
   | 12 ~ 17 | high | 5 |
   | 6 ~ 11 | medium | 3 |
   | 5 이하 | low | 1 |

   `weightMode: raw`면 가중치 = risk.
3. **상태와 항목 점수**

   critical이 아닌 항목:

   | outcome | auto | semi |
   |---|---|---|
   | pass | `pass` 1 | `pass` 1 |
   | partial | `partial` s | `needs_review` s |
   | unknown | `needs_review` 0.5 | `needs_review` 0.5 |
   | fail | `fail` 0 | `needs_review` 0.5 |

   critical 항목 (auto·semi 공통):

   | outcome | 상태 |
   |---|---|
   | pass | `pass` 1 |
   | fail·partial·unknown + `certain: true` | `fail` 0 → **차단** |
   | fail·partial·unknown + `certain: false` | `needs_review` 0.5, `mitigated: true` |

   치명 항목은 부분 통과 비율(예: 사업자 정보 4개 중 2개)을 점수로 쓰지 않는다. 확실하면 0, 아니면 0.5다.

4. **확인 반영**: `confirmations[id]`가 `pass`면 `pass` 1, `fail`이면 `fail` 0. `confirmed: true`. 쓸 수 있는 의무는 `check: semi`이거나 grade가 critical인 의무, 그리고 YAML에 `confirmable: true`가 있는 의무다 (예: `security/rls-open-write` — SQL로 확인되면 실패지만, 의도한 공개 쓰기는 사람이 풀 수 있다). 그 밖의 의무에 쓰면 경고하고 무시한다.
5. **의존 반영**: `depends_on`이 있는 의무는 상위 의무의 최종 상태(4번까지 반영)가 `pass`가 아니면 `na`(`naReason: "dependency"`)로 바꾼다. 상위 의무부터 차례로 처리한다. 하위 의무의 `confirmations`는 이때 무시한다. 상위 최종 상태가 `fail`이면 적용 조건이 참인 하위 의무의 `parent_hint`를 상위 Finding의 `policyTodo`에 붙인다 (점수 영향 없음, evidence-dsl.md 3.4).
6. **총점**: `floor(Σ(가중치 × 점수) / Σ(가중치) × 100)`. 적용 항목이 없으면 100.
7. **차단**: critical이면서 상태가 `fail`인 의무가 하나라도 있으면 `blocked`, 총점 = `min(총점, 59)`. 차단을 일으킨 id를 `blockers`에 넣는다.
8. **판정**: 차단이 아니면 90 이상 `ready`, 70 ~ 89 `ready_with_fixes`, 70 미만 `needs_work`.
9. **영역 점수**: 6번과 **같은 식, 같은 내림**을 영역별로 적용한다. 적용 항목이 없는 영역은 `null`. 차단 상한(59)은 총점에만 적용한다.

### 내림을 쓰는 이유

반올림하면 89.5점이 90점(`ready`)이 되고, 69.5점이 70점(`ready_with_fixes`)이 된다. 판정 경계에서 점수를 올려 주지 않으려고 총점과 영역 점수 모두 내림을 쓴다. 따라서 화면에 보이는 점수와 판정은 항상 일치한다.

## 4. 치명 항목별 동작

`certain`은 평가기가 정한다 (`evidence-dsl.md` 3.3). 흔적 패턴은 지식 베이스 YAML의 `trace` 필드다.

| 의무 | 흔적 패턴(`trace`) | 흔적 없음 | 흔적 있음 + 장치 확인 안 됨 | 통과 |
|---|---|---|---|---|
| `privacy/policy-page` | "개인정보처리방침", "privacy policy" | 차단 | 확인 필요 | 페이지 또는 그 텍스트의 링크(외부 포함) |
| `commerce/refund-policy` | "청약철회", "환불정책", "환불규정", "환불안내", "취소·환불", "교환·반품", "교환/반품", "반품안내" ("환불" 단독은 아님) | 차단 | 확인 필요 | 환불 페이지, 또는 페이지 본문·푸터에 흔적 (전용 페이지 불필요) |
| `commerce/business-info` | "사업자등록번호", "통신판매업", 사업자등록번호 형식 | 차단 | 확인 필요 | 상호·대표자·사업자등록번호·통신판매업 4개 모두 |
| `security/*`, `privacy/consent-checkbox` | 없음 (관찰된 사실로 판정) | — | — | 실패하면 항상 확실 → 차단 |

`--live` 모드라도 흔적이 하나라도 있으면 차단하지 않는다. 크롤링하지 못한 화면(로그인 뒤 결제 화면 등)에 고지가 있을 수 있기 때문이다. 정적 코드에 흔적이 남아 있으면 렌더링 결과에 없어도 "확인 필요"다.

설정 파일 `pages`에 지정한 페이지는 흔적 판정보다 우선해 통과한다 (`evidence-dsl.md` 3.5). 흔적 패턴 비교에도 띄어쓰기 정규화가 적용된다.

차단 메시지에는 해결 방법을 함께 적는다: 고지를 추가하거나, 이미 다른 곳에 있으면 `signoff.config.json`의 `pages`에 주소를 지정하거나, 직접 확인한 뒤 `confirmations`에 `pass`를 적는다.

## 5. 필수 테스트 케이스 (`src/score/*.test.ts`, `src/knowledge/*.test.ts`, 3단계에서 작성)

**확실성 기준 — 환불 정책** (결제 SDK 있음)

| # | 입력 | 기대 결과 |
|---|---|---|
| T1 | 흔적 전체에 없음 (정적) | `fail` 0, `blocked` |
| T2 | 결제 컴포넌트에만 "청약철회" (페이지·푸터 아님, 정적) | `needs_review` 0.5, `mitigated`, 차단 없음 |
| T3 | T2 + `--live`, 렌더링한 페이지엔 흔적 없음 (결제 화면이 로그인 뒤) | `needs_review` 0.5, 차단 없음 |
| T4 | `--live`, 렌더링한 페이지와 코드 어디에도 흔적 없음 | `fail`, `blocked` |
| T5 | 전용 페이지 없이 약관 페이지 본문에 "청약철회" | `pass` |
| T6 | 푸터에 "환불 정책" 문구 | `pass` |
| T7 | `/refund` 전용 페이지 | `pass` |
| T8 | "환불은 고객센터로 문의" 만 있음 (흔적 아님) | `fail`, `blocked` |

**확실성 기준 — 사업자 정보** (결제 SDK 있음)

| # | 입력 | 기대 결과 |
|---|---|---|
| T9 | 4항목 모두 없음 | `needs_review` 0.5, 차단 없음 (2026-12-05 키워드 증거 상한 T183, 전에는 `fail`·`blocked`) |
| T10 | "상호", "대표"만 있음 (흔적 없음) | `needs_review`, 차단 없음 (T183, 전에는 `fail`·`blocked`) |
| T11 | "사업자등록번호"만 있음 (흔적 있음, 1/4) | `needs_review` 0.5 (비율 0.25가 아님), 차단 없음 |
| T12 | `123-45-67890` 형식 번호 + 상호 + 대표자 (3/4) | `needs_review` 0.5 |
| T13 | 4항목 모두 | `pass` |

**확실성 기준 — 처리방침** (개인정보 폼 있음)

| # | 입력 | 기대 결과 |
|---|---|---|
| T14 | 흔적 전체에 없음 | `fail`, `blocked` |
| T15 | 동의 체크박스 라벨 "개인정보 수집·이용 동의"만 있음 (흔적 아님) | `fail`, `blocked` (fixture `consent-label-app`) |
| T16 | 체크박스 라벨 "개인정보처리방침에 동의합니다"만 있고 페이지·링크 없음 | `needs_review` 0.5, 차단 없음 |
| T17 | 푸터에 "개인정보처리방침" 노션 외부 링크 | `pass` |
| T18 | `/privacy` 페이지가 있고 링크 텍스트는 "Privacy"뿐 (흔적 문구 없음) | `pass` (페이지가 맞으면 흔적이 없어도 확실한 실패가 아님) |

**사람 확인, 해당 없음, 비치명 항목**

| # | 입력 | 기대 결과 |
|---|---|---|
| T19 | T2 + `confirmations: fail` | `fail` 0, `confirmed`, `blocked` |
| T20 | T1 + `confirmations: pass` | `pass` 1, `confirmed`, 차단 없음 |
| T21 | 결제 SDK 없음 | 환불·사업자 정보 모두 `na`, 분모에서 빠짐 |
| T22 | 비치명 auto 항목 정적 페이지 미탐 (`ux/terms-page`) | `fail` 0, 차단 없음 |
| T23 | `confirmations`를 비치명 auto 항목에 씀 | 경고, 무시 |
| T24 | 치명 항목인데 `page_exists`를 쓰면서 `trace`가 없는 YAML | 지식 베이스 로더 스키마 오류 (종료 코드 2) |

**`all_text` 범위**

| # | 입력 | 기대 결과 |
|---|---|---|
| T25 | 흔적이 최상위 `docs/`·`README.md`·`*.test.tsx`·코드 주석에만 있음 | 흔적 없음으로 판정 |
| T26 | 흔적이 `app/docs/refund/page.tsx`, `locales/ko.json` 값, 문자열 상수에 있음 | 흔적 있음으로 판정 |

**점수·판정 경계**

| # | 입력 | 기대 결과 |
|---|---|---|
| T27 | 가중 평균 89.9 | 89, `ready_with_fixes` |
| T28 | 가중 평균 90.0 | 90, `ready` |
| T29 | 가중 평균 69.9 / 70.0 | 69 `needs_work` / 70 `ready_with_fixes` |
| T30 | 차단 + 가중 평균 92 | 59, `blocked` |
| T31 | 차단 + 가중 평균 40 | 40, `blocked` |
| T32 | 영역 가중 평균 79.6 | 영역 점수 79 |
| T33 | 적용 항목 0개인 영역 | `null` |
| T34 | `weightMode: raw` | 가중치 = risk |
| T35 | 종료 코드 | `ready`·`ready_with_fixes` → 0, `needs_work`·`blocked` → 1 |

**하위 의무 (`depends_on`)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T36 | 처리방침 `fail` | `policy-contents`, `analytics-disclosure`, `cookie-consent` 등 하위 의무 `na` (`naReason: dependency`), 분모에서 빠짐 (fixture `consent-label-app`, `signup-app`) |
| T37 | 처리방침 `needs_review` (흔적만 있음) | 하위 의무 `na` |
| T38 | 처리방침 `pass`, 필수 항목 일부 없음 | `policy-contents` 정상 평가 → `needs_review` s |
| T39 | 처리방침 `needs_review` + `confirmations: pass` | 상위 `pass` → 하위 정상 평가 |
| T40 | 처리방침 `na` (개인정보 수집 안 함) | 하위 의무 `na` |
| T41 | 하위 의무에 `confirmations` | 상위가 `pass`가 아니면 무시 (`na` 유지) |
| T42 | `depends_on` 대상 id 없음 / 순환 | 지식 베이스 로더 스키마 오류 (종료 코드 2) |

**환불 흔적 추가 패턴** (결제 SDK 있음, 정적, 흔적이 결제 컴포넌트에만 있음)

| # | 입력 | 기대 결과 |
|---|---|---|
| T43 | "교환·반품 안내" / "교환/반품" / "반품 안내" / "취소·환불" / "환불 안내" 중 하나 | 흔적 있음 → `needs_review`, 차단 없음 |
| T44 | T8 (흔적 없음) 차단 시 메시지 | "청약철회(환불) 기간·방법 안내가 보이지 않습니다." + `pages.refundPolicy` 지정, `confirmations: pass` 안내 포함 |

**설정 파일 `pages` 우선순위**

| # | 입력 | 기대 결과 |
|---|---|---|
| T45 | `pages.privacyPolicy` = 노션 URL, 프로젝트에 처리방침 흔적 없음 (정적) | `privacy/policy-page` `pass` (흔적 판정보다 우선), `configPage.verified: false`, "설정으로 지정됨(미검증)" 표시 |
| T46 | T45의 하위 의무 `policy-contents` (정적, 외부 본문 못 읽음) | `unknown` → `needs_review` 0.5 |
| T47 | `pages.refundPolicy` = "/refund", 흔적 없음 (정적) | `commerce/refund-policy` `pass`, `configPage.verified: false` |
| T48 | T47 + `--live`, "/refund"가 같은 origin에서 404 (410도 같음) | `fail`, 확실 → 차단, `blockers`에 포함, 메시지 "설정에 지정한 페이지가 없습니다 (404)" |
| T49 | T47 + `--live`, "/refund"가 200이고 렌더링 본문에 "환불 정책" | `pass`, `configPage { verified: true, httpStatus: 200 }`, 렌더링 본문이 `pages[].text`에 들어감 |
| T49a | T47 + `--live`, SPA라 "/refund"가 200이지만 본문이 홈 화면(흔적 없음) | `needs_review` 0.5, `mitigated: true`, 차단 없음, `configPage.verified: false` |
| T49b | `pages.terms` = "/terms", `--live` 200, 본문에 "이용약관" | `ux/terms-page` `pass` |
| T49c | `pages`로 지정 가능한 의무의 YAML에 `trace` 없음 | 지식 베이스 로더 스키마 오류 (종료 코드 2) |
| T50 | `--live` + `pages.privacyPolicy`가 다른 origin(노션) | 열지 않음, `pass`, "설정으로 지정됨(미검증)" 표시 |
| T50a | T47 + `--live`, "/refund"가 401 또는 403 | `needs_review` 0.5, `mitigated: true`, 차단 없음 |
| T50b | T47 + `--live`, "/refund"가 "/login"으로 리다이렉트되고 비밀번호 입력란 있음 | `needs_review`, 차단 없음 |
| T50c | T47 + `--live`, "/refund"가 "/refund/"로 리다이렉트된 뒤 200 | `pass` (로그인 리다이렉트 아님) |
| T50d | T47 + `--live`, "/refund"가 500 또는 시간 초과 | `needs_review`, 차단 없음 |
| T50e | T48 + `confirmations: { "commerce/refund-policy": "pass" }` | `pass`, `confirmed: true` (확인이 응답 판정보다 우선) |

**흔적 매칭의 띄어쓰기 정규화**

| # | 입력 | 기대 결과 |
|---|---|---|
| T51 | 링크가 아닌 체크박스 라벨 "개인정보 처리방침에 동의합니다" | 흔적 "개인정보처리방침"과 맞음 → `needs_review` (차단 아님) |
| T51b | 푸터 링크 텍스트 "개인정보 처리방침" (href 대상 페이지 해석 실패) | `page_exists`의 `link_text` 비교에도 정규화 적용 → `pass` |
| T52 | 텍스트 "개인정보  처리 방침" (공백 여러 개, NBSP 포함) | 흔적 있음 |
| T53 | 결제 컴포넌트에 "환불 정책" | 흔적 있음 → `needs_review` |
| T54 | 텍스트 "교환 · 반품" (가운뎃점 앞뒤 공백) | 흔적 "교환·반품"과 맞음 |

**상위 실패 시 처리방침 포함 항목 안내 (`parent_hint` → `policyTodo`)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T55 | 처리방침 `fail`, GA 사용, 개인정보 폼 있음 (fixture `signup-app`) | 처리방침 Finding의 `policyTodo`에 수집 항목(폼 필드 종류)·분석 도구(ga4)·쿠키 사용과 거부 방법이 지식 베이스 순서로 들어감. 하위 의무는 `na` 그대로, 점수 56·`blocked` 변화 없음 |
| T56 | 처리방침 `fail`, `overseas_services` = [Supabase, OpenAI, Supabase] | `policyTodo`에 "해외 서버로 이전될 수 있음: Supabase, OpenAI" (중복 없이 ", "로 연결) |
| T57 | 처리방침 `fail`, 분석 툴·해외 서비스 없음 (fixture `consent-label-app`) | `policyTodo`에 수집 항목(이메일·비밀번호)만. 분석·국외 이전·쿠키 항목 없음 |
| T57a | 처리방침 `fail`, 폼 없이 회원가입 API만 있음 (`personal_forms` = []) | "수집 항목" 줄은 빠지고 분석 도구·쿠키 항목만 |
| T58 | 처리방침 `needs_review` (흔적만 있음) | `policyTodo` 없음 |
| T59 | 처리방침 `fail` + `confirmations: pass` | 상위 `pass` → `policyTodo` 없음, 하위 정상 평가 |
| T56a | 대응표(`services.yaml`)에 없는 패키지만 있음 | `overseas_services` = [] → `privacy/overseas-transfer` `na` (trigger) |
| T56b | `services.yaml` 스키마 오류 (서비스 이름 없음 등) | 종료 코드 2 |
| T60 | `parent_hint`의 `{키}`가 facts.md에 없는 Fact | 지식 베이스 로더 스키마 오류 (종료 코드 2) |

**동의 전 쿠키 분리 (`privacy/cookie-before-consent`, 6단계)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T61 | `--live`, GA 사용, 처리방침 없음, 동의 전 `_ga` 쿠키 설정 | `privacy/cookie-before-consent` 평가됨 (`depends_on` 없음). `privacy/cookie-consent`는 `na` (dependency) |
| T62 | 정적 모드, GA 사용 | `privacy/cookie-before-consent` `na` (`naReason: mode`) |
| T63 | `--live`, 동의 전 추적 쿠키 없음 | `pass` |

**키 노출과 git 추적 (`security/secret-exposure`, 5단계, facts.md 6장)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T64 | `.env`가 `gitignored`, `git_tracked`에 없음 | `pass` |
| T65 | `.env`가 `gitignored`인데 `git_tracked`에 있음 (강제 추가) | `fail`, 차단 (`env_files_exposed` reason `tracked`) |
| T66 | `.env`가 있고 `.gitignore`가 없음 | `fail`, 차단 (reason `not_ignored`) |
| T67 | `.env.example`만 있고 무시되지 않음 | `pass` (`env_files`에서 제외) |
| T68 | 무시된 `.env`에 `NEXT_PUBLIC_OPENAI_API_KEY=sk-...` | `fail`, 차단 (`public_env`) |
| T69 | 무시된 `.env`에 `VITE_STRIPE_SECRET_KEY=sk_live_...` | `fail`, 차단 (`public_env`) |
| T70 | `src/api.ts`에 `"sk-proj-..."` 문자열 | `fail`, 차단 (`hardcoded`), 출력에는 `sk-p****`만 |
| T71 | `NEXT_PUBLIC_SUPABASE_ANON_KEY` 사용 | `pass` (공개용 키) |
| T72 | git 미설치 또는 저장소 아님, `.gitignore`에 `.env*` | `git_tracked` Fact 없음, `gitignored`는 `.gitignore` 해석으로 → `pass` |
| T73 | fixture `clean-app`을 준비 (임시 폴더 + git, `.gitignore`가 `.env`를 무시) | `.env`가 추적되지 않음 → 키 노출 `pass`, 정답지 변화 없음 |
| T74 | fixture `leaky-keys-app`을 준비 (`.gitignore` 없음) | `.env`가 커밋됨 → reason `tracked` → 차단 |
| T75 | `.gitignore`의 부정 패턴 `.env*` + `!.env.example` | `.env.local`은 `gitignored`, `.env.example`은 아님 |

**실제 git으로 확인하는 테스트** (`src/adapters/git.test.ts`, 5단계). 목(mock)을 쓰지 않는다. 테스트마다 임시 디렉터리에서 `git init` → 파일 작성 → `git add` → `git commit`(테스트용 `user.name`·`user.email`을 `-c`로 지정)을 실제로 실행한 뒤 어댑터를 돌린다. git이 없는 환경이면 이 묶음은 건너뛰고 이유를 출력한다 (CI에는 git이 있어야 한다).

| # | 저장소 상태 | 기대 결과 |
|---|---|---|
| T76 | `.gitignore`에 `.env` → `git add -f .env` → commit (추적된 .env) | `git_tracked`에 `.env`, `gitignored`에도 `.env` → `env_files_exposed` reason `tracked` → 차단 |
| T77 | `.gitignore`에 `.env`, `.env`는 add하지 않음 → commit (ignore된 .env) | `git_tracked`에 없음, `gitignored`에 있음 → 정상 |
| T78 | `.gitignore` 없음, `.env`는 add하지 않음 → 다른 파일만 commit (ignore 안 됐지만 추적 안 된 .env) | `git_tracked`에 없음, `gitignored`에 없음 → reason `not_ignored` → 차단 |
| T79 | T77과 같지만 스캔 루트가 저장소 하위 폴더 | 경로가 스캔 루트 기준으로 바뀌어 같은 결과 |

**DB 접근 권한 (`security/db-access`, 5단계)** — 치명(2·3·3), `trace` 없음 → 관찰된 사실로 판정

| # | 입력 | 기대 결과 |
|---|---|---|
| T80 | 마이그레이션 SQL에 `create table public.posts`, RLS 활성화 없음 | `fail` 확실 → 차단, 위치는 `create table` 줄 |
| T81 | SQL에 테이블 + `enable row level security` + 정책 (fixture `clean-app`) | `pass` |
| T82 | 마이그레이션 SQL 없음, 코드에서 `supabase.from("posts")` 사용 | `needs_review` 0.5, `mitigated`, 차단 없음. 메시지 "Supabase 대시보드에서 테이블의 RLS가 켜져 있는지 확인하세요" |
| T83 | 클라이언트 파일(`"use client"`)에서 `SUPABASE_SERVICE_ROLE_KEY` 사용 | `fail` 확실 → 차단 |
| T84 | `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY` 변수 이름 | `fail` → 차단 |
| T85 | 서버 파일(`app/api/x/route.ts`)에서 `SUPABASE_SERVICE_ROLE_KEY` 사용 | `pass` |
| T86 | SQL 없음, `.from()` 없음 (인증만 사용) | `pass` |
| T87 | 첫 마이그레이션은 RLS 없음, 다음 파일에서 `enable row level security` | `pass` |
| T88 | `enable` 뒤 다른 파일에서 `disable row level security` | `fail` → 차단 |
| T89 | `firestore.rules`에 `allow read, write: if true;` | `fail` → 차단 |

RLS만 켜고 정책이 없는 테이블은 아무도 접근할 수 없어 안전하므로 `pass`로 본다 (정책 유무는 따로 보지 않는다).

**공개용 키 이름 허용 목록과 비밀값 판단 (`security/secret-exposure`)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T90 | `NEXT_PUBLIC_FIREBASE_API_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY` | 비밀값 아님 (오탐 수정) → `pass` |
| T91 | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | 비밀값 아님, `public_keys_needing_restriction`에 기록 |
| T92 | `FIREBASE_PRIVATE_KEY`, `DATABASE_URL` (서버 변수) / `VITE_PRIVATE_KEY` | `env_file` / `public_env` → 차단 |
| T93 | 이름과 무관하게 값이 `postgres://아이디:비밀번호@호스트` (`.env`의 `NEXT_PUBLIC_CONN`, 코드 문자열) | `public_env`·`hardcoded` → 차단 |
| T94 | `https://api.example.com/v1`, `mailto:help@example.com` | 비밀값 아님 |
| T95 | T91만 있음 | 키 노출 `needs_review` 0.5, `mitigated`, 차단 없음. "허용 도메인(HTTP 리퍼러)과 API 제한을 설정했는지 확인하세요" |

**`using (true)` 정책 (Supabase)** — RLS만 켜고 정책이 없는 테이블은 `pass` (T81)

| # | 입력 | 기대 결과 |
|---|---|---|
| T96 | `create policy ... for select using (true)` | `security/db-access` `needs_review` 0.5 (치명이지만 확실하지 않음 → 차단 없음). "누구나 읽거나 추가할 수 있는 정책" 안내 |
| T97 | `for insert with check (true)` | T96과 같음 |
| T98 | `for update using (true)` / `for delete using (true)` | `security/rls-open-write`(치명, auto) `fail` 0 → 차단 (2026-12-04 높음에서 올림). 메시지에 `confirmations: pass` 안내. `security/db-access`는 영향 없음 |
| T99 | `for`가 없는 정책 (`all`) + `using (true)` | `security/rls-open-write` `fail` 0 |
| T99a | T98 + `confirmations: { "security/rls-open-write": "pass" }` | `pass`, `confirmed` (auto지만 `confirmable: true`), 경고 없음 |
| T100 | `using (auth.uid() = id)` (fixture `clean-app`), 주석 속 `using (true)`, 다른 스키마 | 열린 정책 아님 → `pass` |

**렌더링 모드 (`--live`, 6단계)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T101 | 정적 모드 | 렌더링 의무 4개(`privacy/cookie-before-consent`, `accessibility/color-contrast`, `accessibility/keyboard-form`, `accessibility/axe-summary`) `na` (`naReason: mode`) |
| T102 | `--live`, 첫 페이지가 아무것도 누르기 전에 `_ga` 쿠키를 설정 | `privacy/cookie-before-consent` `fail` (높음, 차단 없음) |
| T103 | `--live`, 대비가 낮은 글자 | `accessibility/color-contrast` `fail`, 위치는 URL |
| T104 | `--live`, `tabindex="-1"`인 입력란이 있는 폼 / 모든 입력란에 Tab으로 닿는 폼 | `accessibility/keyboard-form` 1/2 → `partial` 0.5 |
| T105 | `--live`, 다른 origin 링크 | 열지 않는다 (요청 없음) |
| T106 | `--live`, 같은 origin 링크 25개 | 최대 20페이지만 연다 |
| T107 | `playwright` 미설치 | 설치 안내, 종료 코드 2 |
| T108 | `--live`로 연 페이지 본문에만 "청약철회" | 흔적·본문으로 인정 (`all_text`에 `live` 조각) |
| T109 | `--live` 시작 주소가 404이거나 연결되지 않음 | "--live 시작 주소를 열 수 없습니다" 오류, 종료 코드 2 (렌더링 항목을 통과로 두지 않는다) |
| T110 | `--region kr`, 동의 전 `_ga` 쿠키 | `privacy/cookie-before-consent` `needs_review` 0.5 (국내 사전 동의 근거 미확인) |
| T111 | `--region global`, 동의 전 `_ga` 쿠키 | `fail` 0, 위치 옆에 쿠키 이름 |

**원인별 메시지와 위치 옆 내용**

| # | 입력 | 기대 결과 |
|---|---|---|
| T112 | 폼에 동의 체크박스 없음 | 메시지 "개인정보 입력 폼에 동의 체크박스가 보이지 않습니다. 커스텀 컴포넌트나 다른 화면에 있을 수 있으니 확인하세요.", 위치는 `<form>` 줄. 2026-12-05부터 정적만이면 `needs_review`, 차단 없음 (T196) |
| T113 | 선택 동의 `defaultChecked` (fixture `signup-app`) | 메시지 "선택 동의가 미리 체크되어 있습니다.", 위치 `pages/signup.tsx:30` (`defaultChecked`가 있는 체크박스 줄) |
| T114 | 키 노출 (fixture `leaky-keys-app`) | `.env:1 (git에 올라가 있음)`, `.env:1 VITE_OPENAI_API_KEY=sk-p****`, `src/main.js:3 OPENAI_API_KEY=sk-p****` |

**7단계 (결제, 광고, 최소 수집, 버튼, 의존성)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T115 | 결제 SDK, 약관 흔적 전혀 없음 (fixture `shop-app`) | `commerce/terms-display` `fail` 확실 → 차단 |
| T116 | 결제 SDK + `/terms` 페이지 | `commerce/terms-display` `pass`, `ux/terms-page` `na` |
| T117 | react-router `createBrowserRouter`의 `/privacy` (fixture `shop-app`) | `pages`에 `code-route`, 처리방침·필수 항목 `pass` |
| T118 | "업계 1위" 문구 | `advertising/unsupported-claims` `needs_review`, 위치 옆에 문구 |
| T119 | 후기 컴포넌트 안 하드코딩 후기 3개 | `advertising/fake-reviews` `needs_review` |
| T120 | 주소·전화번호 수집 | `privacy/minimal-collection` `needs_review`, 위치 옆에 받는 항목 |
| T121 | 버튼 "클릭", 빈 버튼 | `ux/button-labels` `needs_review` (fixture `leaky-keys-app`) |
| T122 | OSV 응답(녹화)에 취약점 | `security/dependencies` `fail` (높음, 차단 없음), 위치 옆에 `이름@버전 (id)` |
| T123 | `--no-network` | OSV 요청 없음, `dependency_audit` 없음 → `na` |
| T124 | OSV 요청 본문 | 이름·버전·생태계만. 프로젝트 이름, 사내 레지스트리·`file:`·workspace 패키지, 경로 없음 |
| T125 | 골든 테스트 (기존 fixture 4개) | 건너뛴 의무 0개 → 판정·차단·점수까지 정답지와 같음 |


**실제 프로젝트에서 발견 (SleepCoach, trip_help_web, 2026-11-29)** — 모두 재현 테스트를 먼저 썼다

| # | 입력 | 기대 결과 |
|---|---|---|
| T126 | tsx(`npm run dev`)로 `--live` | `page.evaluate`가 동작 (브라우저 코드는 문자열, `__name` 없음). tsx 하위 프로세스 통합 테스트 |
| T127 | `--live` 중 axe 검사가 예외 | 색 대비·axe 요약만 확인 필요 + 경고, 키보드·쿠키·정적 결과는 그대로, 종료 코드는 판정대로 |
| T128 | 대비 실패 | 위치 옆에 `선택자 '글자' 2.8:1 (기준 4.5:1)` |
| T129 | SPA가 load 뒤에 그린 링크 | 따라간다. 리포트에 방문한 페이지 수 |
| T130 | Vite + React, vite는 devDependencies (trip_help_web) | `framework: vite`, 단일 페이지 `/` |
| T131 | Vite 멀티 페이지 (`rollupOptions.input`, `sub/index.html`) | 각 html이 페이지 |
| T132 | Expo·React Native (SleepCoach) | 맨 위 "지원 범위 밖" 경고, `reference`(참고용), 종료 코드 3, 웹 기준 해결 방법 숨김 |
| T133 | 폼은 없고 소셜 로그인만 (fixture `oauth-login-app`) / RN `TextInput` 로그인 (fixture `expo-app`) | 개인정보 의무가 N/A가 아니라 확인 필요 (처리방침도 차단하지 않음) |
| T134 | 간접·개발용 의존성 취약점 (minimatch) | 위치 옆에 "간접 의존성, 상위 패키지 eslint, 개발용(…)", 해결에 상위 패키지 업데이트·`npm audit fix` |
| T135 | 너비를 꽉 채운 줄 (Windows 콘솔) | 모든 줄이 너비보다 짧아 다음 줄과 이어 붙지 않는다 |
| T136 | 로그인·가입 함수 호출(`auth.signInWithOAuth` 등, `services.yaml` `auth_calls`)만 있고 폼 없음 (fixture `oauth-login-app`) | 강한 신호 → `collects_personal_info` 확정, 처리방침 흔적 없음 → 차단. 동의 체크박스는 입력 폼이 없어 확인 필요 |
| T137 | 인증 라이브러리 설치나 `Login`·`SignUp` 이름만 있음 | 약한 신호 → 처리방침·동의·최소 수집 확인 필요, 차단 없음 |
| T138 | 직접 만든 `signUp()` 함수, 주석·테스트 파일 속 호출 | 신호 아님 |
| T139 | 지원 범위 밖 유형 | 터미널은 "참고 점수 N / 100 (신뢰 낮음)", JSON `score.total`은 그대로 |

**trip_help_web 재검사에서 발견 (2026-11-29)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T140 | 해시 라우팅 앱, 버튼으로만 화면 전환 (fixture `hash-router-app`, `--live`) | `#/rates`·`#/about`을 따로 방문, `#/rates`에만 있는 대비 문제를 잡는다. 일반 앵커 `#section`은 같은 페이지 |
| T141 | 같은 대비 문제 | `accessibility/color-contrast`에만 잡히고 axe 요약에서는 빠진다 (`services.yaml` `axe_rules.covered`) |
| T142 | best-practice 규칙(`region`) | axe 요약 판정에 넣지 않고 "참고 (모범 사례, 판정에 반영하지 않음)"로 표시. WCAG A·AA 태그 규칙(`button-name` 등)만 판정 |
| T143 | 한 페이지에 axe 규칙 여러 개 | 위치에 페이지 주소는 한 번, 규칙은 `; `로 묶음 |
| T144 | 20자보다 긴 글자 미리보기 | `'Rates By Exchange Ra…'` |

**권한 검사 (2026-12-04, 실제 DB 접속 없음, fixture `authz-app`)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T145 | 수정·삭제·전부(`write`, `for all`)를 로그인만 확인 (`to authenticated using (true)`, `auth.uid() is not null`, Firebase `if request.auth != null`) | `security/authz-owner-check`(치명) `fail` → 차단. 메시지에 `confirmations: pass` 안내 |
| T146 | 읽기·추가를 로그인만 확인 | `security/authz-login-only`(높음, semi) `needs_review`, 차단 없음 |
| T147 | Firebase `allow update: if request.auth.uid == resource.data.authorId` (새 값 확인 없음) | `security/authz-login-only` `needs_review`, "request.resource.data" 안내 |
| T148 | 공개 버킷 (`storage.buckets` `public = true`, `createBucket(..., { public: true })`, `storage.rules` 읽기 `if true`) / 설정 없이 `.storage.from()` | `security/public-storage` `needs_review` / "대시보드에서 버킷 공개 여부 확인" |
| T149 | `auth.uid()` 확인 없는 `security definer` 함수, `grant insert ... to anon` | `security/privileged-functions` `needs_review`. 트리거 함수(`returns trigger`)는 제외 |
| T150 | `/admin` 아래 API·`service_role`을 쓰는 API에 역할 확인 없음 | `security/admin-api` `needs_review`. 웹훅 서명 확인(`constructEvent`)은 통과 |
| T151 | `[id]` API가 로그인만 확인하고 조건에 소유자 없음 | `security/idor` `needs_review`. ID 없는 라우트·DB를 안 쓰는 라우트는 대상 아님(`na`) |
| T152 | `confirmations`에 `security/authz-owner-check`·`security/authz-login-only` `pass` | `pass`, `confirmed`, 경고 없음 |
| T153 | Supabase·Firebase를 쓰지만 마이그레이션 SQL·규칙 파일이 없음 (fixture `oauth-login-app`) | `security/authz-owner-check`·`security/authz-login-only` `na` (정책을 보지 않았는데 `pass`로 오해하지 않게). 대시보드 확인 안내는 `security/db-access`만 |
| T154 | `storage.rules`의 `allow write: if true`, `allow read, write: if true`, 조건 없는 `allow create;` | `firebase_open_rules` → `security/db-access` 치명 `fail` → 차단. 읽기 전용(`read`·`get`·`list`) `if true`만 `security/public-storage` 확인 필요 |

**로그인 뒤 화면 크롤링 (2026-12-04, `vibe-signoff login`)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T155 | 저장한 세션으로 `--live` (로그인 테스트 사이트) | `/account`·`/orders` 방문, 로그아웃·삭제·`?action=`·`/api/`·콜백·구독 취소·결제 링크로 요청 0건, 리포트 `notes`에 건너뛴 주소 |
| T156 | 세션 화면의 대비 문제·광고 표현 | 판정은 그대로, 리포트 인용은 "(로그인 화면 글자 생략)". 리포트 어디에도 화면 글자가 없음 |
| T157 | 세션에 `sid`·`_ga` 쿠키 | `cookies_before_consent`에 넣지 않음 |
| T158 | 세션 7일 초과·깨진 파일·다른 origin·`--no-session` | 세션 없이 검사 + 경고 |
| T159 | 세션 + 인증 신호 + 화면·코드에 "회원 탈퇴" 없음 | `privacy/account-deletion` `needs_review` (보통). 세션 없으면 `na` |
| T160 | 프로젝트 안의 storageState 모양 JSON이 추적되거나 무시되지 않음 | `security/secret-exposure` `fail` → 차단 |

**`ux/terms-page` 적용 범위 (2026-12-04, 재현: trip_help_web)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T161 | 결제·로그인·사용자 게시물 모두 없음 (정보 제공 사이트, fixture `hash-router-app`) | `ux/terms-page` `na` |
| T162 | 결제 없음 + 인증 신호(약한 신호 포함) + 약관 없음 | `fail` (보통, 차단 없음), "회원 가입이 있는 서비스는 계정 정지·탈퇴 등 이용 규칙을 약관으로 정해 두는 것이 좋습니다" |
| T163 | 결제 없음 + 파일 업로드 입력 또는 `.insert(`·`addDoc(` + 약관 없음 | `fail`, 게시물 안내 |
| T164 | 결제 있음 | `commerce/terms-display`만, `ux/terms-page` `na` |

**키 탐지 정확도 (2026-12-05)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T165 | 단어 중간의 접두사: `ta`+`sk-runner-…`, `my_sk_live_…`, `x-ghp_…`, `x-AKIA…` (다른 기기에서 나온 오탐 재현) | 비밀값 아님. 접두사 앞이 영문자·숫자·`-`·`_`면 키 시작으로 보지 않는다. `Bearer sk-…`(앞이 공백)는 그대로 잡는다 |
| T166 | git에 올라간 `.env`(확실한 실패) + Google Maps 키(`review_if`, 확인 필요) | `fail`, 차단. 증거 결합의 확실성은 **가장 나쁜 확실한 결과**를 따른다: 확실한 실패 > 확인 필요 > 통과 (전에는 먼저 나온 `certain: false`가 이겨 차단이 풀렸다) |
| T167 | 서비스 형식 + 높은 엔트로피 (무작위 모양 `sk-proj-` 48자, `AKIA` + A-Z2-7 16자) | 확실 (`secrets_exposed`). AWS처럼 글자 종류가 정해진 형식에는 대·소문자 혼합 조건을 쓰지 않는다 |
| T168 | kebab 이름(`sk-runner-queue-processing-worker`), 자리표시(`sk-proj-your-api-key-here-replace-me`), 반복(`AKIA`+`A`×16, `abc1`×10) | 제외 |
| T169 | `sk-` + UUID, `sk-` + 16진수 40자 (`apiKey`에 대입해도) / 접두사 없는 UUID·16진수 토큰 | 확인 필요 (`generic`, 대·소문자 혼합이 아님) / 후보 아님 |
| T170 | `sk-` + 혼합 30자 (서비스 형식 길이가 아닌 일반 패턴) | `OPENAI_KEY =`·`authToken:`에 대입하면 확실, 그 외 이름이면 확인 필요 (`generic`) |
| T171 | 엔트로피 중간 (`sk-proj-FAKE_TEST_KEY_DO_NOT_USE_000…`, upper_digit 2.76) | 확인 필요 (`low_entropy`) |
| T172 | 서비스 형식이 `className=` 값, `import … from` 경로, URL 안 (`https://…/sk-proj-….js`) | 확인 필요 (`low_context`) |
| T173 | `.env`의 `VITE_OPENAI_API_KEY=whatever` | 확실 (비밀 이름 변수는 값 모양과 상관없이, 기존 규칙) |
| T174 | 확인 필요·예외 처리한 키 | 사실에도 앞 4자만 (원문 없음) |
| T175 | 같은 줄 끝 또는 **주석만 있는** 윗줄의 `// vibe-signoff-ignore` | 예외 (`secrets_ignored` via `comment`). 윗줄 끝에 단 주석은 다음 줄을 풀지 않는다 |
| T176 | 설정 `"allowSecrets": ["docs/**", "src/b.ts:2"]` | 그 경로·그 줄만 예외 (via `config`) |
| T177 | `.env`의 `# vibe-signoff-ignore` 윗줄, 확인 필요 항목에 단 주석 | 둘 다 예외 |
| T178 | `secrets_suspected`(hardcoded·public_env)만 있음 / `env_file`만 / 확실한 키와 함께 | 키 노출 `needs_review`(위치 옆 "이름=앞4자**** (이유)", 차단 없음) / `pass` / `fail` 차단 |
| T179 | 예외 처리 3건 (주석 2, 설정 1) / 0건 | 리포트 `notes`: "키 탐지 예외 처리 N건 (주석 a건, 설정 b건). 예외가 맞는지 함께 검토하세요." / 표시 안 함 |

### 키 탐지 기준값 (2026-12-05)

키 후보(서비스 접두사가 맞는 값)마다 아래 순서로 정한다. 기준값은 `knowledge/kr/services.yaml` `secret_detection`에 있다.

1. 접두사 앞에 영문자·숫자·`-`·`_`가 붙어 있으면 후보가 아니다 (T165).
2. `private-key`(PEM 머리글)·`credentials-in-url`(`://아이디:비밀번호@`)은 형식만으로 **확실**.
3. 본문이 **단어 조합 모양**이면 제외: `-`·`_`·`.`로 나눈 조각이 2개 이상이고 모두 영문자로만 됨. 숫자가 섞인 조각은 단어가 아니다. 조각이 하나뿐이면 단어 조합으로 보지 않는다 (AWS 본문 16자가 우연히 영문자뿐일 확률 약 3.6%).
4. 본문에서 `-_.`를 뺀 뒤 글자 종류를 정한다: `hex`(0-9a-f) → `upper_digit`(A-Z0-9) → 그 외 `mixed`. 그 종류의 기준으로 섀넌 엔트로피를 비교한다: `exclude` 미만 제외, `certain` 미만 **확인 필요** (`low_entropy`).
5. 맥락이 낮으면 **확인 필요** (`low_context`): 값이 CSS 클래스 속성(`css_attrs`), `import`·`from`·`require(` 경로, URL 안(앞에 `://` 또는 바로 앞이 `/`).
6. **서비스 형식**(접두사 + 길이 + 허용 글자)이면 **확실**.
7. 접두사만 맞는 **일반 패턴**은 대·소문자·숫자가 모두 섞여 있고 변수 이름에 `secret_names`(key·secret·token·password·credential)가 있을 때만 확실, 아니면 **확인 필요** (`generic`).

`.env`에서 비밀 이름(SECRET·API_KEY 등) 변수는 값 모양과 상관없이 확실하다 (T173). 확실한 것은 `secrets_exposed`(차단), 확인 필요는 `secrets_suspected`(`review: true`, 차단 없음)로 나뉜다.

**측정** (2026-12-05, Node `crypto.randomInt`로 만든 무작위 문자열 20,000개씩, 비트/글자)

| 글자 종류 · 길이 | 최솟값 | 하위 0.1% | 하위 1% | 중앙값 | 이론 최대 |
|---|---|---|---|---|---|
| hex 20 | 2.46 | 2.69 | 2.90 | 3.38 | 4.00 |
| hex 40 | 3.12 | 3.30 | 3.41 | 3.71 | 4.00 |
| upper_digit 16 (AWS) | 2.66 | 2.90 | 3.08 | 3.63 | 4.00 |
| mixed 20 | 3.25 | 3.48 | 3.65 | 4.02 | 4.32 |
| mixed 32 | 3.89 | 4.08 | 4.20 | 4.54 | 5.00 |
| mixed 48 | 4.39 | 4.54 | 4.64 | 4.93 | 5.58 |

| 키가 아닌 문자열 | 엔트로피 |
|---|---|
| `runner-queue-processing-v2` | 3.47 |
| `settings-panel-header-container-wrapper` | 3.61 |
| `v1-2-3-release-candidate-20261205` | 3.85 |
| 옛 fixture `FAKE_TEST_HARDCODED_DO_NOT_USE_1111111111` | 3.34 |
| 옛 fixture `FAKE_TEST_KEY_DO_NOT_USE_0000000000000000` | 2.76 |
| 자리표시 `your-api-key-here-xxxxxxxx` | 2.97 |
| 반복 `aaaa…`, `XXXX…` | 0.00 |

- **엔트로피만으로는 구분되지 않는다.** kebab 이름(3.47~3.61)과 버전 문자열(3.85)이 무작위 mixed 20자의 하위 0.1%(3.48)보다 높거나 비슷하다. 그래서 단어 조합 모양 검사(3번)와 형식·혼합·이름 조건(6~7번)을 함께 쓴다.
- **엔트로피는 글자 종류와 길이에 따라 다르다.** 16진수는 이론 최대가 4.0이라 mixed 기준(3.4)을 같이 쓰면 16진수 키는 확실에 거의 못 들어가고, 짧은 AWS 본문(16자)도 최대가 4.0이다.
- 기준값 = 그 종류의 짧은 본문 길이에서 잰 **하위 0.1% 바로 아래**(`certain`)와 **최솟값 아래**(`exclude`):

  | 종류 | exclude | certain |
  |---|---|---|
  | hex | 2.3 | 2.6 |
  | upper_digit | 2.5 | 2.8 |
  | mixed | 3.0 | 3.4 |

  긴 본문일수록 엔트로피가 높아지므로 짧은 길이 기준은 보수적이다(진짜 키가 확인 필요로 내려가는 쪽). 오탐이 테스트로 확인되면 이 값을 조정한다.

**정밀도 재설계 1단계 (2026-12-05, docs/plans/precision-redesign.md)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T180 | "주문 번호 NO.12345", "ABNo.1" / "업계 No.1 서비스", "We are the No.1 app", "No.1!" (패턴 "No.1") | 맞지 않음 / 맞음. 영문·숫자로 끝나는 패턴은 앞뒤가 영문·숫자면 맞지 않는다 (오탐 모음집 fp-001) |
| T181 | "Delete   my account" / "Undelete account" (패턴 "delete my account", "delete account") | 맞음 / 맞지 않음. 정규화에서 영문·숫자 사이 공백은 한 칸으로 남긴다 |
| T182 | "국외 이전"·"100%안전합니다"·"최고의 서비스" | 지금처럼 맞음 (한글 띄어쓰기 정규화 유지, 한글 낱말 경계는 2단계) |
| T183 | 결제 있음 + 사업자 정보 키워드 없음 또는 일부 (흔적 없음) | `needs_review`, 차단 없음. 실패·부분 통과가 키워드 증거(`text_contains`·`text_absent`·`page_text_contains`)에서만 나오면 확실하지 않다 |
| T184 | 치명 등급 의무 중 실패 근거가 키워드 증거뿐인 것 | `commerce/business-info` 하나 (목록이 바뀌면 사용자에게 알린다) |

**정밀도 재설계 2단계: AST 텍스트 모델 (2026-12-05)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T185 | JSX 글자·속성·문자열 (`<h1>`·`<button>`·`<label>`·`<a>` 안, `{"…"}`·삼항·`alt`, `title:` 값·`heroHeadline` 변수·`alert("…")`, `sku:` 값·비교값, HTML 마크업 문자열) | 역할 `heading`·`button`·`label`·`link`·`text`·`attr`·`copy`·`data`. 주석·import 경로·타입·객체 키는 조각이 아님. 깨진 파일은 읽을 수 있는 만큼, `.vue`는 정규식 |
| T186 | 광고 단어가 데이터 값(`{ top: "업계 1위" }`, `s === "세계 최고"`)에만 / `<h1>업계 1위 서비스</h1>`·`[{ title: "업계 최초 AI 비서" }]` | `advertising/unsupported-claims` `pass` / `needs_review` (`visible: true`) |
| T187 | `<button>{label}</button>`, `<button><Icon /></button>`, 중첩 `<span>`·삼항·`t("확인")`·`aria-label` | 라벨 `null`(동적, 버튼 문구 의무에 걸리지 않음), `""`, 안쪽 글자를 모음 |
| T188 | `*.stories.*`, `seed/`·`seeds/`·`seed.*`의 후기 배열 / 중첩 필드가 있는 후기 객체 배열 | 화면 아님(제외) → 가짜 후기 N/A / AST로 세어 `needs_review` |

**예시 키·테스트 키 (2026-12-05)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T191 | AWS 문서 예시 키 `AKIAIOSFODNN7EXAMPLE`, `AKIAI44QH8DHBEXAMPLE` (코드, `.env`의 비밀 이름 변수) | 제외 (`services.yaml` `secret_detection.known_examples`) |
| T192 | `EXAMPLE`·`SAMPLE`·`DUMMY`로 끝나는 키 (대소문자 무시, `_dummy`도) | 확인 필요 (`placeholder`, `placeholder_suffixes`) |
| T193 | Stripe `sk_test_`·`rk_test_` (코드, `.env`의 `STRIPE_SECRET_KEY`) / `sk_live_`·`rk_live_` | 확인 필요 (`test_key`, 실제 결제 없음) / 확실한 실패 → 차단 (지금과 같음) |

**정밀도 재설계 3단계: 흔적·페이지 본문은 보이는 글자만 (2026-12-05)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T189 | 결제 있음 + 환불 페이지 없음 + 흔적 단어가 비교값에만 (`tab === "환불정책"`) / 개인정보 수집 + 흔적 단어가 데이터 값에만 (`{ kind: "개인정보처리방침" }`) / 흔적 단어가 보이는 글자에 | `commerce/refund-policy` `fail` 차단 / `privacy/policy-page` `fail` 차단 / 지금처럼 `needs_review` (차단 누락 재현: 전에는 데이터 속 흔적 단어 때문에 확인 필요로 풀렸다) |
| T190 | 페이지 파일 안의 데이터 값 (`{ k: "수집하는 개인정보 항목" }`) | 페이지 본문(`text`)에 넣지 않는다 |

**정밀도 재설계 4단계: 폼·이미지 AST (2026-12-05)** — "있어서 문제"는 강한 증거, "없어서 문제"는 약한 증거

| # | 입력 | 기대 결과 |
|---|---|---|
| T194 | 선택 동의 체크박스에 `checked={ad}` (`const [ad] = useState(true)`), `defaultChecked` / `useState(false)` | 미리 체크 → `privacy/consent-checkbox` `fail` 차단 (그 체크박스 줄) / 미리 체크 아님 |
| T195 | `<Checkbox label="(필수) 개인정보 수집·이용 동의" />`, `<ui.Checkbox>(필수) 약관 동의</ui.Checkbox>` | 동의 체크박스 있음 → `pass` |
| T196 | 이메일 입력란만 있고 동의 체크박스 없음 (정적) | `needs_review`, 차단 없음 (`review: true`). `--live` 접근성 트리로도 없으면 차단하는 증거는 정밀도 재설계 5단계 |
| T197 | `<img {...p} />`, `<Image src="/a.png" />`, `<img alt="" />` | missing 1 (스프레드 속성은 alt가 있을 수 있어 뺀다) |

**예시 문구 속 자격 증명 URL (2026-12-05 실사용 오탐, 오탐 모음집 fp-002)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T198 | `placeholder="socks5://user:pass@127.0.0.1:1080"`, 비밀번호 자리가 `password`·`your_password`·`****`·`<password>`·`xxx`·`{PASSWORD}`·`${PASS}` | 제외 (`services.yaml` `secret_detection.placeholder_passwords`) |
| T199 | placeholder·title 속성, 보이는 안내 문구(`<p>{"연결 예시 mongodb://app:…@mongo"}</p>`) 안의 진짜 같은 비밀번호 | 확인 필요 (`example_text`), 차단 없음 |
| T200 | `const DB_URL = "postgres://admin:…@db.local/app"`, 설정 객체의 `proxy: "socks5://bot:…@…"` | 지금처럼 확실한 실패 → 차단 |

**dangerouslySetInnerHTML 출처 (2026-12-05 실사용 오탐, 오탐 모음집 fp-003)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T201 | shadcn 차트 모양(`config` 객체·상수로 만든 CSS 템플릿), 상수 템플릿 스크립트, `` `(${setTheme.toString()})()` ``, `JSON.stringify(상수)`, 리터럴 CSS | `dangerous_patterns`에 넣지 않음 |
| T202 | `post.content`(props), `useState` 값, `await fetch(...)` 결과, `searchParams.get(...)`, 선언을 못 찾은 `x`, `marked(item.description)` | 지금처럼 `dangerously_set_inner_html` → `security/dangerous-patterns` 확인 필요 |

**대문자 폼 컴포넌트 (2026-12-05 실사용 확인: 인식하지 못하는 버그였음)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T203 | `<Input id="email" type="email">`, `<Textarea name="address">`, `<ui.Input name="contact" placeholder="휴대폰 번호">` / `<Input id="password" type="password">`만 / `{...register("email")}`, zod `z.string().email()` | 필드 email·address·phone / 개인정보 폼 아님 / 필드 email·phone, zod 필드 email |

**하위 폴더 앱 (2026-12-05 실사용: Next 앱이 web/ 안에 있어 framework unknown·라우트 0개·OSV 건너뜀)** — 여러 앱은 한 리포트로 합친다 (사용자 결정)

| # | 입력 | 기대 결과 |
|---|---|---|
| T204 | `web/package.json`(next) + `web/app/…` / 루트 `workspaces: ["apps/*", "packages/*"]` + `apps/site`·`apps/admin`·`client`·`packages/ui`, `node_modules` 안의 package.json, 화면 의존성 없는 `tools/script` / 루트에도 Next 앱 | 앱 `web` (next-app), `framework` next-app / 루트·apps/admin·apps/site·client·packages/ui (node_modules·tools 제외) / 루트와 web 둘 다, 루트 앱은 web/ 파일을 라우트로 세지 않음 |
| T205 | `web/app/privacy/page.tsx`, `web/package.json`의 `@supabase/supabase-js`, lock 파일이 `web/`와 루트에 | 페이지 `/privacy`(파일 `web/app/privacy/page.tsx`), Supabase 위치 `web/package.json`, lock 파일 앱 폴더 우선·없으면 위 폴더, 패키지는 이름@버전으로 합침(어느 앱에서든 배포용이면 배포용) |
| T206 | 앱 하나(web/) / 화면 앱 2개(admin/, web/) / 앱 없음 | `project.apps`, 경고 없음 / 맨 위 경고 "앱 2개를 합쳐서 판정했습니다. 정확한 판정은 앱 폴더를 각각 지정하세요 (admin/, web/)." / framework unknown + 안내 "…하위 폴더에 있다면 그 폴더를 직접 지정해 보세요 (예: vibe-signoff scan web)." |

**의존성 결과 처리 (2026-12-05 실사용: 개발용 간접 취약점 20여 개가 높음 실패로 감점, 심각도 없음)** — 사용자 결정

| # | 입력 | 기대 결과 |
|---|---|---|
| T207 | 취약점 id 목록 (중복·실패 포함) | `GET /v1/vulns/{id}`를 id마다 한 번, 동시 요청 제한, 본문 없음. GHSA severity CRITICAL·HIGH·MODERATE·LOW → critical·high·moderate·low, 없거나 실패 → unknown. 패키지에 `details`(id별)와 `severity`(가장 높은 것) |
| T208 | 개발용 shadcn 아래 2개(취약점 3건, 최고 critical), 배포용 next와 next 아래 패키지 | 상위 패키지별 묶음 `dependency_groups`: shadcn(배포 없음), next(`deployed_severity` moderate) |
| T209 | 배포 critical·high / 배포 moderate·low·모름 / 개발용만 | `security/dependencies` 실패(높음, 차단 없음, 한 줄 "next 아래 2개 패키지, 취약점 2건 (가장 높은 심각도: critical(심각)) → next 업데이트") / 확인 필요 / 통과 + 참고 "shadcn(개발용) 아래 …" (점수 제외). GHSA 전체 목록은 JSON `dependencies`에만 |

**서비스 성격 audience (2026-12-05 실사용: 혼자 설치해 쓰는 관리자 도구에 약관·개인정보 확인 필요)** — 사용자 결정, 기본 public

| # | 입력 | 기대 결과 |
|---|---|---|
| T210 | 설정 `audience: "internal"` / `"private"` | 허용 / 설정 오류 |
| T211 | 로그인 폼 + 처리방침 없음: 기본 / `audience: "internal"` | 처리방침 실패·차단 / 개인정보·약관 의무 `na`(`naReason: audience`), 보안 의무 그대로, 맨 위 "내부용으로 설정됨 — 개인정보·약관 의무 N개를 검사하지 않았습니다 …", `options.audience: internal` |
| T212 | `audience: "internal"` + 결제 SDK | `commerce/*`·광고 의무는 그대로 적용 |

**개인정보 칸은 강한 신호로만 (2026-12-05 실사용 차단 오탐: 작업 설정 폼, 오탐 모음집 fp-004)**

| # | 입력 | 기대 결과 |
|---|---|---|
| T213 | 작업 설정 폼(라벨 "작업 이름", `task-category-name`, `description`, `timeout-min`, `<Select name="goal">`, 이름 없는 `<Input>`) / `type="tel"`·`autoComplete="bday"`·라벨 "이름을 입력하세요"·`shipping_address` / 칸 이름 `name`만(가입 화면, 맥락 모름) / 관리 설정 화면의 `type="email"` / readOnly·disabled·고정 value 칸, placeholder "휴대폰 번호"인 이름 없는 칸, `<form>` 없는 화면 | 개인정보 폼 없음 / 강한 신호 phone·birth·name·address / 확실(가입) · 불확실(`uncertain_personal_forms`) / 불확실 / 고정 칸은 빼고 "(이름 없는 입력칸):phone", 폼 위치는 첫 입력칸 줄 |
| T214 | 불확실한 개인정보 폼만 있음 | `privacy/policy-page`·`consent-checkbox`·`minimal-collection`은 `review_if`로 확인 필요, 차단 없음 |

