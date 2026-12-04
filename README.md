# vibe-signoff

바이브코딩으로 만든 웹 서비스를 배포 전에 점검하고, 점수와 판정(✅ 배포 가능 / ⚠️ 보완 후 배포 권장 / ❌ 보완 필요 / ⛔ 배포 차단)으로 알려 주는 CLI입니다. 한국 법 기준(개인정보 보호법, 전자상거래법, 표시광고법 등)의 고지·장치가 있는지와 보안·접근성을 확인합니다.

> 이 결과는 자동으로 확인 가능한 항목의 통과 여부이며, 법률 자문이 아니고 법적·보안적 완전성을 보장하지 않습니다.

아래 명령은 **Windows PowerShell** 기준입니다. Node.js 22.12 이상이 필요합니다.

## 1. 설치

```powershell
cd C:\path\to\vibe_signoff
npm install
```

## 2. fixture 데모 (가장 빨리 확인하는 방법)

`fixtures/intentional/`의 예제 앱을 임시 폴더에 복사하고 `git init`까지 한 뒤 검사합니다.

```powershell
npm run demo -- clean-app
npm run demo -- signup-app
npm run demo -- expo-app
```

예상 결과 (첫 줄들):

```
clean-app    종합 점수   100 / 100   ✅ 배포 가능
signup-app   종합 점수   56 / 100   ⛔ 배포 차단 (치명 항목 2개 실패)
expo-app     ⚠️ 지원 범위 밖: 모바일 앱 (React Native, Expo)
             종합 점수   64 / 100   ℹ️ 참고용 (판정 없음)
```

그 밖의 fixture: `consent-label-app`, `leaky-keys-app`, `shop-app`, `oauth-login-app`, `hash-router-app`, `authz-app`(권한 검사). JSON으로 보려면 `npm run demo -- clean-app --json`.

## 3. 내 프로젝트 정적 검사

코드만 읽습니다. 프로젝트 코드를 실행하지 않습니다.

```powershell
npm run dev -- scan C:\path\to\my-app
```

- 의존성 취약점(OSV) 조회를 위해 `package-lock.json`의 **패키지 이름·버전만** 외부(api.osv.dev)로 보냅니다. 사용자 코드는 보내지 않습니다. 끄려면 `--no-network`를 붙입니다.
- 결과를 파일로 저장: `--format json --output report.json`
- 종료 코드 확인: 실행 직후 `echo $LASTEXITCODE`

| 종료 코드 | 뜻 |
|---|---|
| 0 | ✅ 배포 가능, ⚠️ 보완 후 배포 권장 |
| 1 | ❌ 보완 필요, ⛔ 배포 차단 |
| 2 | 실행 오류 (폴더 없음, 설정 오류, 브라우저 없음, `--live` 주소를 열 수 없음 등) |
| 3 | ℹ️ 참고용: 지원 범위 밖 유형(모바일·데스크톱 앱)이라 판정하지 않음 |

## 4. `--live` 렌더링 검사 (실행 중인 화면까지 확인)

색 대비, 키보드로 폼 쓰기, 동의 전 추적 쿠키, 실제로 열리는 페이지를 확인합니다. **터미널 두 개**가 필요합니다.

터미널 1 — 검사할 프로젝트를 실행합니다:

```powershell
cd C:\path\to\my-app
npm run dev
# 예: Vite면 http://localhost:5173, Next.js면 http://localhost:3000
```

터미널 2 — 실행 중인 주소를 검사합니다:

```powershell
cd C:\path\to\vibe_signoff
npm run dev -- scan C:\path\to\my-app --live http://localhost:5173
```

- 브라우저는 설치된 Chrome → Edge → Playwright Chromium 순서로 찾습니다. 하나만 쓰려면 `--browser chrome` (또는 `msedge`, `chromium`).
- 셋 다 없으면 `npx playwright install chromium`을 실행하세요.
- 같은 주소(origin)의 페이지만, 최대 20개까지 GET으로 열기만 합니다. 폼 제출이나 로그인 시도는 하지 않습니다.
- 결과에 `--live: 같은 origin 페이지 N개를 방문했습니다`가 나옵니다. 1개뿐이면 화면에 `<a href>`(react-router `<Link>` 포함) 링크가 없는 것입니다.
- **알려진 한계**: 해시 라우팅 앱에서 화면 주소를 코드로 조합하면(`` location.hash = `#/${name}` ``) 정적 분석으로 찾지 못합니다. 안전을 위해 `--live`는 버튼을 누르지 않고 링크·주소만 엽니다. 이때는 `signoff.config.json`에 방문할 주소를 직접 적으세요: `{ "pages": { "visit": ["/#/plan", "/#/rates"] } }`
- 해외 이용자가 있으면 `--region global` (동의 전 추적 쿠키를 실패로 봅니다. 기본 `kr`은 확인 필요).
- 로그아웃·삭제·탈퇴·결제·구독 취소·초기화·승인 같은 단어가 든 링크, `/api/`·로그인 콜백 주소, `?action=` 주소는 열지 않습니다 (목록: `knowledge/kr/services.yaml`의 `crawl_skip`). 건너뛴 주소는 리포트 안내에 나옵니다.

### 로그인 뒤 화면까지 검사하기

```powershell
npm run dev -- login C:\path\to\my-app --live http://localhost:3000
# 열린 브라우저 창에서 직접 로그인한 뒤, 터미널에서 Enter
npm run dev -- scan C:\path\to\my-app --live http://localhost:3000
```

- 도구는 비밀번호를 보지 않습니다. 사람이 로그인한 뒤의 **세션(쿠키·저장소)만** 저장합니다.
- 세션은 프로젝트 폴더가 아니라 **사용자 홈**(`~/.vibe-signoff/sessions/<프로젝트>-<해시>.json`)에 저장됩니다. 프로젝트를 zip으로 공유해도 딸려 나가지 않습니다. 이 파일은 비밀값입니다.
- 저장한 지 **7일**이 지나면 쓰지 않습니다(경고 후 로그인 없이 검사). 세션 없이 검사하려면 `--no-session`.
- **테스트 계정·스테이징 환경을 권장합니다.** 버튼은 누르지 않고 위험한 링크도 열지 않지만, 링크만 열어도 무언가 바뀌는 서비스가 있을 수 있습니다.
- 로그인 화면의 글자(색 대비 미리보기, 광고 표현 인용 등)는 리포트에 "(로그인 화면 글자 생략)"으로 나옵니다.
- 로그인 뒤에서 추가로 보는 것: 회원 탈퇴 기능(`privacy/account-deletion`), 로그인 뒤 결제 화면의 환불 고지, 로그인 뒤 화면의 접근성.

## 5. 빌드 결과물로 실행

`npm run dev`(tsx) 대신 빌드한 JavaScript로 실행합니다. CI나 다른 폴더에서 쓸 때 편합니다.

```powershell
npm run build
node dist/cli.js scan C:\path\to\my-app
node dist/cli.js scan C:\path\to\my-app --live http://localhost:5173 --format json --output report.json
```

## 6. 그 밖의 명령

```powershell
npm run dev -- fix --rule privacy/policy-page C:\path\to\my-app   # AI 코딩 도구에 붙여 넣을 수정 요청문 (비밀값은 마스킹)
npm run dev -- explain commerce/refund-policy                       # 법적 근거 후보, 조문 확인 상태, L×I×P
npm run dev -- checklist C:\path\to\my-app                         # 수동 체크리스트 (점수 제외, 답은 signoff.checklist.json)
npm run dev -- knowledge --stale 365                                 # 다시 확인할 조문 목록
npm run dev -- scan C:\path\to\my-app --format markdown --output report.md
npm run dev -- scan C:\path\to\my-app --format html --output report.html
```

## 7. GitHub 코드 스캐닝에 SARIF 올리기

검사 결과를 GitHub의 **Security → Code scanning**에 올리면 PR의 바뀐 줄에 결과가 표시됩니다. 저장소에 코드 스캐닝을 쓸 수 있어야 합니다 (공개 저장소, 또는 비공개 저장소의 GitHub Advanced Security). SARIF의 파일 경로는 **검사한 폴더 기준**이므로 저장소 최상위를 검사하세요.

**방법 1 — GitHub Action (권장)**: [docs/examples/github-action.yml](docs/examples/github-action.yml)을 `.github/workflows/vibe-signoff.yml`로 복사합니다. npm에 배포된 뒤에 쓸 수 있습니다.

**방법 2 — 직접 한 번 올리기 (PowerShell + GitHub CLI `gh`)**

```powershell
# 1) 저장소 최상위에서 SARIF 만들기
node C:\path\to\vibe_signoff\dist\cli.js scan . --format sarif --output vibe-signoff.sarif

# 2) gzip + base64로 묶기 (GitHub API 형식)
$bytes = [IO.File]::ReadAllBytes("vibe-signoff.sarif")
$ms = New-Object IO.MemoryStream
$gz = New-Object IO.Compression.GZipStream($ms, [IO.Compression.CompressionMode]::Compress)
$gz.Write($bytes, 0, $bytes.Length); $gz.Close()
$sarif = [Convert]::ToBase64String($ms.ToArray())

# 3) 올리기 (OWNER/REPO, 브랜치를 바꾸세요). 그 커밋이 GitHub에 push되어 있어야 합니다
gh api repos/OWNER/REPO/code-scanning/sarifs -f commit_sha=$(git rev-parse HEAD) -f ref=refs/heads/main -f sarif=$sarif -f tool_name=vibe-signoff
```

몇 분 뒤 저장소의 **Security → Code scanning**에 `vibe-signoff` 결과가 나타납니다. 처리 상태는 `gh api repos/OWNER/REPO/code-scanning/sarifs/<응답의 id>`로 확인합니다.

## 8. 설정 파일 (선택)

검사할 프로젝트 폴더에 `signoff.config.json`을 두면 페이지 위치 지정, 사람이 확인한 결과 등을 적을 수 있습니다. 형식은 [docs/spec/cli.md](docs/spec/cli.md) 3장.

```json
{
  "pages": { "privacyPolicy": "https://example.notion.site/privacy" },
  "confirmations": { "privacy/minimal-collection": "pass" }
}
```

## 9. 개발

```powershell
npm run typecheck
npm run lint
npm test               # 단위 테스트 (실제 브라우저·git 테스트 포함, 네트워크 없음)
npm run test:fixtures  # fixture 골든 테스트 (정답지 expected.json과 비교)
```

Windows에서는 테스트를 **PowerShell에서 실행**하세요. Git Bash에서는 현재 폴더의 드라이브 문자가 `c:`·`C:`로 달라져 vitest가 같은 모듈을 두 번 불러오고, 모든 테스트가 `Cannot read properties of undefined (reading 'config')`로 실패합니다.

문서: [기획서](vibe-signoff_기획서.md), [명세](docs/spec/), [점수 모델](docs/scoring.md), [오픈소스 사용 내역](docs/sources.md).

## 라이선스

MIT
