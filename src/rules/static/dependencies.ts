import { maxSeverity, type AuditResult, type Severity } from "../../adapters/osv.js";

// 의존성 취약점 묶음 dependency_groups (facts.md, 2026-12-05). 상위 패키지(끌어온 직접 의존성, 직접 의존성이면 자기 자신)별로 센다.
// 사실만 모은다: 판정(배포 critical·high 실패, 그 밖 확인 필요, 개발용만 참고)은 지식 베이스와 리포트가 한다.

export interface DependencyGroup {
  top: string; // 업데이트할 상위 패키지
  packages: number; // 취약점이 있는 패키지 수
  vulns: number; // 서로 다른 취약점 id 수
  severity: Severity; // 묶음 전체에서 가장 높은 심각도
  deployed: boolean; // 배포되는(개발용이 아닌) 패키지가 하나라도 있음
  deployed_severity?: Severity; // 배포되는 패키지 중 가장 높은 심각도 (없으면 개발용만)
}

export function dependencyGroups(packages: AuditResult["packages"]): DependencyGroup[] {
  const vulnerable = packages.filter((p) => p.vulns.length > 0);
  const tops = [...new Set(vulnerable.map((p) => p.via ?? p.name))].sort();
  return tops.map((top) => {
    const list = vulnerable.filter((p) => (p.via ?? p.name) === top);
    const sev = (ps: typeof list) => maxSeverity(ps.map((p) => p.severity ?? "unknown"));
    const deployed = list.filter((p) => p.scope !== "dev");
    const deployedSeverity = sev(deployed);
    return {
      top,
      packages: list.length,
      vulns: new Set(list.flatMap((p) => p.vulns)).size,
      severity: sev(list)!,
      deployed: deployed.length > 0,
      ...(deployedSeverity ? { deployed_severity: deployedSeverity } : {}),
    };
  });
}

const SEVERITY_LABEL: Record<Severity, string> = { critical: "critical(심각)", high: "high(높음)", moderate: "moderate(보통)", low: "low(낮음)", unknown: "알 수 없음" };

// 개발용만인 묶음의 참고 한 줄 (점수 제외, report.advisories)
export const devAdvisoryLine = (g: DependencyGroup) =>
  `${g.top}(개발용) 아래 ${g.packages}개 패키지, 취약점 ${g.vulns}건 (가장 높은 심각도: ${SEVERITY_LABEL[g.severity]}) → ${g.top} 업데이트`;
