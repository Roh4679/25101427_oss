# THIRD_PARTY_NOTICES

vibe-signoff(MIT)가 가져다 쓰거나 참고한 외부 오픈소스·표준을 모두 적는다. 버전·도입 커밋·간접 의존성 라이선스까지 정리한 표는 [docs/sources.md](docs/sources.md)에 있고, 두 문서의 내용은 같아야 한다. 의존성을 추가하거나 코드·패턴·데이터를 가져올 때 **같은 커밋에서** 이 파일을 갱신한다. 라이선스는 추가 시점에 각 저장소의 LICENSE 파일로 다시 확인한다.

구분
- **복사**: 코드·패턴·데이터를 저장소에 옮겨 옴 → 원본 저작권 표기와 라이선스 전문 필요
- **의존성**: npm 패키지로 설치
- **외부 실행**: 사용자 환경에 설치된 도구를 실행만 함 (저장소에 포함 안 함)
- **참고**: 형식·설계를 참고만 함 (코드 복사 없음)

## 1. 현재 사용 중

| 이름 | 라이선스 | 구분 | 어디에 썼나 | 확인일 |
|---|---|---|---|---|
| SARIF 2.1.0 (OASIS 표준) | OASIS 표준 문서 | 참고 | `docs/spec/report-schema.md` 4장, `src/reporters/sarif.ts` 직접 작성 | 2026-11-29 |
| GitHub 코드 스캐닝 업로드 (`github/codeql-action/upload-sarif`) | MIT | 참고 (예제에서만 사용) | `docs/examples/github-action.yml` | 2026-11-29 |
| Google 태그(gtag.js) 설치 스니펫 | — (공개 설치 안내) | 참고 | `fixtures/intentional/clean-app/app/layout.tsx`, `signup-app/pages/_app.tsx`: 분석 툴 탐지 테스트용 최소 스니펫을 직접 작성 | 2026-11-27 |
| gitleaks 설정 형식 (`[extend]`, `[allowlist]`) | MIT | 참고 | 저장소 최상위 `.gitleaks.toml`: fixture 가짜 키 두 곳 예외 처리. 규칙 파일은 복사하지 않음 | 2026-11-28 |
| Next.js 라우팅 규칙 문서 | MIT (문서) | 참고 | `src/scanner/routes/file-routes.ts`: 경로 → 주소 규칙을 직접 구현 | 2026-11-28 |
| gitignore 문법 (Git 문서 `gitignore(5)`) | GPL-2.0 (문서) | 참고 | `src/scanner/gitignore.ts`: 동작만 참고해 직접 작성, 문서·코드 복사 없음 | 2026-11-28 |
| PostgreSQL·Supabase RLS SQL 문법 | PostgreSQL License (문서) | 참고 | `src/rules/static/database.ts` 정규식 직접 작성 | 2026-11-28 |
| Firebase 보안 규칙 문법 | 공개 문서 | 참고 | `src/rules/static/database.ts` | 2026-11-28 |
| commander 15.1.0 | MIT | 의존성 | `src/cli.ts` 명령·옵션 파싱 | 2026-11-27 |
| zod 4.6.7 | MIT | 의존성 | 설정 파일, 지식 베이스 YAML, 사용자 package.json, 정답지·fixture 준비 파일 검증 | 2026-11-27 |
| typescript 6.0.3 | Apache-2.0 | 의존성 (dev) | 빌드·타입 검사 | 2026-11-27 |
| @types/node 22.20.7 | MIT | 의존성 (dev) | Node 타입 정의 | 2026-11-27 |
| eslint 10.15.0 | MIT | 의존성 (dev) | 린트 | 2026-11-27 |
| typescript-eslint 8.74.0 | MIT | 의존성 (dev) | `eslint.config.js` TS 규칙 | 2026-11-27 |
| tsx 4.23.15 | MIT | 의존성 (dev) | `npm run dev`, `npm run demo` | 2026-11-27 |
| js-yaml 5.5.0 | MIT | 의존성 | `src/knowledge/` 지식 베이스 YAML 로더 | 2026-11-27 |
| argparse 3.0.4 (js-yaml의 의존성) | PSF-2.0 | 간접 의존성 (런타임) | js-yaml이 내부에서 사용. 허용형 라이선스 | 2026-11-28 |
| @babel/parser 7.29.17 | MIT | 의존성 (런타임) | `src/scanner/ast.ts`: JSX·TS AST (정밀도 재설계 2단계). 맥락 없는 정규식 오탐을 줄이려고 런타임 의존성을 늘렸다. 8.x는 Node 22.18 이상을 요구해 7.x로 고정 | 2026-12-05 |
| @babel/types 7.29.17, @babel/helper-string-parser 7.29.17, @babel/helper-validator-identifier 7.29.17 (@babel/parser의 의존성) | MIT | 간접 의존성 (런타임) | 파서 내부에서 사용 | 2026-12-05 |
| vitest 5.1.2 | MIT | 의존성 (dev) | 단위·골든 테스트 | 2026-11-27 |
| playwright 1.65.1 | Apache-2.0 | optional peer dependency (테스트용 dev) | `--live` 렌더링 검사, `--live`일 때만 동적 import | 2026-11-28 |
| @axe-core/playwright 4.14.1 (axe-core 4.14.1 포함) | MPL-2.0 | optional peer dependency (테스트용 dev), 수정 없이 사용 | 색 대비·접근성 요약 | 2026-11-28 |
| react-router 라우트 정의 형식 | MIT (문서) | 참고 | `src/scanner/routes/code-routes.ts` 직접 작성 | 2026-11-29 |
| OSV API (`/v1/querybatch`) | OSV 데이터 이용 조건 | 외부 서비스 호출 (`--no-network`로 끔) | `src/adapters/osv.ts`. 패키지 이름·버전만 보냄 | 2026-11-29 |
| 결제 SDK 패키지·스크립트 주소 | 각 서비스 공개 안내 | 참고 | `knowledge/kr/services.yaml` `payments` | 2026-11-29 |
| 추적 쿠키 이름 | 각 서비스 공개 안내 | 참고 | `knowledge/kr/services.yaml` `tracking_cookies` | 2026-11-28 |

버전 선택: 최소 Node는 22.12다 (`engines`, Node 20은 2026-04-30 EOL). `@types/node`는 최소 지원 버전에 맞춰 22.x를 쓴다. typescript-eslint 8.74가 TypeScript 6.1 미만만 지원해 typescript는 6.0을 쓴다.

fixture의 `package.json`에 적힌 `next`, `react`, `@supabase/supabase-js`, `openai`, `vite`는 **이름만** 적은 것이다. 설치하지 않고 저장소에 포함하지도 않는다.

복사한 코드·패턴: **없음**. 키 형식 정규식 등 탐지 패턴은 각 서비스의 공개 형식을 바탕으로 직접 작성했다 (docs/sources.md 3장).

## 2. 도입 예정 (기획서 6.6·6.7, 추가 시 1장으로 옮김)

| 이름 | 라이선스 (기획서 기준, 추가 시 재확인) | 구분 | 쓸 곳 | 단계 |
|---|---|---|---|---|
| pgsql-ast-parser | MIT | 의존성 | Supabase RLS 탐지 (5단계는 정규식으로 충분해 쓰지 않음) | 필요 시 |
| gitleaks | MIT | 외부 실행 + 패턴 참고 | `src/adapters/gitleaks`. 패턴을 이식하면 이 표를 "복사"로 바꾸고 출처·라이선스 전문을 남긴다 | 5 |
| Semgrep | 엔진·규칙 라이선스 별도 | 외부 실행만 | `src/adapters/semgrep`. **규칙 파일은 복사하지 않음** | 선택 |
