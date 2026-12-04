import { attr, findBlocks, findTags, isCodeFile, isHtmlFile, lex, lineIndex, visibleText } from "../../scanner/source.js";
import { jsxAttr, jsxName, lineOf, type Node, parseCode, templateText, walk } from "../../scanner/ast.js";
import { isAllTextExcluded } from "../../scanner/text.js";
import type { Detector, Loc, SourceFile } from "../../types.js";

// 버튼 라벨, 후기 컴포넌트 (facts.md 4장). 판단(모호한 문구, 가짜 후기)은 지식 베이스가 한다.

function codeOf(f: SourceFile): string {
  return isCodeFile(f.path) ? lex(f.content!).code : f.content!.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
}

type Button = { label: string | null } & Loc;

// 버튼 안의 보이는 글자 (AST). 문자열이 하나도 없고 {label} 같은 식만 있으면 동적 라벨 → null
function buttonText(children: Node[]): { parts: string[]; dynamic: boolean } {
  const parts: string[] = [];
  let dynamic = false;
  for (const c of children) {
    if (c.type === "JSXText") {
      const t = (c.value as string).replace(/\s+/g, " ").trim();
      if (t) parts.push(t);
    } else if (c.type === "JSXElement" || c.type === "JSXFragment") {
      const inner = buttonText(c.children as Node[]);
      parts.push(...inner.parts);
      dynamic ||= inner.dynamic;
    } else if (c.type === "JSXExpressionContainer" || c.type === "JSXSpreadChild") {
      const e = c.expression as Node;
      if (e.type === "JSXEmptyExpression") continue;
      const found: string[] = [];
      walk(e, (n, parents) => {
        // 비교값(x === "a")은 글자가 아니다
        if (parents[parents.length - 1]?.type === "BinaryExpression") return;
        if (n.type === "StringLiteral") found.push(n.value as string);
        else if (n.type === "TemplateLiteral") found.push(templateText(n));
      });
      const texts = found.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
      if (texts.length > 0) parts.push(...texts);
      else dynamic = true;
    }
  }
  return { parts, dynamic };
}

// <button>, input[type=submit|button], role="button"의 라벨 (AST). aria-label이 있으면 그것. 아이콘뿐이면 "", 동적 라벨은 null
function buttonsAst(f: SourceFile, ast: Node): Button[] {
  const out: Button[] = [];
  walk(ast, (n) => {
    if (n.type !== "JSXElement") return;
    const name = jsxName(n);
    const type = name === "input" ? (jsxAttr(n, "type") ?? "").toLowerCase() : "";
    const isButton = name === "button" || type === "submit" || type === "button" || jsxAttr(n, "role") === "button";
    if (!isButton) return;
    const aria = jsxAttr(n, "aria-label");
    let label: string | null;
    if (typeof aria === "string") label = aria;
    else if (name === "input") label = jsxAttr(n, "value") ?? (aria === null ? null : "");
    else {
      const t = buttonText(n.children as Node[]);
      label = t.parts.length > 0 ? t.parts.join(" ") : t.dynamic || aria === null ? null : "";
    }
    out.push({ label, file: f.path, line: lineOf(n) });
  });
  return out;
}

// 파서가 읽지 못하는 파일(.vue·.svelte·HTML)의 정규식 추출
// <button>, input[type=submit|button], role="button"의 라벨. aria-label이 있으면 그것. 라벨 없음은 ""
function buttonsIn(f: SourceFile): Button[] {
  const code = codeOf(f);
  const line = lineIndex(f.content!);
  const out: Button[] = [];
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

const NAME_KEY = /^(?:name|author|user|nickname)$/;
const BODY_KEY = /^(?:rating|stars?|score|content|text|body|comment|review)$/;

// 후기 컴포넌트와 하드코딩한 후기 배열 (AST): 이름 + (별점 또는 본문) 필드를 가진 객체가 2개 이상인 배열 리터럴
function reviewsAst(f: SourceFile, ast: Node): { components: Loc[]; hardcoded: ({ count: number } & Loc)[] } {
  const components: Loc[] = [];
  const hardcoded: ({ count: number } & Loc)[] = [];
  walk(ast, (n) => {
    const id = n.type === "FunctionDeclaration" || n.type === "ClassDeclaration" || n.type === "VariableDeclarator" ? (n.id as Node | null) : null;
    const name = id?.type === "Identifier" ? (id.name as string) : undefined;
    if (name && /^[A-Z]/.test(name) && REVIEW_NAME.test(name)) components.push({ file: f.path, line: lineOf(n) });
    if (n.type === "ArrayExpression") {
      const count = (n.elements as (Node | null)[]).filter((el) => {
        if (el?.type !== "ObjectExpression") return false;
        const keys = (el.properties as Node[]).flatMap((p) => (p.type === "ObjectProperty" && (p.key as Node).type === "Identifier" ? [(p.key as Node).name as string] : []));
        return keys.some((k) => NAME_KEY.test(k)) && keys.some((k) => BODY_KEY.test(k));
      }).length;
      if (count >= 2) hardcoded.push({ count, file: f.path, line: lineOf(n) });
    }
  });
  if (components.length === 0 && !REVIEW_NAME.test(f.path)) return { components, hardcoded: [] };
  return { components: components.length > 0 ? components : [{ file: f.path, line: 1 }], hardcoded };
}

function reviewsIn(f: SourceFile): { components: Loc[]; hardcoded: ({ count: number } & Loc)[] } {
  const ast = parseCode(f.path, f.content!);
  if (ast) return reviewsAst(f, ast);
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
      {
        key: "buttons",
        value: files.flatMap((f) => {
          const ast = isCodeFile(f.path) ? parseCode(f.path, f.content!) : undefined;
          return ast ? buttonsAst(f, ast) : buttonsIn(f);
        }),
      },
      { key: "review_components", value: reviews.flatMap((r) => r.components) },
      { key: "hardcoded_reviews", value: reviews.flatMap((r) => r.hardcoded) },
    ];
  },
};
