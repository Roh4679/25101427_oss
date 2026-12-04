import type { Category, Finding, Grade, Report, Result, Status, Verdict } from "../types.js";

// 모든 리포터가 같이 쓰는 표시 이름과 위치 형식 (report-schema.md 2장·5장)

export const VERDICT_LABEL: Record<Verdict, string> = {
  ready: "✅ 배포 가능",
  ready_with_fixes: "⚠️ 보완 후 배포 권장",
  needs_work: "❌ 보완 필요",
  blocked: "⛔ 배포 차단",
  reference: "ℹ️ 참고용 (판정 없음)",
};

export const STATUS_LABEL: Record<Status, string> = {
  pass: "통과",
  partial: "부분 통과",
  needs_review: "확인 필요",
  fail: "실패",
  na: "해당 없음",
};

export const CATEGORY_LABEL: Record<Category, string> = {
  security: "보안",
  privacy: "개인정보",
  commerce: "결제·상거래",
  advertising: "광고·콘텐츠",
  accessibility: "접근성",
  ux: "운영·UX",
};

export const GRADE_LABEL: Record<Grade, string> = { critical: "치명", high: "높음", medium: "보통", low: "낮음" };

// 있어서 문제: "파일:줄 내용" 또는 URL
export function locationOf(f: Finding): string | undefined {
  const l = f.location;
  const where = l?.file ? (l.line ? `${l.file}:${l.line}` : l.file) : l?.url;
  if (!where) return f.detail;
  return f.detail ? `${where} ${f.detail}` : where;
}

// 같은 위치(파일:줄·페이지 주소)는 한 줄로 묶고 내용을 "; "로 잇는다 ("http://…/ color-contrast 1개: p; label 2개: input")
export function groupedLocations(findings: Finding[]): string[] {
  const groups = new Map<string, string[]>();
  for (const f of findings) {
    const l = f.location;
    const where = l?.file ? (l.line ? `${l.file}:${l.line}` : l.file) : (l?.url ?? "");
    const list = groups.get(where) ?? [];
    if (f.detail && !list.includes(f.detail)) list.push(f.detail);
    groups.set(where, list);
  }
  return [...groups].flatMap(([where, details]) => {
    const text = [where, details.join("; ")].filter(Boolean).join(" ");
    return text ? [text] : [];
  });
}

// 같은 위치는 한 번만, limit이 있으면 앞의 limit곳 + "외 N곳"
export function locationsOf(findings: Finding[], limit?: number): string[] {
  const all = groupedLocations(findings);
  if (limit === undefined || all.length <= limit) return all;
  return [...all.slice(0, limit), `외 ${all.length - limit}곳`];
}

// 없어서 문제: 찾아본 범위
export function searchedOf(findings: Finding[]): string | undefined {
  const s = findings.find((f) => f.searched)?.searched;
  if (!s) return undefined;
  const footer = s.footer.length > 0 ? `푸터 ${s.footer.join(", ")}` : "푸터 없음";
  return `라우트 ${s.routes}개, ${footer}, 화면 텍스트 ${s.texts}곳`;
}

export function principleOf(r: Result): string | undefined {
  const p = r.principle;
  if (!p) return undefined;
  return p.verified_at ? `${p.law} ${p.article} (확인일 ${p.verified_at})` : `${p.law} — 조문 확인 전`;
}

export const factorsOf = (r: Result) => `L${r.factors.L} × I${r.factors.I} × P${r.factors.P} = ${r.risk}`;

export const isOpen = (r: Result) => r.status !== "pass" && r.status !== "na";

// 차단 항목 먼저, 그다음 가중치가 큰 순서 (sort는 안정 정렬이라 같으면 지식 베이스 순서)
export function openResults(results: Result[], blockers: string[]): Result[] {
  const open = results.filter(isOpen);
  return [...open.filter((r) => blockers.includes(r.id)), ...open.filter((r) => !blockers.includes(r.id)).sort((a, b) => b.weight - a.weight)];
}

// 찾은 앱 (하위 폴더 앱이 있을 때만 한 줄, 2026-12-05)
export function appsLine(report: Report): string | undefined {
  const apps = report.project.apps ?? [];
  if (!apps.some((a) => a.dir !== "")) return undefined;
  return `발견한 앱: ${apps.map((a) => `${a.dir || "."}/ (${a.framework})`).join(", ")}`;
}
