// 모든 검사 모듈이 같은 모양으로 결과를 내도록 정한 형식 (feature-tree 0. 이슈 객체 스키마)

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'pass';
export type Category = '법' | 'API' | 'DB' | '기본 보안';
// 확실: 증거가 분명함 / 의심: 오탐일 수 있음 (점수에서 감점하지 않음)
export type Confidence = '확실' | '의심';

export interface Issue {
  id: string; // 예: "HDR-001"
  title: string;
  category: Category;
  severity: Severity;
  confidence: Confidence;
  evidence: string[]; // 어디서 무엇을 봤는지
  description: string;
  recommendation?: string;
  fixPrompt?: string; // AI에게 붙여 넣을 수정 요청 문장
  verifyCmd?: string; // 고친 뒤 확인하는 명령
  ismsRef?: string;
  pipaRef?: string;
  owaspRef?: string;
  mitreRef?: string;
  detectionLikelihood?: 'high' | 'medium' | 'low';
  platformControlled?: boolean; // 호스팅 플랫폼 때문에 사용자가 못 고침 → 점수 제외
}

export const SITE_PROFILES = ['personal_data', 'sensitive_data', 'financial', 'auth', 'file_upload', 'public_sector'] as const;
export type SiteProfile = (typeof SITE_PROFILES)[number];

export interface PlatformInfo {
  id: string;
  name: string;
  fixable: boolean; // 설정 파일로 응답 헤더를 바꿀 수 있는지
  guide: string;
}

export interface ScanResult {
  scanId: string;
  kind: 'url' | 'code';
  target: string;
  scannedAt: string; // ISO 시각
  score: number;
  grade: string;
  issues: Issue[];
  errors: string[]; // 실패한 검사 모듈의 오류 (숨기지 않고 보여 줌)
  notices?: string[]; // 검사 한계 안내 (오류는 아니지만 "이 부분은 못 봤다"를 알려 줌: 지원하지 않는 언어 등)
  platform?: PlatformInfo; // 감지된 호스팅 플랫폼 (URL 스캔)
  // 서비스 유형(siteProfile)을 골랐을 때만: score·grade는 가중 후 최종 값이고 baseScore는 가중 전 값
  siteProfile?: SiteProfile[];
  baseScore?: number;
  profilePenalty?: number;
  gradeContext?: string;
  prevScan?: { scanId: string; score: number; grade: string; issueIds: string[] };
}
