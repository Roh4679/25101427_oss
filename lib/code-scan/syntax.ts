// 코드 스캔용 가벼운 소스 읽기 도구 (정규식 기반이라 완벽한 파서는 아니다)
// 함수 정의·본문, import 연결, 핸들러(요청을 처리하는 함수) 나누기를 한 곳에 모아 여러 검사가 같이 쓴다.
import type { CodeContext, SourceFile } from './reader.ts';
import { pyHandlersOf } from './python.ts';

export const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;
export const isScript = (p: string) => /\.(tsx?|jsx?|mjs|cjs|vue|svelte)$/i.test(p);

// "{" 위치에서 짝이 맞는 "}"까지의 끝 위치 (문자열 안의 괄호는 무시하지 못하므로 최대 6000자까지만)
export function bodyEnd(text: string, open: number): number {
  let depth = 0;
  const limit = Math.min(text.length, open + 6000);
  for (let i = open; i < limit; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return limit;
}

export interface FnDef { name: string; params: string[]; index: number; body: string; bodyStart: number }
// function 이름(...) { ... } / const 이름 = async (...) => { ... } / const 이름 = function(...) { ... }
const FN_DEF = /(?:\bfunction\s*\*?\s*(\w+)\s*\(([^)]*)\)\s*\{)|(?:\b(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b[^(]*\(([^)]*)\)\s*\{|\(([^)]*)\)\s*(?::[^=>{]+)?=>\s*\{|(\w+)\s*=>\s*\{))/g;
export function functionDefs(text: string): FnDef[] {
  const out: FnDef[] = [];
  for (const m of text.matchAll(FN_DEF)) {
    const name = m[1] ?? m[3];
    const params = (m[2] ?? m[4] ?? m[5] ?? m[6] ?? '').split(',').map((p) => p.trim().replace(/^\.{3}/, '').split(/[:=]/)[0].trim()).filter((p) => /^\w+$/.test(p));
    const open = (m.index ?? 0) + m[0].length - 1;
    out.push({ name, params, index: m.index ?? 0, bodyStart: open, body: text.slice(open, bodyEnd(text, open)) });
  }
  return out;
}

// ── import 연결: 이 파일에서 쓰는 이름이 어느 프로젝트 파일에서 왔는지 ──
export interface Imported { file: string; imported: string } // imported: 'default' | '*' | 원래 이름
export function importMap(f: SourceFile, paths: Set<string>): Map<string, Imported> {
  const map = new Map<string, Imported>();
  const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
  const resolve = (spec: string): string | undefined => {
    if (!spec.startsWith('.')) return undefined;
    const parts = (dir ? `${dir}/${spec}` : spec).split('/');
    const stack: string[] = [];
    for (const p of parts) { if (p === '..') stack.pop(); else if (p !== '.' && p) stack.push(p); }
    const base = stack.join('/').replace(/\.(js|mjs|cjs)$/, '');
    for (const ext of ['', '.ts', '.tsx', '.js', '.mjs', '.cjs', '/index.ts', '/index.js']) if (paths.has(base + ext)) return base + ext;
    return undefined;
  };
  const add = (names: string, spec: string, kind: 'default' | 'named' | '*') => {
    const target = resolve(spec);
    if (!target) return;
    for (const n of names.split(',')) {
      const parts = n.trim().split(/\s+as\s+|:/).map((x) => x.trim());
      const id = parts.pop()!;
      if (/^[\w$]+$/.test(id)) map.set(id, { file: target, imported: kind === 'named' ? (parts[0] || id) : kind });
    }
  };
  for (const m of f.text.matchAll(/\bimport\s+([\w$]+)?\s*,?\s*(?:\{([^}]*)\}|\*\s+as\s+([\w$]+))?\s*from\s*['"]([^'"]+)['"]/g)) {
    if (m[1]) add(m[1], m[4], 'default');
    if (m[2]) add(m[2], m[4], 'named');
    if (m[3]) add(m[3], m[4], '*');
  }
  for (const m of f.text.matchAll(/\b(?:const|let|var)\s+(?:([\w$]+)|\{([^}]*)\})\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g)) add(m[1] ?? m[2], m[3], m[1] ? 'default' : 'named');
  return map;
}

// ── 핸들러: 요청을 처리하는 함수 하나 (Next.js 라우트·서버 액션·SvelteKit·Nuxt 함수, Express 라우트 한 줄) ──
export interface Handler { file: SourceFile; name: string; line: number; text: string; express: boolean; method?: string; path?: string; py?: boolean }

// Next.js(app/pages), 서버 액션('use server'), SvelteKit(+server, +page.server), Nuxt(server/api, server/routes)
export const isRouteFile = (f: SourceFile) =>
  /(^|\/)app\/(.+\/)?route\.(ts|js|mjs)$|(^|\/)pages\/api\/.+\.(ts|js)$|(^|\/)src\/routes\/(.+\/)?\+(server|page\.server)\.(ts|js)$/.test(f.path)
  // Nuxt: server/api, server/routes는 Express 프로젝트도 흔히 쓰는 폴더 이름이라, Nuxt 핸들러 함수를 쓰는 파일만 인정
  || (/(^|\/)server\/(api|routes)\/.+\.(ts|js|mjs)$/.test(f.path) && /defineEventHandler|eventHandler|defineCachedEventHandler/.test(f.text))
  || /^\s*['"]use server['"]/m.test(f.text);

const EXPORT_BLOCK = /^export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*(\w+)?|const\s+(\w+)\s*(?::[^=\n]+)?=)/gm;

// Express: 변수 이름이 app·router가 아니어도 Router()·express()로 만든 변수를 찾는다
export function routerNames(text: string): string[] {
  const names = new Set(['app', 'router']);
  for (const m of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*(?:express\s*\.\s*)?(?:Router\s*\(|express\s*\(\s*\))/g)) names.add(m[1]);
  return [...names];
}
// 라우트 등록 호출: router.get('/경로', ...) 의 앞부분. 문자열을 이어 붙여 만들어 백슬래시가 그대로 정규식에 들어간다.
const routeCall = (text: string, flags = '') =>
  new RegExp('\\b(?:' + routerNames(text).join('|') + ')\\.(get|post|put|patch|delete|all)\\(\\s*[\'"`]([^\'"`]+)[\'"`]', flags);
export const isExpressFile = (f: SourceFile) => isScript(f.path) && /\bexpress\b/.test(f.text) && !isRouteFile(f) && routeCall(f.text).test(f.text);

const cache = new WeakMap<CodeContext, Handler[]>();
export function handlersOf(ctx: CodeContext, skip: (path: string) => boolean): Handler[] {
  const hit = cache.get(ctx);
  if (hit) return hit;
  const out: Handler[] = [];
  for (const f of ctx.files) {
    if (/.py$/i.test(f.path)) { if (!skip(f.path)) out.push(...pyHandlersOf(f)); continue; } // 파이썬(Flask·FastAPI)
    if (!isScript(f.path) || skip(f.path)) continue;
    if (isRouteFile(f)) {
      const starts = [...f.text.matchAll(EXPORT_BLOCK)].map((m) => ({ index: m.index ?? 0, name: m[1] ?? m[2] ?? 'default' }));
      if (!starts.length) out.push({ file: f, name: 'default', line: 1, text: f.text, express: false });
      starts.forEach((s, i) => {
        const text = f.text.slice(s.index, starts[i + 1]?.index ?? f.text.length);
        out.push({ file: f, name: s.name, line: lineOf(f.text, s.index), text, express: false });
      });
    } else if (isExpressFile(f)) {
      const re = routeCall(f.text, 'g');
      const starts = [...f.text.matchAll(re)].map((m) => ({ index: m.index ?? 0, method: m[1].toUpperCase(), path: m[2] }));
      starts.forEach((s, i) => {
        const text = f.text.slice(s.index, starts[i + 1]?.index ?? f.text.length);
        out.push({ file: f, name: `${s.method} ${s.path}`, line: lineOf(f.text, s.index), text, express: true, method: s.method, path: s.path });
      });
    }
  }
  cache.set(ctx, out);
  return out;
}
