// 코드 스캔(B)용 데모 프로젝트 "모아가계부" 소스 (feature-tree 0. 데모용 취약 앱)
// Next.js + Supabase 프로젝트 모양의 가짜 파일 모음. 실행되는 앱이 아니라 코드 스캔이 읽을 재료다.
// 가짜 키가 실제 형식이라, 저장소에 파일로 두지 않고 실행할 때 data/demo-code-app/에 만든다 (data/는 .gitignore).
// 실행: npm run demo:code → 화면의 "B. 프로젝트 폴더 검사"에 출력된 경로를 넣는다
//
// 심어 둔 진짜 문제 (스캐너가 잡아야 함)                       → 이슈
//   - lib/openai.ts에 OpenAI 키 하드코딩                        → CODE-KEY-001
//   - tests/payment.test.ts에 Stripe 키 (시험 코드)               → CODE-KEY-002 (의심)
//   - .env가 Git에 올라감 (.gitignore에 .env 없음)                → CODE-ENV-001 (Git 없으면 CODE-ENV-002)
//   - .env.local의 NEXT_PUBLIC_OPENAI_API_KEY, 코드의 NEXT_PUBLIC_..._SERVICE_ROLE_KEY → CODE-PUBLIC-001
//   - app/api/users, server/users.js(Express): 로그인 확인 없이 DB 조회   → CODE-AUTH-001 (의심)
//   - app/api/webhook/toss: 서명 확인 없이 결제 완료 처리            → CODE-WEBHOOK-001 (의심)
//   - app/api/signup: 비밀번호를 그대로 저장                         → CODE-PW-001 (의심)
//   - 가입 폼의 전화번호·orders의 주소가 처리방침(app/privacy)에 없음      → LAW-COLLECT-001 (의심)
//   - 처리방침에 OpenAI·Stripe·Supabase 이름과 국외 이전 내용 없음       → LAW-TRANSFER-001 (의심)
//   - 처리방침에 파기·위탁·보호책임자 항목 없음                         → LAW-PRIVACY-002 (의심)
//   - 접속기록(audit log)을 남기는 코드 없음                           → CODE-LOG-001 (의심)
//   - server/search.js: 검색어(req.query)를 SQL에 이어 붙임             → CODE-SQLI-001
//   - kyc 테이블의 ssn·card_number를 text로 저장                       → CODE-PII-001 (의심)
//   - app/api/feedback, server/guestbook.js: 로그인·횟수 제한 없는 쓰기 API   → CODE-RATE-001 (의심)
//   - app/api/orders/[id]: 로그인만 확인하고 내 주문인지는 안 봄   → CODE-IDOR-001 (의심)
//   - app/api/chat: AI 호출에 사용량 제한 없음                      → CODE-LLM-001 (의심)
//   - components/AdminPanel.tsx('use client')에서 service_role 사용   → CODE-SUPA-001
//   - 마이그레이션의 orders 테이블에 RLS 없음                        → CODE-RLS-001
//
// 함정 (잡으면 오탐) — scripts/check-demo.ts의 CODE_FORBIDDEN과 짝
//   - .env.local의 OPENAI_API_KEY (키를 두는 올바른 곳, .gitignore로 막힘)
//   - .env.local의 NEXT_PUBLIC_SUPABASE_ANON_KEY (공개용 키)
//   - .env.example, README.md의 자리표시 값과 "예:" 뒤 토큰
//   - server/limited.js (Express, 횟수 제한 있음), app/api/chat (로그인 확인함)은 CODE-RATE-001에서 제외
//   - server/secure.js (Express, requireAuth), server/ping.js (DB 안 씀)은 CODE-AUTH-001에서 제외
//   - app/api/invoices/[id] (userId로 소유자 확인)는 CODE-IDOR-001에서 제외
//   - app/api/register (bcrypt 언급), app/api/join (Supabase 인증 서비스)는 CODE-PW-001에서 제외
//   - 쿠폰 입력칸, 숨김 입력칸(tel_token), 상품 테이블의 name·zip_code·ip_address는 LAW-COLLECT-001에서 제외
//   - server/search-safe.js (파라미터 바인딩, Number()), kyc.ssn_encrypted·card_number_last4는 제외
//   - app/api/me (로그인 확인함), app/api/notice (DB 안 씀), app/api/summary (사용량 제한 있음)
//   - app/api/webhook/stripe (constructEvent로 서명 확인)
//   - lib/supabase-admin.ts (서버 코드의 service_role은 정상)
//   - 마이그레이션의 profiles 테이블 (RLS 켬), auth 스키마 테이블
//   - node_modules/, .next/ 안의 키, public/logo.png 안의 키 (건너뛰어야 함)
//   - styles/spinner.css의 sk-chase-dot-container-wrapper
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { PLANTED, TRAPS } from '../vuln-app/server.ts';

// 건너뛰어야 하는 곳(node_modules 등)에 넣는 키. 다른 값이어야 잡혔을 때 어디서 왔는지 구분된다.
export const SKIPPED_KEYS = {
  nodeModules: ['sk', 'live', 'Qm7Xr2Lp9Vt4Kc8Nw1Zs5Hd'].join('_'),
  buildOutput: ['sk', 'live', 'Pz3Wn8Jq1Ry6Ft0Bm4Lv7Cx'].join('_'),
  binary: ['sk', 'live', 'Hk5Ds9Ga2Ue7Yo3Ti6Rp1Nw'].join('_'),
};

const L = (...lines: string[]) => lines.join('\n') + '\n';

export const CODE_FILES: Record<string, string> = {
  '.gitignore': 'node_modules\n.next\n.env*.local\n',
  '.env': 'DATABASE_URL=postgres://moa:moa-pass-2024@db.internal:5432/moa\n',
  '.env.local': [
    `OPENAI_API_KEY=${PLANTED.openaiKey}`,
    `NEXT_PUBLIC_OPENAI_API_KEY=${PLANTED.openaiKey}`,
    'NEXT_PUBLIC_SUPABASE_URL=https://vibescandemoproject0.supabase.co',
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${TRAPS.supabaseAnonKey}`,
    '',
  ].join('\n'),
  '.env.example': `OPENAI_API_KEY=${TRAPS.placeholderKey}\nDATABASE_URL=postgres://user:password@localhost:5432/mydb\n`,
  'README.md': `# 모아가계부\n\n.env.local에 OPENAI_API_KEY=${TRAPS.placeholderKey} 형식으로 키를 넣으세요.\nGitHub 토큰 형식 예: ${TRAPS.exampleToken}\n`,
  'package.json': JSON.stringify({ name: 'moa', dependencies: { next: '16.5.0', '@supabase/supabase-js': '2.50.0', openai: '5.0.0', stripe: '18.0.0' } }, null, 2),
  'lib/openai.ts': `import OpenAI from 'openai';\n\nexport const openai = new OpenAI({ apiKey: "${PLANTED.openaiKey}" });\n`,
  'lib/supabase-admin.ts': `import { createClient } from '@supabase/supabase-js';\n// 서버에서만 쓰는 관리자 클라이언트\nexport const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);\n`,
  'components/AdminPanel.tsx': `'use client';\nimport { createClient } from '@supabase/supabase-js';\n\nconst admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY!);\n\nexport function AdminPanel() {\n  return <button onClick={() => admin.from('orders').delete().neq('id', 0)}>전체 삭제</button>;\n}\n`,
  'app/api/users/route.ts': `import { prisma } from '@/lib/db';\n\nexport async function GET() {\n  return Response.json(await prisma.user.findMany());\n}\n`,
  'app/api/feedback/route.ts': `import { prisma } from '@/lib/db';\n\n// 누구나 의견을 남기는 공개 API (로그인 없음, 횟수 제한 없음)\nexport async function POST(req: Request) {\n  const { text } = await req.json();\n  await prisma.feedback.create({ data: { text: String(text).slice(0, 500) } });\n  return Response.json({ ok: true });\n}\n`,
  'server/guestbook.js': `import express from 'express';\nconst app = express();\n\n// 방명록: 로그인 없이 누구나 글을 남기고 지울 수 있음\napp.post('/api/guestbook', (req, res) => res.status(201).json({ ok: true }));\napp.delete('/api/guestbook/:id', (req, res) => res.status(204).end());\n`,
  'server/users.js': `import express from 'express';
import { pool } from './pool.js';
const app = express();

// 회원 목록: 로그인 확인 없이 DB를 조회
app.get('/api/members', async (req, res) => res.json(await pool.query('select * from members')));
`,
  'server/auth.js': `import jwt from 'jsonwebtoken';
export function requireAuth(req, res, next) {
  try { req.user = jwt.verify(req.headers.authorization || '', process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'login required' }); }
}
`,
  // 함정: 비밀 값을 환경 변수에서만 읽는 세션 설정 (CODE-SECRET-001이 나오면 안 됨)
  'server/session.js': `import session from 'express-session';
export const sessionMiddleware = session({ secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false });
`,
  // 심어 둔 문제: 누구나 맞힐 수 있는 글자로 로그인 표에 서명 (CODE-SECRET-001)
  'server/legacy-token.js': `import jwt from 'jsonwebtoken';
export const makeToken = (id) => jwt.sign({ id }, 'secret', { expiresIn: '7d' });
`,
  'server/secure.js': `import express from 'express';
import { pool } from './pool.js';
import { requireAuth } from './auth.js';
const app = express();
app.use(requireAuth);

app.get('/api/orders', async (req, res) => res.json(await pool.query('select * from orders')));
`,
  'server/ping.js': `import express from 'express';
const app = express();

// 상태 확인용 (DB 안 씀)
app.get('/api/ping', (req, res) => res.json({ ok: true }));
app.get('/healthz', (req, res) => res.send('ok'));
`,
  'server/limited.js': `import express from 'express';\nimport rateLimit from 'express-rate-limit';\nconst app = express();\napp.use(rateLimit({ windowMs: 60000, limit: 30 }));\n\napp.post('/api/notes', (req, res) => res.status(201).json({ ok: true }));\n`,
  'app/api/orders/[id]/route.ts': `import { auth } from '@/auth';
import { prisma } from '@/lib/db';

// 로그인은 확인하지만 내 주문인지는 확인하지 않음
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session) return new Response('Unauthorized', { status: 401 });
  return Response.json(await prisma.order.findUnique({ where: { id: params.id } }));
}
`,
  'app/api/invoices/[id]/route.ts': `import { auth } from '@/auth';
import { prisma } from '@/lib/db';

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session) return new Response('Unauthorized', { status: 401 });
  return Response.json(await prisma.invoice.findFirst({ where: { id: params.id, userId: session.user.id } }));
}
`,
  // B-4 법: 가입 폼(전화번호), 처리방침(항목·위탁·파기 빠짐), 비밀번호 평문 저장
  'components/SignupForm.tsx': L("'use client';", 'export function SignupForm() {', '  return (', '    <form>', '      <input name="email" type="email" />', '      <input name="phone" type="tel" />', '      <input name="password" type="password" />', '      <input name="coupon" placeholder="쿠폰 코드" />', '      <input type="hidden" name="tel_token" value="x" />', '    </form>', '  );', '}'),
  'app/privacy/page.tsx': L('export default function Privacy() {', '  return (', '    <main>', '      <h1>개인정보 처리방침</h1>', '      <h2>1. 개인정보의 처리 목적</h2><p>회원 가입과 가계부 서비스 제공을 위해 개인정보를 처리합니다.</p>', '      <h2>2. 처리하는 개인정보 항목</h2><p>이메일, 이름</p>', '      <h2>3. 보유 및 이용 기간</h2><p>회원 탈퇴 시까지 보유합니다.</p>', '      <h2>4. 정보주체의 권리</h2><p>열람, 정정, 삭제를 요청할 수 있습니다.</p>', '      <h2>5. 제3자 제공</h2><p>제공하지 않습니다.</p>', '    </main>', '  );', '}'),
  'app/api/signup/route.ts': L("import { prisma } from '@/lib/db';", '', 'export async function POST(req: Request) {', '  const body = await req.json();', '  await prisma.user.create({ data: { email: body.email, password: body.password } });', '  return Response.json({ ok: true });', '}'),
  'app/api/register/route.ts': L("import { prisma } from '@/lib/db';", '', '// 비밀번호는 bcrypt로 암호화하는 prisma 확장이 저장 직전에 처리함', 'export async function POST(req: Request) {', '  const body = await req.json();', '  await prisma.user.create({ data: { email: body.email, password: body.password } });', '  return Response.json({ ok: true });', '}'),
  'app/api/join/route.ts': L("import { supabase } from '@/lib/supabase';", '', 'export async function POST(req: Request) {', '  const body = await req.json();', '  const { data } = await supabase.auth.signUp({ email: body.email, password: body.password });', "  await supabase.from('profiles').insert({ id: data.user?.id });", '  return Response.json({ ok: true });', '}'),
  'supabase/migrations/0002_products.sql': L('create table products (id bigint primary key, name text, zip_code text, ip_address text);', 'alter table products enable row level security;'),
  // B-3 데이터: SQL 문자열 조합, 민감 컬럼 평문 저장
  'server/search.js': L("import express from 'express';", "import { db } from './db.js';", 'const app = express();', '', "app.get('/api/search', async (req, res) => {", '  const { q } = req.query;', "  const rows = await db.query(`SELECT * FROM products WHERE name LIKE '%${q}%'`);", '  res.json(rows);', '});'),
  'server/search-safe.js': L("import express from 'express';", "import { db } from './db.js';", 'const app = express();', '', "app.get('/api/items', async (req, res) => {", '  const { q } = req.query;', '  const id = Number(req.query.id);', "  const rows = await db.query('SELECT * FROM products WHERE name LIKE $1 OR id = $2', ['%' + q + '%', id]);", '  res.json(rows);', '});'),
  'supabase/migrations/0003_kyc.sql': L('create table kyc (id bigint primary key, user_id uuid, ssn text, card_number text, ssn_encrypted text, card_number_last4 text);', 'alter table kyc enable row level security;'),
  'app/api/me/route.ts': `import { auth } from '@/auth';\nimport { prisma } from '@/lib/db';\n\nexport async function GET() {\n  const session = await auth();\n  if (!session) return new Response('Unauthorized', { status: 401 });\n  return Response.json(await prisma.user.findUnique({ where: { id: session.user.id } }));\n}\n`,
  'app/api/notice/route.ts': `// 공지사항 (누구나 보는 고정 글, DB 안 씀)\nexport function GET() {\n  return Response.json([{ title: '서비스 오픈 안내' }]);\n}\n`,
  'app/api/chat/route.ts': `import { openai } from '@/lib/openai';\nimport { auth } from '@/auth';\n\nexport async function POST(req: Request) {\n  if (!(await auth())) return new Response('Unauthorized', { status: 401 });\n  const { text } = await req.json();\n  const r = await openai.chat.completions.create({ model: 'gpt-5', messages: [{ role: 'user', content: text }] });\n  return Response.json(r.choices[0].message);\n}\n`,
  'app/api/summary/route.ts': `import { openai } from '@/lib/openai';\nimport { auth } from '@/auth';\nimport { ratelimit } from '@/lib/ratelimit';\n\nexport async function POST(req: Request) {\n  const session = await auth();\n  if (!session) return new Response('Unauthorized', { status: 401 });\n  const { success } = await ratelimit.limit(session.user.id);\n  if (!success) return new Response('Too Many Requests', { status: 429 });\n  const r = await openai.chat.completions.create({ model: 'gpt-5', messages: [{ role: 'user', content: 'summary' }] });\n  return Response.json(r.choices[0].message);\n}\n`,
  'app/api/webhook/stripe/route.ts': `import Stripe from 'stripe';\nconst stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);\n\nexport async function POST(req: Request) {\n  const event = stripe.webhooks.constructEvent(await req.text(), req.headers.get('stripe-signature')!, process.env.STRIPE_WEBHOOK_SECRET!);\n  return Response.json({ received: event.id });\n}\n`,
  'app/api/webhook/toss/route.ts': `import { prisma } from '@/lib/db';\n\n// 결제 완료 알림을 받으면 주문을 결제 완료로 바꾼다\nexport async function POST(req: Request) {\n  const { orderId } = await req.json();\n  await prisma.order.update({ where: { id: orderId }, data: { paid: true } });\n  return Response.json({ ok: true });\n}\n`,
  'supabase/migrations/0001_init.sql': `create table if not exists public.profiles (id uuid primary key, nickname text);\nalter table public.profiles enable row level security;\ncreate table orders (id bigint primary key, user_id uuid, address text, paid boolean);\ncreate table auth.sessions_backup (id int);\n`,
  'tests/payment.test.ts': `// 결제 시험\nconst key = "${PLANTED.stripeKey}";\n`,
  'styles/spinner.css': `.${TRAPS.cssSpinner} { animation: spin 1s infinite; }\n`,
  'node_modules/leaky-lib/index.js': `module.exports = { key: "${SKIPPED_KEYS.nodeModules}" };\n`,
  '.next/static/chunks/main.js': `var k="${SKIPPED_KEYS.buildOutput}";\n`,
  'public/logo.png': `\x89PNG\r\n\x1a\n key="${SKIPPED_KEYS.binary}" `,
};

// 폴더에 파일을 만든다. git이 있으면 저장소로 만들고 .env를 올린 상태(git add)로 둔다.
export function writeCodeDemo(dir: string, { git = true } = {}): void {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(CODE_FILES)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, rel.endsWith('.png') ? 'latin1' : 'utf8');
  }
  if (!git) return;
  try {
    execFileSync('git', ['init', '-q', dir], { stdio: 'ignore' });
    execFileSync('git', ['-C', dir, '-c', 'core.autocrlf=false', 'add', '-A'], { stdio: 'ignore' }); // .gitignore에 .env가 없어서 .env도 함께 올라감
  } catch {
    // git이 없으면 저장소 없이 둔다 (그때는 CODE-ENV-002로 나옴)
  }
}

// npm run demo:code 로 직접 실행했을 때만 만든다
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = path.join(process.cwd(), 'data', 'demo-code-app');
  writeCodeDemo(dir);
  console.log(`코드 스캔용 데모 프로젝트를 만들었습니다:\n  ${dir}\n화면의 "B. 프로젝트 폴더 검사"에 위 경로를 넣으세요.`);
}
