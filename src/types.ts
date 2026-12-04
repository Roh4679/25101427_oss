// 3계층이 주고받는 타입. 명세: docs/spec/facts.md, docs/spec/report-schema.md

export type Loc = { file: string; line: number };

export interface PageRoute {
  path: string;
  file?: string;
  external?: string;
  source: "file-route" | "code-route" | "footer-link" | "config" | "live";
  kind?: "privacy" | "terms" | "refund";
  link_text?: string;
  title?: string;
  text?: string;
  http_status?: number; // --live에서 연 페이지만: 최종 응답 코드 (실패·시간 초과는 0)
  final_url?: string;
  login_redirect?: boolean;
  same_as_start?: boolean; // 시작 페이지와 본문이 같음 (SPA가 없는 주소에 돌려주는 기본 화면)
}

export interface Fact {
  key: string;
  value: unknown;
  location?: { file?: string; line?: number; url?: string };
}

export interface SourceFile {
  path: string; // 프로젝트 루트 기준, `/` 구분자
  content?: string; // 텍스트 파일만 읽는다
}

export interface ScanContext {
  root: string;
  files: SourceFile[];
  mode: "static" | "live";
}

// 탐지 규칙은 사실만 반환한다. 판단·점수는 넣지 않는다.
export interface Detector {
  id: string;
  detect(ctx: ScanContext): Fact[];
}

export type Category = "security" | "privacy" | "commerce" | "advertising" | "accessibility" | "ux";
export type Status = "pass" | "partial" | "needs_review" | "fail" | "na";
export type Verdict = "ready" | "ready_with_fixes" | "needs_work" | "blocked" | "reference";
export type Grade = "critical" | "high" | "medium" | "low";
export type Factors = { L: number; I: number; P: number };

export interface Finding {
  location?: { file?: string; line?: number; url?: string }; // 있어서 문제
  detail?: string; // 위치 옆에 보일 내용 (예: OPENAI_API_KEY=sk-p****)
  searched?: { routes: number; footer: string[]; texts: number }; // 없어서 문제 (report-schema.md 5장)
  message: string;
  fix: string;
  aiPrompt?: string;
  legalBasis?: string;
  policyTodo?: { from: string; item: string }[];
}

export interface Result {
  id: string;
  category: Category;
  check: "auto" | "semi";
  status: Status;
  score: number | null;
  factors: Factors;
  risk: number;
  grade: Grade;
  weight: number;
  mitigated: boolean;
  confirmed: boolean;
  naReason?: "trigger" | "disabled" | "mode" | "dependency" | "audience";
  message?: string;
  fix?: string;
  principle?: {
    law: string;
    article: string;
    source: string | null;
    verified_at: string | null;
    references?: { candidate: string; basis: string; note?: string }[];
  };
  technicalReference?: { name: string; item: string }[];
  configPage?: { url: string; verified: boolean; httpStatus?: number };
  findings: Finding[];
}

export interface ScoreSummary {
  total: number;
  verdict: Verdict;
  blockers: string[];
  categories: Record<Category, number | null>;
}

export interface ChecklistAnswer {
  id: string;
  question: string;
  answer: "yes" | "no" | "skip";
  answered_at: string;
}

export interface Report {
  schemaVersion: 1;
  tool: { name: "vibe-signoff"; version: string };
  // entry: 위치 없는 결과를 붙일 대표 파일 (SARIF). apps: 찾은 앱 폴더 ("" = 검사 대상 루트, 2026-12-05)
  project: { name: string; framework: string; entry?: string; apps?: { dir: string; framework: string }[] };
  banners?: string[]; // 리포트 맨 위에 보일 경고 (앱 여러 개를 합친 판정 등)
  options: { audience?: "public" | "internal"; mode: "static" | "live"; liveUrl?: string; livePages?: number; session?: true; network: boolean; region: "kr" | "global"; osv?: { queried: number } };
  score: ScoreSummary;
  results: Result[];
  unsupported?: { name: string; kind: string }[]; // 지원 범위 밖 유형 (있으면 판정은 참고용)
  checklist?: ChecklistAnswer[]; // 수동 체크리스트 답 (signoff.checklist.json, 점수 제외)
  // 참고 (판정·점수 제외): axe 모범 사례 규칙, 개발용 의존성 취약점 묶음 (kind: dependency, 2026-12-05)
  advisories?: { kind?: "axe" | "dependency"; rule: string; count: number; targets: string[]; url: string; message?: string }[];
  // 취약점이 있는 패키지 전체와 취약점 id별 심각도 (JSON에만, 터미널·마크다운·HTML에는 상위 패키지별 한 줄만)
  dependencies?: { name: string; version: string; relation?: string; scope?: string; via?: string; severity?: string; details: { id: string; severity: string }[] }[];
  notes?: string[]; // 검사 범위 안내 (판정과 무관) // 참고(모범 사례): 판정에 넣지 않는 axe 규칙
  knowledge: { unverified: string[] }; // 적용된 의무 중 조문 미확인 id
  disclaimer: string;
}
