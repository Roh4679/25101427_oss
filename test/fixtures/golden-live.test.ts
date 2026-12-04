import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type Browser, launchBrowser, loadLiveTools, type LiveTools } from "../../src/rules/live/browser.js";
import { liveExpectedSchema, runLiveFixture } from "./live-run.js";

// --live 골든 테스트: expected.live.json이 있는 fixture만 (사용자가 확정한 정답지). 브라우저가 없으면 건너뛴다.
const ROOT = join(import.meta.dirname, "../../fixtures/intentional");
const dirs = readdirSync(ROOT)
  .map((n) => join(ROOT, n))
  .filter((d) => existsSync(join(d, "expected.live.json")));

let tools: LiveTools | undefined;
let browser: Browser | undefined;
if (dirs.length > 0) {
  try {
    tools = await loadLiveTools();
    browser = await launchBrowser(tools);
  } catch {
    console.warn("--live 골든 테스트를 건너뜁니다: playwright 또는 브라우저가 없습니다.");
  }
}
afterAll(async () => browser?.close());

for (const dir of dirs) {
  const expected = liveExpectedSchema.parse(JSON.parse(readFileSync(join(dir, "expected.live.json"), "utf8")));
  describe.skipIf(!browser)(`${expected.fixture} (--live)`, () => {
    it("방문한 화면, 의무별 상태, 문제가 나온 화면, 판정·점수가 정답지와 같다", async () => {
      const actual = await runLiveFixture(dir, tools!, browser!, expected.options.region);
      expect([...actual.live_pages].sort()).toEqual([...expected.live_pages].sort());
      expect(actual.results).toEqual(expected.results);
      if (expected.locations) expect(actual.locations).toEqual(expected.locations);
      expect(actual.verdict).toBe(expected.verdict);
      if (expected.blockers) expect([...actual.blockers!].sort()).toEqual([...expected.blockers].sort());
      if (expected.score !== undefined) expect(actual.score).toBe(expected.score);
    }, 180_000);
  });
}

it("--live 정답지 형식이 맞다 (초안 포함)", () => {
  for (const n of readdirSync(ROOT)) {
    for (const f of ["expected.live.json", "expected.live.draft.json"]) {
      const p = join(ROOT, n, f);
      if (existsSync(p)) expect(() => liveExpectedSchema.parse(JSON.parse(readFileSync(p, "utf8"))), p).not.toThrow();
    }
  }
});
