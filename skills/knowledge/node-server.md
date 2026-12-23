---
name: 노드 서버
agents: security, stability, performance, contracts
match: "(express|fastify|koa|@nestjs/core|hono)"\s*:|require\(['"](express|fastify|koa)['"]\)|from ['"](express|fastify|koa|hono)['"]|createServer\(
---

- `req.query`와 `req.body`의 값은 글자, 배열, 객체일 수 있습니다. 숫자로 바꾸고 범위를 확인하는지 봅니다.
- Express 4는 `async` 처리 함수의 오류를 스스로 잡지 못합니다. 5부터는 잡습니다. 쓰는 버전을 확인합니다.
- 응답을 보낸 뒤 `return`이 없어 두 번 응답하는 곳. 오류 처리 함수의 인자가 4개인지.
- 인증 미들웨어가 라우트보다 먼저 등록됐는지, 일부 라우트만 빠졌는지 등록 순서대로 확인합니다.
- JWT: 서명을 확인하는 `verify` 대신 `decode`만 쓰는 곳, 만료 없음, 짧거나 코드에 적힌 비밀 값, 알고리즘을 정하지 않은 확인.
- 파일 업로드의 크기, 종류, 저장 이름. `path.join(폴더, 사용자값)`은 `../`를 막지 않습니다.
- 요청마다 새로 만드는 DB 연결, 돌려주지 않는 연결, 시간 제한 없는 외부 요청.
- 주고받는 본문 크기 제한, 로그인과 인증번호의 횟수 제한, 쿠키의 HttpOnly, Secure, SameSite.
