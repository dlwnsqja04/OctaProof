---
name: 생성형 AI를 쓰는 프로그램
agents: security, stability, performance, contracts
match: (?i)api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis|\b(from|import)\s+(openai|anthropic|langchain)|["\'](openai|@anthropic-ai/sdk|langchain|@google/genai)["\']
---

- 키가 브라우저나 앱 코드, 저장소에 들어가는지, 누구나 부를 수 있는 중계 주소에 횟수와 금액 한도가 있는지 봅니다.
- 사용자 글, 웹 문서, 파일 내용이 지시로 섞이는 곳. AI가 부르는 도구의 권한, 되돌릴 수 없는 동작 앞의 사람 확인.
- AI의 답을 그대로 코드, SQL, HTML, 파일 경로에 넣는 곳. 형식이 틀리거나 빈 답, 잘린 답, 거절일 때의 처리.
- 시간 제한, 한도 초과(429)의 재시도 간격, 끝없이 도는 도구 호출, 길이가 계속 느는 대화 기록과 비용.
- 보내는 내용과 로그에 개인정보가 들어가는지, 사용자에게 AI 결과임을 알리는지 봅니다.
- 문서 검색 방식이면 자른 크기, 출처 표시, 찾지 못했을 때 지어내지 않게 하는 처리, 권한이 다른 문서가 섞이는지 봅니다.
