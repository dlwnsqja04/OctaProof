---
name: 파이썬
agents: stability, contracts, rules, second, security
extensions: .py,.ipynb
---

- 기본 인자에 `[]`, `{}`, `datetime.now()`를 쓰면 함수를 정의할 때 한 번만 만들어져 호출끼리 공유됩니다.
- `x or 기본값`은 0, 빈 글자, 빈 목록도 없는 값으로 봅니다. `is None`과 뜻이 다릅니다.
- 제너레이터, `map`, `filter`, `zip`, 파일 객체는 한 번만 돌 수 있습니다. 두 번째에는 비어 있습니다.
- `round()`는 딱 절반일 때 짝수로 맞춥니다. `int()`는 버림이고, `//`는 음수에서 더 작은 쪽으로 내립니다. 돈에 실수를 쓰면 오차가 생깁니다.
- `dict(a)`, `a.copy()`, `list(a)`, `[[]] * n`은 안쪽 목록과 사전을 공유합니다.
- 목록이나 사전을 돌면서 지우거나 넣으면 건너뛰거나 오류가 납니다.
- 반복문 안에서 만든 람다와 함수는 변수의 마지막 값을 봅니다.
- `except`에 적은 오류 종류가 실제로 던지는 종류의 부모인지 확인합니다. 직접 만든 예외는 `KeyError`나 `ValueError`로 잡히지 않습니다. `finally` 안의 `return`은 예외를 삼킵니다.
- 시간대가 없는 datetime과 있는 datetime은 비교하면 오류가 납니다. `utcnow()`는 시간대가 없습니다. `weekday()`는 월요일이 0, `isoweekday()`는 1입니다.
- `asyncio.create_task`의 결과를 보관하지 않으면 도중에 사라질 수 있습니다. `async` 함수 안의 `time.sleep`이나 동기 요청은 전체를 멈춥니다. `await`를 빠뜨리면 실행되지 않습니다.
- `is`로 숫자나 글자를 비교하는 곳, `assert`로 입력을 검사하는 곳(`-O`로 실행하면 사라짐)을 봅니다.
- 보안: `pickle`, `yaml.load`(SafeLoader 없음), `subprocess(shell=True)`, `tarfile.extractall`, 사용자 값이 들어간 `open()` 경로. `random`으로 만든 토큰.
