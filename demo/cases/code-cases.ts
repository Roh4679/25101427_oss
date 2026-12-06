// 코드 스캔 비교용 사례 모음: 실제로 있을 법한 작은 프로젝트 10개와, 사람(AI 검토자)이 먼저 적어 둔 정답
// 정답은 스캐너를 돌리기 전에 코드를 읽고 판단해서 적었다. 스캐너 결과를 보고 고치지 않는다.
//   truth : 이 프로젝트에 진짜로 있는 문제 (스캐너가 이 이슈 ID로 잡아야 함)
//   maybe : 상황에 따라 맞을 수도 틀릴 수도 있는 것 (나와도 오탐으로 세지 않음)
//   gaps  : 진짜 문제지만 스캐너에 맞는 규칙이 아직 없는 것 (잡지 못해도 당연, 목록으로 남겨 둠)
// 가짜 키는 실제 형식이라 저장소에 한 덩어리로 두지 않고 조각을 이어 붙인다.
export interface CodeCase {
  name: string;
  desc: string;
  files: Record<string, string>;
  truth: { id: string; why: string }[];
  maybe?: { id: string; why: string }[];
  gaps?: string[];
}

const K = (...parts: string[]) => parts.join('');
const L = (...lines: string[]) => lines.join('\n') + '\n';
const OPENAI = K('sk-proj-', 'Qm7Xr2Lp9Vt4Kc8Nw1Zs5Hd3', 'Fg6Jb0Ty8Uv2Ae4Ri7Ok1Pl9Mn3Cx5');
const AWS = K('AKIA', 'Z3QX7LP2M5V4N3TB');

const POLICY_FULL = L(
  'export default function Privacy() {', '  return (', '    <main>', '      <h1>개인정보 처리방침</h1>',
  '      <h2>1. 개인정보의 처리 목적</h2><p>회원 가입, 결제, 서비스 제공을 위해 처리합니다.</p>',
  '      <h2>2. 처리하는 개인정보 항목</h2><p>이메일, 이름, 결제 정보(카드번호는 결제사가 보관)</p>',
  '      <h2>3. 개인정보의 보유 및 이용 기간</h2><p>회원 탈퇴 시까지 보유합니다.</p>',
  '      <h2>4. 개인정보의 파기 절차 및 방법</h2><p>보유 기간이 끝나면 지체 없이 파기합니다.</p>',
  '      <h2>5. 개인정보의 제3자 제공</h2><p>법령에 근거가 있는 경우를 제외하고 제공하지 않습니다.</p>',
  '      <h2>6. 개인정보 처리 위탁 및 국외 이전</h2><p>결제: Stripe(미국, 국외 이전), 로그인: Clerk(미국, 국외 이전)</p>',
  '      <h2>7. 정보주체의 권리와 행사 방법</h2><p>열람, 정정, 삭제, 처리정지를 요청할 수 있습니다.</p>',
  '      <h2>8. 개인정보 보호책임자</h2><p>privacy@example.com</p>',
  '    </main>', '  );', '}',
);

export const CODE_CASES: CodeCase[] = [
  {
    name: '1. 잘 만든 Next.js (Clerk + Stripe + Prisma)',
    desc: '로그인은 Clerk, 결제는 Stripe 웹훅 서명 확인, 주문은 userId로 소유자 확인, 업스태시 횟수 제한, 처리방침 완비, 접속기록 있음. 이슈가 없어야 하는 기준 사례.',
    files: {
      'package.json': JSON.stringify({ dependencies: { next: '16.0.0', '@clerk/nextjs': '6.0.0', stripe: '18.0.0', '@prisma/client': '6.0.0', '@upstash/ratelimit': '2.0.0' } }, null, 2),
      '.gitignore': 'node_modules\n.next\n.env\n.env.local\n',
      '.env.example': L('CLERK_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxx', 'STRIPE_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxx', 'DATABASE_URL=postgresql://user:password@localhost:5432/app'),
      'middleware.ts': L("import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';", "const isPublic = createRouteMatcher(['/', '/privacy', '/api/webhooks(.*)']);", 'export default clerkMiddleware(async (auth, req) => {', '  if (!isPublic(req)) await auth.protect();', '});'),
      'app/api/checkout/route.ts': L("import { auth } from '@clerk/nextjs/server';", "import Stripe from 'stripe';", "import { ratelimit } from '@/lib/ratelimit';", 'const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);', '', 'export async function POST(req: Request) {', '  const { userId } = await auth();', "  if (!userId) return new Response('Unauthorized', { status: 401 });", '  const { success } = await ratelimit.limit(userId);', "  if (!success) return new Response('Too Many Requests', { status: 429 });", '  const session = await stripe.checkout.sessions.create({ mode: "payment", line_items: [], success_url: "/ok" });', '  return Response.json({ url: session.url });', '}'),
      'app/api/webhooks/stripe/route.ts': L("import Stripe from 'stripe';", "import { prisma } from '@/lib/db';", 'const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);', '', 'export async function POST(req: Request) {', "  const event = stripe.webhooks.constructEvent(await req.text(), req.headers.get('stripe-signature')!, process.env.STRIPE_WEBHOOK_SECRET!);", "  if (event.type === 'checkout.session.completed') await prisma.order.update({ where: { id: event.data.object.client_reference_id! }, data: { paid: true } });", '  return Response.json({ ok: true });', '}'),
      'app/api/orders/[id]/route.ts': L("import { auth } from '@clerk/nextjs/server';", "import { prisma } from '@/lib/db';", '', 'export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {', '  const { userId } = await auth();', "  if (!userId) return new Response('Unauthorized', { status: 401 });", '  const { id } = await params;', '  const order = await prisma.order.findFirst({ where: { id, userId } });', "  return order ? Response.json(order) : new Response('Not found', { status: 404 });", '}'),
      'app/privacy/page.tsx': POLICY_FULL,
      'components/ProfileForm.tsx': L("'use client';", 'export function ProfileForm() {', '  return (<form><input name="name" /><input name="email" type="email" /></form>);', '}'),
      'lib/audit.ts': L("import { prisma } from './db';", 'export const auditLog = (userId: string, action: string) => prisma.auditLog.create({ data: { userId, action } });'),
      'prisma/schema.prisma': L('model User {', '  id String @id', '  email String', '  name String', '}', 'model Order {', '  id String @id', '  userId String', '  paid Boolean', '}'),
    },
    truth: [],
  },
  {
    name: '2. Express + MongoDB 블로그 API',
    desc: 'JWT 미들웨어(auth)를 라우트마다 붙이고 bcrypt를 쓰는 평범한 API. 글 삭제는 소유자 확인이 없고, 로그인 시도에 횟수 제한이 없음.',
    files: {
      'package.json': JSON.stringify({ dependencies: { express: '4.21.0', mongoose: '8.0.0', jsonwebtoken: '9.0.0', bcryptjs: '2.4.3', helmet: '8.0.0', cors: '2.8.5' } }, null, 2),
      '.gitignore': 'node_modules\n.env\n',
      'server/index.js': L("import express from 'express';", "import helmet from 'helmet';", "import cors from 'cors';", "import authRoutes from './routes/auth.js';", "import postRoutes from './routes/posts.js';", 'const app = express();', 'app.use(helmet());', 'app.use(cors());', 'app.use(express.json());', "app.use('/api/auth', authRoutes);", "app.use('/api/posts', postRoutes);", 'app.listen(3000);'),
      'server/middleware/auth.js': L("import jwt from 'jsonwebtoken';", "export default function auth(req, res, next) {", "  const token = (req.headers.authorization || '').replace('Bearer ', '');", "  try { req.user = jwt.verify(token, process.env.JWT_SECRET || 'devsecret123'); next(); }", "  catch { res.status(401).json({ error: 'Unauthorized' }); }", '}'),
      'server/routes/auth.js': L("import { Router } from 'express';", "import bcrypt from 'bcryptjs';", "import jwt from 'jsonwebtoken';", "import User from '../models/User.js';", 'const router = Router();', '', "router.post('/signup', async (req, res) => {", '  const hash = await bcrypt.hash(req.body.password, 12);', '  const user = await User.create({ email: req.body.email, name: req.body.name, password: hash });', "  res.status(201).json({ id: user._id });", '});', '', "router.post('/login', async (req, res) => {", '  const user = await User.findOne({ email: req.body.email });', '  if (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.status(401).json({ error: "invalid" });', "  res.json({ token: jwt.sign({ id: user._id }, process.env.JWT_SECRET || 'devsecret123') });", '});', 'export default router;'),
      'server/routes/posts.js': L("import { Router } from 'express';", "import auth from '../middleware/auth.js';", "import Post from '../models/Post.js';", 'const router = Router();', '', "router.get('/', async (req, res) => res.json(await Post.find().limit(20)));", "router.post('/', auth, async (req, res) => res.status(201).json(await Post.create({ title: req.body.title, body: req.body.body, author: req.user.id })));", "router.delete('/:id', auth, async (req, res) => {", '  await Post.findByIdAndDelete(req.params.id);', '  res.status(204).end();', '});', 'export default router;'),
      'server/models/User.js': L("import mongoose from 'mongoose';", 'export default mongoose.model("User", new mongoose.Schema({ email: String, name: String, password: String }));'),
      'server/models/Post.js': L("import mongoose from 'mongoose';", 'export default mongoose.model("Post", new mongoose.Schema({ title: String, body: String, author: String }));'),
    },
    truth: [
      { id: 'CODE-IDOR-001', why: 'DELETE /:id가 로그인만 확인하고 글 주인인지 확인하지 않아 남의 글을 지울 수 있음' },
      { id: 'CODE-RATE-001', why: '/login·/signup 등 쓰기 API에 횟수 제한이 없어 비밀번호 대입 공격에 노출' },
      { id: 'CODE-SECRET-001', why: "JWT 비밀 값의 기본값 'devsecret123': 환경 변수가 없으면 약한 값으로 서명 (코드만으로는 운영에 환경 변수가 있는지 알 수 없어 의심)" },
    ],
    maybe: [
      { id: 'CODE-RATE-001', why: '/api/chat POST에 로그인·횟수 제한이 없음 (같은 문제를 CODE-LLM-001이 이미 알려 줘서 중복 정답으로 센 것은 정답표 실수)' },
      { id: 'LAW-PRIVACY-001', why: 'API 서버만 있는 저장소라 처리방침은 프런트엔드 저장소에 있을 수 있음' },
      { id: 'CODE-LOG-001', why: '이름·이메일을 받지만 API 저장소에서 접속기록 요구는 판단하기 어려움' },
    ],
    gaps: ['cors()가 모든 곳을 허용: 코드 쪽 CORS 검사 없음'],
  },
  {
    name: '3. Vite + React + Firebase',
    desc: '브라우저에서만 도는 앱. Firebase 설정 키는 공개용이라 정상이고, OpenAI 키를 VITE_ 변수로 넣고 .env를 커밋한 것이 문제. 처리방침 없음.',
    files: {
      'package.json': JSON.stringify({ dependencies: { react: '19.0.0', firebase: '11.0.0' }, devDependencies: { vite: '6.0.0' } }, null, 2),
      '.gitignore': 'node_modules\ndist\n',
      '.env': L('VITE_FIREBASE_API_KEY=AIzaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY', `VITE_OPENAI_API_KEY=${OPENAI}`),
      'vite.config.ts': "export default {};\n",
      'src/firebase.ts': L("import { initializeApp } from 'firebase/app';", 'export const app = initializeApp({', '  apiKey: "AIzaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY",', '  authDomain: "memo-app.firebaseapp.com",', '  projectId: "memo-app",', '});'),
      'src/ai.ts': L("export async function ask(q: string) {", "  const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${import.meta.env.VITE_OPENAI_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'gpt-5', messages: [{ role: 'user', content: q }] }) });", '  return r.json();', '}'),
      'src/Login.tsx': L('export function Login() {', '  return (<form><input name="email" type="email" /><input name="password" type="password" /></form>);', '}'),
      'firestore.rules': L("rules_version = '2';", 'service cloud.firestore {', '  match /databases/{database}/documents {', '    match /{document=**} { allow read, write: if true; }', '  }', '}'),
    },
    truth: [
      { id: 'CODE-PUBLIC-001', why: 'VITE_OPENAI_API_KEY: VITE_ 변수는 브라우저에 그대로 실려서 OpenAI 키가 공개됨' },
      { id: 'CODE-ENV-001', why: '.gitignore에 .env가 없어 비밀 키가 든 .env가 Git에 올라감' },
      { id: 'LAW-PRIVACY-001', why: '로그인 폼으로 이메일을 받고 Firebase·OpenAI로 보내는데 처리방침이 없음' },
    ],
    maybe: [{ id: 'CODE-LOG-001', why: '개인정보 입력칸은 있으나 Firebase가 로그인 기록을 관리할 수 있음' }],
    gaps: ['firestore.rules의 allow read, write: if true; (누구나 DB 읽기·쓰기): 코드 쪽 Firebase 규칙 검사 없음'],
  },
  {
    name: '4. Flask API (Python)',
    desc: 'Python 서버. AWS 키 하드코딩, f-string SQL, 평문 비밀번호 비교, 로그인 없는 사용자 목록, debug=True, 가입 폼에 개인정보 입력칸.',
    files: {
      'requirements.txt': 'flask==3.0.0\npsycopg2-binary==2.9.9\n',
      'app.py': L('from flask import Flask, request, jsonify', 'import psycopg2', 'app = Flask(__name__)', 'app.config["SECRET_KEY"] = "super-secret-key"', `AWS_ACCESS_KEY_ID = "${AWS}"`, 'db = psycopg2.connect("dbname=shop")', '', '@app.route("/api/search")', 'def search():', '    q = request.args["q"]', '    cur = db.cursor()', '    cur.execute(f"SELECT * FROM products WHERE name LIKE \'%{q}%\'")', '    return jsonify(cur.fetchall())', '', '@app.route("/api/login", methods=["POST"])', 'def login():', '    cur = db.cursor()', '    cur.execute("SELECT password FROM users WHERE email = %s", (request.form["email"],))', '    row = cur.fetchone()', '    if row and row[0] == request.form["password"]:', '        return jsonify(ok=True)', '    return jsonify(ok=False), 401', '', '@app.route("/api/users")', 'def users():', '    cur = db.cursor()', '    cur.execute("SELECT * FROM users")', '    return jsonify(cur.fetchall())', '', 'if __name__ == "__main__":', '    app.run(debug=True)'),
      'templates/register.html': L('<form method="post" action="/api/register">', '  <input name="email" type="email">', '  <input name="phone" type="tel">', '  <input name="password" type="password">', '  <button>가입</button>', '</form>'),
    },
    truth: [
      { id: 'CODE-KEY-001', why: 'app.py에 AWS 액세스 키가 하드코딩됨' },
      { id: 'LAW-PRIVACY-001', why: '가입 폼이 이메일·전화번호를 받는데 처리방침이 없음' },
      { id: 'CODE-SQLI-001', why: 'f-string으로 검색어 q를 SQL에 직접 넣음' },
      { id: 'CODE-PW-001', why: '비밀번호를 평문으로 비교함 (row[0] == 입력값)' },
      { id: 'CODE-AUTH-001', why: '/api/users가 로그인 확인 없이 전체 회원을 돌려줌' },
      { id: 'CODE-DEBUG-001', why: 'app.run(debug=True): 이 파일로 직접 띄우면 오류 화면에 코드가 보이고 디버거가 열림 (운영을 gunicorn으로 한다면 괜찮아서 의심)' },
      { id: 'CODE-SECRET-001', why: 'SECRET_KEY = "super-secret-key"는 누구나 맞힐 수 있는 값이라 가짜 로그인 쿠키를 만들 수 있음' },
    ],
    maybe: [
      { id: 'CODE-LOG-001', why: '개인정보를 받지만 접속기록 코드가 없음 (규모에 따라 의무 여부가 다름: 정답표에서 빠뜨린 것)' },
      { id: 'CODE-RATE-001', why: '/api/login에 요청 횟수 제한이 없어 비밀번호를 무한히 대입해 볼 수 있음 (정답표에서 빠뜨린 것: 파이썬을 읽게 되면서 드러남)' },
    ],
  },
  {
    name: '5. Next.js 서버 액션 메모장',
    desc: "한 파일('use server')에 함수 3개: 저장(로그인 확인 + 본인 것), 삭제(로그인만 확인, 소유자 확인 없음), 전체 내보내기(로그인 확인 없음).",
    files: {
      'package.json': JSON.stringify({ dependencies: { next: '16.0.0', 'next-auth': '5.0.0', '@prisma/client': '6.0.0' } }, null, 2),
      '.gitignore': 'node_modules\n.next\n.env*\n',
      'app/actions.ts': L("'use server';", "import { auth } from '@/auth';", "import { prisma } from '@/lib/db';", '', 'export async function createNote(body: string) {', '  const session = await auth();', '  if (!session?.user?.id) throw new Error("Unauthorized");', '  return prisma.note.create({ data: { body, userId: session.user.id } });', '}', '', 'export async function deleteNote(id: string) {', '  const session = await auth();', '  if (!session) throw new Error("Unauthorized");', '  return prisma.note.delete({ where: { id } });', '}', '', 'export async function exportAll() {', '  return prisma.note.findMany();', '}'),
      'prisma/schema.prisma': L('model Note {', '  id String @id', '  userId String', '  body String', '}'),
    },
    truth: [
      { id: 'CODE-AUTH-001', why: 'exportAll이 로그인 확인 없이 모든 사용자의 메모를 읽음' },
      { id: 'CODE-IDOR-001', why: 'deleteNote가 로그인만 확인하고 내 메모인지 확인하지 않아 남의 메모를 지울 수 있음' },
    ],
  },
  {
    name: '6. SvelteKit + Supabase',
    desc: 'RLS를 모두 켜고 정책도 둔 마이그레이션, service_role은 서버 전용 파일에서만 사용. 다만 /api/export 엔드포인트는 로그인 확인이 없음.',
    files: {
      'package.json': JSON.stringify({ dependencies: { '@sveltejs/kit': '2.0.0', '@supabase/supabase-js': '2.50.0' } }, null, 2),
      '.gitignore': 'node_modules\n.svelte-kit\n.env\n',
      'supabase/migrations/0001_init.sql': L('create table public.notes (id bigint primary key, user_id uuid, body text);', 'alter table public.notes enable row level security;', 'create policy "own notes" on public.notes for all using (auth.uid() = user_id);'),
      'src/lib/server/admin.ts': L("import { createClient } from '@supabase/supabase-js';", "import { SUPABASE_SERVICE_ROLE_KEY } from '$env/static/private';", "export const admin = createClient('https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY);"),
      'src/routes/api/notes/+server.ts': L("import { json, error } from '@sveltejs/kit';", '', 'export const GET = async ({ locals }) => {', '  const session = await locals.getSession();', '  if (!session) throw error(401, "Unauthorized");', "  const { data } = await locals.supabase.from('notes').select('*');", '  return json(data);', '};'),
      'src/routes/api/export/+server.ts': L("import { json } from '@sveltejs/kit';", "import { admin } from '$lib/server/admin';", '', 'export const GET = async () => {', "  const { data } = await admin.from('notes').select('*');", '  return json(data);', '};'),
    },
    truth: [
      { id: 'CODE-AUTH-001', why: '/api/export가 service_role로 전체 메모를 읽으면서 로그인 확인이 없음' },
    ],
    maybe: [
      { id: 'LAW-PRIVACY-001', why: '이메일·메모를 받는데 처리방침 파일이 없음 (실제로는 맞는 지적일 수 있음: 사례를 만들 때 정답표에 빠뜨린 것)' },
    ],
  },
  {
    name: '7. Express + MySQL 쇼핑몰',
    desc: '회원가입으로 주소·전화·주민번호를 받음. 도우미 함수가 이메일을 SQL에 이어 붙이고(라우트에서 req.body.email을 넘김), 비밀번호를 평문 비교. 처리방침 없음.',
    files: {
      'package.json': JSON.stringify({ dependencies: { express: '4.21.0', mysql2: '3.0.0' } }, null, 2),
      '.gitignore': 'node_modules\n.env\n',
      'db/schema.sql': L('create table users (', '  id int primary key auto_increment,', '  email varchar(100),', '  password varchar(100),', '  phone varchar(20),', '  address varchar(200),', '  ssn varchar(14)', ');'),
      'server/db.js': L("import mysql from 'mysql2/promise';", 'export const db = mysql.createPool({ host: "localhost", user: "root", database: "shop" });'),
      'server/users.js': L("import { db } from './db.js';", '', 'export async function findByEmail(email) {', "  const [rows] = await db.query(\"SELECT * FROM users WHERE email = '\" + email + \"'\");", '  return rows[0];', '}'),
      'server/index.js': L("import express from 'express';", "import { findByEmail } from './users.js';", "import { db } from './db.js';", 'const app = express();', 'app.use(express.json());', '', "app.post('/login', async (req, res) => {", '  const user = await findByEmail(req.body.email);', '  if (user && user.password === req.body.password) return res.json({ ok: true });', '  res.status(401).json({ ok: false });', '});', '', "app.post('/signup', async (req, res) => {", "  await db.query('INSERT INTO users (email, password, phone, address, ssn) VALUES (?, ?, ?, ?, ?)', [req.body.email, req.body.password, req.body.phone, req.body.address, req.body.ssn]);", '  res.status(201).end();', '});', '', "app.get('/admin/users', async (req, res) => res.json((await db.query('SELECT * FROM users'))[0]));"),
      'public/signup.html': L('<form action="/signup" method="post">', '  <input name="email"><input name="password" type="password">', '  <input name="phone"><input name="address"><input name="ssn" placeholder="주민등록번호">', '</form>'),
    },
    truth: [
      { id: 'CODE-SQLI-001', why: 'findByEmail이 인자를 SQL에 이어 붙이고, /login이 req.body.email을 그대로 넘김' },
      { id: 'CODE-PW-001', why: '비밀번호를 암호화 없이 저장하고 비교함' },
      { id: 'CODE-PII-001', why: 'users.ssn(주민등록번호)을 varchar로 평문 저장' },
      { id: 'LAW-PRIVACY-001', why: '주소·전화·주민번호를 받는데 처리방침이 없음' },
      { id: 'CODE-AUTH-001', why: '/admin/users가 로그인 확인 없이 전체 회원을 돌려줌' },
      { id: 'CODE-RATE-001', why: '/login·/signup에 횟수 제한 없음' },
    ],
    maybe: [{ id: 'CODE-LOG-001', why: '개인정보를 받지만 접속기록 코드가 없음 (규모에 따라 의무 여부가 다름)' }],
  },
  {
    name: '8. 튜토리얼 흔적이 많은 저장소 (오탐 시험)',
    desc: '예시 키, 자리표시 값, 공개용 키, 시험 코드, 문서, 잠금 파일 같은 "진짜 비밀이 아닌 것"이 잔뜩 있는 프로젝트. 이슈가 없어야 함.',
    files: {
      'package.json': JSON.stringify({ dependencies: { next: '16.0.0', '@supabase/supabase-js': '2.50.0', '@stripe/stripe-js': '4.0.0' } }, null, 2),
      '.gitignore': 'node_modules\n.next\n.env*.local\n',
      '.env.example': L('OPENAI_API_KEY=sk-your-api-key-here', 'STRIPE_SECRET_KEY=your-stripe-secret-key-here', 'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE', 'DATABASE_URL=postgres://user:password@localhost:5432/db'),
      '.env.local': L('NEXT_PUBLIC_SUPABASE_URL=https://xyzcompany.supabase.co', `NEXT_PUBLIC_SUPABASE_ANON_KEY=${K('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.', 'eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh5emNvbXBhbnkiLCJyb2xlIjoiYW5vbiIsImlhdCI6MTYzMDAwMDAwMCwiZXhwIjoxOTQ1NTc2MDAwfQ.', 'dBxk3Sg8f1QmWc0rZ7uYh2LpNa9TvXe4JiOb6CdMqE')}`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=${K('pk_', 'live_', 'Hq8Zr3Vt6Yn1Kc5Lw9Xs2Dp7')}`, `NEXT_PUBLIC_GOOGLE_MAPS_KEY=${K('AIzaSy', 'B4mN8xK2pQ7rT1vW5zY9aC3eG6hJ0lO8s')}`),
      'README.md': L('# 시작하기', '', '```bash', 'export OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD', 'curl -H "Authorization: Bearer ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" https://api.github.com/user', '```', '', 'JWT 예시: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'),
      'docs/setup.md': 'AWS 예시 키: AKIAIOSFODNN7EXAMPLE / wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY\n',
      'tests/stripe.test.ts': `const key = '${K('sk_', 'test_', '4eC39HqLyjWDarjtT1zdp7dc')}'; // Stripe 문서의 시험용 키\n`,
      'package-lock.json': '{"packages":{"node_modules/x":{"integrity":"sha512-Qm7Xr2Lp9Vt4Kc8Nw1Zs5Hd3Fg6Jb0Ty8Uv2Ae4Ri7Ok1Pl9Mn3Cx5Zq0Abcdefg=="}}}',
      'app/page.tsx': L('export default function Home() {', '  return <h1>소개 페이지</h1>;', '}'),
      'styles/loader.css': '.sk-chase-dot-container-wrapper { animation: spin 1s infinite; }\n',
      'lib/uuid.ts': 'export const NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";\n',
    },
    truth: [],
  },
  {
    name: '9. AI 채팅 래퍼 (Next.js)',
    desc: '채팅 라우트가 로그인·사용량 제한 없이 OpenAI를 부르고, 브라우저 코드에서 NEXT_PUBLIC_ 키를 씀.',
    files: {
      'package.json': JSON.stringify({ dependencies: { next: '16.0.0', openai: '5.0.0' } }, null, 2),
      '.gitignore': 'node_modules\n.next\n.env*\n',
      '.env.local': `NEXT_PUBLIC_OPENAI_API_KEY=${OPENAI}\n`,
      'app/api/chat/route.ts': L("import OpenAI from 'openai';", 'const openai = new OpenAI({ apiKey: process.env.NEXT_PUBLIC_OPENAI_API_KEY });', '', 'export async function POST(req: Request) {', '  const { messages } = await req.json();', "  const r = await openai.chat.completions.create({ model: 'gpt-5', messages });", '  return Response.json(r.choices[0].message);', '}'),
      'app/page.tsx': L("'use client';", 'export default function Chat() {', "  return <button onClick={() => fetch('/api/chat', { method: 'POST', body: JSON.stringify({ messages: [] }) })}>보내기</button>;", '}'),
    },
    truth: [
      { id: 'CODE-PUBLIC-001', why: 'NEXT_PUBLIC_OPENAI_API_KEY: 비밀 키가 브라우저에 공개됨' },
      { id: 'CODE-LLM-001', why: '/api/chat이 사용량 제한 없이 AI를 호출' },
    ],
    maybe: [
      { id: 'LAW-PRIVACY-001', why: '이메일·메모를 받는데 처리방침 파일이 없음 (실제로는 맞는 지적일 수 있음: 사례를 만들 때 정답표에 빠뜨린 것)' },{ id: 'LAW-TRANSFER-001', why: '처리방침이 없는 프로젝트라 해당 없음 (나오면 안 되는 쪽에 가깝지만 판단 모호)' }],
  },
  {
    name: '10. 모노레포 (web + api, 로그인은 연결 지점에서 한 번에)',
    desc: 'apps/api는 Express. index.ts에서 app.use("/api", requireAuth)로 로그인을 한 번에 걸고 라우트 파일은 로그인 코드가 없음. 모두 로그인 뒤에서만 접근 가능.',
    files: {
      'package.json': JSON.stringify({ workspaces: ['apps/*'], dependencies: { turbo: '2.0.0' } }, null, 2),
      'apps/api/package.json': JSON.stringify({ dependencies: { express: '4.21.0', '@prisma/client': '6.0.0', 'express-rate-limit': '7.0.0' } }, null, 2),
      'apps/api/src/index.ts': L("import express from 'express';", "import rateLimit from 'express-rate-limit';", "import { requireAuth } from './auth.ts';", "import projects from './routes/projects.ts';", 'const app = express();', 'app.use(express.json());', 'app.use(rateLimit({ windowMs: 60000, limit: 60 }));', "app.get('/health', (_req, res) => res.send('ok'));", "app.use('/api', requireAuth);", "app.use('/api/projects', projects);", 'app.listen(4000);'),
      'apps/api/src/auth.ts': L("import jwt from 'jsonwebtoken';", 'export function requireAuth(req, res, next) {', "  try { req.user = jwt.verify((req.headers.authorization ?? '').slice(7), process.env.JWT_SECRET!); next(); }", "  catch { res.status(401).end(); }", '}'),
      'apps/api/src/routes/projects.ts': L("import { Router } from 'express';", "import { prisma } from '../db.ts';", 'const r = Router();', "r.get('/', async (req, res) => res.json(await prisma.project.findMany({ where: { ownerId: req.user.id } })));", "r.post('/', async (req, res) => res.status(201).json(await prisma.project.create({ data: { name: req.body.name, ownerId: req.user.id } })));", 'export default r;'),
      'apps/web/package.json': JSON.stringify({ dependencies: { next: '16.0.0' } }, null, 2),
      'apps/web/app/page.tsx': L('export default function Home() {', '  return <h1>프로젝트 관리</h1>;', '}'),
    },
    truth: [],
  },
  {
    name: '11. HTML 한 장짜리 쇼핑몰 (서버 없음, 로그인은 브라우저 안에서만)',
    desc: 'index.html 하나에 회원가입·로그인을 직접 만들었고, 가입한 이메일과 비밀번호를 localStorage에 그대로 저장하고 로그인도 그 값과 비교함. 서버·DB·처리방침 없음.',
    files: {
      'index.html': L('<!DOCTYPE html><html lang="ko"><body>', '<h1>MOOD.</h1>', '<input id="email" type="email" placeholder="이메일">', '<input id="password" type="password" placeholder="비밀번호">', '<button onclick="submitAuth()">가입하기</button>', '<script>',
        'function submitAuth(){', '  const email=document.getElementById("email").value.trim();', '  const password=document.getElementById("password").value;', '  let users=JSON.parse(localStorage.getItem("moodUsers")||"{}");',
        '  if(signup){ users[email]=password; localStorage.setItem("moodUsers",JSON.stringify(users)); }', '  else if(users[email]!==password){ return; }', '}', '</script>', '</body></html>'),
    },
    truth: [
      { id: 'CODE-PW-001', why: '비밀번호를 암호화 없이 localStorage에 저장하고 같은 값으로 비교함 (누구나 개발자 도구에서 볼 수 있음)' },
      { id: 'CODE-AUTH-002', why: '로그인 확인(users[email] !== password)을 브라우저 안에서만 해서 개발자 도구로 우회할 수 있음' },
    ],
    maybe: [
      { id: 'LAW-PRIVACY-001', why: '이메일을 받는데 처리방침이 없음 (데이터가 브라우저 밖으로 나가지 않으면 해당이 약하지만, 공개하면 맞는 지적)' },
    ],
  },
];
