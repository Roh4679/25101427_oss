import { describe, expect, it } from "vitest";
import { evaluate } from "../knowledge/evaluate.js";
import { loadDefaultKnowledge } from "../scan.js";
import { buildResults } from "../score/results.js";
import { textDetector } from "../rules/static/text.js";
import type { PageRoute, SourceFile } from "../types.js";
import { routesDetector } from "./routes/index.js";

// 정밀도 재설계 3단계: 흔적 단어(trace)와 페이지 본문은 보이는 글자에서만 (scoring.md T189~)
const KB = loadDefaultKnowledge();
const file = (path: string, content: string): SourceFile => ({ path, content });
const PAY = { payment_sdks: [{ name: "Stripe", file: "package.json", line: 1 }] };
const PERSONAL = { collects_personal_info: true, personal_forms: [{ file: "a.tsx", line: 1, fields: [{ name: "email", kind: "email" }], consent: { present: true, optional_prechecked: false, prechecked: [] } }] };

function result(id: string, files: SourceFile[], extra: Record<string, unknown>) {
  const facts = [textDetector, routesDetector()].flatMap((d) => d.detect({ root: "/", files, mode: "static" }));
  const map = new Map<string, unknown>([["scan_mode", "static"], ...facts.map((f) => [f.key, f.value] as [string, unknown]), ...Object.entries(extra)]);
  const evals = new Map(KB.obligations.map((o) => [o.id, evaluate(o, map, "static", KB.labels)]));
  return buildResults(KB.obligations, evals, {}, "static").results.find((r) => r.id === id)!;
}

describe("T189 데이터 속 흔적 단어가 차단을 풀던 문제 (차단 누락 재현)", () => {
  it("환불 정책: 흔적 단어가 비교값(data)에만 있으면 확실한 실패 → 차단", () => {
    const r = result("commerce/refund-policy", [file("src/Checkout.tsx", `export function C({ tab }) { if (tab === "환불정책") open(); return <p>결제</p>; }`)], PAY);
    expect(r).toMatchObject({ status: "fail", mitigated: false });
  });
  it("처리방침: 흔적 단어가 데이터 값에만 있으면 확실한 실패 → 차단", () => {
    const r = result("privacy/policy-page", [file("src/docs.ts", `export const DOC = { kind: "개인정보처리방침" };`)], PERSONAL);
    expect(r).toMatchObject({ status: "fail", mitigated: false });
  });
  it("흔적 단어가 보이는 글자에 있으면 지금처럼 확인 필요 (페이지를 못 찾았을 뿐일 수 있음)", () => {
    const r = result("commerce/refund-policy", [file("src/Checkout.tsx", `export const C = () => <p>환불정책은 고객센터에 문의하세요</p>;`)], PAY);
    expect(r).toMatchObject({ status: "needs_review", mitigated: true });
  });
});

describe("T190 페이지 본문은 보이는 글자만", () => {
  it("페이지 파일의 데이터 값은 본문(text)에 넣지 않는다", () => {
    const page = file("app/privacy/page.tsx", `export default function P() { const m = { k: "수집하는 개인정보 항목" }; return <main><h1>개인정보처리방침</h1><p>보유 기간은 1년</p></main>; }`);
    const pages = routesDetector().detect({ root: "/", files: [page, file("package.json", `{"dependencies":{"next":"15"}}`)], mode: "static" })[0]!.value as PageRoute[];
    const text = pages.find((p) => p.path === "/privacy")!.text!;
    expect(text).toContain("보유 기간은 1년");
    expect(text).not.toContain("수집하는 개인정보 항목");
  });
});
