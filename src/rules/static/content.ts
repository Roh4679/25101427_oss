import { attr, findBlocks, findTags, isCodeFile, isHtmlFile, lex, lineIndex, visibleText } from "../../scanner/source.js";
import { isAllTextExcluded } from "../../scanner/text.js";
import type { Detector, Loc, SourceFile } from "../../types.js";

// 버튼 라벨, 후기 컴포넌트 (facts.md 4장). 판단(모호한 문구, 가짜 후기)은 지식 베이스가 한다.

function codeOf(f: SourceFile): string {
  return isCodeFile(f.path) ? lex(f.content!).code : f.content!.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
}

// <button>, input[type=submit|button], role="button"의 라벨. aria-label이 있으면 그것. 라벨 없음은 ""
function buttonsIn(f: SourceFile): ({ label: string } & Loc)[] {
  const code = codeOf(f);
  const line = lineIndex(f.content!);
  const out: ({ label: string } & Loc)[] = [];
  const label = (attrs: string, inner: string) => {
    const aria = attr(attrs, "aria-label");
    return aria !== undefined && !aria.startsWith("{") ? aria : visibleText(inner);
  };
  for (const b of findBlocks(code, "button")) {
    const open = findTags(code.slice(b.start), ["button"])[0]!;
    out.push({ label: label(open.attrs, b.inner), file: f.path, line: line(b.start) });
  }
  for (const t of findTags(code, ["input"])) {
    const type = (attr(t.attrs, "type") ?? "").toLowerCase();
    if (type === "submit" || type === "button") out.push({ label: attr(t.attrs, "value") ?? attr(t.attrs, "aria-label") ?? "", file: f.path, line: line(t.start) });
  }
  for (const m of code.matchAll(/<(\w+)\b((?:[^>{]|\{[^}]*\})*?\brole\s*=\s*["']button["'](?:[^>{]|\{[^}]*\})*)>([\s\S]*?)<\/\1>/g)) {
    if (m[1] === "button") continue;
    out.push({ label: label(m[2]!, m[3]!), file: f.path, line: line(m.index) });
  }
  return out;
}

const REVIEW_NAME = /review|testimonial|후기/i;
// 이름 + (별점 또는 본문) 필드를 가진 객체
const REVIEW_OBJECT = /\{[^{}]*\b(?:name|author|user|nickname)\s*:[^{}]*\b(?:rating|stars?|score|content|text|body|comment|review)\s*:[^{}]*\}|\{[^{}]*\b(?:rating|stars?|score|content|text|body|comment|review)\s*:[^{}]*\b(?:name|author|user|nickname)\s*:[^{}]*\}/g;

function reviewsIn(f: SourceFile): { components: Loc[]; hardcoded: ({ count: number } & Loc)[] } {
  const code = codeOf(f);
  const line = lineIndex(f.content!);
  const components = [...code.matchAll(/\b(?:function|const|class)\s+([A-Z]\w*)/g)]
    .filter((m) => REVIEW_NAME.test(m[1]!))
    .map((m) => ({ file: f.path, line: line(m.index) }));
  if (components.length === 0 && !REVIEW_NAME.test(f.path)) return { components, hardcoded: [] };
  // 배열 리터럴 안의 후기 모양 객체 2개 이상
  const hardcoded = [...code.matchAll(/\[\s*\{[\s\S]*?\}\s*,?\s*\]/g)].flatMap((m) => {
    const count = [...m[0].matchAll(REVIEW_OBJECT)].length;
    return count >= 2 ? [{ count, file: f.path, line: line(m.index) }] : [];
  });
  return { components: components.length > 0 ? components : [{ file: f.path, line: 1 }], hardcoded };
}

export const contentDetector: Detector = {
  id: "content",
  detect(ctx) {
    const files = ctx.files.filter((f) => f.content !== undefined && (isCodeFile(f.path) || isHtmlFile(f.path)) && !isAllTextExcluded(f.path));
    const reviews = files.filter((f) => isCodeFile(f.path)).map(reviewsIn);
    return [
      { key: "buttons", value: files.flatMap(buttonsIn) },
      { key: "review_components", value: reviews.flatMap((r) => r.components) },
      { key: "hardcoded_reviews", value: reviews.flatMap((r) => r.hardcoded) },
    ];
  },
};
