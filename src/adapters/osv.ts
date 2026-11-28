import { z } from "zod";
import type { SourceFile } from "../types.js";

// OSV 의존성 취약점 조회 (security/dependencies). 외부 네트워크 요청은 이 파일에서만 한다.
// 보내는 것: npm 공개 레지스트리에서 받은 패키지의 이름·버전·생태계뿐. 사용자 코드, 파일 경로, 프로젝트 이름은 보내지 않는다.
// --no-network면 부르지 않는다 (cli.md 2장).

export const OSV_URL = "https://api.osv.dev/v1/querybatch";
const BATCH = 1000;
const TIMEOUT_MS = 20_000;

export interface PackageRef {
  name: string;
  version: string;
}

const lockSchema = z.looseObject({
  packages: z.record(z.string(), z.looseObject({ version: z.string().optional(), resolved: z.string().optional(), link: z.boolean().optional() })).optional(),
});

// package-lock.json(v2·v3)에서 npm 공개 레지스트리 패키지만 (file:, git:, workspace, 사내 레지스트리 제외)
export function lockPackages(files: SourceFile[]): PackageRef[] | undefined {
  const content = files.find((f) => f.path === "package-lock.json")?.content;
  if (content === undefined) return undefined;
  let parsed;
  try {
    parsed = lockSchema.safeParse(JSON.parse(content));
  } catch {
    return undefined;
  }
  if (!parsed.success) return undefined;
  const seen = new Set<string>();
  const out: PackageRef[] = [];
  for (const [key, v] of Object.entries(parsed.data.packages ?? {})) {
    if (!key || v.link || !v.version || !v.resolved?.startsWith("https://registry.npmjs.org/")) continue;
    const name = key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
    const id = `${name}@${v.version}`;
    if (!seen.has(id)) {
      seen.add(id);
      out.push({ name, version: v.version });
    }
  }
  return out;
}

const responseSchema = z.object({
  results: z.array(z.looseObject({ vulns: z.array(z.looseObject({ id: z.string() })).optional() })),
});

export interface AuditResult {
  queried: number;
  packages: { name: string; version: string; vulns: string[] }[]; // 조회한 패키지 전부 (취약점 없으면 vulns: [])
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export async function queryOsv(packages: PackageRef[], fetchFn: Fetch = fetch as unknown as Fetch): Promise<AuditResult> {
  const out: AuditResult["packages"] = [];
  for (let i = 0; i < packages.length; i += BATCH) {
    const batch = packages.slice(i, i + BATCH);
    // 요청 본문: 이름·버전·생태계만
    const body = JSON.stringify({ queries: batch.map((p) => ({ package: { name: p.name, ecosystem: "npm" }, version: p.version })) });
    const res = await fetchFn(OSV_URL, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`OSV 응답 ${res.status}`);
    const data = responseSchema.parse(await res.json());
    batch.forEach((p, j) => out.push({ ...p, vulns: (data.results[j]?.vulns ?? []).map((v) => v.id) }));
  }
  return { queried: packages.length, packages: out };
}
