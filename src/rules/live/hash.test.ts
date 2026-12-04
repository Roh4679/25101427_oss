import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cookieMatcher, loadServices } from "../../knowledge/services.js";
import { collectFiles } from "../../scanner/files.js";
import { hashRoutes } from "../../scanner/routes/code-routes.js";
import { startStatic, type TestSite } from "../../../test/live-site/server.js";
import { type Browser, launchBrowser, loadLiveTools, type LiveTools } from "./browser.js";
import { crawl, sameOriginUrl, type LiveResult } from "./crawl.js";
import { classifyAxe, liveFacts } from "./facts.js";
import { parseConfig } from "../../config.js";
import { scan } from "../../scan.js";
import { configRoutes } from "../../scanner/routes/index.js";

// 재현 (trip_help_web, 2026-11-29): react-router 없이 해시 라우팅, 버튼으로만 화면을 바꾼다 → 방문 페이지 1개
const FIXTURE = join(import.meta.dirname, "../../../fixtures/intentional/hash-router-app");
const TRACKING = cookieMatcher(loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml")).tracking_cookies);

describe("axe 규칙 분류 (services.yaml axe_rules)", () => {
  const rules = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml")).axe_rules;
  it.each([
    [{ id: "button-name", tags: ["wcag2a", "cat.name-role-value"] }, { level: "wcag", judged: true }],
    [{ id: "color-contrast", tags: ["wcag2aa"] }, { level: "wcag", covered_by: "accessibility/color-contrast", judged: false }],
    [{ id: "image-alt", tags: ["wcag2a"] }, { level: "wcag", covered_by: "accessibility/img-alt", judged: false }],
    [{ id: "region", tags: ["best-practice"] }, { level: "best-practice", judged: false }],
    [{ id: "target-size", tags: ["wcag22aa"] }, { level: "wcag", judged: true }],
  ])("%o → %o", (v, out) => expect(classifyAxe(v, rules)).toEqual(out));
});

describe("해시 라우트", () => {
  it("#/로 시작하는 해시는 다른 페이지, 일반 앵커 #section은 같은 페이지", () => {
    const o = "http://a.test";
    expect(sameOriginUrl("/#/rates", "http://a.test/", o)).toBe("http://a.test/#/rates");
    expect(sameOriginUrl("#!/rates", "http://a.test/", o)).toBe("http://a.test/#!/rates");
    expect(sameOriginUrl("/guide#section", "http://a.test/", o)).toBe("http://a.test/guide");
  });
  it("정적 분석: 코드의 해시 라우트 문자열('#/...', location.hash 비교)", () => {
    expect(hashRoutes(collectFiles(FIXTURE))).toEqual(["/#/rates", "/#/about"]);
  });
});

describe("코드에서 조합한 해시 주소(`#/${name}`) — 버튼은 누르지 않는다", () => {
  const page = (url: string) => ({ url, finalUrl: url, status: 200, title: "", text: "본문", hasPassword: false, axe: [], contrast: [], forms: { total: 0, missing: 0 } });
  const NOTE = "signoff.config.json의 pages.visit에 해시 주소를 직접 적으세요";

  it("--live로 1페이지만 방문했는데 해시 라우팅 흔적이 있으면 리포트에 안내", () => {
    const { report } = scan(FIXTURE, {}, { network: false, region: "kr" }, undefined, { live: { startUrl: "http://a.test/", pages: [page("http://a.test/")], firstCookies: [] } });
    expect(report.notes?.join()).toContain(NOTE);
  });
  it("여러 화면을 방문했거나 해시 흔적이 없으면 안내하지 않는다", () => {
    const two = { startUrl: "http://a.test/", pages: [page("http://a.test/"), page("http://a.test/#/rates")], firstCookies: [] };
    expect(scan(FIXTURE, {}, { network: false, region: "kr" }, undefined, { live: two }).report.notes).toBeUndefined();
    const clean = join(import.meta.dirname, "../../../fixtures/intentional/clean-app");
    const one = { startUrl: "http://a.test/", pages: [page("http://a.test/")], firstCookies: [] };
    expect(scan(clean, {}, { network: false, region: "kr" }, undefined, { live: one }).report.notes).toBeUndefined();
  });
  it("설정 pages.visit에 해시 주소를 적을 수 있고, 판정용 페이지 종류로는 쓰지 않는다", () => {
    const cfg = parseConfig({ pages: { visit: ["/#/plan", "#/rates"], terms: "/terms" } });
    expect(cfg.pages?.visit).toEqual(["/#/plan", "#/rates"]);
    expect(configRoutes(cfg.pages).map((r) => r.kind)).toEqual(["terms"]);
    // 상대 해시("#/rates")도 시작 주소 기준 다른 화면으로 연다
    expect(sameOriginUrl("#/rates", "http://a.test/", "http://a.test")).toBe("http://a.test/#/rates");
    expect(() => parseConfig({ pages: { visit: [] } })).toThrow();
  });
});

let tools: LiveTools | undefined;
let browser: Browser | undefined;
try {
  tools = await loadLiveTools();
  browser = await launchBrowser(tools);
} catch {
  console.warn("렌더링 테스트를 건너뜁니다: playwright 또는 브라우저가 없습니다.");
}

describe.skipIf(!browser)("해시 라우팅 앱 크롤 (실제 브라우저)", () => {
  let site: TestSite;
  let live: LiveResult;
  beforeAll(async () => {
    site = await startStatic(FIXTURE);
    live = await crawl(tools!, browser!, `${site.url}/`, hashRoutes(collectFiles(FIXTURE)));
  }, 120_000);
  afterAll(async () => {
    await site?.close();
    await browser?.close();
  });

  it("해시 화면을 각각 방문하고, 한 화면에만 있는 대비 문제를 잡는다", () => {
    expect(live.pages.map((p) => new URL(p.url).hash)).toEqual(expect.arrayContaining(["", "#/rates", "#/about"]));
    const contrast = liveFacts(live, TRACKING).facts.find((f) => f.key === "contrast_failures")!.value as { url: string; text: string }[];
    expect(contrast.length).toBeGreaterThan(0);
    expect(contrast.every((c) => c.url.endsWith("#/rates"))).toBe(true);
    expect(contrast[0]!.text).toBe("Rates By Exchange Ra…"); // 잘린 미리보기는 … 로 끝난다
  });
});
