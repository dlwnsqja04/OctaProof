---
name: Swift·Flutter
agents: stability, contracts, rules, second, performance
extensions: .swift,.dart
---

- Swift: 강제로 푸는 `!`와 `try!`, 클로저의 순환 참조(`[weak self]`), 화면을 주 스레드 밖에서 고치는 곳, 배열 범위 넘김, `Codable`에서 없는 값과 형 불일치, 키체인이 아닌 `UserDefaults`에 저장한 토큰.
- Flutter: `await` 뒤에 `mounted`를 확인하지 않는 `context`와 `setState`, `dispose`하지 않은 컨트롤러와 구독, `build` 안에서 만든 `Future`(다시 그릴 때마다 재요청), `late` 초기화 오류, `!`, 목록 항목의 `key`.
- 공통: 회전과 백그라운드에서 돌아왔을 때의 상태, 권한을 거절했을 때, 오프라인일 때, 앱에 넣은 비밀 키(꺼내 볼 수 있음).
