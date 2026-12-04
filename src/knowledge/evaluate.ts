import type { Finding, PageRoute } from "../types.js";
import { hintLines, hintPlaceholders, textList } from "./loader.js";
import { matchItem, normalize, type PatternItem } from "./normalize.js";
import type { Labels } from "./labels.js";
import type { Condition, Evidence, Obligation } from "./schema.js";

// trigger·evidence 평가기 (docs/spec/evidence-dsl.md). 순수 함수: Fact만 보고 판단한다.

export type FactMap = ReadonlyMap<string, unknown>;
export type Outcome = "pass" | "partial" | "unknown" | "fail";

export interface EvalOutput {
  id: string;
  applicable: boolean;
  outcome: Outcome;
  score: number;
  certain: boolean;
  reasons: string[];
  findings: Finding[];
  configPage?: { url: string; verified: boolean; httpStatus?: number };
  message?: string; // 원인별 메시지 (없으면 YAML의 message)
  hints?: string[]; // 채워진 parent_hint 줄들. 상위 의무가 fail이면 점수 모델이 상위 Finding에 붙인다
}

interface Step {
  outcome: Outcome;
  score: number;
  reasons: string[];
  findings: Finding[];
  pages: PageRoute[]; // 증거가 맞춘 페이지 (확실성 판정, configPage)
  certain?: boolean; // 설정 페이지의 --live 응답이 확실성을 정한 경우 (evidence-dsl.md 3.5)
  verified?: boolean; // 설정 페이지를 --live로 열어 확인함
  weak?: true; // 키워드만 맞은 증거 (text_contains·text_absent·page_text_contains). 실패가 이것뿐이면 확실하지 않다 (T183)
}

// 키워드 증거: 글자가 있다/없다만 본다. 확인 필요까지만 (사용자 결정 2026-12-05, evidence-dsl.md 3.2)
const KEYWORD_EVIDENCE = ["text_contains", "text_absent", "page_text_contains"] as const;

// 참 판정: 없음·false·빈 배열·빈 문자열·0 → 거짓
export function isTruthy(v: unknown): boolean {
  if (v === undefined || v === null || v === false) return false;
  if (Array.isArray(v) || typeof v === "string") return v.length > 0;
  if (typeof v === "number") return v !== 0;
  return true;
}

export function evalCondition(c: Condition, facts: FactMap): boolean {
  if (typeof c === "string") return isTruthy(facts.get(c));
  if ("all" in c) return c.all.every((x) => evalCondition(x, facts));
  if ("any" in c) return c.any.some((x) => evalCondition(x, facts));
  if ("not" in c) return !evalCondition(c.not, facts);
  if ("in" in c) {
    // 배열 원소 중 field 값이 목록에 든 것이 하나라도 있으면 참
    const list = c.in.map((x) => JSON.stringify(x));
    return pluck(facts.get(c.fact), splitPath(c.field)).some((v) => list.includes(JSON.stringify(v)));
  }
  return JSON.stringify(facts.get(c.fact)) === JSON.stringify(c.eq);
}

// 점 경로로 값 꺼내기. 중간·끝의 배열은 펼친다 (fields.kind).
export function pluck(v: unknown, path: string[]): unknown[] {
  if (Array.isArray(v)) return v.flatMap((x) => pluck(x, path));
  if (path.length === 0) return [v];
  if (v !== null && typeof v === "object") return pluck((v as Record<string, unknown>)[path[0]!], path.slice(1));
  return [];
}

const splitPath = (field?: string) => (field ? field.split(".") : []);
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const strings = (vs: unknown[]) => vs.filter((x): x is string => typeof x === "string");

function locOf(el: unknown): Finding["location"] {
  if (el === null || typeof el !== "object") return undefined;
  const { file, line, url } = el as { file?: unknown; line?: unknown; url?: unknown };
  const loc = {
    ...(typeof file === "string" ? { file } : {}),
    ...(typeof line === "number" ? { line } : {}),
    ...(typeof url === "string" ? { url } : {}),
  };
  return Object.keys(loc).length > 0 ? loc : undefined;
}

// kind가 같거나, path·link_text·title에 단어가 들어간 페이지 (외부 링크 포함)
function findPages(pages: PageRoute[], ref: { kind?: string; match: string[] }): PageRoute[] {
  const words = ref.match.map(normalize);
  return pages.filter(
    (p) =>
      (ref.kind !== undefined && p.kind === ref.kind) ||
      [p.path, p.link_text, p.title].some((v) => v !== undefined && words.some((w) => normalize(v).includes(w))),
  );
}

const step = (outcome: Outcome, score: number, reasons: string[] = [], findings: Finding[] = [], pages: PageRoute[] = []): Step => ({
  outcome,
  score,
  reasons,
  findings,
  pages,
});

// 텍스트 조각마다 정규화해 검사한다 (조각 경계를 넘는 일치는 만들지 않는다).
function textCheck(pieces: string[], list: PatternItem[], all: boolean): Step {
  const norm = pieces.map(normalize);
  const found = list.filter((item) => norm.some((t) => matchItem(t, item)));
  if (!all) return found.length > 0 ? step("pass", 1) : step("fail", 0, ["text_missing"]);
  const ratio = found.length / list.length;
  if (ratio === 1) return step("pass", 1);
  return ratio === 0 ? step("fail", 0, ["text_missing"]) : step("partial", ratio, ["text_partial"]);
}

interface Ctx {
  o: Obligation;
  facts: FactMap;
  mode: "static" | "live";
  finding: (el: unknown, e: Evidence) => Finding[];
}

function patternsOf(ctx: Ctx, e: Evidence): { list: PatternItem[]; all: boolean } {
  const raw = textList(e) ?? [];
  const body = ("page_text_contains" in e ? e.page_text_contains : "text_contains" in e ? e.text_contains : {}) as { all_of?: unknown };
  return { list: raw === "$trace" ? (ctx.o.trace ?? []) : raw, all: body.all_of !== undefined };
}

// visible: true → 화면에 보이지 않는 데이터 값(role: data)은 뺀다 (evidence-dsl.md 3.1, 정밀도 재설계 2단계)
const onScreen = (v: unknown, visible?: boolean): unknown =>
  visible ? asArray(v).filter((el) => (el as { role?: unknown } | null)?.role !== "data") : v;

const isGone = (p: PageRoute) => p.source === "config" && (p.http_status === 404 || p.http_status === 410);

// 설정 파일로 지정한 페이지를 --live로 열었으면 그 응답이 판정한다 (evidence-dsl.md 3.5)
function configPageCheck(ctx: Ctx, hit: PageRoute[]): Step | undefined {
  const c = hit.find((p) => p.source === "config" && p.http_status !== undefined);
  if (!c) return undefined;
  const status = c.http_status!;
  const say = (message: string): Finding[] => [{ location: { url: c.final_url ?? c.path }, message, fix: ctx.o.fix ?? "" }];
  if (status === 404 || status === 410) return { ...step("fail", 0, ["config_page_missing"], say(`설정에 지정한 페이지가 없습니다 (${status})`)), certain: true, verified: true };
  if (c.login_redirect || status === 401 || status === 403)
    return { ...step("unknown", 0, ["config_page_login"], say("로그인이 필요한 페이지라 확인하지 못했습니다"), [c]), certain: false };
  if (status >= 200 && status < 300) {
    // SPA는 없는 주소에도 200을 주므로, 시작 페이지와 다른 본문에 그 의무의 흔적이 있어야 통과
    const text = normalize(c.text ?? "");
    if (!c.same_as_start && (ctx.o.trace ?? []).some((item) => matchItem(text, item))) return { ...step("pass", 1, [], [], [c]), verified: true };
    return { ...step("unknown", 0, ["config_page_no_trace"], say("설정에 지정한 페이지가 열렸지만 해당 내용이 보이지 않습니다"), [c]), certain: false };
  }
  return { ...step("unknown", 0, ["config_page_error"], say(`설정에 지정한 페이지를 열 수 없습니다 (${status || "시간 초과"})`), [c]), certain: false };
}

function evalEvidence(ctx: Ctx, e: Evidence): Step | "skip" {
  if (e.mode === "live" && ctx.mode !== "live") return "skip";
  if (e.when !== undefined && !evalCondition(e.when, ctx.facts)) return "skip";
  const { facts } = ctx;
  const fnd = (el: unknown) => ctx.finding(el, e);

  if ("page_exists" in e) {
    const hit = findPages(asArray(facts.get("pages")) as PageRoute[], e.page_exists);
    const byConfig = configPageCheck(ctx, hit);
    if (byConfig) return byConfig;
    if (hit.length > 0) return step("pass", 1, [], [], hit);
    // 증거의 원인별 message가 있으면 그것으로 (없으면 항목 message + 찾아본 범위가 뒤에서 붙는다)
    return step("fail", 0, ["page_missing"], e.message ? [{ message: e.message, fix: ctx.o.fix ?? "", searched: searchedScope(ctx.facts) }] : []);
  }
  if ("page_text_contains" in e) {
    const hit = findPages(asArray(facts.get("pages")) as PageRoute[], e.page_text_contains.page).filter((p) => !isGone(p));
    if (hit.length === 0) return step("fail", 0, ["page_missing"]);
    const texts = strings(hit.map((p) => p.text));
    if (texts.length === 0) return step("unknown", 0, ["page_text_unknown"], [], hit);
    const { list, all } = patternsOf(ctx, e);
    return { ...textCheck(texts, list, all), pages: hit };
  }
  if ("truthy" in e) return isTruthy(facts.get(e.truthy)) ? step("pass", 1) : step("fail", 0, ["fact_false"]);
  if ("falsy" in e) {
    const v = facts.get(e.falsy);
    if (!isTruthy(v)) return step("pass", 1);
    return step("fail", 0, ["fact_true"], (Array.isArray(v) ? v : [v]).flatMap(fnd));
  }
  if ("coverage" in e) {
    const v = facts.get(e.coverage) as { total?: number; missing?: number; items?: unknown[] } | undefined;
    if (!v?.total) return step("pass", 1);
    const s = 1 - (v.missing ?? 0) / v.total;
    if (s >= 1) return step("pass", 1);
    const findings = (v.items ?? []).flatMap(fnd);
    return s <= 0 ? step("fail", 0, ["coverage_zero"], findings) : step("partial", s, ["coverage_partial"], findings);
  }
  if ("text_contains" in e) {
    const { fact, field, visible } = e.text_contains;
    const { list, all } = patternsOf(ctx, e);
    return textCheck(strings(pluck(onScreen(facts.get(fact), visible), splitPath(field))), list, all);
  }
  if ("text_absent" in e) {
    const { fact, field, exact, visible } = e.text_absent;
    const { list } = patternsOf(ctx, e);
    const hits = asArray(onScreen(facts.get(fact), visible)).filter((el) =>
      strings(pluck(el, splitPath(field))).some((t) => list.some((item) => matchItem(normalize(t), item, exact))),
    );
    return hits.length === 0 ? step("pass", 1) : step("fail", 0, ["text_present"], hits.flatMap(fnd));
  }
  if ("review_if" in e) {
    // 사실만으로는 판정할 수 없는 경우: 사람이 확인해야 한다
    if (!evalCondition(e.review_if.when, facts)) return step("pass", 1);
    // 사람이 확인해야 하는 경우라 확실한 실패가 아니다 (치명 항목도 차단하지 않는다)
    return { ...step("unknown", 0, ["needs_review"], [{ message: e.message ?? e.review_if.message, fix: ctx.o.fix ?? "" }]), certain: false };
  }
  if ("every" in e || "none" in e) {
    const isEvery = "every" in e;
    const { fact, field } = isEvery ? e.every : e.none;
    const list = "none" in e ? e.none.in?.map((x) => JSON.stringify(x)) : undefined;
    const bad = asArray(facts.get(fact)).filter((el) => {
      const vs = pluck(el, splitPath(field));
      if (list) return vs.some((v) => list.includes(JSON.stringify(v)));
      return isEvery ? !(vs.length > 0 && vs.every(isTruthy)) : vs.some(isTruthy);
    });
    return bad.length === 0 ? step("pass", 1) : step("fail", 0, [isEvery ? "not_every" : "some_present"], bad.flatMap(fnd));
  }

  // any: 가장 좋은 결과 (pass > partial > unknown > fail)
  const subs = e.any.map((x) => evalEvidence(ctx, x)).filter((x): x is Step => x !== "skip");
  if (subs.length === 0) return "skip";
  const rank = (r: Step) => (r.outcome === "pass" ? 3 : r.outcome === "partial" ? 2 + r.score : r.outcome === "unknown" ? 1 : 0);
  const best = subs.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  const pages = subs.flatMap((s) => s.pages);
  const certain = subs.find((x) => x.certain !== undefined)?.certain;
  return best.outcome === "fail"
    ? { ...step("fail", 0, subs.flatMap((s) => s.reasons), subs.flatMap((s) => s.findings), pages), ...(certain !== undefined ? { certain } : {}) }
    : { ...best, pages };
}

// 증거 결합 (evidence-dsl.md 3.2). 남은 증거가 없으면 pass.
// 확실성은 가장 나쁜 확실한 결과를 따른다: 확실한 실패 > 확인 필요 > 통과 (T166).
// 실패가 있으면 그 실패들만 보고, 확실성이 정해지지 않은 실패(undefined → 흔적 규칙)도 확인 필요보다 앞선다.
function combine(list: Step[]): Step {
  const fails = list.filter((r) => r.outcome === "fail");
  const firm = fails.filter((r) => r.certain !== false);
  const pool = firm.length > 0 ? firm : fails.length > 0 ? fails : list;
  // 실패가 키워드 증거뿐이면 확실하지 않다: 확인 필요까지만, 차단하지 않는다 (T183)
  const hard = list.filter((r) => r.outcome === "fail" || r.outcome === "partial");
  const keywordOnly = hard.length > 0 && hard.every((r) => r.weak);
  const certain = keywordOnly ? false : pool.some((r) => r.certain === true) ? true : pool.find((r) => r.certain !== undefined)?.certain;
  const flags = { certain, verified: list.some((r) => r.verified) };
  const r = combineOutcome(list);
  return { ...r, ...(flags.certain !== undefined ? { certain: flags.certain } : {}), ...(flags.verified ? { verified: true } : {}) };
}

function combineOutcome(list: Step[]): Step {
  if (list.length === 0) return step("pass", 1);
  const pages = list.flatMap((r) => r.pages);
  const reasons = list.flatMap((r) => r.reasons);
  const findings = list.flatMap((r) => r.findings);
  if (list.some((r) => r.outcome === "fail")) return step("fail", 0, reasons, findings, pages);
  if (list.some((r) => r.outcome === "unknown")) return step("unknown", 0, reasons, findings, pages);
  const score = Math.min(...list.map((r) => r.score));
  return step(score === 1 ? "pass" : "partial", score, reasons, findings, pages);
}

// parent_hint 자리표시자 경로 (evidence-dsl.md 3.4)
//   fields[kind=other]   배열 원소 거르기 (=, !=)
//   label(name)          마지막 칸: "label(name)" 형식, 한쪽만 있으면 그 값
function walkHint(v: unknown, segs: string[]): string[] {
  if (Array.isArray(v)) return v.flatMap((x) => walkHint(x, segs));
  if (segs.length === 0) return typeof v === "string" ? [v] : [];
  if (v === null || typeof v !== "object") return [];
  const obj = v as Record<string, unknown>;
  const [seg, ...rest] = segs as [string, ...string[]];
  const combo = rest.length === 0 ? seg.match(/^(\w+)\((\w+)\)$/) : null;
  if (combo) {
    const [a, b] = [obj[combo[1]!], obj[combo[2]!]].map((x) => (typeof x === "string" && x !== "" ? x : undefined));
    return a && b && a !== b ? [`${a}(${b})`] : a || b ? [(a ?? b)!] : [];
  }
  const filter = seg.match(/^(\w+)\[(\w+)(!?=)([^\]]*)\]$/);
  if (filter) {
    const [, field, key, op, value] = filter;
    const items = asArray(obj[field!]).filter((it) => (String((it as Record<string, unknown>)?.[key!]) === value) === (op === "="));
    return items.flatMap((x) => walkHint(x, rest));
  }
  return walkHint(obj[seg], rest);
}

// {fact.path}를 Fact 값으로 채운다. 표시 이름(labels.yaml)이 있으면 바꾸고, 중복을 빼고 ", "로 잇는다.
// 채울 값이 하나라도 비면 undefined (그 줄은 policyTodo에 넣지 않는다).
export function renderHint(hint: string, facts: FactMap, labels: Labels = {}): string | undefined {
  let out = hint;
  for (const ph of hintPlaceholders(hint)) {
    const [key, ...path] = ph.split(".");
    const names = labels[ph.replace(/\[[^\]]*\]/g, "")] ?? {};
    const values = [...new Set(walkHint(facts.get(key!), path).map((v) => names[v] ?? v))];
    if (values.length === 0) return undefined;
    out = out.replace(`{${ph}}`, values.join(", "));
  }
  return out;
}

// 증거가 보는 Fact 키 (show의 표시 이름을 찾을 때 쓴다)
function factOf(e: Evidence): string | undefined {
  if ("falsy" in e) return e.falsy;
  if ("every" in e) return e.every.fact;
  if ("none" in e) return e.none.fact;
  if ("text_absent" in e) return e.text_absent.fact;
  if ("coverage" in e) return e.coverage;
  return undefined;
}

export const REDACTED_TEXT = "(로그인 화면 글자 생략)";

// show 틀: {필드}를 원소 값으로. 모든 칸을 채울 수 있는 첫 틀을 쓴다. 표시 이름은 "Fact.필드" 경로로 찾는다.
export function renderShow(templates: string[], el: unknown, fact: string | undefined, labels: Labels): string | undefined {
  for (const t of templates) {
    let ok = true;
    const out = t.replace(/\{([^}]+)\}/g, (_, field: string) => {
      const names = labels[`${fact}.${field}`] ?? {};
      const raw = pluck(el, splitPath(field)).flatMap((x) => (typeof x === "number" ? [String(Math.round(x * 100) / 100)] : typeof x === "string" ? [x] : []));
      const values = [...new Set(raw.filter((x) => x !== "").map((x) => names[x] ?? x))];
      if (values.length === 0) ok = false;
      return values.join(", ");
    });
    if (ok) return out;
  }
  return undefined;
}

function traceFound(o: Obligation, facts: FactMap): boolean {
  // 흔적은 보이는 글자에서만: 데이터 값(비교값·상태 코드)의 흔적 단어가 확실한 실패를 풀지 않게 (T189)
  const texts = strings(pluck(onScreen(facts.get("all_text"), true), ["text"])).map(normalize);
  return (o.trace ?? []).some((item) => texts.some((t) => matchItem(t, item)));
}

// 없어서 문제일 때 찾아본 범위 (report-schema.md 5장)
function searchedScope(facts: FactMap): NonNullable<Finding["searched"]> {
  const pages = asArray(facts.get("pages")) as PageRoute[];
  const footer = [...new Set(strings(pluck(facts.get("footer_links"), ["file"])))];
  return { routes: pages.filter((p) => p.source !== "footer-link").length, footer, texts: asArray(facts.get("all_text")).length };
}

export function evaluate(o: Obligation, facts: FactMap, mode: "static" | "live", labels: Labels = {}): EvalOutput {
  const rendered = hintLines(o).flatMap((line) => renderHint(line, facts, labels) ?? []);
  const hint = rendered.length > 0 ? { hints: rendered } : {};
  if (o.trigger !== undefined && !evalCondition(o.trigger, facts)) {
    return { id: o.id, applicable: false, outcome: "pass", score: 1, certain: false, reasons: [], findings: [], ...hint };
  }

  const base = (message?: string): Finding => ({ message: message ?? o.message ?? o.id, fix: o.fix ?? "" });
  // 걸린 원소 하나 → Finding. locate가 있으면 그 경로의 위치마다 하나씩, show가 있으면 위치 옆 내용을 채운다.
  const finding = (el: unknown, e: Evidence): Finding[] => {
    const at = e.locate ? pluck(el, splitPath(e.locate)).map(locOf).filter((l) => l !== undefined) : [];
    // 로그인 세션으로 본 화면의 글자(redacted)는 판정에는 쓰되 리포트에는 인용하지 않는다
    const hidden = el !== null && typeof el === "object" && (el as { redacted?: unknown }).redacted === true;
    const detail = e.show ? (hidden ? REDACTED_TEXT : renderShow(e.show, el, factOf(e), labels)) : undefined;
    const locations = at.length > 0 ? at : [locOf(el)];
    return locations.map((location) => ({ ...base(e.message), ...(location ? { location } : {}), ...(detail ? { detail } : {}) }));
  };
  // review: true → 그 증거의 실패는 위치가 붙은 확인 필요 (evidence-dsl.md 3.1)
  const steps = o.evidence
    .map((e) => {
      const s = evalEvidence({ o, facts, mode, finding }, e);
      if (s === "skip" || s.outcome === "pass" || s.outcome === "unknown") return s;
      if (e.review && s.outcome === "fail") return { ...s, outcome: "unknown" as const, certain: false };
      return KEYWORD_EVIDENCE.some((k) => k in e) ? { ...s, weak: true as const } : s;
    })
    .filter((x): x is Step => x !== "skip");
  const r = combine(steps);

  // 확실성 (evidence-dsl.md 3.3): 흔적이 없고 맞는 페이지도 없을 때만 확실한 실패
  // 설정 페이지의 --live 응답(404 → 확실, 로그인·오류 → 불확실)이 있으면 그것을 따른다
  const certain =
    r.outcome === "pass" ? false : r.certain !== undefined ? r.certain : o.trace ? !traceFound(o, facts) && r.pages.length === 0 : r.outcome === "fail";
  // 걸린 원소가 없는 실패 = 없어서 문제 → 찾아본 범위를 붙인다
  const findings = r.outcome === "pass" ? [] : r.findings.length > 0 ? r.findings : [{ ...base(), searched: searchedScope(facts) }];
  // 원인별 메시지(증거의 message, review_if, 설정 페이지 응답)가 있으면 그것이 항목의 대표 메시지가 된다
  const specific = [...new Set(findings.map((f) => f.message).filter((m) => m !== (o.message ?? o.id)))];
  const config = r.pages.find((p) => p.source === "config");

  return {
    id: o.id,
    applicable: true,
    outcome: r.outcome,
    score: r.score,
    certain,
    reasons: r.reasons,
    findings,
    ...(specific.length > 0 ? { message: specific.join(" ") } : {}),
    ...(config
      ? {
          configPage: {
            url: config.external ?? config.path,
            verified: r.verified === true,
            ...(config.http_status !== undefined ? { httpStatus: config.http_status } : {}),
          },
        }
      : {}),
    ...hint,
  };
}
