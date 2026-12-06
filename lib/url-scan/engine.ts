// URL 스캔 엔진 (feature-tree A-1 URL 검증, A-2 엔진)
import { corsCheck, cookieCheck } from './cors.ts';
import { createHash } from 'node:crypto';
import type { Issue, ScanResult } from '../types.ts';
import { score } from '../score.ts';
import { securityHeaders, errorPage, requestId } from './basic.ts';
import { rateLimitHeaders, nextDevMode, sensitiveApis, adminPages, aiEndpoints, sourceMaps, apiKeys } from './api.ts';
import { sensitiveFiles, dbAdminTools } from './db.ts';
import { cloudDb } from './cloud.ts';
import { realView, type PageView, type ViewGetter } from './browser.ts';
import { lawChecks } from './law.ts';
import { headerQuality, httpsCheck, realTls, type TlsInfo } from './quality.ts';
import { detectPlatform } from './platform.ts';
import { isPublicHostname } from '../owner.ts';

export const UA = 'VibeScan/0.1';
const TIMEOUT_MS = 5000;
const MAX_BODY = 64 * 1024; // 본문은 앞 64KB만 읽는다 (큰 백업 파일을 통째로 받지 않게)
const MAX_SCRIPT_BODY = 2 * 1024 * 1024; // 스크립트는 2MB까지 (키와 sourceMappingURL이 큰 번들 끝에 있을 수 있음)
const MAX_SCRIPTS = 20; // 화면이 불러오는 같은 사이트 스크립트 중 앞 20개만
const CONCURRENCY = 5; // 경로 대입 검사에서 동시에 보내는 요청 수 (문서 7장: 모듈 안 4~5개)

export type Getter = (url: string, init?: RequestInit) => Promise<Response>;

// 응답 하나를 비교하기 쉽게 요약한 것
export interface Snap {
  url: string;
  status: number;
  headers: Headers;
  body: string;
  len: number;
  hash: string;
}
// 경로 하나를 요청한 결과 + 기준선과 비교해 "정말 있는지" (status 0 = 연결 실패·시간 초과)
export type Probe = Snap & { exists: boolean };

// 검사 모듈이 받는 재료
export interface UrlContext {
  target: string;
  local: boolean; // 내 컴퓨터 주소(localhost)인지
  root: Response; // 첫 화면 응답
  html: string; // 첫 화면 본문
  get: Getter; // 추가 요청용
  // 404 기준선: 없는 주소를 일부러 요청한 결과. page는 일반 경로, api는 /api/ 경로용
  baseline: { page: Snap; api: Snap };
  // 경로 하나를 요청해서, 기준선과 비교해 "정말 있는지"까지 판정해 준다 (3단계 경로 대입 검사용)
  probe: (path: string, init?: RequestInit) => Promise<Probe>;
  // 여러 경로를 동시에 CONCURRENCY개씩 요청한다
  probeAll: (paths: string[], init?: RequestInit) => Promise<Probe[]>;
  // 첫 화면이 불러오는 같은 사이트 스크립트들 (외부 CDN은 요청하지 않음). 한 번만 받고 여러 모듈이 나눠 씀
  scripts: () => Promise<Probe[]>;
  // HTTPS 인증서 정보 (https 주소만). 시험에서는 가짜 값으로 바꿔 끼운다
  tls: () => Promise<TlsInfo | null>;
  // 대상 사이트가 아닌 외부 서비스(Supabase, Firebase 등)로 보내는 요청용. 시험에서는 가짜로 바꿔 끼워 진짜 외부 서버에 접속하지 않는다
  ext: Getter;
  // 브라우저로 한 번 열어 본 화면(자바스크립트 실행 후)과 요청. 브라우저가 없거나 실패하면 null. 한 번만 열고 여러 모듈이 나눠 씀
  view: () => Promise<PageView | null>;
  // 같은 사이트의 다른 주소(처리방침 페이지 등)를 브라우저로 열어 본 화면. 주소마다 한 번만, 최대 3곳
  viewAt: (url: string) => Promise<PageView | null>;
  // view()를 불렀는데 브라우저를 쓰지 못했는지 (결과에 "못 봤다"고 알리려고)
  viewFailed: () => boolean;
}
export type UrlModule = (ctx: UrlContext) => Promise<Issue[]>;

// 검사 모듈을 만들 때마다 여기에 추가한다
const MODULES: UrlModule[] = [
  securityHeaders, errorPage, requestId, // A-6
  rateLimitHeaders, nextDevMode, sensitiveApis, adminPages, aiEndpoints, sourceMaps, apiKeys, corsCheck, cookieCheck, // A-3
  headerQuality, httpsCheck, // A-6 보강
  sensitiveFiles, dbAdminTools, cloudDb, // A-4
  lawChecks, // A-5
];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// 소유권 확인이 필요한 외부 주소일 때 던지는 오류 (화면이 확인 절차를 안내할 수 있게 host를 담음)
export class NeedsVerifyError extends Error {
  host: string;
  constructor(host: string) { super(`${host}은(는) 내 컴퓨터 주소가 아니라서, 내 사이트가 맞는지 먼저 확인해야 합니다.`); this.host = host; }
}

// 입력값을 검사할 주소로 바꾼다. 문제가 있으면 사용자에게 보여 줄 문장으로 오류를 던진다.
// isVerified: 소유권 확인을 마친 외부 주소인지 알려 주는 함수. 없으면 외부 주소는 모두 막는다.
export function normalizeTarget(input: unknown, isVerified?: (host: string) => boolean): string {
  if (typeof input !== 'string' || !input.trim()) throw new Error('검사할 주소를 입력해 주세요.');
  let raw = input.trim();
  if (raw.length > 100) throw new Error('주소는 100자 이하로 입력해 주세요.');
  if (!/^https?:\/\//i.test(raw)) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(raw);
    raw = (local ? 'http://' : 'https://') + raw;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('주소 형식이 올바르지 않습니다.');
  }
  // 외부 주소는 소유권 확인(DNS TXT 또는 .well-known 파일)을 통과한 것만 검사한다. 남의 사이트를 찔러 보지 않기 위해서다.
  if (!LOCAL_HOSTS.has(url.hostname)) {
    if (!isPublicHostname(url.hostname)) throw new Error('외부 주소는 도메인 이름만 검사할 수 있습니다 (IP 주소, 내부망 주소는 불가).');
    if (!isVerified) throw new Error('지금은 내 컴퓨터에서 실행 중인 사이트(localhost)만 검사할 수 있습니다.');
    if (!isVerified(url.hostname)) throw new NeedsVerifyError(url.hostname);
  }
  return url.href;
}

export function get(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { 'User-Agent': UA, ...init.headers },
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, max));
}

async function snapshot(url: string, res: Response, max = MAX_BODY): Promise<Snap> {
  const body = await readCapped(res, max);
  return { url, status: res.status, headers: res.headers, body, len: body.length, hash: createHash('sha1').update(body).digest('hex') };
}

// 기준선과 비교해 경로가 정말 있는지 판정 (문서 3-5절 (6))
// 모든 경로에 200 + 같은 화면을 주는 사이트(SPA)에서 "다 있다"고 오탐하지 않기 위해서다.
export function exists(r: Snap, base: Snap): boolean {
  if (r.status !== 200) return false;
  if (base.status === 200 && (r.hash === base.hash || Math.abs(r.len - base.len) < 50)) return false;
  return true;
}

// 첫 화면과 404 기준선을 받아 검사 재료를 만든다. getter를 바꿔 끼우면 가짜 사이트로도 시험할 수 있다.
export async function buildContext(target: string, getter: Getter = get, tlsGetter: (target: string) => Promise<TlsInfo | null> = realTls, extGetter: Getter = getter, viewGetter: ViewGetter = realView): Promise<UrlContext> {
  const fetchSnap = async (path: string, init?: RequestInit, max?: number) => {
    const url = new URL(path, target).href;
    return snapshot(url, await getter(url, init), max);
  };
  const rand = crypto.randomUUID().slice(0, 8);
  const [root, page, api] = await Promise.all([
    getter(target), // 연결이 안 되면 여기서 오류가 난다
    fetchSnap(`/vibescan-probe-${rand}`),
    fetchSnap(`/api/vibescan-probe-${rand}`),
  ]);
  const html = await root.text();
  const baseline = { page, api };
  // 경로 하나가 실패해도(시간 초과 등) 모듈 전체가 실패하지 않도록 status 0으로 돌려준다
  const probe = async (path: string, init?: RequestInit, max?: number): Promise<Probe> => {
    const url = new URL(path, target).href;
    try {
      let snap = await fetchSnap(path, init, max);
      // 주소 끝에 /만 붙여 달라는 이동(/phpmyadmin → /phpmyadmin/)은 한 번 따라간다. 서버가 주소를 정리하는 흔한 동작이라
      // 따라가지 않으면 "없음"으로 잘못 판단한다. 다른 곳으로 가는 이동은 따라가지 않는다.
      const loc = snap.headers.get('location');
      if ([301, 302, 307, 308].includes(snap.status) && loc) {
        const from = new URL(url);
        const to = new URL(loc, url);
        if (to.origin === from.origin && to.pathname === `${from.pathname}/`) snap = await fetchSnap(to.pathname + to.search, init, max);
      }
      const base = new URL(url).pathname.startsWith('/api/') ? api : page;
      return { ...snap, exists: exists(snap, base) };
    } catch {
      return { url, status: 0, headers: new Headers(), body: '', len: 0, hash: '', exists: false };
    }
  };
  // 여러 경로를 CONCURRENCY개씩 동시에
  const probeAll = async (paths: string[], init?: RequestInit, max?: number) => {
    const out: Probe[] = [];
    let next = 0;
    const worker = async () => {
      while (next < paths.length) {
        const i = next++;
        out[i] = await probe(paths[i], init, max);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, paths.length) }, worker));
    return out;
  };
  const origin = new URL(target).origin;
  const scriptPaths = [...new Set(
    [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)]
      .map((m) => new URL(m[1], target))
      .filter((u) => u.origin === origin)
      .map((u) => u.pathname + u.search),
  )].slice(0, MAX_SCRIPTS);
  let scripts: Promise<Probe[]> | undefined;
  const views = new Map<string, Promise<PageView | null>>();
  let viewFailed = false;
  const viewAt = (url: string) => {
    if (!views.has(url) && (views.size >= 3 || new URL(url).origin !== origin)) return Promise.resolve(null); // 상한 초과·다른 사이트는 열지 않음 (실패로 치지 않음)
    if (!views.has(url)) views.set(url, viewGetter(url).catch(() => null).then((v) => { if (v === null) viewFailed = true; return v; }));
    return views.get(url)!;
  };
  return {
    target,
    local: LOCAL_HOSTS.has(new URL(target).hostname),
    root,
    html,
    get: getter,
    ext: extGetter,
    view: () => viewAt(target),
    viewAt,
    viewFailed: () => viewFailed,
    baseline,
    probe: (path, init) => probe(path, init),
    probeAll: (paths, init) => probeAll(paths, init),
    tls: () => tlsGetter(target),
    scripts: () => (scripts ??= probeAll(scriptPaths, undefined, MAX_SCRIPT_BODY).then((list) => list.filter((p) => p.exists))),
  };
}

// 스캔 한 번: 재료를 만들고 → 모든 모듈을 동시에 돌리고 → 점수를 매긴다 (저장은 하지 않음)
export async function runUrlScan(target: string, getter: Getter = get, tlsGetter?: (target: string) => Promise<TlsInfo | null>, extGetter?: Getter, viewGetter?: ViewGetter): Promise<ScanResult> {
  const ctx = await buildContext(target, getter, tlsGetter, extGetter, viewGetter);

  const settled = await Promise.allSettled(MODULES.map((m) => m(ctx)));
  const issues: Issue[] = [];
  const errors: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') issues.push(...s.value);
    else errors.push(`검사 모듈 ${MODULES[i].name || i} 실패: ${String(s.reason)}`);
  });

  // 호스팅 플랫폼이 헤더를 관리해서 사용자가 못 고치는 경우, 헤더 이슈는 점수에서 뺀다 (문서 3-5절 (1))
  const platform = detectPlatform(ctx.root.headers, new URL(target).hostname);
  if (platform && !platform.fixable) for (const i of issues) if (/^HDRQ?-/.test(i.id)) i.platformControlled = true;

  return {
    scanId: crypto.randomUUID(),
    kind: 'url',
    target,
    scannedAt: new Date().toISOString(),
    ...score(issues),
    issues,
    errors,
    ...(platform ? { platform } : {}),
    ...(ctx.viewFailed() ? { notices: ['브라우저(Chrome·Edge)를 찾지 못했거나 열지 못해, 자바스크립트가 실행된 뒤의 화면은 확인하지 못했습니다. 화면을 자바스크립트로 그리는 사이트의 법 관련 항목은 정확하지 않을 수 있습니다.'] } : {}),
  };
}
