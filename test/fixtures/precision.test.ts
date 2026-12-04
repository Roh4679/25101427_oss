import { describe, expect, it } from "vitest";
import { measure, type Pair } from "../precision.js";

// 정밀도 계산과 참고 강등 후보 기준 (docs/plans/precision-redesign.md 5장)
const pairs = (id: string, hit: number, miss: number, quiet = 0): Pair[] => [
  ...Array.from({ length: hit }, () => ({ id, actual: "needs_review", expected: "fail" })),
  ...Array.from({ length: miss }, () => ({ id, actual: "fail", expected: "pass" })),
  ...Array.from({ length: quiet }, () => ({ id, actual: "pass", expected: "fail" })), // 놓친 것은 정밀도에 안 들어간다
];

describe("정밀도 측정", () => {
  it("정밀도 = 맞게 걸림 ÷ 걸림, 걸린 게 없으면 null", () => {
    const [a, b] = measure([...pairs("x/a", 3, 1, 5), ...pairs("x/b", 0, 0, 2)], new Set());
    expect(a).toMatchObject({ id: "x/a", flagged: 4, correct: 3, precision: 0.75 });
    expect(b).toMatchObject({ id: "x/b", flagged: 0, precision: null, demote: false });
  });
  it("0.8 미만이면 강등 후보, 단 걸림 10건 미만이면 데이터 부족으로 강등하지 않음", () => {
    expect(measure(pairs("x/a", 7, 3), new Set())[0]).toMatchObject({ precision: 0.7, demote: true });
    expect(measure(pairs("x/a", 5, 4), new Set())[0]).toMatchObject({ flagged: 9, demote: false });
    expect(measure(pairs("x/a", 8, 2), new Set())[0]).toMatchObject({ precision: 0.8, demote: false });
  });
  it("차단 가능 의무는 0.9 기준", () => {
    expect(measure(pairs("x/a", 17, 3), new Set(["x/a"]))[0]).toMatchObject({ precision: 0.85, blockable: true, demote: true });
    expect(measure(pairs("x/a", 17, 3), new Set())[0]).toMatchObject({ demote: false });
  });
});
