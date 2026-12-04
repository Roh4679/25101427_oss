import { envNameIn, type EnvNames, type SecretDetection } from "../../knowledge/services.js";
import { globToRegExp } from "../../scanner/files.js";
import { isCodeFile, isHtmlFile, lex, lineIndex } from "../../scanner/source.js";
import { extractTexts } from "../../scanner/text.js";
import type { Detector, SourceFile } from "../../types.js";

// 키 노출 (docs/spec/facts.md 6장): env_files, env_files_exposed, secrets_exposed·secrets_suspected·secrets_ignored.
// 비밀값 원문은 Fact에 넣지 않는다. 앞 4자 + **** 만 남긴다 (CLAUDE.md 도구 자체의 보안).
// 찾은 키를 서비스에 보내 유효한지 확인하지 않는다 (비밀값 외부 전송 금지).

export const mask = (value: string) => `${value.slice(0, 4)}****`;

// 값 형식으로 알아보는 비밀값. 공개용 키(Supabase anon, Firebase web apiKey "AIza…")는 넣지 않는다.
// re: 접두사 + 일반 패턴 (본문은 1번 그룹). strict: 서비스 형식 (접두사·길이·허용 글자). plain: 형식만으로 확실 (엔트로피 안 봄)
// 공식 길이를 확인하지 못한 서비스는 최소 길이와 허용 글자만 본다 (docs/sources.md).
// 접두사 앞에 영문자·숫자·-·_가 붙어 있으면 단어 중간이라 키가 아니다 ("ta"+"sk-runner…" 오탐, T165)
const B = "(?<![A-Za-z0-9_-])";
// test: 결제가 일어나지 않는 테스트 키 (Stripe sk_test_) → 확실해도 확인 필요까지만
type Rule = { rule: string; re: RegExp; strict?: RegExp; plain?: true; test?: true };
const VALUE_RULES: Rule[] = [
  { rule: "anthropic-api-key", re: new RegExp(`${B}sk-ant-([A-Za-z0-9_-]{20,})`), strict: /^sk-ant-api\d{2}-[A-Za-z0-9_-]{40,}$/ },
  { rule: "openai-api-key", re: new RegExp(`${B}sk-(?:proj-)?([A-Za-z0-9_-]{20,})`), strict: /^sk-(?:proj-[A-Za-z0-9_-]{40,}|[A-Za-z0-9]{48})$/ },
  { rule: "stripe-secret-key", re: new RegExp(`${B}(?:sk|rk)_live_([A-Za-z0-9]{16,})`), strict: /^(?:sk|rk)_live_[A-Za-z0-9]{24,}$/ },
  { rule: "stripe-test-key", re: new RegExp(`${B}(?:sk|rk)_test_([A-Za-z0-9]{16,})`), strict: /^(?:sk|rk)_test_[A-Za-z0-9]{24,}$/, test: true },
  { rule: "aws-access-key-id", re: new RegExp(`${B}(?:AKIA|ASIA)([A-Z0-9]{16})\\b`), strict: /^(?:AKIA|ASIA)[A-Z2-7]{16}$/ },
  { rule: "github-token", re: new RegExp(`${B}gh[pousr]_([A-Za-z0-9]{30,})\\b`), strict: /^gh[pousr]_[A-Za-z0-9]{36}$/ },
  { rule: "private-key", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, plain: true },
  // 이름과 무관하게: 주소 안의 "://아이디:비밀번호@" (DB 접속 주소 등)
  { rule: "credentials-in-url", re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"`]+:[^\s@/'"`]+@/i, plain: true },
];

// 단어 조합 모양: -·_·. 로 나눈 조각이 2개 이상이고 모두 영문자로만 됨 (kebab 이름, SNAKE_CASE 상수). 숫자가 섞인 조각은 단어가 아니다
export const wordShaped = (body: string) => {
  const parts = body.split(/[-_.]+/).filter(Boolean);
  return parts.length >= 2 && parts.every((p) => /^[A-Za-z]+$/.test(p));
};

// 섀넌 엔트로피 (비트/글자)
export function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.values()].reduce((sum, n) => sum - (n / s.length) * Math.log2(n / s.length), 0);
}

const charsetOf = (s: string) => (/^[0-9a-f]+$/i.test(s) ? "hex" : /^[A-Z0-9]+$/.test(s) ? "upper_digit" : "mixed");

type Reason = "low_entropy" | "generic" | "low_context" | "placeholder" | "test_key" | "example_text";
type Judged = { certain: true } | { certain: false; reason: Reason };
// visible: placeholder·title·aria-label·보이는 안내 문구 안 (예시일 수 있다 → 확인 필요까지만)
type Context = { name?: string; lowContext: boolean; visible?: boolean };

// 확실성 단계 (docs/scoring.md "키 탐지 기준값"). undefined = 제외
// "://아이디:비밀번호@"의 비밀번호가 자리표시(user, pass, ****, <password> 등)인지 (T198)
function placeholderPassword(hit: string, d: SecretDetection): boolean {
  const pw = hit.match(/:\/\/[^\s:/@'"`]+:([^\s@/'"`]+)@/)?.[1];
  if (pw === undefined) return false;
  const p = d.placeholder_passwords;
  return p.words.some((w) => w.toLowerCase() === pw.toLowerCase()) || p.patterns.some((re) => new RegExp(re, "i").test(pw));
}

function judge(r: Rule, hit: string, body: string, ctx: Context, d: SecretDetection): Judged | undefined {
  const j = judgeFormat(r, hit, body, ctx, d);
  // 보이는 문구 안의 비밀값 모양은 예시일 수 있다: 확인 필요까지만 (T199)
  return j?.certain && ctx.visible ? { certain: false, reason: "example_text" } : j;
}

function judgeFormat(r: Rule, hit: string, body: string, ctx: Context, d: SecretDetection): Judged | undefined {
  if (r.rule === "credentials-in-url" && placeholderPassword(hit, d)) return undefined;
  if (r.plain) return { certain: true };
  if (d.known_examples.includes(hit) || wordShaped(body)) return undefined;
  const s = body.replace(/[-_.]/g, "");
  const h = entropy(s);
  const t = d.entropy[charsetOf(s)];
  if (h < t.exclude) return undefined;
  // EXAMPLE·SAMPLE·DUMMY로 끝나면 예시·자리표시일 수 있다 (T192)
  if (d.placeholder_suffixes.some((w) => hit.toLowerCase().endsWith(w.toLowerCase()))) return { certain: false, reason: "placeholder" };
  const j = judgeRandom(r, hit, s, h, t.certain, ctx, d);
  // 테스트 키는 실제 결제가 없다: 확실해도 확인 필요까지만 (T193)
  return r.test && j.certain ? { certain: false, reason: "test_key" } : j;
}

function judgeRandom(r: Rule, hit: string, s: string, h: number, certainAt: number, ctx: Context, d: SecretDetection): Judged {
  if (h < certainAt) return { certain: false, reason: "low_entropy" };
  if (ctx.lowContext) return { certain: false, reason: "low_context" };
  if (r.strict?.test(hit)) return { certain: true };
  // 접두사만 맞는 일반 패턴: 대·소문자·숫자가 섞여 있고 비밀 이름에 대입할 때만 확실
  const mixed = /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s);
  const secretName = ctx.name !== undefined && d.secret_names.some((w) => ctx.name!.toLowerCase().includes(w.toLowerCase()));
  return mixed && secretName ? { certain: true } : { certain: false, reason: "generic" };
}

// 값에서 첫 번째로 맞는 규칙 하나 (제외되면 없음)
function findKey(value: string, ctx: Context, d: SecretDetection): ({ rule: string; masked: string } & Judged) | undefined {
  for (const r of VALUE_RULES) {
    const m = value.match(r.re);
    if (!m) continue;
    // URL 안 (앞에 "://" 또는 바로 앞이 "/")은 가능성 낮음. 아이디:비밀번호 주소는 원래 URL이다
    const inUrl = /:\/\//.test(value.slice(0, m.index)) || value[m.index! - 1] === "/";
    const j = judge(r, m[0], m[1] ?? "", { ...ctx, lowContext: ctx.lowContext || inUrl }, d);
    return j && { rule: r.rule, masked: mask(m[0]), ...j };
  }
  return undefined;
}

// 변수 이름으로 알아보는 비밀값 (.env). 공개용 이름은 services.yaml env_names.public에서 뺀다.
const SECRET_NAME = /SECRET|SERVICE_ROLE|PRIVATE_KEY|API_KEY|ACCESS_TOKEN|AUTH_TOKEN|PASSWORD|DATABASE_URL/i;
const CLIENT_PREFIX = /^(?:NEXT_PUBLIC_|VITE_|REACT_APP_|EXPO_PUBLIC_)/;

const EXAMPLE_ENV = /(?:^|\/)\.env\.(?:example|sample|template)$/;
export const isEnvFile = (path: string) => /(?:^|\/)\.env(?:\.[^/]+)?$/.test(path) && !EXAMPLE_ENV.test(path);

type Secret = { rule: string; name?: string; masked: string; via: "hardcoded" | "public_env" | "env_file"; file: string; line: number; judged: Judged };

function envVars(f: SourceFile): { name: string; value: string; line: number }[] {
  return (f.content ?? "").split(/\r?\n/).flatMap((raw, i) => {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) return [];
    const value = m[2]!.trim().replace(/^(['"])(.*)\1$/, "$2");
    return value ? [{ name: m[1]!, value, line: i + 1 }] : [];
  });
}

function envSecrets(f: SourceFile, names: EnvNames, d: SecretDetection): Secret[] {
  return envVars(f).flatMap(({ name, value, line }) => {
    // 알려진 예시 키는 이름과 상관없이 제외 (T191)
    if (d.known_examples.some((k) => value.includes(k))) return [];
    const byValue = findKey(value, { name, lowContext: false }, d);
    // 이름이 비밀값이면 값 모양과 상관없이 확실 (공개용·제한 필요 이름은 제외), 아니면 값 형식으로
    const byName = SECRET_NAME.test(name) && !envNameIn(name, names.public) && !envNameIn(name, names.restricted);
    if (!byValue && !byName) return [];
    const via = CLIENT_PREFIX.test(name) ? "public_env" : "env_file";
    // 값이 테스트 키·자리표시로 보이면 이름보다 값을 따른다 (T192·T193)
    const soft = byValue && !byValue.certain && (byValue.reason === "test_key" || byValue.reason === "placeholder");
    const judged: Judged = soft ? byValue : byName ? { certain: true } : byValue!;
    return [{ rule: byValue?.rule ?? `env:${name}`, name, masked: mask(value), via, file: f.path, line, judged: pick(judged) }];
  });
}
const pick = (j: Judged): Judged => (j.certain ? { certain: true } : { certain: false, reason: j.reason });

const SHOWN_ATTRS = new Set(["placeholder", "title", "alt", "label"]);

// import·require 경로 바로 앞
const IMPORT_BEFORE = /(?:\bfrom|\bimport|\brequire\s*\(|\bimport\s*\()\s*$/;

// 코드·HTML의 문자열 리터럴에 직접 쓴 비밀값 (값 형식과 맥락으로 판단)
function hardcodedSecrets(f: SourceFile, d: SecretDetection): Secret[] {
  const src = f.content ?? "";
  const line = lineIndex(src);
  const strings = isCodeFile(f.path) ? lex(src).strings : [...src.matchAll(/(["'])([^"'\n]*)\1/g)].map((m) => ({ value: m[2]!, start: m.index }));
  // 보이는 문구 (2단계 역할이 data가 아닌 조각): 같은 줄·같은 글자면 그 문자열은 화면 문구다
  const shown = new Set(extractTexts(f).filter((p) => p.role !== "data").map((p) => `${p.line}:${p.text}`));
  return strings.flatMap((s) => {
    const before = src.slice(Math.max(0, s.start - 60), s.start);
    // 바로 앞의 "이름 =" 또는 "이름:"을 변수 이름으로 (const OPENAI_API_KEY = "…", apiKey: "…", className="…")
    const name = before.match(/([A-Za-z_$][\w$]*)\s*[:=]\s*$/)?.[1];
    const lowContext = IMPORT_BEFORE.test(before) || (name !== undefined && d.css_attrs.includes(name));
    // placeholder·title·alt·aria-label(→ label) 값, 또는 보이는 안내 문구 (T199)
    const visible = (name !== undefined && SHOWN_ATTRS.has(name)) || shown.has(`${line(s.start)}:${s.value.replace(/\s+/g, " ").trim()}`);
    const k = findKey(s.value, { ...(name ? { name } : {}), lowContext, visible }, d);
    return k ? [{ rule: k.rule, ...(name ? { name } : {}), masked: k.masked, via: "hardcoded" as const, file: f.path, line: line(s.start), judged: pick(k) }] : [];
  });
}

// 남는 오탐 예외: 같은 줄이나 바로 윗줄의 vibe-signoff-ignore 주석, 설정 allowSecrets ("경로 glob" 또는 "경로:줄")
const IGNORE_MARK = "vibe-signoff-ignore";
function exceptionOf(s: Secret, files: Map<string, string[]>, allow: { re: RegExp; line?: number }[]): "comment" | "config" | undefined {
  const lines = files.get(s.file) ?? [];
  // 윗줄은 주석만 있는 줄일 때만 (윗줄 끝에 단 주석은 그 줄의 예외다)
  const above = lines[s.line - 2]?.trim() ?? "";
  if (lines[s.line - 1]?.includes(IGNORE_MARK) || (/^(?:\/\/|#|\/\*|\*|<!--)/.test(above) && above.includes(IGNORE_MARK))) return "comment";
  if (allow.some((a) => a.re.test(s.file) && (a.line === undefined || a.line === s.line))) return "config";
  return undefined;
}
const parseAllow = (entry: string) => {
  const m = entry.match(/^(.*):(\d+)$/);
  return m ? { re: globToRegExp(m[1]!), line: Number(m[2]) } : { re: globToRegExp(entry) };
};

export function secretsDetector(git: { tracked?: string[]; ignored: (path: string) => boolean }, names: EnvNames, d: SecretDetection, allowSecrets: string[] = []): Detector {
  const allow = allowSecrets.map(parseAllow);
  return {
    id: "secrets",
    detect(ctx) {
      const tracked = git.tracked ? new Set(git.tracked) : undefined;
      const envs = ctx.files.filter((f) => isEnvFile(f.path));
      const env_files = envs.map((f) => ({ path: f.path, gitignored: git.ignored(f.path), git_tracked: tracked ? tracked.has(f.path) : null }));
      const env_files_exposed = env_files.flatMap((e) =>
        e.git_tracked === true ? [{ reason: "tracked", file: e.path, line: 1 }] : !e.gitignored ? [{ reason: "not_ignored", file: e.path, line: 1 }] : [],
      );
      const code = ctx.files.filter((f) => f.content !== undefined && (isCodeFile(f.path) || isHtmlFile(f.path)));
      const found = [...envs.flatMap((f) => envSecrets(f, names, d)), ...code.flatMap((f) => hardcodedSecrets(f, d))];
      const lines = new Map([...envs, ...code].map((f) => [f.path, (f.content ?? "").split(/\r?\n/)]));
      const secrets_ignored: { via: "comment" | "config"; rule: string; masked: string; file: string; line: number }[] = [];
      const kept = found.filter((s) => {
        const via = exceptionOf(s, lines, allow);
        if (via) secrets_ignored.push({ via, rule: s.rule, masked: s.masked, file: s.file, line: s.line });
        return !via;
      });
      // 확실한 것과 확인 필요(이유)로 나눈다. 판정(차단 여부)은 지식 베이스가 한다
      const strip = ({ judged, ...rest }: Secret) => (judged.certain ? rest : { ...rest, reason: judged.reason });
      const secrets_exposed = kept.filter((s) => s.judged.certain).map(strip);
      const secrets_suspected = kept.filter((s) => !s.judged.certain).map(strip);
      const public_keys_needing_restriction = envs.flatMap((f) =>
        envVars(f)
          .filter((v) => envNameIn(v.name, names.restricted))
          .map((v) => ({ name: v.name, file: f.path, line: v.line })),
      );
      // 로그인 세션 파일 (Playwright storageState 모양: cookies·origins 배열). 쿠키가 들어 있어 비밀값과 같다
      const session_files_exposed = ctx.files
        .filter((f) => f.path.endsWith(".json") && /"cookies"\s*:\s*\[/.test(f.content ?? "") && /"origins"\s*:\s*\[/.test(f.content ?? ""))
        .flatMap((f) =>
          tracked?.has(f.path) ? [{ reason: "tracked", file: f.path, line: 1 }] : !git.ignored(f.path) ? [{ reason: "not_ignored", file: f.path, line: 1 }] : [],
        );
      return [
        { key: "session_files_exposed", value: session_files_exposed },
        { key: "public_keys_needing_restriction", value: public_keys_needing_restriction },
        { key: "env_files", value: env_files },
        { key: "env_files_exposed", value: env_files_exposed },
        { key: "secrets_exposed", value: secrets_exposed },
        { key: "secrets_suspected", value: secrets_suspected },
        { key: "secrets_ignored", value: secrets_ignored },
      ];
    },
  };
}
