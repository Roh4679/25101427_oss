// A-3 API 검사: Rate Limit 헤더, Next.js 개발 모드 잔재, 인증 없는 API·API 문서, 관리자 페이지, AI 엔드포인트, 소스맵
// 경로: scanner-analysis.md 3-5절 (8)·(11)·(12). 일부 시그니처는 nuclei-templates(MIT)를 참고했다 (THIRD_PARTY_NOTICES.txt).
import type { Issue } from '../types.ts';
import type { UrlContext, Probe } from './engine.ts';
import { corsPaths } from './cors.ts';
import { makeIssue } from '../catalog.ts';
import { isHtmlPage } from '../filters.ts';
import { findSecrets, maskSecret, type SecretKind } from '../secrets.ts';

const pathOf = (url: string) => new URL(url).pathname;
const contentType = (p: Probe) => p.headers.get('content-type') ?? '';
const isJson = (p: Probe) => /json/i.test(contentType(p));

// 속도 제한을 쓰는 서버가 흔히 보내는 헤더 (하나라도 있으면 통과)
const RATE_LIMIT_HEADERS = [
  'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-rate-limit-limit',
  'ratelimit', 'ratelimit-limit', 'ratelimit-policy', 'retry-after',
];

// 문서 3-5절 (4): 연타하지 않고 첫 화면 응답 헤더만 본다.
// 헤더가 없어도 실제로는 막고 있을 수 있어서 항상 "의심"이다. 실제 시험(A-3, 소유권 확인 후)에서 확정한다.
// 횟수 제한이 의미 있는 사이트인지: 서버가 요청을 처리하는 부분(폼, /api 호출)이 보일 때만.
// 글만 보여 주는 정적 사이트는 대입 공격의 대상이 아니라서 "헤더 없음"이 문제가 아니다.
async function hasServerSide(ctx: UrlContext): Promise<boolean> {
  const sources = [ctx.html, ...(await ctx.scripts()).map((s) => s.body)];
  return sources.some((t) => /<form\b|["'`]\/api\/|fetch\(\s*["'`]\/|\baxios\b|\.post\(/i.test(t));
}

// 실제 시험: 같은 주소에 짧은 시간 안에 BURST번 요청해서 429(Too Many Requests)가 나오는지 본다.
// 대상에 부담을 주지 않도록 GET만, 40번만, 5개씩 동시에 보낸다. 소유권 확인을 마친 주소와 localhost만 여기까지 온다.
export const BURST = 40;
async function limitedByBurst(ctx: UrlContext): Promise<{ path: string; limited: boolean; statuses: string }> {
  // 제한이 걸려 있을 가능성이 높은 API 주소를 먼저 시험하고, 없으면 첫 화면으로 한다
  const candidates = (await corsPaths(ctx)).filter((p) => p !== '/');
  const probed = await ctx.probeAll(candidates);
  const path = candidates.find((_, i) => probed[i].exists) ?? '/';
  const res = await ctx.probeAll(Array(BURST).fill(path));
  const limited = res.some((r) => r.status === 429 || (r.status === 503 && r.headers.has('retry-after')));
  const tally = new Map<number, number>();
  for (const r of res) tally.set(r.status, (tally.get(r.status) ?? 0) + 1);
  return { path, limited, statuses: [...tally].map(([s, n]) => `${s || '연결 실패'} ${n}번`).join(', ') };
}

export async function rateLimitHeaders(ctx: UrlContext): Promise<Issue[]> {
  if (RATE_LIMIT_HEADERS.some((h) => ctx.root.headers.has(h))) return [];
  if (!(await hasServerSide(ctx))) return [];
  const burst = await limitedByBurst(ctx);
  if (burst.limited) return []; // 실제로 막는 것이 확인되면 "헤더가 없다"는 의심은 오탐이므로 내지 않는다
  return [
    makeIssue(
      'SEC-RATELIMIT-001',
      [
        `${ctx.target}  →  X-RateLimit-Limit: (헤더 없음)`,
        `${ctx.target}  →  Retry-After: (헤더 없음)`,
        `${new URL(burst.path, ctx.target).href}  →  ${BURST}번 연달아 요청해 봄: ${burst.statuses} (429 없음)`,
        '※ 시험은 40번뿐이라 "더 많이 보내면 막힐" 수 있음. 로그인·API·AI 주소에 속도 제한을 걸었는지 직접 확인하세요',
      ],
      {
        confidence: '의심',
        verifyCmd: `# 수정 후 아래 명령으로 확인 (출력에 ratelimit 또는 retry-after 줄이 보이면 정상, Windows PowerShell에서는 curl 대신 curl.exe)\ncurl -sI ${ctx.target}`,
      },
    ),
  ];
}

// 개발 서버(next dev) 화면에만 있는 흔적. 직접 확인한 Next.js 16 기준이며 webpack 방식의 흔적도 함께 본다.
const NEXT_DEV_MARKERS = [
  /hmr-client/, // Turbopack 개발 서버의 자동 새로고침 스크립트
  /__nextHmrInitialVersion/,
  /react-dom[\w-]*_development/, // 개발용 React
  /\\?"b\\?":\\?"development/, // App Router 빌드 ID (JS 문자열 안에서는 \"b\":\"development\" 꼴)
  /"buildId":"development"/, // Pages Router 빌드 ID
  /\/_next\/webpack-hmr/,
  /\/_next\/static\/development\//, // Next 13~15 개발 서버의 빌드 폴더 이름 (운영 빌드는 빌드 ID 이름의 폴더를 씀)
  /react-refresh/, // 개발 서버 전용 새로고침 런타임
];

// 운영 주소가 개발 모드(next dev)로 떠 있는지. 로컬 주소는 개발 중이 당연하므로 보지 않는다.
export async function nextDevMode(ctx: UrlContext): Promise<Issue[]> {
  if (ctx.local) return [];
  const found = NEXT_DEV_MARKERS.map((re) => ctx.html.match(re)?.[0]).filter((m): m is string => !!m);
  if (!found.length) return [];
  return [makeIssue('ERR-NEXTDEV-001', [`${ctx.target}  →  개발 모드 흔적: ${found.slice(0, 3).join(', ')}`])];
}

// ── 인증 없는 민감 API, API 문서, GraphQL ──
// 문서의 /api/reset은 뺐다: GET만으로 데이터를 지우는 앱이 있을 수 있어서 (사용자 자신의 개발 DB라도 위험)
const DATA_APIS = [
  '/api/users', '/api/user/list', '/api/orders', '/api/payments', '/api/admin',
  '/api/config', '/api/settings', '/api/env', '/api/debug', '/api/logs',
  '/api/test', '/api/fixtures', '/api/health/detail',
];
// 200으로 응답하면서 본문에 "로그인 필요"를 담는 앱도 있다
const AUTH_ERROR = /unauthori[sz]ed|forbidden|not authenticated|login required|invalid token|access denied|로그인/i;
const EMPTY_JSON = /^\s*(\[\s*\]|\{\s*\}|null)\s*$/;
// 개인정보·비밀 값으로 보이는 필드 이름이 있으면 "확실"
const PERSONAL_FIELD = /"(e-?mail|phone|mobile|tel|password|passwd|token|secret|address|birth|card)\w*"\s*:/i;

const API_DOCS = ['/api/docs', '/swagger-ui.html', '/docs', '/openapi.json', '/swagger.json', '/api-docs'];
const API_DOC_SIGNATURE = /"(openapi|swagger)"\s*:\s*"\d|swagger-ui/i;

export async function sensitiveApis(ctx: UrlContext): Promise<Issue[]> {
  const [data, docs, gql] = await Promise.all([
    ctx.probeAll(DATA_APIS),
    ctx.probeAll(API_DOCS),
    // 데이터를 바꾸지 않는 조회 질의 하나만 보낸다
    ctx.probe('/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{__schema{queryType{name}}}' }),
    }),
  ]);
  const issues: Issue[] = [];

  const open = data.filter((p) => p.exists && isJson(p) && !EMPTY_JSON.test(p.body) && !AUTH_ERROR.test(p.body));
  if (open.length) {
    const sure = open.some((p) => PERSONAL_FIELD.test(p.body));
    const evidence = open.map((p) => `${p.url}  →  로그인 없이 200 JSON (${p.len}바이트)${PERSONAL_FIELD.test(p.body) ? ', 개인정보·비밀 필드 포함' : ''}`);
    if (!sure) evidence.push('※ 공개해도 되는 데이터일 수 있음: 로그인한 사람만 봐야 하는 내용인지 확인하세요');
    issues.push(makeIssue('EXP-API-001', evidence, {
      confidence: sure ? '확실' : '의심',
      verifyCmd: `# 수정 후 아래 명령으로 확인 (첫 줄이 401 또는 403이면 정상, Windows PowerShell에서는 curl 대신 curl.exe)\ncurl -s -i ${open[0].url}`,
    }));
  }

  const docHits = docs.filter((p) => p.exists && API_DOC_SIGNATURE.test(p.body));
  if (docHits.length) issues.push(makeIssue('EXP-APIDOCS-001', docHits.map((p) => `${p.url}  →  API 문서(Swagger/OpenAPI) 공개`)));

  if (gql.exists && gql.body.includes('"__schema"')) {
    issues.push(makeIssue('EXP-GRAPHQL-001', [`${gql.url}  →  스키마 조회(introspection) 응답: "${gql.body.slice(0, 60)}"`]));
  }
  return issues;
}

// ── 관리자 페이지 ──
const ADMIN_PATHS = ['/admin', '/dashboard'];

// 화면이 열리고 비밀번호 입력칸이 없으면 의심. 화면을 띄운 뒤 JS로 로그인 여부를 확인하는 앱도 있어서 확실로 보지 않는다.
export async function adminPages(ctx: UrlContext): Promise<Issue[]> {
  const open = (await ctx.probeAll(ADMIN_PATHS)).filter(
    (p) => p.exists && isHtmlPage(contentType(p), p.body) && !/type=["']?password/i.test(p.body),
  );
  if (!open.length) return [];
  const title = (p: Probe) => p.body.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() || '제목 없음';
  return [
    makeIssue(
      'EXP-ADMIN-001',
      [
        ...open.map((p) => `${p.url}  →  로그인 화면 없이 열림 (제목: ${title(p)})`),
        '※ 화면을 띄운 뒤 로그인 여부를 확인하는 앱일 수 있음: 로그아웃 상태로 직접 열어 보세요',
      ],
      { confidence: '의심' },
    ),
  ];
}

// ── AI 엔드포인트 ──
// 문서 3-5절 (12)의 31개 경로. 질문(POST)은 보내지 않는다: 열려 있으면 사용자의 AI 요금이 나가기 때문이다.
const AI_PATHS = [
  '/api/openai', '/api/llm', '/api/ai', '/api/chat', '/api/claude', '/api/generate', '/api/stream', '/api/gpt',
  '/api/completion', '/api/message', '/api/bot', '/api/ask', '/api/assistant', '/api/v2/chat', '/api/copilot', '/api/v1/chat',
  '/api/vertex', '/api/bedrock', '/api/gemini', '/api/huggingface', '/api/query', '/v1/chat/completions', '/v1/completions',
  '/chat/completions', '/api/summarize', '/api/inference', '/api/agent', '/api/predict', '/api/translate', '/api/embed', '/api/embedding',
];
// 직접 띄운 AI 서버 (nuclei-templates 참고): 인증 없이 모델 목록을 주면 누구나 쓸 수 있다
const AI_SERVERS: [string, string, RegExp][] = [
  ['/api/tags', 'Ollama', /"models"\s*:\s*\[/],
  ['/model/info', 'LiteLLM', /"litellm_params"/],
];

export async function aiEndpoints(ctx: UrlContext): Promise<Issue[]> {
  const [routes, servers] = await Promise.all([ctx.probeAll(AI_PATHS), ctx.probeAll(AI_SERVERS.map(([path]) => path))]);
  const issues: Issue[] = [];

  // 405 = GET은 안 되지만 그 주소는 있음 (보통 POST 전용). 모든 /api/ 주소에 405를 주는 서버면 판단하지 않는다.
  const all405 = ctx.baseline.api.status === 405;
  const open = routes.filter((p) => (p.status === 405 && !all405) || (p.exists && isJson(p) && !AUTH_ERROR.test(p.body)));
  if (open.length) {
    issues.push(makeIssue(
      'EXP-AI-001',
      [
        ...open.map((p) => `${p.url}  →  ${p.status}${p.status === 405 ? ' (POST 전용 주소가 있음)' : ' JSON'}, 로그인 요구(401·403) 없음`),
        '※ 주소가 있다는 것만 확인함 (요금이 나가지 않게 질문은 보내지 않음): 로그인·사용량 제한이 걸려 있는지 직접 확인하세요',
      ],
      { confidence: '의심' },
    ));
  }

  const exposed = servers.flatMap((p, i) => {
    const [, name, sig] = AI_SERVERS[i];
    return p.exists && isJson(p) && sig.test(p.body) ? [`${p.url}  →  ${name} 서버가 인증 없이 모델 목록을 돌려줌`] : [];
  });
  if (exposed.length) issues.push(makeIssue('EXP-AI-002', exposed));
  return issues;
}

// ── 소스맵 ──
// 문서 3-5절 (8)의 고정 3경로 + 문서 7장 개선점: 화면이 실제로 불러오는 스크립트를 따라가 sourceMappingURL을 확인
const FIXED_MAPS = ['/_next/static/chunks/main.js.map', '/static/js/main.chunk.js.map', '/js/app.js.map'];
const isSourceMap = (p: Probe) => /^\s*\{/.test(p.body) && p.body.includes('"version"') && p.body.includes('"sources"');

export async function sourceMaps(ctx: UrlContext): Promise<Issue[]> {
  const origin = new URL(ctx.target).origin;
  const evidence: string[] = [];
  const candidates = new Set(FIXED_MAPS);
  for (const js of await ctx.scripts()) {
    const ref = js.body.match(/[#@]\s*sourceMappingURL=(\S+)\s*$/m)?.[1];
    if (ref?.startsWith('data:')) {
      evidence.push(`${js.url}  →  스크립트 안에 소스맵이 통째로 들어 있음`);
      continue;
    }
    const map = new URL(ref ?? `${pathOf(js.url)}.map`, js.url);
    if (map.origin === origin) candidates.add(map.pathname);
  }
  for (const p of await ctx.probeAll([...candidates])) {
    if (p.exists && isSourceMap(p)) evidence.push(`${p.url}  →  소스맵 공개 (원본 소스 코드 복원 가능)`);
  }
  if (!evidence.length) return [];
  // 개발 서버는 소스맵을 주는 게 정상이라, 로컬 주소에서는 확실하지 않다
  if (ctx.local) evidence.push('※ 로컬 주소라서 확실하지 않음: 개발 서버(npm run dev)는 원래 소스맵을 줌. 배포용 빌드(npm run build)에서 다시 확인하세요');
  return [makeIssue('EXP-SOURCEMAP-001', evidence, { confidence: ctx.local ? '의심' : '확실' })];
}

// ── API 키 노출 ──
// 문서 3-5절 (15): 첫 화면 HTML. 문서 7장 개선점: 화면이 불러오는 스크립트(JS 번들)까지.
// 문서 3-5절 (7)의 /config.js, /env.js도 여기서 본다 (파일이 있는 것만으로는 문제 삼지 않고, 안에 비밀 키가 있을 때만).
// 배포된 JS는 주석까지 누구나 볼 수 있으므로, 코드 스캔(B)과 달리 주석 속 키도 노출로 본다.
const CONFIG_SCRIPTS = ['/config.js', '/env.js'];
const KEY_ISSUE: Record<SecretKind, string> = {
  secret: 'EXP-KEY-001',
  test: 'EXP-KEY-002',
  suspect: 'EXP-KEY-003',
  supabase: 'DB-SUPABASE-001',
};

// 화면 + 같은 사이트 스크립트 + /config.js·/env.js 본문 (주소 → 내용). 키 검사와 클라우드 DB 검사가 함께 쓴다
export async function pageSources(ctx: UrlContext): Promise<Map<string, string>> {
  const [scripts, configs] = await Promise.all([ctx.scripts(), ctx.probeAll(CONFIG_SCRIPTS)]);
  const sources = new Map<string, string>([[ctx.target, ctx.html]]);
  for (const p of [...scripts, ...configs]) {
    if (p.exists && !isHtmlPage(contentType(p), p.body)) sources.set(p.url, p.body);
  }
  return sources;
}

export async function apiKeys(ctx: UrlContext): Promise<Issue[]> {
  const sources = await pageSources(ctx);

  const evidence = new Map<SecretKind, Set<string>>();
  for (const [url, text] of sources) {
    for (const hit of findSecrets(text)) {
      if (!evidence.has(hit.kind)) evidence.set(hit.kind, new Set());
      evidence.get(hit.kind)!.add(`${url}  →  ${hit.name}: ${maskSecret(hit.value)}`);
    }
  }
  return [...evidence].map(([kind, lines]) => {
    const list = [...lines];
    if (kind === 'suspect') list.push('※ 키 모양은 맞지만 확실하지 않음: 실제로 쓰는 비밀 키인지, 공개해도 되는 키인지 확인하세요');
    return makeIssue(KEY_ISSUE[kind], list, { confidence: kind === 'suspect' ? '의심' : '확실' });
  });
}

