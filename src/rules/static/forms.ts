import { normalize } from "../../knowledge/normalize.js";
import { calleeName, jsxAttr, jsxName, lineOf, type Node, parseCode, walk } from "../../scanner/ast.js";
import { attr, findBlocks, findTags, isCodeFile, isHtmlFile, lex, lineIndex, visibleText } from "../../scanner/source.js";
import { isAllTextExcluded } from "../../scanner/text.js";
import type { Detector, Loc, SourceFile } from "../../types.js";
import { authCallPattern } from "./auth.js";

// 개인정보 입력 폼 (facts.md 3장). 사실만 모은다: 필드 종류, 동의 체크박스 유무, 선택 동의 기본 체크.

type FieldKind = "email" | "phone" | "name" | "birth" | "gender" | "address" | "rrn" | "password" | "other";

interface Field {
  name: string;
  kind: FieldKind;
  label?: string; // 화면에 보이는 라벨 텍스트
  file: string;
  line: number;
}

export interface PersonalForm {
  file: string;
  line: number;
  fields: Field[];
  consent: { present: boolean; optional_prechecked: boolean; prechecked: Loc[] }; // prechecked: 미리 체크된 선택 동의 줄
}

const NON_FIELD_TYPES = new Set(["checkbox", "radio", "hidden", "submit", "button", "reset", "image", "file"]);

// name·id·autocomplete와 라벨 텍스트로 종류를 정한다. 순서가 중요하다 (username은 name이 아님).
const BY_NAME: [RegExp, FieldKind][] = [
  [/e-?mail/i, "email"],
  [/phone|mobile|\btel\b|^tel/i, "phone"],
  [/birth|\bdob\b|^dob/i, "birth"],
  [/gender|\bsex\b|^sex/i, "gender"],
  [/address|\baddr|zip|postcode/i, "address"],
  [/\brrn\b|^rrn|ssn|jumin|resident/i, "rrn"],
  [/^(?:full_?name|real_?name|name|last_?name|first_?name)$/i, "name"],
];
const BY_LABEL: [string, FieldKind][] = [
  ["이메일", "email"], ["전화", "phone"], ["휴대폰", "phone"], ["연락처", "phone"], ["생년월일", "birth"],
  ["성별", "gender"], ["주소", "address"], ["주민등록번호", "rrn"], ["이름", "name"], ["성명", "name"],
];

// get: 속성 이름 → 문자열 값 (없거나 식이면 undefined)
function kindOf(tag: string, get: (name: string) => string | undefined, label: string): FieldKind {
  const type = (get("type") ?? (tag === "input" ? "text" : "")).toLowerCase();
  if (type === "email") return "email";
  if (type === "tel") return "phone";
  if (type === "password") return "password";
  const keys = [get("name"), get("id"), get("autoComplete"), get("autocomplete")].filter((v): v is string => v !== undefined && !v.startsWith("{"));
  for (const [re, kind] of BY_NAME) if (keys.some((k) => re.test(k))) return kind;
  const l = normalize(label);
  for (const [word, kind] of BY_LABEL) if (l.includes(word)) return kind;
  return "other";
}

const isPersonal = (k: FieldKind) => k !== "other" && k !== "password";

// checked가 켜져 있다: defaultChecked / checked (값 없이, {true}, "checked")
function prechecked(attrs: string): boolean {
  for (const name of ["defaultChecked", "checked"]) {
    const v = attr(attrs, name);
    if (v === "" || v === "{true}" || v === "checked" || v === "true") return true;
  }
  return false;
}

// ---- AST (정밀도 재설계 4단계): JS·TS·JSX ----

const CHECKBOX_COMPONENT = /(?:^|\.)(?:Checkbox|CheckBox|Switch)$/;
// 대문자 입력 컴포넌트 (shadcn·MUI 등): <Input>, <ui.Input>, <Textarea>, <TextField>, <Select> (2026-12-05, T203)
const FIELD_COMPONENT: [RegExp, string][] = [[/(?:^|\.)(?:Input|TextField|PhoneInput)$/, "input"], [/(?:^|\.)(?:Textarea|TextArea)$/, "textarea"], [/(?:^|\.)Select$/, "select"]];
const fieldTag = (tag: string) => (["input", "select", "textarea"].includes(tag) ? tag : FIELD_COMPONENT.find(([re]) => re.test(tag))?.[1]);

// react-hook-form {...register("email")} → "email"
function registerName(el: Node): string | undefined {
  for (const a of ((el.openingElement as Node).attributes as Node[]) ?? []) {
    const arg = a.type === "JSXSpreadAttribute" ? (a.argument as Node) : undefined;
    if (arg?.type === "CallExpression" && /(?:^|\.)register$/.test(calleeName(arg) ?? "")) {
      const first = (arg.arguments as Node[])[0];
      if (first?.type === "StringLiteral") return first.value as string;
    }
  }
  return undefined;
}

// zod 스키마의 이메일 필드: { contact: z.string().email() }, { contact: z.email() } → 필드 (이름, 줄)
function zodEmailFields(ast: Node, file: string): Field[] {
  const out: Field[] = [];
  walk(ast, (n) => {
    if (n.type !== "ObjectProperty" || (n.key as Node).type !== "Identifier") return;
    let email = false;
    walk(n.value as Node, (c) => {
      if (c.type === "CallExpression" && /(?:^|\.)email$/.test(calleeName(c) ?? "")) email = true;
    });
    if (email) out.push({ name: (n.key as Node).name as string, kind: "email", file, line: lineOf(n) });
  });
  return out;
}

// JSX 요소 안의 보이는 글자 (중첩 요소·문자열 식 포함)
function jsxText(el: Node): string {
  const parts: string[] = [];
  walk(el, (n, parents) => {
    if (parents.some((p) => p.type === "JSXAttribute")) return;
    if (n.type === "JSXText") parts.push(n.value as string);
    else if (n.type === "StringLiteral" && parents[parents.length - 1]?.type !== "BinaryExpression") parts.push(n.value as string);
  });
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

// JSX 속성의 식 노드 (checked={agree} → Identifier agree, checked → null(값 없는 속성))
function attrExpr(el: Node, name: string): Node | null | undefined {
  const attrs = ((el.openingElement as Node).attributes as Node[]) ?? [];
  const a = attrs.find((x) => x.type === "JSXAttribute" && (x.name as Node).name === name);
  if (!a) return undefined;
  const v = a.value as Node | null;
  return v === null ? null : v.type === "JSXExpressionContainer" ? (v.expression as Node) : v;
}

// 미리 체크: defaultChecked / checked (값 없이, {true}, "checked"·"true", useState(true)로 만든 상태)
function precheckedAst(el: Node, trueStates: Set<string>): boolean {
  for (const name of ["defaultChecked", "checked"]) {
    const e = attrExpr(el, name);
    if (e === undefined) continue;
    if (e === null) return true;
    if (e.type === "BooleanLiteral" && e.value === true) return true;
    if (e.type === "StringLiteral" && (e.value === "checked" || e.value === "true")) return true;
    if (e.type === "Identifier" && trueStates.has(e.name as string)) return true;
  }
  return false;
}

// const [agree, setAgree] = useState(true) → "agree"
function trueStatesIn(ast: Node): Set<string> {
  const names = new Set<string>();
  walk(ast, (n) => {
    if (n.type !== "VariableDeclarator") return;
    const id = n.id as Node;
    const init = n.init as Node | null;
    if (id.type !== "ArrayPattern" || init?.type !== "CallExpression" || !/^(?:React\.)?useState$/.test(calleeName(init) ?? "")) return;
    const first = (id.elements as (Node | null)[])[0];
    const arg = (init.arguments as Node[])[0];
    if (first?.type === "Identifier" && arg?.type === "BooleanLiteral" && arg.value === true) names.add(first.name as string);
  });
  return names;
}

function formsAst(f: SourceFile, ast: Node): PersonalForm[] {
  const trueStates = trueStatesIn(ast);
  const zodFields = zodEmailFields(ast, f.path);
  const formEls: Node[] = [];
  walk(ast, (n) => {
    if (n.type === "JSXElement" && jsxName(n) === "form") formEls.push(n);
  });
  // <form> 없이 입력란만 있는 화면(React 등)은 파일 전체를 폼 하나로 본다
  const scopes = formEls.length > 0 ? formEls : [ast];

  return scopes.flatMap((scope, scopeIndex) => {
    // htmlFor로 연결한 라벨
    const labelFor = new Map<string, string>();
    walk(scope, (n) => {
      if (n.type !== "JSXElement" || jsxName(n) !== "label") return;
      const target = jsxAttr(n, "htmlFor") ?? jsxAttr(n, "for");
      if (typeof target === "string") labelFor.set(target, jsxText(n));
    });
    const fields: Field[] = [];
    let present = false;
    let optional = false;
    const precheckedAt: Loc[] = [];
    walk(scope, (n, parents) => {
      if (n.type !== "JSXElement") return;
      const tag = jsxName(n) ?? "";
      const get = (name: string) => {
        const v = jsxAttr(n, name);
        return typeof v === "string" ? v : undefined;
      };
      const wrap = [...parents].reverse().find((p) => p.type === "JSXElement" && jsxName(p) === "label");
      const id = get("id");
      const label = (id && labelFor.get(id)) || (wrap ? jsxText(wrap) : "");
      const type = (get("type") ?? "").toLowerCase();
      const customBox = CHECKBOX_COMPONENT.test(tag);
      if ((tag === "input" && type === "checkbox") || customBox) {
        // 커스텀 체크박스는 label 속성이나 자식 글자가 라벨이다
        const own = customBox ? [get("label") ?? "", jsxText(n)].join(" ") : "";
        const l = normalize(`${label} ${own}`);
        if (l.includes("동의")) present = true;
        if (l.includes("선택") && precheckedAst(n, trueStates)) {
          optional = true;
          precheckedAt.push({ file: f.path, line: lineOf(n) });
        }
        return;
      }
      const asTag = fieldTag(tag);
      if (!asTag || NON_FIELD_TYPES.has(type)) return;
      // register("email")의 이름은 name과 같다
      const reg = registerName(n);
      const getWithReg = (attrName: string) => (attrName === "name" ? (get("name") ?? reg) : get(attrName));
      const name = getWithReg("name") ?? get("id") ?? tag;
      // 라벨이 없으면 placeholder도 종류 신호로 쓴다
      const hint = label || get("placeholder") || "";
      fields.push({ name, kind: kindOf(asTag, getWithReg, hint), ...(label ? { label } : {}), file: f.path, line: lineOf(n) });
    });
    // zod 스키마의 이메일 필드는 그 파일의 첫 폼에 더한다
    if (scopeIndex === 0) fields.push(...zodFields.filter((z) => !fields.some((x) => x.name === z.name)));
    if (!fields.some((x) => isPersonal(x.kind))) return [];
    return [{ file: f.path, line: scope === ast ? 1 : lineOf(scope), fields, consent: { present, optional_prechecked: optional, prechecked: precheckedAt } }];
  });
}

function formsIn(f: SourceFile): PersonalForm[] {
  const src = f.content!;
  const ast = isCodeFile(f.path) ? parseCode(f.path, src) : undefined;
  if (ast) return formsAst(f, ast);
  const code = isCodeFile(f.path) ? lex(src).code : src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
  const line = lineIndex(src);
  const blocks = findBlocks(code, "form");
  // <form> 없이 입력란만 있는 화면(React 등)은 파일 전체를 폼 하나로 본다
  const scopes = blocks.length > 0 ? blocks.map((b) => ({ text: b.inner, offset: b.innerStart, at: b.start })) : [{ text: code, offset: 0, at: 0 }];

  return scopes.flatMap(({ text, offset, at }) => {
    const labels = findBlocks(text, "label");
    const labelFor = new Map(
      labels.flatMap((l) => {
        const open = findTags(text.slice(l.start), ["label"])[0];
        const target = open ? (attr(open.attrs, "htmlFor") ?? attr(open.attrs, "for")) : undefined;
        return target ? [[target, visibleText(l.inner)] as const] : [];
      }),
    );
    const labelAround = (pos: number) => labels.find((l) => l.start <= pos && pos < l.end);
    const labelOf = (tag: { attrs: string; start: number }) => {
      const id = attr(tag.attrs, "id");
      const wrap = labelAround(tag.start);
      return (id && labelFor.get(id)) ?? (wrap ? visibleText(wrap.inner) : "");
    };

    const fields: Field[] = [];
    let present = false;
    let optional = false;
    const precheckedAt: Loc[] = [];
    for (const t of findTags(text, ["input", "select", "textarea"])) {
      const type = (attr(t.attrs, "type") ?? "").toLowerCase();
      const label = labelOf(t);
      if (type === "checkbox") {
        const l = normalize(label);
        if (l.includes("동의")) present = true;
        if (l.includes("선택") && prechecked(t.attrs)) {
          optional = true;
          precheckedAt.push({ file: f.path, line: line(offset + t.start) });
        }
        continue;
      }
      if (NON_FIELD_TYPES.has(type)) continue;
      const name = attr(t.attrs, "name") ?? attr(t.attrs, "id") ?? t.name;
      fields.push({ name, kind: kindOf(t.name, (n) => attr(t.attrs, n), label), ...(label ? { label } : {}), file: f.path, line: line(offset + t.start) });
    }
    if (!fields.some((x) => isPersonal(x.kind))) return [];
    return [{ file: f.path, line: line(at), fields, consent: { present, optional_prechecked: optional, prechecked: precheckedAt } }];
  });
}

// collects_personal_info: 개인정보 폼이 있거나, 로그인·가입 함수 호출(services.yaml auth_calls)이 있음
export function formsDetector(authCalls: string[]): Detector {
  return {
  id: "forms",
  detect(ctx) {
    const files = ctx.files.filter((f) => f.content !== undefined && (isCodeFile(f.path) || isHtmlFile(f.path)));
    const personal_forms = files.flatMap(formsIn);
    const callRe = authCallPattern(authCalls);
    const signupApi = files.some((f) => isCodeFile(f.path) && !isAllTextExcluded(f.path) && new RegExp(callRe.source).test(lex(f.content!).code));
    return [
      { key: "personal_forms", value: personal_forms },
      { key: "collects_personal_info", value: personal_forms.length > 0 || signupApi },
    ];
  },
};
}
