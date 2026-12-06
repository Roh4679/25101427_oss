// A-4 클라우드 DB 실제 접근 검사: Supabase 테이블·Storage, Firebase 실시간 DB·Firestore·Storage
// 문서에 없는 신규 기능 (feature-tree A-4). 화면에 들어 있는 "공개용 키"로 외부에서 정말 읽히는지 한 번 시도해 본다.
// 지키는 규칙:
//  - 읽기만 한다 (GET, Storage 목록 조회 POST). 쓰기·삭제는 보내지 않는다.
//  - 공개용 키(anon / sb_publishable_)만 쓴다. service_role·sb_secret_ 키는 화면에서 찾았어도 절대 보내지 않는다.
//  - 허용한 주소(*.supabase.co, Firebase 주소)로만 요청한다. 화면에 다른 주소가 적혀 있어도 따라가지 않는다.
//  - 읽은 값은 결과에 남기지 않는다. "읽힘 / 안 읽힘", 개수, 열(칼럼) 이름만 남긴다.
//  - 이 모듈은 소유권 확인을 마친 주소나 localhost에서만 도달한다 (engine.normalizeTarget).
import type { Issue } from '../types.ts';
import type { UrlContext } from './engine.ts';
import { makeIssue } from '../catalog.ts';
import { jwtPayload } from '../secrets.ts';
import { pageSources } from './api.ts';

const MAX_REQUESTS = 30;
const MAX_TABLES = 12;
const MAX_BODY = 200_000;

const HOSTS = [/\.supabase\.co$/, /\.firebaseio\.com$/, /\.firebasedatabase\.app$/, /^firestore\.googleapis\.com$/, /^firebasestorage\.googleapis\.com$/];
export const allowedHost = (u: URL) => u.protocol === 'https:' && !u.username && !u.port && HOSTS.some((r) => r.test(u.hostname));

// 사람 정보로 보이는 열 이름 (공개용 글 목록 같은 테이블과 구분하려고)
const SENSITIVE = /email|phone|mobile|password|passwd|token|secret|address|birth|ssn|rrn|jumin|card_?n|full_?name|real_?name/i;
const sensitiveCols = (cols: string[]) => cols.filter((c) => SENSITIVE.test(c));
const colList = (cols: string[]) => cols.slice(0, 8).join(', ') + (cols.length > 8 ? ' …' : '');

interface Reply { status: number; json: unknown; range: string | null }
type Call = (url: string, init?: RequestInit) => Promise<Reply | null>;

// 요청 한 번. 허용하지 않은 주소이거나 횟수를 넘으면 보내지 않고 null.
function caller(ctx: UrlContext): Call {
  let sent = 0;
  return async (url, init) => {
    let u: URL;
    try { u = new URL(url); } catch { return null; }
    if (!allowedHost(u) || sent >= MAX_REQUESTS) return null;
    sent++;
    try {
      const res = await ctx.ext(u.href, init);
      const text = (await res.text()).slice(0, MAX_BODY);
      let json: unknown;
      try { json = JSON.parse(text); } catch { /* JSON이 아니면 읽힌 것으로 보지 않는다 */ }
      return { status: res.status, json, range: res.headers.get('content-range') };
    } catch { return null; }
  };
}

const arr = (j: unknown): Record<string, unknown>[] | null => (Array.isArray(j) ? (j as Record<string, unknown>[]) : null);
const obj = (j: unknown): Record<string, unknown> | null => (j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null);
const uniq = (list: Iterable<string>) => [...new Set(list)];

// ── Supabase ──
const SB_HOST = /https:\/\/([a-z0-9]{15,30})\.supabase\.co(?![a-z0-9-]|\.[a-z0-9])/g;
const JWT = /\bey[a-zA-Z0-9]{17,}\.ey[a-zA-Z0-9_-]{17,}\.[a-zA-Z0-9_-]{10,}/g;
const PUBLISHABLE = /\bsb_publishable_[A-Za-z0-9_-]{20,}/;

// 보내도 되는 키: anon 역할 JWT 또는 publishable 키뿐. 프로젝트(ref)가 다른 키는 쓰지 않는다.
function publicKey(text: string, ref: string): string | null {
  for (const jwt of text.match(JWT) ?? []) {
    const p = jwtPayload(jwt);
    if (p?.role === 'anon' && (!p.ref || p.ref === ref)) return jwt;
  }
  return text.match(PUBLISHABLE)?.[0] ?? null;
}

async function supabase(text: string, call: Call): Promise<Issue[]> {
  const readable: { line: string; sensitive: boolean }[] = [];
  const listed: string[] = [];
  for (const ref of uniq([...text.matchAll(SB_HOST)].map((m) => m[1])).slice(0, 2)) {
    const key = publicKey(text, ref);
    if (!key) continue;
    const base = `https://${ref}.supabase.co`;
    const headers: Record<string, string> = { apikey: key };
    if (key.startsWith('ey')) headers.Authorization = `Bearer ${key}`;

    // 테이블 이름: 서버가 알려 주면(OpenAPI) 그것, 아니면 화면 코드의 .from('이름')
    const spec = obj((await call(`${base}/rest/v1/`, { headers }))?.json);
    const fromSpec = Object.keys(obj(spec?.paths) ?? {}).map((p) => p.slice(1)).filter((p) => p && !p.includes('/'));
    const fromCode = [...text.matchAll(/(?<!storage)\.from\(\s*['"`]([A-Za-z_]\w{0,62})['"`]\s*\)/g)].map((m) => m[1]);
    for (const t of uniq([...fromSpec, ...fromCode]).slice(0, MAX_TABLES)) {
      const r = await call(`${base}/rest/v1/${encodeURIComponent(t)}?select=*&limit=1`, { headers: { ...headers, Prefer: 'count=exact' } });
      const rows = r?.status === 200 ? arr(r.json) : null;
      if (!rows?.length) continue; // 비어 있음·401·403·404는 막혀 있거나 알 수 없다 → 문제로 보지 않음
      const cols = Object.keys(rows[0]);
      const count = r?.range?.match(/\/(\d+)$/)?.[1];
      readable.push({ line: `${base}/rest/v1/${t}  →  로그인 없이 읽힘: ${count ? `행 ${count}개, ` : ''}열 ${colList(cols)} (값은 저장하지 않음)`, sensitive: sensitiveCols(cols).length > 0 });
    }

    // Storage: 버킷 이름은 서버 목록(보통 막혀 있음) + 화면 코드의 storage.from('이름')
    const fromList = (arr((await call(`${base}/storage/v1/bucket`, { headers }))?.json) ?? []).map((b) => String(b.name ?? ''));
    const fromStorage = [...text.matchAll(/storage\s*\.from\(\s*['"`]([\w.-]{1,63})['"`]\s*\)/g)].map((m) => m[1]);
    for (const bucket of uniq([...fromList, ...fromStorage]).filter(Boolean).slice(0, 6)) {
      const r = await call(`${base}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
        method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: '', limit: 100 }),
      });
      const files = r?.status === 200 ? arr(r.json) : null;
      if (files?.length) listed.push(`${base}/storage/v1  →  버킷 "${bucket}" 파일 목록이 로그인 없이 조회됨 (${files.length >= 100 ? '100개 이상' : `${files.length}개`}, 파일 이름·내용은 저장하지 않음)`);
    }
  }

  const issues: Issue[] = [];
  if (readable.length) {
    const sure = readable.some((r) => r.sensitive);
    const evidence = readable.map((r) => r.line);
    if (!sure) evidence.push('※ 사람 정보로 보이는 열이 없음: 원래 공개하려는 테이블(글 목록 등)이면 괜찮습니다. 아니라면 RLS를 켜세요');
    issues.push(makeIssue('DB-SUPABASE-002', evidence, sure ? { severity: 'critical' } : { severity: 'medium', confidence: '의심' }));
  }
  if (listed.length) issues.push(makeIssue('DB-STORAGE-001', listed));
  return issues;
}

// ── Firebase ──
async function firebase(text: string, call: Call): Promise<Issue[]> {
  const evidence: string[] = [];
  let critical = false;
  let sensitive = false;
  let anyOpenDb = false;

  // 실시간 데이터베이스: 첫 단계 이름만(shallow) 받아 본다
  for (const url of uniq([...text.matchAll(/https:\/\/[a-z0-9.-]+\.(?:firebaseio\.com|firebasedatabase\.app)(?![a-z0-9-]|\.[a-z0-9])/g)].map((m) => m[0])).slice(0, 2)) {
    const r = await call(`${url}/.json?shallow=true`);
    if (r?.status !== 200) continue; // 401 Permission denied = 막혀 있음
    const keys = Object.keys(obj(r.json) ?? {});
    anyOpenDb = true;
    if (keys.length) critical = true;
    evidence.push(`${url}/.json  →  실시간 데이터베이스가 로그인 없이 읽힘 (${keys.length ? `최상위 항목: ${colList(keys)}` : '지금은 비어 있음'}, 값은 저장하지 않음)`);
  }

  // Firestore: 화면 코드에서 찾은 컬렉션 이름으로 한 건만
  const project = text.match(/projectId["']?\s*[:=]\s*["']([a-z][a-z0-9-]{3,40})["']/)?.[1];
  if (project) {
    const apiKey = text.match(/apiKey["']?\s*[:=]\s*["'](AIza[\w-]{35})["']/)?.[1]; // Firebase 웹 키는 원래 공개용
    const cols = uniq([...text.matchAll(/collection\(\s*(?:\w+\s*,\s*)?['"`]([A-Za-z_]\w{0,62})['"`]/g)].map((m) => m[1])).slice(0, 6);
    for (const c of cols) {
      const r = await call(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${encodeURIComponent(c)}?pageSize=1${apiKey ? `&key=${apiKey}` : ''}`);
      const docs = r?.status === 200 ? arr(obj(r.json)?.documents) : null;
      if (!docs?.length) continue;
      const fields = Object.keys(obj(docs[0].fields) ?? {});
      const s = sensitiveCols(fields).length > 0;
      anyOpenDb = true;
      critical ||= s;
      sensitive ||= s;
      evidence.push(`Firestore "${c}" 컬렉션  →  로그인 없이 읽힘: 항목 ${colList(fields)} (값은 저장하지 않음)`);
    }
  }

  // Storage: 파일 목록
  for (const bucket of uniq([...text.matchAll(/storageBucket["']?\s*[:=]\s*["']([a-z0-9][a-z0-9.-]+\.(?:appspot\.com|firebasestorage\.app))["']/g)].map((m) => m[1])).slice(0, 2)) {
    const r = await call(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=100`);
    const items = r?.status === 200 ? arr(obj(r.json)?.items) : null;
    if (items?.length) evidence.push(`${bucket}  →  Storage 파일 목록이 로그인 없이 조회됨 (${items.length >= 100 ? '100개 이상' : `${items.length}개`}, 파일 이름·내용은 저장하지 않음)`);
  }

  if (!evidence.length) return [];
  // 데이터베이스가 열려 있고 사람 정보나 통째 읽기라면 최고 심각도, 공개용으로 보이는 컬렉션만이면 "의심"
  const doubtful = anyOpenDb && !critical && !sensitive && evidence.every((e) => !e.includes('Storage'));
  if (doubtful) evidence.push('※ 사람 정보로 보이는 항목이 없음: 원래 공개하려는 데이터면 괜찮습니다. 아니라면 보안 규칙을 고치세요');
  return [makeIssue('DB-FIREBASE-001', evidence, critical ? { severity: 'critical' } : doubtful ? { severity: 'medium', confidence: '의심' } : { severity: 'high' })];
}

export async function cloudDb(ctx: UrlContext): Promise<Issue[]> {
  const sources = await pageSources(ctx);
  const text = [...sources.values()].join('\n');
  if (!/supabase\.co|firebaseio\.com|firebasedatabase\.app|projectId|storageBucket/.test(text)) return []; // 쓰지 않는 사이트는 외부로 요청을 보내지 않는다
  const call = caller(ctx);
  const [a, b] = await Promise.all([supabase(text, call), firebase(text, call)]);
  return [...a, ...b];
}
