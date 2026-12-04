import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cookieMatcher, loadServices } from "../../knowledge/services.js";
import { scan } from "../../scan.js";
import { LOGIN_DANGER, startLoginSite, type TestSite } from "../../../test/live-site/server.js";
import { type Browser, launchBrowser, loadLiveTools, type LiveTools } from "./browser.js";
import { crawl, riskyLink, type LivePage, type LiveResult } from "./crawl.js";
import { liveFacts } from "./facts.js";
import { loadSession, REDACTED, saveSession, SESSION_MAX_DAYS, sessionFile } from "./session.js";

// 로그인 뒤 화면 크롤링 (2026-12-04 사용자 승인, 방법 A). 도구는 비밀번호를 보지 않고, 사람이 로그인한 세션만 다시 쓴다.
const SERVICES = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml"));
const SKIP = SERVICES.crawl_skip;
const TRACKING = cookieMatcher(SERVICES.tracking_cookies);
const CLEAN = join(import.meta.dirname, "../../../fixtures/intentional/clean-app");
const STATE = { cookies: [{ name: "sid", value: "ok", domain: "127.0.0.1", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" as const }], origins: [] };

describe("세션 파일 (사용자 홈 ~/.vibe-signoff/sessions)", () => {
  const home = mkdtempSync(join(tmpdir(), "vs-home-"));

  it("프로젝트 폴더가 아니라 홈 아래, 프로젝트마다 다른 이름 (드라이브 문자 대소문자는 같은 프로젝트)", () => {
    const a = sessionFile("C:/work/my app", home);
    expect(a.startsWith(join(home, ".vibe-signoff", "sessions"))).toBe(true);
    expect(a).toMatch(/my_app-[0-9a-f]{8}\.json$/);
    expect(sessionFile("c:/work/my app", home)).toBe(a);
    expect(sessionFile("C:/other/my app", home)).not.toBe(a);
  });
  it("저장 → 읽기, 7일이 지나면 만료(쓰지 않음), 깨진 파일은 invalid, 없으면 none", () => {
    const file = sessionFile("C:/work/app", home);
    const now = new Date("2026-12-04T00:00:00Z");
    saveSession(file, "http://127.0.0.1:3000", STATE, now);
    expect(loadSession(file, now)).toMatchObject({ status: "ok", session: { origin: "http://127.0.0.1:3000", created_at: now.toISOString(), state: STATE } });
    const later = new Date(now.getTime() + (SESSION_MAX_DAYS + 1) * 86_400_000);
    expect(loadSession(file, later)).toEqual({ status: "expired", createdAt: now.toISOString() });
    writeFileSync(file, "{ 깨짐");
    expect(loadSession(file, now).status).toBe("invalid");
    expect(loadSession(join(home, "none.json"), now).status).toBe("none");
  });
});

describe("위험할 수 있는 링크는 방문하지 않는다 (services.yaml crawl_skip)", () => {
  const base = "http://a.test";
  it.each([
    ["/logout", ""],
    ["/auth/sign-out", ""],
    ["/account/delete", ""],
    ["/me", "Log out"],
    ["/x", "회원 탈퇴"],
    ["/x", "구독취소"],
    ["/settings?action=reset", "설정"],
    ["/api/me", "내 정보"],
    ["/auth/callback?code=1", ""],
    ["/billing", "구독 취소"],
    ["/pay", "Pay now"],
    ["/checkout/1", ""],
    ["/admin/users/approve", ""],
    ["/#/reset", ""],
    ["/x", "초기화"],
  ])("%s '%s' → 건너뜀", (path, text) => expect(riskyLink(base + path, text, SKIP)).toBe(true));
  it("낱말 앞부분으로 비교한다: payments는 건너뛰고(보수적으로), display·repayment는 방문", () => {
    expect(riskyLink(`${base}/payments`, "My payments", SKIP)).toBe(true);
    expect(riskyLink(`${base}/display`, "Display settings", SKIP)).toBe(false);
  });
  it("통과 케이스: 일반 화면", () => {
    const cases: [string, string][] = [["/", "홈"], ["/terms", "이용약관"], ["/#/rates", "환율"], ["/account", "내 계정"], ["/display", "화면 설정"], ["/repayment-info", ""]];
    for (const [p, t] of cases) expect(riskyLink(base + p, t, SKIP), p).toBe(false);
  });
});

const page = (url: string, extra: Partial<LivePage> = {}): LivePage => ({
  url,
  finalUrl: url,
  status: 200,
  title: "",
  text: "본문",
  hasPassword: false,
  axe: [],
  contrast: [],
  forms: { total: 0, missing: 0 },
  ...extra,
});

describe("로그인 화면 글자는 리포트에 인용하지 않는다", () => {
  const live: LiveResult = {
    startUrl: "http://a.test/",
    pages: [
      page("http://a.test/account", {
        session: true,
        text: "홍길동 고객님 업계 1위 서비스",
        contrast: [{ selector: "p", text: "홍길동 고객님의 주문", ratio: 1.6, expected: "4.5:1" }],
      }),
    ],
    firstCookies: [],
    skipped: [],
    session: { createdAt: "2026-12-01T00:00:00.000Z" },
  };

  it("색 대비 미리보기를 가리고, 본문 조각에는 redacted 표시 (판정에는 그대로 쓴다)", () => {
    const { facts, texts } = liveFacts(live, TRACKING);
    expect((facts.find((f) => f.key === "contrast_failures")!.value as { text: string }[])[0]!.text).toBe(REDACTED);
    expect(texts[0]).toMatchObject({ text: "홍길동 고객님 업계 1위 서비스", redacted: true });
  });
  it("리포트: 세션 안내, options.session, 인용 자리에 생략 표시 (광고 표현은 판정은 하되 글자는 가림)", () => {
    const { report, facts } = scan(CLEAN, {}, { network: false, region: "kr" }, undefined, { live });
    expect(report.notes?.join()).toContain("로그인 세션으로 검사했습니다");
    expect(report.notes?.join()).toContain("테스트 계정");
    expect(report.options.session).toBe(true);
    expect(facts.find((f) => f.key === "live_session")?.value).toBe(true);
    const claims = report.results.find((r) => r.id === "advertising/unsupported-claims")!;
    expect(claims.status).not.toBe("pass");
    expect(JSON.stringify(report)).not.toContain("홍길동");
    expect(claims.findings.some((f) => f.detail === REDACTED)).toBe(true);
  });
  it("방문하지 않은 위험 링크는 리포트에 개수와 주소로 알린다 (글자는 빼고 경로만)", () => {
    const { report } = scan(CLEAN, {}, { network: false, region: "kr" }, undefined, { live: { ...live, skipped: ["http://a.test/logout", "http://a.test/api/me?x=1"] } });
    expect(report.notes?.join()).toContain("2개");
    expect(report.notes?.join()).toContain("/logout");
  });
  it("세션 없이 --live면 세션 안내·live_session이 없다", () => {
    const anon = { ...live, pages: [page("http://a.test/")] };
    delete (anon as Partial<LiveResult>).session;
    const { report, facts } = scan(CLEAN, {}, { network: false, region: "kr" }, undefined, { live: anon });
    expect(report.notes).toBeUndefined();
    expect(report.options.session).toBeUndefined();
    expect(facts.find((f) => f.key === "live_session")).toBeUndefined();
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

describe.skipIf(!browser)("저장한 세션으로 크롤 (실제 브라우저)", () => {
  let site: TestSite;
  let withSession: LiveResult;
  let anonymous: LiveResult;
  beforeAll(async () => {
    site = await startLoginSite();
    const state = { ...STATE, cookies: [...STATE.cookies, { ...STATE.cookies[0]!, name: "_ga", value: "GA1.1.1", httpOnly: false }] };
    withSession = await crawl(tools!, browser!, `${site.url}/`, [], { skip: SKIP, storageState: state, sessionCreatedAt: "2026-12-04T00:00:00.000Z" });
    anonymous = await crawl(tools!, browser!, `${site.url}/`, [], { skip: SKIP });
  }, 120_000);
  afterAll(async () => {
    await site?.close();
    await browser?.close();
  });

  it("로그인 뒤 화면(/account, /orders)을 방문하고, 위험한 주소로는 요청을 한 번도 보내지 않는다", () => {
    const paths = withSession.pages.map((p) => new URL(p.url).pathname);
    expect(paths).toEqual(expect.arrayContaining(["/", "/account", "/orders"]));
    expect(withSession.pages.every((p) => p.session)).toBe(true);
    expect(site.requests.filter((r) => LOGIN_DANGER.some((d) => r.startsWith(d)))).toEqual([]);
    expect((withSession.skipped ?? []).map((u) => new URL(u).pathname).sort()).toEqual([...LOGIN_DANGER].sort());
  });
  it("세션에 있던 쿠키(sid, _ga)는 '동의 전 추적 쿠키'로 세지 않는다", () => {
    expect(withSession.firstCookies).toEqual([]);
  });
  it("로그인 화면의 대비 미리보기는 가려진다, 세션 없이는 /account가 로그인 화면으로 돌아간다", () => {
    const contrast = liveFacts(withSession, TRACKING).facts.find((f) => f.key === "contrast_failures")!.value as { text: string }[];
    expect(contrast.length).toBeGreaterThan(0);
    expect(contrast.every((c) => c.text === REDACTED)).toBe(true);
    expect(anonymous.session).toBeUndefined();
    expect(anonymous.pages.some((p) => new URL(p.finalUrl).pathname === "/login")).toBe(true);
    expect(anonymous.pages.some((p) => new URL(p.url).pathname === "/orders")).toBe(false);
  });
});
