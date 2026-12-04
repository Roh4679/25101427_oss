import type { Detector, Fact, ScanContext, SourceFile } from "../types.js";
import { type App, appFiles, detectFramework, findApps, parsePackageJson, type PackageJson, screenApps } from "./apps.js";

export { detectFramework, type PackageJson };

// 검사 대상 루트의 package.json (리포트의 프로젝트 이름 등). 앱별 package.json은 apps.ts
export const readPackageJson = (files: SourceFile[]): PackageJson | undefined => parsePackageJson(files.find((f) => f.path === "package.json")?.content);

// 모든 앱의 의존성 합 (dependencies + devDependencies)
export const allDeps = (apps: App[]) => [...new Set(apps.flatMap((a) => a.deps))];

export const CODE_FILE = /\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte|html?)$/;

const codeMentions = (files: SourceFile[], host: string) =>
  files.some((f) => CODE_FILE.test(f.path) && f.content?.includes(host) === true);

// facts.md 1장: scan_mode, framework, apps, dependencies, uses_*
export const projectDetector: Detector = {
  id: "project",
  detect(ctx: ScanContext): Fact[] {
    const apps = findApps(ctx.files);
    const deps = allDeps(apps);
    const hasDep = (name: string) => deps.includes(name);
    const hasDepPrefix = (prefix: string) => deps.some((d) => d.startsWith(prefix));
    // 앱 폴더 기준 경로로도 본다 (web/supabase/, web/vercel.json)
    const appPaths = apps.flatMap((a) => appFiles(ctx.files, a, apps).map((f) => f.path));
    const hasPath = (test: (p: string) => boolean) => ctx.files.some((f) => test(f.path)) || appPaths.some(test);
    // 대표 프레임워크: 첫 화면 앱. 없으면 루트 파일로 (지금과 같다)
    const framework = screenApps(apps)[0]?.framework ?? detectFramework(ctx.files, deps);

    const facts: Record<string, unknown> = {
      scan_mode: ctx.mode,
      framework,
      apps: apps.map((a) => ({ dir: a.dir, framework: a.framework })),
      dependencies: deps,
      uses_supabase: hasDepPrefix("@supabase/") || hasPath((p) => p.startsWith("supabase/")),
      uses_firebase: hasDep("firebase") || hasDep("firebase-admin") || hasPath((p) => p === "firebase.json"),
      uses_openai: hasDep("openai") || codeMentions(ctx.files, "api.openai.com"),
      uses_anthropic: hasDep("@anthropic-ai/sdk") || codeMentions(ctx.files, "api.anthropic.com"),
      uses_vercel: hasDepPrefix("@vercel/") || hasPath((p) => p === "vercel.json"),
    };
    return Object.entries(facts).map(([key, value]) => ({ key, value }));
  },
};
