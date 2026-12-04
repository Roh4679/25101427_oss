import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { mergePackages } from "../adapters/osv.js";
import { scan } from "../scan.js";
import type { PageRoute, SourceFile } from "../types.js";
import { findApps, lockFilesFor } from "./apps.js";
import { projectDetector } from "./project.js";
import { routesDetector } from "./routes/index.js";
import { servicesDetector } from "./services.js";

// 하위 폴더 앱 인식 (2026-12-05 실사용: Next 앱이 web/ 안에 있어 framework unknown·라우트 0개·OSV 건너뜀, scoring.md T204~)
const file = (path: string, content = ""): SourceFile => ({ path, content });
const pkg = (path: string, deps: Record<string, string>, extra: Record<string, unknown> = {}) => file(path, JSON.stringify({ name: "x", dependencies: deps, ...extra }, null, 2));
const WEB = [
  pkg("web/package.json", { next: "15.0.0", react: "19.0.0", "@supabase/supabase-js": "2.0.0" }),
  file("web/app/page.tsx", "export default function P() { return <h1>홈</h1>; }"),
  file("web/app/privacy/page.tsx", "export default function P() { return <h1>개인정보처리방침</h1>; }"),
  file("README.md", "# 저장소"),
];
const facts = (d: { detect: (c: { root: string; files: SourceFile[]; mode: "static" }) => { key: string; value: unknown }[] }, files: SourceFile[]) =>
  Object.fromEntries(d.detect({ root: "/", files, mode: "static" }).map((f) => [f.key, f.value]));

describe("T204 앱 루트 찾기", () => {
  it("web/ 의 Next 앱: 프레임워크·의존성은 앱 폴더 기준", () => {
    expect(findApps(WEB).map((a) => [a.dir, a.framework])).toEqual([["web", "next-app"]]);
    expect(facts(projectDetector, WEB)).toMatchObject({ framework: "next-app", apps: [{ dir: "web", framework: "next-app" }], uses_supabase: true });
  });
  it("workspaces(apps/*)·frontend/·client/, node_modules 안은 제외", () => {
    const files = [
      pkg("package.json", {}, { workspaces: ["apps/*", "packages/*"] }),
      pkg("apps/site/package.json", { next: "15" }),
      file("apps/site/pages/index.tsx", "export default () => null;"),
      pkg("apps/admin/package.json", { vite: "5", react: "19" }),
      pkg("packages/ui/package.json", { clsx: "2" }),
      pkg("client/package.json", { vite: "5" }),
      pkg("node_modules/next/package.json", { react: "19" }),
      pkg("tools/script/package.json", { chalk: "5" }),
    ];
    expect(findApps(files).map((a) => [a.dir, a.framework])).toEqual([
      ["", "unknown"],
      ["apps/admin", "vite"],
      ["apps/site", "next-pages"],
      ["client", "vite"],
      ["packages/ui", "unknown"],
    ]);
  });
  it("루트에 앱이 있으면 지금과 같다 (하위 폴더 파일은 루트 앱의 라우트로 세지 않는다)", () => {
    const files = [pkg("package.json", { next: "15" }), file("app/page.tsx", "export default () => null;"), ...WEB];
    expect(findApps(files).map((a) => [a.dir, a.framework])).toEqual([
      ["", "next-app"],
      ["web", "next-app"],
    ]);
  });
});

describe("T205 라우트·서비스·lock 파일은 앱 폴더 기준", () => {
  it("web/app/privacy/page.tsx → /privacy (파일 위치는 저장소 기준)", () => {
    const pages = facts(routesDetector(), WEB).pages as PageRoute[];
    expect(pages.map((p) => [p.path, p.file])).toEqual([
      ["/", "web/app/page.tsx"],
      ["/privacy", "web/app/privacy/page.tsx"],
    ]);
  });
  it("서비스 위치는 그 앱의 package.json", () => {
    expect(facts(servicesDetector([{ name: "Supabase", packages: ["@supabase/*"] }]), WEB).overseas_services).toEqual(["Supabase"]);
  });
  it("lock 파일: 앱 폴더에 있으면 그것, 없으면 가까운 위 폴더(workspaces 루트)", () => {
    const apps = findApps([...WEB, pkg("apps/site/package.json", { next: "15" }), pkg("package.json", {}, { workspaces: ["apps/*"] })]);
    const paths = ["web/package-lock.json", "package-lock.json"];
    expect(lockFilesFor(apps, paths)).toEqual(["package-lock.json", "web/package-lock.json"]);
  });
});

describe("T205b 여러 lock 파일의 패키지 합치기", () => {
  it("같은 이름@버전은 한 번만, 한 앱이라도 배포용이면 배포용", () => {
    expect(
      mergePackages([
        { name: "a", version: "1.0.0", scope: "dev" },
        { name: "a", version: "1.0.0", scope: "prod" },
        { name: "b", version: "2.0.0", scope: "dev" },
      ]),
    ).toEqual([
      { name: "a", version: "1.0.0", scope: "prod" },
      { name: "b", version: "2.0.0", scope: "dev" },
    ]);
  });
});

describe("T206 리포트: 발견한 앱, 앱 여러 개 경고, 못 찾으면 안내", () => {
  const project = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), "vs-apps-"));
    for (const [p, c] of Object.entries(files)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), c);
    }
    return scan(root, {}, { network: false, region: "kr" }).report;
  };
  const next = JSON.stringify({ dependencies: { next: "15" } });
  it("앱 하나: project.apps, 경고 없음", () => {
    const r = project({ "web/package.json": next, "web/app/page.tsx": "export default () => null;" });
    expect(r.project).toMatchObject({ framework: "next-app", apps: [{ dir: "web", framework: "next-app" }] });
    expect(r.banners ?? []).toEqual([]);
  });
  it("화면 앱 2개 이상 → 맨 위 경고", () => {
    const r = project({ "web/package.json": next, "web/app/page.tsx": "export default () => null;", "admin/package.json": JSON.stringify({ devDependencies: { vite: "5" } }) });
    expect(r.banners).toContain("앱 2개를 합쳐서 판정했습니다. 정확한 판정은 앱 폴더를 각각 지정하세요 (admin/, web/).");
  });
  it("앱을 못 찾으면 unknown + 하위 폴더 안내", () => {
    const r = project({ "notes.txt": "메모" });
    expect(r.project.framework).toBe("unknown");
    expect(r.notes ?? []).toContain("앱(package.json이 있는 화면 프레임워크)을 찾지 못했습니다. 앱이 하위 폴더에 있다면 그 폴더를 직접 지정해 보세요 (예: vibe-signoff scan web).");
  });
});
