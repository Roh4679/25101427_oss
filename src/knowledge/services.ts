import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { z } from "zod";
import { KnowledgeError } from "./loader.js";

// 서비스 대응표 knowledge/kr/services.yaml (docs/spec/evidence-dsl.md 6장)
const serviceShape = {
  name: z.string().min(1),
  packages: z.array(z.string().min(1)).optional(),
  hosts: z.array(z.string().min(1)).optional(),
  files: z.array(z.string().min(1)).optional(),
};
const hasMatcher = (s: { packages?: string[]; hosts?: string[]; files?: string[] }) => (s.packages?.length ?? 0) + (s.hosts?.length ?? 0) + (s.files?.length ?? 0) > 0;
const unsupportedSchema = z
  .object({ ...serviceShape, kind: z.string().min(1) })
  .strict()
  .refine(hasMatcher, { message: "packages·hosts·files 중 하나 이상이 필요합니다" });
const serviceSchema = z
  .object(serviceShape)
  .strict()
  .refine((s) => (s.packages?.length ?? 0) + (s.hosts?.length ?? 0) + (s.files?.length ?? 0) > 0, {
    message: "packages·hosts·files 중 하나 이상이 필요합니다",
  });

// exclude 미만 제외, certain 미만 확인 필요 (비트/글자)
const threshold = z
  .object({ exclude: z.number().min(0), certain: z.number().min(0) })
  .strict()
  .refine((t) => t.exclude <= t.certain, "exclude는 certain보다 클 수 없습니다");
const envName =z.string().regex(/^[A-Z][A-Z0-9_]*$/, "대문자·숫자·_ 로 된 변수 이름");

const fileSchema = z
  .object({
    services: z.array(serviceSchema),
    // 결제 SDK (payment_sdks). 형식은 services와 같다 (packages·hosts·files)
    payments: z.array(serviceSchema),
    // 지원 범위 밖 유형: kind는 리포트에 보이는 분류 (예: 모바일 앱)
    unsupported: z.array(unsupportedSchema),
    // 인증 라이브러리 (auth_signals, 약한 신호: 확인 필요)
    auth: z.array(serviceSchema),
    // 로그인·가입 함수 호출 (강한 신호: collects_personal_info 확정)
    auth_calls: z.array(z.string().regex(/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/, "함수 이름 또는 점 경로")),
    // 로그인 상태 확인 호출 (약한 신호). 형식은 auth_calls와 같다
    auth_checks: z.array(z.string().regex(/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/, "함수 이름 또는 점 경로")),
    // 환경 변수 이름 (클라이언트 접두사 NEXT_PUBLIC_·VITE_ 등을 뗀 뒤 비교)
    env_names: z
      .object({
        public: z.array(envName), // 공개용으로 설계된 키: 비밀값으로 보지 않는다
        restricted: z.array(envName), // 공개되지만 사용 제한(허용 도메인 등)이 필요한 키: 확인 필요
      })
      .strict(),
    // 동의 전 추적 쿠키로 볼 쿠키 이름 패턴 (* = 아무 글자)
    tracking_cookies: z.array(z.string().min(1)),
    axe_rules: z
      .object({ wcag_tags: z.array(z.string().min(1)).min(1), covered: z.record(z.string(), z.string().regex(/^[a-z]+\/[a-z0-9-]+$/)) })
      .strict(),
    // 사용자 게시물을 추가하는 호출 (ux/terms-page 적용 조건). ".이름"은 메서드, "이름"은 함수
    user_content: z.array(z.string().regex(/^\.?[A-Za-z_$][\w$]*$/, "함수 이름 또는 .메서드 이름")).min(1),
    // --live에서 방문하지 않을 링크 (로그아웃·삭제·결제 등)
    crawl_skip: z
      .object({
        words: z.array(z.string().min(1)).min(1),
        paths: z.array(z.string().regex(/^\//, "/로 시작하는 경로")).min(1),
        queries: z.array(z.string().min(1)).min(1),
      })
      .strict(),
    // 키 탐지 정확도: 글자 종류별 엔트로피 기준, 맥락 낱말
    secret_detection: z
      .object({
        entropy: z.object({ hex: threshold, upper_digit: threshold, mixed: threshold }).strict(),
        secret_names: z.array(z.string().min(1)).min(1),
        css_attrs: z.array(z.string().min(1)).min(1),
        known_examples: z.array(z.string().min(8)),
        placeholder_suffixes: z.array(z.string().regex(/^[A-Za-z]+$/, "영문자로만")).min(1),
        placeholder_passwords: z
          .object({
            words: z.array(z.string().min(1)),
            patterns: z.array(z.string().refine((r) => { try { new RegExp(r); return true; } catch { return false; } }, "정규식 오류")),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export type Service = z.infer<typeof serviceSchema>;
export type ServicesFile = z.infer<typeof fileSchema>;
export type EnvNames = ServicesFile["env_names"];
export type SecretDetection = ServicesFile["secret_detection"];

export const cookieMatcher = (patterns: string[]) => {
  const res = patterns.map((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`));
  return (name: string) => res.some((r) => r.test(name));
};

export function parseServices(text: string): ServicesFile {
  let raw: unknown;
  try {
    raw = text.trim() === "" ? {} : load(text);
  } catch (e) {
    throw new KnowledgeError(`services.yaml을 읽을 수 없습니다 (${(e as Error).message.split("\n")[0]})`);
  }
  const parsed = fileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "(최상위)"}: ${i.message}`);
    throw new KnowledgeError(`services.yaml 형식을 확인해 주세요\n${issues.join("\n")}`);
  }
  return parsed.data;
}

export const loadServices = (file: string): ServicesFile => parseServices(readFileSync(file, "utf8"));

// NEXT_PUBLIC_FIREBASE_API_KEY → FIREBASE_API_KEY 와 같거나 "_FIREBASE_API_KEY"로 끝나면 일치
const CLIENT_PREFIX = /^(?:NEXT_PUBLIC_|VITE_|REACT_APP_|EXPO_PUBLIC_|NUXT_PUBLIC_|PUBLIC_)/;
export const envNameIn = (name: string, list: string[]) => {
  const bare = name.replace(CLIENT_PREFIX, "");
  return list.some((n) => bare === n || bare.endsWith(`_${n}`));
};
