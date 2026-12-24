-- N28: 로그인 기록(token)에 기한 열 추가 (Oracle)
--
-- 이 파일은 Oracle에서 실행해 본 적이 없습니다. ALTER 문장만 H2의 Oracle 호환 모드에서 확인했습니다(TokenColumnUpgradeTest).
-- 먼저 별도 개발 스키마에서 확인하고, 실행 전에 DB를 백업하세요.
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
