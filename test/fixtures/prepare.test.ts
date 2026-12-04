import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readGit } from "../../src/adapters/git.js";
import { scan } from "../../src/scan.js";
import { confirmedFixtures, fixtureKeys, prepareFixture } from "./prepare.js";

const fixture = (name: string) => join(import.meta.dirname, "../../fixtures/intentional", name);

describe("데모 출력의 위치가 실제 문제 줄을 가리킨다", () => {
  it("signup-app: 선택 동의 기본 체크 → pages/signup.tsx:30 (defaultChecked 줄)", () => {
    const r = scan(prepareFixture(fixture("signup-app")), {}, { network: false, region: "kr" }).report.results.find((x) => x.id === "privacy/consent-checkbox")!;
    expect(r.message).toBe("선택 동의가 미리 체크되어 있습니다.");
    expect(r.findings.map((f) => f.location)).toEqual([{ file: "pages/signup.tsx", line: 30 }]);
  });
  it("leaky-keys-app: 키 노출 위치에 변수 이름과 마스킹 값", () => {
    const r = scan(prepareFixture(fixture("leaky-keys-app")), {}, { network: false, region: "kr" }).report.results.find((x) => x.id === "security/secret-exposure")!;
    expect(r.findings.map((f) => `${f.location?.file}:${f.location?.line} ${f.detail}`)).toEqual([
      ".env:1 (git에 올라가 있음)",
      ".env:1 VITE_OPENAI_API_KEY=sk-p****",
      "src/main.js:3 OPENAI_API_KEY=sk-p****",
    ]);
  });
});

describe("자연 발생 fixture: 정답지 확정 전에는 실행하지 않는다 (사용자 결정 2026-12-05)", () => {
  // 사용자가 정답을 다 붙이기 전에 도구 결과를 보면 안 된다 (평가 오염)
  const natural = (files: Record<string, string>) => {
    const dir = join(mkdtempSync(join(tmpdir(), "vs-nat-")), "fixtures", "natural", "some-app");
    mkdirSync(dir, { recursive: true });
    for (const [f, c] of Object.entries(files)) writeFileSync(join(dir, f), c);
    return dir;
  };
  it("expected.json이 없으면 준비를 거부한다 (초안 expected.draft.json만 있어도)", () => {
    expect(() => prepareFixture(natural({ "index.html": "<p>x</p>" }))).toThrow(/정답지가 확정되지 않은 자연 발생 fixture/);
    expect(() => prepareFixture(natural({ "index.html": "<p>x</p>", "expected.draft.json": "{}" }))).toThrow(/정답지가 확정되지 않은/);
  });
  it("expected.json이 있으면 준비한다, 목록 함수도 확정된 앱만", () => {
    const dir = natural({ "index.html": "<p>x</p>", "expected.json": "{}" });
    expect(() => prepareFixture(dir)).not.toThrow();
    mkdirSync(join(dir, "..", "draft-app"));
    expect(confirmedFixtures(join(dir, ".."))).toEqual([dir]);
  });
});

describe("prepareFixture (실제 git 상태)", () => {
  it("clean-app: .env를 만들고, .gitignore가 무시해 추적되지 않는다 (T73)", () => {
    const root = prepareFixture(fixture("clean-app"));
    expect(readFileSync(join(root, ".env"), "utf8")).toContain("FAKE_TEST");
    const git = readGit(root, [".env", "package.json"])!;
    expect(git.ignored).toEqual([".env"]);
    expect(git.tracked).not.toContain(".env");
    expect(git.tracked).toContain("package.json");
  });

  it("leaky-keys-app: 가짜 키는 준비할 때 만들어 넣는다 (저장소에는 자리표시만)", () => {
    const keys = fixtureKeys(fixture("leaky-keys-app"));
    const root = prepareFixture(fixture("leaky-keys-app"));
    const main = readFileSync(join(root, "src/main.js"), "utf8");
    expect(main).toContain(keys.FAKE_KEY_HARDCODED);
    expect(main).not.toContain("FAKE_KEY_");
    expect(readFileSync(join(root, ".env"), "utf8")).toBe(`VITE_OPENAI_API_KEY=${keys.FAKE_KEY_ENV}\n`);
    // 저장소의 앱 파일과 준비 파일에는 키 모양 문자열이 없다
    for (const f of ["src/main.js", "fixture.setup.json"]) expect(readFileSync(join(fixture("leaky-keys-app"), f), "utf8")).not.toMatch(/sk-proj-[A-Za-z0-9_-]{20,}/);
  });

  it("leaky-keys-app: .gitignore가 없어 .env가 커밋된다", () => {
    const root = prepareFixture(fixture("leaky-keys-app"));
    const git = readGit(root, [".env"])!;
    expect(git.tracked).toContain(".env");
    expect(git.ignored).toEqual([]);
  });

  it("정답지·준비 파일은 복사하지 않는다", () => {
    const root = prepareFixture(fixture("clean-app"));
    expect(existsSync(join(root, "expected.json"))).toBe(false);
    expect(existsSync(join(root, "fixture.setup.json"))).toBe(false);
  });
});
