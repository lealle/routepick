# R4. AI 서버 앞단 정리: 내부 키 + 사용자별 횟수 제한

R3(PR #10) 위에 쌓은 변경입니다. R3를 먼저 보고 이 문서를 보세요.

## 무엇이 문제였나
- FastAPI 서버에 인증이 없고 CORS가 `*`, `uvicorn`이 `0.0.0.0`으로 떠 있어, 주소만 알면 누구나 `/generate`·`/optimize`·`/nearby`를 불러
  Gemini·SerpAPI 비용을 쓸 수 있습니다.
- 오류 응답에 `str(e)`가 그대로 실려 외부 API 응답이나 설정 이름이 밖으로 나갈 수 있습니다.
- 로그인한 사용자라도 생성 버튼을 계속 누르면 비용 상한이 없습니다.

## 바꾼 것
```
브라우저 ──(JWT)──▶ Spring /api/ai/generations, /api/ai/optimize, /api/ai/nearby
                     ├─ 사용자별 횟수 제한 (Bucket4j 토큰 버킷) → 넘으면 429 + Retry-After
                     └─ X-Internal-Api-Key 붙여서 ──▶ FastAPI (127.0.0.1:8000)
                                                       └─ 키가 없거나 틀리면 401
```

### FastAPI (`Backend/python`)
- `modules/internal_auth.py`: 순수 ASGI 미들웨어. `X-Internal-Api-Key`를 `hmac.compare_digest`로 비교.
  **키를 설정하지 않으면 모든 요청을 503으로 거절**합니다(기본이 막기). 로컬 개발만 `AI_ALLOW_NO_KEY=true`로 끌 수 있습니다.
- `server.py`, `main_api.py`: 미들웨어 등록, CORS는 `CORS_ALLOWED_ORIGINS`에 적은 주소만(기본 없음, `*`는 무시),
  오류 응답은 `GENERATION_FAILED`·`NEARBY_FAILED` 코드만, `uvicorn`은 기본 `127.0.0.1`·reload 꺼짐.
- `.env.example`: 필요한 환경변수 목록(값 없음).

### Spring
- `AiServerClient`: 설정한 내부 키를 모든 호출에 붙임. 키가 비어 있으면 시작할 때 경고.
- `AiRateLimiter`: 사용자별·종류별 토큰 버킷.
  - 일정 생성: 1분 3번(20초마다 1번씩 다시 참) + 하루 20번
  - 재최적화·주변 맛집: 1분 20번 + 하루 200번
  - 일정 생성은 **새 작업을 만들 때만** 차감합니다. 새로고침으로 진행 중 작업을 돌려받는 건 세지 않습니다.
- `AiAssistController`: `POST /api/ai/optimize`, `POST /api/ai/nearby`. 장소 100개 상한, 응답 그대로 전달.
  AI 서버가 늦으면 504, 실패하면 502(상세 없이 코드만).
- `AiGenerationProperties`: 위 값들을 `app.ai-generation.*`로 바꿀 수 있음. `toString()`에서 내부 키를 가림.

## 설정 (운영)
```properties
# Spring (환경변수로 넣는 것을 권장: APP_AI_GENERATION_INTERNAL_API_KEY)
app.ai-generation.base-url=http://127.0.0.1:8000
app.ai-generation.internal-api-key=${AI_INTERNAL_API_KEY}
```
```bash
# FastAPI .env
INTERNAL_API_KEY=<Spring과 같은 값>   # python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```
EC2 보안 그룹에서 8000 포트는 열지 않습니다(같은 서버면 127.0.0.1로 충분). 다른 서버에 둘 때만 Spring 서버의 보안 그룹에서 오는 요청만 허용합니다.

## 검증 방법
```bash
cd Backend/python && python3 -m unittest discover -s tests -t . -v     # 9개, 표준 라이브러리만 사용
cd Backend/sts/SmartRoutePlanner && gradle test --tests 'com.example.project.ai.*'   # 34개
```
- `tests/test_internal_auth.py`(9): 맞는 키 통과, 헤더 대소문자, 없음·틀림·빈 값 401, 키 미설정 503, 명시적 개발 모드, 사전 요청, 설정 읽기, CORS `*` 제거
- `AiRateLimiterTest`(3): 1분 3번·네 번째 거절·21초 뒤 회복, 하루 20번·다음 날 회복, 사용자·종류별 분리
- `AiGenerationRateLimitTest`(2): 진행 중 작업 반환은 차감 안 함, 저장 전에 차감·초과면 저장 안 함
- `AiAssistControllerTest`(4): 전달, 장소 101개 400, 429·Retry-After, 504·502
- `AiServerClientTest`에 내부 키 헤더·설정 출력 시 키 가림 추가

수동 확인(실행 안 함): FastAPI를 키와 함께 띄우고 `curl -X POST localhost:8000/generate`가 401, Spring을 거친 호출은 성공하는지.

## 병합 전 확인
- **프론트를 함께 바꿔야 합니다.** 지금 프론트는 `/py/generate`, `/py/optimize`, `/py/nearby`를 직접 부르므로, 이 PR이 들어가면 키가 없어 모두 401이 됩니다.
  `/sts/api/ai/generations`(R3 문서의 폴링 예시), `/sts/api/ai/optimize`, `/sts/api/ai/nearby`로 바꿔야 합니다. 요청·응답 모양은 같습니다.
- 버킷은 서버 메모리에 있어 서버가 한 대일 때만 정확합니다. 여러 대가 되면 bucket4j-redis 등으로 바꿉니다.
- `ARCHITECTURE.md`의 "Python 인증 없음 ⚠️" 줄은 병합 후 고쳐야 합니다(면접 문서라 직접 고치지 않았습니다).
