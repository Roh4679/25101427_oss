import { UserError } from "../../config.js";
import type { Browser, LiveTools } from "./browser.js";
import { ACTIVE_KEY, BLUR_ACTIVE, FOCUSABLE_COUNT, MARK_FORMS, PAGE_INFO } from "./page-scripts.js";

// 렌더링 크롤러 (facts.md 7장 렌더링 규칙). 부수효과(브라우저)는 이 파일에만 둔다.
// 같은 origin만, GET으로 열기만 한다. 폼 제출·로그인 시도·반복 요청은 하지 않는다.
// page.evaluate에는 함수를 넘기지 않고 page-scripts.ts의 문자열만 넘긴다 (tsx의 __name 문제).

export const MAX_PAGES = 20;
const TIMEOUT_MS = 15_000;
const SETTLE_MS = 5_000; // SPA가 링크·본문을 그릴 때까지 기다리는 최대 시간
const SKIP_EXT = /\.(?:pdf|zip|png|jpe?g|gif|webp|svg|ico|mp4|mp3|woff2?|css|js|json|xml|txt)$/i;

export type LiveCheck = "axe" | "keyboard";

export interface LivePage {
  url: string; // 요청한 주소
  finalUrl: string;
  status: number; // 0 = 시간 초과·연결 실패
  title: string;
  text: string;
  hasPassword: boolean;
  axe: { id: string; impact: string; nodes: number; targets: string[]; tags: string[] }[];
  contrast: { selector: string; text: string; ratio: number; expected: string }[];
  forms: { total: number; missing: number };
  errors?: { check: LiveCheck; message: string }[]; // 이 페이지에서 실행하지 못한 검사 (다른 검사는 계속한다)
  session?: boolean; // 저장한 로그인 세션으로 방문함 (글자를 리포트에 인용하지 않는다)
}

export interface LiveResult {
  startUrl: string;
  pages: LivePage[];
  firstCookies: { name: string; domain: string }[]; // 첫 페이지를 연 직후, 아무것도 누르기 전 (세션에 있던 쿠키는 뺀다)
  skipped?: string[]; // 위험할 수 있어 방문하지 않은 주소 (services.yaml crawl_skip)
  session?: { createdAt: string }; // 로그인 세션으로 크롤함
}

export interface CrawlSkip {
  words: string[];
  paths: string[];
  queries: string[];
}

export interface CrawlOptions {
  skip?: CrawlSkip;
  storageState?: { cookies: { name: string; domain: string }[]; origins: unknown[] };
  sessionCreatedAt?: string;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 로그아웃·삭제·결제처럼 링크만 열어도 무언가 실행될 수 있는 주소 (주소의 경로·해시·쿼리 또는 링크 글자로 판단)
export function riskyLink(url: string, text: string, skip: CrawlSkip): boolean {
  const u = new URL(url);
  let target = `${u.pathname}${u.hash} ${u.search}`;
  try {
    target = decodeURIComponent(target);
  } catch {
    // 잘못된 % 인코딩은 그대로 비교한다
  }
  target = target.toLowerCase();
  if (skip.paths.some((p) => target.includes(p.toLowerCase()))) return true;
  if ([...u.searchParams.keys()].some((k) => skip.queries.includes(k.toLowerCase()))) return true;
  const label = text.toLowerCase();
  // sign-out·log_out → signout·logout, 링크 글자 "Log out"은 띄어쓰기를 지운 것도 본다
  const hay = [target.replace(/[-_]/g, ""), label.replace(/[-_]/g, ""), label.replace(/[\s\-_]/g, "")];
  return skip.words.some((w) => {
    const word = w.toLowerCase().replace(/[\s\-_]/g, "");
    // 영어는 낱말 앞부분으로 (pay → payments는 건너뛰고 display는 아님), 한글은 띄어쓰기를 무시하고 포함 여부로
    if (/^[a-z]/.test(word)) return hay.some((h) => new RegExp(`(?:^|[^a-z])${escapeRe(word)}`).test(h));
    return hay.some((h) => h.replace(/\s/g, "").includes(word));
  });
}

// 해시 라우트(#/…, #!/…)는 다른 화면이다. 일반 앵커(#section)는 같은 페이지
export const isHashRoute = (hash: string) => /^#!?\//.test(hash) && hash.length > (hash.startsWith("#!") ? 3 : 2);

// 같은 origin의 http(s) 주소만. 해시는 해시 라우트일 때만 남긴다
export function sameOriginUrl(href: string, base: string, origin: string): string | undefined {
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol) || u.origin !== origin || SKIP_EXT.test(u.pathname)) return undefined;
    if (!isHashRoute(u.hash)) u.hash = "";
    return u.toString();
  } catch {
    return undefined;
  }
}

type Page = Awaited<ReturnType<Browser["newPage"]>>;

// Tab만으로 폼의 모든 입력란과 제출 버튼에 닿는지 (입력하거나 제출하지는 않는다)
async function keyboardForms(page: Page): Promise<{ total: number; missing: number }> {
  const forms = (await page.evaluate(MARK_FORMS)) as { keys: string[]; submitKeys: string[] }[];
  if (forms.length === 0) return { total: 0, missing: 0 };
  const focusable = (await page.evaluate(FOCUSABLE_COUNT)) as number;
  const reached = new Set<string>();
  await page.evaluate(BLUR_ACTIVE);
  for (let i = 0; i < Math.min(focusable + 5, 200); i++) {
    await page.keyboard.press("Tab");
    const key = (await page.evaluate(ACTIVE_KEY)) as string | null;
    if (key) reached.add(key);
  }
  const ok = (f: { keys: string[]; submitKeys: string[] }) => f.submitKeys.length > 0 && f.keys.every((k) => reached.has(k));
  return { total: forms.length, missing: forms.filter((f) => !ok(f)).length };
}

const MAX_TARGETS = 3;
const SNIPPET = 20;
// 글자 미리보기: 잘리면 끝에 … (예: 'Rates By Exchange Ra…')
const snippet = (html: string) => {
  const t = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return t.length > SNIPPET ? `${t.slice(0, SNIPPET)}…` : t;
};

async function axeCheck(tools: LiveTools, page: Page): Promise<Pick<LivePage, "axe" | "contrast">> {
  const result = await new tools.AxeBuilder({ page }).analyze();
  const axe = result.violations.map((v) => ({
    id: v.id,
    impact: v.impact ?? "unknown",
    nodes: v.nodes.length,
    targets: v.nodes.slice(0, MAX_TARGETS).map((n) => n.target.join(" ")),
    tags: v.tags,
  }));
  const contrast = result.violations
    .filter((v) => v.id === "color-contrast")
    .flatMap((v) =>
      v.nodes.map((n) => {
        const data = (n.any[0]?.data ?? {}) as { contrastRatio?: number; expectedContrastRatio?: string };
        return { selector: n.target.join(" "), text: snippet(n.html), ratio: Number(data.contrastRatio ?? 0), expected: data.expectedContrastRatio ?? "4.5:1" };
      }),
    );
  return { axe, contrast };
}

const message = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0]! : String(e));

type Link = { href: string; text: string };

async function visit(tools: LiveTools, page: Page, url: string): Promise<{ page: LivePage; links: Link[] }> {
  let status = 0;
  const empty = { title: "", text: "", hasPassword: false, axe: [], contrast: [], forms: { total: 0, missing: 0 } };
  try {
    // 해시만 다른 주소는 같은 문서 안 이동이라 응답이 없다 → 빈 페이지를 거쳐 새로 연다
    if (isHashRoute(new URL(url).hash)) await page.goto("about:blank");
    const res = await page.goto(url, { waitUntil: "load", timeout: TIMEOUT_MS });
    status = res?.status() ?? 0;
  } catch {
    return { page: { url, finalUrl: url, status: 0, ...empty }, links: [] };
  }
  // SPA는 load 뒤에 화면을 그린다: 네트워크가 잠잠해질 때까지 조금 기다린다 (최대 5초)
  await page.waitForLoadState("networkidle", { timeout: SETTLE_MS }).catch(() => undefined);
  const info = (await page.evaluate(PAGE_INFO)) as { title: string; text: string; hasPassword: boolean; links: Link[] };
  const ok = status >= 200 && status < 300;
  const errors: NonNullable<LivePage["errors"]> = [];
  // 검사 하나가 실패해도 그 검사만 "실행하지 못함"으로 남기고 계속한다
  let axe: Pick<LivePage, "axe" | "contrast"> = { axe: [], contrast: [] };
  let forms = { total: 0, missing: 0 };
  if (ok) {
    try {
      axe = await axeCheck(tools, page);
    } catch (e) {
      errors.push({ check: "axe", message: message(e) });
    }
    try {
      forms = await keyboardForms(page);
    } catch (e) {
      errors.push({ check: "keyboard", message: message(e) });
    }
  }
  const p: LivePage = { url, finalUrl: page.url(), status, title: info.title, text: info.text, hasPassword: info.hasPassword, ...axe, forms };
  return { page: errors.length > 0 ? { ...p, errors } : p, links: info.links };
}

// startUrl에서 너비 우선으로 같은 origin 페이지를 최대 20개 연다. extra(설정 파일 pages의 같은 origin 주소)는 먼저 넣는다.
// storageState(저장한 로그인 세션)를 주면 그 쿠키로 연다. skip에 걸리는 주소는 시작 주소 말고는 열지 않는다.
export async function crawl(tools: LiveTools, browser: Browser, startUrl: string, extra: string[] = [], opts: CrawlOptions = {}): Promise<LiveResult> {
  const origin = new URL(startUrl).origin;
  const session = opts.storageState !== undefined;
  const context = await browser.newContext(session ? { storageState: opts.storageState as never } : {});
  const sessionCookies = new Set((opts.storageState?.cookies ?? []).map((c) => `${c.name}|${c.domain}`));
  try {
    const page = await context.newPage();
    const start = sameOriginUrl(startUrl, startUrl, origin)!;
    const seen = new Set([start]);
    const skipped: string[] = [];
    const queue = [start];
    const enqueue = (href: string, base: string, text: string) => {
      const u = sameOriginUrl(href, base, origin);
      if (!u || seen.has(u)) return;
      seen.add(u);
      if (opts.skip && riskyLink(u, text, opts.skip)) skipped.push(u);
      else queue.push(u);
    };
    for (const u of extra) enqueue(u, startUrl, "");
    const pages: LivePage[] = [];
    let firstCookies: LiveResult["firstCookies"] = [];
    while (queue.length > 0 && pages.length < MAX_PAGES) {
      const url = queue.shift()!;
      const { page: visited, links } = await visit(tools, page, url);
      const p = session ? { ...visited, session: true } : visited;
      // 시작 페이지가 열리지 않으면 렌더링 결과가 없는 것이다 → 통과로 두지 않고 오류로 멈춘다
      if (pages.length === 0 && !(p.status >= 200 && p.status < 300))
        throw new UserError(`--live 시작 주소를 열 수 없습니다 (${p.status || "연결 실패·시간 초과"}): ${url}`);
      // 세션에 원래 있던 쿠키는 "동의 전에 생긴 쿠키"가 아니다
      if (pages.length === 0)
        firstCookies = (await context.cookies()).filter((c) => !sessionCookies.has(`${c.name}|${c.domain}`)).map((c) => ({ name: c.name, domain: c.domain }));
      pages.push(p);
      for (const link of links) enqueue(link.href, p.finalUrl, link.text);
    }
    return { startUrl: start, pages, firstCookies, skipped, ...(session ? { session: { createdAt: opts.sessionCreatedAt ?? "" } } : {}) };
  } finally {
    await context.close();
  }
}
