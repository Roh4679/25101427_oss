// 결과 화면·리포트가 함께 쓰는 순수 함수 (feature-tree C): 무시 반영 재채점, 수정 이력, 증거 마스킹, 요약 글, 리포트 HTML
import type { Issue, ScanResult, Category } from './types.ts';
import { score, applyProfile, WEIGHT } from './score.ts';
import { titleOf } from './catalog.ts';

export const CATEGORIES: Category[] = ['법', 'API', 'DB', '기본 보안'];
export const SEVERITY_LABEL = { critical: '치명', high: '높음', medium: '중간', low: '낮음', pass: '통과' } as const;
const RANK = { critical: 0, high: 1, medium: 2, low: 3, pass: 4 };
// 위험한 것부터, 같은 위험도면 "확실"을 "의심"보다 먼저
export const byRisk = (a: Issue, b: Issue) => RANK[a.severity] - RANK[b.severity] || Number(a.confidence === '의심') - Number(b.confidence === '의심');
export const LAW_NOTICE = '법 항목은 "위반 가능성"을 알리는 것이며 법적 판단이 아닙니다. 정확한 해석은 전문가(변호사·개인정보 보호 담당자) 확인을 권장합니다.';

// 사용자가 "오탐/무시"로 표시한 이슈를 빼고 다시 채점한 결과
export function applyIgnores(r: ScanResult, ignored: string[]) {
  const set = new Set(ignored);
  const active = r.issues.filter((i) => !set.has(i.id));
  const hidden = r.issues.filter((i) => set.has(i.id));
  const s = r.siteProfile?.length
    ? applyProfile(active, r.siteProfile)
    : { ...score(active), baseScore: score(active).score, profilePenalty: 0, gradeContext: '일반 기준' };
  return { active, hidden, ...s };
}

// 지난 검사와 비교: 사라진 이슈(고침), 새로 생긴 이슈
export function history(r: ScanResult, active: Issue[]) {
  if (!r.prevScan) return null;
  const now = new Set(active.map((i) => i.id));
  const before = new Set(r.prevScan.issueIds);
  return {
    fixed: [...before].filter((id) => !now.has(id)).map((id) => ({ id, title: titleOf(id) })),
    added: [...now].filter((id) => !before.has(id)).map((id) => ({ id, title: titleOf(id) })),
  };
}

// 감점 내역: severity별 개수와 점수. 의심·플랫폼 제한은 감점하지 않으므로 따로 센다
// 곱셈 방식이라 치명 → 높음 → 중간 → 낮음 순서로 하나씩 적용하며 줄어든 점수를 그 단계의 감점으로 본다 (감점 합 = 100 - 최종 점수)
export function breakdown(issues: Issue[]) {
  let keep = 1;
  const rows = (['critical', 'high', 'medium', 'low'] as const).map((s) => {
    const n = issues.filter((i) => i.severity === s && i.confidence === '확실' && !i.platformControlled).length;
    const before = Math.round(100 * keep);
    keep *= (1 - WEIGHT[s]) ** n;
    return { severity: s, count: n, points: before - Math.round(100 * keep) };
  });
  const exempt = issues.filter((i) => i.confidence === '의심' || i.platformControlled).length;
  return { rows, exempt };
}

export function counts(issues: Issue[]) {
  return { sure: issues.filter((i) => i.confidence === '확실').length, maybe: issues.filter((i) => i.confidence === '의심').length };
}

// ── 증거 마스킹: 이메일, IP 주소, 전화번호 ──
// 키는 검사할 때 이미 가리고 있어서(maskSecret), 여기서는 그 밖의 개인정보 모양만 가린다. 내 컴퓨터 주소(127.x, 0.0.0.0)는 그대로 둔다.
export function maskPersonal(text: string): string {
  return text
    .replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1***@$2')
    .replace(/(?<![\d.])((?:\d{1,3}\.){3})\d{1,3}(?![\d.])/g, (m, head: string) => {
      const octets = m.split('.').map(Number);
      if (octets.some((n) => n > 255) || octets[0] === 127 || octets[0] === 0) return m;
      return `${head}***`;
    })
    .replace(/(?<!\d)(01[016789])[-\s]?(\d{3,4})[-\s]?(\d{4})(?!\d)/g, '$1-****-$3');
}
export function maskResult(r: ScanResult): ScanResult {
  return { ...r, issues: r.issues.map((i) => ({ ...i, evidence: i.evidence.map(maskPersonal) })) };
}

// ── 요약 글 (복사용) ──
export function summaryText(r: ScanResult, ignored: string[] = []): string {
  const a = applyIgnores(r, ignored);
  const lines = [`[배포 전 점검 결과] ${r.target}`, `${new Date(r.scannedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false })} · ${a.grade} ${a.score}/100 · 문제 ${a.active.length}건`];
  for (const cat of CATEGORIES) {
    const list = a.active.filter((i) => i.category === cat).sort(byRisk);
    if (!list.length) continue;
    lines.push('', `■ ${cat}${cat === '법' ? ' (위반 가능성, 전문가 확인 권장)' : ''}`);
    for (const i of list) lines.push(`- [${SEVERITY_LABEL[i.severity]}${i.confidence === '의심' ? '·의심' : ''}] ${i.title} (${i.id})`);
  }
  if (r.notices?.length) lines.push('', '※ ' + r.notices.join('\n※ '));
  return lines.join('\n');
}

// ── 리포트 (Word에서 열리는 HTML, 브라우저 인쇄로 PDF도 가능) ──
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function reportHtml(r: ScanResult, ignored: string[] = []): string {
  const a = applyIgnores(r, ignored);
  const sections = CATEGORIES.map((cat) => {
    const list = a.active.filter((i) => i.category === cat).sort(byRisk);
    if (!list.length) return '';
    return `<h2>${esc(cat)}</h2>${cat === '법' ? `<p><i>${esc(LAW_NOTICE)}</i></p>` : ''}` + list.map((i) =>
      `<h3>[${SEVERITY_LABEL[i.severity]}${i.confidence === '의심' ? ' · 의심' : ''}] ${esc(i.title)} <small>(${esc(i.id)})</small></h3>` +
      `<ul>${i.evidence.map((e) => `<li><code>${esc(e)}</code></li>`).join('')}</ul><p>${esc(explain(i).lead)} ${esc(explain(i).rest)}</p>` +
      (explain(i).steps.length ? `<p><b>고치는 법</b></p><ol>${explain(i).steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '')).join('');
  }).join('');
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>점검 리포트</title></head><body style="font-family:'Malgun Gothic',sans-serif">` +
    `<h1>배포 전 점검 리포트</h1><p>대상: ${esc(r.target)}<br>시각: ${esc(new Date(r.scannedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false }))}<br>` +
    `<b>${a.grade} ${a.score}/100</b> · 문제 ${a.active.length}건</p>${sections || '<p>발견된 문제가 없습니다.</p>'}` +
    (r.notices?.length ? `<h2>검사 범위 안내</h2><ul>${r.notices.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '') + `</body></html>`;
}

// 이슈 설명을 읽기 쉽게 나눈다: 첫 문장(핵심) / 나머지 / 고치는 순서. "예시:" 문단은 화면과 리포트에서 뺀다.
export function explain(i: Issue): { lead: string; rest: string; steps: string[] } {
  const body = i.description.split('\n\n').filter((p) => !/^[^\p{L}\p{N}]*예시\s*:/u.test(p)).join(' ');
  const sentences = body.split(/(?<=[.!?])\s+/);
  const steps = (i.recommendation ?? '').split('\n').map((s) => s.replace(/^\s*(?:[①-⑩]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  return { lead: sentences[0] ?? '', rest: sentences.slice(1).join(' '), steps };
}
