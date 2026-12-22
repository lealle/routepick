-- W2: 일정(route) 공개 플래그 추가 (Oracle)
-- PR: feat/route-public-flag
--
-- 저장소에는 마이그레이션 도구(Flyway/Liquibase)와 spring.jpa.hibernate.ddl-auto 설정이 없습니다
-- (application.properties 는 .gitignore). 그래서 운영 DB 상태에 따라 아래 중 하나를 고릅니다.
--
-- 0) 먼저 확인: 컬럼이 이미 있는지 (ddl-auto=update 로 서버가 먼저 떴다면 이미 추가됨)
SELECT column_name, data_type, data_default, nullable
  FROM user_tab_columns
 WHERE table_name = 'ROUTE' AND column_name = 'IS_PUBLIC';

-- 1) 컬럼이 없으면 (ddl-auto 가 none/validate 이거나 배포 전에 미리 추가할 때)
--    DEFAULT 1 + NOT NULL 로 추가하면 Oracle 이 기존 행을 모두 1(공개)로 채웁니다.
--    Hibernate 6.5 가 ddl-auto=update 로 만드는 문장과 같은 모양입니다
--    (H2 테스트 로그: "alter table if exists route add column is_public boolean default 1 not null").
ALTER TABLE route ADD (is_public NUMBER(1,0) DEFAULT 1 NOT NULL);

-- 2) 컬럼이 이미 NULL 허용으로 들어가 있으면 (예: 엔티티에 @ColumnDefault 없이 먼저 배포된 경우)
--    기존 행을 공개로 채우고 제약을 맞춥니다.
-- UPDATE route SET is_public = 1 WHERE is_public IS NULL;
-- ALTER TABLE route MODIFY (is_public DEFAULT 1 NOT NULL);
-- COMMIT;

-- 3) 확인: 기존 일정이 모두 공개(1)인지
SELECT is_public, COUNT(*) FROM route GROUP BY is_public;

-- 되돌리기 (이 PR 을 revert 한 뒤에만)
-- ALTER TABLE route DROP COLUMN is_public;
