# R5. 목록 API 쿼리 수 줄이기 (N+1)

## 문제
목록 API가 항목 수에 비례해 쿼리를 더 날렸습니다 (N+1). 일정이 10개면 쿼리 31번.

## 측정 (H2 + Hibernate Statistics, 항목 10개 기준, `QueryCountTest`)
| API | 원인 | 전 | 후 |
|---|---|---|---|
| 내 일정 목록 `GET /api/route/member/{memberId}` | 일정마다 첫 장소 조회(N) + 장소 지연 로딩(N) + 사진 목록 지연 로딩(N) | **31** | **3** |
| 좋아요 목록 `GET /api/v1/users/{userId}/likes` | 좋아요마다 일정 지연 로딩(N) | **12** | **2** |
| 리뷰 목록 `GET /api/review/{routeId}/{dayIndex}` | 리뷰마다 작성자 지연 로딩(N) | **11** | **1** |

좋아요와 리뷰의 "후" 숫자는 항목이 늘어도 그대로였지만, 내 일정 목록은 일정이 많아지면 다시 늘었습니다. 아래 "항목 수를 늘렸을 때"에 적었습니다.

### 이후 바뀐 쿼리 수 (같은 조건으로 다시 측정)
| API | 위 표의 "후" | 지금 | 이유 |
|---|---|---|---|
| 내 일정 목록 `GET /api/route/member/{memberId}` | 3 | **2** | 사진 이름을 DB에 저장하지 않아 사진 목록 조회가 없어짐 |
| 리뷰 목록 `GET /api/review/{routeId}/{dayIndex}` | 1 | **2** | 비공개 일정인지 확인하려고 일정을 먼저 한 번 읽음. 권한이 없으면 리뷰는 조회하지 않음 |
| 좋아요 목록 `GET /api/v1/users/{userId}/likes` | 2 | **2** | 다른 회원의 비공개 일정은 이미 함께 가져온 일정으로 걸러 추가 조회가 없음 |
| 내가 만든 일정 `GET /api/user/routes` | 측정 안 함 | **3** | 회원 조회 1번 + 내 일정 목록과 같은 조회 2번 |
| 내 좋아요 `GET /api/user/likes` | 측정 안 함 | **2** | 회원 조회 1번 + 좋아요와 일정 1번 |

로그인 토큰을 확인하는 보안 필터의 쿼리는 세지 않았습니다.

### 항목 수를 늘렸을 때
같은 시드에서 항목 수만 바꿔 쟀습니다. 처음 이 문서에는 "100개, 1000개로 늘어도 그대로"라고 적었지만, 내 일정 목록은 그렇지 않았습니다.

| 항목 수 | 내 일정 (처음 고친 뒤, 2026-12-19) | 내 일정 (지금, 2026-12-28) | 좋아요 (지금) | 리뷰 (지금) |
|---:|---:|---:|---:|---:|
| 10 | 3 | 2 | 2 | 2 |
| 100 | 5 | 2 | 2 | 2 |
| 101 | 5 | 2 | 2 | 2 |
| 1,000 | **32** | **2** | 2 | 2 |

- 처음 고친 뒤에는 장소마다 사진 목록이 붙어 있었습니다. 사진 목록을 `default_batch_fetch_size=100` 단위로 나눠 읽어 늘어난 것으로 보입니다. SQL 로그로 확인하지는 않았습니다.
- 지금은 사진 이름을 저장하지 않아 1,000개에서도 2번입니다.
- `QueryCountTest`가 막는 것은 항목 10개일 때의 상한입니다. 항목이 더 많을 때만 늘어나는 쿼리는 이 테스트로 잡지 못합니다.
- 쿼리 수만 쟀습니다. 내 일정 목록은 모든 일정의 장소를 가져와 첫 장소를 고르므로 읽는 행 수는 일정 수만큼 늘어납니다. 걸린 시간과 행 수는 재지 않았습니다.

## 무엇을 바꿨나
| 파일 | 내용 |
|---|---|
| `RoutePlaceRepository.findAllWithPlaceByRouteIds` | 여러 일정의 장소를 `IN` + `JOIN FETCH` 한 번으로, 일차·순서대로 |
| `RouteService.getRoutesByMember` | 위 결과에서 일정별 첫 장소만 고름(`putIfAbsent`). 일정이 없으면 장소 쿼리 생략 |
| `ReviewRepository` | `@EntityGraph(attributePaths = "user")` |
| `MemberLikeRouteRepository.findByUser` | `@EntityGraph(attributePaths = "route")` |
| `JpaPerformanceConfig` (새로) | `hibernate.default_batch_fetch_size=100` (설정 파일에 값이 있으면 그 값 우선). 사진 목록 같은 컬렉션을 IN으로 묶어 조회하는 안전망 |
| build.gradle | `testRuntimeOnly 'com.h2database:h2'` (테스트 전용) |
| `loadtest/k6/list-endpoints.js` | 실제 서버에서 p95 비교용 |

## 설계 판단
- **fetch join vs @EntityGraph vs batch size**
  - 단건 연관(ManyToOne)은 `@EntityGraph`/`JOIN FETCH`로 한 쿼리에 붙이는 게 가장 확실합니다.
  - 컬렉션(사진 목록)을 fetch join하면 행이 곱해지고 컬렉션 두 개 이상은 MultipleBagFetchException이 나서, batch size로 IN 묶음 조회를 택했습니다.
- **일정별 "첫 장소"를 DB에서 1개씩 고르지 않은 이유**: 일정마다 최솟값 서브쿼리를 쓰면 JPQL이 복잡해지고 DB마다 다릅니다. 일정당 장소가 수십 개 수준이라 전부 가져와 메모리에서 고르는 편이 단순합니다. 일정당 장소가 수백 개로 늘면 대표 장소 ID를 Route에 저장(비정규화)하는 쪽으로 바꾸는 게 맞습니다.
- **OSIV(open-in-view)는 나중에 끔**: 처음에는 `GET /api/user/likes`, `GET /api/user/routes`가 엔티티를 그대로 응답해서, 끄면 직렬화 중 지연 로딩 오류가 났습니다. 지금은 두 API 모두 요약 DTO로 응답합니다(`LikeRouteResponse`, `RouteListItemDto`). 엔티티의 순환 참조로 JSON이 깨지고 이메일이 섞이던 문제도 함께 없어졌습니다. 다른 API의 지연 로딩까지 확인한 뒤 `routepick-defaults.properties`에서 껐습니다. 트랜잭션 밖에서 지연 로딩하는 코드를 새로 쓰면 오류가 납니다.

## 테스트
- `QueryCountTest` (7, H2 실제 DB)
  - 목록 API의 쿼리 수 상한 + 응답 내용 확인. 상한은 위 "지금" 숫자와 같거나 조금 큽니다
  - 대표 장소가 저장 순서와 관계없이 1일차 첫 장소, 장소 없는 일정은 "장소 없음"
  - 일정 없는 회원은 빈 목록, 쿼리 1번
- `RoutePrivacyHttpTest` (5, 보안 필터 + H2): 비공개 일정의 리뷰·좋아요 권한, 두 좋아요 목록과 내가 만든 일정의 응답 필드, 리뷰·좋아요가 있는 일정 삭제
- `JpaPerformanceConfigTest` (2): 기본값, 설정 파일 값 우선

실행: `cd Backend/sts/SmartRoutePlanner && ./gradlew test --tests '*QueryCountTest'`

## 핵심 정리
- "느리다"가 아니라 "쿼리가 몇 번 나가는지"를 테스트로 고정했습니다. 앞으로 누가 목록 코드를 바꿔 N+1이 다시 생기면 테스트가 깨집니다.
- 31 → 3: 연관 종류(단건/컬렉션)에 따라 해결 방법을 다르게 고른 이유를 설명할 수 있습니다.
