import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadDefaultKnowledge, scan } from "../../src/scan.js";

// 오탐 모음집 회귀 테스트 (test/fp-corpus/cases.yaml). 정밀도 계산에는 쓰지 않는다.
const STATUS = z.enum(["pass", "partial", "needs_review", "fail", "na"]);
const caseSchema = z
  .object({
    id: z.string().regex(/^fp-\d{3}$/),
    date: z.string(),
    source: z.string().min(1),
    kind: z.enum(["false_positive", "missed_block"]),
    obligation: z.string(),
    files: z.record(z.string(), z.string()),
    expect: STATUS,
    open: z.literal(true).optional(),
    fixed: z.string().min(1).optional(), // 고친 단계
  })
  .strict();

const KB = loadDefaultKnowledge();
const cases = z.array(caseSchema).parse(load(readFileSync(join(import.meta.dirname, "../fp-corpus/cases.yaml"), "utf8")));

const statusOf = (c: z.infer<typeof caseSchema>) => {
  const root = mkdtempSync(join(tmpdir(), `vs-${c.id}-`));
  for (const [path, content] of Object.entries(c.files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return scan(root, {}, { network: false, region: "kr" }, KB).report.results.find((r) => r.id === c.obligation)?.status;
};

describe("오탐 모음집", () => {
  it("id가 겹치지 않고, 의무가 지식 베이스에 있다", () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    const ids = new Set(KB.obligations.map((o) => o.id));
    expect(cases.filter((c) => !ids.has(c.obligation)).map((c) => c.id)).toEqual([]);
  });
  for (const c of cases) {
    // 아직 못 고친 사례는 "지금도 틀린다"를 확인한다. 고쳐지면 이 테스트가 실패해 open을 지우라고 알려 준다
    (c.open ? it.fails : it)(`${c.id} ${c.obligation} → ${c.expect}${c.open ? " (아직 못 고침)" : ""}: ${c.source}`, () => {
      expect(statusOf(c)).toBe(c.expect);
    });
  }
});
