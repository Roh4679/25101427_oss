// tsx(=npm run dev)로 실행했을 때의 크롤 경로를 그대로 재현한다.
// tsx는 esbuild keepNames로 함수에 __name()을 끼워 넣는다. 브라우저로 넘기는 코드에 그게 섞이면
// "ReferenceError: __name is not defined"로 멈춘다 (실제 프로젝트에서 발견, 2026-11-29).
import { launchBrowser, loadLiveTools } from "../../src/rules/live/browser.js";
import { crawl } from "../../src/rules/live/crawl.js";
import { startSite } from "./server.js";

const site = await startSite();
const tools = await loadLiveTools();
const browser = await launchBrowser(tools);
try {
  const live = await crawl(tools, browser, `${site.url}/`);
  const first = live.pages[0]!;
  process.stdout.write(JSON.stringify({ pages: live.pages.length, forms: first.forms, errors: first.errors ?? [] }));
} finally {
  await browser.close();
  await site.close();
}
