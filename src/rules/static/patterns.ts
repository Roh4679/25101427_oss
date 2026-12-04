import { calleeName, lineOf, type Node, parseCode, walk } from "../../scanner/ast.js";
import { isCodeFile, lex, lineIndex } from "../../scanner/source.js";
import type { Detector } from "../../types.js";

// 위험한 코드 패턴 (docs/spec/facts.md 6장 dangerous_patterns). 판단은 지식 베이스가 한다.

type Kind = "eval" | "dangerously_set_inner_html" | "cors_wildcard" | "unauth_api_route";

const PATTERNS: { kind: Kind; re: RegExp }[] = [
  { kind: "eval", re: /\beval\s*\(|\bnew\s+Function\s*\(/g },
  { kind: "dangerously_set_inner_html", re: /\bdangerouslySetInnerHTML\b/g },
  { kind: "cors_wildcard", re: /Access-Control-Allow-Origin["']?\s*[,:]\s*["']\*["']|\borigin\s*:\s*["']\*["']/g },
];

export const API_ROUTE = /(?:^|\/)(?:pages\/api\/.+|app\/(?:.+\/)?route)\.[jt]sx?$/;
// 인증 확인으로 볼 수 있는 호출·단어
export const AUTH_CHECK = /getUser\s*\(|getSession\s*\(|getServerSession\s*\(|\bauth\s*\(\s*\)|currentUser\s*\(|verify(?:Id)?Token\s*\(|jwt\.verify\s*\(|\bauthorization\b|withAuth\b|requireAuth\b|clerkClient|getToken\s*\(/i;

// ---- dangerouslySetInnerHTML의 __html 출처 (2026-12-05, scoring.md T201·T202) ----
// 코드에 고정된 값(리터럴·상수·함수 선언·import·그것으로 만든 계산)이면 위험 패턴이 아니다.
// 바깥 값(상태·fetch 응답·URL 파라미터·선언을 못 찾은 값·내용물 이름의 props·속성)이 들어가면 위험 패턴 (확인 필요)
// ponytail: 이름으로 추정하는 휴리스틱. 오탐·미탐이 모음집에 쌓이면 데이터 흐름 분석으로 바꾼다
const CONTENT_NAME = /(?:html|content|body|markup|text|description|desc|message|comment|post|article|data|raw|input|value|children)$/i;
const OUTSIDE_NAME = /^(?:location|window|document|searchParams|params|query|router|request|req)$/;
// 전역 내장 객체·함수는 코드에 고정된 것 (선언이 없어도 바깥 값이 아니다)
const BUILTIN = /^(?:Object|JSON|Math|String|Number|Boolean|Array|Date|Symbol|Intl|Map|Set|RegExp|Promise|encodeURIComponent|encodeURI|parseInt|parseFloat|undefined|NaN|Infinity)$/;
const OUTSIDE_CALL = /^(?:fetch|axios(?:\.\w+)?|use(?:State|Reducer|SearchParams|Params|Router|Query|SWR|LoaderData|ActionData))$/;

type Origin = "fixed" | "outside";
type Decl = { kind: "init"; init: Node | null; destructured: boolean } | { kind: "state" } | { kind: "param" } | { kind: "fixed" };

function declarations(ast: Node): Map<string, Decl[]> {
  const map = new Map<string, Decl[]>();
  const add = (name: string, d: Decl) => map.set(name, [...(map.get(name) ?? []), d]);
  // 함수 매개변수(구조 분해 포함)의 이름들
  const paramNames = (p: Node): string[] => {
    if (p.type === "Identifier") return [p.name as string];
    if (p.type === "AssignmentPattern") return paramNames(p.left as Node);
    if (p.type === "RestElement") return paramNames(p.argument as Node);
    if (p.type === "ArrayPattern") return (p.elements as (Node | null)[]).flatMap((e) => (e ? paramNames(e) : []));
    if (p.type === "ObjectPattern") return (p.properties as Node[]).flatMap((x) => paramNames((x.type === "RestElement" ? x : (x.value as Node)) as Node));
    if (p.type === "TSParameterProperty") return paramNames(p.parameter as Node);
    return [];
  };
  walk(ast, (n) => {
    if (n.type === "VariableDeclarator") {
      const id = n.id as Node;
      const init = n.init as Node | null;
      const isState = init?.type === "CallExpression" && /^(?:React\.)?use(?:State|Reducer)$/.test(calleeName(init) ?? "");
      if (id.type === "Identifier") add(id.name as string, isState ? { kind: "state" } : { kind: "init", init, destructured: false });
      else for (const name of paramNames(id)) add(name, isState ? { kind: "state" } : { kind: "init", init, destructured: true });
    } else if (/Function/.test(n.type)) {
      if (n.type === "FunctionDeclaration" && (n.id as Node | null)?.type === "Identifier") add((n.id as Node).name as string, { kind: "fixed" });
      for (const p of (n.params as Node[] | undefined) ?? []) for (const name of paramNames(p)) add(name, { kind: "param" });
    } else if (n.type === "ImportSpecifier" || n.type === "ImportDefaultSpecifier" || n.type === "ImportNamespaceSpecifier") {
      add(((n.local as Node).name as string) ?? "", { kind: "fixed" });
    } else if (n.type === "ClassDeclaration" && (n.id as Node | null)?.type === "Identifier") add((n.id as Node).name as string, { kind: "fixed" });
  });
  return map;
}

function originOf(e: Node | null | undefined, decls: Map<string, Decl[]>, seen: Set<string> = new Set(), depth = 0): Origin {
  if (!e || depth > 30) return "outside";
  const go = (x: Node | null | undefined) => originOf(x, decls, seen, depth + 1);
  const all = (xs: (Node | null | undefined)[]) => (xs.some((x) => x && go(x) === "outside") ? "outside" : "fixed");
  switch (e.type) {
    case "StringLiteral":
    case "NumericLiteral":
    case "BooleanLiteral":
    case "NullLiteral":
    case "TemplateElement":
    case "ThisExpression":
      return "fixed";
    case "TemplateLiteral":
      return all(e.expressions as Node[]);
    case "Identifier": {
      const name = e.name as string;
      if (BUILTIN.test(name)) return "fixed";
      if (OUTSIDE_NAME.test(name)) return "outside";
      if (seen.has(name)) return "fixed";
      seen.add(name);
      const ds = decls.get(name);
      if (!ds) return "outside"; // 선언을 못 찾음 (전역·바깥에서 온 값)
      const outside = (d: Decl): boolean => {
        if (d.kind === "state") return true;
        if (d.kind === "fixed") return false;
        // 매개변수·구조 분해한 값은 이름으로 추정 (props의 html·content 등)
        if (d.kind === "param" || (d.kind === "init" && d.destructured)) return CONTENT_NAME.test(name) || (d.kind === "init" && go(d.init) === "outside");
        return d.init === null || go(d.init) === "outside";
      };
      return ds.some(outside) ? "outside" : "fixed";
    }
    case "MemberExpression":
    case "OptionalMemberExpression": {
      const prop = e.property as Node;
      if (!e.computed && prop.type === "Identifier" && CONTENT_NAME.test(prop.name as string)) return "outside";
      return all([e.object as Node, e.computed ? prop : null]);
    }
    case "CallExpression":
    case "OptionalCallExpression":
    case "NewExpression": {
      if (OUTSIDE_CALL.test(calleeName(e) ?? "")) return "outside";
      const callee = e.callee as Node;
      return all([callee.type === "Identifier" ? null : callee, ...(e.arguments as Node[])]);
    }
    case "ArrowFunctionExpression":
    case "FunctionExpression": {
      const body = e.body as Node;
      if (body.type !== "BlockStatement") return go(body);
      const returns: Node[] = [];
      walk(body, (n) => {
        if (n.type === "ReturnStatement" && n.argument) returns.push(n.argument as Node);
      });
      return all(returns);
    }
    case "AwaitExpression":
      return "outside";
    case "ConditionalExpression":
      return all([e.test as Node, e.consequent as Node, e.alternate as Node]);
    case "LogicalExpression":
    case "BinaryExpression":
      return all([e.left as Node, e.right as Node]);
    case "UnaryExpression":
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
    case "ParenthesizedExpression":
      return go((e.argument ?? e.expression) as Node);
    case "ArrayExpression":
      return all(e.elements as (Node | null)[]);
    case "ObjectExpression":
      return all((e.properties as Node[]).map((p) => (p.type === "SpreadElement" ? (p.argument as Node) : ((p.value as Node | undefined) ?? null))));
    case "SpreadElement":
      return go(e.argument as Node);
    default:
      return "outside";
  }
}

// dangerouslySetInnerHTML={…} 중 바깥 값이 들어가는 것의 줄
function innerHtmlFromOutside(ast: Node): number[] {
  const decls = declarations(ast);
  const lines: number[] = [];
  walk(ast, (n) => {
    if (n.type !== "JSXAttribute" || (n.name as Node).name !== "dangerouslySetInnerHTML") return;
    const v = n.value as Node | null;
    const e = v?.type === "JSXExpressionContainer" ? (v.expression as Node) : v;
    if (originOf(e, decls) === "outside") lines.push(lineOf(n));
  });
  return lines;
}

export const patternsDetector: Detector = {
  id: "patterns",
  detect(ctx) {
    const found: { kind: Kind; file: string; line: number }[] = [];
    for (const f of ctx.files) {
      if (f.content === undefined || !isCodeFile(f.path)) continue;
      const { blanked, code } = lex(f.content); // 주석·문자열 안의 단어는 패턴으로 보지 않는다
      const line = lineIndex(f.content);
      const ast = parseCode(f.path, f.content);
      if (ast) for (const l of innerHtmlFromOutside(ast)) found.push({ kind: "dangerously_set_inner_html", file: f.path, line: l });
      for (const p of PATTERNS) {
        if (ast && p.kind === "dangerously_set_inner_html") continue; // AST로 읽은 파일은 위에서 출처로 판단했다
        const target = p.kind === "cors_wildcard" ? code : blanked; // CORS 값은 문자열이라 code에서 본다
        for (const m of target.matchAll(p.re)) found.push({ kind: p.kind, file: f.path, line: line(m.index) });
      }
      if (API_ROUTE.test(f.path) && !AUTH_CHECK.test(code)) found.push({ kind: "unauth_api_route", file: f.path, line: 1 });
    }
    return [{ key: "dangerous_patterns", value: found }];
  },
};
