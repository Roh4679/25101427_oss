import { jsxAttr, jsxName, lineOf, type Node, parseCode, walk } from "../../scanner/ast.js";
import { attr, findTags, isCodeFile, isHtmlFile, lex, lineIndex } from "../../scanner/source.js";
import type { Detector, Loc } from "../../types.js";

// img_missing_alt (facts.md 5장): <img>, next/image <Image>. alt 속성이 없는 것만 missing (alt=""는 장식 이미지).
// 이미지가 0개면 Fact를 만들지 않는다.
export const imagesDetector: Detector = {
  id: "images",
  detect(ctx) {
    let total = 0;
    const items: Loc[] = [];
    for (const f of ctx.files) {
      if (f.content === undefined || !(isCodeFile(f.path) || isHtmlFile(f.path))) continue;
      // JS·TS는 AST로: {...props}로 넘기면 alt가 있을 수 있어 missing에 넣지 않는다 (T197)
      const ast = isCodeFile(f.path) ? parseCode(f.path, f.content) : undefined;
      if (ast) {
        walk(ast, (n) => {
          if (n.type !== "JSXElement" || !["img", "Image"].includes(jsxName(n) ?? "")) return;
          total++;
          const attrs = (n.openingElement as Node).attributes as Node[];
          if (jsxAttr(n, "alt") === undefined && !attrs.some((a) => a.type === "JSXSpreadAttribute")) items.push({ file: f.path, line: lineOf(n) });
        });
        continue;
      }
      const code = isCodeFile(f.path) ? lex(f.content).code : f.content.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
      const line = lineIndex(f.content);
      for (const t of findTags(code, isCodeFile(f.path) ? ["img", "Image"] : ["img"])) {
        total++;
        if (attr(t.attrs, "alt") === undefined) items.push({ file: f.path, line: line(t.start) });
      }
    }
    return total === 0 ? [] : [{ key: "img_missing_alt", value: { total, missing: items.length, items } }];
  },
};
