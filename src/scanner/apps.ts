import { z } from "zod";
import type { SourceFile } from "../types.js";
import { globToRegExp } from "./files.js";

// 앱 루트 찾기 (2026-12-05, scoring.md T204~T206). 검사 대상 아래에서 package.json으로 앱 폴더를 찾는다.
// 파일 수집은 그대로 저장소 전체이고(루트의 .env·.gitignore·supabase/도 본다), 경로 규칙이 있는 탐지만 앱 폴더 기준으로 한다.

const packageJsonSchema = z.looseObject({
  name: z.string().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  workspaces: z.union([z.array(z.string()), z.looseObject({ packages: z.array(z.string()).optional() })]).optional(),
});
export type PackageJson = z.infer<typeof packageJsonSchema>;

// 깨진 package.json은 없는 것으로 본다 (사용자 프로젝트 문제이지 실행 오류가 아니다)
export function parsePackageJson(content: string | undefined): PackageJson | undefined {
  if (content === undefined) return undefined;
  try {
    const parsed = packageJsonSchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const NEXT_APP_PAGE = /^(src\/)?app\/(.*\/)?page\.(tsx|jsx|ts|js)$/;
const NEXT_PAGES = /^(src\/)?pages\/.+\.(tsx|jsx|ts|js)$/;
const STATIC_HTML = /^(public\/)?[^/]+\.html$/;

export type Framework = "next-app" | "next-pages" | "react-router" | "vite" | "static-html" | "unknown";

// files: 앱 폴더 기준 경로
export function detectFramework(files: SourceFile[], deps: string[]): Framework {
  const has = (re: RegExp) => files.some((f) => re.test(f.path));
  const next = deps.includes("next");
  if (next && has(NEXT_APP_PAGE)) return "next-app";
  if (next && has(NEXT_PAGES)) return "next-pages";
  if (deps.includes("react-router") || deps.includes("react-router-dom")) return "react-router";
  // vite는 보통 devDependencies에 있다 (deps는 dependencies + devDependencies)
  if (deps.includes("vite")) return "vite";
  if (has(STATIC_HTML)) return "static-html";
  return "unknown";
}

// 화면 프레임워크 의존성: 하위 폴더 package.json이 이 중 하나를 쓰면 앱으로 본다
const SCREEN_DEPS = new Set(["next", "react", "react-dom", "vite", "vue", "nuxt", "svelte", "@sveltejs/kit", "astro", "expo", "react-native", "@remix-run/react", "solid-js", "@angular/core", "gatsby"]);
const SKIP = /(?:^|\/)(?:node_modules|\.next|dist|build|coverage|\.git)\//;

export interface App {
  dir: string; // 저장소 기준 폴더 ("" = 검사 대상 루트)
  pkgFile?: string; // 그 앱의 package.json 경로 (저장소 기준)
  pkg?: PackageJson;
  deps: string[];
  framework: Framework;
}

const depsOf = (p?: PackageJson) => [...Object.keys(p?.dependencies ?? {}), ...Object.keys(p?.devDependencies ?? {})];
const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const under = (path: string, dir: string) => dir === "" || path.startsWith(`${dir}/`);

// 앱 폴더 기준 경로로 바꾼 파일 목록. 루트 앱(dir "")은 하위 앱 폴더의 파일을 뺀다
export function appFiles(files: SourceFile[], app: App, apps: App[]): SourceFile[] {
  if (app.dir === "") return files.filter((f) => !apps.some((a) => a.dir !== "" && under(f.path, a.dir)));
  return files.filter((f) => under(f.path, app.dir)).map((f) => ({ ...f, path: f.path.slice(app.dir.length + 1) }));
}

// workspaces (package.json의 workspaces, pnpm-workspace.yaml의 packages) 폴더 glob
function workspaceGlobs(files: SourceFile[], root?: PackageJson): RegExp[] {
  const ws = root?.workspaces;
  const globs = Array.isArray(ws) ? ws : (ws?.packages ?? []);
  const pnpm = files.find((f) => f.path === "pnpm-workspace.yaml")?.content ?? "";
  for (const m of pnpm.matchAll(/^\s*-\s*["']?([^"'\s#]+)["']?/gm)) globs.push(m[1]!);
  return globs.map((g) => globToRegExp(g.replace(/\/+$/, "")));
}

// 앱 목록: 루트(package.json이 있거나 화면 파일이 있을 때) + 화면 프레임워크를 쓰거나 workspaces에 적힌 하위 폴더. 루트가 먼저, 나머지는 경로순
export function findApps(files: SourceFile[]): App[] {
  const pkgFiles = files.filter((f) => /(?:^|\/)package\.json$/.test(f.path) && !SKIP.test(f.path));
  const rootPkg = parsePackageJson(files.find((f) => f.path === "package.json")?.content);
  const ws = workspaceGlobs(files, rootPkg);
  const subs: App[] = pkgFiles
    .filter((f) => f.path !== "package.json")
    .flatMap((f) => {
      const pkg = parsePackageJson(f.content);
      const dir = dirOf(f.path);
      const deps = depsOf(pkg);
      return deps.some((d) => SCREEN_DEPS.has(d)) || ws.some((re) => re.test(dir)) ? [{ dir, pkgFile: f.path, ...(pkg ? { pkg } : {}), deps, framework: "unknown" as Framework }] : [];
    })
    .sort((a, b) => (a.dir < b.dir ? -1 : 1));
  const root: App = { dir: "", ...(rootPkg ? { pkgFile: "package.json", pkg: rootPkg } : {}), deps: depsOf(rootPkg), framework: "unknown" };
  const all = [root, ...subs];
  for (const a of all) a.framework = detectFramework(appFiles(files, a, all), a.deps);
  // 루트는 package.json이 있거나 화면이 있을 때만 앱이다
  return root.pkgFile || root.framework !== "unknown" || subs.length === 0 ? all : subs;
}

// 화면 앱: 프레임워크를 알아낸 앱
export const screenApps = (apps: App[]) => apps.filter((a) => a.framework !== "unknown");

// 앱마다 쓸 package-lock.json: 앱 폴더에 있으면 그것, 없으면 가장 가까운 위 폴더 (npm workspaces는 루트에 하나). 중복 없이 경로순
export function lockFilesFor(apps: App[], lockPaths: string[]): string[] {
  const found = new Set<string>();
  for (const a of apps) {
    for (let dir = a.dir; ; dir = dirOf(dir)) {
      const p = dir ? `${dir}/package-lock.json` : "package-lock.json";
      if (lockPaths.includes(p)) {
        found.add(p);
        break;
      }
      if (dir === "") break;
    }
  }
  return [...found].sort();
}
