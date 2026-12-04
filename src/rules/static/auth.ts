import type { Service } from "../../knowledge/services.js";
import { usedServices } from "../../scanner/services.js";
import { isCodeFile, lex, lineIndex } from "../../scanner/source.js";
import { isAllTextExcluded } from "../../scanner/text.js";
import type { Detector, Loc } from "../../types.js";
import { isMigration, stripRulesComments, stripSql } from "./database.js";

// 인증 신호 auth_signals (facts.md 3장). 폼(<input>)을 못 찾아도 로그인 기능이 있으면 개인정보를 받을 가능성이 높다.
// 판단(확인 필요)은 지식 베이스가 한다.

type Signal = { kind: "library" | "call" | "screen" | "session_check" | "policy"; name: string } & Loc;

// 로그인·가입 함수 호출 (services.yaml auth_calls). 점 경로는 그 경로로 끝나는 메서드 호출, 아니면 그 이름의 함수 호출
export function authCallPattern(calls: string[]): RegExp {
  const alt = calls.map((c) => (c.includes(".") ? `\\.${c.replace(/\./g, "\\s*\\.\\s*")}` : `\\b${c}`)).join("|");
  return new RegExp(`(?:${alt || "(?!)"})\\s*\\(`, "g");
}
// 로그인·가입 화면 컴포넌트 이름
const SCREEN_NAME = /\b(?:function|const|class)\s+((?:Login|LogIn|SignIn|Signin|SignUp|Signup|Register|Auth)[A-Z]?\w*)/g;
// 로그인·가입 화면 파일·폴더 (login.tsx, LoginScreen.tsx, app/login/page.tsx, screens/sign-up.js)
const SCREEN_PATH = /(?:^|\/)(login|log-in|signin|sign-in|signup|sign-up|register|auth)(?:screen|page)?(?:\/page)?\.(?:jsx?|tsx?)$/i;
// DB 정책·규칙의 인증 조건: 로그인한 사용자가 있다는 뜻 (2026-12-04)
const SQL_AUTH = /\bauth\.(?:uid|jwt)\s*\(\s*\)/i;
const RULES_AUTH = /\brequest\.auth\b/;
const isRules = (path: string) => /(?:^|\/)(?:firestore|storage)\.rules$/.test(path);

const callName = (m: string) => m.replace(/^\.|\s*\($/g, "").replace(/\s+/g, "");

// kind: call = 강한 신호 (collects_personal_info 확정). library·screen·session_check·policy = 약한 신호 (확인 필요)
export function authDetector(table: Service[], calls: string[], checks: string[] = []): Detector {
  const AUTH_CALL = authCallPattern(calls);
  const AUTH_CHECK = authCallPattern(checks);
  return {
    id: "auth",
    detect(ctx) {
      const signals: Signal[] = usedServices(table, ctx).map(({ service, at }) => ({ kind: "library", name: service.name, ...at }));
      for (const f of ctx.files) {
        if (f.content === undefined || isAllTextExcluded(f.path)) continue;
        // 정책·규칙 파일: 파일마다 첫 인증 조건 하나 (주석 제외)
        if (isMigration(f.path) || isRules(f.path)) {
          const src = isRules(f.path) ? stripRulesComments(f.content) : stripSql(f.content);
          const m = (isRules(f.path) ? RULES_AUTH : SQL_AUTH).exec(src);
          if (m) signals.push({ kind: "policy", name: m[0].replace(/\s+/g, ""), file: f.path, line: lineIndex(src)(m.index) });
          continue;
        }
        if (!isCodeFile(f.path)) continue;
        const { code } = lex(f.content);
        const line = lineIndex(f.content);
        for (const m of code.matchAll(AUTH_CALL)) signals.push({ kind: "call", name: callName(m[0]), file: f.path, line: line(m.index) });
        for (const m of code.matchAll(AUTH_CHECK)) signals.push({ kind: "session_check", name: callName(m[0]), file: f.path, line: line(m.index) });
        for (const m of code.matchAll(SCREEN_NAME)) signals.push({ kind: "screen", name: m[1]!, file: f.path, line: line(m.index) });
        const p = f.path.match(SCREEN_PATH);
        if (p && !signals.some((s) => s.kind === "screen" && s.file === f.path)) signals.push({ kind: "screen", name: p[1]!, file: f.path, line: 1 });
      }
      return [{ key: "auth_signals", value: signals }];
    },
  };
}
