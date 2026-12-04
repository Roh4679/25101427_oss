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

function result(id: string, src: string, path = "src/Signup.tsx") {
  const facts = [formsDetector(KB.authCalls), imagesDetector].flatMap((d) => d.detect({ root: "/", files: [file(path, src)], mode: "static" }));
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

describe("T213 개인정보 칸은 강한 신호로만 (2026-12-05 실사용 차단 오탐: 작업 설정 폼)", () => {
  const all = (path: string, src: string) => detect([file(path, src)]) as { personal_forms: PersonalForm[]; uncertain_personal_forms: PersonalForm[]; collects_personal_info: boolean };
  const TASK = `export default function Tasks() {
  return (
    <form>
      <label htmlFor="task-name">작업 이름</label>
      <Input id="task-name" />
      <Input id="task-category-name" />
      <Textarea name="description" />
      <Input name="timeout-min" type="number" />
      <Select name="goal" />
      <Input />
    </form>
  );
}`;
  it("작업 이름·task-category-name·description은 개인정보 칸이 아니다 → 개인정보 폼 없음", () => {
    const r = all("app/tasks/page.tsx", TASK);
    expect(r.personal_forms).toEqual([]);
    expect(r.uncertain_personal_forms).toEqual([]);
    expect(r.collects_personal_info).toBe(false);
  });
  it("강한 신호: type·autocomplete·라벨(낱말로 시작)·칸 이름 전체", () => {
    const src = `export const S = () => <form><Input type="tel" name="contact" /><input autoComplete="bday" name="b" /><label htmlFor="n">이름을 입력하세요</label><input id="n" name="who" /><input name="shipping_address" /></form>;`;
    expect(all("app/profile/page.tsx", src).personal_forms[0]!.fields.map((x) => x.kind)).toEqual(["phone", "birth", "name", "address"]);
  });
  it("애매한 칸 이름(name)만: 가입 화면이면 확실, 맥락을 모르면 불확실 → uncertain_personal_forms", () => {
    const src = `export default function P() { return <form><input name="name" /><button>보내기</button></form>; }`;
    expect(all("app/signup/page.tsx", src).personal_forms).toHaveLength(1);
    const r = all("app/feedback/page.tsx", src);
    expect(r.personal_forms).toEqual([]);
    expect(r.uncertain_personal_forms).toHaveLength(1);
    expect(r.collects_personal_info).toBe(false);
  });
  it("설정·관리 화면은 강한 신호여도 불확실", () => {
    const r = all("app/admin/settings/page.tsx", `export default function S() { return <form><input type="email" name="alert_email" /></form>; }`);
    expect(r.personal_forms).toEqual([]);
    expect(r.uncertain_personal_forms).toHaveLength(1);
  });
  it("readOnly·disabled·고정 value 칸은 빼고, 이름 없는 칸은 '(이름 없는 입력칸)', 폼 위치는 첫 입력칸 줄", () => {
    const src = `export default function J() {\n  return (\n    <div>\n      <input type="email" name="email" />\n      <input type="tel" name="phone" readOnly />\n      <input type="text" name="address" disabled />\n      <input name="birth" value="2000-01-01" />\n      <Input placeholder="휴대폰 번호" />\n    </div>\n  );\n}`;
    const f = all("app/join/page.tsx", src).personal_forms[0]!;
    expect(f.fields.map((x) => `${x.name}:${x.kind}`)).toEqual(["email:email", "(이름 없는 입력칸):phone"]);
    expect(f.line).toBe(4);
  });
});

describe("T214 불확실한 개인정보 폼 → 처리방침 등은 확인 필요까지만 (차단 없음)", () => {
  it("맥락 모름 + 애매한 칸 이름만 → policy-page needs_review", () => {
    const r = result("privacy/policy-page", `export default function P() { return <form><input name="name" /><button>보내기</button></form>; }`, "src/Feedback.tsx");
    expect(r).toMatchObject({ status: "needs_review", mitigated: true });
  });
});

describe("T197 alt: {...props}로 넘기는 이미지는 없음이 아니다", () => {
  it("스프레드 속성이 있으면 alt가 있을 수 있어 missing에 넣지 않는다, 그냥 없으면 missing", () => {
    const facts = imagesDetector.detect({ root: "/", files: [file("src/A.tsx", `export const A = (p) => <><img {...p} /><Image src="/a.png" /><img alt="" src="/b.png" /></>;`)], mode: "static" });
    expect(facts[0]!.value).toMatchObject({ total: 3, missing: 1, items: [{ file: "src/A.tsx", line: 1 }] });
  });
});
