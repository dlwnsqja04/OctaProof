---
name: 머신러닝 코드
agents: stability, contracts, rules, quality, second
match: ^\s*(from|import)\s+(torch|tensorflow|keras|sklearn|pandas|ultralytics|xgboost|lightgbm|transformers)\b
---

- 데이터 누출: 나누기 전에 전체로 맞춘 정규화와 특징 선택, 증강하거나 겹치게 자른 뒤 나눈 데이터, 같은 사람·영상·환자가 학습과 시험에 함께 들어감, 시간 순서가 있는 자료를 섞어 나눔.
- 시험 데이터로 모델, 임계값, 반복 횟수를 고르는 곳. 시험은 마지막에 한 번만 씁니다.
- PyTorch: 평가할 때 `model.eval()`과 `torch.no_grad()`, `optimizer.zero_grad()`, `CrossEntropyLoss` 앞의 softmax(두 번 적용), 손실을 `.item()` 없이 쌓아 메모리가 느는 곳, 장치와 자료형 불일치, 모양이 우연히 맞는 브로드캐스팅.
- 마지막 배치의 크기가 다른데 배치 평균을 그대로 평균한 지표, 한쪽으로 치우친 자료에서 정확도만 보는 평가, `average` 방식을 밝히지 않은 F1.
- 학습과 실제 사용의 전처리가 다른 곳: 색 순서(RGB와 BGR), 크기 조절 방식, 정규화 값, 표본 속도, 단위, 라벨 순서.
- 시드 고정, 데이터와 모델 버전 기록, 체크포인트에 전처리 설정이 함께 저장되는지. `DataLoader`의 `shuffle`과 작업자별 난수.
- pandas: 연쇄 대입, 색인이 어긋난 연산, 병합으로 늘어난 행, 빈 값의 조용한 제외, 숫자로 읽힌 코드(앞의 0이 사라짐).
- 노트북은 셀을 순서대로 다시 실행해도 같은 결과가 나오는지, 뒤 셀에서 만든 변수를 앞에서 쓰지 않는지 봅니다.
