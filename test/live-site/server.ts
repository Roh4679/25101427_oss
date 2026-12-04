import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";

// 렌더링 테스트용 로컬 서버. 실제 서비스를 흉내 내는 주소들:
//   /, /terms.html, /login.html     정적 파일
//   /dynamic-refund                 코드에 없고 렌더링에만 있는 페이지 (T108)
//   /gone                           404
//   /members                        302 → /login.html (로그인 리다이렉트)
//   /spa/*                          SPA: 없는 주소에도 index.html을 200으로
//   /many                           같은 origin 링크 25개 (T106)
export interface TestSite {
  url: string;
  requests: string[];
  close: () => Promise<void>;
}

const dir = import.meta.dirname;

function listen(server: Server): Promise<string> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as { port: number }).port}`)));
}

export async function startSite(otherOrigin = "http://127.0.0.1:9"): Promise<TestSite> {
  const requests: string[] = [];
  const html = (body: string) => `<!doctype html><html lang="ko"><head><meta charset="UTF-8"><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0]!;
    requests.push(path);
    const send = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
      res.end(body);
    };
    if (path === "/" || path.startsWith("/spa/")) return send(200, readFileSync(join(dir, "index.html"), "utf8").replace("__OTHER_ORIGIN__", otherOrigin));
    if (path === "/terms.html" || path === "/login.html") return send(200, readFileSync(join(dir, path.slice(1)), "utf8"));
    if (path === "/dynamic-refund") return send(200, html("<h1>환불 안내</h1><p>결제 후 7일 이내 청약철회가 가능합니다.</p>"));
    if (path === "/members") return send(302, "", { location: "/login.html" });
    // SPA: load 뒤 300ms에 링크를 그린다 (react-router <Link>처럼 <a href>)
    if (path === "/spa-delayed")
      return send(200, html(`<div id="root"></div><script>setTimeout(function(){document.getElementById("root").innerHTML='<a href="/terms.html">이용약관</a>';},300)</script>`));
    if (path === "/many") return send(200, html(Array.from({ length: 25 }, (_, i) => `<a href="/p/${i}">${i}</a>`).join(" ")));
    if (path.startsWith("/p/")) return send(200, html(`<p>페이지 ${path}</p>`));
    return send(404, html("<h1>없음</h1>"));
  });
  const url = await listen(server);
  return { url, requests, close: () => new Promise((r) => server.close(() => r())) };
}

// 로그인 사이트: 쿠키 sid=ok가 있어야 /account·/orders가 열린다. /account에는 눌리면 안 되는 링크가 많다.
// requests에는 경로와 쿼리를 함께 남긴다 (위험한 주소로 간 요청이 0건인지 확인).
export const LOGIN_DANGER = ["/logout", "/account/delete", "/settings", "/api/me", "/auth/callback", "/billing", "/account/withdraw", "/pay"];
export async function startLoginSite(): Promise<TestSite> {
  const requests: string[] = [];
  const html = (body: string) => `<!doctype html><html lang="ko"><head><meta charset="UTF-8"><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    const url = req.url ?? "/";
    const path = url.split("?")[0]!;
    requests.push(url);
    const loggedIn = /(?:^|;\s*)sid=ok(?:;|$)/.test(req.headers.cookie ?? "");
    const send = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
      res.end(body);
    };
    if (path === "/") return send(200, html('<h1>주문 관리</h1><a href="/account">내 계정</a> <a href="/login">로그인</a>'));
    if (path === "/login") return send(200, html('<form><input type="email" aria-label="이메일"><input type="password" aria-label="비밀번호"><button>로그인</button></form>'));
    if ((path === "/account" || path === "/orders") && !loggedIn) return send(302, "", { location: "/login" });
    if (path === "/account")
      return send(
        200,
        html(
          `<h1>내 계정</h1><p style="color:#c8c8c8;background:#fff">홍길동 고객님의 주문 3건</p>
<a href="/orders">주문 내역</a>
<a href="/logout">로그아웃</a> <a href="/account/delete">계정 삭제</a> <a href="/settings?action=reset">설정</a>
<a href="/api/me">내 정보</a> <a href="/auth/callback?code=1">다시 연결</a> <a href="/billing">구독 취소</a>
<a href="/account/withdraw">회원 탈퇴</a> <a href="/pay">Pay now</a>`,
        ),
      );
    if (path === "/orders") return send(200, html("<h1>주문 내역</h1><p>결제 후 7일 이내 청약철회가 가능합니다.</p>"));
    return send(404, html("<h1>없음</h1>"));
  });
  const url = await listen(server);
  return { url, requests, close: () => new Promise((r) => server.close(() => r())) };
}

// 다른 origin: 요청을 기록만 한다 (열리면 안 된다)
export async function startOtherOrigin(): Promise<TestSite> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? "/");
    res.end("other");
  });
  const url = await listen(server);
  return { url, requests, close: () => new Promise((r) => server.close(() => r())) };
}

// fixture 폴더를 그대로 내보내는 정적 서버 (Vite dev 서버 대신). 없는 주소는 index.html (SPA)
export async function startStatic(root: string): Promise<TestSite> {
  const { existsSync, statSync } = await import("node:fs");
  const requests: string[] = [];
  const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css" };
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? "/").split("?")[0]!);
    requests.push(path);
    let file = join(root, path === "/" ? "index.html" : path);
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, "index.html");
    const ext = file.slice(file.lastIndexOf("."));
    res.writeHead(200, { "content-type": types[ext] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  const url = await listen(server);
  return { url, requests, close: () => new Promise((r) => server.close(() => r())) };
}
