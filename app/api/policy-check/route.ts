// 처리방침 진단 API: POST /api/policy-check {text, options, model} (feature-tree S)
// 받는 것은 처리방침 글과 점검 조건뿐이다 (코드, 스캔 결과는 받지 않음). API 키는 사용자가 헤더(x-anthropic-key)로 보내거나
// 환경 변수 ANTHROPIC_API_KEY에 둔 것을 쓴다. 키와 처리방침 원문은 파일에 저장하지 않고 로그에도 남기지 않는다.
import { DEFAULT_OPTIONS, type PolicyOptions } from '../../../lib/policy/checklist.ts';
import { diagnose, rateLimited } from '../../../lib/policy/diagnose.ts';
import { claudeCall, explainLlmError, isKnownModel, DEFAULT_MODEL } from '../../../lib/policy/llm.ts';

const bool = (v: unknown) => v === true;
function parseOptions(v: unknown): PolicyOptions {
  const o = (v ?? {}) as Record<string, unknown>;
  return {
    orgType: o.orgType === 'public' || o.orgType === 'nonprofit' ? o.orgType : DEFAULT_OPTIONS.orgType,
    thirdParty: bool(o.thirdParty), overseas: bool(o.overseas), under14: bool(o.under14),
  };
}

export async function POST(req: Request) {
  // 내 키로 비용이 드는 API라서, 다른 사이트의 화면이 몰래 부르지 못하게 같은 주소에서 온 요청만 받는다
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== req.headers.get('host')) return Response.json({ error: '이 화면에서만 요청할 수 있습니다.' }, { status: 403 });

  let body: { text?: unknown; options?: unknown; model?: unknown };
  try { body = await req.json(); } catch { return Response.json({ error: '요청 형식이 올바르지 않습니다.' }, { status: 400 }); }
  if (typeof body.text !== 'string') return Response.json({ error: '처리방침 글을 붙여 넣어 주세요.' }, { status: 400 });

  const apiKey = req.headers.get('x-anthropic-key')?.trim() || process.env.ANTHROPIC_API_KEY || '';
  if (!apiKey) return Response.json({ error: 'API 키가 없습니다. 키를 입력하거나, 아래의 "내 AI에 붙여 넣기" 방법을 쓰세요.', needsKey: true }, { status: 401 });
  const model = isKnownModel(body.model) ? body.model : DEFAULT_MODEL;

  if (rateLimited()) return Response.json({ error: '10분에 10번까지만 진단할 수 있습니다. 잠시 뒤에 다시 시도해 주세요.' }, { status: 429 });
  try {
    const { result, cached } = await diagnose(body.text, parseOptions(body.options), model, claudeCall(apiKey, model));
    return Response.json({ ...result, cached });
  } catch (e) {
    const { status, message } = explainLlmError(e);
    return Response.json({ error: message }, { status });
  }
}
