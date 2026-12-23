---
name: PHP·Ruby
agents: stability, security, second
extensions: .php,.rb
---

- PHP: `==`의 느슨한 비교와 `in_array`의 세 번째 인자, 이어 붙인 SQL, `htmlspecialchars` 없는 출력, 사용자 값이 들어간 `include`, 업로드한 파일의 실행 가능 여부, `md5`로 저장한 비밀번호, 로그인 뒤 세션 번호를 바꾸지 않는 곳, `$_REQUEST`를 그대로 쓰는 곳.
- Laravel: `$guarded = []`, 반복문의 지연 로딩, `{!! !!}`, `validate` 없는 입력.
- Rails: `params.permit!`, `where("… #{값}")`, `html_safe`, N+1, `rescue => e`로 삼킨 오류, `update_all`과 콜백.
