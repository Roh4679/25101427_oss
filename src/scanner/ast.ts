import { parse } from "@babel/parser";

// JS·TS·JSX를 AST로 읽는다 (정밀도 재설계 2단계, docs/plans/precision-redesign.md). 사용자 코드는 실행하지 않는다.
// @babel/types 노드를 일반 객체로 다룬다 (탐색기 패키지 없이 직접 걷는다).

export type Node = { type: string; loc?: { start: { line: number } } | null; [k: string]: unknown };

// .vue·.svelte 등 파서가 다루지 않는 파일과 읽을 수 없는 파일은 undefined → 기존 정규식 추출로
export function parseCode(path: string, src: string): Node | undefined {
  const m = path.match(/\.(js|jsx|ts|tsx|mjs|cjs)$/);
  if (!m) return undefined;
  const ts = m[1] === "ts" || m[1] === "tsx";
  // .ts에서 JSX를 켜면 <T>(x) 같은 타입 단언을 읽지 못한다
  const plugins: ("jsx" | "typescript")[] = m[1] === "ts" ? ["typescript"] : ts ? ["typescript", "jsx"] : ["jsx"];
  try {
    return parse(src, { sourceType: "unambiguous", plugins, errorRecovery: true }) as unknown as Node;
  } catch {
    return undefined;
  }
}

const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && typeof (v as Node).type === "string";

// 깊이 우선으로 모든 노드를 방문한다. parents: 바깥 → 안 순서
export function walk(root: Node, visit: (node: Node, parents: Node[]) => void, parents: Node[] = []): void {
  visit(root, parents);
  const next = [...parents, root];
  for (const [key, value] of Object.entries(root)) {
    if (key === "loc" || key === "leadingComments" || key === "trailingComments" || key === "innerComments" || key === "extra") continue;
    if (Array.isArray(value)) {
      for (const v of value) if (isNode(v)) walk(v, visit, next);
    } else if (isNode(value)) walk(value, visit, next);
  }
}

export const lineOf = (n: Node) => n.loc?.start.line ?? 1;

// JSX 요소 이름 (<h1> → "h1", <Link> → "Link", <a.b> → "a.b")
export function jsxName(el: Node): string | undefined {
  const name = (el.openingElement as Node | undefined)?.name as Node | undefined;
  if (!name) return undefined;
  if (name.type === "JSXIdentifier") return name.name as string;
  if (name.type === "JSXMemberExpression") return `${jsxNameOf(name.object as Node)}.${(name.property as Node).name as string}`;
  return undefined;
}
const jsxNameOf = (n: Node): string => (n.type === "JSXIdentifier" ? (n.name as string) : `${jsxNameOf(n.object as Node)}.${(n.property as Node).name as string}`);

// JSX 속성: 문자열이면 값, {"문자열"}이면 값, 식이면 null, 없으면 undefined
export function jsxAttr(el: Node, name: string): string | null | undefined {
  const attrs = ((el.openingElement as Node | undefined)?.attributes as Node[] | undefined) ?? [];
  const a = attrs.find((x) => x.type === "JSXAttribute" && (x.name as Node).name === name);
  if (!a) return undefined;
  const v = a.value as Node | null;
  if (v === null) return "";
  if (v.type === "StringLiteral") return v.value as string;
  if (v.type === "JSXExpressionContainer") {
    const e = v.expression as Node;
    if (e.type === "StringLiteral") return e.value as string;
    if (e.type === "TemplateLiteral" && (e.expressions as Node[]).length === 0) return templateText(e);
  }
  return null;
}

export const templateText = (t: Node) => (t.quasis as Node[]).map((q) => ((q.value as { cooked?: string; raw: string }).cooked ?? (q.value as { raw: string }).raw)).join(" ");

// 함수 호출의 이름 (alert, toast.success → "toast.success", i18n.t → "i18n.t")
export function calleeName(call: Node): string | undefined {
  const c = call.callee as Node;
  if (c.type === "Identifier") return c.name as string;
  if (c.type === "MemberExpression" && (c.property as Node).type === "Identifier") {
    const obj = c.object as Node;
    const head = obj.type === "Identifier" ? (obj.name as string) : obj.type === "MemberExpression" ? calleeName({ type: "CallExpression", callee: obj }) : undefined;
    return head ? `${head}.${(c.property as Node).name as string}` : ((c.property as Node).name as string);
  }
  return undefined;
}
