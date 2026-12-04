import { z } from "zod";
import type { SourceFile } from "../types.js";

// OSV 의존성 취약점 조회 (security/dependencies). 외부 네트워크 요청은 이 파일에서만 한다.
// 보내는 것: npm 공개 레지스트리에서 받은 패키지의 이름·버전·생태계뿐. 사용자 코드, 파일 경로, 프로젝트 이름은 보내지 않는다.
// --no-network면 부르지 않는다 (cli.md 2장).

export const OSV_URL = "https://api.osv.dev/v1/querybatch";
// 취약점 상세 (심각도). 보내는 것은 취약점 id뿐 (사용자 결정 2026-12-05)
export const OSV_VULN_URL = "https://api.osv.dev/v1/vulns/";
const DETAIL_CONCURRENCY = 8;

// GHSA database_specific.severity (CRITICAL·HIGH·MODERATE·LOW). 없거나 조회에 실패하면 unknown
export type Severity = "critical" | "high" | "moderate" | "low" | "unknown";
export const SEVERITY_ORDER: Severity[] = ["critical", "high", "moderate", "low", "unknown"];
// 가장 높은 심각도 (SEVERITY_ORDER에서 가장 앞). 빈 목록이면 undefined
export const maxSeverity = (list: Severity[]): Severity | undefined =>
  list.length === 0 ? undefined : SEVERITY_ORDER[Math.min(...list.map((x) => SEVERITY_ORDER.indexOf(x)))];

const BATCH = 1000;
const TIMEOUT_MS = 20_000;

export interface PackageRef {
  name: string;
  version: string;
  // 아래는 lock 파일에서 계산한 정보. OSV에는 보내지 않는다 (요청 본문은 이름·버전·생태계뿐)
  relation?: "direct" | "indirect"; // package.json에 직접 적은 의존성인지
  scope?: "prod" | "dev"; // 개발용(devDependencies로만 쓰임)이면 dev
  via?: string; // 간접 의존성이면 그것을 끌어온 직접 의존성
}

const deps = z.record(z.string(), z.string()).optional();
const lockSchema = z.looseObject({
  packages: z
    .record(
      z.string(),
      z.looseObject({
        version: z.string().optional(),
        resolved: z.string().optional(),
        link: z.boolean().optional(),
        dev: z.boolean().optional(),
        dependencies: deps,
        optionalDependencies: deps,
        devDependencies: deps,
        peerDependencies: deps,
      }),
    )
    .optional(),
});

const nameOf = (key: string) => key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);

// npm 해석 규칙: parent/node_modules/child → 위 폴더로 올라가며 찾고 → 최상위 node_modules/child
function resolveChild(parent: string, child: string, keys: Set<string>): string | undefined {
  let base = parent;
  for (;;) {
    const k = base ? `${base}/node_modules/${child}` : `node_modules/${child}`;
    if (keys.has(k)) return k;
    if (!base) return undefined;
    const i = base.lastIndexOf("/node_modules/");
    base = i < 0 ? "" : base.slice(0, i);
  }
}

// 여러 lock 파일의 패키지를 합친다: 같은 이름@버전은 한 번만, 어느 하나라도 배포용(prod)이면 배포용
export function mergePackages(list: PackageRef[]): PackageRef[] {
  const byId = new Map<string, PackageRef>();
  for (const p of list) {
    const id = `${p.name}@${p.version}`;
    const prev = byId.get(id);
    if (!prev) byId.set(id, p);
    else if (prev.scope === "dev" && p.scope !== "dev") byId.set(id, p);
  }
  return [...byId.values()];
}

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
  const all = parsed.data.packages ?? {};
  const rootPkg = all[""] ?? {};
  const direct = new Set(Object.keys({ ...rootPkg.dependencies, ...rootPkg.devDependencies, ...rootPkg.optionalDependencies, ...rootPkg.peerDependencies }));
  const keys = new Set(Object.keys(all));

  // 누가 누구를 끌어오는지 (자식 → 부모들)
  const parents = new Map<string, string[]>();
  for (const [key, v] of Object.entries(all)) {
    for (const child of Object.keys({ ...v.dependencies, ...v.optionalDependencies })) {
      const c = resolveChild(key, child, keys);
      if (c) parents.set(c, [...(parents.get(c) ?? []), key]);
    }
  }
  const isDirectKey = (k: string) => k === `node_modules/${nameOf(k)}` && direct.has(nameOf(k));
  // 위로 올라가며 처음 만나는 직접 의존성
  const viaOf = (key: string): string | undefined => {
    const seen = new Set([key]);
    let frontier = parents.get(key) ?? [];
    while (frontier.length > 0) {
      const hit = frontier.find((k) => k !== "" && isDirectKey(k));
      if (hit) return nameOf(hit);
      frontier = frontier.flatMap((k) => (seen.has(k) ? [] : (seen.add(k), parents.get(k) ?? [])));
    }
    return undefined;
  };

  const seen = new Set<string>();
  const out: PackageRef[] = [];
  for (const [key, v] of Object.entries(all)) {
    if (!key || v.link || !v.version || !v.resolved?.startsWith("https://registry.npmjs.org/")) continue;
    const name = nameOf(key);
    const id = `${name}@${v.version}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const relation = isDirectKey(key) ? "direct" : "indirect";
    const via = relation === "indirect" ? viaOf(key) : undefined;
    out.push({ name, version: v.version, relation, scope: v.dev ? "dev" : "prod", ...(via ? { via } : {}) });
  }
  return out;
}

const responseSchema = z.object({
  results: z.array(z.looseObject({ vulns: z.array(z.looseObject({ id: z.string() })).optional() })),
});

export interface AuditResult {
  queried: number;
  // 조회한 패키지 전부 (취약점 없으면 vulns: []). details: 취약점 id별 심각도, severity: 그중 가장 높은 것 (2026-12-05)
  packages: (PackageRef & { vulns: string[]; details?: { id: string; severity: Severity }[]; severity?: Severity })[];
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const vulnSchema = z.looseObject({ database_specific: z.looseObject({ severity: z.string().optional() }).optional() });
const SEVERITY_OF: Record<string, Severity> = { CRITICAL: "critical", HIGH: "high", MODERATE: "moderate", MEDIUM: "moderate", LOW: "low" };

// 취약점 id별 심각도: 같은 id는 한 번만, 동시 요청은 limit개까지. 실패한 id는 unknown (검사는 계속한다)
export async function fetchSeverities(ids: string[], fetchFn: Fetch = fetch as unknown as Fetch, limit = DETAIL_CONCURRENCY): Promise<Map<string, Severity>> {
  const unique = [...new Set(ids)];
  const out = new Map<string, Severity>();
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const id = unique[next++]!;
      try {
        const res = await fetchFn(OSV_VULN_URL + encodeURIComponent(id), { method: "GET", headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        const data = res.ok ? vulnSchema.safeParse(await res.json()) : undefined;
        out.set(id, SEVERITY_OF[(data?.success ? data.data.database_specific?.severity : undefined)?.toUpperCase() ?? ""] ?? "unknown");
      } catch {
        out.set(id, "unknown");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, unique.length) }, worker));
  return out;
}

export async function queryOsv(packages: PackageRef[], fetchFn: Fetch = fetch as unknown as Fetch): Promise<AuditResult> {
  const out: (PackageRef & { vulns: string[] })[] = [];
  for (let i = 0; i < packages.length; i += BATCH) {
    const batch = packages.slice(i, i + BATCH);
    // 요청 본문: 이름·버전·생태계만
    const body = JSON.stringify({ queries: batch.map((p) => ({ package: { name: p.name, ecosystem: "npm" }, version: p.version })) });
    const res = await fetchFn(OSV_URL, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`OSV 응답 ${res.status}`);
    const data = responseSchema.parse(await res.json());
    batch.forEach((p, j) => out.push({ ...p, vulns: (data.results[j]?.vulns ?? []).map((v) => v.id) }));
  }
  // 취약점이 있을 때만 상세 조회 (심각도)
  const severities = await fetchSeverities(out.flatMap((p) => p.vulns), fetchFn);
  const withSeverity = out.map((p) => {
    const details = p.vulns.map((id) => ({ id, severity: severities.get(id) ?? ("unknown" as Severity) }));
    const severity = maxSeverity(details.map((d) => d.severity));
    return { ...p, details, ...(severity ? { severity } : {}) };
  });
  return { queried: packages.length, packages: withSeverity };
}
