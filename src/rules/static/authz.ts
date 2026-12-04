import { isCodeFile, lex, lineIndex } from "../../scanner/source.js";
import type { Detector, Loc, SourceFile } from "../../types.js";
import { isMigration, policies, type PolicyCommand, stripRulesComments, stripSql } from "./database.js";
import { API_ROUTE, AUTH_CHECK } from "./patterns.js";

// 권한 검사 (docs/spec/facts.md 6장 권한): 로그인만 확인하는 규칙, 소유자 필드 바꿔치기, 공개 Storage,
// 권한이 큰 SQL, 관리자 API, 주소로 받은 ID로 데이터를 다루는 API. 실제 DB에는 접속하지 않는다. 판단은 지식 베이스가 한다.

type Source = "supabase" | "firebase";
export type LoginOnly = { source: Source; target: string; command: PolicyCommand } & Loc;

// 공백·괄호·select를 지운 조건이 이 목록뿐이면 "로그인 여부만" 본다
const norm = (c: string) => c.replace(/[\s()]/g, "").replace(/select/gi, "").toLowerCase();
const SB_LOGIN = new Set(["auth.uidisnotnull", "auth.role='authenticated'", "auth.role='authenticated'::text", "auth.jwtisnotnull"]);
const FB_LOGIN = new Set(["request.auth!=null", "request.auth.uid!=null"]);

function supabaseLoginOnly(migrations: SourceFile[]): LoginOnly[] {
  return policies(migrations).flatMap((p) => {
    // 수정·삭제·조회는 using(어느 행을 건드릴 수 있나), 추가는 with check
    const cond = p.command === "insert" ? (p.check ?? p.using) : (p.using ?? p.check);
    if (cond === undefined) return [];
    const loginOnly = SB_LOGIN.has(norm(cond)) || (p.authenticatedOnly && /^true$/i.test(cond));
    return loginOnly ? [{ source: "supabase" as const, target: p.table, command: p.command, file: p.file, line: p.line }] : [];
  });
}

const OPS: Record<string, PolicyCommand> = { read: "select", get: "select", list: "select", create: "insert", update: "update", delete: "delete", write: "all" };
interface Allow extends Loc {
  ops: string[];
  cond: string;
  target: string; // 바로 앞의 match 경로
}

// ponytail: 중첩을 따지지 않고 바로 앞의 match 경로를 대상으로 본다. 오탐이 확인되면 규칙 파서로 바꾼다.
function allows(f: SourceFile): Allow[] {
  const code = stripRulesComments(f.content ?? "");
  const line = lineIndex(code);
  const matches = [...code.matchAll(/\bmatch\s+(\/\S*)\s*\{/g)];
  return [...code.matchAll(/\ballow\s+([\w\s,]+?)\s*:\s*if\s+([^;]+);/g)].map((m) => ({
    ops: m[1]!.split(",").map((o) => o.trim()),
    cond: m[2]!.trim(),
    target: matches.filter((x) => x.index < m.index).at(-1)?.[1] ?? "",
    file: f.path,
    line: line(m.index),
  }));
}

const isRules = (f: SourceFile) => /(?:^|\/)(?:firestore|storage)\.rules$/.test(f.path);

function firebaseLoginOnly(rules: Allow[]): LoginOnly[] {
  return rules
    .filter((a) => a.cond.split("&&").every((part) => FB_LOGIN.has(norm(part))))
    .flatMap((a) => a.ops.flatMap((op) => (OPS[op] ? [{ source: "firebase" as const, target: a.target, command: OPS[op], file: a.file, line: a.line }] : [])));
}

// update가 기존 소유자(resource.data.X == request.auth.uid)만 보고 새 값(request.resource.data)은 보지 않음
function ownerTransfer(rules: Allow[]): ({ field: string; target: string } & Loc)[] {
  return rules.flatMap((a) => {
    if (!a.ops.some((op) => op === "update" || op === "write") || /request\.resource\.data/.test(a.cond)) return [];
    const m = a.cond.match(/(?<!request\.)resource\.data\.(\w+)\s*==\s*request\.auth\.uid\b|request\.auth\.uid\s*==\s*resource\.data\.(\w+)/);
    return m ? [{ field: (m[1] ?? m[2])!, target: a.target, file: a.file, line: a.line }] : [];
  });
}

const BUCKET_SQL = /\binsert\s+into\s+storage\.buckets\b[^;]*;/gi;
const CREATE_BUCKET = /\bcreateBucket\s*\(\s*["'`]([^"'`]+)["'`]\s*,\s*\{[^}]*\bpublic\s*:\s*true/g;
const STORAGE_CALL = /\.storage\s*\.from\s*\(|\bgetStorage\s*\(/g;

const FUNC = /\bcreate\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\(([^)]*)\)([\s\S]*?)\$(\w*)\$([\s\S]*?)\$\4\$([^;]*);/gi;
const GRANT = /\bgrant\s+([\w\s,]+?)\s+on\s+(?:table\s+)?([\w."]+)\s+to\s+([^;]+);/gi;

function privilegedSql(migrations: SourceFile[]): ({ kind: "security_definer" | "anon_grant"; name: string } & Loc)[] {
  return migrations.flatMap((f) => {
    const sql = stripSql(f.content ?? "");
    const line = lineIndex(sql);
    const out: ({ kind: "security_definer" | "anon_grant"; name: string } & Loc)[] = [];
    for (const m of sql.matchAll(FUNC)) {
      const [, name, , head, , body, tail] = m;
      const definer = /\bsecurity\s+definer\b/i.test(head! + tail!);
      const trigger = /\breturns\s+(?:event_)?trigger\b/i.test(head!); // 트리거 함수는 RPC로 부를 수 없다
      if (definer && !trigger && !/\bauth\.(?:uid|jwt|role)\s*\(/i.test(body!)) out.push({ kind: "security_definer", name: name!.replace(/"/g, ""), file: f.path, line: line(m.index) });
    }
    for (const m of sql.matchAll(GRANT)) {
      const anon = m[3]!.split(",").some((r) => r.trim().toLowerCase() === "anon");
      if (anon && /\b(?:insert|update|delete|truncate|all)\b/i.test(m[1]!)) out.push({ kind: "anon_grant", name: m[2]!.replace(/"/g, ""), file: f.path, line: line(m.index) });
    }
    return out;
  });
}

const ADMIN_PATH = /(?:^|\/)admin(?:\/|\.|$)/;
const SERVICE_ROLE = /service_role\w*/gi;
// 서버에서 역할·관리자 여부를 확인하는 코드, 또는 사용자 대신 서명·비밀값으로 호출자를 확인하는 코드(웹훅·크론)
const ROLE_CHECK = /\broles?\b|isAdmin|is_admin|requireAdmin|checkAdmin|ADMIN_(?:EMAILS?|IDS?|USERS?)|app_metadata|hasRole|checkRole|constructEvent|verifySignature|CRON_SECRET/i;
const ID_SEGMENT = /\[(?!\.\.\.)(\w+)\]/;
const DB_ACCESS = /\.from\s*\(|\bprisma\.\w+\.\w+\s*\(|\.(?:findUnique|findFirst|findOne|findById\w*|updateOne|deleteOne)\s*\(|\b(?:getDoc|updateDoc|deleteDoc|setDoc)\s*\(|\.query\s*\(/;
// 조회 조건에 소유자를 넣은 흔적
const OWNER = /\buser_?id\b|\bowner_?id\b|\bauthor_?id\b|\bcreated_by\b|\buser\.id\b|\buid\b|\bauth\.uid\s*\(/i;

export const authzDetector: Detector = {
  id: "authz",
  detect(ctx) {
    const migrations = ctx.files.filter((f) => isMigration(f.path));
    const rules = ctx.files.filter(isRules).flatMap(allows);

    const buckets: ({ name: string } & Loc)[] = [];
    for (const f of migrations) {
      const sql = stripSql(f.content ?? "");
      const line = lineIndex(sql);
      for (const m of sql.matchAll(BUCKET_SQL)) {
        if (/\btrue\b/i.test(m[0])) buckets.push({ name: m[0].match(/\bvalues\s*\(\s*'([^']+)'/i)?.[1] ?? "", file: f.path, line: line(m.index) });
      }
    }
    const storageCalls: Loc[] = [];
    const admin: ({ role_checked: boolean } & Loc)[] = [];
    const ids: ({ param: string; owner_checked: boolean } & Loc)[] = [];
    for (const f of ctx.files) {
      if (f.content === undefined || !isCodeFile(f.path)) continue;
      const { code } = lex(f.content); // 주석은 빼고 문자열은 남긴다 (.eq("user_id", ...))
      const line = lineIndex(f.content);
      for (const m of code.matchAll(CREATE_BUCKET)) buckets.push({ name: m[1]!, file: f.path, line: line(m.index) });
      for (const m of code.matchAll(STORAGE_CALL)) storageCalls.push({ file: f.path, line: line(m.index) });
      if (!API_ROUTE.test(f.path)) continue;
      if (ADMIN_PATH.test(f.path) || /service_role/i.test(code)) admin.push({ role_checked: ROLE_CHECK.test(code.replace(SERVICE_ROLE, "")), file: f.path, line: 1 });
      const param = f.path.match(ID_SEGMENT)?.[1];
      if (param && AUTH_CHECK.test(code) && DB_ACCESS.test(code)) ids.push({ param, owner_checked: OWNER.test(code), file: f.path, line: 1 });
    }
    for (const a of rules) {
      const storage = a.file.endsWith("storage.rules");
      if (storage && a.cond === "true" && a.ops.every((op) => OPS[op] === "select")) buckets.push({ name: a.target, file: a.file, line: a.line });
    }

    return [
      { key: "firebase_rules_files", value: ctx.files.filter((f) => /(?:^|\/)(?:firestore\.rules|storage\.rules|database\.rules\.json)$/.test(f.path)).map((f) => f.path) },
      { key: "authz_login_only", value: [...supabaseLoginOnly(migrations), ...firebaseLoginOnly(rules)] },
      { key: "firebase_owner_field_unchecked", value: ownerTransfer(rules) },
      { key: "public_storage_buckets", value: buckets },
      { key: "storage_calls", value: storageCalls },
      {
        key: "storage_configs",
        value: ctx.files.filter((f) => (isMigration(f.path) && /\bstorage\.(?:buckets|objects)\b/i.test(stripSql(f.content ?? ""))) || f.path.endsWith("storage.rules")).map((f) => f.path),
      },
      { key: "privileged_sql", value: privilegedSql(migrations) },
      { key: "admin_api_routes", value: admin },
      { key: "id_routes", value: ids },
    ];
  },
};
