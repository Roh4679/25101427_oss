// 결과 저장·조회 (feature-tree 0. 저장). 사용자 컴퓨터의 data/ 폴더에 JSON 파일로 둔다.
import fs from 'node:fs';
import path from 'node:path';
import type { ScanResult } from './types.ts';
import { maskResult } from './report.ts';

const DIR = path.join(process.cwd(), 'data');
const ID = /^[0-9a-f-]{36}$/; // scanId는 UUID만 허용 (파일 경로 조작 방지)

// ponytail: 매번 data/ 전체를 읽어 직전 스캔을 찾음. 결과가 수천 개로 늘면 대상별 색인 파일로 바꿀 것
function latestFor(target: string): ScanResult | undefined {
  if (!fs.existsSync(DIR)) return undefined;
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as ScanResult)
    .filter((r) => r.target === target)
    .sort((a, b) => b.scannedAt.localeCompare(a.scannedAt))[0];
}

export function saveScan(raw: ScanResult): ScanResult {
  const result = maskResult(raw); // 이메일·IP·전화번호는 저장하기 전에 가린다
  const prev = latestFor(result.target);
  if (prev) {
    result.prevScan = {
      scanId: prev.scanId,
      score: prev.score,
      grade: prev.grade,
      issueIds: prev.issues.map((i) => i.id),
    };
  }
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, `${result.scanId}.json`), JSON.stringify(result, null, 2));
  return result;
}

export function loadScan(scanId: string): ScanResult | undefined {
  if (!ID.test(scanId)) return undefined;
  const file = path.join(DIR, `${scanId}.json`);
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as ScanResult;
}

// ── 오탐/무시 표시: 대상(주소·폴더)별로 "이 이슈는 무시"를 기억한다. data/state/ignores.json (결과 JSON과 섞이지 않게 하위 폴더) ──
const IGN = path.join(DIR, 'state', 'ignores.json');
const readIgnores = (): Record<string, string[]> => (fs.existsSync(IGN) ? JSON.parse(fs.readFileSync(IGN, 'utf8')) : {});
export const ignoredFor = (target: string): string[] => readIgnores()[target] ?? [];
export function setIgnored(target: string, issueId: string, ignored: boolean): string[] {
  const all = readIgnores();
  const set = new Set(all[target] ?? []);
  if (ignored) set.add(issueId); else set.delete(issueId);
  all[target] = [...set];
  fs.mkdirSync(path.dirname(IGN), { recursive: true });
  fs.writeFileSync(IGN, JSON.stringify(all, null, 2));
  return all[target];
}
