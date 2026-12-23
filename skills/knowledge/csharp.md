---
name: C#과 유니티
agents: stability, contracts, rules, second, performance
extensions: .cs
---

- `async void`, `.Result`와 `.Wait()`의 교착, `await` 누락, 취소 토큰을 넘기지 않는 곳.
- `IEnumerable`은 돌 때마다 다시 실행됩니다. 여러 번 도는 조회, `First()`와 `Single()`의 예외, 돌면서 고치는 목록.
- `using` 없이 연 연결과 파일, 요청마다 새로 만드는 `HttpClient`, 해제하지 않은 이벤트 구독.
- `DateTime.Now`와 `UtcNow`의 혼용, 돈에 쓴 `double`, 나라 설정에 따라 달라지는 `Parse`와 `ToString`, `==`와 `Equals`.
- EF: 반복문 안의 조회, 추적이 필요 없는 조회, `FromSqlRaw`에 이어 붙인 값, 동시 수정 확인.
- 유니티: `Update`에서 반복하는 `Find`, `GetComponent`, 메모리 할당. `Time.deltaTime`을 곱하지 않은 이동, 물리는 `FixedUpdate`. 파괴된 오브젝트 접근, 끄고 나서도 도는 코루틴과 구독.
