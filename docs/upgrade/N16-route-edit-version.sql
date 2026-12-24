-- N16: 일정(route)에 수정 버전 열 추가 (Oracle)
--
-- 이 파일은 Oracle에서 실행해 본 적이 없습니다. ALTER 문장만 H2의 Oracle 호환 모드에서 확인했습니다(RouteSaveKeyUpgradeTest).
-- 먼저 별도 개발 스키마에서 확인하고, 실행 전에 DB를 백업하세요.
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
