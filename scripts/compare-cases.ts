// 사람(AI 검토자)이 먼저 적은 정답과 스캐너 결과를 사례별로 비교한다. 실행: npm run compare
//   맞음(TP): 정답에 있고 스캐너도 잡음   놓침(FN): 정답에 있는데 스캐너가 못 잡음
//   오탐(FP): 정답에도 "애매함"에도 없는데 스캐너가 잡음   애매함: 나와도 오탐으로 세지 않음
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { CODE_CASES } from '../demo/cases/code-cases.ts';
import { URL_CASES } from '../demo/cases/url-cases.ts';
import { runCodeScan } from '../lib/code-scan/reader.ts';
import { runUrlScan, type Getter } from '../lib/url-scan/engine.ts';
import type { ScanResult } from '../lib/types.ts';

interface Row { name: string; tp: string[]; fn: { id: string; why: string }[]; fp: { id: string; confidence: string; evidence: string }[]; maybeHit: string[]; gaps: string[]; score: number; grade: string; notices?: string[]; scoreOk: boolean | null }

function compare(r: ScanResult, c: { name: string; truth: { id: string; why: string }[]; maybe?: { id: string }[]; gaps?: string[]; expectScoreAtLeast?: number }): Row {
  const got = new Map(r.issues.map((i) => [i.id, i]));
  const truth = new Set(c.truth.map((t) => t.id));
  const maybe = new Set((c.maybe ?? []).map((m) => m.id));
  return {
    name: c.name,
    tp: c.truth.filter((t) => got.has(t.id)).map((t) => t.id),
    fn: c.truth.filter((t) => !got.has(t.id)),
    fp: [...got.values()].filter((i) => !truth.has(i.id) && !maybe.has(i.id)).map((i) => ({ id: i.id, confidence: i.confidence, evidence: i.evidence[0]?.slice(0, 150) ?? '' })),
    maybeHit: [...got.keys()].filter((id) => maybe.has(id)),
    gaps: c.gaps ?? [],
    score: r.score,
    grade: r.grade,
    notices: (r as { notices?: string[] }).notices,
    scoreOk: c.expectScoreAtLeast === undefined ? null : r.score >= c.expectScoreAtLeast,
  };
}

const rows: { kind: string; row: Row }[] = [];

for (const c of CODE_CASES) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibescan-case-'));
  try {
    for (const [rel, text] of Object.entries(c.files)) {
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    try {
      execFileSync('git', ['init', '-q', dir], { stdio: 'ignore' });
      execFileSync('git', ['-C', dir, '-c', 'core.autocrlf=false', 'add', '-A'], { stdio: 'ignore' });
    } catch { /* git이 없으면 저장소 없이 */ }
    rows.push({ kind: '코드', row: compare(await runCodeScan(dir), c) });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

for (const c of URL_CASES) {
  const getter: Getter = async (url, init) => {
    if (url.startsWith('http://') && !c.httpServes) return new Response('', { status: 301, headers: { location: url.replace('http://', 'https://') } });
    return (c.routes[new URL(url).pathname] ?? c.fallback)(init);
  };
  rows.push({ kind: 'URL', row: compare(await runUrlScan(c.target, getter, async () => c.tls ?? null, undefined, async () => null), c) });
}

// ── 출력 ──
const out: string[] = [];
let TP = 0, FN = 0, FP = 0;
for (const { kind, row } of rows) {
  TP += row.tp.length; FN += row.fn.length; FP += row.fp.length;
  out.push(`\n■ [${kind}] ${row.name}   → ${row.score}점 ${row.grade}${row.scoreOk === null ? '' : row.scoreOk ? '' : '  ⚠ 정답 기준 점수보다 낮음'}`);
  out.push(`   맞음 ${row.tp.length}  놓침 ${row.fn.length}  오탐 ${row.fp.length}  애매함에서 나옴 ${row.maybeHit.length}`);
  for (const f of row.fn) out.push(`   ✗ 놓침  ${f.id}: ${f.why}`);
  for (const f of row.fp) out.push(`   ✗ 오탐  ${f.id} (${f.confidence}): ${f.evidence}`);
  for (const g of row.gaps) out.push(`   · 규칙 없음(알려진 한계): ${g}`);
  for (const n of row.notices ?? []) out.push(`   ℹ 안내: ${n}`);
}
const precision = TP + FP === 0 ? 1 : TP / (TP + FP);
const recall = TP + FN === 0 ? 1 : TP / (TP + FN);
out.push(`\n합계: 맞음 ${TP}, 놓침 ${FN}, 오탐 ${FP}  |  정밀도(잡은 것 중 맞은 비율) ${(precision * 100).toFixed(0)}%  재현율(진짜 문제 중 잡은 비율) ${(recall * 100).toFixed(0)}%`);
console.log(out.join('\n'));
