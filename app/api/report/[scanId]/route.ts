// 리포트 내려받기: GET /api/report/{scanId} → Word에서 열리는 .doc (PDF는 결과 화면의 인쇄 버튼 → "PDF로 저장")
import { loadScan, ignoredFor } from '../../../../lib/store.ts';
import { reportHtml } from '../../../../lib/report.ts';

export async function GET(_: Request, { params }: { params: Promise<{ scanId: string }> }) {
  const r = loadScan((await params).scanId);
  if (!r) return Response.json({ error: '검사 결과를 찾을 수 없습니다.' }, { status: 404 });
  return new Response(reportHtml(r, ignoredFor(r.target)), {
    headers: { 'Content-Type': 'application/msword; charset=utf-8', 'Content-Disposition': 'attachment; filename="scan-report.doc"' },
  });
}
