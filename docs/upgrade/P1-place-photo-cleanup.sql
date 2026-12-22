-- P1: DB에 남은 Google 사진 이름 지우기 (Oracle, 로컬 H2 공통)
-- PR: feat/google-photo-policy
--
-- Google은 사진 이름의 저장을 허용하지 않습니다(https://developers.google.com/maps/documentation/places/web-service/place-photos).
-- 이 PR부터 서버는 사진 이름을 저장하지 않지만, 전에 저장한 값은 저절로 지워지지 않습니다.
-- 새 서버로 바꾼 뒤 한 번만 실행합니다. 실행하지 않아도 서버는 정상 동작합니다.
--
-- 주의: 되돌릴 수 없습니다. Oracle의 DROP은 자동 커밋됩니다. 실행 전에 DB를 백업하세요.
-- 지워지는 것: 장소별 사진 이름과 작성자 표시, 끝난 AI 일정 생성 작업의 기록.
-- 남는 것: 회원, 저장한 일정, 장소, 리뷰, 좋아요.

DROP TABLE place_photo;
DROP TABLE place_photo_attr;

-- 끝난 작업의 결과(result_json)에 사진 이름이 들어 있습니다. 화면이 이미 받아 간 결과라 다시 쓰지 않습니다.
DELETE FROM ai_generation_job WHERE finished_at IS NOT NULL;
COMMIT;
