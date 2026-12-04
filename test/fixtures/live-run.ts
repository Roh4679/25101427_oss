import { z } from "zod";
import type { Browser, LiveTools } from "../../src/rules/live/browser.js";
import { crawl } from "../../src/rules/live/crawl.js";
import { scan } from "../../src/scan.js";
import { collectFiles } from "../../src/scanner/files.js";
import { hashRoutes } from "../../src/scanner/routes/code-routes.js";
import { startStatic } from "../live-site/server.js";
import { prepareFixture } from "./prepare.js";

// --live 정답지(expected.live.json) 비교용 실행: fixture를 준비(임시 폴더 + git) → 정적 서버로 내보내기 →
// CLI와 같은 방식으로 크롤(정적 분석으로 찾은 해시 라우트 포함) → 검사

export const liveExpectedSchema = z
  .object({
    fixture: z.string(),
    options: z.object({ mode: z.literal("live"), network: z.boolean(), region: z.enum(["kr", "global"]) }).strict(),
    live_pages: z.array(z.string()), // 방문한 화면 (경로 + 해시 라우트)
    results: z.record(z.string(), z.enum(["pass", "partial", "needs_review", "fail", "na"])),
    locations: z.record(z.string(), z.array(z.string())).optional(), // 의무 id → 문제가 나온 화면
    verdict: z.enum(["ready", "ready_with_fixes", "needs_work", "blocked", "reference"]),
    blockers: z.array(z.string()).optional(),
    score: z.number().int().optional(),
  })
  .strict();
export type LiveExpected = z.infer<typeof liveExpectedSchema>;

const screen = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${/^#!?\//.test(u.hash) ? u.hash : ""}`;
};

export async function runLiveFixture(dir: string, tools: LiveTools, browser: Browser, region: "kr" | "global" = "kr"): Promise<Omit<LiveExpected, "fixture" | "options">> {
  const root = prepareFixture(dir);
  const site = await startStatic(root);
  try {
    const live = await crawl(tools, browser, `${site.url}/`, hashRoutes(collectFiles(root)));
    const { report } = scan(root, {}, { network: false, region }, undefined, { live });
    const locations: Record<string, string[]> = {};
    for (const r of report.results) {
      const urls = [...new Set(r.findings.flatMap((f) => (f.location?.url ? [screen(f.location.url)] : [])))];
      if (urls.length > 0 && r.status !== "pass" && r.status !== "na") locations[r.id] = urls;
    }
    return {
      live_pages: live.pages.map((p) => screen(p.url)),
      results: Object.fromEntries(report.results.map((r) => [r.id, r.status])),
      locations,
      verdict: report.score.verdict,
      blockers: report.score.blockers,
      score: report.score.total,
    };
  } finally {
    await site.close();
  }
}
