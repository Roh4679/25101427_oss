import type { Service } from "../knowledge/services.js";
import type { Detector, Loc } from "../types.js";
import { globToRegExp } from "./files.js";
import { CODE_FILE, readPackageJson } from "./project.js";

// "*.supabase.co" → ".supabase.co" 포함, "@vercel/*" → 접두어
const packageMatches = (pattern: string, dep: string) => (pattern.endsWith("*") ? dep.startsWith(pattern.slice(0, -1)) : dep === pattern);
const hostNeedle = (host: string) => (host.startsWith("*.") ? host.slice(1) : host);

export function usedServices(table: Service[], ctx: Parameters<Detector["detect"]>[0]): { service: Service; at: Loc }[] {
  const pkg = readPackageJson(ctx.files);
  const deps = [...Object.keys(pkg?.dependencies ?? {}), ...Object.keys(pkg?.devDependencies ?? {})];
  const code = ctx.files.filter((f) => CODE_FILE.test(f.path) && f.content !== undefined);
  const pkgLine = (name: string) => {
    const c = ctx.files.find((f) => f.path === "package.json")?.content ?? "";
    const i = c.indexOf(`"${name}"`);
    return i < 0 ? 1 : c.slice(0, i).split("\n").length;
  };
  return table.flatMap((service) => {
    const dep = deps.find((d) => (service.packages ?? []).some((p) => packageMatches(p, d)));
    if (dep) return [{ service, at: { file: "package.json", line: pkgLine(dep) } }];
    for (const h of service.hosts ?? []) {
      const f = code.find((x) => x.content!.includes(hostNeedle(h)));
      if (f) return [{ service, at: { file: f.path, line: f.content!.slice(0, f.content!.indexOf(hostNeedle(h))).split("\n").length } }];
    }
    const file = (service.files ?? []).map(globToRegExp).flatMap((re) => ctx.files.filter((f) => re.test(f.path)))[0];
    return file ? [{ service, at: { file: file.path, line: 1 } }] : [];
  });
}

// 결제 SDK: payment_sdks (facts.md 1장). 목록은 services.yaml payments
export function paymentsDetector(table: Service[]): Detector {
  return {
    id: "payments",
    detect: (ctx) => [{ key: "payment_sdks", value: usedServices(table, ctx).map(({ service, at }) => ({ name: service.name, ...at })) }],
  };
}

// 지원 범위 밖 유형: unsupported_platforms (facts.md 1장)
export function platformsDetector(table: (Service & { kind: string })[]): Detector {
  return {
    id: "platforms",
    detect: (ctx) => [
      { key: "unsupported_platforms", value: usedServices(table, ctx).map(({ service, at }) => ({ name: service.name, kind: (service as unknown as { kind: string }).kind, ...at })) },
    ],
  };
}

// 대응표는 지식 베이스 데이터로 받는다 (코드에 서비스 목록을 두지 않는다).
export function servicesDetector(table: Service[]): Detector {
  return {
    id: "services",
    detect(ctx) {
      const pkg = readPackageJson(ctx.files);
      const deps = [...Object.keys(pkg?.dependencies ?? {}), ...Object.keys(pkg?.devDependencies ?? {})];
      const code = ctx.files.filter((f) => CODE_FILE.test(f.path) && f.content !== undefined);
      const used = table.filter(
        (s) =>
          (s.packages ?? []).some((p) => deps.some((d) => packageMatches(p, d))) ||
          (s.hosts ?? []).some((h) => code.some((f) => f.content!.includes(hostNeedle(h)))) ||
          (s.files ?? []).map(globToRegExp).some((re) => ctx.files.some((f) => re.test(f.path))),
      );
      return [{ key: "overseas_services", value: used.map((s) => s.name) }];
    },
  };
}
