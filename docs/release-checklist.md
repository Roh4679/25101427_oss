# npm 배포 전 체크리스트

배포(`npm publish`)는 **사람이 직접** 한다. 아래를 위에서부터 확인한다. 명령은 Windows PowerShell 기준.

## 1. 법적 근거 (배포 전 필수)

- [ ] 조문 미확인 의무 확인: `npm run dev -- knowledge --stale 0`
- [ ] 각 의무의 `references` 후보를 law.go.kr 원문과 대조: `npm run dev -- explain <id>`
- [ ] 확인한 항목은 `knowledge/kr/*.yaml`에서 `article`, `source`(law.go.kr 주소), `verified_at`(확인 날짜)을 **함께** 채운다 (하나만 채우면 로더 오류)
- [ ] 확인하지 못한 항목은 `TODO-확인필요` 그대로 둔다 (리포트에 "조문 확인 전"으로 표시됨)
- [ ] README와 리포트의 면책 문구("법률 자문이 아니고 …")가 그대로인지

## 2. 품질

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:fixtures` 모두 통과
- [ ] `--live` 골든 테스트가 실제 브라우저로 돌았는지 (Chrome·Edge 또는 `npx playwright install chromium`)
- [ ] 의도적 fixture 데모: `npm run demo -- clean-app` → 100점 ✅ (오탐 없음)

## 3. 패키지 내용

- [ ] 이름이 비어 있는지 다시 확인: `npm view vibe-signoff` → `404 Not Found`면 사용 가능 (2026-11-29 확인: 미사용)
- [ ] 버전: `package.json`의 `version` (첫 배포 `0.1.0`)
- [ ] 들어가는 파일 확인: `npm pack --dry-run`
  - 들어가야 함: `dist/`, `knowledge/`, `README.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `package.json`
  - 들어가면 안 됨: `src/`, `test/`, `fixtures/`, `.env`, `*.test.*`, `node_modules/`
- [ ] 빈 폴더에 설치해 실행:
  ```powershell
  npm pack
  mkdir $env:TEMP\vs-install; cd $env:TEMP\vs-install; npm init -y
  npm install C:\path\to\vibe_signoff\vibe-signoff-0.1.0.tgz
  npx vibe-signoff --version
  npx vibe-signoff scan C:\path\to\vibe_signoff\fixtures\intentional\signup-app --no-network   # 56점 ⛔
  npx vibe-signoff scan . --live http://127.0.0.1:9   # playwright 설치 안내, 종료 코드 2
  ```
- [ ] 런타임 의존성이 `commander`, `zod`, `js-yaml`(+ `argparse`)뿐인지 (`npm ls --omit=dev`)

## 4. 라이선스·출처

- [ ] `docs/sources.md`와 `THIRD_PARTY_NOTICES.md`가 최신이고 서로 같은지
- [ ] GPL 계열 의존성이 없는지 (sources.md의 간접 의존성 라이선스 표)
- [ ] 저장소에 진짜 비밀값이 없는지: gitleaks로 검사 (`.gitleaks.toml`은 fixture 가짜 키만 예외)

## 5. 배포 (사람이 직접)

- [ ] `npm login` (2단계 인증 권장)
- [ ] `npm publish --access public`
- [ ] git 태그: `git tag v0.1.0; git push origin v0.1.0`
- [ ] 배포 확인: 빈 폴더에서 `npx vibe-signoff@0.1.0 --version`
- [ ] GitHub Action 예제(`docs/examples/github-action.yml`)를 테스트 저장소에서 한 번 돌려 SARIF가 Security 탭에 올라오는지
