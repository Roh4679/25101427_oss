import type { Grade, Report, Result } from "../types.js";
import { locationOf, principleOf, searchedOf } from "./format.js";

// SARIF 2.1.0 (OASIS 표준) — GitHub 코드 스캐닝에 올릴 수 있다 (report-schema.md 4장).
// 위치가 없는 결과(없어서 문제, --live URL)는 프로젝트 대표 파일(package.json 등)에 붙인다:
// GitHub 코드 스캐닝은 결과마다 파일 위치가 있어야 보여 준다.

export const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";

const level = (r: Result): "error" | "warning" | "note" => {
  if (r.status === "needs_review") return "note";
  const map: Record<Grade, "error" | "warning" | "note"> = { critical: "error", high: "error", medium: "warning", low: "note" };
  return map[r.grade];
};

// GitHub가 보안 심각도로 쓰는 값 (0.1~10)
const severity: Record<Grade, string> = { critical: "9.0", high: "7.0", medium: "4.0", low: "1.0" };

export function renderSarif(report: Report): string {
  const open = report.results.filter((r) => r.status !== "pass" && r.status !== "na");
  const fallback = report.project.entry ?? "package.json";
  const rules = open.map((r) => ({
    id: r.id,
    name: r.id.replace(/[/-](\w)/g, (_, c: string) => c.toUpperCase()),
    shortDescription: { text: r.message ?? r.id },
    fullDescription: { text: [r.message, principleOf(r)].filter(Boolean).join(" ") || r.id },
    help: { text: r.fix ?? "", markdown: r.fix ?? "" },
    defaultConfiguration: { level: level(r) },
    properties: { tags: [r.category, r.check], grade: r.grade, "security-severity": severity[r.grade], precision: r.check === "auto" ? "high" : "medium" },
  }));
  const results = open.flatMap((r) => {
    const ruleIndex = rules.findIndex((x) => x.id === r.id);
    const findings = r.findings.length > 0 ? r.findings : [{ message: r.message ?? r.id, fix: r.fix ?? "" }];
    return findings.map((f) => {
      const where = f.location?.file ? f.location : { file: fallback, line: 1 };
      const extra = [f.location?.url ? `URL: ${f.location.url}` : undefined, f.detail, searchedOf([f]) ? `찾아본 곳: ${searchedOf([f])}` : undefined].filter(Boolean);
      return {
        ruleId: r.id,
        ruleIndex,
        level: level(r),
        message: { text: [f.message, ...extra].join(" — ") },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: where.file!, uriBaseId: "%SRCROOT%" },
              region: { startLine: Math.max(1, where.line ?? 1) },
            },
          },
        ],
        ...(locationOf(f) ? { properties: { location: locationOf(f) } } : {}),
      };
    });
  });
  const sarif = {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: "vibe-signoff", version: report.tool.version, informationUri: "https://github.com/Roh4679/25101427_oss", rules } },
        results,
        properties: { verdict: report.score.verdict, score: report.score.total, blockers: report.score.blockers },
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}
