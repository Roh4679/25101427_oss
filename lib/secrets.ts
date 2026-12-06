// 비밀 키 찾기 (feature-tree A-3 API 키 노출, 0. 공개용 키 구분 / 이후 B-2 코드 스캔에서도 같이 씀)
// 키 모양 정규식은 gitleaks(MIT)의 규칙을 JS 문법으로 옮긴 것이다 (THIRD_PARTY_NOTICES.txt).
// gitleaks에 없는 것: Supabase 새 형식 키(sb_secret_), Supabase JWT의 role 확인, "의심" 단계의 느슨한 규칙.
import { isPlaceholder, isExampleContext, entropy } from './filters.ts';

// secret = 운영 비밀 키(확실), test = 테스트용 비밀 키, suspect = 키로 보이지만 확신 못 함, supabase = Supabase 관리자 키
export type SecretKind = 'secret' | 'test' | 'suspect' | 'supabase';
export interface SecretHit {
  name: string;
  kind: SecretKind;
  value: string;
  index: number; // 글 안에서 시작 위치 (코드 스캔에서 줄 번호를 구할 때 씀)
}
interface Rule {
  name: string;
  kind: SecretKind;
  re: RegExp;
  minEntropy?: number;
  // 값이나 주변 글을 보고 추가로 거를 때 (false면 버림)
  accept?: (value: string, around: string) => boolean;
}

// 키 바로 뒤에 와야 하는 글자 (긴 문자열 한가운데를 키로 오인하지 않게) — gitleaks와 같음
const END = String.raw`(?=[\x60'"\s;]|\\[nr]|$)`;
const re = (src: string, flags = 'g') => new RegExp(src, flags);

// Firebase 설정 안의 Google API 키는 원래 공개하는 키다
const FIREBASE_CONTEXT = /authDomain|firebaseapp\.com|messagingSenderId|storageBucket|projectId/;

// JWT 가운데 부분(payload)을 풀어 role을 본다. Supabase anon 키는 공개용, service_role 키는 관리자 키.
export function jwtPayload(token: string): { role?: string; ref?: string } | undefined {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  } catch {
    return undefined;
  }
}
const jwtRole = (token: string) => jwtPayload(token)?.role;

// 위에서부터 확인하고, 앞 규칙이 잡은 자리는 뒤 규칙이 다시 잡지 않는다 (엄격한 규칙을 먼저)
const RULES: Rule[] = [
  {
    name: 'OpenAI API 키', kind: 'secret', minEntropy: 3,
    re: re(String.raw`\b(?:sk-(?:proj|svcacct|admin)-(?:[A-Za-z0-9_-]{74}|[A-Za-z0-9_-]{58})T3BlbkFJ(?:[A-Za-z0-9_-]{74}|[A-Za-z0-9_-]{58})|sk-[a-zA-Z0-9]{20}T3BlbkFJ[a-zA-Z0-9]{20})` + END),
  },
  { name: 'Anthropic API 키', kind: 'secret', re: re(String.raw`\bsk-ant-(?:api03|admin01)-[a-zA-Z0-9_\-]{93}AA` + END) },
  { name: 'AWS 액세스 키', kind: 'secret', minEntropy: 3, re: re(String.raw`\b(?:A3T[A-Z0-9]|AKIA|ASIA|ABIA|ACCA)[A-Z2-7]{16}\b`) },
  { name: 'Stripe 비밀 키', kind: 'secret', minEntropy: 2, re: re(String.raw`\b(?:sk|rk)_(?:live|prod)_[a-zA-Z0-9]{10,99}` + END) },
  { name: 'Stripe 테스트 키', kind: 'test', minEntropy: 2, re: re(String.raw`\b(?:sk|rk)_test_[a-zA-Z0-9]{10,99}` + END) },
  { name: 'GitHub 토큰', kind: 'secret', minEntropy: 3, re: re(String.raw`\b(?:gh[pousr]_[0-9a-zA-Z]{36}|github_pat_\w{82})`) },
  {
    name: 'Slack 토큰', kind: 'secret', minEntropy: 2,
    re: re(String.raw`xoxb-[0-9]{10,13}-[0-9]{10,13}[a-zA-Z0-9-]*|xox[pe](?:-[0-9]{10,13}){3}-[a-zA-Z0-9-]{28,34}`),
  },
  { name: 'Slack 웹훅 주소', kind: 'secret', re: re(String.raw`(?:https?://)?hooks\.slack\.com/(?:services|workflows|triggers)/[A-Za-z0-9+/]{43,56}`) },
  { name: 'SendGrid API 키', kind: 'secret', minEntropy: 2, re: re(String.raw`\bSG\.[a-zA-Z0-9=_\-.]{66}` + END) },
  { name: '개인 키(Private Key)', kind: 'secret', re: re(String.raw`-----BEGIN[ A-Z0-9_-]{0,100}PRIVATE KEY(?: BLOCK)?-----[\s\S]{64,}?KEY(?: BLOCK)?-----`, 'gi') },
  { name: 'Supabase 비밀 키(sb_secret_)', kind: 'supabase', re: re(String.raw`\bsb_secret_[A-Za-z0-9_-]{20,}` + END) },
  {
    name: 'Supabase service_role 키', kind: 'supabase',
    re: re(String.raw`\bey[a-zA-Z0-9]{17,}\.ey[a-zA-Z0-9_-]{17,}\.[a-zA-Z0-9_-]{10,}={0,2}`),
    accept: (v) => jwtRole(v) === 'service_role', // anon 키, 로그인 토큰 등 다른 JWT는 버림
  },
  // ── 여기부터 "의심": 형식이 느슨해서 확신할 수 없는 것 ──
  {
    name: 'OpenAI 키로 보이는 값', kind: 'suspect', minEntropy: 3.5,
    re: re(String.raw`\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{20,}` + END),
    // "sk-chase-dot-container" 같은 CSS 이름을 거르려고 대문자와 숫자가 섞인 값만
    accept: (v) => /[A-Z]/.test(v) && /\d/.test(v),
  },
  { name: 'Anthropic 키로 보이는 값', kind: 'suspect', minEntropy: 3.5, re: re(String.raw`\bsk-ant-[A-Za-z0-9_-]{20,}` + END) },
  {
    name: 'Google API 키 (용도 확인 필요)', kind: 'suspect', minEntropy: 4,
    re: re(String.raw`\bAIza[\w-]{35}` + END),
    accept: (_v, around) => !FIREBASE_CONTEXT.test(around),
  },
];

// 글에서 비밀 키를 찾는다. 자리표시 값, 무작위성이 낮은 값, "예:" 뒤의 값은 버린다.
export function findSecrets(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  const taken: [number, number][] = [];
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.re)) {
      const value = m[0];
      const start = m.index;
      const end = start + value.length;
      if (taken.some(([s, e]) => start < e && end > s)) continue;
      if (rule.kind !== 'supabase' && isPlaceholder(value)) continue;
      if (rule.minEntropy && entropy(value) < rule.minEntropy) continue;
      if (isExampleContext(text.slice(Math.max(0, start - 30), start))) continue;
      if (rule.accept && !rule.accept(value, text.slice(Math.max(0, start - 300), end + 300))) continue;
      taken.push([start, end]);
      hits.push({ name: rule.name, kind: rule.kind, value, index: start });
    }
  }
  return hits;
}

// 결과에 키 전체가 남지 않게 가린다 (앞 10자 + 끝 4자)
export function maskSecret(value: string): string {
  if (value.startsWith('-----')) return value.split(/\r?\n|\\n/)[0];
  return value.length <= 16 ? `${value.slice(0, 4)}…` : `${value.slice(0, 10)}…${value.slice(-4)}`;
}
