import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadServices } from "../../knowledge/services.js";
import { renderTerminal } from "../../reporters/terminal.js";
import { loadDefaultKnowledge, scan } from "../../scan.js";
import { platformsDetector } from "../../scanner/services.js";
import { exitCodeOf, summarize } from "../../score/index.js";
import type { Detector, Result, SourceFile } from "../../types.js";
import { prepareFixture } from "../../../test/fixtures/prepare.js";
import { authDetector } from "./auth.js";

// 실제 프로젝트(SleepCoach, trip_help_web)에서 나온 문제 재현 (2026-11-29)
const file = (path: string, content: string): SourceFile => ({ path, content });
const run = (d: Detector, files: SourceFile[]) =>
  Object.fromEntries(d.detect({ root: "/", files, mode: "static" }).map((f) => [f.key, f.value])) as Record<string, unknown>;
const SERVICES = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml"));
const fixture = (name: string) => prepareFixture(join(import.meta.dirname, "../../../fixtures/intentional", name));

describe("인증 신호 (auth_signals)", () => {
  it("라이브러리·호출·화면 이름·화면 파일", () => {
    const out = run(authDetector(SERVICES.auth, SERVICES.auth_calls), [
      file("package.json", '{\n  "dependencies": {\n    "next-auth": "4"\n  }\n}'),
      file("screens/LoginScreen.tsx", "export default function LoginScreen() { return auth().signInWithEmailAndPassword(e, p); }"),
      file("app/signup/page.tsx", "export default function Page() { return null; }"),
    ]);
    expect((out.auth_signals as { kind: string; name: string }[]).map((s) => `${s.kind}:${s.name}`)).toEqual([
      "library:NextAuth",
      "call:signInWithEmailAndPassword",
      "screen:LoginScreen",
      "screen:signup",
    ]);
  });
  it("통과 케이스: 인증과 무관한 코드·주석·테스트 파일은 신호가 아니다", () => {
    const out = run(authDetector(SERVICES.auth, SERVICES.auth_calls), [
      file("src/a.ts", "// supabase.auth.signInWithOAuth()\nexport const x = 1;"),
      file("src/Login.test.tsx", "function LoginScreen() {}"),
    ]);
    expect(out.auth_signals).toEqual([]);
  });
});

describe("인증 신호 강도 (사용자 결정 2026-11-29)", () => {
  it("강한 신호(로그인 호출) — oauth-login-app: 개인정보 수집 확정, 처리방침 흔적 없음 → 차단", () => {
    const { report } = scan(fixture("oauth-login-app"), {}, { network: false, region: "kr" });
    const by = (id: string) => report.results.find((r) => r.id === id)!;
    expect(by("privacy/policy-page")).toMatchObject({ status: "fail" });
    expect(report.score).toMatchObject({ verdict: "blocked", blockers: ["privacy/policy-page"] });
    // 입력 폼이 없어 동의 절차는 확인할 수 없다 → 확인 필요 (차단 아님)
    expect(by("privacy/consent-checkbox")).toMatchObject({ status: "needs_review", mitigated: true });
    expect(by("privacy/consent-checkbox").message).toContain("입력 폼을 찾지 못해 동의 절차를 확인하지 못했습니다");
    // 해외 서비스(Supabase) 고지 안내가 처리방침 항목으로 붙는다
    expect(by("privacy/policy-page").findings[0]!.policyTodo?.map((t) => t.item)).toContain("해외 서버로 이전될 수 있음: Supabase");
  });

  it("약한 신호(라이브러리·화면 이름만) — 확인 필요, 차단 아님", () => {
    const root = mkdtempSync(join(tmpdir(), "vs-weak-"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { next: "14", "next-auth": "4" } }));
    mkdirSync(join(root, "app/login"), { recursive: true });
    writeFileSync(join(root, "app/login/page.tsx"), "export default function LoginPage() { return <main>로그인</main>; }");
    const { report } = scan(root, {}, { network: false, region: "kr" });
    const policy = report.results.find((r) => r.id === "privacy/policy-page")!;
    expect(policy).toMatchObject({ status: "needs_review" });
    expect(policy.message).toContain("로그인·회원가입 기능은 있지만 개인정보 입력란을 찾지 못했습니다");
    expect(report.score.blockers).toEqual([]);
  });
});

describe("재현(SleepCoach): 지원 범위 밖 유형", () => {
  it("React Native·Expo·Flutter·Electron 감지 (services.yaml unsupported)", () => {
    const d = platformsDetector(SERVICES.unsupported);
    expect(run(d, [file("package.json", '{"dependencies":{"expo":"52","react-native":"0.76"}}')]).unsupported_platforms).toMatchObject([
      { name: "React Native", kind: "모바일 앱" },
      { name: "Expo", kind: "모바일 앱" },
    ]);
    expect(run(d, [file("pubspec.yaml", "name: app")]).unsupported_platforms).toMatchObject([{ name: "Flutter" }]);
    expect(run(d, [file("package.json", '{"devDependencies":{"electron":"30"}}')]).unsupported_platforms).toMatchObject([{ kind: "데스크톱 앱" }]);
    expect(run(d, [file("package.json", '{"dependencies":{"next":"14"}}')]).unsupported_platforms).toEqual([]);
  });

  it("expo-app: 판정 참고용, 종료 코드 3, 맨 위 경고, 웹 기준 해결 방법 숨김", () => {
    const { report } = scan(fixture("expo-app"), {}, { network: false, region: "kr" });
    expect(report.score).toMatchObject({ verdict: "reference", blockers: [] });
    expect(report.unsupported).toEqual([
      { name: "React Native", kind: "모바일 앱" },
      { name: "Expo", kind: "모바일 앱" },
    ]);
    expect(exitCodeOf(report.score.verdict)).toBe(3);
    const out = renderTerminal(report);
    expect(out.split("\n")[2]).toContain("⚠️ 지원 범위 밖: 모바일 앱 (React Native, Expo)");
    expect(out).toContain("ℹ️ 참고용 (판정 없음)");
    expect(out).toContain(`참고 점수   ${report.score.total} / 100 (신뢰 낮음)`);
    expect(out).not.toContain("종합 점수");
    expect(out).not.toContain("해결:");
    expect(out).not.toContain('alt=""');
    // 로그인 화면이 TextInput이라 폼은 못 찾지만 signInWithEmailAndPassword 호출(강한 신호)로 개인정보 수집 확정 → 처리방침 실패
    // (참고용이라 차단 판정은 하지 않는다)
    expect(report.results.find((r) => r.id === "privacy/policy-page")!.status).toBe("fail");
  });

  it("참고용이면 치명 실패가 있어도 차단 판정·상한을 적용하지 않는다", () => {
    const fail = { id: "a/b", category: "security", check: "auto", status: "fail", score: 0, factors: { L: 3, I: 3, P: 3 }, risk: 27, grade: "critical", weight: 10, mitigated: false, confirmed: false, findings: [] } as Result;
    const ok = { ...fail, id: "c/d", status: "pass", score: 1, grade: "high", weight: 30 } as Result;
    expect(summarize([fail, ok], true)).toMatchObject({ verdict: "reference", total: 75, blockers: [] });
    expect(summarize([fail, ok])).toMatchObject({ verdict: "blocked", total: 59 });
  });
});

it("지식 베이스가 읽힌다 (회귀 방지)", () => {
  expect(loadDefaultKnowledge().obligations.length).toBeGreaterThan(20);
});
