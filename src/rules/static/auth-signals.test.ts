import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadServices } from "../../knowledge/services.js";
import type { SourceFile } from "../../types.js";
import { authDetector } from "./auth.js";

// 재현 (2026-12-04): authz-app은 auth.uid() 정책·request.auth 규칙·getUser가 있는 로그인 앱인데 "로그인 신호 없음"으로 나왔다.
// 로그인 상태 확인 호출(services.yaml auth_checks)과 DB 정책·규칙의 인증 조건을 약한 신호로 더한다.
const S = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml"));
const file = (path: string, content: string): SourceFile => ({ path, content });
const run = (files: SourceFile[]) =>
  authDetector(S.auth, S.auth_calls, S.auth_checks).detect({ root: "/", files, mode: "static" })[0]!.value as { kind: string; name: string; file: string; line: number }[];

describe("약한 로그인 신호: 로그인 상태 확인, DB 정책·규칙의 인증 조건", () => {
  it("실패(신호 있음) 케이스: getUser·getSession·onAuthStateChanged, auth.uid() 정책, request.auth 규칙", () => {
    const out = run([
      file("app/api/orders/[id]/route.ts", "const { data } = await supabase.auth.getUser();"),
      file("lib/session.ts", "const { data } = await supabase.auth.getSession();"),
      file("src/fb.js", "onAuthStateChanged(auth, (u) => setUser(u));"),
      file("supabase/migrations/1.sql", "-- 주석\ncreate policy a on t for select using (auth.uid() = user_id);"),
      file("firestore.rules", "match /a/{id} {\n  allow read: if request.auth != null;\n}"),
    ]);
    expect(out.map((s) => `${s.kind}:${s.name}:${s.file}:${s.line}`)).toEqual([
      "session_check:auth.getUser:app/api/orders/[id]/route.ts:1",
      "session_check:auth.getSession:lib/session.ts:1",
      "session_check:onAuthStateChanged:src/fb.js:1",
      "policy:auth.uid():supabase/migrations/1.sql:2",
      "policy:request.auth:firestore.rules:2",
    ]);
  });
  it("통과(신호 없음) 케이스: 주석 속 호출, 비슷한 이름의 다른 함수, 인증 조건 없는 정책·규칙", () => {
    const out = run([
      file("src/a.ts", "// supabase.auth.getUser()\nconst u = getUserName(id);\nconst s = getSessionStorage();"),
      file("supabase/migrations/1.sql", "create policy a on t for select using (true); -- auth.uid()"),
      file("firestore.rules", "match /a/{id} {\n  allow read: if true;\n}"),
    ]);
    expect(out).toEqual([]);
  });
});
