// 비교용 사례(url-cases.ts, code-cases.ts)를 화면에서 직접 검사해 볼 수 있게 띄운다.  실행: npm run demo:cases
//   URL 사례 10개: 사례마다 따로 주소를 연다 (localhost:4201 ~ ). 사이트마다 같은 경로(/privacy 등)를 쓰기 때문에 주소(포트)를 나눈다.
//   코드 사례 11개: data/demo-cases/ 아래에 프로젝트 폴더로 만든다 (git init + add까지).
// 외부 서버에는 접속하지 않는다. 사례의 응답 함수가 만든 응답을 그대로 돌려줄 뿐이다.
// 다른 점: 진짜 서버는 http라서 HTTPS·인증서 관련 항목은 비교(npm run compare)와 다르게 나올 수 있다.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { URL_CASES } from './url-cases.ts';
import { CODE_CASES } from './code-cases.ts';

const BASE_PORT = 4201;
const ROOT = path.resolve('data', 'demo-cases');

// ── 코드 사례: 폴더로 만들기 ──
fs.rmSync(ROOT, { recursive: true, force: true });
const folders: string[] = [];
CODE_CASES.forEach((c, n) => {
  const dir = path.join(ROOT, `code-${n + 1}`);
  for (const [rel, text] of Object.entries(c.files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  try {
    execFileSync('git', ['init', '-q', dir], { stdio: 'ignore' });
    execFileSync('git', ['-C', dir, '-c', 'core.autocrlf=false', 'add', '-A'], { stdio: 'ignore' });
  } catch { /* git이 없으면 저장소 없이 둔다 */ }
  folders.push(`${dir}   ← ${c.name}`);
});

// ── URL 사례: 사례마다 서버 하나 ──
const urls: string[] = [];
await Promise.all(URL_CASES.map((c, n) => new Promise<void>((resolve) => {
  const server = http.createServer(async (req, res) => {
    try {
      const init = { method: req.method, headers: req.headers as Record<string, string> };
      const r = (c.routes[new URL(req.url ?? '/', 'http://x').pathname] ?? c.fallback)(init);
      const headers: Record<string, string | string[]> = {};
      r.headers.forEach((v, k) => { if (k !== 'set-cookie') headers[k] = v; });
      const cookies = r.headers.getSetCookie();
      if (cookies.length) headers['set-cookie'] = cookies;
      res.writeHead(r.status, headers);
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end(String(e));
    }
  });
  server.on('error', (e) => { urls[n] = `(포트 ${BASE_PORT + n} 사용 불가: ${(e as Error).message})   ← ${c.name}`; resolve(); });
  server.listen(BASE_PORT + n, () => { urls[n] = `http://localhost:${BASE_PORT + n}   ← ${c.name}`; resolve(); });
})));

console.log('\n[URL 사례] 첫 화면 입력칸에 주소를 넣으세요');
console.log(urls.join('\n'));
console.log('\n[코드 사례] 첫 화면 입력칸에 폴더 경로를 넣으세요');
console.log(folders.join('\n'));
console.log('\n끄려면 Ctrl+C');
