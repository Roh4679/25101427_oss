import type { Category, Report } from "../types.js";
import { appsLine, CATEGORY_LABEL, factorsOf, GRADE_LABEL, locationsOf, openResults, principleOf, searchedOf, STATUS_LABEL, VERDICT_LABEL } from "./format.js";

// HTML 리포트 (--format html). 파일 하나로 열 수 있게 스타일을 넣는다. 외부 리소스·스크립트는 없다.
// 사용자 코드에서 온 값(문구, 위치, 텍스트)이 들어가므로 모든 값은 이스케이프한다.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderHtml(report: Report): string {
  const { score } = report;
  const reference = (report.unsupported ?? []).length > 0;
  const rows = (Object.entries(score.categories) as [Category, number | null][])
    .map(([c, v]) => `<tr><td>${esc(CATEGORY_LABEL[c])}</td><td>${v === null ? "해당 없음" : v}</td></tr>`)
    .join("");
  const items = openResults(report.results, score.blockers)
    .map((r) => {
      const where = locationsOf(r.findings, 20);
      const scope = searchedOf(r.findings);
      const todo = r.findings.flatMap((f) => f.policyTodo ?? []);
      const basis = principleOf(r);
      return `<section class="item${score.blockers.includes(r.id) ? " blocker" : ""}">
<h3>[${esc(GRADE_LABEL[r.grade])}] <code>${esc(r.id)}</code> — ${esc(STATUS_LABEL[r.status])}</h3>
${r.message ? `<p>${esc(r.message)}</p>` : ""}
${where.length > 0 ? `<p><b>위치</b></p><ul>${where.map((w) => `<li><code>${esc(w)}</code></li>`).join("")}</ul>` : ""}
${scope ? `<p><b>찾아본 곳</b>: ${esc(scope)}</p>` : ""}
${r.fix && !reference ? `<p><b>해결</b>: ${esc(r.fix)}</p>` : ""}
${todo.length > 0 ? `<p><b>새로 만들 처리방침에 포함할 항목</b></p><ul>${todo.map((t) => `<li>${esc(t.item)}</li>`).join("")}</ul>` : ""}
<p class="meta">${basis ? `근거: ${esc(basis)} · ` : ""}가중치 근거: ${esc(factorsOf(r))}</p>
</section>`;
    })
    .join("\n");
  const warn = reference
    ? `<p class="warn">⚠️ 지원 범위 밖: ${esc([...new Set(report.unsupported!.map((u) => u.kind))].join(", "))} (${esc(report.unsupported!.map((u) => u.name).join(", "))}). 웹 기준 검사라 점수와 항목은 참고용이며 판정을 내리지 않습니다.</p>`
    : "";
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>vibe-signoff — ${esc(report.project.name)}</title>
<style>
body{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#1a1a1a;line-height:1.6}
h1{font-size:1.5rem}.score{font-size:1.25rem;font-weight:700}table{border-collapse:collapse}td{border:1px solid #ccc;padding:.25rem .75rem}
.item{border:1px solid #ddd;border-radius:8px;padding:.5rem 1rem;margin:1rem 0}.blocker{border-color:#b00020;background:#fff5f5}
.meta{color:#555;font-size:.9rem}.warn{background:#fff8e1;border:1px solid #f0c000;padding:.5rem 1rem;border-radius:8px}code{word-break:break-all}
</style>
</head>
<body>
<h1>vibe-signoff 검사 결과 — ${esc(report.project.name)}</h1>
${(report.banners ?? []).map((b) => `<p class="warn">⚠️ ${esc(b)}</p>`).join("")}
${warn}
<p class="score">${reference ? `참고 점수 ${score.total} / 100 (신뢰 낮음)` : `종합 점수 ${score.total} / 100`} — ${esc(VERDICT_LABEL[score.verdict])}</p>
<p>프레임워크: ${esc(report.project.framework)} · 모드: ${esc(report.options.mode)}${report.options.livePages !== undefined ? ` (방문한 페이지 ${report.options.livePages}개)` : ""}</p>
${appsLine(report) ? `<p>${esc(appsLine(report)!)}</p>` : ""}
<table>${rows}</table>
${items}
${(report.advisories ?? []).length > 0 ? `<h2>참고 (판정·점수에 반영하지 않음)</h2><ul>${report.advisories!.map((a) => a.message ? `<li>${esc(a.message)}</li>` : `<li>${esc(a.url)} — <code>${esc(a.rule)}</code> ${a.count}개${a.targets.length > 0 ? `: ${esc(a.targets.join(", "))}` : ""}</li>`).join("")}</ul>` : ""}
${(report.notes ?? []).map((n) => `<p class="warn">안내: ${esc(n)}</p>`).join("")}
${report.options.osv ? `<p>OSV에 패키지 이름·버전 ${report.options.osv.queried}개를 조회했습니다 (사용자 코드는 보내지 않았습니다).</p>` : ""}
${report.knowledge.unverified.length > 0 ? `<p>조문 미확인 의무 ${report.knowledge.unverified.length}개: ${report.knowledge.unverified.map((i) => `<code>${esc(i)}</code>`).join(", ")}</p>` : ""}
<hr><p class="meta">※ ${esc(report.disclaimer)}</p>
</body>
</html>
`;
}
