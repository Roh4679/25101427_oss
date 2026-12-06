// 법 검사용 사전 (feature-tree A-5 규칙 기반 / 이후 B-4 코드 스캔에서도 같이 씀)
// "무엇을 찾을지"를 한 곳에 모아 둔다. 사전에 없는 서비스는 못 찾으므로, 흔한 것부터 계속 늘려 간다.

// ── 외부 서비스: 코드에 이 주소가 보이면 그 서비스로 데이터가 나간다 ──
export interface Service {
  name: string;
  domains: string[]; // 화면·스크립트에 이 글자가 있으면 사용 중
  aliases: string[]; // 처리방침에 이 이름 중 하나는 있어야 함 (대소문자 무시)
  country: string;
  foreign: boolean; // 국외 이전 해당 여부
  tracker?: boolean; // 방문자 행동을 추적하는 스크립트
}

export const SERVICES: Service[] = [
  { name: 'OpenAI', domains: ['api.openai.com'], aliases: ['OpenAI', '오픈에이아이'], country: '미국', foreign: true },
  { name: 'Anthropic', domains: ['api.anthropic.com'], aliases: ['Anthropic', '앤트로픽'], country: '미국', foreign: true },
  { name: 'Google Gemini', domains: ['generativelanguage.googleapis.com'], aliases: ['Gemini', '제미나이', 'Google', '구글'], country: '미국', foreign: true },
  {
    name: 'Google Analytics', domains: ['google-analytics.com', 'googletagmanager.com'],
    aliases: ['Google Analytics', '구글 애널리틱스', '구글애널리틱스', 'Google', '구글'], country: '미국', foreign: true, tracker: true,
  },
  { name: 'Meta(Facebook) 픽셀', domains: ['connect.facebook.net', 'facebook.com/tr'], aliases: ['Meta', '메타', 'Facebook', '페이스북'], country: '미국', foreign: true, tracker: true },
  { name: 'Hotjar', domains: ['hotjar.com'], aliases: ['Hotjar', '핫자'], country: '몰타(EU)', foreign: true, tracker: true },
  { name: 'Microsoft Clarity', domains: ['clarity.ms'], aliases: ['Clarity', '클래리티', 'Microsoft', '마이크로소프트'], country: '미국', foreign: true, tracker: true },
  { name: '네이버 애널리틱스', domains: ['wcs.naver.net'], aliases: ['네이버', 'NAVER'], country: '한국', foreign: false, tracker: true },
  { name: 'Sentry', domains: ['sentry.io'], aliases: ['Sentry', '센트리'], country: '미국', foreign: true },
  { name: 'Stripe', domains: ['js.stripe.com', 'api.stripe.com'], aliases: ['Stripe', '스트라이프'], country: '미국', foreign: true },
  { name: '토스페이먼츠', domains: ['js.tosspayments.com', 'api.tosspayments.com'], aliases: ['토스페이먼츠', '토스', 'Toss'], country: '한국', foreign: false },
  { name: 'Supabase', domains: ['.supabase.co'], aliases: ['Supabase', '수파베이스', '슈파베이스'], country: '해외(프로젝트 리전에 따라 다름)', foreign: true },
  { name: 'Firebase', domains: ['firebaseio.com', 'firebasestorage.googleapis.com', 'firestore.googleapis.com'], aliases: ['Firebase', '파이어베이스', 'Google', '구글'], country: '미국', foreign: true },
];

// ── 처리방침에 있어야 하는 항목 (개인정보보호법 제30조 기준) ──
// 제목 글자를 찾는 방식이라 "있다"는 것만 확인한다. 내용이 충분한지는 LLM 진단(S) 몫이다.
export const POLICY_ITEMS: { label: string; re: RegExp }[] = [
  { label: '개인정보의 처리 목적', re: /(처리|수집|이용)\s*(및\s*이용\s*)?목적|목적/ },
  { label: '처리하는 개인정보 항목', re: /항목/ },
  { label: '보유 및 이용 기간', re: /보유\s*(및\s*이용\s*)?(기간)?|보존\s*기간|이용\s*기간/ },
  { label: '개인정보의 파기', re: /파기/ },
  { label: '제3자 제공', re: /제\s*3\s*자|제삼자|third[\s-]*party/i },
  { label: '처리 위탁', re: /위탁/ },
  { label: '정보주체의 권리·행사 방법', re: /정보\s*주체.{0,12}권리|열람|정정|삭제\s*(및|또는|·|,)?\s*처리정지|처리정지/ },
  { label: '개인정보 보호책임자', re: /보호\s*책임자|보호\s*담당/ },
];

// ── 가입 폼의 입력칸 종류: 입력칸 이름·type으로 알아보고, 처리방침에 그 항목이 적혀 있는지 본다 ──
export const FIELD_KINDS: { kind: string; label: string; field: RegExp; policy: RegExp }[] = [
  { kind: 'phone', label: '전화번호', field: /^tel$|phone|mobile|(^|[_-])(hp|tel)([_-]|$)|휴대|전화/i, policy: /전화|휴대|연락처|핸드폰|phone/i },
  { kind: 'email', label: '이메일', field: /^email$|e-?mail/i, policy: /이메일|e-?mail|전자\s*우편/i },
  { kind: 'address', label: '주소', field: /addr|zip|postcode|주소/i, policy: /주소/ },
  { kind: 'birth', label: '생년월일', field: /birth|dob|생년|생일/i, policy: /생년월일|생일|나이|연령|birth/i },
  { kind: 'name', label: '이름', field: /^(real|full)?_?name$|^이름$|성명/i, policy: /이름|성명|name/i },
];
