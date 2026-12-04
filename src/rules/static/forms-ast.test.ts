import { describe, expect, it } from "vitest";
import { evaluate } from "../../knowledge/evaluate.js";
import { loadDefaultKnowledge } from "../../scan.js";
import { buildResults } from "../../score/results.js";
import type { SourceFile } from "../../types.js";
import { formsDetector, type PersonalForm } from "./forms.js";
import { imagesDetector } from "./images.js";

// 정밀도 재설계 4단계: 폼·이미지 AST (scoring.md T194~). "있어서 문제"는 강한 증거, "없어서 문제"는 약한 증거
const KB = loadDefaultKnowledge();
const file = (path: string, content: string): SourceFile => ({ path, content });
const detect = (files: SourceFile[]) => Object.fromEntries(formsDetector(KB.authCalls).detect({ root: "/", files, mode: "static" }).map((f) => [f.key, f.value]));
const forms = (src: string) => detect([file("src/Signup.tsx", src)]).personal_forms as PersonalForm[];

function result(id: string, src: string) {
  const facts = [formsDetector(KB.authCalls), imagesDetector].flatMap((d) => d.detect({ root: "/", files: [file("src/Signup.tsx", src)], mode: "static" }));
  const map = new Map<string, unknown>([["scan_mode", "static"], ...facts.map((f) => [f.key, f.value] as [string, unknown])]);
  const evals = new Map(KB.obligations.map((o) => [o.id, evaluate(o, map, "static", KB.labels)]));
  return buildResults(KB.obligations, evals, {}, "static").results.find((r) => r.id === id)!;
}

const EMAIL = `<input type="email" name="email" />`;

describe("T194 선택 동의 미리 체크 (강한 증거 → 확실, 차단 유지)", () => {
  it("useState(true)로 만든 상태를 checked에 넘김 → 미리 체크 (그 체크박스 줄)", () => {
    const src = `export function S() {\n  const [ad, setAd] = useState(true);\n  return <form>${EMAIL}<label><input type="checkbox" required /> (필수) 개인정보 수집 동의</label>\n<label><input type="checkbox" checked={ad} onChange={() => setAd(!ad)} /> (선택) 마케팅 수신 동의</label></form>;\n}`;
    expect(forms(src)[0]!.consent).toEqual({ present: true, optional_prechecked: true, prechecked: [{ file: "src/Signup.tsx", line: 4 }] });
    expect(result("privacy/consent-checkbox", src)).toMatchObject({ status: "fail", mitigated: false });
  });
  it("defaultChecked·checked={true}도 미리 체크, useState(false)는 아님", () => {
    const a = `export const S = () => <form>${EMAIL}<label><input type="checkbox" defaultChecked /> (선택) 이벤트 알림 동의</label></form>;`;
    const b = `export function S() { const [ad] = useState(false); return <form>${EMAIL}<label><input type="checkbox" checked={ad} /> (선택) 이벤트 알림 동의</label></form>; }`;
    expect(forms(a)[0]!.consent.optional_prechecked).toBe(true);
    expect(forms(b)[0]!.consent).toMatchObject({ present: true, optional_prechecked: false });
  });
});

describe("T195 커스텀 체크박스 컴포넌트", () => {
  it("<Checkbox label=\"… 동의\" />, <Checkbox>… 동의</Checkbox>도 동의 체크박스", () => {
    expect(forms(`export const S = () => <form>${EMAIL}<Checkbox label="(필수) 개인정보 수집·이용 동의" /></form>;`)[0]!.consent.present).toBe(true);
    expect(forms(`export const S = () => <form>${EMAIL}<ui.Checkbox>(필수) 약관 동의</ui.Checkbox></form>;`)[0]!.consent.present).toBe(true);
    expect(result("privacy/consent-checkbox", `export const S = () => <form>${EMAIL}<Checkbox label="(필수) 개인정보 수집·이용 동의" /></form>;`).status).toBe("pass");
  });
});

describe("T196 체크박스 없음 (약한 증거) → 정적만이면 확인 필요, 차단 없음", () => {
  it("이메일 입력란만 있고 동의 체크박스가 없음", () => {
    expect(result("privacy/consent-checkbox", `export const S = () => <form>${EMAIL}<button>가입</button></form>;`)).toMatchObject({ status: "needs_review", mitigated: true });
  });
});

describe("T203 대문자 폼 컴포넌트·폼 라이브러리 (2026-12-05 실사용 확인)", () => {
  const kinds = (src: string) => forms(src).flatMap((f) => f.fields.map((x) => `${x.name}:${x.kind}`));
  it("shadcn <Input id=\"email\" type=\"email\">, <Textarea name=\"address\">, <ui.Input placeholder=\"휴대폰 번호\">를 필드로", () => {
    expect(kinds(`export const S = () => <form><Input id="email" type="email" /><Textarea name="address" /><ui.Input name="contact" placeholder="휴대폰 번호" /></form>;`)).toEqual([
      "email:email",
      "address:address",
      "contact:phone",
    ]);
  });
  it("비밀번호뿐이면 개인정보 폼이 아니다 (<Input id=\"password\" type=\"password\">)", () => {
    expect(forms(`export const S = () => <form><Input id="password" type="password" /></form>;`)).toEqual([]);
  });
  it("react-hook-form {...register(\"email\")}의 이름, zod z.string().email() 스키마도 신호", () => {
    expect(kinds(`export const S = () => <form><input {...register("email")} /><Input {...register("phone")} /></form>;`)).toEqual(["email:email", "phone:phone"]);
    const zodOnly = `const schema = z.object({ contact: z.string().email() });\nexport const S = () => <form><Input {...field} /></form>;`;
    expect(kinds(zodOnly)).toContain("contact:email");
  });
});

describe("T197 alt: {...props}로 넘기는 이미지는 없음이 아니다", () => {
  it("스프레드 속성이 있으면 alt가 있을 수 있어 missing에 넣지 않는다, 그냥 없으면 missing", () => {
    const facts = imagesDetector.detect({ root: "/", files: [file("src/A.tsx", `export const A = (p) => <><img {...p} /><Image src="/a.png" /><img alt="" src="/b.png" /></>;`)], mode: "static" });
    expect(facts[0]!.value).toMatchObject({ total: 3, missing: 1, items: [{ file: "src/A.tsx", line: 1 }] });
  });
});
