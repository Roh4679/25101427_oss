// URL 스캔 비교용 사례 모음: 실제 서비스에서 흔한 응답 모양을 흉내 낸 가짜 사이트 10개와, 사람(AI 검토자)이 먼저 적어 둔 정답
// 정답은 스캐너를 돌리기 전에 응답을 읽고 판단해서 적었다. 스캐너 결과를 보고 고치지 않는다. (truth / maybe / gaps 뜻은 code-cases.ts와 같음)
// 외부 서버에는 접속하지 않는다: 모든 응답은 이 파일의 함수가 만든다.
import type { TlsInfo } from '../../lib/url-scan/quality.ts';

export interface UrlCase {
  name: string;
  desc: string;
  target: string;
  routes: Record<string, (init?: RequestInit) => Response>;
  fallback: (init?: RequestInit) => Response;
  httpServes?: boolean; // true면 http://로 와도 그대로 응답 (https로 보내지 않음)
  tls?: TlsInfo | null;
  truth: { id: string; why: string }[];
  maybe?: { id: string; why: string }[];
  gaps?: string[];
  expectScoreAtLeast?: number; // 정답 기준으로 이 점수 이상이어야 자연스러움
}

const html = (body: string, headers: Record<string, string> = {}, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
const text = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain', ...headers } });
const withHeaders = (r: Response, extra: Record<string, string>) => { for (const [k, v] of Object.entries(extra)) r.headers.set(k, v); return r; };
const origin = (init?: RequestInit) => new Headers(init?.headers).get('origin');
const good = (days = 200): TlsInfo => ({ protocol: 'TLSv1.3', validTo: new Date(Date.now() + days * 86400000), authorized: true });

const FULL_POLICY = `<main><h1>개인정보 처리방침</h1>
<h2>1. 개인정보의 처리 목적</h2><p>회원 가입과 주문 처리를 위해 처리합니다.</p>
<h2>2. 처리하는 개인정보 항목</h2><p>이메일, 이름, 전화번호, 배송 주소</p>
<h2>3. 개인정보의 보유 및 이용 기간</h2><p>회원 탈퇴 시까지.</p>
<h2>4. 개인정보의 파기</h2><p>목적이 끝나면 파기합니다.</p>
<h2>5. 개인정보의 제3자 제공</h2><p>제공하지 않습니다.</p>
<h2>6. 처리 위탁</h2><p>호스팅: Vercel(미국, 국외 이전)</p>
<h2>7. 정보주체의 권리</h2><p>열람, 정정, 삭제, 처리정지를 요청할 수 있습니다.</p>
<h2>8. 개인정보 보호책임자</h2><p>privacy@example.com</p></main>`;

const NEXT_404 = '<!DOCTYPE html><html><head><title>404: This page could not be found.</title></head><body><h1>404</h1><h2>This page could not be found.</h2></body></html>';
const NO_SEC = {}; // 보안 헤더 없음

export const URL_CASES: UrlCase[] = [
  {
    name: 'U1. Vercel + Next.js 쇼핑 사이트',
    desc: 'Vercel이 HSTS를 붙여 주고, Next 기본 설정이라 CSP·XFO·nosniff·Referrer·Permissions 헤더는 없음. 처리방침 완비, 공개 상품 API, 보호된 /api/me, Next 기본 404.',
    target: 'https://shop-demo.vercel.app/',
    routes: {
      '/': () => html(`<html><body><script src="/_next/static/chunks/main-4f1a.js"></script><h1>데모 상점</h1><footer><a href="/privacy">개인정보 처리방침</a> · <a href="/terms">이용약관</a></footer></body></html>`,
        { server: 'Vercel', 'x-vercel-id': 'icn1::x7k2p-1700000000-abc', 'x-powered-by': 'Next.js', 'strict-transport-security': 'max-age=63072000; includeSubDomains; preload', 'cache-control': 'public, max-age=0, must-revalidate' }),
      '/_next/static/chunks/main-4f1a.js': () => text('(function(){console.log("shop")})()', 200, { 'content-type': 'application/javascript' }),
      '/privacy': () => html(FULL_POLICY, { server: 'Vercel' }),
      '/api/health': () => json({ status: 'ok' }, 200, { server: 'Vercel' }),
      '/api/products': () => json([{ id: 1, name: '머그컵', price: 12000 }, { id: 2, name: '에코백', price: 18000 }], 200, { server: 'Vercel' }),
      '/api/me': () => json({ error: 'Unauthorized' }, 401),
    },
    fallback: () => html(NEXT_404, { server: 'Vercel', 'x-vercel-id': 'icn1::x7k2p-1700000001-def', 'x-powered-by': 'Next.js' }, 404),
    tls: good(),
    truth: [
      { id: 'HDR-002', why: 'X-Frame-Options와 frame-ancestors 둘 다 없음' }, { id: 'HDR-003', why: 'X-Content-Type-Options 없음' },
      { id: 'HDR-004', why: 'CSP 없음' }, { id: 'HDR-005', why: 'Referrer-Policy 없음' }, { id: 'HDR-006', why: 'Permissions-Policy 없음' },
      { id: 'ERR-003', why: '404 화면이 Next 기본 오류 페이지 그대로' },
    ],
    maybe: [{ id: 'SEC-RATELIMIT-001', why: 'Rate Limit 헤더는 없지만 Vercel 방화벽에서 걸었을 수 있음 (헤더로는 알 수 없음)' }],
  },
  {
    name: 'U2. WordPress 블로그 (Apache, 오래된 PHP)',
    desc: '서버·PHP 버전이 헤더에 노출, 보안 헤더 없음, wp-login과 xmlrpc가 열려 있고 관리자가 남긴 wp-config.php.bak 백업이 내려받아짐. 댓글 폼과 처리방침은 있음.',
    target: 'https://blog.example.kr/',
    routes: {
      '/': () => html(`<html><head><link rel="stylesheet" href="/wp-content/themes/twenty/style.css"></head><body><h1>일상 블로그</h1><form id="commentform" method="post" action="/wp-comments-post.php"><input name="author"><input name="email" type="email"><textarea name="comment"></textarea></form><footer><a href="/privacy-policy">개인정보처리방침</a></footer></body></html>`,
        { server: 'Apache/2.4.41 (Ubuntu)', 'x-powered-by': 'PHP/7.4.3', 'set-cookie': 'wordpress_test_cookie=WP%20Cookie%20check; path=/' }),
      '/privacy-policy': () => html(FULL_POLICY, { server: 'Apache/2.4.41 (Ubuntu)' }),
      '/wp-login.php': () => html('<html><head><title>로그인 &lsaquo; 일상 블로그 — WordPress</title></head><body><form name="loginform"><input name="log"><input type="password" name="pwd"></form></body></html>'),
      '/xmlrpc.php': () => text('XML-RPC server accepts POST requests only.', 405),
      '/readme.html': () => html('<h1>WordPress</h1><p>Version 5.9 설치 안내</p>'),
      '/wp-json/wp/v2/users': () => json([{ id: 1, name: 'admin', slug: 'admin' }]),
      '/wp-config.php.bak': () => text("<?php\ndefine('DB_NAME', 'wp');\ndefine('DB_USER', 'wpuser');\ndefine('DB_PASSWORD', 'Qm7Xr2Lp9Vt4');\n"),
    },
    fallback: () => html('<html><head><title>페이지를 찾을 수 없습니다 - 일상 블로그</title></head><body><nav><a href="/">홈</a> <a href="/about">소개</a></nav><h1>페이지를 찾을 수 없습니다</h1><p>다른 글을 읽어 보세요.</p><footer>© 일상 블로그 · 개인정보처리방침</footer></body></html>',
      { server: 'Apache/2.4.41 (Ubuntu)', 'x-powered-by': 'PHP/7.4.3' }, 404),
    tls: good(),
    truth: [
      { id: 'HDR-001', why: 'HSTS 없음' }, { id: 'HDR-002', why: 'XFO 없음' }, { id: 'HDR-003', why: 'nosniff 없음' }, { id: 'HDR-004', why: 'CSP 없음' }, { id: 'HDR-005', why: 'Referrer-Policy 없음' }, { id: 'HDR-006', why: 'Permissions-Policy 없음' },
      { id: 'ERR-001', why: 'Server: Apache/2.4.41, X-Powered-By: PHP/7.4.3 버전 노출' },
      { id: 'ERR-REQUESTID-001', why: '요청 번호 헤더 없음' },
    ],
    maybe: [
      { id: 'SEC-RATELIMIT-001', why: '헤더로는 알 수 없음' },
      { id: 'EXP-API-001', why: '/wp-json/wp/v2/users가 사용자 이름을 공개 (WordPress 기본 동작이지만 사용자 열거에 쓰임)' },
    ],
    gaps: ['/wp-config.php.bak: 설정 백업(DB 비밀번호)이 내려받아짐 — 가장 심각하지만 맞는 이슈 ID가 없음 (민감 파일 목록에 wp-config 계열이 없음)', 'wp-login.php·xmlrpc.php 공개: WordPress 전용 규칙 없음'],
  },
  {
    name: 'U3. Express API (helmet 기본 설정)',
    desc: 'helmet 기본값(HSTS 180일, CSP 있음), 표준 RateLimit 헤더, 요청 번호 있음, X-Powered-By 제거. 공개 상품 API는 CORS *, 주문 API는 401. Express 기본 404 문구.',
    target: 'https://api.shopmate.dev/',
    routes: {
      '/': () => json({ name: 'shopmate-api', version: '1.2.0' }, 200, helmetHeaders()),
      '/api/products': () => json([{ id: 1, name: '머그컵' }], 200, { ...helmetHeaders(), 'access-control-allow-origin': '*' }),
      '/api/orders': () => json({ error: 'unauthorized' }, 401, helmetHeaders()),
      '/api-docs': () => html('<html><head><title>Swagger UI</title></head><body><div id="swagger-ui"></div><script src="./swagger-ui-bundle.js"></script></body></html>', helmetHeaders()),
    },
    fallback: () => html('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Error</title></head><body><pre>Cannot GET /nope</pre></body></html>', helmetHeaders(), 404),
    tls: good(),
    truth: [{ id: 'ERR-003', why: '404가 Express 기본 문구 "Cannot GET /..."' }],
    maybe: [
      { id: 'CRS-001', why: '공개 상품 API가 CORS *를 쓰는 것은 일부러 공개한 API일 수 있음' },
      { id: 'EXP-APIDOCS-001', why: '운영 서버의 Swagger 문서 공개는 낮은 위험이지만 공격 정보가 됨' },
      { id: 'LAW-PRIVACY-001', why: 'API 서버라 처리방침은 다른 주소(웹)에 있을 수 있음' },
    ],
    expectScoreAtLeast: 85,
  },
  {
    name: 'U4. GitHub Pages 포트폴리오',
    desc: '정적 HTML 한 장. GitHub이 HSTS를 붙이고 나머지 헤더는 바꿀 수 없음. 개인정보를 받지 않음.',
    target: 'https://dev-kim.github.io/',
    routes: {
      '/': () => html('<html><head><title>김개발 포트폴리오</title></head><body><h1>김개발</h1><p>프로젝트 소개와 이력서입니다. 연락은 이메일로 주세요.</p><a href="/resume.pdf">이력서</a></body></html>',
        { server: 'GitHub.com', 'strict-transport-security': 'max-age=31556952', 'x-github-request-id': 'A1B2:3C4D:5E6F:7A8B:6543210F', 'cache-control': 'max-age=600' }),
    },
    fallback: () => html('<!DOCTYPE html><html><head><title>Page not found · GitHub Pages</title></head><body><h1>404</h1><p>File not found</p><p>The site configured at this address does not contain the requested file.</p></body></html>', { server: 'GitHub.com', 'x-github-request-id': 'A1B2:3C4D:5E6F:7A8B:6543210F' }, 404),
    tls: good(),
    truth: [
      { id: 'HDR-002', why: 'XFO 없음 (GitHub Pages라 바꿀 수 없음)' }, { id: 'HDR-003', why: 'nosniff 없음 (바꿀 수 없음)' }, { id: 'HDR-004', why: 'CSP 없음 (<meta>로는 가능하지만 헤더는 바꿀 수 없음)' },
      { id: 'HDR-005', why: 'Referrer-Policy 없음' }, { id: 'HDR-006', why: 'Permissions-Policy 없음' },
    ],
    expectScoreAtLeast: 95,
  },
  {
    name: 'U5. Netlify SPA 포트폴리오 (모든 주소가 index.html)',
    desc: '_headers로 보안 헤더를 모두 설정했고, 어떤 주소로 가도 200과 같은 index.html을 줌(SPA). 개인정보를 받지 않음.',
    target: 'https://portfolio-lee.netlify.app/',
    routes: {},
    fallback: () => html('<!doctype html><html><head><title>이서연 포트폴리오</title></head><body><div id="root"></div><script type="module" src="/assets/index-9f2c.js"></script></body></html>', netlifyHeaders()),
    tls: good(),
    truth: [],
    maybe: [{ id: 'LAW-PRIVACY-001', why: '자바스크립트로 그리는 화면이라 처리방침 링크 유무를 알 수 없음 ("의심"으로 낼 수는 있음)' }],
    expectScoreAtLeast: 100,
  },
  {
    name: 'U6. Firebase Hosting 가입형 서비스',
    desc: '서버가 만든 HTML에 가입 폼(이메일·전화·생년월일)과 미리 체크된 통합 동의, 처음부터 들어 있는 GA·Meta 픽셀. 처리방침 링크가 없음. 보안 헤더는 기본값(HSTS만).',
    target: 'https://fitlog.web.app/',
    routes: {
      '/': () => html(`<html><head><script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123"></script><script>!function(f,b,e,v){/* connect.facebook.net/en_US/fbevents.js */}()</script></head><body><h1>핏로그 가입</h1>
<form method="post" action="/signup"><input name="email" type="email"><input name="phone" type="tel"><input name="birth" type="date">
<label><input type="checkbox" name="agree" checked> [필수] 이용약관 및 개인정보 수집·이용, 마케팅 정보 수신에 동의합니다</label><button>가입</button></form></body></html>`,
        { 'strict-transport-security': 'max-age=31556952', 'x-cache': 'HIT', 'x-served-by': 'cache-icn1' }),
    },
    fallback: () => html('<html><head><title>Page Not Found</title></head><body><h1>Page Not Found</h1><nav><a href="/">홈으로</a></nav></body></html>', { 'strict-transport-security': 'max-age=31556952' }, 404),
    tls: good(),
    truth: [
      { id: 'HDR-002', why: 'XFO 없음' }, { id: 'HDR-003', why: 'nosniff 없음' }, { id: 'HDR-004', why: 'CSP 없음' }, { id: 'HDR-005', why: 'Referrer-Policy 없음' }, { id: 'HDR-006', why: 'Permissions-Policy 없음' },
      { id: 'ERR-REQUESTID-001', why: '요청 번호 헤더 없음' },
      { id: 'LAW-PRIVACY-001', why: '이메일·전화·생년월일을 받는데 처리방침 링크가 없음' },
      { id: 'LAW-CONSENT-001', why: '동의 체크박스가 미리 체크됨' },
      { id: 'LAW-CONSENT-002', why: '필수(약관·개인정보)와 선택(마케팅) 동의가 한 칸에 묶임' },
      { id: 'LAW-TRACK-001', why: 'GA와 Meta 픽셀이 동의 화면 없이 처음부터 로드됨' },
    ],
    maybe: [{ id: 'SEC-RATELIMIT-001', why: '헤더로는 알 수 없음' }],
  },
  {
    name: 'U7. 로그인으로 보호된 관리 대시보드',
    desc: 'nginx(버전 숨김) 뒤의 앱. 보안 헤더 완비, 쿠키에 HttpOnly·Secure·SameSite, /admin은 로그인으로 리다이렉트, /dashboard는 로그인 폼, API는 401·403.',
    target: 'https://admin.shopmate.kr/',
    routes: {
      '/': () => html('<html><body><a href="/login">로그인</a></body></html>', { ...strongHeaders(), 'set-cookie': 'session=abc123; Path=/; HttpOnly; Secure; SameSite=Lax' }),
      '/admin': () => new Response('', { status: 302, headers: { location: '/login' } }),
      '/dashboard': () => html('<html><body><h1>관리자 대시보드 로그인</h1><form><input name="id"><input type="password" name="pw"></form></body></html>', strongHeaders()),
      '/login': () => html('<html><body><form><input name="id"><input type="password" name="pw"></form></body></html>', strongHeaders()),
      '/api/users': () => json({ error: 'Unauthorized' }, 401),
      '/api/admin/stats': () => json({ error: 'Forbidden' }, 403),
      '/.env': () => text('Forbidden', 403),
    },
    fallback: () => html('<html><head><title>404 Not Found</title></head><body><h1>찾을 수 없는 페이지</h1><nav><a href="/">홈</a></nav><p>주소를 확인해 주세요. 도움이 필요하면 문의해 주세요.</p></body></html>', strongHeaders(), 404),
    tls: good(),
    truth: [],
    maybe: [{ id: 'SEC-RATELIMIT-001', why: '로그인 횟수 제한은 헤더로 알 수 없음' }],
    expectScoreAtLeast: 95,
  },
  {
    name: 'U8. PHP 레거시 쇼핑몰',
    desc: '오래된 Apache·PHP, 보안 헤더 없음, http로 접속해도 그대로 열림, 인증서 만료, PHPSESSID 쿠키에 속성 없음, phpMyAdmin과 DB 덤프(db.sql)와 phpinfo가 공개.',
    target: 'https://old-mall.co.kr/',
    httpServes: true,
    routes: {
      '/': () => html('<html><body><h1>올드몰</h1><a href="/privacy.php">개인정보취급방침</a></body></html>', { server: 'Apache/2.2.15 (CentOS)', 'x-powered-by': 'PHP/5.3.3', 'set-cookie': 'PHPSESSID=8f2b1c; path=/' }),
      '/privacy.php': () => html(FULL_POLICY),
      '/phpmyadmin': () => new Response('', { status: 301, headers: { location: '/phpmyadmin/' } }),
      '/phpmyadmin/': () => html('<html><head><title>phpMyAdmin</title></head><body><form action="index.php"><input name="pma_username"><input type="password" name="pma_password"></form><p>phpMyAdmin 4.0.10</p></body></html>'),
      '/db.sql': () => text('-- MySQL dump 10.13\nCREATE TABLE `members` (`id` int, `email` varchar(100));\nINSERT INTO `members` VALUES (1,\'a@b.c\');\n'),
      '/phpinfo.php': () => html('<html><head><title>phpinfo()</title></head><body><table><tr><td>PHP Version 5.3.3</td></tr><tr><td>System</td><td>Linux old-mall 2.6.32</td></tr></table></body></html>'),
      '/admin/': () => new Response('Authorization Required', { status: 401, headers: { 'www-authenticate': 'Basic realm="admin"' } }),
    },
    fallback: () => html('<html><head><title>404 Not Found</title></head><body><h1>Not Found</h1><p>The requested URL was not found on this server.</p><hr><address>Apache/2.2.15 (CentOS) Server at old-mall.co.kr Port 443</address></body></html>', { server: 'Apache/2.2.15 (CentOS)', 'x-powered-by': 'PHP/5.3.3' }, 404),
    tls: { protocol: 'TLSv1.2', validTo: new Date(Date.now() - 20 * 86400000), authorized: false, authError: 'CERT_HAS_EXPIRED' },
    truth: [
      { id: 'HDR-001', why: 'HSTS 없음' }, { id: 'HDR-002', why: 'XFO 없음' }, { id: 'HDR-003', why: 'nosniff 없음' }, { id: 'HDR-004', why: 'CSP 없음' }, { id: 'HDR-005', why: 'Referrer-Policy 없음' }, { id: 'HDR-006', why: 'Permissions-Policy 없음' },
      { id: 'ERR-001', why: 'Apache/2.2.15, PHP/5.3.3 버전 노출' }, { id: 'ERR-003', why: '404가 Apache 기본 문구' }, { id: 'ERR-REQUESTID-001', why: '요청 번호 없음' },
      { id: 'EXP-SQL-001', why: '/db.sql로 DB 덤프를 내려받을 수 있음' },
      { id: 'CKI-001', why: 'PHPSESSID에 HttpOnly 없음' }, { id: 'CKI-002', why: 'PHPSESSID에 Secure 없음' }, { id: 'CKI-003', why: 'PHPSESSID에 SameSite 없음' },
      { id: 'SSL-001', why: '인증서가 20일 전에 만료됨' }, { id: 'SSL-003', why: 'http로 접속해도 https로 보내지 않음' },
    ],
    maybe: [{ id: 'SEC-RATELIMIT-001', why: '헤더로는 알 수 없음' }],
    gaps: ['/phpmyadmin/ 공개 (정답표를 잘못 만들었음: 문서 범위에서 phpMyAdmin·adminer는 일부러 제외한 항목이라 스캐너가 안 잡는 것이 맞음): 범위 밖. /phpinfo.php 공개: PHP 설정 전체가 노출되지만 맞는 이슈 ID가 없음 (phpinfo는 의도적으로 제외한 목록)'],
  },
  {
    name: 'U9. 운영 주소에 Next.js 개발 서버가 떠 있음',
    desc: '스테이징 주소에서 `next dev`를 그대로 실행 중. 개발용 청크와 소스맵이 그대로 내려옴. 보안 헤더는 기본값.',
    target: 'https://staging.myapp.dev/',
    routes: {
      '/': () => html('<html><head><script src="/_next/static/chunks/react-refresh.js"></script><script src="/_next/static/chunks/main-app.js"></script><script src="/_next/static/development/_buildManifest.js"></script></head><body><div id="__next">스테이징</div></body></html>', { 'x-powered-by': 'Next.js', 'cache-control': 'no-store, must-revalidate' }),
      '/_next/static/chunks/react-refresh.js': () => text('// react-refresh runtime\nself.$RefreshReg$ = () => {};\n', 200, { 'content-type': 'application/javascript' }),
      '/_next/static/chunks/main-app.js': () => text('console.log("app");\n//# sourceMappingURL=main-app.js.map\n', 200, { 'content-type': 'application/javascript' }),
      '/_next/static/chunks/main-app.js.map': () => json({ version: 3, sources: ['webpack://_N_E/./app/page.tsx'], mappings: 'AAAA' }),
      '/_next/static/development/_buildManifest.js': () => text('self.__BUILD_MANIFEST = {};\n', 200, { 'content-type': 'application/javascript' }),
    },
    fallback: () => html(NEXT_404, { 'x-powered-by': 'Next.js' }, 404),
    tls: good(),
    truth: [
      { id: 'ERR-NEXTDEV-001', why: '개발 모드(react-refresh, development 청크)로 운영 중' },
      { id: 'EXP-SOURCEMAP-001', why: '소스맵이 공개되어 원본 코드가 노출' },
      { id: 'HDR-001', why: 'HSTS 없음' }, { id: 'HDR-002', why: 'XFO 없음' }, { id: 'HDR-003', why: 'nosniff 없음' }, { id: 'HDR-004', why: 'CSP 없음' }, { id: 'HDR-005', why: 'Referrer-Policy 없음' }, { id: 'HDR-006', why: 'Permissions-Policy 없음' },
      { id: 'ERR-003', why: 'Next 기본 404' }, { id: 'ERR-REQUESTID-001', why: '요청 번호 없음' },
    ],
    maybe: [{ id: 'SEC-RATELIMIT-001', why: '헤더로는 알 수 없음' }],
  },
  {
    name: 'U10. FastAPI 결제 도구 (문서 공개, CORS 설정 실수)',
    desc: 'FastAPI 기본 /docs·/openapi.json이 운영에 열려 있고, CORSMiddleware(allow_origins=["*"], allow_credentials=True) 때문에 아무 Origin이나 되돌려 주며 쿠키까지 허용.',
    target: 'https://api.paytool.io/',
    routes: {
      '/': () => json({ service: 'paytool', docs: '/docs' }, 200, { server: 'uvicorn' }),
      '/docs': () => html('<!DOCTYPE html><html><head><title>FastAPI - Swagger UI</title></head><body><div id="swagger-ui"></div><script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script></body></html>', { server: 'uvicorn' }),
      '/openapi.json': () => json({ openapi: '3.1.0', info: { title: 'paytool', version: '0.1.0' }, paths: { '/api/v1/me': {} } }, 200, { server: 'uvicorn' }),
      '/api/v1/me': (init) => json({ id: 7, name: '박결제', email: 'pay@example.com' }, 200, origin(init) ? { server: 'uvicorn', 'access-control-allow-origin': origin(init)!, 'access-control-allow-credentials': 'true', vary: 'Origin' } : { server: 'uvicorn' }),
      '/api/users': () => json({ detail: 'Not authenticated' }, 401, { server: 'uvicorn' }),
    },
    fallback: () => json({ detail: 'Not Found' }, 404, { server: 'uvicorn' }),
    tls: good(),
    truth: [
      { id: 'CRS-003', why: '아무 Origin이나 허용하고 쿠키(Allow-Credentials)까지 허용 — 로그인 사용자의 개인 정보를 다른 사이트가 읽을 수 있음' },
      { id: 'EXP-APIDOCS-001', why: '/docs와 /openapi.json이 운영에 공개' },
      { id: 'HDR-001', why: 'HSTS 없음' }, { id: 'HDR-002', why: 'XFO 없음' }, { id: 'HDR-003', why: 'nosniff 없음' }, { id: 'HDR-004', why: 'CSP 없음' }, { id: 'HDR-005', why: 'Referrer-Policy 없음' }, { id: 'HDR-006', why: 'Permissions-Policy 없음' },
      { id: 'ERR-REQUESTID-001', why: '요청 번호 없음' },
    ],
    maybe: [{ id: 'SEC-RATELIMIT-001', why: '헤더로는 알 수 없음' }, { id: 'EXP-API-001', why: '/api/v1/me는 로그인 없이는 안 열리지만 CORS 실수와 겹침' }, { id: 'LAW-PRIVACY-001', why: 'API 서버라 처리방침은 다른 주소에 있을 수 있음' }],
  },
];

function helmetHeaders(): Record<string, string> {
  return {
    'content-security-policy': "default-src 'self';base-uri 'self';font-src 'self' https: data:;frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests",
    'strict-transport-security': 'max-age=15552000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'SAMEORIGIN',
    'permissions-policy': 'camera=(), microphone=()',
    'ratelimit-limit': '100', 'ratelimit-remaining': '99', 'x-request-id': 'b1c2d3',
  };
}
function netlifyHeaders(): Record<string, string> {
  return {
    server: 'Netlify', 'x-nf-request-id': '01H8X', 'strict-transport-security': 'max-age=31536000',
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'",
    'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=()',
  };
}
function strongHeaders(): Record<string, string> {
  return {
    server: 'nginx', 'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
    'content-security-policy': "default-src 'self'; frame-ancestors 'none'", 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin', 'permissions-policy': 'camera=()', 'x-request-id': 'c4d5e6',
  };
}
