---
name: SQL과 데이터베이스
agents: stability, performance, security, contracts, rules
match: (?i)\bselect\s[^;]{1,300}\sfrom\s|\binsert\s+into\s|\bcreate\s+table\b
---

- `NULL`: `= NULL`은 항상 거짓이고, `NOT IN` 목록에 NULL이 있으면 결과가 없습니다. `COUNT(열)`은 NULL을 빼고 셉니다. 합계가 없을 때는 0이 아니라 NULL입니다.
- `LEFT JOIN`한 표의 조건을 `WHERE`에 쓰면 `INNER JOIN`이 됩니다. 일대다로 붙인 뒤 `SUM`을 하면 여러 번 더해집니다.
- `BETWEEN`으로 날짜를 찾으면 마지막 날 0시까지만 포함합니다. 저장한 시간대와 조회하는 날짜 기준이 같은지 봅니다.
- 정렬 없이 자른 `LIMIT`, 같은 값이 있는 열로만 정렬한 페이지 나누기(빠지거나 겹침).
- 읽고 계산해서 다시 쓰는 잔액과 재고. 한 문장으로 고치거나 잠금, 버전 확인, 유일 제약이 필요합니다.
- 함께 성공해야 하는 여러 쓰기에 트랜잭션이 있는지, 같은 요청이 두 번 와도 한 번만 처리되는지 봅니다.
- 조건과 연결에 쓰는 열의 인덱스, 열에 함수를 씌우거나 `LIKE '%글자'`로 인덱스를 못 쓰는 조건, 외래 키를 지울 때의 동작.
