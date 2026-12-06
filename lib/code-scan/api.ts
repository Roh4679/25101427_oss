// B-2 코드 스캔 API 검사: 하드코딩 키, .env의 Git 업로드, 공개 변수 속 비밀 값, 로그인 확인 없는 API 라우트,
// 웹훅 서명 검증, LLM 사용량 제한. 문서에 없는 신규 기능이라 feature-tree.txt B-2 설명을 기준으로 만들었다.
// 코드만 보고 판단하는 규칙은 틀릴 수 있어서, 실행 흐름을 따라가야 확실해지는 것은 "의심"으로 낸다.
import type { Issue } from '../types.ts';
import type { CodeContext, SourceFile } from './reader.ts';
import { makeIssue } from '../catalog.ts';
import { findSecrets, maskSecret } from '../secrets.ts';
import { isRouteFile } from './syntax.ts';

const base = (p: string) => p.split('/').pop()!;
const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;

// 진짜 설정 파일(.env, .env.local ...)과 공개용 견본(.env.example ...)
export const isEnvFile = (p: string) => /^\.env(\.[\w.-]+)?$/.test(base(p)) && !isEnvTemplate(p);
const isEnvTemplate = (p: string) => /^\.env\.(example|sample|template|dist|defaults)$/.test(base(p));

// 문서·시험 코드: 예시 키가 흔해서 "의심"으로 낮춘다 (feature-tree 0. 위치 문맥)
export const isDocOrTest = (p: string) =>
  /\.(md|mdx|txt|rst)$/i.test(p) || /(^|\/)(docs?|__tests__|tests?|spec|fixtures?|__mocks__|mocks?|examples?)\//i.test(p) || /\.(test|spec)\.\w+$/.test(p);
const COMMENT_LINE = /^\s*(\/\/|#|\*|\/\*|<!--|--)/;

// ── 하드코딩된 키 ──
// .env 같은 진짜 설정 파일은 키를 두는 올바른 곳이라 여기서 보지 않는다 (Git 업로드 여부는 envFiles가 봄)
export async function hardcodedKeys(ctx: CodeContext): Promise<Issue[]> {
  const sure: string[] = [];
  const maybe: string[] = [];
  for (const f of ctx.files) {
    if (isEnvFile(f.path)) continue;
    for (const hit of findSecrets(f.text)) {
      const line = lineOf(f.text, hit.index);
      const lineText = f.text.split('\n')[line - 1] ?? '';
      if (hit.kind === 'test' && isDocOrTest(f.path)) continue; // 시험 코드·문서 속 테스트 모드 키(sk_test_, pk_test_)는 있어도 되는 곳
      const where = isDocOrTest(f.path) ? ' (문서·시험 코드)' : COMMENT_LINE.test(lineText) ? ' (주석)' : '';
      const row = `${f.path}:${line}  →  ${hit.name}: ${maskSecret(hit.value)}${where}`;
      // 테스트용 키(sk_test_)도 실제 돈은 안 나가서 "의심"으로
      (hit.kind === 'suspect' || hit.kind === 'test' || where ? maybe : sure).push(row);
    }
  }
  const issues: Issue[] = [];
  if (sure.length) issues.push(makeIssue('CODE-KEY-001', sure));
  if (maybe.length) {
    maybe.push('※ 예시 값이거나 공개해도 되는 키일 수 있음: 실제로 쓰는 키라면 폐기하고 .env로 옮기세요');
    issues.push(makeIssue('CODE-KEY-002', maybe, { confidence: '의심' }));
  }
  return issues;
}

// ── .env 파일, 공개 변수 ──
// 브라우저로 공개되는 변수 앞머리
const PUBLIC_PREFIX = /^(NEXT_PUBLIC_|VITE_|REACT_APP_|EXPO_PUBLIC_|PUBLIC_|NUXT_PUBLIC_)/;
// 공개 변수 이름에 들어 있으면 안 되는 단어
const SECRET_NAME = /SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|PASSWD|OPENAI|ANTHROPIC|CLAUDE|GEMINI|GROQ|DATABASE_URL|DB_URL/;
const secretPublicName = (name: string) => PUBLIC_PREFIX.test(name) && SECRET_NAME.test(name);

export async function envFiles(ctx: CodeContext): Promise<Issue[]> {
  const issues: Issue[] = [];

  // 1) 진짜 .env 파일이 Git에 올라갔는지 / .gitignore로 막혀 있는지
  const envs = ctx.files.filter((f) => isEnvFile(f.path) && /^\s*[A-Za-z_]\w*\s*=/m.test(f.text));
  const committed = envs.filter((f) => ctx.tracked?.has(f.path));
  if (committed.length) {
    issues.push(makeIssue('CODE-ENV-001', committed.map((f) => `${f.path}  →  Git이 추적 중 (git ls-files에 있음)`), {
      verifyCmd: `# 수정 후 아래 명령으로 확인 (아무것도 안 나오면 정상)\ngit ls-files | findstr .env    (macOS·Linux: git ls-files | grep .env)`,
    }));
  }
  const exposed: string[] = [];
  for (const f of envs) {
    if (!committed.includes(f) && !(await ctx.isIgnored(f.path))) exposed.push(`${f.path}  →  .gitignore에 없음 (git add . 한 번에 올라감)`);
  }
  if (exposed.length) {
    if (!ctx.tracked) exposed.push('※ Git 저장소가 아니거나 git이 없어서 .gitignore 파일만 보고 판단했습니다');
    issues.push(makeIssue('CODE-ENV-002', exposed));
  }

  // 2) 브라우저로 공개되는 변수에 비밀 값
  const leaks = new Set<string>();
  for (const f of [...envs, ...ctx.files.filter((x) => isEnvTemplate(x.path))]) {
    for (const m of f.text.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*["']?([^\r\n"'#]*)/gm)) {
      const [, name, value] = m;
      if (!PUBLIC_PREFIX.test(name) || !value.trim()) continue;
      const secretValue = findSecrets(value).some((h) => h.kind === 'secret' || h.kind === 'supabase');
      if (secretPublicName(name) || secretValue) {
        leaks.add(`${f.path}:${lineOf(f.text, m.index)}  →  ${name}${secretValue ? ` = ${maskSecret(value.trim())}` : ''}`);
      }
    }
  }
  // 코드에서 그런 이름의 변수를 쓰는 곳 (process.env.NEXT_PUBLIC_..., import.meta.env.VITE_...)
  for (const f of ctx.files) {
    if (isEnvFile(f.path) || isEnvTemplate(f.path)) continue;
    for (const m of f.text.matchAll(/(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]*)/g)) {
      if (secretPublicName(m[1])) leaks.add(`${f.path}:${lineOf(f.text, m.index)}  →  ${m[1]} 사용`);
    }
  }
  if (leaks.size) issues.push(makeIssue('CODE-PUBLIC-001', [...leaks]));
  return issues;
}

// ── API 라우트 ──
// 라우트 파일 판별은 syntax.ts의 isRouteFile (Next.js, 서버 액션, SvelteKit, Nuxt)
const isRoute = isRouteFile;
export const AUTH = /\bauth\(|getServerSession|getSession|getUser\(|currentUser|getToken|verifyToken|jwt\.verify|jwtVerify|requireAuth|withAuth|isAuthenticated|authorization|getAuth|auth\.protect|clerk|status:\s*401|Unauthorized|CRON_SECRET|session|locals\.(user|session|getSession|getUser|safeGetSession)|requireUser|serverSupabaseUser/i;
// 데이터 저장소를 다루는 흔적: Prisma 말고도 mongoose 모델(Post.find), 시퀄라이즈·TypeORM, 커넥션 풀, 키-값 저장소를 같이 본다
export const DB = /prisma\.|supabase|\.from\(|\bdb\.|sql`|\.query\(|findMany|findUnique|findFirst|mongoose|collection\(|drizzle|knex|firestore|getDocs|(?-i:\b[A-Z]\w*\.(?:find\w*|create|insertMany|update\w*|delete\w*|destroy|aggregate|countDocuments|save)\()|\b(?:pool|connection|redis|kv|store|sequelize|getRepository|entityManager)\.\w+\(/i;
// 원래 로그인 없이 열려 있는 주소
export const PUBLIC_ROUTE = /(^|\/)(auth|health|healthz|og|robots|sitemap|webhooks?)(\/|\.|$)/i;
const WEBHOOK_VERIFY = /constructEvent|verifySignature|verifyWebhook|webhooks?\.verify|svix|new Webhook\(|createHmac|timingSafeEqual|validateWebhook|signature/i;
const LLM = /from ['"](openai|@anthropic-ai\/sdk|@google\/generative-ai|@google\/genai|ai|@ai-sdk\/[\w-]+|groq-sdk)['"]|generateText|streamText|chat\.completions\.create|messages\.create|generateContent/;
export const RATE_LIMIT = /ratelimit|rate-limit|rateLimit|limiter|throttle|quota|status:\s*429/i;
// 미들웨어(proxy)에서 한꺼번에 처리하는 경우
export const MIDDLEWARE = /(^|\/)(src\/)?(middleware|proxy)\.(ts|js)$/;

export async function apiRoutes(ctx: CodeContext): Promise<Issue[]> {
  const routes = ctx.files.filter((f) => isRoute(f) && !isDocOrTest(f.path));
  const middleware = ctx.files.filter((f) => MIDDLEWARE.test(f.path)).map((f) => f.text).join('\n');
  const issues: Issue[] = [];

  // 서명 확인 없는 웹훅 (결제 완료 같은 알림을 아무나 보낼 수 있음)
  const hooks = routes.filter((f) => /webhook/i.test(f.path) && !WEBHOOK_VERIFY.test(f.text));
  if (hooks.length) {
    issues.push(makeIssue('CODE-WEBHOOK-001', [
      ...hooks.map((f) => `${f.path}  →  서명 확인 코드(constructEvent, verify, HMAC 등)가 보이지 않음`),
      '※ 다른 파일에서 확인할 수도 있음: 서명 없이 이 주소로 요청을 보내 거절되는지 확인하세요',
    ], { confidence: '의심' }));
  }

  // 사용량 제한 없이 AI를 부르는 라우트
  const llm = RATE_LIMIT.test(middleware) ? [] : routes.filter((f) => LLM.test(f.text) && !RATE_LIMIT.test(f.text));
  if (llm.length) {
    issues.push(makeIssue('CODE-LLM-001', [
      ...llm.map((f) => `${f.path}  →  AI 호출 코드는 있는데 사용량 제한(rate limit) 코드가 보이지 않음`),
      '※ 배포 플랫폼(방화벽)이나 AI 업체 대시보드에서 한도를 걸었다면 괜찮을 수 있음',
    ], { confidence: '의심' }));
  }
  return issues;
}
