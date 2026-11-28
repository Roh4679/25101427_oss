import type { Obligation } from "../knowledge/schema.js";
import { ARTICLE_TODO } from "../knowledge/schema.js";
import { gradeOf, weightOf } from "../score/index.js";
import { CATEGORY_LABEL, GRADE_LABEL } from "./format.js";

// explain <id>: 법적 근거, L·I·P와 가중치 근거 (cli.md 1장)

export function renderExplain(o: Obligation): string {
  const risk = o.factors.L * o.factors.I * o.factors.P;
  const p = o.principle;
  const lines = [
    `${o.id} — ${CATEGORY_LABEL[o.category]} (${o.check === "auto" ? "자동" : "반자동"})`,
    "",
    o.message ?? "",
    "",
    `가중치 근거: L${o.factors.L} × I${o.factors.I} × P${o.factors.P} = ${risk} → ${GRADE_LABEL[gradeOf(risk)]} (가중치 ${weightOf(risk)})`,
    "  L 법적 의무 3: 조문에 명시 / 2: 일반 의무·적용 대상 제한 / 1: 의무 없음",
    "  I 피해 크기 3: 데이터 유출·금전 피해 / 2: 과태료·분쟁·신뢰 하락 / 1: 사용성 저하",
    "  P 발생 가능성 3: 바이브코딩에서 흔함 / 2: 가끔 / 1: 드묾",
    ...(o.depends_on ? ["", `상위 의무: ${o.depends_on} (통과해야 평가)`] : []),
    "",
  ];
  if (p) {
    lines.push(`근거 법령: ${p.law}`);
    lines.push(p.article === ARTICLE_TODO ? "조문: 확인 전 (사람이 law.go.kr 원문으로 확인하면 채운다)" : `조문: ${p.article} (확인일 ${p.verified_at}, ${p.source})`);
    for (const r of p.references ?? []) lines.push(`  후보: ${r.candidate} — ${r.basis}${r.note ? ` (${r.note})` : ""}`);
  } else {
    lines.push("근거 법령: 없음 (보안·운영 권고 항목)");
  }
  for (const t of o.technical_reference ?? []) lines.push(`기술 기준: ${t.name}${t.item === ARTICLE_TODO ? " (항목 확인 전)" : ` ${t.item}`}`);
  if (o.fix) lines.push("", `해결: ${o.fix}`);
  lines.push("", "※ 법률 자문이 아닙니다. 조문은 law.go.kr 원문으로 확인하세요.");
  return `${lines.join("\n")}\n`;
}

// knowledge --stale <일>: 조문이 미확인이거나 확인한 지 N일이 지난 의무
export function renderStale(obligations: Obligation[], days: number, today = new Date()): string {
  const rows = obligations.flatMap((o) => {
    const p = o.principle;
    if (!p) return [];
    if (!p.verified_at) return [`- ${o.id}: 조문 미확인 (${p.law})`];
    const age = Math.floor((today.getTime() - new Date(`${p.verified_at}T00:00:00Z`).getTime()) / 86_400_000);
    return age > days ? [`- ${o.id}: 확인한 지 ${age}일 (${p.verified_at}, ${p.law} ${p.article})`] : [];
  });
  return rows.length === 0 ? `확인한 지 ${days}일이 지난 의무가 없습니다.\n` : `조문을 다시 확인할 의무 ${rows.length}개 (기준 ${days}일):\n${rows.join("\n")}\n`;
}
