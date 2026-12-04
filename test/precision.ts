import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadDefaultKnowledge, scan } from "../src/scan.js";
import { gradeOf } from "../src/score/index.js";
import { prepareFixture } from "./fixtures/prepare.js";

// 의무별 정밀도 (docs/plans/precision-redesign.md 5장). 자연 발생 fixture(fixtures/natural)로만 계산한다.
// 의도적 fixture와 오탐 모음집은 넣지 않는다 (사용자 결정 2026-12-05).

// 참고 강등 기준 (사용자 결정 2026-12-05). 실제 강등은 6단계에서 점수 모델이 한다
export const MIN_FLAGGED = 10;
export const THRESHOLD = { blockable: 0.9, other: 0.8 };

const FLAGGED = new Set(["fail", "needs_review", "partial"]);
export type Pair = { id: string; actual: string; expected: string };
export type Row = { id: string; flagged: number; correct: number; precision: number | null; blockable: boolean; demote: boolean };

// pairs: (의무, 도구 결과, 정답) 쌍. blockable: 차단 가능 의무 id
export function measure(pairs: Pair[], blockable: Set<string>): Row[] {
  const ids = [...new Set(pairs.map((p) => p.id))].sort();
  return ids.map((id) => {
    const flagged = pairs.filter((p) => p.id === id && FLAGGED.has(p.actual));
    const correct = flagged.filter((p) => FLAGGED.has(p.expected)).length;
    const precision = flagged.length > 0 ? correct / flagged.length : null;
    const limit = blockable.has(id) ? THRESHOLD.blockable : THRESHOLD.other;
    // 걸린 건수가 적으면 데이터 부족: 강등하지 않는다
    const demote = precision !== null && flagged.length >= MIN_FLAGGED && precision < limit;
    return { id, flagged: flagged.length, correct, precision, blockable: blockable.has(id), demote };
  });
}

function main() {
  const dir = join(import.meta.dirname, "../fixtures/natural");
  const apps = existsSync(dir) ? readdirSync(dir).filter((n) => existsSync(join(dir, n, "expected.json"))) : [];
  if (apps.length === 0) {
    console.log("자연 발생 fixture(fixtures/natural/*/expected.json)가 없어 정밀도를 계산하지 않았습니다.");
    return;
  }
  const kb = loadDefaultKnowledge();
  // 차단 가능 = 치명 등급 (확실한 실패면 차단)
  const blockable = new Set(kb.obligations.filter((o) => gradeOf(o.factors.L * o.factors.I * o.factors.P) === "critical").map((o) => o.id));
  const pairs: Pair[] = apps.flatMap((name) => {
    const expected = JSON.parse(readFileSync(join(dir, name, "expected.json"), "utf8")) as { options: { mode: string; network: boolean; region: "kr" | "global" }; results: Record<string, string> };
    if (expected.options.mode !== "static") return [];
    const { report } = scan(prepareFixture(join(dir, name)), {}, { network: expected.options.network, region: expected.options.region }, kb);
    return report.results.flatMap((r) => (r.id in expected.results ? [{ id: r.id, actual: r.status, expected: expected.results[r.id]! }] : []));
  });
  console.log(`자연 발생 fixture ${apps.length}개 (정적 모드만)\n`);
  console.log("| 의무 | 걸림 | 맞게 걸림 | 정밀도 | 기준 | 강등 후보 |\n|---|---|---|---|---|---|");
  for (const r of measure(pairs, blockable)) {
    const p = r.precision === null ? "—" : r.precision.toFixed(2);
    const note = r.demote ? "예" : r.flagged < MIN_FLAGGED && r.flagged > 0 ? `데이터 부족(${MIN_FLAGGED}건 미만)` : "";
    console.log(`| ${r.id} | ${r.flagged} | ${r.correct} | ${p} | ${r.blockable ? THRESHOLD.blockable : THRESHOLD.other} | ${note} |`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
