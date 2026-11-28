// 터미널 줄바꿈: 단어 경계에서 직접 나눈다. 터미널이 긴 줄을 접으면 줄 끝 공백이 사라져 보이기 때문이다.

// 한글·한자·전각 문자와 이모지는 2칸
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1faff}⛔✅⚠]/u;

export function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += ch === "️" ? 0 : WIDE.test(ch) ? 2 : 1;
  return w;
}

// 너비를 넘는 줄을 공백에서 나눈다. 이어지는 줄은 원래 들여쓰기 + 2칸. 너비보다 긴 단어는 자르지 않는다.
export function wrapLine(line: string, width: number): string[] {
  if (displayWidth(line) <= width) return [line];
  const indent = line.match(/^\s*/)![0];
  const next = `${indent}  `;
  const words = line.slice(indent.length).split(/ +/);
  const out: string[] = [];
  let cur = indent;
  for (const word of words) {
    const head = out.length === 0 ? indent : next;
    const candidate = cur === head ? cur + word : `${cur} ${word}`;
    if (cur !== head && displayWidth(candidate) > width) {
      out.push(cur);
      cur = next + word;
    } else {
      cur = candidate;
    }
  }
  out.push(cur);
  return out;
}

export const wrapText = (text: string, width: number) =>
  text
    .split("\n")
    .flatMap((l) => wrapLine(l, width))
    .join("\n");
