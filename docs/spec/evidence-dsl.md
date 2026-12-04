# trigger · evidence 명세

지식 베이스 항목의 `trigger`(적용 조건)와 `evidence`(충족 증거)가 무엇을 뜻하는지 정한다. 평가기는 `src/knowledge/`에 있고 순수 함수다.

## 1. 텍스트 정규화

비교 전에 양쪽 문자열에 똑같이 적용한다.

1. Unicode NFC
2. 영문 소문자화
3. 공백 문자 제거 (`"국외 이전"` = `"국외이전"`). 단 **영문·숫자 사이의 공백은 한 칸으로 남긴다** (영어 낱말 경계, 2026-12-05): `"We are  No.1 app"` → `"we are no.1 app"`
4. 문자열 패턴이 영문·숫자로 시작(끝)하면, 맞은 자리의 바로 앞(뒤) 글자가 영문·숫자가 아니어야 한다 (`"No.1"`은 `"NO.12345"`에 맞지 않는다, scoring.md T180). 한글 낱말 경계는 보지 않는다 (조사가 붙으므로). 정규식 패턴에는 적용하지 않는다

## 2. trigger

결과는 참/거짓이다. `trigger`를 생략하면 **항상 적용**된다.

| 형태 | 의미 |
|---|---|
| `"fact_key"` | Fact가 참이면 적용 (아래 참 판정) |
| `{ all: [조건...] }` | 모두 참 |
| `{ any: [조건...] }` | 하나 이상 참 |
| `{ not: 조건 }` | 부정 |
| `{ fact: key, eq: 값 }` | Fact 값이 정확히 같음 (예: `{ fact: scan_mode, eq: live }`) |
| `{ fact: key, field: 경로, in: [값...] }` | 배열 원소 중 `field` 값이 목록에 든 것이 하나라도 있음 (예: `{ fact: supabase_open_policies, field: command, in: [select, insert] }`) |

**참 판정**: Fact 없음 → 거짓. `true` → 참. 배열은 비어 있지 않으면 참. 문자열은 비어 있지 않으면 참. 숫자는 0이 아니면 참. 그 밖의 객체는 참.

```yaml
trigger:
  all:
    - collects_personal_info
    - overseas_services
```

## 3. evidence

`evidence`는 증거 목록이다. **모두 충족해야** 통과다 (AND). 각 증거는 다음 중 하나를 낸다.

| 결과 | 값 | 비고 |
|---|---|---|
| `pass` | 1 | |
| `partial` | 0 < s < 1 | 비율 증거만 |
| `unknown` | — | 정적으로 확인할 수 없음 (외부 페이지 본문 등) |
| `fail` | 0 | `reason`과 Finding 위치를 함께 낸다 |

### 3.1 증거 유형

| 유형 | 형태 | 판정 |
|---|---|---|
| `page_exists` | `{ kind?: privacy\|terms\|refund, match: [단어...] }` | `pages` 중 `kind`가 같거나, path·`link_text`·`title`에 단어가 하나라도 들어간 항목이 있으면 pass (외부 링크 포함). 없으면 fail, `reason: page_missing` |
| `page_text_contains` | `{ page: { kind?, match }, any_of: [...] }` 또는 `all_of: [...]` | 페이지를 찾지 못하면 fail(`page_missing`). 찾았지만 `text`가 없으면 unknown. `any_of`: 하나라도 있으면 pass. `all_of`: 항목별 포함 비율 (전부 → pass, 일부 → partial, 없음 → fail) |
| `truthy` | `fact_key` | 참이면 pass |
| `falsy` | `fact_key` | 거짓(없음, 빈 배열 포함)이면 pass. 실패 시 배열 원소마다 Finding |
| `coverage` | `fact_key` | 값 `{ total, missing }`. `1 - missing/total`. total 0이면 pass |
| `text_contains` | `{ fact, field?, visible?, any_of \| all_of }` | 대상 텍스트(문자열 Fact, 또는 배열 원소의 `field`)를 이어 붙여 검사. 판정은 `page_text_contains`와 같음. `visible: true`면 `role: data`인 원소(화면에 보이지 않는 데이터 값, facts.md 4.1)를 뺀다 (2026-12-05) |
| `text_absent` | `{ fact, field?, any_of, exact?, visible? }` | 배열 원소의 `field` 값에 단어가 **하나도 없으면** pass. `exact: true`면 부분 일치가 아니라 정규화 후 완전 일치. `visible: true`면 `role: data` 원소를 뺀다. 걸린 원소마다 Finding |
| `every` | `{ fact, field }` | 배열의 모든 원소에서 `field`가 참이면 pass |
| `none` | `{ fact, field, in? }` | 배열의 어떤 원소에서도 `field`가 참이 아니면 pass. `in: [값...]`을 주면 "`field` 값이 목록에 든 원소가 없으면" pass. 걸린 원소마다 Finding |
| `review_if` | `{ when: 조건, message }` | `when`(trigger와 같은 조건 문법)이 참이면 **unknown**(확인 필요), 아니면 pass. Finding 메시지는 `message`. 사실만으로는 판정할 수 없을 때 쓴다 (예: SQL 없이 대시보드로 만든 테이블) |
| `any` | `[증거...]` | 하위 증거 중 가장 좋은 결과 (OR) |

- `any_of`·`all_of`의 원소는 문자열, **동의어 배열**, 또는 `{ regex: "..." }`이다. `all_of: [["처리목적", "이용목적"], "보호책임자"]` 는 항목 2개다. 동의어 배열 안에도 `{ regex }`를 섞을 수 있다. 정규식은 **정규화한 텍스트**에 적용한다 (공백이 없어진 상태).
- `any_of: $trace`라고 쓰면 그 의무의 `trace` 패턴 목록을 그대로 쓴다 (3.3).
- `field`는 점 경로다(`consent.present`). 경로 중간에 배열이 있으면 펼쳐서 모두 본다(`fields.kind`).
- 모든 증거에 아래 키를 붙일 수 있다.

  | 키 | 뜻 |
  |---|---|
  | `mode: live` | 정적 모드에서는 그 증거를 **건너뛴다** (목록에서 없는 것으로 본다) |
  | `when: 조건` | 조건(trigger 문법)이 거짓이면 건너뛴다. 예: `{ fact: region, eq: global }` |
  | `message` | 이 증거가 실패했을 때의 메시지. 원인별 메시지가 있으면 항목의 대표 메시지가 된다 |
  | `locate: 경로` | 걸린 원소에서 위치(Loc)를 꺼낼 경로. 예: `consent.prechecked` → 미리 체크된 체크박스 줄 |
  | `show: [틀...]` | 위치 옆에 보일 내용. `{필드}`를 원소 값으로 채우며, 모든 칸을 채울 수 있는 첫 틀을 쓴다. 값은 `labels.yaml`의 `Fact.필드` 표시 이름으로 바꾼다. 예: `["{name}={masked}", "{masked}"]` |
  | `review: true` | 이 증거가 `fail`이면 걸린 원소의 위치를 그대로 붙인 **unknown**(확인 필요, `certain: false`)으로 바꾼다. 치명 항목에서도 차단하지 않는다. `review_if`와 달리 위치가 있다. 예: 키처럼 보이지만 확실하지 않은 값 `secrets_suspected` (2026-12-05). 의무의 최상위 증거에 쓴다 (`any` 안에서는 적용하지 않는다) |

### 3.2 증거 결합

1. `fail`이 하나라도 있으면 `fail`
2. 아니고 `unknown`이 하나라도 있으면 `unknown`
3. 아니면 점수 중 최솟값 (1이면 `pass`, 아니면 `partial`)
4. 건너뛰고 남은 증거가 없으면 `pass`

**키워드 증거 상한** (사용자 결정 2026-12-05, scoring.md T183): `text_contains`·`text_absent`·`page_text_contains`는 글자가 있다/없다만 보는 **키워드 증거**다. 의무의 `fail`·`partial`이 키워드 증거에서만 나왔으면 `certain: false`다. 치명 항목도 확인 필요까지만 가고 차단하지 않는다. 형식·구조 증거(`page_exists`, `none`, `falsy` 등)는 그대로 차단할 수 있다.

확실성(`certain`)은 **가장 나쁜 확실한 결과**를 따른다: 확실한 실패 > 확인 필요 > 통과 (2026-12-05, scoring.md T166). `fail` 증거가 있으면 그중 `certain: false`가 아닌 것들로 정하고(하나라도 `true`면 `true`, 정해지지 않았으면 3.3의 흔적 규칙), `review_if`·`review: true`의 확인 필요가 같은 의무의 확실한 실패를 풀지 않는다.

평가기 출력은 `{ id, applicable, outcome: pass|partial|unknown|fail, score, certain, reasons: string[], findings }` 이다. `certain`은 3.3으로 정한다. 이것을 상태·점수로 바꾸는 일은 점수 모델이 한다 ([docs/scoring.md](../scoring.md)).

### 3.3 흔적 패턴(`trace`)과 실패의 확실성(`certain`)

치명 항목이 "확실히 없다"고 말하려면, 그 의무에 고유한 **흔적 패턴**이 프로젝트 어디에도 없어야 한다. 흔적 패턴은 의무마다 YAML의 `trace` 필드로 정의한다.

```yaml
trace: ["개인정보처리방침", "privacy policy"]   # any_of와 같은 원소 문법. 정규화 후 비교
```

**`certain` 판정** (`outcome`이 `fail`, `partial`, `unknown`일 때):

| 의무 | `certain: true` 조건 |
|---|---|
| `trace`가 있음 | `trace` 패턴이 `all_text`에 하나도 없고, **그리고** 그 의무의 `page_exists` 증거가 어떤 페이지와도 맞지 않음 |
| `trace`가 없음 | `outcome`이 `fail`이면 항상 `true` (관찰된 사실로만 판정하는 의무) |

- 흔적이 하나라도 있으면 그 의무의 실패는 **언제나 불확실**하다. 모드(`--live`)와 관계없다.
- 흔적은 **보이는 글자에서만** 찾는다: `all_text`의 `role: data` 조각(비교값·상태 코드 같은 데이터 값)은 보지 않는다. 데이터 속 흔적 단어가 확실한 실패를 풀어 차단이 빠지던 문제를 막는다 (2026-12-05, scoring.md T189).
- `--live` 모드에서는 `all_text`에 렌더링한 모든 페이지의 본문이 더해진다. 정적 코드의 텍스트는 그대로 남는다. 따라서 로그인 뒤 화면처럼 크롤링하지 못한 화면의 문구도 코드에 있으면 흔적으로 인정된다.
- 점수 모델은 `certain`을 **치명 항목에서만** 쓴다 ([docs/scoring.md](../scoring.md) 1장 원칙).

**`trace` 작성 규칙**
- 그 의무를 지켰을 때만 나타나는 **좁은 문구**를 쓴다. "개인정보", "환불", "대표" 같은 일반 단어는 쓰지 않는다. 일반 단어가 흔적으로 잡히면 동의 체크박스 문구만 있고 처리방침이 없는 앱이 "확인 필요"로 빠져 CI에서 차단되지 않는다.
- 치명 등급이면서 `page_exists` 또는 `page_text_contains`를 쓰는 의무는 `trace`가 **반드시** 있어야 한다. 없으면 지식 베이스 로더가 스키마 오류를 낸다.

- 흔적 비교에도 1장의 정규화가 똑같이 적용된다. `trace: ["개인정보처리방침"]`은 "개인정보 처리방침", "개인정보 처리 방침"과도 맞는다.

### 3.4a 서비스 성격 (`audience`, 2026-12-05)

의무에 `audience: public`을 적으면 일반 사용자 대상 서비스에만 적용한다. 설정 `audience: "internal"`(cli.md 3장)이면 그 의무는 `na`(`naReason: "audience"`)다. 지금은 개인정보 의무 10개와 `ux/terms-page`에 붙어 있다. 결제·광고·보안·접근성 의무에는 붙이지 않는다.

### 3.4 하위 의무 (`depends_on`)

상위 의무가 확인돼야 의미가 있는 의무는 `depends_on`에 상위 의무 id를 적는다.

```yaml
- id: privacy/policy-contents
  depends_on: privacy/policy-page
```

- 상위 의무의 **최종 상태**(`confirmations` 반영 후)가 `pass`일 때만 하위 의무를 평가한다.
- 상위가 `fail`, `needs_review`, `partial`, `na`면 하위 의무는 `na`(`naReason: "dependency"`)다. 없는 문서에 부분 점수를 주지 않고, 0점을 줘서 이중으로 감점하지도 않는다.
- 하위 의무에 `na`가 된 이유를 리포트에 남긴다: "처리방침이 확인되면 평가합니다."
- `depends_on`의 대상이 없거나 순환하면 지식 베이스 로더가 스키마 오류를 낸다.
- 상태 결정은 점수 모델이 한다 ([docs/scoring.md](../scoring.md) 3장 5번).

#### 상위 의무가 실패했을 때의 안내 (`parent_hint`)

하위 의무가 `na`가 되어도 하위 의무가 감지한 사실은 버리지 않는다. 하위 의무에 `parent_hint`를 적으면, 상위 의무의 최종 상태가 **`fail`**일 때 상위 의무의 Finding에 "새로 만들 처리방침에 포함할 항목"으로 붙는다.

```yaml
- id: privacy/policy-contents
  depends_on: privacy/policy-page
  parent_hint:                       # 여러 줄이면 배열
    - "수집 항목: {personal_forms.fields[kind!=other].kind}"
    - "분류되지 않은 항목: {personal_forms.fields[kind=other].label(name)} — 처리방침에 알맞은 이름으로 적으세요"
- id: privacy/overseas-transfer
  depends_on: privacy/policy-page
  parent_hint: "해외 서버로 이전될 수 있음: {overseas_services}"   # 지역 선택 가능한 서비스가 있어 국가를 단정하지 않는다
- id: privacy/analytics-disclosure
  depends_on: privacy/policy-page
  parent_hint: "분석 도구: {analytics_scripts.vendor}"
- id: privacy/cookie-consent
  depends_on: privacy/policy-page
  parent_hint: "쿠키 사용 사실과 거부 방법"
```

- 붙는 조건: ① 상위 최종 상태가 `fail` ② 하위 의무의 `applies_when`이 참 (적용 조건이 거짓이면 붙이지 않는다). 상위가 `needs_review`·`partial`이면 붙이지 않는다 (처리방침이 있을 수 있어 "새로 만들" 대상이 아니다).
- `{...}`는 Fact 키(점으로 하위 필드)이며 [facts.md](facts.md)에 있어야 한다. 없으면 로더 스키마 오류. Fact 값으로 채운다. 배열은 중복을 빼고 ", "로 잇는다. **채울 값이 비면 그 줄은 `policyTodo`에서 뺀다** ("확인 필요"로 채우지 않는다). 문구는 YAML에만 쓴다.
- 자리표시자 경로 문법: `fields[kind=other]`·`fields[kind!=other]`는 배열 원소를 거른다. 마지막 칸 `label(name)`은 "라벨(이름)"으로 보이고, 한쪽만 있으면 그 값만 보인다. 표시 이름(`labels.yaml`)은 거르기를 뺀 경로(`personal_forms.fields.kind`)로 찾는다.
- 순서는 지식 베이스 순서. 점수·상태·판정에는 영향이 없다 (하위 의무는 `na` 그대로).
- 리포트 필드는 `Finding.policyTodo` ([report-schema.md](report-schema.md)).

### 3.5 설정 파일 `pages` 지정

`signoff.config.json`의 `pages`에 지정한 페이지는 `PageRoute { source: "config", kind }`로 들어가며, **정적 흔적 판정보다 우선한다.** `--live`에서 같은 origin 주소를 열 수 있으면 응답 결과가 설정보다 우선한다 (설정은 "어디에 있는지"를, 렌더링은 "실제로 열리는지"를 정한다).

| 모드 · 주소 | 결과 | `Result.configPage` |
|---|---|---|
| 정적, 같은 origin 경로(`/refund`) | `pass`. `trace`를 보지 않는다 | `{ verified: false }` |
| 정적 또는 `--live`, 외부 URL(노션 등) | 열지 않고 `pass`. 리포트에 "설정으로 지정됨(미검증)" | `{ verified: false }` |
| `--live`, 같은 origin, 200 + 렌더링 본문에 그 의무의 `trace`가 있음 | `pass`. 본문을 `pages[].text`에 넣는다 | `{ verified: true, httpStatus: 200 }` |
| `--live`, 같은 origin, 200 + `trace` 없음 | `needs_review` (`certain: false`). "설정에 지정한 페이지가 열렸지만 해당 내용이 보이지 않습니다" | `{ verified: false, httpStatus: 200 }` |
| `--live`, 같은 origin, 404·410 | **확실한 실패** (`fail`, `certain: true`) → 치명이면 차단. 메시지 "설정에 지정한 페이지가 없습니다 (404)" | `{ verified: true, httpStatus }` |
| `--live`, 같은 origin, 401·403 또는 로그인 리다이렉트 | `needs_review` (`certain: false`). "로그인이 필요한 페이지라 확인하지 못했습니다" | `{ verified: false, httpStatus }` |
| `--live`, 같은 origin, 5xx·시간 초과 | `needs_review` (`certain: false`) | `{ verified: false, httpStatus? }` |

- **200만으로 통과시키지 않는다.** SPA는 없는 주소에도 `index.html`을 200으로 돌려주기 때문이다. 렌더링이 끝난 본문(정규화 후)에 그 의무의 `trace`가 하나라도 있어야 통과다.
- 본문이 시작 페이지와 똑같으면(`same_as_start`) SPA 기본 화면으로 보고 흔적이 있어도 확인 필요다. 기본 화면의 푸터에 "이용약관" 링크가 있으면 흔적만으로는 구분할 수 없기 때문이다. 이런 페이지는 `pages`에 "있음"으로 넣지 않는다.
- 그래서 `pages`로 지정할 수 있는 의무(`privacy/policy-page`, `ux/terms-page`, `commerce/refund-policy`)는 등급과 상관없이 `trace`가 있어야 한다. 없으면 로더 스키마 오류.
- 리다이렉트는 따라가서 최종 응답으로 판정한다. **로그인 리다이렉트**는 최종 URL의 경로가 지정 경로와 다르고, 최종 페이지에 `input[type=password]`가 있는 경우다.
- 외부 URL의 본문을 보는 하위 의무(`page_text_contains`)는 `unknown` → 확인 필요가 된다.
- 다른 origin 주소는 어떤 모드에서도 열지 않는다 (`--live`는 사용자가 준 URL만 연다).
- `confirmations`는 이 표보다 우선한다 (scoring.md 3장 4번).

### 3.6 의무 분리: 동의 전 추적 쿠키

동의 전 추적 쿠키 검사(`cookies_before_consent`, `--live`)는 `privacy/cookie-consent`의 증거가 아니라 **별도 의무 `privacy/cookie-before-consent`**로 둔다. 처리방침 유무와 상관없이 쿠키 동작 자체를 보는 검사이므로 `depends_on`을 걸지 않는다. `privacy/cookie-consent`는 처리방침의 쿠키 항목만 본다. 구현은 6단계.

## 4. 1차 의무 목록

기획서 3장·5.2의 항목을 지식 베이스 id로 옮긴 것이다. 법령 내용과 메시지는 YAML에만 쓴다. 기획서 표 하나가 여러 의무로 나뉠 수 있다.

| id | 기획서 | 영역 | check | L·I·P | 적용 조건 | depends_on | 단계 |
|---|---|---|---|---|---|---|---|
| `security/secret-exposure` | SEC-01 | security | auto | 2·3·3 | 항상 | — | 5 |
| `security/db-access` | SEC-02 | security | auto | 2·3·3 | `uses_supabase` 또는 `uses_firebase` | — | 5 |
| `security/rls-open-write` | SEC-02 (누구나 수정·삭제) | security | auto (`confirmable`) | 2·3·3 (2026-12-04 2·3·2에서 올림) | `uses_supabase` | — | 5 |
| `security/authz-owner-check` | SEC-02 (로그인만 확인하는 수정·삭제) | security | auto | 2·3·3 | `supabase_migrations` 또는 `firebase_rules_files` (정책 파일이 없으면 N/A) | — | 권한 |
| `security/authz-login-only` | SEC-02 (로그인만 확인하는 읽기·추가, Firebase 소유자 필드 바꿔치기) | security | semi | 2·3·2 | `supabase_migrations` 또는 `firebase_rules_files` | — | 권한 |
| `security/public-storage` | SEC-02 (공개 Storage) | security | semi | 2·3·2 | `storage_calls`·`storage_configs`·`public_storage_buckets` 중 하나 | — | 권한 |
| `security/privileged-functions` | SEC-02 (security definer·anon 권한) | security | semi | 2·3·2 | `supabase_migrations` | — | 권한 |
| `security/admin-api` | SEC-03 (관리자 API 역할 확인) | security | semi | 2·3·2 | `admin_api_routes` | — | 권한 |
| `security/idor` | SEC-03 (주소 ID 소유자 확인) | security | semi | 2·3·2 | `id_routes` | — | 권한 |
| `security/dangerous-patterns` | SEC-03 | security | semi | 2·3·2 | 항상 | — | 5 |
| `security/dependencies` | SEC-04 | security | auto | 2·3·2 | `dependency_audit` (네트워크 켬) | — | 7 |
| `privacy/policy-page` | PRIV-01 | privacy | auto | 3·2·3 | `collects_personal_info` | — | 4 |
| `privacy/policy-contents` | PRIV-01 필수 항목 | privacy | semi | 3·2·2 | `collects_personal_info` | `privacy/policy-page` | 4 |
| `privacy/overseas-transfer` | 4.2 예시 | privacy | semi | 3·2·2 | `collects_personal_info` + `overseas_services` | `privacy/policy-page` | 4 |
| `privacy/analytics-disclosure` | PRIV-02 | privacy | auto | 3·2·2 | `analytics_scripts` | `privacy/policy-page` | 4 |
| `privacy/embed-disclosure` | PRIV-03 | privacy | auto | 2·2·2 | `external_embeds` | `privacy/policy-page` | 4 |
| `privacy/consent-checkbox` | PRIV-04 | privacy | auto | 3·2·3 | `collects_personal_info` | — | 4 |
| `privacy/minimal-collection` | PRIV-05 | privacy | semi | 3·2·2 | `collects_personal_info` | — | 7 |
| `privacy/cookie-consent` | PRIV-06 | privacy | semi | 2·2·3 | `analytics_scripts` | `privacy/policy-page` | 4 |
| `privacy/account-deletion` | 회원 탈퇴 (로그인 뒤 화면) | privacy | semi | 2·2·2 | `live_session` + `auth_signals` | — | 로그인 |
| `privacy/cookie-before-consent` | PRIV-06 동의 전 쿠키 | privacy | auto | 2·2·3 | `analytics_scripts` + `scan_mode = live` | — | 6 |
| `commerce/business-info` | COM-01 | commerce | semi | 3·2·3 | `payment_sdks` | — | 7 |
| `commerce/refund-policy` | COM-02 | commerce | semi | 3·2·3 | `payment_sdks` | — | 7 |
| `commerce/terms-display` | LEGAL-01 (결제 시) | commerce | auto | 3·2·3 | `payment_sdks` | — | 7 |
| `ux/terms-page` | LEGAL-01 (무료 서비스) | ux | auto | 1·2·3 | 결제 없음 + (`auth_signals` 또는 `user_content`) (2026-12-04 좁힘: 정보 제공 사이트는 N/A) | — | 4 |
| `advertising/unsupported-claims` | AD-01 | advertising | semi | 3·2·2 | 항상 | — | 7 |
| `advertising/fake-reviews` | AD-02 | advertising | semi | 3·2·2 | `review_components` | — | 7 |
| `accessibility/img-alt` | A11Y-01 | accessibility | auto | 2·1·3 | `img_missing_alt` | — | 4 |
| `accessibility/color-contrast` | A11Y-02 | accessibility | auto | 2·1·3 | `scan_mode = live` | — | 6 |
| `accessibility/keyboard-form` | A11Y-03 | accessibility | auto | 2·1·3 | `scan_mode = live` | — | 6 |
| `accessibility/axe-summary` | A11Y-04 | accessibility | semi | 2·1·3 | `scan_mode = live` | — | 6 |
| `ux/button-labels` | UX-01 | ux | semi | 1·1·3 | 항상 | — | 7 |

처리방침 본문을 보는 의무는 모두 `privacy/policy-page`에 의존한다 (3.4).

**약관 의무 분리**: 결제 기능이 있으면 전자상거래법상 사이버몰 이용약관 표시 의무로 `commerce/terms-display`(법적 의무, `principle` 필수)를 적용하고, 결제가 없는 무료 서비스에는 `ux/terms-page`를 운영 권고(L1, `principle` 생략)로 적용한다. 단 로그인 기능(인증 신호 강·약)이나 사용자 게시물(파일 업로드 입력, `services.yaml` `user_content` 호출)이 있을 때만이다. 로그인·게시물이 없는 정보 제공 사이트는 N/A (2026-12-04). 메시지는 상황별(회원 가입 / 게시물)로 다르다. 둘은 동시에 적용되지 않는다. 약관은 연결 화면(링크)으로 표시해도 된다.

`commerce/terms-display`는 L3·I2·P3 = 18(치명)이다. 근거는 사업자 정보(COM-01)와 같은 전자상거래법 제10조 제1항이고(조문은 확인 전, `references`에 둔다), 결제 앱에서 약관 누락이 흔하다(P3). 치명 항목이므로 `trace`가 필요하고, 확실성 규칙(흔적이 없을 때만 차단)을 그대로 적용한다.

`privacy/embed-disclosure`는 근거 조문이 불명확해 L2로 두고 `TODO-확인필요`를 유지한다. 추적형 임베드를 `privacy/analytics-disclosure`에 합칠지는 검토 중이다.

`privacy/policy-contents`, `privacy/overseas-transfer`는 기획서 5.2 표에 따로 없어 4.2 예시 값(3·2·2)을 따랐다.

## 5. 예시

```yaml
- id: privacy/consent-checkbox
  category: privacy
  check: auto
  factors: { L: 3, I: 2, P: 3 }   # L3: 동의 절차는 조문상 의무 / I2: 과태료·분쟁 / P3: 바이브코딩 폼에서 흔히 빠짐
  trigger: collects_personal_info
  evidence:
    - every: { fact: personal_forms, field: consent.present }
    - none:  { fact: personal_forms, field: consent.optional_prechecked }

- id: privacy/policy-page
  category: privacy
  check: auto
  factors: { L: 3, I: 2, P: 3 }
  trigger: collects_personal_info
  # 흔적: 처리방침 문구 또는 그 텍스트의 링크. "개인정보 수집·이용 동의" 같은 일반 문구는 흔적이 아니다
  trace: ["개인정보처리방침", "privacy policy"]
  evidence:
    # 페이지·푸터 링크(외부 노션 포함)가 있으면 통과
    - page_exists: { kind: privacy, match: ["privacy", "개인정보처리방침"] }
  # 흔적 없음 → 확실한 실패(차단) / 흔적은 있는데 페이지 없음 → 확인 필요

- id: commerce/refund-policy
  category: commerce
  check: semi
  factors: { L: 3, I: 2, P: 3 }
  trigger: payment_sdks
  # 법적 요구는 청약철회 정보 고지이지 전용 페이지가 아니다
  # "환불" 단독은 일반 단어라 흔적이 아니다
  trace: ["청약철회", "환불정책", "환불규정", "환불안내", "취소·환불", "교환·반품", "교환/반품", "반품안내"]
  evidence:
    - any:
        - page_exists: { kind: refund, match: ["refund", "환불정책", "환불규정", "청약철회"] }
        - text_contains: { fact: pages, field: text, any_of: $trace }   # 약관·결제 화면 등 페이지 본문
        - text_contains: { fact: footer_text, any_of: $trace }          # 모든 페이지 하단
  # 흔적이 코드·렌더링 결과 어디에도 없음 → 차단 / 흔적이 컴포넌트에만 있음(예: 로그인 뒤 결제 화면) → 확인 필요
  message: 청약철회(환불) 기간·방법 안내가 보이지 않습니다.
  fix: >-
    약관, 결제 화면 또는 푸터에 청약철회(환불) 기간·방법을 적으세요.
    이미 다른 곳(외부 페이지 등)에 안내하고 있다면 signoff.config.json의 pages.refundPolicy에 주소를 지정하거나,
    직접 확인한 뒤 confirmations에 "commerce/refund-policy": "pass"를 적으세요.

- id: commerce/business-info
  category: commerce
  check: semi
  factors: { L: 3, I: 2, P: 3 }
  trigger: payment_sdks
  # "상호", "대표"는 일반 단어라 흔적에서 뺀다
  trace: ["사업자등록번호", "통신판매업", { regex: '\d{3}-\d{2}-\d{5}' }]
  evidence:
    # 4개 → 통과 / 흔적 있고 일부 → 확인 필요 / 흔적 없음 → 차단
    - text_contains:
        fact: all_text
        field: text
        all_of:
          - ["상호"]
          - ["대표자", "대표"]
          - ["사업자등록번호", { regex: '\d{3}-\d{2}-\d{5}' }]
          - ["통신판매업"]

- id: ux/button-labels
  category: ux
  check: semi
  factors: { L: 1, I: 1, P: 3 }
  evidence:
    - text_absent: { fact: buttons, field: label, exact: true, any_of: ["", "클릭", "여기", "확인", "버튼", "click", "here"] }
```

## 6. 서비스 대응표 `knowledge/kr/services.yaml`

`overseas_services` Fact를 만드는 데이터다. 패키지·호스트 → 서비스 대응을 코드에 쓰지 않는다. zod로 검증하고, 오류면 종료 코드 2.

```yaml
# 해외 서버로 이전될 수 있는 서비스. 지역 선택이 가능한 서비스가 있으므로 국가는 적지 않는다.
services:
  - name: Supabase                     # 리포트에 보이는 이름
    packages: ["@supabase/*"]          # dependencies 이름. * 는 접두어 일치
    hosts: ["*.supabase.co"]           # 코드에 나온 호출 호스트
    files: ["supabase/**"]             # 있으면 사용으로 본다 (선택)
  - name: OpenAI
    packages: ["openai"]
    hosts: ["api.openai.com"]

# 환경 변수 이름 (키 노출 판정, facts.md 6장)
env_names:
  public: [FIREBASE_API_KEY, SUPABASE_ANON_KEY, SUPABASE_PUBLISHABLE_KEY]   # 공개용: 비밀값으로 보지 않음
  restricted: [GOOGLE_MAPS_API_KEY]                                        # 공개되지만 제한 필요: 확인 필요
```

- `name`과 `packages`·`hosts`·`files` 중 하나 이상은 필수.
- 문구는 항상 "해외 서버로 이전될 수 있음"이다. 실제 이전 여부·국가는 사용자가 확인한다 (`privacy/overseas-transfer`는 `semi`).
- 패키지 이름은 추측하지 않는다. 항목을 추가할 때 npm에 실제로 있는지 확인한다.
- `env_names`는 클라이언트 접두사(`NEXT_PUBLIC_`, `VITE_`, `REACT_APP_`, `EXPO_PUBLIC_`, `NUXT_PUBLIC_`, `PUBLIC_`)를 뗀 이름이 같거나 `_이름`으로 끝나면 맞는다 (`NEXT_PUBLIC_MYAPP_FIREBASE_API_KEY` → `FIREBASE_API_KEY`).

`secret_detection`: 키 탐지 정확도 기준 (2026-12-05). `entropy`(`hex`·`upper_digit`·`mixed`마다 `{ exclude, certain }`, 비트/글자), `secret_names`(가능성을 높이는 변수 이름 낱말), `css_attrs`(가능성을 낮추는 CSS 클래스 속성). 단계와 측정 근거는 [scoring.md](../scoring.md) "키 탐지 기준값". 서비스별 키 형식(접두사·길이·허용 글자)은 코드(`src/rules/static/secrets.ts`)에 둔다.

`tracking_cookies`: 동의 전 추적 쿠키로 볼 쿠키 이름 패턴 (`*`는 아무 글자). 예: `_ga`, `_ga_*`, `_gid`, `_fbp`. 공개 설치 안내에 나오는 이름만 적는다.

## 7. 표시 이름 `knowledge/kr/labels.yaml`

Fact에 들어 있는 영문 값(`email`, `ga4` 등)을 사용자에게 보이는 이름으로 바꾸는 데이터다. 코드에 쓰지 않는다. zod로 검증하고, 오류면 종료 코드 2.

```yaml
personal_forms.fields.kind:     # Fact 경로 (첫 부분은 facts.md에 있는 키)
  email: 이메일
  birth: 생년월일
analytics_scripts.vendor:
  ga4: Google Analytics 4
```

- `parent_hint`의 `{경로}`를 채울 때 이 표를 쓴다. 표에 없는 값은 그대로 쓴다.
- 제품 이름은 공식 표기를 따른다.

## 8. 메시지 필수 규칙

`fail`·`needs_review`가 될 수 있는 의무에는 `message`와 `fix`가 **반드시** 있어야 한다. 없으면 로더 스키마 오류. 모든 증거 유형이 실패할 수 있으므로, 사실상 모든 의무에 필요하다.

## 9. 법적 근거 `principle`

```yaml
principle:
  law: 개인정보 보호법
  article: TODO-확인필요          # 사람이 law.go.kr 원문으로 확인하기 전에는 이 값
  source: null                    # 확인한 law.go.kr 원문 주소
  verified_at: null               # 사람이 law.go.kr 원문으로 확인한 날짜 (YYYY-MM-DD)
  references:                     # 2차 자료에서 본 조문 후보 (source가 아니다)
    - candidate: 법 제30조, 시행령 제31조
      basis: 개인정보보호위원회 안내, 법무법인 자료 (2차 자료)
      note: 2026.3.10 개정(법률 제21445호, 2026.9.11 시행)으로 항·호 번호가 바뀌었을 수 있음
technical_reference:              # 법령이 아닌 기술 기준 (principle 밖, 선택)
  - name: 한국형 웹 콘텐츠 접근성 지침(KWCAG)
    item: TODO-확인필요
```

- **필수 영역**: `privacy`, `commerce`, `advertising`, `accessibility`. `security`, `ux`는 선택. 없으면 로더 오류.
- **확인 상태는 두 값이 함께 움직인다.**
  - 미확인: `article: TODO-확인필요`, `source: null`, `verified_at: null`
  - 확인됨: `article`에 조문, `source`에 law.go.kr 주소, `verified_at`에 날짜
  - 하나만 채워지면(예: `article`은 TODO인데 `verified_at`에 날짜) 로더 오류.
- `verified_at`은 **사람이 law.go.kr 원문으로 확인한 날짜만** 뜻한다. 2차 자료는 `references`에만 적는다.
- 리포트에는 적용된 의무 중 조문 미확인 의무 목록을 남긴다 (`report-schema.md` `knowledge.unverified`). 터미널에는 "조문 미확인 의무 N개"로, 근거 줄에는 "조문 확인 전"으로 보인다.

