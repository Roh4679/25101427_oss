// 소유권 확인 API: POST /api/verify {url, action: 'start' | 'check'} (feature-tree A-1)
//   start → 토큰과 안내(DNS TXT 값, 파일 주소)를 돌려줌 / check → DNS·파일을 실제로 확인하고 통과하면 그 주소를 검사 가능으로 기록
import { startVerification, checkOwnership, isPublicHostname } from '../../../lib/owner.ts';

export async function POST(req: Request) {
  // 바깥으로 요청을 보내고 파일에 기록하는 API라서, 같은 주소의 화면에서 온 요청만 받는다
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== req.headers.get('host')) return Response.json({ error: '이 화면에서만 요청할 수 있습니다.' }, { status: 403 });
  let body: { url?: unknown; action?: unknown };
  try { body = await req.json(); } catch { return Response.json({ error: '요청 형식이 올바르지 않습니다.' }, { status: 400 }); }
  let host: string;
  try {
    const raw = String(body.url ?? '').trim();
    host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch { return Response.json({ error: '주소 형식이 올바르지 않습니다.' }, { status: 400 }); }
  if (!isPublicHostname(host)) return Response.json({ error: '도메인 이름만 확인할 수 있습니다 (IP 주소, 내부망 주소는 불가).' }, { status: 400 });

  if (body.action === 'check') {
    startVerification(host); // 토큰이 없으면 만들어 둠 (이미 있으면 그대로)
    const method = await checkOwnership(host);
    return Response.json(method ? { verified: true, method } : { verified: false, error: 'TXT 레코드나 파일에서 토큰을 찾지 못했습니다. DNS 반영에는 몇 분이 걸릴 수 있습니다.' });
  }
  return Response.json({ host, ...startVerification(host) });
}
