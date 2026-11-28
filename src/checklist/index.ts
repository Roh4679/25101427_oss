import { existsSync, readFileSync } from "node:fs";
import { load } from "js-yaml";
import { z } from "zod";
import { KnowledgeError } from "../knowledge/loader.js";
import { CATEGORY_LABEL, STATUS_LABEL } from "../reporters/format.js";
import { attr, findTags, isCodeFile, isHtmlFile, lex, lineIndex } from "../scanner/source.js";
import type { ChecklistAnswer, Report, SourceFile } from "../types.js";

// 수동 체크리스트 (기획서 3.4, cli.md checklist). 점수에는 넣지 않고 리포트에 참고용으로 붙인다.

const itemSchema = z
  .object({
    id: z.string().regex(/^manual\/[a-z0-9-]+$/),
    check: z.literal("manual"),
    question: z.string().min(1),
    provides: z.enum(["images", "law_summary", "security_summary"]),
  })
  .strict();
export type ChecklistItem = z.infer<typeof itemSchema>;

export function loadChecklist(file: string): ChecklistItem[] {
  const parsed = z.array(itemSchema).safeParse(load(readFileSync(file, "utf8")));
  if (!parsed.success) throw new KnowledgeError(`checklist.yaml 형식을 확인해 주세요\n${parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n")}`);
  return parsed.data;
}

const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;

// 이미지 파일과 외부에서 바로 불러오는 이미지(핫링크)
export function imageInventory(files: SourceFile[]): { local: string[]; external: string[] } {
  const local = files.filter((f) => IMAGE.test(f.path)).map((f) => f.path);
  const external = new Set<string>();
  for (const f of files) {
    if (f.content === undefined || !(isCodeFile(f.path) || isHtmlFile(f.path))) continue;
    const code = isCodeFile(f.path) ? lex(f.content).code : f.content;
    const line = lineIndex(f.content);
    for (const t of findTags(code, ["img", "Image"])) {
      const src = attr(t.attrs, "src");
      if (src && /^https?:\/\//i.test(src)) external.add(`${src} (${f.path}:${line(t.start)})`);
    }
  }
  return { local, external: [...external] };
}

// 질문과 함께 보여 줄 자료
export function provided(item: ChecklistItem, report: Report, files: SourceFile[]): string[] {
  if (item.provides === "images") {
    const { local, external } = imageInventory(files);
    return [
      `이미지 파일 ${local.length}개${local.length > 0 ? `: ${local.slice(0, 15).join(", ")}${local.length > 15 ? ` 외 ${local.length - 15}개` : ""}` : ""}`,
      `외부 이미지(핫링크) ${external.length}개${external.length > 0 ? `: ${external.slice(0, 10).join(", ")}` : ""}`,
    ];
  }
  if (item.provides === "law_summary") {
    const byLaw = new Map<string, string[]>();
    for (const r of report.results) {
      if (!r.principle || r.status === "na") continue;
      byLaw.set(r.principle.law, [...(byLaw.get(r.principle.law) ?? []), `${r.id} ${STATUS_LABEL[r.status]}${r.principle.verified_at ? "" : " (조문 확인 전)"}`]);
    }
    return byLaw.size === 0 ? ["적용된 법적 항목이 없습니다."] : [...byLaw].map(([law, items]) => `${law}: ${items.join(", ")}`);
  }
  const sec = report.results.filter((r) => r.category === "security");
  return [`${CATEGORY_LABEL.security} 검사 결과: ${sec.map((r) => `${r.id} ${STATUS_LABEL[r.status]}`).join(", ")}`];
}

const answersSchema = z
  .object({
    answered_at: z.string(),
    answers: z.record(z.string(), z.object({ answer: z.enum(["yes", "no", "skip"]), note: z.string().optional() }).strict()),
  })
  .strict();
export type ChecklistFile = z.infer<typeof answersSchema>;

export const CHECKLIST_FILE = "signoff.checklist.json";

// 저장된 답 → 리포트에 붙일 목록. 파일이 없으면 undefined, 형식이 틀리면 경고
export function readAnswers(file: string, items: ChecklistItem[], warn: (m: string) => void): ChecklistAnswer[] | undefined {
  if (!existsSync(file)) return undefined;
  let parsed;
  try {
    parsed = answersSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    parsed = undefined;
  }
  if (!parsed?.success) {
    warn(`${CHECKLIST_FILE} 형식이 맞지 않아 체크리스트 답을 붙이지 않았습니다.`);
    return undefined;
  }
  const data = parsed.data;
  return items.map((i) => ({ id: i.id, question: i.question, answer: data.answers[i.id]?.answer ?? "skip", answered_at: data.answered_at }));
}
