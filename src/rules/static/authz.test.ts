import { describe, expect, it } from "vitest";
import type { SourceFile } from "../../types.js";
import { authzDetector } from "./authz.js";
import { databaseDetector, openPolicies } from "./database.js";

// 권한 검사 (docs/spec/facts.md 6장 권한). 실제 DB에는 접속하지 않고 SQL·규칙·코드만 본다.
const file = (path: string, content = ""): SourceFile => ({ path, content });
const run = (files: SourceFile[]) =>
  Object.fromEntries(authzDetector.detect({ root: "/", files, mode: "static" }).map((f) => [f.key, f.value])) as Record<string, unknown>;
const sql = (s: string) => file("supabase/migrations/1.sql", s);
const short = (v: unknown) => (v as { command: string; target: string; line: number }[]).map((x) => `${x.command}:${x.target}:${x.line}`);

describe("로그인만 확인하는 정책 (authz_login_only) — Supabase", () => {
  const s = `create policy "a" on orders for update to authenticated using (true);
create policy "b" on orders for select using (auth.uid() is not null);
create policy "c" on orders for delete using ( auth.role() = 'authenticated' );
create policy "d" on orders for insert to authenticated with check ((select auth.uid()) is not null);
create policy "e" on orders for update using (auth.uid() = user_id);
create policy "f" on orders for select using (true);
-- create policy "g" on orders for delete using (auth.uid() is not null);
create policy "h" on orders to authenticated using (auth.uid() is not null);`;

  it("실패 케이스: 로그인 여부만 보는 조건, to authenticated + true", () => {
    expect(short(run([sql(s)]).authz_login_only)).toEqual(["update:orders:1", "select:orders:2", "delete:orders:3", "insert:orders:4", "all:orders:8"]);
  });
  it("통과 케이스: 본인 조건(auth.uid() = user_id), 주석 속 정책", () => {
    expect(run([sql(`create policy "e" on orders for update using (auth.uid() = user_id);`)]).authz_login_only).toEqual([]);
  });
  it("to authenticated + using (true)는 '누구나'가 아니라 '로그인한 누구나'로 분류한다", () => {
    expect(openPolicies([sql(s)]).map((p) => `${p.command}:${p.line}`)).toEqual(["select:6"]);
  });
});

describe("로그인만 확인하는 규칙 — Firebase", () => {
  const rules = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /notes/{noteId} {
      allow read: if request.auth.uid == resource.data.uid;
      allow write: if request.auth != null;
    }
    match /rooms/{roomId} {
      allow read, create: if request.auth != null && request.auth.uid != null;
      // allow delete: if request.auth != null;
    }
  }
}`;
  it("실패 케이스: write(=all)·read·create를 로그인만 확인, 가까운 match 경로를 대상으로", () => {
    expect(short(run([file("firestore.rules", rules)]).authz_login_only)).toEqual(["all:/notes/{noteId}:6", "select:/rooms/{roomId}:9", "insert:/rooms/{roomId}:9"]);
  });
  it("통과 케이스: 소유자 비교 조건, if true는 여기서 보지 않는다 (firebase_open_rules)", () => {
    expect(run([file("firestore.rules", "match /a/{id} {\n allow write: if request.auth.uid == resource.data.uid;\n allow read: if true;\n}")]).authz_login_only).toEqual([]);
  });
});

describe("소유자 필드 바꿔치기 (firebase_owner_field_unchecked)", () => {
  it("실패 케이스: update가 기존 소유자만 확인하고 새 값은 확인하지 않음", () => {
    const r = file("firestore.rules", "match /posts/{id} {\n  allow update: if request.auth.uid == resource.data.authorId;\n}");
    expect(run([r]).firebase_owner_field_unchecked).toEqual([{ field: "authorId", target: "/posts/{id}", file: "firestore.rules", line: 2 }]);
  });
  it("통과 케이스: 새 값(request.resource.data)도 확인, read는 대상 아님", () => {
    const ok = "match /posts/{id} {\n  allow update: if resource.data.authorId == request.auth.uid && request.resource.data.authorId == resource.data.authorId;\n  allow read: if request.auth.uid == resource.data.authorId;\n}";
    expect(run([file("firestore.rules", ok)]).firebase_owner_field_unchecked).toEqual([]);
  });
});

describe("공개 Storage (public_storage_buckets, storage_calls, storage_configs)", () => {
  it("실패 케이스: SQL로 만든 공개 버킷, createBucket public: true, storage.rules 읽기 if true", () => {
    const out = run([
      sql("insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true);\ninsert into storage.buckets (id, name) values ('private', 'private');"),
      file("lib/admin.ts", "await supabase.storage.createBucket('receipts', { public: true });"),
      file("storage.rules", "match /b/{bucket}/o {\n  match /images/{img} {\n    allow read: if true;\n  }\n}"),
    ]);
    expect(out.public_storage_buckets).toEqual([
      { name: "avatars", file: "supabase/migrations/1.sql", line: 1 },
      { name: "receipts", file: "lib/admin.ts", line: 1 },
      { name: "/images/{img}", file: "storage.rules", line: 3 },
    ]);
    expect(out.storage_configs).toEqual(["supabase/migrations/1.sql", "storage.rules"]);
  });
  it("storage.rules의 읽기 전용 if true는 db-access(firebase_open_rules)가 아니라 공개 Storage로 본다, 쓰기가 열린 규칙은 그대로 열림", () => {
    const r = file("storage.rules", "allow read: if true;\nallow write: if true;\nallow read, write: if true;\nallow get, list: if true;\nallow create;");
    const open = Object.fromEntries(databaseDetector.detect({ root: "/", files: [r], mode: "static" }).map((f) => [f.key, f.value])).firebase_open_rules;
    expect(open).toEqual([{ file: "storage.rules", line: 2 }, { file: "storage.rules", line: 3 }, { file: "storage.rules", line: 5 }]);
    // 쓰기가 섞인 규칙은 공개 Storage(확인 필요)로 내리지 않는다
    expect((run([r]).public_storage_buckets as { line: number }[]).map((b) => b.line)).toEqual([1, 4]);
  });
  it("firebase_rules_files: 규칙 파일 목록 (없으면 빈 배열)", () => {
    expect(run([file("firestore.rules"), file("storage.rules"), file("database.rules.json"), file("a.ts")]).firebase_rules_files).toEqual(["firestore.rules", "storage.rules", "database.rules.json"]);
    expect(run([file("a.ts")]).firebase_rules_files).toEqual([]);
  });
  it("설정 없이 코드에서 storage를 쓰면 storage_calls만 (대시보드 확인 필요)", () => {
    const out = run([file("lib/upload.ts", 'await supabase.storage.from("photos").upload(p, f);'), file("src/fb.ts", "const s = getStorage(app);")]);
    expect(out.storage_calls).toEqual([{ file: "lib/upload.ts", line: 1 }, { file: "src/fb.ts", line: 1 }]);
    expect(out.storage_configs).toEqual([]);
    expect(out.public_storage_buckets).toEqual([]);
  });
  it("통과 케이스: storage를 안 쓰는 코드", () => {
    expect(run([file("lib/db.ts", 'await supabase.from("posts").select();')]).storage_calls).toEqual([]);
  });
});

describe("권한이 큰 SQL (privileged_sql)", () => {
  it("실패 케이스: auth 확인 없는 security definer 함수, anon에 쓰기 권한", () => {
    const s = `create or replace function public.delete_order(order_id uuid) returns void
language sql security definer as $$ delete from orders where id = order_id $$;
grant insert, update on table public.orders to anon;`;
    expect(run([sql(s)]).privileged_sql).toEqual([
      { kind: "security_definer", name: "public.delete_order", file: "supabase/migrations/1.sql", line: 1 },
      { kind: "anon_grant", name: "public.orders", file: "supabase/migrations/1.sql", line: 3 },
    ]);
  });
  it("통과 케이스: auth.uid() 확인, 트리거 함수(RPC로 못 부름), security invoker, anon 읽기 권한", () => {
    const s = `create function mine() returns setof orders language sql security definer as $$ select * from orders where user_id = auth.uid() $$;
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles (id) values (new.id); return new; end; $$;
create function f() returns int language sql as $$ select 1 $$;
grant select on public.orders to anon;`;
    expect(run([sql(s)]).privileged_sql).toEqual([]);
  });
});

describe("관리자 API (admin_api_routes)", () => {
  it("실패 케이스: /admin 아래 API, service_role을 쓰는 API에 역할 확인 없음", () => {
    const out = run([
      file("app/api/admin/users/route.ts", "const { data: { user } } = await supabase.auth.getUser();\nawait db.from('users').delete();"),
      file("pages/api/reset.ts", "const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY);"),
    ]);
    expect(out.admin_api_routes).toEqual([
      { role_checked: false, file: "app/api/admin/users/route.ts", line: 1 },
      { role_checked: false, file: "pages/api/reset.ts", line: 1 },
    ]);
  });
  it("통과 케이스: 역할 확인(isAdmin·app_metadata.role), 웹훅 서명 확인, 관리자와 무관한 API", () => {
    const out = run([
      file("app/api/admin/route.ts", "if (user.app_metadata.role !== 'admin') return new Response(null, { status: 403 });"),
      file("app/api/stripe/route.ts", "const key = process.env.SUPABASE_SERVICE_ROLE_KEY;\nstripe.webhooks.constructEvent(body, sig, secret);"),
      file("app/api/posts/route.ts", "await getUser();"),
      file("app/admin/page.tsx", "export default function A() {}"),
    ]);
    expect(out.admin_api_routes).toEqual([
      { role_checked: true, file: "app/api/admin/route.ts", line: 1 },
      { role_checked: true, file: "app/api/stripe/route.ts", line: 1 },
    ]);
  });
});

describe("주소로 받은 ID로 조회·수정·삭제하는 API (id_routes)", () => {
  const AUTH = "const { data: { user } } = await supabase.auth.getUser();\n";
  it("실패 케이스: [id] 라우트가 로그인만 확인하고 소유자 조건 없이 조회", () => {
    const out = run([
      file("app/api/orders/[id]/route.ts", `${AUTH}const { data } = await supabase.from("orders").select().eq("id", params.id);`),
      file("pages/api/notes/[noteId].ts", `${AUTH}await prisma.note.delete({ where: { id: req.query.noteId } });`),
    ]);
    expect(out.id_routes).toEqual([
      { param: "id", owner_checked: false, file: "app/api/orders/[id]/route.ts", line: 1 },
      { param: "noteId", owner_checked: false, file: "pages/api/notes/[noteId].ts", line: 1 },
    ]);
  });
  it("통과 케이스: 소유자 조건(user_id), ID 없는 라우트·DB를 안 쓰는 라우트·로그인 확인 없는 라우트(다른 검사가 봄)는 대상 아님", () => {
    const out = run([
      file("app/api/orders/[id]/route.ts", `${AUTH}await supabase.from("orders").select().eq("id", params.id).eq("user_id", user.id);`),
      file("app/api/orders/route.ts", `${AUTH}await supabase.from("orders").select();`),
      file("app/api/echo/[id]/route.ts", `${AUTH}return Response.json({ id: params.id });`),
      file("app/api/public/[id]/route.ts", 'await supabase.from("posts").select().eq("id", params.id);'),
    ]);
    expect(out.id_routes).toEqual([{ param: "id", owner_checked: true, file: "app/api/orders/[id]/route.ts", line: 1 }]);
  });
});
