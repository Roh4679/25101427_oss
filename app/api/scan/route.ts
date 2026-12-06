// URL 스캔 API: POST /api/scan {url, ownerConfirmed, agreedTerms, siteProfile?} → {scanId} (feature-tree A 입구)
import { normalizeTarget, runUrlScan, NeedsVerifyError } from '../../../lib/url-scan/engine.ts';
import { saveScan } from '../../../lib/store.ts';
import { isVerified } from '../../../lib/owner.ts';
import { parseProfiles, withProfile } from '../../../lib/score.ts';

export async function POST(req: Request) {
  // 검사를 시키는 API라서, 다른 사이트의 화면이 몰래 부르지 못하게 같은 주소에서 온 요청만 받는다
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== req.headers.get('host')) {
    return Response.json({ error: '이 화면에서만 요청할 수 있습니다.' }, { status: 403 });
  }

  let target: string;
  let profiles: ReturnType<typeof parseProfiles>;
  try {
    const body = await req.json();
    // 동의 체크 (문서 3-1절): 내 사이트이거나 검사 허락을 받았다는 것, 결과가 참고용이라는 것
    if (body?.ownerConfirmed !== true || body?.agreedTerms !== true) {
      return Response.json({ error: '동의 항목 두 개를 모두 체크해 주세요.' }, { status: 400 });
    }
    profiles = parseProfiles(body?.siteProfile);
    target = normalizeTarget(body?.url, isVerified);
  } catch (e) {
    if (e instanceof NeedsVerifyError) return Response.json({ error: e.message, needsVerify: true, host: e.host }, { status: 403 });
    const message = e instanceof SyntaxError ? '요청 형식이 올바르지 않습니다.' : (e as Error).message;
    return Response.json({ error: message }, { status: 400 });
  }

  try {
    const result = saveScan(withProfile(await runUrlScan(target), profiles));
    return Response.json({ scanId: result.scanId });
  } catch {
    return Response.json(
      { error: `사이트에 연결할 수 없습니다: ${target} (사이트가 켜져 있는지 확인해 주세요)` },
      { status: 502 },
    );
  }
}
