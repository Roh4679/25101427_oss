# expo-app (모바일 앱, 지원 범위 밖)

Expo + React Native + Firebase Auth로 만든 수면 기록 앱의 로그인 화면. 실제 프로젝트(SleepCoach)에서 framework `unknown`, 65점 "보완 필요"로 나온 문제를 재현한다.
vibe-signoff는 웹 서비스 기준이라 모바일 앱은 **지원 범위 밖**이다.

## 심은 문제

| # | 문제 | 위치 | 기대 결과 |
|---|---|---|---|
| 1 | React Native·Expo 앱 | `package.json` | 맨 위에 "⚠️ 지원 범위 밖: 모바일 앱" 경고, 판정 `reference`(참고용), 종료 코드 3 |
| 2 | 웹 기준 해결책(이미지 `alt`)이 맞지 않음 (React Native는 `accessibilityLabel`) | `screens/LoginScreen.tsx` `<Image>` | `accessibility/img-alt` 결과는 남지만 **해결 방법은 표시하지 않는다** |
| 3 | 로그인 화면이 `<input>`이 아니라 `TextInput`이라 폼을 못 찾음. 하지만 `signInWithEmailAndPassword` 호출(강한 인증 신호)이 있음 | `screens/LoginScreen.tsx` | 개인정보 수집 확정 → 처리방침 **실패**(참고용이라 차단 판정은 없음), 동의 절차는 입력 폼이 없어 확인 필요 |

## 참고

- 약관 페이지가 없어 `ux/terms-page`는 실패로 나오지만, 판정은 참고용이라 점수에 따른 배포 가능·차단 판정은 하지 않는다.
- 점수(`score`)는 같은 식으로 계산하되 차단 상한(59)을 적용하지 않는다. 터미널에는 "참고 점수 N / 100 (신뢰 낮음)"으로 보인다.
