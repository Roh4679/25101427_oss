// B-2 라우트(요청을 받는 주소) 검사: 로그인 확인 없는 API(CODE-AUTH-001), 쓰기 API의 요청 횟수 제한(CODE-RATE-001),
// 남의 데이터 접근(CODE-IDOR-001). 파일 하나가 아니라 "핸들러(요청 처리 함수) 하나"씩 보고,
// 로그인 확인 함수는 이름 목록이 아니라 코드 내용(jwt.verify, 401 응답 등)으로 찾아낸다.
import type { Issue } from '../types.ts';
import type { CodeContext, SourceFile } from './reader.ts';
import { makeIssue } from '../catalog.ts';
import { AUTH, DB, PUBLIC_ROUTE, RATE_LIMIT, MIDDLEWARE, isDocOrTest } from './api.ts';
import { PY_AUTH, PY_DB, PY_WRITE, PY_RATE, PY_OWNERSHIP, PY_ID_PATH, PY_ID_QUERY, PY_AUTH_PACKAGE, pyGuard, pyRateCovered } from './python.ts';
import { handlersOf, functionDefs, importMap, isScript, isExpressFile, lineOf, bodyEnd, type Handler } from './syntax.ts';

// 로그인 확인을 "실제로 하는" 코드의 흔적
const STRONG_AUTH = /jwt\.verify|jwtVerify|verifyToken|getServerSession|getSession\b|\bauth\(\s*\)|currentUser|status\(\s*401|\b401\b|passport\.authenticate|req\.user\s*=|locals\.(user|session)|isAuthenticated|supabase\.auth\.getUser|requireUser|getAuth\b|clerk/i;
const HANDLER_LIKE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|handler|default|load|action)$/;
const RATE_LIB = /express-rate-limit|rate-limiter-flexible|@upstash\/ratelimit|@arcjet|@unkey\/ratelimit|hono-rate-limiter|fastify-rate-limit|@fastify\/rate-limit|slow-?down/;
const ID_PARAM = /params\.\w*id\b|params\??\.\w*id\b|searchParams\.get\(\s*['"]\w*id['"]\s*\)|req\.params\.\w+|req\.query\.\w*id\b|\{\s*id\s*\}\s*=\s*(?:await\s+)?(?:params|ctx\.params|context\.params)/i;
const ID_QUERY = /findUnique|findFirst|findOne|findById|\.get\(|\.eq\(\s*['"]id['"]|where:\s*\{\s*id\b|\.delete\(|\.update\(|\.from\(|select\s.+\bwhere\s+id/i;
const OWNERSHIP = /user_?id|owner|author_?id|created_?by|session\.user|auth\.uid|\.user\.id|currentUser\.id|tenant|org_?id|team_?id|\.eq\(\s*['"]user|req\.user\b|userId/i;
const KV = /\b(?:store|redis|kv|pool|client)\.\w+\(/i;
// 서버 액션은 HTTP 메서드가 없어서, 함수 안에서 실제로 데이터를 쓰는지로 쓰기 여부를 본다
const WRITE_OP = /\.(?:create\w*|insert\w*|update\w*|upsert|delete\w*|destroy|remove|save|set|add|push)\(|\b(?:insert|update|delete)\s/i;
const MAIL = /sendMail|nodemailer|resend\.|sgMail|\.emails\.send/i;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stripStrings = (t: string) => t.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
const covers = (prefix: string, path: string) => prefix === '/' || path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`);
const hasDb = (h: Handler) => (h.py ? PY_DB.test(h.text) : DB.test(h.text) || (h.express && KV.test(h.text)));

// ── 로그인 확인 함수 찾기 ──
interface AuthInfo { namesByFile: Map<string, Set<string>>; authFiles: Set<string>; ids: (f: SourceFile) => Set<string> }
const authCache = new WeakMap<CodeContext, AuthInfo>();
function authInfo(ctx: CodeContext): AuthInfo {
  const hit = authCache.get(ctx);
  if (hit) return hit;
  const namesByFile = new Map<string, Set<string>>();
  const authFiles = new Set<string>();
  const paths = new Set(ctx.files.map((f) => f.path));
  for (const f of ctx.files) {
    if (!isScript(f.path) || isDocOrTest(f.path)) continue;
    const names = new Set(functionDefs(f.text).filter((d) => !HANDLER_LIKE.test(d.name) && STRONG_AUTH.test(d.body)).map((d) => d.name));
    if (names.size) { namesByFile.set(f.path, names); authFiles.add(f.path); }
    // 이름 없는 미들웨어 파일: module.exports = (req, res, next) => { ...검증... }
    else if (!isExpressFile(f) && /\(\s*req\s*,\s*res\s*,\s*next\s*\)/.test(f.text) && STRONG_AUTH.test(f.text)) authFiles.add(f.path);
  }
  const perFile = new Map<string, Set<string>>();
  const ids = (f: SourceFile) => {
    let s = perFile.get(f.path);
    if (s) return s;
    s = new Set(namesByFile.get(f.path) ?? []);
    for (const [local, imp] of importMap(f, paths)) {
      if (!authFiles.has(imp.file)) continue;
      if (imp.imported === 'default' || imp.imported === '*' || namesByFile.get(imp.file)?.has(imp.imported)) s.add(local);
    }
    perFile.set(f.path, s);
    return s;
  };
  const info = { namesByFile, authFiles, ids };
  authCache.set(ctx, info);
  return info;
}

// ── 마운트(app.use) 단위 보호: app.use('/api', 로그인확인) 뒤에 app.use('/api/x', 라우터)가 오면 그 라우터 파일 전체가 보호됨 ──
type IsGuard = (f: SourceFile, id: string, args: string) => boolean;
interface Mounts { files: Set<string>; local: Map<string, { prefix: string; line: number }[]> }
function mounts(ctx: CodeContext, isGuard: IsGuard): Mounts {
  const files = new Set<string>();
  const local = new Map<string, { prefix: string; line: number }[]>();
  const paths = new Set(ctx.files.map((f) => f.path));
  for (const f of ctx.files) {
    if (!isScript(f.path) || isDocOrTest(f.path) || !/\.use\(/.test(f.text)) continue;
    const imports = importMap(f, paths);
    const active: string[] = [];
    for (const m of f.text.matchAll(/\b\w+\.use\(/g)) {
      const open = (m.index ?? 0) + m[0].length - 1;
      let depth = 0, end = Math.min(f.text.length, open + 400);
      for (let i = open; i < end; i++) { if (f.text[i] === '(') depth++; else if (f.text[i] === ')' && --depth === 0) { end = i; break; } }
      const args = f.text.slice(open + 1, end);
      const prefix = args.match(/^\s*['"`]([^'"`]*)['"`]/)?.[1] ?? '/';
      const idents = [...new Set(stripStrings(args).match(/[A-Za-z_$][\w$]*(?:\.[\w$]+)*/g) ?? [])];
      const guards = idents.filter((id) => isGuard(f, id, args));
      const routers = idents.filter((id) => !guards.includes(id) && imports.has(id.split('.')[0])).map((id) => imports.get(id.split('.')[0])!.file);
      if (guards.length && !routers.length) {
        active.push(prefix);
        (local.get(f.path) ?? local.set(f.path, []).get(f.path)!).push({ prefix, line: lineOf(f.text, m.index ?? 0) });
      }
      if (routers.length && (guards.length || active.some((p) => covers(p, prefix)))) routers.forEach((r) => files.add(r));
    }
  }
  return { files, local };
}
const mountGuarded = (m: Mounts, h: Handler) =>
  m.files.has(h.file.path) || (m.local.get(h.file.path) ?? []).some((u) => u.line <= h.line && (!h.express || covers(u.prefix, h.path ?? '/')));

// ── 공통 ──
// 로그인·가입 주소(auth)는 로그인 확인은 필요 없지만 횟수 제한은 오히려 가장 필요한 곳이라, 두 검사의 "제외 주소"를 따로 둔다
const NO_RATE_NEEDED = /(^|\/)(health|healthz|og|robots|sitemap|webhooks?)(\/|\.|$)/i;
const isNoRate = (h: Handler) => NO_RATE_NEEDED.test(h.file.path) || (h.path ? NO_RATE_NEEDED.test(h.path) : false);
// 읽기만 하는 요청은 공개 글 목록처럼 일부러 열어 둔 경우가 많아서, 개인·결제·계정 같은 민감한 데이터를 다룰 때만 로그인 없음을 문제로 본다
const SENSITIVE = /user|member|customer|account|order|invoice|payment|profile|admin|message|e-?mail|phone|address|ssn|card|secret|token|session|private|patient|booking|ticket/i;
const readOnly = (h: Handler) => (h.express ? h.method === 'GET' : h.name === 'GET') && !(h.py ? PY_WRITE : WRITE_OP).test(h.text);
const isPublic = (h: Handler) => PUBLIC_ROUTE.test(h.file.path) || (h.path ? PUBLIC_ROUTE.test(h.path) : false);
const handlers = (ctx: CodeContext) => handlersOf(ctx, isDocOrTest);
const where = (h: Handler, msg: string) => `${h.file.path}:${h.line}  →  ${h.name}: ${msg}`;
const middlewareText = (ctx: CodeContext) => ctx.files.filter((f) => MIDDLEWARE.test(f.path)).map((f) => f.text).join('\n');

// "비밀 열쇠" 방식의 확인: 요청 머리글의 키(X-Owner-Key 등)를 저장된 값과 비교한다. 로그인은 아니지만 아무나 못 쓰게 막는 장치다.
const HEADER_KEY = /(?:req\.(?:get|header)\(\s*|req\.headers\[\s*|headers\.get\(\s*)['"`]x-[\w-]*(?:key|token|secret)['"`]/i;
const KEY_COMPARE = /timingSafeEqual|\.compare\(|\bverify\w*\(|[!=]==/;
const keyChecked = (text: string) => HEADER_KEY.test(text) && KEY_COMPARE.test(text);

// 로그인 기능이 있는 프로젝트인지: 로그인 확인 코드, 인증 패키지, 로그인·가입 주소 중 하나라도 있으면 "있음".
// 아무것도 없으면 일부러 로그인 없이 만든 서비스(공유 도구 등)일 가능성이 높아서, 모든 주소에 "로그인 확인 없음"을 붙이지 않는다.
const AUTH_PACKAGE = /next-auth|@auth\/|passport|jsonwebtoken|\bjose\b|@clerk|lucia|better-auth|iron-session|express-session|cookie-session|firebase\/auth/;
const LOGIN_PATH = /(^|\/)(login|signin|sign-in|signup|sign-up|register|logout)(\/|\.|$)/i;
export function hasLoginConcept(ctx: CodeContext): boolean {
  if (authInfo(ctx).authFiles.size) return true;
  return ctx.files.some((f) => !isDocOrTest(f.path) && (
    (/(package.json|requirements[^/]*.txt|pyproject.toml)$/.test(f.path) && (AUTH_PACKAGE.test(f.text) || PY_AUTH_PACKAGE.test(f.text))) || LOGIN_PATH.test(f.path) || (isScript(f.path) && STRONG_AUTH.test(f.text)) || (/.py$/i.test(f.path) && PY_AUTH.test(f.text))
  )) || handlers(ctx).some((h) => h.path && LOGIN_PATH.test(h.path));
}

// 요청을 받는 주소(API)가 하나라도 있는지
export const hasApiRoutes = (ctx: CodeContext) => handlers(ctx).length > 0;

function authGuard(ctx: CodeContext) {
  const info = authInfo(ctx);
  const mt = mounts(ctx, (f, id, args) => info.ids(f).has(id.split('.')[0]) || STRONG_AUTH.test(id) || STRONG_AUTH.test(args));
  const mw = AUTH.test(middlewareText(ctx));
  const pyG = pyGuard(ctx);
  return (h: Handler): boolean => {
    if (h.py) return PY_AUTH.test(h.text) || pyG(h);
    if (AUTH.test(h.text) || keyChecked(h.text)) return true;
    if (!h.express && mw) return true; // middleware.ts·proxy.ts가 로그인을 확인하면 Next 라우트 전체가 보호됨
    if (mountGuarded(mt, h)) return true;
    const t = stripStrings(h.text);
    return [...info.ids(h.file)].some((id) => new RegExp(`(?<![\\w$.])${esc(id)}\\b`).test(t));
  };
}

// ── CODE-AUTH-001 ──
export async function authRoutes(ctx: CodeContext): Promise<Issue[]> {
  const guarded = authGuard(ctx);
  // 로그인 기능이 아예 없는 프로젝트는 주소에 관리자·회원·결제 같은 민감한 이름이 있는 것만 본다 (나머지는 일부러 열어 둔 것으로 봄)
  const loginless = !hasLoginConcept(ctx);
  const rows = handlers(ctx).filter((h) => !isPublic(h) && !(h.py && LOGIN_PATH.test(h.path ?? '')) && hasDb(h) && (!readOnly(h) || SENSITIVE.test(h.text)) && !guarded(h)
    && (!loginless || SENSITIVE.test(`${h.path ?? ''} ${h.file.path}`))).map((h) => where(h, '데이터를 읽고 쓰는데 로그인 확인 코드가 보이지 않음'));
  if (!rows.length) return [];
  return [makeIssue('CODE-AUTH-001', [...rows, '※ 로그인 확인을 다른 곳(미들웨어·게이트웨이)에서 한다면 괜찮을 수 있음: 로그아웃 상태로 이 주소를 호출해 보세요'], { confidence: '의심' })];
}

// ── CODE-RATE-001 ──
export async function writeRateLimit(ctx: CodeContext): Promise<Issue[]> {
  const guarded = authGuard(ctx);
  const rateIds = (f: SourceFile) => new Set([...f.text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*\w*(?:rate|limit|throttle|slow)\w*\s*\(/gi)].map((m) => m[1]));
  const mt = mounts(ctx, (f, id, args) => RATE_LIMIT.test(id) || rateIds(f).has(id.split('.')[0]) || RATE_LIB.test(args));
  const mw = RATE_LIMIT.test(middlewareText(ctx));
  const pyAll = pyRateCovered(ctx);
  const rows = handlers(ctx).filter((h) => {
    const write = h.express ? ['POST', 'PUT', 'PATCH', 'DELETE'].includes(h.method!) : /^(POST|PUT|PATCH|DELETE)$/.test(h.name) || (/^\s*['"]use server['"]/m.test(h.file.text) && WRITE_OP.test(h.text));
    if (!write || isNoRate(h)) return false;
    if (!(hasDb(h) || MAIL.test(h.text))) return false;
    if (h.py) { if (pyAll || PY_RATE.test(h.text)) return false; return LOGIN_PATH.test(h.path ?? '') || !guarded(h); } // 로그인 주소는 실패 시 401을 돌려줘도 "무차별 대입"을 막는 횟수 제한이 가장 필요한 곳
    if (RATE_LIMIT.test(h.text) || RATE_LIB.test(h.file.text) || (!h.express && mw) || mountGuarded(mt, h)) return false;
    if (new RegExp(`\\b(?:${[...rateIds(h.file)].map(esc).join('|') || '(?!)'})\\b`).test(h.text)) return false;
    return !guarded(h); // 로그인한 사용자만 쓸 수 있는 API는 익명 도배 위험이 낮아 제외
  }).map((h) => where(h, '로그인 없이 쓰기 요청을 받는데 요청 횟수 제한이 보이지 않음'));
  if (!rows.length) return [];
  return [makeIssue('CODE-RATE-001', [...rows, '※ 배포 플랫폼(방화벽)에서 제한을 걸었다면 괜찮을 수 있음'], { confidence: '의심' })];
}

// ── CODE-IDOR-001 ──
export async function idorRoutes(ctx: CodeContext): Promise<Issue[]> {
  const guarded = authGuard(ctx);
  const rows = handlers(ctx).filter((h) => {
    if (isPublic(h) || !guarded(h)) return false; // 로그인 자체가 없으면 CODE-AUTH-001이 먼저 알림
    const sig = h.text.match(/^[^(]*\(([^)]*)\)/)?.[1] ?? '';
    const useServerFn = /^\s*['"]use server['"]/m.test(h.file.text) && /\b\w*[iI]d\b/.test(sig);
    if (h.py) return PY_ID_PATH.test(h.path ?? '') && PY_ID_QUERY.test(h.text) && !PY_OWNERSHIP.test(h.text);
    return (ID_PARAM.test(h.text) || useServerFn) && ID_QUERY.test(h.text) && !OWNERSHIP.test(h.text);
  }).map((h) => where(h, '주소·인자의 id로 데이터를 찾는데 "내 것인지" 확인하는 코드가 보이지 않음'));
  if (!rows.length) return [];
  return [makeIssue('CODE-IDOR-001', [...rows, '※ 다른 계정으로 로그인해 남의 id를 넣어 보세요: 데이터가 나오면 문제입니다'], { confidence: '의심' })];
}
