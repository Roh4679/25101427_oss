// B-2c 설정 실수 (CODE-DEBUG-001 디버그 모드, CODE-SECRET-001 약한 서명 비밀 값): 문서에 없는 신규 규칙이라 feature-tree.txt B-2c 설명을 기준으로 만들었다.
//   CODE-DEBUG-001: 오류가 나면 코드·변수를 보여 주고 (Flask는 브라우저에서 명령 실행까지 가능) 서버가 켜진 채로 적혀 있음
//     확실: 항상 실행되는 자리 (app.debug = True, FastAPI(debug=True))
//     의심: app.run(debug=True)·Django DEBUG = True는 개발 때만 쓰는 파일일 수 있음
//   CODE-SECRET-001: 로그인 세션·JWT를 서명하는 비밀 값(SECRET_KEY, JWT_SECRET 등)이 코드에 적혀 있음
//     확실: 짧거나 흔한 값("secret", "changeme", django-insecure-...)이라 누구나 맞혀서 가짜 로그인 표를 만들 수 있음
//     의심: 길고 무작위로 보이는 값이 코드에 직접 적힘 (저장소가 퍼지면 같이 퍼짐), 환경 변수가 없을 때 쓰는 약한 기본값
// .env·예시 파일·문서·시험 코드는 대상이 아니다 (.env는 CODE-ENV-*가, 키 모양은 CODE-KEY-001이 본다).
import type { Issue } from '../types.ts';
import type { CodeContext } from './reader.ts';
import { makeIssue } from '../catalog.ts';

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;
const CODE_FILE = /\.(py|[cm]?js|jsx|ts|tsx)$/i;
const NOT_SRC = /(^|\/)(docs?|__tests__|tests?|spec|fixtures?|__mocks__|mocks?|examples?)\/|(^|\/)(test_[^/]*|conftest|setup)\.py$|(_test\.py|\.(test|spec)\.\w+)$/i;

// 파이썬 주석(#)과 JS 한 줄 주석(//)은 지운다 (글자 수를 맞추려고 같은 길이의 공백으로)
const stripComments = (text: string, py: boolean) =>
  text.replace(py ? /^[ \t]*#.*$/gm : /^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length));

// ── 디버그 모드 ──
const DEBUG_ALWAYS = [
  /^app\.debug\s*=\s*True\b/m, // 맨 앞줄에서 바로 켬 (if __name__ == "__main__" 안이 아님)
  /^app\.config\[\s*['"]DEBUG['"]\s*\]\s*=\s*True\b/m,
  /\bFastAPI\((?:[^()]|\([^()]*\))*\bdebug\s*=\s*True\b/,
];
const DEBUG_MAYBE = [
  /\.run\((?:[^()]|\([^()]*\))*\bdebug\s*=\s*True\b/, // app.run(debug=True): 직접 python app.py로 띄울 때만 켜짐
];
const DJANGO_SETTINGS = /(^|\/)settings([_./][^/]*)?\.py$|(^|\/)settings\/[^/]+\.py$/i;
const DJANGO_DEBUG = /^DEBUG\s*=\s*True\b/m;

// ── 서명 비밀 값 ──
// SECRET_KEY = "x" / app.secret_key = "x" / app.config["SECRET_KEY"] = "x" / JWT_SECRET: "x" / SECRET_KEY="x" (함수 인자)
const NAME = '(?:SECRET_KEY|secret_key|JWT_SECRET(?:_KEY)?|jwt_secret(?:_key)?|SESSION_SECRET|COOKIE_SECRET|AUTH_SECRET|NEXTAUTH_SECRET|APP_SECRET|SIGNING_KEY)';
const DIRECT = new RegExp(`\\b${NAME}['"]?\\]?\\s*[=:]\\s*(['"])([^'"\\n]*)\\1`, 'g');
// 환경 변수가 없을 때 쓰는 기본값: os.environ.get("X", "dev") / process.env.X || "dev"
const FALLBACK = new RegExp(
  `\\b${NAME}['"]?\\]?\\s*[=:]\\s*(?:os\\.(?:environ\\.get|getenv)\\(\\s*['"][\\w]+['"]\\s*,|(?:process\\.env\\.\\w+|process\\.env\\[[^\\]]+\\])\\s*(?:\\|\\||\\?\\?))\\s*(['"])([^'"\\n]*)\\1`, 'g');
// jwt.verify(token, process.env.JWT_SECRET || "x") : 호출 안에서 바로 쓰는 기본값
const FALLBACK_JWT = /\bjwt\.(?:sign|verify|encode|decode)\([^;\n]*?(?:process\.env\.\w+\s*(?:\|\||\?\?)|os\.(?:environ\.get|getenv)\(\s*['"]\w+['"]\s*,)\s*(['"])([^'"\n]*)\1/g;
// express-session({ secret: "x" })
const SESSION_OPT = /\bsession\(\s*\{[^}]*?\bsecret\s*:\s*(['"])([^'"\n]*)\1/g;
// jwt.sign(payload, "x") / jwt.verify(token, "x") / jwt.encode(payload, "x") / jwt.decode(token, "x")
const JWT_LITERAL = /\bjwt\.(?:sign|verify|encode|decode)\([^;\n]*?,\s*(['"])([^'"\n]+)\1/g;

const WEAK_WORD = /secret|change[-_ ]?me|passw|your[-_ ]|insecure|example|placeholder|default|dummy|sample|todo|12345|qwerty|abcde|test|\bdev(?:elopment)?\b|admin|jwt|token|\bkey\b|flask|django|express|replace|random|string/i;
// 약한 값: 16글자 미만, 흔한 단어가 들어 있음, 쓰인 글자 종류가 너무 적음 (aaaa…)
const isWeak = (v: string) => v.length < 16 || WEAK_WORD.test(v) || new Set(v).size < 6;
const shown = (v: string, weak: boolean) => (weak ? `"${v.slice(0, 40)}"` : `"${v.slice(0, 3)}…" (${v.length}글자)`);

export async function codeConfig(ctx: CodeContext): Promise<Issue[]> {
  const debugSure: string[] = [], debugMaybe: string[] = [], secretSure: string[] = [], secretMaybe: string[] = [];
  for (const f of ctx.files) {
    if (!CODE_FILE.test(f.path) || NOT_SRC.test(f.path)) continue;
    const py = /\.py$/i.test(f.path);
    const text = stripComments(f.text, py);
    if (py) {
      for (const re of DEBUG_ALWAYS) { const m = text.match(re); if (m) debugSure.push(`${f.path}:${lineOf(text, m.index ?? 0)}  →  ${m[0].trim().slice(0, 60)}`); }
      for (const re of DEBUG_MAYBE) { const m = text.match(re); if (m) debugMaybe.push(`${f.path}:${lineOf(text, m.index ?? 0)}  →  ${m[0].replace(/\s+/g, ' ').slice(0, 60)} (서버를 이 파일로 직접 띄울 때 켜짐)`); }
      if (DJANGO_SETTINGS.test(f.path)) { const m = text.match(DJANGO_DEBUG); if (m) debugMaybe.push(`${f.path}:${lineOf(text, m.index ?? 0)}  →  DEBUG = True (운영용 설정 파일이 따로 있다면 괜찮을 수 있음)`); }
    }
    for (const re of [DIRECT, SESSION_OPT, JWT_LITERAL]) {
      for (const m of text.matchAll(re)) {
        const v = m[2];
        if (!v) continue; // 빈 글자는 아직 안 채운 자리
        if (/(?:environ\.get|getenv)\(\s*['"][^'"]*['"]\s*,\s*$/.test(m[0].slice(0, m[0].lastIndexOf(m[1] + v + m[1])))) continue; // 환경 변수의 기본값은 아래 FALLBACK 쪽에서 "의심"으로 봄
        const weak = isWeak(v);
        const at = `${f.path}:${lineOf(text, m.index ?? 0)}`;
        if (weak) secretSure.push(`${at}  →  서명 비밀 값이 ${shown(v, true)}로 코드에 적혀 있음 (짧거나 흔한 값)`);
        else secretMaybe.push(`${at}  →  서명 비밀 값 ${shown(v, false)}이 코드에 직접 적혀 있음 (저장소가 퍼지면 함께 퍼짐)`);
      }
    }
    for (const m of [...text.matchAll(FALLBACK), ...text.matchAll(FALLBACK_JWT)]) {
      if (m[2] && isWeak(m[2])) secretMaybe.push(`${f.path}:${lineOf(text, m.index ?? 0)}  →  환경 변수가 없으면 약한 기본값 ${shown(m[2], true)}을 씀`);
    }
  }
  const out: Issue[] = [];
  if (debugSure.length) out.push(makeIssue('CODE-DEBUG-001', [...debugSure, ...debugMaybe], { confidence: '확실' }));
  else if (debugMaybe.length) out.push(makeIssue('CODE-DEBUG-001', [...debugMaybe, '※ 운영 서버가 이 코드·설정 그대로 켜지는지 확인하세요 (gunicorn 등으로 띄우고 별도 설정이면 괜찮음)'], { confidence: '의심' }));
  if (secretSure.length) out.push(makeIssue('CODE-SECRET-001', [...secretSure, ...secretMaybe], { confidence: '확실' }));
  else if (secretMaybe.length) out.push(makeIssue('CODE-SECRET-001', secretMaybe, { confidence: '의심' }));
  return out;
}
