# hash-router-app (해시 라우팅 앱)

Vite + 바닐라 JS로 만든 여행 도우미. react-router 없이 **해시 라우팅**을 쓰고, 화면은 `<a href>`가 아니라 **버튼(세그먼트 컨트롤) 클릭**으로 `location.hash`를 바꿔 전환한다.
실제 프로젝트(trip_help_web)에서 `--live` 방문 페이지가 1개뿐이라 나머지 화면이 검사되지 않은 문제를 재현한다.

## 심은 문제

| # | 문제 | 위치 | 기대 결과 |
|---|---|---|---|
| 1 | 환율 화면(`#/rates`)에만 대비가 낮은 글자 | `src/main.js` | `--live`에서 `#/rates`를 따로 방문해 `accessibility/color-contrast` 실패, 위치는 `…/#/rates`, 미리보기 `'Rates By Exchange Ra…'` |
| 2 | 화면 전환이 버튼 클릭뿐 (`data-route="#/rates"`) | `index.html` | 정적 분석으로 해시 라우트 문자열을 찾아 `pages`에 넣고 직접 방문 |

## 참고

- 정적 모드(골든 테스트)에서는 렌더링 의무가 N/A라 100점이다. 해시 화면 크롤링은 실제 브라우저 테스트(`src/rules/live/hash.test.ts`)로 확인한다.
- 푸터 링크 `#/about`("이용약관 및 소개") → `ux/terms-page` 통과.
