import { isCodeFile, isHtmlFile, lex, lineIndex } from "../../scanner/source.js";
import type { Detector, Loc } from "../../types.js";

// 사용자 게시물 신호 (docs/spec/facts.md 4장 user_content): 파일 업로드 입력, 사용자 글을 DB·저장소에 추가하는 호출.
// 호출 목록은 services.yaml user_content. 판단(약관 권고)은 지식 베이스가 한다.

const FILE_INPUT = /<input\b[^>]*\btype\s*=\s*\{?\s*["'`]?file\b/gi;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function userContentDetector(calls: string[]): Detector {
  const patterns = calls.map((name) => ({ name, re: new RegExp(`${name.startsWith(".") ? "" : "\\b"}${escapeRe(name)}\\s*\\(`, "g") }));
  return {
    id: "user-content",
    detect(ctx) {
      const found: ({ kind: "file_upload" | "db_insert"; name: string } & Loc)[] = [];
      for (const f of ctx.files) {
        if (f.content === undefined || !(isCodeFile(f.path) || isHtmlFile(f.path))) continue;
        const line = lineIndex(f.content);
        // 코드는 주석을 빼고 본다. 입력란 속성은 문자열이라 code에서, 호출은 문자열까지 지운 blanked에서 ("insert coin" 같은 글자는 제외)
        const { code, blanked } = isCodeFile(f.path) ? lex(f.content) : { code: f.content.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " ")), blanked: "" };
        for (const m of code.matchAll(FILE_INPUT)) found.push({ kind: "file_upload", name: "input[type=file]", file: f.path, line: line(m.index) });
        for (const p of patterns) for (const m of blanked.matchAll(p.re)) found.push({ kind: "db_insert", name: p.name, file: f.path, line: line(m.index) });
      }
      return [{ key: "user_content", value: found }];
    },
  };
}
