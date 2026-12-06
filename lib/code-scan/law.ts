// B-4 코드 스캔 법 검사 (규칙 기반): 비밀번호 암호화, 처리방침 ↔ 코드 대조(수집 항목·외부 서비스), 접속기록
// 문서에 없는 신규 기능이라 feature-tree.txt B-4 설명을 기준으로 만들었다. 사전(lib/dictionaries.ts)은 A-5와 같이 쓴다.
// 법 판단은 "위반 가능성"만 알린다. 코드를 글자로 읽는 방식이라 틀릴 수 있어서 항상 "의심"으로 낸다.
import type { Issue } from '../types.ts';
import type { CodeContext, SourceFile } from './reader.ts';
import { makeIssue } from '../catalog.ts';
import { SERVICES, POLICY_ITEMS, FIELD_KINDS } from '../dictionaries.ts';
import { pyPlainPasswords } from './python.ts';

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;
const strip = (html: string) =>
  html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const isDoc = (p: string) => /\.(md|mdx|txt|rst)$/i.test(p) || /(^|\/)(docs?|__tests__|tests?|spec|fixtures?|__mocks__|mocks?|examples?)\//i.test(p) || /\.(test|spec)\.\w+$/.test(p);
const isEnv = (p: string) => /(^|\/)\.env(\.[\w.-]+)?$/.test(p);
const isCode = (f: SourceFile) => !isDoc(f.path) && !isEnv(f.path);

// ── 처리방침 파일 찾기: 경로에 privacy·개인정보·처리방침이 든 글 파일 중 가장 긴 것 ──
const POLICY_PATH = /privacy|개인정보|처리방침/i;
const POLICY_EXT = /\.(md|mdx|html?|tsx|jsx|txt|vue|svelte|astro)$/i;
function findPolicy(ctx: CodeContext): { path: string; text: string } | undefined {
  return ctx.files
    .filter((f) => POLICY_PATH.test(f.path) && POLICY_EXT.test(f.path) && !/(^|\/)(tests?|__tests__)\//.test(f.path))
    .map((f) => ({ path: f.path, text: strip(f.text) }))
    .filter((p) => p.text.length >= 100)
    .sort((a, b) => b.text.length - a.text.length)[0];
}
// 다른 사이트(노션 등)에 둔 처리방침 링크가 코드에 있는지
const EXTERNAL_POLICY = /href=["']https?:\/\/[^"']*(privacy|개인정보|처리방침)|href=["']https?:\/\/[^"']+["'][^>]*>[^<]*(개인정보|처리방침|privacy)|\[[^\]]*(개인정보|처리방침|privacy)[^\]]*\]\(https?:\/\//i;

// ── 코드가 실제로 받는 개인정보 항목 ──
interface Field { kind: string; label: string; where: string }
const SKIP_TYPES = new Set(['hidden', 'checkbox', 'radio', 'submit', 'button', 'password', 'file']);
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*\\{?\\s*["'\`]([^"'\`]*)["'\`]`, 'i'))?.[1] ?? '';
const USERISH_TABLE = /user|member|profile|customer|account|person|applicant|order|contact|guest|student|patient/i;
const NOT_PERSONAL_NAME = /^(ip|mac|email|web|url)_?addr/i;

function kindOf(names: string[]) {
  return FIELD_KINDS.find((k) => names.some((n) => n && !NOT_PERSONAL_NAME.test(n) && k.field.test(n)));
}

function collectedFields(ctx: CodeContext): Field[] {
  const found = new Map<string, Field>();
  const add = (kind: { kind: string; label: string } | undefined, where: string) => {
    if (kind && !found.has(kind.kind)) found.set(kind.kind, { kind: kind.kind, label: kind.label, where });
  };
  for (const f of ctx.files) {
    if (isDoc(f.path) || isEnv(f.path)) continue;
    // 입력칸: 화면 파일의 <input ...>
    if (/\.(tsx|jsx|html?|vue|svelte|astro)$/i.test(f.path)) {
      for (const m of f.text.matchAll(/<(?:input|Input|TextField|TextInput)\b[^>]*>/g)) {
        const type = attr(m[0], 'type').toLowerCase();
        if (SKIP_TYPES.has(type)) continue;
        add(kindOf([attr(m[0], 'name'), attr(m[0], 'id'), attr(m[0], 'autoComplete'), attr(m[0], 'autocomplete'), type]), `${f.path}:${lineOf(f.text, m.index ?? 0)}  입력칸 ${attr(m[0], 'name') || type}`);
      }
    }
    // DB 테이블 컬럼: SQL의 create table, Prisma의 model (사용자 정보로 보이는 테이블만)
    if (/\.sql$/i.test(f.path)) {
      for (const t of f.text.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?(\w+)"?\.)?"?(\w+)"?\s*\(([\s\S]*?)\)\s*;/gi)) {
        if (t[1] && t[1] !== 'public') continue; // auth·storage 같은 내부 스키마는 제외
        if (!USERISH_TABLE.test(t[2])) continue;
        for (const c of t[3].matchAll(/(?:^|,)\s*"?(\w+)"?\s+(?:text|varchar|character|char|citext|date|timestamp\w*)/gi)) {
          add(kindOf([c[1]]), `${f.path}:${lineOf(f.text, t.index ?? 0)}  테이블 ${t[2]}.${c[1]}`);
        }
      }
    }
    if (/\.prisma$/i.test(f.path)) {
      for (const t of f.text.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
        if (!USERISH_TABLE.test(t[1])) continue;
        for (const c of t[2].matchAll(/^\s*(\w+)\s+(?:String|DateTime)/gm)) {
          add(kindOf([c[1]]), `${f.path}:${lineOf(f.text, t.index ?? 0)}  모델 ${t[1]}.${c[1]}`);
        }
      }
    }
  }
  return [...found.values()];
}

// ── 쓰이는 외부 서비스: package.json의 패키지 + 코드에 적힌 서비스 주소 ──
const PACKAGE_SERVICE: [RegExp, string][] = [
  [/^openai$/, 'OpenAI'], [/^@anthropic-ai\//, 'Anthropic'], [/^@google\/(generative-ai|genai)$/, 'Google Gemini'],
  [/^(react-ga4?|ga-gtag|@next\/third-parties)$/, 'Google Analytics'], [/^react-facebook-pixel$/, 'Meta(Facebook) 픽셀'],
  [/^(react-)?hotjar/, 'Hotjar'], [/^@sentry\//, 'Sentry'], [/^(stripe|@stripe\/)/, 'Stripe'],
  [/^@tosspayments\//, '토스페이먼츠'], [/^@supabase\//, 'Supabase'], [/^(firebase|firebase-admin|@firebase\/)/, 'Firebase'],
];
function usedServices(ctx: CodeContext): { name: string; where: string }[] {
  const out = new Map<string, string>();
  // 의존성에 적어만 두고 쓰지 않는 패키지(튜토리얼 흔적)는 개인정보 처리 근거가 아니므로, 소스에서 실제로 불러오는 패키지만 센다
  const imported = new Set<string>();
  for (const f of ctx.files) if (isCode(f)) for (const m of f.text.matchAll(/(?:from\s*|require\(\s*|import\(\s*|import\s+)['"]([^'"]+)['"]/g)) imported.add(m[1]);
  const isImported = (d: string) => [...imported].some((s) => s === d || s.startsWith(`${d}/`));
  for (const f of ctx.files) {
    if (/(^|\/)package\.json$/.test(f.path)) {
      let deps: string[] = [];
      try { const j = JSON.parse(f.text); deps = Object.keys({ ...j.dependencies, ...j.devDependencies }); } catch { /* 깨진 파일은 건너뜀 */ }
      for (const d of deps) for (const [re, name] of PACKAGE_SERVICE) if (re.test(d) && !out.has(name) && isImported(d)) out.set(name, `${f.path}  →  ${d} 패키지 사용`);
    } else if (isCode(f) && /\.(tsx?|jsx?|mjs|cjs|vue|svelte|html?)$/i.test(f.path)) {
      for (const s of SERVICES) if (!out.has(s.name) && s.domains.some((d) => f.text.includes(d))) out.set(s.name, `${f.path}  →  ${s.name} 주소가 코드에 있음`);
    }
  }
  return [...out].map(([name, where]) => ({ name, where }));
}

// ── 비밀번호를 그대로 저장하거나 비교하는 코드 ──
const HASH = /bcrypt|argon2|scrypt|pbkdf2/i;
const AUTH_PROVIDER = /\.auth\.(signUp|signInWith\w*)\(|signUp\(|createUserWithEmailAndPassword|signInWithEmailAndPassword|clerk|NextAuth|betterAuth|auth0/i;
const DB_WRITE = /\b(create|createMany|insert|upsert|update|save)\s*\(|INSERT\s+INTO/i;
const PW_STORE = /\bpassword\s*:\s*(?:await\s+)?(?:req\.body\.password|body\.password|data\.password|input\.password|parsed\.data\.password|formData\.get\(\s*['"]password['"]\s*\)|password\b)/g;
const PW_COMPARE = /\.(?:password|passwd)\s*={2,3}\s*\w|={2,3}\s*\w+\.(?:password|passwd)\b/g;

function plainPasswords(ctx: CodeContext): string[] {
  const evidence: string[] = [];
  for (const f of ctx.files) {
    if (!isCode(f) || !/\.(tsx?|jsx?|mjs|cjs)$/i.test(f.path)) continue;
    if (HASH.test(f.text) || AUTH_PROVIDER.test(f.text)) continue;
    const hit = DB_WRITE.test(f.text) ? [...f.text.matchAll(PW_STORE)][0] : undefined;
    const cmp = [...f.text.matchAll(PW_COMPARE)][0];
    const m = hit ?? cmp;
    if (m) evidence.push(`${f.path}:${lineOf(f.text, m.index ?? 0)}  →  비밀번호를 암호화(bcrypt, argon2 등) 없이 ${hit ? '저장' : '비교'}하는 것으로 보임`);
  }
  return evidence;
}

// 서버 없이 브라우저만으로 도는 화면: 로그인 정보를 localStorage·sessionStorage에 비밀번호 그대로 넣는 코드.
// 비밀번호 변수를 저장소 글자(users[email] = password)에 넣거나 setItem의 값으로 바로 넘기는 모양만 본다.
// 로그인 토큰만 저장하거나(setItem('token', data.token)) fetch 본문에 비밀번호를 실어 보내는 코드는 해당하지 않는다.
const BROWSER_STORE = /(?:local|session)Storage\.setItem\(/;
const BROWSER_PW = /\[[^\]\n]+\]\s*=\s*password\b|(?:local|session)Storage\.setItem\([^)\n]*,\s*[^)\n]*\bpassword\b/;
const ANY_HASH = /bcrypt|argon2|scrypt|pbkdf2|crypto\.subtle|\.digest\(|sha-?256/i;

function browserPasswords(ctx: CodeContext): string[] {
  const evidence: string[] = [];
  for (const f of ctx.files) {
    if (!isCode(f) || !/\.(html?|tsx?|jsx?|mjs|vue|svelte)$/i.test(f.path) || !BROWSER_STORE.test(f.text) || ANY_HASH.test(f.text)) continue;
    const m = f.text.match(BROWSER_PW);
    if (m) evidence.push(`${f.path}:${lineOf(f.text, m.index ?? 0)}  →  비밀번호를 암호화 없이 브라우저 저장소(localStorage)에 저장함. 로그인 확인도 브라우저 안에서만 하므로 누구나 값을 보거나 고칠 수 있음`);
  }
  return evidence;
}

// 서버 코드가 하나도 없는 정적 화면(.html·.css뿐)에는 접속기록을 남길 서버가 없으므로 접속기록 검사를 하지 않는다
function isStaticOnly(ctx: CodeContext): boolean {
  const code = ctx.files.filter(isCode);
  return code.length > 0 && code.every((f) => /\.(html?|css)$/i.test(f.path) && !/\bfetch\(|XMLHttpRequest|axios/.test(f.text));
}

// ── 접속기록(누가 언제 접속·조회했는지)을 남기는 코드 ──
const ACCESS_LOG = /audit_?log|access_?log|login_?(history|log|attempt)|activity_?log|accessLog|auditLog|\bmorgan\b|\bwinston\b|\bpino\b|createLogger/i;

export async function codeLaw(ctx: CodeContext): Promise<Issue[]> {
  const issues: Issue[] = [];
  const fields = collectedFields(ctx);
  const services = usedServices(ctx);
  const plain = [...plainPasswords(ctx), ...pyPlainPasswords(ctx)];
  const inBrowser = browserPasswords(ctx);
  const handlesPersonal = fields.length > 0 || services.length > 0 || plain.length > 0 || inBrowser.length > 0;

  if (inBrowser.length) {
    // 저장소에 비밀번호가 그대로 들어가는 것은 코드만 봐도 분명하므로 "확실"
    issues.push(makeIssue('CODE-PW-001', [...inBrowser, ...plain], { confidence: '확실' }));
  } else if (plain.length) {
    issues.push(makeIssue('CODE-PW-001', [...plain, '※ 다른 파일이나 인증 서비스에서 암호화할 수도 있음: DB에 저장된 값이 해시(긴 알 수 없는 문자열)인지 직접 확인하세요'], { confidence: '의심' }));
  }

  // 처리방침 ↔ 코드 대조
  const policy = findPolicy(ctx);
  if (!policy) {
    const external = ctx.files.some((f) => isCode(f) && EXTERNAL_POLICY.test(f.text));
    if (handlesPersonal && !external) {
      const what = [...fields.map((f) => f.label), ...services.map((s) => `${s.name} 연동`)].join(', ');
      issues.push(makeIssue('LAW-PRIVACY-001', [
        `프로젝트 전체  →  처리방침 파일(privacy, 개인정보, 처리방침이 들어간 이름)을 찾지 못함`,
        `개인정보를 받거나 외부로 보내는 것으로 보임: ${what}`,
        '※ 노션 등 다른 곳에 두고 링크만 걸었거나 CMS에서 불러온다면 오탐일 수 있음',
      ], { confidence: '의심' }));
    }
  } else {
    const missing = POLICY_ITEMS.filter((i) => !i.re.test(policy.text)).map((i) => i.label);
    if (missing.length) {
      issues.push(makeIssue('LAW-PRIVACY-002', [`${policy.path}  →  없는 항목: ${missing.join(', ')}`, '※ 제목 글자만 확인함: 다른 표현으로 적었다면 오탐일 수 있음'], { confidence: '의심' }));
    }
    const notListed = fields.filter((f) => !FIELD_KINDS.find((k) => k.kind === f.kind)!.policy.test(policy.text));
    if (notListed.length) {
      issues.push(makeIssue('LAW-COLLECT-001', notListed.map((f) => `${f.where}  →  ${f.label}을(를) 받지만 처리방침(${policy.path})의 수집 항목에 없음`), { confidence: '의심' }));
    }
    const transfer: string[] = [];
    for (const u of services) {
      const s = SERVICES.find((x) => x.name === u.name)!;
      const named = s.aliases.some((a) => policy.text.toLowerCase().includes(a.toLowerCase()));
      const overseas = /국외|해외|overseas|cross-?border/i.test(policy.text);
      if (!named) transfer.push(`${u.where}  →  ${s.name}(${s.country}) 사용, 처리방침에 이름이 없음`);
      else if (s.foreign && !overseas) transfer.push(`${u.where}  →  ${s.name}(${s.country}) 사용, 처리방침에 국외 이전 내용이 없음`);
    }
    if (transfer.length) issues.push(makeIssue('LAW-TRANSFER-001', transfer, { confidence: '의심' }));
  }

  // 접속기록: 개인정보를 받는 서비스인데 접속기록을 남기는 코드가 없는 경우
  if (fields.length > 0 && !isStaticOnly(ctx) && !ctx.files.some((f) => !isDoc(f.path) && !isEnv(f.path) && ACCESS_LOG.test(f.text))) {
    issues.push(makeIssue('CODE-LOG-001', [
      `프로젝트 전체  →  개인정보를 다루는 코드(${fields.map((f) => f.label).join(', ')})는 있지만, 접속기록(audit·access log, 로그인 기록) 저장 코드를 찾지 못함`,
      '※ 호스팅 업체의 로그나 외부 로그 서비스로 남기고 있다면 괜찮을 수 있음 (보관 기간이 충분한지는 따로 확인)',
    ], { confidence: '의심' }));
  }
  return issues;
}
