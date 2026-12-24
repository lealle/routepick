-- S1: 일정(route)에 저장 키 열 두 개와 유니크 제약 추가 (Oracle)
-- PR: fix/save-once-screen
--
-- 확인: 실제 Oracle(Free 23.26)의 별도 시험 스키마에서 옛 데이터를 넣고 실행했습니다. 순서와 확인한 내용은 README.md를 보세요.
-- 실제 DB는 열과 데이터가 다를 수 있으므로 먼저 복사본에서 실행하고, 실행 전에 DB를 백업하세요.
--
-- 실행할 때: 새 서버를 켜기 "전에" 한 번. 열이 없으면 새 서버는 저장뿐 아니라 일정 조회도 실패합니다.
-- 두 열은 NULL을 허용하므로 이전 서버는 이 상태에서도 그대로 쓸 수 있습니다.
-- 저장소의 설정 중 ddl-auto를 정하는 것은 로컬 H2(dev/api.sh, docs/LOCAL-PAIR.md)뿐입니다. H2에서는 자동으로 추가되므로 실행하지 않습니다.
-- 추적하지 않는 설정에서 Oracle에 ddl-auto=update를 쓴다면 이미 추가됐을 수 있습니다. 0번으로 확인하세요.
--
-- 바뀌지 않는 것: 기존 일정. 새 열은 NULL로 남고, 이미 생긴 중복 일정은 정리하지 않습니다.
-- Oracle의 ALTER TABLE은 자동 커밋되어 ROLLBACK으로 되돌릴 수 없습니다. 되돌리려면 맨 아래를 봅니다.

-- 0) 먼저 확인: 두 조회가 모두 0줄이면 1번과 2번을 실행합니다. 열만 있고 제약이 없으면 2번만 실행합니다.
SELECT column_name, data_type, char_length, nullable
  FROM user_tab_columns
 WHERE table_name = 'ROUTE' AND column_name IN ('SAVE_KEY', 'SAVE_HASH');
SELECT constraint_name, constraint_type, status
  FROM user_constraints
 WHERE table_name = 'ROUTE' AND constraint_name = 'UK_ROUTE_SAVE_KEY';

-- 1) 열 추가. 키 원문이 아니라 SHA-256 해시(16진수 64자)가 들어갑니다.
ALTER TABLE route ADD (save_key VARCHAR2(64 CHAR), save_hash VARCHAR2(64 CHAR));

-- 2) 제약 추가. 빠지면 동시에 온 같은 저장이 일정을 두 개 만들고, 그 키로 다시 보낸 요청은 500이 됩니다.
--    열 하나짜리 유니크 제약이라 save_key가 NULL인 일정은 여러 개 있어도 됩니다.
ALTER TABLE route ADD CONSTRAINT uk_route_save_key UNIQUE (save_key);

-- 3) 확인: 0번을 다시 실행해 열 2줄(NULLABLE = Y)과 제약 1줄(U, ENABLED)이 나오는지 봅니다.

-- 되돌리기. 이전 서버로 돌아간 뒤에만 실행합니다. 새 서버가 켜져 있으면 일정 조회와 저장이 실패합니다.
-- 이전 서버는 두 열을 쓰지 않으므로 그대로 두어도 됩니다. 지워지는 것은 저장 키 기록뿐이고 일정은 남습니다.
-- ALTER TABLE route DROP CONSTRAINT uk_route_save_key;
-- ALTER TABLE route DROP (save_key, save_hash);
