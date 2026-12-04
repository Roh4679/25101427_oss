import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadServices } from "../../knowledge/services.js";
import type { SourceFile } from "../../types.js";
import { userContentDetector } from "./user-content.js";

// 사용자 게시물 신호 (ux/terms-page 적용 조건, 2026-12-04). 목록은 services.yaml user_content.
const LIST = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml")).user_content;
const file = (path: string, content: string): SourceFile => ({ path, content });
const run = (files: SourceFile[]) => userContentDetector(LIST).detect({ root: "/", files, mode: "static" })[0]!.value;

describe("user_content", () => {
  it("실패(신호 있음) 케이스: 파일 업로드 입력, Supabase insert, Firestore addDoc", () => {
    expect(
      run([
        file("app/upload/page.tsx", '<form>\n  <input type="file" accept="image/*" />\n</form>'),
        file("lib/posts.ts", 'await supabase.from("posts").insert({ body });'),
        file("src/comments.js", "import { addDoc } from 'firebase/firestore';\nawait addDoc(collection(db, 'comments'), c);"),
      ]),
    ).toEqual([
      { kind: "file_upload", name: "input[type=file]", file: "app/upload/page.tsx", line: 2 },
      { kind: "db_insert", name: ".insert", file: "lib/posts.ts", line: 1 },
      { kind: "db_insert", name: "addDoc", file: "src/comments.js", line: 2 },
    ]);
  });
  it("통과(신호 없음) 케이스: 정보 제공 사이트, 주석·문자열 속 단어, 배열 메서드", () => {
    expect(
      run([
        file("src/main.js", '// addDoc(x)\nconst s = "insert coin";\nconst rates = await fetch("/rates.json");\nlist.push(1);\narr.splice(0, 0, x);'),
        file("index.html", '<input type="text" name="q">'),
      ]),
    ).toEqual([]);
  });
});
