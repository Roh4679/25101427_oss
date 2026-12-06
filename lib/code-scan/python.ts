// B-2·B-3·B-4 파이썬 코드 읽기 (Flask · FastAPI 등 웹 서버): 요청을 받는 함수(핸들러) 찾기, 로그인 확인·요청 횟수 제한 흔적,
// SQL 문자열 조합, 비밀번호 평문 비교·저장. 기존 검사(routes.ts·data.ts·law.ts)가 JS처럼 파이썬 핸들러도 같은 방식으로 보게 해 주는 재료다.
// 정규식으로 읽는 방식이라 완벽한 파서가 아니다. 파이썬은 들여쓰기로 블록을 나누므로 "들여쓰기가 같거나 줄어드는 줄"을 함수의 끝으로 본다.
// Django는 라우트가 urls.py에 따로 적혀 있어서 핸들러를 찾지 않는다 (SQL 조합·비밀번호 검사는 Django 파일에도 적용됨).
import type { CodeContext, SourceFile } from './reader.ts';
import type { Handler } from './syntax.ts';

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;
const isPy = (p: string) => /\.py$/i.test(p);
const PY_TEST = /(^|\/)(tests?|__tests__|migrations|alembic|docs?|examples?)\/|(^|\/)(test_[^/]*|[^/]*_test|conftest|setup)\.py$/i;
const WEB = /\b(?:flask|fastapi|starlette|quart|sanic|bottle|Flask|FastAPI|Blueprint|APIRouter)\b/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── 로그인 확인·DB·쓰기·횟수 제한·소유자 확인의 흔적 (핸들러 하나의 글자에서 찾는다) ──
export const PY_AUTH = new RegExp(
  '@(?:\\w+\\.)*(?:login_required|jwt_required|auth_required|token_required|requires_auth|require_auth|require_login|permission_required|roles?_required|admin_required|user_passes_test|fresh_login_required)\\b'
  + '|Depends\\(\\s*[\\w.]*(?:current_user|get_user|auth|token|verify|jwt|api_?key|security|require|permission|admin|oauth2|bearer)'
  + '|\\bSecurity\\(|HTTPBearer|OAuth2PasswordBearer|\\bcurrent_user\\b|verify_jwt_in_request|get_jwt(?:_identity)?\\(|jwt\\.decode\\(|decode_token\\('
  + '|session\\s*\\[\\s*[\'"](?:user|uid|user_id|logged_in)|session\\.get\\(\\s*[\'"](?:user|uid|user_id|logged_in)|\\bg\\.user\\b|\\brequest\\.user\\b|is_authenticated'
  + '|headers\\.get\\(\\s*[\'"](?:authorization|x-[\\w-]*(?:key|token|secret))|abort\\(\\s*401|HTTPException\\([^)]*40[13]|status_code\\s*=\\s*40[13]|status\\.HTTP_40[13]|return[^\\n]*,\\s*40[13]\\b'
  + '|check_password|verify_password|\\bauthenticate\\(', 'i');
export const PY_DB = new RegExp(
  '\\b(?:cursor|cur|conn|connection|db|session|engine|cnx)\\.(?:execute|executemany|query|add|add_all|commit|merge|get|scalars?|exec|fetch\\w*)\\('
  + '|\\bcursor\\(|\\.execute\\(|\\bSELECT\\b[^\\n]*\\bFROM\\b|\\bINSERT\\s+INTO\\b|\\bUPDATE\\b[^\\n]*\\bSET\\b|\\bDELETE\\s+FROM\\b'
  + '|\\.objects\\.(?:all|filter|get|create|update|delete|exclude)\\(|\\b[A-Z]\\w*\\.query\\.|\\bselect\\(|\\bsupabase\\b|\\.table\\(|firestore'
  + '|\\b(?:db|mongo|collection|col|coll)\\w*(?:\\.\\w+)?\\.(?:find_one|find|insert_one|insert_many|update_one|update_many|delete_one|delete_many|aggregate)\\(', 'i');
export const PY_WRITE = new RegExp(
  '\\.(?:add|add_all|commit|merge|delete|create|save|update|insert_one|insert_many|update_one|update_many|delete_one|delete_many|bulk_create|executemany)\\('
  + '|\\b(?:INSERT\\s+INTO|UPDATE\\s+\\w+\\s+SET|DELETE\\s+FROM)\\b', 'i');
export const PY_RATE = /@\w*limiter\.\w+\(|@\w*(?:rate_?limit|throttle)\w*\(|RateLimiter\(|ratelimit|throttle_classes|\b429\b/i;
export const PY_OWNERSHIP = /user_?id|owner|author_?id|created_?by|\bcurrent_user\b|get_jwt_identity|request\.user\b|session\[|tenant|org_?id|team_?id|\bg\.user\b/i;
export const PY_ID_PATH = /[<{](?:\w+:)?\w*id[>}]/i;
export const PY_ID_QUERY = /filter_by\(|\.get\(|WHERE\s+\w*id\b|\.filter\([^)]*\bid\b|find_one\(|\.first\(\)|\.one\(\)/i;

// ── 파이썬 블록 읽기 ──
// from 이후, 들여쓰기가 indent 이하인 첫 줄의 시작 위치 (닫는 괄호·주석만 있는 줄은 제외)
function blockEnd(text: string, from: number, indent: number): number {
  const re = /^([ \t]*)(\S[^\n]*)$/gm;
  re.lastIndex = from;
  for (let m = re.exec(text); m; m = re.exec(text)) if (m[1].length <= indent && !/^[)\]}#]/.test(m[2])) return m.index;
  return text.length;
}
// 데코레이터가 여러 줄 쌓여 있으면 맨 위 줄부터
function decoratorStart(text: string, at: number): number {
  let start = text.lastIndexOf('\n', at - 1) + 1;
  while (start > 0) {
    const prevStart = text.lastIndexOf('\n', start - 2) + 1;
    if (/^\s*@/.test(text.slice(prevStart, start))) start = prevStart; else break;
  }
  return start;
}

// ── 핸들러: @app.route("/경로", methods=[...]) · @router.get("/경로") 가 붙은 함수 하나 ──
const DECORATOR = /^[ \t]*@(\w+)\.(route|get|post|put|patch|delete)\(\s*(['"])([^'"]*)\3/gm;
const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];
export function pyHandlersOf(f: SourceFile): Handler[] {
  if (!isPy(f.path) || PY_TEST.test(f.path) || !WEB.test(f.text)) return [];
  const out = new Map<number, Handler>();
  for (const m of f.text.matchAll(DECORATOR)) {
    const at = m.index ?? 0;
    const def = /^([ \t]*)(?:async\s+)?def\s+(\w+)\s*\(/gm;
    def.lastIndex = at;
    const d = def.exec(f.text);
    if (!d || out.has(d.index)) continue;
    let method = m[2].toUpperCase();
    if (method === 'ROUTE') {
      const listed = (f.text.slice(at, d.index).match(/methods\s*=\s*[[(]([^\])]*)[\])]/i)?.[1].match(/GET|POST|PUT|PATCH|DELETE/gi) ?? ['GET']).map((x) => x.toUpperCase());
      method = listed.find((x) => WRITE_METHODS.includes(x)) ?? listed[0];
    }
    const start = decoratorStart(f.text, at);
    const afterDefLine = f.text.indexOf('\n', d.index) + 1 || f.text.length;
    const end = blockEnd(f.text, afterDefLine, d[1].length);
    out.set(d.index, { file: f, name: `${method} ${m[4]}`, line: lineOf(f.text, at), text: f.text.slice(start, end), express: true, method, path: m[4], py: true });
  }
  return [...out.values()];
}

// ── 라우터·앱 단위로 거는 로그인 확인 (FastAPI dependencies=[...], Flask before_request) ──
const AUTH_DEP = /Depends\(\s*[\w.]*(?:auth|user|token|verify|jwt|api_?key|security|require|permission|admin)/i;
const guardCache = new WeakMap<CodeContext, (h: Handler) => boolean>();
export function pyGuard(ctx: CodeContext): (h: Handler) => boolean {
  const hit = guardCache.get(ctx);
  if (hit) return hit;
  let all = false;
  const files = new Set<string>();
  const modules = new Set<string>();
  for (const f of ctx.files) {
    if (!isPy(f.path) || PY_TEST.test(f.path)) continue;
    const t = f.text;
    for (const m of t.matchAll(/\bFastAPI\(([^)]*)\)/g)) if (AUTH_DEP.test(m[1])) all = true;
    for (const m of t.matchAll(/\bAPIRouter\(([^)]*)\)/g)) if (AUTH_DEP.test(m[1])) files.add(f.path);
    const alias = new Map<string, string>(); // from app.routers.users import router as users_router
    for (const m of t.matchAll(/from\s+[\w.]*?(\w+)\s+import\s+(\w+)\s+as\s+(\w+)/g)) alias.set(m[3], m[1]);
    for (const m of t.matchAll(/include_router\(\s*([\w.]+)([^)]*)\)/g)) {
      if (!AUTH_DEP.test(m[2])) continue;
      const head = m[1].split('.')[0];
      modules.add(alias.get(head) ?? head);
    }
    for (const m of t.matchAll(/@\w+\.before_request\b/g)) {
      if (!PY_AUTH.test(t.slice(m.index ?? 0, (m.index ?? 0) + 800))) continue;
      if (/\bFlask\(/.test(t)) all = true; else files.add(f.path);
    }
  }
  const fn = (h: Handler) => all || files.has(h.file.path) || modules.has(h.file.path.split('/').pop()!.replace(/\.py$/i, ''));
  guardCache.set(ctx, fn);
  return fn;
}

// 프로젝트 전체에 거는 요청 횟수 제한 (Limiter(default_limits=...), SlowAPIMiddleware)
export function pyRateCovered(ctx: CodeContext): boolean {
  return ctx.files.some((f) => isPy(f.path) && !PY_TEST.test(f.path) && /default_limits|SlowAPIMiddleware|RateLimitMiddleware/.test(f.text));
}

// ── SQL 문자열 조합 (CODE-SQLI-001) ──
const SQL_WORD = /\b(select\s.+\sfrom|insert\s+into|update\s.+\sset|delete\s+from|where\s)/is;
const REQ = /\brequest\.(?:args|form|json|values|data|cookies|headers|get_json|query_params|path_params|files)\b|\bawait\s+request\.(?:json|form|body)\(/;
const EXEC_CALL = /(?:\.(?:execute|executemany|executescript|raw|mogrify)|\btext)\s*\(\s*/g;
const SKIP_PARAMS = new Set(['self', 'cls', 'db', 'session', 'request', 'response', 'background_tasks', 'current_user', 'user', 'conn', 'cursor']);
const GENERIC = new Set(['get', 'execute', 'query', 'run', 'add', 'find', 'save', 'delete', 'update', 'insert', 'fetch', 'select', 'commit']);

function literalAt(s: string): { prefix: string; body: string; end: number } | null {
  const m = s.match(/^([fFrRbBuU]{0,2})("""|'''|"|')/);
  if (!m) return null;
  const q = m[2];
  for (let i = m[0].length; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s.startsWith(q, i)) return { prefix: m[1].toLowerCase(), body: s.slice(m[0].length, i), end: i + q.length };
  }
  return null;
}
// 첫 최상위 쉼표·닫는 괄호(·줄바꿈) 전까지
function untilBoundary(s: string, stopAtNewline: boolean): string {
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) { if (d === 0) return s.slice(0, i); d--; }
    else if (d === 0 && (c === ',' || (stopAtNewline && c === '\n'))) return s.slice(0, i);
  }
  return s;
}
// SQL 글자에 값이 "그대로 붙는" 부분들: f"...{x}", "..." % x, "...".format(x), "..." + x. ("...%s", (x,) 처럼 따로 넘기면 안전)
function unsafeParts(s: string, stopAtNewline: boolean): string[] {
  const lit = literalAt(s);
  if (!lit || !SQL_WORD.test(lit.body)) return [];
  if (lit.prefix.includes('f')) return [...lit.body.matchAll(/(?<!\{)\{([^{}]+)\}/g)].map((m) => m[1]);
  const rest = s.slice(lit.end).trimStart();
  if (rest.startsWith('%')) return [untilBoundary(rest.slice(1), stopAtNewline)];
  if (rest.startsWith('.format(')) return [untilBoundary(rest.slice(8), stopAtNewline)];
  if (rest.startsWith('+')) return [untilBoundary(rest.slice(1), stopAtNewline)];
  return [];
}
function params(text: string): string[] {
  const m = /(?:async\s+)?def\s+\w+\s*\(/.exec(text);
  if (!m) return [];
  const start = m.index + m[0].length;
  const raw = untilBoundary(text.slice(start), false);
  const parts: string[] = [];
  let d = 0, cur = '';
  for (const c of raw) {
    if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
    if (c === ',' && d === 0) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  return parts.filter((p) => !/Depends\(|Security\(/.test(p)).map((p) => p.trim().split(/[:=\s]/)[0].replace(/^\*+/, '')).filter((n) => /^\w+$/.test(n) && !SKIP_PARAMS.has(n));
}
// 요청에서 온 값이 담긴 이름: 핸들러 인자 + request.*에서 꺼낸 변수 + 그 변수에서 다시 꺼낸 변수
function tainted(text: string, base: string[]): Set<string> {
  const t = new Set(base);
  for (let pass = 0; pass < 2; pass++) {
    for (const m of text.matchAll(/^[ \t]*(\w+)\s*(?::[^=\n]+)?=\s*(?!=)(.+)$/gm)) {
      const rhs = m[2];
      if (REQ.test(rhs) || [...t].some((n) => new RegExp(`\\b${escapeRe(n)}\\b`).test(rhs))) t.add(m[1]);
    }
  }
  return t;
}
const sqlVarsOf = (text: string) => {
  const vars = new Map<string, string[]>();
  for (const m of text.matchAll(/^[ \t]*(\w+)\s*=\s*(?=[fFrRbBuU]{0,2}["'])/gm)) {
    const parts = unsafeParts(text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 800), true);
    if (parts.length) vars.set(m[1], parts);
  }
  return vars;
};
// 쿼리 실행 호출마다 "SQL 글자에 붙는 식" 목록 (위치와 함께)
function unsafeCalls(text: string): { at: number; parts: string[] }[] {
  const vars = sqlVarsOf(text);
  const out: { at: number; parts: string[] }[] = [];
  for (const m of text.matchAll(EXEC_CALL)) {
    const s = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 800);
    let parts = unsafeParts(s, false);
    if (!parts.length) { const v = s.match(/^(\w+)\s*[,)]/)?.[1]; if (v && vars.has(v)) parts = vars.get(v)!; }
    if (parts.length) out.push({ at: m.index ?? 0, parts });
  }
  return out;
}

export function pySqlEvidence(ctx: CodeContext): string[] {
  const files = ctx.files.filter((f) => isPy(f.path) && !PY_TEST.test(f.path));
  // 1단계: "자기 인자를 SQL에 붙이는 함수"를 모은다 (예: def search(self, q): cur.execute(f"... {q}"))
  const sinks = new Map<string, { file: string; line: number; idx: number[] }[]>();
  for (const f of files) {
    for (const d of f.text.matchAll(/^([ \t]*)(?:async\s+)?def\s+(\w+)\s*\(/gm)) {
      if (GENERIC.has(d[2])) continue;
      const at = d.index ?? 0;
      const body = f.text.slice(at, blockEnd(f.text, f.text.indexOf('\n', at) + 1 || f.text.length, d[1].length));
      const ps = params(body);
      const hit = new Set<number>();
      for (const c of unsafeCalls(body)) for (const expr of c.parts) for (const id of expr.match(/[A-Za-z_]\w*/g) ?? []) { const i = ps.indexOf(id); if (i >= 0) hit.add(i); }
      if (hit.size) (sinks.get(d[2]) ?? sinks.set(d[2], []).get(d[2])!).push({ file: f.path, line: lineOf(f.text, at), idx: [...hit] });
    }
  }
  // 2단계: 핸들러 안에서 요청 값이 SQL에 붙는 곳, 또는 위 함수에 요청 값을 넘기는 곳
  const evidence: string[] = [];
  for (const f of files) {
    for (const h of pyHandlersOf(f)) {
      const t = tainted(h.text, params(h.text));
      const bad = (expr: string) => (REQ.test(expr) ? expr.trim() : (expr.match(/[A-Za-z_]\w*/g) ?? []).find((n) => t.has(n)));
      const base = f.text.indexOf(h.text);
      for (const c of unsafeCalls(h.text)) for (const expr of c.parts) {
        const b = bad(expr);
        if (b) evidence.push(`${f.path}:${lineOf(f.text, base + c.at)}  →  요청에서 온 값(${b.slice(0, 40)})이 SQL 글자에 그대로 붙음`);
      }
      for (const [name, defs] of sinks) {
        for (const m of h.text.matchAll(new RegExp(`(?<!def\\s)\\b${escapeRe(name)}\\s*\\(`, 'g'))) {
          const open = (m.index ?? 0) + m[0].length - 1;
          const args = h.text.slice(open + 1, open + 400);
          const list: string[] = [];
          let d = 0, cur = '';
          for (const ch of args) {
            if ('([{'.includes(ch)) d++;
            else if (')]}'.includes(ch)) { if (d === 0) break; d--; }
            if (ch === ',' && d === 0) { list.push(cur); cur = ''; } else cur += ch;
          }
          list.push(cur);
          for (const def of defs) for (const i of def.idx) {
            const b = bad(list[i] ?? '');
            if (b) evidence.push(`${f.path}:${lineOf(f.text, base + (m.index ?? 0))}  →  요청에서 온 값(${b.slice(0, 40)})이 ${name}()을 거쳐 SQL 글자에 붙음 (${def.file}:${def.line}에서 정의)`);
          }
        }
      }
    }
  }
  return evidence;
}

// ── 비밀번호를 그대로 비교하거나 저장 (CODE-PW-001) ──
const PY_HASH = /bcrypt|argon2|scrypt|pbkdf2|passlib|werkzeug\.security|generate_password_hash|check_password_hash|make_password|check_password|set_password|hashlib|pwd_context|CryptContext|django\.contrib\.auth|flask_security|fastapi_users|authlib|firebase_admin|supabase|auth0|clerk|cognito/i;
const PW = '(?:password|passwd|pwd)';
const NOT_COMPARE = /confirm|repeat|retype|again|password2|==\s*(?:""|''|None)/i;
const PY_COMPARE = new RegExp(
  `(?:\\.|\\[['"])${PW}\\w*['"\\]]?\\s*==\\s*[\\w.\\['"\\]()]+|[\\w.\\['"\\]()]+\\s*==\\s*(?:request\\.\\w+(?:\\.get)?[\\[(]['"]${PW}['"][\\])]|\\w*${PW}\\w*\\b)`, 'i');
const PY_STORE = new RegExp(
  `INSERT\\s+INTO\\s+\\w*users?\\w*[^;)]{0,200}\\b${PW}\\b|\\b[A-Z]\\w*\\([^)]*\\b${PW}\\s*=\\s*(?:request|data|form|body|payload|user_in)\\b|['"]${PW}['"]\\s*:\\s*(?:request|data|form|body|payload)\\b`, 'i');

export function pyPlainPasswords(ctx: CodeContext): string[] {
  const evidence: string[] = [];
  for (const f of ctx.files) {
    if (!isPy(f.path) || PY_TEST.test(f.path) || PY_HASH.test(f.text)) continue;
    const lines = f.text.split('\n');
    const cmp = lines.findIndex((l) => !NOT_COMPARE.test(l) && !/^\s*#/.test(l) && PY_COMPARE.test(l));
    const store = f.text.match(PY_STORE);
    if (store) evidence.push(`${f.path}:${lineOf(f.text, store.index ?? 0)}  →  비밀번호를 암호화(bcrypt, argon2 등) 없이 저장하는 것으로 보임`);
    else if (cmp >= 0) evidence.push(`${f.path}:${cmp + 1}  →  비밀번호를 암호화(bcrypt, argon2 등) 없이 비교하는 것으로 보임`);
  }
  return evidence;
}

export const PY_AUTH_PACKAGE = /flask[-_]login|flask[-_]jwt[-_]extended|pyjwt|python[-_]jose|authlib|fastapi[-_]users|flask[-_]security|django[-_]allauth/i;
