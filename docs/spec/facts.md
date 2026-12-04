# Fact 명세

탐지 규칙(Detector)이 만드는 사실(Fact)의 목록이다. **여기 없는 키는 만들지 않는다.** 새 키가 필요하면 이 문서부터 고친다.

```ts
interface Fact {
  key: string;
  value: unknown;
  location?: { file?: string; line?: number; url?: string };
}
```

## 공통 규칙

- 키는 `snake_case`. 같은 사실에 두 이름을 만들지 않는다.
- Fact는 **사실만** 담는다. "위반", 점수, 심각도, 법령 문구는 넣지 않는다.
- 판단에 쓰이는 단어 목록(광고 문구, 모호한 버튼 문구, 과도한 수집 항목 등)은 지식 베이스(YAML)에 두고, Detector는 원재료(텍스트, 라벨, 필드 종류)만 넘긴다.
- 배열 Fact의 각 원소는 가능하면 `file`, `line`을 갖는다. 평가기는 이 값으로 Finding 위치를 만든다.
- 찾은 것이 없으면 배열 Fact는 빈 배열 `[]`로 낸다. **불리언 Fact가 없으면 `false`로 본다.**
- 비밀값은 Fact에 원문을 넣지 않는다. `masked`(앞 4자 + `****`)만 넣는다.
- 텍스트 값은 원문 그대로 넣는다. 비교 직전 정규화는 평가기가 한다(`evidence-dsl.md`의 정규화 규칙).
- 파일 경로는 프로젝트 루트 기준 상대 경로, `/` 구분자.

## 공통 타입

```ts
type Loc = { file: string; line: number };

interface PageRoute {
  path: string;                  // "/privacy", 외부 링크면 링크가 걸린 주소 그대로
  file?: string;                 // "app/(legal)/privacy/page.tsx"
  external?: string;             // 외부 링크로 대체한 경우의 URL
  source: "file-route" | "code-route" | "footer-link" | "config" | "live";
  kind?: "privacy" | "terms" | "refund";  // 설정 파일로 지정한 경우에만 채워짐
  link_text?: string;            // 푸터 링크 텍스트
  title?: string;                // <h1> 또는 <title> 텍스트
  text?: string;                 // 페이지 본문 텍스트. 정적으로 못 읽으면 없음
  // --live에서 연 페이지만 (evidence-dsl.md 3.5)
  http_status?: number;          // 최종 응답 코드. 시간 초과·연결 실패는 0
  final_url?: string;            // 리다이렉트를 따라간 뒤 주소
  login_redirect?: boolean;      // 최종 경로가 요청 경로와 다르고 최종 페이지에 input[type=password]가 있음
  same_as_start?: boolean;       // 시작 페이지와 본문이 같음 (SPA가 없는 주소에 돌려주는 기본 화면)
}
```

## 1. 프로젝트 (src/scanner)

| 키 | 타입 | 생성 | 설명 | 단계 |
|---|---|---|---|---|
| `scan_mode` | `"static" \| "live"` | scanner | `--live` 사용 여부 | 2 |
| `region` | `"kr" \| "global"` | scanner | `--region` (또는 설정 파일 `region`) 값 | 6 |
| `framework` | `"next-app" \| "next-pages" \| "react-router" \| "vite" \| "static-html" \| "unknown"` | scanner | 주 라우팅 방식. 하위 폴더 앱이 있으면 첫 화면 앱(`apps` 중 framework가 unknown이 아닌 첫 앱)의 값 (2026-12-05). 우선순위 next-app > next-pages > react-router > vite > static-html. 의존성은 `dependencies`와 `devDependencies`를 모두 본다 (vite는 보통 devDependencies) | 2 |
| `apps` | `{ dir: string; framework: string }[]` | scanner (`apps.ts`) | 찾은 앱 폴더 (2026-12-05). `dir`은 저장소 기준(`""` = 검사 대상 루트). 루트(package.json이 있거나 화면이 있을 때) + 하위 폴더 중 화면 프레임워크 의존성(next·react·vite·vue·svelte 등)을 쓰거나 `workspaces`·`pnpm-workspace.yaml`에 적힌 폴더. `node_modules`·`.next`·`dist`·`build` 안은 뺀다. 프레임워크 감지·라우트 해석은 앱 폴더 기준 경로로 하고, 파일 위치는 저장소 기준으로 되돌린다. 루트 앱은 하위 앱 폴더의 파일을 보지 않는다 | 2 |
| `dependencies` | `string[]` | scanner | 모든 앱 package.json의 dependencies + devDependencies 이름 (합집합, 2026-12-05) | 2 |
| `uses_supabase` | `boolean` | scanner | `@supabase/*` 의존성 또는 `supabase/` 폴더 | 2 |
| `uses_firebase` | `boolean` | scanner | `firebase`, `firebase-admin` 의존성 또는 `firebase.json` | 2 |
| `uses_openai` | `boolean` | scanner | `openai` 의존성 또는 `api.openai.com` 호출 | 2 |
| `uses_anthropic` | `boolean` | scanner | `@anthropic-ai/sdk` 의존성 또는 `api.anthropic.com` 호출 | 2 |
| `uses_vercel` | `boolean` | scanner | `vercel.json` 또는 `@vercel/*` 의존성 | 2 |
| `overseas_services` | `string[]` | scanner | `knowledge/kr/services.yaml`의 대응표(패키지·호출 호스트·설정 파일 → 서비스 표시 이름)와 맞는 서비스, 대응표 순서. 대응표는 코드에 두지 않는다 | 3 |
| `unsupported_platforms` | `{ name: string; kind: string } & Loc[]` | scanner | `services.yaml` `unsupported`(React Native, Expo, Flutter, Electron 등)와 맞는 유형. 있으면 판정은 참고용 (cli.md 4장) | 7 |
| `payment_sdks` | `{ name: string } & Loc[]` | scanner | `knowledge/kr/services.yaml` `payments`의 패키지(의존성)·SDK 스크립트 주소와 맞는 결제 서비스. 위치는 `package.json` 줄 또는 스크립트가 있는 줄 | 7 |
| `dependency_audit` | `{ name: string; version: string; vulns: string[]; relation: "direct" \| "indirect"; scope: "prod" \| "dev"; via?: string; details?: { id: string; severity: Severity }[]; severity?: Severity }[]` | adapters/osv | OSV로 조회한 패키지 **전부** (취약점이 없으면 `vulns: []`, 있으면 OSV id 목록). `package-lock.json`의 공개 레지스트리(`registry.npmjs.org`) 패키지만 조회한다. `relation`·`scope`·`via`는 lock 파일에서 계산하며 OSV에는 보내지 않는다 (`via`: 간접 의존성을 끌어온 직접 의존성). `--no-network`이거나 lock 파일이 없거나 조회에 실패하면 **Fact를 만들지 않는다** (N/A). 등록 시기·다운로드 수(지어낸 패키지 탐지)는 다음 단계 | 7 |
| `dependency_groups` | `{ top: string; packages: number; vulns: number; severity: Severity; deployed: boolean; deployed_severity?: Severity }[]` | `dependencies` (scan) | 취약점이 있는 패키지를 상위 패키지(`via`, 직접 의존성이면 자기 자신)별로 묶은 것 (2026-12-05). `vulns`는 서로 다른 취약점 id 수, `deployed`는 개발용이 아닌 패키지가 하나라도 있음, `deployed_severity`는 그 배포 패키지 중 가장 높은 심각도(개발용만이면 없음). `Severity` = `"critical" \| "high" \| "moderate" \| "low" \| "unknown"`: OSV 상세(`GET /v1/vulns/{id}`)의 GHSA `database_specific.severity`, 없거나 조회 실패면 unknown | 5 |

## 2. 페이지 (src/scanner/routes)

| 키 | 타입 | 생성 | 설명 | 단계 |
|---|---|---|---|---|
| `pages` | `PageRoute[]` | 라우트 해석기 | 모든 페이지. 설정 파일 > live > 정적 해석 > 푸터 링크 순으로 병합 (같은 path는 우선순위 높은 것 유지). 정적 페이지 본문(`text`)은 보이는 글자만 모은다: `role: data` 조각은 넣지 않는다 (2026-12-05, 정밀도 재설계 3단계) | 4 |
| `footer_links` | `{ text: string; href: string } & Loc[]` | 라우트 해석기 | `<footer>` 안의 링크 | 4 |
| `footer_text` | `string` | 라우트 해석기 | `<footer>` 안 텍스트 전체 (사업자 정보 확인용) | 4 |

해석 규칙
- **next-app**: `app/**/page.{tsx,jsx,ts,js}`. `(group)` 폴더는 주소에서 뺀다. `_` 로 시작하는 폴더, `@slot` 폴더는 제외.
- **next-pages**: `pages/**/*.{tsx,jsx,ts,js}`. `_app`, `_document`, `api/` 제외. `index`는 상위 경로.
- **static-html**: 루트와 `public/`의 `*.html`. `index.html` → `/`, 그 외 `/<이름>.html`.
- **vite** (`vite` 의존성): react-router가 있으면 react-router 해석기를 쓴다. 없으면 단일 페이지 앱으로 보고 `/`(index.html)의 본문에 `src/`의 화면 텍스트를 더한다. 멀티 페이지: `vite.config`의 `build.rollupOptions.input`에 적은 `.html`과 하위 폴더의 `index.html`(`sub/index.html` → `/sub/`)도 페이지다.
- **react-router** (7단계, `source: "code-route"`): `react-router`·`react-router-dom`을 import하는 파일의 `<Route path>` JSX와 `{ path: "...", element: <X /> }` 객체. 페이지 파일은 `element` 컴포넌트의 import 경로로 찾는다. 상대 경로(`privacy`)는 `/privacy`로, `*`는 제외. 중첩 라우트의 부모 경로는 합치지 않는다.
- 공통 제외: `node_modules`, `.git`, `.next`, `dist`, `build`, `coverage`.

## 3. 개인정보 (src/rules/static)

| 키 | 타입 | 생성 | 설명 | 단계 |
|---|---|---|---|---|
| `personal_forms` | `PersonalForm[]` | `forms` | **확실한** 개인정보 폼 (2026-12-05 바뀜, scoring.md T213). 칸 종류는 강한 신호로만 정한다: `type` email·tel, `autocomplete`(name·email·tel·bday·street-address·postal-code 등), 라벨·placeholder가 개인정보 낱말(이메일·전화·휴대폰·연락처·생년월일·성별·주소·배송지·우편번호·주민등록번호·이름·성명·실명)로 **시작**([필수]·(선택)·* 표시는 뗌), 칸 이름 전체가 개인정보 이름(email, phone, birth, address, full_name 등, 앞의 user·customer·billing·shipping 허용). 그냥 `name`은 약한 신호(`strong: false`). `task-category-name` 같은 복합 이름, "작업 이름" 같은 라벨은 개인정보가 아니다. readOnly·disabled·고정 `value` 칸은 빼고, 이름을 못 찾은 칸은 "(이름 없는 입력칸)". 폼 위치는 `<form>` 줄, 없으면 첫 입력칸 줄. 확실: 강한 신호가 있고 화면 맥락이 낮지 않음, 또는 약한 신호뿐이어도 맥락이 높음(경로에 signup·register·join·login·auth·profile·account·mypage·contact·inquiry·checkout·order·cart·payment·booking). 맥락이 낮은 화면(settings·admin·dashboard·tasks·jobs·config·manage 등)이거나 약한 신호뿐이면 `uncertain_personal_forms`로. 개인정보 필드가 하나 이상 있는 폼. JS·TS는 AST로 읽는다 (2026-12-05): 커스텀 `Checkbox`·`Switch` 컴포넌트(`label` 속성·자식 글자가 라벨)도 체크박스로 보고, 미리 체크는 `defaultChecked`·`checked`(값 없음, `{true}`) 그리고 `useState(true)`로 만든 상태를 `checked`에 넘긴 경우까지 본다. 대문자 입력 컴포넌트(`Input`·`ui.Input`·`TextField`·`Textarea`·`Select`)도 필드로 보고, 종류 신호로 `type`·`name`·`id`·라벨(없으면 `placeholder`), react-hook-form `{...register("이름")}`, zod `.email()` 스키마 필드를 쓴다 (2026-12-05) | 4 |
| `uncertain_personal_forms` | `PersonalForm[]` | `forms` | 개인정보 칸이 있지만 확실하지 않은 폼 (2026-12-05): 약한 신호(칸 이름 `name`)뿐이거나 설정·관리 화면. `collects_personal_info`를 확정하지 않는다. 처리방침·동의 체크박스·최소 수집은 이것만 있으면 확인 필요까지만 (차단 없음) | 4 |
| `auth_signals` | `{ kind: "library" \| "call" \| "screen" \| "session_check" \| "policy"; name: string } & Loc[]` | `auth` | 로그인·가입 신호: 인증 라이브러리(`services.yaml` `auth`: NextAuth, Clerk, Supabase Auth 도우미, Firebase Auth(RN) 등), 로그인·가입 호출(`services.yaml` `auth_calls`), `Login`·`SignUp` 이름의 화면 컴포넌트·파일, 로그인 상태 확인 호출(`services.yaml` `auth_checks`: `auth.getUser`, `onAuthStateChanged` 등, 2026-12-04), 마이그레이션 SQL의 `auth.uid()`·`auth.jwt()`와 Firebase 규칙의 `request.auth`(파일마다 첫 위치 하나, 주석 제외, 2026-12-04). **강도**: `call`은 강한 신호(`collects_personal_info` 확정 → 처리방침 흔적이 없으면 차단), 나머지는 약한 신호(폼이 없으면 개인정보 의무를 확인 필요로) | 7 |
| `collects_personal_info` | `boolean` | `forms` | `personal_forms`가 비어 있지 않거나, 로그인·가입 함수 호출(`services.yaml` `auth_calls`: `auth.signUp`, `auth.signInWithOAuth`, `signInWithEmailAndPassword` 등)이 있음. 이메일 로그인은 이메일·비밀번호를, OAuth 로그인도 최소 이메일·식별자를 받아 저장하므로 호출만으로 확정한다 | 4 |
| `analytics_scripts` | `{ vendor: string } & Loc[]` | `scripts` | `ga4`, `gtm`, `meta_pixel`, `mixpanel`, `kakao_pixel`, `naver_analytics` 등 | 4 |
| `external_embeds` | `{ domain: string; tag: "iframe" \| "script" } & Loc[]` | `scripts` | 외부 도메인 iframe·script. 분석 툴로 이미 분류된 것은 제외 | 4 |

```ts
interface PersonalForm extends Loc {
  fields: { name: string; kind: FieldKind; label?: string } & Loc[];  // label: 화면의 라벨 텍스트
  consent: {
    present: boolean;            // "동의" 라벨이 붙은 체크박스가 하나 이상
    optional_prechecked: boolean; // "선택" 라벨 체크박스가 기본 체크(checked, defaultChecked)
    prechecked: Loc[];            // 그 체크박스가 있는 줄
  };
}
type FieldKind = "email" | "phone" | "name" | "birth" | "gender" | "address" | "rrn" | "password" | "other";
```

`kind`는 input의 `type`, `name`, `id`, `autocomplete`, 라벨 텍스트로 정한다. 개인정보 필드는 `other`, `password`를 뺀 나머지다.

## 4. 콘텐츠·UX (src/rules/static)

| 키 | 타입 | 생성 | 설명 | 단계 |
|---|---|---|---|---|
| `visible_text` | `{ text: string } & Loc[]` | `text` | JSX 텍스트 노드, HTML 본문 텍스트 (주석, script, style 제외). **아직 만들지 않는다**: 광고 문구 검사는 문자열 상수도 보도록 `all_text`를 쓴다 | 7 |
| `all_text` | `{ text: string; source: "jsx" \| "string" \| "markdown" \| "html" \| "i18n" \| "live"; role?: "heading" \| "button" \| "label" \| "link" \| "text" \| "attr" \| "copy" \| "data" } & Partial<Loc>[]` | `text` | **사용자에게 보이는 텍스트 전체.** `role`(2026-12-05, 정밀도 재설계 2단계)은 4.1 "역할" 참고. `live` 조각에는 없다(보이는 글자로 본다). 치명 항목의 흔적 패턴(`trace`) 확인용 (`evidence-dsl.md` 3.3). 수집 범위와 제외 규칙은 아래 4.1 | 4 |
| `buttons` | `{ label: string \| null } & Loc[]` | `content` | `<button>`, `input[type=submit\|button]`, `role="button"`의 라벨. JS·TS는 AST로 안쪽 요소·문자열 식·`t("…")`의 글자까지 모은다. 아이콘뿐이면 `""`, `{label}`처럼 글자 없이 식만 있으면 **동적 라벨 `null`**(라벨 없음이 아니다, 2026-12-05) | 7 |
| `review_components` | `Loc[]` | `content` | 이름에 review·testimonial·후기가 들어간 컴포넌트 | 7 |
| `hardcoded_reviews` | `{ count: number } & Loc[]` | `content` | 후기 컴포넌트 안의 하드코딩 배열(이름 + 별점/본문 필드를 가진 객체 2개 이상). JS·TS는 AST로 센다(중첩 객체가 있어도 된다, 2026-12-05) | 7 |
| `user_content` | `{ kind: "file_upload" \| "db_insert"; name: string } & Loc[]` | `user-content` | 사용자 게시물 신호. `file_upload`: `<input type="file">` (주석 제외), `db_insert`: `services.yaml` `user_content`의 호출(`.insert(`, `addDoc(` 등, 주석·문자열 제외). `ux/terms-page` 적용 조건 | 8 |

### 4.1 `all_text` 수집 범위

**역할 `role`** (2026-12-05, 정밀도 재설계 2단계). `.js`·`.jsx`·`.ts`·`.tsx`·`.mjs`·`.cjs`는 `@babel/parser` AST로 읽고 조각마다 역할을 붙인다. 파서가 읽지 못하는 파일(`.vue`·`.svelte`·깨진 파일)은 아래 정규식 추출을 쓰고 문자열은 `copy`로 둔다.

| role | 대상 |
|---|---|
| `heading`·`button`·`label`·`link` | 가장 안쪽의 `h1`~`h6`·`button`·`label`·`a`(`Link`·`NavLink`) 안의 JSX 글자 |
| `text` | 그 밖의 JSX 글자, JSX 자식 식 안의 문자열(`{"…"}`, 삼항·`&&`, `t("…")`), HTML·마크다운 본문 |
| `attr` | 보이는 속성 값 (`alt`, `title`, `placeholder`, `aria-label`, `label`) |
| `copy` | JSX 밖이지만 화면 문구로 보이는 문자열: HTML 마크업 문자열(`innerHTML`로 넣는 화면), 화면 문구 이름(`title`·`description`·`headline`·`label`·`message`·`name` 등, `className`·`fileName` 등 제외)의 속성 값·변수, 알림·번역·상태 메시지 호출(`alert`, `toast`, `t`, `setError` 등)의 인자, `textContent`·`innerText` 대입, 다국어 파일 값 |
| `data` | 그 밖의 문자열: 비교값, 상태 코드, 식별자 같은 화면에 보이지 않는 값. 증거의 `visible: true`가 뺀다 |

텍스트가 아닌 것(조각을 만들지 않음): 주석, import·require·export 경로, TypeScript 타입 안의 문자열, 객체 키, 보이지 않는 JSX 속성(`className`, `href`, `src` 등).

**모으는 것** (주석은 모두 뺀다)

| source | 대상 |
|---|---|
| `jsx` | JSX 텍스트 노드, 사용자에게 보이는 속성 값(`alt`, `title`, `placeholder`, `aria-label`, `label`) |
| `string` | `.ts`·`.tsx`·`.js`·`.jsx`·`.vue`·`.svelte`의 문자열·템플릿 리터럴. 단 import·require·export from 경로, `className`·`class`·`style` 값, 2자 미만은 뺀다 |
| `markdown` | `.md`·`.mdx` 본문 (front matter 제외) |
| `html` | `.html`의 본문 텍스트 (`<script>`·`<style>`·주석 제외), `<title>`, 위 속성 값 |
| `i18n` | 다국어 파일의 문자열 값: `locales/**`, `messages/**`, `i18n/**`, `lang/**` 아래 `.json` (키는 빼고 값만) |
| `live` | `--live` 모드에서 렌더링한 모든 페이지의 본문. 정적 소스에 **더한다** (대체하지 않는다) |

**빼는 것** (공통 제외 + 아래)

| 대상 | 이유 |
|---|---|
| 저장소 최상위 `docs/` | 프로젝트 문서. `app/docs/`, `pages/docs/`, `src/docs/` 같은 실제 라우트는 **포함** |
| 최상위의 `README*`, `CHANGELOG*`, `CONTRIBUTING*`, `LICENSE*` | 서비스 화면이 아님 |
| `*.test.*`, `*.spec.*`, `__tests__/`, `__mocks__/` | 테스트 코드 |
| `fixtures/` | 테스트 데이터 |
| `*.stories.*`, `seed/`·`seeds/` 폴더, `seed.*`·`seeds.*` 파일 | 스토리북·DB 시드: 화면에 나오지 않음 (2026-12-05) |
| `node_modules`, `.next`, `dist`, `build`, `coverage`, `.git` | 공통 제외 |

## 5. 접근성 (src/rules/static)

| 키 | 타입 | 생성 | 설명 | 단계 |
|---|---|---|---|---|
| `img_missing_alt` | `{ total: number; missing: number; items: Loc[] }` | `images` | `<img>`, next/image `<Image>`. `alt` 속성 없음만 missing (`alt=""`는 장식 이미지로 인정). JS·TS는 AST로 읽고 `{...props}`가 있으면 alt가 있을 수 있어 missing에 넣지 않는다 (2026-12-05). **이미지가 0개면 Fact를 만들지 않는다** | 4 |

## 6. 보안 (src/rules/static, src/adapters)

| 키 | 타입 | 생성 | 설명 | 단계 |
|---|---|---|---|---|
| `git_tracked` | `string[]` | adapters/git | 수집한 파일 중 git이 추적하는 파일 경로. **git이 없거나 저장소가 아니거나 `git: false`면 Fact를 만들지 않는다** (추적 여부 모름) | 5 |
| `gitignored` | `string[]` | adapters/git / `gitignore` | 수집한 파일 중 무시 규칙에 걸리는 파일 경로. git이 있으면 `git check-ignore`, 없으면 스캔 루트 안의 `.gitignore`들을 직접 해석한다 (fallback) | 5 |
| `env_files` | `{ path: string; gitignored: boolean; git_tracked: boolean \| null }[]` | `secrets` | `.env`, `.env.*` 파일 (`.env.example`, `.env.sample`, `.env.template` 제외). `git_tracked`가 없으면 `null` | 5 |
| `env_files_exposed` | `{ reason: "tracked" \| "not_ignored" } & Loc[]` | `secrets` | `env_files` 중 `git_tracked: true`이거나 `gitignored: false`인 파일. 둘 다면 `tracked` | 5 |
| `session_files_exposed` | `{ reason: "tracked" \| "not_ignored" } & Loc[]` | `secrets` | 프로젝트 안의 로그인 세션 파일(`.json` 중 `"cookies": [`와 `"origins": [`가 모두 있는 Playwright storageState 모양)이 git에 추적되거나 무시되지 않음. 이 도구의 세션은 사용자 홈(`~/.vibe-signoff/sessions`)에 두므로 여기 걸리는 것은 다른 도구가 만든 파일이다 | 8 |
| `secrets_exposed` | `{ rule: string; name?: string; masked: string; via: "hardcoded" \| "public_env" \| "env_file" } & Loc[]` | `secrets` / adapters/gitleaks | 비밀값 후보. `via`: `hardcoded` = 소스 코드에 직접 씀, `public_env` = 클라이언트에 노출되는 변수(`NEXT_PUBLIC_*`, `VITE_*`)에 비밀값, `env_file` = 그 밖의 `.env` 변수. `name`: `.env` 변수 이름, 또는 코드에서 값 바로 앞의 `이름 =`·`이름:`. 값 형식(키 형식, `://아이디:비밀번호@`)이면 이름과 무관하게, 아니면 이름(SECRET·SERVICE_ROLE·PRIVATE_KEY·API_KEY·TOKEN·PASSWORD·DATABASE_URL)으로 판단한다. **공개용으로 설계된 이름(`services.yaml` `env_names.public`)과 제한 필요 이름(`env_names.restricted`)은 제외**. 값 형식 후보 중 **확실한 것만** 여기에 넣는다(2026-12-05): 서비스 형식 + 엔트로피 `certain` 이상 + 맥락이 낮지 않음, 또는 일반 패턴 + 대·소문자·숫자 혼합 + 비밀 이름(`secret_names`)에 대입. 접두사 앞에 영문자·숫자·`-`·`_`가 붙으면 후보가 아니고, 단어 조합 모양·엔트로피 `exclude` 미만은 제외한다. 비밀 이름의 `.env` 변수는 값 모양과 상관없이 여기 | 5 |
| `secrets_suspected` | `secrets_exposed` 원소 `& { reason: "generic" \| "low_entropy" \| "low_context" \| "placeholder" \| "test_key" \| "example_text" }` | `secrets` | 키처럼 보이지만 확실하지 않은 값 (2026-12-05). `placeholder` = `placeholder_suffixes`(EXAMPLE·SAMPLE·DUMMY)로 끝남, `test_key` = Stripe `sk_test_`·`rk_test_`(실제 결제 없음, `.env`의 비밀 이름 변수여도). `known_examples`(AWS 문서 예시 키)는 후보에서 뺀다. `example_text` = placeholder·title·alt·aria-label 값이나 보이는 안내 문구(역할이 `data`가 아닌 조각) 안의 비밀값 모양 — 예시일 수 있어 확실해도 확인 필요까지만. `://아이디:비밀번호@`의 비밀번호가 자리표시(`placeholder_passwords`: user, pass, password, `****`, `<password>`, `${PASS}` 등)면 후보에서 뺀다 (2026-12-05). `generic` = 접두사만 맞는 일반 패턴(대·소문자·숫자 혼합 + 비밀 이름 대입이 아님), `low_entropy` = 엔트로피가 `exclude` 이상 `certain` 미만, `low_context` = CSS 클래스(`css_attrs`)·import 경로·URL 안. 기준은 `services.yaml` `secret_detection`, 단계 표는 [scoring.md](../scoring.md) "키 탐지 기준값" | 8 |
| `secrets_ignored` | `{ via: "comment" \| "config"; rule: string; masked: string } & Loc[]` | `secrets` | 예외 처리한 키 후보 (확실·확인 필요 모두). `comment` = 같은 줄이나 바로 윗줄에 `vibe-signoff-ignore`, `config` = 설정 `allowSecrets`("경로 glob" 또는 "경로:줄"). 리포트 `notes`에 건수를 표시한다 | 8 |
| `public_keys_needing_restriction` | `{ name: string } & Loc[]` | `secrets` | `.env`의 변수 중 이름이 `services.yaml` `env_names.restricted`(Google Maps 키 등)에 맞는 것. 공개되지만 허용 도메인·API 제한이 필요한 키 | 5 |
| `supabase_migrations` | `string[]` | `supabase` | `supabase/` 아래 `.sql` 파일 경로 (경로순) | 5 |
| `supabase_tables_without_rls` | `{ table: string } & Loc[]` | `supabase` | 마이그레이션 SQL에서 `create table` 후 `enable row level security`가 없는 public 테이블. 여러 파일이면 경로순으로 읽어 마지막 상태(`disable`이 뒤에 오면 꺼짐) | 5 |
| `supabase_open_policies` | `{ table: string; command: "select" \| "insert" \| "update" \| "delete" \| "all" } & Loc[]` | `supabase` | 마이그레이션 SQL의 `create policy` 중 `using (true)` 또는 `with check (true)`인 public 테이블 정책. `for`가 없으면 `all`. `to authenticated`뿐인 정책은 "로그인한 누구나"라 제외하고 `authz_login_only`로 본다 | 5 |
| `supabase_from_calls` | `Loc[]` | `supabase` | 코드에서 Supabase 클라이언트로 테이블을 읽고 쓰는 호출 (`.from("테이블")`). `@supabase/*`를 import하거나 `supabase` 식별자를 쓰는 파일만 | 5 |
| `service_role_in_client` | `Loc[]` | `supabase` | 클라이언트 번들 대상 파일에서 service_role 키·변수 사용, 또는 `NEXT_PUBLIC_`·`VITE_` 변수 이름에 `SERVICE_ROLE` | 5 |
| `firebase_open_rules` | `Loc[]` | `firebase` | `firestore.rules`, `storage.rules`, `database.rules.json`의 `if true` / `".read": true`. `storage.rules`의 읽기 전용 `if true`는 제외하고 `public_storage_buckets`로 본다 | 5 |
| `dangerous_patterns` | `{ kind: "eval" \| "dangerously_set_inner_html" \| "cors_wildcard" \| "unauth_api_route" } & Loc[]` | `patterns` / adapters/semgrep | 위험 패턴 위치 `dangerously_set_inner_html`은 JS·TS에서 AST로 `__html` 값의 출처를 본다 (2026-12-05): 코드에 고정된 값(리터럴·상수·함수 선언·import·내장 객체로 만든 계산, 예: shadcn 차트 CSS·테마 초기화 스크립트)이면 넣지 않고, 바깥 값(`useState`·`fetch`·`await`·URL 파라미터·선언을 못 찾은 값·이름이 내용물 같은 props·속성)이 들어가면 넣는다. | 5 |
| `firebase_rules_files` | `string[]` | `authz` | Firebase 규칙 파일 경로 (`firestore.rules`, `storage.rules`, `database.rules.json`). 권한 의무의 적용 조건 (정책을 볼 파일이 있는가) | 5 |
| `authz_login_only` | `{ source: "supabase" \| "firebase"; target: string; command: "select" \| "insert" \| "update" \| "delete" \| "all" } & Loc[]` | `authz` | 로그인 여부만 확인하고 소유자를 비교하지 않는 규칙. Supabase: 정책 조건(수정·삭제·조회는 `using`, 추가는 `with check`)이 `auth.uid() is not null`·`auth.role() = 'authenticated'`뿐이거나, `to authenticated` + `true`. Firebase: `allow ...: if request.auth != null`(·`request.auth.uid != null`)뿐. `target`은 테이블 또는 바로 앞 `match` 경로. Firebase `read`·`get`·`list` → `select`, `create` → `insert`, `write` → `all` | 5 |
| `firebase_owner_field_unchecked` | `{ field: string; target: string } & Loc[]` | `authz` | Firebase `allow update`·`write`가 `resource.data.<필드> == request.auth.uid`만 보고 `request.resource.data`는 보지 않음 (소유자 필드를 바꿔 문서를 가로챌 수 있음) | 5 |
| `public_storage_buckets` | `{ name: string } & Loc[]` | `authz` | 공개 파일 저장소. 마이그레이션 SQL의 `insert into storage.buckets ...`에 `true`, 코드의 `createBucket("이름", { public: true })`, `storage.rules`의 읽기 전용 `if true`(`name`은 `match` 경로) | 5 |
| `storage_calls` | `Loc[]` | `authz` | 코드에서 파일 저장소 사용 (`.storage.from(`, `getStorage(`) | 5 |
| `storage_configs` | `string[]` | `authz` | 저장소 설정이 있는 파일: `storage.buckets`·`storage.objects`가 나오는 마이그레이션 SQL, `storage.rules` | 5 |
| `privileged_sql` | `{ kind: "security_definer" \| "anon_grant"; name: string } & Loc[]` | `authz` | `security definer` 함수 중 본문에 `auth.uid()`·`auth.jwt()`·`auth.role()`이 없는 것 (`returns trigger` 제외), `grant insert·update·delete·truncate·all ... to anon` | 5 |
| `admin_api_routes` | `{ role_checked: boolean } & Loc[]` | `authz` | 관리자 API: 경로에 `admin`이 있거나 `service_role`을 쓰는 API 라우트. `role_checked`: 역할·관리자 확인(`role`, `isAdmin`, `app_metadata` 등) 또는 서명·비밀값 확인(웹훅 `constructEvent`, `CRON_SECRET`)이 보임 | 5 |
| `id_routes` | `{ param: string; owner_checked: boolean } & Loc[]` | `authz` | 주소로 ID를 받는 API 라우트(`[id]` 등, `[...slug]` 제외) 중 로그인을 확인하고 DB를 다루는 것. `owner_checked`: 조건에 소유자(`user_id`, `user.id`, `auth.uid()` 등)가 보임. 로그인 확인이 없는 라우트는 `dangerous_patterns`(`unauth_api_route`)가 본다 | 5 |


클라이언트 번들 대상 파일 (`service_role_in_client`)
- `"use client"`가 있는 파일, `components/**`, `pages/**`(`pages/api/**` 제외), Next.js가 아닌 프로젝트의 `src/**`·`.html`.
- 서버 파일은 제외: `app/**/route.*`, `pages/api/**`, `"use server"`가 있는 파일, `*.server.*`, `supabase/functions/**`.

git 추적 규칙
- 파일 수집은 `.gitignore`와 상관없이 모든 파일을 읽는다. 무시 여부는 위 Fact로만 전달한다.
- `git`은 `src/adapters/git`에서만 실행한다 (`git ls-files`, `git check-ignore --stdin`). 사용자 프로젝트의 스크립트는 실행하지 않는다.
- 골든 테스트는 fixture를 임시 폴더에 복사하고 `git init`·commit한 **실제 git 상태**로 실행한다 (fixtures/README.md "fixture 준비"). git 확인을 끄는 옵션은 두지 않는다 (키 노출 검사를 우회하는 스위치가 되므로).
- `security/secret-exposure` 판정 (5단계 YAML):

  | 상황 | 결과 |
  |---|---|
  | `.env`가 `gitignored`이고 추적되지 않음(또는 추적 여부 모름) | 정상 |
  | `.env`가 추적됨, 또는 무시되지 않음 (`env_files_exposed`) | 실패 → 차단 |
  | `secrets_exposed`에 `via: public_env` (`.env`가 무시돼도) | 실패 → 차단 |
  | `secrets_exposed`에 `via: hardcoded` | 실패 → 차단 |
  | `secrets_suspected`에 `via: hardcoded`·`public_env` (2026-12-05) | 확인 필요 (위치·이유 표시, 차단 없음). 확실한 실패와 함께면 실패 |
  | `via: env_file`만 있고 그 `.env`가 정상 | 정상 |

## 7. 렌더링 (src/rules/live, `--live` 일 때만)

| 키 | 타입 | 생성 | 설명 | 단계 |
|---|---|---|---|---|
| `axe_violations` | `{ id: string; impact: string; nodes: number; targets: string[]; tags: string[]; level: "wcag" \| "best-practice"; covered_by?: string; judged: boolean; url: string }[]` | `axe` | axe-core 결과 요약. `targets`: 대표 요소 선택자 최대 3개. `level`: `services.yaml` `axe_rules.wcag_tags`(WCAG A·AA) 태그가 있으면 `wcag`. `covered_by`: 별도 의무가 다루는 규칙(color-contrast, image-alt). `judged`: `wcag`이고 `covered_by`가 없음 → axe 요약 판정에 넣는다. 나머지 best-practice는 리포트 `advisories`(참고, 판정 제외) | 6 |
| `contrast_failures` | `{ selector: string; text: string; ratio: number; expected: string; url: string }[]` | `axe` | axe `color-contrast` 위반. `text`: 요소 글자 앞 20자, `ratio`: 실제 대비, `expected`: 기준 (예: `4.5:1`) | 6 |
| `live_check_errors` | `{ check: "axe" \| "keyboard"; message: string; url: string }[]` | `crawl` | 그 페이지에서 실행하지 못한 렌더링 검사. 해당 의무만 확인 필요가 되고, 다른 검사와 정적 결과는 그대로 낸다 | 6 |
| `live_session` | `true` | `crawl` | `--live`가 저장한 로그인 세션(`vibe-signoff login`)으로 방문했을 때만 만든다. 세션 없이는 Fact가 없다. 이때 `all_text`의 렌더링 조각에는 `redacted: true`가 붙고(판정에는 쓰되 리포트에 인용하지 않음), `contrast_failures.text`는 "(로그인 화면 글자 생략)"이다. `cookies_before_consent`에서는 세션에 원래 있던 쿠키를 뺀다 | 8 |
| `keyboard_forms` | `{ total: number; missing: number; items: { url: string }[] }` | `keyboard` | 렌더링한 페이지의 폼 중 Tab만으로 모든 입력란과 제출 버튼에 닿지 못한 폼 수 (`img_missing_alt`와 같은 `total/missing/items` 형태). 폼이 없으면 Fact를 만들지 않는다 | 6 |
| `cookies_before_consent` | `{ name: string; domain: string; url: string }[]` | `cookies` | 첫 페이지를 연 직후(아무것도 누르기 전) 설정된 쿠키 중 이름이 `services.yaml` `tracking_cookies`에 맞는 것 | 6 |

렌더링 규칙 (src/rules/live)
- `--live <url>`과 **같은 origin**의 페이지만 연다. 시작 주소에서 `<a href>`를 따라 너비 우선으로 최대 20페이지. `pages`에 설정으로 지정한 같은 origin 주소도 연다. 다른 origin은 열지 않는다.
- 해시 라우트(`#/…`, `#!/…`)는 다른 화면으로 보고 따로 방문한다 (일반 앵커 `#section`은 같은 페이지). 정적 분석으로 찾은 해시 라우트 문자열(`href="#/…"`, `data-route`, `location.hash === "#/…"`)도 직접 연다 — 버튼으로만 화면이 바뀌는 앱. 해시만 다른 주소는 빈 페이지를 거쳐 새로 연다.
- `load` 뒤 네트워크가 잠잠해질 때까지 최대 5초 기다린 다음 본문·링크를 읽는다 (SPA가 그린 `<a href>`, react-router `<Link>` 포함).
- 브라우저에서 실행할 코드는 문자열로 넘긴다 (`src/rules/live/page-scripts.ts`). 함수로 넘기면 tsx(esbuild keepNames)가 `__name()`을 끼워 넣어 브라우저에서 멈춘다.
- GET으로 열기만 한다. 폼 제출, 로그인 시도, 반복 요청은 하지 않는다 (CLAUDE.md 도구 자체의 보안).
- 연 페이지는 `pages`에 `source: "live"`로 더하고(같은 주소의 정적 라우트가 있으면 합친다), 본문은 `all_text`에 `source: "live"`로 **더한다**.
- 브라우저: 설치된 Chrome → Edge → Playwright Chromium 순서 (`--browser`로 고정 가능, cli.md 6장). 모두 안 되면 설치 안내와 함께 종료 코드 2.

`--live`에서는 `pages`에 `source: "live"` 항목이 추가되고, 각 항목에 렌더링된 본문 `text`가 들어간다.
