// A-6 기본 보안 검사: 보안 헤더(HDR-001~006), 에러 페이지(ERR-001, ERR-003), Request ID
// 판정 기준은 scanner-analysis.md 3-5절 (1)~(3)을 따른다.
import type { Issue } from '../types.ts';
import type { UrlContext } from './engine.ts';
import { makeIssue } from '../catalog.ts';

const SECURITY_HEADERS = [
  ['HDR-001', 'strict-transport-security'],
  ['HDR-002', 'x-frame-options'],
  ['HDR-003', 'x-content-type-options'],
  ['HDR-004', 'content-security-policy'],
  ['HDR-005', 'referrer-policy'],
  ['HDR-006', 'permissions-policy'],
] as const;

// 운영 주소에서는 배포 플랫폼(Vercel 등)이 자동으로 붙여 주는 경우가 많은 헤더.
// 로컬 주소에서는 없다고 나와도 배포 후엔 생길 수 있으므로 "의심"으로 둔다.
const LOCAL_NOTE = '※ 로컬 주소라서 확실하지 않음: 배포 플랫폼이 자동으로 붙여 줄 수 있으니 배포 주소에서 다시 확인하세요';

const verify = (url: string, header: string) =>
  `# 수정 후 아래 명령으로 확인 (출력에 ${header} 줄이 보이면 정상, Windows PowerShell에서는 curl 대신 curl.exe)\ncurl -sI ${url}`;

// 화면의 <meta> 태그에서 값을 읽는다 (헤더를 못 바꾸는 정적 호스팅에서 쓰는 방법)
const metaAttr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
function metaContent(html: string, key: 'http-equiv' | 'name', value: string): string | undefined {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (metaAttr(m[0], key)?.toLowerCase() === value) return metaAttr(m[0], 'content');
  }
}
// 응답 헤더의 CSP (frame-ancestors는 헤더로만 동작한다)
export const headerCsp = (ctx: UrlContext) => ctx.root.headers.get('content-security-policy') ?? undefined;
// 헤더 또는 <meta>의 CSP
export const effectiveCsp = (ctx: UrlContext) => headerCsp(ctx) ?? metaContent(ctx.html, 'http-equiv', 'content-security-policy');

// 헤더가 "있는 것으로 인정되는" 경우: 같은 보호를 다른 방법으로 해 둔 것도 없는 것으로 보면 오탐이다
function hasProtection(ctx: UrlContext, header: string): boolean {
  const h = ctx.root.headers;
  if (h.has(header)) return true;
  switch (header) {
    case 'x-frame-options': return !!headerCsp(ctx)?.toLowerCase().includes('frame-ancestors'); // CSP가 우선하는 최신 방식
    case 'content-security-policy': return !!effectiveCsp(ctx);
    case 'referrer-policy': return !!metaContent(ctx.html, 'name', 'referrer');
    case 'permissions-policy': return h.has('feature-policy'); // 예전 이름
    default: return false;
  }
}

export async function securityHeaders(ctx: UrlContext): Promise<Issue[]> {
  const local = ctx.local;
  const issues: Issue[] = [];
  for (const [id, header] of SECURITY_HEADERS) {
    if (hasProtection(ctx, header)) continue;
    const evidence = [`${ctx.target}  →  ${header}: (응답 헤더에 없음)`];
    const uncertain = id === 'HDR-001' && local;
    if (uncertain) evidence.push(LOCAL_NOTE);
    issues.push(makeIssue(id, evidence, { confidence: uncertain ? '의심' : '확실', verifyCmd: verify(ctx.target, header) }));
  }
  return issues;
}

const VERSION = /\d+\.\d+/; // "4.17.1", "1.2" 같은 버전 숫자
// 서버·프레임워크가 기본으로 내는 404 문구 [추정, 문서 3-5절 (2)]
// 이 문구들은 프레임워크 고유라서 길이와 상관없이 기본 페이지로 본다
const DEFAULT_404_STRONG = /Cannot (GET|POST|HEAD) \/|This page could not be found|was not found on this server|<center>nginx/i;
// "404 Not Found"는 직접 만든 페이지 제목에도 흔하므로 (오탐 방지),
// 서버 기본 페이지의 특징(짧고 링크가 하나도 없음)까지 맞을 때만 본다
const DEFAULT_404_WEAK = /404 Not Found|^\s*Not Found\s*$/i;
const isDefault404 = (body: string) =>
  DEFAULT_404_STRONG.test(body) || (DEFAULT_404_WEAK.test(body) && body.length < 1000 && !/<a\s/i.test(body));

// 404 기준선을 만들 때 받아 둔 "없는 주소" 응답을 그대로 쓴다
export async function errorPage(ctx: UrlContext): Promise<Issue[]> {
  const { url: probe, status, headers, body } = ctx.baseline.page;
  const issues: Issue[] = [];

  const leaked = (['Server', 'X-Powered-By'] as const)
    .map((h) => [h, headers.get(h)] as const)
    .filter(([, v]) => v && VERSION.test(v));
  if (leaked.length) issues.push(makeIssue('ERR-001', leaked.map(([h, v]) => `${probe}  →  ${h}: ${v}`)));

  if (status === 404 && isDefault404(body)) {
    issues.push(makeIssue('ERR-003', [`${probe}  →  404 기본 오류 페이지: "${body.trim().slice(0, 60)}"`]));
  }
  return issues;
}

// X-Request-ID 말고도 흔히 쓰는 요청 번호 헤더는 있으면 통과
// 서비스마다 이름이 달라서(x-github-request-id, x-nf-request-id, x-amzn-trace-id ...) 이름 목록 대신 꼴로 판단한다
const REQUEST_ID_NAME = /(^|-)(request|req|trace|correlation|transaction)-?id$|^cf-ray$|^x-vercel-id$/i;

export async function requestId(ctx: UrlContext): Promise<Issue[]> {
  if ([...ctx.root.headers.keys()].some((h) => REQUEST_ID_NAME.test(h))) return [];
  const local = ctx.local;
  const evidence = [`${ctx.target}  →  X-Request-ID: (헤더 없음)`];
  if (local) evidence.push(LOCAL_NOTE);
  return [
    makeIssue('ERR-REQUESTID-001', evidence, {
      confidence: local ? '의심' : '확실',
      verifyCmd: verify(ctx.target, 'x-request-id'),
    }),
  ];
}
