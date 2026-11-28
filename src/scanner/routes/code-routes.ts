import type { PageRoute, SourceFile } from "../../types.js";
import { attr, findTags, isCodeFile, lex } from "../source.js";
import { isAllTextExcluded } from "../text.js";

// react-router 해석기 (facts.md 2장): <Route path> JSX와 createBrowserRouter([...])의 path.
// 페이지 파일은 element의 컴포넌트를 import 경로로 찾아 본문을 채운다.
// ponytail: 중첩 라우트는 상대 경로를 "/" 아래로만 붙인다 (부모 경로 합치기 없음). 오탐이 보이면 파서로.

const RR_IMPORT = /from\s+["']react-router(?:-dom)?["']/;
const EXTS = [".jsx", ".tsx", ".js", ".ts", "/index.jsx", "/index.tsx", "/index.js", "/index.ts"];

const normPath = (p: string) => (p === "*" ? undefined : p.startsWith("/") ? p : `/${p}`);

function resolveImport(from: string, spec: string, paths: Set<string>): string | undefined {
  if (!spec.startsWith(".")) return undefined;
  const parts = from.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  const base = parts.join("/");
  return [base, ...EXTS.map((e) => base + e)].find((p) => paths.has(p));
}

// 컴포넌트 이름 → 파일 (import X from "./pages/X")
function importsOf(f: SourceFile, paths: Set<string>): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of (f.content ?? "").matchAll(/import\s+(?:(\w+)|\{([^}]*)\})\s+from\s+["']([^"']+)["']/g)) {
    const file = resolveImport(f.path, m[3]!, paths);
    if (!file) continue;
    if (m[1]) map.set(m[1], file);
    for (const n of (m[2] ?? "").split(",").map((x) => x.trim().split(/\s+as\s+/).pop()!).filter(Boolean)) map.set(n, file);
  }
  return map;
}

// 해시 라우팅 (react-router 없이 location.hash로 화면을 바꾸는 앱): 코드·HTML의 "#/..." 문자열
// (href="#/about", data-route="#/rates", location.hash === "#/rates", case "#/rates" 등). 버튼으로만 바뀌는 화면도 찾는다.
// "#/"·"#!/" 하나만은 첫 화면(/)과 같으므로 뺀다. 결과는 "/#/rates" 형식, 처음 나온 순서
const HASH_ROUTE = /["'`](#!?\/[\w\-./]+)["'`]/g;
export function hashRoutes(files: SourceFile[]): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (f.content === undefined || !(isCodeFile(f.path) || /\.html?$/.test(f.path)) || isAllTextExcluded(f.path)) continue;
    const src = isCodeFile(f.path) ? lex(f.content).code : f.content.replace(/<!--[\s\S]*?-->/g, "");
    for (const m of src.matchAll(HASH_ROUTE)) if (!out.includes(`/${m[1]}`)) out.push(`/${m[1]}`);
  }
  return out;
}

export function codeRoutes(files: SourceFile[]): PageRoute[] {
  const paths = new Set(files.map((f) => f.path));
  const out: PageRoute[] = [];
  for (const f of files) {
    if (f.content === undefined || !isCodeFile(f.path) || !RR_IMPORT.test(f.content)) continue;
    const { code } = lex(f.content);
    const imports = importsOf(f, paths);
    const add = (path: string | undefined, component: string | undefined) => {
      const p = path && normPath(path);
      if (!p) return;
      const file = component ? imports.get(component) : undefined;
      out.push({ path: p, source: "code-route", file: file ?? f.path });
    };
    // <Route path="/privacy" element={<Privacy />} />
    for (const t of findTags(code, ["Route"])) add(attr(t.attrs, "path"), attr(t.attrs, "element")?.match(/<(\w+)/)?.[1]);
    // { path: "/privacy", element: <Privacy /> } (createBrowserRouter 등 객체 배열)
    for (const m of code.matchAll(/\bpath\s*:\s*["'`]([^"'`]+)["'`]\s*,?\s*(?:element\s*:\s*<(\w+)|Component\s*:\s*(\w+))?/g)) add(m[1], m[2] ?? m[3]);
  }
  // 같은 주소는 한 번만
  return out.filter((r, i) => out.findIndex((x) => x.path === r.path) === i);
}
