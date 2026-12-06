// Claude 호출 (사용자가 넣은 API 키로, 처리방침 글만 보낸다). feature-tree S / A-5 LLM 1번
import Anthropic from '@anthropic-ai/sdk';
import { RESPONSE_SCHEMA } from './checklist.ts';
import type { LlmCall } from './diagnose.ts';

// 사용자가 고를 수 있는 모델. 값싼 것일수록 한 번에 드는 비용이 적다 (처리방침 1개 진단 ≈ 입력 약 5천 토큰 + 출력 약 4천 토큰)
export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (가장 정확, 비쌈)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (균형)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (빠르고 저렴)' },
] as const;
export const DEFAULT_MODEL = MODELS[0].id;
export const isKnownModel = (m: unknown): m is (typeof MODELS)[number]['id'] => MODELS.some((x) => x.id === m);

// 오류를 사용자에게 보여 줄 한국어 문장으로 바꾼다. 키 값은 절대 메시지에 넣지 않는다.
export function explainLlmError(e: unknown): { status: number; message: string } {
  if (e instanceof Anthropic.AuthenticationError) return { status: 401, message: 'API 키가 올바르지 않습니다. 키를 다시 확인해 주세요.' };
  if (e instanceof Anthropic.PermissionDeniedError) return { status: 403, message: '이 키로는 이 모델을 쓸 수 없습니다. 다른 모델을 골라 보세요.' };
  if (e instanceof Anthropic.RateLimitError) return { status: 429, message: 'Anthropic 쪽 요청 한도에 걸렸습니다. 잠시 뒤에 다시 시도해 주세요.' };
  if (e instanceof Anthropic.BadRequestError && /credit|balance/i.test(String(e.message))) return { status: 402, message: 'API 크레딧(잔액)이 부족합니다. Anthropic 콘솔에서 충전해 주세요.' };
  if (e instanceof Anthropic.APIConnectionError) return { status: 502, message: 'Anthropic 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.' };
  if (e instanceof Anthropic.APIError) return { status: 502, message: `AI 서비스 오류 (${e.status ?? '?'})` };
  return { status: 500, message: e instanceof Error ? e.message : '알 수 없는 오류' };
}

export function claudeCall(apiKey: string, model: string): LlmCall {
  const client = new Anthropic({ apiKey, maxRetries: 1 });
  return async (system, user) => {
    const res = await client.messages.create({
      model,
      max_tokens: 16000,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema: RESPONSE_SCHEMA } },
    });
    if (res.stop_reason === 'max_tokens') throw new Error('AI 응답이 길어서 중간에 잘렸습니다. 처리방침을 줄여서 다시 시도해 보세요.');
    if (res.stop_reason === 'refusal') throw new Error('AI가 이 요청에 답하지 않았습니다.');
    const block = res.content.find((b) => b.type === 'text');
    return block && block.type === 'text' ? block.text : '';
  };
}
