// B-3 브라우저 안에서만 확인하는 로그인 (CODE-AUTH-002): 문서에 없는 신규 규칙이라 feature-tree.txt B-3 설명을 기준으로 만들었다.
// 브라우저에서 도는 코드는 사용자가 마음대로 열어 보고 고칠 수 있다. 그래서 로그인 확인을 거기서만 하면 누구나 통과할 수 있다.
//   확실: 입력한 비밀번호를 저장된 값(users[email])이나 코드에 적힌 글자("admin1234")와 브라우저 코드에서 직접 비교함
//   의심: localStorage의 isAdmin·loggedIn 같은 표시 하나로 화면을 열어 줌 (서버도 따로 확인한다면 괜찮을 수 있음)
// 서버 코드(API 폴더, Express 등)는 대상이 아니다. 서버에서 비교하는 것은 정상이다.
import type { Issue } from '../types.ts';
import type { CodeContext, SourceFile } from './reader.ts';
import { makeIssue } from '../catalog.ts';

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;
const NOT_SRC = /(^|\/)(docs?|__tests__|tests?|spec|fixtures?|__mocks__|mocks?|examples?)\/|\.(test|spec)\.\w+$/i;
const SERVER_PATH = /(^|\/)(api|server|backend|functions)\/|(^|\/)route\.[tj]s$/i;
const SERVER_CODE = /from\s+['"](?:express|fastify|koa|@hono\/node-server)['"]|require\(\s*['"](?:express|fastify|koa)['"]|\bNextResponse\b|\bNextRequest\b|\bnew Hono\b/;
const BROWSER_API = /localStorage|sessionStorage|document\.|window\.|['"]use client['"]|useState\(/;

function isBrowserFile(f: SourceFile): boolean {
  if (/\.(md|mdx|txt|rst)$/i.test(f.path) || NOT_SRC.test(f.path) || SERVER_PATH.test(f.path) || !/\.(html?|vue|svelte|jsx?|tsx?|mjs)$/i.test(f.path)) return false;
  if (SERVER_CODE.test(f.text)) return false;
  return /\.(html?|vue|svelte)$/i.test(f.path) || BROWSER_API.test(f.text);
}

const PW = '(?:password|passwd|pwd|pw)';
// users[email] !== password  /  password === "admin1234"  /  "admin1234" === password  (3글자 이상 글자만: 빈 값 검사·짧은 표시는 제외)
const CRED_COMPARE = new RegExp(
  `\\[[^\\]\\n]+\\]\\s*[!=]==?\\s*(?:\\w+\\.)?${PW}\\b` +
  `|\\b${PW}\\s*[!=]==?\\s*['"][^'"\\n]{3,}['"]` +
  `|['"][^'"\\n]{3,}['"]\\s*[!=]==?\\s*${PW}\\b`,
);
// localStorage.getItem("isAdmin") === "true"  (표시 하나로 열어 주는 방식)
const FLAG_GATE = /(?:local|session)Storage\.getItem\(\s*['"][^'"]*(?:admin|logged_?in|is_?auth|role)[^'"]*['"]\s*\)\s*[!=]==?\s*['"]?(?:true|admin|1)['"]?/i;

export async function clientAuth(ctx: CodeContext): Promise<Issue[]> {
  const sure: string[] = [];
  const maybe: string[] = [];
  for (const f of ctx.files) {
    if (!isBrowserFile(f)) continue;
    const cred = f.text.match(CRED_COMPARE);
    if (cred) sure.push(`${f.path}:${lineOf(f.text, cred.index ?? 0)}  →  브라우저 코드에서 입력한 비밀번호를 직접 비교함: ${cred[0].trim().slice(0, 60)}`);
    const flag = f.text.match(FLAG_GATE);
    if (flag) maybe.push(`${f.path}:${lineOf(f.text, flag.index ?? 0)}  →  브라우저 저장소의 표시(${flag[0].trim().slice(0, 60)}) 하나로 로그인·관리자 여부를 판단함`);
  }
  if (sure.length) return [makeIssue('CODE-AUTH-002', [...sure, ...maybe], { confidence: '확실' })];
  if (maybe.length) return [makeIssue('CODE-AUTH-002', [...maybe, '※ 서버에서도 로그인을 확인한다면 화면 숨김용일 뿐이라 괜찮을 수 있음'], { confidence: '의심' })];
  return [];
}
