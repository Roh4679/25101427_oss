// A-2 헤드리스 브라우저 관찰: 이 컴퓨터에 깔린 Chrome/Edge로 사이트를 한 번 열어, 자바스크립트가 실행된 뒤의 화면(DOM)과 열린 요청을 기록한다.
// 신규 기능 (feature-tree A-2). 브라우저는 따로 내려받지 않고 이미 깔린 것을 쓴다. 못 찾으면 null을 돌려주고 검사는 정적 방식으로 계속한다.
// 안전 규칙: 아무것도 누르거나 입력하지 않는다 / 같은 사이트로 가는 읽기(GET·HEAD) 요청만 보낸다 /
//   다른 사이트(추적 서비스, 광고, 내부망 주소 포함)로 가는 요청은 보내지 않고 막은 채 기록만 한다 / 쿠키·저장소는 매번 비운 새 상태.
import fs from 'node:fs';
import { chromium } from 'playwright-core';

export interface PageRequest { url: string; host: string; blocked: boolean } // url은 쿼리(?...)를 뺀 모양
export interface PageView {
  html: string; // 자바스크립트가 실행된 뒤의 화면
  requests: PageRequest[]; // 화면을 여는 동안 나간(또는 막은) 요청
}
export type ViewGetter = (target: string) => Promise<PageView | null>;

const MAX_REQUESTS = 300;
const MAX_HTML = 2 * 1024 * 1024;
const TOTAL_TIMEOUT_MS = 30_000;

const WIN = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], process.env['LOCALAPPDATA']].filter(Boolean) as string[];
const CANDIDATES = [
  ...WIN.flatMap((d) => [`${d}/Google/Chrome/Application/chrome.exe`, `${d}/Microsoft/Edge/Application/msedge.exe`]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
];

// 깔려 있는 브라우저 실행 파일 위치 (VIBESCAN_BROWSER로 직접 지정할 수도 있음)
export function findBrowser(): string | null {
  const own = process.env.VIBESCAN_BROWSER;
  if (own && fs.existsSync(own)) return own;
  return CANDIDATES.find((p) => fs.existsSync(p)) ?? null;
}

export const realView: ViewGetter = async (target) => {
  const exe = findBrowser();
  if (!exe) return null;
  const origin = new URL(target).origin;
  const requests: PageRequest[] = [];
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const work = (async (): Promise<PageView | null> => {
    browser = await chromium.launch({ executablePath: exe, headless: true, timeout: 15_000 });
    const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', locale: 'ko-KR' });
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const sameSite = u.origin === origin && ['GET', 'HEAD'].includes(req.method());
      if (requests.length < MAX_REQUESTS) requests.push({ url: u.origin + u.pathname, host: u.host, blocked: !sameSite });
      if (sameSite) await route.continue();
      else await route.abort();
    });
    const page = await context.newPage();
    page.on('dialog', (d) => { d.dismiss().catch(() => {}); });
    await page.goto(target, { waitUntil: 'load', timeout: 15_000 });
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {}); // 늦게 뜨는 요청까지 잠깐 기다림
    const html = (await page.content()).slice(0, MAX_HTML);
    return { html, requests };
  })();
  work.catch(() => {}); // 시간이 지나 브라우저를 닫으면 work가 실패로 끝나는데, 그 오류는 무시
  try {
    return await Promise.race([work, new Promise<null>((resolve) => setTimeout(() => resolve(null), TOTAL_TIMEOUT_MS))]);
  } catch {
    return null;
  } finally {
    await browser?.close().catch(() => {});
  }
};
