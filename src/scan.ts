import { type DependencyGroup, dependencyGroups, devAdvisoryLine } from "./rules/static/dependencies.js";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import type { Config } from "./config.js";
import { evaluate } from "./knowledge/evaluate.js";
import { loadKnowledge } from "./knowledge/loader.js";
import { ARTICLE_TODO, type Obligation } from "./knowledge/schema.js";
import { loadLabels, type Labels } from "./knowledge/labels.js";
import { loadServices, type EnvNames, type SecretDetection, type Service } from "./knowledge/services.js";
import { collectFiles } from "./scanner/files.js";
import { projectDetector, readPackageJson } from "./scanner/project.js";
import { paymentsDetector, platformsDetector, servicesDetector } from "./scanner/services.js";
import { contentDetector } from "./rules/static/content.js";
import { authDetector } from "./rules/static/auth.js";
import type { AuditResult } from "./adapters/osv.js";
import { CHECKLIST_FILE, loadChecklist, readAnswers, type ChecklistItem } from "./checklist/index.js";
import { join } from "node:path";
import { routesDetector } from "./scanner/routes/index.js";
import { formsDetector } from "./rules/static/forms.js";
import { imagesDetector } from "./rules/static/images.js";
import { scriptsDetector } from "./rules/static/scripts.js";
import { textDetector } from "./rules/static/text.js";
import { authzDetector } from "./rules/static/authz.js";
import { userContentDetector } from "./rules/static/user-content.js";
import { databaseDetector } from "./rules/static/database.js";
import { patternsDetector } from "./rules/static/patterns.js";
import { secretsDetector } from "./rules/static/secrets.js";
import { readGit } from "./adapters/git.js";
import { gitignoreMatcher } from "./scanner/gitignore.js";
import { cookieMatcher } from "./knowledge/services.js";
import type { CrawlSkip, LiveResult } from "./rules/live/crawl.js";
import { liveFacts, type AxeRules } from "./rules/live/facts.js";
import { summarize } from "./score/index.js";
import { buildResults } from "./score/results.js";
import type { Fact, Report, Result } from "./types.js";

export const DISCLAIMER =
  "이 결과는 자동으로 확인 가능한 항목의 통과 여부이며, 법률 자문이 아니고 법적·보안적 완전성을 보장하지 않습니다.";

export const TOOL_VERSION = (
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }
).version;

const KNOWLEDGE_DIR = fileURLToPath(new URL("../knowledge/kr/", import.meta.url));

export interface Knowledge {
  obligations: Obligation[];
  services: Service[];
  payments: Service[];
  unsupported: (Service & { kind: string })[];
  auth: Service[];
  authCalls: string[];
  authChecks: string[]; // 로그인 상태 확인 호출 (약한 신호)
  envNames: EnvNames;
  trackingCookies: string[];
  axeRules: AxeRules;
  crawlSkip: CrawlSkip; // --live에서 방문하지 않을 링크
  userContent: string[]; // 사용자 게시물을 추가하는 호출
  secretDetection: SecretDetection; // 키 탐지 엔트로피 기준·맥락 낱말
  labels: Labels;
  checklist: ChecklistItem[];
}

export const loadDefaultKnowledge = (): Knowledge => {
  const { services, payments, unsupported, auth, auth_calls, auth_checks, env_names, tracking_cookies, axe_rules, crawl_skip, user_content, secret_detection } = loadServices(`${KNOWLEDGE_DIR}services.yaml`);
  return {
    obligations: loadKnowledge(KNOWLEDGE_DIR),
    services,
    payments,
    unsupported,
    auth,
    authCalls: auth_calls,
    authChecks: auth_checks,
    envNames: env_names,
    trackingCookies: tracking_cookies,
    axeRules: axe_rules,
    crawlSkip: crawl_skip,
    userContent: user_content,
    secretDetection: secret_detection,
    labels: loadLabels(`${KNOWLEDGE_DIR}labels.yaml`),
    checklist: loadChecklist(`${KNOWLEDGE_DIR}checklist.yaml`),
  };
};
// 위치 없는 결과(없어서 문제)를 붙일 대표 파일 (SARIF: GitHub는 결과마다 파일 위치가 있어야 보여 준다)
const entryFile = (files: { path: string }[]) => ["package.json", "index.html", "pubspec.yaml"].find((p) => files.some((f) => f.path === p));

// 적용된(N/A가 아닌) 의무 중 조문을 사람이 아직 확인하지 않은 것
export const unverifiedArticles = (results: Result[]) =>
  results.filter((r) => r.status !== "na" && r.principle?.article === ARTICLE_TODO).map((r) => r.id);

export interface ScanOptions {
  network: boolean;
  region: "kr" | "global";
}

export interface ScanOutput {
  facts: Fact[];
  report: Report;
  warnings: string[];
}

// 사실 수집 → 지식 베이스 평가 → 점수. 사용자 프로젝트의 코드는 읽기만 하고 실행하지 않는다.
// 브라우저·네트워크가 필요한 입력 (cli.ts가 미리 모아 넘긴다)
export interface ScanInputs {
  live?: LiveResult; // --live 크롤 결과. 없으면 정적 모드
  audit?: AuditResult; // OSV 조회 결과. --no-network면 없음
}

export function scan(root: string, config: Config, options: ScanOptions, kb: Knowledge = loadDefaultKnowledge(), inputs: ScanInputs = {}): ScanOutput {
  const { live, audit } = inputs;
  const mode = live ? ("live" as const) : ("static" as const);
  const rendered = live ? liveFacts(live, cookieMatcher(kb.trackingCookies), kb.axeRules) : undefined;
  const files = collectFiles(root, config.ignorePaths);
  const ctx = { root, files, mode };
  // git 추적·무시 정보: git이 있으면 git으로, 없으면 .gitignore를 직접 해석한다
  const git = readGit(root, files.map((f) => f.path));
  const ignoredSet = git ? new Set(git.ignored) : undefined;
  const ignored = ignoredSet ? (p: string) => ignoredSet.has(p) : gitignoreMatcher(files);
  const gitFacts: Fact[] = [
    ...(git ? [{ key: "git_tracked", value: git.tracked }] : []),
    { key: "gitignored", value: files.map((f) => f.path).filter(ignored) },
  ];

  const detectors = [
    projectDetector, servicesDetector(kb.services), paymentsDetector(kb.payments), platformsDetector(kb.unsupported), authDetector(kb.auth, kb.authCalls, kb.authChecks), contentDetector, routesDetector(config, rendered?.pages, live && new URL(live.startUrl).origin), textDetector, formsDetector(kb.authCalls), scriptsDetector, imagesDetector,
    secretsDetector({ tracked: git?.tracked, ignored }, kb.envNames, kb.secretDetection, config.allowSecrets), databaseDetector, authzDetector, patternsDetector, userContentDetector(kb.userContent),
  ];
  const facts = [{ key: "region", value: options.region }, ...gitFacts, ...detectors.flatMap((d) => d.detect(ctx))];

  // OSV 조회 결과: 조회한 패키지 전부 (취약점 없으면 vulns: []). --no-network면 Fact를 만들지 않는다 → N/A
  if (audit) facts.push({ key: "dependency_audit", value: audit.packages }, { key: "dependency_groups", value: dependencyGroups(audit.packages) });
  if (rendered) {
    // 렌더링 본문은 정적 텍스트에 더한다 (대체하지 않는다, facts.md 4.1)
    const allText = facts.find((f) => f.key === "all_text")!;
    allText.value = [...(allText.value as unknown[]), ...rendered.texts];
    facts.push(...rendered.facts);
    if (live?.session) facts.push({ key: "live_session", value: true });
  }
  const factMap = new Map(facts.map((f) => [f.key, f.value]));
  const evals = new Map(kb.obligations.map((o) => [o.id, evaluate(o, factMap, mode, kb.labels)]));
  const { results, warnings } = buildResults(kb.obligations, evals, config, mode);
  for (const p of live?.pages ?? []) for (const e of p.errors ?? []) warnings.push(`렌더링 검사(${e.check})를 실행하지 못했습니다: ${p.url} (${e.message}). 그 항목은 확인 필요로 표시합니다.`);

  // 참고(모범 사례): WCAG A·AA가 아닌 axe 규칙. 법적 근거를 단 의무의 판정에는 넣지 않는다
  const advisories: NonNullable<Report["advisories"]> = ((factMap.get("axe_violations") as { id: string; nodes: number; targets: string[]; url: string; level?: string }[] | undefined) ?? [])
    .filter((v) => v.level === "best-practice")
    .map((v) => ({ kind: "axe" as const, rule: v.id, count: v.nodes, targets: v.targets, url: v.url }));
  // 개발용 의존성만인 취약점 묶음: 점수에서 빼고 참고로 한 줄 (사용자 결정 2026-12-05)
  for (const g of ((factMap.get("dependency_groups") as DependencyGroup[] | undefined) ?? []).filter((x) => !x.deployed))
    advisories.push({ kind: "dependency", rule: g.top, count: g.vulns, targets: [], url: "https://osv.dev", message: devAdvisoryLine(g) });
  const vulnerable = (audit?.packages ?? []).filter((p) => p.vulns.length > 0);
  // --live로 1페이지만 방문했는데 해시 라우팅 흔적이 있으면: 코드에서 조합한 해시 주소(`#/${name}`)는 정적으로 못 찾는다
  const notes: string[] = [];
  const allCode = files.filter((f) => /\.(?:[cm]?[jt]sx?|vue|svelte|html?)$/.test(f.path) && f.content !== undefined);
  const usesHash = allCode.some((f) => /location\.hash|["'`]#!?\//.test(f.content!));
  if (live && live.pages.length === 1 && usesHash)
    notes.push(
      '해시 라우팅(#/)을 쓰는 것 같은데 화면을 1개만 방문했습니다. 다른 화면을 찾지 못했다면 signoff.config.json의 pages.visit에 해시 주소를 직접 적으세요 (예: "pages": { "visit": ["/#/plan", "/#/rates"] }).',
    );
  if (live?.session)
    notes.push(
      "저장한 로그인 세션으로 검사했습니다 (vibe-signoff login). 실제 사용자 데이터가 바뀌지 않도록 테스트 계정·스테이징 환경을 권장합니다. 로그인 화면의 글자는 리포트에 인용하지 않습니다.",
    );
  const skipped = live?.skipped ?? [];
  if (skipped.length > 0) {
    const shown = skipped.slice(0, 5).map((u) => new URL(u).pathname + (/^#!?\//.test(new URL(u).hash) ? new URL(u).hash : ""));
    notes.push(`로그아웃·삭제·결제처럼 열기만 해도 실행될 수 있는 링크 ${skipped.length}개는 방문하지 않았습니다: ${shown.join(", ")}${skipped.length > 5 ? " 등" : ""}.`);
  }
  // 키 탐지 예외 처리 건수: 예외 남용을 리뷰에서 알아볼 수 있게 항상 리포트에 남긴다
  const ignoredKeys = (factMap.get("secrets_ignored") as { via: string }[] | undefined) ?? [];
  if (ignoredKeys.length > 0) {
    const by = (v: string) => ignoredKeys.filter((k) => k.via === v).length;
    notes.push(`키 탐지 예외 처리 ${ignoredKeys.length}건 (주석 ${by("comment")}건, 설정 ${by("config")}건). 예외가 맞는지 함께 검토하세요.`);
  }
  // 하위 폴더 앱 (apps.ts): 화면 앱이 여러 개면 합쳐서 판정했다고 맨 위에 경고, 하나도 없으면 하위 폴더 지정 안내
  const apps = (factMap.get("apps") as { dir: string; framework: string }[] | undefined) ?? [];
  const screens = apps.filter((a) => a.framework !== "unknown");
  const banners: string[] = [];
  // 내부용 설정: 검사하지 않은 개인정보·약관 의무 수를 맨 위에 (설정 하나로 조용히 사라지지 않게, 사용자 결정 2026-12-05)
  if (config.audience === "internal")
    banners.push(`내부용으로 설정됨 — 개인정보·약관 의무 ${results.filter((r) => r.naReason === "audience").length}개를 검사하지 않았습니다 (signoff.config.json audience: "internal"). 일반 사용자가 쓰는 서비스라면 이 설정을 지우세요.`);
  if (screens.length >= 2)
    banners.push(`앱 ${screens.length}개를 합쳐서 판정했습니다. 정확한 판정은 앱 폴더를 각각 지정하세요 (${screens.map((a) => `${a.dir || "."}/`).join(", ")}).`);
  if (screens.length === 0 && String(factMap.get("framework") ?? "unknown") === "unknown" && !((factMap.get("unsupported_platforms") as unknown[] | undefined) ?? []).length)
    notes.push("앱(package.json이 있는 화면 프레임워크)을 찾지 못했습니다. 앱이 하위 폴더에 있다면 그 폴더를 직접 지정해 보세요 (예: vibe-signoff scan web).");
  // 수동 체크리스트 답 (있으면 참고용으로 붙인다, 점수 제외)
  const checklist = readAnswers(join(root, CHECKLIST_FILE), kb.checklist, (m) => warnings.push(m));
  const unsupported = ((factMap.get("unsupported_platforms") as { name: string; kind: string }[] | undefined) ?? []).map(({ name, kind }) => ({ name, kind }));
  const report: Report = {
    schemaVersion: 1,
    tool: { name: "vibe-signoff", version: TOOL_VERSION },
    project: {
      name: readPackageJson(files)?.name ?? basename(root),
      framework: String(factMap.get("framework") ?? "unknown"),
      ...(entryFile(files) ? { entry: entryFile(files) } : {}),
      ...(apps.length > 0 ? { apps } : {}),
    },
    ...(banners.length > 0 ? { banners } : {}),
    options: {
      ...(config.audience ? { audience: config.audience } : {}),
      mode,
      ...(live ? { liveUrl: live.startUrl, livePages: live.pages.length } : {}),
      ...(live?.session ? { session: true as const } : {}),
      network: options.network,
      region: options.region,
      ...(audit ? { osv: { queried: audit.queried } } : {}),
    },
    score: summarize(results, unsupported.length > 0),
    ...(unsupported.length > 0 ? { unsupported } : {}),
    ...(checklist ? { checklist } : {}),
    ...(advisories.length > 0 ? { advisories } : {}),
    ...(vulnerable.length > 0
      ? { dependencies: vulnerable.map(({ name, version, relation, scope, via, severity, details }) => ({ name, version, ...(relation ? { relation } : {}), ...(scope ? { scope } : {}), ...(via ? { via } : {}), ...(severity ? { severity } : {}), details: details ?? [] })) }
      : {}),
    ...(notes.length > 0 ? { notes } : {}),
    results,
    knowledge: { unverified: unverifiedArticles(results) },
    disclaimer: DISCLAIMER,
  };
  return { facts, report, warnings };
}
