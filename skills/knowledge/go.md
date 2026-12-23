---
name: Go
agents: stability, contracts, rules, second, security
extensions: .go
---

- 무시한 `err`(`_`), 오류를 확인하기 전에 쓰는 값, `defer resp.Body.Close()`를 오류 확인보다 먼저 둔 곳. 반복문 안의 `defer`는 함수가 끝날 때까지 쌓입니다.
- `nil` 맵에 쓰면 멈춥니다. 인터페이스에 담긴 `nil` 포인터는 `nil`과 같지 않습니다.
- 슬라이스를 잘라 `append`하면 원래 배열을 덮어쓸 수 있습니다. `range`의 값은 복사본이라 고쳐도 원본은 그대로입니다. 1.22 전에는 반복 변수를 고루틴이 함께 씁니다.
- 여러 고루틴이 함께 쓰는 맵, 받는 쪽이 없어 끝나지 않는 고루틴, 닫힌 채널에 보내기, `WaitGroup.Add`를 고루틴 안에서 부르는 곳, 잠금이 든 구조체의 복사.
- `context`를 넘기지 않거나 `cancel`을 부르지 않는 곳, 시간 제한 없는 `http.Client`와 서버.
- 맵을 도는 순서는 매번 다릅니다. JSON은 소문자로 시작하는 필드를 무시하고, 없는 값과 0을 구분하지 못합니다.
- `fmt.Sprintf`로 만든 SQL, `filepath.Join`에 넣은 사용자 값, `math/rand`로 만든 토큰.
