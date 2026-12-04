import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../config.js";
import { loadDefaultKnowledge, scan } from "../scan.js";

// 서비스 성격 audience (2026-12-05 실사용: 혼자 설치해 쓰는 관리자 도구에 약관·개인정보 확인 필요가 나옴, scoring.md T210~T212)
const KB = loadDefaultKnowledge();
const project = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "vs-aud-"));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), c);
  }
  return root;
};
// 로그인 폼(이메일)이 있고 처리방침·약관이 없는 관리자 도구 + 결제 SDK가 있는 판
const ADMIN = {
  "package.json": JSON.stringify({ dependencies: { next: "15" } }),
  "app/page.tsx": "export default function P() { return <form><input type=\"email\" name=\"email\" /><button>로그인</button></form>; }",
};
const WITH_PAY = { ...ADMIN, "package.json": JSON.stringify({ dependencies: { next: "15", "@tosspayments/payment-sdk": "1" } }) };

describe("T210 설정 audience", () => {
  it("public·internal만 허용, 기본값 없음(= public)", () => {
    expect(parseConfig({ audience: "internal" }).audience).toBe("internal");
    expect(() => parseConfig({ audience: "private" })).toThrow();
  });
});

describe("T211 internal이면 개인정보·약관 의무는 N/A (audience), 보안·결제·광고는 그대로", () => {
  const run = (files: Record<string, string>, audience?: "public" | "internal") =>
    scan(project(files), audience ? { audience } : {}, { network: false, region: "kr" }, KB).report;
  it("public(기본)이면 지금처럼 처리방침이 실패·차단", () => {
    const r = run(ADMIN);
    expect(r.results.find((x) => x.id === "privacy/policy-page")!.status).toBe("fail");
    expect(r.banners ?? []).toEqual([]);
    expect(r.options.audience).toBeUndefined();
  });
  it("internal: 개인정보·약관 의무 N/A(이유 audience), 맨 위 표시, options.audience", () => {
    const r = run(ADMIN, "internal");
    const byId = Object.fromEntries(r.results.map((x) => [x.id, x]));
    for (const id of ["privacy/policy-page", "privacy/consent-checkbox", "privacy/minimal-collection"]) expect(byId[id], id).toMatchObject({ status: "na", naReason: "audience" });
    expect(byId["ux/terms-page"]!.status).toBe("na");
    expect(byId["security/secret-exposure"]!.status).not.toBe("na");
    expect(r.options.audience).toBe("internal");
    const n = r.results.filter((x) => x.naReason === "audience").length;
    expect(n).toBeGreaterThan(0);
    expect(r.banners).toContain(`내부용으로 설정됨 — 개인정보·약관 의무 ${n}개를 검사하지 않았습니다 (signoff.config.json audience: "internal"). 일반 사용자가 쓰는 서비스라면 이 설정을 지우세요.`);
  });
  it("internal이어도 결제 SDK가 있으면 commerce 의무는 그대로 적용", () => {
    const r = run(WITH_PAY, "internal");
    expect(r.results.find((x) => x.id === "commerce/terms-display")!.status).not.toBe("na");
    expect(r.results.find((x) => x.id === "advertising/unsupported-claims")!.naReason).not.toBe("audience");
  });
});
