import type { Report, Result } from "../types.js";
import { factorsOf, GRADE_LABEL, locationsOf, principleOf, searchedOf, STATUS_LABEL } from "./format.js";

// fix --rule <id>: AI 코딩 도구(Cursor, Claude 등)에 붙여 넣을 수정 요청문 (기획서 2장 5번).
// 비밀값은 리포트에 이미 마스킹된 값(앞 4자 + ****)만 들어 있다. 이 요청문도 리포트 값만 쓰고 원문을 읽지 않는다.

export function renderFixPrompt(report: Report, r: Result): string {
  const where = locationsOf(r.findings);
  const scope = searchedOf(r.findings);
  const todo = r.findings.flatMap((f) => f.policyTodo ?? []);
  const lines = [
    `이 프로젝트(${report.project.name}, ${report.project.framework})에서 배포 전 점검 도구 vibe-signoff가 찾은 문제를 고쳐 주세요.`,
    "",
    `문제: [${GRADE_LABEL[r.grade]}] ${r.id} — ${STATUS_LABEL[r.status]}`,
    r.message ?? "",
    ...(where.length > 0 ? ["", "위치:", ...where.map((w) => `- ${w}`)] : []),
    ...(scope ? ["", `찾아본 곳(여기서 찾지 못함): ${scope}`] : []),
    ...(r.fix ? ["", `해결 방향: ${r.fix}`] : []),
    ...(todo.length > 0 ? ["", "새로 만들 처리방침에 포함할 항목:", ...todo.map((t) => `- ${t.item}`)] : []),
    "",
    "지켜 주세요:",
    "- 위 위치의 파일만 필요한 만큼 고치고, 관련 없는 코드는 바꾸지 마세요.",
    "- 비밀값은 마스킹된 값(****)만 적었습니다. 실제 키를 코드나 이 대화에 쓰지 말고, 노출된 키는 새로 발급하세요.",
    ...(r.category === "privacy" || r.category === "commerce" || r.category === "advertising"
      ? ["- 법적 문구는 예시로만 작성하고, 실제 내용(수집 항목, 보유 기간, 사업자 정보 등)은 사람이 확인하도록 표시해 주세요."]
      : []),
    "- 고친 뒤 `vibe-signoff scan`으로 다시 확인하세요.",
    "",
    `참고: ${[principleOf(r) ? `근거 ${principleOf(r)}` : undefined, `가중치 근거 ${factorsOf(r)}`].filter(Boolean).join(" · ")}. 이 요청문은 법률 자문이 아닙니다.`,
  ];
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n")}\n`;
}
