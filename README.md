# OctaProof (옥타프루프)

**한국어** · [English](#octaproof-english)

> 8가지 기준으로 검증하고, 근거로 증명합니다.

**코드를 짜는 데는 Codex와 Claude Code를, 검사는 OctaProof로.** 구독 한도는 개발에 아껴 두고, 검사는 저렴한 모델에게 맡기세요.

### ⬇️ 내려받기 (v1.6.1)
**[맥 (애플 실리콘) 다운로드](https://github.com/dlwnsqja04/OctaProof/releases/latest/download/OctaProof-mac-arm64.zip)** · **[윈도우 (64비트) 다운로드](https://github.com/dlwnsqja04/OctaProof/releases/latest/download/OctaProof-windows-x64.zip)**

받은 zip의 압축을 풀고 앱을 엽니다. 처음 열 때 경고가 나오면 [여는 방법](#내려받기)을 보세요.

> **지원 언어:** 한국어와 영어. 설정에서 바꿀 수 있고, 앱 화면과 새로 검사하는 리포트가 고른 언어로 나옵니다.

코드, 기획서, 논문, 글을 넣으면 전문 AI 에이전트들이 나눠서 검사하고, 어디가 왜 부족한지 근거와 함께 보여 주는 데스크톱 앱입니다. 맥과 윈도우에서 동작합니다.

![리포트 첫 화면](docs/report.png)

![잘된 점, 부족한 점, 먼저 고칠 것](docs/findings.png)

![문서의 규칙을 실제로 실행해 약속한 결과와 비교한 표](docs/executed.png)

## 왜 만들었나요
AI 코딩 도구의 구독에는 사용 한도가 있고, 코드 검토를 시켜도 그 한도가 줄어듭니다. 2026년 12월부터는 ChatGPT와 Codex도 한도를 함께 쓰기 시작해, 검토를 자주 맡길수록 정작 개발에 쓸 몫이 모자라기 쉽습니다.

OctaProof는 구독 한도 대신 따로 등록한 API 키로 검사합니다. 저렴한 모델에게 역할을 나눠 맡기고 결과를 다시 검증해서, 작은 프로젝트 하나를 검사하는 데 0.04~0.10달러 정도가 들었습니다.

## 무엇을 해 주나요
- **균형을 한눈에:** 기능, 코드 품질, 안정성, 보안, 테스트, 의존성, 성능, 기획 일치도를 각각 점수로 매기고 다각형 그래프로 보여 줍니다. 기획서, 논문, 글은 그 종류에 맞는 기준으로 평가합니다.
- **근거가 있는 지적만:** 모든 지적에 파일과 줄, 원문 인용이 붙습니다. AI가 인용한 문장이 실제 자료에 없으면 그 지적은 버립니다.
- **고치는 방법까지:** 감점된 곳마다 왜 문제인지와 어떻게 고치면 되는지를 적고, 먼저 고칠 것을 순서대로 뽑아 줍니다.
- **규칙을 실제로 실행해 확인(선택):** 문서에 적힌 약속을 AI가 머리로 계산하는 데 그치지 않고, 확인용 코드를 써서 직접 돌려 본 값과 비교합니다.
- **예상 요금:** 검사를 시작하기 전에 쓸 토큰과 요금을 범위로 보여 주고, 끝나면 단계마다 실제로 쓴 양을 알려 줍니다.
- **다시 검사해서 비교:** 고친 뒤 다시 검사하면 해결된 문제와 새로 생긴 문제를 나눠 보여 줍니다.
- **내보내기:** 리포트를 PDF와 마크다운으로 저장합니다. 검증에서 뺀 지적과 이유, 사용량도 함께 들어갑니다.

## 어떻게 검사하나요
1. **규칙 검사:** AI 없이도 동작합니다. 코드에 들어간 비밀 값, 빈 예외 처리, 잠금 파일 누락처럼 패턴으로 찾을 수 있는 문제를 먼저 찾습니다.
2. **전문 에이전트 16명:** 보안, 안정성·기능, 규칙 계산, 실행 확인, 파일 연결, 놓친 문제 탐색, 코드 구조, 성능, 테스트, 기획 대조, 기획 검토, 요구사항, 논문 실험, 논문 구성, 글 검토, 실행 테스트를 각자 맡습니다.
3. **전문 지식 26개:** 파이썬, 자바스크립트, 자바, Go, C·C++, 리액트, 머신러닝, 돈·시간 계산 같은 언어와 분야별로 자주 나는 문제를 정리해 두고, 넣은 자료에 맞는 것만 골라 씁니다.
4. **규칙 계산:** 문서에 적힌 규칙마다 실제 값을 넣어 코드를 따라가 보고, 약속한 결과와 다르면 지적합니다. 계산한 기록은 리포트에서 볼 수 있습니다. 한 번 더 계산해 확인할지도 고를 수 있습니다.
5. **규칙 실제 실행(선택):** 실행 확인 에이전트가 확인용 코드를 써서 프로젝트의 코드를 임시 복사본에서 돌립니다. 실제 결과는 AI가 적은 글이 아니라 프로그램의 출력에서 가져옵니다. Python과 JavaScript·TypeScript를 지원하고, 컴퓨터에 Python 3이나 Node.js 22.15 이상이 있어야 합니다. 기본은 꺼져 있습니다.
6. **검증 에이전트:** 다른 에이전트가 낸 지적을 다시 확인해 틀린 것을 뺍니다. 뺀 지적과 이유도 리포트에 남깁니다.
7. **직접 실행(선택):** 프로젝트의 테스트와 빌드를 돌리고, 웹 프로그램은 내장 브라우저로 직접 눌러 봅니다.

### 점수는 AI가 정하지 않습니다
AI는 문제의 심각도만 판단합니다. 점수는 정해진 규칙으로 계산합니다.

| 심각도 | 감점 |
|---|---|
| 심각 | 20점 |
| 보통 | 12점 |
| 가벼움 | 5점 |

- 한 항목에 문제가 많으면 개수만으로 0점이 되지 않도록 네 번째 문제부터 감점을 줄입니다.
- 기능, 안정성, 보안 같은 핵심 항목이 낮으면 종합 점수는 그 항목보다 25점까지만 높게 줍니다. 다른 항목이 좋아도 핵심 문제가 가려지지 않게 하기 위해서입니다.

## 넣을 수 있는 것
| 종류 | 형식 |
|---|---|
| 코드 | 폴더 또는 파일. 파이썬, 자바스크립트·타입스크립트, 자바·코틀린, Go, Rust, C·C++, C#, Swift, PHP, Ruby 등과 주피터 노트북(.ipynb) |
| 문서 | PDF, DOCX, PPTX, HWPX, MD, TXT |
| 글 | 화면에 바로 붙여넣기 |

코드와 기획서를 함께 넣으면 기획한 대로 만들었는지도 대조합니다.

## 내려받기
[Releases](https://github.com/dlwnsqja04/OctaProof/releases/latest)에서 내 컴퓨터에 맞는 파일을 받아 압축을 풉니다.

| 컴퓨터 | 파일 |
|---|---|
| 맥 (애플 실리콘, M1 이후) | `OctaProof-mac-arm64.zip` |
| 윈도우 (64비트) | `OctaProof-windows-x64.zip` |

**처음 열 때 경고가 나오면**
유료 개발자 인증서로 서명하지 않은 앱이라 처음 열 때 경고가 나옵니다.
- 맥: 앱을 한 번 열어 경고를 본 뒤 시스템 설정 → 개인정보 보호 및 보안 → "그래도 열기"
- 윈도우: 파란 경고 창에서 추가 정보 → 실행

인텔 맥은 아래 [시작하기](#시작하기)의 순서로 직접 만들어 쓸 수 있습니다.

## 시작하기
소스 코드로 직접 실행하거나 앱을 만들 수 있습니다.

**필요한 것**
- Node.js 22.12 이상
- AI 분석을 쓰려면 Claude(Anthropic), OpenAI, Gemini 중 하나의 API 키. 키가 없어도 규칙 검사는 동작합니다.

```
git clone https://github.com/dlwnsqja04/OctaProof.git
cd OctaProof
npm install
npm start
```

앱이 열리면 **설정**에서 AI 회사를 고르고 API 키를 등록합니다. 쓸 수 있는 모델은 등록한 키로 불러옵니다.

**앱으로 만들기**
```
npm run package:mac        # 맥 (애플 실리콘)
npm run package:mac-intel  # 맥 (인텔)
npm run package:win        # 윈도우
```
`release` 폴더에 앱과 압축 파일이 생깁니다. 처음 열 때 나오는 경고는 위의 [내려받기](#내려받기)에 적은 방법으로 엽니다.

## API 키와 내 자료
- **API 키는 운영체제의 암호화 저장소로 보호합니다.** 맥은 키체인, 윈도우는 DPAPI를 씁니다. 이 저장소의 코드나 설정 파일에는 어떤 키도 들어 있지 않고, 앱도 키를 평문 파일로 남기지 않습니다.
- **리포트는 내 컴퓨터에만 저장합니다.** 따로 모으는 서버가 없습니다.
- **AI 분석을 켜면 넣은 코드와 문서가 설정에서 고른 AI 회사로 전송됩니다.** 키나 비밀번호로 보이는 값은 가리고 보내며, `.env` 파일의 내용은 보내지 않습니다. Gemini 무료 키는 넣은 내용이 Google 제품 개선에 쓰일 수 있으니, 공개하면 안 되는 자료는 유료 키로 검사하세요.
- **"직접 실행"은 격리되지 않고 내 컴퓨터에서 실행됩니다.** 믿을 수 있는 코드에만 쓰세요.
- **"규칙을 실제로 실행해 확인"은 원본이 아니라 임시 복사본에서 돕니다.** `.env`와 열쇠 파일은 복사하지 않고, 한 번에 20초가 지나면 멈춥니다. JavaScript와 맥에서는 임시 폴더 밖에 쓰지 못하게 막습니다. 막지 못한 환경이면 리포트에 적습니다. 그래도 완전한 격리는 아니니 믿을 수 있는 코드에만 쓰세요.
- API 요금은 각 AI 회사에 직접 냅니다. 작은 프로젝트(파일 10개 안팎)를 저렴한 모델로 한 번 검사하면 0.04~0.10달러 정도였습니다. 규칙을 실제로 실행하면 더 듭니다.

## 내 검사 규칙 추가하기
설정의 "스킬 폴더 열기"에 마크다운 파일을 넣으면 에이전트가 그 규칙도 함께 봅니다. 기본 지침은 `skills` 폴더에, 언어·분야별 지식은 `skills/knowledge` 폴더에 있습니다.

## 성능: 얼마나 잘 찾나요
### 시험한 방법
1. **제대로 동작하는 작은 프로젝트를 만듭니다.** 실제로 쓸 법한 프로그램을 주제로 정했습니다.
2. **버그를 7~8개 숨깁니다.** 숨긴 뒤에도 프로젝트에 원래 있던 테스트는 모두 통과합니다. 그래서 테스트만 돌려서는 버그가 있는지 알 수 없습니다. 버그처럼 보이지만 정상인 코드도 함께 넣습니다.
3. **OctaProof에 정답을 알려 주지 않고 검사시킵니다.** 저렴한 모델(gpt-6-luna)을 썼습니다.
4. **처음 풀었을 때의 결과만 셉니다.** 답을 보고 고친 뒤 다시 푼 결과는 넣지 않았습니다.

시험용 프로젝트와 숨긴 버그는 AI 코딩 도구 Claude와 함께 만들었습니다.

### 결과: 숨긴 버그 60개 중 52개 (87%)
![숨긴 버그를 종류별로 나눠 찾은 수와 놓친 수를 보여 주는 막대그래프](docs/performance.png)

파란 칸은 찾은 버그, 회색 칸은 놓친 버그입니다. 주황 칸은 일부러 숨기지 않았는데 찾아낸 오류입니다. 종류는 버그의 원인을 기준으로 하나씩만 골라 나눴습니다.

### 시험에 쓴 프로젝트
| 프로젝트 | 어떤 프로그램인가 | 숨긴 버그의 예 | 앱 버전 | 찾은 버그 |
|---|---|---|---|---|
| **공방 예약** (Python) | 작은 공방의 수업 예약, 할인, 환불, 강사 정산을 처리합니다. | 한 공방의 쿠폰이 다른 공방에서도 할인됨 | 1.2.7 | 7개 중 5개 |
| **스터디카페** (TypeScript) | 이용권, 충전금, 쿠폰, 좌석, 근무표를 관리합니다. | 1만 원으로 7천 원 결제가 두 번 됨 | 1.2.9 | 7개 중 6개 |
| **무인택배함** (Python) | 건물 입구 택배함의 보관, 알림, 수령, 요금을 맡습니다. 두 파일을 함께 봐야 보이는 버그만 숨겼습니다. | 1층 2번 칸을 2층 1번으로 안내함 | 1.2.10 | 7개 중 6개 |
| **도서 대출** (Java) | 작은 도서관의 대출, 반납, 연장, 예약, 연체료를 처리합니다. | 연장하면 반납 예정일이 오히려 당겨짐 | 1.3.3 | 7개 중 7개 |
| **기록 저장소** (Python) | 프로그램 안에 넣어 쓰는 작은 데이터베이스입니다. 갑자기 꺼져도 저장한 내용이 남아야 합니다. | 지운 값이 파일을 합친 뒤 되살아남 | 1.3.4 | 8개 중 7개 |
| **동시 편집** (TypeScript) | 여러 사람이 한 문서를 같이 고칠 때 서로의 변경을 맞춥니다. | 이모지를 넣고 되돌리면 글자 위치가 어긋남 | 1.3.4 | 8개 중 6개 |
| **수식 시트** (Python) | 엑셀처럼 수식을 넣은 표를 계산합니다. | 셀을 비워도 그 셀을 쓰는 수식이 옛 값을 보여 줌 | 1.3.6 | 8개 중 7개 |
| **거래소 체결** (TypeScript) | 한 종목의 매수·매도 주문을 받아 가격과 순서에 맞게 체결합니다. 규칙을 실제로 실행하는 기능을 켜고 검사했습니다. | 나눠 체결하면 수수료 3원이 0원이 됨 | 1.4.1 | **8개 중 8개** |

- **실제 실행을 넣은 이유:** 수식 시트에서 놓친 버그는 AI가 규칙을 두 번 계산해 두 번 다 틀리게 계산한 것이었습니다. 그래서 1.4.0부터 코드를 직접 돌려 확인하는 기능을 넣었고, 그 뒤 처음 보는 거래소 체결에서는 모두 찾았습니다.
- **틀린 지적도 있었습니다:** 동시 편집에서 맞는 코드를 버그라고 한 것이 1건, 도서 대출과 거래소 체결에서 있는 테스트를 없다고 한 것이 1건씩입니다. 거래소 체결에서는 현실에서 거의 생기지 않는 문제를 심각하다고 과장한 것도 1건 있었습니다.

### 만든 쪽도 몰랐던 오류 5개
일부러 숨긴 버그와 별개로 찾아낸 오류입니다. 시험용 프로젝트에서 나온 4개는 문제를 낸 쪽도 모르고 있었습니다.

| 오류 | 어디서 |
|---|---|
| 영업시간이 아닌 새벽에도 예약이 확정됨 | 공방 예약 |
| 주문 수량을 0으로 바꾸면 취소돼야 하는데 거절함 | 거래소 체결 |
| 저장한 값의 종류가 다시 열면 바뀜 (튜플이 리스트가 됨) | 기록 저장소 |
| 저장한 뒤 원본을 고치면 저장소 안의 값까지 바뀜 | 기록 저장소 |
| 폭우인데 비 타이어로 바꾸라는 안내가 빠짐 | F1 AI Race Engineer |

[F1 AI Race Engineer](https://github.com/dlwnsqja04/F1_AI_Race_Engineer)는 시험용이 아니라 직접 만든 실제 프로젝트로, F1 25 게임의 주행 데이터를 받아 드라이버에게 전략을 알려 주는 앱입니다. 이 프로젝트에서 나온 기능 지적 16건을 코드와 하나씩 대조해 보니 12건이 맞고, 3건은 애매하고, 1건은 틀렸습니다.

### 이 결과를 볼 때 주의할 점
- 시험마다 문제의 난이도와 앱 버전이 달라서, 점수를 서로 비교해 실력이 올랐다고 말할 수는 없습니다.
- 작은 프로젝트 몇 개로 확인한 결과라 일반적인 성능으로 볼 수 없습니다. 다른 사람이 만든 코드로는 아직 확인하지 못했습니다.

## 현재 한계
- **영어 리포트의 정확도는 아직 재지 않았습니다.** 위의 성능은 모두 한국어로 검사한 결과입니다. 검사 지침은 두 언어가 같고 결과를 쓰는 언어만 다릅니다.
- **AI의 결과는 실행할 때마다 달라질 수 있습니다.** 같은 자료도 점수가 다르게 나올 수 있습니다.
- 실제 실행은 적은 수의 시험으로만 확인했습니다. 화면, 서버, 외부 서비스가 있어야 하는 규칙은 실행하지 못합니다.
- 예상 요금은 참고용입니다. 큰 프로젝트에서는 더 어긋날 수 있고, 요금을 모르는 모델은 토큰 수만 보여 줍니다.
- 검증 에이전트가 맞는 지적을 틀렸다고 판단해 빼는 경우가 있습니다. 뺀 지적과 이유는 리포트에 남으니 함께 확인하세요.
- 실행 테스트의 화면 조작은 웹 프로그램만 지원합니다.
- 스캔한 이미지 PDF와 예전 한글 파일(.hwp)은 읽지 못합니다. HWPX로 저장해 넣으세요.
- 윈도우는 빌드만 확인했고 실제 기기에서 충분히 써 보지 못했습니다.

## 구조
| 위치 | 역할 |
|---|---|
| `src/shared` | 평가 기준, 점수 계산, 그래프, 언어(`lang.ts`, `en.ts`) |
| `src/main/analyzers` | AI 없이 동작하는 규칙 검사 |
| `src/main/ai` | Claude·OpenAI·Gemini 연결, 에이전트, 스킬 불러오기 |
| `src/main/orchestrator.ts` | 전체 검사 순서와 에이전트 지휘 |
| `src/main/runner.ts`, `browser.ts` | 프로그램 실행과 화면 테스트 |
| `src/main/lab.ts` | 확인용 코드를 임시 복사본에서 실행 |
| `src/renderer` | 화면 (React) |
| `skills` | 전문 에이전트의 검사 지침 |
| `skills/knowledge` | 언어와 분야별 전문 지식 |

Electron, React, TypeScript로 만들었습니다.

## 라이선스
[Apache License 2.0](LICENSE)입니다. 라이선스 글과 저작권 표시([NOTICE](NOTICE))를 남기고, 고친 파일에는 고쳤다고 적으면 누구나 쓰고, 고치고, 나눌 수 있습니다.

---

# OctaProof (English)

> Checked against eight criteria, proven with evidence.

**Write code with Codex and Claude Code. Review it with OctaProof.** Save your subscription limit for development, and leave reviews to a low-cost model.

### ⬇️ Download (v1.6.1)
**[Mac (Apple silicon)](https://github.com/dlwnsqja04/OctaProof/releases/latest/download/OctaProof-mac-arm64.zip)** · **[Windows (64-bit)](https://github.com/dlwnsqja04/OctaProof/releases/latest/download/OctaProof-windows-x64.zip)**

Unzip the file and open the app. If you see a warning the first time, read [how to open it](#installing).

> **Supported languages:** Korean and English. You can switch in Settings, and the app and new reports use the language you choose. The reports shown below were made in Korean and translated to show the English app.

OctaProof is a desktop app for Mac and Windows. Give it code, a product plan, a research paper or any other text, and a team of specialist AI agents reviews it and shows what is weak and why, with evidence.

![First screen of a report](docs/report-en.png)

![Strengths, weaknesses and what to fix first](docs/findings-en.png)

![Table comparing what the documentation promises with what the code actually does when run](docs/executed-en.png)

## Why I made it
Subscriptions to AI coding tools have usage limits, and asking for a code review uses them up too. In December 2026, ChatGPT and Codex also began sharing one limit, so the more reviews you ask for, the less you have left for development.

OctaProof reviews with an API key you add yourself, not with your subscription limit. It splits the work among agents running on a low-cost model and then verifies the results. Reviewing one small project cost about $0.04 to $0.10.

## What it does
- **Balance at a glance:** Scores features, code quality, stability, security, tests, dependencies, performance and match with the plan, and draws them as a polygon chart. Plans, papers and other text are judged by criteria that suit them.
- **Findings need evidence:** Every AI finding quotes the file and line. If the quoted text is not in your material, the finding is thrown away.
- **How to fix it:** Each deduction explains why it is a problem and how to fix it, and the app lists what to fix first.
- **Runs the rules for real (optional):** Instead of only reasoning about what the documentation promises, the AI writes small test scripts, runs your code and compares the results.
- **Estimated cost:** Shows a range of tokens and cost before a review starts, and what each step actually used when it ends.
- **Compare reviews:** Review again after making changes to see which problems were solved and which are new.
- **Export:** Saves reports as PDF or Markdown, including the findings that were rejected, the reasons, and usage.

## How a review works
1. **Rule checks:** These work without AI. They find problems that follow a pattern, such as secrets in code, empty exception handlers and missing lock files.
2. **16 specialist agents:** Security, stability and features, rule calculation, rule execution, links between files, missed problems, code structure, performance, tests, plan matching, plan review, requirements, paper experiments, paper structure, writing review and run testing.
3. **26 knowledge packs:** Common problems by language and field, such as Python, JavaScript, Java, Go, C/C++, React, machine learning, and money and time calculations. Only the ones that fit your material are used.
4. **Rule calculation:** For each rule in the documentation, an agent follows the code with real values and reports any result that differs from the promise. The calculations appear in the report. You can choose to have them calculated a second time.
5. **Rule execution (optional):** An agent writes test scripts and runs your code in a temporary copy. Results come from the program's output, not from what the AI wrote. Supports Python and JavaScript/TypeScript, and needs Python 3 or Node.js 22.15 or later on your computer. Off by default.
6. **Verification agent:** Checks the other agents' findings again and removes the wrong ones. Removed findings and the reasons stay in the report.
7. **Direct run (optional):** Runs your project's tests and build, and clicks through web apps in a built-in browser.

### The AI does not set the score
The AI only judges how serious a problem is. Fixed rules calculate the score.

| Severity | Deduction |
|---|---|
| Critical | 20 points |
| Major | 12 points |
| Minor | 5 points |

- From the fourth problem in one category, deductions get smaller, so that the number of problems alone does not bring the score to 0.
- If a key category such as features, stability or security is low, the overall score can be at most 25 points above it. This keeps good results elsewhere from hiding a key problem.

## What you can review
| Type | Formats |
|---|---|
| Code | Folders or files. Python, JavaScript/TypeScript, Java/Kotlin, Go, Rust, C/C++, C#, Swift, PHP, Ruby and more, plus Jupyter notebooks (.ipynb) |
| Documents | PDF, DOCX, PPTX, HWPX, MD, TXT |
| Text | Paste it directly into the app |

If you add code and a plan together, the app also checks whether the code matches the plan.

## Installing
Download the file for your computer from [Releases](https://github.com/dlwnsqja04/OctaProof/releases/latest) and unzip it.

| Computer | File |
|---|---|
| Mac (Apple silicon, M1 or later) | `OctaProof-mac-arm64.zip` |
| Windows (64-bit) | `OctaProof-windows-x64.zip` |

**If you see a warning the first time**
The app is not signed with a paid developer certificate, so a warning appears the first time you open it.
- Mac: Open the app once to see the warning, then go to System Settings → Privacy & Security → "Open Anyway"
- Windows: In the blue warning window, choose More info → Run anyway

On an Intel Mac, you can build the app yourself by following [Getting started](#getting-started).

## Getting started
You can run the app or build it from source.

**What you need**
- Node.js 22.12 or later
- For AI analysis, an API key from Claude (Anthropic), OpenAI or Gemini. Rule checks work without a key.

```
git clone https://github.com/dlwnsqja04/OctaProof.git
cd OctaProof
npm install
npm start
```

When the app opens, choose an AI company in **Settings** and add your API key. The list of available models is loaded with that key.

**Building the app**
```
npm run package:mac        # Mac (Apple silicon)
npm run package:mac-intel  # Mac (Intel)
npm run package:win        # Windows
```
The app and zip file are created in the `release` folder. If you see a warning the first time, follow the steps in [Installing](#installing).

## API keys and your material
- **API keys are protected by your operating system's encrypted storage:** Keychain on Mac and DPAPI on Windows. There are no keys in this repository's code or settings, and the app does not save keys as plain text files.
- **Reports are stored only on your computer.** There is no server that collects them.
- **When AI analysis is on, the code and documents you add are sent to the AI company you chose in Settings.** Values that look like keys or passwords are hidden first, and the contents of `.env` files are not sent. With a free Gemini key, what you send may be used to improve Google products, so use a paid key for anything that must stay private.
- **"Direct run" runs on your computer without isolation.** Use it only with code you trust.
- **Rule execution uses a temporary copy, not your original files.** It does not copy `.env` or key files, and stops each run after 20 seconds. For JavaScript, and on Mac, writing outside the temporary folder is blocked. If it could not be blocked, the report says so. This is still not full isolation, so use it only with code you trust.
- You pay API fees directly to the AI company. Reviewing a small project (about 10 files) with a low-cost model cost about $0.04 to $0.10. Rule execution costs more.

## Adding your own rules
Put Markdown files in the folder that opens from "Open the skills folder" in Settings, and the agents will follow those rules too. The built-in instructions are in `skills`, and the language and field knowledge is in `skills/knowledge`.

## Performance: how well does it find bugs?
### How it was tested
1. **Build a small project that works correctly.** Each one is based on a program people might really use.
2. **Hide 7 or 8 bugs in it.** The project's own tests still pass, so running the tests does not reveal that there are bugs. Correct code that looks like a bug is added too.
3. **Have OctaProof review it without the answers.** A low-cost model (gpt-6-luna) was used.
4. **Count only the first attempt.** Later attempts, made after improving the app with the answers in hand, are not included.

The test projects and hidden bugs were made together with Claude, an AI coding tool.

### Result: 52 of 60 hidden bugs found (87%)
![Bar chart of hidden bugs found and missed, by type of bug](docs/performance-en.png)

Blue squares are bugs that were found and gray squares are bugs that were missed. Orange squares are errors that were found although nobody had hidden them. Each bug is counted under one type, based on its cause.

### The test projects
| Project | What it is | Example of a hidden bug | App version | Found |
|---|---|---|---|---|
| **Workshop booking** (Python) | Handles class bookings, discounts, refunds and teacher payments for a small craft workshop. | One workshop's coupon also worked at another workshop | 1.2.7 | 5 of 7 |
| **Study cafe** (TypeScript) | Manages passes, prepaid balance, coupons, seats and staff schedules. | 10,000 won paid for two purchases of 7,000 won | 1.2.9 | 6 of 7 |
| **Parcel lockers** (Python) | Handles storage, notifications, pickup and fees for lockers at a building entrance. It contains only bugs that show up when two files are read together. | Locker 2 on floor 1 was announced as locker 1 on floor 2 | 1.2.10 | 6 of 7 |
| **Library loans** (Java) | Handles loans, returns, renewals, reservations and late fees for a small library. | Renewing a book moved its due date earlier | 1.3.3 | 7 of 7 |
| **Record store** (Python) | A small database used inside a program. Saved data must survive a sudden shutdown. | A deleted value came back after files were merged | 1.3.4 | 7 of 8 |
| **Collaborative editing** (TypeScript) | Combines changes when several people edit one document at the same time. | Undoing after adding an emoji shifted text positions | 1.3.4 | 6 of 8 |
| **Formula sheet** (Python) | Calculates a table with formulas, like Excel. | Clearing a cell left old values in formulas that used it | 1.3.6 | 7 of 8 |
| **Order matching** (TypeScript) | Matches buy and sell orders for one stock by price and order of arrival. Reviewed with rule execution on. | A fee of 3 won became 0 when an order was filled in parts | 1.4.1 | **8 of 8** |

- **Why rule execution was added:** In the formula sheet, the AI calculated one rule twice and got it wrong both times, so it missed that bug. Version 1.4.0 added running the code for real. In order matching, a new project tested after that, it found every bug.
- **There were wrong findings too:** One finding in collaborative editing called correct code a bug. Library loans and order matching each had one finding that said tests were missing when they were not. In order matching, one more finding called a problem critical although it would almost never happen in practice.

### Five errors even the makers did not know about
These were found in addition to the hidden bugs. The makers of the tests did not know about the four in the test projects.

| Error | Where |
|---|---|
| Bookings were confirmed even at dawn, outside opening hours | Workshop booking |
| Changing an order's quantity to 0 was refused when it should have canceled the order | Order matching |
| A saved value changed type after reopening (a tuple became a list) | Record store |
| Editing the original after saving also changed the value inside the store | Record store |
| The advice to switch to rain tires was missing in heavy rain | F1 AI Race Engineer |

[F1 AI Race Engineer](https://github.com/dlwnsqja04/F1_AI_Race_Engineer) is not a test project. It is a real project of mine that reads driving data from the game F1 25 and gives the driver strategy advice. I checked its 16 feature findings against the code one by one: 12 were right, 3 were unclear and 1 was wrong.

### Keep in mind
- The tests differ in difficulty and app version, so the scores cannot be compared with each other to show improvement.
- These results come from a few small projects and do not show performance in general. The app has not been tested yet on code written by other people.

## Current limits
- **Accuracy has not been measured for English reports yet.** All the results above come from reviews in Korean. The review instructions are the same in both languages, and only the language of the output changes.
- **AI results can change from run to run.** The same material can get a different score.
- Rule execution has been confirmed in only a small number of tests. It cannot run rules that need a screen, a server or an outside service.
- The estimated cost is only a guide. It can be further off for large projects, and models with unknown prices show tokens only.
- The verification agent sometimes removes a correct finding. Removed findings and the reasons stay in the report, so check them too.
- Clicking through screens in a direct run works only for web apps.
- Scanned image PDFs and old Hangul files (.hwp) cannot be read. Save them as HWPX first.
- The Windows version has been built but not used enough on a real device.

## Structure
| Location | Role |
|---|---|
| `src/shared` | Criteria, score calculation, charts, languages (`lang.ts`, `en.ts`) |
| `src/main/analyzers` | Rule checks that work without AI |
| `src/main/ai` | Claude, OpenAI and Gemini connections, agents, skill loading |
| `src/main/orchestrator.ts` | Order of the review and direction of the agents |
| `src/main/runner.ts`, `browser.ts` | Running programs and testing screens |
| `src/main/lab.ts` | Running test scripts in a temporary copy |
| `src/renderer` | Interface (React) |
| `skills` | Instructions for the specialist agents |
| `skills/knowledge` | Knowledge by language and field |

Built with Electron, React and TypeScript.

## License
Released under the [Apache License 2.0](LICENSE). You may use, change and share it as long as you keep the license and the copyright notice ([NOTICE](NOTICE)) and mark the files you changed.
