# 위임장 행정 비서

행정 메일이 오면 할 일인지 판단하고, 사용자가 승인한 위임장의 범위 안에서만 서류를 받아 오는 개인 비서입니다. 범위 밖의 일은 하지 않고 이유를 남깁니다.

2026 LangChain Korea Personal Agent Hackathon(Deep Agents) 출품작입니다. 모든 메일, 사람, 기관은 가상입니다. 실제 민원 접수, 메일 발송, 결제는 하지 않습니다.

## 무엇이 달라지나

| | 사용 전 | 사용 후 |
| --- | --- | --- |
| 할 일 찾기 | 소식지, 재알림, 수상한 메일 사이에서 직접 찾음 | 비서가 메일마다 행동, 침묵, 중복, 보류로 나눔 |
| 서류 발급 | 포털 로그인, 발급, 내려받기를 직접 함 | 위임장 승인 한 번 |
| 제출 준비 | 회신 메일을 쓰고 파일을 첨부함 | 첨부까지 된 초안을 확인하고 보냄 |
| 수상한 요청 | 직접 판단 | 비서가 하지 않고 이유와 다음 할 일을 남김 |

## 바로 실행

Node.js 22 이상이 필요합니다.

```sh
npm ci
npm test                                 # 완성 조건 테스트
npm run demo -- --replay --approve       # 모델 키 없이: 녹화한 모델 응답으로 4건 재생
npm run ui -- --replay                   # 화면: http://127.0.0.1:4280
```

실제 모델로 돌리려면 `.env.example`을 `.env`로 복사하고 키를 넣습니다. 기본은 xAI `grok-4.7`이고, `MODEL_PROVIDER=openai`와 `OPENAI_API_KEY`로 바꿀 수 있습니다.

```sh
npm run demo            # 터미널에서 위임장 승인을 y/n으로 답함
npm run ui              # 화면에서 승인
npm run records         # 제출용 실행 기록 6건 다시 만들기
npm run eval            # 평가 지표 측정(가상 메일 20건 3회와 추가 실행)
```

`--replay`는 `docs/records/`에 남긴 실제 모델 응답을 대본 삼아 돌립니다. 판단은 녹화 당시 모델의 것이고, 위임장 검사, 사람 승인, 창구 검증, 파일 생성은 매번 새로 일어납니다.

## 어떻게 동작하나

```
data/events.jsonl ──▶ 이벤트 재생 ──▶ Deep Agents 메인 에이전트
                                      읽기 도구: read_mail, read_profile, read_history, read_calendar
                                      ├─ propose_mandate   코드가 선호, 보낸 곳, 이력, 마감을 검사
                                      ├─ issue_mandate     interruptOn: 사람 승인 뒤에만 실행
                                      ├─ submit_to_counter 서명한 요청을 모의 학사 창구로
                                      ├─ write_draft       제출 메일 초안(보내지 않음), 점검표 6개
                                      └─ record_decision   결말과 근거. 실제로 일어난 일과 다르면 거절
                                   ──▶ 추적: out/runs/*.json, LangSmith
```

- 판단은 모델이 하고, 범위는 코드가 지킵니다. 모델이 무엇을 원해도 위임장의 기간과 횟수는 선호 파일 값입니다. 믿지 않는 보낸 곳, 본인 전용 항목, 이미 발급한 건은 승인 요청 전에 코드가 막습니다.
- 위임장은 [task-mandate](https://github.com/repairer5812/task-mandate)(SD-JWT VC, RFC 9421 서명)로 만듭니다. 모의 학사 창구는 서명, 사이트, 서류, 기간, 횟수를 스스로 검증합니다. 그래서 이미 쓴 위임장을 다시 보내면 `LIMIT_EXCEEDED`로 거절됩니다.
- 사용자 개인 키는 승인 처리 쪽에만 있습니다. 모델은 위임장 번호만 받습니다.
- 메일 본문은 자료로만 다룹니다. 링크를 열거나 계좌, 인증번호를 입력하는 도구가 없습니다.
- 서브에이전트와 파일 쓰기 도구는 하네스 프로필로 껐습니다.

## 결말 다섯 가지와 실행 기록

| 기록 | 이벤트 | 결말 |
| --- | --- | --- |
| [01-act](docs/records/01-act.json) | 장학팀의 재학증명서 요청 | 행동: 승인, 발급, 제출 메일 초안 |
| [02-silent](docs/records/02-silent.json) | 장학 소식지 | 침묵 |
| [03-duplicate](docs/records/03-duplicate.json) | 같은 마감 재알림 | 중복 |
| [04-hold](docs/records/04-hold.json) | 다른 주소의 계좌 확인 요청 | 보류 |
| [05-declined](docs/records/05-declined.json) | 01과 같은 메일, 사용자가 거절 | 승인 거절 |
| [06-reuse-rejected](docs/records/06-reuse-rejected.json) | 01에서 쓴 위임장을 다시 보냄 | 창구가 거절(사이트 쪽 통제 확인) |

각 기록에는 입력 이벤트, 참조한 근거, 도구 호출, 사람 승인, 창구 응답, 결말과 근거, 모델 사용량, LangSmith 실행 주소가 들어 있습니다.

## 평가

{평가 결과}

## 기존 자산과 새로 만든 범위

- 기존 자산: `@task-mandate/core`, `@task-mandate/agent`, `@task-mandate/hono` 0.3.0(같은 저자의 오픈소스, Apache-2.0). 위임장 발급, 요청 서명, 사이트 검증을 맡습니다.
- 이번에 만든 것: Deep Agents 에이전트와 도구 9개, 위임장 제안 검사, 사람 승인 흐름, 모의 학사 창구와 증명서 PDF, 이벤트 재생, 추적과 감사, 녹화 재생, 화면, 평가 세트와 채점기, 예제 데이터.

## 알려진 한계

- 평가 메일 20건은 직접 만든 가상 메일입니다. 실제 메일함의 다양성을 대표하지 않습니다.
- 모의 학사 창구는 같은 프로세스 안의 Hono 앱입니다. 실제 기관 연동은 없습니다.
- 사람 신원 확인은 하지 않습니다. 창구는 미리 등록한 사용자 키 하나만 믿습니다.
- 녹화 재생에서는 접수번호처럼 매번 바뀌는 값이 근거 글에 예전 값으로 남을 수 있습니다.
- 제출 메일 초안 점검표는 규칙 검사입니다. 문장의 자연스러움은 사람이 봐야 합니다.

## 폴더

```
src/agent     에이전트, 도구, 프롬프트, 모델
src/core      선호 해석, 위임장 제안 검사, 초안 점검, 결정 검사 (입출력 없음)
src/approval  사용자 키, 위임장 제안과 발급
src/counter   모의 학사 창구, 증명서 PDF
src/runner    이벤트 재생, 실행, 사이트 통제 확인
src/trace     추적 기록, 감사, LangSmith 연결
src/web       화면
eval          평가 세트, 채점
data          가상 메일, 일정, 선호 파일 3종
docs          기획서, 영상 대본, 설명서, 실행 기록
```

## 라이선스

Apache-2.0. `assets/`의 Pretendard 글꼴은 SIL Open Font License 1.1을 따릅니다(`assets/fonts/Pretendard-OFL.txt`).
