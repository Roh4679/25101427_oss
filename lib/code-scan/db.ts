// B-3 코드 스캔 DB 검사: 클라이언트 코드의 Supabase 관리자 키, 마이그레이션에서 RLS를 안 켠 테이블
// 문서에 없는 신규 기능이라 feature-tree.txt B-3 설명을 기준으로 만들었다.
import type { Issue } from '../types.ts';
import type { CodeContext, SourceFile } from './reader.ts';
import { makeIssue } from '../catalog.ts';

// ── service_role 키를 브라우저 코드에서 사용 ──
const SERVICE_ROLE = /service_role|SERVICE_ROLE|sb_secret_/;
// 브라우저에서 도는 코드: Next.js의 'use client' 파일, Vite 프로젝트의 src/ (서버 폴더 제외)
function isClientFile(f: SourceFile, vite: boolean): boolean {
  if (/^\s*['"]use client['"]/m.test(f.text)) return true;
  return vite && /^src\/.+\.(tsx?|jsx?|vue|svelte)$/.test(f.path) && !/(^|\/)(server|api)\//.test(f.path);
}

export async function serviceRoleInClient(ctx: CodeContext): Promise<Issue[]> {
  const vite = ctx.files.some((f) => /^vite\.config\.\w+$/.test(f.path));
  const evidence: string[] = [];
  for (const f of ctx.files) {
    if (!isClientFile(f, vite)) continue;
    const m = f.text.match(SERVICE_ROLE);
    if (m) evidence.push(`${f.path}:${f.text.slice(0, m.index).split('\n').length}  →  브라우저 코드에서 "${m[0]}" 사용`);
  }
  return evidence.length ? [makeIssue('CODE-SUPA-001', evidence)] : [];
}

// ── 마이그레이션에서 RLS를 켜지 않은 테이블 ──
// Supabase는 브라우저가 DB에 바로 질의하므로, RLS가 꺼진 public 테이블은 anon 키만으로 누구나 읽고 쓸 수 있다.
const CREATE = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?(\w+)"?\.)?"?(\w+)"?/gi;
const ENABLE = /alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?(?:"?(\w+)"?\.)?"?(\w+)"?\s+enable\s+row\s+level\s+security/gi;

export async function rlsMigrations(ctx: CodeContext): Promise<Issue[]> {
  const usesSupabase = ctx.files.some((f) => f.path.startsWith('supabase/') || (f.path.endsWith('package.json') && f.text.includes('@supabase/')));
  if (!usesSupabase) return [];
  const sql = ctx.files.filter((f) => f.path.endsWith('.sql'));
  const enabled = new Set<string>();
  for (const f of sql) for (const m of f.text.matchAll(ENABLE)) enabled.add(m[2].toLowerCase());

  const evidence: string[] = [];
  for (const f of sql) {
    for (const m of f.text.matchAll(CREATE)) {
      const schema = (m[1] ?? 'public').toLowerCase();
      const table = m[2].toLowerCase();
      if (schema !== 'public' || enabled.has(table)) continue; // auth·storage 같은 Supabase 내부 스키마는 제외
      evidence.push(`${f.path}:${f.text.slice(0, m.index).split('\n').length}  →  ${table} 테이블: RLS를 켜는 줄(enable row level security)이 없음`);
    }
  }
  return evidence.length ? [makeIssue('CODE-RLS-001', evidence)] : [];
}
