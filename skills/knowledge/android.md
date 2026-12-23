---
name: 안드로이드
agents: stability, security, performance, second
match: com\.android\.application|import androidx?\.
---

- 화면이 사라진 뒤 도착한 결과로 화면을 고치는 곳, `Activity`를 정적 변수나 싱글턴에 보관해 새는 곳, 회전하면 사라지는 상태.
- 주 스레드의 파일, DB, 네트워크, 모델 추론. `lifecycleScope`와 `repeatOnLifecycle`로 멈추는지 봅니다.
- 실행 중 권한을 거절했을 때, 백그라운드 위치와 포그라운드 서비스 종류, 알림 권한(13부터).
- `AndroidManifest.xml`의 `exported`, `debuggable`, `allowBackup`, `usesCleartextTraffic`. 다른 앱이 보낸 인텐트 값을 그대로 믿는 곳.
- 비트맵과 텐서의 해제, 카메라 프레임을 닫지 않는 `ImageProxy.close()`, 입력 크기와 정규화가 학습 때와 같은지.
