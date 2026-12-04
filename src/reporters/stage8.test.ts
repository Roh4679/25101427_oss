import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { imageInventory, provided, readAnswers } from "../checklist/index.js";
import { loadDefaultKnowledge, scan } from "../scan.js";
import type { Report } from "../types.js";
import { fixtureKeys, prepareFixture } from "../../test/fixtures/prepare.js";
import { renderExplain, renderStale } from "./explain.js";
import { renderHtml } from "./html.js";
import { renderMarkdown } from "./markdown.js";
import { renderFixPrompt } from "./prompt.js";
import { renderSarif, SARIF_SCHEMA } from "./sarif.js";

const REPO = join(import.meta.dirname, "../..");
const KB = loadDefaultKnowledge();
const fixture = (name: string) => prepareFixture(join(REPO, "fixtures/intentional", name));
const reportOf = (name: string): { root: string; report: Report } => {
  const root = fixture(name);
  return { root, report: scan(root, {}, { network: false, region: "kr" }, KB).report };
};
const leaky = reportOf("leaky-keys-app");
const signup = reportOf("signup-app");
// 준비할 때 넣은 가짜 키 원문 (리포트에는 앞 4자만 나와야 한다)
const RAW = fixtureKeys(join(REPO, "fixtures/intentional/leaky-keys-app"));
const RAW_KEYS = Object.values(RAW);

describe("fix --rule: AI 수정 요청문", () => {
  it("비밀값은 마스킹된 값만 (원문 키가 없다)", () => {
    const r = leaky.report.results.find((x) => x.id === "security/secret-exposure")!;
    const prompt = renderFixPrompt(leaky.report, r);
    expect(prompt).toContain("VITE_OPENAI_API_KEY=sk-p****");
    expect(prompt).toContain("src/main.js:3 OPENAI_API_KEY=sk-p****");
    for (const raw of RAW_KEYS) expect(prompt).not.toContain(raw);
    expect(prompt).toContain("실제 키를 코드나 이 대화에 쓰지 말고");
  });
  it("모든 형식의 리포트에도 원문 키가 없다", () => {
    for (const out of [renderSarif(leaky.report), renderMarkdown(leaky.report), renderHtml(leaky.report), JSON.stringify(leaky.report)])
      for (const raw of RAW_KEYS) expect(out).not.toContain(raw);
  });
  it("처리방침 요청문: 찾아본 곳, 새로 만들 처리방침 항목, 법적 문구는 사람이 확인", () => {
    const r = signup.report.results.find((x) => x.id === "privacy/policy-page")!;
    const prompt = renderFixPrompt(signup.report, r);
    expect(prompt).toMatch(/찾아본 곳\(여기서 찾지 못함\): 라우트 \d+개/);
    expect(prompt).toContain("- 수집 항목: 이름, 이메일, 전화번호, 생년월일, 성별, 주소");
    expect(prompt).toContain("사람이 확인하도록 표시해 주세요");
    expect(prompt).toContain("법률 자문이 아닙니다");
  });
});

describe("SARIF 2.1.0", () => {
  const sarif = JSON.parse(renderSarif(signup.report));
  it("필수 필드: $schema, version, runs[].tool.driver.name, results[].message.text·ruleId·locations", () => {
    expect(sarif.$schema).toBe(SARIF_SCHEMA);
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs).toHaveLength(1);
    const run = sarif.runs[0];
    expect(run.tool.driver).toMatchObject({ name: "vibe-signoff", version: expect.any(String) });
    expect(run.results.length).toBeGreaterThan(0);
    for (const res of run.results) {
      expect(typeof res.message.text).toBe("string");
      expect(res.message.text.length).toBeGreaterThan(0);
      expect(["error", "warning", "note", "none"]).toContain(res.level);
      expect(run.tool.driver.rules[res.ruleIndex].id).toBe(res.ruleId);
      // GitHub 코드 스캐닝: 결과마다 파일 위치가 있어야 보인다
      const loc = res.locations[0].physicalLocation;
      expect(loc.artifactLocation.uri).toMatch(/^[^/\\][^\\]*$/); // 상대 경로, / 구분자
      expect(loc.region.startLine).toBeGreaterThanOrEqual(1);
    }
    for (const rule of run.tool.driver.rules) {
      expect(rule.shortDescription.text.length).toBeGreaterThan(0);
      expect(rule.properties["security-severity"]).toMatch(/^\d+\.\d$/);
    }
  });
  it("통과·N/A는 결과에 없고, 위치 없는 결과(없어서 문제)는 대표 파일(package.json)에 붙인다", () => {
    const ids = new Set(sarif.runs[0].results.map((r: { ruleId: string }) => r.ruleId));
    expect(ids.has("ux/terms-page")).toBe(false);
    const policy = sarif.runs[0].results.find((r: { ruleId: string }) => r.ruleId === "privacy/policy-page");
    expect(policy.locations[0].physicalLocation.artifactLocation.uri).toBe("package.json");
    expect(policy.level).toBe("error");
    expect(policy.message.text).toContain("찾아본 곳");
    const consent = sarif.runs[0].results.find((r: { ruleId: string }) => r.ruleId === "privacy/consent-checkbox");
    expect(consent.locations[0].physicalLocation).toMatchObject({ artifactLocation: { uri: "pages/signup.tsx" }, region: { startLine: 30 } });
  });
});

describe("Markdown·HTML", () => {
  it("Markdown: 점수·판정, 영역 표, 항목, 면책 문구", () => {
    const md = renderMarkdown(signup.report);
    expect(md).toContain("**종합 점수 56 / 100** — ⛔ 배포 차단");
    expect(md).toContain("| 개인정보 |");
    expect(md).toContain("### ⛔ [치명] `privacy/policy-page` — 실패");
    expect(md).toContain("법률 자문이 아니고");
  });
  it("HTML: 사용자 코드에서 온 값은 이스케이프 (스크립트가 실행되지 않음)", () => {
    const evil = structuredClone(signup.report);
    evil.project.name = '<script>alert("x")</script>';
    evil.results.find((r) => r.id === "privacy/consent-checkbox")!.findings[0]!.detail = "<img src=x onerror=alert(1)>";
    const html = renderHtml(evil);
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toMatch(/^<!doctype html>/);
  });
  it("지원 범위 밖이면 참고 점수(신뢰 낮음), 해결 방법 없음", () => {
    const { report } = reportOf("expo-app");
    for (const out of [renderMarkdown(report), renderHtml(report)]) {
      expect(out).toContain("참고 점수");
      expect(out).toContain("신뢰 낮음");
      expect(out).not.toContain("해결</b>");
      expect(out).not.toContain("**해결**");
    }
  });
});

describe("explain, knowledge --stale", () => {
  it("explain: 가중치 근거와 조문 후보", () => {
    const out = renderExplain(KB.obligations.find((o) => o.id === "commerce/terms-display")!);
    expect(out).toContain("L3 × I2 × P3 = 18 → 치명 (가중치 10)");
    expect(out).toContain("조문: 확인 전");
    expect(out).toContain("법 제10조 제1항 제5호");
  });
  it("--stale: 미확인 조문, 확인한 지 오래된 조문", () => {
    const o = structuredClone(KB.obligations.find((x) => x.id === "privacy/policy-page")!);
    o.principle = { ...o.principle!, article: "제30조", source: "https://www.law.go.kr/x", verified_at: "2025-01-01" };
    expect(renderStale([o], 365, new Date("2026-11-29"))).toContain("확인한 지 697일");
    expect(renderStale([o], 1000, new Date("2026-11-29"))).toContain("지난 의무가 없습니다");
    expect(renderStale(KB.obligations, 365)).toContain("조문 미확인");
  });
});

describe("수동 체크리스트", () => {
  it("3개 항목, 법령별 요약·보안 요약·이미지 목록 제공", () => {
    expect(KB.checklist.map((c) => c.id)).toEqual(["manual/image-copyright", "manual/korean-law", "manual/other-risks"]);
    const law = provided(KB.checklist[1]!, signup.report, []);
    expect(law.join()).toContain("개인정보 보호법: privacy/policy-page 실패 (조문 확인 전)");
    const inv = imageInventory([
      { path: "public/logo.png" },
      { path: "src/a.jsx", content: '<img src="https://cdn.example.com/x.jpg" alt="x" />' },
    ]);
    expect(inv).toEqual({ local: ["public/logo.png"], external: ["https://cdn.example.com/x.jpg (src/a.jsx:1)"] });
  });
  it("저장된 답은 리포트에 참고용으로 붙고 점수는 그대로", () => {
    const root = fixture("clean-app");
    writeFileSync(join(root, "signoff.checklist.json"), JSON.stringify({ answered_at: "2026-11-29", answers: { "manual/image-copyright": { answer: "yes" } } }));
    const { report } = scan(root, {}, { network: false, region: "kr" }, KB);
    expect(report.checklist).toEqual([
      { id: "manual/image-copyright", question: KB.checklist[0]!.question, answer: "yes", answered_at: "2026-11-29" },
      { id: "manual/korean-law", question: KB.checklist[1]!.question, answer: "skip", answered_at: "2026-11-29" },
      { id: "manual/other-risks", question: KB.checklist[2]!.question, answer: "skip", answered_at: "2026-11-29" },
    ]);
    expect(report.score.total).toBe(100);
    const warn: string[] = [];
    writeFileSync(join(root, "bad.json"), "{");
    expect(readAnswers(join(root, "bad.json"), KB.checklist, (m) => warn.push(m))).toBeUndefined();
    expect(warn).toHaveLength(1);
  });
});

describe("CLI (빌드 없이 tsx로 실제 실행)", () => {
  const run = (args: string[]) =>
    promisify(execFile)(process.execPath, [join(REPO, "node_modules/tsx/dist/cli.mjs"), join(REPO, "src/cli.ts"), ...args], { cwd: REPO }).then(
      (r) => ({ code: 0, out: r.stdout, err: r.stderr }),
      (e: { code: number; stdout: string; stderr: string }) => ({ code: e.code, out: e.stdout, err: e.stderr }),
    );
  it("한국어 도움말·오류, 종료 코드", async () => {
    const help = await run(["--help"]);
    expect(help.code).toBe(0);
    expect(help.out).toContain("사용법: vibe-signoff [옵션] [명령]");
    expect(help.out).not.toMatch(/Usage:|Options:|Commands:/);
    const bad = await run(["scan", "--format", "pdf"]);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("명령줄 오류: --format <format>에 쓸 수 없는 값입니다: pdf (선택: terminal, json, markdown, html, sarif)");
    expect((await run(["fix", "--rule", "no/such", "."])).err).toContain("지식 베이스에 없는 의무입니다");
  }, 60_000);
  it("fix --rule (leaky-keys-app): 마스킹된 값만", async () => {
    const r = await run(["fix", "--rule", "security/secret-exposure", leaky.root]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("sk-p****");
    for (const raw of RAW_KEYS) expect(r.out).not.toContain(raw);
    expect(RAW_KEYS).toHaveLength(2);
    expect(readFileSync(join(leaky.root, ".env"), "utf8")).toContain(RAW.FAKE_KEY_ENV); // 원문은 파일에만 있다
  }, 60_000);
});
