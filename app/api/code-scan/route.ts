// 코드 스캔 API: POST /api/code-scan {path} → {scanId} (feature-tree B 입구)
import { normalizeFolder, runCodeScan } from '../../../lib/code-scan/reader.ts';
import { saveScan } from '../../../lib/store.ts';
import { parseProfiles, withProfile } from '../../../lib/score.ts';

export async function POST(req: Request) {
  // 내 컴퓨터의 폴더를 읽는 API라서, 다른 사이트의 화면이 몰래 부르지 못하게 같은 주소에서 온 요청만 받는다
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== req.headers.get('host')) {
    return Response.json({ error: '이 화면에서만 요청할 수 있습니다.' }, { status: 403 });
  }

  let dir: string;
  let profiles: ReturnType<typeof parseProfiles>;
  try {
    const body = await req.json();
    profiles = parseProfiles(body?.siteProfile);
    dir = await normalizeFolder(body?.path);
  } catch (e) {
    const message = e instanceof SyntaxError ? '요청 형식이 올바르지 않습니다.' : (e as Error).message;
    return Response.json({ error: message }, { status: 400 });
  }

  const result = saveScan(withProfile(await runCodeScan(dir), profiles));
  return Response.json({ scanId: result.scanId });
}
