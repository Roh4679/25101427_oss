// 텍스트 정규화와 패턴 비교 (docs/spec/evidence-dsl.md 1장, 3.1)

export type Pattern = string | { regex: string };
export type PatternItem = Pattern | Pattern[]; // 배열 = 동의어

const ALNUM = /[a-z0-9]/;

// NFC → 소문자 → 공백 제거 ("국외 이전" = "국외이전", NBSP 포함).
// 영문·숫자 사이의 공백만 한 칸 남긴다: 영어 낱말 경계 ("We are No.1 app" ≠ "weareno.1app", T181)
export function normalize(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/gu, (m, at: number, s: string) => (ALNUM.test(s[at - 1] ?? "") && ALNUM.test(s[at + m.length] ?? "") ? " " : ""));
}

const synonyms = (item: PatternItem): Pattern[] => (Array.isArray(item) ? item : [item]);

// 패턴이 영문·숫자로 시작·끝나면 그 앞·뒤가 영문·숫자가 아니어야 한다 ("No.1" ≠ "NO.12345", T180).
// 한글 낱말 경계는 보지 않는다 (조사가 붙으므로, 2단계 AST 범위)
function includesWord(text: string, pat: string): boolean {
  if (pat === "") return true;
  const [first, last] = [ALNUM.test(pat[0]!), ALNUM.test(pat[pat.length - 1]!)];
  for (let i = text.indexOf(pat); i !== -1; i = text.indexOf(pat, i + 1)) {
    const before = text[i - 1] ?? "";
    const after = text[i + pat.length] ?? "";
    if (!(first && ALNUM.test(before)) && !(last && ALNUM.test(after))) return true;
  }
  return false;
}

// 정규식은 정규화한 텍스트에 적용한다. exact면 전체 일치.
export function matchPattern(normText: string, p: Pattern, exact = false): boolean {
  if (typeof p === "string") return exact ? normText === normalize(p) : includesWord(normText, normalize(p));
  return new RegExp(exact ? `^(?:${p.regex})$` : p.regex, "u").test(normText);
}

export const matchItem = (normText: string, item: PatternItem, exact = false): boolean =>
  synonyms(item).some((p) => matchPattern(normText, p, exact));

export const regexesOf = (items: PatternItem[]): string[] =>
  items.flatMap(synonyms).flatMap((p) => (typeof p === "string" ? [] : [p.regex]));
