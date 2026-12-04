import { REDACTED_TEXT } from "../../knowledge/evaluate.js";
import type { PageRoute } from "../../types.js";
import type { LiveResult } from "./crawl.js";

// 크롤 결과 → Fact (facts.md 7장). 순수 함수.

export interface LiveFacts {
  pages: PageRoute[]; // source: "live"
  texts: { text: string; source: "live"; url: string; redacted?: true }[]; // all_text에 더할 조각. redacted: 로그인 화면이라 리포트에 인용하지 않음
  facts: { key: string; value: unknown }[];
}

// 해시 라우트(#/…)는 주소의 일부로 남긴다 ("/#/rates")
const pathOf = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}${/^#!?\//.test(u.hash) ? u.hash : ""}`;
};

export interface AxeRules {
  wcag_tags: string[];
  covered: Record<string, string>;
}

// judged: WCAG A·AA 태그가 있고 다른 의무가 다루지 않는 규칙만 axe 요약 판정에 넣는다
export function classifyAxe(v: { id: string; tags: string[] }, rules: AxeRules) {
  const level = v.tags.some((t) => rules.wcag_tags.includes(t)) ? ("wcag" as const) : ("best-practice" as const);
  const covered_by = rules.covered[v.id];
  return { level, ...(covered_by ? { covered_by } : {}), judged: level === "wcag" && !covered_by };
}

export function liveFacts(live: LiveResult, isTracking: (name: string) => boolean, axeRules: AxeRules = { wcag_tags: [], covered: {} }): LiveFacts {
  const startText = live.pages[0]?.text.trim();
  const isFallback = (p: LiveResult["pages"][number], i: number) => i > 0 && Boolean(startText) && p.text.trim() === startText;
  // SPA 기본 화면(시작 페이지와 같은 본문)은 같은 폼·문제를 두 번 세지 않도록 뺀다
  const ok = live.pages.filter((p, i) => p.status >= 200 && p.status < 300 && !isFallback(p, i));
  const pages: PageRoute[] = live.pages.map((p, i) => ({
    path: pathOf(p.url),
    source: "live",
    ...(p.title ? { title: p.title } : {}),
    ...(p.text ? { text: p.text } : {}),
    http_status: p.status,
    final_url: p.finalUrl,
    login_redirect: new URL(p.finalUrl).pathname !== new URL(p.url).pathname && p.hasPassword,
    ...(isFallback(p, i) ? { same_as_start: true } : {}),
  }));
  const texts = ok.flatMap((p) => (p.text.trim() ? [{ text: p.text, source: "live" as const, url: p.url, ...(p.session ? { redacted: true as const } : {}) }] : []));

  const formTotal = ok.reduce((s, p) => s + p.forms.total, 0);
  const facts = [
    { key: "cookies_before_consent", value: live.firstCookies.filter((c) => isTracking(c.name)).map((c) => ({ ...c, url: live.startUrl })) },
    { key: "axe_violations", value: ok.flatMap((p) => p.axe.map((v) => ({ ...v, ...classifyAxe(v, axeRules), url: p.url }))) },
    // 로그인 화면의 글자 미리보기는 가린다 (개인정보가 리포트에 남지 않게)
    { key: "contrast_failures", value: ok.flatMap((p) => p.contrast.map((c) => ({ ...c, ...(p.session ? { text: REDACTED_TEXT } : {}), url: p.url }))) },
    // 실행하지 못한 렌더링 검사 (그 의무만 확인 필요가 된다)
    { key: "live_check_errors", value: live.pages.flatMap((p) => (p.errors ?? []).map((e) => ({ ...e, url: p.url }))) },
    ...(formTotal > 0
      ? [
          {
            key: "keyboard_forms",
            value: {
              total: formTotal,
              missing: ok.reduce((s, p) => s + p.forms.missing, 0),
              items: ok.filter((p) => p.forms.missing > 0).map((p) => ({ url: p.url })),
            },
          },
        ]
      : []),
  ];
  return { pages, texts, facts };
}
