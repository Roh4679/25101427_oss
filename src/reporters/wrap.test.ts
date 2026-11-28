import { describe, expect, it } from "vitest";
import { displayWidth, wrapLine } from "./wrap.js";

// 재현: 긴 줄을 터미널이 접으면 줄 끝의 공백이 사라져 "곳에있습니다", "아니고법적"처럼 보인다.
// 도구가 단어 경계에서 직접 줄을 나눠 공백이 줄 경계에 걸리지 않게 한다.
describe("wrapLine", () => {
  const message = "  1. [치명] security/secret-exposure — API 키·비밀값이 노출될 수 있는 곳에 있습니다.";
  const disclaimer = "  ※ 이 결과는 자동으로 확인 가능한 항목의 통과 여부이며, 법률 자문이 아니고 법적·보안적 완전성을 보장하지 않습니다.";

  it.each([40, 50, 60])("너비 %i: 모든 줄이 너비 안, 단어는 그대로, 공백이 사라지지 않는다", (width) => {
    for (const line of [message, disclaimer]) {
      const out = wrapLine(line, width);
      expect(out.length).toBeGreaterThan(1);
      for (const l of out) expect(displayWidth(l)).toBeLessThanOrEqual(width);
      // 이어 붙이면(들여쓰기 제거 후 공백 하나로) 원문과 같다 → 공백이 사라진 곳이 없다
      expect(out.map((l) => l.trim()).join(" ")).toBe(line.trim());
      expect(out.join("\n")).not.toMatch(/곳에있습니다|아니고법적/);
    }
  });

  it("이어지는 줄은 원래 들여쓰기 + 2칸", () => {
    const out = wrapLine("    해결: 가나다 라마바 사아자 차카타 파하", 20);
    expect(out[0]!.startsWith("    해결:")).toBe(true);
    for (const l of out.slice(1)) expect(l.startsWith("      ")).toBe(true);
  });

  it("너비보다 긴 단어(URL)는 자르지 않는다, 짧은 줄은 그대로", () => {
    const url = "https://example.com/" + "a".repeat(60);
    expect(wrapLine(`위치: ${url}`, 30)).toEqual(["위치:", `  ${url}`]);
    expect(wrapLine("짧은 줄", 80)).toEqual(["짧은 줄"]);
  });

  // Windows 콘솔: 너비를 꽉 채운 줄은 "자동 줄바꿈된 줄"로 표시돼, 다음 줄과 이어 붙여 보이거나 복사된다.
  // 그러면 다음 줄의 들여쓰기가 줄 가운데에 몰린다 ("3:1 이상)      대비가", "axe-summary,    advertising").
  const asConsoleJoins = (lines: string[], width: number) =>
    lines.reduce<string[]>((rows, l, i) => (i > 0 && displayWidth(lines[i - 1]!) >= width ? [...rows.slice(0, -1), rows.at(-1)! + l] : [...rows, l]), []);

  it.each(Array.from({ length: 41 }, (_, i) => 40 + i))("너비 %i: 어떤 줄도 너비를 꽉 채우지 않아 콘솔이 이어 붙이지 않는다 (재현)", (width) => {
    const lines = [
      "    해결: 본문 글자는 배경과 4.5:1 이상(큰 글자는 3:1 이상) 대비가 나도록 색을 바꾸세요.",
      "  조문 미확인 의무 6개: accessibility/color-contrast, accessibility/keyboard-form, accessibility/axe-summary, advertising/unsupported-claims",
      "  1. [치명] security/secret-exposure — API 키·비밀값이 노출될 수 있는 곳에 있습니다. ※ 참고",
    ].flatMap((l) => wrapLine(l, width));
    for (const l of lines) expect(displayWidth(l)).toBeLessThan(width);
    for (const row of asConsoleJoins(lines, width)) expect(row.trimStart()).not.toMatch(/\S {3,}\S/);
  });

  it("한국어 환경에서 2칸으로 보이는 기호(·, —, ※)는 넉넉히 2칸으로 센다", () => {
    expect(displayWidth("·—※")).toBe(6);
  });

  it("한글은 2칸으로 센다", () => {
    expect(displayWidth("가a")).toBe(3);
  });
});
