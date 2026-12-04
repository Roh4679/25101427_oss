// 테스트·fixture용 가짜 키 (fixtures/README.md "의도적 가짜 키").
// 저장소에 진짜처럼 보이는 키를 두지 않는다 (GitHub 푸시 보호·서비스 유출 알림 방지): 실행할 때 조각을 이어 붙여 만든다.
// 본문은 시드로 정해지는 무작위 모양 글자라 매번 같은 값이고, 어떤 서비스에서도 동작하지 않는다.

const CHARSETS = {
  mixed: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
  upper_digit: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", // AWS 접근 키 본문 (base32)
  hex: "0123456789abcdef",
} as const;

// 시드 문자열 → 결정적 의사 난수 (mulberry32)
function prng(seed: string): () => number {
  let h = 1779033703;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 3432918353);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// fakeKey("sk-proj-", 48, "seed") → "sk-proj-" + 본문 48자. mixed·upper_digit 본문은 FAKE로 시작한다 (사람이 보고 가짜임을 안다)
export function fakeKey(prefix: string, length: number, seed: string, charset: keyof typeof CHARSETS = "mixed"): string {
  const chars = CHARSETS[charset];
  const next = prng(seed);
  const mark = charset === "hex" ? "" : "FAKE";
  let body = mark;
  while (body.length < length) body += chars[Math.floor(next() * chars.length)];
  return prefix + body;
}
