---
name: 자바·코틀린
agents: stability, contracts, rules, second, security
extensions: .java,.kt,.scala
---

- `==`로 비교한 `String`, `Integer`, `Long`(작은 수만 우연히 같음). `equals`를 만들고 `hashCode`를 만들지 않은 클래스.
- `int` 곱셈의 넘침, 정수 나눗셈, `new BigDecimal(0.1)`, `BigDecimal.equals`(소수 자릿수까지 비교).
- 여러 스레드가 쓰는 `HashMap`, `ArrayList`, `SimpleDateFormat`. 확인하고 넣기가 나뉜 코드(`containsKey` 뒤 `put`)는 `ConcurrentHashMap`이어도 안전하지 않습니다.
- `Optional.get()`, 자동으로 풀리는 `null` Integer, `Map.get`의 null, `Collectors.toMap`의 키 중복과 null 값.
- `List.of`, `Arrays.asList`, `stream().toList()`는 고칠 수 없거나 크기를 바꿀 수 없습니다. 돌면서 지우면 `ConcurrentModificationException`이 납니다.
- `try-with-resources` 없이 연 파일과 연결. `catch (Exception e)`로 삼킨 `InterruptedException`.
- `YYYY`(주 기준 연도)와 `yyyy`, `hh`와 `HH`, `LocalDateTime`에는 시간대가 없음.
- 코틀린: `!!`, 자바에서 온 타입의 null, `GlobalScope`, `data class`의 `copy`는 얕은 복사, 코루틴에서 취소 예외를 삼키는 `catch`, 화면 스레드에서 하는 작업.
- Spring: 같은 클래스 안에서 부른 `@Transactional`과 `@Async`는 동작하지 않습니다. 검사 예외는 기본으로 되돌리지 않습니다. 싱글턴 빈의 필드에 담은 요청별 값, 지연 로딩 N+1, 엔티티를 그대로 돌려주는 API, `permitAll` 범위.
