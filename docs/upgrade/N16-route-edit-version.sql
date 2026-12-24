-- N16: 일정(route)에 수정 버전 열 추가 (Oracle)
--
-- 확인: 실제 Oracle(Free 23.26)의 별도 시험 스키마에서 옛 데이터를 넣고 실행했습니다. 순서와 확인한 내용은 README.md를 보세요.
-- 실제 DB는 열과 데이터가 다를 수 있으므로 먼저 복사본에서 실행하고, 실행 전에 DB를 백업하세요.
--
-- 실행할 때: 새 서버를 켜기 "전에" 한 번. 열이 없으면 새 서버에서 일정을 읽을 수 없습니다.
-- 기존 일정은 0으로 채워집니다. 이전 서버도 그대로 쓸 수 있습니다. 로컬 H2(ddl-auto=update)에서는 자동으로 추가되므로 실행하지 않습니다.

-- 0) 먼저 확인: 0줄이면 1번을 실행합니다.
SELECT column_name, data_type, data_default, nullable
  FROM user_tab_columns
 WHERE table_name = 'ROUTE' AND column_name = 'EDIT_VERSION';

-- 1) 열 추가
ALTER TABLE route ADD (edit_version NUMBER(19,0) DEFAULT 0 NOT NULL);

-- 되돌리기. 이전 서버로 돌아간 뒤에만 실행합니다.
-- ALTER TABLE route DROP (edit_version);
