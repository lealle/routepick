# 구형 RoutePlanner.sql 안내

`Backend/sts/RoutePlanner.sql`은 예전 Oracle 스키마를 남겨 둔 **보존 자료**다. 모든 줄을 주석으로 바꿔 두었으므로 그대로 실행해도 아무 일도 하지 않는다. 주석을 풀어 실행하지 않는다.

앱, 빌드, CI, 테스트 어디에서도 이 파일을 읽지 않는다.

## 실행하면 안 되는 이유

아래 명령 이름은 주석 안의 원문 기준이다.

- 첫 부분의 `DROP`이 테이블 6개와 시퀀스 6개를 지운다. Oracle의 DDL은 자동 커밋되어 `ROLLBACK`으로 되돌릴 수 없다.
- 회원 테이블은 `TRAVEL_USER`로 만들지만 외래 키는 앞에서 지운 `MEMBER`를 참조한다. `ROUTE`부터 생성에 실패하고, 이를 참조하는 테이블도 이어서 실패한다.
- `TRAVEL_USER`는 삭제 목록에 없다. 이미 있으면 회원은 남고 회원 번호 시퀀스만 1로 돌아가, 다음 가입에서 기본 키가 충돌할 수 있다.

## 현재 엔티티와의 차이

| 대상 | 구형 SQL | 현재 JPA 엔티티 |
|---|---|---|
| ROUTE | `rt_id`, `fk_memberid`, `rt_title` | `id`(IDENTITY), `memberid`, `title`, 총 일수 |
| PLACE | 일정마다 한 줄 | 일정과 분리. Google 장소 ID는 유일 |
| 일정과 장소 연결 | 없음 | `route_place` |
| 장소 유형·사진 | `photos_info` CLOB | 저장하지 않는다([사진 정리 SQL](upgrade/P1-place-photo-cleanup.sql), [장소 정보 정리 SQL](upgrade/P2-place-content-cleanup.sql)) |
| REVIEW | `rv_no`, 작성자 NULL 허용 | `id`(IDENTITY), 일차 번호, 작성자 필수 |
| TOKEN | `user_id`, `SEQ_TOKEN_ID` | `memberid`, Hibernate 기본 시퀀스 |
| AI 작업 | 없음 | `ai_generation_job` |

## 대신 할 일

- 기본 개발 환경에서는 할 일이 없다. H2 스키마는 Hibernate의 `ddl-auto=update`가 만든다.
- Oracle이 필요하면 이 파일을 고쳐 쓰지 말고, 빈 전용 스키마에 현재 엔티티 기준의 마이그레이션을 새로 만든다. 그 전에 기존 데이터를 백업하고 다른 곳에 복원해 확인한다.

## 과거 H2의 TOKEN 열

예전 엔티티는 `TOKEN.token`을 255자로 만들었고 지금은 2000자다. `TokenColumnUpgradeTest`가 임시 H2 파일에서 255자 열을 만든 뒤 `update`로 다시 열어, 기존 값이 남고 2000자 토큰을 저장·조회할 수 있는지 검사한다.

Spring 모듈 폴더에서 실행한다.

```powershell
.\gradlew.bat test --tests '*TokenColumnUpgradeTest'
```

이 결과는 H2에만 해당한다. Oracle에서 열이 자동으로 늘어나는지는 확인하지 않았다.
