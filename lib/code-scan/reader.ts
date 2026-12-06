// 코드 스캔 입력과 실행 (feature-tree B-1 입력, B 전체의 엔진)
// 사용자 컴퓨터의 프로젝트 폴더를 읽기만 한다. 코드는 컴퓨터 밖으로 나가지 않고, 폴더 안 파일을 바꾸지 않는다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Issue, ScanResult } from '../types.ts';
import { score } from '../score.ts';
import { hardcodedKeys, envFiles, apiRoutes } from './api.ts';
import { authRoutes, writeRateLimit, idorRoutes, hasLoginConcept, hasApiRoutes } from './routes.ts';
import { serviceRoleInClient, rlsMigrations } from './db.ts';
import { codeLaw } from './law.ts';
import { clientAuth } from './clientauth.ts';
import { codeConfig } from './config.ts';
import { sqlConcat, plainSensitiveColumns } from './data.ts';

const run = promisify(execFile);

export interface SourceFile {
  path: string; // 프로젝트 폴더 기준 상대 경로, 구분자는 항상 /
  text: string;
}
export interface CodeContext {
  root: string;
  files: SourceFile[];
  // Git이 추적하는 파일 목록. Git 저장소가 아니거나 git이 없으면 null
  tracked: Set<string> | null;
  // .gitignore로 무시되는 파일인지
  isIgnored: (rel: string) => Promise<boolean>;
}
export type CodeModule = (ctx: CodeContext) => Promise<Issue[]>;

const MODULES: CodeModule[] = [hardcodedKeys, envFiles, apiRoutes, authRoutes, writeRateLimit, idorRoutes, serviceRoleInClient, rlsMigrations, sqlConcat, plainSensitiveColumns, clientAuth, codeConfig, codeLaw];

// 건너뛰는 폴더: 남의 코드(라이브러리)와 빌드 결과물. 목록은 gitleaks의 제외 경로를 참고했다.
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', '.nuxt', '.output', '.svelte-kit', '.vercel', '.turbo', '.cache',
  'dist', 'build', 'out', 'coverage', 'vendor', 'bower_components', '__pycache__', '.venv', 'venv',
]);
// 건너뛰는 파일: 잠금 파일, 이미지·글꼴·압축 등 글이 아닌 파일, 압축된(min) 라이브러리
const SKIP_FILES =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.lock)$|\.(png|jpe?g|gif|svg|ico|webp|avif|bmp|tiff?|woff2?|ttf|otf|eot|mp[34]|mov|webm|pdf|zip|gz|tgz|rar|7z|exe|dll|so|dylib|bin|wasm|map|db|sqlite)$|\.min\.(js|css)$/i;
const MAX_FILE_SIZE = 1024 * 1024; // 1MB보다 큰 파일은 생성된 파일일 가능성이 높아 건너뜀
const MAX_FILES = 5000;

// 입력 경로 확인. 문제가 있으면 사용자에게 보여 줄 문장으로 오류를 던진다.
export async function normalizeFolder(input: unknown): Promise<string> {
  if (typeof input !== 'string' || !input.trim()) throw new Error('검사할 프로젝트 폴더 경로를 입력해 주세요.');
  const raw = input.trim().replace(/^["']|["']$/g, ''); // 탐색기에서 복사한 "경로" 따옴표 제거
  if (raw.length > 500) throw new Error('경로는 500자 이하로 입력해 주세요.');
  if (!path.isAbsolute(raw)) throw new Error('전체 경로를 입력해 주세요. 예) C:\\Users\\나\\projects\\my-app');
  const dir = path.resolve(raw);
  const stat = await fs.stat(dir).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`폴더를 찾을 수 없습니다: ${dir}`);
  return dir;
}

// 폴더를 돌며 글 파일만 읽는다. 건너뛸 폴더는 아예 들어가지 않는다 (node_modules를 다 도는 것 방지).
export async function readProject(root: string): Promise<{ files: SourceFile[]; truncated: boolean }> {
  const files: SourceFile[] = [];
  const queue = [''];
  while (queue.length) {
    const rel = queue.shift()!;
    const entries = await fs.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) continue; // 폴더 밖으로 나가는 링크 방지
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) queue.push(child);
        continue;
      }
      if (!e.isFile() || SKIP_FILES.test(child)) continue;
      if (files.length >= MAX_FILES) return { files, truncated: true };
      const full = path.join(root, child);
      const stat = await fs.stat(full);
      if (stat.size > MAX_FILE_SIZE) continue;
      const buf = await fs.readFile(full);
      if (buf.subarray(0, 8000).includes(0)) continue; // 글이 아닌 파일
      files.push({ path: child, text: buf.toString('utf8') });
    }
  }
  return { files, truncated: false };
}

async function gitTracked(root: string): Promise<Set<string> | null> {
  try {
    const { stdout } = await run('git', ['-C', root, 'ls-files', '-z'], { timeout: 10000, maxBuffer: 64 * 1024 * 1024 });
    return new Set(stdout.split('\0').filter(Boolean));
  } catch {
    return null; // Git 저장소가 아니거나 git이 설치되어 있지 않음
  }
}

// .gitignore 한 줄을 정규식으로 (*만 지원)
// ponytail: 맨 위 .gitignore의 단순 패턴만 봄. Git 저장소면 아래에서 git check-ignore를 쓰므로 정확함
const globToRe = (p: string) => new RegExp(`^${p.replace(/^\//, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);

export async function buildCodeContext(root: string): Promise<CodeContext & { truncated: boolean }> {
  const [{ files, truncated }, tracked] = await Promise.all([readProject(root), gitTracked(root)]);
  const gitignore = files.find((f) => f.path === '.gitignore')?.text ?? '';
  const patterns = gitignore.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('!'));
  const isIgnored = async (rel: string) => {
    if (tracked) {
      try {
        await run('git', ['-C', root, 'check-ignore', '-q', rel], { timeout: 10000 });
        return true; // 종료 코드 0 = 무시됨
      } catch {
        return false;
      }
    }
    const base = rel.split('/').pop()!;
    return patterns.some((p) => globToRe(p).test(p.includes('/') ? rel : base));
  };
  return { root, files, tracked, isIgnored, truncated };
}

// 코드 스캔 한 번: 폴더를 읽고 → 모든 모듈을 동시에 돌리고 → 점수를 매긴다 (저장은 하지 않음)
export async function runCodeScan(root: string): Promise<ScanResult> {
  const ctx = await buildCodeContext(root);
  const settled = await Promise.allSettled(MODULES.map((m) => m(ctx)));
  const issues: Issue[] = [];
  const errors: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') issues.push(...s.value);
    else errors.push(`검사 모듈 ${MODULES[i].name || i} 실패: ${String(s.reason)}`);
  });
  if (ctx.truncated) errors.push(`파일이 ${MAX_FILES}개를 넘어서 앞 ${MAX_FILES}개만 검사했습니다.`);

  // 코드 규칙은 JS·TS 계열 중심이라, 다른 언어 파일이 있으면 "못 본 부분"을 알려 준다 (조용히 깨끗하다고 하지 않기 위해)
  const notices: string[] = [];
  const other = new Map<string, number>();
  for (const f of ctx.files) { const m = f.path.match(/\.(rb|php|go|java|kt|cs|rs)$/i); if (m) other.set(m[1].toLowerCase(), (other.get(m[1].toLowerCase()) ?? 0) + 1); }
  if (hasApiRoutes(ctx) && !hasLoginConcept(ctx)) notices.push('로그인 기능이 보이지 않아 로그인 없이 쓰는 서비스로 봤습니다. 그래서 "로그인 확인 없음"은 관리자·회원·결제처럼 민감한 이름의 주소만 검사했습니다. 일부러 로그인 없이 만든 것이라면 정상입니다.');
  const py = ctx.files.filter((f) => /\.py$/i.test(f.path)).length;
  if (py) notices.push(`.py ${py}개: 파이썬은 Flask·FastAPI 형태의 주소(@app.route, @router.get 등)의 로그인 확인·요청 횟수 제한, SQL 문자열 조합, 비밀번호 평문 저장·비교만 읽었습니다. Django의 urls.py/views 구조와 그 밖의 규칙은 적용하지 못했습니다.`);
  if (other.size) notices.push(`${[...other].map(([e, n]) => `.${e} ${n}개`).join(', ')}: JavaScript·TypeScript가 아닌 코드는 키·.env·처리방침·화면 입력칸만 검사했고, 로그인·SQL·비밀번호 규칙은 적용하지 못했습니다. 이 부분의 "문제 없음"은 "검사 안 함"일 수 있습니다.`);

  return {
    scanId: crypto.randomUUID(),
    kind: 'code',
    target: root,
    scannedAt: new Date().toISOString(),
    ...score(issues),
    issues,
    errors,
    ...(notices.length ? { notices } : {}),
  };
}
