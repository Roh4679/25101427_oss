import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadServices } from "../../knowledge/services.js";
import { gitignoreMatcher } from "../../scanner/gitignore.js";
import type { Detector, SourceFile } from "../../types.js";
import { databaseDetector, openPolicies, tablesWithoutRls } from "./database.js";
import { patternsDetector } from "./patterns.js";
import { mask, secretsDetector } from "./secrets.js";
import { fakeKey } from "../../../test/fake-key.js";

const file = (path: string, content = ""): SourceFile => ({ path, content });
const run = (d: Detector, files: SourceFile[]) =>
  Object.fromEntries(d.detect({ root: "/", files, mode: "static" }).map((f) => [f.key, f.value])) as Record<string, unknown>;
const SV = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml"));
const NAMES = SV.env_names;
// 테스트용 키는 실행할 때 만든다 (저장소에 키 모양 문자열을 두지 않는다, fixtures/README.md)
const KEY = fakeKey("sk-proj-", 48, "security-test");

describe(".gitignore 해석 (git 없을 때)", () => {
  const ignored = gitignoreMatcher([file(".gitignore", ".env*\n!.env.example\nnode_modules/\n/build\n"), file("apps/.gitignore", "secret.txt\n")]);
  it.each([
    [".env", true],
    [".env.local", true],
    [".env.example", false], // T75 부정 패턴
    ["apps/web/.env", true], // 슬래시 없는 패턴은 어느 깊이든
    ["node_modules/a/index.js", true], // 폴더 규칙
    ["build/out.js", true],
    ["src/build/out.js", false], // 앞 / = 루트 기준
    ["apps/secret.txt", true], // 하위 .gitignore
    ["secret.txt", false],
  ])("%s → %s", (p, v) => expect(ignored(p)).toBe(v));
});

describe("secrets (T64~T71)", () => {
  const detect = (files: SourceFile[], tracked?: string[], ignoredPaths: string[] = []) =>
    run(secretsDetector({ tracked, ignored: (p) => ignoredPaths.includes(p) }, NAMES, SV.secret_detection), files);

  it("T64 무시되고 추적되지 않은 .env → 노출 없음", () => {
    expect(detect([file(".env", "A=1")], [], [".env"]).env_files_exposed).toEqual([]);
  });
  it("T65 무시되지만 추적됨 → tracked", () => {
    expect(detect([file(".env", "A=1")], [".env"], [".env"]).env_files_exposed).toEqual([{ reason: "tracked", file: ".env", line: 1 }]);
  });
  it("T66 무시되지 않음 → not_ignored, T72 추적 정보 없으면 git_tracked null", () => {
    const out = detect([file(".env", "A=1")]);
    expect(out.env_files_exposed).toEqual([{ reason: "not_ignored", file: ".env", line: 1 }]);
    expect(out.env_files).toEqual([{ path: ".env", gitignored: false, git_tracked: null }]);
  });
  it("T67 .env.example은 env 파일이 아니다", () => {
    expect(detect([file(".env.example", "OPENAI_API_KEY=")]).env_files).toEqual([]);
  });
  it("T68 클라이언트 변수의 비밀값 → public_env (마스킹)", () => {
    expect(detect([file(".env", `NEXT_PUBLIC_OPENAI_API_KEY=${KEY}`)], [], [".env"]).secrets_exposed).toEqual([
      { rule: "openai-api-key", name: "NEXT_PUBLIC_OPENAI_API_KEY", masked: "sk-p****", via: "public_env", file: ".env", line: 1 },
    ]);
  });
  it("T69 VITE_ 이름의 비밀 변수 → public_env", () => {
    expect(detect([file(".env", "VITE_STRIPE_SECRET_KEY=whatever")]).secrets_exposed).toMatchObject([{ via: "public_env", rule: "env:VITE_STRIPE_SECRET_KEY" }]);
  });
  it("T70 소스에 직접 쓴 키 → hardcoded, 원문은 Fact에 없다", () => {
    const out = detect([file("src/api.ts", `const k = "${KEY}";`)]);
    expect(out.secrets_exposed).toEqual([{ rule: "openai-api-key", name: "k", masked: "sk-p****", via: "hardcoded", file: "src/api.ts", line: 1 }]);
    expect(JSON.stringify(out)).not.toContain(KEY);
  });
  it("T71 공개용 키(anon, Firebase web apiKey)·서버 전용 변수 → 클라이언트 노출 아님", () => {
    const out = detect([
      file(".env", "NEXT_PUBLIC_SUPABASE_ANON_KEY=abc\nNEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyTEST\nSUPABASE_SERVICE_ROLE_KEY=abc"),
      file("src/firebase.ts", 'const cfg = { apiKey: "AIzaSyTESTONLY00000000000000000000000" };'),
    ], [], [".env"]);
    expect(out.secrets_exposed).toEqual([{ rule: "env:SUPABASE_SERVICE_ROLE_KEY", name: "SUPABASE_SERVICE_ROLE_KEY", masked: "abc****", via: "env_file", file: ".env", line: 3 }]);
  });
  it("T90 공개용 이름 허용 목록: Firebase API_KEY·Supabase publishable은 비밀값이 아니다 (오탐 수정)", () => {
    const out = detect([file(".env", "NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyTEST\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_x\nNEXT_PUBLIC_MYAPP_FIREBASE_API_KEY=x")], [], [".env"]);
    expect(out.secrets_exposed).toEqual([]);
  });
  it("T91 제한이 필요한 공개 키(Google Maps)는 비밀값이 아니라 확인 필요 대상", () => {
    const out = detect([file(".env", "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=AIzaSyTEST")], [], [".env"]);
    expect(out.secrets_exposed).toEqual([]);
    expect(out.public_keys_needing_restriction).toEqual([{ name: "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", file: ".env", line: 1 }]);
  });
  it("T92 PRIVATE_KEY·DATABASE_URL 이름은 비밀값 (클라이언트 접두사면 public_env)", () => {
    const out = detect([file(".env", "FIREBASE_PRIVATE_KEY=abc\nDATABASE_URL=file:./dev.db\nVITE_PRIVATE_KEY=abc")], [], [".env"]);
    expect((out.secrets_exposed as { rule: string; via: string }[]).map((s) => [s.rule, s.via])).toEqual([
      ["env:FIREBASE_PRIVATE_KEY", "env_file"],
      ["env:DATABASE_URL", "env_file"],
      ["env:VITE_PRIVATE_KEY", "public_env"],
    ]);
  });
  it("T93 값에 '://아이디:비밀번호@'가 있으면 이름과 무관하게 비밀값 (.env·코드 모두)", () => {
    const url = ["postgres://admin", "TESTONLY@db.example.com:5432/app"].join(":");
    const out = detect([file(".env", `NEXT_PUBLIC_CONN=${url}`), file("src/db.ts", `const c = "${url}";`)], [], [".env"]);
    expect(out.secrets_exposed).toEqual([
      { rule: "credentials-in-url", name: "NEXT_PUBLIC_CONN", masked: "post****", via: "public_env", file: ".env", line: 1 },
      { rule: "credentials-in-url", name: "c", masked: "post****", via: "hardcoded", file: "src/db.ts", line: 1 },
    ]);
  });
  it("T94 비밀번호 없는 주소(https://host/path, user@host)는 비밀값이 아니다", () => {
    const out = detect([file("src/a.ts", 'const a = "https://api.example.com/v1"; const b = "mailto:help@example.com";')]);
    expect(out.secrets_exposed).toEqual([]);
  });

  it("T165 단어 중간의 접두사(ta+sk-, my_sk_live_, x-ghp_)는 키가 아니다 (오탐 재현, 2026-12-05)", () => {
    const tail = "runner-queue-processing-v2";
    const glued = [
      `const q = "ta${"sk-"}${tail}";`,
      `const a = "di${"sk-"}ant-${tail}";`,
      `const s = "my_${"sk_live_"}${"a".repeat(20)}";`,
      `const g = "x-${"ghp_"}${"a".repeat(36)}";`,
      `const w = "x-${"AKIA"}${"A".repeat(16)}";`,
    ];
    expect(detect([file("src/a.ts", glued.join("\n"))]).secrets_exposed).toEqual([]);
    // 접두사 앞이 따옴표·공백·= 이면 그대로 잡는다
    expect(detect([file("src/b.ts", `const h = { Authorization: "Bearer ${KEY}" };`)]).secrets_exposed).toMatchObject([{ rule: "openai-api-key" }]);
  });

  it("주석 속 키는 잡지 않는다, mask는 앞 4자", () => {
    expect(detect([file("src/a.ts", `// ${KEY}`)]).secrets_exposed).toEqual([]);
    expect(mask("abcdefgh")).toBe("abcd****");
  });

  it("로그인 세션 파일(Playwright storageState 모양: cookies·origins)이 추적되거나 무시되지 않음 → session_files_exposed", () => {
    const state = file("playwright/.auth/user.json", '{ "cookies": [{ "name": "sid" }], "origins": [] }');
    const ignoredState = file("auth.json", '{"cookies":[],"origins":[]}');
    const other = file("package.json", '{ "name": "x", "cookies": [] }');
    expect(detect([state, ignoredState, other], ["playwright/.auth/user.json"], ["auth.json"]).session_files_exposed).toEqual([
      { reason: "tracked", file: "playwright/.auth/user.json", line: 1 },
    ]);
    expect(detect([file("s.json", '{"cookies":[],"origins":[]}')], [], []).session_files_exposed).toEqual([{ reason: "not_ignored", file: "s.json", line: 1 }]);
  });
});

describe("database (T80~T89)", () => {
  const sql = (path: string, s: string) => file(path, s);
  it("T80 RLS 활성화가 없는 public 테이블 (위치 포함)", () => {
    expect(tablesWithoutRls([sql("supabase/migrations/1.sql", "-- 메모\ncreate table public.posts (id int);")])).toEqual([
      { table: "posts", file: "supabase/migrations/1.sql", line: 2 },
    ]);
  });
  it("T81 RLS 켬, 다른 스키마·주석 속 SQL은 무시", () => {
    const s = `create table if not exists "profiles" (id uuid);
alter table public.profiles enable row level security;
create table private.logs (id int);
/* create table public.ghost (id int); */`;
    expect(tablesWithoutRls([sql("supabase/migrations/1.sql", s)])).toEqual([]);
  });
  it("T87 다음 파일에서 켬 → 통과, T88 뒤에서 끔 → 실패", () => {
    const a = sql("supabase/migrations/1.sql", "create table posts (id int);");
    const on = sql("supabase/migrations/2.sql", "alter table only posts enable row level security;");
    const off = sql("supabase/migrations/3.sql", "alter table posts disable row level security;");
    expect(tablesWithoutRls([a, on])).toEqual([]);
    expect(tablesWithoutRls([a, on, off]).map((t) => t.table)).toEqual(["posts"]);
  });
  it("T82 SQL 없음 + .from() 호출 / T86 인증만 쓰면 호출 없음", () => {
    const out = run(databaseDetector, [file("lib/db.ts", 'import { createClient } from "@supabase/supabase-js";\nawait supabase.from("posts").select();')]);
    expect(out.supabase_migrations).toEqual([]);
    expect(out.supabase_from_calls).toEqual([{ file: "lib/db.ts", line: 2 }]);
    expect(run(databaseDetector, [file("a.ts", "await supabase.auth.signUp({});")]).supabase_from_calls).toEqual([]);
    expect(run(databaseDetector, [file("a.ts", "Array.from([1])")]).supabase_from_calls).toEqual([]);
  });
  it("T83 클라이언트 파일의 service_role / T85 서버 파일은 통과", () => {
    const pkg = file("package.json", '{"dependencies":{"next":"14"}}');
    const client = file("app/admin/page.tsx", '"use client";\nconst k = process.env.SUPABASE_SERVICE_ROLE_KEY;');
    const server = file("app/api/admin/route.ts", "const k = process.env.SUPABASE_SERVICE_ROLE_KEY;");
    expect(run(databaseDetector, [pkg, client]).service_role_in_client).toEqual([{ file: "app/admin/page.tsx", line: 2 }]);
    expect(run(databaseDetector, [pkg, server]).service_role_in_client).toEqual([]);
  });
  it("T84 NEXT_PUBLIC_*SERVICE_ROLE* 이름은 .env에 있어도 노출", () => {
    expect(run(databaseDetector, [file(".env", "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=x")]).service_role_in_client).toEqual([{ file: ".env", line: 1 }]);
  });
  it("T89 Firebase 규칙: if true·조건 없는 allow는 열림, 인증 조건은 통과", () => {
    const open = file("firestore.rules", "match /{doc=**} {\n  allow read, write: if true;\n}");
    const ok = file("storage.rules", "allow read: if request.auth != null;");
    const rtdb = file("database.rules.json", '{ "rules": { ".read": true } }');
    expect(run(databaseDetector, [open, ok, rtdb]).firebase_open_rules).toEqual([
      { file: "firestore.rules", line: 2 },
      { file: "database.rules.json", line: 1 },
    ]);
  });
});

describe("using (true) 정책 (T96~T100)", () => {
  const sql = `create table posts (id int);
alter table posts enable row level security;
create policy "모두 읽기" on public.posts for select using (true);
create policy "모두 쓰기" on posts for insert with check ( true );
create policy "모두 수정" on posts for update using (true);
create policy "모두 삭제" on posts as permissive for delete to anon using (true);
create policy "전부" on posts using (true);
create policy "본인만" on posts for update using (auth.uid() = id);
-- create policy "주석" on posts for select using (true);
create policy "다른 스키마" on private.logs for select using (true);`;

  it("명령별로 찾고, 본인 조건·주석·다른 스키마는 제외", () => {
    expect(openPolicies([file("supabase/migrations/1.sql", sql)]).map((p) => `${p.command}:${p.line}`)).toEqual([
      "select:3",
      "insert:4",
      "update:5",
      "delete:6",
      "all:7",
    ]);
  });
  it("T100 clean-app처럼 auth.uid() 조건뿐이면 없음", () => {
    expect(openPolicies([file("a.sql", 'create policy "본인" on profiles for select using (auth.uid() = id);')])).toEqual([]);
  });
});

describe("patterns (SEC-03)", () => {
  it("eval·dangerouslySetInnerHTML·CORS *·인증 없는 API 라우트 (실패 케이스)", () => {
    const out = run(patternsDetector, [
      file("src/a.ts", 'eval(code);\nres.setHeader("Access-Control-Allow-Origin", "*");'),
      file("src/b.tsx", "<div dangerouslySetInnerHTML={{ __html: x }} />"),
      file("app/api/posts/route.ts", "export async function GET() { return Response.json([]); }"),
    ]);
    expect((out.dangerous_patterns as { kind: string }[]).map((p) => p.kind)).toEqual(["eval", "cors_wildcard", "dangerously_set_inner_html", "unauth_api_route"]);
  });
  it("통과 케이스: 주석·문자열 속 단어, 인증을 확인하는 API 라우트", () => {
    const out = run(patternsDetector, [
      file("src/a.ts", '// eval(x)\nconst s = "dangerouslySetInnerHTML";'),
      file("pages/api/me.ts", "const { data } = await supabase.auth.getUser(); export default function h() {}"),
    ]);
    expect(out.dangerous_patterns).toEqual([]);
  });
});
