import type { Category, Finding, Report, Result } from "../types.js";
import { appsLine, CATEGORY_LABEL, GRADE_LABEL, groupedLocations, STATUS_LABEL, VERDICT_LABEL } from "./format.js";
import { wrapText } from "./wrap.js";

// 한국어 표시 이름은 format.ts에 모아 둔다 (report-schema.md 2장, 배치: 6장)
export { CATEGORY_LABEL, GRADE_LABEL, STATUS_LABEL, VERDICT_LABEL } from "./format.js";

const MAX_LOCATIONS = 10;

// 있어서 문제: "파일:줄 내용" 또는 URL. 같은 위치는 한 줄로 묶고, 많으면 앞의 10곳만.
function locations(findings: Finding[]): string {
  const all = groupedLocations(findings);
  const shown = all.slice(0, MAX_LOCATIONS).join(", ");
  return all.length > MAX_LOCATIONS ? `${shown} 외 ${all.length - MAX_LOCATIONS}곳` : shown;
}

// 없어서 문제: 찾아본 범위
function searched(findings: Finding[]): string {
  const s = findings.find((f) => f.searched)?.searched;
  if (!s) return "";
  const footer = s.footer.length > 0 ? `푸터 ${s.footer.join(", ")}` : "푸터 없음";
  return `라우트 ${s.routes}개, ${footer}, 화면 텍스트 ${s.texts}곳`;
}

function itemLines(r: Result, head: string, webFixes = true): string[] {
  const out = [`${head}[${GRADE_LABEL[r.grade]}] ${r.id}${r.message ? ` — ${r.message}` : ""}`];
  const indent = " ".repeat(head.length);
  const where = locations(r.findings);
  const scope = searched(r.findings);
  if (r.status !== "fail") out.push(`${indent}상태: ${STATUS_LABEL[r.status]}`);
  if (where) out.push(`${indent}위치: ${where}`);
  if (scope) out.push(`${indent}찾아본 곳: ${scope}`);
  if (r.fix && webFixes) out.push(`${indent}해결: ${r.fix}`);
  const todo = r.findings.flatMap((f) => f.policyTodo ?? []);
  if (todo.length > 0) {
    out.push(`${indent}새로 만들 처리방침에 포함할 항목:`);
    for (const t of todo) out.push(`${indent}  - ${t.item}`);
  }
  const p = r.principle;
  if (p) out.push(`${indent}근거: ${p.verified_at ? `${p.law} ${p.article} (확인일 ${p.verified_at})` : `${p.law} — 조문 확인 전`}`);
  out.push(`${indent}가중치 근거: L${r.factors.L} × I${r.factors.I} × P${r.factors.P} = ${r.risk}`);
  if (r.mitigated) out.push(`${indent}\`--live\`로 다시 확인하거나 \`confirmations\`에 확인 결과를 적으세요.`);
  return out;
}

// width: 터미널 너비. 주면 단어 경계에서 직접 줄을 나눈다 (wrap.ts). 파일·파이프 출력이면 주지 않는다.
export function renderTerminal(report: Report, width?: number): string {
  const { score } = report;
  const blockedNote = score.blockers.length > 0 ? ` (치명 항목 ${score.blockers.length}개 실패)` : "";
  const unsupported = report.unsupported ?? [];
  const lines = [
    `vibe-signoff ${report.tool.version} 검사 결과 — ${report.project.name} (${report.project.framework})`,
    ...(appsLine(report) ? [`  ${appsLine(report)}`] : []),
    "",
    // 맨 위 경고 (앱 여러 개를 합친 판정, 내부용 설정 등)
    ...(report.banners ?? []).flatMap((b) => [`  ⚠️ ${b}`, ""]),
    ...(unsupported.length > 0
      ? [
          `  ⚠️ 지원 범위 밖: ${[...new Set(unsupported.map((u) => u.kind))].join(", ")} (${unsupported.map((u) => u.name).join(", ")})`,
          "     vibe-signoff는 웹 서비스 기준으로 검사합니다. 아래 점수와 항목은 참고용이며 배포 가능·차단 판정을 내리지 않습니다.",
          "     웹 기준 해결 방법(예: 이미지 alt)은 이 유형에 맞지 않을 수 있어 표시하지 않습니다.",
          "",
        ]
      : []),
    // 지원 범위 밖이면 점수는 웹 기준이라 신뢰가 낮다: "참고 점수(신뢰 낮음)"로 표시 (JSON score.total은 그대로)
    unsupported.length > 0
      ? `  참고 점수   ${score.total} / 100 (신뢰 낮음)   ${VERDICT_LABEL[score.verdict]}`
      : `  종합 점수   ${score.total} / 100   ${VERDICT_LABEL[score.verdict]}${blockedNote}`,
    "",
    unsupported.length > 0 ? "  영역별 (참고)" : "  영역별",
  ];
  for (const [cat, value] of Object.entries(score.categories) as [Category, number | null][]) {
    lines.push(`  ${CATEGORY_LABEL[cat]}: ${value === null ? "해당 없음" : `${value}점`}`);
  }

  // 먼저 고칠 것: 차단을 일으킨 치명 실패
  const blockers = report.results.filter((r) => score.blockers.includes(r.id));
  if (blockers.length > 0) {
    lines.push("", "  ⛔ 먼저 고칠 것");
    blockers.forEach((r, i) => lines.push(...itemLines(r, `  ${i + 1}. `, unsupported.length === 0)));
  }

  // 나머지: 가중치가 큰 것부터 (같으면 지식 베이스 순서, sort는 안정 정렬)
  const open = report.results
    .filter((r) => r.status !== "pass" && r.status !== "na" && !score.blockers.includes(r.id))
    .sort((a, b) => b.weight - a.weight);
  if (open.length > 0) {
    lines.push("", "  확인할 항목");
    for (const r of open) lines.push(...itemLines(r, "  - ", unsupported.length === 0));
  }

  const waiting = report.results.filter((r) => r.naReason === "dependency");
  const unverified = report.results.filter((r) => r.configPage && !r.configPage.verified);
  if (waiting.length > 0 || unverified.length > 0) {
    lines.push("", "  참고");
    for (const r of unverified) lines.push(`  - ${r.id} — 설정으로 지정됨(미검증): ${r.configPage!.url}`);
    for (const r of waiting) lines.push(`  - ${r.id} — 해당 없음: 상위 의무가 통과하면 평가합니다.`);
  }
  if (report.results.length === 0) lines.push("", "  적용된 검사 항목이 없습니다 (지식 베이스가 비어 있음).");

  const adv = report.advisories ?? [];
  if (adv.length > 0) {
    lines.push("", "  참고 (판정·점수에 반영하지 않음)");
    for (const a of adv.filter((x) => x.message)) lines.push(`  - ${a.message}`);
    const byPage = new Map<string, string[]>();
    for (const a of adv.filter((x) => !x.message)) byPage.set(a.url, [...(byPage.get(a.url) ?? []), `${a.rule} ${a.count}개${a.targets.length > 0 ? `: ${a.targets.join(", ")}` : ""}`]);
    for (const [url, items] of byPage) lines.push(`  - ${url} ${items.join("; ")}`);
  }
  for (const n of report.notes ?? []) lines.push("", `  안내: ${n}`);
  if (report.options.livePages !== undefined) lines.push("", `  --live: 같은 origin 페이지 ${report.options.livePages}개를 방문했습니다 (최대 20개).`);
  if (report.options.osv) lines.push("", `  OSV에 패키지 이름·버전 ${report.options.osv.queried}개를 조회했습니다 (사용자 코드는 보내지 않았습니다).`);
  const unverifiedIds = report.knowledge.unverified;
  if (unverifiedIds.length > 0) lines.push("", `  조문 미확인 의무 ${unverifiedIds.length}개: ${unverifiedIds.join(", ")}`);
  lines.push("", `  ※ ${report.disclaimer}`, "");
  const text = lines.join("\n");
  return width ? wrapText(text, width) : text;
}
