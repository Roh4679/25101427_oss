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
  strong: boolean; // 강한 신호로 정한 종류인지 (T213)
  label?: string; // 화면에 보이는 라벨 텍스트
  file: string;
  line: number;
}

export interface PersonalForm {
  certainty?: "certain" | "uncertain"; // 사실 분리 전 내부 표시 (personal_forms / uncertain_personal_forms)
  file: string;
  line: number;
  fields: Field[];
  consent: { present: boolean; optional_prechecked: boolean; prechecked: Loc[] }; // prechecked: 미리 체크된 선택 동의 줄
}

const NON_FIELD_TYPES = new Set(["checkbox", "radio", "hidden", "submit", "button", "reset", "image", "file"]);

// 칸 종류와 신호 세기 (2026-12-05 실사용 차단 오탐 뒤 다시 정함, scoring.md T213).
// 강한 신호: type(email·tel), autocomplete 개인정보 토큰, 라벨·placeholder가 개인정보 낱말로 "시작", 칸 이름 전체가 개인정보 이름.
// 흔한 칸 이름 name은 약한 신호 (맥락이 있을 때만). task-category-name 같은 복합 이름·"작업 이름" 같은 라벨은 개인정보가 아니다
const NAME_PREFIX = /^(?:user|customer|contact|billing|shipping|guardian|member)[-_]?/i;
const STRONG_NAME: [RegExp, FieldKind][] = [
  [/^e-?mail(?:[-_]?addr(?:ess)?)?$/i, "email"],
  [/^(?:phone(?:[-_]?(?:number|no))?|mobile(?:[-_]?phone)?|tel(?:ephone)?|cell(?:phone)?)$/i, "phone"],
  [/^(?:birth(?:[-_]?(?:day|date))?|birthday|dob|date[-_]?of[-_]?birth)$/i, "birth"],
  [/^(?:gender|sex)$/i, "gender"],
  [/^(?:(?:street[-_]?)?address(?:[-_]?(?:line)?[-_]?\d)?|addr\d?|zip(?:[-_]?code)?|post(?:al)?[-_]?code)$/i, "address"],
  [/^(?:rrn|ssn|jumin|resident[-_]?(?:no|number))$/i, "rrn"],
  [/^(?:full|real|first|last|given|family)[-_]?name$/i, "name"],
];
const AUTOCOMPLETE: Record<string, FieldKind> = {
  name: "name", "given-name": "name", "family-name": "name", email: "email", tel: "phone", "tel-national": "phone",
  bday: "birth", "bday-day": "birth", "bday-month": "birth", "bday-year": "birth", sex: "gender",
  "street-address": "address", "address-line1": "address", "address-line2": "address", "postal-code": "address",
};
const LABEL_WORDS: [string, FieldKind][] = [
  ["이메일", "email"], ["전화", "phone"], ["휴대폰", "phone"], ["휴대전화", "phone"], ["연락처", "phone"], ["생년월일", "birth"],
  ["성별", "gender"], ["주소", "address"], ["배송지", "address"], ["우편번호", "address"], ["주민등록번호", "rrn"], ["이름", "name"], ["성명", "name"], ["실명", "name"],
];
// 라벨 앞의 [필수]·(선택)·* 표시
const LABEL_MARK = /^(?:[[(（*]*(?:필수|선택)?[\])）*:：]*)+/;

type Kinded = { kind: FieldKind; strong: boolean };

// get: 속성 이름 → 문자열 값 (없거나 식이면 undefined). label: 라벨, 없으면 placeholder
function kindOf(tag: string, get: (name: string) => string | undefined, label: string): Kinded {
  const type = (get("type") ?? (tag === "input" ? "text" : "")).toLowerCase();
  if (type === "email") return { kind: "email", strong: true };
  if (type === "tel") return { kind: "phone", strong: true };
  if (type === "password") return { kind: "password", strong: false };
  const ac = (get("autoComplete") ?? get("autocomplete") ?? "").toLowerCase().trim().split(/\s+/).pop() ?? "";
  if (AUTOCOMPLETE[ac]) return { kind: AUTOCOMPLETE[ac], strong: true };
  const keys = [get("name"), get("id")].filter((v): v is string => v !== undefined && !v.startsWith("{"));
  for (const k of keys) for (const [re, kind] of STRONG_NAME) if (re.test(k.replace(NAME_PREFIX, ""))) return { kind, strong: true };
  const l = normalize(label).replace(LABEL_MARK, "");
  for (const [word, kind] of LABEL_WORDS) if (l.startsWith(word)) return { kind, strong: true };
  if (keys.some((k) => /^name$/i.test(k))) return { kind: "name", strong: false };
  return { kind: "other", strong: false };
}

// 화면 맥락 (파일 경로): 가입·로그인·프로필·문의·주문 화면이면 높음, 설정·관리·작업·대시보드면 낮음
const HIGH_CONTEXT = /(?:^|[/_.-])(?:sign-?up|register|join|log-?in|sign-?in|auth|profile|account|my-?page|contact|inquiry|support|checkout|order|cart|payment|booking|reserv)/i;
const LOW_CONTEXT = /(?:^|[/_.-])(?:settings?|admin|dashboard|tasks?|jobs?|config|manage|console|internal|cron|worker|ops)(?:[/_.-]|$)/i;

// 개인정보 폼의 확실성: 강한 신호(맥락이 낮지 않음) 또는 애매한 칸 + 높은 맥락이면 확실, 그 밖에 개인정보 칸이 있으면 불확실
function certaintyOf(fields: Field[], path: string): "certain" | "uncertain" | undefined {
  const personal = fields.filter((x) => isPersonal(x.kind));
  if (personal.length === 0) return undefined;
  const high = HIGH_CONTEXT.test(path);
  const low = LOW_CONTEXT.test(path) && !high;
  if (personal.some((x) => x.strong) && !low) return "certain";
  if (high) return "certain";
  return "uncertain";
}

// 수집 항목에서 뺄 칸: readOnly·disabled, 고정된 value
const fixedField = (get: (name: string) => string | undefined, has: (name: string) => boolean) =>
  has("readOnly") || has("readonly") || has("disabled") || get("value") !== undefined;
const UNNAMED = "(이름 없는 입력칸)";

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
    if (email) out.push({ name: (n.key as Node).name as string, kind: "email", strong: true, file, line: lineOf(n) });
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

// readOnly={false}·disabled={false}처럼 명시적으로 끈 속성
const isFalse = (el: Node, name: string) => {
  const e = attrExpr(el, name);
  return e?.type === "BooleanLiteral" && e.value === false;
};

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
      // readOnly·disabled·고정 value 칸은 사용자가 입력하지 않는다 (T213)
      if (fixedField(get, (a) => jsxAttr(n, a) !== undefined && !isFalse(n, a))) return;
      // register("email")의 이름은 name과 같다
      const reg = registerName(n);
      const getWithReg = (attrName: string) => (attrName === "name" ? (get("name") ?? reg) : get(attrName));
      const name = getWithReg("name") ?? get("id") ?? UNNAMED;
      // 라벨이 없으면 placeholder도 종류 신호로 쓴다
      const hint = label || get("placeholder") || "";
      const k = kindOf(asTag, getWithReg, hint);
      fields.push({ name, kind: k.kind, strong: k.strong, ...(label ? { label } : {}), file: f.path, line: lineOf(n) });
    });
    // zod 스키마의 이메일 필드는 그 파일의 첫 폼에 더한다
    if (scopeIndex === 0) fields.push(...zodFields.filter((z) => !fields.some((x) => x.name === z.name)));
    const certainty = certaintyOf(fields, f.path);
    if (!certainty) return [];
    // 폼 위치: <form> 줄, <form>이 없으면 첫 입력칸 줄 (파일 첫 줄이 아니라, T213)
    return [{ certainty, file: f.path, line: scope === ast ? fields[0]!.line : lineOf(scope), fields, consent: { present, optional_prechecked: optional, prechecked: precheckedAt } }];
  });
}

function formsIn(f: SourceFile): PersonalForm[] {
  const src = f.content!;
  const ast = isCodeFile(f.path) ? parseCode(f.path, src) : undefined;
  if (ast) return formsAst(f, ast);
  const code = isCodeFile(f.path) ? lex(src).code : src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
  const line = lineIndex(src);
  const blocks = findBlocks(code, "form");
  const blocksFound = blocks.length > 0;
  // <form> 없이 입력란만 있는 화면(React 등)은 파일 전체를 폼 하나로 본다
  const scopes = blocksFound ? blocks.map((b) => ({ text: b.inner, offset: b.innerStart, at: b.start })) : [{ text: code, offset: 0, at: 0 }];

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
      const get = (n: string) => attr(t.attrs, n);
      if (fixedField((n) => (get(n)?.startsWith("{") ? undefined : get(n)), (n) => get(n) !== undefined && get(n) !== "{false}")) continue;
      const name = get("name") ?? get("id") ?? UNNAMED;
      const k = kindOf(t.name, get, label || get("placeholder") || "");
      fields.push({ name, kind: k.kind, strong: k.strong, ...(label ? { label } : {}), file: f.path, line: line(offset + t.start) });
    }
    const certainty = certaintyOf(fields, f.path);
    if (!certainty) return [];
    return [{ certainty, file: f.path, line: blocksFound ? line(at) : fields[0]!.line, fields, consent: { present, optional_prechecked: optional, prechecked: precheckedAt } }];
  });
}

// collects_personal_info: 개인정보 폼이 있거나, 로그인·가입 함수 호출(services.yaml auth_calls)이 있음
export function formsDetector(authCalls: string[]): Detector {
  return {
  id: "forms",
  detect(ctx) {
    const files = ctx.files.filter((f) => f.content !== undefined && (isCodeFile(f.path) || isHtmlFile(f.path)));
    const forms = files.flatMap(formsIn);
    const strip = (x: PersonalForm): PersonalForm => {
      const out = { ...x };
      delete out.certainty;
      return out;
    };
    // 확실한 개인정보 폼만 personal_forms. 애매한 칸 이름만·관리 화면이면 uncertain_personal_forms (확인 필요까지만, T214)
    const personal_forms = forms.filter((x) => x.certainty === "certain").map(strip);
    const uncertain_personal_forms = forms.filter((x) => x.certainty === "uncertain").map(strip);
    const callRe = authCallPattern(authCalls);
    const signupApi = files.some((f) => isCodeFile(f.path) && !isAllTextExcluded(f.path) && new RegExp(callRe.source).test(lex(f.content!).code));
    return [
      { key: "personal_forms", value: personal_forms },
      { key: "uncertain_personal_forms", value: uncertain_personal_forms },
      { key: "collects_personal_info", value: personal_forms.length > 0 || signupApi },
    ];
  },
};
}
