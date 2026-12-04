import { describe, expect, it } from "vitest";
import { loadDefaultKnowledge } from "../scan.js";
import { buildResults } from "../score/results.js";
import { evaluate } from "../knowledge/evaluate.js";
import { contentDetector } from "../rules/static/content.js";
import { textDetector } from "../rules/static/text.js";
import type { SourceFile } from "../types.js";
import { extractTexts, isAllTextExcluded } from "./text.js";

// 정밀도 재설계 2단계: AST 텍스트 모델 (docs/plans/precision-redesign.md, scoring.md T185~)
const KB = loadDefaultKnowledge();
const file = (path: string, content: string): SourceFile => ({ path, content });
const roles = (path: string, content: string) => extractTexts(file(path, content)).map((t) => `${t.role}:${t.text}`);

// 정적 검사 → 의무 하나의 상태
function statusOf(id: string, files: SourceFile[]): string {
  const facts = [textDetector, contentDetector].flatMap((d) => d.detect({ root: "/", files, mode: "static" }));
  const map = new Map<string, unknown>([["scan_mode", "static"], ...facts.map((f) => [f.key, f.value] as [string, unknown])]);
  const evals = new Map(KB.obligations.map((o) => [o.id, evaluate(o, map, "static", KB.labels)]));
  return buildResults(KB.obligations, evals, {}, "static").results.find((r) => r.id === id)!.status;
}

describe("T185 텍스트 조각의 역할 (AST)", () => {
  it("JSX 글자는 감싼 요소로 역할을 정한다: 제목·버튼·라벨·링크·그 밖의 글자", () => {
    const src = `export const A = () => (<main><h1>환영합니다</h1><p>본문 글자</p><button>가입하기</button><label>이메일 주소</label><a href="/t">이용약관</a></main>);`;
    expect(roles("a.tsx", src)).toEqual(["heading:환영합니다", "text:본문 글자", "button:가입하기", "label:이메일 주소", "link:이용약관"]);
  });
  it("JSX 안의 문자열 식({\"…\"}, 삼항, t(\"…\"))은 보이는 글자, 보이는 속성(alt 등)은 attr", () => {
    const src = `const B = ({ on }) => <div title="안내 문구">{"국내 최고"}{on ? "켜짐 상태" : "꺼짐 상태"}<img alt="대표 이미지" src="/a.png" className="큰 그림" /></div>;`;
    expect(roles("b.tsx", src)).toEqual(["attr:안내 문구", "text:국내 최고", "text:켜짐 상태", "text:꺼짐 상태", "attr:대표 이미지"]);
  });
  it("화면 문구 이름(title·description 등)의 값과 변수는 copy, 그 밖의 문자열은 data", () => {
    const src = [
      `const features = [{ title: "업계 최초 AI", sku: "업계 최초-001" }];`,
      `const heroHeadline = "국내 1위 서비스";`,
      `const STATUS = { top: "업계 1위" };`,
      `if (s === "세계 최고 등급") alert("저장되었습니다 확인");`,
    ].join("\n");
    expect(roles("c.ts", src)).toEqual(["copy:업계 최초 AI", "data:업계 최초-001", "copy:국내 1위 서비스", "data:업계 1위", "data:세계 최고 등급", "copy:저장되었습니다 확인"]);
  });
  it("HTML 마크업 문자열(innerHTML로 넣는 화면)은 이름과 상관없이 copy", () => {
    const src = `const routes = { "#/about": "<h1>소개</h1><p>여행 도우미입니다</p>" }; app.innerHTML = routes[location.hash];`;
    expect(roles("main.js", src)).toEqual(["copy:<h1>소개</h1><p>여행 도우미입니다</p>"]);
  });
  it("주석·타입·import 경로·객체 키는 텍스트가 아니다", () => {
    const src = `// 업계 1위\nimport x from "./업계 1위";\ntype T = "업계 최초 타입";\nconst m = { "세계 1위 키": 1 };`;
    expect(roles("d.ts", src)).toEqual([]);
  });
  it("문법 오류가 있어도 읽을 수 있는 만큼 읽고, .vue·.svelte는 기존 정규식 추출을 쓴다", () => {
    expect(roles("e.tsx", `const A = () => <p>깨진 파일 문구</p>; const = ;`)).toContain("text:깨진 파일 문구");
    expect(roles("f.vue", `<template><p>뷰 문구입니다</p></template>`)).toEqual(["text:뷰 문구입니다"]);
  });
});

describe("T186 광고 문구는 보이는 글자에서만 (visible: true)", () => {
  it("데이터 값(비교값·상태 코드)의 광고 단어 → 통과", () => {
    expect(statusOf("advertising/unsupported-claims", [file("src/a.ts", `const STATUS = { top: "업계 1위" }; if (s === "세계 최고") go();`)])).toBe("pass");
  });
  it("보이는 글자·화면 문구 데이터의 광고 단어 → 확인 필요", () => {
    expect(statusOf("advertising/unsupported-claims", [file("src/h.tsx", `export const H = () => <h1>업계 1위 서비스</h1>;`)])).toBe("needs_review");
    expect(statusOf("advertising/unsupported-claims", [file("src/f.ts", `export const features = [{ title: "업계 최초 AI 비서" }];`)])).toBe("needs_review");
  });
});

describe("T187 버튼 라벨 (AST)", () => {
  const labels = (src: string) => (contentDetector.detect({ root: "/", files: [file("a.tsx", src)], mode: "static" }).find((f) => f.key === "buttons")!.value as { label: string | null }[]).map((b) => b.label);
  it("동적 라벨({label}, {children})은 null (라벨 없음이 아니다), 아이콘뿐이면 ''", () => {
    expect(labels(`const A = ({ label }) => <><button>{label}</button><button><Icon /></button></>;`)).toEqual([null, ""]);
  });
  it("중첩 요소·문자열 식·t(\"…\")의 글자를 모은다, aria-label 우선", () => {
    expect(labels(`const A = () => <><button><span>클릭</span></button><button>{busy ? "처리 중" : "저장"}</button><button>{t("확인")}</button><button aria-label="닫기"><X /></button></>;`)).toEqual([
      "클릭",
      "처리 중 저장",
      "확인",
      "닫기",
    ]);
  });
  it("동적 라벨 버튼은 버튼 문구 의무에 걸리지 않는다", () => {
    expect(statusOf("ux/button-labels", [file("src/a.tsx", `export const A = ({ label }) => <button>{label}</button>;`)])).toBe("pass");
  });
});

describe("T188 스토리북·시드 파일은 화면이 아니다", () => {
  it("*.stories.*, seed 폴더·파일은 all_text·후기·버튼에서 뺀다", () => {
    for (const p of ["src/Reviews.stories.tsx", "seed/reviews.ts", "prisma/seed.ts", "src/seeds/data.js"]) expect(isAllTextExcluded(p), p).toBe(true);
    expect(isAllTextExcluded("src/components/SeedList.tsx")).toBe(false);
  });
  it("스토리북의 하드코딩 후기 → 가짜 후기 의무 N/A", () => {
    const story = file("src/Reviews.stories.tsx", `export const Reviews = () => null; const data = [{ name: "김철수", rating: 5 }, { name: "이영희", rating: 4 }];`);
    expect(statusOf("advertising/fake-reviews", [story])).toBe("na");
  });
  it("후기 배열은 AST로: 이름 + (별점 또는 본문) 객체 2개 이상", () => {
    const f = file("src/Reviews.tsx", `export function Reviews() { const list = [{ author: "김철수", body: "좋아요 정말" }, { author: "이영희", rating: 4, tags: { a: 1 } }]; return null; }`);
    expect(statusOf("advertising/fake-reviews", [f])).toBe("needs_review");
  });
});
