// A-3 CORS(CRS-001~003)와 쿠키 속성(CKI-001~003)
// CORS: 문서 3-5절 (5)는 첫 화면(/)에 가짜 Origin 1회만 보내지만, 문서 7장의 개선대로 API 경로와 OPTIONS(사전 확인 요청)까지 보고
//       Allow-Credentials 조합으로 위험도를 나눈다.
// 쿠키: 문서 3-5절 (15) — Set-Cookie의 HttpOnly·Secure·SameSite. 로그인(세션) 쿠키로 보이는 것만 본다.
import type { Issue } from '../types.ts';
import type { UrlContext } from './engine.ts';
import { makeIssue } from '../catalog.ts';

const FAKE_ORIGIN = 'https://attacker-test.example';
const LOCAL_NOTE = '※ 로컬 개발 서버는 원래 모든 곳을 열어 두는 경우가 많음: 배포 설정에서도 그런지 확인하세요';
// 첫 화면과 흔한 API 주소 (실제로 있는 주소만 본다)
const CORS_PATHS = ['/', '/api/users', '/api/user', '/api/me', '/api/data', '/api/config', '/api/settings'];

// 검사할 경로: 흔한 주소 + 화면·스크립트가 실제로 부르는 /api/ 주소 + 공개된 API 명세(openapi.json)의 주소
// (고정 목록만 쓰면 /api/v1/me 같은 실제 주소를 놓친다)
// 화면·번들·API 명세에서 찾은 API 주소 목록 (CORS 검사와 요청 횟수 제한 시험이 함께 씀)
export async function corsPaths(ctx: UrlContext): Promise<string[]> {
  const paths = new Set(CORS_PATHS);
  for (const text of [ctx.html, ...(await ctx.scripts()).map((s) => s.body)]) {
    for (const m of text.matchAll(/["'`](\/api\/[\w\-./]*\w)["'`]/g)) paths.add(m[1]);
  }
  const spec = await ctx.probe('/openapi.json');
  if (spec.exists) {
    try { for (const p of Object.keys(JSON.parse(spec.body).paths ?? {})) if (!p.includes('{')) paths.add(p); } catch { /* 명세가 깨졌으면 건너뜀 */ }
  }
  return [...paths].slice(0, 20);
}

export async function corsCheck(ctx: UrlContext): Promise<Issue[]> {
  const origin = { headers: { Origin: FAKE_ORIGIN } };
  const pre = { method: 'OPTIONS', headers: { Origin: FAKE_ORIGIN, 'Access-Control-Request-Method': 'GET' } };
  const found = (await ctx.probeAll(await corsPaths(ctx), origin)).filter((p, i) => i === 0 ? p.status > 0 : p.exists);
  const preflights = await ctx.probeAll(found.map((p) => new URL(p.url).pathname), pre);

  const lines: Record<'CRS-001' | 'CRS-002' | 'CRS-003', string[]> = { 'CRS-001': [], 'CRS-002': [], 'CRS-003': [] };
  const look = (p: { url: string; status: number; headers: Headers }, how: string) => {
    if (!p.status) return;
    const acao = p.headers.get('access-control-allow-origin');
    const cred = p.headers.get('access-control-allow-credentials') === 'true';
    if (acao === FAKE_ORIGIN) {
      lines[cred ? 'CRS-003' : 'CRS-002'].push(`${p.url}  →  ${how}: 보낸 Origin(${FAKE_ORIGIN})을 그대로 허용${cred ? ', Allow-Credentials: true' : ''}`);
    } else if (acao === '*') {
      lines['CRS-001'].push(`${p.url}  →  ${how}: Access-Control-Allow-Origin: *`);
    }
  };
  found.forEach((p) => look(p, 'GET'));
  preflights.forEach((p) => look(p, 'OPTIONS'));

  const note = ctx.local ? [LOCAL_NOTE] : [];
  const issues: Issue[] = [];
  for (const id of ['CRS-003', 'CRS-002', 'CRS-001'] as const) {
    if (!lines[id].length) continue;
    // 와일드카드는 일부러 공개한 API일 수 있어 항상 "의심". 로컬 주소도 "의심".
    issues.push(makeIssue(id, [...new Set(lines[id]), ...note], { confidence: id === 'CRS-001' || ctx.local ? '의심' : '확실' }));
  }
  return issues;
}

// 로그인(세션) 쿠키로 보이는 이름. CSRF 토큰은 자바스크립트가 읽어야 해서 HttpOnly가 없는 게 정상이다.
const SESSION_NAME = /sess|sid$|^sid|token|auth|jwt|login/i;
const NOT_SESSION = /csrf|xsrf|consent|theme|lang|locale|cookie-?(notice|banner)/i;

export async function cookieCheck(ctx: UrlContext): Promise<Issue[]> {
  const missing: Record<'CKI-001' | 'CKI-002' | 'CKI-003', string[]> = { 'CKI-001': [], 'CKI-002': [], 'CKI-003': [] };
  for (const raw of ctx.root.headers.getSetCookie()) {
    const [pair, ...attrs] = raw.split(';').map((s) => s.trim());
    const name = pair.split('=')[0];
    if (!SESSION_NAME.test(name) || NOT_SESSION.test(name)) continue;
    const has = (a: string) => attrs.some((x) => x.toLowerCase() === a || x.toLowerCase().startsWith(`${a}=`));
    const sameSite = attrs.find((x) => x.toLowerCase().startsWith('samesite='))?.split('=')[1]?.toLowerCase();
    const where = `${ctx.target}  →  Set-Cookie ${name}`;
    if (!has('httponly')) missing['CKI-001'].push(`${where}: HttpOnly 없음`);
    if (!has('secure')) missing['CKI-002'].push(`${where}: Secure 없음`);
    if (!sameSite) missing['CKI-003'].push(`${where}: SameSite 없음`);
    else if (sameSite === 'none' && !has('secure')) missing['CKI-003'].push(`${where}: SameSite=None인데 Secure 없음`);
  }
  const issues: Issue[] = [];
  for (const id of ['CKI-001', 'CKI-002', 'CKI-003'] as const) {
    if (!missing[id].length) continue;
    // Secure는 https에서만 의미가 있어서, 로컬(http)에서는 "의심"
    const local = id === 'CKI-002' && ctx.local;
    issues.push(makeIssue(id, [...missing[id], ...(local ? ['※ 로컬 주소(http)라서 확실하지 않음: 배포 주소(https)에서 다시 확인하세요'] : [])], { confidence: local ? '의심' : '확실' }));
  }
  return issues;
}
