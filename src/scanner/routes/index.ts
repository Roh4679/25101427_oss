import type { Config } from "../../config.js";
import type { Detector, PageRoute, SourceFile } from "../../types.js";
import { appFiles, findApps } from "../apps.js";
import { extractTexts } from "../text.js";
import { visibleText } from "../source.js";
import { codeRoutes, hashRoutes } from "./code-routes.js";
import { fileRoutes } from "./file-routes.js";
import { readFooters } from "./footer.js";

// 페이지 목록 병합: 설정 파일 > (--live, 6단계) > 정적 라우트 해석 > 푸터 링크 (기획서 6.8)

const KIND_OF: Record<string, PageRoute["kind"]> = { privacyPolicy: "privacy", terms: "terms", refundPolicy: "refund" };
const isExternal = (href: string) => /^https?:\/\//i.test(href);
const samePath = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

export function configRoutes(pages: Config["pages"]): PageRoute[] {
  // visit은 방문 목록일 뿐 판정용 페이지 종류가 아니다
  const kinds = Object.entries(pages ?? {}).filter((e): e is [string, string] => e[0] !== "visit" && typeof e[1] === "string");
  return kinds.map(([key, value]) => ({
    path: value!,
    source: "config" as const,
    kind: KIND_OF[key],
    ...(isExternal(value!) ? { external: value! } : {}),
  }));
}

// 설정 페이지 주소가 --live로 연 주소와 같은지 (상대 경로는 시작 주소 기준)
const sameUrl = (configPath: string, livePath: string) => samePath(configPath.replace(/^https?:\/\/[^/]+/i, ""), livePath);

export function routesDetector(config: Config = {}, live: PageRoute[] = [], liveOrigin?: string): Detector {
  return {
    id: "routes",
    detect(ctx) {
      // 페이지 본문은 보이는 글자만 (데이터 값 role: data는 뺀다, 정밀도 재설계 3단계 T190)
      const visibleTexts = (f: SourceFile) => extractTexts(f).filter((p) => p.role !== "data");
      const pages: PageRoute[] = [];
      // 앱마다 앱 폴더 기준 경로로 해석하고, 파일 위치는 저장소 기준으로 되돌린다 (하위 폴더 앱, T205).
      // 앱이 여러 개면 페이지를 합친다 (같은 주소는 먼저 찾은 것)
      const apps = findApps(ctx.files);
      for (const app of apps) {
        const files = appFiles(ctx.files, app, apps);
        const deps = app.deps;
        const byPath = new Map(files.map((f) => [f.path, f]));
        const repoPath = (p: string) => (app.dir ? `${app.dir}/${p}` : p);

        // 정적 라우트: 페이지 파일의 제목(<h1>·<title>)과 본문 텍스트를 채운다
        const routes = [...fileRoutes(files, deps), ...codeRoutes(files).filter((c) => !fileRoutes(files, deps).some((r) => samePath(r.path, c.path)))];
        // Vite + react-router 없음 = 단일 페이지 앱: "/"(index.html)의 본문에 src/ 화면 텍스트를 더한다
        const spaSingle = deps.includes("vite") && !deps.some((d) => d === "react-router" || d === "react-router-dom");
        const appTexts = spaSingle ? files.filter((f) => f.path.startsWith("src/")).flatMap(visibleTexts) : [];
        for (const r of routes) {
          if (pages.some((p) => samePath(p.path, r.path))) continue;
          const f = byPath.get(r.file!)!;
          const pieces = [...visibleTexts(f), ...(spaSingle && r.path === "/" ? appTexts : [])];
          const h1 = f.content?.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>|<title\b[^>]*>([\s\S]*?)<\/title>/);
          const title = h1 ? visibleText(h1[1] ?? h1[2] ?? "") : undefined;
          pages.push({ ...r, file: repoPath(r.file!), ...(title ? { title } : {}), ...(pieces.length > 0 ? { text: pieces.map((p) => p.text).join("\n") } : {}) });
        }

        // 해시 라우트 화면 (본문은 정적으로 알 수 없어 --live에서 채운다)
        for (const path of hashRoutes(files)) if (!pages.some((p) => p.path === path)) pages.push({ path, source: "code-route" });
      }

      // --live로 연 페이지: 같은 주소의 정적 라우트와 합친다 (우선순위 live > 정적).
      // 2xx로 실제 열린 페이지만 "있음"이다. 404·로그인 리다이렉트 등은 설정 페이지 판정에만 쓴다.
      const opened2xx = (l: PageRoute) => (l.http_status ?? 0) >= 200 && (l.http_status ?? 0) < 300 && !l.login_redirect && !l.same_as_start;
      for (const l of live.filter(opened2xx)) {
        const i = pages.findIndex((p) => samePath(p.path, l.path));
        if (i >= 0) pages[i] = { ...pages[i]!, ...l };
        else pages.push(l);
      }

      // 설정 파일 지정: 같은 주소의 정적 라우트가 있으면 본문을 물려받고 설정이 이긴다.
      // 같은 origin이면 --live 응답(http_status 등)을 붙인다. 다른 origin은 열지 않는다.
      for (const c of configRoutes(config.pages)) {
        const sameOrigin = !c.external || (liveOrigin !== undefined && c.external.startsWith(liveOrigin));
        const opened = sameOrigin ? live.find((l) => sameUrl(c.path, l.path)) : undefined;
        if (opened)
          Object.assign(c, {
            http_status: opened.http_status,
            final_url: opened.final_url,
            login_redirect: opened.login_redirect,
            ...(opened.same_as_start ? { same_as_start: true } : {}),
            ...(opened.text ? { text: opened.text } : {}),
          });
        const i = pages.findIndex((p) => samePath(p.path, c.path));
        if (i >= 0) pages[i] = { ...pages[i]!, ...c };
        else pages.push(c);
      }

      // 푸터 링크: 아는 주소면 링크 텍스트만 붙이고, 모르는 주소·외부 링크는 footer-link로 더한다
      const footer = readFooters(ctx.files);
      for (const l of footer.links) {
        const hit = pages.find((p) => samePath(p.path, l.href));
        if (hit) hit.link_text ??= l.text;
        else pages.push({ path: l.href, source: "footer-link", link_text: l.text, ...(isExternal(l.href) ? { external: l.href } : {}) });
      }

      return [
        { key: "pages", value: pages },
        { key: "footer_links", value: footer.links },
        { key: "footer_text", value: footer.text },
      ];
    },
  };
}
