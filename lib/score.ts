// 점수·등급 계산 (feature-tree 0. 점수 체계)
import { SITE_PROFILES, type Issue, type Severity, type SiteProfile } from './types.ts';

// 곱셈 방식: 확실한 문제 하나마다 "남은 점수의 일정 %"가 깎인다. 문제가 많아도 0점으로 뭉개지지 않고, 많을수록 조금씩 더 낮아진다.
// 문서 4-2절은 "치명 -30, 높음 -20, 중간 -10, 낮음 -3"을 빼는 방식을 제안했지만 서너 건이면 바로 F가 되어 일부러 바꿨다. (참고 서비스의 실제 값은 알 수 없음)
export const WEIGHT: Record<Severity, number> = { critical: 0.20, high: 0.13, medium: 0.06, low: 0.01, pass: 0 };
const counted = (i: Issue) => i.confidence !== '의심' && !i.platformControlled; // "의심"과 플랫폼 제한 이슈는 화면에만 보여 주고 감점하지 않는다

export function grade(score: number): string {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

export function score(issues: Issue[]): { score: number; grade: string } {
  const s = Math.round(100 * issues.filter(counted).reduce((keep, i) => keep * (1 - WEIGHT[i.severity]), 1));
  return { score: s, grade: grade(s) };
}

// ── 서비스 유형(siteProfile) 가중 (문서 4-3절 [추정] 제안을 따름) ──
// 유형을 고르면 그 유형에서 특히 위험한 이슈의 감점을 배수로 키운다 (곱셈 방식에서는 "남기는 비율"을 배수만큼 거듭제곱). 배수는 문서의 제안값이고 참고 서비스의 실제 값은 알 수 없다.
const PROFILE_RULES: Record<SiteProfile, { label: string; match?: RegExp; mult?: number; extraPercent?: number }> = {
  personal_data: { label: '개인정보', match: /^(LAW-|CODE-PII-|CODE-PW-)/, mult: 1.5 }, // 문서에 없는 규칙(신규): 개인정보를 받으면 법·개인정보 이슈를 무겁게
  sensitive_data: { label: '민감정보', match: /^(SSL-|HDR-001)/, mult: 2 },
  financial: { label: '금융정보', match: /^(SSL-|HDR-001)/, mult: 2 },
  auth: { label: '로그인', match: /^(CKI-|SEC-RATELIMIT-|HDR-001)/, mult: 1.5 },
  file_upload: { label: '파일업로드', match: /^HDR-003/, mult: 1.5 },
  public_sector: { label: '공공·ISMS-P', extraPercent: 10 },
};
export const PROFILE_LABEL = (p: SiteProfile) => PROFILE_RULES[p].label;

// 같은 이슈에 여러 유형이 걸리면 가장 큰 배수 하나만 쓴다 (겹쳐서 곱하지 않음)
export function applyProfile(issues: Issue[], profiles: SiteProfile[]): { baseScore: number; profilePenalty: number; score: number; grade: string; gradeContext: string } {
  const base = score(issues).score;
  let keep = 1;
  for (const i of issues.filter(counted)) {
    const mult = Math.max(1, ...profiles.map((p) => (PROFILE_RULES[p].match?.test(i.id) ? PROFILE_RULES[p].mult ?? 1 : 1)));
    keep *= (1 - WEIGHT[i.severity]) ** mult;
  }
  const pct = profiles.reduce((s, p) => s + (PROFILE_RULES[p].extraPercent ?? 0), 0);
  keep *= Math.max(0, 1 - pct / 100); // 공공·ISMS-P: 최종 점수를 추가로 pct% 낮춤
  const final = Math.min(base, Math.round(100 * keep));
  return {
    baseScore: base, profilePenalty: base - final, score: final, grade: grade(final),
    gradeContext: profiles.length ? `서비스 유형 기준: ${profiles.map(PROFILE_LABEL).join(', ')}` : '일반 기준',
  };
}

// 요청에서 온 값 중 알려진 유형만 남김 (그 밖의 값은 버림)
export const parseProfiles = (v: unknown): SiteProfile[] => (Array.isArray(v) ? SITE_PROFILES.filter((p) => v.includes(p)) : []);

// 검사 결과에 서비스 유형 가중을 적용한다. 유형을 안 골랐으면 그대로 둔다.
export function withProfile<T extends { issues: Issue[]; score: number; grade: string }>(result: T, profiles: SiteProfile[]): T & { siteProfile?: SiteProfile[]; baseScore?: number; profilePenalty?: number; gradeContext?: string } {
  if (!profiles.length) return result;
  return { ...result, ...applyProfile(result.issues, profiles), siteProfile: profiles };
}
