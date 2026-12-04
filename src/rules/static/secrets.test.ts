import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fakeKey } from "../../../test/fake-key.js";
import { loadServices } from "../../knowledge/services.js";
import { scan } from "../../scan.js";
import type { SourceFile } from "../../types.js";
import { entropy, secretsDetector, wordShaped } from "./secrets.js";

// 키 탐지 정확도 (2026-12-05, docs/scoring.md T167~). 키는 모두 실행할 때 만든다 (test/fake-key.ts).
const SV = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml"));
const file = (path: string, content: string): SourceFile => ({ path, content });
type Item = { rule: string; via: string; reason?: string; file: string; line: number; masked: string };
function detect(files: SourceFile[], allow: string[] = []) {
  const facts = secretsDetector({ ignored: () => true }, SV.env_names, SV.secret_detection, allow).detect({ root: "/", files, mode: "static" });
  const get = (k: string) => facts.find((f) => f.key === k)!.value as Item[];
  return { exposed: get("secrets_exposed"), suspected: get("secrets_suspected"), ignored: get("secrets_ignored") };
}
// 코드 한 줄 → 확실(exposed) / 확인 필요(suspected, 이유) / 제외
function verdict(line: string): string {
  const r = detect([file("src/a.ts", line)]);
  return r.exposed.length > 0 ? "certain" : r.suspected.length > 0 ? `review:${r.suspected[0]!.reason}` : "drop";
}

const PROJ = fakeKey("sk-proj-", 48, "proj"); // 무작위 모양, 서비스 형식(sk-proj- + 40자 이상)
const AWS = fakeKey("AKIA", 16, "aws", "upper_digit"); // A-Z2-7 16자: 대·소문자 혼합이 아니어도 확실
const UUID = "550e8400-e29b-41d4-a716-446655440000";
const HEX40 = fakeKey("", 40, "hex", "hex");
const BODY30 = fakeKey("", 30, "generic"); // 접두사 sk- 뒤 30자: 서비스 형식(48자)이 아닌 일반 패턴

describe("단어 조합 모양·엔트로피 (순수 함수)", () => {
  it("단어 = 영문자로만 된 조각. 조각이 2개 이상이고 모두 단어면 단어 조합", () => {
    expect(wordShaped("runner-queue-processing-worker")).toBe(true); // kebab 이름
    expect(wordShaped("SETTINGS_PANEL_HEADER")).toBe(true);
    expect(wordShaped("runner-queue-v2")).toBe(false); // 숫자가 섞인 조각은 단어가 아니다
    expect(wordShaped(UUID)).toBe(false);
    expect(wordShaped("IOSFODNNABCDEFGH")).toBe(false); // 조각 하나 (AWS 본문이 영문자뿐일 수 있다)
  });
  it("엔트로피: 반복은 0, 16진수는 최대 4.0", () => {
    expect(entropy("aaaaaaaa")).toBe(0);
    expect(entropy("0123456789abcdef")).toBe(4);
  });
  it("가짜 키 생성기: 결정적이고 일반 패턴 본문은 대·소문자·숫자가 섞여 있다 (아래 테스트의 전제)", () => {
    expect(fakeKey("sk-proj-", 48, "proj")).toBe(PROJ);
    expect(BODY30).toMatch(/[A-Z]/);
    expect(BODY30).toMatch(/[a-z]/);
    expect(BODY30).toMatch(/[0-9]/);
  });
});

describe("확실성 단계 (T167~T174)", () => {
  it("T167 서비스 형식 + 높은 엔트로피 → 확실 (OpenAI 프로젝트 키, AWS 대문자+숫자)", () => {
    expect(verdict(`const k = "${PROJ}";`)).toBe("certain");
    expect(verdict(`const id = "${AWS}";`)).toBe("certain");
  });
  it("T168 kebab 이름·단어 조합·반복 → 제외", () => {
    expect(verdict(`const q = "${"sk-"}runner-queue-processing-worker";`)).toBe("drop");
    expect(verdict(`const p = "${"sk-proj-"}your-api-key-here-replace-me";`)).toBe("drop");
    expect(verdict(`const w = "${"AKIA"}${"A".repeat(16)}";`)).toBe("drop");
    expect(verdict(`const r = "${"sk-proj-"}${"abc1".repeat(10)}";`)).toBe("drop");
  });
  it("T169 UUID·16진수 토큰 본문 → 일반 패턴, 대·소문자 혼합이 아니라 확인 필요 (비밀 이름이어도)", () => {
    expect(verdict(`const apiKey = "${"sk-"}${UUID}";`)).toBe("review:generic");
    expect(verdict(`const apiKey = "${"sk-"}${HEX40}";`)).toBe("review:generic");
    // 접두사 없는 UUID·16진수 토큰은 키 후보가 아니다
    expect(verdict(`const id = "${UUID}"; const t = "${HEX40}";`)).toBe("drop");
  });
  it("T170 일반 패턴 + 혼합 + 높은 엔트로피: 비밀 이름(KEY·SECRET·TOKEN)에 대입하면 확실, 아니면 확인 필요", () => {
    expect(verdict(`const OPENAI_KEY = "${"sk-"}${BODY30}";`)).toBe("certain");
    expect(verdict(`const cfg = { authToken: "${"sk-"}${BODY30}" };`)).toBe("certain");
    expect(verdict(`const label = "${"sk-"}${BODY30}";`)).toBe("review:generic");
  });
  it("T171 엔트로피 중간 → 확인 필요 (옛 fixture 모양 FAKE_TEST_KEY_DO_NOT_USE_000…)", () => {
    const mid = ["FAKE", "TEST", "KEY", "DO", "NOT", "USE", "0".repeat(16)].join("_");
    expect(verdict(`const k = "${"sk-proj-"}${mid}";`)).toBe("review:low_entropy");
  });
  it("T172 맥락이 낮은 곳(CSS 클래스, import 경로, URL 안)의 서비스 형식 → 확인 필요", () => {
    expect(verdict(`<div className="${PROJ}" />`)).toBe("review:low_context");
    expect(verdict(`import x from "${PROJ}";`)).toBe("review:low_context");
    expect(verdict(`const u = "https://cdn.example.com/${PROJ}.js";`)).toBe("review:low_context");
  });
  it("T173 .env의 비밀 이름 변수는 값 모양과 상관없이 확실 (기존 규칙 유지)", () => {
    const r = detect([file(".env", "VITE_OPENAI_API_KEY=whatever")]);
    expect(r.exposed).toMatchObject([{ rule: "env:VITE_OPENAI_API_KEY", via: "public_env" }]);
  });
  it("T174 원문 키는 사실에 없다 (확인 필요·예외 처리도 앞 4자만)", () => {
    const out = JSON.stringify(detect([file("src/a.ts", `const label = "${"sk-"}${BODY30}";\nconst k = "${PROJ}"; // vibe-signoff-ignore`)]));
    expect(out).not.toContain(BODY30);
    expect(out).not.toContain(PROJ);
  });
});

describe("예시 키·테스트 키 (T191~T193, 2026-12-05)", () => {
  it("T191 알려진 예시 키(AWS 문서)는 제외 — services.yaml known_examples", () => {
    expect(verdict(`const id = "${"AKIA"}IOSFODNN7EXAMPLE";`)).toBe("drop");
    expect(verdict(`const id = "${"AKIA"}I44QH8DHBEXAMPLE";`)).toBe("drop");
  });
  it("T192 EXAMPLE·SAMPLE·DUMMY로 끝나는 키 → 확인 필요 (placeholder)", () => {
    expect(verdict(`const id = "${"AKIA"}Z3X7Q2W5REXAMPLE";`)).toBe("review:placeholder");
    expect(verdict(`const k = "${fakeKey("sk-proj-", 40, "sample")}SAMPLE";`)).toBe("review:placeholder");
    expect(verdict(`const k = "${fakeKey("sk-proj-", 40, "dummy")}_dummy";`)).toBe("review:placeholder");
  });
  it("T193 Stripe sk_test_·rk_test_ → 확인 필요 (실제 결제 없음), sk_live_·rk_live_ → 확실", () => {
    expect(verdict(`const k = "${fakeKey("sk_test_", 32, "st")}";`)).toBe("review:test_key");
    expect(verdict(`const k = "${fakeKey("rk_test_", 32, "rt")}";`)).toBe("review:test_key");
    expect(verdict(`const k = "${fakeKey("sk_live_", 32, "sl")}";`)).toBe("certain");
    expect(verdict(`const k = "${fakeKey("rk_live_", 32, "rl")}";`)).toBe("certain");
    // .env의 비밀 이름 변수라도 값이 테스트 키면 확인 필요, 알려진 예시 키면 제외
    const env = detect([file(".env", `STRIPE_SECRET_KEY=${fakeKey("sk_test_", 32, "env")}\nAWS_SECRET_KEY=${"AKIA"}IOSFODNN7EXAMPLE`)]);
    expect(env.exposed).toEqual([]);
    expect(env.suspected).toMatchObject([{ rule: "stripe-test-key", reason: "test_key", via: "env_file" }]);
  });
});

describe("예시 문구 속 자격 증명 URL (T198~T200, 2026-12-05 실사용 오탐)", () => {
  it("T198 비밀번호 자리가 자리표시 말이면 제외 (placeholder·안내 문구·코드 어디든)", () => {
    expect(verdict(`<input placeholder="socks5://user:pass@127.0.0.1:1080" />`)).toBe("drop");
    expect(verdict(`const hint = "예: http://me:password@proxy.local:8080";`)).toBe("drop");
    for (const pw of ["your_password", "****", "<password>", "xxx", "{PASSWORD}", "${PASS}"]) expect(verdict(`const u = "redis://default:${pw}@cache:6379";`), pw).toBe("drop");
  });
  it("T199 보이는 문구(placeholder·title·aria-label·안내 문구) 안의 진짜 같은 비밀번호 → 확인 필요까지만", () => {
    expect(verdict(`<input placeholder="postgres://admin:Zx81kq@db.local:5432/app" />`)).toBe("review:example_text");
    expect(verdict(`<a title="mysql://root:Zx81kq@10.0.0.2/db">예시</a>`)).toBe("review:example_text");
    expect(verdict(`export const P = () => <p>{"연결 예시 mongodb://app:Zx81kq@mongo:27017"}</p>;`)).toBe("review:example_text");
  });
  it("T200 대입·설정 값의 진짜 접속 문자열은 지금처럼 확실", () => {
    expect(verdict(`const DB_URL = "postgres://admin:Zx81kq@db.local:5432/app";`)).toBe("certain");
    expect(verdict(`export default { proxy: "socks5://bot:Zx81kq@10.0.0.5:1080" };`)).toBe("certain");
  });
});

describe("남는 오탐 예외 (T175~T177)", () => {
  it("T175 같은 줄이나 바로 윗줄의 // vibe-signoff-ignore → 예외, secrets_ignored via comment", () => {
    const src = [`const a = "${PROJ}"; // vibe-signoff-ignore`, "// vibe-signoff-ignore 테스트용 가짜 값", `const b = "${PROJ}";`, `const c = "${PROJ}";`].join("\n");
    const r = detect([file("src/a.ts", src)]);
    expect(r.exposed.map((x) => x.line)).toEqual([4]);
    // 윗줄 끝에 단 주석은 그 줄의 예외일 뿐, 다음 줄까지 풀지 않는다
    const tail = detect([file("src/t.ts", `const a = "${PROJ}"; // vibe-signoff-ignore\nconst b = "${PROJ}";`)]);
    expect(tail.exposed.map((x) => x.line)).toEqual([2]);
    expect(r.ignored).toEqual([
      { via: "comment", rule: "openai-api-key", masked: "sk-p****", file: "src/a.ts", line: 1 },
      { via: "comment", rule: "openai-api-key", masked: "sk-p****", file: "src/a.ts", line: 3 },
    ]);
  });
  it("T176 설정 allowSecrets: 경로 glob, 경로:줄", () => {
    const k = `const k = "${PROJ}";`;
    const r = detect([file("docs/demo.ts", k), file("src/b.ts", `${k}\n${k}`)], ["docs/**", "src/b.ts:2"]);
    expect(r.exposed).toMatchObject([{ file: "src/b.ts", line: 1 }]);
    expect(r.ignored.map((x) => `${x.via} ${x.file}:${x.line}`)).toEqual(["config docs/demo.ts:1", "config src/b.ts:2"]);
  });
  it("T179 리포트 notes에 예외 처리 건수 (주석·설정 나눠서), 없으면 표시하지 않음", () => {
    const root = mkdtempSync(join(tmpdir(), "vs-ignore-"));
    writeFileSync(join(root, "a.js"), `const a = "${PROJ}"; // vibe-signoff-ignore\nconst b = "${PROJ}";\n`);
    writeFileSync(join(root, "b.js"), `const c = "${PROJ}";\n`);
    const notes = scan(root, { allowSecrets: ["b.js"] }, { network: false, region: "kr" }).report.notes ?? [];
    expect(notes).toContain("키 탐지 예외 처리 2건 (주석 1건, 설정 1건). 예외가 맞는지 함께 검토하세요.");
    const none = scan(root, { allowSecrets: [] }, { network: false, region: "kr" }).report.notes ?? [];
    expect(none.some((n) => n.startsWith("키 탐지 예외 처리"))).toBe(true); // 주석 1건은 남는다
    writeFileSync(join(root, "a.js"), "const a = 1;\n");
    expect((scan(root, {}, { network: false, region: "kr" }).report.notes ?? []).some((n) => n.startsWith("키 탐지 예외 처리"))).toBe(false);
  });
  it("T177 .env의 # vibe-signoff-ignore 주석, 확인 필요 항목도 예외 처리된다", () => {
    const r = detect([file(".env", "# vibe-signoff-ignore\nVITE_OPENAI_API_KEY=x"), file("src/a.ts", `const label = "${"sk-"}${BODY30}"; // vibe-signoff-ignore`)]);
    expect(r.exposed).toEqual([]);
    expect(r.suspected).toEqual([]);
    expect(r.ignored.map((x) => x.file)).toEqual([".env", "src/a.ts"]);
  });
});
