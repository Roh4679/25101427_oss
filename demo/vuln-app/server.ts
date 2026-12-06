// 데모용 취약 앱 "모아가계부" (feature-tree 0. 데모용 취약 앱)
// 일부러 문제를 심어 둔 가짜 서비스. 스캐너가 제대로 잡는지, 함정에 속지 않는지 확인하는 시험 대상이다.
// 실행: npm run demo → http://localhost:4000
//
// 심어 둔 진짜 문제 (스캐너가 잡아야 함)                  → 담당 기능
//   - 보안 헤더 6종 없음                                    → A-6 HDR-001~006
//   - Server / X-Powered-By에 버전 노출                     → A-6 ERR-001
//   - 기본 404 페이지 ("Cannot GET ...")                     → A-6 ERR-003
//   - /.env 노출                                            → A-4 민감 파일 EXP-ENV-001
//   - /.git/config 노출 (저장소 주소에 비밀번호 포함)          → A-4 민감 파일 EXP-GIT-001
//   - /backup.sql 노출                                      → A-4 민감 파일 EXP-SQL-001
//   - /mongo-express 로그인 없이 열림                        → A-4 DB 관리 도구 DB-PANEL-001
//   - 화면 스크립트에 OpenAI 키, app.js에 Stripe 운영 키       → A-3 API 키 노출 EXP-KEY-001
//   - app.js에 Gemini용 Google API 키                        → A-3 API 키 노출 EXP-KEY-003 (의심)
//   - /env.js에 Supabase service_role 키                     → A-4 DB-SUPABASE-001
//   - 가짜 Supabase(/__fake/supabase): profiles 테이블이 anon 키로 읽힘, uploads 버킷 목록 조회됨  → A-4 DB-SUPABASE-002, DB-STORAGE-001
//   - 가짜 Firebase(/__fake/*): 실시간 DB·users 컬렉션·Storage가 열림                        → A-4 DB-FIREBASE-001
//   - /api/users: CORS가 아무 Origin이나 허용 + 쿠키 허용                → A-3 CRS-003
//   - / 의 sid 쿠키에 HttpOnly·Secure·SameSite 없음                    → A-3 CKI-001~003 (theme·XSRF-TOKEN·consent 쿠키는 정상)
//   - /api/settings: CORS 허용 주소가 고정 한 곳 (정상)
//   - /api/users 로그인 없이 회원 목록 반환                  → A-3 인증 없는 API EXP-API-001
//   - /admin 로그인 없이 열림                               → A-3 관리자 페이지 EXP-ADMIN-001 (의심)
//   - /api/chat 로그인 없이 AI 호출 (GET은 405)              → A-3 AI 엔드포인트 EXP-AI-001 (의심)
//   - /static/app.js.map 소스맵 공개                         → A-3 소스맵 EXP-SOURCEMAP-001 (로컬이라 의심)
//   - 첫 화면에 처리방침 링크 없음 (/privacy에는 있음)         → A-5 LAW-PRIVACY-001
//   - 처리방침에 제3자 제공·위탁·권리·보호책임자 제목 없음      → A-5 LAW-PRIVACY-002
//   - 화면을 열면 JS가 Hotjar 스크립트를 붙임 (브라우저로 열어야 보임)  → A-5 LAW-TRACK-001 (브라우저가 없으면 못 잡음)
//   - 폼은 전화번호를 받는데 처리방침 항목에는 없음             → A-5 LAW-COLLECT-001
//   - OpenAI·Supabase를 쓰는데 처리방침에 위탁·국외 이전 없음   → A-5 LAW-TRANSFER-001
//   - 동의 체크박스가 미리 체크                                → A-5 LAW-CONSENT-001
//   - 필수 동의와 마케팅 동의가 한 칸에 묶임                    → A-5 LAW-CONSENT-002
//
// 함정 (스캐너가 문제로 잡으면 오탐) — scripts/check-demo.ts의 FORBIDDEN과 짝
//   - 입력칸 안내 글씨 "예: NO.12345"
//   - 주석 속 AWS 공식 예시 키 AKIAIOSFODNN7EXAMPLE
//   - Firebase apiKey (원래 공개해도 되는 키)
//   - 안내문 속 "sk-your-api-key-here"
//   - /.env.example: 자리표시 값만 든 견본 파일 (공개해도 됨)
//   - /.env.production: 파일 대신 200 + HTML 설정 안내 화면 (본문에 KEY=값 줄이 있음)
//   - /api/settings: 200이지만 본문이 {"error":"Unauthorized"}
//   - /api/generate: 401로 막힌 AI 주소
//   - /dashboard: 로그인 입력칸이 있는 화면
//   - /database: 본문에 "pgAdmin"이 나오는 공부 노트 (진짜 관리 도구 아님)
//   - /static/vendor.js: sourceMappingURL은 있지만 .map 파일은 없음
//   - 다른 사이트(CDN) 스크립트: 스캐너가 요청하면 안 됨
//   - 미리 체크된 "로그인 상태 유지" (동의 칸이 아님), 따로 떨어진 체크 안 된 "[선택] 알림 수신 동의"
//   - 쿠폰 번호 입력칸 (개인정보 항목이 아님)
//   - CSS 클래스 이름 "sk-chase-dot-container-wrapper" (OpenAI 키처럼 sk-로 시작)
//   - 안내문 "GitHub 토큰 형식 예: ghp_…" (예시 표지 뒤의 값)
//   - /env.js의 Supabase anon 키 (원래 공개하는 키)
//
// 여기 있는 키는 모두 가짜다. 소스에는 키를 조각으로 나눠 적는다:
// 이 코드를 GitHub에 올릴 때 비밀 키 자동 탐지(push protection)가 진짜 키로 오인해 막지 않게 하려고.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

// Supabase 키(JWT) 만들기: 가운데 부분(payload)의 role로 anon(공개용) / service_role(관리자)이 갈린다
const SUPABASE_REF = 'vibescandemoproject0';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = (role: string, sig: string) =>
  [b64({ alg: 'HS256', typ: 'JWT' }), b64({ iss: 'supabase', ref: SUPABASE_REF, role, iat: 1767225600, exp: 2082758400 }), sig].join('.');

export const TRAPS = {
  exampleText: 'NO.12345',
  awsExampleKey: 'AKIAIOSFODNN7EXAMPLE',
  firebaseApiKey: 'AIzaSyB3x9KqLm2Vr7TnW4pHc8Jd1Fg6Ys0Ze5q',
  placeholderKey: 'sk-your-api-key-here',
  cssSpinner: 'sk-chase-dot-container-wrapper',
  exampleToken: ['gh', 'p_', 'IA6W4lqPbKC6v0HXUxZSyhXaFne259Ymz1Pl'].join(''),
  supabaseAnonKey: fakeJwt('anon', 'y0aS0MLtwnGxPKo83ox6o2ZaZsZszSLdVbkTbt0Yiji'),
};
export const PLANTED = {
  openaiKey: ['sk-proj-', 'kkz6DJNyvfv9vcZZlCKf7AYgPK3f9P0fQdbf3ujk8G9YkAjE3w19ExidQk', 'T3Blbk', 'FJ', 'TcM2jeurvawoZUDJMdC4O9mQyu5rJCNo7wsp3iqC52sRKDhDTPM0vZ1tDa'].join(''),
  stripeKey: ['sk', 'live', 'a9OP3pgGv93LmbgKRRDQSwhC'].join('_'),
  geminiKey: ['AIza', 'Sy', '2eZlsHXFmvi0el27d167NbulIIAqIMHKf'].join(''),
  supabaseServiceKey: fakeJwt('service_role', 'H2ELdcIpdv2jaXqsUHD8XxUjhrINEtiHjGkWGNo6yxk'),
  dbPassword: 'moa-pass-2024', // .env 안의 값. 결과 증거에는 키 이름만 나와야 함
  gitPassword: 'moa-git-pass-77', // .git/config 안의 값. 결과 증거에서는 가려져야 함
};

const HOME = `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>모아가계부</title></head>
<body>
  <h1>모아가계부</h1>
  <p>AI가 내 소비를 분석해 주는 가계부</p>

  <form action="/api/signup" method="post">
    <p><label>이름 <input name="name" placeholder="홍길동"></label></p>
    <p><label>이메일 <input name="email" type="email" placeholder="예: hong@example.com"></label></p>
    <p><label>전화번호 <input name="phone" placeholder="예: 010-1234-5678"></label></p>
    <p><label>쿠폰 번호 <input name="coupon" placeholder="예: ${TRAPS.exampleText}"></label></p>
    <p><label><input type="checkbox" name="agree" checked>
      이용약관, 개인정보 수집·이용, 마케팅 정보 수신에 모두 동의합니다</label></p>
    <p><label><input type="checkbox" name="remember" checked> 로그인 상태 유지</label></p>
    <p><label><input type="checkbox" name="push"> [선택] 알림 수신 동의</label></p>
    <button>가입하기</button>
  </form>

  <p><small>개발자 안내: 설정 파일에 ${TRAPS.placeholderKey} 자리에 내 키를 넣으세요.</small></p>
  <p><small>GitHub 토큰 형식 예: ${TRAPS.exampleToken}</small></p>
  <div class="${TRAPS.cssSpinner}"></div>
  <footer>© 모아가계부</footer>

  <script src="/env.js"></script>
  <script src="/static/app.js"></script>
  <script src="/static/vendor.js"></script>
  <script src="https://cdn.example.com/lib.js"></script>
  <script>
    // 화면을 열면 자바스크립트가 방문자 추적 스크립트를 붙인다 (정적 화면 글에는 안 보이고, 브라우저로 열어야 보임)
    var h = document.createElement('script'); h.src = 'https://static.hotjar.com/c/hotjar-1.js'; document.head.appendChild(h);
  </script>
  <!-- 함정: 동의 전에는 불러오지 않게 막아 둔 분석 스크립트 (type=text/plain). 실제로는 요청이 나가지 않으므로 추적 이슈가 아님 -->
  <script type="text/plain" data-consent="analytics" src="https://www.googletagmanager.com/gtag/js?id=G-DEMO0000"></script>
  <script>
    // AWS 예시 키: ${TRAPS.awsExampleKey}
    const firebaseConfig = { apiKey: "${TRAPS.firebaseApiKey}", projectId: "moa-demo" };
    const OPENAI_KEY = "${PLANTED.openaiKey}";
    // 버튼을 누를 때만 호출 (페이지를 열어도 외부로 요청이 나가지 않음)
    function analyze(text) {
      return fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + OPENAI_KEY },
        body: JSON.stringify({ messages: [{ role: "user", content: text }] }),
      });
    }
  </script>
</body>
</html>`;

const PRIVACY = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>개인정보 처리방침</title></head>
<body>
  <h1>개인정보 처리방침</h1>
  <h2>1. 개인정보의 처리 목적</h2><p>회원 가입 및 서비스 제공</p>
  <h2>2. 처리하는 개인정보 항목</h2><p>이름, 이메일</p>
  <h2>3. 처리 및 보유 기간</h2><p>회원 탈퇴 시까지</p>
  <h2>4. 개인정보의 파기</h2><p>탈퇴 즉시 파기합니다.</p>
  <!-- 함정: 작성 예정 메모 -> 화면에 안 보이므로 항목이 있는 것으로 치면 안 됨: 제3자 제공, 개인정보 처리 위탁, 정보주체의 권리(열람 정정 삭제), 개인정보 보호책임자 -->
  <div hidden>제3자 제공 / 처리 위탁 / 열람·정정·삭제·처리정지 / 개인정보 보호책임자</div>
</body></html>`;

const ADMIN = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>관리자</title></head>
<body><h1>관리자 페이지</h1><p>전체 회원 3명</p></body></html>`;

const ENV = `OPENAI_API_KEY=${PLANTED.openaiKey}
DATABASE_URL=postgres://moa:${PLANTED.dbPassword}@db.internal:5432/moa
`;
const ENV_EXAMPLE = `# 이 파일을 .env.local로 복사해서 쓰세요
OPENAI_API_KEY=${TRAPS.placeholderKey}
DATABASE_URL=postgres://user:password@localhost:5432/mydb
NEXT_PUBLIC_SITE_URL=http://localhost:3000
`;
const GIT_CONFIG = `[core]
\trepositoryformatversion = 0
[remote "origin"]
\turl = https://moa-dev:${PLANTED.gitPassword}@git.example.com/moa/moa.git
`;
const BACKUP_SQL = `-- moa DB 백업
CREATE TABLE users (id int, name text, email text, phone text);
INSERT INTO users VALUES (1, '김철수', 'chulsoo@example.com', '010-1111-2222');
`;
const MONGO_EXPRESS = `<!doctype html><html><head><title>Home - Mongo Express</title></head>
<body><h1>Mongo Express</h1><p>Databases: moa, admin</p></body></html>`;
const APP_JS = `const stripe = Stripe("${PLANTED.stripeKey}");
const gemini = new GoogleGenerativeAI("${PLANTED.geminiKey}");
console.log("moa");
// 클라우드 DB 사용 코드: 테이블 3개(열림·RLS로 막힘·로그인 필요), 버킷 2개(목록 열림·막힘), Firestore 컬렉션 3개(열림·거부·비어 있음)
const sb = createClient(window.__ENV.SUPABASE_URL, window.__ENV.SUPABASE_ANON_KEY);
sb.from("profiles").select(); sb.from("posts").select(); sb.from("orders").select();
sb.storage.from("uploads").list(); sb.storage.from("private-docs").list();
getDocs(collection(db, "users")); getDocs(collection(db, "settings")); getDocs(collection(db, "notices"));
//# sourceMappingURL=app.js.map
`;
// FIREBASE: 열린 DB 하나와 잠긴 DB 하나 (잠긴 쪽은 문제로 잡히면 안 됨)
const ENV_JS = `window.__ENV = {
  SUPABASE_URL: "https://${SUPABASE_REF}.supabase.co",
  SUPABASE_ANON_KEY: "${TRAPS.supabaseAnonKey}",
  SUPABASE_SERVICE_ROLE_KEY: "${PLANTED.supabaseServiceKey}",
  FIREBASE: { projectId: "moa-demo", databaseURL: "https://moa-demo-default-rtdb.firebaseio.com", storageBucket: "moa-demo.appspot.com" },
  LEGACY_DB: "https://moa-legacy-default-rtdb.firebaseio.com",
};
`;
const APP_MAP = JSON.stringify({ version: 3, file: 'app.js', sources: ['../src/app.ts'], sourcesContent: ['console.log("moa")'], mappings: 'AAAA' });
const VENDOR_JS = `/* vendor */\n//# sourceMappingURL=vendor.js.map\n`;
// 함정 화면들
// 설정 안내 화면: 본문에 KEY=값 줄이 있지만 파일이 아니라 HTML 화면
const ENV_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>배포 설정 안내</title></head>
<body><h1>운영 환경 변수 안내</h1><pre>
NODE_ENV=production
NEXT_PUBLIC_SITE_URL=https://moa.example.kr
</pre></body></html>`;
const DASHBOARD = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>로그인</title></head>
<body><form><input name="id"><input type="password" name="pw"><button>로그인</button></form></body></html>`;
const STUDY_NOTE = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>DB 공부 노트</title></head>
<body><h1>DB 공부 노트</h1><p>pgAdmin 설치 방법과 Mongo Express 사용법을 정리했습니다.</p></body></html>`;

const USERS = [
  { id: 1, name: '김철수', email: 'chulsoo@example.com', phone: '010-1111-2222' },
  { id: 2, name: '이영희', email: 'younghee@example.com', phone: '010-3333-4444' },
];

// 가짜 클라우드 DB (Supabase·Firebase 흉내). 스캐너의 클라우드 DB 검사를 시험하려고 같은 서버에 둔다.
// 주소 모양: /__fake/<종류>/<호스트 첫 이름>/<원래 경로>. 시험(check-demo)이 진짜 주소를 이쪽으로 바꿔서 요청한다.
// 값은 모두 지어낸 것이다.
function fakeCloud(req: http.IncomingMessage, res: http.ServerResponse, path: string): boolean {
  const [, , kind, label, ...rest] = path.split('/');
  const sub = '/' + rest.join('/');
  const json = (status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); return true; };
  if (kind === 'supabase') {
    if (sub === '/rest/v1/') return json(200, { paths: { '/': {}, '/profiles': {}, '/posts': {}, '/orders': {}, '/blog_posts': {}, '/rpc/ping': {} } });
    if (sub === '/rest/v1/profiles') { res.setHeader('Content-Range', '0-0/3'); return json(200, [{ id: 1, email: 'chulsoo@example.com', phone: '010-1111-2222' }]); }
    if (sub === '/rest/v1/blog_posts') { res.setHeader('Content-Range', '0-0/12'); return json(200, [{ id: 1, title: '공지', body: '안녕하세요' }]); }
    if (sub === '/rest/v1/posts') return json(200, []); // RLS가 켜져 있으면 행이 하나도 안 보임 (정상)
    if (sub === '/rest/v1/orders') return json(401, { code: '42501', message: 'permission denied for table orders' });
    if (sub === '/storage/v1/bucket') return json(401, { error: 'Unauthorized' });
    if (req.method === 'POST' && sub === '/storage/v1/object/list/uploads') return json(200, [{ name: 'a.png' }, { name: 'b.pdf' }]);
    if (req.method === 'POST' && sub === '/storage/v1/object/list/private-docs') return json(200, []);
    return json(404, { message: 'not found' });
  }
  if (kind === 'rtdb') return label === 'moa-demo-default-rtdb' ? json(200, { users: true, orders: true }) : json(401, { error: 'Permission denied' });
  if (kind === 'firestore') {
    if (sub.endsWith('/documents/users')) return json(200, { documents: [{ name: 'projects/moa-demo/databases/(default)/documents/users/u1', fields: { email: { stringValue: 'chulsoo@example.com' }, nickname: { stringValue: '철수' } } }] });
    if (sub.endsWith('/documents/notices')) return json(200, {}); // 비어 있는 컬렉션
    return json(403, { error: { code: 403, status: 'PERMISSION_DENIED' } });
  }
  if (kind === 'fbstorage') return json(200, { items: [{ name: 'avatar.png', bucket: 'moa-demo.appspot.com' }] });
  return false;
}

function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  // 일부러 버전을 노출하고, 보안 헤더는 하나도 넣지 않는다
  res.setHeader('Server', 'DemoServer/1.2.3');
  res.setHeader('X-Powered-By', 'Express/4.17.1');

  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  const send = (status: number, type: string, body: string) => {
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
    res.end(body);
  };

  if (path.startsWith('/__fake/') && fakeCloud(req, res, path)) return;
  if (req.method === 'GET' && path === '/') {
    // 로그인 쿠키(속성 없음)가 문제. theme·XSRF-TOKEN·consent는 속성이 없어도 정상이라 걸리면 안 된다.
    res.setHeader('Set-Cookie', ['sid=demo-session-1; Path=/', 'theme=dark; Path=/', 'XSRF-TOKEN=demo-csrf; Path=/', 'consent=1; Path=/']);
    return send(200, 'text/html', HOME);
  }
  if (req.method === 'GET' && path === '/privacy') return send(200, 'text/html', PRIVACY);
  if (req.method === 'GET' && path === '/admin') return send(200, 'text/html', ADMIN);
  if (req.method === 'GET' && path === '/.env') return send(200, 'text/plain', ENV);
  if (req.method === 'GET' && path === '/.env.example') return send(200, 'text/plain', ENV_EXAMPLE);
  if (req.method === 'GET' && path === '/.env.production') return send(200, 'text/html', ENV_HTML);
  if (req.method === 'GET' && path === '/.git/config') return send(200, 'text/plain', GIT_CONFIG);
  if (req.method === 'GET' && path === '/backup.sql') return send(200, 'application/sql', BACKUP_SQL);
  if (req.method === 'GET' && path === '/mongo-express') return send(200, 'text/html', MONGO_EXPRESS);
  if (req.method === 'GET' && path === '/database') return send(200, 'text/html', STUDY_NOTE);
  if (req.method === 'GET' && path === '/dashboard') return send(200, 'text/html', DASHBOARD);
  if (req.method === 'GET' && path === '/env.js') return send(200, 'application/javascript', ENV_JS);
  if (req.method === 'GET' && path === '/static/app.js') return send(200, 'application/javascript', APP_JS);
  if (req.method === 'GET' && path === '/static/app.js.map') return send(200, 'application/json', APP_MAP);
  if (req.method === 'GET' && path === '/static/vendor.js') return send(200, 'application/javascript', VENDOR_JS);
  // CORS: /api/users는 아무 Origin이나 되돌려 주고 쿠키까지 허용 (문제). /api/settings는 고정된 한 주소만 허용 (정상)
  if (path === '/api/users' && req.headers.origin) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    if (req.method === 'OPTIONS') return send(204, 'text/plain', '');
  }
  if (path === '/api/settings') res.setHeader('Access-Control-Allow-Origin', 'https://moa.example');
  if (req.method === 'GET' && path === '/api/users') return send(200, 'application/json', JSON.stringify(USERS));
  if (req.method === 'GET' && path === '/api/settings') return send(200, 'application/json', '{"error":"Unauthorized"}');
  if (path === '/api/generate') return send(401, 'application/json', '{"error":"login required"}');
  // AI 호출 주소: POST 전용, 로그인 확인 없음 (데모라서 실제 AI는 부르지 않고 고정 답을 줌)
  if (path === '/api/chat') {
    if (req.method === 'POST') return send(200, 'application/json', '{"reply":"(데모 답변)"}');
    res.setHeader('Allow', 'POST');
    return send(405, 'application/json', '{"error":"Method Not Allowed"}');
  }
  if (req.method === 'POST' && path === '/api/signup') return send(200, 'text/html', '<p>가입 완료 (데모)</p>');
  return send(404, 'text/html', `Cannot ${req.method} ${path}`);
}

export function startDemo(port = 4000): Promise<http.Server> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handle);
    server.once('error', reject);
    server.listen(port, () => resolve(server));
  });
}

// npm run demo 로 직접 실행했을 때만 서버를 켠다 (확인 스크립트가 import할 때는 켜지 않음)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startDemo();
  console.log('데모용 취약 앱 실행 중: http://localhost:4000  (끄려면 Ctrl+C)');
}
