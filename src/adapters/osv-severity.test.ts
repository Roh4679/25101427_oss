import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadDefaultKnowledge, scan } from "../scan.js";
import { dependencyGroups } from "../rules/static/dependencies.js";
import { fetchSeverities, OSV_VULN_URL, queryOsv, type AuditResult, type Fetch } from "./osv.js";

// 의존성 결과 처리 (2026-12-05 실사용: 개발용 간접 취약점 20여 개가 높음 실패로 감점, 심각도 없음, scoring.md T207~T210)
const KB = loadDefaultKnowledge();
const ghsa = (id: string, severity?: string) => ({ id, ...(severity ? { database_specific: { severity } } : {}) });

describe("T207 OSV 상세 조회로 심각도", () => {
  it("GET /v1/vulns/{id}: 같은 id는 한 번, 동시 요청 제한, 보내는 것은 id뿐, 실패한 id는 unknown", async () => {
    const urls: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const fake: Fetch = async (url, init) => {
      urls.push(url);
      expect(init.method).toBe("GET");
      expect(init.body).toBeUndefined();
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      const id = url.slice(OSV_VULN_URL.length);
      if (id === "GHSA-fail") return { ok: false, status: 500, json: async () => ({}) };
      const sev = { "GHSA-c": "CRITICAL", "GHSA-h": "HIGH", "GHSA-m": "MODERATE", "GHSA-l": "LOW" }[id];
      return { ok: true, status: 200, json: async () => ghsa(id, sev) };
    };
    const ids = ["GHSA-c", "GHSA-h", "GHSA-c", "GHSA-m", "GHSA-l", "GHSA-none", "GHSA-fail", ...Array.from({ length: 20 }, (_, i) => `GHSA-x${i}`)];
    const sev = await fetchSeverities(ids, fake, 4);
    expect(urls.filter((u) => u.endsWith("GHSA-c"))).toHaveLength(1);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    expect(urls.every((u) => u.startsWith(OSV_VULN_URL))).toBe(true);
    expect(Object.fromEntries(["GHSA-c", "GHSA-h", "GHSA-m", "GHSA-l", "GHSA-none", "GHSA-fail"].map((i) => [i, sev.get(i)]))).toEqual({
      "GHSA-c": "critical",
      "GHSA-h": "high",
      "GHSA-m": "moderate",
      "GHSA-l": "low",
      "GHSA-none": "unknown",
      "GHSA-fail": "unknown",
    });
  });
  it("queryOsv는 취약점이 있을 때만 상세 조회하고, 패키지에 가장 높은 심각도와 id별 심각도를 붙인다", async () => {
    const fake: Fetch = async (url) => {
      if (url.startsWith(OSV_VULN_URL)) {
        const id = url.slice(OSV_VULN_URL.length);
        return { ok: true, status: 200, json: async () => ghsa(id, id === "GHSA-c" ? "CRITICAL" : "LOW") };
      }
      return { ok: true, status: 200, json: async () => ({ results: [{ vulns: [{ id: "GHSA-l" }, { id: "GHSA-c" }] }, {}] }) };
    };
    const out = await queryOsv([{ name: "next", version: "14.0.0", scope: "prod", relation: "direct" }, { name: "zod", version: "4.0.0" }], fake);
    expect(out.packages[0]).toMatchObject({ vulns: ["GHSA-l", "GHSA-c"], severity: "critical", details: [{ id: "GHSA-l", severity: "low" }, { id: "GHSA-c", severity: "critical" }] });
    expect(out.packages[1]).toMatchObject({ vulns: [] });
    expect(out.packages[1]!.severity).toBeUndefined();
  });
});

const pkg = (name: string, scope: "prod" | "dev", severity: string, ids: string[], via?: string) => ({
  name,
  version: "1.0.0",
  relation: via ? ("indirect" as const) : ("direct" as const),
  scope,
  ...(via ? { via } : {}),
  vulns: ids,
  severity: severity as "critical",
  details: ids.map((id) => ({ id, severity: severity as "critical" })),
});

describe("T208 상위 패키지별 묶음", () => {
  it("via(없으면 자기 자신)로 묶고, 배포되는 패키지 중 가장 높은 심각도", () => {
    const groups = dependencyGroups([
      pkg("a", "dev", "high", ["G1", "G2"], "shadcn"),
      pkg("b", "dev", "critical", ["G2", "G3"], "shadcn"),
      pkg("next", "prod", "moderate", ["G4"]),
      pkg("c", "prod", "low", ["G5"], "next"),
      pkg("ok", "prod", "low", []),
    ]);
    expect(groups).toEqual([
      { top: "next", packages: 2, vulns: 2, severity: "moderate", deployed: true, deployed_severity: "moderate" },
      { top: "shadcn", packages: 2, vulns: 3, severity: "critical", deployed: false },
    ]);
  });
});

describe("T209 판정: 배포 critical·high 실패 / moderate·low·모름 확인 필요 / 개발용만 참고", () => {
  const audit = (packages: AuditResult["packages"]): AuditResult => ({ queried: packages.length, packages });
  const run = (packages: AuditResult["packages"]) => scan(mkdtempSync(join(tmpdir(), "vs-dep-")), {}, { network: true, region: "kr" }, KB, { audit: audit(packages) }).report;
  const dep = (r: ReturnType<typeof run>) => r.results.find((x) => x.id === "security/dependencies")!;
  it("배포되는 의존성의 critical → 실패, 상위 패키지별 한 줄", () => {
    const r = run([pkg("next", "prod", "critical", ["G1"]), pkg("c", "prod", "low", ["G2"], "next")]);
    expect(dep(r)).toMatchObject({ status: "fail" });
    expect(dep(r).findings.map((f) => f.detail)).toEqual(["next 아래 2개 패키지, 취약점 2건 (가장 높은 심각도: critical(심각)) → next 업데이트"]);
  });
  it("배포되는 의존성의 moderate·모름 → 확인 필요", () => {
    expect(dep(run([pkg("next", "prod", "moderate", ["G1"])]))).toMatchObject({ status: "needs_review" });
    expect(dep(run([pkg("next", "prod", "unknown", ["G1"])]))).toMatchObject({ status: "needs_review" });
  });
  it("개발용만 → 통과(점수 반영 안 함) + 참고 한 줄, GHSA 전체 목록은 JSON의 dependencies에만", () => {
    const r = run([pkg("a", "dev", "high", ["G1", "G2"], "shadcn"), pkg("b", "dev", "critical", ["G3"], "shadcn")]);
    expect(dep(r).status).toBe("pass");
    expect(r.advisories).toContainEqual(expect.objectContaining({ kind: "dependency", message: "shadcn(개발용) 아래 2개 패키지, 취약점 3건 (가장 높은 심각도: critical(심각)) → shadcn 업데이트" }));
    expect(r.dependencies!.flatMap((p) => p.details.map((d) => d.id))).toEqual(["G1", "G2", "G3"]);
  });
});
