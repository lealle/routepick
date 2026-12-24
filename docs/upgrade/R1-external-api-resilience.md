# R1 · 외부 API 장애 대응 (Google Places / Routes)

## 문제
- `GooglePlacesClient`, `MapsProxyController`가 `new RestTemplate()`을 써서 **타임아웃이 없었습니다.** Google이 느려지면 요청 스레드가 끝없이 기다립니다.
- 일정 생성·수정(`createRoute`, `updateRoute`)이 **쓰기 트랜잭션 안에서 장소마다 Google을 호출**했습니다. 외부 응답을 기다리는 동안 DB 커넥션을 잡고 있어, 외부 장애가 DB 커넥션 풀 고갈로 번질 수 있습니다.
- 실패를 구분하지 않아 타임아웃·5xx·잘못된 placeId가 모두 400(`RuntimeException` 처리기)으로 나갔습니다.

## 바꾼 것
| 항목 | 내용 |
|---|---|
| 타임아웃 | 연결 2초, 읽기 5초 (`app.external.google.*`로 변경 가능) |
| 재시도 | 타임아웃·연결 실패·5xx만 최대 3번, 300ms부터 2배씩 대기. 4xx는 재시도 안 함 |
| 서킷 브레이커 | 최근 20번 중 최소 10번 이상 호출, 실패율 50% 넘으면 30초 동안 호출 차단 → 바로 503 |
| 예외 구분 | 일시 장애(타임아웃·5xx·429·차단) → `ExternalApiUnavailableException` → **503 + Retry-After: 30** / 잘못된 placeId(4xx) → 기존처럼 400 |
| 트랜잭션 분리 | `RouteCommandService`(트랜잭션 없음) → `PlaceResolver`가 DB 조회(IN 쿼리 1번) 후 없는 장소만 Google 호출 → `RouteService`의 쓰기 트랜잭션은 DB 저장만 |
| 작성자 확인 순서 | 수정 시 작성자 확인을 Google 호출 **전에** 한 번, 저장 트랜잭션 안에서 한 번 더 |
| 경로 인코딩 | placeId를 경로 변수로 인코딩해서 `../` 같은 값이 다른 경로를 만들지 못하게 |

라이브러리는 Resilience4j 코어 모듈(`resilience4j-circuitbreaker`, `resilience4j-retry` 2.2.0)만 씁니다. 어노테이션 방식(`@CircuitBreaker`) 대신 코드로 감싸서, 스프링 없이도 단위 테스트할 수 있게 했습니다.

## 검증
```bash
cd Backend/sts/SmartRoutePlanner
./gradlew test --tests '*GooglePlacesClientTest' --tests '*GoogleRestTemplateTimeoutTest' \
  --tests '*PlaceResolverTest' --tests '*RouteCommandServiceTransactionTest' \
  --tests '*GlobalExceptionHandlerExternalApiTest' --tests '*ExternalApiConfigTest'
```
- `GooglePlacesClientTest` (MockRestServiceServer): 정상 변환, 5xx 2번 후 성공, 타임아웃 3번 → 503, 404 1번만 호출, 429 → 503, 서킷 열린 뒤 외부 호출 0번, placeId 인코딩
- `GoogleRestTemplateTimeoutTest`: 로컬 HTTP 서버가 3초 늦게 응답 → 읽기 타임아웃(0.3초)으로 2초 안에 실패
- `RouteCommandServiceTransactionTest`: 실제 스프링 트랜잭션 프록시로 "장소 조회 중 트랜잭션 없음, 저장 중에만 쓰기 트랜잭션" 확인
- `GlobalExceptionHandlerExternalApiTest`: 503 + Retry-After, 잘못된 장소는 400

## 아직 남은 것
- (해결) `spring.jpa.open-in-view`를 `routepick-defaults.properties`에서 껐습니다. 켜져 있으면 Google 응답을 기다리는 요청이 DB 연결을 놓지 않아, 느린 저장 10건이 다른 회원의 조회까지 막습니다(`ConcurrentRequestsTest`).
- 같은 장소를 두 요청이 동시에 처음 저장하면 중복 행이 생길 수 있습니다. `google_place_id` 유니크 제약 + 중복 시 재조회가 다음 단계입니다.
- AI 서버(FastAPI) 호출은 프론트가 직접 하고 있어 이번 범위가 아닙니다(R3·R4).
- 실제 Google API·DB로 돌리는 통합 테스트는 하지 않았습니다(키·DB 설정 없음).

## 핵심 정리
- 왜 타임아웃이 먼저인가: 재시도·서킷은 "실패를 빨리 알아야" 동작합니다. 타임아웃이 없으면 실패 자체가 오지 않습니다.
- 왜 4xx는 재시도하지 않나: 같은 요청은 같은 결과. 429는 재시도하면 한도를 더 씁니다.
- 왜 외부 호출을 트랜잭션 밖으로 뺐나: 외부 지연 = DB 커넥션 점유 시간. 커넥션 풀(기본 10개)이 외부 장애로 고갈됩니다.
- 왜 별도 빈(RouteCommandService)인가: 같은 클래스 안에서 `@Transactional` 메서드를 부르면 프록시를 거치지 않아 트랜잭션이 안 걸립니다.
