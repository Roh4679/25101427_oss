import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";

// 로그인 세션 파일 (cli.md login). 사람이 브라우저에서 직접 로그인한 뒤의 쿠키·저장소(Playwright storageState)만 둔다.
// 비밀번호는 보지도 저장하지도 않는다. 세션은 비밀값이라 프로젝트 폴더가 아니라 사용자 홈에 둔다
// (프로젝트를 zip으로 공유·제출할 때 딸려 나가지 않게).

export { REDACTED_TEXT as REDACTED } from "../../knowledge/evaluate.js";
export const SESSION_MAX_DAYS = 7;

const stateSchema = z.object({
  cookies: z.array(z.object({ name: z.string(), domain: z.string() }).passthrough()),
  origins: z.array(z.unknown()),
});
export type StorageState = z.infer<typeof stateSchema>;

const fileSchema = z
  .object({
    version: z.literal(1),
    origin: z.string().url(),
    created_at: z.string().datetime(),
    state: stateSchema,
  })
  .strict();
export type StoredSession = z.infer<typeof fileSchema>;

// ~/.vibe-signoff/sessions/<폴더 이름>-<절대 경로 해시 8자>.json. Windows 드라이브 문자 대소문자는 같은 프로젝트로 본다.
export function sessionFile(root: string, home = homedir()): string {
  const abs = resolve(root);
  const hash = createHash("sha256").update(abs.replace(/\\/g, "/").toLowerCase()).digest("hex").slice(0, 8);
  const name = basename(abs).replace(/[^\w.-]/g, "_") || "project";
  return join(home, ".vibe-signoff", "sessions", `${name}-${hash}.json`);
}

export function saveSession(file: string, origin: string, state: StorageState, now = new Date()): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const data: StoredSession = { version: 1, origin, created_at: now.toISOString(), state };
  writeFileSync(file, JSON.stringify(data), { mode: 0o600 }); // 본인만 읽기 (Windows에서는 무시됨)
}

export type LoadedSession =
  | { status: "ok"; session: StoredSession }
  | { status: "expired"; createdAt: string }
  | { status: "invalid" }
  | { status: "none" };

export function loadSession(file: string, now = new Date()): LoadedSession {
  if (!existsSync(file)) return { status: "none" };
  let data: StoredSession;
  try {
    data = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return { status: "invalid" };
  }
  const age = now.getTime() - new Date(data.created_at).getTime();
  if (age > SESSION_MAX_DAYS * 86_400_000) return { status: "expired", createdAt: data.created_at };
  return { status: "ok", session: data };
}
