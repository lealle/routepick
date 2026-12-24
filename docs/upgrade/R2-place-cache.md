# R2. 장소 정보 캐시와 중복 저장 막기

> **캐시는 없앴습니다.** Google 정책상 장소 ID 말고는 저장하거나 캐시할 수 없어, 서버는 ID만 확인하고 저장합니다.
> 이름과 위치는 일정을 열 때 브라우저가 새로 받습니다. 같은 장소가 두 줄로 저장되지 않게 하는 유니크 제약은 그대로입니다.
> 아래는 당시의 기록입니다. 이전 DB는 [P2 정리 SQL](P2-place-content-cleanup.sql)을 참고하세요.

## 문제

- 장소 상세는 `PlaceResolver`가 DB에 없을 때만 Google Places API로 불러옵니다(R1).
  그래서 "같은 장소를 여러 번" 부르는 일은 대부분 DB가 막아 주지만, 두 가지 구멍이 있었습니다.
  1. **동시에 같은 새 장소**: 인기 장소를 여러 사용자가 거의 같은 시각에 처음 담으면, 모두 "DB에 없음"을 보고
     모두 Google을 부릅니다. 측정: 10개 요청 → Google 호출 10번.
  2. **같은 장소가 DB에 여러 줄**: `place.google_place_id`에 유니크 제약이 없어서 위 상황에서 같은 장소가
     여러 줄로 저장됩니다. 측정: 8개 동시 요청 → 8줄. 이후 `findOptionalByGooglePlaceId`가 결과 2건 이상으로
     예외를 내서 **그 장소가 들어간 일정 저장·조회가 계속 500**이 됩니다.

## 바꾼 것

| 위치 | 내용 |
|---|---|
| `global/cache/CacheConfig` | `@EnableCaching`, Caffeine 캐시 매니저. 캐시별 TTL·최대 개수, null 저장 안 함, 등록 안 한 이름은 거절, `recordStats()` |
| `global/cache/PlaceCacheProperties` | `app.cache.place-details.ttl`(기본 1h), `maximum-size`(기본 10000). 0 이하는 시작 실패 |
| `GooglePlacesClient.fetchPlaceDetails` | `@Cacheable(placeDetails, key=#placeId, sync=true)` |
| `Place` | `uk_place_google_place_id` 유니크 제약 |
| `PlaceResolver` | 저장 중 유니크 제약에 걸리면 먼저 저장된 줄을 다시 읽어 사용 |

### 왜 이렇게

- **캐시는 재시도·서킷 브레이커 바깥**: 캐시 적중은 Google 호출도, 서킷 실패율 계산도 아닙니다.
- **`sync = true`**: 같은 키를 동시에 처음 부르면 한 스레드만 Google을 부르고 나머지는 기다립니다(캐시 스탬피드 방지).
  대신 `unless` 조건을 쓸 수 없어서, null은 캐시 매니저에서 막고 메서드는 null 대신 예외를 냅니다.
- **예외는 캐시하지 않음**: 일시 장애가 1시간 동안 "없는 장소"로 남지 않게. 예외 타입도 그대로라
  `GlobalExceptionHandler`의 400/503 응답이 바뀌지 않습니다(테스트로 확인).
- **TTL 1시간**: Google Maps Platform 약관은 장소 내용(이름·주소·평점 등)을 오래 저장하는 것을 제한합니다.
  이 캐시는 짧은 시간 안의 중복 호출을 줄이는 용도로만 씁니다.
- **서버 메모리 캐시(Caffeine), Redis 아님**: 서버가 여러 대면 서버마다 한 번씩 더 부를 수 있지만 장소 상세는
  그래도 되는 데이터입니다. 외부 서비스·비용 없이 시작하고, 서버 간 중복 저장은 DB 유니크 제약이 막습니다.
- **2단 방어**: 같은 서버 안 동시 호출은 `sync` 캐시가, 서버가 달라도 DB 유니크 제약이 한 줄만 남깁니다.

### 스스로 점검하면서 알게 된 한계 (일부러 남긴 것)

- `sync = true`는 Caffeine의 `get(key, 함수)`를 쓰는데, 처음 불러오는 동안 같은 해시 버킷의 **다른 새 키** 저장이 잠깐 기다릴 수 있습니다
  (이미 캐시된 키 조회는 막히지 않습니다). Google 호출 한 번(보통 수백 ms) 동안만이고, 이를 없애려면 AsyncCache를 써야 하는데
  Spring 연동 시 로딩이 다른 스레드 풀로 넘어가는 문제가 있어 단순한 쪽을 택했습니다.
- 캐시는 같은 `PlaceRequestDto` 객체를 돌려줍니다. 지금 호출하는 곳(`PlaceResolver` → `savePlace`)은 읽기만 해서 괜찮지만,
  나중에 이 객체를 고치는 코드를 넣으면 캐시가 오염됩니다.
- 캐시 키는 사용자가 보낸 placeId입니다. 실패 응답은 캐시하지 않고 최대 1만 개로 묶어 메모리가 무한히 늘지는 않습니다.
  다만 없는 placeId로 Google을 계속 부르게 하는 것은 캐시로 막지 못합니다(R4 같은 호출 제한이 필요하면 별도 작업).

## 검증

| 테스트 | 확인한 것 |
|---|---|
| `PlaceDetailsCacheTest` (5) | 실제 스프링 프록시로 반복 호출 → Google 1번(적중 2, 미스 1), 다른 장소는 따로, 가짜 시계로 59분은 적중·61분은 재호출, 404 예외는 캐시 안 되고 타입 그대로, **10개 동시 요청 → Google 1번** |
| `PlaceConcurrentSaveTest` (2) | H2(Oracle 모드)에서 같은 googlePlaceId 두 번 저장 → 예외, **8개 동시 resolve → DB 1줄, 모두 같은 id** |
| `PlaceResolverTest` (+2) | 유니크 제약 예외 → 다시 읽어 사용 / 다시 읽어도 없으면 원래 예외 |
| `CacheConfigTest` (4) | 기본값, 설정 변경, 없는 캐시 이름 거절, TTL 0이면 시작 실패 |

대조 실험(코드를 잠깐 되돌려 같은 테스트 실행, 각 3회):

- `sync = false` → 동시 10개 요청에 Google 호출 **10번** (3/3회)
- 유니크 제약 제거 → 동시 8개 저장에 **8줄** (3/3회)

동시성 테스트 2개는 원래 코드로 5번 반복해 5번 모두 통과했습니다.

## 운영 DB에 적용할 것 (직접 실행 필요)

`ddl-auto`가 update가 아니라면 제약을 직접 추가해야 합니다. **이미 중복이 있으면 제약 추가가 실패**하므로 먼저 확인합니다.

```sql
-- 1) 중복 확인
SELECT google_place_id, COUNT(*) FROM place GROUP BY google_place_id HAVING COUNT(*) > 1;

-- 2) 중복이 있으면: route_place 등이 가리키는 place_id를 가장 작은 id로 옮긴 뒤 나머지를 지웁니다 (수동, 백업 후).

-- 3) 제약 추가
ALTER TABLE place ADD CONSTRAINT uk_place_google_place_id UNIQUE (google_place_id);
```

## 남은 것

- 적중률 대시보드: Actuator + Micrometer를 붙이면 `cache.gets{cache=placeDetails,result=hit|miss}`가 자동으로 나옵니다.
  RoutePick에는 아직 Actuator가 없어 붙이지 않았습니다(엔드포인트 공개 범위를 같이 정해야 해서).
- **약관 쪽 더 큰 숙제**: 지금 DB `place` 테이블이 Google 장소 내용을 기한 없이 저장합니다. 약관상 오래 둘 수 있는 건
  place_id 정도이므로, 장기적으로는 DB에 place_id·좌표만 두고 이름·주소·평점은 캐시에서 채우는 구조를 검토할 만합니다.
- 경로 안내 프록시(`/api/maps/route-steps`, Routes API)도 같은 출발·도착을 반복해 부르지만 Routes 약관을 확인하기 전이라 캐시하지 않았습니다.

## 핵심 정리

- "캐시를 넣었다"보다 **"동시에 처음 부를 때 N번 나가던 호출을 1번으로"**와 **"중복 저장 때문에 생기던 영구 500을 막았다"**를 숫자로.
- 캐시 위치(재시도·서킷 바깥), 예외 미캐시, TTL을 약관 때문에 짧게 잡은 이유.
- 메모리 캐시의 한계(서버별)와 그래서 DB 제약을 같이 둔 이유.

## 병합 순서

이 브랜치는 R1(`feat/r1-external-api-resilience`, PR #7) 위에 쌓았습니다. R1이 `GooglePlacesClient`와 `PlaceResolver`를
만들었기 때문입니다. R1이 먼저 병합되면 이 PR의 대상 브랜치를 바꿔 주세요.
`build.gradle`의 H2 줄은 R3·R5와 같은 내용이라 병합 시 겹쳐도 같은 줄입니다.
