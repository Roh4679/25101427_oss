import type { Service } from "../../knowledge/services.js";
import { usedServices } from "../../scanner/services.js";
import { isCodeFile, lex, lineIndex } from "../../scanner/source.js";
import { isAllTextExcluded } from "../../scanner/text.js";
import type { Detector, Loc } from "../../types.js";

// 인증 신호 auth_signals (facts.md 3장). 폼(<input>)을 못 찾아도 로그인 기능이 있으면 개인정보를 받을 가능성이 높다.
// 판단(확인 필요)은 지식 베이스가 한다.

type Signal = { kind: "library" | "call" | "screen"; name: string } & Loc;

// 로그인·가입 호출 (Supabase, Firebase, NextAuth 등)
const AUTH_CALL =
  /\.auth\.(?:signInWith\w+|signUp|signIn)\s*\(|\b(?:signInWithEmailAndPassword|createUserWithEmailAndPassword|signInWithPopup|signInWithRedirect|signInWithCredential|signInWithPhoneNumber)\s*\(/g;
// 로그인·가입 화면 컴포넌트 이름
const SCREEN_NAME = /\b(?:function|const|class)\s+((?:Login|LogIn|SignIn|Signin|SignUp|Signup|Register|Auth)[A-Z]?\w*)/g;
// 로그인·가입 화면 파일·폴더 (login.tsx, LoginScreen.tsx, app/login/page.tsx, screens/sign-up.js)
const SCREEN_PATH = /(?:^|\/)(login|log-in|signin|sign-in|signup|sign-up|register|auth)(?:screen|page)?(?:\/page)?\.(?:jsx?|tsx?)$/i;

export function authDetector(table: Service[]): Detector {
  return {
    id: "auth",
    detect(ctx) {
      const signals: Signal[] = usedServices(table, ctx).map(({ service, at }) => ({ kind: "library", name: service.name, ...at }));
      for (const f of ctx.files) {
        if (f.content === undefined || !isCodeFile(f.path) || isAllTextExcluded(f.path)) continue;
        const { code } = lex(f.content);
        const line = lineIndex(f.content);
        for (const m of code.matchAll(AUTH_CALL)) signals.push({ kind: "call", name: m[0].replace(/\s*\($/, ""), file: f.path, line: line(m.index) });
        for (const m of code.matchAll(SCREEN_NAME)) signals.push({ kind: "screen", name: m[1]!, file: f.path, line: line(m.index) });
        const p = f.path.match(SCREEN_PATH);
        if (p && !signals.some((s) => s.kind === "screen" && s.file === f.path)) signals.push({ kind: "screen", name: p[1]!, file: f.path, line: 1 });
      }
      return [{ key: "auth_signals", value: signals }];
    },
  };
}
