# R5. 목록 API 쿼리 수 줄이기 (N+1)

## 문제
목록 API가 항목 수에 비례해 쿼리를 더 날렸습니다 (N+1). 일정이 10개면 쿼리 31번.

## 측정 (H2 + Hibernate Statistics, 항목 10개 기준, `QueryCountTest`)
| API | 원인 | 전 | 후 |
|---|---|---|---|
| 내 일정 목록 `GET /api/route/member/{memberId}` | 일정마다 첫 장소 조회(N) + 장소 지연 로딩(N) + 사진 목록 지연 로딩(N) | **31** | **3** |
| 좋아요 목록 `GET /api/v1/users/{userId}/likes` | 좋아요마다 일정 지연 로딩(N) | **12** | **2** |
| 리뷰 목록 `GET /api/review/{routeId}/{dayIndex}` | 리뷰마다 작성자 지연 로딩(N) | **11** | **1** |

항목이 100개, 1000개로 늘어도 "후" 숫자는 그대로입니다.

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
- **OSIV(open-in-view)는 이번에 끄지 않음**: `GET /api/user/likes`, `GET /api/user/routes`가 엔티티를 그대로 응답해서, 끄면 직렬화 중 지연 로딩 오류가 납니다. 이 두 API를 DTO 응답으로 바꾼 뒤 끄는 것을 다음 단계로 남깁니다 (응답 모양이 바뀌므로 프론트 확인 필요).

## 테스트
- `QueryCountTest` (5, H2 실제 DB)
  - 세 목록 API의 쿼리 수 상한(3, 2, 1) + 응답 내용 확인
  - 대표 장소가 저장 순서와 관계없이 1일차 첫 장소, 장소 없는 일정은 "장소 없음"
  - 일정 없는 회원은 빈 목록, 쿼리 1번
- `JpaPerformanceConfigTest` (2): 기본값, 설정 파일 값 우선

실행: `cd Backend/sts/SmartRoutePlanner && ./gradlew test --tests '*QueryCountTest'`

## 핵심 정리
- "느리다"가 아니라 "쿼리가 몇 번 나가는지"를 테스트로 고정했습니다. 앞으로 누가 목록 코드를 바꿔 N+1이 다시 생기면 테스트가 깨집니다.
- 31 → 3: 연관 종류(단건/컬렉션)에 따라 해결 방법을 다르게 고른 이유를 설명할 수 있습니다.
