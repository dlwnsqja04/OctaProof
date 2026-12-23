---
name: 배포와 자동화 설정
agents: security, stability, second
extensions: .yml,.yaml,.sh,.ps1,.rules
---

- Dockerfile: 관리자(root)로 실행, `latest` 태그, 이미지에 복사되는 `.env`와 키, `ARG`나 `ENV`로 넣은 비밀 값, 빌드 도구까지 담긴 이미지.
- docker-compose와 쿠버네티스: 밖으로 연 DB 포트, 기본 비밀번호, 저장 공간이 없어 지워지는 자료, 켜짐 확인과 자원 한도 없음.
- GitHub Actions: 외부 요청에서 비밀 값이 있는 `pull_request_target`, 이슈 제목 같은 사용자 글을 `run`에 직접 넣는 곳, 버전을 고정하지 않은 외부 액션, 넓은 `permissions`.
- 셸: 따옴표 없는 변수, `rm -rf "$변수/"`에서 빈 변수, `set -euo pipefail` 없음, 받은 스크립트를 바로 실행.
- Firebase와 Supabase 규칙: `allow read, write: if true`, 로그인만 확인하고 주인을 확인하지 않는 규칙, 꺼진 행 단위 보안.
