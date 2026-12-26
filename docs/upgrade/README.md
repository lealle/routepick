# Oracle 업그레이드 SQL

이미 데이터가 있는 Oracle을 새 서버에 맞출 때만 실행한다. 로컬 H2(5173, 5174, 5175)는 서버를 켤 때 자동으로 맞추므로 실행하지 않는다. 빈 스키마에서 새로 시작할 때도 필요 없다. 처음 한 번 `spring.jpa.hibernate.ddl-auto=update`로 켜면 표가 모두 만들어진다.

## 순서

1. 지금 서버의 커밋과 DB에 이미 적용된 SQL을 확인한다. 표를 소유한 계정으로 접속한다. 다른 계정이면 각 파일의 0번 조회가 0줄이라 아직 적용하지 않은 것처럼 보인다.
2. 백업을 복원한 복사본에서 아래 3~8번을 먼저 해 본다. 백업이 실제로 복원되는지도 이때 확인한다.
3. 이전 서버를 모두 끄고 DB에 쓰는 다른 작업도 멈춘 뒤 최종 백업을 만든다. 그 전에 만든 백업에는 마지막 저장이 빠져 있을 수 있다. `route`와 `route_place`의 행 수를 적어 둔다.
4. `W2-route-public-flag.sql`, `S1-route-save-key.sql`, `N16-route-edit-version.sql`, `N28-token-expires-at.sql`, `T3-trip-details.sql`. 각 파일의 0번 조회로 이미 추가된 열이나 테이블이 있는지 확인하고, 필요한 문장만 하나씩 실행한다. 오류가 나면 멈춘다.
5. [T3을 확인](#t3-확인)한다.
6. `P2-place-content-cleanup.sql`. **되돌릴 수 없고, 실행한 뒤에는 P2 전의 서버로 돌아갈 수 없다.** 이미 실행한 DB라면 건너뛴다.
7. 새 서버를 `ddl-auto=validate`로 켠다. 표나 열이 없거나 형식이 다르면 켜지지 않는다. 빈 값 허용, 기본값, 유니크 제약은 검사하지 않으므로 5번을 대신하지 못한다.
8. `P1-place-photo-cleanup.sql`. 사진 이름과 끝난 AI 작업을 지운다. 되돌릴 수 없다. 이미 실행한 DB라면 건너뛴다.

전부터 로그인해 있던 회원은 접근 토큰이 끝나면 다시 로그인해야 한다. 이전 서버가 준 갱신 토큰은 새 서버에서 쓸 수 없다.

## T3 확인

읽기만 하는 조회다. T3을 실행한 뒤 새 서버를 켜기 전에 본다.

```sql
SELECT column_name, nullable, data_default FROM user_tab_columns
 WHERE table_name = 'ROUTE_PLACE'
   AND column_name IN ('PLACE_ID', 'CUSTOM_NAME', 'CUSTOM_LAT', 'CUSTOM_LNG', 'PLAN', 'STAY_MIN', 'IS_OPTIONAL',
                       'TRAVEL_MODE', 'TRAVEL_MIN', 'TRAVEL_SOURCE', 'RETURN_MODE', 'RETURN_MIN', 'RETURN_SOURCE');
SELECT column_name, nullable, data_default FROM user_tab_columns WHERE table_name = 'ROUTE_DAY';
SELECT c.constraint_name, c.constraint_type, c.status, k.column_name, k.position
  FROM user_constraints c JOIN user_cons_columns k ON k.constraint_name = c.constraint_name
 WHERE c.table_name = 'ROUTE_DAY' ORDER BY c.constraint_name, k.position;
```

- 첫 조회는 13줄이다. `PLACE_ID`의 `NULLABLE`이 `Y`여야 한다. `N`이면 새 서버는 켜지지만 직접 찍은 장소를 저장할 수 없다. `PLAN`과 `IS_OPTIONAL`은 `N`이고 기본값은 `'A'`와 `0`이다.
- 둘째 조회는 11줄이다. `ID`, `ROUTE_ID`, `DAY_INDEX`, `PLAN`, `PLANS`만 `N`이다. `PLAN`과 `PLANS`의 기본값은 `'A'`다.
- 셋째 조회에 기본 키(`P`, `ID`), 외래 키(`R`, `ROUTE_ID`와 `LODGING_PLACE_ID`), `UK_ROUTE_DAY`(`U`, `ROUTE_ID`와 `DAY_INDEX`)가 있고 모두 `ENABLED`여야 한다. `C`는 필수 열의 제약이다.
- `route`와 `route_place`의 행 수가 3번에서 적은 값과 같아야 한다.

## 문제가 생겼을 때

돌아갈 수 있는 서버는 P2와 새 저장이 있었는지에 따라 다르다.

| 상태 | 할 수 있는 일 |
|---|---|
| P2 전, 새 서버가 저장하기 전 | T3의 열이 있어도 이전 서버를 켤 수 있다 |
| P2 뒤 | P2 전의 서버는 켤 수 없다. 복구하려면 P2 실행 전의 백업이 필요하다. 복원하면 그 백업 이후의 변경이 사라진다 |
| 새 서버가 일정을 저장한 뒤 | **T3 전의 서버를 켜지 않는다.** P2가 적용됐어도 T3을 지원하지 않는 서버는 사용할 수 없다. 새 서버를 고쳐 다시 배포한다 |

T3 전의 서버로 일정을 다시 저장하면 직접 찍은 장소, 머무는 시간, 선택 여부, 이동이 사라지고 여러 안이 A안으로 합쳐진다. `route_day`가 있는 일정은 그 서버에서 지울 수 없다. 이전 서버와 새 서버를 함께 켜 두지 않는다.

`T3-trip-details.sql`의 되돌리기 문장은 새 데이터가 있으면 그대로 실행하지 않는다. 조건은 그 파일에 있다.

## 확인한 내용

아래는 당시의 기록이다. 그때의 순서는 1. 백업과 복사본, 2. W2·S1·N16·N28, 3. 이전 서버 끄기, 4. P2, 5. 새 서버 켜기, 6. P1이었다. 지금 순서와 T3은 실제 Oracle에서 실행하지 않았다.

2026-12-24, Oracle Free 23.26(컨테이너), 이전 서버 `b6366a3`, 새 서버 `ce25e81`. 이전 서버로 회원 3명과 일정, 장소, 리뷰, 좋아요, AI 작업을 넣은 뒤 위 순서대로 실행했다.

- SQL 여섯 개가 오류 없이 끝났고 새 서버가 `validate`로 켜졌다. 2번 뒤 이전 서버에서 로그인, 저장, 조회가 됐다.
- 옛 회원의 로그인과 일정, 리뷰, 좋아요 조회. 가입, 저장, 수정, 공개 설정, 리뷰, 좋아요, AI 작업, 비밀번호 변경, 탈퇴와 복구.
- 동시에 온 가입, 같은 저장, 같은 장소 등록, 같은 일정 수정, 같은 AI 요청은 하나만 반영됐다. 동시에 온 토큰 갱신과 로그인, 갱신 중 로그아웃도 정상이었다.
- 기한이 지난 로그인 기록, 오래된 AI 작업, 복구 기한이 지난 탈퇴 회원의 자동 정리.
- 빈 스키마를 `update`로 만든 뒤 `validate`로 다시 켜기.
- W2, S1, N16, N28의 되돌리기 문장. 문장이 실행되고 일정이 남는 것까지만 봤고, 되돌린 뒤 이전 서버를 켜지는 않았다.

확인하지 않은 것: 그 뒤에 추가한 `T3-trip-details.sql`(H2의 Oracle 호환 모드에서만 실행), 데이터가 많을 때 걸리는 시간, 다른 Oracle 버전, 운영 DB, `Backend/sts/RoutePlanner.sql`로 만든 구형 스키마. 구형 스키마는 표와 열이 달라 이 SQL로 맞출 수 없다([안내](../legacy-routeplanner-sql.md)).
