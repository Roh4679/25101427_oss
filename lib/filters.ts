// 오탐 필터 기본기 (feature-tree 0. 오탐 방지)
// 키나 문구를 "문제"로 보고하기 전에 이 함수들로 걸러 낸다.

// 예시·자리표시 값에 자주 들어가는 단어
// password·localhost: .env.example의 "postgres://user:password@localhost:5432/db" 같은 개발용 예시 값
const PLACEHOLDER_WORDS = /your|example|xxx|dummy|sample|placeholder|changeme|insert|replace|redacted|password|localhost|127\.0\.0\.1|<[^>]+>|\*{3,}|1234|abcd/i;

export function isPlaceholder(value: string): boolean {
  return PLACEHOLDER_WORDS.test(value);
}

// 글자가 얼마나 뒤죽박죽인지 (섀넌 엔트로피, 글자당 비트). 진짜 키는 보통 4 이상.
export function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let e = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    e -= p * Math.log2(p);
  }
  return e;
}

// 진짜 키처럼 생겼는지: 자리표시 단어가 없고, 충분히 길고, 무작위성이 높음
export function looksLikeRealSecret(value: string): boolean {
  return value.length >= 20 && !isPlaceholder(value) && entropy(value) >= 3.5;
}

// 바로 앞 문맥이 "예:", "예시", "e.g." 같은 예시 표지로 끝나는지
const EXAMPLE_MARKER = /(예\s*[:)]|예시\s*:?|예를 들어|e\.g\.|ex\)|샘플\s*:?|sample\s*:?)\s*$/i;

export function isExampleContext(textBefore: string): boolean {
  return EXAMPLE_MARKER.test(textBefore);
}

// 응답이 HTML 화면인지. 파일(.env, .map, JSON 등)이 있어야 할 자리에 안내 화면을 주는 사이트가 많아서,
// HTML이면 그 파일이 아닌 것으로 본다 (경로 대입 검사의 오탐 방지)
export function isHtmlPage(contentType: string | null, body: string): boolean {
  return /text\/html/i.test(contentType ?? '') || /^\s*</.test(body);
}
