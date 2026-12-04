import type { Category, Report } from "../types.js";
import { appsLine, CATEGORY_LABEL, factorsOf, GRADE_LABEL, locationsOf, openResults, principleOf, searchedOf, STATUS_LABEL, VERDICT_LABEL } from "./format.js";

// Markdown 리포트 (--format markdown). PR 댓글·이슈에 붙여 넣기 좋게.

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const code = (s: string) => `\`${s.replace(/`/g, "'")}\``;

export function renderMarkdown(report: Report): string {
  const { score } = report;
  const reference = (report.unsupported ?? []).length > 0;
  const out: string[] = [`# vibe-signoff 검사 결과 — ${report.project.name}`, ""];
  // 맨 위 경고 (앱 여러 개를 합친 판정, 내부용 설정 등)
  for (const b of report.banners ?? []) out.push(`> ⚠️ ${b}`, "");
  if (reference) {
    const kinds = [...new Set(report.unsupported!.map((u) => u.kind))].join(", ");
    out.push(`> ⚠️ **지원 범위 밖: ${kinds}** (${report.unsupported!.map((u) => u.name).join(", ")}). 웹 기준 검사라 점수와 항목은 참고용이며 판정을 내리지 않습니다.`, "");
  }
  out.push(
    reference ? `**참고 점수 ${score.total} / 100 (신뢰 낮음)** — ${VERDICT_LABEL[score.verdict]}` : `**종합 점수 ${score.total} / 100** — ${VERDICT_LABEL[score.verdict]}`,
    "",
    `프레임워크: ${report.project.framework} · 모드: ${report.options.mode}${report.options.livePages !== undefined ? ` (방문한 페이지 ${report.options.livePages}개)` : ""}`,
    "",
    ...(appsLine(report) ? [appsLine(report)!, ""] : []),
    "| 영역 | 점수 |",
    "|---|---|",
    ...(Object.entries(score.categories) as [Category, number | null][]).map(([c, v]) => `| ${CATEGORY_LABEL[c]} | ${v === null ? "해당 없음" : v} |`),
    "",
  );

  const open = openResults(report.results, score.blockers);
  if (open.length > 0) out.push("## 확인할 항목", "");
  for (const r of open) {
    const blocker = score.blockers.includes(r.id) ? "⛔ " : "";
    out.push(`### ${blocker}[${GRADE_LABEL[r.grade]}] ${code(r.id)} — ${STATUS_LABEL[r.status]}`, "");
    if (r.message) out.push(r.message, "");
    const where = locationsOf(r.findings, 20);
    if (where.length > 0) out.push("**위치**", "", ...where.map((w) => `- ${code(w)}`), "");
    const scope = searchedOf(r.findings);
    if (scope) out.push(`**찾아본 곳**: ${scope}`, "");
    if (r.fix && !reference) out.push(`**해결**: ${r.fix}`, "");
    const todo = r.findings.flatMap((f) => f.policyTodo ?? []);
    if (todo.length > 0) out.push("**새로 만들 처리방침에 포함할 항목**", "", ...todo.map((t) => `- ${t.item}`), "");
    const basis = principleOf(r);
    out.push(`| 근거 | 가중치 근거 |`, "|---|---|", `| ${cell(basis ?? "—")} | ${factorsOf(r)} |`, "");
  }

  if ((report.advisories ?? []).length > 0)
    out.push("## 참고 (판정·점수에 반영하지 않음)", "", ...report.advisories!.map((a) => a.message ? `- ${a.message}` : `- ${a.url} — ${code(a.rule)} ${a.count}개${a.targets.length > 0 ? `: ${a.targets.map(code).join(", ")}` : ""}`), "");
  for (const n of report.notes ?? []) out.push(`> 안내: ${n}`, "");
  if (report.options.osv) out.push(`OSV에 패키지 이름·버전 ${report.options.osv.queried}개를 조회했습니다 (사용자 코드는 보내지 않았습니다).`, "");
  if (report.knowledge.unverified.length > 0) out.push(`조문 미확인 의무 ${report.knowledge.unverified.length}개: ${report.knowledge.unverified.map(code).join(", ")}`, "");
  out.push(`---`, "", `※ ${report.disclaimer}`, "");
  return out.join("\n");
}
