// A-4 DB 검사: 민감 파일 노출, DB 관리 도구 노출
// 경로: scanner-analysis.md 3-5절 (7)·(9). 내용 시그니처 일부는 nuclei-templates(MIT)를 참고했다 (THIRD_PARTY_NOTICES.txt).
// 판정: 404 기준선과 다르고(probe().exists) + 경로별 내용 시그니처가 맞아야 발견. 200만 보고 판정하지 않는다.
import type { Issue } from '../types.ts';
import type { UrlContext, Probe } from './engine.ts';
import { makeIssue } from '../catalog.ts';
import { looksLikeRealSecret, isHtmlPage } from '../filters.ts';

const isHtml = (p: Probe) => isHtmlPage(p.headers.get('content-type'), p.body);

// ── 민감 파일 ──
const ENV_FILES = ['/.env', '/.env.local', '/.env.production', '/.env.development', '/.env.bak', '/api/.env'];
const ENV_TEMPLATES = ['/.env.example']; // 원래 공개용 견본. 진짜 비밀 값이 들어 있을 때만 문제
const GIT_FILES = ['/.git/config', '/.git/HEAD'];
const SQL_FILES = ['/backup.sql', '/dump.sql', '/db.sql', '/database.sql'];

// KEY=값 줄 (값이 빈 줄은 뺌)
const envPairs = (body: string) =>
  [...body.matchAll(/^([A-Z][A-Z0-9_]*)=[ \t]*["']?([^\r\n"']*)/gm)].map(([, k, v]) => ({ k, v: v.trim() })).filter((p) => p.v);

// 증거에는 값 대신 키 이름만 남긴다 (결과 파일에 비밀 값이 복사되지 않게)
const keyNames = (pairs: { k: string }[]) => pairs.map((p) => p.k).slice(0, 5).join(', ') + (pairs.length > 5 ? ' …' : '');

const gitSignature = (p: Probe) =>
  p.url.endsWith('/config') ? /^\s*\[core\]/m.test(p.body) : /^ref: refs\//.test(p.body);

// .git/config의 저장소 주소에 아이디:비밀번호가 박혀 있으면 (비밀번호는 가림)
const gitCredential = (body: string) => body.match(/url\s*=\s*https?:\/\/([^:@\s/]+):[^@\s]+@(\S+)/);

const SQL_SIGNATURE = /(?:DROP|CREATE|(?:UN)?LOCK) TABLE|INSERT INTO/;

export async function sensitiveFiles(ctx: UrlContext): Promise<Issue[]> {
  const files = await ctx.probeAll([...ENV_FILES, ...ENV_TEMPLATES, ...GIT_FILES, '/.DS_Store', '/package.json', '/error.log']);
  // 백업 파일은 앞부분만 받는다 (Range를 무시하는 서버도 엔진이 64KB까지만 읽음)
  const sql = await ctx.probeAll(SQL_FILES, { headers: { Range: 'bytes=0-3000' } });
  const found = files.filter((p) => p.exists && !isHtml(p));
  const at = (path: string) => found.filter((p) => new URL(p.url).pathname === path);
  const issues: Issue[] = [];

  const env: string[] = [];
  for (const p of found) {
    const path = new URL(p.url).pathname;
    const pairs = envPairs(p.body);
    if (ENV_FILES.includes(path) && pairs.length >= 2) env.push(`${p.url}  →  설정 값 ${pairs.length}개 노출 (${keyNames(pairs)})`);
    if (ENV_TEMPLATES.includes(path)) {
      const real = pairs.filter((x) => looksLikeRealSecret(x.v));
      if (real.length) env.push(`${p.url}  →  견본 파일에 실제 값으로 보이는 항목 (${keyNames(real)})`);
    }
  }
  if (env.length) issues.push(makeIssue('EXP-ENV-001', env));

  const git = found.filter((p) => GIT_FILES.includes(new URL(p.url).pathname) && gitSignature(p));
  if (git.length) {
    const evidence = git.map((p) => `${p.url}  →  "${p.body.trim().split('\n')[0].slice(0, 40)}"`);
    const cred = git.map((p) => gitCredential(p.body)).find((m) => m);
    if (cred) evidence.push(`저장소 주소에 로그인 정보 포함: https://${cred[1]}:****@${cred[2]}`);
    issues.push(makeIssue('EXP-GIT-001', evidence));
  }

  // 206 = Range 요청에 앞부분만 준 응답 (파일이 있다는 뜻)
  const dumps = sql.filter((p) => (p.exists || p.status === 206) && !isHtml(p) && SQL_SIGNATURE.test(p.body));
  if (dumps.length) {
    issues.push(makeIssue('EXP-SQL-001', dumps.map((p) => `${p.url}  →  "${p.body.match(SQL_SIGNATURE)![0]} …" (DB 백업 내용)`)));
  }

  // .DS_Store: 파일 첫머리 고유 표식 "\0\0\0\1Bud1"
  const ds = at('/.DS_Store').find((p) => p.body.slice(4, 8) === 'Bud1');
  if (ds) issues.push(makeIssue('EXP-DSSTORE-001', [`${ds.url}  →  macOS 폴더 정보 파일 (폴더 안 파일 이름이 드러남)`]));

  const pkg = at('/package.json').find((p) => /"name"\s*:/.test(p.body) && /"dependencies"\s*:/.test(p.body));
  if (pkg) issues.push(makeIssue('EXP-PKG-001', [`${pkg.url}  →  사용 중인 라이브러리 목록과 버전 노출`]));

  const log = at('/error.log').find((p) => /\b(ERROR|FATAL|Exception|Traceback)\b|Error:/.test(p.body));
  if (log) issues.push(makeIssue('EXP-LOG-001', [`${log.url}  →  "${log.body.trim().split('\n')[0].slice(0, 60)}"`]));

  return issues;
}

// ── DB 관리 도구 ──
// phpMyAdmin·adminer는 범위에서 뺐다 (scanner-analysis.md "서비스 목표와 범위")
const PANEL_PATHS = ['/pgadmin', '/pgadmin4', '/browser/', '/mongo-express', '/redis-commander', '/project/default', '/db', '/database'];
// 도구별 화면 제목 (전부 들어 있어야 함). 본문에 도구 이름이 나오는 소개 글은 잡지 않는다.
const PANELS: [string, string[]][] = [
  ['pgAdmin', ['<title>pgAdmin']],
  ['Mongo Express', ['Mongo Express</title>']],
  ['Redis Commander', ['<title>Redis Commander']],
  ['Supabase Studio', ['<title>Supabase', 'Supabase Studio']],
];

export async function dbAdminTools(ctx: UrlContext): Promise<Issue[]> {
  const evidence: string[] = [];
  for (const p of await ctx.probeAll(PANEL_PATHS)) {
    if (!p.exists) continue;
    const tool = PANELS.find(([, marks]) => marks.every((m) => p.body.includes(m)));
    if (tool) evidence.push(`${p.url}  →  ${tool[0]} 화면이 로그인 없이 열림`);
  }
  return evidence.length ? [makeIssue('DB-PANEL-001', evidence)] : [];
}
