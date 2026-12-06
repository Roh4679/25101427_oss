// 오탐/무시 표시 API: POST /api/ignore {scanId, issueId, ignored} (feature-tree C 이슈마다 오탐 신고/무시)
import { loadScan, setIgnored } from '../../../lib/store.ts';

export async function POST(req: Request) {
  // 이 컴퓨터의 파일에 기록하는 API라서, 다른 사이트의 화면이 몰래 부르지 못하게 같은 주소에서 온 요청만 받는다
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== req.headers.get('host')) return Response.json({ error: '이 화면에서만 요청할 수 있습니다.' }, { status: 403 });
  let body: { scanId?: unknown; issueId?: unknown; ignored?: unknown };
  try { body = await req.json(); } catch { return Response.json({ error: '요청 형식이 올바르지 않습니다.' }, { status: 400 }); }
  const r = typeof body.scanId === 'string' ? loadScan(body.scanId) : undefined;
  if (!r || typeof body.issueId !== 'string' || !r.issues.some((i) => i.id === body.issueId)) return Response.json({ error: '검사 결과나 이슈를 찾을 수 없습니다.' }, { status: 404 });
  return Response.json({ ignored: setIgnored(r.target, body.issueId, body.ignored !== false) });
}
