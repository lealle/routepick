# R3. AI 일정 생성을 "작업 + 조회"로 바꾸기

## 무엇이 문제였나
- 프론트(`SurveyFourPage.jsx`, `map.jsx`)가 FastAPI `/generate`를 직접 부르고, Gemini·SerpAPI·경로 최적화가 끝날 때까지 한 요청으로 기다립니다.
- 새로고침하거나 버튼을 다시 누르면 같은 생성이 또 돌아 비용이 두 번 듭니다.
- 생성이 얼마나 걸렸는지, 실패했는지 서버에 남는 기록이 없습니다.

## 바꾼 것 (Spring 쪽)
```
POST /api/ai/generations  {destination:[..], days, tags:[..]}
  └─ 조건 정리(공백·태그 순서) → SHA-256 → active_key = 사용자ID:해시
  └─ 진행 중인 같은 작업이 있으면 그 작업을 돌려줌 (deduplicated=true)
  └─ 없으면 ai_generation_job에 PENDING 저장 → 전용 스레드 풀에 넘김 → 202 + Location
       (풀과 대기열이 모두 차면 작업을 BUSY로 끝내고 503 + Retry-After: 10)

ai-gen-* 스레드: PENDING→RUNNING (짧은 트랜잭션)
                 FastAPI /generate 호출 (트랜잭션 없음, 연결 2초·응답 90초 제한)
                 DONE(결과 JSON 저장) 또는 FAILED(코드 + 짧은 문구)

GET /api/ai/generations/{jobId}  → 내 작업만. DONE이면 result에 FastAPI 응답 그대로
```

| 파일 | 역할 |
| --- | --- |
| `ai/domain/AiGenerationJob` | 작업 테이블. `active_key` 유니크 제약으로 진행 중 중복을 DB가 막음, `@Version` |
| `ai/service/AiGenerationJobService` | 등록·중복 처리·조회·시간 초과 |
| `ai/service/AiGenerationRunner` | 실제 실행. 상태 변경만 트랜잭션으로 감쌈 |
| `ai/client/AiServerClient` | FastAPI 호출. 타임아웃, 오류 본문 숨김 |
| `ai/AiGenerationConfig`, `AiGenerationProperties` | 전용 스레드 풀(2~4개, 대기 20), 설정 기본값 |
| `ai/controller/*` | API와 이 API 전용 오류 응답(400·404·503) |

### 중복 방지를 두 겹으로 한 이유
1. 먼저 `findByActiveKey`로 찾습니다. 대부분의 새로고침·연타는 여기서 걸립니다.
2. 두 요청이 거의 동시에 들어오면 둘 다 "없음"을 보고 저장하려 합니다. 이때 `active_key` 유니크 제약이 하나만 통과시키고,
   진 쪽은 `DataIntegrityViolationException`을 잡아 이긴 쪽 작업을 돌려줍니다.
   - **측정:** 같은 조건 10개 동시 요청 테스트에서, 유니크 제약을 뺀 코드는 3번 모두 작업 10개가 생겼고, 넣은 코드는 5번 모두 1개였습니다.
3. 작업이 끝나면 `active_key`를 null로 비웁니다. Oracle은 유니크 열에 NULL 여러 개를 허용하므로 "진행 중일 때만 유니크"가 됩니다.

### 멈춘 작업 처리
서버가 생성 도중 재시작되면 RUNNING으로 남아 같은 조건을 영원히 막을 수 있습니다. 그래서 5분(응답 제한 90초보다 넉넉히)이
지난 진행 중 작업은 조회하거나 같은 조건으로 다시 요청할 때 `TIMEOUT`으로 끝냅니다. 늦게 도착한 결과는 상태 검사와 `@Version`으로 버립니다.
5분은 기다린 시간과 만드는 시간에 따로 적용합니다. 5분 넘게 기다린 작업은 시작하지 않고 `TIMEOUT`으로 끝내고, 시작한 작업은 그때부터 5분을 받습니다.
동시에 4건을 처리합니다. 예전 기본값(2~4)은 대기열 20칸이 다 찬 뒤에야 2건을 넘겼습니다.
만든 지 7일이 지난 작업은 `ExpiredDataCleanup`이 하루에 한 번 지웁니다. 같은 삭제를 두 번 해도 결과가 같아 서버가 여러 대여도 잠금이 필요 없습니다.

## 검증 방법
```bash
cd Backend/sts/SmartRoutePlanner
gradle test --tests 'com.example.project.ai.*'
```
- `AiGenerationJobServiceTest`(10, H2 Oracle 모드 실제 DB): 등록→완료, 진행 중 중복, 정리 후 같은 조건, 다른 사용자·조건,
  끝난 뒤 새 작업, **10개 동시 요청 → 작업 1개**(5회 반복 통과), AI 실패, 대기열 가득 → BUSY, 5분 초과 → TIMEOUT, 남의 작업 404
- `AiServerClientTest`(4): 요청 JSON 모양, 500 응답 본문 숨김, 시간 초과·연결 실패 구분, 잘못된 응답
- `AiGenerationControllerTest`(6): 202·Location, 400, 503·Retry-After, DONE 결과, FAILED 코드, 404
- `AiGenerationRequestTest`(2), `AiGenerationConfigTest`(2): 조건 정리, 기본값, 풀이 차면 거절
- 부하: `loadtest/k6/ai-generation.js` (실행 안 함. 서버·AI 서버·토큰 필요)

## 운영 DB에 필요한 테이블 (Oracle, 직접 실행 필요)
`ddl-auto` 설정이 저장소에 없어 자동 생성 여부를 모릅니다. 수동으로 만들 경우:
```sql
CREATE TABLE ai_generation_job (
  id            VARCHAR2(36)  PRIMARY KEY,
  user_id       NUMBER(10)    NOT NULL,
  request_hash  VARCHAR2(64)  NOT NULL,
  request_json  CLOB          NOT NULL,
  status        VARCHAR2(16)  NOT NULL,
  active_key    VARCHAR2(80),
  result_json   CLOB,
  error_code    VARCHAR2(40),
  error_message VARCHAR2(200),
  created_at    TIMESTAMP WITH TIME ZONE NOT NULL,
  started_at    TIMESTAMP WITH TIME ZONE,
  finished_at   TIMESTAMP WITH TIME ZONE,
  version       NUMBER(19),
  CONSTRAINT uk_ai_job_active_key UNIQUE (active_key)
);
CREATE INDEX idx_ai_job_user_created ON ai_generation_job (user_id, created_at);
```

## 프론트에서 할 일 (이번 PR에서 하지 않음)
`SurveyFourPage.jsx`의 `fetch('/py/generate', …)`를 아래처럼 바꿉니다. 로그인 토큰이 필요합니다.
```js
const res = await axios.post('/sts/api/ai/generations', generateRequest);   // 202
let job = res.data;
while (job.status === 'PENDING' || job.status === 'RUNNING') {
  await new Promise(r => setTimeout(r, job.pollAfterMs ?? 2000));
  job = (await axios.get(`/sts/api/ai/generations/${job.jobId}`)).data;
}
if (job.status === 'DONE') navigate('/map', { state: { generateRequest, aiResult: job.result } });
else alert(job.error?.message ?? '일정 생성에 실패했습니다.');
// 503이면 Retry-After 초 뒤에 다시 시도
```
`map.jsx`가 `/py/generate`를 다시 부르는 부분도 `aiResult`를 쓰도록 바꿔야 같은 생성이 두 번 돌지 않습니다.

## 다음 단계
- R4: FastAPI는 Spring만 부를 수 있게(내부 API 키), 사용자별 생성 횟수 제한(Bucket4j)
- 오래된 작업 행 정리(예: 30일), 생성 소요 시간 지표(Actuator 도입 후)
- 폴링 대신 SSE (필요해지면)
