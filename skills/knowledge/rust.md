---
name: Rust
agents: stability, contracts, rules, second
extensions: .rs
---

- 외부 입력에 쓴 `unwrap`, `expect`, 색인 접근, `slice[a..b]`(한글 같은 여러 바이트 글자의 중간을 자르면 멈춤).
- 배포 빌드에서는 정수 넘침이 조용히 돌아갑니다. `as` 변환은 값을 잘라 냅니다. `checked_*`, `try_from`을 쓰는지 봅니다.
- `let _ = 결과`로 버린 오류, `let _ = lock()`은 바로 풀립니다.
- `RefCell`의 동시 빌림, 잠금을 쥔 채 `await`, `async` 안의 막는 작업, `Rc` 순환 참조.
- `unsafe` 블록의 조건이 주석으로 설명되고 실제로 지켜지는지 봅니다.
