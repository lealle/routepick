-- N28: 로그인 기록(token)에 기한 열 추가 (Oracle)
--
-- 확인: 실제 Oracle(Free 23.26)의 별도 시험 스키마에서 옛 데이터를 넣고 실행했습니다. 순서와 확인한 내용은 README.md를 보세요.
-- 실제 DB는 열과 데이터가 다를 수 있으므로 먼저 복사본에서 실행하고, 실행 전에 DB를 백업하세요.
--
-- 실행할 때: 새 서버를 켜기 "전에" 한 번. 열이 없으면 새 서버에서 로그인할 수 없습니다.
-- 열은 NULL을 허용하므로 이전 서버도 그대로 쓸 수 있습니다. 로컬 H2(ddl-auto=update)에서는 자동으로 추가되므로 실행하지 않습니다.
-- 기존 행은 NULL로 남습니다. 새 서버는 취소된 행과 기한이 지난 행을 하루에 한 번 지웁니다.

-- 0) 먼저 확인: 0줄이면 1번을 실행합니다.
SELECT column_name, data_type, nullable
  FROM user_tab_columns
 WHERE table_name = 'TOKEN' AND column_name = 'EXPIRES_AT';

-- 1) 열 추가
ALTER TABLE token ADD (expires_at TIMESTAMP(6) WITH TIME ZONE);

-- 되돌리기. 이전 서버로 돌아간 뒤에만 실행합니다.
-- ALTER TABLE token DROP (expires_at);
