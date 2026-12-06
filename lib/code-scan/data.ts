// B-3 DB 코드 검사 (2): SQL 문자열 직접 조합(CODE-SQLI-001), 고유식별정보·카드번호 컬럼 평문 저장(CODE-PII-001)
// 문서에 없는 신규 기능이라 feature-tree.txt B-3 설명을 기준으로 만들었다.
import type { Issue } from '../types.ts';
import type { CodeContext, SourceFile } from './reader.ts';
import { makeIssue } from '../catalog.ts';
import { functionDefs, importMap } from './syntax.ts';
import { pySqlEvidence } from './python.ts';

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;
const isDoc = (p: string) => /\.(md|mdx|txt|rst)$/i.test(p) || /(^|\/)(docs?|__tests__|tests?|spec|fixtures?|__mocks__|mocks?|examples?)\//i.test(p) || /\.(test|spec)\.\w+$/.test(p);
const isScript = (p: string) => /\.(tsx?|jsx?|mjs|cjs|vue|svelte)$/i.test(p) && !isDoc(p);

// ── SQL 문자열 직접 조합 ──
// 위험한 것은 "요청에서 온 값"이 SQL 글자에 그대로 붙는 경우다. 그래서 같은 파일에서 요청(req.body·params·query, 폼, JSON)에서
// 바로 꺼낸 변수만 "오염된 값"으로 보고, 그 값이 SQL 글자에 붙을 때만 잡는다. (Number()로 바꾸거나 검증기를 거친 값은 따라가지 않음)
const REQUEST_SOURCE = String.raw`(?:await\s+)?(?:(?:req|request|ctx)\.(?:body|query|params)|(?:req|request)\.json\(\)|params|searchParams|formData|body|query)`;
function taintedNames(text: string): Set<string> {
  const names = new Set<string>();
  // const { id, name: n = 1 } = req.query
  for (const m of text.matchAll(new RegExp(String.raw`(?:const|let|var)\s*\{([^}]+)\}\s*=\s*${REQUEST_SOURCE}\s*[;\n)]`, 'g'))) {
    for (const part of m[1].split(',')) {
      const n = part.split('=')[0].split(':').pop()!.trim();
      if (/^\w+$/.test(n)) names.add(n);
    }
  }
  // const id = req.params.id / searchParams.get('q') / formData.get('x') / body.email
  for (const m of text.matchAll(new RegExp(String.raw`(?:const|let|var)\s+(\w+)\s*=\s*(?:\(?\s*)?(?:await\s+)?(?:(?:req|request|ctx)\.(?:body|query|params)|searchParams\.get|formData\.get|params|body|query)\b(?!\s*\))`, 'g'))) {
    names.add(m[1]);
  }
  return names;
}
const DIRECT_REQUEST = /\b(?:req|request|ctx)\.(?:body|query|params)\b|\bsearchParams\.get\(|\bformData\.get\(/;
const SQL_WORD = /\b(select\s.+\sfrom|insert\s+into|update\s.+\sset|delete\s+from|where\s)/is;
// 쿼리를 실행하는 호출. 태그 템플릿(sql`...`, $queryRaw`...`)은 값이 자동으로 분리되어 안전하므로 "(" 바로 뒤만 본다.
const QUERY_CALL = /(?:\.(?:query|execute|raw|exec|run|all|get|prepare|\$queryRawUnsafe|\$executeRawUnsafe|unsafe))\s*\(\s*/g;

function unsafeParts(arg: string): string[] {
  // `select ... ${expr} ...`
  if (arg.startsWith('`')) {
    const end = arg.indexOf('`', 1);
    const tpl = end > 0 ? arg.slice(1, end) : arg.slice(1);
    return SQL_WORD.test(tpl) ? [...tpl.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1]) : [];
  }
  // "select ... " + expr + "..."
  const q = arg[0];
  if (q === '"' || q === "'") {
    const end = arg.indexOf(q, 1);
    if (end < 0) return [];
    const head = arg.slice(1, end);
    const rest = arg.slice(end + 1).trimStart();
    if (!SQL_WORD.test(head) || !rest.startsWith('+')) return [];
    return [rest.slice(1).split(/[,)]/)[0]];
  }
  return [];
}

// 괄호가 짝 맞는 호출 인자 목록 (최상위 쉼표 기준)
function callArgs(text: string, open: number): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (let i = open; i < Math.min(text.length, open + 500); i++) {
    const c = text[i];
    if (c === '(' || c === '[' || c === '{') { if (depth++ === 0) continue; }
    else if (c === ')' || c === ']' || c === '}') { if (--depth === 0) { out.push(cur.trim()); return out; } }
    else if (c === ',' && depth === 1) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  return out;
}

export async function sqlConcat(ctx: CodeContext): Promise<Issue[]> {
  const evidence: string[] = [];
  const scripts = ctx.files.filter((f) => isScript(f.path));
  const paths = new Set(ctx.files.map((f) => f.path));
  // 1단계: 같은 파일 안에서 요청 값이 SQL에 붙는 곳. 동시에 "자기 인자를 SQL에 붙이는 함수"(sink)를 모은다
  const sinks = new Map<string, { file: string; line: number; params: number[] }[]>();
  for (const f of scripts) {
    const tainted = taintedNames(f.text);
    const calls = [...f.text.matchAll(QUERY_CALL)].map((m) => ({ at: m.index ?? 0, parts: unsafeParts(f.text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 600)) }));
    for (const c of calls) {
      for (const expr of c.parts) {
        const ids = expr.match(/[A-Za-z_$][\w$]*/g) ?? [];
        const bad = DIRECT_REQUEST.test(expr) ? expr.trim() : ids.find((n) => tainted.has(n));
        if (bad) evidence.push(`${f.path}:${lineOf(f.text, c.at)}  →  요청에서 온 값(${bad.slice(0, 40)})이 SQL 글자에 그대로 붙음`);
      }
    }
    for (const d of functionDefs(f.text)) {
      const lo = d.bodyStart, hi = d.bodyStart + d.body.length;
      const hit = new Set<number>();
      for (const c of calls) if (c.at >= lo && c.at < hi) for (const expr of c.parts) for (const id of expr.match(/[A-Za-z_$][\w$]*/g) ?? []) { const i = d.params.indexOf(id); if (i >= 0) hit.add(i); }
      if (hit.size) (sinks.get(d.name) ?? sinks.set(d.name, []).get(d.name)!).push({ file: f.path, line: lineOf(f.text, d.index), params: [...hit] });
    }
  }
  // 2단계: 그 함수를 부르는 곳에서 요청 값을 그 자리에 넘기는지 (호출 지점 추적)
  for (const f of scripts) {
    const tainted = taintedNames(f.text);
    const imports = importMap(f, paths);
    for (const [name, defs] of sinks) {
      const local = defs.filter((d) => d.file === f.path);
      const viaImport = imports.get(name) ? defs.filter((d) => d.file === imports.get(name)!.file) : [];
      const use = local.length ? local : viaImport;
      if (!use.length) continue;
      for (const m of f.text.matchAll(new RegExp(String.raw`(?<![\w$.])${name}\s*\(`, 'g'))) {
        const before = f.text.slice(Math.max(0, (m.index ?? 0) - 10), m.index ?? 0);
        if (/function\s*\*?\s*$/.test(before)) continue; // 정의 자리
        const args = callArgs(f.text, (m.index ?? 0) + m[0].length - 1);
        for (const d of use) for (const p of d.params) {
          const a = args[p] ?? '';
          const bad = DIRECT_REQUEST.test(a) ? a : (a.match(/[A-Za-z_$][\w$]*/g) ?? []).find((n) => tainted.has(n));
          if (bad) evidence.push(`${f.path}:${lineOf(f.text, m.index ?? 0)}  →  요청에서 온 값(${bad.slice(0, 40)})이 ${name}()을 거쳐 SQL 글자에 붙음 (${d.file}:${d.line}에서 정의)`);
        }
      }
    }
  }
  evidence.push(...pySqlEvidence(ctx)); // 파이썬(Flask·FastAPI·일반 스크립트)
  if (!evidence.length) return [];
  evidence.push('※ 값을 따로 전달하는 방식(db.query("... WHERE id = $1", [id]))으로 바꾸면 안전합니다');
  return [makeIssue('CODE-SQLI-001', [...new Set(evidence)])];
}

// ── 고유식별정보·카드번호 컬럼 평문 저장 ──
// 주민등록번호·여권번호·운전면허번호·카드번호·계좌번호는 암호화해서 저장해야 한다. (전화번호·이메일은 암호화 의무 대상이 아니라 제외)
const SENSITIVE = /(^|_)(ssn|rrn|jumin|resident_?(reg\w*|no|number)|passport_?(no|num\w*)?|driver_?licen[sc]e\w*|card_?(no|num\w*)|credit_?card\w*|cc_?num\w*|cvv|cvc|bank_?account\w*|account_?(no|num\w*)|iban)(_|$)|주민|여권번호|운전면허|카드번호|계좌번호/i;
const PROTECTED = /enc|cipher|hash|mask|last_?4|last_?four|token|fingerprint|digest|hmac/i; // 이름에서 이미 보호한 값이라고 밝힌 컬럼
const TEXT_TYPE = /^(text|varchar|character|char|citext|string)\b/i;
// 프로젝트 어딘가에서 암호화를 쓰는 흔적: 어느 컬럼에 쓰는지는 알 수 없어서, 있으면 모두 건너뜀 (놓칠 수 있음)
const ENCRYPTION = /pgp_sym_encrypt|pgcrypto|createCipheriv|aes-\d{3}-|subtle\.encrypt|\bkms\b|encryptField|field[- ]?level[- ]?encrypt|\bvault\b|libsodium|sodium\.crypto_secretbox/i;

export async function plainSensitiveColumns(ctx: CodeContext): Promise<Issue[]> {
  if (ctx.files.some((f) => !isDoc(f.path) && ENCRYPTION.test(f.text))) return [];
  const evidence: string[] = [];
  const add = (f: SourceFile, index: number, where: string, col: string) => {
    if (SENSITIVE.test(col) && !PROTECTED.test(col)) evidence.push(`${f.path}:${lineOf(f.text, index)}  →  ${where}.${col}: 암호화한다는 표시 없이 글자(text) 컬럼으로 저장`);
  };
  for (const f of ctx.files) {
    if (isDoc(f.path)) continue;
    if (/\.sql$/i.test(f.path)) {
      for (const t of f.text.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?(\w+)"?\.)?"?(\w+)"?\s*\(([\s\S]*?)\)\s*;/gi)) {
        if (t[1] && t[1] !== 'public') continue;
        for (const c of t[3].matchAll(/(?:^|,)\s*"?(\w+)"?\s+(\w+)/g)) if (TEXT_TYPE.test(c[2])) add(f, t.index ?? 0, t[2], c[1]);
      }
    } else if (/\.prisma$/i.test(f.path)) {
      for (const t of f.text.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
        for (const c of t[2].matchAll(/^\s*(\w+)\s+(String)\b/gm)) add(f, t.index ?? 0, t[1], c[1]);
      }
    } else if (isScript(f.path) && /\bSchema\s*\(|pgTable\s*\(|sqliteTable\s*\(|mysqlTable\s*\(/.test(f.text)) {
      // mongoose: ssn: String / ssn: { type: String }, drizzle: ssn: text('ssn')
      for (const c of f.text.matchAll(/^\s*['"]?(\w+)['"]?\s*:\s*(?:\{\s*type:\s*)?(?:String\b|(?:text|varchar)\()/gm)) add(f, c.index ?? 0, '스키마', c[1]);
    }
  }
  if (!evidence.length) return [];
  evidence.push('※ 이 프로젝트 안에서는 암호화 코드를 찾지 못함: 다른 곳(DB 기능, 외부 서비스)에서 암호화한다면 오탐일 수 있음');
  return [makeIssue('CODE-PII-001', [...new Set(evidence)], { confidence: '의심' })];
}
