---
name: 실시간 통신과 스트림
agents: stability, security, performance, contracts, second
match: (?i)SOCK_DGRAM|dgram|DatagramSocket|WebSocket|socket\.io|\bimport socket\b|\bserial\.Serial|\bpaho\b|\bmqtt\b
---

- UDP는 빠지거나, 순서가 바뀌거나, 두 번 올 수 있습니다. 순서 번호나 시각으로 옛 값을 거르는지, 끊겼을 때 옛 값을 현재 값처럼 보여 주지 않는지 봅니다.
- TCP와 시리얼은 한 번에 받은 덩어리가 메시지 하나와 같지 않습니다. 길이나 구분 문자로 모으는지 봅니다.
- 받은 길이와 형식을 확인하기 전에 해석하는 곳, 바이트 순서, 부호, 구조체 크기, 규격 버전별 차이.
- 다시 연결: 간격을 늘리며 시도하는지, 구독과 타이머가 겹겹이 쌓이지 않는지, 세션이 바뀌면 상태를 지우는지 봅니다.
- 받는 스레드와 화면 스레드가 함께 쓰는 값의 잠금, 처리보다 빨리 쌓이는 대기열의 한도, 종료할 때 소켓과 스레드를 닫는지.
- 필요 이상으로 모든 주소(`0.0.0.0`)에 여는 곳, 웹소켓의 인증과 보낸 곳 확인.
