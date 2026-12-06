// 처리방침 진단 결과 만들기 (feature-tree S): LLM 응답을 믿지 않고 코드로 검증한다.
//  - "충족"이라고 했는데 인용한 문장이 원문에 없으면 인정하지 않는다 (지어낸 근거 차단)
//  - [필수] 항목의 "해당없음", 사용자가 해당한다고 답한 항목의 "해당없음"은 인정하지 않는다
//  - 등급과 점수는 LLM이 아니라 여기서 계산한다
import { CHECKLIST, MAX_POLICY_CHARS, SYSTEM_PROMPT, userPrompt, type PolicyOptions } from './checklist.ts';

export type Status = '충족' | '미충족' | '해당없음' | '판단불가';
export interface ItemResult { id: string; label: string; required: boolean; status: Status; quote: string; note: string }
export interface WarningResult { pattern: string; quote: string; note: string }
export interface PolicyDiagnosis {
  grade: string;
  score: number; // 충족 비율(%)
  items: ItemResult[];
  warnings: WarningResult[];
  extracted: { collected: string[]; processors: string[]; overseas: string[]; retention: string[] };
  model: string;
}

// LLM 호출을 바꿔 끼울 수 있게 함수로 받는다 (시험에서는 가짜 응답, 실제로는 Claude)
export type LlmCall = (system: string, user: string) => Promise<string>;

// 공백·따옴표·마크다운 기호를 없앤 뒤 비교 (LLM이 줄바꿈이나 따옴표를 조금 바꿔 복사해도 인정, 단어를 바꾸면 불인정)
const norm = (s: string) => s.replace(/[\s"'“”‘’`*_#>|·•\-–—]+/g, '').toLowerCase();
export const quoteInText = (quote: string, text: string): boolean => {
  const q = norm(quote);
  return q.length >= 6 && norm(text).includes(q);
};

export function gradeOf(score: number): string {
  if (score >= 95) return '최우수';
  if (score >= 85) return '우수';
  if (score >= 70) return '양호';
  if (score >= 55) return '보통';
  if (score >= 40) return '미흡';
  return '불량';
}

interface RawItem { id?: unknown; status?: unknown; quote?: unknown; note?: unknown }
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 30) : []);

// 모델 응답(JSON 글)을 검증해 결과로 바꾼다. 형식이 틀리면 오류를 던진다.
export function buildDiagnosis(rawText: string, policy: string, o: PolicyOptions, model: string): PolicyDiagnosis {
  let raw: { items?: unknown; warnings?: unknown; extracted?: Record<string, unknown> };
  try { raw = JSON.parse(rawText); } catch { throw new Error('AI 응답을 JSON으로 읽지 못했습니다.'); }
  if (!raw || !Array.isArray(raw.items)) throw new Error('AI 응답에 점검 항목이 없습니다.');
  const byId = new Map((raw.items as RawItem[]).map((i) => [s(i.id), i]));

  const items: ItemResult[] = CHECKLIST.map((c) => {
    const r = byId.get(c.id);
    const base = { id: c.id, label: c.label, required: c.required };
    if (!r) return { ...base, status: '판단불가', quote: '', note: 'AI 응답에 이 항목이 없었습니다.' };
    let status = s(r.status) as Status;
    let note = s(r.note);
    let quote = s(r.quote);
    const found = quote ? quoteInText(quote, policy) : false;
    if (!['충족', '미충족', '해당없음'].includes(status)) return { ...base, status: '판단불가', quote: '', note: 'AI가 알 수 없는 판정값을 냈습니다.' };
    if (status === '충족' && !found) {
      return { ...base, status: '판단불가', quote: '', note: `${note} (AI가 댄 근거 문장이 처리방침 원문에서 확인되지 않아 "충족"으로 인정하지 않았습니다)`.trim() };
    }
    if (status === '해당없음') {
      const userSaysApplies = c.option ? o[c.option] : false;
      if (c.required) { status = '판단불가'; note = `[필수] 항목은 해당없음이 될 수 없습니다. ${note}`; }
      else if (userSaysApplies) { status = '미충족'; note = `해당한다고 답하셨는데 처리방침에서 찾지 못했습니다. ${note}`; }
    }
    if (!found) quote = ''; // 원문에 없는 인용은 화면에 보여 주지 않음
    return { ...base, status, quote, note: note.trim() };
  });

  const warnings: WarningResult[] = (Array.isArray(raw.warnings) ? (raw.warnings as RawItem[]) : [])
    .filter((w) => quoteInText(s(w.quote), policy)) // 원문에서 확인되는 경고만
    .map((w) => ({ pattern: s((w as { pattern?: unknown }).pattern), quote: s(w.quote), note: s(w.note) }))
    .slice(0, 20);

  const applicable = items.filter((i) => i.status !== '해당없음');
  const score = applicable.length ? Math.round((100 * applicable.filter((i) => i.status === '충족').length) / applicable.length) : 0;
  const ex = raw.extracted ?? {};
  return { grade: gradeOf(score), score, items, warnings, extracted: { collected: list(ex.collected), processors: list(ex.processors), overseas: list(ex.overseas), retention: list(ex.retention) }, model };
}

// ── 사용량 제한: 같은 컴퓨터에서 짧은 시간에 너무 많이 부르지 못하게 (사용자 키가 불필요하게 쓰이는 것을 막음) ──
const hits: number[] = [];
export function rateLimited(now = Date.now(), max = 10, windowMs = 10 * 60_000): boolean {
  while (hits.length && now - hits[0] > windowMs) hits.shift();
  if (hits.length >= max) return true;
  hits.push(now);
  return false;
}

// ── 같은 처리방침은 결과 재사용: 메모리에만 둔다 (원문은 저장하지 않으므로 파일에는 쓰지 않음) ──
const cache = new Map<string, PolicyDiagnosis>();
export async function cacheKey(text: string, o: PolicyOptions, model: string): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify([text, o, model]));
  return Buffer.from(await crypto.subtle.digest('SHA-256', data)).toString('hex');
}

export async function diagnose(text: string, o: PolicyOptions, model: string, call: LlmCall): Promise<{ result: PolicyDiagnosis; cached: boolean }> {
  const clean = text.trim();
  if (clean.length < 100) throw new Error('처리방침 글이 너무 짧습니다 (100자 이상 붙여 넣어 주세요).');
  if (clean.length > MAX_POLICY_CHARS) throw new Error(`처리방침이 너무 깁니다 (${MAX_POLICY_CHARS.toLocaleString()}자 이하). 지금 ${clean.length.toLocaleString()}자입니다.`);
  const key = await cacheKey(clean, o, model);
  const hit = cache.get(key);
  if (hit) return { result: hit, cached: true };
  const result = buildDiagnosis(await call(SYSTEM_PROMPT, userPrompt(clean, o)), clean, o, model);
  cache.set(key, result);
  return { result, cached: false };
}
