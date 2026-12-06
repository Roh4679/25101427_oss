// 이슈 ID별 고정 정보 (feature-tree 0. 정적 카탈로그, 매핑 라벨)
// 검사 모듈은 "어떤 ID를, 어떤 증거로 찾았는지"만 넘기고, 나머지는 여기서 채운다.
// severity, 법 조항 라벨, 권장 조치, fixPrompt는 scanner-analysis.md 3-5절·6-1절·6-2절을 따른다.
import type { Issue } from './types.ts';

type CatalogEntry = Omit<Issue, 'evidence' | 'confidence'>;

const HEADER_BASE = { category: '기본 보안', owaspRef: 'A05:2021' } as const;

const CATALOG: Record<string, CatalogEntry> = {
  // ── A-6 보안 헤더 ──
  'HDR-001': {
    ...HEADER_BASE,
    id: 'HDR-001',
    title: 'HSTS 헤더 누락',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.7.1',
    pipaRef: '개인정보보호법 제29조',
    mitreRef: 'TA0001 · T1557 (MITM)',
    detectionLikelihood: 'low',
    description:
      '브라우저에게 "이 사이트는 항상 HTTPS로만 접속하라"고 알려 주는 헤더가 없습니다. 공용 와이파이 같은 곳에서 첫 접속을 가로채 암호화되지 않은 연결로 바꾸는 공격(중간자 공격)에 노출될 수 있습니다.\n\n예시: 카페 와이파이에서 http://로 접속한 순간 공격자가 로그인 정보를 엿봄',
    recommendation:
      '서버 응답 헤더에 아래를 추가하세요.\nStrict-Transport-Security: max-age=63072000; includeSubDomains; preload\n\n이후 hstspreload.org에 등록하면 브라우저가 처음부터 HTTPS만 시도합니다.',
    fixPrompt:
      'next.config.js headers()에 Strict-Transport-Security 헤더를 추가해줘. max-age=63072000; includeSubDomains; preload 값으로 설정해줘.',
  },
  'HDR-002': {
    ...HEADER_BASE,
    id: 'HDR-002',
    title: 'X-Frame-Options 헤더 누락',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    mitreRef: 'TA0001 · T1185 (Browser Hijacking)',
    detectionLikelihood: 'low',
    description:
      '다른 사이트가 우리 페이지를 iframe으로 몰래 띄울 수 있습니다. 투명하게 겹친 버튼으로 사용자가 모르게 클릭하게 만드는 공격(클릭재킹)에 쓰입니다.\n\n예시: "경품 받기" 버튼 아래에 우리 사이트의 "회원 탈퇴" 버튼이 숨어 있음',
    recommendation:
      '서버 응답 헤더에 아래를 추가하세요.\nX-Frame-Options: DENY\n\n특정 도메인의 iframe만 허용해야 한다면 SAMEORIGIN을 사용하세요.',
    fixPrompt: 'next.config.js에 X-Frame-Options: DENY 헤더를 추가해줘.',
  },
  'HDR-003': {
    ...HEADER_BASE,
    id: 'HDR-003',
    title: 'X-Content-Type-Options 헤더 누락',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    mitreRef: 'TA0002 · T1059.007 (MIME Sniffing)',
    detectionLikelihood: 'low',
    description:
      '브라우저가 파일 종류를 멋대로 추측하지 못하게 막는 헤더가 없습니다. 업로드된 이미지나 텍스트 파일이 스크립트로 실행될 수 있습니다.\n\n예시: 프로필 사진으로 올린 파일 안의 스크립트가 실행됨',
    recommendation: '서버 응답 헤더에 아래를 추가하세요.\nX-Content-Type-Options: nosniff',
    fixPrompt: 'next.config.js에 X-Content-Type-Options: nosniff 헤더를 추가해줘.',
  },
  'HDR-004': {
    ...HEADER_BASE,
    id: 'HDR-004',
    title: 'CSP 헤더 누락',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    mitreRef: 'TA0002 · T1059.007 (XSS)',
    detectionLikelihood: 'medium',
    description:
      '페이지에서 실행할 수 있는 스크립트의 출처를 제한하는 헤더(Content-Security-Policy)가 없습니다. 악성 스크립트가 끼어들면(XSS) 그대로 실행되어 쿠키나 개인정보가 빠져나갈 수 있습니다.\n\n예시: 게시판 댓글에 심은 스크립트가 다른 사용자의 로그인 정보를 외부로 전송',
    recommendation:
      "서버 응답 헤더에 아래를 추가하세요(출발점).\nContent-Security-Policy: default-src 'self'\n\n사용 중인 외부 스크립트(Google Analytics, 카카오 SDK 등)가 있다면 해당 도메인을 명시적으로 허용 목록에 추가해야 합니다.",
    fixPrompt:
      'Next.js 프로젝트에 CSP 헤더를 설정해줘. 사용 중인 외부 스크립트를 허용하면서 XSS를 방어하는 정책을 작성해줘.',
  },
  'HDR-005': {
    ...HEADER_BASE,
    id: 'HDR-005',
    title: 'Referrer-Policy 헤더 누락',
    severity: 'low',
    ismsRef: 'ISMS-P 2.9.3',
    mitreRef: 'TA0043 · T1592 (Host Info 수집)',
    detectionLikelihood: 'low',
    description:
      '다른 사이트로 이동할 때 현재 페이지 주소 전체가 넘어갈 수 있습니다. 주소에 토큰이나 개인정보가 들어 있으면 외부에 노출됩니다.\n\n예시: 비밀번호 재설정 페이지(/reset?token=...)에서 외부 링크를 누르면 토큰이 그 사이트로 전달됨',
    recommendation:
      '서버 응답 헤더에 아래를 추가하세요.\nReferrer-Policy: strict-origin-when-cross-origin\n\n같은 도메인 안에서는 전체 URL을 전달하되, 외부 도메인으로는 출처(도메인)만 전달합니다.',
    fixPrompt: 'next.config.js에 Referrer-Policy: strict-origin-when-cross-origin 헤더를 추가해줘.',
  },
  'HDR-006': {
    ...HEADER_BASE,
    id: 'HDR-006',
    title: 'Permissions-Policy 헤더 누락',
    severity: 'low',
    ismsRef: 'ISMS-P 2.10.1',
    mitreRef: 'TA0002 · T1059.007 (XSS via Feature)',
    detectionLikelihood: 'low',
    description:
      '카메라, 마이크, 위치 같은 브라우저 기능을 쓸 수 있는 범위를 제한하는 헤더가 없습니다. 끼어든 스크립트나 광고가 이런 기능을 요청할 수 있습니다.\n\n예시: 삽입된 광고 스크립트가 위치 정보 권한을 요청',
    recommendation:
      '서버 응답 헤더에 아래를 추가하세요.\nPermissions-Policy: camera=(), microphone=(), geolocation=()\n\n꼭 필요한 기능만 허용하고 나머지는 빈 괄호()로 차단하세요.',
    fixPrompt: 'next.config.js에 Permissions-Policy 헤더를 추가해서 불필요한 브라우저 기능을 비활성화해줘.',
  },

  // ── A-6 에러 페이지, Request ID ──
  'ERR-001': {
    id: 'ERR-001',
    title: '오류 페이지에서 서버/프레임워크 버전 정보 노출',
    category: '기본 보안',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'high',
    description:
      '응답 헤더에 서버나 프레임워크의 이름과 버전이 드러납니다. 공격자는 그 버전에 알려진 취약점을 바로 찾아 공격할 수 있습니다.\n\n예시: "Express/4.17.1"을 보고 그 버전의 공개된 취약점을 검색',
    recommendation:
      'Server, X-Powered-By 헤더를 제거하거나 값을 숨기세요.\n\nNext.js: next.config.js에 poweredByHeader: false\nNginx: server_tokens off;\nApache: ServerTokens Prod; ServerSignature Off',
    fixPrompt: '서버 응답 헤더에서 버전 정보(Server, X-Powered-By)를 제거하는 방법을 알려줘.',
  },
  'ERR-003': {
    id: 'ERR-003',
    title: '커스텀 오류 페이지 미설정',
    category: '기본 보안',
    severity: 'low',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'high',
    description:
      '없는 주소에 접속하면 서버나 프레임워크의 기본 오류 페이지가 그대로 나옵니다. 어떤 기술로 만들었는지 드러나고, 사용자 경험도 나빠집니다.\n\n예시: "Cannot GET /abc" 문구로 Express 서버임을 알아냄',
    recommendation:
      '커스텀 404 페이지를 만들어 브랜드 일관성을 유지하고 서버 정보 노출을 방지하세요.\n\nNext.js: app/not-found.tsx 파일을 만들면 자동으로 404 페이지로 사용됩니다.',
    fixPrompt: 'Next.js App Router에서 커스텀 404(not-found) 페이지를 만드는 방법을 알려줘.',
  },
  'ERR-REQUESTID-001': {
    id: 'ERR-REQUESTID-001',
    title: 'Request ID 헤더 없음 — 장애 추적 불가',
    category: '기본 보안',
    severity: 'low',
    ismsRef: 'ISMS-P 2.11.2',
    owaspRef: 'A09:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'high',
    description:
      '응답마다 붙는 요청 번호(Request ID)가 없습니다. 장애나 해킹 시도가 있을 때 어떤 요청이 문제였는지 로그에서 추적하기 어렵습니다.\n\n예시: 사용자가 "결제 오류"를 신고해도 서버 로그에서 해당 요청을 찾지 못함',
    recommendation:
      '모든 API 응답에 X-Request-ID를 포함하세요.\n\n// Next.js middleware\nconst requestId = crypto.randomUUID();\nresponse.headers.set("X-Request-ID", requestId);',
    fixPrompt: 'Next.js 미들웨어에서 모든 요청에 X-Request-ID 헤더를 추가하는 코드를 작성해줘.',
  },

  // ── A-3 API ──
  'SEC-RATELIMIT-001': {
    id: 'SEC-RATELIMIT-001',
    title: 'Rate Limiting 헤더 없음 — 무차별 요청 차단 여부 확인 불가',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    description:
      '요청 횟수를 제한하고 있다는 신호(Rate Limit 헤더)가 보이지 않습니다. 제한이 없다면 로그인 비밀번호를 수만 번 대입하거나, AI 기능을 반복 호출해 요금 폭탄을 만들 수 있습니다.\n\n예시: 봇이 /api/chat을 1분에 수천 번 호출해 OpenAI 요금이 하루 만에 수십만 원 청구됨',
    recommendation:
      '로그인·API·AI 엔드포인트에 Rate Limiting을 적용하세요.\n\n// Next.js (upstash/ratelimit 예시)\nimport { Ratelimit } from "@upstash/ratelimit";\nconst ratelimit = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(10, "1 m") });',
    fixPrompt: 'API 엔드포인트에 Upstash Rate Limit 또는 미들웨어 기반 속도 제한을 설정해줘.',
  },
  'ERR-NEXTDEV-001': {
    id: 'ERR-NEXTDEV-001',
    title: '운영 서버가 개발 모드(next dev)로 실행 중',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'medium',
    description:
      '운영 주소가 개발용 서버(next dev)로 떠 있습니다. 개발 모드는 오류가 나면 소스 코드 일부와 파일 경로를 화면에 그대로 보여 주고, 최적화가 꺼져 있어 느리며 작은 트래픽에도 쉽게 멈춥니다.\n\n예시: 배포 서버의 시작 명령이 npm run dev로 되어 있어, 오류 화면에 서버 코드가 노출됨',
    recommendation:
      '배포 환경의 시작 명령을 운영 모드로 바꾸세요.\nnpm run build 후 npm run start (next build → next start)\n\nRailway, Render, VPS 등에서 시작 명령(Start Command)이 npm run dev로 되어 있지 않은지 확인하세요.',
    fixPrompt:
      '내 Next.js 앱이 배포 서버에서 개발 모드(next dev)로 실행되고 있어. 배포 설정과 package.json 스크립트를 운영 모드(next build, next start)로 바꾸는 방법을 알려줘.',
  },
  // 3단계 이슈는 문서에 ID·설명이 없어서 새로 정했다. 접두사와 ISMS-P 조항은 문서 3-7절(EXP·DB → 2.10.1)을 따른다.
  'EXP-API-001': {
    id: 'EXP-API-001',
    title: '로그인 없이 데이터를 돌려주는 API',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0009 · T1213 (Data from Information Repositories)',
    detectionLikelihood: 'high',
    description:
      '로그인하지 않은 사람이 주소만 알면 API에서 데이터를 받아 갈 수 있습니다. /api/users 같은 주소는 누구나 짐작할 수 있어서 자동 수집 봇이 가장 먼저 두드립니다.\n\n예시: 브라우저 주소창에 /api/users를 치면 전체 회원의 이메일과 전화번호가 나옴',
    recommendation:
      'API마다 처음에 로그인 여부와 권한을 확인하고, 아니면 401(로그인 필요) 또는 403(권한 없음)을 돌려주세요.\n\n// Next.js Route Handler 예시\nconst session = await auth();\nif (!session) return new Response("Unauthorized", { status: 401 });',
    fixPrompt:
      '내 API 라우트들(/api/users 등)이 로그인 없이 데이터를 돌려주고 있어. 모든 API 라우트에 로그인·권한 확인을 추가하고, 본인 데이터만 조회되도록 고쳐줘.',
  },
  'EXP-APIDOCS-001': {
    id: 'EXP-APIDOCS-001',
    title: 'API 문서(Swagger/OpenAPI)가 공개되어 있음',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0043 · T1595 (Active Scanning)',
    detectionLikelihood: 'high',
    description:
      '모든 API 주소와 넣을 값이 정리된 문서가 누구에게나 열려 있습니다. 공격자에게는 관리자용 API까지 들어 있는 지도가 됩니다. 외부 개발자에게 일부러 공개한 문서라면 괜찮습니다.\n\n예시: /docs에서 /admin/delete-user 같은 내부 API를 찾아냄',
    recommendation:
      '운영 환경에서는 API 문서를 끄거나 로그인한 개발자만 볼 수 있게 하세요.\n\nFastAPI: FastAPI(docs_url=None, redoc_url=None, openapi_url=None)\nExpress(swagger-ui-express): 운영 환경에서는 app.use("/docs", ...)를 등록하지 않기',
    fixPrompt: '운영 환경에서 Swagger/OpenAPI 문서가 공개되지 않도록 설정을 바꿔줘. 개발 환경에서만 켜지게 해줘.',
  },
  'EXP-GRAPHQL-001': {
    id: 'EXP-GRAPHQL-001',
    title: 'GraphQL 스키마 조회(introspection)가 열려 있음',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0043 · T1595 (Active Scanning)',
    detectionLikelihood: 'high',
    description:
      'GraphQL 서버가 자기 구조(모든 타입, 필드, 질의 이름)를 누구에게나 알려 줍니다. 공격자는 이걸로 숨겨 둔 관리자용 질의나 개인정보 필드를 찾습니다.\n\n예시: 스키마에서 users { password } 필드를 발견',
    recommendation: '운영 환경에서는 introspection을 끄세요.\n\nApollo Server: new ApolloServer({ introspection: process.env.NODE_ENV !== "production" })',
    fixPrompt: '운영 환경에서 GraphQL introspection을 끄도록 서버 설정을 바꿔줘.',
  },
  'EXP-ADMIN-001': {
    id: 'EXP-ADMIN-001',
    title: '관리자 페이지가 로그인 화면 없이 열림',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0001 · T1190 (Exploit Public-Facing Application)',
    detectionLikelihood: 'high',
    description:
      '/admin 같은 관리자 주소가 로그인 화면 없이 바로 열립니다. 관리자 화면의 기능(회원 조회, 삭제, 설정 변경)을 누구나 쓸 수 있을 수 있습니다.\n\n예시: /admin에 들어가니 전체 회원 목록과 "삭제" 버튼이 보임',
    recommendation:
      '관리자 페이지는 서버에서 로그인과 관리자 권한을 확인한 뒤에만 보여 주세요. 화면(JS)에서만 확인하면 API를 직접 부르는 사람은 막지 못합니다.\n\nNext.js: middleware(proxy)나 서버 컴포넌트에서 세션을 확인하고 redirect("/login")',
    fixPrompt: '/admin 페이지와 관리자용 API에 서버 쪽 로그인·관리자 권한 확인을 추가해줘. 권한이 없으면 로그인 화면으로 보내줘.',
  },
  'EXP-AI-001': {
    id: 'EXP-AI-001',
    title: 'AI 호출 주소가 로그인 없이 열려 있을 수 있음 (요금 폭탄 위험)',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0040 · T1496 (Resource Hijacking)',
    detectionLikelihood: 'high',
    description:
      'OpenAI·Claude 같은 AI를 대신 불러 주는 주소가 있고, 로그인을 요구하지 않는 것으로 보입니다. 누구나 이 주소로 내 API 키를 써서 AI를 마음껏 부를 수 있고, 요금은 내가 냅니다.\n\n예시: 봇이 /api/chat을 하루 수만 번 호출해 AI 요금이 수십만 원 청구됨',
    recommendation:
      '① 로그인한 사용자만 부를 수 있게 하고, ② 사용자별 사용량 제한(Rate Limit)을 걸고, ③ AI 업체 대시보드에서 월 사용 한도를 설정하세요.',
    fixPrompt: '내 AI 호출 API(/api/chat 등)에 로그인 확인과 사용자별 사용량 제한을 추가해줘. 제한을 넘으면 429를 돌려주게 해줘.',
  },
  'EXP-AI-002': {
    id: 'EXP-AI-002',
    title: '직접 띄운 AI 서버(Ollama·LiteLLM)가 인증 없이 열려 있음',
    category: 'API',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0040 · T1496 (Resource Hijacking)',
    detectionLikelihood: 'high',
    description:
      'AI 모델 서버가 인증 없이 모델 목록을 돌려줍니다. 누구나 이 서버로 AI를 돌릴 수 있어 서버 자원이나 연결된 API 요금을 빼앗깁니다.\n\n예시: 인터넷에 열린 Ollama 서버를 찾아 무료로 AI를 돌리는 봇',
    recommendation: 'AI 서버는 내부망에서만 접속되게 하고(127.0.0.1에만 열기), 밖에서 써야 하면 앞단에 인증을 거세요.\n\nLiteLLM: master_key 설정',
    fixPrompt: 'Ollama(또는 LiteLLM) 서버가 외부에 인증 없이 열려 있어. 내부에서만 접속되게 하거나 인증을 거는 설정을 알려줘.',
  },
  'EXP-SOURCEMAP-001': {
    id: 'EXP-SOURCEMAP-001',
    title: '소스맵 공개 — 원본 소스 코드가 드러남',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'high',
    description:
      '압축된 JS를 원래 코드로 되돌리는 지도 파일(.map)이 공개되어 있습니다. 주석, 내부 API 주소, 숨겨 둔 기능까지 원본 그대로 볼 수 있습니다.\n\n예시: 개발자 도구의 Sources 탭에서 src/lib/admin.ts 원본이 그대로 보임',
    recommendation:
      '배포 빌드에서 브라우저용 소스맵을 끄세요.\n\nNext.js: productionBrowserSourceMaps를 켜지 않기(기본값 false)\nVite: build.sourcemap: false (또는 "hidden")\nCRA: GENERATE_SOURCEMAP=false',
    fixPrompt: '배포 빌드에서 브라우저용 소스맵(.map)이 공개되지 않도록 빌드 설정을 바꿔줘.',
  },

  'EXP-KEY-001': {
    id: 'EXP-KEY-001',
    title: '화면·JS 파일에 비밀 API 키 노출',
    category: 'API',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      '브라우저로 내려가는 HTML이나 JS 파일 안에 비밀 키가 들어 있습니다. 누구나 개발자 도구에서 키를 복사해 내 이름으로 AI·결제·클라우드 서비스를 쓸 수 있고, 요금과 책임은 내가 집니다. 봇이 자동으로 수집합니다.\n\n예시: 페이지 소스에서 OPENAI_KEY를 찾아 다른 서비스에 몰래 사용',
    recommendation:
      '① 노출된 키는 지금 바로 폐기하고 새로 발급하세요(이미 복사됐을 수 있음).\n② 비밀 키는 서버(API 라우트, 서버 액션)에서만 쓰고, 브라우저는 내 서버를 거쳐 호출하게 바꾸세요.\n③ Next.js에서 NEXT_PUBLIC_, Vite에서 VITE_로 시작하는 변수는 브라우저로 공개되므로 비밀 키를 넣지 마세요.',
    fixPrompt:
      '내 프론트엔드 코드에 비밀 API 키가 들어 있어. 키를 서버 쪽(API 라우트)으로 옮기고, 브라우저는 내 API를 거쳐 호출하도록 고쳐줘. NEXT_PUBLIC_ 변수에 비밀 키가 있으면 서버 전용 변수로 바꿔줘.',
  },
  'EXP-KEY-002': {
    id: 'EXP-KEY-002',
    title: '화면·JS 파일에 테스트용 비밀 키 노출',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      '테스트용 비밀 키(예: Stripe sk_test_)가 브라우저에 내려갑니다. 실제 돈은 나가지 않지만 테스트 데이터를 읽고 바꿀 수 있고, 같은 코드에 운영 키를 넣으면 그대로 노출된다는 신호입니다.\n\n예시: 배포 직전에 sk_test_를 sk_live_로 바꾸기만 하면 운영 키가 노출됨',
    recommendation: '테스트 키도 서버에서만 쓰세요. 브라우저에는 공개용 키(Stripe pk_)만 두면 됩니다.',
    fixPrompt: '프론트엔드에 있는 Stripe 비밀 키(sk_test_)를 서버 쪽으로 옮기고, 브라우저에서는 공개 키(pk_)만 쓰도록 고쳐줘.',
  },
  'EXP-KEY-003': {
    id: 'EXP-KEY-003',
    title: '비밀 키로 보이는 값이 화면·JS 파일에 있음',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'medium',
    description:
      'API 키 모양의 값이 브라우저로 내려갑니다. 형식만으로는 공개해도 되는 키인지 확신할 수 없습니다. 특히 Google API 키(AIza…)는 Firebase·지도용이면 공개가 정상이지만, Gemini 같은 AI용이면 누구나 내 요금으로 쓸 수 있습니다.\n\n예시: Gemini API 키를 프론트엔드에서 직접 써서 다른 사람이 키를 복사해 사용',
    recommendation:
      '이 키가 어디에 쓰이는지 확인하세요.\n- 공개용(Firebase 설정, 지도 표시)이라면: 클라우드 콘솔에서 내 도메인에서만 쓰이도록 제한(HTTP 리퍼러 제한)하세요.\n- 비밀용(AI, 서버 API)이라면: 폐기 후 새로 발급하고 서버 쪽으로 옮기세요.',
    fixPrompt: '프론트엔드 코드에 있는 API 키가 공개용인지 비밀용인지 알려주고, 비밀용이면 서버 API 라우트로 옮기는 코드를 작성해줘.',
  },

  // ── A-5 법 (규칙 기반). 문서에 없는 신규라 ID와 위험도를 새로 정했다. 접두사 LAW- ──
  // 법 문구는 "위반 가능성"을 알리는 수준이다. 조항 번호와 판단은 전문가(변호사, 개인정보 담당자) 확인을 권한다.
  'LAW-PRIVACY-001': {
    id: 'LAW-PRIVACY-001',
    title: '화면에서 개인정보 처리방침을 찾을 수 없음',
    category: '법',
    severity: 'high',
    ismsRef: 'ISMS-P 3.5.1',
    pipaRef: '개인정보보호법 제30조',
    detectionLikelihood: 'high',
    description:
      '개인정보를 받는 서비스로 보이는데, 사용자가 볼 수 있는 곳에 개인정보 처리방침 링크가 없거나 링크가 열리지 않습니다. 개인정보를 처리하는 서비스는 처리방침을 정해 쉽게 찾을 수 있게 공개해야 할 수 있습니다(위반 가능성, 전문가 확인 권장).\n\n예시: 회원가입 화면과 첫 화면 어디에도 "개인정보 처리방침" 링크가 없음',
    recommendation: '첫 화면 하단(footer)과 회원가입 화면에 "개인정보 처리방침" 링크를 항상 보이게 두세요. 처리방침 페이지는 로그인 없이 열려야 합니다.',
    fixPrompt: '내 웹사이트의 footer와 회원가입 화면에 개인정보 처리방침 링크를 추가해줘. 처리방침 페이지(/privacy)가 없으면 표준 항목(처리 목적, 항목, 보유 기간, 파기, 제3자 제공, 위탁, 권리, 보호책임자)을 갖춘 초안도 만들어줘.',
  },
  'LAW-PRIVACY-002': {
    id: 'LAW-PRIVACY-002',
    title: '처리방침에 법에서 정한 필수 항목이 빠져 있음',
    category: '법',
    severity: 'medium',
    ismsRef: 'ISMS-P 3.5.1',
    pipaRef: '개인정보보호법 제30조',
    detectionLikelihood: 'high',
    description:
      '처리방침에 들어가야 하는 기본 항목(처리 목적, 처리 항목, 보유 기간, 파기, 제3자 제공, 위탁, 정보주체 권리, 보호책임자)의 제목이 보이지 않는 것이 있습니다. 글자만 찾는 검사라서 다른 표현으로 적었으면 오탐일 수 있습니다(위반 가능성, 전문가 확인 권장).\n\n예시: 처리방침에 "개인정보 보호책임자"와 "정보주체의 권리" 부분이 없음',
    recommendation: '개인정보보호위원회의 "개인정보 처리방침 작성지침" 표준 목차를 따라 빠진 항목을 추가하세요. 해당 없는 항목도 "제공하지 않습니다"처럼 적는 것이 일반적입니다.',
    fixPrompt: '내 개인정보 처리방침에 빠진 항목을 개인정보보호위원회 작성지침 표준 목차에 맞춰 채워줘. 내 서비스가 실제로 하는 일만 적고, 모르는 부분은 [확인 필요]로 표시해줘.',
  },
  'LAW-COLLECT-001': {
    id: 'LAW-COLLECT-001',
    title: '가입 폼에서 받는 정보가 처리방침의 수집 항목에 없음',
    category: '법',
    severity: 'medium',
    ismsRef: 'ISMS-P 3.1.1',
    pipaRef: '개인정보보호법 제15조, 제30조',
    detectionLikelihood: 'high',
    description:
      '화면의 입력칸으로 받는 정보(전화번호, 주소 등)가 처리방침의 "처리하는 개인정보 항목"에 적혀 있지 않습니다. 받는 정보는 목적과 함께 알려야 하는데, 알리지 않은 항목을 받고 있을 수 있습니다(위반 가능성, 전문가 확인 권장).\n\n예시: 가입 폼은 전화번호를 받는데 처리방침에는 "이름, 이메일"만 있음',
    recommendation: '폼이 받는 모든 항목을 처리방침의 수집 항목에 적거나, 꼭 필요하지 않은 항목은 폼에서 빼세요. 필수 항목과 선택 항목을 나눠 적는 것이 좋습니다.',
    fixPrompt: '내 회원가입 폼이 받는 항목과 개인정보 처리방침의 수집 항목을 비교해서, 빠진 항목을 처리방침에 추가하거나 불필요한 입력칸을 제거해줘.',
  },
  'LAW-TRANSFER-001': {
    id: 'LAW-TRANSFER-001',
    title: '외부 서비스로 정보를 보내는데 처리방침에 위탁·국외 이전 내용이 없음',
    category: '법',
    severity: 'high',
    ismsRef: 'ISMS-P 3.3.2, 3.3.4',
    pipaRef: '개인정보보호법 제26조, 제28조의8',
    detectionLikelihood: 'medium',
    description:
      '화면이나 스크립트에서 외부 서비스(AI, 분석 도구, DB 서비스 등)로 연결되는 주소가 보이는데, 처리방침에 그 서비스 이름이 없거나 해외 서비스인데 국외 이전 내용이 없습니다. 사용자 정보가 그 서비스로 전달된다면 위탁이나 국외 이전으로 고지해야 할 수 있습니다(위반 가능성, 전문가 확인 권장).\n\n예시: 사용자가 입력한 글을 OpenAI(미국)로 보내는데 처리방침에는 국외 이전이 없음',
    recommendation: '사용자 정보가 그 서비스로 전달되는지 확인하고, 전달된다면 처리방침의 "처리 위탁"과 "국외 이전" 항목에 서비스 이름, 이전 국가, 이전 항목, 목적, 보유 기간을 적으세요. 전달되지 않는다면(예: 정보 없이 정적 파일만 받음) 그대로 두어도 됩니다.',
    fixPrompt: '내 서비스가 사용하는 외부 서비스(OpenAI, Supabase 등)를 개인정보 처리방침의 처리 위탁·국외 이전 항목에 추가해줘. 서비스 이름, 이전 국가, 이전하는 항목, 이용 목적을 표로 정리해줘.',
  },
  'LAW-CONSENT-001': {
    id: 'LAW-CONSENT-001',
    title: '동의 체크박스가 처음부터 체크되어 있음',
    category: '법',
    severity: 'high',
    ismsRef: 'ISMS-P 3.1.2',
    pipaRef: '개인정보보호법 제22조',
    detectionLikelihood: 'high',
    description:
      '사용자가 직접 체크하기 전에 동의 칸이 이미 체크되어 있습니다. 동의는 사용자가 분명하게 선택하는 방식이어야 하므로, 미리 체크해 두면 유효한 동의로 인정되지 않을 수 있습니다(위반 가능성, 전문가 확인 권장).\n\n예시: 가입 화면을 열면 "개인정보 수집·이용에 동의합니다"가 이미 체크됨',
    recommendation: '동의 체크박스는 기본값을 비워 두고(checked 제거), 사용자가 직접 체크해야 가입할 수 있게 하세요.',
    fixPrompt: '회원가입 화면의 동의 체크박스가 기본으로 체크되어 있지 않게 고쳐줘. 필수 동의에 체크하지 않으면 가입 버튼이 눌리지 않게 해줘.',
  },
  'LAW-CONSENT-002': {
    id: 'LAW-CONSENT-002',
    title: '필수 동의와 마케팅(선택) 동의가 한 칸에 묶여 있음',
    category: '법',
    severity: 'high',
    ismsRef: 'ISMS-P 3.1.2, 3.1.7',
    pipaRef: '개인정보보호법 제22조',
    detectionLikelihood: 'high',
    description:
      '이용약관·개인정보 동의와 마케팅 수신 동의가 하나의 체크박스에 묶여 있습니다. 서비스 이용에 꼭 필요한 동의와 선택 동의는 따로 받아야 하고, 선택 동의를 하지 않아도 가입할 수 있어야 합니다(위반 가능성, 전문가 확인 권장).\n\n예시: "이용약관, 개인정보 수집, 마케팅 수신에 모두 동의합니다" 한 칸만 있음',
    recommendation: '필수 동의(이용약관, 개인정보 수집·이용)와 선택 동의(마케팅 수신)를 각각 별도 체크박스로 나누고, 선택 항목은 체크하지 않아도 가입되게 하세요. "전체 동의"는 개별 칸과 함께 두는 것은 괜찮습니다.',
    fixPrompt: '회원가입 동의 화면을 필수(이용약관, 개인정보 수집·이용)와 선택(마케팅 수신)으로 나눠 각각 별도 체크박스로 만들어줘. 선택 항목은 체크하지 않아도 가입되게 해줘.',
  },
  'LAW-TRACK-001': {
    id: 'LAW-TRACK-001',
    title: '방문자 추적 스크립트가 동의 확인 전에 로드될 수 있음',
    category: '법',
    severity: 'medium',
    ismsRef: 'ISMS-P 3.1.2',
    pipaRef: '개인정보보호법 제15조, 제22조',
    detectionLikelihood: 'medium',
    description:
      'Google Analytics, 메타 픽셀 같은 추적 스크립트가 화면에 처음부터 들어 있습니다. 방문자 행동 정보를 동의 없이 수집하는 것이 될 수 있습니다. 동의 배너를 거친 뒤에만 불러오게 만들었다면 문제가 아닙니다(위반 가능성, 전문가 확인 권장).\n\n예시: 페이지를 열자마자 광고 추적 스크립트가 실행되고, 동의 배너는 그 뒤에 나타남',
    recommendation: '추적 스크립트는 사용자가 동의한 뒤에만 불러오게 하세요(동의 관리 도구 사용). 처리방침에는 어떤 정보를 어떤 목적으로 수집하는지 적으세요.',
    fixPrompt: '내 사이트의 분석·광고 추적 스크립트가 사용자가 쿠키 동의를 한 뒤에만 로드되도록 고쳐줘. 동의 전에는 어떤 추적 요청도 나가지 않게 해줘.',
  },

  // ── B 코드 스캔 (문서에 없는 신규. ID 접두사 CODE-) ──
  'CODE-KEY-001': {
    id: 'CODE-KEY-001',
    title: '코드에 비밀 키가 직접 적혀 있음 (하드코딩)',
    category: 'API',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      '소스 코드 안에 API 키가 그대로 적혀 있습니다. 코드를 GitHub에 올리거나 다른 사람과 공유하는 순간 키도 함께 퍼지고, 나중에 지워도 Git 기록에 남습니다. 브라우저 코드라면 배포와 동시에 누구나 볼 수 있습니다.\n\n예시: new OpenAI({ apiKey: "sk-proj-..." })를 그대로 커밋해서 공개 저장소에 올림',
    recommendation:
      '① 이 키는 이미 퍼졌다고 보고 폐기 후 새로 발급하세요.\n② 키는 .env.local에 두고 코드에서는 process.env.OPENAI_API_KEY처럼 불러 쓰세요.\n③ .env.local이 .gitignore에 들어 있는지 확인하세요.',
    fixPrompt: '내 코드에 직접 적힌 API 키를 .env.local로 옮기고, 코드에서는 환경 변수로 읽도록 고쳐줘. 브라우저 코드에서 쓰고 있다면 서버 API 라우트로 옮겨줘.',
  },
  'CODE-KEY-002': {
    id: 'CODE-KEY-002',
    title: '비밀 키로 보이는 값이 코드·문서·시험 코드에 있음',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'medium',
    description:
      '키 모양의 값이 있지만, 문서·시험 코드·주석에 있거나 형식이 느슨해서 진짜 키인지 확신할 수 없습니다. 진짜 키라면 저장소를 통해 퍼집니다.\n\n예시: 시험 코드에 실제 결제 키를 붙여 넣고 그대로 커밋',
    recommendation: '실제로 쓰는 키인지 확인하세요. 진짜 키라면 폐기 후 새로 발급하고, 예시에는 sk-your-key-here 같은 자리표시 값을 쓰세요.',
    fixPrompt: '코드와 문서에 있는 API 키가 진짜 키인지 확인하는 방법을 알려주고, 시험 코드에서는 환경 변수나 가짜 값을 쓰도록 고쳐줘.',
  },
  'CODE-ENV-001': {
    id: 'CODE-ENV-001',
    title: '.env 파일이 Git에 올라가 있음',
    category: 'API',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      '비밀 설정 파일(.env)이 Git 저장소에 들어 있습니다. 저장소를 push하면 안의 API 키와 DB 비밀번호가 그대로 올라가고, 파일을 지워도 과거 커밋에 남습니다.\n\n예시: 공개 저장소에 올라간 .env의 AWS 키를 봇이 몇 분 만에 가져가 채굴 서버를 띄움',
    recommendation:
      '① .gitignore에 .env* 를 추가하고(.env.example은 예외로 둬도 됨)\n② git rm --cached .env 로 추적을 멈추고\n③ 이미 push했다면 안에 든 키를 모두 폐기·재발급하세요. 과거 커밋에도 남아 있습니다.',
    fixPrompt: '.env 파일이 Git에 올라가 있어. .gitignore를 고치고 git rm --cached로 추적을 멈추는 명령을 알려줘. 이미 push했다면 키를 교체하는 순서도 알려줘.',
  },
  'CODE-ENV-002': {
    id: 'CODE-ENV-002',
    title: '.env 파일이 .gitignore에 없음',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      '.env 파일이 아직 Git에 올라가지는 않았지만 .gitignore로 막혀 있지 않습니다. git add . 한 번이면 비밀 값이 저장소에 들어갑니다.\n\n예시: 커밋할 때 습관적으로 git add .를 해서 .env까지 올라감',
    recommendation: '.gitignore에 아래 줄을 추가하세요.\n.env*\n!.env.example',
    fixPrompt: '.gitignore에 .env 파일들이 올라가지 않도록 규칙을 추가해줘. .env.example은 올라가도 되게 해줘.',
  },
  'CODE-PUBLIC-001': {
    id: 'CODE-PUBLIC-001',
    title: '브라우저로 공개되는 변수(NEXT_PUBLIC_ 등)에 비밀 값',
    category: 'API',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      'NEXT_PUBLIC_, VITE_, REACT_APP_로 시작하는 환경 변수는 빌드할 때 JS 파일에 그대로 박혀 브라우저로 내려갑니다. 여기에 비밀 키를 넣으면 .env를 숨겨도 누구나 볼 수 있습니다.\n\n예시: 에러가 나서 OPENAI_API_KEY를 NEXT_PUBLIC_OPENAI_API_KEY로 바꿨더니 키가 배포됨',
    recommendation:
      '비밀 값은 앞머리 없는 이름(OPENAI_API_KEY)으로 두고 서버 코드(API 라우트, 서버 액션)에서만 쓰세요. 브라우저는 내 서버 API를 거쳐 호출하게 하세요. 이미 배포했다면 키를 교체하세요.',
    fixPrompt: 'NEXT_PUBLIC_(또는 VITE_)으로 시작하는 환경 변수에 비밀 키가 들어 있어. 서버 전용 변수로 바꾸고, 이 키를 쓰는 코드를 서버 API 라우트로 옮겨줘.',
  },
  'CODE-AUTH-001': {
    id: 'CODE-AUTH-001',
    title: '로그인 확인 없이 DB를 다루는 API 라우트',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0009 · T1213 (Data from Information Repositories)',
    detectionLikelihood: 'high',
    description:
      'DB를 읽거나 쓰는 API 라우트에 로그인 확인 코드가 보이지 않습니다. 주소만 알면 누구나 데이터를 가져가거나 바꿀 수 있습니다.\n\n예시: /api/users 라우트가 prisma.user.findMany()를 그대로 돌려줘서 전체 회원 정보가 노출',
    recommendation:
      '라우트 맨 앞에서 로그인과 권한을 확인하세요.\nconst session = await auth();\nif (!session) return new Response("Unauthorized", { status: 401 });\n\n여러 라우트에 한꺼번에 걸려면 middleware(proxy)를 쓰세요.',
    fixPrompt: '로그인 확인이 없는 API 라우트에 세션 확인을 추가해줘. 로그인하지 않았으면 401, 남의 데이터면 403을 돌려주게 해줘.',
  },
  'CODE-AUTH-002': {
    id: 'CODE-AUTH-002',
    title: '로그인 확인을 브라우저 안에서만 함 — 누구나 우회할 수 있음',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.5.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A07:2021',
    detectionLikelihood: 'medium',
    description:
      '비밀번호가 맞는지 확인하는 일을 브라우저에서 도는 코드가 직접 하고 있습니다. 브라우저 코드는 누구나 열어 보고 고칠 수 있어서, 개발자 도구에서 값을 바꾸거나 코드에 적힌 비밀번호를 읽으면 로그인 없이 통과할 수 있습니다. 로그인 확인은 반드시 서버에서 해야 합니다.\n\n예시: if (users[email] !== password) 처럼 브라우저가 가입 정보(localStorage)와 비교해서 로그인을 허용함',
    recommendation:
      '비밀번호 확인은 서버(API)에서 하세요.\n브라우저는 이메일과 비밀번호를 서버로 보내기만 하고, 서버가 확인한 뒤 세션 쿠키나 토큰을 돌려주게 만드세요.\n직접 만들기 부담되면 Supabase Auth, Clerk, NextAuth 같은 인증 서비스를 쓰세요.',
    fixPrompt: '내 로그인 코드가 브라우저(localStorage)에서 비밀번호를 비교하고 있어. 서버 API에서 비밀번호를 해시로 비교하고 세션을 발급하도록 바꿔줘. 인증 서비스(Supabase Auth 등)를 쓰는 방법도 알려줘.',
  },
  'CODE-DEBUG-001': {
    id: 'CODE-DEBUG-001',
    title: '디버그 모드가 켜진 채로 코드에 적혀 있음',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0001 · T1190 (Exploit Public-Facing Application)',
    detectionLikelihood: 'high',
    description:
      '서버가 디버그 모드로 켜지도록 코드에 적혀 있습니다. 디버그 모드는 오류가 나면 코드·변수 값·경로를 화면에 그대로 보여 주고, Flask는 브라우저에서 파이썬 명령을 실행하는 창(디버거)까지 열어 줍니다. 운영 서버에서 켜져 있으면 누구나 내부 정보를 보거나 서버를 조종할 수 있습니다.\n\n예시: app.run(debug=True)로 띄운 서버에서 일부러 오류를 내면 소스 코드와 환경 변수가 화면에 보임',
    recommendation:
      '디버그는 내 컴퓨터에서 개발할 때만 켜고, 운영에서는 꺼 두세요.\n① Flask: app.run(debug=True)를 지우고 운영에서는 gunicorn으로 띄우세요. 개발할 때만 flask --debug run을 쓰세요.\n② Django: DEBUG = os.environ.get("DEBUG") == "1" 처럼 환경 변수로 바꾸고 운영에서는 설정하지 마세요.\n③ FastAPI: FastAPI(debug=True)를 지우세요.',
    fixPrompt: '내 코드에서 디버그 모드(debug=True, DEBUG = True)를 코드에 고정하지 말고 환경 변수로 켜고 끄게 바꿔줘. 환경 변수가 없으면 꺼진 상태가 기본이어야 해. 운영 실행 명령은 gunicorn으로 안내해줘.',
  },
  'CODE-SECRET-001': {
    id: 'CODE-SECRET-001',
    title: '로그인 서명용 비밀 값이 약하거나 코드에 적혀 있음',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.5.1',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'medium',
    description:
      'SECRET_KEY, JWT_SECRET처럼 로그인 세션·토큰에 도장을 찍는 비밀 값이 "secret", "changeme" 같은 흔한 글자이거나 코드 안에 그대로 적혀 있습니다. 이 값을 알면 누구나 가짜 로그인 표(세션·JWT)를 만들어 다른 사람이나 관리자로 로그인할 수 있습니다. 코드를 공유하거나 GitHub에 올리면 값도 함께 퍼집니다.\n\n예시: app.config["SECRET_KEY"] = "super-secret-key" 이면 관리자 세션 쿠키를 직접 만들 수 있음',
    recommendation:
      '① 이미 퍼졌다고 보고 새 값으로 바꾸세요 (바꾸면 로그인 중인 사람은 로그아웃됩니다).\n② 새 값은 길고 무작위로 만드세요: python -c "import secrets; print(secrets.token_hex(32))"\n③ 코드에는 적지 말고 환경 변수에서 읽으세요: SECRET_KEY = os.environ["SECRET_KEY"] (없으면 서버가 시작되지 않게)\n④ .env 파일은 .gitignore에 넣으세요.',
    fixPrompt: '내 코드에 적힌 SECRET_KEY·JWT_SECRET을 환경 변수에서 읽도록 바꿔줘. 환경 변수가 없으면 기본값을 쓰지 말고 시작 때 오류를 내게 해줘. 새 값을 만드는 명령과 .env.example 예시도 알려줘.',
  },
  'CODE-WEBHOOK-001': {
    id: 'CODE-WEBHOOK-001',
    title: '웹훅 서명 확인 없음 — 가짜 결제 완료 알림을 받을 수 있음',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A08:2021',
    mitreRef: 'TA0005 · T1565 (Data Manipulation)',
    detectionLikelihood: 'high',
    description:
      '결제사 등이 보내는 알림(웹훅)을 받는 주소에서, 정말 그 회사가 보낸 건지 확인(서명 검증)하는 코드가 보이지 않습니다. 누구나 "결제 완료" 알림을 흉내 내서 돈을 내지 않고 상품을 받을 수 있습니다.\n\n예시: 공격자가 /api/webhook/payment로 가짜 결제 완료 요청을 보내 유료 기능을 공짜로 사용',
    recommendation:
      '결제사가 제공하는 서명 검증을 쓰세요.\nStripe: stripe.webhooks.constructEvent(body, signature, WEBHOOK_SECRET)\n토스페이먼츠 등: 받은 결제 키로 결제사 API에 결제 상태를 다시 조회해 확인',
    fixPrompt: '내 결제 웹훅 라우트에 서명 검증(또는 결제사 API로 결제 상태 재조회)을 추가해서 가짜 알림을 거부하게 해줘.',
  },
  'CODE-LLM-001': {
    id: 'CODE-LLM-001',
    title: 'AI 호출 라우트에 사용량 제한 없음 (요금 폭탄 위험)',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A04:2021',
    mitreRef: 'TA0040 · T1496 (Resource Hijacking)',
    detectionLikelihood: 'high',
    description:
      'AI(OpenAI, Claude 등)를 부르는 API에 사용자별 호출 횟수 제한이 보이지 않습니다. 로그인한 사용자 한 명이나 봇이 반복 호출하면 AI 요금이 순식간에 늘어납니다.\n\n예시: 스크립트로 /api/chat을 밤새 호출해 다음 날 요금 수십만 원',
    recommendation: '사용자별(또는 IP별) 호출 횟수 제한을 거세요. 예) Upstash Ratelimit, Vercel Firewall 규칙. AI 업체 대시보드의 월 사용 한도도 함께 설정하세요.',
    fixPrompt: 'AI를 호출하는 내 API 라우트에 사용자별 rate limit을 추가해줘. 한도를 넘으면 429를 돌려주게 해줘.',
  },
  'CRS-001': {
    id: 'CRS-001',
    title: 'CORS가 모든 사이트(*)를 허용함',
    category: '기본 보안',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.9.3',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0009 · T1190 (Exploit Public-Facing Application)',
    detectionLikelihood: 'medium',
    description:
      '다른 사이트의 자바스크립트가 이 주소의 응답을 읽도록 모든 곳(*)에 허용하고 있습니다. 일부러 공개한 API라면 괜찮지만, 로그인이 필요한 데이터를 주는 주소라면 위험합니다.\n\n예시: 악성 사이트가 방문자 브라우저로 내 API를 불러 데이터를 가져감',
    recommendation:
      '허용할 사이트를 직접 적으세요. 예: Access-Control-Allow-Origin: https://내서비스.com (공개 API가 아니라면 * 는 쓰지 마세요)',
    fixPrompt: '내 서버의 CORS 설정에서 Access-Control-Allow-Origin을 * 대신 내 서비스 주소 목록(허용 목록)으로 바꿔줘.',
  },
  'CRS-002': {
    id: 'CRS-002',
    title: 'CORS가 요청한 사이트를 가리지 않고 그대로 허용함 (Origin 반사)',
    category: '기본 보안',
    severity: 'high',
    ismsRef: 'ISMS-P 2.9.3',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0009 · T1190 (Exploit Public-Facing Application)',
    detectionLikelihood: 'medium',
    description:
      '서버가 요청을 보낸 사이트 주소를 그대로 허용 목록처럼 되돌려 줍니다. 사실상 모든 사이트를 허용하는 것과 같습니다.\n\n예시: 처음 보는 주소 attacker-test.example로 요청했는데도 그 주소를 허용한다고 답함',
    recommendation:
      '허용 목록(고정된 주소 몇 개)과 비교해서, 목록에 있는 주소일 때만 그 주소를 돌려주세요. 목록에 없으면 Access-Control-Allow-Origin 헤더를 붙이지 마세요.',
    fixPrompt: '내 서버의 CORS 설정이 요청의 Origin을 그대로 되돌려 주지 않게 하고, 허용할 주소 목록과 비교하도록 고쳐줘.',
  },
  'CRS-003': {
    id: 'CRS-003',
    title: 'CORS가 아무 사이트나 허용하면서 로그인 쿠키까지 허용함',
    category: '기본 보안',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.9.3',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0009 · T1539 (Steal Web Session Cookie)',
    detectionLikelihood: 'medium',
    description:
      '요청한 사이트를 그대로 허용하는 데다 Access-Control-Allow-Credentials: true까지 켜져 있습니다. 악성 사이트가 방문자의 로그인 상태를 이용해 내 API에서 개인 데이터를 읽어 갈 수 있습니다.\n\n예시: 로그인한 사용자가 악성 사이트에 들어가면, 그 사이트가 몰래 내 서비스의 /api/me를 불러 이름·전화번호를 가져감',
    recommendation:
      '① 허용 목록에 있는 주소만 허용하고, ② 꼭 필요하지 않다면 Allow-Credentials를 끄세요.',
    fixPrompt: '내 서버의 CORS 설정에서 Origin 반사와 Allow-Credentials: true 조합을 없애고, 허용 주소 목록에 있을 때만 허용하도록 고쳐줘.',
  },
  'CKI-001': {
    id: 'CKI-001',
    title: '로그인 쿠키에 HttpOnly가 없음',
    category: '기본 보안',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.9.3',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0006 · T1539 (Steal Web Session Cookie)',
    detectionLikelihood: 'medium',
    description:
      '로그인 상태를 담은 것으로 보이는 쿠키를 자바스크립트가 읽을 수 있습니다. 화면에 악성 스크립트가 끼어들면(XSS) 쿠키가 통째로 훔쳐집니다.\n\n예시: 댓글에 심은 스크립트가 document.cookie로 로그인 쿠키를 읽어 공격자에게 보냄',
    recommendation:
      '쿠키를 만들 때 HttpOnly 옵션을 켜세요. 예: res.cookie("sid", value, { httpOnly: true, secure: true, sameSite: "lax" })',
    fixPrompt: '내 서버가 만드는 로그인(세션) 쿠키에 httpOnly, secure, sameSite 옵션을 모두 켜줘.',
  },
  'CKI-002': {
    id: 'CKI-002',
    title: '로그인 쿠키에 Secure가 없음',
    category: '기본 보안',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.9.3',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0006 · T1557 (Adversary-in-the-Middle)',
    detectionLikelihood: 'medium',
    description:
      '로그인 쿠키가 HTTPS가 아닌 연결로도 전송될 수 있습니다. 공용 와이파이에서 쿠키를 엿볼 수 있습니다.\n\n예시: 카페 와이파이에서 http로 접속하면 로그인 쿠키가 암호화 없이 전송됨',
    recommendation:
      '쿠키에 Secure 옵션을 켜고, 사이트 전체를 HTTPS로만 접속하게 하세요.',
    fixPrompt: '내 서버가 만드는 로그인(세션) 쿠키에 secure 옵션을 켜줘.',
  },
  'CKI-003': {
    id: 'CKI-003',
    title: '로그인 쿠키에 SameSite가 없음',
    category: '기본 보안',
    severity: 'low',
    ismsRef: 'ISMS-P 2.9.3',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0001 · T1189 (Drive-by Compromise)',
    detectionLikelihood: 'medium',
    description:
      '다른 사이트에서 보낸 요청에도 이 쿠키가 따라갈 수 있어서, 사용자 몰래 요청을 보내는 공격(CSRF)에 약해질 수 있습니다. 요즘 브라우저는 기본값(Lax)을 쓰지만 직접 적어 두는 것이 안전합니다.\n\n예시: 악성 사이트의 숨은 폼이 사용자 대신 "회원 탈퇴" 요청을 보냄',
    recommendation:
      '쿠키에 SameSite=Lax(또는 Strict)를 적으세요. SameSite=None은 Secure와 함께일 때만 쓰세요.',
    fixPrompt: '내 서버가 만드는 로그인(세션) 쿠키에 sameSite: "lax" 옵션을 추가해줘.',
  },
  'HDRQ-001': {
    id: 'HDRQ-001',
    title: 'CSP 헤더가 있지만 스크립트 제한이 약함',
    category: '기본 보안',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0002 · T1059.007 (XSS)',
    detectionLikelihood: 'medium',
    description:
      'Content-Security-Policy는 있지만 스크립트 규칙에 \'unsafe-inline\', \'unsafe-eval\', * 같은 느슨한 값이 있습니다. 이러면 화면에 악성 스크립트가 끼어들어도(XSS) 브라우저가 막지 못해서, CSP가 있어도 방어 효과가 크게 줄어듭니다.\n\n예시: 댓글에 심은 <script>가 \'unsafe-inline\' 때문에 그대로 실행됨',
    recommendation:
      "nonce 방식으로 바꾸세요. 예: script-src 'self' 'nonce-랜덤값' 'strict-dynamic' (Next.js는 proxy.ts에서 요청마다 nonce를 만들어 넣을 수 있습니다). 'unsafe-eval'은 쓰는 라이브러리를 바꿔 없애는 것이 좋습니다.",
    fixPrompt: "내 Content-Security-Policy의 script-src에서 'unsafe-inline'과 'unsafe-eval'을 없애고 nonce 방식으로 바꿔줘.",
  },
  'HDRQ-002': {
    id: 'HDRQ-002',
    title: 'HSTS 유효 기간(max-age)이 6개월 미만이거나 꺼져 있음',
    category: '기본 보안',
    severity: 'low',
    ismsRef: 'ISMS-P 2.7.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0001 · T1557 (MITM)',
    detectionLikelihood: 'low',
    description:
      'HSTS 헤더는 있지만 "HTTPS로만 접속하라"고 브라우저가 기억하는 기간(max-age)이 6개월(15552000초)보다 짧거나 0입니다. (판정 기준은 6개월=15552000초로, 1년을 권장하지만 helmet 등 널리 쓰는 기본값을 오탐으로 보지 않도록 완화했습니다.) 기간이 지나면 다시 암호화되지 않은 연결로 낚일 수 있습니다.\n\n예시: Strict-Transport-Security: max-age=300 (5분 뒤 잊어버림)',
    recommendation: 'Strict-Transport-Security: max-age=63072000; includeSubDomains; preload',
    fixPrompt: 'HSTS 헤더의 max-age를 63072000으로 늘리고 includeSubDomains를 추가해줘.',
  },
  'HDRQ-003': {
    id: 'HDRQ-003',
    title: 'X-Frame-Options 값이 올바르지 않음',
    category: '기본 보안',
    severity: 'low',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0001 · T1189 (Drive-by Compromise)',
    detectionLikelihood: 'low',
    description:
      'X-Frame-Options가 DENY나 SAMEORIGIN이 아닌 값입니다. ALLOW-FROM 같은 값은 최신 브라우저가 무시해서 다른 사이트가 이 페이지를 몰래 액자(iframe)에 넣어 클릭을 가로채는 공격(클릭재킹)을 막지 못합니다.\n\n예시: X-Frame-Options: ALLOW-FROM https://partner.example',
    recommendation: 'X-Frame-Options: DENY (또는 SAMEORIGIN). 특정 사이트만 허용하려면 CSP의 frame-ancestors https://partner.example 를 쓰세요.',
    fixPrompt: 'X-Frame-Options를 DENY로 바꾸고, 필요하면 CSP frame-ancestors로 허용할 사이트를 지정해줘.',
  },
  'SSL-001': {
    id: 'SSL-001',
    title: 'HTTPS 인증서가 만료됐거나 곧 만료됨',
    category: '기본 보안',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.9.2',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0001 · T1557 (MITM)',
    detectionLikelihood: 'high',
    description:
      '사이트의 HTTPS 인증서가 만료됐거나 14일 안에 만료됩니다. 만료되면 방문자 브라우저에 "안전하지 않음" 경고가 크게 떠서 사실상 접속이 막힙니다.\n\n예시: 인증서 자동 갱신이 실패한 줄 모르고 있다가 어느 날 모든 방문자에게 경고 화면이 뜸',
    recommendation: '자동 갱신(Let\'s Encrypt, 호스팅 업체 기능)을 켜고, 만료 알림을 받도록 설정하세요.',
    fixPrompt: '내 사이트의 HTTPS 인증서 자동 갱신 설정을 확인하고, 만료 전에 알림을 받는 방법을 알려줘.',
  },
  'SSL-002': {
    id: 'SSL-002',
    title: '브라우저가 믿지 않는 HTTPS 인증서',
    category: '기본 보안',
    severity: 'high',
    ismsRef: 'ISMS-P 2.9.2',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0001 · T1557 (MITM)',
    detectionLikelihood: 'high',
    description:
      '인증서가 자체 서명이거나 도메인 이름이 맞지 않는 등의 이유로 브라우저가 믿지 않습니다. 방문자에게 경고가 뜨고, 가짜 사이트와 구분할 수 없습니다.\n\n예시: 인증서의 도메인은 www.example.com인데 example.com으로 접속하면 경고가 뜸',
    recommendation: '공인 인증기관(Let\'s Encrypt 등)에서 발급한 인증서를 쓰고, 접속하는 모든 도메인이 인증서에 들어 있게 하세요.',
    fixPrompt: '내 사이트에 공인 인증서를 설정하고, 도메인 이름이 맞도록 고치는 방법을 알려줘.',
  },
  'SSL-003': {
    id: 'SSL-003',
    title: 'http로 접속해도 https로 보내 주지 않음',
    category: '기본 보안',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.9.2',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0001 · T1557 (MITM)',
    detectionLikelihood: 'high',
    description:
      '주소를 http://로 입력한 방문자를 https://로 자동으로 보내지 않고 암호화되지 않은 상태로 그대로 보여 줍니다. 공용 와이파이에서 로그인 정보가 엿보일 수 있습니다.\n\n예시: 카페에서 example.com을 입력하면 http로 접속되고, 그 연결의 비밀번호가 그대로 노출됨',
    recommendation: '서버나 호스팅 설정에서 http 요청을 301로 https에 보내도록 설정하세요. (Vercel·Netlify는 기본 제공)',
    fixPrompt: '내 서버가 http 요청을 같은 주소의 https로 301 리다이렉트하도록 설정해줘.',
  },
  'SSL-004': {
    id: 'SSL-004',
    title: '사이트가 HTTPS가 아닌 HTTP로 운영됨',
    category: '기본 보안',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.9.2',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0001 · T1557 (MITM)',
    detectionLikelihood: 'high',
    description:
      '운영 주소가 http://로 시작해서 주고받는 모든 내용(로그인, 개인정보)이 암호화되지 않습니다. 같은 네트워크의 누구나 내용을 볼 수 있습니다.\n\n예시: 회원가입 폼의 이메일·비밀번호가 평문으로 전송됨',
    recommendation: 'HTTPS를 적용하세요. 대부분의 호스팅(Vercel, Netlify, Cloudflare)은 무료로 자동 설정해 줍니다.',
    fixPrompt: '내 사이트를 HTTPS로 서비스하도록 설정하고, http 접속은 https로 보내도록 해줘.',
  },
  'SSL-005': {
    id: 'SSL-005',
    title: '오래된 TLS 프로토콜로 연결됨',
    category: '기본 보안',
    severity: 'high',
    ismsRef: 'ISMS-P 2.9.2',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0001 · T1557 (MITM)',
    detectionLikelihood: 'medium',
    description:
      '서버가 TLS 1.1 이하 같은 오래된 암호화 방식으로 연결을 맺었습니다. 알려진 약점이 있어서 지금은 쓰지 않는 것이 원칙입니다. (이 검사는 우리 도구가 실제로 맺은 연결만 보므로, 서버가 옛 방식도 허용하는지는 모릅니다.)\n\n예시: 서버 설정이 TLS 1.0을 켜 둔 채로 남아 있음',
    recommendation: '서버·로드밸런서 설정에서 TLS 1.2 이상만 허용하세요.',
    fixPrompt: '내 서버 설정에서 TLS 1.0, 1.1을 끄고 1.2 이상만 허용하도록 바꿔줘.',
  },
  'CODE-SQLI-001': {
    id: 'CODE-SQLI-001',
    title: '요청에서 받은 값을 SQL 문장에 그대로 이어 붙임 (SQL 인젝션 위험)',
    category: 'DB',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A03:2021',
    mitreRef: 'TA0001 · T1190 (Exploit Public-Facing Application)',
    detectionLikelihood: 'high',
    description:
      '사용자가 보낸 값(주소의 id, 검색어, 폼 입력)을 SQL 글자에 직접 이어 붙이고 있습니다. 공격자가 값 대신 SQL 명령을 보내면 DB가 그대로 실행해서 전체 데이터를 읽거나 지울 수 있습니다.\n\n예시: 검색어 칸에 \' OR 1=1 -- 를 넣었더니 모든 회원 정보가 한꺼번에 조회됨',
    recommendation:
      '값을 문장에 붙이지 말고 따로 전달하세요(파라미터 바인딩). 예: db.query("SELECT * FROM users WHERE id = $1", [id]). Prisma는 $queryRaw`...` 태그 방식이나 일반 메서드를 쓰고, $queryRawUnsafe는 피하세요.',
    fixPrompt: '내 코드에서 SQL 문자열에 사용자 입력을 직접 붙이는 부분을 모두 찾아서, 파라미터 바인딩(플레이스홀더)으로 바꿔줘.',
  },
  'CODE-PII-001': {
    id: 'CODE-PII-001',
    title: '주민번호·카드번호 같은 민감한 값을 암호화 표시 없이 저장하는 것으로 보임',
    category: '법',
    severity: 'high',
    ismsRef: 'ISMS-P 2.7.1',
    pipaRef: '개인정보보호법 제24조 · 제29조 · 안전성 확보조치 기준 제7조',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0009 · T1213 (Data from Information Repositories)',
    detectionLikelihood: 'medium',
    description:
      '주민등록번호·여권번호·운전면허번호 같은 고유식별정보나 카드번호·계좌번호를 글자 컬럼에 그대로 저장하는 구조로 보입니다. 이런 정보는 암호화해서 저장해야 할 수 있고(위반 가능성, 전문가 확인 권장), 유출되면 피해가 큽니다.\n\n예시: users 테이블의 ssn 컬럼에 900101-1234567이 그대로 들어 있음',
    recommendation:
      '꼭 필요한 정보가 아니면 받지 마세요. 필요하면 앱 단계에서 암호화(AES-256-GCM)한 값만 저장하거나, 결제는 카드사·PG(토스, 스트라이프)의 토큰만 저장하세요. 카드번호 전체는 저장하지 않는 것이 원칙입니다.',
    fixPrompt: '내 DB 스키마에서 주민번호·카드번호처럼 민감한 컬럼을 찾아서, 저장 전에 AES-256-GCM으로 암호화하도록 바꿔줘. 가능하면 받지 않거나 토큰만 저장하는 방법도 알려줘.',
  },
  'CODE-PW-001': {
    id: 'CODE-PW-001',
    title: '비밀번호를 암호화하지 않고 저장하거나 비교하는 것으로 보임',
    category: '법',
    severity: 'high',
    ismsRef: 'ISMS-P 2.7.1',
    pipaRef: '개인정보보호법 제29조 · 안전성 확보조치 기준 제7조',
    owaspRef: 'A02:2021',
    mitreRef: 'TA0006 · T1555 (Credentials from Password Stores)',
    detectionLikelihood: 'medium',
    description:
      '회원의 비밀번호를 bcrypt·argon2 같은 해시(되돌릴 수 없는 암호화) 없이 그대로 저장하거나 비교하는 코드로 보입니다. DB가 한 번 유출되면 모든 회원의 비밀번호가 그대로 드러나고, 다른 사이트의 같은 비밀번호까지 위험해질 수 있습니다. 비밀번호는 복호화되지 않게 일방향 암호화하여 저장해야 할 수 있습니다(위반 가능성, 전문가 확인 권장).\n\n예시: DB 백업 파일이 유출됐는데 users 테이블의 password 칸에 사용자가 입력한 비밀번호가 그대로 들어 있음',
    recommendation:
      '저장할 때는 해시하고, 로그인할 때는 해시끼리 비교하세요. 예: const hash = await bcrypt.hash(password, 12); … await bcrypt.compare(input, hash). 직접 만들기 부담되면 Supabase Auth, Clerk, NextAuth 같은 인증 서비스를 쓰는 편이 안전합니다.',
    fixPrompt: '내 회원가입·로그인 코드에서 비밀번호를 bcrypt(또는 argon2)로 해시해서 저장하고, 로그인 때는 compare로 확인하도록 고쳐줘. 이미 저장된 비밀번호를 옮기는 방법도 알려줘.',
  },
  'CODE-LOG-001': {
    id: 'CODE-LOG-001',
    title: '개인정보를 다루는데 접속기록을 남기는 코드가 보이지 않음',
    category: '법',
    severity: 'low',
    ismsRef: 'ISMS-P 2.9.4',
    pipaRef: '개인정보보호법 제29조 · 안전성 확보조치 기준 제8조',
    detectionLikelihood: 'low',
    description:
      '개인정보를 받는 서비스로 보이는데, 누가 언제 접속하고 개인정보를 조회·수정했는지 남기는 코드(접속기록)를 찾지 못했습니다. 개인정보처리시스템의 접속기록은 일정 기간(보통 1년 이상) 보관해야 할 수 있습니다(위반 가능성, 전문가 확인 권장).\n\n예시: 회원 정보가 유출됐는데 누가 언제 조회했는지 기록이 없어 원인을 찾을 수 없음',
    recommendation:
      '로그인·개인정보 조회·수정·삭제 때마다 (누가, 언제, 무엇을, 어디서) 기록하는 audit_logs 테이블을 만들고, 지우지 말고 1년 이상 보관하세요. 호스팅 로그는 보관 기간이 짧은 경우가 많습니다.',
    fixPrompt: '내 서비스에 접속기록(audit_logs) 기능을 추가해줘. 로그인, 개인정보 조회·수정·삭제 때 사용자 id, 시각, 작업 종류, IP를 저장하고 수정·삭제할 수 없게 해줘.',
  },
  'CODE-IDOR-001': {
    id: 'CODE-IDOR-001',
    title: '주소의 id만 바꾸면 남의 데이터가 조회될 수 있는 구조',
    category: 'API',
    severity: 'high',
    ismsRef: 'ISMS-P 2.5.5',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0009 · T1213 (Data from Information Repositories)',
    detectionLikelihood: 'medium',
    description:
      '로그인은 확인하지만, 주소에 들어온 id로 데이터를 찾을 때 "이 데이터가 로그인한 사람의 것인지"는 확인하지 않는 것으로 보입니다. 로그인한 아무나 id 숫자만 바꿔 다른 사람의 주문·메모·정보를 볼 수 있습니다.\n\n예시: /api/orders/101 을 /api/orders/102 로 바꿨더니 다른 사람의 주소와 전화번호가 보임',
    recommendation:
      '조회 조건에 로그인한 사용자의 id를 함께 넣으세요. 예: prisma.order.findFirst({ where: { id, userId: session.user.id } }). Supabase라면 RLS 정책(auth.uid() = user_id)으로도 막을 수 있습니다.',
    fixPrompt: '내 API 라우트에서 주소의 id로 데이터를 찾을 때, 로그인한 사용자의 것인지도 함께 확인하도록 고쳐줘. 남의 것이면 404를 돌려줘.',
  },
  'CODE-RATE-001': {
    id: 'CODE-RATE-001',
    title: '로그인 없이 쓸 수 있는 쓰기 API에 요청 횟수 제한이 없음',
    category: 'API',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A04:2021',
    mitreRef: 'TA0040 · T1499 (Endpoint DoS)',
    detectionLikelihood: 'medium',
    description:
      '데이터를 만들거나 바꾸는 API(POST·PUT·DELETE)에 로그인 확인도, 요청 횟수 제한도 보이지 않습니다. 누구나 스크립트로 무한히 호출해서 저장소(DB, Redis)를 쓰레기 데이터로 채우거나, 사용량 기반 요금을 키울 수 있습니다.\n\n예시: 봇이 공유 표 생성 API를 하루 수십만 번 호출해 무료 저장 용량이 가득 참',
    recommendation:
      '쓰기 API에 IP(또는 사용자)별 횟수 제한을 거세요.\nExpress: express-rate-limit → app.use("/api", rateLimit({ windowMs: 60_000, limit: 30 }))\nNext.js·Vercel: @upstash/ratelimit 또는 Vercel Firewall의 Rate Limit 규칙',
    fixPrompt: '내 쓰기 API(POST/PUT/DELETE)에 IP별 요청 횟수 제한을 추가해줘. 한도를 넘으면 429와 Retry-After 헤더를 돌려주게 해줘.',
  },
  'CODE-SUPA-001': {
    id: 'CODE-SUPA-001',
    title: '브라우저 코드에서 Supabase 관리자 키(service_role) 사용',
    category: 'DB',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      "브라우저에서 도는 코드('use client' 파일, Vite의 src)가 Supabase 관리자 키를 씁니다. 이 키는 RLS를 무시하므로, 배포되면 누구나 모든 테이블을 읽고 고치고 지울 수 있습니다.\n\n예시: 관리자 화면 컴포넌트에서 service_role로 createClient를 만들어 키가 JS 파일에 포함됨",
    recommendation: '브라우저 코드에서는 anon(publishable) 키만 쓰세요. 관리자 권한이 필요한 작업은 서버(API 라우트, 서버 액션, Edge Function)로 옮기고, 그곳에서만 service_role 키를 쓰세요.',
    fixPrompt: "'use client' 컴포넌트에서 Supabase service_role 키를 쓰고 있어. 관리자 작업을 서버 액션(또는 API 라우트)으로 옮기고 브라우저에서는 anon 키만 쓰게 고쳐줘.",
  },
  'CODE-RLS-001': {
    id: 'CODE-RLS-001',
    title: 'Supabase 테이블에 RLS를 켜지 않음',
    category: 'DB',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0009 · T1213 (Data from Information Repositories)',
    detectionLikelihood: 'high',
    description:
      'Supabase는 브라우저가 DB에 바로 질의합니다. RLS(행 단위 접근 제한)가 꺼진 테이블은 공개된 anon 키만으로 누구나 전체를 읽고 쓸 수 있습니다.\n\n예시: orders 테이블에 RLS가 없어 다른 사람의 주문 내역과 주소를 전부 조회',
    recommendation:
      '마이그레이션에 RLS를 켜는 줄과 정책을 추가하세요.\nalter table orders enable row level security;\ncreate policy "본인 주문만" on orders for select using (auth.uid() = user_id);',
    fixPrompt: 'Supabase 마이그레이션에서 RLS가 꺼진 테이블에 RLS를 켜고, 본인 데이터만 읽고 쓸 수 있는 정책을 만들어줘.',
  },

  // ── A-4 DB: 민감 파일, DB 관리 도구, Supabase ──
  'DB-SUPABASE-001': {
    id: 'DB-SUPABASE-001',
    title: 'Supabase 관리자 키(service_role / secret)가 브라우저에 노출',
    category: 'DB',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      'Supabase의 관리자 키가 브라우저로 내려갑니다. 이 키는 RLS(행 단위 접근 제한)를 무시하므로, 키를 가진 사람은 모든 테이블의 모든 데이터를 읽고 고치고 지울 수 있습니다. (anon·publishable 키는 공개용이라 문제가 아닙니다.)\n\n예시: JS 파일에서 service_role 키를 찾아 회원 테이블 전체를 내려받음',
    recommendation:
      '① Supabase 대시보드에서 노출된 키를 즉시 교체(rotate)하세요.\n② 브라우저에서는 anon(또는 publishable) 키만 쓰고, 관리자 키는 서버 코드에서만 쓰세요.\n③ 모든 테이블에 RLS를 켜세요.',
    fixPrompt:
      '내 프론트엔드에 Supabase service_role 키가 들어 있어. 브라우저에서는 anon 키만 쓰도록 고치고, 관리자 권한이 필요한 작업은 서버 API 라우트로 옮겨줘.',
  },
  'DB-SUPABASE-002': {
    id: 'DB-SUPABASE-002',
    title: 'Supabase 테이블을 로그인 없이 읽을 수 있음 (RLS 꺼짐 또는 느슨)',
    category: 'DB',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0009 · T1530 (Data from Cloud Storage)',
    detectionLikelihood: 'high',
    description:
      "화면에 들어 있는 공개용(anon) 키만으로 Supabase 테이블의 행을 실제로 읽을 수 있었습니다. 테이블에 RLS(행 단위 접근 제한)가 꺼져 있거나 \"누구나 읽기\" 규칙이 걸려 있다는 뜻입니다. 공개용 키는 누구나 화면에서 볼 수 있어서, 사실상 누구나 이 테이블을 내려받을 수 있습니다. (읽은 값은 저장하지 않고 열 이름과 개수만 기록했습니다.)\n\n예시: anon 키로 profiles 테이블을 불러와 회원 이메일·전화번호 전체를 가져감",
    recommendation:
      "① Supabase 대시보드 → Table Editor에서 해당 테이블의 RLS를 켜세요 (Enable RLS).\n② 필요한 만큼만 읽게 하는 정책(policy)을 추가하세요. 예: 본인 행만 읽기 (auth.uid() = user_id).\n③ 원래 공개하려는 테이블(글 목록 등)이라면 그대로 두어도 되지만, 열 중에 개인정보가 없는지 확인하세요.",
    fixPrompt:
      "내 Supabase 테이블에 RLS가 꺼져 있어서 anon 키로 데이터가 읽혀. 모든 테이블에 RLS를 켜고, 로그인한 사용자가 자기 행만 읽고 쓰도록 정책(policy) SQL을 만들어줘.",
  },
  'DB-STORAGE-001': {
    id: 'DB-STORAGE-001',
    title: 'Supabase Storage 파일 목록을 로그인 없이 조회할 수 있음',
    category: 'DB',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0009 · T1530 (Data from Cloud Storage)',
    detectionLikelihood: 'high',
    description:
      "공개용(anon) 키만으로 Supabase Storage 버킷의 파일 목록을 가져올 수 있었습니다. 버킷에 \"누구나 목록 보기\" 정책이 있다는 뜻입니다. 업로드된 사용자 파일(증명서, 프로필 사진, 계약서 등)의 이름을 누구나 훑어보고 내려받을 수 있습니다. (파일 이름과 내용은 저장하지 않고 개수만 기록했습니다.)\n\n예시: uploads 버킷 목록에서 다른 사용자의 신분증 사진 파일 이름을 찾아 내려받음",
    recommendation:
      "① Supabase 대시보드 → Storage → Policies에서 storage.objects의 SELECT(읽기) 정책을 확인하세요.\n② 목록 조회는 로그인한 본인 폴더(auth.uid())에만 허용하세요.\n③ 사진처럼 주소로 바로 보여 주는 공개 버킷이어도, 목록 조회 정책까지 열어 둘 필요는 없습니다.",
    fixPrompt:
      "내 Supabase Storage 버킷의 목록 조회가 로그인 없이 열려 있어. storage.objects 정책을 고쳐서 본인 폴더만 목록을 볼 수 있게 SQL을 만들어줘.",
  },
  'DB-FIREBASE-001': {
    id: 'DB-FIREBASE-001',
    title: 'Firebase 데이터를 로그인 없이 읽을 수 있음 (보안 규칙 열림)',
    category: 'DB',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0009 · T1530 (Data from Cloud Storage)',
    detectionLikelihood: 'high',
    description:
      "화면에 들어 있는 Firebase 설정만으로 실시간 데이터베이스, Firestore, Storage 중 하나를 실제로 읽을 수 있었습니다. 보안 규칙(Rules)이 \"누구나 읽기\"로 열려 있다는 뜻입니다. Firebase 설정 값은 원래 공개용이므로, 안전은 전적으로 보안 규칙에 달려 있습니다. (읽은 값은 저장하지 않고 항목 이름과 개수만 기록했습니다.)\n\n예시: 테스트 모드(read: true)로 만든 뒤 그대로 배포해 주문·회원 정보가 통째로 읽힘",
    recommendation:
      "① Firebase 콘솔 → Rules에서 `allow read: if true` 또는 `\".read\": true`를 찾아 지우세요.\n② 로그인한 본인 데이터만 읽도록 규칙을 쓰세요. 예: `allow read: if request.auth.uid == userId`.\n③ 원래 공개하려는 컬렉션(글 목록 등)만 읽기를 열고, 나머지는 기본 거부로 두세요.",
    fixPrompt:
      "내 Firebase 보안 규칙이 누구나 읽기로 열려 있어. 실시간 DB, Firestore, Storage 규칙을 로그인한 사용자가 자기 데이터만 읽고 쓰게 고쳐줘. 공개해야 하는 컬렉션은 따로 알려줄게.",
  },
  'EXP-ENV-001': {
    id: 'EXP-ENV-001',
    title: '.env 파일 노출 — API 키·DB 비밀번호가 그대로 보임',
    category: 'API',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0006 · T1552.001 (Credentials In Files)',
    detectionLikelihood: 'high',
    description:
      '비밀 설정 파일(.env)을 누구나 내려받을 수 있습니다. 안에 든 API 키와 DB 비밀번호로 남이 내 AI 요금을 쓰거나 DB를 통째로 가져갈 수 있습니다. 봇이 가장 먼저 찾는 파일입니다.\n\n예시: /.env에서 OPENAI_API_KEY를 가져가 하루 만에 요금 수백만 원',
    recommendation:
      '① 노출된 키는 지금 바로 모두 폐기하고 새로 발급하세요(파일을 지워도 이미 복사됐을 수 있음).\n② .env가 공개 폴더(public/, 웹 루트)에 들어가지 않게 하고, 서버 설정에서 점(.)으로 시작하는 파일 접근을 막으세요.',
    fixPrompt: '내 사이트에서 /.env 파일이 공개되고 있어. 어떤 설정 때문인지 찾아서 막고, 노출된 키를 교체하는 순서를 알려줘.',
  },
  'EXP-GIT-001': {
    id: 'EXP-GIT-001',
    title: '.git 폴더 노출 — 소스 코드 전체를 내려받을 수 있음',
    category: '기본 보안',
    severity: 'high',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0009 · T1213.003 (Code Repositories)',
    detectionLikelihood: 'high',
    description:
      'Git 저장소 폴더(.git)가 공개되어 있습니다. 도구를 쓰면 과거 커밋까지 포함한 소스 코드 전체를 복원할 수 있고, 예전에 커밋했다 지운 비밀 키도 찾아냅니다.\n\n예시: .git을 내려받아 3개월 전 커밋에 있던 DB 비밀번호를 찾음',
    recommendation:
      '배포 폴더에서 .git을 빼고, 웹 서버에서 /.git 경로 접근을 막으세요.\nNginx: location ~ /\\.git { deny all; }\n\n저장소 주소에 비밀번호가 들어 있었다면 그 비밀번호(토큰)를 폐기하세요.',
    fixPrompt: '내 사이트에서 /.git 폴더가 공개되고 있어. 배포 방식과 웹 서버 설정에서 이를 막는 방법을 알려줘.',
  },
  'EXP-SQL-001': {
    id: 'EXP-SQL-001',
    title: 'DB 백업 파일(.sql) 노출',
    category: 'DB',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0009 · T1213 (Data from Information Repositories)',
    detectionLikelihood: 'high',
    description:
      'DB를 통째로 떠 둔 백업 파일을 누구나 내려받을 수 있습니다. 회원 정보 전체가 한 번에 유출됩니다. 개인정보 유출 신고 대상이 될 수 있습니다.\n\n예시: /backup.sql에 회원 테이블 전체(이메일, 전화번호, 비밀번호 해시)가 들어 있음',
    recommendation:
      '① 백업 파일을 웹에서 접근할 수 있는 폴더에서 즉시 지우세요.\n② 백업은 외부에서 접근할 수 없는 저장소(비공개 버킷 등)에 두세요.\n③ 이미 노출됐다면 유출 여부를 확인하고 필요하면 신고 절차를 밟으세요.',
    fixPrompt: '내 사이트에서 DB 백업 파일(backup.sql)이 공개되고 있어. 파일을 치우고, 백업을 안전하게 보관하는 방법을 알려줘.',
  },
  'EXP-DSSTORE-001': {
    id: 'EXP-DSSTORE-001',
    title: '.DS_Store 파일 노출 — 폴더 안 파일 이름이 드러남',
    category: '기본 보안',
    severity: 'low',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A05:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'high',
    description:
      'macOS가 자동으로 만드는 폴더 정보 파일이 배포되었습니다. 안에 그 폴더의 파일 이름 목록이 들어 있어 숨겨 둔 파일(백업, 관리자 페이지) 이름이 드러납니다.\n\n예시: .DS_Store에서 admin_backup.zip이라는 파일 이름을 찾아 내려받음',
    recommendation: '배포 폴더에서 .DS_Store를 지우고 .gitignore에 .DS_Store를 추가하세요.',
    fixPrompt: '배포 파일에 .DS_Store가 들어가지 않도록 .gitignore와 배포 설정을 고쳐줘.',
  },
  'EXP-PKG-001': {
    id: 'EXP-PKG-001',
    title: 'package.json 노출 — 라이브러리 목록과 버전이 드러남',
    category: '기본 보안',
    severity: 'low',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A06:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'high',
    description:
      '프로젝트 설정 파일이 공개되어 사용 중인 라이브러리와 버전이 드러납니다. 공격자는 취약한 버전을 쓰는지 바로 확인할 수 있습니다. 프로젝트 폴더 전체를 웹에 올렸다는 신호이기도 합니다.\n\n예시: package.json에서 취약점이 알려진 라이브러리 버전을 확인',
    recommendation: '빌드 결과물 폴더(dist/, out/, .next/)만 배포하고, 프로젝트 폴더 전체를 웹 루트로 쓰지 마세요.',
    fixPrompt: '내 사이트에서 /package.json이 공개되고 있어. 빌드 결과물만 배포되도록 설정을 고쳐줘.',
  },
  'EXP-LOG-001': {
    id: 'EXP-LOG-001',
    title: '오류 로그 파일(error.log) 노출',
    category: '기본 보안',
    severity: 'medium',
    ismsRef: 'ISMS-P 2.10.1',
    owaspRef: 'A09:2021',
    mitreRef: 'TA0043 · T1592 (Host Info 노출)',
    detectionLikelihood: 'high',
    description:
      '서버 오류 기록이 공개되어 있습니다. 파일 경로, 내부 주소, 때로는 사용자 정보나 토큰이 오류 메시지에 섞여 나옵니다.\n\n예시: error.log에 "DB 연결 실패: postgres://admin:비밀번호@..."가 그대로 찍힘',
    recommendation: '로그 파일은 웹에서 접근할 수 없는 폴더에 저장하고, 공개 폴더의 로그 파일은 지우세요.',
    fixPrompt: '내 사이트에서 /error.log가 공개되고 있어. 로그 저장 위치를 웹 밖으로 옮기는 방법을 알려줘.',
  },
  'DB-PANEL-001': {
    id: 'DB-PANEL-001',
    title: 'DB 관리 도구가 로그인 없이 열림',
    category: 'DB',
    severity: 'critical',
    ismsRef: 'ISMS-P 2.10.1',
    pipaRef: '개인정보보호법 제29조',
    owaspRef: 'A01:2021',
    mitreRef: 'TA0001 · T1190 (Exploit Public-Facing Application)',
    detectionLikelihood: 'high',
    description:
      'DB를 화면에서 바로 조회·수정하는 관리 도구(pgAdmin, Mongo Express, Redis Commander, Supabase Studio)가 인터넷에 열려 있습니다. 누구나 DB를 읽고, 고치고, 지울 수 있습니다.\n\n예시: /mongo-express에서 users 컬렉션을 통째로 내려받거나 삭제',
    recommendation: 'DB 관리 도구는 인터넷에 공개하지 말고 내 컴퓨터나 내부망(VPN)에서만 접속하세요. 꼭 열어야 하면 강한 비밀번호와 IP 제한을 거세요.',
    fixPrompt: 'DB 관리 도구(pgAdmin/Mongo Express 등)가 외부에 열려 있어. 외부 접속을 막고 내부에서만 쓰는 설정을 알려줘.',
  },
};

// 관측값에 따라 달라지는 것(확신도, 확인 명령 등)은 extra로 덮어쓴다
type Extra = Partial<Pick<Issue, 'confidence' | 'verifyCmd' | 'platformControlled' | 'severity'>>;

export function makeIssue(id: string, evidence: string[], extra: Extra = {}): Issue {
  const entry = CATALOG[id];
  if (!entry) throw new Error(`카탈로그에 없는 이슈 ID: ${id}`);
  return { ...entry, evidence, confidence: '확실', ...extra };
}

// 결과 화면에서 이슈 ID로 제목을 찾을 때 쓴다 (수정 이력 표시)
export const titleOf = (id: string): string => CATALOG[id]?.title ?? id;
