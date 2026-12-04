import { describe, expect, it } from "vitest";
import type { SourceFile } from "../../types.js";
import { patternsDetector } from "./patterns.js";

// dangerouslySetInnerHTML의 __html 출처 (2026-12-05 실사용 오탐, scoring.md T201~T202, 오탐 모음집 fp-003)
const file = (path: string, content: string): SourceFile => ({ path, content });
const hits = (src: string) =>
  (patternsDetector.detect({ root: "/", files: [file("components/ui/x.tsx", src)], mode: "static" })[0]!.value as { kind: string; line: number }[])
    .filter((p) => p.kind === "dangerously_set_inner_html")
    .map((p) => p.line);

// shadcn 차트와 비슷한 가짜 코드: 코드에 고정된 설정으로 만든 CSS
const CHART = `const THEMES = { light: "", dark: ".dark" } as const;
export function ChartStyle({ id, config }: { id: string; config: Record<string, { color?: string; theme?: Record<string, string> }> }) {
  const colorConfig = Object.entries(config).filter(([, c]) => c.theme || c.color);
  if (!colorConfig.length) return null;
  return (
    <style
      dangerouslySetInnerHTML={{
        __html: Object.entries(THEMES)
          .map(([theme, prefix]) => \`\${prefix} [data-chart=\${id}] {\${colorConfig.map(([key, item]) => {
            const color = item.theme?.[theme] || item.color;
            return color ? \`--color-\${key}: \${color};\` : null;
          }).join("\\n")}}\`)
          .join("\\n"),
      }}
    />
  );
}`;

describe("T201 코드에 고정된 CSS·스크립트 → 위험 패턴 아님", () => {
  it("shadcn 차트 모양 (설정 객체로 만든 템플릿 문자열)", () => {
    expect(hits(CHART)).toEqual([]);
  });
  it("테마 초기화 스크립트: 상수 템플릿, 함수 선언.toString(), JSON.stringify(상수)", () => {
    const src = [
      "const themeScript = `(function(){try{var t=localStorage.getItem('theme');document.documentElement.dataset.theme=t||'light'}catch(e){}})()`;",
      "function setTheme() { document.documentElement.classList.add('dark'); }",
      "const SETTINGS = { a: 1 };",
      "export const Head = () => <><script dangerouslySetInnerHTML={{ __html: themeScript }} /><script dangerouslySetInnerHTML={{ __html: `(${setTheme.toString()})()` }} /><script dangerouslySetInnerHTML={{ __html: JSON.stringify(SETTINGS) }} /><style dangerouslySetInnerHTML={{ __html: 'body{margin:0}' }} /></>;",
    ].join("\n");
    expect(hits(src)).toEqual([]);
  });
});

describe("T202 바깥 값이 들어가면 지금처럼 확인 필요", () => {
  it("내용물 이름의 props·속성, useState, fetch 응답, URL 파라미터, 선언을 못 찾은 값", () => {
    const src = [
      "export function Post({ post }) { return <div dangerouslySetInnerHTML={{ __html: post.content }} />; }",
      "export function A() { const [html, setHtml] = useState(''); return <div dangerouslySetInnerHTML={{ __html: html }} />; }",
      "export async function B() { const body = await fetch('/api/x').then((r) => r.text()); return <div dangerouslySetInnerHTML={{ __html: body }} />; }",
      "export function C() { const searchParams = useSearchParams(); return <div dangerouslySetInnerHTML={{ __html: searchParams.get('q') }} />; }",
      "export const D = () => <div dangerouslySetInnerHTML={{ __html: x }} />;",
      "export function E({ item }) { return <div dangerouslySetInnerHTML={{ __html: marked(item.description) }} />; }",
    ].join("\n");
    expect(hits(src)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
