---
name: 자바스크립트·타입스크립트
agents: stability, contracts, rules, second, security
extensions: .js,.jsx,.ts,.tsx,.mjs,.cjs,.vue,.svelte,.astro
---

- `{ ...기본값, ...입력 }`에서 입력의 `undefined`는 기본값을 덮어씁니다. 구조 분해의 기본값과 `??`는 `undefined`에서만 또는 `null`까지 동작하고, `||`는 0과 빈 글자도 바꿉니다.
- `g`나 `y`가 붙은 정규식을 저장해 두고 `test()`, `exec()`로 다시 쓰면 `lastIndex` 때문에 다음 검사가 틀립니다.
- `new Array(n).fill([])`와 `fill({})`는 모든 칸이 같은 객체입니다.
- `sort()`는 비교 함수가 없으면 숫자도 글자로 비교하고, 원본을 바꿉니다. `reverse()`와 `splice()`도 원본을 바꿉니다.
- 숫자처럼 생긴 객체 키는 넣은 순서가 아니라 작은 수부터 나옵니다. 키는 항상 글자가 됩니다.
- `new Date('2026-01-01')`은 UTC 0시, `new Date('2026-01-01T00:00')`은 현지 0시입니다. 월은 0부터입니다. `setMonth`는 없는 날짜면 다음 달로 넘어갑니다. `toISOString().slice(0, 10)`은 한국에서 하루 전 날짜가 될 수 있습니다.
- `forEach(async …)`는 기다리지 않습니다. `map(async …)`는 `Promise.all`이 필요합니다. `await` 사이에는 다른 요청이 끼어들어 읽고 쓰는 값이 어긋날 수 있습니다.
- `Promise.all`은 하나만 실패해도 전체가 실패하지만 나머지 작업은 계속 돕니다. `try` 안에서 `return promise`를 `await` 없이 쓰면 그 오류를 잡지 못합니다.
- `parseInt('08px')`, `Number('')`(0), `Number(null)`(0), `NaN` 비교, `0.1 + 0.2`. `map(parseInt)`는 두 번째 인자로 순번을 받습니다.
- `JSON.parse(JSON.stringify())`는 Date, undefined, Map을 잃습니다. `fetch`는 404와 500에서도 실패로 처리되지 않습니다.
- 타입스크립트의 `as`와 `!`는 실행할 때 확인하지 않습니다. 외부에서 온 값에 쓴 곳을 봅니다.
- 보안: 사용자 키로 객체에 값을 넣는 곳의 `__proto__`, `innerHTML`, `eval`, `Math.random()`으로 만든 토큰, `postMessage`의 보낸 곳 확인.
