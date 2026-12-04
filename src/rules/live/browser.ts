import { UserError } from "../../config.js";

// playwright·@axe-core/playwright는 선택 설치(optional peer dependency)다. --live일 때만 불러온다 (cli.md 6장).

export const INSTALL_HINT =
  "--live에는 playwright와 @axe-core/playwright가 필요합니다. `npm i -D playwright @axe-core/playwright` 후 `npx playwright install chromium`을 실행하세요.";
export const BROWSER_HINT =
  "렌더링에 쓸 브라우저를 찾지 못했습니다. Chrome이나 Edge를 설치하거나 `npx playwright install chromium`을 실행하세요 (--browser로 고를 수 있습니다).";

type Playwright = typeof import("playwright");
type AxeModule = typeof import("@axe-core/playwright");
export type Browser = Awaited<ReturnType<Playwright["chromium"]["launch"]>>;

export interface LiveTools {
  playwright: Playwright;
  AxeBuilder: AxeModule["default"];
}

// 패키지 이름은 변수로 넘겨 번들러·타입 검사가 필수 의존성으로 보지 않게 한다
export async function loadLiveTools(importer: (name: string) => Promise<unknown> = (n) => import(n)): Promise<LiveTools> {
  try {
    const playwright = (await importer("playwright")) as Playwright;
    const axe = (await importer("@axe-core/playwright")) as AxeModule;
    return { playwright, AxeBuilder: axe.default };
  } catch {
    throw new UserError(INSTALL_HINT);
  }
}

export type BrowserName = "chrome" | "msedge" | "chromium";
// 설치된 Chrome → Edge (Playwright channel) → Playwright가 받은 Chromium (cli.md 6장)
export const BROWSER_ORDER: BrowserName[] = ["chrome", "msedge", "chromium"];
const LABEL: Record<BrowserName, string> = { chrome: "Chrome", msedge: "Edge", chromium: "Playwright Chromium" };

// preferred를 주면(--browser) 그것만 쓴다. 실패하면 그 브라우저의 설치 안내.
// headless: false는 login 명령용 (사람이 직접 로그인하는 보이는 창)
export async function launchBrowser(tools: LiveTools, preferred?: BrowserName, headless = true): Promise<Browser> {
  for (const name of preferred ? [preferred] : BROWSER_ORDER) {
    try {
      return await tools.playwright.chromium.launch({ headless, ...(name === "chromium" ? {} : { channel: name }) });
    } catch {
      // 다음 후보
    }
  }
  throw new UserError(preferred ? `${LABEL[preferred]}을(를) 실행하지 못했습니다. ${BROWSER_HINT}` : BROWSER_HINT);
}
