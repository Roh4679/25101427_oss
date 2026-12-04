import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lockPackages, OSV_URL, OSV_VULN_URL, queryOsv, type Fetch } from "../../adapters/osv.js";
import { loadServices } from "../../knowledge/services.js";
import { codeRoutes } from "../../scanner/routes/code-routes.js";
import { paymentsDetector } from "../../scanner/services.js";
import type { Detector, SourceFile } from "../../types.js";
import { contentDetector } from "./content.js";

const file = (path: string, content: string): SourceFile => ({ path, content });
const run = (d: Detector, files: SourceFile[]) =>
  Object.fromEntries(d.detect({ root: "/", files, mode: "static" }).map((f) => [f.key, f.value])) as Record<string, unknown>;

describe("react-router 해석기 (code-route)", () => {
  const page = file("src/pages/Privacy.jsx", "export default () => <h1>개인정보 처리방침</h1>;");
  it("createBrowserRouter 객체 배열: path와 element 컴포넌트의 파일", () => {
    const main = file(
      "src/main.jsx",
      `import { createBrowserRouter } from "react-router-dom";\nimport Privacy from "./pages/Privacy";\nconst r = createBrowserRouter([{ path: "/", element: <Home /> }, { path: "privacy", element: <Privacy /> }, { path: "*", element: <NotFound /> }]);`,
    );
    expect(codeRoutes([main, page])).toEqual([
      { path: "/", source: "code-route", file: "src/main.jsx" },
      { path: "/privacy", source: "code-route", file: "src/pages/Privacy.jsx" },
    ]);
  });
  it("<Route path element> JSX, 주석 속 Route는 무시", () => {
    const app = file(
      "src/App.tsx",
      `import { Routes, Route } from "react-router";\nimport { Privacy as P } from "./pages/Privacy";\n// <Route path="/hidden" />\nexport default () => <Routes><Route path="/privacy" element={<P />} /></Routes>;`,
    );
    expect(codeRoutes([app, page])).toEqual([{ path: "/privacy", source: "code-route", file: "src/pages/Privacy.jsx" }]);
  });
  it("react-router를 import하지 않는 파일의 path: 는 라우트가 아니다", () => {
    expect(codeRoutes([file("src/config.js", 'export default { path: "/api" };')])).toEqual([]);
  });
});

describe("결제 SDK (services.yaml payments)", () => {
  const { payments } = loadServices(join(import.meta.dirname, "../../../knowledge/kr/services.yaml"));
  it("패키지(위치: package.json 줄) / 스크립트 주소 / 없음", () => {
    const pkg = file("package.json", '{\n  "dependencies": {\n    "@tosspayments/payment-widget-sdk": "^0.12.2"\n  }\n}');
    expect(run(paymentsDetector(payments), [pkg]).payment_sdks).toEqual([{ name: "토스페이먼츠", file: "package.json", line: 3 }]);
    const html = file("index.html", '<script src="https://js.stripe.com/v3/"></script>');
    expect(run(paymentsDetector(payments), [html]).payment_sdks).toEqual([{ name: "Stripe", file: "index.html", line: 1 }]);
    expect(run(paymentsDetector(payments), [file("package.json", '{"dependencies":{"react":"18"}}')]).payment_sdks).toEqual([]);
  });
});

describe("버튼 라벨·후기 컴포넌트", () => {
  it("button 텍스트, aria-label 우선, 빈 버튼은 '', input submit value, role=button", () => {
    const f = file("a.tsx", `<button>가입하기</button>\n<button aria-label="닫기"><Icon /></button>\n<button></button>\n<input type="submit" value="보내기" />\n<div role="button">클릭</div>`);
    expect((run(contentDetector, [f]).buttons as { label: string }[]).map((b) => b.label)).toEqual(["가입하기", "닫기", "", "보내기", "클릭"]);
  });
  it("후기 컴포넌트 안의 하드코딩 후기 배열(이름+별점/본문 2개 이상) / 한 개뿐이면 아님", () => {
    const many = file("src/Reviews.jsx", `const R = [{ name: "a", rating: 5 }, { name: "b", text: "좋아요" }];\nexport function Reviews() { return null; }`);
    const one = file("src/Testimonial.jsx", `const R = [{ name: "a", rating: 5 }];\nexport function Testimonial() {}`);
    const out = run(contentDetector, [many, one]);
    expect(out.hardcoded_reviews).toEqual([{ count: 2, file: "src/Reviews.jsx", line: 1 }]);
    expect((out.review_components as unknown[]).length).toBeGreaterThan(0);
    expect(run(contentDetector, [file("src/Home.jsx", "export default function Home() {}")]).review_components).toEqual([]);
  });
});

describe("OSV (녹화한 응답, 네트워크 없음)", () => {
  const recorded = JSON.parse(readFileSync(join(import.meta.dirname, "../../../test/osv/querybatch-recorded.json"), "utf8"));
  const lock = file(
    "package-lock.json",
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { name: "my-secret-project", version: "1.0.0" },
        "node_modules/lodash": { version: "4.17.15", resolved: "https://registry.npmjs.org/lodash/-/lodash-4.17.15.tgz" },
        "node_modules/a/node_modules/zod": { version: "4.6.7", resolved: "https://registry.npmjs.org/zod/-/zod-4.6.7.tgz" },
        "node_modules/@company/internal": { version: "1.0.0", resolved: "https://npm.company.example/@company/internal-1.0.0.tgz" },
        "node_modules/local": { version: "0.0.1", resolved: "file:../local" },
        "packages/web": { version: "0.0.1" },
        "node_modules/web": { link: true, resolved: "packages/web" },
      },
    }),
  );

  it("공개 레지스트리 패키지만 (사내 레지스트리·file:·workspace·프로젝트 자신 제외)", () => {
    expect(lockPackages([lock])!.map((p) => `${p.name}@${p.version}`)).toEqual(["lodash@4.17.15", "zod@4.6.7"]);
    expect(lockPackages([])).toBeUndefined();
  });

  it("요청 본문에는 이름·버전·생태계만 있다 (코드·경로·프로젝트 이름 없음)", async () => {
    const sent: { url: string; body: string }[] = [];
    const fake: Fetch = async (url, init) => {
      sent.push({ url, body: init.body ?? "" });
      return { ok: true, status: 200, json: async () => recorded };
    };
    const out = await queryOsv(lockPackages([lock])!, fake);
    // 첫 요청은 querybatch, 나머지는 취약점 id별 상세(GET, 본문 없음, 주소에 id만, 2026-12-05)
    expect(sent[0]!.url).toBe(OSV_URL);
    expect(sent.slice(1).every((s) => s.url.startsWith(OSV_VULN_URL) && s.body === "")).toBe(true);
    expect(JSON.parse(sent[0]!.body)).toEqual({
      queries: [
        { package: { name: "lodash", ecosystem: "npm" }, version: "4.17.15" },
        { package: { name: "zod", ecosystem: "npm" }, version: "4.6.7" },
      ],
    });
    expect(sent[0]!.body).not.toMatch(/my-secret-project|company|node_modules|file:/);
    expect(out.queried).toBe(2);
    expect(out.packages[0]!.vulns.length).toBeGreaterThan(0); // 녹화 시점의 lodash 4.17.15 취약점
    expect(out.packages[1]).toEqual({ name: "zod", version: "4.6.7", relation: "indirect", scope: "prod", vulns: [], details: [] });
  });

  it("재현(SleepCoach minimatch): 직접·간접, 개발용, 끌어온 직접 의존성 (OSV에는 보내지 않음)", async () => {
    const reg = (n: string, v: string) => `https://registry.npmjs.org/${n}/-/${n}-${v}.tgz`;
    const l = file(
      "package-lock.json",
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": { name: "app", dependencies: { lodash: "^4" }, devDependencies: { eslint: "^10" } },
          "node_modules/lodash": { version: "4.17.15", resolved: reg("lodash", "4.17.15") },
          "node_modules/eslint": { version: "10.0.0", resolved: reg("eslint", "10.0.0"), dev: true, dependencies: { "@eslint/config": "1" } },
          "node_modules/@eslint/config": { version: "1.0.0", resolved: reg("config", "1.0.0"), dev: true, dependencies: { minimatch: "10" } },
          "node_modules/minimatch": { version: "10.2.6", resolved: reg("minimatch", "10.2.6"), dev: true },
        },
      }),
    );
    expect(lockPackages([l])).toEqual([
      { name: "lodash", version: "4.17.15", relation: "direct", scope: "prod" },
      { name: "eslint", version: "10.0.0", relation: "direct", scope: "dev" },
      { name: "@eslint/config", version: "1.0.0", relation: "indirect", scope: "dev", via: "eslint" },
      { name: "minimatch", version: "10.2.6", relation: "indirect", scope: "dev", via: "eslint" },
    ]);
    let body = "";
    await queryOsv(lockPackages([l])!, async (_u, init) => {
      body = init.body ?? "";
      return { ok: true, status: 200, json: async () => ({ results: [{}, {}, {}, {}] }) };
    });
    expect(body).not.toMatch(/relation|scope|via|eslint"\s*}/);
    expect(Object.keys(JSON.parse(body).queries[0])).toEqual(["package", "version"]);
  });

  it("OSV 오류 응답이면 예외 (CLI가 경고로 바꾸고 N/A)", async () => {
    const fail: Fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await expect(queryOsv([{ name: "a", version: "1" }], fail)).rejects.toThrow("OSV 응답 503");
  });
});
