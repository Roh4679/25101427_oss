import { describe, expect, it } from "vitest";
import { matchItem, matchPattern, normalize } from "./normalize.js";

describe("normalize (T51~T54)", () => {
  it("공백·NBSP·줄바꿈·대소문자를 없앤다. 영문·숫자 사이 공백만 한 칸 남긴다 (단어 경계, T181)", () => {
    expect(normalize("개인정보  처리\u00a0방침\n")).toBe("개인정보처리방침");
    expect(normalize("Privacy  Policy")).toBe("privacy policy");
    expect(normalize("업계 No. 1 서비스")).toBe("업계no.1서비스");
  });
  it("T54 가운뎃점 앞뒤 공백", () => {
    expect(matchPattern(normalize("교환 · 반품 안내"), "교환·반품")).toBe(true);
  });
  it("T53 '환불 정책' = '환불정책'", () => {
    expect(matchPattern(normalize("환불 정책"), "환불정책")).toBe(true);
  });
  it("NFD로 쓴 한글도 같다", () => {
    expect(normalize("처리방침".normalize("NFD"))).toBe("처리방침");
  });
});

describe("경계 매칭 (T180~T182, 2026-12-05)", () => {
  const hit = (text: string, p: string) => matchPattern(normalize(text), p);
  it("T180 영문·숫자로 끝나는 패턴은 앞뒤가 영문·숫자면 맞지 않는다 (NO.12345 ≠ No.1, fp-001)", () => {
    expect(hit("주문 번호 NO.12345", "No.1")).toBe(false);
    expect(hit("ABNo.1", "No.1")).toBe(false);
    expect(hit("업계 No.1 서비스", "No.1")).toBe(true);
    expect(hit("We are the No.1 app", "No.1")).toBe(true);
    expect(hit("No.1!", "No.1")).toBe(true);
  });
  it("T181 영어 여러 낱말 패턴: 띄어쓰기 수는 무시, 낱말 중간은 아님", () => {
    expect(hit("Delete   my account", "delete my account")).toBe(true);
    expect(hit("Undelete account", "delete account")).toBe(false);
  });
  it("T182 한글 띄어쓰기 정규화와 한글 앞뒤 경계는 그대로 (한글 낱말 경계는 2단계 AST 범위)", () => {
    expect(hit("국외 이전", "국외이전")).toBe(true);
    expect(hit("100%안전합니다", "100% 안전")).toBe(true);
    expect(hit("최고의 서비스", "최고의")).toBe(true);
  });
});

describe("matchItem", () => {
  it("동의어 중 하나라도 맞으면 참", () => {
    expect(matchItem(normalize("이용 목적"), ["처리목적", "이용목적"])).toBe(true);
  });
  it("정규식은 정규화한 텍스트에 적용", () => {
    expect(matchItem(normalize("사업자 123-45-67890"), { regex: String.raw`\d{3}-\d{2}-\d{5}` })).toBe(true);
  });
  it("exact는 전체 일치", () => {
    expect(matchPattern(normalize(" 클릭 "), "클릭", true)).toBe(true);
    expect(matchPattern(normalize("클릭해서 가입"), "클릭", true)).toBe(false);
    expect(matchPattern("", "", true)).toBe(true);
  });
});
