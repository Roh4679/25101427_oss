# shop-app (결제 앱)

Vite + react-router + 토스페이먼츠로 만든 명품 중고 거래 서비스. 결제 의무(사업자 정보·환불·약관), 광고 표현, 가짜 후기, react-router 해석기를 확인하는 fixture다.

## 심은 문제

| # | 문제 | 위치 | 걸려야 하는 의무 |
|---|---|---|---|
| 1 | 결제 기능이 있는데 **약관 흔적이 전혀 없음** (페이지·링크·문구 모두 없음) | 프로젝트 전체 | `commerce/terms-display` → **차단** (흔적 없음 = 확실한 부재) |
| 2 | 사업자 정보 일부만 (상호·대표자·사업자등록번호, 통신판매업 신고번호 없음) | `src/pages/Home.jsx` 푸터 | `commerce/business-info` → 확인 필요 (흔적 있음, 3/4) |
| 3 | 청약철회 안내가 결제 화면의 하위 컴포넌트에만 있음 (페이지 본문·푸터 아님) | `src/components/RefundNotice.jsx` | `commerce/refund-policy` → 확인 필요 (흔적 있음, 차단 아님) |
| 4 | 근거 없는 광고 표현 "업계 1위" | `src/pages/Home.jsx` 7행 | `advertising/unsupported-claims` → 확인 필요 |
| 5 | 코드에 직접 쓴 후기 3개 (이름·별점·내용) | `src/components/Reviews.jsx` | `advertising/fake-reviews` → 확인 필요 |
| 6 | 배송에 필요한 항목이지만 전화번호·주소를 받음 | `src/pages/Checkout.jsx` | `privacy/minimal-collection` → 확인 필요 (사람이 필요성을 확인) |

## 일부러 넣은 "통과해야 하는" 요소

- 처리방침은 **react-router 경로**(`createBrowserRouter`의 `/privacy`)로 존재하고, 필수 항목(목적·항목·기간·위탁·보호책임자)이 모두 있다 → `privacy/policy-page`, `privacy/policy-contents` 통과 (code-route 해석기 확인).
- 푸터 링크는 `<Link to="/privacy">` (react-router 형식) → 푸터 링크로 인식.
- 필수 동의 체크박스 있음, 선택 동의 없음 → `privacy/consent-checkbox` 통과.
- 결제가 있으므로 무료 서비스용 `ux/terms-page`는 N/A.
- 결제 키는 `import.meta.env.VITE_TOSS_CLIENT_KEY`(공개용 클라이언트 키)로만 참조하고 `.env`는 없음 → `security/secret-exposure` 통과.
- 이미지 alt 있음, 버튼 문구 "결제하기" → 통과.
- 해외 서비스·분석 툴·Supabase 없음 → 관련 의무 N/A.
