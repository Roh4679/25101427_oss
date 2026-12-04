import type { SourceFile } from "../types.js";
import { calleeName, jsxName, lineOf, type Node, parseCode, templateText, walk } from "./ast.js";
import { isCodeFile, isHtmlFile, lex, lineIndex } from "./source.js";

// 사용자에게 보이는 텍스트 추출 (docs/spec/facts.md 4.1)

export type TextSource = "jsx" | "string" | "markdown" | "html" | "i18n";
// 텍스트 조각의 역할 (정밀도 재설계 2단계). data만 화면에 보이지 않는 값(비교값·상태 코드 등)이다
export type TextRole = "heading" | "button" | "label" | "link" | "text" | "attr" | "copy" | "data";
export interface TextPiece {
  text: string;
  source: TextSource;
  role: TextRole;
  file: string;
  line?: number;
}

const HAS_LETTER = /\p{L}/u;
// 공백 없는 ASCII 토큰("post", "/api/signup", "afterInteractive")은 화면 문구가 아니다
const ASCII_TOKEN = /^[\x21-\x7e]+$/;
const SKIP_BEFORE_STRING = /(?:\b(?:from|import)\s*|\b(?:require|import)\s*\(\s*|\b(?:className|class|style)\s*=\s*\{?\s*)$/;
const CODE_LIKE = /=>|&&|\|\||[;=]\s*$/;
// 한글이 없고 ; { } 가 들어간 문자열은 인라인 스크립트 코드다 (예: gtag 초기화)
const SCRIPT_LIKE = /^[^\p{Script=Hangul}]*[;{}][^\p{Script=Hangul}]*$/u;
const VISIBLE_ATTRS = ["alt", "title", "placeholder", "aria-label", "label"];

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const keep = (s: string) => s.length >= 2 && HAS_LETTER.test(s) && !ASCII_TOKEN.test(s);

// 파서가 읽지 못하는 코드(.vue·.svelte, 깨진 파일)의 정규식 추출. 문자열은 맥락을 몰라 copy(보일 수 있음)로 둔다
function fromCodeRegex(f: SourceFile, src: string): TextPiece[] {
  const { code, blanked, strings } = lex(src);
  const line = lineIndex(src);
  const out: TextPiece[] = [];
  for (const s of strings) {
    const text = clean(s.value);
    if (!keep(text) || SCRIPT_LIKE.test(text) || SKIP_BEFORE_STRING.test(code.slice(Math.max(0, s.start - 40), s.start))) continue;
    out.push({ text, source: "string", role: "copy", file: f.path, line: line(s.start) });
  }
  // JSX 텍스트: > 와 < 사이 (문자열 내용은 가려 둔 blanked에서 위치를 찾는다)
  for (const m of blanked.matchAll(/>([^<>{}]+)</g)) {
    const text = clean(code.slice(m.index + 1, m.index + 1 + m[1]!.length));
    if (keep(text) && !CODE_LIKE.test(text)) out.push({ text, source: "jsx", role: "text", file: f.path, line: line(m.index + 1) });
  }
  return out.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}

// 감싼 JSX 요소로 정하는 역할 (가장 안쪽의 의미 있는 요소)
const ELEMENT_ROLE: Record<string, TextRole> = { h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading", button: "button", label: "label", a: "link", Link: "link", NavLink: "link" };
function jsxRole(parents: Node[]): TextRole {
  for (let i = parents.length - 1; i >= 0; i--) {
    const p = parents[i]!;
    const role = p.type === "JSXElement" ? ELEMENT_ROLE[jsxName(p) ?? ""] : undefined;
    if (role) return role;
  }
  return "text";
}
// 화면 문구로 쓰이는 이름 (속성·변수). className·fileName 같은 이름은 뺀다
const COPY_NAME = /(?:title|heading|headline|tagline|description|desc|text|label|content|body|message|msg|caption|summary|quote|review|comment|cta|placeholder|alt|tooltip|hint|notice|badge|slogan|name)$/i;
const NOT_COPY_NAME = /(?:class|file|path|host|tag|type|field|event|route|key|col|table|var|user|display)name$/i;
const isCopyName = (n: string | undefined) => n !== undefined && COPY_NAME.test(n) && !NOT_COPY_NAME.test(n);
// 문자열 인자가 화면 문구인 호출 (알림·번역·상태 메시지)
const COPY_CALL = /^(?:alert|confirm|prompt|t|i18n\.t|toast(?:\.\w+)?|notify|message\.\w+|set\w*(?:message|error|text|title|label|notice)s?)$/i;
// 문자열에서 JSX 식 컨테이너까지 이 노드들만 거치면 그 글자가 그대로 화면에 나온다
const PASS_THROUGH = new Set(["ConditionalExpression", "LogicalExpression", "TemplateLiteral", "TSAsExpression", "ParenthesizedExpression", "ArrayExpression"]);
const HTML_MARKUP = /<([a-z][\w-]*)\b[^<>]*>[^<]*\p{L}[\s\S]*<\/\1>/iu;
const keyName = (k: Node) => (k.type === "Identifier" ? (k.name as string) : k.type === "StringLiteral" ? (k.value as string) : undefined);

// 문자열 리터럴의 역할. undefined = 텍스트가 아님 (import 경로, 타입, 객체 키, 보이지 않는 JSX 속성)
function stringRole(node: Node, parents: Node[]): TextRole | undefined {
  const parent = parents[parents.length - 1];
  if (!parent) return "data";
  if (/^(?:Import|Export)/.test(parent.type) || parent.type.startsWith("TS") && parent.type !== "TSAsExpression") return undefined;
  if ((parent.type === "ObjectProperty" || parent.type === "ObjectMethod") && parent.key === node) return undefined;
  if (parent.type === "CallExpression" && calleeName(parent) === "require") return undefined;
  // JSX 속성·JSX 자식 식까지 거슬러 올라간다
  for (let i = parents.length - 1; i >= 0; i--) {
    const p = parents[i]!;
    if (p.type === "JSXAttribute") return VISIBLE_ATTRS.includes((p.name as Node).name as string) ? "attr" : undefined;
    if (p.type === "JSXExpressionContainer") {
      const between = parents.slice(i + 1);
      const shown = between.every((b) => PASS_THROUGH.has(b.type) || (b.type === "CallExpression" && COPY_CALL.test(calleeName(b) ?? "")));
      if (shown && parents[i - 1] && /^JSX(?:Element|Fragment)$/.test(parents[i - 1]!.type)) return jsxRole(parents.slice(0, i));
      break;
    }
  }
  // JSX 밖: HTML 마크업 문자열(innerHTML로 넣는 화면), 화면 문구 이름의 값·변수, 알림·번역 호출의 인자는 copy
  const raw = node.type === "StringLiteral" ? (node.value as string) : templateText(node);
  if (HTML_MARKUP.test(raw)) return "copy";
  let at = parents.length - 1;
  while (at > 0 && PASS_THROUGH.has(parents[at]!.type)) at--;
  const p = parents[at]!;
  if (p.type === "ObjectProperty") return isCopyName(keyName(p.key as Node)) ? "copy" : "data";
  if (p.type === "VariableDeclarator") return isCopyName(((p.id as Node).name as string | undefined) ?? undefined) ? "copy" : "data";
  if (p.type === "CallExpression") return COPY_CALL.test(calleeName(p) ?? "") ? "copy" : "data";
  if (p.type === "AssignmentExpression") {
    const left = p.left as Node;
    const name = left.type === "MemberExpression" ? keyName(left.property as Node) : (left.name as string | undefined);
    return isCopyName(name) || name === "textContent" || name === "innerText" ? "copy" : "data";
  }
  return "data";
}

function fromCode(f: SourceFile, src: string): TextPiece[] {
  const ast = parseCode(f.path, src);
  if (!ast) return fromCodeRegex(f, src);
  const out: TextPiece[] = [];
  const push = (raw: string, role: TextRole, source: TextSource, n: Node) => {
    const text = clean(raw);
    if (keep(text) && !SCRIPT_LIKE.test(text)) out.push({ text, source, role, file: f.path, line: lineOf(n) });
  };
  walk(ast, (n, parents) => {
    if (n.type === "JSXText") push(n.value as string, jsxRole(parents), "jsx", n);
    else if (n.type === "StringLiteral" || (n.type === "TemplateLiteral" && parents[parents.length - 1]?.type !== "TaggedTemplateExpression")) {
      const role = stringRole(n, parents);
      if (role) push(n.type === "StringLiteral" ? (n.value as string) : templateText(n), role, role === "attr" || parents.some((p) => p.type === "JSXExpressionContainer") ? "jsx" : "string", n);
    }
  });
  return out;
}

function fromHtml(f: SourceFile, src: string): TextPiece[] {
  const stripped = src.replace(/<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, (m) => m.replace(/[^\n]/g, " "));
  const line = lineIndex(src);
  const out: TextPiece[] = [];
  for (const m of stripped.matchAll(/>([^<>]+)</g)) {
    const text = clean(m[1]!);
    if (keep(text)) out.push({ text, source: "html", role: "text", file: f.path, line: line(m.index + 1) });
  }
  for (const m of stripped.matchAll(new RegExp(`\\s(?:${VISIBLE_ATTRS.join("|")})\\s*=\\s*"([^"]*)"`, "g"))) {
    const text = clean(m[1]!);
    if (keep(text)) out.push({ text, source: "html", role: "attr", file: f.path, line: line(m.index) });
  }
  return out;
}

function fromMarkdown(f: SourceFile, src: string): TextPiece[] {
  const body = src.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, (m) => m.replace(/[^\n]/g, ""));
  return body.split("\n").flatMap((l, i) => {
    const text = clean(l.replace(/^[#>*\-\s]+/, ""));
    return keep(text) ? [{ text, source: "markdown" as const, role: "text" as const, file: f.path, line: i + 1 }] : [];
  });
}

function jsonStrings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(jsonStrings);
  if (v && typeof v === "object") return Object.values(v).flatMap(jsonStrings);
  return [];
}

const I18N = /(?:^|\/)(?:locales|messages|i18n|lang)\/.+\.json$/;

function fromI18n(f: SourceFile, src: string): TextPiece[] {
  try {
    return jsonStrings(JSON.parse(src))
      .map(clean)
      .filter(keep)
      .map((text) => ({ text, source: "i18n" as const, role: "copy" as const, file: f.path }));
  } catch {
    return [];
  }
}

// 파일 하나의 보이는 텍스트 (all_text 제외 규칙은 적용하지 않는다)
export function extractTexts(f: SourceFile): TextPiece[] {
  if (f.content === undefined) return [];
  if (isCodeFile(f.path)) return fromCode(f, f.content);
  if (isHtmlFile(f.path)) return fromHtml(f, f.content);
  if (/\.mdx?$/.test(f.path)) return fromMarkdown(f, f.content);
  if (I18N.test(f.path)) return fromI18n(f, f.content);
  return [];
}

// all_text에서 빼는 파일 (facts.md 4.1)
const TOP_LEVEL_DOC = /^(?:docs\/|(?:README|CHANGELOG|CONTRIBUTING|LICENSE)[^/]*$)/i;
const TEST_FILE = /(?:^|\/)(?:__tests__|__mocks__|fixtures)\/|\.(?:test|spec)\.[^/]+$/;
// 화면에 나오지 않는 파일: 스토리북, DB 시드 (정밀도 재설계 2단계, T188)
const NOT_SCREEN = /\.stories\.[^/]+$|(?:^|\/)seeds?(?:\/|\.[^/]+$)/;

export const isAllTextExcluded = (path: string) => TOP_LEVEL_DOC.test(path) || TEST_FILE.test(path) || NOT_SCREEN.test(path);
