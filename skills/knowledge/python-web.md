---
name: 파이썬 웹 서버
agents: security, stability, performance, contracts
match: ^\s*(from|import)\s+(fastapi|flask|django|sqlalchemy|starlette)\b
---

- FastAPI의 `async def` 안에서 동기 DB나 `requests`를 쓰면 서버 전체가 멈춥니다. `def`로 쓰면 따로 실행됩니다.
- 권한 확인(`Depends`, `login_required`, `permission_classes`)이 빠진 주소. 조회할 때 로그인한 사용자로 거르는지 봅니다.
- 응답 모델이 없어 비밀번호 해시 같은 내부 값이 함께 나가는 곳. `ModelSerializer`의 `fields = '__all__'`과 요청 값을 그대로 모델에 넣는 곳.
- Django: 반복문에서 외래 키를 읽는 N+1(`select_related`, `prefetch_related`), 동시에 고치는 값에 `F()`나 `select_for_update` 없음, `get()`의 `DoesNotExist`, `raw()`와 `extra()`에 이어 붙인 값.
- SQLAlchemy: 닫거나 되돌리지 않는 세션, 여러 요청이 함께 쓰는 세션, `commit` 누락.
- Flask: 전역 변수에 담은 사용자별 값(요청끼리 섞임), `debug=True`, `render_template_string`에 넣은 사용자 값.
- `DEBUG = True`, `ALLOWED_HOSTS = ['*']`, 코드에 적힌 `SECRET_KEY`, `csrf_exempt`.
